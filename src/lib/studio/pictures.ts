/**
 * The cards' pictures in My files, made for the ones on screen only. A file is read whole just while its picture is
 * drawn; what stays in memory is the picture. The last one asked for wins: scrolling past doesn't leave a queue behind.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { drawnAt } from './backupMerge';
import type { Cover } from './cover';
import { pictureOf } from './drawnPictures';
import { getFile, type FileRow } from './files';

/** `cover` null: nothing to draw it from. */
type Made = { key: string; cover: Cover | null };
const NONE: ReadonlyMap<string, Made> = new Map();
let made: ReadonlyMap<string, Made> = NONE;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
/** This many are kept; past that the ones not asked for lately go. */
const KEEP = 400;
/** Files of about this many letters at once, so one big one doesn't hold up the small ones for long. */
const AT_ONCE = 600_000;

/** Changes when the file's picture does. */
const keyOf = (f: FileRow) => (f.from && f.coverId ? `drive ${f.coverId}` : `${drawnAt(f)} ${f.thumbId ?? ''} ${f.whole}`);
/** One that isn't on this computer has no picture until Drive's is here. */
const wants = (f: FileRow) => !(f.arriving && !f.coverId) && made.get(f.id)?.key !== keyOf(f);

async function make(owner: string, row: FileRow): Promise<[string, Made]> {
  // (Not all of it here: its picture from Drive.)
  const drive = row.from && row.coverId ? (await getFile(owner, row.id).catch(() => null))?.cover : undefined;
  const cover = drive ?? (row.arriving ? null : await pictureOf(owner, row).catch(() => null));
  return [row.id, { key: keyOf(row), cover }];
}

let queue: { owner: string; rows: FileRow[] } = { owner: '', rows: [] };
let running: Promise<void> | null = null;
async function run() {
  for (;;) {
    const { owner, rows } = queue;
    const now: FileRow[] = [];
    for (let size = 0; rows.length && now.length < 12 && (!now.length || size + rows[0].size <= AT_ONCE);) {
      const f = rows.shift()!;
      size += f.size;
      if (wants(f)) now.push(f);
    }
    if (!now.length) {
      if (rows.length) continue;
      return;
    }
    const next = new Map(made);
    for (const [id, m] of await Promise.all(now.map((f) => make(owner, f)))) {
      next.delete(id); // (the newest go last)
      next.set(id, m);
    }
    for (const id of next.keys()) if (next.size > KEEP) next.delete(id);
    made = next;
    subs.forEach((s) => s());
    // (The page gets a turn between two lots.)
    await new Promise((r) => setTimeout(r, 0));
  }
}

/** Makes the pictures these files need; what was asked before and isn't made yet is dropped. */
export function makePictures(owner: string, rows: FileRow[]): Promise<void> {
  queue = { owner, rows: rows.filter(wants) };
  running ??= run().finally(() => (running = null));
  return running;
}

/** Pictures by file id, for the ones in `rows`; one drawn on since shows its last picture until the new one is there. */
export function usePictures(owner: string, rows: FileRow[]): ReadonlyMap<string, Made> {
  useEffect(() => void makePictures(owner, rows), [owner, rows]);
  return useSyncExternalStore(
    subscribe,
    () => made,
    () => NONE,
  );
}
