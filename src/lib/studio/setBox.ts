import { slotsOf } from './instanceEdits';
import { spacingOf } from './spacing';
import { hugFree, rotateNodes, selectionBounds, shapesWithin, translateNodes } from './edit';
import { fmt } from './pathData';
import { applyEdits, attr, nameOf, parseSvg, removeAttrEdit, setAttrEdit, viewBoxOf, type SvgNode, type TextEdit } from './svgDoc';
import { INSTANCE_ATTR, instanceOf, mastersOf, newComponentKey, pasteAsInstances, SYMBOL_ATTR } from './symbols';
import { parseTransform } from './transform';
import { SET_ATTR, SET_BOX, SET_NAME, VARIANT_ATTR, SET_LOOK, SET_NOTES, TURN_ATTR } from './variantNotes';
import { cleanValue, parseValues, valuesName, writeValues, type Values, type SetLook } from './variants';

/**
 * A component set as a place on the canvas, like Figma's dashed box: it has a size of its own, a variant dragged out of
 * it becomes a component by itself, and a component dragged into it becomes a variant.
 *
 * The box is a note on every variant (see SET_BOX). Variants that are free layers sit on the open canvas (`home` '',
 * canvas pixels); the others in an artboard (`home` its id, its own units).
 */
export type Rect = [number, number, number, number];
export type SetFrame = { id: string; x: number; y: number; free?: boolean; source: string };
export type SetMain = {
  key: string;
  frame: string;
  node: number;
  ids: number[];
  rect: Rect;
  page: Rect;
  /** Its box on the canvas as if its set weren't turned. */ flat: Rect;
  values: Values;
};
export type SetPlace = {
  /** Its own fill, stroke, opacity… */
  look?: SetLook;
  /** How far it's turned, in degrees, round the middle of its box (which is kept upright). */
  angle: number;
  key: string;
  name: string;
  home: string;
  rect: Rect;
  page: Rect;
  stored: boolean;
  mains: SetMain[];
  toPage: (r: Rect) => Rect;
  fromPage: (r: Rect) => Rect;
};

/** Figma's 20 pixels round the variants; less round small ones, so an icon's set isn't mostly margin. */
export function boxAround(rects: Rect[]): Rect {
  const all: Rect = [
    Math.min(...rects.map((r) => r[0])),
    Math.min(...rects.map((r) => r[1])),
    Math.max(...rects.map((r) => r[2])),
    Math.max(...rects.map((r) => r[3])),
  ];
  const room = Math.min(20, 0.2 * Math.max(...rects.map((r) => Math.min(r[2] - r[0], r[3] - r[1]))));
  const pad = room > 2 ? Math.round(room) : room;
  return [all[0] - pad, all[1] - pad, all[2] + pad, all[3] + pad];
}

const readBox = (n: SvgNode): Rect | null => {
  const v = (attr(n, SET_BOX) ?? '').split(' ').map(Number);
  return v.length === 4 && v.every(Number.isFinite) && v[2] > 0 && v[3] > 0 ? [v[0], v[1], v[0] + v[2], v[1] + v[3]] : null;
};
const writeBox = (r: Rect) => [r[0], r[1], r[2] - r[0], r[3] - r[1]].map((v) => fmt(v)).join(' ');
const inside = (r: Rect, [x, y]: [number, number]) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];

/** A point turned round another one. */
export function turnPoint([x, y]: readonly [number, number], deg: number, [cx, cy]: readonly [number, number]): [number, number] {
  if (!deg) return [x, y];
  const a = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
}
export const middle = (r: Rect): [number, number] => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
/** A turned set's box after an edit in its own straight frame: it turns round its own middle from now on, and nothing jumps. */
export function keepTurn(s: SetPlace, next: Rect): Rect {
  const c = turnPoint(middle(next), s.angle, middle(s.page));
  const [w, h] = [(next[2] - next[0]) / 2, (next[3] - next[1]) / 2];
  return s.fromPage([c[0] - w, c[1] - h, c[0] + w, c[1] + h]);
}
const flatCache = new Map<string, Rect | null>();
/** A variant's size and place turned back round 0,0. */
function flatBox(source: string, n: SvgNode, angle: number): Rect | null {
  const text = source.slice(n.start, n.end);
  const key = `${angle} ${text}`;
  let out = flatCache.get(key);
  if (out === undefined) {
    const alone = `<svg>${text}</svg>`;
    const d = parseSvg(alone);
    const ids = shapesWithin(d, d.nodes[d.root!.children[0]]);
    const b = selectionBounds(parseSvg(rotateNodes(alone, ids, -angle, [0, 0])), ids);
    out = b ? [b[0], b[1], b[2], b[3]] : null;
    if (flatCache.size > 400) flatCache.clear();
    flatCache.set(key, out);
  }
  return out;
}

/** Every component set on the page, with where it is. */
/** `moved`: a set picked as one, whose box goes with its variants (see boxOffset) before that's written down. */
export function setPlaces(frames: SetFrame[], moved?: { key: string; home: string; off: [number, number] } | null): SetPlace[] {
  const out = new Map<string, SetPlace>();
  for (const f of frames) {
    if (!f.source.includes(`${SET_ATTR}="`)) continue;
    const d = parseSvg(f.source);
    const [vx, vy, vw] = viewBoxOf(d);
    const u = (Number.parseFloat(attr(d.root!, 'width') ?? '') || vw) / vw;
    const toPage = (r: Rect): Rect => [f.x + (r[0] - vx) * u, f.y + (r[1] - vy) * u, f.x + (r[2] - vx) * u, f.y + (r[3] - vy) * u];
    // A loose set's box is in canvas pixels already.
    const same = (r: Rect) => r;
    const fromPage = (r: Rect): Rect => [vx + (r[0] - f.x) / u, vy + (r[1] - f.y) / u, vx + (r[2] - f.x) / u, vy + (r[3] - f.y) / u];
    for (const n of d.nodes) {
      const [set, key] = [attr(n, SET_ATTR), attr(n, SYMBOL_ATTR)];
      const ids = set && key ? shapesWithin(d, n) : [];
      const b = ids.length ? selectionBounds(d, ids) : null;
      if (!set || !key || !b) continue;
      const home = f.free ? '' : f.id;
      const local: Rect = [b[0], b[1], b[2], b[3]];
      const id = `${home} ${set}`;
      const stored = readBox(n);
      const at = out.get(id) ?? {
        key: set,
        name: nameOf(n, SET_NAME) ?? 'Component',
        angle: 0,
        home,
        rect: [0, 0, 0, 0],
        page: [0, 0, 0, 0],
        stored: true,
        mains: [],
        toPage: f.free ? same : toPage,
        fromPage: f.free ? same : fromPage,
      };
      out.set(id, at);
      at.mains.push({
        key,
        frame: f.id,
        node: n.id,
        ids,
        rect: f.free ? toPage(local) : local,
        page: toPage(local),
        flat: toPage(local),
        values: parseValues(attr(n, VARIANT_ATTR)),
      });
      const look = attr(n, SET_LOOK);
      if (look) at.look ??= parseValues(look) as SetLook;
      if (!stored) at.stored = false;
      else if (at.mains.length === 1 || at.rect[2] === at.rect[0]) at.rect = stored;
    }
  }
  return [...out.values()].map((s) => {
    let rect = s.rect[2] > s.rect[0] ? s.rect : boxAround(s.mains.map((m) => m.rect));
    if (moved?.key === s.key && moved.home === s.home) {
      const b = boundsOf(s);
      const [x, y] = [b[0] + moved.off[0], b[1] + moved.off[1]];
      rect = [x, y, x + rect[2] - rect[0], y + rect[3] - rect[1]];
    }
    const page = s.toPage(rect);
    const angle = Number(s.look?.angle ?? 0) || 0;
    if (!angle) return { ...s, rect, page };
    const c = middle(page);
    const mains = s.mains.map((m) => {
      const f = frames.find((x) => x.id === m.frame)!;
      const d = parseSvg(f.source);
      const b = flatBox(f.source, d.nodes[m.node], angle);
      if (!b) return m;
      const [vx, vy, vw] = viewBoxOf(d);
      const u = (Number.parseFloat(attr(d.root!, 'width') ?? '') || vw) / vw;
      // Its middle on the canvas, turned back round the set's.
      const at = turnPoint(middle(b), angle, [0, 0]);
      const [x, y] = turnPoint([f.x + (at[0] - vx) * u, f.y + (at[1] - vy) * u], -angle, c);
      const [w, h] = [((b[2] - b[0]) * u) / 2, ((b[3] - b[1]) * u) / 2];
      return { ...m, flat: [x - w, y - h, x + w, y + h] as Rect };
    });
    return { ...s, angle, rect, page, mains };
  });
}

/** Changes the notes on main components: `change` gives a main's attributes (null takes one off), or null to leave it. */
function noteMains<F extends SetFrame>(frames: F[], change: (key: string, f: F, n: SvgNode) => Record<string, string | null> | null): F[] {
  let any = false;
  const next = frames.map((f) => {
    if (!f.source.includes(`${SYMBOL_ATTR}="`)) return f;
    const edits: TextEdit[] = [];
    for (const n of parseSvg(f.source).nodes) {
      const key = attr(n, SYMBOL_ATTR);
      const to = key ? change(key, f, n) : null;
      for (const [k, v] of Object.entries(to ?? {})) {
        if ((v ?? undefined) === attr(n, k)) continue;
        const e = v === null ? removeAttrEdit(f.source, n, k) : setAttrEdit(n, k, v);
        if (e) edits.push(e);
      }
    }
    if (!edits.length) return f;
    any = true;
    return { ...f, source: applyEdits(f.source, edits) };
  });
  return any ? next : frames;
}

/** Gives a set this box. */
export const setSetBox = <F extends SetFrame>(frames: F[], set: string, home: string, rect: Rect): F[] =>
  noteMains(frames, (_, f, n) => (attr(n, SET_ATTR) === set && (f.free ? '' : f.id) === home ? { [SET_BOX]: writeBox(rect) } : null));

/** Sets from before they had a box of their own get one, round where their variants are now. */
export function keepBoxes<F extends SetFrame>(frames: F[]): F[] {
  let out = frames;
  for (const s of setPlaces(frames)) if (!s.stored) out = setSetBox(out, s.key, s.home, s.rect);
  return out;
}

/** The set grows to hold all its variants with the usual room (one was added), like Figma's. */
export function growBox<F extends SetFrame>(frames: F[], set: string): F[] {
  let out = frames;
  for (const s of setPlaces(frames)) {
    if (s.key !== set) continue;
    const [box, need] = s.angle ? [s.page, boxAround(s.mains.map((m) => m.flat))] : [s.rect, boxAround(s.mains.map((m) => m.rect))];
    const grown: Rect = [Math.min(box[0], need[0]), Math.min(box[1], need[1]), Math.max(box[2], need[2]), Math.max(box[3], need[3])];
    const rect = s.angle ? keepTurn(s, grown) : grown;
    out = setSetBox(out, set, s.home, rect);
  }
  return out;
}

/** The set whose box is under a point of the canvas, the front one first. */
export const setAt = (places: SetPlace[], at: [number, number]): SetPlace | null =>
  [...places].reverse().find((s) => !s.home && holds(s, at)) ?? [...places].reverse().find((s) => holds(s, at)) ?? null;
/** Whether a point of the canvas is in the set's box, turned or not. */
const holds = (s: SetPlace, at: [number, number]) => inside(s.page, turnPoint(at, -s.angle, middle(s.page)));

/** What a component is called once it's out of its set: "Component 1/Rectangle 2", like Figma. */
export const nameOutside = (set: string, values: Values) => [set, ...Object.values(values)].join('/');

/** The values a component gets in a set it joins: from its name ("Set/Small/On"), the rest like the set's first variant. */
function valuesIn(set: SetPlace, name: string, own: Values): Values {
  const like = set.mains[0]?.values ?? {};
  const props = Object.keys(like);
  if (!props.length) return { 'Property 1': cleanValue(name) || 'Default' };
  const all = name.split('/').map(cleanValue).filter(Boolean);
  const parts = all.length > 1 && all[0] === cleanValue(set.name) ? all.slice(1) : all;
  if (props.length === 1) return { [props[0]]: own[props[0]] ?? (parts.join(' ') || 'Default') };
  return Object.fromEntries(props.map((p, i) => [p, own[p] ?? parts[i] ?? like[p]]));
}

/**
 * Main components that were just moved: out of their set's box they become components of their own, into another set's box
 * they become its variants. `at`: where on the canvas they were let go; `into`: the set they were put in instead (null:
 * none), for a drag in the Layers list. Gives the same list when nothing changes.
 */
export function rehome<F extends SetFrame>(
  frames: F[],
  moved: Set<string>,
  at: [number, number] | null,
  into?: string | null,
): { frames: F[]; left: string[]; joined: string[] } {
  const places = setPlaces(frames);
  const [left, joined]: string[][] = [[], []];
  const next = noteMains(frames, (key, f, n): Record<string, string | null> | null => {
    if (!moved.has(key)) return null;
    const home = f.free ? '' : f.id;
    const was = attr(n, SET_ATTR);
    const mine = places.filter((s) => s.home === home);
    const host = into !== undefined ? (mine.find((s) => s.key === into) ?? null) : at ? setAt(mine, at) : null;
    if ((host?.key ?? undefined) === was) return null;
    const values = parseValues(attr(n, VARIANT_ATTR));
    const setName = nameOf(n, SET_NAME) ?? 'Component';
    if (host) {
      const own = valuesIn(host, was ? Object.values(values).join('/') : (nameOf(n) ?? 'Component'), was ? values : {});
      joined.push(host.name);
      return {
        [SET_ATTR]: host.key,
        [SET_NAME]: attr2(host.name),
        [VARIANT_ATTR]: writeValues(own),
        [SET_BOX]: writeBox(host.rect),
        [SET_LOOK]: host.look ? writeValues(host.look as Values) || null : null,
        'data-name': valuesName(own),
      };
    }
    const name = nameOutside(setName, values);
    left.push(name);
    return { ...(Object.fromEntries(SET_NOTES.map((k) => [k, null])) as Record<string, null>), 'data-name': attr2(name) };
  });
  // Put in by the list it may be anywhere on the canvas: the set grows to hold it.
  const held = into && joined.length ? growBox(next, into) : next;
  return { frames: held === frames ? frames : followNames(frames, held), left, joined };
}
/** The outline round a set's variants. */
export const boundsOf = (s: Pick<SetPlace, 'mains'>): Rect => [
  Math.min(...s.mains.map((m) => m.rect[0])),
  Math.min(...s.mains.map((m) => m.rect[1])),
  Math.max(...s.mains.map((m) => m.rect[2])),
  Math.max(...s.mains.map((m) => m.rect[3])),
];

const attr2 = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** Instances named after their main (nobody renamed them) go by its new name, like Figma's. */
export function followNames<F extends SetFrame>(before: F[], after: F[]): F[] {
  const names = (list: F[]) => new Map(list.flatMap((f) => [...mastersOf(f.source)].map(([key, m]): [string, string] => [key, m.name])));
  const [was, now] = [names(before), names(after)];
  const renamed = new Set([...now].filter(([key, name]) => was.has(key) && was.get(key) !== name).map(([key]) => key));
  if (!renamed.size) return after;
  return after.map((f) => {
    if (!f.source.includes(`${INSTANCE_ATTR}="`)) return f;
    const edits = parseSvg(f.source).nodes.flatMap((n) => {
      const key = attr(n, INSTANCE_ATTR);
      return key && renamed.has(key) && attr(n, 'data-name') === was.get(key) ? [setAttrEdit(n, 'data-name', now.get(key)!)] : [];
    });
    return edits.length ? { ...f, source: applyEdits(f.source, edits) } : f;
  });
}

/** The values of a new variant like `own`: its first one the next free "Variant2". */
export function nextValues(own: Values, taken: Values[]): Values {
  const first = Object.keys(own)[0] ?? 'Property 1';
  const used = taken.map((v) => v[first]);
  let k = 2;
  while (used.includes(`Variant${k}`)) k++;
  return { ...own, [first]: `Variant${k}` };
}

/** A main component's markup as a new variant of the same set. */
export function variantCopy(source: string, key: string, taken: Values[]): string {
  const d = parseSvg(source);
  const n = d.nodes.find((x) => attr(x, SYMBOL_ATTR) === key);
  if (!n) return source;
  const values = nextValues(parseValues(attr(n, VARIANT_ATTR)), taken);
  return applyEdits(source, [
    setAttrEdit(n, SYMBOL_ATTR, newComponentKey()),
    setAttrEdit(n, VARIANT_ATTR, writeValues(values)),
    setAttrEdit(n, 'data-name', valuesName(values)),
  ]);
}

/** An instance dropped in its own main's set (⌥-dragging a variant inside it) becomes another variant there, like Figma's. */
export function instanceToVariant(source: string, ids: number[], taken: Values[]): { source: string; select: number[] } | null {
  const d = parseSvg(source);
  const inst = d.nodes.find((n) => attr(n, INSTANCE_ATTR) !== undefined && shapesWithin(d, n).includes(ids[0]));
  const main = inst && d.nodes.find((n) => attr(n, SYMBOL_ATTR) === attr(inst, INSTANCE_ATTR));
  if (!inst || !main || attr(main, SET_ATTR) === undefined) return null;
  const m = parseTransform(attr(inst, 'transform'));
  const alone = `<svg>${source.slice(main.start, main.end)}</svg>`;
  const copy = variantCopy(alone, attr(main, SYMBOL_ATTR)!, taken).slice(5, -6);
  const key = copy.match(new RegExp(`${SYMBOL_ATTR}="([^"]*)"`))?.[1];
  const next = applyEdits(source, [{ start: inst.start, end: inst.end, text: copy }]);
  const pick = (src: string) => {
    const d2 = parseSvg(src);
    const g = d2.nodes.find((n) => attr(n, SYMBOL_ATTR) === key);
    return g ? shapesWithin(d2, g) : [];
  };
  const moved = translateNodes(next, pick(next), m[4], m[5]);
  return { source: moved, select: pick(moved) };
}

/** Copied artboards or layers that hold a whole set: the copy is a set of its own (its mains have new keys already). */
export function freshSets<F extends SetFrame>(copies: F[]): F[] {
  const keys = new Map<string, string>();
  return noteMains(copies, (_, __, n) => {
    const set = attr(n, SET_ATTR);
    if (set === undefined) return null;
    if (!keys.has(set)) keys.set(set, newComponentKey());
    return { [SET_ATTR]: keys.get(set)! };
  });
}

/** Where a set's box starts from its variants, and how big they are together: how the box follows them when they move as one. */
export const boxOffset = (s: SetPlace): { off: [number, number]; size: [number, number] } => {
  const b = boundsOf(s);
  return { off: [s.rect[0] - b[0], s.rect[1] - b[1]], size: [b[2] - b[0], b[3] - b[1]] };
};

/** The main components picked whole among these shapes, by key. */
export function wholeMains(source: string, ids: number[]): Set<string> {
  if (!source.includes(`${SYMBOL_ATTR}="`)) return new Set();
  const d = parseSvg(source);
  const on = new Set(ids);
  return new Set(
    d.nodes.flatMap((n) => {
      const key = attr(n, SYMBOL_ATTR);
      return key && shapesWithin(d, n).every((id) => on.has(id)) ? [key] : [];
    }),
  );
}

/** The main of the instance these shapes are in. */
export function masterKeyOf(source: string, ids: number[]): string | undefined {
  const d = parseSvg(source);
  const inst = d.nodes.find((n) => attr(n, INSTANCE_ATTR) !== undefined && shapesWithin(d, n).includes(ids[0]));
  return inst && attr(inst, INSTANCE_ATTR);
}

/** A copied layer with its main components as instances of them, like Figma's copies (one is named after its set). */
export function asInstances(source: string): string {
  const masters = mastersOf(source);
  if (!masters.size) return source;
  const out = pasteAsInstances(source, new Set(masters.keys()));
  const d = parseSvg(out);
  const edits = d.nodes.flatMap((n) => {
    const m = masters.get(attr(n, INSTANCE_ATTR) ?? '');
    return m && attr(n, 'data-name') !== m.name ? [setAttrEdit(n, 'data-name', m.name)] : [];
  });
  return edits.length ? applyEdits(out, edits) : out;
}

/** A set carried whole to another place (an artboard, or the open canvas): its box in that place's units. `was`: where it was on the canvas. */
export function moveBoxHome<F extends SetFrame>(frames: F[], set: { key: string; off: [number, number] }, was: SetPlace[], home: string): F[] {
  const [from, to] = [was.find((s) => s.key === set.key), setPlaces(frames).find((s) => s.key === set.key && s.home === home)];
  if (!from || !to) return frames;
  // Its room round the variants stays what it was, in canvas pixels.
  const [a, b] = [boundsOf({ ...from, mains: from.mains.map((m) => ({ ...m, rect: m.page })) }), to.toPage(boundsOf(to))];
  const box = from.page;
  const k = home && from.home ? 1 : (b[2] - b[0]) / (a[2] - a[0] || 1);
  const x = b[0] + from.toPage([boundsOf(from)[0] + set.off[0], 0, 0, 0])[0] - a[0];
  const y = b[1] + from.toPage([0, boundsOf(from)[1] + set.off[1], 0, 0])[1] - a[1];
  return setSetBox(frames, set.key, home, to.fromPage([x, y, x + (box[2] - box[0]) * k, y + (box[3] - box[1]) * k]));
}

/** A copy of a set in its artboard, beside it (or below, when there's no room). */
export function copySet(source: string, s: SetPlace, home: string): { source: string; key: string } {
  const d = parseSvg(source);
  const [vx, , vw] = viewBoxOf(d);
  const [w, h] = [s.rect[2] - s.rect[0], s.rect[3] - s.rect[1]];
  const gap = Math.max(w, h) * 0.1;
  const beside = s.rect[2] + gap + w <= vx + vw;
  const [dx, dy] = beside ? [w + gap, 0] : [0, h + gap];
  const key = newComponentKey();
  const last = Math.max(...s.mains.map((m) => d.nodes[m.node].end));
  const text = s.mains
    .map((m) => source.slice(d.nodes[m.node].start, d.nodes[m.node].end))
    .map((t) => t.replace(`${SYMBOL_ATTR}="`, `${SYMBOL_ATTR}="${newComponentKey()}" data-old="`).replace(/ data-old="[^"]*"/, ''))
    .map((t) => t.replace(`${SET_ATTR}="${s.key}"`, `${SET_ATTR}="${key}"`))
    .join('');
  const next = applyEdits(source, [{ start: last, end: last, text }]);
  const d2 = parseSvg(next);
  const ids = d2.nodes.filter((n) => attr(n, SET_ATTR) === key).flatMap((n) => shapesWithin(d2, n));
  const moved = translateNodes(next, ids, dx, dy);
  const [f] = setSetBox([{ id: home, x: 0, y: 0, source: moved }], key, home, [s.rect[0] + dx, s.rect[1] + dy, s.rect[2] + dx, s.rect[3] + dy]);
  return { source: f.source, key };
}

/** The instance under a point of the canvas, the top one first (`slot`: one of its slots there). */
export function instanceAt(
  frames: SetFrame[],
  at: [number, number],
  skip: string[] = [],
): { frame: string; id: number; slot: string | null; page: Rect | null; local: [number, number] } | null {
  for (const f of [...frames].reverse()) {
    if (skip.includes(f.id) || !f.source.includes(`${INSTANCE_ATTR}="`)) continue;
    const d = parseSvg(f.source);
    const [vx, vy, vw] = viewBoxOf(d);
    const u = (Number.parseFloat(attr(d.root!, 'width') ?? '') || vw) / vw;
    const p: [number, number] = [vx + (at[0] - f.x) / u, vy + (at[1] - f.y) / u];
    const over = (n: SvgNode) => {
      const b = selectionBounds(d, shapesWithin(d, n));
      return !!b && inside([b[0], b[1], b[2], b[3]], p);
    };
    const list = d.nodes.filter(
      (n) => attr(n, INSTANCE_ATTR) !== undefined && instanceOf(d, shapesWithin(d, n)[0] ?? n.id, new Set(shapesWithin(d, n))) === n && over(n),
    );
    if (!list.length) continue;
    // (A slot under the point counts, whichever of them has it.)
    for (const n of [...list].reverse()) {
      const slot = slotsOf(d, n).find((x) => x.empty || over(d.nodes[x.id]));
      const b = slot && selectionBounds(d, shapesWithin(d, slot.empty ? n : d.nodes[slot.id]));
      const page: Rect | null = b ? [f.x + (b[0] - vx) * u, f.y + (b[1] - vy) * u, f.x + (b[2] - vx) * u, f.y + (b[3] - vy) * u] : null;
      if (slot) return { frame: f.id, id: n.id, slot: slot.name, page, local: p };
    }
    return { frame: f.id, id: list[list.length - 1].id, slot: null, page: null, local: p };
  }
  return null;
}

/** Moves a set's variants by so many canvas pixels each, along its own sides when it's turned (its box stays, and grows when they need more room). */
export function shiftVariants<F extends SetFrame>(frames: F[], s: SetPlace, straight: Map<string, [number, number]>): F[] {
  const shifts = s.angle ? new Map([...straight].map(([k, d]) => [k, turnPoint(d, s.angle, [0, 0])] as const)) : straight;
  const u = (s.page[2] - s.page[0]) / (s.rect[2] - s.rect[0]);
  const next = frames.map((f) => {
    const mine = s.mains.filter((m) => m.frame === f.id && shifts.has(m.key));
    if (!mine.length) return f;
    const all = f.free ? parseSvg(f.source).shapes.length : 0;
    if (f.free && mine.length === 1 && mine[0].ids.length === all) {
      // A layer of its own: it moves whole, its units staying canvas pixels.
      const [dx, dy] = shifts.get(mine[0].key)!;
      const [x, y, w, h] = viewBoxOf(parseSvg(f.source));
      const at = f.source.replace(/(<svg\b[^>]*\sviewBox=")[^"]*"/, `$1${x + dx} ${y + dy} ${w} ${h}"`);
      return { ...f, x: f.x + dx, y: f.y + dy, source: translateNodes(at, mine[0].ids, dx, dy) };
    }
    return {
      ...f,
      source: mine.reduce((src, m) => translateNodes(src, m.ids, shifts.get(m.key)![0] / (f.free ? 1 : u), shifts.get(m.key)![1] / (f.free ? 1 : u)), f.source),
    };
  });
  return growBox(next, s.key);
}

/**
 * Turns a set by so many degrees round the middle of its box: its variants turn with it, and keep how far they went, so
 * their instances stay as they are. `redraw` brings a drawing's made parts up to date.
 */
export function turnSet<F extends SetFrame>(frames: F[], s: SetPlace, degrees: number, redraw: (source: string) => string = (x) => x): F[] {
  if (!degrees) return frames;
  const norm = (v: number) => {
    const r = ((((v + 180) % 360) + 360) % 360) - 180;
    return Math.abs(r) < 1e-6 ? 0 : r === -180 ? 180 : r;
  };
  const c = middle(s.page);
  const mine = new Set(s.mains.map((m) => m.key));
  const turned = frames.map((f) => {
    const ids = s.mains.filter((m) => m.frame === f.id).flatMap((m) => m.ids);
    if (!ids.length) return f;
    const [vx, vy, vw] = viewBoxOf(parseSvg(f.source));
    const u = (Number.parseFloat(attr(parseSvg(f.source).root!, 'width') ?? '') || vw) / vw;
    const source = redraw(rotateNodes(f.source, ids, degrees, [vx + (c[0] - f.x) / u, vy + (c[1] - f.y) / u]));
    const fit = f.free ? hugFree(source) : null;
    return fit ? { ...f, x: f.x + fit.dx, y: f.y + fit.dy, source: fit.source } : { ...f, source };
  });
  const angle = norm(s.angle + degrees);
  const look: SetLook = { ...s.look, angle: angle ? fmt(angle, 4) : undefined };
  const text = writeValues(Object.fromEntries(Object.entries(look).filter(([, v]) => v)) as Values);
  return noteMains(turned, (key, _, n) => {
    if (!mine.has(key)) return null;
    const own = norm(Number(attr(n, TURN_ATTR) ?? 0) + degrees);
    return { [SET_LOOK]: text || null, [SET_BOX]: writeBox(s.rect), [TURN_ATTR]: own ? fmt(own, 4) : null };
  });
}

/** A variant just added to a turned set: under the others along the set's own sides, in line with the one it was made from. */
export function placeNew<F extends SetFrame>(frames: F[], set: string, home: string, from: string, made: string): F[] {
  const s = setPlaces(frames).find((x) => x.key === set && x.home === home);
  const [a, b] = [from, made].map((k) => s?.mains.find((m) => m.key === k));
  if (!s?.angle || !a || !b) return frames;
  const rest = s.mains.filter((m) => m !== b);
  const now = spacingOf(
    rest.map((m, i) => ({ ids: [i], box: m.flat })),
    1,
  );
  const usual = Math.min(20, Math.max(a.flat[2] - a.flat[0], a.flat[3] - a.flat[1]) * 0.2);
  const gap = now?.gapY ?? now?.gapX ?? (usual >= 2 ? Math.round(usual) : usual);
  return shiftVariants(frames, s, new Map([[made, [a.flat[0] - b.flat[0], Math.max(...rest.map((m) => m.flat[3])) + gap - b.flat[1]]]]));
}
