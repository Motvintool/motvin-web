import { describe, expect, it } from 'vitest';
import { alignFrames, distributeFrames, placeFrames, tidyFrames, type FrameBox, spacingSnap } from './frames';

const box = (id: string, x: number, y: number, w = 24, h = 24): FrameBox => ({ id, x, y, w, h });
const at = (moves: { id: string; x: number; y: number }[]) => Object.fromEntries(moves.map((m) => [m.id, [m.x, m.y]]));

describe('artboard layout', () => {
  const a = box('a', 0, 0);
  const b = box('b', 40, 6);
  const c = box('c', 130, -3, 24, 32);

  it('aligns tops, bottoms and middles', () => {
    expect(at(alignFrames([a, b, c], 'top'))).toEqual({ a: [0, -3], b: [40, -3], c: [130, -3] });
    expect(at(alignFrames([a, b, c], 'bottom'))).toEqual({ a: [0, 6], b: [40, 6], c: [130, -2] });
    expect(at(alignFrames([a, b, c], 'vcenter')).c).toEqual([130, -2]);
  });

  it('distributes with even gaps, ends fixed', () => {
    expect(at(distributeFrames([a, b, c], 'h'))).toEqual({ a: [0, 0], b: [65, 6], c: [130, -3] });
  });

  it('tidies a messy row into one even row', () => {
    const moves = at(tidyFrames([a, box('b', 40, 6), box('c', 130, -3), box('d', 70, 2)]));
    expect(moves.a[1]).toBe(-3);
    expect(new Set(Object.values(moves).map((p) => p[1])).size).toBe(1);
    const xs = Object.values(moves)
      .map((p) => p[0])
      .sort((p, q) => p - q);
    expect(xs[1] - xs[0]).toBe(xs[2] - xs[1]);
  });

  it('tidies two rows into a grid', () => {
    const moves = at(tidyFrames([box('a', 0, 0), box('b', 50, 4), box('c', 3, 60), box('d', 48, 58)]));
    expect(moves.a[0]).toBe(moves.c[0]);
    expect(moves.b[0]).toBe(moves.d[0]);
    expect(moves.a[1]).toBe(moves.b[1]);
  });

  it('moves them together', () => {
    expect(at(placeFrames([a, b], 10, 10))).toEqual({ a: [10, 10], b: [50, 16] });
  });
});

describe('spacingSnap', () => {
  const a = { id: 'a', x: 0, y: 0, w: 24, h: 24 };
  const b = { id: 'b', x: 40, y: 0, w: 24, h: 24 };
  it('matches a gap already used in the row', () => {
    // a→b gap is 16; dragging c to x=82 (gap 18 after b) snaps to 80.
    const r = spacingSnap({ id: 'c', x: 82, y: 2, w: 24, h: 24 }, [a, b], 'x', 4);
    expect(r?.delta).toBe(-2);
    expect(r?.marks.map((m) => [m.from, m.to])).toEqual([
      [24, 40],
      [64, 80],
    ]);
  });
  it('centres between two neighbours', () => {
    const r = spacingSnap({ id: 'c', x: 53, y: 0, w: 24, h: 24 }, [a, { id: 'd', x: 104, y: 0, w: 24, h: 24 }], 'x', 4);
    expect(r?.delta).toBe(-1);
    expect(r?.marks.map((m) => m.to - m.from)).toEqual([28, 28]);
  });
  it('ignores icons in another row', () => {
    expect(spacingSnap({ id: 'c', x: 82, y: 200, w: 24, h: 24 }, [a, b], 'x', 4)).toBeNull();
  });
});
