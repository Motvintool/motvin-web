/**
 * A drawing as a GPU scene: every shape's fill and stroke as triangles in the drawing's units, with its paint (a
 * colour, a gradient or a picture), in paint order. It follows the editor's SVG drawing exactly (the same kept
 * attributes, the same inheritance), and says which top-level layers use something the GPU layer can't draw yet (an
 * effect, a mask, a clip, a see-through group…): those layers are drawn by the SVG, in their place between the
 * card's (see `planLayers`).
 */
import { blendsApart, sideOf, strokeReach } from '../strokeSide';
import { BLEND_ATTR, fillLayers } from '../fills';
import { styledStroke } from '../strokeStyle';
import { tintsOf } from '../letterColours';
import { shapeBounds, shapeToPathData } from '../shapes';
import { attr, cleanAttrs, SHAPE_TAGS, type SvgDoc, type SvgNode } from '../svgDoc';
import { IDENTITY, multiply, parseTransform, type Matrix } from '../transform';
import { PAINT } from './artLayer';
import { imageFill, paintFill, PaintUnsupported, refOf, invert, type Box, type PaintFill } from './paint';
import { dashed, bandTriangles, fillTriangles, flatten, strokeTriangles, type StrokeStyle } from './tessellate';
import { backdropLook, FX_ATTR, LIVE_ATTR, MADE_ATTR, MASKER_ATTR, parseLive, type LiveEffect } from '../warp';
import { setWraps, type SetWrap } from '../setLook';
import { parseSvg } from '../svgDoc';
import { pieceText } from '../backdrop';
import { filterBox, lineOf } from '../backdrop';
import { frameFillOf, viewBoxOf } from '../svgDoc';
import { selectionBounds, shapesWithin } from '../edit';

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
  /** For a fill by the stencil: the box it's painted through. For a stroke on one side: its shape's windings. */
  cover?: Float32Array;
  /** For a stroke on one side: the box to wipe the stencil with after, and the shape's fill rule. */
  extra?: Float32Array;
  rule?: 'nonzero' | 'evenodd';
  /** For a stroke: each point's place on the line's middle (a stretch moves those, and keeps the width). */
  anchors?: Float32Array;
  /**
   * The layers it's drawn inside, outermost first: each is drawn on its own, then has its effects (blur, shadows,
   * glow) and opacity put on as one picture, as SVG does with a filter or a see-through group.
   */
  fx?: FxLayer[];
  /** Drawn into the mask of the innermost masked layer it sits in (see FxLayer.mask), not into the picture. */
  masker?: true;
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
  | { kind: 'texture'; size: number; radius: number; clip: boolean }
  /** SVG's feColorMatrix (an imported recolouring): 20 values, four rows of five, on straight colour. */
  | { kind: 'matrix'; values: number[] };

/**
 * What's behind a layer, seen through it (Figma's Background blur and Glass): blurred by `r` (to `to` along `line`,
 * shares of the layer's box), over the artboard's `fill` (premultiplied) within `board` (drawing units); shown
 * where the layer's shapes are (its `masker` paints). Glass bends it at the rim too (see FxPass.backdrop).
 */
export type Backdrop = {
  r: number;
  to?: number;
  line?: [number, number, number, number];
  fill: Rgba | null;
  board: Area;
  glass?: { bend: number; split: number; deep: number };
};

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
  /**
   * A mask or clip on the layer (SVG's `mask` / `clip-path`, Figma's Use as mask): the paints marked `masker` are
   * drawn into a picture of their own, and the layer shows through it, by its alpha or its luminance, inside `area`
   * (drawing units; null: everywhere). Put on after the effects and before the opacity, as SVG does.
   */
  mask?: { kind: 'alpha' | 'luma'; area: Area | null };
  /** Its blend mode with what's under it (CSS's name), when not normal: put on after the opacity, as SVG does. */
  blend?: string;
  /** What's behind, blurred, drawn under the layer where its shapes are (the `masker` paints say where). */
  backdrop?: Backdrop;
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
  'stroke-dasharray',
  'stroke-dashoffset',
  'vector-effect',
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
  'stroke-dasharray',
  'stroke-dashoffset',
  'vector-effect',
  'fill-opacity',
  'fill-rule',
  'visibility',
];
/**
 * Paint the card can draw: any colour the browser reads, or a `url(#id)` to a gradient or a picture fill (a missing
 * one paints nothing, as in SVG). Not a CSS variable or `context-` paint.
 */
const drawable = (doc: SvgDoc, v: string) => {
  // (A CSS variable or `context-` paint: the browser's picture of the shape stands in; see shapePicture.)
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
  /** Screen pixels per drawing unit, for a stroke that keeps its width on screen (`vector-effect`); 1 when unknown. */
  zoom?: number;
  /**
   * Screen pixels per drawing unit for the pictures the browser draws (text, patterns, foreign filters): drawn again
   * at that size, so they stay sharp at any zoom, like Figma's. Unset: a fixed 2048 pixels along the long side.
   */
  sharp?: number;
  /** Figma's Outline view: every shape as a one-pixel line of this colour, nothing filled, nothing hidden or faded. */
  outline?: string;
  /** An open variant of a loose set: the whole drawing faded and given the set's effects, as one. */
  wrapAll?: { opacity: number; effects: LiveEffect[] };
  /** The artboard's own layers to draw (by id); all when left out. */
  only?: (id: number) => boolean;
  /**
   * Like Figma, a heavy drawing zoomed in gets its full detail only where it's looked at: shapes away from `near`
   * (drawing units) are cut to `farTol` instead (off screen, it doesn't show).
   */
  near?: Area;
  farTol?: number;
  /** Outlines that cross themselves are cut into plain triangles too, not drawn by the stencil: far fewer draws. */
  flat?: boolean;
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
    if (k === 'filter' && filterDrawn(doc, n)) continue;
    if ((k === 'mask' || k === 'clip-path') && maskPlan(doc, n, k)) continue;
    if (k === 'style' && onlyBlend(v)) continue;
    if (!KNOWN.has(k)) return { reason: k, id: n.id };
    if ((k === 'fill' || k === 'stroke') && !drawable(doc, v)) return { reason: `${k} ${v}`, id: n.id };
  }
  return null;
}

/** Whether a style sets nothing but a blend mode (the only style the editor keeps). */
const onlyBlend = (style: string) => style.split(';').every((d) => !d.trim() || /^mix-blend-mode\s*:\s*[a-z-]+$/.test(d.trim()));
/** The blend mode a style sets, or '' for normal. */
function blendIn(style: string | undefined): string {
  const m = /mix-blend-mode:\s*([a-z-]+)/.exec(style ?? '')?.[1] ?? '';
  return m === 'normal' ? '' : m;
}

/** A mask or clip the card can draw: what it's made of, how it masks, and where it reaches. */
type MaskPlan = {
  attr: 'mask' | 'clip-path';
  kind: 'alpha' | 'luma' | 'clip';
  /** The shapes that mask: the editor's own mask layer in the group, or the definition's children. */
  nodes: SvgNode[];
  made: boolean;
  /** The masking shapes' units are the layer's box (0–1), not the drawing's. */
  obb: boolean;
  /** The mask's area, in the layer's box (0–1) or the drawing's units; none for a clip. */
  region: { obb: boolean; x: number; y: number; w: number; h: number } | null;
};

const MASK_KIDS = new Set(['g', ...SHAPE_TAGS]);

/**
 * How a node's `mask` or `clip-path` can be drawn on the card, or null when it can't (a mask inside a mask, a moved
 * definition, letters or links in it…): the layer then goes to the SVG, as before.
 */
function maskPlan(doc: SvgDoc, n: SvgNode, which: 'mask' | 'clip-path'): MaskPlan | null {
  const v = attr(n, which);
  if (!v || v === 'none') return null;
  const def = refOf(doc, v);
  if (!def || def.tag !== (which === 'mask' ? 'mask' : 'clipPath')) return null;
  if (['transform', 'clip-path', 'mask', 'filter'].some((k) => attr(def, k) !== undefined)) return null;
  const made = attr(def, MADE_ATTR) !== undefined;
  let nodes: SvgNode[];
  if (made) {
    // The editor's own mask: its mask layer sits (hidden) in the group, and the definition holds a copy of it.
    const own = n.children.map((c) => doc.nodes[c]).find((c) => attr(c, MASKER_ATTR) !== undefined);
    if (!own) return null;
    nodes = [own];
  } else nodes = def.children.map((c) => doc.nodes[c]).filter((c) => c.tag !== 'title' && c.tag !== 'desc');
  if (!nodes.length) return null;
  const all: SvgNode[] = [];
  const walk = (c: SvgNode) => {
    all.push(c);
    c.children.forEach((x) => walk(doc.nodes[x]));
  };
  nodes.forEach(walk);
  for (const c of all) {
    if (!MASK_KIDS.has(c.tag)) return null;
    if (which === 'clip-path' && (c.tag === 'image' || c.tag === 'text')) return null;
    if (attr(c, 'clip-path') !== undefined || attr(c, 'mask') !== undefined) return null;
    if (SHAPE_TAGS.has(c.tag) && blendsApart(doc, c)) return null;
    for (const [k, val] of cleanAttrs(c)) {
      if (k.startsWith('data-') || k === 'id' || k === 'class' || k === 'clip-rule') continue;
      if (k === 'filter' && !made && filterDrawn(doc, c)) continue;
      if (k === 'filter' && made) continue;
      if (!KNOWN.has(k)) return null;
      if ((k === 'fill' || k === 'stroke') && !drawable(doc, val)) return null;
    }
  }
  const unit = (name: string, unset: string) => (attr(def, name) ?? unset) === 'objectBoundingBox';
  if (which === 'clip-path') return { attr: which, kind: 'clip', nodes, made, obb: unit('clipPathUnits', 'userSpaceOnUse'), region: null };
  const type = attr(def, 'mask-type') ?? /mask-type:\s*(\w+)/.exec(attr(def, 'style') ?? '')?.[1];
  const obbRegion = unit('maskUnits', 'objectBoundingBox');
  const read = (name: string, unset: number) => {
    const raw = attr(def, name);
    if (raw === undefined) return unset;
    const num = parseFloat(raw);
    if (!Number.isFinite(num)) return NaN;
    return raw.trim().endsWith('%') ? num / 100 : num;
  };
  const region = { obb: obbRegion, x: read('x', -0.1), y: read('y', -0.1), w: read('width', 1.2), h: read('height', 1.2) };
  if (![region.x, region.y, region.w, region.h].every(Number.isFinite)) return null;
  // A percentage of the drawing, in the drawing's units: rare, left to the SVG.
  if (!obbRegion && ['x', 'y', 'width', 'height'].some((k) => (attr(def, k) ?? '').trim().endsWith('%'))) return null;
  return { attr: which, kind: type === 'alpha' ? 'alpha' : 'luma', nodes, made, obb: unit('maskContentUnits', 'userSpaceOnUse'), region };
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
  // Text that is still text: the browser's picture of it (see shapePicture).
  if (n.tag === 'text') return null;
  if (SHAPE_TAGS.has(n.tag)) {
    if (!shown) return null;
    const o = ownUnsupported(doc, n);
    if (o) return o;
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
const BLENDS = /data-mvs-live="(?:[^"]*;)?(?:backdrop|glass):|color=[^;|"]*!/;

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
  const { ctx, base, rootM } = setup;
  const layers: Layer[] = [];
  const rootPlace = {
    unit: Math.sqrt(Math.abs(rootM[0] * rootM[3] - rootM[1] * rootM[2])) || 1,
    lin: [rootM[0], rootM[1], rootM[2], rootM[3]] as FxLayer['lin'],
    m: [rootM[0], rootM[1], rootM[2], rootM[3], rootM[4], rootM[5]] as FxLayer['m'],
  };
  // A component set with a look of its own: its box and its variants drawn as one, faded and given its effects.
  const wraps = opts.outline ? [] : setWraps(doc).filter((w) => !w.plain);
  const done = new Set<SetWrap>();
  const add = (list: number[], why: Unsupported | null, paints: ScenePaint[]) => {
    const last = layers[layers.length - 1];
    if (why) {
      if (last && 'svg' in last) last.svg.push(...list);
      else layers.push({ svg: [...list], reason: why.reason });
    } else if (last && 'gpu' in last) {
      for (const p of paints) {
        last.gpu.paints.push(p);
        last.gpu.triangles += p.tris.length / 6;
      }
    } else layers.push({ gpu: { paints, triangles: paints.reduce((n, p) => n + p.tris.length / 6, 0) } });
  };
  // A layer the card has no passes for is the browser's picture of it (see layerPicture): the card draws everything.
  const one = (id: number): { why: Unsupported | null; paints: ScenePaint[] } => {
    const child = doc.nodes[id];
    const vis = cleanAttrs(child).find(([k]) => k === 'visibility')?.[1];
    const why = layerUnsupported(doc, child, vis === undefined ? (base.visibility ?? 'visible') === 'visible' : vis === 'visible');
    if (!why) {
      try {
        return { why: null, paints: layerPaints(ctx, child, base, rootM, 1, []) };
      } catch (e) {
        if (!(e instanceof NotDrawn)) throw e;
      }
    }
    try {
      return { why: null, paints: layerPicture(ctx, child, base, rootM) };
    } catch (e) {
      if (!(e instanceof NotDrawn)) throw e;
      return { why: { reason: e.why, id: e.id }, paints: [] };
    }
  };
  for (const id of ids) {
    const child = doc.nodes[id];
    if (!child || NOT_DRAWN.has(child.tag)) continue;
    if (child.tag !== 'g' && child.tag !== 'text' && !SHAPE_TAGS.has(child.tag)) continue;
    const w = wraps.find((x) => x.ids.includes(id));
    if (!w) {
      const r = one(id);
      add([id], r.why, r.paints);
      continue;
    }
    if (done.has(w)) continue;
    done.add(w);
    const mine = ids.filter((k) => w.ids.includes(k));
    let why: Unsupported | null = null;
    let paints: ScenePaint[] = [];
    try {
      paints.push(...piecePaints(ctx, w.under));
      for (const k of mine) {
        const r = one(k);
        if (r.why) {
          why = r.why;
          break;
        }
        paints.push(...r.paints);
      }
      paints.push(...piecePaints(ctx, w.over));
    } catch (e) {
      if (!(e instanceof NotDrawn)) throw e;
      why = { reason: e.why, id: e.id };
    }
    const effects = liveToCard(w.effects, opts.color, true)!;
    if (!why && (w.opacity < 1 || effects.length)) {
      const fx: FxLayer = { id: -(wraps.indexOf(w) + 1) * 64 - 40, effects, opacity: w.opacity, ...rootPlace };
      paints = paints.map((p) => ({ ...p, fx: [fx, ...(p.fx ?? [])] }));
    }
    add(mine, why, paints);
  }
  // An open variant of a loose set: all of it as one, faded and given the set's effects.
  if (opts.wrapAll && layers.length) {
    const effects = liveToCard(opts.wrapAll.effects, opts.color, true)!;
    const fx: FxLayer = { id: -(1 << 20), effects, opacity: opts.wrapAll.opacity, ...rootPlace };
    const paints = layers.flatMap((l) => ('gpu' in l ? l.gpu.paints : [])).map((p) => ({ ...p, fx: [fx, ...(p.fx ?? [])] }));
    return { layers: [{ gpu: { paints, triangles: paints.reduce((n, p) => n + p.tris.length / 6, 0) } }] };
  }
  // Something that mixes with what's under it (a blend mode, a background blur) sees only the card's canvas: when a
  // layer is the SVG's to draw, the two canvases are apart, so the whole drawing goes to the SVG, as one.
  if (BLENDS.test(doc.source) && layers.some((l) => 'svg' in l)) return { reason: 'blend mode', id: -1 };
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
  const ctx: Ctx = { doc, opts, view, base };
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

type Ctx = { doc: SvgDoc; opts: SceneOptions; view: { w: number; h: number }; base: Style };

/** How a layer's paints are built when they're a mask's: `force` shows the editor's hidden mask layer; `clip` takes shapes only. */
type MaskRole = { force?: boolean; clip?: boolean };

/** One layer (a shape, or a group and all in it) as paints, in paint order. */
function layerPaints(ctx: Ctx, child: SvgNode, style: Style, m: Matrix, alpha: number, path: number[], role: MaskRole = {}): ScenePaint[] {
  const own = Object.fromEntries(cleanAttrs(child));
  if (role.force) delete own.visibility;
  // Outline view: no fades, effects, masks or blends, and nothing hidden (as the editor's stylesheet has it).
  if (ctx.opts.outline) for (const k of ['visibility', 'opacity', 'filter', 'clip-path', 'mask', 'style']) delete own[k];
  const next: Style = { ...style };
  for (const k of INHERITED) if (own[k] !== undefined) next[k] = own[k];
  if (role.clip) {
    // A clip takes its shapes' outlines only, by their clip rule: no paint, stroke, fade or effect of theirs.
    Object.assign(next, { fill: '#000', 'fill-opacity': '1', stroke: 'none' });
    if (own['clip-rule'] !== undefined) next['fill-rule'] = own['clip-rule'];
    if (child.tag === 'image') return [];
  }
  const cm = own.transform ? multiply(m, parseTransform(own.transform)) : m;
  const op = own.opacity !== undefined && !role.clip ? Math.max(0, Math.min(1, parseFloat(own.opacity))) : 1;
  const a = alpha * (Number.isFinite(op) ? op : 1);
  const id = child.id;
  const found = own.filter && !role.clip ? (cardEffects(ctx.doc, child, ctx.opts.color) ?? importedEffects(ctx.doc, child, ctx.opts.color)) : [];
  // A filter from another app the card has no passes for: the layer is drawn by the browser once, as a picture.
  const flat = !found && !!own.filter && !role.clip && filterDrawn(ctx.doc, child);
  const effects = found ?? [];
  if (!found && !flat) {
    // A hidden shape draws nothing, whatever its filter.
    if (child.tag !== 'g' && (next.visibility ?? 'visible') !== 'visible') return [];
    throw new NotDrawn(id, 'filter');
  }
  // Its mask and clip (a clip goes on first, inside the mask's layer), and its blend mode.
  const masks = role.clip ? [] : (['clip-path', 'mask'] as const).flatMap((k) => (own[k] ? [maskPlan(ctx.doc, child, k)!] : []));
  const blend = role.clip ? '' : blendIn(own.style);
  const inside = [id, ...path];
  const kids = role.clip ? { ...role, force: false } : {};
  /** The masking shapes as paints marked `masker`, in the drawing's units (`box`: the layer's, for box units). */
  const maskers = (plan: MaskPlan, box: Area): ScenePaint[] => {
    const M: Matrix = plan.obb ? [box[2] - box[0], 0, 0, box[3] - box[1], box[0], box[1]] : cm;
    const role2: MaskRole = { force: plan.made, clip: plan.kind === 'clip' };
    const base = plan.made ? next : ctx.base;
    return plan.nodes.flatMap((k) => layerPaints(ctx, k, base, M, 1, plan.made ? inside : [], role2)).map((p) => ({ ...p, masker: true as const }));
  };
  /** Where a mask reaches, in the drawing's units (its region, through the layer's place). */
  const areaOf = (plan: MaskPlan, box: Area): Area | null => {
    const r = plan.region;
    if (!r) return null;
    const [bw, bh] = [box[2] - box[0], box[3] - box[1]];
    const corners: [number, number][] = r.obb
      ? [
          [box[0] + r.x * bw, box[1] + r.y * bh],
          [box[0] + (r.x + r.w) * bw, box[1] + (r.y + r.h) * bh],
        ]
      : [
          [r.x, r.y],
          [r.x + r.w, r.y],
          [r.x + r.w, r.y + r.h],
          [r.x, r.y + r.h],
        ].map(([x, y]) => (r.obb ? [x, y] : [cm[0] * x + cm[2] * y + cm[4], cm[1] * x + cm[3] * y + cm[5]]) as [number, number]);
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const place = {
    unit: Math.sqrt(Math.abs(cm[0] * cm[3] - cm[1] * cm[2])) || 1,
    lin: [cm[0], cm[1], cm[2], cm[3]] as FxLayer['lin'],
    m: [cm[0], cm[1], cm[2], cm[3], cm[4], cm[5]] as FxLayer['m'],
  };
  const wrap = (paints: ScenePaint[], fx: FxLayer, plan: MaskPlan | null): ScenePaint[] => {
    const box = plan ? boxOfPaints(paints) : null;
    if (plan && box) fx.mask = { kind: plan.kind === 'clip' ? 'alpha' : plan.kind, area: areaOf(plan, box) };
    const all = plan && box ? [...paints, ...maskers(plan, box)] : paints;
    return all.map((p) => ({ ...p, fx: [fx, ...(p.fx ?? [])] }));
  };
  // Drawn as one picture, then masked, faded and given its effects (its shapes don't show through each other).
  // Figma's Background blur or Glass on the layer: what's behind it, seen through it.
  const seen = role.clip || ctx.opts.outline ? null : backdropLook(child);
  const layer = (paints: ScenePaint[]): ScenePaint[] => {
    let out = paints;
    // Both a clip and a mask: the clip in a layer of its own inside.
    if (masks.length > 1) out = wrap(out, { id: -(id + 1) * 64, effects: [], opacity: 1, ...place }, masks[0]);
    out = wrap(out, { id, effects, opacity: a, ...place, ...(blend ? { blend } : {}) }, masks[masks.length - 1] ?? null);
    if (!seen) return out;
    // The backdrop in a layer of its own round it, with the shapes (as a clip) saying where it shows; a glass's light on top.
    const outline = layerPaints(ctx, child, style, m, 1, path, { clip: true, force: true });
    const box = boxOfPaints(outline);
    if (!box || !outline.length) return out;
    const shapes = outline.map((p) => ({ ...p, masker: true as const }));
    const look = backdropOf(ctx, seen, box);
    const fx: FxLayer = { id: -(id + 1) * 64 - 32, effects: [], opacity: 1, ...place, backdrop: look };
    const all = [...out, ...shapes].map((p) => ({ ...p, fx: [fx, ...(p.fx ?? [])] }));
    return seen.glass ? [...all, ...glassLight(ctx, child, next, cm, seen.glass, box, id, place)] : all;
  };
  const special = effects.length > 0 || masks.length > 0 || !!blend || !!seen;
  if (flat) {
    const pic = flatPaints(ctx, child, next, cm, own, id);
    return special || a < 1 ? layer(pic) : pic;
  }
  if (child.tag === 'g') {
    const whole = special || (a < 1 && countShapes(ctx.doc, child) > 1);
    const out: ScenePaint[] = [];
    for (const c of child.children) {
      const k = ctx.doc.nodes[c];
      if (k.tag !== 'g' && k.tag !== 'text' && !SHAPE_TAGS.has(k.tag)) continue;
      for (const p of layerPaints(ctx, k, next, cm, whole ? 1 : a, inside, kids)) out.push(p);
    }
    return whole && out.length ? layer(out) : out;
  }
  const placed = (ps: Omit<ScenePaint, 'path' | 'id'>[]): ScenePaint[] => ps.map((p) => ({ ...p, id, path: inside }));
  // Paints drawn apart (a stack of fills, or a paint with a blend mode of its own): each by itself, in order.
  const pieces = role.clip || ctx.opts.outline ? null : paintPieces(ctx.doc, child, next);
  if (pieces) {
    const out = pieces.flatMap((pc, k) => {
      const ps = placed(shapePaints(ctx, child, { ...next, ...pc.style }, cm, 1, pc.d ? { d: pc.d, boxD: pc.boxD } : undefined));
      return pc.blend
        ? ps.map((p) => ({ ...p, fx: [{ id: -(id + 1) * 64 - 1 - k, effects: [], opacity: 1, ...place, blend: pc.blend }, ...(p.fx ?? [])] }))
        : ps;
    });
    return special || a < 1 ? layer(out) : out;
  }
  if (special) return layer(placed(shapePaints(ctx, child, next, cm, 1)));
  const ps = shapePaints(ctx, child, next, cm, a);
  // A faded shape with both a fill and a stroke fades as one picture: its stroke doesn't show the fill through it.
  if (a < 1 && ps.length > 1) return layer(placed(shapePaints(ctx, child, next, cm, 1)));
  return placed(ps);
}

/**
 * A shape's paints when they're drawn apart, like strokeSide's paintPieces: a stack of fills (or strokes) each with
 * its colour, opacity and blend, or a single paint with a blend mode of its own. Null when they're drawn as one.
 */
type PaintPiece = { style: Style; blend: string; d?: string; boxD?: string };
function paintPieces(doc: SvgDoc, n: SvgNode, style: Style): PaintPiece[] | null {
  const one = (prop: 'fill' | 'stroke'): PaintPiece[] | null => {
    // A text with letters in other colours: what's in its own first, then each colour's (see letterColours).
    const tinted = prop === 'fill' ? tintsOf(n) : null;
    if (tinted) {
      const own = style.fill ?? '#000';
      const full = attr(n, 'd') ?? '';
      const out: PaintPiece[] = own !== 'none' && tinted.rest ? [{ style: { stroke: 'none' }, blend: '', d: tinted.rest, boxD: full }] : [];
      // A text hidden with its fill's eye hides them all.
      if (style['fill-opacity'] === '0') return out;
      for (const t of tinted.tints) {
        if (t.hex === 'none') continue;
        out.push({ style: { fill: t.hex, 'fill-opacity': String(t.alpha), stroke: 'none' }, blend: t.blend === 'normal' ? '' : t.blend, d: t.d, boxD: full });
      }
      return out;
    }
    const paint = style[prop] ?? (prop === 'fill' ? '#000' : 'none');
    if (paint === 'none') return null;
    const other = prop === 'fill' ? 'stroke' : 'fill';
    const own = attr(n, BLEND_ATTR[prop]);
    const layers = paint.startsWith('url(#mvs-') ? fillLayers(doc, n, prop) : null;
    if (layers)
      return layers
        .filter((l) => !l.hidden)
        .map((l) => ({ style: { [prop]: l.fill, [`${prop}-opacity`]: String(l.opacity), [other]: 'none' }, blend: l.blend === 'normal' ? '' : l.blend }));
    if (own && own !== 'normal') return [{ style: { [other]: 'none' }, blend: own }];
    return null;
  };
  const fills = one('fill');
  const strokes = one('stroke');
  if (!fills && !strokes) return null;
  const plain = (prop: 'fill' | 'stroke'): { style: Style; blend: string }[] => {
    const paint = style[prop] ?? (prop === 'fill' ? '#000' : 'none');
    return paint === 'none' ? [] : [{ style: { [prop === 'fill' ? 'stroke' : 'fill']: 'none' }, blend: '' }];
  };
  return [...(fills ?? plain('fill')), ...(strokes ?? plain('stroke'))];
}

/** The box round some paints' triangles, in the drawing's units, or null when there are none. */
function boxOfPaints(paints: ScenePaint[]): Area | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of paints) {
    if (p.masker) continue;
    for (const t of [p.tris, p.cover])
      if (t)
        for (let j = 0; j < t.length; j += 2) {
          if (t[j] < x0) x0 = t[j];
          if (t[j] > x1) x1 = t[j];
          if (t[j + 1] < y0) y0 = t[j + 1];
          if (t[j + 1] > y1) y1 = t[j + 1];
        }
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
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
  return liveToCard(parseLive(live), color);
}

/** The editor's own effects as the card's; null when one is the SVG's alone (a progressive blur). */
function liveToCard(list: LiveEffect[], color?: (css: string) => Rgba | null, rough = false): CardEffect[] | null {
  const out: CardEffect[] = [];
  const rgba = (hex: string, k: number): Rgba => {
    const c = color?.(hex) ?? [0, 0, 0, 1];
    const a = c[3] * k;
    return [c[0] * a, c[1] * a, c[2] * a, a];
  };
  for (const e of list) {
    if (e.off) continue;
    if (e.kind === 'grain') out.push({ kind: 'grain', amount: e.amount, size: e.size ?? 1, color: color?.(e.color ?? '#000000') ?? [0, 0, 0, 1] });
    else if (e.kind === 'texture') out.push({ kind: 'texture', size: e.size, radius: e.radius, clip: e.clip });
    else if (e.kind === 'blur' && e.to !== undefined && !rough) return null;
    else if (e.kind === 'blur') out.push({ kind: 'blur', r: e.r });
    else if (e.kind === 'glow') out.push({ kind: 'glow', r: e.r, color: rgba(e.color, 1) });
    else if (e.kind === 'soft' || e.kind === 'inner')
      out.push({ kind: e.kind, dx: e.dx, dy: e.dy, r: e.r, spread: e.spread ?? 0, color: rgba(e.color, e.opacity) });
  }
  return out;
}

/** Whether a layer's filter is drawn by the card: the editor's own effects, an imported chain it knows, or the layer as a picture. */
function filterDrawn(doc: SvgDoc, n: SvgNode): boolean {
  const f = attr(n, 'filter');
  if (!f || f === 'none') return true;
  if (cardEffects(doc, n) || importedEffects(doc, n)) return true;
  const el = refOf(doc, f);
  // (A filter that points nowhere draws nothing in SVG; the browser's picture of the layer does the same.)
  return !el || el.tag === 'filter';
}

/** An imported filter's picture, as a chain of its primitives stand for it. */
type FeSym =
  | { k: 'src' }
  | { k: 'alpha' }
  | { k: 'flood'; c: string; a: number }
  | { k: 'blur'; of: FeSym; r: number }
  | { k: 'offset'; of: FeSym; dx: number; dy: number }
  | { k: 'morph'; of: FeSym; r: number }
  | { k: 'matrix'; of: FeSym; v: number[] }
  | { k: 'in'; a: FeSym; b: FeSym }
  | { k: 'minus'; a: FeSym; b: FeSym }
  | { k: 'over'; top: FeSym; under: FeSym };

/**
 * A filter from another app (Figma's export, Inkscape, Illustrator) as the card's effects, when its chain is one the
 * card knows: a blur, a colour matrix, drop and inner shadows (Figma's `feBlend` chains), on their own or stacked.
 * Null for anything else (turbulence, lighting, pictures, displacement…).
 */
function importedEffects(doc: SvgDoc, n: SvgNode, color?: (css: string) => Rgba | null): CardEffect[] | null {
  const f = attr(n, 'filter');
  if (!f || f === 'none') return [];
  const el = refOf(doc, f);
  if (!el || el.tag !== 'filter' || attr(n, FX_ATTR)) return null;
  const named = new Map<string, FeSym>([
    ['SourceGraphic', { k: 'src' }],
    ['SourceAlpha', { k: 'alpha' }],
  ]);
  let last: FeSym = { k: 'src' };
  const nums = (v: string | undefined) =>
    (v ?? '')
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
  for (const cid of el.children) {
    const c = doc.nodes[cid];
    const a = Object.fromEntries(cleanAttrs(c));
    const src = (name: string | undefined): FeSym | null => (name === undefined ? last : (named.get(name) ?? null));
    let out: FeSym | null = null;
    if (c.tag === 'feFlood') out = { k: 'flood', c: a['flood-color'] ?? '#000', a: parseFloat(a['flood-opacity'] ?? '1') };
    else if (c.tag === 'feGaussianBlur') {
      const sd = nums(a.stdDeviation);
      const i = src(a.in);
      if (!i || !sd.length || (sd.length > 1 && Math.abs(sd[0] - sd[1]) > 1e-9) || !(sd[0] >= 0)) return null;
      out = { k: 'blur', of: i, r: sd[0] };
    } else if (c.tag === 'feOffset') {
      const i = src(a.in);
      if (!i) return null;
      out = { k: 'offset', of: i, dx: parseFloat(a.dx ?? '0') || 0, dy: parseFloat(a.dy ?? '0') || 0 };
    } else if (c.tag === 'feMorphology') {
      const i = src(a.in);
      const r = nums(a.radius);
      if (!i || !r.length) return null;
      out = { k: 'morph', of: i, r: (a.operator === 'erode' ? -1 : 1) * r[0] };
    } else if (c.tag === 'feColorMatrix') {
      const i = src(a.in);
      const v = colorMatrixValues(a.type, a.values);
      if (!i || !v) return null;
      out = { k: 'matrix', of: i, v };
    } else if (c.tag === 'feComposite') {
      const x = src(a.in);
      const y = a.in2 !== undefined ? named.get(a.in2) : null;
      if (!x || !y) return null;
      const op = a.operator ?? 'over';
      if (op === 'in') out = { k: 'in', a: x, b: y };
      else if (op === 'over') out = { k: 'over', top: x, under: y };
      else if (op === 'arithmetic') {
        const [k1, k2, k3, k4] = ['k1', 'k2', 'k3', 'k4'].map((k) => parseFloat(a[k] ?? '0') || 0);
        if (k1 || k4) return null;
        if (k2 === 1 && k3 === -1) out = { k: 'minus', a: x, b: y };
        else if (k2 === -1 && k3 === 1) out = { k: 'minus', a: y, b: x };
        else return null;
      } else return null;
    } else if (c.tag === 'feBlend') {
      const x = src(a.in);
      const y = a.in2 !== undefined ? named.get(a.in2) : null;
      if (!x || !y || (a.mode ?? 'normal') !== 'normal') return null;
      out = { k: 'over', top: x, under: y };
    } else if (c.tag === 'feMerge') {
      let acc: FeSym | null = null;
      for (const mid of c.children) {
        const m = doc.nodes[mid];
        if (m.tag !== 'feMergeNode') return null;
        const i = src(attr(m, 'in'));
        if (!i) return null;
        acc = acc ? { k: 'over', top: i, under: acc } : i;
      }
      if (!acc) return null;
      out = acc;
    } else return null;
    if (a.result) named.set(a.result, out);
    last = out;
  }
  const rgba = (hex: string, k: number): Rgba => {
    const c = color?.(hex) ?? [0, 0, 0, 1];
    const a = c[3] * k;
    return [c[0] * a, c[1] * a, c[2] * a, a];
  };
  const same = (x: FeSym, y: FeSym) => JSON.stringify(x) === JSON.stringify(y);
  /** The shape a shadow is cast from, with how it was moved, blurred and grown; null when it isn't the layer's alpha. */
  const cast = (x: FeSym): { dx: number; dy: number; r: number; spread: number } | null => {
    let dx = 0;
    let dy = 0;
    let r = 0;
    let spread = 0;
    for (let cur = x; ;) {
      if (cur.k === 'alpha' || cur.k === 'src') return { dx, dy, r, spread };
      if (cur.k === 'offset') {
        dx += cur.dx;
        dy += cur.dy;
        cur = cur.of;
      } else if (cur.k === 'blur') {
        r = Math.hypot(r, cur.r);
        cur = cur.of;
      } else if (cur.k === 'morph') {
        spread += cur.r;
        cur = cur.of;
      } else if (cur.k === 'matrix' && isAlphaMatrix(cur.v)) cur = cur.of;
      else return null;
    }
  };
  /** A shape coloured in: by a flood through it, or by a matrix that keeps only its alpha. */
  const tinted = (x: FeSym): { of: FeSym; color: Rgba } | null => {
    if (x.k === 'in' && x.a.k === 'flood') return { of: x.b, color: rgba(x.a.c, Number.isFinite(x.a.a) ? x.a.a : 1) };
    if (x.k === 'in' && x.b.k === 'flood') return { of: x.a, color: rgba(x.b.c, Number.isFinite(x.b.a) ? x.b.a : 1) };
    if (x.k === 'matrix') {
      const v = x.v;
      const rows = [0, 1, 2, 3].map((i) => v.slice(i * 5, i * 5 + 5));
      // Only the alpha column (and constants) feed the colour: rgb from the constants, alpha scaled.
      if (rows.some((row) => row[0] || row[1] || row[2])) return null;
      if (rows[3][4] || !(rows[3][3] >= 0)) return null;
      const k = rows[3][3];
      const [r, g, b] = [rows[0][4], rows[1][4], rows[2][4]].map((c) => Math.max(0, Math.min(1, c)));
      if (rows[0][3] || rows[1][3] || rows[2][3]) return null;
      return { of: x.of, color: [r * k, g * k, b * k, k] };
    }
    return null;
  };
  /** A drop shadow (behind) or inner shadow (over) as one effect, or null. */
  const shadow = (x: FeSym): CardEffect | null => {
    const t = tinted(x);
    if (!t) return null;
    if (t.of.k === 'minus') {
      // The shape's alpha with the moved, blurred copy taken away: an inner shadow.
      const base = cast(t.of.a);
      const moved = cast(t.of.b);
      if (!base || base.dx || base.dy || base.r || !moved) return null;
      return { kind: 'inner', dx: moved.dx, dy: moved.dy, r: moved.r, spread: -moved.spread + base.spread, color: t.color };
    }
    const c = cast(t.of);
    return c ? { kind: 'soft', dx: c.dx, dy: c.dy, r: c.r, spread: c.spread, color: t.color } : null;
  };
  /** The chain as effects on the layer; null when it isn't one the card knows. */
  const read = (x: FeSym): CardEffect[] | null => {
    if (x.k === 'src') return [];
    if (x.k === 'blur') {
      const of = read(x.of);
      return of ? [...of, { kind: 'blur', r: x.r }] : null;
    }
    if (x.k === 'matrix') {
      if (isAlphaMatrix(x.v) && x.of.k === 'src') return [];
      const of = read(x.of);
      return of ? [...of, { kind: 'matrix', values: x.v }] : null;
    }
    if (x.k === 'over') {
      // The layer over its shadows (Figma's drop shadows: the bottom one first), or an inner shadow over the layer.
      if (x.top.k === 'src' || (x.top.k === 'matrix' && isIdentityMatrix(x.top.v) && x.top.of.k === 'src')) {
        const unders: CardEffect[] = [];
        for (let u = x.under; ;) {
          if (u.k === 'flood' && u.a === 0) break;
          if (u.k === 'over') {
            const s = shadow(u.top);
            if (!s || s.kind !== 'soft') return null;
            unders.unshift(s);
            u = u.under;
            continue;
          }
          const s = shadow(u);
          if (!s || s.kind !== 'soft') return null;
          unders.unshift(s);
          break;
        }
        return unders;
      }
      const inner = shadow(x.top);
      if (inner?.kind === 'inner') {
        const of = read(x.under);
        return of ? [...of, inner] : null;
      }
      return null;
    }
    const s = shadow(x);
    return s && s.kind === 'inner' ? [s] : null;
  };
  void same;
  return read(last);
}

/** feColorMatrix's `values` (20 numbers), for its `type`; null when it can't be a matrix. */
function colorMatrixValues(type: string | undefined, values: string | undefined): number[] | null {
  const t = type ?? 'matrix';
  const v = (values ?? '')
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  if (t === 'matrix') {
    if (!values) return [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
    return v.length === 20 && v.every(Number.isFinite) ? v : null;
  }
  if (t === 'saturate') {
    const s = v.length ? v[0] : 1;
    if (!Number.isFinite(s)) return null;
    return [
      0.213 + 0.787 * s,
      0.715 - 0.715 * s,
      0.072 - 0.072 * s,
      0,
      0,
      0.213 - 0.213 * s,
      0.715 + 0.285 * s,
      0.072 - 0.072 * s,
      0,
      0,
      0.213 - 0.213 * s,
      0.715 - 0.715 * s,
      0.072 + 0.928 * s,
      0,
      0,
      0,
      0,
      0,
      1,
      0,
    ];
  }
  if (t === 'hueRotate') {
    const a = ((v.length ? v[0] : 0) * Math.PI) / 180;
    if (!Number.isFinite(a)) return null;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return [
      0.213 + c * 0.787 - s * 0.213,
      0.715 - c * 0.715 - s * 0.715,
      0.072 - c * 0.072 + s * 0.928,
      0,
      0,
      0.213 - c * 0.213 + s * 0.143,
      0.715 + c * 0.285 + s * 0.14,
      0.072 - c * 0.072 - s * 0.283,
      0,
      0,
      0.213 - c * 0.213 - s * 0.787,
      0.715 - c * 0.715 + s * 0.715,
      0.072 + c * 0.928 + s * 0.072,
      0,
      0,
      0,
      0,
      0,
      1,
      0,
    ];
  }
  if (t === 'luminanceToAlpha') return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.2125, 0.7154, 0.0721, 0, 0];
  return null;
}

/** A matrix that keeps the alpha and blacks the colour (Figma's "SourceAlpha" row: 0 0 0 127 0, or 1). */
function isAlphaMatrix(v: number[]): boolean {
  for (let i = 0; i < 15; i++) if (v[i]) return false;
  return !v[15] && !v[16] && !v[17] && v[18] > 0 && !v[19];
}
function isIdentityMatrix(v: number[]): boolean {
  const I = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
  return v.every((x, i) => Math.abs(x - I[i]) < 1e-9);
}

/**
 * A layer with a filter the card has no passes for, as the browser draws it once: the layer alone (with the drawing's
 * definitions, in its own units, its filter's region) as a picture the size of the screen's, laid where it sits.
 */
/** The most pixels a browser-drawn picture has along its long side (a 4096² texture is 64 MB on the card). */
const PICTURE_MAX = 4096;

function flatPaints(
  ctx: Ctx,
  n: SvgNode,
  style: Style,
  cm: Matrix,
  own: Record<string, string>,
  id: number,
  region?: [number, number, number, number],
): ScenePaint[] {
  const { doc } = ctx;
  const el = region ? null : refOf(doc, own.filter);
  const box = region ? null : filterBox(doc, n);
  if (!region && (!el || !box)) return [];
  // The filter's region: shares of the layer's box (SVG's -10% / 120%), or plain units.
  const fa = el ? Object.fromEntries(cleanAttrs(el)) : {};
  const [bw, bh] = box ? [box[2] - box[0], box[3] - box[1]] : [0, 0];
  const user = fa.filterUnits === 'userSpaceOnUse';
  const side = (v: string | undefined, d: number, whole: number, at: number): number => {
    if (v === undefined) return at + d * whole;
    const t = v.trim();
    if (t.endsWith('%')) return at + (parseFloat(t) / 100) * whole;
    const x = parseFloat(t);
    return Number.isFinite(x) ? (user ? x : at + x * whole) : at + d * whole;
  };
  const rx = region ? region[0] : side(fa.x, -0.1, bw, box![0]);
  const ry = region ? region[1] : side(fa.y, -0.1, bh, box![1]);
  const rw = region ? region[2] : user && fa.width !== undefined && !fa.width.includes('%') ? parseFloat(fa.width) : side(fa.width, 1.2, bw, 0);
  const rh = region ? region[3] : user && fa.height !== undefined && !fa.height.includes('%') ? parseFloat(fa.height) : side(fa.height, 1.2, bh, 0);
  if (!(rw > 1e-9 && rh > 1e-9)) return [];
  // The picture's size: as many pixels as it takes on screen (so it's sharp at this zoom), within what a card holds;
  // 2048 along the long side when the zoom isn't known.
  const long = Math.max(rw, rh);
  const px = ctx.opts.sharp ? Math.max(256, Math.min(PICTURE_MAX, Math.ceil(long * ctx.opts.sharp))) : 2048;
  const pw = Math.max(1, Math.round((px * rw) / long));
  const ph = Math.max(1, Math.round((px * rh) / long));
  const defs = doc.root
    ? doc.root.children
        .map((k) => doc.nodes[k])
        .filter((k) => NOT_DRAWN.has(k.tag) && k.tag !== 'title' && k.tag !== 'desc' && k.tag !== 'metadata')
        .map((k) => doc.source.slice(k.start, k.end))
        .join('')
    : '';
  // The layer as written, without its own transform (the picture is in its inner units) and its opacity (put on by the card).
  const text = doc.source
    .slice(n.start, n.end)
    .replace(/^(<[\w:-]+)((?:\s+[^\s=>]+="[^"]*")*)/, (_m, tag: string, attrs: string) => tag + attrs.replace(/\s+(?:transform|opacity)="[^"]*"/g, ''));
  const inherited = Object.entries(style)
    .filter(([k, v]) => k !== 'opacity' && k !== 'visibility' && v !== undefined)
    .map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`)
    .join('');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${rx} ${ry} ${rw} ${rh}" width="${pw}" height="${ph}"` +
    ` color="${ctx.opts.currentColor}">${defs}<g${inherited}>${text}</g></svg>`;
  const href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const toLocal = invert(cm);
  if (!toLocal) return [];
  const f = imageFill(href, 'none', rw, rh, [rw, 0, 0, rh, rx, ry], toLocal);
  if (!f) return [];
  const tris = mapTris([rx, ry, rx + rw, ry, rx + rw, ry + rh, rx, ry, rx + rw, ry + rh, rx, ry + rh], cm);
  return [{ id, path: [], tris, color: [1, 1, 1, 1], fill: f, mode: PAINT.plain }];
}

/** How a layer's background blur or glass is drawn by the card (see Backdrop). */
function backdropOf(ctx: Ctx, look: NonNullable<ReturnType<typeof backdropLook>>, box: Area): Backdrop {
  const { doc } = ctx;
  const fill = frameFillOf(doc);
  const c = fill && /^#/.test(fill) ? ctx.opts.color(fill) : null;
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const out: Backdrop = {
    r: look.r,
    fill: c ? [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]] : null,
    board: [vx, vy, vx + vw, vy + vh],
  };
  if (look.to !== undefined) {
    out.to = look.to;
    out.line = lineOf(look);
  }
  if (look.glass) {
    const g = look.glass;
    const [w, h] = [box[2] - box[0], box[3] - box[1]];
    out.glass = {
      bend: (g.refraction / 100) * 0.45,
      split: (g.dispersion / 100) * 0.06,
      deep: (Math.min(w, h) / 2) * Math.max(0.02, (g.depth / 100) * 0.8),
    };
  }
  return out;
}

/**
 * A glass's light: a white line along the edge that faces it (fading round to a little opposite), inside the
 * shape; sharp, and a wider softer one under it.
 */
function glassLight(
  ctx: Ctx,
  n: SvgNode,
  style: Style,
  cm: Matrix,
  g: { angle: number; light: number; depth: number },
  box: Area,
  id: number,
  place: Pick<FxLayer, 'unit' | 'lin' | 'm'>,
): ScenePaint[] {
  if (!(g.light > 0)) return [];
  const { doc, opts } = ctx;
  const toLocal = invert(cm);
  if (!toLocal) return [];
  // The box in the layer's own units (the paints' box is in the drawing's).
  const corners = [
    [box[0], box[1]],
    [box[2], box[1]],
    [box[0], box[3]],
    [box[2], box[3]],
  ].map(([x, y]) => [toLocal[0] * x + toLocal[2] * y + toLocal[4], toLocal[1] * x + toLocal[3] * y + toLocal[5]]);
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const [w, h] = [x1 - x0, y1 - y0];
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const deep = (Math.min(w, h) / 2) * Math.max(0.02, (g.depth / 100) * 0.8);
  const rad = (g.angle * Math.PI) / 180;
  const [dx, dy] = [Math.sin(rad), -Math.cos(rad)];
  const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
  const s = g.light / 100;
  const [gx1, gy1, gx2, gy2] = [cx + dx * half, cy + dy * half, cx - dx * half, cy - dy * half];
  const vx = gx2 - gx1;
  const vy = gy2 - gy1;
  const vv = vx * vx + vy * vy;
  const space: Matrix = vv < 1e-18 ? [0, 0, 0, 0, 1, 0] : [vx / vv, 0, vy / vv, 0, -(gx1 * vx + gy1 * vy) / vv, 0];
  const stops = [
    [0, s],
    [0.35, s * 0.25],
    [0.65, s * 0.1],
    [1, s * 0.7],
  ].map(([offset, a]) => ({ offset, color: [1, 1, 1, a] as Rgba }));
  const fill: PaintFill = { kind: 'linear', stops, spread: 0, m: multiply(space, toLocal), key: `glass|${id}|${stops.map((t) => t.color[3]).join(',')}` };
  const tol = opts.tol;
  const line = (width: number): ScenePaint[] => {
    const out: ScenePaint[] = [];
    const ids = SHAPE_TAGS.has(n.tag) ? [n.id] : shapesWithin(doc, n);
    for (const sid of ids) {
      const sh = doc.nodes[sid];
      if (attr(sh, 'visibility') === 'hidden' || attr(sh, 'display') === 'none' || sh.tag === 'image') continue;
      const d = shapeToPathData(sh);
      if (!d) continue;
      // The shape's own place within the layer (the layer's is `cm`).
      let sm: Matrix = IDENTITY;
      for (let k: SvgNode | null = sh; k && k !== n; k = k.parent === null ? null : doc.nodes[k.parent]) {
        const t = attr(k, 'transform');
        if (t) sm = multiply(parseTransform(t), sm);
      }
      const M = multiply(cm, sm);
      const contours = flatten(d, tol);
      const anchors: number[] = [];
      // The line sits on the edge, half of it inside: the inside half is what shows (SVG cuts the other away).
      const tris = strokeTriangles(contours, { width, join: 'round', cap: 'butt', miterLimit: 4 }, tol, anchors);
      if (!tris.length) continue;
      const placed = mapTris(tris, M);
      const windings = stencilFill(contours, M);
      out.push({
        id,
        path: [],
        tris: placed,
        anchors: mapTris(anchors, M),
        color: [1, 1, 1, 1],
        fill,
        mode: PAINT.inside,
        cover: windings.tris,
        extra: quadRound(placed, windings.cover),
        rule: (attr(sh, 'fill-rule') ?? style['fill-rule']) === 'evenodd' ? 'evenodd' : 'nonzero',
      });
    }
    return out;
  };
  const soft: FxLayer = { id: -(id + 1) * 64 - 33, effects: [{ kind: 'blur', r: deep * 0.18 }], opacity: 0.6, ...place };
  return [...line(deep * 0.45).map((p) => ({ ...p, fx: [soft] })), ...line(Math.max(deep * 0.09, Math.min(w, h) * 0.012))];
}

/** A whole layer as the browser's picture of it, over where its shapes are (and their strokes and effects round them). */
function layerPicture(ctx: Ctx, child: SvgNode, base: Style, rootM: Matrix): ScenePaint[] {
  const vb = viewBoxOf(ctx.doc);
  const shapes = shapesWithin(ctx.doc, child);
  const b = shapes.length ? selectionBounds(ctx.doc, shapes) : null;
  const box: [number, number, number, number] = b ? [b[0], b[1], b[2], b[3]] : [vb[0], vb[1], vb[0] + vb[2], vb[1] + vb[3]];
  const reach = Math.max(...shapes.map((id) => strokeReach(ctx.doc, ctx.doc.nodes[id])), 0) + Math.max(box[2] - box[0], box[3] - box[1]) * 0.25 + 1;
  const own = Object.fromEntries(cleanAttrs(child));
  const op = own.opacity !== undefined ? Math.max(0, Math.min(1, parseFloat(own.opacity))) : 1;
  const alpha = Number.isFinite(op) ? op : 1;
  const m = own.transform ? multiply(rootM, parseTransform(own.transform)) : rootM;
  if (alpha <= 0) return [];
  return flatPaints(ctx, child, base, m, own, child.id, [box[0] - reach, box[1] - reach, box[2] - box[0] + 2 * reach, box[3] - box[1] + 2 * reach]).map(
    (p) => ({
      ...p,
      color: [alpha, alpha, alpha, alpha] as Rgba,
      id: child.id,
      path: [child.id],
    }),
  );
}

/** Drawn pieces (a set's box) as paints, in the drawing's units: parsed as a drawing of their own, in the same view. */
function piecePaints(ctx: Ctx, pieces: { tag: string; attrs: [string, string][]; kids: unknown[] }[]): ScenePaint[] {
  if (!pieces.length) return [];
  const vb = attr(ctx.doc.root!, 'viewBox');
  const mini = parseSvg(
    `<svg xmlns="http://www.w3.org/2000/svg"${vb ? ` viewBox="${vb}"` : ''}>${pieces.map((p) => pieceText(p as Parameters<typeof pieceText>[0])).join('')}</svg>`,
  );
  const setup = rootSetup(mini, ctx.opts);
  if ('reason' in setup || !mini.root) return [];
  return mini.root.children
    .map((k) => mini.nodes[k])
    .filter((k) => k.tag === 'g' || SHAPE_TAGS.has(k.tag))
    .flatMap((k) => layerPaints(setup.ctx, k, setup.base, setup.rootM, 1, []))
    .map((p) => ({ ...p, id: -1, path: [] }));
}

/** A picture laid over `area` (drawing units: x, y, width, height), pixel for pixel when `sharp` (the pixel preview). */
export function picturePaint(href: string, area: [number, number, number, number], sharp: boolean): ScenePaint | null {
  const [x, y, w, h] = area;
  const f = imageFill(href, 'none', w, h, [w, 0, 0, h, x, y], IDENTITY);
  if (!f || f.kind !== 'image') return null;
  return {
    id: -1,
    path: [],
    tris: new Float32Array([x, y, x + w, y, x + w, y + h, x, y, x + w, y + h, x, y + h]),
    color: [1, 1, 1, 1],
    fill: sharp ? { ...f, sharp: true } : f,
    mode: PAINT.plain,
  };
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

/**
 * A shape's paints. `geom` draws other path data in its place (one colour's letters of a text), with the paints
 * sized to `boxD` (the whole text's outline) so a gradient still spreads over them all.
 */
function shapePaints(ctx: Ctx, n: SvgNode, style: Style, m: Matrix, alpha: number, geom?: { d: string; boxD?: string }): Omit<ScenePaint, 'path' | 'id'>[] {
  if (ctx.opts.outline) {
    // Outline view: a one-pixel line of the ink round every shape (pictures stay as they are; text has no outline yet).
    if (n.tag === 'text') return [];
    if (n.tag !== 'image')
      style = {
        ...style,
        visibility: 'visible',
        fill: 'none',
        stroke: ctx.opts.outline,
        'stroke-width': '1',
        'stroke-opacity': '1',
        'stroke-dasharray': 'none',
        'vector-effect': 'non-scaling-stroke',
      };
  }
  if ((style.visibility ?? 'visible') !== 'visible') return [];
  // Text that is still text (not yet outlines), and a shape with a paint the card has no colour for (a repeating
  // pattern, a CSS variable…): drawn once by the browser, as a picture in its place.
  if (n.tag === 'text') return shapePicture(ctx, n, style, m, alpha);
  if (n.tag === 'image') return imagePaints(n, m, alpha);
  try {
    return shapeDrawn(ctx, n, style, m, alpha, geom);
  } catch (e) {
    if (e instanceof NotDrawn && PICTURED.has(e.why)) return shapePicture(ctx, n, style, m, alpha);
    throw e;
  }
}

/** Why a shape's paint can't be made on the card, when the browser's picture of the shape stands in for it. */
const PICTURED = new Set(['pattern', 'pattern picture', 'picture fit', 'unreadable colour', 'stop colour']);

/** A shape as the browser draws it, in a picture over its box (and its stroke's reach); see flatPaints. */
function shapePicture(ctx: Ctx, n: SvgNode, style: Style, m: Matrix, alpha: number): Omit<ScenePaint, 'path' | 'id'>[] {
  // (Text has no outline to measure yet: its picture covers the drawing, and half as much again round it.)
  const vb = viewBoxOf(ctx.doc);
  const b = n.tag === 'text' ? [vb[0] - vb[2] / 2, vb[1] - vb[3] / 2, vb[0] + vb[2] * 1.5, vb[1] + vb[3] * 1.5] : shapeBounds(n);
  if (!b || alpha <= 0) return [];
  const reach = (n.tag === 'text' ? 0 : strokeReach(ctx.doc, n)) + 1;
  const own = Object.fromEntries(cleanAttrs(n));
  const pic = flatPaints(ctx, n, style, m, own, n.id, [b[0] - reach, b[1] - reach, b[2] - b[0] + 2 * reach, b[3] - b[1] + 2 * reach]);
  return pic.map((p) => ({ ...p, color: [alpha, alpha, alpha, alpha] as Rgba }));
}

function shapeDrawn(ctx: Ctx, n: SvgNode, style: Style, m: Matrix, alpha: number, geom?: { d: string; boxD?: string }): Omit<ScenePaint, 'path' | 'id'>[] {
  const { doc, opts } = ctx;
  const fill = style.fill ?? '#000';
  const stroke = style.stroke ?? 'none';
  let sw = parseFloat(style['stroke-width'] ?? '1');
  // A stroke that keeps its width on screen: as wide in the drawing's units as the zoom (and its place) makes it.
  if (style['vector-effect'] === 'non-scaling-stroke') sw /= (opts.zoom ?? 1) * (Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1);
  // A line has no inside to fill; every other shape fills as if closed, as in SVG.
  const hasFill = fill !== 'none' && n.tag !== 'line';
  const hasStroke = stroke !== 'none' && sw > 0;
  if (!hasFill && !hasStroke) return [];
  const tolHere = opts.near && opts.farTol && opts.farTol > opts.tol && !isNear(n, doc, m, sw, opts.near) ? opts.farTol : opts.tol;
  const key = `${n.id}|${doc.source.slice(n.start, n.end)}|${JSON.stringify(style)}|${m.join(',')}|${alpha}|${opts.flat ? 'f' : ''}${tolHere}|${opts.currentColor}|${paintSource(doc, hasFill ? fill : undefined)}|${paintSource(doc, hasStroke ? stroke : undefined)}|${geom ? `${geom.d}|${geom.boxD}` : ''}|${style['vector-effect'] === 'non-scaling-stroke' ? (opts.zoom ?? 1) : ''}`;
  const known = cut.get(key);
  if (known) return known;
  const d = geom ? geom.d : n.tag === 'path' ? (cleanAttrs(n).find(([k]) => k === 'd')?.[1] ?? '') : shapeToPathData(n);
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
  const box = boxOf(geom?.boxD ? flatten(geom.boxD, tol) : contours);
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
      else if (tris === null) {
        const flat = opts.flat ? bandTriangles(contours, rule, m) : null;
        out.push(
          flat ? { tris: flat, ...p, mode: PAINT.plain } : { ...stencilFill(contours, m), ...p, mode: rule === 'evenodd' ? PAINT.evenodd : PAINT.nonzero },
        );
      }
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
      // A see-through stroke (or one with a paint that may be) takes each pixel once where its pieces overlap.
      const seeThrough = p.color[3] < 0.999 || !!p.fill;
      const styled = geom || opts.outline ? null : styledStroke(n, sw);
      const dash = dashesOf(style['stroke-dasharray'], style['stroke-dashoffset']);
      if (styled && styled.filled) {
        // A brush, or a width per side: the band it covers, filled with the stroke's paint.
        const sc = flatten(styled.d, tol);
        const tris = fillTriangles(sc, 'nonzero');
        if (tris?.length) out.push({ tris: mapTris(tris, m), ...p, mode: PAINT.plain });
        else if (tris === null) {
          const flat = opts.flat ? bandTriangles(sc, 'nonzero', m) : null;
          out.push(flat ? { tris: flat, ...p, mode: PAINT.plain } : { ...stencilFill(sc, m), ...p, mode: PAINT.nonzero });
        }
      } else if (styled) {
        // A dynamic line: an ordinary stroke along its wobbly path.
        const sc = dash ? dashed(flatten(styled.d, tol / 16), dash.dashes, dash.offset) : flatten(styled.d, tol);
        const anchors: number[] = [];
        const tris = strokeTriangles(sc, st, tol, anchors);
        if (tris.length) out.push({ tris: mapTris(tris, m), anchors: mapTris(anchors, m), ...p, mode: seeThrough ? PAINT.once : PAINT.plain });
      } else {
        const side = geom || opts.outline ? null : sideOf(doc, n);
        // Dashes are measured along the curve: a finer cut, so their places don't drift along a long outline, and
        // from where the browser starts the outline (a circle's at its right, going clockwise).
        const sc = dash ? dashed(flatten(dashPath(n, d), tol / 16), dash.dashes, dash.offset) : contours;
        const anchors: number[] = [];
        if (side) {
          // Inside or outside: twice as wide, kept to its side by the shape's windings (see artLayer's PAINT).
          const tris = strokeTriangles(sc, { ...st, width: sw * 2 }, tol, anchors);
          if (tris.length) {
            const placed = mapTris(tris, m);
            const windings = stencilFill(contours, m);
            out.push({
              tris: placed,
              anchors: mapTris(anchors, m),
              ...p,
              mode: side === 'inside' ? PAINT.inside : PAINT.outside,
              cover: windings.tris,
              extra: quadRound(placed, windings.cover),
              rule: style['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero',
            });
          }
        } else {
          const tris = strokeTriangles(sc, st, tol, anchors);
          if (tris.length) out.push({ tris: mapTris(tris, m), anchors: mapTris(anchors, m), ...p, mode: seeThrough ? PAINT.once : PAINT.plain });
        }
      }
    }
  }
  cut.set(key, out);
  return out;
}

/** The outline a shape's dashes run along: SVG's equivalent path for a circle or ellipse, else the drawn one. */
function dashPath(n: SvgNode, d: string): string {
  if (n.tag !== 'circle' && n.tag !== 'ellipse') return d;
  const v = (k: string) => parseFloat(attr(n, k) ?? '0') || 0;
  const [cx, cy] = [v('cx'), v('cy')];
  const rx = n.tag === 'circle' ? v('r') : v('rx');
  const ry = n.tag === 'circle' ? v('r') : v('ry');
  // (A pie or ring drawn from it keeps its own path.)
  if (!(rx > 0 && ry > 0) || !d.startsWith(`M${cx - rx}`)) return d;
  const a = `A${rx} ${ry} 0 0 1 `;
  return `M${cx + rx} ${cy}${a}${cx} ${cy + ry}${a}${cx - rx} ${cy}${a}${cx} ${cy - ry}${a}${cx + rx} ${cy}Z`;
}

/** SVG's dash pattern as on/off lengths (an even count) and its offset; null when the stroke isn't dashed. */
function dashesOf(array: string | undefined, offset: string | undefined): { dashes: number[]; offset: number } | null {
  if (!array || array.trim() === 'none') return null;
  const list = array
    .trim()
    .split(/[\s,]+/)
    .map((v) => parseFloat(v));
  if (!list.length || list.some((v) => !Number.isFinite(v) || v < 0) || !list.some((v) => v > 0)) return null;
  const dashes = list.length % 2 ? [...list, ...list] : list;
  const o = parseFloat(offset ?? '0');
  return { dashes, offset: Number.isFinite(o) ? o : 0 };
}

/** The box round some triangles (and more), as two triangles. */
function quadRound(...sets: Float32Array[]): Float32Array {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const t of sets)
    for (let i = 0; i < t.length; i += 2) {
      if (t[i] < x0) x0 = t[i];
      if (t[i] > x1) x1 = t[i];
      if (t[i + 1] < y0) y0 = t[i + 1];
      if (t[i + 1] > y1) y1 = t[i + 1];
    }
  return new Float32Array([x0, y0, x1, y0, x1, y1, x0, y0, x1, y1, x0, y1]);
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
