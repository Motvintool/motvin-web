'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { isJourney } from '@/lib/inspirations/journeys';
import { isOverlayMove } from './useFitResults';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { EMPTY_FILTERS, browsedPlatforms, isWebsPlatforms } from '@/lib/inspirations/filters';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { searchResultsOn, type ResultKind } from '@/lib/inspirations/searchResults';
import { findByName, squash } from '@/lib/inspirations/fuzzy';
import { countOf, formatCount } from '@/lib/inspirations/listing';
import { inspirationsApi, invalidateInspirationsCache, libraryVersion } from '@/lib/inspirations/api';
import { OPEN_SEARCH_EVENT, type SearchSection } from '@/lib/inspirations/openSearch';
import { suggestQueries, type SearchSuggestion } from '@/lib/inspirations/search';
import { FLOW_KIND_GROUPS } from '@/lib/inspirations/flowKinds';
import { elementLabel, INDUSTRY_LABEL, screenTypeLabel } from '@/lib/inspirations/taxonomy';
import type { App, Flow, Industry, Platform, Screen, ScreenType } from '@/lib/inspirations/types';
import { isDesktopPlatform } from '@/lib/inspirations/types';
import { IMAGE_SIZE, optimizedImage } from '@/lib/inspirations/optimizedImage';
import { AppLogo } from './AppLogo';
import { siteTabContent } from './SitePages';
import { searchWords, siteMatches, siteSearchSummary, siteTypeHint } from '@/lib/inspirations/siteMatch';
import { RequestAppModal } from './RequestAppModal';
import { FLOW_PARAM } from './FlowPreview';
import { AppleIcon, ChevronDownIcon, CloseIcon, SearchIcon, WebAppIcon, WebIcon } from './Icons';
import { SHEET_QUERY, useMediaQuery } from './useSheet';

const FIGMA_APP_ART = '/ASSET/search-modal/figma-02.png';
/** Lives under the shared Motvin icon set (`/ASSET/Icons/Motvin/`), not
 * alongside the rest of the search modal's own icons in
 * `/ASSET/search-modal/icons/` — kept at its existing path instead of
 * duplicating it into the modal's own folder. */
const TEXT_IN_SCREENSHOT_ICON = '/ASSET/Icons/Motvin/text-in-screenshot.svg';
const FIGMA_MODAL_ICONS = {
  search: '/ASSET/search-modal/icons/search.svg',
  apps: '/ASSET/search-modal/icons/apps.svg',
  list: '/ASSET/search-modal/icons/list.svg',
  grid: '/ASSET/search-modal/icons/grid.svg',
  flow: '/ASSET/search-modal/icons/flow.svg',
  topRated: '/ASSET/search-modal/icons/top-rated.svg',
  categories: '/ASSET/search-modal/icons/categories.svg',
  sites: '/ASSET/search-modal/icons/web.svg',
} as const;
/** A suggestion without a logo wears its section's icon, as the left menu shows it (Screens, UI Elements, Categories). */
const KIND_ICON = { screens: FIGMA_MODAL_ICONS.grid, elements: FIGMA_MODAL_ICONS.list, categories: FIGMA_MODAL_ICONS.categories } as const;
/** The modal's platform switch — Apple's icon reads as "iOS" here, matching
 * the header's own tabs. Inline icon components rather than the
 * `<img src>` asset files the rest of this modal uses: an externally-loaded
 * SVG image can't be recolored by the surrounding page's CSS (`currentColor`
 * only resolves through CSS inheritance when the SVG is actually in the DOM),
 * so there'd be no way to switch between the active/inactive colors below. */
const MODAL_SCOPES: { value: ModalScope; Icon: typeof AppleIcon; label: string }[] = [
  { value: 'ios', Icon: AppleIcon, label: 'iOS' },
  { value: 'webapp', Icon: WebAppIcon, label: 'Web Apps' },
  { value: 'site', Icon: WebIcon, label: 'Sites' },
];

/** The library's three kinds, never mixed: iOS apps, web apps and websites (Sites) — each searched on its own. */
type ModalScope = 'ios' | 'webapp' | 'site';
function platformsOf(scope: ModalScope | null): Platform[] {
  return scope ? [scope] : [];
}
/** The Top Rated tab's screen-type cards, each showing two real screens of its type from the library: the
 *  first seven of these the picked platform has screens of (the grid is laid out for seven — the first card
 *  spans two columns), so a type the library lacks gives way to the next rather than leaving a hole. */
/** How many page types and section types Top rated shows on Sites. */
const SITE_TOP_ROWS = 8;
const FIGMA_TOP_RATED_CARDS = [
  ['Login', 'login'],
  ['Signup', 'signup'],
  ['Home', 'home'],
  ['Dashboard', 'dashboard'],
  ['Search', 'search'],
  ['Checkout', 'checkout'],
  ['Setting', 'settings'],
  ['Onboarding', 'onboarding'],
  ['Profile', 'profile'],
  ['Feed', 'feed'],
  ['Detail', 'detail'],
  ['Product', 'product'],
  ['Cart', 'cart'],
] as const satisfies readonly (readonly [string, ScreenType])[];
const TYPE_CARDS_SHOWN = 7;
/** How many screens of each type the clearest two are chosen from. */
const TYPE_CANDIDATES = 120;
/** Flow names that mark a screen as clearly of a type — the type tags alone are loose (a carousel or a dialog
 *  can be tagged "signup"), so a screen from a flow named for the type is the better example of it. */
const TYPE_FLOW_WORDS: Partial<Record<ScreenType, string[]>> = {
  login: ['login', 'log-in', 'logging-in', 'sign-in', 'signin'],
  signup: ['sign-up', 'signup', 'register', 'create-account', 'creating-an-account'],
  home: ['home'],
  dashboard: ['dashboard'],
  search: ['search', 'searching'],
  checkout: ['checkout', 'payment', 'paying', 'cart', 'order'],
  settings: ['setting', 'preference', 'account'],
  onboarding: ['onboarding', 'welcome', 'get-started'],
  profile: ['profile'],
  feed: ['feed'],
  detail: ['detail'],
  product: ['product'],
  cart: ['cart', 'bag', 'basket'],
};


/** The two clearest screens of a type among the library's curated ones. The type tags and flow names are both
 *  loose (an event menu filed under "creating an account", a loading skeleton under "home"), so what the
 *  screen is described as holding counts most: a form's fields for a sign-up or login, a tab bar and a full
 *  page for a home, a search bar and results for a search. Plain screens beat dialogs, sheets, toasts, the
 *  keyboard up or a loading state; the two come from different apps. */
function bestOfType(type: ScreenType, items: Screen[]): Screen[] {
  const words = TYPE_FLOW_WORDS[type] ?? [type];
  const count = (about: string, what: string) => {
    const match = about.match(new RegExp(`(\\d+) ${what}`));
    return match ? Number(match[1]) : about.includes(`a ${what}`) || about.includes(`1 ${what}`) ? 1 : 0;
  };
  const score = (screen: Screen) => {
    const flow = screen.file.split('/').slice(-2, -1)[0]?.toLowerCase() ?? '';
    const about = screen.description.toLowerCase();
    const inputs = count(about, 'input field');
    const texts = count(about, 'text element');
    let points = 0;
    if (words.some((word) => flow.includes(word))) points += 2;
    if (screen.fineType === type) points += 1;
    if (screen.states.length === 0) points += 1;
    if (/dialog|toast|over a dimmed|sheet|loading|skeleton/.test(about)) points -= 3;
    // The keyboard up hides most of a screen — except a search, where it's the moment itself.
    if (type !== 'search' && about.includes('keyboard open')) points -= 3;
    // A full, settled page rather than a near-empty one.
    if (texts >= 12) points += 1;
    if (type === 'signup') points += inputs >= 2 ? 3 : 0;
    if (type === 'login') {
      // An app's own way in names it on its main button ("Log in or sign up", "Continue with Phone"); a bare
      // "Sign in" is as often a system password sheet or a partner's page.
      const action = about.match(/primary action labelled “([^”]*)”/)?.[1] ?? '';
      if (/log in or sign up|continue with/.test(action)) points += 5;
      else if (/log in|sign in/.test(action)) points += 2;
      if (inputs >= 1) points += 1;
      if (screen.fineType === 'external_auth') points -= 3;
    }
    if (type === 'home') {
      if (about.includes('tab bar')) points += 2;
      if (texts >= 15) points += 1;
      if (/category chips|search bar/.test(about)) points += 1;
    }
    if (type === 'search') {
      if (about.includes('search bar')) points += 3;
      if (about.includes('results')) points += 1;
      if (texts >= 15) points += 1;
      // Prices make it a menu or a product page that happens to have a search box, not a search; a big call to
      // action, a landing page.
      if (about.includes('prices')) points -= 4;
      if (about.includes('primary action')) points -= 1;
    }
    return points;
  };
  const ranked = items.map((screen, i) => ({ screen, i, points: score(screen) })).sort((a, b) => b.points - a.points || a.i - b.i);
  const first = ranked[0]?.screen;
  if (!first) return [];
  const second = ranked.find(({ screen }) => screen.id !== first.id && screen.appId !== first.appId)?.screen ?? ranked[1]?.screen;
  return second ? [first, second] : [first];
}
/** How many app icons the Top Rated tab's row shows: the latest added apps, one row across the column. */
const TOP_APPS_SHOWN = 7;
const RECENT_SEARCHES_STORAGE_KEY = 'motvin-recent-searches';
const RECENT_SEARCH_ICON_SOURCES = {
  app: FIGMA_APP_ART,
  search: FIGMA_MODAL_ICONS.search,
  list: FIGMA_MODAL_ICONS.list,
  grid: FIGMA_MODAL_ICONS.grid,
  flow: FIGMA_MODAL_ICONS.flow,
} as const;
type RecentSearchIcon = keyof typeof RECENT_SEARCH_ICON_SOURCES;
/** A past search, with the platform it was searched on (iOS, Web Apps or Sites), so it runs there again. */
type RecentSearch = { query: string; icon: RecentSearchIcon; iconSrc?: string; scope?: ModalScope | null; mode?: 'text'; href?: string; kind?: SearchSuggestion['kind'] };

function recentSearchIconFor(query: string, suggestion?: SearchSuggestion): RecentSearchIcon {
  if (suggestion?.hint.startsWith('App')) return 'app';
  if (suggestion?.hint === 'Screen type') return 'grid';
  if (suggestion?.hint.startsWith('Pattern')) return 'flow';
  if (suggestion?.hint === 'Industry') return 'list';

  const normalizedQuery = query.toLowerCase();
  if (normalizedQuery.includes('flow') || normalizedQuery.includes('auth')) return 'flow';
  if (normalizedQuery.includes('list')) return 'list';
  if (normalizedQuery.includes('home') || normalizedQuery.includes('setting') || normalizedQuery.includes('screen')) return 'grid';
  if (normalizedQuery.includes('app')) return 'app';
  return 'search';
}

function loadRecentSearches(): RecentSearch[] {
  if (typeof window === 'undefined') return [];
  try {
    const searches = JSON.parse(window.localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY) ?? '[]');
    return Array.isArray(searches) ? searches.flatMap((search): RecentSearch[] => {
      if (typeof search === 'string') return [{ query: search, icon: recentSearchIconFor(search) }];
      if (typeof search?.query === 'string' && search.icon in RECENT_SEARCH_ICON_SOURCES) return [search as RecentSearch];
      return [];
    }).slice(0, 6) : [];
  } catch {
    return [];
  }
}
/**
 * Global search — the heart of the product. Debounced suggestions, keyboard
 * navigation, ⌘K / Ctrl K to focus from anywhere, Enter to run the query.
 */

/** How many of this platform's suggestion rows show before "Show all N"; and how many are fetched (all). */
const SUGGESTIONS_SHOWN = 7;
const SUGGESTIONS_ALL = 200;
export function GlobalSearch({ autoFocus = false, className = '' }: { autoFocus?: boolean; className?: string }) {
  // A phone's search field is too narrow for the whole line: the short one there.
  const placeholder = useMediaQuery(SHEET_QUERY) ? 'Search apps…' : 'Search apps, sites, flows & screens';
  const router = useRouter();
  // Opening a screen or flow from search lays it over this page: the page behind stays where it was.
  const pushTo = (href: string) => router.push(href, isOverlayMove(href, pathname, params) ? { scroll: false } : undefined);
  const params = useSearchParams();
  const pathname = usePathname();

  /** Same, for a flow (see FLOW_PARAM in FlowPreview.tsx) — flows no longer
   * have a standalone page, only this overlay. */
  const flowPreviewHref = (flow: Pick<Flow, 'id'>) => {
    const sp = new URLSearchParams(params.toString());
    sp.set(FLOW_PARAM, flow.id);
    return `${pathname}?${sp.toString()}`;
  };
  const [value, setValue] = useState(params.get('q') ?? (pathname.startsWith(INSPIRATIONS_ROUTES.sites) ? params.get('text') : null) ?? '');
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  // Every matching row is fetched; the first few show, and "Show all N" opens the rest (reset as the words change).
  const [allRowsShown, setAllRowsShown] = useState(false);
  const [active, setActive] = useState(-1);
  // 'showall': the "Show all N" row, reached by the arrow keys between this platform's rows and the others'.
  const [activeSearchAction, setActiveSearchAction] = useState<'search' | 'screenshot' | 'showall' | null>('search');
  const [section, setSection] = useState<SearchSection>('top');
  // Phones swap the section tab list for a dropdown pill (see .ins-search-nav-dropdown).
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  // Arrow-key position within whichever single-column section (Categories,
  // Screens, UI Elements, Flows) is currently showing — separate from
  // `active`, which is the same idea for the live-typing suggestions list,
  // since the two are never shown at once but shouldn't share position when
  // switching between them. Not wired up for Top Rated: that tab is several
  // visually distinct grids (apps, screens, elements, flows) side by side,
  // not one list, so a single up/down axis doesn't map onto it cleanly —
  // left mouse/Tab-only rather than force a 2D grid nav scheme onto it.
  const [browseActive, setBrowseActive] = useState(-1);
  // A toggle, not a single-select-always-on control: clicking the active
  // platform again clears it back to "all platforms", same as leaving none
  // of the three picked. Only affects the Top Rated preview here — Apps and
  // Flows carry a real platform each; the decorative Screens showcase (fixed
  // stock imagery behind whichever screen a click happens to land on) and
  // the UI Elements counts (aggregated across all platforms already) have no
  // honest per-platform breakdown to filter with the data this modal fetches.
  const [modalScope, setModalScope] = useState<ModalScope | null>('ios');
  const inScope = (platform: Platform) => !modalScope || platformsOf(modalScope).includes(platform);
  const scopeLabel = modalScope === 'site' ? 'site' : modalScope === 'webapp' ? 'web app' : 'iOS';
  // An app on iOS and the web opens on the section being searched: Claude found under Webs opens as a web app.
  const appHrefInScope = (app: App) => INSPIRATIONS_ROUTES.app(app, app.platforms.find(inScope) ?? (modalScope ? platformsOf(modalScope)[0] : undefined));
  const [topApps, setTopApps] = useState<App[]>([]);
  // Unlike `topApps` (the Top Rated preview's own short row — the Apps
  // section lists `allApps` below instead, so capping this one is fine),
  // these back BOTH the Top Rated preview AND their own sidebar section
  // (UI Elements/Flows) — the section needs the real, full list, so nothing
  // here gets truncated at fetch time. The preview-sized slices for the Top
  // Rated tab are derived below instead.
  // The Screens tab: the screen types the picked platform has, each with how many screens it holds (one
  // row a type, as Categories lists categories — not single screens, whose names repeat across apps).
  // `key` says which platform the counts are for, so a pill change shows loading, not the last platform's.
  const [screenTypeCounts, setScreenTypeCounts] = useState<{ key: string; counts: Record<string, number> } | null>(null);
  const [elements, setElements] = useState<{ kind: string; count: number }[]>([]);
  const [flows, setFlows] = useState<Flow[]>([]);
  // Whether iOS and Web Apps have anything for the words typed, asked quietly a moment after typing stops: a row to
  // another platform shows only when it leads somewhere ("Footer on iOS" with nothing there would open an empty page).
  // For the words typed: each other platform's search page (where it lands, how many screens it shows), and how many
  // screens (or site sections) show the words as text — the numbers the rows show, the same the pages then show.
  type Landing = { href: string; screens: number } | null;
  // `here`: where the Search row (Enter) lands on this platform — its opening tab and that tab's number.
  const [otherHas, setOtherHas] = useState<{ q: string; scope: ModalScope; ios: Landing; webapp: Landing; text: number; here: { kind: ResultKind; count: number } | null } | null>(null);
  // Every site page and section, for the Sites tab (asked for once it's opened on Webs).
  const [siteShots, setSiteShots] = useState<{ pages: Screen[]; sections: Screen[] } | null>(null);
  /** Goes up when the library changed since the box last opened (an app, web app or site added): everything reloads. */
  const [libraryStamp, setLibraryStamp] = useState(0);
  const seenLibrary = useRef<string | null>(null);
  // Every category the library has, and every app — the counts shown are worked out
  // per platform below (`categories`), so the platform pills actually change them.
  const [industries, setIndustries] = useState<string[]>([]);
  const [allApps, setAllApps] = useState<App[]>([]);
  // Whether the apps and flows below have arrived, so a list can tell "loading" from "none on this platform".
  const [libraryReady, setLibraryReady] = useState(false);
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>(loadRecentSearches);
  const inputRef = useRef<HTMLInputElement>(null);
  const modalInputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const appsRef = useRef<App[]>([]);
  const listId = useId();
  // `close()` focuses the header input back so keyboard focus lands
  // somewhere sensible instead of dropping onto <body> — but focusing it
  // fires the very `onFocus` below that opens the modal, which would reopen
  // it immediately after closing. This suppresses just that one, synchronous
  // re-open; a real click or Tab into the field still opens it normally.
  const suppressAutoOpenRef = useRef(false);

  const close = () => {
    setOpen(false);
  };

  // The "Request app" popup: opened from the empty-results footer, prefilled with what was searched for.
  const [requesting, setRequesting] = useState<{ name: string; platform: Platform } | null>(null);

  // The modal opens on the platform being browsed (?platform=web …), not always iOS, so what it
  // lists matches the page behind it. Re-synced each time it opens; a change made inside the
  // modal sticks until it is closed.
  const browsedPlatform = browsedPlatforms(params)[0];
  // In Webs, which of its two the page shows: Sites on Explore (its default), a Sites list or a site's page; Web Apps
  // on the rest (Screens, Flows, UI Elements…), a Web Apps list or a web app's page.
  const browsedScope: ModalScope = (() => {
    const asked = params.get('platform');
    if (asked === 'site') return 'site';
    if (asked === 'webapp') return 'webapp';
    if (!isWebsPlatforms(browsedPlatforms(params))) return 'ios';
    const show = params.get('show');
    if (show === 'webapps') return 'webapp';
    if (show === 'sites' || show === 'webs' || pathname.startsWith(INSPIRATIONS_ROUTES.sites)) return 'site';
    return /^\/inspirations\/?$/.test(pathname) ? 'site' : 'webapp';
  })();
  // A Sites search is its words too: the Sites list's own ?q, or its Text in Screenshot (?text) — so the box shows
  // what was searched, as it does after any other search.
  const urlQuery = params.get('q') ?? (pathname.startsWith(INSPIRATIONS_ROUTES.sites) ? params.get('text') : null) ?? '';
  const [seenOpen, setSeenOpen] = useState(open);
  if (open !== seenOpen) {
    setSeenOpen(open);
    if (open) setModalScope(browsedScope);
    // Closed without searching (Esc, a click outside): the header box goes back to what the page searched for,
    // not words that were typed and dropped. A search that was run changes the page's words, and the box follows.
    else setValue(urlQuery);
  }

  // Another part of the page (the Explore columns' titles) asks for the modal on a given
  // section: show that section, clear any query so the section list is what appears, open.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const section = (event as CustomEvent<{ section: SearchSection }>).detail?.section ?? 'top';
      setValue('');
      setSection(section);
      setBrowseActive(-1);
      setOpen(true);
    };
    window.addEventListener(OPEN_SEARCH_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, onOpen);
  }, []);

  // Keep the field in sync when the URL query changes (Back/Forward). Adjusts
  // state during render — React's documented pattern for deriving from props.
  const [seenUrlQuery, setSeenUrlQuery] = useState(urlQuery);
  if (urlQuery !== seenUrlQuery) {
    setSeenUrlQuery(urlQuery);
    setValue(urlQuery);
  }

  // ⌘K / Ctrl K focuses search; "/" too when not typing elsewhere; Escape
  // closes the modal from anywhere inside it, not only while a result item
  // happens to be plain-text focused — the per-input Escape handler this
  // replaced only fired while focus was still sitting in the search field
  // itself, so tabbing into the results list and pressing Escape did nothing.
  // Set when the arrow keys move the highlight, so only then does the list scroll to it.
  const keyMovedRef = useRef(false);
  const handleKeyDownRef = useRef<((e: globalThis.KeyboardEvent | React.KeyboardEvent) => void) | null>(null);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const input = open ? modalInputRef.current : inputRef.current;
        input?.focus();
        input?.select();
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        (open ? modalInputRef.current : inputRef.current)?.focus();
      } else if (e.key === 'Escape' && open) {
        // Routed through `close()` (defined below) rather than duplicated
        // here — a plain `setOpen(false); inputRef.current?.focus()` skips
        // the guard `close` sets around that same refocus, so the refocus's
        // own `onFocus` handler reopens the modal in the same tick, right
        // back to where it started.
        close();
      } else if (e.key === 'Tab' && open) {
        e.preventDefault();
        if (!value.trim()) {
          setSection((prev) => {
            // Sites has no Flows, as the side list has it.
            const keys: SearchSection[] = ['top', 'apps', 'categories', 'screens', 'elements', ...(modalScope === 'site' ? [] : (['flows'] as const))];
            const currentIndex = keys.indexOf(prev);
            const nextIndex = e.shiftKey ? (currentIndex - 1 + keys.length) % keys.length : (currentIndex + 1) % keys.length;
            return keys[nextIndex];
          });
          setBrowseActive(-1);
        }
        modalInputRef.current?.focus();
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && open) {
        const target = e.target as HTMLElement | null;
        if (target !== inputRef.current && target !== modalInputRef.current) {
          e.preventDefault();
          const input = open ? modalInputRef.current : inputRef.current;
          input?.focus();
          handleKeyDownRef.current?.(e);
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, value, modalScope]);

  useEffect(() => {
    if (open) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [open]);

  useEffect(() => {
    if (open) modalInputRef.current?.focus();
  }, [open]);

  // Debounced suggestions.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      suggestQueries(value, SUGGESTIONS_ALL, modalScope ? platformsOf(modalScope) : undefined).then((s: SearchSuggestion[]) => {
        if (!cancelled) {
          setSuggestions(s);
          setAllRowsShown(false);
          setActive(-1);
          setActiveSearchAction('search');
        }
      });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [value, open, modalScope]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.all([
      inspirationsApi.listApps(undefined, 'rating'),
      inspirationsApi.listFlows(),
      inspirationsApi.getMeta(),
      inspirationsApi.listApps(undefined, 'newest'),
    ]).then(([apps, flowsList, meta, newestApps]) => {
      if (cancelled) return;
      appsRef.current = apps;
      // The Top Rated tab's icon row leads with what's new: the latest added apps first (cut to the row's
      // length after the platform filter, below).
      setTopApps(newestApps);
      setRecentSearches((searches) => searches.map((search) => {
        const app = apps.find(({ name }) => name.toLocaleLowerCase() === search.query.toLocaleLowerCase());
        return app && !search.iconSrc ? { ...search, icon: 'app', iconSrc: inspirationsApi.mediaUrl(app.logo) ?? undefined } : search;
      }));
        setFlows(flowsList);
        setIndustries(meta.taxonomy.industries);
        setAllApps(apps);
        setLibraryReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [open, libraryStamp]);

  const screensKey = modalScope ?? 'all';

  // The Top Rated tab's screen-type cards: the two best curated screens of each type, on the picked platform.
  const [typeShots, setTypeShots] = useState<{ key: string; shots: Partial<Record<ScreenType, { screens: Screen[]; total: number }>> } | null>(null);
  // The library as the page loaded it, to compare with on the first open.
  useEffect(() => {
    void libraryVersion().then((version) => {
      if (version && seenLibrary.current === null) seenLibrary.current = version;
    });
  }, []);
  // Each time the box opens, a quick look at whether the library changed since it last did (one small, uncached
  // read). If so, what this page keeps for a while (apps, categories, Sites' pages and sections, the Top rated
  // cards) is dropped and read again, so something added while the page stayed open is in the box straight away.
  useEffect(() => {
    if (!open) return;
    let live = true;
    void libraryVersion().then((version) => {
      if (!live || !version) return;
      const before = seenLibrary.current;
      seenLibrary.current = version;
      if (before === null || before === version) return;
      invalidateInspirationsCache();
      setSiteShots(null);
      setTypeShots(null);
      setScreenTypeCounts(null);
      setLibraryStamp((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [open]);
  useEffect(() => {
    if (!open || typeShots?.key === screensKey) return;
    let cancelled = false;
    Promise.all(
      FIGMA_TOP_RATED_CARDS.map(([, type]) =>
        inspirationsApi
          // A wide pick (not just the first page) to choose the clearest two from.
          .listScreens({ ...EMPTY_FILTERS, screenTypes: [type], platforms: platformsOf(modalScope) }, 0, 'curated', { limit: TYPE_CANDIDATES })
          .then((page) => [type, { screens: bestOfType(type, page.items), total: page.total }] as const)
          .catch(() => [type, { screens: [] as Screen[], total: 0 }] as const),
      ),
    ).then((entries) => {
      if (!cancelled) setTypeShots({ key: screensKey, shots: Object.fromEntries(entries) });
    });
    return () => {
      cancelled = true;
    };
  }, [open, screensKey, typeShots?.key, modalScope]);

  // The Screens tab's types and counts, fetched when the tab is opened or the platform changes.
  useEffect(() => {
    if (!open || section !== 'screens' || screenTypeCounts?.key === screensKey) return;
    let cancelled = false;
    inspirationsApi.getMeta(modalScope ? platformsOf(modalScope) : undefined).then((meta) => {
      if (!cancelled) setScreenTypeCounts({ key: screensKey, counts: meta.usage?.screenTypes ?? {} });
    });
    return () => {
      cancelled = true;
    };
  }, [open, section, screensKey, screenTypeCounts?.key, modalScope]);

  // The Sites tab's lists: only on Webs, once, when the modal opens there.
  useEffect(() => {
    if (!open || !modalScope || siteShots) return;
    let cancelled = false;
    Promise.all([inspirationsApi.listAllSiteScreens('page'), inspirationsApi.listAllSiteScreens('section')]).then(([pages, sections]) => {
      if (!cancelled) setSiteShots({ pages, sections });
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, modalScope, siteShots]);

  useEffect(() => {
    const q = value.trim();
    if (!open || !q || !modalScope) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const landing = (platform: 'ios' | 'webapp'): Promise<Landing> =>
        modalScope === platform ? Promise.resolve(null) : searchResultsOn(q, platform).then((r) => (r.screens ? r : null)).catch(() => null);
      // Text in Screenshot counts what its page shows: this platform's screens, or on Sites its sections.
      const text = inspirationsApi.search(q, 'text', undefined, { limit: 1 }, { platform: modalScope }).then((r) => r.total).catch(() => 0);
      const here = modalScope === 'site' ? Promise.resolve(null) : searchResultsOn(q, modalScope).then((r) => r.opens).catch(() => null);
      Promise.all([landing('ios'), landing('webapp'), text, here]).then(([ios, webapp, textTotal, hereOpens]) => {
        if (!cancelled) setOtherHas({ q, scope: modalScope, ios, webapp, text: textTotal, here: hereOpens });
      });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, value, modalScope]);

  // UI elements are counted for the platform picked in the modal — iOS shows iOS's
  // numbers, not the whole library's — so they refetch when the pill changes.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    inspirationsApi.listElements(modalScope ? platformsOf(modalScope) : undefined).then((list) => {
      if (!cancelled) setElements(list);
    });
    return () => {
      cancelled = true;
    };
  }, [open, modalScope]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !document.querySelector('.ins-search-overlay')?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const addRecentSearch = useCallback((query: string, suggestion?: SearchSuggestion, scope?: ModalScope | null, mode?: 'text') => {
    const trimmedQuery = query.trim();
    if (!trimmedQuery) return;
    const app = appsRef.current.find(({ name }) => name.toLocaleLowerCase() === trimmedQuery.toLocaleLowerCase());
    const search: RecentSearch = {
      query: trimmedQuery,
      icon: app ? 'app' : recentSearchIconFor(trimmedQuery, suggestion),
      iconSrc: suggestion?.iconSrc ?? (app ? inspirationsApi.mediaUrl(app.logo) ?? undefined : undefined),
      scope,
      ...(mode ? { mode } : {}),
      // A picked row keeps what it was (Screens, UI Elements, Categories), for the same icon as its row.
      ...(suggestion?.kind && !suggestion.iconSrc ? { kind: suggestion.kind } : {}),
      // An app picked from the suggestions opens that app again, as the suggestion did, rather than a search.
      ...(suggestion && recentSearchIconFor(trimmedQuery, suggestion) === 'app' ? { href: suggestion.href } : {}),
    };
    // A word searched as text in screenshots and as a plain search are two searches, and so is one word on two
    // platforms ("pricing (Sites)", "pricing (iOS)"): each keeps its own chip.
    setRecentSearches((searches) => [
      search,
      ...searches.filter(({ query: existingQuery, mode: existingMode, scope: existingScope }) => existingQuery.toLocaleLowerCase() !== trimmedQuery.toLocaleLowerCase() || existingMode !== mode || (existingScope ?? null) !== (scope ?? null)),
    ].slice(0, 6));
  }, []);

  const removeRecentSearch = useCallback((query: string, mode?: 'text', scope?: ModalScope | null) => {
    setRecentSearches((searches) => searches.filter((search) => search.query !== query || search.mode !== mode || (search.scope ?? null) !== (scope ?? null)));
  }, []);

  useEffect(() => {
    window.localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(recentSearches));
  }, [recentSearches]);

  // Shared by the form submit and by clicking a recent search — a past
  // search is something you already ran once, so clicking it re-runs it
  // immediately rather than just dropping it back into the field for a
  // second Enter press.
  const runSearch = useCallback(
    (query: string, mode?: 'text', on?: ModalScope | null) => {
      const q = query.trim();
      if (!q) return;
      // The platform it runs on: a recent search's own (where it was searched), else the one picked in the box.
      const scope = on ?? modalScope;
      // An app's exact name, on a platform it is on: that app, as picking its suggestion does — not a results page
      // holding just it. (On a platform it isn't on, the search runs and its results say where the app is.)
      const named = mode !== 'text' ? allApps.find((app) => app.name.toLocaleLowerCase() === q.toLocaleLowerCase()) : undefined;
      const onHere = named && (scope ? (named.platforms.includes(scope) ? scope : undefined) : named.platforms[0]);
      if (named && onHere) {
        const href = INSPIRATIONS_ROUTES.app(named, onHere);
        addRecentSearch(named.name, { label: named.name, hint: 'App', href, iconSrc: inspirationsApi.mediaUrl(named.logo) ?? undefined }, onHere);
        setOpen(false);
        pushTo(href);
        return;
      }
      addRecentSearch(q, undefined, scope, mode);
      setOpen(false);
      // Sites: the Sites list with those words (search finds app screens, never a site's pages) — its sections when
      // only sections match ("footer").
      // Sites' text in a screenshot: the Sites list's sections whose pictures show those words.
      if (scope === 'site' && mode === 'text') {
        pushTo(`${INSPIRATIONS_ROUTES.sites}?platform=web&tab=sections&text=${encodeURIComponent(q)}`);
        return;
      }
      if (scope === 'site') {
        const words = searchWords(q);
        const hits = (list: Screen[]) => list.filter((sc) => siteMatches(sc, words, allApps.find((a) => a.id === sc.appId)?.name)).length;
        const toSections = siteShots ? hits(siteShots.pages) === 0 && hits(siteShots.sections) > 0 : false;
        pushTo(`${INSPIRATIONS_ROUTES.sites}?platform=web${toSections ? '&tab=sections' : ''}&q=${encodeURIComponent(q)}`);
        return;
      }
      // The platform picked in the box, not the page's: Web Apps (and iOS) search their own screens.
      const href = INSPIRATIONS_ROUTES.searchFor(q, mode);
      pushTo(scope && scope !== 'ios' ? `${href}&platform=web` : scope === 'ios' ? `${href}&platform=ios` : href);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pushTo is rebuilt each render; router stands for it
    [addRecentSearch, router, modalScope, siteShots, allApps],
  );

  const submit = useCallback(
    (e?: FormEvent) => {
      e?.preventDefault();
      // Enter (and the form's own submit) fires whichever of the two search
      // actions the pointer last hovered — the same thing clicking it
      // directly would run — rather than always defaulting to a plain
      // search regardless of which one is showing as selected. Without
      // this, hovering "Text in Screenshot" and pressing Enter (the natural
      // thing to do once it looks selected) silently ran a plain search
      // instead, with no highlights and no indication why.
      runSearch(value, activeSearchAction === 'screenshot' ? 'text' : undefined);
    },
    [runSearch, value, activeSearchAction],
  );

  // The same words on the other two platforms, one row each under the suggestions, never mixed into them: on iOS
  // "Pricing on Web Apps" and "Pricing on Sites", on Web Apps "… on iOS" and "… on Sites", on Sites "… on iOS" and
  // "… on Web Apps" — each only when that platform has something for them. Sites says how many pages and sections
  // answer (counted as the Sites list counts them); iOS and Web Apps open their own search results.
  const otherPlatforms: (SearchSuggestion & { platform: ModalScope })[] = (() => {
    const q = value.trim();
    if (!q || !modalScope) return [];
    const named = `${q.charAt(0).toUpperCase()}${q.slice(1)}`;
    const rows: (SearchSuggestion & { platform: ModalScope })[] = [];
    const checked = otherHas?.q === q && otherHas.scope === modalScope ? otherHas : null;
    const lower = q.toLocaleLowerCase();
    // The words name an app ("canva"): only the platforms it is on, each opening it there — never another
    // platform's screens that merely mention the name ("Canva on iOS" when Canva has no iOS app).
    // The app the words name: as written, or the only one they find (half a name, "chat gpt", a small typo).
    const found = findByName(allApps, lower, (app) => app.name);
    const namedApp = allApps.find((app) => squash(app.name) === squash(lower)) ?? (found.length === 1 ? found[0] : undefined);
    // The words name a category ("education"): that category's list on the other platform, as on this one.
    const industry = industries.find((key) => key === lower || (INDUSTRY_LABEL[key as Industry] ?? key).toLocaleLowerCase() === lower);
    // Written as its own name is ("SaaS", "Canva"), not as typed.
    const shown = namedApp?.name ?? (industry ? INDUSTRY_LABEL[industry as Industry] ?? named : named);
    const inCategory = (platform: Platform) => (industry ? allApps.filter((app) => app.industry === industry && app.platforms.includes(platform)).length : 0);
    const categoryRow = (platform: Platform) => {
      const n = inCategory(platform);
      if (!n || !industry) return null;
      const list = `${INSPIRATIONS_ROUTES.apps}?industry=${encodeURIComponent(industry)}${platform === 'webapp' ? '&platform=web&show=webapps' : platform === 'site' ? '&platform=web&show=sites' : ''}`;
      return { hint: `${n} ${platform === 'site' ? (n === 1 ? 'site' : 'sites') : n === 1 ? 'app' : 'apps'}`, href: list };
    };
    const appRow = (platform: 'ios' | 'webapp') => {
      if (!namedApp?.platforms.includes(platform)) return null;
      const count = namedApp.platformCounts?.[platform]?.screens ?? 0;
      return { hint: `${namedApp.name}’s ${platform === 'ios' ? 'iOS app' : 'web app'}${count ? ` · ${countOf(count, 'screen')}` : ''}`, href: INSPIRATIONS_ROUTES.app(namedApp, platform), iconSrc: inspirationsApi.mediaUrl(namedApp.logo) ?? undefined };
    };
    const rowFor = (platform: 'ios' | 'webapp') => {
      if (namedApp) return appRow(platform);
      if (industry) return categoryRow(platform);
      // The page these words land on there, and the number it shows.
      const there = platform === 'ios' ? checked?.ios : checked?.webapp;
      return there ? { hint: countOf(there.screens, `${platform === 'ios' ? 'iOS' : 'Web App'} screen`), href: there.href } : null;
    };
    const iosRow = modalScope !== 'ios' ? rowFor('ios') : null;
    if (iosRow) rows.push({ platform: 'ios', label: `${shown} on iOS`, ...iosRow });
    const webRow = modalScope !== 'webapp' ? rowFor('webapp') : null;
    if (webRow) rows.push({ platform: 'webapp', label: `${shown} on Web Apps`, ...webRow });
    const siteCategory = modalScope !== 'site' && industry && !namedApp ? categoryRow('site') : null;
    if (siteCategory) rows.push({ platform: 'site', label: `${shown} on Sites`, ...siteCategory });
    if (modalScope !== 'site' && siteShots && !siteCategory && !(namedApp && !namedApp.platforms.includes('site'))) {
      const found = siteSearchSummary(q, siteShots.pages, siteShots.sections, allApps);
      const one = found.sites.length === 1 ? found.sites[0] : null;
      // A site named ("apple"): that site itself. Several: the Sites list. Else the pages and sections whose own
      // words have it ("mention it": every one the words are in, not only those of that type).
      const mention = [found.pages && `${countOf(found.pages, 'page', 'pages')}`, found.sections && `${countOf(found.sections, 'section', 'sections')}`].filter(Boolean).join(', ');
      const site = one
        ? { hint: `${one.app.name}’s site · ${countOf(one.pages, 'page', 'pages')}`, href: INSPIRATIONS_ROUTES.app(one.app, 'site'), iconSrc: inspirationsApi.mediaUrl(one.app.logo) ?? undefined }
        : found.sites.length > 1
          ? { hint: `${found.sites.length} sites`, href: `${INSPIRATIONS_ROUTES.sites}?platform=web&q=${encodeURIComponent(q)}` }
          : found.typed
            // The words name a type ("pricing"): that type's own counts and list, as the Sites row of the box says.
            ? siteTypeHint(found.typed, INSPIRATIONS_ROUTES.sites)
          : mention
            ? { hint: `${mention} mention it`, href: `${INSPIRATIONS_ROUTES.sites}?platform=web${found.pages ? '' : '&tab=sections'}&q=${encodeURIComponent(q)}` }
            : null;
      if (site) rows.push({ platform: 'site', label: `${one ? one.app.name : shown} on Sites`, ...site });
    }
    return rows;
  })();
  // Text in Screenshot's count for the words typed, once known (null while it's being counted).
  const textFound = otherHas?.q === value.trim() && otherHas.scope === modalScope ? otherHas.text : null;
  // The Search row's number: what Enter opens (runSearch), counted as that page counts it.
  const searchFound = ((): string | null => {
    const q = value.trim();
    if (!q || !modalScope) return null;
    const plural = countOf;
    // An app's exact name on this platform opens that app: its own screens (a site: its pages).
    const named = allApps.find((app) => app.name.toLocaleLowerCase() === q.toLocaleLowerCase());
    if (named?.platforms.includes(modalScope)) {
      if (modalScope === 'site') return siteShots ? plural(siteShots.pages.filter((sc) => sc.appId === named.id).length, 'page') : null;
      const n = named.platformCounts?.[modalScope]?.screens;
      return n === undefined ? null : plural(n, 'screen');
    }
    // Sites: the Sites list with those words — its pages (and sections), as SitesView matches them.
    if (modalScope === 'site') {
      if (!siteShots) return null;
      const words = searchWords(q);
      const hits = (list: Screen[]) => list.filter((sc) => siteMatches(sc, words, allApps.find((a) => a.id === sc.appId)?.name)).length;
      const pages = hits(siteShots.pages);
      const sections = hits(siteShots.sections);
      return pages ? `${plural(pages, 'page')}${sections ? `, ${plural(sections, 'section')}` : ''}` : plural(sections, 'section');
    }
    const here = otherHas?.q === q && otherHas.scope === modalScope ? otherHas.here : null;
    if (!here) return null;
    const unit = { apps: ['app', 'apps'], screens: ['screen', 'screens'], 'ui-elements': ['UI element', 'UI elements'], patterns: ['pattern screen', 'pattern screens'], flows: ['flow', 'flows'] }[here.kind];
    return plural(here.count, unit[0], unit[1]);
  })();
  // Enter's row is the one that finds something: when Search finds nothing but the words are in the pictures,
  // Text in Screenshot is highlighted instead (once per search; the arrow keys still move freely after).
  const searchNone = searchFound !== null && /^0\s/.test(searchFound);
  const [preferredFor, setPreferredFor] = useState('');
  const preferKey = `${value.trim()}:${modalScope}`;
  if (searchNone && textFound && activeSearchAction === 'search' && active === -1 && preferredFor !== preferKey) {
    setPreferredFor(preferKey);
    setActiveSearchAction('screenshot');
  }
  // This platform's rows: the first SUGGESTIONS_SHOWN, or all of them once "Show all" is picked — never cut silently.
  const rowsShown = allRowsShown ? suggestions.length : Math.min(SUGGESTIONS_SHOWN, 12 - otherPlatforms.length);
  const rowsHidden = Math.max(0, suggestions.length - rowsShown);
  const modalSuggestions: (SearchSuggestion & { platform?: ModalScope })[] = [...suggestions.slice(0, rowsShown), ...otherPlatforms];
  // The panel keeps its height while typing, so the suggestions scroll: the one the arrow keys land on is
  // brought into view (only as far as needed; one already showing, as under the pointer, doesn't move).
  // Only when the arrow keys moved it (keyMovedRef): pointing at a row half under the panel's fade must not scroll
  // anything. And only the list scrolls (revealInList) — scrollIntoView also moved the page behind, so the whole
  // panel jumped up when the bottom chip ("Card") was hovered.
  useEffect(() => {
    if (active < 0 || !keyMovedRef.current) return;
    keyMovedRef.current = false;
    revealInList(document.querySelector<HTMLElement>('.ins-search-modal .ins-search-modal-item.is-active, .ins-search-modal .ins-search-show-all.is-active'));
  }, [active, activeSearchAction]);
  // A new section or query starts at the top, so its top edge starts sharp again.
  useEffect(() => {
    document.querySelector('.ins-search-modal .ins-search-modal-results')?.classList.remove('is-scrolled');
  }, [section, value]);
  // The same while browsing a section (nothing typed): the arrow keys walk the list, and the list follows.
  useEffect(() => {
    if (browseActive < 0 || !keyMovedRef.current) return;
    keyMovedRef.current = false;
    revealInList(document.querySelector<HTMLElement>('.ins-search-modal .ins-search-modal-results .is-active'));
  }, [browseActive, section]);
  // Matched against the full fetched list, not a 7-item preview slice — a
  // kind that exists but didn't happen to make the Top Rated row's cutoff
  // would otherwise never be found here no matter how exactly it's typed.
  const matchingElements = elements.filter(({ kind }) => {
    const q = value.trim().toLocaleLowerCase();
    return kind.toLocaleLowerCase().includes(q) || elementLabel(kind).toLocaleLowerCase().includes(q);
  });
  // Categories on the picked platform only, busiest first; one with no apps there is left out.
  const categories = industries
    .map((industry) => ({
      value: industry,
      label: INDUSTRY_LABEL[industry as Industry] ?? industry,
      count: allApps.filter((app) => app.industry === industry && (!modalScope || app.platforms.some(inScope))).length,
    }))
    .filter((c) => c.count > 0 && c.value !== 'unsorted')
    .sort((a, b) => b.count - a.count);
  const visibleTopApps = (modalScope ? topApps.filter((app) => app.platforms.some(inScope)) : topApps).slice(0, TOP_APPS_SHOWN);
  // The Apps tab: every app on the picked platform, best rated first (the order they're fetched in).
  const visibleApps = modalScope ? allApps.filter((app) => app.platforms.some(inScope)) : allApps;
  const visibleFlows = modalScope ? flows.filter((flow) => inScope(flow.platform)) : flows;
  // Sites: their Pages and Sections tabs list the page types and section types (busiest first, named as Explore's
  // Sites columns name them — "Home", "Pricing", "Menus"), each opening that list of every site's.
  const isSites = modalScope === 'site';
  const sitePageRows = isSites && siteShots
    ? siteTabContent(siteShots.pages, 'full-page').types.filter((t) => t.type !== 'other').sort((a, b) => b.count - a.count).map((t) => ({ key: t.type, label: t.type === 'landing' ? 'Home' : t.label.replace(/ Page$/, ''), count: t.count, href: `${INSPIRATIONS_ROUTES.sites}?platform=web&type=${encodeURIComponent(t.type)}` }))
    : [];
  // Top rated's page cards on Sites, as iOS and Web Apps have their screen cards: the busiest page types, each
  // with two real pages of that type, from two different sites where there are two.
  const sitePageCards = isSites && siteShots
    ? sitePageRows.slice(0, TYPE_CARDS_SHOWN).map((row) => {
        const ofType = siteShots.pages.filter((page) => page.site?.pageType === row.key);
        const first = ofType[0];
        const second = ofType.find((page) => page.appId !== first?.appId) ?? ofType[1];
        return { ...row, shots: [first, second].filter((page): page is Screen => Boolean(page)) };
      }).filter((card) => card.shots.length > 0)
    : [];
  const siteSectionRows = isSites && siteShots
    ? siteTabContent(siteShots.sections, 'sections').types.sort((a, b) => b.count - a.count).map((t) => ({ key: t.type, label: t.type === 'nav-menu' ? 'Menus' : t.label, count: t.count, href: `${INSPIRATIONS_ROUTES.sites}?platform=web&tab=sections&type=${encodeURIComponent(t.type)}` }))
    : [];
  // Unlike the Top Rated tab's decorative Screens showcase (fixed stock
  // imagery, positionally paired with whichever screen happens to fill that
  // slot), the dedicated Screens tab lists real screens with real names —
  // each one does carry a genuine platform, so filtering it is honest too.
  const screensReady = screenTypeCounts !== null && screenTypeCounts.key === screensKey;
  // Busiest first; "other" (not a real type) and types with no screens here are left out.
  const screenTypeRows = screensReady
    ? Object.entries(screenTypeCounts.counts)
        .filter(([type, count]) => type !== 'other' && count > 0)
        .map(([type, count]) => ({ type: type as ScreenType, label: screenTypeLabel(type), count }))
        .sort((a, b) => b.count - a.count)
    : [];
  // Preview-sized slices for the Top Rated tab only — the sidebar's own
  // Screens/UI Elements/Flows sections use the full lists above instead, so
  // browsing there isn't artificially capped to whatever fits in this row.
  // Only types the library has screens of (on this platform), each with its own two.
  const typeCards = typeShots && typeShots.key === screensKey
    ? FIGMA_TOP_RATED_CARDS.map(([label, type]) => ({ label, type, shots: typeShots.shots[type]?.screens ?? [], total: typeShots.shots[type]?.total ?? 0 })).filter((card) => card.shots.length > 0).slice(0, TYPE_CARDS_SHOWN)
    : [];
  const typeHref = (type: ScreenType) =>
    `${INSPIRATIONS_ROUTES.screens}?type=${type}${modalScope ? `&platform=${modalScope === 'ios' ? 'ios' : 'web'}` : ''}`;
  // Every list the modal links to opens in the section being searched (Webs is ?platform=web), as screen types do.
  const inSection = (href: string) => (modalScope && modalScope !== 'ios' ? `${href}${href.includes('?') ? '&' : '?'}platform=web` : href);
  // An app list (by category) on the picked kind: Web Apps' or Sites' own list in Webs.
  const appListHref = (query: string) => `${INSPIRATIONS_ROUTES.apps}?${query}${modalScope === 'webapp' ? '&platform=web&show=webapps' : modalScope === 'site' ? '&platform=web&show=sites' : ''}`;
  const elementHref = (kind: string) => inSection(`${INSPIRATIONS_ROUTES.uiElements}?kind=${encodeURIComponent(kind)}`);
  // The Flows tab, as Mobbin has it: the standard kinds of flow (flowKinds.ts — Logging In, Browsing Home…)
  // under their headings, each with how many flows on this platform are that kind, so "Logging in with email"
  // and "Sign in" count once as Logging In. Only kinds this platform has; headings in the list's own order.
  // Flows only, not section titles (journeys.ts), as the Flows page counts them.
  const flowKindCounts = visibleFlows.reduce<Record<string, number>>((counts, flow) => {
    if (isJourney(flow) && flow.kind) counts[flow.kind] = (counts[flow.kind] ?? 0) + 1;
    return counts;
  }, {});
  const flowGroups = FLOW_KIND_GROUPS.map((group) => ({
    label: group.label,
    kinds: group.kinds.filter((kind) => flowKindCounts[kind]).map((kind) => ({ kind, count: flowKindCounts[kind] })),
  })).filter((group) => group.kinds.length > 0);
  // In keyboard order, each with where it opens: the Flows page showing that kind.
  const flowKindRows = flowGroups.flatMap((group) =>
    group.kinds.map(({ kind, count }) => ({ key: kind, group: group.label, name: kind, count, href: inSection(`${INSPIRATIONS_ROUTES.flows}?kind=${encodeURIComponent(kind)}`) })),
  );
  const previewElements = elements.slice(0, 7);
  const previewFlows = visibleFlows.slice(0, 12);
  // Sites are pages and sections, never screens or flows: on Sites the same places list its sites, their
  // categories, page types and section types.
  const modalSections = isSites
    ? [
        { key: 'top' as const, label: 'Top rated', icon: FIGMA_MODAL_ICONS.topRated },
        { key: 'apps' as const, label: 'Sites', icon: FIGMA_MODAL_ICONS.sites },
        { key: 'categories' as const, label: 'Categories', icon: FIGMA_MODAL_ICONS.categories },
        { key: 'screens' as const, label: 'Pages', icon: FIGMA_MODAL_ICONS.grid },
        { key: 'elements' as const, label: 'Sections', icon: FIGMA_MODAL_ICONS.list },
      ]
    : [
        { key: 'top' as const, label: 'Top rated', icon: FIGMA_MODAL_ICONS.topRated },
        { key: 'apps' as const, label: 'Apps', icon: FIGMA_MODAL_ICONS.apps },
        { key: 'categories' as const, label: 'Categories', icon: FIGMA_MODAL_ICONS.categories },
        { key: 'screens' as const, label: 'Screens', icon: FIGMA_MODAL_ICONS.grid },
        { key: 'elements' as const, label: 'UI Elements', icon: FIGMA_MODAL_ICONS.list },
        { key: 'flows' as const, label: 'Flows', icon: FIGMA_MODAL_ICONS.flow },
      ];
  // What `browseActive` indexes into for the current section — Top Rated
  // isn't included (see the state comment above), so it's just an empty
  // list there and arrow keys quietly do nothing, same as a section with no
  // items in it yet.
  const browseItems: { onActivate: () => void }[] =
    section === 'top' && isSites
      ? [
          ...visibleTopApps.map((app) => ({ onActivate: () => { close(); pushTo(appHrefInScope(app)); } })),
          ...sitePageCards.map((card) => ({ onActivate: () => { close(); pushTo(card.href); } })),
          ...siteSectionRows.slice(0, SITE_TOP_ROWS).map((row) => ({ onActivate: () => { close(); pushTo(row.href); } })),
        ]
      : section === 'top'
      ? [
          ...visibleTopApps.map((app) => ({ onActivate: () => { close(); pushTo(appHrefInScope(app)); } })),
          ...typeCards.map((card) => ({ onActivate: () => { close(); pushTo(typeHref(card.type)); } })),
          ...previewElements.map((el) => ({ onActivate: () => { close(); pushTo(elementHref(el.kind)); } })),
          ...previewFlows.map((flow) => ({ onActivate: () => { close(); pushTo(flowPreviewHref(flow)); } })),
        ]
      : section === 'apps'
      ? visibleApps.map((app) => ({ onActivate: () => { close(); pushTo(appHrefInScope(app)); } }))
      : section === 'categories'
      ? categories.map((c) => ({ onActivate: () => { close(); pushTo(appListHref(`industry=${c.value}`)); } }))
      : section === 'screens'
        ? (isSites ? sitePageRows.map((row) => ({ onActivate: () => { close(); pushTo(row.href); } })) : screenTypeRows.map((row) => ({ onActivate: () => { close(); pushTo(typeHref(row.type)); } })))
        : section === 'elements'
          ? (isSites ? siteSectionRows.map((row) => ({ onActivate: () => { close(); pushTo(row.href); } })) : elements.map((el) => ({ onActivate: () => { close(); pushTo(elementHref(el.kind)); } })))
          : section === 'flows'
            ? flowKindRows.map((row) => ({ onActivate: () => { close(); pushTo(row.href); } }))
            : [];

  const handleKeyDown = (e: globalThis.KeyboardEvent | React.KeyboardEvent) => {
    // The arrow keys move the highlight, and the list follows it (the pointer never scrolls it).
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') keyMovedRef.current = true;
    if (!value.trim()) {
      // Browsing a section (no query typed) — up/down walks whichever
      // single-column list is showing, Enter opens what's highlighted. A
      // separate branch rather than a fallthrough guard: with nothing
      // typed, `suggestions` has nothing meaningful in it either, so an
      // empty `browseItems` (Top Rated, or a section with nothing in it)
      // must not fall through into the suggestions logic below.
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
        setBrowseActive((a) => browseItems.length ? (a >= browseItems.length - 1 ? 0 : a + 1) : -1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setBrowseActive((a) => browseItems.length ? (a <= 0 ? browseItems.length - 1 : a - 1) : -1);
      } else if (e.key === 'Enter' && browseActive >= 0 && browseItems[browseActive]) {
        e.preventDefault();
        browseItems[browseActive].onActivate();
      }
      return;
    }
    // This platform's rows end at hereCount; "Show all N" (when rows are cut) sits right after them.
    const hereCount = Math.min(rowsShown, suggestions.length);
    const toShowAll = () => { setActive(-1); setActiveSearchAction('showall'); };
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      if (activeSearchAction === 'showall') {
        setActiveSearchAction(null);
        if (hereCount < modalSuggestions.length) setActive(hereCount);
        else { setActive(-1); setActiveSearchAction('search'); }
      } else if (rowsHidden > 0 && active === hereCount - 1 && activeSearchAction === null) {
        toShowAll();
      } else if (activeSearchAction === 'search') {
        setActiveSearchAction('screenshot');
      } else if (activeSearchAction === 'screenshot') {
        if (modalSuggestions.length > 0) {
          setActiveSearchAction(null);
          setActive(0);
        } else {
          setActiveSearchAction('search');
        }
      } else if (active >= 0 && active < modalSuggestions.length - 1) {
        setActive(active + 1);
      } else {
        setActive(-1);
        setActiveSearchAction('search');
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (activeSearchAction === 'showall') {
        setActiveSearchAction(null);
        setActive(hereCount - 1);
      } else if (rowsHidden > 0 && activeSearchAction === null && active === hereCount && hereCount > 0) {
        toShowAll();
      } else if ((activeSearchAction === 'search' || (activeSearchAction === null && active === -1)) && rowsHidden > 0 && hereCount === modalSuggestions.length) {
        toShowAll();
      } else if (activeSearchAction === 'search' || (activeSearchAction === null && active === -1)) {
        if (modalSuggestions.length > 0) {
          setActiveSearchAction(null);
          setActive(modalSuggestions.length - 1);
        } else {
          setActiveSearchAction('screenshot');
          setActive(-1);
        }
      } else if (activeSearchAction === 'screenshot') {
        setActiveSearchAction('search');
      } else if (active > 0) {
        setActive(active - 1);
      } else {
        setActive(-1);
        setActiveSearchAction('screenshot');
      }
    } else if (e.key === 'Enter' && activeSearchAction === 'showall') {
      // Opens the rest in place, and moves to the first of them.
      e.preventDefault();
      setAllRowsShown(true);
      setActiveSearchAction(null);
      setActive(hereCount);
    } else if (e.key === 'Enter' && active >= 0 && modalSuggestions[active]) {
      e.preventDefault();
      // A row to another platform is remembered as the words typed ("pricing"), not its label ("Pricing on iOS").
      if (modalSuggestions[active].platform) addRecentSearch(value, undefined, modalSuggestions[active].platform);
      else addRecentSearch(modalSuggestions[active].label, modalSuggestions[active], modalScope);
      setOpen(false);
      pushTo(modalSuggestions[active].href);
    } else if (e.key === 'Enter') {
      // No suggestion highlighted — run the plain query. Handled explicitly
      // rather than left to the browser's implicit submit-on-Enter, which
      // doesn't reliably fire for a `type="search"` input in every
      // environment; every other key here is already explicit, so Enter
      // shouldn't be the one exception.
      e.preventDefault();
      submit();
    }
    // Escape is handled by the document-level listener above, uniformly for
    // the whole modal rather than only while one of these inputs has focus.
  };
  // The document listener above (arrow keys pressed outside the inputs) calls the latest handler.
  useEffect(() => {
    handleKeyDownRef.current = handleKeyDown;
  });
  return (
    <div className={`ins-search ${open ? 'is-open' : ''} ${className}`} ref={rootRef} role="search">
      <form onSubmit={submit} className="ins-search-form">
        <SearchIcon size={16} className="ins-search-icon" />
        <input
          ref={inputRef}
          type="search"
          className="ins-search-input"
          placeholder={placeholder}
          value={value}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          aria-label="Search apps, sites, flows and screens"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={open}
          role="combobox"
          onFocus={() => {
            if (!suppressAutoOpenRef.current) setOpen(true);
          }}
          onChange={(e) => {
            setValue(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
        />
        {value ? (
          <button
            type="button"
            className="ins-search-clear"
            aria-label="Clear search"
            onClick={() => {
              setValue('');
              inputRef.current?.focus();
            }}
          >
            <CloseIcon size={14} />
          </button>
        ) : (
          <span className="ins-kbd-group" aria-hidden>
            <kbd className="ins-kbd">⌘</kbd>
            <kbd className="ins-kbd">K</kbd>
          </span>
        )}
      </form>

      {requesting && (
        <RequestAppModal initialName={requesting.name} initialPlatform={requesting.platform} onClose={() => setRequesting(null)} />
      )}

      {open && typeof document !== 'undefined' && createPortal(
        <div className="ins-search-overlay" onClick={close}>
        <div 
          className={`ins-search-modal ${value.trim() ? 'is-searching' : ''}`} 
          id={listId} 
          role="dialog" 
          aria-label="Search results" 
          aria-modal="true" 
          onClick={(event) => event.stopPropagation()}
        >
          <form className="ins-search-modal-head" onSubmit={submit}>
            <button type="button" className="ins-search-modal-back" aria-label="Close search" onClick={close}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5M11 18l-6-6 6-6" />
              </svg>
            </button>
            <div className="ins-search-modal-field">
              <img src={FIGMA_MODAL_ICONS.search} alt="" width={26} height={26} />
              <input
                ref={modalInputRef}
                type="search"
                value={value}
                placeholder={placeholder}
                autoComplete="off"
                spellCheck={false}
                aria-label="Search apps, sites, flows and screens"
                onChange={(e) => { setValue(e.target.value); setNavMenuOpen(false); }}
                onKeyDown={handleKeyDown}
              />
            </div>
            <div className="ins-search-modal-platforms" role="group" aria-label="Filter by platform">
              {MODAL_SCOPES.map(({ value, Icon, label }) => (
                <button
                  key={value}
                  type="button"
                  className={modalScope === value ? 'is-active' : ''}
                  aria-pressed={modalScope === value}
                  aria-label={label}
                  onClick={() => {
                    // Sites has no Flows tab: switching to it from there goes back to Top rated.
                    if (value === 'site' && section === 'flows') setSection('top');
                    // Always one platform: they are never searched mixed, so the picked one can't be switched off.
                    setModalScope(value);
                  }}
                >
                  {/* The apple is narrower than the round globe, so it's drawn a little larger here to look the
                      same size. Its body (not the leaf) is centred in the 20px box, like the globe; the leaf
                      sits above and may poke just past the box's top. */}
                  <Icon
                    size={20}
                    {...(value === 'ios' && { viewBox: '1.5 3.92 21 21', style: { overflow: 'visible' } })}
                  />
                </button>
              ))}
            </div>
          </form>
          {!value.trim() && (
            <div className="ins-search-subbar">
              {recentSearches.length > 0 && (
              <div className="ins-search-chips" aria-label="Recent searches">
                {recentSearches.map(({ query, icon, iconSrc, scope: searchedOn, mode: searchedAs, href: opens, kind }) => (
                  <div key={`${query}-${searchedAs ?? ''}-${searchedOn ?? ''}`} className="ins-search-chip">
                    <button
                      type="button"
                      className="ins-search-chip-query"
                      onClick={() => {
                        // An app's chip opens the app, however it was saved (picked, or typed and searched): on the
                        // platform it was searched on when the app is there, else the one picked in the box.
                        const app = icon === 'app' && !searchedAs ? allApps.find((a) => a.name.toLocaleLowerCase() === query.toLocaleLowerCase()) : undefined;
                        const where = app ? ([searchedOn, modalScope].find((p) => p && app.platforms.includes(p)) ?? app.platforms[0]) : undefined;
                        const target = opens ?? (app ? INSPIRATIONS_ROUTES.app(app, where ?? undefined) : null);
                        if (target) {
                          addRecentSearch(query, { label: query, hint: 'App', href: target, iconSrc }, searchedOn);
                          close();
                          pushTo(target);
                        } else runSearch(query, searchedAs, searchedOn);
                      }}
                      title={opens || (icon === 'app' && !searchedAs) ? `Open ${query}` : `${searchedAs === 'text' ? 'Text in Screenshot' : 'Search'}${searchedOn ? ` on ${MODAL_SCOPES.find((x) => x.value === searchedOn)?.label}` : ''} again`}
                    >
                      {/* What it was: Text in Screenshot shows that icon; a picked row its row's icon (Screens, UI Elements,
                          Categories); else where it searches, its platform's icon (as
                          the switch above shows it); an app keeps its logo. */}
                      {searchedAs === 'text'
                        ? <img className="ins-search-chip-icon" src={TEXT_IN_SCREENSHOT_ICON} alt="Text in Screenshot" width={20} height={20} />
                        : kind && KIND_ICON[kind] && !iconSrc
                        ? <img className={`ins-search-chip-icon is-kind is-${kind}`} src={KIND_ICON[kind]} alt="" width={20} height={20} />
                        : !iconSrc && icon !== 'app' && searchedOn
                        ? (() => {
                            const { Icon, label } = MODAL_SCOPES.find((x) => x.value === searchedOn)!;
                            return (
                              <span className="ins-search-chip-icon ins-search-chip-platform" role="img" aria-label={label}>
                                <Icon size={18} {...(searchedOn === 'ios' && { viewBox: '1.5 3.92 21 21', style: { overflow: 'visible' } })} />
                              </span>
                            );
                          })()
                        : <img className={`ins-search-chip-icon ${iconSrc ? 'is-app-logo' : ''}`} src={iconSrc ?? RECENT_SEARCH_ICON_SOURCES[icon]} alt="" width={icon === 'app' || iconSrc ? 28 : 20} height={icon === 'app' || iconSrc ? 28 : 20} />}
                      {query}
                      {/* An app on several platforms says which one the chip opens: "Duolingo (iOS)". */}
                      {(() => {
                        // Any other search says where it was made: "pricing (Sites)".
                        if (icon !== 'app' || searchedAs) {
                          const where = searchedOn ? MODAL_SCOPES.find((x) => x.value === searchedOn)?.label : null;
                          return where ? <span className="ins-search-chip-where">· {where}</span> : null;
                        }
                        const app = allApps.find((a) => a.name.toLocaleLowerCase() === query.toLocaleLowerCase());
                        if (!app || app.platforms.length < 2) return null;
                        const fromLink = opens ? new URLSearchParams(opens.split('?')[1] ?? '').get('platform') : null;
                        const on = (fromLink && app.platforms.includes(fromLink as Platform) ? fromLink : null) ?? ([searchedOn, modalScope].find((p) => p && app.platforms.includes(p)) ?? app.platforms[0]);
                        const label = MODAL_SCOPES.find((x) => x.value === on)?.label;
                        return label ? <span className="ins-search-chip-where">· {label}</span> : null;
                      })()}
                    </button>
                    <button type="button" className="ins-search-chip-remove" aria-label={`Remove ${query} from recent searches`} onClick={() => removeRecentSearch(query, searchedAs, searchedOn)}><CloseIcon size={14} /></button>
                  </div>
                ))}
              </div>
              )}
              <div className="ins-popwrap ins-search-nav-dropdown">
                <button
                  type="button"
                  className="ins-fpill"
                  aria-haspopup="listbox"
                  aria-expanded={navMenuOpen}
                  aria-label="Search section"
                  onClick={() => setNavMenuOpen((o) => !o)}
                >
                  {modalSections.find((item) => item.key === section)?.label}
                  <ChevronDownIcon size={14} />
                </button>
                {navMenuOpen && (
                  <>
                    <div className="ins-search-nav-scrim" onClick={() => setNavMenuOpen(false)} />
                    <div className="ins-popover ins-fmenu" role="listbox" aria-label="Search section">
                      {modalSections.map(({ key, label, icon }) => (
                        <button
                          key={key}
                          type="button"
                          role="option"
                          aria-selected={section === key}
                          className={`ins-fmenu-item ${section === key ? 'is-selected' : ''}`}
                          onClick={() => { setSection(key); setBrowseActive(-1); setNavMenuOpen(false); }}
                        >
                          <img src={icon} alt="" width={20} height={20} />
                          {label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
          <div className={`ins-search-modal-body ${!value.trim() ? 'has-nav' : ''}`}>
            {!value.trim() && (
              <nav className="ins-search-modal-nav" aria-label="Search sections">
                {modalSections.map(({ key, label, icon }) => (
                  <button key={key} type="button" tabIndex={-1} className={section === key ? 'is-active' : ''} onClick={() => { setSection(key); setBrowseActive(-1); }}><img src={icon} alt="" width={20} height={20} />{label}</button>
                ))}
              </nav>
            )}
            <div
              className="ins-search-modal-results"
              role="listbox"
              // Scrolled down, the top edge fades as the bottom does (see .is-scrolled); at the top it stays sharp.
              onScroll={(e) => e.currentTarget.classList.toggle('is-scrolled', e.currentTarget.scrollTop > 4)}
            >
              {(!value.trim() && section !== 'top' && section !== 'flows') && <div className="ins-search-modal-title">{modalSections.find((item) => item.key === section)?.label}</div>}
              {(() => {
                let currentTopIndex = 0;
                return !value.trim() && section === 'top' && isSites ? (
                <div className="ins-search-top-rated">
                  {/* Sites: the latest sites, then their page types and section types — Top rated's Screens and UI
                      Elements, as a site has them. */}
                  <div className="ins-search-top-apps" aria-label="Recently added sites">
                    {visibleTopApps.map((app, itemIndex) => (
                      <button
                        key={app.id}
                        type="button"
                        className={itemIndex === browseActive ? 'is-active' : ''}
                        onMouseEnter={() => setBrowseActive(itemIndex)}
                        onMouseLeave={() => setBrowseActive((current) => (current === itemIndex ? -1 : current))}
                        onFocus={() => setBrowseActive(itemIndex)}
                        onClick={() => { close(); pushTo(appHrefInScope(app)); }}
                      >
                        <AppLogo app={app} size={76} />
                        <strong>{app.name}</strong>
                      </button>
                    ))}
                    {libraryReady && visibleTopApps.length === 0 && <p className="ins-muted">No sites yet.</p>}
                  </div>
                  <section className="ins-search-top-section">
                    <div className="ins-search-top-heading">Pages</div>
                    <div className="ins-search-top-screens">
                      {sitePageCards.map(({ key, label, href, shots }, index) => {
                        const itemIndex = visibleTopApps.length + index;
                        const [front, back] = shots.map((shot) => optimizedImage(inspirationsApi.mediaUrl(shot.url) ?? '', IMAGE_SIZE.small));
                        return (
                          <button
                            key={key}
                            type="button"
                            className={`is-web ${index === 0 ? 'is-featured' : ''} ${itemIndex === browseActive ? 'is-active' : ''}`}
                            onMouseEnter={() => setBrowseActive(itemIndex)}
                            onMouseLeave={() => setBrowseActive((current) => (current === itemIndex ? -1 : current))}
                            onFocus={() => setBrowseActive(itemIndex)}
                            onClick={() => { close(); pushTo(href); }}
                          >
                            <strong>{label}</strong>
                            <span className="ins-search-top-screen-go" aria-hidden="true">
                              <img src="/ASSET/Icons/Motvin/view-apps.svg" alt="" width={16} height={16} />
                            </span>
                            <span className="ins-search-top-screen-preview" aria-hidden="true">
                              {back && <img className="is-back" src={back.src} srcSet={back.srcSet} alt="" loading="lazy" />}
                              {front && <img className="is-front" src={front.src} srcSet={front.srcSet} alt="" loading="lazy" />}
                            </span>
                            <span className="ins-search-top-screen-fade" aria-hidden="true" />
                          </button>
                        );
                      })}
                    </div>
                  </section>
                  <section className="ins-search-top-section">
                    <div className="ins-search-top-heading">Sections</div>
                    <div className="ins-search-top-elements">
                      {siteSectionRows.slice(0, SITE_TOP_ROWS).map((row, i) => {
                        const itemIndex = visibleTopApps.length + sitePageCards.length + i;
                        return (
                          <button
                            key={row.key}
                            type="button"
                            className={itemIndex === browseActive ? 'is-active' : ''}
                            onMouseEnter={() => setBrowseActive(itemIndex)}
                            onMouseLeave={() => setBrowseActive((current) => (current === itemIndex ? -1 : current))}
                            onFocus={() => setBrowseActive(itemIndex)}
                            onClick={() => { close(); pushTo(row.href); }}
                          >
                            <span><img src="/ASSET/search-modal/top-rated/element.svg" alt="" width={20} height={20} /></span>{row.label}
                            <em className="ins-search-top-count">{formatCount(row.count)}</em>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </div>
              ) : !value.trim() && section === 'top' ? (
                  <div className="ins-search-top-rated">
                    <div className="ins-search-top-apps" aria-label="Recently added apps">
                      {visibleTopApps.map((app) => {
                        const active = currentTopIndex === browseActive;
                        const itemIndex = currentTopIndex++;
                        return (
                          <button 
                            key={app.id} 
                            type="button" 
                            className={active ? 'is-active' : ''}
                            onMouseEnter={() => setBrowseActive(itemIndex)}
                            onMouseLeave={() => setBrowseActive((current) => (current === itemIndex ? -1 : current))}
                            onFocus={() => setBrowseActive(itemIndex)}
                            onClick={() => { close(); pushTo(appHrefInScope(app)); }}
                          >
                            <AppLogo app={app} size={76} />
                            <strong>{app.name}</strong>
                          </button>
                        );
                      })}
                    {libraryReady && modalScope && visibleTopApps.length === 0 && (
                      <p className="ins-muted">No {scopeLabel} apps yet.</p>
                    )}
                  </div>
                  <section className="ins-search-top-section">
                    <div className="ins-search-top-heading">Screens</div>
                    <div className="ins-search-top-screens">
                      {typeCards.map(({ label, type, shots }, index) => {
                        const active = currentTopIndex === browseActive;
                        const itemIndex = currentTopIndex++;
                        const [front, back] = shots.map((shot) => optimizedImage(inspirationsApi.mediaUrl(shot.url) ?? '', IMAGE_SIZE.small));
                        return (
                          <button
                            key={type}
                            type="button"
                            className={`${index === 0 ? 'is-featured' : ''} ${active ? 'is-active' : ''} ${isDesktopPlatform(shots[0]?.platform) ? 'is-web' : ''}`}
                            onMouseEnter={() => setBrowseActive(itemIndex)}
                            onMouseLeave={() => setBrowseActive((current) => (current === itemIndex ? -1 : current))}
                            onFocus={() => setBrowseActive(itemIndex)}
                            onClick={() => { close(); pushTo(typeHref(type)); }}
                          >
                            <strong>{label}</strong>
                            <span className="ins-search-top-screen-go" aria-hidden="true">
                              <img src="/ASSET/Icons/Motvin/view-apps.svg" alt="" width={16} height={16} />
                            </span>
                            <span className="ins-search-top-screen-preview" aria-hidden="true">
                              {back && <img className="is-back" src={back.src} srcSet={back.srcSet} alt="" loading="lazy" />}
                              {front && <img className="is-front" src={front.src} srcSet={front.srcSet} alt="" loading="lazy" />}
                            </span>
                            <span className="ins-search-top-screen-fade" aria-hidden="true" />
                          </button>
                        );
                      })}
                    </div>
                  </section>
                  <section className="ins-search-top-section">
                    <div className="ins-search-top-heading">UI Elements</div>
                    <div className="ins-search-top-elements">
                      {previewElements.map((element) => {
                        const active = currentTopIndex === browseActive;
                        const itemIndex = currentTopIndex++;
                        return (
                          <button 
                            key={element.kind} 
                            type="button" 
                            className={active ? 'is-active' : ''}
                            onMouseEnter={() => setBrowseActive(itemIndex)}
                            onMouseLeave={() => setBrowseActive((current) => (current === itemIndex ? -1 : current))}
                            onFocus={() => setBrowseActive(itemIndex)}
                            onClick={() => { close(); pushTo(elementHref(element.kind)); }}
                          >
                            <span><img src="/ASSET/search-modal/top-rated/element.svg" alt="" width={20} height={20} /></span>{elementLabel(element.kind)}
                            {element.count > 0 && <em className="ins-search-top-count">{formatCount(element.count)}</em>}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                  <section className="ins-search-top-section">
                    <div className="ins-search-top-heading">Flows</div>
                    <div className="ins-search-top-elements ins-search-top-flows">
                      {previewFlows.map((flow) => {
                        const active = currentTopIndex === browseActive;
                        const itemIndex = currentTopIndex++;
                        return (
                          <button 
                            key={flow.id} 
                            type="button" 
                            className={active ? 'is-active' : ''}
                            onMouseEnter={() => setBrowseActive(itemIndex)}
                            onMouseLeave={() => setBrowseActive((current) => (current === itemIndex ? -1 : current))}
                            onFocus={() => setBrowseActive(itemIndex)}
                            onClick={() => { close(); pushTo(flowPreviewHref(flow)); }}
                          >
                            <span><img src="/ASSET/search-modal/top-rated/flow.svg" alt="" width={20} height={20} /></span>{flow.name}
                          </button>
                        );
                      })}
                      {libraryReady && modalScope && previewFlows.length === 0 && (
                        <p className="ins-muted">No {scopeLabel} flows yet.</p>
                      )}
                    </div>
                  </section>
                </div>
              ) : !value.trim() && section === 'apps' ? (
                // Every app as its home-screen icon, best rated first.
                <ul className="ins-search-app-icons" aria-label="Apps" aria-busy={!libraryReady}>
                  {libraryReady
                    ? visibleApps.map((app, index) => (
                        <li key={app.id}>
                          <button
                            type="button"
                            className={`ins-app-peek ${index === browseActive ? 'is-active' : ''}`}
                            onMouseEnter={() => setBrowseActive(index)}
                            onMouseLeave={() => setBrowseActive((current) => (current === index ? -1 : current))}
                            onFocus={() => setBrowseActive(index)}
                            onClick={() => { close(); pushTo(appHrefInScope(app)); }}
                          >
                            <AppLogo app={app} size={76} />
                            <strong>{app.name}</strong>
                          </button>
                        </li>
                      ))
                    : Array.from({ length: 10 }, (_, i) => (
                        <li key={i} className="ins-app-icon ins-app-icon--skeleton" aria-hidden>
                          <span className="ins-app-icon-art">
                            <span className="ins-skel ins-app-icon-skel-logo" />
                          </span>
                          <span className="ins-skel ins-skel--line ins-app-icon-skel-name" />
                        </li>
                      ))}
                  {libraryReady && modalScope && visibleApps.length === 0 && (
                    <li className="ins-muted">No {scopeLabel} apps yet.</li>
                  )}
                </ul>
              ) : !value.trim() && section === 'categories' ? (
                <div className="ins-search-categories" aria-label="Categories">
                  {categories.map(({ value, label, count }, index) => (
                    <button
                      key={value}
                      type="button"
                      role="option"
                      aria-selected={index === browseActive}
                      className={index === browseActive ? 'is-active' : ''}
                      onMouseEnter={() => setBrowseActive(index)}
                      onMouseLeave={() => setBrowseActive((current) => (current === index ? -1 : current))}
                      onFocus={() => setBrowseActive(index)}
                      onClick={() => { close(); pushTo(appListHref(`industry=${value}`)); }}
                    >
                      <strong>{label}</strong>
                      <span>{count}</span>
                    </button>
                  ))}
                  {modalScope && categories.length === 0 && <p className="ins-muted">No {scopeLabel} categories yet.</p>}
                </div>
              ) : !value.trim() && section === 'screens' && isSites ? (
                <div className="ins-search-categories" aria-label="Pages">
                  {sitePageRows.map(({ key, label, count, href }, index) => (
                    <button
                      key={key}
                      type="button"
                      role="option"
                      aria-selected={index === browseActive}
                      className={index === browseActive ? 'is-active' : ''}
                      onMouseEnter={() => setBrowseActive(index)}
                      onMouseLeave={() => setBrowseActive((current) => (current === index ? -1 : current))}
                      onFocus={() => setBrowseActive(index)}
                      onClick={() => { close(); pushTo(href); }}
                    >
                      <strong>{label}</strong>
                      <span>{count}</span>
                    </button>
                  ))}
                  {!siteShots && <p className="ins-muted">Loading sites…</p>}
                  {siteShots && sitePageRows.length === 0 && <p className="ins-muted">No site pages yet.</p>}
                </div>
              ) : !value.trim() && section === 'screens' ? (
                <div className="ins-search-categories" aria-label="Screens">
                  {screenTypeRows.map(({ type, label, count }, index) => (
                    <button
                      key={type}
                      type="button"
                      role="option"
                      aria-selected={index === browseActive}
                      className={index === browseActive ? 'is-active' : ''}
                      onMouseEnter={() => setBrowseActive(index)}
                      onMouseLeave={() => setBrowseActive((current) => (current === index ? -1 : current))}
                      onFocus={() => setBrowseActive(index)}
                      onClick={() => { close(); pushTo(typeHref(type)); }}
                    >
                      <strong>{label}</strong>
                      <span>{count}</span>
                    </button>
                  ))}
                  {!screensReady && <p className="ins-muted">Loading screens…</p>}
                  {screensReady && screenTypeRows.length === 0 && <p className="ins-muted">No {scopeLabel} screens yet.</p>}
                </div>
              ) : !value.trim() && section === 'elements' && isSites ? (
                <div className="ins-search-categories" aria-label="Sections">
                  {siteSectionRows.map(({ key, label, count, href }, index) => (
                    <button
                      key={key}
                      type="button"
                      role="option"
                      aria-selected={index === browseActive}
                      className={index === browseActive ? 'is-active' : ''}
                      onMouseEnter={() => setBrowseActive(index)}
                      onMouseLeave={() => setBrowseActive((current) => (current === index ? -1 : current))}
                      onFocus={() => setBrowseActive(index)}
                      onClick={() => { close(); pushTo(href); }}
                    >
                      <strong>{label}</strong>
                      <span>{count}</span>
                    </button>
                  ))}
                  {!siteShots && <p className="ins-muted">Loading sites…</p>}
                  {siteShots && siteSectionRows.length === 0 && <p className="ins-muted">No site sections yet.</p>}
                </div>
              ) : !value.trim() && section === 'elements' ? (
                <div className="ins-search-resource-list" aria-label="UI Elements">
                  {elements.map((element, index) => (
                    <button
                      key={element.kind}
                      type="button"
                      role="option"
                      aria-selected={index === browseActive}
                      className={index === browseActive ? 'is-active' : ''}
                      onMouseEnter={() => setBrowseActive(index)}
                      onMouseLeave={() => setBrowseActive((current) => (current === index ? -1 : current))}
                      onFocus={() => setBrowseActive(index)}
                      onClick={() => { close(); pushTo(elementHref(element.kind)); }}
                    >
                      <strong>{elementLabel(element.kind)}</strong>
                      <span>{element.count}</span>
                    </button>
                  ))}
                  {modalScope && elements.length === 0 && <p className="ins-muted">No {scopeLabel} UI elements yet.</p>}
                </div>
              ) : !value.trim() && section === 'flows' ? (
                <div className="ins-search-categories" aria-label="Flows">
                  {flowGroups.map((group) => (
                    <div key={group.label} className="ins-search-flow-group" role="group" aria-label={group.label}>
                      <div className="ins-search-flow-group-title">{group.label}</div>
                      {flowKindRows.map((row, index) => row.group !== group.label ? null : (
                          <button
                            key={row.key}
                            type="button"
                            role="option"
                            aria-selected={index === browseActive}
                            className={index === browseActive ? 'is-active' : ''}
                            onMouseEnter={() => setBrowseActive(index)}
                            onMouseLeave={() => setBrowseActive((current) => (current === index ? -1 : current))}
                            onFocus={() => setBrowseActive(index)}
                            onClick={() => { close(); pushTo(row.href); }}
                          >
                            <strong>{row.name}</strong>
                            <span>{row.count}</span>
                          </button>
                      ))}
                    </div>
                  ))}
                  {!libraryReady && <p className="ins-muted">Loading flows…</p>}
                  {libraryReady && flowGroups.length === 0 && <p className="ins-muted">No {scopeLabel} flows yet.</p>}
                </div>
              ) : (
                <div className="ins-search-suggestions">
                  <section className="ins-search-search-actions" aria-label="Search actions">
                    <button
                      type="button"
                     
                      className={`ins-search-search-action ${activeSearchAction === 'search' ? 'is-active' : ''}`}
                      onMouseEnter={() => { setActive(-1); setActiveSearchAction('search'); }}
                      onFocus={() => { setActive(-1); setActiveSearchAction('search'); }}
                      onClick={() => runSearch(value)}
                    >
                      <span><img src={FIGMA_MODAL_ICONS.search} alt="" width={20} height={20} /></span>
                      Search
                      {/* What Enter opens, and how many: the same number its page shows. */}
                      <RowCount text={searchFound} waiting={Boolean(value.trim() && modalScope)} />
                    </button>
                    <button
                      type="button"
                      className={`ins-search-search-action ${activeSearchAction === 'screenshot' ? 'is-active' : ''} ${textFound === 0 ? 'is-empty' : ''}`}
                      // Nothing in any picture: shown, greyed, but not a way to an empty page.
                      disabled={textFound === 0}
                      onMouseEnter={() => { setActive(-1); setActiveSearchAction('screenshot'); }}
                      onFocus={() => { setActive(-1); setActiveSearchAction('screenshot'); }}
                      onClick={() => runSearch(value, 'text')}
                    >
                      <span><img src={TEXT_IN_SCREENSHOT_ICON} alt="" width={20} height={20} /></span>
                      Text in Screenshot
                      {/* How many its page shows: the screens (on Sites, sections) whose picture has the words. */}
                      <RowCount text={textFound === null ? null : countOf(textFound, modalScope === 'site' ? 'section' : 'screen')} waiting={Boolean(value.trim() && modalScope)} />
                    </button>
                  </section>
                  {/* This platform's rows, then the other platforms' under their own heading, so a row that leaves this
                      platform never reads as one of its results. One list for the arrow keys: the index runs across both. */}
                  {([
                    { key: 'here', heading: 'Suggestions', rows: modalSuggestions.map((s, i) => ({ s, i })).filter(({ s }) => !s.platform) },
                    { key: 'other', heading: 'Other platforms', rows: modalSuggestions.map((s, i) => ({ s, i })).filter(({ s }) => s.platform) },
                  ] as const).map((group) => (group.rows.length === 0 && (group.key === 'other' || modalSuggestions.length > 0 || matchingElements.length > 0 || Boolean(textFound)) ? null : (
                  <section key={group.key} className="ins-search-suggestion-section">
                    <div className="ins-search-suggestion-heading">{group.heading}</div>
                    <div className="ins-search-modal-list">
                      {group.rows.map(({ s, i }) => (
                      <button
                        key={`${s.href}-${i}`}
                        type="button"
                       
                        className={`ins-search-modal-item ${i === active ? 'is-active' : ''}`}
                        role="option"
                        aria-selected={i === active}
                        onMouseEnter={() => { setActive(i); setActiveSearchAction(null); }}
                        onFocus={() => { setActive(i); setActiveSearchAction(null); }}
                        onClick={() => { if (s.platform) addRecentSearch(value, undefined, s.platform); else addRecentSearch(s.label, s, modalScope); close(); pushTo(s.href); }}
                      >
                        {/* A row to another platform wears that platform's icon, as the switch above shows it — or, for an
                            app or site the words name, its logo with that platform's icon as a badge on the corner. */}
                        {(() => {
                          const PlatformIcon = s.platform ? MODAL_SCOPES.find((scope) => scope.value === s.platform)!.Icon : null;
                          const platformIcon = (size: number) => PlatformIcon && <PlatformIcon size={size} {...(s.platform === 'ios' && { viewBox: '1.5 3.92 21 21', style: { overflow: 'visible' } })} />;
                          if (s.platform && s.iconSrc) {
                            return (
                              <span className="ins-search-modal-item-logo">
                                <span className="ins-search-modal-item-mark"><img src={s.iconSrc} alt="" /></span>
                                <i className="ins-search-modal-item-badge" aria-hidden>{platformIcon(11)}</i>
                              </span>
                            );
                          }
                          return (
                            <span className={`ins-search-modal-item-mark ${s.platform ? 'is-platform' : ''}`}>
                              {s.platform ? platformIcon(18) : s.iconSrc ? <img src={s.iconSrc} alt="" /> : s.kind ? <img className={`is-kind is-${s.kind}`} src={KIND_ICON[s.kind]} alt="" width={20} height={20} /> : s.label.slice(0, 1)}
                            </span>
                          );
                        })()}
                        <span><strong><Highlight text={s.label} query={value} /></strong><small>{s.hint}</small></span>
                      </button>
                      ))}
                      {/* Rows cut for room: said, with how many, and one click shows them all. */}
                      {group.key === 'here' && rowsHidden > 0 && (
                        <button
                          type="button"
                          className={`ins-search-show-all ${activeSearchAction === 'showall' ? 'is-active' : ''}`}
                          onMouseEnter={() => { setActive(-1); setActiveSearchAction('showall'); }}
                          onClick={() => setAllRowsShown(true)}
                        >
                          {/* A small chip under the rows' names: how many more, opened here. */}
                          + {rowsHidden} more
                        </button>
                      )}
                      {/* Only when nothing at all is found: a UI element the words name (listed below) is a result too. */}
                      {modalSuggestions.length === 0 && matchingElements.length === 0 && (
                        <div className="ins-search-modal-empty">No results found</div>
                      )}
                    </div>
                  </section>
                  )))}
                  {matchingElements.length > 0 && (
                    <section className="ins-search-suggestion-section ins-search-suggestion-elements">
                      <div className="ins-search-suggestion-heading">UI Elements</div>
                      <div className="ins-search-top-elements">
                        {/* Each with how many screens show it on this platform: the number its UI Elements page shows. */}
                        {matchingElements.map((element) => <button key={element.kind} type="button" onClick={() => { close(); pushTo(elementHref(element.kind)); }}><span><img src="/ASSET/search-modal/top-rated/element.svg" alt="" width={20} height={20} /></span>{elementLabel(element.kind)}<small className="ins-search-element-count">{element.count}</small></button>)}
                      </div>
                    </section>
                  )}
                  <p className="ins-search-suggestion-footer">
                     Looking for something else?{' '}
                    <a
                      href="#request-app"
                      onClick={(e) => {
                        e.preventDefault();
                        setRequesting({ name: value.trim(), platform: modalScope ?? browsedPlatform });
                        close();
                      }}
                    >
                      Request app
                    </a>
                  </p>
                </div>
              );
              })()}
            </div>
          </div>
          {/* What the keys do here — the panel is built to be driven from the keyboard, so it says so. */}
          <div className="ins-search-modal-keys" aria-hidden="true">
            <span><kbd>↑</kbd><kbd>↓</kbd> to move</span>
            <span><kbd>↵</kbd> to open</span>
            <span><kbd>esc</kbd> to close</span>
          </div>
        </div>
        </div>
      , document.body)}
    </div>
  );
}

/**
 * A row's number at its end: a quiet grey bar while it is being counted (so the row doesn't jump when it lands), the
 * number once known, and "No matches", greyed, when it is 0.
 */
function RowCount({ text, waiting }: { text: string | null; waiting: boolean }) {
  if (text === null) return waiting ? <span className="ins-search-search-action-count is-waiting" aria-hidden /> : null;
  const none = /^0\s/.test(text);
  return <small className={`ins-search-search-action-count ${none ? 'is-none' : ''}`}>{none ? 'No matches' : text}</small>;
}

/** A row's name with the typed letters in bold ("Co" in "Cosmos"), so it reads at a glance why it matched. */
function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim().toLowerCase();
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  // The words as typed; else each typed word found on its own ("sign up" in "Sign Up flows").
  const spans: [number, number][] = [];
  const at = lower.indexOf(q);
  if (at >= 0) spans.push([at, at + q.length]);
  else for (const word of q.split(/\s+/).filter((w) => w.length >= 2)) { const i = lower.indexOf(word); if (i >= 0) spans.push([i, i + word.length]); }
  if (!spans.length) return <>{text}</>;
  spans.sort((a, b) => a[0] - b[0]);
  const out: React.ReactNode[] = [];
  let from = 0;
  spans.forEach(([start, end], i) => {
    if (start < from) return;
    if (start > from) out.push(text.slice(from, start));
    out.push(<mark key={i} className="ins-search-hit">{text.slice(start, end)}</mark>);
    from = end;
  });
  if (from < text.length) out.push(text.slice(from));
  return <>{out}</>;
}

/**
 * Brings a highlighted row into view by scrolling only its own list (the nearest scrolling box around it), as far as
 * needed and no further — never the page or the panel around it, which scrollIntoView would move too.
 */
function revealInList(el: HTMLElement | null) {
  if (!el) return;
  let box = el.parentElement;
  while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  if (!box || !box.closest('.ins-search-modal')) return;
  const item = el.getBoundingClientRect();
  const view = box.getBoundingClientRect();
  if (item.top < view.top) box.scrollTop -= view.top - item.top + 8;
  else if (item.bottom > view.bottom) box.scrollTop += item.bottom - view.bottom + 8;
}
