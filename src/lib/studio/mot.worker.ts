/** Packs, opens and draws big files away from the canvas, so nothing on screen waits for it. */
import { drawingOf, type Drawing } from './cover';
import { getFile, type StudioFile } from './files';
import { overWhole, type Change } from './driveChanges';
import { packParts, readMot } from './mot';

export type MotJob =
  { id: number; pack: { owner: string; file: string } } | { id: number; read: Blob; change?: Change } | { id: number; draw: { owner: string; file: string } };
export type MotDone = {
  id: number;
  packed?: { file: Pick<StudioFile, 'updatedAt' | 'savedAt'>; blob: Blob; head?: number; index?: [number, number] } | null;
  file?: Omit<StudioFile, 'owner'>;
  /** null: nothing to draw. */
  drawing?: Drawing | null;
  error?: string;
};

self.onmessage = async (e: MessageEvent<MotJob>) => {
  const job = e.data;
  let answer: MotDone;
  try {
    if ('read' in job) {
      const file = await readMot(job.read);
      answer = { id: job.id, file: job.change ? overWhole(job.change, file) : file };
    } else if ('draw' in job) {
      const file = await getFile(job.draw.owner, job.draw.file);
      answer = { id: job.id, drawing: file && !file.arriving ? drawingOf(file) : null };
    } else {
      const file = await getFile(job.pack.owner, job.pack.file);
      answer = { id: job.id, packed: file ? { file: { updatedAt: file.updatedAt, savedAt: file.savedAt }, ...(await packParts(file)) } : null };
    }
  } catch (error) {
    answer = { id: job.id, error: (error as Error).message || 'failed' };
  }
  self.postMessage(answer);
};
