'use client';

import { useCallback, useEffect, useState } from 'react';
import { bringLibraries } from '@/lib/studio/fileDown';
import { getLibraries, listLibraries, onFilesChange, publishLibrary } from '@/lib/studio/files';
import { emptyLibrary, libraryInfo, sameLibrary, type Library, type LibraryInfo } from '@/lib/studio/libraries';
import { Section } from './EditPanel';

const PAGE = 20;
const count = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '');
/** "2 styles, 1 component". */
const holds = (i: LibraryInfo) =>
  [
    count(i.styles, 'style'),
    count(i.variables, 'variable'),
    count(i.components, 'component'),
    i.brushes === 1 ? '1 brush' : i.brushes ? `${i.brushes} brushes` : '',
  ]
    .filter(Boolean)
    .join(', ') || 'Nothing yet';

/** The libraries a file uses that were published again (or are gone) since it took them. */
export function useLibraryNews(owner: string, used: Library[]): { fresh: Library[] } {
  const [news, setNews] = useState<{ fresh: Library[] }>({ fresh: [] });
  const ids = used.map((l) => l.id).join();
  useEffect(() => {
    let on = true;
    let timer = 0;
    const look = () => {
      if (!ids) return setNews((n) => (n.fresh.length ? { fresh: [] } : n));
      // (One published again on another computer, in a file never opened here: it comes down now.)
      void bringLibraries(owner, ids.split(','), Object.fromEntries(used.map((u) => [u.id, u.at])))
        .catch(() => {})
        .then(() => getLibraries(owner, ids.split(',')))
        .then((now) => {
          if (!on) return;
          const fresh = now.filter((l) => used.some((u) => u.id === l.id && u.at < l.at && !sameLibrary(u, l)));
          setNews((n) => (n.fresh.map((l) => l.at).join() === fresh.map((l) => l.at).join() ? n : { fresh }));
        })
        .catch(() => {});
    };
    // (Every save here says so too: many in a row are one look.)
    const soon = () => {
      clearTimeout(timer);
      timer = window.setTimeout(look, 400);
    };
    look();
    const off = onFilesChange(soon);
    return () => {
      on = false;
      clearTimeout(timer);
      off();
    };
  }, [owner, ids, used]);
  return news;
}

/** With nothing picked: the libraries this file uses, and what's waiting to be updated. */
export function LibrariesSection({
  used,
  fresh,
  onOpen,
  onUpdate,
}: {
  used: Library[];
  fresh: Library[];
  onOpen: () => void;
  onUpdate: (list: Library[]) => void;
}) {
  return (
    <Section title="Libraries">
      <button type="button" className="mvs-side-btn mvs-side-btn--wide" onClick={onOpen}>
        {used.length ? `Open libraries (${used.length})` : 'Open libraries'}
      </button>
      {fresh.length > 0 && (
        <button type="button" className="mvs-side-btn mvs-side-btn--wide mvs-side-btn--primary" onClick={() => onUpdate(fresh)}>
          {fresh.length === 1 ? 'Update available' : `${fresh.length} updates available`}
        </button>
      )}
    </Section>
  );
}

/**
 * Libraries, like Figma's: publish this file's styles, variables, components and brushes, and add what other files
 * published. Lists a page of files at a time.
 */
export function LibrariesPanel({
  owner,
  fileId,
  make,
  used,
  fresh,
  onUse,
  onUpdate,
  onDone,
  onClose,
}: {
  owner: string;
  fileId: string;
  /** What this file would publish now. */
  make: () => Library;
  used: Library[];
  fresh: Library[];
  /** The libraries this file uses from now on. */
  onUse: (list: Library[]) => void;
  onUpdate: (list: Library[]) => void;
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [found, setFound] = useState<{ items: LibraryInfo[]; total: number } | null>(null);
  const [mine, setMine] = useState<Library | null | undefined>(undefined);
  const [draft] = useState(make);
  const load = useCallback(() => {
    void listLibraries({ owner, search: query, not: fileId, limit: shown })
      .then(setFound)
      .catch(() => setFound({ items: [], total: 0 }));
    void getLibraries(owner, [fileId])
      .then((l) => setMine(l[0] ?? null))
      .catch(() => setMine(null));
  }, [owner, fileId, query, shown]);
  useEffect(() => {
    load();
    return onFilesChange(load);
  }, [load]);
  const info = libraryInfo(draft);
  const nothing = emptyLibrary(draft);
  const same = !!mine && sameLibrary(mine, draft);
  const publish = async (library: Library | null) => {
    try {
      const saved = await publishLibrary(owner, fileId, library);
      if (!saved) return onDone('Could not publish this file');
      setMine(library);
      onDone(library ? (mine ? 'Changes published' : 'Published. Other files can use it now') : 'Unpublished');
    } catch {
      onDone('Could not publish this file');
    }
  };
  const add = async (id: string) => {
    try {
      await bringLibraries(owner, [id]);
    } catch (e) {
      return onDone((e as Error).message);
    }
    const [l] = await getLibraries(owner, [id]).catch(() => []);
    if (!l) return onDone('That library is gone');
    onUse([...used.filter((u) => u.id !== id), l]);
  };
  // The ones in use come first (also when they were unpublished since), then the others found.
  const needle = query.trim().toLowerCase();
  const rows = [
    ...used.filter((l) => l.name.toLowerCase().includes(needle)).map((l) => ({ info: libraryInfo(l), on: true })),
    ...(found?.items ?? []).filter((i) => !used.some((u) => u.id === i.id)).map((i) => ({ info: i, on: false })),
  ];
  return (
    <div className="mvs-rename-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="mvs-menu-pop mvs-lib-pop"
        role="dialog"
        aria-label="Libraries"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
        }}
      >
        <div className="mvs-lib-head">
          <div className="mvs-rename-title">Libraries</div>
          <button type="button" className="mvs-icon-btn" aria-label="Close" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="mvs-lib-row">
          <span>
            <b>This file</b>
            <em>{nothing ? 'Add a style, variable, component or brush to publish' : holds(info)}</em>
          </span>
          {mine && (
            <button type="button" className="mvs-side-btn" onClick={() => void publish(null)}>
              Unpublish
            </button>
          )}
          {mine !== undefined && (
            <button type="button" className="mvs-side-btn mvs-side-btn--primary" disabled={nothing || same} onClick={() => void publish(draft)}>
              {same ? 'Published' : mine ? 'Publish changes' : 'Publish'}
            </button>
          )}
        </div>
        <input
          autoFocus
          className="mvs-field"
          placeholder="Search files"
          aria-label="Search libraries"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(PAGE);
          }}
        />
        <div className="mvs-lib-list">
          {rows.map(({ info: i, on }) => {
            const next = fresh.find((l) => l.id === i.id);
            return (
              <div key={i.id} className="mvs-lib-row">
                <span>
                  <b>{i.name}</b>
                  <em>{holds(i)}</em>
                </span>
                {next && (
                  <button type="button" className="mvs-side-btn mvs-side-btn--primary" onClick={() => onUpdate([next])}>
                    Update
                  </button>
                )}
                <button type="button" className="mvs-side-btn" onClick={() => (on ? onUse(used.filter((u) => u.id !== i.id)) : void add(i.id))}>
                  {on ? 'Remove' : 'Add'}
                </button>
              </div>
            );
          })}
          {found && !rows.length && <p className="mvs-lib-none">{needle ? 'Nothing matches.' : 'No other file is published yet.'}</p>}
          {found && found.total > found.items.length && (
            <button type="button" className="mvs-side-btn mvs-side-btn--wide" onClick={() => setShown((n) => n + PAGE)}>
              Show more
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
