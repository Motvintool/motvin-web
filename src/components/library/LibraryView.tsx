'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import type { CategoryConfig } from '@/lib/config/categories';
import type { InitialLibrary } from '@/lib/api/initialLibrary';
import { getApiClient } from '@/lib/api/client';
import { MobileMenuPanel } from '@/components/landing/MobileMenu';
import { COMMUNITY_URL } from './LibraryTopHeader';
import { LibraryPreload } from './LibraryPreload';
import { LibraryResults } from './LibraryResults';
import { LibrarySidebar, type SidebarTab } from './LibrarySidebar';
import { ProductBanner } from './ProductBanner';
import { AllModalShells } from './ModalShells';
import { LegacyStubs } from './LegacyStubs';
import { SidebarCollapseToggle } from './SidebarCollapseToggle';
import { OPEN_FILTERS_DRAWER_EVENT, setFiltersHidden } from './filtersVisibility';
import { StackToastRuntime } from './StackToastRuntime';
import { Toast, ToastProvider } from './Toast';
import { TooltipRuntime } from './TooltipRuntime';

/**
 * Breakpoint below which the Filters column becomes an off-canvas drawer
 * instead of a docked column. Matches legacy motvin-icons.js:1737.
 */
const MOBILE_PANEL_BREAKPOINT = 1180;

function isMobilePanelLayout() {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= MOBILE_PANEL_BREAKPOINT;
}

/**
 * The library page — one component serving /icons, /logos and /illustrations.
 *
 * The static site shipped this three times over (icons.html + motvin-icons.js,
 * logos.html + logos.js, illustrations.html + illustrations.js) with the
 * engines sharing 68 of ~70 functions. Everything that genuinely differs comes
 * in through `config`.
 *
 * DOM shape mirrors the original exactly, because the layout CSS depends on it:
 *
 *   section.mi-product-banner
 *   div.mi-app-shell            ← flex row: sidebar | main | panel
 *     aside.mi-left-sidebar
 *     main.mi-main              ┐
 *       header.mi-top-header    │ rendered by LibraryResults, which owns the
 *       …toolbar, grid, pager   │ state both the main column and the panel need
 *     aside.mi-right-panel      │
 *     div.mi-rp-mobile-backdrop ┘
 *   div.mi-mobile-menu-panel
 *
 * `main` and the right panel are siblings, not nested — putting the panel
 * inside `main` collapses the three-column layout.
 */

type Props = {
  config: CategoryConfig;
  /** First page and counts from the server render; null when it gave up. */
  initial?: InitialLibrary | null;
};

export function LibraryView({ config, initial = null }: Props) {
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('filters');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // Below the panel's breakpoint the right panel slides over the grid; above
  // it, the panel is a permanent column and this flag is meaningless.
  const [panelOpen, setPanelOpen] = useState(false);

  const closePanel = useCallback(() => setPanelOpen(false), []);
  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);

  // The hamburger opens the same full-screen menu as the landing pages. Same
  // body class, so mobile-menu.css locks the page scroll behind it; Escape
  // closes it, and so does growing past the 1300px breakpoint where it hides.
  useEffect(() => {
    if (!mobileMenuOpen) return;
    document.body.classList.add('mi-nav-mobile-open');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMobileMenu();
    };
    const onResize = () => {
      if (!isMobilePanelLayout()) closeMobileMenu();
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.body.classList.remove('mi-nav-mobile-open');
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [mobileMenuOpen, closeMobileMenu]);

  // The sort bar's "Filters" button on small screens opens the drawer on its Filters tab.
  useEffect(() => {
    const open = () => {
      setSidebarTab('filters');
      setPanelOpen(true);
    };
    window.addEventListener(OPEN_FILTERS_DRAWER_EVENT, open);
    return () => window.removeEventListener(OPEN_FILTERS_DRAWER_EVENT, open);
  }, []);

  // body.mi-mobile-panel-open locks page scroll behind the drawer; matches
  // openMobileFilterPanel/closeMobileFilterPanel in icons.html:1748–1760.
  useEffect(() => {
    if (panelOpen) document.body.classList.add('mi-mobile-panel-open');
    else document.body.classList.remove('mi-mobile-panel-open');
    return () => document.body.classList.remove('mi-mobile-panel-open');
  }, [panelOpen]);

  // Escape closes the drawer on mobile — legacy binds this globally
  // (icons.html:1776–1780).
  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePanel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panelOpen, closePanel]);

  // If the viewport grows past the breakpoint while the drawer is open, drop
  // the open flag — the panel becomes a permanent column and the flag would
  // otherwise linger and reopen on next resize down.
  useEffect(() => {
    const onResize = () => {
      if (!isMobilePanelLayout() && panelOpen) closePanel();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [panelOpen, closePanel]);

  return (
    <ToastProvider>
      <>
      {/* Preload only what the server didn't put in the page: everything when
          it gave up, the rest of a page it cut to its size budget, else nothing. */}
      {!initial ? (
        <LibraryPreload category={config.slug} />
      ) : initial.results?.fullPageUrl ? (
        <LibraryPreload
          category={config.slug}
          only={[getApiClient(config.slug).collectionsUrl(), initial.results.fullPageUrl]}
        />
      ) : null}
      <ProductBanner />
      {/* The page's heading: the design shows the library's name in its switcher, not as a title. */}
      <h1 className="visually-hidden">Motvin {config.libraryLabel}</h1>

      <div
        className="mi-app-shell"
        data-library={config.slug}
        style={{ '--mi-grid-columns': config.gridColumns } as React.CSSProperties}
      >
        <LibrarySidebar
          active={sidebarTab}
          onSelect={(tab) => {
            setSidebarTab(tab);
            // A rail tab always shows the column, even if it was hidden.
            setFiltersHidden(false);
            // Only open the drawer on mobile — on desktop the panel is
            // permanent and the flag would just leak drawer styles when
            // resizing back down (matches motvin-icons.js:1763–1769).
            if (isMobilePanelLayout()) setPanelOpen(true);
          }}
          mobileMenuOpen={mobileMenuOpen}
          onToggleMobileMenu={() => setMobileMenuOpen((open) => !open)}
        />

        <Suspense fallback={null}>
          <LibraryResults
            config={config}
            initial={initial}
            sidebarTab={sidebarTab}
            onSelectTab={setSidebarTab}
            panelOpen={panelOpen}
            onClosePanel={closePanel}
          />
        </Suspense>
      </div>

      <MobileMenuPanel
        open={mobileMenuOpen}
        onClose={closeMobileMenu}
        // The desktop header's links: Community is the library's own; its
        // Release Notes is the menu's Updates.
        extraResources={[{ label: 'Community', href: COMMUNITY_URL, external: true }]}
      />

      <AllModalShells />
      <Toast />
      <LegacyStubs />
      <SidebarCollapseToggle />
      <TooltipRuntime />
      <StackToastRuntime />
    </>
    </ToastProvider>
  );
}
