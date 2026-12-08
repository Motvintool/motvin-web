import { LIST_STEP } from './listing';
import { appCardScreens } from './cover';
import type { ScreenFilters } from './filters';
import type {
  App,
  ElementKind,
  Flow,
  LibraryMeta,
  Pattern,
  Platform,
  Screen,
  UiAnalysis,
} from './types';

/**
 * Client for the Inspirations API in motvin-backend.
 *
 * Everything the UI shows is fetched from there — `data/inspirations` on the
 * server is the single source of truth. When the store is empty the API
 * answers with empty lists and the UI says so; nothing is invented to fill
 * the gap.
 *
 * Mirrors the caching and de-duplication of `lib/api/client.ts` so two
 * components asking for the same URL share one request.
 */

const TTL = {
  meta: 5 * 60 * 1000,
  list: 60 * 1000,
  item: 5 * 60 * 1000,
  search: 60 * 1000,
} as const;

function baseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (configured) return `${configured.replace(/\/+$/, '')}/api/inspirations`;
  if (typeof window !== 'undefined') {
    const { hostname } = window.location;
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return 'http://localhost:3000/api/inspirations';
    }
  }
  return 'https://api.motvin.com/api/inspirations';
}

type CacheEntry = { data: unknown; timestamp: number };

const cache = new Map<string, CacheEntry>();
const pending = new Map<string, Promise<unknown>>();

/**
 * On the server this module lives for the life of the process, so a cached
 * answer would be served to every visitor until its TTL ran out — and a screen
 * published a moment ago would be missing from its app page for five minutes.
 * Server renders therefore only de-duplicate within a couple of seconds and
 * never let the platform's fetch cache hold the response either.
 */
const ON_SERVER = typeof window === 'undefined';
const SERVER_TTL = 2_000;

/**
 * When the library's index was last built, read fresh (never cached) — a page
 * open while the library changes elsewhere (a review applied, a run
 * finishing) compares it to the one it loaded with.
 */
export async function libraryVersion(): Promise<string | null> {
  try {
    const res = await fetch(`${baseUrl()}/meta`, { cache: 'no-store' });
    if (!res.ok) return null;
    const envelope = (await res.json()) as { data?: { generatedAt?: string } };
    return envelope.data?.generatedAt ?? null;
  } catch {
    return null;
  }
}

/** Drops everything cached, so the next read reflects a write that just happened. */
export function invalidateInspirationsCache() {
  cache.clear();
  pending.clear();
}

async function request<T>(path: string, ttl: number, fallback: T): Promise<T> {
  const url = `${baseUrl()}${path}`;

  const cached = cache.get(url);
  if (cached && Date.now() - cached.timestamp < (ON_SERVER ? Math.min(ttl, SERVER_TTL) : ttl)) return cached.data as T;

  const inFlight = pending.get(url);
  if (inFlight) return inFlight as Promise<T>;

  const promise = (async () => {
    try {
      const res = await fetch(url, ON_SERVER ? { cache: 'no-store' } : undefined);
      if (res.status === 404) return fallback;
      if (!res.ok) throw new Error(`Inspirations API error: ${res.status}`);
      const envelope = (await res.json()) as { success: boolean; data: T; error?: string };
      if (!envelope.success) throw new Error(envelope.error || 'Request failed');
      cache.set(url, { data: envelope.data, timestamp: Date.now() });
      return envelope.data;
    } finally {
      pending.delete(url);
    }
  })();

  pending.set(url, promise);
  return promise;
}

function listParam(name: string, values: string[] | undefined, params: URLSearchParams) {
  if (values?.length) params.set(name, values.join(','));
}

export type Page<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  nextOffset: number | null;
};

const EMPTY_PAGE: Page<never> = { items: [], total: 0, limit: 30, offset: 0, nextOffset: null };

export const EMPTY_META: LibraryMeta = {
  counts: { apps: 0, screens: 0, 'ui-elements': 0, flows: 0, patterns: 0 },
  taxonomy: { platforms: [], screenTypes: [], states: [], industries: [], styles: [], elements: [], flowCategories: [] },
  generatedAt: '',
};

export type ScreenSort = 'newest' | 'oldest' | 'app' | 'curated';

export type SearchResults = {
  intent: {
    raw: string;
    terms: string[];
    industries: string[];
    screenTypes: string[];
    platforms: string[];
    styles: string[];
    states?: string[];
    free: string[];
  };
  apps: App[];
  screens: Screen[];
  flows: Flow[];
  patterns: Pattern[];
  total: number;
  screenTotal: number;
  /** Result screens with recorded UI elements, all of them (the UI Elements tab's count). */
  elementScreenTotal?: number;
  /** The result patterns' screens after the filters, all of them (the Patterns tab's count). */
  patternScreenTotal?: number;
  textHighlights?: Record<string, Array<{ left: number; top: number; width: number; height: number }>>;
  /**
   * Screens per filter value among the matches, each dimension counted with every other filter applied — so a
   * pill can list every value the results hold (new ones included) with what picking it would show.
   */
  facets?: Record<'screenTypes' | 'states' | 'industries' | 'styles' | 'elements', Record<string, number>>;
};

const EMPTY_SEARCH: SearchResults = {
  intent: { raw: '', terms: [], industries: [], screenTypes: [], platforms: [], styles: [], free: [] },
  apps: [],
  screens: [],
  flows: [],
  patterns: [],
  total: 0,
  screenTotal: 0,
};

/** A list's batch of screens from the server: every list's own (listing.ts). */
export const PAGE_SIZE = LIST_STEP.screens;

/** How many apps one /app-cards request asks about (the backend's MAX_APP_CARDS). */
const APP_CARDS_PER_REQUEST = 100;

/** What one app holds on the platforms asked about (inspirationsApi.appFacets). */
export type AppFacets = Record<'screens' | 'ui' | 'flows' | 'looks', string[]>;

/** The backend's ceiling for one site-screens request (SITE_SCREENS_MAX there): far above the library's size. */
const ALL_SITE_SCREENS = 50000;

export const inspirationsApi = {
  /**
   * Counts and the taxonomy actually present in the store — for everything,
   * or, given platforms, only what exists on those (so Web is offered Web's
   * own screen types and categories rather than every platform's union).
   */
  getMeta(platforms?: string[]): Promise<LibraryMeta> {
    const params = new URLSearchParams();
    listParam('platform', platforms, params);
    const qs = params.toString();
    return request(qs ? `/meta?${qs}` : '/meta', TTL.meta, EMPTY_META);
  },

  listScreens(
    filters: ScreenFilters,
    offset = 0,
    sort: ScreenSort = 'curated',
    extra: { app?: string; element?: string; limit?: number } = {},
  ): Promise<Page<Screen>> {
    const params = new URLSearchParams();
    listParam('platform', filters.platforms, params);
    listParam('type', filters.screenTypes, params);
    listParam('state', filters.states, params);
    listParam('industry', filters.industries, params);
    listParam('style', filters.styles, params);
    if (filters.query) params.set('q', filters.query);
    if (extra.app) params.set('app', extra.app);
    if (extra.element) params.set('element', extra.element);
    params.set('sort', sort);
    params.set('limit', String(extra.limit ?? PAGE_SIZE));
    params.set('offset', String(offset));
    return request(`/screens?${params}`, TTL.list, EMPTY_PAGE as Page<Screen>);
  },

  /** Every website's pages (or sections) of one type — a website's Z grid. Websites only, never web apps or iOS. */
  /**
   * Every site page (or section) in the library, never a capped share of them. Use this, not a big number
   * passed to listSiteScreens: a fixed "1000" once dropped 218 of 1218 sections from every grid and count.
   */
  listAllSiteScreens(kind: 'page' | 'section'): Promise<Screen[]> {
    return this.listSiteScreens(kind, '', ALL_SITE_SCREENS);
  },

  listSiteScreens(kind: 'page' | 'section', type = '', limit = 80): Promise<Screen[]> {
    const params = new URLSearchParams({ kind, limit: String(limit) });
    if (type) params.set('type', type);
    return request(`/site-screens?${params}`, TTL.list, [] as Screen[]);
  },

  /** Every screen of one type, across all apps, in one go (the compare view groups them by app). */
  async listScreensOfType(type: string): Promise<Screen[]> {
    const params = new URLSearchParams({ type, sort: 'curated', limit: '1000', offset: '0' });
    const page = await request(`/screens?${params}`, TTL.list, EMPTY_PAGE as Page<Screen>);
    return page.items;
  },

  listApps(industry?: string, sort?: 'newest' | 'oldest' | 'az' | 'rating'): Promise<App[]> {
    const params = new URLSearchParams();
    if (industry) params.set('industry', industry);
    if (sort) params.set('sort', sort);
    const qs = params.toString();
    return request(qs ? `/apps?${qs}` : '/apps', TTL.list, []);
  },

  getApp(slug: string): Promise<{ app: App; screens: Screen[]; flows: Flow[]; patterns: Pattern[] } | null> {
    return request(`/app/${encodeURIComponent(slug)}`, TTL.item, null);
  },

  /**
   * The screens each of these apps' grid cards shows (see appCardScreens), on
   * these platforms only, keyed by app id — a few screens per app instead of
   * every app's full list. A backend without the route (404) gets each app's
   * full record instead, picked here the same way.
   */
  /**
   * What each app holds on these platforms, keyed by app id — its screen
   * types (not "other"), UI elements, flow categories and styles — for the
   * apps Filters panel. A backend without the route (404) gets every app's
   * full record instead.
   */
  async appFacets(platforms: readonly string[]): Promise<Map<string, AppFacets>> {
    const params = new URLSearchParams();
    listParam('platform', platforms.slice(), params);
    const facets = await request<Record<string, AppFacets> | null>(`/app-facets?${params}`, TTL.list, null);
    if (facets) return new Map(Object.entries(facets));
    const apps = await inspirationsApi.listApps();
    const details = await Promise.all(apps.map((a) => inspirationsApi.getApp(a.id)));
    const on = (p: string) => !platforms.length || platforms.includes(p);
    return new Map(
      apps.map((a, i) => {
        const screens = (details[i]?.screens ?? []).filter((s) => on(s.platform));
        const flows = (details[i]?.flows ?? []).filter((f) => on(f.platform));
        return [
          a.id,
          {
            screens: [...new Set(screens.map((s) => s.screenType).filter((t) => t !== 'other'))],
            ui: [...new Set(screens.flatMap((s) => s.elements))],
            flows: [...new Set(flows.map((f) => f.category).filter(Boolean))],
            looks: [...new Set(screens.flatMap((s) => s.style))],
          },
        ];
      }),
    );
  },

  async appCards(ids: string[], platforms?: readonly string[]): Promise<Map<string, Screen[]>> {
    // The backend answers for up to 100 apps at a time (MAX_APP_CARDS): a longer list goes in parts.
    if (ids.length > APP_CARDS_PER_REQUEST) {
      const parts = Array.from({ length: Math.ceil(ids.length / APP_CARDS_PER_REQUEST) }, (_, i) =>
        ids.slice(i * APP_CARDS_PER_REQUEST, (i + 1) * APP_CARDS_PER_REQUEST),
      );
      const answers = await Promise.all(parts.map((part) => inspirationsApi.appCards(part, platforms)));
      return new Map(answers.flatMap((m) => [...m]));
    }
    const params = new URLSearchParams({ ids: ids.join(',') });
    listParam('platform', platforms?.slice(), params);
    const cards = await request<Record<string, Screen[]> | null>(`/app-cards?${params}`, TTL.item, null);
    if (cards) return new Map(ids.map((id) => [id, cards[id] ?? []]));
    const details = await Promise.all(ids.map((id) => inspirationsApi.getApp(id)));
    return new Map(
      ids.map((id, i) => {
        const screens = (details[i]?.screens ?? []).filter((s) => !platforms?.length || platforms.includes(s.platform));
        return [id, details[i] ? appCardScreens(details[i].app, screens) : []];
      }),
    );
  },

  getScreen(id: string): Promise<{ screen: Screen; app: App | null; flows: Flow[]; patterns: Pattern[] } | null> {
    return request(`/screen/${encodeURIComponent(id)}`, TTL.item, null);
  },

  /** Metadata neighbours. The response states its basis so the UI can label it. */
  similar(id: string, limit = 12): Promise<{ basis: string; items: Screen[] }> {
    return request(`/screen/${encodeURIComponent(id)}/similar?limit=${limit}`, TTL.item, {
      basis: 'metadata',
      items: [],
    });
  },

  /**
   * Stored analysis for a screen. `analyzed: false` means no analyzer has run
   * on it yet — the panel says that rather than showing guesses.
   */
  async analyze(id: string): Promise<{ analyzed: boolean; analysis: UiAnalysis | null }> {
    const url = `${baseUrl()}/screen/${encodeURIComponent(id)}/analysis`;
    try {
      const res = await fetch(url);
      if (!res.ok) return { analyzed: false, analysis: null };
      const envelope = (await res.json()) as { success: boolean; data: UiAnalysis | null; analyzed: boolean };
      return { analyzed: Boolean(envelope.analyzed), analysis: envelope.data ?? null };
    } catch {
      return { analyzed: false, analysis: null };
    }
  },

  listFlows(category?: string): Promise<Flow[]> {
    return request(category ? `/flows?category=${category}` : '/flows', TTL.list, []);
  },

  getFlow(id: string): Promise<{ flow: Flow; screens: Screen[]; app: App | null } | null> {
    return request(`/flow/${encodeURIComponent(id)}`, TTL.item, null);
  },

  listPatterns(category?: string): Promise<Pattern[]> {
    return request(category ? `/patterns?category=${encodeURIComponent(category)}` : '/patterns', TTL.list, []);
  },

  getPattern(slug: string): Promise<{ pattern: Pattern; screens: Screen[] } | null> {
    return request(`/pattern/${encodeURIComponent(slug)}`, TTL.item, null);
  },

  /** UI element kinds with how many screens carry each — for the given platforms, or the whole library. */
  listElements(platforms?: string[]): Promise<{ kind: ElementKind; count: number }[]> {
    const qs = platforms?.length ? `?platform=${encodeURIComponent(platforms.join(','))}` : '';
    return request(`/elements${qs}`, TTL.list, []);
  },

  /**
   * `page` asks for a later slice of the ranked screens (the server caps `limit` at 200). `filters` narrows the
   * results server-side with the screen-list dimensions (platform, type, state, industry, style, element) and
   * an app set (`app`), each a comma list.
   */
  search(
    query: string,
    mode?: 'text',
    appId?: string,
    page?: { offset?: number; limit?: number },
    filters?: Partial<Record<'platform' | 'type' | 'state' | 'industry' | 'style' | 'element' | 'app' | 'literal', string>>,
  ): Promise<SearchResults> {
    if (!query.trim()) return Promise.resolve(EMPTY_SEARCH);
    const scope = mode === 'text' ? `&mode=text${appId ? `&appId=${encodeURIComponent(appId)}` : ''}` : '';
    const paging = `${page?.offset ? `&offset=${page.offset}` : ''}${page?.limit ? `&limit=${page.limit}` : ''}`;
    const narrowing = Object.entries(filters ?? {})
      .filter(([, value]) => value)
      .map(([key, value]) => `&${key}=${encodeURIComponent(value as string)}`)
      .join('');
    return request(`/search?q=${encodeURIComponent(query)}${scope}${paging}${narrowing}`, TTL.search, EMPTY_SEARCH);
  },

  /** Screens resolved by id, for saved items and collections. */
  async getScreens(ids: string[]): Promise<Screen[]> {
    const found = await Promise.all(ids.map((id) => inspirationsApi.getScreen(id).catch(() => null)));
    return found.filter((r): r is { screen: Screen; app: App | null; flows: Flow[]; patterns: Pattern[] } => Boolean(r)).map((r) => r.screen);
  },

  /** Download URL for a screen. The backend refuses it for view-only material. */
  downloadUrl(screen: Screen): string {
    const base = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, '') ?? '';
    return `${base}${screen.url}${screen.url.includes('?') ? '&' : '?'}download=1`;
  },

  /** Resolves a manifest-relative API path to an absolute URL. */
  mediaUrl(path: string | null): string | null {
    if (!path) return null;
    if (/^https?:\/\//.test(path)) return path;
    const base = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, '');
    if (base) return `${base}${path}`;
    if (typeof window !== 'undefined') {
      const { hostname } = window.location;
      if (hostname === 'localhost' || hostname === '127.0.0.1') return `http://localhost:3000${path}`;
    }
    return `https://api.motvin.com${path}`;
  },
};

export type InspirationsApi = typeof inspirationsApi;
