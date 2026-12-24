'use client';

import { memo, useRef, useState, type ReactNode } from 'react';
import type { DropPlace } from '@/lib/studio/edit';
import { attr, CONTAINER_TAGS, LOCK_ATTR, NAME_ATTR, SHAPE_TAGS, type SvgDoc, type SvgNode } from '@/lib/studio/svgDoc';
import { FRAME_SELECTION, type Selection } from './StudioCanvas';
import { RenameLabel } from './RenameLabel';

/**
 * Left panel: the icon's elements as a layer list, top layer first like Figma. Click selects, Shift-click adds to
 * the selection, drag a row to restack it (or into a group), the eye hides and the padlock locks an element.
 */

type Props = {
  doc: SvgDoc;
  name: string;
  /** Every icon in the file, like Figma's frames; the active one shows its layers. */
  frames: { id: string; name: string }[];
  activeId: string;
  onActivate: (id: string) => void;
  onAddFrame: () => void;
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
};

/** Each layer's name: its lasting name, or "Path 1", "Circle 2"… numbered per kind in document order. */
export function layerNames(doc: SvgDoc): Map<number, string> {
  const counts = new Map<string, number>();
  const names = new Map<number, string>();
  for (const node of doc.nodes) {
    if (!SHAPE_TAGS.has(node.tag) && node.tag !== 'g') continue;
    const kind = node.tag === 'g' ? 'Group' : node.tag.charAt(0).toUpperCase() + node.tag.slice(1);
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
  onAddFrame,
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
}: Props) {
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
      // While searching, only matching layers show, still in order (groups are searched inside too).
      if (q && !matches(child)) return child.tag === 'g' ? rows(child, depth) : [];
      const ids = shapesIn(doc, child);
      const isSel = ids.length > 0 && ids.every((i) => selected.has(i));
      const hidden = attr(child, 'visibility') === 'hidden';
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
          className={`mvs-layer${isSel ? ' is-selected' : ''}${hidden ? ' is-hidden' : ''}${locked ? ' is-locked' : ''}${dropClass}`}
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
          <LayerIcon tag={child.tag} />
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
      <div className="mvs-side-tabs">
        <button type="button" className="is-on" aria-current="true">
          Layers
        </button>
        <button type="button" className="mvs-side-add" aria-label="New icon" onClick={onAddFrame}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M12 6v12M6 12h12" />
          </svg>
        </button>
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
      {/* (frameClick: ⌘-click adds or removes one icon, Shift-click picks the run from the last one clicked.) */}
      <div className={`mvs-layers${dragging ? ' is-dragging' : ''}`} role="tree" aria-label="Icon layers">
        {frames.map((f) =>
          f.id === activeId ? (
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
                (q ? (
                  rows(root, 1).length ? (
                    rows(root, 1)
                  ) : (
                    <p className="mvs-side-hint mvs-layers-empty">No layers match “{query.trim()}”.</p>
                  )
                ) : (
                  rows(root, 1)
                ))}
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

function LayerIcon({ tag }: { tag: string }) {
  const paths: Record<string, ReactNode> = {
    path: <path d="M4 18C8 4 16 20 20 6" />,
    circle: <circle cx="12" cy="12" r="7" />,
    ellipse: <ellipse cx="12" cy="12" rx="8" ry="5" />,
    rect: <rect x="5" y="5" width="14" height="14" rx="3" />,
    line: <path d="M5 19L19 5" />,
    polyline: <path d="M4 17l5-8 5 6 6-9" />,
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

function Eye({ off }: { off: boolean }) {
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

/** What the layer list shows from the drawing: each layer's kind, place, and hidden or locked state (not its shape). */
function layerKey(doc: SvgDoc): string {
  return doc.nodes.map((n) => `${n.id}:${n.tag}:${n.parent}:${attr(n, 'visibility') ?? ''}:${attr(n, LOCK_ATTR) ?? ''}:${attr(n, NAME_ATTR) ?? ''}`).join('|');
}

/**
 * The layer list, redrawn only when what it shows changes: dragging a point or a shape changes the drawing on
 * every move but not the list, so it stays still and the canvas keeps up with the pointer.
 */
export const LayersPanel = memo(LayersPanelView, (a, b) => {
  for (const k of Object.keys(b) as (keyof Props)[]) {
    if (k === 'doc') {
      if (a.doc !== b.doc && layerKey(a.doc) !== layerKey(b.doc)) return false;
    } else if (a[k] !== b[k]) return false;
  }
  return true;
});
