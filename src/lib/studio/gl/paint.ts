/**
 * Paints other than a flat colour, for the GPU layer: linear and radial gradients, and pictures (the editor's picture
 * fill — a one-tile pattern holding one image — and image layers). Each becomes a matrix from the drawing's units to
 * the paint's own space, which the card works out per pixel:
 * - a linear gradient's space has its line along x, from 0 at the start to 1 at the end;
 * - a radial gradient's has its centre at 0,0 and its edge at distance 1;
 * - a picture's has its box from 0,0 to 1,1 (how the picture fits that box is the card's to work out, once it knows
 *   the picture's size).
 */
import { attr, cleanAttrs, type SvgDoc, type SvgNode } from '../svgDoc';
import { multiply, parseTransform, type Matrix } from '../transform';
import type { Rgba } from './scene';

export type GradientStop = { offset: number; color: Rgba };

export type PaintFill =
  | {
      kind: 'linear' | 'radial';
      /** Straight (not premultiplied) colours, offsets 0–1 in order. */
      stops: GradientStop[];
      /** pad, reflect or repeat past the ends. */
      spread: 0 | 1 | 2;
      /** Drawing units → the gradient's space. */
      m: Matrix;
      /** What the stops and spread are, for sharing one strip on the card. */
      key: string;
      /** A radial gradient's focal point and radius, in its space (the centre at 0, the edge at 1), when off the centre. */
      focal?: [number, number, number];
    }
  | {
      kind: 'image';
      href: string;
      /** Drawn pixel for pixel, never smoothed (the pixel preview). */
      sharp?: true;
      /** The picture's box in its own units (its fit is worked out in these). */
      boxW: number;
      boxH: number;
      /** none, or xMidYMid meet / slice. */
      fit: 'none' | 'meet' | 'slice';
      /** Drawing units → the box (0–1). */
      m: Matrix;
    };

/** Why a paint can't be drawn on the card, thrown while reading it (the layer then goes to the SVG). */
export class PaintUnsupported extends Error {}

export function invert(m: Matrix): Matrix | null {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** Ids of the elements a paint can point at, per parsed file. */
const byIdCache = new WeakMap<SvgDoc, Map<string, SvgNode>>();
function byId(doc: SvgDoc): Map<string, SvgNode> {
  let m = byIdCache.get(doc);
  if (!m) {
    m = new Map();
    for (const n of doc.nodes) {
      const id = attr(n, 'id');
      if (id !== undefined && !m.has(id)) m.set(id, n);
    }
    byIdCache.set(doc, m);
  }
  return m;
}

/** The element a `url(#id)` (or `#id` href) points at. */
export function refOf(doc: SvgDoc, value: string | undefined): SvgNode | null {
  const m = value?.trim().match(/^(?:url\(\s*['"]?#([^'")\s]+)['"]?\s*\)|#(.+))$/);
  const id = m?.[1] ?? m?.[2];
  return id ? (byId(doc).get(id) ?? null) : null;
}

const own = (n: SvgNode) => Object.fromEntries(cleanAttrs(n)) as Record<string, string>;

/** A gradient's attributes and stops, following its `href` chain (own values win, stops from the first that has any). */
function gradientOf(doc: SvgDoc, n: SvgNode): { attrs: Record<string, string>; stops: SvgNode[] } {
  const attrs: Record<string, string> = {};
  let stops: SvgNode[] | null = null;
  const seen = new Set<SvgNode>();
  for (let cur: SvgNode | null = n; cur && !seen.has(cur);) {
    seen.add(cur);
    const a = own(cur);
    for (const [k, v] of Object.entries(a)) if (attrs[k] === undefined) attrs[k] = v;
    const s = cur.children.map((id) => doc.nodes[id]).filter((c) => c.tag === 'stop');
    if (!stops && s.length) stops = s;
    const next = refOf(doc, a.href ?? a['xlink:href']);
    cur = next && (next.tag === 'linearGradient' || next.tag === 'radialGradient') ? next : null;
  }
  return { attrs, stops: stops ?? [] };
}

/** A length: a number, or a percentage of `whole` (in box units a percentage is a fraction of 1). */
function len(v: string | undefined, fallback: number, whole: number): number {
  if (v === undefined || v.trim() === '') return fallback;
  const t = v.trim();
  const n = parseFloat(t);
  if (!Number.isFinite(n)) return fallback;
  return t.endsWith('%') ? (n / 100) * whole : n;
}

/** A stop's colour as the browser reads it, and its offset (0–1, never before the one before it). */
function stopsOf(stops: SvgNode[], color: (css: string) => Rgba | null, currentColor: string): GradientStop[] {
  const out: GradientStop[] = [];
  let last = 0;
  for (const s of stops) {
    const a = own(s);
    const o = len(a.offset, 0, 1);
    const offset = Math.max(last, Math.min(1, Math.max(0, o)));
    last = offset;
    const css = a['stop-color'] ?? '#000';
    const c = color(css === 'currentColor' ? currentColor : css);
    if (!c) throw new PaintUnsupported('stop colour');
    const op = Math.max(0, Math.min(1, parseFloat(a['stop-opacity'] ?? '1')));
    out.push({ offset, color: [c[0], c[1], c[2], c[3] * (Number.isFinite(op) ? op : 1)] });
  }
  return out;
}

export type Box = { x: number; y: number; w: number; h: number };

/**
 * The paint a `url(#id)` fill or stroke points at, for a shape drawn by `m` (its units → the drawing's) whose
 * outline's box is `box` (its own units), in a drawing `view` wide and high. Null when it paints nothing (no stops,
 * a missing paint, a flat box with box units); throws PaintUnsupported for what the card can't draw.
 */
export function paintFill(
  doc: SvgDoc,
  ref: SvgNode,
  m: Matrix,
  box: Box,
  view: { w: number; h: number },
  color: (css: string) => Rgba | null,
  currentColor: string,
): PaintFill | null {
  const toLocal = invert(m);
  if (!toLocal) return null;
  if (ref.tag === 'linearGradient' || ref.tag === 'radialGradient') {
    const { attrs, stops } = gradientOf(doc, ref);
    const list = stopsOf(stops, color, currentColor);
    if (!list.length) return null;
    const userSpace = attrs.gradientUnits === 'userSpaceOnUse';
    if (!userSpace && (box.w <= 0 || box.h <= 0)) return null;
    const unit: Matrix = userSpace ? [1, 0, 0, 1, 0, 0] : [box.w, 0, 0, box.h, box.x, box.y];
    const g = multiply(unit, attrs.gradientTransform ? parseTransform(attrs.gradientTransform) : [1, 0, 0, 1, 0, 0]);
    const toGrad = invert(g);
    if (!toGrad) return null;
    const spread = attrs.spreadMethod === 'reflect' ? 1 : attrs.spreadMethod === 'repeat' ? 2 : 0;
    const W = userSpace ? view.w : 1;
    const H = userSpace ? view.h : 1;
    let space: Matrix;
    let focal: [number, number, number] | null = null;
    if (ref.tag === 'linearGradient') {
      const x1 = len(attrs.x1, 0, W);
      const y1 = len(attrs.y1, 0, H);
      const x2 = len(attrs.x2, W, W);
      const y2 = len(attrs.y2, 0, H);
      const vx = x2 - x1;
      const vy = y2 - y1;
      const vv = vx * vx + vy * vy;
      // No length: the last stop's colour all over (as SVG paints it).
      if (vv < 1e-18) space = [0, 0, 0, 0, 1, 0];
      else space = [vx / vv, 0, vy / vv, 0, -(x1 * vx + y1 * vy) / vv, 0];
    } else {
      const R = userSpace ? Math.sqrt((view.w * view.w + view.h * view.h) / 2) : 1;
      const cx = len(attrs.cx, 0.5 * W, W);
      const cy = len(attrs.cy, 0.5 * H, H);
      const r = len(attrs.r, 0.5 * R, R);
      const fx = len(attrs.fx, cx, W);
      const fy = len(attrs.fy, cy, H);
      const fr = len(attrs.fr, 0, R);
      if (r <= 0) space = [0, 0, 0, 0, 1, 0];
      else {
        space = [1 / r, 0, 0, 1 / r, -cx / r, -cy / r];
        // A focal point off the centre (or a focal radius) bends the rings: solved in the shader (see ArtLayer).
        const ur = Math.max(0, fr / r);
        let [ux, uy] = [(fx - cx) / r, (fy - cy) / r];
        if (Math.abs(ux) > 1e-6 || Math.abs(uy) > 1e-6 || ur > 1e-9) {
          // Browsers keep a focal point just inside the edge (SVG 1.1), when it has no radius of its own.
          const d = Math.hypot(ux, uy);
          if (ur <= 1e-9 && d > 0.99) [ux, uy] = [(ux * 0.99) / d, (uy * 0.99) / d];
          focal = [ux, uy, Math.min(ur, 1)];
        }
      }
    }
    const key = `${ref.tag}|${spread}|${focal ? focal.join(',') : ''}|${list.map((s) => `${s.offset}:${s.color.join(',')}`).join(';')}`;
    return {
      kind: ref.tag === 'linearGradient' ? 'linear' : 'radial',
      stops: list,
      spread,
      m: multiply(space, multiply(toGrad, toLocal)),
      key,
      ...(focal ? { focal } : {}),
    };
  }
  if (ref.tag === 'pattern') {
    const a = own(ref);
    // One tile the size of the shape's box holding one picture: the editor's picture fill. Anything else (several
    // colour layers, a repeating tile) is the SVG's to draw.
    const kids = ref.children.map((id) => doc.nodes[id]);
    if (kids.length !== 1 || kids[0].tag !== 'image') throw new PaintUnsupported('pattern');
    if (a.patternTransform || a.href) throw new PaintUnsupported('pattern');
    if ((a.patternUnits ?? 'objectBoundingBox') !== 'objectBoundingBox') throw new PaintUnsupported('pattern');
    if (len(a.x, 0, 1) !== 0 || len(a.y, 0, 1) !== 0 || Math.abs(len(a.width, 0, 1) - 1) > 1e-9 || Math.abs(len(a.height, 0, 1) - 1) > 1e-9)
      throw new PaintUnsupported('pattern');
    if (box.w <= 0 || box.h <= 0) return null;
    const img = kids[0];
    const ia = own(img);
    const href = ia.href ?? ia['xlink:href'];
    if (!href || !href.startsWith('data:image/')) throw new PaintUnsupported('pattern picture');
    if (ia.transform) throw new PaintUnsupported('pattern picture');
    // The tile's own units: its viewBox fitted into the box, else the shape's box (content in box units) or its units.
    let content: Matrix;
    const vb = a.viewBox
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    if (vb && vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) {
      content = multiply([1, 0, 0, 1, box.x, box.y], viewBoxFit(vb, box.w, box.h, a.preserveAspectRatio));
    } else if (a.patternContentUnits === 'objectBoundingBox') content = [box.w, 0, 0, box.h, box.x, box.y];
    else content = [1, 0, 0, 1, box.x, box.y];
    const ix = parseFloat(ia.x ?? '0') || 0;
    const iy = parseFloat(ia.y ?? '0') || 0;
    const iw = parseFloat(ia.width ?? '0');
    const ih = parseFloat(ia.height ?? '0');
    if (!(iw > 0 && ih > 0)) return null;
    return imageFill(href, ia.preserveAspectRatio, iw, ih, multiply(content, [iw, 0, 0, ih, ix, iy]), toLocal);
  }
  throw new PaintUnsupported(ref.tag);
}

/** A picture in a box (`boxM` maps the unit box to the shape's units), seen through `toLocal` (drawing → shape units). */
export function imageFill(href: string, par: string | undefined, boxW: number, boxH: number, boxM: Matrix, toLocal: Matrix): PaintFill | null {
  const toBox = invert(boxM);
  if (!toBox) return null;
  const p = (par ?? 'xMidYMid meet').trim();
  const fit = p === 'none' ? 'none' : p.endsWith('slice') ? 'slice' : 'meet';
  if (p !== 'none' && !p.startsWith('xMidYMid')) throw new PaintUnsupported('picture fit');
  return { kind: 'image', href, boxW, boxH, fit, m: multiply(toBox, toLocal) };
}

/** A viewBox fitted into a w × h box as preserveAspectRatio says (any align, meet or slice). */
export function viewBoxFit(vb: number[], w: number, h: number, par: string | undefined): Matrix {
  const [x, y, vw, vh] = vb;
  const p = (par ?? 'xMidYMid meet').trim().split(/\s+/);
  if (p[0] === 'none') return [w / vw, 0, 0, h / vh, (-x * w) / vw, (-y * h) / vh];
  const s = p[1] === 'slice' ? Math.max(w / vw, h / vh) : Math.min(w / vw, h / vh);
  const align = p[0] ?? 'xMidYMid';
  const ax = /^xMin/.test(align) ? 0 : /^xMax/.test(align) ? 1 : 0.5;
  const ay = /YMin$/.test(align) ? 0 : /YMax$/.test(align) ? 1 : 0.5;
  return [s, 0, 0, s, (w - vw * s) * ax - x * s, (h - vh * s) * ay - y * s];
}

/** 256 colours along a gradient (premultiplied, 0–255), for the card's gradient strip. */
export function gradientStrip(stops: GradientStop[]): Uint8Array {
  const out = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let c: Rgba;
    if (t <= stops[0].offset) c = stops[0].color;
    else if (t >= stops[stops.length - 1].offset) c = stops[stops.length - 1].color;
    else {
      let k = 1;
      while (k < stops.length - 1 && stops[k].offset < t) k++;
      const a = stops[k - 1];
      const b = stops[k];
      const u = b.offset - a.offset < 1e-9 ? 1 : (t - a.offset) / (b.offset - a.offset);
      c = [0, 1, 2, 3].map((j) => a.color[j] + (b.color[j] - a.color[j]) * u) as Rgba;
    }
    out[i * 4] = Math.round(c[0] * c[3] * 255);
    out[i * 4 + 1] = Math.round(c[1] * c[3] * 255);
    out[i * 4 + 2] = Math.round(c[2] * c[3] * 255);
    out[i * 4 + 3] = Math.round(c[3] * 255);
  }
  return out;
}

/** How a picture of natural size iw × ih sits in its box: uv = box point × (sx, sy) − (ox, oy). */
export function imageFit(fit: 'none' | 'meet' | 'slice', boxW: number, boxH: number, iw: number, ih: number): [number, number, number, number] {
  if (fit === 'none' || !(iw > 0 && ih > 0)) return [1, 1, 0, 0];
  const s = fit === 'slice' ? Math.max(boxW / iw, boxH / ih) : Math.min(boxW / iw, boxH / ih);
  const dw = iw * s;
  const dh = ih * s;
  const offX = (boxW - dw) / 2;
  const offY = (boxH - dh) / 2;
  return [boxW / dw, boxH / dh, offX / dw, offY / dh];
}
