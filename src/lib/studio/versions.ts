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

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(d.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

/** One file's versions, newest first (at most MAX_VERSIONS are ever kept). */
export async function listVersions(fileId: string): Promise<FileVersion[]> {
  const all = await run<FileVersion[]>('readonly', (s) => s.index('fileId').getAll(IDBKeyRange.only(fileId), MAX_VERSIONS + 5));
  return all.sort((a, b) => b.at - a.at);
}

/** Saves a version; the oldest autosaves go once there are too many (named ones stay while they can). */
export async function saveVersion(v: Omit<FileVersion, 'id' | 'at'> & { at?: number }): Promise<FileVersion> {
  const version: FileVersion = { ...v, id: Math.random().toString(36).slice(2, 12), at: v.at ?? Date.now() };
  await run('readwrite', (s) => s.put(version));
  const list = await listVersions(v.fileId);
  if (list.length > MAX_VERSIONS) {
    const extra = list.length - MAX_VERSIONS;
    const drop = [...list.filter((x) => !x.name).reverse(), ...list.filter((x) => x.name).reverse()].slice(0, extra);
    for (const x of drop) await run('readwrite', (s) => s.delete(x.id));
  }
  return version;
}

export function renameVersion(v: FileVersion, name: string): Promise<IDBValidKey> {
  return run('readwrite', (s) => s.put({ ...v, name: name.trim() || undefined }));
}

export function deleteVersion(id: string): Promise<undefined> {
  return run('readwrite', (s) => s.delete(id));
}
