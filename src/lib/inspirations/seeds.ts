import { inspirationsApi } from './api';
import { appFilterPicks } from './appFilterParams';
import { utcDateString } from './dates';
import { browsedPlatforms, parseFilters, withDefaultPlatform } from './filters';
import { APP_CARDS_SEED, FEED_SEED } from './seedKeys';
import { appsList, firstBatch, flowsList, pagedSeedKey, patternsList, shotsList, sitesList, type ListDef } from './lists';
import type { AppListNumbers } from './api';
import type { App, Platform } from './types';

/**
 * The first answers a library page's data hooks need, fetched on the server so the page's HTML holds its content
 * (see SeedProvider): what search engines read, and what a visitor sees before the browser has asked for anything.
 *
 * Only a section's plain address is seeded — `/inspirations/screens`, or with `?platform=web` — the one search
 * engines list (see sectionPath). A filtered or sorted view loads in the browser as before. A list is seeded with
 * its first batch only, from the same definition its page uses (lists.ts), so the key always matches.
 *
 * Answers are kept for a few minutes: the API client's own server cache lasts seconds.
 */

export type SeededSection = 'explore' | 'apps' | 'new' | 'screens' | 'ui-elements' | 'flows' | 'patterns' | 'screenshots' | 'sites';

type SearchParams = Record<string, string | string[] | undefined>;

const KEEP_MS = 5 * 60_000;
/** A load the API hasn't answered by now is given up (and not kept), so the next page view asks afresh. */
const GIVE_UP_MS = 8_000;
/**
 * How long a page waits for its seeds. Past it the page renders without the ones still loading — their hooks load
 * in the browser, as without a seed — so a slow API never holds a page. Those loads carry on for the next view.
 */
const PAGE_WAIT_MS = 2_000;

const kept = new Map<string, { at: number; value: Promise<unknown> }>();

/** Resolves to `value` after `ms`. */
const after = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

/** One answer, shared by every page view for a few minutes; a failure (or no answer in GIVE_UP_MS) isn't kept. */
function remember<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.value as Promise<T>;
  const value = Promise.race([load(), after(GIVE_UP_MS, null).then(() => Promise.reject(new Error('API too slow')))]);
  kept.set(key, { at: Date.now(), value });
  value.catch(() => {
    if (kept.get(key)?.value === value) kept.delete(key);
  });
  return value;
}

/**
 * A plain address's list that comes back empty is not seeded (nor kept): the library is never empty there, so it is
 * an API caught mid-rebuild (Sites, Dec 2026: "No apps match these filters" for 5 minutes after a library change).
 * Left out, the page shows its skeleton and the browser asks for the list itself.
 */
function filled<B extends { total: number }>(batch: B): B {
  if (!batch.total) throw new Error('empty list — not seeded');
  return batch;
}

/** A list's first batch, under the key its page's usePagedList reads (the same definition: lists.ts). */
async function listSeed<T, X>(def: ListDef<T, X>): Promise<Record<string, unknown>> {
  return { [pagedSeedKey(def.key)]: filled(await firstBatch(def)) };
}

/**
 * An app list's page (Apps, New this week, Explore): its first batch of cards, and those cards' screens — AppsGrid
 * holds every card until its screens are in.
 */
async function appListSeeds(def: ListDef<App, AppListNumbers>, platforms: Platform[]): Promise<Record<string, unknown>> {
  const batch = filled(await firstBatch(def));
  const cards = await inspirationsApi.appCards(batch.items.map((app) => app.id), platforms);
  return { [pagedSeedKey(def.key)]: batch, [APP_CARDS_SEED]: { platforms: platforms.join(','), cards: Object.fromEntries(cards) } };
}

/** The seeds for one library page at this address, or none when it's filtered (or the API can't be reached). */
export async function sectionSeeds(section: SeededSection, searchParams: SearchParams): Promise<Record<string, unknown>> {
  // `show` picks Web Apps or Sites on Explore and the app lists (`?show=sites`): the same page, so it's seeded too.
  const showable = section === 'explore' || section === 'apps' || section === 'new';
  if (Object.keys(searchParams).some((name) => name !== 'platform' && !(showable && name === 'show'))) return {};
  const rawShow = searchParams.show;
  const show = (Array.isArray(rawShow) ? rawShow[0] : rawShow) ?? null;
  const raw = searchParams.platform;
  const platform = (Array.isArray(raw) ? raw[0] : raw) ?? null;
  const query = new URLSearchParams(platform ? { platform } : {});
  const platforms = browsedPlatforms(query);
  const sectionKey = platforms.join(',');

  const loads: Record<string, () => Promise<unknown>> = {
    // Counts and the taxonomy every page's toolbar and pills read.
    [`meta:${sectionKey}`]: () => inspirationsApi.getMeta(platforms),
    'meta:settings': () => inspirationsApi.getMeta(),
  };
  const bundles: (() => Promise<Record<string, unknown>>)[] = [];
  // The plain address's lists, as each page defines them with nothing picked (lists.ts) — no colour, no words.
  const picks = appFilterPicks(new URLSearchParams());
  const today = utcDateString();
  const webs = platforms.every((p) => p === 'site' || p === 'webapp');
  switch (section) {
    case 'explore': {
      const only: Platform | null = webs ? (show === 'webapps' ? 'webapp' : 'site') : null;
      const def = appsList({ platforms, only, industries: [], query: '', sort: 'curated', picks, colour: '', today });
      bundles.push(() => remember(`explore:${sectionKey}:${only ?? ''}`, () => appListSeeds(def, only ? [only] : platforms)));
      // Explore's Sites side: its columns' numbers, under ExploreView's own keys.
      if (webs) {
        loads['explore:site-page-numbers:true'] = () => inspirationsApi.siteList({ kind: 'page', numbers: true, limit: 1 }).then((p) => p.numbers ?? null);
        loads['explore:site-section-numbers:true'] = () => inspirationsApi.siteList({ kind: 'section', numbers: true, limit: 1 }).then((p) => p.numbers ?? null);
      }
      break;
    }
    case 'apps':
    case 'new': {
      const only: Platform | null = webs ? (show === 'webapps' ? 'webapp' : show === 'sites' || show === 'webs' ? 'site' : null) : null;
      const def = appsList({ platforms, only, week: section === 'new', industries: [], sort: 'curated', picks, colour: '', today });
      bundles.push(() => remember(`${section}:${sectionKey}:${only ?? ''}`, () => appListSeeds(def, only ? [only] : platforms)));
      break;
    }
    case 'screens':
    case 'ui-elements':
      loads[FEED_SEED] = () => inspirationsApi.listScreens(withDefaultPlatform(parseFilters(query)), 0, 'curated', {});
      break;
    case 'screenshots':
      bundles.push(() => remember(`screenshots:${sectionKey}`, () => listSeed(shotsList(platforms))));
      break;
    case 'sites':
      bundles.push(() => remember('sites', () => listSeed(sitesList({ tab: 'full-page', types: [], industries: [], colour: '', query: '', text: '', sort: 'curated' }))));
      break;
    case 'flows':
      bundles.push(() => remember(`flows:${sectionKey}`, () => listSeed(flowsList({ platforms, colour: '' }))));
      break;
    case 'patterns':
      bundles.push(() => remember(`patterns:${sectionKey}`, () => listSeed(patternsList({ platforms, categories: [], patterns: [], colour: '', text: '' }))));
      break;
  }

  // A key whose answer fails, or isn't in within PAGE_WAIT_MS, is left out: its hook loads in the browser, as
  // without a seed.
  const deadline = after(PAGE_WAIT_MS, {});
  const settled = await Promise.allSettled([
    ...Object.entries(loads).map(([key, load]) =>
      Promise.race([remember(`${sectionKey}|${key}`, load).then((value) => ({ [key]: value })), deadline]),
    ),
    ...bundles.map((bundle) => Promise.race([bundle(), deadline])),
  ]);
  return Object.assign({}, ...settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])));
}
