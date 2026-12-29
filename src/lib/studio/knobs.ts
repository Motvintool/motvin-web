import { attr, parseSvg, type SvgNode } from './svgDoc';
import { fmt, type Point } from './pathData';
import { ARC_ATTR, arcOf, RADIUS_ATTR } from './shapes';
import { setSpiky, spikyFrame, spikyOf } from './logo';
import { setAttrsOn } from './edit';

/**
 * The dots on a picked circle, polygon or star, like Figma's: an arc's sweep, start and hole; a polygon's or star's
 * number of points, corner radius and (a star) how deep its points go. Each works on the shape's own frame (turned
 * back flat).
 */
export type KnobKind = 'sweep' | 'start' | 'hole' | 'count' | 'inner' | 'round';
export type Knob = { kind: KnobKind; at: Point; label: string };

const num = (n: SvgNode, k: string) => parseFloat(attr(n, k) ?? '0') || 0;
const radii = (n: SvgNode): [number, number] => (n.tag === 'circle' ? [num(n, 'r'), num(n, 'r')] : [num(n, 'rx'), num(n, 'ry')]);
const turnOf = (deg: number) => ((deg % 360) + 360) % 360;
const pointsOf = (n: SvgNode): Point[] => {
  const v = (attr(n, 'points') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return Array.from({ length: Math.floor(v.length / 2) }, (_, i) => [v[i * 2], v[i * 2 + 1]]);
};
/** The first corner: the way in to the middle, half its angle's sine and tangent, and the length of its sides. */
function topCorner(pts: Point[], mid: Point) {
  const [p, a, b] = [pts[0], pts[pts.length - 1], pts[1]];
  const unit = (q: Point): Point => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
  };
  const [ua, ub, dir] = [unit(a), unit(b), unit(mid)];
  const half = Math.acos(Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1]))) / 2;
  const side = Math.min(Math.hypot(a[0] - p[0], a[1] - p[1]), Math.hypot(b[0] - p[0], b[1] - p[1]));
  return { p, dir, sin: Math.sin(half), max: (side / 2) * Math.tan(half) };
}

/** `far`: how far in from its corner the radius dot sits at least, so it can be grabbed. */
export function knobsOf(n: SvgNode | undefined, far: number): Knob[] {
  if (!n || attr(n, 'transform')) return [];
  if (n.tag === 'ellipse' || n.tag === 'circle') {
    const [cx, cy] = [num(n, 'cx'), num(n, 'cy')];
    const [rx, ry] = radii(n);
    if (rx <= 0 || ry <= 0) return [];
    const arc = arcOf(n);
    const at = (k: number, deg: number): Point => [cx + rx * k * Math.cos((deg * Math.PI) / 180), cy + ry * k * Math.sin((deg * Math.PI) / 180)];
    if (!arc) return [{ kind: 'sweep', at: at(0.8, 0), label: 'Arc' }];
    const band = arc.ratio + (1 - arc.ratio) * 0.8;
    const end = arc.start + arc.sweep * 360;
    return [
      { kind: 'hole', at: at(arc.ratio, arc.start + arc.sweep * 180), label: 'Ratio' },
      ...(arc.sweep < 1 ? [{ kind: 'start' as const, at: at(band, arc.start), label: 'Start' }] : []),
      { kind: 'sweep', at: at(band, end), label: 'Sweep' },
    ];
  }
  const spec = spikyOf(n);
  const frame = spec && spikyFrame(n);
  const pts = spec ? pointsOf(n) : [];
  if (!spec || !frame || pts.length < 3) return [];
  const c = topCorner(pts, frame.mid);
  const r = Math.min(num(n, RADIUS_ATTR), c.max);
  const room = Math.hypot(frame.mid[0] - c.p[0], frame.mid[1] - c.p[1]);
  const into = Math.min(room, Math.max(far, c.sin > 1e-6 ? r / c.sin : 0));
  return [
    { kind: 'round', at: [c.p[0] + c.dir[0] * into, c.p[1] + c.dir[1] * into], label: 'Radius' },
    { kind: 'count', at: pts[spec.kind === 'star' ? 2 : 1], label: 'Count' },
    ...(spec.kind === 'star' ? [{ kind: 'inner' as const, at: pts[1], label: 'Ratio' }] : []),
  ];
}

/** The shape with one of its dots dragged to `p`. `step`: Shift, angles go in steps of 15°. Also says what to show. */
export function turnKnob(source: string, id: number, kind: KnobKind, p: Point, step: boolean): { source: string; text: string } {
  const n = parseSvg(source).nodes[id];
  if (!n) return { source, text: '' };
  if (kind === 'sweep' || kind === 'start' || kind === 'hole') {
    const [rx, ry] = radii(n);
    const [ux, uy] = [(p[0] - num(n, 'cx')) / rx, (p[1] - num(n, 'cy')) / ry];
    const arc = arcOf(n) ?? { start: 0, sweep: 1, ratio: 0 };
    let deg = turnOf((Math.atan2(uy, ux) * 180) / Math.PI);
    if (step) deg = Math.round(deg / 15) * 15;
    if (kind === 'start') arc.start = turnOf(deg);
    else if (kind === 'hole') arc.ratio = Math.min(0.99, Math.max(0, Math.hypot(ux, uy)));
    else {
      const s = turnOf(deg - arc.start) / 360;
      arc.sweep = s < 0.004 ? 1 : s;
    }
    const plain = arc.sweep >= 1 && arc.ratio <= 0.005;
    const value = plain ? null : `${fmt(arc.start, 2)} ${fmt(arc.sweep, 4)} ${fmt(arc.ratio, 4)}`;
    const text =
      kind === 'start'
        ? `Start ${Math.round(arc.start)}°`
        : kind === 'hole'
          ? `Ratio ${Math.round(arc.ratio * 100)}%`
          : `Sweep ${Math.round(arc.sweep * 100)}%`;
    return { source: setAttrsOn(source, [id], { [ARC_ATTR]: value }), text };
  }
  const frame = spikyFrame(n);
  const spec = spikyOf(n);
  if (!frame || !spec) return { source, text: '' };
  const [ux, uy] = [(p[0] - frame.mid[0]) / frame.sx, (p[1] - frame.mid[1]) / frame.sy];
  if (kind === 'inner') {
    const ratio = Math.min(0.99, Math.max(0.05, Math.hypot(ux, uy)));
    return { source: setSpiky(source, id, { ratio }), text: `Ratio ${Math.round(ratio * 100)}%` };
  }
  if (kind === 'count') {
    // The second point sits a turn over the count from the top: following the pointer round gives the count.
    const from = Math.abs((Math.atan2(ux, -uy) * 180) / Math.PI);
    const count = Math.min(60, Math.max(3, Math.round(360 / Math.max(from, 6))));
    return { source: count === spec.count ? source : setSpiky(source, id, { count }), text: `Count ${count}` };
  }
  const c = topCorner(pointsOf(n), frame.mid);
  const along = (p[0] - c.p[0]) * c.dir[0] + (p[1] - c.p[1]) * c.dir[1];
  const r = Math.min(c.max, Math.max(0, along * c.sin));
  return { source: setAttrsOn(source, [id], { [RADIUS_ATTR]: r > 0.005 ? fmt(r, 2) : null }), text: `Radius ${fmt(r, 1)}` };
}
