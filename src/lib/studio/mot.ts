/**
 * A `.mot` file: one Studio file with everything in it (artboards, pages, styles, pictures), compressed. The same in
 * Google Drive and as a local copy.
 */
import { OldStudioError } from './browserStore';
import type { StudioFile } from './files';

export const MOT_KIND = 'motvin-studio-file';
export const MOT_MIME = 'application/octet-stream';
/**
 * How Studio's files are written now. Goes up only when an older Studio would harm what's in them; what it merely
 * doesn't know, it carries along. `needs` in a file is the oldest Studio that may open it.
 */
export const FORMAT = 1;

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

export function packMot({ owner: _owner, ...file }: StudioFile): Promise<Blob> {
  void _owner;
  return pack({ kind: MOT_KIND, version: FORMAT, needs: 1, file });
}

/** What a `.mot` file holds. Throws when it isn't one, or needs a newer Studio. */
export async function readMot(blob: Blob): Promise<Bare> {
  const data = (await unpack(blob).catch(() => null)) as { kind?: string; needs?: unknown; file?: Bare } | null;
  if (data?.kind !== MOT_KIND || typeof data.file?.id !== 'string' || typeof data.file.source !== 'string')
    throw new Error('This is not a Motvin Studio file.');
  assertReadable(data);
  return data.file;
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
  const frames = (list?: { source: string }[]) => (list ?? []).reduce((n, x) => n + x.source.length, 0);
  return (
    (f.source?.length ?? 0) +
    frames(f.frames) +
    (f.pages ?? []).reduce((n, p) => n + frames(p.frames), 0) +
    ((f.reference as { src?: string } | null | undefined)?.src?.length ?? 0)
  );
}
