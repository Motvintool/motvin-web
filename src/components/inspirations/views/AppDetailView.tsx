'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { inspirationsApi, type AppOverview, type ScreensPage } from '@/lib/inspirations/api';
import { EMPTY_FILTERS } from '@/lib/inspirations/filters';
import { LIST_STEP } from '@/lib/inspirations/listing';
import { allScreensOf } from '@/lib/inspirations/screensOf';
import { screenItemId } from '@/lib/inspirations/savedItems';
import { elementLabel, INDUSTRY_LABEL, pageTypeLabel, PLATFORM_LABEL, sectionTypeLabel } from '@/lib/inspirations/taxonomy';
import { isDesktopPlatform, type App, type ElementKind, type Flow, type Platform, type Screen } from '@/lib/inspirations/types';
import { appPlatform, storeAction } from '@/lib/inspirations/storeAction';
import { savedAppId } from '@/lib/inspirations/savedApps';
import { AppLogo } from '../AppLogo';
import { MastheadLogo } from '../MastheadLogo';
import { PlatformPeek } from '../PlatformPeek';
import { appPrototypeFlowId, FLOW_PARAM, PLAY_PARAM } from '../FlowPreview';
import { AppMenu } from '../AppMenu';
import { COMPARE_PARAM, CompareScreens } from '../CompareScreens';
import { AppPaletteMenu, useAppPalette } from '../AppPalette';
import { AppRating } from '../AppRating';
import { ReviewBadge } from '../admin/ReviewBadge';
import { StoreStrip } from '../StoreStrip';
import { StoreRankBadge } from '../StoreRankBadge';
import { useDownloadAllScreens } from '../useDownloadAllScreens';
import { useLibrary } from '../useLibrary';
import { FloatCollectionBar } from '../FloatCollectionBar';
import { sameItem, useRemoveWithUndo } from '../useRemoveWithUndo';
import { EmptyState } from '../EmptyState';
import {
  MENU_ITEM_SELECTOR,
  MenuLayer,
  onMenuKeyDown,
  SortPill,
  useDismiss,
  useDockingRow,
  type SortOption,
} from '../FilterToolbar';
import { buildTree, prune, FlowsBrowser, type Entry as FlowTreeEntry, type Node as FlowTreeNode } from '../FlowsBrowser';
import { ArrowLeftIcon, CheckIcon, ChevronDownIcon, CloseIcon, ExternalIcon, SearchIcon } from '../Icons';


import { ScreenGrid } from '../ScreenGrid';
import { SITE_TABS, SITE_TYPE_PARAM, SiteGrid, type SiteTab } from '../SitePages';
import { ScreenGridSkeleton } from '../Skeletons';
import { contentKey, useFitResults } from '../useFitResults';
import { useAsync } from '../useAsync';
import { usePagedList, type Batch } from '../usePagedList';
import { KnownAppNames } from '../AppNames';
import { SHEET_QUERY, useMediaQuery } from '../useSheet';
import { pagedDef } from '@/lib/inspirations/lists';

type AppTab = 'screens' | 'flows' | 'ui-elements' | 'patterns';

const TABS: { id: AppTab; label: string }[] = [
  { id: 'screens', label: 'Screens' },
  { id: 'ui-elements', label: 'UI Elements' },
  { id: 'patterns', label: 'Patterns' },
  { id: 'flows', label: 'Flows' },
];

/** The right-edge control's options: the app's dated captures, newest first,
 * with the newest one always labeled "Latest". */
function versionOptions(versions: App['versions']): SortOption<string>[] {
  return versions.map((v) => ({ value: v.id, label: v.isLatest ? 'Latest' : v.label }));
}

/** For useSyncExternalStore's "is this the browser yet": nothing to subscribe to. */
const noSubscribe = () => () => {};

/**
 * A tabbar filter pill (Figma: "ui-elements-menu") — a checkbox multi-select
 * with a live search, rather than the plain single-select list the other
 * FilterPill dimensions use. Not folded into FilterPill since no other
 * dimension has a search box or lets more than one value apply at once. Used
 * by the UI Elements and Patterns tabs here and by the search page's Patterns
 * tab — only the label, options and search copy differ.
 */

export function CheckboxFilterPill({
  label,
  options,
  selected,
  onToggle,
  onClear,
}: {
  label: string;
  options: { value: string; label: string; count: number }[];
  selected: string[];
  onToggle: (value: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  const applied = selected.length > 0;
  const first = applied ? options.find((o) => o.value === selected[0])?.label ?? selected[0] : null;
  const q = query.trim().toLowerCase();
  const filtered = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  return (
    <div className="ins-popwrap" ref={ref}>
      <button
        type="button"
        className={`ins-fpill ${applied ? 'is-applied' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={applied ? `${label}: ${first}` : `Filter by ${label}`}
        onClick={() => setOpen((o) => !o)}
      >
        {first ?? label}
        {applied && selected.length > 1 && <span className="ins-fpill-more">+{selected.length - 1}</span>}
        {applied ? (
          <span
            role="button"
            tabIndex={0}
            className="ins-fpill-x"
            aria-label={`Clear ${label} filter`}
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
              onClear();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
                onClear();
              }
            }}
          >
            <CloseIcon size={10} strokeWidth={4} />
          </span>
        ) : (
          <ChevronDownIcon size={14} />
        )}
      </button>
      {open && (
        <MenuLayer anchor={ref}>
        <div className={`ins-uielements-menu ${q ? 'is-searching' : ''}`}>
          <div className="ins-uielements-search">
            <SearchIcon size={18} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${label.toLowerCase()}...`}
              aria-label={`Search ${label.toLowerCase()}`}
              onKeyDown={(e) => {
                // Search stays focused first (so typing works immediately),
                // but ArrowDown still hands off into the list, same as a
                // combobox — otherwise arrow keys would just move the
                // cursor in the text field instead of navigating options.
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  optionsRef.current?.querySelector<HTMLElement>(MENU_ITEM_SELECTOR)?.focus({ preventScroll: true });
                }
              }}
            />
          </div>
          <div
            ref={optionsRef}
            className="ins-uielements-options"
            role="listbox"
            aria-label={label}
            aria-multiselectable="true"
            onKeyDown={onMenuKeyDown}
          >
            {filtered.length === 0 ? (
              <p className="ins-popover-empty">No matches</p>
            ) : (
              filtered.map((o) => {
                const checked = selected.includes(o.value);
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="option"
                    aria-selected={checked}
                    className="ins-fmenu-item"
                    onClick={() => onToggle(o.value)}
                  >
                    <span className="ins-uielements-item-left">
                      <span className={`ins-uielements-checkbox ${checked ? 'is-checked' : ''}`} aria-hidden="true">
                        {checked && <CheckIcon size={12} strokeWidth={3} />}
                      </span>
                      {o.label}
                    </span>
                    <span className="ins-fmenu-count">{o.count}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
        </MenuLayer>
      )}
    </div>
  );
}

/**
 * The Screens tab's own filter pill — the app's flow tree (same
 * buildTree/prune and .ins-flowtree markup as FlowsBrowser's "ins-flows-nav"
 * sidebar), reused inside a popover instead of a fixed sidebar. Branches
 * collapse exactly like the Flows tab's own tree; unlike a single flow name
 * click there, each flow gets a checkbox so several can apply at once, and
 * checking one doesn't filter immediately — it's staged until Apply, so
 * picking three flows is three taps, not three re-renders of the grid.
 * Clicking a leaf screen still goes straight to it.
 */
function FlowTreePill({
  flows,
  selected,
  onApply,
}: {
  flows: Flow[];
  selected: string[];
  onApply: (flowIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<string[]>(selected);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    inputRef.current?.focus({ preventScroll: true });
    // Reopening starts from what's actually applied — an outside-click that
    // dismissed the popover last time without Apply shouldn't leave stray
    // checks lying around.
    setPending(selected);
  }, [open, selected]);

  // The flows by name only: the menu lists and searches journeys, never their screens.
  const entries: FlowTreeEntry[] = useMemo(() => flows.map((flow) => ({ flow, screens: [] })), [flows]);
  const tree = useMemo(() => buildTree(entries), [entries]);
  const q = query.trim().toLowerCase();
  const visible = q
    ? prune(tree, (entry) => entry.flow.name.toLowerCase().includes(q))
    : tree;

  const toggleCollapsed = (flowId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(flowId)) next.delete(flowId);
      else next.add(flowId);
      return next;
    });
  };

  const togglePending = (flowId: string) => {
    setPending((current) => (current.includes(flowId) ? current.filter((id) => id !== flowId) : [...current, flowId]));
  };

  const applied = selected.length > 0;
  const appliedLabel = applied
    ? flows.find((f) => f.id === selected[0])?.name ?? selected[0]
    : null;

  // Same rows as FlowsBrowser's own renderNode: journey names only, with the
  // journeys that branch from one nested beneath it. Screens aren't listed.
  const renderNode = (node: FlowTreeNode) => {
    const { flow } = node.entry;
    const hasChildren = node.children.length > 0;
    const isCollapsed = collapsed.has(flow.id) && !q;
    const checked = pending.includes(flow.id);
    return (
      <li key={flow.id} className="ins-flowtree-node" style={{ '--depth': node.depth } as React.CSSProperties}>
        <div className={`ins-flowtree-row ${checked ? 'is-active' : ''} ${node.depth === 0 ? 'is-root' : ''}`}>
          <button
            type="button"
            role="option"
            aria-selected={checked}
            className="ins-flowtree-name ins-flowtree-checkbox-name"
            onClick={() => togglePending(flow.id)}
          >
            <span className={`ins-uielements-checkbox ${checked ? 'is-checked' : ''}`} aria-hidden="true">
              {checked && <CheckIcon size={12} strokeWidth={3} />}
            </span>
            <span className="ins-flowtree-label" title={flow.name}>{flow.name}</span>
          </button>
          {hasChildren && (
            <button
              type="button"
              className="ins-flowtree-toggle"
              aria-label={isCollapsed ? `Expand ${flow.name}` : `Collapse ${flow.name}`}
              aria-expanded={!isCollapsed}
              onClick={() => toggleCollapsed(flow.id)}
            >
              <ChevronDownIcon size={13} className={`ins-flows-chevron ${isCollapsed ? 'is-collapsed' : ''}`} />
            </button>
          )}
        </div>
        {hasChildren && !isCollapsed && <ul className="ins-flowtree-children">{node.children.map(renderNode)}</ul>}
      </li>
    );
  };

  return (
    <div className="ins-popwrap" ref={ref}>
      <button
        type="button"
        className={`ins-fpill ${applied ? 'is-applied' : ''}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={applied ? `Screens: ${appliedLabel}` : 'Filter by Screens'}
        onClick={() => setOpen((o) => !o)}
      >
        {appliedLabel ?? 'Screens'}
        {applied && selected.length > 1 && <span className="ins-fpill-more">+{selected.length - 1}</span>}
        {applied ? (
          <span
            role="button"
            tabIndex={0}
            className="ins-fpill-x"
            aria-label="Clear Screens filter"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
              onApply([]);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
                onApply([]);
              }
            }}
          >
            <CloseIcon size={10} strokeWidth={4} />
          </span>
        ) : (
          <ChevronDownIcon size={14} />
        )}
      </button>
      {open && (
        <MenuLayer anchor={ref}>
        <div className={`ins-uielements-menu ${q ? 'is-searching' : ''}`}>
          <div className="ins-uielements-search">
            <SearchIcon size={18} />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search flows..."
              aria-label="Search flows"
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  optionsRef.current?.querySelector<HTMLElement>(MENU_ITEM_SELECTOR)?.focus({ preventScroll: true });
                }
              }}
            />
          </div>
          <div className="ins-uielements-options" ref={optionsRef} onKeyDown={onMenuKeyDown}>
            {visible.length === 0 ? (
              <p className="ins-popover-empty">No matching flows</p>
            ) : (
              <ul className="ins-flowtree">{visible.map(renderNode)}</ul>
            )}
          </div>
          <div className="ins-flowtree-menu-footer">
            <button type="button" className="ins-flowtree-clear" onClick={() => setPending([])}>
              Clear
            </button>
            <button
              type="button"
              className="ins-flowtree-apply"
              onClick={() => {
                onApply(pending);
                setOpen(false);
              }}
            >
              Apply{pending.length > 0 ? ` (${pending.length})` : ''}
            </button>
          </div>
        </div>
        </MenuLayer>
      )}
    </div>
  );
}

/** A link to the same app on one of its platforms, for the masthead's Platform line. */
type PlatformLink = { platform: Platform; href: string; current: boolean; preview: Screen[]; counts?: string };

/** What each grid batch brings beside its screens: the words found (a text search), each screen's pattern category. */
type GridExtra = { highlights: Record<string, Array<{ left: number; top: number; width: number; height: number }>>; categories: Record<string, string> };

/**
 * /inspirations/app/[slug] — one product, one platform at a time. An app on more than one
 * platform (Claude on iOS and as a web app) shows the one in `?platform=` — iOS first by
 * default — with only that platform's screens, flows and versions, and its Platform line
 * links to the others.
 *
 * The page holds the app's overview only (counts, versions, flows, previews — never its screens): every grid asks the
 * server a batch at a time (usePagedList), so an app with ten thousand screens opens as fast as one with ten.
 */
export function AppDetailView({ overview }: { overview: AppOverview }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const { app } = overview;
  // This app's name for its screenshots' alt text, there from the server's HTML on (AppNames).
  const known = useMemo(() => [{ id: app.id, name: app.name }], [app.id, app.name]);
  const present = overview.platforms.map((p) => p.platform);
  // Switching keeps the tab, nothing else: a screen or flow open on one platform is not on the other.
  const links: PlatformLink[] | undefined =
    present.length < 2
      ? undefined
      : overview.platforms.map((p) => {
          const sp = new URLSearchParams();
          const tab = params.get('tab');
          if (tab) sp.set('tab', tab);
          if (p.platform !== present[0]) sp.set('platform', p.platform);
          const query = sp.toString();
          const href = query ? `${pathname}?${query}` : pathname;
          // A site is whole pages and their sections: it counts both ("5 pages · 52 sections"), as a site is
          // counted everywhere else — not "screens".
          const many = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
          const counts =
            p.platform === 'site' ? [p.pages > 0 && many(p.pages, 'page'), p.sections > 0 && many(p.sections, 'section')].filter(Boolean).join(' · ') : undefined;
          return { platform: p.platform, current: p.platform === overview.platform, href, preview: p.preview, counts };
        });
  return (
    <KnownAppNames apps={known}>
      <AppDetailBody key={overview.platform} initial={overview} platformLinks={links} />
    </KnownAppNames>
  );
}

function AppDetailBody({
  initial,
  platformLinks,
}: {
  /** The overview the page arrived with (its newest version); another version's is asked for when picked. */
  initial: AppOverview;
  /** The app's platforms as links, when it has more than one; the current one first in weight. */
  platformLinks?: PlatformLink[];
}) {
  // The version pill narrows every tab to one dated capture at a time — the same screens/flows the rest of the
  // page's filters (element, pattern, flow, text) then narrow further, so switching versions never resets them.
  const [version, setVersion] = useState<string>(initial.version);
  const { data: fetchedOverview } = useAsync(
    () => (version === initial.version ? Promise.resolve(initial) : inspirationsApi.appOverview(initial.app.slug, initial.platform, version)),
    `app-overview:${initial.app.slug}:${initial.platform}:${version}`,
  );
  const overview = fetchedOverview ?? initial;
  const app = overview.app;
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { collectionsContaining } = useLibrary();
  const [floatOpen, setFloatOpen] = useState(false);
  const removeWithUndo = useRemoveWithUndo();
  const [elementFilter, setElementFilter] = useState<ElementKind[]>([]);
  const [patternFilter, setPatternFilter] = useState<string[]>([]);
  const [flowFilter, setFlowFilter] = useState<string[]>([]);
  const [textSearchOpen, setTextSearchOpen] = useState(false);
  // The search field takes focus as it opens — without scrolling: it sits in the tab bar, which may be docked
  // in the sticky header, and a focus that scrolls would send the page to the header's own place at the top.
  const textInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (textSearchOpen) textInputRef.current?.focus({ preventScroll: true });
  }, [textSearchOpen]);
  const [textQuery, setTextQuery] = useState('');
  // A phone's field is narrow (it shares a line with the version picker).
  const textPlaceholder = useMediaQuery(SHEET_QUERY) ? 'Search text…' : 'Search text in screenshot...';
  const [debouncedTextQuery, setDebouncedTextQuery] = useState('');
  const textSearchRef = useRef<HTMLDivElement>(null);
  // Saved by platform when the app is on several (this page shows one of them).
  const savedId = savedAppId(app.id, app.platforms[0], Boolean(platformLinks));
  const saved = collectionsContaining('app', savedId).length > 0;

  // Same debounced hand-off as GlobalSearch's own suggestions — the OCR pass
  // behind this is real work per screen, not worth re-running on every
  // keystroke.
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedTextQuery(textQuery), 400);
    return () => window.clearTimeout(t);
  }, [textQuery]);

  // Collapses back to the icon on an outside click, same as every other
  // pill's popover — but only when empty: a typed query is an applied
  // filter, and hiding the one control that shows (and clears) it would
  // strand the grid in a filtered state with no visible way back.
  useDismiss(
    textSearchOpen,
    () => {
      if (!textQuery.trim()) setTextSearchOpen(false);
    },
    textSearchRef,
  );

  const textActive = debouncedTextQuery.trim().length > 0;
  // Words in the screenshots: asked of the server with each grid (this app, this platform, this version).
  const textWords = textActive ? debouncedTextQuery.trim() : '';

  // The bookmark springs the moment the app becomes saved — and only then: the previous value is kept in state
  // and compared during render, so arriving on an already-saved app plays nothing.
  const [savedBefore, setSavedBefore] = useState(saved);
  const [savePop, setSavePop] = useState(false);
  if (saved !== savedBefore) {
    setSavedBefore(saved);
    if (saved) setSavePop(true);
  }

  const handleSaveClick = () => {
    if (saved) {
      // Out of every collection it's in; the collections themselves stay.
      removeWithUndo(collectionsContaining('app', savedId).map((c) => ({ collectionId: c.id, match: sameItem('app', savedId) })));
    } else {
      setFloatOpen(true);
    }
  };

  const rawTab = params.get('tab');
  const tab: AppTab = TABS.some((t) => t.id === rawTab) ? (rawTab as AppTab) : 'screens';
  // A website (Web, not Web Apps) is page based: Full Page and Sections tabs with page-type tag buttons,
  // in place of Screens / UI Elements / Patterns / Flows.
  const siteMode = app.platforms.length === 1 && app.platforms[0] === 'site';
  const siteTab: SiteTab = rawTab === 'sections' ? 'sections' : 'full-page';
  // The types picked in the tab bar's Pages / Sections pill (several at once, as the UI Elements pill allows).
  const siteTypes = (params.get(SITE_TYPE_PARAM) ?? '').split(',').filter(Boolean);
  const setSiteView = (t: SiteTab, types: string[]) => {
    const sp = new URLSearchParams();
    const platform = params.get('platform');
    if (platform) sp.set('platform', platform);
    if (t !== 'full-page') sp.set('tab', t);
    if (types.length) sp.set(SITE_TYPE_PARAM, types.join(','));
    const query = sp.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  // The tab is in the address; so is the platform on an app that has several, and switching tabs keeps it.
  const setTab = (t: AppTab) => {
    const sp = new URLSearchParams();
    const platform = params.get('platform');
    if (platform) sp.set('platform', platform);
    if (t !== 'screens') sp.set('tab', t);
    const query = sp.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  // "View in App Store" for a phone app, "Visit website" for a Web one.
  const store = storeAction(appPlatform(app), app.website);
  // This platform's store screenshots, never another platform's.
  const storeShots = app.storeShots?.[appPlatform(app)];
  // The logo view, opened by the masthead logo itself or from the "…" menu,
  // or by `?logo=1` (back from signing in to copy or download a logo). That
  // param is dropped once read, so a reload doesn't reopen it. The view is
  // held until the page is hydrated: it renders into document.body, which
  // the server doesn't have.
  const [logoOpen, setLogoOpen] = useState(() => params.get('logo') === '1');
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  useEffect(() => {
    if (params.get('logo') !== '1') return;
    const rest = new URLSearchParams(params.toString());
    rest.delete('logo');
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [params, pathname, router]);
  const hasLogo = Boolean(inspirationsApi.mediaUrl(app.logo));
  const platform = overview.platform;
  // "Download all screens" fetches them only when asked (a page never holds them all).
  const dl = useDownloadAllScreens(app, () => allScreensOf(app.id, platform), `${app.slug}-screens`, overview.counts.downloadable);
  const appsMap = new Map([[app.id, app]]);

  // Every number comes with the overview (counted on the server for this platform and version).
  const sitePages = overview.counts.pages;
  const siteSections = overview.counts.sections;
  const siteTypeOptions = (siteTab === 'sections' ? overview.sectionTypes : overview.pageTypes).map((t) => ({
    value: t.value,
    label: siteTab === 'sections' ? sectionTypeLabel(t.value) : pageTypeLabel(t.value),
    count: t.count,
  }));
  const versionFlows = overview.flows;
  // The flows counted (tab, palette, header): journeys only, as the strips below show them (journeys.ts).
  const journeyCount = overview.counts.journeys;
  // The prototype on the Screens grid's first card (its "Prototype" badge):
  // every screen of the app, played in the flow player from the first.
  const prototypeHref = (() => {
    if (overview.counts.screens < 2) return null;
    const sp = new URLSearchParams(params.toString());
    sp.delete('screen');
    sp.delete('step');
    // On an app with several platforms, the prototype of the one on show (its page is scoped to it).
    sp.set(FLOW_PARAM, appPrototypeFlowId(app.slug, platformLinks ? app.platforms[0] : undefined));
    // Opened playing: a prototype, not a still.
    sp.set(PLAY_PARAM, '1');
    return `${pathname}?${sp.toString()}`;
  })();

  const elementCounts = new Map<ElementKind, number>(overview.elements.map((e) => [e.value as ElementKind, e.count]));
  // Per category, the distinct screens its patterns point back to — the pill's own counts, in screens.
  const patternCounts = new Map(overview.patternCategories.map((c) => [c.value, c.count]));

  // Each tab's grid: a batch at a time from the server, the page's filters asked there too (usePagedList). Only the
  // tab on show asks; switching back finds its batches still there.
  const onPlatform = { ...EMPTY_FILTERS, platforms: [platform] };
  const versionPart = version || undefined;
  const asBatch = (page: ScreensPage): Batch<Screen, GridExtra> => ({
    items: page.items,
    total: page.total,
    nextOffset: page.nextOffset,
    extra: { highlights: page.textHighlights ?? {}, categories: page.patternCategories ?? {} },
  });
  const gridOpts = {
    step: LIST_STEP.screens,
    mergeExtra: (a: GridExtra | undefined, b: GridExtra | undefined): GridExtra => ({
      highlights: { ...a?.highlights, ...b?.highlights },
      categories: { ...a?.categories, ...b?.categories },
    }),
  };
  const screensGrid = usePagedList<Screen, GridExtra>(pagedDef(
    !siteMode && tab === 'screens' ? `screens|${app.id}|${platform}|${version}|${flowFilter.join(',')}|${textWords}` : null,
    (offset, limit) => inspirationsApi.listScreens(onPlatform, offset, 'stored', { limit, app: app.id, version: versionPart, flow: flowFilter, text: textWords || undefined }).then(asBatch),
    gridOpts));
  const elementsGrid = usePagedList<Screen, GridExtra>(pagedDef(
    !siteMode && tab === 'ui-elements' ? `elements|${app.id}|${platform}|${version}|${elementFilter.join(',')}|${textWords}` : null,
    (offset, limit) =>
      inspirationsApi
        // Every screen with an element recorded (as the UI Elements page lists them), or those of the picked ones.
        .listScreens(onPlatform, offset, 'stored', { limit, app: app.id, version: versionPart, element: elementFilter.length ? elementFilter.join(',') : 'any', text: textWords || undefined })
        .then(asBatch),
    gridOpts));
  const patternsGrid = usePagedList<Screen, GridExtra>(pagedDef(
    !siteMode && tab === 'patterns' ? `patterns|${app.id}|${platform}|${version}|${patternFilter.join(',')}|${textWords}` : null,
    (offset, limit) =>
      inspirationsApi
        .listScreens(onPlatform, offset, 'stored', {
          limit,
          app: app.id,
          version: versionPart,
          pattern: patternFilter.length ? undefined : ['any'],
          patternCategory: patternFilter.length ? patternFilter : undefined,
          text: textWords || undefined,
        })
        .then(asBatch),
    gridOpts));
  const siteGrid = usePagedList<Screen>(pagedDef(
    siteMode ? `site|${app.id}|${siteTab}|${version}|${siteTypes.join(',')}` : null,
    (offset, limit) =>
      inspirationsApi
        .siteList({ kind: siteTab === 'sections' ? 'section' : 'page', app: app.id, version: versionPart, type: siteTypes, sort: 'stored', offset, limit })
        .then((page) => ({ items: page.items, total: page.total, nextOffset: page.nextOffset })),
    { step: LIST_STEP.screens }));

  // A selection here saves as patterns, under the category it was found in (the server says which); on UI
  // Elements, as the element picked, else the screen's first.
  const savePattern = (s: Screen) => ({ type: 'pattern' as const, id: screenItemId(s.id, patternsGrid.extra?.categories[s.id] ?? '') });
  const saveElement = (s: Screen) => ({
    type: 'component' as const,
    id: screenItemId(s.id, s.elements.find((e) => elementFilter.includes(e)) ?? s.elements[0] ?? ''),
  });

  // The app's colours (from an even sample of the shown version's screens), behind the Palette button next to Save.
  const palette = useAppPalette(app, overview.paletteSample, version);
  // "Compare screens" opens on login if this version has any, else its most common type.
  const compareType = overview.types.some((t) => t.value === 'login') ? 'login' : overview.types[0]?.value ?? null;

  // Docks into the header on scroll, same as the browse pages' own filter
  // toolbar (ToolbarRow) — reuses its scroll-tracking/portal hook so both
  // read the "past the header edge" boundary identically.
  const { docked, leaving, anchorRef, rowRef, headerContent } = useDockingRow();
  // A tab, version or filter changed while scrolled into the content: once the new panel is in, bring it to
  // the fitted view under the docked tab bar. Opening a screen, a flow or the logo view is not a change of
  // content, so those are left out of the key (contentKey). The tab bar's parent holds the panels too.
  // The page's own filters live in state, not the URL, so they're part of the key too.
  const fitKey = `${contentKey(params)}|${version}|${elementFilter.join(',')}|${patternFilter.join(',')}|${flowFilter.join(',')}|${debouncedTextQuery}`;
  useFitResults(fitKey, () => anchorRef.current?.parentElement ?? null, '.ins-tabpanel');

  const renderTabbarRow = (inHeader = false) => (
    <div
      ref={inHeader ? undefined : rowRef}
      className={`ins-tabbar-row ${inHeader ? 'is-docked' : ''} ${inHeader && !docked ? 'is-leaving' : ''} ${docked && !inHeader ? 'is-docked-placeholder' : ''}`}
      aria-hidden={docked && !inHeader ? true : undefined}
    >
      {/* Only once docked — in flow the masthead just above already shows
          its own big logo, so a second one here would be redundant until
          that masthead scrolls out of view. */}
      {/* A way back up: the docked logo returns to the top of the page. */}
      {inHeader && (
        <button
          type="button"
          className="ins-tabbar-logo-btn"
          aria-label={`Back to the top of ${app.name}`}
          title="Back to top"
          onClick={() =>
            window.scrollTo({
              top: 0,
              behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            })
          }
        >
          <AppLogo app={app} size={36} className="ins-tabbar-logo" />
        </button>
      )}

      {/* The scrollable tab list and the category pill are split into
          separate flex children of this row (rather than one shared
          overflow-x:auto container) because the pill's dropdown is
          absolutely positioned: nested inside the scrolling element it was
          clipped/overlapped by that element's implied overflow-y. Keeping
          the scroll container to just the tab buttons lets the popover
          render unclipped while the tabs still scroll on narrow widths. */}
      {siteMode ? (
        <div className="ins-tabbar ins-tabbar--counted" role="tablist" aria-label="Site content">
          {SITE_TABS.map((t) => {
            const count = t.id === 'sections' ? siteSections : sitePages;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={siteTab === t.id}
                className={`ins-tab ${siteTab === t.id ? 'is-active' : ''}`}
                onClick={() => setSiteView(t.id, [])}
              >
                {t.label}
                {siteTab === t.id && count > 0 && <span className="ins-tab-count">{count}</span>}
              </button>
            );
          })}
        </div>
      ) : (
      <div className="ins-tabbar ins-tabbar--counted" role="tablist" aria-label="App content">
        {TABS.map((t) => {
          const count =
            t.id === 'screens'
              ? overview.counts.screens
              : t.id === 'flows'
                ? journeyCount
                : t.id === 'patterns'
                  ? overview.counts.patternScreens
                  : t.id === 'ui-elements'
                    ? overview.counts.elementScreens
                    : undefined;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`ins-tab ${tab === t.id ? 'is-active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {tab === t.id && count !== undefined && count > 0 && <span className="ins-tab-count">{count}</span>}
            </button>
          );
        })}
      </div>
      )}

      {/* Lets the Screens tab be narrowed to one flow's screens — the exact
          same tree (buildTree/prune, .ins-flowtree markup) the Flows tab's
          own "ins-flows-nav" sidebar uses, reused inside a popover. */}
      {/* A website's tabs narrow by type from one pill, the way a Web App's Screens tab narrows by flow. */}
      {siteMode && siteTypeOptions.length > 0 && (
        <>
          <span className="ins-ftoolbar-divider" aria-hidden="true" />
          <CheckboxFilterPill
            label={siteTab === 'sections' ? 'Sections' : 'Pages'}
            options={siteTypeOptions}
            selected={siteTypes}
            onToggle={(v) => setSiteView(siteTab, siteTypes.includes(v) ? siteTypes.filter((x) => x !== v) : [...siteTypes, v])}
            onClear={() => setSiteView(siteTab, [])}
          />
        </>
      )}

      {!siteMode && tab === 'screens' && versionFlows.length > 0 && (
        <>
          <span className="ins-ftoolbar-divider" aria-hidden="true" />
          <FlowTreePill flows={versionFlows} selected={flowFilter} onApply={setFlowFilter} />
        </>
      )}

      {/* Lets a UI-heavy app's screens be narrowed to one or more element
          kinds (Nav Bar, List, Search Bar, …) without leaving the tab row —
          checkbox multi-select with its own search, per Figma's
          "ui-elements-menu". */}
      {!siteMode && tab === 'ui-elements' && elementCounts.size > 0 && (
        <>
          <span className="ins-ftoolbar-divider" aria-hidden="true" />
          <CheckboxFilterPill
            label="UI Elements"
            options={Array.from(elementCounts.entries())
              .sort((a, b) => b[1] - a[1])
              .map(([kind, count]) => ({ value: kind, label: elementLabel(kind), count }))}
            selected={elementFilter}
            onToggle={(v) =>
              setElementFilter((prev) => (prev.includes(v) ? prev.filter((k) => k !== v) : [...prev, v]))
            }
            onClear={() => setElementFilter([])}
          />
        </>
      )}

      {/* Same checkbox multi-select, narrowing the pattern grid by category
          (Navigation, Search, Cards, …) instead of element kind. */}
      {!siteMode && tab === 'patterns' && patternCounts.size > 0 && (
        <>
          <span className="ins-ftoolbar-divider" aria-hidden="true" />
          <CheckboxFilterPill
            label="Patterns"
            // Only categories with screens here (or one picked): an option that shows nothing is never offered.
            options={Array.from(patternCounts.entries())
              .filter(([category, count]) => count > 0 || patternFilter.includes(category))
              .sort((a, b) => b[1] - a[1])
              .map(([category, count]) => ({ value: category, label: category, count }))}
            selected={patternFilter}
            onToggle={(v) =>
              setPatternFilter((prev) => (prev.includes(v) ? prev.filter((k) => k !== v) : [...prev, v]))
            }
            onClear={() => setPatternFilter([])}
          />
        </>
      )}

      {/* Right-aligned so the tab row carries both the navigation and the
          version picker for whichever grid is on view — same grouping and gap
          the filter toolbar uses for its own right edge. The Flows tab shows
          its own browser (FlowsBrowser), not a ScreenGrid, so the text search
          doesn't apply there — but the version picker still does, the same
          control in the same spot on every tab. */}
      <div className="ins-ftoolbar-right">
        {!siteMode && tab !== 'flows' && (
          <>
            <div className="ins-text-search-wrap" ref={textSearchRef}>
            {textSearchOpen ? (
              <div className="ins-text-search">
                <SearchIcon size={16} />
                <input
                  ref={textInputRef}
                  type="text"
                  value={textQuery}
                  onChange={(e) => setTextQuery(e.target.value)}
                  placeholder={textPlaceholder}
                  aria-label="Search text in screenshot"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setTextSearchOpen(false);
                      setTextQuery('');
                    }
                  }}
                />
                <button
                  type="button"
                  className="ins-text-search-close"
                  aria-label="Close text search"
                  onClick={() => {
                    setTextSearchOpen(false);
                    setTextQuery('');
                  }}
                >
                  <CloseIcon size={12} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="ins-text-search-trigger"
                aria-label="Search text in screenshot"
                onClick={() => setTextSearchOpen(true)}
              >
                <img alt="" width={20} height={20} src="/ASSET/Icons/Motvin/text-in-screenshot.svg" />
              </button>
            )}
            </div>
            <span className="ins-ftoolbar-divider" aria-hidden="true" />
          </>
        )}
        <SortPill
          value={version}
          options={versionOptions(app.versions)}
          onChange={(v) => {
            setVersion(v);
            setFlowFilter([]);
          }}
        />
      </div>
    </div>
  );

  return (
    <>


      {/*
        Masthead, read top to bottom: mark, then what the product is, then the
        facts about it, then what you can do with it. Stacking rather than
        packing everything onto one line is what gives a detail page a sense of
        arrival — this is a destination, not another row in a list.
      */}
      <header className="ins-masthead">
        <div className="ins-masthead-main">
        <div className="ins-masthead-brand">
          <MastheadLogo app={app} open={logoOpen && hydrated} onOpenChange={setLogoOpen} />
          <StoreRankBadge name={app.name} platform={appPlatform(app)} />
        </div>

        <h1 className="ins-masthead-title">
          {app.name}
          {app.tagline && (
            <>
              <span className="ins-masthead-dash"> — </span>
              <span className="ins-masthead-tagline">{app.tagline}</span>
            </>
          )}
        </h1>

        {app.license && (
          <p className="ins-masthead-note">
            Screens shown under {app.license} · credit {app.attribution}
          </p>
        )}

        {/* Label above value, in columns. A run of "a · b · c" hides which
            fact is which; labelling them makes the page scannable. */}
        <dl className="ins-masthead-facts">
          <div className="ins-fact">
            <dt>Platform</dt>
            <dd>
              {platformLinks
                ? platformLinks.map((link, i) => (
                    <span key={link.platform}>
                      {i > 0 && ', '}
                      {link.current ? (
                        <span className="ins-fact-platform is-current" aria-current="page">{PLATFORM_LABEL[link.platform] ?? link.platform}</span>
                      ) : (
                        <PlatformPeek app={app} platform={link.platform} label={PLATFORM_LABEL[link.platform] ?? link.platform} href={link.href} screens={link.preview} counts={link.counts}>
                          {PLATFORM_LABEL[link.platform] ?? link.platform}
                        </PlatformPeek>
                      )}
                    </span>
                  ))
                : app.platforms.map((p) => PLATFORM_LABEL[p] ?? p).join(', ')}{' '}
              <ReviewBadge appId={app.id} platform={appPlatform(app)} version={version || app.currentVersion} />
            </dd>
          </div>

          <div className="ins-fact">
            <dt>Category</dt>
            <dd>{INDUSTRY_LABEL[app.industry] ?? app.industry}</dd>
          </div>

          {/* Last, and live from Firestore. The rating itself is public — every
              visitor sees what everyone else scored an app, signed in or not —
              so AppRating decides for itself, after the real data has loaded,
              whether there is anything to show. Only the ability to add a
              rating is gated on being signed in.

              Screen and flow counts used to sit here too; they are already in
              the tab row above and in "Showing N", so repeating them made the
              same number appear three times on one screen. */}
          <AppRating appId={app.id} appName={app.name} seed={app.rating} seedCount={app.ratingCount} />
        </dl>
        </div>

        <div className="ins-masthead-actions">
          <button
            type="button"
            className={`ins-btn ins-btn--masthead-save ${saved ? 'is-active' : ''}`}
            onClick={handleSaveClick}
          >
            <img
              src={`/ASSET/Icons/Motvin/${saved ? 'saved.svg' : 'unsaved.svg'}`}
              alt=""
              width={16}
              height={16}
              className={savePop ? 'is-pop' : undefined}
              onAnimationEnd={() => setSavePop(false)}
            />
            <span>{saved ? 'Saved' : 'Save'}</span>
          </button>
          <AppPaletteMenu
            app={app}
            colors={palette}
            screenCount={siteMode ? sitePages : overview.counts.screens}
            flowCount={journeyCount}
            patternCount={overview.counts.patterns}
          />
          <AppMenu
            busy={dl.busy}
            versions={app.versions ?? []}
            store={store ? { name: app.name, platform: appPlatform(app), action: store } : undefined}
            // A website's pages are not compared side by side as screens are.
            compareHref={compareType && !siteMode ? `${pathname}?${COMPARE_PARAM}=${encodeURIComponent(compareType)}` : undefined}
            downloadLabel={siteMode ? 'Download whole site' : undefined}
            onDownloadAll={() => void dl.downloadAll()}
            onDownloadVersion={(id) => void dl.downloadVersion(id)}
            onOpenLogo={hasLogo ? () => setLogoOpen(true) : undefined}
          />
        </div>
      </header>

      {/* A website has no Compare: its pages are not screens. */}
      {!siteMode && <CompareScreens app={app} types={overview.types} version={version} />}

      <StoreStrip
        name={app.name}
        platform={appPlatform(app)}
      />

      {floatOpen && (
        <FloatCollectionBar
          apps={[app]}
          items={[{ type: 'app', id: savedId }]}
          onClose={() => setFloatOpen(false)}
          onSaved={() => setFloatOpen(false)}
        />
      )}

      <div ref={anchorRef} className="ins-ftoolbar-anchor">
        {renderTabbarRow()}
        {(docked || leaving) && headerContent && createPortal(renderTabbarRow(true), headerContent)}
      </div>

      {siteMode && (
        <section className="ins-tabpanel ins-shot-panel ins-site-panel">
          {!siteGrid.ready ? (
            <ScreenGridSkeleton count={8} web meta={false} />
          ) : (
          <SiteGrid
            // A batch at a time from the server (usePagedList), as every list.
            screens={siteGrid.items}
            onLoadMore={siteGrid.loadMore}
            hasMore={siteGrid.hasMore}
            loading={siteGrid.loading}
            total={siteGrid.total ?? undefined}
            app={app}
            tab={siteTab}
            empty={<EmptyState title={siteTab === 'sections' ? 'No sections stored for this site yet' : 'No pages stored for this site yet'} />}
          />
          )}
        </section>
      )}

      {!siteMode && tab === 'screens' && (
        <section className="ins-tabpanel ins-shot-panel">
          {!screensGrid.ready ? (
            <ScreenGridSkeleton count={Math.min(overview.counts.screens, LIST_STEP.screens) || 8} meta={false} />
          ) : (
            <ScreenGrid
              screens={screensGrid.items}
              onLoadMore={screensGrid.loadMore}
              hasMore={screensGrid.hasMore}
              loading={screensGrid.loading}
              total={screensGrid.total ?? undefined}
              apps={appsMap}
              webGrid={app.platforms.some(isDesktopPlatform)}
              showApp={false}
              showMeta={false}
              selectable
              textHighlights={textActive ? screensGrid.extra?.highlights : undefined}
              prototype={
                // Not over a narrowed grid: it plays every screen, so it would be the one card off the filter. Its
                // reel steps through the screens brought so far.
                prototypeHref && screensGrid.items[0] && !textActive && !flowFilter.length
                  ? { screenId: screensGrid.items[0].id, href: prototypeHref, label: `Prototype: play all of ${app.name}'s screens`, screens: screensGrid.items }
                  : undefined
              }
              storeShots={
                // Beside the prototype, under the same rule: it belongs to the whole app, not to a filtered grid.
                storeShots && !textActive && !flowFilter.length
                  ? { set: storeShots, app, platform: appPlatform(app), downloadable: overview.counts.downloadable > 0 }
                  : undefined
              }
              empty={
                <EmptyState
                  play={textActive && 'inline'}
                  title={textActive ? 'No screens found' : 'No screens stored for this app yet'}
                />
              }
            />
          )}
        </section>
      )}

      {!siteMode && tab === 'flows' && (
        <section className="ins-tabpanel">
          {journeyCount === 0 ? (
            <EmptyState title="No flows stored for this app yet" />
          ) : (
            // Inside one product the categories are what you navigate by, so
            // this view groups them in a list rather than listing them flat as
            // the all-flows page does.
            // Each strip brings its own flow's screens as it comes into the list (FlowsBrowser, 4 at a time).
            <FlowsBrowser
              entries={versionFlows.map((f) => ({ flow: f, screens: [] }))}
              apps={new Map([[app.id, app]])}
            />
          )}
        </section>
      )}

      {!siteMode && tab === 'ui-elements' && (
        <section className="ins-tabpanel ins-shot-panel">
          {elementCounts.size === 0 ? (
            <EmptyState title="No components recorded for this app's screens yet" />
          ) : !elementsGrid.ready ? (
            <ScreenGridSkeleton count={Math.min(overview.counts.elementScreens, LIST_STEP.screens) || 8} meta={false} />
          ) : (
            // Defaults to every screen with an element; the UI Elements pill above narrows this same grid.
            <ScreenGrid
              screens={elementsGrid.items}
              onLoadMore={elementsGrid.loadMore}
              hasMore={elementsGrid.hasMore}
              loading={elementsGrid.loading}
              total={elementsGrid.total ?? undefined}
              apps={appsMap}
              webGrid={app.platforms.some(isDesktopPlatform)}
              showApp={false}
              showMeta={false}
              selectable
              saveItem={saveElement}
              textHighlights={textActive ? elementsGrid.extra?.highlights : undefined}
              empty={
                <EmptyState play="inline" title={textActive ? 'No screens found' : 'No screens matched this element'} />
              }
            />
          )}
        </section>
      )}

      {!siteMode && tab === 'patterns' && (
        <section className="ins-tabpanel ins-shot-panel">
          {overview.counts.patternScreens === 0 ? (
            <EmptyState title="No patterns matched this app's screens yet" />
          ) : !patternsGrid.ready ? (
            <ScreenGridSkeleton count={Math.min(overview.counts.patternScreens, LIST_STEP.screens) || 6} meta={false} />
          ) : (
            // Defaults to every screen shown in a pattern; the Patterns pill above narrows this same grid.
            <ScreenGrid
              screens={patternsGrid.items}
              onLoadMore={patternsGrid.loadMore}
              hasMore={patternsGrid.hasMore}
              loading={patternsGrid.loading}
              total={patternsGrid.total ?? undefined}
              apps={appsMap}
              webGrid={app.platforms.some(isDesktopPlatform)}
              showApp={false}
              showMeta={false}
              selectable
              saveItem={savePattern}
              textHighlights={textActive ? patternsGrid.extra?.highlights : undefined}
              empty={
                <EmptyState play="inline" title={textActive ? 'No screens found' : 'No screens matched this category'} />
              }
            />
          )}
        </section>
      )}
    </>
  );
}
