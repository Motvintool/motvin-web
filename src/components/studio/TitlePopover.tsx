'use client';

import { useEffect, useRef, useState } from 'react';
import { MenuList } from './MenuBar';

type Folder = { id: string; name: string };

/**
 * The name in the middle of the top bar. Click it for a small card with the file's Name and
 * Folder, like Framer's project title.
 */
export function TitlePopover({
  title,
  onRename,
  folders,
  folderId,
  onFolder,
  onCreateFolder,
}: {
  title: string;
  onRename: (next: string) => void;
  /** Folders to move the file into; leave out when there's no file (then only the name shows). */
  folders?: Folder[] | null;
  folderId?: string | null;
  onFolder?: (id: string | null) => void;
  /** Makes a folder with this name and moves the file into it. */
  onCreateFolder?: (name: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(title);
  const [folderOpen, setFolderOpen] = useState(false);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Latest typed name and rename callback, so closing the card (click away) still keeps the name.
  const latest = useRef({ draft, title, onRename });
  useEffect(() => {
    latest.current = { draft, title, onRename };
  });

  useEffect(() => {
    if (!open) return;
    inputRef.current?.select();
    const away = (e: PointerEvent) => {
      if (boxRef.current?.contains(e.target as Node)) return;
      const { draft: typed, title: was, onRename: rename } = latest.current;
      const next = typed.trim();
      if (next && next !== was) rename(next);
      setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  const keep = () => {
    // An emptied name becomes Untitled, like Figma's.
    const next = draft.trim() || 'Untitled';
    if (next !== title) onRename(next);
    else setDraft(title);
  };
  const folderName = folders?.find((f) => f.id === folderId)?.name ?? 'No folder';

  return (
    <div className="mvs-title-wrap" ref={boxRef}>
      <button
        type="button"
        className={`mvs-title-btn${open ? ' is-open' : ''}`}
        aria-expanded={open}
        onClick={() => {
          setDraft(title);
          setFolderOpen(false);
          setOpen((v) => !v);
        }}
      >
        {title}
      </button>
      {open && (
        <div className="mvs-title-card" role="dialog" aria-label="File details">
          <label className="mvs-title-row">
            <span>Name</span>
            <input
              ref={inputRef}
              value={draft}
              spellCheck={false}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={keep}
              onKeyDown={(e) => {
                e.stopPropagation(); // typing never triggers editor shortcuts
                if (e.key === 'Enter') {
                  keep();
                  setOpen(false);
                } else if (e.key === 'Escape') {
                  setDraft(title);
                  setOpen(false);
                }
              }}
            />
          </label>
          {folders && onFolder && (
            <div className="mvs-title-row">
              <span>Folder</span>
              <div className="mvs-title-folder">
                <button
                  type="button"
                  className="mvs-title-select"
                  aria-haspopup="menu"
                  aria-expanded={folderOpen}
                  onClick={() => {
                    setNewFolder(null);
                    setFolderOpen((v) => !v);
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3.5 7.5A2 2 0 015.5 5.5h3.6c.5 0 1 .2 1.4.6l1.4 1.4h6.6a2 2 0 012 2V17a2 2 0 01-2 2h-13a2 2 0 01-2-2z" />
                  </svg>
                  <span className="mvs-title-select-text">{folderName}</span>
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M8 10l4 4 4-4" />
                  </svg>
                </button>
                {folderOpen && newFolder === null && (
                  <div className="mvs-menu-pop mvs-title-folders" role="menu">
                    <MenuList
                      onDone={() => setFolderOpen(false)}
                      items={[
                        { label: 'No folder', checked: !folderId, onSelect: () => onFolder(null) },
                        ...(folders.length ? [{ kind: 'separator' as const }] : []),
                        ...folders.map((f) => ({ label: f.name, checked: f.id === folderId, onSelect: () => onFolder(f.id) })),
                        ...(onCreateFolder
                          ? [
                              { kind: 'separator' as const },
                              {
                                label: 'New folder…',
                                checked: false,
                                onSelect: () => {
                                  setNewFolder('');
                                  setFolderOpen(true);
                                },
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>
                )}
                {newFolder !== null && onCreateFolder && (
                  <div className="mvs-menu-pop mvs-title-folders mvs-title-newfolder">
                    <input
                      autoFocus
                      value={newFolder}
                      placeholder="Folder name"
                      aria-label="New folder name"
                      spellCheck={false}
                      onChange={(e) => setNewFolder(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter' && newFolder.trim()) {
                          const nameNow = newFolder.trim();
                          setNewFolder(null);
                          setFolderOpen(false);
                          void onCreateFolder(nameNow);
                        } else if (e.key === 'Escape') {
                          setNewFolder(null);
                          setFolderOpen(false);
                        }
                      }}
                    />
                    <span className="mvs-title-newfolder-hint">Enter to create</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
