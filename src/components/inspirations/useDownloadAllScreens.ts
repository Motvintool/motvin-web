import { useCallback, useState } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import { downloadFiles, type ZipFile } from '@/lib/export/zip';
import type { App, Screen } from '@/lib/inspirations/types';
import { useToast } from './Toast';
import { useDownloadGate } from './useDownloadGate';

/**
 * Bundles every downloadable screen of an app into one zip. Honours the same
 * rule the API does: a screen whose app is recorded view-only is never handed
 * over, so `count` (and the toast) is what is actually downloadable, not what
 * was asked for. Shared by the masthead's Download button and the "…" menu so
 * both stay in step and cannot run two downloads at once.
 */
export function useDownloadAllScreens(
  app: App,
  /** The screens, or how to fetch them when a download starts (an app's page never holds them all). */
  screens: Screen[] | (() => Promise<Screen[]>),
  zipBase = `${app.slug}-screens`,
  /** How many are downloadable, when the screens are fetched on demand. */
  knownCount?: number,
) {
  const { show } = useToast();
  const { allow } = useDownloadGate();
  const [busy, setBusy] = useState(false);
  const given = Array.isArray(screens) ? screens.filter((s) => s.downloadable) : null;
  // The downloadable screens: those given, or fetched now.
  const downloadableNow = useCallback(async () => (given ?? (await (screens as () => Promise<Screen[]>)()).filter((s) => s.downloadable)), [given, screens]);

  // One zip of the given screens; every download here goes through this, so
  // only one can run at a time.
  const download = useCallback(
    async (list: Screen[], zipName: string) => {
      if (busy) return;
      // Guests get the sign-in notice instead.
      if (!allow()) return;
      if (!list.length) {
        show('These screens are view-only under their recorded licence', { tone: 'error' });
        return;
      }

      setBusy(true);
      show(`Preparing ${list.length} screen${list.length === 1 ? '' : 's'}…`, { tone: 'progress' });
      try {
        const files: ZipFile[] = [];
        for (const screen of list) {
          // A website page saved in parts goes in as its parts, each at full sharpness, named in order.
          for (const part of screen.parts && screen.parts.length > 1 ? screen.parts : [{ file: screen.file, url: screen.url }]) {
            const url = inspirationsApi.mediaUrl(part.url);
            if (!url) continue;
            const res = await fetch(url);
            if (!res.ok) continue;
            // The stored path already encodes flow and position, so a flow's
            // screens stay in order and together inside the archive.
            files.push({
              name: part.file.replace(/^[a-z]+\//, ''),
              data: new Uint8Array(await res.arrayBuffer()),
              type: 'image/png',
            });
          }
        }
        if (!files.length) {
          show('None of the screens could be fetched', { tone: 'error' });
          return;
        }
        const count = downloadFiles(files, zipName);
        show(`Downloaded ${count} screen${count === 1 ? '' : 's'}`);
      } catch (error) {
        show((error as Error).message || 'Download failed', { tone: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [allow, busy, show],
  );

  const downloadAll = useCallback(async () => download(await downloadableNow(), `${zipBase}.zip`), [zipBase, download, downloadableNow]);

  /** Just one dated capture's screens (the "…" menu's version submenu). */
  const downloadVersion = useCallback(
    async (versionId: string) =>
      download(
        (await downloadableNow()).filter((s) => s.version === versionId),
        `${app.slug}-${versionId}-screens.zip`,
      ),
    [app.slug, download, downloadableNow],
  );

  return { downloadAll, downloadVersion, busy, count: given ? given.length : knownCount ?? 0 };
}
