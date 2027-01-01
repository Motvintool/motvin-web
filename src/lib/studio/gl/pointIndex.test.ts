import { describe, expect, it } from 'vitest';
import { handleView } from '../handleView';
import { PointIndex } from './pointIndex';

describe('PointIndex', () => {
  it('finds the nearest dot within reach, the top one when tied', () => {
    const ix = new PointIndex<string>(10);
    ix.add(0, 0, 2, 'a');
    ix.add(50, 50, 2, 'b');
    ix.add(50, 50, 2, 'c');
    expect(ix.nearest(1, 1, 1)).toBe('a');
    expect(ix.nearest(51, 50, 0)).toBe('c');
    expect(ix.nearest(20, 20, 2)).toBeNull();
    expect(ix.nearest(4.5, 0, 3)).toBe('a');
  });
  it('stays fast with 100,000 dots', () => {
    const ix = new PointIndex<number>(8);
    for (let i = 0; i < 100_000; i++) ix.add((i % 400) * 2, Math.floor(i / 400) * 2, 0.5, i);
    const t = performance.now();
    let found = 0;
    for (let k = 0; k < 1000; k++) if (ix.nearest(2 * ((k * 7) % 400) + 0.3, 2 * ((k * 3) % 250) - 0.3, 0.5) !== null) found++;
    expect(found).toBeGreaterThan(900);
    expect(performance.now() - t).toBeLessThan(200);
  });
});

describe('handleView', () => {
  const pt = (k: string, x: number) => ({ key: k, at: [x, 0] as [number, number], kind: 'point' as const });
  const ctl = (k: string, x: number, ax: number) => ({ key: k, at: [x, 1] as [number, number], anchor: [ax, 0] as [number, number], kind: 'control' as const });
  it('hides curve handles on dense shapes until their point is picked', () => {
    const all = [pt('0', 0), ctl('0c', 0.5, 0), pt('1', 1), ctl('1c', 1.5, 1), pt('2', 2)];
    expect(handleView(all, true, null, 5).handles.map((h) => h.key)).toEqual(['0', '1', '2']);
    expect(handleView(all, true, '|1|', 5).handles.map((h) => h.key)).toEqual(['0', '1', '1c', '2']);
    expect(handleView(all, true, null, 0.01).handles).toHaveLength(5);
    expect(handleView(all, false, null, 0.01).handles.map((h) => h.key)).toEqual(['0', '1', '2']);
  });
});
