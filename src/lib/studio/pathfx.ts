import { densify, loadPaper, tidyD, type PaperLib } from './boolean';
import type { EditResult } from './edit';
import { pathMarkup } from './edit';
import type { Point } from './pathData';
import { shapeToPathData } from './shapes';
import { applyEdits, attr, parseSvg, removeNodeEdit, SHAPE_TAGS, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';

/**
 * Illustrator's path tools for logos: the Pathfinder (Divide, Trim, Merge, Crop, Minus Back), the Knife, the distort
 * effects (Pucker & Bloat, Twist, Roughen) and Make compound path. The curve maths comes from paper.js.
 */

export type Pathfinder = 'divide' | 'trim' | 'merge' | 'crop' | 'minusback';
export type Distort = 'pucker' | 'twist' | 'roughen';

type Item = InstanceType<PaperLib['CompoundPath']>;

/** Picked drawable shapes, bottom-most first. */
function chosen(doc: SvgDoc, ids: number[]): SvgNode[] {
  return [...new Set(ids)]
    .sort((a, b) => a - b)
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => Boolean(n) && SHAPE_TAGS.has(n.tag));
}

const fillOf = (n: SvgNode) => attr(n, 'fill') ?? 'currentColor';

/** A piece as a path in its shape's look; holes read right whichever way paper.js wound them. */
function pieceMarkup(node: SvgNode, d: string, noStroke = false): string {
  let markup = pathMarkup(node, d);
  if (/[Mm][^Mm]*[Mm]/.test(d) && attr(node, 'fill-rule') === undefined) markup = markup.replace('<path ', '<path fill-rule="evenodd" ');
  if (noStroke) markup = markup.replace(/ stroke(-[a-z]+)?="[^"]*"/g, '').replace('<path ', '<path stroke="none" ');
  return markup;
}

const isEmpty = (p: Item | null | undefined) => !p || Math.abs((p as unknown as { area: number }).area) < 1e-6 || !p.pathData;

/** Replaces the shapes with new markup where the bottom one was; the new shapes come back picked. */
function replaceShapes(source: string, nodes: SvgNode[], markups: string[]): EditResult {
  if (!markups.length) return { source };
  const bottom = nodes[0];
  const indent = '\n' + (source.slice(source.lastIndexOf('\n', bottom.start - 1) + 1, bottom.start).match(/^\s*/)?.[0] ?? '  ');
  const edits: TextEdit[] = [{ start: bottom.start, end: bottom.end, text: markups.join(indent) }, ...nodes.slice(1).map((n) => removeNodeEdit(source, n))];
  const next = applyEdits(source, edits);
  const after = parseSvg(next);
  const select = after.shapes.filter((s) => s.start >= bottom.start && s.start < bottom.start + markups.join(indent).length).map((s) => s.id);
  return { source: next, select };
}

/**
 * The Pathfinder, like Illustrator's:
 * - Divide: every overlap becomes its own piece, coloured like the shape on top there.
 * - Trim: hidden parts are cut away; each shape keeps what shows.
 * - Merge: Trim, then touching pieces of the same colour join.
 * - Crop: the top shape cuts out what's below it, and goes.
 * - Minus Back: the shapes below are taken away from the top one.
 */
export async function pathfinder(source: string, ids: number[], op: Pathfinder): Promise<EditResult> {
  const doc = parseSvg(source);
  const nodes = chosen(doc, ids);
  if (nodes.length < 2) return { source };
  const paper = await loadPaper();
  const items: Item[] = nodes.map((n) => new paper.CompoundPath({ pathData: shapeToPathData(n) ?? '', insert: false }));
  const out: { node: SvgNode; item: Item }[] = [];
  const unite = (list: Item[]) => list.reduce((a, b) => a.unite(b, { insert: false }) as Item);
  if (op === 'divide') {
    let pieces: { node: SvgNode; item: Item }[] = [];
    items.forEach((item, k) => {
      const next: typeof pieces = [];
      for (const p of pieces) {
        next.push({ node: p.node, item: p.item.subtract(item, { insert: false }) as Item });
        next.push({ node: nodes[k], item: p.item.intersect(item, { insert: false }) as Item });
      }
      next.push({ node: nodes[k], item: k ? (item.subtract(unite(items.slice(0, k)), { insert: false }) as Item) : item });
      pieces = next.filter((p) => !isEmpty(p.item));
    });
    // Each piece made of separate parts becomes separate pieces, like Illustrator.
    for (const p of pieces) {
      const kids = (p.item.children ?? []) as Item[];
      const wind = (c: Item) => (c as unknown as { clockwise: boolean }).clockwise;
      // Only when every part winds the same way (no holes) is each part a piece of its own.
      if (kids.length > 1 && kids.every((c) => wind(c) === wind(kids[0]))) kids.forEach((c) => out.push({ node: p.node, item: c }));
      else out.push(p);
    }
  } else if (op === 'trim' || op === 'merge') {
    items.forEach((item, k) => {
      const above = items.slice(k + 1);
      const kept = above.length ? (item.subtract(unite(above), { insert: false }) as Item) : item;
      if (!isEmpty(kept)) out.push({ node: nodes[k], item: kept });
    });
    if (op === 'merge') {
      for (let i = 0; i < out.length; i++)
        for (let j = out.length - 1; j > i; j--)
          if (fillOf(out[i].node) === fillOf(out[j].node)) {
            const joined = out[i].item.unite(out[j].item, { insert: false }) as Item;
            // Only pieces that touch join.
            if (touching(out[i].item, out[j].item)) {
              out[i] = { node: out[i].node, item: joined };
              out.splice(j, 1);
            }
          }
    }
  } else if (op === 'crop') {
    const cutter = items[items.length - 1];
    items.slice(0, -1).forEach((item, k) => {
      const kept = item.intersect(cutter, { insert: false }) as Item;
      if (!isEmpty(kept)) out.push({ node: nodes[k], item: kept });
    });
  } else {
    const top = items[items.length - 1];
    const kept = top.subtract(unite(items.slice(0, -1)), { insert: false }) as Item;
    if (!isEmpty(kept)) out.push({ node: nodes[nodes.length - 1], item: kept });
  }
  const markups = out.map((p) => pieceMarkup(p.node, tidyD(p.item.pathData), op !== 'minusback')).filter((m) => !/ d=""/.test(m));
  return replaceShapes(source, nodes, markups);
}

/** Two shapes meet (overlap or share an edge). */
function touching(a: Item, b: Item): boolean {
  return a.intersects(b) || a.bounds.intersects(b.bounds, 0.01);
}

/**
 * The Knife: a cut along the line from `a` to `b` (and on past both ends), splitting every shape it crosses into
 * two. With shapes picked, only those are cut.
 */
export async function knifeCut(source: string, ids: number[], a: Point, b: Point): Promise<EditResult> {
  const doc = parseSvg(source);
  const pool = ids.length ? chosen(doc, ids) : doc.shapes.filter((n) => SHAPE_TAGS.has(n.tag));
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6 || !pool.length) return { source };
  const paper = await loadPaper();
  // Two huge half-planes, one each side of the cut.
  const big = 1e5;
  const [ux, uy] = [dx / len, dy / len];
  const [nx, ny] = [-uy, ux];
  const side = (s: number) =>
    new paper.Path({
      segments: [
        [a[0] - ux * big, a[1] - uy * big],
        [a[0] + ux * big, a[1] + uy * big],
        [a[0] + ux * big + nx * big * s, a[1] + uy * big + ny * big * s],
        [a[0] - ux * big + nx * big * s, a[1] - uy * big + ny * big * s],
      ],
      closed: true,
      insert: false,
    });
  const [left, right] = [side(1), side(-1)];
  const line = new paper.Path({ segments: [a, b], insert: false });
  const edits: TextEdit[] = [];
  const cut: { start: number; count: number }[] = [];
  for (const n of pool) {
    const shape = new paper.CompoundPath({ pathData: shapeToPathData(n) ?? '', insert: false });
    if (!shape.intersects(line)) continue;
    const halves = [shape.intersect(left, { insert: false }), shape.intersect(right, { insert: false })] as Item[];
    if (halves.some(isEmpty)) continue;
    const indent = '\n' + (source.slice(source.lastIndexOf('\n', n.start - 1) + 1, n.start).match(/^\s*/)?.[0] ?? '  ');
    edits.push({ start: n.start, end: n.end, text: halves.map((h) => pieceMarkup(n, tidyD(h.pathData))).join(indent) });
    cut.push({ start: n.start, count: 2 });
  }
  if (!edits.length) return { source, select: ids };
  const next = applyEdits(source, edits);
  // New ids: the two halves of each cut shape.
  const after = parseSvg(next);
  let shift = 0;
  const select: number[] = [];
  edits.forEach((e, k) => {
    const at = cut[k].start + shift;
    const hits = after.shapes.filter((s) => s.start >= at && s.start < at + e.text.length).map((s) => s.id);
    select.push(...hits);
    shift += e.text.length - (e.end - e.start);
  });
  return { source: next, select };
}

/** A small seeded random (the same picture every time for the same amount). */
function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * Distort effects, like Illustrator's:
 * - Pucker & Bloat (`amount` −100…100): negative pushes the points out and the curves in (a spiky star), positive
 *   pulls the points in and the curves out (round petals).
 * - Twist (`amount` in degrees): turns the shape more the nearer the middle, like a whirl.
 * - Roughen (`amount` 0…100, % of the size): jagged, hand-cut edges.
 */
export async function distortShapes(source: string, ids: number[], kind: Distort, amount: number): Promise<EditResult> {
  const doc = parseSvg(source);
  const nodes = chosen(doc, ids);
  if (!nodes.length || !amount) return { source, select: ids };
  const paper = await loadPaper();
  const items = nodes.map((n) => new paper.CompoundPath({ pathData: shapeToPathData(n) ?? '', insert: false }));
  const bounds = items.reduce((acc, it) => acc.unite(it.bounds), items[0].bounds);
  const c = bounds.center;
  const size = Math.max(bounds.width, bounds.height);
  const rnd = seeded(Math.round(amount * 1000) + nodes.length);
  const edits: TextEdit[] = [];
  items.forEach((item, k) => {
    for (const path of item.children as InstanceType<PaperLib['Path']>[]) {
      if (kind === 'pucker') {
        // Pucker (minus) pushes the points out and pulls the curves in; Bloat (plus) the other way.
        const a = -amount / 100;
        const segs = path.segments;
        // Straight sides get handles first, so they can bend.
        segs.forEach((seg, i) => {
          const next = segs[(i + 1) % segs.length];
          if (!path.closed && i === segs.length - 1) return;
          if (seg.handleOut.isZero() && next.handleIn.isZero()) {
            const v = next.point.subtract(seg.point).divide(3);
            seg.handleOut = v;
            next.handleIn = v.multiply(-1);
          }
        });
        for (const seg of segs) {
          const p = seg.point;
          const hIn = p.add(seg.handleIn);
          const hOut = p.add(seg.handleOut);
          const np = p.add(p.subtract(c).multiply(a));
          const nIn = hIn.add(c.subtract(hIn).multiply(a));
          const nOut = hOut.add(c.subtract(hOut).multiply(a));
          seg.point = np;
          seg.handleIn = nIn.subtract(np);
          seg.handleOut = nOut.subtract(np);
        }
      } else {
        densify(path, size / (kind === 'twist' ? 150 : 60));
        const r = size / 2;
        const pts = path.segments.map((s) => s.point);
        const moved = pts.map((p, i) => {
          if (kind === 'twist') {
            const d = p.getDistance(c);
            const ang = amount * Math.max(0, 1 - d / r);
            return p.rotate(ang, c);
          }
          const prev = pts[(i - 1 + pts.length) % pts.length];
          const next = pts[(i + 1) % pts.length];
          const normal = next.subtract(prev).normalize().rotate(90, new paper.Point(0, 0));
          return p.add(normal.multiply((rnd() * 2 - 1) * (amount / 100) * size * 0.08));
        });
        path.segments = moved.map((p) => new paper.Segment(p));
        if (kind === 'twist') path.simplify(size / 400);
      }
    }
    edits.push({ start: nodes[k].start, end: nodes[k].end, text: pieceMarkup(nodes[k], tidyD(item.pathData)) });
  });
  const next = applyEdits(source, edits);
  const after = parseSvg(next);
  const starts = new Set<number>();
  let shift = 0;
  edits.forEach((e) => {
    starts.add(e.start + shift);
    shift += e.text.length - (e.end - e.start);
  });
  return { source: next, select: after.shapes.filter((s) => starts.has(s.start)).map((s) => s.id) };
}

/** Make compound path (⌘8): the picked shapes become one path, overlaps cut out as holes, in the bottom one's look. */
export function makeCompound(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  const nodes = chosen(doc, ids);
  if (nodes.length < 2) return { source, select: ids };
  const d = nodes.map((n) => shapeToPathData(n) ?? '').join(' ');
  let markup = pathMarkup(nodes[0], d);
  if (!/fill-rule=/.test(markup)) markup = markup.replace('<path ', '<path fill-rule="evenodd" ');
  return replaceShapes(source, nodes, [markup]);
}
