import { groupNodes, selectionBounds, shapesWithin, translateNodes, type EditResult } from './edit';
import { applyEdits, attr, parseSvg, removeAttrEdit, setAttrEdit, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { changedOn, drawnFresh, fillSlots, INSTANCE_ATTR, instanceOf, refreshSymbols, slotsIn, SYMBOL_ATTR, symbolOf, type Masters } from './symbols';
import { SLOT_ATTR, SLOT_OWN, SWAPS_ATTR } from './variantNotes';
import { freeName } from './variants';

/** What can be put back on an instance one by one, like Figma's Reset menu. */
export type ResetKind = 'fill' | 'stroke' | 'effect' | 'text' | 'opacity' | 'visible' | 'size' | 'swap' | 'other';
export const RESET_LABEL: Record<ResetKind, string> = {
  fill: 'Reset fill',
  stroke: 'Reset stroke',
  effect: 'Reset effects',
  text: 'Reset text',
  opacity: 'Reset opacity',
  visible: 'Reset visibility',
  size: 'Reset size and position',
  swap: 'Reset swapped instances',
  other: 'Reset other changes',
};

const kindOf = (name: string, text: boolean): ResetKind => {
  if (/^(fill|data-mvs-(fill|grad|tile|adjust|shader))/.test(name)) return 'fill';
  if (/^(stroke|marker|paint-order|data-mvs-(brush|ink|side|ends|stroke))/.test(name)) return 'stroke';
  if (/^(filter$|data-mvs-(fx|effect))/.test(name)) return 'effect';
  if (/^(opacity|mix-blend-mode|style)$/.test(name)) return 'opacity';
  if (/^(visibility|display)$/.test(name)) return 'visible';
  if (text) return 'text';
  if (/^(d|[xy][12]?|c[xy]|r[xy]?|width|height|points|transform|data-mvs-(radius|corners|smooth|shape|size|rot|sides|ratio|arc))$/.test(name)) return 'size';
  return 'other';
};

/** What the picked layers of an instance have of their own. */
export function changesOn(source: string, ids: number[]): ResetKind[] {
  const doc = parseSvg(source);
  const out = new Set<ResetKind>();
  for (const id of ids) {
    const n = doc.nodes[id];
    if (!instanceOf(doc, id)) continue;
    for (const k of changedOn(n)) out.add(kindOf(k, attr(n, 'data-mvs-text') !== undefined));
  }
  const g = wholeInstance(doc, ids);
  if (g && attr(g, SWAPS_ATTR)) out.add('swap');
  return (Object.keys(RESET_LABEL) as ResetKind[]).filter((k) => out.has(k));
}

function wholeInstance(doc: SvgDoc, ids: number[]): SvgNode | null {
  const g = symbolOf(doc, ids);
  const has = new Set(ids);
  return g && attr(g, INSTANCE_ATTR) !== undefined && shapesWithin(doc, g).every((id) => has.has(id)) ? g : null;
}

/** Puts one kind of change (null: all of them) back to the main's, on the picked layers only. */
export function resetChanges(source: string, ids: number[], kind: ResetKind | null, external?: Masters): string {
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const id of ids) {
    const n = doc.nodes[id];
    if (!instanceOf(doc, id)) continue;
    const names = changedOn(n).filter((k) => kind === null || kindOf(k, attr(n, 'data-mvs-text') !== undefined) === kind);
    const note = names.length ? changedOn.settle(n, names) : null;
    if (note) edits.push(note);
  }
  const g = kind === 'swap' || kind === null ? wholeInstance(doc, ids) : null;
  const swaps = g && removeAttrEdit(source, g, SWAPS_ATTR);
  if (swaps) edits.push(swaps);
  return edits.length ? refreshSymbols(applyEdits(source, edits), external) : source;
}

/* ------------------------------------------------------------- slots */

export type Slot = { id: number; name: string; own: boolean; empty: boolean; prefer: string[] };

/** The slots of a main or an instance (not of the components inside it). */
export function slotsOf(doc: SvgDoc, g: SvgNode): Slot[] {
  return doc.nodes.flatMap((n) => {
    if (n.start <= g.start || n.end > g.end || attr(n, SLOT_ATTR) === undefined) return [];
    for (let p = n.parent; p !== null && p !== g.id; p = doc.nodes[p].parent)
      if (attr(doc.nodes[p], INSTANCE_ATTR) !== undefined || attr(doc.nodes[p], SLOT_ATTR) !== undefined) return [];
    return [
      {
        id: n.id,
        name: attr(n, SLOT_ATTR)!,
        own: attr(n, SLOT_OWN) !== undefined,
        empty: !shapesWithin(doc, n).length,
        prefer: (attr(n, 'data-mvs-prefer') ?? '').split(',').filter(Boolean),
      },
    ];
  });
}

/** The main all of the picked layers are in, when they can become a slot (not all of it, or part of a component in it). */
function slotHome(doc: SvgDoc, ids: number[]): SvgNode | null {
  const main = ids.length ? doc.nodes.find((n) => attr(n, SYMBOL_ATTR) !== undefined && shapesWithin(doc, n).includes(ids[0])) : undefined;
  if (!main) return null;
  const all = shapesWithin(doc, main);
  if (!ids.every((id) => all.includes(id)) || all.every((id) => ids.includes(id))) return null;
  for (const id of ids)
    for (let p: number | null = id; p !== null && p !== main.id; p = doc.nodes[p].parent) {
      if (attr(doc.nodes[p], SLOT_ATTR) !== undefined) return null;
      if (attr(doc.nodes[p], INSTANCE_ATTR) !== undefined && !shapesWithin(doc, doc.nodes[p]).every((s) => ids.includes(s))) return null;
    }
  return main;
}
export const canSlot = (doc: SvgDoc, ids: number[]) => !!slotHome(doc, ids);

/** Convert to slot, like Figma's: a picked group becomes one; other layers are wrapped in a new one. */
export function makeSlot(source: string, ids: number[]): EditResult {
  const doc = parseSvg(source);
  const main = slotHome(doc, ids);
  if (!main) return { source, select: ids };
  const used = slotsOf(doc, main).map((s) => s.name);
  const name = used.includes('Slot') ? freeName('Slot', used, 2) : 'Slot';
  const has = new Set(ids);
  const same = (n: SvgNode, d: SvgDoc, all: Set<number>) => {
    const own = shapesWithin(d, n);
    return own.length === all.size && own.every((id) => all.has(id));
  };
  const plain = (n: SvgNode) =>
    n.tag === 'g' &&
    attr(n, SYMBOL_ATTR) === undefined &&
    attr(n, INSTANCE_ATTR) === undefined &&
    attr(n, 'data-mvs-made') === undefined &&
    attr(n, 'data-mvs-bool') === undefined;
  const group = doc.nodes.find((n) => plain(n) && n.start > main.start && n.end <= main.end && same(n, doc, has));
  if (group) return { source: applyEdits(source, [setAttrEdit(group, SLOT_ATTR, name)]), select: ids };
  const made = groupNodes(source, ids);
  const d = parseSvg(made.source);
  const all = new Set(made.select ?? ids);
  const g = d.nodes.find((n) => plain(n) && same(n, d, all));
  return g
    ? { source: applyEdits(made.source, [setAttrEdit(g, SLOT_ATTR, name), setAttrEdit(g, 'data-name', name)]), select: made.select }
    : { source, select: ids };
}

/** An instance's drawing with its slots changed by `change` (what's in the slot, null when it isn't its own; null back: the main's). */
function editSlot(source: string, inst: number, name: string, change: (inner: string) => string | null, external?: Masters): string {
  const doc = parseSvg(source);
  const g = doc.nodes[inst];
  const made = g?.children.map((c) => doc.nodes[c]).find((c) => attr(c, 'data-mvs-made') !== undefined);
  if (!made || made.selfClosing) return source;
  const inner = source.slice(made.openEnd, made.closeStart);
  const slot = slotsIn(inner).find((s) => s.name === name);
  if (!slot) return source;
  const to = change(slot.inner);
  const main = to === null ? slotsIn(drawnFresh(source, attr(g, INSTANCE_ATTR)!, external) ?? '').find((s) => s.name === name)?.inner : null;
  const next = fillSlots(inner, new Map([[name, to ?? main ?? '']]), to !== null);
  return refreshSymbols(applyEdits(source, [{ start: made.openEnd, end: made.closeStart, text: next }]), external);
}
/** (Its layers are the instance's own from now on: nothing compares them with the main's.) */
const plainLayers = (inner: string) => inner.replace(/ data-mvs-m="[^"]*"/g, '');

/** Adds layers to a slot of an instance, in its middle (`at` null: right where they are). They're picked. */
export function addToSlot(source: string, inst: number, name: string, markup: string, external?: Masters, centre = true): EditResult {
  const doc = parseSvg(source);
  const slot = slotsOf(doc, doc.nodes[inst]).find((s) => s.name === name);
  if (!slot) return { source };
  // (An empty slot: the middle of what its main has there, or of the instance.)
  const main = parseSvg(source).nodes.find((n) => attr(n, SYMBOL_ATTR) === attr(doc.nodes[inst], INSTANCE_ATTR));
  const box =
    selectionBounds(doc, shapesWithin(doc, doc.nodes[slot.id])) ??
    selectionBounds(doc, shapesWithin(doc, doc.nodes[inst])) ??
    (main && selectionBounds(doc, shapesWithin(doc, main)));
  const had = shapesWithin(doc, doc.nodes[slot.id]).length;
  const next = editSlot(source, inst, name, (inner) => plainLayers(inner) + markup, external);
  const d = parseSvg(next);
  const g = slotsOf(d, d.nodes[inst]).find((s) => s.name === name);
  const fresh = g ? shapesWithin(d, d.nodes[g.id]).slice(had) : [];
  const now = fresh.length ? selectionBounds(d, fresh) : null;
  if (!box || !now || !centre) return { source: next, select: fresh };
  return { source: translateNodes(next, fresh, (box[0] + box[2] - now[0] - now[2]) / 2, (box[1] + box[3] - now[1] - now[3]) / 2), select: fresh };
}
/** Delete contents, and Reset slot (the main's layers are back), like Figma's. */
export const emptySlot = (source: string, inst: number, name: string, external?: Masters) => editSlot(source, inst, name, () => '', external);
export const resetSlot = (source: string, inst: number, name: string, external?: Masters) => editSlot(source, inst, name, () => null, external);

/** Before a layer in a slot is deleted: that slot becomes the instance's own (its layers can really go). */
export function ownSlots(source: string, ids: number[]): string {
  if (!source.includes(`${SLOT_ATTR}="`)) return source;
  const doc = parseSvg(source);
  const has = new Set(ids);
  const slots = new Set<number>();
  for (const id of ids) {
    let slot: number | null = null;
    for (let p = doc.nodes[id]?.parent ?? null; p !== null; p = doc.nodes[p].parent) {
      const n = doc.nodes[p];
      if (attr(n, SLOT_ATTR) !== undefined) slot = p;
      if (attr(n, INSTANCE_ATTR) !== undefined && shapesWithin(doc, n).every((s) => has.has(s))) slot = null;
      else if (attr(n, INSTANCE_ATTR) !== undefined && slot !== null && attr(doc.nodes[slot], SLOT_OWN) === undefined) slots.add(slot);
    }
  }
  const edits = [...slots].flatMap((s) => [
    setAttrEdit(doc.nodes[s], SLOT_OWN, '1'),
    ...shapesWithin(doc, doc.nodes[s]).flatMap((id) => removeAttrEdit(source, doc.nodes[id], 'data-mvs-m') ?? []),
  ]);
  return edits.length ? applyEdits(source, edits) : source;
}

/** Renames a slot in a main and its set's other variants (null: it's a plain group again). Run on every artboard. */
export function renameSlot(source: string, mains: string[], from: string, to: string | null): string {
  const name = to?.replace(/["<>&;]/g, '').trim();
  if (name === '' || !source.includes(`${SLOT_ATTR}="`)) return source;
  const doc = parseSvg(source);
  const edits = doc.nodes.flatMap((g) =>
    mains.includes(attr(g, SYMBOL_ATTR) ?? '')
      ? slotsOf(doc, g).flatMap((s) =>
          s.name !== from ? [] : ((name ? setAttrEdit(doc.nodes[s.id], SLOT_ATTR, name) : removeAttrEdit(source, doc.nodes[s.id], SLOT_ATTR)) ?? []),
        )
      : // (Instances keep what's in theirs: they go by the new name too.)
        name && mains.includes(attr(g, INSTANCE_ATTR) ?? '')
        ? slotsOf(doc, g).flatMap((s) => (s.name === from ? [setAttrEdit(doc.nodes[s.id], SLOT_ATTR, name)] : []))
        : [],
  );
  return edits.length ? applyEdits(source, edits) : source;
}
