/**
 * Web fonts for logo type (client side), like Figma's font list: the list comes a page at a time from /api/fonts
 * (Fontsource's open-licence fonts, see fontCatalog.ts), and each font's files load from Fontsource's CDN — a .ttf to
 * draw the words as paths, a small .woff2 to show the font's name in its own face in the list.
 *
 * A picked web font is kept in the text's notes as `fs:<id>:<subset>:<weight>:<style>`, e.g. `fs:inter:latin:700:normal`.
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
export type WebFontRef = { id: string; subset: string; weight: number; style: string };

const CDN = 'https://cdn.jsdelivr.net/fontsource/fonts';

export const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin',
  200: 'ExtraLight',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'SemiBold',
  700: 'Bold',
  800: 'ExtraBold',
  900: 'Black',
};

/** A weight and style as Figma names them: "Regular", "Bold Italic". */
export function styleName(weight: number, style: string): string {
  const w = WEIGHT_NAMES[weight] ?? String(weight);
  if (style !== 'italic') return w;
  return weight === 400 ? 'Italic' : `${w} Italic`;
}

export const isWebFont = (id: string) => id.startsWith('fs:');

export function parseWebFont(id: string): WebFontRef | null {
  const m = /^fs:([a-z0-9-]{1,80}):([a-z0-9-]{1,40}):(\d{3}):(normal|italic)$/.exec(id);
  return m ? { id: m[1], subset: m[2], weight: Number(m[3]), style: m[4] } : null;
}

export const webFontId = (f: Pick<WebFont, 'id' | 'subset'>, weight: number, style: string) => `fs:${f.id}:${f.subset}:${weight}:${style}`;

/** The weight and style a newly picked family starts on: Regular if it has it, else the nearest. */
export function defaultStyle(f: WebFont, near = 400, style = 'normal'): { weight: number; style: string } {
  const weight = [...f.weights].sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0] ?? 400;
  return { weight, style: f.styles.includes(style) ? style : (f.styles[0] ?? 'normal') };
}

/** The .ttf the words are drawn from. */
export function webFontFile(r: WebFontRef): string {
  return `${CDN}/${r.id}@latest/${r.subset}-${r.weight}-${r.style}.ttf`;
}

/** A family's name from its id, until the list says ("open-sans" → "Open Sans"). */
export const familyGuess = (id: string) => id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** One page of the font list. */
export async function pageFonts(q: string, filter: FontFilter, offset: number, limit = 60): Promise<{ items: WebFont[]; total: number }> {
  const p = new URLSearchParams({ q, filter, offset: String(offset), limit: String(limit) });
  const res = await fetch(`/api/fonts?${p}`);
  if (!res.ok) throw new Error('Fonts are not available right now');
  return res.json();
}

const known = new Map<string, WebFont>();

/** Families asked for by id, in one request (cached after). */
export async function fontsByIds(ids: string[]): Promise<WebFont[]> {
  const missing = [...new Set(ids)].filter((id) => !known.has(id));
  if (missing.length) {
    const res = await fetch(`/api/fonts?ids=${encodeURIComponent(missing.slice(0, 50).join(','))}`);
    if (res.ok) for (const f of ((await res.json()) as { items: WebFont[] }).items) known.set(f.id, f);
  }
  return ids.map((id) => known.get(id)).filter((f): f is WebFont => !!f);
}

/** Remembers families the list has shown, so picking one needs no second request. */
export const rememberFonts = (list: WebFont[]) => list.forEach((f) => known.set(f.id, f));
export const knownFont = (id: string) => known.get(id) ?? null;

const previews = new Map<string, Promise<string>>();

/** A CSS family showing the font's name in its own face in the list (one small .woff2, loaded when shown). */
export function previewFamily(f: WebFont): Promise<string> {
  let p = previews.get(f.id);
  if (!p) {
    const { weight, style } = defaultStyle(f);
    const family = `mvs-prev-${f.id}`;
    const face = new FontFace(family, `url(${CDN}/${f.id}@latest/${f.subset}-${weight}-${style}.woff2)`, { weight: String(weight), style });
    p = face.load().then((loadedFace) => {
      document.fonts.add(loadedFace);
      return family;
    });
    previews.set(f.id, p);
    p.catch(() => previews.delete(f.id));
  }
  return p;
}
