import { nearestOn, type Piece } from './vector';
import type { Point } from './pathData';

/** A box as [left, top, right, bottom]. */
export type Box = readonly [number, number, number, number];
/** One measured gap: a line across it and its size. */
export type Gap = { x1: number; y1: number; x2: number; y2: number; size: number };

type Pair = { a: number; b: number; cross: number };

const overlapMid = (a: Box, b: Box, c: 0 | 1) => (Math.max(a[c], b[c]) + Math.min(a[c + 2], b[c + 2])) / 2;

/**
 * Equal spacing, like Figma: while a box moves along one axis among others in its row, it snaps to the spot where
 * the gaps are equal — centred between its two neighbours, or the same gap as the next pair along. Gives how far to
 * shift and the gaps to mark.
 */
export function evenSpacing(box: Box, others: Box[], axis: 'x' | 'y', tol: number): { shift: number; gaps: Gap[] } | null {
  const A = axis === 'x' ? 0 : 1;
  const C = (1 - A) as 0 | 1;
  const lo = box[A];
  const len = box[A + 2] - lo;
  const row = others.filter((b) => b[C] < box[C + 2] && b[C + 2] > box[C]);
  const before = row.filter((b) => b[A + 2] <= lo + tol).sort((p, q) => q[A + 2] - p[A + 2]);
  const after = row.filter((b) => b[A] >= box[A + 2] - tol).sort((p, q) => p[A] - q[A]);
  const P = before[0];
  const N = after[0];
  const cands: { lo: number; pairs: Pair[] }[] = [];
  const at = (nlo: number): Box => {
    const b = [...box] as [number, number, number, number];
    b[A] = nlo;
    b[A + 2] = nlo + len;
    return b;
  };
  if (P && N) {
    const nlo = (P[A + 2] + N[A] - len) / 2;
    if (nlo > P[A + 2]) {
      const me = at(nlo);
      cands.push({
        lo: nlo,
        pairs: [
          { a: P[A + 2], b: nlo, cross: overlapMid(me, P, C) },
          { a: nlo + len, b: N[A], cross: overlapMid(me, N, C) },
        ],
      });
    }
  }
  if (P) {
    const P2 = row.filter((b) => b !== P && b[A + 2] <= P[A] + 1e-6 && b[C] < P[C + 2] && b[C + 2] > P[C]).sort((p, q) => q[A + 2] - p[A + 2])[0];
    const g = P2 ? P[A] - P2[A + 2] : 0;
    if (P2 && g > 1e-6) {
      const me = at(P[A + 2] + g);
      cands.push({
        lo: P[A + 2] + g,
        pairs: [
          { a: P2[A + 2], b: P[A], cross: overlapMid(P, P2, C) },
          { a: P[A + 2], b: P[A + 2] + g, cross: overlapMid(me, P, C) },
        ],
      });
    }
  }
  if (N) {
    const N2 = row.filter((b) => b !== N && b[A] >= N[A + 2] - 1e-6 && b[C] < N[C + 2] && b[C + 2] > N[C]).sort((p, q) => p[A] - q[A])[0];
    const g = N2 ? N2[A] - N[A + 2] : 0;
    if (N2 && g > 1e-6) {
      const nlo = N[A] - g - len;
      const me = at(nlo);
      cands.push({
        lo: nlo,
        pairs: [
          { a: N[A + 2], b: N2[A], cross: overlapMid(N, N2, C) },
          { a: nlo + len, b: N[A], cross: overlapMid(me, N, C) },
        ],
      });
    }
  }
  let best: { lo: number; pairs: Pair[] } | null = null;
  for (const c of cands) if (Math.abs(c.lo - lo) <= tol && (!best || Math.abs(c.lo - lo) < Math.abs(best.lo - lo))) best = c;
  if (!best) return null;
  const gaps = best.pairs.map(({ a, b, cross }) =>
    axis === 'x' ? { x1: a, y1: cross, x2: b, y2: cross, size: b - a } : { x1: cross, y1: a, x2: cross, y2: b, size: b - a },
  );
  return { shift: best.lo - lo, gaps };
}

/** The nearest spot on any of these lines within `tol`, like Figma pulling a dragged point onto a path. */
export function nearestOnLines(p: Point, pieces: Piece[], tol: number): Point | null {
  let best: Point | null = null;
  let bestD = tol;
  for (const pc of pieces) {
    const xs = [pc.p0[0], pc.c1[0], pc.c2[0], pc.p3[0]];
    const ys = [pc.p0[1], pc.c1[1], pc.c2[1], pc.p3[1]];
    // Skip pieces whose box is out of reach before the finer search.
    if (p[0] < Math.min(...xs) - tol || p[0] > Math.max(...xs) + tol || p[1] < Math.min(...ys) - tol || p[1] > Math.max(...ys) + tol) continue;
    const hit = nearestOn(pc, p);
    if (hit.dist <= bestD) {
      bestD = hit.dist;
      best = hit.at;
    }
  }
  return best;
}

/**
 * Figma's ⌥ distances between two boxes: side by side, the gap between them; one in the other, from each side to the
 * other's; overlapping, between their near edges.
 */
export function measureLines(a: Box, b: Box): Gap[] {
  const out: Gap[] = [];
  for (const A of [0, 1] as const) {
    const C = (1 - A) as 0 | 1;
    const lap = Math.min(a[C + 2], b[C + 2]) > Math.max(a[C], b[C]);
    const cross = lap ? overlapMid(a, b, C) : (a[C] + a[C + 2]) / 2;
    const add = (from: number, to: number) => {
      if (Math.abs(to - from) < 1e-6) return;
      const [lo, hi] = [Math.min(from, to), Math.max(from, to)];
      out.push(A ? { x1: cross, y1: lo, x2: cross, y2: hi, size: hi - lo } : { x1: lo, y1: cross, x2: hi, y2: cross, size: hi - lo });
    };
    if (b[A + 2] <= a[A]) add(b[A + 2], a[A]);
    else if (b[A] >= a[A + 2]) add(a[A + 2], b[A]);
    else {
      add(a[A], b[A]);
      add(a[A + 2], b[A + 2]);
    }
  }
  return out;
}

/** A parent's sides as neighbours with no width: what sits in the middle, or as far from a side as the next one, snaps and shows its gaps. */
export const wallsOf = ([x1, y1, x2, y2]: Box): Box[] => [
  [x1, y1, x1, y2],
  [x2, y1, x2, y2],
  [x1, y1, x2, y1],
  [x1, y2, x2, y2],
];
