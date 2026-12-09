'use client';

import { LIST_AHEAD, LIST_STEP, showingLine } from '@/lib/inspirations/listing';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { inspirationsApi, type Counted } from '@/lib/inspirations/api';
import { browsedPlatforms } from '@/lib/inspirations/filters';
import { FLOW_KINDS } from '@/lib/inspirations/flowKinds';
import { flowCategoryLabel } from '@/lib/inspirations/taxonomy';
import { type Flow, type Screen } from '@/lib/inspirations/types';
import { EmptyState } from '../EmptyState';
import { FilterPill, NavPill, ToolbarRow } from '../FilterToolbar';
import { FlowList } from '../FlowList';
import { FlowIcon } from '../Icons';
import { PageHeading } from '../PageHeading';
import { PaletteFilter } from '../PaletteFilter';
import { FlowListSkeleton } from '../Skeletons';
import { useAppsByIds } from '../useAppsByIds';
import { usePagedList } from '../usePagedList';
import { flowsList } from '@/lib/inspirations/lists';
import { useMeta } from '../useMeta';
import { usePaletteApps } from '../usePaletteApps';


/**
 * /inspirations/flows — stored multi-screen journeys.
 *
 * Categories come from the flows themselves rather than a fixed list, because
 * they are free text: a library ends up with journeys no preset anticipated.
 * Platform is a second filter, since the same journey differs per platform.
 */
/** The Category and Flow menus' numbers (the first batch brings them). */
type FlowNumbers = { categories: Counted[]; kinds: Counted[] };

export function FlowsView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const meta = useMeta();

  const category = params.get('category') ?? undefined;
  // One standard kind of flow across apps (Logging In — flowKinds.ts), from the search's Flows tab or its own
  // pill; any value outside the list is ignored.
  const rawKind = params.get('kind');
  const kind = FLOW_KINDS.find((k) => k === rawKind);
  // No param means the iOS default; Webs is websites and web apps together —
  // the same platforms every feed and the header nav use.
  const platforms = browsedPlatforms(params);
  const platform = platforms.join(',');

  // The colour filter: only flows of apps whose brand colour (their logo's) is one of the picked ones.
  const colour = usePaletteApps(platforms);

  // The list: a batch of flows at a time from the server, each with its screens (usePagedList), every choice asked
  // there. The first batch also brings the Category and Flow menus' numbers.
  const list = usePagedList(colour.ready ? flowsList({ platforms, category, kind, colour: colour.colour }) : null);
  // The pills offer only what this platform has (with how many each, the other choice applied) — a choice that
  // lists nothing never shows.
  const numbers = list.extra;
  const categoryCount = new Map((numbers?.categories ?? []).map((c) => [c.value, c.count]));
  const kindCount = new Map((numbers?.kinds ?? []).map((k) => [k.value, k.count]));
  const categoryOptions = meta.taxonomy.flowCategories
    .filter((c) => !numbers || categoryCount.has(c) || c === category)
    .map((c) => ({ value: c, label: flowCategoryLabel(c), count: categoryCount.get(c) }));
  const kindOptions = FLOW_KINDS.filter((k) => !numbers || kindCount.has(k) || k === kind).map((k) => ({ value: k, label: k, count: kindCount.get(k) }));

  const loading = !list.ready;
  const narrowed = Boolean(category || kind || colour.palette.length || params.get('platform'));
  const entries = list.items;
  const apps = useAppsByIds(entries.map((e) => e.flow.appId));
  const hasMore = list.hasMore;

  // The end of the list: once it scrolls into view, the next batch.
  const endRef = useRef<HTMLDivElement>(null);
  const canLoadMore = hasMore && !list.loading;
  const loadMore = list.loadMore;
  useEffect(() => {
    const end = endRef.current;
    if (!end || !canLoadMore) return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) loadMore();
      },
      { rootMargin: LIST_AHEAD },
    );
    seen.observe(end);
    return () => seen.disconnect();
  }, [canLoadMore, loadMore, entries.length]);

  // One URL write per call: two sequential setParam calls would each start
  // from this render's (stale) params, so the second would resurrect the key
  // the first had just deleted.
  const setParams = (patch: Record<string, string | undefined>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value) sp.set(key, value);
      else sp.delete(key);
    }
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const setParam = (key: string, value?: string) => setParams({ [key]: value });

  return (
    <>
      <PageHeading title="Flows" />
      {/* Same toolbar shape as the Screens page: one pill per dimension.
          Category is single-select because the flows API takes one category;
          Platform only appears once the library actually spans more than one. */}
      {/* The count in the page pill ("Flows 623"), where every list page has it. */}
      <ToolbarRow total={null} unit="flow">
        <NavPill counts={meta.counts} activeCount={list.total} />
        {/* The colour filter just after the page switch, where Screens has it. */}
        <PaletteFilter selected={colour.palette} onChange={colour.setPalette} counts={colour.counts} align="start" />
        <FilterPill
          label="Category"
          options={categoryOptions}
          selected={category ? [category] : []}
          onToggle={(v) => setParam('category', v === category ? undefined : v)}
          onClear={() => setParam('category')}
          multi={false}
        />
        <FilterPill
          label="Flow"
          options={kindOptions}
          selected={kind ? [kind] : []}
          onToggle={(v) => setParam('kind', v === kind ? undefined : v)}
          onClear={() => setParam('kind')}
          multi={false}
        />
      </ToolbarRow>

      {loading ? (
        <FlowListSkeleton />
      ) : entries.length === 0 ? (
        // "Filtered" means the visitor chose something beyond the defaults —
        // a category, or a platform explicitly in the URL. The iOS default
        // isn't a filter they can clear.
        <EmptyState
          play={narrowed}
          icon={<FlowIcon size={22} />}
          title={narrowed ? 'No flows match this filter' : 'No flows here yet'}
          description={
            category || params.get('platform')
              ? undefined
              : 'We add new flows regularly. Check back soon.'
          }
          action={
            narrowed
              ? {
                  label: 'Show all flows',
                  onClick: () => setParams({ category: undefined, kind: undefined, color: undefined, platform: undefined }),
                }
              : undefined
          }
        />
      ) : (
        <>
          <FlowList entries={entries} apps={apps} />
          {hasMore && <div ref={endRef} aria-hidden />}
          {hasMore && <p className="ins-list-showing">{showingLine(entries.length, list.total ?? entries.length, 'flow')}</p>}
        </>
      )}
    </>
  );
}
