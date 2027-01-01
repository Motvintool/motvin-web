/**
 * The web font list for Motvin Studio's font picker (server side; Studio is its own app, motvin-studio): Fontsource's catalogue of Google Fonts and other
 * open-licence fonts (OFL, Apache, UFL, MIT…, all free for logos), fetched once a day and handed out a page at a time
 * through /api/fonts. The files themselves load from Fontsource's CDN.
 */

export type WebFont = {
  id: string;
  family: string;
  weights: number[];
  styles: string[];
  subset: string;
  variable: boolean;
  category: string;
  google: boolean;
};

export type FontFilter = 'all' | 'popular' | 'google' | 'variable';

/** Fonts people reach for most, in order, for the Popular fonts list. */
export const POPULAR_FONTS = [
  'inter',
  'roboto',
  'open-sans',
  'montserrat',
  'poppins',
  'lato',
  'oswald',
  'raleway',
  'nunito',
  'playfair-display',
  'merriweather',
  'rubik',
  'work-sans',
  'dm-sans',
  'manrope',
  'space-grotesk',
  'bebas-neue',
  'archivo',
  'outfit',
  'plus-jakarta-sans',
  'lora',
  'source-sans-3',
  'noto-sans',
  'pt-sans',
  'fira-sans',
  'barlow',
  'josefin-sans',
  'quicksand',
  'kanit',
  'mulish',
  'sora',
  'urbanist',
  'libre-baskerville',
  'cormorant-garamond',
  'anton',
  'pacifico',
  'lobster',
  'dancing-script',
  'caveat',
  'abril-fatface',
  'syne',
  'figtree',
  'lexend',
  'ibm-plex-sans',
  'space-mono',
  'righteous',
];

const SOURCE = 'https://api.fontsource.org/v1/fonts';
const FREE = /^(ofl|apache|ufl|mit|cc0|unlicense)/i;

type Raw = {
  id: string;
  family: string;
  weights: number[];
  styles: string[];
  defSubset: string;
  variable: boolean;
  category: string;
  license: string;
  type: string;
};

let cache: { at: number; list: WebFont[] } | null = null;

async function catalogue(): Promise<WebFont[]> {
  if (cache && Date.now() - cache.at < 86_400_000) return cache.list;
  const res = await fetch(SOURCE, { next: { revalidate: 86400 } });
  if (!res.ok) {
    if (cache) return cache.list;
    throw new Error(`Font list ${res.status}`);
  }
  const raw = (await res.json()) as Raw[];
  const list = raw
    .filter((f) => FREE.test(f.license ?? '') && f.weights?.length && f.styles?.length)
    .map((f) => ({
      id: f.id,
      family: f.family,
      weights: [...f.weights].sort((a, b) => a - b),
      styles: [...f.styles].sort((a, b) => (a === 'normal' ? -1 : b === 'normal' ? 1 : 0)),
      subset: f.defSubset || 'latin',
      variable: !!f.variable,
      category: f.category,
      google: f.type === 'google',
    }))
    .sort((a, b) => a.family.localeCompare(b.family));
  cache = { at: Date.now(), list };
  return list;
}

/** One page of fonts: matching the search, from one list (all, popular, Google, variable). */
export async function pageWebFonts(q: string, filter: FontFilter, offset: number, limit: number): Promise<{ items: WebFont[]; total: number }> {
  const all = await catalogue();
  let list = all;
  if (filter === 'popular') {
    const byId = new Map(all.map((f) => [f.id, f]));
    list = POPULAR_FONTS.map((id) => byId.get(id)).filter((f): f is WebFont => !!f);
  } else if (filter === 'google') list = all.filter((f) => f.google);
  else if (filter === 'variable') list = all.filter((f) => f.variable);
  const needle = q.trim().toLowerCase();
  if (needle) {
    const hits = list.filter((f) => f.family.toLowerCase().includes(needle));
    // Names starting with the search come first, like Figma's.
    list = [...hits.filter((f) => f.family.toLowerCase().startsWith(needle)), ...hits.filter((f) => !f.family.toLowerCase().startsWith(needle))];
  }
  return { items: list.slice(offset, offset + limit), total: list.length };
}

/** Fonts asked for by id (the ones a file uses), in one go. */
export async function webFontsByIds(ids: string[]): Promise<WebFont[]> {
  const want = new Set(ids);
  return (await catalogue()).filter((f) => want.has(f.id));
}
