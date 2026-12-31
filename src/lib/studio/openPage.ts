/**
 * Which page a file opens on: its first, like Figma's; a refresh (or a newer copy coming in while it's open) stays on
 * the page you were on. Kept for this browser tab only.
 */
import { firstPageOf } from './firstPage';
import type { StudioFile } from './files';

const KEY = 'mvs-open-page';
let leaving: ReturnType<typeof setTimeout> | undefined;
let looked = false;

/** What's kept from before this page load counts only when it was a refresh (or the browser's Back). */
function kept(): { file: string; page: string } | null {
  try {
    if (!looked) {
      looked = true;
      const how = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
      if (how !== 'reload' && how !== 'back_forward') sessionStorage.removeItem(KEY);
    }
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { file?: unknown; page?: unknown } | null;
    return typeof v?.file === 'string' && typeof v.page === 'string' ? { file: v.file, page: v.page } : null;
  } catch {
    return null;
  }
}

/** The editor is on this page of the file now. */
export function noteOpenPage(file: string, page: string) {
  kept();
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ file, page }));
  } catch {
    /* no storage: a refresh opens the first page */
  }
}

/** A file is being opened. Returns what to call when it's left: the next time it opens on its first page again. */
export function enterFile(file: string): () => void {
  clearTimeout(leaving);
  if (kept()?.file !== file) forget();
  return () => {
    clearTimeout(leaving);
    // (React may take the page away and put it straight back.)
    leaving = setTimeout(forget, 0);
  };
}
function forget() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}

export function pageToOpen(f: Pick<StudioFile, 'id' | 'pages' | 'pageId'>): string | undefined {
  const last = kept();
  if (last?.file === f.id && f.pages?.some((p) => p.id === last.page)) return last.page;
  return firstPageOf(f)?.id;
}
