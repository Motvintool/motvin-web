import { createHash } from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gunzipSync } from 'zlib';
import type { StudioFile } from './files';

/** Just enough of IndexedDB for files.ts, one per pretend computer. */
function pretendDb() {
  const tables: Record<string, Map<string, { id: string; owner: string }>> = { files: new Map(), projects: new Map() };
  const ask = (work: () => unknown) => {
    const r = { result: undefined as unknown, error: null, onsuccess: null as null | (() => void), onerror: null };
    queueMicrotask(() => {
      r.result = work();
      r.onsuccess?.();
    });
    return r;
  };
  const objectStore = (name: string) => ({
    get: (id: string) => ask(() => structuredClone(tables[name].get(id))),
    put: (v: { id: string; owner: string }) => ask(() => void tables[name].set(v.id, structuredClone(v))),
    delete: (id: string) => ask(() => void tables[name].delete(id)),
    index: () => ({ getAll: (owner: string) => ask(() => structuredClone([...tables[name].values()].filter((v) => v.owner === owner))) }),
  });
  const transaction = () => {
    const tx = { objectStore, oncomplete: null as null | (() => void), onabort: null, onerror: null, error: null };
    // (Done once nothing asked in it is left, as the browser's is.)
    const settle = (n: number) => void (n ? queueMicrotask(() => settle(n - 1)) : tx.oncomplete?.());
    settle(12);
    return tx;
  };
  return { open: () => ask(() => ({ transaction })) };
}

const ME = 'me';
vi.mock('./text', () => ({
  setFontOwner: () => {},
  addedFonts: async () => fonts.here,
  changeFonts: async (put: unknown[], drop: string[]) => void fonts.took.push([put, drop]),
}));
const fonts = vi.hoisted(() => ({ here: [] as { id: string; label: string; data: ArrayBuffer }[], took: [] as unknown[] }));
const versions = vi.hoisted(() => [] as { name?: string; frames: { source: string }[] }[]);
vi.mock('./versions', () => ({ saveVersion: async (v: (typeof versions)[number]) => void versions.push(v), dropVersions: async () => {} }));

vi.mock('firebase/app', () => ({}));
vi.mock('firebase/auth', () => ({}));
vi.mock('@/lib/firebase/auth', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ isFirebaseConfigured: true, firebaseConfig: {} }));

type Kept = { id: string; name: string; data: Buffer; mimeType?: string; parents: string[]; appProperties: Record<string, string>; createdTime: string };
/** A pretend Google Drive: what's in it, and what was asked of it. */
const google = {
  files: [] as Kept[],
  asked: [] as string[],
  /** Runs once, right after someone read the list. */
  meanwhile: null as null | (() => Promise<unknown>),
  /** The next answers, instead of the real thing. */
  refuse: [] as (() => Response)[],
};
let ids = 0;
const about = (f: Kept) => ({ ...f, data: undefined, md5Checksum: createHash('md5').update(f.data).digest('hex'), trashed: false });
const named = (name: string) => google.files.filter((f) => f.name === name);
const mots = () => google.files.filter((f) => f.name.endsWith('.mot'));
const inMot = (f: Kept) => JSON.parse(gunzipSync(f.data).toString()) as { file: Omit<StudioFile, 'owner'> };
const list = () => JSON.parse(named('list')[0].data.toString()) as { files: { id: string; name: string; favourite?: boolean; drive: string }[]; needs: number };
let waiting: { id?: string; meta: Partial<Kept> } | null = null;

async function pretendGoogle(address: string, init: RequestInit = {}): Promise<Response> {
  if (google.refuse.length) return google.refuse.shift()!();
  const url = new URL(address);
  const method = init.method ?? 'GET';
  const type = url.searchParams.get('uploadType');
  const id = /\/files\/([^/]+)$/.exec(url.pathname)?.[1];
  const missing = () => new Response('{}', { status: 404 });
  const keep = (to: string | undefined, meta: Partial<Kept>, data: Buffer) => {
    let f = google.files.find((x) => x.id === to);
    if (to && !f) return missing();
    if (!f) {
      if (meta.parents?.some((p) => !google.files.some((x) => x.id === p))) return missing();
      f = { name: '', parents: [], appProperties: {}, ...meta, id: `f${++ids}`, data, createdTime: new Date(Date.now()).toISOString() };
      google.files.push(f);
    }
    f.data = data;
    google.asked.push(`save ${f.name}`);
    return Response.json(about(f));
  };
  if (url.pathname === '/session') return keep(waiting!.id, waiting!.meta, Buffer.from(await (init.body as Blob).arrayBuffer()));
  if (type === 'resumable') {
    waiting = { id, meta: JSON.parse(init.body as string) as Partial<Kept> };
    return new Response(null, { headers: { Location: 'https://www.googleapis.com/session' } });
  }
  if (type === 'multipart') {
    const body = Buffer.from(await (init.body as Blob).arrayBuffer());
    const at = body.indexOf('\r\n\r\n') + 4;
    const end = body.indexOf('\r\n--mvs', at);
    const from = body.indexOf('\r\n\r\n', end) + 4;
    return keep(id, JSON.parse(body.subarray(at, end).toString()) as Partial<Kept>, body.subarray(from, body.lastIndexOf('\r\n--mvs')));
  }
  if (method === 'POST') return keep(undefined, JSON.parse(init.body as string) as Partial<Kept>, Buffer.alloc(0));
  const f = google.files.find((x) => x.id === id);
  if (id && !f) return missing();
  if (method === 'DELETE') {
    google.files = google.files.filter((x) => x !== f);
    return new Response(null, { status: 204 });
  }
  if (method === 'PATCH') {
    google.asked.push(`rename ${f!.name}`);
    Object.assign(f!, JSON.parse(init.body as string));
    if (url.searchParams.get('addParents')) f!.parents = [url.searchParams.get('addParents')!];
    return Response.json(about(f!));
  }
  if (url.searchParams.get('alt') === 'media') {
    google.asked.push(`read ${f!.name}`);
    const answer = new Response(new Uint8Array(f!.data));
    if (google.meanwhile && f!.name === 'list') {
      const run = google.meanwhile;
      google.meanwhile = null;
      await run();
    }
    return answer;
  }
  if (id) {
    const answer = Response.json(about(f!));
    if (google.meanwhile && f!.name === 'list') {
      const run = google.meanwhile;
      google.meanwhile = null;
      await run();
    }
    return answer;
  }
  const query = url.searchParams.get('q')!;
  const name = /name = '([^']+)'/.exec(query)?.[1];
  const parent = /'([^']+)' in parents/.exec(query)?.[1];
  const marks = [...query.matchAll(/key='([^']+)' and value='([^']+)'/g)];
  const found = google.files.filter(
    (x) => (!name || x.name === name) && (!parent || x.parents.includes(parent)) && marks.every(([, k, v]) => x.appProperties[k] === v),
  );
  return Response.json({ files: found.map(about) });
}

async function computer(ME = 'me') {
  const db = pretendDb();
  const kept = new Map<string, string>();
  const storage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
  vi.resetModules();
  vi.stubGlobal('indexedDB', db);
  const files = await import('./files');
  await files.listProjects(ME); // (opens its own storage now)
  storage.setItem('mvs-drive-account', JSON.stringify({ owner: ME, email: 'x', auto: true, changedAt: Date.now() }));
  storage.setItem('mvs-drive-token', JSON.stringify({ value: 'k', owner: ME, email: 'x', expires: Date.now() + 1e10 }));
  vi.stubGlobal('localStorage', storage);
  const { backupToDrive } = await import('./google');
  const { noteChange } = await import('./driveSync');
  // (What startAutoBackup does: any change waits to go up.)
  files.onFilesChange((from) => (from === 'click' || from === 'drawing') && void noteChange(ME));
  const on = async <T>(work: (f: typeof files) => Promise<T>): Promise<T> => {
    const was = globalThis.localStorage;
    vi.stubGlobal('localStorage', storage);
    vi.advanceTimersByTime(1000);
    try {
      return await work(files);
    } finally {
      vi.stubGlobal('localStorage', was);
    }
  };
  return {
    on,
    sync: (asked = false) => on(async () => (await backupToDrive(ME, { silent: !asked })).pulled),
    syncTold: (onListed: () => void) => on(async () => (await backupToDrive(ME, { silent: true, onListed })).pulled),
    want: (id: string) => on(async () => (await import('./driveFiles')).wantFirst(id)),
    link: (patch: object) => on(async () => (await import('./driveSync')).writeLink(patch)),
    leave: () => on(async () => backupToDrive(ME, { silent: true, leaving: true })),
    list: (scope: string) => on(async (f) => (await f.listFiles({ owner: ME, scope })).items.map((x) => x.name)),
  };
}

describe('two computers and one Drive', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 });
    vi.stubGlobal('BroadcastChannel', undefined);
    google.files = [];
    google.asked = [];
    google.meanwhile = null;
    google.refuse = [];
    fonts.here = [];
    fonts.took = [];
    vi.stubGlobal('fetch', pretendGoogle);
    versions.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const start = async () => {
    const [a, b] = [await computer(), await computer()];
    const file = await a.on((f) => f.createFile(ME, { name: 'Star', source: '<svg/>' }));
    await a.sync();
    expect(await b.sync()).toBe(1);
    return { a, b, id: file.id };
  };

  it('a star, and taking it off, reaches the other one', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.setFavourite(ME, id, true));
    await a.sync();
    expect(await b.sync()).toBe(0); // no new drawing
    expect(await b.list('favourites')).toEqual(['Star']);
    await b.on((f) => f.setFavourite(ME, id, false));
    await b.sync();
    await a.sync();
    expect(await a.list('favourites')).toEqual([]);
  });

  it('Trash and Restore reach the other one, and a new computer gets Trash too', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.trashFile(ME, id));
    await a.sync();
    await b.sync();
    expect(await b.list('all')).toEqual([]);
    expect(await b.list('trash')).toEqual(['Star']);
    const c = await computer();
    await c.sync();
    expect(await c.list('trash')).toEqual(['Star']);
    await b.on((f) => f.restoreFile(ME, id));
    await b.sync();
    await a.sync();
    expect(await a.list('all')).toEqual(['Star']);
    expect(await a.list('trash')).toEqual([]);
  });

  it('one deleted for good goes everywhere and stays gone', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.trashFile(ME, id));
    await a.sync();
    await a.on((f) => f.deleteFileForever(ME, id));
    // The other one, which still has it, syncs first.
    await b.sync();
    for (let i = 0; i < 2; i++) {
      await a.sync();
      await b.sync();
    }
    for (const c of [a, b]) for (const s of ['all', 'trash']) expect(await c.list(s)).toEqual([]);
    expect(mots()).toEqual([]);
    expect(list().files).toEqual([]);
  });

  it('keeps one drawn on elsewhere after it was thrown away', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.trashFile(ME, id));
    await b.on((f) => f.updateFile(ME, id, { source: '<svg id="new"/>' }));
    await a.on((f) => f.emptyTrash(ME));
    await a.sync();
    await b.sync();
    await a.sync();
    expect(await a.list('all')).toEqual(['Star']);
    expect(await b.list('all')).toEqual(['Star']);
  });

  it('a star here and new drawing there both stay', async () => {
    const { a, b, id } = await start();
    await b.on((f) => f.updateFile(ME, id, { source: '<svg id="new"/>' }));
    await a.on((f) => f.setFavourite(ME, id, true));
    await a.on((f) => f.updateFile(ME, id, { name: 'Moon' }, { touch: false }));
    await a.sync();
    await b.sync();
    await a.sync();
    for (const c of [a, b]) {
      const file = await c.on((f) => f.getFile(ME, id));
      expect(file).toMatchObject({ source: '<svg id="new"/>', favourite: true, name: 'Moon' });
    }
  });

  it('drawn on by both: the newer one stays, the older one goes to version history', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.updateFile(ME, id, { source: '<svg id="a"/>' }));
    await b.on((f) => f.updateFile(ME, id, { source: '<svg id="b"/>' }));
    await a.sync();
    expect(versions).toEqual([]);
    await b.sync();
    await a.sync();
    expect((await a.on((f) => f.getFile(ME, id)))!.source).toBe('<svg id="b"/>');
    expect(versions.map((v) => v.frames[0].source)).toEqual(['<svg id="a"/>']);
  });

  it('drawn on by one only: no versions made, and an open one is told', async () => {
    const { a, b, id } = await start();
    const told = vi.fn();
    await b.on(async (f) => f.onFilesSynced(told));
    for (const n of [1, 2]) {
      await a.on((f) => f.updateFile(ME, id, { source: `<svg id="${n}"/>` }));
      await a.sync();
      await b.sync();
    }
    expect(told.mock.calls).toEqual([[{ ids: [id], redrawn: [id] }], [{ ids: [id], redrawn: [id] }]]);
    await b.on((f) => f.updateFile(ME, id, { source: '<svg id="3"/>' }));
    await b.sync();
    await a.sync();
    expect(versions).toEqual([]);
  });

  it('projects: renamed, filed under and deleted on both', async () => {
    const { a, b, id } = await start();
    const p = await a.on((f) => f.createProject(ME, 'Icons'));
    await a.on((f) => f.updateFile(ME, id, { projectId: p.id }, { touch: false }));
    await a.on((f) => f.renameProject(ME, p.id, 'Brand'));
    await a.sync();
    await b.sync();
    expect(await b.list(p.id)).toEqual(['Star']);
    expect((await b.on((f) => f.listProjects(ME))).map((x) => x.name)).toEqual(['Brand']);
    await b.on((f) => f.deleteProject(ME, p.id));
    await b.sync();
    await a.sync();
    await b.sync();
    for (const c of [a, b]) {
      expect(await c.on((f) => f.listProjects(ME))).toEqual([]);
      expect(await c.list('all')).toEqual(['Star']);
      expect((await c.on((f) => f.getFile(ME, id)))!.projectId).toBeNull();
    }
  });

  it('clearing one browser brings everything back, even after making a new file', async () => {
    const { a } = await start();
    await a.on((f) => f.deleteAllLocal(ME));
    await a.on((f) => f.createFile(ME, { name: 'New', source: '<svg/>' }));
    await a.sync();
    expect((await a.list('all')).sort()).toEqual(['New', 'Star']);
  });

  it('a downloaded backup brings back what was deleted for good, and it stays', async () => {
    const { a, b, id } = await start();
    const saved = await a.on((f) => f.exportBackup(ME));
    await a.on((f) => f.trashFile(ME, id));
    await a.on((f) => f.emptyTrash(ME));
    await a.sync();
    await b.sync();
    await a.on((f) => f.importBackup(ME, saved));
    await a.sync();
    await b.sync();
    await a.sync();
    expect(await a.list('all')).toEqual(['Star']);
    expect(await b.list('all')).toEqual(['Star']);
  });

  it('settles: a sync with nothing new changes nothing', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.setFavourite(ME, id, true));
    await a.sync();
    await b.sync();
    const heard = vi.fn();
    await b.on(async (f) => f.onFilesChange(heard));
    await b.sync();
    expect(heard).not.toHaveBeenCalled();
  });

  it('with nothing new, neither reads nor saves; and two computers settle', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.setFavourite(ME, id, true));
    for (const c of [a, b, a, b]) await c.sync();
    google.asked = [];
    for (const c of [a, b, a, b]) await c.sync();
    expect(google.asked).toEqual([]);
  });

  it('what comes from Drive isn’t a change to send: one sync, not two', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.updateFile(ME, id, { source: '<svg id="new"/>' }));
    await a.sync();
    expect(await b.on(async () => (await import('./driveSync')).driveDue(ME))).toBe(false);
    expect(await b.sync()).toBe(1);
    const { driveDue } = await b.on(() => import('./driveSync'));
    expect(await b.on(async () => driveDue(ME))).toBe(false);
  });

  it('two syncing at the same moment: neither change is lost from Drive', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.setFavourite(ME, id, true));
    await b.on((f) => f.createFile(ME, { name: 'From B', source: '<svg/>' }));
    google.meanwhile = () => b.sync(); // b saves after a looked at the list
    await a.sync();
    expect(
      list()
        .files.map((f) => [f.name, !!f.favourite])
        .sort(),
    ).toEqual([
      ['From B', false],
      ['Star', true],
    ]);
  });

  it('a big file goes up whole, and comes back', async () => {
    const { a, b, id } = await start();
    const source = `<svg>${'é'.repeat(3_000_000)}</svg>`;
    await a.on((f) => f.updateFile(ME, id, { source }));
    google.asked = [];
    await a.sync();
    expect(google.asked).toEqual(['save Star.mot', 'save list']);
    await b.sync();
    expect((await b.on((f) => f.getFile(ME, id)))!.source === source).toBe(true);
  });

  it('a cleared browser never empties Drive', async () => {
    const { a } = await start();
    await a.on((f) => f.deleteAllLocal(ME));
    await a.sync();
    expect(mots().map((f) => f.name)).toEqual(['Star.mot']);
    expect(await a.list('all')).toEqual(['Star']);
  });

  it('Drive holds one .mot per file, named as in Studio, and Studio’s own things apart', async () => {
    const { a } = await start();
    await a.on((f) => f.createFile(ME, { name: 'test 1', source: '<svg/>', frames: [{ id: 'x', name: 'x', source: '<svg/>', x: 0, y: 0 }] }));
    await a.on((f) => f.createFile(ME, { name: 'a/b: c', source: '<svg/>' }));
    await a.on(async (f) => void f.writeSettings({ defaultSize: 48 }));
    fonts.here = [{ id: 'own-1', label: 'Mine', data: new TextEncoder().encode('font').buffer as ArrayBuffer }];
    await a.sync();
    const [root, data] = ['Motvin Studio', 'Studio data'].map((n) => named(n)[0].id);
    const inside = (p: string) => google.files.filter((f) => f.parents[0] === p).map((f) => f.name);
    expect(inside(root).sort()).toEqual(['Star.mot', 'Studio data', 'a-b- c.mot', 'test 1.mot']);
    expect(inside(data).sort()).toEqual(['list']);
    // (Settings and own fonts stay on the computer.)
    expect(named('Mine')).toHaveLength(0);
    expect(inMot(named('test 1.mot')[0]).file.frames).toHaveLength(1);
  });

  it('only the file that changed is sent; a star or a name sends no drawing', async () => {
    const { a, b, id } = await start();
    const other = await a.on((f) => f.createFile(ME, { name: 'Moon', source: '<svg/>' }));
    await a.sync();
    await b.sync();
    google.asked = [];
    await a.on((f) => f.updateFile(ME, other.id, { source: '<svg id="2"/>' }));
    await a.sync();
    expect(google.asked).toEqual(['save Moon.mot', 'save list']);
    google.asked = [];
    await b.sync();
    expect(google.asked).toEqual(['read list', 'read Moon.mot']);
    google.asked = [];
    await a.on((f) => f.setFavourite(ME, id, true));
    await a.on((f) => f.updateFile(ME, id, { name: 'Sun' }, { touch: false }));
    await a.sync();
    expect(google.asked).toEqual(['rename Star.mot', 'save list']);
    expect(
      mots()
        .map((f) => f.name)
        .sort(),
    ).toEqual(['Moon.mot', 'Sun.mot']); // the older Moon.mot is gone
  });

  it('two Motvin accounts on one Google Drive never see each other’s files', async () => {
    const { a, id } = await start();
    const c = await computer('someone');
    expect(await c.sync()).toBe(0);
    const theirs = await c.on((f) => f.createFile('someone', { name: 'Star', source: '<svg id="theirs"/>' }));
    await c.sync();
    await a.on((f) => f.setFavourite(ME, id, true));
    await a.sync();
    expect(await a.list('all')).toEqual(['Star']);
    expect(await c.on(async (f) => (await f.listFiles({ owner: 'someone', scope: 'all' })).items.map((x) => x.id))).toEqual([theirs.id]);
    expect(mots()).toHaveLength(2);
  });

  it('a computer whose clock is behind: its newer drawing still counts as newer', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.updateFile(ME, id, { source: '<svg id="a"/>' }));
    await a.sync();
    await b.sync();
    const now = Date.now();
    vi.setSystemTime(now - 3_600_000);
    await b.on((f) => f.updateFile(ME, id, { source: '<svg id="later"/>' }));
    await b.on((f) => f.setFavourite(ME, id, true));
    await b.on((f) => f.setFavourite(ME, id, false));
    await b.sync();
    vi.setSystemTime(now + 5000);
    await a.sync();
    expect((await a.on((f) => f.getFile(ME, id)))!.source).toBe('<svg id="later"/>');
    vi.setSystemTime(now - 3_600_000);
    await b.on((f) => f.trashFile(ME, id));
    await b.sync();
    await a.sync();
    expect(await a.list('trash')).toEqual(['Star']);
    expect(await b.list('trash')).toEqual(['Star']);
  });

  it('both save a drawing at the same moment: both survive, the older one in version history', async () => {
    const { a, b, id } = await start();
    await b.on((f) => f.updateFile(ME, id, { source: '<svg id="b"/>' }));
    await a.on((f) => f.updateFile(ME, id, { source: '<svg id="a"/>' }));
    google.meanwhile = () => b.sync();
    await a.sync();
    await b.sync();
    for (const c of [a, b]) expect((await c.on((f) => f.getFile(ME, id)))!.source).toBe('<svg id="a"/>');
    expect(versions.map((v) => v.frames[0].source)).toContain('<svg id="b"/>');
    expect(mots()).toHaveLength(1);
  });

  it('what a newer Studio keeps in a file is carried along by one that doesn’t know it', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.updateFile(ME, id, { motion: { frames: [1, 2] } } as never));
    await a.sync();
    await b.sync();
    await b.on((f) => f.updateFile(ME, id, { source: '<svg id="b"/>' }));
    await b.sync();
    await a.sync();
    expect(await a.on((f) => f.getFile(ME, id))).toMatchObject({ source: '<svg id="b"/>', motion: { frames: [1, 2] } });
  });

  it('files from a Studio this one is too old for: nothing is touched, on either side', async () => {
    const { a, b, id } = await start();
    const f = named('list')[0];
    f.data = Buffer.from(JSON.stringify({ ...JSON.parse(f.data.toString()), needs: 99 }));
    await b.on((x) => x.updateFile(ME, id, { source: '<svg id="old"/>' }));
    google.asked = [];
    await expect(b.sync()).rejects.toThrow('Reload to keep working');
    expect(google.asked).toEqual(['read list']);
    void a;
  });

  it('the one backup file of an earlier Studio becomes .mot files, and is kept aside', async () => {
    const a = await computer();
    const old = { id: 'old1', tool: 'logo', name: 'From before', source: '<svg/>', projectId: 'p', createdAt: 5, updatedAt: 6, trashedAt: null };
    google.files.push({ id: 'root', name: 'Motvin Studio', data: Buffer.alloc(0), parents: [], appProperties: {}, createdTime: '2026-01-01' });
    const backup = {
      kind: 'motvin-studio-backup',
      version: 1,
      exportedAt: '',
      projects: [{ id: 'p', name: 'Brand', createdAt: 5 }],
      files: [old],
      gone: { x: 9 },
    };
    google.files.push({ id: 'bk', name: 'motvin-studio-backup.json', data: Buffer.from(JSON.stringify(backup)), parents: ['root'], appProperties: {}, createdTime: '2026-01-01' }); // prettier-ignore
    expect(await a.sync()).toBe(1);
    expect(mots().map((f) => f.name)).toEqual(['From before.mot']);
    expect(named('old backup.json')[0].parents).toEqual([named('Studio data')[0].id]);
    const b = await computer();
    expect(await b.sync()).toBe(1);
    expect(await b.list('p')).toEqual(['From before']);
    const c = await computer('someone');
    expect(await c.sync()).toBe(0);
  });

  it('someone deleted things in Drive: they are put back', async () => {
    const { a, b, id } = await start();
    await a.on((f) => f.createFile(ME, { name: 'Moon', source: '<svg/>' }));
    await a.sync();
    await b.sync();
    const lose = (test: (f: Kept) => boolean) => (google.files = google.files.filter((f) => !test(f)));
    lose((f) => f.name === 'Star.mot'); // one file
    await a.sync(true);
    expect(
      mots()
        .map((f) => f.name)
        .sort(),
    ).toEqual(['Moon.mot', 'Star.mot']);
    lose((f) => f.name === 'list'); // the list: made again from the files, even by a new computer
    const c = await computer();
    expect(await c.sync()).toBe(2);
    expect((await c.list('all')).sort()).toEqual(['Moon', 'Star']);
    google.files = []; // everything
    await b.sync();
    expect(mots()).toHaveLength(2);
    await a.sync();
    expect(mots()).toHaveLength(2);
    expect((await a.on((f) => f.getFile(ME, id)))!.name).toBe('Star');
  });

  it('a .mot that can’t be read isn’t taken for a deleted file', async () => {
    const { a, id } = await start();
    named('Star.mot')[0].data = Buffer.from('not a file');
    const c = await computer();
    await c.sync();
    await c.on((f) => f.createFile(ME, { name: 'New', source: '<svg/>' }));
    await c.sync();
    expect(
      list()
        .files.map((f) => f.name)
        .sort(),
    ).toEqual(['New', 'Star']);
    await a.sync();
    expect((await a.on((f) => f.getFile(ME, id)))!.source).toBe('<svg/>');
  });

  it('what a stopped sync left behind goes within the hour', async () => {
    const { a } = await start();
    const left = { ...mots()[0], id: 'left', name: 'Star.mot' };
    google.files.push(left);
    await a.sync(true);
    expect(google.files).toContain(left); // (just made: another computer may be about to list it)
    vi.advanceTimersByTime(30 * 60_000);
    await a.sync();
    expect(google.files).toContain(left); // (not looked for again yet)
    vi.advanceTimersByTime(2 * 3_600_000);
    await a.sync();
    expect(google.files.some((f) => f.id === 'left')).toBe(false);
    expect(mots()).toHaveLength(1);
  });

  it('a very big file goes up at most every ten minutes, or when the tab is left', async () => {
    const { a, b, id } = await start();
    const big = (n: number) => `<svg id="${n}">${'x'.repeat(20_000_100)}</svg>`;
    const saves = () => google.asked.filter((x) => x === 'save Star.mot').length;
    await a.on((f) => f.updateFile(ME, id, { source: big(1) }));
    google.asked = [];
    await a.sync();
    expect(saves()).toBe(1);
    await a.on((f) => f.updateFile(ME, id, { source: big(2) }));
    await a.on((f) => f.setFavourite(ME, id, true));
    await a.sync();
    expect(saves()).toBe(1);
    expect(list().files[0].favourite).toBe(true); // its star doesn't wait
    await b.sync();
    expect((await b.on((f) => f.getFile(ME, id)))!.source.slice(0, 12)).toBe('<svg id="1">');
    await a.leave();
    expect(saves()).toBe(2);
    await a.on((f) => f.updateFile(ME, id, { source: big(3) }));
    await a.sync();
    expect(saves()).toBe(2);
    vi.advanceTimersByTime(11 * 60_000);
    await a.sync();
    expect(saves()).toBe(3);
    await b.sync();
    expect((await b.on((f) => f.getFile(ME, id)))!.source.slice(0, 12)).toBe('<svg id="3">');
  }, 20_000);

  it('settings stay in each browser; what an earlier Studio kept in Drive goes, its fonts to the computer first', async () => {
    const { a, b } = await start();
    await a.on(async (f) => void f.writeSettings({ defaultSize: 48 }));
    await a.sync();
    await b.sync();
    expect(await b.on(async (f) => f.readSettings().defaultSize)).toBe(24);
    expect(named('settings')).toHaveLength(0);
    expect(fonts.took).toEqual([]);
    // As the earlier Studio left it: a font of its own and its settings, both in the list.
    const file = named('list')[0];
    google.files.push(
      { ...file, id: 'font-1', name: 'Mine', data: Buffer.from('font') },
      { ...file, id: 'set-1', name: 'settings', data: Buffer.from('{"value":{"defaultSize":96}}') },
    );
    file.data = Buffer.from(
      JSON.stringify({
        ...JSON.parse(file.data.toString()),
        fonts: [{ id: 'own-1', label: 'Mine', drive: 'font-1' }],
        settings: { at: Date.now(), drive: 'set-1' },
      }),
    );
    await b.on((f) => f.createFile(ME, { name: 'New', source: '<svg/>' }));
    await b.sync();
    expect(fonts.took).toMatchObject([[[{ id: 'own-1', label: 'Mine' }], []]]);
    expect(named('Mine')).toHaveLength(0);
    expect(named('settings')).toHaveLength(0);
    expect(JSON.parse(named('list')[0].data.toString()).settings).toBeUndefined();
    await a.sync();
    expect(fonts.took).toHaveLength(1);
    expect(await a.on(async (f) => f.readSettings().defaultSize)).toBe(48);
    expect(await b.on(async (f) => f.readSettings().defaultSize)).toBe(24);
  });

  it('Google busy: it waits and goes on; full or blocked: it says so', async () => {
    const { a, id } = await start();
    const no = (status: number, reason: string) => () => Response.json({ error: { message: reason, errors: [{ reason }] } }, { status });
    await a.on((f) => f.setFavourite(ME, id, true));
    google.refuse = [no(403, 'userRateLimitExceeded')];
    await a.sync();
    expect(list().files[0].favourite).toBe(true);
    google.refuse = [no(403, 'storageQuotaExceeded')];
    await expect(a.sync(true)).rejects.toThrow('Your Google Drive is full');
    google.refuse = [no(403, 'domainPolicy')];
    await expect(a.sync(true)).rejects.toThrow('Your company blocks');
  }, 10_000);
  it('a new computer gets the list first, then each file lands; a placeholder never goes up', async () => {
    const { a, id } = await start();
    await a.on((f) => f.createFile(ME, { name: 'Moon', source: '<svg id="moon"/>' }));
    await a.sync();
    const c = await computer();
    google.asked = [];
    let readsAtListed = -1;
    await c.syncTold(() => {
      readsAtListed = google.asked.filter((x) => /^read .*\.mot$/.test(x)).length;
    });
    expect(readsAtListed).toBe(0); // (the page knows the files before any drawing is fetched)
    expect((await c.list('all')).sort()).toEqual(['Moon', 'Star']);
    const star = await c.on((f) => f.getFile(ME, id));
    expect(star!.arriving).toBeUndefined();
    expect(star!.source).toBe('<svg/>');
    expect(google.asked.filter((x) => x.startsWith('save'))).toEqual([]);
    expect(mots()).toHaveLength(2);
  });

  it('a file opened before it came down is fetched first', async () => {
    const { a } = await start();
    const ids: string[] = [];
    for (const n of [1, 2, 3, 4, 5, 6]) ids.push((await a.on((f) => f.createFile(ME, { name: `F${n}`, source: `<svg id="${n}"/>` }))).id);
    await a.sync();
    const c = await computer();
    await c.want(ids[5]);
    google.asked = [];
    await c.sync();
    expect(google.asked.filter((x) => /^read .*\.mot$/.test(x))[0]).toBe('read F6.mot');
    expect((await c.list('all')).sort()).toEqual(['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'Star']);
  });

  it('a placeholder a stopped sync left behind is fetched again, never sent', async () => {
    const { a, id } = await start();
    const star = (await a.on((f) => f.getFile(ME, id)))!;
    await a.on((f) => f.deleteAllLocal(ME));
    await a.on((f) => f.mergeIn(ME, { files: [], projects: [], gone: {} }, { files: [{ ...star, source: '', arriving: true }], projects: [], gone: {} }));
    expect((await a.on((f) => f.getFile(ME, id)))!.arriving).toBe(true);
    await a.link({ changedAt: 0 }); // (nothing waiting to go up, and the list in Drive unchanged: it still looks again)
    google.asked = [];
    await a.sync();
    const back = (await a.on((f) => f.getFile(ME, id)))!;
    expect(back.arriving).toBeUndefined();
    expect(back.source).toBe('<svg/>');
    expect(google.asked.filter((x) => x.startsWith('save'))).toEqual([]);
    expect(mots()).toHaveLength(1);
  });
});
