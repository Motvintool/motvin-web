import type { LibraryItem } from '@/lib/api/normalize';
import { normalizeItems } from '@/lib/api/normalize';
import type { Collection, RawItem, Stats } from '@/lib/api/types';
import { CATEGORY_CONFIG, styleLabel } from '@/lib/config/categories';
import { DEFAULT_EDITOR, renderEditorSvg, resolveInlineSvg } from '@/lib/render/editor';
import { isColorStyle } from '@/lib/render/svg';
import { inkOf, type Library, type PlacedItem, type Prefs } from '../shared';
import { getJson } from './api';

/**
 * The three libraries, as motvin.com/icons, /logos and /illustrations show them: the same public API
 * (/api/{library}/stats and /search) and the website's own normaliser and renderer (src/lib in motvin-web), so an
 * item looks the same in this panel, on the canvas and on the website: colour styles keep their palette, fill-drawn
 * sets are never given a stroke, solid logos are repainted and colour logos are not.
 */

export type { LibraryItem };

export interface LibraryMeta {
  total: number;
  styles: { value: string; label: string; count: number }[];
  categories: { value: string; count: number }[];
  sets: { value: string; label: string; count: number }[];
  collections: Collection[];
}

const metas = new Map<Library, Promise<LibraryMeta>>();

/** A library's totals and its filter values (styles, categories, sets), each with how many items it has. */
export function libraryMeta(library: Library): Promise<LibraryMeta> {
  let meta = metas.get(library);
  if (!meta) {
    meta = getJson<Stats>(`/api/${library}/stats`).then((stats) => {
      const config = CATEGORY_CONFIG[library];
      const collections = (stats.collections ?? []).filter((c) => String(c.id).toLowerCase() !== 'ira');
      const byStyle = stats.byStyle ?? {};
      return {
        total: typeof stats.total === 'number' ? stats.total : collections.reduce((sum, c) => sum + (c.total ?? 0), 0),
        styles: config.styles.filter((style) => byStyle[style]).map((style) => ({ value: style, label: styleLabel(config, style), count: byStyle[style] })),
        categories: Object.entries(stats.byCategory ?? {})
          .filter(([, count]) => count > 0)
          .map(([value, count]) => ({ value, count })),
        sets: [...collections].sort((a, b) => (b.total ?? 0) - (a.total ?? 0)).map((c) => ({ value: c.id, label: c.name || c.id, count: c.total ?? 0 })),
        collections,
      };
    });
    meta.catch(() => metas.delete(library));
    metas.set(library, meta);
  }
  return meta;
}

export interface Query {
  q: string;
  style?: string;
  category?: string;
  set?: string;
}

export const PAGE_SIZE = 60;

/** One page of results, normalised as the website does. */
export async function searchLibrary(library: Library, query: Query, offset: number): Promise<{ items: LibraryItem[]; total: number }> {
  const params = new URLSearchParams({ q: query.q, limit: String(PAGE_SIZE), offset: String(offset) });
  if (query.style) params.set('style', query.style);
  if (query.category) params.set('category', query.category);
  if (query.set) params.set('collection', query.set);
  const [result, meta] = await Promise.all([
    getJson<{ results: RawItem[]; total: number }>(`/api/${library}/search?${params}`),
    libraryMeta(library).catch(() => null),
  ]);
  const items = normalizeItems(result.results ?? [], library, meta?.collections ?? []);
  // The backend serves every illustration inline (motvin-backend/scripts/inline-illustration-svgs.js). Should an
  // item still come as a link only (a collection imported later, say), this tries to fetch it with the page, as
  // motvin.com does before copying. Its host must then be added to manifest.json's allowedDomains, or Figma blocks
  // the fetch and the item draws blank: run that script for the new collection instead.
  await Promise.all(items.filter((item) => !item.svg && item.imageUrl).map(inlineFile));
  return { items, total: result.total ?? 0 };
}

/**
 * Fetches a link-only item's SVG file and keeps just its drawing, framed by the file's own viewBox. The whole file
 * nested in the renderer's frame kept its own size (often in mm), so it drew zoomed in and cropped. Editor leftovers
 * (Inkscape's and Sodipodi's tags and attributes) are dropped: Figma's SVG import can choke on their prefixes.
 */
async function inlineFile(item: LibraryItem) {
  await resolveInlineSvg(item);
  if (!item.svg) return;
  const root = new DOMParser().parseFromString(item.svg, 'image/svg+xml').documentElement;
  if (root.nodeName !== 'svg') {
    item.svg = '';
    return;
  }
  const viewBox = root.getAttribute('viewBox') || `0 0 ${parseFloat(root.getAttribute('width') || '') || 24} ${parseFloat(root.getAttribute('height') || '') || 24}`;
  for (const element of Array.from(root.querySelectorAll('*'))) {
    if (element.prefix || element.nodeName === 'metadata' || element.nodeName === 'title') {
      element.remove();
      continue;
    }
    for (const attribute of Array.from(element.attributes)) {
      if (attribute.name === 'xlink:href') {
        element.setAttribute('href', attribute.value);
        element.removeAttribute(attribute.name);
      } else if (attribute.name.includes(':')) element.removeAttribute(attribute.name);
    }
  }
  const serializer = new XMLSerializer();
  item.svg = Array.from(root.childNodes)
    .map((node) => (node.nodeType === Node.ELEMENT_NODE ? serializer.serializeToString(node) : ''))
    .join('')
    .replace(/\sxmlns(:\w+)?="[^"]*"/g, '');
  item.viewBox = viewBox;
}

/** Whether the chosen colour applies: not to colour styles (3D, colour logos and illustrations), which keep theirs. */
export const recolorable = (item: LibraryItem) => !isColorStyle(item.style);
/** Whether the stroke weight applies: line icons only. */
export const strokable = (library: Library, item: LibraryItem) => library === 'icons' && item.isEditableStroke && item.style !== 'solid';

/** The item's finished SVG, at the given size, in the chosen colour and stroke: exactly what the website renders. */
export function renderItem(library: Library, item: LibraryItem, look: Pick<Prefs, 'color' | 'stroke'>, size: number): string {
  return renderEditorSvg(item, { ...DEFAULT_EDITOR, size, stroke: look.stroke, color: look.color, fillColor: look.color }, size, library);
}

/**
 * For the canvas: Figma's SVG import does not resolve `currentColor`, so the colour is written in (the logo
 * renderer sets it with a `color` attribute and paints with currentColor).
 */
export function canvasSvg(svg: string, fallback: string): string {
  const ink = /<svg[^>]*\scolor="([^"]+)"/.exec(svg)?.[1] ?? fallback;
  return svg.replace(/currentColor/g, ink);
}

/** What the canvas needs to add the item: its SVG at the add size, its name, and what it is. */
export function placedItem(library: Library, item: LibraryItem, prefs: Prefs): PlacedItem {
  return {
    svg: canvasSvg(renderItem(library, item, { color: inkOf(prefs.color), stroke: prefs.stroke }, prefs.sizes[library]), inkOf(prefs.color)),
    name: item.name.replace(/[-_]+/g, ' '),
    library,
    id: item.id,
    source: item.source,
    style: item.style,
  };
}

export const prettyName = (name: string) => name.replace(/[-_]+/g, ' ');
