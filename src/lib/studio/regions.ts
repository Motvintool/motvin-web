import type { EditResult } from './edit';
import { pathMarkup, setAttrsOn, shapesByMarkup } from './edit';
import { smoothPolygon, tidyD, type PaperLib } from './boolean';
import type { Point } from './pathData';
import { shapeToPathData } from './shapes';
import { applyEdits, attr, indentOf, inherited, parseSvg, removeNodeEdit, SHAPE_TAGS, viewBoxOf, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { normalizePath, writePath, type VSeg } from './vector';

/**
 * The region tools of vector edit mode, like Figma's: Paint fills a closed area, Shape builder merges or removes
 * the areas where shapes overlap, Simplify takes out needless points, and Variable width gives a line a width that
 * changes along it. They run on paper.js, which vector mode loads on the way in, so they are synchronous here.
 */

export const PAINT_ATTR = 'data-paint';
const isPaint = (n: SvgNode) => attr(n, PAINT_ATTR) === 'true';

/** The area a shape covers: its closed outlines (filled shapes close every outline, like SVG does). */
function areaOf(paper: PaperLib, doc: SvgDoc, n: SvgNode): paper.CompoundPath | null {
  const d = shapeToPathData(n);
  if (!d) return null;
  const cp = new paper.CompoundPath({ pathData: d, insert: false });
  const filled = (inherited(doc, n, 'fill') ?? 'black') !== 'none';
  for (const c of [...(cp.children as paper.Path[])]) {
    if (filled) c.closed = true;
    else if (!c.closed) c.remove();
  }
  if (inherited(doc, n, 'fill-rule') === 'evenodd') cp.fillRule = 'evenodd';
  if (!cp.children.length || Math.abs(cp.area) < 1e-9) return null;
  return cp;
}

/** Breaks a region into its separate pieces (each with its own holes). */
function pieces(paper: PaperLib, item: paper.PathItem): paper.PathItem[] {
  const kids = item instanceof paper.CompoundPath ? ([...item.children] as paper.Path[]) : [item as paper.Path];
  if (kids.length <= 1) return [item];
  kids.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  const outerWay = kids[0].clockwise;
  const groups: paper.Path[][] = [];
  const holes: paper.Path[] = [];
  for (const k of kids) {
    if (k.clockwise === outerWay) groups.push([k]);
    else holes.push(k);
  }
  for (const h of holes) {
    const inside = groups.filter((g) => g[0].contains(h.interiorPoint)).sort((a, b) => Math.abs(a[0].area) - Math.abs(b[0].area))[0];
    (inside ?? groups[0]).push(h);
  }
  return groups.map((g) => new paper.CompoundPath({ children: g.map((p) => p.clone({ insert: false })), insert: false }));
}

export type Face = { d: string; owners: number[]; inner: Point };

/** Selected shapes that cover an area, bottom-most first (painted fills don't count). */
function areaShapes(paper: PaperLib, doc: SvgDoc, ids: number[]) {
  return [...new Set(ids)]
    .sort((a, b) => a - b)
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => Boolean(n) && SHAPE_TAGS.has(n.tag) && !isPaint(n))
    .slice(0, 16)
    .map((n) => ({ n, area: areaOf(paper, doc, n) }))
    .filter((x): x is { n: SvgNode; area: paper.CompoundPath } => x.area !== null);
}

/**
 * Every area the selected shapes cut each other into: the places where they overlap, and what's left of each one.
 * Each area knows which shapes cover it.
 */
export function faceRegions(paper: PaperLib, source: string, ids: number[]): Face[] {
  const doc = parseSvg(source);
  const [, , vw] = viewBoxOf(doc);
  const tiny = (vw * vw) / 1e6;
  const areaOfItem = (it: paper.PathItem) => Math.abs((it as paper.CompoundPath).area);
  let faces: { item: paper.PathItem; owners: number[] }[] = [];
  for (const { n, area } of areaShapes(paper, doc, ids)) {
    const next: typeof faces = [];
    let rest: paper.PathItem = area;
    for (const f of faces) {
      const both = f.item.intersect(area, { insert: false });
      if (areaOfItem(both) > tiny) next.push({ item: both, owners: [...f.owners, n.id] });
      const only = f.item.subtract(area, { insert: false });
      if (areaOfItem(only) > tiny) next.push({ item: only, owners: f.owners });
      rest = rest.subtract(f.item, { insert: false });
    }
    if (areaOfItem(rest) > tiny) next.push({ item: rest, owners: [n.id] });
    faces = next;
  }
  return faces.flatMap((f) =>
    pieces(paper, f.item)
      .filter((p) => areaOfItem(p) > tiny)
      .map((p) => ({ d: tidyD(p.pathData), owners: f.owners, inner: [p.interiorPoint.x, p.interiorPoint.y] as Point })),
  );
}

/**
 * A hairline-thin closed band along a line, so the line can cut areas apart. Its ends run a little past the line's
 * ends, so a line that stops on an edge still cuts right through.
 */
function bandOf(paper: PaperLib, d: string, w: number): paper.PathItem | null {
  const cp = new paper.CompoundPath({ pathData: d, insert: false });
  let band: paper.PathItem | null = null;
  for (const kid of cp.children as paper.Path[]) {
    const path = kid.clone({ insert: false }) as paper.Path;
    path.flatten(w * 20);
    const pts = path.segments
      .map((sg) => [sg.point.x, sg.point.y] as Point)
      .filter((q, i, a) => i === 0 || Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]) > 1e-9);
    if (pts.length < 2) continue;
    const dir = (a: Point, b: Point): Point => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    const ext = w * 6;
    const d0 = dir(pts[1], pts[0]);
    const d1 = dir(pts[pts.length - 2], pts[pts.length - 1]);
    pts[0] = [pts[0][0] + d0[0] * ext, pts[0][1] + d0[1] * ext];
    pts[pts.length - 1] = [pts[pts.length - 1][0] + d1[0] * ext, pts[pts.length - 1][1] + d1[1] * ext];
    // One thin quad per piece of the line, joined together.
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      const t = dir(a, b);
      const n: Point = [-t[1] * (w / 2), t[0] * (w / 2)];
      const quad = new paper.Path({
        segments: [
          [a[0] - t[0] * (w / 2) + n[0], a[1] - t[1] * (w / 2) + n[1]],
          [b[0] + t[0] * (w / 2) + n[0], b[1] + t[1] * (w / 2) + n[1]],
          [b[0] + t[0] * (w / 2) - n[0], b[1] + t[1] * (w / 2) - n[1]],
          [a[0] - t[0] * (w / 2) - n[0], a[1] - t[1] * (w / 2) - n[1]],
        ],
        closed: true,
        insert: false,
      });
      band = band ? band.unite(quad, { insert: false }) : quad;
    }
  }
  return band;
}

/** The open lines a shape draws: a path's open pieces, or a line or an unfilled polyline. */
function lineData(doc: SvgDoc, n: SvgNode): string {
  if (n.tag === 'line' || (n.tag === 'polyline' && (inherited(doc, n, 'fill') ?? 'black') === 'none')) return shapeToPathData(n) ?? '';
  return openLines(doc, n);
}

/**
 * Paint's areas, like Figma's paint bucket: every area the shapes close, cut apart by their open lines too (a line
 * across a box makes two areas), plus the areas lines close in by themselves, with or without the shapes.
 */
export function paintRegions(paper: PaperLib, source: string, ids: number[]): Face[] {
  const doc = parseSvg(source);
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const w = vw / 4000;
  const tiny = (vw * vw) / 1e6;
  const areaOfItem = (it: paper.PathItem) => Math.abs((it as paper.CompoundPath).area);
  const base = faceRegions(paper, source, ids);
  const lines = [...new Set(ids)]
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => Boolean(n) && SHAPE_TAGS.has(n.tag) && !isPaint(n))
    .slice(0, 16)
    .map((n) => ({ id: n.id, d: lineData(doc, n) }))
    .map(({ id, d }) => ({ id, band: d ? bandOf(paper, d, w) : null }))
    .filter((x): x is { id: number; band: paper.PathItem } => x.band !== null);
  if (!lines.length) return base;
  let cutter: paper.PathItem = lines[0].band;
  for (const l of lines.slice(1)) cutter = cutter.unite(l.band, { insert: false });
  const out: Face[] = [];
  const add = (item: paper.PathItem, owners: number[]) => {
    for (const p of pieces(paper, item)) {
      if (areaOfItem(p) <= tiny) continue;
      out.push({ d: tidyD(p.pathData), owners, inner: [p.interiorPoint.x, p.interiorPoint.y] });
    }
  };
  for (const f of base) {
    const item = new paper.CompoundPath({ pathData: f.d, insert: false });
    add(item.bounds.intersects(cutter.bounds) ? item.subtract(cutter, { insert: false }) : item, f.owners);
  }
  // Areas closed in by lines (with the shapes' edges or on their own): what's left of a big sheet once the lines
  // and shapes are taken out, apart from the open outside.
  const sheet = new paper.Path.Rectangle({ point: [vx - vw, vy - vh], size: [vw * 3, vh * 3], insert: false });
  let rest: paper.PathItem = sheet.subtract(cutter, { insert: false });
  const areas = areaShapes(paper, doc, ids);
  for (const { area } of areas) rest = rest.subtract(area, { insert: false });
  const edge = sheet.bounds;
  for (const p of pieces(paper, rest)) {
    const b = p.bounds;
    if (areaOfItem(p) <= tiny || b.left <= edge.left + w || b.top <= edge.top + w || b.right >= edge.right - w || b.bottom >= edge.bottom - w) continue;
    const near = b.expand(w * 8);
    const owners = [
      ...lines.filter((l) => l.band.bounds.intersects(near)).map((l) => l.id),
      ...areas.filter((a) => a.area.bounds.intersects(near)).map((a) => a.n.id),
    ];
    out.push({ d: tidyD(p.pathData), owners: [...new Set(owners)].sort((a, c) => a - c), inner: [p.interiorPoint.x, p.interiorPoint.y] });
  }
  return out;
}

/** Whether an area already has a painted fill. */
export function isPainted(paper: PaperLib, source: string, face: Face): boolean {
  const doc = parseSvg(source);
  const hit = new paper.Point(face.inner[0], face.inner[1]);
  return doc.shapes.some((n) => isPaint(n) && areaOf(paper, doc, n)?.contains(hit));
}

/**
 * Paint several areas in one go (a drag across them): fill them, or clear their fills. Areas already that way are
 * left alone.
 */
export function paintFaces(paper: PaperLib, source: string, ids: number[], faces: Face[], mode: 'fill' | 'clear'): EditResult {
  let result: EditResult = { source, select: ids };
  for (const f of faces) {
    if (isPainted(paper, result.source, f) === (mode === 'fill')) continue;
    result = paintFace(paper, result.source, result.select ?? [], f);
  }
  return result;
}

/** The colour a fill made from a shape takes: its line colour, else its fill, else the icon's colour. */
function colourOf(doc: SvgDoc, n: SvgNode): string {
  const stroke = inherited(doc, n, 'stroke');
  if (stroke && stroke !== 'none') return stroke;
  const fill = inherited(doc, n, 'fill');
  return fill && fill !== 'none' ? fill : 'currentColor';
}

/**
 * Paint: click an area to fill it, click a painted area to take the fill away. The fill is its own shape in the
 * line's colour, just above the shapes that make the area, and the selection stays as it was.
 */
export function paintFace(paper: PaperLib, source: string, ids: number[], face: Face): EditResult {
  const doc = parseSvg(source);
  const hit = new paper.Point(face.inner[0], face.inner[1]);
  const painted = doc.shapes.filter((n) => isPaint(n) && areaOf(paper, doc, n)?.contains(hit));
  if (painted.length) {
    const out = applyEdits(
      source,
      painted.map((n) => removeNodeEdit(source, n)),
    );
    const gone = painted.map((n) => n.id);
    return { source: out, select: ids.filter((id) => !gone.includes(id)).map((id) => id - gone.filter((g) => g < id).length) };
  }
  const top = doc.nodes[Math.max(...face.owners)];
  if (!top) return { source, select: ids };
  const bottom = doc.nodes[Math.min(...face.owners)];
  const markup = `<path d="${face.d}" fill="${colourOf(doc, bottom)}" stroke="none" ${PAINT_ATTR}="true" />`;
  const out = applyEdits(source, [{ start: top.end, end: top.end, text: `\n${indentOf(source, top)}${markup}` }]);
  return { source: out, select: ids.map((id) => (id > top.id ? id + 1 : id)) };
}

/** The open lines of a shape that has no fill: they cover no area, so the region tools leave them be. */
function openLines(doc: SvgDoc, n: SvgNode): string {
  if (n.tag !== 'path' || (inherited(doc, n, 'fill') ?? 'black') !== 'none') return '';
  const segs = normalizePath(attr(n, 'd') ?? '');
  const subs: VSeg[][] = [];
  for (const s of segs) {
    if (s.cmd === 'M' || !subs.length) subs.push([]);
    subs[subs.length - 1].push(s);
  }
  return writePath(subs.filter((sub) => sub[sub.length - 1]?.cmd !== 'Z').flat());
}

const withRule = (markup: string, d: string) =>
  (d.match(/M/g) ?? []).length > 1 && !/fill-rule=/.test(markup) ? markup.replace('<path ', '<path fill-rule="evenodd" ') : markup;

/**
 * Shape builder: the chosen areas merge into one shape (or, removing, are cut away). Every shape they came from
 * loses them; the merged shape takes the look of the bottom-most shape it came from, at its place.
 */
export function buildShapes(paper: PaperLib, source: string, ids: number[], chosen: Face[], mode: 'merge' | 'remove'): EditResult {
  if (!chosen.length) return { source, select: ids };
  const doc = parseSvg(source);
  const toItem = (d: string) => new paper.CompoundPath({ pathData: d, insert: false });
  const cut = chosen.map((f) => toItem(f.d) as paper.PathItem).reduce((a, b) => a.unite(b, { insert: false }));
  const owners = new Set(chosen.flatMap((f) => f.owners));
  const bottomOwner = Math.min(...owners);
  const merged = mode === 'merge' ? tidyD(cut.pathData) : '';
  const edits: TextEdit[] = [];
  const markups: string[] = [];
  for (const { n, area } of areaShapes(paper, doc, ids)) {
    if (!owners.has(n.id)) continue;
    // What's left of the shape; a hair-thin sliver from rounding counts as nothing.
    const leftItem = area.subtract(cut, { insert: false }) as paper.CompoundPath;
    const [, , vbw] = viewBoxOf(doc);
    const left = Math.abs(leftItem.area) > (vbw * vbw) / 1e5 ? tidyD(leftItem.pathData) : '';
    const open = openLines(doc, n);
    const d = [left, open].filter(Boolean).join('');
    const parts: string[] = [];
    if (d) parts.push(withRule(pathMarkup(n, d), d));
    if (n.id === bottomOwner && merged) parts.push(withRule(pathMarkup(n, merged), merged));
    markups.push(...parts);
    edits.push(parts.length ? { start: n.start, end: n.end, text: parts.join(`\n${indentOf(source, n)}`) } : removeNodeEdit(source, n));
  }
  const out = applyEdits(source, edits);
  const kept = ids.filter((id) => !owners.has(id));
  const after = parseSvg(out);
  // Shapes that weren't touched keep their place in the selection (ids shift when a shape splits or goes).
  const keptMarkups = kept
    .map((id) => doc.nodes[id])
    .filter(Boolean)
    .map((n) => source.slice(n.start, n.end));
  const select = shapesByMarkup(out, [...markups, ...keptMarkups]).filter((id) => after.nodes[id]);
  return { source: out, select };
}

/**
 * Simplify: redraws each path with as few points as keep its shape (corners stay sharp, curves stay smooth). A path
 * that would come out no simpler is left alone.
 */
export function simplifyPaths(paper: PaperLib, source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const [, , vw] = viewBoxOf(doc);
  const flat = vw / 2000;
  const edits: TextEdit[] = [];
  for (const id of ids) {
    const n = doc.nodes[id];
    if (n?.tag !== 'path') continue;
    const d0 = attr(n, 'd') ?? '';
    const cp = new paper.CompoundPath({ pathData: d0, insert: false });
    const out = (cp.children as paper.Path[]).map((child) => {
      const c = child.clone({ insert: false }) as paper.Path;
      c.flatten(flat);
      const pts = c.segments.map((s) => s.point);
      if (child.closed) {
        if (pts.length > 1 && pts[0].getDistance(pts[pts.length - 1]) < 1e-6) pts.pop();
        return smoothPolygon(paper, pts, flat * 20, (vw / 600) ** 2);
      }
      return fitOpen(paper, pts, flat * 20, (vw / 600) ** 2);
    });
    const d = tidyD(new paper.CompoundPath({ children: out, insert: false }).pathData);
    if (d && normalizePath(d).length < normalizePath(d0).length) edits.push({ start: n.start, end: n.end, text: pathMarkup(n, d) });
  }
  return applyEdits(source, edits);
}

/** An open line through points, as few curves as fit, keeping its corners. */
function fitOpen(paper: PaperLib, pts: paper.Point[], minLong: number, tolerance: number): paper.Path {
  const out = new paper.Path({ insert: false });
  if (pts.length < 3) {
    pts.forEach((p) => out.add(p));
    return out;
  }
  const n = pts.length;
  const corner = (i: number) => {
    if (i === 0 || i === n - 1) return true;
    const a = pts[i].subtract(pts[i - 1]);
    const b = pts[i + 1].subtract(pts[i]);
    return Math.abs(a.getDirectedAngle(b)) > 30 || a.length > minLong * 4 || b.length > minLong * 4;
  };
  out.add(pts[0]);
  let runStart = 0;
  for (let i = 1; i < n; i++) {
    if (!corner(i)) continue;
    const run = pts.slice(runStart, i + 1);
    if (run.length > 2) {
      const fit = new paper.Path({ segments: run, insert: false });
      fit.simplify(tolerance);
      out.lastSegment.handleOut = fit.firstSegment.handleOut;
      for (const seg of fit.segments.slice(1)) out.add(new paper.Segment(seg.point, seg.handleIn, seg.handleOut));
    } else out.add(pts[i]);
    runStart = i;
  }
  return out;
}

/* ------------------------------------------------------------- variable width */

export type WidthStop = { t: number; w: number };

/** A line's variable width: its centre line, base width, and the widths set along it (t from 0 to 1). */
export function widthInfo(doc: SvgDoc, n: SvgNode): { center: string; base: number; stops: WidthStop[]; colour: string } | null {
  if (n.tag !== 'path') return null;
  const center = attr(n, 'data-vw-d');
  if (center !== undefined) {
    const stops = (attr(n, 'data-vw-stops') ?? '')
      .split(';')
      .map((s) => s.split(':').map(Number))
      .filter((p) => p.length === 2 && p.every(Number.isFinite))
      .map(([t, w]) => ({ t, w }));
    return { center, base: parseFloat(attr(n, 'data-vw-w') ?? '1') || 1, stops, colour: attr(n, 'fill') ?? 'currentColor' };
  }
  const stroke = inherited(doc, n, 'stroke');
  if (!stroke || stroke === 'none') return null;
  return { center: attr(n, 'd') ?? '', base: parseFloat(inherited(doc, n, 'stroke-width') ?? '1') || 1, stops: [], colour: stroke };
}

/** Width at a spot: each set width eases into the next; the ends keep the base width unless one is set there. */
export function widthAt(base: number, stops: WidthStop[], t: number): number {
  const list = [...stops].sort((a, b) => a.t - b.t);
  if (!list.length || list[0].t > 0.005) list.unshift({ t: 0, w: base });
  if (list[list.length - 1].t < 0.995) list.push({ t: 1, w: base });
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i];
    const b = list[i + 1];
    if (t <= b.t) {
      const f = b.t - a.t > 1e-9 ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
      return a.w + (b.w - a.w) * ((1 - Math.cos(Math.PI * f)) / 2);
    }
  }
  return list[list.length - 1].w;
}

/** The filled outline of a line drawn with a changing width. */
function variableOutline(paper: PaperLib, center: string, base: number, stops: WidthStop[], cap: string, vw: number): { d: string; closed: boolean } {
  const cp = new paper.CompoundPath({ pathData: center, insert: false });
  const kids = cp.children as paper.Path[];
  const total = kids.reduce((s, k) => s + k.length, 0) || 1;
  const step = vw / 300;
  const loops: paper.Path[] = [];
  let acc = 0;
  let anyClosed = false;
  for (const k of kids) {
    const L = k.length;
    if (L < 1e-9) continue;
    const offs = new Set<number>();
    const n = Math.max(8, Math.ceil(L / step));
    for (let i = 0; i <= n; i++) offs.add((i * L) / n);
    // Sharp corners get both directions, so the outline turns the corner instead of cutting it.
    const corners = new Map<number, [paper.Point, paper.Point]>();
    let run = 0;
    k.curves.forEach((c, i) => {
      if (i > 0) {
        const prev = k.curves[i - 1];
        const tin = prev.getTangentAtTime(1);
        const tout = c.getTangentAtTime(0);
        if (Math.abs(tin.getDirectedAngle(tout)) > 10) corners.set(run, [tin, tout]);
        offs.add(run);
      }
      run += c.length;
    });
    const list = [...offs].sort((a, b) => a - b).filter((o, i, arr) => (k.closed ? o < L - 1e-9 : true) && (i === 0 || o - arr[i - 1] > 1e-9));
    const left: paper.Point[] = [];
    const right: paper.Point[] = [];
    for (const o of list) {
      const p = k.getPointAt(Math.min(o, L));
      const half = widthAt(base, stops, (acc + o) / total) / 2;
      const turn = corners.get(o);
      const normals = turn ? turn.map((t) => t.rotate(90, new paper.Point(0, 0)).normalize()) : [k.getNormalAt(Math.min(o, L)).normalize()];
      for (const nm of normals) {
        left.push(p.add(nm.multiply(half)));
        right.push(p.subtract(nm.multiply(half)));
      }
    }
    if (left.length < 2) continue;
    if (k.closed) {
      anyClosed = true;
      loops.push(new paper.Path({ segments: left, closed: true, insert: false }));
      loops.push(new paper.Path({ segments: right.reverse(), closed: true, insert: false }));
    } else {
      const capPts = (p: paper.Point, nm: paper.Point, tan: paper.Point, half: number, flip: number): paper.Point[] => {
        if (cap === 'round') {
          const out: paper.Point[] = [];
          for (let i = 1; i < 12; i++) {
            const a = (Math.PI * i) / 12;
            out.push(p.add(nm.multiply(Math.cos(a) * half * flip)).add(tan.multiply(Math.sin(a) * half * flip)));
          }
          return out;
        }
        if (cap === 'square')
          return [p.add(nm.multiply(half * flip)).add(tan.multiply(half * flip)), p.subtract(nm.multiply(half * flip)).add(tan.multiply(half * flip))];
        return [];
      };
      const endP = k.getPointAt(L);
      const endN = k.getNormalAt(L).normalize();
      const endT = k.getTangentAt(L).normalize();
      const startP = k.getPointAt(0);
      const startN = k.getNormalAt(0).normalize();
      const startT = k.getTangentAt(0).normalize();
      const endHalf = widthAt(base, stops, (acc + L) / total) / 2;
      const startHalf = widthAt(base, stops, acc / total) / 2;
      const ring = [
        ...left,
        ...capPts(endP, endN, endT, endHalf, 1),
        ...right.reverse(),
        ...capPts(startP, startN.multiply(-1), startT.multiply(-1), startHalf, 1),
      ];
      loops.push(new paper.Path({ segments: ring, closed: true, insert: false }));
    }
    acc += L;
  }
  const flat = vw / 3000;
  const clean = loops.map((l) =>
    smoothPolygon(
      paper,
      l.segments.map((s) => s.point),
      flat * 20,
      (vw / 1500) ** 2,
    ),
  );
  return { d: tidyD(new paper.CompoundPath({ children: clean, insert: false }).pathData), closed: anyClosed };
}

/**
 * Variable width: sets the widths along a line. The path becomes the filled outline (so it exports as plain SVG
 * anywhere), and keeps its centre line and widths so they can be changed again. With no widths left it goes back
 * to a plain line.
 */
export function applyWidths(paper: PaperLib, source: string, nodeId: number, stops: WidthStop[]): string {
  const doc = parseSvg(source);
  const n = doc.nodes[nodeId];
  if (!n) return source;
  const info = widthInfo(doc, n);
  if (!info) return source;
  const had = attr(n, 'data-vw-d') !== undefined;
  const store = (v: string | undefined) => (v === undefined ? '' : v);
  if (!stops.length) {
    if (!had) return source;
    const back = (v: string | undefined) => (v ? v : null);
    return setAttrsOn(source, [nodeId], {
      d: info.center,
      stroke: back(attr(n, 'data-vw-stroke')),
      fill: back(attr(n, 'data-vw-fill')),
      'fill-rule': back(attr(n, 'data-vw-rule')),
      'data-vw-d': null,
      'data-vw-w': null,
      'data-vw-stops': null,
      'data-vw-stroke': null,
      'data-vw-fill': null,
      'data-vw-rule': null,
      'data-vw-cap': null,
    });
  }
  const [, , vw] = viewBoxOf(doc);
  const cap = had ? (attr(n, 'data-vw-cap') ?? 'butt') : (inherited(doc, n, 'stroke-linecap') ?? 'butt');
  const { d, closed } = variableOutline(paper, info.center, info.base, stops, cap, vw);
  if (!d) return source;
  const keep = (name: string, now: string | undefined) => (had ? (attr(n, name) ?? '') : store(now));
  return setAttrsOn(source, [nodeId], {
    'data-vw-stroke': keep('data-vw-stroke', attr(n, 'stroke')),
    'data-vw-fill': keep('data-vw-fill', attr(n, 'fill')),
    'data-vw-rule': keep('data-vw-rule', attr(n, 'fill-rule')),
    'data-vw-d': info.center,
    'data-vw-w': String(info.base),
    'data-vw-cap': cap,
    'data-vw-stops': stops.map((s) => `${Number(s.t.toFixed(4))}:${Number(s.w.toFixed(3))}`).join(';'),
    d,
    fill: info.colour,
    stroke: 'none',
    'fill-rule': closed ? 'evenodd' : 'nonzero',
  });
}
