'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { inspirationsApi, type AppListNumbers } from '@/lib/inspirations/api';
import { LIST_STEP } from '@/lib/inspirations/listing';
import { browsedPlatforms, isWebsPlatforms } from '@/lib/inspirations/filters';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { INDUSTRY_LABEL } from '@/lib/inspirations/taxonomy';
import { isDesktopPlatform, type App, type Industry, type Platform } from '@/lib/inspirations/types';
import { AppsGrid } from '../AppsGrid';
import { FilterPill, NavPill, SortPill, ToolbarRow, type SortOption } from '../FilterToolbar';
import { APPLIED_PILLS_MAX, AppliedFilterPills, FiltersPill } from '../FiltersPanel';
import { PageHeading } from '../PageHeading';
import { PALETTE_PARAM, PaletteFilter } from '../PaletteFilter';
import { APP_FILTER_PARAMS, appFilterPicks, useAppFilters } from '../useAppFilters';
import { usePagedList } from '../usePagedList';
import { appsList } from '@/lib/inspirations/lists';
import { usePaletteApps } from '../usePaletteApps';
import { useMeta } from '../useMeta';
import { useToday } from '../useToday';

/**
 * "Curated" is the backend's default order (no sort param sent) — the
 * manifest's own ranking, apps with the most screens first.
 */
type AppSort = 'curated' | 'newest' | 'oldest' | 'az' | 'rating';
const APP_SORTS: SortOption<AppSort>[] = [
  { value: 'curated', label: 'Most popular' },
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'az', label: 'A–Z' },
  { value: 'rating', label: 'Top rated' },
];

/** On "New this week" the default order is the admin's (Library admin → Week’s new apps), not popularity. */
const WEEK_SORTS: SortOption<AppSort>[] = [{ value: 'curated', label: 'Featured' }, ...APP_SORTS.slice(1)];

/**
 * /inspirations/apps — every app that has screens in the store, behind the
 * same toolbar as the other browse pages. Industry filters via the API (one
 * category per request); platform narrows client-side against each app's own
 * platform list, so the header's platform switch carries into this page too.
 *
 * `week` is /inspirations/new: the same page and toolbar over only the apps
 * the admin picked for it (newThisWeek) — in their order by default.
 */
export function AppsView({ week = false }: { week?: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const meta = useMeta();

  // The section being browsed: iOS by default, or Webs (websites and web apps
  // together) — the same platforms every feed and the header nav use.
  const platforms = browsedPlatforms(params);
  // In Webs, the content menu's Web Apps (`?show=webapps`) and Webs (`?show=sites`, websites) each list their own;
  // with neither, Webs lists both.
  const show = isWebsPlatforms(platforms) ? params.get('show') : null;
  const showOnly: Platform | null = show === 'webapps' ? 'webapp' : show === 'sites' || show === 'webs' ? 'site' : null;

  // The list: a batch of cards at a time from the server (usePagedList) — the section (Web Apps or Sites alone), the
  // week's picks, the category, sort, every Filters pick and the colour all worked out there. The first batch also
  // brings the Filters' numbers, the categories this list holds and the apps the filters leave.
  const sectionPlatforms: Platform[] = showOnly ? [showOnly] : platforms;
  const colour = usePaletteApps(sectionPlatforms);
  const rawIndustry = params.get('industry') ?? undefined;
  const rawSort = params.get('sort');
  const sorts = week ? WEEK_SORTS : APP_SORTS;
  const sort: AppSort = sorts.some((s) => s.value === rawSort) ? (rawSort as AppSort) : 'curated';
  const today = useToday();
  const picks = appFilterPicks(params);
  const list = usePagedList(
    colour.ready
      ? appsList({ platforms, only: showOnly, week, industries: rawIndustry ? [rawIndustry] : [], sort, picks, colour: colour.colour, today })
      : null,
  );
  const numbers = list.extra;
  // The Categories pill's choices: the categories this list holds (Sites: the websites' own, as E-commerce), the
  // platform's usual order first; on New this week only the week's picks' — none, and the pill is left out.
  const held = new Set(numbers?.industries ?? []);
  const usual = meta.taxonomy.industries as Industry[];
  const industries: Industry[] = numbers
    ? [...usual.filter((i) => held.has(i)), ...([...held].filter((i) => !usual.includes(i as Industry)).sort() as Industry[])]
    : week
      ? []
      : usual;
  const industry = rawIndustry && (!numbers || industries.includes(rawIndustry as Industry)) ? (rawIndustry as Industry) : undefined;

  const setParam = (key: string, value?: string) => {
    const sp = new URLSearchParams(params.toString());
    if (value) sp.set(key, value);
    else sp.delete(key);
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const appFilters = useAppFilters(numbers);
  // Each colour counted among the apps the filters leave (the server says which).
  const paletteCounts = numbers?.colours ?? {};
  const palette = colour.palette;
  // "+N more" beside the applied filters opens the Filters panel.
  const [openFilters, setOpenFilters] = useState(0);
  const loading = !list.ready;
  const narrowed = Boolean(industry || appFilters.active || palette.length);

  return (
    <>
      <PageHeading
        title={week ? 'New this week\u2004🎉' : showOnly === 'webapp' ? 'Web Apps' : showOnly === 'site' ? 'Sites' : isWebsPlatforms(platforms) ? 'Web Apps & Sites' : 'Apps'}
        eyebrow={
          week && !loading
            ? `${list.total ?? 0} ${list.total === 1 ? 'app' : 'apps'} added this week`
            : undefined
        }
      />

      {/* No running count on the app list. */}
      <ToolbarRow
        total={null}
        unit="app"
        right={
          <>
            <PaletteFilter selected={palette} onChange={colour.setPalette} counts={paletteCounts} />
            <FiltersPill sections={appFilters.sections} onClearAll={appFilters.clear} total={list.total} unit="app" atEnd openSignal={openFilters} />
          </>
        }
      >
        <NavPill counts={meta.counts} />
        {industries.length > 0 && (
          <FilterPill
            label="Categories"
            options={industries.map((i) => ({ value: i, label: INDUSTRY_LABEL[i] ?? i }))}
            selected={industry ? [industry] : []}
            onToggle={(v) => setParam('industry', v === industry ? undefined : v)}
            onClear={() => setParam('industry')}
            multi={false}
          />
        )}
        <SortPill value={sort} options={sorts} onChange={(next) => setParam('sort', next === 'curated' ? undefined : next)} asPill />
        <AppliedFilterPills sections={appFilters.sections} max={APPLIED_PILLS_MAX} onMore={() => setOpenFilters((n) => n + 1)} />
      </ToolbarRow>

      {/* "Filtered" means an explicit choice beyond the defaults — a category,
          or a platform actually present in the URL; the iOS default isn't a
          filter the visitor can clear. */}
      <AppsGrid
        // A batch at a time from the server (usePagedList), as every list.
        apps={list.items}
        onLoadMore={list.loadMore}
        hasMore={list.hasMore}
        total={list.total ?? undefined}
        loading={loading}
        webLayout={platforms.every(isDesktopPlatform)}
        platforms={platforms}
        unit={showOnly === 'site' ? 'site' : showOnly === 'webapp' ? 'web app' : undefined}
        emptyTitle={
          narrowed || (params.get('platform') && !week) ? 'No apps match these filters' : week ? 'No new apps this week' : 'No apps here yet'
        }
        emptyPlay={Boolean(narrowed || (params.get('platform') && !week))}
        emptyDescription={
          narrowed || (params.get('platform') && !week)
            ? undefined
            : week
              ? 'We add new apps every week. Check back soon.'
              : 'We add new apps regularly. Check back soon.'
        }
        emptyAction={
          week && !narrowed
            ? {
                label: 'Browse all apps',
                href: `${INSPIRATIONS_ROUTES.apps}${params.get('platform') ? `?platform=${params.get('platform')}` : ''}`,
              }
            : narrowed || params.get('platform')
            ? {
                label: narrowed ? 'Clear filters' : 'Show all apps',
                onClick: () => {
                  // The category, the colours and every app filter go; Apps / Webs stays, unless it was the only narrowing.
                  const sp = new URLSearchParams(params.toString());
                  for (const key of ['industry', PALETTE_PARAM, ...APP_FILTER_PARAMS, ...(narrowed ? [] : ['platform'])]) sp.delete(key);
                  const qs = sp.toString();
                  router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
                },
              }
            : undefined
        }
      />
    </>
  );
}
