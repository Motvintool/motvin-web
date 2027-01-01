import type { EditResult } from './edit';
import { pathMarkup } from './edit';
import { parsePath, serializePath } from './pathData';
import { shapeToPathData } from './shapes';
import { normalizePath } from './vector';
import { SIDE_ATTR, sideOf } from './strokeSide';
import { BRUSH_ATTR, styledStroke } from './strokeStyle';
import { SIDE_WIDTHS_ATTR } from './sideWidths';
import { applyEdits, attr, inherited, NAME_ATTR, parseSvg, removeNodeEdit, setAttrEdit, SHAPE_TAGS, viewBoxOf, type SvgDoc, type SvgNode } from './svgDoc';

/**
 * Boolean shapes (Union, Subtract, Intersect, Exclude) and Outline stroke, like
 * Figma. The curve maths comes from paper.js, loaded only when one of these runs.
 */

export type BooleanOp = 'union' | 'subtract' | 'intersect' | 'exclude';

type Paper = typeof import('paper/dist/paper-core');
let loaded: Promise<Paper> | null = null;
let ready: Paper | null = null;
/** One paper.js scope for the editor, set up without a canvas (geometry only). */
async function paperScope() {
  loaded ??= import('paper/dist/paper-core').then((m) => {
    // The bundle is CommonJS: the scope is the module itself or its default export.
    const paper = ((m as unknown as { default?: Paper }).default ?? m) as Paper;
    paper.setup(new paper.Size(1, 1));
    ready = paper;
    return paper;
  });
  return loaded;
}
/** Starts loading paper.js (vector edit mode does this on the way in, so its tools then run at once). */
export const loadPaper = paperScope;
/** paper.js if it has loaded, else null. */
export const paperNow = () => ready;
export type PaperLib = Paper;

/** paper.js path data, written absolute with short numbers, the way the rest of the editor writes it. */
export const tidyD = (d: string) => (d ? serializePath(parsePath(d).map((seg) => ({ ...seg, rel: false, hv: undefined }))) : '');

/** Selected drawable shapes (not inside another selected one), bottom-most first. */
function chosenShapes(doc: SvgDoc, ids: number[]): SvgNode[] {
  const set = new Set(ids);
  return [...set]
    .sort((a, b) => a - b)
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => Boolean(n) && SHAPE_TAGS.has(n.tag));
}

/**
 * Combines two or more shapes into one path, like Figma's boolean operations. Subtract takes everything above the
 * bottom-most shape away from it. The result keeps the bottom-most shape's look and sits where it was.
 */
export async function booleanShapes(source: string, ids: number[], op: BooleanOp): Promise<EditResult> {
  const doc = parseSvg(source);
  const nodes = chosenShapes(doc, ids);
  if (nodes.length < 2) return { source };
  const paper = await paperScope();
  const items = nodes.map((n) => new paper.CompoundPath(shapeToPathData(n) ?? ''));
  let result: paper.PathItem;
  if (op === 'subtract') {
    const rest = (items.slice(1) as paper.PathItem[]).reduce((a, b) => a.unite(b, { insert: false }));
    result = items[0].subtract(rest, { insert: false });
  } else {
    const method = op === 'union' ? 'unite' : op === 'intersect' ? 'intersect' : 'exclude';
    result = items.slice(1).reduce((a, b) => a[method](b, { insert: false }) as paper.PathItem, items[0] as paper.PathItem);
  }
  const d = tidyD(result.pathData);
  items.forEach((i) => i.remove());
  result.remove();
  if (!d) return { source, select: ids };
  const bottom = nodes[0];
  // Holes and overlaps read correctly with even-odd, whatever way paper.js wound the result.
  let markup = pathMarkup(bottom, d);
  if (/[Mm][^Mm]*[Mm]/.test(d) && attr(bottom, 'fill-rule') === undefined) markup = markup.replace('<path ', '<path fill-rule="evenodd" ');
  const edits = [{ start: bottom.start, end: bottom.end, text: markup }, ...nodes.slice(1).map((n) => removeNodeEdit(source, n))];
  const next = applyEdits(source, edits);
  const after = parseSvg(next);
  const hit = after.shapes.find((s) => s.start === bottom.start);
  return { source: next, select: hit ? [hit.id] : [] };
}

type PaperScope = Awaited<ReturnType<typeof paperScope>>;
type Pt = paper.Point;

/**
 * Rebuilds a polygon (from flattened, unioned pieces) as clean path data: long edges and sharp corners stay exact,
 * and each run of short, gently turning edges (a round end, a curve) becomes a few smooth curves again.
 */
export function smoothPolygon(paper: PaperScope, raw: Pt[], minLong: number, tolerance: number): paper.Path {
  // Where the pieces were joined, the union leaves specks: points almost on top of each other, and points in the
  // middle of a straight edge. Drop them so they don't read as corners.
  const pts: Pt[] = [];
  for (const p of raw) if (!pts.length || p.getDistance(pts[pts.length - 1]) > minLong / 40) pts.push(p);
  if (pts.length > 1 && pts[0].getDistance(pts[pts.length - 1]) <= minLong / 40) pts.pop();
  for (let k = pts.length - 1; k >= 0 && pts.length > 3; k--) {
    const a = pts[(k - 1 + pts.length) % pts.length];
    const b = pts[(k + 1) % pts.length];
    const ab = b.subtract(a);
    if (ab.length > 1e-9 && Math.abs(ab.cross(pts[k].subtract(a))) / ab.length < minLong / 400) pts.splice(k, 1);
  }
  const n = pts.length;
  const out = new paper.Path({ insert: false, closed: true });
  if (n < 3) return out;
  // Long means much longer than the loop's usual edge: a straight side, not one step of a flattened curve.
  const lengths = pts.map((p, i) => p.getDistance(pts[(i + 1) % n])).sort((a, b) => a - b);
  const longEdge = Math.max(minLong, lengths[Math.floor(n / 2)] * 4);
  const turn = (i: number) => {
    const a = pts[i].subtract(pts[(i - 1 + n) % n]);
    const b = pts[(i + 1) % n].subtract(pts[i]);
    return Math.abs(a.getDirectedAngle(b));
  };
  const short = (i: number) => pts[i].getDistance(pts[(i + 1) % n]) < longEdge;
  // A break is a vertex where a smooth run can't continue through: a corner, or next to a long edge.
  const corner = (i: number) => turn(i) > 30 || !short(i) || !short((i - 1 + n) % n);
  // A loop with no corners at all (a ring) is fitted a quarter at a time: one fit round a whole loop goes wrong.
  const smooth = !pts.some((_, i) => corner(i));
  const isBreak = (i: number) => (smooth ? i % Math.ceil(n / 4) === 0 : corner(i));
  const start = pts.findIndex((_, i) => isBreak(i));
  const add = (p: Pt) => out.add(new paper.Segment(p));
  add(pts[start]);
  let i = start;
  let steps = 0;
  while (steps < n) {
    if (!short(i)) {
      i = (i + 1) % n;
      steps++;
      if (steps < n) add(pts[i]);
      continue;
    }
    // Walk the smooth run to the next break.
    const run: Pt[] = [pts[i]];
    do {
      i = (i + 1) % n;
      steps++;
      run.push(pts[i]);
    } while (steps < n && !isBreak(i));
    if (run.length > 2) {
      const fit = new paper.Path({ segments: run, insert: false });
      fit.simplify(tolerance);
      out.lastSegment.handleOut = fit.firstSegment.handleOut;
      for (const seg of fit.segments.slice(1)) out.add(new paper.Segment(seg.point, seg.handleIn, seg.handleOut));
    } else if (steps < n) add(pts[i]);
  }
  // The walk ends back on the start point; fold that last copy into the first.
  if (out.segments.length > 1 && out.lastSegment.point.getDistance(out.firstSegment.point) < 1e-6) {
    out.firstSegment.handleIn = out.lastSegment.handleIn;
    out.lastSegment.remove();
  }
  return out;
}

/**
 * Outline stroke (⌥⌘O in Figma): turns each selected shape's stroke into a filled shape of the same look, so it
 * scales and exports like a drawn shape. Ends (round, square, butt) and corners (round, miter, bevel) are kept.
 */
/** How a line is stroked, for outlining it. */
export type StrokeLook = { width: number; cap: string; join: string; limit: number };

/** The read stroke settings of a shape (null when it has no visible stroke). */
export function strokeLookOf(doc: SvgDoc, n: SvgNode): (StrokeLook & { stroke: string }) | null {
  const stroke = inherited(doc, n, 'stroke');
  const width = parseFloat(inherited(doc, n, 'stroke-width') ?? '1');
  if (!stroke || stroke === 'none' || !(width > 0)) return null;
  return {
    stroke,
    width,
    cap: inherited(doc, n, 'stroke-linecap') ?? 'butt',
    join: inherited(doc, n, 'stroke-linejoin') ?? 'miter',
    limit: parseFloat(inherited(doc, n, 'stroke-miterlimit') ?? '4') || 4,
  };
}

/**
 * The area a stroke covers, as filled path data (holes even-odd), like Outline stroke. `vw` is the artboard width,
 * for how finely curves are followed. Synchronous: needs paper.js loaded.
 */
export function strokeOutlineData(paper: Paper, lineD: string, look: StrokeLook, vw: number): { d: string; loops: number } | null {
  const { width, cap, join, limit } = look;
  const origin = new paper.Point(0, 0);
  const r = width / 2;
  // Fine enough that the flattening can't be seen at any export size.
  const flat = Math.min(vw / 3000, r / 20);
  const disc = (c: Pt) => {
    const d = new paper.Path.Circle({ center: c, radius: r, insert: false });
    d.flatten(flat);
    return d;
  };
  const poly = (segments: Pt[]) => new paper.Path({ segments, closed: true, insert: false });
  const shape = new paper.CompoundPath(lineD);
  const pieces: paper.PathItem[] = [];
  for (const child of shape.children as paper.Path[]) {
    const line = child.clone({ insert: false }) as paper.Path;
    line.flatten(flat);
    const pts = line.segments.map((s) => s.point);
    const closed = child.closed;
    if (closed && pts.length > 1 && pts[0].getDistance(pts[pts.length - 1]) < 1e-6) pts.pop();
    if (pts.length < 2) continue;
    const count = closed ? pts.length : pts.length - 1;
    // A band along each straight piece of the (flattened) line.
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (b.getDistance(a) < 1e-9) continue;
      const nrm = b.subtract(a).normalize(r).rotate(90, origin);
      pieces.push(poly([a.add(nrm), b.add(nrm), b.subtract(nrm), a.subtract(nrm)]));
    }
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!closed && (i === 0 || i === pts.length - 1)) {
        // Line ends.
        const other = i === 0 ? pts[1] : pts[i - 1];
        if (cap === 'round') pieces.push(disc(p));
        else if (cap === 'square') {
          const out = p.subtract(other).normalize(r);
          const nrm = out.rotate(90, origin);
          pieces.push(poly([p.add(nrm), p.add(out).add(nrm), p.add(out).subtract(nrm), p.subtract(nrm)]));
        }
        continue;
      }
      // Corners. Bends from flattening a curve are tiny and need only the bevel wedge.
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const next = pts[(i + 1) % pts.length];
      const d1 = p.subtract(prev);
      const d2 = next.subtract(p);
      if (d1.length < 1e-9 || d2.length < 1e-9) continue;
      const bend = Math.abs(d1.getDirectedAngle(d2));
      const n1 = d1.normalize(r).rotate(90, origin);
      const n2 = d2.normalize(r).rotate(90, origin);
      if (bend > 8 && join === 'round') {
        pieces.push(disc(p));
        continue;
      }
      const half = (180 - bend) / 2;
      const miter = 1 / Math.sin((half * Math.PI) / 180);
      for (const s of [1, -1]) {
        const a = p.add(n1.multiply(s));
        const b = p.add(n2.multiply(s));
        if (bend > 8 && join !== 'bevel' && miter <= limit && bend < 179) {
          const m = p.add(
            n1
              .add(n2)
              .normalize(r * miter)
              .multiply(s),
          );
          pieces.push(poly([p, a, m, b]));
        } else pieces.push(poly([p, a, b]));
      }
    }
  }
  shape.remove();
  if (!pieces.length) return null;
  // Joined in pairs, round after round (neighbours first): each join stays small. Joining one by one onto the growing
  // outline took seconds on a long detailed line.
  let level = pieces;
  while (level.length > 1) {
    const next: paper.PathItem[] = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? level[i].unite(level[i + 1], { insert: false }) : level[i]);
    level = next;
  }
  const outline = level[0];
  const loops = (outline instanceof paper.CompoundPath ? (outline.children as paper.Path[]) : [outline as paper.Path]).filter((c) => c.segments.length > 2);
  const minLong = flat * 20;
  const tolerance = (vw / 1500) ** 2;
  const clean = loops.map((loop) =>
    smoothPolygon(
      paper,
      loop.segments.map((s) => s.point),
      minLong,
      tolerance,
    ),
  );
  const result = new paper.CompoundPath({ children: clean, insert: false });
  const d = tidyD(result.pathData);
  result.remove();
  return d ? { d, loops: clean.length } : null;
}

/** The area a shape's stroke covers, on the side it's drawn (inside, centred or outside), as filled path data. */
export function strokeAreaData(paper: Paper, doc: SvgDoc, n: SvgNode, look: StrokeLook, vw: number): { d: string; loops: number } | null {
  const line = shapeToPathData(n) ?? '';
  const side = sideOf(doc, n);
  if (!side) return strokeOutlineData(paper, line, look, vw);
  const both = strokeOutlineData(paper, line, { ...look, width: look.width * 2 }, vw);
  if (!both) return null;
  const band = new paper.CompoundPath({ pathData: both.d, insert: false });
  band.fillRule = 'evenodd';
  const shape = new paper.CompoundPath({ pathData: line, insert: false });
  shape.fillRule = inherited(doc, n, 'fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero';
  const cut = side === 'inside' ? band.intersect(shape, { insert: false }) : band.subtract(shape, { insert: false });
  const d = tidyD(cut.pathData);
  return d ? { d, loops: (d.match(/[Mm]/g) ?? []).length } : null;
}

/** For exportSvg: strokes inside or outside their shapes as filled outlines. Undefined until paper.js has loaded. */
export function ringsOf(doc: SvgDoc): ((n: SvgNode) => string | null) | undefined {
  const paper = paperNow();
  if (!paper) return undefined;
  const vw = viewBoxOf(doc)[2];
  return (n) => {
    const look = strokeLookOf(doc, n);
    return look ? (strokeAreaData(paper, doc, n, look, vw)?.d ?? null) : null;
  };
}

export async function outlineStroke(source: string, ids: number[], keepFill = false): Promise<EditResult> {
  const doc = parseSvg(source);
  const nodes = chosenShapes(doc, ids);
  if (!nodes.length) return { source };
  const paper = await paperScope();
  const [, , vw] = viewBoxOf(doc);
  const edits: { start: number; end: number; text: string }[] = [];
  for (const n of nodes) {
    const sl = strokeLookOf(doc, n);
    if (!sl) continue;
    const { stroke } = sl;
    // A styled stroke becomes the shape it's drawn as: a brush as it is, a dynamic line outlined where it runs.
    const styled = styledStroke(n, sl.width);
    const out = styled?.filled ? { d: styled.d, loops: 1 } : styled ? strokeOutlineData(paper, styled.d, sl, vw) : strokeAreaData(paper, doc, n, sl, vw);
    if (!out) continue;
    const { d } = out;
    const clean = { length: out.loops };
    // Filled with the stroke's colour, no stroke of its own; holes (a ring) stay open with even-odd.
    const look = pathMarkup(n, d)
      .replace(
        /\s(?:fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-miterlimit|stroke-dasharray|stroke-dashoffset|fill-rule|data-mvs-side|data-mvs-side-widths|data-mvs-brush)="[^"]*"/g,
        '',
      )
      .replace('<path ', `<path fill="${stroke}" stroke="none"${clean.length > 1 ? ' fill-rule="evenodd"' : ''} `);
    // `keepFill` (the Outline stroke command): a shape with a fill (a colour, gradient or picture) keeps it, like
    // Figma's: a group of the fill shape and the outlined line, under the shape's name.
    const fill = inherited(doc, n, 'fill');
    const filled =
      keepFill && n.tag !== 'line' && n.tag !== 'polyline' && !!fill && fill !== 'none' && fill !== 'transparent' && inherited(doc, n, 'fill-opacity') !== '0';
    if (filled) {
      const nameRe = new RegExp(`\\s${NAME_ATTR}="[^"]*"`);
      const name = attr(n, NAME_ATTR);
      const own = source
        .slice(n.start, n.end)
        .replace(nameRe, '')
        .replace(
          /\s(?:stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-miterlimit|stroke-dasharray|stroke-dashoffset|data-mvs-side|data-mvs-side-widths|data-mvs-brush)="[^"]*"/g,
          '',
        )
        .replace(/^<(\w+)/, '<$1 stroke="none"');
      const group = `<g${name ? ` ${NAME_ATTR}="${name.replace(/"/g, '&quot;')}"` : ''}>${own}${look.replace(nameRe, '')}</g>`;
      edits.push({ start: n.start, end: n.end, text: group });
      continue;
    }
    edits.push({ start: n.start, end: n.end, text: look });
  }
  if (!edits.length) return { source, select: ids };
  const next = applyEdits(source, edits);
  const after = parseSvg(next);
  // Positions shift as edits land; reselect the changed shapes by where they now start.
  const starts = new Set<number>();
  let shift = 0;
  [...edits]
    .sort((a, b) => a.start - b.start)
    .forEach((e) => {
      starts.add(e.start + shift);
      shift += e.text.length - (e.end - e.start);
    });
  // (A kept-fill group is picked as its shapes, like any group.)
  const made = after.nodes.filter((s) => starts.has(s.start) && (s.tag === 'g' || SHAPE_TAGS.has(s.tag)));
  return { source: next, select: after.shapes.filter((s) => made.some((m) => s.start >= m.start && s.end <= m.end)).map((s) => s.id) };
}

/**
 * Offset path, like Illustrator's: a new shape grown (positive `by`) or shrunk (negative) evenly all round each
 * picked shape, with round or sharp corners. The copy sits just above its shape, with the same look, and is picked.
 */
export async function offsetPath(source: string, ids: number[], by: number, corners: 'round' | 'miter' = 'round', replace = false): Promise<EditResult> {
  const doc = parseSvg(source);
  const nodes = chosenShapes(doc, ids);
  if (!nodes.length || !by) return { source, select: ids };
  const paper = await paperScope();
  const copies: { after: SvgNode; markup: string }[] = [];
  for (const n of nodes) {
    // The band all round the outline, as wide as the offset on each side: outline stroke of a stroke 2 × |by| wide.
    const widened = applyEdits(source, [
      setAttrEdit(n, 'stroke', '#000'),
      setAttrEdit(n, 'stroke-width', String(Math.abs(by) * 2)),
      setAttrEdit(n, 'stroke-linejoin', corners),
      setAttrEdit(n, 'stroke-miterlimit', '10'),
      // (The band goes both ways, wherever the shape's own stroke sits.)
      setAttrEdit(n, SIDE_ATTR, 'center'),
      ...(attr(n, SIDE_WIDTHS_ATTR) !== undefined ? [setAttrEdit(n, SIDE_WIDTHS_ATTR, 'none')] : []),
      ...(attr(n, BRUSH_ATTR) !== undefined ? [setAttrEdit(n, BRUSH_ATTR, 'none')] : []),
    ]);
    const band = await outlineStroke(widened, [n.id]);
    const bandNode = band.select?.length ? parseSvg(band.source).nodes[band.select[0]] : null;
    const bandD = bandNode ? attr(bandNode, 'd') : null;
    if (!bandD) continue;
    const area = new paper.CompoundPath(shapeToPathData(n) ?? '');
    const ring = new paper.CompoundPath(bandD);
    ring.fillRule = 'evenodd';
    const result = by > 0 ? area.unite(ring, { insert: false }) : area.subtract(ring, { insert: false });
    const d = tidyD(result.pathData);
    area.remove();
    ring.remove();
    result.remove();
    if (!d) continue;
    let markup = pathMarkup(n, d).replace(new RegExp(`\\s${NAME_ATTR}="[^"]*"`), '');
    if (/[Mm][^Mm]*[Mm]/.test(d) && attr(n, 'fill-rule') === undefined) markup = markup.replace('<path ', '<path fill-rule="evenodd" ');
    copies.push({ after: n, markup });
  }
  if (!copies.length) return { source, select: ids };
  // Replace: each shape itself grows or shrinks (the Shape menu's Grow / Shrink), keeping its name.
  if (replace)
    return {
      source: applyEdits(
        source,
        copies.map((c) => {
          const name = attr(c.after, NAME_ATTR);
          const markup = name === undefined ? c.markup : c.markup.replace('<path ', `<path ${NAME_ATTR}="${name}" `);
          return { start: c.after.start, end: c.after.end, text: markup };
        }),
      ),
      select: copies.map((c) => c.after.id),
    };
  const out = applyEdits(
    source,
    // Like Illustrator's Offset Path, a grown copy goes right behind its shape, so the shape stays on top. A shrunk
    // copy goes in front instead: behind, it would be hidden by the shape.
    copies.map((c) => {
      const lineStart = source.lastIndexOf('\n', c.after.start - 1) + 1;
      const indent = /^[ \t]*$/.test(source.slice(lineStart, c.after.start)) ? source.slice(lineStart, c.after.start) : '';
      return by > 0
        ? { start: c.after.start, end: c.after.start, text: `${c.markup}\n${indent}` }
        : { start: c.after.end, end: c.after.end, text: `\n${indent}${c.markup}` };
    }),
  );
  // A grown copy takes its shape's place (its id plus the copies placed before it); a shrunk one comes right after it.
  return { source: out, select: copies.map((c, k) => c.after.id + k + (by > 0 ? 0 : 1)) };
}

/**
 * Points every `step` along a path, straight sides included (paper's flatten leaves a straight side as one segment,
 * so a warp or twist would only move the corners). Corners stay, as the first point of each side.
 */
export function densify(path: InstanceType<PaperLib['Path']>, step: number) {
  const pts = [];
  for (const curve of path.curves) {
    const n = Math.max(1, Math.min(400, Math.ceil(curve.length / step)));
    for (let i = 0; i < n; i++) pts.push(curve.getPointAt((curve.length * i) / n));
  }
  if (!path.closed && path.lastSegment) pts.push(path.lastSegment.point.clone());
  path.removeSegments();
  path.add(...pts);
}

/**
 * A brush made from layers, like Figma's Create brush: their outline (fills and strokes) as one, fitted to 0…1 along
 * and −0.5…0.5 across for one stretched along a line, or about its middle, one unit across, for one scattered on it.
 */
export async function brushArt(source: string, ids: number[], kind: 'stretch' | 'scatter'): Promise<string | null> {
  const paper = await paperScope();
  const doc = parseSvg(source);
  const vw = viewBoxOf(doc)[2];
  let all: paper.PathItem | null = null;
  const add = (d: string, rule: 'evenodd' | 'nonzero') => {
    const item = new paper.CompoundPath({ pathData: d, insert: false });
    item.fillRule = rule;
    // (Holes wound the other way, so they stay open however it's bent.)
    const clean = item.unite(undefined as unknown as paper.PathItem, { insert: false }) as paper.PathItem;
    all = all ? (all.unite(clean, { insert: false }) as paper.PathItem) : clean;
  };
  for (const n of chosenShapes(doc, ids)) {
    const d = shapeToPathData(n);
    if (!d) continue;
    if (inherited(doc, n, 'fill') !== 'none' && n.tag !== 'line') add(d, inherited(doc, n, 'fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero');
    const look = strokeLookOf(doc, n);
    if (!look) continue;
    const styled = styledStroke(n, look.width);
    const area = styled?.filled ? styled.d : styled ? strokeOutlineData(paper, styled.d, look, vw)?.d : strokeAreaData(paper, doc, n, look, vw)?.d;
    if (area) add(area, styled?.filled ? 'nonzero' : 'evenodd');
  }
  const art = all as paper.PathItem | null;
  if (!art || !art.bounds.width || !art.bounds.height) return null;
  const { x, y, width: w, height: h } = art.bounds;
  const [cx, cy] = [x + w / 2, y + h / 2];
  const [sx, sy] = kind === 'stretch' ? [1 / w, 1 / h] : [1 / Math.max(w, h), 1 / Math.max(w, h)];
  const at = ([px, py]: readonly number[]) => `${+((px - (kind === 'stretch' ? x : cx)) * sx).toFixed(4)} ${+((py - cy) * sy).toFixed(4)}`;
  const d = normalizePath(art.pathData)
    .map((s) => (s.cmd === 'Z' ? 'Z' : s.cmd === 'C' ? `C${at(s.c1!)} ${at(s.c2!)} ${at(s.end!)}` : `${s.cmd}${at(s.end!)}`))
    .join('');
  return d || null;
}
