import { describe, expect, it } from 'vitest';
import { parsePath, pathBounds } from './pathData';
import { maskLoops, quantize, traceImage, type Pixels } from './trace';

/** A test picture: `paint(x, y)` gives each pixel's colour (or null: see-through). */
function picture(w: number, h: number, paint: (x: number, y: number) => [number, number, number] | null): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = paint(x, y);
      const i = (y * w + x) * 4;
      if (c) [data[i], data[i + 1], data[i + 2], data[i + 3]] = [...c, 255];
    }
  return { data, width: w, height: h };
}

describe('image trace', () => {
  it('finds a square’s outline and a ring’s hole', () => {
    const w = 10;
    const square = new Uint8Array(w * w);
    for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) square[y * w + x] = 1;
    const loops = maskLoops(square, w, w);
    expect(loops).toHaveLength(1);
    expect(loops[0]).toHaveLength(16);

    const ring = new Uint8Array(w * w);
    for (let y = 1; y < 9; y++) for (let x = 1; x < 9; x++) ring[y * w + x] = x > 3 && x < 6 && y > 3 && y < 6 ? 0 : 1;
    expect(maskLoops(ring, w, w)).toHaveLength(2);
  });

  it('keeps areas that only touch at a corner apart', () => {
    const m = new Uint8Array([1, 0, 0, 1]);
    expect(maskLoops(m, 2, 2)).toHaveLength(2);
  });

  it('cuts colours down and traces each as one shape, in the logo’s box', async () => {
    const red: [number, number, number] = [230, 30, 30];
    const blue: [number, number, number] = [20, 40, 220];
    const px = picture(40, 40, (x, y) => (Math.hypot(x - 20, y - 20) < 10 ? red : y < 20 ? blue : [255, 255, 255]));
    const q = quantize(px, 3);
    expect(q.palette).toHaveLength(3);
    const out = await traceImage(px, { colors: 3, detail: 'high', ignoreWhite: true }, { x: 100, y: 100, width: 200, height: 200 });
    expect(out.startsWith('<g data-name="Trace">')).toBe(true);
    const fills = [...out.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]);
    expect(fills).toHaveLength(2); // white left out
    expect(fills).toContain('#e61e1e');
    // Every number lands inside the box it was placed in.
    for (const m of out.matchAll(/d="([^"]+)"/g)) {
      const [x0, y0, x1, y1] = pathBounds(parsePath(m[1]))!;
      expect(Math.min(x0, y0)).toBeGreaterThanOrEqual(95);
      expect(Math.max(x1, y1)).toBeLessThanOrEqual(305);
    }
  });
});
