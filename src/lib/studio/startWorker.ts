/**
 * Where the background worker comes from. Only the pages load this, never a file the worker loads too: a worker that
 * leads back to itself makes the site's build hang.
 */
import { workerFrom } from './motWorker';

workerFrom(() => new Worker(new URL('./mot.worker.ts', import.meta.url), { type: 'module' }));
