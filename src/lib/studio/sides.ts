import { applyEdits, attr, inherited, parseSvg, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { fmt } from './pathData';
import { setAttrsOn } from './edit';
import { rectSize, SIDE_WIDTHS_ATTR, sideWidthsOf, type Widths } from './sideWidths';

/**
 * Figma's strokes per side of a rectangle: which of its sides are drawn. Drawn with dashes that cover just those sides
 * (the outline starts at the top left and runs clockwise), so any app shows it; `data-mvs-sides` keeps which they are,
 * and the dashes follow the rectangle's size.
 */
export type Side = 'top' | 'right' | 'bottom' | 'left';
export const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];
export const SIDES_ATTR = 'data-mvs-sides';

/** The sides a rectangle's stroke draws; null when it can't have sides of its own. */
export function sidesOf(n: SvgNode | undefined): Side[] | null {
  if (!rectSize(n)) return null;
  const own = sideWidthsOf(n, 1);
  if (own) return SIDES.filter((_, i) => own[i] > 0);
  const v = attr(n!, SIDES_ATTR);
  return v === undefined ? SIDES : SIDES.filter((s) => v.split(' ').includes(s));
}

function dashes(size: { w: number; h: number; r: number }, on: Side[]): string {
  const { w, h, r } = size;
  const arc = (Math.PI * r) / 2;
  const has = SIDES.map((s) => on.includes(s));
  // Each side, then the corner after it (drawn when both sides beside it are).
  const runs = SIDES.flatMap((_, i): [boolean, number][] => [
    [has[i], (i % 2 ? h : w) - 2 * r],
    [has[i] && has[(i + 1) % 4], arc],
  ]);
  const out: number[] = [];
  let drawing = true;
  for (const [on2, len] of runs) {
    if (len < 1e-9) continue;
    if (!out.length && !on2) out.push(0, 0);
    else if (!out.length) out.push(0);
    else if (on2 !== drawing) out.push(0);
    drawing = on2;
    out[out.length - 1] += len;
  }
  // An even list, so it doesn't repeat the other way round.
  if (out.length % 2) out.push(0);
  return out.map((v) => fmt(v, 3)).join(' ');
}

export function setSides(source: string, ids: number[], side: Side, on: boolean): string {
  const doc = parseSvg(source);
  return ids.reduce((src, id) => {
    const n = doc.nodes[id];
    const size = rectSize(n);
    const now = sidesOf(n);
    if (!size || !now) return src;
    const next = SIDES.filter((s) => (s === side ? on : now.includes(s)));
    const own = widthsOf(doc, n);
    if (attr(n, SIDE_WIDTHS_ATTR) !== undefined && own) {
      const i = SIDES.indexOf(side);
      return setSideWidths(src, [id], { [i]: on ? own[i] || Math.max(...own) : 0 });
    }
    // (Square ends fill the corners, where a dash would stop short.)
    if (next.length === 4) return setAttrsOn(src, [id], { [SIDES_ATTR]: null, 'stroke-dasharray': null, 'stroke-linecap': null });
    return setAttrsOn(src, [id], {
      [SIDES_ATTR]: next.join(' ') || 'none',
      'stroke-dasharray': dashes(size, next),
      'stroke-linecap': size.r > 0 ? 'butt' : 'square',
    });
  }, source);
}

/** Each side's stroke width of a rectangle (0 for one that isn't drawn); null when it can't have sides of its own. */
export function widthsOf(doc: SvgDoc, n: SvgNode | undefined): Widths | null {
  const on = sidesOf(n);
  if (!on) return null;
  const sw = parseFloat(inherited(doc, n!, 'stroke-width') ?? '1');
  const w = Number.isFinite(sw) ? sw : 1;
  return sideWidthsOf(n, w) ?? (SIDES.map((s) => (on.includes(s) ? w : 0)) as Widths);
}

/**
 * Gives some sides (0 top, 1 right, 2 bottom, 3 left) a stroke width of their own, like Figma's. All the drawn sides
 * the same again: an ordinary stroke, with the sides that aren't drawn left out.
 */
export function setSideWidths(source: string, ids: number[], widths: Partial<Record<number, number>>): string {
  return ids.reduce((src, id) => {
    const doc = parseSvg(src);
    const n = doc.nodes[id];
    const size = rectSize(n);
    const was = widthsOf(doc, n);
    if (!size || !was) return src;
    const next = was.map((v, i) => Math.max(0, widths[i] ?? v)) as Widths;
    const max = Math.max(...next);
    const drawn = SIDES.filter((_, i) => next[i] > 0);
    const plain: Record<string, string | null> = { [SIDE_WIDTHS_ATTR]: null, [SIDES_ATTR]: null, 'stroke-dasharray': null };
    const ends: Record<string, string | null> = attr(n, SIDES_ATTR) !== undefined ? { 'stroke-linecap': null } : {};
    if (next.some((v) => v > 0 && Math.abs(v - max) > 1e-6))
      return setAttrsOn(src, [id], { ...plain, ...ends, 'stroke-width': fmt(max, 3), [SIDE_WIDTHS_ATTR]: next.map((v) => fmt(v, 3)).join(' ') });
    const width: Record<string, string> = max > 0 ? { 'stroke-width': fmt(max, 3) } : {};
    if (drawn.length === 4) return setAttrsOn(src, [id], { ...plain, ...ends, ...width });
    return setAttrsOn(src, [id], {
      ...plain,
      ...width,
      [SIDES_ATTR]: drawn.join(' ') || 'none',
      'stroke-dasharray': dashes(size, drawn),
      'stroke-linecap': size.r > 0 ? 'butt' : 'square',
    });
  }, source);
}

/** The whole stroke's width, like Figma's: every side that's drawn takes it. */
export function setWholeWidth(source: string, ids: number[], width: number): string {
  const doc = parseSvg(source);
  const own = ids.filter((id) => sideWidthsOf(doc.nodes[id], 1));
  return own.reduce((src, id) => {
    const was = widthsOf(doc, doc.nodes[id])!;
    return width > 0 ? setSideWidths(src, [id], Object.fromEntries(was.map((v, i) => [i, v > 0 ? width : 0]))) : src;
  }, source);
}

/** Every rectangle's side dashes again, at the size it now is. */
export function refreshSides(source: string): string {
  if (!source.includes(`${SIDES_ATTR}="`)) return source;
  const doc: SvgDoc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const n of doc.shapes) {
    const v = attr(n, SIDES_ATTR);
    const d = n.attrs.find((a) => a.name === 'stroke-dasharray');
    if (v === undefined || !d) continue;
    const size = rectSize(n);
    const now = size && dashes(size, sidesOf(n)!);
    if (now && now !== d.value) edits.push({ start: d.valueStart, end: d.valueEnd, text: now });
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** A miter's smallest angle, in degrees, for a stroke's miter limit, and back (Figma shows the angle). */
export const miterAngle = (limit: number) => (limit <= 1 ? 180 : (2 * Math.asin(1 / limit) * 180) / Math.PI);
export const miterLimit = (deg: number) => 1 / Math.sin((Math.min(180, Math.max(1, deg)) * Math.PI) / 360);

/** A typed dash pattern ("4, 2, 1 2"): numbers of 0 or more, not all 0. Null when it isn't one. */
export function dashPattern(text: string): string | null {
  const v = text
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return v.length && v.every((x) => Number.isFinite(x) && x >= 0) && v.some((x) => x > 0) ? v.map((x) => fmt(x, 2)).join(' ') : null;
}
