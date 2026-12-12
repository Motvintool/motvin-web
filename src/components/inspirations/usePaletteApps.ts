'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { inspirationsApi } from '@/lib/inspirations/api';
import type { PaletteHue } from '@/lib/inspirations/hues';
import type { Platform } from '@/lib/inspirations/types';
import { PALETTE_PARAM, readPaletteParam } from './PaletteFilter';
import { useAsync } from './useAsync';

/**
 * The colour filter (`?color=`): the logo colours picked, and how many of the browsed platform's apps have each.
 * The server knows every app's logo colour (logo-colour.ts) and does the filtering: a list is asked for with
 * `color` (the picked hues, `colour`), never with the apps worked out here — no logo is read in the browser.
 */
export function usePaletteApps(platforms: Platform[]) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const palette = readPaletteParam(params.get(PALETTE_PARAM));
  // The platform's apps per colour: the library's own numbers (meta counts `hue-…`).
  const { data: meta } = useAsync(() => inspirationsApi.getMeta(platforms), `palette-meta:${platforms.join(',')}`);
  const counts = Object.fromEntries(
    Object.entries(meta?.counts ?? {})
      .filter(([key]) => key.startsWith('hue-'))
      .map(([key, n]) => [key.slice(4), n]),
  ) as Partial<Record<PaletteHue, number>>;

  const setPalette = (next: PaletteHue[]) => {
    const sp = new URLSearchParams(params.toString());
    if (next.length) sp.set(PALETTE_PARAM, next.join(','));
    else sp.delete(PALETTE_PARAM);
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return { palette, setPalette, counts, colour: palette.join(','), ready: true };
}
