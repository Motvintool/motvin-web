import { paperNow, strokeAreaData, strokeLookOf, tidyD, type BooleanOp } from './boolean';
import { groupNodes, pathMarkup, shapesWithin, type EditResult } from './edit';
import { shapeToPathData } from './shapes';
import { sideOf } from './strokeSide';
import { applyEdits, attr, inherited, parseSvg, removeNodeEdit, setAttrEdit, SHAPE_TAGS, viewBoxOf, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { MADE_ATTR } from './warp';

/**
 * Live boolean groups, like Figma's: Union, Subtract, Intersect and Exclude keep the shapes they're made from inside a
 * group, still there to move and edit, and draw only the result. The result is a made path at the bottom of the group
 * (it takes the bottom shape's look) and is redrawn after every edit; the shapes themselves are hidden. Flatten turns
 * the group into that one path.
 */

export const BOOL_ATTR = 'data-mvs-bool';
/** A shape inside a boolean group switched off with its eye: left out of the result. */
export const BOOL_OFF_ATTR = 'data-mvs-off';
const OPS: BooleanOp[] = ['union', 'subtract', 'intersect', 'exclude'];
export const BOOL_NAMES: Record<BooleanOp, string> = { union: 'Union', subtract: 'Subtract', intersect: 'Intersect', exclude: 'Exclude' };

export const boolOf = (n: SvgNode | undefined): BooleanOp | null => {
  const v = n && n.tag === 'g' ? attr(n, BOOL_ATTR) : undefined;
  return v && (OPS as string[]).includes(v) ? (v as BooleanOp) : null;
};

const isMade = (n: SvgNode) => attr(n, MADE_ATTR) !== undefined;

/** The boolean group the picked shapes are exactly (or sit in), if any: the innermost one. */
export function boolGroupOf(doc: SvgDoc, ids: number[]): SvgNode | null {
  for (const id of ids) {
    for (let p = doc.nodes[id]?.parent ?? null; p !== null; p = doc.nodes[p].parent) {
      if (boolOf(doc.nodes[p])) return doc.nodes[p];
    }
  }
  return null;
}

/**
 * What a selection paints, like Figma's: each boolean group picked whole counts as its look shape (the one its result
 * takes fill and stroke from), and every other picked shape counts as itself, so groups and loose shapes picked
 * together all change. `groups` are the boolean groups picked whole; `loose` the shapes outside them.
 */
let paintMemo: { doc: SvgDoc; ids: number[]; out: { ids: number[]; groups: number[]; loose: number[] } } | null = null;
/** See paintTargetsFor: kept while the file and the picked ids stay the same (the panel asks on every redraw). */
export function paintTargetsOf(doc: SvgDoc, ids: number[]): { ids: number[]; groups: number[]; loose: number[] } {
  if (paintMemo?.doc !== doc || paintMemo.ids !== ids) paintMemo = { doc, ids, out: paintTargetsFor(doc, ids) };
  return paintMemo.out;
}

function paintTargetsFor(doc: SvgDoc, ids: number[]): { ids: number[]; groups: number[]; loose: number[] } {
  const picked = new Set(ids);
  const out: number[] = [];
  const groups: number[] = [];
  const loose: number[] = [];
  for (const id of ids) {
    // The outermost boolean group around this shape that is picked whole.
    let whole: SvgNode | null = null;
    for (let p = doc.nodes[id]?.parent ?? null; p !== null; p = doc.nodes[p].parent) {
      const g = doc.nodes[p];
      if (boolOf(g) && shapesWithin(doc, g).every((i) => picked.has(i))) whole = g;
    }
    if (!whole) {
      if (!out.includes(id)) out.push(id);
      loose.push(id);
      continue;
    }
    if (groups.includes(whole.id)) continue;
    groups.push(whole.id);
    const look = boolLookOf(doc, whole)?.id ?? id;
    if (!out.includes(look)) out.push(look);
  }
  return { ids: out, groups, loose };
}

/** A shape that is only a line (a stroke, no fill): it has no area of its own. */
function isLineOnly(doc: SvgDoc, n: SvgNode): boolean {
  if (!SHAPE_TAGS.has(n.tag)) return false;
  const fill = n.tag === 'line' || n.tag === 'polyline' ? 'none' : (inherited(doc, n, 'fill') ?? '#000');
  return fill === 'none' && strokeLookOf(doc, n) !== null;
}

/**
 * Path data for one source of a boolean group: a shape, the shapes of a group, or a nested boolean's result. With
 * `outline`, a line counts as the area its stroke covers (like Outline stroke), so it takes part.
 */
function sourceData(doc: SvgDoc, n: SvgNode, outline?: (n: SvgNode) => string | null): string[] {
  if (boolOf(n)) {
    const made = n.children.map((c) => doc.nodes[c]).find((c) => isMade(c) && c.tag === 'path');
    return made ? [attr(made, 'd') ?? ''] : [];
  }
  if (SHAPE_TAGS.has(n.tag)) {
    const own = outline && isLineOnly(doc, n) ? outline(n) : null;
    return [own ?? shapeToPathData(n) ?? ''];
  }
  return n.children.flatMap((c) => (isMade(doc.nodes[c]) ? [] : sourceData(doc, doc.nodes[c], outline)));
}

/** Every drawn shape of a source (a group's too), for telling lines from filled shapes. */
function shapesOf(doc: SvgDoc, n: SvgNode): SvgNode[] {
  if (SHAPE_TAGS.has(n.tag)) return isMade(n) ? [] : [n];
  return n.children.flatMap((c) => shapesOf(doc, doc.nodes[c]));
}

/** The shape a boolean group's result takes its look from (the bottom one in use), like Figma's group paint. */
export function boolLookOf(doc: SvgDoc, g: SvgNode): SvgNode | null {
  const on = g.children.map((c) => doc.nodes[c]).filter((k) => !isMade(k) && attr(k, BOOL_OFF_ATTR) !== 'true');
  return on.length ? firstShape(doc, lookSource(doc, on, boolOf(g))) : null;
}

/**
 * The source whose look the result takes: the top one, or the bottom one for subtract (what's left of it), like Figma.
 * A line on top has no fill to give: the result takes the topmost filled source's look instead (a line's own only when
 * every source is a line).
 */
function lookSource(doc: SvgDoc, on: SvgNode[], op: BooleanOp | null): SvgNode {
  if (op === 'subtract') return on[0];
  const filled = [...on].reverse().find((s) => !shapesOf(doc, s).every((n) => isLineOnly(doc, n)));
  return filled ?? on[on.length - 1];
}

/** A shape with an inside: anything but an open line (a path counts when its data closes). */
function isClosedShape(n: SvgNode): boolean {
  if (n.tag === 'line' || n.tag === 'polyline') return false;
  if (n.tag === 'path') return /[zZ]\s*$/.test((attr(n, 'd') ?? '').trim());
  return true;
}

function firstShape(doc: SvgDoc, n: SvgNode): SvgNode | null {
  if (SHAPE_TAGS.has(n.tag)) return n;
  for (const c of n.children) {
    const hit = firstShape(doc, doc.nodes[c]);
    if (hit) return hit;
  }
  return null;
}

type Paper = NonNullable<ReturnType<typeof paperNow>>;

/**
 * Results kept from earlier redraws: every edit redraws every boolean group, and most groups haven't changed. Keyed by
 * everything the result depends on; the oldest go first.
 */
const remembered = new Map<string, string | null>();
function remember<T extends string | null>(key: string, make: () => T): T {
  if (remembered.has(key)) {
    const v = remembered.get(key) as T;
    remembered.delete(key);
    remembered.set(key, v);
    return v;
  }
  const v = make();
  remembered.set(key, v);
  if (remembered.size > 200) remembered.delete(remembered.keys().next().value!);
  return v;
}

function combineData(paper: Paper, parts: string[][], op: BooleanOp): string {
  return remember(`${op}\n${JSON.stringify(parts)}`, () => combineNow(paper, parts, op));
}

function combineNow(paper: Paper, parts: string[][], op: BooleanOp): string {
  const items = parts.map((ds) => {
    const p = new paper.CompoundPath(ds.join(' '));
    return p as paper.PathItem;
  });
  if (!items.length) return '';
  let result: paper.PathItem;
  if (items.length === 1) result = items[0];
  else if (op === 'subtract') {
    const rest = items.slice(1).reduce((a, b) => a.unite(b, { insert: false }));
    result = items[0].subtract(rest, { insert: false });
  } else {
    const method = op === 'union' ? 'unite' : op === 'intersect' ? 'intersect' : 'exclude';
    result = items.slice(1).reduce((a, b) => a[method](b, { insert: false }) as paper.PathItem, items[0]);
  }
  const d = tidyD(result.pathData);
  items.forEach((i) => i.remove());
  result.remove();
  return d;
}

/** The result path's markup: the bottom shape's look, drawn even though its sources are hidden. */
function resultMarkup(doc: SvgDoc, look: SvgNode, d: string, area = true): string {
  let m = pathMarkup(look, d)
    .replace(/ visibility="[^"]*"/g, '')
    .replace(/ data-name="[^"]*"/g, '')
    .replace(new RegExp(` ${BOOL_OFF_ATTR}="[^"]*"`, 'g'), '')
    .replace(/ id="[^"]*"/g, '');
  if (area && /[Mm][^Mm]*[Mm]/.test(d) && !/ fill-rule=/.test(m)) m = m.replace('<path ', '<path fill-rule="evenodd" ');
  return m.replace('<path ', `<path ${MADE_ATTR}="bool" data-name="Result" `);
}

/**
 * Redraws every boolean group's result from its shapes (innermost groups first, so a nested one's result is fresh
 * for its parent). Runs after every edit; needs paper.js loaded (it is, once any boolean was made this session).
 */
export function refreshBool(source: string): string {
  if (!source.includes(BOOL_ATTR)) return source;
  const paper = paperNow();
  if (!paper) return source;
  let next = source;
  // One group per pass (deepest first), since a parent reads its nested group's new result.
  for (let guard = 0; guard < 50; guard++) {
    const doc = parseSvg(next);
    const groups = doc.nodes.filter((n) => boolOf(n));
    const depth = (n: SvgNode) => {
      let k = 0;
      for (let p = n.parent; p !== null; p = doc.nodes[p].parent) k++;
      return k;
    };
    groups.sort((a, b) => depth(b) - depth(a));
    let changed = false;
    for (const g of groups) {
      const edits = refreshOne(next, doc, g, paper);
      if (edits === null) continue;
      if (!edits.length) continue;
      next = applyEdits(next, edits);
      changed = true;
      break;
    }
    if (!changed) break;
  }
  return next;
}

function refreshOne(source: string, doc: SvgDoc, g: SvgNode, paper: Paper): TextEdit[] | null {
  const op = boolOf(g)!;
  const kids = g.children.map((c) => doc.nodes[c]);
  const made = kids.filter(isMade);
  const sources = kids.filter((k) => !isMade(k));
  // Nothing of its own left (all deleted): the group goes too.
  if (!sources.length) return [removeNodeEdit(source, g)];
  const edits: TextEdit[] = [];
  // Sources are never drawn themselves (the result is).
  for (const s of sources) if (attr(s, 'visibility') !== 'hidden') edits.push(setAttrEdit(s, 'visibility', 'hidden'));
  const on = sources.filter((s) => attr(s, BOOL_OFF_ATTR) !== 'true');
  const look = on.length ? firstShape(doc, lookSource(doc, on, op)) : null;
  const shapes = on.flatMap((s) => (boolOf(s) ? [] : shapesOf(doc, s)));
  const allLines = shapes.length > 0 && on.every((s) => !boolOf(s)) && shapes.every((n) => isLineOnly(doc, n));
  // Outlined shapes with an inside (an icon's stroked rectangles): their geometry combines and the result keeps the
  // stroke, like Figma's. Open lines have no inside: see below.
  const outlined = allLines && shapes.every(isClosedShape);
  let d = '';
  let markup = '';
  if (look && allLines && !outlined && op === 'union') {
    // Lines only (like a cross of two strokes): the union draws them all as one stroked path, still lines.
    d = tidyD(shapes.map((n) => shapeToPathData(n) ?? '').join(' '));
    markup = d ? resultMarkup(doc, look, d, false) : '';
  } else if (look && outlined) {
    d = combineData(
      paper,
      on.map((s) => sourceData(doc, s)),
      op,
    );
    if (d) markup = resultMarkup(doc, look, d);
  } else if (look) {
    // Lines take part by the area their stroke covers; a result that takes a line's look is filled in its colour.
    const vw = viewBoxOf(doc)[2];
    const outline = (n: SvgNode) => {
      const sl = strokeLookOf(doc, n);
      if (!sl) return null;
      const line = shapeToPathData(n) ?? '';
      return remember(
        `outline\n${vw} ${sl.width} ${sl.cap} ${sl.join} ${sl.limit} ${sideOf(doc, n)}\n${line}`,
        () => strokeAreaData(paper, doc, n, sl, vw)?.d ?? null,
      );
    };
    d = combineData(
      paper,
      on.map((s) => sourceData(doc, s, outline)),
      op,
    );
    if (d) {
      markup = resultMarkup(doc, look, d);
      const sl = isLineOnly(doc, look) ? strokeLookOf(doc, look) : null;
      if (sl)
        markup = markup
          .replace(
            /\s(?:fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-miterlimit|stroke-dasharray|stroke-dashoffset|data-mvs-side|data-mvs-side-widths)="[^"]*"/g,
            '',
          )
          .replace('<path ', `<path fill="${sl.stroke}" stroke="none" `);
    }
  }
  const old = made.find((m) => m.tag === 'path');
  if (old && markup && source.slice(old.start, old.end) === markup && made.length === 1 && !edits.length) return [];
  for (const m of made) edits.push({ start: m.start, end: m.end, text: '' });
  if (markup) edits.push({ start: sources[0].start, end: sources[0].start, text: markup });
  return edits;
}

/**
 * ⌥⇧U / ⌥⇧S / ⌥⇧I / ⌥⇧E on the picked shapes: a live boolean group of them. Picking a boolean group (or shapes in
 * one) and choosing another operation changes that group's, like Figma.
 */
export function makeBoolGroup(source: string, ids: number[], op: BooleanOp): EditResult {
  const doc = parseSvg(source);
  // The whole of one boolean group picked: change its operation.
  const g = boolGroupOf(doc, ids);
  // (With another layer picked too, it's a new boolean of the group and that layer, below.)
  if (g && shapesWithin(doc, g).every((id) => ids.includes(id)) && ids.every((id) => shapesWithin(doc, g).includes(id))) {
    const named = attr(g, 'data-name');
    const edits = [setAttrEdit(g, BOOL_ATTR, op)];
    if (!named || Object.values(BOOL_NAMES).includes(named)) edits.push(setAttrEdit(g, 'data-name', BOOL_NAMES[op]));
    const next = refreshBool(applyEdits(source, edits));
    const after = parseSvg(next);
    return { source: next, select: after.nodes[g.id] ? shapesWithin(after, after.nodes[g.id]) : ids };
  }
  const grouped = groupNodes(source, ids);
  if (grouped.source === source) return { source, select: ids };
  const gd = parseSvg(grouped.source);
  // The new group: the innermost group holding every picked shape.
  const picked = grouped.select ?? [];
  let group: SvgNode | null = null;
  for (let p = gd.nodes[picked[0] ?? -1]?.parent ?? null; p !== null; p = gd.nodes[p].parent) {
    const cand = gd.nodes[p];
    if (cand.tag !== 'g') continue;
    const inside = new Set(shapesWithin(gd, cand));
    if (picked.every((id) => inside.has(id))) {
      group = cand;
      break;
    }
  }
  if (!group) return { source, select: ids };
  const withAttrs = applyEdits(grouped.source, [setAttrEdit(group, BOOL_ATTR, op), setAttrEdit(group, 'data-name', BOOL_NAMES[op])]);
  const next = refreshBool(withAttrs);
  const after = parseSvg(next);
  const ag = after.nodes[group.id];
  return { source: next, select: ag ? shapesWithin(after, ag) : ids };
}

/** Flatten (⌘E), like Figma: a boolean group becomes its result, one plain path. */
export function flattenBool(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  const g = boolGroupOf(doc, ids);
  if (!g) return { source, select: ids };
  const made = g.children.map((c) => doc.nodes[c]).find((c) => isMade(c) && c.tag === 'path');
  if (!made) return { source, select: ids };
  const markup = source
    .slice(made.start, made.end)
    .replace(` ${MADE_ATTR}="bool"`, '')
    .replace(' data-name="Result"', attr(g, 'data-name') ? ` data-name="${attr(g, 'data-name')}"` : '');
  const next = applyEdits(source, [{ start: g.start, end: g.end, text: markup }]);
  const after = parseSvg(next);
  const hit = after.shapes.find((s) => s.start === g.start);
  return { source: next, select: hit ? [hit.id] : [] };
}

/** Ungroup of a boolean group: its shapes come back as they were (drawn again), the result goes. */
export function releaseBool(source: string, g: SvgNode, doc: SvgDoc): TextEdit[] {
  const edits: TextEdit[] = [];
  for (const k of g.children.map((c) => doc.nodes[c])) {
    if (isMade(k)) {
      edits.push({ start: k.start, end: k.end, text: '' });
      continue;
    }
    for (const name of ['visibility', BOOL_OFF_ATTR]) {
      const a = k.attrs.find((x) => x.name === name);
      if (a) edits.push({ start: a.start - 1, end: a.end, text: '' });
    }
  }
  const a = g.attrs.find((x) => x.name === BOOL_ATTR);
  if (a) edits.push({ start: a.start - 1, end: a.end, text: '' });
  return edits;
}

/**
 * Going inside a picked boolean group, like Figma's Enter: its own shapes (the result left out), or null when no
 * boolean group's result is picked.
 */
export function boolInsidePick(doc: SvgDoc, ids: number[]): number[] | null {
  const result = ids.map((id) => doc.nodes[id]).find((n) => n && attr(n, MADE_ATTR) === 'bool');
  const g = result && result.parent !== null ? doc.nodes[result.parent] : null;
  if (!g || !boolOf(g)) return null;
  return g.children
    .map((c) => doc.nodes[c])
    .filter((c) => !isMade(c))
    .flatMap((c) => shapesWithin(doc, c));
}
