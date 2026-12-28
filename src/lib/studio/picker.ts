/**
 * Which shape is under the pointer, worked out from the shapes' geometry, like Figma's canvas: no page element per
 * shape (thousands of invisible hit outlines made every pointer move and every redraw slow on big files).
 *
 * The same rules as the editor's SVG hit areas had: a shape is hit inside its fill (filled shapes, pictures, and any
 * picked shape) or on its line, at least `hitWidth` wide (12 screen pixels, in drawing units); the top one wins.
 */
import { attr, type SvgNode } from './svgDoc';
import { multiply, parseTransform, type Matrix } from './transform';
import { shapeBounds, shapeToPathData } from './shapes';
import type { Point } from './pathData';

/** A shape the picker may find: its place (the transforms of the groups it's in), line width and whether it's grabbed inside. */
export type Pickable = { node: SvgNode; sig: string; placed: string; width: number; inside: boolean };

type Geometry = { path: Path2D | null; m: Matrix; inv: Matrix | null; box: [number, number, number, number] | null; scale: number };

/** Each shape's outline, kept while it stays the same (an edit to one shape redoes only that one). */
const kept = new Map<string, Geometry>();

let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
function context() {
  if (ctx) return ctx;
  if (typeof OffscreenCanvas !== 'undefined') ctx = new OffscreenCanvas(1, 1).getContext('2d');
  else if (typeof document !== 'undefined') ctx = document.createElement('canvas').getContext('2d');
  return ctx;
}

function invert(m: Matrix): Matrix | null {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** The outline the hit area drew: a picture's box, every other shape's own outline. */
export function outline(n: SvgNode): string | null {
  if (n.tag === 'image') {
    const x = parseFloat(attr(n, 'x') ?? '0') || 0;
    const y = parseFloat(attr(n, 'y') ?? '0') || 0;
    const w = parseFloat(attr(n, 'width') ?? '0') || 0;
    const h = parseFloat(attr(n, 'height') ?? '0') || 0;
    return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  }
  return shapeToPathData(n);
}

function geometryOf(p: Pickable): Geometry {
  const own = attr(p.node, 'transform');
  const key = `${p.node.id}|${p.sig}|${p.placed}`;
  let g = kept.get(key);
  if (g) return g;
  const m = multiply(p.placed ? parseTransform(p.placed) : [1, 0, 0, 1, 0, 0], own ? parseTransform(own) : [1, 0, 0, 1, 0, 0]);
  const d = outline(p.node);
  let box: [number, number, number, number] | null = null;
  if (d) {
    const b = p.node.tag === 'image' ? null : shapeBounds(p.node);
    const local = b ?? boxOfImage(p.node);
    if (local) {
      // The local box's corners through the shape's transforms: its box in drawing units.
      const xs: number[] = [];
      const ys: number[] = [];
      for (const [x, y] of [
        [local[0], local[1]],
        [local[2], local[1]],
        [local[2], local[3]],
        [local[0], local[3]],
      ]) {
        xs.push(m[0] * x + m[2] * y + m[4]);
        ys.push(m[1] * x + m[3] * y + m[5]);
      }
      box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
  }
  let path: Path2D | null = null;
  if (d && typeof Path2D !== 'undefined') {
    try {
      path = new Path2D(d);
    } catch {
      path = null;
    }
  }
  g = { path, m, inv: invert(m), box, scale: Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1 };
  if (kept.size > 50_000) kept.clear();
  kept.set(key, g);
  return g;
}

function boxOfImage(n: SvgNode): [number, number, number, number] | null {
  const x = parseFloat(attr(n, 'x') ?? '0') || 0;
  const y = parseFloat(attr(n, 'y') ?? '0') || 0;
  const w = parseFloat(attr(n, 'width') ?? '0') || 0;
  const h = parseFloat(attr(n, 'height') ?? '0') || 0;
  return [x, y, x + w, y + h];
}

/**
 * The top shape of `shapes` (in paint order, last on top) under `at` (drawing units), with a line at least `hitWidth`
 * drawing units wide; null when none is.
 */
export function pickAt(shapes: Pickable[], at: Point, hitWidth: number): number | null {
  const c = context();
  if (!c) return null;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (let i = shapes.length - 1; i >= 0; i--) {
    const p = shapes[i];
    const g = geometryOf(p);
    if (!g.path || !g.inv) continue;
    // The line's half width in drawing units, at least half the hit width there (the hit width is in the shape's units).
    const lw = Math.max(p.width, hitWidth);
    const pad = (lw / 2) * g.scale;
    if (g.box && (at[0] < g.box[0] - pad || at[0] > g.box[2] + pad || at[1] < g.box[1] - pad || at[1] > g.box[3] + pad)) continue;
    const x = g.inv[0] * at[0] + g.inv[2] * at[1] + g.inv[4];
    const y = g.inv[1] * at[0] + g.inv[3] * at[1] + g.inv[5];
    if (p.inside && c.isPointInPath(g.path, x, y)) return p.node.id;
    c.lineWidth = lw;
    if (c.isPointInStroke(g.path, x, y)) return p.node.id;
  }
  return null;
}
