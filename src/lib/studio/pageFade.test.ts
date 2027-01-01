import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Fade = typeof import('./pageFade');

/** Just enough of a browser: a page whose fades are counted. */
function browser({ transitions = true, reduced = false } = {}) {
  const calls = { held: 0, bodyFades: 0, holds: [] as Promise<unknown>[] };
  const doc: Record<string, unknown> = { documentElement: { dataset: {} }, body: { animate: () => calls.bodyFades++ } };
  if (transitions)
    doc.startViewTransition = (update: () => Promise<void>) => {
      calls.held++;
      const done = update();
      calls.holds.push(done);
      return { ready: Promise.resolve(), finished: done };
    };
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', { matchMedia: () => ({ matches: reduced }), setTimeout, clearTimeout });
  return calls;
}

describe('page fade', () => {
  let fade: Fade;
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    fade = await import('./pageFade');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('holds the old page until the new one is ready, and opens once on a double click', async () => {
    const calls = browser();
    const go = vi.fn();
    fade.fadeTo(go);
    fade.fadeTo(go);
    expect(go).toHaveBeenCalledTimes(1);
    let held = true;
    void calls.holds[0].then(() => (held = false));
    await Promise.resolve();
    expect(held).toBe(true);
    fade.pageReady();
    await calls.holds[0];
    expect(calls.bodyFades).toBe(0);
  });

  it('lets go of a slow file, which then fades in by itself', async () => {
    const calls = browser();
    fade.fadeTo(() => {});
    vi.advanceTimersByTime(600);
    await calls.holds[0];
    fade.pageReady();
    fade.pageReady();
    expect(calls.bodyFades).toBe(1);
  });

  it('fades the new page in where the browser has no view transitions', () => {
    const calls = browser({ transitions: false });
    fade.fadeTo(() => {});
    fade.pageReady();
    expect(calls.bodyFades).toBe(1);
  });

  it('fades in the page that Back shows, not one opened any other way', () => {
    const calls = browser();
    const navigation = new EventTarget();
    Object.assign(window, { navigation });
    const stop = fade.watchHistory();
    const go = (navigationType: string) => navigation.dispatchEvent(Object.assign(new Event('navigate'), { navigationType }));
    go('push');
    fade.pageStarted();
    expect(calls.bodyFades).toBe(0);
    go('traverse');
    fade.pageStarted();
    fade.pageReady();
    expect(calls.bodyFades).toBe(1);
    stop();
  });

  it('just changes the page with reduced motion', () => {
    const calls = browser({ reduced: true });
    const go = vi.fn();
    fade.fadeTo(go);
    fade.pageReady();
    expect(go).toHaveBeenCalledTimes(1);
    expect(calls.held + calls.bodyFades).toBe(0);
  });
});
