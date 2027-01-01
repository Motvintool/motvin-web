import { beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetShown, noteShown, SHOWN_CSS, SHOWN_SCRIPT, showPlace } from './shown';

const kept = new Map<string, string>();
const dataset: Record<string, unknown> = {};
const at = (search: string) => {
  vi.stubGlobal('location', { search });
  vi.stubGlobal('window', { location: { search } });
};
beforeEach(() => {
  kept.clear();
  for (const k of Object.keys(dataset)) delete dataset[k];
  vi.stubGlobal('document', { documentElement: { dataset } });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  });
});
/** What <html> says after the script, which has to be the same as what the page's own code sets. */
const both = (search: string, list = false) => {
  at(search);
  new Function(SHOWN_SCRIPT)();
  const first = Object.fromEntries(Object.entries(dataset).map(([k, v]) => [k, String(v)]));
  showPlace(list);
  expect(dataset).toEqual(first);
  return [Number(dataset.studioCards), Number(dataset.studioProjects)];
};

describe('the grey page shows as many cards as there really are', () => {
  it('each place its own number, before the page’s code is there and after', () => {
    expect(both('')).toEqual([8, 1]); // (a new computer)
    noteShown('files', 4, ['p1']);
    noteShown('trash', 21, ['p1']);
    noteShown('p1', 0, ['p1', 'p2']);
    expect(both('')).toEqual([4, 2]);
    expect(both('?view=trash')).toEqual([21, 2]);
    expect(both('?project=p1')).toEqual([0, 2]);
    expect(both('?project=p2')).toEqual([8, 2]);
    expect(both('?view=templates')).toEqual([0, 2]);
    noteShown('files', 200, []);
    expect(both('')).toEqual([30, 1]);
    expect(kept.get('motvin-studio-shown')).not.toContain('p1'); // (a project that's gone is forgotten)
    forgetShown();
    expect(both('')).toEqual([8, 1]);
  });

  it('in the layout that was chosen', () => {
    kept.set('motvin-studio-settings', JSON.stringify({ view: 'list' }));
    both('', true);
    expect(dataset.studioList).toBe('true');
  });

  it('hides what’s past the number', () => {
    expect(SHOWN_CSS).toContain('html[data-studio-cards="4"] .sth-bones>:nth-child(n+5)');
    expect(SHOWN_CSS).not.toContain('</');
  });
});
