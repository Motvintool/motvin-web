/** The app lists' Filters picks as the address names them (shared by the page and the server's first-load seeds). */
export const APP_FILTER_PARAM = {
  fresh: 'fresh',
  site: 'site',
  screens: 'screens',
  ui: 'ui',
  flows: 'flows',
  looks: 'looks',
  rating: 'rating',
  price: 'price',
  chart: 'chart',
  store: 'appstore',
  size: 'size',
  versions: 'versions',
  shots: 'storeshots',
} as const;

/** The Filters picks in an address: each section's picked values (empty when none). */
export function appFilterPicks(params: URLSearchParams): Record<string, string[]> {
  return Object.fromEntries(Object.values(APP_FILTER_PARAM).map((param) => [param, (params.get(param) ?? '').split(',').filter(Boolean)]));
}
