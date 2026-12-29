import { fmt } from './pathData';

/**
 * Construction grids on an artboard, for building icons and logos. Each grid has its own kind and settings, plus what
 * every grid has: an inset (it fills the artboard less that margin, like an icon's live area), colour, opacity, a
 * solid or dashed line, whether layers snap to it, and an eye. Kept on the artboard (editor only, never exported) as
 * `data-mvs-layout`, one grid per `;`, e.g. `grid:size=8,major=4,inset=2,color=#ff4d4d,op=0.3`.
 */
export type GridKind = 'grid' | 'keyline' | 'divide' | 'golden' | 'radial' | 'angled' | 'type' | 'icon';
/** What an icon guide draws: a phone app icon's lines, a corner badge, a pointing triangle, or lanes for the strokes. */
export type IconGuide = 'app' | 'badge' | 'triangle' | 'lanes';
export type BadgeSpot = 'tl' | 'tr' | 'bl' | 'br';
export type TriangleTurn = 'right' | 'left' | 'up' | 'down';
type Common = {
  color: string;
  opacity: number;
  inset: number;
  dashed: boolean;
  snap: boolean;
  weight: number;
  off?: boolean; /** The ready-made grid it came from (a PresetId): the panel shows that name. */
  set?: PresetId; /** Belongs with the grid before it: together they are one ready-made grid. */
  join?: boolean;
};
export type LayoutGrid = Common &
  /** `centred`: lines step out from the middle (an odd-sized artboard keeps a line on its centre). */
  (
    | { kind: 'grid'; size: number; major: number; centred: boolean }
    /** Icon keylines: a circle and square (in 24ths of the area's short side), the upright and wide rectangles, diagonals; corner in px. */
    | { kind: 'keyline'; circle: number; square: number; rects: boolean; /** The upright and wide boxes' sides. */ short: number; long: number; corner: number }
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
    /** Icon guides. The badge's size and the gap round it are in 24ths of the area's short side; the stroke is in px. */
    | { kind: 'icon'; guide: IconGuide; spot: BadgeSpot; badge: number; gap: number; turn: TriangleTurn; stroke: number }
  );
export type GoldenRatio = 'golden' | 'silver' | 'root2' | 'fifth';

export const LAYOUT_ATTR = 'data-mvs-layout';
/** The layout guide style an artboard's grids come from. */
export const GRID_STYLE_ATTR = 'data-mvs-grid-style';
export const GRID_KINDS: { kind: GridKind; label: string }[] = [
  { kind: 'grid', label: 'Grid' },
  { kind: 'keyline', label: 'Keylines' },
  { kind: 'divide', label: 'Columns' },
  { kind: 'golden', label: 'Golden' },
  { kind: 'radial', label: 'Rings' },
  { kind: 'angled', label: 'Slanted' },
  { kind: 'type', label: 'Text lines' },
  { kind: 'icon', label: 'Icon guide' },
];
export const ICON_GUIDES: { guide: IconGuide; label: string }[] = [
  { guide: 'app', label: 'App' },
  { guide: 'badge', label: 'Badge corner' },
  { guide: 'triangle', label: 'Triangle' },
  { guide: 'lanes', label: 'Line lanes' },
];
export const BADGE_SPOTS: { spot: BadgeSpot; label: string }[] = [
  { spot: 'tl', label: 'Top left' },
  { spot: 'tr', label: 'Top right' },
  { spot: 'bl', label: 'Bottom left' },
  { spot: 'br', label: 'Bottom right' },
];
export const TRIANGLE_TURNS: { turn: TriangleTurn; label: string }[] = [
  { turn: 'right', label: 'Right' },
  { turn: 'left', label: 'Left' },
  { turn: 'up', label: 'Up' },
  { turn: 'down', label: 'Down' },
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

/**
 * The usual icon keylines for an area `side` wide: on a 24 icon a 20 circle, an 18 square, 16 × 20 and 20 × 16 boxes
 * and a 2 corner. On another small size each goes to the nearest whole pixels, still centred (16: 14, 12, 10 × 14).
 * In 24ths of the side, the corner in the artboard's units.
 */
export function keylineSizes(side: number, px = 1): { circle: number; square: number; short: number; long: number; corner: number } {
  const w = side / px;
  const small = Number.isInteger(w) && w >= 8 && w <= 64;
  const fit = (v: number) => (small ? Math.round(((w - 2 * Math.round((w - (v / 24) * w) / 2)) / w) * 24000) / 1000 : v);
  const corner = small ? Math.max(1, Math.round(w / 12)) * px : Math.round((side / 12) * 100) / 100;
  return { circle: fit(20), square: fit(18), short: fit(16), long: fit(20), corner };
}

/** A new grid of `kind`, sized to an artboard `w` wide, with defaults that suit icons and logos. */
export function defaultLayout(kind: GridKind, w: number, from?: Partial<Common>, px = 1): LayoutGrid {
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
      return { ...common, kind, rects: true, ...keylineSizes(w, px) };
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
    case 'icon':
      // An 8 badge with a 2 gap, and 2 px strokes, on a 24 icon.
      return { ...common, kind, guide: 'app', spot: 'br', badge: 8, gap: 2, turn: 'right', stroke: keylineSizes(w, px).corner };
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
    ...(PRESET_IDS.includes(v.set as PresetId) ? { set: v.set as PresetId } : {}),
    ...(v.join === '1' ? { join: true } : {}),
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
        short: num(v.short, 16, 0, 24),
        long: num(v.long, 20, 0, 24),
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
    case 'icon':
      return {
        ...common,
        kind,
        guide: ICON_GUIDES.find((x) => x.guide === v.guide)?.guide ?? 'app',
        spot: BADGE_SPOTS.find((x) => x.spot === v.spot)?.spot ?? 'br',
        badge: num(v.badge, 8, 1, 20),
        gap: num(v.gap, 2, 0, 12),
        turn: TRIANGLE_TURNS.find((x) => x.turn === v.turn)?.turn ?? 'right',
        stroke: num(v.stroke, 2, 0.1, 10000),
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
      return [
        `circle=${fmt(g.circle, 3)}`,
        `square=${fmt(g.square, 3)}`,
        `rects=${g.rects ? 1 : 0}`,
        `short=${fmt(g.short, 3)}`,
        `long=${fmt(g.long, 3)}`,
        `corner=${fmt(g.corner, 3)}`,
      ];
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
    case 'icon':
      return [`guide=${g.guide}`, `spot=${g.spot}`, `badge=${fmt(g.badge, 3)}`, `gap=${fmt(g.gap, 3)}`, `turn=${g.turn}`, `stroke=${fmt(g.stroke, 3)}`];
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
        ...(g.set ? [`set=${g.set}`] : []),
        ...(g.join ? ['join=1'] : []),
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
    case 'icon':
      // The centre lines, but not under a badge, which has its own.
      return g.guide === 'badge' ? none : { xs: [x + w / 2], ys: [y + h / 2], major: { xs: [], ys: [] } };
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
  if (g.rects) boxes.push(box((s * g.short) / 24, (s * g.long) / 24), box((s * g.long) / 24, (s * g.short) / 24));
  return { r: (s * g.circle) / 48, boxes, c };
}

/**
 * An icon guide's shapes, on the biggest centred square: circles, boxes with their corner radius, and lines; `xs` and
 * `ys` are where layers snap.
 */
export function iconGuide(
  g: Extract<LayoutGrid, { kind: 'icon' }>,
  [x, y, w, h]: Box,
): { circles: { c: [number, number]; r: number }[]; boxes: { box: Box; r: number }[]; lines: Seg[]; xs: number[]; ys: number[] } {
  const s = Math.min(w, h);
  const u = s / 24;
  const c: [number, number] = [x + w / 2, y + h / 2];
  const [x0, y0] = [c[0] - s / 2, c[1] - s / 2];
  // On a small artboard that isn't 24, 48 …, the edge space, badge and gap go to whole pixels.
  const whole = (v: number) => (Number.isInteger(s) && s >= 8 && s <= 64 && s % 24 && v > 0 ? Math.max(1, Math.round(v)) : v);
  const pad = whole(2 * u);
  /** A centred box, `side` wide. */
  const mid = (side: number): Box => [c[0] - side / 2, c[1] - side / 2, side, side];
  if (g.guide === 'app') {
    // The iOS corner (as in the app icon preview), a tenth kept clear all round, and circles in golden steps.
    const phi = (1 + Math.sqrt(5)) / 2;
    const m = s / 10;
    const [xs, ys] = [
      [x0 + m, x0 + s - m],
      [y0 + m, y0 + s - m],
    ];
    return {
      circles: [0, 1, 2].map((k) => ({ c, r: (s * 0.4) / phi ** k })),
      boxes: [{ box: mid(s), r: s * 0.2237 }],
      lines: [[x0, y0, x0 + s, y0 + s], [x0 + s, y0, x0, y0 + s], ...xs.map((v) => [v, y0, v, y0 + s] as Seg), ...ys.map((v) => [x0, v, x0 + s, v] as Seg)],
      xs,
      ys,
    };
  }
  if (g.guide === 'badge') {
    // In the live area's corner (2 of 24 in), with the clear ring the icon behind is cut to.
    const r = whole(g.badge * u) / 2;
    const out = r + whole(g.gap * u);
    const cx = g.spot.endsWith('l') ? x0 + pad + r : x0 + s - pad - r;
    const cy = g.spot.startsWith('t') ? y0 + pad + r : y0 + s - pad - r;
    const at: [number, number] = [cx, cy];
    return {
      circles: [{ c: at, r }, ...(g.gap > 0 ? [{ c: at, r: out }] : [])],
      boxes: [{ box: mid(s - 2 * pad), r: pad }],
      lines: [
        [cx - out, cy, cx + out, cy],
        [cx, cy - out, cx, cy + out],
      ],
      xs: [cx - r, cx, cx + r],
      ys: [cy - r, cy, cy + r],
    };
  }
  if (g.guide === 'triangle') {
    // Even-sided with its corners on the keyline circle: its weight, not its box, sits in the middle.
    const from = { right: 0, down: 90, left: 180, up: 270 }[g.turn];
    const r = s / 2 - pad;
    const p = [0, 120, 240].map((a): [number, number] => {
      const t = ((from + a) * Math.PI) / 180;
      return [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)];
    });
    return {
      circles: [{ c, r }],
      boxes: [],
      lines: p.map((q, i) => [...q, ...p[(i + 1) % 3]] as Seg),
      xs: p.map((q) => q[0]),
      ys: p.map((q) => q[1]),
    };
  }
  // Lanes as wide as the stroke: one round the live area (its outside 2 of 24 in) and one across each middle. Lines
  // snap to a lane's centre, where a stroke's path goes.
  const t = Math.min(g.stroke, 8 * u);
  const path = s - 2 * pad - t;
  const half = path / 2;
  return {
    circles: [],
    boxes: [
      { box: mid(path + t), r: pad + t / 2 },
      { box: mid(path - t), r: Math.max(0, pad - t / 2) },
    ],
    lines: [-t / 2, t / 2].flatMap((d): Seg[] => [
      [c[0] + d, c[1] - half - t / 2, c[0] + d, c[1] + half + t / 2],
      [c[0] - half - t / 2, c[1] + d, c[0] + half + t / 2, c[1] + d],
    ]),
    xs: [c[0] - half, c[0] + half],
    ys: [c[1] - half, c[1] + half],
  };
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

/**
 * A circle as a path: two half turns between its left and right ends. The arc's radius is written a touch small, which
 * SVG grows to fit exactly. Rounded a hair too big, as 6.6667 was to 6.667, it bulges into an oval.
 */
function circlePath([cx, cy]: [number, number], r: number): string {
  if (!(r > 0)) return '';
  const f = (v: number) => fmt(v, 3);
  const a = f(r * 0.99);
  return `M${f(cx - r)} ${f(cy)}a${a} ${a} 0 1 0 ${f(r * 2)} 0a${a} ${a} 0 1 0 ${f(-r * 2)} 0`;
}

/** A box as a path, with rounded corners. */
function boxPath([bx, by, bw, bh]: Box, corner: number): string {
  const f = (v: number) => fmt(v, 3);
  const q = Math.min(corner, bw / 2, bh / 2);
  if (q <= 0) return `M${f(bx)} ${f(by)}h${f(bw)}v${f(bh)}h${f(-bw)}Z`;
  const a = (dx: number, dy: number) => `a${f(q)} ${f(q)} 0 0 1 ${f(dx)} ${f(dy)}`;
  return `M${f(bx + q)} ${f(by)}h${f(bw - 2 * q)}${a(q, q)}v${f(bh - 2 * q)}${a(-q, q)}h${f(-(bw - 2 * q))}${a(-q, -q)}v${f(-(bh - 2 * q))}${a(q, -q)}Z`;
}

/** Drawing that isn't plain lines across: the golden spiral and its squares, polygon rings, keylines, icon guides, diagonals. */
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
    return seg([x, y, x + w, y + h]) + seg([x + w, y, x, y + h]) + circlePath(k.c, k.r) + k.boxes.map((b) => boxPath(b, g.corner)).join('');
  }
  if (g.kind === 'icon') {
    const k = iconGuide(g, area);
    return k.lines.map(seg).join('') + k.circles.map((c) => circlePath(c.c, c.r)).join('') + k.boxes.map((b) => boxPath(b.box, b.r)).join('');
  }
  if (g.kind === 'divide' && g.diagonals) return seg([x, y, x + w, y + h]) + seg([x + w, y, x, y + h]);
  return '';
}

/** Which tab a ready-made grid is in: made for icons, for logos, or shapes that suit both. */
export type PresetGroup = 'icon' | 'logo' | 'shape';
export const PRESET_IDS = [
  'normal',
  'small',
  'keylines',
  'app',
  'badge',
  'triangle',
  'lanes',
  'thin',
  'golden',
  'circles',
  'wordmark',
  'isometric',
  'triangles',
  'hexagon',
  'diagonals',
] as const;
export type PresetId = (typeof PRESET_IDS)[number];
export type GridPreset = { id: PresetId; label: string; /** What it's for, in one short line. */ about: string; group: PresetGroup; grids: LayoutGrid[] };

/** Ready-made grids for icons and logos, sized to an artboard `w` wide and `h` high, one exported pixel being `px` of it. */
export function layoutPresets(w: number, h: number, px = 1): GridPreset[] {
  const g = (kind: GridKind, extra: Partial<LayoutGrid> = {}) => ({ ...defaultLayout(kind, w, undefined, px), ...extra }) as LayoutGrid;
  // Squares and an empty edge, on whole pixels when the artboard is a whole number of them.
  const [W, H] = [w / px, h / px];
  const squares = (near: number) => (W % 24 === 0 && near === W / 24 ? near : (evenSizes(W, H, near, 1)[0] ?? near)) * px;
  const edge = (v: number) => (Number.isInteger(W) ? Math.max(1, Math.round(v)) : v) * px;
  const boxed = (size: number, inset: number) => [g('grid', { size, major: 0, opacity: 0.25 }), g('divide', { cols: 1, rows: 1, center: true, inset })];
  const list: GridPreset[] = [
    {
      id: 'normal',
      label: 'Normal',
      about: 'For normal icons. Draw inside the box.',
      group: 'icon',
      grids: boxed(squares(W / 24), edge(W / 12)),
    },
    {
      id: 'small',
      label: 'Small',
      about: 'For tiny icons. Draw inside the box.',
      group: 'icon',
      grids: W <= 32 ? boxed(px, px) : boxed(squares(W / 16), edge(W / 16)),
    },
    {
      id: 'keylines',
      label: 'Keylines',
      about: 'Makes all your icons look the same size.',
      group: 'icon',
      grids: [g('keyline', keylineSizes(Math.min(w, h), px))],
    },
    { id: 'app', label: 'App', about: 'For phone app icons.', group: 'icon', grids: [g('icon', { guide: 'app' })] },
    {
      id: 'badge',
      label: 'Badge',
      about: 'Keeps a small plus or tick in the same corner.',
      group: 'icon',
      grids: [g('icon', { guide: 'badge' })],
    },
    { id: 'triangle', label: 'Triangle', about: 'Makes play buttons and arrows look centred.', group: 'icon', grids: [g('icon', { guide: 'triangle' })] },
    { id: 'lanes', label: 'Line guide', about: 'Keeps lines in the same place on every icon.', group: 'icon', grids: [g('icon', { guide: 'lanes' })] },
    { id: 'thin', label: 'Thin lines', about: 'Keeps 1 px lines sharp.', group: 'icon', grids: [g('grid', { size: px, major: 0, inset: px / 2 })] },
    {
      id: 'golden',
      label: 'Golden',
      about: 'Balanced sizes, using the golden ratio.',
      group: 'logo',
      grids: [g('golden', { spiral: true, circles: 5, lines: true })],
    },
    { id: 'circles', label: 'Circles', about: 'For round logos.', group: 'logo', grids: [g('radial', { rings: 6, spokes: 12 })] },
    {
      id: 'wordmark',
      label: 'Wordmark',
      about: 'Lines for letters to sit on.',
      group: 'logo',
      grids: [g('type', { baseline: Math.round(h * 0.62), overshoot: Math.max(1, Math.round(h * 0.01)) })],
    },
    { id: 'isometric', label: 'Isometric', about: 'For boxes that look 3D.', group: 'shape', grids: [g('angled', { angle: 30, cross: 'vertical' })] },
    { id: 'triangles', label: 'Triangles', about: 'For triangle patterns.', group: 'shape', grids: [g('angled', { angle: 60, cross: 'horizontal' })] },
    {
      id: 'hexagon',
      label: 'Hexagon',
      about: 'For six-sided shapes.',
      group: 'shape',
      grids: [g('radial', { spokes: 6, rings: 4, polygon: true, rotate: 30 })],
    },
    {
      id: 'diagonals',
      label: 'Diagonals',
      about: 'For finding the centre.',
      group: 'shape',
      grids: [g('divide', { cols: 2, rows: 2, center: false, diagonals: true })],
    },
  ];
  return (
    list
      // Lines between the pixels: too many to use on a big artboard.
      .filter((p) => p.id !== 'thin' || Math.max(W, H) <= 200)
      .map((p) => ({ ...p, grids: p.grids.map((x, i) => ({ ...x, ...(i ? { join: true } : { set: p.id }) })) }))
  );
}

/** The icon grid that suits an artboard's size best (none on one that isn't about square). */
export function bestPreset(w: number, h: number, px = 1): PresetId | null {
  if (!(w > 0 && h > 0) || Math.max(w, h) / Math.min(w, h) > 1.25) return null;
  const side = Math.min(w, h) / px;
  return side <= 20 ? 'small' : side <= 96 ? 'normal' : 'app';
}

/** An artboard's grids as the panel lists them: a ready-made one is one item, whatever number of grids draws it. */
export type GridItem = { from: number; set?: PresetId; grids: LayoutGrid[] };
export function gridItems(list: LayoutGrid[]): GridItem[] {
  const out: GridItem[] = [];
  list.forEach((g, i) => {
    const last = out[out.length - 1];
    if (g.join && last?.set) last.grids.push(g);
    else out.push({ from: i, set: g.join ? undefined : g.set, grids: [g] });
  });
  return out;
}

/** A grid's numbers, without its look, to tell whether it was changed. */
const plainGrid = (g: LayoutGrid) => layoutValue([{ ...g, color: COLOR, opacity: 1, dashed: false, snap: true, weight: 1, off: undefined }]);

/**
 * Whether a square grid's lines fall between the pixels (one `px` apart, half a pixel in). Drawing then snaps there and
 * not to whole pixels, which would keep a line half a pixel away from every line of the grid.
 */
export function isHalfPixel(g: LayoutGrid, px = 1): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
  return g.kind === 'grid' && !g.centred && near(g.size, px) && near((g.inset / px) % 1, 0.5);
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
    if (g.kind === 'icon') {
      const k = iconGuide(g, area);
      xs.push(...k.xs);
      ys.push(...k.ys);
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

/**
 * Grids scaled by `k` (for an artboard `k` times the size): every length in px grows; counts, angles and parts stay.
 * With the new width `to`, a ready-made grid nobody changed is made for that size instead, so it stays on whole pixels.
 */
export function scaleLayout(list: LayoutGrid[], k: number, to?: number): LayoutGrid[] {
  if (to !== undefined && k > 0) {
    const [was, now] = [layoutPresets(to / k, to / k), layoutPresets(to, to)];
    return gridItems(list).flatMap((it) => {
      const [a, b] = [was, now].map((p) => p.find((x) => x.id === it.set)?.grids);
      const same = a && b && a.length === it.grids.length && a.every((g, i) => plainGrid(g) === plainGrid(it.grids[i]));
      if (!same) return scaleLayout(it.grids, k);
      const look = ({ color, opacity, dashed, snap, weight, off }: LayoutGrid) => ({ color, opacity, dashed, snap, weight, ...(off ? { off } : {}) });
      return b.map((g, i) => ({ ...g, ...look(it.grids[i]) }) as LayoutGrid);
    });
  }
  const r = (v: number) => Math.round(v * k * 1000) / 1000;
  return list.map((g) => {
    // Between the pixels at any size, so it isn't scaled.
    if (isHalfPixel(g)) return g;
    const base = { ...g, inset: r(g.inset) };
    switch (base.kind) {
      case 'grid':
      case 'angled':
        return { ...base, size: Math.max(0.1, r(base.size)) };
      case 'keyline':
        return { ...base, corner: r(base.corner) };
      case 'icon':
        return { ...base, stroke: Math.max(0.1, r(base.stroke)) };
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
