import type { Font, Glyph } from 'opentype.js';
import { transformPathData } from './transform';
import { normalizePath } from './vector';
import type { EditResult } from './edit';
import { fmt, parsePath, pathBounds, serializePath, type Point } from './pathData';
import { parseWebFont, webFontFile } from './fonts';
import { appendToRootEdit, applyEdits, attr, escapeAttr, NAME_ATTR, parseSvg, removeAttrEdit, setAttrEdit, type SvgNode, type TextEdit } from './svgDoc';

/**
 * Logo type, like Illustrator's: the words are drawn as real paths (so the logo looks the same everywhere, with no font
 * needed), and the text and its settings are kept in `data-mvs-*` notes so they stay editable — on the canvas or in the
 * panel — until Create outlines drops them. Fonts come from /fonts or from the person's own font files, which are kept
 * in this browser only; every font read goes through this file.
 */

export type LogoFont = { id: string; label: string; file?: string; own?: boolean };
export type TextAlign = 'left' | 'center' | 'right';

/** Fonts free for commercial use (1001Fonts FFC licence), so logos made with them can be used anywhere. */
export const LOGO_FONTS: LogoFont[] = [
  { id: 'zt-nature', label: 'ZT Nature', file: '/fonts/zt-nature/ZTNature-Regular.otf' },
  { id: 'zt-nature-bold', label: 'ZT Nature Bold', file: '/fonts/zt-nature/ZTNature-Bold.otf' },
  { id: 'zt-nature-italic', label: 'ZT Nature Italic', file: '/fonts/zt-nature/ZTNature-Italic.otf' },
  { id: 'zt-nature-bold-italic', label: 'ZT Nature Bold Italic', file: '/fonts/zt-nature/ZTNature-BoldItalic.otf' },
  // Geist (SIL Open Font License), free for logos.
  { id: 'geist', label: 'Geist', file: '/fonts/geist/Geist-Regular.ttf' },
];

export type LogoText = {
  text: string;
  font: string;
  size: number;
  /** Letter spacing, % of the size. */
  spacing: number;
  /** Line height, % of the size. */
  leading: number;
  align: TextAlign;
  /** Lean in degrees: positive leans right, like a faux italic. */
  slant: number;
  /** Capitals: as typed, ALL CAPS, all lower, Title Case, or Small Caps. */
  textCase?: TextCase;
  /** Ligatures (fi, fl…), on unless turned off. */
  liga?: boolean;
  /** The font's own kerning, on unless turned off. */
  kern?: boolean;
  /** Area type: lines wrap to this width (0 = they don't). */
  wrap?: number;
  /** Fixed size, like Figma's: the box's height (0 = it follows the words). Only with wrap. */
  boxH?: number;
  /** Type on a path: the line the words follow (path data), or none. */
  onPath?: string;
  /** Baseline shift, % of the size: up off the line (or the path), minus goes down. */
  rise?: number;
  /** Where the words start along the path, % of its length. */
  pathStart?: number;
  /** Figma's decoration: a line under the words, or through them (drawn at the font's own place and weight). */
  decoration?: TextDecoration;
  /** Figma's paragraph spacing: extra space after each paragraph (a typed new line), in canvas units. */
  paragraph?: number;
  /** Figma's vertical alignment of the words in a fixed-size box. */
  valign?: TextVAlign;
};

export type TextVAlign = 'top' | 'middle' | 'bottom';

export type TextDecoration = 'none' | 'underline' | 'strike';

export type TextCase = 'none' | 'upper' | 'lower' | 'title' | 'small';

export const DEFAULT_TEXT: Omit<LogoText, 'text' | 'size'> = { font: LOGO_FONTS[1].id, spacing: 0, leading: 120, align: 'left', slant: 0 };

export const TEXT_ATTR = 'data-mvs-text';
const A = {
  font: 'data-mvs-font',
  size: 'data-mvs-size',
  spacing: 'data-mvs-spacing',
  leading: 'data-mvs-leading',
  align: 'data-mvs-align',
  slant: 'data-mvs-slant',
  /** The text box: left, top and width of its lines (before slant). */
  frame: 'data-mvs-frame',
  /** Top-left of the drawing when it was made, so a moved text keeps its new place. */
  ink: 'data-mvs-ink',
  textCase: 'data-mvs-case',
  liga: 'data-mvs-liga',
  kern: 'data-mvs-kern',
  wrap: 'data-mvs-wrap',
  boxH: 'data-mvs-boxh',
  onPath: 'data-mvs-onpath',
  rise: 'data-mvs-rise',
  pathStart: 'data-mvs-start',
  decoration: 'data-mvs-deco',
  paragraph: 'data-mvs-para',
  valign: 'data-mvs-valign',
};
const ALL_ATTRS = [TEXT_ATTR, ...Object.values(A)];

/* ------------------------------------------------------------------ fonts */

const OWN_DB = 'motvin-studio-fonts';
const OWN_STORE = 'fonts';
const OWN_MAX_BYTES = 8 * 1024 * 1024;
type OwnFont = { id: string; label: string; data: ArrayBuffer };

function ownDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser can’t keep fonts.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OWN_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(OWN_STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function ownTx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return ownDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = run(db.transaction(OWN_STORE, mode).objectStore(OWN_STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

/** Every font to pick from: ours, then the person's own (kept in this browser). */
export async function listFonts(): Promise<LogoFont[]> {
  const own = await ownTx<OwnFont[]>('readonly', (s) => s.getAll() as IDBRequest<OwnFont[]>).catch(() => [] as OwnFont[]);
  return [...LOGO_FONTS, ...own.map((f) => ({ id: f.id, label: f.label, own: true }))];
}

async function parseFont(buf: ArrayBuffer): Promise<Font> {
  const ot = await import('opentype.js');
  return (ot.default ?? ot).parse(buf);
}

/** Adds a font file (.otf, .ttf, .woff) the person has, after checking it really is a font. */
export async function addFontFile(file: File): Promise<LogoFont> {
  if (file.size > OWN_MAX_BYTES) throw new Error('That font file is over 8 MB.');
  if (!/\.(otf|ttf|woff)$/i.test(file.name)) throw new Error('Use an .otf, .ttf or .woff font file.');
  const data = await file.arrayBuffer();
  const font = await parseFont(data).catch(() => null);
  if (!font || !font.unitsPerEm) throw new Error('That file isn’t a font this editor can read.');
  const names = font.names as unknown as Record<string, Record<string, string> | undefined>;
  const label = (names.fullName?.en || file.name.replace(/\.[^.]+$/, '')).slice(0, 60);
  const id = `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await ownTx('readwrite', (s) => s.put({ id, label, data } satisfies OwnFont));
  loaded.set(id, Promise.resolve(font));
  return { id, label, own: true };
}

export async function removeFont(id: string): Promise<void> {
  if (!id.startsWith('own-')) return;
  await ownTx('readwrite', (s) => s.delete(id));
  loaded.delete(id);
}

const loaded = new Map<string, Promise<Font>>();
const bytes = new Map<string, Promise<ArrayBuffer>>();

function fontBytes(id: string, read?: (file: string) => Promise<ArrayBuffer>): Promise<ArrayBuffer> {
  let p = bytes.get(id);
  if (!p) {
    const ours = LOGO_FONTS.find((f) => f.id === id);
    if (ours?.file) p = (read ?? ((file: string) => fetch(file).then((r) => r.arrayBuffer())))(ours.file);
    else if (id.startsWith('own-'))
      p = ownTx<OwnFont | undefined>('readonly', (s) => s.get(id) as IDBRequest<OwnFont | undefined>).then((f) => {
        if (!f) throw new Error('That font isn’t in this browser.');
        return f.data;
      });
    else if (parseWebFont(id)) {
      // A web font (Fontsource, see fonts.ts): its .ttf from the CDN.
      const file = webFontFile(parseWebFont(id)!);
      p = (read ?? ((f: string) => fetch(f).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('That font could not load.'))))))(file);
    } else return fontBytes(LOGO_FONTS[0].id, read);
    bytes.set(id, p);
    p.catch(() => bytes.delete(id));
  }
  return p;
}

/** One font, loaded once. `read` gets a file's bytes (the browser fetches it; tests read it from disk). */
const ready = new Map<string, Font>();

/** A font that's loaded already (for redrawing while dragging), or null. */
export function fontNow(id: string): Font | null {
  return ready.get(id) ?? null;
}

export function loadFont(id: string, read?: (file: string) => Promise<ArrayBuffer>): Promise<Font> {
  let p = loaded.get(id);
  if (!p) {
    p = fontBytes(id, read)
      .then(parseFont)
      .then((f) => {
        ready.set(id, f);
        return f;
      });
    loaded.set(id, p);
    p.catch(() => loaded.delete(id));
  }
  return p;
}

const faces = new Map<string, Promise<string>>();

/** The font as a CSS family for typing on the canvas (the same file, so the caret lines up with the drawing). */
export function fontFamily(id: string): Promise<string> {
  let p = faces.get(id);
  if (!p) {
    const family = `mvs-font-${id}`;
    p = fontBytes(id).then(async (buf) => {
      const face = new FontFace(family, buf.slice(0));
      await face.load();
      document.fonts.add(face);
      return family;
    });
    faces.set(id, p);
    p.catch(() => faces.delete(id));
  }
  return p;
}

/* ----------------------------------------------------------------- layout */

export type TextLayout = { d: string; width: number; height: number; ink: Point | null };

/** The lines' metrics, like a browser lays them out: half the extra line height above each line. */
export function lineMetrics(font: Font, t: Pick<LogoText, 'size' | 'leading'>) {
  const scale = t.size / font.unitsPerEm;
  const asc = font.ascender * scale;
  const desc = -font.descender * scale;
  const lh = (t.size * t.leading) / 100;
  return { asc, lh, top: (lh - (asc + desc)) / 2 + asc };
}

type Placed = { glyph: Glyph; x: number; size: number };

/** The line in its capitals; Small Caps marks the lowercase runs, drawn as smaller capitals. */
function caseRuns(line: string, c: TextCase | undefined): { text: string; small: boolean }[] {
  if (c === 'upper') return [{ text: line.toUpperCase(), small: false }];
  if (c === 'lower') return [{ text: line.toLowerCase(), small: false }];
  if (c === 'title') return [{ text: line.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase()), small: false }];
  if (c !== 'small') return [{ text: line, small: false }];
  return (line.match(/\p{Ll}+|[^\p{Ll}]+/gu) ?? []).map((run) => ({ text: run.toUpperCase(), small: /\p{Ll}/u.test(run) }));
}

const glyphOpts = (t: LogoText) => ({
  kerning: t.kern !== false,
  letterSpacing: t.spacing / 100,
  features: { liga: t.liga !== false, rlig: true },
});

/** Each glyph of a line and where it goes (from 0), and the line's width. */
function placeLine(font: Font, line: string, t: LogoText): { glyphs: Placed[]; width: number } {
  const opts = glyphOpts(t);
  const glyphs: Placed[] = [];
  let x = 0;
  for (const run of caseRuns(line, t.textCase)) {
    const size = run.small ? t.size * 0.76 : t.size;
    font.forEachGlyph(run.text, x, 0, size, opts, (glyph, gx) => {
      glyphs.push({ glyph, x: gx, size });
    });
    x += font.getAdvanceWidth(run.text, size, opts);
  }
  return { glyphs, width: x };
}

/** The text's lines, per paragraph (a typed new line starts one): as typed, and wrapped to the box's width for area type. */
function paragraphLines(font: Font, t: LogoText): string[][] {
  const typed = t.text.split('\n');
  if (t.onPath) return [[typed.join(' ')]];
  if (!t.wrap || t.wrap <= 0) return typed.map((l) => [l]);
  const paras: string[][] = [];
  for (const para of typed) {
    const out: string[] = [];
    paras.push(out);
    let cur = '';
    for (const word of para.split(/(\s+)/)) {
      const next = cur + word;
      if (cur.trim() && placeLine(font, next.trimEnd(), t).width > t.wrap) {
        out.push(cur.trimEnd());
        cur = word.trimStart();
      } else cur = next;
    }
    out.push(cur.trimEnd());
  }
  return paras;
}

/** A path traced finely: its points and how far along each one is (the first part of the path only). */
function tracePath(d: string): { pts: Point[]; along: number[]; length: number } {
  const pts: Point[] = [];
  let cur: Point = [0, 0];
  let start: Point = [0, 0];
  for (const s of normalizePath(d)) {
    if (s.cmd === 'M') {
      if (pts.length) break;
      cur = start = s.end!;
      pts.push(cur);
    } else if (s.cmd === 'L' || s.cmd === 'Z') {
      cur = s.cmd === 'Z' ? start : s.end!;
      pts.push(cur);
    } else if (s.cmd === 'C') {
      const [p0, p1, p2, p3] = [cur, s.c1!, s.c2!, s.end!];
      for (let i = 1; i <= 24; i++) {
        const u = i / 24;
        const v = 1 - u;
        pts.push([
          v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
          v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1],
        ]);
      }
      cur = p3;
    }
  }
  const along = [0];
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, along, length: along[along.length - 1] ?? 0 };
}

/** The point at distance `s` along a traced path, and the way it heads there (radians). */
function pointAlong(tr: ReturnType<typeof tracePath>, s: number): { at: Point; angle: number } {
  const { pts, along } = tr;
  let i = 1;
  while (i < along.length - 1 && along[i] < s) i++;
  const [a, b] = [pts[i - 1], pts[i]];
  const span = along[i] - along[i - 1] || 1;
  const k = (s - along[i - 1]) / span;
  return { at: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

/** Draws the text in a box whose top-left is `frame` (`frameWidth` keeps centred or right lines in place). */
export function layoutText(font: Font, t: LogoText, frame: Point): TextLayout {
  const paras = paragraphLines(font, t);
  const lines = paras.flat();
  // Each line's top: paragraph spacing adds space after every paragraph but the last, like Figma's.
  const gap = t.onPath ? 0 : Math.max(0, t.paragraph ?? 0);
  const { lh, top } = lineMetrics(font, t);
  const lineTops: number[] = [];
  let acc = 0;
  paras.forEach((p, pi) => {
    for (let li = 0; li < p.length; li++) {
      lineTops.push(acc);
      acc += lh;
    }
    if (pi < paras.length - 1) acc += gap;
  });
  const placed = lines.map((l) => (l ? placeLine(font, l, t) : { glyphs: [], width: 0 }));
  const widths = placed.map((p) => p.width);
  const width = Math.max(0, ...widths, t.wrap && !t.onPath ? t.wrap : 0);
  const height = acc;
  // A fixed-size box: the words sit at its top, middle or bottom.
  const room = t.wrap && t.boxH && !t.onPath ? t.boxH - height : 0;
  const drop = room > 0 ? room * (t.valign === 'middle' ? 0.5 : t.valign === 'bottom' ? 1 : 0) : 0;
  const shift = t.align === 'center' ? 0.5 : t.align === 'right' ? 1 : 0;
  const lean = Math.tan((Math.max(-45, Math.min(45, t.slant)) * Math.PI) / 180);
  const rise = ((t.rise ?? 0) / 100) * t.size;
  const fx = (n: number) => Number(n.toFixed(3));
  const parts: string[] = [];
  if (t.onPath) {
    // Type on a path: each letter stands on the line where it falls, turned to follow it.
    const tr = tracePath(t.onPath);
    const run = placed[0] ?? { glyphs: [], width: 0 };
    const start = tr.length * ((t.pathStart ?? 0) / 100) + (tr.length - run.width) * shift;
    for (const g of run.glyphs) {
      const adv = ((g.glyph.advanceWidth ?? 0) * g.size) / font.unitsPerEm;
      const mid = start + g.x + adv / 2;
      if (mid < 0 || mid > tr.length) continue;
      const { at, angle } = pointAlong(tr, mid);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const d = g.glyph.getPath(-adv / 2, -rise, g.size).toPathData(3);
      if (!d) continue;
      const map = (p: Point | undefined): Point | undefined => {
        if (!p) return p;
        const x = p[0] + (0 - p[1]) * lean;
        return [fx(at[0] + x * cos - p[1] * sin), fx(at[1] + x * sin + p[1] * cos)];
      };
      parts.push(serializePath(parsePath(d).map((s) => ({ ...s, rel: false, end: map(s.end), c1: map(s.c1), c2: map(s.c2) }))));
    }
  } else {
    const bottom = frame[1] + height;
    const map = (p: Point | undefined): Point | undefined => p && [fx(p[0] + (bottom - p[1]) * lean), fx(p[1])];
    const deco = t.decoration && t.decoration !== 'none' ? decorationBar(font, t) : null;
    placed.forEach((line, i) => {
      const x = frame[0] + (width - widths[i]) * shift;
      const y = frame[1] + drop + top + lineTops[i] - rise;
      for (const g of line.glyphs) {
        const d = g.glyph.getPath(x + g.x, y, g.size).toPathData(3);
        if (!d) continue;
        parts.push(serializePath(parsePath(d).map((s) => ({ ...s, rel: false, end: map(s.end), c1: map(s.c1), c2: map(s.c2) }))));
      }
      // The underline (or strikethrough) across the line's words, turned the way the letters wind so it joins them.
      if (deco && line.glyphs.length && widths[i] > 0) {
        const [t0, t1] = [y - deco.centre - deco.thick / 2, y - deco.centre + deco.thick / 2];
        const box: Point[] = [
          [x, t0],
          [x + widths[i], t0],
          [x + widths[i], t1],
          [x, t1],
        ];
        const pts = (deco.clockwise ? box : [...box].reverse()).map((p) => map(p)!);
        parts.push(`M${pts.map((p) => `${fmt(p[0], 3)} ${fmt(p[1], 3)}`).join('L')}Z`);
      }
    });
  }
  const d = parts.join(' ');
  const box = d ? pathBounds(parsePath(d)) : null;
  return { d, width, height, ink: box ? [box[0], box[1]] : null };
}

/**
 * Where a decoration bar sits for this font and size: its centre above the baseline and its thickness (from the font's
 * own underline and strikeout settings, else Figma-like defaults), and the way the font's outlines wind.
 */
function decorationBar(font: Font, t: LogoText): { centre: number; thick: number; clockwise: boolean } {
  const k = t.size / font.unitsPerEm;
  const tables = font.tables as {
    post?: { underlinePosition?: number; underlineThickness?: number };
    os2?: { yStrikeoutPosition?: number; yStrikeoutSize?: number };
  };
  const em = font.unitsPerEm;
  let centre: number;
  let thick: number;
  if (t.decoration === 'strike') {
    const size = tables.os2?.yStrikeoutSize || em * 0.05;
    const pos = tables.os2?.yStrikeoutPosition || em * 0.26;
    [centre, thick] = [(pos - size / 2) * k, size * k];
  } else {
    const size = tables.post?.underlineThickness || em * 0.05;
    const pos = tables.post?.underlinePosition || -em * 0.1;
    [centre, thick] = [pos * k, size * k];
  }
  // The outer outline of a sample letter: the bar must wind the same way, or non-zero fill would cut it out.
  const sample = font.charToGlyph('H').getPath(0, 0, 100).toPathData(3) || font.charToGlyph('o').getPath(0, 0, 100).toPathData(3);
  let area = 0;
  const segs = parsePath(sample);
  const stop = segs.findIndex((x, i) => i > 0 && (x.cmd === 'M' || x.cmd === 'Z'));
  const first = segs
    .slice(0, stop > 0 ? stop : undefined)
    .map((x) => x.end)
    .filter((p): p is Point => !!p);
  for (let i = 0; i < first.length; i++) {
    const [a, b] = [first[i], first[(i + 1) % first.length]];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return { centre, thick: Math.max(thick, t.size * 0.02), clockwise: area >= 0 };
}

/** A circle for type round it (centre, radius): from the bottom, clockwise, so centred words sit over the top. */
export function circlePath(cx: number, cy: number, r: number): string {
  return `M${fmt(cx)} ${fmt(cy + r)}A${fmt(r)} ${fmt(r)} 0 1 1 ${fmt(cx)} ${fmt(cy - r)}A${fmt(r)} ${fmt(r)} 0 1 1 ${fmt(cx)} ${fmt(cy + r)}Z`;
}

/* ------------------------------------------------------------------ notes */

const encode = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
/** The note's text: its XML escapes undone (as the file stores it), then its line breaks. */
const decode = (s: string) =>
  s
    .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, e: string) =>
      e[0] === '#'
        ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
        : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()],
    )
    .replace(/\\(n|\\)/g, (_m, c: string) => (c === 'n' ? '\n' : '\\'));
const nums = (v: string | undefined) => (v ?? '').split(/\s+/).map(Number);

function notes(t: LogoText, frame: Point, width: number, ink: Point | null, height = 0): Record<string, string> {
  return {
    [TEXT_ATTR]: encode(t.text),
    [A.font]: t.font,
    [A.size]: fmt(t.size, 2),
    [A.spacing]: fmt(t.spacing, 2),
    [A.leading]: fmt(t.leading, 2),
    [A.align]: t.align,
    [A.slant]: fmt(t.slant, 2),
    [A.frame]: `${fmt(frame[0], 3)} ${fmt(frame[1], 3)} ${fmt(width, 3)} ${fmt(height, 3)}`,
    [A.ink]: ink ? `${fmt(ink[0], 3)} ${fmt(ink[1], 3)}` : '0 0',
    [A.textCase]: t.textCase ?? 'none',
    [A.liga]: t.liga === false ? '0' : '1',
    [A.kern]: t.kern === false ? '0' : '1',
    [A.wrap]: fmt(t.wrap ?? 0, 2),
    [A.boxH]: fmt(t.wrap ? (t.boxH ?? 0) : 0, 2),
    [A.onPath]: t.onPath ?? '',
    [A.rise]: fmt(t.rise ?? 0, 2),
    [A.pathStart]: fmt(t.pathStart ?? 0, 2),
    [A.decoration]: t.decoration ?? 'none',
    [A.paragraph]: fmt(t.paragraph ?? 0, 2),
    [A.valign]: t.valign ?? 'top',
  };
}

/** A path's text settings, if it is still editable text. */
export function textOf(node: SvgNode | undefined): LogoText | null {
  if (node?.tag !== 'path') return null;
  const text = attr(node, TEXT_ATTR);
  if (text === undefined) return null;
  const n = (name: string, d: number) => {
    const v = Number(attr(node, name));
    return Number.isFinite(v) && attr(node, name) !== undefined ? v : d;
  };
  const align = attr(node, A.align);
  return {
    text: decode(text),
    font: attr(node, A.font) ?? LOGO_FONTS[0].id,
    size: Math.max(1, n(A.size, 96)),
    spacing: n(A.spacing, 0),
    leading: n(A.leading, 120),
    align: align === 'center' || align === 'right' ? align : 'left',
    slant: n(A.slant, 0),
    textCase: (['upper', 'lower', 'title', 'small'] as const).find((c) => c === attr(node, A.textCase)) ?? 'none',
    liga: attr(node, A.liga) !== '0',
    kern: attr(node, A.kern) !== '0',
    wrap: Math.max(0, n(A.wrap, 0)),
    boxH: Math.max(0, n(A.boxH, 0)),
    onPath: attr(node, A.onPath) || undefined,
    rise: n(A.rise, 0),
    pathStart: n(A.pathStart, 0),
    decoration: (['underline', 'strike'] as const).find((c) => c === attr(node, A.decoration)) ?? 'none',
    paragraph: Math.max(0, n(A.paragraph, 0)),
    valign: (['middle', 'bottom'] as const).find((c) => c === attr(node, A.valign)) ?? 'top',
  };
}

/** Where the text box is now: its saved box, moved by however far the drawing was moved since. */
export function textFrame(node: SvgNode): { x: number; y: number; width: number; height: number } {
  const [fx, fy, fw, fh] = nums(attr(node, A.frame));
  const [ix, iy] = nums(attr(node, A.ink));
  const box = pathBounds(parsePath(attr(node, 'd') ?? ''));
  const [dx, dy] = box && Number.isFinite(ix) && Number.isFinite(iy) ? [box[0] - ix, box[1] - iy] : [0, 0];
  return {
    x: (Number.isFinite(fx) ? fx : (box?.[0] ?? 0)) + dx,
    y: (Number.isFinite(fy) ? fy : (box?.[1] ?? 0)) + dy,
    width: Number.isFinite(fw) ? fw : 0,
    height: Number.isFinite(fh) && fh > 0 ? fh : box ? box[3] - box[1] : 0,
  };
}

/**
 * The text's box, like Figma's: the line boxes (ascender to descender) as wide as the lines, or as the wrap width
 * (Auto height), or the fixed width and height (Fixed size). Null for type on a path or a turned text (its drawing
 * is the box then), or an older text without a saved box.
 */
export function textBox(node: SvgNode): [number, number, number, number] | null {
  const t = textOf(node);
  if (!t || t.onPath || attr(node, 'transform')) return null;
  const [, , , fh] = nums(attr(node, A.frame));
  if (!(Number.isFinite(fh) && fh > 0)) return null;
  const f = textFrame(node);
  const w = t.wrap ? Math.max(t.wrap, 0) : f.width;
  const h = t.wrap && t.boxH ? t.boxH : f.height;
  return [f.x, f.y, f.x + w, f.y + h];
}

/* ------------------------------------------------------------------ edits */

/**
 * Editable text as a path (its letters, and its settings in notes), with its box's top-left at `at` and `paint` as
 * its own attributes (fill, stroke…). Null when there's nothing to draw.
 */
export function textMarkup(font: Font, t: LogoText, at: Point, paint: Record<string, string>): string | null {
  const lay = layoutText(font, t, at);
  if (!lay.d) return null;
  const extra = Object.entries({ ...paint, ...notes(t, at, lay.width, lay.ink, lay.height) })
    .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
    .join('');
  return `<path d="${lay.d}"${extra} />`;
}

/** Adds text with its box's top-left at `at`, filled with the current colour. */
export function addText(source: string, font: Font, t: LogoText, at: Point): EditResult {
  const doc = parseSvg(source);
  const markup = textMarkup(font, t, at, { fill: 'currentColor', stroke: 'none' });
  if (!markup) return { source };
  const edit = appendToRootEdit(doc, markup);
  if (!edit) return { source };
  const next = applyEdits(source, [edit]);
  const added = [...parseSvg(next).shapes].reverse().find((n) => n.start >= edit.start);
  return { source: next, select: added ? [added.id] : [] };
}

/**
 * Redraws editable text with new settings. The box stays put on the side it's aligned to (left edge, centre or right
 * edge), like Illustrator's point type. Empty text keeps the old drawing until there's something to draw.
 */
export function setText(source: string, id: number, font: Font, t: LogoText): string {
  const doc = parseSvg(source);
  const node = doc.nodes[id];
  const old = textOf(node);
  if (!old) return source;
  const f = textFrame(node);
  // Type on a path moves with its drawing: the path goes wherever the letters were dragged.
  if (t.onPath) {
    const [ix, iy] = nums(attr(node, A.ink));
    const box = pathBounds(parsePath(attr(node, 'd') ?? ''));
    if (box && old.onPath === t.onPath && Number.isFinite(ix) && Number.isFinite(iy) && (box[0] !== ix || box[1] !== iy))
      t = { ...t, onPath: transformPathData(t.onPath, [1, 0, 0, 1, box[0] - ix, box[1] - iy]) };
  }
  const probe = layoutText(font, t, [0, 0]);
  const anchor = old.align === 'center' ? f.x + f.width / 2 : old.align === 'right' ? f.x + f.width : f.x;
  const x = t.align === 'center' ? anchor - probe.width / 2 : t.align === 'right' ? anchor - probe.width : anchor;
  const lay = layoutText(font, t, [x, f.y]);
  const edits: TextEdit[] = [];
  const write = lay.d ? notes(t, [x, f.y], lay.width, lay.ink, lay.height) : { [TEXT_ATTR]: encode(t.text) };
  if (lay.d) edits.push(setAttrEdit(node, 'd', lay.d));
  for (const [k, v] of Object.entries(write)) edits.push(setAttrEdit(node, k, v));
  // Like Figma, a text layer is named by its words until it's renamed by hand.
  const name = attr(node, NAME_ATTR);
  const next = textLayerName(t.text);
  if (next && t.text !== old.text && (!name || /^Text( \d+)?$/.test(name) || name === textLayerName(old.text))) edits.push(setAttrEdit(node, NAME_ATTR, next));
  return applyEdits(source, edits);
}

/** A text layer's name from its words: the first line, at most 40 characters. */
export function textLayerName(text: string): string {
  const line =
    text
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? '';
  return line.length > 40 ? `${line.slice(0, 39)}…` : line;
}

/**
 * Area type, like Figma's text box: the box's sides set its width (from `left`), and the words wrap into rows to
 * fit it instead of squashing. Type on a path has no box, so it's left as it is.
 */
export function wrapTextTo(source: string, id: number, font: Font, left: number, width: number, fixed?: { top: number; height: number }): string {
  const doc = parseSvg(source);
  const node = doc.nodes[id];
  const t = textOf(node);
  if (!t || t.onPath) return source;
  const f = textFrame(node);
  // Fixed size (the top or bottom was dragged): the box keeps that height; the words sit at its top, like Figma.
  const top = fixed ? fixed.top : f.y;
  const next: LogoText = { ...t, wrap: Math.max(t.size * 0.5, width), boxH: fixed ? Math.max(1, fixed.height) : t.boxH };
  const probe = layoutText(font, next, [0, 0]);
  const x = t.align === 'center' ? left + next.wrap! / 2 - probe.width / 2 : t.align === 'right' ? left + next.wrap! - probe.width : left;
  const lay = layoutText(font, next, [x, top]);
  if (!lay.d) return source;
  const edits: TextEdit[] = [setAttrEdit(node, 'd', lay.d)];
  for (const [k, v] of Object.entries(notes(next, [x, top], lay.width, lay.ink, lay.height))) edits.push(setAttrEdit(node, k, v));
  return applyEdits(source, edits);
}

/** Create outlines: the text stays as drawn, but is a plain path from now on. */
export function outlineText(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const edits = ids
    .map((id) => doc.nodes[id])
    .filter((n) => textOf(n))
    .flatMap((n) => ALL_ATTRS.map((a) => removeAttrEdit(source, n, a)))
    .filter((e): e is TextEdit => e !== null);
  return edits.length ? applyEdits(source, edits) : source;
}
