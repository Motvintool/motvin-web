/**
 * Studio's files in a person's Google Drive, and keeping both the same:
 *
 *   Motvin Studio/
 *     test 1.mot …      one per Studio file, named as in Studio, everything in it
 *     Studio data/      list (names, stars, projects, Trash, which .mot is which)
 *
 * Only a file that changed is sent. A changed file goes up as a new .mot and the list is written last, pointing at it;
 * the one it replaces goes after that. So a sync that stops halfway leaves the last whole state, and two computers
 * saving at the same moment never write over each other's drawing: the second one sees the list moved on, takes that
 * in first and tries again. Everything carries a mark of the Motvin account, so two accounts on one Google Drive stay
 * apart. No Google here: `DriveApi` is given, so this runs against a pretend Drive in tests.
 */
import { OldStudioError } from './browserStore';
import { drawnAt, NOTES, type Side } from './backupMerge';
import {
  dropArriving,
  fileFromBackup,
  goneFrom,
  holdsSynced,
  localSide,
  mergeIn,
  noteSynced,
  projectsFrom,
  readBase,
  readGone,
  sideFromBackup,
  type StudioFile,
  type StudioProject,
} from './files';
import { assertReadable, FORMAT, MOT_MIME, motName, packMot, readMot, roughSize } from './mot';

export type DriveItem = { id: string; name: string; md5Checksum?: string; createdTime?: string; webViewLink?: string; appProperties?: Record<string, string> };
export type DriveApi = {
  /** Everything that matches, oldest first. */
  find(query: string): Promise<DriveItem[]>;
  /** null: not there (any more), or in Drive's trash. */
  about(id: string): Promise<DriveItem | null>;
  read(id: string): Promise<Blob | null>;
  create(meta: { name: string; parents?: string[]; mimeType?: string; appProperties?: Record<string, string> }, data?: Blob): Promise<DriveItem>;
  replace(id: string, data: Blob): Promise<DriveItem>;
  change(id: string, meta: { name?: string }, move?: { to: string; from: string }): Promise<void>;
  remove(id: string): Promise<void>;
};

const ROOT = 'Motvin Studio';
const DATA = 'Studio data';
const OLD_BACKUP = 'motvin-studio-backup.json';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const JSON_MIME = 'application/json';
const LIST_KIND = 'motvin-studio-list';

/** Files past this many letters are packed away from the canvas… */
const HEAVY = 1_000_000;
/** …and past this many go up at most every ten minutes, and when the tab is left. */
export const HUGE = 20_000_000;
export const HUGE_EVERY = 10 * 60_000;
const HOUR = 3_600_000;
/** Drive is looked through this often: what went missing goes back up, what a stopped sync left behind leaves. */
const LOOK_EVERY = HOUR;
/** A .mot nothing points at after this long was left by a sync that stopped (one under way is listed within seconds). */
const STRAY_AFTER = HOUR;

/** A file in the list: what it's filed under, when it was drawn on, and its .mot. */
type Entry = Pick<StudioFile, 'id' | 'name' | 'projectId' | 'trashedAt' | 'createdAt' | 'updatedAt'> &
  Partial<Pick<StudioFile, 'favourite' | 'tool' | 'thumbId' | 'notedAt' | 'savedAt'>> & { drive: string; size?: number; sent?: number };
/** An earlier Studio kept added fonts in Drive too. Fonts stay on each computer now (see `bringFontsHome`). */
type FontEntry = { id: string; label: string; drive: string };
type List = {
  kind: typeof LIST_KIND;
  version: number;
  needs: number;
  files: Entry[];
  projects: Omit<StudioProject, 'owner'>[];
  gone: Record<string, number>;
  fonts?: FontEntry[];
  /** An earlier Studio kept its settings here too. They stay in each browser now, and the file goes at the next sync. */
  settings?: { drive: string };
};

type Places = { root: string; data: string; list?: string; checked?: number };
const placesKey = (owner: string) => `mvs-drive-places:${owner}`;
function readPlaces(owner: string): Places | null {
  try {
    return JSON.parse(localStorage.getItem(placesKey(owner)) ?? 'null') as Places | null;
  } catch {
    return null;
  }
}
function keepPlaces(owner: string, places: Places | null) {
  try {
    if (places) localStorage.setItem(placesKey(owner), JSON.stringify(places));
    else localStorage.removeItem(placesKey(owner));
  } catch {
    /* no storage: looked up again next time */
  }
}
export const forgetPlaces = (owner: string) => keepPlaces(owner, null);

/** A mark for this Motvin account's files in Drive, that doesn't give the account away. */
async function markOf(owner: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`motvin-studio:${owner}`));
  return [...new Uint8Array(hash).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const has = (key: string, value: string) => `appProperties has { key='${key}' and value='${q(value)}' }`;

/** A folder by name, made when it isn't there. */
async function folder(api: DriveApi, name: string, parent?: { id: string; made: boolean }): Promise<{ id: string; made: boolean }> {
  const inside = parent ? ` and '${parent.id}' in parents` : '';
  // (Nothing to look for in a folder that was just made.)
  const [found] = parent?.made ? [] : await api.find(`name = '${q(name)}' and mimeType = '${FOLDER_MIME}'${inside} and trashed = false`);
  const at = found ?? (await api.create({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent.id] } : {}) }));
  return { id: at.id, made: !found };
}

/** The list as this tab last read or wrote it, so it's only fetched when another computer changed it. */
let lastList: { item: DriveItem; text: string } | null = null;
async function readList(api: DriveApi, item: DriveItem): Promise<List | null> {
  if (!item.md5Checksum || lastList?.item.id !== item.id || lastList.item.md5Checksum !== item.md5Checksum) {
    const text = await (await api.read(item.id))?.text();
    if (text === undefined) return null;
    lastList = { item, text };
  }
  try {
    return listFrom(JSON.parse(lastList.text));
  } catch (e) {
    if (e instanceof OldStudioError) throw e;
    return null; // (not ours any more: as if it weren't there)
  }
}

/** Runs `work` over a list, a few at once. */
async function few<T>(list: T[], work: (item: T) => Promise<void>, at = 4) {
  const left = [...list];
  await Promise.all(
    Array.from({ length: Math.min(at, left.length) }, async () => {
      for (let x = left.shift(); x !== undefined; x = left.shift()) await work(x);
    }),
  );
}

const jsonBlob = (v: unknown) => new Blob([JSON.stringify(v)], { type: JSON_MIME });
async function readJson(api: DriveApi, id: string): Promise<unknown> {
  const blob = await api.read(id);
  if (!blob) return null;
  try {
    return JSON.parse(await blob.text());
  } catch {
    return null; // (not ours any more: as if it weren't there)
  }
}

const entryAt = (e: Pick<Entry, 'updatedAt' | 'savedAt'>) => Math.max(e.updatedAt, e.savedAt ?? 0);
const listFrom = (data: unknown): List | null => {
  const l = data as Partial<List> | null;
  if (l?.kind !== LIST_KIND || !Array.isArray(l.files)) return null;
  assertReadable(l);
  return {
    ...(l as List),
    files: l.files.filter((e) => typeof e?.id === 'string' && typeof e.drive === 'string' && Number(e.updatedAt) > 0),
    projects: Array.isArray(l.projects) ? l.projects : [],
    gone: goneFrom(l.gone),
    fonts: (Array.isArray(l.fonts) ? l.fonts : []).filter((f) => typeof f?.id === 'string' && typeof f.drive === 'string'),
    settings: typeof l.settings?.drive === 'string' ? l.settings : undefined,
  };
};
/** What's in the list, whatever order it's written in. */
const listText = (l: List) =>
  JSON.stringify([
    [...l.files].sort((a, b) => (a.id < b.id ? -1 : 1)).map((e) => Object.entries(e).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))), // prettier-ignore
    [...l.projects].sort((a, b) => (a.id < b.id ? -1 : 1)).map((p) => Object.entries(p).sort(([a], [b]) => (a < b ? -1 : 1))),
    Object.entries(l.gone).sort(([a], [b]) => (a < b ? -1 : 1)),
    (l.fonts ?? []).map((f) => f.drive),
    l.settings?.drive,
  ]);

/* ------------------------------------------------- packing big files elsewhere */

let worker: Worker | null = null;
let jobs = 0;
let rest: ReturnType<typeof setTimeout> | undefined;
const waiting = new Map<number, (d: import('./mot.worker').MotDone | null) => void>();
/** Hands a job to the packing worker; null when there is none (then it's done here). */
function away(job: { pack: { owner: string; file: string } } | { read: Blob }): Promise<import('./mot.worker').MotDone | null> {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  try {
    worker ??= new Worker(new URL('./mot.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return Promise.resolve(null);
  }
  const mine = worker;
  mine.onmessage = (e: MessageEvent<import('./mot.worker').MotDone>) => {
    waiting.get(e.data.id)?.(e.data);
    waiting.delete(e.data.id);
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (waiting.size) return;
      worker?.terminate();
      worker = null;
    }, 20_000);
  };
  mine.onerror = () => {
    waiting.forEach((f) => f(null));
    waiting.clear();
    worker = null;
  };
  const id = ++jobs;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    mine.postMessage({ id, ...job });
  });
}

async function packed(owner: string, f: StudioFile): Promise<{ at: Pick<StudioFile, 'updatedAt' | 'savedAt'>; blob: Blob } | null> {
  if (roughSize(f) > HEAVY) {
    const d = await away({ pack: { owner, file: f.id } });
    if (d && !d.error) return d.packed ? { at: d.packed.file, blob: d.packed.blob } : null;
  }
  return { at: { updatedAt: f.updatedAt, savedAt: f.savedAt }, blob: await packMot(f) };
}
async function opened(blob: Blob) {
  if (blob.size > HEAVY / 4) {
    const d = await away({ read: blob });
    if (d?.file) return d.file;
  }
  return readMot(blob);
}

/* ------------------------------------------------------------------ the sync */

export type SyncResult = {
  files: number;
  /** Files brought in. */
  pulled: number;
  /** Drive's fingerprint of the list as it is now. */
  seen?: string;
  /** `stamp` as it was when what's here was read: changes after that are for the next sync. */
  sent: number;
  /** A very big file changed and goes up later: when. */
  later?: number;
  /** Old copies being taken away in Drive, after everything is safe there. */
  tidy?: Promise<void>;
};
export type SyncOptions = {
  /** Drive's fingerprint of the list as the last sync here left it. */
  seen?: string;
  /** Something changed here since. */
  pending: boolean;
  /** Goes up with every change here. */
  stamp: () => number;
  /** Send the very big ones too (the tab is being left, or someone asked). */
  everything?: boolean;
  /** Look every file up in Drive, to put back what went missing. */
  check?: boolean;
  /** The list came down and the page shows what it names (files still on their way show as arriving). */
  onListed?: () => void;
};

/** Files someone is waiting on (opened before they came down): fetched first. */
const wanted = new Set<string>();
export function wantFirst(id: string) {
  wanted.add(id);
}

export async function syncDrive(owner: string, api: DriveApi, options: SyncOptions): Promise<SyncResult> {
  try {
    return await sync(owner, api, options);
  } catch (e) {
    // The folder it was going into is gone: look the places up (or make them) again, once.
    if (!(e instanceof PlaceGone)) throw e;
    forgetPlaces(owner);
    return sync(owner, api, { ...options, seen: undefined, check: true });
  }
}

/** The folder something was to go in isn't there. */
export class PlaceGone extends Error {}

async function sync(owner: string, api: DriveApi, { seen, pending, stamp, everything = false, check = false, onListed }: SyncOptions): Promise<SyncResult> {
  let listed = false;
  const told = () => {
    if (listed) return;
    listed = true;
    onListed?.();
  };
  const mark = await markOf(owner);
  const props = (kind: string, id?: string) => ({ mvsOwner: mark, mvsKind: kind, ...(id ? { mvsId: id } : {}) });
  const ours = (kind?: string) => `${has('mvsOwner', mark)}${kind ? ` and ${has('mvsKind', kind)}` : ''} and trashed = false`;

  let places = readPlaces(owner);
  let item = places?.list ? await api.about(places.list) : null;
  let found: DriveItem[] | null = null;
  let reading: Promise<unknown> | null = null;
  if (!places || !item) {
    const [root, all] = await Promise.all([folder(api, ROOT), api.find(ours())]);
    found = all;
    item = all.find((x) => x.appProperties?.mvsKind === 'list') ?? null;
    if (item) reading = readList(api, item).catch(() => {}); // (ready by the time it's needed)
    const data = await folder(api, DATA, root);
    await reading;
    places = { root: root.id, data: data.id, list: item?.id };
    keepPlaces(owner, places);
    check = true;
  }
  if (Date.now() - (places.checked ?? 0) > LOOK_EVERY) check = true;
  const at = places;

  // (A cleared browser has nothing to compare with: everything comes down again.)
  let known = (await holdsSynced(owner)) ? seen : undefined;
  let pulled = 0;
  /** Sent in an earlier round, while the list hadn't taken them in yet. */
  const sent = new Map<string, Entry>();
  const spare = new Set<string>();

  for (let round = 0; ; round++) {
    if (item && item.md5Checksum && item.md5Checksum === known && !pending && !check) {
      const at = stamp();
      const { files } = await localSide(owner);
      return { files: files.length, pulled, seen: known, sent: at };
    }

    /* what's in Drive */
    const listing = item ? readList(api, item) : Promise.resolve(null);
    const all = check ? (found ?? api.find(ours())) : null;
    found = null;
    let list = await listing.catch(async (e) => (await Promise.resolve(all).catch(() => {}), Promise.reject(e)));
    const items = all || !list ? await (all ?? api.find(ours())) : null;
    const present = items && new Set(items.map((x) => x.id));
    let oldBackup: DriveItem | undefined;
    const side = await localSide(owner);
    if (list) pulled += await takeIn(owner, api, side, list, present, told);
    else {
      // No list (a first sync, or it was deleted): from the .mot files themselves, or what an earlier Studio kept.
      const mots = (items ?? []).filter((x) => x.appProperties?.mvsKind === 'file');
      list = { kind: LIST_KIND, version: FORMAT, needs: 1, files: [], projects: [], gone: {} };
      if (mots.length) {
        const there: Side = { files: [], projects: [], gone: {} };
        const newest = new Map<string, StudioFile>();
        await few(mots, async (m) => {
          const blob = await api.read(m.id);
          const f = blob && (await opened(blob).catch((e) => (e instanceof OldStudioError ? Promise.reject(e) : null)));
          if (!f) return;
          const file = fileFromBackup(f, owner);
          const other = newest.get(file.id);
          if (other && drawnAt(other) >= drawnAt(file)) return;
          newest.set(file.id, file);
          list!.files = [...list!.files.filter((e) => e.id !== file.id), entryOf(file, m.id)];
        });
        there.files = [...newest.values()];
        pulled += await mergeIn(owner, side, there);
      } else {
        [oldBackup] = await api.find(`name = '${OLD_BACKUP}' and '${at.root}' in parents and trashed = false`);
        const old = oldBackup && (await readJson(api, oldBackup.id));
        if (old) pulled += await mergeIn(owner, side, sideFromBackup(owner, old));
      }
      told();
    }
    if (list.fonts?.length) await bringFontsHome(owner, api, list.fonts, readGone(owner));

    /* what's here, sent where Drive doesn't have it */
    const at0 = stamp();
    const here = await localSide(owner);
    const gone = readGone(owner);
    const before = new Map(list.files.map((e) => [e.id, e]));
    const next: List = {
      ...list, // (what a newer Studio keeps in it stays)
      version: Math.max(FORMAT, Number(list.version) || 0),
      files: [],
      projects: here.projects.map(({ owner: _owner, ...p }) => (void _owner, p)), // prettier-ignore
      gone,
      fonts: undefined,
      settings: undefined,
    };
    let later: number | undefined;
    const send: StudioFile[] = [];
    for (const f of here.files) {
      if (f.arriving) {
        // (Still coming down: the list goes on saying what it said; nothing of it goes up.)
        const e = before.get(f.id);
        if (e) next.files.push(e);
        continue;
      }
      const has = [before.get(f.id), sent.get(f.id)].find((e) => e && entryAt(e) === drawnAt(f) && (!present || present.has(e.drive) || sent.get(f.id) === e));
      const was = before.get(f.id);
      if (has) {
        if (has.name !== f.name) await api.change(has.drive, { name: motName(f.name) });
        next.files.push({ ...entryOf(f, has.drive), size: has.size, sent: has.sent });
      } else if (!everything && was?.sent && (was.size ?? 0) > HUGE && Date.now() - was.sent < HUGE_EVERY && (!present || present.has(was.drive))) {
        // A very big one, sent a short while ago: its new name or star goes now, its drawing in a while.
        next.files.push({ ...entryOf(f, was.drive), updatedAt: was.updatedAt, savedAt: was.savedAt, size: was.size, sent: was.sent });
        later = Math.min(later ?? Infinity, was.sent + HUGE_EVERY);
      } else send.push(f);
    }
    // (One that couldn't be read just now, though the list has it: left as it is.)
    const mentioned = new Set(here.files.map((f) => f.id));
    for (const e of list.files) if (!mentioned.has(e.id) && gone[e.id] === undefined && (!present || present.has(e.drive))) next.files.push(e);
    const sendFiles = few(send, async (f) => {
      const p = await packed(owner, f);
      if (!p) return;
      const up = await api.create({ name: motName(f.name), parents: [at.root], mimeType: MOT_MIME, appProperties: props('file', f.id) }, p.blob);
      const earlier = sent.get(f.id);
      if (earlier) spare.add(earlier.drive);
      const e: Entry = { ...entryOf(f, up.id), ...p.at, size: roughSize(f), sent: Date.now() };
      sent.set(f.id, e);
      next.files.push(e);
    });
    await sendFiles;

    /* the list, last */
    const wrote = !item || listText(next) !== listText(list);
    if (wrote) {
      const now = item ? await api.about(item.id) : ((await api.find(ours('list')))[0] ?? null);
      if (round < 5 && (now?.id !== item?.id || now?.md5Checksum !== item?.md5Checksum)) {
        // Another computer saved meanwhile: take that in first, then again.
        item = now;
        at.list = now?.id;
        continue;
      }
      if (item && now) {
        item = await api.replace(item.id, jsonBlob(next));
        lastList = { item, text: JSON.stringify(next) };
      } else {
        const made = await api.create({ name: 'list', parents: [at.data], mimeType: JSON_MIME, appProperties: props('list') }, jsonBlob(next));
        // (Two computers making the first one at the same moment: the older one is the one.)
        const [first] = await api.find(ours('list'));
        if (first && first.id !== made.id) {
          await api.remove(made.id);
          item = first;
          at.list = first.id;
          continue;
        }
        item = made;
        lastList = { item, text: JSON.stringify(next) };
      }
      at.list = item.id;
    }
    known = item?.md5Checksum;
    noteSynced(owner, Object.fromEntries([...next.files.map((e) => [e.id, entryAt(e)]), ...next.projects.map((p) => [p.id, p.createdAt])]));

    /* what nothing points at any more */
    const kept = new Set(next.files.map((e) => e.drive));
    const drop = new Set([
      ...spare,
      ...[...list.files, ...(list.fonts ?? []), ...(list.settings ? [list.settings] : []), ...sent.values()].map((e) => e.drive),
    ]);
    // (And every hour, what a sync that stopped halfway left behind: a tab closed before its old .mot went.)
    for (const x of items ?? []) if (x.appProperties?.mvsKind !== 'list' && Date.now() - Date.parse(x.createdTime ?? '') > STRAY_AFTER) drop.add(x.id);
    // (A failure here doesn't matter: it's tried again another day.)
    const tidy = Promise.all([
      few(
        [...drop].filter((id) => !kept.has(id) && (!present || present.has(id) || spare.has(id))),
        (id) => api.remove(id).catch(() => {}),
      ),
      oldBackup && api.change(oldBackup.id, { name: 'old backup.json' }, { to: at.data, from: at.root }).catch(() => {}),
    ]).then(() => {});

    if (check) at.checked = Date.now();
    keepPlaces(owner, at);
    return { files: here.files.length, pulled, seen: known, sent: at0, later, tidy };
  }
}

function entryOf(f: StudioFile, drive: string): Entry {
  const { id, name, projectId, trashedAt, createdAt, updatedAt, favourite, tool, thumbId, notedAt, savedAt } = f;
  return { id, name, projectId, trashedAt, createdAt, updatedAt, favourite, tool, thumbId, notedAt, savedAt, drive };
}

/**
 * Brings in what the list has newer. What the list says goes on the page first (a file not here yet shows as
 * arriving), then only those drawings are fetched, a few at once, each landing as it comes: the one someone opened first.
 */
async function takeIn(owner: string, api: DriveApi, here: Side, list: List, present: Set<string> | null, onListed?: () => void): Promise<number> {
  const mine = new Map(here.files.map((f) => [f.id, f]));
  const base = readBase(owner);
  // (What it's filed under comes from the list; what's in it from its .mot.)
  const withNotes = (inside: Partial<StudioFile>, e: Entry): StudioFile => {
    const { drive: _drive, size: _size, sent: _sent, ...notes } = e;
    void [_drive, _size, _sent];
    const bare: Partial<StudioFile> = { ...inside };
    for (const k of [...NOTES, 'notedAt', 'updatedAt', 'savedAt'] as const) delete bare[k];
    return fileFromBackup({ ...bare, ...notes } as StudioFile, owner);
  };
  const files: StudioFile[] = [];
  const fetch: Entry[] = [];
  for (const e of list.files) {
    const f = mine.get(e.id);
    const at = entryAt(e);
    const over = Math.max(at, e.notedAt ?? 0) <= Math.max(here.gone[e.id] ?? 0, list.gone[e.id] ?? 0);
    const want = f ? f.arriving || at > drawnAt(f) || (at !== base[e.id] && at !== drawnAt(f)) : !over;
    if (!want) {
      if (f) files.push(withNotes(f, e));
      continue;
    }
    if (present && !present.has(e.drive)) continue; // gone from Drive: what's here stays, and goes up again
    fetch.push(e);
    if (!f) files.push({ ...withNotes({ source: '' }, e), arriving: true });
  }
  let pulled = await mergeIn(owner, here, { files, projects: projectsFrom(list.projects, owner), gone: list.gone });
  onListed?.();

  const left = [...fetch];
  const next = () => {
    const i = left.findIndex((e) => wanted.has(e.id));
    return i >= 0 ? left.splice(i, 1)[0] : left.shift();
  };
  let landed: StudioFile[] = [];
  let landing = Promise.resolve();
  const land = () =>
    (landing = landing.then(async () => {
      if (!landed.length) return;
      const batch = landed;
      landed = [];
      pulled += await mergeIn(owner, await localSide(owner), { files: batch, projects: [], gone: {} });
    }));
  await Promise.all(
    Array.from({ length: Math.min(4, left.length) }, async () => {
      for (let e = next(); e !== undefined; e = next()) {
        const blob = await api.read(e.drive);
        const inside = blob && (await opened(blob).catch((x) => (x instanceof OldStudioError ? Promise.reject(x) : null)));
        if (!inside) {
          // Gone from Drive meanwhile: what was here stays (and goes up again); one only waited for is nothing.
          if (!mine.has(e.id)) await dropArriving(owner, e.id);
          continue;
        }
        landed.push(withNotes(inside, e));
        void land();
      }
    }),
  );
  await land();
  return pulled;
}

/** Fonts an earlier Studio put in Drive come to this computer one last time; then they leave Drive. */
async function bringFontsHome(owner: string, api: DriveApi, fonts: FontEntry[], gone: Record<string, number>) {
  const text = await import('./text');
  text.setFontOwner(owner);
  const here = new Set((await text.addedFonts()).map((f) => f.id));
  const put: import('./text').OwnFont[] = [];
  for (const f of fonts) {
    const blob = gone[f.id] === undefined && !here.has(f.id) ? await api.read(f.drive) : null;
    if (blob) put.push({ id: f.id, label: f.label, data: await blob.arrayBuffer() });
  }
  await text.changeFonts(put, []);
}
