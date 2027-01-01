import type { NextConfig } from 'next';

/**
 * Route map for this app — folder paths never appear in the URL bar:
 *
 *   /              — landing page (src/app/page.tsx re-exports
 *                    src/app/landing/page.tsx)
 *   /icons         — library (rewritten internally to
 *                    src/app/motvin-library/[category]/page.tsx)
 *   /logos         — same, → /motvin-library/logos
 *   /illustrations — same, → /motvin-library/illustrations
 *   /login /signup — React auth pages (already at root)
 *   /404           — React 404 page (src/app/404/page.tsx)
 *
 * Visitors who deep-link to a folder path (/landing, /motvin-library/icons)
 * or a legacy alias (/icon, /iconstore) are 308-redirected to the short URL,
 * so the app keeps ONE canonical URL per page.
 *
 * Any other legacy pages (/files, /about-me, …) are still owned by the
 * original static site. LEGACY_ORIGIN, when set, proxies those through so this
 * app can own the whole domain during a phased cutover.
 */
const LEGACY_ORIGIN = process.env.LEGACY_ORIGIN?.replace(/\/+$/, '');

/** Static-site paths this app doesn't serve locally yet. */
const LEGACY_PATHS = [
  'files',
  'about-me',
  'my-post',
  'my-post-detail',
  'saved-templates',
  'discover-templates',
  'filter-template',
  'mobile-template',
  'web-template',
  'product-detail',
];

/**
 * The old static site's addresses, which Google and old shares still link to.
 * Without LEGACY_ORIGIN that site isn't served, so each one goes (permanently,
 * so search results update) to the closest page here: its own page where there
 * is one ("about-me.html" → /about), else home — its tools are no longer
 * online. With LEGACY_ORIGIN set, the rewrites below serve them instead.
 */
const OLD_SITE_REDIRECTS = LEGACY_ORIGIN
  ? []
  : [
      // The Sites pages' first address.
      { source: '/inspirations/website-pages', destination: '/inspirations/sites?platform=web', permanent: true },
      { source: '/index.html', destination: '/', permanent: true },
      { source: '/about-me', destination: '/about', permanent: true },
      { source: '/about-me.html', destination: '/about', permanent: true },
      { source: '/:page(about|privacy|terms|copyrights|updates|login|signup|icons|logos|illustrations).html', destination: '/:page', permanent: true },
      { source: '/:page(icon|iconstore|iconstores).html', destination: '/icons', permanent: true },
      ...LEGACY_PATHS.flatMap((path) => [
        { source: `/${path}`, destination: '/', permanent: true },
        { source: `/${path}.html`, destination: '/', permanent: true },
        { source: `/${path}/:rest*`, destination: '/', permanent: true },
      ]),
      { source: '/:dir(MOTVIN|motvin|Motvin)', destination: '/', permanent: true },
      { source: '/:dir(MOTVIN|motvin|Motvin)/:rest*', destination: '/', permanent: true },
    ];

/**
 * www.motvin.com reaches this app too; without a redirect search engines see two copies of every page. Every
 * www address goes (permanently, path and query kept) to the same page on the site's own address.
 */
const SITE_URL = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'https://motvin.com');
const WWW_REDIRECTS = SITE_URL.hostname.startsWith('www.')
  ? []
  : [
      {
        source: '/:path*',
        has: [{ type: 'host' as const, value: `www.${SITE_URL.hostname}`.replace(/\./g, '\\.') }],
        destination: `${SITE_URL.origin}/:path*`,
        permanent: true,
      },
    ];

/** Short URL ↔ folder path pairs — one place to add a new category. */
const LIBRARY_REWRITES = [
  { short: '/icons', folder: '/motvin-library/icons' },
  // Icons Studio sits beside the library; it outranks [category] because it's a fixed folder name.
  { short: '/icons/studio', folder: '/motvin-library/studio' },
  { short: '/logos', folder: '/motvin-library/logos' },
  { short: '/illustrations', folder: '/motvin-library/illustrations' },
];

/**
 * Library pictures (screenshots, app logos) come from the Inspirations API.
 * Next's image optimizer resizes them to the size they're shown at, so the
 * landing page doesn't download full-resolution screenshots.
 */
const API_IMAGE_PATTERNS: NonNullable<NonNullable<NextConfig['images']>['remotePatterns']> = [
  { protocol: 'https', hostname: 'api.motvin.com', pathname: '/api/inspirations/**' },
  { protocol: 'http', hostname: 'localhost', port: '3000', pathname: '/api/inspirations/**' },
];
const configuredApi = process.env.NEXT_PUBLIC_API_BASE_URL;
if (configuredApi) {
  const url = new URL(configuredApi);
  API_IMAGE_PATTERNS.push({
    protocol: url.protocol.replace(':', '') as 'http' | 'https',
    hostname: url.hostname,
    port: url.port,
    pathname: '/api/inspirations/**',
  });
}

/** The API URL points at this machine (.env.local's localhost:3000). Unset means the live API, never local. */
const LOCAL_API = Boolean(configuredApi) && ['localhost', '127.0.0.1'].includes(new URL(configuredApi as string).hostname);

/**
 * Security headers on every response. Kept to ones that can't break the
 * site: no Content-Security-Policy (Google sign-in, Firebase and the API's
 * images would each need allow-listing first) and no Cross-Origin-Opener-
 * Policy (it would cut off the Google sign-in popup from this page).
 */
const SECURITY_HEADERS = [
  // No other site may show these pages in a frame (clickjacking); the site
  // itself never frames its own pages either.
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  // Files are only ever treated as the type the server says they are.
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Other sites see where a visitor came from (the origin), not the full URL.
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // No Permissions-Policy: camera, microphone and location are left to the
  // browser's own per-site prompts, for features that will use them.
];

/**
 * The library's "Edit in Studio" button and shared icon links open the new Studio (its own app, motvin-studio, at
 * motvin.com/studio), query string included. Temporary (307), so browsers don't hold on to it if Studio ever has to go
 * back. Only in a live build: in development the two apps are on different ports and can't hand a drawing over.
 */
const STUDIO_REDIRECTS =
  process.env.NODE_ENV === 'production'
    ? ['/icons/studio', '/motvin-library/studio'].map((source) => ({ source, destination: '/studio/open', permanent: false }))
    : [];

const nextConfig: NextConfig = {
  // NEXT_DIST_DIR lets a check build write somewhere else (NEXT_DIST_DIR=.next-build next build), so a
  // dev server running from .next keeps its files — building over them broke its fonts once.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // paper.js (the Studio's boolean shapes) runs only in the browser; its Node build reaches for jsdom, so the
  // server leaves it unbundled instead of trying to resolve that.
  serverExternalPackages: ['paper'],
  // A self-contained server in .next/standalone (only the files it needs), which the Dockerfile runs.
  output: 'standalone',
  // Off by default in production already; stated so it stays off — browser
  // source maps would publish the original source to every visitor.
  productionBrowserSourceMaps: false,
  // Don't announce the framework in an X-Powered-By header.
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
  images: {
    remotePatterns: API_IMAGE_PATTERNS,
    // The local API runs on localhost, which Next blocks by default (to stop
    // the optimizer reaching into private networks). Allowed in development,
    // and for a local build (`next start`) whose API URL is localhost. The live
    // site's API is a public host, so this stays off there.
    dangerouslyAllowLocalIP: process.env.NODE_ENV !== 'production' || LOCAL_API,
  },
  async redirects() {
    return [
      // First: a www address leaves www before any other rule runs.
      ...WWW_REDIRECTS,
      ...STUDIO_REDIRECTS,
      // Canonicalise every folder-path URL back to the short form so the
      // browser bar never shows /motvin-library/… or /landing even if someone
      // deep-links to one.
      ...LIBRARY_REWRITES.map(({ short, folder }) => ({
        source: folder,
        destination: short,
        permanent: true,
      })),
      { source: '/landing', destination: '/', permanent: true },
      // Legacy aliases from the original static site.
      { source: '/icon', destination: '/icons', permanent: true },
      { source: '/iconstore', destination: '/icons', permanent: true },
      { source: '/iconstores', destination: '/icons', permanent: true },
      // The updates feed used to live at /release-notes; preserve any shared
      // links by 308-redirecting to the new canonical /updates URL.
      { source: '/release-notes', destination: '/updates', permanent: true },
      { source: '/release-notes/:rest*', destination: '/updates/:rest*', permanent: true },
      // /inspirations/saved (the flat "everything bookmarked" list) and
      // /inspirations/collections (organized boards) used to be two separate
      // routes for one feature — confusing as two competing destinations.
      // They're merged into /inspirations/collections (?type=all for the
      // flat list); any surviving link to the old URL lands there, with its
      // query string (e.g. ?collection=id) carried over automatically.
      { source: '/inspirations/saved', destination: '/inspirations/collections', permanent: true },
      // The old one-pattern page is gone: patterns are browsed on the
      // Patterns page. A surviving link or bookmark opens that one pattern there.
      { source: '/inspirations/pattern/:slug', destination: '/inspirations/patterns?pattern=:slug', permanent: true },
      { source: '/inspirations/pattern/:slug*', destination: '/inspirations/patterns', permanent: true },
      ...OLD_SITE_REDIRECTS,
    ];
  },

  async rewrites() {
    // beforeFiles: the short library URLs rewrite to the real page location
    // BEFORE Next checks the public/ folder or the app router, so /icons
    // is served by src/app/motvin-library/[category]/page.tsx while the URL
    // bar stays "/icons".
    const libraryRewrites = LIBRARY_REWRITES.map(({ short, folder }) => ({
      source: short,
      destination: folder,
    }));

    if (!LEGACY_ORIGIN) {
      return { beforeFiles: libraryRewrites, afterFiles: [], fallback: [] };
    }
    return {
      beforeFiles: libraryRewrites,
      afterFiles: [
        ...LEGACY_PATHS.flatMap((path) => [
          { source: `/${path}`, destination: `${LEGACY_ORIGIN}/${path}` },
          { source: `/${path}/:rest*`, destination: `${LEGACY_ORIGIN}/${path}/:rest*` },
        ]),
        { source: '/MOTVIN/:rest*', destination: `${LEGACY_ORIGIN}/MOTVIN/:rest*` },
        { source: '/motvin/:rest*', destination: `${LEGACY_ORIGIN}/MOTVIN/:rest*` },
        // /updates is now served locally by src/app/updates/, so it is no
        // longer proxied to the legacy site. /update and /releasenote(s) stay
        // as aliases in case anyone still deep-links to them.
        { source: '/update', destination: '/updates' },
        { source: '/releasenote', destination: '/updates' },
        { source: '/releasenotes', destination: '/updates' },
      ],
      fallback: [],
    };
  },
};

export default nextConfig;
