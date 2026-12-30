import { setLineEnds, type LineEnd } from './ends';
import { canSide, SIDE_ATTR, type StrokeSide } from './strokeSide';
import { loadPaper, tidyD } from './boolean';
import type { EditResult } from './edit';
import { pathMarkup, setAttrsOn } from './edit';
import { fmt, type Point } from './pathData';
import { shapeToPathData } from './shapes';
import {
  applyEdits,
  attr,
  escapeAttr,
  inherited,
  parseSvg,
  pruneDefs,
  removeAttrEdit,
  setAttrEdit,
  SHAPE_TAGS,
  type SvgDoc,
  type SvgNode,
  type TextEdit,
} from './svgDoc';
import { normalizePath } from './vector';

/**
 * Colour and stroke tools for logos, like Illustrator's: inside / outside strokes, arrowheads, a four-colour mesh
 * (freeform gradient), pattern fills, brushes along a path (scatter, pattern, art), Recolour with harmonies, and
 * blend modes. Everything ends as plain shapes and gradients, so it exports anywhere.
 */

const picked = (doc: SvgDoc, ids: number[]) =>
  [...new Set(ids)]
    .sort((a, b) => a - b)
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => !!n && SHAPE_TAGS.has(n.tag));

const indentAt = (source: string, n: SvgNode) => '\n' + (source.slice(source.lastIndexOf('\n', n.start - 1) + 1, n.start).match(/^\s*/)?.[0] ?? '  ');

/** New shapes' ids: the ones starting inside the inserted text. */
function idsIn(source: string, ranges: { at: number; len: number }[]): number[] {
  const doc = parseSvg(source);
  return doc.shapes.filter((s) => ranges.some((r) => s.start >= r.at && s.start < r.at + r.len)).map((s) => s.id);
}

/**
 * Applies inserts (each `text` at `at`, or replacing up to `end`) and other edits, giving back the source and the ids
 * of the shapes the inserts add.
 */
function insertAll(source: string, inserts: { at: number; end?: number; text: string }[], more: TextEdit[] = []): EditResult {
  const mine = inserts.map((i) => ({ start: i.at, end: i.end ?? i.at, text: i.text, mine: true }));
  const edits = [...mine, ...more.map((e) => ({ ...e, mine: false }))].sort((a, b) => a.start - b.start || Number(b.mine) - Number(a.mine));
  const next = applyEdits(
    source,
    edits.map(({ start, end, text }) => ({ start, end, text })),
  );
  const ranges: { at: number; len: number }[] = [];
  let offset = 0;
  for (const e of edits) {
    if (e.mine) ranges.push({ at: e.start + offset, len: e.text.length });
    offset += e.text.length - (e.end - e.start);
  }
  return { source: next, select: idsIn(next, ranges) };
}

/* ------------------------------------------------------------ stroke align */

/**
 * Puts strokes inside, centred on or outside their shapes, like Figma's stroke position (see strokeSide). Open lines
 * keep theirs centred: they have no inside.
 */
export function setStrokeSide(source: string, ids: number[], side: StrokeSide | 'center'): EditResult {
  const doc = parseSvg(source);
  const can = picked(doc, ids).filter((n) => canSide(n));
  return {
    source: setAttrsOn(
      source,
      can.map((n) => n.id),
      { [SIDE_ATTR]: side === 'center' ? null : side },
    ),
    select: ids,
  };
}

/* --------------------------------------------------------------- arrowheads */

export type ArrowStyle = 'triangle' | 'circle' | 'bar';

/** Where an open line starts and ends, and which way it heads out at each end. */
function lineEnds(d: string): { start: Point; startDir: Point; end: Point; endDir: Point } | null {
  const segs = normalizePath(d);
  if (segs.length < 2 || segs.some((s) => s.cmd === 'Z')) return null;
  const pts: Point[] = [];
  for (const s of segs) {
    if (s.cmd === 'C') pts.push(s.c1!, s.c2!, s.end!);
    else if (s.end) pts.push(s.end);
  }
  const norm = (a: Point, b: Point): Point => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  };
  const first = pts[0];
  const second = pts.find((p) => Math.hypot(p[0] - first[0], p[1] - first[1]) > 1e-6) ?? pts[1];
  const last = pts[pts.length - 1];
  const before = [...pts].reverse().find((p) => Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-6) ?? pts[pts.length - 2];
  return { start: first, startDir: norm(second, first), end: last, endDir: norm(before, last) };
}

/** Arrowheads on open lines (start, end or both), in the line's colour, sized to its width. */
export function addArrowheads(source: string, ids: number[], ends: 'start' | 'end' | 'both', style: ArrowStyle): EditResult {
  // The arrow and the dot are the line's own ends (see ends.ts): one layer, changed any time.
  if (style !== 'bar') {
    const end: LineEnd = style === 'circle' ? 'circle' : 'arrow';
    return { source: setLineEnds(source, ids, { start: ends === 'end' ? 'none' : end, end: ends === 'start' ? 'none' : end }), select: ids };
  }
  const doc = parseSvg(source);
  const inserts: { at: number; text: string }[] = [];
  for (const n of picked(doc, ids)) {
    const full = shapeToPathData(n);
    // The line alone: arrowheads added before are extra pieces after it (re-choosing the ends replaces them).
    const second = full ? full.slice(1).search(/[Mm]/) : -1;
    const d = full && second >= 0 ? full.slice(0, second + 1).trim() : full;
    const info = d ? lineEnds(d) : null;
    const stroke = inherited(doc, n, 'stroke');
    if (!info || !stroke || stroke === 'none') continue;
    const w = parseFloat(inherited(doc, n, 'stroke-width') ?? '1') || 1;
    const size = w * 3;
    const head = (at: Point, dir: Point) => {
      const nrm: Point = [-dir[1], dir[0]];
      const h = size * 0.7;
      const t = w * 0.9;
      const p = [
        [at[0] + nrm[0] * h, at[1] + nrm[1] * h],
        [at[0] + nrm[0] * h + dir[0] * t, at[1] + nrm[1] * h + dir[1] * t],
        [at[0] - nrm[0] * h + dir[0] * t, at[1] - nrm[1] * h + dir[1] * t],
        [at[0] - nrm[0] * h, at[1] - nrm[1] * h],
      ];
      return `<path d="M${p.map((q) => `${fmt(q[0])} ${fmt(q[1])}`).join('L')}Z" fill="${escapeAttr(stroke)}" stroke="none" data-name="Arrowhead" />`;
    };
    const heads = [ends !== 'end' ? head(info.start, info.startDir) : '', ends !== 'start' ? head(info.end, info.endDir) : ''].filter(Boolean);
    inserts.push({ at: n.end, text: heads.map((h) => indentAt(source, n) + h).join('') });
  }
  if (!inserts.length) return { source, select: ids };
  const out = insertAll(source, inserts);
  return { source: out.source, select: [...ids, ...(out.select ?? [])] };
}

/* ------------------------------------------------------------ mesh / defs */

/** Puts gradient markup in the file's <defs> (made if it has none). */
function defsEdit(source: string, doc: SvgDoc, markup: string): TextEdit | null {
  // Never a made <defs> (shape effects' filters): that one is rebuilt and would drop the gradient.
  const defs = doc.nodes.find((n) => n.tag === 'defs' && attr(n, 'data-mvs-made') === undefined);
  if (defs) {
    const close = source.lastIndexOf('</defs>', defs.end - 1);
    if (close > defs.start) return { start: close, end: close, text: markup };
  }
  if (!doc.root) return null;
  const open = source.indexOf('>', doc.root.start) + 1;
  return { start: open, end: open, text: `\n  <defs>${markup}</defs>` };
}

const uid = (doc: SvgDoc, base: string) => {
  const used = new Set(doc.nodes.map((n) => attr(n, 'id')).filter(Boolean));
  let k = 1;
  while (used.has(`${base}${k}`)) k++;
  return `${base}${k}`;
};

/**
 * A four-colour mesh (a freeform gradient): each corner of the shape glows in its own colour and they melt together
 * in the middle, like Illustrator's Freeform Gradient with four points. `spread` is how far each colour reaches (%).
 */
export function meshFill(source: string, ids: number[], colors: [string, string, string, string], spread: number): EditResult {
  const doc = parseSvg(source);
  const n = picked(doc, ids)[0];
  const d = n ? shapeToPathData(n) : null;
  if (!n || !d) return { source, select: ids };
  const box = pathBox(d);
  if (!box) return { source, select: ids };
  const [x0, y0, x1, y1] = box;
  const r = Math.hypot(x1 - x0, y1 - y0) * (spread / 100);
  const corners: Point[] = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ];
  const base = uid(doc, 'mesh');
  const grads = corners
    .map(
      (c, k) =>
        `<radialGradient id="${base}-${k}" gradientUnits="userSpaceOnUse" cx="${fmt(c[0])}" cy="${fmt(c[1])}" r="${fmt(r)}"><stop offset="0" stop-color="${colors[k]}"/><stop offset="1" stop-color="${colors[k]}" stop-opacity="0"/></radialGradient>`,
    )
    .join('');
  const def = defsEdit(source, doc, grads);
  if (!def) return { source, select: ids };
  const look = (fill: string, name: string) =>
    pathMarkup(n, d)
      .replace(/ fill="[^"]*"/, '')
      .replace(/ stroke="[^"]*"/, '')
      .replace('<path ', `<path fill="${fill}" stroke="none" `)
      .replace(/ data-name="[^"]*"/, '')
      .replace(' />', ` data-name="${name}" />`);
  const mix = mixHex(colors);
  // The shape's own stroke stays, as a line on top of the colours.
  const stroke = attr(n, 'stroke');
  const line =
    stroke && stroke !== 'none'
      ? pathMarkup(n, d)
          .replace(/ fill="[^"]*"/, '')
          .replace('<path ', '<path fill="none" ')
          .replace(/ data-name="[^"]*"/, '')
          .replace(' />', ' data-name="Mesh stroke" />')
      : '';
  const group = `<g data-name="Mesh">${look(mix, 'Mesh base')}${corners.map((_, k) => look(`url(#${base}-${k})`, `Mesh ${k + 1}`)).join('')}${line}</g>`;
  return insertAll(source, [{ at: n.start, end: n.end, text: group }], [def]);
}

/** A path's bounding box (from its points, close enough for gradients and patterns). */
function pathBox(d: string): [number, number, number, number] | null {
  const pts = normalizePath(d).flatMap((s) => [s.end, s.c1, s.c2].filter((p): p is Point => !!p));
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/* ------------------------------------------------------------------ colour */

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb | null => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const toHex = (c: Rgb) =>
  '#' +
  c
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const mixHex = (list: string[]) => {
  const rgbs = list.map(toRgb).filter((c): c is Rgb => !!c);
  if (!rgbs.length) return list[0];
  return toHex([0, 1, 2].map((i) => rgbs.reduce((a, c) => a + c[i], 0) / rgbs.length) as Rgb);
};

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}
function fromHsl([h, s, l]: [number, number, number]): Rgb {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

export type Harmony = 'shift' | 'complement' | 'analogous' | 'triad' | 'mono' | 'invert' | 'gray';

/** The colours (fills, strokes, gradient stops) a logo uses, most used first. */
export function logoColors(source: string): string[] {
  const counts = new Map<string, number>();
  for (const m of pruneDefs(source).matchAll(/ (?:fill|stroke|stop-color)="(#[0-9a-fA-F]{3,6})"/g)) {
    const hex = toHex(toRgb(m[1]) ?? [0, 0, 0]);
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

/**
 * Recolour, like Illustrator's Recolor Artwork: every colour in the logo (or the picked part) changed together.
 * `shift` turns every hue by `amount`°; the harmonies keep each colour's lightness and move its hue to fit the rule,
 * from the most used colour: complement (opposite), analogous (neighbours), triad (thirds), mono (one hue).
 */
export function recolour(source: string, harmony: Harmony, amount = 0, map?: Record<string, string>, ids?: number[]): string {
  // With shapes picked, only they change (their text ranges, groups' children included), like Figma's selection colours.
  const picked = ids?.length ? parseSvg(source) : null;
  const ranges = picked
    ? ids!
        .map((id) => picked.nodes[id])
        .filter(Boolean)
        .map((n) => [n.start, n.end] as const)
    : null;
  const inRange = (at: number) => !ranges || ranges.some(([a, b]) => at >= a && at < b);
  const colors = ranges ? logoColors(ranges.map(([a, b]) => source.slice(a, b)).join(' ')) : logoColors(source);
  if (!colors.length && !map) return source;
  const baseHue = colors.length ? toHsl(toRgb(colors[0])!)[0] : 0;
  const next = new Map<string, string>();
  colors.forEach((c, i) => {
    if (map) {
      if (map[c]) next.set(c, map[c]);
      return;
    }
    const [h, s, l] = toHsl(toRgb(c)!);
    let out: [number, number, number] = [h, s, l];
    if (harmony === 'shift') out = [h + amount, s, l];
    // The main colour moves too (so one colour still changes): opposite alternates with the base hue, thirds step on.
    else if (harmony === 'complement') out = [baseHue + (i % 2 ? 20 : 180), s, l];
    else if (harmony === 'analogous') out = [baseHue + ((i % 3) - 1) * 30, s, l];
    else if (harmony === 'triad') out = [baseHue + ((i + 1) % 3) * 120, s, l];
    else if (harmony === 'mono') out = [baseHue, s, l];
    else if (harmony === 'invert') out = [h + 180, s, 1 - l];
    else if (harmony === 'gray') out = [h, 0, l];
    next.set(c, toHex(fromHsl(out)));
  });
  return source.replace(/ (fill|stroke|stop-color)="(#[0-9a-fA-F]{3,6})"/g, (all, name: string, hex: string, at: number) => {
    if (!inRange(at)) return all;
    const key = toHex(toRgb(hex) ?? [0, 0, 0]);
    const to = next.get(key);
    return to ? ` ${name}="${to}"` : all;
  });
}

/* ----------------------------------------------------------------- pattern */

export type PatternKind = 'dots' | 'stripes' | 'checks' | 'waves';

/**
 * A pattern fill: dots, stripes, checks or waves laid over the shape and cut to it, as one shape of the pattern's
 * colour on top. `step` is the pattern's step in canvas units.
 */
/** `step` 0 sizes it from each shape; `colour` '' picks one that shows on the shape. */
export async function patternFill(source: string, ids: number[], kind: PatternKind, step: number, colour: string): Promise<EditResult> {
  const doc = parseSvg(source);
  const nodes = picked(doc, ids);
  if (!nodes.length) return { source, select: ids };
  const paper = await loadPaper();
  const inserts: { at: number; text: string }[] = [];
  for (const n of nodes) {
    const d = shapeToPathData(n);
    const box = d ? pathBox(d) : null;
    if (!d || !box) continue;
    const [x0, y0, x1, y1] = box;
    // No size: an eighth of the shape, so it reads at any frame size (a 24 px icon or a 512 logo).
    const size = step > 0 ? step : Math.max(x1 - x0, y1 - y0) / 8;
    if (!(size > 0)) continue;
    // No colour: dark on a light shape, white on a dark one (currentColor counts as light: it shows light here).
    const fill = attr(n, 'fill');
    const rgb = fill && fill.startsWith('#') ? toRgb(fill) : null;
    const color = colour || (rgb && (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 < 0.6 ? '#ffffff' : '#1d1442');
    const shapes: string[] = [];
    const cols = Math.ceil((x1 - x0) / size) + 2;
    const rows = Math.ceil((y1 - y0) / size) + 2;
    if (cols * rows > 6000) continue;
    for (let r = -1; r < rows; r++)
      for (let c = -1; c < cols; c++) {
        const x = x0 + c * size;
        const y = y0 + r * size;
        if (kind === 'dots') {
          const cx = x + size / 2 + (r % 2 ? size / 2 : 0);
          const cy = y + size / 2;
          const rr = size * 0.22;
          shapes.push(`M${fmt(cx - rr)} ${fmt(cy)}a${fmt(rr)} ${fmt(rr)} 0 1 0 ${fmt(rr * 2)} 0a${fmt(rr)} ${fmt(rr)} 0 1 0 ${fmt(-rr * 2)} 0Z`);
        } else if (kind === 'checks' && (r + c) % 2 === 0) shapes.push(`M${fmt(x)} ${fmt(y)}h${fmt(size)}v${fmt(size)}h${fmt(-size)}Z`);
      }
    const span = Math.max(x1 - x0, y1 - y0);
    if (kind === 'stripes') {
      // Diagonal bands, half the step wide.
      // A band leans 2 × span left over its height, so starts run to 3 × span to cover the right side too.
      for (let k = -Math.ceil(span / size) - 2; k < Math.ceil((3 * span) / size) + 2; k++) {
        const s = x0 + k * size;
        shapes.push(
          `M${fmt(s)} ${fmt(y0 - span)}L${fmt(s + size / 2)} ${fmt(y0 - span)}L${fmt(s + size / 2 - 2 * span)} ${fmt(y0 + span)}L${fmt(s - 2 * span)} ${fmt(y0 + span)}Z`,
        );
      }
    } else if (kind === 'waves') {
      for (let r = -1; r < rows; r++) {
        const y = y0 + r * size;
        const top: Point[] = [];
        for (let x = x0 - size; x <= x1 + size; x += size / 8) top.push([x, y + Math.sin(((x - x0) / size) * Math.PI) * size * 0.2]);
        const bottom = top.map(([x, yy]) => [x, yy + size * 0.35] as Point).reverse();
        shapes.push('M' + [...top, ...bottom].map((p) => `${fmt(p[0])} ${fmt(p[1])}`).join('L') + 'Z');
      }
    }
    const motif = shapes.reduce<paper.PathItem | null>((acc, sd) => {
      const p = new paper.CompoundPath({ pathData: sd, insert: false });
      return acc ? acc.unite(p, { insert: false }) : p;
    }, null);
    if (!motif) continue;
    const cut = motif.intersect(new paper.CompoundPath({ pathData: d, insert: false }), { insert: false });
    const pd = tidyD(cut.pathData);
    if (!pd) continue;
    inserts.push({
      at: n.end,
      text: indentAt(source, n) + `<path d="${pd}" fill="${escapeAttr(color)}" stroke="none" fill-rule="evenodd" data-name="Pattern" />`,
    });
  }
  if (!inserts.length) return { source, select: ids };
  return insertAll(source, inserts);
}

/* ------------------------------------------------------------ along a path */

export type BrushMode = 'scatter' | 'pattern' | 'art';

/** A path traced finely: its points and how far along each one is. */
function trace(d: string): { pts: Point[]; along: number[]; length: number } {
  const pts: Point[] = [];
  let cur: Point = [0, 0];
  for (const s of normalizePath(d)) {
    if (s.cmd === 'M') {
      if (pts.length) break;
      cur = s.end!;
      pts.push(cur);
    } else if (s.cmd === 'C') {
      const [p0, p1, p2, p3] = [cur, s.c1!, s.c2!, s.end!];
      for (let i = 1; i <= 32; i++) {
        const u = i / 32;
        const v = 1 - u;
        pts.push([
          v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
          v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1],
        ]);
      }
      cur = p3;
    } else if (s.end) {
      cur = s.end;
      pts.push(cur);
    } else if (s.cmd === 'Z' && pts.length) pts.push(pts[0]);
  }
  const along = [0];
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, along, length: along[along.length - 1] ?? 0 };
}

function at(tr: ReturnType<typeof trace>, s: number): { p: Point; angle: number } {
  const { pts, along } = tr;
  s = Math.max(0, Math.min(tr.length, s));
  let i = 1;
  while (i < along.length - 1 && along[i] < s) i++;
  const [a, b] = [pts[i - 1], pts[i]];
  const k = (s - along[i - 1]) / (along[i] - along[i - 1] || 1);
  return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

/**
 * Brushes along a path, like Illustrator's: the picked path is the line; the other picked shapes are the brush.
 * - scatter: `count` copies spread evenly along the line, turned to follow it.
 * - pattern: copies end to end along the line (each its own width apart).
 * - art: the brush stretched along the whole line, bending with it.
 * The line goes; the brush shapes stay, so they can be used again.
 */
export async function brushAlong(source: string, ids: number[], mode: BrushMode, count: number): Promise<EditResult> {
  const doc = parseSvg(source);
  const nodes = picked(doc, ids);
  if (nodes.length < 2) return { source, select: ids };
  // The line: an open path if there is one, else the longest outline.
  const len = (n: SvgNode) => trace(shapeToPathData(n) ?? '').length;
  const open = nodes.filter((n) => n.tag === 'line' || n.tag === 'polyline' || (n.tag === 'path' && !/z/i.test(attr(n, 'd') ?? '')));
  const line = (open.length ? open : nodes).reduce((a, b) => (len(b) > len(a) ? b : a));
  const brush = nodes.filter((n) => n !== line);
  const tr = trace(shapeToPathData(line) ?? '');
  if (tr.length <= 0) return { source, select: ids };
  const brushMarkup = brush.map((n) => source.slice(n.start, n.end).replace(/ data-name="[^"]*"/g, '')).join('');
  const boxes = brush.map((n) => pathBox(shapeToPathData(n) ?? '')).filter((b): b is [number, number, number, number] => !!b);
  const bx0 = Math.min(...boxes.map((b) => b[0]));
  const by0 = Math.min(...boxes.map((b) => b[1]));
  const bx1 = Math.max(...boxes.map((b) => b[2]));
  const by1 = Math.max(...boxes.map((b) => b[3]));
  const [bw, bh] = [Math.max(1e-6, bx1 - bx0), Math.max(1e-6, by1 - by0)];
  const [mx, my] = [(bx0 + bx1) / 2, (by0 + by1) / 2];
  let group = '';
  if (mode === 'art') {
    const paper = await loadPaper();
    const parts: string[] = [];
    for (const n of brush) {
      const item = new paper.CompoundPath({ pathData: shapeToPathData(n) ?? '', insert: false });
      for (const path of item.children as paper.Path[]) {
        path.flatten(Math.max(bw, bh) / 300);
        path.segments = path.segments.map((seg) => {
          const s = ((seg.point.x - bx0) / bw) * tr.length;
          const off = seg.point.y - my;
          const { p, angle } = at(tr, s);
          return new paper.Segment(new paper.Point(p[0] - Math.sin(angle) * off, p[1] + Math.cos(angle) * off));
        });
        path.simplify(Math.max(bw, bh) / 2000);
      }
      parts.push(pathMarkup(n, tidyD(item.pathData)).replace(/ data-name="[^"]*"/g, ''));
    }
    group = parts.join('');
  } else {
    const n = mode === 'pattern' ? Math.max(1, Math.floor(tr.length / bw)) : Math.max(1, Math.round(count));
    const step = mode === 'pattern' ? tr.length / n : n > 1 ? tr.length / (n - 1) : 0;
    for (let k = 0; k < n; k++) {
      const s = mode === 'pattern' ? step * (k + 0.5) : n > 1 ? step * k : tr.length / 2;
      const { p, angle } = at(tr, s);
      const deg = (angle * 180) / Math.PI;
      const sx = mode === 'pattern' ? step / bw : 1;
      group += `<g transform="translate(${fmt(p[0])} ${fmt(p[1])}) rotate(${fmt(deg)}) scale(${fmt(sx)} 1) translate(${fmt(-mx)} ${fmt(-my)})">${brushMarkup}</g>`;
    }
  }
  const name = mode === 'art' ? 'Art brush' : mode === 'pattern' ? 'Pattern brush' : 'Scatter';
  const markup = `<g data-name="${name}">${group}</g>`;
  return insertAll(source, [{ at: line.start, end: line.end, text: markup }]);
}

/* -------------------------------------------------------------- blend mode */

export const BLEND_MODES = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

/** A shape's blend mode, as Illustrator's Transparency panel sets it (kept as a `mix-blend-mode` style, nothing else). */
export function blendOf(node: SvgNode | undefined): BlendMode {
  const m = /mix-blend-mode:\s*([a-z-]+)/.exec((node && attr(node, 'style')) ?? '');
  return (BLEND_MODES as readonly string[]).includes(m?.[1] ?? '') ? (m![1] as BlendMode) : 'normal';
}

export function setBlend(source: string, ids: number[], mode: BlendMode): string {
  const doc = parseSvg(source);
  // Only the blend declaration changes; the rest of a style attribute stays.
  const edits = ids
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => !!n)
    .map((n) => {
      const rest = (attr(n, 'style') ?? '')
        .split(';')
        .map((d) => d.trim())
        .filter((d) => d && !/^mix-blend-mode\s*:/.test(d));
      const next = [...rest, ...(mode === 'normal' ? [] : [`mix-blend-mode:${mode}`])].join(';');
      if (next === (attr(n, 'style') ?? '')) return null;
      return next ? setAttrEdit(n, 'style', next) : removeAttrEdit(source, n, 'style');
    })
    .filter((e): e is TextEdit => !!e);
  return edits.length ? applyEdits(source, edits) : source;
}
