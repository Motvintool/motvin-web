import { BLEND_ATTR, fillLayers } from './fills';
import { boxKeeper, tintsOf } from './letterColours';
import { drawsAsPath, shapeBounds } from './shapes';
import { attr, inherited, SHAPE_TAGS, type SvgDoc, type SvgNode } from './svgDoc';
import { styledStroke } from './strokeStyle';
import { normalizePath } from './vector';

/**
 * Stroke position, like Figma's Inside / Centre / Outside. SVG only draws a stroke centred on its outline, so the shape
 * keeps its own outline and its real stroke width, with a note of the side; whatever draws it (the canvas, every
 * export) draws the side from that note: the stroke at twice its width, with the half on the other side cut away.
 */
export const SIDE_ATTR = 'data-mvs-side';
export type StrokeSide = 'inside' | 'outside';

const strokeWidthOf = (doc: SvgDoc, n: SvgNode) => {
  const stroke = inherited(doc, n, 'stroke');
  if (!stroke || stroke === 'none') return 0;
  const w = parseFloat(inherited(doc, n, 'stroke-width') ?? '1');
  return w > 0 ? w : 0;
};

/** Whether path data closes every one of its lines (an open line has no inside). */
function closedData(d: string): boolean {
  const parts = d.trim().split(/(?=[Mm])/);
  if (parts.every((p) => /z\s*$/i.test(p))) return true;
  // Not marked closed, but ending where it starts.
  let start: number[] | undefined;
  let last: number[] | undefined;
  let done = true;
  const ends = () => done || (!!start && !!last && Math.hypot(start[0] - last[0], start[1] - last[1]) < 1e-6);
  for (const s of normalizePath(d)) {
    if (s.cmd === 'M') {
      if (!ends()) return false;
      start = last = s.end;
      done = false;
    } else if (s.cmd === 'Z') done = true;
    else last = s.end;
  }
  return ends();
}

/** Whether a shape's stroke can sit inside or outside it: only one that closes an area, like Figma's. */
export function canSide(n: SvgNode | undefined): boolean {
  if (!n || !SHAPE_TAGS.has(n.tag) || n.tag === 'line' || n.tag === 'polyline' || n.tag === 'image') return false;
  if (n.tag !== 'path') return true;
  const d = attr(n, 'd');
  return !!d && closedData(d);
}

/** The side a shape's stroke is drawn on, or null when it's centred (or has no stroke, or is an open line). */
export function sideOf(doc: SvgDoc, n: SvgNode): StrokeSide | null {
  const v = attr(n, SIDE_ATTR);
  if (v !== 'inside' && v !== 'outside') return null;
  return strokeWidthOf(doc, n) > 0 && canSide(n) ? v : null;
}

/** How far a shape's stroke reaches past its outline: nothing inside, half its width centred, all of it outside. */
export function strokeReach(doc: SvgDoc, n: SvgNode): number {
  const w = strokeWidthOf(doc, n);
  const side = w ? sideOf(doc, n) : null;
  return side === 'inside' ? 0 : side === 'outside' ? w : w / 2;
}

export type Pairs = [string, string][];
/** A drawn element: its tag, attributes and what's in it. */
export type Piece = { tag: string; attrs: Pairs; kids: Piece[] };

const GEOMETRY = new Set(['d', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'points']);
/** What belongs to the shape as a whole, fill and stroke together. */
const WHOLE = new Set(['transform', 'opacity', 'filter', 'clip-path', 'mask', 'style', 'visibility', 'display', 'role', 'aria-label', 'aria-hidden']);

const n4 = (v: number) => String(Math.round(v * 1e4) / 1e4 || 0);

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/**
 * A plain rectangle or circle whose stroke fits as an ordinary centred one on a smaller (or bigger) copy of it, as
 * Figma exports these: clean, with nothing to cut. Null when that wouldn't look exactly the same.
 */
function resized(doc: SvgDoc, n: SvgNode, tag: string, side: StrokeSide, w: number): Pairs | null {
  // Dashes would start elsewhere on another outline, and a gradient spreads over the shape's own box.
  if ((inherited(doc, n, 'stroke-dasharray') ?? 'none') !== 'none' || /^url\(/.test(inherited(doc, n, 'stroke') ?? '')) return null;
  const by = side === 'inside' ? -w / 2 : w / 2;
  const v = (name: string) => parseFloat(attr(n, name) ?? '0') || 0;
  if (tag === 'circle') {
    const r = v('r') + by;
    return r > w / 2
      ? [
          ['cx', n4(v('cx'))],
          ['cy', n4(v('cy'))],
          ['r', n4(r)],
        ]
      : null;
  }
  if (tag !== 'rect') return null;
  const [width, height] = [v('width'), v('height')];
  if (Math.min(width, height) <= 0 || (side === 'inside' && Math.min(width, height) <= 2 * w)) return null;
  const [ax, ay] = [attr(n, 'rx'), attr(n, 'ry')];
  const rx = Math.min(parseFloat(ax ?? ay ?? '0') || 0, width / 2);
  const ry = Math.min(parseFloat(ay ?? ax ?? '0') || 0, height / 2);
  if (rx !== ry) return null;
  if (rx === 0 ? (inherited(doc, n, 'stroke-linejoin') ?? 'miter') !== 'miter' : rx + by < 0) return null;
  const pairs: Pairs = [
    ['x', n4(v('x') - by)],
    ['y', n4(v('y') - by)],
    ['width', n4(width + 2 * by)],
    ['height', n4(height + 2 * by)],
  ];
  if (rx > 0) pairs.push(['rx', n4(rx + by)]);
  return pairs;
}

const blended = (mode: string | undefined): Pairs => (mode && mode !== 'normal' ? [['style', `mix-blend-mode:${mode}`]] : []);

/**
 * A shape's fill (or stroke), drawn apart for each paint when one of them blends: like Figma's, a paint blends with
 * the ones under it and with everything behind the shape. Null when none does: they're drawn as one.
 */
function paintPieces(doc: SvgDoc, n: SvgNode, prop: 'fill' | 'stroke'): Pairs[] | null {
  const own = attr(n, BLEND_ATTR[prop]);
  if (own && own !== 'normal') return [blended(own)];
  const layers = attr(n, prop)?.startsWith('url(#mvs-') ? fillLayers(doc, n, prop) : null;
  if (!layers?.some((l) => l.blend && !l.hidden)) return null;
  return layers.filter((l) => !l.hidden).map((l) => [[prop, l.fill], [`${prop}-opacity`, n4(l.opacity)], ...blended(l.blend)] as Pairs);
}

/** Whether any of a shape's paints has a blend mode of its own. */
export const blendsApart = (doc: SvgDoc, n: SvgNode) => !!(paintPieces(doc, n, 'fill') ?? paintPieces(doc, n, 'stroke'));

/** A text's fill, one piece for each colour its letters have (the ones in its own first). */
function tintedFill(doc: SvgDoc, n: SvgNode, attrs: Pairs, tinted: NonNullable<ReturnType<typeof tintsOf>>): Piece[] {
  const own = inherited(doc, n, 'fill');
  const look = attrs.filter(([k]) => k !== 'd' && k !== 'fill' && k !== 'fill-opacity');
  const out: Piece[] = [];
  if (own !== 'none' && tinted.rest) {
    const d = tinted.rest + (own?.startsWith('url(') ? boxKeeper(attr(n, 'd') ?? '') : '');
    out.push({ tag: 'path', attrs: [['d', d], ...attrs.filter(([k]) => k !== 'd')], kids: [] });
  }
  // A text hidden with its fill's eye hides them all.
  if (inherited(doc, n, 'fill-opacity') === '0') return out;
  for (const { hex, alpha, blend, d } of tinted.tints) {
    if (hex === 'none') continue;
    const whole = d + (hex.startsWith('url(') ? boxKeeper(attr(n, 'd') ?? '') : '');
    out.push({ tag: 'path', attrs: [['d', whole], ...look, ['fill', hex], ['fill-opacity', n4(alpha)], ...blended(blend)], kids: [] });
  }
  return out;
}

/**
 * How a shape with its stroke inside or outside is drawn: its fill, then its stroke on that side, in a group carrying
 * what belongs to both (its effects, opacity, blend and turn). So is a text with letters in other colours: a fill for
 * each colour, then its stroke. Null for any other shape, which is drawn as it is.
 * `tag` and `pairs` are what the shape would be drawn with. `ring` gives the stroke as a filled outline instead, for
 * formats that can't cut a stroke (PDF, EPS, Android…).
 */
export function sideDrawing(doc: SvgDoc, n: SvgNode, tag: string, pairs: Pairs, ring?: (n: SvgNode) => string | null): Piece | null {
  const side = sideOf(doc, n);
  const tinted = tintsOf(n);
  const fills = paintPieces(doc, n, 'fill');
  const strokes = paintPieces(doc, n, 'stroke');
  const w = strokeWidthOf(doc, n);
  const styled = w ? styledStroke(n, w) : null;
  if (!side && !tinted && !fills && !strokes && !styled) return null;
  const geometry = pairs.filter(([k]) => GEOMETRY.has(k));
  const whole = pairs.filter(([k]) => WHOLE.has(k));
  const rest = pairs.filter(([k]) => !GEOMETRY.has(k) && !WHOLE.has(k));
  const fillLook = rest.filter(([k]) => !k.startsWith('stroke') && k !== 'vector-effect');
  const strokeLook = rest.filter(([k]) => !k.startsWith('fill') && k !== 'clip-rule');
  const without = (list: Pairs, ...names: string[]) => list.filter(([k]) => !names.includes(k));
  const kids: Piece[] = [];
  const with_ = (list: Pairs, more: Pairs): Pairs => [...list.filter(([k]) => !more.some((m) => m[0] === k)), ...more];
  for (const own of fills ?? [[]]) {
    const attrs = with_([...geometry, ...fillLook, ['stroke', 'none']], own);
    if (tinted) kids.push(...tintedFill(doc, n, attrs, tinted));
    else if (inherited(doc, n, 'fill') !== 'none') kids.push({ tag, attrs, kids: [] });
    // (Its letters in other colours are drawn once.)
    if (tinted) break;
  }
  // The stroke's pieces, once for each of its paints that's drawn apart.
  const stroked = (p: Piece): Piece[] => (strokes ?? [[]]).map((own) => ({ ...p, attrs: with_(p.attrs, own) }));
  const group = (...more: Piece[]): Piece => ({ tag: 'g', attrs: whole, kids: [...kids, ...more] });
  // A dynamic line or a brush (see strokeStyle): it runs along the outline, whatever side was set.
  if (styled) {
    const look = without(strokeLook, ...(styled.filled ? strokeLook.map(([k]) => k).filter((k) => k.startsWith('stroke')) : []));
    const paint = inherited(doc, n, 'stroke')!;
    const opacity = inherited(doc, n, 'stroke-opacity');
    return group(
      ...(strokes ?? [[]]).map((own): Piece => {
        if (!styled.filled) return { tag: 'path', attrs: with_([['d', styled.d], ...look, ['fill', 'none']], own), kids: [] };
        // The brush is filled with what the stroke is painted with.
        const as = own.map(([k, v]): [string, string] => [k.replace(/^stroke/, 'fill'), v]);
        return {
          tag: 'path',
          attrs: with_(
            [
              ['d', styled.d],
              ...look,
              ['fill', paint],
              ...(opacity ? ([['fill-opacity', opacity]] as Pairs) : []),
              ['fill-rule', 'nonzero'],
              ['stroke', 'none'],
            ],
            as,
          ),
          kids: [],
        };
      }),
    );
  }
  if (!side) return w ? group(...stroked({ tag, attrs: [...geometry, ...strokeLook, ['fill', 'none']], kids: [] })) : group();

  const own = resized(doc, n, drawsAsPath(n) ? 'path' : n.tag, side, w);
  if (own) return group(...stroked({ tag, attrs: [...own, ...strokeLook, ['fill', 'none']], kids: [] }));

  const d = ring?.(n);
  if (d) {
    const opacity = inherited(doc, n, 'stroke-opacity');
    const attrs: Pairs = [
      ['d', d],
      ['fill', inherited(doc, n, 'stroke')!],
      ['fill-rule', 'evenodd'],
      ['stroke', 'none'],
    ];
    if (opacity !== undefined) attrs.push(['fill-opacity', opacity]);
    return group({ tag: 'path', attrs, kids: [] });
  }

  const doubled: Piece = { tag, attrs: [...geometry, ...without(strokeLook, 'stroke-width'), ['stroke-width', n4(w * 2)], ['fill', 'none']], kids: [] };
  // (The blend goes on what's cut: inside, it would only blend with nothing.)
  const cut = (by: [string, string]): Piece[] =>
    stroked(doubled).map((p) => {
      const blend = p.attrs.filter(([k]) => k === 'style');
      return { tag: 'g', attrs: [by, ...blend], kids: [{ ...p, attrs: p.attrs.filter(([k]) => k !== 'style') }] };
    });
  const rule = inherited(doc, n, 'fill-rule') === 'evenodd';
  const id = `mvs-${side}-${n.id}-${hash(JSON.stringify([geometry, w, rule]))}`;
  if (side === 'inside') {
    const clip: Piece = {
      tag: 'clipPath',
      attrs: [['id', id]],
      kids: [{ tag, attrs: [...geometry, ...(rule ? ([['clip-rule', 'evenodd']] as Pairs) : [])], kids: [] }],
    };
    return group(clip, ...cut(['clip-path', `url(#${id})`]));
  }
  const b = shapeBounds(n);
  if (!b) return null;
  // Room for the stroke and its longest corner points.
  const room = w * Math.max(2, parseFloat(inherited(doc, n, 'stroke-miterlimit') ?? '4') || 4);
  const area: Pairs = [
    ['x', n4(b[0] - room)],
    ['y', n4(b[1] - room)],
    ['width', n4(b[2] - b[0] + 2 * room)],
    ['height', n4(b[3] - b[1] + 2 * room)],
  ];
  const mask: Piece = {
    tag: 'mask',
    attrs: [['id', id], ['maskUnits', 'userSpaceOnUse'], ...area],
    kids: [
      { tag: 'rect', attrs: [...area, ['fill', '#fff'], ['stroke', 'none']], kids: [] },
      { tag, attrs: [...geometry, ['fill', '#000'], ['fill-opacity', '1'], ['fill-rule', rule ? 'evenodd' : 'nonzero'], ['stroke', 'none']], kids: [] },
    ],
  };
  return group(mask, ...cut(['mask', `url(#${id})`]));
}
