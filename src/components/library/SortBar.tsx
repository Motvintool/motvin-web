'use client';

import { useEffect, useRef, useState } from 'react';
import { FiltersIcon } from './FiltersIcon';
import { showFilters } from './filtersVisibility';
import type { Density } from '@/hooks/useDisplaySettings';

/**
 * Result count, "Sort by" menu, compare badge and density toggle (`.mi-sort-bar`).
 *
 * Note on sorting: the original sorted only the items already on screen, not
 * the whole result set, because sorting happens client-side after the API has
 * returned one page. Sorting 60 of 390,508 icons by name doesn't give you the
 * alphabetical first page — it reorders the page you happen to be on. That
 * behaviour is preserved here; fixing it properly means a sort parameter on the
 * API, which the backend doesn't currently accept.
 */

export const SORT_OPTIONS = [
  { value: 'all', label: 'Default' },
  { value: 'relevance', label: 'Best match' },
  { value: 'popular', label: 'Most popular' },
  { value: 'trending', label: 'Trending' },
  { value: 'name-asc', label: 'Name A–Z' },
  { value: 'name-desc', label: 'Name Z–A' },
] as const;

/** "Sort by: Default ▾" — one quiet menu instead of a row of six tabs. */
function SortMenu({ sort, onSortChange }: { sort: string; onSortChange: (sort: string) => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const current = SORT_OPTIONS.find((o) => o.value === sort) ?? SORT_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="mi-sort-menu" ref={wrapRef}>
      <button
        type="button"
        className={`mi-sort-menu-btn${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="mi-sort-menu-label">Sort by:</span>
        <span className="mi-sort-menu-val">{current.label}</span>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
          <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul className="mi-sort-menu-list" role="listbox" aria-label="Sort by">
          {SORT_OPTIONS.map((option) => (
            <li key={option.value}>
              <button
                type="button"
                role="option"
                aria-selected={option.value === current.value}
                className={`mi-sort-menu-item${option.value === current.value ? ' is-active' : ''}`}
                data-sort={option.value}
                onClick={() => {
                  onSortChange(option.value);
                  setOpen(false);
                }}
              >
                {/* Picked = soft grey row, as in the Inspirations menus (no tick). */}
                <span>{option.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Props = {
  sort: string;
  onSortChange: (sort: string) => void;
  total: number;
  loading: boolean;
  compareCount: number;
  onOpenCompare: () => void;
  density: Density;
  onDensityChange: (density: Density) => void;
  /** Filters switched on, shown on the "Filters" button while the column is hidden. */
  filterCount?: number;
  /** "icons" / "logos" / "illustrations", after the result count. */
  nounPlural?: string;
  /** Quick Style picks beside the count (the same single-pick filter as the column's Style chips). */
  styleOptions?: { value: string; label: string; icon: string }[];
  activeStyle?: string | null;
  onStyleChange?: (style: string | null) => void;
};

export function SortBar({
  sort,
  onSortChange,
  total,
  loading,
  compareCount,
  onOpenCompare,
  density,
  onDensityChange,
  filterCount = 0,
  nounPlural = 'results',
  styleOptions = [],
  activeStyle = null,
  onStyleChange,
}: Props) {
  return (
    <div className="mi-sort-bar">
        {/* Shows on phones/tablets, and on desktop while the column is hidden (library-layout.css). */}
        <button
          type="button"
          className="mi-show-filters"
          title="Show filters"
          onClick={showFilters}
        >
          <FiltersIcon size={18} strokeWidth={1.6} />
          <span>Filters</span>
          {filterCount > 0 && <span className="mi-show-filters-count">{filterCount}</span>}
        </button>
        {styleOptions.length > 1 && onStyleChange && (
          <div className="mi-style-tabs" role="radiogroup" aria-label="Style">
            <button
              type="button"
              role="radio"
              aria-checked={!activeStyle}
              className={`mi-style-tab${!activeStyle ? ' is-active' : ''}`}
              onClick={() => onStyleChange(null)}
            >
              All
            </button>
            {styleOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={activeStyle === option.value}
                className={`mi-style-tab${activeStyle === option.value ? ' is-active' : ''}`}
                onClick={() => onStyleChange(activeStyle === option.value ? null : option.value)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/ASSET/Icons/${option.icon}`} alt="" width={16} height={16} />
                {option.label}
              </button>
            ))}
          </div>
        )}

        <div className="mi-sort-bar-right">
          <SortMenu sort={sort} onSortChange={onSortChange} />

          <button
            id="compare-btn"
            className="mi-compare-link"
            onClick={onOpenCompare}
            // Legacy Compare needs 2+ items — one card is nothing to compare.
            disabled={compareCount < 2}
          >
            <div className="mi-compare-inner">
              <img src="/ASSET/Icons/icon-compare.svg" alt="" />
              <span>Compare</span>
            </div>
            <span id="compare-count" className="mi-badge">
              {compareCount}
            </span>
          </button>

          <div className="mi-view-tabs-container">
            <div
              className={`mi-view-tabs${density === 'compact' ? ' is-compact' : ''}`}
              role="tablist"
              aria-label="View density"
            >
              <button
                className={`mi-view-btn${density === 'detailed' ? ' is-active' : ''}`}
                data-density="detailed"
                title="Detailed"
                aria-pressed={density === 'detailed'}
                onClick={() => onDensityChange('detailed')}
              >
                <img src="/ASSET/Icons/icon-detailed.svg" alt="" />
              </button>
              <button
                className={`mi-view-btn${density === 'compact' ? ' is-active' : ''}`}
                data-density="compact"
                title="Compact"
                aria-pressed={density === 'compact'}
                onClick={() => onDensityChange('compact')}
              >
                <img src="/ASSET/Icons/icon-compact.svg" alt="" />
              </button>
            </div>
          </div>
        </div>
    </div>
  );
}

/** Client-side reorder of the current page — port of sortGridItems(). */
export function sortItems<
  T extends { name: string; popularity: number; id: string; weightBand?: number },
>(items: T[], sort: string): T[] {
  const list = items.filter(Boolean);
  // Thin lists hairlines before heavier light weights (see the API's
  // weightBand); every sort orders within each group rather than mixing them.
  const band = (a: T, b: T) => (a.weightBand ?? 0) - (b.weightBand ?? 0);
  switch (sort) {
    case 'popular':
      return [...list].sort((a, b) => band(a, b) || b.popularity - a.popularity);
    case 'trending':
      // Deterministic pseudo-shuffle weighted by popularity, as in the original.
      return [...list].sort(
        (a, b) =>
          band(a, b) ||
          b.popularity * Math.sin(b.id.length) - a.popularity * Math.sin(a.id.length),
      );
    case 'name-asc':
      return [...list].sort((a, b) => band(a, b) || a.name.localeCompare(b.name));
    case 'name-desc':
      return [...list].sort((a, b) => band(a, b) || b.name.localeCompare(a.name));
    default:
      // "all" and "relevance" keep the API's own ordering.
      return list;
  }
}
