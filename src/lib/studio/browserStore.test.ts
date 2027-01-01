import { describe, expect, it, vi } from 'vitest';
import { commit, FileTooBigError, isOld, OldStudioError, onOld, stepAside, StorageFullError, storageError } from './browserStore';

/** A database whose write looks fine at first and then ends as told. */
function pretend(end: 'complete' | { name: string; message?: string }) {
  const store = { put: vi.fn() };
  const tx = { objectStore: () => store, error: null as unknown, oncomplete: null as null | (() => void), onabort: null as null | (() => void), onerror: null };
  const transaction = () => {
    setTimeout(() => {
      if (end === 'complete') return tx.oncomplete?.();
      tx.error = end;
      tx.onabort?.();
    });
    return tx;
  };
  return { transaction } as unknown as IDBDatabase;
}

describe('saving in the browser', () => {
  it('counts as saved only once the browser has kept it', async () => {
    const save = (end: Parameters<typeof pretend>[0]) => commit<number>(pretend(end), 'files', (s, give) => void (s.put({}), give(1)));
    expect(await save('complete')).toBe(1);
    await expect(save({ name: 'QuotaExceededError' })).rejects.toBeInstanceOf(StorageFullError);
    await expect(save({ name: 'UnknownError', message: 'The serialized keys and/or value are too large (size=1 bytes)' })).rejects.toBeInstanceOf(
      FileTooBigError,
    );
  });

  it('a tab from before an update lets go of the storage and says so', () => {
    expect(storageError({ name: 'VersionError' })).toBeInstanceOf(OldStudioError);
    const told = vi.fn();
    onOld(told);
    const db = { close: vi.fn(), onversionchange: null as null | (() => void) };
    stepAside(db as unknown as IDBDatabase);
    db.onversionchange!();
    expect(db.close).toHaveBeenCalled();
    expect(told).toHaveBeenCalledOnce();
    expect(isOld()).toBe(true);
  });
});
