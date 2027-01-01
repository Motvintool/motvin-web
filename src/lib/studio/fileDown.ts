/**
 * Files that are only in Google Drive so far, coming down when they're opened, like Figma's: the page a file opens on
 * first, each other page when someone goes to it. What came down stays on this computer.
 */
import { OldStudioError } from './browserStore';
import { bringWhole, overHead, pageOver, readChange } from './driveChanges';
import type { DriveApi } from './driveFiles';
import { dropArriving, getFile, landCovers, landFile, landPages, listFiles, withPages, type FileRow, type StudioFile, type StudioFrame } from './files';
import { isWhole, readHead, readMot, readPart, unpack } from './mot';

/** Why a file (or page) can't come down now, in words for the person. */
export class CantBring extends Error {}
/** It isn't in Drive any more. */
export class NotInDrive extends CantBring {
  constructor() {
    super('This file isn’t in Google Drive any more.');
  }
}

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
async function drive(owner: string, what: string): Promise<DriveApi> {
  if (offline()) throw new CantBring(`Connect to the internet to open this ${what}.`);
  const { openDrive } = await import('./google');
  return openDrive(owner);
}
/** Runs it, and says what went wrong in plain words. */
async function plainly<T>(what: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof CantBring || e instanceof OldStudioError) throw e;
    if (offline()) throw new CantBring(`Connect to the internet to open this ${what}.`);
    throw new CantBring((e as Error).message || `This ${what} couldn’t come down from Google Drive. Try again.`);
  }
}

/** The same thing asked for twice at once comes down once. */
const coming = new Map<string, Promise<unknown>>();
function once<T>(key: string, work: () => Promise<T>): Promise<T> {
  const now = coming.get(key) as Promise<T> | undefined;
  if (now) return now;
  const run = work().finally(() => coming.delete(key));
  coming.set(key, run);
  return run;
}

/** The file, ready to open: the page it opens on is here (its other pages may not be, see `bringPages`). Null: no such file. */
export function bringFile(owner: string, id: string): Promise<StudioFile | null> {
  return once(`file ${id}`, () =>
    plainly('file', async () => {
      for (let tries = 0; tries < 4; tries++) {
        const f = await getFile(owner, id);
        if (!f?.arriving) return f;
        const api = await drive(owner, 'file');
        const from = f.from;
        const blob = from && (await api.read(from.mot, from.head ? [0, from.head] : undefined));
        const change = from?.change && blob ? await readChange(api, from.change, from.mot) : undefined;
        if (!from || !blob || change === null) {
          // Saved again on another computer since (its old .mot is gone): the list says where it is now.
          const { backupToDrive } = await import('./google');
          await backupToDrive(owner, { silent: true });
          const now = await getFile(owner, id);
          if (now?.arriving && now.from?.mot === from?.mot && now.from?.change === from?.change) {
            if (from && blob) {
              // (Its last changes are lost in Drive: the last full copy is what there is.)
              await landFile(owner, id, from, await (from.head ? readHead(blob) : readMot(blob)), true);
              continue;
            }
            await dropArriving(owner, id);
            throw new NotInDrive();
          }
          continue;
        }
        const inside = await (from.head ? readHead(blob) : readMot(blob));
        await landFile(owner, id, from, change ? overHead(change, inside) : inside);
      }
      throw new CantBring('This file is being saved on another computer. Try again in a moment.');
    }),
  );
}

/** Pages of `f` from its .mot and the changes over it: `only` these, else every one that isn't here. `last`: when the changes are lost, as the .mot has them. */
async function pagesFrom(api: DriveApi, f: StudioFile, only?: string[], last = false): Promise<Map<string, StudioFrame[]>> {
  const pages = new Map<string, StudioFrame[]>();
  if (!f.from) return pages;
  const { mot, head, of } = f.from;
  const change = f.from.change ? await readChange(api, f.from.change, mot) : undefined;
  if (change === null && !last) return pages;
  let where = f.pages ?? [];
  const opening = async () => {
    const first = head && (await api.read(mot, [0, head]));
    return first ? await readHead(first) : undefined;
  };
  // (Written again since, with the same drawing: its pages may be somewhere else in it.)
  if (of !== mot) where = (await opening())?.pages ?? [];
  const need = (f.pages ?? []).filter((p) => p.away && (!only || only.includes(p.id)));
  const at = need.map((p) => where.find((x) => x.id === p.id)?.away);
  if (at.every((x) => x !== undefined)) {
    // One stretch of the file, from the first to the last of them, cut up here.
    const [start, end] = [Math.min(...at.map((x) => x[0])), Math.max(...at.map((x) => x[1]))];
    const blob = need.length ? await api.read(mot, [start, end]) : null;
    let first: Awaited<ReturnType<typeof opening>>;
    if (blob)
      for (const [i, p] of need.entries()) {
        const part = await readPart(blob.slice(at[i][0] - start, at[i][1] - start));
        const frames = change ? (pageOver(change, p.id, part) ?? pageOver(change, p.id, part, (first ??= await opening()))) : part;
        if (frames) pages.set(p.id, frames);
      }
    return pages;
  }
  const all = await bringWhole(api, { mot, change: change ? f.from.change : undefined });
  if (!all) return pages;
  for (const p of need) {
    const there = all.pages?.find((x) => x.id === p.id);
    if (there) pages.set(p.id, there.id === all.pageId ? (all.frames ?? []) : there.frames);
  }
  return pages;
}

/** The file with every page in it, for sending it up; null when they can't all be had. Nothing here changes. */
export async function withEveryPage(api: DriveApi, f: StudioFile): Promise<StudioFile | null> {
  const all = withPages(f, await pagesFrom(api, f, undefined, true));
  if (!isWhole(all)) return null;
  await landPages(f.owner, f.id, new Map(all.pages!.map((p) => [p.id, p.frames])));
  return all;
}

/** Pages of a file that's here, from Drive: `only` these, else the rest of them. Gives the artboards of each that came. */
export function bringPages(owner: string, id: string, only?: string[]): Promise<Map<string, StudioFrame[]>> {
  return once(`pages ${id} ${only?.join() ?? '*'}`, () =>
    plainly('page', async () => {
      const wanted = (f: StudioFile) => (f.pages ?? []).filter((p) => p.away && (!only || only.includes(p.id)));
      const take = (f: StudioFile) =>
        new Map((f.pages ?? []).filter((p) => !p.away && (!only || only.includes(p.id))).map((p) => [p.id, p.id === f.pageId ? (f.frames ?? []) : p.frames]));
      for (let tries = 0; tries < 2; tries++) {
        const f = await getFile(owner, id);
        if (!f) throw new NotInDrive();
        if (!wanted(f).length) return take(f);
        const pages = await pagesFrom(await drive(owner, 'page'), f, only, tries > 0);
        const next = pages.size ? await landPages(owner, id, pages) : f;
        if (next && !wanted(next).length) return take(next);
        // Saved again on another computer since: the newer one comes down whole with a sync.
        if (!tries) await (await import('./google')).backupToDrive(owner, { silent: true });
      }
      throw new CantBring('This page couldn’t come down from Google Drive. Try again.');
    }),
  );
}

/** All of a file, every page: to copy, share or save it. */
export async function wholeFile(owner: string, id: string): Promise<StudioFile | null> {
  const f = await bringFile(owner, id);
  if (!f || isWhole(f)) return f;
  await bringPages(owner, id);
  return getFile(owner, id);
}

/** The libraries among these files that aren't on this computer, or only as older than `have` (when each was published). */
export async function bringLibraries(owner: string, ids: string[], have: Record<string, number> = {}): Promise<void> {
  for (const id of ids) {
    const f = await getFile(owner, id);
    if (f?.arriving && f.from?.lib && f.from.lib.at > (have[id] ?? 0)) await bringFile(owner, id);
  }
}

/** Every file of the account (not Trash) onto this computer: for a backup of them all. */
export async function bringEverything(owner: string): Promise<void> {
  const { items } = await listFiles({ owner, scope: 'all', limit: Infinity });
  const left = items.filter((f) => !f.whole).map((f) => f.id);
  await Promise.all(
    Array.from({ length: Math.min(4, left.length) }, async () => {
      for (let id = left.shift(); id; id = left.shift()) await wholeFile(owner, id);
    }),
  );
}

/** Pictures that came at about the same moment go in together, so the page is drawn again once for all of them. */
let landing: { owner: string; covers: Map<string, NonNullable<StudioFile['cover']>>; done: Promise<void> } | null = null;
function land(owner: string, file: string, cover: NonNullable<StudioFile['cover']>): Promise<void> {
  if (landing?.owner !== owner) {
    const batch = { owner, covers: new Map<string, NonNullable<StudioFile['cover']>>(), done: Promise.resolve() };
    batch.done = new Promise((resolve, reject) =>
      setTimeout(() => {
        if (landing === batch) landing = null;
        landCovers(owner, batch.covers).then(resolve, reject);
      }, 120),
    );
    landing = batch;
  }
  landing.covers.set(file, cover);
  return landing.done;
}

/** Pictures for these files (the ones on the page) that aren't here yet, or have a newer one. Quietly: no picture is no harm. */
export async function bringCovers(owner: string, files: FileRow[]): Promise<void> {
  const left = files.filter((f) => f.from?.cover && f.coverId !== f.from.cover && !coming.has(`cover ${f.from.cover}`));
  if (!left.length || offline()) return;
  try {
    const api = await drive(owner, 'file');
    const { readCover } = await import('./cover');
    const all: Promise<unknown>[] = [];
    const work = async () => {
      for (let f = left.shift(); f; f = left.shift()) {
        const id = f.from!.cover!;
        const file = f.id;
        // (On to the next one as soon as it's down; it counts as coming until it's kept.)
        await new Promise<void>((next) => {
          const one = once(`cover ${id}`, async () => {
            const blob = await api.read(id);
            const cover = blob && readCover(await unpack(blob));
            next();
            if (cover) await land(owner, file, { id, ...cover });
          });
          all.push(one.catch(() => {}).finally(next));
        });
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, left.length) }, work));
    await Promise.all(all);
  } catch {
    /* Drive isn't reachable: the names are enough */
  }
}
