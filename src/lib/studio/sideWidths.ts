import { fmt, type Point } from './pathData';
import { cornersOf, shapeToPathData, smoothingOf } from './shapes';
import { attr, type SvgNode } from './svgDoc';
import { normalizePath } from './vector';

/**
 * Figma's own stroke width for each side of a rectangle: "top right bottom left", 0 for a side that isn't drawn. The
 * shape keeps an ordinary stroke as wide as its widest side, so making that stroke wider or thinner (scaling, say)
 * keeps the sides in proportion; whatever draws it (the canvas, every export) draws the band between two outlines.
 */
export const SIDE_WIDTHS_ATTR = 'data-mvs-side-widths';

const num = (n: SvgNode, k: string) => parseFloat(attr(n, k) ?? '0') || 0;

/** A rectangle's width, height and corner radius (a turned one's are kept in its note); null for anything else. */
export function rectSize(n: SvgNode | undefined): { w: number; h: number; r: number } | null {
  if (!n) return null;
  let [w, h, r] = [0, 0, 0];
  if (n.tag === 'rect') {
    if (cornersOf(n) || smoothingOf(n) > 0) return null;
    [w, h, r] = [num(n, 'width'), num(n, 'height'), parseFloat(attr(n, 'rx') ?? attr(n, 'ry') ?? '0') || 0];
  } else {
    const [kind, ...v] = (attr(n, 'data-mvs-box') ?? '').split(' ');
    if (n.tag !== 'path' || kind !== 'rect' || v.length > 3) return null;
    [w, h, r] = v.map(Number);
  }
  return w > 0 && h > 0 ? { w, h, r: Math.min(r || 0, w / 2, h / 2) } : null;
}

export type Widths = [number, number, number, number];

/** Each side's width (top, right, bottom, left) for a stroke `width` wide; null when they're all that. */
export function sideWidthsOf(n: SvgNode | undefined, width: number): Widths | null {
  const v = n && attr(n, SIDE_WIDTHS_ATTR);
  if (!v || !rectSize(n)) return null;
  const list = v.trim().split(/\s+/).map(Number);
  const max = Math.max(...list);
  if (list.length !== 4 || !list.every((x) => Number.isFinite(x) && x >= 0) || !(max > 0)) return null;
  return list.map((x) => (x * width) / max) as Widths;
}

/** Where a rectangle's own top left corner is, and which way its top and left sides run (a turned one's are turned). */
function frameOf(n: SvgNode, size: { w: number; h: number; r: number }): { at: Point; u: Point; v: Point } | null {
  if (n.tag === 'rect') return { at: [num(n, 'x'), num(n, 'y')], u: [1, 0], v: [0, 1] };
  const line = shapeToPathData(n);
  if (!line) return null;
  const pts = normalizePath(line)
    .filter((s) => s.cmd !== 'Z')
    .flatMap((s) => (s.end ? [s.end] : []));
  if (pts.length < 3) return null;
  const mid: Point = [0, 1].map((k) => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2) as Point;
  // Its first line is its top side, between the two corners' rounds.
  const len = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
  if (len < 1e-6) return null;
  const u: Point = [(pts[1][0] - pts[0][0]) / len, (pts[1][1] - pts[0][1]) / len];
  if (Math.abs(len - (size.w - 2 * size.r)) > 0.05 * size.w) return null;
  const at: Point = [pts[0][0] - u[0] * size.r, pts[0][1] - u[1] * size.r];
  const side = -u[1] * (mid[0] - at[0]) + u[0] * (mid[1] - at[1]) >= 0 ? 1 : -1;
  return { at, u, v: [-u[1] * side, u[0] * side] };
}

const K = 0.5522847498;

/** A stroke with a width per side, as the filled band it covers (nonzero); null when the shape hasn't one. */
export function sideBand(n: SvgNode, width: number, side: string | undefined): string | null {
  const t = sideWidthsOf(n, width);
  const size = t && rectSize(n);
  const frame = size && frameOf(n, size);
  if (!t || !size || !frame) return null;
  const { w, h, r } = size;
  const out = side === 'inside' ? 0 : side === 'outside' ? 1 : 0.5;
  const p = (x: number, y: number) => `${fmt(frame.at[0] + frame.u[0] * x + frame.v[0] * y, 4)} ${fmt(frame.at[1] + frame.u[1] * x + frame.v[1] * y, 4)}`;
  /** The outline moved out (or in) by its own amount on each side; the corners' rounds go with it. */
  const outline = (by: Widths, back: boolean): string => {
    const [x1, y1, x2, y2] = [-by[3], -by[0], w + by[1], h + by[2]];
    if (x2 - x1 <= 1e-9 || y2 - y1 <= 1e-9) return '';
    const round = (d: number) => (r > 0 ? Math.max(0, r + d) : 0);
    // Each corner's round across and down: top left, top right, bottom right, bottom left.
    const [T, R, B, L] = by.map(round);
    const flat = (rx: number, ry: number) => (rx > 0 && ry > 0 ? [rx, ry] : [0, 0]);
    const [tl, tr, br, bl] = [flat(L, T), flat(R, T), flat(R, B), flat(L, B)];
    const c = (a: string, b: string, end: string) => `C${a} ${b} ${end}`;
    const q = 1 - K;
    if (!back)
      return [
        `M${p(x1 + tl[0], y1)}L${p(x2 - tr[0], y1)}`,
        tr[0] && c(p(x2 - tr[0] * q, y1), p(x2, y1 + tr[1] * q), p(x2, y1 + tr[1])),
        `L${p(x2, y2 - br[1])}`,
        br[0] && c(p(x2, y2 - br[1] * q), p(x2 - br[0] * q, y2), p(x2 - br[0], y2)),
        `L${p(x1 + bl[0], y2)}`,
        bl[0] && c(p(x1 + bl[0] * q, y2), p(x1, y2 - bl[1] * q), p(x1, y2 - bl[1])),
        `L${p(x1, y1 + tl[1])}`,
        tl[0] && c(p(x1, y1 + tl[1] * q), p(x1 + tl[0] * q, y1), p(x1 + tl[0], y1)),
        'Z',
      ]
        .filter(Boolean)
        .join('');
    // The other way round, so it cuts a hole.
    return [
      `M${p(x1 + tl[0], y1)}`,
      tl[0] && c(p(x1 + tl[0] * q, y1), p(x1, y1 + tl[1] * q), p(x1, y1 + tl[1])),
      `L${p(x1, y2 - bl[1])}`,
      bl[0] && c(p(x1, y2 - bl[1] * q), p(x1 + bl[0] * q, y2), p(x1 + bl[0], y2)),
      `L${p(x2 - br[0], y2)}`,
      br[0] && c(p(x2 - br[0] * q, y2), p(x2, y2 - br[1] * q), p(x2, y2 - br[1])),
      `L${p(x2, y1 + tr[1])}`,
      tr[0] && c(p(x2, y1 + tr[1] * q), p(x2 - tr[0] * q, y1), p(x2 - tr[0], y1)),
      'Z',
    ]
      .filter(Boolean)
      .join('');
  };
  return outline(t.map((x) => x * out) as Widths, false) + outline(t.map((x) => -x * (1 - out)) as Widths, true);
}
