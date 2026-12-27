/**
 * Hide / show the Filters column on desktop (Flowbase-style "Hide").
 *
 * The state is a body class, `mi-filters-hidden`, which the layout CSS keys
 * off, remembered in localStorage so a reload keeps the choice. Below the
 * 1300px breakpoint the column is a drawer and the class does nothing.
 */
const KEY = 'mi_filters_hidden';
export const FILTERS_VISIBILITY_EVENT = 'mi-filters-visibility';

export function setFiltersHidden(hidden: boolean) {
  if (typeof document === 'undefined') return;
  document.body.classList.toggle('mi-filters-hidden', hidden);
  try {
    if (hidden) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: the choice lasts until reload */
  }
  window.dispatchEvent(new CustomEvent(FILTERS_VISIBILITY_EVENT, { detail: hidden }));
}

export function restoreFiltersHidden() {
  try {
    if (localStorage.getItem(KEY) === '1') setFiltersHidden(true);
  } catch {
    /* ignore */
  }
}

/** Below the breakpoint the column is a drawer; LibraryView listens for this to open it. */
export const OPEN_FILTERS_DRAWER_EVENT = 'mi-open-filters-drawer';

/** The sort bar's "Filters" button: opens the drawer on small screens, unhides the column on desktop. */
export function showFilters() {
  if (typeof window === 'undefined') return;
  if (window.matchMedia('(max-width: 1300px)').matches) {
    window.dispatchEvent(new Event(OPEN_FILTERS_DRAWER_EVENT));
  } else {
    setFiltersHidden(false);
  }
}
