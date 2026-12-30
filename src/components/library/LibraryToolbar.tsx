'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import { NO_RECOLOR } from '@/hooks/useDisplaySettings';
import type { CategoryConfig } from '@/lib/config/categories';
import { ModalPortal } from './ModalPortal';
import { PALETTE_HUES } from '@/lib/inspirations/hues';

/**
 * Search pill, category dropdown and the global recolor control — port of
 * `.mi-toolbar` in the three library pages.
 *
 * The search input is uncontrolled-with-a-mirror: it holds its own draft so
 * typing stays responsive, and only commits to the URL after a pause. Without
 * the debounce every keystroke would be a router navigation and an API call.
 */

const SEARCH_DEBOUNCE_MS = 300;

// The same nine colours as the Inspirations colour filter (lib/inspirations/hues).
const RECOLOR_SWATCHES = PALETTE_HUES.map((hue) => ({
  color: hue.swatch.toUpperCase(),
  title: hue.id === 'mono' ? 'Black' : hue.label,
}));

/**
 * Human-readable names for common recolor swatches — reference
 * (motvin-icons.js:2843-2860) shows the name when it exists, the raw hex
 * otherwise. Keeps the pill readable ("Red" over "#DC2626").
 */
const COLOR_NAMES: Record<string, string> = {
  '#000000': 'Black',
  '#0F1116': 'Ink',
  '#0F172A': 'Slate',
  '#111827': 'Charcoal',
  '#1F2937': 'Steel',
  '#374151': 'Graphite',
  '#0EA5E9': 'Sky',
  '#2563EB': 'Blue',
  '#5C4AE4': 'Accent',
  '#7C3AED': 'Violet',
  '#16A34A': 'Green',
  '#DC2626': 'Red',
  '#D97706': 'Amber',
  '#6B7280': 'Grey',
  '#FFFFFF': 'White',
  // The Inspirations palette (RECOLOR_SWATCHES).
  ...Object.fromEntries(PALETTE_HUES.map((hue) => [hue.swatch.toUpperCase(), hue.id === 'mono' ? 'Black' : hue.label])),
};

/**
 * Below this width the pill leaves the input ~190px wide, which truncates the
 * full-count placeholder — so it falls back to a short label.
 */
const COMPACT_PLACEHOLDER_WIDTH = 560;

type Props = {
  config: CategoryConfig;
  /** Library size, shown in the placeholder. */
  totalItems: number;
  query: string;
  onQueryChange: (query: string) => void;
  categories: string[];
  /** Per-category counts — used to render the badge on each menu item. */
  categoryCounts?: Record<string, number>;
  activeCategory: string | null;
  onCategoryChange: (category: string | null) => void;
  color: string;
  onColorChange: (color: string) => void;
  onColorReset: () => void;
};

export function LibraryToolbar({
  config,
  totalItems,
  query,
  onQueryChange,
  categories,
  categoryCounts = {},
  activeCategory,
  onCategoryChange,
  color,
  onColorChange,
  onColorReset,
}: Props) {
  const [draft, setDraft] = useState(query);
  const [catMenuOpen, setCatMenuOpen] = useState(false);
  const [recolorOpen, setRecolorOpen] = useState(false);
  const [recolorPos, setRecolorPos] = useState<{ top: number; left: number } | null>(null);
  const [hexDraft, setHexDraft] = useState(color === NO_RECOLOR ? '' : color);
  // Starts compact so the server render doesn't assume a width; the effect
  // below corrects it before paint on wider viewports.
  const [compact, setCompact] = useState(true);

  const catRef = useRef<HTMLDivElement>(null);
  const recolorRef = useRef<HTMLDivElement>(null);
  const recolorMenuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [pillActive, setPillActive] = useState(false);

  // Keep the draft in step when the query changes from elsewhere — a back
  // navigation, or the category dropdown clearing it. This is React's
  // adjust-state-during-render pattern: state, not a ref, so the re-render
  // happens before anything is painted.
  const [lastQuery, setLastQuery] = useState(query);
  if (lastQuery !== query) {
    setLastQuery(query);
    if (draft !== query) setDraft(query);
  }

  useEffect(() => {
    if (draft === query) return;
    const timer = setTimeout(() => onQueryChange(draft), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [draft, query, onQueryChange]);

  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${COMPACT_PLACEHOLDER_WIDTH}px)`);
    const sync = () => setCompact(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  /**
   * Toggle `.is-scrolled` on the toolbar wrapper once the main column scrolls
   * past 8 px. That class is defined in library.css:926 (and 4482 for mobile)
   * and adds vertical padding so the sticky toolbar sits away from both the
   * top of the viewport and the scrolled content. Port of the handler at
   * icons.html:1938-1948.
   */
  useEffect(() => {
    const wrap = document.querySelector<HTMLElement>('.mi-toolbar-wrapper');
    if (!wrap) return;
    // The page itself scrolls now (not .mi-main).
    const onScroll = () => {
      wrap.classList.toggle('is-scrolled', window.scrollY > 8);
    };
    // Reflect the current scroll position on mount so a mid-scroll navigation
    // doesn't paint one frame at the default padding.
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  /**
   * Scroll `.mi-main` so the toolbar sits at the top of the viewport — port of
   * revealSearchToolbar() in motvin-icons.js:2983-2989. Called on search-pill
   * click and on input focus.
   */
  const revealSearchToolbar = useCallback(() => {
    const wrap = wrapperRef.current;
    if (!wrap) return;
    // The page scrolls; bring the search row fully into view if it's partly above the top.
    const top = wrap.getBoundingClientRect().top;
    if (top < 0) window.scrollBy({ top, behavior: 'smooth' });
  }, []);

  /**
   * Outside-pointerdown drops `.is-active` from the pill — matches
   * motvin-icons.js:2999-3002. Uses pointerdown so it fires before click,
   * which lets a fresh focus on a different pill area still register.
   */
  useEffect(() => {
    if (!pillActive) return;
    const onDown = (e: PointerEvent) => {
      if (!pillRef.current?.contains(e.target as Node)) setPillActive(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [pillActive]);

  // ⌘K / Ctrl+K focuses search, as the shortcut hint in the pill advertises.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
      if (e.key === 'Escape') setCatMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!catRef.current?.contains(target)) setCatMenuOpen(false);
      // The menu is portalled out of the wrap, so it needs its own check.
      if (!recolorRef.current?.contains(target) && !recolorMenuRef.current?.contains(target)) {
        setRecolorOpen(false);
      }
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  /**
   * The menu is portalled to <body> and placed against the button: inside the
   * toolbar, `.mi-main { overflow: hidden }` cut off its shadow, and the
   * toolbar's backdrop-filter traps fixed children, so it can't escape from
   * there. Right edges line up with the button, as the menu always sat on
   * desktop; where that would run off the left edge (phones, where Recolor
   * starts its own row) the left edges line up instead.
   */
  useLayoutEffect(() => {
    if (!recolorOpen) return;
    const place = () => {
      const wrap = recolorRef.current;
      const menu = recolorMenuRef.current;
      if (!wrap || !menu) return;
      const button = wrap.getBoundingClientRect();
      const width = menu.offsetWidth;
      const gutter = 12;
      let left = button.right - width;
      if (left < gutter) left = button.left;
      left = Math.max(gutter, Math.min(left, document.documentElement.clientWidth - gutter - width));
      setRecolorPos({ top: button.bottom + 14, left });
    };
    place();
    // Capture catches .mi-main's own scrolling as well as the page's.
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [recolorOpen]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onQueryChange(draft);
  };

  const applyHex = (value: string) => {
    setHexDraft(value);
    // Only commit a complete hex, so the grid doesn't flicker through
    // "#2", "#25", "#256"… as it's typed.
    if (/^#[0-9a-f]{6}$/i.test(value)) onColorChange(value);
  };

  const recolorActive = color !== NO_RECOLOR;
  const capitalizedNoun =
    config.nounPlural.charAt(0).toUpperCase() + config.nounPlural.slice(1);

  return (
    // Turbopack's CSS pipeline strips `backdrop-filter` off this specific rule
    // (verified: same property survives on .mi-canvas-tool, .mi-pagination-bar,
    // etc.), so we set it inline to force the glass effect that library.css:921
    // is supposed to provide.
    <div
      className="mi-toolbar-wrapper"
      ref={wrapperRef}
      style={{
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
      }}
    >
      <div className="mi-toolbar">
        <div
          ref={pillRef}
          className={`mi-search-pill${pillActive ? ' is-active' : ''}`}
          style={{ position: 'relative' }}
          onClickCapture={(e) => {
            // Legacy uses capture so the click still fires even when the
            // target is a nested control. Clicking the clear button is
            // exempt — it needs its own onClick to still run.
            if ((e.target as HTMLElement).closest('#search-clear')) return;
            setPillActive(true);
            revealSearchToolbar();
          }}
        >
          {/* Category dropdown */}
          <div
            className="mi-cat-dropdown"
            id="cat-dropdown"
            role="button"
            tabIndex={0}
            aria-haspopup="listbox"
            aria-expanded={catMenuOpen}
            ref={catRef}
            onClick={() => setCatMenuOpen((open) => !open)}
          >
            <span className="mi-cat-dropdown-label">Category:</span>
            <span className="mi-cat-dropdown-val" id="cat-dropdown-val">
              {/* "All", not "All Logos": the box is a fixed width, and the page already names the library. */}
              {activeCategory ?? 'All'}
            </span>
            <img src="/ASSET/Icons/icon-down-arrow.svg" className="mi-cat-icon" alt="" />
          </div>

          <div
            className={`mi-category-menu${catMenuOpen ? ' is-open' : ''}`}
            id="cat-menu"
            role="listbox"
          >
            <div className="mi-category-menu-inner" id="cat-menu-list">
              {/* Every menu item wraps its label + count in the .mi-category-menu-label
                  / .mi-category-menu-badge spans the legacy CSS keys off — otherwise
                  the badge doesn't align and the active state loses its highlight. */}
              <div
                className={`mi-category-menu-item${activeCategory === null ? ' is-active' : ''}`}
                role="option"
                aria-selected={activeCategory === null}
                onClick={() => {
                  onCategoryChange(null);
                  setCatMenuOpen(false);
                }}
              >
                <span className="mi-category-menu-label">All {capitalizedNoun}</span>
                <span className="mi-category-menu-badge">{totalItems.toLocaleString()}</span>
              </div>
              {categories.map((name) => (
                <div
                  key={name}
                  className={`mi-category-menu-item${activeCategory === name ? ' is-active' : ''}`}
                  role="option"
                  aria-selected={activeCategory === name}
                  onClick={() => {
                    onCategoryChange(name);
                    setCatMenuOpen(false);
                  }}
                >
                  <span className="mi-category-menu-label">{name}</span>
                  <span className="mi-category-menu-badge">
                    {(categoryCounts[name] ?? 0).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <form
            className="mi-search"
            id="search-form"
            autoComplete="off"
            role="search"
            onSubmit={submit}
          >
            <span className="mi-search-icon" aria-hidden="true">
              <img src="/ASSET/Icons/icon-search.svg" alt="" />
            </span>
            <input
              id="search-input"
              className="mi-search-input"
              type="text"
              placeholder={
                compact || !totalItems
                  ? `Search ${config.nounPlural}...`
                  : `Search ${totalItems.toLocaleString()}+ ${config.nounPlural}...`
              }
              aria-label={`Search ${config.nounPlural}`}
              value={draft}
              ref={inputRef}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={revealSearchToolbar}
              onBlur={(e) => {
                // Legacy scrolls back to top only when the search is empty —
                // if there's a query, staying scrolled keeps the results in
                // view. Port of motvin-icons.js:3004-3008.
                if (e.currentTarget.value) return;
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
            <button
              type="button"
              className="mi-search-clear"
              id="search-clear"
              aria-label="Clear search"
              style={{ display: draft ? 'block' : 'none' }}
              onClick={() => {
                setDraft('');
                onQueryChange('');
                inputRef.current?.focus();
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                stroke="currentColor"
                strokeWidth="2"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </form>

          <div className="mi-search-shortcut" aria-hidden="true">
            <kbd>⌘</kbd>
            <kbd>K</kbd>
          </div>
        </div>

        {/* Recolor */}
        <div className="mi-recolor-wrap" id="recolor-wrap" ref={recolorRef}>
          <div
            className="mi-recolor-btn"
            id="btn-recolor"
            role="button"
            tabIndex={0}
            aria-haspopup="true"
            aria-expanded={recolorOpen}
            aria-label="Recolor"
            onClick={() => setRecolorOpen((open) => !open)}
          >
            {/* Match reference (motvin-icons.js:2872-2879): swap the wheel
                image for a colored circle SVG when a colour is applied,
                instead of overlaying an inline background on the wheel img
                (which showed the wheel graphic through the colour). */}
            <img
              src={
                recolorActive
                  ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
                      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="${color}"/><circle cx="12" cy="12" r="10" fill="none" stroke="rgba(0,0,0,0.12)" stroke-width="1"/></svg>`,
                    )}`
                  : '/ASSET/Icons/icon-color-wheel.svg'
              }
              className="mi-color-wheel"
              id="recolor-wheel"
              alt=""
            />
            <span className="mi-recolor-label" id="recolor-label">
              {recolorActive
                ? COLOR_NAMES[color.toUpperCase()] || color.toUpperCase()
                : 'Recolor'}
            </span>
            <button
              className="mi-recolor-reset-inline"
              id="btn-recolor-reset-inline"
              aria-label="Reset color"
              hidden={!recolorActive}
              onClick={(e) => {
                e.stopPropagation();
                setHexDraft('');
                onColorReset();
                setRecolorOpen(false);
              }}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
            <img
              src="/ASSET/Icons/icon-down-arrow.svg"
              className="mi-recolor-arrow"
              alt=""
            />
          </div>

          <ModalPortal>
          <div
            className="mi-recolor-dropdown"
            id="recolor-dropdown"
            ref={recolorMenuRef}
            hidden={!recolorOpen}
            style={{
              position: 'fixed',
              top: recolorPos?.top ?? 0,
              left: recolorPos?.left ?? 0,
              right: 'auto',
              // Measured before it is placed; don't flash at the corner.
              visibility: recolorPos ? undefined : 'hidden',
            }}
          >
            <div className="mi-recolor-color-input">
              {/* The square: the picked colour, or a see-through checker when none (as on /inspirations).
                  The browser's colour picker sits invisibly over it. */}
              <span
                className={`mi-recolor-field-swatch${recolorActive ? '' : ' is-empty'}`}
                style={recolorActive ? { background: color } : undefined}
              >
              <input
                type="color"
                id="recolor-color-input"
                value={recolorActive ? color : '#0F1116'}
                onChange={(e) => {
                  setHexDraft(e.target.value);
                  onColorChange(e.target.value);
                }}
              />
              </span>
              <input
                type="text"
                id="recolor-hex-input"
                className="mi-recolor-hex"
                maxLength={7}
                placeholder="#000000"
                value={hexDraft}
                onChange={(e) => applyHex(e.target.value)}
              />
            </div>
            <div className="mi-recolor-swatches" id="recolor-swatches">
              {RECOLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch.color}
                  className={`mi-recolor-swatch-btn${recolorActive && color.toUpperCase() === swatch.color ? ' is-picked' : ''}`}
                  data-color={swatch.color}
                  title={swatch.title}
                  aria-label={swatch.title}
                  style={{ '--hue': swatch.color } as CSSProperties}
                  onClick={() => {
                    setHexDraft(swatch.color);
                    onColorChange(swatch.color);
                  }}
                />
              ))}
            </div>
          </div>
          </ModalPortal>
        </div>
      </div>
    </div>
  );
}
