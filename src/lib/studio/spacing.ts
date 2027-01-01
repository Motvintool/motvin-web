import { pickedLayers, selectionBounds, shapesWithin, translateNodes } from './edit';
import { parseSvg, SHAPE_TAGS, type SvgDoc } from './svgDoc';

/**
 * Figma's smart selection: picked layers in one row, one column or a grid, not overlapping, evenly spaced. Gives the
 * layers in order (their shapes, boxes and place in the grid), the row's or column's axis, and the gaps across and
 * down (null where there's only one row or column); null when they aren't evenly spaced.
 */
type Box4 = [number, number, number, number];
export type SpacedItem = { ids: number[]; box: Box4; col: number; row: number };
export type Spacing = { axis: 'x' | 'y' | 'grid'; items: SpacedItem[]; gap: number; gapX: number | null; gapY: number | null };

/** Lines of layers that overlap across `axis` ('y': rows), each in order; null when the lines run into each other. */
function linesOf<T extends { box: Box4 }>(items: T[], lo: 0 | 1): T[][] {
  const hi = lo + 2;
  const out: { from: number; to: number; list: T[] }[] = [];
  for (const it of [...items].sort((a, b) => a.box[lo] - b.box[lo])) {
    const last = out[out.length - 1];
    // In the line when its middle is inside it.
    const mid = (it.box[lo] + it.box[hi]) / 2;
    if (last && mid < last.to) {
      last.list.push(it);
      last.to = Math.max(last.to, it.box[hi]);
    } else out.push({ from: it.box[lo], to: it.box[hi], list: [it] });
  }
  return out.map((l) => l.list.sort((a, b) => a.box[1 - lo] - b.box[1 - lo]));
}

const spans = (lines: { box: Box4 }[][], lo: 0 | 1) =>
  lines.map((l) => [Math.min(...l.map((i) => i.box[lo])), Math.max(...l.map((i) => i.box[lo + 2]))] as const);

/** The gap all neighbouring spans share; null when they differ (or overlap). */
function evenGap(list: (readonly [number, number])[], tol: number): number | null {
  const gaps = list.slice(1).map((s, i) => s[0] - list[i][1]);
  if (!gaps.length || gaps.some((g) => g < -tol)) return null;
  const gap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return gaps.every((g) => Math.abs(g - gap) <= tol) ? gap : null;
}

export function smartSpacing(doc: SvgDoc, ids: number[], tol: number): Spacing | null {
  const layers = pickedLayers(doc, ids);
  if (layers.length < 2) return null;
  const items = layers
    .map((n) => {
      const own = SHAPE_TAGS.has(n.tag) ? [n.id] : shapesWithin(doc, n);
      const b = selectionBounds(doc, own);
      return b ? { ids: own, box: b as Box4 } : null;
    })
    .filter((x) => x !== null);
  return spacingOf(items, tol);
}

/** The same from boxes alone (a component set's variants, which are layers of their own out on the canvas). */
export function spacingOf(items: { ids: number[]; box: Box4 }[], tol: number): Spacing | null {
  if (items.length < 2) return null;
  for (const axis of ['x', 'y'] as const) {
    const lo = axis === 'x' ? 0 : 1;
    const sorted = [...items].sort((a, b) => a.box[lo] - b.box[lo]);
    // One row: they overlap across the other axis (all share some band).
    const across = 1 - lo;
    if (Math.max(...sorted.map((s) => s.box[across])) > Math.min(...sorted.map((s) => s.box[across + 2])) + tol) continue;
    const gap = evenGap(
      sorted.map((s) => [s.box[lo], s.box[lo + 2]] as const),
      tol,
    );
    if (gap === null) continue;
    return {
      axis,
      items: sorted.map((it, i) => ({ ...it, col: axis === 'x' ? i : 0, row: axis === 'y' ? i : 0 })),
      gap,
      gapX: axis === 'x' ? gap : null,
      gapY: axis === 'y' ? gap : null,
    };
  }
  // A grid: every row starts in the first column, and only the last may be short.
  const rows = linesOf(items, 1);
  const cols = linesOf(items, 0);
  if (rows.length < 2 || cols.length < 2) return null;
  if (rows.some((r, i) => (i < rows.length - 1 ? r.length !== cols.length : r.length > cols.length))) return null;
  if (rows.some((r) => r.some((it, c) => !cols[c].includes(it)))) return null;
  const gapX = evenGap(spans(cols, 0), tol);
  const gapY = evenGap(spans(rows, 1), tol);
  if (gapX === null || gapY === null) return null;
  return { axis: 'grid', items: rows.flatMap((r, row) => r.map((it, col) => ({ ...it, row, col }))), gap: gapX, gapX, gapY };
}

const moved = (source: string, it: SpacedItem, dx: number, dy: number) =>
  Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9 ? translateNodes(source, it.ids, dx, dy) : source;

/** Where each column (or row) starts and ends. */
function bands(items: SpacedItem[], key: 'col' | 'row'): [number, number][] {
  const lo = key === 'col' ? 0 : 1;
  const out: [number, number][] = [];
  for (const it of items) {
    const b = out[it[key]];
    out[it[key]] = b ? [Math.min(b[0], it.box[lo]), Math.max(b[1], it.box[lo + 2])] : [it.box[lo], it.box[lo + 2]];
  }
  return out;
}

export type Shift = [number, number];
const byShift = (source: string, s: Spacing, shifts: Shift[]) => s.items.reduce((out, it, i) => moved(out, it, ...shifts[i]), source);

/** How far each layer goes to have this gap between each (the first stays put). `way`: only across, or only down. */
export function respaceShifts(s: Spacing, gap: number, way: 'x' | 'y' = s.axis === 'y' ? 'y' : 'x'): Shift[] {
  const key = way === 'x' ? 'col' : 'row';
  const old = bands(s.items, key);
  let at = old[0][0];
  const shift = old.map(([a, b]) => {
    const d = at - a;
    at += b - a + gap;
    return d;
  });
  return s.items.map((it) => (way === 'x' ? [shift[it.col], 0] : [0, shift[it.row]]));
}
/** Lays the layers out again with this gap. */
export const respace = (source: string, s: Spacing, gap: number, way?: 'x' | 'y') => byShift(source, s, respaceShifts(s, gap, way));

/**
 * Drags layer `from` to `to`'s place, like Figma's centre dots: in a row or column the ones between move along and the
 * gap stays the same; in a grid the two change places.
 */
export function reorderShifts(s: Spacing, from: number, to: number): Shift[] {
  if (from === to || !s.items[from] || !s.items[to]) return s.items.map(() => [0, 0]);
  if (s.axis === 'grid') {
    // Each takes the other's corner; then the columns and rows close up again, so different sizes keep the same gaps.
    const [a, b] = [s.items[from], s.items[to]];
    const put = (it: SpacedItem, at: SpacedItem): SpacedItem => {
      const [x, y] = at.box;
      return { ids: it.ids, col: at.col, row: at.row, box: [x, y, x + it.box[2] - it.box[0], y + it.box[3] - it.box[1]] };
    };
    const next = { ...s, items: s.items.map((it) => (it === a ? put(a, b) : it === b ? put(b, a) : it)) };
    const [across, down] = [respaceShifts(next, s.gapX ?? 0, 'x'), respaceShifts(next, s.gapY ?? 0, 'y')];
    return s.items.map((it, i) => [next.items[i].box[0] - it.box[0] + across[i][0], next.items[i].box[1] - it.box[1] + down[i][1]]);
  }
  const order = s.items.map((_, i) => i);
  order.splice(to, 0, ...order.splice(from, 1));
  return flowShifts(s, order);
}
export const reorder = (source: string, s: Spacing, from: number, to: number) => (from === to ? source : byShift(source, s, reorderShifts(s, from, to)));

/**
 * The layers laid out in this order from where the first one was, with the same gaps: some may be left out (deleted) or
 * come twice in `sizes` (copied). Gives where each one's corner goes.
 */
export function flow(s: Spacing, sizes: [number, number][]): [number, number][] {
  const [x0, y0] = [Math.min(...s.items.map((i) => i.box[0])), Math.min(...s.items.map((i) => i.box[1]))];
  if (s.axis !== 'grid') {
    let at = s.axis === 'x' ? x0 : y0;
    return sizes.map(([w, h]) => {
      const here = at;
      at += (s.axis === 'x' ? w : h) + s.gap;
      return s.axis === 'x' ? [here, s.items[0].box[1]] : [s.items[0].box[0], here];
    });
  }
  const cols = Math.max(...s.items.map((i) => i.col)) + 1;
  const wide = Array.from({ length: cols }, (_, c) => Math.max(0, ...sizes.filter((_z, i) => i % cols === c).map((z) => z[0])));
  const tall = Array.from({ length: Math.ceil(sizes.length / cols) }, (_, r) => Math.max(...sizes.slice(r * cols, (r + 1) * cols).map((z) => z[1])));
  const before = (list: number[], n: number, gap: number) => list.slice(0, n).reduce((a, b) => a + b + gap, 0);
  return sizes.map((_, i) => [x0 + before(wide, i % cols, s.gapX ?? 0), y0 + before(tall, Math.floor(i / cols), s.gapY ?? 0)]);
}
/** The same for the layers there are, in another order; each keeps its own place across the line. */
function flowShifts(s: Spacing, order: number[]): Shift[] {
  const to = flow(
    s,
    order.map((i) => [s.items[i].box[2] - s.items[i].box[0], s.items[i].box[3] - s.items[i].box[1]]),
  );
  const out: Shift[] = s.items.map(() => [0, 0]);
  order.forEach((i, k) => (out[i] = s.axis === 'x' ? [to[k][0] - s.items[i].box[0], 0] : [0, to[k][1] - s.items[i].box[1]]));
  return out;
}

/** The layer whose place is nearest a point. */
export function nearestItem(s: Spacing, p: readonly [number, number]): number {
  const far = s.items.map((it) => Math.hypot(p[0] - (it.box[0] + it.box[2]) / 2, p[1] - (it.box[1] + it.box[3]) / 2));
  return far.indexOf(Math.min(...far));
}

/** The spacing again from a source (for tests and callers that only have text). */
export const spacingIn = (source: string, ids: number[], tol: number) => smartSpacing(parseSvg(source), ids, tol);
