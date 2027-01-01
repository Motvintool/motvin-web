/**
 * A `.mot` file: one Studio file with everything in it (artboards, pages, styles, pictures), compressed. The same in
 * Google Drive and as a local copy, but for one with several pages in Drive: there each page is a part of its own
 * after the first one (`packParts`), so a page comes down when it's opened, like Figma's.
 */
import { OldStudioError } from './browserStore';
import type { StudioFile, StudioFrame } from './files';
import { firstPageOf, onPage } from './firstPage';
import { printOf, printOfFrame } from './saveKey';

export const MOT_KIND = 'motvin-studio-file';
export const MOT_MIME = 'application/octet-stream';
/**
 * How Studio's files are written now. Goes up only when an older Studio would harm what's in them; what it merely
 * doesn't know, it carries along. `needs` in a file is the oldest Studio that may open it.
 */
export const FORMAT = 3;
/** What a file in parts asks for. */
export const PARTS_FORMAT = 2;

type Bare = Omit<StudioFile, 'owner'>;

export function assertReadable(data: { needs?: unknown } | null) {
  if (Number(data?.needs) > FORMAT) throw new OldStudioError();
}

export async function pack(value: object): Promise<Blob> {
  const text = new Blob([JSON.stringify(value)]);
  if (typeof CompressionStream === 'undefined') return text;
  return new Response(text.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

export async function unpack(blob: Blob): Promise<unknown> {
  const [a, b] = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const zipped = a === 0x1f && b === 0x8b;
  const text = zipped ? await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text() : await blob.text();
  return JSON.parse(text);
}

/** Everything of it is on this computer: its drawing came down, and every page's too. */
export const isWhole = (f: Pick<StudioFile, 'arriving' | 'pages'>) => !f.arriving && !f.pages?.some((p) => p.away);

/** What a file is without what only this browser keeps of it. Never of one that isn't all here: that would lose the rest. */
function bareOf({ owner: _owner, from: _from, cover: _cover, split: _split, ...file }: StudioFile): Bare {
  void [_owner, _from, _cover, _split];
  if (!isWhole(file)) throw new Error('This file hasn’t come down from Google Drive yet.');
  return file;
}

export async function packMot(f: StudioFile): Promise<Blob> {
  return pack({ kind: MOT_KIND, version: FORMAT, needs: 1, file: bareOf(f) });
}

/* A file in parts: these letters, how long the first part is, the first part (the file with its first page, the one it opens on),
   then each other page's artboards. Where they are is in the first part, counted from where that one ends. */
const PARTS = 'MOTPARTS';
const LEAD = PARTS.length + 4;
type Part = { id: string; from: number; to: number };

/** Files of more letters than this say in Drive which drawings are in them, so an edit can go up on its own (see driveChanges). */
export const WITH_INDEX = 1_000_000;

/** A file for Drive; `head`: how much of it opens the file, when the other pages are parts of their own; `index`: where it says what's in it. */
export async function packParts(f: StudioFile): Promise<{ blob: Blob; head?: number; index?: [number, number] }> {
  const file = onPage(bareOf(f), firstPageOf(f)?.id);
  const others = (file.pages ?? []).filter((p) => p.frames.length);
  const big = roughSize(file) > WITH_INDEX;
  if (!others.length && !big) return { blob: await packMot(f) };
  const parts: Part[] = [];
  const blobs: Blob[] = [];
  let at = 0;
  for (const p of others) {
    const blob = await pack(p.frames);
    parts.push({ id: p.id, from: at, to: at + blob.size });
    blobs.push(blob);
    at += blob.size;
  }
  const pages = file.pages?.map((p) => (p.frames.length ? { ...p, frames: [] } : p));
  // (Its first artboard is mostly also its `source`: a big picture in it needn't come down twice.)
  const twice = file.frames?.findIndex((x) => x.source === file.source) ?? -1;
  const once = twice < 0 ? { ...file, ...(pages && { pages }) } : { ...file, ...(pages && { pages }), source: '' };
  const first = await pack({ kind: MOT_KIND, version: FORMAT, needs: PARTS_FORMAT, file: once, parts, ...(twice < 0 ? {} : { sourceOf: twice }) });
  const lead = new Uint8Array(LEAD);
  lead.set(new TextEncoder().encode(PARTS));
  new DataView(lead.buffer).setUint32(PARTS.length, first.size);
  const head = LEAD + first.size;
  if (!big) return { blob: new Blob([lead, first, ...blobs]), head };
  const inside: Record<string, string[]> = { '': [printOf(file.source), ...(file.frames ?? []).map(printOfFrame)] };
  for (const p of others) inside[p.id] = p.frames.map(printOfFrame);
  const index = await pack(inside);
  return { blob: new Blob([lead, first, ...blobs, index]), head, index: [head + at, head + at + index.size] };
}

/** How long the first part is; null: not a file in parts. */
async function headOf(blob: Blob): Promise<number | null> {
  const lead = new Uint8Array(await blob.slice(0, LEAD).arrayBuffer());
  if (lead.length < LEAD || new TextDecoder().decode(lead.subarray(0, PARTS.length)) !== PARTS) return null;
  return LEAD + new DataView(lead.buffer).getUint32(PARTS.length);
}

/** The file from its first part alone: the other pages say where in it they are (`away`). */
export async function readHead(blob: Blob): Promise<Bare> {
  const head = await headOf(blob);
  if (head === null) return readMot(blob);
  const data = (await unpack(blob.slice(LEAD, head)).catch(() => null)) as { parts?: Part[] } | null;
  const file = bareFrom(data);
  const where = new Map((data?.parts ?? []).map((p) => [p.id, p]));
  return {
    ...file,
    pages: file.pages?.map((p) => {
      const at = where.get(p.id);
      return at ? { ...p, away: [head + at.from, head + at.to] as [number, number] } : p;
    }),
  };
}

/** One page's artboards, from its part. */
export async function readPart(blob: Blob): Promise<StudioFrame[]> {
  const frames = await unpack(blob);
  if (!Array.isArray(frames)) throw new Error('This page can’t be read.');
  return frames as StudioFrame[];
}

function bareFrom(data: unknown): Bare {
  const d = data as { kind?: string; needs?: unknown; file?: Bare; sourceOf?: number } | null;
  if (d?.kind !== MOT_KIND || typeof d.file?.id !== 'string' || typeof d.file.source !== 'string') throw new Error('This is not a Motvin Studio file.');
  assertReadable(d);
  if (d.sourceOf === undefined) return d.file;
  const source = d.file.frames?.[d.sourceOf]?.source;
  if (typeof source !== 'string') throw new Error('This is not a Motvin Studio file.');
  return { ...d.file, source };
}

/** What a `.mot` file holds. Throws when it isn't one, or needs a newer Studio. */
export async function readMot(blob: Blob): Promise<Bare> {
  if ((await headOf(blob)) === null) return bareFrom(await unpack(blob).catch(() => null));
  const file = await readHead(blob);
  const pages = await Promise.all(
    (file.pages ?? []).map(async ({ away, ...p }) => (away ? { ...p, frames: await readPart(blob.slice(away[0], away[1])) } : p)),
  );
  return { ...file, pages };
}

/** Saves a file to this computer as a `.mot`. */
export async function downloadMot(file: StudioFile) {
  const url = URL.createObjectURL(await packMot(file));
  Object.assign(document.createElement('a'), { href: url, download: motName(file.name) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A name a computer takes: no slashes and such. */
export const motName = (name: string) => `${name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim() || 'Untitled'}.mot`;

/** Roughly how many letters a file holds. */
export function roughSize(f: Partial<StudioFile>): number {
  // (`len`: its drawing is kept beside the file, see fileParts.)
  const frames = (list?: { source: string; len?: number }[]) => (list ?? []).reduce((n, x) => n + (x.source.length || (x.len ?? 0)), 0);
  return (
    (f.source?.length || (f.split?.len ?? 0)) +
    frames(f.frames) +
    (f.pages ?? []).reduce((n, p) => n + frames(p.frames), 0) +
    ((f.reference as { src?: string } | null | undefined)?.src?.length ?? 0)
  );
}
