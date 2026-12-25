import { POLYGON_DEFAULT, spikyMarkup, STAR_DEFAULT } from './logo';
import { fmt, parsePath, serializePath, splitPathAt, splitSubpaths, type Point } from './pathData';
import { normalizePath, pieceLength, piecesOf, type Piece } from './vector';
import { GEOMETRY_ATTRS, deleteHandle, mapShape, moveHandle, rotateShape, scaleShape, shapeBounds, shapeHandles, shapeToPathData } from './shapes';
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
  parseSvg,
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
  const edits = shapesById(doc, ids).flatMap((n) =>
    attrEdits(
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
  return applyEdits(
    source,
    nodes.flatMap((n) => attrEdits(n, mapShape(n, map, true))),
  );
}

/** Removes elements. A group left with nothing in it goes too (and so on up), like Figma. */
export function deleteNodes(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const gone = new Set(ids.filter((id) => doc.nodes[id] && doc.nodes[id] !== doc.root));
  for (let grew = true; grew;) {
    grew = false;
    for (const id of [...gone]) {
      const parent = doc.nodes[id].parent === null ? null : doc.nodes[doc.nodes[id].parent!];
      if (!parent || parent === doc.root || parent.tag !== 'g' || gone.has(parent.id)) continue;
      if (parent.children.every((c) => gone.has(c))) {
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
  return applyEdits(
    source,
    nodes.map((n) => removeNodeEdit(source, n)),
  );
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

/** Every shape inside a node (the node itself when it's a shape). */
export function shapesWithin(doc: SvgDoc, node: SvgNode): number[] {
  if (SHAPE_TAGS.has(node.tag)) return [node.id];
  return node.children.flatMap((c) => shapesWithin(doc, doc.nodes[c]));
}

/** The groups a shape sits in, outermost first (the icon itself not counted). */
function groupsAbove(doc: SvgDoc, id: number): SvgNode[] {
  const out: SvgNode[] = [];
  for (let p = doc.nodes[id]?.parent; p !== null && p !== undefined; p = doc.nodes[p].parent) {
    if (doc.nodes[p].tag === 'g') out.unshift(doc.nodes[p]);
  }
  return out;
}

const sameSet = (a: number[], b: Set<number>) => a.length === b.size && a.every((x) => b.has(x));

/**
 * The layer the selection stands for: a shape, or a group whose shapes are exactly the ones picked (the outermost
 * such group). Null for a loose mix.
 */
export function selectedLayer(doc: SvgDoc, ids: number[]): SvgNode | null {
  if (!ids.length || !doc.nodes[ids[0]]) return null;
  const set = new Set(ids);
  for (const n of [...groupsAbove(doc, ids[0]), doc.nodes[ids[0]]]) if (sameSet(shapesWithin(doc, n), set)) return n;
  return null;
}

/**
 * What a click on a shape picks, like Figma: its outermost group, or, when you're already inside a group (something
 * in it is picked), the layer at that level: the shape itself or the subgroup holding it.
 */
export function clickPick(doc: SvgDoc, selectionIds: number[], id: number): number[] {
  const levels = [...groupsAbove(doc, id), doc.nodes[id]];
  const cur = selectedLayer(doc, selectionIds);
  let depth = 0;
  if (cur) {
    // The deepest group that holds both what's picked now and the shape clicked.
    const mine = groupsAbove(doc, cur.id);
    for (let k = levels.length - 2; k >= 0; k--) {
      if (mine.includes(levels[k])) {
        depth = k + 1;
        break;
      }
    }
  }
  return shapesWithin(doc, levels[Math.min(depth, levels.length - 1)]);
}

/** Double-click, like Figma: one level deeper towards the shape clicked; null when the shape itself is picked. */
export function drillPick(doc: SvgDoc, selectionIds: number[], id: number): number[] | null {
  const levels = [...groupsAbove(doc, id), doc.nodes[id]];
  const cur = selectedLayer(doc, selectionIds);
  const at = cur ? levels.indexOf(cur) : -1;
  if (at === levels.length - 1) return null;
  if (at >= 0) return shapesWithin(doc, levels[at + 1]);
  return clickPick(doc, selectionIds, id);
}

/** Esc or ⇧Enter, like Figma: up to the group holding the selection; null at the top. */
export function parentPick(doc: SvgDoc, selectionIds: number[]): number[] | null {
  const cur = selectedLayer(doc, selectionIds) ?? (selectionIds.length ? doc.nodes[selectionIds[0]] : null);
  if (!cur) return null;
  const up = groupsAbove(doc, cur.id);
  return up.length ? shapesWithin(doc, up[up.length - 1]) : null;
}

/**
 * Tab / ⇧Tab, like Figma: the next (or previous) layer beside the picked one, in Layers-panel order (top first),
 * at the same level: a group counts as one layer. With nothing picked it starts at the top of the icon.
 */
export function siblingPick(doc: SvgDoc, selectionIds: number[], back: boolean): number[] | null {
  const cur = selectedLayer(doc, selectionIds);
  const parent = cur && cur.parent !== null ? doc.nodes[cur.parent] : doc.root;
  if (!parent) return null;
  const list = parent.children
    .map((id) => doc.nodes[id])
    .filter((n) => SHAPE_TAGS.has(n.tag) || (n.tag === 'g' && shapesWithin(doc, n).length > 0))
    .reverse();
  if (!list.length) return null;
  const at = cur ? list.indexOf(cur) : -1;
  const next = at < 0 ? (back ? list.length - 1 : 0) : (at + (back ? list.length - 1 : 1)) % list.length;
  return shapesWithin(doc, list[next]);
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

export function duplicateNodes(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  const nodes = shapesById(
    doc,
    [...ids].sort((a, b) => a - b),
  );
  const edits = nodes.map((n) => insertAfterEdit(source, n, source.slice(n.start, n.end)));
  return { source: applyEdits(source, edits), select: nodes.map((n, k) => n.id + k + 1) };
}

/** Markup for a path that keeps an element's non-geometry attributes. */
export function pathMarkup(node: SvgNode, d: string): string {
  const rest = cleanAttrs(node).filter(([k]) => k !== 'd' && !GEOMETRY_ATTRS.includes(k));
  // The layer keeps its name when it turns into a path.
  const name = attr(node, NAME_ATTR);
  const attrs = [['d', d], ...rest, ...(name ? [[NAME_ATTR, name]] : [])].map(([k, v]) => `${k}="${escapeAttr(v)}"`).join(' ');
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

export function convertToPath(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const edits = shapesById(doc, ids)
    .filter((n) => n.tag !== 'path')
    .map((n) => ({ start: n.start, end: n.end, text: pathMarkup(n, shapeToPathData(n) ?? '') }));
  return applyEdits(source, edits);
}

/** Pen tool: starts a new path at a point. Returns the new path's id. */
/** A drawn line or shape always starts as a stroke, never a filled shape: whatever the icon doesn't already give it. */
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

export type DrawKind = 'rect' | 'ellipse' | 'line' | 'polygon' | 'star';

/** Rectangle, ellipse (a circle when square) or line tool: a new shape from corner `a` to corner `b`. */
export function addShape(source: string, kind: DrawKind, a: Point, b: Point): EditResult {
  const doc = parseSvg(source);
  const extra = strokeLook(doc);
  const [x1, x2] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [y1, y2] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  const w = x2 - x1;
  const h = y2 - y1;
  let markup: string;
  if (kind === 'polygon' || kind === 'star') markup = spikyMarkup(kind === 'star' ? STAR_DEFAULT : POLYGON_DEFAULT, x1, y1, w, h, extra);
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
 */
export function penBend(source: string, nodeId: number, out: Point): string {
  const doc = parseSvg(source);
  const node = doc.nodes[nodeId];
  if (!node || node.tag !== 'path') return source;
  const segs = parsePath(attr(node, 'd') ?? '');
  const last = segs[segs.length - 1];
  if (!last?.end || last.cmd === 'M' || last.cmd === 'Z') return source;
  const mirror: Point = [2 * last.end[0] - out[0], 2 * last.end[1] - out[1]];
  const from = segs[segs.length - 2]?.end ?? last.end;
  segs[segs.length - 1] = last.cmd === 'C' ? { ...last, c2: mirror } : { cmd: 'C', rel: last.rel, c1: from, c2: mirror, end: last.end };
  return applyEdits(source, [setAttrEdit(node, 'd', serializePath(segs))]);
}

/** Pen tool: closes a path back to its first point. */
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
export function listColors(doc: SvgDoc): ColorUse[] {
  const map = new Map<string, ColorUse>();
  const scope = doc.root ? [doc.root, ...descendants(doc, doc.root)] : [];
  for (const node of scope) {
    for (const name of ['stroke', 'fill'] as const) {
      const value = attr(node, name);
      // Gradients (logos) aren't one colour: they're changed in the Fill section instead.
      if (!value || value === 'none' || value.trim().startsWith('url(')) continue;
      const key = `${name}|${value.toLowerCase()}`;
      const hit = map.get(key);
      if (hit) hit.count++;
      else map.set(key, { attr: name, value, count: 1 });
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
  if (dx || dy)
    for (const n of doc.shapes)
      edits.push(
        ...attrEdits(
          n,
          mapShape(n, (p) => [p[0] + dx, p[1] + dy]),
        ),
      );
  return applyEdits(source, edits);
}

/* ------------------------------------------------------- edit panel */

export type Box = [number, number, number, number]; // x1, y1, x2, y2

/** One box around every selected element. */
export function selectionBounds(doc: SvgDoc, ids: number[]): Box | null {
  const boxes = shapesById(doc, ids)
    .map(shapeBounds)
    .filter((b): b is Box => Boolean(b));
  if (!boxes.length) return null;
  return [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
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

/** Lines elements up with the icon's frame (one element) or with each other (several). */
export function alignNodes(source: string, ids: number[], how: Align, frame: Box): string {
  const doc = parseSvg(source);
  const nodes = shapesById(doc, ids);
  const target = nodes.length > 1 ? (selectionBounds(doc, ids) ?? frame) : frame;
  const edits = nodes.flatMap((n) => {
    const b = shapeBounds(n);
    if (!b) return [];
    let dx = 0;
    let dy = 0;
    if (how === 'left') dx = target[0] - b[0];
    if (how === 'right') dx = target[2] - b[2];
    if (how === 'hcenter') dx = (target[0] + target[2]) / 2 - (b[0] + b[2]) / 2;
    if (how === 'top') dy = target[1] - b[1];
    if (how === 'bottom') dy = target[3] - b[3];
    if (how === 'vcenter') dy = (target[1] + target[3]) / 2 - (b[1] + b[3]) / 2;
    if (!dx && !dy) return [];
    return attrEdits(
      n,
      mapShape(n, (p) => [p[0] + dx, p[1] + dy]),
    );
  });
  return applyEdits(source, edits);
}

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
    out = applyEdits(
      out,
      shapesById(scaled, ids).flatMap((n) => attrEdits(n, scaleShape(n, sx, sy, [box[0], box[1]]))),
    );
  }
  return translateNodes(out, ids, next.x - box[0], next.y - box[1]);
}

/** Turns the selection about its centre. Rects and ellipses become paths for angles off the quarter turns. */
export function rotateNodes(source: string, ids: number[], degrees: number): string {
  if (!degrees) return source;
  let out = source;
  if (degrees % 90 !== 0) {
    const doc = parseSvg(out);
    const awkward = shapesById(doc, ids)
      .filter((n) => n.tag === 'rect' || n.tag === 'ellipse')
      .map((n) => n.id);
    if (awkward.length) out = convertToPath(out, awkward);
  }
  const doc = parseSvg(out);
  const box = selectionBounds(doc, ids);
  if (!box) return out;
  const center: Point = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  return applyEdits(
    out,
    shapesById(doc, ids).flatMap((n) => attrEdits(n, rotateShape(n, degrees, center))),
  );
}

/** The icon's exported size in pixels (its width/height, else its viewBox), for placing it on the canvas. */
export function iconSize(source: string): { w: number; h: number } {
  const doc = parseSvg(source);
  const [, , vw, vh] = viewBoxOf(doc);
  const w = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw || 24;
  const h = (doc.root && parseFloat(attr(doc.root, 'height') ?? '')) || (vw ? (w * vh) / vw : w);
  return { w, h };
}

/* --------------------------------------------------- order and groups */

/** Chosen elements with no chosen ancestor (moving a group moves what's inside). */
function outermost(doc: SvgDoc, ids: number[]): SvgNode[] {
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
  const nodes = outermost(doc, ids);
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
  const nodes = outermost(doc, ids);
  const target = doc.nodes[targetId];
  if (!nodes.length || !target || target.parent === null) return { source, select: ids };
  // Not onto or into itself.
  const moving = new Set(nodes.map((n) => n.id));
  for (let cur: number | null = target.id; cur !== null; cur = doc.nodes[cur].parent) if (moving.has(cur)) return { source, select: ids };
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
  const removals = nodes.map((n) => removeNodeEdit(source, n));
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
