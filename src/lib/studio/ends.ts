import { applyEdits, attr, escapeAttr, inherited, parseSvg, SHAPE_TAGS, type SvgDoc, type SvgNode } from './svgDoc';
import { fmt, parsePath, serializePath, type Point } from './pathData';
import { pathMarkup } from './edit';
import { normalizePath, writePath, type VSeg as Segment } from './vector';
import { shapeToPathData } from './shapes';

/**
 * What an open line's two ends look like, like Figma's Start point and End point: each its own, changed any time. The
 * ends are pieces of the line's own path (one layer, any app draws them), drawn with its stroke; `data-mvs-ends` keeps
 * which they are and how many of the path's pieces are the line itself, so they follow every change to it.
 */
export type LineEnd = 'none' | 'arrow' | 'triangle' | 'reversed' | 'circle' | 'diamond';
export const LINE_ENDS: { value: LineEnd; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'arrow', label: 'Line arrow' },
  { value: 'triangle', label: 'Triangle arrow' },
  { value: 'reversed', label: 'Reversed triangle' },
  { value: 'circle', label: 'Circle arrow' },
  { value: 'diamond', label: 'Diamond arrow' },
];
export const ENDS_ATTR = 'data-mvs-ends';
const isEnd = (v: string | undefined): v is LineEnd => LINE_ENDS.some((e) => e.value === v);

/** A path's pieces, each from its own M. */
function pieces(segs: Segment[]): Segment[][] {
  const out: Segment[][] = [];
  for (const s of segs) {
    if (s.cmd === 'M' || !out.length) out.push([]);
    out[out.length - 1].push(s);
  }
  return out;
}

/** The line itself (without its ends), and what its ends are. Null when it isn't an open line. */
function lineOf(n: SvgNode): { line: Segment[][]; start: LineEnd; end: LineEnd } | null {
  if (!SHAPE_TAGS.has(n.tag) || (n.tag !== 'path' && n.tag !== 'line' && n.tag !== 'polyline')) return null;
  if (attr(n, 'data-mvs-text') !== undefined) return null;
  const d = shapeToPathData(n);
  const all = d ? pieces(normalizePath(d)) : [];
  if (!all.length) return null;
  const [start, end, count] = (attr(n, ENDS_ATTR) ?? '').split(' ');
  // An arrow drawn before the ends could be chosen: its head is the piece after the line.
  const old = attr(n, ENDS_ATTR) === undefined && attr(n, 'data-mvs-shape') === 'arrow' && all.length === 2;
  const line = all.slice(0, old ? 1 : Number(count) || all.length);
  // Cut or split since: its pieces no longer are the line and its ends, so they are all just lines.
  const size = (e: string) => (e === 'arrow' ? 1 : e && e !== 'none' ? 2 : 0);
  if (count && all.length - line.length !== line.length * (size(start) + size(end))) return { line: all, start: 'none', end: 'none' };
  if (line.every((p) => p.length < 2 || p.some((s) => s.cmd === 'Z'))) return null;
  return { line, start: isEnd(start) ? start : 'none', end: isEnd(end) ? end : old ? 'arrow' : 'none' };
}

/** The ends of a layer that is an open line; null for any other. */
export function endsOf(n: SvgNode | undefined): { start: LineEnd; end: LineEnd } | null {
  const l = n ? lineOf(n) : null;
  return l && { start: l.start, end: l.end };
}

/** The two ends of a straight line that has arrowheads: it is still handled as a line, by its ends. */
export function straightEnds(n: SvgNode | undefined): [Point, Point] | null {
  if (!n || attr(n, ENDS_ATTR) === undefined) return null;
  const l = lineOf(n);
  const p = l?.line.length === 1 && (l.start !== 'none' || l.end !== 'none') ? l.line[0] : null;
  return p?.length === 2 && p[1].cmd === 'L' ? [p[0].end!, p[1].end!] : null;
}

/** Where a piece starts and ends, and which way it heads out there. */
function tips(piece: Segment[]): { at: Point; dir: Point }[] {
  const pts: Point[] = [];
  for (const s of piece) {
    if (s.cmd === 'C') pts.push(s.c1!, s.c2!, s.end!);
    else if (s.end) pts.push(s.end);
  }
  const from = (list: Point[]) => {
    const at = list[0];
    const next = list.find((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) > 1e-6) ?? at;
    const len = Math.hypot(at[0] - next[0], at[1] - next[1]) || 1;
    return { at, dir: [(at[0] - next[0]) / len, (at[1] - next[1]) / len] as Point };
  };
  return [from(pts), from([...pts].reverse())];
}

/**
 * One end drawn with the line's own stroke, `w` wide. The filled ones are outlines small enough for the stroke to fill
 * them (one inside the other), so they need no fill of their own.
 */
function endPath(kind: LineEnd, at: Point, dir: Point, w: number): string {
  const nrm: Point = [-dir[1], dir[0]];
  /** `a` along the line (back from the tip is negative), `s` across it. */
  const p = (a: number, s: number) => `${fmt(at[0] + dir[0] * a * w + nrm[0] * s * w)} ${fmt(at[1] + dir[1] * a * w + nrm[1] * s * w)}`;
  const shape = (pts: [number, number][]) => `M${pts.map(([a, s]) => p(a, s)).join('L')}Z`;
  // The same outline again at a third of the size, round the same middle: what the outer one's stroke leaves open.
  const solid = (pts: [number, number][]) => {
    const [ma, ms] = [pts.reduce((t, q) => t + q[0], 0) / pts.length, pts.reduce((t, q) => t + q[1], 0) / pts.length];
    return shape(pts) + shape(pts.map(([a, s]) => [ma + (a - ma) * 0.35, ms + (s - ms) * 0.35]));
  };
  if (kind === 'arrow') return `M${p(-2, 2)}L${p(0, 0)}L${p(-2, -2)}`;
  if (kind === 'triangle')
    return solid([
      [0, 0],
      [-2.6, 1.5],
      [-2.6, -1.5],
    ]);
  if (kind === 'reversed')
    return solid([
      [-2.6, 0],
      [0, 1.5],
      [0, -1.5],
    ]);
  if (kind === 'diamond')
    return solid([
      [1.5, 0],
      [0, 1.5],
      [-1.5, 0],
      [0, -1.5],
    ]);
  if (kind === 'circle')
    return [1.25, 0.45]
      .map((r) => {
        const k = r * 0.5522847;
        return `M${p(r, 0)}C${p(r, k)} ${p(k, r)} ${p(0, r)}C${p(-k, r)} ${p(-r, k)} ${p(-r, 0)}C${p(-r, -k)} ${p(-k, -r)} ${p(0, -r)}C${p(k, -r)} ${p(r, -k)} ${p(r, 0)}Z`;
      })
      .join('');
  return '';
}

function drawn(doc: SvgDoc, n: SvgNode, line: Segment[][], start: LineEnd, end: LineEnd): string {
  const w = parseFloat(inherited(doc, n, 'stroke-width') ?? '1') || 1;
  const ends = line
    .filter((p) => p.length > 1 && !p.some((s) => s.cmd === 'Z'))
    .map((p) => {
      const [a, b] = tips(p);
      return endPath(start, a.at, a.dir, w) + endPath(end, b.at, b.dir, w);
    })
    .join('');
  return `${writePath(line.flat())}${ends}`;
}

/** Gives the picked open lines these ends (one left out stays as it is). Lines and polylines become paths, ids stay. */
export function setLineEnds(source: string, ids: number[], next: { start?: LineEnd; end?: LineEnd }): string {
  const doc = parseSvg(source);
  const edits = ids.flatMap((id) => {
    const n = doc.nodes[id];
    const l = n && lineOf(n);
    const stroke = n && inherited(doc, n, 'stroke');
    if (!l || !stroke || stroke === 'none') return [];
    const [start, end] = [next.start ?? l.start, next.end ?? l.end];
    const none = start === 'none' && end === 'none';
    // Its editor notes come along (pathMarkup writes what's drawn only).
    const notes = n.attrs
      .filter((a) => a.name.startsWith('data-mvs-') && a.name !== ENDS_ATTR && !(none && a.name === 'data-mvs-shape' && a.value === 'arrow'))
      .map((a) => ` ${a.name}="${escapeAttr(a.value)}"`)
      .join('');
    const joins = `${attr(n, 'stroke-linejoin') || none ? '' : ' stroke-linejoin="round"'}${attr(n, 'stroke-linecap') || none ? '' : ' stroke-linecap="round"'}`;
    const markup = pathMarkup(n, none ? writePath(l.line.flat()) : drawn(doc, n, l.line, start, end))
      .replace(/\sdata-mvs-[\w-]+="[^"]*"/g, '')
      .replace(/ \/>$/, `${joins}${notes}${none ? '' : ` ${ENDS_ATTR}="${start} ${end} ${l.line.length}"`} />`);
    return [{ start: n.start, end: n.end, text: markup }];
  });
  return edits.length ? applyEdits(source, edits) : source;
}

/** Draws every line's ends again where the line now ends, as wide as it now is (after any change to the file). */
export function refreshEnds(source: string): string {
  if (!source.includes(`${ENDS_ATTR}="`)) return source;
  const doc = parseSvg(source);
  const edits = doc.shapes.flatMap((n) => {
    if (n.tag !== 'path' || attr(n, ENDS_ATTR) === undefined) return [];
    const l = lineOf(n);
    const d = n.attrs.find((a) => a.name === 'd');
    if (!l || !d) return [];
    const now = drawn(doc, n, l.line, l.start, l.end);
    // (Compared as numbers are written, so a line that didn't change isn't written again.)
    return serializePath(parsePath(now)) === serializePath(parsePath(d.value)) ? [] : [{ start: d.valueStart, end: d.valueEnd, text: now }];
  });
  return edits.length ? applyEdits(source, edits) : source;
}
