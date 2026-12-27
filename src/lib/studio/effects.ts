import { loadPaper, offsetPath, tidyD } from './boolean';
import { pathMarkup, selectionBounds, type EditResult } from './edit';
import { fmt, type Point } from './pathData';
import { shapeToPathData } from './shapes';
import { applyEdits, attr, escapeAttr, inherited, parseSvg, SHAPE_TAGS, viewBoxOf, type SvgNode } from './svgDoc';

/**
 * Logo effects that end as plain shapes: Blend steps between two shapes, stacked offset rings, a sunburst behind the
 * art and a halftone of dots over a shape.
 */

const shapes = (source: string, ids: number[]) => {
  const doc = parseSvg(source);
  return {
    doc,
    nodes: [...new Set(ids)]
      .sort((a, b) => a - b)
      .map((id) => doc.nodes[id])
      .filter((n): n is SvgNode => !!n && SHAPE_TAGS.has(n.tag)),
  };
};

const newIds = (source: string, at: number, len: number) =>
  parseSvg(source)
    .shapes.filter((s) => s.start >= at && s.start < at + len)
    .map((s) => s.id);

/* ------------------------------------------------------------------ colour */

const hexRgb = (hex: string | undefined): [number, number, number] | null => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex?.trim() ?? '');
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const mix = (a: string | undefined, b: string | undefined, t: number) => {
  const [x, y] = [hexRgb(a), hexRgb(b)];
  if (!x || !y) return t < 0.5 ? a : b;
  return (
    '#' +
    x
      .map((v, i) =>
        Math.round(v + (y[i] - v) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
};

/* -------------------------------------------------------------- blend steps */

/** A path as `count` points evenly along each of its outlines (for shapes that morph). */
async function resample(d: string, count: number): Promise<Point[][]> {
  const paper = await loadPaper();
  const item = new paper.CompoundPath({ pathData: d, insert: false });
  const paths = (item.children as paper.Path[]).filter((p) => p.length > 0);
  return paths.map((p) => {
    const pts: Point[] = [];
    for (let k = 0; k < count; k++) {
      const at = p.getPointAt((p.length * k) / count) ?? p.firstSegment.point;
      pts.push([at.x, at.y]);
    }
    return pts;
  });
}

/** Turns a closed outline so its first point is the one nearest `to` (so morphs don't twist). */
function rotateTo(pts: Point[], to: Point): Point[] {
  let best = 0;
  let dist = Infinity;
  pts.forEach((p, k) => {
    const d = (p[0] - to[0]) ** 2 + (p[1] - to[1]) ** 2;
    if (d < dist) [dist, best] = [d, k];
  });
  return [...pts.slice(best), ...pts.slice(0, best)];
}

/**
 * Blend, like Illustrator's: `steps` shapes between two picked shapes, each part way in shape, size, place and
 * colour. They go between the two in the stacking order, as a group.
 */
export async function blendSteps(source: string, ids: number[], steps: number): Promise<EditResult> {
  const { doc, nodes } = shapes(source, ids);
  if (nodes.length !== 2 || steps < 1) return { source, select: ids };
  const [a, b] = nodes;
  const [da, db] = [shapeToPathData(a), shapeToPathData(b)];
  if (!da || !db) return { source, select: ids };
  const N = 96;
  const [pa, pb] = [await resample(da, N), await resample(db, N)];
  if (!pa.length || !pb.length) return { source, select: ids };
  const outlines = Math.min(pa.length, pb.length);
  const closed = /z/i.test(da) && /z/i.test(db);
  const look = (n: SvgNode, k: string) => inherited(doc, n, k);
  const lines: string[] = [];
  for (let s = 1; s <= steps; s++) {
    const t = s / (steps + 1);
    let d = '';
    for (let o = 0; o < outlines; o++) {
      const from = pa[o];
      const to = closed ? rotateTo(pb[o], from[0]) : pb[o];
      const pts = from.map((p, k): Point => [p[0] + (to[k][0] - p[0]) * t, p[1] + (to[k][1] - p[1]) * t]);
      d += 'M' + pts.map((p) => `${fmt(p[0])} ${fmt(p[1])}`).join('L') + (closed ? 'Z' : '');
    }
    const fill = mix(look(a, 'fill') ?? '#000000', look(b, 'fill') ?? '#000000', t);
    const stroke = mix(look(a, 'stroke'), look(b, 'stroke'), t);
    const width = [look(a, 'stroke-width'), look(b, 'stroke-width')].map((v) => parseFloat(v ?? '1') || 1);
    let m = pathMarkup(a, d).replace(/ data-name="[^"]*"/g, '');
    m = m
      .replace(/ fill="[^"]*"/, '')
      .replace(/ stroke="[^"]*"/, '')
      .replace(/ stroke-width="[^"]*"/, '');
    m = m.replace(
      '<path ',
      `<path fill="${escapeAttr(fill ?? 'none')}"${stroke && stroke !== 'none' ? ` stroke="${escapeAttr(stroke)}" stroke-width="${fmt(width[0] + (width[1] - width[0]) * t)}"` : ''} `,
    );
    lines.push(m);
  }
  const markup = `<g data-name="Blend">${lines.join('')}</g>`;
  const out = applyEdits(source, [{ start: b.start, end: b.start, text: markup }]);
  return { source: out, select: newIds(out, b.start, markup.length) };
}

/* -------------------------------------------------------------- rings, etc */

/**
 * Stacked offset rings, the classic badge / retro logo look: `count` copies grown out by `gap` each, behind the shape,
 * in alternating colours (the shape's own first).
 */
export async function offsetRings(source: string, ids: number[], count: number, gap: number, colors: [string, string]): Promise<EditResult> {
  let src = source;
  let sel = ids;
  const made: number[] = [];
  const { nodes } = shapes(source, ids);
  if (!nodes.length || count < 1 || !(gap > 0)) return { source, select: ids };
  // Grow from the outermost ring each time, so the gaps stay even.
  for (let k = 1; k <= count; k++) {
    const out = await offsetPath(src, sel, gap);
    if (!out.select?.length || out.source === src) break;
    const color = colors[(k - 1) % 2];
    const doc = parseSvg(out.source);
    const edits = out.select
      .map((id) => doc.nodes[id])
      .flatMap((n) => {
        const fill = n.attrs.find((x) => x.name === 'fill');
        const text = ` fill="${color}"`;
        const strip = n.attrs.filter((x) => x.name === 'stroke' || x.name === 'stroke-width').map((x) => ({ start: x.start - 1, end: x.end, text: '' }));
        return [fill ? { start: fill.start - 1, end: fill.end, text } : { start: n.start + n.tag.length + 1, end: n.start + n.tag.length + 1, text }, ...strip];
      });
    src = applyEdits(out.source, edits);
    // Ids before the new copies shift by one per copy; the copies are the new selection to grow from.
    sel = out.select;
    made.forEach((id, i) => (made[i] = id + out.select!.filter((s) => s <= id).length));
    made.push(...out.select);
  }
  return { source: src, select: made.length ? made : ids };
}

/**
 * A sunburst: `rays` wedges from a centre out past the frame, every other one filled, behind everything. `center`
 * defaults to the middle of the picked shapes (or the frame).
 */
export function sunburst(source: string, ids: number[], rays: number, color: string, opacity = 1): EditResult {
  const doc = parseSvg(source);
  if (!doc.root) return { source, select: ids };
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const box = ids.length ? selectionBounds(doc, ids) : null;
  const c: Point = box ? [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] : [vx + vw / 2, vy + vh / 2];
  const r = Math.hypot(vw, vh) * 1.2;
  const n = Math.max(4, Math.min(120, Math.round(rays))) * 2;
  let d = '';
  for (let k = 0; k < n; k += 2) {
    const [a0, a1] = [(k / n) * Math.PI * 2, ((k + 1) / n) * Math.PI * 2];
    d += `M${fmt(c[0])} ${fmt(c[1])}L${fmt(c[0] + Math.cos(a0) * r)} ${fmt(c[1] + Math.sin(a0) * r)}L${fmt(c[0] + Math.cos(a1) * r)} ${fmt(c[1] + Math.sin(a1) * r)}Z`;
  }
  const markup = `<path d="${d}" fill="${escapeAttr(color)}"${opacity < 1 ? ` opacity="${fmt(opacity, 2)}"` : ''} stroke="none" data-name="Sunburst" />`;
  // Behind everything: right after the root's opening tag (and its defs, if first).
  const first = doc.root.children.map((id) => doc.nodes[id]).find((k) => k.tag !== 'defs' && k.tag !== 'title');
  const at = first ? first.start : source.indexOf('>', doc.root.start) + 1;
  const out = applyEdits(source, [{ start: at, end: at, text: markup + (first ? '\n  ' : '') }]);
  return { source: out, select: newIds(out, at, markup.length) };
}

/**
 * Halftone: dots on a grid over the shape, growing from nothing at one side to touching at the other (`angle` is
 * the direction they grow towards, in degrees), cut to the shape. One new shape in `color`.
 */
export async function halftone(source: string, ids: number[], size: number, angle: number, color: string): Promise<EditResult> {
  const { nodes } = shapes(source, ids);
  if (!nodes.length || !(size > 0)) return { source, select: ids };
  const paper = await loadPaper();
  const edits: { start: number; end: number; text: string }[] = [];
  const marks: { at: number; len: number }[] = [];
  for (const n of nodes) {
    const d = shapeToPathData(n);
    if (!d) continue;
    const area = new paper.CompoundPath({ pathData: d, insert: false });
    const b = area.bounds;
    const cols = Math.ceil(b.width / size) + 1;
    const rows = Math.ceil(b.height / size) + 1;
    if (cols * rows > 5000) continue;
    const [ux, uy] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
    const proj = (x: number, y: number) => (x - b.center.x) * ux + (y - b.center.y) * uy;
    const half = Math.abs((b.width / 2) * ux) + Math.abs((b.height / 2) * uy) || 1;
    let dots = '';
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const x = b.x + c * size + (r % 2 ? size / 2 : 0);
        const y = b.y + r * size;
        const t = (proj(x, y) / half + 1) / 2;
        const rr = size * 0.62 * Math.max(0, Math.min(1, t));
        if (rr < size * 0.04) continue;
        dots += `M${fmt(x - rr)} ${fmt(y)}a${fmt(rr)} ${fmt(rr)} 0 1 0 ${fmt(rr * 2)} 0a${fmt(rr)} ${fmt(rr)} 0 1 0 ${fmt(-rr * 2)} 0Z`;
      }
    if (!dots) continue;
    const field = new paper.CompoundPath({ pathData: dots, insert: false });
    const cut = field.intersect(area, { insert: false });
    const pd = tidyD(cut.pathData);
    if (!pd) continue;
    const markup = `<path d="${pd}" fill="${escapeAttr(color)}" stroke="none" data-name="Halftone" />`;
    edits.push({ start: n.end, end: n.end, text: markup });
    marks.push({ at: n.end, len: markup.length });
  }
  if (!edits.length) return { source, select: ids };
  const out = applyEdits(source, edits);
  let shift = 0;
  const sel: number[] = [];
  for (const m of marks) {
    sel.push(...newIds(out, m.at + shift, m.len));
    shift += m.len;
  }
  return { source: out, select: sel };
}

/** The fill a shape shows (for defaults). */
export const fillOf = (source: string, id: number) => {
  const doc = parseSvg(source);
  const n = doc.nodes[id];
  return n ? (inherited(doc, n, 'fill') ?? attr(n, 'fill')) : undefined;
};
