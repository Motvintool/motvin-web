import type { Point } from './pathData';
import type { ShapeHandle } from './shapes';

/** Which of a shape's handles show in point editing, and how big its dots are (in the drawing's units). */
export type HandleView = { handles: ShapeHandle[]; dot: number; dense: boolean };

/**
 * Like Figma: where the points sit closer together than a few dots across (a traced logo, or zoomed far out), the
 * dots get smaller and a point's curve handles show only once it's picked; drawn full size with every handle, the dots
 * covered the shape. Shared by the SVG handles and the GPU layer, so both always show the same.
 */
export function handleView(all: ShapeHandle[], isSel: boolean, activeKey: string | null, r: number): HandleView {
  const points = all.filter((h) => h.kind === 'point');
  // How far apart the points sit: the middle gap between neighbours.
  const gaps = points
    .slice(1)
    .map((p, i) => Math.hypot(p.at[0] - points[i].at[0], p.at[1] - points[i].at[1]))
    .sort((a, b) => a - b);
  const gap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : Infinity;
  const dense = gap < r * 4;
  const dot = dense ? Math.max(r * 0.4, gap / 3) : r;
  const picked: Point[] = points.filter((p) => activeKey?.includes(`|${p.key}|`)).map((p) => p.at);
  const handles = all.filter(
    (h) =>
      h.kind === 'point' ||
      (isSel && (!dense || activeKey?.includes(`|${h.key}|`) || (!!h.anchor && picked.some((a) => a[0] === h.anchor![0] && a[1] === h.anchor![1])))),
  );
  return { handles, dot, dense };
}

/** A handle's dot radius: picked shapes show full dots (control handles a little smaller), others small grey ones. */
export const handleSize = (h: ShapeHandle, isSel: boolean, dot: number) => (isSel ? (h.kind === 'control' ? dot * 0.8 : dot) : dot * 0.6);
