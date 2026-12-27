import { applyEdits, appendToRootEdit, parseSvg } from './svgDoc';
import { fmt, type Point } from './pathData';

/**
 * Drawing helpers for the logo tools, like Illustrator's: the Arc, Spiral and grid tools, rounded rectangles, and the
 * freehand tools (Pencil, Paintbrush, Blob brush) and the Curvature tool, which all draw smooth curves through points.
 */

type Box = { x: number; y: number; w: number; h: number };
const f = (n: number) => fmt(n, 2);

/** A quarter ellipse from `a` to `b`, bulging out like Illustrator's Arc tool (convex). */
export function arcD(a: Point, b: Point): string {
  const rx = Math.abs(b[0] - a[0]);
  const ry = Math.abs(b[1] - a[1]);
  if (!rx || !ry) return `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`;
  const sweep = (b[0] - a[0]) * (b[1] - a[1]) > 0 ? 1 : 0;
  return `M${f(a[0])} ${f(a[1])}A${f(rx)} ${f(ry)} 0 0 ${sweep} ${f(b[0])} ${f(b[1])}`;
}

/** A spiral from the box's centre out to its edge, `turns` times round, drawn as smooth curves. */
export function spiralD(box: Box, turns = 4): string {
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  const r = Math.min(box.w, box.h) / 2;
  const steps = Math.max(8, Math.round(turns * 8));
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * turns * Math.PI * 2;
    pts.push([cx + Math.cos(ang) * r * t, cy + Math.sin(ang) * r * t]);
  }
  return smoothD(pts, false);
}

/** A rectangular grid of lines in the box (`cols` × `rows` cells, with its border). */
export function gridD(box: Box, cols = 5, rows = 5): string {
  const parts: string[] = [];
  for (let i = 0; i <= cols; i++) {
    const x = box.x + (box.w * i) / cols;
    parts.push(`M${f(x)} ${f(box.y)}V${f(box.y + box.h)}`);
  }
  for (let j = 0; j <= rows; j++) {
    const y = box.y + (box.h * j) / rows;
    parts.push(`M${f(box.x)} ${f(y)}H${f(box.x + box.w)}`);
  }
  return parts.join('');
}

/** A polar grid: `rings` circles and `spokes` lines from the centre, like Illustrator's Polar Grid tool. */
export function polarD(box: Box, rings = 4, spokes = 8): string {
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  const [rx, ry] = [box.w / 2, box.h / 2];
  const parts: string[] = [];
  for (let i = 1; i <= rings; i++) {
    const [a, b] = [(rx * i) / rings, (ry * i) / rings];
    parts.push(`M${f(cx - a)} ${f(cy)}A${f(a)} ${f(b)} 0 1 0 ${f(cx + a)} ${f(cy)}A${f(a)} ${f(b)} 0 1 0 ${f(cx - a)} ${f(cy)}Z`);
  }
  for (let k = 0; k < spokes; k++) {
    const ang = (k / spokes) * Math.PI * 2 - Math.PI / 2;
    parts.push(`M${f(cx)} ${f(cy)}L${f(cx + Math.cos(ang) * rx)} ${f(cy + Math.sin(ang) * ry)}`);
  }
  return parts.join('');
}

/** Corner radius for a new rounded rectangle: a fifth of its shorter side. */
export const roundRadius = (w: number, h: number) => Math.min(w, h) / 5;

/** Fewer points with the same look (Ramer–Douglas–Peucker), for an open run. */
export function thin(pts: Point[], tol: number): Point[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [pa, pb] = [pts[a], pts[b]];
    const [dx, dy] = [pb[0] - pa[0], pb[1] - pa[1]];
    const len = Math.hypot(dx, dy);
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = len ? Math.abs((pts[i][0] - pa[0]) * dy - (pts[i][1] - pa[1]) * dx) / len : Math.hypot(pts[i][0] - pa[0], pts[i][1] - pa[1]);
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst > tol && at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * A smooth curve through every point (Catmull-Rom, as cubic curves), like the Curvature tool: each point is on the
 * line, and the curve bends evenly through it. `corners` (indexes) stay sharp.
 */
export function smoothD(pts: Point[], closed: boolean, corners: ReadonlySet<number> = new Set()): string {
  const n = pts.length;
  if (!n) return '';
  if (n === 1) return `M${f(pts[0][0])} ${f(pts[0][1])}`;
  if (n === 2 && !closed) return `M${f(pts[0][0])} ${f(pts[0][1])}L${f(pts[1][0])} ${f(pts[1][1])}`;
  const at = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const sharp1 = corners.has(i % n);
    const sharp2 = corners.has((i + 1) % n);
    const c1: Point = sharp1 ? p1 : [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Point = sharp2 ? p2 : [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/**
 * A freehand line (Pencil, Paintbrush) as a clean smooth path: the hand's jitter is thinned out within `tol`, then a
 * smooth curve goes through what's left. It closes when it ends near where it started.
 */
export function freehandD(raw: Point[], tol: number): { d: string; closed: boolean } {
  const pts: Point[] = [];
  for (const p of raw) if (!pts.length || Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) > tol / 4) pts.push(p);
  if (pts.length < 2) return { d: '', closed: false };
  const span = Math.max(...pts.map((p) => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1])));
  const end = pts[pts.length - 1];
  const closed = pts.length > 4 && Math.hypot(end[0] - pts[0][0], end[1] - pts[0][1]) < Math.max(tol * 3, span * 0.08);
  const kept = thin(closed ? pts.slice(0, -1) : pts, tol);
  return { d: smoothD(kept, closed), closed };
}

/** Adds shapes at the top of the file; the new ones come back picked. */
export function appendShapes(source: string, markups: string[]): { source: string; select: number[] } {
  let next = source;
  const select: number[] = [];
  for (const markup of markups) {
    const edit = appendToRootEdit(parseSvg(next), markup);
    if (!edit) continue;
    next = applyEdits(next, [edit]);
    const root = parseSvg(next).root;
    if (root) select.push(root.children[root.children.length - 1]);
  }
  return { source: next, select };
}

/** Points mirrored across the vertical line x = `cx` (symmetry drawing). */
export const mirrorPoints = (pts: Point[], cx: number): Point[] => pts.map(([x, y]) => [2 * cx - x, y]);
