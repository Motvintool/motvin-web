/** The background worker for big files: packing, opening and drawing them away from the canvas and the page. */
import type { Change } from './driveChanges';
import type { MotDone } from './mot.worker';

let worker: Worker | null = null;
/** Starts one; given by startWorker.ts. */
let start: (() => Worker) | null = null;
export const workerFrom = (f: () => Worker) => void (start = f);
let jobs = 0;
let rest: ReturnType<typeof setTimeout> | undefined;
const waiting = new Map<number, (d: MotDone | null) => void>();
/** Hands a job to the packing worker; null when there is none (then it's done here). */
export function away(
  job: { pack: { owner: string; file: string } } | { read: Blob; change?: Change } | { draw: { owner: string; file: string } },
): Promise<MotDone | null> {
  if (typeof Worker === 'undefined' || !start) return Promise.resolve(null);
  try {
    worker ??= start();
  } catch {
    return Promise.resolve(null);
  }
  const mine = worker;
  mine.onmessage = (e: MessageEvent<MotDone>) => {
    waiting.get(e.data.id)?.(e.data);
    waiting.delete(e.data.id);
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (waiting.size) return;
      worker?.terminate();
      worker = null;
    }, 20_000);
  };
  mine.onerror = () => {
    waiting.forEach((f) => f(null));
    waiting.clear();
    worker = null;
  };
  const id = ++jobs;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    mine.postMessage({ id, ...job });
  });
}
