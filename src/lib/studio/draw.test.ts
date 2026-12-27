import { describe, expect, it } from 'vitest';
import { addShape } from './edit';
import { arcD, freehandD, mirrorPoints, smoothD, spiralD, thin } from './draw';
import type { Point } from './pathData';

const SRC = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"></svg>';

describe('drawing tools', () => {
  it('draws arcs, spirals, grids and rounded rectangles', () => {
    expect(arcD([0, 0], [10, 10])).toMatch(/^M0 0A10 10 0 0 1 10 10$/);
    expect(spiralD({ x: 0, y: 0, w: 100, h: 100 })).toMatch(/^M50 50C/);
    for (const kind of ['roundrect', 'arc', 'spiral', 'grid', 'polar'] as const) {
      const out = addShape(SRC, kind, [10, 10], [110, 90], true).source;
      expect(out).toMatch(kind === 'roundrect' ? /<rect [^>]*rx="16"[^>]*fill="currentColor"/ : /<path d="M[^"]+" data-mvs-shape="\w+" fill="none" stroke="currentColor"/);
    }
  });

  it('smooths freehand lines and closes loops', () => {
    const jitter: Point[] = Array.from({ length: 60 }, (_, i) => [i * 2, (i % 2) * 0.3]);
    expect(thin(jitter, 1).length).toBe(2);
    const loop: Point[] = Array.from({ length: 40 }, (_, i) => [50 + 40 * Math.cos((i / 40) * Math.PI * 2), 50 + 40 * Math.sin((i / 40) * Math.PI * 2)]);
    const out = freehandD([...loop, [89.5, 50]], 1);
    expect(out.closed).toBe(true);
    expect(out.d.endsWith('Z')).toBe(true);
    expect(
      smoothD(
        [
          [0, 0],
          [10, 10],
          [20, 0],
        ],
        false,
      ),
    ).toMatch(/^M0 0C.*C.* 20 0$/);
    expect(mirrorPoints([[10, 5]], 50)).toEqual([[90, 5]]);
  });
});
