import type { Point } from './pathData';
import { shapeToPathData } from './shapes';
import { sideBand } from './sideWidths';
import { attr, type SvgNode } from './svgDoc';
import { normalizePath } from './vector';

/**
 * Stroke styles, like Figma's Basic / Dynamic / Brush. The shape keeps its own outline and stroke; a note says how the
 * stroke is drawn, and whatever draws it (the canvas, every export) works the drawing out from that note:
 *
 *   data-mvs-brush="dynamic:50,40,60"      a hand-drawn line: frequency, wiggle, smoothen (%)
 *   data-mvs-brush="stretch:ink,1"         a brush stretched along the line, and its direction
 *   data-mvs-brush="scatter:dots,60,20,30,40"   marks along the line: gap, wiggle, size and angle jitter (%)
 *   data-mvs-brush="stretch:own,1,M0 0L1 0…"   a brush made from a layer: its outline follows the settings, so the shape
 *                                           keeps its brush in any file (stretch: 0…1 along, −0.5…0.5 across; scatter: about 0)
 */
export const BRUSH_ATTR = 'data-mvs-brush';

export const STRETCH_BRUSHES = ['ink', 'taper', 'marker', 'dry', 'chalk'] as const;
export const SCATTER_BRUSHES = ['dots', 'splatter', 'stars', 'confetti', 'grass'] as const;
export type StretchBrush = (typeof STRETCH_BRUSHES)[number];
export type ScatterBrush = (typeof SCATTER_BRUSHES)[number];

export type StrokeStyle =
  | { kind: 'dynamic'; frequency: number; wiggle: number; smooth: number }
  | { kind: 'stretch'; brush: StretchBrush | 'own'; art?: string; flip: boolean }
  | { kind: 'scatter'; brush: ScatterBrush | 'own'; art?: string; gap: number; wiggle: number; size: number; angle: number };

export const DEFAULT_DYNAMIC: StrokeStyle = { kind: 'dynamic', frequency: 50, wiggle: 30, smooth: 60 };
export const brushStyle = (brush: string): StrokeStyle =>
  (SCATTER_BRUSHES as readonly string[]).includes(brush)
    ? { kind: 'scatter', brush: brush as ScatterBrush, gap: 60, wiggle: 20, size: 30, angle: 40 }
    : { kind: 'stretch', brush: brush as StretchBrush, flip: false };

/** A brush made from a layer, on a stroke. */
export const ownBrushStyle = (kind: 'stretch' | 'scatter', art: string): StrokeStyle =>
  kind === 'stretch' ? { kind, brush: 'own', art, flip: false } : { kind, brush: 'own', art, gap: 60, wiggle: 0, size: 0, angle: 0 };
/** Safe to keep in the note: plain path data, with spaces between its numbers. */
const ART = /^M[MLCZ\d.\- e]+$/;

const pct = (v: string | undefined, d: number) => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : d;
};

export function parseStrokeStyle(value: string | undefined): StrokeStyle | null {
  const [kind, rest = ''] = (value ?? '').split(':');
  const a = rest.split(',');
  if (kind === 'dynamic') return { kind, frequency: pct(a[0], 50), wiggle: pct(a[1], 30), smooth: pct(a[2], 60) };
  if (kind === 'stretch' && a[0] === 'own' && ART.test(a[2] ?? '')) return { kind, brush: 'own', art: a[2], flip: a[1] === '-1' };
  if (kind === 'scatter' && a[0] === 'own' && ART.test(a[5] ?? ''))
    return { kind, brush: 'own', art: a[5], gap: pct(a[1], 60), wiggle: pct(a[2], 0), size: pct(a[3], 0), angle: pct(a[4], 0) };
  if (kind === 'stretch' && (STRETCH_BRUSHES as readonly string[]).includes(a[0])) return { kind, brush: a[0] as StretchBrush, flip: a[1] === '-1' };
  if (kind === 'scatter' && (SCATTER_BRUSHES as readonly string[]).includes(a[0]))
    return { kind, brush: a[0] as ScatterBrush, gap: pct(a[1], 60), wiggle: pct(a[2], 20), size: pct(a[3], 30), angle: pct(a[4], 40) };
  return null;
}

export function strokeStyleValue(s: StrokeStyle): string {
  if (s.kind === 'dynamic') return `dynamic:${s.frequency},${s.wiggle},${s.smooth}`;
  if (s.kind === 'stretch') return `stretch:${s.brush},${s.flip ? -1 : 1}${s.art ? `,${s.art}` : ''}`;
  return `scatter:${s.brush},${s.gap},${s.wiggle},${s.size},${s.angle}${s.art ? `,${s.art}` : ''}`;
}

export const strokeStyleOf = (n: SvgNode | undefined): StrokeStyle | null => (n ? parseStrokeStyle(attr(n, BRUSH_ATTR)) : null);

/** A steady "random" number in −1…1: the same place on a line always looks the same. */
function jitter(i: number, k = 0): number {
  let h = Math.imul(i + 1, 374761393) + Math.imul(k + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}

type Line = { pts: Point[]; at: number[]; len: number; closed: boolean };

/** Every line of a path as close points, with how far along each one is. */
function linesOf(d: string): Line[] {
  const out: Line[] = [];
  let pts: Point[] = [];
  const end = (closed: boolean) => {
    if (closed && pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) > 1e-9) pts.push(pts[0]);
    if (pts.length > 1) {
      const at = [0];
      for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      if (at[at.length - 1] > 1e-9) out.push({ pts, at, len: at[at.length - 1], closed });
    }
    pts = [];
  };
  for (const s of normalizePath(d)) {
    if (s.cmd === 'M') {
      end(false);
      pts = [s.end!];
    } else if (s.cmd === 'Z') {
      const first = pts[0];
      end(true);
      if (first) pts = [first];
    } else if (s.cmd === 'L') pts.push(s.end!);
    else {
      const p = pts[pts.length - 1];
      for (let i = 1; i <= 24; i++) {
        const t = i / 24;
        const u = 1 - t;
        const mix = (k: 0 | 1) => u * u * u * p[k] + 3 * u * u * t * s.c1![k] + 3 * u * t * t * s.c2![k] + t * t * t * s.end![k];
        pts.push([mix(0), mix(1)]);
      }
    }
  }
  end(false);
  return out;
}

/** The spot `s` along a line, and which way the line runs there. */
function spot(line: Line, s: number, hint: { i: number }): { p: Point; t: Point } {
  let i = hint.i;
  while (i < line.at.length - 2 && line.at[i + 1] < s) i++;
  hint.i = i;
  const [a, b] = [line.pts[i], line.pts[i + 1]];
  const len = line.at[i + 1] - line.at[i] || 1;
  const k = Math.max(0, Math.min(1, (s - line.at[i]) / len));
  return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], t: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] };
}

function sample(line: Line, step: number, max = 1200): { p: Point; t: Point; s: number }[] {
  const n = Math.max(2, Math.min(max, Math.round(line.len / step)));
  const hint = { i: 0 };
  return Array.from({ length: n + 1 }, (_, i) => ({ ...spot(line, (line.len * i) / n, hint), s: i / n }));
}

const writer = (w: number) => {
  const places = w > 20 ? 1 : w > 2 ? 2 : 3;
  const k = 10 ** places;
  return (v: number) => String(Math.round(v * k) / k || 0);
};

/** A smooth curve through points, keeping `corners` sharp. */
function through(pts: Point[], closed: boolean, corners: Set<number>, f: (v: number) => string): string {
  const xy = (p: Point) => `${f(p[0])} ${f(p[1])}`;
  const n = pts.length;
  let d = `M${xy(pts[0])}`;
  const at = (i: number) => (closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i)));
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b] = [at(i), at(i + 1)];
    const [p1, p2] = [pts[a], pts[b]];
    const p0 = corners.has(a) ? p1 : pts[at(i - 1)];
    const p3 = corners.has(b) ? p2 : pts[at(i + 2)];
    d += `C${xy([p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6])} ${xy([p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6])} ${xy(p2)}`;
  }
  return closed ? `${d}Z` : d;
}

/** How far along a line it turns sharply (its corners). */
const cornersOf = (line: Line): number[] =>
  line.at.filter((_, i) => {
    const [n, last] = [line.pts.length, line.closed && Math.hypot(line.pts[0][0] - line.pts.at(-1)![0], line.pts[0][1] - line.pts.at(-1)![1]) < 1e-6];
    if (i === n - 1 || (i === 0 && !last)) return false;
    const [p, q, r] = [line.pts[i === 0 ? n - 2 : i - 1], line.pts[i], line.pts[i + 1]];
    const turn = Math.atan2(r[1] - q[1], r[0] - q[0]) - Math.atan2(q[1] - p[1], q[0] - p[0]);
    return Math.cos(turn) < 0.9;
  });

/**
 * Figma's Dynamic stroke: the line pushed off its path by a steady wobble, its own curves and corners kept. Still a line
 * (its width, ends and dashes stay).
 */
function dynamicLine(lines: Line[], w: number, s: Extract<StrokeStyle, { kind: 'dynamic' }>): string {
  const f = writer(w);
  const step = w * (1.2 + (1 - s.frequency / 100) * 14);
  const reach = (s.wiggle / 100) * w * 2.5;
  const soft = s.smooth / 100;
  return lines
    .map((line, l) => {
      // One push for each step along the line, blended from one to the next.
      const knots = Math.max(line.closed ? 3 : 1, Math.min(600, Math.round(line.len / step)));
      const push = (at: number, k: number) => {
        const v = (at / line.len) * knots;
        const i = Math.min(knots - 1, Math.floor(v));
        const t = v - i;
        const u = t + (t * t * (3 - 2 * t) - t) * soft;
        const from = jitter(i, l * 2 + k);
        const to = jitter(line.closed ? (i + 1) % knots : i + 1, l * 2 + k);
        return (from + (to - from) * u) * reach;
      };
      const gap = Math.max(line.len / 1200, Math.min(step / 5, w));
      const n = Math.max(2, Math.round(line.len / gap));
      const sharp = cornersOf(line);
      const even = Array.from({ length: line.closed ? n : n + 1 }, (_, i) => (line.len * i) / n).filter((v) => !sharp.some((c) => Math.abs(c - v) < gap / 3));
      const all = [...even.map((v) => ({ v, corner: false })), ...sharp.map((v) => ({ v, corner: true }))].sort((a, b) => a.v - b.v);
      const hint = { i: 0 };
      const pts = all.map(({ v }): Point => {
        const { p } = spot(line, v, hint);
        return [p[0] + push(v, 0), p[1] + push(v, 1)];
      });
      return through(pts, line.closed, new Set(all.flatMap((a, i) => (a.corner ? [i] : []))), f);
    })
    .join('');
}

/** A band along part of a line: `half(s)` its half width, `off(s)` how far off the line it runs. */
function band(spots: { p: Point; t: Point; s: number }[], half: (s: number, i: number, side: 1 | -1) => number, off: number, f: (v: number) => string) {
  const edge = (side: 1 | -1) =>
    spots.map(({ p, t, s }, i): Point => {
      const a = off + side * Math.max(0, half(s, i, side));
      return [p[0] - t[1] * a, p[1] + t[0] * a];
    });
  const pts = [...edge(1), ...edge(-1).reverse()];
  return `M${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}Z`;
}

/** A made brush's outline as rings of points, kept (the same brush draws many strokes). */
const arts = new Map<string, Point[][]>();
function artOf(art: string): Point[][] {
  const hit = arts.get(art);
  if (hit) return hit;
  const rings = linesOf(art).map((l) => l.pts);
  if (arts.size > 60) arts.clear();
  arts.set(art, rings);
  return rings;
}

/** A made brush laid along a line: its length over the line's, its height the stroke's width. */
function laid(line: Line, w: number, s: { art?: string; flip: boolean }, f: (v: number) => string): string {
  const step = Math.max(1 / 600, (w * 0.35) / line.len);
  const hint = { i: 0 };
  let was = 0;
  const put = ([x, y]: Point) => {
    const at = Math.max(0, Math.min(1, s.flip ? 1 - x : x)) * line.len;
    // (The line is walked forwards; a step back starts it over.)
    if (at < was) hint.i = 0;
    was = at;
    const { p, t } = spot(line, at, hint);
    // Turned round, it's mirrored both ways, so it reads the same from the other end.
    const off = (s.flip ? -y : y) * w;
    return `${f(p[0] - t[1] * off)} ${f(p[1] + t[0] * off)}`;
  };
  return artOf(s.art ?? '')
    .map((ring) => {
      const pts = ring.flatMap((q, i): Point[] => {
        const next = ring[i + 1];
        const n = next ? Math.min(600, Math.ceil(Math.abs(next[0] - q[0]) / step)) : 1;
        return n > 1 ? Array.from({ length: n }, (_, k): Point => [q[0] + ((next[0] - q[0]) * k) / n, q[1] + ((next[1] - q[1]) * k) / n]) : [q];
      });
      return `M${pts.map(put).join('L')}Z`;
    })
    .join('');
}

function stretched(lines: Line[], w: number, s: Extract<StrokeStyle, { kind: 'stretch' }>): string {
  const f = writer(w);
  if (s.brush === 'own') return lines.map((line) => laid(line, w, s, f)).join('');
  const h = w / 2;
  const way = (v: number) => (s.flip ? 1 - v : v);
  return lines
    .map((line, l) => {
      if (s.brush === 'taper') {
        // Thick at its start, down to a point.
        return band(sample(line, w * 0.4), (v) => h * Math.sqrt(Math.max(0, 1 - way(v))), 0, f);
      }
      if (s.brush === 'ink') {
        // A pen pressed and lifted: thin ends, a full middle, a slightly uneven edge.
        return band(sample(line, w * 0.4), (v, i, side) => h * (0.12 + 0.88 * Math.sin(Math.PI * way(v) ** 0.7)) * (1 + 0.06 * jitter(i, side + l)), 0, f);
      }
      if (s.brush === 'marker') return band(sample(line, w * 0.3), (_v, i, side) => h * (0.92 + 0.08 * jitter(i, side + l)), 0, f);
      if (s.brush === 'dry') {
        // Many bristles, each lifting off the paper now and then, more so towards the end.
        const bristles = 9;
        const spots = sample(line, w * 0.35, 500);
        let d = '';
        for (let b = 0; b < bristles; b++) {
          const off = (h * (2 * (b + 0.5))) / bristles - h;
          let run: typeof spots = [];
          const done = () => {
            if (run.length > 1) d += band(run, (_v, i, side) => (h / bristles) * (1.05 + 0.5 * jitter(i + b * 97, side)), off, f);
            run = [];
          };
          spots.forEach((p, i) => {
            const lift = 0.5 + 0.5 * jitter(Math.floor(i / 3) + b * 53, 7 + l);
            if (lift < 0.12 + 0.6 * way(p.s) ** 2) done();
            else run.push(p);
          });
          done();
        }
        return d;
      }
      // Chalk: a crowd of small grains, thinner towards the edges.
      const grains = Math.min(1600, Math.max(12, Math.round((line.len / w) * 26)));
      const hint = { i: 0 };
      let d = '';
      for (let i = 0; i < grains; i++) {
        const { p, t } = spot(line, (line.len * (i + 0.5)) / grains, hint);
        const a = jitter(i, 3 + l) * Math.abs(jitter(i, 4 + l)) ** 0.35 * h;
        const r = h * (0.07 + 0.11 * Math.abs(jitter(i, 5 + l)));
        const c: Point = [p[0] - t[1] * a, p[1] + t[0] * a];
        const turn = jitter(i, 6) * Math.PI;
        const corner = (k: number): string => {
          const q = turn + (k * Math.PI) / 2;
          const rr = r * (1 + 0.5 * jitter(i * 4 + k, 8));
          return `${f(c[0] + Math.cos(q) * rr)} ${f(c[1] + Math.sin(q) * rr)}`;
        };
        d += `M${corner(0)}L${corner(1)}L${corner(2)}L${corner(3)}Z`;
      }
      return d;
    })
    .join('');
}

/** Each scatter mark, about its middle, one unit across. */
const MARKS: Record<Exclude<ScatterBrush, 'dots' | 'splatter'>, Point[]> = {
  stars: Array.from({ length: 10 }, (_, i): Point => {
    const [a, r] = [(i * Math.PI) / 5 - Math.PI / 2, i % 2 ? 0.22 : 0.52];
    return [Math.cos(a) * r, Math.sin(a) * r];
  }),
  confetti: [
    [-0.45, -0.18],
    [0.45, -0.18],
    [0.45, 0.18],
    [-0.45, 0.18],
  ],
  grass: [
    [-0.12, 0.5],
    [-0.02, -0.1],
    [0.1, -0.6],
    [0.06, 0],
    [0.12, 0.5],
  ],
};

function scattered(lines: Line[], w: number, s: Extract<StrokeStyle, { kind: 'scatter' }>): string {
  const f = writer(w);
  const step = w * (0.35 + (s.gap / 100) * 1.8);
  const rings = s.brush === 'own' ? artOf(s.art ?? '') : [];
  // (A detailed brush repeats less often, so a long line stays quick.)
  const most =
    s.brush === 'own'
      ? Math.max(
          20,
          Math.min(
            1500,
            80000 /
              Math.max(
                1,
                rings.reduce((k, r) => k + r.length, 0),
              ),
          ),
        )
      : 1500;
  return lines
    .map((line, l) => {
      const n = Math.max(1, Math.min(Math.floor(most), Math.round(line.len / step)));
      const hint = { i: 0 };
      let d = '';
      for (let i = 0; i < (line.closed ? n : n + 1); i++) {
        const { p, t } = spot(line, (line.len * i) / n, hint);
        const drops = s.brush === 'splatter' ? 3 : 1;
        for (let k = 0; k < drops; k++) {
          const g = i * drops + k;
          const spread = (s.brush === 'splatter' ? 0.9 : 0) + (s.wiggle / 100) * 1.5;
          const a = jitter(g, 11 + l) * spread * w;
          const b = s.brush === 'splatter' ? jitter(g, 12 + l) * step * 0.5 : 0;
          const c: Point = [p[0] - t[1] * a + t[0] * b, p[1] + t[0] * a + t[1] * b];
          const size = w * (s.brush === 'splatter' ? 0.42 : 1) * (1 - (s.size / 100) * 0.85 * Math.abs(jitter(g, 13 + l)));
          if (s.brush === 'dots' || s.brush === 'splatter') {
            const r = size / 2;
            d += `M${f(c[0] - r)} ${f(c[1])}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
            continue;
          }
          const turn = Math.atan2(t[1], t[0]) + (s.angle / 100) * Math.PI * jitter(g, 14 + l);
          const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
          const marks = s.brush === 'own' ? rings : [MARKS[s.brush]];
          for (const mark of marks)
            d += `M${mark.map(([x, y]) => `${f(c[0] + (x * cos - y * sin) * size)} ${f(c[1] + (x * sin + y * cos) * size)}`).join('L')}Z`;
        }
      }
      return d;
    })
    .join('');
}

const drawn = new Map<string, { d: string; filled: boolean }>();

/** How a shape's styled stroke is drawn: path data, and whether that's filled (a brush) or stroked (a dynamic line). */
export function styledStroke(n: SvgNode, width: number): { d: string; filled: boolean } | null {
  const style = strokeStyleOf(n);
  if (!(width > 0)) return null;
  // A width of its own on each side of a rectangle: the band it covers, filled.
  if (!style) {
    const band = sideBand(n, width, attr(n, 'data-mvs-side'));
    return band ? { d: band, filled: true } : null;
  }
  const line = shapeToPathData(n);
  if (!line) return null;
  const key = `${attr(n, BRUSH_ATTR)}|${width}|${line}`;
  const hit = drawn.get(key);
  if (hit) return hit;
  const lines = linesOf(line);
  if (!lines.length) return null;
  const out = {
    d: style.kind === 'dynamic' ? dynamicLine(lines, width, style) : style.kind === 'stretch' ? stretched(lines, width, style) : scattered(lines, width, style),
    filled: style.kind !== 'dynamic',
  };
  if (!out.d) return null;
  if (drawn.size > 300) drawn.clear();
  drawn.set(key, out);
  return out;
}
