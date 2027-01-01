'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { selectionBounds } from '@/lib/studio/edit';
import { parseSvg } from '@/lib/studio/svgDoc';
import type { Masters } from '@/lib/studio/symbols';

/** A component in a list. `thumb`: its picture. */
export type ComponentRow = { key: string; name: string; where: string; desc?: string; thumb?: string };

type Main = Masters extends Map<string, infer V> ? V : never;
const thumbs = new WeakMap<Main, string>();
/** A main component's picture, as an address an <img> can show (so its ids never meet the page's). */
export function thumbOf(main: Main): string {
  const had = thumbs.get(main);
  if (had !== undefined) return had;
  const look = (main.look ?? []).map(([k, v]) => ` ${k}="${v}"`).join('');
  const d = parseSvg(`<svg>${main.inner}</svg>`);
  const b = selectionBounds(
    d,
    d.shapes.map((n) => n.id),
  );
  const pad = b ? Math.max(b[2] - b[0], b[3] - b[1]) * 0.06 || 1 : 0;
  const url = b
    ? `data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" color="#e8e8ea" viewBox="${b[0] - pad} ${b[1] - pad} ${b[2] - b[0] + pad * 2} ${b[3] - b[1] + pad * 2}"><defs>${[...(main.defs?.values() ?? [])].join('')}</defs><g${look}>${main.inner}</g></svg>`,
      )}`
    : '';
  thumbs.set(main, url);
  return url;
}

const Mark = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3.5l2.6 2.6L12 8.7 9.4 6.1zM17.9 9.4l2.6 2.6-2.6 2.6-2.6-2.6zM6.1 9.4L8.7 12l-2.6 2.6L3.5 12zM12 15.3l2.6 2.6-2.6 2.6-2.6-2.6z" />
  </svg>
);
const Tile = ({ c }: { c: ComponentRow }) => (
  <span className="mvs-comp-tile">
    {/* eslint-disable-next-line @next/next/no-img-element -- a drawing made here, nothing to load */}
    {c.thumb ? <img src={c.thumb} alt="" draggable={false} /> : <Mark />}
  </span>
);

/** By name, then by what its description says, like Figma's search. */
const found = (list: ComponentRow[], q: string) => {
  const s = q.trim().toLowerCase();
  if (!s) return list;
  return [
    ...list.filter((c) => c.name.toLowerCase().includes(s)),
    ...list.filter((c) => !c.name.toLowerCase().includes(s) && c.desc?.toLowerCase().includes(s)),
  ];
};

/**
 * The file's components, like Figma's Assets: click one to place an instance, or drag it onto the canvas (with ⌥ over an
 * instance it takes that one's place). `focus` changes when the search should take the keyboard.
 */
export function ComponentsList({
  list,
  onInsert,
  onDrop,
  onOver,
  focus,
}: {
  list: ComponentRow[];
  onInsert: (key: string) => void;
  onDrop?: (key: string, x: number, y: number, swap: boolean) => void;
  /** Dragged there (`on` false: let go). */
  onOver?: (x: number, y: number, on: boolean) => void;
  focus?: number;
}) {
  const [q, setQ] = useState('');
  const [ghost, setGhost] = useState<{ c: ComponentRow; x: number; y: number } | null>(null);
  const dragged = useRef(false);
  /** When a row last placed an instance. */
  const lastInsert = useRef(0);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focus) return;
    search.current?.scrollIntoView({ block: 'nearest' });
    search.current?.focus();
  }, [focus]);
  const rows = found(list, q);
  const press = (e: React.PointerEvent, c: ComponentRow) => {
    dragged.current = false;
    if (e.button !== 0 || !onDrop) return;
    const [sx, sy] = [e.clientX, e.clientY];
    const move = (ev: PointerEvent) => {
      if (!dragged.current && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      dragged.current = true;
      setGhost({ c, x: ev.clientX, y: ev.clientY });
      onOver?.(ev.clientX, ev.clientY, !ev.altKey);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setGhost(null);
      onOver?.(0, 0, false);
      if (dragged.current && ev.type === 'pointerup') onDrop(c.key, ev.clientX, ev.clientY, ev.altKey);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  return (
    <>
      <input
        ref={search}
        className="mvs-field mvs-field--wide mvs-comp-search"
        placeholder="Search components"
        aria-label="Search components"
        spellCheck={false}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            setQ('');
            e.currentTarget.blur();
          }
          if (e.key === 'Enter' && rows[0]) onInsert(rows[0].key);
        }}
      />
      <div className="mvs-style-list">
        {rows.map((c) => (
          <button
            key={c.key}
            type="button"
            className="mvs-style-row mvs-comp-item"
            onPointerDown={(e) => press(e, c)}
            onClick={() => {
              // One instance per click: a double-click's second press (on a list that may have been redrawn) places nothing more.
              if (dragged.current || Date.now() - lastInsert.current < 400) return;
              lastInsert.current = Date.now();
              onInsert(c.key);
            }}
            aria-label={`Place ${c.name}`}
            title={c.desc}
          >
            <Tile c={c} />
            <span className="mvs-style-name">{c.name}</span>
            <span className="mvs-comp-where">{c.where}</span>
            <svg
              className="mvs-comp-add"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M12 6v12M6 12h12" />
            </svg>
          </button>
        ))}
        {!rows.length && <p className="mvs-side-hint">No component found</p>}
      </div>
      {ghost &&
        createPortal(
          <div className="mvs-comp-ghost" style={{ left: ghost.x, top: ghost.y }}>
            <Tile c={ghost.c} />
          </div>,
          document.body,
        )}
    </>
  );
}

/** Insert a component by name, like Figma's ⇧I: arrows and Enter; with ⌥ it takes the place of what's picked. */
export function ComponentPicker({
  list,
  canSwap,
  onPick,
  onClose,
}: {
  list: ComponentRow[];
  canSwap: boolean;
  onPick: (key: string, swap: boolean) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const rows = useMemo(() => found(list, q), [list, q]);
  const on = Math.min(at, rows.length - 1);
  const pick = (key: string | undefined, swap: boolean) => {
    if (!key) return;
    onPick(key, swap && canSwap);
    onClose();
  };
  return (
    <div className="mvs-rename-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="mvs-menu-pop mvs-comp-picker"
        role="dialog"
        aria-label="Insert component"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          else if (e.key === 'Enter') pick(rows[on]?.key, e.altKey);
          else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setAt(Math.max(0, Math.min(rows.length - 1, on + (e.key === 'ArrowDown' ? 1 : -1))));
          }
        }}
      >
        <input
          className="mvs-field mvs-field--wide"
          placeholder="Search components"
          aria-label="Search components"
          autoFocus
          spellCheck={false}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
        />
        <div className="mvs-comp-picks" role="listbox" aria-label="Components">
          {rows.map((c, i) => (
            <button
              key={c.key}
              type="button"
              role="option"
              aria-selected={i === on}
              className={`mvs-style-row mvs-comp-item${i === on ? ' is-on' : ''}`}
              ref={i === on ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              onPointerMove={() => i !== on && setAt(i)}
              onClick={(e) => pick(c.key, e.altKey)}
            >
              <Tile c={c} />
              <span className="mvs-style-name">{c.name}</span>
              <span className="mvs-comp-where">{c.where}</span>
            </button>
          ))}
          {!rows.length && <p className="mvs-side-hint">{list.length ? 'No component found' : 'This file has no components yet'}</p>}
        </div>
        {canSwap && <p className="mvs-side-hint">Hold ⌥ to replace what’s picked</p>}
      </div>
    </div>
  );
}

/** Rows put in order by dragging their grip, like Figma's properties. */
export function SortList({ items, onOrder }: { items: { key: string; node: ReactNode }[]; onOrder: (keys: string[]) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const press = (e: React.PointerEvent, from: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const rows = [...(box.current?.children ?? [])].map((el) => el.getBoundingClientRect());
    let to = from;
    const move = (ev: PointerEvent) => {
      to = rows.filter((r, i) => i !== from && ev.clientY > (r.top + r.bottom) / 2).length;
      setDrag({ from, to });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDrag(null);
      if (ev.type !== 'pointerup' || to === from) return;
      const keys = items.map((it) => it.key);
      keys.splice(to, 0, ...keys.splice(from, 1));
      onOrder(keys);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const mark = (i: number) => {
    if (!drag || drag.to === drag.from) return '';
    if (i === drag.from) return ' is-dragged';
    const at = drag.to > drag.from ? drag.to : drag.to - 1;
    return i === at || (at < 0 && i === 0) ? (at < 0 ? ' is-drop-before' : ' is-drop-after') : '';
  };
  return (
    <div ref={box} className="mvs-sort">
      {items.map((it, i) => (
        <div key={it.key} className={`mvs-sort-row${mark(i)}`}>
          {items.length > 1 && (
            <span className="mvs-sort-grip" title="Drag to reorder" onPointerDown={(e) => press(e, i)}>
              <svg width="8" height="14" viewBox="0 0 8 14" fill="currentColor" aria-hidden="true">
                {[2, 7, 12].flatMap((y) => [2, 6].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1" />))}
              </svg>
            </span>
          )}
          <div className="mvs-sort-body">{it.node}</div>
        </div>
      ))}
    </div>
  );
}
