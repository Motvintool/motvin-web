'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { AppListNumbers } from '@/lib/inspirations/api';
import { elementLabel, flowCategoryLabel, screenTypeLabel, styleLabel } from '@/lib/inspirations/taxonomy';
import type { FilterSection } from './FiltersPanel';

/**
 * Each section's URL param. Distinct from the screen filters' own (`type`, `style`, `element`, …), so a
 * filter set on the Screens page never leaks into the app list or back.
 */
import { APP_FILTER_PARAM as PARAM, appFilterPicks } from '@/lib/inspirations/appFilterParams';

export { appFilterPicks };
type Key = keyof typeof PARAM;

/** Every URL param the app filters own, for a page clearing them along with its own in one write. */
export const APP_FILTER_PARAMS: string[] = Object.values(PARAM);

/**
 * How picks inside one section combine. "any": an app matching one of them stays (Latest or Updated, Free
 * or Paid). "all": what an app holds, where each pick narrows further (has a Paywall *and* Onboarding
 * screens). "one": a single threshold, a new pick replaces the old (4.0+).
 */
const MODE: Record<Key, 'any' | 'all' | 'one'> = {
  fresh: 'any',
  site: 'any',
  screens: 'all',
  ui: 'all',
  flows: 'all',
  looks: 'all',
  rating: 'one',
  price: 'any',
  chart: 'any',
  store: 'any',
  size: 'one',
  versions: 'any',
  shots: 'any',
};

const RATINGS = [
  { value: '4', label: '4.0+', min: 4 },
  { value: '4.5', label: '4.5+', min: 4.5 },
];
const SIZES = [
  { value: '50', label: '50+ screens', min: 50 },
  { value: '100', label: '100+ screens', min: 100 },
  { value: '250', label: '250+ screens', min: 250 },
];
/** Each section's title, as the Filters panel shows it. */
const SECTION_LABEL: Record<Key, string> = {
  fresh: 'New in the library',
  site: 'Type',
  screens: 'Screens',
  ui: 'UI elements',
  flows: 'Flows',
  looks: 'Style',
  size: 'Captured screens',
  versions: 'Version history',
  shots: 'App Store screenshots',
  rating: 'App Store rating',
  chart: 'Top charts',
  price: 'Price',
  store: 'App Store release',
};

/** An option's name, by its section: the server sends values only, the site names them (taxonomy.ts). */
function optionLabel(key: Key, value: string): string {
  switch (key) {
    case 'fresh': return value === 'new' ? 'Latest' : 'Updated';
    case 'site': return value === 'webapp' ? 'Web Apps' : 'Sites';
    case 'screens': return screenTypeLabel(value);
    case 'ui': return elementLabel(value);
    case 'flows': return value === 'any' ? 'Any flow' : flowCategoryLabel(value);
    case 'looks': return styleLabel(value);
    case 'size': return SIZES.find((x) => x.value === value)?.label ?? `${value}+ screens`;
    case 'versions': return 'More than one version';
    case 'shots': return 'Has App Store screenshots';
    case 'rating': return RATINGS.find((r) => r.value === value)?.label ?? `${value}+`;
    case 'chart': return value === 'category' ? 'Top 10 in category' : 'Top 100 overall';
    case 'price': return value === 'free' ? 'Free' : 'Paid';
    case 'store': return 'Updated this month';
  }
}

/** The Filters picks in the address, by their address names — what the app list is asked for (inspirationsApi.appList). */

/**
 * The app lists' Filters panel (Explore and the Apps pages), bound to the URL. Which sections apply and each
 * option's number come from the server with the list's first batch (`numbers` — counted there, the other sections
 * applied, App Store numbers included); this names them and writes the picks to the address.
 */
export function useAppFilters(numbers: AppListNumbers | undefined) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const picked = Object.fromEntries(
    (Object.keys(PARAM) as Key[]).map((k) => [k, (params.get(PARAM[k]) ?? '').split(',').filter(Boolean)]),
  ) as Record<Key, string[]>;
  // "Has flows" was `flows=1` before the panel listed flow categories.
  picked.flows = picked.flows.map((v) => (v === '1' ? 'any' : v));

  const write = (patch: Partial<Record<Key, string[]>>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [key, values] of Object.entries(patch) as [Key, string[]][]) {
      if (values.length) sp.set(PARAM[key], values.join(','));
      else sp.delete(PARAM[key]);
    }
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const toggled = (key: Key, value: string) => {
    const cur = picked[key];
    if (cur.includes(value)) return cur.filter((v) => v !== value);
    return MODE[key] === 'one' ? [value] : [...cur, value];
  };

  const sections: FilterSection[] = (numbers?.sections ?? [])
    .filter((g): g is typeof g & { key: Key } => g.key in PARAM)
    .map((g) => ({
      key: g.key,
      label: SECTION_LABEL[g.key],
      options: g.options.map((o) => ({ value: o.value, label: optionLabel(g.key, o.value), count: o.count ?? undefined })),
      selected: picked[g.key].filter((v) => g.options.some((o) => o.value === v)),
      onToggle: (value: string) => write({ [g.key]: toggled(g.key, value) }),
      onClear: () => write({ [g.key]: [] }),
    }));

  return {
    sections,
    active: (Object.keys(PARAM) as Key[]).reduce((n, k) => n + picked[k].length, 0),
    clear: () => write(Object.fromEntries((Object.keys(PARAM) as Key[]).map((k) => [k, []]))),
  };
}
