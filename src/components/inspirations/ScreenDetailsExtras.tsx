'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import { extractPalette, isLightColor, readCachedPalette, writeCachedPalette, type PaletteColor } from '@/lib/inspirations/palette';
import { screenTypeLabel } from '@/lib/inspirations/taxonomy';
import { isDesktopPlatform, type App, type Screen } from '@/lib/inspirations/types';
import { AppLogo } from './AppLogo';
import { useToast } from './Toast';
import { useAsync } from './useAsync';
import { useAppsByIds } from './useAppsByIds';

/** How many other apps the compare shortcut offers. */
const COMPARE_PICKS = 3;

/** Bar widths for the loading pills: they wrap two and one, as the loaded ones do. */
const COMPARE_SKELETON_WIDTHS = [58, 46, 48];

/**
 * This one screenshot's colours, worked out like the app's palette
 * (palette.ts) and cached per screen. `null` while being worked out, `[]`
 * when there was nothing to read.
 */
function useScreenPalette(screen: Screen): PaletteColor[] | null {
  const key = `motvin:palette:v4:screen:${screen.id}`;
  const [state, setState] = useState<{ key: string; colors: PaletteColor[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cached = readCachedPalette(key);
    if (cached) {
      // Deferred, so the effect never sets state synchronously.
      const timer = window.setTimeout(() => !cancelled && setState({ key, colors: cached }), 0);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }
    const src = inspirationsApi.mediaUrl(screen.url);
    if (!src) {
      const timer = window.setTimeout(() => !cancelled && setState({ key, colors: [] }), 0);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }
    extractPalette([src])
      .then((colors) => {
        if (cancelled) return;
        if (colors.length) writeCachedPalette(key, colors);
        setState({ key, colors });
      })
      .catch(() => !cancelled && setState({ key, colors: [] }));
    return () => {
      cancelled = true;
    };
    // `key` already changes with the screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state && state.key === key ? state.colors : null;
}

/**
 * "Colours": the screenshot's palette as a row of swatches, biggest share
 * first; hover one for its hex (the black tooltip), click to copy it.
 */
export function ScreenColours({ screen }: { screen: Screen }) {
  const colors = useScreenPalette(screen);
  const { show } = useToast();
  if (colors && colors.length === 0) return null;

  const copy = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      show(`Copied ${hex}`);
    } catch {
      show('Copy not available', { tone: 'error' });
    }
  };

  return (
    <section className="ins-details-group" aria-labelledby="ins-details-colours">
      <h3 id="ins-details-colours" className="ins-details-group-title">
        Colours
      </h3>
      <div className={`ins-details-swatches ${colors ? '' : 'is-loading'}`}>
        {colors
          ? colors.map((c) => (
              <button
                key={c.hex}
                type="button"
                className={`ins-details-swatch ${isLightColor(c.hex) ? 'is-light' : ''}`}
                style={{ '--swatch': c.hex } as CSSProperties}
                aria-label={`Copy ${c.hex}`}
                onClick={() => void copy(c.hex)}
              >
                <span className="ins-flow-tip" aria-hidden="true">
                  {c.hex}
                </span>
              </button>
            ))
          : Array.from({ length: 5 }, (_, i) => <span key={i} className="ins-details-swatch" aria-hidden="true" />)}
      </div>
    </section>
  );
}

/**
 * "Compare {type} with": the apps with the most screens of this type (not
 * this one), each opening the compare view with that pair.
 */
/** The page's current query with `changes` set on top. */
function withParams(params: URLSearchParams, changes: Record<string, string>): string {
  const sp = new URLSearchParams(params.toString());
  for (const [key, value] of Object.entries(changes)) sp.set(key, value);
  return sp.toString();
}

export function CompareShortcut({ app, screen }: { app: App; screen: Screen }) {
  const type = screen.screenType;
  const pathname = usePathname();
  const params = useSearchParams();
  // Only apps in the same section — an iPhone screen beside iPhone apps, a web screen beside web ones — as the rest
  // of the site keeps them. The server says which apps have this type and how many (never the screens themselves);
  // same key as the compare view's own list, so they share the fetch.
  const family = isDesktopPlatform(screen.platform) ? 'browser' : 'mobile';
  const { data: typeApps } = useAsync(
    // Only the few shown (most first), never every app with this type.
    () => inspirationsApi.typeApps(type, family === 'browser' ? ['webapp', 'site'] : ['ios'], app.id, { limit: COMPARE_PICKS }).then((page) => page.items),
    `compare-type-apps:${type}:${family}:${app.id}`,
  );
  // Only the few apps shown (by id), never the whole app list.
  const pickIds = (typeApps ?? []).slice(0, COMPARE_PICKS).map((t) => t.appId);
  const byId = useAppsByIds(pickIds);

  const picks = useMemo(() => {
    if (!typeApps || !pickIds.every((id) => byId.has(id))) return null;
    return typeApps
      .map(({ appId }) => byId.get(appId))
      .filter((a): a is App => Boolean(a))
      .slice(0, COMPARE_PICKS);
  }, [typeApps, byId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!type || type === 'other') return null;
  const label = screenTypeLabel(type).toLowerCase();

  // Still loading: the group holds its place (heading and three pill shapes,
  // wrapping like the loaded pills) instead of dropping in later and pushing
  // Source and Tags down.
  if (picks === null) {
    return (
      <section className="ins-details-group" aria-busy="true" aria-labelledby="ins-details-compare">
        <h3 id="ins-details-compare" className="ins-details-group-title">
          Compare {label} with
        </h3>
        <div className="ins-details-pills" aria-hidden>
          {COMPARE_SKELETON_WIDTHS.map((width, i) => (
            <span key={i} className="ins-details-pill ins-details-pill--app ins-details-pill--skel">
              <span className="ins-skel ins-details-pill-skel-logo" />
              <span className="ins-skel ins-skel--line" style={{ width }} />
            </span>
          ))}
        </div>
      </section>
    );
  }
  if (!picks.length) return null;

  return (
    <section className="ins-details-group" aria-labelledby="ins-details-compare">
      <h3 id="ins-details-compare" className="ins-details-group-title">
        Compare {label} with
      </h3>
      <div className="ins-details-pills">
        {picks.map((other) => (
          <Link
            key={other.id}
            // CompareScreens' ?compare= / &with= / &of= (written out: CompareScreens imports the preview): the
            // compare view opens as a new modal over this preview, on this page, and closing it comes back here.
            href={`${pathname}?${withParams(params, { compare: type, with: other.slug, of: app.slug, on: screen.platform })}`}
            scroll={false}
            className="ins-details-pill ins-details-pill--app"
            aria-label={`Compare ${app.name}'s ${label} screens with ${other.name}'s`}
          >
            <AppLogo app={other} size={20} />
            {other.name}
          </Link>
        ))}
      </div>
    </section>
  );
}
