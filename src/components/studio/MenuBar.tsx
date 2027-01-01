'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** File / Edit / View / Share menus. Click opens; hovering moves between open menus. */

export type MenuItem =
  | {
      kind?: 'item';
      label: string;
      /** More about it, shown on hover. */
      title?: string;
      shortcut?: string;
      onSelect: () => void;
      disabled?: boolean;
      checked?: boolean;
      icon?: ReactNode;
      /** A side menu that opens on hover (onSelect is then not used). */
      items?: MenuItem[];
      /** Instead of an onSelect for each row of that side menu: the `value` of the one chosen. */
      onPick?: (value: string) => void;
      value?: string;
    }
  | { kind: 'separator' };

export type Menu = { label: string; items: MenuItem[] };

/** Rows that all do one thing with their `value`. */
export const pickRows = (items: MenuItem[], onPick?: (value: string) => void): MenuItem[] =>
  onPick ? items.map((it) => (it.kind !== 'separator' && it.value !== undefined ? { ...it, onSelect: () => onPick(it.value!) } : it)) : items;

const scrollTo = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

/** The rows of a menu; shared by the menu bar and the right-click menu so both look the same. */
export function MenuList({ items, onDone, at }: { items: MenuItem[]; onDone: () => void; at?: MenuItem }) {
  const [sub, setSub] = useState<{ label: string; row: DOMRect } | null>(null);
  // The check column only in menus that have checkable items (View), so others line up with the edge.
  const checks = items.some((it) => it.kind !== 'separator' && it.checked !== undefined);
  // No line at the start or end of a menu, and never two in a row (items that are left out leave none behind).
  const rows = items.filter((it, k) => it.kind !== 'separator' || (k > 0 && k < items.length - 1 && items[k + 1]?.kind !== 'separator'));
  return (
    <>
      {rows.map((item, k) =>
        item.kind === 'separator' ? (
          <div key={`s${k}`} className="mvs-menu-sep" role="separator" />
        ) : item.items ? (
          <div key={`${item.label}${k}`} className="mvs-menu-subrow">
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={sub?.label === item.label}
              className={`mvs-menu-item${sub?.label === item.label ? ' is-open' : ''}`}
              disabled={item.disabled}
              onPointerEnter={(e) => setSub({ label: item.label, row: e.currentTarget.getBoundingClientRect() })}
              onClick={(e) => setSub({ label: item.label, row: e.currentTarget.getBoundingClientRect() })}
            >
              {checks && <span className="mvs-menu-check" />}
              {item.icon && <span className="mvs-menu-icon">{item.icon}</span>}
              <span className="mvs-menu-label">{item.label}</span>
              <svg
                className="mvs-appmenu-more"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M10.2 8c1.5 1.4 2.6 2.6 3.2 3.3.4.4.4 1 0 1.4-.6.7-1.7 1.9-3.2 3.3" />
              </svg>
            </button>
            {sub?.label === item.label && <SideMenu row={sub.row} items={pickRows(item.items, item.onPick)} onDone={onDone} />}
          </div>
        ) : (
          <button
            key={`${item.label}${k}`}
            type="button"
            onPointerEnter={() => setSub(null)}
            role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.checked}
            className={`mvs-menu-item${at === item ? ' is-at' : ''}`}
            ref={at === item ? scrollTo : undefined}
            disabled={item.disabled}
            title={item.title}
            onClick={() => {
              onDone();
              item.onSelect();
            }}
          >
            {checks && <span className="mvs-menu-check">{item.checked ? <Check /> : null}</span>}
            {item.icon && <span className="mvs-menu-icon">{item.icon}</span>}
            <span className="mvs-menu-label">{item.label}</span>
            {item.shortcut && <kbd className="mvs-menu-kbd">{item.shortcut}</kbd>}
          </button>
        ),
      )}
    </>
  );
}

/** A side menu beside its row: to the right, or to the left when there's no room; kept inside the window. */
function SideMenu({ row, items, onDone }: { row: DOMRect; items: MenuItem[]; onDone: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const right = row.right + 10;
    const x = right + r.width + 8 > window.innerWidth ? Math.max(8, row.left - r.width - 10) : right;
    const y = Math.max(8, Math.min(row.top - 6, window.innerHeight - r.height - 8));
    setPos({ x, y });
  }, [row]);
  return (
    <div
      ref={ref}
      className="mvs-menu-pop mvs-context mvs-menu-side"
      role="menu"
      style={{ left: pos?.x ?? row.right, top: pos?.y ?? row.top, visibility: pos ? 'visible' : 'hidden' }}
    >
      <MenuList items={items} onDone={onDone} />
    </div>
  );
}

/** Right-click menu at the pointer, in the same style as the menu bar. Kept inside the window. */
export function ContextMenu({
  at,
  items,
  onClose,
  onlyActive,
}: {
  at: { x: number; y: number } | null;
  items: MenuItem[];
  onClose: () => void;
  /** Leave out greyed rows, as Figma does on a shape's menu. */
  onlyActive?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!at || !el) return;
    const r = el.getBoundingClientRect();
    const x = Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8));
    // Below the pointer if it fits, else above it, and always inside the window (a tall menu scrolls).
    const y = Math.max(8, Math.min(at.y + r.height + 8 > window.innerHeight ? at.y - r.height : at.y, window.innerHeight - r.height - 8));
    setPos({ x, y });
  }, [at]);

  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      // Esc only closes the menu; it doesn't also step out of the selection.
      if (e.type === 'keydown') e.stopPropagation();
      if ((e.type === 'pointerdown' || e.type === 'wheel') && ref.current?.contains(e.target as Node)) return;
      // The press that closes the menu only closes it: it doesn't also pick or draw on the canvas, like Figma.
      if (e.type === 'pointerdown' && (e.target as Element | null)?.closest?.('.mvs-viewport')) e.stopPropagation();
      onClose();
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    window.addEventListener('wheel', close, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('wheel', close);
    };
  }, [at, onClose]);

  if (!at) return null;
  const p = pos ?? at;
  return (
    <div
      ref={ref}
      className="mvs-menu-pop mvs-context"
      role="menu"
      style={{ left: p.x, top: p.y, visibility: pos ? 'visible' : 'hidden' }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <MenuList items={onlyActive ? items.filter((it) => it.kind === 'separator' || !it.disabled) : items} onDone={onClose} />
    </div>
  );
}

export function MenuBar({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open === null) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div className="mvs-menubar" ref={ref} role="menubar">
      {menus.map((menu, i) => (
        <div key={menu.label} className="mvs-menu">
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === i}
            className={`mvs-menu-btn${open === i ? ' is-open' : ''}`}
            onClick={() => setOpen(open === i ? null : i)}
            onPointerEnter={() => open !== null && setOpen(i)}
          >
            {menu.label}
          </button>
          {open === i && (
            <div className="mvs-menu-pop" role="menu">
              <MenuList items={menu.items} onDone={() => setOpen(null)} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Framer-style app menu: one pill (logo, name, arrow) that opens a single menu;
 * File / Edit / View / Share open as side menus on hover or click.
 */
type Item = Extract<MenuItem, { label: string }>;

/**
 * The menu behind the logo pill, laid out like Framer's: a search box that finds any command
 * (⌘K opens it), quick links, then File / Edit / View… with their items in side menus.
 * A group with nothing usable right now is greyed out.
 */
export function AppMenu({ logo, name, quick, menus }: { logo: ReactNode; name: string; quick: MenuItem[]; menus: Menu[] }) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  /** The row the arrow keys are on, of the commands found. */
  const [at, setAt] = useState(0);
  const ref = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const show = (next: boolean) => {
    setOpen(next);
    setSub(null);
    setQuery('');
  };

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const close = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      // Esc only closes the menu; it doesn't also step out of the selection.
      if (e.type === 'keydown') e.stopPropagation();
      if (e.type === 'pointerdown' && ref.current?.contains(e.target as Node)) return;
      setOpen(false);
      setSub(null);
      setQuery('');
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
    };
  }, [open]);

  // ⌘K / Ctrl+K: open the menu with the search ready, like Framer's Quick actions.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyK' || e.code === 'Slash')) {
        e.preventDefault();
        setOpen((v) => !v);
        setSub(null);
        setQuery('');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const done = () => show(false);
  const isItem = (it: MenuItem): it is Item => it.kind !== 'separator';
  const q = query.trim().toLowerCase();
  // Search: every command by name, with the group it lives in.
  const found: Item[] = q
    ? [
        ...quick.filter(isItem),
        ...menus.flatMap((m) =>
          m.items.filter(isItem).flatMap((it) =>
            it.items && !it.disabled
              ? pickRows(it.items, it.onPick)
                  .filter(isItem)
                  .map((s) => ({ ...s, label: `${it.label}: ${s.label}`, shortcut: s.shortcut ?? m.label }))
              : [{ ...it, shortcut: it.shortcut ?? m.label }],
          ),
        ),
      ].filter((it) => it.label.toLowerCase().includes(q))
    : [];

  return (
    <div className="mvs-appmenu" ref={ref}>
      <button type="button" className={`mvs-appmenu-btn${open ? ' is-open' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => show(!open)}>
        {logo}
        <span>{name}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M8 10.2c1.4 1.5 2.6 2.6 3.3 3.2.4.4 1 .4 1.4 0 .7-.6 1.9-1.7 3.3-3.2" />
        </svg>
      </button>
      {open && (
        <div className="mvs-menu-pop mvs-appmenu-pop" role="menu">
          <label className="mvs-appmenu-search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="M16 16l4 4" />
            </svg>
            <input
              ref={searchRef}
              value={query}
              placeholder="Type to search…"
              aria-label="Search commands"
              spellCheck={false}
              onChange={(e) => {
                setQuery(e.target.value);
                setAt(0);
                setSub(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') return;
                e.stopPropagation(); // typing never triggers editor shortcuts
                const usable = found.filter((it) => !it.disabled);
                if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && usable.length) {
                  e.preventDefault();
                  setAt((v) => (Math.min(v, usable.length - 1) + (e.key === 'ArrowDown' ? 1 : usable.length - 1)) % usable.length);
                }
                const first = usable[Math.min(at, usable.length - 1)];
                if (e.key === 'Enter' && first) {
                  done();
                  first.onSelect();
                }
              }}
            />
          </label>
          <div className="mvs-menu-sep" role="separator" />
          {q ? (
            found.length ? (
              <div className="mvs-appmenu-found">
                <MenuList items={found} onDone={done} at={found.filter((it) => !it.disabled)[Math.min(at, found.filter((it) => !it.disabled).length - 1)]} />
              </div>
            ) : (
              <p className="mvs-appmenu-empty">No commands match “{query.trim()}”.</p>
            )
          ) : (
            <>
              {quick.length > 0 && (
                <>
                  <div onPointerEnter={() => setSub(null)}>
                    <MenuList items={quick} onDone={done} />
                  </div>
                  <div className="mvs-menu-sep" role="separator" />
                </>
              )}
              {menus.map((menu, i) => {
                const off = menu.items.filter(isItem).every((it) => it.disabled);
                return (
                  <div key={menu.label} className="mvs-appmenu-row" onPointerEnter={() => setSub(off ? null : i)}>
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      aria-expanded={sub === i}
                      disabled={off}
                      className={`mvs-menu-item${sub === i ? ' is-open' : ''}`}
                      onClick={() => setSub(i)}
                    >
                      <span className="mvs-menu-label">{menu.label}</span>
                      <svg
                        className="mvs-appmenu-more"
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <path d="M10.2 8c1.5 1.4 2.6 2.6 3.2 3.3.4.4.4 1 0 1.4-.6.7-1.7 1.9-3.2 3.3" />
                      </svg>
                    </button>
                    {sub === i && (
                      <div className="mvs-menu-pop mvs-appmenu-sub" role="menu">
                        <MenuList items={menu.items} onDone={done} />
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 12.5l3.6 3.4c.3.3.8.3 1.1 0l6.3-7.4" />
    </svg>
  );
}

/* ------------------------------------------------------------ tool icons */

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const ToolIcon = {
  // Boolean shapes: two overlapping rounded squares, the kept area filled, like Figma's icons.
  union: () => (
    <Glyph>
      <path
        d="M5.5 4.5h7a1 1 0 011 1v4h4a1 1 0 011 1v8a1 1 0 01-1 1h-8a1 1 0 01-1-1v-4h-3a1 1 0 01-1-1v-8a1 1 0 011-1z"
        fill="currentColor"
        fillOpacity="0.25"
      />
    </Glyph>
  ),
  subtract: () => (
    <Glyph>
      <path d="M5.5 4.5h7a1 1 0 011 1v4h-3a1 1 0 00-1 1v4h-4a1 1 0 01-1-1v-8a1 1 0 011-1z" fill="currentColor" fillOpacity="0.25" />
      <rect x="9.5" y="9.5" width="9" height="9" rx="1" strokeDasharray="2 2" />
    </Glyph>
  ),
  intersect: () => (
    <Glyph>
      <rect x="4.5" y="4.5" width="9" height="9" rx="1" strokeDasharray="2 2" />
      <rect x="9.5" y="9.5" width="9" height="9" rx="1" strokeDasharray="2 2" />
      <rect x="9.5" y="9.5" width="4" height="4" fill="currentColor" fillOpacity="0.4" stroke="none" />
    </Glyph>
  ),
  exclude: () => (
    <Glyph>
      <path
        d="M5.5 4.5h7a1 1 0 011 1v4h-3a1 1 0 00-1 1v4h-4a1 1 0 01-1-1v-8a1 1 0 011-1zM18.5 10.5v8a1 1 0 01-1 1h-7a1 1 0 01-1-1v-4h3a1 1 0 001-1v-4h4a1 1 0 011 1z"
        fill="currentColor"
        fillOpacity="0.25"
      />
    </Glyph>
  ),
  rect: () => (
    <Glyph>
      <rect x="4.5" y="4.5" width="15" height="15" rx="2.5" />
    </Glyph>
  ),
  polygon: () => (
    <Glyph>
      <path d="M12 4.5l7.6 13.4c.3.6-.1 1.1-.7 1.1H5.1c-.6 0-1-.5-.7-1.1z" />
    </Glyph>
  ),
  star: () => (
    <Glyph>
      <path d="M12 4l2.4 5.1 5.6.7-4.1 3.8 1.1 5.5L12 16.4l-5 2.7 1.1-5.5L4 9.8l5.6-.7z" />
    </Glyph>
  ),
  ellipse: () => (
    <Glyph>
      <circle cx="12" cy="12" r="7.5" />
    </Glyph>
  ),
  line: () => (
    <Glyph>
      <path d="M5.5 18.5l13-13" />
    </Glyph>
  ),
  arrow: () => (
    <Glyph>
      <path d="M5.5 18.5l13-13M10 5.5h8.5V14" />
    </Glyph>
  ),
  slice: () => (
    <Glyph>
      <path d="M5 9V6.5A1.5 1.5 0 016.5 5H9M15 5h2.5A1.5 1.5 0 0119 6.5V9M19 15v2.5a1.5 1.5 0 01-1.5 1.5H15M9 19H6.5A1.5 1.5 0 015 17.5V15" />
      <path d="M9.5 14.5l5-5" />
    </Glyph>
  ),
  roundrect: () => (
    <Glyph>
      <rect x="4.5" y="6.5" width="15" height="11" rx="4" />
    </Glyph>
  ),
  arc: () => (
    <Glyph>
      <path d="M5.5 18.5A13 13 0 0 1 18.5 5.5" />
    </Glyph>
  ),
  spiral: () => (
    <Glyph>
      <path d="M12 12.5c.8 0 1.2-.8.9-1.5-.4-1-1.8-1.1-2.6-.4-1.2 1-1 3 .3 3.9 1.7 1.2 4.1.6 5-1.2 1.1-2.2.1-4.9-2.1-5.9-2.7-1.2-5.9.2-6.9 3-1.1 3.2.8 6.6 4 7.5" />
    </Glyph>
  ),
  grid: () => (
    <Glyph>
      <path d="M4.5 4.5h15v15h-15zM9.5 4.5v15M14.5 4.5v15M4.5 9.5h15M4.5 14.5h15" />
    </Glyph>
  ),
  polar: () => (
    <Glyph>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3.5" />
      <path d="M12 4.5v15M4.5 12h15" />
    </Glyph>
  ),
  pencil: () => (
    <Glyph>
      <path d="M5 19l1-4L16 5l3 3L9 18zM14 7l3 3" />
    </Glyph>
  ),
  brush: () => (
    <Glyph>
      <path d="M19 5l-7.5 8M11.5 13c-2 0-3.5 1.4-3.5 3.3 0 1.3-1 2.2-2.5 2.2 2.6 1.5 7.8 1 7.8-3 0-1-.8-2.5-1.8-2.5z" />
    </Glyph>
  ),
  blob: () => (
    <Glyph>
      <path d="M6 15c-1.5-3 .5-6.5 4-6.5 2.5 0 3 1.5 5 1.5 3 0 4.5 2.5 3.5 5S14 19 11.5 18 7.4 17.8 6 15z" fill="currentColor" fillOpacity="0.25" />
    </Glyph>
  ),
  curve: () => (
    <Glyph>
      <path d="M4.5 17c3-8 6-8 7.5-5s4.5 3 7.5-5" />
      <circle cx="4.5" cy="17" r="1.3" fill="currentColor" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      <circle cx="19.5" cy="7" r="1.3" fill="currentColor" />
    </Glyph>
  ),
  knife: () => (
    <Glyph>
      <path d="M4.5 19.5 17 7c1.2-1.2 3-.4 2.6 1.3-.6 2.6-3.3 5.2-6.6 6.2L9 15.8" />
    </Glyph>
  ),
  plus: () => (
    <Glyph>
      <path d="M12 5v14M5 12h14" />
    </Glyph>
  ),
  // The Artboard tool: the same # as an artboard in the layers, like Figma's Frame tool.
  artboard: () => (
    <Glyph>
      <path d="M8 4v16M16 4v16M4 8h16M4 16h16" />
    </Glyph>
  ),
  frame: () => (
    <Glyph>
      <path d="M5 9V6.5A1.5 1.5 0 0 1 6.5 5H9M15 5h2.5A1.5 1.5 0 0 1 19 6.5V9M19 15v2.5a1.5 1.5 0 0 1-1.5 1.5H15M9 19H6.5A1.5 1.5 0 0 1 5 17.5V15" />
    </Glyph>
  ),
  shapes: () => (
    <Glyph>
      <path d="M12 5 19.5 18h-15z" />
    </Glyph>
  ),
  symmetry: () => (
    <Glyph>
      <path d="M12 3.5v17" strokeDasharray="2 2" />
      <path d="M9.5 7L4.5 12l5 5zM14.5 7l5 5-5 5z" />
    </Glyph>
  ),
  select: () => (
    <Glyph>
      {/* Soft cursor drawn on a 14 grid, fitted into the 24 grid with the same margin as the other icons. */}
      <g transform="translate(3.6 3.6) scale(1.2)">
        <path
          d="M13.246 4.973c0-1.126-10.832-5.333-12.222-3.945C-.362 2.413 3.902 13.25 5.02 13.25c1.303 0 2.068-4.965 2.377-5.854c.886-.313 5.849-1.115 5.849-2.423"
          strokeWidth="1.42"
        />
      </g>
    </Glyph>
  ),
  text: () => (
    <Glyph>
      <path d="M5.5 6.5V5h13v1.5M12 5v14M9.5 19h5" />
    </Glyph>
  ),
  pen: () => (
    <Glyph>
      {/* Pen nib with its point at the top-left (your icon), scaled in a little. */}
      <g transform="translate(12 12) scale(0.9) translate(-12 -12)" strokeWidth="1.9">
        <path d="M12.1369 11.6987L3.38802 2.94986M21.4382 14.3395L18.615 6.3613C18.5134 6.0734 18.339 5.8167 18.1088 5.61612C17.8786 5.41555 17.6004 5.27792 17.3013 5.21661L4.59926 2.58782C4.38341 2.54341 4.15992 2.55329 3.94883 2.61656C3.73775 2.67984 3.54567 2.79454 3.38985 2.95036C3.23403 3.10618 3.11933 3.29826 3.05605 3.50934C2.99278 3.72043 2.9829 3.94392 3.02731 4.15977L5.6561 16.8618C5.78121 17.4701 6.21646 17.9666 6.80079 18.1755L14.779 21L21.4382 14.3395Z" />
        <path
          d="M12.1369 10.3677C12.4899 10.3677 12.8285 10.508 13.0781 10.7576C13.3277 11.0072 13.4679 11.3457 13.4679 11.6988C13.4679 12.0518 13.3277 12.3903 13.0781 12.6399C12.8285 12.8896 12.4899 13.0298 12.1369 13.0298C11.7839 13.0298 11.4453 12.8896 11.1957 12.6399C10.9461 12.3903 10.8059 12.0518 10.8059 11.6988C10.8059 11.3457 10.9461 11.0072 11.1957 10.7576C11.4453 10.508 11.7839 10.3677 12.1369 10.3677Z"
          fill="currentColor"
          stroke="none"
        />
      </g>
    </Glyph>
  ),
  delete: () => (
    <Glyph>
      <path d="M4.5 7h15M9.5 7V5.5c0-.8.7-1.5 1.5-1.5h2c.8 0 1.5.7 1.5 1.5V7M6.5 7l.8 11.2c.1 1 .9 1.8 2 1.8h5.4c1.1 0 1.9-.8 2-1.8L17.5 7" />
    </Glyph>
  ),
  split: () => (
    <Glyph>
      <circle cx="7" cy="17.5" r="2.6" />
      <circle cx="17" cy="17.5" r="2.6" />
      <path d="M8.7 15.5c2-3.4 4.1-6.8 6.6-10.5M15.3 15.5c-2-3.4-4.1-6.8-6.6-10.5" />
    </Glyph>
  ),
  join: () => (
    <Glyph>
      <path d="M4 6h3a3 3 0 013 3v6a3 3 0 01-3 3H4M20 6h-3a3 3 0 00-3 3v6a3 3 0 003 3h3M10 12h4" />
    </Glyph>
  ),
  duplicate: () => (
    <Glyph>
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 4H6.5A2.5 2.5 0 004 6.5V16" />
    </Glyph>
  ),
  toPath: () => (
    <Glyph>
      {/* Drawn on an 80 grid; scaled to 24 with the toolbar's line weight. */}
      <g transform="scale(0.3)" strokeWidth="5.67">
        <path d="M34.928 60H47.5a8.5 8.5 0 0 0 0-17h-20C21.149 43 16 37.851 16 31.5S21.149 20 27.5 20h21.572" />
        <path d="M24.536 66a6.928 6.928 0 1 0 6.928-12a6.928 6.928 0 0 0-6.928 12m28-40a6.928 6.928 0 1 0 6.928-12a6.928 6.928 0 0 0-6.928 12" />
      </g>
    </Glyph>
  ),
  toStroke: () => (
    <Glyph>
      {/* A filled outline (the capsule) and the single line down its middle that it becomes. */}
      <path d="M7 7.5h10a4.5 4.5 0 0 1 0 9H7a4.5 4.5 0 0 1 0-9Z" />
      <path d="M7.5 12h9" />
    </Glyph>
  ),
  flipH: () => (
    <Glyph>
      {/* Two soft halves mirrored across a dashed line. */}
      <path d="M12 3.5v2M12 9v2M12 14.5v2M12 20v.5" />
      <path d="M9 7.6v8.8c0 .9-1.1 1.3-1.7.6l-3.6-4.3c-.4-.4-.4-1 0-1.4l3.6-4.3c.6-.7 1.7-.3 1.7.6z" />
      <path d="M15 7.6v8.8c0 .9 1.1 1.3 1.7.6l3.6-4.3c.4-.4.4-1 0-1.4l-3.6-4.3c-.6-.7-1.7-.3-1.7.6z" />
    </Glyph>
  ),
  flipV: () => (
    <Glyph>
      <g transform="rotate(90 12 12)">
        {/* Two soft halves mirrored across a dashed line. */}
        <path d="M12 3.5v2M12 9v2M12 14.5v2M12 20v.5" />
        <path d="M9 7.6v8.8c0 .9-1.1 1.3-1.7.6l-3.6-4.3c-.4-.4-.4-1 0-1.4l3.6-4.3c.6-.7 1.7-.3 1.7.6z" />
        <path d="M15 7.6v8.8c0 .9 1.1 1.3 1.7.6l3.6-4.3c.4-.4.4-1 0-1.4l-3.6-4.3c-.6-.7-1.7-.3-1.7.6z" />
      </g>
    </Glyph>
  ),
  tidy: () => (
    <Glyph>
      <path d="M4 20L15 9M13 5l1-2 1 2 2 1-2 1-1 2-1-2-2-1zM19 11l.7-1.3L21 9l-1.3-.7L19 7l-.7 1.3L17 9l1.3.7zM7 6l.5-1 .5 1 1 .5-1 .5-.5 1-.5-1-1-.5z" />
    </Glyph>
  ),
  copy: () => (
    <Glyph>
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 4H6.5A2.5 2.5 0 004 6.5V16" />
    </Glyph>
  ),
  download: () => (
    <Glyph>
      <path d="M12 4v10.5M7.5 10.5l3.8 3.8c.4.4 1 .4 1.4 0l3.8-3.8M5 19.5h14" />
    </Glyph>
  ),
  // Scale tool: a small square growing into a big one from its corner.
  scale: () => (
    <Glyph>
      <rect x="4.5" y="11.5" width="8" height="8" rx="1" />
      <path d="M12.5 4.5h7v7M19.5 4.5l-7 7M12.5 7.5v4h4" />
    </Glyph>
  ),
  hand: () => (
    <Glyph>
      <g transform="translate(0.5 0)">
        <path d="M7 11.5V14m0-2.5v-6a1.5 1.5 0 1 1 3 0m-3 6a1.5 1.5 0 0 0-3 0v2a7.5 7.5 0 0 0 15 0v-5a1.5 1.5 0 0 0-3 0m-6-3V11m0-5.5v-1a1.5 1.5 0 0 1 3 0v1m0 0V11m0-5.5a1.5 1.5 0 0 1 3 0v3m0 0V11" />
      </g>
    </Glyph>
  ),
  undo: () => (
    <Glyph>
      <path d="M8.5 13.5L4.7 9.7a1 1 0 010-1.4L8.5 4.5M5 9h9a6 6 0 010 12h-2.5" />
    </Glyph>
  ),
  redo: () => (
    <Glyph>
      <path d="M15.5 13.5l3.8-3.8a1 1 0 000-1.4L15.5 4.5M19 9h-9a6 6 0 000 12h2.5" />
    </Glyph>
  ),
  link: () => (
    <Glyph>
      <path d="M10 14l4-4M8.5 11.5L6 14a3 3 0 004 4l2.5-2.5M15.5 12.5L18 10a3 3 0 00-4-4l-2.5 2.5" />
    </Glyph>
  ),
};
