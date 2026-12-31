/**
 * Studio's files in a person's Google Drive, and keeping both the same:
 *
 *   Motvin Studio/
 *     test 1.mot …      one per Studio file, named as in Studio, everything in it
 *     Studio data/      list (names, stars, projects, Trash, which .mot is which), and each file's picture
 *
 * Only a file that changed is sent. A changed file goes up as a new .mot and the list is written last, pointing at it;
 * the one it replaces goes after that. So a sync that stops halfway leaves the last whole state, and two computers
 * saving at the same moment never write over each other's drawing: the second one sees the list moved on, takes that
 * in first and tries again. Everything carries a mark of the Motvin account, so two accounts on one Google Drive stay
 * apart. A big file's edits go beside its .mot in one small file (`driveChanges.ts`), and all of it only now and then. A
 * file not on this computer is only named here, with its picture; it comes down when it's opened, like
 * Figma's (`fileDown.ts`). No Google here: `DriveApi` is given, so this runs against a pretend Drive in tests.
 */
import { OldStudioError } from './browserStore';
import { bringWhole, CHANGE_FORMAT, changeOf, readChange, readIndex } from './driveChanges';
import { PICTURES } from './cover';
import { drawnAt, mergeSides, NOTES, type Side } from './backupMerge';
import {
  fileFromBackup,
  getFile,
  goneFrom,
  holdsSynced,
  localRows,
  localSide,
  mergeIn,
  noteSynced,
  projectsFrom,
  readBase,
  readGone,
  sideFromBackup,
  TRASH_DAYS,
  type StudioFile,
  type StudioProject,
} from './files';
import { rowOf, type FileRow } from './fileRows';
import type { LibraryInfo } from './libraries';
import { away } from './motWorker';
import { assertReadable, FORMAT, isWhole, MOT_MIME, motName, pack, packParts, PARTS_FORMAT, roughSize } from './mot';

export type DriveItem = { id: string; name: string; md5Checksum?: string; createdTime?: string; webViewLink?: string; appProperties?: Record<string, string> };
export type DriveApi = {
  /** Everything that matches, oldest first. */
  find(query: string): Promise<DriveItem[]>;
  /** null: not there (any more), or in Drive's trash. */
  about(id: string): Promise<DriveItem | null>;
  /** `part`: only these bytes of it. */
  read(id: string, part?: [number, number]): Promise<Blob | null>;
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
/** A big file with changes beside it goes up whole again when that's this long ago (at its next edit). */
const FULL_EVERY = 24 * HOUR;
/** Drive is looked through this often: what went missing goes back up, what a stopped sync left behind leaves. */
const LOOK_EVERY = HOUR;
/** A .mot nothing points at after this long was left by a sync that stopped (one under way is listed within seconds). */
const STRAY_AFTER = HOUR;

/** A file in the list: what it's filed under, when it was drawn on, and its .mot. */
type Entry = Pick<StudioFile, 'id' | 'name' | 'projectId' | 'trashedAt' | 'createdAt' | 'updatedAt'> &
  Partial<Pick<StudioFile, 'favourite' | 'tool' | 'thumbId' | 'notedAt' | 'savedAt'>> & {
    drive: string;
    size?: number;
    sent?: number;
    /** How much of the .mot opens it, when its other pages are parts of their own. */
    head?: number;
    /** Where the .mot says which drawings are in it, and what changed since (`size`, `sent` and `head` are the .mot's). */
    index?: [number, number];
    change?: { drive: string; md5?: string };
    /** Its picture, and which drawing it's of; no `drive`: none could be made. */
    cover?: { drive?: string; of: string };
    /** What it published, for the list of libraries. */
    lib?: LibraryInfo;
  };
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

type Places = { root: string; data: string; list?: string; checked?: number; covers?: number };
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

/* ------------------------------------------------------ packing and opening */

async function packed(
  owner: string,
  f: StudioFile,
): Promise<{ at: Pick<StudioFile, 'updatedAt' | 'savedAt'>; blob: Blob; head?: number; index?: [number, number] } | null> {
  if (roughSize(f) > HEAVY) {
    const d = await away({ pack: { owner, file: f.id } });
    if (d && !d.error) return d.packed ? { at: d.packed.file, blob: d.packed.blob, head: d.packed.head, index: d.packed.index } : null;
  }
  return { at: { updatedAt: f.updatedAt, savedAt: f.savedAt }, ...(await packParts(f)) };
}
/** What changed since its .mot, when that's little enough to go up on its own. */
async function smallChange(owner: string, api: DriveApi, id: string, was: Entry): Promise<Awaited<ReturnType<typeof changeOf>>> {
  if (!was.index || (was.change && Date.now() - (was.sent ?? 0) > FULL_EVERY)) return null;
  const index = await readIndex(api, was.drive, was.index);
  const older = was.change ? await readChange(api, was.change.drive, was.drive) : null;
  if (!index || (was.change && !older)) return null;
  return changeOf(owner, id, was.drive, index, older).catch(() => null);
}
/** When a very big file's picture was last made here: while it's drawn on, not after every change. */
const pictured = new Map<string, number>();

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
  // (The first time with pictures, or with new ones: every file gets its own.)
  if (Date.now() - (places.checked ?? 0) > LOOK_EVERY || places.covers !== PICTURES) check = true;
  const at = places;

  // (A cleared browser has nothing to compare with: everything comes down again.)
  let known = (await holdsSynced(owner)) ? seen : undefined;
  let pulled = 0;
  /** Sent in an earlier round, while the list hadn't taken them in yet. */
  const sent = new Map<string, Entry>();
  const spare = new Set<string>();
  const covers = new Map<string, NonNullable<Entry['cover']>>();

  for (let round = 0; ; round++) {
    if (item && item.md5Checksum && item.md5Checksum === known && !pending && !check) {
      const at = stamp();
      const { files } = await localRows(owner);
      return { files: files.length, pulled, seen: known, sent: at };
    }

    /* what's in Drive */
    const listing = item ? readList(api, item) : Promise.resolve(null);
    const all = check ? (found ?? api.find(ours())) : null;
    found = null;
    let list = await listing.catch(async (e) => (await Promise.resolve(all).catch(() => {}), Promise.reject(e)));
    const items = all || !list ? await (all ?? api.find(ours())) : null;
    const present = items && new Set(items.map((x) => x.id));
    // (Changes that aren't what went up any more are as good as gone: whoever has the file sends it again.)
    const sound = (c: NonNullable<Entry['change']>) => items!.some((x) => x.id === c.drive && (!c.md5 || !x.md5Checksum || x.md5Checksum === c.md5));
    let oldBackup: DriveItem | undefined;
    if (list) pulled += await takeIn(owner, api, list, present, told);
    else {
      const side = await localSide(owner);
      // No list (a first sync, or it was deleted): from the .mot files themselves, or what an earlier Studio kept.
      const mots = (items ?? []).filter((x) => x.appProperties?.mvsKind === 'file');
      list = { kind: LIST_KIND, version: FORMAT, needs: 1, files: [], projects: [], gone: {} };
      if (mots.length) {
        const there: Side = { files: [], projects: [], gone: {} };
        const newest = new Map<string, StudioFile>();
        const lastChange = async (m: DriveItem): Promise<DriveItem | undefined> => {
          const near = (items ?? []).filter((x) => x.appProperties?.mvsKind === 'change' && x.appProperties.mvsId === m.appProperties?.mvsId);
          let last: { item: DriveItem; at: number } | undefined;
          for (const item of near) {
            const c = await readChange(api, item.id, m.id);
            if (c && (!last || entryAt(c.file) > last.at)) last = { item, at: entryAt(c.file) };
          }
          return last?.item;
        };
        await few(mots, async (m) => {
          const change = await lastChange(m);
          const f = (change && (await bringWhole(api, { mot: m.id, change: change.id }))) ?? (await bringWhole(api, { mot: m.id }));
          if (!f) return;
          const file = fileFromBackup(f, owner);
          const other = newest.get(file.id);
          if (other && drawnAt(other) >= drawnAt(file)) return;
          newest.set(file.id, file);
          list!.files = [
            ...list!.files.filter((e) => e.id !== file.id),
            { ...entryOf(rowOf(file), m.id), head: Number(m.appProperties?.mvsHead) || undefined, change: change && { drive: change.id } },
          ];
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
    // (Without their drawings: only what goes up is read whole, when its turn comes.)
    const here = await localRows(owner);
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
    const send: FileRow[] = [];
    const there = (e: Entry) => !present || (present.has(e.drive) && (!e.change || sound(e.change)));
    // A very big one, all of it sent a short while ago: its new name or star goes now, its drawing in a while.
    const soon = (was?: Entry) =>
      Boolean(!everything && was?.sent && (was.size ?? 0) > HUGE && Date.now() - was.sent < HUGE_EVERY && (!present || present.has(was.drive)));
    const wait = (f: FileRow, was: Entry) => {
      next.files.push({ ...entryOf(f, was.drive), updatedAt: was.updatedAt, savedAt: was.savedAt, ...inDrive(was) });
      later = Math.min(later ?? Infinity, was.sent! + HUGE_EVERY);
    };
    for (const f of here.files) {
      if (f.arriving) {
        // (Only its name is here: its star, project or Trash may have changed; its drawing is the list's.)
        const e = before.get(f.id);
        if (!e) continue;
        if (e.name !== f.name) await api.change(e.drive, { name: motName(f.name) });
        const { updatedAt, savedAt, createdAt, lib } = e;
        next.files.push({ ...entryOf(f, e.drive), updatedAt, savedAt, createdAt, ...inDrive(e), lib });
        continue;
      }
      const has = [before.get(f.id), sent.get(f.id)].find((e) => e && entryAt(e) === drawnAt(f) && (there(e) || sent.get(f.id) === e));
      const was = before.get(f.id);
      if (has) {
        if (has.name !== f.name) await api.change(has.drive, { name: motName(f.name) });
        next.files.push({ ...entryOf(f, has.drive), ...inDrive(has) });
      } else if (!was?.index && soon(was)) wait(f, was!);
      else send.push(f);
    }
    // (One that couldn't be read just now, though the list has it: left as it is.)
    const mentioned = new Set(here.files.map((f) => f.id));
    for (const e of list.files) if (!mentioned.has(e.id) && gone[e.id] === undefined && (!present || present.has(e.drive))) next.files.push(e);
    const sendFiles = few(send, async (row) => {
      const last = sent.get(row.id) ?? before.get(row.id);
      const small = last && (!present || present.has(last.drive)) ? await smallChange(owner, api, row.id, last) : null;
      if (last && small) {
        const up = await api.create(
          { name: `${row.id}.changes`, parents: [at.data], mimeType: MOT_MIME, appProperties: props('change', row.id) },
          await pack(small.change),
        );
        if (last.name !== row.name) await api.change(last.drive, { name: motName(row.name) });
        const earlier = sent.get(row.id)?.change;
        if (earlier) spare.add(earlier.drive);
        const e: Entry = { ...entryOf(row, last.drive), ...small.at, ...inDrive(last), change: { drive: up.id, md5: up.md5Checksum } };
        sent.set(row.id, e);
        next.files.push(e);
        return;
      }
      if (last?.index && soon(last)) return wait(row, last);
      const kept = await getFile(owner, row.id);
      if (!kept) {
        // (Deleted this very moment: the next sync takes it from Drive too.)
        const e = before.get(row.id);
        if (e) next.files.push(e);
        return;
      }
      // (Pages never opened here go up with it: they come down first, before the .mot they're in goes.)
      const f = isWhole(kept) ? kept : await (await import('./fileDown')).withEveryPage(api, kept);
      if (!f) {
        // (They can't be had right now: nothing half goes up. Tried again in a minute.)
        const e = before.get(kept.id);
        if (e) next.files.push({ ...entryOf(rowOf(kept), e.drive), updatedAt: e.updatedAt, savedAt: e.savedAt, ...inDrive(e) });
        later = Math.min(later ?? Infinity, Date.now() + 60_000);
        return;
      }
      const p = await packed(owner, f);
      if (!p) return;
      const up = await api.create(
        {
          name: motName(f.name),
          parents: [at.root],
          mimeType: MOT_MIME,
          appProperties: { ...props('file', f.id), ...(p.head ? { mvsHead: String(p.head) } : {}) },
        },
        p.blob,
      );
      const earlier = sent.get(f.id);
      if (earlier) drives([earlier]).forEach((id) => spare.add(id));
      const e: Entry = {
        ...entryOf(rowOf(f), up.id),
        ...p.at,
        size: roughSize(f),
        sent: Date.now(),
        head: p.head,
        index: p.index,
        cover: before.get(f.id)?.cover,
      };
      sent.set(f.id, e);
      next.files.push(e);
    });
    await sendFiles;
    next.needs = Math.max(
      next.files.some((e) => e.change) ? CHANGE_FORMAT : next.files.some((e) => e.head) ? PARTS_FORMAT : 1,
      Number(list.needs) > FORMAT ? Number(list.needs) : 1,
    );

    /* a new picture for each one drawn on (or that has none) */
    const mine = new Set(here.files.filter((f) => f.whole).map((f) => f.id));
    await few(next.files, async (e) => {
      const of = `${entryAt(e)} ${e.thumbId ?? ''} ${PICTURES}`;
      const now = covers.get(e.id) ?? e.cover;
      if (now?.of === of && (!now.drive || !present || present.has(now.drive) || now === covers.get(e.id))) return void (e.cover = now);
      if (!everything && now && e.change && (e.size ?? 0) > HUGE && Date.now() - (pictured.get(e.id) ?? 0) < HUGE_EVERY) {
        later = Math.min(later ?? Infinity, pictured.get(e.id)! + HUGE_EVERY);
        return void (e.cover = now);
      }
      const f = mine.has(e.id) ? await getFile(owner, e.id) : null;
      if (!f || !isWhole(f) || drawnAt(f) !== entryAt(e)) return;
      const cover = await import('./drawnPictures').then((d) => d.pictureOf(owner, rowOf(f), f)).catch(() => null);
      const up =
        cover &&
        (await api.create({ name: `${e.id}.picture`, parents: [at.data], mimeType: MOT_MIME, appProperties: props('picture', e.id) }, await pack(cover)));
      pictured.set(e.id, Date.now());
      const was = covers.get(e.id)?.drive;
      if (was) spare.add(was);
      e.cover = { drive: up?.id, of };
      covers.set(e.id, e.cover);
    });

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
    const kept = new Set(drives(next.files));
    const drop = new Set([
      ...spare,
      ...drives([...list.files, ...sent.values()]),
      ...[...(list.fonts ?? []), ...(list.settings ? [list.settings] : [])].map((e) => e.drive),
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
    at.covers = PICTURES;
    keepPlaces(owner, at);
    return { files: here.files.length, pulled, seen: known, sent: at0, later, tidy };
  }
}

/** Everything in Drive that belongs to these files. */
const drives = (list: Entry[]) => list.flatMap((e) => [e.drive, ...(e.change ? [e.change.drive] : []), ...(e.cover?.drive ? [e.cover.drive] : [])]);
/** What the list keeps of a file's place in Drive. */
const inDrive = ({ size, sent, head, index, change, cover }: Entry) => ({ size, sent, head, index, change, cover });

function entryOf(f: FileRow, drive: string): Entry {
  const { id, name, projectId, trashedAt, createdAt, updatedAt, favourite, tool, thumbId, notedAt, savedAt } = f;
  return {
    id,
    name,
    projectId,
    trashedAt,
    createdAt,
    updatedAt,
    favourite,
    tool,
    thumbId,
    notedAt,
    savedAt,
    drive,
    lib: f.lib,
  };
}

/** A file as the small list knows it, to see what a merge would do: nothing drawn, and marked where it isn't all here. */
const lightFile = ({ whole: _whole, size: _size, coverId: _coverId, lib: _lib, ...row }: FileRow): StudioFile => {
  void [_whole, _size, _coverId, _lib];
  return { ...row, source: '' };
};

/** What a file here keeps of where the rest of it is in Drive. */
const fromEntry = (e: Entry): NonNullable<StudioFile['from']> => ({ mot: e.drive, change: e.change?.drive, head: e.head, cover: e.cover?.drive, lib: e.lib });

/**
 * Brings in what the list has newer. A file that isn't on this computer is only named (`arriving`): it comes down when
 * someone opens it. One that is here has its newer drawing fetched, a few at once, each landing as it comes.
 */
async function takeIn(owner: string, api: DriveApi, list: List, present: Set<string> | null, onListed?: () => void): Promise<number> {
  const base = readBase(owner);
  // (What it's filed under comes from the list; what's in it from its .mot.)
  const withNotes = (inside: Partial<StudioFile>, e: Entry): StudioFile => {
    const { drive: _drive, size: _size, sent: _sent, head: _head, index: _index, change: _change, cover: _cover, lib: _lib, ...notes } = e;
    void [_drive, _size, _sent, _head, _index, _change, _cover, _lib];
    const bare: Partial<StudioFile> = { ...inside };
    for (const k of [...NOTES, 'notedAt', 'updatedAt', 'savedAt'] as const) delete bare[k];
    return fileFromBackup({ ...bare, ...notes } as StudioFile, owner);
  };
  /** The same, still (partly) in Drive: where the list says it is now. */
  const waiting = (f: StudioFile, was: StudioFile | undefined, e: Entry): StudioFile => ({
    ...f,
    from: { ...fromEntry(e), of: was?.from?.of },
    ...(was?.cover ? { cover: was.cover } : {}),
  });
  /** What the list says of these files, over what's here of them; `fetch`: the ones whose newer drawing has to come. */
  const says = (here: Side, entries: Entry[], allHere: (f: StudioFile) => boolean): { files: StudioFile[]; fetch: Entry[] } => {
    const mine = new Map(here.files.map((f) => [f.id, f]));
    const files: StudioFile[] = [];
    const fetch: Entry[] = [];
    for (const e of entries) {
      const f = mine.get(e.id);
      const at = entryAt(e);
      if (f?.arriving) {
        files.push({ ...waiting(withNotes({ source: '' }, e), f, e), arriving: true });
        continue;
      }
      const over = Math.max(at, e.notedAt ?? 0) <= Math.max(here.gone[e.id] ?? 0, list.gone[e.id] ?? 0);
      const want = f ? at > drawnAt(f) || (at !== base[e.id] && at !== drawnAt(f)) : !over;
      if (!want) {
        if (f) files.push(allHere(f) ? withNotes(f, e) : waiting(withNotes(f, e), f, e));
        continue;
      }
      if (f && present && !(present.has(e.drive) && (!e.change || present.has(e.change.drive)))) continue; // gone from Drive: what's here stays, and goes up again
      if (f) fetch.push(e);
      else files.push({ ...waiting(withNotes({ source: '' }, e), f, e), arriving: true });
    }
    return { files, fetch };
  };
  // First without the drawings, to see which files something changes for (mostly none); then with those read whole.
  const rows = await localRows(owner);
  const whole = new Set(rows.files.filter((f) => f.whole).map((f) => f.id));
  const light: Side = { ...rows, files: rows.files.map(lightFile) };
  const { files: named, fetch } = says(light, list.files, (f) => whole.has(f.id));
  const theirs = { projects: projectsFrom(list.projects, owner), gone: list.gone };
  const m = mergeSides(light, { files: named, ...theirs }, Date.now() - TRASH_DAYS * 24 * HOUR, base);
  const touched = new Set([...m.putFiles.map((f) => f.id), ...m.dropFiles, ...m.outdone.map((f) => f.id)]);
  for (const id of [...Object.keys(light.gone), ...Object.keys(list.gone)]) touched.add(id);
  const had = new Set(rows.files.map((f) => f.id));
  const here = await localSide(
    owner,
    [...touched].filter((id) => had.has(id)),
  );
  const still = new Set(here.files.map((f) => f.id));
  // (One deleted here meanwhile isn't brought back.)
  const { files } = says(
    here,
    list.files.filter((e) => touched.has(e.id) && (!had.has(e.id) || still.has(e.id))),
    isWhole,
  );
  let pulled = await mergeIn(owner, here, { files, ...theirs });
  onListed?.();

  let landed: StudioFile[] = [];
  let landing = Promise.resolve();
  const land = () =>
    (landing = landing.then(async () => {
      if (!landed.length) return;
      const batch = landed;
      landed = [];
      const ids = batch.map((f) => f.id);
      pulled += await mergeIn(owner, await localSide(owner, ids), { files: batch, projects: [], gone: {} });
    }));
  await few(fetch, async (e) => {
    // (Only what changed, when the rest is here already.)
    const inside = await bringWhole(api, { mot: e.drive, change: e.change?.drive }, () => getFile(owner, e.id));
    if (!inside) return; // gone from Drive meanwhile: what was here stays, and goes up again
    landed.push(withNotes(inside, e));
    void land();
  });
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
