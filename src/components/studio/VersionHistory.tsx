'use client';

import { useEffect, useState } from 'react';
import { deleteVersion, listVersions, renameVersion, type FileVersion } from '@/lib/studio/versions';
import { RenameLabel } from './RenameLabel';

const when = (at: number) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * Figma's version history: named versions and autosaves, newest first. Restore brings one back (the work before it is
 * saved as a version first); Save adds a named version now.
 */
export function VersionHistory({
  fileId,
  onSave,
  onRestore,
  onClose,
}: {
  fileId: string;
  onSave: (name: string) => Promise<void>;
  onRestore: (v: FileVersion) => void;
  onClose: () => void;
}) {
  const [list, setList] = useState<FileVersion[] | null>(null);
  const [name, setName] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    listVersions(fileId)
      .then((l) => live && setList(l))
      .catch(() => live && setList([]));
    return () => {
      live = false;
    };
  }, [fileId, tick]);
  return (
    <div className="mvs-rename-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="mvs-menu-pop mvs-rename-pop mvs-versions-pop"
        role="dialog"
        aria-label="Version history"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="mvs-rename-title">Version history</div>
        <form
          className="mvs-versions-save"
          onSubmit={(e) => {
            e.preventDefault();
            void onSave(name.trim() || 'Saved version').then(() => {
              setName('');
              setTick((t) => t + 1);
            });
          }}
        >
          <input className="mvs-field" placeholder="Name this version…" value={name} onChange={(e) => setName(e.target.value)} aria-label="Version name" />
          <button type="submit" className="mvs-side-btn mvs-side-btn--primary">
            Save
          </button>
        </form>
        <ul className="mvs-versions-list" aria-label="Versions">
          <li className="mvs-versions-row is-current">
            <span className="mvs-versions-name">Current version</span>
          </li>
          {list === null ? (
            <li className="mvs-rename-more">Loading…</li>
          ) : list.length === 0 ? (
            <li className="mvs-rename-more">No versions yet. They’re saved every 10 minutes while you work, or name one above.</li>
          ) : (
            list.map((v) => (
              <li key={v.id} className={`mvs-versions-row${v.name ? ' is-named' : ''}`}>
                <span className="mvs-versions-name">
                  <RenameLabel value={v.name ?? 'Autosave'} onRename={(n) => void renameVersion(v, n).then(() => setTick((t) => t + 1))} />
                </span>
                <span className="mvs-versions-at">{when(v.at)}</span>
                <button type="button" className="mvs-side-btn" onClick={() => onRestore(v)}>
                  Restore
                </button>
                <button
                  type="button"
                  className="mvs-style-x"
                  aria-label={`Delete ${v.name ?? 'autosave'} from ${when(v.at)}`}
                  onClick={() => void deleteVersion(v.id).then(() => setTick((t) => t + 1))}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                    <path d="M5 12h14" />
                  </svg>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
