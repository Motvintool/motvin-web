import { useCallback, useState } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import { downloadFiles, type ZipFile } from '@/lib/export/zip';
import { addWatermarkToBlob } from '@/lib/inspirations/watermark';
import type { App, Screen } from '@/lib/inspirations/types';
import { useToast } from './Toast';
import { useDownloadGate } from './useDownloadGate';

/**
 * One zip of the given screens (the downloadable ones), one download at a time — the same rule the API keeps: a
 * screen whose app is recorded view-only is never handed over. Each picture carries its app's watermark (name and
 * logo), as every download and copy of a screen does. Shared by an app's Download and a selection's.
 */
export function useDownloadScreens() {
  const { show } = useToast();
  const { allow } = useDownloadGate();
  const [busy, setBusy] = useState(false);
  const download = useCallback(
    async (screens: Screen[], zipName: string) => {
      if (busy) return;
      // Guests get the sign-in notice instead.
      if (!allow()) return;
      const list = screens.filter((s) => s.downloadable);
      if (!list.length) {
        show(screens.length === 1 ? 'This screen is view-only under its recorded licence' : 'These screens are view-only under their recorded licence', { tone: 'error' });
        return;
      }

      setBusy(true);
      show(`Preparing ${list.length} screen${list.length === 1 ? '' : 's'}…`, { tone: 'progress' });
      try {
        // The apps the screens are of, in one request, for their watermarks.
        const appsById = new Map((await inspirationsApi.appsByIds([...new Set(list.map((s) => s.appId))]).catch(() => [])).map((a) => [a.id, a]));
        const files: ZipFile[] = [];
        for (const screen of list) {
          const app = appsById.get(screen.appId);
          // A website page saved in parts goes in as its parts, each at full sharpness, named in order.
          for (const part of screen.parts && screen.parts.length > 1 ? screen.parts : [{ file: screen.file, url: screen.url }]) {
            const url = inspirationsApi.mediaUrl(part.url);
            if (!url) continue;
            const res = await fetch(url);
            if (!res.ok) continue;
            // The stored path already encodes flow and position, so a flow's
            // screens stay in order and together inside the archive.
            const raw = await res.blob();
            // The watermarked PNG; should stamping fail, the picture as stored rather than nothing.
            const marked = await addWatermarkToBlob(raw, app?.name, app ? inspirationsApi.mediaUrl(app.logo) : undefined).catch(() => null);
            files.push({
              name: marked ? part.file.replace(/^[a-z]+\//, '').replace(/\.[a-z0-9]+$/i, '.png') : part.file.replace(/^[a-z]+\//, ''),
              data: new Uint8Array(await (marked ?? raw).arrayBuffer()),
              type: marked ? 'image/png' : raw.type || 'image/png',
            });
          }
        }
        if (!files.length) {
          show('None of the screens could be fetched', { tone: 'error' });
          return;
        }
        const count = downloadFiles(files, zipName);
        const skipped = screens.length - list.length;
        show(`Downloaded ${count} screen${count === 1 ? '' : 's'}${skipped ? ` (${skipped} view-only left out)` : ''}`);
      } catch (error) {
        show((error as Error).message || 'Download failed', { tone: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [allow, busy, show],
  );
  return { download, busy };
}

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
  const { download, busy } = useDownloadScreens();
  const given = Array.isArray(screens) ? screens.filter((s) => s.downloadable) : null;
  // The downloadable screens: those given, or fetched now.
  const downloadableNow = useCallback(async () => (given ?? (await (screens as () => Promise<Screen[]>)()).filter((s) => s.downloadable)), [given, screens]);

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
