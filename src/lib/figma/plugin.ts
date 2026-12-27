/**
 * Motvin's Figma plugins, as the website lists and links to them (/plugins, the nav, the footer). Each lives in
 * motvin-web/Plugins/<name>, its id the same as that folder's manifest.json.
 *
 * To add a plugin: add an entry to FIGMA_PLUGINS (it gets a card on /plugins and a place in its FAQ), give it a
 * cover in public/ASSET/plugins, and, if it needs one, a section of its own in PluginsLanding. Set `status` to
 * 'live' once Figma approves it: until then its card says it is in review instead of linking to a page only its
 * author can see.
 */
export type FigmaPlugin = {
  /** Used for anchors on /plugins (#plg-<slug>) and React keys. */
  slug: string;
  name: string;
  /** One line, under the name. */
  tagline: string;
  /** Short facts shown as chips on the card. */
  highlights: string[];
  /** The Figma Community page. */
  url: string;
  status: 'live' | 'review';
  /** A 1920×1080 cover (the plugin's Community cover); also the promo video's poster. */
  cover: string;
  /** The plugin's promo film (its Community video), 1280×720 for the web: plays in its card on /plugins. */
  video?: string;
};

export const FIGMA_PLUGINS: FigmaPlugin[] = [
  {
    slug: 'inspiration',
    name: 'Motvin — Inspiration',
    tagline: 'Real app screens and flows, right on your canvas.',
    highlights: ['iOS, Web Apps & Webs', 'Whole flows', 'Copy from motvin.com'],
    url: 'https://www.figma.com/community/plugin/1708505572271876152/motvin-inspiration',
    status: 'live', // approved 2026-12-16
    cover: '/ASSET/plugins/inspiration-cover.png',
    video: '/ASSET/plugins/inspiration-promo.mp4',
  },
  {
    slug: 'icons',
    name: 'Motvin — Icons, Illustrations & Logos',
    tagline: 'Every icon, brand logo and illustration, as clean vectors.',
    highlights: ['390,000+ icons', '10,000+ logos', '600+ illustrations'],
    url: 'https://www.figma.com/community/plugin/1709218576743080298',
    status: 'live', // approved 2026-12-27
    cover: '/ASSET/plugins/icons-cover.png',
    video: '/ASSET/plugins/icons-promo.mp4',
  },
];

/** The first plugin, kept for places that link to "the" plugin. */
export const FIGMA_PLUGIN_NAME = FIGMA_PLUGINS[0].name;
export const FIGMA_PLUGIN_URL = FIGMA_PLUGINS[0].url;
