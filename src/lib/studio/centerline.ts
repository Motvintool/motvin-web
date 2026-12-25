import { loadPaper, tidyD, type PaperLib } from './boolean';
import type { EditResult } from './edit';
import { pathMarkup } from './edit';
import { shapeToPathData } from './shapes';
import { applyEdits, inherited, parseSvg, SHAPE_TAGS, type SvgDoc, type SvgNode } from './svgDoc';

/**
 * Convert to stroke: the reverse of Outline stroke. A filled outline of a line drawing (an icon that was outlined, or
 * came from a font or a filled set) becomes real lines with a stroke again, so its width, ends and corners can be
 * changed like any drawn icon.
 *
 * How: the shape is drawn onto a fine grid, thinned down to its one-pixel middle line (the skeleton), and each piece
 * of that line is traced and redrawn as smooth curves and straight lines. How far the middle sits from the edges gives
 * the stroke width.
 */

type Poly = [number, number][];
type Grid = { w: number; h: number; x0: number; y0: number; px: number };

/** Fills the polygons onto a grid (pixel centres), with the nonzero or even-odd rule. */
export function rasterize(polys: Poly[], evenOdd: boolean, g: Grid): Uint8Array {
  const out = new Uint8Array(g.w * g.h);
  const edges: [number, number, number, number][] = [];
  for (const poly of polys)
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (a[1] !== b[1]) edges.push([a[0], a[1], b[0], b[1]]);
    }
  const hits: [number, number][] = [];
  for (let j = 0; j < g.h; j++) {
    const y = g.y0 + (j + 0.5) * g.px;
    hits.length = 0;
    for (const [ax, ay, bx, by] of edges) {
      if ((ay <= y && y < by) || (by <= y && y < ay)) hits.push([ax + ((y - ay) * (bx - ax)) / (by - ay), by > ay ? 1 : -1]);
    }
    hits.sort((p, q) => p[0] - q[0]);
    let wind = 0;
    for (let k = 0; k < hits.length - 1; k++) {
      wind += hits[k][1];
      const inside = evenOdd ? (k + 1) % 2 === 1 : wind !== 0;
      if (!inside) continue;
      const from = Math.max(0, Math.ceil((hits[k][0] - g.x0) / g.px - 0.5));
      const to = Math.min(g.w - 1, Math.ceil((hits[k + 1][0] - g.x0) / g.px - 0.5) - 1);
      for (let i = from; i <= to; i++) out[j * g.w + i] = 1;
    }
  }
  return out;
}

/** For each filled pixel, the distance (in pixels) to the nearest empty one (exact, Felzenszwalb & Huttenlocher). */
export function distanceField(img: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e12;
  const f = new Float64Array(Math.max(w, h));
  const d = new Float64Array(Math.max(w, h));
  const v = new Int32Array(Math.max(w, h));
  const z = new Float64Array(Math.max(w, h) + 1);
  const sq = new Float64Array(w * h);
  for (let k = 0; k < w * h; k++) sq[k] = img[k] ? INF : 0;
  const pass = (n: number) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let i = 0; i < w; i++) {
    for (let j = 0; j < h; j++) f[j] = sq[j * w + i];
    pass(h);
    for (let j = 0; j < h; j++) sq[j * w + i] = d[j];
  }
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) f[i] = sq[j * w + i];
    pass(w);
    for (let i = 0; i < w; i++) sq[j * w + i] = d[i];
  }
  const out = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) out[k] = Math.sqrt(sq[k]);
  return out;
}

// Neighbours clockwise from north: P2..P9 in Zhang–Suen's naming.
const RING: [number, number][] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

/** Thins a filled shape to its one-pixel middle line (Zhang–Suen), then drops the extra pixels at bends. */
export function skeletonize(src: Uint8Array, w: number, h: number, dist?: Float32Array): Uint8Array {
  const img = src.slice();
  const at = (i: number, j: number) => (i >= 0 && j >= 0 && i < w && j < h ? img[j * w + i] : 0);
  // The ridge of the distance field (the true middle) is kept: thinning alone eats a slanted line in from its ends.
  const ridge = new Uint8Array(w * h);
  // Only the deep middle counts (at least 3/4 of the usual half-width), not the little ridges every corner has.
  let deep = Infinity;
  if (dist) {
    const inside: number[] = [];
    for (let k = 0; k < w * h; k++) if (src[k]) inside.push(dist[k]);
    inside.sort((p, q) => p - q);
    deep = Math.max(3, (inside[Math.floor(inside.length * 0.95)] ?? 0) * 0.75);
  }
  if (dist)
    for (let j = 1; j < h - 1; j++)
      for (let i = 1; i < w - 1; i++) {
        const k = j * w + i;
        const d = dist[k];
        if (d < deep) continue;
        for (const [dx, dy] of [
          [1, 0],
          [0, 1],
          [1, 1],
          [1, -1],
        ])
          if (d >= dist[k + dy * w + dx] && d >= dist[k - dy * w - dx] && d > Math.min(dist[k + dy * w + dx], dist[k - dy * w - dx]) + 0.2) {
            ridge[k] = 1;
            break;
          }
      }
  let changed = true;
  const gone: number[] = [];
  while (changed) {
    changed = false;
    for (const step of [0, 1]) {
      gone.length = 0;
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          if (!img[j * w + i]) continue;
          const p = RING.map(([dx, dy]) => at(i + dx, j + dy));
          const b = p.reduce((s, x) => s + x, 0);
          if (b < 2 || b > 6) continue;
          let a = 0;
          for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) a++;
          if (a !== 1) continue;
          const [p2, , p4, , p6, , p8] = p;
          if (step === 0 ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0 : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0) gone.push(j * w + i);
        }
      // Each pixel is checked again just before it goes: plain Zhang–Suen wipes out a line that is two pixels thick on a
      // 45° slant (both rows go in the same pass), which lost diagonal strokes.
      for (const k of gone) {
        if (ridge[k]) continue;
        const i = k % w;
        const j = (k - i) / w;
        const p = RING.map(([dx, dy]) => at(i + dx, j + dy));
        const b = p.reduce((s, x) => s + x, 0);
        let a = 0;
        for (let q = 0; q < 8; q++) if (!p[q] && p[(q + 1) % 8]) a++;
        if (b < 2 || a !== 1) continue;
        img[k] = 0;
        changed = true;
      }
    }
  }
  // A pixel whose neighbours still touch each other without it adds nothing (staircase corners, 2×2 blocks).
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      if (!img[j * w + i]) continue;
      const nb = RING.filter(([dx, dy]) => at(i + dx, j + dy));
      if (nb.length < 2) continue;
      const seen = new Set([0]);
      const todo = [0];
      while (todo.length) {
        const a = nb[todo.pop()!];
        nb.forEach((b, k) => {
          if (!seen.has(k) && Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1) {
            seen.add(k);
            todo.push(k);
          }
        });
      }
      if (seen.size === nb.length) img[j * w + i] = 0;
    }
  return img;
}

export type Piece = { pts: [number, number][]; closed: boolean; ends: [boolean, boolean]; nodes: [number, number] };

/** The skeleton as pieces of line between ends and meeting points (nodes), in pixel coordinates. */
export function traceSkeleton(img: Uint8Array, w: number, h: number): Piece[] {
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < w && j < h && img[j * w + i] === 1;
  const nbrs = (k: number) => {
    const i = k % w;
    const j = (k - i) / w;
    return RING.filter(([dx, dy]) => on(i + dx, j + dy)).map(([dx, dy]) => (j + dy) * w + i + dx);
  };
  const deg = new Map<number, number>();
  for (let k = 0; k < w * h; k++) if (img[k]) deg.set(k, nbrs(k).length);
  // Meeting points and ends are nodes; touching node pixels are one node, placed at their middle.
  const node = new Map<number, number>();
  const centres: [number, number][] = [];
  const isEnd: boolean[] = [];
  for (const [k, n] of deg) {
    if (n === 2 || node.has(k)) continue;
    const id = centres.length;
    const group = [k];
    node.set(k, id);
    for (let g = 0; g < group.length; g++)
      for (const q of nbrs(group[g]))
        if (deg.get(q) !== 2 && !node.has(q)) {
          node.set(q, id);
          group.push(q);
        }
    const cx = group.reduce((s, q) => s + (q % w), 0) / group.length;
    const cy = group.reduce((s, q) => s + Math.floor(q / w), 0) / group.length;
    centres.push([cx, cy]);
    isEnd.push(group.length === 1 && n <= 1);
  }
  const xy = (k: number): [number, number] => [k % w, Math.floor(k / w)];
  const used = new Set<number>();
  const pieces: Piece[] = [];
  for (const [k] of deg) {
    if (!node.has(k)) continue;
    const from = node.get(k)!;
    for (const first of nbrs(k)) {
      if (node.has(first) || used.has(first)) continue;
      const pts: [number, number][] = [centres[from], xy(first)];
      used.add(first);
      let prev = k;
      let cur = first;
      let to = -1;
      for (;;) {
        const next = nbrs(cur).filter((q) => q !== prev);
        const hitNode = next.find((q) => node.has(q) && q !== prev);
        const free = next.find((q) => !node.has(q) && !used.has(q));
        if (free === undefined && hitNode !== undefined) {
          to = node.get(hitNode)!;
          break;
        }
        if (free === undefined) break;
        used.add(free);
        pts.push(xy(free));
        prev = cur;
        cur = free;
      }
      if (to >= 0) pts.push(centres[to]);
      pieces.push({ pts, closed: false, ends: [isEnd[from], to >= 0 ? isEnd[to] : true], nodes: [from, to] });
    }
  }
  // Two nodes that touch directly (no line pixels between) get a short piece joining them.
  const linked = new Set<string>();
  for (const [k, a] of node)
    for (const q of nbrs(k)) {
      const b = node.get(q);
      if (b === undefined || b === a) continue;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (linked.has(key)) continue;
      linked.add(key);
      pieces.push({ pts: [centres[a], centres[b]], closed: false, ends: [isEnd[a], isEnd[b]], nodes: [a, b] });
    }
  // Loops with no node at all (a circle) are walked round from any pixel.
  for (const [k] of deg) {
    if (node.has(k) || used.has(k)) continue;
    const pts: [number, number][] = [xy(k)];
    used.add(k);
    let cur = k;
    for (;;) {
      const free = nbrs(cur).find((q) => !used.has(q));
      if (free === undefined) break;
      used.add(free);
      pts.push(xy(free));
      cur = free;
    }
    if (pts.length > 2) pieces.push({ pts, closed: true, ends: [false, false], nodes: [-1, -1] });
  }
  return pieces;
}

/** Drops short side branches that end in nothing (the thinning leaves them at sharp outer corners). */
function prune(img: Uint8Array, w: number, h: number, maxLen: number) {
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < w && j < h && img[j * w + i] === 1;
  const nbrs = (k: number) => {
    const i = k % w;
    const j = (k - i) / w;
    return RING.filter(([dx, dy]) => on(i + dx, j + dy)).map(([dx, dy]) => (j + dy) * w + i + dx);
  };
  for (let round = 0; round < 2; round++) {
    const cut: number[][] = [];
    for (let k = 0; k < w * h; k++) {
      if (!img[k] || nbrs(k).length !== 1) continue;
      const branch = [k];
      let prev = -1;
      let cur = k;
      let joined = false;
      while (branch.length <= maxLen) {
        const next = nbrs(cur).filter((q) => q !== prev);
        if (next.length !== 1) {
          joined = next.length > 1;
          break;
        }
        if (nbrs(next[0]).length > 2) {
          joined = true;
          break;
        }
        prev = cur;
        cur = next[0];
        branch.push(cur);
      }
      if (joined && branch.length <= maxLen) cut.push(branch);
    }
    if (!cut.length) break;
    for (const b of cut) for (const k of b) img[k] = 0;
  }
}

/** Evens out the pixel steps of a traced line (ends stay put). */
function smoothRun(pts: [number, number][], closed: boolean, r = 2): [number, number][] {
  const n = pts.length;
  return pts.map((p, i) => {
    if (!closed && (i < 1 || i > n - 2)) return p;
    let sx = 0;
    let sy = 0;
    let c = 0;
    for (let k = -r; k <= r; k++) {
      const q = closed ? pts[(((i + k) % n) + n) % n] : pts[Math.min(n - 1, Math.max(0, i + k))];
      sx += q[0];
      sy += q[1];
      c++;
    }
    return [sx / c, sy / c];
  });
}

/**
 * Clears thinning leftovers: tiny loops at a node, and very short links between two nodes (one meeting point read as
 * two). A node left with just one line becomes that line's end.
 */
export function cleanPieces(pieces: Piece[], rPx: number): Piece[] {
  let list = pieces.filter((p) => p.closed || p.nodes[0] !== p.nodes[1] || p.pts.length > rPx * 3);
  const len = (p: Piece) => p.pts.reduce((sum, q, i) => (i ? sum + Math.hypot(q[0] - p.pts[i - 1][0], q[1] - p.pts[i - 1][1]) : 0), 0);
  for (let guard = 0; guard < 100; guard++) {
    const short = list.findIndex(
      (p) => !p.closed && p.nodes[0] >= 0 && p.nodes[1] >= 0 && p.nodes[0] !== p.nodes[1] && !p.ends[0] && !p.ends[1] && len(p) < rPx,
    );
    if (short < 0) break;
    const [keep, drop] = list[short].nodes;
    list.splice(short, 1);
    list = list.map((p) => (p.nodes.includes(drop) ? { ...p, nodes: p.nodes.map((n) => (n === drop ? keep : n)) as [number, number] } : p));
    list = list.filter((p) => p.closed || p.nodes[0] !== p.nodes[1] || p.pts.length > rPx * 3);
  }
  // A short dangling bit off a node to a dead end (a corner's spur) goes too.
  list = list.filter((p) => p.closed || !(p.ends[0] !== p.ends[1] && len(p) < rPx * 0.75));
  const uses = new Map<number, number>();
  for (const p of list) if (!p.closed) for (const n of p.nodes) if (n >= 0) uses.set(n, (uses.get(n) ?? 0) + 1);
  return list.map((p) =>
    p.closed ? p : { ...p, ends: p.nodes.map((n, side) => p.ends[side] || (n >= 0 && uses.get(n) === 1 && p.nodes[0] !== p.nodes[1])) as [boolean, boolean] },
  );
}

/**
 * Joins pieces that carry on through a meeting point: a node with just two pieces (left after a side branch was
 * dropped), and at a crossing or T the two pieces that go straight on, so a T is one line plus a stem, as drawn.
 */
export function joinPieces(pieces: Piece[], reach: number): Piece[] {
  const list = pieces.map((p) => ({ ...p, pts: p.pts.slice() }));
  const away = (p: Piece, atStart: boolean): [number, number] => {
    const pts = atStart ? p.pts : [...p.pts].reverse();
    const o = pts[0];
    let q = pts[pts.length - 1];
    let walked = 0;
    for (let i = 1; i < pts.length; i++) {
      walked += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (walked >= reach) {
        q = pts[i];
        break;
      }
    }
    const len = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
    return [(q[0] - o[0]) / len, (q[1] - o[1]) / len];
  };
  for (let guard = 0; guard < 1000; guard++) {
    const at = new Map<number, { k: number; start: boolean }[]>();
    list.forEach((p, k) => {
      if (p.closed) return;
      if (p.nodes[0] >= 0 && !p.ends[0]) at.set(p.nodes[0], [...(at.get(p.nodes[0]) ?? []), { k, start: true }]);
      if (p.nodes[1] >= 0 && !p.ends[1]) at.set(p.nodes[1], [...(at.get(p.nodes[1]) ?? []), { k, start: false }]);
    });
    let pair: [{ k: number; start: boolean }, { k: number; start: boolean }] | null = null;
    for (const ends of at.values()) {
      if (ends.length < 2) continue;
      if (ends.length === 2) {
        pair = [ends[0], ends[1]];
        break;
      }
      let best = -0.9;
      for (let a = 0; a < ends.length; a++)
        for (let b = a + 1; b < ends.length; b++) {
          if (ends[a].k === ends[b].k) continue;
          const da = away(list[ends[a].k], ends[a].start);
          const db = away(list[ends[b].k], ends[b].start);
          const dot = da[0] * db[0] + da[1] * db[1];
          if (dot < best) {
            best = dot;
            pair = [ends[a], ends[b]];
          }
        }
      if (pair) break;
    }
    if (!pair) break;
    const [A, B] = pair;
    const a = list[A.k];
    if (A.k === B.k) {
      // Both ends of one piece meet: a loop.
      a.closed = true;
      a.pts.pop();
      a.nodes = [-1, -1];
      continue;
    }
    const b = list[B.k];
    // a runs into the node, then b runs out of it.
    const aPts = A.start ? [...a.pts].reverse() : a.pts;
    const aEnd = A.start ? a.ends[1] : a.ends[0];
    const aNode = A.start ? a.nodes[1] : a.nodes[0];
    const bPts = B.start ? b.pts : [...b.pts].reverse();
    const bEnd = B.start ? b.ends[1] : b.ends[0];
    const bNode = B.start ? b.nodes[1] : b.nodes[0];
    const merged: Piece = { pts: [...aPts, ...bPts.slice(1)], closed: false, ends: [aEnd, bEnd], nodes: [aNode, bNode] };
    list[A.k] = merged;
    list.splice(B.k, 1);
  }
  return list;
}

/** Points spaced `step` apart along a line. */
function resample(pts: [number, number][], closed: boolean, step: number): [number, number][] {
  const src = closed ? [...pts, pts[0]] : pts;
  const out: [number, number][] = [src[0]];
  let carry = 0;
  for (let i = 1; i < src.length; i++) {
    const [ax, ay] = src[i - 1];
    const [bx, by] = src[i];
    const len = Math.hypot(bx - ax, by - ay);
    let t = step - carry;
    while (t <= len) {
      out.push([ax + ((bx - ax) * t) / len, ay + ((by - ay) * t) / len]);
      t += step;
    }
    carry = len - (t - step);
  }
  if (!closed) {
    const last = src[src.length - 1];
    const tail = out[out.length - 1];
    if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > step * 0.3) out.push(last);
    else out[out.length - 1] = last;
  } else if (out.length > 1) {
    const tail = out[out.length - 1];
    if (Math.hypot(tail[0] - out[0][0], tail[1] - out[0][1]) < step * 0.5) out.pop();
  }
  return out;
}

type Depth = (x: number, y: number) => number;

/**
 * Sharp outer corners of the outline give the line's corners exactly: half a width in from both sides, along the
 * corner's bisector. Kept only where the shape really is a line that thick.
 */
function outlineCorners(cp: paper.CompoundPath, half: number, depth: Depth): [number, number][] {
  const out: [number, number][] = [];
  for (const child of cp.children as paper.Path[]) {
    const len = child.length;
    if (len < half) continue;
    for (const sg of child.segments) {
      const off = sg.location.offset;
      const tiny = Math.min(half * 0.05, len / 100);
      const at = (o: number) => child.getTangentAt(child.closed ? (o + len) % len : Math.max(0, Math.min(len, o)));
      const tin = at(off - tiny);
      const tout = at(off + tiny);
      if (!tin || !tout) continue;
      const u = tin.multiply(-1).normalize();
      const v = tout.normalize();
      const theta = Math.acos(Math.max(-1, Math.min(1, u.dot(v))));
      if (theta < (30 * Math.PI) / 180 || theta > (150 * Math.PI) / 180) continue;
      const bis = u.add(v).normalize();
      const probe = sg.point.add(bis.multiply(half * 0.2));
      if (depth(probe.x, probe.y) <= 0) continue;
      const c = sg.point.add(bis.multiply(half / Math.sin(theta / 2)));
      const d = depth(c.x, c.y);
      if (d < half * 0.6 || d > half * 1.5) continue;
      out.push([c.x, c.y]);
    }
  }
  return out;
}

/** Where a line passes a marked corner (not right at an open line's ends): point index and the corner itself. */
function cornerBreaks(pts: [number, number][], closed: boolean, corners: [number, number][], half: number): { i: number; at: [number, number] }[] {
  const out: { i: number; at: [number, number] }[] = [];
  const n = pts.length;
  for (const c of corners) {
    let best = -1;
    let bestD = half * 0.9;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(pts[i][0] - c[0], pts[i][1] - c[1]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) continue;
    if (!closed) {
      const fromStart = Math.hypot(pts[best][0] - pts[0][0], pts[best][1] - pts[0][1]);
      const fromEnd = Math.hypot(pts[best][0] - pts[n - 1][0], pts[best][1] - pts[n - 1][1]);
      if (fromStart < half * 1.5 || fromEnd < half * 1.5) continue;
    }
    if (out.some((b) => Math.abs(b.i - best) < 3)) continue;
    out.push({ i: best, at: c });
  }
  return out.sort((a, b) => a.i - b.i);
}

/** A closed line that is really a circle: its centre and radius, else null. */
function asCircle(pts: [number, number][], tol: number): { c: [number, number]; r: number } | null {
  if (pts.length < 12) return null;
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const r = pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length;
  return pts.every((p) => Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - r) < tol) ? { c: [cx, cy], r } : null;
}

/** Straight runs at least `minLen` long, each within `tol` of the line between its ends: [from, to] point indexes. */
function straightRuns(pts: [number, number][], tol: number, minLen: number): [number, number][] {
  const runs: [number, number][] = [];
  const off = (a: number, b: number, k: number) => {
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    return Math.abs((bx - ax) * (ay - pts[k][1]) - (ax - pts[k][0]) * (by - ay)) / len;
  };
  let i = 0;
  while (i < pts.length - 1) {
    let j = i + 1;
    while (j + 1 < pts.length) {
      let ok = true;
      for (let k = i + 1; k <= j; k++)
        if (off(i, j + 1, k) > tol) {
          ok = false;
          break;
        }
      if (!ok) break;
      j++;
    }
    if (Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]) >= minLen) {
      runs.push([i, j]);
      i = j;
    } else i++;
  }
  return runs;
}

/** Where two lines (each a point and a direction) cross, or null when they're near parallel. */
function crossing(p: paper.Point, u: paper.Point, q: paper.Point, v: paper.Point): paper.Point | null {
  const den = u.cross(v);
  if (Math.abs(den) < 0.2 * u.length * v.length) return null;
  return p.add(u.multiply(q.subtract(p).cross(v) / den));
}

/**
 * One traced line as clean path data. Straight runs become straight lines. Between two of them: a sharp corner where
 * the drawing had one (the corner point sits a full half-width inside the shape), else a smooth curve that leaves
 * and meets the lines along their direction. A closed line that is a circle becomes an exact circle.
 */
function fitPiece(
  paper: PaperLib,
  raw: [number, number][],
  closed: boolean,
  unit: number,
  half: number,
  depth: Depth,
  corners: [number, number][] = [],
): paper.Path {
  const step = unit * 0.1;
  let pts = resample(raw, closed, step);
  // Sharp corners the thinning marked: the line is cut there and each side fitted on its own, meeting at the corner.
  const breaks = cornerBreaks(pts, closed, corners, half);
  if (breaks.length) {
    const order = closed ? [...pts.slice(breaks[0].i), ...pts.slice(0, breaks[0].i)] : pts;
    const shift = closed ? breaks[0].i : 0;
    const cuts = breaks.map((b) => ({ i: (b.i - shift + pts.length) % pts.length, at: b.at })).sort((a, b) => a.i - b.i);
    const bounds = closed
      ? [...cuts, { i: order.length, at: cuts[0].at }]
      : [{ i: 0, at: order[0] }, ...cuts, { i: order.length - 1, at: order[order.length - 1] }];
    const out = new paper.Path({ insert: false, closed });
    for (let k = 0; k + 1 < bounds.length; k++) {
      // Points close to a corner bend toward it (the thinning's doing): leave them out so the sides run straight in.
      const near = (q: [number, number], c: [number, number]) => Math.hypot(q[0] - c[0], q[1] - c[1]) < half * 1.2;
      const middle = order.slice(bounds[k].i + 1, bounds[k + 1].i).filter((q) => !near(q, bounds[k].at) && !near(q, bounds[k + 1].at));
      const chunk = [bounds[k].at, ...middle, bounds[k + 1].at];
      const part = fitPiece(paper, chunk, false, unit, half, depth);
      if (!out.segments.length) out.add(new paper.Segment(part.firstSegment.point, undefined, part.firstSegment.handleOut));
      else out.lastSegment.handleOut = part.firstSegment.handleOut;
      for (const sg of part.segments.slice(1)) out.add(new paper.Segment(sg.point, sg.handleIn, sg.handleOut));
    }
    if (closed && out.segments.length > 1 && out.lastSegment.point.getDistance(out.firstSegment.point) < 1e-6) {
      out.firstSegment.handleIn = out.lastSegment.handleIn;
      out.lastSegment.remove();
    }
    return out;
  }
  if (closed) {
    const round = asCircle(pts, unit * 0.12);
    if (round) {
      const c = new paper.Path.Circle({ center: round.c, radius: Math.round(round.r * 4) / 4, insert: false });
      return c as paper.Path;
    }
  }
  const P = (k: number) => new paper.Point(pts[k][0], pts[k][1]);
  let runs = straightRuns(pts, unit * 0.06, unit * 0.8);
  if (closed && runs.length) {
    // Start the loop at the start of a straight run, so no run is cut in two at the seam.
    const shift = runs[0][0];
    pts = [...pts.slice(shift), ...pts.slice(0, shift)];
    runs = straightRuns(pts, unit * 0.06, unit * 0.8);
  }
  // A short straight bit that turns only gently into its neighbours is a piece of a curve (a round corner read in
  // flat chunks), not a straight line of the drawing.
  {
    const len = (r: [number, number]) => P(r[1]).getDistance(P(r[0]));
    const ang = (a: [number, number], b: [number, number]) => {
      const u = P(a[1]).subtract(P(a[0]));
      const v = P(b[1]).subtract(P(b[0]));
      return Math.abs(u.getDirectedAngle(v));
    };
    const near = (a: [number, number], b: [number, number]) => P(b[0]).getDistance(P(a[1])) < unit * 1.5;
    runs = runs.filter((run, r) => {
      if (len(run) >= unit * 2) return true;
      const prev = r > 0 ? runs[r - 1] : closed ? runs[runs.length - 1] : null;
      const next = r < runs.length - 1 ? runs[r + 1] : closed ? runs[0] : null;
      const sharpBefore = !prev || !near(prev, run) || ang(prev, run) > 35;
      const sharpAfter = !next || !near(run, next) || ang(run, next) > 35;
      return (sharpBefore || !prev) && (sharpAfter || !next) && (prev !== null || next !== null ? sharpBefore && sharpAfter : true);
    });
  }
  if (!runs.length)
    return fitCurves(
      paper,
      pts.map(([x, y]) => new paper.Point(x, y)),
      closed,
      unit,
    );
  const out = new paper.Path({ insert: false, closed });
  // A curve over points [a..b] leaving along `t0` (from the run before) and meeting `t1` (the run after).
  const bend = (a: number, b: number, t0: paper.Point | null, t1: paper.Point | null) => {
    const seg = pts.slice(a, b + 1).map(([x, y]) => new paper.Point(x, y));
    if (seg.length < 3) {
      out.add(new paper.Segment(seg[seg.length - 1]));
      return;
    }
    const fit = new paper.Path({ segments: seg, insert: false });
    fit.simplify((unit * 0.1) ** 2);
    const first = fit.firstSegment.handleOut;
    const last = fit.lastSegment.handleIn;
    out.lastSegment.handleOut = t0 && first.length ? t0.normalize(first.length) : first;
    const rest = fit.segments.slice(1);
    rest.forEach((sg, k) => {
      const isLast = k === rest.length - 1;
      const hin = isLast && t1 && last.length ? t1.normalize(-last.length) : sg.handleIn;
      out.add(new paper.Segment(isLast ? seg[seg.length - 1] : sg.point, hin, isLast ? undefined : sg.handleOut));
    });
  };
  const dir = (r: [number, number]) => P(r[1]).subtract(P(r[0]));
  // A short straight bit cutting a corner (thinning bevels sharp corners) goes, when the runs either side of it
  // meet at a real corner.
  for (let r = runs.length - 1; r >= 0 && runs.length > 2; r--) {
    if (!closed && (r === 0 || r === runs.length - 1)) continue;
    const run = runs[r];
    if (P(run[1]).getDistance(P(run[0])) > half * 1.6) continue;
    const prev = runs[(r - 1 + runs.length) % runs.length];
    const next = runs[(r + 1) % runs.length];
    const x = crossing(P(prev[1]), dir(prev), P(next[0]), dir(next));
    if (x && depth(x.x, x.y) > half * 0.8 && x.getDistance(P(run[0])) < half * 3) runs.splice(r, 1);
  }
  // Open line: the bit before the first straight run.
  if (!closed) {
    out.add(new paper.Segment(P(0)));
    if (runs[0][0] > 0) bend(0, runs[0][0], null, dir(runs[0]));
  } else out.add(new paper.Segment(P(runs[0][0])));
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    out.add(new paper.Segment(P(run[1])));
    const next = runs[r + 1] ?? (closed ? [runs[0][0] + pts.length, runs[0][1] + pts.length] : null);
    if (!next) {
      if (run[1] < pts.length - 1) bend(run[1], pts.length - 1, dir(run), null);
      break;
    }
    const nextStart = next[0] % pts.length;
    const nextDir = closed && r === runs.length - 1 ? dir(runs[0]) : dir(next as [number, number]);
    const x = crossing(P(run[1]), dir(run), P(nextStart), nextDir);
    const gap = next[0] - run[1];
    // A sharp corner: the lines meet where the shape is still a full half-width thick.
    if (x && depth(x.x, x.y) > half * 0.8 && x.getDistance(P(run[1])) < half * 3) {
      out.lastSegment.point = x;
      if (!(closed && r === runs.length - 1)) continue;
      out.firstSegment.point = x;
      out.lastSegment.remove();
      break;
    }
    if (closed && r === runs.length - 1) {
      // The curve back to the start of the loop.
      const wrap = [...pts.slice(run[1]), ...pts.slice(0, runs[0][0] + 1)];
      const leave = dir(run);
      const save = pts;
      pts = wrap;
      bend(0, wrap.length - 1, leave, nextDir);
      pts = save;
      out.firstSegment.handleIn = out.lastSegment.handleIn;
      out.lastSegment.remove();
      break;
    }
    if (gap > 1) bend(run[1], nextStart, dir(run), nextDir);
  }
  straighten(out, unit * 0.04);
  return out;
}

/** A line with no straight runs: smooth curves, broken only at sharp corners. */
function fitCurves(paper: PaperLib, P: paper.Point[], closed: boolean, unit: number): paper.Path {
  const n = P.length;
  const out = new paper.Path({ insert: false, closed });
  if (n < 3) {
    P.forEach((p) => out.add(p));
    return out;
  }
  const k = Math.max(2, Math.round(unit * 5));
  const idx = (i: number) => (closed ? (i + n) % n : Math.min(n - 1, Math.max(0, i)));
  const turn = (i: number) => {
    const a = P[i].subtract(P[idx(i - k)]);
    const b = P[idx(i + k)].subtract(P[i]);
    return a.length < 1e-9 || b.length < 1e-9 ? 0 : Math.abs(a.getDirectedAngle(b));
  };
  const turns = P.map((_, i) => (!closed && (i < k || i > n - 1 - k) ? 0 : turn(i)));
  const breaks = P.map((_, i) => {
    if (!closed && (i === 0 || i === n - 1)) return true;
    if (turns[i] < 45) return false;
    for (let d = 1; d <= k; d++) if (turns[idx(i - d)] > turns[i] || turns[idx(i + d)] >= turns[i]) return false;
    return true;
  });
  if (closed && !breaks.some(Boolean)) for (let i = 0; i < n; i += Math.ceil(n / 4)) breaks[i] = true;
  const start = breaks.findIndex(Boolean);
  const order = closed ? [...P.slice(start), ...P.slice(0, start + 1)] : P;
  const isBreak = closed ? [...breaks.slice(start), ...breaks.slice(0, start + 1)] : breaks;
  out.add(new paper.Segment(order[0]));
  let runStart = 0;
  for (let i = 1; i < order.length; i++) {
    if (!isBreak[i]) continue;
    const run = order.slice(runStart, i + 1);
    if (run.length > 2) {
      const fit = new paper.Path({ segments: run, insert: false });
      fit.simplify((unit * 0.06) ** 2);
      out.lastSegment.handleOut = fit.firstSegment.handleOut;
      for (const sg of fit.segments.slice(1)) out.add(new paper.Segment(sg.point, sg.handleIn, sg.handleOut));
    } else out.add(new paper.Segment(run[run.length - 1]));
    runStart = i;
  }
  if (closed && out.segments.length > 1 && out.lastSegment.point.getDistance(out.firstSegment.point) < 1e-6) {
    out.firstSegment.handleIn = out.lastSegment.handleIn;
    out.lastSegment.remove();
  }
  straighten(out, unit * 0.04);
  return out;
}

/** Curves that are really straight become straight, and a straight run through in-line points becomes one line. */
function straighten(path: paper.Path, tol: number) {
  for (const c of path.curves) {
    if (!c.hasHandles()) continue;
    const chord = c.point2.subtract(c.point1);
    const len = chord.length;
    if (len < 1e-9) continue;
    const h1 = c.handle1;
    const h2 = c.point2.add(c.handle2).subtract(c.point1);
    const inLine = (v: paper.Point) => Math.abs(chord.cross(v)) / len < tol && v.dot(chord) / len > -tol && v.dot(chord) / len < len + tol;
    if (inLine(h1) && inLine(h2)) {
      c.segment1.handleOut = c.segment1.handleOut.multiply(0);
      c.segment2.handleIn = c.segment2.handleIn.multiply(0);
    }
  }
  for (let i = path.segments.length - (path.closed ? 1 : 2); i >= (path.closed ? 0 : 1); i--) {
    const sgs = path.segments;
    if (sgs.length <= (path.closed ? 3 : 2)) break;
    const s = sgs[i];
    const a = sgs[(i - 1 + sgs.length) % sgs.length];
    const b = sgs[(i + 1) % sgs.length];
    if (!s.handleIn.isZero() || !s.handleOut.isZero() || !a.handleOut.isZero() || !b.handleIn.isZero()) continue;
    const ab = b.point.subtract(a.point);
    if (ab.length < 1e-9) continue;
    const t = s.point.subtract(a.point).dot(ab) / ab.length;
    const turn = Math.abs(s.point.subtract(a.point).getDirectedAngle(b.point.subtract(s.point)));
    if ((Math.abs(ab.cross(s.point.subtract(a.point))) / ab.length < tol || turn < 6) && t > 0 && t < ab.length) s.remove();
  }
}

/**
 * Where a round-ended line really ends: from the traced end, out along the line to the shape's edge (its tip), then
 * back half the width (the middle of the round end).
 */
function trueEnd(pts: [number, number][], img: Uint8Array, g: Grid, rPx: number): [number, number][] {
  // Drop the last bit, where thinning bends toward the tip, then aim along the line before it.
  let keep = pts.slice();
  let walked = 0;
  while (keep.length > 3 && walked < rPx * 0.6) {
    const [a, b] = [keep[keep.length - 1], keep[keep.length - 2]];
    walked += Math.hypot(a[0] - b[0], a[1] - b[1]);
    keep = keep.slice(0, -1);
  }
  const end = keep[keep.length - 1];
  let back = keep[0];
  let reach = 0;
  for (let i = keep.length - 2; i >= 0; i--) {
    reach += Math.hypot(keep[i + 1][0] - keep[i][0], keep[i + 1][1] - keep[i][1]);
    back = keep[i];
    if (reach >= rPx * 1.5) break;
  }
  const len = Math.hypot(end[0] - back[0], end[1] - back[1]);
  if (len < 1e-6) return keep;
  const dir: [number, number] = [(end[0] - back[0]) / len, (end[1] - back[1]) / len];
  const filled = (x: number, y: number) => {
    const i = Math.round(x);
    const j = Math.round(y);
    return i >= 0 && j >= 0 && i < g.w && j < g.h && img[j * g.w + i] === 1;
  };
  let t = 0;
  while (t < rPx * 4 && filled(end[0] + dir[0] * t, end[1] + dir[1] * t)) t += 0.25;
  const reachTip = t - 0.5 - rPx;
  if (reachTip <= 0) {
    // Already past the middle of the round end: pull back along the line.
    while (keep.length > 2) {
      const last = keep[keep.length - 1];
      const tipX = end[0] + dir[0] * (t - 0.5);
      const tipY = end[1] + dir[1] * (t - 0.5);
      if (Math.hypot(tipX - last[0], tipY - last[1]) >= rPx) break;
      keep = keep.slice(0, -1);
    }
    return keep;
  }
  return [...keep, [end[0] + dir[0] * reachTip, end[1] + dir[1] * reachTip]];
}

/** Snaps a number to the nearest quarter unit when it's already that close (keeps lines on the icon grid). */
const quarter = (v: number, unit: number) => {
  const q = Math.round(v * 4) / 4;
  return Math.abs(q - v) < unit * 0.12 ? q : Math.round(v * 1000) / 1000;
};

/**
 * The middle line of a filled shape and the stroke width that draws it back. `unit` is one icon pixel (1 for a
 * 24×24 icon on a 24 grid). Null when the shape has nothing line-like in it.
 */
export function centerline(
  paper: PaperLib,
  d: string,
  evenOdd: boolean,
  unit = 1,
): { d: string; width: number; cap: 'round' | 'square'; join: 'round' | 'miter' } | null {
  const cp = new paper.CompoundPath({ pathData: d, insert: false });
  const b = cp.bounds;
  if (!(b.width > 0 && b.height > 0)) return null;
  // About 20 grid pixels per icon pixel: fine enough for a 1px stroke, quick enough to feel instant.
  const px = Math.max(Math.max(b.width, b.height) / 900, unit / 20);
  const margin = 3;
  const g: Grid = { x0: b.x - margin * px, y0: b.y - margin * px, px, w: Math.ceil(b.width / px) + margin * 2, h: Math.ceil(b.height / px) + margin * 2 };
  const polys: Poly[] = (cp.children as paper.Path[]).map((child) => {
    const c = child.clone({ insert: false }) as paper.Path;
    c.flatten(px / 4);
    return c.segments.map((s) => [s.point.x, s.point.y] as [number, number]);
  });
  const img = rasterize(polys, evenOdd, g);
  const dist = distanceField(img, g.w, g.h);
  const skel = skeletonize(img, g.w, g.h, dist);
  // Half the usual thickness, from the middle line's own distance to the edge.
  const radii: number[] = [];
  for (let k = 0; k < skel.length; k++) if (skel[k]) radii.push(dist[k]);
  if (radii.length < 3) return null;
  // The most common distance along the middle line (ends, corners and meeting points are rarer), to the half pixel.
  const counts = new Map<number, number>();
  for (const r of radii) counts.set(Math.round(r * 2), (counts.get(Math.round(r * 2)) ?? 0) + 1);
  let mode = 0;
  let most = -1;
  for (const [bin, c] of counts) {
    const near = c + (counts.get(bin - 1) ?? 0) * 0.5 + (counts.get(bin + 1) ?? 0) * 0.5;
    if (near > most) {
      most = near;
      mode = bin;
    }
  }
  const rPx = mode / 2 + 0.5;
  prune(skel, g.w, g.h, Math.round(rPx * 1.5));
  // Widths icons use: quarters (1.25, 1.5, 2) and thirds (1.33, 1.67), whichever is nearer.
  const measured = (rPx * 2 * px) / unit;
  const quarterW = Math.round(measured * 4) / 4;
  const thirdW = Math.round(measured * 3) / 3;
  const width = Math.max(unit / 4, Number((Math.abs(thirdW - measured) < Math.abs(quarterW - measured) - 0.02 ? thirdW : quarterW).toFixed(2)) * unit);
  // How deep a point sits inside the shape, in units (0 outside).
  const depth: Depth = (x, y) => {
    const i = Math.round((x - g.x0) / px - 0.5);
    const j = Math.round((y - g.y0) / px - 0.5);
    return i >= 0 && j >= 0 && i < g.w && j < g.h ? dist[j * g.w + i] * px : 0;
  };
  const toUnits = ([i, j]: [number, number]): [number, number] => [g.x0 + (i + 0.5) * px, g.y0 + (j + 0.5) * px];
  const raw = cleanPieces(traceSkeleton(skel, g.w, g.h), rPx);
  // Meeting points of three or more lines: the traced line bends toward the extra line there, so it's left out
  // nearby and the fit bridges it; a line that ends there is joined back on afterwards.
  const meetings = new Map<number, [number, number]>();
  {
    const count = new Map<number, number>();
    for (const p of raw)
      if (!p.closed)
        p.nodes.forEach((id, side) => {
          if (id < 0 || p.ends[side]) return;
          count.set(id, (count.get(id) ?? 0) + 1);
          meetings.set(id, side ? p.pts[p.pts.length - 1] : p.pts[0]);
        });
    for (const [id, c] of count) if (c < 3) meetings.delete(id);
  }
  const pieces = joinPieces(raw, rPx * 2);
  const corners = outlineCorners(cp, rPx * px, depth);

  const paths: paper.Path[] = [];
  const joinsAt: { path: number; atStart: boolean }[] = [];
  const centres = [...meetings.values()];
  const nearMeeting = (q: [number, number]) => centres.some((c) => Math.hypot(q[0] - c[0], q[1] - c[1]) < rPx * 1.3);
  for (const piece of pieces) {
    let pts = piece.pts;
    if (!piece.closed) {
      if (piece.ends[1]) pts = trueEnd(pts, img, g, rPx);
      if (piece.ends[0]) pts = trueEnd([...pts].reverse(), img, g, rPx).reverse();
    }
    const startsAtMeeting = !piece.closed && meetings.has(piece.nodes[0]) && !piece.ends[0];
    const endsAtMeeting = !piece.closed && meetings.has(piece.nodes[1]) && !piece.ends[1];
    if (centres.length) {
      const kept = pts.filter(
        (q, i) => (!piece.closed && (i === 0 || i === pts.length - 1) && !(i === 0 ? startsAtMeeting : endsAtMeeting)) || !nearMeeting(q),
      );
      if (kept.length >= 2) pts = kept;
    }
    if (pts.length < 2) continue;
    const line = smoothRun(pts, piece.closed, 4).map(toUnits);
    const length = line.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);
    if (length < width * 0.3 && !(piece.ends[0] && piece.ends[1])) continue;
    paths.push(fitPiece(paper, line, piece.closed, unit, (rPx * px) / 1, depth, corners));
    if (startsAtMeeting) joinsAt.push({ path: paths.length - 1, atStart: true });
    if (endsAtMeeting) joinsAt.push({ path: paths.length - 1, atStart: false });
  }
  // A line that ends where it met another reaches that line again, along its own direction.
  for (const { path, atStart } of joinsAt) {
    const p = paths[path];
    const end = atStart ? p.firstSegment : p.lastSegment;
    const toward = atStart ? p.getTangentAt(0).multiply(-1) : p.getTangentAt(p.length);
    let best: paper.Point | null = null;
    paths.forEach((other, k) => {
      if (k === path) return;
      const ray = new paper.Path.Line({ from: end.point, to: end.point.add(toward.multiply(rPx * px * 4)), insert: false });
      for (const hit of ray.getIntersections(other)) if (!best || hit.point.getDistance(end.point) < best.getDistance(end.point)) best = hit.point;
    });
    if (best) end.point = best;
  }
  cp.remove();
  if (!paths.length) return null;
  const half = width / 2;
  joinEnds(paper, paths, half, depth);
  for (const p of paths) for (const s of p.segments) s.point = new paper.Point(quarter(s.point.x, unit), quarter(s.point.y, unit));
  for (const p of paths) straighten(p, unit * 0.15);
  const look = endsAndCorners(paths, half, depth);
  const out = tidyD(new paper.CompoundPath({ children: paths, insert: false }).pathData);
  return out ? { d: out, width, ...look } : null;
}

/**
 * Line ends that sit close together, joined by filled shape, meet at one point: where their lines cross, so a V
 * comes to its tip and lines that touched in the drawing touch again. Both ends of one line meeting close it.
 */
function joinEnds(paper: PaperLib, paths: paper.Path[], half: number, depth: Depth) {
  type End = { path: number; atStart: boolean; at: paper.Point; out: paper.Point };
  const ends: End[] = [];
  paths.forEach((p, k) => {
    if (p.closed || p.segments.length < 2 || p.length < 1e-6) return;
    // Direction over a stretch (two widths), not the very end, which can wobble.
    const stretch = Math.min(p.length, half * 4);
    ends.push({ path: k, atStart: true, at: p.firstSegment.point, out: p.firstSegment.point.subtract(p.getPointAt(stretch)).normalize() });
    ends.push({ path: k, atStart: false, at: p.lastSegment.point, out: p.lastSegment.point.subtract(p.getPointAt(p.length - stretch)).normalize() });
  });
  const reach = half * 3.2;
  // Filled all the way between two points (the gap really is part of the drawing).
  const solid = (a: paper.Point, b: paper.Point) => {
    const steps = Math.max(2, Math.ceil(a.getDistance(b) / (half * 0.25)));
    for (let i = 0; i <= steps; i++) {
      const q = a.add(b.subtract(a).multiply(i / steps));
      if (depth(q.x, q.y) < half * 0.45) return false;
    }
    return true;
  };
  const group = ends.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  for (let i = 0; i < ends.length; i++)
    for (let j = i + 1; j < ends.length; j++) {
      const [a, b] = [ends[i], ends[j]];
      if (a.path === b.path && paths[a.path].length < reach * 2) continue;
      if (a.at.getDistance(b.at) <= reach && solid(a.at, b.at)) group[root(i)] = root(j);
    }
  const moved = new Set<End>();
  const clusters = new Map<number, End[]>();
  ends.forEach((e, i) => clusters.set(root(i), [...(clusters.get(root(i)) ?? []), e]));
  for (const cluster of clusters.values()) {
    if (cluster.length < 2) continue;
    // Where the lines cross (least squares over all of them), else their middle.
    let [sxx, sxy, syy, bx, by] = [0, 0, 0, 0, 0];
    for (const e of cluster) {
      const d = e.out.normalize();
      const [m00, m01, m11] = [1 - d.x * d.x, -d.x * d.y, 1 - d.y * d.y];
      sxx += m00;
      sxy += m01;
      syy += m11;
      bx += m00 * e.at.x + m01 * e.at.y;
      by += m01 * e.at.x + m11 * e.at.y;
    }
    const det = sxx * syy - sxy * sxy;
    const middle = cluster.reduce((sum, e) => sum.add(e.at), new paper.Point(0, 0)).divide(cluster.length);
    let meet = Math.abs(det) > 1e-6 ? new paper.Point((syy * bx - sxy * by) / det, (sxx * by - sxy * bx) / det) : middle;
    const fits = (q: paper.Point) => depth(q.x, q.y) > half * 0.45 && cluster.every((e) => e.at.getDistance(q) <= reach * 1.2 && solid(e.at, q));
    if (!fits(meet)) meet = middle;
    if (!fits(meet)) continue;
    for (const e of cluster) {
      (e.atStart ? paths[e.path].firstSegment : paths[e.path].lastSegment).point = meet;
      moved.add(e);
    }
  }
  // An end still on its own that runs into another line (filled all the way) joins it there: a T.
  for (const e of ends) {
    if (moved.has(e)) continue;
    let best: paper.Point | null = null;
    const closer = (q: paper.Point | null | undefined) => {
      if (q && q.getDistance(e.at) <= reach && solid(e.at, q) && (!best || q.getDistance(e.at) < best.getDistance(e.at))) best = q;
    };
    // Straight on along its own direction first; else the nearest point.
    const ray = new paper.Path.Line({ from: e.at, to: e.at.add(e.out.multiply(reach)), insert: false });
    paths.forEach((other, k) => {
      if (k !== e.path) for (const hit of ray.getIntersections(other)) closer(hit.point);
    });
    if (!best)
      paths.forEach((other, k) => {
        if (k !== e.path) closer(other.getNearestPoint(e.at));
      });
    if (best) (e.atStart ? paths[e.path].firstSegment : paths[e.path].lastSegment).point = best;
  }
  chainPaths(paths);
  for (const p of paths)
    if (!p.closed && p.segments.length > 2 && p.firstSegment.point.getDistance(p.lastSegment.point) < 1e-6) {
      p.firstSegment.handleIn = p.lastSegment.handleIn;
      p.lastSegment.remove();
      p.closed = true;
    }
}

/** Open lines that meet end to end (and nothing else meets there) become one line. */
function chainPaths(paths: paper.Path[]) {
  const same = (a: paper.Point, b: paper.Point) => a.getDistance(b) < 1e-6;
  for (let guard = 0; guard < 200; guard++) {
    const open = paths.filter((p) => !p.closed && p.segments.length > 1);
    const endsAt = (q: paper.Point) => open.reduce((n, p) => n + (same(p.firstSegment.point, q) ? 1 : 0) + (same(p.lastSegment.point, q) ? 1 : 0), 0);
    let done = true;
    for (const a of open) {
      for (const b of open) {
        if (a === b) continue;
        const pairs: [boolean, boolean][] = [
          [false, true],
          [false, false],
          [true, true],
          [true, false],
        ];
        // [a's end?, b's start?]: a ends where b starts, a ends where b ends, a starts where b starts, a starts where b ends.
        const hit = pairs.find(([aStart, bStart]) => {
          const pa = aStart ? a.firstSegment.point : a.lastSegment.point;
          const pb = bStart ? b.firstSegment.point : b.lastSegment.point;
          if (!same(pa, pb)) return false;
          if (endsAt(pa) === 2) return true;
          // More lines end here (a V's tip with a line into it): the two that leave most nearly opposite go on as one.
          const leave = (p: paper.Path, atStart: boolean) =>
            atStart ? p.getTangentAt(Math.min(p.length, 0.5)) : p.getTangentAt(Math.max(0, p.length - 0.5)).multiply(-1);
          const here: { p: paper.Path; atStart: boolean }[] = [];
          for (const o of open) {
            if (same(o.firstSegment.point, pa)) here.push({ p: o, atStart: true });
            if (same(o.lastSegment.point, pa)) here.push({ p: o, atStart: false });
          }
          let pick: [number, number] = [-1, -1];
          let most = 2;
          for (let i = 0; i < here.length; i++)
            for (let j = i + 1; j < here.length; j++) {
              if (here[i].p === here[j].p) continue;
              const dot = leave(here[i].p, here[i].atStart).dot(leave(here[j].p, here[j].atStart));
              if (dot < most) {
                most = dot;
                pick = [i, j];
              }
            }
          if (pick[0] < 0) return false;
          const chosen = [here[pick[0]], here[pick[1]]];
          return chosen.some((c) => c.p === a && c.atStart === aStart) && chosen.some((c) => c.p === b && c.atStart === bStart);
        });
        if (!hit) continue;
        const [aStart, bStart] = hit;
        if (aStart) a.reverse();
        if (!bStart) b.reverse();
        a.lastSegment.handleOut = b.firstSegment.handleOut;
        for (const sg of b.segments.slice(1)) a.add(sg.clone());
        paths.splice(paths.indexOf(b), 1);
        done = false;
        break;
      }
      if (!done) break;
    }
    if (done) break;
  }
}

/**
 * How the drawing's line ends and corners looked: square ends fill out to the corners a square cap would make, sharp
 * corners fill out to the miter's point. Most of them decide (round when unsure).
 */
function endsAndCorners(paths: paper.Path[], half: number, depth: Depth): { cap: 'round' | 'square'; join: 'round' | 'miter' } {
  const inside = (q: paper.Point) => depth(q.x, q.y) > 0;
  let [square, round, miter, rounded] = [0, 0, 0, 0];
  for (const p of paths) {
    if (!p.closed && p.length > 1e-6) {
      for (const [at, out] of [
        [p.firstSegment.point, p.getTangentAt(0).multiply(-1)],
        [p.lastSegment.point, p.getTangentAt(p.length)],
      ]) {
        const n = out.rotate(90, at.multiply(0));
        const a = at.add(out.multiply(half * 0.8)).add(n.multiply(half * 0.8));
        const b = at.add(out.multiply(half * 0.8)).subtract(n.multiply(half * 0.8));
        // An end that joins another line, or runs into one, tells nothing about caps.
        if (paths.some((o) => o !== p && o.getNearestPoint(at).getDistance(at) < half * 0.3)) continue;
        if (depth(at.add(out.multiply(half * 1.6)).x, at.add(out.multiply(half * 1.6)).y) > 0) continue;
        if (inside(a) && inside(b)) square++;
        else round++;
      }
    }
    const sgs = p.segments;
    sgs.forEach((sg, i) => {
      if (!p.closed && (i === 0 || i === sgs.length - 1)) return;
      // The directions the line leaves the corner in, either way (curves included).
      const off = sg.location.offset;
      const tiny = Math.min(half * 0.05, p.length / 100);
      const along = (o: number) => p.getTangentAt(p.closed ? (o + p.length) % p.length : Math.max(0, Math.min(p.length, o)));
      const tin = along(off - tiny);
      const tout = along(off + tiny);
      if (!tin || !tout) return;
      const u = tin.multiply(-1).normalize();
      const v = tout.normalize();
      const angle = Math.acos(Math.max(-1, Math.min(1, u.dot(v))));
      if (angle > (150 * Math.PI) / 180 || angle < (30 * Math.PI) / 180) return;
      const outward = u.add(v).multiply(-1).normalize();
      const tip = half / Math.sin(angle / 2);
      const probe = sg.point.add(outward.multiply(half + (tip - half) * 0.25));
      if (inside(probe)) miter++;
      else rounded++;
    });
  }
  return { cap: square > round && square >= 2 ? 'square' : 'round', join: miter > 0 && miter >= rounded ? 'miter' : 'round' };
}

/** Selected filled shapes (with no stroke of their own) become stroked lines down their middle. */
export async function convertToStroke(source: string, ids: number[]): Promise<EditResult> {
  const doc = parseSvg(source);
  const nodes = strokeTargets(doc, ids);
  const paper = await loadPaper();
  // One icon pixel is one unit (24 units for a 24px icon), which the snapping and width rounding go by.
  const unit = 1;
  const edits: { start: number; end: number; text: string }[] = [];
  for (const n of nodes) {
    const fill = inherited(doc, n, 'fill') ?? 'black';
    const stroke = inherited(doc, n, 'stroke');
    if (fill === 'none') continue;
    if (n.attrs.some((a) => a.name === 'stroke') && stroke && stroke !== 'none') continue;
    const d = shapeToPathData(n);
    if (!d) continue;
    const line = centerline(paper, d, inherited(doc, n, 'fill-rule') === 'evenodd', unit);
    if (!line) continue;
    const look = pathMarkup(n, line.d)
      .replace(/\s(?:fill|fill-rule|clip-rule|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-miterlimit)="[^"]*"/g, '')
      .replace('<path ', `<path fill="none" stroke="${fill}" stroke-width="${line.width}" stroke-linecap="${line.cap}" stroke-linejoin="${line.join}" `);
    edits.push({ start: n.start, end: n.end, text: look });
  }
  if (!edits.length) return { source, select: ids };
  const next = applyEdits(source, edits);
  const after = parseSvg(next);
  const starts = new Set<number>();
  let shift = 0;
  [...edits]
    .sort((a, b) => a.start - b.start)
    .forEach((e) => {
      starts.add(e.start + shift);
      shift += e.text.length - (e.end - e.start);
    });
  // A picked group stays picked; picked shapes are picked again as their new paths.
  if (ids.some((id) => doc.nodes[id]?.tag === 'g')) return { source: next, select: ids };
  return { source: next, select: after.shapes.filter((s) => starts.has(s.start)).map((s) => s.id) };
}

/** The shapes Convert to stroke can turn into lines: filled, with no stroke of their own; a picked group gives its shapes. */
export function strokeTargets(doc: SvgDoc, ids: number[]): SvgNode[] {
  const out = new Set<SvgNode>();
  const walk = (n: SvgNode | undefined) => {
    if (!n) return;
    if (n.tag === 'g') return n.children.forEach((c) => walk(doc.nodes[c]));
    if (!SHAPE_TAGS.has(n.tag)) return;
    if (inherited(doc, n, 'fill') === 'none') return;
    const own = n.attrs.find((a) => a.name === 'stroke')?.value;
    if (own && own !== 'none') return;
    out.add(n);
  };
  ids.forEach((id) => walk(doc.nodes[id]));
  return [...out];
}
