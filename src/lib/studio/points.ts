import { parsePath, serializePath, type Point, type Segment } from './pathData';
import { moveHandleIn, type EditResult } from './edit';
import { shapeHandles } from './shapes';
import { applyEdits, attr, parseSvg, removeNodeEdit, setAttrEdit, type TextEdit } from './svgDoc';

/**
 * Point tools of vector edit mode, like Figma's: make a point sharp or smooth, and join two end points. They work
 * on a path's own segments (M, L, C and Z), so point keys like `3:end` stay the same.
 */

const simple = (segs: Segment[]) => segs.every((s) => s.cmd === 'M' || s.cmd === 'L' || s.cmd === 'C' || s.cmd === 'Z');
const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const copy = (segs: Segment[]): Segment[] =>
  segs.map((s) => ({ cmd: s.cmd, rel: false, end: s.end && [...s.end], c1: s.c1 && [...s.c1], c2: s.c2 && [...s.c2] }) as Segment);

/** Where each segment starts. */
function starts(segs: Segment[]): Point[] {
  const out: Point[] = [];
  let cur: Point = [0, 0];
  let sub: Point = [0, 0];
  for (const s of segs) {
    out.push(cur);
    if (s.cmd === 'Z') cur = sub;
    else {
      cur = s.end!;
      if (s.cmd === 'M') sub = cur;
    }
  }
  return out;
}

/** The subpath around segment `i`: its M index and the index after its last segment. */
function subOf(segs: Segment[], i: number): [number, number] {
  let m = i;
  while (m > 0 && segs[m].cmd !== 'M') m--;
  let e = i + 1;
  while (e < segs.length && segs[e].cmd !== 'M') e++;
  return [m, e];
}

/**
 * The segment coming into point `index` and the one going out of it (either may be missing at a line's ends).
 * A closing Z that draws a line gets written out as a real line first, so it can bend.
 */
function sides(segs: Segment[], index: number): { inn: number | null; out: number | null } {
  const [m, e] = subOf(segs, index);
  const closed = segs[e - 1]?.cmd === 'Z';
  const start = segs[m].end!;
  const writeClose = () => {
    const z = e - 1;
    const last = segs[z - 1];
    if (last?.end && !same(last.end, start)) segs.splice(z, 0, { cmd: 'L', rel: false, end: [...start] as Point });
  };
  if (closed) writeClose();
  const [, e2] = subOf(segs, index);
  const lastDraw = closed ? e2 - 2 : e2 - 1;
  if (index === m) return { inn: closed ? lastDraw : null, out: m + 1 < e2 && segs[m + 1].cmd !== 'Z' ? m + 1 : null };
  const out = index + 1 <= lastDraw ? index + 1 : closed ? m + 1 : null;
  return { inn: index, out: out === index ? null : out };
}

/** Whether a path point has curve handles that aren't sitting on it. */
export function isSmoothPoint(d: string, index: number): boolean {
  const segs = parsePath(d);
  if (!simple(segs) || !segs[index]?.end) return false;
  const work = copy(segs);
  const { inn, out } = sides(work, index);
  const p = work[index].end!;
  return Boolean((inn !== null && work[inn].c2 && !same(work[inn].c2!, p)) || (out !== null && work[out].c1 && !same(work[out].c1!, p)));
}

/**
 * Makes point `index` (the end of that segment) smooth or sharp, like Figma's double-click on a point. Smooth gives
 * it handles in line with its neighbours, a third of the way to each; sharp pulls its handles back onto it, and a
 * curve left with no bend becomes a straight line. Gives the new path data, or null when it can't.
 */
export function setPointSmooth(d: string, index: number, smooth: boolean): string | null {
  const segs0 = parsePath(d);
  if (!simple(segs0) || !segs0[index]?.end) return null;
  const segs = copy(segs0);
  const { inn, out } = sides(segs, index);
  const p = segs[index].end!;
  const st = starts(segs);
  if (smooth) {
    const prev = inn !== null ? st[inn] : null;
    const next = out !== null ? segs[out].end! : null;
    if (!prev && !next) return null;
    const a = prev ?? p;
    const b = next ?? p;
    let tx = b[0] - a[0];
    let ty = b[1] - a[1];
    const tl = Math.hypot(tx, ty) || 1;
    [tx, ty] = [tx / tl, ty / tl];
    if (inn !== null && prev) {
      const s = segs[inn];
      const len = Math.hypot(p[0] - prev[0], p[1] - prev[1]) / 3;
      if (s.cmd !== 'C') s.c1 = lerp(prev, p, 1 / 3);
      s.cmd = 'C';
      s.c2 = [p[0] - tx * len, p[1] - ty * len];
    }
    if (out !== null && next) {
      const s = segs[out];
      const len = Math.hypot(next[0] - p[0], next[1] - p[1]) / 3;
      if (s.cmd !== 'C') s.c2 = lerp(p, next, 2 / 3);
      s.cmd = 'C';
      s.c1 = [p[0] + tx * len, p[1] + ty * len];
    }
  } else {
    if (inn !== null && segs[inn].cmd === 'C') segs[inn].c2 = [...p] as Point;
    if (out !== null && segs[out].cmd === 'C') segs[out].c1 = [...p] as Point;
  }
  // A curve whose handles lie on the straight line between its ends (in order) is a straight line.
  const st2 = starts(segs);
  const onLine = (q: Point, a: Point, b: Point) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) return same(q, a);
    const cross = ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / len;
    const t = ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / (len * len);
    return Math.abs(cross) < 0.005 && t > -1e-3 && t < 1 + 1e-3;
  };
  segs.forEach((s, i) => {
    if (!smooth && s.cmd === 'C' && onLine(s.c1!, st2[i], s.end!) && onLine(s.c2!, st2[i], s.end!)) {
      s.cmd = 'L';
      delete s.c1;
      delete s.c2;
    }
  });
  return serializePath(segs);
}

/** Splits segments into subpaths, each starting with its M. */
function subpaths(segs: Segment[]): Segment[][] {
  const out: Segment[][] = [];
  for (const s of segs) {
    if (s.cmd === 'M' || !out.length) out.push([]);
    out[out.length - 1].push(s);
  }
  return out;
}

/** The same open subpath drawn the other way round. */
function reversed(sub: Segment[]): Segment[] {
  const st = starts(sub);
  const out: Segment[] = [{ cmd: 'M', rel: false, end: [...sub[sub.length - 1].end!] as Point }];
  for (let i = sub.length - 1; i >= 1; i--) {
    const s = sub[i];
    const to = st[i];
    out.push(s.cmd === 'C' ? { cmd: 'C', rel: false, c1: s.c2, c2: s.c1, end: to } : { cmd: 'L', rel: false, end: to });
  }
  return out;
}

export type EndRef = { id: number; key: string };

/**
 * Joins two end points, like Figma's ⌘J: the two ends of one line close it into a loop; ends of two lines (in one
 * path or two) become one line through a new straight piece. Two paths become one, kept at the first one's place.
 */
export function joinEnds(source: string, a: EndRef, b: EndRef): EditResult | null {
  const doc = parseSvg(source);
  const na = doc.nodes[a.id];
  const nb = doc.nodes[b.id];
  if (na?.tag !== 'path' || nb?.tag !== 'path') return null;
  const parse = (n: typeof na) => copy(parsePath(attr(n, 'd') ?? ''));
  const segsA = parse(na);
  if (!simple(segsA)) return null;
  const segsB = a.id === b.id ? segsA : parse(nb);
  if (!simple(segsB)) return null;
  const idx = (k: string) => Number(k.split(':')[0]);
  /** Which open subpath an end point belongs to, and whether it's that subpath's start. */
  const locate = (segs: Segment[], key: string) => {
    if (!key.endsWith(':end')) return null;
    const i = idx(key);
    let base = 0;
    const subs = subpaths(segs);
    for (let si = 0; si < subs.length; si++) {
      const sub = subs[si];
      const last = base + sub.length - 1;
      if (i >= base && i <= last) {
        if (sub[sub.length - 1].cmd === 'Z' || sub.length < 2) return null;
        if (i === base) return { si, sub, atStart: true };
        if (i === last) return { si, sub, atStart: false };
        return null;
      }
      base += sub.length;
    }
    return null;
  };
  const la = locate(segsA, a.key);
  const lb = locate(segsB, b.key);
  if (!la || !lb) return null;
  let joined: Segment[];
  const oneLine = a.id === b.id && la.si === lb.si;
  if (oneLine) {
    if (la.atStart === lb.atStart) return null;
    // The two ends of one line: close it (with a straight piece unless they already meet).
    const sub = la.sub;
    const startP = sub[0].end!;
    const endP = sub[sub.length - 1].end!;
    joined = same(startP, endP) ? [...sub.slice(0, -1), { ...sub[sub.length - 1] }, { cmd: 'Z', rel: false }] : [...sub, { cmd: 'Z', rel: false }];
  } else {
    // First line ends at A, second line starts at B, joined by a straight piece (or just meeting, if they touch).
    const first = la.atStart ? reversed(la.sub) : la.sub;
    const second = lb.atStart ? lb.sub : reversed(lb.sub);
    const tail = second.slice(1);
    const meet = same(first[first.length - 1].end!, second[0].end!);
    joined = [...first, ...(meet ? [] : [{ cmd: 'L' as const, rel: false, end: [...second[0].end!] as Point }]), ...tail];
  }
  const restA = subpaths(segsA).filter((_, si) => si !== la.si && !(a.id === b.id && si === lb.si));
  const restB = a.id === b.id ? [] : subpaths(segsB).filter((_, si) => si !== lb.si);
  const d = serializePath([...joined, ...restA.flat(), ...restB.flat()]);
  const edits: TextEdit[] = [];
  edits.push(setAttrEdit(na, 'd', d));
  if (a.id !== b.id) edits.push(removeNodeEdit(source, nb));
  const out = applyEdits(source, edits);
  const keep = a.id !== b.id && b.id < a.id ? a.id - 1 : a.id;
  return { source: out, select: [keep] };
}

/**
 * Moves picked points through `f` (a resize or turn of the points' box, like Figma's box round picked points). A
 * path point's curve handles go through `f` too, so curves keep their shape.
 */
export function transformPointsIn(source: string, refs: EndRef[], f: (p: Point) => Point): string {
  const base = parseSvg(source);
  const fx = (n: number) => Number(n.toFixed(4));
  const ends: { id: number; key: string; at: Point }[] = [];
  const controls = new Map<string, { id: number; key: string; at: Point }>();
  for (const r of refs) {
    const node = base.nodes[r.id];
    if (!node) continue;
    const hs = shapeHandles(node);
    const h = hs.find((x) => x.key === r.key);
    if (!h) continue;
    const to = f(h.at);
    ends.push({ ...r, at: [fx(to[0]), fx(to[1])] });
    if (node.tag !== 'path' || !r.key.endsWith(':end')) continue;
    const i = Number(r.key.split(':')[0]);
    for (const key of [`${i}:c2`, `${i + 1}:c1`]) {
      const c = hs.find((x) => x.key === key);
      if (c) {
        const t = f(c.at);
        controls.set(`${r.id}/${key}`, { id: r.id, key, at: [fx(t[0]), fx(t[1])] });
      }
    }
  }
  let out = source;
  // Points first (their handles ride along), then the handles land where they belong.
  for (const e of ends) out = moveHandleIn(out, e.id, e.key, e.at);
  for (const c of controls.values()) out = moveHandleIn(out, c.id, c.key, c.at);
  return out;
}

/** The straight corner at point `index`: where it is and the two lines' far ends, or null for a curve or a line end. */
function cornerOf(segs: Segment[], index: number) {
  const work = copy(segs);
  if (!simple(work) || !work[index]?.end) return null;
  const { inn, out } = sides(work, index);
  if (inn === null || out === null || work[inn].cmd !== 'L' || work[out].cmd !== 'L') return null;
  const st = starts(work);
  return { work, inn, out, p: work[index].end!, prev: st[inn], next: work[out].end! };
}

/** The most a point's corner can be rounded by: so the curve fits on both of its lines. 0 when it can't be rounded. */
export const maxCornerRadius = (d: string, index: number): number => radiusRoom(parsePath(d), index);
function radiusRoom(segs: Segment[], index: number): number {
  const c = cornerOf(segs, index);
  if (!c) return 0;
  const { p, prev, next } = c;
  const l1 = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
  const l2 = Math.hypot(next[0] - p[0], next[1] - p[1]);
  const turn = Math.acos(Math.max(-1, Math.min(1, ((p[0] - prev[0]) * (next[0] - p[0]) + (p[1] - prev[1]) * (next[1] - p[1])) / (l1 * l2 || 1))));
  if (turn < 1e-3 || turn > Math.PI - 1e-3) return 0;
  // The curve meets each line `r * tan(turn / 2)` from the corner.
  return Math.min(l1, l2) / Math.tan(turn / 2);
}

/**
 * A sharp corner's round-dot, like Illustrator's live corners: the corner, the way into it (half-way between its two
 * lines) and how a distance along that way turns into a radius (the dot sits where the round's centre will be).
 * Null when the point can't be rounded.
 */
export function cornerWidget(d: string, index: number): { at: Point; dir: Point; perRadius: number; max: number } | null {
  const c = cornerOf(parsePath(d), index);
  const max = maxCornerRadius(d, index);
  if (!c || max <= 0) return null;
  const { p, prev, next } = c;
  const a: Point = [prev[0] - p[0], prev[1] - p[1]];
  const b: Point = [next[0] - p[0], next[1] - p[1]];
  const la = Math.hypot(a[0], a[1]);
  const lb = Math.hypot(b[0], b[1]);
  const m: Point = [a[0] / la + b[0] / lb, a[1] / la + b[1] / lb];
  const lm = Math.hypot(m[0], m[1]);
  if (lm < 1e-9) return null;
  // Half the corner's inside angle: the round's centre is r / sin(half) from the corner.
  const half = Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (la * lb)))) / 2;
  return { at: p, dir: [m[0] / lm, m[1] / lm], perRadius: 1 / Math.sin(half), max };
}

/**
 * Rounds the sharp corner at point `index` with radius `r`, like Figma's corner radius for one point: the corner
 * becomes a round curve meeting both lines. Gives the new path data, or null when that point isn't a straight corner.
 */
export function roundPoint(d: string, index: number, r: number): string | null {
  const c = cornerOf(parsePath(d), index);
  if (!c || r <= 0) return null;
  const { work, inn, p, prev, next } = c;
  const r2 = Math.min(r, maxCornerRadius(d, index));
  if (r2 <= 1e-6) return null;
  const l1 = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
  const l2 = Math.hypot(next[0] - p[0], next[1] - p[1]);
  const u1: Point = [(p[0] - prev[0]) / l1, (p[1] - prev[1]) / l1];
  const u2: Point = [(next[0] - p[0]) / l2, (next[1] - p[1]) / l2];
  const turn = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
  const t = Math.min(l1, l2, r2 * Math.tan(turn / 2));
  const h = (4 / 3) * Math.tan(turn / 4) * r2;
  const fx = (n: number) => Number(n.toFixed(4));
  const a: Point = [fx(p[0] - u1[0] * t), fx(p[1] - u1[1] * t)];
  const b: Point = [fx(p[0] + u2[0] * t), fx(p[1] + u2[1] * t)];
  const curve: Segment = { cmd: 'C', rel: false, c1: [fx(a[0] + u1[0] * h), fx(a[1] + u1[1] * h)], c2: [fx(b[0] - u2[0] * h), fx(b[1] - u2[1] * h)], end: b };
  work[inn].end = a;
  if (work[index].cmd === 'M') work[index].end = b; // a loop's start: it moves to where the curve ends
  work.splice(inn + 1, 0, curve);
  // A loop's closing line that now has nothing left to draw.
  return serializePath(work.filter((s, i) => !(s.cmd === 'L' && i > 0 && work[i - 1].end && same(work[i - 1].end!, s.end!))));
}

/**
 * A rounded corner, like Figma keeps it: point `index` is one end of a round that joins two straight lines (as
 * `roundPoint` makes it). Gives the path with that corner sharp again, the corner's point index there, and the round's
 * radius; null when the point isn't the end of such a round.
 */
export function roundedCorner(d: string, index: number): { sharp: string; corner: number; r: number } | null {
  const work = copy(parsePath(d));
  if (!simple(work) || !work[index]?.end) return null;
  const st = starts(work);
  // The round: the curve ending at this point, or the one starting from it.
  const tryCurve = (k: number) => {
    const seg = work[k];
    if (seg?.cmd !== 'C') return null;
    const [m] = subOf(work, k);
    const a = st[k];
    const b = seg.end!;
    const aIdx = k - 1 === m ? m : k - 1;
    const probe = copy(work);
    const inA = sides(probe, aIdx).inn;
    const outB = sides(probe, k).out;
    if (inA === null || outB === null) return null;
    const st2 = starts(probe);
    // The round's own tangents: its handles (a round's handles run along the corner's two lines).
    const t1: Point = [seg.c1![0] - a[0], seg.c1![1] - a[1]];
    const t2: Point = [b[0] - seg.c2![0], b[1] - seg.c2![1]];
    const h1 = Math.hypot(t1[0], t1[1]);
    const h2 = Math.hypot(t2[0], t2[1]);
    if (h1 < 1e-9 || h2 < 1e-9) return null;
    const along = (q: Point, o: Point, u: Point) => {
      const l = Math.hypot(u[0], u[1]);
      if (l < 1e-9) return false;
      const v: Point = [q[0] - o[0], q[1] - o[1]];
      // Same line and same way on: the line runs into the round (or on out of it).
      return Math.abs(v[0] * u[1] - v[1] * u[0]) / l <= 1e-3 * Math.max(1, Math.hypot(v[0], v[1])) && v[0] * u[0] + v[1] * u[1] > 0;
    };
    // Each side's line goes on into the round; at the most round, a line is used up and the next one meets the round
    // at an angle, so that side gets a new line instead.
    const lineA = probe[inA].cmd === 'L' && along(seg.c1!, a, [a[0] - st2[inA][0], a[1] - st2[inA][1]]);
    const lineB = probe[outB].cmd === 'L' && along(probe[outB].end!, b, t2);
    // The corner: where the two tangents meet.
    const den = t1[0] * t2[1] - t1[1] * t2[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((b[0] - a[0]) * t2[1] - (b[1] - a[1]) * t2[0]) / den;
    if (t <= 0) return null;
    const p: Point = [a[0] + t1[0] * t, a[1] + t1[1] * t];
    const ta = Math.hypot(p[0] - a[0], p[1] - a[1]);
    const tb = Math.hypot(p[0] - b[0], p[1] - b[1]);
    const turn = Math.acos(Math.max(-1, Math.min(1, (t1[0] * t2[0] + t1[1] * t2[1]) / (h1 * h2))));
    if (turn < 1e-6) return null;
    const r = ta / Math.tan(turn / 2);
    if (!lineA || !lineB) {
      // Without both lines, only a true round counts (as roundPoint draws it): even on both sides, round handles.
      const h = (4 / 3) * Math.tan(turn / 4) * r;
      const near = (x: number, y: number) => Math.abs(x - y) <= 1e-3 * Math.max(1, y);
      if (!near(ta, tb) || !near(h1, h) || !near(h2, h)) return null;
    }
    // Sharp again: the lines go on to the corner (or new ones are drawn there), and the round goes.
    const fx = (n: number) => Number(n.toFixed(4));
    const corner: Point = [fx(p[0]), fx(p[1])];
    const out = copy(probe);
    const put: Segment[] = [];
    if (lineA) out[inA].end = corner;
    else put.push({ cmd: 'L', rel: false, end: corner });
    if (lineB) {
      if (same(out[m].end!, b)) out[m].end = [...corner] as Point; // a loop that started at the round's end
    } else put.push({ cmd: 'L', rel: false, end: [...b] as Point });
    out.splice(k, 1, ...put);
    const sharp = serializePath(out.filter((s, i) => !(s.cmd === 'L' && i > 0 && out[i - 1].end && same(out[i - 1].end!, s.end!))));
    const at = parsePath(sharp).findIndex((s) => s.cmd !== 'Z' && s.end && same(s.end, corner));
    return at < 0 ? null : { sharp, corner: at, r };
  };
  return tryCurve(index) ?? tryCurve(sides(copy(work), index).out ?? -1);
}

/**
 * Every rounded corner of a path at once: what `roundedCorner` gives for each curve, but the path is read once and a
 * quick look rules out the curves that can't be a round (a traced logo's hundreds of curves each read the whole path
 * again, many times over, on every frame of an edit).
 */
export function roundedCorners(d: string): { index: number; rounded: NonNullable<ReturnType<typeof roundedCorner>> }[] {
  const segs = parsePath(d);
  if (!simple(segs)) return [];
  const st = starts(segs);
  const out: { index: number; rounded: NonNullable<ReturnType<typeof roundedCorner>> }[] = [];
  for (let m = 0; m < segs.length;) {
    let e = m + 1;
    while (e < segs.length && segs[e].cmd !== 'M') e++;
    const closed = segs[e - 1]?.cmd === 'Z';
    const start = segs[m].end;
    const lastDraw = closed ? e - 2 : e - 1;
    // A closing Z that draws a line is written out as a line (see sides).
    const zLine = closed && !!start && lastDraw > m && !!segs[lastDraw].end && !same(segs[lastDraw].end!, start);
    const next = (j: number) => (j < lastDraw ? j + 1 : closed && !zLine ? m + 1 : -1);
    const prevKind = (j: number) => (j - 1 > m ? segs[j - 1].cmd : !closed ? null : zLine ? 'L' : segs[lastDraw].cmd);
    const nextKind = (j: number) => (j === lastDraw && zLine ? 'L' : next(j) >= 0 ? segs[next(j)].cmd : null);
    // A round has equal handles, or lines running into it on both sides (see roundedCorner).
    const may = (j: number) => {
      const s = segs[j];
      if (s?.cmd !== 'C' || j <= m || j > lastDraw) return false;
      if (prevKind(j) === 'L' && nextKind(j) === 'L') return true;
      // Otherwise only a true round counts: its sides and handles as roundPoint draws them (a looser test of the same).
      const a = st[j];
      const b = s.end!;
      const t1: Point = [s.c1![0] - a[0], s.c1![1] - a[1]];
      const t2: Point = [b[0] - s.c2![0], b[1] - s.c2![1]];
      const h1 = Math.hypot(t1[0], t1[1]);
      const h2 = Math.hypot(t2[0], t2[1]);
      const den = t1[0] * t2[1] - t1[1] * t2[0];
      if (h1 < 1e-9 || h2 < 1e-9 || Math.abs(den) < 1e-9) return false;
      const t = ((b[0] - a[0]) * t2[1] - (b[1] - a[1]) * t2[0]) / den;
      if (t <= 0) return false;
      const p: Point = [a[0] + t1[0] * t, a[1] + t1[1] * t];
      const ta = Math.hypot(p[0] - a[0], p[1] - a[1]);
      const tb = Math.hypot(p[0] - b[0], p[1] - b[1]);
      const turn = Math.acos(Math.max(-1, Math.min(1, (t1[0] * t2[0] + t1[1] * t2[1]) / (h1 * h2))));
      if (turn < 1e-6) return false;
      const h = (4 / 3) * Math.tan(turn / 4) * (ta / Math.tan(turn / 2));
      const near = (x: number, y: number) => Math.abs(x - y) <= 3e-3 * Math.max(1, y);
      return near(ta, tb) && near(h1, h) && near(h2, h);
    };
    // A round lies inside one loop, so each curve is tried on its own loop first, and only a real round reads the
    // whole path for its result: a traced shape with hundreds of loops and curves read it hundreds of times on every
    // frame of a point drag.
    let loop: string | null = null;
    for (let k = m + 1; k <= lastDraw; k++) {
      if (segs[k].cmd !== 'C' || !(may(k) || may(next(k)))) continue;
      loop ??= m === 0 && e === segs.length ? d : serializePath(segs.slice(m, e));
      if (loop !== d && !roundedCorner(loop, k - m)) continue;
      const rounded = roundedCorner(d, k);
      if (rounded) out.push({ index: k, rounded });
    }
    m = e;
  }
  return out;
}

/** Rounds every picked sharp corner by `r` (later points of a path first, so earlier keys stay right). */
export function roundPoints(source: string, refs: EndRef[], r: number): string {
  let out = source;
  const ids = [...new Set(refs.map((p) => p.id))];
  for (const id of ids) {
    const node = parseSvg(out).nodes[id];
    if (node?.tag !== 'path') continue;
    let d = attr(node, 'd') ?? '';
    const order = refs
      .filter((p) => p.id === id && p.key.endsWith(':end'))
      .map((p) => Number(p.key.split(':')[0]))
      .sort((a, b) => b - a);
    for (const i of order) d = roundPoint(d, i, r) ?? d;
    if (d !== attr(node, 'd')) out = applyEdits(out, [setAttrEdit(node, 'd', d)]);
  }
  return out;
}

/** Whether any picked point is a sharp corner that can be rounded. */
export function canRound(doc: ReturnType<typeof parseSvg>, refs: EndRef[]): boolean {
  const paths = new Map<number, Segment[] | null>();
  return refs.some((p) => {
    const n = doc.nodes[p.id];
    if (n?.tag !== 'path' || !p.key.endsWith(':end')) return false;
    let segs = paths.get(p.id);
    if (segs === undefined) {
      segs = parsePath(attr(n, 'd') ?? '');
      paths.set(p.id, (segs = simple(segs) ? segs : null));
    }
    const i = Number(p.key.split(':')[0]);
    // A curve comes in: no corner there. Else only its own loop matters, so a long drawing stays quick.
    if (!segs?.[i] || segs[i].cmd === 'C') return false;
    const [from, to] = subOf(segs, i);
    return radiusRoom(segs.slice(from, to), i - from) > 0;
  });
}

export type OpenEnd = { id: number; key: string; at: Point };

/** Every loose end of an open line in the paths, which the pen can carry on from or join to. */
export function openEnds(doc: ReturnType<typeof parseSvg>, skip: (id: number) => boolean = () => false): OpenEnd[] {
  const out: OpenEnd[] = [];
  for (const n of doc.shapes) {
    if (n.tag !== 'path' || skip(n.id)) continue;
    const segs = parsePath(attr(n, 'd') ?? '');
    if (!simple(segs)) continue;
    let base = 0;
    for (const sub of subpaths(segs)) {
      const last = base + sub.length - 1;
      if (sub.length >= 2 && sub[sub.length - 1].cmd !== 'Z' && sub[0].cmd === 'M') {
        out.push({ id: n.id, key: `${base}:end`, at: sub[0].end! });
        out.push({ id: n.id, key: `${last}:end`, at: sub[sub.length - 1].end! });
      }
      base += sub.length;
    }
  }
  return out;
}

/**
 * Gets a path ready for the pen to carry on from one of its loose ends, like Figma: that line is put last in the path
 * and turned round if needed, so new points go on from the end that was clicked. Gives the new source.
 */
export function continueFrom(source: string, end: EndRef): string | null {
  const doc = parseSvg(source);
  const node = doc.nodes[end.id];
  if (node?.tag !== 'path') return null;
  const segs = copy(parsePath(attr(node, 'd') ?? ''));
  if (!simple(segs)) return null;
  const i = Number(end.key.split(':')[0]);
  const subs = subpaths(segs);
  let base = 0;
  for (let si = 0; si < subs.length; si++) {
    const sub = subs[si];
    const last = base + sub.length - 1;
    if (i === base || i === last) {
      if (sub.length < 2 || sub[sub.length - 1].cmd === 'Z') return null;
      const line = i === base ? reversed(sub) : sub;
      const d = serializePath([...subs.filter((_, k) => k !== si).flat(), ...line]);
      return applyEdits(source, [setAttrEdit(node, 'd', d)]);
    }
    base += sub.length;
  }
  return null;
}

/**
 * Lines picked points up, like Figma's align in vector edit mode: left, centre or right edges (or top, middle,
 * bottom) of the points' box. Each point moves straight across, its handles with it, so curves keep their shape.
 */
export function alignPoints(source: string, refs: EndRef[], how: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'): string {
  const doc = parseSvg(source);
  const at = refs
    .map((r) => {
      const node = doc.nodes[r.id];
      const h = node ? shapeHandles(node).find((x) => x.key === r.key) : undefined;
      return h ? { ref: r, p: h.at } : null;
    })
    .filter((x): x is { ref: EndRef; p: Point } => !!x);
  if (at.length < 2) return source;
  const xs = at.map((a) => a.p[0]);
  const ys = at.map((a) => a.p[1]);
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const target = { left: x1, hcenter: (x1 + x2) / 2, right: x2, top: y1, vcenter: (y1 + y2) / 2, bottom: y2 }[how];
  const across = how === 'left' || how === 'hcenter' || how === 'right';
  let out = source;
  for (const a of at) {
    const d = across ? target - a.p[0] : target - a.p[1];
    if (Math.abs(d) < 1e-9) continue;
    out = transformPointsIn(out, [a.ref], ([px, py]) => (across ? [px + d, py] : [px, py + d]));
  }
  return out;
}
