'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import { browsedPlatforms, parseFilters, serializeFilters, toggleValue, type ScreenFilters } from '@/lib/inspirations/filters';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { screenItemId } from '@/lib/inspirations/savedItems';
import { elementLabel, formatCount, INDUSTRY_LABEL, screenStateLabel, screenTypeLabel, styleLabel } from '@/lib/inspirations/taxonomy';
import { isDesktopPlatform, type App, type Industry, type Screen, type ScreenState, type ScreenType, type Style } from '@/lib/inspirations/types';
import { AppsGrid } from '../AppsGrid';
import { AppTreePill } from '../AppTreePill';
import { EmptyState } from '../EmptyState';
import { MenuLayer, onMenuKeyDown, onTriggerKeyDown, ToolbarRow, useAutoFocusMenu, useDismiss } from '../FilterToolbar';
import { APPLIED_PILLS_MAX, AppliedFilterPills, FiltersPill, type FilterSection } from '../FiltersPanel';
import { FlowList } from '../FlowList';
import { ScreenshotTextSearch } from '../ScreenshotTextSearch';
import { OtherPlatforms } from '../OtherPlatforms';
import { SearchEmpty } from '../SearchEmpty';
import { CloseIcon, SearchIcon } from '../Icons';
import { PageHeading } from '../PageHeading';
import { ScreenGrid } from '../ScreenGrid';
import { intentParams, openingKind } from '@/lib/inspirations/searchResults';
import { LIST_STEP, showingLine } from '@/lib/inspirations/listing';
import { ScreenGridSkeleton } from '../Skeletons';
import { useAppsByIds } from '../useAppsByIds';
import { useNearEnd, usePagedList } from '../usePagedList';
import { searchAppsList, searchFlowsList, searchPatternsList, searchResultAppsList } from '@/lib/inspirations/lists';
import { useAsync } from '../useAsync';
import { useMeta } from '../useMeta';
import { CheckboxFilterPill } from './AppDetailView';

type ResultKind = 'apps' | 'screens' | 'ui-elements' | 'patterns' | 'flows';

const KINDS: { id: ResultKind; label: string }[] = [
  { id: 'apps', label: 'Apps' },
  { id: 'screens', label: 'Screens' },
  { id: 'ui-elements', label: 'UI Elements' },
  { id: 'patterns', label: 'Patterns' },
  { id: 'flows', label: 'Flows' },
];

/** The kinds whose results are screens, so the screen filters (type, state, element, style) apply to them. */
const SCREEN_KINDS: ResultKind[] = ['screens', 'ui-elements', 'patterns'];

/**
 * /inspirations/search?q=… — the same filter toolbar as Explore: the platform switch, a pill that picks the
 * result type (with counts), the screen filters, and the app picker and screenshot-text search on the right.
 * Filters are applied by the server, so paging ("Load more") always brings filtered screens.
 */

export function SearchView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const meta = useMeta();

  const query = params.get('q')?.trim() ?? '';
  const textSearch = params.get('mode') === 'text';
  // `view` picks the result type. Older links used `type` for that, which now belongs to the screen-type filter.
  const rawView = params.get('view') ?? params.get('type');
  const pickedKind = KINDS.some((k) => k.id === rawView) ? (rawView as ResultKind) : null;

  const filters: ScreenFilters = { ...parseFilters(params), platforms: browsedPlatforms(params) };
  // Webs (websites and web apps) are landscape screenshots: screen results use the web grid.
  const webGrid = filters.platforms.every(isDesktopPlatform);
  const elementFilter = (params.get('element') ?? '').split(',').filter((k) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(k));
  const appFilter = (params.get('app') ?? '').split(',').filter(Boolean);
  // A query that names a screen type, category, style or state ("login", "food checkout", "dark settings") is
  // turned into those filters, shown on the pills ("Login ⊗"), and the words are then searched as plain text
  // (`literal`). So nothing narrows the results invisibly: clearing "Login" shows every screen that mentions
  // "login".
  const literal = params.get('literal') === '1';
  const serverFilters = {
    platform: filters.platforms.join(','),
    type: filters.screenTypes.join(','),
    state: filters.states.join(','),
    industry: filters.industries.join(','),
    style: filters.styles.join(','),
    element: elementFilter.join(','),
    app: appFilter.join(','),
    // Once the words' meaning is in the filters (see below), the server reads them as plain text.
    literal: literal ? '1' : '',
  };
  // The screenshot-text box narrows the results on the server (`text`): a batch at a time, every match counted.
  const textQuery = params.get('text')?.trim() ?? '';
  const pageFilters = { ...serverFilters, text: textQuery, brief: '1' };
  const searchKey = `${query}:${textSearch ? 'text' : 'all'}:${JSON.stringify(pageFilters)}`;
  const { data: first, loading } = useAsync(
    () => inspirationsApi.search(query, textSearch ? 'text' : undefined, undefined, { limit: LIST_STEP.screens }, pageFilters),
    `search:${searchKey}`,
  );

  // The first request brings 50 ranked screens; "Load more" (and scrolling to the end) fetches the next pages
  // and appends them. Pages are tied to the request they were loaded for, so changing anything starts over.
  type ExtraPages = { key: string; screens: Screen[]; highlights: NonNullable<typeof first>['textHighlights'] };
  const [pages, setPages] = useState<ExtraPages>({ key: '', screens: [], highlights: {} });
  // "+N more" beside the applied filters opens the Filters panel.
  const [openFilters, setOpenFilters] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const extra = pages.key === searchKey ? pages : null;
  const raw = first
    ? (() => {
        const seen = new Set(first.screens.map((s) => s.id));
        const added = (extra?.screens ?? []).filter((s) => !seen.has(s.id) && (seen.add(s.id), true));
        return { ...first, screens: [...first.screens, ...added], textHighlights: { ...first.textHighlights, ...extra?.highlights } };
      })()
    : first;
  const screenTotalAll = first?.screenTotal ?? 0;
  const hasMoreScreens = Boolean(raw && raw.screens.length < screenTotalAll);
  const loadMoreScreens = async () => {
    if (!raw || loadingMore || !hasMoreScreens) return;
    setLoadingMore(true);
    try {
      const next = await inspirationsApi.search(query, textSearch ? 'text' : undefined, undefined, { offset: raw.screens.length, limit: LIST_STEP.screens }, pageFilters);
      setPages((cur) => {
        const base = cur.key === searchKey ? cur : { key: searchKey, screens: [], highlights: {} };
        return { key: searchKey, screens: [...base.screens, ...next.screens], highlights: { ...base.highlights, ...next.textHighlights } };
      });
    } finally {
      setLoadingMore(false);
    }
  };

  // The words as text in this platform's screenshots, counted: an empty search offers them (as the search box does).
  const { data: inTextCount } = useAsync(
    () => (query && !textSearch ? inspirationsApi.search(query, 'text', undefined, { limit: 1 }, { platform: filters.platforms.join(',') }).then((r) => r.total).catch(() => 0) : Promise.resolve(0)),
    `search-in-text:${query}:${filters.platforms.join(',')}`,
  );
  const inText = inTextCount ? { count: inTextCount, href: `${INSPIRATIONS_ROUTES.searchFor(query, 'text')}&platform=${filters.platforms.includes('ios') ? 'ios' : 'web'}` } : null;
  // Until the words' meaning is in the filters (the `literal` step below), the first answer is only a stepping stone:
  // its numbers are not this page's ("dark" read loosely is 7,519 screens, then 140), so the page waits, as loading.
  const settled = literal || textSearch;
  const data = !settled ? null : raw;

  // The App filter's choices: the apps in the results, a batch at a time (by name) while its menu is open, with the
  // words typed in its search — plus the apps already ticked, so their names show on the pill.
  const [appMenu, setAppMenu] = useState<{ open: boolean; q: string }>({ open: false, q: '' });
  const onAppMenu = useCallback((q: string, isOpen: boolean) => setAppMenu((cur) => (cur.open === isOpen && cur.q === q ? cur : { open: isOpen, q })), []);
  const appMenuList = usePagedList(settled && query && appMenu.open ? searchResultAppsList(query, serverFilters, appMenu.q) : null);
  const tickedApps = useAppsByIds(appFilter);
  const appChoices = [...new Map([...appFilter.map((id) => tickedApps.get(id)).filter((a): a is App => Boolean(a)), ...appMenuList.items].map((a) => [a.id, a])).values()];

  // UI Elements: the result screens that have recorded components.
  const componentScreens = (data?.screens ?? []).filter((s) => s.elements.length > 0);

  const patternFilter = (params.get('pattern') ?? '').split(',').filter(Boolean);
  // The Patterns tab's own total once its first batch is in (set below, where the tab's list is).
  let patternTabTotal: number | null = null;

  // Each pill lists the values the results actually hold, with how many screens picking one would show (the
  // server counts each dimension with the other filters applied), most first. A new screen type appears here as
  // soon as a screen carries it. Values already picked stay listed even at 0, so they can be unticked. Without
  // counts (screenshot-text mode) the library's whole vocabulary is offered instead.
  const facetOptions = (
    facet: Record<string, number> | undefined,
    vocabulary: string[],
    picked: string[],
    label: (value: string) => string,
  ) => {
    if (!facet) return vocabulary.map((v) => ({ value: v, label: label(v) }));
    const values = Array.from(new Set([...Object.keys(facet), ...picked]));
    return values
      .map((v) => ({ value: v, label: label(v), count: facet[v] ?? 0 }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  };
  const facets = first?.facets;
  const industryOptions = facetOptions(facets?.industries, meta.taxonomy.industries, filters.industries, (v) => INDUSTRY_LABEL[v as Industry] ?? v);
  const typeOptions = facetOptions(facets?.screenTypes, meta.taxonomy.screenTypes, filters.screenTypes, screenTypeLabel);
  const stateOptions = facetOptions(facets?.states, meta.taxonomy.states, filters.states, screenStateLabel);
  const elementOptions = facetOptions(facets?.elements, meta.taxonomy.elements, elementFilter, elementLabel);
  const styleOptions = facetOptions(facets?.styles, meta.taxonomy.styles, filters.styles, styleLabel);

  const countFor = (k: ResultKind) => {
    if (!data) return undefined;
    if (k === 'apps') return data.appTotal ?? data.apps.length;
    if (k === 'screens') return screenTotalAll;
    // Every result screen with elements (the backend counts them), not only those on the pages loaded so far.
    if (k === 'ui-elements') return first?.elementScreenTotal ?? componentScreens.length;
    if (k === 'flows') return data.flowTotal ?? data.flows.length;
    // A category picked: the tab's own total; else the backend's count of every pattern screen.
    return patternFilter.length ? (patternTabTotal ?? undefined) : (first?.patternScreenTotal ?? 0);
  };

  // With no type in the URL, open on the first type (in menu order) that has results.
  // A search that names a kind of screen (a type, state or style) is after screens, so it opens there.
  const asksForScreens = filters.screenTypes.length + filters.states.length + filters.styles.length > 0;
  // The opening tab's rule is shared with the search box's "Search" row (searchResults.ts), which shows its number.
  const kind: ResultKind = pickedKind ?? (data ? openingKind(countFor, asksForScreens) : 'screens');

  // The Apps, Flows and Patterns tabs: each a batch at a time from the server (search-list, as every list loads),
  // with its exact total — only the tab on view is asked for. The search answer itself only counts them (`brief`).
  const appsTab = usePagedList(settled && query && kind === 'apps' ? searchAppsList(query, serverFilters) : null);
  const flowsTab = usePagedList(settled && query && kind === 'flows' ? searchFlowsList(query, serverFilters) : null);
  const patternsTab = usePagedList(settled && query && (kind === 'patterns' || patternFilter.length > 0) ? searchPatternsList(query, serverFilters, patternFilter) : null);
  const flowsEnd = useNearEnd(flowsTab.loadMore, flowsTab.hasMore);
  // Only the apps of the flows loaded, by id.
  const flowApps = useAppsByIds(flowsTab.items.map((e) => e.flow.appId));
  // The pattern-category pill: each category's screens on this platform (the first batch brings them).
  const patternCategoryCounts = (patternsTab.extra?.numbers ?? [])
    .filter(({ value, count }) => count > 0 || patternFilter.includes(value))
    .map(({ value, count }) => ({ value, label: value, count }));
  patternTabTotal = patternsTab.total;

  // ── URL writes ───────────────────────────────────────────────────────────
  // Changing a filter keeps the type on view, even when it was only the default, so the page doesn't jump to
  // another type as counts change.
  const replaceParams = (edit: (sp: URLSearchParams) => void) => {
    const sp = new URLSearchParams(params.toString());
    if (!sp.get('view')) sp.set('view', kind);
    edit(sp);
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  };
  const setParam = (key: string, value?: string) => replaceParams((sp) => (value ? sp.set(key, value) : sp.delete(key)));
  const updateFilters = (patch: Partial<ScreenFilters>) => {
    // The platform switch owns its own param (and the iOS default stays implicit), so it is carried over as is.
    const platform = params.get('platform');
    const next = serializeFilters({ ...filters, ...patch, platforms: [], query }, new URLSearchParams(params.toString()));
    if (platform) next.set('platform', platform);
    if (!next.get('view')) next.set('view', kind);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  const setKind = (k: ResultKind) =>
    replaceParams((sp) => {
      sp.set('view', k);
      if (sp.get('type') && KINDS.some((x) => x.id === sp.get('type'))) sp.delete('type');
    });

  useEffect(() => {
    if (literal || textSearch || !first?.intent) return;
    // The words' meaning into the filters (searchResults.ts: the search box counts its rows with the same step).
    const sp = intentParams(first.intent, meta.taxonomy.industries as string[], new URLSearchParams(params.toString()));
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  }, [first, literal, textSearch, params, pathname, router, meta.taxonomy.industries]);

  // Screenshot-text box (ScreenshotTextSearch): prefilled with the query; it writes ?text=, closing drops it.
  const closeText = () => setParam('text', undefined);

  // The words name an app that isn't on this platform ("canva" on iOS): say where it is, with a link to it, so the
  // screens that only mention it are not taken for it.
  const here: 'ios' | 'webapp' = filters.platforms.includes('ios') ? 'ios' : 'webapp';
  const elsewherePlatforms = here === 'ios' ? ['webapp', 'site'] : ['ios'];
  const { data: elsewhere } = useAsync(
    () => (!textSearch && query ? inspirationsApi.appList({ platforms: elsewherePlatforms, q: query, limit: 8 }) : Promise.resolve(null)),
    `search-elsewhere:${here}:${textSearch ? '' : query}`,
  );
  const namedElsewhere = !textSearch && query ? elsewhere?.items.find((app) => app.name.toLowerCase() === query.toLowerCase() && !app.platforms.includes(here)) : undefined;
  const elsewhereOn = namedElsewhere ? (namedElsewhere.platforms.find((p) => p !== 'site') ?? namedElsewhere.platforms[0]) : undefined;

  if (!query) {
    // Starting points come from what the store holds, so nothing here promises content that is not in the library.
    const starters = [
      ...meta.taxonomy.screenTypes.slice(0, 4).map((t) => screenTypeLabel(t)),
      ...meta.taxonomy.industries.slice(0, 4).map((i) => INDUSTRY_LABEL[i as Industry] ?? i),
    ];
    return (
      <>
        <PageHeading title="Search" />
        {starters.length > 0 ? (
          <div className="ins-trending">
            {starters.map((s) => (
              <a key={s} href={INSPIRATIONS_ROUTES.searchFor(s)} className="ins-chip">
                <SearchIcon size={12} /> {s}
              </a>
            ))}
          </div>
        ) : (
          <EmptyState title="The library is empty" description="There is nothing to search yet." />
        )}
      </>
    );
  }

  // The app and screenshot-text filters have no pill state of their own in the toolbar's left group, so they
  // are named in a line under it; the dimension pills show their own values.
  type Chip = { key: string; label: string; onRemove: () => void };
  const chips: Chip[] = [];
  if (appFilter.length) {
    const names = appFilter.map((id) => tickedApps.get(id)?.name ?? id);
    chips.push({ key: 'app', label: names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', '), onRemove: () => setParam('app', undefined) });
  }
  if (textQuery && SCREEN_KINDS.includes(kind)) chips.push({ key: 'text', label: `Text “${textQuery}”`, onRemove: closeText });

  const anyFilter =
    chips.length > 0 ||
    filters.screenTypes.length + filters.states.length + filters.industries.length + filters.styles.length + elementFilter.length + patternFilter.length > 0;
  // Whether a filter that applies to the type on view is narrowing it: screen filters don't touch apps or flows,
  // so an empty Apps list with only "Login" on isn't "nothing matches these filters".
  const kindFiltered =
    kind === 'apps' ? filters.industries.length + appFilter.length > 0 : kind === 'flows' ? appFilter.length > 0 : anyFilter;
  const clearFilters = () => {
    replaceParams((sp) => ['app', 'text', 'element', 'pattern', 'type', 'state', 'industry', 'style'].forEach((k) => sp.delete(k)));
  };
  const filteredEmpty = (
    <EmptyState play title="Nothing matches these filters" description="Try removing a filter to see more results." action={{ label: 'Clear filters', onClick: clearFilters }} />
  );

  const screenFiltersOn = SCREEN_KINDS.includes(kind);
  const unit = kind === 'apps' ? 'app' : kind === 'flows' ? 'flow' : 'screen';
  const shownTotal = data ? (countFor(kind) ?? null) : null;

  // The screen filters live in one "Filters" panel; each section only appears where it means something.
  const filterSections: FilterSection[] = [
    ...(kind === 'apps' || screenFiltersOn
      ? [{ key: 'industry', label: 'Categories', options: industryOptions, selected: filters.industries as string[], onToggle: (v: string) => updateFilters({ industries: toggleValue(filters.industries, v as Industry) }), onClear: () => updateFilters({ industries: [] }) }]
      : []),
    ...(screenFiltersOn
      ? [
          { key: 'type', label: 'Screen type', options: typeOptions, selected: filters.screenTypes as string[], onToggle: (v: string) => updateFilters({ screenTypes: toggleValue(filters.screenTypes, v as ScreenType) }), onClear: () => updateFilters({ screenTypes: [] }) },
          { key: 'state', label: 'State', options: stateOptions, selected: filters.states as string[], onToggle: (v: string) => updateFilters({ states: toggleValue(filters.states, v as ScreenState) }), onClear: () => updateFilters({ states: [] }) },
          { key: 'element', label: 'Element', options: elementOptions, selected: elementFilter, onToggle: (v: string) => setParam('element', toggleValue(elementFilter, v).join(',') || undefined), onClear: () => setParam('element', undefined) },
          { key: 'style', label: 'Style', options: styleOptions, selected: filters.styles as string[], onToggle: (v: string) => updateFilters({ styles: toggleValue(filters.styles, v as Style) }), onClear: () => updateFilters({ styles: [] }) },
        ]
      : []),
  ].filter((section) => section.options.length > 0 || section.selected.length > 0);
  const clearDimensionFilters = () => replaceParams((sp) => ['type', 'state', 'industry', 'style', 'element'].forEach((k) => sp.delete(k)));

  const textControl = <ScreenshotTextSearch applied={textQuery} prefill={query} onApply={(text) => setParam('text', text)} />;

  return (
    <>
      <PageHeading
        title={
          <>
            Results for <span className="ins-title-query">“{query}”</span>
          </>
        }
      />
      {namedElsewhere && elsewhereOn && (
        <p className="ins-search-elsewhere">
          {namedElsewhere.name} isn’t on {here === 'ios' ? 'iOS' : 'Web Apps'}.{' '}
          <Link href={INSPIRATIONS_ROUTES.app(namedElsewhere, elsewhereOn)}>
            Open {namedElsewhere.name} on {elsewhereOn === 'ios' ? 'iOS' : elsewhereOn === 'webapp' ? 'Web Apps' : 'Sites'}
            <span aria-hidden="true"> →</span>
          </Link>
        </p>
      )}

      <ToolbarRow
        total={null}
        unit={unit}
        right={
          <>
            {screenFiltersOn && textControl}
            {screenFiltersOn && <span className="ins-ftoolbar-divider" aria-hidden="true" />}
            <AppTreePill
              apps={appChoices}
              selected={appFilter}
              onApply={(ids) => setParam('app', ids.length ? ids.join(',') : undefined)}
              onQuery={onAppMenu}
              hasMore={appMenuList.hasMore}
              onLoadMore={appMenuList.loadMore}
            />
          </>
        }
      >
        {/* A kind with no results is left out (the one on view stays): a choice that opens an empty page is never offered. */}
        <KindPill kind={kind} counts={KINDS.map((k) => ({ ...k, count: countFor(k.id) })).filter((k) => k.count !== 0 || k.id === kind)} onPick={setKind} />
        {filterSections.length > 0 && <FiltersPill sections={filterSections} onClearAll={clearDimensionFilters} total={shownTotal} unit={unit} openSignal={openFilters} />}
        <AppliedFilterPills sections={filterSections} max={APPLIED_PILLS_MAX} onMore={() => setOpenFilters((n) => n + 1)} />
        {kind === 'patterns' && patternCategoryCounts.length > 0 && (
          <CheckboxFilterPill
            label="Patterns"
            options={patternCategoryCounts}
            selected={patternFilter}
            onToggle={(v) => setParam('pattern', toggleValue(patternFilter, v).join(',') || undefined)}
            onClear={() => setParam('pattern', undefined)}
          />
        )}
      </ToolbarRow>

      {chips.length > 0 && data && (
        <div className="ins-filtersum" aria-live="polite">
          {chips.map((chip) => (
            <span key={chip.key} className="ins-filtersum-chip">
              {chip.label}
              <button type="button" aria-label={`Remove ${chip.label}`} onClick={chip.onRemove}>
                <CloseIcon size={10} strokeWidth={3} />
              </button>
            </span>
          ))}
          <button type="button" className="ins-filtersum-clear" onClick={clearFilters}>
            Clear all
          </button>
        </div>
      )}

      {loading || !data ? (
        // Screen results load in the frameless app-page cards with no app line, so their skeleton matches that.
        <div className={kind === 'apps' || kind === 'flows' ? '' : 'ins-shot-panel'}>
          <ScreenGridSkeleton count={kind === 'apps' ? 4 : 10} meta={kind === 'apps'} web={webGrid} />
        </div>
      ) : (first?.total ?? 0) === 0 && !anyFilter ? (
        // Nothing here: where the same words do find something (Web Apps, Sites…), so it is never a dead end.
        <SearchEmpty query={query} platform={filters.platforms[0] ?? 'ios'} inText={inText}>
          <OtherPlatforms query={query} on={filters.platforms.includes('ios') ? 'ios' : 'webapp'} text={textSearch} />
        </SearchEmpty>
      ) : (
        <div className="ins-results">
          {kind === 'apps' && (countFor('apps') ?? 0) > 0 && (
            <section className="ins-result-section">
              {/* Same cards as the Apps page: each app's own screens, with the hover carousel and selection. */}
              <AppsGrid
                apps={appsTab.items}
                loading={!appsTab.ready}
                onLoadMore={appsTab.loadMore}
                hasMore={appsTab.hasMore}
                total={appsTab.total ?? undefined}
                webLayout={filters.platforms.every(isDesktopPlatform)}
                platforms={filters.platforms}
              />
            </section>
          )}

          {kind === 'screens' && data.screens.length > 0 && (
            <section className="ins-result-section ins-shot-panel">
              {/* Each batch from the server, as every list loads (ScreenGrid, listing.ts). */}
              <ScreenGrid
                screens={data.screens}
                webGrid={webGrid}
                showMeta={false}
                selectable
                textHighlights={textSearch || textQuery ? data.textHighlights : undefined}
                hasMore={hasMoreScreens}
                loading={loadingMore}
                onLoadMore={loadMoreScreens}
                total={screenTotalAll}
              />
            </section>
          )}

          {kind === 'ui-elements' && componentScreens.length > 0 && (
            <section className="ins-result-section ins-shot-panel">
              <ScreenGrid
                screens={componentScreens}
                webGrid={webGrid}
                showMeta={false}
                selectable
                saveItem={(s) => ({ type: 'component', id: screenItemId(s.id, s.elements.find((e) => elementFilter.includes(e)) ?? s.elements[0] ?? '') })}
                textHighlights={textSearch || textQuery ? data.textHighlights : undefined}
                hasMore={hasMoreScreens}
                loading={loadingMore}
                onLoadMore={loadMoreScreens}
                // Counted in UI-element screens, as the tab is: "Showing 12 of 412".
                total={countFor('ui-elements') ?? componentScreens.length}
              />
            </section>
          )}

          {kind === 'flows' && (countFor('flows') ?? 0) > 0 && (
            <section className="ins-result-section">
              {!flowsTab.ready ? (
                <ScreenGridSkeleton count={4} meta={false} web={webGrid} />
              ) : (
                <FlowList entries={flowsTab.items} apps={flowApps} />
              )}
              {flowsTab.hasMore && <div ref={flowsEnd} className="ins-flows-more" aria-hidden />}
              {flowsTab.hasMore && <p className="ins-list-showing">{showingLine(flowsTab.items.length, flowsTab.total ?? flowsTab.items.length, 'flow')}</p>}
            </section>
          )}

          {kind === 'patterns' && ((first?.patternTotal ?? 0) > 0 || patternFilter.length > 0) && (
            <section className="ins-result-section ins-shot-panel">
              {!patternsTab.ready ? (
                <ScreenGridSkeleton count={10} meta={false} web={webGrid} />
              ) : (
                <ScreenGrid
                  screens={patternsTab.items}
                  webGrid={webGrid}
                  showMeta={false}
                  selectable
                  saveItem={(s) => ({ type: 'pattern', id: screenItemId(s.id, patternsTab.extra?.categories[s.id] ?? '') })}
                  empty={anyFilter ? filteredEmpty : <EmptyState play title="No pattern screens matched" />}
                  hasMore={patternsTab.hasMore}
                  loading={patternsTab.loading}
                  onLoadMore={patternsTab.loadMore}
                  total={patternsTab.total ?? 0}
                />
              )}
            </section>
          )}

          {countFor(kind) === 0 &&
            !(kind === 'patterns' && (first?.patternTotal ?? 0) > 0) &&
            (kindFiltered ? filteredEmpty : (
              <>
                <EmptyState play title={`No ${KINDS.find((x) => x.id === kind)?.label.toLowerCase()} matched “${query}”`} />
                <OtherPlatforms query={query} on={filters.platforms.includes('ios') ? 'ios' : 'webapp'} text={textSearch} />
              </>
            ))}
        </div>
      )}
    </>
  );
}

/**
 * The result-type pill at the toolbar's left: shows the type on view and opens a menu of every type with its
 * count — the search page's stand-in for Explore's content-type switcher.
 */
function KindPill({
  kind,
  counts,
  onPick,
}: {
  kind: ResultKind;
  counts: { id: ResultKind; label: string; count: number | undefined }[];
  onPick: (kind: ResultKind) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  useAutoFocusMenu(open, ref);
  const active = counts.find((c) => c.id === kind);
  return (
    <div className="ins-popwrap" ref={ref}>
      <button
        type="button"
        className="ins-fpill"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Result type"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => onTriggerKeyDown(e, open, setOpen)}
      >
        {active?.label ?? 'Screens'}
        {/* How many results the type on view holds, right on the pill that picks it. */}
        {active?.count !== undefined && <span className="ins-fpill-count">{formatCount(active.count)}</span>}
        <span className="ins-fpill-chev" aria-hidden />
      </button>
      {open && (
        <MenuLayer anchor={ref}>
        <div className="ins-popover ins-fmenu" role="menu" aria-label="Result type" onKeyDown={onMenuKeyDown}>
          {counts.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              aria-current={item.id === kind ? 'page' : undefined}
              className={`ins-fmenu-item ${item.id === kind ? 'is-selected' : ''}`}
              onClick={() => {
                setOpen(false);
                if (item.id !== kind) onPick(item.id);
              }}
            >
              {item.label}
              {item.count !== undefined && <span className="ins-fmenu-count">{formatCount(item.count)}</span>}
            </button>
          ))}
        </div>
        </MenuLayer>
      )}
    </div>
  );
}

