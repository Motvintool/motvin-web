'use client';

import { countOf, LIST_STEP } from '@/lib/inspirations/listing';
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { inspirationsApi, type SiteNumbers } from '@/lib/inspirations/api';
import { browsedPlatforms, isWebsPlatforms } from '@/lib/inspirations/filters';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { INDUSTRY_LABEL, PAGE_TYPE_LABEL, pageTypeLabel, SECTION_TYPE_LABEL, sectionTypeLabel } from '@/lib/inspirations/taxonomy';
import type { Screen } from '@/lib/inspirations/types';
import { ScreenGridSkeleton } from '../Skeletons';
import { EmptyState } from '../EmptyState';
import { NavPill, SortPill, ToolbarRow, type SortOption } from '../FilterToolbar';
import { APPLIED_PILLS_MAX, AppliedFilterPills, FiltersPill, type FilterSection } from '../FiltersPanel';
import { PageHeading } from '../PageHeading';
import { PALETTE_PARAM, PaletteFilter } from '../PaletteFilter';
import { usePaletteApps } from '../usePaletteApps';
import { SITE_TYPE_PARAM, SiteGrid, type SiteTab } from '../SitePages';
import { useAppsByIds } from '../useAppsByIds';
import { useAsync } from '../useAsync';
import { usePagedList } from '../usePagedList';
import { sitesList } from '@/lib/inspirations/lists';
import { useMeta } from '../useMeta';

type SiteSort = 'curated' | 'newest' | 'oldest' | 'site';
const SITE_SORTS: SortOption<SiteSort>[] = [
  { value: 'curated', label: 'Most popular' },
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'site', label: 'By site' },
];

/**
 * /inspirations/sites — every site's full pages, or their sections, in one grid (Webs only): what the
 * Screens page is for Web Apps, with the same row of chips — the content pill (Webs › Full Pages / Sections),
 * the colour chip, Filters (page or section type) with the applied ones beside it, and the sort on the right. Each card
 * names its website and opens in the screen preview.
 */
/** What each batch brings beside its pages: the words found, and (the first batch) every menu's numbers. */
type SiteExtra = { highlights: Record<string, Array<{ left: number; top: number; width: number; height: number }>>; numbers?: SiteNumbers };

export function SitesView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const meta = useMeta();
  const [openFilters, setOpenFilters] = useState(0);
  // The colour chip, as on Screens: the websites whose brand colour (their logo's) is one of those picked.
  const colour = usePaletteApps(['site']);

  // Sites are in Webs only. A link with no platform (an old or shared one) is Webs' own page; switched to iOS here,
  // the visitor goes to the Screens page (iPhone screens).
  const inWebs = isWebsPlatforms(browsedPlatforms(params));
  const namesPlatform = params.has('platform');
  useEffect(() => {
    if (inWebs) return;
    if (namesPlatform) {
      router.replace(INSPIRATIONS_ROUTES.screens, { scroll: false });
      return;
    }
    const sp = new URLSearchParams(window.location.search);
    sp.set('platform', 'web');
    router.replace(`${INSPIRATIONS_ROUTES.sites}?${sp}`, { scroll: false });
  }, [inWebs, namesPlatform, router]);

  const tab: SiteTab = params.get('tab') === 'sections' ? 'sections' : 'full-page';
  const list = (name: string) => (params.get(name) ?? '').split(',').filter(Boolean);
  const types = list(SITE_TYPE_PARAM);
  // A site's category (E-commerce, AI…) is its app's: Explore's Site column links here with ?industry=.
  const industries = list('industry');
  // Words searched for in the search box's Sites (?q=): every word in the site's name, the page's or section's
  // name and type, its heading or its address (the server reads them as siteMatches does).
  const query = (params.get('q') ?? '').trim();
  // Text in a screenshot, from the search box's Sites (?text=): the sections whose picture shows those words, and the
  // pages they are on.
  const textQuery = (params.get('text') ?? '').trim();
  // The same words as text in the pictures, counted: an empty words search offers them (as the search box does).
  const { data: inText } = useAsync(
    () => (query && !textQuery ? inspirationsApi.search(query, 'text', undefined, { limit: 1 }, { platform: 'site' }).then((r) => r.total).catch(() => 0) : Promise.resolve(0)),
    `sites-in-text:${query}`,
  );
  const rawSort = params.get('sort');
  const sort: SiteSort = SITE_SORTS.some((s) => s.value === rawSort) ? (rawSort as SiteSort) : 'curated';
  // Every choice lives in the address, as on the Screens page; the tab comes from the content pill.
  const setParam = (name: string, values: string[] | string | null) => {
    const sp = new URLSearchParams(params.toString());
    const value = Array.isArray(values) ? values.join(',') : values;
    if (value) sp.set(name, value);
    else sp.delete(name);
    sp.set('platform', 'web');
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  };
  const toggle = (name: string, now: string[], value: string) => setParam(name, now.includes(value) ? now.filter((v) => v !== value) : [...now, value]);

  // The grid: a batch at a time from the server (usePagedList), every choice asked there. The first batch also
  // brings every menu's numbers, each counted with the words and every other choice applied.
  const grid = usePagedList(colour.ready ? sitesList({ tab, types, industries, colour: colour.colour, query, text: textQuery, sort }) : null);
  // Only the websites of the cards loaded — never the whole app list.
  const gridApps = useAppsByIds(grid.items.map((s) => s.appId));
  const numbers = grid.extra?.numbers;
  const typeRank = Object.keys(tab === 'sections' ? SECTION_TYPE_LABEL : PAGE_TYPE_LABEL);
  const rank = (t: string) => (typeRank.includes(t) ? typeRank.indexOf(t) : typeRank.length);
  const typeCounts = new Map((numbers?.types ?? []).map((t) => [t.value, t.count]));
  types.forEach((t) => { if (!typeCounts.has(t)) typeCounts.set(t, 0); });
  const categoryCounts = new Map((numbers?.categories ?? []).map((c) => [c.value, c.count]));
  industries.forEach((i) => { if (!categoryCounts.has(i)) categoryCounts.set(i, 0); });
  // Each colour counted among the sites the words and the other choices leave (the server says which).
  const colourCounts = numbers?.colours ?? {};
  const filterSections: FilterSection[] = [
    {
      key: 'industry',
      label: 'Category',
      options: [...categoryCounts.entries()].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, label: INDUSTRY_LABEL[value as keyof typeof INDUSTRY_LABEL] ?? value, count })),
      selected: industries,
      onToggle: (v: string) => toggle('industry', industries, v),
      onClear: () => setParam('industry', null),
    },
    {
      key: 'type',
      label: tab === 'sections' ? 'Section type' : 'Page type',
      options: [...typeCounts.entries()]
        .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
        .map(([value, count]) => ({ value, label: tab === 'sections' ? sectionTypeLabel(value) : pageTypeLabel(value), count })),
      selected: types,
      onToggle: (v: string) => toggle(SITE_TYPE_PARAM, types, v),
      onClear: () => setParam(SITE_TYPE_PARAM, null),
    },
  ].filter((section) => section.options.length > 0);

  const loading = !grid.ready;
  const unit = tab === 'sections' ? 'section' : 'page';
  // While words are searched, the pill's Full Pages and Sections keep them, each with how many match.
  const searchCounts = textQuery || query
    ? { param: textQuery ? ('text' as const) : ('q' as const), words: textQuery || query, pages: numbers?.pages ?? null, sections: numbers?.sections ?? null }
    : undefined;
  // An empty grid says why: the words searched (nothing to remove then), or the filters picked.
  const filtered = Boolean(params.get(SITE_TYPE_PARAM) || params.get('industry') || params.get(PALETTE_PARAM));
  const searched = textQuery || query;
  // Worded as the search page's own empty result on iOS and Web Apps ("Nothing matched “…”"), so every platform says it alike.
  const emptyTitle = searched ? `Nothing matched “${searched}”` : tab === 'sections' ? 'No site sections match' : 'No site pages match';
  const emptyHint = searched && !filtered ? 'Try a broader phrase, or check the spelling.' : 'Try removing a filter.';

  return (
    <>
      {/* Named by what is on show, as the content pill names it ("Full Pages", "Sections"). */}
      {/* Words searched for: titled as the search's own results are ("Results for “price”"); the content pill says
          Full Pages or Sections. */}
      <PageHeading
        title={textQuery || query ? (
          <>
            Results for <span className="ins-title-query">“{textQuery || query}”</span>
          </>
        ) : tab === 'sections' ? 'Sections' : 'Full Pages'}
      />
      <ToolbarRow total={null} right={<SortPill value={sort} options={SITE_SORTS} onChange={(next) => setParam('sort', next === 'curated' ? null : next)} />}>
        <NavPill counts={meta.counts} activeCount={grid.total} siteSearch={searchCounts} />
        {/* Each colour counted among the sites the words searched and the other filters leave, so its number is what picking it shows. */}
        <PaletteFilter selected={colour.palette} onChange={colour.setPalette} counts={colourCounts} align="start" />
        <FiltersPill
          sections={filterSections}
          onClearAll={() => {
            const sp = new URLSearchParams(params.toString());
            sp.delete(SITE_TYPE_PARAM);
            sp.delete('industry');
            sp.delete(PALETTE_PARAM);
            sp.delete('q');
            sp.delete('text');
            router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
          }}
          total={grid.total}
          unit={unit}
          openSignal={openFilters}
        />
        <AppliedFilterPills sections={filterSections} max={APPLIED_PILLS_MAX} onMore={() => setOpenFilters((n) => n + 1)} />
      </ToolbarRow>
      <section className="ins-tabpanel ins-shot-panel ins-site-panel">
        {/* While the lists (and a text search) load, the grid's placeholders, never a blank page. */}
        {loading ? (
          <ScreenGridSkeleton count={8} web meta={false} />
        ) : (
          <SiteGrid
            // A batch at a time from the server (usePagedList), as every list.
            screens={grid.items}
            onLoadMore={grid.loadMore}
            hasMore={grid.hasMore}
            loading={grid.loading}
            total={grid.total ?? undefined}
            apps={gridApps}
            tab={tab}
            textHighlights={textQuery ? grid.extra?.highlights : undefined}
            empty={
              <EmptyState
                play
                title={emptyTitle}
                description={emptyHint}
                // Nothing by name, but the words are in the pictures: one click to those sections, with how many.
                action={query && !textQuery && inText ? { label: `Text in Screenshot · ${countOf(inText, 'section', 'sections')}`, href: `${INSPIRATIONS_ROUTES.sites}?platform=web&tab=sections&text=${encodeURIComponent(query)}` } : undefined}
              />
            }
          />
        )}
      </section>
    </>
  );
}
