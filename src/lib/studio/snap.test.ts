import { describe, expect, it } from 'vitest';
import { evenSpacing, nearestOnLines } from './snap';
import { piecesOf, normalizePath } from './vector';

describe('evenSpacing', () => {
  const left = [0, 0, 4, 4] as const;
  const right = [20, 0, 24, 4] as const;

  it('centres a box between its two neighbours', () => {
    const hit = evenSpacing([9, 0, 13, 4], [left, right], 'x', 1.5);
    expect(hit?.shift).toBe(1);
    expect(hit?.gaps.map((g) => g.size)).toEqual([6, 6]);
  });

  it('repeats the gap of the pair next to it', () => {
    const hit = evenSpacing([19.5, 0, 23.5, 4], [left, [10, 0, 14, 4]], 'x', 1);
    expect(hit?.shift).toBe(0.5);
    expect(hit?.gaps.map((g) => g.size)).toEqual([6, 6]);
  });

  it('ignores boxes outside its row and spots out of reach', () => {
    expect(evenSpacing([9, 10, 13, 14], [left, right], 'x', 1.5)).toBeNull();
    expect(evenSpacing([5, 0, 9, 4], [left, right], 'x', 1.5)).toBeNull();
  });

  it('works up and down too', () => {
    const hit = evenSpacing([0, 9, 4, 13], [left, [0, 20, 4, 24]], 'y', 1.5);
    expect(hit?.shift).toBe(1);
  });
});

describe('nearestOnLines', () => {
  it('pulls a point onto a nearby line', () => {
    const pieces = piecesOf(normalizePath('M0 10 L20 10'));
    const hit = nearestOnLines([7, 10.4], pieces, 1);
    expect(hit?.[0]).toBeCloseTo(7, 3);
    expect(hit?.[1]).toBeCloseTo(10, 3);
    expect(nearestOnLines([7, 13], pieces, 1)).toBeNull();
  });
});
