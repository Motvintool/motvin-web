import type { Font } from 'opentype.js';
import { applyEdits, attr, keepAttr, parseSvg, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { readStyle } from './fontNames';
import { plainColours } from './plainColours';
import { DEFAULT_TEXT, LOGO_FONTS, lineMetrics, layoutText, listFonts, loadFont, textMarkup, type LogoFont, type LogoText } from './text';
import { parseTransform } from './transform';

/**
 * Text from other apps' SVGs (`<text>`), made into Motvin text, as Figma does when it opens an SVG: each one becomes
 * an editable text layer in the same place, size, colour, alignment and line spacing. The letters come from the
 * person's own font of that name when they've added it, else the nearest of ours (bold and italic kept). The editor
 * draws only its own text (real letter shapes), so without this the words would be lost.
 */

/** Where a text's letters come from: its font names (first to last), and whether it's bold or italic. */
export type TextFace = { families: string[]; bold: boolean; italic: boolean };

const SKIP = new Set([
  'defs',
  'clipPath',
  'mask',
  'pattern',
  'symbol',
  'marker',
  'style',
  'title',
  'desc',
  'metadata',
  'linearGradient',
  'radialGradient',
  'filter',
]);
const PROPS = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'text-anchor',
  'letter-spacing',
  'visibility',
  'display',
  'opacity',
];
/** Not passed down from the groups the text sits in (they keep their own). */
const OWN_ONLY = new Set(['display', 'opacity']);

/** Whether an SVG has any text from another app. */
export function hasSvgText(svg: string): boolean {
  return /<text[\s>]/i.test(svg);
}

/** The simple class rules in a file's `<style>` (`.a, .b { … }`, and `text { … }`), as Illustrator writes them. */
function classRules(doc: SvgDoc): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  for (const n of doc.nodes) {
    if (n.tag !== 'style') continue;
    const css = doc.source
      .slice(n.openEnd, n.closeStart)
      .replace(/<!\[CDATA\[|\]\]>/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const decls = declarations(m[2]);
      for (const sel of m[1].split(',').map((x) => x.trim())) {
        const key = /^\.[\w-]+$/.test(sel) ? sel : sel === 'text' || sel === 'tspan' ? sel : null;
        if (key) out.set(key, { ...out.get(key), ...decls });
      }
    }
  }
  return out;
}

function declarations(css: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of css.split(';')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const k = part.slice(0, i).trim().toLowerCase();
    const v = part
      .slice(i + 1)
      .replace(/!important/i, '')
      .trim();
    if (PROPS.includes(k) && v) out[k] = v;
  }
  return out;
}

/** A node's own settings: its attributes, then its classes' rules, then its style (each over the last, as in CSS). */
function ownStyle(n: SvgNode, rules: Map<string, Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of PROPS) {
    const v = attr(n, k);
    if (v !== undefined) out[k] = v;
  }
  Object.assign(out, rules.get(n.tag));
  for (const c of (attr(n, 'class') ?? '').split(/\s+/).filter(Boolean)) Object.assign(out, rules.get(`.${c}`));
  Object.assign(out, declarations(attr(n, 'style') ?? ''));
  return out;
}

/** The settings a text ends up with, from the root down. */
function styleOf(doc: SvgDoc, n: SvgNode, rules: Map<string, Record<string, string>>): Record<string, string> | null {
  const chain: SvgNode[] = [];
  for (let at: SvgNode | undefined = n; at; at = at.parent === null ? undefined : doc.nodes[at.parent]) chain.unshift(at);
  let out: Record<string, string> = {};
  for (const node of chain) {
    if (node !== n && SKIP.has(node.tag)) return null;
    const own = ownStyle(node, rules);
    if (own.display === 'none') return null;
    if (node !== n) for (const k of OWN_ONLY) delete own[k];
    out = { ...out, ...own };
  }
  return out;
}

/** A length in the drawing's units (px, pt, em of 16, or plain). */
function length(v: string | undefined, em = 16): number | null {
  const m = v?.trim().match(/^(-?[\d.]+(?:e-?\d+)?)(px|pt|em|rem|%)?$/i);
  if (!m) return null;
  const x = parseFloat(m[1]);
  if (!Number.isFinite(x)) return null;
  const u = (m[2] ?? '').toLowerCase();
  return u === 'pt' ? (x * 4) / 3 : u === 'em' || u === 'rem' ? x * em : u === '%' ? (x / 100) * em : x;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeText(s: string): string {
  return s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e.toLowerCase()] ?? m),
  );
}

type Line = { text: string; x: number | null; y: number | null };

/** The text's lines: a `<tspan>` placed with its own x, y or dy starts a new one (as apps write lines). */
function linesOf(doc: SvgDoc, n: SvgNode, x0: number, y0: number, size: number): Line[] {
  const lines: Line[] = [{ text: '', x: x0, y: y0 }];
  let y = y0;
  const walk = (node: SvgNode) => {
    let pos = node.openEnd;
    const put = (raw: string) => {
      lines[lines.length - 1].text += decodeText(raw.replace(/<!--[\s\S]*?-->/g, ''));
    };
    for (const id of node.children) {
      const c = doc.nodes[id];
      put(doc.source.slice(pos, c.start));
      pos = c.end;
      if (c.tag !== 'tspan' && c.tag !== 'textPath' && c.tag !== 'a') continue;
      const cx = length(attr(c, 'x')?.split(/[\s,]+/)[0], size);
      const cy = length(attr(c, 'y')?.split(/[\s,]+/)[0], size);
      const dy = length(attr(c, 'dy')?.split(/[\s,]+/)[0], size);
      if (cx !== null || cy !== null || dy) {
        const ny = cy ?? y + (dy ?? 0);
        const last = lines[lines.length - 1];
        if (last.text.trim()) lines.push({ text: '', x: cx, y: ny });
        else {
          last.x = cx ?? last.x;
          last.y = ny;
        }
        y = ny;
      }
      walk(c);
    }
    if (!node.selfClosing) put(doc.source.slice(pos, node.closeStart));
  };
  walk(n);
  return lines.map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() })).filter((l) => l.text);
}

/** Our font nearest to what a text asks for: the person's own of that name, else ours in its weight and slant. */
export function pickFont(face: TextFace, own: LogoFont[]): string {
  const key = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');
  for (const f of face.families) {
    const want = key(f);
    // An installed family: its style nearest to what's asked.
    const styles = own.filter((o) => o.family && key(o.family) === want).map((o) => ({ id: o.id, ...readStyle(o.style ?? '') }));
    const lean = styles.filter((o) => o.italic === face.italic);
    const off = (o: { weight: number | null }) => Math.abs((o.weight ?? 400) - (face.bold ? 700 : 400));
    if (styles.length) return [...(lean.length ? lean : styles)].sort((a, b) => off(a) - off(b))[0].id;
    const hit = own.find((o) => key(o.label) === want) ?? own.find((o) => key(o.label) === key(f.replace(/[-\s]?(regular|roman|mt|psmt)$/i, '')));
    if (hit) return hit.id;
  }
  if (face.bold && face.italic) return 'zt-nature-bold-italic';
  if (face.bold) return 'zt-nature-bold';
  if (face.italic) return 'zt-nature-italic';
  return 'geist';
}

function faceOf(style: Record<string, string>): TextFace {
  const families = (style['font-family'] ?? '')
    .split(',')
    .map((f) => f.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
  const w = (style['font-weight'] ?? '').trim().toLowerCase();
  const name = families[0] ?? '';
  const bold = w === 'bold' || w === 'bolder' || parseInt(w, 10) >= 600 || /bold|black|heavy|semibold|demi/i.test(name);
  const italic = /italic|oblique/i.test(style['font-style'] ?? '') || /italic|oblique/i.test(name);
  return { families, bold, italic };
}

type Found = { node: SvgNode; style: Record<string, string>; face: TextFace };

function textsOf(doc: SvgDoc): Found[] {
  const rules = classRules(doc);
  const out: Found[] = [];
  for (const n of doc.nodes) {
    if (n.tag !== 'text') continue;
    const style = styleOf(doc, n, rules);
    if (style) out.push({ node: n, style, face: faceOf(style) });
  }
  return out;
}

/**
 * The SVG with its texts made into Motvin text (each in its own place in the layers). Fonts are loaded first;
 * `read` and `own` stand in for the font files and the person's own fonts (tests).
 */
export async function textToLayers(raw: string, opts: { read?: (file: string) => Promise<ArrayBuffer>; own?: LogoFont[] } = {}): Promise<string> {
  // Everything from another app comes through here: its colours become the editor's own (hex + opacity) first.
  const svg = plainColours(raw);
  if (!hasSvgText(svg)) return svg;
  const doc = parseSvg(svg);
  const found = textsOf(doc);
  if (!found.length) return svg;
  const own = opts.own ?? (await listFonts().catch(() => LOGO_FONTS)).filter((f) => f.own);
  const fonts = new Map<string, Font | null>();
  for (const f of found) {
    const id = pickFont(f.face, own);
    if (!fonts.has(id)) fonts.set(id, await loadFont(id, opts.read).catch(() => null));
  }
  const edits: TextEdit[] = [];
  for (const f of found) {
    const font = fonts.get(pickFont(f.face, own)) ?? null;
    const markup = font ? convert(doc, f, font, pickFont(f.face, own)) : null;
    edits.push({ start: f.node.start, end: f.node.end, text: markup ?? '' });
  }
  return applyEdits(svg, edits);
}

/** One text as Motvin text (null if it has no words or can't be drawn). */
function convert(doc: SvgDoc, { node, style }: Found, font: Font, fontId: string): string | null {
  if ((style.visibility ?? 'visible') !== 'visible') return null;
  const size = length(style['font-size']) ?? 16;
  if (!(size > 0)) return null;
  // A plain shift folds into its place; anything else (a turn, a scale) stays on the layer.
  const m = parseTransform(attr(node, 'transform'));
  const shiftOnly = Math.abs(m[0] - 1) < 1e-9 && Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9 && Math.abs(m[3] - 1) < 1e-9;
  const x0 = (length(attr(node, 'x')?.split(/[\s,]+/)[0], size) ?? 0) + (length(attr(node, 'dx')?.split(/[\s,]+/)[0], size) ?? 0);
  const y0 = (length(attr(node, 'y')?.split(/[\s,]+/)[0], size) ?? 0) + (length(attr(node, 'dy')?.split(/[\s,]+/)[0], size) ?? 0);
  const lines = linesOf(doc, node, x0, y0, size);
  if (!lines.length) return null;
  const ys = lines.map((l) => l.y).filter((v): v is number => v !== null);
  const gap = ys.length > 1 ? (ys[ys.length - 1] - ys[0]) / (ys.length - 1) : 0;
  const anchor = (style['text-anchor'] ?? 'start').trim();
  const t: LogoText = {
    ...DEFAULT_TEXT,
    font: fontId,
    text: lines.map((l) => l.text).join('\n'),
    size,
    spacing: ((length(style['letter-spacing'], size) ?? 0) / size) * 100,
    leading: gap > 0 ? (gap / size) * 100 : 120,
    align: anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left',
  };
  // The box's top-left from the first line's baseline and anchor point.
  const width = layoutText(font, t, [0, 0]).width;
  const x = (lines[0].x ?? x0) - (t.align === 'center' ? width / 2 : t.align === 'right' ? width : 0);
  const y = (lines[0].y ?? y0) - lineMetrics(font, t).top;
  const at: [number, number] = shiftOnly ? [x + m[4], y + m[5]] : [x, y];
  const paint: Record<string, string> = {};
  const safe = (k: string, v: string | undefined) => (v !== undefined && keepAttr('path', k, v) ? v : undefined);
  paint.fill = safe('fill', style.fill) ?? '#000000';
  paint.stroke = safe('stroke', style.stroke) ?? 'none';
  for (const k of ['stroke-width', 'fill-opacity', 'stroke-opacity', 'opacity'] as const) {
    const v = safe(k, style[k]);
    if (v !== undefined) paint[k] = v;
  }
  if (!shiftOnly && keepAttr('path', 'transform', attr(node, 'transform')!)) paint.transform = attr(node, 'transform')!;
  return textMarkup(font, t, at, paint);
}
