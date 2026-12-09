import { inspirationsApi, type ScreensPage } from './api';
import { EMPTY_FILTERS } from './filters';
import type { Platform, Screen } from './types';

/**
 * Every screen of one app on one platform (one version when given), fetched batch by batch — only for a download
 * that asks for all of them ("Download all screens", a version's download). Nothing that shows screens uses this:
 * lists come a batch at a time (usePagedList).
 */
export async function allScreensOf(appId: string, platform: Platform | undefined, version?: string): Promise<Screen[]> {
  const out: Screen[] = [];
  // A website's pages (and their sections) come from the site list.
  if (platform === 'site') {
    for (const kind of ['page', 'section'] as const) {
      for (let offset: number | null = 0; offset !== null; ) {
        const page = await inspirationsApi.siteList({ kind, app: appId, version, sort: 'stored', offset, limit: 200 });
        out.push(...page.items);
        offset = page.nextOffset;
      }
    }
    return out;
  }
  for (let offset: number | null = 0; offset !== null; ) {
    const page: ScreensPage = await inspirationsApi.listScreens({ ...EMPTY_FILTERS, platforms: platform ? [platform] : [] }, offset, 'stored', { app: appId, version, limit: 200 });
    out.push(...page.items);
    offset = page.nextOffset;
  }
  return out;
}
