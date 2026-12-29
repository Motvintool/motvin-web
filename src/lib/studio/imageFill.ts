import { fillLayers, stackStroke } from './fills';
import { fmt } from './pathData';
import { imageAngle, shapeBounds } from './shapes';
import { strokeReach } from './strokeSide';
import { BRUSH_ATTR } from './strokeStyle';
import {
  appendToRootEdit,
  applyEdits,
  attr,
  escapeAttr,
  gradientRef,
  inherited,
  num,
  paintAttrOf,
  parseSvg,
  removeNodeEdit,
  setAttrEdit,
  SAFE_IMAGE_HREF,
  SHAPE_TAGS,
  type SvgDoc,
  type SvgNode,
  type TextEdit,
} from './svgDoc';

/**
 * Image fills, like Figma's: a picture is a fill on a shape (a dropped picture is a rectangle filled with it), so it
 * takes a corner radius, a stroke and effects like any shape, and can fill a circle or a path.
 *
 * The shape's fill points at a pattern (`mvs-img-N`) in the file's <defs> holding one <image> at the picture's own
 * pixel size. How it sits in the shape (Figma's Fill, Fit, Crop, Tile, plus Stretch) is the pattern's viewBox and
 * preserveAspectRatio; the mode itself is kept on the pattern as `data-mvs-mode` (editor-only). Adjustments
 * (exposure, contrast, …) are a filter (`mvs-adj-N`) on the image, their values kept on it as `data-mvs-adjust`.
 */

export const IMAGE_PREFIX = 'mvs-img-';
const ADJUST_PREFIX = 'mvs-adj-';

export type ImageMode = 'fill' | 'fit' | 'crop' | 'tile' | 'stretch';
export const IMAGE_MODES: ImageMode[] = ['fill', 'fit', 'crop', 'tile', 'stretch'];

export const ADJUST_KEYS = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows'] as const;
export type AdjustKey = (typeof ADJUST_KEYS)[number];
/** Each from -100 to 100; 0 leaves the picture as it is. */
export type ImageAdjust = Record<AdjustKey, number>;
export const NO_ADJUST: ImageAdjust = { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0 };

export type Crop = [number, number, number, number];

export type ImageFill = {
  pattern: SvgNode;
  image: SvgNode;
  href: string;
  /** The picture's own size, in pixels, as turned (see `turn`). */
  w: number;
  h: number;
  /** Quarter turns of the picture inside its shape (Figma's rotate 90°): 0–3. */
  turn: number;
  /** The picture's own opacity (Figma's image fill opacity), 0–1. */
  opacity: number;
  mode: ImageMode;
  /** The part of the picture shown, in its pixels (crop mode). */
  crop: Crop;
  /** Tile size against the picture's own (tile mode). */
  scale: number;
  adjust: ImageAdjust;
};

export const isImageFillRef = (value: string | undefined) => !!gradientRef(value)?.startsWith(IMAGE_PREFIX);

/** The image fill a shape's fill points at, or null. */
export function imageFillOf(doc: SvgDoc, node: SvgNode | undefined): ImageFill | null {
  const ref = gradientRef(node ? attr(node, paintAttrOf(node)) : undefined);
  if (!ref?.startsWith(IMAGE_PREFIX)) return null;
  const pattern = doc.nodes.find((n) => n.tag === 'pattern' && attr(n, 'id') === ref);
  const image = pattern?.children.map((c) => doc.nodes[c]).find((c) => c.tag === 'image');
  if (!pattern || !image) return null;
  const nw = num(image, 'width', 1) || 1;
  const nh = num(image, 'height', 1) || 1;
  const turn = (((Math.round(Number(attr(pattern, 'data-mvs-turn') ?? 0)) || 0) % 4) + 4) % 4;
  const [w, h] = turn % 2 ? [nh, nw] : [nw, nh];
  const op = parseFloat(attr(image, 'opacity') ?? '1');
  const opacity = Number.isFinite(op) ? Math.max(0, Math.min(1, op)) : 1;
  const mode = (IMAGE_MODES as string[]).includes(attr(pattern, 'data-mvs-mode') ?? '') ? (attr(pattern, 'data-mvs-mode') as ImageMode) : 'fill';
  const vb = (attr(pattern, 'viewBox') ?? '').split(/[\s,]+/).map(Number);
  const crop: Crop = mode === 'crop' && vb.length === 4 && vb.every(Number.isFinite) ? [vb[0], vb[1], vb[2], vb[3]] : [0, 0, w, h];
  const scale = mode === 'tile' ? num(pattern, 'width', w) / w || 1 : 1;
  const raw = (attr(image, 'data-mvs-adjust') ?? '').split(',').map(Number);
  const adjust = { ...NO_ADJUST };
  ADJUST_KEYS.forEach((k, i) => {
    if (Number.isFinite(raw[i])) adjust[k] = Math.max(-100, Math.min(100, raw[i]));
  });
  return { pattern, image, href: attr(image, 'href') ?? '', w, h, turn, opacity, mode, crop, scale, adjust };
}

/** Every image fill in a file, by the shape that shows it. */
export function imageFills(doc: SvgDoc): { node: SvgNode; fill: ImageFill }[] {
  return doc.shapes.flatMap((node) => {
    const fill = imageFillOf(doc, node);
    return fill ? [{ node, fill }] : [];
  });
}

const P = (n: number) => fmt(n, 3);
const hasAdjust = (a: ImageAdjust) => ADJUST_KEYS.some((k) => a[k] !== 0);

/** `w`, `h`: the picture's size as turned. */
type FillSpec = { href: string; w: number; h: number; turn: number; opacity: number; mode: ImageMode; crop: Crop; scale: number; adjust: ImageAdjust };

/** The box an image fill is laid into: a rectangle's own (unturned), else the shape's bounds. */
export function fillBox(node: SvgNode): [number, number, number, number] | null {
  // The artboard: its whole box.
  if (node.parent === null && node.tag === 'svg') {
    const v = (attr(node, 'viewBox') ?? '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    return v.length === 4 && v.every(Number.isFinite) ? [v[0], v[1], v[0] + v[2], v[1] + v[3]] : null;
  }
  if (node.tag === 'rect') {
    const x = num(node, 'x');
    const y = num(node, 'y');
    return [x, y, x + num(node, 'width'), y + num(node, 'height')];
  }
  return shapeBounds(node);
}

/** The box a shape's stroke covers: its own, grown by how far the stroke reaches past it. */
export function strokeBox(doc: SvgDoc, node: SvgNode): [number, number, number, number] | null {
  const b = fillBox(node);
  if (!b) return null;
  // (A brush strays further off its line.)
  const by = attr(node, BRUSH_ATTR) === undefined ? strokeReach(doc, node) : parseFloat(inherited(doc, node, 'stroke-width') ?? '1') * 1.5 || 0;
  return [b[0] - by, b[1] - by, b[2] + by, b[3] + by];
}

/** One picture into shapes' strokes (Figma's image stroke): each stroke becomes the picture. */
export function strokeWithImage(source: string, ids: number[], href: string, natural: { w: number; h: number }): string {
  let out = source;
  for (const id of ids) {
    out = stackStroke(out, id);
    const doc = parseSvg(out);
    const layer = fillLayers(doc, doc.nodes[id], 'stroke')?.[0];
    if (layer)
      out = imageFillOf(doc, doc.nodes[layer.id]) ? updateImageFill(out, layer.id, { href, ...natural }) : fillWithImage(out, [layer.id], href, natural);
  }
  return syncFillBoxes(out);
}

/** The picture turned a quarter at a time, inside its own box (top-left stays at 0,0). */
export function turnTransform(turn: number, nw: number, nh: number): string {
  if (turn === 1) return `translate(${P(nh)} 0) rotate(90)`;
  if (turn === 2) return `translate(${P(nw)} ${P(nh)}) rotate(180)`;
  if (turn === 3) return `translate(0 ${P(nw)}) rotate(270)`;
  return '';
}

/** The pattern (and its adjustments filter) for an image fill. `box` anchors tiles to the shape. */
/**
 * A turned picture made into a path (Flatten, a boolean): the picture is pinned where it was, at its angle, in the
 * file's own units, and follows the path's box from then on (see followPins). `at`: the path's box when pinned.
 */
export type Pin = { x: number; y: number; w: number; h: number; angle: number; at: [number, number, number, number] };

function readPin(pattern: SvgNode): Pin | null {
  const v = (attr(pattern, 'data-mvs-pin') ?? '').split(' ').map(Number);
  if (v.length !== 9 || !v.every(Number.isFinite)) return null;
  return { x: v[0], y: v[1], w: v[2], h: v[3], angle: v[4], at: [v[5], v[6], v[7], v[8]] };
}

function fillMarkup(id: string, spec: FillSpec, box: [number, number, number, number] | null, pin: Pin | null = null): string {
  const { href, w, h, turn, opacity, mode, crop, scale, adjust } = spec;
  const adj = hasAdjust(adjust);
  const filterId = ADJUST_PREFIX + id.slice(IMAGE_PREFIX.length);
  const [nw, nh] = turn % 2 ? [h, w] : [w, h];
  const t = turnTransform(turn, nw, nh);
  const img =
    `<image href="${escapeAttr(href)}" width="${P(nw)}" height="${P(nh)}"${t ? ` transform="${t}"` : ''}` +
    `${opacity < 1 ? ` opacity="${fmt(opacity, 3)}"` : ''}` +
    `${adj ? ` filter="url(#${filterId})" data-mvs-adjust="${ADJUST_KEYS.map((k) => adjust[k]).join(',')}"` : ''} />`;
  let head: string;
  if (pin && mode !== 'tile') {
    const vb = mode === 'crop' ? crop : [0, 0, w, h];
    const par = mode === 'fit' ? 'xMidYMid meet' : mode === 'fill' ? 'xMidYMid slice' : 'none';
    const pinText = [pin.x, pin.y, pin.w, pin.h, pin.angle, ...pin.at].map(P).join(' ');
    head =
      `patternUnits="userSpaceOnUse" x="${P(pin.x)}" y="${P(pin.y)}" width="${P(pin.w)}" height="${P(pin.h)}" viewBox="${vb.map(P).join(' ')}" ` +
      `preserveAspectRatio="${par}" patternTransform="rotate(${P(pin.angle)} ${P(pin.x + pin.w / 2)} ${P(pin.y + pin.h / 2)})" data-mvs-pin="${pinText}"`;
  } else if (mode === 'tile') {
    const [x, y] = box ?? [0, 0];
    head = `patternUnits="userSpaceOnUse" x="${P(x)}" y="${P(y)}" width="${P(w * scale)}" height="${P(h * scale)}" viewBox="0 0 ${P(w)} ${P(h)}"`;
  } else {
    const vb = mode === 'crop' ? crop : [0, 0, w, h];
    const par = mode === 'fit' ? 'xMidYMid meet' : mode === 'fill' ? 'xMidYMid slice' : 'none';
    head = `patternUnits="objectBoundingBox" width="1" height="1" viewBox="${vb.map(P).join(' ')}" preserveAspectRatio="${par}"`;
  }
  return `<pattern id="${id}" data-mvs-mode="${mode}"${turn ? ` data-mvs-turn="${turn}"` : ''} ${head}>${img}</pattern>${adj ? adjustFilter(filterId, adjust) : ''}`;
}

/* ------------------------------------------------------------- adjustments */

/**
 * Figma's image adjustments as one filter: exposure, contrast, highlights and shadows are a tone curve per channel,
 * saturation a saturate step, temperature and tint a warm/cool and green/magenta shift.
 */
function adjustFilter(id: string, a: ImageAdjust): string {
  const e = a.exposure / 100;
  const c = a.contrast / 100;
  const hi = a.highlights / 100;
  const sh = a.shadows / 100;
  const curve = Array.from({ length: 17 }, (_, i) => {
    let x = i / 16;
    x = x * Math.pow(2, e * 1.5);
    x = (x - 0.5) * (1 + c) + 0.5;
    x += hi * 0.35 * x * x;
    x += sh * 0.35 * (1 - x) * (1 - x);
    return Math.max(0, Math.min(1, x));
  })
    .map((v) => fmt(v, 4))
    .join(' ');
  const steps: string[] = [];
  if (e || c || hi || sh)
    steps.push(
      `<feComponentTransfer><feFuncR type="table" tableValues="${curve}" /><feFuncG type="table" tableValues="${curve}" /><feFuncB type="table" tableValues="${curve}" /></feComponentTransfer>`,
    );
  if (a.saturation) steps.push(`<feColorMatrix type="saturate" values="${fmt(1 + a.saturation / 100, 3)}" />`);
  if (a.temperature || a.tint) {
    const t = a.temperature / 100;
    const g = a.tint / 100;
    const r = 1 + t * 0.2;
    const gg = 1 - g * 0.15;
    const b = 1 - t * 0.2;
    steps.push(`<feColorMatrix type="matrix" values="${[r, 0, 0, 0, 0, 0, gg, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0].map((v) => fmt(v, 3)).join(' ')}" />`);
  }
  return `<filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1">${steps.join('')}</filter>`;
}

/* ------------------------------------------------------------------ writing */

/**
 * A new picture's id: random, so pictures in different artboards never share one (an instance carries its main's
 * picture into another artboard, which may hold pictures of its own).
 */
function freeId(doc: SvgDoc, taken: Set<string> = new Set()): string {
  const used = new Set(doc.nodes.map((n) => attr(n, 'id')).filter((v): v is string => !!v));
  for (;;) {
    const id = `${IMAGE_PREFIX}${Math.random().toString(36).slice(2, 8)}`;
    if (!used.has(id) && !taken.has(id)) return id;
  }
}

/** Puts markup in the <defs> at the very end of the file (made if needed), so no shape's id moves. */
function defsAtEnd(doc: SvgDoc, markup: string): TextEdit | null {
  const root = doc.root;
  if (!root) return null;
  const last = root.children.length ? doc.nodes[root.children[root.children.length - 1]] : null;
  if (last?.tag === 'defs' && !last.selfClosing && attr(last, 'data-mvs-made') === undefined)
    return { start: last.closeStart, end: last.closeStart, text: markup };
  return appendToRootEdit(doc, `<defs>${markup}</defs>`);
}

const newSpec = (href: string, w: number, h: number): FillSpec => ({
  href,
  w,
  h,
  turn: 0,
  opacity: 1,
  mode: 'fill',
  crop: [0, 0, w, h],
  scale: 1,
  adjust: { ...NO_ADJUST },
});

/**
 * A picture as a new layer, like Figma's dropped image: a rectangle `box` filled with it (Fill mode), named `name`.
 * Goes on top (before a trailing <defs>, so the new id is easy to find). Returns the rectangle's id.
 */
export function addImageRect(source: string, href: string, natural: { w: number; h: number }, box: [number, number, number, number], name?: string) {
  const doc = parseSvg(source);
  const root = doc.root;
  if (!root) return { source, select: [] as number[] };
  const id = freeId(doc);
  const [x, y, w, h] = box;
  const label = name ? ` data-name="${escapeAttr(name.slice(0, 80))}"` : '';
  const rect = `<rect x="${P(x)}" y="${P(y)}" width="${P(w)}" height="${P(h)}" fill="url(#${id})" stroke="none"${label} />`;
  const pattern = fillMarkup(id, newSpec(href, natural.w, natural.h), null);
  const last = root.children.length ? doc.nodes[root.children[root.children.length - 1]] : null;
  const edits: TextEdit[] =
    last?.tag === 'defs' && !last.selfClosing && attr(last, 'data-mvs-made') === undefined
      ? [
          { start: last.start, end: last.start, text: `${rect}\n  ` },
          { start: last.closeStart, end: last.closeStart, text: pattern },
        ]
      : [appendToRootEdit(doc, `${rect}\n  <defs>${pattern}</defs>`)!];
  const next = applyEdits(source, edits);
  const after = parseSvg(next);
  const made = after.shapes.find((n) => attr(n, 'fill') === `url(#${id})`);
  return { source: next, select: made ? [made.id] : [] };
}

/** Figma's image fill on shapes already there: each picked shape is filled with the picture (Fill mode). */
export function fillWithImage(source: string, ids: number[], href: string, natural: { w: number; h: number }): string {
  const doc = parseSvg(source);
  const shapes = ids.map((i) => doc.nodes[i]).filter((n) => n && ((SHAPE_TAGS.has(n.tag) && n.tag !== 'image') || n === doc.root));
  if (!shapes.length) return source;
  const taken = new Set<string>();
  const markup: string[] = [];
  const edits: TextEdit[] = [];
  for (const n of shapes) {
    const id = freeId(doc, taken);
    taken.add(id);
    markup.push(fillMarkup(id, newSpec(href, natural.w, natural.h), null));
    edits.push(setAttrEdit(n, paintAttrOf(n), `url(#${id})`));
    if (attr(n, 'fill-opacity') === '0') edits.push(setAttrEdit(n, 'fill-opacity', '1'));
  }
  const defs = defsAtEnd(doc, markup.join(''));
  if (defs) edits.push(defs);
  return applyEdits(source, edits);
}

/** `w`, `h` with `href`: a new picture's own size (it starts unturned). `turn`: quarter turns to set. */
export type ImageChange = Partial<Pick<FillSpec, 'href' | 'w' | 'h' | 'turn' | 'opacity' | 'mode' | 'crop' | 'scale' | 'adjust'>>;

/**
 * Changes one shape's image fill. A fill other shapes share too (after a duplicate) is copied first, so only this
 * shape changes, like Figma's.
 */
export function updateImageFill(source: string, shapeId: number, change: ImageChange, pinTo?: Pin | null): string {
  const doc = parseSvg(source);
  const node = doc.nodes[shapeId];
  const fill = imageFillOf(doc, node);
  if (!node || !fill) return source;
  const pin = pinTo === undefined ? readPin(fill.pattern) : pinTo;
  const spec: FillSpec = {
    href: fill.href,
    w: fill.w,
    h: fill.h,
    turn: fill.turn,
    opacity: fill.opacity,
    mode: fill.mode,
    crop: fill.crop,
    scale: fill.scale,
    adjust: fill.adjust,
    ...change,
  };
  if (change.href) {
    // A new picture starts unturned, at its own size.
    spec.turn = change.turn ?? 0;
    if (spec.turn % 2) [spec.w, spec.h] = [spec.h, spec.w];
  } else if (change.turn !== undefined) {
    spec.turn = ((change.turn % 4) + 4) % 4;
    if ((spec.turn - fill.turn) % 2) [spec.w, spec.h] = [fill.h, fill.w];
  }
  if ((change.href || change.turn !== undefined) && !change.crop) spec.crop = spec.mode === 'crop' ? coverCrop(spec.w, spec.h, node) : [0, 0, spec.w, spec.h];
  if (change.mode === 'crop' && !change.crop && fill.mode !== 'crop') spec.crop = coverCrop(spec.w, spec.h, node);
  const id = attr(fill.pattern, 'id')!;
  // An instance's picture is always its own copy once changed (an override, like Figma's): the main's stays as it is.
  const inInstance = (() => {
    for (let p = node.parent; p !== null; p = doc.nodes[p].parent) if (attr(doc.nodes[p], 'data-mvs-instance') !== undefined) return true;
    return false;
  })();
  const shared =
    inInstance || [...doc.shapes, ...(doc.root ? [doc.root] : [])].filter((s) => s.id !== node.id && attr(s, paintAttrOf(s)) === `url(#${id})`).length > 0;
  const box = fillBox(node);
  if (shared) {
    const fresh = freeId(doc);
    const edits: TextEdit[] = [setAttrEdit(node, paintAttrOf(node), `url(#${fresh})`)];
    const defs = defsAtEnd(doc, fillMarkup(fresh, spec, box, pin));
    if (defs) edits.push(defs);
    return applyEdits(source, edits);
  }
  const filter = doc.nodes.find((n) => n.tag === 'filter' && attr(n, 'id') === ADJUST_PREFIX + id.slice(IMAGE_PREFIX.length));
  const edits: TextEdit[] = [{ start: fill.pattern.start, end: fill.pattern.end, text: fillMarkup(id, spec, box, pin) }];
  if (filter) edits.push(removeNodeEdit(source, filter));
  return applyEdits(source, edits);
}

/** The part of the picture Fill mode shows in a shape: what Crop starts from. */
function coverCrop(w: number, h: number, node: SvgNode): Crop {
  const b = fillBox(node);
  if (!b) return [0, 0, w, h];
  const bw = b[2] - b[0] || 1;
  const bh = b[3] - b[1] || 1;
  const k = Math.max(bw / w, bh / h);
  const cw = bw / k;
  const ch = bh / k;
  return [(w - cw) / 2, (h - ch) / 2, cw, ch];
}

/**
 * Where the whole picture sits on the canvas for a shape box (in the shape's units), for crop mode: the shape is a
 * window onto it. Null when the mode shows the whole picture already.
 */
export function picturePlacement(fill: ImageFill, box: [number, number, number, number]): [number, number, number, number] {
  const [x0, y0, x1, y1] = box;
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (fill.mode === 'crop') {
    const [cx, cy, cw, ch] = fill.crop;
    const kx = bw / cw;
    const ky = bh / ch;
    return [x0 - cx * kx, y0 - cy * ky, fill.w * kx, fill.h * ky];
  }
  if (fill.mode === 'stretch' || fill.mode === 'tile') return [x0, y0, bw, bh];
  const k = fill.mode === 'fit' ? Math.min(bw / fill.w, bh / fill.h) : Math.max(bw / fill.w, bh / fill.h);
  return [x0 + (bw - fill.w * k) / 2, y0 + (bh - fill.h * k) / 2, fill.w * k, fill.h * k];
}

/** The crop that shows a fixed picture placement through a shape box: resizing the box while cropping, like Figma. */
export function cropFor(fill: ImageFill, box: [number, number, number, number], picture: [number, number, number, number]): Crop {
  const [px, py, pw, ph] = picture;
  const kx = fill.w / pw;
  const ky = fill.h / ph;
  return [(box[0] - px) * kx, (box[1] - py) * ky, (box[2] - box[0]) * kx, (box[3] - box[1]) * ky];
}

/**
 * Tiles stay with their shape when it moves: each tile pattern's origin is put back on its shape's corner.
 * Runs with every edit; returns the source unchanged when nothing moved.
 */
export function anchorTiles(source: string): string {
  if (!source.includes('data-mvs-mode="tile"')) return source;
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const { node, fill } of imageFills(doc)) {
    if (fill.mode !== 'tile') continue;
    const b = fillBox(node);
    if (!b) continue;
    if (Math.abs(num(fill.pattern, 'x') - b[0]) > 1e-3) edits.push(setAttrEdit(fill.pattern, 'x', P(b[0])));
    if (Math.abs(num(fill.pattern, 'y') - b[1]) > 1e-3) edits.push(setAttrEdit(fill.pattern, 'y', P(b[1])));
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/**
 * The patterns and filters the given shapes' image fills need, as markup (for copying a picture layer out of the
 * file: a fill pointing at nothing would paste empty).
 */
export function imageDefsFor(source: string, doc: SvgDoc, nodes: SvgNode[]): string {
  const ids = new Set<string>();
  const walk = (n: SvgNode) => {
    const ref = gradientRef(attr(n, 'fill'));
    if (ref?.startsWith(IMAGE_PREFIX)) ids.add(ref);
    n.children.forEach((c) => walk(doc.nodes[c]));
  };
  nodes.forEach(walk);
  const out: string[] = [];
  for (const id of ids) {
    const p = doc.nodes.find((n) => n.tag === 'pattern' && attr(n, 'id') === id);
    if (p) out.push(source.slice(p.start, p.end));
    const f = doc.nodes.find((n) => n.tag === 'filter' && attr(n, 'id') === ADJUST_PREFIX + id.slice(IMAGE_PREFIX.length));
    if (f) out.push(source.slice(f.start, f.end));
  }
  return out.join('');
}

/**
 * Pasting picture layers: their patterns come along under fresh ids (so they never clash with the file's own),
 * and the pasted markup is pointed at them. Returns the markup and the defs to add.
 */
export function rekeyImageDefs(target: SvgDoc, markup: string, defs: string): { markup: string; defs: string } {
  const ids = [...new Set([...defs.matchAll(/<pattern\b[^>]*\bid="(mvs-img-[\w-]+)"/g)].map((m) => m[1]))];
  if (!ids.length) return { markup, defs };
  const taken = new Set<string>();
  let m = markup;
  let d = defs;
  for (const old of ids) {
    const fresh = freeId(target, taken);
    taken.add(fresh);
    const oldAdj = ADJUST_PREFIX + old.slice(IMAGE_PREFIX.length);
    const newAdj = ADJUST_PREFIX + fresh.slice(IMAGE_PREFIX.length);
    const swap = (s: string) =>
      s
        .split(`#${old})`)
        .join(`#${fresh}__)`)
        .split(`"${old}"`)
        .join(`"${fresh}__"`)
        .split(`#${oldAdj})`)
        .join(`#${newAdj}__)`)
        .split(`"${oldAdj}"`)
        .join(`"${newAdj}__"`);
    m = swap(m);
    d = swap(d);
  }
  return { markup: m.split('__)').join(')').split('__"').join('"'), defs: d.split('__)').join(')').split('__"').join('"') };
}

/**
 * Picture layers made before image fills (a bare <image>) become rectangles filled with their picture, so they get
 * the image card, radius and stroke. Their picture is taken to be the box's shape (how they were placed).
 */
export function upgradeImageLayers(source: string): string {
  if (!/<image\b/.test(source)) return source;
  const doc = parseSvg(source);
  const inDefs = (n: SvgNode) => {
    for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (doc.nodes[p].tag === 'pattern' || doc.nodes[p].tag === 'defs') return true;
    return false;
  };
  const old = doc.nodes.filter((n) => n.tag === 'image' && !inDefs(n) && SAFE_IMAGE_HREF.test(attr(n, 'href') ?? ''));
  if (!old.length) return source;
  const taken = new Set<string>();
  const edits: TextEdit[] = [];
  const defs: string[] = [];
  for (const n of old) {
    const id = freeId(doc, taken);
    taken.add(id);
    const [w, h] = [num(n, 'width'), num(n, 'height')];
    const par = attr(n, 'preserveAspectRatio') ?? 'xMidYMid slice';
    const mode: ImageMode = par === 'none' ? 'stretch' : par.endsWith('meet') ? 'fit' : 'fill';
    const keep = n.attrs.filter((a) => !['href', 'preserveAspectRatio', 'fill'].includes(a.name)).map((a) => source.slice(a.start, a.end));
    edits.push({ start: n.start, end: n.end, text: `<rect ${keep.join(' ')} fill="url(#${id})" />` });
    defs.push(fillMarkup(id, { ...newSpec(attr(n, 'href')!, w || 1, h || 1), mode }, null));
  }
  const d = defsAtEnd(doc, defs.join(''));
  if (d) edits.push(d);
  return applyEdits(source, edits);
}

/**
 * A picture in a shape's fill stack (Figma's several fills, a colour over a picture): the stack's pattern is laid out
 * in the shape's own units at its box, so each picture layer gets a real-size box to fit its picture into (in the
 * usual 1×1 stack it would come out stretched). Kept on the shape's box as it moves or resizes; runs with every edit.
 */
export function syncFillBoxes(source: string): string {
  if (!/mvs-(?:fills|strokes)-/.test(source)) return source;
  const strokes = source.includes('mvs-strokes-');
  if (!strokes && !source.includes(IMAGE_PREFIX)) return source;
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  /** Where each stack already sits, and the copies made for shapes that share one but are elsewhere (a duplicate). */
  const sits = new Map<number, string>();
  const copies = new Map<string, string>();
  const taken = new Set(doc.nodes.map((n) => attr(n, 'id')));
  const made: string[] = [];
  const settle = (shape: SvgNode, key: string, prefix: string, b: [number, number, number, number] | null) => {
    const ref = gradientRef(attr(shape, key));
    if (!b || !ref?.startsWith(prefix)) return;
    const p = doc.nodes.find((n) => n.tag === 'pattern' && attr(n, 'id') === ref);
    if (!p) return;
    const rects = p.children.map((c) => doc.nodes[c]).filter((c) => c.tag === 'rect');
    // (A gradient in a stack of strokes runs over the shape too, not over the room round the artwork.)
    const needs = (v: string | undefined) => isImageFillRef(v) || (prefix === 'mvs-strokes-' && !!v?.includes('url(#'));
    if (attr(p, 'data-mvs-box') === undefined && !rects.some((r) => needs(attr(r, 'fill')))) return;
    const [x, y, w, h] = [b[0], b[1], Math.max(b[2] - b[0], 1e-3), Math.max(b[3] - b[1], 1e-3)];
    const geo = { x: P(x), y: P(y), width: P(w), height: P(h) };
    // A pattern's drawing is placed from its own corner: the layers sit at 0,0 inside it.
    const inner = { x: '0', y: '0', width: P(w), height: P(h) };
    const fits = (n: SvgNode, g: Record<string, string> = geo) => Object.entries(g).every(([k, v]) => attr(n, k) === v);
    const open = (id: string) =>
      `<pattern id="${id}" data-mvs-box="1" patternUnits="userSpaceOnUse" x="${geo.x}" y="${geo.y}" width="${geo.width}" height="${geo.height}">`;
    const rect = (r: SvgNode) => {
      const keep = r.attrs.filter((a) => !(a.name in geo)).map((a) => source.slice(a.start, a.end));
      return `<rect x="0" y="0" width="${inner.width}" height="${inner.height}" ${keep.join(' ')} />`;
    };
    const where = Object.values(geo).join(' ');
    const at = sits.get(p.id);
    if (at !== undefined && at !== where) {
      const same = `${p.id}|${where}`;
      let id = copies.get(same);
      if (!id) {
        let k = 1;
        while (taken.has(`${prefix}${k}`)) k++;
        id = `${prefix}${k}`;
        taken.add(id);
        copies.set(same, id);
        made.push(`${open(id)}${rects.map(rect).join('')}</pattern>`);
      }
      edits.push(setAttrEdit(shape, key, `url(#${id})`));
      return;
    }
    if (at !== undefined) return;
    sits.set(p.id, where);
    if (!(attr(p, 'patternUnits') === 'userSpaceOnUse' && fits(p))) edits.push({ start: p.start, end: source.indexOf('>', p.start) + 1, text: open(ref) });
    for (const r of rects) if (!fits(r, inner)) edits.push({ start: r.start, end: r.end, text: rect(r) });
  };
  // (The artboard's own Fill can be a stack too.)
  for (const shape of [...doc.shapes, ...(doc.root ? [doc.root] : [])]) {
    settle(shape, paintAttrOf(shape), 'mvs-fills-', fillBox(shape));
    if (strokes && shape !== doc.root) settle(shape, 'stroke', 'mvs-strokes-', strokeBox(doc, shape));
  }
  if (made.length) {
    const defs = defsAtEnd(doc, made.join(''));
    if (defs) edits.push(defs);
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/**
 * Before turned picture rectangles become paths (Flatten, Convert to path, a boolean): each picture is pinned where
 * it shows, so the path keeps it at its angle instead of laying it upright in its box.
 */
export function pinTurnedPictures(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const picked = new Set<number>();
  const walk = (id: number) => {
    const n = doc.nodes[id];
    if (!n || picked.has(id)) return;
    picked.add(id);
    n.children.forEach(walk);
  };
  ids.forEach(walk);
  let out = source;
  for (const id of picked) {
    const n = doc.nodes[id];
    const angle = n?.tag === 'rect' ? imageAngle(n) : 0;
    if (!angle || !imageFillOf(doc, n)) continue;
    const at = shapeBounds(n);
    if (!at) continue;
    const [x, y, w, h] = [num(n, 'x'), num(n, 'y'), num(n, 'width'), num(n, 'height')];
    out = updateImageFill(out, id, {}, { x, y, w, h, angle, at });
  }
  return out;
}

/** Pinned pictures follow their path's box as it moves or resizes. Runs with every edit. */
export function followPins(source: string): string {
  if (!source.includes('data-mvs-pin')) return source;
  let out = source;
  const doc = parseSvg(source);
  for (const { node, fill } of imageFills(doc)) {
    const pin = readPin(fill.pattern);
    // Still a turned rectangle (being made into a path in this same edit): nothing to follow yet.
    if (!pin || (node.tag === 'rect' && imageAngle(node))) continue;
    const b = shapeBounds(node);
    if (!b || b.every((v, i) => Math.abs(v - pin.at[i]) < 1e-3)) continue;
    const [o0, o1, o2, o3] = pin.at;
    const sx = (b[2] - b[0]) / (o2 - o0 || 1);
    const sy = (b[3] - b[1]) / (o3 - o1 || 1);
    const mx = (v: number) => b[0] + (v - o0) * sx;
    const my = (v: number) => b[1] + (v - o1) * sy;
    out = updateImageFill(out, node.id, {}, { x: mx(pin.x), y: my(pin.y), w: pin.w * sx, h: pin.h * sy, angle: pin.angle, at: b });
  }
  return out;
}

/**
 * Pictures nothing shows any more (a fill switched to a colour, replaced, undone into) leave the file, with their
 * adjustment filters, so a dropped photo doesn't stay inside it.
 */
export function dropUnusedPictures(source: string): string {
  if (!source.includes(IMAGE_PREFIX)) return source;
  let out = source;
  for (let pass = 0; pass < 3; pass++) {
    const doc = parseSvg(out);
    const refs = new Set([...out.matchAll(/url\(#([\w-]+)\)/g)].map((m) => m[1]));
    // A definition's own reference (a picture's filter, inside its pattern) counts only while that pattern stays.
    const gone = doc.nodes.filter((n) => {
      const id = attr(n, 'id');
      if (!id || refs.has(id)) return false;
      return (n.tag === 'pattern' && id.startsWith(IMAGE_PREFIX)) || (n.tag === 'filter' && id.startsWith(ADJUST_PREFIX));
    });
    const live = gone.filter((n) => !gone.some((g) => g !== n && g.start <= n.start && n.end <= g.end));
    if (!live.length) break;
    out = applyEdits(
      out,
      live.map((n) => removeNodeEdit(out, n)),
    );
    // A filter used only by a pattern just removed goes on the next pass.
  }
  return out;
}

/**
 * Paste properties with a picture fill into an artboard without that picture: the picture comes along under a fresh
 * id. Gives the source with it added and the fill value to set (unchanged when the picture is already here).
 */
export function bringPictureFill(source: string, fill: string | null, defs: string): { source: string; fill: string | null } {
  const ref = gradientRef(fill ?? undefined);
  if (!ref?.startsWith(IMAGE_PREFIX) || !defs) return { source, fill };
  const doc = parseSvg(source);
  if (doc.nodes.some((n) => attr(n, 'id') === ref)) return { source, fill };
  const moved = rekeyImageDefs(doc, `fill="${fill}"`, defs);
  const edit = defsAtEnd(doc, moved.defs);
  return { source: edit ? applyEdits(source, [edit]) : source, fill: /fill="([^"]*)"/.exec(moved.markup)?.[1] ?? fill };
}
