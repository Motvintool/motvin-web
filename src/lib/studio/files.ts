import type { Library, LibraryInfo, OwnBrush } from './libraries';
import { askToKeep, commit, OldStudioError, stepAside, storageError, tellOld } from './browserStore';
import { lastAt, projectAt, mergeSides, NOTES, type Gone, type Side } from './backupMerge';
import { fromPieces, piecesOf, sameKept, type Piece, type Split } from './fileParts';
import { fileRows, forgetRows, noting, type FileRow } from './fileRows';
import type { ColourStyle, EffectStyle, TextStyle } from './styles';
import type { Variables } from './variables';
/**
 * Motvin Studio files, kept in this browser (IndexedDB) for now; cloud storage
 * comes later behind the same functions. Every file and project belongs to the
 * signed-in account (`owner` = Firebase uid), so two people on one browser
 * never see each other's work.
 *
 * Lists come a page at a time (offset/limit) and single files by id, like the
 * site's other data files. Components never open the database themselves.
 */

import type { Reference } from './reference';
import { isWhole } from './mot';

/** What a file is: an icon (small) or a logo (any size, with more tools). Snapping is one setting for both. */
export type StudioTool = 'icon' | 'logo';

export type StudioFile = {
  id: string;
  owner: string;
  tool: StudioTool;
  name: string;
  /** The whole document: for icons, the SVG source (the first icon when the file holds several). */
  source: string;
  /** Every icon on the file's canvas, like Figma frames; missing on files with just one icon. */
  frames?: StudioFrame[];
  projectId: string | null;
  createdAt: number;
  updatedAt: number;
  /** When its name, star, project or Trash last changed, and when something in it was saved without counting as an edit (for syncing). */
  notedAt?: number;
  savedAt?: number;
  /** Set when moved to Trash; null while the file is live. */
  trashedAt: number | null;
  /** Only what Drive's list says of it: its drawing is still coming down (a new computer). Never sent up. */
  arriving?: true;
  /**
   * Where the rest of it is in Google Drive, while it's `arriving` or has pages that weren't opened here yet (`away`).
   * This browser's own, never sent. `head`: how much of the .mot opens it; `of`: the .mot its pages' places were read in.
   */
  from?: { mot: string; change?: string; head?: number; of?: string; cover?: string; lib?: LibraryInfo };
  /** It's kept in pieces, each artboard on its own (this browser's own, see fileParts). */
  split?: Split;
  /** Its picture for My files, from Drive, until all of it is here (this browser's own). `dark`: the one for a dark Studio. */
  cover?: { id: string; source: string; dark?: string; bg?: string; fill?: boolean };
  /** Starred, like Figma's favourites: listed under Favourites in the sidebar. */
  favourite?: boolean;
  /** A logo's saved colours (its brand palette), like Illustrator's document swatches. */
  swatches?: string[];
  /** Named colour and text styles, like Figma's (shapes that use one are linked to it). */
  colourStyles?: ColourStyle[];
  textStyles?: TextStyle[];
  /** Named effect styles, like Figma's (shadows, blurs, glows and grain saved by name). */
  effectStyles?: EffectStyle[];
  /** Colour variables, like Figma's: collections, modes, groups and aliases. */
  variables?: Variables;
  /** Stroke brushes made in this file. */
  brushes?: OwnBrush[];
  /** What this file published, for other files to use (Figma's libraries); null once taken back. */
  published?: Library | null;
  /** The libraries this file uses: its own copy of what each held when it was added or last updated. */
  libraries?: Library[];
  /** A placed picture to draw or trace over (logos); kept with the file, never in the SVG. */
  reference?: Reference | null;
  /**
   * Figma's pages: each its own canvas. The open page's artboards are `frames` (its entry here keeps none);
   * missing on files with one page.
   */
  pages?: StudioPage[];
  /** The page open when the file was last saved. */
  pageId?: string;
  /** The artboard shown in My files (Figma's Set as thumbnail); the first one when not set. */
  thumbId?: string | null;
  /** Layout guide styles: saved sets of layout grids, like Figma's. */
  gridStyles?: GridStyle[];
};
/** `w`: how wide the artboard was it was made on; on others its grids are scaled to match. */
export type GridStyle = { id: string; name: string; value: string; w: number };

/** One page of a file: a name, its canvas colour and (unless it is the open one) its artboards. */
export type StudioPage = {
  id: string;
  name: string;
  frames: StudioFrame[];
  bg?: string;
  /** Its artboards are still in Google Drive (this part of the .mot): they come down when the page is opened. */
  away?: [number, number];
};

/** One icon on a file's canvas: its own name and SVG, placed at x/y (in icon pixels) like a Figma frame. */
/** One artboard on the canvas; `free` is a loose layer outside any artboard (no frame of its own, hugs its drawing), like Figma. */
export type StudioFrame = { id: string; name: string; source: string; x: number; y: number; free?: boolean };

export type StudioProject = {
  id: string;
  owner: string;
  name: string;
  createdAt: number;
  /** When it was last renamed. */
  notedAt?: number;
};

export type FileSort = 'updated' | 'created' | 'name';

export type FileQuery = {
  owner: string;
  /** 'all' = every live file; 'favourites' = starred live files; a project id = that project; 'trash' = trashed files. */
  scope: 'all' | 'favourites' | 'trash' | string;
  /** Only files made with this tool; 'all' (default) = every tool. */
  tool?: StudioTool | 'all';
  search?: string;
  sort?: FileSort;
  /** The other way round: Z–A, oldest first. */
  desc?: boolean;
  offset?: number;
  limit?: number;
};

export type { FileRow } from './fileRows';
export type FilePage = { items: FileRow[]; total: number };

const DB_NAME = 'motvin-studio';
/** (2: big files in pieces. A tab from before can't read those: it's told to reload.) */
const DB_VERSION = 2;
const FILES = 'files';
const PIECES = 'pieces';
const PROJECTS = 'projects';
/** Trashed files are deleted for good after this long. */
export const TRASH_DAYS = 30;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser has no local storage for files.'));
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES, { keyPath: 'id' }).createIndex('owner', 'owner');
      if (!db.objectStoreNames.contains(PIECES)) db.createObjectStore(PIECES, { keyPath: 'id' }).createIndex('file', 'file');
      if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' }).createIndex('owner', 'owner');
    };
    request.onsuccess = () => {
      stepAside(request.result);
      resolve(request.result);
    };
    request.onerror = () => {
      dbPromise = null;
      const error = storageError(request.error ?? new Error('Could not open local storage.'));
      if (error instanceof OldStudioError) tellOld();
      reject(error);
    };
  });
  return dbPromise;
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store(name: string): Promise<IDBObjectStore> {
  const db = await openDb();
  try {
    return db.transaction(name, 'readonly').objectStore(name);
  } catch (e) {
    throw (e as Error).name === 'InvalidStateError' ? new OldStudioError() : e; // (let go of for a newer Studio)
  }
}

/** Changes a store in one go, done once the browser has kept it. */
async function write<T = void>(name: string, work: (s: IDBObjectStore, give: (value: T) => void) => void): Promise<T> {
  const db = await openDb();
  try {
    if (name !== FILES) return await commit(db, name, work);
    let noted: ReturnType<typeof noting> | null = null;
    try {
      const value = await commit<T>(
        db,
        name,
        (s, give, pieces) => {
          noted = noting(s, pieces!);
          work(noted.store, give);
        },
        PIECES,
      );
      noted!.kept();
      return value;
    } catch (e) {
      throw (noted as ReturnType<typeof noting> | null)?.failed() ?? e;
    }
  } catch (e) {
    throw (e as Error).name === 'InvalidStateError' ? new OldStudioError() : e;
  }
}
const putAll = (name: string, list: (StudioFile | StudioProject)[]) => write(name, (s) => list.forEach((v) => s.put(v)));
async function dropAll(name: string, ids: string[]) {
  await write(name, (s) => ids.forEach((id) => s.delete(id)));
  // A file's version history and picture go with it (their own databases; what can't be cleared there is no reason to fail).
  if (name === FILES && ids.length) {
    void import('./versions').then((v) => v.dropVersions(ids)).catch(() => {});
    void import('./drawnPictures').then((p) => p.dropPictures(ids)).catch(() => {});
  }
}

/** The time for a change to something last changed at `last`: always later, even when this computer's clock is behind. */
const after = (last: number) => Math.max(Date.now(), last + 1);

/** Every file of the account without its drawing; what's in them comes with `getFile`. */
const rowsOf = (owner: string): Promise<FileRow[]> => fileRows(owner, () => store(FILES));

async function allOf<T>(name: string, owner: string): Promise<T[]> {
  return done((await store(name)).index('owner').getAll(owner)) as Promise<T[]>;
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2, 18);
}

/* ------------------------------------------------------------ change feed */

type Listener = (from: ChangeFrom) => void;
const listeners = new Set<Listener>();
let channel: BroadcastChannel | null = null;

/** Fires after any change here or in another tab, so lists can refresh. */
export function onFilesChange(listener: Listener): () => void {
  listeners.add(listener);
  if (!channel && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(DB_NAME);
    channel.onmessage = (e: MessageEvent) => {
      const s = (e.data as { synced?: Synced })?.synced;
      if (s) return syncListeners.forEach((l) => l(s));
      if (e.data === 'changed') forgetRows(); // (from a tab before the small list)
      listeners.forEach((l) => l('tab'));
    };
  }
  return () => listeners.delete(listener);
}

/** What Drive just changed or took away here (`ids`), and which of those have a newer drawing. */
export type Synced = { ids: string[]; redrawn: string[] };
const syncListeners = new Set<(s: Synced) => void>();
/** Fires after Drive changed files here, in every tab, so one that's open can catch up. */
export function onFilesSynced(listener: (s: Synced) => void): () => void {
  syncListeners.add(listener);
  const off = onFilesChange(() => {}); // (opens the channel between tabs)
  return () => {
    syncListeners.delete(listener);
    off();
  };
}

/**
 * Where a change came from: one click in this tab (a star, a name, the Trash), drawing on in this tab (more is likely to
 * follow), another tab (which tells Drive's sync itself), or brought in from Drive.
 */
export type ChangeFrom = 'click' | 'drawing' | 'tab' | 'drive';
/** Tells every view (and Drive's sync) that something kept here changed. */
export function changed(from: ChangeFrom = 'click') {
  listeners.forEach((l) => l(from));
  channel?.postMessage({ changed: true });
}

/* ------------------------------------------------------------------ files */

/** One page of files (without their drawings), newest first unless `sort` says otherwise. */
export async function listFiles(query: FileQuery): Promise<FilePage> {
  const { owner, scope, tool = 'all', search = '', sort = 'updated', desc = false, offset = 0, limit = 48 } = query;
  await purgeTrash(owner);
  const needle = search.trim().toLowerCase();
  const rows = (await rowsOf(owner)).filter((f) => {
    if (scope === 'trash' ? f.trashedAt === null : f.trashedAt !== null) return false;
    if (scope === 'favourites') {
      if (!f.favourite) return false;
    } else if (scope !== 'all' && scope !== 'trash' && f.projectId !== scope) return false;
    if (tool !== 'all' && f.tool !== tool) return false;
    return !needle || f.name.toLowerCase().includes(needle);
  });
  rows.sort((a, b) =>
    sort === 'name'
      ? a.name.localeCompare(b.name)
      : sort === 'created'
        ? b.createdAt - a.createdAt
        : scope === 'trash'
          ? (b.trashedAt ?? 0) - (a.trashedAt ?? 0)
          : b.updatedAt - a.updatedAt,
  );
  if (desc) rows.reverse();
  return { items: rows.slice(offset, offset + limit), total: rows.length };
}

/** Live files per project, plus all live files and trash, for the sidebar. With `tool`, live files of that kind only (Trash stays every file). */
export async function countFiles(
  owner: string,
  tool?: StudioTool,
): Promise<{ all: number; trash: number; favourites: number; byProject: Record<string, number> }> {
  const rows = await rowsOf(owner);
  const byProject: Record<string, number> = {};
  let all = 0;
  let trash = 0;
  let favourites = 0;
  for (const f of rows) {
    if (f.trashedAt !== null) trash++;
    else if (!tool || f.tool === tool) {
      all++;
      if (f.favourite) favourites++;
      if (f.projectId) byProject[f.projectId] = (byProject[f.projectId] ?? 0) + 1;
    }
  }
  return { all, trash, favourites, byProject };
}

export async function getFile(owner: string, id: string): Promise<StudioFile | null> {
  const got = await getFileParts(owner, id, piecesOf);
  return got && fromPieces(got.file, got.pieces);
}
/** A file as it's kept, with only these of its drawings (see fileParts). */
export async function getFileParts(
  owner: string,
  id: string,
  which: (f: StudioFile) => string[],
): Promise<{ file: StudioFile; pieces: Map<string, string> } | null> {
  const db = await openDb();
  let tx: IDBTransaction;
  try {
    tx = db.transaction([FILES, PIECES], 'readonly');
  } catch (e) {
    throw (e as Error).name === 'InvalidStateError' ? new OldStudioError() : e;
  }
  return new Promise((resolve, reject) => {
    const read = tx.objectStore(FILES).get(id) as IDBRequest<StudioFile | undefined>;
    read.onerror = () => reject(storageError(read.error));
    read.onsuccess = () => {
      const file = read.result;
      if (!file || file.owner !== owner) return resolve(null);
      const ids = [...new Set(which(file))];
      const pieces = new Map<string, string>();
      let left = ids.length;
      if (!left) return resolve({ file, pieces });
      // (Asked for in the same go as the file, so another tab's save can't come between.)
      for (const p of ids) {
        const r = tx.objectStore(PIECES).get(p) as IDBRequest<Piece | undefined>;
        r.onerror = () => reject(storageError(r.error));
        r.onsuccess = () => {
          if (r.result) pieces.set(p, r.result.source);
          if (!--left) resolve({ file, pieces });
        };
      }
    };
  });
}
/** Every file of the account, all of each. */
const wholeFiles = async (owner: string) =>
  getFilesByIds(
    owner,
    (await rowsOf(owner)).map((f) => f.id),
  );

export async function getFilesByIds(owner: string, ids: string[]): Promise<StudioFile[]> {
  const files = await Promise.all(ids.map((id) => getFile(owner, id)));
  return files.filter((f): f is StudioFile => f !== null);
}

export async function createFile(
  owner: string,
  input: { name: string; source: string; frames?: StudioFrame[]; tool?: StudioTool; projectId?: string | null; pages?: StudioPage[]; pageId?: string },
): Promise<StudioFile> {
  const now = Date.now();
  const file: StudioFile = {
    id: newId(),
    owner,
    tool: input.tool ?? 'icon',
    name: input.name.trim() || 'Untitled',
    source: input.source,
    ...(input.frames?.length ? { frames: input.frames } : {}),
    ...(input.pages?.length ? { pages: input.pages, pageId: input.pageId } : {}),
    projectId: input.projectId ?? null,
    createdAt: now,
    updatedAt: now,
    trashedAt: null,
  };
  await putAll(FILES, [file]);
  askToKeep();
  changed();
  return file;
}

/** Nothing of it is left in Drive only: what was kept for that goes. */
function allHere(f: StudioFile) {
  if (f.arriving || f.pages?.some((p) => p.away)) return;
  delete f.from;
  delete f.cover;
}

/** A page list to save, where a page the editor hasn't got yet never takes the place of its artboards here. */
function keepPages(file: StudioFile, pages: StudioPage[]): StudioPage[] {
  return pages.map((p) => {
    if (!p.away) return p;
    const here = file.pages?.find((x) => x.id === p.id);
    if (!here || here.away) return here ? { ...p, away: here.away } : p;
    const { away: _away, ...rest } = p;
    void _away;
    return { ...rest, frames: here.id === file.pageId ? (file.frames ?? []) : here.frames };
  });
}

/** Saves changes to a file, and gives it back without its drawings; `quiet`: only where it was left (the page), which is no change to it. `touch: false` keeps its edited time (rename, move). */
export async function updateFile(
  owner: string,
  id: string,
  patch: Partial<
    Pick<
      StudioFile,
      | 'name'
      | 'source'
      | 'frames'
      | 'projectId'
      | 'trashedAt'
      | 'favourite'
      | 'tool'
      | 'swatches'
      | 'colourStyles'
      | 'textStyles'
      | 'effectStyles'
      | 'variables'
      | 'brushes'
      | 'published'
      | 'libraries'
      | 'reference'
      | 'pages'
      | 'pageId'
      | 'thumbId'
      | 'gridStyles'
    >
  >,
  { touch = true, quiet = false }: { touch?: boolean; quiet?: boolean } = {},
): Promise<Omit<StudioFile, 'source' | 'frames' | 'pages'> | null> {
  if (quiet) touch = false;
  // (Read and written in one go, so two changes at once both stay.)
  const next = await write<StudioFile | null>(FILES, (s, give) => {
    give(null);
    const read = s.get(id) as IDBRequest<StudioFile | undefined>;
    read.onsuccess = () => {
      const file = read.result;
      if (!file || file.owner !== owner) return;
      const now = after(lastAt(file));
      const noted = NOTES.some((k) => k in patch && patch[k] !== file[k]);
      const inside = !touch && !quiet && Object.keys(patch).some((k) => !(NOTES as readonly string[]).includes(k));
      const next: StudioFile = {
        ...file,
        ...patch,
        ...(patch.trashedAt ? { trashedAt: now } : {}),
        ...(touch ? { updatedAt: now } : {}),
        ...(noted ? { notedAt: now } : {}),
        ...(inside ? { savedAt: now } : {}),
      };
      if (patch.pages) next.pages = keepPages(file, patch.pages);
      allHere(next);
      if (patch.name !== undefined) next.name = patch.name.trim() || 'Untitled';
      s.put(next);
      give(next);
    };
  });
  if (!next || quiet) return next;
  changed(!touch && Object.keys(patch).every((k) => (NOTES as readonly string[]).includes(k)) ? 'click' : 'drawing');
  return next;
}

export async function duplicateFile(owner: string, id: string): Promise<Omit<StudioFile, 'source' | 'frames' | 'pages'> | null> {
  const file = await getFile(owner, id);
  if (!file || !isWhole(file)) return null; // (`wholeFile` first)
  const copy = await createFile(owner, {
    name: `${file.name} copy`,
    source: file.source,
    frames: file.frames,
    tool: file.tool,
    projectId: file.projectId,
    pages: file.pages,
    pageId: file.pageId,
  });
  // Its styles, variables and brushes come along (what it published doesn't: that's the original's).
  const { swatches, colourStyles, textStyles, effectStyles, variables, brushes, libraries, reference, thumbId, gridStyles } = file;
  return updateFile(
    owner,
    copy.id,
    { swatches, colourStyles, textStyles, effectStyles, variables, brushes, libraries, reference, thumbId, gridStyles },
    { touch: false },
  );
}

/** Adds a file that came as a `.mot` (a local copy, or someone else's) as a new one of this account's. */
export async function addFromMot(owner: string, from: Omit<StudioFile, 'owner'>, projectId: string | null): Promise<StudioFile> {
  const f = fileFromBackup(from, owner);
  const drawn = (list?: StudioFrame[]) => list?.filter((x) => typeof x?.source === 'string');
  const now = Date.now();
  const file: StudioFile = {
    ...f,
    id: newId(),
    projectId,
    createdAt: now,
    updatedAt: now,
    trashedAt: null,
    ...(f.frames ? { frames: drawn(f.frames) } : {}),
    ...(f.pages ? { pages: f.pages.map((p) => ({ ...p, frames: drawn(p.frames) ?? [] })) } : {}),
  };
  // (What it published and its star were the original's; a picture only when it's really in the file.)
  for (const k of ['published', 'favourite', 'notedAt', 'savedAt'] as const) delete file[k];
  if (file.reference && !/^data:image\//.test(file.reference.src)) delete file.reference;
  await putAll(FILES, [file]);
  askToKeep();
  changed();
  return file;
}

/* -------------------------------------------------------------- libraries */

/** One page of the files that published something, newest first; `not`: leave this file out. */
export async function listLibraries(query: {
  owner: string;
  search?: string;
  not?: string;
  offset?: number;
  limit?: number;
}): Promise<{ items: LibraryInfo[]; total: number }> {
  const { owner, search = '', not, offset = 0, limit = 20 } = query;
  const needle = search.trim().toLowerCase();
  const rows = (await rowsOf(owner))
    // (One not opened here yet: what Drive's list says it published.)
    .flatMap((f) => {
      const info = f.lib ?? (f.arriving && f.from?.lib);
      return info && f.trashedAt === null && f.id !== not && (!needle || f.name.toLowerCase().includes(needle)) ? [{ ...info, name: f.name }] : [];
    })
    .sort((a, b) => b.at - a.at);
  return { items: rows.slice(offset, offset + limit), total: rows.length };
}

/** What these files have published now (the ones that no longer do are left out). */
export async function getLibraries(owner: string, ids: string[]): Promise<Library[]> {
  const files = await getFilesByIds(owner, ids);
  return files.flatMap((f) => (f.published && f.trashedAt === null ? [{ ...f.published, id: f.id, name: f.name }] : []));
}

/** Publishes a file (or takes it back, with null). Files that use it are told there's an update. */
export const publishLibrary = (owner: string, id: string, library: Library | null) => updateFile(owner, id, { published: library }, { touch: false });

export const setFavourite = (owner: string, id: string, on: boolean) => updateFile(owner, id, { favourite: on }, { touch: false });
export const trashFile = (owner: string, id: string) => updateFile(owner, id, { trashedAt: Date.now() }, { touch: false });
export const restoreFile = (owner: string, id: string) => updateFile(owner, id, { trashedAt: null }, { touch: false });

export async function deleteFileForever(owner: string, id: string): Promise<void> {
  const file = await getFile(owner, id);
  if (!file) return;
  await dropAll(FILES, [id]);
  noteGone(owner, [{ id, at: file.trashedAt ?? Date.now() }]);
  changed();
}

export async function emptyTrash(owner: string): Promise<number> {
  const trashed = (await rowsOf(owner)).filter((f) => f.trashedAt !== null);
  await dropAll(
    FILES,
    trashed.map((f) => f.id),
  );
  noteGone(
    owner,
    trashed.map((f) => ({ id: f.id, at: f.trashedAt! })),
  );
  if (trashed.length) changed();
  return trashed.length;
}

async function purgeTrash(owner: string) {
  const cutoff = Date.now() - TRASH_DAYS * 86_400_000;
  const old = (await rowsOf(owner)).filter((f) => f.trashedAt !== null && f.trashedAt < cutoff);
  if (!old.length) return;
  await dropAll(
    FILES,
    old.map((f) => f.id),
  );
  noteGone(
    owner,
    old.map((f) => ({ id: f.id, at: f.trashedAt! })),
  );
}

/* --------------------------------------------------------------- projects */

export async function listProjects(owner: string): Promise<StudioProject[]> {
  // "Project 2" before "Project 10", like the Finder.
  return (await allOf<StudioProject>(PROJECTS, owner)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}

export async function createProject(owner: string, name: string): Promise<StudioProject> {
  const project: StudioProject = { id: newId(), owner, name: name.trim() || 'Untitled project', createdAt: Date.now() };
  await putAll(PROJECTS, [project]);
  changed();
  return project;
}

export async function renameProject(owner: string, id: string, name: string): Promise<void> {
  const project = (await done((await store(PROJECTS)).get(id))) as StudioProject | undefined;
  if (!project || project.owner !== owner) return;
  await putAll(PROJECTS, [{ ...project, name: name.trim() || project.name, notedAt: after(projectAt(project)) }]);
  changed();
}

/** Deletes the project; its files stay, back in My files. */
export async function deleteProject(owner: string, id: string): Promise<void> {
  const project = (await done((await store(PROJECTS)).get(id))) as StudioProject | undefined;
  if (!project || project.owner !== owner) return;
  const files = (await rowsOf(owner)).filter((f) => f.projectId === id);
  await write(FILES, (s) =>
    files.forEach((x) => {
      const read = s.get(x.id) as IDBRequest<StudioFile | undefined>;
      read.onsuccess = () => {
        const f = read.result;
        if (f?.projectId === id) s.put({ ...f, projectId: null, notedAt: after(lastAt(f)) });
      };
    }),
  );
  await dropAll(PROJECTS, [id]);
  noteGone(owner, [{ id, at: after(projectAt(project)) }]);
  changed();
}

/* ----------------------------------------------------------------- backup */

export const BACKUP_KIND = 'motvin-studio-backup';

export type StudioBackup = {
  kind: typeof BACKUP_KIND;
  version: 1;
  exportedAt: string;
  projects: Omit<StudioProject, 'owner'>[];
  files: Omit<StudioFile, 'owner'>[];
  /** Deleted for good (in an earlier Studio's Drive copy). */
  gone?: Gone;
};

/** Everything this account keeps here (not Trash), as one JSON-ready object. */
export async function exportBackup(owner: string): Promise<StudioBackup> {
  const strip = <T extends { owner: string; from?: unknown; cover?: unknown; split?: unknown }>({
    owner: _owner,
    from: _from,
    cover: _cover,
    split: _split,
    ...rest
  }: T) => (void [_owner, _from, _cover, _split], rest);
  const files = (await wholeFiles(owner)).filter((f) => f.trashedAt === null);
  if (!files.every(isWhole)) throw new Error('Some files haven’t come down from Google Drive yet.'); // (`bringEverything` first)
  return {
    kind: BACKUP_KIND,
    version: 1,
    exportedAt: new Date().toISOString(),
    projects: (await listProjects(owner)).map(strip),
    files: files.map(strip),
  };
}

const KNOWN = new Set(
  (
    'id owner tool name source frames pages pageId swatches colourStyles textStyles effectStyles variables brushes published libraries reference ' +
    'gridStyles thumbId favourite projectId createdAt updatedAt notedAt savedAt trashedAt arriving from cover'
  ).split(' '),
);

/**
 * One backed-up file as it is stored here: everything the file keeps comes back (its kind, pages, styles, variables,
 * reference picture, favourite star); fields that are missing or the wrong shape are left out, never guessed.
 */
export function fileFromBackup(f: Omit<StudioFile, 'owner'>, owner: string): StudioFile {
  const list = <T>(v: unknown): T[] | undefined => (Array.isArray(v) && v.length ? (v as T[]) : undefined);
  const obj = <T>(v: unknown): T | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as T) : undefined);
  const frames = list<StudioFrame>(f.frames);
  const pages = list<StudioPage>(f.pages);
  const swatches = list<string>(f.swatches)?.filter((c) => typeof c === 'string');
  const colourStyles = list<ColourStyle>(f.colourStyles);
  const textStyles = list<TextStyle>(f.textStyles);
  const effectStyles = list<EffectStyle>(f.effectStyles);
  const variables = obj<Variables>(f.variables);
  const brushes = list<OwnBrush>(f.brushes);
  const published = obj<Library>(f.published);
  const libraries = list<Library>(f.libraries);
  const reference = obj<Reference>(f.reference);
  const gridStyles = list<GridStyle>(f.gridStyles);
  // (Something a newer Studio keeps in it that this one doesn't know: carried along as it is, never dropped.)
  const more = Object.fromEntries(Object.entries(f).filter(([k, v]) => !KNOWN.has(k) && v !== undefined));
  return {
    ...more,
    id: f.id,
    owner,
    tool: f.tool === 'logo' ? 'logo' : 'icon',
    name: String(f.name ?? 'Untitled'),
    source: f.source,
    ...(frames ? { frames } : {}),
    ...(pages ? { pages, ...(typeof f.pageId === 'string' ? { pageId: f.pageId } : {}) } : {}),
    ...(swatches?.length ? { swatches } : {}),
    ...(colourStyles ? { colourStyles } : {}),
    ...(textStyles ? { textStyles } : {}),
    ...(effectStyles ? { effectStyles } : {}),
    ...(variables ? { variables } : {}),
    ...(brushes ? { brushes } : {}),
    ...(published ? { published } : {}),
    ...(libraries ? { libraries } : {}),
    ...(reference ? { reference } : {}),
    ...(gridStyles ? { gridStyles } : {}),
    ...(typeof f.thumbId === 'string' ? { thumbId: f.thumbId } : {}),
    ...(f.favourite === true ? { favourite: true } : {}),
    projectId: typeof f.projectId === 'string' ? f.projectId : null,
    createdAt: Number(f.createdAt) || Date.now(),
    updatedAt: Number(f.updatedAt) || Date.now(),
    ...(Number(f.notedAt) > 0 ? { notedAt: Number(f.notedAt) } : {}),
    ...(Number(f.savedAt) > 0 ? { savedAt: Number(f.savedAt) } : {}),
    trashedAt: Number(f.trashedAt) > 0 ? Number(f.trashedAt) : null,
  };
}

const isBackup = (data: unknown): data is StudioBackup =>
  (data as Partial<StudioBackup> | null)?.kind === BACKUP_KIND && Array.isArray((data as Partial<StudioBackup>).files);

/** Adds a backup's files and projects; ones already here (same id) are kept unless the backup's copy is newer. */
export async function importBackup(owner: string, data: unknown): Promise<{ files: number; projects: number }> {
  if (!isBackup(data)) throw new Error('This is not a Motvin Studio backup file.');
  let files = 0;
  let projects = 0;
  // (Brought back on purpose: newer than any deletion Drive remembers.)
  const gone = readGone(owner);
  const now = (id: string) => Math.max(Date.now(), (gone[id] ?? 0) + 1);
  for (const p of data.projects ?? []) {
    if (typeof p?.id !== 'string' || typeof p.name !== 'string') continue;
    const existing = (await done((await store(PROJECTS)).get(p.id))) as StudioProject | undefined;
    if (existing) continue;
    await putAll(PROJECTS, [{ ...projectFromBackup(p, owner), notedAt: now(p.id) }]);
    projects++;
  }
  for (const f of data.files) {
    if (typeof f?.id !== 'string' || typeof f.source !== 'string' || f.trashedAt) continue;
    const existing = (await done((await store(FILES)).get(f.id))) as StudioFile | undefined;
    if (existing && (existing.owner !== owner || existing.updatedAt >= Number(f.updatedAt))) continue;
    await putAll(FILES, [{ ...fileFromBackup(f, owner), notedAt: now(f.id) }]);
    files++;
  }
  if (files || projects) changed();
  return { files, projects };
}

const projectFromBackup = (p: Omit<StudioProject, 'owner'>, owner: string): StudioProject => ({
  ...p,
  id: p.id,
  owner,
  name: p.name,
  createdAt: Number(p.createdAt) || Date.now(),
  ...(Number(p.notedAt) > 0 ? { notedAt: Number(p.notedAt) } : {}),
});

/** What an earlier Studio kept in Drive (everything in one file), as a side to merge. */
export function sideFromBackup(owner: string, data: unknown): Side {
  if (!isBackup(data)) throw new Error('This is not a Motvin Studio backup file.');
  return {
    files: data.files.filter((f) => typeof f?.id === 'string' && typeof f.source === 'string').map((f) => fileFromBackup(f, owner)),
    projects: projectsFrom(data.projects, owner),
    gone: goneFrom(data.gone),
  };
}
export const projectsFrom = (list: unknown, owner: string): StudioProject[] =>
  (Array.isArray(list) ? (list as Omit<StudioProject, 'owner'>[]) : [])
    .filter((p) => typeof p?.id === 'string' && typeof p.name === 'string')
    .map((p) => projectFromBackup(p, owner));
export const goneFrom = (gone: unknown): Gone => Object.fromEntries(Object.entries((gone as Gone | undefined) ?? {}).filter(([, at]) => Number(at) > 0));

/** Everything this account has here, to sync; `ids`: only these files of it. */
export async function localSide(owner: string, ids?: string[]): Promise<Side> {
  const [files, projects] = await Promise.all([ids ? getFilesByIds(owner, ids) : wholeFiles(owner), allOf<StudioProject>(PROJECTS, owner)]);
  return { files, projects, gone: readGone(owner) };
}
/** The same without the drawings: to see what a sync has to do. */
export async function localRows(owner: string): Promise<{ files: FileRow[]; projects: StudioProject[]; gone: Gone }> {
  const [files, projects] = await Promise.all([rowsOf(owner), allOf<StudioProject>(PROJECTS, owner)]);
  return { files, projects, gone: readGone(owner) };
}

/**
 * Brings Drive's copy together with what's here, both ways round: drawings, stars, names, projects, Trash and what was
 * deleted for good. Returns how many files came in.
 */
export async function mergeIn(owner: string, here: Side, there: Side): Promise<number> {
  // (Pages only in Drive so far: from the copy that just came, before its older .mot goes.)
  const came = new Map(there.files.filter(isWhole).map((f) => [f.id, f]));
  const filled = new Set<string>();
  const files = here.files.map((f) => {
    const whole = !f.arriving && f.pages?.some((p) => p.away) && came.get(f.id);
    if (!whole) return f;
    filled.add(f.id);
    const next = withPages(f, new Map(whole.pages?.map((p) => [p.id, p.id === whole.pageId ? (whole.frames ?? []) : p.frames])));
    // (One that isn't there any more was deleted on the other computer.)
    next.pages = next.pages?.filter((p) => !p.away);
    allHere(next);
    return next;
  });
  const m = mergeSides({ ...here, files }, there, Date.now() - TRASH_DAYS * 86_400_000, readBase(owner));
  for (const f of files) if (filled.has(f.id) && ![...m.putFiles.map((x) => x.id), ...m.dropFiles].includes(f.id)) m.putFiles.push(f);
  if (m.outdone.length) {
    const { saveVersion } = await import('./versions');
    for (const f of m.outdone) await saveVersion({ fileId: f.id, name: 'Older copy from two computers', ...asVersion(f) });
  }
  const touched = new Set([...m.putFiles.map((f) => f.id), ...m.dropFiles]);
  const was = new Map(here.files.filter((f) => touched.has(f.id)).map((f) => [f.id, f]));
  if (m.putProjects.length || m.dropProjects.length)
    await write(PROJECTS, (s) => {
      m.putProjects.forEach((p) => s.put(p));
      m.dropProjects.forEach((id) => s.delete(id));
    });
  // (Each one is read again as it's written: a file changed or taken by someone else meanwhile is left for the next sync.)
  const ifSame = (s: IDBObjectStore, id: string, then: () => void) => {
    const read = s.get(id);
    read.onsuccess = () => {
      if (sameKept(read.result as StudioFile | undefined, was.get(id))) then();
    };
  };
  // (A few at a time, so a big library doesn't have to fit in one go.)
  for (const f of m.putFiles) await write(FILES, (s) => ifSame(s, f.id, () => s.put(f)));
  if (m.dropFiles.length) await write(FILES, (s) => m.dropFiles.forEach((id) => ifSame(s, id, () => s.delete(id))));
  // (And what was deleted here while this ran.)
  const since = Object.entries(readGone(owner)).filter(([id, at]) => here.gone[id] !== at);
  writeGone(owner, { ...m.gone, ...Object.fromEntries(since) });
  if (m.putFiles.length || m.dropFiles.length || m.putProjects.length || m.dropProjects.length) changed('drive');
  const ids = [...m.putFiles.map((f) => f.id), ...m.dropFiles];
  if (ids.length) {
    const synced: Synced = { ids, redrawn: m.redrawn };
    syncListeners.forEach((l) => l(synced));
    channel?.postMessage({ synced });
  }
  return m.pulled;
}

/** A file's artboards and pages as its version history keeps them. */
export function asVersion(f: StudioFile): { frames: StudioFrame[]; pages?: StudioPage[]; pageId?: string } {
  const frames = f.frames ?? [{ id: 'main', name: f.name, source: f.source, x: 0, y: 0 }];
  const pageId = f.pageId ?? f.pages?.[0]?.id;
  return { frames, ...(f.pages ? { pages: f.pages.map((p) => (p.id === pageId ? { ...p, frames } : p)), pageId } : {}) };
}

/** Remembers how each file (when it was last drawn on) and project was in Drive after a sync, to tell when two computers both drew on one. */
export function noteSynced(owner: string, at: Record<string, number>) {
  try {
    localStorage.setItem(`mvs-synced:${owner}`, JSON.stringify(at));
  } catch {
    /* no storage: nothing kept */
  }
}
/** What syncing remembers about this account here, gone. */
export function forgetSynced(owner: string) {
  try {
    localStorage.removeItem(`mvs-synced:${owner}`);
    localStorage.removeItem(goneKey(owner));
  } catch {
    /* nothing kept */
  }
}
/** Whether everything the last sync left here is still here or was deleted on purpose (not: this browser was cleared). */
export async function holdsSynced(owner: string): Promise<boolean> {
  const [files, projects] = await Promise.all([rowsOf(owner), allOf<StudioProject>(PROJECTS, owner)]);
  // (One an earlier Studio left waiting doesn't say where it is: the list is read again.)
  const here = new Set([...files.filter((f) => !f.arriving || f.from), ...projects].map((x) => x.id));
  const gone = readGone(owner);
  return Object.keys(readBase(owner)).every((id) => here.has(id) || gone[id] !== undefined);
}
export function readBase(owner: string): Record<string, number> {
  try {
    return (JSON.parse(localStorage.getItem(`mvs-synced:${owner}`) ?? '{}') as Record<string, number>) ?? {};
  } catch {
    return {};
  }
}

const goneKey = (owner: string) => `mvs-gone:${owner}`;
export function readGone(owner: string): Gone {
  try {
    const v = JSON.parse(localStorage.getItem(goneKey(owner)) ?? '{}') as Gone;
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
/** The latest 2,000: enough for every computer to have synced since. */
export function writeGone(owner: string, gone: Gone) {
  try {
    const list = Object.entries(gone).sort((a, b) => b[1] - a[1]);
    localStorage.setItem(goneKey(owner), JSON.stringify(Object.fromEntries(list.slice(0, 2000))));
  } catch {
    /* no storage: nothing kept */
  }
}
/** Deleted for good. A file counts from when it went to Trash, so work done on it elsewhere after that is kept. */
export const noteGone = (owner: string, list: { id: string; at: number }[]) =>
  writeGone(owner, { ...readGone(owner), ...Object.fromEntries(list.map((x) => [x.id, x.at])) });

/* ------------------------------------------------- coming down when opened */

/**
 * A file opened for the first time here: what its .mot holds goes where only its name was. False when Drive's list
 * moved on meanwhile (`mot` isn't its .mot any more): to be fetched again.
 */
export async function landFile(
  owner: string,
  id: string,
  { mot, change }: { mot: string; change?: string },
  inside: Omit<StudioFile, 'owner'>,
  /** It's the last full copy, as its newest changes are lost: it counts as old as it is, so they still come if a computer has them. */
  older = false,
): Promise<boolean> {
  const landed = await write<boolean>(FILES, (s, give) => {
    give(false);
    const read = s.get(id) as IDBRequest<StudioFile | undefined>;
    read.onsuccess = () => {
      const f = read.result;
      if (!f || f.owner !== owner) return;
      if (!f.arriving) return give(true); // (another tab was quicker)
      if (f.from?.mot !== mot || f.from.change !== change) return;
      // (Its name, star, project and times are the list's.)
      const next = { ...fileFromBackup(inside, owner), from: { ...f.from, of: mot }, cover: f.cover } as StudioFile;
      for (const k of [...NOTES, 'notedAt', 'updatedAt', 'savedAt', 'createdAt'] as const) {
        if (f[k] === undefined) delete next[k];
        else Object.assign(next, { [k]: f[k] });
      }
      if (older) Object.assign(next, { updatedAt: inside.updatedAt, savedAt: inside.savedAt });
      allHere(next);
      s.put(next);
      give(true);
    };
  });
  if (landed) changed('drive');
  return landed;
}

/** Pages that came down: their artboards go in, where they weren't here yet. Not a change to the file. */
export async function landPages(owner: string, id: string, pages: Map<string, StudioFrame[]>): Promise<StudioFile | null> {
  const landed = await write<boolean>(FILES, (s, give) => {
    give(false);
    const read = s.get(id) as IDBRequest<StudioFile | undefined>;
    read.onsuccess = () => {
      const f = read.result;
      if (!f || f.owner !== owner) return;
      const next = withPages(f, pages);
      allHere(next);
      s.put(next);
      give(true);
    };
  });
  if (!landed) return null;
  changed('drive');
  return getFile(owner, id);
}
export const withPages = (f: StudioFile, pages: Map<string, StudioFrame[]>): StudioFile => ({
  ...f,
  pages: f.pages?.map((p) => {
    const frames = p.away && pages.get(p.id);
    if (!frames) return p;
    const { away: _away, ...rest } = p;
    void _away;
    return { ...rest, frames };
  }),
});

/** Pictures for My files that came down. */
export async function landCovers(owner: string, covers: Map<string, NonNullable<StudioFile['cover']>>): Promise<void> {
  await write(FILES, (s) =>
    covers.forEach((cover, id) => {
      const read = s.get(id) as IDBRequest<StudioFile | undefined>;
      read.onsuccess = () => {
        const f = read.result;
        if (f?.owner === owner && f.from?.cover === cover.id) s.put({ ...f, cover });
      };
    }),
  );
  if (covers.size) changed('drive');
}

/** One only waiting in Drive whose .mot turned out to be gone: nothing to open. */
export async function dropArriving(owner: string, id: string): Promise<void> {
  const f = await getFile(owner, id);
  if (!f?.arriving) return;
  await dropAll(FILES, [id]);
  changed('drive');
}

/** Deletes every file and project this account keeps in this browser. */
export async function deleteAllLocal(owner: string): Promise<void> {
  const [files, projects] = await Promise.all([rowsOf(owner), allOf<StudioProject>(PROJECTS, owner)]);
  await dropAll(
    FILES,
    files.map((f) => f.id),
  );
  await dropAll(
    PROJECTS,
    projects.map((p) => p.id),
  );
  changed();
}

/** How much of this browser's storage the site uses, when the browser says. */
export async function storageUsage(): Promise<{ used: number; quota: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return { used: usage, quota };
}

/* --------------------------------------------------------------- settings */

export type StudioSettings = {
  /** Size new icons start at (px; the grid matches). */
  defaultSize: number;
  defaultStroke: number;
  /** Line width new vectors (free canvas, 512 wide) start with; lines on other sizes scale with it. */
  vectorStroke: number;
  showGrid: boolean;
  showPoints: boolean;
  /** Figma's Snap to pixel grid: what you draw, move and resize lands on whole pixels. */
  pixelSnap: boolean;
  /** Figma's Nudge amount: how far the arrow keys move things, and with Shift (px). */
  nudge: number;
  bigNudge: number;
  view: 'grid' | 'list';
  sort: FileSort;
  /** The list's sort the other way round (a second click on a column header). */
  sortDesc: boolean;
  /** Light, dark (like Spline) or follow the computer. */
  theme: 'light' | 'dark' | 'system';
  /** The home page's Icon / Logo tab, kept between visits. */
  homeTool: StudioTool;
  /** Figma's Preferences: a drawing tool stays on after use; the size label; the outline on hover; smart quotes; zoom the other way. */
  keepTool: boolean;
  showSizes: boolean;
  hoverOutline: boolean;
  smartQuotes: boolean;
  invertZoom: boolean;
};

export const DEFAULT_SETTINGS: StudioSettings = {
  defaultSize: 24,
  defaultStroke: 1,
  vectorStroke: 4,
  showGrid: true,
  showPoints: true,
  pixelSnap: true,
  nudge: 1,
  bigNudge: 10,
  view: 'grid',
  sort: 'updated',
  sortDesc: false,
  theme: 'dark',
  homeTool: 'icon',
  keepTool: false,
  showSizes: true,
  hoverOutline: true,
  smartQuotes: true,
  invertZoom: false,
};
/** Kept in this browser only. */
const SETTINGS_KEY = 'motvin-studio-settings';

export function readSettings(): StudioSettings {
  if (typeof localStorage === 'undefined') return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<StudioSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function writeSettings(patch: Partial<StudioSettings>): StudioSettings {
  const next = { ...readSettings(), ...patch };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  return next;
}

/** Size new logos start at: a free canvas, big enough to draw without the pixel grid. */
export const LOGO_SIZE = 512;

/** A blank logo document: like an icon's, on a big canvas, with thin starting lines. */
export function blankLogo(size = LOGO_SIZE): string {
  // A logo's lines start thin, like the Line tool's (4 px on 512), not scaled up from a 24 px icon's 1.5 px stroke.
  return blankIcon(size, logoStroke(size));
}

/** The starting line width on a free (logo) canvas of this size. */
export const logoStroke = (size: number) => vectorLineWidth(size);

/**
 * The line width a new line starts with on a free canvas `vw` wide: the "Vector line width" setting on 512, in
 * proportion elsewhere (4 on 512 by default, as size ÷ 128). Never under 1, so small icons keep their 1 px lines.
 */
export function vectorLineWidth(vw: number): number {
  const set = readSettings().vectorStroke;
  const per512 = set > 0 ? set : DEFAULT_SETTINGS.vectorStroke;
  return Math.max(1, Math.round((vw / 512) * per512 * 100) / 100);
}

/** A blank icon document at the given size and stroke. */
export function blankIcon(size: number, stroke: number): string {
  return `<svg\n  xmlns="http://www.w3.org/2000/svg"\n  width="${size}"\n  height="${size}"\n  viewBox="0 0 ${size} ${size}"\n  fill="none"\n  stroke="currentColor"\n  stroke-width="${stroke}"\n  stroke-linecap="round"\n  stroke-linejoin="round"\n>\n</svg>\n`;
}
