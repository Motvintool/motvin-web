/**
 * A big file's edits in Google Drive, like Figma's: its `.mot` stays as it is, and beside it goes one small file with
 * only the artboards that aren't in that `.mot` any more (each edit replaces it). The rest it names by fingerprint. So
 * moving a shape in a 100 MB file sends one artboard, and another computer fetches just that. Now and then all of it goes
 * up as a new `.mot`, and the change file with it is gone.
 */
import { OldStudioError } from './browserStore';
import type { DriveApi } from './driveFiles';
import { getFileParts, type StudioFile, type StudioFrame, type StudioPage } from './files';
import { printOfPiece } from './fileParts';
import { firstPageOf, onPage } from './firstPage';
import { assertReadable, FORMAT, readMot, unpack } from './mot';
import { away } from './motWorker';
import { notePrint, printOf, printOfFrame } from './saveKey';

export const CHANGE_KIND = 'motvin-studio-change';
/** A list with changes in it asks for a Studio that knows them: an older one would open the last full copy as if it were all. */
export const CHANGE_FORMAT = 3;
/** Changes of more letters than this, and more than a quarter of the file: all of it goes up again. */
const LARGE = 2_000_000;

type Bare = Omit<StudioFile, 'owner'>;
/** `same`: its drawing is the one with this fingerprint in the `.mot` (on the same page, or the one it opens on). */
type ChangeFrame = StudioFrame & { same?: string };
/** `same`: all of the page is as it is in the `.mot`. */
type ChangePage = Omit<StudioPage, 'frames'> & { frames: ChangeFrame[]; same?: true };
export type Change = {
  kind: typeof CHANGE_KIND;
  version: number;
  needs: number;
  /** The .mot this goes over. */
  base: string;
  file: Omit<Bare, 'frames' | 'pages'> & { frames?: ChangeFrame[]; pages?: ChangePage[]; sourceSame?: string };
};
/** Which drawings are in a .mot: by page, `''` for the one it opens on. */
export type Index = Record<string, string[]>;

export class BrokenChange extends Error {
  constructor() {
    super('This file’s last changes in Google Drive can’t be read.');
  }
}

/* ------------------------------------------------------------------ making one */

/** What changed in a file since its .mot; null when that can't be told, or is so much that all of it had better go. `older`: the changes until now. */
export async function changeOf(
  owner: string,
  id: string,
  base: string,
  index: Index,
  older: Change | null,
): Promise<{ at: Pick<StudioFile, 'updatedAt' | 'savedAt'>; change: Change; size: number } | null> {
  const opens = new Set(index['']);
  const has = (page: string | undefined) => {
    const own = page === undefined ? null : new Set(index[page]);
    return (print: string) => opens.has(print) || Boolean(own?.has(print));
  };
  const print = (x: StudioFrame & { part?: string }) => (x.part ? printOfPiece(x.part) : printOfFrame(x));
  let file: StudioFile | null = null;
  // (Only the drawings that changed are read.)
  const got = await getFileParts(owner, id, (kept) => {
    if (kept.arriving || firstPageOf(kept)?.away) return [];
    file = onPage(kept, firstPageOf(kept)?.id);
    const need: string[] = [];
    const look = (list: (StudioFrame & { part?: string })[], there: (print: string) => boolean) =>
      list.forEach((x) => x.part && !there(print(x)) && need.push(x.part));
    look(file.frames ?? [], has(undefined));
    file.pages?.forEach((p) => look(p.frames, has(p.id)));
    const own = file.split?.source;
    if (own && !file.source && !opens.has(printOfPiece(own))) need.push(own);
    return need;
  });
  const f = file as StudioFile | null;
  if (!got || !f) return null;
  const drawing = (part: string) => {
    const s = got.pieces.get(part);
    if (s === undefined) throw new BrokenChange();
    return s;
  };
  const frames = (list: (StudioFrame & { part?: string; len?: number })[], there: (print: string) => boolean): ChangeFrame[] =>
    list.map(({ part, len: _len, ...x }) => {
      void _len;
      const p = part ? printOfPiece(part) : printOfFrame(x);
      return there(p) ? { ...x, source: '', same: p } : part ? { ...x, source: drawing(part) } : x;
    });
  const pages: ChangePage[] = [];
  for (const { away: isAway, ...p } of f.pages ?? []) {
    if (!isAway) {
      pages.push({ ...p, frames: frames(p.frames, has(p.id)) });
      continue;
    }
    // (Never opened here: as it was in the changes until now, or else in the .mot.)
    const was = older?.file.pages?.find((x) => x.id === p.id);
    if (older && (!was || older.file.pageId === p.id)) return null;
    if (!was && !index[p.id]) return null;
    pages.push({ ...p, frames: was?.frames ?? [], ...(was && !was.same ? {} : { same: true }) });
  }
  const { owner: _owner, from: _from, cover: _cover, split: _split, ...rest } = f;
  void [_owner, _from, _cover];
  const own = _split?.source && !f.source ? printOfPiece(_split.source) : printOf(f.source);
  const change: Change = {
    kind: CHANGE_KIND,
    version: FORMAT,
    needs: CHANGE_FORMAT,
    base,
    file: {
      ...rest,
      ...(opens.has(own) ? { source: '', sourceSame: own } : { source: f.source || (_split?.source ? drawing(_split.source) : '') }),
      ...(f.frames ? { frames: frames(f.frames, has(undefined)) } : {}),
      ...(f.pages ? { pages } : {}),
    },
  };
  const letters = (list: ChangeFrame[] = []) => list.reduce((n, x) => n + x.source.length, 0);
  const size = change.file.source.length + letters(change.file.frames) + pages.reduce((n, p) => n + letters(p.frames), 0);
  const all = Object.values(index)
    .flat()
    .reduce((n, p) => n + parseInt(p, 36), 0); // (a fingerprint starts with how long it is)
  if (size > Math.max(LARGE, all / 4)) return null;
  return { at: { updatedAt: f.updatedAt, savedAt: f.savedAt }, change, size };
}

/* ---------------------------------------------------------------- putting it back */

type Look = (print: string) => string | undefined;
const drawings = (...lists: (StudioFrame[] | undefined)[]) => new Map(lists.flatMap((l) => (l ?? []).map((x) => [printOfFrame(x), x.source] as const)));
/** A page's artboards with their drawings; null when one isn't to be had. */
function filled(frames: ChangeFrame[], look: Look): StudioFrame[] | null {
  const out: StudioFrame[] = [];
  for (const { same, ...x } of frames) {
    if (!same) out.push(x);
    else {
      const source = look(same);
      if (source === undefined) return null;
      out.push(notePrint({ ...x, source }, same));
    }
  }
  return out;
}
const pageIn = (f: Pick<Bare, 'pageId' | 'frames' | 'pages'>, id: string) =>
  f.pageId === id ? f.frames : f.pages?.find((p) => p.id === id && !p.away)?.frames;

/** The file as the change has it. `mot`: what it goes over, or as much of it as is here; pages that need more of it stay in Drive. */
function over(c: Change, mot: Bare, some: boolean): Bare {
  const head = drawings(mot.frames);
  head.set(printOf(mot.source), mot.source);
  const { frames, pages, sourceSame, ...rest } = c.file;
  const source = sourceSame ? head.get(sourceSame) : rest.source;
  const first = frames && filled(frames, (p) => head.get(p));
  if (source === undefined || first === null) throw new BrokenChange();
  const next = pages?.map(({ same, ...p }): StudioPage => {
    const there = pageIn(mot, p.id);
    const own = there && drawings(there);
    const all = same ? there : filled(p.frames, (x) => own?.get(x) ?? head.get(x));
    if (all) return { ...p, frames: all };
    const isAway = mot.pages?.find((x) => x.id === p.id)?.away;
    if (!some || !isAway) throw new BrokenChange();
    return { ...p, frames: [], away: isAway };
  });
  return { ...rest, source, ...(first ? { frames: first } : {}), ...(next ? { pages: next } : {}) };
}
export const overWhole = (c: Change, mot: Bare): Bare => over(c, mot, false);
/** Over only the first part of a .mot: the other pages stay in Drive (`away`), unless the change has all of them. */
export const overHead = (c: Change, mot: Bare): Bare => over(c, mot, true);

/** From what this computer has of the file already: nothing else to fetch. Null when something isn't here. */
export function overMine(c: Change, mine: StudioFile): Bare | null {
  if (c.file.pages?.some((p) => p.same)) return null;
  const all = drawings(mine.frames, ...(mine.pages ?? []).map((p) => p.frames));
  const look = (p: string) => all.get(p);
  const { frames, pages, sourceSame, ...rest } = c.file;
  const source = sourceSame ? (look(sourceSame) ?? (printOf(mine.source) === sourceSame ? mine.source : undefined)) : rest.source;
  const first = frames && filled(frames, look);
  const next: StudioPage[] = [];
  for (const p of pages ?? []) {
    const f = filled(p.frames, look);
    if (!f) return null;
    next.push({ ...p, same: undefined, frames: f } as StudioPage);
  }
  if (source === undefined || first === null) return null;
  next.forEach((p) => delete (p as ChangePage).same);
  return { ...rest, source, ...(first ? { frames: first } : {}), ...(pages ? { pages: next } : {}) };
}

/** One page as the change has it: `part` are its artboards in the .mot, `head` those of the page that opens it. Null: needs what wasn't given. */
export function pageOver(c: Change, id: string, part?: StudioFrame[], head?: Bare): StudioFrame[] | null {
  const page = c.file.pages?.find((p) => p.id === id);
  if (!page) return null;
  if (page.same) return part ?? null;
  const all = drawings(part, head?.frames);
  if (head) all.set(printOf(head.source), head.source);
  return filled(page.frames, (p) => all.get(p));
}

/* ---------------------------------------------------------------------- in Drive */

/** The last few read: a page that's opened next is in the same one. */
const read = new Map<string, unknown>();
async function readSmall<T>(key: string, get: () => Promise<Blob | null>): Promise<T | null> {
  if (!read.has(key)) {
    const blob = await get();
    if (!blob) return null;
    const value = await unpack(blob).catch(() => null);
    if (!value) return null;
    read.set(key, value);
    if (read.size > 4) read.delete(read.keys().next().value!);
  }
  return read.get(key) as T;
}

/** The changes over a .mot. Null: not there (any more), or not to be read: then the .mot is the last whole copy. */
export async function readChange(api: DriveApi, id: string, mot: string): Promise<Change | null> {
  const c = await readSmall<Change>(id, () => api.read(id));
  if (c?.kind !== CHANGE_KIND) return null;
  assertReadable(c);
  return c.base === mot && typeof c.file?.id === 'string' && typeof c.file.source === 'string' ? c : null;
}

export async function readIndex(api: DriveApi, mot: string, at: [number, number]): Promise<Index | null> {
  const index = await readSmall<Index>(`${mot} index`, () => api.read(mot, at)).catch(() => null);
  return index && Array.isArray(index['']) ? index : null;
}

const HEAVY = 250_000;
/** What a .mot holds, with the changes over it. A big one is opened away from the page. */
export async function opened(blob: Blob, change?: Change): Promise<Bare> {
  if (blob.size > HEAVY) {
    const d = await away({ read: blob, change });
    if (d?.file) return d.file;
  }
  const file = await readMot(blob);
  return change ? overWhole(change, file) : file;
}

/** All of a file from Drive, with its last changes; null when it (or they) can't be had. `mine`: what's here of it already. */
export async function bringWhole(api: DriveApi, at: { mot: string; change?: string }, mine?: () => Promise<StudioFile | null>): Promise<Bare | null> {
  const change = at.change ? await readChange(api, at.change, at.mot) : undefined;
  if (change === null) return null;
  const here = change && (await mine?.());
  const near = here && overMine(change, here);
  if (near) return near;
  const blob = await api.read(at.mot);
  return blob && opened(blob, change).catch((e) => (e instanceof OldStudioError ? Promise.reject(e) : null));
}
