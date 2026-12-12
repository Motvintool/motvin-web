import { inspirationsApi, type AppListNumbers, type Counted, type SiteNumbers } from './api';
import { EMPTY_FILTERS } from './filters';
import { LIST_STEP } from './listing';
import type { App, Flow, Platform, Screen } from './types';

/**
 * Every browse list, defined once: its key (what names it — a new key starts over) and how a batch of it is asked
 * for. A page hands the definition to usePagedList; the server's first-load seeds (seeds.ts) ask the same
 * definition for its first batch. So the page and the seed can never name or fetch a list differently.
 *
 * No React here: the server imports it too.
 */
export type Batch<T, X = undefined> = { items: T[]; total: number; nextOffset: number | null; extra?: X };
export type ListDef<T, X = undefined> = {
  key: string;
  step: number;
  fetch: (offset: number, limit: number) => Promise<Batch<T, X>>;
  mergeExtra?: (a: X | undefined, b: X | undefined) => X | undefined;
};

/** The seed key a list's first batch is kept under (SeedProvider). */
export const pagedSeedKey = (key: string) => `paged:${key}`;

/** A list's first batch (the server's seed). */
export const firstBatch = <T, X>(def: ListDef<T, X>) => def.fetch(0, def.step);

type Box = { left: number; top: number; width: number; height: number };
export type FlowEntry = { flow: Flow; screens: Screen[] };
export type FlowNumbers = { categories: { value: string; count: number }[]; kinds: { value: string; count: number }[] };
export type PatternExtra = { highlights: Record<string, Box[]>; categories: Record<string, string> };
export type SiteExtra = { highlights: Record<string, Box[]>; numbers?: SiteNumbers };

/** Flows (each with its screens); the first batch brings the Category and Flow menus' numbers. */
export function flowsList(o: { platforms: Platform[]; category?: string; kind?: string; colour: string }): ListDef<FlowEntry, FlowNumbers> {
  return {
    key: `flows|${o.category ?? ''}|${o.kind ?? ''}|${o.platforms.join(',')}|${o.colour}`,
    step: LIST_STEP.flows,
    fetch: (offset, limit) =>
      inspirationsApi
        .flowList({ platforms: o.platforms, category: o.category, kind: o.kind, color: o.colour || undefined, numbers: offset === 0, offset, limit })
        .then((page) => ({ items: page.items, total: page.total, nextOffset: page.nextOffset, extra: page.numbers })),
    mergeExtra: (a, b) => a ?? b,
  };
}

/** Pattern screens: of the picked patterns, else the picked categories, else every pattern. */
export function patternsList(o: { platforms: Platform[]; categories: string[]; patterns: string[]; colour: string; text: string }): ListDef<Screen, PatternExtra> {
  return {
    key: `patterns|${o.platforms.join(',')}|${o.categories.join(',')}|${o.patterns.join(',')}|${o.colour}|${o.text}`,
    step: LIST_STEP.screens,
    fetch: (offset, limit) =>
      inspirationsApi
        .listScreens({ ...EMPTY_FILTERS, platforms: o.platforms }, offset, 'curated', {
          limit,
          color: o.colour || undefined,
          pattern: o.patterns.length ? o.patterns : o.categories.length ? undefined : ['any'],
          patternCategory: o.patterns.length ? undefined : o.categories,
          text: o.text || undefined,
        })
        .then((page) => ({ items: page.items, total: page.total, nextOffset: page.nextOffset, extra: { highlights: page.textHighlights ?? {}, categories: page.patternCategories ?? {} } })),
    mergeExtra: (a, b) => ({ highlights: { ...a?.highlights, ...b?.highlights }, categories: { ...a?.categories, ...b?.categories } }),
  };
}

/** Website pages or sections across sites; the first batch brings the menus' numbers. */
export function sitesList(o: { tab: string; types: string[]; industries: string[]; colour: string; query: string; text: string; sort: string }): ListDef<Screen, SiteExtra> {
  return {
    key: `sites|${o.tab}|${o.types.join(',')}|${o.industries.join(',')}|${o.colour}|${o.query}|${o.text}|${o.sort}`,
    step: LIST_STEP.screens,
    fetch: (offset, limit) =>
      inspirationsApi
        .siteList({
          kind: o.tab === 'sections' ? 'section' : 'page',
          color: o.colour || undefined,
          type: o.types,
          industry: o.industries,
          q: o.query || undefined,
          text: o.text || undefined,
          sort: o.sort,
          numbers: offset === 0,
          offset,
          limit,
        })
        .then((page) => ({ items: page.items, total: page.total, nextOffset: page.nextOffset, extra: { highlights: page.textHighlights ?? {}, numbers: page.numbers } })),
    mergeExtra: (a, b) => ({ highlights: { ...a?.highlights, ...b?.highlights }, numbers: a?.numbers ?? b?.numbers }),
  };
}

/** App cards (Apps, New this week, Explore); the first batch brings the Filters' numbers. */
export function appsList(o: {
  platforms: Platform[];
  only: Platform | null;
  week?: boolean;
  industries: string[];
  query?: string;
  sort: string;
  picks: Record<string, readonly string[]>;
  colour: string;
  today: string;
}): ListDef<App, AppListNumbers> {
  return {
    key: `apps|${o.platforms.join(',')}|${o.only ?? ''}|${o.week ? 1 : 0}|${o.industries.join(',')}|${o.query ?? ''}|${o.sort}|${JSON.stringify(o.picks)}|${o.colour}|${o.today}`,
    step: LIST_STEP.cards,
    fetch: (offset, limit) =>
      inspirationsApi
        .appList({
          platforms: o.platforms,
          only: o.only,
          week: o.week,
          industry: o.industries.length ? o.industries : undefined,
          q: o.query?.trim() || undefined,
          sort: o.sort,
          picks: o.picks,
          color: o.colour || undefined,
          today: o.today,
          numbers: offset === 0,
          offset,
          limit,
        })
        .then((page) => ({ items: page.items, total: page.total, nextOffset: page.nextOffset, extra: page.numbers })),
    mergeExtra: (a, b) => a ?? b,
  };
}

/** Apps with App Store screenshots here, newest set first. */
export function shotsList(platforms: Platform[]): ListDef<App> {
  return {
    key: `shots|${platforms.join(',')}`,
    step: LIST_STEP.cards,
    fetch: (offset, limit) =>
      inspirationsApi.appList({ platforms, sort: 'shots', offset, limit }).then((page) => ({ items: page.items, total: page.total, nextOffset: page.nextOffset })),
  };
}

/** A list defined in place (one page's own list: an app's tabs, a picker): the same shape, null while it has no key. */
export function pagedDef<T, X = undefined>(
  key: string | null,
  fetch: ListDef<T, X>['fetch'],
  opts: { step: number; mergeExtra?: ListDef<T, X>['mergeExtra'] },
): ListDef<T, X> | null {
  return key === null ? null : { key, fetch, ...opts };
}

/** The Search page's filters, as /search and /search-list read them. */
export type SearchFilters = Partial<Record<'platform' | 'type' | 'state' | 'industry' | 'style' | 'element' | 'app' | 'literal' | 'color', string>>;

/** The Search page's Apps tab. */
export function searchAppsList(query: string, filters: SearchFilters): ListDef<App> {
  return {
    key: `search-apps|${query}|${JSON.stringify(filters)}`,
    step: LIST_STEP.cards,
    fetch: (offset, limit) => inspirationsApi.searchList('apps', query, filters, { offset, limit }).then((p) => ({ items: p.items, total: p.total, nextOffset: p.nextOffset })),
  };
}

/** The Search page's Flows tab: each flow with its screens. */
export function searchFlowsList(query: string, filters: SearchFilters): ListDef<FlowEntry> {
  return {
    key: `search-flows|${query}|${JSON.stringify(filters)}`,
    step: LIST_STEP.flows,
    fetch: (offset, limit) => inspirationsApi.searchList('flows', query, filters, { offset, limit }).then((p) => ({ items: p.items, total: p.total, nextOffset: p.nextOffset })),
  };
}

export type SearchPatternExtra = { categories: Record<string, string>; numbers?: Counted[] };

/** The Search page's Patterns tab: the screens its patterns were found on (`categories` narrows them). */
export function searchPatternsList(query: string, filters: SearchFilters, categories: string[]): ListDef<Screen, SearchPatternExtra> {
  return {
    key: `search-patterns|${query}|${JSON.stringify(filters)}|${categories.join(',')}`,
    step: LIST_STEP.screens,
    fetch: (offset, limit) =>
      inspirationsApi
        .searchList('patterns', query, filters, { offset, limit, category: categories, numbers: offset === 0 })
        .then((p) => ({ items: p.items, total: p.total, nextOffset: p.nextOffset, extra: { categories: p.patternCategories ?? {}, numbers: p.numbers } })),
    mergeExtra: (a, b) => ({ categories: { ...a?.categories, ...b?.categories }, numbers: a?.numbers ?? b?.numbers }),
  };
}

/** The Search page's App filter: every app in the results (before the app filter), by name; `name` narrows it. */
export function searchResultAppsList(query: string, filters: SearchFilters, name: string): ListDef<App> {
  return {
    key: `search-result-apps|${query}|${JSON.stringify(filters)}|${name}`,
    step: LIST_STEP.showcase,
    fetch: (offset, limit) =>
      inspirationsApi.searchList('result-apps', query, filters, { offset, limit, name: name || undefined }).then((p) => ({ items: p.items, total: p.total, nextOffset: p.nextOffset })),
  };
}
