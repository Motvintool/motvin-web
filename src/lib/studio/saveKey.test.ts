import { describe, expect, it } from 'vitest';
import type { StudioFrame, StudioPage } from './files';
import { iconSize } from './edit';
import { keyWithDown, nameInKey, renamedKey, saveKey } from './saveKey';

const board = (id: string, source = `<svg id="${id}"/>`): StudioFrame => ({ id, name: id, x: 0, y: 0, source }) as StudioFrame;
const page = (id: string, frames: StudioFrame[], more = {}): StudioPage => ({ id, name: id, frames, ...more }) as StudioPage;

describe('telling whether a file changed', () => {
  const a = board('a');
  const b = board('b');
  const pages = [page('1', []), page('2', [b])];
  const key = saveKey('Logo', [a], pages, '1');

  it('the same work gives the same key, whichever objects hold it and whichever page is open', () => {
    expect(saveKey('Logo', [{ ...a }], structuredClone(pages), '1')).toBe(key);
    expect(saveKey('Logo', [b], [page('1', [a]), page('2', [])], '2')).toBe(key);
  });

  it('any change gives another: a drawing, a place, a name, the order, a page', () => {
    const other = [
      saveKey('Logo', [board('a', '<svg id="A"/>')], pages, '1'),
      saveKey('Logo', [{ ...a, x: 1 }], pages, '1'),
      saveKey('Logo', [{ ...a, name: 'z' }], pages, '1'),
      saveKey('Logo 2', [a], pages, '1'),
      saveKey('Logo', [a, b], pages, '1'),
      saveKey('Logo', [b, a], pages, '1'),
      saveKey('Logo', [a], [pages[0], page('2', [board('b', '<svg id="B"/>')])], '1'),
      saveKey('Logo', [a], [pages[0]], '1'),
      saveKey('Logo', [a], [page('1', [], { bg: '#fff' }), pages[1]], '1'),
    ];
    expect(new Set([key, ...other]).size).toBe(other.length + 1);
  });

  it('holds no drawings, so it stays short', () => {
    expect(saveKey('Big', [board('a', 'x'.repeat(5_000_000))], [page('1', [])], '1').length).toBeLessThan(300);
  });

  it('a new name, and a page that came down from Drive, are no change', () => {
    expect(nameInKey(key)).toBe('Logo');
    expect(renamedKey(key, 'New')).toBe(saveKey('New', [a], pages, '1'));
    const before = saveKey('Logo', [a], [pages[0], page('2', [], { away: true })], '1');
    const down = (p: StudioPage): StudioPage => {
      if (!(p as { away?: unknown }).away) return p;
      const { away: _away, ...rest } = p as StudioPage & { away?: unknown };
      void _away;
      return { ...rest, frames: [b] } as StudioPage;
    };
    const now = [pages[0], page('2', [], { away: true })].map(down);
    expect(keyWithDown(before, down)).toBe(saveKey('Logo', [a], now, '1'));
  });
});

describe('an artboard’s size', () => {
  it('is the same read from a big drawing’s opening tag as from all of it', () => {
    const more = '<path d="M0 0L1 1"/>'.repeat(2000);
    for (const tag of [
      '<svg width="64" height="32" viewBox="0 0 24 12">',
      "<svg viewBox='0 0 48 24' aria-label='a > b'>",
      '<svg viewBox="0 0 10 20" width="5">',
      '<svg>',
    ])
      expect(iconSize(`${tag}${more}</svg>`)).toEqual(iconSize(`${tag}</svg>`));
    expect(iconSize(`<!-- <svg width="9"> --><svg width="64" height="32">${more}</svg>`)).toEqual({ w: 64, h: 32 });
  });
});
