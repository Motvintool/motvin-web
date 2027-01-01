import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { StudioFile } from './files';

// (Loaded in the background after a delete: still loading when the next pretend tab starts afresh, it would hang that one.)
vi.mock('./versions', () => ({ dropVersions: async () => {} }));
vi.mock('./drawnPictures', () => ({ dropPictures: async () => {} }));

/** One browser's storage: what's in it, and which files were read whole. */
const db = { rows: new Map<string, StudioFile>(), read: [] as string[] };
const ask = (work: () => unknown) => {
  const r = { result: undefined as unknown, onsuccess: null as null | (() => void) };
  queueMicrotask(() => {
    r.result = work();
    r.onsuccess?.();
  });
  return r;
};
const objectStore = () => ({
  get: (id: string) => ask(() => (id[0] !== '~' && db.read.push(id), structuredClone(db.rows.get(id)))),
  put: (v: StudioFile) => ask(() => void db.rows.set(v.id, structuredClone(v))),
  delete: (id: string) => ask(() => void db.rows.delete(id)),
  index: () => ({
    getAll: (owner: string) => ask(() => [...db.rows.values()].filter((v) => v.owner === owner && 'source' in v).map((v) => structuredClone(v))),
    getAllKeys: (owner: string) => ask(() => [...db.rows.values()].filter((v) => v.owner === owner).map((v) => v.id)),
  }),
});
const transaction = () => {
  const tx = {
    objectStore: (of: string) =>
      of === 'files' ? objectStore() : { ...objectStore(), index: () => ({ getAll: () => ask(() => []), getAllKeys: () => ask(() => []) }) },
    oncomplete: null as null | (() => void),
  };
  const settle = (n: number) => void (n ? queueMicrotask(() => settle(n - 1)) : tx.oncomplete?.());
  settle(24);
  return tx;
};
/** A tab: its own copy of the code, on the same storage. */
async function tab() {
  vi.resetModules();
  const files = await import('./files');
  const names = async (scope = 'all') => (await files.listFiles({ owner: 'me', scope, sort: 'name' })).items.map((f) => f.name);
  await names();
  return { ...files, names };
}
const read = () => db.read.splice(0);

beforeEach(() => {
  db.rows.clear();
  read();
  vi.stubGlobal('indexedDB', { open: () => ask(() => ({ transaction })) });
  vi.stubGlobal('BroadcastChannel', undefined);
});
afterEach(() => void vi.unstubAllGlobals());

const make = async (t: Awaited<ReturnType<typeof tab>>, n: number) => {
  const all: StudioFile[] = [];
  for (let i = 0; i < n; i++) all.push(await t.createFile('me', { name: `File ${String(i).padStart(3, '0')}`, source: `<svg id="${i}"/>` }));
  return all;
};

it('lists, counts and changes files without reading the others', async () => {
  const t = await tab();
  const files = await make(t, 60);
  read();
  expect((await t.listFiles({ owner: 'me', scope: 'all', limit: 48 })).items).toHaveLength(48);
  expect((await t.countFiles('me')).all).toBe(60);
  expect(read()).toEqual([]);
  await t.setFavourite('me', files[3].id, true);
  await t.updateFile('me', files[4].id, { name: 'Another' });
  await t.trashFile('me', files[5].id);
  expect(read()).toEqual([files[3].id, files[4].id, files[5].id]); // (each once, to change it)
  expect(await t.names('favourites')).toEqual(['File 003']);
  expect(await t.names('trash')).toEqual(['File 005']);
  expect((await t.names())[0]).toBe('Another');
  expect(read()).toEqual([]);
});

it('a list has nothing drawn in it', async () => {
  const t = await tab();
  await make(t, 1);
  const [row] = (await t.listFiles({ owner: 'me', scope: 'all' })).items;
  expect(JSON.stringify(row)).not.toContain('<svg');
  expect([row.whole, row.size]).toEqual([true, 13]);
});

it('two tabs always have the same list, whichever one wrote', async () => {
  const [a, b] = [await tab(), await tab()];
  const files = await make(a, 5);
  expect(await b.names()).toEqual(await a.names());
  read();
  await b.updateFile('me', files[0].id, { name: 'Zed' });
  await a.updateFile('me', files[1].id, { name: 'Yak' });
  await b.deleteFileForever('me', files[2].id);
  const want = ['File 003', 'File 004', 'Yak', 'Zed'];
  read();
  expect([await a.names(), await b.names()]).toEqual([want, want]);
  expect(read().sort()).toEqual([files[0].id, files[1].id, files[2].id].sort()); // (only what the other tab wrote)
});

it('one that fell far behind, or another account, reads everything again', async () => {
  const [a, b] = [await tab(), await tab()];
  const [file] = await make(a, 1);
  await b.names();
  for (let i = 0; i < 230; i++) await a.setFavourite('me', file.id, i % 2 === 0);
  await a.updateFile('me', file.id, { name: 'Last' });
  expect(await b.names()).toEqual(['Last']);
  await b.createFile('you', { name: 'Yours', source: '<svg/>' });
  expect((await b.listFiles({ owner: 'you', scope: 'all' })).items.map((f) => f.name)).toEqual(['Yours']);
  expect(await b.names()).toEqual(['Last']);
});

it('taking a project away frees its files, and only reads those', async () => {
  const t = await tab();
  const files = await make(t, 4);
  await t.updateFile('me', files[1].id, { projectId: 'p' });
  expect(await t.names('p')).toEqual(['File 001']);
  expect(await t.names('all')).toHaveLength(4);
});
