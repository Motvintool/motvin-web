'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { IconStudio, type StudioFileRef } from '@/components/studio/IconStudio';
import { getFile, readSettings } from '@/lib/studio/files';
import { StudioGate, useOwner } from './common';
import { StudioHome } from './StudioHome';
import { StudioSettings } from './StudioSettings';

/* The client side of each /studio page: sign-in gate, then the page. */

export function StudioHomeRoute({ view, projectId }: { view: 'files' | 'favourites' | 'templates' | 'trash'; projectId: string | null }) {
  const { owner } = useOwner();
  return <StudioGate>{owner && <StudioHome owner={owner} view={view} projectId={projectId} />}</StudioGate>;
}

export function StudioSettingsRoute() {
  const { owner } = useOwner();
  return <StudioGate>{owner && <StudioSettings owner={owner} />}</StudioGate>;
}

export function StudioFileRoute({ id }: { id: string }) {
  const { owner } = useOwner();
  return <StudioGate>{owner && <FileLoader owner={owner} id={id} />}</StudioGate>;
}

function FileLoader({ owner, id }: { owner: string; id: string }) {
  const [state, setState] = useState<{ file: StudioFileRef } | 'loading' | 'missing'>('loading');

  useEffect(() => {
    let live = true;
    getFile(owner, id)
      .then((f) => {
        if (!live) return;
        if (!f || f.trashedAt !== null) return setState('missing');
        const s = readSettings();
        setState({
          file: {
            id: f.id,
            owner,
            tool: f.tool,
            swatches: f.swatches,
            colourStyles: f.colourStyles,
            textStyles: f.textStyles,
            effectStyles: f.effectStyles,
            variables: f.variables,
            reference: f.reference,
            source: f.source,
            frames: f.frames,
            pages: f.pages,
            pageId: f.pageId,
            name: f.name,
            projectId: f.projectId,
            showGrid: s.showGrid,
            showPoints: s.showPoints,
          },
        });
      })
      .catch(() => live && setState('missing'));
    return () => {
      live = false;
    };
  }, [owner, id]);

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
  return <IconStudio key={state.file.id} initialValue={null} initialName={null} file={state.file} />;
}
