import { densify, loadPaper, tidyD } from './boolean';
import type { EditResult } from './edit';
import { convertToPath, duplicateNodes, pathMarkup, selectionBounds, setAttrsOn, shapesWithin } from './edit';
import { fmt, type Point } from './pathData';
import { shapeToPathData } from './shapes';
import { applyEdits, attr, parseSvg, removeAttrEdit, removeNodeEdit, setAttrEdit, SHAPE_TAGS, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { transformPathData, type Matrix } from './transform';

/**
 * Transform and warp tools for logos, like Illustrator's: Skew, Transform Each, Repeat Grid, Warp (Arc, Arch, Bulge,
 * Flag, Wave, Fish, Rise, Squeeze, Inflate, Perspective), Select Same, and Live Mirror.
 */

/** The picked shapes, with groups opened up to the shapes inside them. */
export function shapesIn(doc: SvgDoc, ids: number[]): SvgNode[] {
  const out = new Set<number>();
  for (const id of ids) {
    const n = doc.nodes[id];
    if (!n) continue;
    if (SHAPE_TAGS.has(n.tag)) out.add(id);
    else for (const s of shapesWithin(doc, n)) out.add(s);
  }
  return [...out].sort((a, b) => a - b).map((id) => doc.nodes[id]);
}

/** Every picked shape as a path (so any change of form can be written into its points). Ids stay the same. */
function asPaths(source: string, ids: number[]): { source: string; doc: SvgDoc; nodes: SvgNode[] } {
  const doc0 = parseSvg(source);
  const shapes = shapesIn(doc0, ids);
  const next = convertToPath(
    source,
    shapes.filter((n) => n.tag !== 'path').map((n) => n.id),
  );
  const doc = parseSvg(next);
  return { source: next, doc, nodes: shapes.map((n) => doc.nodes[n.id]).filter(Boolean) };
}

/** Moves every picked shape's points through `m`; stroke widths stay as they are. */
function transformShapes(source: string, ids: number[], m: (node: SvgNode) => Matrix): string {
  const { source: src, nodes } = asPaths(source, ids);
  const edits = nodes.map((n) => setAttrEdit(n, 'd', transformPathData(attr(n, 'd') ?? '', m(n))));
  return applyEdits(src, edits);
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Skew (shear) around the picked shapes' middle: `x` leans them sideways, `y` up and down, in degrees. */
export function skewShapes(source: string, ids: number[], x: number, y: number): string {
  const box = selectionBounds(parseSvg(source), ids);
  if (!box || (!x && !y)) return source;
  const [cx, cy] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const [tx, ty] = [Math.tan(rad(x)), Math.tan(rad(y))];
  // Translate to the middle, shear, translate back.
  const m: Matrix = [1, ty, tx, 1, -tx * cy, -ty * cx];
  return transformShapes(source, ids, () => m);
}

/** Transform Each: every picked shape scaled (%) and turned (degrees) around its own middle, like Illustrator. */
export function transformEach(source: string, ids: number[], scale: number, rotate: number): string {
  const doc = parseSvg(source);
  const k = scale / 100;
  const cos = Math.cos(rad(rotate)) * k;
  const sin = Math.sin(rad(rotate)) * k;
  return transformShapes(source, ids, (n) => {
    const box = selectionBounds(doc, [n.id]) ?? [0, 0, 0, 0];
    const [cx, cy] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    return [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy];
  });
}

/**
 * Repeat Grid: the picked shapes copied into `cols` × `rows`, `gap` apart (in canvas units). With `fit`, the whole
 * grid is then scaled down into the picked shapes' own box, so it stays inside the frame.
 */
export function repeatGrid(source: string, ids: number[], cols: number, rows: number, gap: number, fit = false): EditResult {
  const box = selectionBounds(parseSvg(source), ids);
  if (!box || cols * rows < 2) return { source, select: ids };
  const [x0, y0, bw, bh] = [box[0], box[1], box[2] - box[0], box[3] - box[1]];
  // With fit, the picked shapes (and the gap) shrink first, so the finished grid fills their own box.
  const k = fit ? Math.min(1, bw / (cols * bw + (cols - 1) * gap), bh / (rows * bh + (rows - 1) * gap)) : 1;
  // A mark on the picked shapes, copied with them, finds every copy at the end (ids move as copies go in).
  const scaled = k < 1 ? transformShapes(source, ids, () => [k, 0, 0, k, x0 - k * x0, y0 - k * y0]) : source;
  let next = setAttrsOn(scaled, ids, { [GRID_MARK]: '1' });
  const [w, h] = [(bw + gap) * k, (bh + gap) * k];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (!r && !c) continue;
      const dup = duplicateNodes(next, ids);
      if (!dup.select?.length) continue;
      const copies = shapesIn(parseSvg(dup.source), dup.select);
      const conv = convertToPath(
        dup.source,
        copies.filter((n) => n.tag !== 'path').map((n) => n.id),
      );
      const doc = parseSvg(conv);
      const m: Matrix = [1, 0, 0, 1, c * w, r * h];
      next = applyEdits(
        conv,
        copies.map((n) => setAttrEdit(doc.nodes[n.id], 'd', transformPathData(attr(doc.nodes[n.id], 'd') ?? '', m))),
      );
    }
  const marked = parseSvg(next)
    .nodes.filter((n) => n && attr(n, GRID_MARK) !== undefined)
    .map((n) => n.id);
  return { source: setAttrsOn(next, marked, { [GRID_MARK]: null }), select: marked };
}
const GRID_MARK = 'data-mvs-grid';

export type WarpStyle = 'arc' | 'arch' | 'bulge' | 'flag' | 'wave' | 'fish' | 'rise' | 'squeeze' | 'inflate' | 'perspective';
export const WARP_STYLES: [WarpStyle, string][] = [
  ['arc', 'Arc'],
  ['arch', 'Arch'],
  ['bulge', 'Bulge'],
  ['flag', 'Flag'],
  ['wave', 'Wave'],
  ['fish', 'Fish'],
  ['rise', 'Rise'],
  ['squeeze', 'Squeeze'],
  ['inflate', 'Inflate'],
  ['perspective', 'Perspective'],
];

/**
 * Where a point goes under a warp. `u`, `v` are its place in the box (0…1 across, 0…1 down), `b` the bend (−1…1).
 * Gives the new place as a share of the box, like Illustrator's Warp options.
 */
function warpPoint(style: WarpStyle, u: number, v: number, b: number): [number, number] {
  const s = u * 2 - 1; // −1 left … 1 right
  const t = v * 2 - 1; // −1 top … 1 bottom
  switch (style) {
    case 'arc':
      // The whole box bends up (or down) like text on a circle: the top edge spreads, the bottom tucks in.
      return [0.5 + s * 0.5 * (1 - b * 0.25 * t), v - b * 0.3 * (1 - s * s)];
    case 'arch':
      return [u, v - b * 0.25 * (1 - s * s)];
    case 'bulge':
      return [u, 0.5 + t * 0.5 * (1 + b * 0.5 * (1 - s * s))];
    case 'flag':
      return [u, v + b * 0.15 * Math.sin(s * Math.PI)];
    case 'wave':
      return [u, v + b * 0.12 * Math.sin(s * Math.PI * 2)];
    case 'fish':
      // Fat in the middle, pinched at the right like a fish's tail.
      return [u, 0.5 + t * 0.5 * (1 + b * 0.6 * Math.sin(u * Math.PI) - b * 0.35 * u)];
    case 'rise':
      return [u, v - b * 0.25 * u];
    case 'squeeze':
      return [0.5 + s * 0.5 * (1 - b * 0.4 * (1 - t * t)), v];
    case 'inflate': {
      const k = 1 + b * 0.4 * (1 - s * s) * (1 - t * t);
      return [0.5 + s * 0.5 * k, 0.5 + t * 0.5 * k];
    }
    case 'perspective':
      // The top narrows (positive) or widens (negative), like a road going away.
      return [0.5 + s * 0.5 * (1 - b * 0.6 * (1 - v)), v];
  }
}

/**
 * Warp (Envelope), like Illustrator's Effect → Warp: the picked shapes bent as one, by `bend` −100…100 %. The
 * curves are traced finely, moved, then fitted again, so they stay smooth.
 */
export async function warpShapes(source: string, ids: number[], style: WarpStyle, bend: number): Promise<EditResult> {
  const doc = parseSvg(source);
  const nodes = shapesIn(doc, ids);
  const box = selectionBounds(doc, ids);
  if (!nodes.length || !box || !bend) return { source, select: ids };
  const paper = await loadPaper();
  const [bx0, by0, bx1, by1] = box;
  const size = Math.max(1e-6, bx1 - bx0, by1 - by0);
  // A flat selection (a straight line) has no height to bend: warp it inside a box half as tall as it is long,
  // so a Wave on a line makes a wavy line (Illustrator does the same).
  const flat = size * 0.5;
  const [x0, x1] = bx1 - bx0 < flat * 0.2 ? [(bx0 + bx1) / 2 - flat / 2, (bx0 + bx1) / 2 + flat / 2] : [bx0, bx1];
  const [y0, y1] = by1 - by0 < flat * 0.2 ? [(by0 + by1) / 2 - flat / 2, (by0 + by1) / 2 + flat / 2] : [by0, by1];
  const [w, h] = [x1 - x0, y1 - y0];
  const b = Math.max(-1, Math.min(1, bend / 100));
  const edits: TextEdit[] = [];
  for (const n of nodes) {
    const item = new paper.CompoundPath({ pathData: shapeToPathData(n) ?? '', insert: false });
    for (const path of item.children as paper.Path[]) {
      densify(path, size / 200);
      path.segments = path.segments.map((seg) => {
        const [u, v] = [(seg.point.x - x0) / w, (seg.point.y - y0) / h];
        const [nu, nv] = warpPoint(style, u, v, b);
        return new paper.Segment(new paper.Point(x0 + nu * w, y0 + nv * h));
      });
      path.simplify(size / 1500);
    }
    edits.push({ start: n.start, end: n.end, text: pathMarkup(n, tidyD(item.pathData)) });
  }
  const next = applyEdits(source, edits);
  return { source: next, select: ids.filter((id) => parseSvg(next).nodes[id]) };
}

/** Select Same: every shape with the same fill (or stroke colour, or both) as the picked one, like Illustrator. */
export function selectSame(source: string, ids: number[], by: 'fill' | 'stroke' | 'look'): number[] {
  const doc = parseSvg(source);
  const first = shapesIn(doc, ids)[0];
  if (!first) return ids;
  const key = (n: SvgNode) => {
    const fill = attr(n, 'fill') ?? '';
    const stroke = `${attr(n, 'stroke') ?? ''} ${attr(n, 'stroke-width') ?? ''}`;
    return by === 'fill' ? fill.toLowerCase() : by === 'stroke' ? stroke.toLowerCase() : `${fill} ${stroke}`.toLowerCase();
  };
  const want = key(first);
  return doc.shapes.filter((n) => SHAPE_TAGS.has(n.tag) && key(n) === want).map((n) => n.id);
}

/**
 * Live effects (logos): a group marked `data-mvs-live` keeps a made copy of its shapes, redrawn after every change,
 * like Illustrator's live Reflect / Transform effects:
 * - `mirror-h` / `mirror-v`: a flipped copy across the logo's middle (one side drawn, both shown).
 * - `radial:N`: N copies turned evenly round the logo's middle.
 * - `shadow:dx,dy,#hex`: a flat offset copy behind, in one colour (a long sticker shadow).
 * - `extrude:depth,#hex`: a stack of copies behind, stepping down-right, for a retro 3D look.
 * The made copy is a `<g data-mvs-made>` inside the group: plain shapes, so it exports like any other.
 */
export const LIVE_ATTR = 'data-mvs-live';
export const MADE_ATTR = 'data-mvs-made';

/** An effect with `off` stays in the list but isn't drawn (Figma's eye on an effect row). */
export type LiveEffect = LiveKind & { off?: boolean };
type LiveKind =
  | { kind: 'mirror'; axis: 'h' | 'v' }
  | { kind: 'radial'; count: number }
  | { kind: 'shadow'; dx: number; dy: number; color: string }
  | { kind: 'extrude'; depth: number; color: string }
  | { kind: 'outline'; width: number; color: string }
  | { kind: 'clip' }
  | { kind: 'mask' }
  /** Figma's alpha mask: the top shape's opacity (a picture's see-through parts) decides what shows. */
  | { kind: 'alpha' }
  | { kind: 'blur'; r: number }
  | { kind: 'glow'; r: number; color: string }
  | { kind: 'soft'; dx: number; dy: number; r: number; color: string; opacity: number; spread?: number }
  /** Figma's inner shadow: the same settings as a drop shadow, drawn inside the shape's edge. */
  | { kind: 'inner'; dx: number; dy: number; r: number; color: string; opacity: number; spread?: number }
  | { kind: 'grain'; amount: number; size?: number; color?: string }
  /** Figma's Texture: the edges roughened (`size` is the grain of the roughness, `radius` how far edges move). */
  | { kind: 'texture'; size: number; radius: number; clip: boolean };

const FILTER_KINDS = new Set(['blur', 'glow', 'soft', 'inner', 'grain', 'texture']);
/** The group's own short id for its clip, mask and filter (so `url(#…)` stays the same while it's edited). */
export const FX_ATTR = 'data-mvs-fx';
const num = (v: string | undefined, d: number, lo: number, hi: number) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== '' ? Math.max(lo, Math.min(hi, n)) : d;
};

export function parseLive(value: string | undefined): LiveEffect[] {
  if (!value) return [];
  return value
    .split(';')
    .map((raw): LiveEffect | null => {
      // A leading ~ marks an effect switched off.
      const off = raw.startsWith('~');
      const e = parsePart(off ? raw.slice(1) : raw);
      return e && off ? { ...e, off: true } : e;
    })
    .filter((e): e is LiveEffect => !!e);
}

function parsePart(part: string): LiveEffect | null {
  {
    {
      const [kind, rest = ''] = part.split(':');
      const args = rest.split(',');
      if (kind === 'mirror-h' || kind === 'mirror-v') return { kind: 'mirror', axis: kind === 'mirror-h' ? 'h' : 'v' };
      if (kind === 'radial') return { kind: 'radial', count: Math.max(2, Math.min(72, Math.round(Number(args[0]) || 6))) };
      if (kind === 'shadow') return { kind: 'shadow', dx: Number(args[0]) || 0, dy: Number(args[1]) || 0, color: safeHex(args[2]) };
      if (kind === 'outline') return { kind: 'outline', width: Math.max(0.1, Math.min(400, Number(args[0]) || 4)), color: safeHex(args[1]) };
      if (kind === 'clip' || kind === 'mask' || kind === 'alpha') return { kind };
      if (kind === 'blur') return { kind, r: num(args[0], 4, 0, 200) };
      if (kind === 'glow') return { kind, r: num(args[0], 8, 0, 200), color: safeHex(args[1]) };
      if (kind === 'soft' || kind === 'inner')
        return {
          kind,
          dx: num(args[0], 4, -400, 400),
          dy: num(args[1], 8, -400, 400),
          r: num(args[2], 8, 0, 200),
          color: safeHex(args[3]),
          opacity: num(args[4], 0.35, 0, 1),
          spread: num(args[5], 0, -200, 200),
        };
      if (kind === 'grain') {
        // Figma's Noise: density, noise size and colour (black when none is set).
        const size = num(args[1], 1, 0.1, 100);
        const color = args[2] && /^#[0-9a-f]{6}$/i.test(args[2]) ? args[2] : undefined;
        return { kind, amount: num(args[0], 0.35, 0, 1), ...(size !== 1 ? { size } : {}), ...(color ? { color } : {}) };
      }
      if (kind === 'texture') return { kind, size: num(args[0], 4, 0.1, 400), radius: num(args[1], 2, 0, 400), clip: args[2] !== '0' };
      if (kind === 'extrude') return { kind: 'extrude', depth: Math.max(1, Math.min(200, Number(args[0]) || 8)), color: safeHex(args[1]) };
      return null;
    }
  }
}

const safeHex = (v: string | undefined) => (v && /^#[0-9a-f]{3,8}$/i.test(v) ? v : '#1d1442');

export function liveValue(effects: LiveEffect[]): string {
  return effects.map((e) => (e.off ? '~' : '') + partValue(e)).join(';');
}

function partValue(e: LiveEffect): string {
  {
    {
      switch (e.kind) {
        case 'mirror':
          return `mirror-${e.axis}`;
        case 'radial':
          return `radial:${e.count}`;
        case 'shadow':
          return `shadow:${fmt(e.dx)},${fmt(e.dy)},${e.color}`;
        case 'outline':
          return `outline:${fmt(e.width)},${e.color}`;
        case 'extrude':
          return `extrude:${fmt(e.depth)},${e.color}`;
        case 'clip':
        case 'mask':
        case 'alpha':
          return e.kind;
        case 'blur':
          return `blur:${fmt(e.r)}`;
        case 'glow':
          return `glow:${fmt(e.r)},${e.color}`;
        case 'soft':
        case 'inner':
          return `${e.kind}:${fmt(e.dx)},${fmt(e.dy)},${fmt(e.r)},${e.color},${fmt(e.opacity, 2)}${e.spread ? ',' + fmt(e.spread) : ''}`;
        case 'grain':
          return `grain:${fmt(e.amount, 2)}${e.size || e.color ? `,${fmt(e.size ?? 1, 2)}` : ''}${e.color ? `,${e.color}` : ''}`;
        case 'texture':
          return `texture:${fmt(e.size, 2)},${fmt(e.radius, 2)},${e.clip ? 1 : 0}`;
      }
    }
  }
}

/** The live group the picked shapes all sit in (a pick is a group's shapes), if any. */
export function liveGroupOf(doc: SvgDoc, ids: number[]): SvgNode | null {
  // One shape with effects of its own (a drop shadow, a blur…, like Figma's layer effects): that shape.
  if (ids.length === 1) {
    const n = doc.nodes[ids[0]];
    if (n && SHAPE_TAGS.has(n.tag) && attr(n, LIVE_ATTR) !== undefined) return n;
  }
  const owner = (id: number) => {
    let found: SvgNode | null = null;
    for (let cur: number | null = id; cur !== null; cur = doc.nodes[cur]?.parent ?? null) {
      const n = doc.nodes[cur];
      if (n?.tag === 'g' && attr(n, LIVE_ATTR) !== undefined) found = n;
    }
    return found;
  };
  const groups = ids.map(owner);
  return groups.length && groups.every((g) => g && g === groups[0]) ? groups[0] : null;
}

/** Wraps the picked shapes in a live group with `effect` (or adds the effect to the live group picked). */
export function addLive(source: string, ids: number[], effect: LiveEffect): EditResult {
  const doc = parseSvg(source);
  const one = liveGroupOf(doc, ids);
  if (one) {
    const list = parseLive(attr(one, LIVE_ATTR)).filter(
      // Outlines and drop shadows stack (like Illustrator's strokes, Figma's shadows); any other effect replaces the one of its kind.
      (e) =>
        effect.kind === 'outline' ||
        effect.kind === 'soft' ||
        effect.kind === 'inner' ||
        e.kind !== effect.kind ||
        (e.kind === 'mirror' && effect.kind === 'mirror' && e.axis !== effect.axis),
    );
    const next = refreshLive(applyEdits(source, [setAttrEdit(one, LIVE_ATTR, liveValue([...list, effect]))]));
    const g = parseSvg(next).nodes[one.id];
    return { source: next, select: g ? shapesWithin(parseSvg(next), g) : ids };
  }
  // A pick inside a group (its shapes) wraps the whole top group.
  const top = (id: number) => {
    let n = doc.nodes[id];
    while (n && n.parent !== null && doc.nodes[n.parent].parent !== null) n = doc.nodes[n.parent];
    return n;
  };
  const nodes = [...new Set(ids.map((id) => top(id)?.id).filter((id): id is number => id !== undefined))]
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => !!n && n.parent !== null)
    .sort((a, b) => a.start - b.start);
  if (!nodes.length) return { source, select: ids };
  // Like Figma, an effect belongs to the layer: one shape takes a filter effect (drop shadow, blur, glow, grain)
  // itself, and one plain group takes any effect itself. No new group, and the selection stays as it was.
  const lone = ids.length === 1 ? doc.nodes[ids[0]] : undefined;
  const plainGroup = (n: SvgNode) =>
    n.tag === 'g' && ['data-mvs-bool', 'data-mvs-symbol', 'data-mvs-instance', MADE_ATTR].every((k) => attr(n, k) === undefined);
  const owner =
    lone && SHAPE_TAGS.has(lone.tag) && FILTER_KINDS.has(effect.kind) && !insideMade(doc, lone)
      ? lone
      : nodes.length === 1 && plainGroup(nodes[0])
        ? nodes[0]
        : null;
  if (owner) {
    const next = refreshLive(applyEdits(source, [setAttrEdit(owner, LIVE_ATTR, liveValue([effect]))]));
    return { source: next, select: ids };
  }
  const first = nodes[0];
  const indent = source.slice(source.lastIndexOf('\n', first.start - 1) + 1, first.start).match(/^\s*/)?.[0] ?? '  ';
  const inner = nodes.map((n) => indent + '  ' + source.slice(n.start, n.end)).join('\n');
  const name = {
    mirror: 'Mirror',
    radial: 'Repeat',
    shadow: 'Shadow',
    extrude: '3D',
    outline: 'Outline',
    clip: 'Clipping mask',
    mask: 'Opacity mask',
    alpha: 'Alpha mask',
    blur: 'Blur',
    glow: 'Glow',
    soft: 'Drop shadow',
    inner: 'Inner shadow',
    grain: 'Noise',
    texture: 'Texture',
  }[effect.kind];
  const fx = Math.random().toString(36).slice(2, 8);
  const group = `<g ${LIVE_ATTR}="${liveValue([effect])}" ${FX_ATTR}="${fx}" data-name="${name}">\n${inner}\n${indent}</g>`;
  const edits: TextEdit[] = nodes.map((n, k) => ({ start: n.start, end: n.end, text: k === 0 ? group : '' }));
  const next = refreshLive(applyEdits(source, edits).replace(/\n\s*\n/g, '\n'));
  const after = parseSvg(next);
  // Found by its own id (removing blank lines can move it before where the first layer was).
  const g = after.nodes.find((n) => n.tag === 'g' && attr(n, FX_ATTR) === fx);
  return { source: next, select: g ? shapesWithin(after, g) : [] };
}

/**
 * Figma's Use as mask (⌃⌘M): the bottom picked layer masks the others (by its alpha, Figma's default), all in one
 * group. Here the mask is a group's top layer, so that layer moves up first; it isn't drawn, so nothing looks moved.
 * On a group that's masked already, the mask is released instead.
 */
export function maskByBottom(source: string, ids: number[]): EditResult & { released?: boolean } {
  const doc = parseSvg(source);
  const g = liveGroupOf(doc, ids);
  const at = g ? parseLive(attr(g, LIVE_ATTR)).findIndex((e) => e.kind === 'clip' || e.kind === 'mask' || e.kind === 'alpha') : -1;
  if (g && at >= 0) {
    // Released, like Figma's: the mask layer (the group's top one) shows again as an ordinary layer.
    const kids = g.children.map((c) => doc.nodes[c]).filter((c) => attr(c, MADE_ATTR) === undefined);
    const maskShape = kids.length > 1 ? kids[kids.length - 1] : null;
    if (!maskShape) return { ...removeLive(source, ids, at), released: true };
    // …back at the bottom, where it was picked from.
    const markup = source.slice(maskShape.start, maskShape.end).replace(/ visibility="hidden"/, '');
    const moved = applyEdits(source, [
      { start: kids[0].start, end: kids[0].start, text: markup },
      { start: maskShape.start, end: maskShape.end, text: '' },
    ]);
    return { ...removeLive(moved, shapesWithin(parseSvg(moved), parseSvg(moved).nodes[g.id]), at), released: true };
  }
  const top = (id: number) => {
    let n = doc.nodes[id];
    while (n && n.parent !== null && doc.nodes[n.parent].parent !== null) n = doc.nodes[n.parent];
    return n;
  };
  const tops = [...new Set(ids.map((id) => top(id)?.id).filter((id): id is number => id !== undefined))]
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => !!n && n.parent !== null)
    .sort((a, b) => a.start - b.start);
  if (tops.length < 2) return { source, select: ids };
  // Mark the layers, move the bottom one above the rest, then find them again (ids follow document order).
  const PICK = 'data-mvs-pick';
  let next = setAttrsOn(
    source,
    tops.map((n) => n.id),
    { [PICK]: '1' },
  );
  {
    const d = parseSvg(next);
    const marked = d.nodes.filter((n) => attr(n, PICK) === '1').sort((a, b) => a.start - b.start);
    const [bottom, last] = [marked[0], marked[marked.length - 1]];
    const markup = next.slice(bottom.start, bottom.end);
    next = applyEdits(next, [
      { start: bottom.start, end: bottom.end, text: '' },
      { start: last.end, end: last.end, text: markup },
    ]);
  }
  const d = parseSvg(next);
  const marked = d.nodes.filter((n) => attr(n, PICK) === '1').map((n) => n.id);
  next = setAttrsOn(next, marked, { [PICK]: null });
  const after = parseSvg(next);
  const shapes = marked.flatMap((id) => (SHAPE_TAGS.has(after.nodes[id].tag) ? [id] : shapesWithin(after, after.nodes[id])));
  return addLive(next, shapes, { kind: 'alpha' });
}

/** Takes one live effect off the group the picked shapes are in (the last one gone, the group's made parts go too). */
export function removeLive(source: string, ids: number[], index: number): EditResult {
  const doc = parseSvg(source);
  const g = liveGroupOf(doc, ids);
  if (!g) return { source, select: ids };
  const list = parseLive(attr(g, LIVE_ATTR));
  if (index < 0 || index >= list.length) return { source, select: ids };
  list.splice(index, 1);
  let next = refreshLive(applyEdits(source, [setAttrEdit(g, LIVE_ATTR, liveValue(list))]));
  if (!list.length) {
    // Nothing left: the group stops being live (a plain group named as before).
    const after = parseSvg(next).nodes[g.id];
    const a = after?.attrs.find((x) => x.name === LIVE_ATTR);
    if (a) next = applyEdits(next, [{ start: a.start - 1, end: a.end, text: '' }]);
  }
  const after = parseSvg(next);
  const ng = after.nodes[g.id];
  return { source: next, select: ng ? shapesWithin(after, ng) : ids };
}

/** Changes one applied live effect (its settings, or its type), keeping its place in the list. */
export function setLiveAt(source: string, ids: number[], index: number, effect: LiveEffect): EditResult {
  const doc = parseSvg(source);
  const g = liveGroupOf(doc, ids);
  if (!g) return { source, select: ids };
  const list = parseLive(attr(g, LIVE_ATTR));
  if (index < 0 || index >= list.length) return { source, select: ids };
  list[index] = effect;
  const next = refreshLive(applyEdits(source, [setAttrEdit(g, LIVE_ATTR, liveValue(list))]));
  const after = parseSvg(next);
  const ng = after.nodes[g.id];
  return { source: next, select: ng ? shapesWithin(after, ng) : ids };
}

/** Takes the live effects off: the made copies become plain shapes (Expand Appearance). */
export function expandLive(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  const g = liveGroupOf(doc, ids);
  for (const n of g ? [g] : []) {
    const a = n.attrs.find((x) => x.name === LIVE_ATTR)!;
    edits.push({ start: a.start, end: a.end, text: '' });
    for (const c of n.children) {
      const m = doc.nodes[c].attrs.find((x) => x.name === MADE_ATTR);
      if (m) edits.push({ start: m.start, end: m.end, text: '' });
    }
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** Redraws every live group's made copies from its own shapes. Quick, and does nothing when there are none. */
export function refreshLive(source: string): string {
  if (!source.includes(LIVE_ATTR) && !source.includes(SHAPE_FX)) return source;
  return refreshShapeFx(refreshGroups(source));
}

/** Marks the made <defs> that holds the filters of shapes with effects of their own. */
const SHAPE_FX = 'shape-fx';

/**
 * Shapes with effects of their own (drop shadow, blur, glow, grain, like Figma's layer effects): each points at its
 * filter, and all their filters sit in one made <defs> at the end of the file, rebuilt here.
 */
function refreshShapeFx(source: string): string {
  const doc = parseSvg(source);
  if (!doc.root) return source;
  const edits: TextEdit[] = [];
  const filters: string[] = [];
  const seen = new Set<string>();
  for (const n of doc.shapes) {
    if (attr(n, LIVE_ATTR) === undefined || insideMade(doc, n)) continue;
    const chain = filterChain(parseLive(attr(n, LIVE_ATTR)).filter((e) => !e.off && FILTER_KINDS.has(e.kind)));
    // Its own filter id (a pasted copy gets a new one, so the two can be changed apart).
    let fx = attr(n, FX_ATTR);
    if (!fx || seen.has(fx)) {
      fx = `s${n.id}${Math.random().toString(36).slice(2, 6)}`;
      edits.push(setAttrEdit(n, FX_ATTR, fx));
    }
    seen.add(fx);
    const url = `url(#fx-${fx})`;
    if (chain) {
      filters.push(`<filter id="fx-${fx}" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">${chain}</filter>`);
      if (attr(n, 'filter') !== url) edits.push(setAttrEdit(n, 'filter', url));
    } else {
      const f = removeAttrEdit(source, n, 'filter');
      if (f) edits.push(f);
    }
  }
  const block = filters.length ? `<defs ${MADE_ATTR}="${SHAPE_FX}">${filters.join('')}</defs>` : '';
  const old = doc.root.children.map((c) => doc.nodes[c]).find((c) => c.tag === 'defs' && attr(c, MADE_ATTR) === SHAPE_FX);
  if (old) {
    if (source.slice(old.start, old.end) !== block) edits.push({ start: old.start, end: old.end, text: block });
  } else if (block) edits.push({ start: doc.root.closeStart, end: doc.root.closeStart, text: block });
  return edits.length ? applyEdits(source, edits) : source;
}

function refreshGroups(source: string): string {
  if (!source.includes(LIVE_ATTR)) return source;
  const doc = parseSvg(source);
  const groups = doc.nodes.filter((n) => n.tag === 'g' && attr(n, LIVE_ATTR) !== undefined);
  if (!groups.length) return source;
  const [vx, vy, vw, vh] = viewBoxOfDoc(doc);
  const [cx, cy] = [vx + vw / 2, vy + vh / 2];
  const edits: TextEdit[] = [];
  for (const g of groups) {
    // Groups inside another live group's made copy are copies too; skip them.
    if (insideMade(doc, g)) continue;
    const all = g.children.map((c) => doc.nodes[c]).filter((c) => attr(c, MADE_ATTR) === undefined);
    // Effects switched off (eye closed) aren't drawn.
    const effects = parseLive(attr(g, LIVE_ATTR)).filter((e) => !e.off);
    // A clipping or opacity mask is the top shape, like Illustrator's; the copies are made from the rest.
    const masking = effects.find((e) => e.kind === 'clip' || e.kind === 'mask' || e.kind === 'alpha');
    const maskShape = masking && all.length > 1 ? all[all.length - 1] : null;
    const own = maskShape ? all.slice(0, -1) : all;
    // Copies get a fixed name, so layer naming never renumbers the shapes they were made from.
    const ownMarkup = own
      .map((c) => source.slice(c.start, c.end))
      .join('')
      .replace(/ data-name="[^"]*"/g, '')
      .replace(/<(path|line|polyline|polygon|circle|ellipse|rect|g)(?=[\s/>])/g, '<$1 data-name="copy"');
    const front: string[] = [];
    const casts: string[] = [];
    // Mirrors and repeats first, then outlines round all of that, then shadows and 3D cast by the whole made logo.
    for (const e of effects) {
      if (e.kind === 'mirror') {
        const m = e.axis === 'h' ? `matrix(-1 0 0 1 ${fmt(2 * cx)} 0)` : `matrix(1 0 0 -1 0 ${fmt(2 * cy)})`;
        front.push(`<g data-name="copy" transform="${m}">${ownMarkup}</g>`);
      } else if (e.kind === 'radial') {
        for (let k = 1; k < e.count; k++)
          front.push(`<g data-name="copy" transform="rotate(${fmt((360 * k) / e.count)} ${fmt(cx)} ${fmt(cy)})">${ownMarkup}</g>`);
      }
    }
    const whole = ownMarkup + front.join('');
    const outlines = effects
      .filter((e): e is Extract<LiveEffect, { kind: 'outline' }> => e.kind === 'outline')
      .sort((a, b) => b.width - a.width)
      .map((e) => `<g data-name="copy">${outlineCopy(whole, e.color, e.width)}</g>`);
    const outlined = outlines.join('') + whole;
    for (const e of effects) {
      if (e.kind === 'shadow') casts.push(`<g data-name="copy" transform="translate(${fmt(e.dx)} ${fmt(e.dy)})">${recolour(outlined, e.color)}</g>`);
      else if (e.kind === 'extrude') {
        // Fine steps, each copy stroked as wide as a step, so the sides come out solid and smooth (no stairs) at any zoom.
        const steps = Math.max(1, Math.min(48, Math.ceil(e.depth / (vw / 400))));
        const step = e.depth / steps;
        const solid = solidCopy(outlined, e.color);
        const wide = fmt(step * 1.5, 3);
        for (let k = steps; k >= 1; k--)
          casts.push(
            `<g data-name="copy" transform="translate(${fmt(k * step * 0.7071, 3)} ${fmt(k * step * 0.7071, 3)})" stroke="${e.color}" stroke-width="${wide}" stroke-linejoin="round" stroke-linecap="round">${solid}</g>`,
          );
      }
    }
    const behind = [...casts, ...outlines];
    // Nothing of its own left (all deleted): the effect group goes too.
    if (!all.length) {
      edits.push(removeNodeEdit(source, g));
      continue;
    }
    // Old made copies go; new ones go in: shadows and 3D behind the shapes, mirrors and repeats on top.
    for (const c of g.children.map((id) => doc.nodes[id]).filter((c) => attr(c, MADE_ATTR) !== undefined)) edits.push({ start: c.start, end: c.end, text: '' });
    const firstOwn = own[0];
    const lastOwn = own[own.length - 1];
    if (!firstOwn) continue;
    if (behind.length) edits.push({ start: firstOwn.start, end: firstOwn.start, text: `<g ${MADE_ATTR}="back" data-name="Live copy">${behind.join('')}</g>` });
    if (front.length) edits.push({ start: lastOwn.end, end: lastOwn.end, text: `<g ${MADE_ATTR}="front" data-name="Live copy">${front.join('')}</g>` });
    // Clip, mask and filter: made defs at the end of the group, and the group pointing at them.
    const fx = attr(g, FX_ATTR) ?? `g${g.id}`;
    if (attr(g, FX_ATTR) === undefined) edits.push(setAttrEdit(g, FX_ATTR, fx));
    const tail = all[all.length - 1];
    const defs: string[] = [];
    const point = (name: string, id: string | null) => {
      if (id) edits.push(setAttrEdit(g, name, `url(#${id})`));
      else {
        const a = g.attrs.find((x) => x.name === name);
        if (a) edits.push({ start: a.start, end: a.end, text: '' });
      }
    };
    if (maskShape) {
      const copy = source
        .slice(maskShape.start, maskShape.end)
        .replace(/ visibility="[^"]*"/g, '')
        .replace(/ data-name="[^"]*"/g, '');
      if (masking!.kind === 'clip') defs.push(`<clipPath id="clip-${fx}" ${MADE_ATTR}="clip">${copy}</clipPath>`);
      else
        defs.push(
          `<mask id="mask-${fx}" ${MADE_ATTR}="mask"${masking!.kind === 'alpha' ? ' mask-type="alpha"' : ''} maskUnits="userSpaceOnUse" x="${fmt(vx)}" y="${fmt(vy)}" width="${fmt(vw)}" height="${fmt(vh)}">${copy}</mask>`,
        );
      // The mask shape itself isn't drawn, only used.
      if (attr(maskShape, 'visibility') !== 'hidden') edits.push(setAttrEdit(maskShape, 'visibility', 'hidden'));
    }
    point('clip-path', maskShape && masking!.kind === 'clip' ? `clip-${fx}` : null);
    point('mask', maskShape && masking!.kind !== 'clip' ? `mask-${fx}` : null);
    const chain = filterChain(effects.filter((e) => FILTER_KINDS.has(e.kind)));
    if (chain)
      defs.push(`<filter id="fx-${fx}" ${MADE_ATTR}="fx" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">${chain}</filter>`);
    point('filter', chain ? `fx-${fx}` : null);
    if (defs.length) edits.push({ start: tail.end, end: tail.end, text: defs.join('') });
  }
  return edits.length ? applyEdits(source, edits) : source;
}

function insideMade(doc: SvgDoc, n: SvgNode): boolean {
  for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (attr(doc.nodes[p], MADE_ATTR) !== undefined) return true;
  return false;
}

/** Every fill and stroke colour in the markup set to one colour (gradients included), for shadows and 3D sides. */
function recolour(markup: string, color: string): string {
  return markup
    .replace(/ (fill|stroke)="(?!none)[^"]*"/g, ` $1="${color}"`)
    .replace(/ data-mvs-live="[^"]*"/g, '')
    .replace(/<(path|rect|circle|ellipse|polygon|polyline|line)(?![^>]*\bfill=)/g, `<$1 fill="${color}"`);
}

/** The markup in one colour, filled and stroked (lines keep their width; the rest take the group's), for a 3D side. */
function solidCopy(markup: string, color: string): string {
  // Filters inside (a drop shadow, a glow) would paint over the side, so they're left off.
  return recolour(markup, color)
    .replace(/ stroke="none"/g, ` stroke="${color}"`)
    .replace(/<filter[\s\S]*?<\/filter>/g, '')
    .replace(/ filter="[^"]*"/g, '');
}

const hexRgb = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(1, 7), 16);
  return Number.isFinite(v) ? [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255] : [0, 0, 0];
};

/** The filter steps for blur, glow, soft drop shadow, noise and texture, one after another. */
function filterChain(list: LiveEffect[]): string {
  if (!list.length) return '';
  let cur = 'SourceGraphic';
  const parts: string[] = [];
  list.forEach((e, k) => {
    const out = `f${k}`;
    if (e.kind === 'blur') parts.push(`<feGaussianBlur in="${cur}" stdDeviation="${fmt(e.r)}" result="${out}"/>`);
    else if (e.kind === 'glow')
      parts.push(
        `<feGaussianBlur in="SourceAlpha" stdDeviation="${fmt(e.r)}" result="a${k}"/><feFlood flood-color="${e.color}" result="c${k}"/><feComposite in="c${k}" in2="a${k}" operator="in" result="g${k}"/><feMerge result="${out}"><feMergeNode in="g${k}"/><feMergeNode in="g${k}"/><feMergeNode in="${cur}"/></feMerge>`,
      );
    else if (e.kind === 'soft')
      parts.push(
        // Like Figma: spread grows (or shrinks) the shape first, then the blur. (r is the SVG deviation: Figma's Blur is twice it.)
        `${e.spread ? `<feMorphology in="SourceAlpha" operator="${e.spread > 0 ? 'dilate' : 'erode'}" radius="${fmt(Math.abs(e.spread))}" result="p${k}"/>` : ''}<feGaussianBlur in="${e.spread ? `p${k}` : 'SourceAlpha'}" stdDeviation="${fmt(e.r)}" result="a${k}"/><feOffset in="a${k}" dx="${fmt(e.dx)}" dy="${fmt(e.dy)}" result="o${k}"/><feFlood flood-color="${e.color}" flood-opacity="${fmt(e.opacity, 2)}" result="c${k}"/><feComposite in="c${k}" in2="o${k}" operator="in" result="s${k}"/><feMerge result="${out}"><feMergeNode in="s${k}"/><feMergeNode in="${cur}"/></feMerge>`,
      );
    else if (e.kind === 'inner')
      parts.push(
        // Inside the edge: the shape minus its own offset, blurred copy (spread pushes the rim further in), tinted and kept inside.
        `<feOffset in="SourceAlpha" dx="${fmt(e.dx)}" dy="${fmt(e.dy)}" result="o${k}"/>${e.spread ? `<feMorphology in="o${k}" operator="${e.spread > 0 ? 'erode' : 'dilate'}" radius="${fmt(Math.abs(e.spread))}" result="p${k}"/>` : ''}<feGaussianBlur in="${e.spread ? `p${k}` : `o${k}`}" stdDeviation="${fmt(e.r)}" result="b${k}"/><feComposite in="SourceAlpha" in2="b${k}" operator="arithmetic" k2="1" k3="-1" result="i${k}"/><feFlood flood-color="${e.color}" flood-opacity="${fmt(e.opacity, 2)}" result="c${k}"/><feComposite in="c${k}" in2="i${k}" operator="in" result="s${k}"/><feMerge result="${out}"><feMergeNode in="${cur}"/><feMergeNode in="s${k}"/></feMerge>`,
      );
    else if (e.kind === 'grain') {
      // Figma's Noise: speckles of one colour over the layer, kept inside it; a bigger size means coarser grain.
      const [r, g, b] = hexRgb(e.color ?? '#000000');
      parts.push(
        `<feTurbulence type="fractalNoise" baseFrequency="${fmt(0.85 / (e.size ?? 1), 4)}" numOctaves="3" seed="7" result="t${k}"/><feColorMatrix in="t${k}" type="matrix" values="0 0 0 0 ${fmt(r, 3)} 0 0 0 0 ${fmt(g, 3)} 0 0 0 0 ${fmt(b, 3)} ${fmt(e.amount * 1.6, 2)} 0 0 0 ${fmt(-e.amount * 0.5, 2)}" result="n${k}"/><feComposite in="n${k}" in2="SourceAlpha" operator="in" result="m${k}"/><feMerge result="${out}"><feMergeNode in="${cur}"/><feMergeNode in="m${k}"/></feMerge>`,
      );
    } else if (e.kind === 'texture')
      // Figma's Texture: the layer's edges pushed about by noise; Clip to shape keeps it inside the layer's own outline.
      parts.push(
        `<feTurbulence type="fractalNoise" baseFrequency="${fmt(1 / Math.max(0.1, e.size), 4)}" numOctaves="2" seed="3" result="t${k}"/><feDisplacementMap in="${cur}" in2="t${k}" scale="${fmt(e.radius * 2)}" xChannelSelector="R" yChannelSelector="G" result="${e.clip ? `d${k}` : out}"/>${e.clip ? `<feComposite in="d${k}" in2="SourceAlpha" operator="in" result="${out}"/>` : ''}`,
      );
    cur = out;
  });
  return parts.join('');
}

/** The markup as a thick outline in one colour: filled and stroked `width` all round (a sticker's border). */
function outlineCopy(markup: string, color: string, width: number): string {
  return recolour(markup, color)
    .replace(/ stroke="[^"]*"/g, '')
    .replace(/ stroke-(width|linejoin|linecap|dasharray)="[^"]*"/g, '')
    .replace(
      /<(path|rect|circle|ellipse|polygon|polyline|line)(?=[\s/>])/g,
      `<$1 stroke="${color}" stroke-width="${fmt(width * 2)}" stroke-linejoin="round" stroke-linecap="round"`,
    );
}

function viewBoxOfDoc(doc: SvgDoc): [number, number, number, number] {
  const vb = (doc.root && attr(doc.root, 'viewBox'))?.split(/[\s,]+/).map(Number);
  return vb && vb.length === 4 && vb.every(Number.isFinite) ? (vb as [number, number, number, number]) : [0, 0, 24, 24];
}

export type { Point };
