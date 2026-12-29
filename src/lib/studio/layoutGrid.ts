import { fmt } from './pathData';

/**
 * Construction grids on an artboard, for building icons and logos. Each grid has its own kind and settings, plus what
 * every grid has: an inset (it fills the artboard less that margin, like an icon's live area), colour, opacity, a
 * solid or dashed line, whether layers snap to it, and an eye. Kept on the artboard (editor only, never exported) as
 * `data-mvs-layout`, one grid per `;`, e.g. `grid:size=8,major=4,inset=2,color=#ff4d4d,op=0.3`.
 */
export type GridKind = 'grid' | 'keyline' | 'divide' | 'golden' | 'radial' | 'angled' | 'type';
type Common = { color: string; opacity: number; inset: number; dashed: boolean; snap: boolean; weight: number; off?: boolean };
export type LayoutGrid = Common &
  /** `centred`: lines step out from the middle (an odd-sized artboard keeps a line on its centre). */
  (
    | { kind: 'grid'; size: number; major: number; centred: boolean }
    /** Icon keylines: a circle and square (in 24ths of the area's short side), the upright and wide rectangles, diagonals; corner in px. */
    | { kind: 'keyline'; circle: number; square: number; rects: boolean; corner: number }
    | { kind: 'divide'; cols: number; rows: number; center: boolean; diagonals: boolean }
    /** The spiral turns from the left (flipX: from the right) and from the top (flipY: from the bottom). */
    | { kind: 'golden'; ratio: GoldenRatio; lines: boolean; circles: number; spiral: boolean; flipX: boolean; flipY: boolean }
    | { kind: 'radial'; rings: number; spokes: number; rotate: number; polygon: boolean }
    | { kind: 'angled'; angle: number; size: number; cross: 'none' | 'horizontal' | 'vertical' }
    /**
     * Type lines for a wordmark: the baseline (from the area's top) and heights above it, the descender below, and how
     * far round letters overshoot them (0: no overshoot lines).
     */
    | { kind: 'type'; baseline: number; xHeight: number; capHeight: number; ascender: number; descender: number; overshoot: number }
  );
export type GoldenRatio = 'golden' | 'silver' | 'root2' | 'fifth';

export const LAYOUT_ATTR = 'data-mvs-layout';
/** The layout guide style an artboard's grids come from. */
export const GRID_STYLE_ATTR = 'data-mvs-grid-style';
export const GRID_KINDS: { kind: GridKind; label: string }[] = [
  { kind: 'grid', label: 'Grid' },
  { kind: 'keyline', label: 'Keylines' },
  { kind: 'divide', label: 'Divide' },
  { kind: 'golden', label: 'Golden' },
  { kind: 'radial', label: 'Radial' },
  { kind: 'angled', label: 'Angled' },
  { kind: 'type', label: 'Type lines' },
];
export const RATIOS: { ratio: GoldenRatio; label: string; value: number }[] = [
  { ratio: 'golden', label: 'Golden (1.618)', value: (1 + Math.sqrt(5)) / 2 },
  { ratio: 'silver', label: 'Silver (2.414)', value: 1 + Math.SQRT2 },
  { ratio: 'root2', label: '√2 (1.414)', value: Math.SQRT2 },
  { ratio: 'fifth', label: 'Fifth (1.5)', value: 1.5 },
];
const ratioOf = (r: GoldenRatio) => RATIOS.find((x) => x.ratio === r)?.value ?? RATIOS[0].value;

const COLOR = '#ff4d4d';
const hex = (v: string | undefined, d: string) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
const num = (v: string | undefined, d: number, lo: number, hi: number) => {
  const x = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
};
const int = (v: string | undefined, d: number, lo: number, hi: number) => Math.round(num(v, d, lo, hi));

/**
 * Whole sizes that split `w` × `h` into equal cells with nothing left over, nearest `near` first (a grid that doesn't
 * fit leaves a thin strip at the edge, which an icon can't use).
 */
export function evenSizes(w: number, h: number, near: number, count = 3): number[] {
  if (!(w > 0 && h > 0) || Math.round(w) !== w || Math.round(h) !== h) return [];
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const g = gcd(w, h);
  const all: number[] = [];
  for (let d = 1; d <= g; d++) if (g % d === 0 && g / d <= 400) all.push(d);
  return all.sort((a, b) => Math.abs(a - near) - Math.abs(b - near) || b - a).slice(0, count);
}

/** Whether a square grid of `size` fills the area exactly. */
export function gridFits(size: number, [, , w, h]: Box): boolean {
  const fit = (len: number) => Math.abs(len / size - Math.round(len / size)) < 1e-6;
  return size > 0 && fit(w) && fit(h);
}

/** A new grid of `kind`, sized to an artboard `w` wide, with defaults that suit icons and logos. */
export function defaultLayout(kind: GridKind, w: number, from?: Partial<Common>): LayoutGrid {
  const common: Common = {
    color: from?.color ?? COLOR,
    opacity: kind === 'grid' ? 0.3 : 0.5,
    inset: from?.inset ?? 0,
    dashed: from?.dashed ?? false,
    snap: from?.snap ?? true,
    weight: from?.weight ?? 1,
    ...(from?.off ? { off: true } : {}),
  };
  const r = (k: number) => Math.round(w * k);
  switch (kind) {
    case 'grid':
      // A whole size near a 16th of the artboard that splits it evenly (40 → 2, not 3 with a 1 px strip left).
      return { ...common, kind, size: evenSizes(w, w, w / 16, 1)[0] ?? Math.max(1, Math.round(w / 16)), major: 4, centred: false };
    case 'keyline':
      // The usual icon keylines on a 24 grid: a 20 circle, an 18 square, 16 × 20 and 20 × 16 rectangles.
      return { ...common, kind, circle: 20, square: 18, rects: true, corner: Math.round(((w * 2) / 24) * 100) / 100 };
    case 'divide':
      return { ...common, kind, cols: 3, rows: 3, center: true, diagonals: false };
    case 'golden':
      return { ...common, kind, ratio: 'golden', lines: true, circles: 5, spiral: false, flipX: false, flipY: false };
    case 'radial':
      return { ...common, kind, rings: 4, spokes: 8, rotate: 0, polygon: false };
    case 'angled':
      return { ...common, kind, angle: 30, size: evenSizes(w, w, w / 12, 1)[0] ?? Math.max(1, Math.round(w / 12)), cross: 'none' };
    case 'type':
      // Roughly a sans serif's proportions, on a baseline a little below the middle.
      return { ...common, kind, baseline: r(0.62), xHeight: r(0.2), capHeight: r(0.28), ascender: r(0.31), descender: r(0.08), overshoot: 0 };
  }
}

function parseOne(raw: string): LayoutGrid | null {
  const off = raw.startsWith('~');
  const [kind, rest = ''] = (off ? raw.slice(1) : raw).split(':');
  const flag = off ? { off: true } : {};
  // The first version wrote values by position: grid:size,colour,opacity and thirds / golden:colour,opacity.
  if (!rest.includes('=')) {
    const a = rest.split(',');
    if (kind === 'grid') {
      const base = defaultLayout('grid', 0) as Extract<LayoutGrid, { kind: 'grid' }>;
      return { ...base, size: num(a[0], 8, 0.1, 10000), major: 0, color: hex(a[1], COLOR), opacity: num(a[2], 0.3, 0, 1), ...flag };
    }
    if (kind === 'thirds') return { ...defaultLayout('divide', 0), color: hex(a[0], COLOR), opacity: num(a[1], 0.5, 0, 1), ...flag };
    if (kind === 'golden') return { ...defaultLayout('golden', 0), color: hex(a[0], COLOR), opacity: num(a[1], 0.5, 0, 1), ...flag };
    return null;
  }
  const v: Record<string, string> = {};
  for (const pair of rest.split(',')) {
    const [k, val] = pair.split('=');
    if (k) v[k] = val ?? '';
  }
  const common: Common = {
    color: hex(v.color, COLOR),
    opacity: num(v.op, 0.4, 0, 1),
    inset: num(v.inset, 0, 0, 10000),
    dashed: v.dash === '1',
    snap: v.snap !== '0',
    weight: num(v.w, 1, 0.5, 8),
    ...flag,
  };
  switch (kind) {
    case 'grid':
      return { ...common, kind, size: num(v.size, 8, 0.1, 10000), major: int(v.major, 0, 0, 100), centred: v.mid === '1' };
    case 'keyline':
      return {
        ...common,
        kind,
        circle: num(v.circle, 20, 0, 24),
        square: num(v.square, 18, 0, 24),
        rects: v.rects !== '0',
        corner: num(v.corner, 0, 0, 100000),
      };
    case 'divide':
      return { ...common, kind, cols: int(v.cols, 3, 1, 64), rows: int(v.rows, 3, 1, 64), center: v.center === '1', diagonals: v.diag === '1' };
    case 'golden':
      return {
        ...common,
        kind,
        ratio: RATIOS.some((r) => r.ratio === v.ratio) ? (v.ratio as GoldenRatio) : 'golden',
        lines: v.lines !== '0',
        circles: int(v.circles, 5, 0, 12),
        spiral: v.spiral === '1',
        flipX: v.fx === '1',
        flipY: v.fy === '1',
      };
    case 'radial':
      return {
        ...common,
        kind,
        rings: int(v.rings, 4, 0, 32),
        spokes: int(v.spokes, 8, 0, 72),
        rotate: num(v.rotate, 0, -360, 360),
        polygon: v.poly === '1',
      };
    case 'angled':
      return {
        ...common,
        kind,
        angle: num(v.angle, 30, 5, 85),
        size: num(v.size, 8, 0.1, 10000),
        cross: v.cross === 'horizontal' || v.cross === 'vertical' ? v.cross : 'none',
      };
    case 'type':
      return {
        ...common,
        kind,
        baseline: num(v.base, 0, 0, 100000),
        xHeight: num(v.x, 0, 0, 100000),
        capHeight: num(v.cap, 0, 0, 100000),
        ascender: num(v.asc, 0, 0, 100000),
        descender: num(v.desc, 0, 0, 100000),
        overshoot: num(v.over, 0, 0, 100000),
      };
    default:
      return null;
  }
}

export function parseLayout(value: string | undefined): LayoutGrid[] {
  if (!value) return [];
  return value
    .split(';')
    .map(parseOne)
    .filter((g): g is LayoutGrid => !!g);
}

function fields(g: LayoutGrid): string[] {
  switch (g.kind) {
    case 'grid':
      return [`size=${fmt(g.size, 3)}`, `major=${g.major}`, `mid=${g.centred ? 1 : 0}`];
    case 'keyline':
      return [`circle=${fmt(g.circle, 3)}`, `square=${fmt(g.square, 3)}`, `rects=${g.rects ? 1 : 0}`, `corner=${fmt(g.corner, 3)}`];
    case 'divide':
      return [`cols=${g.cols}`, `rows=${g.rows}`, `center=${g.center ? 1 : 0}`, `diag=${g.diagonals ? 1 : 0}`];
    case 'golden':
      return [
        `ratio=${g.ratio}`,
        `lines=${g.lines ? 1 : 0}`,
        `circles=${g.circles}`,
        `spiral=${g.spiral ? 1 : 0}`,
        `fx=${g.flipX ? 1 : 0}`,
        `fy=${g.flipY ? 1 : 0}`,
      ];
    case 'radial':
      return [`rings=${g.rings}`, `spokes=${g.spokes}`, `rotate=${fmt(g.rotate, 2)}`, `poly=${g.polygon ? 1 : 0}`];
    case 'angled':
      return [`angle=${fmt(g.angle, 2)}`, `size=${fmt(g.size, 3)}`, `cross=${g.cross}`];
    case 'type':
      return [
        `base=${fmt(g.baseline, 3)}`,
        `x=${fmt(g.xHeight, 3)}`,
        `cap=${fmt(g.capHeight, 3)}`,
        `asc=${fmt(g.ascender, 3)}`,
        `desc=${fmt(g.descender, 3)}`,
        `over=${fmt(g.overshoot, 3)}`,
      ];
  }
}

export function layoutValue(list: LayoutGrid[]): string {
  return list
    .map((g) => {
      const common = [
        `inset=${fmt(g.inset, 3)}`,
        `color=${g.color}`,
        `op=${fmt(g.opacity, 2)}`,
        `dash=${g.dashed ? 1 : 0}`,
        `snap=${g.snap ? 1 : 0}`,
        `w=${fmt(g.weight, 2)}`,
      ];
      return `${g.off ? '~' : ''}${g.kind}:${[...fields(g), ...common].join(',')}`;
    })
    .join(';');
}

/* ------------------------------------------------------------- geometry */

export type Box = [number, number, number, number]; // x, y, w, h
type Seg = [number, number, number, number];

/** The area a grid fills: the artboard less its inset (never less than nothing). */
export function gridArea(g: LayoutGrid, [x, y, w, h]: Box): Box {
  const i = Math.max(0, Math.min(g.inset, w / 2, h / 2));
  return [x + i, y + i, w - i * 2, h - i * 2];
}

/** Straight lines across the area: where vertical ones stand (xs) and horizontal ones lie (ys), edges included. */
export function straightLines(g: LayoutGrid, area: Box): { xs: number[]; ys: number[]; major: { xs: number[]; ys: number[] } } {
  const [x, y, w, h] = area;
  const none = { xs: [], ys: [], major: { xs: [], ys: [] } };
  const at = (parts: number[], lo: number, len: number) => parts.map((t) => lo + t * len);
  switch (g.kind) {
    case 'grid': {
      if (w / g.size > 400 || h / g.size > 400) return none;
      const run = (lo: number, len: number) => {
        const all: number[] = [];
        const big: number[] = [];
        // From the start edge, or out both ways from the middle (bold lines counted from the middle then).
        const from = g.centred ? lo + len / 2 - Math.floor(len / 2 / g.size + 1e-9) * g.size : lo;
        const mid = g.centred ? Math.round((lo + len / 2 - from) / g.size) : 0;
        for (let i = 0; from + i * g.size <= lo + len + 1e-9; i++) (g.major > 1 && (i - mid) % g.major === 0 ? big : all).push(from + i * g.size);
        return { all, big };
      };
      const [rx, ry] = [run(x, w), run(y, h)];
      return { xs: rx.all, ys: ry.all, major: { xs: rx.big, ys: ry.big } };
    }
    case 'divide': {
      const parts = (n: number) => [...Array.from({ length: n + 1 }, (_, i) => i / n), ...(g.center ? [0.5] : [])];
      const uniq = (a: number[]) => [...new Set(a.map((v) => Number(v.toFixed(9))))].sort((p, q) => p - q);
      return { xs: uniq(at(parts(g.cols), x, w)), ys: uniq(at(parts(g.rows), y, h)), major: { xs: [], ys: [] } };
    }
    case 'golden': {
      if (!g.lines) return { xs: [x + w / 2], ys: [y + h / 2], major: { xs: [], ys: [] } };
      const r = ratioOf(g.ratio);
      const parts = [0, 1 / r ** 2, 1 / 2, 1 / r, 1];
      return { xs: at(parts, x, w), ys: at(parts, y, h), major: { xs: [], ys: [] } };
    }
    case 'keyline':
    case 'radial':
      // The centre lines (the spokes, rings and keyline shapes are drawn as they are).
      return { xs: [x + w / 2], ys: [y + h / 2], major: { xs: [], ys: [] } };
    case 'angled': {
      // Cross lines through the lattice's crossings: horizontal ones make a triangle grid (60°), vertical ones an
      // isometric grid (30°). The slanted lines sit at multiples of the spacing from the origin, so these do too.
      if (g.cross === 'none') return none;
      const t = (g.angle * Math.PI) / 180;
      const step = g.cross === 'horizontal' ? g.size / (2 * Math.cos(t)) : g.size / (2 * Math.sin(t));
      const [lo, len] = g.cross === 'horizontal' ? [y, h] : [x, w];
      if (!(step > 0) || len / step > 400) return none;
      const vs: number[] = [];
      for (let v = Math.ceil(lo / step) * step; v <= lo + len + 1e-9; v += step) vs.push(v);
      return g.cross === 'horizontal' ? { xs: [], ys: vs, major: { xs: [], ys: [] } } : { xs: vs, ys: [], major: { xs: [], ys: [] } };
    }
    case 'type': {
      const base = y + g.baseline;
      const o = g.overshoot;
      // Overshoot lines: round letters go a little past the baseline, x-height and cap height.
      const over = o > 0 ? [base + o, base - g.xHeight - o, base - g.capHeight - o] : [];
      const ys = [base - g.ascender, base - g.capHeight, base - g.xHeight, base + g.descender, ...over].filter((v) => v >= y - 1e-9 && v <= y + h + 1e-9);
      // The baseline is the strong line.
      return { xs: [], ys, major: { xs: [], ys: base >= y && base <= y + h ? [base] : [] } };
    }
    default:
      return none;
  }
}

/** The circles a grid draws, centred: golden circles shrink by the ratio, radial rings step evenly. */
export function gridCircles(g: LayoutGrid, [, , w, h]: Box): number[] {
  const R = Math.min(w, h) / 2;
  if (g.kind === 'golden') return Array.from({ length: g.circles }, (_, k) => R / ratioOf(g.ratio) ** k);
  if (g.kind === 'radial' && !(g.polygon && g.spokes >= 3)) return Array.from({ length: g.rings }, (_, k) => (R * (k + 1)) / g.rings);
  return [];
}

/** Lines that aren't straight across: radial spokes (centre to the outer ring) and the angled lattice, cut to the area. */
export function slantedLines(g: LayoutGrid, area: Box): Seg[] {
  const [x, y, w, h] = area;
  if (g.kind === 'radial') {
    const R = Math.min(w, h) / 2;
    const [cx, cy] = [x + w / 2, y + h / 2];
    return Array.from({ length: g.spokes }, (_, k) => {
      const a = ((g.rotate - 90) * Math.PI) / 180 + (k * 2 * Math.PI) / g.spokes;
      return [cx, cy, cx + R * Math.cos(a), cy + R * Math.sin(a)] as Seg;
    });
  }
  if (g.kind !== 'angled') return [];
  const out: Seg[] = [];
  for (const sign of [1, -1]) {
    // Lines at ±angle from horizontal, `size` apart (measured across them), through the whole area.
    const a = (sign * g.angle * Math.PI) / 180;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const [nx, ny] = [-dy, dx];
    const corners: [number, number][] = [
      [x, y],
      [x + w, y],
      [x, y + h],
      [x + w, y + h],
    ];
    const offs = corners.map(([px, py]) => px * nx + py * ny);
    const [lo, hi] = [Math.min(...offs), Math.max(...offs)];
    if ((hi - lo) / g.size > 400) continue;
    for (let c = Math.ceil(lo / g.size) * g.size; c <= hi + 1e-9; c += g.size) {
      const seg = clipLine([nx * c, ny * c], [dx, dy], area);
      if (seg) out.push(seg);
    }
  }
  return out;
}

/** Keyline shapes, centred: the circle's radius and the square and rectangles as boxes. */
export function keylineShapes(g: Extract<LayoutGrid, { kind: 'keyline' }>, [x, y, w, h]: Box): { r: number; boxes: Box[]; c: [number, number] } {
  const s = Math.min(w, h);
  const c: [number, number] = [x + w / 2, y + h / 2];
  const box = (bw: number, bh: number): Box => [c[0] - bw / 2, c[1] - bh / 2, bw, bh];
  const boxes: Box[] = [];
  if (g.square > 0) boxes.push(box((s * g.square) / 24, (s * g.square) / 24));
  if (g.rects) boxes.push(box((s * 16) / 24, (s * 20) / 24), box((s * 20) / 24, (s * 16) / 24));
  return { r: (s * g.circle) / 48, boxes, c };
}

/** The golden rectangle (the biggest of the ratio that fits, centred) cut into squares, each with its quarter turn of the spiral. */
export function goldenSpiral(r: number, [x, y, w, h]: Box, flip: { x?: boolean; y?: boolean } = {}): { cuts: Seg[]; outline: Box; spiral: string } {
  // Mirrored in the area's middle: the rectangle stays put (it's centred), the squares and spiral turn the other way.
  const mx = (v: number) => (flip.x ? 2 * x + w - v : v);
  const my = (v: number) => (flip.y ? 2 * y + h - v : v);
  const sweep = flip.x !== flip.y ? 0 : 1;
  // Landscape when the area is wider than tall, portrait otherwise.
  const land = w >= h;
  const [W, H] = land ? (w / h >= r ? [h * r, h] : [w, w / r]) : h / w >= r ? [w, w * r] : [h / r, h];
  let [rx, ry, rw, rh] = [x + (w - W) / 2, y + (h - H) / 2, W, H];
  const outline: Box = [rx, ry, rw, rh];
  const cuts: Seg[] = [];
  const f = (v: number) => fmt(v, 3);
  let d = '';
  // Left, top, right, bottom: each square comes off the rectangle that's left, turning clockwise.
  for (let k = 0, dir = land ? 0 : 1; k < 10 && rw > 1e-6 && rh > 1e-6; k++, dir = (dir + 1) % 4) {
    let p0: [number, number];
    let p1: [number, number];
    let s: number;
    if (dir === 0) {
      s = rh;
      [p0, p1] = [
        [rx, ry + s],
        [rx + s, ry],
      ];
      cuts.push([mx(rx + s), my(ry), mx(rx + s), my(ry + rh)]);
      [rx, rw] = [rx + s, rw - s];
    } else if (dir === 1) {
      s = rw;
      [p0, p1] = [
        [rx, ry],
        [rx + s, ry + s],
      ];
      cuts.push([mx(rx), my(ry + s), mx(rx + rw), my(ry + s)]);
      [ry, rh] = [ry + s, rh - s];
    } else if (dir === 2) {
      s = rh;
      [p0, p1] = [
        [rx + rw, ry],
        [rx + rw - s, ry + s],
      ];
      cuts.push([mx(rx + rw - s), my(ry), mx(rx + rw - s), my(ry + rh)]);
      rw -= s;
    } else {
      s = rw;
      [p0, p1] = [
        [rx + rw, ry + rh],
        [rx, ry + rh - s],
      ];
      cuts.push([mx(rx), my(ry + rh - s), mx(rx + rw), my(ry + rh - s)]);
      rh -= s;
    }
    d += `${k ? '' : `M${f(mx(p0[0]))} ${f(my(p0[1]))}`}A${f(s)} ${f(s)} 0 0 ${sweep} ${f(mx(p1[0]))} ${f(my(p1[1]))}`;
  }
  return { cuts, outline, spiral: d };
}

/** Drawing that isn't plain lines across: the golden spiral and its squares, polygon rings, divide's diagonals. */
export function extraPath(g: LayoutGrid, area: Box): string {
  const [x, y, w, h] = area;
  const f = (v: number) => fmt(v, 3);
  const seg = ([x1, y1, x2, y2]: Seg) => `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`;
  if (g.kind === 'golden' && g.spiral) {
    const sp = goldenSpiral(ratioOf(g.ratio), area, { x: g.flipX, y: g.flipY });
    const [ox, oy, ow, oh] = sp.outline;
    return `M${f(ox)} ${f(oy)}h${f(ow)}v${f(oh)}h${f(-ow)}Z` + sp.cuts.map(seg).join('') + sp.spiral;
  }
  if (g.kind === 'radial' && g.polygon && g.spokes >= 3) {
    // Rings as polygons with a corner on each spoke (a hexagon grid with 6 spokes).
    const R = Math.min(w, h) / 2;
    const [cx, cy] = [x + w / 2, y + h / 2];
    return Array.from({ length: g.rings }, (_, k) => {
      const rr = (R * (k + 1)) / g.rings;
      const pts = Array.from({ length: g.spokes }, (_, i) => {
        const a = ((g.rotate - 90) * Math.PI) / 180 + (i * 2 * Math.PI) / g.spokes;
        return `${f(cx + rr * Math.cos(a))} ${f(cy + rr * Math.sin(a))}`;
      });
      return `M${pts.join('L')}Z`;
    }).join('');
  }
  if (g.kind === 'keyline') {
    const k = keylineShapes(g, area);
    // Boxes with rounded corners (2 on a 24 icon by default).
    const rc = g.corner;
    const rect = ([bx, by, bw, bh]: Box) => {
      const q = Math.min(rc, bw / 2, bh / 2);
      if (q <= 0) return `M${f(bx)} ${f(by)}h${f(bw)}v${f(bh)}h${f(-bw)}Z`;
      const a = (dx: number, dy: number) => `a${f(q)} ${f(q)} 0 0 1 ${f(dx)} ${f(dy)}`;
      return `M${f(bx + q)} ${f(by)}h${f(bw - 2 * q)}${a(q, q)}v${f(bh - 2 * q)}${a(-q, q)}h${f(-(bw - 2 * q))}${a(-q, -q)}v${f(-(bh - 2 * q))}${a(q, -q)}Z`;
    };
    const [cx, cy] = k.c;
    const circle = k.r > 0 ? `M${f(cx - k.r)} ${f(cy)}a${f(k.r)} ${f(k.r)} 0 1 0 ${f(k.r * 2)} 0a${f(k.r)} ${f(k.r)} 0 1 0 ${f(-k.r * 2)} 0` : '';
    return seg([x, y, x + w, y + h]) + seg([x + w, y, x, y + h]) + circle + k.boxes.map(rect).join('');
  }
  if (g.kind === 'divide' && g.diagonals) return seg([x, y, x + w, y + h]) + seg([x + w, y, x, y + h]);
  return '';
}

/** Ready-made grids for icons and logos, sized to an artboard `w` wide and `h` high. */
export function layoutPresets(w: number, h: number): { label: string; grids: LayoutGrid[] }[] {
  const g = (kind: GridKind, extra: Partial<LayoutGrid> = {}) => ({ ...defaultLayout(kind, w), ...extra }) as LayoutGrid;
  const unit = w / 24;
  return [
    {
      label: 'Icon (24 grid, 2 px padding)',
      grids: [g('grid', { size: unit, major: 0, opacity: 0.25 }), g('divide', { cols: 1, rows: 1, center: true, inset: unit * 2 })],
    },
    { label: 'Icon keylines', grids: [g('grid', { size: unit, major: 0, opacity: 0.2 }), g('keyline')] },
    { label: 'Golden logo', grids: [g('golden', { spiral: true, circles: 5, lines: true })] },
    { label: 'Isometric', grids: [g('angled', { angle: 30, cross: 'vertical' })] },
    { label: 'Triangle grid', grids: [g('angled', { angle: 60, cross: 'horizontal' })] },
    { label: 'Hexagon', grids: [g('radial', { spokes: 6, rings: 4, polygon: true, rotate: 30 })] },
    { label: 'Circle construction', grids: [g('radial', { rings: 6, spokes: 12 })] },
    { label: 'Diagonals and centre', grids: [g('divide', { cols: 2, rows: 2, center: false, diagonals: true })] },
    { label: 'Wordmark lines', grids: [g('type', { baseline: Math.round(h * 0.62), overshoot: Math.max(1, Math.round(h * 0.01)) })] },
  ];
}

/** The part of the endless line through `p` going `d` that lies in the box (Liang–Barsky), or null. */
function clipLine(p: [number, number], d: [number, number], [x, y, w, h]: Box): Seg | null {
  let t0 = -Infinity;
  let t1 = Infinity;
  const edge = (q: number, r: number) => {
    if (Math.abs(q) < 1e-12) return r >= 0;
    const t = r / q;
    if (q < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    return true;
  };
  if (!edge(-d[0], p[0] - x) || !edge(d[0], x + w - p[0]) || !edge(-d[1], p[1] - y) || !edge(d[1], y + h - p[1])) return null;
  if (!(t1 - t0 > 1e-9)) return null;
  return [p[0] + d[0] * t0, p[1] + d[1] * t0, p[0] + d[0] * t1, p[1] + d[1] * t1];
}

/** The lines layers snap to: each snapping grid's straight lines (a fine square grid only when it isn't too dense). */
export function layoutSnapLines(list: LayoutGrid[], box: Box): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const g of list) {
    if (g.off || !g.snap) continue;
    const area = gridArea(g, box);
    if (g.kind === 'grid' && (area[2] / g.size > 200 || area[3] / g.size > 200)) continue;
    const l = straightLines(g, area);
    xs.push(...l.xs, ...l.major.xs, area[0], area[0] + area[2]);
    ys.push(...l.ys, ...l.major.ys, area[1], area[1] + area[3]);
    // The golden spiral's square edges pull too.
    if (g.kind === 'golden' && g.spiral)
      for (const [x1, y1, x2, y2] of goldenSpiral(ratioOf(g.ratio), area, { x: g.flipX, y: g.flipY }).cuts) {
        if (Math.abs(x1 - x2) < 1e-9) xs.push(x1);
        if (Math.abs(y1 - y2) < 1e-9) ys.push(y1);
      }
    // Keyline shapes' edges pull too: the circle's sides and each box's.
    if (g.kind === 'keyline') {
      const k = keylineShapes(g, area);
      if (k.r > 0) {
        xs.push(k.c[0] - k.r, k.c[0] + k.r);
        ys.push(k.c[1] - k.r, k.c[1] + k.r);
      }
      for (const [bx, by, bw, bh] of k.boxes) {
        xs.push(bx, bx + bw);
        ys.push(by, by + bh);
      }
    }
  }
  return { xs, ys };
}

/** `source` with its artboard's layout grids set to `value` (null: none), on the root `<svg>` tag only. */
export function withLayout(source: string, value: string | null): string {
  const m = /<svg\b[^>]*>/.exec(source);
  if (!m) return source;
  const tag = m[0].replace(/\s+data-mvs-layout="[^"]*"/, '');
  const next = value === null ? tag : tag.replace(/^<svg\b/, `<svg ${LAYOUT_ATTR}="${value.replace(/[&"<]/g, '')}"`);
  return source.slice(0, m.index) + next + source.slice(m.index + m[0].length);
}

/** Grids scaled by `k` (for an artboard `k` times the size): every length in px grows; counts, angles and parts stay. */
export function scaleLayout(list: LayoutGrid[], k: number): LayoutGrid[] {
  const r = (v: number) => Math.round(v * k * 1000) / 1000;
  return list.map((g) => {
    const base = { ...g, inset: r(g.inset) };
    switch (base.kind) {
      case 'grid':
      case 'angled':
        return { ...base, size: Math.max(0.1, r(base.size)) };
      case 'keyline':
        return { ...base, corner: r(base.corner) };
      case 'type':
        return {
          ...base,
          baseline: r(base.baseline),
          xHeight: r(base.xHeight),
          capHeight: r(base.capHeight),
          ascender: r(base.ascender),
          descender: r(base.descender),
          overshoot: r(base.overshoot),
        };
      default:
        return base;
    }
  });
}
