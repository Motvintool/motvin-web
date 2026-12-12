import { LIST_STEP } from './listing';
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

export const TTL = {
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

export async function request<T>(path: string, ttl: number, fallback: T): Promise<T> {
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

/** A page of screens, with the words found (a text filter) and each screen's pattern category (a pattern filter). */
export type ScreensPage = Page<Screen> & {
  textHighlights?: Record<string, Array<{ left: number; top: number; width: number; height: number }>>;
  patternCategories?: Record<string, string>;
};

/** The Sites lists' menu numbers (each counted with the words and every other choice applied). */
export type SiteNumbers = { types: Counted[]; categories: Counted[]; appIds: string[]; colours?: Record<string, number>; pages: number; sections: number };
/** A batch of site pages or sections, with the words found (sections) and, when asked, the menus' numbers. */
export type SitePage = Page<Screen> & { textHighlights?: Record<string, Array<{ left: number; top: number; width: number; height: number }>>; numbers?: SiteNumbers };

/** A batch of flows, each with its screens, and (when asked) the Category and Flow menus' numbers. */
export type FlowPage = Page<{ flow: Flow; screens: Screen[] }> & { numbers?: { categories: Counted[]; kinds: Counted[] } };

/** The app lists' numbers: each Filters section's options with how many picking it shows (null: not known yet). */
export type AppListNumbers = {
  sections: { key: string; options: { value: string; count: number | null }[]; selected: string[] }[];
  industries: string[];
  appIds: string[];
  /** How many of the apps the filters leave have each logo colour (the colour menu's numbers). */
  colours?: Record<string, number>;
  /** How many of the list are in each category (asked without a category: the logo view's menu). */
  industryCounts?: Counted[];
  storeReady: boolean;
};
export type AppListPage = Page<App> & { numbers?: AppListNumbers };

/** A search tab's batch: apps, flows with their screens, or pattern screens (with each one's pattern category). */
export type SearchListPage<K extends 'apps' | 'flows' | 'patterns' | 'result-apps'> = K extends 'apps' | 'result-apps'
  ? Page<App>
  : K extends 'flows'
    ? Page<{ flow: Flow; screens: Screen[] }>
    : Page<Screen> & { patternCategories?: Record<string, string>; numbers?: Counted[] };

/** A value and how many (a pill option's number). */
export type Counted = { value: string; count: number };

/**
 * An app's page without its screens (motvin-backend appOverview): the platform on show and the others (each with its
 * counts and up to 4 preview pictures), its versions, every tab's number, the pills' numbers, its flows, and a small
 * sample of screens for the palette. The grids ask listScreens / siteList a batch at a time.
 */
export type AppOverview = {
  app: App;
  platform: Platform;
  platforms: { platform: Platform; screens: number; pages: number; sections: number; preview: Screen[] }[];
  version: string;
  counts: { screens: number; elementScreens: number; patternScreens: number; patterns: number; journeys: number; downloadable: number; pages: number; sections: number };
  elements: Counted[];
  patternCategories: Counted[];
  types: Counted[];
  pageTypes: Counted[];
  sectionTypes: Counted[];
  flows: Flow[];
  paletteSample: Screen[];
};

/** The Patterns page's numbers: distinct screens per category and per pattern. */
export type PatternCounts = {
  total: number;
  categories: { category: string; count: number }[];
  patterns: { slug: string; name: string; category: string; count: number }[];
};

const EMPTY_PAGE: Page<never> = { items: [], total: 0, limit: 30, offset: 0, nextOffset: null };

export const EMPTY_META: LibraryMeta = {
  counts: { apps: 0, screens: 0, 'ui-elements': 0, flows: 0, patterns: 0 },
  taxonomy: { platforms: [], screenTypes: [], states: [], industries: [], styles: [], elements: [], flowCategories: [] },
  generatedAt: '',
};

/** `stored`: an app's own capture order (its page). */
export type ScreenSort = 'newest' | 'oldest' | 'app' | 'curated' | 'stored';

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
  /** Every app in the results before the app filter (the App pill's choices). */
  resultAppIds?: string[];
  /** With `brief`: how many apps, flows and patterns the words find (each tab then comes a batch at a time). */
  appTotal?: number;
  flowTotal?: number;
  patternTotal?: number;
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

/** The backend's ceiling for one site-screens request (SITE_SCREENS_MAX there): far above the library's size. */
export const ALL_SITE_SCREENS = 50000;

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
    extra: {
      app?: string;
      element?: string;
      limit?: number;
      /** Words in the screenshot. */
      text?: string;
      /** Pattern slugs (or 'any'), pattern categories, flow ids, one capture of an app. */
      pattern?: readonly string[];
      patternCategory?: readonly string[];
      flow?: readonly string[];
      version?: string;
      /** The colour filter: logo colours (red, blue…), worked out by the server. */
      color?: string;
    } = {},
  ): Promise<ScreensPage> {
    const params = new URLSearchParams();
    listParam('platform', filters.platforms, params);
    listParam('type', filters.screenTypes, params);
    listParam('state', filters.states, params);
    listParam('industry', filters.industries, params);
    listParam('style', filters.styles, params);
    if (filters.query) params.set('q', filters.query);
    if (extra.app) params.set('app', extra.app);
    if (extra.element) params.set('element', extra.element);
    if (extra.text) params.set('text', extra.text);
    if (extra.pattern?.length) params.set('pattern', extra.pattern.join(','));
    if (extra.patternCategory?.length) params.set('patternCategory', extra.patternCategory.join(','));
    if (extra.flow?.length) params.set('flow', extra.flow.join(','));
    if (extra.version) params.set('version', extra.version);
    if (extra.color) params.set('color', extra.color);
    params.set('sort', sort);
    params.set('limit', String(extra.limit ?? PAGE_SIZE));
    params.set('offset', String(offset));
    return request(`/screens?${params}`, TTL.list, EMPTY_PAGE as ScreensPage);
  },

  /**
   * Compare's two small answers (never a whole type at once): which apps have screens of this main type on these
   * platforms, with how many each, most first — and one app's screens of that type.
   */
  /** An app played as a prototype: its newest capture's screens on that platform (one capture, like a flow). */
  appPrototype(slug: string, platform?: string): Promise<{ app: App; screens: Screen[] } | null> {
    return request(`/app-prototype/${encodeURIComponent(slug)}${platform ? `?platform=${encodeURIComponent(platform)}` : ''}`, TTL.list, null);
  },

  /** The screens around one (its app and platform, capture order): a window, or the part asked for (`offset`, `limit`). */
  nearby(id: string, part: { radius?: number; offset?: number; limit?: number } = {}): Promise<{ items: Screen[]; offset: number; total: number; index: number } | null> {
    const params = new URLSearchParams();
    if (part.radius) params.set('radius', String(part.radius));
    if (part.offset !== undefined) params.set('offset', String(part.offset));
    if (part.limit) params.set('limit', String(part.limit));
    const qs = params.toString();
    return request(`/screen/${encodeURIComponent(id)}/nearby${qs ? `?${qs}` : ''}`, TTL.list, null);
  },

  appOverview(slug: string, platform?: string | null, version?: string): Promise<AppOverview | null> {
    const params = new URLSearchParams();
    if (platform) params.set('platform', platform);
    if (version) params.set('version', version);
    const qs = params.toString();
    return request(`/app-overview/${encodeURIComponent(slug)}${qs ? `?${qs}` : ''}`, TTL.list, null);
  },

  /**
   * The app lists a batch at a time (8) with the exact total — every Filters pick (`picks`, keyed by their address
   * names), category, colour (`apps`), sort and the week's picks worked out by the server. `numbers` adds each
   * Filters option's number, the list's categories and the apps the filters leave.
   */
  appList(query: {
    platforms: readonly string[];
    only?: string | null;
    week?: boolean;
    industry?: readonly string[];
    q?: string;
    sort?: string;
    picks?: Record<string, readonly string[]>;
    apps?: string;
    not?: readonly string[];
    color?: string;
    today?: string;
    numbers?: boolean;
    offset?: number;
    limit?: number;
  }): Promise<AppListPage> {
    const params = new URLSearchParams({ platform: query.platforms.join(','), offset: String(query.offset ?? 0), limit: String(query.limit ?? LIST_STEP.cards) });
    if (query.only) params.set('only', query.only);
    if (query.week) params.set('week', '1');
    if (query.industry?.length) params.set('industry', query.industry.join(','));
    if (query.q) params.set('q', query.q);
    if (query.sort) params.set('sort', query.sort);
    if (query.apps) params.set('apps', query.apps);
    if (query.not?.length) params.set('not', query.not.join(','));
    if (query.color) params.set('color', query.color);
    if (query.today) params.set('today', query.today);
    if (query.numbers) params.set('numbers', '1');
    for (const [param, values] of Object.entries(query.picks ?? {})) if (values.length) params.set(param, values.join(','));
    return request(`/app-list?${params}`, TTL.list, EMPTY_PAGE as AppListPage);
  },

  /** Flows a batch at a time (each with its screens) with the exact total; `numbers` adds the menus' numbers. */
  flowList(query: { platforms: readonly string[]; category?: string; kind?: string; apps?: string; color?: string; numbers?: boolean; offset?: number; limit?: number }): Promise<FlowPage> {
    const params = new URLSearchParams({ platform: query.platforms.join(','), offset: String(query.offset ?? 0), limit: String(query.limit ?? LIST_STEP.flows) });
    if (query.category) params.set('category', query.category);
    if (query.kind) params.set('kind', query.kind);
    if (query.apps) params.set('apps', query.apps);
    if (query.color) params.set('color', query.color);
    if (query.numbers) params.set('numbers', '1');
    return request(`/flow-list?${params}`, TTL.list, EMPTY_PAGE as FlowPage);
  },

  /**
   * Websites' pages or sections, a batch at a time with the exact total (a site's own page, the Sites lists): narrowed
   * by type, category, colour (`apps`), the words searched (`q`) and words in the screenshots (`text`). With `numbers`
   * it also brings every menu's numbers.
   */
  siteList(query: {
    kind: 'page' | 'section';
    app?: string;
    apps?: string;
    color?: string;
    version?: string;
    type?: readonly string[];
    industry?: readonly string[];
    q?: string;
    text?: string;
    sort?: string;
    numbers?: boolean;
    offset?: number;
    limit?: number;
  }): Promise<SitePage> {
    const params = new URLSearchParams({ kind: query.kind, offset: String(query.offset ?? 0), limit: String(query.limit ?? PAGE_SIZE) });
    if (query.app) params.set('app', query.app);
    if (query.apps) params.set('apps', query.apps);
    if (query.color) params.set('color', query.color);
    if (query.version) params.set('version', query.version);
    if (query.type?.length) params.set('type', query.type.join(','));
    if (query.industry?.length) params.set('industry', query.industry.join(','));
    if (query.q) params.set('q', query.q);
    if (query.text) params.set('text', query.text);
    if (query.sort) params.set('sort', query.sort);
    if (query.numbers) params.set('numbers', '1');
    return request(`/site-list?${params}`, TTL.list, EMPTY_PAGE as SitePage);
  },

  patternCounts(platforms: readonly string[], apps?: string, categories?: readonly string[], color?: string): Promise<PatternCounts> {
    const params = new URLSearchParams({ platform: platforms.join(',') });
    if (apps) params.set('app', apps);
    if (color) params.set('color', color);
    if (categories?.length) params.set('category', categories.join(','));
    return request(`/pattern-counts?${params}`, TTL.list, { total: 0, categories: [], patterns: [] });
  },

  /** The apps with screens of this type, most first, a batch at a time (`first`: the app asked for leads). */
  typeApps(type: string, platforms: readonly string[], exclude: string | undefined, page: { offset?: number; limit: number; first?: string }): Promise<Page<{ appId: string; count: number }>> {
    const params = new URLSearchParams({ type, platform: platforms.join(','), offset: String(page.offset ?? 0), limit: String(page.limit) });
    if (exclude) params.set('exclude', exclude);
    if (page.first) params.set('first', page.first);
    return request(`/type-apps?${params}`, TTL.list, EMPTY_PAGE as Page<{ appId: string; count: number }>);
  },
  typeScreens(type: string, app: string, platforms: readonly string[], version?: string): Promise<Screen[]> {
    const params = new URLSearchParams({ type, app, platform: platforms.join(','), ...(version ? { version } : {}) });
    return request(`/type-screens?${params}`, TTL.list, []);
  },

  /** Only these apps (ids or slugs) — what a page shows, never the whole list for a few. */
  appsByIds(ids: readonly string[]): Promise<App[]> {
    if (!ids.length) return Promise.resolve([]);
    return request(`/apps?ids=${encodeURIComponent(ids.join(','))}`, TTL.list, []);
  },

  /**
   * The screens each of these apps' grid cards shows (see appCardScreens), on
   * these platforms only, keyed by app id — a few screens per app instead of
   * every app's full list.
   */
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
    return new Map(ids.map((id) => [id, cards?.[id] ?? []]));
  },

  getScreen(id: string): Promise<{ screen: Screen; app: App | null; flows: Flow[]; patterns: Pattern[] } | null> {
    return request(`/screen/${encodeURIComponent(id)}`, TTL.item, null);
  },

  /** The screen view's Zoom out: screens like this one from other apps, ranked by the server. */
  zoomOut(id: string, limit: number, flow?: string): Promise<Screen[]> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (flow) params.set('flow', flow);
    return request(`/screen/${encodeURIComponent(id)}/zoom-out?${params}`, TTL.item, [] as Screen[]);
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

  /** These flows with their screens, in one request per 50 (a collection's saved ones), never one per flow. */
  async flowsByIds(ids: readonly string[]): Promise<{ flow: Flow; screens: Screen[]; app: App | null }[]> {
    const parts = Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => ids.slice(i * 50, (i + 1) * 50));
    const answers = await Promise.all(parts.map((part) => request<{ flow: Flow; screens: Screen[]; app: App | null }[]>(`/flows-by-ids?ids=${encodeURIComponent(part.join(','))}`, TTL.item, [])));
    return answers.flat();
  },

  getFlow(id: string): Promise<{ flow: Flow; screens: Screen[]; app: App | null } | null> {
    return request(`/flow/${encodeURIComponent(id)}`, TTL.item, null);
  },

  /** Only these patterns (a collection's saved ones). */
  patternsByIds(ids: readonly string[]): Promise<Pattern[]> {
    if (!ids.length) return Promise.resolve([]);
    return request(`/patterns?ids=${encodeURIComponent(ids.join(','))}`, TTL.list, []);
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
    filters?: Partial<Record<'platform' | 'type' | 'state' | 'industry' | 'style' | 'element' | 'app' | 'literal' | 'color' | 'text' | 'brief', string>>,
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
    // One request per 100 (the backend's most), never one per screen.
    const parts = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100));
    const answers = await Promise.all(parts.map((part) => request<Screen[]>(`/screens-by-ids?ids=${encodeURIComponent(part.join(','))}`, TTL.item, [])));
    return answers.flat();
  },

  /**
   * One tab of a search a batch at a time, with the exact total: its apps, its flows (each with its screens), or its
   * patterns' screens (`category` narrows them; `numbers` brings the category pill's numbers with the first batch).
   */
  searchList<K extends 'apps' | 'flows' | 'patterns' | 'result-apps'>(
    kind: K,
    query: string,
    filters: Partial<Record<'platform' | 'type' | 'state' | 'industry' | 'style' | 'element' | 'app' | 'literal' | 'color', string>>,
    page: { offset: number; limit: number; category?: readonly string[]; numbers?: boolean; name?: string },
  ): Promise<SearchListPage<K>> {
    const params = new URLSearchParams({ kind, q: query, offset: String(page.offset), limit: String(page.limit) });
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    if (page.category?.length) params.set('category', page.category.join(','));
    if (page.numbers) params.set('numbers', '1');
    if (page.name) params.set('name', page.name);
    return request(`/search-list?${params}`, TTL.search, EMPTY_PAGE as unknown as SearchListPage<K>);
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
