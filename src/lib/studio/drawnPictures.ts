/**
 * Making a file's picture for My files (and Drive). A big one is drawn away from the page, and kept in this browser once
 * made (its own database), so it's drawn again only when the file changes. It goes when the file does.
 */
import { commit } from './browserStore';
import { coverOf, coverFrom, PICTURES, type Cover } from './cover';
import { getFile, type FileRow, type StudioFile } from './files';
import { away } from './motWorker';

const DB = 'motvin-studio-pictures';
const STORE = 'pictures';
/** Smaller files than this (letters) are drawn in no time: nothing to keep. */
const KEPT = 60_000;
/** Bigger ones than this are drawn in the background. */
const HEAVY = 500_000;

type Kept = { id: string; key: string; cover: Cover | null };

let opening: Promise<IDBDatabase> | null = null;
const db = () =>
  (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no storage'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => void req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((e) => {
    opening = null;
    throw e;
  }));

const drawn = (f: FileRow) => `${PICTURES} ${f.updatedAt} ${f.savedAt ?? ''} ${f.thumbId ?? ''} ${f.whole}`;

async function keptOf(f: FileRow): Promise<Kept | undefined> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction(STORE, 'readonly').objectStore(STORE).get(f.id) as IDBRequest<Kept | undefined>;
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** The picture of a file that's on this computer (at least the page it opens on). Null: nothing to draw. `read`: the file, when it's read already. */
export async function pictureOf(owner: string, f: FileRow, read?: StudioFile): Promise<Cover | null> {
  const big = f.size > KEPT;
  if (big) {
    const kept = await keptOf(f).catch(() => undefined);
    if (kept?.key === drawn(f)) return kept.cover;
  }
  const done = f.size > HEAVY ? await away({ draw: { owner, file: f.id } }) : null;
  let cover: Cover | null;
  if (done?.drawing !== undefined) cover = done.drawing && (await coverFrom(done.drawing));
  else {
    const file = read ?? (await getFile(owner, f.id));
    cover = file && !file.arriving ? await coverOf(file) : null;
  }
  // (No room for it: it's drawn again next time.)
  if (big && cover) await db().then((d) => commit(d, STORE, (s) => s.put({ id: f.id, key: drawn(f), cover } satisfies Kept))).catch(() => {}); // prettier-ignore
  return cover;
}

export async function dropPictures(ids: string[]): Promise<void> {
  if (ids.length) await commit(await db(), STORE, (s) => ids.forEach((id) => s.delete(id)));
}
