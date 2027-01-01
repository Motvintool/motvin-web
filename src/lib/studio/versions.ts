import { commit } from './browserStore';
import type { StudioFrame, StudioPage } from './files';

/**
 * Figma's version history for a studio file, kept in this browser beside the file (its own database, so the file list
 * stays light): autosaved snapshots and named versions, newest first, at most MAX_VERSIONS per file.
 */
export type FileVersion = {
  id: string;
  fileId: string;
  at: number;
  /** A named version (Save to version history); autosaves have none. */
  name?: string;
  frames: StudioFrame[];
  pages?: StudioPage[];
  pageId?: string;
};

const DB = 'motvin-studio-versions';
const STORE = 'versions';
export const MAX_VERSIONS = 40;

function db(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('This browser can’t keep versions.'));
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('fileId', 'fileId');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function read<T>(fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(d.transaction(STORE, 'readonly').objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}
const write = async (fn: (store: IDBObjectStore) => void): Promise<void> => commit(await db(), STORE, fn);

/** One file's versions, newest first (at most MAX_VERSIONS are ever kept). */
export async function listVersions(fileId: string): Promise<FileVersion[]> {
  const all = await read<FileVersion[]>((s) => s.index('fileId').getAll(IDBKeyRange.only(fileId), MAX_VERSIONS + 5));
  return all.sort((a, b) => b.at - a.at);
}

/** Saves a version; the oldest autosaves go once there are too many (named ones stay while they can). */
export async function saveVersion(v: Omit<FileVersion, 'id' | 'at'> & { at?: number }): Promise<FileVersion> {
  const version: FileVersion = { ...v, id: Math.random().toString(36).slice(2, 12), at: v.at ?? Date.now() };
  await write((s) => s.put(version));
  const list = await listVersions(v.fileId);
  if (list.length > MAX_VERSIONS) {
    const extra = list.length - MAX_VERSIONS;
    const drop = [...list.filter((x) => !x.name).reverse(), ...list.filter((x) => x.name).reverse()].slice(0, extra);
    for (const x of drop) await write((s) => s.delete(x.id));
  }
  return version;
}

/** What a version is called when nobody named it. */
export const SAVED_VERSION = 'Saved version';
export const BEFORE_RESTORE = 'Before restore';
const GIVEN: (string | undefined)[] = [undefined, SAVED_VERSION, BEFORE_RESTORE];

type Work = Pick<FileVersion, 'frames' | 'pages'>;
/** The same drawing? (Which page is being looked at doesn't count.) */
const sameWork = (a: Work, b: Work) => JSON.stringify(a.pages ?? a.frames) === JSON.stringify(b.pages ?? b.frames);

/**
 * What saving a version now should do: add one, give the newest one this name (it's the same drawing, and nobody named
 * it yet), or nothing, when that would only make a second one of it.
 */
export function versionStep(newest: Pick<FileVersion, 'name' | 'frames' | 'pages'> | undefined, now: Work & { name?: string }): 'add' | 'name' | 'nothing' {
  if (!newest || !sameWork(newest, now)) return 'add';
  if (!now.name || now.name === newest.name) return 'nothing';
  if (GIVEN.includes(now.name)) return newest.name ? 'nothing' : 'name';
  return GIVEN.includes(newest.name) ? 'name' : 'add';
}

let saving: Promise<unknown> = Promise.resolve();
/** Saves a version unless the newest one is this same drawing; says whether there was anything to save. */
export function saveVersionIfNew(v: Omit<FileVersion, 'id' | 'at'>): Promise<boolean> {
  // (One at a time, so a second press sees what the first one saved.)
  const run = saving.then(async () => {
    const [newest] = await listVersions(v.fileId);
    const step = versionStep(newest, v);
    if (step === 'add') await saveVersion(v);
    else if (step === 'name') await write((s) => s.put({ ...newest, name: v.name, at: Date.now() }));
    return step !== 'nothing';
  });
  saving = run.catch(() => {});
  return run;
}

export function renameVersion(v: FileVersion, name: string): Promise<void> {
  return write((s) => s.put({ ...v, name: name.trim() || undefined }));
}

export function deleteVersion(id: string): Promise<void> {
  return write((s) => s.delete(id));
}

/** Every version of these files, gone (they're being taken off this computer). */
export async function dropVersions(fileIds: string[]): Promise<void> {
  for (const id of fileIds) {
    const list = await listVersions(id);
    if (list.length) await write((s) => list.forEach((v) => s.delete(v.id)));
  }
}
