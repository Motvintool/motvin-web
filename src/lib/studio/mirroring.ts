import { moveHandleIn, setAttrsOn } from './edit';
import { setPointSmooth } from './points';
import { fmt, type Point } from './pathData';
import { shapeHandles } from './shapes';
import { attr, parseSvg, type SvgNode } from './svgDoc';

/**
 * Figma's point mirroring: None (the two handles move on their own), Angle (they stay in a straight line) or Angle and
 * length (straight and the same length). A choice made in the panel is kept on the path by the point's place
 * (`data-mvs-nomirror` for None, `data-mvs-mirror="x y:angle;…"` for the other two), so a drag keeps to it; a point
 * with no choice kept is read from its handles.
 */
export type Mirroring = 'none' | 'angle' | 'length';
export const NOMIRROR_ATTR = 'data-mvs-nomirror';
export const MIRROR_ATTR = 'data-mvs-mirror';

const spot = (p: Point) => `${fmt(p[0], 2)} ${fmt(p[1], 2)}`;

/** The two handles of a path point (when it has both); `key` may be the point's or one of its handles'. */
export function pointHandles(node: SvgNode, key: string): { at: Point; a: { key: string; at: Point }; b: { key: string; at: Point } } | null {
  const handles = shapeHandles(node);
  // A picked curve handle stands for its point, like Figma keeps the point's mirroring on show while you drag one.
  const picked = handles.find((h) => h.key === key);
  const anchor = picked?.kind === 'control' ? picked.anchor : undefined;
  const me = anchor
    ? handles.find((h) => h.kind === 'point' && Math.hypot(h.at[0] - anchor[0], h.at[1] - anchor[1]) < 1e-6)
    : handles.find((h) => h.key === key && h.kind === 'point');
  if (!me) return null;
  const near = (p?: Point) => !!p && Math.hypot(p[0] - me.at[0], p[1] - me.at[1]) < 1e-6;
  const ctl = handles.filter((h) => h.kind === 'control' && near(h.anchor));
  return ctl.length === 2 ? { at: me.at, a: ctl[0], b: ctl[1] } : null;
}

/** Whether this point's handles are set apart by hand (None). */
export function isUnmirrored(node: SvgNode | undefined, at: Point): boolean {
  if (!node) return false;
  return (attr(node, NOMIRROR_ATTR) ?? '').split(';').includes(spot(at));
}

/** The mirroring chosen for a point in the panel (Angle or Angle and length), when one was. */
export function keptMirroring(node: SvgNode | undefined, at: Point): 'angle' | 'length' | undefined {
  if (!node) return undefined;
  const hit = (attr(node, MIRROR_ATTR) ?? '').split(';').find((s) => s.startsWith(`${spot(at)}:`));
  const mode = hit?.split(':')[1];
  return mode === 'angle' || mode === 'length' ? mode : undefined;
}

/** What a point's mirroring is now. */
export function mirroringOf(node: SvgNode, key: string): Mirroring | null {
  const h = pointHandles(node, key);
  if (!h) return null;
  if (isUnmirrored(node, h.at)) return 'none';
  const kept = keptMirroring(node, h.at);
  if (kept) return kept;
  const u: Point = [h.a.at[0] - h.at[0], h.a.at[1] - h.at[1]];
  const v: Point = [h.b.at[0] - h.at[0], h.b.at[1] - h.at[1]];
  const [lu, lv] = [Math.hypot(...u), Math.hypot(...v)];
  if (lu < 1e-6 || lv < 1e-6) return 'none';
  if ((u[0] * v[0] + u[1] * v[1]) / (lu * lv) > -0.9986) return 'none';
  return Math.abs(lu - lv) <= Math.max(lu, lv) * 0.01 ? 'length' : 'angle';
}

/**
 * Sets a point's mirroring: Angle lines the second handle up with the first, Angle and length makes them equal too,
 * and the choice is kept for the drags to come. On a corner point (no handles yet) Angle or Angle and length first
 * pulls handles out along its lines, like Figma.
 */
export function setMirroring(source: string, id: number, key: string, mode: Mirroring): string {
  let node = parseSvg(source).nodes[id];
  let h = node ? pointHandles(node, key) : null;
  if (node && !h && mode !== 'none' && node.tag === 'path' && key.endsWith(':end')) {
    const d = setPointSmooth(attr(node, 'd') ?? '', Number(key.split(':')[0]), true);
    if (!d) return source;
    source = setAttrsOn(source, [id], { d });
    node = parseSvg(source).nodes[id];
    h = node ? pointHandles(node, key) : null;
  }
  if (!node || !h) return source;
  const list = (attr(node, NOMIRROR_ATTR) ?? '').split(';').filter((s) => s && s !== spot(h.at));
  const kept = (attr(node, MIRROR_ATTR) ?? '').split(';').filter((s) => s && !s.startsWith(`${spot(h.at)}:`));
  if (mode !== 'none') kept.push(`${spot(h.at)}:${mode}`);
  let out = setAttrsOn(source, [id], {
    [NOMIRROR_ATTR]: mode === 'none' ? [...list, spot(h.at)].join(';') : list.join(';') || null,
    [MIRROR_ATTR]: kept.join(';') || null,
  });
  if (mode === 'none') return out;
  const u: Point = [h.a.at[0] - h.at[0], h.a.at[1] - h.at[1]];
  const lu = Math.hypot(...u);
  const lv = Math.hypot(h.b.at[0] - h.at[0], h.b.at[1] - h.at[1]);
  if (lu < 1e-6) return out;
  const len = mode === 'length' ? (lu + lv) / 2 : lv;
  if (mode === 'length') out = moveHandleIn(out, id, h.a.key, [h.at[0] + (u[0] / lu) * len, h.at[1] + (u[1] / lu) * len]);
  return moveHandleIn(out, id, h.b.key, [h.at[0] - (u[0] / lu) * len, h.at[1] - (u[1] / lu) * len]);
}
