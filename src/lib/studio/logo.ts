import { convertToPath, type EditResult } from './edit';
import { fmt, type Point } from './pathData';
import { mapShape } from './shapes';
import { appendToRootEdit, applyEdits, attr, gradientRef, insertAfterEdit, NAME_ATTR, parseSvg, setAttrEdit, SHAPE_TAGS, type SvgNode } from './svgDoc';

/**
 * Logo tools, like Illustrator's: star and polygon shapes that stay editable (point count, inner radius), kept as
 * a plain <polygon> with the settings in `data-mvs-*` notes (editor-only: exports drop them).
 */

export type Spiky = { kind: 'polygon' | 'star'; count: number; ratio: number };

export const SHAPE_ATTR = 'data-mvs-shape';
export const COUNT_ATTR = 'data-mvs-count';
export const RATIO_ATTR = 'data-mvs-ratio';

export const POLYGON_DEFAULT: Spiky = { kind: 'polygon', count: 3, ratio: 1 };
/** Five points with the inner ring at 38.2%: the classic star (Figma and Illustrator start here too). */
export const STAR_DEFAULT: Spiky = { kind: 'star', count: 5, ratio: 0.382 };

/** The corners of a polygon or star around the unit circle, starting straight up. */
function unitPoints({ kind, count, ratio }: Spiky): Point[] {
  const n = Math.max(3, Math.round(count));
  const out: Point[] = [];
  const steps = kind === 'star' ? n * 2 : n;
  for (let i = 0; i < steps; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / steps;
    const r = kind === 'star' && i % 2 === 1 ? ratio : 1;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

/** The shape's corners fitted to fill the box exactly (like drawing it with the box). */
export function spikyPoints(spec: Spiky, x: number, y: number, w: number, h: number): Point[] {
  const pts = unitPoints(spec);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = w / (maxX - minX || 1);
  const sy = h / (maxY - minY || 1);
  return pts.map(([px, py]) => [x + (px - minX) * sx, y + (py - minY) * sy]);
}

const writePts = (pts: Point[]) => pts.map((p) => `${fmt(p[0])},${fmt(p[1])}`).join(' ');

/** Markup for a new star or polygon filling the box. */
export function spikyMarkup(spec: Spiky, x: number, y: number, w: number, h: number, extra: string): string {
  const notes = `${SHAPE_ATTR}="${spec.kind}" ${COUNT_ATTR}="${spec.count}"${spec.kind === 'star' ? ` ${RATIO_ATTR}="${spec.ratio}"` : ''}`;
  return `<polygon points="${writePts(spikyPoints(spec, x, y, w, h))}" ${notes}${extra} />`;
}

/** A shape's star or polygon settings, if it was drawn with those tools. */
export function spikyOf(node: SvgNode | undefined): Spiky | null {
  if (node?.tag !== 'polygon') return null;
  const kind = attr(node, SHAPE_ATTR);
  if (kind !== 'star' && kind !== 'polygon') return null;
  const count = Number(attr(node, COUNT_ATTR)) || (kind === 'star' ? 5 : 3);
  const ratio = Number(attr(node, RATIO_ATTR)) || STAR_DEFAULT.ratio;
  return { kind, count, ratio };
}

/** Changes a star's or polygon's point count or inner radius, keeping the box it sits in. */
export function setSpiky(source: string, id: number, patch: Partial<Pick<Spiky, 'count' | 'ratio'>>): string {
  const doc = parseSvg(source);
  const node = doc.nodes[id];
  const spec = spikyOf(node);
  if (!node || !spec) return source;
  const next: Spiky = {
    ...spec,
    count: Math.min(60, Math.max(3, Math.round(patch.count ?? spec.count))),
    ratio: Math.min(0.99, Math.max(0.05, patch.ratio ?? spec.ratio)),
  };
  const pts = (attr(node, 'points') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const xs = pts.filter((_, i) => i % 2 === 0);
  const ys = pts.filter((_, i) => i % 2 === 1);
  if (!xs.length) return source;
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  const edits = [setAttrEdit(node, 'points', writePts(spikyPoints(next, x, y, w, h))), setAttrEdit(node, COUNT_ATTR, String(next.count))];
  if (next.kind === 'star') edits.push(setAttrEdit(node, RATIO_ATTR, String(Number(next.ratio.toFixed(3)))));
  return applyEdits(source, edits);
}

/* ------------------------------------------------------- repeat and mirror */

const ROUND = (n: number) => Number(n.toFixed(4));

/** Picked drawable shapes in document order (groups are left out: their shapes can be picked instead). */
function pickedShapes(doc: ReturnType<typeof parseSvg>, ids: number[]): SvgNode[] {
  return [...new Set(ids)]
    .sort((a, b) => a - b)
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => Boolean(n) && SHAPE_TAGS.has(n.tag));
}

/**
 * Copies of the picked shapes, each moved by `map` (one map per copy), placed just after the last picked shape.
 * Copies drop their layer names so they get fresh ones. Gives the source and every shape to pick (originals + copies).
 */
function addCopies(source: string, ids: number[], maps: { map: (p: Point) => Point; mirrored: boolean }[]): EditResult {
  const doc = parseSvg(source);
  const nodes = pickedShapes(doc, ids);
  if (!nodes.length || !maps.length) return { source };
  const copies: string[] = [];
  for (const { map, mirrored } of maps) {
    const moved = applyEdits(
      source,
      nodes.flatMap((n) => Object.entries(mapShape(n, map, mirrored)).map(([k, v]) => setAttrEdit(n, k, v))),
    );
    const after = parseSvg(moved);
    for (const n of nodes) {
      const m = after.nodes[n.id];
      copies.push(moved.slice(m.start, m.end).replace(new RegExp(`\\s${NAME_ATTR}="[^"]*"`), ''));
    }
  }
  const last = nodes[nodes.length - 1];
  const out = applyEdits(source, [insertAfterEdit(source, last, copies.join('\n'))]);
  const made = copies.map((_, k) => last.id + 1 + k);
  return { source: out, select: [...nodes.map((n) => n.id), ...made] };
}

/**
 * Repeat around a centre, like Illustrator's rotate-copy: `count` copies in all (the picked shapes included), spread
 * evenly around `center`. Rectangles and ellipses become paths, so turned copies keep their shape.
 */
export function repeatAround(source: string, ids: number[], count: number, center: Point): EditResult {
  const n = Math.max(2, Math.min(72, Math.round(count)));
  const doc = parseSvg(source);
  const boxy = pickedShapes(doc, ids)
    .filter((s) => s.tag === 'rect' || s.tag === 'ellipse')
    .map((s) => s.id);
  const base = boxy.length ? convertToPath(source, boxy) : source;
  const maps = Array.from({ length: n - 1 }, (_, k) => {
    const a = ((k + 1) * 2 * Math.PI) / n;
    const [co, si] = [Math.cos(a), Math.sin(a)];
    return {
      map: ([x, y]: Point): Point => [
        ROUND(center[0] + (x - center[0]) * co - (y - center[1]) * si),
        ROUND(center[1] + (x - center[0]) * si + (y - center[1]) * co),
      ],
      mirrored: false,
    };
  });
  return addCopies(base, ids, maps);
}

/** Mirror copy, like Illustrator's reflect-copy: a flipped copy across the line through `center` (left↔right or up↕down). */
export function mirrorCopy(source: string, ids: number[], axis: 'h' | 'v', center: Point): EditResult {
  const map = ([x, y]: Point): Point => (axis === 'h' ? [ROUND(2 * center[0] - x), y] : [x, ROUND(2 * center[1] - y)]);
  return addCopies(source, ids, [{ map, mirrored: true }]);
}

/* --------------------------------------------------------------- gradients */

export type GradientStop = { offset: number; color: string };
export type Gradient = { kind: 'linear' | 'radial'; angle: number; stops: GradientStop[] };

export const DEFAULT_GRADIENT: Gradient = {
  kind: 'linear',
  angle: 90,
  stops: [
    { offset: 0, color: '#8b7bff' },
    { offset: 1, color: '#4b2fd6' },
  ],
};

const isGradient = (n: SvgNode | undefined) => n?.tag === 'linearGradient' || n?.tag === 'radialGradient';

function gradientNode(doc: ReturnType<typeof parseSvg>, id: string): SvgNode | undefined {
  return doc.nodes.find((n) => isGradient(n) && attr(n, 'id') === id);
}

const num01 = (v: string | undefined, d: number) => {
  if (v === undefined) return d;
  const n = parseFloat(v);
  return Number.isFinite(n) ? (v.trim().endsWith('%') ? n / 100 : n) : d;
};

/** The gradient a shape's fill (or stroke) uses, read back into simple settings; null for a plain colour. */
export function gradientOf(doc: ReturnType<typeof parseSvg>, node: SvgNode | undefined, prop: 'fill' | 'stroke' = 'fill'): Gradient | null {
  const id = gradientRef(node ? attr(node, prop) : undefined);
  const g = id ? gradientNode(doc, id) : undefined;
  if (!g) return null;
  const stops = g.children
    .map((c) => doc.nodes[c])
    .filter((c) => c.tag === 'stop')
    .map((c) => ({ offset: num01(attr(c, 'offset'), 0), color: attr(c, 'stop-color') ?? '#000' }));
  if (g.tag === 'radialGradient') return { kind: 'radial', angle: 0, stops };
  const [x1, y1, x2, y2] = [num01(attr(g, 'x1'), 0), num01(attr(g, 'y1'), 0), num01(attr(g, 'x2'), 1), num01(attr(g, 'y2'), 0)];
  return { kind: 'linear', angle: Math.round((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI), stops };
}

function gradientMarkup(id: string, g: Gradient): string {
  const stops = g.stops.map((s) => `<stop offset="${fmt(Math.min(1, Math.max(0, s.offset)), 3)}" stop-color="${s.color}" />`).join('');
  if (g.kind === 'radial') return `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5">${stops}</radialGradient>`;
  const a = (g.angle * Math.PI) / 180;
  const [c, s] = [Math.cos(a) / 2, Math.sin(a) / 2];
  return `<linearGradient id="${id}" x1="${fmt(0.5 - c, 3)}" y1="${fmt(0.5 - s, 3)}" x2="${fmt(0.5 + c, 3)}" y2="${fmt(0.5 + s, 3)}">${stops}</linearGradient>`;
}

/**
 * Fills (or strokes) the picked shapes with a gradient, like Illustrator's: one gradient they share, kept in a
 * <defs> at the end of the file so no shape changes place. A gradient only these shapes use is changed in place.
 * `null` puts a plain colour back (the first stop's).
 */
export function setGradient(source: string, ids: number[], g: Gradient | null, prop: 'fill' | 'stroke' = 'fill'): string {
  const doc = parseSvg(source);
  const nodes = pickedShapes(doc, ids);
  if (!nodes.length || !doc.root) return source;
  const refs = nodes.map((n) => gradientRef(attr(n, prop)));
  if (!g) {
    const first = refs[0] ? gradientOf(doc, nodes[0], prop) : null;
    return applyEdits(
      source,
      nodes.map((n) => setAttrEdit(n, prop, first?.stops[0]?.color ?? 'currentColor')),
    );
  }
  const shared = refs[0] && refs.every((r) => r === refs[0]) ? refs[0] : null;
  const usedElsewhere =
    shared !== null && doc.nodes.some((n) => !nodes.includes(n) && (gradientRef(attr(n, 'fill')) === shared || gradientRef(attr(n, 'stroke')) === shared));
  const existing = shared && !usedElsewhere ? gradientNode(doc, shared) : undefined;
  if (existing && shared) return applyEdits(source, [{ start: existing.start, end: existing.end, text: gradientMarkup(shared, g) }]);
  // A new gradient with an id nothing else uses.
  const taken = new Set(doc.nodes.map((n) => attr(n, 'id')).filter(Boolean));
  let id = '';
  for (let k = 1; !id || taken.has(id); k++) id = `mvs-g${k}`;
  const withRefs = applyEdits(
    source,
    nodes.map((n) => setAttrEdit(n, prop, `url(#${id})`)),
  );
  const after = parseSvg(withRefs);
  const root = after.root!;
  const last = root.children.length ? after.nodes[root.children[root.children.length - 1]] : null;
  const markup = gradientMarkup(id, g);
  const edit =
    last?.tag === 'defs' && !last.selfClosing
      ? { start: last.closeStart, end: last.closeStart, text: markup }
      : appendToRootEdit(after, `<defs>${markup}</defs>`);
  return edit ? applyEdits(withRefs, [edit]) : source;
}
