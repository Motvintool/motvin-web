import { duplicateNodes, selectionBounds, shapesWithin, type EditResult } from './edit';
import { fmt } from './pathData';
import { applyEdits, attr, parseSvg, removeAttrEdit, setAttrEdit, SHAPE_TAGS, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { multiply, parseTransform, type Matrix } from './transform';
import { MADE_ATTR } from './warp';

/**
 * Symbols, like Illustrator's: a master group and placed copies (instances) that redraw from it, so a change to the
 * master shows in every copy. A copy moves as a whole (its own transform); its shapes come from the master.
 *
 *   <g data-mvs-symbol="s1" data-name="Symbol 1">…the shapes…</g>
 *   <g data-mvs-instance="s1" transform="translate(40 0)" data-name="Symbol 1 copy"><g data-mvs-made="symbol">…</g></g>
 */
export const SYMBOL_ATTR = 'data-mvs-symbol';
export const INSTANCE_ATTR = 'data-mvs-instance';

const topOf = (doc: SvgDoc, id: number) => {
  let n = doc.nodes[id];
  while (n && n.parent !== null && doc.nodes[n.parent].parent !== null) n = doc.nodes[n.parent];
  return n;
};

/** The symbol master or copy the picked shapes are in, if any. */
export function symbolOf(doc: SvgDoc, ids: number[]): SvgNode | null {
  for (const id of ids)
    for (let n: SvgNode | undefined = doc.nodes[id]; n; n = n.parent !== null ? doc.nodes[n.parent] : undefined)
      if (n.tag === 'g' && (attr(n, SYMBOL_ATTR) !== undefined || attr(n, INSTANCE_ATTR) !== undefined)) return n;
  return null;
}

/** Makes the picked shapes (their top groups) a symbol master. */
export function makeSymbol(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  if (symbolOf(doc, ids)) return { source, select: ids };
  const nodes = [...new Set(ids.map((id) => topOf(doc, id)?.id).filter((id): id is number => id !== undefined))]
    .map((id) => doc.nodes[id])
    .filter((n) => n && n.parent !== null)
    .sort((a, b) => a.start - b.start);
  if (!nodes.length) return { source, select: ids };
  const names = new Set(doc.nodes.map((n) => attr(n, 'data-name')).filter(Boolean));
  let k = 1;
  while (names.has(`Component ${k}`)) k++;
  const key = newComponentKey();
  const first = nodes[0];
  const indent = source.slice(source.lastIndexOf('\n', first.start - 1) + 1, first.start).match(/^\s*/)?.[0] ?? '  ';
  const inner = nodes.map((n) => indent + '  ' + source.slice(n.start, n.end)).join('\n');
  const group = `<g ${SYMBOL_ATTR}="${key}" data-name="Component ${k}">\n${inner}\n${indent}</g>`;
  const next = applyEdits(
    source,
    nodes.map((n, i) => ({ start: n.start, end: n.end, text: i === 0 ? group : '' })),
  ).replace(/\n\s*\n/g, '\n');
  const after = parseSvg(next);
  const g = after.nodes.find((n) => attr(n, SYMBOL_ATTR) === key);
  return { source: next, select: g ? shapesWithin(after, g) : ids };
}

/** Places a copy of the picked symbol, `dx`/`dy` from the one picked, and picks it. */
export function placeInstance(source: string, ids: number[], dx: number, dy: number): EditResult {
  const doc = parseSvg(source);
  const from = symbolOf(doc, ids);
  if (!from) return { source, select: ids };
  const key = attr(from, SYMBOL_ATTR) ?? attr(from, INSTANCE_ATTR)!;
  const master = doc.nodes.find((n) => attr(n, SYMBOL_ATTR) === key);
  if (!master) return { source, select: ids };
  const m = parseTransform(attr(from, 'transform'));
  const [x, y] = attr(from, INSTANCE_ATTR) !== undefined ? [m[4], m[5]] : [0, 0];
  // An instance takes its main component's name, like Figma's.
  const name = attr(master, 'data-name') ?? 'Component';
  const copy = `<g ${INSTANCE_ATTR}="${key}" transform="translate(${fmt(x + dx)} ${fmt(y + dy)})" data-name="${name}"><g ${MADE_ATTR}="symbol"></g></g>`;
  const next = refreshSymbols(applyEdits(source, [{ start: from.end, end: from.end, text: copy }]));
  const after = parseSvg(next);
  const g = after.nodes.find((n) => n.start >= from.end && attr(n, INSTANCE_ATTR) === key);
  return { source: next, select: g ? shapesWithin(after, g) : ids };
}

/**
 * ⌘D or an Option-drag, like Figma: a main component picked whole gives an instance of it, in place (a main is never
 * copied, so its key stays one); anything else is copied as it is.
 */
export function duplicateOrInstance(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  const main = symbolOf(doc, ids);
  if (main && attr(main, SYMBOL_ATTR) !== undefined) {
    const all = shapesWithin(doc, main);
    if (all.length === ids.length && all.every((id) => ids.includes(id))) return placeInstance(source, ids, 0, 0);
  }
  return duplicateNodes(source, ids);
}

/** Breaks a copy's link: it becomes a plain group of its own shapes. A master stops being one (copies keep its last look). */
export function detachSymbol(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const g = symbolOf(doc, ids);
  if (!g) return source;
  const edits: TextEdit[] = [];
  for (const name of [SYMBOL_ATTR, INSTANCE_ATTR]) {
    const a = g.attrs.find((x) => x.name === name);
    if (a) edits.push({ start: a.start, end: a.end, text: '' });
  }
  for (const c of g.children) {
    const made = doc.nodes[c];
    if (attr(made, MADE_ATTR) === undefined) continue;
    // Its drawing becomes the group's own layers, like Figma: no extra wrapper, plain layer names, no override notes.
    edits.push({ start: made.start, end: made.openEnd, text: '' }, { start: made.closeStart, end: made.end, text: '' });
    for (const d of shapesWithin(doc, made).concat(doc.nodes.filter((n) => n.tag === 'g' && n.start > made.start && n.end <= made.end).map((n) => n.id)))
      for (const a of doc.nodes[d].attrs)
        if (a.name === DRAWN_ATTR || (a.name === 'data-name' && a.value === 'copy')) edits.push({ start: a.start, end: a.end, text: '' });
  }
  return applyEdits(source, edits);
}

/** An instance's transform, written as a plain translate when that's all it is. */
const writeMatrix = (m: Matrix): string =>
  Math.abs(m[0] - 1) < 1e-9 && Math.abs(m[3] - 1) < 1e-9 && Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9
    ? `translate(${fmt(m[4])} ${fmt(m[5])})`
    : `matrix(${m.map((v) => fmt(v, 5)).join(' ')})`;

/** A new component key, unique across the file's artboards. */
export const newComponentKey = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** The instance a shape sits in (the outermost), if any. */
export function instanceOf(doc: SvgDoc, id: number): SvgNode | null {
  let inst: SvgNode | null = null;
  for (let n: SvgNode | undefined = doc.nodes[id]; n; n = n.parent !== null ? doc.nodes[n.parent] : undefined)
    if (attr(n, INSTANCE_ATTR) !== undefined) inst = n;
  return inst;
}

/**
 * Resizes picked instances as wholes, like Figma: their transform scales about `origin`, so they keep following
 * the main component. Gives the ids left to resize the usual way, and the edits.
 */
export function scaleInstances(doc: SvgDoc, ids: number[], sx: number, sy: number, origin: [number, number]): { rest: number[]; edits: TextEdit[] } {
  const rest: number[] = [];
  const insts = new Map<number, SvgNode>();
  for (const id of ids) {
    const inst = instanceOf(doc, id);
    if (inst) insts.set(inst.id, inst);
    else rest.push(id);
  }
  const s: Matrix = [sx, 0, 0, sy, origin[0] - sx * origin[0], origin[1] - sy * origin[1]];
  const edits = [...insts.values()].map((g) => setAttrEdit(g, 'transform', writeMatrix(multiply(s, parseTransform(attr(g, 'transform'))))));
  return { rest, edits };
}

/** Turns picked instances as wholes about `center` (their transform), like Figma; gives the ids left and the edits. */
export function rotateInstances(doc: SvgDoc, ids: number[], degrees: number, center: [number, number]): { rest: number[]; edits: TextEdit[] } {
  const rest: number[] = [];
  const insts = new Map<number, SvgNode>();
  for (const id of ids) {
    const inst = instanceOf(doc, id);
    if (inst) insts.set(inst.id, inst);
    else rest.push(id);
  }
  const a = (degrees * Math.PI) / 180;
  const [c, sn] = [Math.cos(a), Math.sin(a)];
  const [cx, cy] = center;
  const r: Matrix = [c, sn, -sn, c, cx - c * cx + sn * cy, cy - sn * cx - c * cy];
  const edits = [...insts.values()].map((g) => setAttrEdit(g, 'transform', writeMatrix(multiply(r, parseTransform(attr(g, 'transform'))))));
  return { rest, edits };
}

/**
 * Moves picked copies as wholes: their translate changes, so the shapes (drawn from the master) stay as they are.
 * Gives the ids left to move the usual way, and the edits.
 */
export function moveInstances(doc: SvgDoc, ids: number[], dx: number, dy: number): { rest: number[]; edits: TextEdit[] } {
  const rest: number[] = [];
  const moved = new Map<number, SvgNode>();
  for (const id of ids) {
    const inst = instanceOf(doc, id);
    if (inst) moved.set(inst.id, inst);
    else rest.push(id);
  }
  const shift = new Map<number, [number, number]>([...moved.keys()].map((id) => [id, [dx, dy]]));
  // A whole master moved: its copies are drawn from it, so they step back to stay where they are.
  const picked = new Set(rest);
  for (const master of doc.nodes.filter((n) => attr(n, SYMBOL_ATTR) !== undefined)) {
    const own = shapesWithin(doc, master);
    if (!own.length || !own.every((id) => picked.has(id))) continue;
    for (const inst of doc.nodes.filter((n) => attr(n, INSTANCE_ATTR) === attr(master, SYMBOL_ATTR))) {
      const [sx, sy] = shift.get(inst.id) ?? [0, 0];
      shift.set(inst.id, [sx - dx, sy - dy]);
    }
  }
  const edits: TextEdit[] = [];
  for (const [id, [sx, sy]] of shift) {
    if (!sx && !sy) continue;
    const g = doc.nodes[id];
    const m = parseTransform(attr(g, 'transform'));
    edits.push(setAttrEdit(g, 'transform', writeMatrix([m[0], m[1], m[2], m[3], m[4] + sx, m[5] + sy])));
  }
  return { rest, edits };
}

/**
 * A copied main component (⌘D, paste) becomes a main component of its own, like Figma's: the second one with a key
 * gets a new key and the next "Component n" name (a name you gave is kept).
 */
/**
 * A copied artboard's main components become new components (fresh keys; an automatic "Component n" name takes the
 * next free number), like duplicating a main in Figma. `files` are the file's other artboards' sources.
 */
export function rekeyMains(source: string, files: string[]): string {
  if (!source.includes(SYMBOL_ATTR)) return source;
  const taken = new Set<string>();
  const names = new Set<string>();
  for (const f of files)
    for (const [k, v] of mastersOf(f)) {
      taken.add(k);
      names.add(v.name);
    }
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const n of doc.nodes.filter((x) => attr(x, SYMBOL_ATTR) !== undefined)) {
    const key = attr(n, SYMBOL_ATTR)!;
    if (!taken.has(key)) continue;
    let fresh = newComponentKey();
    while (taken.has(fresh)) fresh = newComponentKey();
    taken.add(fresh);
    edits.push(setAttrEdit(n, SYMBOL_ATTR, fresh));
    const name = attr(n, 'data-name') ?? '';
    if (/^Component \d+$/.test(name)) {
      let m = 1;
      while (names.has(`Component ${m}`)) m++;
      names.add(`Component ${m}`);
      edits.push(setAttrEdit(n, 'data-name', `Component ${m}`));
    }
  }
  return edits.length ? applyEdits(source, edits) : source;
}

function uniqueMains(source: string): string {
  if (!source.includes(SYMBOL_ATTR)) return source;
  const doc = parseSvg(source);
  const mains = doc.nodes.filter((n) => attr(n, SYMBOL_ATTR) !== undefined);
  const keys = new Set<string>();
  const used = new Set(mains.map((n) => attr(n, SYMBOL_ATTR)!));
  const names = new Set(mains.map((n) => attr(n, 'data-name') ?? ''));
  const edits: TextEdit[] = [];
  for (const n of mains) {
    const key = attr(n, SYMBOL_ATTR)!;
    if (!keys.has(key)) {
      keys.add(key);
      continue;
    }
    let fresh = newComponentKey();
    while (used.has(fresh)) fresh = newComponentKey();
    used.add(fresh);
    edits.push(setAttrEdit(n, SYMBOL_ATTR, fresh));
    const name = attr(n, 'data-name') ?? '';
    if (/^Component \d+$/.test(name)) {
      let m = 1;
      while (names.has(`Component ${m}`)) m++;
      names.add(`Component ${m}`);
      edits.push(setAttrEdit(n, 'data-name', `Component ${m}`));
    }
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** Main components by key: the markup of what's inside each (for instances in other artboards to draw from). */
/** `defs`: the gradients, pictures and filters its drawing points at, for an instance in an artboard without them. */
export type Masters = Map<string, { inner: string; name: string; defs?: Map<string, string> }>;

/** The definitions (by id) markup points at with url(#…), and the ones those point at in turn. */
function referencedDefs(source: string, doc: SvgDoc, markup: string): Map<string, string> {
  const out = new Map<string, string>();
  const queue = [...markup.matchAll(/url\(#([\w-]+)\)/g)].map((m) => m[1]);
  while (queue.length) {
    const id = queue.shift()!;
    if (out.has(id)) continue;
    const n = doc.nodes.find((d) => attr(d, 'id') === id);
    if (!n) continue;
    const text = source.slice(n.start, n.end);
    out.set(id, text);
    queue.push(...[...text.matchAll(/url\(#([\w-]+)\)/g)].map((m) => m[1]));
  }
  return out;
}

export function mastersOf(source: string): Masters {
  const out: Masters = new Map();
  if (!source.includes(SYMBOL_ATTR)) return out;
  const doc = parseSvg(source);
  for (const n of doc.nodes) {
    const key = attr(n, SYMBOL_ATTR);
    if (key && !out.has(key)) {
      const inner = n.children.map((c) => source.slice(doc.nodes[c].start, doc.nodes[c].end)).join('');
      out.set(key, { inner, name: attr(n, 'data-name') ?? 'Component', defs: inner.includes('url(#') ? referencedDefs(source, doc, inner) : undefined });
    }
  }
  return out;
}

/** What an instance draws: the main's shapes, without the main's own notes. */
// Like Figma, an instance's layers keep the main's layer names; one without a name is marked "copy" so it isn't
// given a name of its own.
const instanceMarkup = (inner: string) =>
  inner
    .replace(/ data-mvs-(?:live|fx|symbol|m)="[^"]*"/g, '')
    .replace(/<(path|line|polyline|polygon|circle|ellipse|rect|g|text)(?=[\s/>])([^>]*)>/g, (m, tag: string, rest: string) =>
      / data-name="/.test(rest) ? m : `<${tag} data-name="copy"${rest}>`,
    );

/** On each drawn shape of an instance: a fingerprint of the main's values it was drawn from (attr:hash;…). */
export const DRAWN_ATTR = 'data-mvs-m';
const SKIP = new Set(['data-name', DRAWN_ATTR]);

const hash = (v: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < v.length; i++) h = Math.imul(h ^ v.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
};

const leaves = (doc: SvgDoc) => doc.nodes.filter((n) => n.parent !== null && SHAPE_TAGS.has(n.tag));

/**
 * Draws an instance from its main, like Figma: a value changed on the instance (fill, stroke, text, a moved or
 * resized shape inside it, hidden) is an override and stays; everything else follows the main. Each drawn shape
 * remembers what the main had, so a later change to the main isn't mistaken for an override.
 */
function drawInstance(mainInner: string, current: string | null): string {
  const fresh = instanceMarkup(mainInner);
  const nextDoc = parseSvg(`<svg>${fresh}</svg>`);
  const next = leaves(nextDoc);
  const oldDoc = current ? parseSvg(`<svg>${current}</svg>`) : null;
  const old = oldDoc ? leaves(oldDoc) : [];
  const text = `<svg>${fresh}</svg>`;
  const edits: TextEdit[] = [];
  next.forEach((n, i) => {
    const mainVals = new Map(n.attrs.filter((a) => !SKIP.has(a.name)).map((a) => [a.name, a.value]));
    const was = old.length === next.length && old[i]?.tag === n.tag ? old[i] : null;
    const notes = new Map(
      (was ? (attr(was, DRAWN_ATTR) ?? '') : '')
        .split(';')
        .filter(Boolean)
        .map((p) => p.split(':') as [string, string]),
    );
    if (was && notes.size) {
      const names = new Set([...mainVals.keys(), ...was.attrs.map((a) => a.name)].filter((k) => !SKIP.has(k)));
      for (const k of names) {
        const own = attr(was, k);
        if (hash(own ?? '') === (notes.get(k) ?? hash(''))) continue;
        // An override: the instance's own value wins.
        if (own === undefined) {
          const e = removeAttrEdit(text, n, k);
          if (e) edits.push(e);
        } else edits.push(setAttrEdit(n, k, own));
      }
    }
    edits.push(setAttrEdit(n, DRAWN_ATTR, [...mainVals].map(([k, v]) => `${k}:${hash(v)}`).join(';')));
  });
  const out = applyEdits(text, edits);
  return out.slice(5, -6);
}

/** True when an instance has overrides (something on it differs from its main). */
export function hasOverrides(source: string, inst: SvgNode, masters: Masters): boolean {
  const key = attr(inst, INSTANCE_ATTR);
  const main = key ? masters.get(key) : undefined;
  if (!main) return false;
  const doc = parseSvg(source);
  const made = inst.children.map((c) => doc.nodes[c]).find((c) => attr(c, MADE_ATTR) !== undefined);
  if (!made) return false;
  const open = source.indexOf('>', made.start) + 1;
  const close = source.lastIndexOf('</g>', made.end - 1);
  const current = close > open ? source.slice(open, close) : '';
  return drawInstance(main.inner, current) !== drawInstance(main.inner, null);
}

/**
 * Redraws every instance from its main component, keeping its overrides. `external` holds main components from the
 * file's other artboards, so an instance can live in a different artboard from its main, like Figma.
 */
export function refreshSymbols(raw: string, external?: Masters): string {
  const source = uniqueMains(raw);
  if (!source.includes(INSTANCE_ATTR)) return source;
  const doc = parseSvg(source);
  const local = mastersOf(source);
  const edits: TextEdit[] = [];
  // Definitions a main in another artboard brings along (a picture, a gradient), added once where missing.
  const have = new Set(doc.nodes.map((n) => attr(n, 'id')).filter(Boolean));
  const bring = new Map<string, string>();
  const update = new Map<string, { node: SvgNode; text: string }>();
  for (const g of doc.nodes.filter((n) => attr(n, INSTANCE_ATTR) !== undefined)) {
    const key = attr(g, INSTANCE_ATTR)!;
    const main = local.get(key) ?? external?.get(key);
    if (main?.defs && !local.has(key))
      for (const [id, m] of main.defs) {
        if (!have.has(id)) {
          if (!bring.has(id)) bring.set(id, m);
          continue;
        }
        // Already here from before: the main changed its picture, so it follows. (Only pictures: their ids are
        // random, while other ids can repeat between artboards.)
        if (!/^mvs-(?:img|adj)-/.test(id)) continue;
        const here = doc.nodes.find((n) => attr(n, 'id') === id);
        if (here && !update.has(id) && source.slice(here.start, here.end) !== m) update.set(id, { node: here, text: m });
      }
    const made = g.children.map((c) => doc.nodes[c]).find((c) => attr(c, MADE_ATTR) !== undefined);
    // An instance whose main is gone keeps its last look (Restore main component brings the main back).
    if (!main || !made) continue;
    const open = source.indexOf('>', made.start) + 1;
    const close = source.lastIndexOf('</g>', made.end - 1);
    const current = close >= open ? source.slice(open, close) : null;
    const inner = drawInstance(main.inner, current);
    if (current === null) edits.push({ start: made.start, end: made.end, text: `<g ${MADE_ATTR}="symbol">${inner}</g>` });
    else if (current !== inner) edits.push({ start: open, end: close, text: inner });
  }
  for (const { node, text } of update.values()) edits.push({ start: node.start, end: node.end, text });
  if (bring.size && doc.root) {
    const markup = [...bring.values()].join('');
    const root = doc.root;
    const last = root.children.length ? doc.nodes[root.children[root.children.length - 1]] : null;
    edits.push(
      last?.tag === 'defs' && !last.selfClosing && attr(last, 'data-mvs-made') === undefined
        ? { start: last.closeStart, end: last.closeStart, text: markup }
        : { start: root.closeStart, end: root.closeStart, text: `<defs>${markup}</defs>` },
    );
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** Empties the picked instances' drawing, so the next refresh draws them fresh from their main. */
function clearDrawn(source: string, insts: SvgNode[], doc: SvgDoc, extra: (g: SvgNode) => TextEdit[] = () => []): string {
  const edits: TextEdit[] = [];
  for (const g of insts) {
    const made = g.children.map((c) => doc.nodes[c]).find((c) => attr(c, MADE_ATTR) !== undefined);
    if (made) edits.push({ start: made.start, end: made.end, text: `<g ${MADE_ATTR}="symbol"></g>` });
    edits.push(...extra(g));
  }
  return edits.length ? applyEdits(source, edits) : source;
}

const pickedInstances = (doc: SvgDoc, ids: number[]) => [
  ...new Map(
    ids
      .map((id) => instanceOf(doc, id))
      .filter((g): g is SvgNode => !!g)
      .map((g) => [g.id, g]),
  ).values(),
];

/** Reset instance, like Figma's: drops every override, so it looks like its main again. */
export function resetInstance(source: string, ids: number[], external?: Masters): string {
  const doc = parseSvg(source);
  return refreshSymbols(clearDrawn(source, pickedInstances(doc, ids), doc), external);
}

/** Swap instance, like Figma's: the picked instances draw from another main component (keeping their place). */
export function swapInstance(source: string, ids: number[], key: string, name: string, external?: Masters): string {
  const doc = parseSvg(source);
  const picked = pickedInstances(doc, ids);
  const all = (d: SvgDoc) => d.nodes.filter((n) => attr(n, INSTANCE_ATTR) !== undefined);
  const order = picked.map((g) => all(doc).indexOf(g));
  const corner = (d: SvgDoc, g: SvgNode) => selectionBounds(d, shapesWithin(d, g));
  const before = picked.map((g) => corner(doc, g));
  const swapped = refreshSymbols(
    clearDrawn(source, picked, doc, (g) => [setAttrEdit(g, INSTANCE_ATTR, key), setAttrEdit(g, 'data-name', name)]),
    external,
  );
  // Like Figma, the swapped instance keeps its top-left corner where it was.
  const after = parseSvg(swapped);
  const edits: TextEdit[] = [];
  order.forEach((i, k) => {
    const g = all(after)[i];
    const was = before[k];
    const now = g ? corner(after, g) : null;
    if (!g || !was || !now) return;
    const [dx, dy] = [was[0] - now[0], was[1] - now[1]];
    if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return;
    edits.push(setAttrEdit(g, 'transform', writeMatrix(multiply([1, 0, 0, 1, dx, dy], parseTransform(attr(g, 'transform'))))));
  });
  return edits.length ? applyEdits(swapped, edits) : swapped;
}

/**
 * Restore main component, like Figma's: an instance whose main was deleted brings it back, right where the
 * instance is, drawn as the instance looks now.
 */
export function restoreMain(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  const inst = pickedInstances(doc, ids)[0];
  if (!inst) return { source, select: ids };
  const key = attr(inst, INSTANCE_ATTR)!;
  const made = inst.children.map((c) => doc.nodes[c]).find((c) => attr(c, MADE_ATTR) !== undefined);
  const open = made ? source.indexOf('>', made.start) + 1 : 0;
  const close = made ? source.lastIndexOf('</g>', made.end - 1) : -1;
  const inner =
    close > open
      ? source
          .slice(open, close)
          .replace(/ data-mvs-m="[^"]*"/g, '')
          .replace(/ data-name="copy"/g, '')
      : '';
  const t = attr(inst, 'transform');
  const main = `<g ${SYMBOL_ATTR}="${key}" data-name="${attr(inst, 'data-name') ?? 'Component'}"${t ? ` transform="${t}"` : ''}>${inner}</g>`;
  const next = applyEdits(source, [{ start: inst.end, end: inst.end, text: main }]);
  const after = parseSvg(next);
  const g = after.nodes.find((n) => attr(n, SYMBOL_ATTR) === key);
  return { source: next, select: g ? shapesWithin(after, g) : ids };
}

/**
 * Turns pasted main components into instances when the file already has that main, like Figma's paste of a copied
 * main component.
 */
export function pasteAsInstances(clip: string, fileKeys: Set<string>): string {
  if (!clip.includes(SYMBOL_ATTR)) return clip;
  const doc = parseSvg(clip);
  const edits: TextEdit[] = [];
  for (const n of doc.nodes) {
    const key = attr(n, SYMBOL_ATTR);
    if (!key || !fileKeys.has(key)) continue;
    const inner = n.children.map((c) => clip.slice(doc.nodes[c].start, doc.nodes[c].end)).join('');
    const t = attr(n, 'transform');
    edits.push({
      start: n.start,
      end: n.end,
      text: `<g ${INSTANCE_ATTR}="${key}"${t ? ` transform="${t}"` : ''} data-name="${attr(n, 'data-name') ?? 'Component'}"><g ${MADE_ATTR}="symbol">${instanceMarkup(inner)}</g></g>`,
    });
  }
  return edits.length ? applyEdits(clip, edits) : clip;
}

/** The main component of the picked instance (or the main itself): what Figma's "Go to main component" selects. */
export function mainOf(doc: SvgDoc, ids: number[]): SvgNode | null {
  const g = symbolOf(doc, ids);
  if (!g) return null;
  const key = attr(g, SYMBOL_ATTR) ?? attr(g, INSTANCE_ATTR);
  return doc.nodes.find((n) => attr(n, SYMBOL_ATTR) === key) ?? null;
}

/** Whether a layer is a main component or an instance, for the Layers panel's icons. */
export function componentKind(node: SvgNode): 'component' | 'instance' | null {
  if (node.tag !== 'g') return null;
  if (attr(node, SYMBOL_ATTR) !== undefined) return 'component';
  if (attr(node, INSTANCE_ATTR) !== undefined) return 'instance';
  return null;
}

/**
 * Delete, like Figma's: a layer inside an instance can't be removed (the main decides what's there), so it is
 * hidden instead, an override that stays. A whole instance picked, and anything outside instances, is deleted.
 * Gives the ids to delete and the ids to hide.
 */
export function deleteOrHide(doc: SvgDoc, ids: number[]): { remove: number[]; hide: number[] } {
  const picked = new Set(ids);
  const remove: number[] = [];
  const hide: number[] = [];
  for (const id of ids) {
    const inst = instanceOf(doc, id);
    if (!inst || shapesWithin(doc, inst).every((s) => picked.has(s))) remove.push(id);
    else hide.push(id);
  }
  return { remove, hide };
}
