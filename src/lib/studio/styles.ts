import { setAttrsOn } from './edit';
import { fillLayers, setFillLayers } from './fills';
import { fillWithImage, imageFillOf, updateImageFill, type ImageAdjust, type ImageChange, type ImageMode } from './imageFill';
import { joinColour, relinkLetters } from './letterColours';
import { letterPaintEdit } from './letterPaint';
import { gradientOf, letterGradient, setGradient, type Gradient } from './logo';
import { applyEdits, attr, parseSvg, removeAttrEdit, setAttrEdit, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { textOf, type LogoText } from './text';
import { LIVE_ATTR, liveGroupOf, liveValue, parseLive, refreshLive, addLive, type LiveEffect } from './warp';

/**
 * Styles, like Figma's: named brand colours and type settings kept with the file. A shape that uses a style is
 * linked to it (an editor note), so changing the style changes every linked shape in every artboard.
 */
/**
 * `picture`: a picture style, like Figma's image fill style (its own size in pixels); `color` is then only its
 * fallback.
 */
export type StylePicture = {
  href: string;
  w: number;
  h: number;
  /** Its adjustments (exposure, contrast, …) and how it fills a shape, part of the style like Figma's. */
  adjust?: ImageAdjust;
  mode?: Exclude<ImageMode, 'crop'>;
};
/** One fill of a style with several, bottom first (plain colours only, so the style works in any file). */
export type StyleFill = { fill: string; opacity: number; hidden?: boolean };
/**
 * `fills`: a style with several fills (or a see-through one), like Figma's; `color` is then its top visible one.
 * `gradient`: a gradient style; `color` is then its first stop.
 */
export type ColourStyle = {
  /** The library it came from, when it isn't the file's own. */
  lib?: { id: string; name: string };
  id: string;
  name: string;
  description?: string;
  color: string;
  picture?: StylePicture;
  fills?: StyleFill[];
  gradient?: Gradient;
};
/** The type settings a text style keeps, like Figma's: everything but the alignment, the box and the list. */
export const TEXT_STYLE_KEYS = [
  'font',
  'size',
  'spacing',
  'leading',
  'autoLead',
  'slant',
  'textCase',
  'decoration',
  'decoStyle',
  'decoThick',
  'decoOffset',
  'decoSkip',
  'features',
  'axes',
  'liga',
  'kern',
  'paragraph',
  'indent',
  'trim',
  'hangPunct',
  'hangList',
] as const satisfies readonly (keyof LogoText)[];
type TextStyleKey = (typeof TEXT_STYLE_KEYS)[number];
export type TextStyle = { id: string; name: string; description?: string; lib?: { id: string; name: string } } & Pick<
  LogoText,
  'font' | 'size' | 'spacing' | 'leading'
> &
  Partial<Pick<LogoText, TextStyleKey>>;

/** A text's settings as a style keeps them (the usual ones are left out). */
export function textStyleOf(t: LogoText): Omit<TextStyle, 'id' | 'name'> {
  const usual = (k: TextStyleKey, v: unknown) => !v || v === 'none' || (v === true && (k === 'liga' || k === 'kern'));
  const more = TEXT_STYLE_KEYS.filter((k) => (k === 'liga' || k === 'kern' || k === 'decoSkip' ? t[k] === false : !usual(k, t[k]))).map((k) => [k, t[k]]);
  return { ...Object.fromEntries(more), font: t.font, size: t.size, spacing: t.spacing, leading: t.leading };
}
export type Paint = 'fill' | 'stroke';

export const STYLE_ATTR: Record<Paint, string> = { fill: 'data-mvs-fill-style', stroke: 'data-mvs-stroke-style' };
export const TEXT_STYLE_ATTR = 'data-mvs-text-style';
/** Figma's effect styles: shadows, blurs, glows and grain saved by name; linked layers follow the style. */
export type EffectStyle = { id: string; name: string; description?: string; lib?: { id: string; name: string }; effects: LiveEffect[] };
export const EFFECT_STYLE_ATTR = 'data-mvs-effect-style';
/** The effects an effect style can hold (the ones drawn by a filter, like Figma's effects). */
export const STYLE_EFFECT_KINDS = new Set(['soft', 'inner', 'blur', 'backdrop', 'glass', 'glow', 'grain', 'texture']);

/** The picked layer's style-able effects (its shadows, blurs…), or none. */
export function styleEffectsOf(doc: SvgDoc, ids: number[]): LiveEffect[] {
  const owner = liveGroupOf(doc, ids);
  return owner ? parseLive(attr(owner, LIVE_ATTR)).filter((e) => STYLE_EFFECT_KINDS.has(e.kind)) : [];
}

/** The effect style the picked layer is linked to. */
export function effectStyleOf(doc: SvgDoc, ids: number[]): string | null {
  const owner = liveGroupOf(doc, ids);
  return owner ? (attr(owner, EFFECT_STYLE_ATTR) ?? null) : null;
}

/**
 * Gives the picked layers the style's effects (their other effects, like a mirror or 3D, stay) and links them to it.
 * `link` null unlinks only.
 */
export function applyEffectStyle(source: string, ids: number[], style: EffectStyle | null): string {
  let src = source;
  let doc = parseSvg(src);
  let owner = liveGroupOf(doc, ids);
  if (!style) {
    const unlink = owner ? removeAttrEdit(src, owner, EFFECT_STYLE_ATTR) : null;
    return unlink ? applyEdits(src, [unlink]) : src;
  }
  if (!owner) {
    if (!style.effects.length) return src;
    src = addLive(src, ids, style.effects[0]).source;
    doc = parseSvg(src);
    owner = liveGroupOf(doc, ids);
    if (!owner) return src;
  }
  const keep = parseLive(attr(owner, LIVE_ATTR)).filter((e) => !STYLE_EFFECT_KINDS.has(e.kind));
  const next = applyEdits(src, [setAttrEdit(owner, LIVE_ATTR, liveValue([...keep, ...style.effects])), setAttrEdit(owner, EFFECT_STYLE_ATTR, style.id)]);
  return refreshLive(next);
}

/** Every layer linked to the style gets its (changed) effects. */
export function restyleEffects(source: string, style: EffectStyle): string {
  let src = source;
  const linked = () => parseSvg(src).nodes.filter((n) => attr(n, EFFECT_STYLE_ATTR) === style.id);
  for (const n of linked().reverse()) {
    const doc = parseSvg(src);
    const node = doc.nodes[n.id];
    if (!node) continue;
    const keep = parseLive(attr(node, LIVE_ATTR)).filter((e) => !STYLE_EFFECT_KINDS.has(e.kind));
    src = applyEdits(src, [setAttrEdit(node, LIVE_ATTR, liveValue([...keep, ...style.effects]))]);
  }
  return src === source ? source : refreshLive(src);
}

export const newStyleId = () => Math.random().toString(36).slice(2, 10);

/** Fills (or strokes) the picked shapes with a colour style and links them to it. */
export function applyColourStyle(source: string, ids: number[], style: ColourStyle, paint: Paint): string {
  // A picture style fills (never strokes): each shape takes the picture, keeping its own fit, crop and adjustments.
  if (style.picture) {
    if (paint !== 'fill') return source;
    return setAttrsOn(withPicture(source, ids, style.picture), ids, { [STYLE_ATTR.fill]: style.id, 'data-mvs-fill-var': null });
  }
  if (style.gradient) {
    // (Setting a gradient adds its definition, so the link goes on first: the shapes' places move after.)
    return setGradient(
      setAttrsOn(source, ids, { [STYLE_ATTR[paint]]: style.id, [`data-mvs-${paint}-var`]: null, [`${paint}-opacity`]: null }),
      ids,
      style.gradient,
      paint,
    );
  }
  // Several fills: each shape gets the whole stack (a stroke takes the top colour).
  if (style.fills && paint === 'fill') {
    let next = source;
    for (const id of ids) next = setFillLayers(next, id, style.fills);
    return setAttrsOn(next, ids, { [STYLE_ATTR.fill]: style.id, 'data-mvs-fill-var': null });
  }
  // A style replaces a colour variable (a paint has one or the other, like Figma).
  return setAttrsOn(source, ids, { [paint]: style.color, [`${paint}-opacity`]: null, [STYLE_ATTR[paint]]: style.id, [`data-mvs-${paint}-var`]: null });
}

/** Unlinks the picked shapes from their colour style (Figma's Detach style); the colour stays. */
export function detachColourStyle(source: string, ids: number[], paint: Paint): string {
  return setAttrsOn(source, ids, { [STYLE_ATTR[paint]]: null });
}

/** The colour style all the picked shapes share for `paint`, if any. */
export function colourStyleOf(doc: SvgDoc, ids: number[], paint: Paint): string | null {
  const keys = new Set(ids.map((id) => (doc.nodes[id] ? (attr(doc.nodes[id], STYLE_ATTR[paint]) ?? '') : '')));
  const [only] = [...keys];
  return keys.size === 1 && only ? only : null;
}

/**
 * Brings linked shapes up to date after a style's colour changed. A shape whose colour was changed by hand since (it
 * no longer matches the old colour) counts as detached and keeps its own.
 */
export function restyleColour(source: string, style: ColourStyle, before: string, beforeFills?: StyleFill[]): string {
  if (!source.includes(style.id)) return source;
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  // Several fills: a shape still showing the old stack takes the new one; one changed by hand is detached.
  const stacked: number[] = [];
  for (const n of doc.nodes)
    for (const paint of ['fill', 'stroke'] as const) {
      if (attr(n, STYLE_ATTR[paint]) !== style.id) continue;
      if (paint === 'fill' && style.fills && beforeFills) {
        if (sameFills(styleFillsOf(doc, n), beforeFills)) stacked.push(n.id);
        else edits.push(setAttrEdit(n, STYLE_ATTR[paint], ''));
        continue;
      }
      if ((attr(n, paint) ?? '').toLowerCase() !== before.toLowerCase()) edits.push(setAttrEdit(n, STYLE_ATTR[paint], ''));
      else edits.push(setAttrEdit(n, paint, style.color));
    }
  let next = edits.length ? setAttrsClean(applyEdits(source, edits)) : source;
  // (Fill stacks are rewritten one by one after: each keeps every other shape's ids in place.)
  if (style.fills) for (const id of stacked) next = setFillLayers(next, id, style.fills);
  return next;
}

/** A shape's fills as a style's (bottom first): a stack of plain colours, else its one plain colour; null otherwise. */
export function styleFillsOf(doc: SvgDoc, n: SvgNode): StyleFill[] | null {
  const layers = fillLayers(doc, n);
  // (Auto colour, currentColor, is the icon's own ink: fine in any file too.)
  const plain = (v: string) => /^#[0-9a-f]{3,8}$/i.test(v) || v === 'currentColor';
  if (layers)
    return layers.every((l) => plain(l.fill))
      ? layers.map((l) => ({ fill: l.fill === 'currentColor' ? l.fill : l.fill.toLowerCase(), opacity: l.opacity, ...(l.hidden ? { hidden: true } : {}) }))
      : null;
  const fill = attr(n, 'fill');
  if (!fill || !plain(fill)) return null;
  const o = parseFloat(attr(n, 'fill-opacity') ?? '1');
  return [{ fill: fill === 'currentColor' ? fill : fill.toLowerCase(), opacity: Number.isFinite(o) ? o : 1 }];
}

const sameFills = (a: StyleFill[] | null, b: StyleFill[]) =>
  !!a &&
  a.length === b.length &&
  a.every((l, i) => l.fill.toLowerCase() === b[i].fill.toLowerCase() && Math.abs(l.opacity - b[i].opacity) < 1e-3 && !!l.hidden === !!b[i].hidden);

/** The colour a style with several fills shows as: its top visible one. */
export const topFill = (fills: StyleFill[]) => [...fills].reverse().find((l) => !l.hidden)?.fill ?? fills[fills.length - 1].fill;

/** The picked shapes filled with a picture: a picture they already have is swapped, the rest get a new one. */
function withPicture(source: string, ids: number[], pic: StylePicture): string {
  let next = source;
  const fresh: number[] = [];
  for (const id of ids) {
    const n = parseSvg(next).nodes[id];
    if (!n) continue;
    if (!imageFillOf(parseSvg(next), n)) fresh.push(id);
  }
  if (fresh.length) next = fillWithImage(next, fresh, pic.href, { w: pic.w, h: pic.h });
  for (const id of ids) {
    const d = parseSvg(next);
    const had = d.nodes[id] ? imageFillOf(d, d.nodes[id]) : null;
    if (!had) continue;
    const change: ImageChange = {};
    if (had.href !== pic.href) Object.assign(change, { href: pic.href, w: pic.w, h: pic.h });
    if (pic.adjust && JSON.stringify(pic.adjust) !== JSON.stringify(had.adjust)) change.adjust = pic.adjust;
    // (A cropped shape keeps its crop: the style's fit applies to the others.)
    if (pic.mode && had.mode !== 'crop' && had.mode !== pic.mode) change.mode = pic.mode;
    if (Object.keys(change).length) next = updateImageFill(next, id, change);
  }
  return next;
}

/** A picture fill as a style's picture: the picture, its adjustments and fit. */
export function stylePictureOf(f: { href: string; w: number; h: number; turn: number; adjust: ImageAdjust; mode: ImageMode }): StylePicture {
  return {
    href: f.href,
    w: f.turn % 2 ? f.h : f.w,
    h: f.turn % 2 ? f.w : f.h,
    adjust: { ...f.adjust },
    ...(f.mode !== 'crop' ? { mode: f.mode } : {}),
  };
}

/** The picture itself, its adjustments or its fit changed by hand: that shape leaves its picture style, like Figma's. */
export function unlinkChangedPicture(source: string, ids: number[], change: ImageChange): string {
  if (change.href === undefined && change.adjust === undefined && change.mode === undefined) return source;
  const d = parseSvg(source);
  const linked = ids.filter((id) => d.nodes[id] && attr(d.nodes[id], STYLE_ATTR.fill));
  return linked.length ? detachColourStyle(source, linked, 'fill') : source;
}

/**
 * Brings shapes linked to a picture style up to date after its picture was replaced. A shape that no longer has a
 * picture fill (changed by hand) counts as detached.
 */
export function restylePicture(source: string, style: ColourStyle): string {
  if (!style.picture || !source.includes(style.id)) return source;
  const doc = parseSvg(source);
  const linked = doc.nodes.filter((n) => attr(n, STYLE_ATTR.fill) === style.id);
  const keep = linked.filter((n) => imageFillOf(doc, n)).map((n) => n.id);
  const drop = linked.filter((n) => !imageFillOf(doc, n)).map((n) => n.id);
  const out = drop.length ? setAttrsOn(source, drop, { [STYLE_ATTR.fill]: null }) : source;
  return keep.length ? withPicture(out, keep, style.picture) : out;
}

/** Drops emptied style notes. */
function setAttrsClean(source: string): string {
  return source.replace(/\s+data-mvs-(fill|stroke)-style=""/g, '');
}

/** Ids of the texts linked to a text style. */
export function textsWithStyle(doc: SvgDoc, styleId: string): number[] {
  return doc.nodes.filter((n) => attr(n, TEXT_STYLE_ATTR) === styleId).map((n) => n.id);
}

/** A text style's settings laid over a text's own (the words, alignment and box stay). */
export function withTextStyle(t: LogoText, s: TextStyle): LogoText {
  const kept = Object.fromEntries(TEXT_STYLE_KEYS.map((k) => [k, s[k]]));
  return { ...t, ...kept, font: s.font, size: s.size, spacing: s.spacing, leading: s.leading, slant: s.slant ?? 0, runs: undefined };
}

/** Every shape linked to a gradient style drawn in its (changed) gradient. */
export function restyleGradient(source: string, style: ColourStyle): string {
  if (!style.gradient) return source;
  let out = source;
  for (const paint of ['fill', 'stroke'] as const) {
    const ids = parseSvg(out)
      .nodes.filter((n) => attr(n, STYLE_ATTR[paint]) === style.id)
      .map((n) => n.id);
    if (ids.length) out = setGradient(out, ids, style.gradient, paint);
  }
  return out;
}

/** Drawn as linked now: every linked shape's paint swapped for the style's, whatever kind either is. */
export function relinkColour(source: string, style: ColourStyle): string {
  let out = source;
  for (const paint of ['fill', 'stroke'] as const) {
    const ids = parseSvg(out)
      .nodes.filter((n) => attr(n, STYLE_ATTR[paint]) === style.id)
      .map((n) => n.id);
    if (ids.length) out = applyColourStyle(out, ids, style, paint);
  }
  return out;
}

/** A colour style as the paint of some of a text's letters, linked to it. */
export function letterStylePaint(source: string, id: number, style: ColourStyle, was: string | null = null): { source: string; paint: string } | null {
  const picture = style.picture;
  const link = `@s:${style.id}`;
  if (picture) {
    const made = letterPaintEdit(source, id, was, (src) => withPicture(src, [id], picture));
    return { source: made.source, paint: made.paint + link };
  }
  if (style.gradient) {
    const made = letterGradient(source, id, style.gradient, was);
    return { source: made.source, paint: made.paint + link };
  }
  const top = style.fills && [...style.fills].reverse().find((l) => !l.hidden);
  const hex = top?.fill ?? style.color;
  return /^#[0-9a-f]{6}/i.test(hex) ? { source, paint: joinColour(hex.slice(0, 7).toLowerCase(), top?.opacity ?? 1) + link } : null;
}

/** Letters that follow a colour style take its new look. */
export function restyleLetters(source: string, style: ColourStyle): string {
  const link = `@s:${style.id}`;
  let out = source;
  for (const { id } of parseSvg(source).nodes.filter((n) => attr(n, 'data-mvs-runs')?.includes(link))) {
    const was = new RegExp(`(url\\(#[\\w-]+\\))[^@;|]*${link}`).exec(attr(parseSvg(out).nodes[id], 'data-mvs-runs') ?? '')?.[1] ?? null;
    const made = letterStylePaint(out, id, style, was);
    if (!made) continue;
    out = relinkLetters(made.source, 's', (n, s) => (n.id === id && s === style.id ? made.paint.slice(0, -link.length) : undefined));
  }
  return out;
}

const STYLE_LINK = /^data-mvs-(fill|stroke|text|effect)-style$/;

/**
 * Like Figma, what a style gives a layer changed by hand (another colour, a bigger size, a softer shadow) unlinks it:
 * the row shows the style only while the layer looks like it. Linked layers are matched in order (a new gradient's
 * definition moves the others' places). Hiding a paint keeps its link; letters styled on their own keep the text's.
 */
export function unlinkChangedStyles(before: string, after: string): string {
  if (before === after || !after.includes('-style="')) return after;
  const a = parseSvg(before);
  const b = parseSvg(after);
  const linked = (doc: SvgDoc) => doc.nodes.filter((n) => n.attrs.some((x) => STYLE_LINK.test(x.name)));
  const [was, now] = [linked(a), linked(b)];
  if (was.length !== now.length) return after;
  const drop = new Map<string, number[]>();
  now.forEach((n, i) => {
    const m = was[i];
    if (m.tag !== n.tag) return;
    for (const at of n.attrs) {
      const kind = STYLE_LINK.exec(at.name)?.[1];
      if (!kind || attr(m, at.name) !== at.value) continue;
      if (lookOf(a, m, kind) !== lookOf(b, n, kind)) drop.set(at.name, [...(drop.get(at.name) ?? []), n.id]);
    }
  });
  let out = after;
  for (const [name, ids] of drop) out = setAttrsOn(out, ids, { [name]: null });
  return out;
}

/** What a style of this kind gives a layer, as one text to compare. */
function lookOf(doc: SvgDoc, n: SvgNode, kind: string): string {
  if (kind === 'text') {
    const t = textOf(n);
    return t ? JSON.stringify(textStyleOf(t)) : '';
  }
  if (kind === 'effect') return JSON.stringify(parseLive(attr(n, LIVE_ATTR)).filter((e) => STYLE_EFFECT_KINDS.has(e.kind)).map((e) => ({ ...e, off: undefined }))); // prettier-ignore
  const paint = kind as Paint;
  if (paint === 'fill' && imageFillOf(doc, n)) return 'picture';
  const grad = gradientOf(doc, n, paint);
  if (grad) return JSON.stringify(grad);
  const stack = fillLayers(doc, n, paint);
  if (stack) return JSON.stringify(stack.map((l) => [l.fill.toLowerCase(), l.opacity]));
  return (attr(n, paint) ?? '').toLowerCase();
}
