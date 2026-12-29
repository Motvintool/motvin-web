import { commit } from './browserStore';
import { computerFont, computerFonts, plainName } from './computerFonts';
import type { Font, Glyph } from 'opentype.js';
import { transformPathData, type Matrix } from './transform';
import { normalizePath } from './vector';
import type { EditResult } from './edit';
import { fmt, parsePath, pathBounds, serializePath, type Point } from './pathData';
import { parseWebFont, webFontFile } from './fonts';
import { boxKeeper, isLetterColour, isLetterPaint, letterBlend, linkOf, splitColour, TINTS_ATTR, tintsOf, withoutTints, writeTints } from './letterColours';
import { keepFile, shapePath, startAtStyle, variedGlyph } from './fontTables';
import { featureOn, fontFeatures, shape, withFeatures, type ShapeOptions } from './shaping';
import { appendToRootEdit, applyEdits, attr, escapeAttr, NAME_ATTR, parseSvg, removeAttrEdit, setAttrEdit, type SvgNode, type TextEdit } from './svgDoc';

/**
 * Logo type, like Illustrator's: the words are drawn as real paths (so the logo looks the same everywhere, with no font
 * needed), and the text and its settings are kept in `data-mvs-*` notes so they stay editable — on the canvas or in the
 * panel — until Create outlines drops them. Fonts come from /fonts, the web, the computer, or the person's own font
 * files, which are kept in this browser only; every font read goes through this file.
 */

/** `installed`: on this computer (not a file added here). */
export type LogoFont = { id: string; label: string; file?: string; own?: boolean; family?: string; style?: string; installed?: boolean };
export type TextAlign = 'left' | 'center' | 'right' | 'justify';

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
  /** Auto line height: the font's own, whatever `leading` says. */
  autoLead?: boolean;
  /** OpenType features turned on or off (`onum,ss01,-calt`), see shaping.ts. */
  features?: string;
  /** A variable font's place along its axes (`wght:450,opsz:20`), see fontTables.ts. */
  axes?: string;
  /** Figma's vertical trim: the box runs from the first line's capitals to the last line's baseline. */
  trim?: boolean;
  /** A list: every paragraph is an item, unless `items` says which are. */
  list?: TextList;
  /** Paragraphs that differ: each one's mark and level (`b1,n2,-`: a bullet, a number one level in, no list). */
  items?: string;
  /** Extra space between a list's items, in canvas units (`paragraph` is for the other paragraphs). */
  listGap?: number;
  /** The list's marks hang outside the box, so its words line up with the text around it. */
  hangList?: boolean;
  /** Quote marks and punctuation at a line's edge hang outside the box. */
  hangPunct?: boolean;
  /** Paragraph indent: how far in each paragraph's first line starts, in canvas units. */
  indent?: number;
  /** Text that doesn't fit its box ends in "…". */
  truncate?: boolean;
  /** Auto width and Auto height: the most lines to show before the "…". A fixed box cuts where it's full instead. */
  maxLines?: number;
  /** How lines break: as they fill up (none), all about as long, or never leaving one word alone at the end. */
  wrapStyle?: TextWrapStyle;
  /** The underline's (or strikethrough's) look, thickness and distance (canvas units; 0 = the font's own). */
  decoStyle?: DecorationStyle;
  decoThick?: number;
  decoOffset?: number;
  /** An underline breaks where letters cross it, unless turned off. */
  decoSkip?: boolean;
  /** The underline's own colour, `#rrggbb` or `#rrggbbaa` (none: its letters'). */
  decoColor?: string;
  /**
   * Some letters' own paint (see letterColours; '' goes back to the text's). A text's own colour is its layer's
   * fill, so this is only ever set on the way in: `setText` makes it the fill.
   */
  color?: string;
  /** Letters styled on their own, like Figma's mixed text: each run changes some settings from one letter to another. */
  runs?: TextRun[];
};

/** The settings a few letters can have of their own. */
export const RUN_KEYS = ['font', 'size', 'spacing', 'slant', 'textCase', 'decoration', 'features', 'axes', 'color'] as const;
export type RunKey = (typeof RUN_KEYS)[number];
export type RunStyle = Partial<Pick<LogoText, RunKey>>;
export type TextRun = { from: number; to: number } & RunStyle;

export type TextVAlign = 'top' | 'middle' | 'bottom';

export type TextList = 'bullet' | 'number';

export type TextWrapStyle = 'balance' | 'pretty';

export type DecorationStyle = 'dotted' | 'dashed' | 'wavy' | 'double';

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
  runs: 'data-mvs-runs',
  /** The rest of the type settings, only what's set: `trim=1;list=bullet;indent=12`. */
  more: 'data-mvs-more',
  tints: TINTS_ATTR,
};
const ALL_ATTRS = [TEXT_ATTR, ...Object.values(A)];

/* ------------------------------------------------------------------ fonts */

const OWN_DB = 'motvin-studio-fonts';
const OWN_STORE = 'fonts';
const OWN_MAX_BYTES = 8 * 1024 * 1024;
/**
 * A font file someone added, kept in this browser only. `owner`: the Motvin account that added it (missing on fonts from
 * before that was kept: anyone's on this browser).
 */
export type OwnFont = { id: string; label: string; data: ArrayBuffer; owner?: string; family?: string; style?: string };

/*
 * A person's own font is known by its name (`own-n:Poppins%20Bold`), whether it's installed on the computer or added as
 * a file: the Studio file only keeps the name, and any computer that has the font can use it. (Files from before have
 * `own-` and a random id, which only means something where the font was added.)
 */
const NAMED = 'own-n:';
export const isOwnFont = (id: string) => id.startsWith('own-');
export const ownFontId = (name: string) => NAMED + encodeURIComponent(name.slice(0, 120));
/** The name in an own font's id, or null when it's an old one. */
export function ownFontName(id: string): string | null {
  if (!id.startsWith(NAMED)) return null;
  try {
    return decodeURIComponent(id.slice(NAMED.length));
  } catch {
    return id.slice(NAMED.length);
  }
}

/** A text needs a font this computer doesn't have. */
export class MissingFontError extends Error {
  constructor(id: string) {
    const name = ownFontName(id);
    super(name ? `Add the font ${name} to edit this text` : 'Add this text’s font to edit it');
  }
}
/** What to say when a font didn't load. */
export const fontProblem = (e: unknown) => (e instanceof MissingFontError ? e.message : 'Could not load that font');

let fontOwner: string | null = null;
/** Whose fonts these are: each account sees its own. */
export function setFontOwner(owner: string) {
  fontOwner = owner;
}
const isMine = (f: OwnFont) => !f.owner || !fontOwner || f.owner === fontOwner;
/** Where a font is kept: two accounts on one browser may each add the same one. */
const keyOf = (id: string) => (id.startsWith(NAMED) && fontOwner ? `${id}@${fontOwner}` : id);

function ownDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser can’t keep fonts.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OWN_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(OWN_STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function ownTx<T>(run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return ownDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = run(db.transaction(OWN_STORE, 'readonly').objectStore(OWN_STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}
const ownWrite = async (run: (store: IDBObjectStore) => void) => commit(await ownDb(), OWN_STORE, run);

/** This account's added fonts in this browser. */
export async function addedFonts(): Promise<OwnFont[]> {
  if (typeof indexedDB === 'undefined') return [];
  const all = await ownTx<OwnFont[]>((s) => s.getAll() as IDBRequest<OwnFont[]>);
  return all.filter(isMine).map((f) => (f.id.startsWith(NAMED) ? { ...f, id: f.id.split('@')[0] } : f));
}
/** Puts fonts in this browser, or takes them out. */
export async function changeFonts(put: OwnFont[], drop: string[]): Promise<void> {
  if (!put.length && !drop.length) return;
  await ownWrite((s) => {
    put.forEach((f) => s.put({ ...f, id: keyOf(f.id), ...(fontOwner ? { owner: fontOwner } : {}) }));
    drop.forEach((id) => s.delete(keyOf(id)));
  });
  await fontsCame([...put.map((f) => f.id), ...drop]);
}
/** Fonts came or went: what was read of these is read again, and everything showing fonts is told. */
export async function fontsCame(ids: string[] = []) {
  for (const id of ids) for (const map of [loaded, bytes, ready, faces]) map.delete(id);
  await listFonts();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(FONTS_CAME));
}
export const FONTS_CAME = 'mvs-fonts';

/** Every font to pick from: ours, the ones added in this browser, then this computer's (where that's allowed). */
export async function listFonts(): Promise<LogoFont[]> {
  const [added, computer] = await Promise.all([addedFonts().catch(() => [] as OwnFont[]), computerFonts().catch(() => [])]);
  const has = new Set(added.map((f) => f.id));
  mine = [
    ...added.map((f): LogoFont => ({ id: f.id, label: f.label, own: true, family: f.family, style: f.style })),
    ...computer
      .map((f): LogoFont => ({ id: ownFontId(f.name), label: f.name, own: true, family: f.family, style: f.style, installed: true }))
      .filter((f) => !has.has(f.id)),
  ];
  return [...LOGO_FONTS, ...mine];
}

/** The fonts these ids ask for that this computer doesn't have (`name` is null for an old id). */
export async function missingFonts(ids: string[]): Promise<{ id: string; name: string | null }[]> {
  const own = ids.filter(isOwnFont);
  if (!own.length) return [];
  await listFonts();
  return own.filter((id) => !ownFont(id)).map((id) => ({ id, name: ownFontName(id) }));
}
/** One of the person's fonts by its id, however its name is written ("Poppins-Bold" for "Poppins Bold"). */
export const ownFont = (id: string) => mine.find((f) => f.id === id) ?? (ownFontName(id) ? mine.find((f) => plainName(f.label) === plainName(ownFontName(id)!)) : undefined);

/** Own fonts named in artboards' markup: a text's, and single letters'. */
export function ownFontsIn(source: string): string[] {
  if (!source.includes('own-')) return [];
  return [...new Set([...source.matchAll(/(?:data-mvs-font="|font=)(own-[^";|]+)/g)].map((m) => m[1].replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')))];
}

let mine: LogoFont[] = [];
/** The person's own fonts (added, and on this computer), as last listed. */
export const ownFonts = (): LogoFont[] => mine;

async function parseFont(buf: ArrayBuffer): Promise<Font> {
  const ot = await import('opentype.js');
  const font = (ot.default ?? ot).parse(buf);
  keepFile(font, buf);
  return font;
}

/**
 * Adds a font file (.otf, .ttf, .woff) the person has, after checking it really is a font. `wanted`: missing fonts it may
 * be one of (it then takes that one's id; for an old id, which has no name to go by, the person's word is taken).
 */
export async function addFontFile(file: File, wanted: string[] = []): Promise<LogoFont> {
  if (file.size > OWN_MAX_BYTES) throw new Error('That font file is over 8 MB.');
  if (!/\.(otf|ttf|woff)$/i.test(file.name)) throw new Error('Use an .otf, .ttf or .woff font file.');
  const data = await file.arrayBuffer();
  const font = await parseFont(data).catch(() => null);
  if (!font || !font.unitsPerEm) throw new Error('That file isn’t a font this editor can read.');
  const names = font.names as unknown as Record<string, Record<string, string> | undefined>;
  const name = (key: string) => names[key]?.en ?? Object.values(names[key] ?? {})[0];
  const label = (name('fullName') || file.name.replace(/\.[^.]+$/, '')).slice(0, 120);
  const id =
    wanted.find((w) => ownFontName(w) && plainName(ownFontName(w)!) === plainName(label)) ??
    (wanted.length === 1 && !ownFontName(wanted[0]) ? wanted[0] : ownFontId(label));
  const family = name('preferredFamily') || name('fontFamily');
  const style = name('preferredSubfamily') || name('fontSubfamily');
  await changeFonts([{ id, label, data, family, style }], []);
  return { id, label, own: true, family, style };
}

/** Takes a font someone added out of this browser. */
export async function removeFont(id: string): Promise<void> {
  if (isOwnFont(id)) await changeFonts([], [id]);
}

const loaded = new Map<string, Promise<Font>>();
const bytes = new Map<string, Promise<ArrayBuffer>>();

/** An own font: the file added here, else the one on this computer. */
async function ownBytes(id: string): Promise<ArrayBuffer> {
  const at = keyOf(ownFont(id)?.id ?? id);
  const added = await ownTx<OwnFont | undefined>((s) => s.get(at) as IDBRequest<OwnFont | undefined>).catch(() => undefined);
  styleOf.delete(id);
  if (added) return added.data;
  const name = ownFontName(id);
  const found = name === null ? null : await computerFont(name);
  if (!found) throw new MissingFontError(id);
  styleOf.set(id, found.font.style);
  return found.data;
}
/** The style an installed font was read for: a variable font's file is the same for all of its styles. */
const styleOf = new Map<string, string>();

function fontBytes(id: string, read?: (file: string) => Promise<ArrayBuffer>): Promise<ArrayBuffer> {
  let p = bytes.get(id);
  if (!p) {
    const ours = LOGO_FONTS.find((f) => f.id === id);
    if (ours?.file) p = (read ?? ((file: string) => fetch(file).then((r) => r.arrayBuffer())))(ours.file);
    else if (isOwnFont(id)) p = ownBytes(id);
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
        if (styleOf.has(id)) startAtStyle(f, styleOf.get(id)!);
        ready.set(id, f);
        return f;
      });
    loaded.set(id, p);
    p.catch(() => loaded.delete(id));
  }
  return p;
}

/**
 * Every font a text uses, loaded; gives its main one. A letter's web font that can't load falls back to the main one; a
 * font missing on this computer stops it (`MissingFontError`), so no letter ever changes its look unasked.
 */
export async function loadTextFonts(t: Pick<LogoText, 'font' | 'runs'>, read?: (file: string) => Promise<ArrayBuffer>): Promise<Font> {
  const own = [...new Set((t.runs ?? []).map((x) => x.font).filter((f): f is string => !!f && f !== t.font))];
  const [main] = await Promise.all([loadFont(t.font, read), ...own.map((f) => loadFont(f, read).catch((e) => (isOwnFont(f) ? Promise.reject(e) : null)))]); // prettier-ignore
  return main;
}

/** The text's font when it can be drawn right now: loaded, with every own font its letters use. */
export function textFontNow(t: Pick<LogoText, 'font' | 'runs'>): Font | null {
  return (t.runs ?? []).every((r) => !r.font || !isOwnFont(r.font) || ready.has(r.font)) ? fontNow(t.font) : null;
}

const faces = new Map<string, Promise<string>>();

/** The font as a CSS family for typing on the canvas (the same file, so the caret lines up with the drawing). */
export function fontFamily(id: string): Promise<string> {
  let p = faces.get(id);
  if (!p) {
    const family = `mvs-font-${id.replace(/[^\w-]/g, (c) => `_${c.charCodeAt(0).toString(16)}`)}`;
    const add = async (src: string | ArrayBuffer) => {
      const face = new FontFace(family, src);
      await face.load();
      document.fonts.add(face);
      return family;
    };
    const fromFile = () => fontBytes(id).then((buf) => add(buf.slice(0)));
    // (An installed one is asked for by its name: a list of hundreds reads no files.)
    p = ownFont(id)?.installed ? add(`local(${JSON.stringify(ownFont(id)!.label)})`).catch(fromFile) : fromFile();
    faces.set(id, p);
    p.catch(() => faces.delete(id));
  }
  return p;
}

/* ----------------------------------------------------------------- layout */

/** `tints`: which of its outlines are in another colour (see letterColours). */
export type TextLayout = { d: string; width: number; height: number; ink: Point | null; tints: string };

/** The lines' metrics, like a browser lays them out: half the extra line height above each line. */
export function lineMetrics(font: Font, t: Pick<LogoText, 'size' | 'leading' | 'autoLead'>) {
  const scale = t.size / font.unitsPerEm;
  const asc = font.ascender * scale;
  const desc = -font.descender * scale;
  const gap = Math.max(0, (font.tables as { hhea?: { lineGap?: number } }).hhea?.lineGap ?? 0) * scale;
  const lh = t.autoLead ? asc + desc + gap : (t.size * t.leading) / 100;
  return { asc, lh, top: (lh - (asc + desc)) / 2 + asc };
}

/** A glyph on a line: where it starts, the letter it stands for, and its size. */
type Placed = { glyph: Glyph; x: number; size: number; at: number; /** Raised off the line (a made superscript). */ up?: number };

/** A stretch of letters in one style on a line: its letters (from the line's start) and how wide it is. */
type Piece = {
  style: LogoText;
  font: Font;
  size: number;
  from: number;
  to: number;
  x: number;
  width: number;
  glyphs: Placed[];
  /** Where each of its letters starts, and its end. */
  xs: number[];
};

/** Something drawn on a line that isn't in the words: a list's mark, or the "…" where text is cut off. */
type Mark = { style: LogoText; font: Font; glyphs: Placed[]; /** The letter whose colour it takes. */ of: number };

/** A line of text: which letters it shows (`from` to `to`), and up to where the caret stays on it (`stop`). */
type Line = {
  from: number;
  to: number;
  stop: number;
  last: boolean;
  pieces: Piece[];
  marks: Mark[];
  width: number;
  x: number;
  top: number;
  height: number;
  base: number;
};

const shapeOpts = (t: LogoText, smallCaps = false): ShapeOptions => ({ features: t.features, axes: t.axes, liga: t.liga, kern: t.kern, smallCaps });

/** How far one glyph goes: its advance and the letter spacing. */
const stepOf = (font: Font, t: LogoText, size: number, g: { advance: number }) => (g.advance * size) / font.unitsPerEm + (t.spacing / 100) * size;

/** Some words in one style, on their own (a list's number, the "…"): their glyphs from `x`, and how wide they are. */
function wordsOf(font: Font, t: LogoText, words: string, x = 0): { glyphs: Placed[]; width: number } {
  let at = x;
  const glyphs = shape(font, words, shapeOpts(t)).map((g): Placed => {
    const placed = { glyph: g.glyph, x: at, size: t.size, at: 0 };
    at += stepOf(font, t, t.size, g);
    return placed;
  });
  return { glyphs, width: at - x };
}

/** Every letter as it's drawn (its capitals), whether it's a small capital, and the style it has. */
function letters(font: Font, t: LogoText) {
  const styles: { style: LogoText; font: Font }[] = [{ style: t, font }];
  const which = new Array<number>(t.text.length).fill(0);
  for (const run of t.runs ?? []) {
    // Colour changes nothing about how letters sit together (kerning, joined pairs), so it doesn't part them.
    const { from, to, ...own } = run;
    const style = { ...t, ...own, color: undefined };
    let s = styles.findIndex((x) => RUN_KEYS.every((k) => x.style[k] === style[k]));
    if (s < 0) s = styles.push({ style, font: style.font === t.font ? font : (fontNow(style.font) ?? font) }) - 1;
    for (let i = Math.max(0, from); i < Math.min(to, which.length); i++) which[i] = s;
  }
  const shown: string[] = [];
  const small: boolean[] = [];
  let before = ' ';
  for (const ch of t.text) {
    const c = styles[which[shown.length]].style.textCase;
    const low = /\p{Ll}/u.test(ch);
    let out = ch;
    // The font's own small capitals when it has them; else capitals drawn smaller.
    const own = c === 'small' && fontFeatures(styles[which[shown.length]].font).has('smcp');
    if (c === 'upper' || (c === 'small' && !own)) out = ch.toUpperCase();
    else if (c === 'lower') out = ch.toLowerCase();
    else if (c === 'title') out = /\s/.test(before) ? ch.toUpperCase() : ch.toLowerCase();
    shown.push(out);
    small.push(c === 'small' && low && !own);
    // A letter that takes two places in the text (an emoji, say): the second one draws nothing of its own.
    if (ch.length > 1) {
      shown.push('');
      small.push(c === 'small' && low && !own);
    }
    before = ch;
  }
  return { styles, which, shown, small };
}

const OPENS = /^["'“‘«‹„‚([{]/;
const CLOSES = /["'”’»›.,;:!?…\-–—)\]}]$/;

/** The text laid out: its lines, their pieces and where everything sits, from (0, 0). */
function arrange(font: Font, t0: LogoText): { lines: Line[]; width: number; height: number; drop: number } {
  // On a path it's one line of words: lists, indents and boxes are for paragraphs.
  const t: LogoText = t0.onPath
    ? { ...t0, text: t0.text.replace(/\n/g, ' '), list: undefined, items: undefined, indent: 0, truncate: false, trim: false, hangPunct: false, paragraph: 0 }
    : t0;
  const text = t.text;
  const { styles, which, shown, small } = letters(font, t);
  /** The pieces of a stretch of letters, one after another. */
  const piecesOf = (from: number, to: number): { pieces: Piece[]; width: number } => {
    const pieces: Piece[] = [];
    let x = 0;
    for (let a = from; a < to;) {
      let b = a + 1;
      while (b < to && which[b] === which[a] && small[b] === small[a]) b++;
      const { style, font: f } = styles[which[a]];
      // Superscript or subscript the font has no letters for: its own, smaller and off the line, like Figma's.
      const made = madePosition(f, style, shown.slice(a, b).join(''));
      const size = (small[a] ? style.size * 0.76 : style.size) * (made ? 0.6 : 1);
      const up = made ? made * style.size : 0;
      // Which letter each drawn one comes from (a "ß" in capitals is two).
      const owner: number[] = [];
      for (let k = a; k < b; k++) for (let c = 0; c < shown[k].length; c++) owner.push(k);
      const start = x;
      const xs = new Array<number>(b - a + 1).fill(NaN);
      xs[0] = start;
      const glyphs = shape(f, shown.slice(a, b).join(''), shapeOpts(style, style.textCase === 'small' && !small[a])).map((g): Placed => {
        const placed: Placed = { glyph: g.glyph, x, size, at: owner[g.at] ?? a, ...(up ? { up } : {}) };
        const wide = stepOf(f, style, size, g);
        // A joined pair (fi) has its letters share it evenly, for the caret.
        const end = (owner[g.at + g.len - 1] ?? placed.at) + 1;
        for (let k = placed.at; k < end; k++) xs[k + 1 - a] = x + (wide * (k + 1 - placed.at)) / (end - placed.at);
        x += wide;
        return placed;
      });
      for (let k = 1; k < xs.length; k++) if (Number.isNaN(xs[k])) xs[k] = xs[k - 1];
      pieces.push({ style, font: f, size, from: a, to: b, x: start, width: x - start, glyphs, xs });
      a = b;
    }
    return { pieces, width: x };
  };
  const wide = (from: number, to: number) => piecesOf(from, to).width;
  const trimEnd = (from: number, to: number) => {
    let e = to;
    while (e > from && /\s/.test(text[e - 1])) e--;
    return e;
  };
  /** The style at a letter (a line with none has the one it would start with). */
  const lookAt = (i: number) => styles[which[Math.min(i, which.length - 1)] ?? 0];
  const paragraphs = text.split('\n');
  // A list: each paragraph's mark, in the room before its words (outside the box when the marks hang).
  const items = listItems(t);
  const labels = listLabels(items);
  const labelRoom = items.some(Boolean) ? Math.max(t.size * 1.5, ...labels.map((l) => (l ? wordsOf(font, t, l).width + t.size * 0.4 : 0))) : 0;
  /** How far in a paragraph's lines start: a list item's level. */
  const insetFor = (para: number) => (items[para] ? labelRoom * (items[para].level - (t.hangList ? 1 : 0)) : 0);
  /** Its first line: the paragraph indent too, which Figma has for text on the left only. */
  const firstFor = (para: number) => (items[para] ? insetFor(para) : t.align === 'left' ? Math.max(0, t.indent ?? 0) : 0);
  const wrap = t.onPath ? 0 : Math.max(0, t.wrap ?? 0);
  type Cut = { from: number; to: number; stop: number; last: boolean; para: number; first: boolean };
  /** A paragraph's lines, broken to fit `room`. */
  const breakAt = (at: number, para: string, room: number, index: number): Omit<Cut, 'para' | 'first'>[] => {
    const cuts: Omit<Cut, 'para' | 'first'>[] = [];
    const end = at + para.length;
    if (!wrap) return [{ from: at, to: end, stop: end, last: true }];
    let from = at;
    let to = at;
    const free = () => Math.max(1, room - (cuts.length ? insetFor(index) : firstFor(index)));
    const push = (stop: number, next: number) => {
      cuts.push({ from, to: trimEnd(from, stop), stop: next, last: false });
      from = next;
    };
    for (const word of para.split(/(\s+)/)) {
      const next = to + word.length;
      if (text.slice(from, to).trim() && word.trim() && wide(from, next) > free()) push(to, to);
      // A word wider than the box breaks between its letters, like Figma.
      while (word.trim() && next - from > 1 && wide(from, next) > free()) {
        let k = from + 1;
        while (k + 1 < next && wide(from, k + 1) <= free()) k++;
        push(k, k);
      }
      to = next;
    }
    cuts.push({ from, to: trimEnd(from, end), stop: end, last: true });
    return cuts;
  };
  const cuts: Cut[] = [];
  let at = 0;
  paragraphs.forEach((para, i) => {
    let mine = breakAt(at, para, wrap, i);
    const lonely = (l: typeof mine) => !/\s/.test(text.slice(l[l.length - 1].from, l[l.length - 1].to).trim());
    if (wrap && mine.length > 1 && (t.wrapStyle === 'balance' || (t.wrapStyle === 'pretty' && lonely(mine)))) {
      // The narrowest box that takes no more lines makes them about even; to save the last word from being alone, the
      // widest one that does.
      let [lo, hi] = [wrap * 0.4, wrap];
      for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) / 2;
        const tried = breakAt(at, para, mid, i);
        const fits = tried.length <= mine.length;
        if (t.wrapStyle === 'balance') {
          if (fits) hi = mid;
          else lo = mid;
        } else if (!fits) lo = mid;
        else if (lonely(tried)) hi = mid;
        else {
          mine = tried;
          break;
        }
      }
      if (t.wrapStyle === 'balance') mine = breakAt(at, para, hi, i);
    }
    mine.forEach((c, k) => cuts.push({ ...c, para: i, first: k === 0 }));
    at += para.length + 1;
  });
  // Each line's top: paragraph spacing adds space after every paragraph but the last, like Figma's.
  const gap = t.onPath ? 0 : Math.max(0, t.paragraph ?? 0);
  const listGap = Math.max(0, t.listGap ?? 0);
  let y = 0;
  let lines = cuts.map((c, i): Line => {
    const { pieces, width } = piecesOf(c.from, c.to);
    // The tallest letters set the line: as far over and under the baseline as any of them needs.
    const looks = pieces.length ? pieces : [lookAt(c.from)];
    let over = -Infinity;
    let under = -Infinity;
    for (const p of looks) {
      const m = lineMetrics(p.font, p.style);
      over = Math.max(over, m.top);
      under = Math.max(under, m.lh - m.top);
    }
    const line: Line = { from: c.from, to: c.to, stop: c.stop, last: c.last, pieces, marks: [], width, x: 0, top: y, height: over + under, base: y + over };
    if (c.first && labels[c.para]) {
      const look = lookAt(c.from);
      const words = wordsOf(look.font, look.style, labels[c.para]);
      // Bullets sit in the middle of their room, numbers up against the words.
      const lead = items[c.para]!.kind === 'number' ? labelRoom - words.width - t.size * 0.35 : (labelRoom - words.width) / 2;
      line.marks.push({ ...look, of: c.from, glyphs: words.glyphs.map((g) => ({ ...g, x: g.x + lead - labelRoom })) });
    }
    y += line.height;
    if (c.last && i < cuts.length - 1) y += items[c.para] && items[c.para + 1] ? listGap : gap;
    return line;
  });
  // Cut off with "…": after so many lines, or where a fixed box is full.
  if (t.truncate && lines.length) {
    const fits = lines.filter((l) => l.top + l.height <= (t.boxH || Infinity) + 0.01).length;
    const most = Math.max(1, wrap && t.boxH ? fits : t.maxLines || Infinity);
    if (lines.length > most) {
      lines = lines.slice(0, most);
      const l = lines[most - 1];
      const cut = cuts[most - 1];
      const room = wrap ? wrap - (cut.first ? firstFor(cut.para) : insetFor(cut.para)) : Infinity;
      let to = l.to;
      let look = lookAt(Math.max(l.from, to - 1));
      const dots = () => wordsOf(look.font, look.style, look.font.charToGlyphIndex('…') ? '…' : '...');
      while (to > l.from && wide(l.from, to) + dots().width > room) {
        to = trimEnd(l.from, to - 1);
        look = lookAt(Math.max(l.from, to - 1));
      }
      const { pieces, width } = piecesOf(l.from, to);
      const end = dots();
      l.marks.push({ ...look, of: Math.max(l.from, to - 1), glyphs: end.glyphs.map((g) => ({ ...g, x: g.x + width })) });
      Object.assign(l, { to, pieces, width: width + end.width, last: true });
      y = l.top + l.height;
    }
  }
  // Vertical trim: the space over the first line's capitals and under the last baseline goes.
  if (t.trim && lines.length) {
    const [a, z] = [lines[0], lines[lines.length - 1]];
    const looks = a.pieces.length ? a.pieces : [lookAt(a.from)];
    const over = a.base - a.top - Math.max(...looks.map((p) => capHeight(p.font) * p.style.size));
    y -= over + (z.top + z.height - z.base);
    for (const l of lines) [l.top, l.base] = [l.top - over, l.base - over];
  }
  const insetOf = (i: number) => (cuts[i].first ? firstFor(cuts[i].para) : insetFor(cuts[i].para));
  const width = Math.max(0, ...lines.map((l, i) => l.width + insetOf(i)), wrap);
  const shift = t.align === 'center' ? 0.5 : t.align === 'right' ? 1 : 0;
  lines.forEach((l, i) => {
    const room = wrap - insetOf(i);
    // Justified: the spaces widen until the line fills the box, but for a paragraph's last line.
    if (t.align === 'justify' && wrap && !l.last && l.width < room) {
      const spaces = (text.slice(l.from, l.to).match(/ /g) ?? []).length;
      if (spaces) {
        const more = (room - l.width) / spaces;
        /** How much wider the line got before a letter. */
        const grown: number[] = [0];
        for (let k = l.from; k < l.to; k++) grown.push(grown[k - l.from] + (text[k] === ' ' ? more : 0));
        for (const p of l.pieces) {
          p.x += grown[p.from - l.from];
          p.width += grown[p.to - l.from] - grown[p.from - l.from];
          for (const g of p.glyphs) g.x += grown[g.at - l.from];
          p.xs = p.xs.map((x, k) => x + grown[p.from + k - l.from]);
        }
        l.width = room;
      }
    }
    l.x = (width - l.width - insetOf(i)) * shift + insetOf(i);
    // Hanging punctuation: a quote that opens the line, or a stop that ends it, sits outside the edge it's aligned to.
    const words = text.slice(l.from, l.to);
    const xs = l.pieces.flatMap((p, k) => (k ? p.xs.slice(1) : p.xs));
    if (t.hangPunct && words && (shift === 0 || t.align === 'justify') && OPENS.test(words)) l.x -= xs[1];
    if (t.hangPunct && words && shift === 1 && CLOSES.test(words) && xs.length > 1) l.x += xs[xs.length - 1] - xs[xs.length - 2];
  });
  // A fixed-size box: the words sit at its top, middle or bottom.
  const room = wrap && t.boxH ? t.boxH - y : 0;
  const drop = room > 0 ? room * (t.valign === 'middle' ? 0.5 : t.valign === 'bottom' ? 1 : 0) : 0;
  return { lines, width, height: y, drop };
}

/** How far a made superscript (or subscript, under the line) sits off the line as a share of the size; 0 when the font has its own. */
function madePosition(font: Font, style: LogoText, words: string): number {
  const want = featureOn(style.features, 'sups') ? 'sups' : featureOn(style.features, 'subs') ? 'subs' : null;
  if (!want) return 0;
  if (fontFeatures(font).has(want)) {
    // One letter the font has no small one for, and they're all made, so they match.
    const plain = shape(font, words, { features: withFeatures(style.features, { [want]: null }), axes: style.axes, liga: false });
    const own = shape(font, words, { features: style.features, axes: style.axes, liga: false });
    if (own.length !== plain.length || own.every((g, i) => g.glyph.index !== plain[i].glyph.index || !/\S/.test(words[plain[i].at] ?? ''))) return 0;
  }
  return want === 'sups' ? 0.35 : -0.15;
}

/** A font's capital height, as a share of the text's size. */
function capHeight(font: Font): number {
  const os2 = (font.tables as { os2?: { sCapHeight?: number } }).os2;
  return (os2?.sCapHeight || font.charToGlyph('H').getBoundingBox().y2 || font.ascender * 0.75) / font.unitsPerEm;
}

/** A line as the caret sees it: its place, its baseline, and where each letter starts (one more for the end). */
export type CaretLine = { from: number; to: number; stop: number; top: number; height: number; base: number; x: number; width: number; xs: number[] };

/** Where every letter of a text sits, for typing on the canvas and the line under picked words. `at` is its box's top-left. */
export function caretLines(font: Font, t: LogoText, at: Point): CaretLine[] {
  if (t.onPath) return [];
  const { lines, drop } = arrange(font, t);
  return lines.map((l) => {
    const left = at[0] + l.x;
    const xs = [left];
    for (const p of l.pieces) for (let k = 1; k < p.xs.length; k++) xs[p.from + k - l.from] = left + p.xs[k];
    // Spaces past the line's last word: the caret goes on over them. (Words hidden behind a "…" keep it at the end.)
    if (l.stop > l.to) {
      const end = xs[l.to - l.from] ?? left;
      const over = /\S/.test(t.text.slice(l.to, l.stop)) ? null : arrange(font, { ...t, wrap: 0, list: undefined, items: undefined, indent: 0, align: 'left' });
      const rest = over?.lines.find((o) => o.from <= l.to && o.to >= l.stop);
      const own = rest ? rest.pieces.flatMap((p) => p.xs.map((x, k) => [p.from + k, x] as const)) : [];
      const xAt = new Map(own);
      for (let k = l.to + 1; k <= l.stop; k++) xs[k - l.from] = end + ((xAt.get(k) ?? 0) - (xAt.get(l.to) ?? 0));
    }
    return { from: l.from, to: l.to, stop: l.stop, top: at[1] + drop + l.top, height: l.height, base: at[1] + drop + l.base, x: left, width: l.width, xs };
  });
}

/* ------------------------------------------------------- letters of their own */

/** Runs in order, side by side, with nothing said twice; what every letter shares becomes the text's own setting. */
function tidyRuns(t: LogoText, looks: RunStyle[]): LogoText {
  // '' is the text's own colour: no colour of a letter's own.
  if (looks.some((l) => l.color === '')) looks = looks.map((l) => (l.color === '' ? { ...l, color: undefined } : l));
  if (t.color === '') t = { ...t, color: undefined };
  const next: LogoText = { ...t };
  if (looks.length)
    for (const k of RUN_KEYS) {
      const v = looks[0][k] ?? t[k];
      if (looks.every((l) => (l[k] ?? t[k]) === v)) (next as Record<RunKey, unknown>)[k] = v;
    }
  const runs: TextRun[] = [];
  looks.forEach((l, i) => {
    const own: RunStyle = {};
    for (const k of RUN_KEYS) {
      const v = l[k] ?? t[k];
      if (v !== undefined && v !== next[k]) (own as Record<RunKey, unknown>)[k] = v;
    }
    if (!Object.keys(own).length) return;
    const last = runs[runs.length - 1];
    if (last && last.to === i && RUN_KEYS.every((k) => last[k] === own[k])) last.to = i + 1;
    else runs.push({ from: i, to: i + 1, ...own });
  });
  next.runs = runs.length ? runs : undefined;
  return next;
}

/** Each letter's own settings. */
function looksOf(t: LogoText): RunStyle[] {
  const looks: RunStyle[] = Array.from({ length: t.text.length }, () => ({}));
  for (const { from, to, ...own } of t.runs ?? []) for (let i = Math.max(0, from); i < Math.min(to, looks.length); i++) looks[i] = own;
  return looks;
}

/** Styles some of the letters (`from` up to `to`), or all of them when that's the whole text. */
export function styleLetters(t: LogoText, from: number, to: number, patch: RunStyle): LogoText {
  if (from <= 0 && to >= t.text.length)
    return tidyRuns(
      { ...t, ...patch },
      looksOf(t).map((l) => ({ ...l, ...patch })),
    );
  return tidyRuns(
    t,
    looksOf(t).map((l, i) => (i >= from && i < to ? { ...l, ...patch } : l)),
  );
}

/** The settings of the letters from `from` up to `to` (at a caret: of the letter before it), and which ones differ. */
export function lettersStyle(t: LogoText, from: number, to: number): { style: RunStyle; mixed: Set<RunKey> } {
  const looks = looksOf(t);
  const part = to > from ? looks.slice(from, to) : looks.slice(Math.max(0, from - 1), Math.max(1, from));
  const style: RunStyle = {};
  const mixed = new Set<RunKey>();
  for (const k of RUN_KEYS) {
    const all = (part.length ? part : [{} as RunStyle]).map((l) => l[k] ?? t[k]);
    (style as Record<RunKey, unknown>)[k] = all[0];
    if (all.some((v) => v !== all[0])) mixed.add(k);
  }
  return { style, mixed };
}

/* ------------------------------------------------------------------ lists */

/** A paragraph's place in a list: its mark (`plain` keeps the level without one) and how many levels in, from 1. */
export type ListItem = { kind: TextList | 'plain'; level: number } | null;
const LEVELS = 5;

/** Each paragraph's place in a list. */
export function listItems(t: Pick<LogoText, 'text' | 'list' | 'items'>): ListItem[] {
  const own = t.items?.split(',').map((x): ListItem => {
    const kind = ({ b: 'bullet', n: 'number', p: 'plain' } as const)[x[0] as 'b'];
    return kind ? { kind, level: Math.min(LEVELS, Math.max(1, Number(x.slice(1)) || 1)) } : null;
  });
  return t.text.split('\n').map((_p, i) => (own ? (own[i] ?? null) : t.list ? { kind: t.list, level: 1 } : null));
}

/** The text with these places in lists. */
function withItems(t: LogoText, items: ListItem[]): LogoText {
  const list = items.find((x) => x && x.kind !== 'plain')?.kind as TextList | undefined;
  const plain = items.every((x) => (list ? x?.kind === list && x.level === 1 : !x));
  return { ...t, list, items: plain ? undefined : items.map((x) => (x ? `${x.kind[0]}${x.level}` : '-')).join(',') };
}

const letterOf = (n: number): string => (n > 26 ? letterOf(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(97 + ((n - 1) % 26));
const romanOf = (n: number) => {
  let out = '';
  for (const [v, r] of [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ] as const)
    // prettier-ignore
    for (; n >= v; n -= v) out += r;
  return out;
};

/** Each paragraph's mark: a bullet, or its number, which turns to letters and then roman numerals level by level. */
function listLabels(items: ListItem[]): string[] {
  let counts: number[] = [];
  return items.map((x) => {
    if (!x) counts = [];
    if (!x || x.kind === 'plain') return '';
    counts = counts.slice(0, x.level);
    if (x.kind === 'bullet') {
      counts[x.level - 1] = 0;
      return '•';
    }
    const n = (counts[x.level - 1] = (counts[x.level - 1] ?? 0) + 1);
    return `${[String, letterOf, romanOf][(x.level - 1) % 3](n)}.`;
  });
}

/** The paragraphs the letters from `from` to `to` are in: the first one and the last. */
const paragraphsAt = (text: string, from: number, to: number): [number, number] => [
  text.slice(0, from).split('\n').length - 1,
  text.slice(0, Math.max(from, to)).split('\n').length - 1,
];

/** What the paragraphs there are: one kind of list, none, or some of each. */
export function listAt(t: LogoText, from: number, to: number): TextList | 'none' | 'mixed' {
  const [a, z] = paragraphsAt(t.text, from, to);
  const kinds = listItems(t)
    .slice(a, z + 1)
    .map((x) => (x && x.kind !== 'plain' ? x.kind : 'none'));
  return kinds.every((k) => k === kinds[0]) ? (kinds[0] ?? 'none') : 'mixed';
}

/** Makes the paragraphs there a list, or not one. Each keeps its level. */
export function setListAt(t: LogoText, from: number, to: number, kind: TextList | undefined): LogoText {
  const [a, z] = paragraphsAt(t.text, from, to);
  return withItems(
    t,
    listItems(t).map((x, i) => (i < a || i > z ? x : kind ? { kind, level: x?.level ?? 1 } : null)),
  );
}

/** What a key does to the list item it's pressed in. */
export type ListKey =
  /** Tab and Shift-Tab: a level in or out. */
  | { nest: 1 | -1 }
  /** Return on an item with no words: a level out, then out of the list. */
  | { end: true }
  /** Backspace before its words: its mark goes, then its level. */
  | { unmark: true }
  /** "- " or "1. " typed: a list starts, and those letters go. */
  | { start: TextList; cut: number };

/** The text after a list key, or null where the key does what it always does. */
export function listKey(t: LogoText, from: number, to: number, key: ListKey): LogoText | null {
  if (t.onPath) return null;
  const items = listItems(t);
  const [a, z] = paragraphsAt(t.text, from, to);
  const put = (fn: (x: ListItem) => ListItem) =>
    withItems(
      t,
      items.map((x, i) => (i < a || i > z ? x : fn(x))),
    );
  if ('nest' in key) {
    if (!items.slice(a, z + 1).some(Boolean)) return null;
    return put((x) => x && { ...x, level: Math.min(LEVELS, Math.max(1, x.level + key.nest)) });
  }
  if ('start' in key) {
    if (items[a]) return null;
    const at = t.text.lastIndexOf('\n', from - 1) + 1;
    const next = retext(t, t.text.slice(0, at) + t.text.slice(at + key.cut));
    return setListAt(next, at, at, key.start);
  }
  const item = items[a];
  if (!item || from !== to || from !== t.text.lastIndexOf('\n', from - 1) + 1) return null;
  const out = item.level > 1 ? { ...item, level: item.level - 1 } : null;
  if ('unmark' in key) return put(() => (item.kind === 'plain' ? out : { kind: 'plain', level: item.level }));
  if (t.text[from] !== undefined && t.text[from] !== '\n') return null;
  return put(() => out);
}

/** Lists after new words (the same up to `a` and from `b` before the end): a new line is an item like the one it came from. */
function itemsAfter(t: LogoText, text: string, a: number, b: number): LogoText {
  if (!t.items) return t;
  const lines = (s: string) => s.split('\n').length - 1;
  const items = listItems(t);
  const at = lines(t.text.slice(0, a));
  const gone = lines(t.text.slice(a, t.text.length - b));
  const fresh = lines(text.slice(a, text.length - b));
  return withItems(t, [...items.slice(0, at + 1), ...Array.from({ length: fresh }, () => items[at]), ...items.slice(at + 1 + gone)]);
}

/** The text with new words: letters that stay keep their style, and new ones take the style of the letter before them. */
export function retext(t: LogoText, text: string, typed?: RunStyle): LogoText {
  const old = t.text;
  let a = 0;
  while (a < old.length && a < text.length && old[a] === text[a]) a++;
  let b = 0;
  while (b < old.length - a && b < text.length - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
  t = itemsAfter(t, text, a, b);
  if (!t.runs?.length && !typed) return { ...t, text };
  const looks = looksOf(t);
  // Typing over picked letters keeps the first one's style; else the letter before the caret gives it.
  const from = old.length - b > a ? looks[a] : (looks[a - 1] ?? looks[a]);
  const fresh = { ...from, ...typed };
  const next = [...looks.slice(0, a), ...Array.from({ length: text.length - a - b }, () => fresh), ...looks.slice(old.length - b)];
  return next.length ? tidyRuns({ ...t, text }, next) : { ...t, text, ...fresh, runs: undefined };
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
  const { lines, width, height, drop } = arrange(font, t);
  const shift = t.align === 'center' ? 0.5 : t.align === 'right' ? 1 : 0;
  const leanOf = (st: LogoText) => Math.tan((Math.max(-45, Math.min(45, st.slant)) * Math.PI) / 180);
  const rise = ((t.rise ?? 0) / 100) * t.size;
  const fx = (n: number) => Number(n.toFixed(3));
  const parts: string[] = [];
  const own = t.runs?.some((r) => r.color) ? looksOf(t).map((l) => l.color || undefined) : [];
  const inks: (string | undefined)[] = [];
  /** Adds some outlines, in a colour of their own if they have one. */
  const add = (d: string, color: string | undefined) => {
    parts.push(d);
    for (const ch of d) if (ch === 'M') inks.push(color);
  };
  /** A glyph drawn at (x, y): at its place along a variable font's axes, or as the font has it. */
  const draw = (f: Font, st: LogoText, g: Placed, x: number, y: number) => {
    const own = variedGlyph(f, g.glyph.index, st.axes);
    return own ? shapePath(own, x, y, g.size / f.unitsPerEm) : g.glyph.getPath(x, y, g.size).toPathData(3);
  };
  if (t.onPath) {
    // Type on a path: each letter stands on the line where it falls, turned to follow it.
    const tr = tracePath(t.onPath);
    const run = lines[0];
    const start = tr.length * ((t.pathStart ?? 0) / 100) + (tr.length - (run?.width ?? 0)) * shift;
    for (const p of run?.pieces ?? []) {
      const lean = leanOf(p.style);
      for (const g of p.glyphs) {
        const adv = ((variedGlyph(p.font, g.glyph.index, p.style.axes)?.advance ?? g.glyph.advanceWidth ?? 0) * g.size) / p.font.unitsPerEm;
        const mid = start + g.x + adv / 2;
        if (mid < 0 || mid > tr.length) continue;
        const { at, angle } = pointAlong(tr, mid);
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        const d = draw(p.font, p.style, g, -adv / 2, -rise - (g.up ?? 0));
        if (!d) continue;
        const map = (q: Point | undefined): Point | undefined => {
          if (!q) return q;
          const x = q[0] + (0 - q[1]) * lean;
          return [fx(at[0] + x * cos - q[1] * sin), fx(at[1] + x * sin + q[1] * cos)];
        };
        add(serializePath(parsePath(d).map((s) => ({ ...s, rel: false, end: map(s.end), c1: map(s.c1), c2: map(s.c2) }))), own[g.at]);
      }
    }
  } else {
    const bottom = frame[1] + height;
    for (const line of lines) {
      const x = frame[0] + line.x;
      const y = frame[1] + drop + line.base - rise;
      const mapper = (st: LogoText) => {
        const lean = leanOf(st);
        return (q: Point | undefined): Point | undefined => q && [fx(q[0] + (bottom - q[1]) * lean), fx(q[1])];
      };
      /** Each glyph's straight outline, for an underline to break round. */
      const drawn = new Map<Placed, string>();
      for (const p of [...line.pieces, ...line.marks]) {
        const map = mapper(p.style);
        for (const g of p.glyphs) {
          const d = draw(p.font, p.style, g, x + g.x, y - (g.up ?? 0));
          if (!d) continue;
          drawn.set(g, d);
          add(serializePath(parsePath(d).map((s) => ({ ...s, rel: false, end: map(s.end), c1: map(s.c1), c2: map(s.c2) }))), own['of' in p ? p.of : g.at]);
        }
      }
      // The underline (or strikethrough) across the words that have one, turned the way the letters wind so it joins them.
      for (let i = 0; i < line.pieces.length; i++) {
        const p = line.pieces[i];
        const st = p.style;
        if (!st.decoration || st.decoration === 'none') continue;
        const under = [...p.glyphs];
        let end = p.x + p.width;
        while (line.pieces[i + 1]?.style === st) {
          const next = line.pieces[++i];
          under.push(...next.glyphs);
          end = next.x + next.width;
        }
        if (end <= p.x) continue;
        const deco = decorationBar(p.font, st, t);
        const map = mapper(st);
        const mid = y - deco.centre;
        // Where letters cross an underline it stops short of them (Figma's skip ink); a line through words never does.
        const cuts =
          st.decoration === 'underline' && t.decoSkip !== false
            ? under.flatMap((g) => crossings(drawn.get(g) ?? '', mid - deco.reach, mid + deco.reach, deco.thick * 0.9))
            : [];
        // It takes its letters' colours, one stretch at a time, or its own.
        const spans: { from: number; color: string | undefined }[] = [{ from: p.x, color: t.decoColor ?? own[p.from] }];
        if (!t.decoColor && own.length) for (const g of under) if (own[g.at] !== spans[spans.length - 1].color) spans.push({ from: g.x, color: own[g.at] });
        spans.forEach((s, k) => {
          for (const ring of decorationRings(t.decoStyle, x + s.from, x + (spans[k + 1]?.from ?? end), mid, deco.thick, cuts)) {
            const pts = (deco.clockwise ? ring : [...ring].reverse()).map((q) => map(q)!);
            add(`M${pts.map((q) => `${fmt(q[0], 3)} ${fmt(q[1], 3)}`).join('L')}Z`, s.color);
          }
        });
      }
    }
  }
  const d = parts.join(' ');
  const box = d ? pathBounds(parsePath(d)) : null;
  return { d, width, height, ink: box ? [box[0], box[1]] : null, tints: writeTints(inks) };
}

/**
 * Where a decoration bar sits for this font and size: its centre above the baseline and its thickness (from the font's
 * own underline and strikeout settings, else Figma-like defaults), and the way the font's outlines wind.
 */
function decorationBar(font: Font, t: LogoText, all: LogoText): { centre: number; thick: number; reach: number; clockwise: boolean } {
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
  // Its own thickness and distance (from the baseline to the line's top) win over the font's.
  if (all.decoThick) thick = all.decoThick;
  else thick = Math.max(thick, t.size * 0.02);
  if (all.decoOffset && t.decoration === 'underline') centre = -all.decoOffset - thick / 2;
  const reach = all.decoStyle === 'wavy' ? thick * 2 : all.decoStyle === 'double' ? thick * 1.5 : thick / 2;
  return { centre, thick, reach, clockwise: area >= 0 };
}

/** The stretches of x where an outline sits between two heights, with `room` left either side. */
function crossings(d: string, top: number, bottom: number, room: number): [number, number][] {
  if (!d) return [];
  const lines: [Point, Point][] = [];
  let cur: Point = [0, 0];
  let start: Point = [0, 0];
  for (const s of normalizePath(d)) {
    if (s.cmd === 'M') cur = start = s.end!;
    else if (s.cmd === 'C') {
      const [a, b, c, e] = [cur, s.c1!, s.c2!, s.end!];
      let last = a;
      for (let i = 1; i <= 8; i++) {
        const [u, v] = [i / 8, 1 - i / 8];
        const at = (k: 0 | 1) => v * v * v * a[k] + 3 * v * v * u * b[k] + 3 * v * u * u * c[k] + u * u * u * e[k];
        const next: Point = [at(0), at(1)];
        lines.push([last, next]);
        last = next;
      }
      cur = e;
    } else {
      const next = s.cmd === 'Z' ? start : s.end!;
      lines.push([cur, next]);
      cur = next;
    }
  }
  const out: [number, number][] = [];
  for (let k = 0; k <= 4; k++) {
    const y = top + ((bottom - top) * (k + 0.01)) / 4.02;
    const xs = lines
      .filter(([a, b]) => a[1] <= y !== b[1] <= y)
      .map(([a, b]) => a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
      .sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i] - room, xs[i + 1] + room]);
  }
  return out;
}

/** An underline's outlines from x0 to x1 round `y`: one bar, or its dots, dashes, waves or two bars, without the `cuts`. */
function decorationRings(style: DecorationStyle | undefined, x0: number, x1: number, y: number, thick: number, cuts: [number, number][]): Point[][] {
  let spans: [number, number][] = [[x0, x1]];
  for (const [a, b] of cuts)
    spans = spans.flatMap(([p, q]): [number, number][] =>
      b <= p || a >= q
        ? [[p, q]]
        : [
            [p, a],
            [b, q],
          ],
    );
  // Slivers between two letters aren't worth a bar.
  spans = spans.filter(([a, b]) => b - a > thick * 0.6);
  const bar = (a: number, b: number, top: number, h: number): Point[] => [
    [a, top],
    [b, top],
    [b, top + h],
    [a, top + h],
  ];
  const whole = (a: number, b: number) => spans.some(([p, q]) => a >= p - 1e-6 && b <= q + 1e-6);
  if (style === 'double') return spans.flatMap(([a, b]) => [bar(a, b, y - thick * 1.5, thick), bar(a, b, y + thick * 0.5, thick)]);
  if (style === 'dotted' || style === 'dashed') {
    const [on, off] = style === 'dotted' ? [thick, thick] : [thick * 3, thick * 2];
    const n = Math.max(1, Math.round((x1 - x0 + off) / (on + off)));
    const step = n > 1 ? (x1 - x0 - on) / (n - 1) : 0;
    return Array.from({ length: n }, (_x, i) => x0 + i * step)
      .filter((a) => whole(a, a + on))
      .map((a) =>
        style === 'dashed'
          ? bar(a, a + on, y - thick / 2, thick)
          : Array.from({ length: 12 }, (_x, k): Point => {
              const r = (k / 12) * Math.PI * 2;
              return [a + thick / 2 + (Math.cos(r) * thick) / 2, y + (Math.sin(r) * thick) / 2];
            }),
      );
  }
  if (style === 'wavy') {
    const [high, long] = [thick * 1.1, thick * 6];
    return spans.map(([a, b]) => {
      const n = Math.max(2, Math.ceil(((b - a) / long) * 16));
      const at = (i: number, side: number): Point => {
        const x = a + ((b - a) * i) / n;
        const turn = ((x - x0) / long) * Math.PI * 2;
        // Its thickness goes across the wave, not straight up.
        const slope = ((high * Math.PI * 2) / long) * Math.cos(turn);
        const len = Math.hypot(slope, 1);
        return [x - (side * thick * slope) / 2 / len, y + Math.sin(turn) * high + (side * thick) / 2 / len];
      };
      return [...Array.from({ length: n + 1 }, (_x, i) => at(i, -1)), ...Array.from({ length: n + 1 }, (_x, i) => at(n - i, 1))];
    });
  }
  return spans.map(([a, b]) => bar(a, b, y - thick / 2, thick));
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

/** Letters' own settings as a note: `0-3;size=40;font=geist|5-9;slant=12`. */
const writeRuns = (runs: TextRun[]) =>
  runs.map((x) => [`${x.from}-${x.to}`, ...RUN_KEYS.filter((k) => x[k] !== undefined).map((k) => `${k}=${x[k]}`)].join(';')).join('|');

function readRuns(note: string | undefined, length: number): TextRun[] | undefined {
  if (!note) return undefined;
  const runs: TextRun[] = [];
  for (const part of note.split('|')) {
    const [span, ...sets] = part.split(';');
    const [from, to] = span.split('-').map(Number);
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= to || from >= length) continue;
    const run: TextRun = { from, to: Math.min(to, length) };
    for (const set of sets) {
      const [k, ...rest] = set.split('=');
      const v = rest.join('=');
      if (k === 'font' && v) run.font = v;
      else if (k === 'size' && Number(v) > 0) run.size = Number(v);
      else if ((k === 'spacing' || k === 'slant') && Number.isFinite(Number(v))) run[k] = Number(v);
      else if ((k === 'features' || k === 'axes') && /^[\w:,.-]*$/.test(v)) run[k] = v;
      else if (k === 'color' && isLetterPaint(v)) run.color = v;
      else if (k === 'textCase') run.textCase = (['none', 'upper', 'lower', 'title', 'small'] as const).find((c) => c === v);
      else if (k === 'decoration') run.decoration = (['none', 'underline', 'strike'] as const).find((c) => c === v);
    }
    runs.push(run);
  }
  return runs.length ? runs : undefined;
}

/** The runs' sizes, grown with the text (the Scale tool, flattening a scaled group). */
export function scaleRuns(note: string, k: number): string {
  return note.replace(/size=([\d.]+)/g, (_m, v: string) => `size=${fmt(Number(v) * k, 2)}`);
}

/** The type settings most texts leave alone, kept together in one note. Lengths grow with the text (`scaleMore`). */
const MORE = {
  autoLead: 'flag',
  features: 'word',
  axes: 'word',
  trim: 'flag',
  list: ['bullet', 'number'],
  items: 'word',
  listGap: 'length',
  hangList: 'flag',
  hangPunct: 'flag',
  indent: 'length',
  truncate: 'flag',
  maxLines: 'count',
  wrapStyle: ['balance', 'pretty'],
  decoStyle: ['dotted', 'dashed', 'wavy', 'double'],
  decoThick: 'length',
  decoOffset: 'length',
  decoSkip: 'off',
  decoColor: 'colour',
} as const satisfies Partial<Record<keyof LogoText, 'colour' | 'flag' | 'word' | 'length' | 'count' | 'off' | readonly string[]>>;
const MORE_KEYS = Object.keys(MORE) as (keyof typeof MORE)[];

function writeMore(t: LogoText): string {
  return MORE_KEYS.map((k) => {
    const [v, kind] = [t[k], MORE[k]];
    if (kind === 'off') return v === false ? `${k}=0` : '';
    if (!v) return '';
    return `${k}=${v === true ? 1 : typeof v === 'number' ? fmt(v, 2) : v}`;
  })
    .filter(Boolean)
    .join(';');
}

function readMore(note: string | undefined): Partial<LogoText> {
  const out: Record<string, unknown> = {};
  for (const part of (note ?? '').split(';')) {
    const at = part.indexOf('=');
    const k = part.slice(0, at) as keyof typeof MORE;
    const v = part.slice(at + 1);
    const kind = MORE[k];
    if (at < 1 || !kind || !v) continue;
    if (kind === 'flag') out[k] = v === '1';
    else if (kind === 'off') out[k] = v !== '0';
    else if (kind === 'word') {
      if (/^[\w:,.-]+$/.test(v)) out[k] = v;
    } else if (kind === 'colour') {
      if (isLetterColour(v)) out[k] = v;
    } else if (kind === 'length' || kind === 'count') {
      if (Number(v) > 0) out[k] = kind === 'count' ? Math.round(Number(v)) : Number(v);
    } else if ((kind as readonly string[]).includes(v)) out[k] = v;
  }
  return out as Partial<LogoText>;
}

/** The lengths in those settings, grown with the text (the Scale tool, flattening a scaled group). */
export function scaleMore(note: string, k: number): string {
  return note.replace(/\b(indent|listGap|decoThick|decoOffset)=([\d.]+)/g, (_m, name: string, v: string) => `${name}=${fmt(Number(v) * k, 2)}`);
}

/** What to write on a text that's drawn again: a note it no longer needs is emptied. */
const fresher = (node: SvgNode, write: Record<string, string>) =>
  Object.fromEntries([...[A.runs, A.more, A.tints].filter((k) => attr(node, k) && !write[k]).map((k) => [k, '']), ...Object.entries(write)]) as Record<
    string,
    string
  >;

function notes(t: LogoText, frame: Point, { width, ink, height, tints }: TextLayout): Record<string, string> {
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
    ...(t.runs?.length ? { [A.runs]: writeRuns(t.runs) } : {}),
    ...(writeMore(t) ? { [A.more]: writeMore(t) } : {}),
    ...(tints ? { [A.tints]: tints } : {}),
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
    align: align === 'center' || align === 'right' || align === 'justify' ? align : 'left',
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
    ...readMore(attr(node, A.more)),
    ...(attr(node, A.runs) ? { runs: readRuns(attr(node, A.runs), decode(text).length) } : {}),
  };
}

/** The angle a turned layer keeps (edit.ts writes it; its letters are drawn turned). */
const TURN = 'data-mvs-rot';

/** A turned text's turn: `m` takes its straight letters and box to where they're drawn, `back` the other way. */
export function textTurn(node: SvgNode): { deg: number; m: Matrix; back: Matrix; transform: string } | null {
  const deg = parseFloat(attr(node, TURN) ?? '') || 0;
  if (Math.abs(deg) < 1e-9 || attr(node, TEXT_ATTR) === undefined) return null;
  const b = pathBounds(parsePath(attr(node, 'd') ?? ''));
  if (!b) return null;
  const [cx, cy] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const about = (a: number): Matrix => {
    const [co, si] = [Math.cos(a), Math.sin(a)];
    return [co, si, -si, co, cx - cx * co + cy * si, cy - cx * si - cy * co];
  };
  const r = (deg * Math.PI) / 180;
  return { deg, m: about(r), back: about(-r), transform: `rotate(${deg} ${cx} ${cy})` };
}

/** Edits a turned text straight, then turns it again where it was. */
function straight(source: string, id: number, edit: (flat: string) => string): string {
  const node = parseSvg(source).nodes[id];
  const turn = textTurn(node);
  if (!turn) return source;
  const drop = removeAttrEdit(source, node, TURN);
  const flat = applyEdits(source, [setAttrEdit(node, 'd', transformPathData(attr(node, 'd') ?? '', turn.back)), ...(drop ? [drop] : [])]);
  const next = edit(flat);
  const now = parseSvg(next).nodes[id];
  return applyEdits(next, [setAttrEdit(now, 'd', transformPathData(attr(now, 'd') ?? '', turn.m)), setAttrEdit(now, TURN, String(turn.deg))]);
}

/** Where the text box is now: its saved box, moved by however far the drawing was moved since (before its turn). */
export function textFrame(node: SvgNode): { x: number; y: number; width: number; height: number } {
  const [fx, fy, fw, fh] = nums(attr(node, A.frame));
  const [ix, iy] = nums(attr(node, A.ink));
  const turn = textTurn(node);
  const d = attr(node, 'd') ?? '';
  const box = pathBounds(parsePath(turn ? transformPathData(d, turn.back) : d));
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
  const turn = textTurn(node);
  if (!turn) return [f.x, f.y, f.x + w, f.y + h];
  // Turned: the box around its turned box, as for any turned layer.
  const [a, b, c, d, e, g] = turn.m;
  const at = [
    [f.x, f.y],
    [f.x + w, f.y],
    [f.x + w, f.y + h],
    [f.x, f.y + h],
  ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + g]);
  const [xs, ys] = [at.map((p) => p[0]), at.map((p) => p[1])];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The text's box in its own place, also when it's turned (its `transform` and `textTurn` come after). Null for type on a path. */
export function textArea(node: SvgNode): [number, number, number, number] | null {
  const t = textOf(node);
  if (!t || t.onPath) return null;
  const f = textFrame(node);
  if (!(f.height > 0)) return null;
  return [f.x, f.y, f.x + (t.wrap || f.width), f.y + (t.wrap && t.boxH ? t.boxH : f.height)];
}

/* ------------------------------------------------------------------ edits */

/**
 * Editable text as a path (its letters, and its settings in notes), with its box's top-left at `at` and `paint` as
 * its own attributes (fill, stroke…). Null when there's nothing to draw.
 */
export function textMarkup(font: Font, t: LogoText, at: Point, paint: Record<string, string>): string | null {
  const lay = layoutText(font, t, at);
  // Text just placed holds nothing yet: a point where its first letter goes, until it's typed (or taken away again).
  if (!lay.d && !t.text) [lay.d, lay.ink] = [`M${fmt(at[0], 3)} ${fmt(at[1], 3)}`, at];
  if (!lay.d) return null;
  const extra = Object.entries({ ...paint, ...notes(t, at, lay) })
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
 * Truncated text always has something to cut by, like Figma's: a fixed box is cut where it's full (no Max lines), and
 * Auto width and Auto height by Max lines. That starts at one line, or at the lines showing when a fixed box lets go.
 */
function settleCut(font: Font, old: LogoText, t: LogoText): LogoText {
  if (!t.truncate || t.onPath || (t.wrap && t.boxH)) return t.maxLines ? { ...t, maxLines: 0 } : t;
  if (t.maxLines) return t;
  return { ...t, maxLines: old.truncate && old.wrap && old.boxH ? arrange(font, old).lines.length : 1 };
}

/** The edits that make a letter colour a text's own. */
function fillEdits(source: string, node: SvgNode, colour: string): TextEdit[] {
  const { hex, alpha } = splitColour(colour);
  const link = linkOf(colour);
  const follows = link ? (link.kind === 'v' ? 'data-mvs-fill-var' : 'data-mvs-fill-style') : null;
  const blend = letterBlend(colour);
  const gone = ['data-mvs-fill-var', 'data-mvs-fill-style', ...(alpha === 1 ? ['fill-opacity'] : []), ...(blend ? [] : ['data-mvs-fill-blend'])].filter((k) => k !== follows);
  return [
    setAttrEdit(node, 'fill', hex),
    ...(blend ? [setAttrEdit(node, 'data-mvs-fill-blend', blend)] : []),
    ...(link && follows ? [setAttrEdit(node, follows, link.id)] : []),
    ...(alpha < 1 ? [setAttrEdit(node, 'fill-opacity', fmt(alpha, 3))] : []),
    ...gone.map((k) => removeAttrEdit(source, node, k)).filter((e): e is TextEdit => e !== null),
  ];
}

/**
 * Takes the letters' own colours off the texts picked (or inside what's picked), as a new fill for the whole layer
 * does. `first`: the first letter's becomes the text's, like Figma's + on mixed colours.
 */
export function oneColour(source: string, ids: number[], first = false): string {
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const n of doc.shapes) {
    let p: SvgNode | undefined = n;
    while (p && !ids.includes(p.id)) p = p.parent === null ? undefined : doc.nodes[p.parent];
    const t = p && attr(n, A.runs) ? textOf(n) : null;
    if (!t?.runs?.some((r) => r.color)) continue;
    const looks = looksOf(t);
    // An underline keeps its own colour (unless some letters had the same one: the note can't tell them apart).
    const mine = new Set(looks.map((l) => l.color));
    const plain = tidyRuns({ ...t, decoColor: mine.has(t.decoColor) ? undefined : t.decoColor }, looks.map((l) => ({ ...l, color: undefined }))); // prettier-ignore
    if (first && looks[0]?.color) edits.push(...fillEdits(source, n, looks[0].color));
    edits.push(
      setAttrEdit(n, A.runs, plain.runs ? writeRuns(plain.runs) : ''),
      setAttrEdit(n, A.more, writeMore(plain)),
      setAttrEdit(n, A.tints, withoutTints(attr(n, A.tints) ?? '', mine)),
    );
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/**
 * Redraws editable text with new settings. The box stays put on the side it's aligned to (left edge, centre or right
 * edge), like Illustrator's point type.
 */
export function setText(source: string, id: number, font: Font, to: LogoText): string {
  let t = to;
  const doc = parseSvg(source);
  const node = doc.nodes[id];
  const old = textOf(node);
  if (!old) return source;
  if (textTurn(node)) return straight(source, id, (flat) => setText(flat, id, font, t));
  t = settleCut(font, old, t);
  // One colour on every letter is the layer's fill, in place of a style or variable it followed.
  const fill = t.color;
  t = { ...t, color: undefined };
  const f = textFrame(node);
  // Type on a path moves with its drawing: the path goes wherever the letters were dragged.
  if (t.onPath) {
    const [ix, iy] = nums(attr(node, A.ink));
    const box = pathBounds(parsePath(attr(node, 'd') ?? ''));
    if (box && old.onPath === t.onPath && Number.isFinite(ix) && Number.isFinite(iy) && (box[0] !== ix || box[1] !== iy))
      t = { ...t, onPath: transformPathData(t.onPath, [1, 0, 0, 1, box[0] - ix, box[1] - iy]) };
  }
  const probe = layoutText(font, t, [0, 0]);
  // It grows from the side it's aligned to; another alignment moves the words, never the box, like Figma.
  const anchor = t.align === 'center' ? f.x + f.width / 2 : t.align === 'right' ? f.x + f.width : f.x;
  const x = t.align === 'center' ? anchor - probe.width / 2 : t.align === 'right' ? anchor - probe.width : anchor;
  const lay = layoutText(font, t, [x, f.y]);
  // Every letter gone: nothing is drawn, and the text waits at its place for the next one.
  if (!lay.d && !t.text.trim()) [lay.d, lay.ink] = [`M${fmt(x, 3)} ${fmt(f.y, 3)}`, [x, f.y]];
  const edits: TextEdit[] = fill ? fillEdits(source, node, fill) : [];
  const write = lay.d ? notes(t, [x, f.y], lay) : { [TEXT_ATTR]: encode(t.text) };
  if (lay.d) edits.push(setAttrEdit(node, 'd', lay.d));
  for (const [k, v] of Object.entries(fresher(node, write))) edits.push(setAttrEdit(node, k, v));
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
  if (textTurn(node)) return straight(source, id, (flat) => wrapTextTo(flat, id, font, left, width, fixed));
  const f = textFrame(node);
  // Fixed size (the top or bottom was dragged): the box keeps that height; the words sit at its top, like Figma.
  const top = fixed ? fixed.top : f.y;
  const next = settleCut(font, t, { ...t, wrap: Math.max(t.size * 0.5, width), boxH: fixed ? Math.max(1, fixed.height) : t.boxH });
  const probe = layoutText(font, next, [0, 0]);
  const x = t.align === 'center' ? left + next.wrap! / 2 - probe.width / 2 : t.align === 'right' ? left + next.wrap! - probe.width : left;
  const lay = layoutText(font, next, [x, top]);
  if (!lay.d) return source;
  const edits: TextEdit[] = [setAttrEdit(node, 'd', lay.d)];
  for (const [k, v] of Object.entries(fresher(node, notes(next, [x, top], lay)))) edits.push(setAttrEdit(node, k, v));
  return applyEdits(source, edits);
}

/** Create outlines: the text stays as drawn, but is a plain path from now on. */
export function outlineText(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const edits = ids
    .map((id) => doc.nodes[id])
    .filter((n) => textOf(n))
    .flatMap((n): (TextEdit | null)[] => {
      const by = tintsOf(n);
      if (!by) return ALL_ATTRS.map((a) => removeAttrEdit(source, n, a));
      // Letters in several colours: a group with a path for each colour.
      const write = (list: [string, string][]) => list.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
      const all = n.attrs.filter((a) => !ALL_ATTRS.includes(a.name)).map((a): [string, string] => [a.name, a.value]);
      const paint = all.filter(([k]) => /^(fill|stroke|data-mvs-(fill|stroke|side))/.test(k) || k === 'vector-effect');
      const whole = all.filter((a) => !paint.includes(a) && a[0] !== 'd');
      const look = paint.filter(([k]) => !/^(fill$|fill-opacity|data-mvs-fill)/.test(k));
      const keep = (fill: string) => (fill.startsWith('url(') ? boxKeeper(attr(n, 'd') ?? '') : '');
      const paths = [
        ...(by.rest ? [write([['d', by.rest + keep(attr(n, 'fill') ?? '')], ...paint])] : []),
        ...by.tints.map((x) =>
          write([['d', x.d + keep(x.hex)], ...look, ['fill', x.hex], ...(x.alpha < 1 ? ([['fill-opacity', fmt(x.alpha, 3)]] as [string, string][]) : [])]),
        ),
      ];
      return [{ start: n.start, end: n.end, text: `<g${write(whole)}>${paths.map((p) => `<path${p} />`).join('')}</g>` }];
    })
    .filter((e): e is TextEdit => e !== null);
  return edits.length ? applyEdits(source, edits) : source;
}
