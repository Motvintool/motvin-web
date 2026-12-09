'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { inspirationsApi } from '@/lib/inspirations/api';
import { focusOnOpen } from '@/lib/inspirations/focusOnOpen';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { storeAction, type StoreAction } from '@/lib/inspirations/storeAction';
import { useStoreHref } from './StoreMenuItem';
import { INDUSTRY_LABEL, PAGE_TYPE_LABEL, pageTypeLabel, PLATFORM_LABEL, SECTION_TYPE_LABEL, sitePageName, SCREEN_STATE_LABEL, SCREEN_TYPE_LABEL, screenTypeLabel, sectionTypeLabel, styleLabel } from '@/lib/inspirations/taxonomy';
import { isDesktopPlatform, type Platform, type Screen } from '@/lib/inspirations/types';
import { AppLogo } from './AppLogo';
import { CompareShortcut, ScreenColours } from './ScreenDetailsExtras';
import { CloseIcon } from './Icons';
import { ExpandButton, useExpandedPreview } from './PreviewExpand';
import { SaveButton } from './SaveButton';
import { SITE_AT_PARAM, SitePageShot, SiteSectionsList, siteSectionName, withSharedParts, type ZoomAt } from './SitePages';
import { saveItemFor } from './previewSaveAs';
import { Screenshot } from './Screenshot';
import { ScreenLightbox } from './ScreenLightbox';
import { SimilarScreens, hasSimilar, warmSimilar } from './SimilarScreens';
import { useToast } from './Toast';
import { useScreenContextMenu } from './useScreenContextMenu';
import { COPY_TO_FIGMA_ICON } from '@/components/figma/useCopyToFigma';
import { useAsync } from './useAsync';
import { SHEET_QUERY, useMediaQuery, useSheet } from './useSheet';
import { useSwipeStep } from './useSwipeStep';
import { flowOfScreen, screenTitleIn, screenTrail } from '@/lib/inspirations/screenNaming';

/** Search-param name that opens the overlay — see FLOW_PARAM in FlowPreview.tsx. */
export const SCREEN_PARAM = 'screen';
// On a screen's history entry: it was zoomed out when another app's screen was picked, so going back returns
// to the grid rather than the one screen.
const SIMILAR_PARAM = 'similar';

/**
 * Whether this visit began on a preview (a shared link, a reload): the entry before it is then another page or
 * another site, not the grid under the preview, so closing replaces the address instead of going back. Read once,
 * when the page first loads; a preview opened from a card afterwards pushes its own entry, and goes back.
 */
let landedOnPreview = (() => {
  if (typeof window === 'undefined') return false;
  // The address the page was loaded with, not today's: this file may load after a card has already opened one.
  const loaded = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.name ?? window.location.href;
  try {
    return new URL(loaded).searchParams.has(SCREEN_PARAM);
  } catch {
    return false;
  }
})();
const DETAILS_HIDDEN_KEY = 'motvin:details-hidden';
/** A compare view opened from this preview (CompareScreens' ?compare=&of=, written out: it imports this file)
 *  sits on top and takes the keyboard while it's open. */
const compareOnTop = () => {
  const sp = new URLSearchParams(window.location.search);
  return Boolean(sp.get('compare') && sp.get('of'));
};

/** The mounted flag never changes after hydration, so nothing to subscribe to. */

function subscribeNever() {
  return () => {};
}

/**
 * Reads `?screen=<id>` off the current URL and renders the preview over
 * whatever page is showing, same convention as FlowPreview/FLOW_PARAM: the
 * card that opens it just links to `?screen=<id>` (see ScreenCard.tsx), so
 * the preview is linkable, Back closes it, and the gallery underneath
 * survives untouched.
 */
export function ScreenPreviewOverlay() {
  const params = useSearchParams();
  const screenId = params.get(SCREEN_PARAM);
  if (!screenId) return null;
  return <ScreenPreviewModal screenId={screenId} />;
}

/**
 * Figma's "screen-preview-modal" (node 1163:51825): the app's other screens
 * as a filmstrip on the left, full metadata on the right. Same overlay
 * conventions as ScreenLightbox/FlowPreview (portal, backdrop, Escape, focus
 * trap, body scroll lock); the backdrop itself reuses .ins-search-overlay,
 * the same one GlobalSearch renders behind its own modal, rather than a
 * one-off copy of the same rules.
 */
/**
 * Where a tag goes, in the section the screen is in. A tag that is a screen
 * type, a state, a category or the platform opens that filter (a search for
 * "modal" would add type and state filters together and find almost
 * nothing); a word from the tag list opens a search for it.
 */
function tagHref(tag: string, section: string, site?: boolean): string {
  // A site's page or section: its tags open Sites — its page or section type, its category's sites, every site, or
  // the sites' pages with that word — never app screens.
  if (site) {
    const sites = `${INSPIRATIONS_ROUTES.sites}?platform=web`;
    if (Object.hasOwn(PAGE_TYPE_LABEL, tag)) return `${sites}&type=${tag}`;
    if (Object.hasOwn(SECTION_TYPE_LABEL, tag)) return `${sites}&tab=sections&type=${tag}`;
    if (Object.hasOwn(INDUSTRY_LABEL, tag)) return `${INSPIRATIONS_ROUTES.apps}?industry=${tag}&platform=web&show=sites`;
    if (tag === 'site' || tag === 'web') return sites;
    return `${sites}&q=${encodeURIComponent(tag.replace(/-/g, ' '))}`;
  }
  const screens = INSPIRATIONS_ROUTES.screens;
  if (Object.hasOwn(SCREEN_TYPE_LABEL, tag)) return `${screens}?type=${tag}&platform=${section}`;
  if (Object.hasOwn(SCREEN_STATE_LABEL, tag)) return `${screens}?state=${tag}&platform=${section}`;
  if (Object.hasOwn(INDUSTRY_LABEL, tag)) return `${screens}?industry=${tag}&platform=${section}`;
  if (tag === 'ios' || tag === 'webapp' || tag === 'site' || tag === 'web') return `${screens}?platform=${section}`;
  return `${INSPIRATIONS_ROUTES.searchFor(tag.replace(/-/g, ' '))}&platform=${section}`;
}

function ScreenPreviewModal({ screenId }: { screenId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const closeRef = useRef<HTMLButtonElement>(null);
  // Wide screens: Close floats on the sheet's corner (the confirm dialogs' own); the header's is for the
  // stacked sheet. Focus goes to whichever of the two is showing.
  const cornerCloseRef = useRef<HTMLButtonElement>(null);
  // Details folds only beside the screen (wide screens); stacked below it, it always shows.
  const sideBySide = useMediaQuery('(min-width: 901px)');
  const shownClose = () => (cornerCloseRef.current?.offsetParent ? cornerCloseRef.current : closeRef.current);
  const saveBtnRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const filmRef = useRef<HTMLDivElement>(null);
  const { show } = useToast();

  const { data, loading } = useAsync(() => inspirationsApi.getScreen(screenId), `screen-preview:${screenId}`);
  // A website page: the section to show in it (from `?at=`, or picked in Details), with a counter so picking the
  // same one again shows it again.
  const atParam = params.get(SITE_AT_PARAM);
  const [siteFocus, setSiteFocus] = useState<{ id: string; n: number } | null>(atParam ? { id: atParam, n: 0 } : null);
  const [seenAt, setSeenAt] = useState(atParam);
  if (seenAt !== atParam) {
    setSeenAt(atParam);
    setSiteFocus(atParam ? { id: atParam, n: (siteFocus?.n ?? 0) + 1 } : null);
  }

  // The screens around the one on show (its app and platform, capture order) — a window from the server, grown as
  // the visitor steps near either end; never the whole app. `offset` is where the window starts in the app's list.
  const [siblings, setSiblings] = useState<{ items: Screen[]; offset: number; total: number }>({ items: [], offset: 0, total: 0 });
  const siblingScreens = siblings.items;
  const setSiblingScreens = (items: Screen[]) => setSiblings({ items, offset: 0, total: items.length });
  // Moving within one website (Full Page ⇄ Section, a page from the title) opens another screen of an app already
  // here: its copy in the app's list stands in while its own details load, so the preview never drops back to
  // the empty loading frame between the two.
  const [held, setHeld] = useState(data);
  if (data && data !== held) setHeld(data);
  const standIn = loading && held?.app && held.screen.site ? siblingScreens.find((s) => s.id === screenId && s.appId === held.app?.id) : undefined;
  const screen = data?.screen ?? standIn ?? null;
  const app = data?.app ?? (standIn ? held?.app : null) ?? null;
  const openedPatterns = data?.patterns ?? [];

  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  // A website: the title's page picker (Remote / Landing Page ⌄), open or not.
  const [titleOpen, setTitleOpen] = useState(false);
  const titleRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!titleOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!titleRef.current?.contains(e.target as Node)) setTitleOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [titleOpen]);
  // Figma's two states for this area (node 1163:53073): "single-screen" (one
  // screenshot, centered) is the default; "Nearby screens" switches to
  // "multi-screen" (the full filmstrip) without leaving the modal, and the
  // same button (now reading "Individual screen") switches back.
  const [multiScreen, setMultiScreen] = useState(false);
  // Zoom out: this screen, smaller, among the same screen in other apps (SimilarScreens).
  const [zoomedOut, setZoomedOut] = useState(() => params.get(SIMILAR_PARAM) === '1');
  // Just back from the grid: the screen plays its grow-back entrance (cleared on the next screen).
  const [zoomedBack, setZoomedBack] = useState(false);
  // The grid's own name, for the footer that stands in for the screen's actions while zoomed out.
  const [similarSummary, setSimilarSummary] = useState<{ title: string } | null>(null);
  // Whether other apps have this kind of screen, asked ahead (the grid then opens on screens already loaded):
  // "Scroll to similar" shows only when they do.
  const [similarFor, setSimilarFor] = useState<{ id: string; has: boolean } | null>(null);
  const [activeId, setActiveId] = useState(screenId);
  const [zoomScreen, setZoomScreen] = useState<Screen | null>(null);
  // A website page opens enlarged at the spot clicked on it, not at its top.
  const [zoomAt, setZoomAt] = useState<ZoomAt | undefined>(undefined);
  const [contextScreenId, setContextScreenId] = useState<string | null>(null);
  // The keyboard shortcuts card (? or the header's Shortcuts button).
  const [showKeys, setShowKeys] = useState(false);
  // The screen whose extra types were opened with "+N": moving to another screen folds them again.
  const [typesOpenFor, setTypesOpenFor] = useState<string | null>(null);
  // Details folded into a slim rail (Dribbble-style), its (i) button unfolding it again; kept in this browser.
  const [detailsHidden, setDetailsHidden] = useState(() => {
    try {
      return localStorage.getItem(DETAILS_HIDDEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  // Expanded: the preview fills the window edge to edge, like a page (the button before Shortcuts).
  const expanded = useExpandedPreview();
  const toggleDetails = () =>
    setDetailsHidden((hidden) => {
      try {
        localStorage.setItem(DETAILS_HIDDEN_KEY, hidden ? '0' : '1');
      } catch {
        // Blocked storage: the choice still holds while the preview is open.
      }
      return !hidden;
    });
  const keysRef = useRef<HTMLDivElement>(null);
  const keysBtnRef = useRef<HTMLButtonElement>(null);
  // A click anywhere outside the card closes it (the button toggles it itself).
  useEffect(() => {
    if (!showKeys) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (keysRef.current?.contains(t) || keysBtnRef.current?.contains(t)) return;
      setShowKeys(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [showKeys]);

  // A different `?screen=` (a fresh open, or a shared link) starts over
  // rather than carrying across the last screen's filmstrip mode, scroll
  // position or zoom state.
  const [seenId, setSeenId] = useState(screenId);
  if (seenId !== screenId) {
    setSeenId(screenId);
    // A screen already in the window (stepped to, or another page of the same website) keeps it rather than
    // starting empty.
    if (!siblingScreens.some((s) => s.id === screenId)) setSiblingScreens([]);
    setActiveId(screenId);
    setMultiScreen(false);
    setZoomedOut(params.get(SIMILAR_PARAM) === '1');
    setZoomedBack(false);
    setMoreOpen(false);
    setZoomScreen(null);
  }

  // `siblingScreens` starts empty until the app's full flow-ordered list
  // loads; until then this is just the one screen that was opened. Memoized
  // so effects keyed on it (filmstrip scroll-into-view, the keydown
  // shortcuts) don't re-fire on every render — an unmemoized `[screen]`
  // literal is a new array each time, which previously fought a user's
  // manual filmstrip scroll by re-triggering scrollIntoView on any unrelated
  // re-render (e.g. typing in the save-to-collection input).
  // Only the opened screen's platform: Claude's web screen steps through Claude's web screens, never
  // on into its iOS ones (the app's list holds every platform it is on).
  const screens = useMemo(() => {
    // A website page steps through its site's other pages of the same capture, a section through its sections.
    const onPlatform = screen?.site
      ? siblingScreens.filter((s) => s.platform === screen.platform && s.site?.kind === screen.site?.kind && s.version === screen.version)
      : screen ? siblingScreens.filter((s) => s.platform === screen.platform) : siblingScreens;
    return screen && onPlatform.length === 0 ? [screen] : onPlatform;
  }, [screen, siblingScreens]);
  const activeIndex = Math.max(0, screens.findIndex((s) => s.id === activeId));
  // Near either end of the window (and the app has more that way), the next part comes from the server.
  const growing = useRef(false);
  useEffect(() => {
    if (growing.current || !siblingScreens.length || screen?.site) return;
    const anchor = siblingScreens[0]?.id;
    const before = siblings.offset > 0 && activeIndex < 6;
    const after = siblings.offset + siblingScreens.length < siblings.total && activeIndex > screens.length - 7;
    if (!before && !after) return;
    growing.current = true;
    const part = before
      ? { offset: Math.max(0, siblings.offset - 30), limit: siblings.offset - Math.max(0, siblings.offset - 30) }
      : { offset: siblings.offset + siblingScreens.length, limit: 30 };
    void inspirationsApi
      .nearby(anchor, part)
      .then((near) => {
        if (!near) return;
        setSiblings((prev) =>
          prev.items[0]?.id !== anchor
            ? prev
            : before
              ? { items: [...near.items, ...prev.items], offset: near.offset, total: near.total }
              : { items: [...prev.items, ...near.items], offset: prev.offset, total: near.total },
        );
      })
      .finally(() => {
        growing.current = false;
      });
  }, [activeIndex, siblingScreens, siblings.offset, siblings.total, screens.length, screen?.site]);
  // The patterns of the screen on show, not only the one the preview opened
  // on: stepping to the next screen reads its own (cached once read).
  const viewId = screens[activeIndex]?.id ?? screenId;
  const { data: viewData } = useAsync(
    () => (viewId === screenId ? Promise.resolve(null) : inspirationsApi.getScreen(viewId)),
    `screen-preview-patterns:${viewId}`,
  );
  const shownScreen = screens[activeIndex];
  // The address follows the screen on show — stepping with ← / → or picking one from the title — on every platform
  // (iOS, Web Apps, Sites), so a copied link, a reload or Back opens that one, not the screen the preview was first
  // opened on. A preview opened on a flow (?flow=&step=) keeps its own address.
  useEffect(() => {
    if (!screenId || !activeId || activeId === screenId || shownScreen?.id !== activeId) return;
    const url = new URL(window.location.href);
    url.searchParams.set(SCREEN_PARAM, activeId);
    url.searchParams.delete(SITE_AT_PARAM);
    window.history.replaceState(window.history.state, '', url);
  }, [activeId, screenId, shownScreen]);
  useEffect(() => {
    // A website page or section is matched by its own type (SimilarScreens), so "other" screen type doesn't stop it.
    if (!shownScreen || (!shownScreen.site && (!shownScreen.screenType || shownScreen.screenType === 'other'))) return;
    let cancelled = false;
    hasSimilar(shownScreen)
      .then((has) => !cancelled && setSimilarFor({ id: shownScreen.id, has }))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [shownScreen]);
  // Nothing to compare with: no other app has this kind of screen (unknown until asked counts as some).
  const noSimilar = useCallback((id?: string) => similarFor?.id === id && similarFor?.has === false, [similarFor]);

  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);

  // Close takes focus once the dialog is drawn, and again when the loaded
  // content replaces the placeholder (a new Close button). The open effect
  // below runs before either on a fresh page load, when nothing is drawn yet.
  const contentReady = Boolean(screen) && !loading;
  useEffect(() => {
    if (mounted) focusOnOpen(shownClose());
  }, [mounted, contentReady]);

  const close = useCallback(() => {
    const sp = new URLSearchParams(params.toString());
    sp.delete(SCREEN_PARAM);
    sp.delete(SIMILAR_PARAM);
    const qs = sp.toString();
    // back() keeps history tidy when the overlay was opened from this page; replace() covers arriving here on a
    // preview (a shared link, a reload), where going back would leave for whatever was open before.
    if (!landedOnPreview && window.history.length > 1) router.back();
    else router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    landedOnPreview = false;
  }, [params, pathname, router]);

  // Zooming out shrinks the screen into its place in the grid as Details folds away; zooming back grows it
  // out again (CSS: .is-zoomed-out, then .is-zoomed-back for the way back's own entrance).
  const zoom = useCallback((out: boolean) => {
    // Back on the one screen, this entry no longer returns to the grid.
    if (!out) {
      const url = new URL(window.location.href);
      if (url.searchParams.has(SIMILAR_PARAM)) {
        url.searchParams.delete(SIMILAR_PARAM);
        window.history.replaceState(window.history.state, '', url);
      }
    }
    setZoomedOut(out);
    setZoomedBack(!out);
    // Once played, so stepping on to other screens doesn't play it again.
    if (!out) window.setTimeout(() => setZoomedBack(false), 500);
  }, []);
  // "Scroll to similar": scrolling down on the screen zooms out to the grid. Scrolling never zooms back —
  // only the header's back arrow (or Z / Esc) does, so scrolling the grid can't drop you out of it.
  // A whole gesture counts once (its small steps add up; a short pause after zooming).
  const wheelSum = useRef(0);
  const wheelIdle = useRef(0);
  const wheelLock = useRef(0);
  const onStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (multiScreen || Date.now() < wheelLock.current) return;
    window.clearTimeout(wheelIdle.current);
    wheelIdle.current = window.setTimeout(() => (wheelSum.current = 0), 180);
    wheelSum.current += e.deltaY;
    const shown = screens.find((s) => s.id === activeId) ?? screens[0];
    // A website page scrolls itself: a wheel there never zooms out.
    const zoomable = !shown?.site && Boolean(shown?.screenType && shown.screenType !== 'other') && !noSimilar(shown?.id);
    // The first scroll down starts fetching the grid's screenshots, so they're in as it opens.
    if (!zoomedOut && zoomable && e.deltaY > 0) warmSimilar(shown);
    if (!zoomedOut && zoomable && wheelSum.current > 60) {
      wheelSum.current = 0;
      wheelLock.current = Date.now() + 700;
      zoom(true);
    }
  };

  // Another app's screen from the grid opens in this view, as a step in history: Esc / back returns here.
  const openSimilar = useCallback(
    (target: Screen) => {
      // This entry remembers the grid, so back (Esc's history, or the browser's) lands on it again.
      const here = new URL(window.location.href);
      here.searchParams.set(SIMILAR_PARAM, '1');
      window.history.replaceState(window.history.state, '', here);
      const sp = new URLSearchParams(params.toString());
      sp.set(SCREEN_PARAM, target.id);
      sp.delete(SIMILAR_PARAM);
      router.push(`${pathname}?${sp.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  // The window of screens around the opened one, in the app's capture order (the order its page shows them).
  const windowEmpty = siblingScreens.length === 0;
  useEffect(() => {
    if (!windowEmpty) return;
    let cancelled = false;
    void inspirationsApi.nearby(screenId).then((near) => {
      if (!cancelled && near && near.items.length) setSiblings({ items: near.items, offset: near.offset, total: near.total });
    });
    return () => {
      cancelled = true;
    };
  }, [screenId, windowEmpty]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (compareOnTop()) return;
      if (e.key === 'Escape') {
        // The lightbox has its own Escape handler when it's the thing on top;
        // let that own the key instead of also closing the preview under it.
        if (zoomScreen) return;
        e.preventDefault();
        // The shortcuts card first, then the zoomed-out grid, then the preview.
        if (showKeys) setShowKeys(false);
        else if (zoomedOut) zoom(false);
        else close();
        return;
      }
      if (zoomScreen) return;
      const target = e.target as HTMLElement | null;
      const isTyping = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isTyping) return;
      // Z zooms out to the same screen in other apps, and back.
      if ((e.key === 'z' || e.key === 'Z') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const shown = screens.find((s) => s.id === activeId) ?? screens[0];
        // A website page or section: the same kind on other websites (never other apps' screens).
        if (zoomedOut || (shown && (shown.site || (shown.screenType && shown.screenType !== 'other')) && !noSimilar(shown.id))) {
          e.preventDefault();
          zoom(!zoomedOut);
        }
        return;
      }
      // The grid has no previous / next screen.
      if (zoomedOut) return;
      if (e.key === 'ArrowLeft' && screens.length > 1) {
        e.preventDefault();
        if (multiScreen) filmRef.current?.scrollBy({ left: -284, behavior: 'smooth' });
        else setActiveId((id) => {
          const i = Math.max(0, screens.findIndex((s) => s.id === id));
          return screens[Math.max(i - 1, 0)]?.id ?? id;
        });
        return;
      }
      if (e.key === 'ArrowRight' && screens.length > 1) {
        e.preventDefault();
        if (multiScreen) filmRef.current?.scrollBy({ left: 284, behavior: 'smooth' });
        else setActiveId((id) => {
          const i = Math.max(0, screens.findIndex((s) => s.id === id));
          return screens[Math.min(i + 1, screens.length - 1)]?.id ?? id;
        });
        return;
      }
      if ((e.key === 's' || e.key === 'S') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        saveBtnRef.current?.click();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close, screens, multiScreen, zoomScreen, showKeys, zoomedOut, zoom, activeId, noSimilar]);

  useEffect(() => {
    restoreFocusRef.current = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    focusOnOpen(shownClose());
    return () => {
      document.body.style.overflow = previousOverflow;
      restoreFocusRef.current?.focus?.();
    };
  }, []);

  // Bring the screen that was actually clicked into view once multi-screen
  // mode's real filmstrip has mounted.
  useEffect(() => {
    if (!multiScreen || !screen) return;
    const node = filmRef.current;
    const target = node?.querySelector<HTMLElement>(`[data-screen-id="${screen.id}"]`);
    target?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [screens, screen, multiScreen]);

  const updateScrollState = () => {
    const node = filmRef.current;
    if (!node) return;
    setAtStart(node.scrollLeft <= 1);
    setAtEnd(node.scrollLeft + node.clientWidth >= node.scrollWidth - 1);
  };

  useEffect(updateScrollState, [screens, multiScreen]);

  const scrollByStep = (dir: 1 | -1) => filmRef.current?.scrollBy({ left: dir * 284, behavior: 'smooth' });
  const stepSingle = (dir: 1 | -1) => {
    const next = screens[Math.min(Math.max(activeIndex + dir, 0), screens.length - 1)];
    if (next) setActiveId(next.id);
  };
  // On a phone the one screen on show is swiped to the next, as the cards' are.
  const { moverRef: shotRef, swipeProps: shotSwipe } = useSwipeStep({ canPrev: activeIndex > 0, canNext: activeIndex < screens.length - 1, onStep: stepSingle });

  // Right-click on a screenshot: the grid card's menu (Copy PNG, Download PNG,
  // Copy link) for whichever screenshot was clicked, in place of the
  // browser's own "Save image as…". Guests get the sign-in notice. Set up
  // before the early returns below, so the hooks run in the same order.
  const menuScreen = (contextScreenId && screens.find((s) => s.id === contextScreenId)) || screen;
  const shotMenu = useScreenContextMenu(menuScreen, app, () =>
    `${window.location.origin}${pathname}?${SCREEN_PARAM}=${menuScreen?.id ?? screenId}`,
  );
  const onShotContextMenu = (target: Screen) => (e: React.MouseEvent) => {
    setContextScreenId(target.id);
    shotMenu.onContextMenu(e);
  };

  // The screen being looked at, for the footer's Copy PNG and the C / L keys.
  const currentScreen = screens[activeIndex] ?? screen;
  const currentShot = useScreenContextMenu(currentScreen, app, () =>
    `${window.location.origin}${pathname}?${SCREEN_PARAM}=${currentScreen?.id ?? screenId}`,
  );
  const copyCurrentLink = useCallback(async () => {
    if (!currentScreen) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${pathname}?${SCREEN_PARAM}=${currentScreen.id}`);
      show('Link copied');
    } catch {
      show('Copy not available', { tone: 'error' });
    }
  }, [currentScreen, pathname, show]);
  // C copies the PNG, L the link, ? shows the shortcuts card (S, ←/→ and Esc
  // are handled above). Plain keys only, never while typing, and not under
  // the lightbox; Cmd/Ctrl+C stays the browser's copy.
  const copyCurrentPng = currentShot.copyPng;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (zoomScreen || e.metaKey || e.ctrlKey || e.altKey || compareOnTop()) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        void copyCurrentPng();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        void copyCurrentLink();
      } else if (e.key === '?') {
        e.preventDefault();
        setShowKeys((v) => !v);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [zoomScreen, copyCurrentPng, copyCurrentLink]);

  // On a phone, a sheet: its top drags up to fill the screen, down to settle or close.
  const { ref: sheetRef, className: sheetClass, dragProps: sheetDrag, handle: sheetHandle } = useSheet(close);
  const phone = useMediaQuery(SHEET_QUERY);
  if (!mounted) return null;

  if ((loading && !standIn) || !screen) {
    // The placeholder's screenshot shape, guessed from the id until the screen
    // itself loads ("…-site-…" / "…-webapp-…" ids are wide, browser captures).
    const skeletonIsWeb = /-(site|webapp)-/.test(screenId);
    // Not found (or the request failed): don't leave a dead spinner up.
    if (!loading && !screen) {
      close();
      return null;
    }
    return createPortal(
      <div className="ins-search-overlay ins-sheet-overlay" role="presentation" onClick={close}>
        <div
          ref={sheetRef}
          className={`ins-screen-preview-modal ins-screen-preview-modal--loading ins-sheet--tall ${sheetClass}`}
          {...sheetDrag}
          role="dialog"
          aria-modal="true"
          aria-label="Loading screen"
          onClick={(e) => e.stopPropagation()}
        >
          {sheetHandle}
          {/* Wide screens' Close, on the sheet's corner. */}
          <button ref={cornerCloseRef} type="button" className="ins-screen-preview-corner-close" aria-label="Close" onClick={close}>
            <CloseIcon size={18} />
          </button>
          {/* The loaded modal's own layout in placeholder shapes (its panels,
              header, screenshot, footer and Details rows, on the same classes),
              so the content lands in place instead of replacing a spinner. */}
          <div className="ins-screen-preview-main" aria-busy="true">
            <div className="ins-screen-preview-head">
              <div className="ins-screen-preview-head-app">
                <span className="ins-skel ins-preview-skel-logo" />
                <span className="ins-skel ins-skel--line ins-preview-skel-title" />
              </div>
              <div className="ins-flow-head-actions">
                <span className="ins-skel ins-preview-skel-keys" />
                <button ref={closeRef} type="button" className="ins-screen-preview-close" aria-label="Close" onClick={close}>
                  <img src="/ASSET/Icons/Motvin/screen-preview-modal-close.svg" alt="" width={16} height={16} />
                </button>
              </div>
            </div>
            <div className="ins-screen-preview-filmstrip-wrap">
              <div className="ins-screen-preview-filmstrip ins-screen-preview-filmstrip--single">
                <div className={`ins-screen-preview-shot ins-preview-skel-shot ${skeletonIsWeb ? 'ins-screen-preview-shot--web is-web' : ''}`}>
                  <span className="ins-skel" />
                </div>
              </div>
            </div>
            <div className="ins-screen-preview-foot" aria-hidden>
              <div className="ins-screen-preview-foot-tags">
                <span className="ins-skel ins-preview-skel-pill" style={{ width: 151 }} />
                <span className="ins-skel ins-preview-skel-pill" style={{ width: 66 }} />
              </div>
              <div className="ins-screen-preview-foot-primary">
                <span className="ins-skel ins-preview-skel-pill ins-preview-skel-pill--lg ins-preview-skel-save" />
                <span className="ins-skel ins-preview-skel-pill ins-preview-skel-pill--lg ins-preview-skel-store" />
              </div>
              <div className="ins-screen-preview-foot-secondary">
                <span className="ins-skel ins-preview-skel-round" />
                <span className="ins-skel ins-preview-skel-pill ins-preview-skel-nearby" />
                <span className="ins-skel ins-preview-skel-round" />
              </div>
            </div>
          </div>
          <div className="ins-screen-preview-details" aria-hidden>
            <div className="ins-screen-preview-details-head">
              <h2>Details</h2>
            </div>
            <div className="ins-screen-preview-details-body">
              <section className="ins-details-group">
                <h3 className="ins-details-group-title">Screen</h3>
                <dl className="ins-details-list">
                  {[['App', 92], ['Type', 64], ['Platform', 44], ['Industry', 104], ['Style', 72]].map(([term, width]) => (
                    <div key={term} className="ins-screen-preview-details-row">
                      <dt className="ins-screen-preview-details-term">{term}</dt>
                      <dd className="ins-screen-preview-details-value">
                        <span className="ins-skel ins-preview-skel-value" style={{ width: Number(width) }} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
              <section className="ins-details-group">
                <h3 className="ins-details-group-title">Colours</h3>
                <div className="ins-details-swatches is-loading">
                  {Array.from({ length: 5 }, (_, i) => (
                    <span key={i} className="ins-details-swatch" />
                  ))}
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  // The screen being looked at (← / → step it), so the title, foot, menu and
  // details follow it rather than staying on the one first opened.
  const view = screens[activeIndex] ?? screen;
  const showAllTypes = typesOpenFor === view.id;
  // Zoom out needs a real screen type to find the same screen in other apps by.
  // (And another app must have one: with none, there's nothing to zoom out to.)
  // A website's page or section zooms out to the same kind on other websites (SimilarScreens keeps them apart).
  const canZoom = (Boolean(view.site) || Boolean(view.screenType && view.screenType !== 'other')) && !noSimilar(view.id);
  // A website (Web, not Web Apps): a page is shown whole to scroll, with its sections listed beside it; a section
  // is shown as a screen is, with the page it is from in its details. Neither has the screen-only extras.
  const isWeb = Boolean(view.site);
  const isSite = view.site?.kind === 'page';
  const isSection = view.site?.kind === 'section';
  // What a website page or section is called: "Pricing Page"; "Products menu" for a navigation menu, else "Hero"…
  const siteName = (s: Screen) =>
    s.site?.kind === 'section' ? siteSectionName(s, siblingScreens) : sitePageName(s.site);
  const sectionName = isSection ? siteName(view) : '';
  const sectionPage = isSection ? siblingScreens.find((s) => s.id === view.site?.parentId) : undefined;
  // The site's pages of this capture (the title's picker), and the one on show — this page, or this section's page.
  const sitePages = isWeb ? siblingScreens.filter((s) => s.site?.kind === 'page' && s.version === view.version) : [];
  const shownPage = isSite ? view : sectionPage;
  // A page's own sections, and the site's header, its menus and its footer when the page doesn't carry its own: the
  // library keeps those once (on the first page of their address — usually Home) so search and the grids never show
  // them again and again, but every page has them, so each page lists them where they are on it — the bar and its
  // menus first, the footer last.
  const siteSections = isSite ? withSharedParts(view, sitePages, siblingScreens) : [];
  // The section this screen is in — iOS, or Webs (web apps and websites) —
  // so a tag or type opened from it stays in that section.
  const viewSection = isDesktopPlatform(view.platform) ? 'web' : view.platform;
  const patterns = viewId === screenId ? openedPatterns : (viewData?.patterns ?? []);

  // The flow this screen is a step of (a top-level one first, over a detour),
  // opened in FlowPreview on this screen's step, in place of this preview.
  // `flow` / `step` are FlowPreview's params, written out: it imports this file.
  // The flows come with the screen itself (its own details), never the app's whole list.
  const viewFlow = flowOfScreen(viewId === screenId ? data?.flows ?? [] : viewData?.flows ?? [], view.id);
  const flowHref = (() => {
    if (!viewFlow) return null;
    const sp = new URLSearchParams(params.toString());
    sp.delete(SCREEN_PARAM);
    sp.set('flow', viewFlow.id);
    sp.set('step', view.id);
    return `${pathname}?${sp.toString()}`;
  })();

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${pathname}?${SCREEN_PARAM}=${view.id}`);
      show('Link copied');
    } catch {
      show('Copy not available', { tone: 'error' });
    }
    setMoreOpen(false);
  };

  const store = storeAction(view.platform, app?.website);

  // The footer's More menu. On a phone the footer is one row (Save, the
  // store, More), so the flow and Nearby screens move in here, at its top.
  const moreMenu = (
    <div className="ins-popwrap">
      <button
        type="button"
        className="ins-screen-preview-foot-more"
        aria-label="More actions"
        aria-expanded={moreOpen}
        aria-haspopup="menu"
        onClick={() => {
          setMoreOpen((o) => !o);
        }}
      >
        <img src="/ASSET/Icons/Motvin/detail-menu.svg" alt="" width={16} height={16} />
      </button>
      {moreOpen && (
        <div className="ins-popover ins-popover--right" role="menu" onMouseLeave={() => setMoreOpen(false)}>
          {phone && canZoom && (
            <button
              type="button"
              className="ins-popover-item"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false);
                zoom(!zoomedOut);
              }}
            >
              <ZoomOutIcon back={zoomedOut} /> <span>{zoomedOut ? `Back to ${isSite ? 'page' : isSection ? 'section' : 'screen'}` : isWeb ? 'Other sites' : 'Similar screens'}</span>
            </button>
          )}
          {phone && !isWeb && (flowHref && viewFlow || screens.length > 1) && (
            <>
              {flowHref && viewFlow && (
                <Link className="ins-popover-item" role="menuitem" href={flowHref} scroll={false} onClick={() => setMoreOpen(false)}>
                  <MenuIcon src="/ASSET/Icons/Motvin/flow.svg" /> <span>Prototype</span>
                </Link>
              )}
              {screens.length > 1 && (
                <button
                  type="button"
                  className="ins-popover-item"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    setMultiScreen((v) => !v);
                  }}
                >
                  <MenuIcon src={multiScreen ? '/ASSET/Icons/Motvin/indiviudal-screen.svg' : '/ASSET/Icons/Motvin/show-all-screens.svg'} />{' '}
                  <span>{multiScreen ? 'Individual screen' : 'Nearby screens'}</span>
                </button>
              )}
              <div className="ins-popover-divider" role="separator" />
            </>
          )}
          {/* The image (copy, download), then the rest (link, compare),
              split by a divider so the list scans at a glance. */}
          <button
            type="button"
            className="ins-popover-item"
            role="menuitem"
            onClick={() => {
              setMoreOpen(false);
              void currentShot.copyPng();
            }}
          >
            <MenuIcon src={ICON_COPY_PNG} /> <span>Copy PNG</span>
          </button>
          {view.downloadable && (
            // The same watermarked PNG the card's menu downloads, made
            // here: a link to the API is on another origin, where the
            // browser ignores `download` and opens the image instead.
            <button
              type="button"
              className="ins-popover-item"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false);
                void currentShot.downloadPng();
              }}
            >
              <MenuIcon src={ICON_DOWNLOAD} /> <span>Download</span>
            </button>
          )}
          <div className="ins-popover-divider" role="separator" />
          <button type="button" className="ins-popover-item" role="menuitem" onClick={() => void copyLink()}>
            <MenuIcon src={ICON_COPY_LINK} /> <span>Copy link</span>
          </button>
          {/* This screen's type, beside another app's (CompareScreens on the app page). */}
          {app && !isWeb && view.screenType && view.screenType !== 'other' && (
            <Link
              className="ins-popover-item"
              role="menuitem"
              href={INSPIRATIONS_ROUTES.app(app, view.platform, { compare: view.screenType })}
              onClick={() => setMoreOpen(false)}
            >
              <MenuIcon src={ICON_COMPARE} /> <span>Compare {screenTypeLabel(view.screenType).toLowerCase()}</span>
            </Link>
          )}
          {/* The live store listing, found by name, as the masthead's menu does — the app's own link is often empty. */}
          {store && (
            <>
              <div className="ins-popover-divider" role="separator" />
              <StorePopoverItem name={app?.name ?? ''} platform={view.platform} action={store} onSelect={() => setMoreOpen(false)} />
            </>
          )}
        </div>
      )}
    </div>
  );

  const credit = view.source.attribution || null;

  return createPortal(
    <>
      {/* Right-click anywhere in the preview, not only on a screenshot: the screenshot menu for the screen on
          show, never the browser's "Save image as…" (a screenshot's own right-click still picks that screen). */}
      <div className="ins-search-overlay ins-sheet-overlay" role="presentation" onClick={close} onContextMenu={onShotContextMenu(currentScreen)}>
        <div
          ref={sheetRef}
          // Zoomed out, the grid takes the whole width: the Details panel is about one screen, not the grid.
          className={`ins-screen-preview-modal ins-sheet--tall ${sheetClass} ${zoomedOut ? 'is-zoomed-out' : ''} ${zoomedBack ? 'is-zoomed-back' : ''} ${detailsHidden ? 'is-details-hidden' : ''} ${expanded ? 'is-full' : ''}`}
          {...sheetDrag}
          role="dialog"
          aria-modal="true"
          aria-label={screenTrail(app, viewFlow, view).join(' / ')}
          onClick={(e) => e.stopPropagation()}
        >
          {sheetHandle}
          {/* Wide screens' Close, on the sheet's corner. */}
          <button ref={cornerCloseRef} type="button" className="ins-screen-preview-corner-close" aria-label="Close" onClick={close}>
            <CloseIcon size={18} />
          </button>
          {/* Dribbble's fold: a small round × sitting on the line between the screen and Details. */}
          <button
            type="button"
            className="ins-details-collapse"
            aria-label="Hide details"
            aria-expanded={!detailsHidden}
            title="Hide details"
            onClick={toggleDetails}
            tabIndex={detailsHidden || zoomedOut ? -1 : undefined}
          >
            <CloseIcon size={14} />
          </button>
          <div className="ins-screen-preview-main">
            <div className="ins-screen-preview-head">
              <div className="ins-screen-preview-head-app">
                {zoomedOut ? (
                  // Zoomed out, a back arrow in the logo's place returns to the screen (as Z and Esc do).
                  <button type="button" className="ins-similar-head-back" aria-label={`Back to ${isSite ? 'page' : isSection ? 'section' : 'screen'} (Z)`} title={`Back to ${isSite ? 'page' : isSection ? 'section' : 'screen'} (Z)`} onClick={() => zoom(false)}>
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M15 9H3M8 4 3 9l5 5" />
                    </svg>
                  </button>
                ) : (
                  app && (
                    <Link href={INSPIRATIONS_ROUTES.app(app, view.platform)} aria-label={app.name}>
                      <AppLogo app={app} size={40} className="ins-screen-preview-head-logo" />
                    </Link>
                  )
                )}
                {/* Named the way the flow preview names the same screen: the
                    app, the flow it is a step of, then the screen — its type,
                    or its own name when its type is only "Other". */}
                {zoomedOut ? (
                  // Zoomed out, the header names the grid ("Login screens in other apps").
                  <p className="ins-similar-head-title">{similarSummary?.title ?? 'Finding similar screens…'}</p>
                ) : (
                <div className={`ins-screen-preview-head-title ${isWeb && sitePages.length > 0 ? 'ins-site-crumbs' : ''}`}>
                  {app && <span className="ins-head-crumb-app">{app.name}</span>}
                  {app && <span className="ins-screen-preview-head-sep ins-head-crumb-app">/</span>}
                  {viewFlow && (
                    <>
                      <span>{viewFlow.name}</span>
                      <span className="ins-screen-preview-head-sep ins-flow-head-step-sep">/</span>
                    </>
                  )}
                  {isWeb && sitePages.length > 0 ? (
                    // A website: its page as Compare's title picker (Remote / Landing Page ⌄), the site's pages in it;
                    // a section follows its page (Remote / Landing Page ⌄ / Products menu).
                    <>
                      <div className="ins-compare-pick" ref={titleRef}>
                        <button
                          type="button"
                          className="ins-compare-title-pick"
                          aria-haspopup="menu"
                          aria-expanded={titleOpen}
                          aria-label={`Page: ${shownPage ? sitePageName(shownPage.site) : ''}. Change`}
                          onClick={() => {
                            setMoreOpen(false);
                            setTitleOpen((o) => !o);
                          }}
                        >
                          {shownPage ? sitePageName(shownPage.site) : ''}
                          <svg className="ins-compare-title-chevron" width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden>
                            <path d="M4.75 6.5L8 9.75l3.25-3.25" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </button>
                        {titleOpen && (
                          <div className="ins-context-menu ins-compare-menu" role="menu">
                            {sitePages.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                role="menuitemradio"
                                aria-checked={p.id === shownPage?.id}
                                className={`ins-context-menu-btn ${p.id === shownPage?.id ? 'is-active' : ''}`}
                                onClick={() => {
                                  setTitleOpen(false);
                                  if (p.id === shownPage?.id) return;
                                  if (isSite) setActiveId(p.id);
                                  else {
                                    // From a section: that page, whole, in this preview.
                                    const sp = new URLSearchParams(params.toString());
                                    sp.set(SCREEN_PARAM, p.id);
                                    sp.delete(SITE_AT_PARAM);
                                    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
                                  }
                                }}
                              >
                                <span className="ins-context-menu-text">{sitePageName(p.site)}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      {isSection && (
                        <>
                          <span className="ins-screen-preview-head-sep">/</span>
                          <span title={sectionName}>{sectionName}</span>
                        </>
                      )}
                    </>
                  ) : (
                    // A website page by its page type ("Pricing Page"), not the screen type it maps onto.
                    <span className={viewFlow ? 'ins-flow-head-step' : undefined}>{isSite ? sitePageName(view.site) : isSection ? sectionName : screenTitleIn(viewFlow, view)}</span>
                  )}
                </div>
                )}
              </div>
              <div className="ins-site-view-slot">
                {/* A website: the view, as the Apps / Webs switch — the whole page, or one section on its own; the
                    one on show filled. In the header's middle, ahead of everything under it, since all of it follows the view. */}
                {isWeb && !zoomedOut && (isSection ? Boolean(sectionPage) : siteSections.length > 0) && (
                  <div className="ins-segmented ins-segmented--toolbar ins-site-view-switch" role="radiogroup" aria-label="View">
                    {(['page', 'section'] as const).map((kind) => {
                      const on = kind === 'page' ? isSite : isSection;
                      return (
                        <button
                          key={kind}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          className={`ins-segmented-item ${on ? 'is-active' : ''}`}
                          onClick={() => {
                            if (on) return;
                            const sp = new URLSearchParams(params.toString());
                            if (kind === 'page' && sectionPage) {
                              // The page this section is from, scrolled to (or opened over, for a menu) the section.
                              sp.set(SCREEN_PARAM, sectionPage.id);
                              sp.set(SITE_AT_PARAM, view.id);
                            } else {
                              // The section last shown in the page, else its first.
                              const pick = siteSections.find((x) => x.id === siteFocus?.id) ?? siteSections[0];
                              if (!pick) return;
                              sp.set(SCREEN_PARAM, pick.id);
                              sp.delete(SITE_AT_PARAM);
                            }
                            router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
                          }}
                        >
                          {kind === 'page' ? 'Full Page' : 'Section'}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="ins-flow-head-actions">
                {/* Expand to the whole window, or back to the floating sheet. */}
                <ExpandButton />
                {/* Keyboard shortcuts beside Close, like the flow preview's Present. */}
                <button
                  ref={keysBtnRef}
                  type="button"
                  className="ins-flow-present-open"
                  aria-label="Keyboard shortcuts"
                  aria-expanded={showKeys}
                  onClick={() => {
                    setMoreOpen(false);
                    setShowKeys((v) => !v);
                  }}
                >
                  <span className="ins-preview-keys-icon" aria-hidden="true">
                    ?
                  </span>
                  <span>Shortcuts</span>
                </button>
                {/* Details folded away: the (i) that unfolds it, at the header's end where Close was. */}
                {detailsHidden && !zoomedOut && (
                  <button type="button" className="ins-details-toggle ins-details-show" aria-label="Show details" title="Show details" onClick={toggleDetails}>
                    <DetailsInfoIcon />
                  </button>
                )}
                <button ref={closeRef} type="button" className="ins-screen-preview-close" aria-label="Close" onClick={close}>
                  <img src="/ASSET/Icons/Motvin/screen-preview-modal-close.svg" alt="" width={16} height={16} />
                </button>
              </div>
            </div>

            <div
              // A website's view (the whole page, or one section) fades in as it changes, rather than snapping.
              key={isWeb ? `site-${view.site?.kind}` : 'stage'}
              className={`ins-screen-preview-filmstrip-wrap ${isWeb ? 'ins-site-fade' : ''}`}
              onWheel={onStageWheel}
            >
              {zoomedOut ? (
                <SimilarScreens current={view} currentFlow={viewFlow} onPick={openSimilar} onBack={() => zoom(false)} onSummary={setSimilarSummary} />
              ) : isSite ? (
                <div className="ins-screen-preview-filmstrip ins-screen-preview-filmstrip--site">
                  <SitePageShot page={view} sections={siteSections} focus={siteFocus} onContextMenu={onShotContextMenu(view)} onZoom={(shown, at) => { setZoomAt(at); setZoomScreen(shown ?? view); }} />
                </div>
              ) : multiScreen ? (
                <div className="ins-screen-preview-filmstrip" ref={filmRef} onScroll={updateScrollState}>
                  {screens.map((s) => (
                    <div
                      key={s.id}
                      className={`ins-screen-preview-shot ${isDesktopPlatform(s.platform) ? 'ins-screen-preview-shot--web' : ''}`}
                      data-screen-id={s.id}
                      onClick={() => setZoomScreen(s)}
                      onContextMenu={onShotContextMenu(s)}
                    >
                      <Screenshot screen={s} priority={s.id === screen.id} />
                    </div>
                  ))}
                </div>
              ) : (
                // Right-click anywhere on this strip (not only on the screenshot):
                // the same menu, for the screen being viewed.
                <div className="ins-screen-preview-filmstrip ins-screen-preview-filmstrip--single" onContextMenu={onShotContextMenu(view)} {...shotSwipe}>
                  <div
                    ref={shotRef}
                    // A website section is a wide strip of a page: fitted by width, never cut at the sides.
                    className={`ins-screen-preview-shot ${isDesktopPlatform((screens[activeIndex] ?? screen).platform) ? 'ins-screen-preview-shot--web' : ''} ${isSection ? 'ins-screen-preview-shot--section' : ''}`}
                    data-screen-id={screens[activeIndex]?.id ?? view.id}
                    onClick={() => setZoomScreen(screens[activeIndex] ?? screen)}
                    onContextMenu={onShotContextMenu(screens[activeIndex] ?? screen)}
                  >
                    <Screenshot screen={screens[activeIndex] ?? screen} priority />
                  </div>
                </div>
              )}
              {screens.length > 1 && !zoomedOut && (
                <>
                  <button
                    type="button"
                    className="ins-card-control ins-card-control--prev ins-screen-preview-nav ins-screen-preview-nav--prev"
                    aria-label={isSite ? 'Previous page' : isSection ? 'Previous section' : 'Previous screen'}
                    onClick={() => (multiScreen ? scrollByStep(-1) : stepSingle(-1))}
                    disabled={multiScreen ? atStart : activeIndex === 0}
                  >
                    <img src="/ASSET/Icons/Motvin/previous-arrow.svg" alt="" width={24} height={18} />
                  </button>
                  <button
                    type="button"
                    className="ins-card-control ins-screen-preview-nav ins-screen-preview-nav--next"
                    aria-label={isSite ? 'Next page' : isSection ? 'Next section' : 'Next screen'}
                    onClick={() => (multiScreen ? scrollByStep(1) : stepSingle(1))}
                    disabled={multiScreen ? atEnd : activeIndex === screens.length - 1}
                  >
                    <img src="/ASSET/Icons/Motvin/next-arrow.svg" alt="" width={24} height={18} />
                  </button>
                </>
              )}
            </div>

            {/* Zoomed out there's no footer: the screen's actions (Save, its store, Prototype, its tags) aren't the
                grid's, and the header names it and offers the way back — the grid runs to the bottom. */}
            {zoomedOut ? null : (
            <div className="ins-screen-preview-foot">
              <div className="ins-screen-preview-foot-tags">
                <span className="ins-screen-preview-foot-tag">{INDUSTRY_LABEL[view.industry]}</span>
                <span className="ins-screen-preview-foot-tag">{PLATFORM_LABEL[view.platform]}</span>
              </div>
              <div className="ins-screen-preview-foot-primary">
                <SaveButton
                  ref={saveBtnRef}
                  // A UI element or pattern when opened from those grids.
                  type={saveItemFor(view).type}
                  id={saveItemFor(view).id}
                  variant="button"
                  app={app ?? undefined}
                  screen={view}
                  className="ins-screen-preview-foot-btn ins-screen-preview-foot-btn--save"
                />
                {/* Copy to Figma: the screen goes to the Figma plugin as a code pasted there with ⌘V. The store
                    listing lives in More. */}
                <button type="button" className="ins-screen-preview-foot-btn" onClick={() => void currentShot.copyToFigma()}>
                  <img src={COPY_TO_FIGMA_ICON} alt="" width={18} height={18} />
                  Copy to Figma
                </button>
                {/* A phone: More sits in this row, holding the flow and Nearby screens too. */}
                {phone && moreMenu}
              </div>
              {!phone && (
              <div className="ins-screen-preview-foot-secondary">
                {flowHref && viewFlow && (
                  <Link
                    className="ins-screen-preview-foot-more ins-preview-flow"
                    href={flowHref}
                    scroll={false}
                    aria-label={`Prototype: the ${viewFlow.name} flow`}
                  >
                    <img src="/ASSET/Icons/Motvin/flow.svg" alt="" width={18} height={18} />
                    <span className="ins-flow-tip" aria-hidden="true">
                      Prototype
                    </span>
                  </Link>
                )}
                {screens.length > 1 && !zoomedOut && !isWeb && (
                  <button
                    type="button"
                    className="ins-screen-preview-foot-btn"
                    aria-pressed={multiScreen}
                    onClick={() => setMultiScreen((v) => !v)}
                  >
                    {multiScreen ? (
                      <img src="/ASSET/Icons/Motvin/indiviudal-screen.svg" alt="" width={20} height={20} />
                    ) : (
                      <img src="/ASSET/Icons/Motvin/show-all-screens.svg" alt="" width={20} height={20} />
                    )}
                    {multiScreen ? 'Individual screen' : 'Nearby screens'}
                  </button>
                )}
                {moreMenu}
              </div>
              )}
            </div>
            )}

            {/* The keyboard shortcuts, on ? (or the header's Shortcuts): a small
                black card under that button; Esc, ? or a click closes it. */}
            {showKeys && (
              <div ref={keysRef} className="ins-preview-keys" role="dialog" aria-label="Keyboard shortcuts" onClick={() => setShowKeys(false)}>
                <p className="ins-preview-keys-title">Keyboard shortcuts</p>
                <dl>
                  {keysFor(isSite ? 'page' : isSection ? 'section' : 'screen').map(([keys, label]) => (
                    <div key={label} className="ins-preview-keys-row">
                      <dt>
                        {keys.map((k) => (
                          <kbd key={k}>{k}</kbd>
                        ))}
                      </dt>
                      <dd>{label}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>

          {/* "Scroll to similar": over the screen view's bottom edge, it zooms out to the same screen in
              other apps (as Z, or scrolling down on the screen, does). */}
          {canZoom && similarFor?.id === view.id && similarFor.has && !zoomedOut && !phone && (
            <button type="button" className="ins-similar-pill" onPointerEnter={() => warmSimilar(view)} onFocus={() => warmSimilar(view)} onClick={() => zoom(true)}>
              {isWeb ? 'Other sites' : 'Scroll to similar'}
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M9 3v12M4 10l5 5 5-5" />
              </svg>
            </button>
          )}
          {/* Folded away, out of reach of Tab and screen readers too. */}
          <div
            key={isWeb ? `site-${view.site?.kind}` : 'details'}
            className={`ins-screen-preview-details ${isWeb ? 'ins-site-fade' : ''}`}
            inert={detailsHidden && sideBySide}
          >
            <div className="ins-screen-preview-details-head">
              {/* A website page leads with its sections, each in its own card; its details follow under them. */}
              <h2>{isSite ? 'Sections' : 'Details'}</h2>
            </div>
            {/* The facts in small labelled groups: the linked ones (App, Type,
                Platform, Industry) as the footer's grey pills; the screen's
                colours; patterns; a compare shortcut; the source; tags. */}
            <div
              className="ins-screen-preview-details-body"
              // Scrolled down: a fade at the top too (straight on the element, no re-render).
              onScroll={(e) => e.currentTarget.classList.toggle('is-scrolled', e.currentTarget.scrollTop > 2)}
            >
              {isSite && (
                <SiteSectionsList
                  sections={siteSections}
                  active={siteFocus?.id ?? null}
                  onPick={(id) => setSiteFocus((f) => ({ id, n: (f?.n ?? 0) + 1 }))}
                />
              )}

              <section className="ins-details-group" aria-labelledby="ins-details-screen">
                <h3 id="ins-details-screen" className="ins-details-group-title">
                  {isSite ? 'Page' : isSection ? 'Section' : 'Screen'}
                </h3>
                <dl className="ins-details-list">
                  {app && (
                    <div className="ins-screen-preview-details-row">
                      <dt className="ins-screen-preview-details-term">App</dt>
                      <dd className="ins-screen-preview-details-value">
                        <Link href={INSPIRATIONS_ROUTES.app(app, view.platform)} className="ins-details-pill ins-details-pill--app">
                          <AppLogo app={app} size={20} />
                          {app.name}
                        </Link>
                      </dd>
                    </div>
                  )}
                  <div className="ins-screen-preview-details-row">
                    <dt className="ins-screen-preview-details-term">Type</dt>
                    {/* Every type the screen is, the main one first; each opens its filter.
                        Two show; the rest wait behind "+N" until it is clicked. */}
                    <dd className="ins-screen-preview-details-value">
                      {isSite && app ? (
                        // A website page's type is its page type, opening the site's pages of that type.
                        <Link href={INSPIRATIONS_ROUTES.app(app, view.platform, { type: view.site?.pageType ?? 'other' })} className="ins-details-pill">
                          {pageTypeLabel(view.site?.pageType ?? 'other')}
                        </Link>
                      ) : isSection && app ? (
                        // A section's type opens the site's sections of that type.
                        <Link href={INSPIRATIONS_ROUTES.app(app, view.platform, { tab: 'sections', type: view.site?.sectionType ?? 'content' })} className="ins-details-pill">
                          {sectionTypeLabel(view.site?.sectionType ?? 'content')}
                        </Link>
                      ) : (() => {
                        const types = view.screenTypes?.length ? view.screenTypes : [view.screenType];
                        const shown = showAllTypes ? types : types.slice(0, 2);
                        return (
                          <>
                            {shown.map((type) => (
                              <Link key={type} href={`${INSPIRATIONS_ROUTES.screens}?type=${type}&platform=${viewSection}`} className="ins-details-pill">
                                {screenTypeLabel(type)}
                              </Link>
                            ))}
                            {types.length > shown.length && (
                              <button
                                type="button"
                                className="ins-details-pill ins-details-pill--more"
                                aria-label={`Show ${types.length - shown.length} more type${types.length - shown.length === 1 ? '' : 's'}: ${types.slice(2).map(screenTypeLabel).join(', ')}`}
                                title={types.slice(2).map(screenTypeLabel).join(', ')}
                                onClick={() => setTypesOpenFor(view.id)}
                              >
                                +{types.length - shown.length}
                              </button>
                            )}
                          </>
                        );
                      })()}
                    </dd>
                  </div>
                  {isSection && sectionPage && (
                    // The page this part is from: it opens in this preview, scrolled to the part.
                    <div className="ins-screen-preview-details-row">
                      <dt className="ins-screen-preview-details-term">Page</dt>
                      <dd className="ins-screen-preview-details-value">
                        <Link
                          href={(() => {
                            const sp = new URLSearchParams(params.toString());
                            sp.set(SCREEN_PARAM, sectionPage.id);
                            sp.set(SITE_AT_PARAM, view.id);
                            return `${pathname}?${sp.toString()}`;
                          })()}
                          scroll={false}
                          className="ins-details-pill"
                        >
                          {sitePageName(sectionPage.site)}
                        </Link>
                      </dd>
                    </div>
                  )}
                  <div className="ins-screen-preview-details-row">
                    <dt className="ins-screen-preview-details-term">Platform</dt>
                    <dd className="ins-screen-preview-details-value">
                      <Link href={`${INSPIRATIONS_ROUTES.screens}?platform=${view.platform}`} className="ins-details-pill">
                        {PLATFORM_LABEL[view.platform]}
                      </Link>
                    </dd>
                  </div>
                  <div className="ins-screen-preview-details-row">
                    <dt className="ins-screen-preview-details-term">Industry</dt>
                    <dd className="ins-screen-preview-details-value">
                      <Link href={`${INSPIRATIONS_ROUTES.screens}?industry=${view.industry}`} className="ins-details-pill">
                        {INDUSTRY_LABEL[view.industry]}
                      </Link>
                    </dd>
                  </div>
                  {view.style.length > 0 && (
                    <div className="ins-screen-preview-details-row">
                      <dt className="ins-screen-preview-details-term">Style</dt>
                      <dd className="ins-screen-preview-details-value">{view.style.map((st) => styleLabel(st)).join(', ')}</dd>
                    </div>
                  )}
                </dl>
              </section>

              <ScreenColours key={view.id} screen={view} />

              {patterns.length > 0 && (
                <section className="ins-details-group" aria-labelledby="ins-details-patterns">
                  <h3 id="ins-details-patterns" className="ins-details-group-title">
                    Patterns
                  </h3>
                  <div className="ins-details-pills">
                    {patterns.map((p) => (
                      <Link key={p.id} href={`${INSPIRATIONS_ROUTES.pattern(p)}${INSPIRATIONS_ROUTES.pattern(p).includes('?') ? '&' : '?'}platform=${viewSection}`} className="ins-details-pill">
                        {p.name}
                      </Link>
                    ))}
                  </div>
                </section>
              )}

              {app && !isWeb && <CompareShortcut app={app} screen={view} />}

              {(credit || view.capturedAt) && (
                <section className="ins-details-group" aria-labelledby="ins-details-source">
                  <h3 id="ins-details-source" className="ins-details-group-title">
                    Source
                  </h3>
                  <dl className="ins-details-list">
                    {credit && (
                      <div className="ins-screen-preview-details-row">
                        <dt className="ins-screen-preview-details-term">Credit</dt>
                        <dd className="ins-screen-preview-details-value">{credit}</dd>
                      </div>
                    )}
                    {view.site?.pageUrl && (
                      <div className="ins-screen-preview-details-row">
                        <dt className="ins-screen-preview-details-term">Page</dt>
                        <dd className="ins-screen-preview-details-value">
                          <a href={view.site.pageUrl} target="_blank" rel="noopener noreferrer" className="ins-site-page-link">
                            {(() => {
                              try {
                                const u = new URL(view.site.pageUrl);
                                return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`;
                              } catch {
                                return view.site.pageUrl;
                              }
                            })()}
                          </a>
                        </dd>
                      </div>
                    )}
                    {view.capturedAt && (
                      <div className="ins-screen-preview-details-row">
                        <dt className="ins-screen-preview-details-term">Last Updated</dt>
                        <dd className="ins-screen-preview-details-value ins-details-num">
                          <time dateTime={view.capturedAt.slice(0, 10)} title={view.capturedAt.slice(0, 10)}>
                            {formatDay(view.capturedAt)}
                          </time>
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>
              )}

              {view.tags.length > 0 && (
                <section className="ins-details-group" aria-labelledby="ins-details-tags">
                  <h3 id="ins-details-tags" className="ins-details-group-title">
                    Tags
                  </h3>
                  <div className="ins-details-pills">
                    {view.tags.map((t) => (
                      <Link key={t} href={tagHref(t, viewSection, Boolean(view.site))} className="ins-details-pill ins-details-pill--tag">
                        <span aria-hidden="true">#</span>
                        {t}
                      </Link>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      </div>
      {zoomScreen && (
        <ScreenLightbox
          screen={zoomScreen}
          app={app}
          link={() => `${window.location.origin}${pathname}?${SCREEN_PARAM}=${zoomScreen.id}`}
          startAt={zoomScreen.site?.kind === 'page' ? zoomAt : undefined}
          onClose={() => { setZoomScreen(null); setZoomAt(undefined); }}
        />
      )}
      {shotMenu.menu}
    </>,
    document.body,
  );
}

/** The shortcuts card's rows: keys, then what they do. */
/** The keys that work on what is shown: a website page or section steps through its own kind and has no Z. */
function keysFor(kind: 'screen' | 'page' | 'section'): [string[], string][] {
  return [
    [['←', '→'], `Previous / next ${kind}`],
    [['Z'], kind === 'screen' ? 'Similar screens in other apps' : `The same ${kind} on other sites`],
    [['S'], 'Save'],
    [['C'], 'Copy PNG'],
    [['L'], 'Copy link'],
    [['?'], 'Show these shortcuts'],
    [['Esc'], 'Close'],
  ];
}

/** "2026-10-06…" → "6 Oct 2026" (the day as captured, not shifted by the viewer's time zone). */
function formatDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return iso.slice(0, 10);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** The "…" menu's icons: Motvin's own set, as in the screen's right-click menu and the app menu. */
/** "View in App Store / Google Play" (or "Visit website") as a More menu item: the live listing, found by name. */
function StorePopoverItem({ name, platform, action, onSelect }: { name: string; platform: Platform; action: StoreAction; onSelect: () => void }) {
  const href = useStoreHref(name, platform, action);
  return (
    <a className="ins-popover-item" role="menuitem" href={href} target="_blank" rel="noopener noreferrer" onClick={onSelect}>
      <MenuIcon src={action.icon} /> <span>{action.label}</span>
    </a>
  );
}

const ICON_COPY_LINK = '/ASSET/Icons/Motvin/copy-link.svg';
const ICON_COPY_PNG = '/ASSET/Icons/Motvin/copy-png.svg';
const ICON_COMPARE = '/ASSET/Icons/Motvin/compare.svg';
const ICON_DOWNLOAD = '/ASSET/Icons/Motvin/download-png.svg';

/** Details folded away: the (i) that brings it back, in Shortcuts' own 1.5px line on a 16px grid. */
function DetailsInfoIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <circle cx="8" cy="8" r="7.25" />
      <path d="M8 7.25v4" strokeWidth="1.8" />
      <circle cx="8" cy="4.9" r="0.95" fill="currentColor" stroke="none" />
    </svg>
  );
}

function MenuIcon({ src }: { src: string }) {
  return <img src={src} alt="" width={16} height={16} aria-hidden />;
}

/** Zoom out: a screen among others (a small grid), or, zoomed out, back to the one screen. */
function ZoomOutIcon({ back }: { back: boolean }) {
  return back ? (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <rect x="4.75" y="2.75" width="8.5" height="12.5" rx="2" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <rect x="6.75" y="5.75" width="4.5" height="6.5" rx="1.2" />
      <rect x="1.75" y="2.75" width="3" height="4.5" rx="0.9" />
      <rect x="13.25" y="2.75" width="3" height="4.5" rx="0.9" />
      <rect x="1.75" y="10.75" width="3" height="4.5" rx="0.9" />
      <rect x="13.25" y="10.75" width="3" height="4.5" rx="0.9" />
    </svg>
  );
}
