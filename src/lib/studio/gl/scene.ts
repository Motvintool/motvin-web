/**
 * A drawing as a GPU scene: every shape's fill and stroke as triangles in the drawing's units, with its paint (a
 * colour, a gradient or a picture), in paint order. It follows the editor's SVG drawing exactly (the same kept
 * attributes, the same inheritance), and says which top-level layers use something the GPU layer can't draw yet (an
 * effect, a mask, a clip, a see-through group…): those layers are drawn by the SVG, in their place between the
 * card's (see `planLayers`).
 */
import { blendsApart, sideOf } from '../strokeSide';
import { strokeStyleOf } from '../strokeStyle';
import { sideWidthsOf } from '../sideWidths';
import { tintsOf } from '../letterColours';
import { shapeToPathData } from '../shapes';
import { attr, cleanAttrs, SHAPE_TAGS, type SvgDoc, type SvgNode } from '../svgDoc';
import { IDENTITY, multiply, parseTransform, type Matrix } from '../transform';
import { PAINT } from './artLayer';
import { imageFill, paintFill, PaintUnsupported, refOf, invert, type Box, type PaintFill } from './paint';
import { fillTriangles, flatten, strokeTriangles, type StrokeStyle } from './tessellate';
import { FX_ATTR, LIVE_ATTR, parseLive } from '../warp';

export type Rgba = [number, number, number, number];

/** One paint of one shape: its triangles (x, y per point, in the drawing's units) and colour. */
export type ScenePaint = {
  /** The shape. */
  id: number;
  /** The shape and the groups it sits in, innermost first (to slide what's picked). */
  path: number[];
  tris: Float32Array;
  /** Premultiplied. With a gradient or picture paint: its opacity only (all four the same). */
  color: Rgba;
  /** A gradient or picture paint, worked out per pixel by the card. */
  fill?: PaintFill;
  /** How it's drawn (see artLayer's PAINT): plain, once (a see-through stroke), nonzero or evenodd (by the stencil). */
  mode: number;
  /** For a fill by the stencil: the box it's painted through. */
  cover?: Float32Array;
  /** For a stroke: each point's place on the line's middle (a stretch moves those, and keeps the width). */
  anchors?: Float32Array;
  /**
   * The layers it's drawn inside, outermost first: each is drawn on its own, then has its effects (blur, shadows,
   * glow) and opacity put on as one picture, as SVG does with a filter or a see-through group.
   */
  fx?: FxLayer[];
};

/**
 * An effect on the card, in the layer's own units (`r` the blur's SVG deviation, `dx`/`dy` the offset, `spread` how
 * far the shape grows first) and colour (premultiplied, with the effect's opacity).
 */
export type CardEffect =
  | { kind: 'blur'; r: number }
  | { kind: 'glow'; r: number; color: Rgba }
  | { kind: 'soft' | 'inner'; dx: number; dy: number; r: number; spread: number; color: Rgba }
  /** Figma's Noise: `amount`, grain `size`, `color` straight (not premultiplied). */
  | { kind: 'grain'; amount: number; size: number; color: Rgba }
  /** Figma's Texture: edges pushed about by noise of grain `size`, up to `radius`; `clip` keeps it inside. */
  | { kind: 'texture'; size: number; radius: number; clip: boolean };

/**
 * A layer drawn as one picture: a shape or group with effects, or a see-through group (or shape with fill and
 * stroke). `unit` turns its units into the drawing's; `lin` maps its offsets into the drawing's.
 */
export type FxLayer = {
  id: number;
  effects: CardEffect[];
  opacity: number;
  unit: number;
  lin: [number, number, number, number];
  /** Its own units → the drawing's (noise is worked out in its own units). */
  m: [number, number, number, number, number, number];
};

export type Scene = { paints: ScenePaint[]; triangles: number };

/** The attributes a drawing may use for the GPU layer to draw it; anything else is left to the SVG renderer. */
const KNOWN = new Set([
  'd',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'points',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-opacity',
  'fill-opacity',
  'fill-rule',
  'clip-rule',
  'opacity',
  'transform',
  'viewBox',
  'xmlns',
  'visibility',
  // An image layer's picture (embedded data only, see svgDoc) and how it fits its box.
  'href',
  'xlink:href',
  'preserveAspectRatio',
  'overflow',
  'role',
  'aria-label',
  'aria-hidden',
]);
/** Kept on the root only (they place the drawing, they don't paint). */
const ROOT_ONLY = new Set(['width', 'height', 'viewBox', 'xmlns', 'x', 'y', 'overflow']);
const INHERITED = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-opacity',
  'fill-opacity',
  'fill-rule',
  'visibility',
];
/**
 * Paint the card can draw: any colour the browser reads, or a `url(#id)` to a gradient or a picture fill (a missing
 * one paints nothing, as in SVG). Not a CSS variable or `context-` paint.
 */
const drawable = (doc: SvgDoc, v: string) => {
  if (/var\(|context-/i.test(v)) return false;
  if (!/url\(/i.test(v)) return true;
  const ref = refOf(doc, v);
  return !ref || ref.tag === 'linearGradient' || ref.tag === 'radialGradient' || ref.tag === 'pattern';
};

/** Why a drawing isn't drawn on the GPU (for the Performance panel and tests), or null when it is. */
export type Unsupported = { reason: string; id: number };

type Style = Record<string, string>;

export type SceneOptions = {
  /** Curves are cut into lines no further than this from the true curve, in the drawing's units. */
  tol: number;
  /** A CSS colour as straight (not premultiplied) 0–1 RGBA, or null if the browser can't read it. */
  color: (css: string) => Rgba | null;
  /** The colour `currentColor` means here. */
  currentColor: string;
  /** The artboard's own layers to draw (by id); all when left out. */
  only?: (id: number) => boolean;
  /**
   * Like Figma, a heavy drawing zoomed in gets its full detail only where it's looked at: shapes away from `near`
   * (drawing units) are cut to `farTol` instead (off screen, it doesn't show).
   */
  near?: Area;
  farTol?: number;
};

/** Shapes already cut into triangles, by everything that shapes their triangles. Edits redo only what they change. */
const cut = new Map<string, Omit<ScenePaint, 'path' | 'id'>[]>();
/** Shapes' rough boxes in drawing units (by shape, source and place), to tell which are near the view. */
const roughBoxes = new Map<string, Area | null>();
/** A box as its left, top, right and bottom. */
export type Area = [number, number, number, number];
/** Paint modes, as artLayer draws them. */
export { PAINT };

/** What the card can't draw in a node's own attributes, or null. */
function ownUnsupported(doc: SvgDoc, n: SvgNode): Unsupported | null {
  for (const [k, v] of cleanAttrs(n)) {
    if (k.startsWith('data-') || k === 'id' || k === 'class') continue;
    if (k === 'filter' && cardEffects(doc, n)) continue;
    if (!KNOWN.has(k)) return { reason: k, id: n.id };
    if ((k === 'fill' || k === 'stroke') && !drawable(doc, v)) return { reason: `${k} ${v}`, id: n.id };
  }
  return null;
}

/**
 * The first thing the card can't draw in a layer (and everything in it), or null. `shown`: whether it's visible
 * (visibility inherits, and a child may set it back to visible); a hidden shape draws nothing, so it never stops the
 * card (a traced photo is kept as a hidden picture-filled box under its trace).
 */
function layerUnsupported(doc: SvgDoc, n: SvgNode, shown: boolean): Unsupported | null {
  if (n.tag === 'g') {
    const o = ownUnsupported(doc, n);
    if (o) return o;
    for (const c of n.children) {
      const child = doc.nodes[c];
      const vis = cleanAttrs(child).find(([k]) => k === 'visibility')?.[1];
      const r = layerUnsupported(doc, child, vis === undefined ? shown : vis === 'visible');
      if (r) return r;
    }
    return null;
  }
  if (SHAPE_TAGS.has(n.tag)) {
    if (!shown) return null;
    // A stroke inside or outside its shape is cut by the browser (see strokeSide).
    if (sideOf(doc, n)) return { reason: 'stroke position', id: n.id };
    // Letters in other colours are drawn as several pieces (see strokeSide too).
    if (tintsOf(n)) return { reason: 'letter colours', id: n.id };
    // So is a dynamic or brush stroke.
    if (strokeStyleOf(n) || sideWidthsOf(n, 1)) return { reason: 'stroke style', id: n.id };
    // So are paints with a blend mode of their own.
    if (blendsApart(doc, n)) return { reason: 'blend mode', id: n.id };
    const o = ownUnsupported(doc, n);
    if (o) return o;
    if (n.tag === 'image' && !(attr(n, 'href') ?? attr(n, 'xlink:href') ?? '').startsWith('data:image/')) return { reason: 'picture link', id: n.id };
    return null;
  }
  // Anything else (gradients and their stops, defs, nested svg) isn't drawn by the editor's SVG either.
  return null;
}

function countShapes(doc: SvgDoc, n: SvgNode): number {
  let c = 0;
  for (const id of n.children) {
    const k = doc.nodes[id];
    if (k.tag === 'g') c += countShapes(doc, k);
    else if (SHAPE_TAGS.has(k.tag)) c++;
    if (c > 1) return c;
  }
  return c;
}

/** A run of top-level layers: drawn by the card (its paints), or by the SVG (their ids, and why). */
export type Layer = { gpu: Scene } | { svg: number[]; reason: string };

/** Something that mixes with what's under it (a blend mode, a background blur): a layer, one of its fills, or some letters. */
const BLENDS = /style="mix-blend-mode|data-mvs-live="(?:[^"]*;)?(?:backdrop|glass):|data-mvs-(?:fill|stroke)-blend=|color=[^;|"]*!/;

/** Tags of the top-level children that draw nothing themselves (paint servers, clips, effects). */
const NOT_DRAWN = new Set(['defs', 'linearGradient', 'radialGradient', 'pattern', 'clipPath', 'mask', 'filter', 'style', 'title', 'desc', 'metadata']);

/**
 * The top-level layers `ids` (in paint order) as runs for the card and the SVG: each layer the card can draw goes
 * into a card run, each it can't (an effect, a mask…) into an SVG run drawn in its place, so one shadowed group
 * doesn't take the whole drawing off the card. Unsupported when the drawing itself (the root) can't be drawn.
 */
export function planLayers(doc: SvgDoc, opts: SceneOptions, ids: number[]): { layers: Layer[] } | Unsupported {
  const setup = rootSetup(doc, opts);
  if ('reason' in setup) return setup;
  // A blend mode mixes with everything under it, and the card's canvas and the SVG's are apart: drawn as one, by the SVG.
  if (BLENDS.test(doc.source)) return { reason: 'blend mode', id: -1 };
  const { ctx, base, rootM } = setup;
  const layers: Layer[] = [];
  for (const id of ids) {
    const child = doc.nodes[id];
    if (!child || NOT_DRAWN.has(child.tag)) continue;
    if (child.tag !== 'g' && !SHAPE_TAGS.has(child.tag)) continue;
    const vis = cleanAttrs(child).find(([k]) => k === 'visibility')?.[1];
    let why = layerUnsupported(doc, child, vis === undefined ? (base.visibility ?? 'visible') === 'visible' : vis === 'visible');
    let paints: ScenePaint[] = [];
    if (!why) {
      try {
        paints = layerPaints(ctx, child, base, rootM, 1, []);
      } catch (e) {
        if (!(e instanceof NotDrawn)) throw e;
        why = { reason: e.why, id: e.id };
      }
    }
    const last = layers[layers.length - 1];
    if (why) {
      if (last && 'svg' in last) last.svg.push(id);
      else layers.push({ svg: [id], reason: why.reason });
    } else if (last && 'gpu' in last) {
      for (const p of paints) {
        last.gpu.paints.push(p);
        last.gpu.triangles += p.tris.length / 6;
      }
    } else layers.push({ gpu: { paints, triangles: paints.reduce((n, p) => n + p.tris.length / 6, 0) } });
  }
  return { layers };
}

/** What every top-level layer is drawn in: the root's own settings, place and view (Unsupported if it can't be). */
function rootSetup(doc: SvgDoc, opts: SceneOptions): { ctx: Ctx; base: Style; rootM: Matrix } | Unsupported {
  if (!doc.root) return { reason: 'empty', id: -1 };
  const root = doc.root;
  const r = ownUnsupported(doc, root);
  if (r) return r;
  if (cut.size > 200_000) cut.clear();
  const rootStyle: Style = {};
  for (const [k, v] of cleanAttrs(root)) if (!ROOT_ONLY.has(k)) rootStyle[k] = v;
  const rootM = rootStyle.transform ? parseTransform(rootStyle.transform) : IDENTITY;
  const vb = (attr(root, 'viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const view =
    vb.length === 4 && vb.every(Number.isFinite)
      ? { w: vb[2], h: vb[3] }
      : { w: parseFloat(attr(root, 'width') ?? '') || 512, h: parseFloat(attr(root, 'height') ?? '') || 512 };
  const base = Object.fromEntries(INHERITED.filter((k) => rootStyle[k] !== undefined).map((k) => [k, rootStyle[k]]));
  const ctx: Ctx = { doc, opts, view };
  return { ctx, base, rootM };
}

/**
 * The layers `ids` cut into triangles at `opts` a shape at a time, without drawing anything: a heavy drawing's new
 * detail is cut a few milliseconds a frame (while the old shows), so taking it up later finds every shape cut. Each
 * step yields the triangles it cut. Walks the layers as layerPaints does (the same styles, places and fades), so the
 * cuts it keeps are the ones the drawing asks for.
 */
export function* cutLayers(doc: SvgDoc, opts: SceneOptions, ids: number[]): Generator<number> {
  const setup = rootSetup(doc, opts);
  if ('reason' in setup) return;
  const { ctx, base, rootM } = setup;
  for (const id of ids) {
    const child = doc.nodes[id];
    if (!child || NOT_DRAWN.has(child.tag) || (child.tag !== 'g' && !SHAPE_TAGS.has(child.tag))) continue;
    const vis = cleanAttrs(child).find(([k]) => k === 'visibility')?.[1];
    if (layerUnsupported(doc, child, vis === undefined ? (base.visibility ?? 'visible') === 'visible' : vis === 'visible')) continue;
    const walk = cutWalk(ctx, child, base, rootM, 1);
    for (;;) {
      let r: IteratorResult<number>;
      try {
        r = walk.next();
      } catch (e) {
        if (!(e instanceof NotDrawn)) throw e;
        break;
      }
      if (r.done) break;
      yield r.value;
    }
  }
}

function* cutWalk(ctx: Ctx, child: SvgNode, style: Style, m: Matrix, alpha: number): Generator<number> {
  const own = Object.fromEntries(cleanAttrs(child));
  const next: Style = { ...style };
  for (const k of INHERITED) if (own[k] !== undefined) next[k] = own[k];
  const cm = own.transform ? multiply(m, parseTransform(own.transform)) : m;
  const op = own.opacity !== undefined ? Math.max(0, Math.min(1, parseFloat(own.opacity))) : 1;
  const a = alpha * (Number.isFinite(op) ? op : 1);
  const effects = own.filter ? cardEffects(ctx.doc, child, ctx.opts.color) : [];
  if (!effects) return;
  const count = (ps: Omit<ScenePaint, 'path' | 'id'>[]) => ps.reduce((n, p) => n + p.tris.length / 6, 0);
  if (child.tag === 'g') {
    const whole = effects.length > 0 || (a < 1 && countShapes(ctx.doc, child) > 1);
    for (const c of child.children) {
      const k = ctx.doc.nodes[c];
      if (k.tag !== 'g' && !SHAPE_TAGS.has(k.tag)) continue;
      yield* cutWalk(ctx, k, next, cm, whole ? 1 : a);
    }
    return;
  }
  if (effects.length) {
    yield count(shapePaints(ctx, child, next, cm, 1));
    return;
  }
  const ps = shapePaints(ctx, child, next, cm, a);
  if (a < 1 && ps.length > 1) {
    yield count(shapePaints(ctx, child, next, cm, 1));
    return;
  }
  yield count(ps);
}

type Ctx = { doc: SvgDoc; opts: SceneOptions; view: { w: number; h: number } };

/** One layer (a shape, or a group and all in it) as paints, in paint order. */
function layerPaints(ctx: Ctx, child: SvgNode, style: Style, m: Matrix, alpha: number, path: number[]): ScenePaint[] {
  const own = Object.fromEntries(cleanAttrs(child));
  const next: Style = { ...style };
  for (const k of INHERITED) if (own[k] !== undefined) next[k] = own[k];
  const cm = own.transform ? multiply(m, parseTransform(own.transform)) : m;
  const op = own.opacity !== undefined ? Math.max(0, Math.min(1, parseFloat(own.opacity))) : 1;
  const a = alpha * (Number.isFinite(op) ? op : 1);
  const id = child.id;
  const effects = own.filter ? cardEffects(ctx.doc, child, ctx.opts.color) : [];
  if (!effects) {
    // A hidden shape draws nothing, whatever its filter.
    if (child.tag !== 'g' && (next.visibility ?? 'visible') !== 'visible') return [];
    throw new NotDrawn(id, 'filter');
  }
  // Drawn as one picture, then faded and given its effects (its shapes don't show through each other).
  const layer = (paints: ScenePaint[]): ScenePaint[] => {
    const fx: FxLayer = {
      id,
      effects,
      opacity: a,
      unit: Math.sqrt(Math.abs(cm[0] * cm[3] - cm[1] * cm[2])) || 1,
      lin: [cm[0], cm[1], cm[2], cm[3]],
      m: [cm[0], cm[1], cm[2], cm[3], cm[4], cm[5]],
    };
    return paints.map((p) => ({ ...p, fx: [fx, ...(p.fx ?? [])] }));
  };
  if (child.tag === 'g') {
    const whole = effects.length > 0 || (a < 1 && countShapes(ctx.doc, child) > 1);
    const out: ScenePaint[] = [];
    for (const c of child.children) {
      const k = ctx.doc.nodes[c];
      if (k.tag !== 'g' && !SHAPE_TAGS.has(k.tag)) continue;
      for (const p of layerPaints(ctx, k, next, cm, whole ? 1 : a, [id, ...path])) out.push(p);
    }
    return whole && out.length ? layer(out) : out;
  }
  const placed = (ps: Omit<ScenePaint, 'path' | 'id'>[]): ScenePaint[] => ps.map((p) => ({ ...p, id, path: [id, ...path] }));
  if (effects.length) return layer(placed(shapePaints(ctx, child, next, cm, 1)));
  const ps = shapePaints(ctx, child, next, cm, a);
  // A faded shape with both a fill and a stroke fades as one picture: its stroke doesn't show the fill through it.
  if (a < 1 && ps.length > 1) return layer(placed(shapePaints(ctx, child, next, cm, 1)));
  return placed(ps);
}

/** The filter steps the editor makes for its effects (see warp's filterChain): anything else stays on the SVG. */
const FE_OK = new Set([
  'feGaussianBlur',
  'feFlood',
  'feComposite',
  'feMerge',
  'feMergeNode',
  'feOffset',
  'feMorphology',
  'feTurbulence',
  'feColorMatrix',
  'feDisplacementMap',
]);

/**
 * A layer's effects for the card: the editor's own blur, glow, drop shadow and inner shadow (read from its effect
 * list, the filter it made pointing at them). Null when its filter is anything else (noise, texture, a filter from
 * another app): that layer is drawn by the SVG. Colours are read with `color` (none: only checked).
 */
function cardEffects(doc: SvgDoc, n: SvgNode, color?: (css: string) => Rgba | null): CardEffect[] | null {
  const f = attr(n, 'filter');
  if (!f || f === 'none') return [];
  const fx = attr(n, FX_ATTR);
  const live = attr(n, LIVE_ATTR);
  if (!fx || live === undefined || f.replace(/\s/g, '') !== `url(#fx-${fx})`) return null;
  const el = refOf(doc, f);
  if (!el || el.tag !== 'filter') return null;
  for (const c of el.children) if (!FE_OK.has(doc.nodes[c].tag)) return null;
  const out: CardEffect[] = [];
  const rgba = (hex: string, k: number): Rgba => {
    const c = color?.(hex) ?? [0, 0, 0, 1];
    const a = c[3] * k;
    return [c[0] * a, c[1] * a, c[2] * a, a];
  };
  for (const e of parseLive(live)) {
    if (e.off) continue;
    if (e.kind === 'grain') out.push({ kind: 'grain', amount: e.amount, size: e.size ?? 1, color: color?.(e.color ?? '#000000') ?? [0, 0, 0, 1] });
    else if (e.kind === 'texture') out.push({ kind: 'texture', size: e.size, radius: e.radius, clip: e.clip });
    else if (e.kind === 'blur' && e.to !== undefined) return null;
    else if (e.kind === 'blur') out.push({ kind: 'blur', r: e.r });
    else if (e.kind === 'glow') out.push({ kind: 'glow', r: e.r, color: rgba(e.color, 1) });
    else if (e.kind === 'soft' || e.kind === 'inner')
      out.push({ kind: e.kind, dx: e.dx, dy: e.dy, r: e.r, spread: e.spread ?? 0, color: rgba(e.color, e.opacity) });
  }
  return out;
}

/** The whole drawing as a scene, or why it can't be (the first layer the card can't draw). */
export function buildScene(doc: SvgDoc, opts: SceneOptions): Scene | Unsupported {
  const root = doc.root;
  if (!root) return { reason: 'empty', id: -1 };
  const plan = planLayers(doc, opts, opts.only ? root.children.filter(opts.only) : root.children);
  if ('reason' in plan) return plan;
  const paints: ScenePaint[] = [];
  let triangles = 0;
  for (const l of plan.layers) {
    if ('svg' in l) {
      const first = l.svg[0];
      const u = layerUnsupported(doc, doc.nodes[first], true);
      return u ?? { reason: l.reason, id: first };
    }
    paints.push(...l.gpu.paints);
    triangles += l.gpu.triangles;
  }
  return { paints, triangles };
}

/** Where a `url(#id)` paint is written, for the cut cache: an edit to its stops redoes the shapes using it. */
function paintSource(doc: SvgDoc, v: string | undefined): string {
  let ref = v && /url\(/i.test(v) ? refOf(doc, v) : null;
  let out = '';
  for (let hops = 0; ref && hops < 8; hops++) {
    // A picture's data can be megabytes: its length and end stand for it.
    out += doc.source.slice(ref.start, ref.end).replace(/data:image\/[^"']{200,}/g, (d) => `${d.length}:${d.slice(-64)}`);
    const next = refOf(doc, attr(ref, 'href') ?? attr(ref, 'xlink:href'));
    ref = next && next !== ref ? next : null;
  }
  return out;
}

function shapePaints(ctx: Ctx, n: SvgNode, style: Style, m: Matrix, alpha: number): Omit<ScenePaint, 'path' | 'id'>[] {
  const { doc, opts } = ctx;
  if ((style.visibility ?? 'visible') !== 'visible' || n.tag === 'text') return [];
  if (n.tag === 'image') return imagePaints(n, m, alpha);
  const fill = style.fill ?? '#000';
  const stroke = style.stroke ?? 'none';
  const sw = parseFloat(style['stroke-width'] ?? '1');
  // A line has no inside to fill; every other shape fills as if closed, as in SVG.
  const hasFill = fill !== 'none' && n.tag !== 'line';
  const hasStroke = stroke !== 'none' && sw > 0;
  if (!hasFill && !hasStroke) return [];
  const tolHere = opts.near && opts.farTol && opts.farTol > opts.tol && !isNear(n, doc, m, sw, opts.near) ? opts.farTol : opts.tol;
  const key = `${n.id}|${doc.source.slice(n.start, n.end)}|${JSON.stringify(style)}|${m.join(',')}|${alpha}|${tolHere}|${opts.currentColor}|${paintSource(doc, hasFill ? fill : undefined)}|${paintSource(doc, hasStroke ? stroke : undefined)}`;
  const known = cut.get(key);
  if (known) return known;
  const d = n.tag === 'path' ? (cleanAttrs(n).find(([k]) => k === 'd')?.[1] ?? '') : shapeToPathData(n);
  const out: Omit<ScenePaint, 'path' | 'id'>[] = [];
  if (!d) {
    cut.set(key, out);
    return out;
  }
  // Cut in the shape's own units (a stretched stroke stays right), as finely as the drawing's units need.
  const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  const tol = tolHere / scale;
  const contours = flatten(d, tol);
  // The outline's box in the shape's units, for paints sized to it (a gradient's or picture's box units).
  const box = boxOf(contours);
  /** The paint as a colour (premultiplied) and, for a gradient or picture, its fill; null paints nothing. */
  const paint = (css: string, opacity: string | undefined): { color: Rgba; fill?: PaintFill } | null => {
    const o = Math.max(0, Math.min(1, parseFloat(opacity ?? '1')));
    const k0 = (Number.isFinite(o) ? o : 1) * alpha;
    if (/url\(/i.test(css)) {
      const ref = refOf(doc, css);
      if (!ref) return null;
      try {
        const f = paintFill(doc, ref, m, box, ctx.view, opts.color, opts.currentColor);
        return f ? { color: [k0, k0, k0, k0], fill: f } : null;
      } catch (e) {
        if (e instanceof PaintUnsupported) throw new NotDrawn(n.id, e.message || 'paint');
        throw e;
      }
    }
    const c = opts.color(css === 'currentColor' ? opts.currentColor : css);
    // A colour the browser can't read: the SVG falls back in ways the GPU layer doesn't copy.
    if (!c) throw new NotDrawn(n.id, 'unreadable colour');
    const k = k0 * c[3];
    return { color: [c[0] * k, c[1] * k, c[2] * k, k] };
  };
  if (hasFill) {
    const p = paint(fill, style['fill-opacity']);
    if (p && p.color[3] > 0) {
      const rule = style['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero';
      const tris = fillTriangles(contours, rule);
      if (tris?.length) out.push({ tris: mapTris(tris, m), ...p, mode: PAINT.plain });
      // An outline that crosses itself: filled by its rule through the stencil, exactly as SVG fills it.
      else if (tris === null) out.push({ ...stencilFill(contours, m), ...p, mode: rule === 'evenodd' ? PAINT.evenodd : PAINT.nonzero });
    }
  }
  if (hasStroke) {
    const p = paint(stroke, style['stroke-opacity']);
    if (p && p.color[3] > 0) {
      const join = style['stroke-linejoin'];
      const cap = style['stroke-linecap'];
      const st: StrokeStyle = {
        width: sw,
        join: join === 'round' ? 'round' : join === 'bevel' ? 'bevel' : 'miter',
        cap: cap === 'round' ? 'round' : cap === 'square' ? 'square' : 'butt',
        miterLimit: parseFloat(style['stroke-miterlimit'] ?? '4') || 4,
      };
      const anchors: number[] = [];
      const tris = strokeTriangles(contours, st, tol, anchors);
      // A see-through stroke (or one with a paint that may be) takes each pixel once where its pieces overlap.
      const seeThrough = p.color[3] < 0.999 || !!p.fill;
      if (tris.length) out.push({ tris: mapTris(tris, m), anchors: mapTris(anchors, m), ...p, mode: seeThrough ? PAINT.once : PAINT.plain });
    }
  }
  cut.set(key, out);
  return out;
}

/** An image layer: its box as two triangles, painted with its picture. */
/** Whether a shape (its rough box, grown by its stroke) reaches into `near`. */
function isNear(n: SvgNode, doc: SvgDoc, m: Matrix, sw: number, near: Area): boolean {
  const key = `${n.id}|${doc.source.slice(n.start, n.end)}|${m.join(',')}`;
  let b = roughBoxes.get(key);
  if (b === undefined) {
    if (roughBoxes.size > 200_000) roughBoxes.clear();
    const d = n.tag === 'path' ? (cleanAttrs(n).find(([k]) => k === 'd')?.[1] ?? '') : shapeToPathData(n);
    const own = d ? boxOf(flatten(d, 1e6)) : null;
    b = null;
    if (own && Number.isFinite(own.x) && Number.isFinite(own.w)) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const [x, y] of [
        [own.x, own.y],
        [own.x + own.w, own.y],
        [own.x + own.w, own.y + own.h],
        [own.x, own.y + own.h],
      ]) {
        xs.push(m[0] * x + m[2] * y + m[4]);
        ys.push(m[1] * x + m[3] * y + m[5]);
      }
      const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) * (Number.isFinite(sw) ? sw : 1);
      b = [Math.min(...xs) - k, Math.min(...ys) - k, Math.max(...xs) + k, Math.max(...ys) + k];
    }
    roughBoxes.set(key, b);
  }
  // A shape we can't place is kept fine (it may be anywhere).
  return !b || !(b[2] < near[0] || b[0] > near[2] || b[3] < near[1] || b[1] > near[3]);
}

function imagePaints(n: SvgNode, m: Matrix, alpha: number): Omit<ScenePaint, 'path' | 'id'>[] {
  const a = Object.fromEntries(cleanAttrs(n));
  const href = a.href ?? a['xlink:href'];
  const x = parseFloat(a.x ?? '0') || 0;
  const y = parseFloat(a.y ?? '0') || 0;
  const w = parseFloat(a.width ?? '0');
  const h = parseFloat(a.height ?? '0');
  const toLocal = invert(m);
  if (!href || !(w > 0 && h > 0) || !toLocal || alpha <= 0) return [];
  let f: PaintFill | null;
  try {
    f = imageFill(href, a.preserveAspectRatio, w, h, [w, 0, 0, h, x, y], toLocal);
  } catch (e) {
    if (e instanceof PaintUnsupported) throw new NotDrawn(n.id, e.message);
    throw e;
  }
  if (!f) return [];
  const tris = mapTris([x, y, x + w, y, x + w, y + h, x, y, x + w, y + h, x, y + h], m);
  return [{ tris, color: [alpha, alpha, alpha, alpha], fill: f, mode: PAINT.plain }];
}

function boxOf(contours: { pts: [number, number][] }[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const { pts } of contours)
    for (const [x, y] of pts) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
}

/** A fan from each subpath's first point (for the stencil to count windings), and the box to paint through. */
function stencilFill(contours: { pts: [number, number][] }[], m: Matrix): { tris: Float32Array; cover: Float32Array } {
  const fan: number[] = [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const { pts } of contours) {
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    for (let i = 1; i + 1 < pts.length; i++) fan.push(pts[0][0], pts[0][1], pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
  }
  return { tris: mapTris(fan, m), cover: mapTris([x0, y0, x1, y0, x1, y1, x0, y0, x1, y1, x0, y1], m) };
}

/** A shape the GPU layer can't draw (why says what): the drawing goes to the SVG renderer. */
export class NotDrawn extends Error {
  constructor(
    readonly id: number,
    readonly why = 'faded fill and stroke',
  ) {
    super(`${why} ${id}`);
  }
}

function mapTris(t: number[], m: Matrix): Float32Array {
  const out = new Float32Array(t.length);
  const [a, b, c, d, e, f] = m;
  for (let i = 0; i < t.length; i += 2) {
    const x = t[i];
    const y = t[i + 1];
    out[i] = a * x + c * y + e;
    out[i + 1] = b * x + d * y + f;
  }
  return out;
}

/** buildScene, with a shape the GPU layer can't draw turned into the reason instead of an error. */
export function sceneOf(doc: SvgDoc, opts: SceneOptions): Scene | Unsupported {
  try {
    return buildScene(doc, opts);
  } catch (e) {
    if (e instanceof NotDrawn) return { reason: e.why, id: e.id };
    throw e;
  }
}
