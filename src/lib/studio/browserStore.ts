/**
 * Writing to this browser's storage (IndexedDB), and what to say when it can't. A write only counts once the browser
 * has really kept it: a full disk is told at the very end, after each single step looked fine.
 */

/** The computer (or what the browser may use of it) is full: nothing was kept. */
export class StorageFullError extends Error {
  readonly short = 'Not saved: computer full';
  constructor() {
    super('Not saved: this computer is full. Free up some space and it saves by itself.');
  }
}

/** One file with more in it than a browser keeps as one (about 130 MB in Chrome). */
export class FileTooBigError extends Error {
  readonly short = 'Not saved: file too big';
  constructor() {
    super('Not saved: this file is too big for the browser. Move some artboards to another file.');
  }
}

/** A tab from before an update: Studio's storage or files are now newer than it can read. */
export class OldStudioError extends Error {
  constructor() {
    super('Studio was updated. Reload to keep working.');
  }
}

export function storageError(e: unknown): Error {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'QuotaExceededError') return new StorageFullError();
  if (/too large|too big/i.test((e as { message?: string } | null)?.message ?? '')) return new FileTooBigError();
  if (name === 'VersionError') return new OldStudioError();
  return e instanceof Error ? e : new Error('This browser could not save that.');
}

/** Does `work` in one go and waits until the browser has kept it; gives what `work` handed to `give`. `also`: a second store to write with it. */
export function commit<T = void>(
  db: IDBDatabase,
  name: string,
  work: (store: IDBObjectStore, give: (value: T) => void, also?: IDBObjectStore) => void,
  also?: string,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let value: T;
    const tx = db.transaction(also ? [name, also] : name, 'readwrite');
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(storageError(tx.error));
    tx.onerror = () => reject(storageError(tx.error));
    try {
      work(tx.objectStore(name), (v) => (value = v), also ? tx.objectStore(also) : undefined);
    } catch (e) {
      reject(storageError(e));
    }
  });
}

/* ------------------------------------------------- an old tab after an update */

let old = false;
const listeners = new Set<() => void>();
/** This tab has to be reloaded before it can save again. */
export function tellOld() {
  if (old) return;
  old = true;
  listeners.forEach((l) => l());
}
export const isOld = () => old;
export function onOld(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** A newer Studio in another tab may change the storage: let go of it (it would wait for this one forever) and say so. */
export function stepAside(db: IDBDatabase) {
  db.onversionchange = () => {
    db.close();
    tellOld();
  };
}

/* -------------------------------------------------------------- keeping files */

let asked = false;
/** Asks the browser not to clear Studio's files when space runs low. Once per page, after something was made. */
export function askToKeep() {
  if (asked || typeof navigator === 'undefined' || !navigator.storage?.persist) return;
  asked = true;
  void navigator.storage
    .persisted()
    .then((yes) => yes || navigator.storage.persist())
    .catch(() => {});
}
