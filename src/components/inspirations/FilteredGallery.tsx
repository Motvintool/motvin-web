'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { inspirationsApi, type AppListNumbers, type Page, type ScreenSort } from '@/lib/inspirations/api';
import { EMPTY_FILTERS, parseFilters, serializeFilters, toggleValue, withDefaultPlatform } from '@/lib/inspirations/filters';
import { screenItemId } from '@/lib/inspirations/savedItems';
import { INDUSTRY_LABEL } from '@/lib/inspirations/taxonomy';
import { isDesktopPlatform, type App, type ContentKind, type Industry, type LibraryCounts, type Platform, type Screen } from '@/lib/inspirations/types';
import { AppsGrid } from './AppsGrid';
import { LibraryDoorCard } from './LibraryDoorCard';
import { EmptyState } from './EmptyState';
import { FilterPill, FilterToolbar, NavPill, SortPill, ToolbarRow, type SortOption } from './FilterToolbar';
import { ImageIcon } from './Icons';
import { ScreenGrid } from './ScreenGrid';
import { ScreenshotTextSearch } from './ScreenshotTextSearch';
import { APPLIED_PILLS_MAX, AppliedFilterPills, FiltersPill } from './FiltersPanel';
import { appFilterPicks, useAppFilters } from './useAppFilters';
import { PALETTE_PARAM, PaletteFilter } from './PaletteFilter';
import { usePaletteApps } from './usePaletteApps';
import { usePagedList } from './usePagedList';
import { appsList } from '@/lib/inspirations/lists';
import { LIST_STEP } from '@/lib/inspirations/listing';
import { useSeed } from './SeedProvider';
import { FEED_SEED } from '@/lib/inspirations/seedKeys';
import { useFitResults } from './useFitResults';
import { useToday } from './useToday';
import { useExploreFilters } from './useExploreFilters';
import { useMeta } from './useMeta';
import { pagedDef } from '@/lib/inspirations/lists';

/**
 * Explore browses apps, not raw screens, as an app feed. These
 * are the ways to order that app feed; "curated" sends no `sort` param at
 * all, which is the manifest's own build-time order (most screens first).
 * Apps do carry a real `rating`/`ratingCount` (see App in types.ts), unlike
 * Screen, so "Top Rated" has real data to sort by even though every demo app
 * is unrated right now — it's a fine order, just not a distinguishing one yet.
 */
type ExploreAppSort = 'curated' | 'newest' | 'oldest' | 'az' | 'rating';
const EXPLORE_SORTS: SortOption<ExploreAppSort>[] = [
  { value: 'curated', label: 'Curated' },
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  // As on the Apps and New this week lists: only the first choice differs per page (what "first" means there).
  { value: 'az', label: 'A–Z' },
  { value: 'rating', label: 'Top rated' },
];

/**
 * Screens-feed orders, for the toolbar's sort dropdown. "Most popular" is the
 * store's curated order — the manifest's own build-time ranking — which is
 * the closest thing the library has to popularity until real usage data
 * exists to rank by.
 */
const SCREEN_SORTS: SortOption<ScreenSort>[] = [
  { value: 'curated', label: 'Most popular' },
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'app', label: 'By app' },
];

/**
 * The filter toolbar and the gallery beneath it, all bound to the URL.
 *
 * Explore (`active` unset) browses apps: its toolbar offers only the
 * dimensions an app feed can honor (Categories, Platform) plus the app-sort
 * dropdown. Screens/UI Elements (`active` set) browse the screens feed with
 * the full dimension set.
 *
 * Screens pages are keyed by the serialised filter string, so a response only
 * renders when it belongs to the current filters — a late reply for a
 * previous filter set is ignored.
 */

type Pages = { key: string; items: Screen[]; total: number; next: number | null };
/** The words found in each screenshot, by screen id (from a text search). */
type TextHighlights = Record<string, Array<{ left: number; top: number; width: number; height: number }>>;

export function FilteredGallery({
  appId,
  counts,
  active,
  onlyPlatform,
  websSwitch,
}: {
  appId?: string;
  counts: LibraryCounts | null;
  active?: ContentKind;
  /** Explore on Webs: the apps of one platform only (web apps, or websites), as the heading's In-app / Site switch picks. */
  onlyPlatform?: Platform;
  /** Explore on Webs: the Web Apps / Sites chip inside the Explore pill. */
  websSwitch?: { value: 'webapps' | 'sites'; onChange: (next: 'webapps' | 'sites') => void };
}) {
  const { filters, update } = useExploreFilters();
  const meta = useMeta();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Explore has no ContentKind of its own (there's no "Explore" tab to mark
  // active), so `active` unset is exactly "this is Explore, browse apps" —
  // the Screens page is the only other caller and always passes `active`.
  const exploreMode = !active;

  // Sort lives in its own query param rather than on ScreenFilters — every
  // other page that uses that type (Screens, Apps, UI Elements, ...) has no
  // use for a sort toggle, so it stays local to the one view that does.
  const setUrlParam = (name: string, value: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(name, value);
    else params.delete(name);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const rawSort = searchParams.get('sort');
  const sort: ExploreAppSort = EXPLORE_SORTS.some((s) => s.value === rawSort) ? (rawSort as ExploreAppSort) : 'curated';
  const setSort = (next: ExploreAppSort) => setUrlParam('sort', next === 'curated' ? null : next);

  // The screens feed's own sort and its single-select UI-element dimension,
  // both living in the URL like every other filter. Unknown values fall back
  // to the defaults instead of breaking the fetch.
  const screenSort: ScreenSort = SCREEN_SORTS.some((s) => s.value === rawSort) ? (rawSort as ScreenSort) : 'curated';
  // `kind` is the param several pages still link with (?kind=list from
  // Explore, saved items, app detail) — accepted as an alias here and
  // normalised to `element` on the next write.
  const rawElement = searchParams.get('element') ?? searchParams.get('kind');
  const element = rawElement && meta.taxonomy.elements.includes(rawElement) ? rawElement : null;

  const setElement = (next: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('kind');
    if (next) params.set('element', next);
    else params.delete('element');
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  // Clears every screens-feed dimension — including `element`, which lives
  // outside ScreenFilters — in one URL write; two writes in a row would each
  // start from the same stale params and undo each other.
  const clearScreens = () => {
    const params = serializeFilters({ ...EMPTY_FILTERS, query: filters.query }, new URLSearchParams(searchParams.toString()));
    params.delete('element');
    params.delete('kind');
    params.delete('text');
    params.delete(PALETTE_PARAM);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  // The Filters panel's "Clear all": the same single write, but the platform stays — it's the switch, not a filter.
  const clearDimensions = () => {
    const params = serializeFilters({ ...EMPTY_FILTERS, platforms: filters.platforms, query: filters.query }, new URLSearchParams(searchParams.toString()));
    params.delete('element');
    params.delete('kind');
    params.delete(PALETTE_PARAM);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  // The colour filter, on the Screens and UI Elements feeds (an app's own page is one app, one colour): the
  // screens of the apps of the picked colours, asked of the server as that list of apps.
  const colour = usePaletteApps(withDefaultPlatform(filters).platforms);
  const colourOn = !exploreMode && !appId;
  // The colour filter, asked of the server by the picked colours (it knows every app's logo colour).
  const colourApps = colourOn ? colour.colour : '';
  const colourWaiting = colourOn && !colour.ready;

  const key = `${appId ?? ''}|${serializeFilters(filters).toString()}|${element ?? ''}|${screenSort}|${colourApps}`;

  // A seeded page (the server fetched this URL's first page) starts with it.
  const seededFeed = useSeed<Page<Screen>>(FEED_SEED);
  const [pages, setPages] = useState<Pages>(() =>
    seededFeed ? { key, items: seededFeed.items, total: seededFeed.total, next: seededFeed.nextOffset } : { key: ' ', items: [], total: 0, next: null },
  );
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    if (exploreMode || colourWaiting) return; // Explore renders AppsGrid.
    let cancelled = false;
    const [, query, keyElement, keySort, keyApps] = key.split('|');
    inspirationsApi
      .listScreens(withDefaultPlatform(parseFilters(new URLSearchParams(query))), 0, (keySort as ScreenSort) || 'curated', {
        app: appId,
        // The colours picked: the server knows every app's logo colour.
        color: keyApps || undefined,
        // The UI Elements page lists the screens that have elements (`any`), as its count says.
        element: keyElement || (active === 'ui-elements' ? 'any' : undefined),
      })
      .then((page: Page<Screen>) => {
        if (cancelled) return;
        setPages({ key, items: page.items, total: page.total, next: page.nextOffset });
      })
      .catch(() => {
        if (!cancelled) setPages({ key, items: [], total: 0, next: null });
      });
    return () => {
      cancelled = true;
    };
  }, [key, appId, exploreMode, colourWaiting]);

  const ready = pages.key === key;

  const loadMore = useCallback(() => {
    if (!ready || pages.next === null || loadingMore) return;
    setLoadingMore(true);
    const [, query, keyElement, keySort, keyApps] = key.split('|');
    inspirationsApi
      .listScreens(withDefaultPlatform(parseFilters(new URLSearchParams(query))), pages.next, (keySort as ScreenSort) || 'curated', {
        app: appId,
        color: keyApps || undefined,
        element: keyElement || (active === 'ui-elements' ? 'any' : undefined),
      })
      .then((page) => {
        setPages((prev) =>
          prev.key !== key
            ? prev
            : { key, items: [...prev.items, ...page.items], total: page.total, next: page.nextOffset },
        );
      })
      .finally(() => setLoadingMore(false));
  }, [ready, pages.next, loadingMore, key, appId]);

  // "Search text in screenshot": the screens whose text matches, narrowed by the same filters as the feed (asked of
  // the server, which counts them all), a batch at a time like the feed, with the matching words highlighted.
  // It replaces the paged feed while on.
  const textQuery = searchParams.get('text')?.trim() ?? '';
  const textFilters = withDefaultPlatform(filters);
  const textKey =
    textQuery && !exploreMode && !colourWaiting
      ? `${textQuery}|${appId ?? ''}|${serializeFilters(textFilters).toString()}|${element ?? ''}|${colourApps}`
      : null;
  const text = usePagedList<Screen, TextHighlights>(pagedDef(
    textKey,
    (offset, limit) =>
      inspirationsApi
            .search(textQuery, 'text', appId, { offset, limit }, {
              // On the browsed platform only: another platform's matches are never mixed in.
              platform: textFilters.platforms.join(','),
              type: textFilters.screenTypes.join(','),
              state: textFilters.states.join(','),
              industry: textFilters.industries.join(','),
              style: textFilters.styles.join(','),
              // The UI Elements page lists the screens with elements (`any`), with a text search too.
              element: element ?? (active === 'ui-elements' ? 'any' : ''),
              color: colourApps,
            })
            .then((r) => ({ items: r.screens, total: r.screenTotal, nextOffset: offset + r.screens.length < r.screenTotal ? offset + r.screens.length : null, extra: r.textHighlights })),
    { step: LIST_STEP.screens, mergeExtra: (a, b) => ({ ...a, ...b }) },
  ));
  const textOn = Boolean(textQuery) && !exploreMode;
  const setText = (text: string | undefined) => setUrlParam('text', text ?? null);

  // While the next page of results loads, the ones it replaces stay up and the new ones take their place on
  // arrival: an empty grid meanwhile made the page shorter than the window, which pulled a scrolled visitor
  // back to the top before the results came.
  const [shownItems, setShownItems] = useState<Screen[]>([]);
  if (ready && pages.items !== shownItems) setShownItems(pages.items);
  const items = textOn ? text.items : ready ? pages.items : shownItems;
  // A filter, sort, element or text search changed while scrolled into the results: once they're in, bring
  // them to the fitted view under the docked bar. Explore runs its own fit (ExploreView), so none here.
  const gridWrapRef = useRef<HTMLDivElement>(null);
  useFitResults(exploreMode ? '' : `${key}|${textQuery}`, () => gridWrapRef.current, '.ins-grid');
  const libraryEmpty = meta.counts.screens === 0;

  // Explore's list: a batch of cards at a time from the server (usePagedList) — platform, Web Apps or Sites alone,
  // categories, the words searched, sort, every Filters pick and the colour all worked out there. The first batch also
  // brings the Filters' numbers, the categories the library on show holds, and the apps the filters leave.
  const browsed = withDefaultPlatform(filters).platforms;
  // The platforms the cards show: the one the switch picked, else the browsed ones.
  const cardPlatforms = onlyPlatform ? [onlyPlatform] : browsed;
  const exploreColour = usePaletteApps(cardPlatforms);
  const today = useToday();
  const appPicks = appFilterPicks(searchParams);
  const exploreColourApps = exploreColour.colour;
  const appList = usePagedList(
    exploreMode && exploreColour.ready
      ? appsList({ platforms: browsed, only: onlyPlatform ?? null, industries: filters.industries, query: filters.query, sort, picks: appPicks, colour: exploreColourApps, today })
      : null,
  );
  const appNumbers = appList.extra;
  const appFilters = useAppFilters(appNumbers);
  // The Categories pill's choices: on Webs, the categories of the library on show (Sites: the websites' own —
  // E-commerce, AI — as the heading lists them), else the platform's. Any already picked stays, so it can be cleared.
  const categoryOptions: string[] = (() => {
    if (!onlyPlatform) return meta.taxonomy.industries;
    const held = new Set(appNumbers?.industries ?? []);
    const known = meta.taxonomy.industries.filter((v) => held.has(v));
    const extra = [...held].filter((v) => !(known as string[]).includes(v)).sort();
    const picked = filters.industries.filter((v) => !held.has(v));
    return [...known, ...extra, ...picked];
  })();
  // Palette: only the apps whose brand colour (their logo's) is one of the picked ones — counted among the apps the
  // filters leave (the server says which).
  const palette = exploreColour.palette;
  const paletteCounts = appNumbers?.colours ?? {};
  const setPalette = exploreColour.setPalette;
  // "+N more" beside the applied filters opens the Filters panel.
  const [openFilters, setOpenFilters] = useState(0);
  const apps = appList.items;
  const appsLoading = !appList.ready;
  const shownApps = appList.ready ? apps : null;
  const appsLibraryEmpty = meta.counts.apps === 0;

  // The only ScreenFilters dimensions an app feed can't honor.
  const droppedFilterCount = filters.screenTypes.length + filters.styles.length;

  return (
    <>
      {exploreMode ? (
        <>
          {/* No running count on the app list. The row docks into the header once the gallery reaches it,
              as on every other page: one bar, not a header with a second bar pinned beneath it. */}
          <ToolbarRow
            total={null}
            unit="app"
            right={
              <>
                <PaletteFilter selected={palette} onChange={setPalette} counts={paletteCounts} />
                <FiltersPill sections={appFilters.sections} onClearAll={appFilters.clear} total={appList.total} unit="app" atEnd openSignal={openFilters} />
              </>
            }
          >
            <NavPill counts={counts} websSwitch={websSwitch} />
            <FilterPill
              label="Categories"
              options={categoryOptions.map((v) => ({ value: v, label: INDUSTRY_LABEL[v as Industry] ?? v }))}
              selected={filters.industries}
              onToggle={(v) => update({ industries: toggleValue(filters.industries, v as Industry) })}
              onClear={() => update({ industries: [] })}
            />
            <SortPill value={sort} options={EXPLORE_SORTS} onChange={setSort} asPill />
            <AppliedFilterPills sections={appFilters.sections} max={APPLIED_PILLS_MAX} onMore={() => setOpenFilters((n) => n + 1)} />
          </ToolbarRow>
          {droppedFilterCount > 0 && (
            <p className="ins-muted ins-explore-hint">
              Screen type and style filters don&apos;t apply to apps — clear them to narrow further.
            </p>
          )}
          {/* Webs: switching Web Apps ↔ Sites brings the other library's cards in with a short fade and rise
              (keyed by the library, so it plays on each switch). */}
          <div key={websSwitch?.value ?? 'all'} className={websSwitch ? 'ins-switch-in ins-switch-in--late' : undefined}>
          <AppsGrid
            // A batch at a time from the server (usePagedList), as every list.
            apps={apps}
            onLoadMore={appList.loadMore}
            hasMore={appList.hasMore}
            total={appList.total ?? undefined}
            loading={appsLoading && !shownApps}
            webLayout={filters.platforms.length > 0 && filters.platforms.every(isDesktopPlatform)}
            platforms={cardPlatforms}
            emptyTitle={appsLibraryEmpty ? 'No apps here yet' : 'No apps match these filters'}
            emptyPlay={!appsLibraryEmpty}
            emptyDescription={
              appsLibraryEmpty
                ? 'We add new apps regularly. Check back soon.'
                : 'Try removing a filter, or search for something broader.'
            }
            emptyAction={appFilters.active || palette.length ? { label: 'Clear filters', onClick: () => { appFilters.clear(); setPalette([]); } } : undefined}
            // Webs: the first card opens the other library (Sites from Web Apps, Web Apps from Sites).
            lead={websSwitch ? (
              <LibraryDoorCard
                key={websSwitch.value}
                to={websSwitch.value === 'sites' ? 'webapps' : 'sites'}
                onOpen={() => websSwitch.onChange(websSwitch.value === 'sites' ? 'webapps' : 'sites')}
              />
            ) : undefined}
          />
          </div>
        </>
      ) : (
        <>
          <FilterToolbar
            filters={filters}
            onChange={update}
            element={element}
            onElement={setElement}
            total={textOn ? text.total : ready ? pages.total : null}
            sort={screenSort}
            sortOptions={SCREEN_SORTS}
            onSort={(next) => setUrlParam('sort', next === 'curated' ? null : next)}
            counts={counts}
            onClearAll={clearDimensions}
            beforeSort={<ScreenshotTextSearch applied={textQuery} onApply={setText} />}
            beforeFilters={colourOn ? <PaletteFilter selected={colour.palette} onChange={colour.setPalette} counts={colour.counts} align="start" /> : undefined}
          />
          {/* .ins-shot-panel applies the app-page gallery treatment: frameless, hairline-bordered shots —
              five phones per row, or three web pages in Webs, the same cards as Patterns. */}
          <div ref={gridWrapRef} className="ins-shot-panel">
            <ScreenGrid
              screens={items}
              webGrid={filters.platforms.length > 0 && filters.platforms.every(isDesktopPlatform)}
              showMeta={false}
              selectable
              loading={textOn ? text.loading : (!ready && shownItems.length === 0) || loadingMore}
              hasMore={textOn ? text.hasMore : ready && pages.next !== null}
              onLoadMore={textOn ? text.loadMore : loadMore}
              total={textOn ? text.total ?? undefined : pages.total}
              textHighlights={textOn ? text.extra : undefined}
              // On UI Elements, a selection saves as UI elements: the one
              // being browsed, else the screen's first.
              saveItem={
                active === 'ui-elements'
                  ? (s) => ({ type: 'component', id: screenItemId(s.id, element ?? s.elements[0] ?? '') })
                  : undefined
              }
              empty={
                libraryEmpty ? (
                  <EmptyState
                    icon={<ImageIcon size={22} />}
                    title="No screens here yet"
                    description="We add new screens regularly. Check back soon."
                  />
                ) : (
                  <EmptyState
                    play
                    title="No screens match these filters"
                    description="Try removing a filter, or search for something broader."
                    action={{ label: 'Clear filters', onClick: clearScreens }}
                  />
                )
              }
            />
          </div>
        </>
      )}
    </>
  );
}
