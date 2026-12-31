'use client';

import { masksAsLayers } from '@/lib/studio/masks';
import { textToLayers } from '@/lib/studio/svgText';
import { iconInk, lightColour, useStudioTheme } from '@/lib/studio/theme';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  blankIcon,
  blankLogo,
  createFile,
  deleteFileForever,
  duplicateFile,
  emptyTrash,
  listFiles,
  listProjects,
  onFilesChange,
  addFromMot,
  readSettings,
  restoreFile,
  setFavourite,
  trashFile,
  TRASH_DAYS,
  updateFile,
  writeSettings,
  getFile,
  type FileRow,
  type FileSort,
  type StudioFile,
  type StudioProject,
} from '@/lib/studio/files';
import type { Cover } from '@/lib/studio/cover';
import { bringCovers, CantBring, wholeFile } from '@/lib/studio/fileDown';
import { fadeTo, pageReady, pageStarted } from '@/lib/studio/pageFade';
import { useOnline } from '@/lib/studio/online';
import { usePageTitle } from '@/lib/studio/pageTitle';
import { makePictures, usePictures } from '@/lib/studio/pictures';
import { noteShown } from '@/lib/studio/shown';
import { StorageFullError } from '@/lib/studio/browserStore';
import { downloadMot, motName, readMot } from '@/lib/studio/mot';
import { backupToDrive, connectDrive, driveAvailable, saveFileToDrive } from '@/lib/studio/google';
import { exportSvg, fileHref, slugName, studioHref } from '@/lib/studio/share';
import { parseSvg } from '@/lib/studio/svgDoc';
import { prettifySvg } from '@/lib/studio/tidy';
import {
  ConfirmDialog,
  DriveLogo,
  I,
  Popover,
  PopoverPanel,
  relTime,
  thumbUrl,
  Toast,
  ToolTile,
  SkeletonFiles,
  useDriveKnown,
  useDriveState,
  useToast,
  type ConfirmRequest,
  type MenuItem,
} from './common';
import { useNear } from './useNear';
import { NameInput, NEW_PROJECT_EVENT, StudioShell } from './StudioShell';

/**
 * Motvin Studio home (/studio): your files as a grid or list, with projects,
 * templates and trash. Files live in this browser for now (see lib/studio/files).
 */

type View = 'files' | 'favourites' | 'templates' | 'trash';
const PAGE = 48;
/** Pictures the page waits for (a moment) before it first shows, so it opens complete: about a screen of them. */
const FIRST = 12;
const NO_FILES: FileRow[] = [];

/** A picture as an address, made once for each ink. */
const urls = new WeakMap<Cover, Map<string, string | null>>();
function pictureUrl(c: Cover, dark: boolean, ink: string): string | null {
  const key = `${dark} ${ink}`;
  const known = urls.get(c) ?? new Map<string, string | null>();
  if (!known.has(key)) known.set(key, thumbUrl((dark && c.dark) || c.source, ink));
  urls.set(c, known);
  return known.get(key)!;
}
const SIZES = [16, 20, 24, 32, 48];
const SORTS: { value: FileSort; label: string }[] = [
  { value: 'updated', label: 'Last modified' },
  { value: 'created', label: 'Date created' },
  { value: 'name', label: 'Name' },
];

export function StudioHome({ owner, view, projectId }: { owner: string; view: View; projectId: string | null }) {
  const router = useRouter();
  const [files, setFiles] = useState<FileRow[]>(NO_FILES);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const [loaded, setLoaded] = useState(false);
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [search, setSearch] = useState('');
  // Read in the browser after the first paint (the server has no settings), so hydration matches.
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [sort, setSort] = useState<FileSort>('updated');
  const [sortDesc, setSortDesc] = useState(false);
  useEffect(() => {
    const saved = readSettings();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage exists only after mount
    setLayout(saved.view);
    setSort(saved.sort);
    setSortDesc(saved.sortDesc);
  }, []);
  const [createOpen, setCreateOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  // One kind of file, Vector: icons and logos live together (the editor switches a file between them).
  const tool = 'all' as const;
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [moveFor, setMoveFor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [dragging, setDragging] = useState(false);
  const [toast, showToast] = useToast();
  const online = useOnline();
  const fileInput = useRef<HTMLInputElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const scope = view === 'trash' ? 'trash' : view === 'favourites' ? 'favourites' : (projectId ?? 'all');
  const project = projects.find((p) => p.id === projectId) ?? null;

  const shown = useRef(false);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    const [page, p] = await Promise.all([listFiles({ owner, scope, tool, search, sort, desc: sortDesc, offset: 0, limit }), listProjects(owner)]);
    if (!shown.current) {
      shown.current = true;
      await Promise.race([makePictures(owner, page.items.slice(0, FIRST)), new Promise((r) => setTimeout(r, 250))]);
    }
    if (mine !== latest.current) return; // (asked again since: that one has the newer list)
    setFiles(page.items);
    setTotal(page.total);
    setProjects(p);
    setLoaded(true);
    // (The grey page shows as many next time.)
    if (!search) noteShown(projectId ?? view, page.total, p.map((x) => x.id)); // prettier-ignore
  }, [owner, scope, tool, search, sort, sortDesc, limit, projectId, view]);

  useEffect(() => {
    if (view === 'templates') return;
    const run = () => void load().catch(() => showToast('Could not read your files in this browser.'));
    run();
    return onFilesChange(run);
  }, [load, view, showToast]);

  // Another place (Trash, a project): a fresh search box, so an old query can't hide its files.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the place comes from the address
    setSearch('');
  }, [view, projectId]);

  // "/" focuses search, like most design tools.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // Coming back from a file: fade to the files once they are here.
  useLayoutEffect(() => {
    if (loaded) pageReady();
    else pageStarted();
  }, [loaded]);

  /* --------------------------------------------------------- actions */

  const open = (f: FileRow, newTab = false) => {
    const href = `/studio/icon/${f.id}`;
    if (newTab) window.open(href, '_blank', 'noopener');
    else fadeTo(() => router.push(href));
  };

  /** A new Vector file: a free canvas with a first artboard; the editor can turn it into a pixel-grid icon. */
  const newVector = async () => {
    const file = await createFile(owner, { name: 'Untitled', source: blankLogo(), tool: 'logo', projectId });
    fadeTo(() => router.push(`/studio/icon/${file.id}`));
  };

  const newIcon = async (size = readSettings().defaultSize) => {
    const s = readSettings();
    const file = await createFile(owner, { name: 'Untitled', source: blankIcon(size, s.defaultStroke), projectId });
    fadeTo(() => router.push(`/studio/icon/${file.id}`));
  };

  // N makes a new icon and ⌘O imports SVG files, as the empty page's quick-start list shows.
  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || view === 'trash') return;
    const mod = e.metaKey || e.ctrlKey;
    if (!mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      void newVector();
    } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      fileInput.current?.click();
    }
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => onShortcut(e);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const importFiles = async (list: FileList | File[]) => {
    const svgs = Array.from(list).filter((f) => f.type === 'image/svg+xml' || f.name.toLowerCase().endsWith('.svg'));
    const mots = Array.from(list).filter((f) => f.name.toLowerCase().endsWith('.mot'));
    const all = svgs.length + mots.length;
    if (!all) {
      showToast('Drop SVG or .mot files to add them');
      return;
    }
    let added = 0;
    for (const f of mots) {
      try {
        await addFromMot(owner, await readMot(f), projectId);
        added++;
      } catch (e) {
        if (e instanceof StorageFullError) throw e; // (no room for the rest either)
        if (all === 1) return showToast((e as Error).message);
      }
    }
    for (const f of svgs) {
      // Text from another app's SVG becomes Motvin text (the editor draws only its own).
      const text = await textToLayers(await f.text());
      if (!parseSvg(text).root) continue;
      await createFile(owner, { name: f.name.replace(/\.svg$/i, '').trim() || 'Untitled', source: prettifySvg(masksAsLayers(text)), tool: 'logo', projectId });
      added++;
    }
    showToast(added ? `Added ${added} file${added === 1 ? '' : 's'}` : 'Studio can’t read those files');
  };

  /** All of a file, for what needs its drawing: one that's only in Drive comes down first. */
  const whole = async (f: FileRow): Promise<StudioFile> => {
    if (!f.whole) showToast(`Getting “${f.name}” from Google Drive…`);
    const all = await (f.whole ? getFile : wholeFile)(owner, f.id);
    if (!all) throw new Error('This file isn’t here any more.');
    return all;
  };
  /** Does it with the whole file; says so when it can't come down. */
  const withWhole = (f: FileRow, work: (all: StudioFile) => unknown) =>
    void whole(f)
      .then(work)
      .catch((e) => showToast((e as Error).message));

  const svgOf = (f: StudioFile) => exportSvg(parseSvg(f.source));

  const download = (f: StudioFile) => {
    const url = URL.createObjectURL(new Blob([svgOf(f)], { type: 'image/svg+xml' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${slugName(f.name)}.svg` });
    a.click();
    URL.revokeObjectURL(url);
  };

  /** Move to project…: the same list in both views, with a tick on where it is and a word when it's moved. */
  const moveItems = (f: FileRow): MenuItem[] => [
    {
      label: 'My files (no project)',
      checked: f.projectId === null,
      onSelect: () => void updateFile(owner, f.id, { projectId: null }, { touch: false }).then(() => showToast('Moved to My files')),
    },
    ...projects.map((p) => ({
      label: `${p.name}`,
      checked: f.projectId === p.id,
      onSelect: () => void updateFile(owner, f.id, { projectId: p.id }, { touch: false }).then(() => showToast(`Moved to ${p.name}`)),
    })),
  ];

  // A link to a copy of the whole file; one too big for an address links to its first artboard instead.
  const shareLink = async (from: FileRow) => {
    const f = await whole(from);
    return `${window.location.origin}${(await fileHref(f)) ?? studioHref(svgOf(f), f.name)}`;
  };

  const copyLink = async (f: FileRow) => {
    try {
      const link = shareLink(f);
      // The clipboard write starts in the click (Safari asks for that); the text arrives when it's ready.
      await navigator.clipboard
        .write([new ClipboardItem({ 'text/plain': link.then((t) => new Blob([t], { type: 'text/plain' })) })])
        .catch(async () => navigator.clipboard.writeText(await link));
      showToast('Link copied — it opens a copy of this file');
    } catch (e) {
      showToast(e instanceof CantBring ? e.message : 'Could not copy the link');
    }
  };

  const toDrive = async (f: StudioFile) => {
    try {
      showToast('Saving to Google Drive…');
      await saveFileToDrive(f, svgOf(f));
      showToast(`Saved “${f.name}.svg” to Motvin Studio in Google Drive`);
    } catch (e) {
      showToast((e as Error).message);
    }
  };

  /** Where files are kept: deleting one for good takes it from all of it. */
  const kept = useDriveState(owner).account ? 'this browser and Google Drive' : 'this browser';
  const menuItems = (f: FileRow): MenuItem[] =>
    view === 'trash'
      ? [
          { label: 'Restore', onSelect: () => void restoreFile(owner, f.id).then(() => showToast(`Restored “${f.name}”`)) },
          null,
          {
            label: 'Delete forever',
            danger: true,
            onSelect: () =>
              setConfirm({
                title: `Delete “${f.name}” forever?`,
                body: `It is removed from ${kept} and cannot be brought back.`,
                action: 'Delete forever',
                danger: true,
                onConfirm: () => void deleteFileForever(owner, f.id),
              }),
          },
        ]
      : [
          { label: 'Open', onSelect: () => open(f) },
          { label: 'Open in new tab', onSelect: () => open(f, true) },
          null,
          {
            label: f.favourite ? 'Remove from favourites' : 'Add to favourites',
            onSelect: () => void setFavourite(owner, f.id, !f.favourite),
          },
          { label: 'Rename', onSelect: () => setRenaming(f.id) },
          {
            label: 'Duplicate',
            onSelect: () => withWhole(f, () => duplicateFile(owner, f.id).then((copy) => showToast(copy ? 'Duplicated' : 'Could not duplicate this file'))),
          },
          { label: 'Move to project…', onSelect: () => setMoveFor(f.id) },
          null,
          { label: 'Download SVG', onSelect: () => withWhole(f, download) },
          { label: 'Save local copy', onSelect: () => withWhole(f, (all) => downloadMot(all).then(() => showToast(`Saved “${motName(f.name)}”`))) },
          { label: 'Copy share link', onSelect: () => void copyLink(f) },
          ...(driveAvailable ? [{ label: 'Save to Google Drive', onSelect: () => withWhole(f, toDrive) }] : []),
          null,
          { label: 'Move to Trash', danger: true, onSelect: () => void trashFile(owner, f.id).then(() => showToast(`Moved “${f.name}” to Trash`)) },
        ];

  const setLayoutSaved = (v: 'grid' | 'list') => {
    setLayout(v);
    writeSettings({ view: v });
  };
  const setSortSaved = (v: FileSort, desc = false) => {
    setSort(v);
    setSortDesc(desc);
    writeSettings({ sort: v, sortDesc: desc });
  };
  /** A list column header: click sorts by it, a second click turns the order round, like Figma's list view. */
  const header = (by: FileSort, label: string) => {
    const on = sort === by;
    return (
      <span role="columnheader" aria-sort={on ? (sortDesc ? 'descending' : 'ascending') : 'none'}>
        <button type="button" className={`sth-col-sort${on ? ' is-on' : ''}`} onClick={() => setSortSaved(by, on && !sortDesc)}>
          {label}
          {on && <span aria-hidden="true">{sortDesc ? ' ↓' : ' ↑'}</span>}
        </button>
      </span>
    );
  };

  const title = view === 'trash' ? 'Trash' : view === 'favourites' ? 'Favourites' : view === 'templates' ? 'Templates' : project ? project.name : 'My files';
  const active = view === 'files' ? (projectId ?? 'files') : view;
  const { resolved: shade } = useStudioTheme();
  // More of them as you scroll down, and pictures only for the ones you get to.
  const body = useRef<HTMLElement>(null);
  const more = files.length < total;
  const showMore = useCallback(() => setLimit((l) => l + PAGE), []);
  const near = useNear(
    body,
    useMemo(() => [files, layout, view], [files, layout, view]),
    more ? showMore : null,
  );
  const seen = useMemo(() => files.filter((f) => near.has(f.id)), [files, near]);
  const pictures = usePictures(owner, seen);
  const thumbs = useMemo(
    () =>
      new Map(
        files.map((f) => {
          const made = pictures.get(f.id);
          const c = made?.cover;
          const bg = c?.bg ?? null;
          const ink = iconInk(bg ? (lightColour(bg) ? 'light' : 'dark') : shade);
          return [
            f.id,
            {
              // (Still being drawn.)
              wait: !made,
              url: c ? pictureUrl(c, shade === 'dark', ink) : null,
              fill: c?.fill,
              back: bg ? { background: bg, color: ink } : undefined,
            },
          ];
        }),
      ),
    [files, shade, pictures],
  );

  // Pictures of the files on the page that aren't on this computer come down, like Figma's (the files don't).
  useEffect(() => {
    void bringCovers(owner, seen);
  }, [owner, seen, online]);

  // The tab says which view is open, like Figma's "Drafts – Figma".
  usePageTitle(`${title} · Motvin Studio`);

  /* ---------------------------------------------------------- render */

  return (
    <StudioShell
      owner={owner}
      active={active}
      search={
        <label className="sth-side-search-box">
          <I.search />
          <input
            ref={searchRef}
            type="search"
            value={search}
            placeholder="Search…"
            aria-label="Search files"
            spellCheck={false}
            onChange={(e) => {
              setSearch(e.target.value);
              // Templates has no files to filter: searching takes you to your files.
              if (view === 'templates') router.push('/studio');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearch('');
                e.currentTarget.blur();
              }
            }}
          />
        </label>
      }
    >
      <header className="sth-head">
        <div className="sth-head-left">
          <h1 className="sth-title">{title}</h1>
        </div>
        <div className="sth-head-right">
          {view !== 'templates' && (
            <>
              <div className="sth-seg" role="radiogroup" aria-label="Layout">
                <button
                  type="button"
                  role="radio"
                  aria-checked={layout === 'grid'}
                  aria-label="Grid"
                  className={layout === 'grid' ? 'is-on' : ''}
                  onClick={() => setLayoutSaved('grid')}
                >
                  <I.grid />
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={layout === 'list'}
                  aria-label="List"
                  className={layout === 'list' ? 'is-on' : ''}
                  onClick={() => setLayoutSaved('list')}
                >
                  <I.list />
                </button>
              </div>
              <div className="sth-rel">
                <button type="button" className="sth-btn sth-btn--soft" onClick={() => setSortOpen((v) => !v)} aria-haspopup="menu" aria-expanded={sortOpen}>
                  {sort === 'updated' && view === 'trash' ? 'Date deleted' : SORTS.find((s) => s.value === sort)?.label}
                  <I.chevron />
                </button>
                <Popover
                  open={sortOpen}
                  onClose={() => setSortOpen(false)}
                  items={SORTS.map((s) => ({
                    label: s.value === 'updated' && view === 'trash' ? 'Date deleted' : `${s.label}`,
                    checked: sort === s.value,
                    onSelect: () => setSortSaved(s.value),
                  }))}
                />
              </div>
            </>
          )}
          {view === 'trash' ? (
            <button
              type="button"
              className="sth-btn sth-btn--soft"
              disabled={!total}
              onClick={() =>
                setConfirm({
                  title: 'Empty Trash?',
                  body: total === 1 ? `The file in Trash is removed from ${kept} for good.` : `All ${total} files in Trash are removed from ${kept} for good.`,
                  action: 'Empty Trash',
                  danger: true,
                  onConfirm: () => void emptyTrash(owner).then((n) => showToast(`Deleted ${n} file${n === 1 ? '' : 's'}`)),
                })
              }
            >
              Empty Trash
            </button>
          ) : (
            <div className="sth-rel">
              <button
                type="button"
                className="sth-btn sth-btn--primary sth-create"
                aria-haspopup="menu"
                aria-expanded={createOpen}
                onClick={() => setCreateOpen((v) => !v)}
              >
                <I.plus />
                Create
                <I.chevron />
              </button>
              <PopoverPanel open={createOpen} onClose={() => setCreateOpen(false)} className="sth-create-pop">
                <button
                  type="button"
                  role="menuitem"
                  className="sth-create-item"
                  onClick={() => {
                    setCreateOpen(false);
                    void newVector();
                  }}
                >
                  <ToolTile tool="icon" />
                  <span className="sth-create-text">
                    <strong>Vector</strong>
                    <small>Icons and logos on a free canvas</small>
                  </span>
                </button>
                <div className="sth-pop-sep" />
                <button
                  type="button"
                  role="menuitem"
                  className="sth-create-item"
                  onClick={() => {
                    setCreateOpen(false);
                    fileInput.current?.click();
                  }}
                >
                  <ToolTile tool="import" />
                  <span className="sth-create-text">
                    <strong>Import</strong>
                    <small>Bring in SVG files</small>
                  </span>
                </button>
              </PopoverPanel>
            </div>
          )}
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".svg,image/svg+xml,.mot"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void importFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </header>

      {view === 'files' && <DriveNudge owner={owner} onDone={showToast} />}

      <section
        ref={body}
        className={`sth-body${dragging ? ' is-dragging' : ''}`}
        onDragOver={(e) => {
          if (view === 'trash' || view === 'templates') return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (view !== 'trash' && view !== 'templates') void importFiles(e.dataTransfer.files);
        }}
      >
        {view === 'templates' ? (
          <Templates onNew={(s) => void newIcon(s)} onLibrary={() => router.push('/icons')} onImport={() => fileInput.current?.click()} />
        ) : !loaded ? (
          <SkeletonFiles />
        ) : files.length === 0 ? (
          <Empty
            view={view}
            searching={Boolean(search)}
            onCreate={() => void newVector()}
            onImport={() => fileInput.current?.click()}
            onProject={() => window.dispatchEvent(new Event(NEW_PROJECT_EVENT))}
            onLibrary={() => router.push('/icons')}
          />
        ) : layout === 'grid' ? (
          <div className="sth-grid">
            {files.map((f) => (
              <article
                key={f.id}
                data-file={f.id}
                className={`sth-card${menuFor === f.id ? ' is-menu' : ''}${f.arriving && !f.coverId && f.from?.cover ? ' is-arriving' : ''}`}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.target === e.currentTarget && view !== 'trash') open(f);
                }}
                onDoubleClick={() => view !== 'trash' && open(f)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenuFor(f.id);
                }}
              >
                <button
                  type="button"
                  className="sth-thumb"
                  style={thumbs.get(f.id)?.back}
                  onClick={() => (view === 'trash' ? setMenuFor(f.id) : open(f))}
                  aria-label={`Open ${f.name}`}
                >
                  {f.arriving && !f.coverId ? (
                    f.from?.cover && online ? (
                      <span className="sth-thumb-wait" />
                    ) : (
                      <span className="sth-thumb-empty">No preview yet</span>
                    )
                  ) : thumbs.get(f.id)?.wait ? (
                    <span className="sth-thumb-wait" />
                  ) : thumbs.get(f.id)?.url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local SVG preview (data URL)
                    <img className={thumbs.get(f.id)!.fill ? 'is-fill' : undefined} src={thumbs.get(f.id)!.url!} alt="" />
                  ) : null}
                </button>
                {view !== 'trash' && (
                  <button
                    type="button"
                    className={`sth-star sth-star--card${f.favourite ? ' is-on' : ''}`}
                    aria-label={f.favourite ? `Remove ${f.name} from favourites` : `Add ${f.name} to favourites`}
                    aria-pressed={Boolean(f.favourite)}
                    onClick={(e) => {
                      e.stopPropagation();
                      void setFavourite(owner, f.id, !f.favourite);
                    }}
                  >
                    <I.star />
                  </button>
                )}
                <div className="sth-card-meta">
                  <ToolTile tool="icon" size={28} />
                  <div className="sth-card-text">
                    {renaming === f.id ? (
                      <NameInput
                        initial={f.name}
                        onDone={(v) => {
                          setRenaming(null);
                          if (v) void updateFile(owner, f.id, { name: v }, { touch: false });
                        }}
                      />
                    ) : (
                      <h3
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if (view !== 'trash') setRenaming(f.id);
                        }}
                        title={f.name}
                      >
                        {f.name}
                      </h3>
                    )}
                    <p>
                      {view === 'trash' ? `Deleted ${relTime(f.trashedAt ?? f.updatedAt)}` : `Edited ${relTime(f.updatedAt)}`}
                      {!projectId && view !== 'trash' && f.projectId && projects.find((p) => p.id === f.projectId)
                        ? ` · ${projects.find((p) => p.id === f.projectId)!.name}`
                        : ''}
                    </p>
                  </div>
                </div>
                <div className="sth-card-more">
                  <button type="button" className="sth-icon-btn" aria-label={`${f.name} options`} onClick={() => setMenuFor(menuFor === f.id ? null : f.id)}>
                    <I.more />
                  </button>
                  <Popover open={menuFor === f.id} onClose={() => setMenuFor(null)} items={menuItems(f)} />
                  <Popover open={moveFor === f.id} onClose={() => setMoveFor(null)} items={moveItems(f)} />
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="sth-table" role="table">
            <div className="sth-row sth-row--head" role="row">
              {header('name', 'Name')}
              <span role="columnheader">Project</span>
              {header('updated', view === 'trash' ? 'Deleted' : 'Edited')}
              {header('created', 'Created')}
              <span />
            </div>
            {files.map((f) => (
              <div
                key={f.id}
                data-file={f.id}
                className="sth-row"
                role="row"
                tabIndex={0}
                onKeyDown={(e) => {
                  // Enter on a row opens the file (not while typing a name in it).
                  if (e.key === 'Enter' && e.target === e.currentTarget && view !== 'trash') open(f);
                }}
                onDoubleClick={() => view !== 'trash' && open(f)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenuFor(f.id);
                }}
              >
                <span role="cell" className="sth-row-name">
                  <span className="sth-row-thumb" style={thumbs.get(f.id)?.back}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- local SVG preview (data URL) */}
                    {thumbs.get(f.id)?.url && <img className={thumbs.get(f.id)!.fill ? 'is-fill' : undefined} src={thumbs.get(f.id)!.url!} alt="" />}
                  </span>
                  <ToolTile tool="icon" size={20} />
                  {renaming === f.id ? (
                    <NameInput
                      initial={f.name}
                      onDone={(v) => {
                        setRenaming(null);
                        if (v) void updateFile(owner, f.id, { name: v }, { touch: false });
                      }}
                    />
                  ) : (
                    <button type="button" className="sth-link" onClick={() => view !== 'trash' && open(f)}>
                      {f.name}
                    </button>
                  )}
                  {view !== 'trash' && (
                    <button
                      type="button"
                      className={`sth-star sth-star--row${f.favourite ? ' is-on' : ''}`}
                      aria-label={f.favourite ? `Remove ${f.name} from favourites` : `Add ${f.name} to favourites`}
                      aria-pressed={Boolean(f.favourite)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void setFavourite(owner, f.id, !f.favourite);
                      }}
                    >
                      <I.star />
                    </button>
                  )}
                </span>
                <span role="cell" className="sth-muted">
                  {projects.find((p) => p.id === f.projectId)?.name ?? '—'}
                </span>
                <span role="cell" className="sth-muted">
                  {relTime(view === 'trash' ? (f.trashedAt ?? f.updatedAt) : f.updatedAt)}
                </span>
                <span role="cell" className="sth-muted">
                  {new Date(f.createdAt).toLocaleDateString()}
                </span>
                <span role="cell" className="sth-row-more">
                  <button type="button" className="sth-icon-btn" aria-label={`${f.name} options`} onClick={() => setMenuFor(menuFor === f.id ? null : f.id)}>
                    <I.more />
                  </button>
                  <Popover open={menuFor === f.id} onClose={() => setMenuFor(null)} items={menuItems(f)} />
                  <Popover open={moveFor === f.id} onClose={() => setMoveFor(null)} items={moveItems(f)} />
                </span>
              </div>
            ))}
          </div>
        )}
        {loaded && more && view !== 'templates' && <div className="sth-more" data-more aria-hidden="true" />}
        {dragging && <div className="sth-drop">Drop SVG or .mot files to add them{project ? ` to ${project.name}` : ''}</div>}
      </section>

      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
      <Toast message={toast} />
    </StudioShell>
  );
}

function Empty({
  view,
  searching,
  onCreate,
  onImport,
  onProject,
  onLibrary,
}: {
  view: View;
  searching: boolean;
  onCreate: () => void;
  onImport: () => void;
  onProject: () => void;
  onLibrary: () => void;
}) {
  if (searching)
    return (
      <div className="sth-empty">
        <h2>No files match</h2>
        <p>Try a different name.</p>
      </div>
    );
  if (view === 'favourites')
    return (
      <div className="sth-empty">
        <h2>No favourites yet</h2>
        <p>Star a file to keep it here.</p>
      </div>
    );
  if (view === 'trash')
    return (
      <div className="sth-empty">
        <h2>Trash is empty</h2>
        <p>Files you delete wait here for {TRASH_DAYS} days.</p>
      </div>
    );
  return (
    <div className="sth-start">
      <h2>Get started</h2>
      <div className="sth-start-list">
        <button type="button" className="sth-start-row" onClick={onCreate}>
          <span className="sth-start-icon">
            <I.pen />
          </span>
          <span className="sth-start-text">New vector</span>
          <kbd>N</kbd>
        </button>
        <button type="button" className="sth-start-row" onClick={onImport}>
          <span className="sth-start-icon">
            <I.upload />
          </span>
          <span className="sth-start-text">Import SVG files</span>
          <kbd>{typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘O' : 'Ctrl O'}</kbd>
        </button>
        <span className="sth-start-sep" role="separator" />
        <button type="button" className="sth-start-row" onClick={onProject}>
          <span className="sth-start-icon">
            <I.folderPlus />
          </span>
          <span className="sth-start-text">New project</span>
        </button>
        <button type="button" className="sth-start-row" onClick={onLibrary}>
          <span className="sth-start-icon">
            <I.search />
          </span>
          <span className="sth-start-text">Browse Motvin icons</span>
        </button>
      </div>
    </div>
  );
}

function Templates({ onNew, onLibrary, onImport }: { onNew: (size: number) => void; onLibrary: () => void; onImport: () => void }) {
  return (
    <>
      <h2 className="sth-section-title">Blank icons</h2>
      <div className="sth-grid sth-grid--templates">
        {SIZES.map((s) => (
          <button key={s} type="button" className="sth-template" onClick={() => onNew(s)}>
            <span className="sth-template-art">
              <span className="sth-template-frame" style={{ width: 24 + s * 1.6, height: 24 + s * 1.6 }} />
            </span>
            <strong>
              {s} × {s}
            </strong>
            <small>{s === 24 ? 'The standard UI icon' : s < 24 ? 'Small, dense UI' : 'Large, detailed'}</small>
          </button>
        ))}
      </div>
      <h2 className="sth-section-title">Start from something</h2>
      <div className="sth-grid sth-grid--templates">
        <button type="button" className="sth-template" onClick={onLibrary}>
          <span className="sth-template-art">
            <I.icon />
          </span>
          <strong>A Motvin icon</strong>
          <small>Pick one in the library, then Studio</small>
        </button>
        <button type="button" className="sth-template" onClick={onImport}>
          <span className="sth-template-art">
            <I.upload />
          </span>
          <strong>Your SVG files</strong>
          <small>Import one or many</small>
        </button>
      </div>
    </>
  );
}

/**
 * On My files until Google Drive is connected: one click connects it, so files are kept safe and show up on every
 * computer. Asked here rather than at sign-in, once Studio has been seen; kept connected from then on.
 */
/** Safari clears what a site kept after seven days without a visit. */
const isSafari = () => /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
function DriveNudge({ owner, onDone }: { owner: string; onDone: (message: string) => void }) {
  const known = useDriveKnown(owner);
  const drive = useDriveState(owner);
  const [busy, setBusy] = useState(false);
  if (!driveAvailable || !known || drive.account) return null;
  const connect = async () => {
    setBusy(true);
    try {
      await connectDrive(owner);
      const r = await backupToDrive(owner);
      onDone(r.pulled ? `Google Drive connected · brought in ${r.pulled} file${r.pulled === 1 ? '' : 's'}` : 'Google Drive connected');
    } catch (e) {
      onDone((e as Error).message || 'Google Drive was not connected.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sth-nudge" role="region" aria-label="Google Drive">
      <DriveLogo className="sth-nudge-logo" />
      <strong>Connect Google Drive</strong>
      <span>{isSafari() ? 'Safari can delete files after a week away. Keep yours safe.' : 'Keep your files safe and synced on every computer.'}</span>
      <button type="button" className="sth-btn sth-btn--soft sth-nudge-btn" onClick={() => void connect()} disabled={busy}>
        <svg
          viewBox="0 0 24 24"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M9.785 6l8.215 8.215l-2.054 2.054a5.81 5.81 0 1 1 -8.215 -8.215l2.054 -2.054z" />
          <path d="M4 20l3.5 -3.5" />
          <path d="M15 4l-3.5 3.5" />
          <path d="M20 9l-3.5 3.5" />
        </svg>
        {busy ? 'Connecting…' : 'Connect'}
      </button>
    </div>
  );
}
