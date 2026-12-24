'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { LibraryApiClient } from '@/lib/api/client';
import { loadItems } from '@/lib/api/load';
import type { LibraryItem } from '@/lib/api/normalize';
import type { CategoryConfig } from '@/lib/config/categories';
import { renderForCategory } from '@/lib/render';
import { OPEN_LIBRARY_BUDDY_EVENT } from './LibraryBuddy';

/**
 * The card above the grid (after Flowbase's): a short pitch for Motvin Buddy
 * on the left, a tilted stack of this page's own items on the right. It shows
 * on the plain first page only and stays closed once dismissed.
 */

const DISMISS_KEY = 'mi_promo_buddy_closed';

function readClosed() {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

function subscribeStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

// A thing to ask for that Buddy answers well, per library.
/** A search whose results make the best-known tiles for a page (one page of it). */
const TILE_QUERY: Partial<Record<string, string>> = { logos: 'google' };

const EXAMPLE: Record<string, string> = {
  icons: 'arrows for navigation',
  logos: 'payment logos',
  illustrations: 'people working',
};

type Props = {
  config: CategoryConfig;
  items: LibraryItem[];
  total: number;
  globals: { size: number; stroke: number; color: string };
};

export function LibraryPromo({ config, items, total, globals }: Props) {
  // Tiles from a recognisable search (Google on Logos) on a client of their own,
  // so this request never cancels the grid's search; the page's items until then.
  const [featured, setFeatured] = useState<LibraryItem[]>([]);
  const tileQuery = TILE_QUERY[config.slug];
  useEffect(() => {
    if (!tileQuery) return;
    let live = true;
    loadItems({
      category: config.slug,
      query: tileQuery,
      page: 1,
      sources: [],
      styles: [],
      categories: [],
      licenses: [],
      client: new LibraryApiClient(config.slug),
      noRetry: true,
    })
      .then((r) => live && setFeatured(r.items))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [config.slug, tileQuery]);

  // The server renders it open (most visitors haven't closed it), so the grid
  // doesn't jump down after load; a visitor who closed it sees it go at hydration.
  const storedClosed = useSyncExternalStore(subscribeStorage, readClosed, () => false);
  const [closedNow, setClosedNow] = useState(false);
  if (storedClosed || closedNow) return null;

  const close = () => {
    setClosedNow(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* storage blocked: it stays closed until reload */
    }
  };

  const tiles = (featured.length >= 8 ? featured : items).slice(0, 8);
  const rounded = total >= 1000 ? `${Math.floor(total / 1000).toLocaleString()}K+` : `${total}`;

  return (
    <section className="mi-promo" aria-label="Motvin Buddy">
      <div className="mi-promo-copy">
        <h2 className="mi-promo-title">Describe it. Buddy finds it.</h2>
        <p className="mi-promo-text">
          Ask in your own words, like “{EXAMPLE[config.slug] ?? 'what you need'}”, and Buddy picks the
          best matches from {total > 0 ? rounded : 'all'} {config.nounPlural}.
        </p>
        <div className="mi-promo-actions">
          <button
            type="button"
            className="mi-promo-cta"
            onClick={() => window.dispatchEvent(new Event(OPEN_LIBRARY_BUDDY_EVENT))}
          >
            {/* Magic wand: the body, a lit tip set apart, and three soft four-point sparkles. */}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path d="M3.5 20.5 11.8 12.2" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M14 10 15.4 8.6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M18.5 1.9c.4 2.1 1.5 3.2 3.6 3.6-2.1.4-3.2 1.5-3.6 3.6-.4-2.1-1.5-3.2-3.6-3.6 2.1-.4 3.2-1.5 3.6-3.6z" fill="currentColor" />
              <path d="M8.6 2.4c.23 1.2.85 1.82 2.05 2.05-1.2.23-1.82.85-2.05 2.05-.23-1.2-.85-1.82-2.05-2.05 1.2-.23 1.82-.85 2.05-2.05z" fill="currentColor" />
              <path d="M20 12.4c.18.95.67 1.44 1.62 1.62-.95.18-1.44.67-1.62 1.62-.18-.95-.67-1.44-1.62-1.62.95-.18 1.44-.67 1.62-1.62z" fill="currentColor" />
            </svg>
            {/* Tiny sparkles drifting up through the button, on a loop. */}
            <span className="mi-promo-cta-sparkles" aria-hidden>
              {Array.from({ length: 9 }, (_, i) => (
                <i key={i} />
              ))}
            </span>
            Ask Buddy
          </button>
        </div>
      </div>

      {tiles.length > 0 && (
        <div className="mi-promo-art" aria-hidden="true">
          <div className="mi-promo-orb" />
          <div className="mi-promo-stack">
            {tiles.map((item) => (
              <div className="mi-promo-tile" key={item.id}>
                <div
                  className="mi-promo-tile-art"
                  dangerouslySetInnerHTML={{
                    __html: renderForCategory(config.slug, item, { ...globals, size: config.slug === 'icons' ? 28 : 44 }),
                  }}
                />
                <span>{item.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <button type="button" className="mi-promo-close" aria-label="Close" title="Close" onClick={close}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </section>
  );
}
