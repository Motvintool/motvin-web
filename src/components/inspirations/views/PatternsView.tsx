'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { inspirationsApi } from '@/lib/inspirations/api';
import { browsedPlatforms, EMPTY_FILTERS } from '@/lib/inspirations/filters';
import { LIST_STEP } from '@/lib/inspirations/listing';
import { screenItemId } from '@/lib/inspirations/savedItems';
import { isDesktopPlatform, type Screen } from '@/lib/inspirations/types';
import { EmptyState } from '../EmptyState';
import { NavPill, ToolbarRow } from '../FilterToolbar';
import { PaletteFilter } from '../PaletteFilter';
import { GridIcon } from '../Icons';
import { PageHeading } from '../PageHeading';
import { ScreenGrid } from '../ScreenGrid';
import { ScreenshotTextSearch } from '../ScreenshotTextSearch';
import { ScreenGridSkeleton } from '../Skeletons';
import { useAsync } from '../useAsync';
import { useMeta } from '../useMeta';
import { usePaletteApps } from '../usePaletteApps';
import { usePagedList } from '../usePagedList';
import { patternsList } from '@/lib/inspirations/lists';
import { CheckboxFilterPill } from './AppDetailView';


/**
 * /inspirations/patterns — the pattern library, shown the way search shows pattern results: the screens the
 * patterns were found on, in the frameless app-page grid, with a Category pill to narrow by category
 * (?category=Forms,Modals) and a Pattern pill to narrow to single patterns (?pattern=dialogs) — what a
 * screen's pattern chip opens. Follows the platform switch like every other browse page.
 *
 * A pattern only appears once real screens match it, so this page grows as the store does.
 */
/** What each batch brings beside its screens: the words found, and each screen's pattern category. */
type PatternExtra = { highlights: Record<string, Array<{ left: number; top: number; width: number; height: number }>>; categories: Record<string, string> };

export function PatternsView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const meta = useMeta();
  const platforms = browsedPlatforms(params);
  // Webs (websites and web apps) are landscape screenshots: the web grid, as an app page shows them.
  const webGrid = platforms.every(isDesktopPlatform);
  const picked = (params.get('category') ?? '').split(',').filter(Boolean);
  const pickedPatterns = (params.get('pattern') ?? '').split(',').filter(Boolean);
  // The colour filter: only screens of apps whose brand colour (their logo's) is one of the picked ones.
  const colour = usePaletteApps(platforms);

  // The colour filter as the server is asked for it: the matching apps ('-' when none matches).
  const textQuery = params.get('text')?.trim() ?? '';

  // The pills' numbers, from the server (never the screens): distinct screens per category, and per pattern within
  // the picked categories — on this platform, of the picked colours' apps.
  const { data: counts } = useAsync(
    () =>
      inspirationsApi.patternCounts(platforms, undefined, picked, colour.colour || undefined),
    `pattern-counts:${platforms.join(',')}:${colour.colour}:${picked.join(',')}`,
  );
  const categoryOptions = (counts?.categories ?? []).map((c) => ({ value: c.category, label: c.category, count: c.count }));
  const patternOptions = (counts?.patterns ?? []).map((p) => ({ value: p.slug, label: p.name, count: p.count }));

  // The grid: the screens of the picked patterns (else the picked categories, else every pattern), a batch at a time
  // from the server with the exact total — words in the screenshot and colours narrow it there too.
  const grid = usePagedList(colour.ready ? patternsList({ platforms, categories: picked, patterns: pickedPatterns, colour: colour.colour, text: textQuery }) : null);
  const setText = (text: string | undefined) => {
    const sp = new URLSearchParams(params.toString());
    if (text) sp.set('text', text);
    else sp.delete('text');
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const setList = (key: 'category' | 'pattern', next: string[]) => {
    const sp = new URLSearchParams(params.toString());
    if (next.length) sp.set(key, next.join(','));
    else sp.delete(key);
    // A new category choice starts the pattern choice over.
    if (key === 'category') sp.delete('pattern');
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const setCategories = (next: string[]) => setList('category', next);
  const setPatterns = (next: string[]) => setList('pattern', next);

  return (
    <>
      <PageHeading title="Patterns" />

      <ToolbarRow total={null} unit="screen" right={<ScreenshotTextSearch applied={textQuery} onApply={setText} />}>
        <NavPill counts={meta.counts} activeCount={grid.total} />
        {/* The colour filter just after the page switch, where Screens has it. */}
        <PaletteFilter
          selected={colour.palette}
          onChange={(next) => {
            colour.setPalette(next);
          }}
          counts={colour.counts}
          align="start"
        />
        {categoryOptions.length > 0 && (
          <CheckboxFilterPill
            label="Category"
            options={categoryOptions}
            selected={picked}
            onToggle={(v) => setCategories(picked.includes(v) ? picked.filter((c) => c !== v) : [...picked, v])}
            onClear={() => setCategories([])}
          />
        )}
        {patternOptions.length > 0 && (
          <CheckboxFilterPill
            label="Pattern"
            options={patternOptions}
            selected={pickedPatterns}
            onToggle={(v) => setPatterns(pickedPatterns.includes(v) ? pickedPatterns.filter((p) => p !== v) : [...pickedPatterns, v])}
            onClear={() => setPatterns([])}
          />
        )}
      </ToolbarRow>

      <section className="ins-shot-panel">
        {!grid.ready ? (
          <ScreenGridSkeleton count={10} meta={false} web={webGrid} />
        ) : (
          <ScreenGrid
            // A batch at a time from the server, as every list (usePagedList, listing.ts).
            screens={grid.items}
            onLoadMore={grid.loadMore}
            hasMore={grid.hasMore}
            loading={grid.loading}
            total={grid.total ?? undefined}
            webGrid={webGrid}
            showMeta={false}
            selectable
            saveItem={(s) => ({ type: 'pattern', id: screenItemId(s.id, grid.extra?.categories[s.id] ?? '') })}
            textHighlights={textQuery ? grid.extra?.highlights : undefined}
            empty={
              <EmptyState
                play={Boolean(textQuery || picked.length || pickedPatterns.length || colour.palette.length)}
                icon={<GridIcon size={22} />}
                title={
                  textQuery
                    ? `No pattern screens contain “${textQuery}”`
                    : pickedPatterns.length
                      ? 'No screens for this pattern on this platform yet'
                      : picked.length
                      ? 'No pattern screens in these categories yet'
                      : colour.palette.length
                        ? 'No pattern screens from apps of these colours'
                        : 'No patterns matched yet'
                }
                description={
                  textQuery || picked.length || pickedPatterns.length || colour.palette.length
                    ? undefined
                    : 'Patterns are matched against stored screens when the manifest is built. Add screens and they fill in on their own.'
                }
                action={
                  textQuery
                    ? { label: 'Clear text search', onClick: () => setText(undefined) }
                    : picked.length || pickedPatterns.length
                      ? { label: 'Show all patterns', onClick: () => setCategories([]) }
                      : colour.palette.length
                        ? { label: 'Clear colours', onClick: () => colour.setPalette([]) }
                        : undefined
                }
              />
            }
          />
        )}
      </section>
    </>
  );
}
