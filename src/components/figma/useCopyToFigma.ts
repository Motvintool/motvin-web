'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/inspirations/Toast';
import { useDownloadGate } from '@/components/inspirations/useDownloadGate';
import { encodeFigmaCopy, type FigmaCopy } from '@/lib/figma/copy-code';

/** The icon the website's menus show beside "Copy to Figma". */
export const COPY_TO_FIGMA_ICON = '/ASSET/Icons/Motvin/copy-to-figma.svg';

/**
 * "Copy to Figma": puts a screen, a few screens or a flow on the clipboard as
 * a Motvin code (lib/figma/copy-code.ts), which the Figma plugin adds to the
 * canvas when the person presses ⌘V in it. Only ids are copied, so nothing is
 * downloaded or stored here. Like downloads, it is for signed-in accounts: a
 * guest gets the "Sign in to copy to Figma" notice instead (useDownloadGate).
 */
export function useCopyToFigma() {
  const { show } = useToast();
  const { allow } = useDownloadGate();
  const router = useRouter();
  return useCallback(
    async (copy: FigmaCopy) => {
      if (!allow('figma')) return;
      // A website's page or section reads from its id ("…-site-…-pages-2"), as the selection bar's chip does.
      const id = copy.kind === 'flow' ? '' : copy.ids[0];
      const noun = !id.includes('-site-') ? 'screen' : id.includes('-sections-') ? 'section' : 'page';
      const what = copy.kind === 'flow' ? 'Flow' : copy.ids.length === 1 ? noun[0].toUpperCase() + noun.slice(1) : `${copy.ids.length} ${noun}s`;
      try {
        await navigator.clipboard.writeText(encodeFigmaCopy(copy));
        // Short, with a way to get the plugin the copy is pasted into.
        show(`${what} copied!`, { label: 'Get plugin', onClick: () => router.push('/plugins') });
      } catch {
        show('Could not copy — try again', { tone: 'error' });
      }
    },
    [allow, router, show],
  );
}
