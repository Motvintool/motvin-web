import type { Point } from './pathData';
import { normalizePath } from './vector';

/** A 2D affine matrix [a b c d e f]: x' = a·x + c·y + e, y' = b·x + d·y + f (SVG's order). */
export type Matrix = [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** m · n: apply n first, then m. */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** An SVG transform attribute (translate, scale, rotate, skewX, skewY, matrix, in any mix) as one matrix. */
export function parseTransform(text: string | null | undefined): Matrix {
  let out = IDENTITY;
  if (!text) return out;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  for (const m of text.matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const v = (m[2].match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    let t: Matrix = IDENTITY;
    switch (m[1]) {
      case 'matrix':
        if (v.length === 6) t = v as Matrix;
        break;
      case 'translate':
        t = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0];
        break;
      case 'scale':
        t = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0];
        break;
      case 'rotate': {
        const [a, cx = 0, cy = 0] = v;
        const c = Math.cos(rad(a ?? 0));
        const s = Math.sin(rad(a ?? 0));
        t = multiply(multiply([1, 0, 0, 1, cx, cy], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
        break;
      }
      case 'skewX':
        t = [1, 0, Math.tan(rad(v[0] ?? 0)), 1, 0, 0];
        break;
      case 'skewY':
        t = [1, Math.tan(rad(v[0] ?? 0)), 0, 1, 0, 0];
        break;
    }
    out = multiply(out, t);
  }
  return out;
}

const apply = (m: Matrix, p: Point): Point => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

/**
 * Path data with a matrix built in: every point moved, curves stay exact (arcs become curves first). Every command
 * is written out (no short forms), which every reader of path data, Android's included, takes.
 */
export function transformPathData(d: string, m: Matrix): string {
  const n = (v: number) => String(Math.round(v * 1e4) / 1e4);
  const p = (q: Point) => {
    const [x, y] = apply(m, q);
    return `${n(x)} ${n(y)}`;
  };
  return normalizePath(d)
    .map((s) => (s.cmd === 'Z' ? 'Z' : s.cmd === 'C' ? `C${p(s.c1!)} ${p(s.c2!)} ${p(s.end!)}` : `${s.cmd}${p(s.end!)}`))
    .join('');
}

/** How much a matrix scales lengths on average (for stroke widths): √|det|. */
export const lengthScale = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
