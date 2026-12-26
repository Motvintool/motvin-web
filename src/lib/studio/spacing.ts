import { pickedLayers, selectionBounds, shapesWithin, translateNodes } from './edit';
import { parseSvg, SHAPE_TAGS, type SvgDoc } from './svgDoc';

/**
 * Figma's smart selection: picked layers in one row (or column), not overlapping, with equal gaps. Gives the axis, the
 * layers in order (their shapes and boxes) and the shared gap; null when they aren't evenly spaced.
 */
export type Spacing = { axis: 'x' | 'y'; items: { ids: number[]; box: [number, number, number, number] }[]; gap: number };

export function smartSpacing(doc: SvgDoc, ids: number[], tol: number): Spacing | null {
  const layers = pickedLayers(doc, ids);
  if (layers.length < 2) return null;
  const items = layers
    .map((n) => {
      const own = SHAPE_TAGS.has(n.tag) ? [n.id] : shapesWithin(doc, n);
      const b = selectionBounds(doc, own);
      return b ? { ids: own, box: b as [number, number, number, number] } : null;
    })
    .filter((x): x is Spacing['items'][number] => !!x);
  if (items.length < 2) return null;
  for (const axis of ['x', 'y'] as const) {
    const [lo, hi] = axis === 'x' ? [0, 2] : [1, 3];
    const sorted = [...items].sort((a, b) => a.box[lo] - b.box[lo]);
    const gaps = sorted.slice(1).map((it, i) => it.box[lo] - sorted[i].box[hi]);
    if (gaps.some((g) => g < -tol)) continue;
    // One row: they overlap across the other axis (all share some band).
    const [clo, chi] = axis === 'x' ? [1, 3] : [0, 2];
    const band = [Math.max(...sorted.map((s) => s.box[clo])), Math.min(...sorted.map((s) => s.box[chi]))];
    if (band[0] > band[1] + tol) continue;
    const gap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    if (gaps.every((g) => Math.abs(g - gap) <= tol)) return { axis, items: sorted, gap };
  }
  return null;
}

/** Lays the layers out again with this gap between each (the first stays put). */
export function respace(source: string, s: Spacing, gap: number): string {
  const [lo, hi] = s.axis === 'x' ? [0, 2] : [1, 3];
  let at = s.items[0].box[hi] + gap;
  let out = source;
  for (const it of s.items.slice(1)) {
    const d = at - it.box[lo];
    if (Math.abs(d) > 1e-9) out = s.axis === 'x' ? translateNodes(out, it.ids, d, 0) : translateNodes(out, it.ids, 0, d);
    at += it.box[hi] - it.box[lo] + gap;
  }
  return out;
}

/** The spacing again from a source (for tests and callers that only have text). */
export const spacingIn = (source: string, ids: number[], tol: number) => smartSpacing(parseSvg(source), ids, tol);
