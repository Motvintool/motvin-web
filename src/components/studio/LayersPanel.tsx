'use client';

import { cloneElement, isValidElement, memo, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { DropPlace } from '@/lib/studio/edit';
import { attr, CONTAINER_TAGS, kindLabel, LOCK_ATTR, NAME_ATTR, SHAPE_TAGS, type SvgDoc, type SvgNode } from '@/lib/studio/svgDoc';
import { FRAME_SELECTION, type Selection } from './StudioCanvas';
import { RenameLabel } from './RenameLabel';
import { BOOL_OFF_ATTR, boolOf } from '@/lib/studio/boolLive';
import { componentKind } from '@/lib/studio/symbols';

/**
 * Left panel: the icon's elements as a layer list, top layer first like Figma. Click selects, Shift-click adds to
 * the selection, drag a row to restack it (or into a group), the eye hides and the padlock locks an element.
 */

type Props = {
  doc: SvgDoc;
  name: string;
  /** Every icon in the file, like Figma's frames; the active one shows its layers. */
  frames: { id: string; name: string; free?: boolean; tag?: string }[];
  activeId: string;
  onActivate: (id: string) => void;
  /** Double-click the icon's row to rename it. */
  onRename: (next: string) => void;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  onToggleVisible: (id: number, visible: boolean) => void;
  onToggleLock: (id: number, locked: boolean) => void;
  /** A row was dragged: `before` / `after` in drawing order (after = drawn on top), or into a group. */
  onMoveLayers: (ids: number[], targetId: number, place: DropPlace) => void;
  /** Icons picked together (Shift-click a row adds or removes one). */
  picked: string[];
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
  pages?: { id: string; name: string }[];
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
    names.set(node.id, attr(node, NAME_ATTR) || `${kind} ${n}`);
  }
  return names;
}

function shapesIn(doc: SvgDoc, node: SvgNode): number[] {
  if (SHAPE_TAGS.has(node.tag)) return [node.id];
  return node.children.flatMap((id) => shapesIn(doc, doc.nodes[id]));
}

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
  onRename,
  picked,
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
  const activeOn = !!selection.frame || picked.includes(activeId);
  const names = layerNames(doc);
  const selected = new Set(selection.ids);
  const root = doc.root;
  const [query, setQuery] = useState('');
  // Like Figma: the edited icon's layers show under it; its chevron folds them away.
  const [collapsed, setCollapsed] = useState(false);
  const open = !collapsed || !!query.trim();
  // Groups fold like Figma's: click a group's chevron to hide or show the layers inside it.
  const [folded, setFolded] = useState<Set<number>>(() => new Set());
  // ⌥L: every group folds, and the open artboard too, like Figma's Collapse layers (adjusted while rendering, as
  // React suggests for a change that comes in as a prop).
  const [seenCollapse, setSeenCollapse] = useState(collapseSignal);
  if (seenCollapse !== collapseSignal) {
    setSeenCollapse(collapseSignal);
    setCollapsed(true);
    setFolded(new Set(doc.nodes.filter((n) => n.tag === 'g').map((n) => n.id)));
  }
  const toggleFold = (id: number) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
      onSelect({ ids, point: null });
    }
  };

  // Drag to restack. The press starts a drag only once it moves a few pixels, so a click still selects.
  const dragRef = useRef<{ ids: number[]; y: number; started: boolean } | null>(null);
  type Drop = { id: number; place: 'above' | 'below' | 'inside' };
  const [drop, setDrop] = useState<Drop | null>(null);
  const dropRef = useRef<Drop | null>(null);
  const showDrop = (next: Drop | null) => {
    if (dropRef.current?.id === next?.id && dropRef.current?.place === next?.place) return;
    dropRef.current = next;
    setDrop(next);
  };
  const [dragging, setDragging] = useState(false);
  const swallowClick = useRef(false);

  const startRowDrag = (e: React.PointerEvent, ids: number[]) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return;
    dragRef.current = { ids, y: e.clientY, started: false };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.started) {
        if (Math.abs(ev.clientY - d.y) < 4) return;
        d.started = true;
        setDragging(true);
      }
      const row = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-layer-id]');
      if (!row) return showDrop(null);
      const id = Number(row.dataset.layerId);
      const box = row.getBoundingClientRect();
      const f = (ev.clientY - box.top) / box.height;
      const group = row.dataset.layerGroup === 'true';
      const place = group && f > 0.25 && f < 0.75 ? 'inside' : f < 0.5 ? 'above' : 'below';
      showDrop({ id, place });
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
        onMoveLayers(d.ids, cur.id, place);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const rows = (node: SvgNode, depth: number): ReactNode[] =>
    [...node.children].reverse().flatMap((id) => {
      const child = doc.nodes[id];
      if (!SHAPE_TAGS.has(child.tag) && !(CONTAINER_TAGS.has(child.tag) && child.tag !== 'svg')) return [];
      // A live effect's made copies aren't layers of their own: they follow the shapes they're made from.
      // An instance's drawing, though, is its layers, like Figma's: they show under the instance.
      if (attr(child, 'data-mvs-made') === 'symbol') return rows(child, depth);
      if (attr(child, 'data-mvs-made') !== undefined) return [];
      // While searching, only matching layers show, still in order (groups are searched inside too).
      if (q && !matches(child)) return child.tag === 'g' ? rows(child, depth) : [];
      const ids = shapesIn(doc, child);
      const isSel = ids.length > 0 && ids.every((i) => selected.has(i));
      // Inside a boolean group the shapes are never drawn themselves; their eye leaves them out of the result.
      const inBool = boolOf(node) !== null;
      // Like Figma, a picked group and its layers read as one block: the group strong, the layers inside lighter.
      const inPicked = node !== root && node.tag === 'g' && shapesIn(doc, node).every((i) => selected.has(i));
      const hidden = inBool ? attr(child, BOOL_OFF_ATTR) === 'true' : attr(child, 'visibility') === 'hidden';
      const locked = attr(child, LOCK_ATTR) === 'true';
      const dropClass = drop?.id === child.id ? ` is-drop-${drop.place}` : '';
      const isGroup = child.tag === 'g' && child.children.length > 0;
      order.push(child.id);
      const groupOpen = isGroup && (!folded.has(child.id) || !!q);
      return [
        <div
          key={child.id}
          role="treeitem"
          aria-selected={isSel}
          tabIndex={-1}
          data-layer-id={child.id}
          data-layer-group={child.tag === 'g' && child.children.length > 0}
          className={`mvs-layer${isSel ? ' is-selected' : ''}${isSel && inPicked ? ' is-sel-child' : ''}${hidden ? ' is-hidden' : ''}${locked ? ' is-locked' : ''}${componentKind(child) || inComponent(doc, child) ? ' is-component' : ''}${dropClass}`}
          aria-expanded={isGroup ? groupOpen : undefined}
          style={{ paddingLeft: (isGroup ? 2 : 26) + depth * 14 }}
          onPointerDown={(e) => {
            if (q) return;
            // Dragging a selected row moves the whole selection; any other row moves itself.
            startRowDrag(e, isSel && selection.ids.length > ids.length ? selection.ids : [child.id]);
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
            if (!isSel) onSelect({ ids, point: null });
          }}
        >
          {isGroup && <Caret open={groupOpen} onToggle={() => toggleFold(child.id)} />}
          <LayerIcon tag={layerIconTag(child)} />
          <RenameLabel
            className="mvs-layer-name"
            value={names.get(child.id) ?? ''}
            onRename={(next) => onRenameLayer(child.id, next)}
            autoEdit={renaming === child.id}
            onAutoEdit={onRenamingStarted}
          />
          <button
            type="button"
            className="mvs-layer-eye mvs-layer-lock"
            aria-label={locked ? 'Unlock' : 'Lock'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleLock(child.id, !locked);
            }}
          >
            <Lock on={locked} />
          </button>
          <button
            type="button"
            className="mvs-layer-eye"
            aria-label={hidden ? 'Show' : 'Hide'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleVisible(child.id, hidden);
            }}
          >
            <Eye off={hidden} />
          </button>
        </div>,
        ...(child.tag === 'g' && (groupOpen || !isGroup) ? rows(child, q ? depth : depth + 1) : []),
      ];
    });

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
              {pages.map((p) => (
                <div
                  key={p.id}
                  role="option"
                  aria-selected={p.id === pageId}
                  tabIndex={-1}
                  draggable
                  className={`mvs-page${p.id === pageId ? ' is-on' : ''}${pageDrag?.over === p.id && pageDrag.id !== p.id ? ' is-drop' : ''}`}
                  onClick={() => onOpenPage?.(p.id)}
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
              ))}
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
      <div className={`mvs-layers${dragging ? ' is-dragging' : ''}`} role="tree" aria-label="Icon layers">
        {frames.map((f) =>
          f.free ? (
            // A free layer (outside every artboard, like Figma's): its layers sit at the top level, no frame row.
            f.id === activeId ? (
              <div key={f.id} className="mvs-layer-free">
                {root && <WindowedRows items={blockEdges(rows(root, 0))} focusKey={renaming} />}
              </div>
            ) : (
              <div
                key={f.id}
                role="treeitem"
                aria-selected={false}
                tabIndex={-1}
                className="mvs-layer"
                style={{ paddingLeft: 26 }}
                onClick={() => onActivate(f.id)}
              >
                <LayerIcon tag={f.tag ?? 'path'} />
                <span className="mvs-layer-name">{f.name}</span>
              </div>
            )
          ) : f.id === activeId ? (
            <div key={f.id} className={`mvs-layer-frame${activeOn ? ' is-selected' : ''}`}>
              <div
                role="treeitem"
                aria-selected={activeOn}
                aria-expanded={open}
                tabIndex={-1}
                className={`mvs-layer mvs-layer--root${activeOn ? ' is-selected' : ''}`}
                onClick={(e) => frameClick(e, f.id, () => onSelect(FRAME_SELECTION))}
                // Right-click picks the icon first (like Figma), so its menu has Duplicate and Delete icon.
                onContextMenu={() => {
                  if (!activeOn) onSelect(FRAME_SELECTION);
                }}
              >
                <Caret open={open} onToggle={() => setCollapsed((c) => !c)} />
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
                    <WindowedRows items={list} focusKey={renaming} />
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
            <div
              key={f.id}
              role="treeitem"
              aria-selected={picked.includes(f.id)}
              aria-expanded="false"
              tabIndex={-1}
              className={`mvs-layer mvs-layer--root${picked.includes(f.id) ? ' is-selected is-picked' : ''}`}
              onClick={(e) => frameClick(e, f.id, () => onActivate(f.id))}
              onContextMenu={() => {
                if (!picked.includes(f.id)) onActivate(f.id);
              }}
            >
              <Caret
                open={false}
                onToggle={() => {
                  setCollapsed(false);
                  onActivate(f.id);
                }}
              />
              <FrameIcon />
              <span className="mvs-layer-name">{f.name}</span>
            </div>
          ),
        )}
      </div>
    </aside>
  );
}

function Caret({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={`mvs-layer-caret${open ? ' is-open' : ''}`}
      aria-label={open ? 'Hide layers' : 'Show layers'}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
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
    componentKind(child) ??
    (boolOf(child)
      ? `bool-${boolOf(child)}`
      : attr(child, 'data-mvs-text') !== undefined
        ? 'text'
        : attr(child, 'data-mvs-shape') === 'star'
          ? 'star'
          : // A picture layer (a rectangle with an image fill), like Figma's image icon.
            child.tag === 'rect' && /^url\(#mvs-img-/.test(attr(child, 'fill') ?? '')
            ? 'image'
            : // A turned rectangle or ellipse is still one (drawn as a path while turned).
              (attr(child, 'data-mvs-box')?.split(' ')[0] ?? child.tag))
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
    line: <path d="M5 19L19 5" />,
    // Figma's component marks: four diamonds for a main component, one for an instance.
    component: <path d="M12 3.5l2.6 2.6L12 8.7 9.4 6.1zM17.9 9.4l2.6 2.6-2.6 2.6-2.6-2.6zM6.1 9.4L8.7 12l-2.6 2.6L3.5 12zM12 15.3l2.6 2.6-2.6 2.6-2.6-2.6z" />,
    instance: <path d="M12 4.5l7.5 7.5-7.5 7.5L4.5 12z" />,
    polyline: <path d="M4 17l5-8 5 6 6-9" />,
    text: <path d="M6 6.5h12M12 6.5V18M9.5 18h5" />,
    star: <path d="M12 4.5l2.3 4.7 5.2.8-3.8 3.6.9 5.1L12 16.3l-4.6 2.4.9-5.1-3.8-3.6 5.2-.8z" />,
    polygon: <path d="M10.7 5.3c.6-1 2-1 2.6 0l6.2 11.2c.6 1-.2 2.5-1.3 2.5H5.8c-1.1 0-1.9-1.5-1.3-2.5z" />,
    g: <path d="M4 8a2 2 0 012-2h3.6c.5 0 1 .2 1.4.6L12.5 8H18a2 2 0 012 2v7a2 2 0 01-2 2H6a2 2 0 01-2-2z" />,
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
const LIST_ATTRS = ['visibility', BOOL_OFF_ATTR, 'data-mvs-bool', LOCK_ATTR, NAME_ATTR];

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
const classOf = (n: ReactNode) => (isValidElement<RowProps>(n) ? (n.props.className ?? '') : '');
const isSelChild = (n: ReactNode) => / is-sel-child\b/.test(classOf(n));

/**
 * Marks where a picked group's block of rows starts and ends (is-block-top, is-block-end), for its rounded corners.
 * This was CSS :has(+ …) on the row classes; Chrome then re-checked the page-wide html:has() rule on every row class
 * change and restyled the whole page (all 14,000 elements of a traced logo) as a point drag started.
 */
function blockEdges(items: ReactNode[]): ReactNode[] {
  return items.map((n, i) => {
    const cls = classOf(n);
    if (!/ is-selected\b/.test(cls)) return n;
    const nextIn = isSelChild(items[i + 1]);
    const extra = isSelChild(n) ? (nextIn ? '' : ' is-block-end') : nextIn ? ' is-block-top' : '';
    return extra ? cloneElement(n as ReactElement<RowProps>, { className: cls + extra }) : n;
  });
}
