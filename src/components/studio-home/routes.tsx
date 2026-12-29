'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconStudio, type StudioFileRef } from '@/components/studio/IconStudio';
import { blankIcon, createFile, getFile, readSettings } from '@/lib/studio/files';
import { flattened } from '@/lib/studio/flatten';
import { masksAsLayers } from '@/lib/studio/masks';
import { inPixelUnits, linkedGradientsFilled, stylesAsAttributes } from '@/lib/studio/pixelUnits';
import { textToLayers } from '@/lib/studio/svgText';
import { decodeValue, slugName, takeHandoff } from '@/lib/studio/share';
import { prettifySvg } from '@/lib/studio/tidy';
import { StudioGate, useOwner } from './common';
import { StudioHome } from './StudioHome';
import { StudioSettings } from './StudioSettings';

/** A saved drawing as the editor reads it: shapes at their real place and size, clips and masks as mask groups. */
const opened = (source: string) => masksAsLayers(flattened(source));

/* The client side of each /studio page: sign-in gate, then the page. */

export function StudioHomeRoute({ view, projectId }: { view: 'files' | 'favourites' | 'templates' | 'trash'; projectId: string | null }) {
  const { owner } = useOwner();
  return <StudioGate>{owner && <StudioHome owner={owner} view={view} projectId={projectId} />}</StudioGate>;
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
export function StudioLinkRoute({ value, keyId, name, tool }: { value: string | null; keyId: string | null; name: string | null; tool: 'logo' | null }) {
  const { owner } = useOwner();
  return <StudioGate>{owner && <LinkToFile owner={owner} value={value} keyId={keyId} name={name} tool={tool} />}</StudioGate>;
}

function LinkToFile({
  owner,
  value,
  keyId,
  name,
  tool,
}: {
  owner: string;
  value: string | null;
  keyId: string | null;
  name: string | null;
  tool: 'logo' | null;
}) {
  const router = useRouter();
  const made = useRef(false);
  useEffect(() => {
    // Once, even when React runs effects twice in development.
    if (made.current) return;
    made.current = true;
    // A big drawing comes through storage (`key`), a small one in the address (`value`).
    const svg = takeHandoff(keyId) ?? decodeValue(value);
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
  }, [owner, value, keyId, name, tool, router]);
  return <div className="sth-gate" aria-busy="true" />;
}

export function StudioFileRoute({ id }: { id: string }) {
  const { owner } = useOwner();
  return <StudioGate>{owner && <FileLoader owner={owner} id={id} />}</StudioGate>;
}

function FileLoader({ owner, id }: { owner: string; id: string }) {
  const [state, setState] = useState<{ file: StudioFileRef; round: number } | 'loading' | 'missing'>('loading');
  // Goes up when Drive brought in a newer drawing of it: read again and opened afresh.
  const [round, setRound] = useState(0);
  const newer = useCallback(() => setRound((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    getFile(owner, id)
      .then((f) => {
        if (!live) return;
        if (!f || f.trashedAt !== null) return setState('missing');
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
  }, [owner, id, round]);

  useEffect(() => {
    if (typeof state === 'object') document.title = `${state.file.name} · Motvin Studio`;
  }, [state]);

  if (state === 'loading') return <div className="sth-gate" aria-busy="true" />;
  if (state === 'missing')
    return (
      <div className="sth-gate">
        <div className="sth-gate-card">
          <h1>File not found</h1>
          <p>It may be in Trash, saved in another browser, or belong to another account.</p>
          <div className="sth-gate-actions">
            <Link href="/studio" className="sth-btn sth-btn--primary sth-btn--lg">
              Go to my files
            </Link>
          </div>
        </div>
      </div>
    );
  return <IconStudio key={`${state.file.id} ${state.round}`} file={state.file} onNewer={newer} />;
}
