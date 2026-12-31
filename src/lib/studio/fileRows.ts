/**
 * The small list of an account's files: names, dates and where each is filed, never what's drawn in them. My files, the
 * counts, Trash and Drive's sync go by it, so a big library isn't read whole each time something small changes.
 *
 * It's kept in memory and made from the files themselves. Every write to them also counts up a number and notes which
 * file it was, in the same go (`noting`): the list looks at that number first, and reads again only what was written
 * since, whichever tab did it. So it can't be behind, and losing it costs nothing.
 */
import { storageError } from './browserStore';
import { intoPieces } from './fileParts';
import { libraryInfo, type LibraryInfo } from './libraries';
import { isWhole, roughSize } from './mot';
import type { StudioFile } from './files';

/** A file without its drawing. */
export type FileRow = Pick<
  StudioFile,
  | 'id'
  | 'owner'
  | 'tool'
  | 'name'
  | 'projectId'
  | 'createdAt'
  | 'updatedAt'
  | 'notedAt'
  | 'savedAt'
  | 'trashedAt'
  | 'favourite'
  | 'thumbId'
  | 'arriving'
  | 'from'
> & {
  /** All of it is on this computer. */
  whole: boolean;
  /** Roughly how many letters it holds. */
  size: number;
  /** Which picture from Drive it has here. */
  coverId?: string;
  /** What it published. */
  lib?: LibraryInfo;
};

export function rowOf(f: StudioFile): FileRow {
  const { id, owner, tool, name, projectId, createdAt, updatedAt, notedAt, savedAt, trashedAt, favourite, thumbId, arriving, from } = f;
  return {
    id,
    owner,
    tool,
    name,
    projectId,
    createdAt,
    updatedAt,
    notedAt,
    savedAt,
    trashedAt,
    favourite,
    thumbId,
    arriving,
    from,
    whole: isWhole(f),
    size: roughSize(f),
    coverId: f.cover?.id,
    lib: f.published ? libraryInfo(f.published) : undefined,
  };
}

/** The note of what was written, kept among the files (of no account, so no list ever shows it). */
const NOTE = '~changes';
type Note = { id: typeof NOTE; owner: ''; n: number; ids: string[] };
/** It names this many of the last writes; a tab further behind than that reads everything again. */
const REMEMBER = 200;

/** What this tab wrote itself, by the number it was given: no need to read those back. */
const mine = new Map<string, { n: number; row: FileRow | null }>();

/** The files' store for one write, with each file put or taken noted. Call `kept` once the browser has kept it all. */
export function noting(s: IDBObjectStore, pieces: IDBObjectStore): { store: IDBObjectStore; kept: () => void; failed: () => Error | null } {
  let wrong: Error | null = null;
  const wrongly = (e: unknown) => {
    wrong ??= storageError(e);
    s.transaction.abort();
  };
  const wrote: { id: string; row: FileRow | null }[] = [];
  const given: [string, { n: number; row: FileRow | null }][] = [];
  let asked = false;
  const note = (id: string, row: FileRow | null) => {
    wrote.push({ id, row });
    if (asked) return;
    asked = true;
    const read = s.get(NOTE) as IDBRequest<Note | undefined>;
    read.onsuccess = () => {
      asked = false;
      const was = read.result ?? { n: 0, ids: [] };
      const now = wrote.splice(0);
      now.forEach((w, i) => given.push([w.id, { n: was.n + i + 1, row: w.row }]));
      s.put({ id: NOTE, owner: '', n: was.n + now.length, ids: [...was.ids, ...now.map((w) => w.id)].slice(-REMEMBER) } satisfies Note);
    };
  };
  const store = {
    get: (id: string) => s.get(id),
    put: (f: StudioFile) => {
      const row = rowOf(f);
      // (A big one goes in pieces, only the new ones of them: which are there already is asked in the same go.)
      const have = pieces.index('file').getAllKeys(f.id);
      have.onsuccess = () => {
        try {
          const { file, add, drop } = intoPieces(f, new Set(have.result as string[]));
          add.forEach((p) => pieces.put(p));
          s.put(file);
          drop.forEach((id) => pieces.delete(id));
        } catch (e) {
          wrongly(e);
        }
      };
      note(f.id, row);
      return have;
    },
    delete: (id: string) => {
      const r = s.delete(id);
      const have = pieces.index('file').getAllKeys(id);
      have.onsuccess = () => have.result.forEach((p) => pieces.delete(p));
      note(id, null);
      return r;
    },
  } as unknown as IDBObjectStore;
  return { store, kept: () => given.forEach(([id, w]) => mine.set(id, w)), failed: () => wrong };
}

let list: { owner: string; n: number; rows: Map<string, FileRow> } | null = null;
let turn: Promise<unknown> = Promise.resolve();
/** Read everything again next time: something wrote without noting it (a tab from before this). */
export const forgetRows = () => void (list = null);

const answer = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/** Every file of the account, Trash too, as it is right now. `open`: the files' store, for one read. */
export function fileRows(owner: string, open: () => Promise<IDBObjectStore>): Promise<FileRow[]> {
  const run = turn.then(async () => {
    const s = await open();
    const note = await answer(s.get(NOTE) as IDBRequest<Note | undefined>);
    const n = note?.n ?? 0;
    const behind = list?.owner === owner ? n - list.n : -1;
    if (list && behind === 0) return [...list.rows.values()];
    if (list && note && behind > 0 && behind <= note.ids.length) {
      const next = new Map(list.rows);
      const ids = note.ids.slice(-behind);
      await Promise.all(
        ids.map(async (id, i) => {
          if (ids.lastIndexOf(id) !== i) return;
          const own = mine.get(id);
          const f = own?.n === n - behind + i + 1 ? own.row : await answer(s.get(id) as IDBRequest<StudioFile | undefined>);
          mine.delete(id);
          if (f?.owner === owner) next.set(id, 'whole' in f ? f : rowOf(f));
          else next.delete(id);
        }),
      );
      list = { owner, n, rows: next };
      return [...next.values()];
    }
    // (A few at a time: a big library never has to fit in memory in one go.)
    const ids = (await answer(s.index('owner').getAllKeys(owner))) as string[];
    const rows = new Map<string, FileRow>();
    for (let i = 0; i < ids.length; i += 25)
      for (const f of await Promise.all(ids.slice(i, i + 25).map((id) => answer(s.get(id) as IDBRequest<StudioFile | undefined>))))
        if (f) rows.set(f.id, rowOf(f));
    mine.clear();
    list = { owner, n, rows };
    return [...rows.values()];
  });
  turn = run.catch(() => {});
  return run;
}
