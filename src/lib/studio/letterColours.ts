import { serializePath, parsePath, pathBounds } from './pathData';
import { applyEdits, attr, parseSvg, setAttrEdit, type SvgNode, type TextEdit } from './svgDoc';

/**
 * Letters with a colour of their own, like Figma's. A text is one path with one fill, so next to it goes a note of which
 * of its outlines (its subpaths, in order) take another colour: `12;#ff0000 3-7,9-10;#00ff0080 11-11`: how many there
 * are, then each colour and its outlines. Moving or scaling a text keeps its outlines in order, so the note stays right;
 * when their number is another one (the path was edited some other way), it no longer counts.
 */
export const TINTS_ATTR = 'data-mvs-tints';

/**
 * A letter's paint: `#rrggbb` (`#rrggbbaa` with its opacity), a gradient, picture, pattern or shader
 * (`url(#id)`, `url(#id)/0.5` with its opacity) or `none`. Then its blend mode, if it has one (`#ff0000!multiply`), and the
 * colour variable or style it follows: `#ff0000@v:id`, `url(#mvs-g1)@s:id`.
 */
const BARE = '#[0-9a-f]{6}(?:[0-9a-f]{2})?|url\\(#[\\w-]+\\)(?:/[\\d.]+)?|none';
const PAINT = new RegExp(`^(${BARE})(?:!([a-z-]+))?(?:@([vs]):([\\w-]+))?$`, 'i');
export const isLetterPaint = (v: string | undefined): v is string => !!v && PAINT.test(v);
/** A plain colour, with or without its opacity. */
export const isLetterColour = (v: string | undefined): v is string => !!v && /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v);
/** What a letter's paint follows. */
export function linkOf(v: string | undefined): { kind: 'v' | 's'; id: string } | null {
  const m = v ? PAINT.exec(v) : null;
  return m?.[3] ? { kind: m[3].toLowerCase() as 'v', id: m[4] } : null;
}
/** A letter's blend mode ('' for normal), and the paint with another. */
export const letterBlend = (v: string | undefined): string => (v ? (PAINT.exec(v)?.[2] ?? '') : '');
export const withBlend = (v: string, blend: string): string => {
  const [bare, link] = v.split('@');
  return `${bare.split('!')[0]}${blend && blend !== 'normal' ? `!${blend}` : ''}${link ? `@${link}` : ''}`;
};
/** A letter's paint as a fill and its opacity. */
export function splitColour(v: string): { hex: string; alpha: number } {
  const bare = v.split(/[@!]/)[0];
  if (bare.startsWith('url(')) {
    const [hex, a] = bare.split('/');
    return { hex, alpha: a === undefined ? 1 : Math.max(0, Math.min(1, Number(a) || 0)) };
  }
  return bare[0] === '#' && bare.length > 7 ? { hex: bare.slice(0, 7), alpha: parseInt(bare.slice(7), 16) / 255 } : { hex: bare, alpha: 1 };
}
export const joinColour = (hex: string, alpha: number): string => {
  if (hex.startsWith('url(')) return alpha >= 1 ? hex : `${hex}/${Number(Math.max(0, alpha).toFixed(3))}`;
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
  return a === 255 ? hex : hex + a.toString(16).padStart(2, '0');
};

/** A typed or picked colour (`#f00`, `red`, `rgb(…)`) as a letter's, or null when it's none (`currentColor`, a typo). */
export function asLetterColour(v: string): string | null {
  if (isLetterColour(v)) return v.toLowerCase();
  const ctx = typeof document === 'undefined' || v === 'currentColor' || v === 'none' ? null : document.createElement('canvas').getContext('2d');
  if (!ctx) return null;
  // A value the browser can't read leaves the colour as it was: a sentinel tells that apart from black.
  const typed = String(v);
  ctx.fillStyle = '#010203';
  ctx.fillStyle = typed;
  let out = String(ctx.fillStyle);
  if (out === '#010203' && typed.replace(/\s/g, '').toLowerCase() !== '#010203' && !/^rgba?\(1,\s*2,\s*3/.test(typed)) return null;
  // A see-through colour comes back as rgba(r, g, b, a): kept as #rrggbbaa.
  const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(out);
  if (m)
    out =
      '#' +
      [m[1], m[2], m[3]].map((c) => Number(c).toString(16).padStart(2, '0')).join('') +
      Math.round(Number(m[4]) * 255)
        .toString(16)
        .padStart(2, '0');
  return isLetterColour(out) ? out : null;
}

/** The note for outlines drawn in these colours (undefined: the text's own); '' when they're all in its own. */
export function writeTints(colours: (string | undefined)[]): string {
  const spans = new Map<string, [number, number][]>();
  colours.forEach((c, i) => {
    if (!c) return;
    const own = spans.get(c) ?? [];
    if (!own.length) spans.set(c, own);
    const last = own[own.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else own.push([i, i]);
  });
  return spans.size ? [colours.length, ...[...spans].map(([c, own]) => `${c} ${own.map((s) => s.join('-')).join(',')}`)].join(';') : '';
}

/** The note without some of its colours. */
export function withoutTints(note: string, gone: Set<string | undefined>): string {
  const [count, ...list] = note.split(';');
  const kept = list.filter((x) => !gone.has(x.split(' ')[0]));
  return kept.length ? [count, ...kept].join(';') : '';
}

/** The colours a text's letters have besides its own. */
export const tintColours = (n: SvgNode): string[] => [...(attr(n, TINTS_ATTR) ?? '').matchAll(/;([^; ]+) /g)].map((m) => m[1]).filter(isLetterPaint);

/** A text's outlines by colour: what's in its own (`rest`), then each other colour's. Null when it has only its own. */
export function tintsOf(n: SvgNode): Tinted | null {
  const note = attr(n, TINTS_ATTR);
  return note && attr(n, 'data-mvs-text') !== undefined ? splitTints(attr(n, 'd') ?? '', note) : null;
}

type Tinted = { rest: string; tints: { hex: string; alpha: number; blend: string; d: string }[] };

/** The same for a drawing and its note. */
export function splitTints(d: string, note: string): Tinted | null {
  if (/[a-df-y]/.test(d)) d = serializePath(parsePath(d).map((s) => ({ ...s, rel: false })));
  const subs = d.split(/(?=M)/).filter((s) => s.trim());
  const [count, ...list] = note.split(';');
  if (Number(count) !== subs.length) return null;
  const taken = new Set<number>();
  const tints = list.flatMap((x) => {
    const [colour, spans = ''] = x.split(' ');
    if (!isLetterPaint(colour)) return [];
    const own: string[] = [];
    for (const s of spans.split(',')) {
      const [a, b] = s.split('-').map(Number);
      for (let i = a; i <= Math.min(b, subs.length - 1); i++) {
        own.push(subs[i].trim());
        taken.add(i);
      }
    }
    return own.length ? [{ ...splitColour(colour), blend: letterBlend(colour), d: own.join(' ') }] : [];
  });
  if (!tints.length) return null;
  return {
    rest: subs
      .filter((_s, i) => !taken.has(i))
      .map((s) => s.trim())
      .join(' '),
    tints,
  };
}

/** A line that draws nothing but keeps `d`'s box, so a gradient on some of the letters still spreads over them all. */
export function boxKeeper(d: string): string {
  const b = pathBounds(parsePath(d));
  return b ? ` M${b[0]} ${b[1]}L${b[2]} ${b[3]}Z` : '';
}

const RUNS = 'data-mvs-runs';

/** Brings letters that follow a variable (`v`) or a style (`s`) up to date: `next` gives a link's paint, null to drop it, undefined to leave it. */
export function relinkLetters(source: string, kind: 'v' | 's', next: (n: SvgNode, id: string) => string | null | undefined): string {
  if (!source.includes(`@${kind}:`)) return source;
  const link = new RegExp(`(${BARE})(![a-z-]+)?@${kind}:([\\w-]+)`, 'gi');
  const edits: TextEdit[] = [];
  for (const n of parseSvg(source).nodes)
    for (const name of [RUNS, TINTS_ATTR]) {
      const was = attr(n, name);
      if (!was?.includes(`@${kind}:`)) continue;
      const now = was.replace(link, (all: string, paint: string, blend: string | undefined, id: string) => {
        const to = next(n, id);
        if (to === undefined) return all;
        if (to === null) return paint + (blend ?? '');
        // Hidden by its eye, it stays hidden.
        const kept = splitColour(paint).alpha === 0 ? joinColour(splitColour(to).hex, 0) : to;
        return `${kept}${blend ?? ''}@${kind}:${id}`;
      });
      if (now !== was) edits.push(setAttrEdit(n, name, now));
    }
  return edits.length ? applyEdits(source, edits) : source;
}
