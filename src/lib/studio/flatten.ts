import { parsePath, type Point } from './pathData';
import { tightPathBounds } from './vector';
import { BOX_ATTR, ROT_ATTR } from './edit';
import { CORNERS_ATTR, RADIUS_ATTR, shapeBounds, shapeToPathData } from './shapes';
import { attr, GRADIENT_TAGS, inherited, parseSvg, SHAPE_TAGS, viewBoxOf, type SvgDoc, type SvgNode } from './svgDoc';
import { scaleMore, scaleRuns, TEXT_ATTR } from './text';
import { IDENTITY, multiply, parseTransform, transformPathData, type Matrix } from './transform';

/*
 * A drawing's transforms worked into its shapes, so the selection box, Position, W and H and the points are exactly
 * where the drawing shows (Studio measures a shape's own numbers). Gradients, filters, clips and masks written in the
 * drawing's units follow: gradients and filter areas are kept relative to their shape, so they also come along when
 * it is moved or resized.
 */

type Box = [number, number, number, number];
type Attrs = Map<string, string>;

/** Thrown for the rare thing that can't be worked in exactly; the caller keeps the drawing as it was. */
class CantFlatten extends Error {}

/** Layers Studio itself redraws from their notes (live effects, components): never rewritten here. */
const LIVE = /\sdata-mvs-(live|symbol|instance|made|onpath="[^"])/;
const EPS = 1e-9;

const n4 = (v: number) => String(Math.round(v * 1e4) / 1e4 || 0);
const n8 = (v: number) => String(Math.round(v * 1e8) / 1e8 || 0);
const matrixText = (m: Matrix) => `matrix(${m.map(n8).join(' ')})`;
const same = (a: Matrix, b: Matrix, eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);
const at = (m: Matrix, x: number, y: number): Point => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const hrefOf = (n: SvgNode) => (attr(n, 'href') ?? attr(n, 'xlink:href'))?.replace(/^#/, '');
const numbers = (v: string | undefined) =>
  (v ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
const refOf = (v: string | undefined) => /^\s*url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(v ?? '')?.[1] ?? null;

function inverse(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-12) return null;
  const [a, b, c, d, e, f] = m;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** The unit square laid over a box, as gradients in box units are; null for a flat box (they paint nothing on one). */
const boxMatrix = (b: Box | null): Matrix | null => (b && b[2] - b[0] > 1e-6 && b[3] - b[1] > 1e-6 ? [b[2] - b[0], 0, 0, b[3] - b[1], b[0], b[1]] : null);

const union = (a: Box | null, b: Box | null): Box | null =>
  !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

/** A box through a matrix (the box around it when turned). */
function mapBox(m: Matrix, [x1, y1, x2, y2]: Box): Box {
  const pts = [at(m, x1, y1), at(m, x2, y1), at(m, x1, y2), at(m, x2, y2)];
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

/** Whether an opened file holds shapes placed by a transform of their own (an imported drawing), which Studio can't measure. */
export function needsFlatten(source: string): boolean {
  if (!/\stransform="/.test(source) || LIVE.test(source)) return false;
  const doc = parseSvg(source);
  if (doc.error || !doc.root) return false;
  const walk = (n: SvgNode): boolean =>
    n.children.some((id) => {
      const c = doc.nodes[id];
      if (c.tag !== 'g' && !SHAPE_TAGS.has(c.tag)) return false;
      const t = attr(c, 'transform');
      // (A turned picture layer carries its angle this way: Studio reads that one.)
      if (t !== undefined && !same(parseTransform(t), IDENTITY) && !(c.tag !== 'g' && /^\s*rotate\(/.test(t) && (c.tag === 'image' || c.tag === 'rect')))
        return true;
      return walk(c);
    });
  return walk(doc.root);
}

/** An opened file's drawing with its transforms worked in, or as it was when it has none (or can't be, exactly). */
export function flattened(source: string): string {
  return needsFlatten(source) ? (flattenTransforms(source) ?? source) : source;
}

/**
 * The drawing rewritten with every transform worked into its shapes, `fit` first (the drawing scaled to its pixel
 * size, with `viewBox` as the new one). Null when something in it can't be.
 */
export function flattenTransforms(source: string, fit: Matrix = IDENTITY, viewBox?: string): string | null {
  const doc = parseSvg(source);
  if (doc.error || !doc.root || LIVE.test(source)) return null;
  try {
    return new Flattener(doc).run(fit, viewBox);
  } catch (e) {
    if (e instanceof CantFlatten) return null;
    throw e;
  }
}

class Flattener {
  private readonly byId = new Map<string, SvgNode>();
  private readonly defs: string[] = [];
  /** What was already written, so shapes that share a gradient (and place) keep sharing it. */
  private readonly written = new Map<string, string>();
  private readonly ids = new Set<string>();
  private readonly using = new Set<number>();

  constructor(private readonly doc: SvgDoc) {
    for (const n of doc.nodes) {
      const id = attr(n, 'id');
      if (id === undefined) continue;
      this.ids.add(id);
      if (!this.byId.has(id)) this.byId.set(id, n);
    }
  }

  run(fit: Matrix, viewBox: string | undefined): string {
    const root = this.doc.root!;
    const attrs: Attrs = new Map(root.attrs.map((a) => [a.name, a.value]));
    if (viewBox) attrs.set('viewBox', viewBox);
    const sw = parseFloat(attrs.get('stroke-width') ?? '');
    const k = scaleOf(fit);
    if (sw > 0 && Math.abs(k - 1) > EPS) attrs.set('stroke-width', n4(sw * k));
    const body = root.children.map((id) => this.emit(this.doc.nodes[id], fit).text).filter(Boolean);
    const defs = this.defs.length ? `<defs>${this.defs.join('')}</defs>` : '';
    return `${open('svg', attrs)}${defs}${body.join('\n')}</svg>`;
  }

  /** One element (and what's in it) with `outer` and its own transform worked in, and its box. */
  private emit(n: SvgNode, outer: Matrix): { text: string; box: Box | null } {
    const none = { text: '', box: null };
    if (n.tag === 'title' || n.tag === 'desc') return { text: this.doc.source.slice(n.start, n.end), box: null };
    const m = multiply(outer, parseTransform(attr(n, 'transform')));
    if (SHAPE_TAGS.has(n.tag)) return this.shape(n, m);
    if (n.tag === 'use') return this.used(n, m);
    if (n.tag !== 'g' && n.tag !== 'switch' && n.tag !== 'a') return none;
    const kids = n.children.map((id) => this.emit(this.doc.nodes[id], m));
    const box = kids.reduce<Box | null>((b, k) => union(b, k.box), null);
    const body = kids.map((k) => k.text).filter(Boolean);
    if (!body.length) return none;
    const attrs: Attrs = new Map(n.attrs.filter((a) => a.name !== 'transform' && !a.name.includes('href')).map((a) => [a.name, a.value]));
    const sw = parseFloat(attrs.get('stroke-width') ?? '');
    if (sw > 0) attrs.set('stroke-width', n4(sw * scaleOf(m)));
    this.looks(attrs, m, box);
    return { text: `${open('g', attrs)}${body.join('\n')}</g>`, box };
  }

  /** A `<use>`: Studio has no such layer, so what it shows is written out in its place. */
  private used(n: SvgNode, m: Matrix): { text: string; box: Box | null } {
    const target = this.byId.get((attr(n, 'href') ?? attr(n, 'xlink:href') ?? '').replace(/^#/, ''));
    if (!target || this.using.has(target.id) || (target.tag !== 'g' && target.tag !== 'use' && !SHAPE_TAGS.has(target.tag))) return { text: '', box: null };
    this.using.add(target.id);
    const [x = 0] = numbers(attr(n, 'x'));
    const [y = 0] = numbers(attr(n, 'y'));
    const inner = this.emit(target, multiply(m, [1, 0, 0, 1, x, y]));
    this.using.delete(target.id);
    if (!inner.text) return inner;
    const attrs: Attrs = new Map(
      n.attrs.filter((a) => !['transform', 'x', 'y', 'width', 'height', 'id'].includes(a.name) && !a.name.includes('href')).map((a) => [a.name, a.value]),
    );
    this.looks(attrs, m, inner.box);
    return attrs.size ? { text: `${open('g', attrs)}${inner.text}</g>`, box: inner.box } : inner;
  }

  private shape(n: SvgNode, m: Matrix): { text: string; box: Box | null } {
    const { tag, attrs } = this.geometry(n, m);
    const box = shapeBounds({ ...n, tag, attrs: [...attrs].map(([name, value]) => ({ name, value, start: 0, end: 0, valueStart: 0, valueEnd: 0 })) });
    // The box before, for paint kept in box units.
    const before = shapeBounds(n);
    for (const name of ['fill', 'stroke'] as const) {
      const value = inherited(this.doc, n, name);
      const id = refOf(value);
      if (id) attrs.set(name, this.paint(id, value!, m, before, box));
    }
    const k = scaleOf(m);
    const stroke = inherited(this.doc, n, 'stroke');
    if (stroke && stroke !== 'none' && Math.abs(k - 1) > EPS && inherited(this.doc, n, 'vector-effect') !== 'non-scaling-stroke') {
      const sw = parseFloat(inherited(this.doc, n, 'stroke-width') ?? '1');
      if (Number.isFinite(sw)) attrs.set('stroke-width', n4(sw * k));
      const dash = inherited(this.doc, n, 'stroke-dasharray');
      if (dash && dash !== 'none')
        attrs.set(
          'stroke-dasharray',
          numbers(dash)
            .map((v) => n4(v * k))
            .join(' '),
        );
      const off = parseFloat(inherited(this.doc, n, 'stroke-dashoffset') ?? '');
      if (off) attrs.set('stroke-dashoffset', n4(off * k));
    }
    this.looks(attrs, m, box);
    return { text: open(tag, attrs, true), box };
  }

  /** The shape's own numbers through the matrix: its own kind when that can hold it, else a path. */
  private geometry(n: SvgNode, m: Matrix): { tag: string; attrs: Attrs } {
    const attrs: Attrs = new Map(n.attrs.filter((a) => a.name !== 'transform').map((a) => [a.name, a.value]));
    if (same(m, IDENTITY, EPS)) return { tag: n.tag, attrs };
    const num = (k: string) => parseFloat(attrs.get(k) ?? '0') || 0;
    const set = (k: string, v: number) => attrs.set(k, n4(v));
    const [a, b, c, d] = m;
    const k = scaleOf(m);
    const upright = Math.abs(b) < 1e-7 && Math.abs(c) < 1e-7 && a > 0 && d > 0;
    const even = Math.abs(a - d) < 1e-6 * k && Math.abs(b + c) < 1e-6 * k;
    if (attrs.has(CORNERS_ATTR))
      attrs.set(
        CORNERS_ATTR,
        numbers(attrs.get(CORNERS_ATTR))
          .map((v) => n4(v * k))
          .join(' '),
      );
    if (attrs.has(RADIUS_ATTR)) set(RADIUS_ATTR, num(RADIUS_ATTR) * k);
    attrs.delete(BOX_ATTR);

    if (n.tag === 'image') {
      // A picture can only be a box, with an angle.
      if (!even) throw new CantFlatten();
      const [w, h] = [num('width') * k, num('height') * k];
      const [cx, cy] = at(m, num('x') + num('width') / 2, num('y') + num('height') / 2);
      set('x', cx - w / 2);
      set('y', cy - h / 2);
      set('width', w);
      set('height', h);
      if (!upright) attrs.set('transform', `rotate(${n4((Math.atan2(b, a) * 180) / Math.PI)} ${n4(cx)} ${n4(cy)})`);
      return { tag: 'image', attrs };
    }
    if (n.tag === 'line' || n.tag === 'polyline' || n.tag === 'polygon') {
      if (n.tag === 'line') {
        const p = at(m, num('x1'), num('y1'));
        const q = at(m, num('x2'), num('y2'));
        (['x1', 'y1'] as const).forEach((key, i) => set(key, p[i]));
        (['x2', 'y2'] as const).forEach((key, i) => set(key, q[i]));
      } else {
        const v = numbers(attrs.get('points'));
        const pts: string[] = [];
        for (let i = 0; i + 1 < v.length; i += 2)
          pts.push(
            at(m, v[i], v[i + 1])
              .map(n4)
              .join(','),
          );
        attrs.set('points', pts.join(' '));
      }
      return { tag: n.tag, attrs };
    }
    if (n.tag === 'circle' || n.tag === 'ellipse') {
      const rx = n.tag === 'circle' ? num('r') : num('rx');
      const ry = n.tag === 'circle' ? num('r') : num('ry');
      // (A plain circle is the same circle however it's turned or mirrored.)
      const round = Math.abs(rx - ry) < EPS && isSimilar(m) && !attrs.has('data-mvs-arc');
      if (upright || round) {
        const p = at(m, num('cx'), num('cy'));
        set('cx', p[0]);
        set('cy', p[1]);
        if (n.tag === 'circle' && (round || even)) set('r', rx * k);
        else {
          attrs.delete('r');
          set('rx', rx * (round ? k : a));
          set('ry', ry * (round ? k : d));
          return { tag: 'ellipse', attrs };
        }
        return { tag: n.tag, attrs };
      }
    }
    if (n.tag === 'rect' && upright) {
      const p = at(m, num('x'), num('y'));
      const r: [number, number] = [num(attrs.has('rx') ? 'rx' : 'ry'), num(attrs.has('ry') ? 'ry' : 'rx')];
      set('x', p[0]);
      set('y', p[1]);
      set('width', num('width') * a);
      set('height', num('height') * d);
      if (r[0] || r[1]) {
        set('rx', r[0] * a);
        if (attrs.has('ry') || !even) set('ry', r[1] * d);
      }
      return { tag: 'rect', attrs };
    }
    const data = shapeToPathData(n);
    if (data === null) throw new CantFlatten();
    if (n.tag !== 'path') for (const key of ['x', 'y', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height']) attrs.delete(key);
    if (n.tag === 'path' && attrs.has(TEXT_ATTR)) this.words(attrs, data, m, k);
    // The points come first, as elsewhere.
    attrs.delete('d');
    return { tag: 'path', attrs: new Map([['d', data ? transformPathData(data, m) : ''], ...attrs]) };
  }

  /** Editable text: its size and box go with its letters. A stretched, slanted or mirrored one becomes plain letters. */
  private words(attrs: Attrs, d: string, m: Matrix, k: number): void {
    const box = tightPathBounds(d);
    if (!box || !isSimilar(m, 0.02) || m[0] * m[3] - m[1] * m[2] < 0) {
      for (const key of [...attrs.keys()]) if (key.startsWith('data-mvs-')) attrs.delete(key);
      return;
    }
    // Unturned, about its own middle; the turn is kept beside it, as Studio's own turned layers do.
    const [cx, cy] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const [mx, my] = at(m, cx, cy);
    const flat: Matrix = [k, 0, 0, k, mx - cx * k, my - cy * k];
    for (const key of ['data-mvs-size', 'data-mvs-wrap', 'data-mvs-boxh', 'data-mvs-para'])
      if (attrs.has(key)) attrs.set(key, n4((parseFloat(attrs.get(key)!) || 0) * k));
    if (attrs.get('data-mvs-more')) attrs.set('data-mvs-more', scaleMore(attrs.get('data-mvs-more')!, k));
    if (attrs.get('data-mvs-runs')) attrs.set('data-mvs-runs', scaleRuns(attrs.get('data-mvs-runs')!, k));
    const frame = numbers(attrs.get('data-mvs-frame'));
    if (frame.length >= 3) attrs.set('data-mvs-frame', [...at(flat, frame[0], frame[1]), frame[2] * k, (frame[3] ?? 0) * k].map(n4).join(' '));
    const ink = numbers(attrs.get('data-mvs-ink'));
    if (ink.length === 2) attrs.set('data-mvs-ink', at(flat, ink[0], ink[1]).map(n4).join(' '));
    const deg = (Math.atan2(m[1], m[0]) * 180) / Math.PI + (parseFloat(attrs.get(ROT_ATTR) ?? '') || 0);
    if (Math.abs(deg) > 1e-3) attrs.set(ROT_ATTR, n4(deg));
  }

  /** The filter, clip and mask on a layer, following it. */
  private looks(attrs: Attrs, m: Matrix, box: Box | null): void {
    for (const name of ['filter', 'clip-path', 'mask']) {
      const id = refOf(attrs.get(name));
      if (!id) continue;
      const def = this.byId.get(id);
      const next = !def ? null : name === 'filter' ? this.filter(def, m, box) : this.clip(def, m, box);
      if (next) attrs.set(name, `url(#${next})`);
      else attrs.delete(name);
    }
  }

  private paint(id: string, value: string, m: Matrix, before: Box | null, after: Box | null): string {
    const def = this.byId.get(id);
    // Missing: what comes after it is used instead, else nothing (as the browser does).
    if (!def) return value.replace(/^\s*url\([^)]*\)\s*/, '') || 'none';
    if (def.tag === 'pattern') return `url(#${this.pattern(def, m, before, after)})`;
    if (def.tag !== 'linearGradient' && def.tag !== 'radialGradient') return 'none';
    const attrs: Attrs = new Map(def.attrs.filter((a) => a.name !== 'id').map((a) => [a.name, a.value]));
    const own = parseTransform(attrs.get('gradientTransform'));
    const user = attrs.get('gradientUnits') === 'userSpaceOnUse';
    const from = user ? IDENTITY : boxMatrix(before);
    // In box units on a flat shape it paints nothing: leave it so.
    if (!from) return `url(#${this.keep(def)})`;
    if (user) this.pinned(def, attrs);
    const to = boxMatrix(after);
    const back = to && inverse(to);
    const placed = multiply(m, multiply(from, own));
    const next = back ? multiply(back, placed) : placed;
    if (!user && back && same(next, own)) return `url(#${this.keep(def)})`;
    if (back) attrs.delete('gradientUnits');
    else attrs.set('gradientUnits', 'userSpaceOnUse');
    attrs.set('gradientTransform', matrixText(next));
    return `url(#${this.write(def, attrs, this.inner(def))})`;
  }

  /** A gradient in the drawing's units with every length written out: percentages (and the defaults) are of the drawing's size. */
  private pinned(def: SvgNode, attrs: Attrs): void {
    const [, , w, h] = viewBoxOf(this.doc);
    const diag = Math.sqrt((w * w + h * h) / 2);
    const fix = (name: string, whole: number, fallback: string | null) => {
      const v = attrs.get(name) ?? fallback;
      if (v !== null) attrs.set(name, v.trim().endsWith('%') ? n8((parseFloat(v) / 100) * whole) : v);
    };
    if (def.tag === 'linearGradient') {
      fix('x1', w, '0');
      fix('y1', h, '0');
      fix('x2', w, '100%');
      fix('y2', h, '0');
    } else {
      fix('cx', w, '50%');
      fix('cy', h, '50%');
      fix('r', diag, '50%');
      fix('fx', w, null);
      fix('fy', h, null);
    }
  }

  private pattern(def: SvgNode, m: Matrix, before: Box | null, after: Box | null): string {
    const attrs: Attrs = new Map(def.attrs.filter((a) => a.name !== 'id').map((a) => [a.name, a.value]));
    // One that borrows its drawing from another by `href` gets its own copy (Studio reads no links).
    const seen = new Set([def.id]);
    let from = def;
    for (let link = hrefOf(def); link; link = hrefOf(from)) {
      const next = this.byId.get(link);
      if (!next || next.tag !== 'pattern' || seen.has(next.id)) break;
      seen.add(next.id);
      from = next;
      for (const a of next.attrs) if (a.name !== 'id' && !attrs.has(a.name)) attrs.set(a.name, a.value);
      if (next.children.length) break;
    }
    const linked = from !== def;
    for (const k of ['href', 'xlink:href']) attrs.delete(k);
    let body = this.inner(from);
    if (attrs.has('fill')) body = `<g fill="${attrs.get('fill')}">${body}</g>`;
    if (attrs.get('patternUnits') === 'userSpaceOnUse' && attrs.get('patternContentUnits') !== 'objectBoundingBox') {
      if (same(m, IDENTITY) && !linked) return this.keep(def);
      attrs.set('patternTransform', matrixText(multiply(m, parseTransform(attrs.get('patternTransform')))));
      return this.write(def, attrs, body);
    }
    // In box units it follows the shape's box by itself, unless the shape is turned or its picture has its own units.
    const straight = Math.abs(m[1]) < 1e-7 && Math.abs(m[2]) < 1e-7 && m[0] > 0 && m[3] > 0;
    const boxed = attrs.get('patternContentUnits') === 'objectBoundingBox' || attrs.has('viewBox');
    if (same(m, IDENTITY) || (straight && boxed && !attrs.has('patternTransform') && before && after)) return this.write(def, attrs, body);
    throw new CantFlatten();
  }

  private filter(def: SvgNode, m: Matrix, box: Box | null): string {
    const attrs: Attrs = new Map(def.attrs.filter((a) => a.name !== 'id').map((a) => [a.name, a.value]));
    const area = attrs.get('filterUnits') === 'userSpaceOnUse';
    if (same(m, IDENTITY) && !area) return this.keep(def);
    if (attrs.get('primitiveUnits') === 'objectBoundingBox' && !area) return this.keep(def);
    if (area) {
      const v = ['x', 'y', 'width', 'height'].map((k) => attrs.get(k) ?? '');
      if (v.some((t) => !t || t.includes('%'))) throw new CantFlatten();
      const [x, y, w, h] = v.map(Number);
      const b = mapBox(m, [x, y, x + w, y + h]);
      // Beside its layer's box, so it goes along when the layer moves.
      const unit = boxMatrix(box);
      const [ox, oy, ow, oh] = unit ? [unit[4], unit[5], unit[0], unit[3]] : [0, 0, 1, 1];
      if (unit) attrs.delete('filterUnits');
      attrs.set('x', n8((b[0] - ox) / ow));
      attrs.set('y', n8((b[1] - oy) / oh));
      attrs.set('width', n8((b[2] - b[0]) / ow));
      attrs.set('height', n8((b[3] - b[1]) / oh));
    }
    const straight = Math.abs(m[1]) < 1e-7 && Math.abs(m[2]) < 1e-7;
    const [sx, sy] = straight ? [Math.abs(m[0]), Math.abs(m[3])] : [scaleOf(m), scaleOf(m)];
    const step = (n: SvgNode): string => {
      const a: Attrs = new Map(n.attrs.map((q) => [q.name, q.value]));
      if (attrs.get('primitiveUnits') !== 'objectBoundingBox') {
        for (const key of ['stdDeviation', 'radius']) {
          if (!a.has(key)) continue;
          const [p, q = p] = numbers(a.get(key));
          const [rx, ry] = [n4(p * sx), n4(q * sy)];
          a.set(key, rx === ry ? rx : `${rx} ${ry}`);
        }
        if (a.has('dx') || a.has('dy')) {
          const [dx, dy] = [parseFloat(a.get('dx') ?? '0') || 0, parseFloat(a.get('dy') ?? '0') || 0];
          a.set('dx', n4(m[0] * dx + m[2] * dy));
          a.set('dy', n4(m[1] * dx + m[3] * dy));
        }
        if (n.tag === 'feDisplacementMap' && a.has('scale')) a.set('scale', n4(parseFloat(a.get('scale')!) * scaleOf(m)));
        if (a.has('baseFrequency')) {
          const [p, q = p] = numbers(a.get('baseFrequency'));
          a.set('baseFrequency', `${n8(p / sx)} ${n8(q / sy)}`);
        }
        // A step's own area: only its place in the whole one, which already bounds it.
        for (const key of ['x', 'y', 'width', 'height']) a.delete(key);
      }
      const kids = n.children.map((id) => step(this.doc.nodes[id])).join('');
      return kids ? `${open(n.tag, a)}${kids}</${n.tag}>` : open(n.tag, a, true);
    };
    return this.write(def, attrs, def.children.map((id) => step(this.doc.nodes[id])).join(''));
  }

  /** A clip or mask with its shapes where they now show. */
  private clip(def: SvgNode, m: Matrix, box: Box | null): string | null {
    if (def.tag !== 'clipPath' && def.tag !== 'mask') return null;
    if (this.using.has(def.id)) return null;
    const attrs: Attrs = new Map(def.attrs.filter((a) => a.name !== 'id' && a.name !== 'transform').map((a) => [a.name, a.value]));
    if (attrs.get(def.tag === 'mask' ? 'maskContentUnits' : 'clipPathUnits') === 'objectBoundingBox') {
      if (Math.abs(m[1]) > 1e-7 || Math.abs(m[2]) > 1e-7 || m[0] <= 0 || m[3] <= 0) throw new CantFlatten();
      return this.keep(def);
    }
    if (def.tag === 'mask' && attrs.get('maskUnits') === 'userSpaceOnUse') {
      const v = ['x', 'y', 'width', 'height'].map((k) => attrs.get(k) ?? '');
      if (v.some((t) => !t || t.includes('%'))) throw new CantFlatten();
      const [x, y, w, h] = v.map(Number);
      const b = mapBox(m, [x, y, x + w, y + h]);
      const unit = boxMatrix(box);
      const [ox, oy, ow, oh] = unit ? [unit[4], unit[5], unit[0], unit[3]] : [0, 0, 1, 1];
      if (unit) attrs.delete('maskUnits');
      [(b[0] - ox) / ow, (b[1] - oy) / oh, (b[2] - b[0]) / ow, (b[3] - b[1]) / oh].forEach((v, i) => attrs.set(['x', 'y', 'width', 'height'][i], n8(v)));
    }
    this.using.add(def.id);
    const inner = multiply(m, def.tag === 'clipPath' ? parseTransform(attr(def, 'transform')) : IDENTITY);
    let body = def.children.map((id) => this.emit(this.doc.nodes[id], inner).text).join('');
    this.using.delete(def.id);
    // Colours set on the mask itself (`<mask fill="#fff">`) go on a group in it: Studio keeps none on the mask.
    const paints: Attrs = new Map([...attrs].filter(([k]) => /^(fill|stroke)|opacity$/.test(k)));
    if (def.tag === 'mask' && paints.size) {
      for (const k of paints.keys()) attrs.delete(k);
      body = `${open('g', paints)}${body}</g>`;
    }
    // A clip as big as the whole layer (Figma puts one round every icon) hides nothing: gone, so nothing is cut when it moves.
    if (def.tag === 'clipPath' && box && attr(def, 'clip-path') === undefined && this.coversAll(body, box)) return null;
    return this.write(def, attrs, body);
  }

  private coversAll(body: string, box: Box): boolean {
    const d = parseSvg(`<svg>${body}</svg>`);
    if (d.shapes.length !== 1) return false;
    const n = d.shapes[0];
    const square = n.tag === 'rect' ? !attr(n, 'rx') && !attr(n, 'ry') : n.tag === 'path' && isBoxPath(attr(n, 'd') ?? '');
    const b = shapeBounds(n);
    // (Room for the lines round the shapes too.)
    const room = Math.max(box[2] - box[0], box[3] - box[1]) * 0.001;
    if (!square || !b || /\bstroke="(?!none)/.test(this.doc.source)) return false;
    return b[0] <= box[0] + room && b[1] <= box[1] + room && b[2] >= box[2] - room && b[3] >= box[3] - room;
  }

  /** A definition used as it is, under its own name. */
  private keep(def: SvgNode): string {
    const id = attr(def, 'id')!;
    const key = `keep ${id}`;
    if (!this.written.has(key)) {
      this.written.set(key, id);
      const text = this.doc.source.slice(def.start, def.end);
      this.defs.push(text);
      // What it points at itself (a pattern's gradients).
      for (const r of text.matchAll(/url\(#([^)]+)\)/g)) {
        const other = this.byId.get(r[1]);
        if (other && other !== def && GRADIENT_TAGS.has(other.tag)) this.keep(other);
      }
    }
    return id;
  }

  private write(def: SvgNode, attrs: Attrs, inner: string): string {
    const key = `${def.id} ${JSON.stringify([...attrs])} ${inner}`;
    const had = this.written.get(key);
    if (had) return had;
    const base =
      (attr(def, 'id') ?? 'def')
        .replace(/[^\w-]/g, '-')
        .replace(/^[^A-Za-z]+/, '')
        .slice(0, 48) || 'def';
    let id = base;
    for (let i = 2; this.ids.has(id); i++) id = `${base}-${i}`;
    this.ids.add(id);
    this.written.set(key, id);
    this.defs.push(`${open(def.tag, new Map([['id', id], ...attrs]))}${inner}</${def.tag}>`);
    return id;
  }

  private inner(def: SvgNode): string {
    if (def.selfClosing) return '';
    const text = this.doc.source.slice(def.openEnd, def.closeStart);
    // A picture or shape shown through `<use>` (Figma's image fills) written out: Studio draws no `<use>`.
    return text.replace(/<use\b[^>]*?(?:\/>|>\s*<\/use>)/g, (tag) => {
      const use = parseSvg(`<svg>${tag}</svg>`).nodes[1];
      const target = use && this.byId.get(hrefOf(use) ?? '');
      if (!target || !SHAPE_TAGS.has(target.tag)) return '';
      const attrs: Attrs = new Map(target.attrs.filter((a) => a.name !== 'id').map((a) => [a.name === 'xlink:href' ? 'href' : a.name, a.value]));
      const [x = 0] = numbers(attr(use, 'x'));
      const [y = 0] = numbers(attr(use, 'y'));
      const m = multiply(multiply(parseTransform(attr(use, 'transform')), [1, 0, 0, 1, x, y]), parseTransform(attrs.get('transform')));
      if (!same(m, IDENTITY, EPS)) attrs.set('transform', matrixText(m));
      return open(target.tag, attrs, true);
    });
  }
}

/** How much a matrix scales lengths on average. */
const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

/** Whether a matrix only moves, turns, mirrors and scales evenly (nothing stretched or slanted). */
function isSimilar(m: Matrix, eps = 1e-5): boolean {
  const [p, q] = [Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])];
  return p > 0 && q > 0 && Math.abs(p - q) < eps * Math.max(p, q) && Math.abs(m[0] * m[2] + m[1] * m[3]) < eps * p * q;
}

/** A path that is just an upright rectangle. */
function isBoxPath(d: string): boolean {
  const xs = new Set<string>();
  const ys = new Set<string>();
  for (const s of parsePath(transformPathData(d, IDENTITY))) {
    const seg = s as { cmd: string; end?: Point };
    if (seg.cmd === 'C') return false;
    if (seg.end) {
      xs.add(seg.end[0].toFixed(3));
      ys.add(seg.end[1].toFixed(3));
    }
  }
  return xs.size === 2 && ys.size === 2;
}

const open = (tag: string, attrs: Attrs, closed = false) =>
  `<${tag}${[...attrs].map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`).join('')}${closed ? '/' : ''}>`;
