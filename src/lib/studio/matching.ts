import { selectionBounds, setSelectionBox, translateNodes, setAttrsOn } from './edit';
import { sameKey, type SameBy } from './warp';
import { appendToRootEdit, applyEdits, attr, parseSvg, SHAPE_TAGS, type SvgDoc } from './svgDoc';

/**
 * Layers picked in several artboards (and loose layers) at once, like Figma's Select matching layers: the open one is
 * edited, and what changed on its picked layers is done to the matching ones in the others.
 */
export type Match = { frame: string; ids: number[] };

/** The layers of another drawing that match a picked one here. */
export function sameIn(source: string, id: number, by: SameBy, other: string): number[] {
  const doc = parseSvg(source);
  const first = doc.nodes[id];
  const want = first && sameKey(doc, by)(first);
  if (!want) return [];
  const there = parseSvg(other);
  const key = sameKey(there, by);
  return there.shapes.filter((n) => SHAPE_TAGS.has(n.tag) && key(n) === want).map((n) => n.id);
}

/** What a layer looks like: these follow when a matching layer changes. (An effect's drawn filter is made again.) */
const LOOKS =
  /^(fill|stroke|opacity|visibility|style|rx|ry|fill-(rule|opacity)|stroke-(width|opacity|linecap|linejoin|miterlimit|dasharray|dashoffset)|data-mvs-(live|side|side-widths|sides|brush|brush-art|smooth|corners|fill-blend|stroke-blend|fill-style|stroke-style|effect-style|[a-z-]+-var))$/;

/** Everything a paint points at (a gradient, a picture, a stack of them), under fresh ids, for another drawing. */
function bring(doc: SvgDoc, source: string, value: string, tail: string): { value: string; defs: string } {
  const defs: string[] = [];
  const seen = new Set<string>();
  const take = (text: string) => {
    for (const m of text.matchAll(/url\(#([\w-]+)\)/g)) {
      if (seen.has(m[1])) continue;
      seen.add(m[1]);
      const n = doc.nodes.find((x) => attr(x, 'id') === m[1]);
      if (!n) continue;
      const own = source.slice(n.start, n.end);
      defs.push(own);
      take(own);
    }
  };
  take(value);
  const swap = (text: string) =>
    [...seen].reduce((t, id) => t.split(`url(#${id})`).join(`url(#${id}${tail})`).split(` id="${id}"`).join(` id="${id}${tail}"`), text);
  return { value: swap(value), defs: swap(defs.join('')) };
}

/** Does to `there` (layers of `other`) what an edit did to the layers `ids` here. The same source back when nothing did. */
export function followEdit(before: string, after: string, ids: number[], other: string, there: number[]): string {
  if (before === after || !ids.length || !there.length) return other;
  const [b, a] = [parseSvg(before), parseSvg(after)];
  if (ids.some((id) => !b.nodes[id] || !a.nodes[id])) return other;
  // (A rectangle made a path, or layers taken out: nothing to follow by.)
  if (ids.some((id) => a.nodes[id].parent !== b.nodes[id].parent)) return other;
  const id = ids[0];
  const [was, now] = [b.nodes[id], a.nodes[id]];
  const names = new Set([...was.attrs, ...now.attrs].map((x) => x.name).filter((k) => LOOKS.test(k)));
  const set: Record<string, string | null> = {};
  let out = other;
  for (const k of names) {
    const v = attr(now, k);
    // A paint can change behind the same id (a gradient's colours).
    const tail = `-m${Math.random().toString(36).slice(2, 7)}`;
    if (v?.includes('url(#') && (k === 'fill' || k === 'stroke')) {
      const [old, fresh] = [bring(b, before, attr(was, k) ?? '', ''), bring(a, after, v, '')];
      if (old.value === fresh.value && old.defs === fresh.defs) continue;
      const moved = bring(a, after, v, tail);
      const edit = appendToRootEdit(parseSvg(out), `<defs>${moved.defs}</defs>`);
      if (edit) out = applyEdits(out, [edit]);
      set[k] = moved.value;
    } else if (v !== attr(was, k)) set[k] = v ?? null;
  }
  const has = (n: number) => !!parseSvg(out).nodes[n];
  if (Object.keys(set).length) out = setAttrsOn(out, there.filter(has), set);
  const [bb, ab] = [selectionBounds(b, ids), selectionBounds(a, ids)];
  if (bb && ab) {
    const [dx, dy, dw, dh] = [ab[0] - bb[0], ab[1] - bb[1], ab[2] - ab[0] - (bb[2] - bb[0]), ab[3] - ab[1] - (bb[3] - bb[1])];
    const moved = (v: number) => Math.abs(v) > 1e-4;
    if (moved(dw) || moved(dh)) {
      for (const t of there) {
        const box = selectionBounds(parseSvg(out), [t]);
        if (!box) continue;
        const size = (v: number, old: number, next: number) => (old > 1e-6 ? (v * next) / old : v);
        const w = size(box[2] - box[0], bb[2] - bb[0], ab[2] - ab[0]);
        const h = size(box[3] - box[1], bb[3] - bb[1], ab[3] - ab[1]);
        out = setSelectionBox(out, [t], { x: box[0] + dx, y: box[1] + dy, w, h });
      }
    } else if (moved(dx) || moved(dy)) out = translateNodes(out, there, dx, dy);
  }
  return out;
}
