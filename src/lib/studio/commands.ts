import { deleteNodes, deletePoint, outermostItems, rotateNodes, selectionBounds, translateNodes, type EditResult, type PointRef } from './edit';
import { addImageRect } from './imageFill';
import { parsePath, serializePath, type Point, type Segment } from './pathData';
import { joinEnds, type EndRef } from './points';
import { applyEdits, attr, LOCK_ATTR, nameOf, parseSvg, removeAttrEdit, setAttrEdit, type SvgNode } from './svgDoc';
import { makeSymbol } from './symbols';
import type { StudioFile, StudioFrame, StudioPage } from './files';
import { normalizePath } from './vector';

/** Figma's smaller menu commands: rotate by a quarter, pack, unlock all, delete a point leaving a gap, smooth join… */

/** Rotate 180°, 90° left and 90° right (degrees are clockwise): the whole pick turns about its own middle. */
export function rotateBy(source: string, ids: number[], degrees: number): string {
  const box = selectionBounds(parseSvg(source), ids);
  if (!box) return source;
  return rotateNodes(source, ids, degrees, [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]);
}

/** Figma's Pack horizontal / vertical: the picked layers sit side by side with no gap, the first one staying put. */
export function packNodes(source: string, ids: number[], axis: 'h' | 'v'): string {
  const items = outermostItems(parseSvg(source), ids);
  if (items.length < 2) return source;
  const [lo, hi] = axis === 'h' ? [0, 2] : [1, 3];
  items.sort((a, b) => a.box[lo] - b.box[lo]);
  let out = source;
  let at = items[0].box[lo];
  for (const it of items) {
    const d = +(at - it.box[lo]).toFixed(4);
    // (Only attributes change, so every id stays put for the next one.)
    if (d) out = translateNodes(out, it.all, axis === 'h' ? d : 0, axis === 'h' ? 0 : d);
    at += it.box[hi] - it.box[lo];
  }
  return out;
}

/** Figma's Unlock all objects. */
export function unlockAll(source: string): string {
  const doc = parseSvg(source);
  const edits = doc.nodes
    .filter((n) => attr(n, LOCK_ATTR) !== undefined)
    .map((n) => removeAttrEdit(source, n, LOCK_ATTR))
    .filter((e): e is NonNullable<typeof e> => !!e);
  return edits.length ? applyEdits(source, edits) : source;
}

/** Figma's Create multiple components: each picked layer becomes a component of its own. */
export function makeSymbols(source: string, ids: number[], taken: string[] = []): EditResult {
  const doc = parseSvg(source);
  const items = outermostItems(doc, ids);
  let out = source;
  let shift = 0;
  const select: number[] = [];
  // In document order, so a layer's id moves only by what the ones before it added.
  for (const it of items.sort((a, b) => a.all[0] - b.all[0])) {
    const before = parseSvg(out).nodes.length;
    const made = makeSymbol(
      out,
      it.all.map((id) => id + shift),
      taken,
    );
    if (made.source === out) continue;
    out = made.source;
    shift += parseSvg(out).nodes.length - before;
    select.push(...(made.select ?? []));
  }
  return out === source ? { source, select: ids } : { source: out, select };
}

const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

/**
 * Figma's Delete in vector edit: the points go with the lines on both sides, leaving a gap (Delete and heal keeps
 * the path joined). A handle's dot, or a point of a shape that isn't a path, is removed as before.
 */
export function cutPoints(source: string, refs: PointRef[]): string {
  const doc = parseSvg(source);
  const byNode = new Map<number, PointRef[]>();
  for (const r of refs) byNode.set(r.id, [...(byNode.get(r.id) ?? []), r]);
  let out = source;
  for (const [id, list] of [...byNode].sort((a, b) => b[0] - a[0])) {
    const node = doc.nodes[id];
    if (!node) continue;
    const ends = list.filter((r) => r.key.endsWith(':end'));
    if (node.tag !== 'path' || ends.length !== list.length) {
      for (const p of [...list].sort((a, b) => parseFloat(b.key) - parseFloat(a.key))) out = deletePoint(out, p.id, p.key);
      continue;
    }
    const d = cutPath(attr(node, 'd') ?? '', new Set(ends.map((r) => Number(r.key.split(':')[0]))));
    out = d ? applyEdits(out, [setAttrEdit(parseSvg(out).nodes[id], 'd', d)]) : deleteNodes(out, [id]);
  }
  return out;
}

/** Path data without the points at these segments, nor the lines that touched them. Empty when nothing is left. */
export function cutPath(d: string, gone: Set<number>): string {
  let segs = parsePath(d);
  // Shorthand curves lean on the one before them, which may go: written out in full first (one piece each, so the
  // points keep their numbers).
  if (segs.some((s) => s.cmd === 'S' || s.cmd === 'T' || s.cmd === 'Q')) {
    const full = normalizePath(d);
    if (full.length === segs.length) segs = full.map((s) => ({ ...s, rel: false }) as Segment);
  }
  const out: Segment[] = [];
  let k = 0;
  while (k < segs.length) {
    let e = k + 1;
    while (e < segs.length && segs[e].cmd !== 'M') e++;
    const sub = segs.slice(k, e);
    const cut = [...gone].filter((i) => i >= k && i < e).map((i) => i - k);
    k = e;
    if (!cut.length || !sub[0].end) {
      out.push(...sub);
      continue;
    }
    const closed = sub[sub.length - 1].cmd === 'Z';
    const draws = sub.filter((s) => s.cmd !== 'Z');
    // Each line with where it starts and which points it runs between.
    const last = draws.length - 1;
    const meets = closed && last > 0 && same(draws[last].end!, draws[0].end!);
    const nodeOf = (i: number) => (meets && i === last ? 0 : i);
    const lines = draws.slice(1).map((s, i) => ({ seg: s, from: draws[i].end!, a: nodeOf(i), b: nodeOf(i + 1) }));
    if (closed && !meets) lines.push({ seg: { cmd: 'L', rel: false, end: [...draws[0].end!] as Point }, from: draws[last].end!, a: last, b: 0 });
    const dead = new Set(cut.map(nodeOf));
    const alive = lines.map((l) => !dead.has(l.a) && !dead.has(l.b));
    // A closed path is read on from its gap, so what is left stays in one piece.
    const first = closed ? alive.indexOf(false) : 0;
    let open = false;
    for (let i = 0; i < lines.length; i++) {
      const j = (first + i) % lines.length;
      if (!alive[j]) {
        open = false;
        continue;
      }
      if (!open) out.push({ cmd: 'M', rel: false, end: [...lines[j].from] as Point });
      out.push(lines[j].seg);
      open = true;
    }
  }
  return out.some((s) => s.cmd !== 'M' && s.cmd !== 'Z') ? serializePath(out) : '';
}

/** The way a line runs out of its end point: a unit vector pointing away from the line. */
function wayOut(node: SvgNode, key: string): { at: Point; way: Point } | null {
  const i = Number(key.split(':')[0]);
  const raw = parsePath(attr(node, 'd') ?? '');
  const at = raw[i]?.end;
  if (!at) return null;
  const segs = normalizePath(attr(node, 'd') ?? '');
  const away = (from: Point): { at: Point; way: Point } | null => {
    const [x, y] = [at[0] - from[0], at[1] - from[1]];
    const n = Math.hypot(x, y);
    return n > 1e-9 ? { at, way: [x / n, y / n] } : null;
  };
  for (let s = 0; s < segs.length; s++) {
    const [seg, next] = [segs[s], segs[s + 1]];
    if (!seg.end || !same(seg.end, at)) continue;
    if (seg.cmd === 'M' && next?.end) return away(next.c1 && !same(next.c1, at) ? next.c1 : next.end);
    const isLast = !next || next.cmd === 'M';
    if (isLast) return away(seg.c2 && !same(seg.c2, at) ? seg.c2 : segs[s - 1].end!);
  }
  return null;
}

/** Figma's Smooth join: two end points joined by a curve that carries on the way both lines were going. */
export function smoothJoin(source: string, a: EndRef, b: EndRef): EditResult | null {
  const doc = parseSvg(source);
  const [na, nb] = [doc.nodes[a.id], doc.nodes[b.id]];
  if (!na || !nb) return null;
  const [wa, wb] = [wayOut(na, a.key), wayOut(nb, b.key)];
  const res = joinEnds(source, a, b);
  const id = res?.select?.[0];
  if (!res || id === undefined || !wa || !wb || same(wa.at, wb.at)) return res;
  const node = parseSvg(res.source).nodes[id];
  const segs = parsePath(attr(node, 'd') ?? '');
  const reach = Math.hypot(wa.at[0] - wb.at[0], wa.at[1] - wb.at[1]) / 3;
  const pull = (w: { at: Point; way: Point }): Point => [w.at[0] + w.way[0] * reach, w.at[1] + w.way[1] * reach];
  let start: Point = [0, 0];
  let cur: Point = [0, 0];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const to = s.cmd === 'Z' ? start : s.end!;
    const [from, onto] = same(cur, wa.at) && same(to, wb.at) ? [wa, wb] : same(cur, wb.at) && same(to, wa.at) ? [wb, wa] : [null, null];
    if (from && onto && (s.cmd === 'L' || s.cmd === 'Z')) {
      const curve: Segment = { cmd: 'C', rel: false, c1: pull(from), c2: pull(onto), end: [...onto.at] as Point };
      const next = [...segs.slice(0, i), curve, ...(s.cmd === 'Z' ? [s] : []), ...segs.slice(i + 1)];
      return { ...res, source: applyEdits(res.source, [setAttrEdit(node, 'd', serializePath(next))]) };
    }
    if (s.cmd === 'M') start = s.end!;
    cur = to;
  }
  return res;
}

/** Figma's Rasterize selection: the picked layers become one picture, in the same place and at the same depth. */
export function swapForPicture(
  source: string,
  ids: number[],
  href: string,
  natural: { w: number; h: number },
  box: [number, number, number, number],
): EditResult {
  const doc = parseSvg(source);
  const tops = outermostItems(doc, ids).map((it) => doc.nodes[it.all[0]]);
  if (!tops.length) return { source };
  const name = nameOf(tops[tops.length - 1]);
  const added = addImageRect(source, href, natural, box, name);
  const after = parseSvg(added.source);
  const pic = added.select?.[0] === undefined ? null : after.nodes[added.select[0]];
  if (!pic) return { source };
  const fill = attr(pic, 'fill');
  // Up from the front of everything to just above what it stands for. (That comes first in the file, so its places hold.)
  const at = Math.max(...tops.map((n) => n.end));
  const moved = applyEdits(added.source, [
    { start: at, end: at, text: added.source.slice(pic.start, pic.end) },
    { start: pic.start, end: pic.end, text: '' },
  ]);
  const out = deleteNodes(moved, ids);
  const made = parseSvg(out).shapes.find((n) => attr(n, 'fill') === fill);
  return { source: out, select: made ? [made.id] : [] };
}

/** Figma's Next / Previous frame (N, ⇧N): artboards in reading order (rows down, then across), going round at the ends. */
export function stepFrame(frames: { id: string; x: number; y: number; w: number; h: number; free?: boolean }[], from: string, back: boolean): string | null {
  const boards = frames.filter((f) => !f.free).sort((a, b) => a.y - b.y);
  if (!boards.length) return null;
  const rows: (typeof boards)[] = [];
  for (const f of boards) {
    const row = rows[rows.length - 1];
    // In the same row while its middle is still beside the row's first artboard.
    if (row && f.y + f.h / 2 < row[0].y + row[0].h) row.push(f);
    else rows.push([f]);
  }
  const order = rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
  const i = order.findIndex((f) => f.id === from);
  if (i < 0) return order[back ? order.length - 1 : 0].id;
  return order[(i + (back ? -1 : 1) + order.length) % order.length].id;
}

/** Figma's page divider: a page named with dashes only and nothing on it is drawn as a line between pages. */
export const DIVIDER_NAME = '---';
export const isDivider = (p: Pick<StudioPage, 'name' | 'frames'>) => p.frames.length === 0 && /^[-–—]{2,}$/.test(p.name.trim());

/** The page above or below the open one (PageUp / PageDown), dividers left out. */
export function stepPage(pages: StudioPage[], open: string, back: boolean): string | null {
  const real = pages.filter((p) => p.id === open || !isDivider(p));
  return real[real.findIndex((p) => p.id === open) + (back ? -1 : 1)]?.id ?? null;
}

/** The artboard a file shows in My files: the one set as its thumbnail (Figma's Set as thumbnail), else its first. */
export function thumbSource(f: Pick<StudioFile, 'source' | 'frames' | 'pages' | 'thumbId'>): string {
  if (!f.thumbId) return f.source;
  const all: StudioFrame[] = [...(f.frames ?? []), ...(f.pages ?? []).flatMap((p) => p.frames)];
  return all.find((x) => x.id === f.thumbId)?.source ?? f.source;
}

/** A colour and nothing else (a file from elsewhere could say anything here). */
const plainColour = (c: string | undefined) => (c && /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d.,%\s/]+\))$/i.test(c) ? c : null);

/** The background of a file's page: the one its thumbnail is on, else the one it was left on. Null: the theme's. */
export function thumbBg(f: Pick<StudioFile, 'frames' | 'pages' | 'pageId' | 'thumbId'>): string | null {
  const open = f.pages?.find((p) => p.id === f.pageId) ?? f.pages?.[0];
  // (The page it was left on keeps its artboards in the file's own `frames`.)
  const on = f.thumbId && !f.frames?.some((x) => x.id === f.thumbId) ? f.pages?.find((p) => p.frames.some((x) => x.id === f.thumbId)) : open;
  return plainColour((on ?? open)?.bg);
}

/**
 * Figma's Smart quotes: a straight quote just typed turns into the curly one that fits where it is. Only the letter
 * before the caret changes, so pasted words and words already there are left alone.
 */
export function smartQuote(before: string, after: string, caret: number): string {
  if (after.length !== before.length + 1 || caret < 1) return after;
  const c = after[caret - 1];
  if (c !== '"' && c !== "'") return after;
  if (after.slice(0, caret - 1) + after.slice(caret) !== before) return after;
  const prev = after[caret - 2];
  const opens = prev === undefined || /[\s([{<“‘—–-]/.test(prev);
  const q = c === '"' ? (opens ? '“' : '”') : opens ? '‘' : '’';
  return after.slice(0, caret - 1) + q + after.slice(caret);
}
