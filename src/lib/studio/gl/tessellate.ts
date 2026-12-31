/**
 * Shapes as triangles for the graphics card, like Figma's renderer: a path's outline flattened into straight lines,
 * its fill cut into triangles (holes and all, following its fill rule), its stroke widened into triangles with the
 * SVG joins and caps. Everything is in the drawing's units; nothing here touches the page.
 */
import type { Point } from '../pathData';
import { normalizePath } from '../vector';

/** A flattened subpath: its points, and whether it closes back to its start. */
export type Contour = { pts: Point[]; closed: boolean };

/**
 * Path data as flattened subpaths. Curves are cut into lines no further than `tol` from the true curve (in the
 * drawing's units), so they look smooth at the zoom they're drawn for.
 */
export function flatten(d: string, tol: number, m?: [number, number, number, number, number, number]): Contour[] {
  const out: Contour[] = [];
  let cur: Contour | null = null;
  let at: Point = [0, 0];
  const map = (p: Point): Point => (m ? [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]] : p);
  const push = (p: Point) => {
    if (!cur) {
      cur = { pts: [map(at)], closed: false };
      out.push(cur);
    }
    const q = map(p);
    const last = cur.pts[cur.pts.length - 1];
    if (Math.abs(last[0] - q[0]) > 1e-9 || Math.abs(last[1] - q[1]) > 1e-9) cur.pts.push(q);
  };
  for (const s of normalizePath(d)) {
    if (s.cmd === 'M') {
      cur = null;
      at = s.end!;
    } else if (s.cmd === 'L') {
      push(s.end!);
      at = s.end!;
    } else if (s.cmd === 'C') {
      const [p0, p1, p2, p3] = [at, s.c1!, s.c2!, s.end!];
      // How many lines: from how far the curve bends away from its chord (a flat curve needs one).
      const dd = Math.max(Math.hypot(p0[0] - 2 * p1[0] + p2[0], p0[1] - 2 * p1[1] + p2[1]), Math.hypot(p1[0] - 2 * p2[0] + p3[0], p1[1] - 2 * p2[1] + p3[1]));
      const n = Math.min(256, Math.max(1, Math.ceil(Math.sqrt((3 * dd) / (4 * Math.max(tol, 1e-9))))));
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const u = 1 - t;
        const a = u * u * u;
        const b = 3 * u * u * t;
        const c = 3 * u * t * t;
        const e = t * t * t;
        push([a * p0[0] + b * p1[0] + c * p2[0] + e * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + e * p3[1]]);
      }
      at = p3;
    } else if (s.cmd === 'Z') {
      if (cur) {
        const c: Contour = cur;
        c.closed = true;
        at = unmap(c.pts[0], m) ?? at;
      }
      cur = null;
    }
  }
  return out.filter((c) => c.pts.length > 1);
}

function unmap(p: Point, m?: [number, number, number, number, number, number]): Point | null {
  if (!m) return p;
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return null;
  const x = p[0] - m[4];
  const y = p[1] - m[5];
  return [(m[3] * x - m[2] * y) / det, (-m[1] * x + m[0] * y) / det];
}

/** Twice the signed area (positive when the points turn clockwise on screen, y pointing down). */
export function area2(pts: Point[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]);
  return a;
}

function inside(p: Point, pts: Point[]): boolean {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Drops repeated and in-line points (they'd make zero-size triangles and stall the cutting). */
function clean(pts: Point[]): Point[] {
  let out = pts.filter((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length];
    return Math.abs(p[0] - q[0]) > 1e-9 || Math.abs(p[1] - q[1]) > 1e-9;
  });
  for (let changed = true; changed && out.length > 3;) {
    changed = false;
    const next: Point[] = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length];
      const c = out[(i + 1) % out.length];
      const scale = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      if (Math.abs(cross(a, out[i], c)) / scale < 1e-9 * Math.max(1, scale)) changed = true;
      else next.push(out[i]);
    }
    out = next;
  }
  return out;
}

/**
 * Cuts a polygon with holes into triangles (ear clipping, holes joined to the outline first by a bridge). Returns the
 * triangles' points (x, y, x, y, … three points a triangle), or null if the polygon is too tangled to cut cleanly.
 */
export function triangulate(outer: Point[], holes: Point[][] = []): number[] | null {
  let poly = clean(outer);
  if (poly.length < 3) return [];
  if (area2(poly) < 0) poly = poly.slice().reverse();
  const hs = holes
    .map((h) => clean(h))
    .filter((h) => h.length >= 3)
    .map((h) => (area2(h) > 0 ? h.slice().reverse() : h));
  // Holes from the right-most first, like earcut: each joins the outline at the nearest point it can see to its right.
  hs.sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])));
  for (const h of hs) {
    const hi = h.reduce((best, p, k) => (p[0] > h[best][0] ? k : best), 0);
    const H = h[hi];
    // The bridge runs straight right from the hole's right-most point to the first outline edge it meets: nothing
    // can lie between, so it crosses nothing. Edges are half-open in y, so a ray through a corner meets one edge.
    let bestX = Infinity;
    let edge = -1;
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % poly.length];
      if (a[1] > H[1] === b[1] > H[1]) continue;
      const x = a[0] + ((H[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
      if (x >= H[0] && x < bestX) [bestX, edge] = [x, k];
    }
    if (edge < 0) return null;
    const I: Point = [bestX, H[1]];
    const ring = [...h.slice(hi), ...h.slice(0, hi), H];
    poly = [...poly.slice(0, edge + 1), I, ...ring, I, ...poly.slice(edge + 1)];
  }

  const n = poly.length;
  const prev = new Int32Array(n);
  const next = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    prev[i] = (i + n - 1) % n;
    next[i] = (i + 1) % n;
  }
  const tris: number[] = [];
  let left = n;
  let i = 0;
  let stall = 0;
  const same = (p: Point, q: Point) => p[0] === q[0] && p[1] === q[1];
  while (left > 3) {
    const a = poly[prev[i]];
    const b = poly[i];
    const c = poly[next[i]];
    let ear = cross(a, b, c) > 0;
    if (ear) {
      for (let k = next[next[i]]; k !== prev[i]; k = next[k]) {
        const p = poly[k];
        if (same(p, a) || same(p, b) || same(p, c)) continue;
        if (cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0) {
          ear = false;
          break;
        }
      }
    }
    if (ear) {
      tris.push(a[0], a[1], b[0], b[1], c[0], c[1]);
      next[prev[i]] = next[i];
      prev[next[i]] = prev[i];
      left--;
      i = next[i];
      stall = 0;
    } else {
      // A zero-size corner (a bridge's two sides): drop it.
      if (Math.abs(cross(a, b, c)) < 1e-12) {
        next[prev[i]] = next[i];
        prev[next[i]] = prev[i];
        left--;
        i = next[i];
        stall = 0;
        continue;
      }
      i = next[i];
      if (++stall > left) return null;
    }
  }
  if (left === 3) {
    const a = poly[prev[i]];
    const b = poly[i];
    const c = poly[next[i]];
    if (Math.abs(cross(a, b, c)) > 0) tris.push(a[0], a[1], b[0], b[1], c[0], c[1]);
  }
  return tris;
}

const triArea = (t: number[]) => {
  let s = 0;
  for (let i = 0; i < t.length; i += 6) s += Math.abs(cross([t[i], t[i + 1]], [t[i + 2], t[i + 3]], [t[i + 4], t[i + 5]]));
  return s / 2;
};

/**
 * Whether any two edges of the rings cross (a self-crossing outline, or two subpaths that overlap without one
 * holding the other). Edges that only touch don't count. Edges are bucketed on a grid, so big shapes stay quick.
 */
export function edgesCross(rings: Point[][]): boolean {
  const segs: [Point, Point, number, number][] = [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  rings.forEach((r, ri) => {
    for (let k = 0; k < r.length; k++) {
      const a = r[k];
      segs.push([a, r[(k + 1) % r.length], ri, k]);
      x0 = Math.min(x0, a[0]);
      y0 = Math.min(y0, a[1]);
      x1 = Math.max(x1, a[0]);
      y1 = Math.max(y1, a[1]);
    }
  });
  if (segs.length < 4) return false;
  const side = Math.max(1, Math.ceil(Math.sqrt(segs.length)));
  const cw = (x1 - x0) / side || 1;
  const ch = (y1 - y0) / side || 1;
  const cell = (v: number, o: number, c: number) => Math.min(side - 1, Math.max(0, Math.floor((v - o) / c)));
  const grid = new Map<number, number[]>();
  segs.forEach(([a, b], si) => {
    const gx0 = cell(Math.min(a[0], b[0]), x0, cw);
    const gx1 = cell(Math.max(a[0], b[0]), x0, cw);
    const gy0 = cell(Math.min(a[1], b[1]), y0, ch);
    const gy1 = cell(Math.max(a[1], b[1]), y0, ch);
    for (let gx = gx0; gx <= gx1; gx++)
      for (let gy = gy0; gy <= gy1; gy++) {
        const key = gy * side + gx;
        const list = grid.get(key);
        if (list) list.push(si);
        else grid.set(key, [si]);
      }
  });
  const crossing = (p: Point, q: Point, r: Point, t: Point) => {
    const d1 = cross(p, q, r);
    const d2 = cross(p, q, t);
    const d3 = cross(r, t, p);
    const d4 = cross(r, t, q);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  };
  for (const list of grid.values())
    for (let u = 0; u < list.length; u++)
      for (let v = u + 1; v < list.length; v++) {
        const A = segs[list[u]];
        const B = segs[list[v]];
        if (crossing(A[0], A[1], B[0], B[1])) return true;
      }
  return false;
}

/**
 * A shape's fill as triangles. Subpaths inside others become holes or more fill as the fill rule says (nonzero:
 * by which way they turn; evenodd: every other one). Null when the outline crosses itself or its subpaths cross each
 * other in a way the triangles can't follow: that shape is drawn by the SVG renderer instead.
 */
export function fillTriangles(contours: Contour[], rule: 'nonzero' | 'evenodd'): number[] | null {
  const rings = contours.map((c) => c.pts).filter((p) => p.length >= 3);
  if (!rings.length) return [];
  if (edgesCross(rings)) return null;
  const areas = rings.map(area2);
  const parents = rings.map((r, i) => rings.map((_, j) => j).filter((j) => j !== i && Math.abs(areas[j]) > Math.abs(areas[i]) && inside(r[0], rings[j])));
  const outers: number[] = [];
  const holeOf = new Map<number, number[]>();
  for (let i = 0; i < rings.length; i++) {
    if (!areas[i]) continue;
    const depth = parents[i].length;
    let isOuter: boolean;
    let isHole: boolean;
    if (rule === 'evenodd') {
      isOuter = depth % 2 === 0;
      isHole = !isOuter;
    } else {
      const outside = parents[i].reduce((s, j) => s + Math.sign(areas[j]), 0);
      const within = outside + Math.sign(areas[i]);
      isOuter = outside === 0 && within !== 0;
      isHole = outside !== 0 && within === 0;
    }
    if (isOuter) outers.push(i);
    else if (isHole) {
      // The hole belongs to the smallest fill outline around it.
      const owner = [...parents[i]].sort((a, b) => Math.abs(areas[a]) - Math.abs(areas[b]))[0];
      if (owner === undefined) continue;
      holeOf.set(owner, [...(holeOf.get(owner) ?? []), i]);
    }
  }
  const out: number[] = [];
  for (const o of outers) {
    // A hole is joined to its nearest fill outline; one inside another hole's island goes to that island instead.
    const holes = (holeOf.get(o) ?? []).filter((h) => parents[h].every((p) => p === o || !outers.includes(p) || Math.abs(areas[p]) >= Math.abs(areas[o])));
    const t = triangulate(
      rings[o],
      holes.map((h) => rings[h]),
    );
    if (!t) return null;
    // The triangles must cover the outline less its holes; if not, the outline crosses itself.
    const want = (Math.abs(areas[o]) - holes.reduce((s, h) => s + Math.abs(areas[h]), 0)) / 2;
    const got = triArea(t);
    if (Math.abs(got - want) > Math.max(1e-6, want * 0.002)) return null;
    out.push(...t);
  }
  return out;
}

/** The most edges, and edges times bands, that are cut into bands (more: the stencil is quicker). */
const BAND_EDGES = 1500;
const BAND_WORK = 400_000;

/**
 * Any fill, also one whose outline crosses itself, as triangles that never overlap: the shape is sliced at every corner
 * and crossing, and each slice filled by the rule. The slices are level once placed by `m`, and share their ends exactly,
 * so no gap shows between them. Null for one with too many edges.
 */
export function bandTriangles(contours: Contour[], rule: 'nonzero' | 'evenodd', m: [number, number, number, number, number, number]): Float32Array | null {
  // Each edge from its top end down, and which way it ran.
  const edges: { x0: number; y0: number; x1: number; y1: number; way: number }[] = [];
  const ys: number[] = [];
  for (const { pts } of contours) {
    const placed = pts.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
    placed.forEach((a, i) => {
      const b = placed[(i + 1) % placed.length];
      if (a[1] === b[1]) return;
      const [t, u, way] = a[1] < b[1] ? [a, b, 1] : [b, a, -1];
      edges.push({ x0: t[0], y0: t[1], x1: u[0], y1: u[1], way });
      ys.push(a[1], b[1]);
    });
  }
  if (edges.length > BAND_EDGES) return null;
  edges.sort((a, b) => a.y0 - b.y0);
  const at = (e: (typeof edges)[number], y: number) => (y <= e.y0 ? e.x0 : y >= e.y1 ? e.x1 : e.x0 + ((e.x1 - e.x0) * (y - e.y0)) / (e.y1 - e.y0));
  for (let i = 0; i < edges.length; i++) {
    const a = edges[i];
    for (let j = i + 1; j < edges.length && edges[j].y0 < a.y1; j++) {
      const b = edges[j];
      const lo = b.y0;
      const hi = Math.min(a.y1, b.y1);
      const d0 = at(a, lo) - at(b, lo);
      const d1 = at(a, hi) - at(b, hi);
      if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) ys.push(lo + ((hi - lo) * d0) / (d0 - d1));
    }
  }
  ys.sort((a, b) => a - b);
  const levels = ys.filter((y, i) => !i || y !== ys[i - 1]);
  if (levels.length * edges.length > BAND_WORK) return null;
  const out: number[] = [];
  // A slice goes on down while the same two edges bound it.
  let open = new Map<number, { l: number; r: number; y: number }>();
  const close = (s: { l: number; r: number; y: number }, y: number) => {
    const [l, r] = [edges[s.l], edges[s.r]];
    const [a, b, c, d] = [at(l, s.y), at(r, s.y), at(r, y), at(l, y)];
    if (b > a) out.push(a, s.y, b, s.y, c, y);
    if (c > d) out.push(a, s.y, c, y, d, y);
  };
  let from = 0;
  let live: number[] = [];
  for (let i = 0; i + 1 < levels.length; i++) {
    const [y0, y1] = [levels[i], levels[i + 1]];
    const mid = (y0 + y1) / 2;
    live = live.filter((e) => edges[e].y1 > y0);
    while (from < edges.length && edges[from].y0 <= y0) {
      if (edges[from].y1 > y0) live.push(from);
      from++;
    }
    const row = live.map((e) => ({ e, x: at(edges[e], mid) })).sort((a, b) => a.x - b.x);
    const next: typeof open = new Map();
    let wind = 0;
    let left = -1;
    for (const { e } of row) {
      const was = rule === 'evenodd' ? wind & 1 : wind;
      wind += edges[e].way;
      const now = rule === 'evenodd' ? wind & 1 : wind;
      if (!was && now) left = e;
      else if (was && !now) {
        const key = left * BAND_EDGES + e;
        const s = open.get(key);
        if (s) open.delete(key);
        next.set(key, s ?? { l: left, r: e, y: y0 });
      }
    }
    for (const s of open.values()) close(s, y0);
    open = next;
  }
  for (const s of open.values()) close(s, levels[levels.length - 1]);
  return new Float32Array(out);
}

/**
 * Contours cut into dashes, as SVG's stroke-dasharray does: `dashes` the on/off lengths (an even count), `offset`
 * where the pattern starts. A closed contour that's dashed at its start and its end keeps them as one piece, joined.
 */
export function dashed(contours: Contour[], dashes: number[], offset: number): Contour[] {
  const total = dashes.reduce((a, b) => a + b, 0);
  if (!(total > 0) || dashes.some((d) => d < 0)) return contours;
  const out: Contour[] = [];
  for (const c of contours) {
    const pts = c.closed && c.pts.length > 1 ? [...c.pts, c.pts[0]] : c.pts;
    if (pts.length < 2) continue;
    // Where the pattern stands at the start: which dash, and how far into it.
    let k = 0;
    let left = dashes[0];
    let phase = ((offset % total) + total) % total;
    while (phase > 0) {
      if (phase >= left) {
        phase -= left;
        k = (k + 1) % dashes.length;
        left = dashes[k];
      } else {
        left -= phase;
        phase = 0;
      }
    }
    const pieces: Point[][] = [];
    let cur: Point[] | null = k % 2 === 0 ? [pts[0]] : null;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      let done = 0;
      while (len - done > left) {
        done += left;
        const t = done / len;
        const at: Point = [ax + (bx - ax) * t, ay + (by - ay) * t];
        if (cur) {
          cur.push(at);
          pieces.push(cur);
          cur = null;
        } else cur = [at];
        k = (k + 1) % dashes.length;
        left = dashes[k];
        // (A zero-length gap or dash just moves on.)
        if (left === 0 && dashes.every((d) => d === 0)) break;
      }
      left -= len - done;
      if (cur) cur.push(pts[i + 1]);
    }
    if (cur && cur.length > 1) pieces.push(cur);
    // A closed line dashed across its start: the last piece runs on into the first.
    if (c.closed && pieces.length > 1 && cur && pieces[0].length > 1) {
      const last = pieces.pop()!;
      pieces[0] = [...last, ...pieces[0].slice(1)];
    }
    for (const p of pieces) if (p.length > 1) out.push({ pts: p, closed: false });
  }
  return out;
}

export type StrokeStyle = { width: number; join: 'miter' | 'round' | 'bevel'; cap: 'butt' | 'round' | 'square'; miterLimit: number };

/** A stroke widened into triangles, with SVG's joins and caps. `tol` sets how finely round joins and caps are cut. */
export function strokeTriangles(contours: Contour[], style: StrokeStyle, tol: number, anchors?: number[]): number[] {
  const out: number[] = [];
  // Each point's place on the line's middle (for a stretch that keeps the line's width, see artLayer).
  const at = (cx: number, cy: number, k: number) => {
    if (anchors) for (let i = 0; i < k; i++) anchors.push(cx, cy);
  };
  const hw = style.width / 2;
  if (!(hw > 0)) return out;
  const roundSteps = (angle: number) =>
    Math.max(2, Math.min(48, Math.ceil(Math.abs(angle) / (2 * Math.acos(Math.max(-1, Math.min(1, 1 - tol / Math.max(hw, 1e-9))))))));
  const fan = (c: Point, a0: number, a1: number) => {
    const n = roundSteps(a1 - a0);
    for (let k = 0; k < n; k++) {
      const t0 = a0 + ((a1 - a0) * k) / n;
      const t1 = a0 + ((a1 - a0) * (k + 1)) / n;
      out.push(c[0], c[1], c[0] + Math.cos(t0) * hw, c[1] + Math.sin(t0) * hw, c[0] + Math.cos(t1) * hw, c[1] + Math.sin(t1) * hw);
      at(c[0], c[1], 3);
    }
  };
  for (const c of contours) {
    const pts = c.closed ? clean(c.pts) : c.pts;
    const n = pts.length;
    if (n < 2) {
      continue;
    }
    const segs = c.closed ? n : n - 1;
    const dirs: Point[] = [];
    for (let i = 0; i < segs; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      dirs.push([(b[0] - a[0]) / len, (b[1] - a[1]) / len]);
    }
    for (let i = 0; i < segs; i++) {
      let a = pts[i];
      let b = pts[(i + 1) % n];
      const [dx, dy] = dirs[i];
      if (!c.closed && style.cap === 'square') {
        if (i === 0) a = [a[0] - dx * hw, a[1] - dy * hw];
        if (i === segs - 1) b = [b[0] + dx * hw, b[1] + dy * hw];
      }
      const nx = -dy * hw;
      const ny = dx * hw;
      out.push(a[0] + nx, a[1] + ny, b[0] + nx, b[1] + ny, b[0] - nx, b[1] - ny);
      out.push(a[0] + nx, a[1] + ny, b[0] - nx, b[1] - ny, a[0] - nx, a[1] - ny);
      if (anchors) anchors.push(a[0], a[1], b[0], b[1], b[0], b[1], a[0], a[1], b[0], b[1], a[0], a[1]);
    }
    // Joins between pieces.
    const joins = c.closed ? segs : segs - 1;
    for (let k = 0; k < joins; k++) {
      const i = c.closed ? k : k + 1;
      const p = pts[i % n];
      const d0 = dirs[(i - 1 + segs) % segs];
      const d1 = dirs[i % segs];
      const turn = d0[0] * d1[1] - d0[1] * d1[0];
      if (Math.abs(turn) < 1e-9 && d0[0] * d1[0] + d0[1] * d1[1] > 0) continue;
      // The outer side of the turn.
      const s = turn > 0 ? -1 : 1;
      const o0: Point = [p[0] - d0[1] * hw * s, p[1] + d0[0] * hw * s];
      const o1: Point = [p[0] - d1[1] * hw * s, p[1] + d1[0] * hw * s];
      if (style.join === 'round') {
        // The wedge on the outer side: the short way round from one piece's edge to the next (the long way would leave
        // a notch there, and cost a near-full circle of triangles at every point of a curve).
        const a0 = Math.atan2(o0[1] - p[1], o0[0] - p[0]);
        const v0x = o0[0] - p[0],
          v0y = o0[1] - p[1],
          v1x = o1[0] - p[0],
          v1y = o1[1] - p[1];
        fan(p, a0, a0 + Math.atan2(v0x * v1y - v0y * v1x, v0x * v1x + v0y * v1y));
        continue;
      }
      out.push(p[0], p[1], o0[0], o0[1], o1[0], o1[1]);
      at(p[0], p[1], 3);
      if (style.join === 'miter') {
        const cosHalf = Math.sqrt(Math.max(0, (1 + (d0[0] * d1[0] + d0[1] * d1[1])) / 2));
        const ratio = cosHalf > 1e-9 ? 1 / cosHalf : Infinity;
        if (ratio <= style.miterLimit) {
          // The miter tip: where the two outer edges meet.
          const t = hw * ratio;
          const bis: Point = [o0[0] + o1[0] - 2 * p[0], o0[1] + o1[1] - 2 * p[1]];
          const bl = Math.hypot(bis[0], bis[1]) || 1;
          const tip: Point = [p[0] + (bis[0] / bl) * t, p[1] + (bis[1] / bl) * t];
          out.push(o0[0], o0[1], tip[0], tip[1], o1[0], o1[1]);
          at(p[0], p[1], 3);
        }
      }
    }
    if (!c.closed && style.cap === 'round') {
      const [dx0, dy0] = dirs[0];
      const [dx1, dy1] = dirs[segs - 1];
      const a = Math.atan2(dy0, dx0);
      fan(pts[0], a + Math.PI / 2, a + (3 * Math.PI) / 2);
      const b = Math.atan2(dy1, dx1);
      fan(pts[n - 1], b - Math.PI / 2, b + Math.PI / 2);
    }
  }
  return out;
}
