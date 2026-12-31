'use client';

import { isDivider } from '@/lib/studio/commands';
import type { StudioPage } from '@/lib/studio/files';
import {
  cloneElement,
  Fragment,
  isValidElement,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { pickedLayers, selectedLayer, selectionBounds, shapesWithin, type DropPlace } from '@/lib/studio/edit';
import { outline } from '@/lib/studio/picker';
import { placedTransform } from './renderTree';
import { nameOf, attr, CONTAINER_TAGS, kindLabel, LOCK_ATTR, NAME_ATTR, parseSvg, SHAPE_TAGS, type SvgDoc, type SvgNode } from '@/lib/studio/svgDoc';
import { FRAME_SELECTION, type Selection } from './StudioCanvas';
import { RenameLabel } from './RenameLabel';
import { canvasHoverId, setLayerHover, subscribeLayerHover } from './layerHover';
import { BOOL_OFF_ATTR, boolOf } from '@/lib/studio/boolLive';
import { componentKind } from '@/lib/studio/symbols';
import { SET_ATTR, SET_NAME, VARIANT_ATTR } from '@/lib/studio/variantNotes';
import { variantLabel } from '@/lib/studio/variants';
import { MASKER_ATTR, maskIsOff } from '@/lib/studio/warp';

/**
 * Left panel: the icon's elements as a layer list, top layer first like Figma. Click selects, Shift-click adds to
 * the selection, drag a row to restack it (or into a group), the eye hides and the padlock locks an element.
 */

type Props = {
  doc: SvgDoc;
  name: string;
  /** Every icon in the file, like Figma's frames; the active one shows its layers. */
  frames: { id: string; name: string; free?: boolean; /** One that isn't open: its own SVG, for its rows. */ source?: string }[];
  activeId: string;
  onActivate: (id: string) => void;
  /** Double-click the icon's row to rename it. */
  onRename: (next: string) => void;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  /** `step`: changes with the same one are one undo step (a sweep down the eyes). */
  onToggleVisible: (id: number, visible: boolean, step?: string) => void;
  onToggleLock: (id: number, locked: boolean, step?: string) => void;
  /** A row was dragged: `before` / `after` in drawing order (after = drawn on top), or into a group. */
  /** `set`: the component set it lands in (null: none; undefined: a whole set was dragged, nothing changes). */
  onMoveLayers: (ids: number[], targetId: number, place: DropPlace, set?: string | null) => void;
  /** A row dragged to another artboard: beside or into its layer `target`, or on top of everything in it (null). */
  onMoveAcross?: (from: string, ids: number[], to: string, target: number | null, place: DropPlace, set?: string | null) => void;
  /** An artboard (or free layer) dragged above or below another in the list. */
  onMoveFrame?: (id: string | string[], target: string, above: boolean, set?: string | null) => void;
  /** The component set picked as one (`home`: its artboard, '' on the open canvas). */
  setPick?: { key: string; home: string } | null;
  onPickSet?: (key: string, home: string) => void;
  /** A component set's own row: its name, or every variant hidden, shown, locked or unlocked. */
  onSetChange?: (set: string, change: { name?: string; visible?: boolean; locked?: boolean }) => void;
  /** Tab while renaming: the layer to rename next. */
  onRenameNext?: (id: number) => void;
  /** A double-click on a layer's icon: the view zooms to it. */
  onZoomTo?: () => void;
  /** Icons picked together (Shift-click a row adds or removes one). */
  picked: string[];
  /** Matching layers picked along with the open artboard's, by artboard (see selectMatching). */
  matched?: Map<string, number[]> | null;
  onPickToggle: (id: string) => void;
  /** Shift-click a row, like Figma's layers: every icon from the last one clicked to this one. */
  onPickRange?: (ids: string[]) => void;
  /** Double-click a layer's name (or ⌘R) to rename it. */
  onRenameLayer: (id: number, name: string) => void;
  /** A layer to start renaming now (⌘R); `onRenamingStarted` is called once its name box opens. */
  renaming: number | null;
  onRenamingStarted: () => void;
  /** The placed picture (logos), listed last since it's drawn behind everything; null when there is none. */
  pictureVisible?: boolean | null;
  onTogglePicture?: () => void;
  /** Click the picture's row: nothing is picked, so its settings show on the right. */
  onPickPicture?: () => void;
  pictureSelected?: boolean;
  /** Figma's pages: the list above the layers, the open one, and what a row does. */
  pages?: Pick<StudioPage, 'id' | 'name' | 'frames'>[];
  pageId?: string;
  onOpenPage?: (id: string) => void;
  onAddPage?: () => void;
  /** Folds both side panels away (the top bar's button brings them back). */
  onCollapse?: () => void;
  onRenamePage?: (id: string, name: string) => void;
  /** Right-click on a page's row: its menu (rename, duplicate, delete) at the pointer. */
  onPageMenu?: (id: string, at: { x: number; y: number }) => void;
  /** A page row dragged above another (or to the end, `null`). */
  onMovePage?: (id: string, before: string | null) => void;
  /** A page to start renaming now (from its menu). */
  renamingPage?: string | null;
  onRenamingPageStarted?: () => void;
  /** Figma's Collapse layers (⌥L): each change folds every group. */
  collapseSignal?: number;
};

/** Each layer's name: its lasting name, or "Path 1", "Circle 2"… numbered per kind in document order. */
export function layerNames(doc: SvgDoc): Map<number, string> {
  const counts = new Map<string, number>();
  const names = new Map<number, string>();
  for (const node of doc.nodes) {
    if (!SHAPE_TAGS.has(node.tag) && node.tag !== 'g') continue;
    const kind = node.tag === 'g' ? 'Group' : kindLabel(node.tag);
    const n = (counts.get(kind) ?? 0) + 1;
    counts.set(kind, n);
    // The layer's lasting name when it has one (see nameLayers), so names don't shift when layers are added.
    names.set(node.id, variantLabel(node) ?? (nameOf(node) || `${kind} ${n}`));
  }
  return names;
}

const shapesIn = shapesWithin;

/** Variants that sit together: listed under their set's row, like Figma's. */
type SetItem = { set: string; name: string; ids: number[] };
function bySet(doc: SvgDoc, ids: number[]): (number | SetItem)[] {
  const sets = new Map<string, SetItem>();
  return ids.flatMap((id): (number | SetItem)[] => {
    const n = doc.nodes[id];
    const set = attr(n, SET_ATTR);
    if (set === undefined) return [id];
    const has = sets.get(set);
    if (has) {
      has.ids.push(id);
      return [];
    }
    const item = { set, name: nameOf(n, SET_NAME) ?? 'Component', ids: [id] };
    sets.set(set, item);
    return [item];
  });
}
/** The set a free layer is a variant of, when that's all it holds. */
function soleSet(doc: SvgDoc): string | null {
  if (!doc.root) return null;
  const list = listedLayers(doc, doc.root).filter((id) => doc.nodes[id].tag === 'g' || SHAPE_TAGS.has(doc.nodes[id].tag));
  const set = list.length ? attr(doc.nodes[list[0]], SET_ATTR) : undefined;
  return set !== undefined && list.every((id) => attr(doc.nodes[id], SET_ATTR) === set) ? set : null;
}
/** What folding a layer is kept under. A component, a variant or an instance starts folded, like Figma's: it's kept when it's open instead. */
const foldKey = (n: SvgNode) => (componentKind(n) ? -n.id - 1 : n.id);
const isFolded = (n: SvgNode, folds: Set<number>) => (componentKind(n) ? !folds.has(-n.id - 1) : folds.has(n.id));

function LayersPanelView({
  doc,
  name,
  frames,
  activeId,
  onActivate,
  selection,
  onSelect,
  onToggleVisible,
  onToggleLock,
  onMoveLayers,
  onMoveAcross,
  onMoveFrame,
  onSetChange,
  setPick,
  onPickSet,
  onRenameNext,
  onZoomTo,
  onRename,
  picked,
  matched = null,
  onPickToggle,
  onPickRange,
  onRenameLayer,
  renaming,
  onRenamingStarted,
  pictureVisible = null,
  onTogglePicture,
  onPickPicture,
  pictureSelected = false,
  pages,
  pageId,
  onOpenPage,
  onAddPage,
  onCollapse,
  onRenamePage,
  onPageMenu,
  onMovePage,
  renamingPage = null,
  onRenamingPageStarted,
  collapseSignal = 0,
}: Props) {
  const [pagesOpen, setPagesOpen] = useState(true);
  const [pageDrag, setPageDrag] = useState<{ id: string; over: string | null } | null>(null);
  // The icon row clicked last: where a Shift-click run starts.
  const anchor = useRef<string | null>(null);
  const frameClick = (e: React.MouseEvent, id: string, plain: () => void) => {
    if (e.shiftKey && onPickRange) {
      const from = frames.findIndex((f) => f.id === (anchor.current ?? activeId));
      const to = frames.findIndex((f) => f.id === id);
      if (from >= 0 && to >= 0) return onPickRange(frames.slice(Math.min(from, to), Math.max(from, to) + 1).map((f) => f.id));
    }
    anchor.current = id;
    if (e.shiftKey || e.metaKey || e.ctrlKey) return onPickToggle(id);
    plain();
  };
  /** A row of an artboard or free layer that isn't open was used. */
  const closedRow = (id: string, what: RowAct, ids: number[], node: SvgNode, hidden: boolean, e?: React.MouseEvent) => {
    if (what === 'over') return setLayerHover({ frame: id, ids, open: false });
    if (what === 'out') return setLayerHover(null);
    if (what === 'drag') return q ? undefined : startRowDrag(e as React.PointerEvent, id, [node.id]);
    if (what === 'click' && swallowClick.current) return;
    if (what === 'fold') return toggleFold(foldKey(node), id);
    if (what === 'menu' && picked.includes(id)) return;
    const free = frames.find((f) => f.id === id)?.free;
    if (free && what === 'click' && e && (e.shiftKey || e.metaKey || e.ctrlKey)) return frameClick(e, id, () => {});
    anchor.current = id;
    // It opens first; its layers keep their numbers, so the pick and the change land on the same one.
    onActivate(id);
    onSelect({ ids, layer: node.id, point: null });
    if (what === 'eye') onToggleVisible(node.id, hidden);
    if (what === 'lock') onToggleLock(node.id, attr(node, LOCK_ATTR) !== 'true');
  };
  /** A set's row in an artboard or free layer that isn't open was used. */
  const closedSet = (
    id: string,
    what: RowAct | 'change',
    set: SetItem,
    e?: React.MouseEvent,
    change?: { name?: string; visible?: boolean; locked?: boolean },
  ) => {
    if (what === 'change') return onSetChange?.(set.set, change!);
    if (what === 'fold') return toggleSet(set.set);
    if (what === 'drag') return startRowDrag(e as React.PointerEvent, id, set.ids, false, []);
    if (what === 'click' && swallowClick.current) return;
    if (what === 'menu' && picked.includes(id)) return;
    const f = frames.find((x) => x.id === id);
    if (f?.free && what === 'click' && e && (e.shiftKey || e.metaKey || e.ctrlKey)) return frameClick(e, id, () => {});
    onPickSet?.(set.set, f?.free ? '' : id);
  };
  const activeOn = !!selection.frame || picked.includes(activeId);
  const names = layerNames(doc);
  const root = doc.root;
  // One layer picked inside a group that holds just it: the groups over it have the same shapes, but aren't picked.
  const lone = selection.layer === undefined ? null : selectedLayer(doc, selection.ids, selection.layer);
  const overLone = new Set<number>();
  for (let p = lone?.parent ?? null; p !== null; p = doc.nodes[p].parent) overLone.add(p);
  // An open free layer picked together with others: all of it is picked.
  const allPicked = picked.includes(activeId) && !!frames.find((f) => f.id === activeId)?.free;
  const selected = new Set(allPicked ? doc.shapes.map((n) => n.id) : selection.ids);
  const [query, setQuery] = useState('');
  // Like Figma: the edited icon's layers show under it; its chevron folds them away.
  // It stays as it was when something else is picked, like Figma's.
  const [shown, setShown] = useState<Record<string, boolean>>({});
  if (shown[activeId] === undefined) setShown({ ...shown, [activeId]: true });
  const open = shown[activeId] !== false || !!query.trim();
  const toggleShown = (id: string) => setShown((prev) => ({ ...prev, [id]: !prev[id] }));
  // Groups fold like Figma's: click a group's chevron to hide or show the layers inside it.
  // Kept per artboard and free layer, so opening another one changes nothing in the list.
  const [folds, setFolds] = useState<Record<string, Set<number>>>({});
  const litId = useSyncExternalStore(subscribeLayerHover, canvasHoverId, () => null);
  const folded = folds[activeId] ?? NO_FOLDS;
  /** The component sets folded away, by their key. */
  const [foldedSets, setFoldedSets] = useState<Set<string>>(new Set());
  // ⌥L: every group folds, and the open artboard too, like Figma's Collapse layers (adjusted while rendering, as
  // React suggests for a change that comes in as a prop).
  const [seenCollapse, setSeenCollapse] = useState(collapseSignal);
  if (seenCollapse !== collapseSignal) {
    setSeenCollapse(collapseSignal);
    setShown(Object.fromEntries(frames.map((f) => [f.id, false])));
    setFoldedSets(
      new Set(
        [doc, ...frames.flatMap((f) => (f.source?.includes(SET_ATTR) ? [parseSvg(f.source)] : []))].flatMap((d) =>
          d.nodes.flatMap((n) => attr(n, SET_ATTR) ?? []),
        ),
      ),
    );
    setFolds(
      Object.fromEntries(
        frames.map((f) => [f.id, new Set((f.id === activeId ? doc : parseSvg(f.source ?? '<svg/>')).nodes.filter((n) => n.tag === 'g').map((n) => n.id))]),
      ),
    );
  }
  const toggleSet = (set: string) =>
    setFoldedSets((prev) => {
      const next = new Set(prev);
      if (!next.delete(set)) next.add(set);
      return next;
    });
  const toggleFold = (id: number, frame = activeId) =>
    setFolds((prev) => {
      const next = new Set(prev[frame]);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...prev, [frame]: next };
    });
  /** ⌥-click on a caret: the group and every group inside it fold (when open) or unfold together. */
  const foldAll = (g: SvgNode, open: boolean, frame = activeId) =>
    setFolds((prev) => {
      const next = new Set(prev[frame]);
      const walk = (n: SvgNode) => {
        if (n.tag === 'g' && n.children.length) {
          const key = foldKey(n);
          // (Component rows fold the other way round: in the set means open.)
          const folded = open === !componentKind(n);
          if (folded) next.add(key);
          else next.delete(key);
          n.children.forEach((c) => walk(doc.nodes[c]));
        }
      };
      walk(g);
      return { ...prev, [frame]: next };
    });
  // A pick made on the canvas opens the groups it sits in and brings its row into view, like Figma's (adjusted while
  // rendering, as for Collapse layers).
  const [seenPick, setSeenPick] = useState(selection);
  const [reveal, setReveal] = useState<number | null>(null);
  if (seenPick !== selection) {
    setSeenPick(selection);
    const first = lone ? [lone] : selection.ids.length && selection.ids.length < 200 ? pickedLayers(doc, selection.ids) : [];
    if (first.length) {
      const above = new Set<number>();
      for (const n of first) for (let p = n.parent; p !== null && p !== undefined && doc.nodes[p]; p = doc.nodes[p].parent) above.add(p);
      if ([...above].some((id) => isFolded(doc.nodes[id], folded))) {
        const opened = [...above].filter((id) => foldKey(doc.nodes[id]) < 0).map((id) => foldKey(doc.nodes[id]));
        setFolds({ ...folds, [activeId]: new Set([...[...folded].filter((id) => !above.has(id)), ...opened]) });
      }
      const sets = [...above, ...first.map((n) => n.id)].flatMap((id) => attr(doc.nodes[id], SET_ATTR) ?? []);
      if (sets.some((s) => foldedSets.has(s))) setFoldedSets(new Set([...foldedSets].filter((s) => !sets.includes(s))));
      if (shown[activeId] === false) setShown({ ...shown, [activeId]: true });
      setReveal(first[first.length - 1].id);
    }
  }
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (reveal === null) return;
    // (A long list builds only the rows in view: its window went there by itself, see WindowedRows.)
    listRef.current?.querySelector(`[data-layer-id="${reveal}"][data-frame-id="${CSS.escape(activeId)}"]`)?.scrollIntoView({ block: 'nearest' });
    const id = requestAnimationFrame(() => setReveal(null));
    return () => cancelAnimationFrame(id);
  }, [reveal, activeId]);
  const q = query.trim().toLowerCase();
  const matches = (node: SvgNode) => (names.get(node.id) ?? '').toLowerCase().includes(q);

  // Rows in the order they show, for Shift-click ranges; filled in as the rows are drawn below.
  const order: number[] = [];
  const lastRow = useRef<number | null>(null);
  /** Like Figma's layers: click picks a row, ⌘-click adds or removes it, Shift-click picks every row from the last one clicked. */
  const pick = (e: React.MouseEvent, node: SvgNode) => {
    const ids = shapesIn(doc, node);
    const from = lastRow.current === null ? -1 : order.indexOf(lastRow.current);
    const to = order.indexOf(node.id);
    if (e.shiftKey && from >= 0 && to >= 0) {
      const span = order.slice(Math.min(from, to), Math.max(from, to) + 1).flatMap((id) => shapesIn(doc, doc.nodes[id]));
      onSelect({ ids: [...new Set([...selection.ids, ...span])].sort((a, b) => a - b), point: null });
      return;
    }
    lastRow.current = node.id;
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      const allIn = ids.every((id) => selected.has(id));
      const next = allIn ? selection.ids.filter((id) => !ids.includes(id)) : [...new Set([...selection.ids, ...ids])];
      onSelect({ ids: next.sort((a, b) => a - b), point: null });
    } else {
      onSelect({ ids, layer: node.id, point: null });
    }
  };

  // Drag to restack. The press starts a drag only once it moves a few pixels, so a click still selects.
  // `frame`: the artboard the row is in; `whole`: the artboard (or free layer) itself is dragged.
  const dragRef = useRef<{ frame: string; ids: number[]; whole: boolean; frames?: string[]; y: number; started: boolean } | null>(null);
  // `id` null: an artboard's own row.
  // `set`: the component set the row lands in.
  type Drop = { frame: string; id: number | null; place: 'above' | 'below' | 'inside'; set?: string | null };
  const [drop, setDrop] = useState<Drop | null>(null);
  const dropRef = useRef<Drop | null>(null);
  const showDrop = (next: Drop | null) => {
    if (
      dropRef.current?.id === next?.id &&
      dropRef.current?.frame === next?.frame &&
      dropRef.current?.place === next?.place &&
      dropRef.current?.set === next?.set
    )
      return;
    dropRef.current = next;
    setDrop(next);
  };
  const [dragging, setDragging] = useState(false);
  const swallowClick = useRef(false);

  const isFree = (id: string) => !!frames.find((f) => f.id === id)?.free;
  // Pressing an eye or a lock and going down the column does the same to every row passed, like Figma.
  const sweep = useRef<{ what: 'eye' | 'lock'; on: boolean; step: string } | null>(null);
  const sweeping = (what: 'eye' | 'lock', id: number, on: boolean) => {
    const run = (to: boolean) => (what === 'eye' ? onToggleVisible(id, to, sweep.current?.step) : onToggleLock(id, to, sweep.current?.step));
    return {
      onPointerDown: (e: React.PointerEvent) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        sweep.current = { what, on: !on, step: `sweep:${e.timeStamp}` };
        window.addEventListener('pointerup', () => (sweep.current = null), { once: true });
        run(!on);
      },
      onPointerEnter: () => {
        if (sweep.current?.what === what && sweep.current.on !== on) run(sweep.current.on);
      },
      onClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        // From the keyboard (a press of the pointer has done it already).
        if (e.detail === 0) run(!on);
      },
    };
  };
  /** The set a row dropped here lands in: next to a variant it's that one's set, anywhere else none. */
  const setOf = (at: Drop): string | null => {
    if (at.id === null || at.place === 'inside' || at.set === null) return null;
    const d = at.frame === activeId ? doc : parseSvg(frames.find((f) => f.id === at.frame)?.source ?? '');
    return (d.nodes[at.id] && attr(d.nodes[at.id], SET_ATTR)) ?? null;
  };
  const startRowDrag = (e: React.PointerEvent, frame: string, ids: number[], whole = false, several?: string[]) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return;
    dragRef.current = { frame, ids, whole, frames: several, y: e.clientY, started: false };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.started) {
        if (Math.abs(ev.clientY - d.y) < 4) return;
        d.started = true;
        setDragging(true);
        setLayerHover(null);
      }
      // Near the list's top or bottom: it scrolls on.
      const list = listRef.current;
      for (let box: HTMLElement | null = list; box; box = box.parentElement) {
        if (!/(auto|scroll)/.test(getComputedStyle(box).overflowY)) continue;
        const r = box.getBoundingClientRect();
        if (ev.clientY > r.bottom - 28) box.scrollTop += 12;
        else if (ev.clientY < r.top + 90) box.scrollTop -= 12;
        break;
      }
      const row = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-frame-id]');
      if (!row) return showDrop(null);
      const to = row.dataset.frameId!;
      const id = row.dataset.layerId === undefined ? null : Number(row.dataset.layerId);
      const box = row.getBoundingClientRect();
      const f = (ev.clientY - box.top) / box.height;
      // An artboard goes above or below another; a layer dropped on an artboard's row goes into it.
      if (d.whole)
        return showDrop(
          to === d.frame || d.frames?.includes(to) || isFree(to) !== isFree(d.frame)
            ? null
            : row.dataset.set !== undefined
              ? { frame: to, id, place: 'above', set: null }
              : { frame: to, id, place: f < 0.5 ? 'above' : 'below' },
        );
      // Over a set's row: above the whole set.
      if (row.dataset.set !== undefined && (to === d.frame || !isFree(to) || isFree(d.frame))) return showDrop({ frame: to, id, place: 'above', set: null });
      if (id === null) return showDrop(to === d.frame ? null : { frame: to, id, place: 'inside' });
      // A free layer over another: it goes above or below it, like any layers of the page.
      if (to !== d.frame && isFree(to)) return showDrop(isFree(d.frame) ? { frame: to, id, place: f < 0.5 ? 'above' : 'below' } : null);
      const group = row.dataset.layerGroup === 'true';
      const place = group && f > 0.25 && f < 0.75 ? 'inside' : f < 0.5 ? 'above' : 'below';
      showDrop({ frame: to, id, place });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const d = dragRef.current;
      dragRef.current = null;
      setDragging(false);
      const cur = dropRef.current;
      showDrop(null);
      if (!d?.started) return;
      // The click that follows the release must not select the row it lands on.
      swallowClick.current = true;
      setTimeout(() => (swallowClick.current = false), 0);
      if (cur) {
        // The list shows the top layer first: above a row = drawn after it in the file.
        const place: DropPlace = cur.place === 'inside' ? 'inside' : cur.place === 'above' ? 'after' : 'before';
        // (A set dragged by its own row stays the set it is.)
        const into = d.frames ? undefined : setOf(cur);
        if (d.whole || (cur.frame !== d.frame && isFree(cur.frame))) onMoveFrame?.(d.frames ?? d.frame, cur.frame, cur.place === 'above', into);
        else if (cur.frame !== d.frame || d.frame !== activeId || cur.id === null) onMoveAcross?.(d.frame, d.ids, cur.frame, cur.id, place, into);
        else onMoveLayers(d.ids, cur.id, place, into);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Sets whose variants are free layers of their own: listed under one row, where the front one is. */
  const looseSets = useMemo(() => {
    const out: { set: string; name: string; frames: string[]; nodes: SvgNode[] }[] = [];
    for (const f of frames) {
      if (!f.free || (f.id !== activeId && !f.source?.includes(SET_ATTR))) continue;
      const d = f.id === activeId ? doc : parseSvg(f.source ?? '');
      const set = soleSet(d);
      if (set === null) continue;
      const nodes = d.nodes.filter((n) => attr(n, SET_ATTR) === set).reverse();
      const has = out.find((s) => s.set === set);
      if (has) {
        has.frames.push(f.id);
        has.nodes.push(...nodes);
      } else out.push({ set, name: nameOf(nodes[0], SET_NAME) ?? 'Component', frames: [f.id], nodes });
    }
    // (One free layer that holds the whole set lists it like an artboard does.)
    return out.filter((s) => s.frames.length > 1);
  }, [frames, activeId, doc]);
  const rootDrop = (id: string) => (drop?.frame === id && drop.id === null ? ` is-drop-${drop.place}` : '');
  /** `inSet`: the rows go under their set's own row already; true when the whole set is picked. */
  const rows = (node: SvgNode, depth: number, inSet?: boolean): ReactNode[] => {
    const list = listedLayers(doc, node);
    if (q || inSet !== undefined) return list.flatMap((id) => row(node, id, depth, !!inSet));
    return bySet(doc, list).flatMap((it) => {
      if (typeof it === 'number') return row(node, it, depth, false);
      const ids = it.ids.flatMap((id) => shapesIn(doc, doc.nodes[id]));
      const home = isFree(activeId) ? '' : activeId;
      const on = setPick?.key === it.set && setPick.home === home;
      const every = ids.every((id) => selected.has(id));
      const unfolded = !foldedSets.has(it.set);
      return [
        <SetRow
          key={`set-${it.set}`}
          className={on ? ' is-selected' : ''}
          drop={drop?.frame === activeId && drop.id === it.ids[0] && drop.place === 'above'}
          frame={activeId}
          layer={it.ids[0]}
          set={it.set}
          name={it.name}
          depth={depth}
          open={unfolded}
          nodes={it.ids.map((id) => doc.nodes[id])}
          onToggle={() => toggleSet(it.set)}
          onChange={(change) => onSetChange?.(it.set, change)}
          onHover={(over) => !dragRef.current?.started && setLayerHover(over ? { frame: activeId, ids, open: true } : null)}
          onDrag={(e) => startRowDrag(e, activeId, it.ids, false, [])}
          onPick={(e) => {
            if (swallowClick.current) return;
            if (!(e.metaKey || e.ctrlKey || e.shiftKey)) return onPickSet?.(it.set, home);
            const next = every ? selection.ids.filter((id) => !ids.includes(id)) : [...new Set([...selection.ids, ...ids])];
            onSelect({ ids: next.sort((a, b) => a - b), point: null });
          }}
          onMenu={() => !on && onPickSet?.(it.set, home)}
        />,
        ...(unfolded ? it.ids.flatMap((id) => row(node, id, depth + 1, on)) : []),
      ];
    });
  };
  const row = (node: SvgNode, id: number, depth: number, inBlock: boolean): ReactNode[] => {
    const child = doc.nodes[id];
    if (!SHAPE_TAGS.has(child.tag) && !(CONTAINER_TAGS.has(child.tag) && child.tag !== 'svg')) return [];
    // A live effect's made copies aren't layers of their own: they follow the shapes they're made from.
    // An instance's drawing, though, is its layers, like Figma's: they show under the instance.
    if (attr(child, 'data-mvs-made') === 'symbol') return rows(child, depth);
    if (attr(child, 'data-mvs-made') !== undefined) return [];
    // While searching, only matching layers show, still in order (groups are searched inside too).
    if (q && !matches(child)) return child.tag === 'g' ? rows(child, depth) : [];
    const ids = shapesIn(doc, child);
    const isSel = ids.length > 0 && !overLone.has(child.id) && ids.every((i) => selected.has(i));
    // Inside a boolean group the shapes are never drawn themselves; their eye leaves them out of the result.
    const inBool = boolOf(node) !== null;
    // Like Figma, a picked group and its layers read as one block: the group strong, the layers inside lighter.
    const inPicked = inBlock || (node !== root && node.tag === 'g' && !overLone.has(node.id) && shapesIn(doc, node).every((i) => selected.has(i)));
    // The group's mask: used, not drawn, so it isn't a hidden layer.
    const masker = attr(child, MASKER_ATTR) !== undefined;
    const hidden = masker ? maskIsOff(node) : inBool ? attr(child, BOOL_OFF_ATTR) === 'true' : attr(child, 'visibility') === 'hidden';
    const locked = attr(child, LOCK_ATTR) === 'true';
    // Inside a hidden group, every row reads dimmed, like Figma's.
    let inHidden = false;
    for (let p = child.parent; p !== null && !inHidden; p = doc.nodes[p].parent) inHidden = attr(doc.nodes[p], 'visibility') === 'hidden';
    const dropClass = drop?.id === child.id && drop.frame === activeId ? ` is-drop-${drop.place}` : '';
    const isGroup = child.tag === 'g' && child.children.length > 0;
    order.push(child.id);
    const groupOpen = isGroup && (!isFolded(child, folded) || !!q);
    // The shape under the pointer on the canvas (or its folded group) reads as hovered here too.
    const lit = litId !== null && (child.id === litId || (isGroup && !groupOpen && ids.includes(litId)));
    return [
      <Row
        key={child.id}
        className={`mvs-layer${isSel ? ' is-selected' : ''}${isSel && inPicked ? ' is-sel-child' : ''}${hidden ? ' is-hidden' : ''}${inHidden ? ' is-in-hidden' : ''}${lit ? ' is-hover' : ''}${locked ? ' is-locked' : ''}${masker ? ' is-masker' : ''}${componentKind(child) || inComponent(doc, child) ? ' is-component' : ''}${dropClass}`}
        make={(className) => (
          <div
            role="treeitem"
            aria-selected={isSel}
            tabIndex={-1}
            data-layer-id={child.id}
            data-frame-id={activeId}
            onPointerEnter={() => !dragRef.current?.started && setLayerHover({ frame: activeId, ids, open: true })}
            onPointerLeave={() => setLayerHover(null)}
            data-layer-group={child.tag === 'g' && child.children.length > 0}
            className={className}
            aria-expanded={isGroup ? groupOpen : undefined}
            style={{ paddingLeft: (isGroup ? 2 : 26) + depth * 14 }}
            onPointerDown={(e) => {
              if (q) return;
              // Dragging a selected row moves the whole selection; any other row moves itself.
              // A free layer's own row is the free layer: dragging it moves it among the others, or into an artboard.
              const many = isSel && selection.ids.length > ids.length;
              startRowDrag(e, activeId, many ? selection.ids : [child.id]);
            }}
            onClick={(e) => {
              if (swallowClick.current) {
                swallowClick.current = false;
                return;
              }
              pick(e, child);
            }}
            onContextMenu={() => {
              // Right-click selects the layer (unless it's already selected); the menu opens from the shell.
              // (A layer in a picked group is picked by itself, like Figma.)
              if (!isSel || inPicked) onSelect({ ids, layer: child.id, point: null });
            }}
          >
            {isGroup && <Caret open={groupOpen} onToggle={(all) => (all ? foldAll(child, groupOpen) : toggleFold(foldKey(child)))} />}
            {/* Like Figma: the layers above are seen through this one. */}
            {masker && <IntoArrow />}
            <span
              className="mvs-layer-icon"
              onDoubleClick={(e) => {
                e.stopPropagation();
                onZoomTo?.();
              }}
            >
              <LayerThumb doc={doc} node={child} tag={masker ? 'mask' : layerIconTag(child)} />
            </span>
            <RenameLabel
              className="mvs-layer-name"
              value={names.get(child.id) ?? ''}
              onRename={(next) => onRenameLayer(child.id, next)}
              allowEmpty
              autoEdit={renaming === child.id}
              onAutoEdit={onRenamingStarted}
              onTab={(back) => {
                const next = order[order.indexOf(child.id) + (back ? -1 : 1)];
                if (next === undefined) return;
                onSelect({ ids: shapesIn(doc, doc.nodes[next]), layer: next, point: null });
                onRenameNext?.(next);
              }}
            />
            {masker && <span className="mvs-layer-mask">Mask</span>}
            <button type="button" className="mvs-layer-eye mvs-layer-lock" aria-label={locked ? 'Unlock' : 'Lock'} {...sweeping('lock', child.id, locked)}>
              <Lock on={locked} />
            </button>
            <button type="button" className="mvs-layer-eye" aria-label={hidden ? 'Show' : 'Hide'} {...sweeping('eye', child.id, !hidden)}>
              <Eye off={hidden} />
            </button>
          </div>
        )}
      />,
      ...(child.tag === 'g' && (groupOpen || !isGroup) ? rows(child, q ? depth : depth + 1) : []),
    ];
  };

  return (
    <aside className="mvs-left" aria-label="Layers">
      {pages && pageId && (
        // Figma's Pages: one row per page, the open one marked; + adds one, the chevron folds the list.
        <div className="mvs-pages">
          <div className="mvs-pages-head mvs-section-head">
            <button type="button" className="mvs-pages-toggle" aria-expanded={pagesOpen} onClick={() => setPagesOpen((v) => !v)}>
              <span>{pagesOpen ? 'Pages' : (pages.find((p) => p.id === pageId)?.name ?? 'Pages')}</span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d={pagesOpen ? 'M7 10l5 5 5-5' : 'M10 7l5 5-5 5'} />
              </svg>
            </button>
            <div className="mvs-section-actions">
              <button type="button" className="mvs-side-add" aria-label="New page" onClick={onAddPage}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 6v12M6 12h12" />
                </svg>
              </button>
              {onCollapse && (
                <button type="button" className="mvs-side-add" aria-label="Collapse panels" onClick={onCollapse}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
                    <path d="M9.5 5v14" />
                  </svg>
                </button>
              )}
            </div>
          </div>
          {pagesOpen && (
            <div className="mvs-pages-list" role="listbox" aria-label="Pages">
              {pages.map((p) => {
                const line = p.id !== pageId && isDivider(p) && renamingPage !== p.id;
                return (
                  <div
                    key={p.id}
                    role="option"
                    aria-selected={p.id === pageId}
                    tabIndex={-1}
                    draggable
                    className={`mvs-page${p.id === pageId ? ' is-on' : ''}${pageDrag?.over === p.id && pageDrag.id !== p.id ? ' is-drop' : ''}${line ? ' is-divider' : ''}`}
                    aria-label={line ? 'Page divider' : undefined}
                    onClick={() => !line && onOpenPage?.(p.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onPageMenu?.(p.id, { x: e.clientX, y: e.clientY });
                    }}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      setPageDrag({ id: p.id, over: null });
                    }}
                    onDragOver={(e) => {
                      if (!pageDrag) return;
                      e.preventDefault();
                      if (pageDrag.over !== p.id) setPageDrag({ ...pageDrag, over: p.id });
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (pageDrag) onMovePage?.(pageDrag.id, p.id);
                      setPageDrag(null);
                    }}
                    onDragEnd={() => setPageDrag(null)}
                  >
                    <svg
                      className="mvs-page-check"
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      {p.id === pageId && <path d="M5 12.5l4.5 4.5L19 7.5" />}
                    </svg>
                    <RenameLabel
                      className="mvs-page-name"
                      value={p.name}
                      onRename={(n) => onRenamePage?.(p.id, n)}
                      autoEdit={renamingPage === p.id}
                      onAutoEdit={onRenamingPageStarted}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {/* Layers: a section header like Pages, its search always under it. Sticky, so both stay while the tree scrolls. */}
      <div className="mvs-layers-top">
        <div className="mvs-section-head">
          <span className="mvs-section-head-title">Layers</span>
        </div>
        <div className="mvs-layer-search">
          <label className="mvs-search">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="M16 16l4 4" />
            </svg>
            <input
              type="search"
              value={query}
              placeholder="Search…"
              aria-label="Search layers"
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setQuery('');
                  e.currentTarget.blur();
                }
              }}
            />
          </label>
        </div>
      </div>
      {/* (frameClick: ⌘-click adds or removes one icon, Shift-click picks the run from the last one clicked.) */}
      <div ref={listRef} className={`mvs-layers${dragging ? ' is-dragging' : ''}`} role="tree" aria-label="Icon layers">
        {frames.map((f) => {
          const set = q ? undefined : looseSets.find((s) => s.frames.includes(f.id));
          if (!set) return frameRows(f);
          if (set.frames[0] !== f.id) return null;
          const on = setPick?.key === set.set && !setPick.home;
          const every = set.frames.every((id) => picked.includes(id));
          const unfolded = !foldedSets.has(set.set);
          return (
            <Fragment key={`set-${set.set}`}>
              <SetRow
                className={on ? ` is-selected${unfolded ? ' is-block-top' : ''}` : ''}
                drop={drop?.frame === f.id && drop.id === set.nodes[0].id && drop.place === 'above'}
                frame={f.id}
                layer={set.nodes[0].id}
                set={set.set}
                name={set.name}
                depth={0}
                open={unfolded}
                nodes={set.nodes}
                onToggle={() => toggleSet(set.set)}
                onChange={(change) => onSetChange?.(set.set, change)}
                onDrag={(e) => startRowDrag(e, f.id, [], true, set.frames)}
                onPick={(e) => {
                  if (swallowClick.current) return;
                  if (!(e.metaKey || e.ctrlKey || e.shiftKey)) return onPickSet?.(set.set, '');
                  const base = picked.length ? picked : selection.ids.length || selection.frame ? [activeId] : [];
                  onPickRange?.(every ? base.filter((id) => !set.frames.includes(id)) : [...new Set([...base, ...set.frames])]);
                }}
                onMenu={() => !on && onPickSet?.(set.set, '')}
              />
              {unfolded &&
                set.frames.map((id, i) => {
                  const one = frames.find((x) => x.id === id)!;
                  return frameRows(one, { on, last: i === set.frames.length - 1 });
                })}
            </Fragment>
          );
        })}
      </div>
    </aside>
  );

  /** `block`: a loose variant's rows, under its set's row (`on`: all the set is picked). */
  function frameRows(f: Props['frames'][number], block?: { on: boolean; last: boolean }): ReactNode {
    return f.free ? (
      // A free layer (outside every artboard, like Figma's): its layers sit at the top level, no frame row.
      f.id === activeId ? (
        <div key={f.id} className="mvs-layer-free">
          {root && <WindowedRows items={blockEdges(rows(root, block ? 1 : 0, block?.on), block?.on && !block.last)} focusKey={renaming ?? reveal} />}
        </div>
      ) : (
        <ClosedRows
          key={f.id}
          source={f.source ?? ''}
          frame={f.id}
          drop={drop?.frame === f.id ? drop : null}
          depth={block ? 1 : 0}
          loose
          block={block}
          picked={picked.includes(f.id)}
          also={matched?.get(f.id)}
          folded={folds[f.id] ?? NO_FOLDS}
          query={q}
          setFolds={foldedSets}
          pickedSet={setPick && !setPick.home ? setPick.key : null}
          onSet={(...a) => closedSet(f.id, ...a)}
          onRow={(what, ids, node, hidden, e) => closedRow(f.id, what, ids, node, hidden, e)}
        />
      )
    ) : f.id === activeId ? (
      <div key={f.id} className={`mvs-layer-frame${activeOn ? ' is-selected' : ''}`}>
        <div
          role="treeitem"
          aria-selected={activeOn}
          aria-expanded={open}
          tabIndex={-1}
          data-frame-id={f.id}
          onPointerDown={(e) => !q && startRowDrag(e, f.id, [], true)}
          className={`mvs-layer mvs-layer--root${activeOn ? ' is-selected' : ''}${rootDrop(f.id)}`}
          onClick={(e) => !swallowClick.current && frameClick(e, f.id, () => onSelect(FRAME_SELECTION))}
          // Right-click picks the icon first (like Figma), so its menu has Duplicate and Delete icon.
          onContextMenu={() => {
            if (!activeOn) onSelect(FRAME_SELECTION);
          }}
        >
          <Caret open={open} onToggle={() => toggleShown(f.id)} />
          <FrameIcon />
          <RenameLabel className="mvs-layer-name" value={name} onRename={onRename} />
        </div>
        {open &&
          root &&
          (() => {
            const list = blockEdges(rows(root, 1));
            return q && !list.length ? (
              <p className="mvs-side-hint mvs-layers-empty">No layers match “{query.trim()}”.</p>
            ) : (
              <WindowedRows items={list} focusKey={renaming ?? reveal} />
            );
          })()}
        {open && !q && pictureVisible !== null && (
          <div
            role="treeitem"
            aria-selected={pictureSelected}
            tabIndex={-1}
            className={`mvs-layer mvs-layer--picture${pictureSelected ? ' is-selected' : ''}${pictureVisible ? '' : ' is-hidden'}`}
            style={{ paddingLeft: 26 + 14 }}
            onClick={onPickPicture}
          >
            <LayerIcon tag="image" />
            <span className="mvs-layer-name">Picture</span>
            <button
              type="button"
              className="mvs-layer-eye"
              aria-label={pictureVisible ? 'Hide picture' : 'Show picture'}
              onClick={(e) => {
                e.stopPropagation();
                onTogglePicture?.();
              }}
            >
              <Eye off={!pictureVisible} />
            </button>
          </div>
        )}
      </div>
    ) : (
      <div key={f.id} className={`mvs-layer-frame${picked.includes(f.id) ? ' is-selected' : ''}`}>
        <div
          role="treeitem"
          aria-selected={picked.includes(f.id)}
          aria-expanded={!!shown[f.id]}
          tabIndex={-1}
          data-frame-id={f.id}
          onPointerDown={(e) => !q && startRowDrag(e, f.id, [], true)}
          className={`mvs-layer mvs-layer--root${picked.includes(f.id) ? ' is-selected is-picked' : ''}${rootDrop(f.id)}`}
          onClick={(e) => !swallowClick.current && frameClick(e, f.id, () => onActivate(f.id))}
          onContextMenu={() => {
            if (!picked.includes(f.id)) onActivate(f.id);
          }}
        >
          <Caret open={!!shown[f.id]} onToggle={() => toggleShown(f.id)} />
          <FrameIcon />
          <span className="mvs-layer-name">{f.name}</span>
        </div>
        {shown[f.id] && (
          <ClosedRows
            source={f.source ?? ''}
            frame={f.id}
            drop={drop?.frame === f.id ? drop : null}
            depth={1}
            picked={false}
            also={matched?.get(f.id)}
            folded={folds[f.id] ?? NO_FOLDS}
            query={q}
            setFolds={foldedSets}
            onSet={(...a) => closedSet(f.id, ...a)}
            onRow={(what, ids, node, hidden, e) => closedRow(f.id, what, ids, node, hidden, e)}
          />
        )}
      </div>
    );
  }
}

/** A component set's row, like Figma's: its variants are listed under it. */
function SetRow({
  className = '',
  drop,
  frame,
  layer,
  set,
  name,
  depth,
  open,
  nodes,
  onToggle,
  onChange,
  onHover,
  onDrag,
  onPick,
  onMenu,
}: {
  className?: string;
  drop: boolean;
  frame: string;
  /** Its first variant: where a layer dropped above the set goes. */
  layer: number;
  set: string;
  name: string;
  depth: number;
  open: boolean;
  nodes: SvgNode[];
  onToggle: () => void;
  onChange: (change: { name?: string; visible?: boolean; locked?: boolean }) => void;
  onHover?: (over: boolean) => void;
  onDrag: (e: React.PointerEvent) => void;
  onPick: (e: React.MouseEvent) => void;
  onMenu: () => void;
}) {
  const hidden = nodes.every((n) => attr(n, 'visibility') === 'hidden');
  const locked = nodes.every((n) => attr(n, LOCK_ATTR) === 'true');
  const stop = (run: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      run();
    },
  });
  return (
    <div
      role="treeitem"
      aria-selected={/ is-selected\b/.test(className)}
      aria-expanded={open}
      tabIndex={-1}
      data-frame-id={frame}
      data-layer-id={layer}
      data-set={set}
      className={`mvs-layer is-component${className}${hidden ? ' is-hidden' : ''}${locked ? ' is-locked' : ''}${drop ? ' is-drop-above' : ''}`}
      style={{ paddingLeft: 2 + depth * 14 }}
      onPointerEnter={() => onHover?.(true)}
      onPointerLeave={() => onHover?.(false)}
      onPointerDown={onDrag}
      onClick={onPick}
      onContextMenu={onMenu}
    >
      <Caret open={open} onToggle={onToggle} />
      <span className="mvs-layer-icon">
        <LayerIcon tag="component" />
      </span>
      <RenameLabel className="mvs-layer-name" value={name} onRename={(next) => next.trim() && onChange({ name: next })} />
      <button type="button" className="mvs-layer-eye mvs-layer-lock" aria-label={locked ? 'Unlock' : 'Lock'} {...stop(() => onChange({ locked: !locked }))}>
        <Lock on={locked} />
      </button>
      <button type="button" className="mvs-layer-eye" aria-label={hidden ? 'Show' : 'Hide'} {...stop(() => onChange({ visible: hidden }))}>
        <Eye off={hidden} />
      </button>
    </div>
  );
}

/** The fold arrow; ⌥-click folds or unfolds everything inside as well, like Figma. */
function Caret({ open, onToggle }: { open: boolean; onToggle: (all: boolean) => void }) {
  return (
    <button
      type="button"
      className={`mvs-layer-caret${open ? ' is-open' : ''}`}
      aria-label={open ? 'Hide layers' : 'Show layers'}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(e.altKey);
      }}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10.2 8c1.5 1.4 2.6 2.6 3.2 3.3.4.4.4 1 0 1.4-.6.7-1.7 1.9-3.2 3.3" />
      </svg>
    </button>
  );
}

function FrameIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M8 3v18M16 3v18M3 8h18M3 16h18" />
    </svg>
  );
}

/** Whether a layer sits inside a component or an instance (Figma colours those purple too). */
function inComponent(doc: SvgDoc, node: SvgNode): boolean {
  for (let p = node.parent; p !== null && p !== undefined; p = doc.nodes[p].parent) if (componentKind(doc.nodes[p])) return true;
  return false;
}

/** Which icon a layer row shows: its kind (text, star, picture, boolean, component…), not only its SVG tag. */
export function layerIconTag(child: SvgNode): string {
  return (
    (attr(child, SET_ATTR) !== undefined ? 'variant' : componentKind(child)) ??
    (boolOf(child)
      ? `bool-${boolOf(child)}`
      : attr(child, 'data-mvs-text') !== undefined
        ? 'text'
        : attr(child, 'data-mvs-shape') === 'star'
          ? 'star'
          : attr(child, 'data-mvs-shape') === 'slice'
            ? 'slice'
            : // A picture layer (a rectangle with an image fill), like Figma's image icon.
              child.tag === 'rect' && /^url\(#mvs-img-/.test(attr(child, 'fill') ?? '')
              ? 'image'
              : // A turned rectangle or ellipse is still one (drawn as a path while turned).
                (attr(child, 'data-mvs-box')?.split(' ')[0] ?? child.tag))
  );
}

const NO_FOLDS: Set<number> = new Set();

type RowAct = 'click' | 'menu' | 'fold' | 'eye' | 'lock' | 'drag' | 'over' | 'out';

/**
 * The rows of an artboard or free layer that isn't open: every layer in it, looking the same as when it's open (only its top one
 * used to show, so the others left the list whenever something else was picked).
 */
const ClosedRows = memo(function ClosedRows({
  source,
  frame,
  drop,
  depth = 0,
  picked: whole,
  also,
  folded,
  query,
  loose,
  block,
  setFolds,
  onRow,
  pickedSet,
  onSet,
}: {
  /** A free layer: its top rows are layers of the page. */
  loose?: boolean;
  /** It's a variant under its set's row (`on`: all of the set is picked). */
  block?: { on: boolean; last: boolean };
  setFolds: Set<string>;
  /** The set picked as one, on the open canvas. */
  pickedSet?: string | null;
  onSet: (what: RowAct | 'change', set: SetItem, e?: React.MouseEvent, change?: { name?: string; visible?: boolean; locked?: boolean }) => void;
  source: string;
  frame: string;
  /** Where a dragged row would land in here. */
  drop: { id: number | null; place: string } | null;
  depth?: number;
  picked: boolean;
  /** Its layers picked along with the open artboard's. */
  also?: number[];
  folded: Set<number>;
  query: string;
  onRow: (what: RowAct, ids: number[], node: SvgNode, hidden: boolean, e?: React.MouseEvent) => void;
}) {
  const doc = useMemo(() => parseSvg(source), [source]);
  const names = useMemo(() => layerNames(doc), [doc]);
  const top = depth;
  const rows = (node: SvgNode, depth: number, inSet?: boolean): ReactNode[] => {
    const list = listedLayers(doc, node);
    if (query || inSet !== undefined) return list.flatMap((id) => row(node, id, depth, !!inSet));
    return bySet(doc, list).flatMap((it) => {
      if (typeof it === 'number') return row(node, it, depth, false);
      const open = !setFolds.has(it.set);
      const on = pickedSet === it.set;
      return [
        <SetRow
          key={`set-${it.set}`}
          className={on ? ' is-selected' : ''}
          drop={drop?.id === it.ids[0] && drop.place === 'above'}
          frame={frame}
          layer={it.ids[0]}
          set={it.set}
          name={it.name}
          depth={depth}
          open={open}
          nodes={it.ids.map((id) => doc.nodes[id])}
          onToggle={() => onSet('fold', it)}
          onChange={(change) => onSet('change', it, undefined, change)}
          onDrag={(e) => onSet('drag', it, e)}
          onPick={(e) => onSet('click', it, e)}
          onMenu={() => onSet('menu', it)}
        />,
        ...(open ? it.ids.flatMap((id) => row(node, id, depth + 1, on)) : []),
      ];
    });
  };
  const row = (node: SvgNode, id: number, depth: number, inBlock: boolean): ReactNode[] => {
    const child = doc.nodes[id];
    if (!SHAPE_TAGS.has(child.tag) && !(CONTAINER_TAGS.has(child.tag) && child.tag !== 'svg')) return [];
    if (attr(child, 'data-mvs-made') === 'symbol') return rows(child, depth);
    if (attr(child, 'data-mvs-made') !== undefined) return [];
    if (query && !(names.get(id) ?? '').toLowerCase().includes(query)) return child.tag === 'g' ? rows(child, depth) : [];
    const masker = attr(child, MASKER_ATTR) !== undefined;
    const hidden = masker ? maskIsOff(node) : boolOf(node) !== null ? attr(child, BOOL_OFF_ATTR) === 'true' : attr(child, 'visibility') === 'hidden';
    const locked = attr(child, LOCK_ATTR) === 'true';
    const isGroup = child.tag === 'g' && child.children.length > 0;
    const open = isGroup && (!isFolded(child, folded) || !!query);
    const inside = also ? shapesIn(doc, child) : [];
    const picked = whole || (inside.length > 0 && inside.every((x) => also!.includes(x)));
    const act = (what: RowAct) => (e: React.MouseEvent) => {
      if (what === 'eye' || what === 'lock') e.stopPropagation();
      onRow(what, shapesIn(doc, child), child, hidden, e);
    };
    return [
      <Row
        key={id}
        className={`mvs-layer${picked ? ' is-selected' : ''}${picked && (inBlock || depth > (loose ? top : 0)) ? ' is-sel-child' : ''}${hidden ? ' is-hidden' : ''}${locked ? ' is-locked' : ''}${masker ? ' is-masker' : ''}${componentKind(child) || inComponent(doc, child) ? ' is-component' : ''}${drop?.id === id ? ` is-drop-${drop.place}` : ''}`}
        make={(className) => (
          <div
            role="treeitem"
            aria-selected={picked}
            aria-expanded={isGroup ? open : undefined}
            tabIndex={-1}
            className={className}
            style={{ paddingLeft: (isGroup ? 2 : 26) + depth * 14 }}
            data-layer-id={id}
            data-frame-id={frame}
            data-layer-group={isGroup}
            onPointerDown={act('drag')}
            onPointerEnter={act('over')}
            onPointerLeave={act('out')}
            onClick={act('click')}
            onContextMenu={act('menu')}
          >
            {isGroup && <Caret open={open} onToggle={() => onRow('fold', [], child, hidden)} />}
            {masker && <IntoArrow />}
            <LayerThumb doc={doc} node={child} tag={masker ? 'mask' : layerIconTag(child)} />
            <span className="mvs-layer-name">{names.get(id) ?? ''}</span>
            {masker && <span className="mvs-layer-mask">Mask</span>}
            <button type="button" className="mvs-layer-eye mvs-layer-lock" aria-label={locked ? 'Unlock' : 'Lock'} onClick={act('lock')}>
              <Lock on={locked} />
            </button>
            <button type="button" className="mvs-layer-eye" aria-label={hidden ? 'Show' : 'Hide'} onClick={act('eye')}>
              <Eye off={hidden} />
            </button>
          </div>
        )}
      />,
      ...(child.tag === 'g' && (open || !isGroup) ? rows(child, query ? depth : depth + 1) : []),
    ];
  };
  return (
    <div className={depth && !loose ? undefined : 'mvs-layer-free'}>
      {doc.root && <WindowedRows items={blockEdges(rows(doc.root, depth, block?.on), block?.on && !block.last)} />}
    </div>
  );
});

/** Like Figma: the layers above are seen through this one. */
function IntoArrow() {
  return (
    <svg
      className="mvs-layer-into"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 1v9.5M3 7.6l3 3 3-3" />
    </svg>
  );
}

/** A group's layers as listed: the front one first; a mask layer under the layers it masks, like Figma's. */
function listedLayers(doc: SvgDoc, node: SvgNode): number[] {
  const list = [...node.children].reverse();
  const at = list.findIndex((id) => attr(doc.nodes[id], MASKER_ATTR) !== undefined);
  if (at >= 0) list.push(...list.splice(at, 1));
  return list;
}

/** Paths longer than this keep the plain icon (a traced drawing's would cost more than it shows). */
const THUMB_MAX = 6000;
/** A path's own outline as its icon, like Figma's vector layers; every other kind has its icon. */
function LayerThumb({ doc, node, tag }: { doc: SvgDoc; node: SvgNode; tag: string }) {
  const d = tag === 'path' || tag === 'polygon' || tag === 'polyline' ? outline(node) : null;
  const b = d && d.length <= THUMB_MAX ? selectionBounds(doc, [node.id]) : null;
  const size = b ? Math.max(b[2] - b[0], b[3] - b[1]) : 0;
  if (!d || !b || !(size > 0)) return <LayerIcon tag={tag} />;
  // As big as the other kinds' icons.
  const s = 9.5 / size;
  const place = `translate(${7 - ((b[0] + b[2]) / 2) * s} ${7 - ((b[1] + b[3]) / 2) * s}) scale(${s})`;
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} transform={[place, placedTransform(doc, node), attr(node, 'transform')].filter(Boolean).join(' ')} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function LayerIcon({ tag }: { tag: string }) {
  const paths: Record<string, ReactNode> = {
    path: <path d="M4 18C8 4 16 20 20 6" />,
    circle: <circle cx="12" cy="12" r="7" />,
    ellipse: <ellipse cx="12" cy="12" rx="8" ry="5" />,
    rect: <rect x="5" y="5" width="14" height="14" rx="3" />,
    'bool-union': <path d="M5 5h9v4h5v10h-9v-4H5z" />,
    'bool-subtract': (
      <>
        <path d="M5 5h10v4h-6v6H5z" />
        <path d="M9 9h10v10H9z" strokeDasharray="2 2" />
      </>
    ),
    'bool-intersect': (
      <>
        <path d="M5 5h10v10H5zM9 9h10v10H9z" strokeDasharray="2 2" />
        <path d="M9 9h6v6H9z" fill="currentColor" />
      </>
    ),
    'bool-exclude': (
      <>
        <path d="M5 5h10v10H5zM9 9h10v10H9z" />
        <path d="M9 9h6v6H9z" strokeDasharray="2 2" />
      </>
    ),
    image: (
      <>
        <rect x="4" y="5" width="16" height="14" rx="2.5" />
        <path d="M4.5 16l4.5-4.5 4 4 2.5-2.5 4 4" />
        <circle cx="15.5" cy="9.5" r="1.3" />
      </>
    ),
    // Figma's mask layer: a circle over a dashed square.
    mask: (
      <>
        <path d="M9 7.5H6.5a2 2 0 00-2 2v8a2 2 0 002 2h8a2 2 0 002-2V15" strokeDasharray="2.4 2.8" />
        <circle cx="14.5" cy="9.5" r="5" />
      </>
    ),
    line: <path d="M5 19L19 5" />,
    slice: <path d="M5 9V6.5A1.5 1.5 0 016.5 5H9M15 5h2.5A1.5 1.5 0 0119 6.5V9M19 15v2.5a1.5 1.5 0 01-1.5 1.5H15M9 19H6.5A1.5 1.5 0 015 17.5V15" />,
    // Figma's component marks: four diamonds for a main component, one for an instance.
    component: <path d="M12 3.5l2.6 2.6L12 8.7 9.4 6.1zM17.9 9.4l2.6 2.6-2.6 2.6-2.6-2.6zM6.1 9.4L8.7 12l-2.6 2.6L3.5 12zM12 15.3l2.6 2.6-2.6 2.6-2.6-2.6z" />,
    // A variant in a set: a solid diamond.
    variant: <path d="M12 5l7 7-7 7-7-7z" fill="currentColor" />,
    instance: <path d="M12 4.5l7.5 7.5-7.5 7.5L4.5 12z" />,
    polyline: <path d="M4 17l5-8 5 6 6-9" />,
    text: <path d="M6 6.5h12M12 6.5V18M9.5 18h5" />,
    star: <path d="M12 4.5l2.3 4.7 5.2.8-3.8 3.6.9 5.1L12 16.3l-4.6 2.4.9-5.1-3.8-3.6 5.2-.8z" />,
    polygon: <path d="M10.7 5.3c.6-1 2-1 2.6 0l6.2 11.2c.6 1-.2 2.5-1.3 2.5H5.8c-1.1 0-1.9-1.5-1.3-2.5z" />,
    // Figma's group: a dashed square (a mask group's is the same; its mask layer carries the mark).
    g: <rect x="4.5" y="4.5" width="15" height="15" rx="1.5" strokeDasharray="2.5 2.5" />,
  };
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[tag] ?? paths.path}
    </svg>
  );
}

export function Eye({ off }: { off: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}

function Lock({ on }: { on: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="5.5" y="10.5" width="13" height="9.5" rx="2.5" />
      <path d={on ? 'M8.5 10.5V8a3.5 3.5 0 017 0v2.5' : 'M8.5 10.5V8a3.5 3.5 0 016.8-1.2'} />
    </svg>
  );
}

/** The attributes the layer list shows (hidden, made-from, locked, name); the rest of a node is its shape. */
const LIST_ATTRS = ['visibility', BOOL_OFF_ATTR, 'data-mvs-bool', LOCK_ATTR, NAME_ATTR, MASKER_ATTR, 'clip-path', 'mask', SET_ATTR, SET_NAME, VARIANT_ATTR];

/**
 * Whether two drawings show the same layer list: each layer's kind, place, and hidden or locked state (not its
 * shape). Compared node by node and stops at the first change; joining every layer into one long text to compare
 * took about 50 ms a change with 1,500 layers.
 */
function sameLayers(a: SvgDoc, b: SvgDoc): boolean {
  if (a.nodes.length !== b.nodes.length) return false;
  for (let i = 0; i < a.nodes.length; i++) {
    const x = a.nodes[i];
    const y = b.nodes[i];
    if (x.id !== y.id || x.tag !== y.tag || x.parent !== y.parent) return false;
    for (const k of LIST_ATTRS) if (attr(x, k) !== attr(y, k)) return false;
  }
  return true;
}

/**
 * The layer list, redrawn only when what it shows changes: dragging a point or a shape changes the drawing on
 * every move but not the list, so it stays still and the canvas keeps up with the pointer.
 */
export const LayersPanel = memo(LayersPanelView, (a, b) => {
  for (const k of Object.keys(b) as (keyof Props)[]) {
    if (k === 'doc') {
      if (a.doc !== b.doc && !sameLayers(a.doc, b.doc)) return false;
    } else if (a[k] !== b[k]) return false;
  }
  return true;
});

/** One layer row's height: 30px and a 1px gap (see .mvs-layer). */
const ROW_H = 31;
/** Lists longer than this draw only the rows in view (and a screenful either side). */
const WINDOW_FROM = 150;

/**
 * Long layer lists, like Figma's: only the rows in view are built. A traced or imported file can have thousands of
 * layers, and with every row on the page each pick or deselect restyled all of them (about 150 ms with 1,500).
 * Short lists draw whole. `focusKey` (a row's key, e.g. the layer being renamed) scrolls that row into view.
 */
function WindowedRows({ items, focusKey }: { items: ReactNode[]; focusKey?: number | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<[number, number]>([0, 60]);
  const long = items.length > WINDOW_FROM;
  const count = items.length;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!long || !el) return;
    let box: HTMLElement | null = el.parentElement;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    const scroller = box ?? document.documentElement;
    let raf = 0;
    const update = () => {
      raf = 0;
      const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const view = scroller.clientHeight || window.innerHeight;
      const from = Math.max(0, Math.floor(-top / ROW_H) - Math.ceil(view / ROW_H));
      const to = Math.min(count, Math.ceil((view - top) / ROW_H) + Math.ceil(view / ROW_H));
      setRange((r) => (r[0] === from && r[1] === to ? r : [from, to]));
    };
    const later = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    scroller.addEventListener('scroll', later, { passive: true });
    const ro = new ResizeObserver(later);
    ro.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', later);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [long, count]);

  // The row being renamed (⌘R) may be out of view: bring it in so its name box opens.
  useEffect(() => {
    const el = ref.current;
    if (!long || !el || focusKey === null || focusKey === undefined) return;
    const at = items.findIndex((n) => (n as { key?: string | null })?.key === String(focusKey));
    if (at < 0) return;
    let box: HTMLElement | null = el.parentElement;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    if (!box) return;
    const rowTop = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop + at * ROW_H;
    if (rowTop < box.scrollTop || rowTop + ROW_H > box.scrollTop + box.clientHeight) box.scrollTo({ top: rowTop - box.clientHeight / 2 });
  }, [focusKey, long, items]);

  if (!long) return <>{items}</>;
  const [from, to] = range;
  return (
    <div ref={ref} className="mvs-layers-window">
      <div style={{ height: from * ROW_H }} aria-hidden="true" />
      {items.slice(from, to)}
      <div style={{ height: Math.max(0, count - to) * ROW_H }} aria-hidden="true" />
    </div>
  );
}

type RowProps = { className?: string };
/** A row, built only when it's in view (a list of thousands isn't, see WindowedRows): its look is known without it. */
const Row = ({ className, make }: { className: string; make: (className: string) => ReactNode }) => make(className);
const classOf = (n: ReactNode) => (isValidElement<RowProps>(n) ? (n.props.className ?? '') : '');
const isSelChild = (n: ReactNode) => / is-sel-child\b/.test(classOf(n));

/**
 * Marks where a picked group's block of rows starts and ends (is-block-top, is-block-end), for its rounded corners.
 * This was CSS :has(+ …) on the row classes; Chrome then re-checked the page-wide html:has() rule on every row class
 * change and restyled the whole page (all 14,000 elements of a traced logo) as a point drag started.
 */
function blockEdges(items: ReactNode[], more = false): ReactNode[] {
  return items.map((n, i) => {
    const cls = classOf(n);
    if (!/ is-selected\b/.test(cls)) return n;
    // (`more`: the picked block goes on after these rows.)
    const nextIn = i === items.length - 1 ? more : isSelChild(items[i + 1]);
    const extra = isSelChild(n) ? (nextIn ? '' : ' is-block-end') : nextIn ? ' is-block-top' : '';
    return extra ? cloneElement(n as ReactElement<RowProps>, { className: cls + extra }) : n;
  });
}
