import { selectionBounds, shapesWithin } from './edit';
import { applyEdits, attr, escapeAttr, inherited, NAME_ATTR, parseSvg, pruneDefs, SHAPE_TAGS, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { FX_ATTR, LIVE_ATTR, MADE_ATTR, MASKER_ATTR, refreshLive } from './warp';

/**
 * Clips and masks in a drawing from elsewhere (the library, another app) as Studio's own mask groups, like Figma's
 * import: the mask becomes a layer in the group it masks, so it shows in Layers and can be moved, edited or released.
 * One that can't be exactly the same that way is left as it was.
 */

type Box = [number, number, number, number];

/** What a mask's shapes took from where they were written: said on them, as they now sit in the group they mask. */
const PASSED: Record<string, string> = {
  fill: '#000',
  stroke: 'none',
  'stroke-width': '1',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-miterlimit': '4',
  'stroke-dasharray': 'none',
  'fill-rule': 'nonzero',
  'clip-rule': 'nonzero',
  'fill-opacity': '1',
  'stroke-opacity': '1',
};

/** Copies of shared masks may add up to this much text; past it the rest stay as they were. */
const ROOM = 400_000;

const refIn = (n: SvgNode, name: string) => /^\s*url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(attr(n, name) ?? '')?.[1];
const inside = (a: Box, b: Box, e: number) => a[0] >= b[0] - e && a[1] >= b[1] - e && a[2] <= b[2] + e && a[3] <= b[3] + e;

export function masksAsLayers(source: string): string {
  if (!/\s(clip-path|mask)="\s*url\(/.test(source)) return source;
  const doc = parseSvg(source);
  if (doc.error || !doc.root) return source;
  const defs = new Map<string, SvgNode>();
  for (const n of doc.nodes) if ((n.tag === 'clipPath' || n.tag === 'mask') && attr(n, MADE_ATTR) === undefined) defs.set(attr(n, 'id') ?? '', n);
  if (!defs.size) return source;

  const taken = new Set([...source.matchAll(/ data-mvs-fx="([^"]*)"/g)].map((m) => m[1]));
  let count = 0;
  const nextId = () => {
    let id = '';
    do id = `m${++count}`;
    while (taken.has(id));
    taken.add(id);
    return id;
  };

  const cuts: TextEdit[] = [];
  // What goes in at a place: the ends of what comes before it first, then the starts of what follows.
  const ends = new Map<number, string>();
  const starts = new Map<number, string>();
  let added = 0;

  const visit = (n: SvgNode) => {
    // (Inner layers first, so their closing tags come before the outer group's.)
    for (const c of n.children) {
      const child = doc.nodes[c];
      if ((child.tag === 'g' || SHAPE_TAGS.has(child.tag)) && attr(child, MADE_ATTR) === undefined && attr(child, 'data-mvs-instance') === undefined)
        visit(child);
    }
    if (n === doc.root) return;
    const [clip, mask] = [refIn(n, 'clip-path'), refIn(n, 'mask')];
    if ((clip === undefined) === (mask === undefined)) return;
    const def = defs.get((clip ?? mask)!);
    const layer = def && maskLayer(doc, n, def);
    if (!layer || added + layer.text.length > ROOM) return;
    added += layer.text.length;
    const a = n.attrs.find((x) => x.name === (clip !== undefined ? 'clip-path' : 'mask'))!;
    const name = attr(n, NAME_ATTR);
    const live = `${LIVE_ATTR}="${layer.kind}" ${FX_ATTR}="${nextId()}"`;
    // A plain group is the mask group itself. A shape, or a group with looks of its own that come first (a filter),
    // sits in a new one.
    const itself = n.tag === 'g' && !n.selfClosing && ['filter', LIVE_ATTR, 'data-mvs-bool', 'data-mvs-symbol'].every((k) => attr(n, k) === undefined);
    if (itself) {
      const plain = name === undefined || /^Group( \d+)?$/.test(name);
      cuts.push({ start: a.start, end: a.end, text: `${live}${name === undefined ? ` ${NAME_ATTR}="Mask group"` : ''}` });
      const old = n.attrs.find((x) => x.name === NAME_ATTR);
      if (plain && old) cuts.push({ start: old.start, end: old.end, text: `${NAME_ATTR}="Mask group"` });
      ends.set(n.closeStart, (ends.get(n.closeStart) ?? '') + layer.text);
      return;
    }
    // A blend mode mixes with what's under the whole group, so it goes on the group.
    const style = n.attrs.find((x) => x.name === 'style');
    cuts.push({ start: a.start, end: a.end, text: '' });
    if (style) cuts.push({ start: style.start, end: style.end, text: '' });
    starts.set(n.start, `<g ${live} ${NAME_ATTR}="Mask group"${style ? ` style="${escapeAttr(style.value)}"` : ''}>${starts.get(n.start) ?? ''}`);
    ends.set(n.end, `${ends.get(n.end) ?? ''}${layer.text}</g>`);
  };
  visit(doc.root);
  if (!added) return source;

  const edits: TextEdit[] = [...cuts];
  for (const at of new Set([...ends.keys(), ...starts.keys()])) edits.push({ start: at, end: at, text: (ends.get(at) ?? '') + (starts.get(at) ?? '') });
  return pruneDefs(refreshLive(applyEdits(source, edits)));
}

/** The layer that takes a clip's or mask's place in `n`, and the kind of mask it is. Null when it can't be the same. */
function maskLayer(doc: SvgDoc, n: SvgNode, def: SvgNode): { text: string; kind: 'clip' | 'mask' | 'alpha' } | null {
  const isMask = def.tag === 'mask';
  if (attr(def, isMask ? 'maskContentUnits' : 'clipPathUnits') === 'objectBoundingBox') return null;
  if (refIn(def, 'clip-path') || refIn(def, 'mask') || attr(def, 'transform') !== undefined) return null;
  const kids = def.children.map((c) => doc.nodes[c]).filter((c) => c.tag !== 'title' && c.tag !== 'desc');
  if (!kids.length) return null;
  const all: SvgNode[] = [];
  const walk = (c: SvgNode) => {
    all.push(c);
    c.children.forEach((x) => walk(doc.nodes[x]));
  };
  kids.forEach(walk);
  // Drawn shapes only; masks of masks, hidden parts and moved ones stay as they were.
  if (all.some((c) => c.tag !== 'g' && !SHAPE_TAGS.has(c.tag))) return null;
  if (all.some((c) => ['clip-path', 'mask', 'visibility', 'display', LIVE_ATTR].some((k) => attr(c, k) !== undefined))) return null;
  if (!isMask && all.some((c) => c.tag === 'g' || attr(c, 'transform') !== undefined)) return null;

  let kind: 'clip' | 'mask' | 'alpha' = 'clip';
  if (isMask) {
    const type = attr(def, 'mask-type') ?? /mask-type:\s*(\w+)/.exec(attr(def, 'style') ?? '')?.[1];
    // A mask in plain white shows what its shapes cover: the same by its alpha, whatever colour it's given later.
    const white = (v: string | undefined) => v === undefined || v === 'none' || /^(#fff(fff)?|white)$/i.test(v);
    const shapes = all.filter((c) => c.tag !== 'g');
    const allWhite = shapes.every(
      (c) => c.tag !== 'image' && white(inherited(doc, c, 'fill') ?? '#000') && white(inherited(doc, c, 'stroke')) && attr(c, 'filter') === undefined,
    );
    kind = type === 'alpha' || allWhite ? 'alpha' : 'mask';
    if (!maskAreaHolds(doc, n, def, kids)) return null;
  }

  const part = (c: SvgNode, extra: string) => {
    const missing = Object.entries(PASSED).flatMap(([k, unset]) => {
      if (attr(c, k) !== undefined) return [];
      const was = inherited(doc, c, k) ?? unset;
      return was === (inherited(doc, n, k) ?? unset) ? [] : [`${k}="${escapeAttr(was)}"`];
    });
    // (An id would be there twice when a mask is shared.)
    const id = c.attrs.find((a) => a.name === 'id');
    const text = id ? doc.source.slice(c.start, id.start) + doc.source.slice(id.end, c.end) : doc.source.slice(c.start, c.end);
    const at = c.nameEnd - c.start;
    return `${text.slice(0, at)}${extra}${missing.map((m) => ` ${m}`).join('')}${text.slice(at)}`;
  };
  const mark = ` ${MASKER_ATTR}="1"`;
  const text = kids.length === 1 ? part(kids[0], mark) : `<g${mark}>${kids.map((c) => part(c, '')).join('')}</g>`;
  return { text, kind };
}

/** Whether a mask's own area (x, y, width, height) leaves its shapes, or what it masks, whole. */
function maskAreaHolds(doc: SvgDoc, n: SvgNode, def: SvgNode, kids: SvgNode[]): boolean {
  const boxOf = (list: SvgNode[]) =>
    selectionBounds(
      doc,
      list.flatMap((c) => (c.tag === 'g' ? shapesWithin(doc, c) : [c.id])),
    ) as Box | null;
  const art = boxOf([n]);
  if (!art) return false;
  const read = (name: string, unset: number) => {
    const v = attr(def, name);
    return v === undefined ? unset : v.endsWith('%') ? parseFloat(v) / 100 : Number(v);
  };
  const own = attr(def, 'maskUnits') === 'userSpaceOnUse';
  if (own && ['x', 'y', 'width', 'height'].some((k) => attr(def, k) === undefined || attr(def, k)!.endsWith('%'))) return false;
  const [x, y, w, h] = [read('x', -0.1), read('y', -0.1), read('width', 1.2), read('height', 1.2)];
  if (![x, y, w, h].every(Number.isFinite)) return false;
  const [aw, ah] = [art[2] - art[0], art[3] - art[1]];
  const area: Box = own ? [x, y, x + w, y + h] : [art[0] + x * aw, art[1] + y * ah, art[0] + (x + w) * aw, art[1] + (y + h) * ah];
  const room = Math.max(aw, ah) * 0.005;
  const shape = boxOf(kids);
  return inside(art, area, room) || (!!shape && inside(shape, area, room));
}
