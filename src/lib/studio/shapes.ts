import { tightPathBounds } from './vector';
import { deletePathPoint, fmt, mapPath, parsePath, pathHandles, serializePath, setPathPoint, type Point, type PointRole, type Segment } from './pathData';
import { attr, num, type SvgNode } from './svgDoc';

/**
 * Geometry of every drawable element the Studio edits: which points it shows
 * as handles, and how a moved handle or a flip turns back into attributes.
 */

export type ShapeHandle = {
  key: string;
  at: Point;
  /** Control and radius handles hang from this point. */
  anchor?: Point;
  kind: 'point' | 'control';
};

const P = (n: number) => fmt(n, 3);

function polyPoints(node: SvgNode): Point[] {
  const values = (attr(node, 'points') ?? '')
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  const pts: Point[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) {
    if (Number.isFinite(values[i]) && Number.isFinite(values[i + 1])) pts.push([values[i], values[i + 1]]);
  }
  return pts;
}

const writePoints = (pts: Point[]) => pts.map((p) => `${P(p[0])} ${P(p[1])}`).join(' ');

/** A line's own segments: its arrowheads (see ends.ts) follow the line and have no points to drag. */
function withoutEnds(node: SvgNode, segs: Segment[]): Segment[] {
  const own = Number(attr(node, 'data-mvs-ends')?.split(' ')[2]);
  if (!own) return segs;
  let seen = 0;
  const cut = segs.findIndex((s) => s.cmd === 'M' && ++seen > own);
  return cut < 0 ? segs : segs.slice(0, cut);
}

export function shapeHandles(node: SvgNode): ShapeHandle[] {
  switch (node.tag) {
    case 'path':
      return pathHandles(withoutEnds(node, parsePath(attr(node, 'd') ?? ''))).map((h) => ({
        key: `${h.seg}:${h.role}`,
        at: h.at,
        anchor: h.anchor,
        kind: h.role === 'end' ? 'point' : 'control',
      }));
    case 'line':
      return [
        { key: 'p1', at: [num(node, 'x1'), num(node, 'y1')], kind: 'point' },
        { key: 'p2', at: [num(node, 'x2'), num(node, 'y2')], kind: 'point' },
      ];
    case 'polyline':
    case 'polygon':
      return polyPoints(node).map((at, i) => ({ key: `p${i}`, at, kind: 'point' }));
    case 'circle': {
      const c: Point = [num(node, 'cx'), num(node, 'cy')];
      return [
        { key: 'c', at: c, kind: 'point' },
        { key: 'r', at: [c[0] + num(node, 'r'), c[1]], anchor: c, kind: 'control' },
      ];
    }
    case 'ellipse': {
      const c: Point = [num(node, 'cx'), num(node, 'cy')];
      return [
        { key: 'c', at: c, kind: 'point' },
        { key: 'rx', at: [c[0] + num(node, 'rx'), c[1]], anchor: c, kind: 'control' },
        { key: 'ry', at: [c[0], c[1] + num(node, 'ry')], anchor: c, kind: 'control' },
      ];
    }
    case 'rect': {
      const x = num(node, 'x');
      const y = num(node, 'y');
      return [
        { key: 'tl', at: [x, y], kind: 'point' },
        { key: 'br', at: [x + num(node, 'width'), y + num(node, 'height')], kind: 'point' },
      ];
    }
    default:
      return [];
  }
}

/**
 * A picture layer (an <image>, or a rectangle with an image fill) turns as a box carrying its angle, never redrawn
 * as a turned path: the picture inside must turn with it, which only a transform does.
 */
export function turnsAsBox(node: SvgNode): boolean {
  return node.tag === 'image' || (node.tag === 'rect' && /^url\(#mvs-img-/.test(attr(node, 'fill') ?? ''));
}

/** An image layer's angle, from its own `rotate(a cx cy)` (0 when it has none). */
export function imageAngle(node: SvgNode): number {
  const m = /^\s*rotate\(\s*(-?[\d.]+(?:e-?\d+)?)/.exec(attr(node, 'transform') ?? '');
  return m ? Number(m[1]) || 0 : 0;
}

/** An image layer's four corners on the canvas, turned with it (top-left, top-right, bottom-right, bottom-left). */
function imageCorners(node: SvgNode): Point[] {
  const x = num(node, 'x');
  const y = num(node, 'y');
  const w = num(node, 'width');
  const h = num(node, 'height');
  const pts: Point[] = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  const deg = imageAngle(node);
  if (!deg) return pts;
  const rad = (deg * Math.PI) / 180;
  const [cx, cy] = [x + w / 2, y + h / 2];
  return pts.map(([px, py]) => [cx + (px - cx) * Math.cos(rad) - (py - cy) * Math.sin(rad), cy + (px - cx) * Math.sin(rad) + (py - cy) * Math.cos(rad)]);
}

/** An image layer moved or resized: its box through `map` (taken unturned), its angle kept about the new centre. */
function mapImage(node: SvgNode, map: (p: Point) => Point): Record<string, string> {
  const x = num(node, 'x');
  const y = num(node, 'y');
  const a = map([x, y]);
  const b = map([x + num(node, 'width'), y + num(node, 'height')]);
  const [nx, ny, nw, nh] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
  const out: Record<string, string> = { x: P(nx), y: P(ny), width: P(nw), height: P(nh) };
  const deg = imageAngle(node);
  if (deg) out.transform = `rotate(${P(deg)} ${P(nx + nw / 2)} ${P(ny + nh / 2)})`;
  return out;
}

/** Attribute changes for one moved handle. */
export function moveHandle(node: SvgNode, key: string, at: Point): Record<string, string> {
  switch (node.tag) {
    case 'path': {
      const [seg, role] = key.split(':');
      const segs = setPathPoint(parsePath(attr(node, 'd') ?? ''), Number(seg), role as PointRole, at);
      return { d: serializePath(segs) };
    }
    case 'line':
      return key === 'p1' ? { x1: P(at[0]), y1: P(at[1]) } : { x2: P(at[0]), y2: P(at[1]) };
    case 'polyline':
    case 'polygon': {
      const pts = polyPoints(node);
      const i = Number(key.slice(1));
      if (pts[i]) pts[i] = at;
      return { points: writePoints(pts) };
    }
    case 'circle':
      if (key === 'c') return { cx: P(at[0]), cy: P(at[1]) };
      return { r: P(Math.max(0, Math.hypot(at[0] - num(node, 'cx'), at[1] - num(node, 'cy')))) };
    case 'ellipse':
      if (key === 'c') return { cx: P(at[0]), cy: P(at[1]) };
      if (key === 'rx') return { rx: P(Math.abs(at[0] - num(node, 'cx'))) };
      return { ry: P(Math.abs(at[1] - num(node, 'cy'))) };
    case 'rect': {
      let x1 = num(node, 'x');
      let y1 = num(node, 'y');
      let x2 = x1 + num(node, 'width');
      let y2 = y1 + num(node, 'height');
      if (key === 'tl') [x1, y1] = at;
      else [x2, y2] = at;
      return {
        x: P(Math.min(x1, x2)),
        y: P(Math.min(y1, y2)),
        width: P(Math.abs(x2 - x1)),
        height: P(Math.abs(y2 - y1)),
      };
    }
    default:
      return {};
  }
}

/** Attribute changes that run every point of an element through `map`. */
export function mapShape(node: SvgNode, map: (p: Point) => Point, mirrored = false): Record<string, string> {
  if (node.tag === 'rect' && turnsAsBox(node) && imageAngle(node)) return mapImage(node, map);
  switch (node.tag) {
    case 'path':
      return { d: serializePath(mapPath(parsePath(attr(node, 'd') ?? ''), map, mirrored)) };
    case 'line': {
      const a = map([num(node, 'x1'), num(node, 'y1')]);
      const b = map([num(node, 'x2'), num(node, 'y2')]);
      return { x1: P(a[0]), y1: P(a[1]), x2: P(b[0]), y2: P(b[1]) };
    }
    case 'polyline':
    case 'polygon':
      return { points: writePoints(polyPoints(node).map(map)) };
    case 'circle':
    case 'ellipse': {
      const c = map([num(node, 'cx'), num(node, 'cy')]);
      return { cx: P(c[0]), cy: P(c[1]) };
    }
    case 'image':
      return mapImage(node, map);
    case 'rect': {
      const x = num(node, 'x');
      const y = num(node, 'y');
      const a = map([x, y]);
      const b = map([x + num(node, 'width'), y + num(node, 'height')]);
      return {
        x: P(Math.min(a[0], b[0])),
        y: P(Math.min(a[1], b[1])),
        width: P(Math.abs(b[0] - a[0])),
        height: P(Math.abs(b[1] - a[1])),
      };
    }
    default:
      return {};
  }
}

export function shapeBounds(node: SvgNode): [number, number, number, number] | null {
  if (node.tag === 'path') return tightPathBounds(attr(node, 'd') ?? '');
  if (node.tag === 'image' || (turnsAsBox(node) && imageAngle(node))) {
    const pts = imageCorners(node);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  if (node.tag === 'circle' || node.tag === 'ellipse') {
    const rx = node.tag === 'circle' ? num(node, 'r') : num(node, 'rx');
    const ry = node.tag === 'circle' ? num(node, 'r') : num(node, 'ry');
    const cx = num(node, 'cx');
    const cy = num(node, 'cy');
    return [cx - rx, cy - ry, cx + rx, cy + ry];
  }
  const pts = shapeHandles(node).map((h) => h.at);
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The same outline as path data, or null if the element isn't a shape. */
export function shapeToPathData(node: SvgNode): string | null {
  const f = P;
  if (node.tag === 'rect' && turnsAsBox(node) && imageAngle(node)) {
    const [a, b, c, d] = imageCorners(node);
    return `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}L${f(c[0])} ${f(c[1])}L${f(d[0])} ${f(d[1])}Z`;
  }
  switch (node.tag) {
    case 'path':
      return attr(node, 'd') ?? '';
    case 'line':
      return `M${f(num(node, 'x1'))} ${f(num(node, 'y1'))}L${f(num(node, 'x2'))} ${f(num(node, 'y2'))}`;
    case 'polyline':
    case 'polygon': {
      const pts = polyPoints(node);
      if (!pts.length) return null;
      // A star's or polygon's rounded corners (Figma's corner radius and smoothing on them).
      const r = node.tag === 'polygon' ? cornerRadiusOf(node) : 0;
      if (r > 0 && pts.length > 2) return roundedPolygonPath(pts, r, smoothingOf(node));
      const body = pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join('');
      return node.tag === 'polygon' ? `${body}Z` : body;
    }
    case 'circle':
    case 'ellipse': {
      const cx = num(node, 'cx');
      const cy = num(node, 'cy');
      const rx = node.tag === 'circle' ? num(node, 'r') : num(node, 'rx');
      const ry = node.tag === 'circle' ? num(node, 'r') : num(node, 'ry');
      // Figma's arc: part of the ellipse (a pie slice), or a ring (a donut) with a hole.
      const arc = arcOf(node);
      if (arc) return arcPath(cx, cy, rx, ry, arc);
      return `M${f(cx - rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)}Z`;
    }
    case 'image': {
      const [a, b, c, d] = imageCorners(node);
      return `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}L${f(c[0])} ${f(c[1])}L${f(d[0])} ${f(d[1])}Z`;
    }
    case 'rect': {
      const x = num(node, 'x');
      const y = num(node, 'y');
      const w = num(node, 'width');
      const h = num(node, 'height');
      // Figma's independent corners: each its own radius (smoothing too).
      const corners = cornersOf(node);
      if (corners && w > 0 && h > 0)
        return roundedPolygonPath(
          [
            [x, y],
            [x + w, y],
            [x + w, y + h],
            [x, y + h],
          ],
          corners,
          smoothingOf(node),
        );
      const rx = Math.min(num(node, 'rx', num(node, 'ry')), w / 2);
      const ry = Math.min(num(node, 'ry', rx), h / 2);
      if (rx <= 0 || ry <= 0) return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`;
      const smooth = smoothingOf(node);
      if (smooth > 0 && rx === ry) return squirclePath(x, y, w, h, rx, smooth);
      return (
        `M${f(x + rx)} ${f(y)}H${f(x + w - rx)}A${f(rx)} ${f(ry)} 0 0 1 ${f(x + w)} ${f(y + ry)}` +
        `V${f(y + h - ry)}A${f(rx)} ${f(ry)} 0 0 1 ${f(x + w - rx)} ${f(y + h)}` +
        `H${f(x + rx)}A${f(rx)} ${f(ry)} 0 0 1 ${f(x)} ${f(y + h - ry)}` +
        `V${f(y + ry)}A${f(rx)} ${f(ry)} 0 0 1 ${f(x + rx)} ${f(y)}Z`
      );
    }
    default:
      return null;
  }
}

/** Corner smoothing, like Figma's (0–1; iOS icons use 0.6): kept on a rectangle as a note, its shape stays a rect. */
export const SMOOTH_ATTR = 'data-mvs-smooth';
export function smoothingOf(node: SvgNode | undefined): number {
  const v = node ? parseFloat(attr(node, SMOOTH_ATTR) ?? '') : NaN;
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/**
 * A rounded rectangle with smoothed corners, Figma's squircle: each corner eases from the straight side into a shorter
 * arc through two curves, using up to (1 + smoothing) × radius of each side. On a small box the smoothing gives way
 * first, then the radius, as in Figma.
 */
export function squirclePath(x: number, y: number, w: number, h: number, radius: number, smoothing: number): string {
  const f = P;
  const budget = Math.min(w, h) / 2;
  const R = Math.min(radius, budget);
  if (R <= 0) return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`;
  const xi = Math.max(0, Math.min(smoothing, budget / R - 1));
  const p = Math.min((1 + xi) * R, budget);
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const arcMeasure = 90 * (1 - xi);
  const arc = Math.sin(rad(arcMeasure / 2)) * R * Math.SQRT2;
  const alpha = (90 - arcMeasure) / 2;
  const p3p4 = R * Math.tan(rad(alpha / 2));
  const beta = 45 * xi;
  const c = p3p4 * Math.cos(rad(beta));
  const d = c * Math.tan(rad(beta));
  const b = (p - arc - c - d) / 3;
  const a = 2 * b;
  const A = `A${f(R)} ${f(R)} 0 0 1`;
  // Absolute points, corner by corner, clockwise from the top side.
  let cx = x + w - p;
  let cy = y;
  const out = [`M${f(cx)} ${f(cy)}`];
  const rel = (pts: number[]) => {
    const abs = pts.map((v, i) => (i % 2 ? cy + v : cx + v));
    out.push(`C${abs.map(f).join(' ')}`);
    [cx, cy] = [abs[4], abs[5]];
  };
  const arcTo = (dx: number, dy: number) => {
    [cx, cy] = [cx + dx, cy + dy];
    out.push(`${A} ${f(cx)} ${f(cy)}`);
  };
  const line = (nx: number, ny: number) => {
    [cx, cy] = [nx, ny];
    out.push(`L${f(cx)} ${f(cy)}`);
  };
  rel([a, 0, a + b, 0, a + b + c, d]);
  arcTo(arc, arc);
  rel([d, c, d, b + c, d, a + b + c]);
  line(x + w, y + h - p);
  rel([0, a, 0, a + b, -d, a + b + c]);
  arcTo(-arc, arc);
  rel([-c, d, -(b + c), d, -(a + b + c), d]);
  line(x + p, y + h);
  rel([-a, 0, -(a + b), 0, -(a + b + c), -d]);
  arcTo(-arc, -arc);
  rel([-d, -c, -d, -(b + c), -d, -(a + b + c)]);
  line(x, y + p);
  rel([0, -a, 0, -(a + b), d, -(a + b + c)]);
  arcTo(arc, -arc);
  rel([c, -d, b + c, -d, a + b + c, -d]);
  return `${out.join('')}Z`;
}

/** A star's or polygon's corner radius (they have no rx of their own): kept as a note, its points stay sharp. */
export const RADIUS_ATTR = 'data-mvs-radius';
export function cornerRadiusOf(node: SvgNode | undefined): number {
  const v = node ? parseFloat(attr(node, RADIUS_ATTR) ?? '') : NaN;
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * A closed shape with each corner rounded by `radius` (cut back where sides are short), like Figma's corner radius on
 * stars and polygons. Smoothing (0–1) starts each curve further along the sides and pulls its handles in, so the
 * corner eases in instead of meeting the side at an arc's edge.
 */
export function roundedPolygonPath(pts: Point[], radii: number | number[], smoothing = 0): string {
  const f = P;
  const n = pts.length;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const radius = typeof radii === 'number' ? radii : (radii[i] ?? 0);
    const a = pts[(i + n - 1) % n];
    const b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    if (la < 1e-9 || lb < 1e-9) continue;
    const ua: Point = [(a[0] - p[0]) / la, (a[1] - p[1]) / la];
    const ub: Point = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
    const theta = Math.acos(Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1])));
    const half = Math.min(la, lb) / 2;
    if (radius <= 0 || theta < 1e-4 || Math.PI - theta < 1e-4) {
      out.push(`${out.length ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`);
      continue;
    }
    // How far along each side the round starts, and the arc's own radius once cut back to fit.
    const t = Math.min(radius / Math.tan(theta / 2), half);
    const r = t * Math.tan(theta / 2);
    const d = Math.min(t * (1 + smoothing), half);
    // A cubic close to the arc: handles 4/3·tan(sweep/4)·r long, pulled in further with smoothing.
    const h = (4 / 3) * Math.tan((Math.PI - theta) / 4) * r;
    const c = Math.max(0, t - h) * (1 - smoothing);
    const s0: Point = [p[0] + ua[0] * d, p[1] + ua[1] * d];
    const c1: Point = [p[0] + ua[0] * c, p[1] + ua[1] * c];
    const c2: Point = [p[0] + ub[0] * c, p[1] + ub[1] * c];
    const e0: Point = [p[0] + ub[0] * d, p[1] + ub[1] * d];
    out.push(`${out.length ? 'L' : 'M'}${f(s0[0])} ${f(s0[1])}C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(e0[0])} ${f(e0[1])}`);
  }
  return `${out.join('')}Z`;
}

/** An ellipse's arc, like Figma's: where it starts (degrees, clockwise from 3 o'clock), how much of the turn it sweeps
 * (0–1) and the hole's size (0–1 of the radius). */
export type Arc = { start: number; sweep: number; ratio: number };
export const ARC_ATTR = 'data-mvs-arc';
export function arcOf(node: SvgNode | undefined): Arc | null {
  if (node?.tag !== 'ellipse' && node?.tag !== 'circle') return null;
  const [start, sweep, ratio] = (attr(node, ARC_ATTR) ?? '').trim().split(/\s+/).map(Number);
  if (![start, sweep, ratio].every(Number.isFinite)) return null;
  const a = { start: ((start % 360) + 360) % 360, sweep: Math.min(1, Math.max(0, sweep)), ratio: Math.min(0.999, Math.max(0, ratio)) };
  return a.sweep >= 1 && a.ratio <= 0 ? null : a;
}

/** The outline of an ellipse's arc: a slice to the centre, or a band between the outer and inner edges. */
export function arcPath(cx: number, cy: number, rx: number, ry: number, arc: Arc): string {
  const f = P;
  const at = (k: number, deg: number): Point => [cx + rx * k * Math.cos((deg * Math.PI) / 180), cy + ry * k * Math.sin((deg * Math.PI) / 180)];
  const [ix, iy] = [rx * arc.ratio, ry * arc.ratio];
  if (arc.sweep >= 1) {
    // A full ring: the outer edge one way, the hole the other way round (non-zero fill leaves it empty).
    const ring = (k: number, w: number, h: number, flag: 0 | 1) => {
      const a = at(k, arc.start);
      const b = at(k, arc.start + 180);
      return `M${f(a[0])} ${f(a[1])}A${f(w)} ${f(h)} 0 1 ${flag} ${f(b[0])} ${f(b[1])}A${f(w)} ${f(h)} 0 1 ${flag} ${f(a[0])} ${f(a[1])}Z`;
    };
    return ring(1, rx, ry, 1) + ring(arc.ratio, ix, iy, 0);
  }
  if (arc.sweep <= 0) return '';
  const end = arc.start + arc.sweep * 360;
  const large = arc.sweep > 0.5 ? 1 : 0;
  const [a, b] = [at(1, arc.start), at(1, end)];
  const outer = `M${f(a[0])} ${f(a[1])}A${f(rx)} ${f(ry)} 0 ${large} 1 ${f(b[0])} ${f(b[1])}`;
  if (arc.ratio <= 0) return `${outer}L${f(cx)} ${f(cy)}Z`;
  const [c, d] = [at(arc.ratio, end), at(arc.ratio, arc.start)];
  return `${outer}L${f(c[0])} ${f(c[1])}A${f(ix)} ${f(iy)} 0 ${large} 0 ${f(d[0])} ${f(d[1])}Z`;
}

/** A rectangle's own corner radii, top-left clockwise (Figma's independent corners); null when they're all one. */
export const CORNERS_ATTR = 'data-mvs-corners';
export function cornersOf(node: SvgNode | undefined): [number, number, number, number] | null {
  if (node?.tag !== 'rect') return null;
  const v = (attr(node, CORNERS_ATTR) ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (v.length !== 4 || !v.every((n) => Number.isFinite(n) && n >= 0)) return null;
  return v.every((n) => n === v[0]) ? null : (v as [number, number, number, number]);
}

/** A shape that draws as a path though it's kept as its own element: a smoothed rectangle, a rounded star. */
export function drawsAsPath(node: SvgNode): boolean {
  if (node.tag === 'polygon') return cornerRadiusOf(node) > 0;
  if (cornersOf(node)) return true;
  if (arcOf(node)) return true;
  return node.tag === 'rect' && smoothingOf(node) > 0 && (parseFloat(attr(node, 'rx') ?? attr(node, 'ry') ?? '0') || 0) > 0;
}

/** Geometry attributes that a path doesn't use. */
export const GEOMETRY_ATTRS = ['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'points'];

/** Removes one handle's point, where an element allows it. */
export function deleteHandle(node: SvgNode, key: string): Record<string, string> | null {
  if (node.tag === 'path') {
    const [seg] = key.split(':');
    const d = serializePath(deletePathPoint(parsePath(attr(node, 'd') ?? ''), Number(seg)));
    return { d };
  }
  if (node.tag === 'polyline' || node.tag === 'polygon') {
    const pts = polyPoints(node);
    pts.splice(Number(key.slice(1)), 1);
    return { points: writePoints(pts) };
  }
  return null;
}

/** Scales an element about `origin`. Radii scale too, so curves keep their shape. */
export function scaleShape(node: SvgNode, sx: number, sy: number, origin: Point): Record<string, string> {
  const map = (p: Point): Point => [origin[0] + (p[0] - origin[0]) * sx, origin[1] + (p[1] - origin[1]) * sy];
  const ax = Math.abs(sx);
  const ay = Math.abs(sy);
  switch (node.tag) {
    case 'path':
      return {
        d: serializePath(mapPath(parsePath(attr(node, 'd') ?? ''), map, sx * sy < 0, (a) => [a[0] * ax, a[1] * ay, a[2], a[3], a[4]])),
      };
    case 'circle': {
      const c = map([num(node, 'cx'), num(node, 'cy')]);
      return { cx: P(c[0]), cy: P(c[1]), r: P(num(node, 'r') * ((ax + ay) / 2)) };
    }
    case 'ellipse': {
      const c = map([num(node, 'cx'), num(node, 'cy')]);
      return { cx: P(c[0]), cy: P(c[1]), rx: P(num(node, 'rx') * ax), ry: P(num(node, 'ry') * ay) };
    }
    case 'rect': {
      const out = mapShape(node, map);
      if (attr(node, 'rx') !== undefined) out.rx = P(num(node, 'rx') * ax);
      if (attr(node, 'ry') !== undefined) out.ry = P(num(node, 'ry') * ay);
      return out;
    }
    default:
      return mapShape(node, map);
  }
}

/**
 * Rotates an element's points about `center`. Rects and ellipses only turn in
 * quarter steps here; the caller converts them to paths for other angles.
 */
export function rotateShape(node: SvgNode, degrees: number, center: Point): Record<string, string> {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const map = (p: Point): Point => {
    const dx = p[0] - center[0];
    const dy = p[1] - center[1];
    return [center[0] + dx * cos - dy * sin, center[1] + dx * sin + dy * cos];
  };
  const quarter = Math.round(degrees / 90) % 2 !== 0;
  switch (turnsAsBox(node) ? 'image' : node.tag) {
    case 'image': {
      // A picture can't be redrawn turned: its box moves round the centre and it carries its angle, like Figma's.
      const w = num(node, 'width');
      const h = num(node, 'height');
      const c = map([num(node, 'x') + w / 2, num(node, 'y') + h / 2]);
      const deg = (((imageAngle(node) + degrees) % 360) + 360) % 360;
      return { x: P(c[0] - w / 2), y: P(c[1] - h / 2), transform: Math.abs(deg) < 1e-6 ? '' : `rotate(${P(deg)} ${P(c[0])} ${P(c[1])})` };
    }
    case 'path':
      return {
        d: serializePath(mapPath(parsePath(attr(node, 'd') ?? ''), map, false, (a) => [a[0], a[1], (a[2] + degrees) % 360, a[3], a[4]])),
      };
    case 'ellipse': {
      const out = mapShape(node, map);
      const arc = arcOf(node);
      if (arc) out[ARC_ATTR] = `${P((((arc.start + degrees) % 360) + 360) % 360)} ${arc.sweep} ${arc.ratio}`;
      if (quarter) {
        out.rx = P(num(node, 'ry'));
        out.ry = P(num(node, 'rx'));
      }
      return out;
    }
    case 'rect': {
      const out = mapShape(node, map);
      if (quarter && attr(node, 'rx') !== undefined && attr(node, 'ry') !== undefined) {
        out.rx = P(num(node, 'ry'));
        out.ry = P(num(node, 'rx'));
      }
      return out;
    }
    default:
      return mapShape(node, map);
  }
}
