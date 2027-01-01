'use client';

import { useEffect, useState } from 'react';
import { deleteVersion, listVersions, MAX_VERSIONS, renameVersion, SAVED_VERSION, type FileVersion } from '@/lib/studio/versions';
import { thumbBg } from '@/lib/studio/commands';
import { iconSize } from '@/lib/studio/edit';
import { iconInk, lightColour, useStudioTheme } from '@/lib/studio/theme';
import { exportSvg } from '@/lib/studio/share';
import { parseSvg } from '@/lib/studio/svgDoc';
import { withFrameFill } from './Viewport';
import { RenameLabel } from './RenameLabel';

const when = (at: number) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** What a version looked like: its artboards where they were, to fit. */
function VersionLook({ v }: { v: FileVersion }) {
  const shade = useStudioTheme().resolved;
  // On its page's own background, in lines that show on it, like the canvas.
  const bg = thumbBg(v);
  const ink = iconInk(bg ? (lightColour(bg) ? 'light' : 'dark') : shade);
  const frames = v.frames.slice(0, 60).map((f) => ({ ...f, ...iconSize(f.source) }));
  if (!frames.length) return null;
  const [x1, y1] = [Math.min(...frames.map((f) => f.x)), Math.min(...frames.map((f) => f.y))];
  const [w, h] = [Math.max(...frames.map((f) => f.x + f.w)) - x1, Math.max(...frames.map((f) => f.y + f.h)) - y1];
  const [W, H] = [376, 180];
  const k = Math.min((W - 24) / w, (H - 24) / h);
  return (
    <div className="mvs-version-look" style={bg ? { background: bg } : undefined} role="img" aria-label={`${v.name ?? 'Autosave'} from ${when(v.at)}`}>
      {frames.map((f) => (
        // eslint-disable-next-line @next/next/no-img-element -- a picture made here, nothing to load
        <img
          key={f.id}
          alt=""
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(exportSvg(parseSvg(withFrameFill(f.source))).replace(/currentColor/g, ink))}`}
          style={{ left: (W - w * k) / 2 + (f.x - x1) * k, top: (H - h * k) / 2 + (f.y - y1) * k, width: f.w * k, height: f.h * k }}
        />
      ))}
    </div>
  );
}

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
  /** The version whose picture shows (Figma's click on a version). */
  const [look, setLook] = useState<string | null>(null);
  const shown = list?.find((v) => v.id === look);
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
        tabIndex={-1}
        // The name field takes focus (⌥⌘S asks for a name, like Figma); the dialog itself only when it has none.
        ref={(el) => {
          if (el && !el.contains(document.activeElement)) (el.querySelector<HTMLInputElement>('input') ?? el).focus();
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="mvs-rename-title">Version history</div>
        <p className="mvs-versions-note">Saved every 10 minutes while you work. Keeps the last {MAX_VERSIONS}.</p>
        <form
          className="mvs-versions-save"
          onSubmit={(e) => {
            e.preventDefault();
            void onSave(name.trim() || SAVED_VERSION).then(() => {
              setName('');
              setTick((t) => t + 1);
            });
          }}
        >
          <input
            className="mvs-field"
            placeholder="Name this version…"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Version name"
            autoFocus
          />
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
            <li className="mvs-rename-more">No versions yet. Name one above to save it now.</li>
          ) : (
            list.map((v) => (
              <li key={v.id} className={`mvs-versions-row${v.name ? ' is-named' : ''}${v.id === look ? ' is-shown' : ''}`} onClick={() => setLook(v.id)}>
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
        {/* The picture under the list: the rows stay put when one is clicked, so a double-click to rename lands. */}
        {shown && <VersionLook v={shown} />}
      </div>
    </div>
  );
}
