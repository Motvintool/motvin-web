import { textOf } from './text';
import { sideOf } from './strokeSide';
import { densify, loadPaper, tidyD } from './boolean';
import type { EditResult } from './edit';
import { convertToPath, duplicateNodes, pathMarkup, pickedLayers, selectionBounds, setAttrsOn, shapesWithin, ungroupNodes } from './edit';
import { fmt, type Point } from './pathData';
import { shapeToPathData } from './shapes';
import {
  applyEdits,
  attr,
  inherited,
  parseSvg,
  removeAttrEdit,
  removeNodeEdit,
  setAttrEdit,
  SHAPE_TAGS,
  viewBoxOf,
  type SvgDoc,
  type SvgNode,
  type TextEdit,
} from './svgDoc';
import { transformPathData, type Matrix } from './transform';
import {
  BLUR_DIRS,
  type BlurLine,
  filterArea,
  filterBox,
  pieceText,
  progressiveBlur,
  type BlurDir,
  type BlurLook,
  type Bounds,
  type GlassLook,
} from './backdrop';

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
export type SameBy = 'layer' | 'fill' | 'stroke' | 'look' | 'effect' | 'font' | 'text' | 'instance';
export function selectSame(source: string, ids: number[], by: SameBy): number[] {
  const doc = parseSvg(source);
  const first = shapesIn(doc, ids)[0];
  const key = sameKey(doc, by);
  const want = first && key(first);
  if (!first || (!want && by !== 'fill' && by !== 'stroke' && by !== 'look')) return ids;
  return doc.shapes.filter((n) => SHAPE_TAGS.has(n.tag) && key(n) === want).map((n) => n.id);
}

/** Whether every shape of another drawing is the same as the picked one, so all of it can be picked too. */
export function allSame(source: string, ids: number[], by: SameBy, other: string): boolean {
  const doc = parseSvg(source);
  const first = shapesIn(doc, ids)[0];
  const want = first && sameKey(doc, by)(first);
  const there = parseSvg(other);
  const key = sameKey(there, by);
  const shapes = there.shapes.filter((n) => SHAPE_TAGS.has(n.tag));
  return !!want && shapes.length > 0 && shapes.every((n) => key(n) === want);
}

/** A paint as text: one that points at a gradient or picture reads as what it points at, whatever its id. */
function paintKey(doc: SvgDoc, value: string): string {
  if (!value.includes('url(#')) return value;
  const text = (n: SvgNode): string =>
    `<${n.tag}${n.attrs
      .filter((a) => a.name !== 'id')
      .map((a) => ` ${a.name}=${paintKey(doc, a.value)}`)
      .join('')}>${n.children.map((c) => text(doc.nodes[c])).join('')}`;
  const id = /url\(#([\w-]+)\)/.exec(value)?.[1];
  const n = doc.nodes.find((x) => attr(x, 'id') === id);
  return n ? text(n) : value;
}

export function sameKey(doc: SvgDoc, by: SameBy): (n: SvgNode) => string {
  /** The nearest layer it's in (or itself) that carries this note. */
  const noteAbove = (n: SvgNode, name: string) => {
    for (let p: SvgNode | null = n; p; p = p.parent === null ? null : doc.nodes[p.parent]) {
      const v = attr(p, name);
      if (v !== undefined) return v;
    }
    return '';
  };
  return (n: SvgNode) => {
    // Figma's matching layers: the same name, in groups named the same.
    if (by === 'layer') {
      const names: string[] = [];
      for (let p: SvgNode | null = n; p && p.parent !== null; p = doc.nodes[p.parent]) names.push(attr(p, 'data-name') ?? p.tag);
      return names.join(' < ');
    }
    if (by === 'effect') return noteAbove(n, LIVE_ATTR);
    if (by === 'instance') return noteAbove(n, 'data-mvs-instance') || noteAbove(n, 'data-mvs-symbol');
    if (by === 'font' || by === 'text') {
      const t = textOf(n);
      return t ? (by === 'font' ? t.font : JSON.stringify([t.font, t.size, t.leading, t.spacing, t.textCase, t.decoration])) : '';
    }
    const fill = paintKey(doc, attr(n, 'fill') ?? '');
    const stroke = `${paintKey(doc, attr(n, 'stroke') ?? '')} ${attr(n, 'stroke-width') ?? ''} ${sideOf(doc, n) ?? ''}`;
    return by === 'fill' ? fill.toLowerCase() : by === 'stroke' ? stroke.toLowerCase() : `${fill} ${stroke}`.toLowerCase();
  };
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

/** One of Figma's pixels in a drawing, for an effect's first size: a real one, or in a small icon a 24th of it. */
export function effectPx(doc: SvgDoc): number {
  const [, , w] = viewBoxOf(doc);
  return w >= 200 || (doc.root && attr(doc.root, 'overflow') === 'visible') ? 1 : w / 24;
}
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
  /** Figma's Layer blur; with `to`, Progressive: from `r` on one side to `to` on the other. */
  | { kind: 'blur'; r: number; to?: number; dir?: BlurDir; line?: BlurLine }
  /** Figma's Background blur: what's under the layer, blurred, seen through it (see backdrop.ts). */
  | { kind: 'backdrop'; r: number; to?: number; dir?: BlurDir; line?: BlurLine }
  /** Figma's Glass: what's behind bent and lit by the layer (`r` is its frost, a blur). */
  | ({ kind: 'glass'; r: number } & GlassLook)
  | { kind: 'glow'; r: number; color: string }
  /** `under: false`: nothing shows through the layer's own see-through parts (Figma's Show behind transparent areas, off). */
  | { kind: 'soft'; dx: number; dy: number; r: number; color: string; opacity: number; spread?: number; under?: false }
  /** Figma's inner shadow: the same settings as a drop shadow, drawn inside the shape's edge. */
  | { kind: 'inner'; dx: number; dy: number; r: number; color: string; opacity: number; spread?: number }
  /**
   * Figma's Noise: `amount` is the density; `size` the grain (and `sizeY` when it differs across); mono (one colour,
   * the default), duo (speckles between two colours) or multi (every colour); `opacity` fades the whole layer of it.
   */
  | { kind: 'grain'; amount: number; size?: number; sizeY?: number; color?: string; mode?: 'duo' | 'multi'; color2?: string; opacity?: number }
  /** Figma's Texture: the edges roughened (`size` is the grain of the roughness, `radius` how far edges move). */
  | { kind: 'texture'; size: number; radius: number; clip: boolean };

const FILTER_KINDS = new Set(['blur', 'glow', 'soft', 'inner', 'grain', 'texture']);
/** The group's own short id for its clip, mask and filter (so `url(#…)` stays the same while it's edited). */
export const FX_ATTR = 'data-mvs-fx';
/** Marks the layer that is its group's mask (it isn't drawn, only used). */
export const MASKER_ATTR = 'data-mvs-masker';
export const isMasking = (e: LiveEffect) => e.kind === 'clip' || e.kind === 'mask' || e.kind === 'alpha';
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
      if (kind === 'blur' || kind === 'backdrop') {
        const dir = BLUR_DIRS.find((d) => d === args[2]);
        const pts = (args[2] ?? '').split('/').map(Number);
        const line = !dir && pts.length === 4 && pts.every((v) => Number.isFinite(v) && Math.abs(v) <= 20) ? (pts as BlurLine) : null;
        return { kind, r: num(args[0], 4, 0, 200), ...(args[1] ? { to: num(args[1], 4, 0, 200), ...(line ? { line } : { dir: dir ?? 'down' }) } : {}) };
      }
      if (kind === 'glass')
        return {
          kind,
          r: num(args[0], 2, 0, 200),
          angle: num(args[1], 315, -360, 360),
          light: num(args[2], 80, 0, 100),
          refraction: num(args[3], 80, 0, 100),
          depth: num(args[4], 20, 0, 100),
          dispersion: num(args[5], 50, 0, 100),
        };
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
          ...(kind === 'soft' && args[6] === '0' ? { under: false as const } : {}),
        } as LiveEffect;
      if (kind === 'grain') {
        // Figma's Noise: density, noise size and colour (black when none is set); then the Y size, Duo / Multi, the
        // second colour and the opacity, written only when they're set.
        const hex = (v: string | undefined) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
        const size = num(args[1], 1, 0.1, 100);
        const sizeY = args[3] ? num(args[3], size, 0.1, 100) : size;
        const mode = args[4] === 'duo' || args[4] === 'multi' ? args[4] : undefined;
        const opacity = args[6] ? num(args[6], 1, 0, 1) : 1;
        return {
          kind,
          amount: num(args[0], 0.35, 0, 1),
          ...(size !== 1 ? { size } : {}),
          ...(sizeY !== size ? { sizeY } : {}),
          ...(hex(args[2]) ? { color: hex(args[2]) } : {}),
          ...(mode ? { mode } : {}),
          ...(mode === 'duo' && hex(args[5]) ? { color2: hex(args[5]) } : {}),
          ...(opacity < 1 ? { opacity } : {}),
        };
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
        case 'backdrop':
          return `${e.kind}:${fmt(e.r)}${e.to !== undefined ? `,${fmt(e.to)},${e.line ? e.line.map((v) => fmt(v, 3)).join('/') : (e.dir ?? 'down')}` : ''}`;
        case 'glass':
          return `glass:${fmt(e.r)},${fmt(e.angle, 0)},${fmt(e.light, 0)},${fmt(e.refraction, 0)},${fmt(e.depth, 0)},${fmt(e.dispersion, 0)}`;
        case 'glow':
          return `glow:${fmt(e.r)},${e.color}`;
        case 'soft':
        case 'inner':
          return `${e.kind}:${fmt(e.dx)},${fmt(e.dy)},${fmt(e.r)},${e.color},${fmt(e.opacity, 2)}${e.kind === 'soft' && e.under === false ? `,${fmt(e.spread ?? 0)},0` : e.spread ? ',' + fmt(e.spread) : ''}`;
        case 'grain': {
          const more = e.sizeY !== undefined || e.mode || e.opacity !== undefined;
          if (!more) return `grain:${fmt(e.amount, 2)}${e.size || e.color ? `,${fmt(e.size ?? 1, 2)}` : ''}${e.color ? `,${e.color}` : ''}`;
          return `grain:${fmt(e.amount, 2)},${fmt(e.size ?? 1, 2)},${e.color ?? '#000000'},${fmt(e.sizeY ?? e.size ?? 1, 2)},${e.mode ?? 'mono'},${e.mode === 'duo' ? (e.color2 ?? '#ffffff') : ''},${fmt(e.opacity ?? 1, 2)}`;
        }
        case 'texture':
          return `texture:${fmt(e.size, 2)},${fmt(e.radius, 2)},${e.clip ? 1 : 0}`;
      }
    }
  }
}

/** The live group the picked shapes all sit in (a pick is a group's shapes), if any. */
export function liveGroupOf(doc: SvgDoc, ids: number[]): SvgNode | null {
  const picked = new Set(ids);
  // One shape with effects of its own (a drop shadow, a blur…, like Figma's layer effects): that shape.
  if (ids.length === 1) {
    const n = doc.nodes[ids[0]];
    if (n && SHAPE_TAGS.has(n.tag) && attr(n, LIVE_ATTR) !== undefined) return n;
  }
  const owner = (id: number) => {
    let found: SvgNode | null = null;
    for (let cur: number | null = id; cur !== null; cur = doc.nodes[cur]?.parent ?? null) {
      const n = doc.nodes[cur];
      if (n?.tag !== 'g' || attr(n, LIVE_ATTR) === undefined) continue;
      // A mask is the whole group's: a layer picked inside a masked drawing takes effects of its own.
      if (parseLive(attr(n, LIVE_ATTR)).every(isMasking) && !shapesWithin(doc, n).every((i) => picked.has(i))) continue;
      found = n;
    }
    return found;
  };
  const groups = ids.map(owner);
  return groups.length && groups.every((g) => g && g === groups[0]) ? groups[0] : null;
}

/** The layer's own shapes (not the made copies of its effects): what stays picked after an effect is added. */
function ownShapesWithin(doc: SvgDoc, node: SvgNode): number[] {
  const own = shapesWithin(doc, node).filter((id) => !insideMade(doc, doc.nodes[id]));
  return own.length ? own : shapesWithin(doc, node);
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
    const after = parseSvg(next);
    const g = after.nodes[one.id];
    return { source: next, select: g ? ownShapesWithin(after, g) : ids };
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
  // itself, and one plain group picked whole (nested or not) takes any effect itself. No new group, and the
  // selection stays as it was.
  const lone = ids.length === 1 ? doc.nodes[ids[0]] : undefined;
  const plainGroup = (n: SvgNode) =>
    n.tag === 'g' && ['data-mvs-bool', 'data-mvs-symbol', 'data-mvs-instance', MADE_ATTR].every((k) => attr(n, k) === undefined);
  const filterKind = FILTER_KINDS.has(effect.kind) || effect.kind === 'backdrop' || effect.kind === 'glass';
  const layers = pickedLayers(doc, ids);
  const owner =
    lone && SHAPE_TAGS.has(lone.tag) && filterKind && !insideMade(doc, lone) ? lone : layers.length === 1 && plainGroup(layers[0]) ? layers[0] : null;
  if (owner) {
    const next = refreshLive(applyEdits(source, [setAttrEdit(owner, LIVE_ATTR, liveValue([effect]))]));
    // The made copies (a long shadow's, an extrusion's) go in before the layer's own shapes and shift their ids: the
    // pick is the layer's shapes as they are now (the made ones are left out of a selection), so it stays picked.
    const after = parseSvg(next);
    const same = after.nodes.find((n) => n.tag === owner.tag && n.start === owner.start);
    return { source: next, select: same ? ownShapesWithin(after, same) : ids };
  }
  // Several layers: a layer effect goes on each of them, like Figma's (they stay where they are, no group made).
  if (layers.length > 1 && filterKind && layers.every((n) => (SHAPE_TAGS.has(n.tag) && !insideMade(doc, n)) || plainGroup(n))) {
    const edits = layers.map((n) =>
      setAttrEdit(
        n,
        LIVE_ATTR,
        liveValue([...parseLive(attr(n, LIVE_ATTR)).filter((e) => e.kind !== effect.kind || effect.kind === 'soft' || effect.kind === 'inner'), effect]),
      ),
    );
    return { source: refreshLive(applyEdits(source, edits)), select: ids };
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
    clip: 'Mask group',
    mask: 'Mask group',
    alpha: 'Mask group',
    blur: 'Blur',
    backdrop: 'Background blur',
    glass: 'Glass',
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

/** The picked shapes that are a group's mask (or in it). */
export function maskLayersIn(doc: SvgDoc, ids: number[]): number[] {
  if (!doc.source.includes(MASKER_ATTR)) return [];
  return ids.filter((id) => {
    for (let c: number | null = id; c !== null; c = doc.nodes[c]?.parent ?? null)
      if (doc.nodes[c] && attr(doc.nodes[c], MASKER_ATTR) !== undefined) return true;
    return false;
  });
}

/** The pick without mask layers (their paint isn't seen, and a colour for the group would change the mask), unless only they are picked. */
export function withoutMasks(doc: SvgDoc, ids: number[]): number[] {
  const masks = new Set(maskLayersIn(doc, ids));
  return masks.size && masks.size < ids.length ? ids.filter((id) => !masks.has(id)) : ids;
}

/** The mask group a pick stands for: one picked whole (the outermost), or the one whose mask layer is picked. */
export function maskGroupOf(doc: SvgDoc, ids: number[]): SvgNode | null {
  if (!ids.length) return null;
  const picked = new Set(ids);
  const masked = (n: SvgNode) =>
    n.tag === 'g' &&
    (parseLive(attr(n, LIVE_ATTR)).some(isMasking) || (attr(n, LIVE_ATTR) === undefined && /url\(/.test(`${attr(n, 'clip-path')}${attr(n, 'mask')}`)));
  let found: SvgNode | null = null;
  for (let p = doc.nodes[ids[0]]?.parent ?? null; p !== null; p = doc.nodes[p].parent) {
    const g = doc.nodes[p];
    if (!masked(g)) continue;
    const inIt = shapesWithin(doc, g);
    const has = new Set(inIt);
    if (!ids.every((id) => has.has(id))) continue;
    if (inIt.every((id) => picked.has(id))) found = g;
    else if (!found) {
      const m = g.children.map((c) => doc.nodes[c]).find((c) => attr(c, MASKER_ATTR) !== undefined);
      const own = m ? (SHAPE_TAGS.has(m.tag) ? [m.id] : shapesWithin(doc, m)) : [];
      if (own.length === ids.length && own.every((id) => picked.has(id))) found = g;
    }
  }
  return found;
}

/**
 * Figma's Use as mask (⌃⌘M): the bottom picked layer masks the others (by its alpha, Figma's default), all in one
 * group. The mask is kept as the group's top layer; it isn't drawn, so nothing looks moved. On a mask group (or its
 * mask layer), the mask is released instead.
 */
export function maskByBottom(source: string, ids: number[]): EditResult & { released?: boolean } {
  const doc = parseSvg(source);
  const g = maskGroupOf(doc, ids);
  if (g) return { ...releaseMask(source, doc, g), released: true };
  // The picked layers, as they sit side by side in the group that holds them all.
  const chain = (n: SvgNode) => {
    const up: number[] = [];
    for (let c: number | null = n.id; c !== null; c = doc.nodes[c].parent) up.unshift(c);
    return up;
  };
  const layers = pickedLayers(doc, ids);
  const chains = layers.map(chain);
  if (chains.length < 2) return layers[0] ? maskWithin(source, doc, layers[0], ids) : { source, select: ids };
  let depth = 0;
  while (chains.every((c) => c.length > depth + 1 && c[depth] === chains[0][depth])) depth++;
  const tops = [...new Set(chains.map((c) => c[depth]))].map((id) => doc.nodes[id]).sort((a, b) => a.start - b.start);
  if (tops.length < 2) return { source, select: ids };
  const [bottom, ...rest] = tops;
  const fx = Math.random().toString(36).slice(2, 8);
  const at = bottom.nameEnd - bottom.start;
  const markup = source.slice(bottom.start, bottom.end);
  const group = `<g ${LIVE_ATTR}="alpha" ${FX_ATTR}="${fx}" data-name="Mask group">\n${[
    ...rest.map((n) => source.slice(n.start, n.end)),
    attr(bottom, MASKER_ATTR) === undefined ? `${markup.slice(0, at)} ${MASKER_ATTR}="1"${markup.slice(at)}` : markup,
  ].join('\n')}\n</g>`;
  const last = rest[rest.length - 1];
  const next = refreshLive(
    applyEdits(
      source,
      tops.map((n) => ({ start: n.start, end: n.end, text: n === last ? group : '' })),
    ).replace(/\n\s*\n/g, '\n'),
  );
  const after = parseSvg(next);
  const made = after.nodes.find((n) => n.tag === 'g' && attr(n, FX_ATTR) === fx);
  return { source: next, select: made ? shapesWithin(after, made) : [] };
}

/** On a mask group made from one picked layer. */
const SOLO_ATTR = 'data-mvs-mask-solo';
/**
 * Use as mask on what's picked. One layer picked masks every layer above it in its group or artboard, like Figma, and
 * stays picked (so the same again takes the mask off); with nothing above it, a group is masked by its own bottom layer.
 */
export function maskPicked(source: string, ids: number[]): EditResult & { released?: boolean } {
  const doc = parseSvg(source);
  const layers = pickedLayers(doc, ids);
  const has = maskGroupOf(doc, ids);
  if (has && attr(has, SOLO_ATTR) !== undefined) {
    // Made from one layer: its group goes again too, and that layer stays picked at the bottom.
    const plain = maskByBottom(applyEdits(source, [removeAttrEdit(source, has, SOLO_ATTR)!]), ids);
    // (Given effects of its own since, the group stays to hold them.)
    if (parseLive(attr(has, LIVE_ATTR)).length > 1) return plain;
    const free = ungroupNodes(plain.source, plain.select ?? []);
    const bottom = pickedLayers(parseSvg(free.source), free.select ?? [])[0];
    return { ...free, select: bottom ? (SHAPE_TAGS.has(bottom.tag) ? [bottom.id] : shapesWithin(parseSvg(free.source), bottom)) : free.select, released: true };
  }
  if (layers.length !== 1 || has) return maskByBottom(source, ids);
  const [one] = layers;
  const parent = one.parent === null ? null : doc.nodes[one.parent];
  // (Not inside a boolean, a mask or an instance: their layers belong to them.)
  const own = parent && [LIVE_ATTR, 'data-mvs-bool', MADE_ATTR].some((k) => attr(parent, k) !== undefined);
  const above = parent && !own ? parent.children.map((c) => doc.nodes[c]).filter((n) => n.start > one.start && (SHAPE_TAGS.has(n.tag) || n.tag === 'g')) : [];
  if (!above.length) return maskByBottom(source, ids);
  const out = maskByBottom(source, [...ids, ...above.flatMap((n) => (SHAPE_TAGS.has(n.tag) ? [n.id] : shapesWithin(doc, n)))]);
  const after = parseSvg(out.source);
  const g = maskGroupOf(after, out.select ?? []);
  const masker = g?.children.map((c) => after.nodes[c]).find((c) => attr(c, MASKER_ATTR) !== undefined);
  // (An attribute on the group: no layer's id changes.)
  return g && masker
    ? { source: applyEdits(out.source, [setAttrEdit(g, SOLO_ATTR, '1')]), select: SHAPE_TAGS.has(masker.tag) ? [masker.id] : shapesWithin(after, masker) }
    : out;
}

/** One plain group picked whole becomes the mask group itself: its bottom layer masks the others. */
function maskWithin(source: string, doc: SvgDoc, g: SvgNode, ids: number[]): EditResult {
  const plain =
    g.tag === 'g' && [LIVE_ATTR, 'data-mvs-bool', 'data-mvs-symbol', 'data-mvs-instance', MADE_ATTR, 'filter'].every((k) => attr(g, k) === undefined);
  const kids = g.children.map((c) => doc.nodes[c]).filter((c) => SHAPE_TAGS.has(c.tag) || c.tag === 'g');
  if (!plain || kids.length < 2) return { source, select: ids };
  const [bottom, last] = [kids[0], kids[kids.length - 1]];
  const at = bottom.nameEnd - bottom.start;
  const text = source.slice(bottom.start, bottom.end);
  const edits: TextEdit[] = [
    setAttrEdit(g, LIVE_ATTR, 'alpha'),
    setAttrEdit(g, FX_ATTR, Math.random().toString(36).slice(2, 8)),
    { start: bottom.start, end: bottom.end, text: '' },
    { start: last.end, end: last.end, text: `${text.slice(0, at)} ${MASKER_ATTR}="1"${text.slice(at)}` },
  ];
  if (/^Group( \d+)?$/.test(attr(g, 'data-name') ?? 'Group')) edits.push(setAttrEdit(g, 'data-name', 'Mask group'));
  const next = refreshLive(applyEdits(source, edits));
  const after = parseSvg(next);
  return { source: next, select: shapesWithin(after, after.nodes[g.id]) };
}

export type MaskKind = 'alpha' | 'clip' | 'mask';
/** The mask on the pick (see maskGroupOf): its group, kind and whether it's on. An imported clip that couldn't become a layer has no kind. */
export function maskOf(doc: SvgDoc, ids: number[]): { group: number; kind: MaskKind | null; off: boolean } | null {
  const g = maskGroupOf(doc, ids);
  if (!g) return null;
  const e = parseLive(attr(g, LIVE_ATTR)).find(isMasking);
  return { group: g.id, kind: e ? (e.kind as MaskKind) : null, off: !!e?.off };
}

/** Whether a mask group's mask is switched off (its layer's eye in the list). */
export const maskIsOff = (group: SvgNode): boolean => !!parseLive(attr(group, LIVE_ATTR)).find(isMasking)?.off;

/** Changes a mask group's kind of mask, or switches the mask off and on. */
export function setMask(source: string, group: number, next: { kind?: MaskKind; off?: boolean }): string {
  const g = parseSvg(source).nodes[group];
  const list = g ? parseLive(attr(g, LIVE_ATTR)) : [];
  if (!list.some(isMasking)) return source;
  const changed = list.map((e) => (isMasking(e) ? ({ kind: next.kind ?? e.kind, ...((next.off ?? e.off) ? { off: true } : {}) } as LiveEffect) : e));
  return refreshLive(applyEdits(source, [setAttrEdit(g, LIVE_ATTR, liveValue(changed))]));
}

/** The mask off a group: its layer shows again as an ordinary one, at the bottom, where Use as mask takes it from. */
function releaseMask(source: string, doc: SvgDoc, g: SvgNode): EditResult {
  const own = g.children.map((c) => doc.nodes[c]).filter((c) => attr(c, MADE_ATTR) === undefined);
  const live = attr(g, LIVE_ATTR);
  const edits: TextEdit[] = [];
  const drop = (n: SvgNode, name: string) => {
    const e = removeAttrEdit(source, n, name);
    if (e) edits.push(e);
  };
  if (live === undefined) {
    // A clip kept as it came (see masksAsLayers): it's only taken off.
    drop(g, 'clip-path');
    drop(g, 'mask');
  } else {
    const list = parseLive(live).filter((e) => !isMasking(e));
    edits.push(setAttrEdit(g, LIVE_ATTR, liveValue(list)));
    const m = own.find((c) => attr(c, MASKER_ATTR) !== undefined) ?? own[own.length - 1];
    if (m && own.length > 1) {
      const text = source
        .slice(m.start, m.end)
        .replace(/ visibility="hidden"/, '')
        .replace(` ${MASKER_ATTR}="1"`, '');
      edits.push({ start: own[0].start, end: own[0].start, text }, { start: m.start, end: m.end, text: '' });
    }
  }
  if (attr(g, 'data-name') === 'Mask group') drop(g, 'data-name');
  let next = refreshLive(applyEdits(source, edits));
  const n = parseSvg(next).nodes[g.id];
  if (n && attr(n, LIVE_ATTR) === '') {
    const off = [LIVE_ATTR, FX_ATTR].map((k) => removeAttrEdit(next, n, k)).filter((e): e is TextEdit => !!e);
    next = applyEdits(next, off);
  }
  const after = parseSvg(next);
  return { source: next, select: after.nodes[g.id] ? shapesWithin(after, after.nodes[g.id]) : [] };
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

/** Moves an applied effect to another place in its list (dragging a row), like Figma's effect order. */
export function moveLive(source: string, ids: number[], from: number, to: number): EditResult {
  const doc = parseSvg(source);
  const g = liveGroupOf(doc, ids);
  if (!g) return { source, select: ids };
  const list = parseLive(attr(g, LIVE_ATTR));
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return { source, select: ids };
  const [e] = list.splice(from, 1);
  list.splice(to, 0, e);
  const next = refreshLive(applyEdits(source, [setAttrEdit(g, LIVE_ATTR, liveValue(list))]));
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
  if (!source.includes(LIVE_ATTR) && !source.includes(SHAPE_FX) && !source.includes(MASKER_ATTR)) return source;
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
    const chain = filterChain(
      parseLive(attr(n, LIVE_ATTR)).filter((e) => !e.off && FILTER_KINDS.has(e.kind)),
      () => filterBox(doc, n),
    );
    // Its own filter id (a pasted copy gets a new one, so the two can be changed apart).
    let fx = attr(n, FX_ATTR);
    if (!fx || seen.has(fx)) {
      fx = `s${n.id}${Math.random().toString(36).slice(2, 6)}`;
      edits.push(setAttrEdit(n, FX_ATTR, fx));
    }
    seen.add(fx);
    const url = `url(#fx-${fx})`;
    if (chain) {
      filters.push(`<filter id="fx-${fx}" ${filterArea(doc, n, chain)} color-interpolation-filters="sRGB">${chain}</filter>`);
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
  } else if (block) {
    // Right before the file's own close (not the root's `closeStart`: with a group as the last layer that lands
    // inside the group).
    const at = source.lastIndexOf('</svg>');
    edits.push({ start: at < 0 ? doc.root.closeStart : at, end: at < 0 ? doc.root.closeStart : at, text: block });
  }
  return edits.length ? applyEdits(source, edits) : source;
}

function refreshGroups(source: string): string {
  if (!source.includes(LIVE_ATTR) && !source.includes(MASKER_ATTR)) return source;
  const doc = parseSvg(source);
  const groups = doc.nodes.filter((n) => n.tag === 'g' && attr(n, LIVE_ATTR) !== undefined);
  const maskers = new Set<SvgNode>();
  const [vx, vy, vw, vh] = viewBoxOfDoc(doc);
  const [cx, cy] = [vx + vw / 2, vy + vh / 2];
  const edits: TextEdit[] = [];
  const seen = new Set<string>();
  for (const g of groups) {
    // Groups inside another live group's made copy are copies too; skip them.
    if (insideMade(doc, g)) continue;
    const all = g.children.map((c) => doc.nodes[c]).filter((c) => attr(c, MADE_ATTR) === undefined);
    // Effects switched off (eye closed) aren't drawn.
    let list = parseLive(attr(g, LIVE_ATTR));
    const masks = list.filter(isMasking);
    // The mask is the layer marked as it; a new mask takes the top one, like Illustrator's. (Files from before the
    // mark have it on top, hidden.) With the mask layer deleted, or nothing left to mask, the mask is gone.
    const top = all[all.length - 1];
    const marked = all.filter((c) => attr(c, MASKER_ATTR) !== undefined).pop();
    const old = attr(g, FX_ATTR);
    const pointed = old !== undefined && [attr(g, 'clip-path'), attr(g, 'mask')].some((v) => v === `url(#clip-${old})` || v === `url(#mask-${old})`);
    const masker = !masks.length || all.length < 2 ? undefined : (marked ?? (pointed && attr(top, 'visibility') !== 'hidden' ? undefined : top));
    if (masks.length && !masker) {
      list = list.filter((e) => !isMasking(e));
      edits.push(setAttrEdit(g, LIVE_ATTR, liveValue(list)));
      // An ordinary group again: back to its numbered name.
      const named = attr(g, 'data-name') === 'Mask group' ? removeAttrEdit(source, g, 'data-name') : null;
      if (named) edits.push(named);
    }
    if (masker) {
      maskers.add(masker);
      // The mask shape itself isn't drawn, only used.
      if (attr(masker, MASKER_ATTR) === undefined) edits.push(setAttrEdit(masker, MASKER_ATTR, '1'));
      if (attr(masker, 'visibility') !== 'hidden') edits.push(setAttrEdit(masker, 'visibility', 'hidden'));
    }
    const effects = list.filter((e) => !e.off);
    const masking = effects.find(isMasking);
    const maskShape = masking ? (masker ?? null) : null;
    // The copies are made from the rest.
    const own = masker ? all.filter((c) => c !== masker) : all;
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
    // (A copy of a group gets its own, or both would use the first one's mask.)
    let fx = old ?? `g${g.id}`;
    while (seen.has(fx)) fx = `g${g.id}${Math.random().toString(36).slice(2, 6)}`;
    seen.add(fx);
    if (old !== fx) edits.push(setAttrEdit(g, FX_ATTR, fx));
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
      if (masking!.kind === 'clip') defs.push(`<clipPath id="clip-${fx}" ${MADE_ATTR}="clip">${clipCopy(source, doc, maskShape)}</clipPath>`);
      else {
        const copy = maskCopy(source, maskShape);
        const [x, y, w, h] = maskArea(doc, maskShape, copy) ?? [vx, vy, vw, vh];
        defs.push(
          `<mask id="mask-${fx}" ${MADE_ATTR}="mask"${masking!.kind === 'alpha' ? ' mask-type="alpha"' : ''} maskUnits="userSpaceOnUse" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}">${copy}</mask>`,
        );
      }
    }
    point('clip-path', maskShape && masking!.kind === 'clip' ? `clip-${fx}` : null);
    point('mask', maskShape && masking!.kind !== 'clip' ? `mask-${fx}` : null);
    const chain = filterChain(
      effects.filter((e) => FILTER_KINDS.has(e.kind)),
      () => filterBox(doc, g),
    );
    if (chain) defs.push(`<filter id="fx-${fx}" ${MADE_ATTR}="fx" ${filterArea(doc, g, chain)} color-interpolation-filters="sRGB">${chain}</filter>`);
    point('filter', chain ? `fx-${fx}` : null);
    if (defs.length) edits.push({ start: tail.end, end: tail.end, text: defs.join('') });
  }
  // A mask layer taken out of its group, or whose mask is gone, is an ordinary layer again.
  for (const n of doc.nodes) {
    if (attr(n, MASKER_ATTR) === undefined || maskers.has(n) || insideMade(doc, n)) continue;
    for (const k of attr(n, 'visibility') === 'hidden' ? [MASKER_ATTR, 'visibility'] : [MASKER_ATTR]) {
      const e = removeAttrEdit(source, n, k);
      if (e) edits.push(e);
    }
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** A mask layer's own markup, shown again and without its names. */
function maskCopy(source: string, n: SvgNode): string {
  let head = source.slice(n.start, n.nameEnd);
  for (const a of n.attrs) if (!['visibility', MASKER_ATTR, 'data-name'].includes(a.name)) head += ` ${source.slice(a.start, a.end)}`;
  const last = n.attrs[n.attrs.length - 1];
  return head + source.slice(last ? last.end : n.nameEnd, n.end).replace(/ data-name="[^"]*"/g, '');
}

/** A mask layer as a clip's shapes: SVG takes no groups in a clip, so a group's shapes go in one by one. */
function clipCopy(source: string, doc: SvgDoc, n: SvgNode, rule?: string, top = true): string {
  if (!top && attr(n, 'visibility') === 'hidden') return '';
  const own = attr(n, 'clip-rule') ?? rule;
  if (n.tag === 'g') return n.children.map((c) => clipCopy(source, doc, doc.nodes[c], own, false)).join('');
  if (!SHAPE_TAGS.has(n.tag)) return '';
  const copy = maskCopy(source, n);
  return own !== undefined && attr(n, 'clip-rule') === undefined ? copy.replace(/^<[\w-]+/, `$& clip-rule="${own}"`) : copy;
}

/** The area a mask is drawn in: round its shape, with room for its lines and effects. */
function maskArea(doc: SvgDoc, n: SvgNode, copy: string): [number, number, number, number] | null {
  const b = selectionBounds(doc, SHAPE_TAGS.has(n.tag) ? [n.id] : shapesWithin(doc, n));
  if (!b) return null;
  const line = Math.max(parseFloat(inherited(doc, n, 'stroke-width') ?? '1') || 0, ...[...copy.matchAll(/ stroke-width="([\d.]+)"/g)].map((m) => Number(m[1])));
  const room = Math.max(b[2] - b[0], b[3] - b[1]) * 0.25 + line * 2;
  return [b[0] - room, b[1] - room, b[2] - b[0] + room * 2, b[3] - b[1] + room * 2];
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
export function filterChain(list: LiveEffect[], box: () => Bounds | null): string {
  if (!list.length) return '';
  let cur = 'SourceGraphic';
  const parts: string[] = [];
  list.forEach((e, k) => {
    const out = `f${k}`;
    const area = e.kind === 'blur' && e.to !== undefined ? box() : null;
    if (e.kind === 'blur' && area) parts.push(...progressiveBlur(e, area, cur, out).map(pieceText));
    else if (e.kind === 'blur') parts.push(`<feGaussianBlur in="${cur}" stdDeviation="${fmt(e.r)}" result="${out}"/>`);
    else if (e.kind === 'glow')
      parts.push(
        `<feGaussianBlur in="SourceAlpha" stdDeviation="${fmt(e.r)}" result="a${k}"/><feFlood flood-color="${e.color}" result="c${k}"/><feComposite in="c${k}" in2="a${k}" operator="in" result="g${k}"/><feMerge result="${out}"><feMergeNode in="g${k}"/><feMergeNode in="g${k}"/><feMergeNode in="${cur}"/></feMerge>`,
      );
    else if (e.kind === 'soft')
      parts.push(
        // Like Figma: spread grows (or shrinks) the shape first, then the blur. (r is the SVG deviation: Figma's Blur is twice it.)
        `${e.spread ? `<feMorphology in="SourceAlpha" operator="${e.spread > 0 ? 'dilate' : 'erode'}" radius="${fmt(Math.abs(e.spread))}" result="p${k}"/>` : ''}<feGaussianBlur in="${e.spread ? `p${k}` : 'SourceAlpha'}" stdDeviation="${fmt(e.r)}" result="a${k}"/><feOffset in="a${k}" dx="${fmt(e.dx)}" dy="${fmt(e.dy)}" result="o${k}"/><feFlood flood-color="${e.color}" flood-opacity="${fmt(e.opacity, 2)}" result="c${k}"/><feComposite in="c${k}" in2="o${k}" operator="in" result="s${k}"/>${e.under === false ? `<feComposite in="s${k}" in2="SourceAlpha" operator="out" result="u${k}"/>` : ''}<feMerge result="${out}"><feMergeNode in="${e.under === false ? 'u' : 's'}${k}"/><feMergeNode in="${cur}"/></feMerge>`,
      );
    else if (e.kind === 'inner')
      parts.push(
        // Inside the edge: the shape minus its own offset, blurred copy (spread pushes the rim further in), tinted and kept inside.
        `<feOffset in="SourceAlpha" dx="${fmt(e.dx)}" dy="${fmt(e.dy)}" result="o${k}"/>${e.spread ? `<feMorphology in="o${k}" operator="${e.spread > 0 ? 'erode' : 'dilate'}" radius="${fmt(Math.abs(e.spread))}" result="p${k}"/>` : ''}<feGaussianBlur in="${e.spread ? `p${k}` : `o${k}`}" stdDeviation="${fmt(e.r)}" result="b${k}"/><feComposite in="SourceAlpha" in2="b${k}" operator="arithmetic" k2="1" k3="-1" result="i${k}"/><feFlood flood-color="${e.color}" flood-opacity="${fmt(e.opacity, 2)}" result="c${k}"/><feComposite in="c${k}" in2="i${k}" operator="in" result="s${k}"/><feMerge result="${out}"><feMergeNode in="${cur}"/><feMergeNode in="s${k}"/></feMerge>`,
      );
    else if (e.kind === 'grain') {
      // Figma's Noise: speckles over the layer, kept inside it; a bigger size means coarser grain (X and Y apart).
      // Mono tints every speckle one colour; Duo runs them from one colour to a second (the noise picks the mix);
      // Multi keeps the noise's own colours. The alpha row turns the density into how many speckles show.
      const [r, g, b] = hexRgb(e.color ?? '#000000');
      const alpha = `${fmt(e.amount * 1.6, 2)} 0 0 0 ${fmt(-e.amount * 0.5, 2)}`;
      const rgb =
        e.mode === 'multi'
          ? '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0'
          : e.mode === 'duo'
            ? (() => {
                const [r2, g2, b2] = hexRgb(e.color2 ?? '#ffffff');
                return `${fmt(r2 - r, 3)} 0 0 0 ${fmt(r, 3)} 0 ${fmt(g2 - g, 3)} 0 0 ${fmt(g, 3)} 0 0 ${fmt(b2 - b, 3)} 0 ${fmt(b, 3)}`;
              })()
            : `0 0 0 0 ${fmt(r, 3)} 0 0 0 0 ${fmt(g, 3)} 0 0 0 0 ${fmt(b, 3)}`;
      const fade = e.opacity !== undefined && e.opacity < 1;
      parts.push(
        `<feTurbulence type="fractalNoise" baseFrequency="${fmt(0.85 / (e.size ?? 1), 4)} ${fmt(0.85 / (e.sizeY ?? e.size ?? 1), 4)}" numOctaves="3" seed="7" result="t${k}"/><feColorMatrix in="t${k}" type="matrix" values="${rgb} ${alpha}" result="n${k}"/>${fade ? `<feComponentTransfer in="n${k}" result="f${k}"><feFuncA type="linear" slope="${fmt(e.opacity ?? 1, 2)}"/></feComponentTransfer>` : ''}<feComposite in="${fade ? `f${k}` : `n${k}`}" in2="SourceAlpha" operator="in" result="m${k}"/><feMerge result="${out}"><feMergeNode in="${cur}"/><feMergeNode in="m${k}"/></feMerge>`,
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

/** A layer's background blur, when it has one that's on. */
export function backdropLook(n: SvgNode): BlurLook | null {
  const live = attr(n, LIVE_ATTR);
  if (!live) return null;
  if (live.includes('glass:')) {
    const g = parseLive(live).find((x) => x.kind === 'glass' && !x.off);
    if (g?.kind === 'glass') return { r: g.r, glass: { angle: g.angle, light: g.light, refraction: g.refraction, depth: g.depth, dispersion: g.dispersion } };
  }
  if (!live.includes('backdrop:')) return null;
  const e = parseLive(live).find((x) => x.kind === 'backdrop' && !x.off);
  return e?.kind === 'backdrop' && Math.max(e.r, e.to ?? 0) > 0 ? e : null;
}

function viewBoxOfDoc(doc: SvgDoc): [number, number, number, number] {
  const vb = (doc.root && attr(doc.root, 'viewBox'))?.split(/[\s,]+/).map(Number);
  return vb && vb.length === 4 && vb.every(Number.isFinite) ? (vb as [number, number, number, number]) : [0, 0, 24, 24];
}

export type { Point };
