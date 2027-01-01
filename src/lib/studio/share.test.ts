import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioHref, studioOpenHref } from './share';

const query = (href: string) => new URL(href, 'https://motvin.com').searchParams;
const svg = '<svg viewBox="0 0 24 24"><title>é→</title><path d="M4 12H20"/></svg>';

describe('links into Studio', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('carries a small drawing in the address', () => {
    const href = studioHref(svg, 'Arrow Right', 'logo');
    expect(href.startsWith('/icons/studio?')).toBe(true);
    expect(Buffer.from(query(href).get('value')!, 'base64url').toString()).toBe(svg);
    expect(query(href).get('name')).toBe('arrow-right');
    expect(query(href).get('tool')).toBe('logo');
    expect(studioOpenHref(svg, 'Arrow Right', 'logo')).toBe(href);
  });

  it('hands a big drawing over through storage, under the name Studio looks for', () => {
    const kept = new Map<string, string>([['motvin-studio-handoff:old', 'x'], ['other', 'y']]);
    vi.stubGlobal('localStorage', {
      get length() {
        return kept.size;
      },
      key: (i: number) => [...kept.keys()][i] ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
    const big = svg + ' '.repeat(9000);
    const href = studioOpenHref(big, 'Big one');
    expect(href.length).toBeLessThan(200);
    expect(kept.get('motvin-studio-handoff:' + query(href).get('key'))).toBe(big);
    expect(kept.has('motvin-studio-handoff:old')).toBe(false);
    expect(kept.get('other')).toBe('y');
  });
});
