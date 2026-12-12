import { backendBase } from './adminAuth';

/** How long to wait for the backend to pick up a site's new build, and how often to look. */
const WAIT_MS = 2 * 60_000;
const LOOK_EVERY_MS = 3_000;
/** Reading every section of one site (OCR) takes seconds to a minute; give it room. */
const READ_TIMEOUT_MS = 5 * 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads the text on a just-uploaded site's sections, so Text in Screenshot on Sites finds it straight away — as
 * an app's screens have theirs read during their upload — rather than the first visitor waiting while it is read.
 *
 * The backend reads (and saves) the text of every section a text search looks through, so one search over the
 * site's sections does it. It waits until the backend lists the site's sections (its build is picked up a moment
 * after the review applies). Runs in the background; a failure only means the first search reads it instead.
 */
export async function readSiteText(appId: string): Promise<void> {
  const base = `${backendBase()}/api/inspirations`;
  try {
    const started = Date.now();
    let ready = false;
    while (!ready && Date.now() - started < WAIT_MS) {
      // Just this site's sections, one asked for: its total says whether the backend lists them yet.
      const res = await fetch(`${base}/site-list?kind=section&app=${encodeURIComponent(appId)}&limit=1`, { cache: 'no-store' }).catch(() => null);
      const body = res?.ok ? ((await res.json().catch(() => null)) as { data?: { total?: number } } | null) : null;
      ready = (body?.data?.total ?? 0) > 0;
      if (!ready) await sleep(LOOK_EVERY_MS);
    }
    if (!ready) return;
    // Any letter: the search reads each section's text to compare, and saves it for every search after.
    const res = await fetch(`${base}/search?q=e&mode=text&platform=site&appId=${encodeURIComponent(appId)}&limit=1`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (!res.ok) console.warn(`[siteText] reading ${appId}'s section text failed: ${res.status}`);
  } catch (failure) {
    console.warn(`[siteText] reading ${appId}'s section text failed:`, (failure as Error).message);
  }
}
