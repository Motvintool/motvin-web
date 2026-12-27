import { loadPaper } from './boolean';
import { fmt } from './pathData';

/**
 * Image Trace, like Illustrator's: a picture (a sketch, a photo, a scanned logo) becomes filled vector shapes.
 *
 * How: the picture's colours are cut down to a few (k-means), then each colour is traced as one shape. The shapes are
 * stacked, biggest area first, and each covers its own pixels plus those of every colour drawn after it, so there are
 * never hairline gaps between colours. Each outline is traced along the pixel edges, the staircase is smoothed away,
 * and paper.js fits smooth curves to what's left.
 */

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };
export type TraceDetail = 'low' | 'medium' | 'high';
export type TraceOptions = { colors: number; detail: TraceDetail; ignoreWhite: boolean };
export type Rgb = [number, number, number];
type Pt = [number, number];

const DETAIL = {
  low: { size: 240, speck: 24, fit: 2.4, corner: 5 },
  medium: { size: 360, speck: 10, fit: 1.4, corner: 4 },
  high: { size: 520, speck: 3, fit: 0.8, corner: 3 },
} satisfies Record<TraceDetail, { size: number; speck: number; fit: number; corner: number }>;

/** The size to draw the picture at before tracing (bigger keeps more detail, but takes longer). */
export const traceSize = (detail: TraceDetail) => DETAIL[detail].size;

/** The picture's colours cut down to `k`: a palette and, for each pixel, its colour's index (-1: see-through). */
export function quantize(px: Pixels, k: number): { palette: Rgb[]; labels: Int16Array } {
  const n = px.width * px.height;
  const labels = new Int16Array(n).fill(-1);
  const solid: number[] = [];
  for (let i = 0; i < n; i++) if (px.data[i * 4 + 3] >= 128) solid.push(i);
  if (!solid.length) return { palette: [], labels };
  const rgb = (i: number): Rgb => [px.data[i * 4], px.data[i * 4 + 1], px.data[i * 4 + 2]];
  const d2 = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // Start from the picture's most common colours (a coarse histogram), each clearly different from the ones before,
  // so the soft blended pixels along edges never win a colour of their own.
  const step = Math.max(1, Math.floor(solid.length / 20000));
  const sample = solid.filter((_, j) => j % step === 0).map(rgb);
  const bins = new Map<number, { n: number; sum: [number, number, number] }>();
  for (const c of sample) {
    const key = ((c[0] >> 4) << 8) | ((c[1] >> 4) << 4) | (c[2] >> 4);
    const bin = bins.get(key);
    if (bin) {
      bin.n++;
      bin.sum[0] += c[0];
      bin.sum[1] += c[1];
      bin.sum[2] += c[2];
    } else bins.set(key, { n: 1, sum: [c[0], c[1], c[2]] });
  }
  const common = [...bins.values()].sort((a, b) => b.n - a.n).map((b) => b.sum.map((v) => v / b.n) as Rgb);
  const centres: Rgb[] = [];
  for (const gap of [60, 30, 12, 0]) {
    for (const c of common) {
      if (centres.length >= k) break;
      if (centres.every((m) => d2(c, m) > gap * gap)) centres.push(c);
    }
    if (centres.length >= k || centres.length >= common.length) break;
  }
  for (let round = 0; round < 12; round++) {
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (const c of sample) {
      let bi = 0;
      for (let m = 1; m < centres.length; m++) if (d2(c, centres[m]) < d2(c, centres[bi])) bi = m;
      sum[bi][0] += c[0];
      sum[bi][1] += c[1];
      sum[bi][2] += c[2];
      sum[bi][3]++;
    }
    centres.forEach((_, m) => {
      if (sum[m][3]) centres[m] = [sum[m][0] / sum[m][3], sum[m][1] / sum[m][3], sum[m][2] / sum[m][3]];
    });
  }
  for (const i of solid) {
    const c = rgb(i);
    let bi = 0;
    for (let m = 1; m < centres.length; m++) if (d2(c, centres[m]) < d2(c, centres[bi])) bi = m;
    labels[i] = bi;
  }
  return { palette: centres.map((c) => c.map(Math.round) as Rgb), labels };
}

/**
 * The outlines of the set pixels in a mask, as closed loops of pixel corners. Outer edges run one way round and holes
 * the other, so the loops fill correctly as one shape. Where two areas only touch at a corner they stay apart.
 */
export function maskLoops(mask: Uint8Array, w: number, h: number): Pt[][] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  // Each boundary edge, keyed by its start corner; clockwise round each set pixel (y down).
  const out = new Map<number, number[]>();
  const key = (x: number, y: number) => y * (w + 1) + x;
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const k = key(x0, y0);
    const list = out.get(k);
    if (list) list.push(key(x1, y1));
    else out.set(k, [key(x1, y1)]);
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!on(x, y)) continue;
      if (!on(x, y - 1)) add(x, y, x + 1, y);
      if (!on(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!on(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!on(x - 1, y)) add(x, y + 1, x, y);
    }
  const xy = (k: number): Pt => [k % (w + 1), Math.floor(k / (w + 1))];
  const loops: Pt[][] = [];
  for (const [start, ends] of out) {
    while (ends.length) {
      const loop: Pt[] = [xy(start)];
      let prev = start;
      let cur = ends.pop()!;
      for (let guard = 0; cur !== start && guard < 4 * (w + 1) * (h + 1); guard++) {
        loop.push(xy(cur));
        const next = out.get(cur);
        if (!next?.length) break;
        let pick = 0;
        if (next.length > 1) {
          // A corner where two areas touch: turn right (stay with this area), so the two never join.
          const [px, py] = xy(prev);
          const [cx, cy] = xy(cur);
          const [dx, dy] = [cx - px, cy - py];
          const right: Pt = [-dy, dx];
          pick = Math.max(
            0,
            next.findIndex((n) => {
              const [nx, ny] = xy(n);
              return nx - cx === right[0] && ny - cy === right[1];
            }),
          );
        }
        prev = cur;
        cur = next.splice(pick, 1)[0];
      }
      if (loop.length >= 4) loops.push(loop);
    }
  }
  return loops;
}

const area = (pts: Pt[]) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
};

/**
 * A loop's sharp corners: where two long straight pixel edges meet (a box's corner). A pixel staircase (a slope or a
 * curve) has short runs, so it stays smooth.
 */
function cornersOf(loop: Pt[], minRun: number): number[] {
  const n = loop.length;
  const dir = (i: number) => {
    const p = loop[i];
    const q = loop[(i + 1) % n];
    return `${Math.sign(q[0] - p[0])},${Math.sign(q[1] - p[1])}`;
  };
  // Runs of edges going the same way, and their lengths.
  const turns: number[] = [];
  for (let i = 0; i < n; i++) if (dir((i - 1 + n) % n) !== dir(i)) turns.push(i);
  if (turns.length < 2) return [];
  const len = (k: number) => (turns[(k + 1) % turns.length] - turns[k] + n) % n || n;
  return turns.filter((_, k) => len(k) >= minRun && len((k - 1 + turns.length) % turns.length) >= minRun);
}

type PaperLib = Awaited<ReturnType<typeof loadPaper>>;

/**
 * Evens out the pixel staircase: each point moved to the average of its neighbours, `passes` times. The ends of an
 * open run stay put (they are corners). Fewer wiggles to follow means far fewer curves for the same outline.
 */
function relax(pts: Pt[], closed: boolean, passes: number): Pt[] {
  let cur = pts;
  const n = pts.length;
  if (n < 5) return pts;
  for (let pass = 0; pass < passes; pass++) {
    cur = cur.map((p, i) => {
      if (!closed && (i === 0 || i === n - 1)) return p;
      const a = cur[(i - 1 + n) % n];
      const b = cur[(i + 1) % n];
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
    });
  }
  return cur;
}

/** How many times the staircase is evened out before curves are fitted. */
const SMOOTH = 2;

/** One loop as smooth curves: the pixel steps rounded off, sharp corners kept, fitted within `fit` pixels. */
function fitLoop(paper: PaperLib, loop: Pt[], fit: number, minRun: number): InstanceType<PaperLib['Path']> {
  const n = loop.length;
  const mid = (i: number): Pt => {
    const p = loop[i % n];
    const q = loop[(i + 1) % n];
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  };
  const corners = cornersOf(loop, minRun);
  if (!corners.length) {
    // No corners (a dot, a blob). paper's simplify on a closed loop can go wrong (a small dot came out as 1 to 3
    // points with flat sides, up to its whole radius off): then it's fitted as four open stretches joined smoothly.
    const pts = relax(
      loop.map((_, i) => mid(i)),
      true,
      SMOOTH,
    );
    // The whole loop fitted at once is fewest curves, and usually right; it's kept when it stays on the outline.
    const whole = new paper.Path({ segments: pts, closed: true, insert: false });
    whole.simplify(fit);
    const off = Math.max(
      ...pts.filter((_, i) => i % 2 === 0).map((p) => whole.getNearestPoint(new paper.Point(p[0], p[1])).getDistance(new paper.Point(p[0], p[1]))),
    );
    if (whole.segments.length >= 4 && off <= Math.max(2, fit * 2)) return whole;
    const m = pts.length;
    const cuts = [0, 1, 2, 3].map((q) => Math.round((q * m) / 4));
    const out = new paper.Path({ insert: false });
    cuts.forEach((c, k) => {
      const end = k === 3 ? m : cuts[k + 1];
      const part: Pt[] = [];
      for (let i = c; i <= end; i++) part.push(pts[i % m]);
      const run = new paper.Path({ segments: part, insert: false });
      if (part.length > 3) run.simplify(fit);
      run.segments.forEach((seg, j) => {
        if (j === run.segments.length - 1) return; // the next stretch starts there
        if (j === 0 && out.segments.length) {
          out.lastSegment.handleOut = seg.handleOut;
          return;
        }
        out.add(seg.clone());
      });
      const last = run.segments[run.segments.length - 1];
      out.add(new paper.Segment(last.point, last.handleIn, new paper.Point(0, 0)));
    });
    // The last stretch ended where the first began: close onto it.
    const dup = out.lastSegment;
    out.firstSegment.handleIn = dup.handleIn;
    dup.remove();
    out.closed = true;
    // Where two stretches meet the line runs straight through (no kink): both handles on one line.
    cuts.forEach((_, k) => {
      const seg = out.segments.find((sg) => sg.point.x === pts[cuts[k] % m][0] && sg.point.y === pts[cuts[k] % m][1]);
      if (!seg || seg.handleIn.isZero() || seg.handleOut.isZero()) return;
      const dir = seg.handleOut.normalize().subtract(seg.handleIn.normalize()).normalize();
      seg.handleOut = dir.multiply(seg.handleOut.length);
      seg.handleIn = dir.multiply(-seg.handleIn.length);
    });
    return out;
  }
  // Fit each stretch between two corners on its own, so the corners stay sharp.
  const out = new paper.Path({ insert: false });
  corners.forEach((c, k) => {
    const next = corners[(k + 1) % corners.length];
    const end = next > c ? next : next + n;
    const pts: Pt[] = [loop[c]];
    for (let i = c; i < end; i++) pts.push(mid(i));
    pts.push(loop[next]);
    const run = new paper.Path({ segments: relax(pts, false, SMOOTH), insert: false });
    if (pts.length > 3) run.simplify(fit);
    run.segments.forEach((seg, j) => {
      if (j === run.segments.length - 1) return; // the next stretch starts there
      if (j === 0 && out.segments.length) {
        // The corner itself: a sharp turn, so only the new stretch's handle out.
        out.lastSegment.handleOut = seg.handleOut;
        return;
      }
      out.add(seg.clone());
    });
    const last = run.segments[run.segments.length - 1];
    out.add(new paper.Segment(last.point, last.handleIn, new paper.Point(0, 0)));
  });
  // The last stretch ended on the first corner: close onto it.
  const dup = out.lastSegment;
  out.firstSegment.handleIn = dup.handleIn;
  dup.remove();
  out.closed = true;
  return out;
}

const hex = (c: Rgb) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const isWhite = (c: Rgb) => c[0] > 235 && c[1] > 235 && c[2] > 235;

/**
 * A colour that's only the soft blend along edges (asking for more colours than the picture has): almost none of its
 * pixels sit inside an area of their own, and it's a mix of two other colours. Its pixels go to the nearest colour next to them, so a dot isn't edged with
 * grey slivers.
 */
export function blendsAway(px: Pixels, palette: Rgb[], labels: Int16Array) {
  const { width: w, height: h } = px;
  const total = palette.map(() => 0);
  const inner = palette.map(() => 0);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = labels[y * w + x];
      if (l < 0) continue;
      total[l]++;
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        const i = y * w + x;
        if (labels[i - 1] === l && labels[i + 1] === l && labels[i - w] === l && labels[i + w] === l) inner[l]++;
      }
    }
  // A mix of two other colours (grey between black and white), not a colour of its own (a thin red line stays).
  const between = (m: number) =>
    palette.some((a, i) =>
      palette.some((b, j) => {
        if (i === m || j === m || j <= i) return false;
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const am = [palette[m][0] - a[0], palette[m][1] - a[1], palette[m][2] - a[2]];
        const len = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
        if (!len) return false;
        const t = (am[0] * ab[0] + am[1] * ab[1] + am[2] * ab[2]) / len;
        if (t <= 0 || t >= 1) return false;
        return (am[0] - t * ab[0]) ** 2 + (am[1] - t * ab[1]) ** 2 + (am[2] - t * ab[2]) ** 2 < 40 ** 2;
      }),
    );
  const blend = palette.map((_, m) => total[m] > 0 && inner[m] < total[m] * 0.15 && between(m));
  // Never every colour: a picture of only thin lines keeps them.
  if (blend.every((b, m) => b || total[m] === 0)) return;
  const d2 = (i: number, c: Rgb) => (px.data[i * 4] - c[0]) ** 2 + (px.data[i * 4 + 1] - c[1]) ** 2 + (px.data[i * 4 + 2] - c[2]) ** 2;
  // Spread inwards a ring at a time, so a pixel takes a colour from beside it (not one from across the picture).
  for (let round = 0; round < 8; round++) {
    let left = 0;
    const next = labels.slice();
    for (let i = 0; i < w * h; i++) {
      const l = labels[i];
      if (l < 0 || !blend[l]) continue;
      const x = i % w;
      let best = -1;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= w * h) continue;
        const m = labels[j];
        if (m >= 0 && !blend[m] && (best < 0 || d2(i, palette[m]) < d2(i, palette[best]))) best = m;
      }
      if (best >= 0) next[i] = best;
      else left++;
    }
    labels.set(next);
    if (!left) break;
  }
}

/**
 * Traces a picture into a group of filled shapes, placed in the box `place` (logo units). The picture should already
 * be drawn at `traceSize(detail)` or smaller.
 */
export async function traceImage(px: Pixels, opts: TraceOptions, place: { x: number; y: number; width: number; height: number }): Promise<string> {
  const paper = await loadPaper();
  const set = DETAIL[opts.detail];
  const k = Math.max(1, Math.min(16, Math.round(opts.colors)));
  let { palette, labels } = quantize(px, k);
  // No white, but too few colours for white to get one of its own (one colour of a black logo on white is one grey
  // square): white is given its own colour, then left out.
  if (opts.ignoreWhite && !palette.some(isWhite)) {
    const more = quantize(px, k + 1);
    if (more.palette.some(isWhite)) ({ palette, labels } = more);
  }
  const { width: w, height: h } = px;
  blendsAway(px, palette, labels);
  const sx = place.width / w;
  const sy = place.height / h;
  const counts = palette.map((_, m) => labels.reduce((n, l) => n + (l === m ? 1 : 0), 0));
  // Biggest areas first (usually the background), each later colour drawn over the ones before it.
  const order = palette.map((_, m) => m).sort((a, b) => counts[b] - counts[a]);
  const shapes: string[] = [];
  // No white: white is left out, so it shows as holes (before, the colour under it still covered its pixels, and a
  // white drawing on a coloured disc came out as a plain disc).
  const dropped = (m: number) => opts.ignoreWhite && isWhite(palette[m]);
  const fitted = (loop: Pt[]) => {
    const path = fitLoop(paper, loop, set.fit, set.corner);
    path.scale(sx, sy, new paper.Point(0, 0));
    path.translate(new paper.Point(place.x, place.y));
    const d = path.pathData;
    path.remove();
    return d;
  };
  order.forEach((m, rank) => {
    if (dropped(m)) return;
    const later = new Set(order.slice(rank).filter((l) => !dropped(l)));
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (labels[i] >= 0 && later.has(labels[i])) mask[i] = 1;
    // One shape per separate area (its outline and its own holes), like Figma's Vectorize: one shape with every
    // area's points was slow to show and to edit.
    for (const region of regions(maskLoops(mask, w, h).filter((loop) => Math.abs(area(loop)) >= set.speck))) {
      const parts = region.map(fitted).filter(Boolean);
      if (parts.length) shapes.push(`<path d="${parts.join(' ')}" fill="${hex(palette[m])}" stroke="none" fill-rule="evenodd" />`);
    }
  });
  if (!shapes.length) return '';
  return `<g data-name="Trace">${shapes.join('')}</g>`;
}

/**
 * Loops sorted into areas: each outline with the holes inside it (outlines and holes run opposite ways round, see
 * maskLoops). A hole goes with the smallest outline round it; an island inside a hole is an area of its own.
 */
export function regions(loops: Pt[][]): Pt[][][] {
  if (!loops.length) return [];
  const areas = loops.map(area);
  // The biggest loop is always an outline: its turn tells outlines from holes.
  let big = 0;
  for (let i = 1; i < loops.length; i++) if (Math.abs(areas[i]) > Math.abs(areas[big])) big = i;
  const outer = (i: number) => Math.sign(areas[i]) === Math.sign(areas[big]);
  const outlines = loops.map((_, i) => i).filter(outer);
  const groups = new Map<number, Pt[][]>(outlines.map((i) => [i, [loops[i]]]));
  for (let i = 0; i < loops.length; i++) {
    if (outer(i)) continue;
    // A point just inside the hole: the middle of its first edge, nudged a hair across it.
    const [a, b] = [loops[i][0], loops[i][1 % loops[i].length]];
    const probe: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let best = -1;
    for (const o of outlines)
      if (Math.abs(areas[o]) > Math.abs(areas[i]) && inside(probe, loops[o]) && (best < 0 || Math.abs(areas[o]) < Math.abs(areas[best]))) best = o;
    if (best >= 0) groups.get(best)!.push(loops[i]);
  }
  return [...groups.values()];
}

/** Whether a point is inside a loop (even-odd). */
function inside(p: Pt, loop: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i];
    const [xj, yj] = loop[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Rounds path data numbers for the file (paper writes many decimals). */
export function roundTraced(markup: string, precision = 2): string {
  return markup.replace(/-?\d+\.\d+/g, (n) => fmt(parseFloat(n), precision));
}
