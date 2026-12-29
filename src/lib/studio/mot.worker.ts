/** Packs and opens big .mot files away from the canvas, so drawing never waits for it. */
import { getFile, type StudioFile } from './files';
import { packMot, readMot } from './mot';

export type MotJob = { id: number; pack: { owner: string; file: string } } | { id: number; read: Blob };
export type MotDone = {
  id: number;
  packed?: { file: Pick<StudioFile, 'updatedAt' | 'savedAt'>; blob: Blob } | null;
  file?: Omit<StudioFile, 'owner'>;
  error?: string;
};

self.onmessage = async (e: MessageEvent<MotJob>) => {
  const job = e.data;
  let answer: MotDone;
  try {
    if ('read' in job) answer = { id: job.id, file: await readMot(job.read) };
    else {
      const file = await getFile(job.pack.owner, job.pack.file);
      answer = { id: job.id, packed: file ? { file: { updatedAt: file.updatedAt, savedAt: file.savedAt }, blob: await packMot(file) } : null };
    }
  } catch (error) {
    answer = { id: job.id, error: (error as Error).message || 'failed' };
  }
  self.postMessage(answer);
};
