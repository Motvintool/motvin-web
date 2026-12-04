import { pageTypeLabel, sectionTypeLabel } from './taxonomy';
import type { Screen } from './types';

/** The words of a search, as the Sites list and every pointer to it read them. */
export const searchWords = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean);

/**
 * Whether a site's page or section answers a search: every word is in its site's name or in its own name, address
 * and type (a page: "Pricing", "Home") or its own type and heading (a section: "Footer", "Watch menu") — or a word's
 * stem is ("price" finds Pricing). One rule for the Sites list,
 * the search box's Sites and the search page's "Also on Sites", so they always count the same.
 */
export function siteMatches(screen: Screen, words: string[], siteName?: string): boolean {
  if (!words.length) return true;
  const site = screen.site;
  // A section by what it is itself (its type, its heading), never by the page it is on: a pricing page's FAQ is not
  // a pricing section. A page by its name, type and address.
  const fields = site?.kind === 'section'
    ? [siteName, site.heading, site.sectionType && sectionTypeLabel(site.sectionType), site.sectionType === 'nav-menu' ? 'menu' : '']
    : [siteName, screen.name, site?.customName, site?.pageUrl, site?.pageType && pageTypeLabel(site.pageType), site?.pageType === 'landing' ? 'home' : ''];
  const text = fields.filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => text.includes(w) || (w.length >= 4 && text.includes(w.replace(/(?:ing|es|e|s)$/, ''))));
}

/**
 * What a search finds on Sites, for a pointer to it from another platform: the sites it names ("apple" is Apple's
 * site — not all 110 of its sections, which only match because of the site's name), and otherwise how many pages
 * and sections mention it in their own name, type or heading.
 */
export function siteSearchSummary<A extends { id: string; name: string; platforms: string[] }>(
  query: string,
  pages: Screen[],
  sections: Screen[],
  apps: A[],
): { sites: { app: A; pages: number }[]; pages: number; sections: number } {
  const words = searchWords(query);
  if (!words.length) return { sites: [], pages: 0, sections: 0 };
  const sites = apps
    .filter((app) => app.platforms.includes('site') && words.every((w) => app.name.toLowerCase().includes(w)))
    .map((app) => ({ app, pages: pages.filter((p) => p.appId === app.id).length }))
    .filter((site) => site.pages > 0);
  // Its own words only (not its site's name), so a site's name never counts all of its pages.
  return {
    sites,
    pages: pages.filter((sc) => siteMatches(sc, words)).length,
    sections: sections.filter((sc) => siteMatches(sc, words)).length,
  };
}
