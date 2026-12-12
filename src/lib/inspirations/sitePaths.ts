/** The folders of a page's address ("https://whop.com/network/pricing/" → ["network", "pricing"]). */
export const sitePathOf = (url: string | null | undefined) => {
  try {
    return new URL(url ?? '').pathname.split('/').filter(Boolean);
  } catch {
    return [];
  }
};

/** How many leading folders two addresses share. */
export const commonFolders = (a: string[], b: string[]) => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n += 1;
  return n;
};

/**
 * Pages of a site, those in the same part of it as `url` first — the most leading folders of the address in common —
 * then in their own order (Whop's Network, /network/, comes to its Pricing, /network/pricing/, before Home).
 */
export function nearestFirst<T>(url: string | null | undefined, pages: T[], urlOf: (p: T) => string | null | undefined): T[] {
  const here = sitePathOf(url);
  return pages
    .map((p, i) => ({ p, i, n: commonFolders(here, sitePathOf(urlOf(p))) }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.p);
}
