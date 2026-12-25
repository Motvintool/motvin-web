import type { Font } from 'opentype.js';
import type { EditResult } from './edit';
import { fmt, parsePath, pathBounds, serializePath, type Point } from './pathData';
import { appendToRootEdit, applyEdits, attr, escapeAttr, parseSvg, removeAttrEdit, setAttrEdit, type SvgNode, type TextEdit } from './svgDoc';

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
};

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
    else return fontBytes(LOGO_FONTS[0].id, read);
    bytes.set(id, p);
    p.catch(() => bytes.delete(id));
  }
  return p;
}

/** One font, loaded once. `read` gets a file's bytes (the browser fetches it; tests read it from disk). */
export function loadFont(id: string, read?: (file: string) => Promise<ArrayBuffer>): Promise<Font> {
  let p = loaded.get(id);
  if (!p) {
    p = fontBytes(id, read).then(parseFont);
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

/** Draws the text in a box whose top-left is `frame` (`frameWidth` keeps centred or right lines in place). */
export function layoutText(font: Font, t: LogoText, frame: Point): TextLayout {
  const opts = { kerning: true, letterSpacing: t.spacing / 100 };
  const lines = t.text.split('\n');
  const widths = lines.map((l) => (l ? font.getAdvanceWidth(l, t.size, opts) : 0));
  const width = Math.max(0, ...widths);
  const { lh, top } = lineMetrics(font, t);
  const height = lh * lines.length;
  const shift = t.align === 'center' ? 0.5 : t.align === 'right' ? 1 : 0;
  const lean = Math.tan((Math.max(-45, Math.min(45, t.slant)) * Math.PI) / 180);
  const bottom = frame[1] + height;
  const fx = (n: number) => Number(n.toFixed(3));
  const map = (p: Point | undefined): Point | undefined => p && [fx(p[0] + (bottom - p[1]) * lean), fx(p[1])];
  const parts: string[] = [];
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    const x = frame[0] + (width - widths[i]) * shift;
    const d = font.getPath(line, x, frame[1] + top + i * lh, t.size, opts).toPathData(3);
    if (!d) return;
    const segs = parsePath(d).map((s) => ({ ...s, rel: false, end: map(s.end), c1: map(s.c1), c2: map(s.c2) }));
    parts.push(serializePath(segs));
  });
  const d = parts.join(' ');
  const box = d ? pathBounds(parsePath(d)) : null;
  return { d, width, height, ink: box ? [box[0], box[1]] : null };
}

/* ------------------------------------------------------------------ notes */

const encode = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
const decode = (s: string) => s.replace(/\\(n|\\)/g, (_m, c: string) => (c === 'n' ? '\n' : '\\'));
const nums = (v: string | undefined) => (v ?? '').split(/\s+/).map(Number);

function notes(t: LogoText, frame: Point, width: number, ink: Point | null): Record<string, string> {
  return {
    [TEXT_ATTR]: encode(t.text),
    [A.font]: t.font,
    [A.size]: fmt(t.size, 2),
    [A.spacing]: fmt(t.spacing, 2),
    [A.leading]: fmt(t.leading, 2),
    [A.align]: t.align,
    [A.slant]: fmt(t.slant, 2),
    [A.frame]: `${fmt(frame[0], 3)} ${fmt(frame[1], 3)} ${fmt(width, 3)}`,
    [A.ink]: ink ? `${fmt(ink[0], 3)} ${fmt(ink[1], 3)}` : '0 0',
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
  };
}

/** Where the text box is now: its saved box, moved by however far the drawing was moved since. */
export function textFrame(node: SvgNode): { x: number; y: number; width: number } {
  const [fx, fy, fw] = nums(attr(node, A.frame));
  const [ix, iy] = nums(attr(node, A.ink));
  const box = pathBounds(parsePath(attr(node, 'd') ?? ''));
  const [dx, dy] = box && Number.isFinite(ix) && Number.isFinite(iy) ? [box[0] - ix, box[1] - iy] : [0, 0];
  return { x: (Number.isFinite(fx) ? fx : (box?.[0] ?? 0)) + dx, y: (Number.isFinite(fy) ? fy : (box?.[1] ?? 0)) + dy, width: Number.isFinite(fw) ? fw : 0 };
}

/* ------------------------------------------------------------------ edits */

/** Adds text with its box's top-left at `at`, filled with the current colour. */
export function addText(source: string, font: Font, t: LogoText, at: Point): EditResult {
  const doc = parseSvg(source);
  const lay = layoutText(font, t, at);
  if (!lay.d) return { source };
  const extra = Object.entries(notes(t, at, lay.width, lay.ink))
    .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
    .join('');
  const edit = appendToRootEdit(doc, `<path d="${lay.d}" fill="currentColor" stroke="none"${extra} />`);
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
  const probe = layoutText(font, t, [0, 0]);
  const anchor = old.align === 'center' ? f.x + f.width / 2 : old.align === 'right' ? f.x + f.width : f.x;
  const x = t.align === 'center' ? anchor - probe.width / 2 : t.align === 'right' ? anchor - probe.width : anchor;
  const lay = layoutText(font, t, [x, f.y]);
  const edits: TextEdit[] = [];
  const write = lay.d ? notes(t, [x, f.y], lay.width, lay.ink) : { [TEXT_ATTR]: encode(t.text) };
  if (lay.d) edits.push(setAttrEdit(node, 'd', lay.d));
  for (const [k, v] of Object.entries(write)) edits.push(setAttrEdit(node, k, v));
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
