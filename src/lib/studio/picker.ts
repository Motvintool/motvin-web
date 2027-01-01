/**
 * Which shape is under the pointer, worked out from the shapes' geometry, like Figma's canvas: no page element per
 * shape (thousands of invisible hit outlines made every pointer move and every redraw slow on big files).
 *
 * A shape is hit inside its fill (filled shapes, pictures, and any picked shape) or on its line; the top one wins.
 */
import { attr, type SvgNode } from './svgDoc';
import { multiply, parseTransform, type Matrix } from './transform';
import { shapeBounds, shapeToPathData } from './shapes';
import type { Point } from './pathData';
import { textArea, textTurn } from './text';

/** A shape the picker may find: its place (the transforms of the groups it's in), line width and whether it's grabbed inside. */
export type Pickable = {
  node: SvgNode;
  sig: string;
  placed: string;
  width: number;
  inside: boolean;
  side?: 'inside' | 'outside' | null;
  within?: MaskShape[][];
  /** Its holes follow the even-odd rule. */
  evenOdd?: boolean;
  /** No fill: only its line can be clicked, so near it counts too. */
  lineOnly?: boolean;
};
/** One shape of a mask: a masked shape is only hit inside its masks. */
export type MaskShape = { node: SvgNode; sig: string; placed: string; evenOdd: boolean };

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

function geometryOf(p: Pick<Pickable, 'node' | 'sig' | 'placed'>): Geometry {
  const own = attr(p.node, 'transform');
  // Text is picked anywhere in its box, like Figma, not only on its letters (as a mask, its letters count).
  const words = 'inside' in p ? textArea(p.node) : null;
  const key = `${p.node.id}|${words ? 'box|' : ''}${p.sig}|${p.placed}`;
  let g = kept.get(key);
  if (g) return g;
  let m = multiply(p.placed ? parseTransform(p.placed) : [1, 0, 0, 1, 0, 0], own ? parseTransform(own) : [1, 0, 0, 1, 0, 0]);
  const turn = words ? textTurn(p.node) : null;
  if (turn) m = multiply(m, turn.m);
  const d = words ? `M${words[0]} ${words[1]}H${words[2]}V${words[3]}H${words[0]}Z` : outline(p.node);
  let box: [number, number, number, number] | null = null;
  if (d) {
    const b = p.node.tag === 'image' ? null : (words ?? shapeBounds(p.node));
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

/** Whether a mask's shape covers a point (drawing units). */
function holds(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, m: MaskShape, at: Point): boolean {
  const g = geometryOf(m);
  if (!g.path || !g.inv) return false;
  const x = g.inv[0] * at[0] + g.inv[2] * at[1] + g.inv[4];
  const y = g.inv[1] * at[0] + g.inv[3] * at[1] + g.inv[5];
  return c.isPointInPath(g.path, x, y, m.evenOdd ? 'evenodd' : 'nonzero');
}

function boxOfImage(n: SvgNode): [number, number, number, number] | null {
  const x = parseFloat(attr(n, 'x') ?? '0') || 0;
  const y = parseFloat(attr(n, 'y') ?? '0') || 0;
  const w = parseFloat(attr(n, 'width') ?? '0') || 0;
  const h = parseFloat(attr(n, 'height') ?? '0') || 0;
  return [x, y, x + w, y + h];
}

/**
 * The top shape of `shapes` (in paint order, last on top) under `at` (drawing units); null when none is.
 *
 * Like Figma: first what's really under the pointer, on its fill (not in its holes) or its line, so a shape never takes
 * a click meant for the one beside it. A line with no fill may be missed by a quarter of `hitWidth` there. Only where
 * nothing is, the nearest edge: `hitWidth` wide on lines, a third of it round filled shapes.
 */
export function pickAt(shapes: Pickable[], at: Point, hitWidth: number): number | null {
  const c = context();
  if (!c) return null;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const near of hitWidth > 0 ? [false, true] : [false])
    for (let i = shapes.length - 1; i >= 0; i--) if (hits(c, shapes[i], at, hitWidth, near)) return shapes[i].node.id;
  return null;
}

function hits(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, p: Pickable, at: Point, hitWidth: number, near: boolean): boolean {
  const g = geometryOf(p);
  if (!g.path || !g.inv) return false;
  const reach = p.lineOnly ? (near ? hitWidth : hitWidth / 2) : near ? hitWidth / 3 : 0;
  // The line's half width in drawing units, at least half the reach there (the reach is in the shape's units).
  // A stroke inside or outside its shape reaches its whole width that way, and nothing the other way.
  const lw = Math.max(p.side ? p.width * 2 : p.width, reach);
  const pad = (lw / 2) * g.scale;
  if (g.box && (at[0] < g.box[0] - pad || at[0] > g.box[2] + pad || at[1] < g.box[1] - pad || at[1] > g.box[3] + pad)) return false;
  const x = g.inv[0] * at[0] + g.inv[2] * at[1] + g.inv[4];
  const y = g.inv[1] * at[0] + g.inv[3] * at[1] + g.inv[5];
  if (p.within && !p.within.every((mask) => mask.some((m) => holds(c, m, at)))) return false;
  const rule = p.evenOdd ? 'evenodd' : 'nonzero';
  if (p.inside && c.isPointInPath(g.path, x, y, rule)) return true;
  if (!(lw > 0)) return false;
  c.lineWidth = lw;
  if (!c.isPointInStroke(g.path, x, y)) return false;
  if (p.side && c.isPointInPath(g.path, x, y, rule) !== (p.side === 'inside')) {
    if (!(reach > 0)) return false;
    c.lineWidth = reach;
    return c.isPointInStroke(g.path, x, y);
  }
  return true;
}
