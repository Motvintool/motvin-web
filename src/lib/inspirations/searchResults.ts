import { inspirationsApi, type SearchResults } from './api';
import { browsedPlatforms, parseFilters } from './filters';
import { LIST_STEP } from './listing';

/**
 * The search page reads what the words mean ("pricing" is a screen type, "dark" a style) into its filters and then
 * searches them as plain words (`literal`). That step lives here, once: the page does it (SearchView), and every
 * pointer to the page — the search box's "Pricing on iOS" — counts with it, so the number a row shows is the number
 * the page then shows.
 */
export function intentParams(intent: SearchResults['intent'], industries: readonly string[], base: URLSearchParams): URLSearchParams {
  const sp = new URLSearchParams(base.toString());
  const take = (key: string, values: string[]) => {
    if (!values.length || sp.get(key)) return;
    sp.set(key, values.join(','));
  };
  take('type', intent.screenTypes);
  take('industry', intent.industries.filter((v) => industries.includes(v)));
  take('style', intent.styles);
  // A word that is a screen type and a state too ("modal") is the type: asking for both at once would leave only
  // the few screens that are both.
  take('state', (intent.states ?? []).filter((state) => !intent.screenTypes.includes(state)));
  if (intent.platforms.length === 1 && !sp.get('platform') && intent.platforms[0] !== 'ios') sp.set('platform', intent.platforms[0]);
  sp.set('literal', '1');
  return sp;
}

/** The server filters the search page sends for its URL (as SearchView builds them). */
export function serverFiltersOf(sp: URLSearchParams) {
  const filters = { ...parseFilters(sp), platforms: browsedPlatforms(sp) };
  return {
    platform: filters.platforms.join(','),
    type: filters.screenTypes.join(','),
    state: filters.states.join(','),
    industry: filters.industries.join(','),
    style: filters.styles.join(','),
    element: '',
    app: '',
    literal: sp.get('literal') ? '1' : '',
  };
}

/**
 * A screen's platform from its id alone ("airbnb-ios-versions-…", "ramp-site-versions-…"), so pattern results can be
 * counted per platform without fetching every screen they were found on.
 */
export function platformOfScreenId(id: string): 'ios' | 'webapp' | 'site' | null {
  return (id.match(/-(ios|webapp|site)-versions-/)?.[1] as 'ios' | 'webapp' | 'site' | undefined) ?? null;
}

/** The search page's tabs, in the order it offers them. */
export const RESULT_KINDS = ['apps', 'screens', 'ui-elements', 'patterns', 'flows'] as const;
export type ResultKind = (typeof RESULT_KINDS)[number];

/**
 * The tab the search page opens on: screens when the words name a kind of screen (a type, state or style) and some
 * match, else the first tab, in order, that has results. One rule for the page and for the search box's "Search"
 * row, which shows that tab's number.
 */
export function openingKind(countOf: (kind: ResultKind) => number | undefined, asksForScreens: boolean): ResultKind {
  if (asksForScreens && countOf('screens')) return 'screens';
  return RESULT_KINDS.find((kind) => countOf(kind)) ?? 'screens';
}

/**
 * Where the search page lands for these words on one platform, how many screens it then shows, and the tab it
 * opens on with that tab's number — the same requests the page makes (so they come from its cache when it opens).
 */
export async function searchResultsOn(query: string, platform: 'ios' | 'webapp'): Promise<{ href: string; screens: number; opens: { kind: ResultKind; count: number } }> {
  const base = new URLSearchParams({ q: query, platform: platform === 'ios' ? 'ios' : 'web' });
  const [first, meta] = await Promise.all([
    inspirationsApi.search(query, undefined, undefined, { limit: LIST_STEP.screens }, serverFiltersOf(base)),
    inspirationsApi.getMeta(),
  ]);
  const sp = intentParams(first.intent, meta.taxonomy.industries, base);
  const final = await inspirationsApi.search(query, undefined, undefined, { limit: LIST_STEP.screens }, serverFiltersOf(sp));
  // Pattern results are shown as their screens on this platform (as SearchView lists them).
  const patternScreens = new Set(final.patterns.flatMap((p) => p.screenIds).filter((id) => platformOfScreenId(id) === platform)).size;
  const counts: Record<ResultKind, number> = {
    apps: final.apps.length,
    screens: final.screenTotal,
    'ui-elements': final.elementScreenTotal ?? 0,
    patterns: final.patternScreenTotal ?? patternScreens,
    flows: final.flows.length,
  };
  const asks = Boolean(sp.get('type') || sp.get('state') || sp.get('style'));
  const kind = openingKind((k) => counts[k], asks);
  return { href: `/inspirations/search?${sp.toString()}`, screens: final.screenTotal, opens: { kind, count: counts[kind] } };
}
