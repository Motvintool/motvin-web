import { inspirationsApi } from './api';
import { countsOn, PLATFORM_ONE } from './appCounts';
import { INSPIRATIONS_ROUTES } from './routes';
import { INDUSTRY_LABEL, pageTypeLabel, screenTypeLabel, sectionTypeLabel } from './taxonomy';
import type { Industry, Platform } from './types';

/**
 * Suggestions for the global search field.
 *
 * Built from what the store actually holds — its apps, the screen types and
 * industries present, and the patterns that matched real screens. An empty
 * store therefore suggests nothing rather than advertising content that is
 * not there. Ranking of actual results happens server-side.
 */

/** Words that ask for App Store screenshots, and the names they go by. */
const SHOT_WORDS = /\b(app ?store|store|screenshots?|screen ?shots?)\b/;
const SHOT_NAMES = ['screenshots', 'app store screenshots', 'store screenshots'];

export type SearchSuggestion = {
  label: string;
  hint: string;
  href: string;
  iconSrc?: string;
  /** What it is, for its icon when it has no logo: the search box's own section icons (Screens, UI Elements, Categories). */
  kind?: 'screens' | 'elements' | 'categories';
};

/**
 * `scope`: the platforms being searched (the search box's iOS or Webs switch). Every suggestion is of that
 * section — only apps on it, only screen types, industries and patterns it has screens of — and opens there.
 */
export async function suggestQueries(raw: string, limit = 7, scope?: readonly Platform[]): Promise<SearchSuggestion[]> {
  const q = raw.trim().toLowerCase();
  const [meta, allApps, patterns] = await Promise.all([
    inspirationsApi.getMeta(),
    inspirationsApi.listApps(),
    inspirationsApi.listPatterns(),
  ]);
  const scoped = Boolean(scope?.length);
  const inScope = (platform: Platform) => !scoped || scope!.includes(platform);
  const apps = allApps.filter((app) => app.platforms.some(inScope));
  // The section's own address for the lists (Webs is ?platform=web; iOS is the default and needs none).
  const section = scoped && !scope!.includes('ios') ? 'platform=web' : '';
  const withSection = (href: string) => (section ? `${href}${href.includes('?') ? '&' : '?'}${section}` : href);
  // What the section actually has: its apps' screen types (one small answer for every app), and the
  // patterns with a screen on it — a screen id reads "<app>-<platform>-…".
  const typesHere = scoped
    ? new Set([...(await inspirationsApi.appFacets(scope!)).values()].flatMap((facets) => facets.screens))
    : null;
  const platformOfId = (id: string): Platform | null => {
    const app = allApps.find((entry) => id.startsWith(`${entry.id}-`));
    const platform = app ? id.slice(app.id.length + 1).split('-')[0] : '';
    return platform === 'ios' || platform === 'webapp' || platform === 'site' ? platform : null;
  };

  // Sites alone (the search box's Sites): sites are pages and sections — never app screens, patterns or flows.
  const sitesOnly = scoped && scope!.every((platform) => platform === 'site');
  const webAppsOnly = scoped && scope!.every((platform) => platform === 'webapp');
  // An app list of a category: in Webs, Web Apps' or Sites' own list.
  const listOf = (query: string) => `${INSPIRATIONS_ROUTES.apps}?${query}${sitesOnly ? '&platform=web&show=sites' : webAppsOnly ? '&platform=web&show=webapps' : section ? `&${section}` : ''}`;

  // A word's stem counts too, on every platform: "price" finds Pricing, "features" Features ("pric", "featur").
  const stem = q.length >= 4 ? q.replace(/(?:ing|es|e|s)$/, '') : q;
  const says = (...texts: string[]) => !q || texts.some((text) => { const t = text.toLowerCase(); return t.includes(q) || (stem !== q && t.includes(stem)); });

  const out: SearchSuggestion[] = [];

  const push = (s: SearchSuggestion) => {
    if (!out.some((existing) => existing.href === s.href)) out.push(s);
  };

  // App Store screenshots: asked for by name ("screenshots", "app store", "airbnb screenshots"), they lead —
  // the page of every set, then each app's own. An app's name alone lists its set just after the app.
  const shotSets = apps.flatMap((app) => {
    const platform = app.platforms.find((p) => inScope(p) && (app.storeShots?.[p]?.images.length ?? 0) > 0);
    return platform ? [{ app, platform, count: app.storeShots![platform]!.images.length }] : [];
  });
  // Half a name ("scree", "app sto") asks for them all; a whole word may come with an app's name ("airbnb store").
  const typingName = q.length >= 5 && SHOT_NAMES.some((name) => name.startsWith(q));
  const asksShots = typingName || SHOT_WORDS.test(q);
  const rest = typingName ? '' : q.replace(new RegExp(SHOT_WORDS.source, 'g'), ' ').replace(/\s+/g, ' ').trim();
  const shotOf = ({ app, platform, count }: (typeof shotSets)[number]): SearchSuggestion => ({
    label: `${app.name.split(' — ')[0]} App Store screenshots`,
    hint: `${PLATFORM_ONE[platform]} · ${count} screenshot${count === 1 ? '' : 's'}`,
    href: INSPIRATIONS_ROUTES.app(app, platform, { platform, shots: '1' }),
    iconSrc: inspirationsApi.mediaUrl(app.logo) ?? undefined,
  });
  if (asksShots && shotSets.length) {
    if (!rest) push({ label: 'App Store screenshots', hint: `${shotSets.length} app${shotSets.length === 1 ? '' : 's'}`, href: withSection(INSPIRATIONS_ROUTES.screenshots), kind: 'screens' });
    for (const entry of shotSets) if (!rest || entry.app.name.toLowerCase().includes(rest)) push(shotOf(entry));
  }

  for (const app of apps) {
    if (!q || app.name.toLowerCase().includes(q)) {
      // The platform it is found on, in place of a plain "App": "Web App · AI · 33 screens".
      const platform = app.platforms.find(inScope) ?? app.platforms[0];
      const count = countsOn(app, platform ? [platform] : scope).screens;
      push({
        label: app.name,
        // A site counts pages: "Site · Education · 9 pages".
        hint: `${platform ? PLATFORM_ONE[platform] : 'App'} · ${INDUSTRY_LABEL[app.industry] ?? app.industry} · ${count} ${platform === 'site' ? (count === 1 ? 'page' : 'pages') : 'screens'}`,
        href: INSPIRATIONS_ROUTES.app(app, platform),
        iconSrc: inspirationsApi.mediaUrl(app.logo) ?? undefined,
      });
      const shots = q ? shotSets.find((entry) => entry.app === app) : undefined;
      if (shots) push(shotOf(shots));
    }
  }

  // Sites: their page types and section types, each with how many there are, opening every site's of that type.
  if (sitesOnly) {
    const [pages, sections] = await Promise.all([inspirationsApi.listSiteScreens('page', '', 1000), inspirationsApi.listSiteScreens('section', '', 1000)]);
    const tally = (list: typeof pages, of: (s: (typeof pages)[number]) => string | null | undefined) => {
      const counts = new Map<string, number>();
      for (const s of list) { const t = of(s); if (t) counts.set(t, (counts.get(t) ?? 0) + 1); }
      return [...counts.entries()].sort((a, b) => b[1] - a[1]);
    };
    for (const [type, count] of tally(pages, (s) => s.site?.pageType)) {
      if (type === 'other') continue;
      const label = type === 'landing' ? 'Home' : pageTypeLabel(type).replace(/ Page$/, '');
      if (says(label, type)) push({ label: `${label} pages`, hint: `Site pages · ${count}`, href: `${INSPIRATIONS_ROUTES.sites}?platform=web&type=${encodeURIComponent(type)}`, kind: 'screens' });
    }
    for (const [type, count] of tally(sections, (s) => s.site?.sectionType)) {
      const label = type === 'nav-menu' ? 'Menu' : sectionTypeLabel(type);
      if (says(label, type) || (type === 'nav-menu' && 'navigation menus'.includes(q))) push({ label: `${label} sections`, hint: `Site sections · ${count}`, href: `${INSPIRATIONS_ROUTES.sites}?platform=web&tab=sections&type=${encodeURIComponent(type)}`, kind: 'elements' });
    }
  }

  for (const type of sitesOnly ? [] : meta.taxonomy.screenTypes) {
    if (typesHere && !typesHere.has(type)) continue;
    const label = screenTypeLabel(type);
    if (says(label, type)) {
      push({ label: `${label} screens`, hint: 'Screen type', href: withSection(`${INSPIRATIONS_ROUTES.screens}?type=${type}`), kind: 'screens' });
    }
  }

  for (const industry of meta.taxonomy.industries) {
    if (scoped && !apps.some((app) => app.industry === industry)) continue;
    const label = INDUSTRY_LABEL[industry as Industry] ?? industry;
    if (says(label, industry)) {
      push({ label: `${label} ${sitesOnly ? 'sites' : 'apps'}`, hint: 'Industry', href: listOf(`industry=${industry}`), kind: 'categories' });
    }
  }

  for (const pattern of sitesOnly ? [] : patterns) {
    if (scoped && !pattern.screenIds.some((id) => { const platform = platformOfId(id); return platform !== null && inScope(platform); })) continue;
    if (says(pattern.name)) {
      push({
        label: pattern.name,
        hint: `Pattern · ${pattern.category}`,
        href: withSection(INSPIRATIONS_ROUTES.pattern(pattern)),
        kind: 'elements',
      });
    }
  }

  return out.slice(0, limit);
}
