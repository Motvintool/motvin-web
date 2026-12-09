'use client';

import { screenTitle } from '@/lib/inspirations/screenNaming';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import { pageTypeLabel, screenTypeLabel, sectionTypeLabel } from '@/lib/inspirations/taxonomy';
import { isDesktopPlatform, type App, type Flow, type Screen } from '@/lib/inspirations/types';
import { AppLogo } from './AppLogo';
import { FloatCollectionBar } from './FloatCollectionBar';
import { Screenshot, withWidth } from './Screenshot';

/** Other sites' pages are whole but narrow in the grid: fetched at this width, not their full 2,880 px. */
const SITE_WIDTH = 960;
import { useAppsByIds } from './useAppsByIds';
import { useScreenContextMenu } from './useScreenContextMenu';

/** A website page or section's own type ("pricing" page, "hero" section). */
const siteTypeOf = (screen: Screen) => (screen.site?.kind === 'section' ? screen.site.sectionType : screen.site?.pageType) ?? 'other';

/** A phone-width window (the grid's own 640px step): the web pages' masonry goes to 2 columns. */
function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}

/** How many the grid holds: a 3 × 3 grid of wide web pages, 5 × 3 of phones, this screen in the middle. */
// Other sites (a website's page or section): this one and 3 other sites, in one row. App screens: a 3 × 3 grid
// of web screens, 5 × 3 of phones.
const cellsOf = (screen: Screen) => (screen.site ? 4 : isDesktopPlatform(screen.platform) ? 9 : 15);

// The grid's screens, ranked by the server (journey step, then shared UI elements, one per app first) — one small
// answer per screen, never every flow or a whole type. Kept once in, so a grid whose answer is here draws at once
// (the screen view asks ahead to show "Scroll to similar" only when there is something to see).
const loads = new Map<string, Promise<Screen[]>>();
const answers = new Map<string, Screen[]>();
const keyOf = (screen: Screen, flow: Flow | null) => `${screen.id}|${flow?.id ?? ''}`;
function zoomOut(screen: Screen, flow: Flow | null): Promise<Screen[]> {
  const key = keyOf(screen, flow);
  let load = loads.get(key);
  if (!load) {
    load = inspirationsApi.zoomOut(screen.id, cellsOf(screen) - 1, flow?.id).then((list) => {
      answers.set(key, list);
      return list;
    });
    // A failed load isn't kept, so the next ask tries again.
    load.catch(() => loads.delete(key));
    loads.set(key, load);
  }
  return load;
}

/** The grid's screens, if already in; else null. */
function similarNow(current: Screen, currentFlow: Flow | null): Screen[] | null {
  return answers.get(keyOf(current, currentFlow)) ?? null;
}

const loadSimilar = (current: Screen, currentFlow: Flow | null) => zoomOut(current, currentFlow);

/** Whether any other app in the screen's section has a screen like it. */
export async function hasSimilar(screen: Screen): Promise<boolean> {
  return (await zoomOut(screen, null)).length > 0;
}

// Fetches and decodes the grid's screenshots ahead — on the first sign of zooming out (the pill hovered, the
// first scroll down) — so they're drawn as the zoom plays, not after it. Once per screen.
const warmed = new Set<string>();
export function warmSimilar(screen: Screen): void {
  if (warmed.has(screen.id)) return;
  warmed.add(screen.id);
  void loadSimilar(screen, null)
    .then((list) => {
      for (const s of list) {
        // The picture the grid shows: a website page's top part at 960 px (as the grid asks for it), never the full one.
        const src = withWidth(inspirationsApi.mediaUrl(s.parts && s.parts.length > 1 ? s.parts[0].url : s.url), s, SITE_WIDTH);
        if (!src) continue;
        const img = new Image();
        img.src = src;
        void img.decode().catch(() => undefined);
      }
    })
    .catch(() => warmed.delete(screen.id));
}

/**
 * The screen view zoomed out: the screen being looked at, smaller, in the middle of a grid of the same
 * screen from other apps — on its own section only (web screens in Webs, iPhone ones in iOS), the same
 * step of the same kind of flow first. Picking one zooms into it; picking this screen zooms back.
 */
export function SimilarScreens({
  current,
  currentFlow,
  onPick,
  onBack,
  onSummary,
}: {
  current: Screen;
  currentFlow: Flow | null;
  onPick: (screen: Screen) => void;
  onBack: () => void;
  /** What the grid shows, for the header that names it: "Login screens in other apps". */
  onSummary?: (summary: { title: string }) => void;
}) {
  const web = isDesktopPlatform(current.platform);
  const cells = cellsOf(current);

  // Drawn at once when its data is in (asked ahead by the screen view), else once it all arrives — never in
  // two steps, so the screens don't shuffle as they appear.
  const [loaded, setLoaded] = useState<{ id: string; list: Screen[] } | null>(() => {
    const list = similarNow(current, currentFlow);
    return list ? { id: current.id, list } : null;
  });
  const ready = loaded?.id === current.id;
  useEffect(() => {
    if (ready) return;
    let cancelled = false;
    loadSimilar(current, currentFlow)
      .catch(() => [] as Screen[])
      .then((list) => !cancelled && setLoaded({ id: current.id, list }));
    return () => {
      cancelled = true;
    };
  }, [ready, current, currentFlow]);
  const others = useMemo(() => (ready && loaded ? loaded.list : []), [ready, loaded]);
  // This screen sits in the middle (or as near it as a short list allows).
  const middle = Math.min(Math.floor(cells / 2), Math.floor(others.length / 2) + (others.length % 2));
  const grid: Array<{ screen: Screen; isCurrent: boolean }> = others.map((screen) => ({ screen, isCurrent: false }));
  grid.splice(middle, 0, { screen: current, isCurrent: true });
  const apps = useAppsByIds(grid.map((cell) => cell.screen.appId));

  // Ticked screens (the circle, or Save), saved together from the collection bar — as on the app page's grid.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const toggleSelection = (id: string) =>
    setSelectedIds((now) => {
      const next = new Set(now);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectedScreens = others.filter((screen) => selectedIds.has(screen.id));
  // Escape with screens ticked clears the ticks first (the screen view's own Escape would leave the grid).
  const hasSelection = selectedIds.size > 0;
  useEffect(() => {
    if (!hasSelection) return;
    const onKey = (e: KeyboardEvent) => {
      // A right-click menu open over the grid closes first, on its own.
      if (e.key !== 'Escape' || document.querySelector('.ins-context-menu')) return;
      e.stopPropagation();
      setSelectedIds(new Set());
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [hasSelection]);

  const waiting = !ready;
  const blanks = (n: number, side: string) => Array.from({ length: n }, (_, i) => <span key={`${side}-${i}`} className="ins-similar-blank" aria-hidden />);

  // A website says pages / sections and websites ("Pricing Pages on other websites"), never screens and apps.
  const site = current.site;
  const kindLabel = site ? (site.kind === 'section' ? sectionTypeLabel(siteTypeOf(current)) : pageTypeLabel(siteTypeOf(current))) : screenTypeLabel(current.screenType);
  const typeLabel = kindLabel.toLowerCase();
  const plural = site ? `${kindLabel}${site.kind === 'section' ? ' sections' : 's'}` : `${kindLabel} screens`;
  const title = waiting
    ? site ? 'Finding similar sites…' : 'Finding similar screens…'
    : others.length
      ? `${plural} on other ${site ? 'sites' : 'apps'}`.replace(' on other apps', ' in other apps')
      : site ? `No other site has ${plural.toLowerCase()} yet` : `No other app has ${typeLabel} screens yet`;
  useEffect(() => {
    onSummary?.({ title });
  }, [onSummary, title]);
  // Web pages differ wildly in height: laid out Pinterest-style, each in the shortest column so far, so a short
  // page leaves no hole beside a long one. 3 columns (Other sites: 4, one row), 2 on a phone (as the grid's own CSS).
  const narrow = useNarrow();
  const masonry = web && !waiting;
  const columns: Array<Array<{ screen: Screen; isCurrent: boolean; i: number }>> = [];
  if (masonry) {
    const count = narrow ? 2 : current.site ? 4 : 3;
    const heights = Array.from({ length: count }, () => 0);
    for (let c = 0; c < count; c++) columns.push([]);
    grid.forEach((cell, i) => {
      const c = heights.indexOf(Math.min(...heights));
      columns[c].push({ ...cell, i });
      heights[c] += (cell.screen.height || 1000) / (cell.screen.width || 1440) + 0.05;
    });
  }
  const cell = ({ screen, isCurrent }: { screen: Screen; isCurrent: boolean }, i: number) => (
    <SimilarCell
      key={screen.id}
      screen={screen}
      app={apps.get(screen.appId)}
      isCurrent={isCurrent}
      step={Math.abs(i - middle)}
      label={isCurrent ? `Back to this ${site ? site.kind : 'screen'}` : `Open ${apps.get(screen.appId)?.name ?? 'this app'}'s ${typeLabel}${site ? '' : ' screen'}`}
      onOpen={() => (isCurrent ? onBack() : onPick(screen))}
      selected={selectedIds.has(screen.id)}
      onToggleSelect={() => toggleSelection(screen.id)}
    />
  );
  return (
    <div className={`ins-similar ${web ? 'is-web' : ''} ${current.site ? 'is-site' : ''}`} role="region" aria-label={title}>
      {masonry ? (
        <div className="ins-similar-grid is-masonry" role="list">
          {columns.map((col, c) => (
            <div key={c} className="ins-similar-col">
              {col.map((x) => cell(x, x.i))}
            </div>
          ))}
        </div>
      ) : (
      <div className="ins-similar-grid" role="list">
        {/* While the others load, their places hold soft blanks round this screen, so the grid doesn't jump. */}
        {waiting && blanks(Math.floor(cells / 2), 'before')}
        {grid.map(({ screen, isCurrent }, i) => (
          <SimilarCell
            key={screen.id}
            screen={screen}
            app={apps.get(screen.appId)}
            isCurrent={isCurrent}
            step={Math.abs(i - middle)}
            label={isCurrent ? `Back to this ${site ? site.kind : 'screen'}` : `Open ${apps.get(screen.appId)?.name ?? 'this app'}'s ${typeLabel}${site ? '' : ' screen'}`}
            onOpen={() => (isCurrent ? onBack() : onPick(screen))}
            selected={selectedIds.has(screen.id)}
            onToggleSelect={() => toggleSelection(screen.id)}
          />
        ))}
        {waiting && blanks(cells - 1 - Math.floor(cells / 2), 'after')}
      </div>
      )}
      {selectedScreens.length > 0 && (
        <FloatCollectionBar
          screens={selectedScreens}
          // The ticked screens are from different apps: each shows its own logo.
          apps={selectedScreens
            .map((screen) => apps.get(screen.appId))
            .filter((app): app is App => Boolean(app))
            .reverse()}
          onClose={() => setSelectedIds(new Set())}
          onSaved={() => setSelectedIds(new Set())}
        />
      )}
    </div>
  );
}

/**
 * One screen in the grid. The others are a screen card's own (ScreenCard): the select circle, and on hover the
 * app's logo, name and tagline over a fade with Save (ticks it for the collection bar) and Copy (the PNG), and
 * its right-click menu. This screen, ringed, only goes back.
 */
function SimilarCell({
  screen,
  app,
  isCurrent,
  step,
  label,
  onOpen,
  selected,
  onToggleSelect,
}: {
  screen: Screen;
  app?: App;
  isCurrent: boolean;
  step: number;
  label: string;
  onOpen: () => void;
  selected: boolean;
  onToggleSelect: () => void;
}) {
  // The link the menu copies: this page with the screen open (`screen` is ScreenPreviewModal's SCREEN_PARAM,
  // written out — that file imports this one).
  const shotMenu = useScreenContextMenu(screen, app ?? null, () => `${window.location.origin}${window.location.pathname}?screen=${screen.id}`);
  return (
    <div
      role="listitem"
      className={`ins-card ins-similar-cell ${isCurrent ? 'is-current' : ''} ${selected ? 'is-selected' : ''} ${screen.style?.includes('dark') ? 'is-dark-shot' : ''}`}
      style={{ '--i': step } as CSSProperties}
    >
      <span className="ins-similar-shot" onContextMenu={isCurrent ? undefined : shotMenu.onContextMenu}>
        {!isCurrent && (
          <button
            type="button"
            className={`ins-card-select-ring ${selected ? 'is-selected' : ''}`}
            aria-label={selected ? `Deselect ${[app?.name, screenTitle(screen)].filter(Boolean).join(' ')}` : `Select ${[app?.name, screenTitle(screen)].filter(Boolean).join(' ')}`}
            aria-pressed={selected}
            onClick={onToggleSelect}
          >
            {selected && <span className="ins-card-select-check" aria-hidden />}
          </button>
        )}
        <button type="button" className="ins-similar-open" aria-label={label} onClick={onOpen}>
          {/* Other sites' pages are whole but narrow here: fetched at 960 px, not their full 2,880 (that made it lag). */}
          <Screenshot screen={screen} priority={step < 4} atWidth={SITE_WIDTH} />
        </button>
        {!isCurrent && (
          <span className="ins-card-hover-footer">
            {app && (
              <span className="ins-card-hover-app">
                <AppLogo app={app} size={48} className="ins-card-hover-logo" />
                <span className="ins-card-hover-app-text">
                  <span className="ins-card-hover-title">{app.name}</span>
                  {app.tagline && <span className="ins-card-hover-tagline">{app.tagline}</span>}
                </span>
              </span>
            )}
            <span className="ins-card-hover-actions">
              <button type="button" className="ins-btn-save" onClick={() => !selected && onToggleSelect()}>
                {selected ? 'Selected' : 'Save'}
              </button>
              <button type="button" className="ins-btn-copy" onClick={(e) => void shotMenu.copyPng(e)}>
                Copy
              </button>
            </span>
          </span>
        )}
      </span>
      {shotMenu.menu}
    </div>
  );
}
