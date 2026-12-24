import { tightPathBounds } from './vector';
import { deletePathPoint, fmt, mapPath, parsePath, pathHandles, serializePath, setPathPoint, type Point, type PointRole } from './pathData';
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

export function shapeHandles(node: SvgNode): ShapeHandle[] {
  switch (node.tag) {
    case 'path':
      return pathHandles(parsePath(attr(node, 'd') ?? '')).map((h) => ({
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
  switch (node.tag) {
    case 'path':
      return attr(node, 'd') ?? '';
    case 'line':
      return `M${f(num(node, 'x1'))} ${f(num(node, 'y1'))}L${f(num(node, 'x2'))} ${f(num(node, 'y2'))}`;
    case 'polyline':
    case 'polygon': {
      const pts = polyPoints(node);
      if (!pts.length) return null;
      const body = pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join('');
      return node.tag === 'polygon' ? `${body}Z` : body;
    }
    case 'circle':
    case 'ellipse': {
      const cx = num(node, 'cx');
      const cy = num(node, 'cy');
      const rx = node.tag === 'circle' ? num(node, 'r') : num(node, 'rx');
      const ry = node.tag === 'circle' ? num(node, 'r') : num(node, 'ry');
      return `M${f(cx - rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)}Z`;
    }
    case 'rect': {
      const x = num(node, 'x');
      const y = num(node, 'y');
      const w = num(node, 'width');
      const h = num(node, 'height');
      const rx = Math.min(num(node, 'rx', num(node, 'ry')), w / 2);
      const ry = Math.min(num(node, 'ry', rx), h / 2);
      if (rx <= 0 || ry <= 0) return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`;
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
  switch (node.tag) {
    case 'path':
      return {
        d: serializePath(mapPath(parsePath(attr(node, 'd') ?? ''), map, false, (a) => [a[0], a[1], (a[2] + degrees) % 360, a[3], a[4]])),
      };
    case 'ellipse': {
      const out = mapShape(node, map);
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
