'use client';

import { useMemo, useState, type ReactNode } from 'react';
import type { FilterCounts } from '@/hooks/useLibraryStats';
import type { Collection } from '@/lib/api/types';
import { styleLabel, type CategoryConfig } from '@/lib/config/categories';

/**
 * The Filters column (left of the grid). Each facet is a folding section of
 * chips you tap: sources (with search), categories, style, size and stroke
 * sliders, and license. Counts come from /stats with the first batch, so none
 * of this needs the items themselves; they show in each chip's tooltip.
 */

const SIZE_RANGE = { min: 12, max: 64, step: 1 };
const STROKE_RANGE = { min: 1, max: 2, step: 0.25 };
const STROKE_PRESETS = [1, 1.5, 1.75, 2];


/**
 * Source marks the original showed beside the best-known collections.
 * Returns null when there is no brand mark, which also drives the ordering
 * below — collections with a recognisable logo list first.
 */
function sourceIcon(name: string): string | null {
  const label = name.toLowerCase();
  if (label.includes('hero')) return 'Heroicons.svg';
  if (label.includes('lucide')) return 'Lucide.svg';
  if (label.includes('simple')) return 'icons-brand.svg';
  if (label.includes('phosphor')) return 'Phosphor.svg';
  if (label.includes('tabler')) return 'Tabler Icons.svg';
  return null;
}

/** Falls back through the label when a style has no configured swatch. */
export function styleSwatch(config: CategoryConfig, value: string, label: string): string {
  const configured = config.styleSwatches[value];
  if (configured) return configured;
  const lower = label.toLowerCase();
  if (lower.includes('duotone solid')) return 'icons-duotone-solid.svg';
  if (lower.includes('duotone')) return 'icons-duotone.svg';
  if (lower.includes('filled') || lower.includes('solid')) return 'icons-filled.svg';
  if (lower.includes('brands') || lower.includes('bold')) return 'icons-brand.svg';
  return 'icons-basic.svg';
}

type SliderProps = {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  presets: readonly number[];
  presetAttr: string;
  onChange: (value: number) => void;
};

/** The remove mark on a selected pill — the same × as Inspirations' applied filter pill. */
function ChipX() {
  return (
    <span className="mi-fp-chip-x" aria-hidden="true">
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 6l12 12M18 6 6 18" />
      </svg>
    </span>
  );
}

function PanelSlider({
  id,
  label,
  value,
  min,
  max,
  step,
  presets,
  presetAttr,
  onChange,
}: SliderProps) {
  const percent = ((value - min) / (max - min)) * 100;
  return (
    <div className="mi-rp-section" id={id === 'stroke' ? 'rp-stroke-section' : undefined}>
      <div className="mi-rp-header-row">
        <span className="mi-rp-title">{label}</span>
        <span className="mi-rp-val" id={`${id}-panel-val`}>
          {value}
        </span>
      </div>
      <div className="mi-rp-slider-wrapper">
        <input
          type="range"
          id={`ctrl-${id}-panel`}
          className="mi-rp-slider-invisible"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <div className="mi-rp-slider-container">
          <div className="mi-rp-slider-track">
            <div
              className="mi-rp-slider-fill"
              id={`${id}-panel-fill`}
              // Fill ends under the thumb's centre; the thumb stays inside the track.
              style={{ width: `calc(${percent / 100} * (100% - var(--mi-thumb)) + var(--mi-thumb) / 2)` }}
            />
          </div>
          <div
            className="mi-rp-slider-thumb"
            id={`${id}-panel-thumb`}
            style={{ left: `calc(${percent / 100} * (100% - var(--mi-thumb)))` }}
          />
        </div>
      </div>
      <div className={`mi-rp-segmented mi-${id}-quick`}>
        {presets.map((preset) => (
          <div
            key={preset}
            className={`mi-rp-seg-item mi-${id}-q-btn${value === preset ? ' is-active' : ''}`}
            {...{ [presetAttr]: preset }}
            onClick={() => onChange(preset)}
          >
            {preset}
          </div>
        ))}
      </div>
    </div>
  );
}

type Props = {
  config: CategoryConfig;
  collections: Collection[];
  counts: {
    source: FilterCounts;
    style: FilterCounts;
    license: FilterCounts;
    category: FilterCounts;
  };
  totalItems: number;
  sources: string[];
  styles: string[];
  licenses: string[];
  categories: string[];
  onSourcesChange: (sources: string[]) => void;
  onStylesChange: (styles: string[]) => void;
  onLicensesChange: (licenses: string[]) => void;
  onCategoriesChange: (categories: string[]) => void;
  size: number;
  onSizeChange: (size: number) => void;
  stroke: number;
  onStrokeChange: (stroke: number) => void;
  /** Stats still loading: sources, styles and categories show placeholders. */
  loading?: boolean;
};

// Placeholder chips while the stats load; widths vary like real names.
const CHIP_SKELETON_WIDTHS = [92, 76, 104, 68, 88, 72];
// Chips shown before "Show more": two or three rows in the column.
const SOURCES_CHIP_COUNT = 10;
const CATEGORIES_CHIP_COUNT = 10;

/** A titled block of the Filters column that folds away, like Flowbase's. */
function FilterSection({
  id,
  title,
  activeCount = 0,
  onClear,
  children,
}: {
  id: string;
  title: string;
  activeCount?: number;
  onClear?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className={`mi-fp-section${open ? ' is-open' : ''}`} id={`fp-${id}`}>
      <div className="mi-fp-head">
        <button
          type="button"
          className="mi-fp-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="mi-fp-title">{title}</span>
        </button>
        {/* Clear sits with the title and count; the chevron keeps the far right. */}
        {activeCount > 0 && onClear && (
          <button type="button" className="mi-fp-clear" onClick={onClear}>
            Clear
          </button>
        )}
        <button
          type="button"
          className="mi-fp-toggle mi-fp-toggle-end"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => setOpen((v) => !v)}
        >
          <svg className="mi-fp-chevron" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
            <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {open && <div className="mi-fp-body">{children}</div>}
    </section>
  );
}

function MoreChevron({ up }: { up: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden style={{ transform: up ? 'rotate(180deg)' : undefined }}>
      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChipSkeletons() {
  return (
    <>
      {CHIP_SKELETON_WIDTHS.map((width, index) => (
        <span key={index} className="mi-fp-chip is-skeleton" aria-hidden="true">
          <span className="mi-skel mi-skel--label" style={{ width: width - 24 }} />
        </span>
      ))}
    </>
  );
}

export function FiltersPanel({
  config,
  loading = false,
  collections,
  counts,
  sources,
  styles,
  licenses,
  categories,
  onSourcesChange,
  onStylesChange,
  onLicensesChange,
  onCategoriesChange,
  size,
  onSizeChange,
  stroke,
  onStrokeChange,
}: Props) {
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const [categoriesExpanded, setCategoriesExpanded] = useState(false);
  const [sourceSearch, setSourceSearch] = useState('');

  const selectedSources = useMemo(() => new Set(sources), [sources]);
  const selectedStyles = useMemo(() => new Set(styles), [styles]);
  const selectedLicenses = useMemo(() => new Set(licenses), [licenses]);
  const selectedCategories = useMemo(() => new Set(categories), [categories]);

  // Picked sources lead, most recent first, so a pick never hides behind
  // "Show more"; then collections with a brand mark, which people recognise.
  const orderedSources = useMemo(() => {
    const byId = new Map(collections.map((c) => [c.id, c]));
    const chosen = [...sources]
      .reverse()
      .map((id) => byId.get(id))
      .filter(Boolean) as Collection[];
    const rest = collections
      .filter((c) => !selectedSources.has(c.id))
      .sort((a, b) => Number(Boolean(sourceIcon(b.name))) - Number(Boolean(sourceIcon(a.name))));
    return [...chosen, ...rest];
  }, [collections, sources, selectedSources]);

  const filteredSources = useMemo(() => {
    const term = sourceSearch.trim().toLowerCase();
    if (!term) return orderedSources;
    return orderedSources.filter((c) => c.name.toLowerCase().includes(term));
  }, [orderedSources, sourceSearch]);

  const searching = sourceSearch.trim().length > 0;
  const visibleSources =
    sourcesExpanded || searching ? filteredSources : filteredSources.slice(0, SOURCES_CHIP_COUNT);

  // Categories: picked ones first, then the biggest, so the first rows are the
  // ones most worth a click. "Show more" lists the rest A–Z.
  const orderedCategories = useMemo(() => {
    const names = Object.keys(counts.category);
    const picked = categories.filter((name) => names.includes(name));
    const rest = names.filter((name) => !selectedCategories.has(name));
    // A catch-all bucket ("Others") is big but says nothing: it goes last.
    const catchAll = (name: string) => /^(others?|misc(ellaneous)?|uncategori[sz]ed|general)$/i.test(name.trim());
    const top = [...rest].sort(
      (a, b) =>
        Number(catchAll(a)) - Number(catchAll(b)) ||
        (counts.category[b] ?? 0) - (counts.category[a] ?? 0),
    );
    if (!categoriesExpanded) return [...picked, ...top].slice(0, Math.max(CATEGORIES_CHIP_COUNT, picked.length));
    const shown = new Set(top.slice(0, CATEGORIES_CHIP_COUNT));
    const tail = rest
      .filter((name) => !shown.has(name))
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    return [...picked, ...top.slice(0, CATEGORIES_CHIP_COUNT), ...tail];
  }, [counts.category, categories, selectedCategories, categoriesExpanded]);
  const categoryTotal = Object.keys(counts.category).length;

  const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const licenseValues = useMemo(
    () => Object.keys(counts.license).sort((a, b) => counts.license[b] - counts.license[a]),
    [counts.license],
  );

  const visibleStyles = config.styles.filter(
    (value) => (counts.style[value] ?? 0) > 0 || selectedStyles.has(value),
  );

  return (
    <div id="rp-tab-filters" className="mi-fp">

      <FilterSection
        id="sources"
        title="Sources"
        activeCount={sources.length}
        onClear={() => onSourcesChange([])}
      >
        <div className="mi-fp-search" id="source-search-wrapper">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            id="source-search-input"
            placeholder={`Search ${collections.length > 0 ? collections.length.toLocaleString() + ' ' : ''}sources`}
            value={sourceSearch}
            aria-label="Search sources"
            onChange={(e) => setSourceSearch(e.target.value)}
          />
          {sourceSearch && (
            <button type="button" className="mi-fp-search-clear" aria-label="Clear search" onClick={() => setSourceSearch('')}>
              &times;
            </button>
          )}
        </div>
        <div
          className={`mi-fp-chips is-grid${(sourcesExpanded || searching) && filteredSources.length > SOURCES_CHIP_COUNT ? ' is-scrollable' : ''}`}
          id="filter-source"
        >
          {loading && visibleSources.length === 0 && <ChipSkeletons />}
          {visibleSources.map((collection) => {
            const count = counts.source[collection.id] ?? collection.total ?? 0;
            return (
              <button
                type="button"
                key={collection.id}
                className={`mi-fp-chip${selectedSources.has(collection.id) ? ' is-active' : ''}`}
                data-val={collection.id}
                title={`${collection.name} · ${count.toLocaleString()} ${config.nounPlural}`}
                aria-pressed={selectedSources.has(collection.id)}
                onClick={() => onSourcesChange(toggle(sources, collection.id))}
              >
                {sourceIcon(collection.name) ? (
                  <img src={`/ASSET/Icons/${sourceIcon(collection.name)}`} alt="" />
                ) : (
                  // No brand mark: a letter tile, not a ring that reads as a radio button.
                  <i className="mi-fp-mono" aria-hidden>
                    {collection.name.trim().charAt(0).toUpperCase()}
                  </i>
                )}
                <span>{collection.name}</span>
                {selectedSources.has(collection.id) && <ChipX />}
              </button>
            );
          })}
          {!loading && searching && filteredSources.length === 0 && (
            <p className="mi-fp-empty">No source matches “{sourceSearch.trim()}”</p>
          )}
        </div>
        {!searching && filteredSources.length > SOURCES_CHIP_COUNT && (
          <button
            type="button"
            className="mi-fp-more"
            id="source-more-btn"
            onClick={() => setSourcesExpanded((open) => !open)}
          >
            {sourcesExpanded
              ? 'Show less'
              : `Show ${(filteredSources.length - SOURCES_CHIP_COUNT).toLocaleString()} more`}
            <MoreChevron up={sourcesExpanded} />
          </button>
        )}
      </FilterSection>

      {(loading || categoryTotal > 0) && (
        <FilterSection
          id="categories"
          title="Categories"
          activeCount={categories.length}
          onClear={() => onCategoriesChange([])}
        >
          <div
            className={`mi-fp-chips${categoriesExpanded ? ' is-scrollable' : ''}`}
            id="filter-category"
          >
            {loading && categoryTotal === 0 && <ChipSkeletons />}
            {orderedCategories.map((name) => (
              <button
                type="button"
                key={name}
                className={`mi-fp-chip${selectedCategories.has(name) ? ' is-active' : ''}`}
                data-val={name}
                title={`${name} · ${(counts.category[name] ?? 0).toLocaleString()} ${config.nounPlural}`}
                aria-pressed={selectedCategories.has(name)}
                onClick={() => onCategoriesChange(toggle(categories, name))}
              >
                <span>{name}</span>
                {selectedCategories.has(name) && <ChipX />}
              </button>
            ))}
          </div>
          {categoryTotal > CATEGORIES_CHIP_COUNT && (
            <button
              type="button"
              className="mi-fp-more"
              onClick={() => setCategoriesExpanded((open) => !open)}
            >
              {categoriesExpanded
                ? 'Show less'
                : `Show ${(categoryTotal - CATEGORIES_CHIP_COUNT).toLocaleString()} more`}
              <MoreChevron up={categoriesExpanded} />
            </button>
          )}
        </FilterSection>
      )}

      <FilterSection
        id="styles"
        title="Style"
        activeCount={styles.length}
        onClear={() => onStylesChange([])}
      >
        <div className="mi-fp-chips is-grid" id="filter-style">
          {loading && visibleStyles.length === 0 && <ChipSkeletons />}
          {visibleStyles.map((value) => {
            const label = styleLabel(config, value);
            return (
              <button
                type="button"
                key={value}
                className={`mi-fp-chip${selectedStyles.has(value) ? ' is-active' : ''}`}
                data-val={value}
                aria-pressed={selectedStyles.has(value)}
                // Styles are single-select: picking one replaces the rest,
                // clicking the active one clears it.
                onClick={() => onStylesChange(selectedStyles.has(value) ? [] : [value])}
              >
                <img src={`/ASSET/Icons/${styleSwatch(config, value, label)}`} alt="" />
                <span>{label}</span>
                {selectedStyles.has(value) && <ChipX />}
              </button>
            );
          })}
        </div>
      </FilterSection>

      <div className="mi-fp-section mi-fp-slider">
        <PanelSlider
          id="size"
          label="Size"
          value={size}
          {...SIZE_RANGE}
          {...config.sizeRange}
          presets={config.panelSizes}
          presetAttr="data-panel-size"
          onChange={onSizeChange}
        />
      </div>

      {/* Stroke Width only means something for Outline icons: the other
          styles are fills or fixed weights, and logos/illustrations have no
          strokes. It shows once the visitor picks Outline. */}
      {config.slug === 'icons' && styles.includes('outline') && (
        <div className="mi-fp-section mi-fp-slider">
          <PanelSlider
            id="stroke"
            label="Stroke width"
            value={stroke}
            {...STROKE_RANGE}
            presets={STROKE_PRESETS}
            presetAttr="data-panel-stroke"
            onChange={onStrokeChange}
          />
        </div>
      )}

      {licenseValues.length > 0 && (
        <FilterSection
          id="license"
          title="License"
          activeCount={licenses.length}
          onClear={() => onLicensesChange([])}
        >
          <div className="mi-fp-chips" id="filter-license">
            {licenseValues.map((value) => (
              <button
                type="button"
                key={value}
                className={`mi-fp-chip${selectedLicenses.has(value) ? ' is-active' : ''}`}
                data-val={value}
                title={value}
                aria-pressed={selectedLicenses.has(value)}
                onClick={() => onLicensesChange(toggle(licenses, value))}
              >
                <span>{value}</span>
                {selectedLicenses.has(value) && <ChipX />}
              </button>
            ))}
          </div>
        </FilterSection>
      )}
    </div>
  );
}
