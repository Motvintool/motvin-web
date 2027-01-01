import { effectReach } from './backdrop';
import { setPlaces, type Rect, type SetPlace } from './setBox';
import type { Piece } from './strokeSide';
import { attr, parseSvg, type SvgDoc, type SvgNode } from './svgDoc';
import { SET_LOOK } from './variantNotes';
import type { SetLook } from './variants';
import { filterChain, liveValue, parseLive, type LiveEffect } from './warp';

/**
 * A component set's own look, like Figma's: its fill and stroke, and its opacity and effects, which work on the box and
 * the variants together. It's never on the variants themselves, so their instances don't have it.
 */

/** The effects a set can have (the ones a filter draws). */
export const SET_EFFECTS = new Set(['soft', 'inner', 'blur', 'glow', 'grain', 'texture']);

// (A look is kept as "k=v;k=v", so the list's own ";" goes in as "|".)
export const setEffects = (look?: SetLook): LiveEffect[] => parseLive(look?.effects?.replace(/\|/g, ';')).filter((e) => SET_EFFECTS.has(e.kind));
export const effectsText = (list: LiveEffect[]): string | undefined => liveValue(list).replace(/;/g, '|') || undefined;
export const setOpacity = (look?: SetLook): number => {
  const v = Number(look?.opacity ?? 1);
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
};
/** Whether the box and its variants have to be drawn as one. */
export const asOne = (look?: SetLook): boolean => setOpacity(look) < 1 || setEffects(look).some((e) => !e.off);

const paint = (v?: string) => (v && /^(?:#[0-9a-f]{3,8}|currentColor|[a-z]+)$/i.test(v) ? v : null);
const n4 = (v: number) => String(Math.round(v * 1e4) / 1e4 || 0);

function pieceOf(doc: SvgDoc, n: SvgNode): Piece {
  return { tag: n.tag, attrs: n.attrs.map((a) => [a.name, a.value]), kids: n.children.map((c) => pieceOf(doc, doc.nodes[c])) };
}

/** The effects as a filter, drawn in `box` and as far round it as they reach. */
export function lookFilter(list: LiveEffect[], id: string, box: Rect): Piece | null {
  const chain = filterChain(
    list.filter((e) => !e.off && SET_EFFECTS.has(e.kind)),
    () => box,
  );
  if (!chain) return null;
  const r = effectReach(chain) + 1;
  const d = parseSvg(`<svg>${chain}</svg>`);
  return {
    tag: 'filter',
    attrs: [
      ['id', id],
      ['filterUnits', 'userSpaceOnUse'],
      ['x', n4(box[0] - r)],
      ['y', n4(box[1] - r)],
      ['width', n4(box[2] - box[0] + 2 * r)],
      ['height', n4(box[3] - box[1] + 2 * r)],
      ['color-interpolation-filters', 'sRGB'],
    ],
    kids: d.root!.children.map((c) => pieceOf(d, d.nodes[c])),
  };
}

export type SetWrap = {
  key: string;
  /** Its variants' groups, all in the same place in the drawing. */
  ids: number[];
  /** Its opacity and filter, on a group round it all (none: it needs no group). */
  attrs: [string, string][];
  /** The same, as the card draws them: its opacity and its effects (see the gl renderer). */
  opacity: number;
  effects: LiveEffect[];
  defs: Piece[];
  under: Piece[];
  over: Piece[];
  /** Just a fill and a stroke, with nothing of the drawing behind it: the editor draws those itself. */
  plain: boolean;
};

/** How a set's box and group are drawn, in units `u` canvas pixels big. `room`: what its variants take up. */
export function drawSet(s: SetPlace, rect: Rect, u: number, room: Rect[]): Omit<SetWrap, 'ids' | 'plain'> {
  const look = s.look ?? {};
  const [fill, stroke] = [paint(look.fill), paint(look.stroke)];
  const width = Math.max(0, Number(look.width ?? 1) || 0) / u;
  const at: [string, string][] = [
    ['x', n4(rect[0])],
    ['y', n4(rect[1])],
    ['width', n4(rect[2] - rect[0])],
    ['height', n4(rect[3] - rect[1])],
    ['rx', n4(Math.max(0, Number(look.radius ?? 5) || 0) / u)],
    ...(s.angle ? ([['transform', `rotate(${n4(s.angle)} ${n4((rect[0] + rect[2]) / 2)} ${n4((rect[1] + rect[3]) / 2)})`]] as [string, string][]) : []),
  ];
  const all = [turnedBounds(rect, s.angle), ...room];
  const box: Rect = [
    Math.min(...all.map((r) => r[0])) - width,
    Math.min(...all.map((r) => r[1])) - width,
    Math.max(...all.map((r) => r[2])) + width,
    Math.max(...all.map((r) => r[3])) + width,
  ];
  const id = `set-${s.key.replace(/[^\w-]/g, '')}-fx`;
  const filter = lookFilter(setEffects(look), id, box);
  const opacity = setOpacity(look);
  return {
    key: s.key,
    opacity,
    effects: setEffects(look).filter((e) => !e.off),
    attrs: [...(opacity < 1 ? ([['opacity', n4(opacity)]] as [string, string][]) : []), ...(filter ? ([['filter', `url(#${id})`]] as [string, string][]) : [])],
    defs: filter ? [filter] : [],
    under: fill ? [{ tag: 'rect', attrs: [...at, ['fill', fill], ['stroke', 'none']], kids: [] }] : [],
    over: stroke && width ? [{ tag: 'rect', attrs: [...at, ['fill', 'none'], ['stroke', stroke], ['stroke-width', n4(width)]], kids: [] }] : [],
  };
}

const kept = new WeakMap<SvgDoc, SetWrap[]>();
/** An artboard's component sets with a look of their own. (A loose layer's set is the canvas's to draw.) */
export function setWraps(doc: SvgDoc): SetWrap[] {
  const had = kept.get(doc);
  if (had) return had;
  let out: SetWrap[] = [];
  if (doc.root && doc.source.includes(`${SET_LOOK}="`) && attr(doc.root, 'overflow') !== 'visible') {
    const first = doc.root.children.find((c) => doc.shapes.some((n) => n.id === c) || doc.nodes[c].tag === 'g');
    out = setPlaces([{ id: 'one', x: 0, y: 0, source: doc.source }]).flatMap((s) => {
      if (!s.look) return [];
      const parent = doc.nodes[s.mains[0].node]?.parent;
      const ids = s.mains.map((m) => m.node).filter((id) => doc.nodes[id]?.parent === parent);
      const u = (s.page[2] - s.page[0]) / (s.rect[2] - s.rect[0]);
      const wrap = drawSet(
        s,
        s.rect,
        u,
        s.mains.map((m) => m.rect),
      );
      return [{ ...wrap, ids, plain: !wrap.attrs.length && ids[0] === first }];
    });
  }
  kept.set(doc, out);
  return out;
}

/** What an open variant is drawn with while the rest of its loose set is a picture under it. */
export function memberLook(look: SetLook | undefined, box: Rect): { opacity: number; filter: Piece | null; effects: LiveEffect[] } {
  // (The picture has its shadow already; one inside the edge is the box's, when that has a fill.)
  const list = setEffects(look).filter((e) => (e.kind === 'inner' ? !paint(look?.fill) : e.kind !== 'soft' && e.kind !== 'glow'));
  return { opacity: setOpacity(look), filter: lookFilter(list, 'set-open-fx', box), effects: list.filter((e) => !e.off) };
}

/** The upright box round a turned one. */
export function turnedBounds(r: Rect, angle: number): Rect {
  if (!angle) return r;
  const a = (angle * Math.PI) / 180;
  const [w, h] = [r[2] - r[0], r[3] - r[1]];
  const [c, s] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))];
  const [hw, hh] = [(w * c + h * s) / 2, (w * s + h * c) / 2];
  const [cx, cy] = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
  return [cx - hw, cy - hh, cx + hw, cy + hh];
}
