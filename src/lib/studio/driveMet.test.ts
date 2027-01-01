import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driveMet, startAutoBackup } from './driveSync';

const server = vi.hoisted(() => ({ asked: 0, up: true }));
vi.mock('./driveServer', () => ({
  driveServerStatus: async () => {
    server.asked++;
    if (!server.up) throw new Error('offline');
    return { configured: true, connected: false, email: null };
  },
}));

describe('a browser used before opens without waiting for the server', () => {
  let kept: Map<string, string>;
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
    vi.stubGlobal('BroadcastChannel', undefined);
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    server.up = true;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is new until the server answers, then remembered for that account only', async () => {
    expect(driveMet('a')).toBe(false);
    const stop = startAutoBackup('a');
    await vi.waitFor(() => expect(driveMet('a')).toBe(true));
    stop();
    expect(JSON.parse(kept.get('mvs-drive-asked')!)).toEqual(['a']);
    expect(driveMet('b')).toBe(false);
  });

  it('stays new when the server never answered', async () => {
    server.up = false;
    const before = server.asked;
    const stop = startAutoBackup('c');
    await vi.waitFor(() => expect(server.asked).toBe(before + 1));
    stop();
    expect(driveMet('c')).toBe(false);
  });

  it('knows a browser that synced before this was remembered', () => {
    kept.set('mvs-drive-account', JSON.stringify({ owner: 'd', email: 'x', last: 5 }));
    expect(driveMet('d')).toBe(true);
    kept.set('mvs-drive-account', JSON.stringify({ owner: 'd', email: 'x' }));
    expect(driveMet('d')).toBe(false);
  });
});
