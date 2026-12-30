import { localBox, selectionBounds, setAttrsOn, setLocalSize, setSelectionBox } from './edit';
import { fontNamed, loadedFont } from './fontNames';
import { relinkLetters } from './letterColours';
import { fmt } from './pathData';
import { applyEdits, attr, parseSvg, removeAttrEdit, setAttrEdit, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { lettersStyle, retext, setText, styleLetters, textFrame, textOf, type LogoText } from './text';
import { LIVE_ATTR, liveValue, parseLive } from './warp';

/**
 * Variables, like Figma's: kept with the file in collections, each collection with its modes (Light, Dark…). A
 * variable (a colour, a number, a string or a boolean) holds one value per mode, or another variable (an alias). A fill or stroke bound to a
 * variable is linked to it by an editor note and drawn in its value for the artboard's mode, so changing the value,
 * or the artboard's mode, recolours every linked shape in every artboard. Names with "/" make groups ("Brand/Primary").
 */
export type VarMode = { id: string; name: string };
/** `lib`: the library it came from, when it isn't the file's own. */
export type VarCollection = { id: string; name: string; modes: VarMode[]; lib?: { id: string; name: string } };
export type VarValue = { color: string } | { number: number } | { string: string } | { boolean: boolean } | { alias: string };
/** Figma's variable types. */
export type VarType = 'color' | 'number' | 'string' | 'boolean';
export const VAR_TYPES: { type: VarType; label: string }[] = [
  { type: 'color', label: 'Color' },
  { type: 'number', label: 'Number' },
  { type: 'string', label: 'String' },
  { type: 'boolean', label: 'Boolean' },
];
/** Where a variable may be used, like Figma's scoping: none listed means everywhere (of its type). */
export type VarScope =
  | 'fill'
  | 'stroke'
  | 'text'
  | 'effect'
  | 'radius'
  | 'size'
  | 'width'
  | 'opacity'
  | 'content'
  | 'family'
  | 'style'
  | 'weight'
  | 'font-size'
  | 'line-height'
  | 'letter-spacing'
  | 'paragraph'
  | 'indent'
  | 'visible';
export const COLOUR_SCOPES: VarScope[] = ['fill', 'text', 'stroke', 'effect'];
export const NUMBER_SCOPES: VarScope[] = [
  'radius',
  'size',
  'content',
  'width',
  'opacity',
  'weight',
  'font-size',
  'line-height',
  'letter-spacing',
  'paragraph',
  'indent',
];
export const STRING_SCOPES: VarScope[] = ['content', 'family', 'style'];
/** The places a type of variable can be limited to (a boolean only ever shows or hides). */
export const SCOPES_OF: Record<VarType, VarScope[]> = { color: COLOUR_SCOPES, number: NUMBER_SCOPES, string: STRING_SCOPES, boolean: [] };
export type ColourVariable = {
  id: string;
  name: string;
  collection: string;
  /** Colour when left out (variables made before numbers). */
  type?: VarType;
  values: Record<string, VarValue>;
  /** Its name in code, like Figma's code syntax (Web): "--brand-primary" or "var(--brand-primary)". */
  code?: string;
  description?: string;
  /** Hide from publishing: still works here, left out of the Libraries list. */
  hidden?: boolean;
  scopes?: VarScope[];
};
export type Variables = { collections: VarCollection[]; vars: ColourVariable[] };
export type Variable = ColourVariable;
export type Paint = 'fill' | 'stroke';
export const typeOf = (v: ColourVariable): VarType => v.type ?? 'color';

/**
 * Text settings a variable can drive, like Figma's: the words, the font (family, style, weight), and the sizes, in
 * canvas units. A note on the text, `data-mvs-<prop>-var`.
 */
export const TEXT_PROPS = {
  'text-content': 'content',
  'font-family': 'family',
  'font-style': 'style',
  'font-weight': 'weight',
  'font-size': 'font-size',
  'line-height': 'line-height',
  'letter-spacing': 'letter-spacing',
  'paragraph-spacing': 'paragraph',
  'paragraph-indent': 'indent',
} as const satisfies Record<string, VarScope>;
export type TextProp = keyof typeof TEXT_PROPS;
const isTextProp = (prop: string): prop is TextProp => prop in TEXT_PROPS;

/** The link from a property to a variable: `data-mvs-<prop>-var`. */
export const varAttr = (prop: string) => `data-mvs-${prop}-var`;
export const VAR_ATTR: Record<Paint, string> = { fill: varAttr('fill'), stroke: varAttr('stroke') };
/** Colour properties a variable can drive, each with the opacity that carries its alpha. */
export const COLOUR_PROPS: Record<string, string> = { fill: 'fill-opacity', stroke: 'stroke-opacity', 'stop-color': 'stop-opacity' };
/** Number properties a variable can drive: corner radius, stroke width, layer opacity (in %, like Figma). */
export const NUMBER_PROPS = ['rx', 'stroke-width', 'opacity'] as const;
export type NumberProp = (typeof NUMBER_PROPS)[number];
export const NUMBER_SCOPE: Record<NumberProp, VarScope> = { rx: 'radius', 'stroke-width': 'width', opacity: 'opacity' };
/** On a shape or group with effects: which effect colours follow which variable ("index:variable;…"). */
export const FX_VAR_ATTR = varAttr('fx');
const LINK = /^data-mvs-(.+)-var$/;
/** On an artboard's root: the mode it uses per collection ("collection:mode;…"); a collection not named uses its first mode. */
export const MODES_ATTR = 'data-mvs-modes';

export const newVarId = () => Math.random().toString(36).slice(2, 10);

export const emptyVariables = (): Variables => ({ collections: [], vars: [] });

/** A new collection with one mode, like Figma's "Variable collection" / "Mode 1". */
export function addCollection(model: Variables, name?: string): { model: Variables; id: string } {
  const id = newVarId();
  const taken = new Set(model.collections.map((c) => c.name));
  let label = name?.trim() || 'Variable collection';
  for (let k = 2; taken.has(label); k++) label = `${name?.trim() || 'Variable collection'} ${k}`;
  return { model: { ...model, collections: [...model.collections, { id, name: label, modes: [{ id: newVarId(), name: 'Mode 1' }] }] }, id };
}

/** The next free name in a collection: "Color", "Color 2", … (or `base`'s own numbering). */
export function freeName(model: Variables, collection: string, base = 'Color'): string {
  const taken = new Set(model.vars.filter((v) => v.collection === collection).map((v) => v.name));
  if (!taken.has(base)) return base;
  const stem = base.replace(/ \d+$/, '');
  for (let k = 2; ; k++) if (!taken.has(`${stem} ${k}`)) return `${stem} ${k}`;
}

/** A new variable, its value in every mode (a text is a colour unless `type` says string). Makes a collection first when there is none. */
export function addVariable(
  model: Variables,
  value: string | number | boolean,
  opts: { collection?: string; name?: string; type?: VarType } = {},
): { model: Variables; id: string } {
  const type: VarType = opts.type ?? (typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'color');
  let m = model;
  let collection = opts.collection && m.collections.some((c) => c.id === opts.collection) ? opts.collection : m.collections.find((c) => !c.lib)?.id;
  if (!collection) {
    const made = addCollection(m);
    m = made.model;
    collection = made.id;
  }
  const col = m.collections.find((c) => c.id === collection)!;
  const id = newVarId();
  const name = opts.name?.trim()
    ? m.vars.some((v) => v.collection === collection && v.name === opts.name!.trim())
      ? freeName(m, collection, opts.name.trim())
      : opts.name.trim()
    : freeName(m, collection, VAR_TYPES.find((x) => x.type === type)!.label);
  const val = valueAs(type, value);
  const values = Object.fromEntries(col.modes.map((md) => [md.id, val]));
  return { model: { ...m, vars: [...m.vars, { id, name, collection, values, ...(type === 'color' ? {} : { type }) }] }, id };
}

/** A mode added to a collection: every variable starts with its first mode's value, like Figma. */
export function addMode(model: Variables, collection: string): { model: Variables; id: string } {
  const col = model.collections.find((c) => c.id === collection);
  if (!col) return { model, id: '' };
  const id = newVarId();
  const taken = new Set(col.modes.map((md) => md.name));
  let k = col.modes.length + 1;
  while (taken.has(`Mode ${k}`)) k++;
  const first = col.modes[0].id;
  return {
    model: {
      collections: model.collections.map((c) => (c.id === collection ? { ...c, modes: [...c.modes, { id, name: `Mode ${k}` }] } : c)),
      vars: model.vars.map((v) => (v.collection === collection ? { ...v, values: { ...v.values, [id]: v.values[first] ?? blankValue(v) } } : v)),
    },
    id,
  };
}

/** A plain value kept as this type's (what doesn't fit it becomes the type's empty value). */
function valueAs(type: VarType, raw: string | number | boolean | null): VarValue {
  if (type === 'number') return { number: typeof raw === 'number' ? raw : 0 };
  if (type === 'string') return { string: raw === null ? '' : String(raw) };
  if (type === 'boolean') return { boolean: raw === true };
  return { color: typeof raw === 'string' ? normColour(raw) : '#000000' };
}

/** A variable's empty value, like a new one's in Figma: black, 0, "String value", true. */
export const BLANK: Record<VarType, string | number | boolean> = { color: '#000000', number: 0, string: 'String value', boolean: true };
export const blankValue = (v: ColourVariable): VarValue => valueAs(typeOf(v), BLANK[typeOf(v)]);

/** Removes a mode (a collection keeps at least one). */
export function removeMode(model: Variables, collection: string, mode: string): Variables {
  const col = model.collections.find((c) => c.id === collection);
  if (!col || col.modes.length < 2) return model;
  return {
    collections: model.collections.map((c) => (c.id === collection ? { ...c, modes: c.modes.filter((md) => md.id !== mode) } : c)),
    vars: model.vars.map((v) => {
      if (v.collection !== collection) return v;
      const values = { ...v.values };
      delete values[mode];
      return { ...v, values };
    }),
  };
}

/** Removes a collection and its variables (shapes linked to them keep their colour, unlinked). */
export function removeCollection(model: Variables, collection: string): Variables {
  const gone = new Set(model.vars.filter((v) => v.collection === collection).map((v) => v.id));
  return {
    collections: model.collections.filter((c) => c.id !== collection),
    vars: model.vars.filter((v) => !gone.has(v.id)).map((v) => unalias(v, gone, model)),
  };
}

/** Removes variables; aliases to them take the colour they pointed at, like Figma. */
export function removeVariables(model: Variables, ids: string[]): Variables {
  const gone = new Set(ids);
  return { ...model, vars: model.vars.filter((v) => !gone.has(v.id)).map((v) => unalias(v, gone, model)) };
}

function unalias(v: ColourVariable, gone: Set<string>, model: Variables): ColourVariable {
  let changed = false;
  const values: Record<string, VarValue> = {};
  for (const [mode, val] of Object.entries(v.values)) {
    if ('alias' in val && gone.has(val.alias)) {
      changed = true;
      const was = resolveValue(model, val.alias, modesFor(model, v.collection, mode));
      values[mode] = valueAs(typeOf(v), was);
    } else values[mode] = val;
  }
  return changed ? { ...v, values } : v;
}

/** A copy of a variable next to it ("Color copy"). */
export function duplicateVariable(model: Variables, id: string): { model: Variables; id: string } {
  const v = model.vars.find((x) => x.id === id);
  if (!v) return { model, id: '' };
  const copy: ColourVariable = { ...v, id: newVarId(), name: freeName(model, v.collection, `${v.name} copy`), values: { ...v.values } };
  const at = model.vars.indexOf(v) + 1;
  return { model: { ...model, vars: [...model.vars.slice(0, at), copy, ...model.vars.slice(at)] }, id: copy.id };
}

/** True when pointing `from` at `to` would loop back to `from`. */
export function wouldLoop(model: Variables, from: string, to: string): boolean {
  const seen = new Set<string>();
  const walk = (id: string): boolean => {
    if (id === from) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    const v = model.vars.find((x) => x.id === id);
    return !!v && Object.values(v.values).some((val) => 'alias' in val && walk(val.alias));
  };
  return walk(to);
}

/** The modes to read a variable in: the artboard's, for the collection asked; `mode` forces one for `collection`. */
function modesFor(model: Variables, collection: string, mode: string): Record<string, string> {
  void model;
  return { [collection]: mode };
}

/** A variable's colour for an artboard's modes, following aliases (each in its own collection's mode). */
export function resolveVariable(model: Variables, id: string, modes: Record<string, string> = {}): string | null {
  const v = resolveValue(model, id, modes);
  return typeof v === 'string' && typeOf(model.vars.find((x) => x.id === id)!) === 'color' ? v : null;
}

/** A number variable's value for these modes. */
export function resolveNumber(model: Variables, id: string, modes: Record<string, string> = {}): number | null {
  const v = resolveValue(model, id, modes);
  return typeof v === 'number' ? v : null;
}

/** A variable's value for these modes, following aliases. */
export function resolveValue(model: Variables, id: string, modes: Record<string, string> = {}, seen = new Set<string>()): string | number | boolean | null {
  if (seen.has(id)) return null;
  seen.add(id);
  const v = model.vars.find((x) => x.id === id);
  if (!v) return null;
  const col = model.collections.find((c) => c.id === v.collection);
  if (!col || !col.modes.length) return null;
  const mode = modes[col.id] && col.modes.some((md) => md.id === modes[col.id]) ? modes[col.id] : col.modes[0].id;
  const val = v.values[mode] ?? v.values[col.modes[0].id];
  if (!val) return null;
  return 'alias' in val ? resolveValue(model, val.alias, modes, seen) : plainValue(val);
}

/** A value that isn't an alias, by itself. */
const plainValue = (val: Exclude<VarValue, { alias: string }>): string | number | boolean =>
  'number' in val ? val.number : 'string' in val ? val.string : 'boolean' in val ? val.boolean : val.color;

/** "#rrggbb" or "#rrggbbaa", lower case; anything else as it is. */
export function normColour(c: string): string {
  const v = c.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  if (/^#[0-9a-f]{4}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}${v[4]}${v[4]}`;
  if (/^#[0-9a-f]{8}$/.test(v) && v.endsWith('ff')) return v.slice(0, 7);
  return v;
}

/** A colour's hex (6 digits) and alpha (0–1). */
export function splitColour(c: string): { hex: string; alpha: number } {
  const v = normColour(c);
  if (/^#[0-9a-f]{8}$/.test(v)) return { hex: v.slice(0, 7), alpha: Math.round((parseInt(v.slice(7), 16) / 255) * 100) / 100 };
  return { hex: v, alpha: 1 };
}

/** A hex and alpha back into one colour ("#rrggbb" when opaque). */
export function joinColour(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const h = normColour(hex).slice(0, 7);
  return a >= 1
    ? h
    : `${h}${Math.round(a * 255)
        .toString(16)
        .padStart(2, '0')}`;
}

/** The group path of a variable's name ("Brand/Primary" → "Brand"), "" at the top. */
export const groupOf = (name: string) => (name.includes('/') ? name.slice(0, name.lastIndexOf('/')).trim() : '');
/** The variable's own name, without its group. */
export const leafOf = (name: string) => name.slice(name.lastIndexOf('/') + 1).trim();

/** Every group (and the groups above it) in a collection, in order. */
export function groupsIn(model: Variables, collection: string): string[] {
  const out: string[] = [];
  for (const v of model.vars) {
    if (v.collection !== collection) continue;
    const parts = groupOf(v.name).split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) {
      const g = parts.slice(0, i).join('/');
      if (!out.includes(g)) out.push(g);
    }
  }
  return out;
}

/** Reads a modes note ("collection:mode;…"). */
function parseModes(raw: string | undefined): Record<string, string> {
  return Object.fromEntries(
    (raw ?? '')
      .split(';')
      .map((p) => p.split(':'))
      .filter((p) => p.length === 2 && p[0] && p[1]),
  );
}

/** An artboard's modes, from its root note. */
export function modesOf(source: string): Record<string, string> {
  const root = /<svg\b[^>]*>/i.exec(source)?.[0] ?? '';
  return parseModes(new RegExp(`\\s${MODES_ATTR}="([^"]*)"`).exec(root)?.[1]);
}

/** A node's own modes (set on it, not inherited). */
export const ownModes = (n: SvgNode | undefined) => parseModes(n ? attr(n, MODES_ATTR) : undefined);

/** The modes a node is drawn in, like Figma's: the artboard's, then each group's above it (the nearest wins). */
export function modesAt(doc: SvgDoc, n: SvgNode): Record<string, string> {
  const chain: SvgNode[] = [];
  for (let cur: number | null = n.id; cur !== null; cur = doc.nodes[cur]?.parent ?? null) chain.unshift(doc.nodes[cur]);
  return Object.assign({}, ...chain.map((x) => ownModes(x)));
}

/** Sets (or, with null, clears back to what's above) a node's mode for a collection: the artboard, a group or an instance. */
export function setNodeMode(source: string, id: number, collection: string, mode: string | null): string {
  const doc = parseSvg(source);
  const n = doc.nodes[id];
  if (!n) return source;
  const modes = ownModes(n);
  if (mode) modes[collection] = mode;
  else delete modes[collection];
  const value = Object.entries(modes)
    .map(([c, md]) => `${c}:${md}`)
    .join(';');
  const edit = value ? setAttrEdit(n, MODES_ATTR, value) : removeAttrEdit(source, n, MODES_ATTR);
  return edit ? applyEdits(source, [edit]) : source;
}

/** Sets (or, with null, clears back to the collection's first) the artboard's mode for a collection. */
export function setArtboardMode(source: string, collection: string, mode: string | null): string {
  const root = parseSvg(source).root;
  return root ? setNodeMode(source, root.id, collection, mode) : source;
}

/** The variable all the picked shapes' property is bound to, if they share one. */
export function boundVariable(doc: SvgDoc, ids: number[], prop: string): string | null {
  const keys = new Set(ids.map((id) => (doc.nodes[id] ? (attr(doc.nodes[id], varAttr(prop)) ?? '') : '')));
  const [only] = [...keys];
  return keys.size === 1 && only ? only : null;
}

/** Binds the picked shapes' fill (or stroke) to a variable and draws them in its value. */
export function bindVariable(source: string, ids: number[], id: string, paint: Paint, model: Variables): string {
  // A variable replaces a colour style on that paint, like Figma.
  return refreshVariables(setAttrsOn(source, ids, { [VAR_ATTR[paint]]: id, [`data-mvs-${paint}-style`]: null }), model);
}

/** Binds (or, with null, detaches) any property of the picked shapes: a number (radius, width, opacity) or a colour. */
export function bindProp(source: string, ids: number[], prop: string, id: string | null, model: Variables): string {
  if (!id) return setAttrsOn(source, ids, { [varAttr(prop)]: null });
  const extra = prop === 'fill' || prop === 'stroke' ? { [`data-mvs-${prop}-style`]: null } : {};
  return refreshVariables(setAttrsOn(source, ids, { [varAttr(prop)]: id, ...extra }), model);
}

/** Detach variable, like Figma: the shapes keep the colour they had, unlinked. */
export function detachVariable(source: string, ids: number[], paint: Paint): string {
  return setAttrsOn(source, ids, { [VAR_ATTR[paint]]: null });
}

/** An effects owner's links: effect index → variable. */
export function fxLinks(n: SvgNode | undefined): Record<number, string> {
  const out: Record<number, string> = {};
  for (const [i, id] of Object.entries(parseModes(n ? attr(n, FX_VAR_ATTR) : undefined))) if (/^\d+$/.test(i)) out[Number(i)] = id;
  return out;
}
const fxValue = (links: Record<number, string>) =>
  Object.entries(links)
    .map(([i, id]) => `${i}:${id}`)
    .join(';');

/** Binds (or detaches) one effect's colour (a drop shadow's, a glow's…) on the effects owner `ownerId`. */
export function bindEffect(source: string, ownerId: number, index: number, id: string | null, model: Variables): string {
  const doc = parseSvg(source);
  const n = doc.nodes[ownerId];
  if (!n) return source;
  const links = fxLinks(n);
  if (id) links[index] = id;
  else delete links[index];
  const value = fxValue(links);
  const edit = value ? setAttrEdit(n, FX_VAR_ATTR, value) : removeAttrEdit(source, n, FX_VAR_ATTR);
  return edit ? refreshVariables(applyEdits(source, [edit]), model) : source;
}

/** After an effect is taken off a list: the links above it move down one, its own goes. */
export function shiftFxLinks(source: string, ownerId: number, removed: number): string {
  const doc = parseSvg(source);
  const n = doc.nodes[ownerId];
  if (!n || attr(n, FX_VAR_ATTR) === undefined) return source;
  const links: Record<number, string> = {};
  for (const [i, id] of Object.entries(fxLinks(n))) if (Number(i) !== removed) links[Number(i) > removed ? Number(i) - 1 : Number(i)] = id;
  const value = fxValue(links);
  const edit = value ? setAttrEdit(n, FX_VAR_ATTR, value) : removeAttrEdit(source, n, FX_VAR_ATTR);
  return edit ? applyEdits(source, [edit]) : source;
}

/** After an effect moved in its list (from one index to another): its colour link moves with it. */
export function moveFxLinks(source: string, ownerId: number, from: number, to: number): string {
  const doc = parseSvg(source);
  const n = doc.nodes[ownerId];
  if (!n || from === to || attr(n, FX_VAR_ATTR) === undefined) return source;
  const place = (i: number) => (i === from ? to : from < to ? (i > from && i <= to ? i - 1 : i) : i >= to && i < from ? i + 1 : i);
  const links: Record<number, string> = {};
  for (const [i, id] of Object.entries(fxLinks(n))) links[place(Number(i))] = id;
  const value = fxValue(links);
  const edit = value ? setAttrEdit(n, FX_VAR_ATTR, value) : removeAttrEdit(source, n, FX_VAR_ATTR);
  return edit ? applyEdits(source, [edit]) : source;
}

/** The value a number property shows for `v` (opacity: a % variable as 0–1). */
const numberAttr = (prop: string, v: number) => (prop === 'opacity' ? fmt(Math.max(0, Math.min(100, v)) / 100, 3) : fmt(Math.max(0, v), 3));

/** True when this property was changed by hand between two versions of one node. */
function changedByHand(prop: string, m: SvgNode, n: SvgNode, a: SvgDoc, b: SvgDoc): boolean {
  const op = COLOUR_PROPS[prop];
  if (op) {
    const op0 = attr(m, op) ?? null;
    const op1 = attr(n, op) ?? null;
    const hid = op0 === '0' || op1 === '0';
    return attr(m, prop) !== attr(n, prop) || (!hid && op0 !== op1);
  }
  if (prop === 'visible') return attr(m, 'visibility') !== attr(n, 'visibility');
  if (prop === 'width' || prop === 'height') {
    const [p, q] = [sizeOf(a, m), sizeOf(b, n)];
    return !!p && !!q && Math.abs(p[prop] - q[prop]) > SAME;
  }
  if (isTextProp(prop)) {
    const [p, q] = [textOf(m), textOf(n)];
    // The font comes from up to three variables: one of them picked, changed or taken off isn't a change by hand.
    if (TEXT_KEYS[prop][0] === 'font' && FONT_LINKS.some((k) => attr(m, k) !== attr(n, k))) return false;
    // Line height and letter spacing are a share of the size: a new size alone changes one of the two readings.
    if (p && q && (prop === 'line-height' || prop === 'letter-spacing')) {
      const k = prop === 'line-height' ? 'leading' : 'spacing';
      if (near((p.size * p[k]) / 100, (q.size * q[k]) / 100) && !q.autoLead === !p.autoLead) return false;
    }
    return !!p && !!q && TEXT_KEYS[prop].some((k) => ownValue(p, k) !== ownValue(q, k));
  }
  return (NUMBER_PROPS as readonly string[]).includes(prop) && attr(m, prop) !== attr(n, prop);
}

const FONT_LINKS = ['font-family', 'font-style', 'font-weight'].map(varAttr);
const SAME = 0.006;
/** A shape's own width and height (a text's is its box). */
function sizeOf(doc: SvgDoc, n: SvgNode): { width: number; height: number } | null {
  const t = textOf(n);
  if (t && !t.onPath && t.wrap) return { width: t.wrap, height: t.boxH || 0 };
  const turned = localBox(doc, n.id);
  if (turned) return { width: turned.w, height: turned.h };
  const b = selectionBounds(doc, [n.id]);
  return b ? { width: b[2] - b[0], height: b[3] - b[1] } : null;
}

/** The text settings behind each linked property. */
const TEXT_KEYS: Record<TextProp, (keyof LogoText)[]> = {
  'text-content': ['text'],
  'font-family': ['font'],
  'font-style': ['font'],
  'font-weight': ['font'],
  'font-size': ['size'],
  'line-height': ['leading', 'autoLead'],
  'letter-spacing': ['spacing'],
  'paragraph-spacing': ['paragraph'],
  'paragraph-indent': ['indent'],
};
/** One setting as written on the text (its letters' own ones count too). */
const ownValue = (t: LogoText, k: keyof LogoText) =>
  [t[k] || '', ...(t.runs ?? []).map((r) => (k in r ? `${r.from}-${r.to}:${r[k as 'font']}` : ''))].join('|');
const near = (a: number, b: number) => Math.abs(a - b) < SAME;

/** An effect's colour and its opacity, to see if they were changed by hand. */
const fxColour = (list: ReturnType<typeof parseLive>, i: number) => {
  const e = list[i];
  return e && 'color' in e ? `${e.color}|${'opacity' in e ? e.opacity : ''}` : '';
};

/**
 * Like Figma, a bound value changed by hand (typed, picked, recoloured, eyedropped, scrubbed) unlinks from its
 * variable; otherwise the variable would draw its own value straight back. Compares one edit's before and after: a
 * node whose link stayed the same but whose value changed is unlinked. Hiding (opacity 0) and showing keep the link.
 */
export function unlinkChanged(before: string, after: string): string {
  if (before === after || !after.includes('-var="')) return after;
  const a = parseSvg(before);
  const b = parseSvg(after);
  if (a.nodes.length !== b.nodes.length) return after;
  const drop = new Map<string, number[]>();
  const fx: { id: number; value: string | null }[] = [];
  for (const n of b.nodes) {
    const m = a.nodes[n.id];
    if (!m || m.tag !== n.tag) continue;
    for (const at of n.attrs) {
      const prop = LINK.exec(at.name)?.[1];
      if (!prop || prop === 'fx' || attr(m, at.name) !== at.value) continue;
      if (changedByHand(prop, m, n, a, b)) drop.set(at.name, [...(drop.get(at.name) ?? []), n.id]);
    }
    const links = fxLinks(n);
    if (Object.keys(links).length && attr(m, LIVE_ATTR) !== attr(n, LIVE_ATTR)) {
      const l0 = parseLive(attr(m, LIVE_ATTR));
      const l1 = parseLive(attr(n, LIVE_ATTR));
      if (l0.length !== l1.length) continue;
      let changed = false;
      for (const i of Object.keys(links).map(Number))
        if (fxLinks(m)[i] === links[i] && fxColour(l0, i) !== fxColour(l1, i)) {
          delete links[i];
          changed = true;
        }
      if (changed) fx.push({ id: n.id, value: fxValue(links) || null });
    }
  }
  let out = after;
  for (const [name, ids] of drop) out = setAttrsOn(out, ids, { [name]: null });
  for (const f of fx) out = setAttrsOn(out, [f.id], { [FX_VAR_ATTR]: f.value });
  return out;
}

/**
 * Draws every bound property in its variable's value for its modes (the artboard's, or a group's): colours (a
 * translucent value as the colour plus its opacity), gradient stops, effect colours, and numbers (radius, stroke
 * width, opacity). A link to a variable that's gone is dropped; the shape keeps its value. A mode set for a
 * collection (or mode) that was deleted goes back to the default.
 */
export function refreshVariables(source: string, model: Variables | null): string {
  if (model && source.includes(MODES_ATTR)) {
    const doc = parseSvg(source);
    for (const n of [...doc.nodes].reverse())
      for (const [c, md] of Object.entries(ownModes(n)))
        if (!model.collections.some((x) => x.id === c && x.modes.some((m) => m.id === md))) source = setNodeMode(source, n.id, c, null);
  }
  // Letters that follow one on their own.
  if (model)
    source = relinkLetters(source, 'v', (n, id) => {
      const colour = resolveVariable(model, id, modesAt(parseSvg(source), n));
      return colour ? joinColour(splitColour(colour).hex, splitColour(colour).alpha) : null;
    });
  if (!source.includes('-var="')) return source;
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  const redraw: number[] = [];
  const drop = (n: SvgNode, name: string) => {
    if (!model) return;
    const e = removeAttrEdit(source, n, name);
    if (e) edits.push(e);
  };
  for (const n of doc.nodes) {
    if (!n.attrs.some((a) => LINK.test(a.name))) continue;
    const modes = modesAt(doc, n);
    for (const at of n.attrs) {
      const prop = LINK.exec(at.name)?.[1];
      if (!prop) continue;
      if (prop === 'fx') {
        const list = parseLive(attr(n, LIVE_ATTR));
        const links = fxLinks(n);
        let changed = false;
        for (const [i, id] of Object.entries(links)) {
          const e = list[Number(i)];
          const colour = model ? resolveVariable(model, id, modes) : null;
          if (!e || !('color' in e) || !colour) {
            if (model) {
              delete links[Number(i)];
              changed = true;
            }
            continue;
          }
          const { hex, alpha } = splitColour(colour);
          const shadowLike = e.kind === 'soft' || e.kind === 'inner';
          if ((e.color ?? '#000000').toLowerCase() !== hex || (shadowLike && e.opacity !== alpha)) {
            list[Number(i)] = shadowLike ? { ...e, color: hex, opacity: alpha } : { ...e, color: hex };
            edits.push(setAttrEdit(n, LIVE_ATTR, liveValue(list)));
          }
        }
        if (changed) {
          const e = fxValue(links) ? setAttrEdit(n, FX_VAR_ATTR, fxValue(links)) : removeAttrEdit(source, n, FX_VAR_ATTR);
          if (e) edits.push(e);
        }
        continue;
      }
      const op = COLOUR_PROPS[prop];
      if (op) {
        const colour = model ? resolveVariable(model, at.value, modes) : null;
        if (!colour) {
          drop(n, at.name);
          continue;
        }
        const { hex, alpha } = splitColour(colour);
        if ((attr(n, prop) ?? '').toLowerCase() !== hex) edits.push(setAttrEdit(n, prop, hex));
        const want = alpha < 1 ? String(alpha) : null;
        // An opacity of 0 is the row's eye (hidden): it stays as it is.
        if (attr(n, op) === '0') continue;
        if (want === null) {
          const e = attr(n, op) !== undefined ? removeAttrEdit(source, n, op) : null;
          if (e) edits.push(e);
        } else if (attr(n, op) !== want) edits.push(setAttrEdit(n, op, want));
        continue;
      }
      if (isTextProp(prop) || prop === 'width' || prop === 'height') {
        // (Drawn after the plain attributes, below: they redraw the shape.)
        if (model && resolveValue(model, at.value, modes) === null) drop(n, at.name);
        else redraw.push(n.id);
        continue;
      }
      if (prop === 'visible') {
        const on = model ? resolveValue(model, at.value, modes) : null;
        if (typeof on !== 'boolean') drop(n, at.name);
        else if (on !== (attr(n, 'visibility') !== 'hidden')) {
          const e = on ? removeAttrEdit(source, n, 'visibility') : setAttrEdit(n, 'visibility', 'hidden');
          if (e) edits.push(e);
        }
        continue;
      }
      if ((NUMBER_PROPS as readonly string[]).includes(prop)) {
        const value = model ? resolveNumber(model, at.value, modes) : null;
        if (value === null) {
          drop(n, at.name);
          continue;
        }
        const want = numberAttr(prop, value);
        if (prop === 'opacity' && Number(want) >= 1) {
          const e = attr(n, 'opacity') !== undefined ? removeAttrEdit(source, n, 'opacity') : null;
          if (e) edits.push(e);
        } else if (attr(n, prop) !== want) edits.push(setAttrEdit(n, prop, want));
        // A rounded rect's ry follows its rx.
        if (prop === 'rx' && attr(n, 'ry') !== undefined) {
          const e = removeAttrEdit(source, n, 'ry');
          if (e) edits.push(e);
        }
      }
    }
  }
  const out = edits.length ? applyEdits(source, dedupe(edits)) : source;
  return model && redraw.length ? redrawLinked(out, [...new Set(redraw)], model) : out;
}

/** The texts and shapes whose words, type or size follow variables, redrawn in their values (one at a time). */
function redrawLinked(source: string, ids: number[], model: Variables): string {
  let out = source;
  for (const id of ids) {
    let doc = parseSvg(out);
    let n = doc.nodes[id];
    if (!n) continue;
    const modes = modesAt(doc, n);
    const value = (prop: string) => {
      const link = attr(n, varAttr(prop));
      return link ? resolveValue(model, link, modes) : null;
    };
    const t = textOf(n);
    if (t) {
      const next = textWith(t, value, textFrame(n).width);
      // A font not here yet: the text keeps its own until it is (then everything linked is drawn again).
      const font = next === t ? null : loadedFont(next);
      if (font) {
        out = setText(out, id, font, next);
        doc = parseSvg(out);
        n = doc.nodes[id];
      }
      continue;
    }
    const [w, h] = [value('width'), value('height')];
    const now = sizeOf(doc, n);
    if (!now) continue;
    const want = { w: typeof w === 'number' ? Math.max(0.01, w) : now.width, h: typeof h === 'number' ? Math.max(0.01, h) : now.height };
    if (near(want.w, now.width) && near(want.h, now.height)) continue;
    if (localBox(doc, id)) out = setLocalSize(out, id, want.w, want.h);
    else {
      const b = selectionBounds(doc, [id])!;
      out = setSelectionBox(out, [id], { x: b[0], y: b[1], w: want.w, h: want.h });
    }
  }
  return out;
}

/** A text's settings with its linked ones in their variables' values; the same object when nothing changes. */
function textWith(t: LogoText, value: (prop: string) => string | number | boolean | null, wide: number): LogoText {
  let out = t;
  const whole = (patch: Partial<LogoText>) => {
    if (Object.entries(patch).some(([k, v]) => (typeof v === 'number' ? !near(v, Number(out[k as 'size'] ?? 0)) : (v || '') !== (out[k as 'font'] || ''))))
      out = { ...out, ...patch };
  };
  const letters = (patch: { font?: string; size?: number; spacing?: number }) => {
    const { style, mixed } = lettersStyle(out, 0, out.text.length);
    const [[k, v]] = Object.entries(patch) as [keyof typeof patch, string | number][];
    const same = typeof v === 'number' ? near(v, Number(style[k] ?? out[k])) : v === (style[k] ?? out[k]);
    if (!same || mixed.has(k)) out = styleLetters(out, 0, out.text.length, patch);
  };
  const words = value('text-content');
  if (words !== null && typeof words !== 'boolean' && String(words).trim() && String(words) !== out.text) out = retext(out, String(words));
  const [family, style, weight] = [value('font-family'), value('font-style'), value('font-weight')];
  if (typeof family === 'string' || typeof style === 'string' || typeof weight === 'number') {
    const font = fontNamed(out.font, {
      family: typeof family === 'string' ? family : undefined,
      style: typeof style === 'string' ? style : undefined,
      weight: typeof weight === 'number' ? weight : undefined,
    });
    if (font) letters({ font });
  }
  const num = (prop: TextProp) => {
    const v = value(prop);
    return typeof v === 'number' ? v : null;
  };
  const size = num('font-size');
  if (size !== null) letters({ size: Math.max(1, size) });
  // Line height and letter spacing are kept as a share of the size; a variable gives them in canvas units, like Figma.
  const [lead, gap, para, indent] = [num('line-height'), num('letter-spacing'), num('paragraph-spacing'), num('paragraph-indent')];
  const share = (v: number) => Math.round((v / out.size) * 1e4) / 100;
  if (lead !== null) whole({ leading: Math.max(1, share(lead)), autoLead: undefined });
  if (gap !== null) letters({ spacing: share(gap) });
  if (para !== null) whole({ paragraph: Math.max(0, para) });
  if (indent !== null) whole({ indent: Math.max(0, indent) });
  const [w, h] = [value('width'), value('height')];
  if (!out.onPath && typeof w === 'number') whole({ wrap: Math.max(1, w) });
  if (!out.onPath && typeof h === 'number') whole({ wrap: out.wrap || Math.max(1, wide), boxH: Math.max(1, h) });
  return out;
}

/** Two edits of one attribute (an effects list changed twice): the last wins. */
function dedupe(edits: TextEdit[]): TextEdit[] {
  const seen = new Map<string, number>();
  edits.forEach((e, i) => seen.set(`${e.start}:${e.end}`, i));
  return edits.filter((e, i) => seen.get(`${e.start}:${e.end}`) === i);
}

/** How many layers in these artboards use each variable (directly: shapes, gradient stops, effects). */
export function variableUses(sources: string[]): Map<string, number> {
  const out = new Map<string, number>();
  const add = (id: string) => out.set(id, (out.get(id) ?? 0) + 1);
  for (const src of sources) {
    for (const m of src.matchAll(/data-mvs-(?!fx-)[a-z-]+-var="([^"]+)"/g)) add(m[1]);
    for (const m of src.matchAll(/data-mvs-fx-var="([^"]+)"/g)) for (const id of Object.values(parseModes(m[1]))) add(id);
  }
  return out;
}

/** The layers using a variable, to pick (Figma's Select matching layers): shapes, those painted by a bound gradient, effect owners. */
export function layersUsing(source: string, id: string): number[] {
  const doc = parseSvg(source);
  const out = new Set<number>();
  const made = (n: SvgNode) => {
    for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (attr(doc.nodes[p], 'data-mvs-made') !== undefined) return true;
    return false;
  };
  for (const n of doc.nodes) {
    const linked = n.attrs.some((a) => LINK.test(a.name) && a.name !== FX_VAR_ATTR && a.value === id) || Object.values(fxLinks(n)).includes(id);
    if (!linked) continue;
    if (n.tag === 'stop') {
      const gid = n.parent !== null ? attr(doc.nodes[n.parent], 'id') : undefined;
      if (gid)
        for (const s of doc.nodes) if ([attr(s, 'fill'), attr(s, 'stroke')].some((v) => v?.replace(/\s/g, '') === `url(#${gid})`) && !made(s)) out.add(s.id);
    } else if (!made(n) && n !== doc.root) out.add(n.id);
  }
  return [...out];
}

/** Variables offered for a property, like Figma's picker: right type, in scope, not hidden. */
export function pickable(model: Variables, scope: VarScope | Paint, text = false): ColourVariable[] {
  const want: VarScope = scope === 'fill' && text ? 'text' : scope;
  const types = want === 'visible' ? ['boolean'] : (['color', 'number', 'string'] as const).filter((x) => SCOPES_OF[x].includes(want));
  return model.vars.filter((v) => !v.hidden && types.includes(typeOf(v)) && (!v.scopes?.length || v.scopes.includes(want)));
}

/* ------------------------------------------------------------ table edits */

/** A copy of a collection with its modes and variables (aliases inside it point at the copies), like Figma's. */
export function duplicateCollection(model: Variables, id: string): { model: Variables; id: string } {
  const col = model.collections.find((c) => c.id === id);
  if (!col) return { model, id: '' };
  const made = addCollection(model, `${col.name} copy`);
  const modeMap = new Map(col.modes.map((md) => [md.id, newVarId()]));
  const varMap = new Map(model.vars.filter((v) => v.collection === id).map((v) => [v.id, newVarId()]));
  const collections = made.model.collections.map((c) =>
    c.id === made.id ? { ...c, modes: col.modes.map((md) => ({ id: modeMap.get(md.id)!, name: md.name })) } : c,
  );
  const copies = model.vars
    .filter((v) => v.collection === id)
    .map((v) => ({
      ...v,
      id: varMap.get(v.id)!,
      collection: made.id,
      values: Object.fromEntries(
        Object.entries(v.values).map(([md, val]) => [modeMap.get(md) ?? md, 'alias' in val && varMap.has(val.alias) ? { alias: varMap.get(val.alias)! } : val]),
      ),
    }));
  return { model: { collections, vars: [...model.vars, ...copies] }, id: made.id };
}

/**
 * Drag to reorder, like Figma's table: the dragged variables move before `before` (or to the end of the
 * collection) and into `group` ("" for the top level), keeping their own names.
 */
export function moveVariables(model: Variables, ids: string[], before: string | null, group: string): Variables {
  const moving = model.vars.filter((v) => ids.includes(v.id)).map((v) => ({ ...v, name: (group ? `${group}/` : '') + leafOf(v.name) }));
  if (!moving.length) return model;
  const rest = model.vars.filter((v) => !ids.includes(v.id));
  const col = moving[0].collection;
  let at = before ? rest.findIndex((v) => v.id === before) : -1;
  if (at < 0) {
    const last = rest.map((v) => v.collection).lastIndexOf(col);
    at = last + 1;
  }
  return { ...model, vars: [...rest.slice(0, at), ...moving, ...rest.slice(at)] };
}

/** Moves a whole group (its variables, subgroups too) before another group's first variable. */
export function moveGroup(model: Variables, collection: string, group: string, before: string | null): Variables {
  const inGroup = (v: ColourVariable, g: string) => v.collection === collection && (groupOf(v.name) === g || groupOf(v.name).startsWith(`${g}/`));
  const ids = model.vars.filter((v) => inGroup(v, group)).map((v) => v.id);
  const rest = model.vars.filter((v) => !ids.includes(v.id));
  const target = before ? rest.find((v) => inGroup(v, before)) : undefined;
  const moving = model.vars.filter((v) => ids.includes(v.id));
  const at = target ? rest.indexOf(target) : rest.map((v) => v.collection).lastIndexOf(collection) + 1;
  return { ...model, vars: [...rest.slice(0, at), ...moving, ...rest.slice(at)] };
}

/* ------------------------------------------------------------------ code */

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** A variable's CSS custom property: its code syntax, else from its name ("Brand/Primary" → "--brand-primary"). */
export function cssName(v: ColourVariable): string {
  const own = v.code
    ?.trim()
    .replace(/^var\(\s*/, '')
    .replace(/\s*\)$/, '');
  return own ? (own.startsWith('--') ? own : `--${slug(own)}`) : `--${slug(v.name)}`;
}

const cssValue = (model: Variables, v: ColourVariable, mode: string): string => {
  const val = v.values[mode];
  if (!val) return typeOf(v) === 'number' ? '0' : typeOf(v) === 'string' ? '""' : typeOf(v) === 'boolean' ? 'false' : '#000000';
  if ('alias' in val) {
    const to = model.vars.find((x) => x.id === val.alias);
    return to ? `var(${cssName(to)})` : '#000000';
  }
  if ('number' in val)
    return v.scopes?.length === 1 && v.scopes[0] === 'opacity'
      ? fmt(val.number / 100, 3)
      : `${fmt(val.number, 3)}${v.scopes?.length === 1 && v.scopes[0] === 'weight' ? '' : 'px'}`;
  if ('string' in val) return JSON.stringify(val.string);
  if ('boolean' in val) return String(val.boolean);
  return val.color;
};

/** The variables as CSS custom properties: the first mode on :root, the others under [data-<collection>="<mode>"]. */
export function variablesCss(model: Variables): string {
  const blocks: string[] = [];
  for (const c of model.collections) {
    const vars = model.vars.filter((v) => v.collection === c.id);
    if (!vars.length) continue;
    c.modes.forEach((md, i) => {
      const sel = i === 0 ? ':root' : `[data-${slug(c.name)}="${slug(md.name)}"]`;
      blocks.push(`/* ${c.name} · ${md.name} */\n${sel} {\n${vars.map((v) => `  ${cssName(v)}: ${cssValue(model, v, md.id)};`).join('\n')}\n}`);
    });
  }
  return blocks.join('\n\n');
}

/** The variables as design tokens (the W3C format Figma and Tokens Studio read): collection → mode → groups → token. */
export function variablesJson(model: Variables): string {
  const out: Record<string, Record<string, unknown>> = {};
  for (const c of model.collections) {
    out[c.name] = {};
    for (const md of c.modes) {
      const tree: Record<string, unknown> = {};
      for (const v of model.vars.filter((x) => x.collection === c.id)) {
        const val = v.values[md.id] ?? blankValue(v);
        const to = 'alias' in val ? model.vars.find((x) => x.id === val.alias) : null;
        const token = {
          $type: typeOf(v),
          $value: to ? `{${to.name.split('/').join('.')}}` : 'alias' in val ? null : plainValue(val),
          ...(v.description ? { $description: v.description } : {}),
        };
        const path = v.name.split('/').map((p) => p.trim());
        let at = tree;
        for (const part of path.slice(0, -1)) at = (at[part] ??= {}) as Record<string, unknown>;
        at[path[path.length - 1]] = token;
      }
      out[c.name][md.name] = tree;
    }
  }
  return JSON.stringify(out, null, 2);
}

/* ------------------------------------------------------- selection colours */

export type SelColour = { key: string; colour: string; variable: string | null; targets: { id: number; prop: Paint }[] };

/**
 * Figma's Selection colours: every solid colour in the picked layers (and inside picked groups), one row per colour
 * or variable, with the shapes and paints that use it. Gradients, none and made copies are left out.
 */
export function selectionColours(doc: SvgDoc, ids: number[]): SelColour[] {
  const rows = new Map<string, SelColour>();
  const seen = new Set<number>();
  const made = (n: SvgNode) => attr(n, 'data-mvs-made') !== undefined;
  const walk = (id: number) => {
    const n = doc.nodes[id];
    if (!n || seen.has(id) || made(n) || n.tag === 'defs' || n.tag === 'mask' || n.tag === 'clipPath') return;
    seen.add(id);
    if (n.tag !== 'g' && n.tag !== 'svg')
      for (const prop of ['fill', 'stroke'] as const) {
        const v = attr(n, prop);
        const link = attr(n, VAR_ATTR[prop]) ?? null;
        if (!v || !/^#[0-9a-f]{3,8}$/i.test(v)) continue;
        const op = Number(attr(n, `${prop}-opacity`) ?? '1');
        const colour = joinColour(v, Number.isFinite(op) && op > 0 ? op : 1);
        const key = link ? `v:${link}` : `c:${colour}`;
        const row = rows.get(key) ?? { key, colour, variable: link, targets: [] };
        row.targets.push({ id: n.id, prop });
        rows.set(key, row);
      }
    n.children.forEach(walk);
  };
  ids.forEach(walk);
  return [...rows.values()];
}
