import { mapShape } from './shapes';
import { fmt, parsePath, serializePath, type Point, type Segment } from './pathData';
import { applyEdits, attr, inherited, parseSvg, removeNodeEdit, setAttrEdit, viewBoxOf, type SvgDoc, type SvgNode } from './svgDoc';

/**
 * Vector edit mode, like Figma's: bend a segment, cut a path at any spot, erase a segment, pick points with a lasso,
 * and pixel-fit an icon. Every tool works on a path written with only M, L, C and Z, so arcs, quadratics and the
 * short forms are turned into those first.
 */

/** A segment with absolute points: M, L, C or Z only. */
export type VSeg = { cmd: 'M' | 'L' | 'C' | 'Z'; end?: Point; c1?: Point; c2?: Point };

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Collects, while normalising, the curves that came from arcs and the arcs' exact outermost points. */
type ArcNotes = { fromArc: Set<VSeg>; extremes: Point[] };

/** SVG arc to cubic curves (the endpoint-to-centre conversion from the SVG spec), a quarter turn at most each. */
function arcToCubics(from: Point, arc: NonNullable<Segment['arc']>, to: Point, notes?: ArcNotes): VSeg[] {
  let [rx, ry] = [Math.abs(arc[0]), Math.abs(arc[1])];
  const phi = (arc[2] * Math.PI) / 180;
  const [large, sweep] = [arc[3], arc[4]];
  if (!rx || !ry || (from[0] === to[0] && from[1] === to[1])) return [{ cmd: 'L', end: to }];
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from[0] - to[0]) / 2;
  const dy = (from[1] - to[1]) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cx1 = (k * rx * y1) / ry;
  const cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2;
  const cy = sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const th1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dth = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dth > 0) dth -= 2 * Math.PI;
  if (sweep && dth < 0) dth += 2 * Math.PI;
  const at = (t: number): Point => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  if (notes) {
    // The arc's leftmost, rightmost, top and bottom spots, exactly (where its x or y turns round).
    const tx = Math.atan2(-ry * sin, rx * cos);
    const ty = Math.atan2(ry * cos, rx * sin);
    for (const base of [tx, ty]) {
      for (let k = -4; k <= 4; k++) {
        const t = base + k * Math.PI;
        const u = dth > 0 ? t - th1 : th1 - t;
        if (u > 0 && u < Math.abs(dth)) notes.extremes.push(at(t));
      }
    }
  }
  const n = Math.max(1, Math.ceil(Math.abs(dth) / (Math.PI / 2)));
  const step = dth / n;
  const kk = (4 / 3) * Math.tan(step / 4);
  const d = (t: number): Point => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  const out: VSeg[] = [];
  for (let i = 0; i < n; i++) {
    const a = th1 + i * step;
    const b = a + step;
    const p0 = at(a);
    const p3 = i === n - 1 ? to : at(b);
    const d0 = d(a);
    const d1 = d(b);
    out.push({ cmd: 'C', c1: [p0[0] + kk * d0[0], p0[1] + kk * d0[1]], c2: [p3[0] - kk * d1[0], p3[1] - kk * d1[1]], end: p3 });
  }
  if (notes) for (const s of out) notes.fromArc.add(s);
  return out;
}

/** Any path data as M / L / C / Z with absolute points. */
export function normalizePath(d: string, notes?: ArcNotes): VSeg[] {
  const out: VSeg[] = [];
  let cur: Point = [0, 0];
  let start: Point = [0, 0];
  let lastC: Point | null = null;
  let lastQ: Point | null = null;
  for (const s of parsePath(d)) {
    const end = s.end;
    let nextC: Point | null = null;
    let nextQ: Point | null = null;
    switch (s.cmd) {
      case 'M':
        out.push({ cmd: 'M', end: end! });
        start = end!;
        break;
      case 'L':
        out.push({ cmd: 'L', end: end! });
        break;
      case 'C':
        out.push({ cmd: 'C', c1: s.c1!, c2: s.c2!, end: end! });
        nextC = s.c2!;
        break;
      case 'S': {
        const c1: Point = lastC ? [2 * cur[0] - lastC[0], 2 * cur[1] - lastC[1]] : cur;
        out.push({ cmd: 'C', c1, c2: s.c2!, end: end! });
        nextC = s.c2!;
        break;
      }
      case 'Q':
      case 'T': {
        const q: Point = s.cmd === 'Q' ? s.c1! : lastQ ? [2 * cur[0] - lastQ[0], 2 * cur[1] - lastQ[1]] : cur;
        out.push({ cmd: 'C', c1: lerp(cur, q, 2 / 3), c2: lerp(end!, q, 2 / 3), end: end! });
        nextQ = q;
        break;
      }
      case 'A':
        out.push(...arcToCubics(cur, s.arc!, end!, notes));
        break;
      case 'Z':
        out.push({ cmd: 'Z' });
        break;
    }
    lastC = nextC;
    lastQ = nextQ;
    cur = s.cmd === 'Z' ? start : end!;
  }
  return out;
}

/**
 * A path's true outline box, like Figma's: the drawing itself, not its curve handles. Arcs count exactly (a ring
 * drawn with arcs is as wide as the ring), and curves by where they turn.
 */
/**
 * Bounds already worked out, by path data (the same outline always has the same bounds). Zooming, picking or moving
 * a few shapes in a file of thousands worked every shape's bounds out again on each frame.
 */
const boundsCache = new Map<string, [number, number, number, number] | null>();
const BOUNDS_CACHE_MAX = 20000;

export function tightPathBounds(d: string): [number, number, number, number] | null {
  const hit = boundsCache.get(d);
  if (hit !== undefined) return hit && [hit[0], hit[1], hit[2], hit[3]];
  const box = pathBoundsOf(d);
  if (boundsCache.size >= BOUNDS_CACHE_MAX) boundsCache.clear();
  boundsCache.set(d, box);
  return box && [box[0], box[1], box[2], box[3]];
}

function pathBoundsOf(d: string): [number, number, number, number] | null {
  const notes: ArcNotes = { fromArc: new Set(), extremes: [] };
  const segs = normalizePath(d, notes);
  const pts: Point[] = [...notes.extremes];
  let cur: Point = [0, 0];
  let start: Point = [0, 0];
  for (const s of segs) {
    if (s.cmd === 'M') start = s.end!;
    if (s.cmd === 'Z') {
      cur = start;
      continue;
    }
    pts.push(s.end!);
    if (s.cmd === 'C' && !notes.fromArc.has(s)) {
      // Where the curve turns round in x or in y: the roots of its derivative.
      for (const ax of [0, 1]) {
        const [p0, p1, p2, p3] = [cur[ax], s.c1![ax], s.c2![ax], s.end![ax]];
        const a = p3 - 3 * p2 + 3 * p1 - p0;
        const b = 2 * (p2 - 2 * p1 + p0);
        const c = p1 - p0;
        const roots: number[] = [];
        if (Math.abs(a) < 1e-12) {
          if (Math.abs(b) > 1e-12) roots.push(-c / b);
        } else {
          const disc = b * b - 4 * a * c;
          if (disc >= 0) roots.push((-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a));
        }
        for (const t of roots) if (t > 0 && t < 1) pts.push(pointOn({ index: 0, p0: cur, c1: s.c1!, c2: s.c2!, p3: s.end!, curve: true }, t));
      }
    }
    cur = s.end!;
  }
  if (!pts.length) return null;
  const r = (v: number) => Math.round(v * 1e6) / 1e6;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [r(Math.min(...xs)), r(Math.min(...ys)), r(Math.max(...xs)), r(Math.max(...ys))];
}

export function writePath(segs: VSeg[]): string {
  return serializePath(segs.map((s) => ({ ...s, rel: false })) as Segment[]);
}

/** Where each segment starts, and where its subpath started (a Z draws back to that). */
function startsOf(segs: VSeg[]): { from: Point[]; sub: Point[] } {
  const from: Point[] = [];
  const sub: Point[] = [];
  let cur: Point = [0, 0];
  let start: Point = [0, 0];
  for (const s of segs) {
    if (s.cmd === 'M') start = s.end!;
    from.push(cur);
    sub.push(start);
    cur = s.cmd === 'Z' ? start : s.end!;
  }
  return { from, sub };
}

/** A drawable piece of the path: a line, a curve, or a close that draws back to the start. */
export type Piece = { index: number; p0: Point; c1: Point; c2: Point; p3: Point; curve: boolean };

export function piecesOf(segs: VSeg[]): Piece[] {
  const { from, sub } = startsOf(segs);
  const out: Piece[] = [];
  segs.forEach((s, i) => {
    if (s.cmd === 'M') return;
    const p0 = from[i];
    const p3 = s.cmd === 'Z' ? sub[i] : s.end!;
    if (s.cmd === 'Z' && Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) < 1e-9) return;
    if (s.cmd === 'C') out.push({ index: i, p0, c1: s.c1!, c2: s.c2!, p3, curve: true });
    else out.push({ index: i, p0, c1: lerp(p0, p3, 1 / 3), c2: lerp(p0, p3, 2 / 3), p3, curve: false });
  });
  return out;
}

export function pointOn(pc: Piece, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * pc.p0[0] + b * pc.c1[0] + c * pc.c2[0] + d * pc.p3[0], a * pc.p0[1] + b * pc.c1[1] + c * pc.c2[1] + d * pc.p3[1]];
}

/** The piece's own path data, for drawing it on its own. */
export const pieceD = (pc: Piece) =>
  pc.curve
    ? `M${fmt(pc.p0[0])} ${fmt(pc.p0[1])}C${fmt(pc.c1[0])} ${fmt(pc.c1[1])} ${fmt(pc.c2[0])} ${fmt(pc.c2[1])} ${fmt(pc.p3[0])} ${fmt(pc.p3[1])}`
    : `M${fmt(pc.p0[0])} ${fmt(pc.p0[1])}L${fmt(pc.p3[0])} ${fmt(pc.p3[1])}`;

/**
 * Where a straight line from `a` to `b` crosses a piece, as parameters along the piece (not at its very ends, which
 * are points already). Like Figma's drag-to-cut.
 */
export function crossings(pc: Piece, a: Point, b: Point): number[] {
  const N = pc.curve ? 64 : 1;
  const out: number[] = [];
  const [ux, uy] = [b[0] - a[0], b[1] - a[1]];
  let prev = pointOn(pc, 0);
  for (let i = 1; i <= N; i++) {
    const cur = pc.curve ? pointOn(pc, i / N) : pc.p3;
    const [vx, vy] = [cur[0] - prev[0], cur[1] - prev[1]];
    const den = ux * vy - uy * vx;
    if (Math.abs(den) > 1e-12) {
      const s = ((prev[0] - a[0]) * vy - (prev[1] - a[1]) * vx) / den; // along a→b
      const r = ((prev[0] - a[0]) * uy - (prev[1] - a[1]) * ux) / den; // along this bit of the piece
      if (s >= 0 && s <= 1 && r >= 0 && r < 1) {
        const t = (i - 1 + r) / N;
        if (t > 0.002 && t < 0.998 && !out.some((o) => Math.abs(o - t) < 1e-4)) out.push(t);
      }
    }
    prev = cur;
  }
  return out;
}

/** The nearest spot on a piece: its parameter, the point, and the distance. */
export function nearestOn(pc: Piece, p: Point): { t: number; at: Point; dist: number } {
  let best = 0;
  let bestD = Infinity;
  const N = 48;
  for (let i = 0; i <= N; i++) {
    const q = pointOn(pc, i / N);
    const dd = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
    if (dd < bestD) {
      bestD = dd;
      best = i / N;
    }
  }
  let lo = Math.max(0, best - 1 / N);
  let hi = Math.min(1, best + 1 / N);
  for (let k = 0; k < 24; k++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    const d1 = (pointOn(pc, m1)[0] - p[0]) ** 2 + (pointOn(pc, m1)[1] - p[1]) ** 2;
    const d2 = (pointOn(pc, m2)[0] - p[0]) ** 2 + (pointOn(pc, m2)[1] - p[1]) ** 2;
    if (d1 < d2) hi = m2;
    else lo = m1;
  }
  const t = (lo + hi) / 2;
  const at = pointOn(pc, t);
  return { t, at, dist: Math.hypot(at[0] - p[0], at[1] - p[1]) };
}

/** A piece's whole length. */
export const pieceLength = (pc: Piece) => lengthTo(pc, 1);

/** A piece's length, measured along it (curves by sampling). */
function lengthTo(pc: Piece, t: number): number {
  if (!pc.curve) return Math.hypot(pc.p3[0] - pc.p0[0], pc.p3[1] - pc.p0[1]) * t;
  const N = 64;
  let len = 0;
  let prev = pc.p0;
  for (let i = 1; i <= N; i++) {
    const q = pointOn(pc, (t * i) / N);
    len += Math.hypot(q[0] - prev[0], q[1] - prev[1]);
    prev = q;
  }
  return len;
}

/**
 * Where Cut will cut for a pointer at `p`: on a straight line the spot lands on whole pixels (`step` long) from its
 * start, and on a curve near its middle it takes the middle, so cuts stay crisp. `free` (⌘) keeps the exact spot.
 * Also gives the length on each side of the cut, for the ruler-like labels.
 */
export function cutSpot(pc: Piece, p: Point, step: number, free = false): { t: number; at: Point; before: number; after: number } {
  let { t } = nearestOn(pc, p);
  const total = lengthTo(pc, 1);
  if (!free && step > 0) {
    if (!pc.curve && total >= step * 2) {
      const d = Math.min(total - step, Math.max(step, Math.round((t * total) / step) * step));
      t = d / total;
    } else if (pc.curve && Math.abs(lengthTo(pc, t) - total / 2) < step / 2) t = 0.5;
  }
  t = Math.min(0.999, Math.max(0.001, t));
  const before = lengthTo(pc, t);
  return { t, at: pointOn(pc, t), before, after: total - before };
}

/**
 * Bend: drags the spot at `t` on a segment to `target`, turning a line into a curve. The pull is shared between the
 * two control points by how near the spot is to each end, so the curve follows the pointer (Inkscape's weighting).
 */
export function bendSegment(segs: VSeg[], index: number, t: number, target: Point): VSeg[] {
  const pc = piecesOf(segs).find((p) => p.index === index);
  if (!pc) return segs;
  const tt = Math.min(0.98, Math.max(0.02, t));
  const at = pointOn(pc, tt);
  const delta: Point = [target[0] - at[0], target[1] - at[1]];
  const weight = tt <= 1 / 6 ? 0 : tt <= 0.5 ? ((6 * tt - 1) / 2) ** 3 / 2 : tt <= 5 / 6 ? (1 - ((6 * (1 - tt) - 1) / 2) ** 3) / 2 + 0.5 : 1;
  const k0 = (1 - weight) / (3 * tt * (1 - tt) * (1 - tt));
  const k1 = weight / (3 * tt * tt * (1 - tt));
  const c1: Point = [pc.c1[0] + delta[0] * k0, pc.c1[1] + delta[1] * k0];
  const c2: Point = [pc.c2[0] + delta[0] * k1, pc.c2[1] + delta[1] * k1];
  const curve: VSeg = { cmd: 'C', c1, c2, end: pc.p3 };
  const out = segs.slice();
  if (segs[index].cmd === 'Z') out.splice(index, 0, curve);
  else out[index] = curve;
  return out;
}

/** Cut: adds a point at `t` on a segment. Returns the new segments and the index of the segment ending there. */
export function insertPointAt(segs: VSeg[], index: number, t: number): { segs: VSeg[]; at: number } {
  const pc = piecesOf(segs).find((p) => p.index === index);
  if (!pc) return { segs, at: -1 };
  const out = segs.slice();
  let first: VSeg;
  let second: VSeg;
  if (pc.curve) {
    const a = lerp(pc.p0, pc.c1, t);
    const b = lerp(pc.c1, pc.c2, t);
    const c = lerp(pc.c2, pc.p3, t);
    const ab = lerp(a, b, t);
    const bc = lerp(b, c, t);
    const mid = lerp(ab, bc, t);
    first = { cmd: 'C', c1: a, c2: ab, end: mid };
    second = { cmd: 'C', c1: bc, c2: c, end: pc.p3 };
  } else {
    first = { cmd: 'L', end: lerp(pc.p0, pc.p3, t) };
    second = { cmd: 'L', end: pc.p3 };
  }
  if (segs[index].cmd === 'Z') out.splice(index, 0, first);
  else out.splice(index, 1, first, second);
  return { segs: out, at: index };
}

/** Opens the path at the end of segment `index`: the path is cut in two there (or a loop opens there). */
export function cutAfter(segs: VSeg[], index: number): VSeg[] {
  const end = segs[index]?.end;
  if (!end) return segs;
  // Find the subpath around the cut.
  let m = index;
  while (m > 0 && segs[m].cmd !== 'M') m--;
  let e = index + 1;
  while (e < segs.length && segs[e].cmd !== 'M') e++;
  const sub = segs.slice(m, e);
  const closed = sub[sub.length - 1]?.cmd === 'Z';
  const k = index - m;
  let replaced: VSeg[];
  if (!closed) {
    const head = sub.slice(0, k + 1);
    const tail = sub.slice(k + 1);
    replaced = [...head, ...(tail.length ? [{ cmd: 'M' as const, end }, ...tail] : [])];
  } else {
    // A loop: it becomes one open line that starts and ends at the cut.
    const start = sub[0].end!;
    const edges = sub.slice(1, -1);
    const last = edges[edges.length - 1]?.end ?? start;
    if (Math.hypot(last[0] - start[0], last[1] - start[1]) > 1e-9) edges.push({ cmd: 'L', end: start });
    const j = k - 1;
    replaced = [{ cmd: 'M', end }, ...edges.slice(j + 1), ...edges.slice(0, j + 1)];
  }
  return [...segs.slice(0, m), ...replaced, ...segs.slice(e)];
}

/**
 * The points Cut can split a path at, like Figma's Cut clicked on a point: every corner of a loop (its start too),
 * and every point inside a line but not its two ends (cutting there would split nothing). `index` is the segment
 * that ends at the point, for `cutAfter`.
 */
export function cuttablePoints(segs: VSeg[]): { index: number; at: Point }[] {
  const out: { index: number; at: Point }[] = [];
  let m = 0;
  while (m < segs.length) {
    let e = m + 1;
    while (e < segs.length && segs[e].cmd !== 'M') e++;
    const closed = segs[e - 1]?.cmd === 'Z';
    const start = segs[m].end;
    if (start) {
      if (closed) {
        out.push({ index: m, at: start });
        for (let i = m + 1; i < e; i++) {
          const p = segs[i].end;
          if (segs[i].cmd === 'Z' || !p || Math.hypot(p[0] - start[0], p[1] - start[1]) < 1e-9) continue;
          out.push({ index: i, at: p });
        }
      } else for (let i = m + 1; i < e - 1; i++) if (segs[i].end) out.push({ index: i, at: segs[i].end! });
    }
    m = e;
  }
  return out;
}

/** Erase: removes one segment. A loop opens there; a line splits in two. Empty pieces go. */
export function eraseSegment(segs: VSeg[], index: number): VSeg[] {
  const s = segs[index];
  if (!s || s.cmd === 'M') return segs;
  let m = index;
  while (m > 0 && segs[m].cmd !== 'M') m--;
  let e = index + 1;
  while (e < segs.length && segs[e].cmd !== 'M') e++;
  const sub = segs.slice(m, e);
  const closed = sub[sub.length - 1]?.cmd === 'Z';
  const k = index - m;
  let replaced: VSeg[];
  if (!closed) {
    const head = sub.slice(0, k);
    const tail = sub.slice(k + 1);
    replaced = [...(head.length > 1 ? head : []), ...(tail.length ? [{ cmd: 'M' as const, end: s.end! }, ...tail] : [])];
  } else {
    const start = sub[0].end!;
    const edges = sub.slice(1, -1);
    const last = edges[edges.length - 1]?.end ?? start;
    const hasClose = Math.hypot(last[0] - start[0], last[1] - start[1]) > 1e-9;
    if (s.cmd === 'Z') replaced = sub.slice(0, -1);
    else {
      if (hasClose) edges.push({ cmd: 'L', end: start });
      const j = k - 1;
      replaced = [{ cmd: 'M', end: edges[j].end! }, ...edges.slice(j + 1), ...edges.slice(0, j)];
    }
  }
  // Drop moves that draw nothing.
  const all = [...segs.slice(0, m), ...replaced, ...segs.slice(e)];
  return all.filter((x, i) => x.cmd !== 'M' || (all[i + 1] && all[i + 1].cmd !== 'M'));
}

/** Writes new path data onto a path (or removes the path when nothing drawable is left). */
export function setPathSegs(source: string, nodeId: number, segs: VSeg[]): string {
  const doc = parseSvg(source);
  const node = doc.nodes[nodeId];
  if (!node) return source;
  if (!segs.some((s) => s.cmd !== 'M' && s.cmd !== 'Z')) return applyEdits(source, [removeNodeEdit(source, node)]);
  return applyEdits(source, [setAttrEdit(node, 'd', writePath(segs))]);
}

export function pathSegs(doc: SvgDoc, nodeId: number): VSeg[] {
  const n = doc.nodes[nodeId];
  return n?.tag === 'path' ? normalizePath(attr(n, 'd') ?? '') : [];
}

/** Lasso: whether a point is inside a drawn loop. */
export function insidePolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Pixel fit: every point onto the pixel grid, so the icon renders crisp. Lines with an odd pixel width sit on half
 * pixels (their edges then land on whole pixels). Curve handles move with their points, so curves keep their shape.
 */
export function pixelFit(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const [vx, vy, vw] = viewBoxOf(doc);
  const iconPx = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw;
  const step = vw / iconPx;
  const edits = ids.flatMap((id) => {
    const n = doc.nodes[id];
    if (!n) return [];
    const stroke = inherited(doc, n, 'stroke');
    const w = parseFloat(inherited(doc, n, 'stroke-width') ?? '1') / step;
    const half = stroke && stroke !== 'none' && Math.round(w) % 2 === 1 ? step / 2 : 0;
    const snap = (p: Point): Point => [
      Number((Math.round((p[0] - vx - half) / step) * step + vx + half).toFixed(4)),
      Number((Math.round((p[1] - vy - half) / step) * step + vy + half).toFixed(4)),
    ];
    if (n.tag !== 'path') return [mapShape(n, snap)].flatMap((u) => Object.entries(u).map(([k, v]) => setAttrEdit(n, k, v)));
    const segs = normalizePath(attr(n, 'd') ?? '');
    let cur: Point = [0, 0];
    let curFixed: Point = [0, 0];
    let start: Point = [0, 0];
    let startFixed: Point = [0, 0];
    const out = segs.map((s) => {
      if (s.cmd === 'Z') {
        cur = start;
        curFixed = startFixed;
        return s;
      }
      const end = snap(s.end!);
      const moved: VSeg = { ...s, end };
      if (s.cmd === 'C') {
        moved.c1 = [s.c1![0] + curFixed[0] - cur[0], s.c1![1] + curFixed[1] - cur[1]];
        moved.c2 = [s.c2![0] + end[0] - s.end![0], s.c2![1] + end[1] - s.end![1]];
      }
      if (s.cmd === 'M') {
        start = s.end!;
        startFixed = end;
      }
      cur = s.end!;
      curFixed = end;
      return moved;
    });
    return [setAttrEdit(n, 'd', writePath(out))];
  });
  return applyEdits(source, edits);
}

export const isPathNode = (n: SvgNode | undefined) => n?.tag === 'path';
