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

/** `var`: the colour variable the stop follows, if any. */
/** A gradient stop: where (0–1), its colour, and its opacity (0–1; left out, 1), like Figma's. */
export type GradientStop = { offset: number; color: string; var?: string; opacity?: number };
/**
 * Figma's four gradient types. Angular and diamond have no SVG element of their own: see `drawnGradient`. A radial
 * one also has a centre and a radius, in the shape's box (0–1; left out, the middle and half the box).
 */
export type Gradient = {
  kind: 'linear' | 'radial' | 'angular' | 'diamond';
  angle: number;
  stops: GradientStop[];
  center?: [number, number];
  radius?: number;
};
export const GRADIENT_KINDS: Gradient['kind'][] = ['linear', 'radial', 'angular', 'diamond'];
/** The attribute that marks a pattern as an angular or diamond gradient (with its stops and angle beside it). */
export const DRAWN_GRADIENT = 'data-mvs-grad';

export const DEFAULT_GRADIENT: Gradient = {
  kind: 'linear',
  angle: 90,
  stops: [
    { offset: 0, color: '#8b7bff' },
    { offset: 1, color: '#4b2fd6' },
  ],
};

const isGradient = (n: SvgNode | undefined) =>
  n?.tag === 'linearGradient' || n?.tag === 'radialGradient' || (n?.tag === 'pattern' && attr(n, DRAWN_GRADIENT) !== undefined);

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
  if (g.tag === 'pattern') {
    const kind = attr(g, DRAWN_GRADIENT) === 'diamond' ? 'diamond' : 'angular';
    const stops = (attr(g, 'data-mvs-stops') ?? '')
      .split(';')
      .map((x) => x.split(' '))
      .filter((p) => (p.length === 2 || p.length === 3) && /^#[0-9a-f]{3,8}$/i.test(p[1]))
      .map(([o, c, op]) => ({ offset: num01(o, 0), color: c, ...(op !== undefined && Number(op) < 1 ? { opacity: num01(op, 1) } : {}) }));
    return { kind, angle: Math.round(parseFloat(attr(g, 'data-mvs-angle') ?? '0') || 0), stops: stops.length ? stops : DEFAULT_GRADIENT.stops };
  }
  const stops = g.children
    .map((c) => doc.nodes[c])
    .filter((c) => c.tag === 'stop')
    .map((c) => {
      const v = attr(c, 'data-mvs-stop-color-var');
      const op = num01(attr(c, 'stop-opacity'), 1);
      return { offset: num01(attr(c, 'offset'), 0), color: attr(c, 'stop-color') ?? '#000', ...(v ? { var: v } : {}), ...(op < 1 ? { opacity: op } : {}) };
    });
  if (g.tag === 'radialGradient') {
    const [cx, cy, r] = [num01(attr(g, 'cx'), 0.5), num01(attr(g, 'cy'), 0.5), num01(attr(g, 'r'), 0.5)];
    return {
      kind: 'radial',
      angle: 0,
      stops,
      ...(cx !== 0.5 || cy !== 0.5 ? { center: [cx, cy] as [number, number] } : {}),
      ...(r !== 0.5 ? { radius: r } : {}),
    };
  }
  const [x1, y1, x2, y2] = [num01(attr(g, 'x1'), 0), num01(attr(g, 'y1'), 0), num01(attr(g, 'x2'), 1), num01(attr(g, 'y2'), 0)];
  return { kind: 'linear', angle: Math.round((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI), stops };
}

/** A stop list's colour at `t` (0–1), as rgb(): drawn gradients use rgb(), so colour lists see their stops only. */
/** The opacity a gradient has at `t` (0–1), between its stops. */
export function stopOpacityAt(stops: GradientStop[], t: number): number {
  const list = [...stops].sort((a, b) => a.offset - b.offset);
  if (!list.length) return 1;
  const op = (s: GradientStop) => s.opacity ?? 1;
  if (t <= list[0].offset) return op(list[0]);
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]];
    if (t <= b.offset) return b.offset === a.offset ? op(b) : op(a) + ((op(b) - op(a)) * (t - a.offset)) / (b.offset - a.offset);
  }
  return op(list[list.length - 1]);
}

/** The colour a gradient has at `t` (0–1), as hex: what a stop added there starts as, like Figma's. */
export function stopColourAt(stops: GradientStop[], t: number): string {
  const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(colourAt(stops, t));
  return m
    ? `#${m
        .slice(1, 4)
        .map((v) => Number(v).toString(16).padStart(2, '0'))
        .join('')}`
    : '#000000';
}

function colourAt(stops: GradientStop[], t: number): string {
  const list = [...stops].sort((a, b) => a.offset - b.offset);
  const rgb = (hex: string) => {
    const h = hex.length === 4 ? hex.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : hex.slice(0, 7);
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  if (!list.length) return 'rgb(0,0,0)';
  let i = list.findIndex((s) => s.offset >= t);
  if (i <= 0) i = i === 0 ? 0 : list.length - 1;
  const b = list[i];
  const a = list[Math.max(0, i - 1)];
  const k = b.offset === a.offset ? 1 : Math.min(1, Math.max(0, (t - a.offset) / (b.offset - a.offset)));
  const [ca, cb] = [rgb(a.color), rgb(b.color)];
  const [r, g, bl] = ca.map((v, j) => Math.round(v + (cb[j] - v) * k));
  return `rgb(${r},${g},${bl})`;
}

/**
 * Angular and diamond gradients as plain SVG, so they show and export everywhere: a one-tile pattern over the shape's
 * box. Angular: thin wedges around the centre, each one colour (a hair wider, so no seams). Diamond: exact, from four
 * linear gradients, one per quarter (in a quarter, |x| + |y| changes in a straight line). Its stops and angle are
 * kept as notes, read back by `gradientOf`.
 */
function drawnGradient(id: string, g: Gradient): string {
  const notes = `${DRAWN_GRADIENT}="${g.kind}" data-mvs-angle="${fmt(g.angle, 2)}" data-mvs-stops="${g.stops.map((s) => `${fmt(s.offset, 3)} ${s.color}${s.opacity !== undefined && s.opacity < 1 ? ` ${fmt(s.opacity, 3)}` : ''}`).join(';')}"`;
  const open = `<pattern id="${id}" patternContentUnits="objectBoundingBox" width="1" height="1" ${notes}>`;
  const turn = g.angle ? ` transform="rotate(${fmt(g.angle, 2)} 0.5 0.5)"` : '';
  let body = '';
  if (g.kind === 'angular') {
    const n = 120;
    const r = 0.75;
    const pt = (a: number) => `${fmt(0.5 + r * Math.sin(a), 4)} ${fmt(0.5 - r * Math.cos(a), 4)}`;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1.6) / n) * Math.PI * 2;
      const op = stopOpacityAt(g.stops, (i + 0.5) / n);
      // (See-through wedges don't overlap: each is its own width, so no darker seams.)
      const a1o = op < 1 ? ((i + 1) / n) * Math.PI * 2 : a1;
      body += `<path d="M0.5 0.5L${pt(a0)}L${pt(a1o)}Z" fill="${colourAt(g.stops, (i + 0.5) / n)}"${op < 1 ? ` fill-opacity="${fmt(op, 3)}"` : ''} />`;
    }
    // Up to a full turn: the last wedge meets the first.
  } else {
    const stops = [...g.stops]
      .sort((a, b) => a.offset - b.offset)
      .map(
        (s) =>
          `<stop offset="${fmt(s.offset, 3)}" stop-color="${colourAt(g.stops, s.offset)}"${(s.opacity ?? 1) < 1 ? ` stop-opacity="${fmt(s.opacity!, 3)}"` : ''} />`,
      )
      .join('');
    // Each quarter: a gradient from the centre to where |x| + |y| reaches the box's edge midpoints, padded past it.
    const q = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ];
    for (let i = 0; i < 4; i++) {
      const [sx, sy] = q[i];
      body += `<linearGradient id="${id}-q${i}" gradientUnits="userSpaceOnUse" x1="0.5" y1="0.5" x2="${0.5 + 0.25 * sx}" y2="${0.5 + 0.25 * sy}">${stops}</linearGradient>`;
    }
    for (let i = 0; i < 4; i++) {
      const [sx, sy] = q[i];
      // (A hair over the middle lines: the quarters match there, so overlapping hides the seams.)
      body += `<rect x="${sx > 0 ? 0.495 : -0.5}" y="${sy > 0 ? 0.495 : -0.5}" width="1.005" height="1.005" fill="url(#${id}-q${i})" />`;
    }
  }
  // A pattern's parts take the look of where the pattern sits (an icon's thick stroke): no stroke of their own.
  return `${open}<g stroke="none"${turn}>${body}</g></pattern>`;
}

function gradientMarkup(id: string, g: Gradient): string {
  if (g.kind === 'angular' || g.kind === 'diamond') return drawnGradient(id, g);
  // A stop bound to a colour variable keeps its link (the variable redraws it on every change).
  const stops = g.stops
    .map(
      (s) =>
        `<stop offset="${fmt(Math.min(1, Math.max(0, s.offset)), 3)}" stop-color="${s.color}"${(s.opacity ?? 1) < 1 ? ` stop-opacity="${fmt(s.opacity!, 3)}"` : ''}${s.var ? ` data-mvs-stop-color-var="${s.var}"` : ''} />`,
    )
    .join('');
  if (g.kind === 'radial') {
    const [cx, cy] = g.center ?? [0.5, 0.5];
    return `<radialGradient id="${id}" cx="${fmt(cx, 3)}" cy="${fmt(cy, 3)}" r="${fmt(g.radius ?? 0.5, 3)}">${stops}</radialGradient>`;
  }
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
    // Never into a made <defs> (a shape's effect filters): that one is rebuilt and would drop the gradient.
    last?.tag === 'defs' && !last.selfClosing && attr(last, 'data-mvs-made') === undefined
      ? { start: last.closeStart, end: last.closeStart, text: markup }
      : appendToRootEdit(after, `<defs>${markup}</defs>`);
  return edit ? applyEdits(withRefs, [edit]) : source;
}
