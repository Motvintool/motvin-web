import { describe, expect, it } from 'vitest';
import { parsePath, pathBounds } from './pathData';
import { loadPaper } from './boolean';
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

  it('traces a black logo on white with one colour and No white as black, not a grey square', async () => {
    const px = picture(60, 60, (x, y) => ((x - 30) ** 2 + (y - 30) ** 2 < 15 ** 2 ? [10, 10, 10] : [255, 255, 255]));
    const out = await traceImage(px, { colors: 1, detail: 'medium', ignoreWhite: true }, { x: 0, y: 0, width: 60, height: 60 });
    expect(out.match(/<path/g)).toHaveLength(1);
    expect(out).toContain('fill="#0a0a0a"');
    const [x0, y0, x1, y1] = pathBounds(parsePath(out.match(/ d="([^"]+)"/)![1]))!;
    expect(x1 - x0).toBeLessThan(45); // the dot, not the whole 60px picture
    expect(y1 - y0).toBeLessThan(45); // the dot, not the whole 60px picture
  });

  it('draws a round shape with few curves', async () => {
    const px = picture(200, 200, (x, y) => ((x - 100) ** 2 + (y - 100) ** 2 < 70 ** 2 ? [0, 0, 0] : null));
    const out = await traceImage(px, { colors: 1, detail: 'high', ignoreWhite: true }, { x: 0, y: 0, width: 200, height: 200 });
    expect((out.match(/[cC]/g) ?? []).length).toBeLessThanOrEqual(8);
  });

  it('gives a soft-edged dot no grey slivers when asked for more colours than it has', async () => {
    // Anti-aliased like a real picture: the edge pixels are greys between black and white.
    const px = picture(360, 120, (x, y) => {
      let edge = Infinity;
      for (let k = 0; k < 5; k++) edge = Math.min(edge, Math.hypot(x + 0.5 - 40 - k * 60, y + 0.5 - 60) - 21);
      const v = Math.round(Math.max(0, Math.min(1, edge / 1.5 + 0.5)) * 255);
      return [v, v, v];
    });
    const out = await traceImage(px, { colors: 4, detail: 'medium', ignoreWhite: true }, { x: 0, y: 0, width: 360, height: 120 });
    // Five dots, a shape each (separate areas), and nothing else: no grey rings round them.
    expect(out.match(/<path/g)).toHaveLength(5);
    expect(out.match(/M/g)).toHaveLength(5);
    expect(new Set([...out.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => m[1])).size).toBe(1);
  });

  it('keeps a thin line of its own colour', async () => {
    // A red ring 2px wide round a black dot, on white: red isn't a mix of black and white, so it stays.
    const px = picture(120, 120, (x, y) => {
      const r = Math.hypot(x + 0.5 - 60, y + 0.5 - 60);
      return r < 20 ? [0, 0, 0] : r < 22 ? [220, 30, 30] : [255, 255, 255];
    });
    const out = await traceImage(px, { colors: 3, detail: 'medium', ignoreWhite: true }, { x: 0, y: 0, width: 120, height: 120 });
    expect(out).toMatch(/fill="#dc1e1e"/);
  });

  it('keeps small dots round at every detail (no flat sides)', async () => {
    const paper = await loadPaper();
    for (const r of [8, 12, 16, 22, 30])
      for (const detail of ['low', 'medium', 'high'] as const) {
        const px = picture(120, 120, (x, y) => ((x + 0.5 - 60) ** 2 + (y + 0.5 - 60) ** 2 < r * r ? [0, 0, 0] : [255, 255, 255]));
        const out = await traceImage(px, { colors: 2, detail, ignoreWhite: true }, { x: 0, y: 0, width: 120, height: 120 });
        const dot = new paper.Path({ pathData: out.match(/ d="([^"]+)"/)![1], insert: false });
        for (let s = 0; s < 100; s++) {
          const q = dot.getPointAt((dot.length * s) / 100);
          expect(Math.abs(Math.hypot(q.x - 60, q.y - 60) - r)).toBeLessThan(2.5);
        }
      }
  });

  // A white drawing on a coloured disc (a logo on a white page), traced with No white.
  const green: [number, number, number] = [30, 100, 70];
  const white: [number, number, number] = [255, 255, 255];
  // Bigger than the white round it and in it, so green comes first in the stack (as in a real logo).
  const disc = (x: number, y: number) => Math.hypot(x - 40, y - 40) < 39;

  it('No white leaves the white drawing inside a colour as holes (it was covered: a plain disc)', async () => {
    // Three white stripes across the disc.
    const px = picture(80, 80, (x, y) => (!disc(x, y) ? white : [24, 40, 56].some((sy) => Math.abs(y - sy) < 3) && Math.abs(x - 40) < 22 ? white : green));
    const out = await traceImage(px, { colors: 2, detail: 'high', ignoreWhite: true }, { x: 0, y: 0, width: 80, height: 80 });
    const paths = [...out.matchAll(/<path d="([^"]+)" fill="(#[0-9a-f]{6})"/g)];
    expect(paths.every((m) => m[2] !== '#ffffff')).toBe(true);
    expect(paths).toHaveLength(1); // one disc
    expect(paths[0][1].match(/M/g)).toHaveLength(4); // its outline and the three stripes cut out of it
  });

  it('gives each separate area a shape of its own, with an island inside a hole as another', async () => {
    // A ring with a dot in its middle, and a dot on its own: three areas of one colour.
    const px = picture(90, 60, (x, y) => {
      const r = Math.hypot(x - 30, y - 30);
      return (r < 22 && r > 14) || r < 6 || Math.hypot(x - 75, y - 30) < 8 ? green : white;
    });
    const out = await traceImage(px, { colors: 2, detail: 'high', ignoreWhite: true }, { x: 0, y: 0, width: 90, height: 60 });
    const ds = [...out.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
    expect(ds).toHaveLength(3);
    expect(ds.map((d) => d.match(/M/g)!.length).sort()).toEqual([1, 1, 2]); // the ring keeps its hole
  });
});
