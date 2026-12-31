'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IconStudio, type StudioFileRef } from '@/components/studio/IconStudio';
import { bringFile, bringPages, NotInDrive } from '@/lib/studio/fileDown';
import { driveState, subscribeDrive } from '@/lib/studio/driveSync';
import { addFromMot, blankIcon, createFile, getFile, onFilesChange, readSettings } from '@/lib/studio/files';
import { onPage } from '@/lib/studio/firstPage';
import { masksAsLayers } from '@/lib/studio/masks';
import { opened } from '@/lib/studio/opened';
import { enterFile, pageToOpen } from '@/lib/studio/openPage';
import { pageReady } from '@/lib/studio/pageFade';
import { inPixelUnits, linkedGradientsFilled, stylesAsAttributes } from '@/lib/studio/pixelUnits';
import { textToLayers } from '@/lib/studio/svgText';
import { decodeValue, slugName, takeHandoff, decodeFileLink } from '@/lib/studio/share';
import { prettifySvg } from '@/lib/studio/tidy';
import { StudioGate, StudioLoading, StudioSkeleton, useOwner } from './common';
import { StudioHome } from './StudioHome';
import { StudioSettings } from './StudioSettings';

/* The client side of each /studio page: sign-in gate, then the page. */

export function StudioHomeRoute({ view, projectId }: { view: 'files' | 'favourites' | 'templates' | 'trash'; projectId: string | null }) {
  const { owner } = useOwner();
  return <StudioGate loading={<StudioSkeleton />}>{owner && <StudioHome owner={owner} view={view} projectId={projectId} />}</StudioGate>;
}

export function StudioSettingsRoute() {
  const { owner } = useOwner();
  return <StudioGate>{owner && <StudioSettings owner={owner} />}</StudioGate>;
}

/**
 * /icons/studio?value=…&name=… (the library's Studio button, a shared link): the icon becomes a new file in My files
 * and opens in the Studio editor, so it is the same editor everywhere (saved, versions, settings), like opening a
 * shared Figma file as your own copy. Signs in first if needed.
 */
export function StudioLinkRoute({
  value,
  keyId,
  fileLink,
  name,
  tool,
}: {
  value: string | null;
  keyId: string | null;
  fileLink: string | null;
  name: string | null;
  tool: 'logo' | null;
}) {
  const { owner } = useOwner();
  return <StudioGate>{owner && <LinkToFile owner={owner} value={value} keyId={keyId} fileLink={fileLink} name={name} tool={tool} />}</StudioGate>;
}

function LinkToFile({
  owner,
  value,
  keyId,
  fileLink,
  name,
  tool,
}: {
  owner: string;
  value: string | null;
  keyId: string | null;
  /** A whole file (Share in the editor, Copy share link on a card): opens as a copy of it, every page and artboard. */
  fileLink: string | null;
  name: string | null;
  tool: 'logo' | null;
}) {
  const router = useRouter();
  const made = useRef(false);
  useEffect(() => {
    // Once, even when React runs effects twice in development.
    if (made.current) return;
    made.current = true;
    if (fileLink) {
      void decodeFileLink(fileLink).then(async (from) => {
        if (!from) return router.replace('/studio');
        const f = await addFromMot(owner, { ...from, name: (name ?? from.name).trim() || from.name }, null);
        router.replace(`/studio/icon/${f.id}`);
      });
      return;
    }
    // A big drawing comes through storage (`key`), a small one in the address (`value`).
    const svg = takeHandoff(keyId) ?? decodeValue(value);
    // No drawing in the link (opened by hand, or a broken link): nothing to make; My files instead of a blank file.
    if (!svg) {
      router.replace('/studio');
      return;
    }
    const { defaultSize, defaultStroke } = readSettings();
    void (async () => {
      // A resized library drawing opens at its picked size and stroke, in pixels (an icon at 80 × 80 with stroke 3, an
      // illustration at 55), with what the editor reads: colours from styles, linked gradients' colours, and words as
      // Motvin text (as Import SVG does).
      const drawing = svg ? masksAsLayers(inPixelUnits(await textToLayers(linkedGradientsFilled(stylesAsAttributes(svg))))) : null;
      const f = await createFile(owner, {
        name: slugName(name || (svg ? 'icon' : 'untitled')) || 'icon',
        source: drawing ? prettifySvg(drawing) : blankIcon(defaultSize, defaultStroke),
        ...(tool === 'logo' ? { tool: 'logo' as const } : {}),
      });
      router.replace(`/studio/icon/${f.id}`);
    })();
  }, [owner, value, keyId, fileLink, name, tool, router]);
  return <div className="sth-gate" aria-busy="true" />;
}

export function StudioFileRoute({ id }: { id: string }) {
  const { owner } = useOwner();
  return <StudioGate loading={<StudioLoading />}>{owner && <FileLoader owner={owner} id={id} />}</StudioGate>;
}

function FileLoader({ owner, id }: { owner: string; id: string }) {
  const [state, setState] = useState<{ file: StudioFileRef; round: number } | 'loading' | 'arriving' | 'missing' | { cant: string }>('loading');
  // Goes up when Drive brought in a newer drawing of it: read again and opened afresh.
  const [round, setRound] = useState(0);
  const newer = useCallback(() => setRound((n) => n + 1), []);
  // Goes up while the file isn't here yet, as files land or the sync's state changes: read again.
  const [tick, setTick] = useState(0);
  const cant = typeof state === 'object' && 'cant' in state;
  const waiting = state === 'arriving' || state === 'missing' || cant;
  useEffect(() => {
    if (!waiting) return;
    const again = () => setTick((n) => n + 1);
    const offFiles = onFilesChange(again);
    const offDrive = subscribeDrive(again);
    window.addEventListener('online', again);
    return () => {
      window.removeEventListener('online', again);
      offFiles();
      offDrive();
    };
  }, [waiting]);

  useEffect(() => enterFile(id), [id]);

  useEffect(() => {
    let live = true;
    getFile(owner, id)
      .then(async (f) => {
        if (!live) return;
        const to = f && !f.arriving && f.trashedAt === null ? pageToOpen(f) : undefined;
        if (f && to && f.pages?.some((p) => p.id === to && p.away)) {
          // That page isn't on this computer yet: it comes down first. (It can't: the page that is here opens.)
          setState((s) => (typeof s === 'object' && 'file' in s ? s : 'arriving'));
          await bringPages(owner, id, [to]).catch(() => {});
          f = (await getFile(owner, id)) ?? f;
          if (!live) return;
        }
        if (f && to) f = onPage(f, to);
        if (!f) {
          // A new computer: Drive's list of files isn't down yet.
          const d = driveState(owner);
          const syncing = d.account !== null && d.auto && d.phase !== 'paused' && d.phase !== 'error';
          return setState(syncing && d.last === null && !d.listed ? 'arriving' : 'missing');
        }
        if (f.trashedAt !== null) return setState('missing');
        if (f.arriving) {
          // Not on this computer yet: it comes down now, and is read again once it's here (`onFilesChange`).
          setState((s) => (typeof s === 'object' && 'cant' in s ? s : 'arriving'));
          bringFile(owner, id).catch((e) => live && setState(e instanceof NotInDrive ? 'missing' : { cant: (e as Error).message }));
          return;
        }
        const s = readSettings();
        setState({
          round,
          file: {
            id: f.id,
            owner,
            tool: f.tool,
            swatches: f.swatches,
            colourStyles: f.colourStyles,
            textStyles: f.textStyles,
            effectStyles: f.effectStyles,
            variables: f.variables,
            brushes: f.brushes,
            libraries: f.libraries,
            reference: f.reference,
            thumbId: f.thumbId,
            gridStyles: f.gridStyles,
            // An imported drawing's shapes at their real place and size, so they can be picked and measured.
            source: opened(f.source),
            frames: f.frames?.map((x) => ({ ...x, source: opened(x.source) })),
            pages: f.pages?.map((p) => ({ ...p, frames: p.frames.map((x) => ({ ...x, source: opened(x.source) })) })),
            pageId: f.pageId,
            hello: round ? 'Updated from your other computer' : undefined,
            name: f.name,
            projectId: f.projectId,
            showGrid: s.showGrid,
            // Points: View menu only (not a setting); on when a file opens.
            showPoints: true,
          },
        });
      })
      .catch(() => live && setState('missing'));
    return () => {
      live = false;
    };
  }, [owner, id, round, tick]);

  // The editor is drawn (or there is something to say instead): fade to it from the page it was opened from.
  useLayoutEffect(() => {
    if (state !== 'loading') pageReady();
  }, [state]);

  if (state === 'loading' || state === 'arriving') return <StudioLoading now={state === 'arriving'} />;
  if (state === 'missing' || 'cant' in state)
    return (
      <div className="sth-gate">
        <div className="sth-gate-card">
          <h1>{state === 'missing' ? 'File not found' : 'This file isn’t on this computer yet'}</h1>
          <p>{state === 'missing' ? 'It may be in Trash, saved in another browser, or belong to another account.' : state.cant}</p>
          <div className="sth-gate-actions">
            {state !== 'missing' && (
              <button
                type="button"
                className="sth-btn sth-btn--primary sth-btn--lg"
                onClick={() => {
                  setState('arriving');
                  setTick((n) => n + 1);
                }}
              >
                Try again
              </button>
            )}
            <Link href="/studio" className={`sth-btn sth-btn--lg ${state === 'missing' ? 'sth-btn--primary' : 'sth-btn--soft'}`}>
              Go to my files
            </Link>
          </div>
        </div>
      </div>
    );
  return <IconStudio key={`${state.file.id} ${state.round}`} file={state.file} onNewer={newer} />;
}
