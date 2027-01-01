import { tidyFrames } from './frames';
import { SIDE_ATTR, strokeReach } from './strokeSide';
import { BRUSH_ATTR } from './strokeStyle';
import { TINTS_ATTR, tintColours } from './letterColours';
import { isFillLayers } from './fills';
import { vectorLineWidth } from './files';
import { textBox } from './text';
import { instanceOf, moveInstances, rotateInstances, scaleInstances } from './symbols';
import { multiply, parseTransform, type Matrix } from './transform';
import { arcD, gridD, polarD, roundRadius, spiralD } from './draw';
import { POLYGON_DEFAULT, spikyMarkup, STAR_DEFAULT } from './logo';
import { fmt, parsePath, serializePath, splitPathAt, splitSubpaths, type Point } from './pathData';
import { normalizePath, pieceLength, piecesOf, writePath, type Piece } from './vector';
import {
  GEOMETRY_ATTRS,
  deleteHandle,
  mapShape,
  moveHandle,
  rotateShape,
  scaleShape,
  shapeBounds,
  shapeHandles,
  shapeToPathData,
  turnsAsBox,
  smoothingOf,
  SMOOTH_ATTR,
  cornersOf,
  CORNERS_ATTR,
  imageAngle,
  ARC_ATTR,
  arcOf,
  arcPath,
} from './shapes';
import {
  appendToRootEdit,
  applyEdits,
  attr,
  cleanAttrs,
  escapeAttr,
  indentOf,
  insertAfterEdit,
  isLocked,
  LOCK_ATTR,
  NAME_ATTR,
  inherited,
  parseSvg,
  pruneDefs,
  removeAttrEdit,
  removeNodeEdit,
  setAttrEdit,
  SHAPE_TAGS,
  viewBoxOf,
  type SvgDoc,
  type SvgNode,
  type TextEdit,
} from './svgDoc';

/**
 * Studio actions. Each takes the current source and returns the new source
 * (plus what to select next), so undo is just a list of sources.
 */

export type EditResult = { source: string; select?: number[] };

const shapesById = (doc: SvgDoc, ids: number[]) => ids.map((id) => doc.nodes[id]).filter((n): n is SvgNode => Boolean(n && SHAPE_TAGS.has(n.tag)));

/**
 * The shapes of the clips and masks on layers picked whole: they move, turn and size with their layer, or it would
 * slide out from under its own clip. (Masks Studio makes itself are redrawn with their layer.)
 */
function clipShapes(doc: SvgDoc, ids: number[]): SvgNode[] {
  if (!/\s(clip-path|mask)="url\(/.test(doc.source)) return [];
  const picked = new Set(ids);
  const whole = (n: SvgNode): boolean => picked.has(n.id) || (n.tag === 'g' && n.children.length > 0 && n.children.every((c) => whole(doc.nodes[c])));
  const follows = new Map<string, boolean>();
  for (const n of doc.nodes) {
    for (const name of ['clip-path', 'mask']) {
      const id = /^\s*url\(#([^)]+)\)/.exec(attr(n, name) ?? '')?.[1];
      // (One shared with a layer that stays put stays too.)
      if (id) follows.set(id, whole(n) && follows.get(id) !== false);
    }
  }
  const out: SvgNode[] = [];
  const walk = (n: SvgNode) => {
    if (SHAPE_TAGS.has(n.tag)) out.push(n);
    for (const c of n.children) walk(doc.nodes[c]);
  };
  for (const n of doc.nodes)
    if ((n.tag === 'clipPath' || n.tag === 'mask') && follows.get(attr(n, 'id') ?? '') && attr(n, 'data-mvs-made') === undefined)
      if (attr(n, n.tag === 'mask' ? 'maskContentUnits' : 'clipPathUnits') !== 'objectBoundingBox') walk(n);
  return out;
}

function attrEdits(node: SvgNode, updates: Record<string, string>): TextEdit[] {
  return Object.entries(updates).map(([name, value]) => setAttrEdit(node, name, value));
}

export function moveHandleIn(source: string, nodeId: number, key: string, at: Point): string {
  const doc = parseSvg(source);
  const node = doc.nodes[nodeId];
  if (!node) return source;
  return applyEdits(source, attrEdits(node, moveHandle(node, key, at)));
}

export function translateNodes(source: string, ids: number[], dx: number, dy: number): string {
  if (!dx && !dy) return source;
  const doc = parseSvg(source);
  // Symbol copies move as wholes (their shapes are redrawn from the master).
  const { rest, edits } = moveInstances(doc, ids, dx, dy);
  for (const n of [...shapesById(doc, rest), ...clipShapes(doc, ids)])
    edits.push(
      ...attrEdits(
        n,
        mapShape(n, (p) => [p[0] + dx, p[1] + dy]),
      ),
    );
  return applyEdits(source, edits);
}

export function flipNodes(source: string, ids: number[], axis: 'h' | 'v'): string {
  const doc = parseSvg(source);
  const nodes = shapesById(doc, ids);
  const boxes = nodes.map(shapeBounds).filter((b): b is [number, number, number, number] => Boolean(b));
  if (!boxes.length) return source;
  const cx = (Math.min(...boxes.map((b) => b[0])) + Math.max(...boxes.map((b) => b[2]))) / 2;
  const cy = (Math.min(...boxes.map((b) => b[1])) + Math.max(...boxes.map((b) => b[3]))) / 2;
  const map = (p: Point): Point => (axis === 'h' ? [2 * cx - p[0], p[1]] : [p[0], 2 * cy - p[1]]);
  // A turned shape's own angle mirrors with it (30° reads -30° after a horizontal flip), like Figma's, so its W and H
  // stay its own.
  const turn = (n: SvgNode): TextEdit[] => {
    const deg = rotOf(n);
    if (!deg) return [];
    return [setAttrEdit(n, ROT_ATTR, fmt(normDeg(axis === 'h' ? -deg : 180 - deg), 2))];
  };
  return applyEdits(
    source,
    [...nodes, ...clipShapes(doc, ids)].flatMap((n) => [...attrEdits(n, mapShape(n, map, true)), ...turn(n)]),
  );
}

/** Removes elements. A group left with nothing in it goes too (and so on up), like Figma, and so do defs left unused. */
export function deleteNodes(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const gone = new Set(ids.filter((id) => doc.nodes[id] && doc.nodes[id] !== doc.root));
  for (let grew = true; grew;) {
    grew = false;
    for (const id of [...gone]) {
      const parent = doc.nodes[id].parent === null ? null : doc.nodes[doc.nodes[id].parent!];
      if (!parent || parent === doc.root || parent.tag !== 'g' || gone.has(parent.id)) continue;
      // Made copies (live effects, symbol copies) go with the last real shape of their group.
      if (parent.children.every((c) => gone.has(c) || attr(doc.nodes[c], 'data-mvs-made') !== undefined)) {
        gone.add(parent.id);
        grew = true;
      }
    }
  }
  const inGone = (n: SvgNode) => {
    for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (gone.has(p)) return true;
    return false;
  };
  const nodes = [...gone].map((id) => doc.nodes[id]).filter((n) => !inGone(n));
  // Neighbours on one line can each claim the newline between them: join ranges that touch, so none cuts twice.
  const ranges = nodes.map((n) => removeNodeEdit(source, n)).sort((a, b) => a.start - b.start);
  const merged: TextEdit[] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start < last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  // Gradients and patterns only the deleted shapes used go too (a deleted mesh leaves nothing behind).
  return pruneDefs(applyEdits(source, merged));
}

/** Removes one point; an element left with too few points goes too. */
export function deletePoint(source: string, nodeId: number, key: string): string {
  const doc = parseSvg(source);
  const node = doc.nodes[nodeId];
  if (!node) return source;
  const updates = deleteHandle(node, key);
  if (!updates) return deleteNodes(source, [nodeId]);
  if ('d' in updates && parsePath(updates.d).filter((s) => s.cmd !== 'M' && s.cmd !== 'Z').length === 0) {
    return deleteNodes(source, [nodeId]);
  }
  if ('points' in updates && updates.points.split(' ').length < 4) return deleteNodes(source, [nodeId]);
  return applyEdits(source, attrEdits(node, updates));
}

export type PointRef = { id: number; key: string };

/**
 * Points stacked on the same spot act as one joint, like a Figma vector network: a line's end sitting on a
 * ring's top point stays on it when either is dragged. Gives `refs` plus every point (of any unlocked shape)
 * that sits exactly where one of them is.
 */
export function gluedPoints(doc: SvgDoc, refs: PointRef[]): PointRef[] {
  const out = [...refs];
  const seen = new Set(refs.map((r) => `${r.id}:${r.key}`));
  for (const r of refs) {
    const node = doc.nodes[r.id];
    if (!node || node.tag !== 'path' || isLocked(doc, node)) continue;
    const at = shapeHandles(node).find((h) => h.key === r.key && h.kind === 'point')?.at;
    // A spot you cut (Cut or Split) is meant to come apart, so its two ends don't glue.
    if (!at || cutSpots.has(spotKey(at))) continue;
    // Like Figma, only within one layer (a line on its ring, a ring's start on its end): separate layers never
    // weld, so pieces you cut apart into their own layers stay apart, even after a reload.
    for (const h of shapeHandles(node)) {
      if (h.kind !== 'point' || seen.has(`${node.id}:${h.key}`)) continue;
      if (Math.abs(at[0] - h.at[0]) < 1e-3 && Math.abs(at[1] - h.at[1]) < 1e-3) {
        seen.add(`${node.id}:${h.key}`);
        out.push({ id: node.id, key: h.key });
      }
    }
  }
  return out;
}

/** The outermost group a shape sits in (inside the icon), or null when it isn't in one. */
export function outerGroup(doc: SvgDoc, id: number): SvgNode | null {
  let found: SvgNode | null = null;
  for (let p = doc.nodes[id]?.parent; p !== null && p !== undefined; p = doc.nodes[p].parent) {
    if (doc.nodes[p].tag === 'g') found = doc.nodes[p];
  }
  return found;
}

/** Parts that are used, not drawn: the shapes in them are no layers. */
export const USED_TAGS = new Set(['defs', 'clipPath', 'mask', 'pattern', 'filter']);

/** Every shape inside a node (the node itself when it's a shape). */
export function shapesWithin(doc: SvgDoc, node: SvgNode): number[] {
  if (SHAPE_TAGS.has(node.tag)) return [node.id];
  return node.children.flatMap((c) => (USED_TAGS.has(doc.nodes[c].tag) ? [] : shapesWithin(doc, doc.nodes[c])));
}

/** The groups a shape sits in, outermost first (the icon itself not counted). */
function groupsAbove(doc: SvgDoc, id: number): SvgNode[] {
  const out: SvgNode[] = [];
  for (let p = doc.nodes[id]?.parent; p !== null && p !== undefined; p = doc.nodes[p].parent) {
    // An instance's drawing wrapper isn't a layer (Layers skips it too): a double-click goes straight to the layer in it.
    if (doc.nodes[p].tag === 'g' && attr(doc.nodes[p], 'data-mvs-made') !== 'symbol') out.unshift(doc.nodes[p]);
  }
  return out;
}

const sameSet = (a: number[], b: Set<number>) => a.length === b.size && a.every((x) => b.has(x));

/**
 * The layer the selection stands for: a shape, or a group whose shapes are exactly the ones picked (the outermost
 * such group). Null for a loose mix. `layer`: the one that was really picked, where a group holds just one layer (both
 * have the same shapes).
 */
export function selectedLayer(doc: SvgDoc, ids: number[], layer?: number): SvgNode | null {
  if (!ids.length || !doc.nodes[ids[0]]) return null;
  const set = new Set(ids);
  const own = layer === undefined ? undefined : doc.nodes[layer];
  if (own && sameSet(shapesWithin(doc, own), set)) return own;
  for (const n of [...groupsAbove(doc, ids[0]), doc.nodes[ids[0]]]) if (sameSet(shapesWithin(doc, n), set)) return n;
  return null;
}

/**
 * What a click on a shape picks, like Figma: its outermost group, or, when you're already inside a group (something
 * in it is picked), the layer at that level: the shape itself or the subgroup holding it.
 */
export function clickLayer(doc: SvgDoc, selectionIds: number[], id: number, layer?: number): SvgNode {
  const levels = [...groupsAbove(doc, id), doc.nodes[id]];
  const cur = selectedLayer(doc, selectionIds, layer);
  // The deepest group that holds both what's picked now and the shape clicked.
  const mine = cur ? groupsAbove(doc, cur.id) : [];
  for (let k = levels.length - 2; k >= 0; k--) if (mine.includes(levels[k])) return levels[k + 1];
  return levels[0];
}
export const clickPick = (doc: SvgDoc, selectionIds: number[], id: number, layer?: number): number[] =>
  shapesWithin(doc, clickLayer(doc, selectionIds, id, layer));

/** Double-click, like Figma: one level deeper towards the shape clicked; null when the shape itself is picked. */
export function drillLayer(doc: SvgDoc, selectionIds: number[], id: number, layer?: number): SvgNode | null {
  const levels = [...groupsAbove(doc, id), doc.nodes[id]];
  const cur = selectedLayer(doc, selectionIds, layer);
  const at = cur ? levels.indexOf(cur) : -1;
  return at < 0 ? clickLayer(doc, selectionIds, id, layer) : (levels[at + 1] ?? null);
}

/** Esc or ⇧Enter, like Figma: up to the group holding the selection; null at the top. */
export function parentLayer(doc: SvgDoc, selectionIds: number[], layer?: number): SvgNode | null {
  const cur = selectedLayer(doc, selectionIds, layer) ?? (selectionIds.length ? doc.nodes[selectionIds[0]] : null);
  return (cur && groupsAbove(doc, cur.id).pop()) ?? null;
}

/**
 * Tab / ⇧Tab, like Figma: the next (or previous) layer beside the picked one, in Layers-panel order (top first),
 * at the same level: a group counts as one layer. With nothing picked it starts at the top of the icon.
 */
export function siblingLayer(doc: SvgDoc, selectionIds: number[], back: boolean, layer?: number): SvgNode | null {
  const cur = selectedLayer(doc, selectionIds, layer);
  const parent = cur && cur.parent !== null ? doc.nodes[cur.parent] : doc.root;
  if (!parent) return null;
  const list = parent.children
    .map((id) => doc.nodes[id])
    .filter((n) => SHAPE_TAGS.has(n.tag) || (n.tag === 'g' && shapesWithin(doc, n).length > 0))
    .reverse();
  if (!list.length) return null;
  const at = cur ? list.indexOf(cur) : -1;
  return list[at < 0 ? (back ? list.length - 1 : 0) : (at + (back ? list.length - 1 : 1)) % list.length];
}

/**
 * The selected shapes that belong to a whole selected group (at any depth): those show as one box, like Figma, not
 * each with its own outline and points.
 */
export function wholeGroupShapes(doc: SvgDoc, ids: number[]): Set<number> {
  const sel = new Set(ids);
  const out = new Set<number>();
  for (const id of ids) {
    for (const g of groupsAbove(doc, id)) {
      const all = shapesWithin(doc, g);
      if (all.length > 1 && all.every((x) => sel.has(x))) {
        out.add(id);
        break;
      }
    }
  }
  return out;
}

/** Spots cut in this session (Cut tool, Split at a point): their ends drag apart instead of staying glued. */
const cutSpots = new Set<string>();
const spotKey = (p: Point) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
export function markCutSpot(p: Point) {
  cutSpots.add(spotKey(p));
}

/** Moves several points at once by the same distance (a drag-selected group of points). */
export function movePointsIn(source: string, points: PointRef[], dx: number, dy: number): string {
  if (!dx && !dy) return source;
  const base = parseSvg(source);
  // Where each point starts, read once, so moving one point's neighbours never shifts another's target.
  const targets = points
    .map((p) => {
      const node = base.nodes[p.id];
      const h = node && shapeHandles(node).find((x) => x.key === p.key);
      return h ? { ...p, at: [h.at[0] + dx, h.at[1] + dy] as Point } : null;
    })
    .filter((t): t is PointRef & { at: Point } => Boolean(t));
  let out = source;
  for (const t of targets) out = moveHandleIn(out, t.id, t.key, [Number(t.at[0].toFixed(4)), Number(t.at[1].toFixed(4))]);
  return out;
}

/** Deletes several points: later shapes and later points first, so earlier ids and keys stay valid. */
export function deletePoints(source: string, points: PointRef[]): string {
  const order = [...points].sort((a, b) => b.id - a.id || parseFloat(b.key) - parseFloat(a.key));
  let out = source;
  for (const p of order) out = deletePoint(out, p.id, p.key);
  return out;
}

/** The layers a selection stands for, in document order: each group picked whole counts as one (its outermost). */
export function pickedLayers(doc: SvgDoc, ids: number[]): SvgNode[] {
  const picked = new Set(ids);
  const units = new Map<number, SvgNode>();
  for (const n of shapesById(doc, ids)) {
    const unit = groupsAbove(doc, n.id).find((g) => shapesWithin(doc, g).every((i) => picked.has(i))) ?? n;
    units.set(unit.id, unit);
  }
  return [...units.values()].sort((a, b) => a.start - b.start);
}

export function duplicateNodes(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  // Like Figma: a group picked whole (a boolean group too) is copied as one group, next to itself.
  const nodes = pickedLayers(doc, ids);
  const edits = nodes.map((n) => insertAfterEdit(source, n, source.slice(n.start, n.end)));
  const next = applyEdits(source, edits);
  // Where each copy landed: after its original, shifted by the copies put in before it.
  let shift = 0;
  const spans = edits.map((e) => {
    const from = e.start + shift;
    shift += e.text.length;
    return [from, from + e.text.length];
  });
  const select = parseSvg(next)
    .shapes.filter((n) => spans.some(([a, b]) => n.start >= a && n.end <= b))
    .map((n) => n.id);
  return { source: next, select };
}

/** Markup for a path that keeps an element's non-geometry attributes. */
/** Notes a shape keeps when its geometry is rewritten: its live effects and filter id (warp's LIVE_ATTR and FX_ATTR). */
const KEPT_NOTES = ['data-mvs-live', 'data-mvs-fx'];

export function pathMarkup(node: SvgNode, d: string): string {
  // A turned picture's path already has its angle in its points (see shapeToPathData): its own turn goes.
  const turned = turnsAsBox(node) && imageAngle(node) !== 0;
  const rest = cleanAttrs(node).filter(([k]) => k !== 'd' && !GEOMETRY_ATTRS.includes(k) && !(turned && k === 'transform'));
  // The layer keeps its name when it turns into a path, and its stroke side, brush and effects (warp's live notes:
  // without them its `filter` would point at a filter refreshLive no longer makes, and the shape would vanish).
  const name = attr(node, NAME_ATTR);
  const side = attr(node, SIDE_ATTR);
  const brush = attr(node, BRUSH_ATTR);
  const notes = KEPT_NOTES.flatMap((k) => (attr(node, k) !== undefined ? [[k, attr(node, k)!]] : []));
  const attrs = [
    ['d', d],
    ...rest,
    ...(name ? [[NAME_ATTR, name]] : []),
    ...(side ? [[SIDE_ATTR, side]] : []),
    ...(brush ? [[BRUSH_ATTR, brush]] : []),
    ...notes,
  ]
    .map(([k, v]) => `${k}="${escapeAttr(v)}"`)
    .join(' ');
  return `<path ${attrs} />`;
}

/**
 * After a cut, like Figma: the two halves of the cut line each become their own layer (right after the path), so
 * either can be picked, sized and dragged alone. The rest of the path stays as it was. A cut loop (a ring opened)
 * stays put, since it's still one piece. Gives the path's id plus the new layers' ids to keep selected.
 */
export function separateCut(source: string, nodeId: number, spot: Point | Point[]): EditResult {
  const doc = parseSvg(source);
  const node = doc.nodes[nodeId];
  if (!node || node.tag !== 'path') return { source, select: [nodeId] };
  const parts = splitSubpaths(parsePath(attr(node, 'd') ?? '')).map((p) => serializePath(p));
  // A drag-cut can cut a path in several places at once: every piece touching any of the spots goes its own way.
  const spots: Point[] = typeof spot[0] === 'number' ? [spot as Point] : (spot as Point[]);
  const near = (a: Point) => spots.some((q) => Math.abs(a[0] - q[0]) < 1e-3 && Math.abs(a[1] - q[1]) < 1e-3);
  const touches = parts.map((d) => {
    const ps = piecesOf(normalizePath(d));
    return ps.length > 0 && (near(ps[0].p0) || near(ps[ps.length - 1].p3));
  });
  const cut = parts.filter((_, i) => touches[i]);
  if (cut.length < 2) return { source, select: [nodeId] };
  const rest = parts.filter((_, i) => !touches[i]);
  // The path keeps the rest; if the cut line was all it had, it keeps the first half.
  const keep = rest.length ? rest.join('') : cut[0];
  const added = rest.length ? cut : cut.slice(1);
  const indent = '\n' + (source.slice(source.lastIndexOf('\n', node.start - 1) + 1, node.start).match(/^\s*/)?.[0] ?? '  ');
  const edits: TextEdit[] = [setAttrEdit(node, 'd', keep), { start: node.end, end: node.end, text: added.map((d) => indent + pathMarkup(node, d)).join('') }];
  return { source: applyEdits(source, edits), select: [nodeId, ...added.map((_, k) => nodeId + 1 + k)] };
}

/**
 * Splits a path at a point into two paths; with no point, gives each subpath
 * its own path.
 */
export function splitNode(source: string, nodeId: number, key?: string | null): EditResult {
  const doc = parseSvg(source);
  const node = doc.nodes[nodeId];
  if (!node || node.tag !== 'path') return { source };
  const segs = parsePath(attr(node, 'd') ?? '');
  let parts: ReturnType<typeof splitSubpaths> | null = null;
  if (key) {
    const cut = splitPathAt(segs, Number(key.split(':')[0]));
    if (cut) parts = cut;
  }
  if (!parts) parts = splitSubpaths(segs);
  if (parts.length < 2) return { source };
  const ds = parts.map((p) => serializePath(p));
  const edits: TextEdit[] = [setAttrEdit(node, 'd', ds[0])];
  const more = ds.slice(1).map((d) => pathMarkup(node, d));
  const indent = '\n' + (source.slice(source.lastIndexOf('\n', node.start - 1) + 1, node.start).match(/^\s*/)?.[0] ?? '  ');
  edits.push({ start: node.end, end: node.end, text: more.map((m) => indent + m).join('') });
  return { source: applyEdits(source, edits), select: ds.map((_, k) => node.id + k) };
}

/** What Split would make, without making it: each piece's path data, and the cut spot when splitting at a point. */
export type SplitSides = { pc: Piece; before?: number; after?: number };

export function splitPreview(source: string, nodeId: number, key?: string | null): { pieces: string[]; cut: Point | null; sides: SplitSides | null } | null {
  const doc = parseSvg(source);
  const node = doc.nodes[nodeId];
  if (!node || node.tag !== 'path') return null;
  const segs = parsePath(attr(node, 'd') ?? '');
  let parts: ReturnType<typeof splitSubpaths> | null = null;
  let cut: Point | null = null;
  if (key) {
    const at = splitPathAt(segs, Number(key.split(':')[0]));
    if (at) {
      parts = at;
      cut = shapeHandles(node).find((h) => h.key === key)?.at ?? null;
    }
  }
  if (!parts) parts = splitSubpaths(segs);
  if (parts.length < 2) return null;
  // The ruler beside the cut (like Cut's): how long the line is on each side of the point.
  let sides: SplitSides | null = null;
  if (cut) {
    const near = (a: Point) => Math.hypot(a[0] - cut![0], a[1] - cut![1]) < 1e-6;
    const all = piecesOf(normalizePath(attr(node, 'd') ?? ''));
    const into = all.find((pc) => near(pc.p3));
    const out = all.find((pc) => near(pc.p0));
    const pc = into ?? out;
    if (pc) sides = { pc, before: into ? pieceLength(into) : undefined, after: out ? pieceLength(out) : undefined };
  }
  return { pieces: parts.map((p) => serializePath(p)), cut, sides };
}

/** Path data that reads the same wherever it's placed: starts with an absolute move. */
function standaloneD(node: SvgNode): string | null {
  const d = shapeToPathData(node);
  if (d === null) return null;
  const segs = parsePath(d);
  if (segs[0]) segs[0] = { ...segs[0], rel: false };
  return serializePath(segs);
}

/** Merges elements into the first one, as one path. */
export function joinNodes(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  const nodes = shapesById(
    doc,
    [...ids].sort((a, b) => a - b),
  );
  if (nodes.length < 2) return { source };
  const d = nodes.map(standaloneD).filter(Boolean).join('');
  const [first, ...rest] = nodes;
  const edits: TextEdit[] = [{ start: first.start, end: first.end, text: pathMarkup(first, d) }];
  for (const n of rest) edits.push(removeNodeEdit(source, n));
  return { source: applyEdits(source, edits), select: [first.id] };
}

/** Editor notes that only mean something on the shape they were made for (its corners, arc, box), dropped as a path. */
const SHAPE_ONLY_NOTES = new Set([
  'data-mvs-arc',
  'data-mvs-box',
  'data-mvs-corners',
  'data-mvs-made',
  'data-mvs-radius',
  'data-mvs-rot',
  'data-mvs-smooth',
  'data-mvs-star',
  'data-mvs-poly',
]);

/**
 * A shape's outline as an editable path. Circles and ellipses (and their arcs and rings) become curve points with
 * handles, like Figma's: a whole ellipse is 4 points (left, bottom, right, top), each with its two handles.
 */
function editableD(n: SvgNode): string {
  const d = shapeToPathData(n) ?? '';
  return (n.tag === 'circle' || n.tag === 'ellipse') && /A/i.test(d) ? writePath(normalizePath(d)) : d;
}

export function convertToPath(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const edits = shapesById(doc, ids)
    .filter((n) => n.tag !== 'path' && n.tag !== 'image')
    .map((n) => {
      // Its editor notes (effects, style and variable links, export settings) stay on the path, like Figma keeps a
      // layer's effects when it's flattened; only notes about the old shape's own geometry go.
      const notes = n.attrs
        .filter((a) => a.name.startsWith('data-mvs-') && a.name !== NAME_ATTR && !SHAPE_ONLY_NOTES.has(a.name))
        .map((a) => ` ${a.name}="${escapeAttr(a.value)}"`)
        .join('');
      return { start: n.start, end: n.end, text: pathMarkup(n, editableD(n)).replace(/ \/>$/, `${notes} />`) };
    });
  return applyEdits(source, edits);
}

/** Pen tool: starts a new path at a point. Returns the new path's id. */
/** A drawn line or shape always starts as a stroke, never a filled shape: whatever the icon doesn't already give it. */
/** A line in a logo: a thin stroke of the current colour, round ends. */
function lineLook(doc: SvgDoc): string {
  const [, , vw] = viewBoxOf(doc);
  return ` fill="none" stroke="currentColor" stroke-width="${fmt(vectorLineWidth(vw))}" stroke-linecap="round" stroke-linejoin="round"`;
}

function strokeLook(doc: SvgDoc): string {
  const look: string[] = [];
  if (doc.root) {
    const rootFill = attr(doc.root, 'fill');
    const rootStroke = attr(doc.root, 'stroke');
    if (rootFill !== 'none') look.push('fill="none"');
    if (!rootStroke || rootStroke === 'none') {
      const [, , vw] = viewBoxOf(doc);
      look.push('stroke="currentColor"', `stroke-width="${fmt((2 * vw) / 24)}"`, 'stroke-linecap="round"', 'stroke-linejoin="round"');
    }
  }
  return look.length ? ` ${look.join(' ')}` : '';
}

export type DrawKind = 'rect' | 'ellipse' | 'line' | 'polygon' | 'star' | 'roundrect' | 'arc' | 'spiral' | 'grid' | 'polar' | 'slice';
/** Drawn as lines only (never filled), like Illustrator's line-type tools. */
export const LINE_KINDS: readonly DrawKind[] = ['line', 'arc', 'spiral', 'grid', 'polar'];

/** Rectangle, ellipse (a circle when square) or line tool: a new shape from corner `a` to corner `b`. */
/**
 * How far a drag draws: never nothing. Zoomed in, a pixel is many screen pixels, so a short drag rounded to a 0 × 0
 * shape nobody could see; each side is at least `min` (a line's one of them), the way it was dragged, like Figma.
 */
export function drawnReach(kind: DrawKind, [dx, dy]: Point, [rawX, rawY]: Point, min: number): Point {
  const way = (d: number, raw: number) => (d ? d : raw < 0 ? -min : min);
  if (kind !== 'line') return [way(dx, rawX), way(dy, rawY)];
  if (dx || dy) return [dx, dy];
  return Math.abs(rawX) >= Math.abs(rawY) ? [way(0, rawX), 0] : [0, way(0, rawY)];
}

/**
 * A new shape, drawn from corner `a` to corner `b`. Icons draw outlines (their style); logos (`filled`) draw solid
 * shapes, like Illustrator and Figma, except a line, which is only a stroke.
 */
export function addShape(source: string, kind: DrawKind, a: Point, b: Point, filled = false): EditResult {
  const doc = parseSvg(source);
  const lineKind = LINE_KINDS.includes(kind);
  const extra = filled && !lineKind ? ' fill="currentColor" stroke="none"' : filled ? lineLook(doc) : strokeLook(doc);
  const [x1, x2] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [y1, y2] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  const w = x2 - x1;
  const h = y2 - y1;
  let markup: string;
  // Figma's Slice: an area to export. Only its outline shows, and it's never part of a drawing.
  if (kind === 'slice')
    markup = `<rect x="${fmt(x1)}" y="${fmt(y1)}" width="${fmt(w)}" height="${fmt(h)}" data-mvs-shape="slice" fill="none" stroke="#8b7bff" stroke-width="1" stroke-dasharray="4 3" vector-effect="non-scaling-stroke" />`;
  else if (kind === 'polygon' || kind === 'star') markup = spikyMarkup(kind === 'star' ? STAR_DEFAULT : POLYGON_DEFAULT, x1, y1, w, h, extra);
  else if (kind === 'roundrect') {
    const r = fmt(roundRadius(w, h));
    markup = `<rect x="${fmt(x1)}" y="${fmt(y1)}" width="${fmt(w)}" height="${fmt(h)}" rx="${r}"${extra} />`;
    // Arcs, spirals and grids are paths, marked with what they are so Layers names them so (Arc 1, Spiral 1).
  } else if (kind === 'arc') markup = `<path d="${arcD(a, b)}" data-mvs-shape="arc"${extra} />`;
  else if (kind === 'spiral') markup = `<path d="${spiralD({ x: x1, y: y1, w, h })}" data-mvs-shape="spiral"${extra} />`;
  else if (kind === 'grid') markup = `<path d="${gridD({ x: x1, y: y1, w, h })}" data-mvs-shape="grid"${extra} />`;
  else if (kind === 'polar') markup = `<path d="${polarD({ x: x1, y: y1, w, h })}" data-mvs-shape="polar"${extra} />`;
  else if (kind === 'line') markup = `<line x1="${fmt(a[0])}" y1="${fmt(a[1])}" x2="${fmt(b[0])}" y2="${fmt(b[1])}"${extra} />`;
  else if (kind === 'rect') markup = `<rect x="${fmt(x1)}" y="${fmt(y1)}" width="${fmt(w)}" height="${fmt(h)}"${extra} />`;
  else if (Math.abs(w - h) < 1e-6) markup = `<circle cx="${fmt(x1 + w / 2)}" cy="${fmt(y1 + h / 2)}" r="${fmt(w / 2)}"${extra} />`;
  else markup = `<ellipse cx="${fmt(x1 + w / 2)}" cy="${fmt(y1 + h / 2)}" rx="${fmt(w / 2)}" ry="${fmt(h / 2)}"${extra} />`;
  const edit = appendToRootEdit(doc, markup);
  if (!edit) return { source };
  const next = applyEdits(source, [edit]);
  const added = [...parseSvg(next).shapes].reverse().find((n) => n.start >= edit.start);
  return { source: next, select: added ? [added.id] : [] };
}

export function addPath(source: string, at: Point): EditResult {
  const doc = parseSvg(source);
  const extra = strokeLook(doc);
  const edit = appendToRootEdit(doc, `<path d="M${fmt(at[0])} ${fmt(at[1])}"${extra} />`);
  if (!edit) return { source };
  const next = applyEdits(source, [edit]);
  const after = parseSvg(next);
  const added = [...after.shapes].reverse().find((n) => n.start >= edit.start);
  return { source: next, select: added ? [added.id] : [] };
}

/**
 * Pen tool: adds a point to the end of a path: a straight line, or, when the last point was dragged into a curve,
 * a curve that leaves it along that drag (`out`, its outgoing handle), like Figma's pen.
 */
export function appendPoint(source: string, nodeId: number, at: Point, out?: Point | null): string {
  const doc = parseSvg(source);
  const node = doc.nodes[nodeId];
  if (!node || node.tag !== 'path') return source;
  const segs = parsePath(attr(node, 'd') ?? '');
  const rel = segs[segs.length - 1]?.rel ?? false;
  segs.push(out ? { cmd: 'C', rel, c1: out, c2: at, end: at } : { cmd: 'L', rel, end: at });
  return applyEdits(source, [setAttrEdit(node, 'd', serializePath(segs))]);
}

/**
 * Pen tool, dragging out from the point just placed, like Figma: the point gets curve handles, `out` on the side the
 * next piece will leave from and its mirror on the side the last piece arrives from, so the curve flows through it.
 * `into`: ⌥ held, the arriving side keeps this handle (null: none) while the other turns. `at`: Space held, the point
 * itself moves there.
 */
export function penBend(source: string, nodeId: number, out: Point, into?: Point | null, at?: Point): string {
  const doc = parseSvg(source);
  const node = doc.nodes[nodeId];
  if (!node || node.tag !== 'path') return source;
  const segs = parsePath(attr(node, 'd') ?? '');
  let last = segs[segs.length - 1];
  if (!last?.end || last.cmd === 'Z') return source;
  if (at) segs[segs.length - 1] = last = { ...last, end: at };
  const place = () => applyEdits(source, [setAttrEdit(node, 'd', serializePath(segs))]);
  if (last.cmd === 'M' || !last.end) return at ? place() : source;
  if (into === null) {
    // No handle on the arriving side: it sits on the point.
    if (last.cmd === 'C') segs[segs.length - 1] = { ...last, c2: last.end };
    return place();
  }
  const mirror: Point = into ?? [2 * last.end[0] - out[0], 2 * last.end[1] - out[1]];
  const from = segs[segs.length - 2]?.end ?? last.end;
  segs[segs.length - 1] = last.cmd === 'C' ? { ...last, c2: mirror } : { cmd: 'C', rel: last.rel, c1: from, c2: mirror, end: last.end };
  return place();
}

/** Pen tool: closes a path back to its first point. */
/**
 * Pen tool: takes away a path that is still only its first point (one click and nothing more), which draws nothing.
 * Null when the path has more than that. Figma drops such a point when the pen moves on.
 */
export function dropLonePath(source: string, nodeId: number): string | null {
  const node = parseSvg(source).nodes[nodeId];
  if (!node || node.tag !== 'path' || parsePath(attr(node, 'd') ?? '').length > 1) return null;
  return applyEdits(source, [{ start: node.start, end: node.end, text: '' }]);
}

export function closePath(source: string, nodeId: number): string {
  const doc = parseSvg(source);
  const node = doc.nodes[nodeId];
  if (!node || node.tag !== 'path') return source;
  const segs = parsePath(attr(node, 'd') ?? '');
  if (!segs.length || segs[segs.length - 1].cmd === 'Z') return source;
  segs.push({ cmd: 'Z', rel: false, end: segs[0].end });
  return applyEdits(source, [setAttrEdit(node, 'd', serializePath(segs))]);
}

/* ---------------------------------------------------------------- colours */

export type ColorUse = { attr: 'stroke' | 'fill'; value: string; count: number };

/** Colours used on the root and every element below it. */
const colorsMemo = new WeakMap<SvgDoc, ColorUse[]>();
/** Every colour in the drawing with where it's used; worked out once per version of the file (the panels ask often). */
export function listColors(doc: SvgDoc): ColorUse[] {
  let out = colorsMemo.get(doc);
  if (!out) colorsMemo.set(doc, (out = listColorsOf(doc)));
  return out;
}

function listColorsOf(doc: SvgDoc): ColorUse[] {
  const map = new Map<string, ColorUse>();
  const scope = doc.root ? [doc.root, ...descendants(doc, doc.root)] : [];
  // A group's (or the <svg>'s) colour counts only if some shape paints with it: a shape setting its own (even "none")
  // hides it. So an icon-wide stroke no shape draws isn't listed.
  const used = { stroke: new Set<number>(), fill: new Set<number>() };
  for (const shape of doc.shapes)
    for (const name of ['stroke', 'fill'] as const) {
      let n: SvgNode | undefined = shape;
      while (n && attr(n, name) === undefined) n = n.parent === null ? undefined : doc.nodes[n.parent];
      if (n) used[name].add(n.id);
    }
  // A shape's several fills (a fill-layer pattern) are its fill colours too.
  for (const n of doc.nodes) if (n.tag === 'pattern' && isFillLayers(attr(n, 'id'))) for (const c of n.children) used.fill.add(c);
  for (const node of scope) {
    for (const name of ['stroke', 'fill'] as const) {
      if (!doc.shapes.includes(node) && !used[name].has(node.id)) continue;
      const value = attr(node, name);
      // Gradients (logos) aren't one colour: they're changed in the Fill section instead.
      if (!value || value === 'none' || value.trim().startsWith('url(')) continue;
      const key = `${name}|${value.toLowerCase()}`;
      const hit = map.get(key);
      if (hit) hit.count++;
      else map.set(key, { attr: name, value, count: 1 });
    }
    // Letters in colours of their own.
    for (const c of new Set(
      tintColours(node)
        .filter((x) => x[0] === '#')
        .map((x) => x.slice(0, 7).toLowerCase()),
    )) {
      const hit = map.get(`fill|${c}`);
      if (hit) hit.count++;
      else map.set(`fill|${c}`, { attr: 'fill', value: c, count: 1 });
    }
  }
  // An SVG that sets no colour still paints black fill — say so, so it can be changed.
  if (doc.root && ![...map.values()].some((c) => c.attr === 'fill') && attr(doc.root, 'fill') === undefined) {
    const filled = doc.shapes.some((n) => attr(n, 'fill') === undefined);
    if (filled) map.set('fill|#000', { attr: 'fill', value: 'black (default)', count: 0 });
  }
  return [...map.values()];
}

function descendants(doc: SvgDoc, node: SvgNode): SvgNode[] {
  return node.children.flatMap((id) => [doc.nodes[id], ...descendants(doc, doc.nodes[id])]);
}

/** Changes every use of one colour. */
export function replaceColor(source: string, use: ColorUse, next: string): string {
  const doc = parseSvg(source);
  if (!doc.root) return source;
  if (use.count === 0) return applyEdits(source, [setAttrEdit(doc.root, use.attr, next)]);
  const scope = [doc.root, ...descendants(doc, doc.root)];
  const edits = scope.filter((n) => attr(n, use.attr)?.toLowerCase() === use.value.toLowerCase()).map((n) => setAttrEdit(n, use.attr, next));
  // (Letters keep their opacity.)
  const from = use.value.toLowerCase();
  if (use.attr === 'fill' && /^#[0-9a-f]{6}$/.test(from) && /^#[0-9a-f]{6}$/i.test(next))
    for (const n of scope)
      if (tintColours(n).some((c) => c.toLowerCase().startsWith(from)))
        for (const k of [TINTS_ATTR, 'data-mvs-runs', 'data-mvs-more'])
          if (attr(n, k))
            edits.push(
              setAttrEdit(
                n,
                k,
                attr(n, k)!.replace(new RegExp(`${from}([0-9a-f]{2})?(@[vs]:[\\w-]+)?`, 'gi'), (_all, a: string | undefined) => next + (a ?? '')),
              ),
            );
  return applyEdits(source, edits);
}

/** Sets one attribute on the root (View → size, stroke width). */
export function setRootAttr(source: string, name: string, value: string | null): string {
  const doc = parseSvg(source);
  if (!doc.root) return source;
  if (value === null) {
    const edit = removeAttrEdit(source, doc.root, name);
    return edit ? applyEdits(source, [edit]) : source;
  }
  return applyEdits(source, [setAttrEdit(doc.root, name, value)]);
}

/**
 * Changes the icon's grid (its viewBox) and scales the drawing with it, strokes too, so it looks the same on a finer
 * or coarser grid: 24 → 48 gives half-unit precision. A grid with a different shape keeps the drawing centred.
 */
export function setGrid(source: string, w: number, h: number): string {
  const doc = parseSvg(source);
  if (!doc.root || !(w > 0) || !(h > 0)) return source;
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  if (w === vw && h === vh && vx === 0 && vy === 0) return source;
  const k = Math.min(w / vw, h / vh);
  const ox = (w - vw * k) / 2;
  const oy = (h - vh * k) / 2;
  const edits: TextEdit[] = [setAttrEdit(doc.root, 'viewBox', `0 0 ${fmt(w)} ${fmt(h)}`)];
  const strokeOf = (n: SvgNode): Record<string, string> => {
    const sw = parseFloat(attr(n, 'stroke-width') ?? '');
    return Number.isFinite(sw) ? { 'stroke-width': fmt(sw * k, 3) } : {};
  };
  edits.push(...attrEdits(doc.root, strokeOf(doc.root)));
  for (const n of descendants(doc, doc.root)) {
    // p → (p − v)·k + offset: a scale about the one point that stays put, or a plain shift when k is 1.
    let geo: Record<string, string> = {};
    if (doc.shapes.includes(n)) {
      geo = k === 1 ? mapShape(n, (p) => [p[0] - vx + ox, p[1] - vy + oy]) : scaleShape(n, k, k, [(ox - vx * k) / (1 - k), (oy - vy * k) / (1 - k)]);
    }
    edits.push(...attrEdits(n, { ...geo, ...strokeOf(n) }));
  }
  return applyEdits(source, edits);
}

/**
 * Sets the icon's pixel size, with its grid following it (one square = one pixel, the usual for crisp icons). The
 * drawing scales to fit and stays centred, so a new shape of frame never squashes it.
 */
export function setSize(source: string, w: number, h: number): string {
  if (!(w > 0) || !(h > 0)) return source;
  return setGrid(setRootAttr(setRootAttr(source, 'width', fmt(w, 2)), 'height', fmt(h, 2)), w, h);
}

/**
 * Resizes the icon's frame like a Figma frame: the drawing stays put and the frame grows or shrinks around it.
 * `left`/`top` are how many grid units the frame's left/top edge moved out (the drawing shifts by that inside it);
 * `w`/`h` are the new grid size. The pixel size follows at the same pixels per unit.
 */
/**
 * A new pixel size for the artboard, like picking a Figma frame preset or swapping its orientation: the frame changes
 * around the drawing, which keeps its size and place (top-left stays put).
 */
export function resizeArtboardPx(source: string, wPx: number, hPx: number): string {
  const doc = parseSvg(source);
  if (!doc.root || !(wPx > 0) || !(hPx > 0)) return source;
  const [, , vw, vh] = viewBoxOf(doc);
  const pxW = parseFloat(attr(doc.root, 'width') ?? '') || vw;
  const pxH = parseFloat(attr(doc.root, 'height') ?? '') || vh;
  // New origin 0 0 with the drawing keeping its place from the top-left.
  return resizeArtboard(source, 0, 0, (wPx * vw) / pxW, (hPx * vh) / pxH);
}

/**
 * Resize to fit, like Figma's (⌥⇧⌘R): the artboard shrinks or grows to the drawing's bounds (whole grid units), the
 * drawing staying where it is on the canvas. Returns how far the artboard's top-left moved, in pixels, so the caller
 * moves the artboard by that; null when there's nothing to fit.
 */
export function fitArtboard(source: string): { source: string; dx: number; dy: number } | null {
  const doc = parseSvg(source);
  if (!doc.root) return null;
  const box = drawingBox(doc);
  if (!box) return null;
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const pxW = parseFloat(attr(doc.root, 'width') ?? '') || vw;
  const pxH = parseFloat(attr(doc.root, 'height') ?? '') || vh;
  const [x1, y1, x2, y2] = [Math.floor(box[0]), Math.floor(box[1]), Math.ceil(box[2]), Math.ceil(box[3])];
  if (x2 - x1 <= 0 || y2 - y1 <= 0) return null;
  const next = resizeArtboard(source, vx - x1, vy - y1, x2 - x1, y2 - y1);
  return { source: next, dx: ((x1 - vx) * pxW) / vw, dy: ((y1 - vy) * pxH) / vh };
}

/**
 * A free layer (outside any artboard, like Figma's) hugs its drawing: only its viewBox moves, never the shapes, so
 * points and picks stay valid mid-edit. Returns how far its top-left moved, in pixels; null when nothing changes.
 */
export function hugFree(source: string): { source: string; dx: number; dy: number } | null {
  const doc = parseSvg(source);
  if (!doc.root) return null;
  const box = drawingBox(doc);
  if (!box) return null;
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const k = (parseFloat(attr(doc.root, 'width') ?? '') || vw) / vw;
  const w = Math.max(box[2] - box[0], 1e-3);
  const h = Math.max(box[3] - box[1], 1e-3);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const [nx, ny, nw, nh] = [box[0], box[1], w, h].map(round);
  if (nx === round(vx) && ny === round(vy) && nw === round(vw) && nh === round(vh)) return null;
  const next = applyEdits(source, [
    setAttrEdit(doc.root, 'viewBox', `${fmt(nx, 3)} ${fmt(ny, 3)} ${fmt(nw, 3)} ${fmt(nh, 3)}`),
    setAttrEdit(doc.root, 'width', fmt(nw * k, 3)),
    setAttrEdit(doc.root, 'height', fmt(nh * k, 3)),
  ]);
  return { source: next, dx: (nx - vx) * k, dy: (ny - vy) * k };
}

/** The other way: a free layer's canvas made to reach over a box too (canvas px), so the pen can carry a line on there. */
export function growFree(
  source: string,
  x: number,
  y: number,
  view: { x: number; y: number; w: number; h: number },
): { source: string; dx: number; dy: number } | null {
  const doc = parseSvg(source);
  if (!doc.root) return null;
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const k = (parseFloat(attr(doc.root, 'width') ?? '') || vw) / vw;
  const nx = Math.min(vx, vx + (view.x - x) / k);
  const ny = Math.min(vy, vy + (view.y - y) / k);
  const nw = Math.max(vx + vw, vx + (view.x + view.w - x) / k) - nx;
  const nh = Math.max(vy + vh, vy + (view.y + view.h - y) / k) - ny;
  if (nx === vx && ny === vy && nw === vw && nh === vh) return null;
  const next = applyEdits(source, [
    setAttrEdit(doc.root, 'viewBox', `${fmt(nx, 3)} ${fmt(ny, 3)} ${fmt(nw, 3)} ${fmt(nh, 3)}`),
    setAttrEdit(doc.root, 'width', fmt(nw * k, 3)),
    setAttrEdit(doc.root, 'height', fmt(nh * k, 3)),
  ]);
  return { source: next, dx: (nx - vx) * k, dy: (ny - vy) * k };
}

/** The drawing's box: each shape's, grown by its stroke so a thick outline isn't cut off at the edge. */
function drawingBox(doc: SvgDoc): [number, number, number, number] | null {
  let box: [number, number, number, number] | null = null;
  for (const n of doc.shapes) {
    let b = selectionBounds(doc, [n.id]);
    if (!b) continue;
    // Words longer than their text box show past it, so the drawing reaches as far as the letters do.
    const letters = textBox(n) ? shapeBounds(n) : null;
    const ink = letters && placedBox(doc, n, letters);
    if (ink) b = [Math.min(b[0], ink[0]), Math.min(b[1], ink[1]), Math.max(b[2], ink[2]), Math.max(b[3], ink[3])];
    const p = strokeReach(doc, n);
    const grown: [number, number, number, number] = [b[0] - p, b[1] - p, b[2] + p, b[3] + p];
    box = box ? [Math.min(box[0], grown[0]), Math.min(box[1], grown[1]), Math.max(box[2], grown[2]), Math.max(box[3], grown[3])] : grown;
  }
  return box;
}

export function resizeArtboard(source: string, left: number, top: number, w: number, h: number): string {
  const doc = parseSvg(source);
  if (!doc.root || !(w > 0) || !(h > 0)) return source;
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const pxW = parseFloat(attr(doc.root, 'width') ?? '') || vw;
  const pxH = parseFloat(attr(doc.root, 'height') ?? '') || vh;
  const edits: TextEdit[] = [
    setAttrEdit(doc.root, 'viewBox', `0 0 ${fmt(w)} ${fmt(h)}`),
    setAttrEdit(doc.root, 'width', fmt((w * pxW) / vw, 2)),
    setAttrEdit(doc.root, 'height', fmt((h * pxH) / vh, 2)),
  ];
  const dx = left - vx;
  const dy = top - vy;
  if (dx || dy) {
    // Instances move by their transform (their shapes are drawn from the main component).
    const moved = moveInstances(
      doc,
      doc.shapes.map((n) => n.id),
      dx,
      dy,
    );
    edits.push(...moved.edits);
    const all = doc.shapes.map((n) => n.id);
    for (const n of [...shapesById(doc, moved.rest), ...clipShapes(doc, all)])
      edits.push(
        ...attrEdits(
          n,
          mapShape(n, (p) => [p[0] + dx, p[1] + dy]),
        ),
      );
  }
  return applyEdits(source, edits);
}

/* ------------------------------------------------------- edit panel */

export type Box = [number, number, number, number]; // x1, y1, x2, y2

/** One box around every selected element. */
/**
 * A shape's box where it shows on the artboard: through the transforms of the groups it sits in (an instance's
 * offset and scale, an imported group's transform).
 */
function placedBox(doc: SvgDoc, n: SvgNode, box: Box | null): Box | null {
  if (!box) return null;
  let m: Matrix | null = null;
  for (let p = n.parent; p !== null && p !== undefined && doc.nodes[p].parent !== null; p = doc.nodes[p].parent) {
    const t = attr(doc.nodes[p], 'transform');
    if (t) m = m ? multiply(parseTransform(t), m) : parseTransform(t);
  }
  if (!m) return box;
  const pts = [
    [box[0], box[1]],
    [box[2], box[1]],
    [box[0], box[3]],
    [box[2], box[3]],
  ].map(([x, y]) => [m![0] * x + m![2] * y + m![4], m![1] * x + m![3] * y + m![5]]);
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

export function selectionBounds(doc: SvgDoc, ids: number[]): Box | null {
  const boxes = drawnShapes(doc, shapesById(doc, ids))
    .map((n) => placedBox(doc, n, textBox(n) ?? shapeBounds(n)))
    .filter((b): b is Box => Boolean(b));
  if (!boxes.length) return null;
  return [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
}

/**
 * A live boolean group (see boolLive) picked whole is as big as its result, like Figma: the shapes it's made from
 * are hidden and don't count, unless one of them is picked on its own.
 */
function drawnShapes(doc: SvgDoc, nodes: SvgNode[]): SvgNode[] {
  return withoutMasked(doc, drawnOfBools(doc, nodes));
}

function drawnOfBools(doc: SvgDoc, nodes: SvgNode[]): SvgNode[] {
  const results = new Set(nodes.filter((n) => attr(n, 'data-mvs-made') === 'bool').map((n) => n.parent));
  if (!results.size) return nodes;
  const inPickedBool = (n: SvgNode) => {
    for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (results.has(p)) return attr(n, 'data-mvs-made') !== 'bool';
    return false;
  };
  return nodes.filter((n) => !inPickedBool(n));
}

/** The mask groups whose mask is on: each with its mask's shapes and the shapes seen through it. */
function masksOf(doc: SvgDoc): { mask: SvgNode[]; masked: SvgNode[]; clip: boolean }[] {
  if (!doc.source.includes(MASK_LAYER)) return [];
  return doc.nodes.flatMap((m) => {
    if (m.parent === null || attr(m, MASK_LAYER) === undefined) return [];
    const g = doc.nodes[m.parent];
    const clip = /url\(/.test(attr(g, 'clip-path') ?? '');
    if (!clip && !/url\(/.test(attr(g, 'mask') ?? '')) return [];
    const own = new Set(SHAPE_TAGS.has(m.tag) ? [m.id] : shapesWithin(doc, m));
    const masked = shapesWithin(doc, g).filter((id) => !own.has(id));
    return [{ mask: [...own].map((id) => doc.nodes[id]), masked: masked.map((id) => doc.nodes[id]), clip }];
  });
}
/** Marks a group's mask layer (MASKER_ATTR in warp, which builds on this file). */
const MASK_LAYER = 'data-mvs-masker';

/** A mask group picked whole is as big as its mask, like Figma: what the mask cuts off doesn't count. */
function withoutMasked(doc: SvgDoc, nodes: SvgNode[]): SvgNode[] {
  const masks = nodes.length > 1 ? masksOf(doc) : [];
  if (!masks.length) return nodes;
  const picked = new Set(nodes.map((n) => n.id));
  const cut = new Set<number>();
  for (const { mask, masked } of masks)
    if (mask.length && [...mask, ...masked].every((n) => picked.has(n.id) || isBoolPart(doc, n))) for (const n of masked) cut.add(n.id);
  return cut.size ? nodes.filter((n) => !cut.has(n.id)) : nodes;
}
/** A shape a live boolean is made from (its result is the one drawn). */
const isBoolPart = (doc: SvgDoc, n: SvgNode) => {
  for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (attr(doc.nodes[p], 'data-mvs-bool') !== undefined) return attr(n, 'data-mvs-made') !== 'bool';
  return false;
};

/** The picked shapes whose outlines show: a mask group picked whole shows its mask's, like its box. */
export const outlinedIds = (doc: SvgDoc, ids: number[]): number[] => withoutMasked(doc, shapesById(doc, ids)).map((n) => n.id);

/**
 * For each shape under a mask, the masks it's seen through: outside them it isn't drawn, so it can't be clicked there.
 * A mask that isn't filled in (only lines) sets no such limit.
 */
export function maskLimits(doc: SvgDoc): Map<number, SvgNode[][]> {
  const out = new Map<number, SvgNode[][]>();
  for (const { mask, masked, clip } of masksOf(doc)) {
    if (!mask.length || (!clip && mask.some((n) => inherited(doc, n, 'fill') === 'none'))) continue;
    for (const n of masked) out.set(n.id, [...(out.get(n.id) ?? []), mask]);
  }
  return out;
}

/** Sets (or, with null, removes) attributes on several elements at once — the root included. */
export function setAttrsOn(source: string, ids: number[], updates: Record<string, string | null>): string {
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const id of ids) {
    const node = doc.nodes[id];
    if (!node) continue;
    for (const [name, value] of Object.entries(updates)) {
      if (value === null) {
        const edit = removeAttrEdit(source, node, name);
        if (edit) edits.push(edit);
      } else {
        edits.push(setAttrEdit(node, name, value));
      }
    }
  }
  return applyEdits(source, edits);
}

export type Align = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

/**
 * Lines layers up with the icon's frame (one layer) or with each other (several), like Figma: a group counts as one
 * layer and moves whole, so its shapes keep their places inside it.
 */
export function alignNodes(source: string, ids: number[], how: Align, frame: Box): string {
  const doc = parseSvg(source);
  const items = layerItems(doc, ids);
  const target =
    items.length > 1
      ? (selectionBounds(
          doc,
          items.flatMap((it) => it.all),
        ) ?? frame)
      : frame;
  let out = source;
  for (const { all, box: b } of items) {
    let dx = 0;
    let dy = 0;
    if (how === 'left') dx = target[0] - b[0];
    if (how === 'right') dx = target[2] - b[2];
    if (how === 'hcenter') dx = (target[0] + target[2]) / 2 - (b[0] + b[2]) / 2;
    if (how === 'top') dy = target[1] - b[1];
    if (how === 'bottom') dy = target[3] - b[3];
    if (how === 'vcenter') dy = (target[1] + target[3]) / 2 - (b[1] + b[3]) / 2;
    // Only attributes change, so every id stays put for the next one.
    if (dx || dy) out = translateNodes(out, all, dx, dy);
  }
  return out;
}

/** The picked layers, outermost only (a group's own shapes go with it), each with its shapes and box. */
function layerItems(doc: SvgDoc, ids: number[]): { all: number[]; box: Box }[] {
  // Picking a group picks its shapes: a group whose every shape is picked counts as that group (outermost first).
  const picked = new Set(ids);
  const lifted = new Set(ids);
  for (const id of ids) {
    for (let p = doc.nodes[id]?.parent ?? null; p !== null && doc.nodes[p].tag === 'g'; p = doc.nodes[p].parent) {
      const inside = shapesWithin(doc, doc.nodes[p]);
      if (!inside.length || !inside.every((s) => picked.has(s))) break;
      lifted.add(p);
    }
  }
  return outermost(doc, [...lifted])
    .map((n) => {
      const all = n.tag === 'g' ? [n.id, ...shapesWithin(doc, n)] : [n.id];
      return { all, box: selectionBounds(doc, all) };
    })
    .filter((it): it is { all: number[]; box: Box } => !!it.box);
}

/** The picked layers as wholes (a group counts once), each with everything in it and its box. */
export const outermostItems = layerItems;

/** Moves and resizes the selection so its box becomes x, y, w, h. */
export function setSelectionBox(source: string, ids: number[], next: { x: number; y: number; w: number; h: number }): string {
  const doc = parseSvg(source);
  const box = selectionBounds(doc, ids);
  if (!box) return source;
  const w = box[2] - box[0];
  const h = box[3] - box[1];
  const sx = w > 1e-9 ? next.w / w : 1;
  const sy = h > 1e-9 ? next.h / h : 1;
  let out = source;
  if (sx !== 1 || sy !== 1) {
    const scaled = parseSvg(out);
    // Instances scale as wholes (their transform), so they keep following their main component, like Figma.
    const { rest, edits } = scaleInstances(scaled, ids, sx, sy, [box[0], box[1]]);
    out = applyEdits(out, [
      ...edits,
      ...[...shapesById(scaled, rest), ...clipShapes(scaled, ids)].flatMap((n) => attrEdits(n, scaleShape(n, sx, sy, [box[0], box[1]]))),
    ]);
  }
  return translateNodes(out, ids, next.x - box[0], next.y - box[1]);
}

/** Turns the selection about its centre. Rects and ellipses become paths for angles off the quarter turns. */
/** A shape's turn in degrees, kept on it so Rotate shows its real angle (like Figma's rotation). */
export const ROT_ATTR = 'data-mvs-rot';
/** A turned rectangle or ellipse (drawn as a path while turned): its own kind and size, "rect w h r" or "ellipse w h". */
export const BOX_ATTR = 'data-mvs-box';

/** The turn of a shape (0 when none). */
export function rotOf(n: SvgNode | undefined): number {
  const v = n ? parseFloat(attr(n, ROT_ATTR) ?? '') : NaN;
  return Number.isFinite(v) ? v : 0;
}

/** -180 < a <= 180. */
const normDeg = (a: number) => {
  const r = ((((a + 180) % 360) + 360) % 360) - 180;
  return Math.abs(r + 180) < 1e-9 ? 180 : r;
};

export const turnPoint = (p: Point, deg: number, c: Point): Point => {
  const r = (deg * Math.PI) / 180;
  const [co, si] = [Math.cos(r), Math.sin(r)];
  return [c[0] + (p[0] - c[0]) * co - (p[1] - c[1]) * si, c[1] + (p[0] - c[0]) * si + (p[1] - c[1]) * co];
};

/**
 * A turned shape's own box, like Figma's: its centre, its unturned width and height and its angle. Null for a shape
 * that isn't turned.
 */
export function localBox(doc: SvgDoc, id: number): { center: Point; w: number; h: number; deg: number } | null {
  const n = doc.nodes[id];
  const deg = rotOf(n);
  if (!n || !SHAPE_TAGS.has(n.tag) || Math.abs(deg) < 1e-9) return null;
  const b0 = selectionBounds(doc, [id]);
  if (!b0) return null;
  const c0: Point = [(b0[0] + b0[2]) / 2, (b0[1] + b0[3]) / 2];
  const drop = removeAttrEdit(doc.source, n, ROT_ATTR);
  const back = parseSvg(applyEdits(doc.source, [...attrEdits(n, rotateShape(n, -deg, c0)), ...(drop ? [drop] : [])]));
  const b = selectionBounds(back, [id]);
  if (!b) return null;
  return { center: turnPoint([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], deg, c0), w: b[2] - b[0], h: b[3] - b[1], deg };
}

/**
 * Turns shapes by `degrees` about `center` (default: the selection's centre). A rectangle or ellipse turned off the
 * right angles is drawn as a path but stays one, like Figma: its kind, size and angle are kept on it, and back at 0°
 * it is a plain rectangle or ellipse again.
 */
export function rotateNodes(source: string, ids: number[], degrees: number, center?: Point): string {
  if (!degrees) return source;
  let out = source;
  // A rectangle or ellipse about to go off the right angles: remember what it is.
  const boxes = new Map<number, string>();
  const quarter = new Map<number, number>();
  {
    const doc = parseSvg(out);
    for (const shape of shapesById(doc, ids)) {
      if (instanceOf(doc, shape.id) || turnsAsBox(shape) || Math.abs(normDeg(rotOf(shape) + degrees)) % 90 < 1e-9) continue;
      // (One at 90° or so is still a plain rectangle, with its sides swapped: what it is at 0° is what's kept.)
      const was = shape.tag === 'path' ? 0 : rotOf(shape);
      if (was) quarter.set(shape.id, was);
      const n = was ? parseSvg(rotateNodes(out, [shape.id], -was)).nodes[shape.id] : shape;
      if (n.tag === 'rect') {
        const r = parseFloat(attr(n, 'rx') ?? attr(n, 'ry') ?? '0') || 0;
        // (Its corner smoothing comes along, so it's a smoothed rectangle again back at 0°.)
        const sm = smoothingOf(n);
        // (And its own corner radii, as a 5th part: "a,b,c,d".)
        const cs = cornersOf(n);
        boxes.set(
          n.id,
          `rect ${fmt(num(n, 'width'), 4)} ${fmt(num(n, 'height'), 4)} ${fmt(r, 4)}${sm || cs ? ` ${fmt(sm, 3)}` : ''}${cs ? ` ${cs.map((c) => fmt(c, 3)).join(',')}` : ''}`,
        );
      } else if (n.tag === 'ellipse' || n.tag === 'circle') {
        const rx = n.tag === 'circle' ? num(n, 'r') : num(n, 'rx');
        const ry = n.tag === 'circle' ? num(n, 'r') : num(n, 'ry');
        const arc = arcOf(n);
        // A round arc just starts further round, so it stays one at any angle.
        if (arc && Math.abs(rx - ry) < 1e-6) continue;
        // (An arc's settings come along, so it's still one back at 0°.)
        boxes.set(n.id, `ellipse ${fmt(rx * 2, 4)} ${fmt(ry * 2, 4)}${arc ? ` arc:${arc.start},${arc.sweep},${arc.ratio}` : ''}`);
      }
    }
    const awkward = [...boxes.keys()].filter((id) => doc.nodes[id].tag === 'rect' || doc.nodes[id].tag === 'ellipse');
    // (A clip's own shapes just become paths.)
    if (Math.abs(degrees) % 90 > 1e-9)
      awkward.push(
        ...clipShapes(doc, ids)
          .filter((n) => n.tag === 'rect' || n.tag === 'ellipse')
          .map((n) => n.id),
      );
    if (awkward.length) out = convertToPath(out, awkward);
    // (All in one pass: one write per shape parsed the whole file again each time.)
    if (boxes.size) {
      const d2 = parseSvg(out);
      out = applyEdits(
        out,
        [...boxes]
          .filter(([id]) => d2.nodes[id])
          .flatMap(([id, box]) => [
            setAttrEdit(d2.nodes[id], BOX_ATTR, box),
            ...(quarter.has(id) ? [setAttrEdit(d2.nodes[id], ROT_ATTR, fmt(quarter.get(id)!, 4))] : []),
          ]),
      );
    }
  }
  const doc = parseSvg(out);
  const box = selectionBounds(doc, ids);
  if (!box) return out;
  const c: Point = center ?? [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  // Instances turn as wholes, so they keep following their main component.
  const { rest, edits } = rotateInstances(doc, ids, degrees, c);
  out = applyEdits(out, [...edits, ...[...shapesById(doc, rest), ...clipShapes(doc, ids)].flatMap((n) => attrEdits(n, rotateShape(n, degrees, c)))]);
  // Each shape keeps its angle; one back at 0° that was a rectangle or ellipse becomes one again.
  // (Every angle written in one pass: one write per shape parsed the whole file again each time, about half a
  // second a frame when turning 1,500 shapes.)
  const after = parseSvg(out);
  const angleEdits: TextEdit[] = [];
  const unturned: { id: number; kept: string }[] = [];
  for (const n of shapesById(after, rest)) {
    const deg = normDeg(rotOf(n) + degrees);
    if (Math.abs(deg) > 1e-6) {
      angleEdits.push(setAttrEdit(n, ROT_ATTR, fmt(deg, 4)));
      continue;
    }
    const drop = removeAttrEdit(out, n, ROT_ATTR);
    if (drop) angleEdits.push(drop);
    const kept = attr(n, BOX_ATTR);
    if (kept && n.tag === 'path') unturned.push({ id: n.id, kept });
  }
  out = applyEdits(out, angleEdits);
  for (const u of unturned) out = unturnedShape(out, u.id, u.kept);
  return out;
}

/**
 * Width and height of a turned shape in its own frame, like Figma's W and H: its own top-left corner stays put.
 * (A drag on its turned box does the same, through `inFrame`.)
 */
export function setLocalSize(source: string, id: number, w: number, h: number): string {
  const lb = localBox(parseSvg(source), id);
  if (!lb) return source;
  return inFrame(source, [id], lb.deg, lb.center, (flat) => {
    const d = parseSvg(flat);
    const b = selectionBounds(d, [id]);
    return b ? setSelectionBox(flat, [id], { x: b[0], y: b[1], w: Math.max(0, w), h: Math.max(0, h) }) : flat;
  });
}

/** Runs an edit on shapes turned back flat (about `center`), then turns them again: edits in their own frame. */
export function inFrame(source: string, ids: number[], deg: number, center: Point, edit: (flat: string) => string): string {
  return rotateNodes(edit(rotateNodes(source, ids, -deg, center)), ids, deg, center);
}

/** A path that was a rectangle or ellipse, back at 0°: the plain shape again (if its points still make that shape). */
function unturnedShape(source: string, id: number, kept: string): string {
  const doc = parseSvg(source);
  const n = doc.nodes[id];
  const b = selectionBounds(doc, [id]);
  if (!n || !b) return source;
  // An arc: its circle's middle isn't its outline's (that follows from where the outline is).
  const arcNote = /^(ellipse \S+ \S+) arc:([\d.,]+)$/.exec(kept);
  if (arcNote) return unturnedArc(source, n, b, arcNote[1], arcNote[2].split(',').map(Number));
  const [kind, ...nums] = kept.split(' ');
  const [w, h, r = 0, sm = 0] = nums.slice(0, 4).map(Number);
  const cs = nums[4] && /^[\d.,]+$/.test(nums[4]) ? nums[4] : '';
  const [cx, cy] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const geo =
    kind === 'rect'
      ? `x="${fmt(cx - w / 2, 4)}" y="${fmt(cy - h / 2, 4)}" width="${fmt(w, 4)}" height="${fmt(h, 4)}"${r ? ` rx="${fmt(r, 4)}"` : ''}${(r || cs) && sm ? ` ${SMOOTH_ATTR}="${fmt(sm, 3)}"` : ''}${cs ? ` ${CORNERS_ATTR}="${cs.replace(/,/g, ' ')}"` : ''}`
      : `cx="${fmt(cx, 4)}" cy="${fmt(cy, 4)}" rx="${fmt(w / 2, 4)}" ry="${fmt(h / 2, 4)}"`;
  const tag = kind === 'rect' ? 'rect' : 'ellipse';
  // Only when the points still are that shape (not reshaped point by point since).
  const plain = parseSvg(`<svg><${tag} ${geo} /></svg>`).shapes[0];
  const sizes =
    // (A turned path's points are kept to three decimals, so its size can be a little off.)
    Math.abs(b[2] - b[0] - w) < 5e-3 && Math.abs(b[3] - b[1] - h) < 5e-3;
  const d = attr(n, 'd') ?? '';
  const same = sizes && (countSegs(shapeToPathData(plain) ?? '') === countSegs(d) || (tag === 'ellipse' && isOval(d, [cx, cy], w / 2, h / 2)));
  const markup = source.slice(n.start, n.end);
  if (!same) return setAttrsOn(source, [id], { [BOX_ATTR]: null });
  const rest = markup
    .replace(/^<path\b/, `<${tag}`)
    .replace(/\sd="[^"]*"/, ` ${geo}`)
    .replace(new RegExp(`\\s${BOX_ATTR}="[^"]*"`), '');
  return applyEdits(source, [{ start: n.start, end: n.end, text: rest }]);
}

/** A turned arc back at 0°: the circle with its arc again, placed so its outline is where the path's is. */
function unturnedArc(source: string, n: SvgNode, b: Box, kept: string, [start, sweep, ratio]: number[]): string {
  const [w, h] = kept.split(' ').slice(1).map(Number);
  const probe = shapeBounds(parseSvg(`<svg><path d="${arcPath(0, 0, w / 2, h / 2, { start, sweep, ratio })}" /></svg>`).shapes[0]);
  const same =
    !!probe && Math.abs(probe[2] - probe[0] - (b[2] - b[0])) < 0.01 * Math.max(1, w) && Math.abs(probe[3] - probe[1] - (b[3] - b[1])) < 0.01 * Math.max(1, h);
  if (!probe || !same) return setAttrsOn(source, [n.id], { [BOX_ATTR]: null });
  const geo = `cx="${fmt(b[0] - probe[0], 4)}" cy="${fmt(b[1] - probe[1], 4)}" rx="${fmt(w / 2, 4)}" ry="${fmt(h / 2, 4)}" ${ARC_ATTR}="${start} ${sweep} ${ratio}"`;
  const text = source
    .slice(n.start, n.end)
    .replace(/^<path\b/, '<ellipse')
    .replace(/\sd="[^"]*"/, ` ${geo}`)
    .replace(new RegExp(`\\s${BOX_ATTR}="[^"]*"`), '');
  return applyEdits(source, [{ start: n.start, end: n.end, text }]);
}

const num = (n: SvgNode, k: string) => parseFloat(attr(n, k) ?? '0') || 0;
const countSegs = (d: string) => parsePath(d).length;
/** Four curves that lie on an oval: what a circle or an ellipse is drawn as once it's turned. */
function isOval(d: string, [cx, cy]: Point, rx: number, ry: number): boolean {
  const segs = parsePath(d);
  const curves = segs.filter((s) => s.cmd === 'C');
  if (curves.length !== 4 || segs.length !== 6 || segs[0].cmd !== 'M' || segs[5].cmd !== 'Z') return false;
  const on = ([x, y]: Point) => Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) < 0.01;
  let from = segs[0].end!;
  return curves.every((s) => {
    const [a, b, c, e] = [from, s.c1!, s.c2!, s.end!];
    from = e;
    return on(e) && on([(a[0] + 3 * b[0] + 3 * c[0] + e[0]) / 8, (a[1] + 3 * b[1] + 3 * c[1] + e[1]) / 8]);
  });
}

/** The icon's exported size in pixels (its width/height, else its viewBox), for placing it on the canvas. */
export function iconSize(source: string): { w: number; h: number } {
  // (A big drawing isn't read through for it: its opening tag says it.)
  const tag = source.length > 20_000 ? /^\s*<svg\b(?:[^<>"']|"[^"<]*"|'[^'<]*')*>/.exec(source)?.[0] : undefined;
  const doc = parseSvg(tag && !tag.endsWith('/>') ? `${tag}</svg>` : source);
  const [, , vw, vh] = viewBoxOf(doc);
  const w = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw || 24;
  const h = (doc.root && parseFloat(attr(doc.root, 'height') ?? '')) || (vw ? (w * vh) / vw : w);
  return { w, h };
}

/* --------------------------------------------------- order and groups */

/** Chosen elements with no chosen ancestor (moving a group moves what's inside). */
export function outermost(doc: SvgDoc, ids: number[]): SvgNode[] {
  const chosen = new Set(ids);
  return [...chosen]
    .sort((a, b) => a - b)
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => {
      if (!n || n.parent === null) return false;
      for (let p: number | null = n.parent; p !== null; p = doc.nodes[p].parent) if (chosen.has(p)) return false;
      return true;
    });
}

/** Finds, in a changed source, the shapes that were written as `markups` (by their exact text), for reselecting. */
export function shapesByMarkup(source: string, markups: string[]): number[] {
  const doc = parseSvg(source);
  const used = new Set<number>();
  const out: number[] = [];
  for (const m of markups) {
    const hit = doc.nodes.find((n) => !used.has(n.id) && source.slice(n.start, n.end) === m);
    if (!hit) continue;
    used.add(hit.id);
    const inside = hit.tag === 'g' ? doc.shapes.filter((s) => s.start >= hit.start && s.end <= hit.end).map((s) => s.id) : [hit.id];
    out.push(...inside);
  }
  return out.filter((id) => doc.shapes.some((s) => s.id === id));
}

export type LayerOrder = 'forward' | 'backward' | 'front' | 'back';

/**
 * Bring forward / send backward / to front / to back, like Figma's ⌘] ⌘[ ⌥⌘] ⌥⌘[.
 * Later in the file draws on top. Elements move among their own siblings.
 */
export function reorderNodes(source: string, ids: number[], order: LayerOrder): EditResult {
  const doc = parseSvg(source);
  const nodes = outermost(doc, ids);
  if (!nodes.length) return { source };
  const chosen = new Set(nodes.map((n) => n.id));
  const markups = nodes.map((n) => source.slice(n.start, n.end));
  const edits: TextEdit[] = [];
  for (const parentId of new Set(nodes.map((n) => n.parent!))) {
    const kids = doc.nodes[parentId].children;
    let next = [...kids];
    if (order === 'front') next = [...kids.filter((k) => !chosen.has(k)), ...kids.filter((k) => chosen.has(k))];
    else if (order === 'back') next = [...kids.filter((k) => chosen.has(k)), ...kids.filter((k) => !chosen.has(k))];
    else if (order === 'forward') {
      for (let i = next.length - 2; i >= 0; i--) if (chosen.has(next[i]) && !chosen.has(next[i + 1])) [next[i], next[i + 1]] = [next[i + 1], next[i]];
    } else {
      for (let i = 1; i < next.length; i++) if (chosen.has(next[i]) && !chosen.has(next[i - 1])) [next[i], next[i - 1]] = [next[i - 1], next[i]];
    }
    if (next.every((k, i) => k === kids[i])) continue;
    const first = doc.nodes[kids[0]];
    const last = doc.nodes[kids[kids.length - 1]];
    const sep = `\n${indentOf(source, first)}`;
    edits.push({ start: first.start, end: last.end, text: next.map((k) => source.slice(doc.nodes[k].start, doc.nodes[k].end)).join(sep) });
  }
  if (!edits.length) return { source, select: ids };
  const out = applyEdits(source, edits);
  return { source: out, select: shapesByMarkup(out, markups) };
}

/** ⌘G: wraps the elements in a group, where the topmost of them was (like Figma). */
export function groupNodes(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  // A group picked whole goes in as one layer, like Figma (not its shapes one by one).
  const nodes = pickedLayers(doc, ids);
  if (!nodes.length) return { source };
  const top = nodes[nodes.length - 1];
  const indent = indentOf(source, top);
  const inner = nodes.map((n) => `${indent}  ${source.slice(n.start, n.end)}`).join('\n');
  const group = `<g>\n${inner}\n${indent}</g>`;
  const edits: TextEdit[] = nodes.slice(0, -1).map((n) => removeNodeEdit(source, n));
  edits.push({ start: top.start, end: top.end, text: group });
  const out = applyEdits(source, edits);
  return { source: out, select: shapesByMarkup(out, [group]) };
}

/** Settings a group passes down to what's inside it. */
const GROUP_PASSES = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'fill-rule', 'clip-rule', 'opacity'];

/**
 * ⇧⌘G: removes the groups the selection is in (or the selected groups), keeping how everything looks: the group's
 * colours, stroke and transform move onto its children.
 */
export function ungroupNodes(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  const groups = new Map<number, SvgNode>();
  for (const id of ids) {
    const n = doc.nodes[id];
    if (!n) continue;
    if (n.tag === 'g') groups.set(n.id, n);
    else if (n.parent !== null && doc.nodes[n.parent].tag === 'g') groups.set(n.parent, doc.nodes[n.parent]);
  }
  // Only the outermost groups (an inner one goes with its parent's contents).
  const list = outermost(doc, [...groups.keys()]).filter((g) => g.tag === 'g');
  if (!list.length) return { source, select: ids };
  const markups: string[] = [];
  const edits: TextEdit[] = list.map((g) => {
    const indent = indentOf(source, g);
    const transform = attr(g, 'transform');
    const kids = g.children.map((k) => doc.nodes[k]);
    const parts = kids.map((k) => {
      let m = source.slice(k.start, k.end);
      const add: string[] = [];
      for (const name of GROUP_PASSES) {
        const v = attr(g, name);
        if (v !== undefined && attr(k, name) === undefined) add.push(`${name}="${escapeAttr(v)}"`);
      }
      if (transform) {
        const own = attr(k, 'transform');
        if (own !== undefined) {
          const ta = k.attrs.find((a) => a.name === 'transform')!;
          m = `${m.slice(0, ta.valueStart - k.start)}${escapeAttr(`${transform} ${own}`)}${m.slice(ta.valueEnd - k.start)}`;
        } else add.push(`transform="${escapeAttr(transform)}"`);
      }
      if (add.length) m = `${m.slice(0, k.nameEnd - k.start)} ${add.join(' ')}${m.slice(k.nameEnd - k.start)}`;
      markups.push(m);
      return m;
    });
    return { start: g.start, end: g.end, text: parts.join(`\n${indent}`) };
  });
  const out = applyEdits(source, edits);
  return { source: out, select: shapesByMarkup(out, markups) };
}

export type DropPlace = 'before' | 'after' | 'inside';

/**
 * Drag in the Layers panel: moves elements next to another one (`before` = drawn under it, `after` = drawn over it)
 * or into a group, on top of what's already there.
 */
export function moveNodesTo(source: string, ids: number[], targetId: number, place: DropPlace): EditResult {
  const doc = parseSvg(source);
  // A group picked whole moves as one layer, like Figma.
  const nodes = pickedLayers(doc, ids);
  const target = doc.nodes[targetId];
  if (!nodes.length || !target || target.parent === null) return { source, select: ids };
  // Not onto or into itself.
  const moving = new Set(nodes.map((n) => n.id));
  const targetLine = new Set<number>();
  for (let cur: number | null = target.id; cur !== null; cur = doc.nodes[cur].parent) {
    if (moving.has(cur)) return { source, select: ids };
    targetLine.add(cur);
  }
  // A plain group left with nothing in it goes too, like Figma's (not one the target sits in).
  const emptied = new Set<number>();
  for (const n of nodes) {
    for (let p = n.parent; p !== null; p = doc.nodes[p].parent) {
      const g = doc.nodes[p];
      if (g.parent === null || g.tag !== 'g' || targetLine.has(p) || !g.children.every((c) => moving.has(c) || emptied.has(c))) break;
      emptied.add(p);
    }
  }
  const tops = [
    ...new Set(
      nodes.map((n) => {
        let top = n;
        while (top.parent !== null && emptied.has(top.parent)) top = doc.nodes[top.parent];
        return top;
      }),
    ),
  ];
  let at: number;
  let indent: string;
  let before: boolean;
  if (place === 'inside') {
    if (target.tag !== 'g' || !target.children.length) return { source, select: ids };
    const last = doc.nodes[target.children[target.children.length - 1]];
    at = last.end;
    indent = indentOf(source, last);
    before = false;
  } else {
    at = place === 'before' ? target.start : target.end;
    indent = indentOf(source, target);
    before = place === 'before';
  }
  const markups = nodes.map((n) => source.slice(n.start, n.end));
  const removals = tops.map((n) => removeNodeEdit(source, n));
  if (removals.some((r) => at > r.start && at < r.end)) return { source, select: ids };
  const block = markups.join(`\n${indent}`);
  const insert = { start: at, end: at, text: before ? `${block}\n${indent}` : `\n${indent}${block}` };
  const out = applyEdits(source, [...removals, insert]);
  return { source: out, select: shapesByMarkup(out, markups) };
}

/** Lock or unlock elements (⇧⌘L in Figma). */
export function setLocked(source: string, ids: number[], locked: boolean): string {
  return setAttrsOn(source, ids, { [LOCK_ATTR]: locked ? 'true' : null });
}

/**
 * Pasted copies whose name another layer already has get the next free number ("Circle 1" → "Circle 2"), so a copy
 * placed before its original (Paste in back) doesn't take the original's name, like Figma.
 */
export function renameCopies(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const mine = new Set(ids);
  const names = doc.nodes.filter((n) => !mine.has(n.id)).map((n) => attr(n, NAME_ATTR));
  const taken = new Set(names.filter(Boolean));
  const edits: TextEdit[] = [];
  for (const id of ids) {
    const n = doc.nodes[id];
    const name = n && attr(n, NAME_ATTR);
    if (!n || !name || !taken.has(name)) continue;
    const base = /^(.*) \d+$/.exec(name)?.[1] ?? name;
    let k = 1;
    for (const t of taken) {
      const m = t && new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (\\d+)$`).exec(t);
      if (m) k = Math.max(k, Number(m[1]) + 1);
    }
    const next = `${base} ${k}`;
    taken.add(next);
    edits.push(setAttrEdit(n, NAME_ATTR, next));
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/**
 * Distribute spacing, like Figma's: the picked layers (a group counts as one) keep the outer two where they are and
 * get equal gaps between them, across ('h') or down ('v').
 */
export function distributeNodes(source: string, ids: number[], axis: 'h' | 'v'): string {
  const doc = parseSvg(source);
  const items = layerItems(doc, ids);
  if (items.length < 3) return source;
  const [lo, hi] = axis === 'h' ? [0, 2] : [1, 3];
  items.sort((a, b) => a.box[lo] - b.box[lo]);
  const first = items[0].box[lo];
  const last = Math.max(...items.map((it) => it.box[hi]));
  const sizes = items.reduce((sum, it) => sum + (it.box[hi] - it.box[lo]), 0);
  const gap = (last - first - sizes) / (items.length - 1);
  let out = source;
  let at = first;
  for (const it of items) {
    const d = +(at - it.box[lo]).toFixed(4);
    // Only attributes change, so every id stays put for the next one.
    if (d) out = translateNodes(out, it.all, axis === 'h' ? d : 0, axis === 'v' ? d : 0);
    at += it.box[hi] - it.box[lo] + gap;
  }
  return out;
}

/** Tidy up (⌃⌥T), like Figma's: the picked layers of an artboard go into even rows and columns, a shared gap apart. */
export function tidyNodes(source: string, ids: number[], step = 1): string {
  const items = layerItems(parseSvg(source), ids);
  // Laid out in steps of the pixel grid, so the gap is a whole number of pixels.
  const boxes = items.map((it, i) => ({
    id: String(i),
    x: it.box[0] / step,
    y: it.box[1] / step,
    w: (it.box[2] - it.box[0]) / step,
    h: (it.box[3] - it.box[1]) / step,
  }));
  let out = source;
  for (const m of tidyFrames(boxes)) {
    const it = items[Number(m.id)];
    const [dx, dy] = [+(m.x * step - it.box[0]).toFixed(4), +(m.y * step - it.box[1]).toFixed(4)];
    if (dx || dy) out = translateNodes(out, it.all, dx, dy);
  }
  return out;
}

/**
 * Adds an image layer (Figma's placed image) on top: the picture `href` (embedded data) in the box x, y, w, h,
 * filling it like Figma's Fill (cropped to the box when the box is resized to another shape).
 */
export function addImageLayer(source: string, href: string, box: [number, number, number, number], name?: string): EditResult {
  const doc = parseSvg(source);
  const [x, y, w, h] = box;
  const label = name ? ` data-name="${escapeAttr(name.slice(0, 80))}"` : '';
  const markup = `<image href="${href}" x="${fmt(x, 3)}" y="${fmt(y, 3)}" width="${fmt(w, 3)}" height="${fmt(h, 3)}" preserveAspectRatio="xMidYMid slice"${label} />`;
  const edit = appendToRootEdit(doc, markup);
  if (!edit) return { source };
  const next = applyEdits(source, [edit]);
  const after = parseSvg(next);
  const id = after.root?.children[after.root.children.length - 1];
  return { source: next, select: id === undefined ? [] : [id] };
}
