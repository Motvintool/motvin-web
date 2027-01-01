import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changed } from './files';
import { noteChange, setAutoBackup, startAutoBackup, syncNow } from './driveSync';

const ME = 'me';
const LINK = 'mvs-drive-account';
const sync = vi.hoisted(() => ({ times: [] as number[], takes: 0 }));
vi.mock('./google', () => ({
  backupToDrive: async () => {
    sync.times.push(Date.now());
    const { changedAt } = JSON.parse(localStorage.getItem('mvs-drive-account')!);
    if (sync.takes) await new Promise((r) => setTimeout(r, sync.takes));
    (await import('./driveSync')).markBackedUp('me', { sent: changedAt });
  },
}));

describe('when a change goes up to Drive', () => {
  let stop: () => void;
  let began = 0;
  /** Seconds from the start of the test to each sync. */
  const went = () => sync.times.map((t) => Math.round((t - began) / 1000));

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
    vi.stubGlobal('BroadcastChannel', undefined);
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('no server here')));
    began = Date.now();
    sync.times = [];
    sync.takes = 0;
    localStorage.setItem(LINK, JSON.stringify({ owner: ME, email: 'x', auto: true, changedAt: 1, sent: 1, last: began }));
    localStorage.setItem('mvs-drive-token', JSON.stringify({ value: 'k', owner: ME, email: 'x', expires: began + 1e10 }));
    stop = startAutoBackup(ME);
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const pass = (s: number) => vi.advanceTimersByTimeAsync(s * 1000);

  it('a click goes right away, a few in a row together', async () => {
    changed();
    await pass(0.5);
    changed();
    await pass(10);
    expect(went()).toEqual([2]);
  });

  it('drawing waits for a pause', async () => {
    for (let i = 0; i < 5; i++) {
      changed('drawing');
      await pass(2);
    }
    expect(went()).toEqual([]);
    await pass(20);
    expect(went()).toEqual([23]);
  });

  it('drawing on doesn’t hold a click back', async () => {
    changed();
    changed('drawing');
    await pass(3);
    expect(went()).toEqual([1]);
  });

  it('a click while one is going up goes right after it', async () => {
    sync.takes = 4000;
    changed();
    await pass(3);
    changed();
    await pass(10);
    expect(went()).toEqual([1, 6]);
  });

  it('⌘S sends what waits now, once, and nothing when nothing waits', async () => {
    syncNow(ME);
    await pass(5);
    expect(went()).toEqual([]);
    changed('drawing');
    syncNow(ME);
    await pass(30);
    expect(went()).toEqual([5]);
  });

  it('⌘S while one is going up goes after it; with automatic backup off it stays here', async () => {
    sync.takes = 4000;
    changed('drawing');
    syncNow(ME);
    await pass(2);
    changed('drawing');
    syncNow(ME);
    await pass(20);
    expect(went()).toEqual([0, 5]);
    setAutoBackup(ME, false);
    changed('drawing');
    syncNow(ME);
    await pass(30);
    expect(went()).toEqual([0, 5]);
  });

  it('leaving Studio for another page of the site sends what waits; going on to another Studio page doesn’t need it', async () => {
    changed('drawing');
    stop();
    await pass(3);
    expect(went()).toEqual([1]);
    stop = startAutoBackup(ME);
    stop();
    await pass(20);
    expect(went()).toEqual([1]);
  });

  it('what another tab did or Drive brought in starts nothing', async () => {
    changed('drive');
    changed('tab');
    await pass(30);
    expect(went()).toEqual([]);
    expect(noteChange('someone else')).toBe(false);
  });
});
