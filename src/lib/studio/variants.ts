import { selectionBounds, shapesWithin, translateNodes, type EditResult } from './edit';
import { spacingOf } from './spacing';
import { applyEdits, attr, parseSvg, removeAttrEdit, setAttrEdit, viewBoxOf, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { INSTANCE_ATTR, instanceOf, nestedInstances, newComponentKey, SYMBOL_ATTR, symbolOf } from './symbols';
import {
  EXPOSE_ATTR,
  ORDER_ATTR,
  PREFER_ATTR,
  PROP_ATTR,
  SET_ATTR,
  SET_LOOK,
  SET_NAME,
  SET_NOTES,
  SWAPS_ATTR,
  VALUES_ATTR,
  VARIANT_ATTR,
  type PropKind,
} from './variantNotes';
import { textOf } from './text';

/**
 * Component variants and properties, like Figma's. A component set is a few main components that share a set key; each
 * says which value it has for every property ("Size=Small;State=On"), and they can sit on any artboard. Picking a value on
 * an instance swaps it for the main that has it. Three more kinds of property belong to layers: show or hide one, change
 * its words, or swap a component inside. They only carry a name; the instance's own change is the value.
 */
export type Values = Record<string, string>;

export const cleanValue = (v: string) => v.replace(/[=;"<>&]/g, '').trim();
export const parseValues = (v: string | undefined): Values =>
  Object.fromEntries(
    (v ?? '')
      .split(';')
      .map((p) => p.split('='))
      .filter((p) => p.length === 2 && p[0]),
  );
export const writeValues = (v: Values) =>
  Object.entries(v)
    .map(([k, x]) => `${k}=${x}`)
    .join(';');
/** A variant's layer name: "Size=Small, State=On". */
export const valuesName = (v: Values) =>
  Object.entries(v)
    .map(([k, x]) => `${k}=${x}`)
    .join(', ');

/** A variant as Layers and labels show it, like Figma: its values only ("Small, On"); undefined for any other layer. */
export const variantLabel = (n: SvgNode): string | undefined =>
  (attr(n, SET_ATTR) !== undefined && Object.values(parseValues(attr(n, VARIANT_ATTR))).join(', ')) || undefined;

export type Variant = { key: string; values: Values };
/** The set's own look: its fill, stroke and stroke width, its corners' radius (numbers in canvas pixels, as text), and its
 * opacity, effects (see setLook.ts), angle and export settings. */
export type SetLook = { fill?: string; stroke?: string; width?: string; radius?: string; opacity?: string; effects?: string; angle?: string; exports?: string };
export type ComponentSet = { key: string; name: string; props: { name: string; values: string[] }[]; variants: Variant[]; look?: SetLook };

/** Every component set in the file (its artboards' sources). */
export function setsOf(sources: string[]): Map<string, ComponentSet> {
  const out = new Map<string, ComponentSet>();
  const seen = new Set<string>();
  const orders = new Map<string, Record<string, string[]>>();
  for (const src of sources) {
    if (!src.includes(`${SET_ATTR}="`)) continue;
    for (const n of parseSvg(src).nodes) {
      const [key, main] = [attr(n, SET_ATTR), attr(n, SYMBOL_ATTR)];
      if (!key || !main || seen.has(main)) continue;
      seen.add(main);
      const set = out.get(key) ?? { key, name: attr(n, SET_NAME) ?? 'Component', props: [], variants: [] };
      out.set(key, set);
      const values = parseValues(attr(n, VARIANT_ATTR));
      set.variants.push({ key: main, values });
      const look = attr(n, SET_LOOK);
      if (look) set.look ??= parseValues(look) as SetLook;
      const order = attr(n, VALUES_ATTR);
      if (order && !orders.has(key)) orders.set(key, readOrder(order));
      for (const [k, v] of Object.entries(values)) {
        const p = set.props.find((x) => x.name === k);
        if (!p) set.props.push({ name: k, values: [v] });
        else if (!p.values.includes(v)) p.values.push(v);
      }
    }
  }
  for (const [key, order] of orders)
    for (const p of out.get(key)?.props ?? []) {
      const at = (v: string) => (order[p.name]?.includes(v) ? order[p.name].indexOf(v) : Infinity);
      if (order[p.name])
        p.values = p.values
          .map((v, i) => ({ v, i }))
          .sort((a, b) => (at(a.v) === at(b.v) ? a.i - b.i : at(a.v) - at(b.v)))
          .map((x) => x.v);
    }
  return out;
}
const readOrder = (v: string) => Object.fromEntries(Object.entries(parseValues(v)).map(([k, list]) => [k, list.split('|')]));

/** The variant to show when `prop` becomes `value`: one that has it, and as many of the other values as it can. */
export function variantFor(set: ComponentSet, from: string, prop: string, value: string): string | null {
  const now = set.variants.find((v) => v.key === from)?.values ?? {};
  let best: { key: string; same: number } | null = null;
  for (const v of set.variants) {
    if (v.values[prop] !== value) continue;
    const same = Object.entries(now).filter(([k, x]) => k !== prop && v.values[k] === x).length;
    if (!best || same > best.same) best = { key: v.key, same };
  }
  return best?.key ?? null;
}

/** Variants with exactly the same values: Figma warns about those (an instance can only ever show the first). */
export const clashes = (set: ComponentSet) => {
  const seen = new Set<string>();
  return set.variants.some((v) => {
    const k = JSON.stringify(Object.entries(v.values).sort());
    return seen.has(k) || !seen.add(k);
  });
};

/** Values for components becoming one set: "Icon/Small/On" names give a property for each part, like Figma's. */
export function valuesFromNames(names: string[]): { name: string; values: Values[] } {
  const parts = names.map((n) =>
    n
      .split('/')
      .map((p) => cleanValue(p))
      .filter(Boolean),
  );
  const deep = Math.max(...parts.map((p) => p.length));
  if (deep > 1 && parts.every((p) => p.length === deep && p[0] === parts[0][0]))
    return { name: parts[0][0], values: parts.map((p) => Object.fromEntries(p.slice(1).map((v, i) => [`Property ${i + 1}`, v]))) };
  const used = new Set<string>();
  return {
    name: names[0],
    values: names.map((n) => {
      const base = cleanValue(n.replace(/\//g, ' ')) || 'Variant';
      let v = base;
      for (let i = 2; used.has(v); i++) v = `${base} ${i}`;
      used.add(v);
      return { 'Property 1': v };
    }),
  };
}

/** Changes main components in one artboard: `change` gives a main's set, name and values (null: out of its set). */
function editMains(source: string, change: (key: string, n: SvgNode) => { set: string; name: string; values: Values } | null | undefined): string {
  if (!source.includes(`${SYMBOL_ATTR}="`)) return source;
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const n of doc.nodes) {
    const key = attr(n, SYMBOL_ATTR);
    if (!key) continue;
    const next = change(key, n);
    if (next === undefined) continue;
    if (next)
      edits.push(
        setAttrEdit(n, SET_ATTR, next.set),
        setAttrEdit(n, SET_NAME, next.name),
        setAttrEdit(n, VARIANT_ATTR, writeValues(next.values)),
        setAttrEdit(n, 'data-name', valuesName(next.values) || next.name),
      );
    else edits.push(...SET_NOTES.map((k) => removeAttrEdit(source, n, k)).filter((e): e is TextEdit => !!e));
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** Combine as variants: the components (by key, with their values) become one set. Run on every artboard. */
export const combine = (source: string, set: string, name: string, values: Map<string, Values>) =>
  editMains(source, (key) => (values.has(key) ? { set, name, values: values.get(key)! } : undefined));

const inSet = (set: string, change: (values: Values, key: string, name: string) => { name?: string; values?: Values } | null) => (key: string, n: SvgNode) => {
  if (attr(n, SET_ATTR) !== set) return undefined;
  const [name, values] = [attr(n, SET_NAME) ?? 'Component', parseValues(attr(n, VARIANT_ATTR))];
  const next = change(values, key, name);
  return next && { set, name: next.name ?? name, values: next.values ?? values };
};

/** The changes a set takes, each run on every artboard. */
export const renameSet = (source: string, set: string, name: string) => {
  const next = cleanValue(name);
  if (!next) return source;
  const out = editMains(
    source,
    inSet(set, () => ({ name: next })),
  );
  return out;
};
export const setVariantValue = (source: string, set: string, main: string, prop: string, value: string) => {
  const next = cleanValue(value);
  return next
    ? editMains(
        source,
        inSet(set, (v, key) => ({ values: key === main ? { ...v, [prop]: next } : v })),
      )
    : source;
};
/** A variant's name typed in Layers: its values, in order ("Small, On"); a part left out stays as it is. */
export const renameVariant = (source: string, set: string, main: string, name: string) => {
  const parts = name.split(',').map(cleanValue);
  return editMains(
    source,
    inSet(set, (v, key) => {
      const props = Object.keys(v);
      // (One property: the whole name is its value, commas and all.)
      const next = props.length === 1 ? [cleanValue(name)] : parts;
      return { values: key === main ? Object.fromEntries(props.map((p, i) => [p, next[i] || v[p]])) : v };
    }),
  );
};
/** Renames a value everywhere in the set. */
export const renameValue = (source: string, set: string, prop: string, from: string, to: string) => {
  const next = cleanValue(to);
  if (!next) return source;
  const out = editMains(
    source,
    inSet(set, (v) => ({ values: v[prop] === from ? { ...v, [prop]: next } : v })),
  );
  const order = setNote(out, set, VALUES_ATTR);
  const list = order ? readOrder(order) : null;
  return list?.[prop] ? orderValues(out, set, prop, [...new Set(list[prop].map((v) => (v === from ? next : v)))]) : out;
};
export const addProperty = (source: string, set: string, prop: string) =>
  editMains(
    source,
    inSet(set, (v) => ({ values: { ...v, [prop]: 'Default' } })),
  );
export const removeProperty = (source: string, set: string, prop: string) =>
  editMains(
    source,
    inSet(set, (v) => ({ values: Object.fromEntries(Object.entries(v).filter(([k]) => k !== prop)) })),
  );
export const renameProperty = (source: string, set: string, prop: string, name: string) => {
  const next = cleanValue(name);
  if (!next || next === prop) return source;
  return editMains(
    source,
    inSet(set, (v) => (next in v ? { values: v } : { values: Object.fromEntries(Object.entries(v).map(([k, x]) => [k === prop ? next : k, x])) })),
  );
};
/** A note the whole set shares, from the first of its variants here that has it. */
const setNote = (source: string, set: string, name: string) =>
  source.includes(`${name}="`) ? parseSvg(source).nodes.flatMap((n) => (attr(n, SET_ATTR) === set ? (attr(n, name) ?? []) : []))[0] : undefined;
const putSetNote = (source: string, set: string, name: string, value: string | null) => {
  if (!source.includes(`${SET_ATTR}="${set}"`)) return source;
  const edits = parseSvg(source).nodes.flatMap((n) => {
    const e = attr(n, SET_ATTR) !== set ? null : value ? setAttrEdit(n, name, value) : removeAttrEdit(source, n, name);
    return e ? [e] : [];
  });
  return edits.length ? applyEdits(source, edits) : source;
};
/** The properties in another order, like dragging them in Figma: the variants' names follow. */
export const orderProperties = (source: string, set: string, props: string[]) =>
  editMains(
    source,
    inSet(set, (v) => ({
      values: Object.fromEntries([...props.filter((p) => p in v), ...Object.keys(v).filter((p) => !props.includes(p))].map((p) => [p, v[p]])),
    })),
  );
/** A property's values in another order (what an instance's list shows). */
export const orderValues = (source: string, set: string, prop: string, values: string[]) => {
  const now = readOrder(setNote(source, set, VALUES_ATTR) ?? '');
  return putSetNote(source, set, VALUES_ATTR, writeValues(Object.fromEntries(Object.entries({ ...now, [prop]: values }).map(([k, v]) => [k, v.join('|')]))));
};
/** The set's own fill and stroke. */
export const lookSet = (source: string, set: string, look: SetLook) =>
  putSetNote(source, set, SET_LOOK, writeValues(Object.fromEntries(Object.entries(look).filter(([, v]) => v)) as Values) || null);
export const leaveSet = (source: string, main: string) => editMains(source, (key) => (key === main ? null : undefined));

/** A free name: "Property 2" when there's a "Property 1". */
export const freeName = (base: string, used: string[], from = 1) => {
  let i = from;
  while (used.includes(`${base} ${i}`)) i++;
  return `${base} ${i}`;
};

/**
 * Add variant: a copy of the picked main just after it, in its set (a component on its own starts one), placed below, or
 * beside when there's no room. `set` is that set as it is across the whole file.
 */
/** `loose`: the other free layers, whose variants of the set the new one goes below too. */
export function addVariant(source: string, ids: number[], set: ComponentSet | null, loose: string[] = []): (EditResult & { set: string }) | null {
  const doc = parseSvg(source);
  const main = symbolOf(doc, ids);
  const key = main ? attr(main, SYMBOL_ATTR) : undefined;
  if (!main || !key) return null;
  const box = selectionBounds(doc, shapesWithin(doc, main));
  if (!box) return null;
  const setKey = set?.key ?? newComponentKey();
  const name = set?.name ?? cleanValue(attr(main, 'data-name') ?? 'Component');
  const own = set ? parseValues(attr(main, VARIANT_ATTR)) : { 'Property 1': 'Default' };
  const first = Object.keys(own)[0] ?? 'Property 1';
  const used = set?.variants.map((v) => v.values[first]) ?? [];
  let k = 2;
  while (used.includes(`Variant${k}`)) k++;
  const start = set ? source : combine(source, setKey, name, new Map([[key, own]]));
  const d1 = parseSvg(start);
  const from = d1.nodes[main.id];
  const fresh = newComponentKey();
  const copied = start.slice(from.start, from.end).replace(`${SYMBOL_ATTR}="${key}"`, `${SYMBOL_ATTR}="${fresh}"`);
  let next = applyEdits(start, [{ start: from.end, end: from.end, text: copied }]);
  next = combine(next, setKey, name, new Map([[fresh, { ...own, [first]: `Variant${k}` }]]));
  const d2 = parseSvg(next);
  const g = d2.nodes.find((n) => attr(n, SYMBOL_ATTR) === fresh);
  if (!g) return null;
  const [vx, vy, vw, vh] = viewBoxOf(d2);
  const [w, h] = [box[2] - box[0], box[3] - box[1]];
  // Under the lowest variant here, else to the right of them all.
  const here = d2.nodes
    .filter((n) => n !== g && attr(n, SET_ATTR) === setKey)
    .map((n) => selectionBounds(d2, shapesWithin(d2, n))!)
    .filter(Boolean);
  for (const src of loose) {
    if (!src.includes(`${SET_ATTR}="${setKey}"`)) continue;
    const d = parseSvg(src);
    for (const n of d.nodes) {
      const b = attr(n, SET_ATTR) === setKey && selectionBounds(d, shapesWithin(d, n));
      if (b) here.push(b);
    }
  }
  // With the gap the others have, or like Figma's: 20, less for small ones.
  const now = spacingOf(
    here.map((b, i) => ({ ids: [i], box: [b[0], b[1], b[2], b[3]] })),
    0.5,
  );
  const usual = Math.min(20, Math.max(w, h) * 0.2);
  const gap = now?.gapY ?? now?.gapX ?? (usual >= 2 ? Math.round(usual) : usual);
  const low = Math.max(...here.map((b) => b[3]));
  const right = Math.max(...here.map((b) => b[2]));
  const free = attr(d2.root!, 'overflow') === 'visible';
  const down = free || low + gap + h <= vy + vh || right + gap + w > vx + vw;
  next = translateNodes(next, shapesWithin(d2, g), down ? 0 : right + gap - box[0], down ? low + gap - box[1] : 0);
  const d3 = parseSvg(next);
  return { source: next, select: shapesWithin(d3, d3.nodes[g.id]), set: setKey };
}

/* ------------------------------------------------------- layer properties */

export type LayerProp = { kind: PropKind; name: string; on?: boolean; text?: string; component?: string; at: number[]; prefer?: string[] };
/** A component inside an instance, with its own properties, like Figma's exposed nested instances. `index`: its place in SWAPS_ATTR. */
export type Nested = { id: number; index: number; name: string; key: string; props: LayerProp[] };

/** Whether a layer is drawn by a component inside `g` (not by `g` itself). */
function inNested(doc: SvgDoc, n: SvgNode, g: SvgNode): boolean {
  for (let p = n.parent; p !== null && p !== g.id; p = doc.nodes[p].parent) if (attr(doc.nodes[p], INSTANCE_ATTR) !== undefined) return true;
  return false;
}

const nestedIn = (doc: SvgDoc, g: SvgNode) =>
  doc.nodes.filter((n) => n.start > g.start && n.end <= g.end && attr(n, INSTANCE_ATTR) !== undefined && !inNested(doc, n, g));
/** The components inside a main, and whether its instances show their properties. */
export const exposable = (doc: SvgDoc, main: SvgNode) =>
  nestedIn(doc, main).map((n) => ({ id: n.id, name: attr(n, 'data-name') ?? 'Component', key: attr(n, INSTANCE_ATTR)!, on: attr(n, EXPOSE_ATTR) !== 'off' }));
/** The properties in the order their main gives them. */
export const inOrder = (props: LayerProp[], order: string | undefined) => {
  const list = order?.split(';') ?? [];
  const at = (p: LayerProp) => (list.includes(`${p.kind}:${p.name}`) ? list.indexOf(`${p.kind}:${p.name}`) : list.length);
  return props
    .map((p, i) => ({ p, i }))
    .sort((a, b) => at(a.p) - at(b.p) || a.i - b.i)
    .map((x) => x.p);
};
/** Notes on a main (by key) or on layers in it (by node), run on every artboard. Null takes one off. */
export const noteMain = (source: string, keys: string[], name: string, value: string | null) => {
  if (!source.includes(`${SYMBOL_ATTR}="`)) return source;
  const edits = parseSvg(source).nodes.flatMap((n) => {
    const e = !keys.includes(attr(n, SYMBOL_ATTR) ?? '') ? null : value ? setAttrEdit(n, name, value) : removeAttrEdit(source, n, name);
    return e ? [e] : [];
  });
  return edits.length ? applyEdits(source, edits) : source;
};
export { ORDER_ATTR };

/** The components inside an instance (not the ones inside those). */
export function nestedOf(doc: SvgDoc, g: SvgNode): Nested[] {
  if (attr(g, INSTANCE_ATTR) === undefined) return [];
  return (
    nestedIn(doc, g)
      .map((n, index) => ({ n, index }))
      // One that's hidden, or kept out by its main, shows no properties, like Figma's.
      .filter(({ n }) => attr(n, EXPOSE_ATTR) !== 'off' && !shapesWithin(doc, n).every((id) => attr(doc.nodes[id], 'visibility') === 'hidden'))
      .map(({ n, index }) => ({
        id: n.id,
        index,
        name: attr(n, 'data-name') ?? 'Component',
        key: attr(n, INSTANCE_ATTR)!,
        props: layerProps(doc, n).filter((p) => p.kind !== 'swap'),
      }))
  );
}

/** The layer properties of a main or an instance, with the values it has now. */
export function layerProps(doc: SvgDoc, g: SvgNode): LayerProp[] {
  const out = new Map<string, LayerProp>();
  for (const n of doc.nodes) {
    if (n.start <= g.start || n.end > g.end || inNested(doc, n, g)) continue;
    for (const kind of Object.keys(PROP_ATTR) as PropKind[]) {
      const name = attr(n, PROP_ATTR[kind]);
      if (name === undefined) continue;
      const id = `${kind}:${name}`;
      const p = out.get(id) ?? { kind, name, at: [] };
      out.set(id, p);
      p.at.push(n.id);
      if (kind === 'show') p.on = p.on || (attr(n, 'visibility') !== 'hidden' && attr(n, 'display') !== 'none');
      else if (kind === 'text') p.text ??= textOf(n)?.text ?? '';
      else {
        p.component ??= attr(n, INSTANCE_ATTR);
        p.prefer ??= attr(n, PREFER_ATTR)?.split(',').filter(Boolean);
      }
    }
  }
  return [...out.values()];
}

/** What the picked layers inside a main can become a property of. */
export function propKindsFor(doc: SvgDoc, ids: number[]): PropKind[] {
  const main = mainAround(doc, ids);
  if (!main) return [];
  const inner = instanceOf(doc, ids[0]);
  const own = shapesWithin(doc, main);
  const all = own.every((id) => ids.includes(id));
  // A component inside this one can be swapped; its own layers belong to its own main.
  if (inner) {
    const whole = ids.every((id) => instanceOf(doc, id) === inner) && shapesWithin(doc, inner).every((id) => ids.includes(id));
    return whole && attr(inner, PROP_ATTR.swap) === undefined ? ['swap'] : [];
  }
  if (ids.some((id) => instanceOf(doc, id)) || (all && own.length > 1)) return [];
  // (Not one it already is.)
  const kinds: PropKind[] = ids.length === 1 && textOf(doc.nodes[ids[0]]) ? ['show', 'text'] : ['show'];
  return kinds.filter((k) => !ids.every((id) => attr(doc.nodes[id], PROP_ATTR[k]) !== undefined));
}

/** The main component all of the picked shapes are in, if any. */
function mainAround(doc: SvgDoc, ids: number[]): SvgNode | null {
  const main = ids.length ? doc.nodes.find((n) => attr(n, SYMBOL_ATTR) !== undefined && shapesWithin(doc, n).includes(ids[0])) : undefined;
  if (!main) return null;
  const own = new Set(shapesWithin(doc, main));
  return ids.every((id) => own.has(id)) ? main : null;
}

/** Makes the picked layers a property of their main component. */
export function makeProp(source: string, ids: number[], kind: PropKind): string {
  const doc = parseSvg(source);
  const main = mainAround(doc, ids);
  if (!main) return source;
  const used = layerProps(doc, main).map((p) => p.name);
  const at = kind === 'swap' ? [instanceOf(doc, ids[0])!] : ids.map((id) => doc.nodes[id]);
  const layer = cleanValue(attr(at[0], 'data-name') ?? '') || 'Layer';
  const base = kind === 'show' ? `Show ${layer}` : layer;
  const name = used.includes(base) ? freeName(base, used, 2) : base;
  return applyEdits(
    source,
    at.map((n) => setAttrEdit(n, PROP_ATTR[kind], name)),
  );
}

/** Renames a layer property (null removes it), in a main and the other variants of its set. Run on every artboard. */
export function renameProp(source: string, main: string, set: string | null, kind: PropKind, from: string, to: string | null): string {
  const name = to === null ? null : cleanValue(to);
  if (name === '' || !source.includes(PROP_ATTR[kind])) return source;
  const doc = parseSvg(source);
  const homes = doc.nodes.filter((n) => attr(n, SYMBOL_ATTR) !== undefined && (attr(n, SYMBOL_ATTR) === main || (set !== null && attr(n, SET_ATTR) === set)));
  const edits: TextEdit[] = [];
  for (const g of homes)
    for (const n of doc.nodes)
      if (n.start > g.start && n.end <= g.end && attr(n, PROP_ATTR[kind]) === from) {
        const e = name === null ? removeAttrEdit(source, n, PROP_ATTR[kind]) : setAttrEdit(n, PROP_ATTR[kind], name);
        if (e) edits.push(e);
      }
  return edits.length ? applyEdits(source, edits) : source;
}

/** Shows or hides an instance's layers that follow a property (`at`: those layers). */
export function setShown(source: string, at: number[], on: boolean): string {
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const id of at) {
    const n = doc.nodes[id];
    const e = on ? removeAttrEdit(source, n, 'visibility') : setAttrEdit(n, 'visibility', 'hidden');
    if (e) edits.push(e);
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** Swaps a component inside an instance, by its property or its place there. (The next refresh draws it.) */
export function setSwap(source: string, ids: number[], prop: string | number, key: string): string {
  const doc = parseSvg(source);
  const inst = instanceOf(doc, ids[0]);
  if (!inst) return source;
  const made = inst.children.map((c) => doc.nodes[c]).find((c) => attr(c, 'data-mvs-made') !== undefined);
  if (!made) return source;
  const inner = parseSvg(`<svg>${source.slice(made.openEnd, made.closeStart)}</svg>`);
  const now = new Map(
    (attr(inst, SWAPS_ATTR) ?? '')
      .split(';')
      .filter(Boolean)
      .map((p) => p.split(':') as [string, string]),
  );
  nestedInstances(inner).forEach((n, i) => {
    if (typeof prop === 'number' ? i === prop : attr(n, PROP_ATTR.swap) === prop) now.set(String(i), key);
  });
  return applyEdits(source, [setAttrEdit(inst, SWAPS_ATTR, [...now].map(([i, k]) => `${i}:${k}`).join(';'))]);
}
