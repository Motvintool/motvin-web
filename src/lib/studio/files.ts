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

/** What a file is: an icon (small, on the pixel grid) or a logo (a free canvas, any size). */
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
  /** Set when moved to Trash; null while the file is live. */
  trashedAt: number | null;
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
  /** A placed picture to draw or trace over (logos); kept with the file, never in the SVG. */
  reference?: Reference | null;
  /**
   * Figma's pages: each its own canvas. The open page's artboards are `frames` (its entry here keeps none);
   * missing on files with one page.
   */
  pages?: StudioPage[];
  /** The page open when the file was last saved. */
  pageId?: string;
};

/** One page of a file: a name, its canvas colour and (unless it is the open one) its artboards. */
export type StudioPage = { id: string; name: string; frames: StudioFrame[]; bg?: string };

/** One icon on a file's canvas: its own name and SVG, placed at x/y (in icon pixels) like a Figma frame. */
/** One artboard on the canvas; `free` is a loose layer outside any artboard (no frame of its own, hugs its drawing), like Figma. */
export type StudioFrame = { id: string; name: string; source: string; x: number; y: number; free?: boolean };

export type StudioProject = {
  id: string;
  owner: string;
  name: string;
  createdAt: number;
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
  offset?: number;
  limit?: number;
};

export type FilePage = { items: StudioFile[]; total: number };

const DB_NAME = 'motvin-studio';
const DB_VERSION = 1;
const FILES = 'files';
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
      if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' }).createIndex('owner', 'owner');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Could not open local storage.'));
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

async function store(name: string, mode: IDBTransactionMode = 'readonly'): Promise<IDBObjectStore> {
  return (await openDb()).transaction(name, mode).objectStore(name);
}

async function allOf<T>(name: string, owner: string): Promise<T[]> {
  return done((await store(name)).index('owner').getAll(owner)) as Promise<T[]>;
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2, 18);
}

/* ------------------------------------------------------------ change feed */

type Listener = () => void;
const listeners = new Set<Listener>();
let channel: BroadcastChannel | null = null;

/** Fires after any change here or in another tab, so lists can refresh. */
export function onFilesChange(listener: Listener): () => void {
  listeners.add(listener);
  if (!channel && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(DB_NAME);
    channel.onmessage = () => listeners.forEach((l) => l());
  }
  return () => listeners.delete(listener);
}

function changed() {
  listeners.forEach((l) => l());
  channel?.postMessage('changed');
}

/* ------------------------------------------------------------------ files */

/** One page of files, newest first unless `sort` says otherwise. */
export async function listFiles(query: FileQuery): Promise<FilePage> {
  const { owner, scope, tool = 'all', search = '', sort = 'updated', offset = 0, limit = 48 } = query;
  await purgeTrash(owner);
  const needle = search.trim().toLowerCase();
  const rows = (await allOf<StudioFile>(FILES, owner)).filter((f) => {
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
  return { items: rows.slice(offset, offset + limit), total: rows.length };
}

/** Live files per project, plus all live files and trash, for the sidebar. With `tool`, live files of that kind only (Trash stays every file). */
export async function countFiles(
  owner: string,
  tool?: StudioTool,
): Promise<{ all: number; trash: number; favourites: number; byProject: Record<string, number> }> {
  const rows = await allOf<StudioFile>(FILES, owner);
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
  const file = (await done((await store(FILES)).get(id))) as StudioFile | undefined;
  return file && file.owner === owner ? file : null;
}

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
  await done((await store(FILES, 'readwrite')).put(file));
  changed();
  return file;
}

/** Saves changes to a file; `touch: false` keeps its edited time (rename, move). */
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
      | 'reference'
      | 'pages'
      | 'pageId'
    >
  >,
  { touch = true }: { touch?: boolean } = {},
): Promise<StudioFile | null> {
  const file = await getFile(owner, id);
  if (!file) return null;
  const next: StudioFile = { ...file, ...patch, ...(touch ? { updatedAt: Date.now() } : {}) };
  if (patch.name !== undefined) next.name = patch.name.trim() || 'Untitled';
  await done((await store(FILES, 'readwrite')).put(next));
  changed();
  return next;
}

export async function duplicateFile(owner: string, id: string): Promise<StudioFile | null> {
  const file = await getFile(owner, id);
  if (!file) return null;
  return createFile(owner, {
    name: `${file.name} copy`,
    source: file.source,
    frames: file.frames,
    tool: file.tool,
    projectId: file.projectId,
    pages: file.pages,
    pageId: file.pageId,
  });
}

export const setFavourite = (owner: string, id: string, on: boolean) => updateFile(owner, id, { favourite: on }, { touch: false });
export const trashFile = (owner: string, id: string) => updateFile(owner, id, { trashedAt: Date.now() }, { touch: false });
export const restoreFile = (owner: string, id: string) => updateFile(owner, id, { trashedAt: null }, { touch: false });

export async function deleteFileForever(owner: string, id: string): Promise<void> {
  if (!(await getFile(owner, id))) return;
  await done((await store(FILES, 'readwrite')).delete(id));
  changed();
}

export async function emptyTrash(owner: string): Promise<number> {
  const trashed = (await allOf<StudioFile>(FILES, owner)).filter((f) => f.trashedAt !== null);
  const s = await store(FILES, 'readwrite');
  await Promise.all(trashed.map((f) => done(s.delete(f.id))));
  if (trashed.length) changed();
  return trashed.length;
}

async function purgeTrash(owner: string) {
  const cutoff = Date.now() - TRASH_DAYS * 86_400_000;
  const old = (await allOf<StudioFile>(FILES, owner)).filter((f) => f.trashedAt !== null && f.trashedAt < cutoff);
  if (!old.length) return;
  const s = await store(FILES, 'readwrite');
  await Promise.all(old.map((f) => done(s.delete(f.id))));
}

/* --------------------------------------------------------------- projects */

export async function listProjects(owner: string): Promise<StudioProject[]> {
  return (await allOf<StudioProject>(PROJECTS, owner)).sort((a, b) => a.name.localeCompare(b.name));
}

export async function createProject(owner: string, name: string): Promise<StudioProject> {
  const project: StudioProject = { id: newId(), owner, name: name.trim() || 'Untitled project', createdAt: Date.now() };
  await done((await store(PROJECTS, 'readwrite')).put(project));
  changed();
  return project;
}

export async function renameProject(owner: string, id: string, name: string): Promise<void> {
  const project = (await done((await store(PROJECTS)).get(id))) as StudioProject | undefined;
  if (!project || project.owner !== owner) return;
  await done((await store(PROJECTS, 'readwrite')).put({ ...project, name: name.trim() || project.name }));
  changed();
}

/** Deletes the project; its files stay, back in My files. */
export async function deleteProject(owner: string, id: string): Promise<void> {
  const project = (await done((await store(PROJECTS)).get(id))) as StudioProject | undefined;
  if (!project || project.owner !== owner) return;
  const files = (await allOf<StudioFile>(FILES, owner)).filter((f) => f.projectId === id);
  const s = await store(FILES, 'readwrite');
  await Promise.all(files.map((f) => done(s.put({ ...f, projectId: null }))));
  await done((await store(PROJECTS, 'readwrite')).delete(id));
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
};

/** Everything this account keeps here, as one JSON-ready object (trash left out). */
export async function exportBackup(owner: string): Promise<StudioBackup> {
  const strip = <T extends { owner: string }>({ owner: _owner, ...rest }: T) => rest; // eslint-disable-line @typescript-eslint/no-unused-vars
  const files = (await allOf<StudioFile>(FILES, owner)).filter((f) => f.trashedAt === null);
  return {
    kind: BACKUP_KIND,
    version: 1,
    exportedAt: new Date().toISOString(),
    projects: (await listProjects(owner)).map(strip),
    files: files.map(strip),
  };
}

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
  const reference = obj<Reference>(f.reference);
  return {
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
    ...(reference ? { reference } : {}),
    ...(f.favourite === true ? { favourite: true } : {}),
    projectId: typeof f.projectId === 'string' ? f.projectId : null,
    createdAt: Number(f.createdAt) || Date.now(),
    updatedAt: Number(f.updatedAt) || Date.now(),
    trashedAt: null,
  };
}

/** Adds a backup's files and projects; ones already here (same id) are kept unless the backup's copy is newer. */
export async function importBackup(owner: string, data: unknown): Promise<{ files: number; projects: number }> {
  const backup = data as Partial<StudioBackup> | null;
  if (!backup || backup.kind !== BACKUP_KIND || !Array.isArray(backup.files)) throw new Error('This is not a Motvin Studio backup file.');
  let files = 0;
  let projects = 0;
  for (const p of backup.projects ?? []) {
    if (typeof p?.id !== 'string' || typeof p.name !== 'string') continue;
    const existing = (await done((await store(PROJECTS)).get(p.id))) as StudioProject | undefined;
    if (existing && existing.owner !== owner) continue;
    if (!existing) {
      await done((await store(PROJECTS, 'readwrite')).put({ id: p.id, owner, name: p.name, createdAt: Number(p.createdAt) || Date.now() }));
      projects++;
    }
  }
  for (const f of backup.files) {
    if (typeof f?.id !== 'string' || typeof f.source !== 'string') continue;
    const existing = (await done((await store(FILES)).get(f.id))) as StudioFile | undefined;
    if (existing && (existing.owner !== owner || existing.updatedAt >= Number(f.updatedAt))) continue;
    await done((await store(FILES, 'readwrite')).put(fileFromBackup(f, owner)));
    files++;
  }
  if (files || projects) changed();
  return { files, projects };
}

/** The ids of every file this account keeps in this browser, Trash included (for Drive sync). */
export async function fileIds(owner: string): Promise<Set<string>> {
  return new Set((await allOf<StudioFile>(FILES, owner)).map((f) => f.id));
}

/** Deletes every file and project this account keeps in this browser. */
export async function deleteAllLocal(owner: string): Promise<void> {
  const [files, projects] = await Promise.all([allOf<StudioFile>(FILES, owner), allOf<StudioProject>(PROJECTS, owner)]);
  const fs = await store(FILES, 'readwrite');
  await Promise.all(files.map((f) => done(fs.delete(f.id))));
  const ps = await store(PROJECTS, 'readwrite');
  await Promise.all(projects.map((p) => done(ps.delete(p.id))));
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
  view: 'grid' | 'list';
  sort: FileSort;
  /** Light, dark (like Spline) or follow the computer. */
  theme: 'light' | 'dark' | 'system';
  /** The home page's Icon / Logo tab, kept between visits. */
  homeTool: StudioTool;
};

export const DEFAULT_SETTINGS: StudioSettings = {
  defaultSize: 24,
  defaultStroke: 1,
  vectorStroke: 4,
  showGrid: true,
  showPoints: true,
  view: 'grid',
  sort: 'updated',
  theme: 'dark',
  homeTool: 'icon',
};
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
