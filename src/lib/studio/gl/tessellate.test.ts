import { describe, expect, it } from 'vitest';
import { bandTriangles, fillTriangles, flatten, strokeTriangles, triangulate, dashed, type Contour } from './tessellate';

const area = (t: number[]) => {
  let s = 0;
  for (let i = 0; i < t.length; i += 6) s += Math.abs((t[i + 2] - t[i]) * (t[i + 5] - t[i + 1]) - (t[i + 3] - t[i + 1]) * (t[i + 4] - t[i]));
  return s / 2;
};

describe('flatten', () => {
  it('keeps lines and closes subpaths', () => {
    const c = flatten('M0 0H10V10H0Z M20 20L30 20', 0.1);
    expect(c).toHaveLength(2);
    expect(c[0].closed).toBe(true);
    expect(c[0].pts).toHaveLength(4);
    expect(c[1].closed).toBe(false);
  });
  it('cuts curves finer for a smaller tolerance', () => {
    const coarse = flatten('M0 0C0 50 100 50 100 0', 1)[0].pts.length;
    const fine = flatten('M0 0C0 50 100 50 100 0', 0.01)[0].pts.length;
    expect(fine).toBeGreaterThan(coarse);
  });
  it('applies a matrix', () => {
    const c = flatten('M1 1L2 1', 0.1, [2, 0, 0, 2, 10, 0]);
    expect(c[0].pts).toEqual([
      [12, 2],
      [14, 2],
    ]);
  });
});

describe('triangulate', () => {
  it('covers a square', () => {
    const t = triangulate([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ])!;
    expect(area(t)).toBeCloseTo(100);
  });
  it('covers a concave shape', () => {
    const t = triangulate([
      [0, 0],
      [10, 0],
      [10, 10],
      [5, 4],
      [0, 10],
    ])!;
    expect(area(t)).toBeCloseTo(70);
  });
  it('leaves a hole open', () => {
    const t = triangulate(
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      [
        [
          [3, 3],
          [7, 3],
          [7, 7],
          [3, 7],
        ],
      ],
    )!;
    expect(area(t)).toBeCloseTo(84);
  });
});

describe('fillTriangles', () => {
  const ring = 'M0 0H100V100H0Z';
  it('evenodd: an inner ring is a hole', () => {
    expect(area(fillTriangles(flatten(`${ring} M25 25H75V75H25Z`, 0.1), 'evenodd')!)).toBeCloseTo(7500);
  });
  it('nonzero: an inner ring turning the same way is more fill', () => {
    expect(area(fillTriangles(flatten(`${ring} M25 25H75V75H25Z`, 0.1), 'nonzero')!)).toBeCloseTo(10000);
  });
  it('nonzero: an inner ring turning the other way is a hole', () => {
    expect(area(fillTriangles(flatten(`${ring} M25 25V75H75V25Z`, 0.1), 'nonzero')!)).toBeCloseTo(7500);
  });
  it('an island inside a hole is filled', () => {
    const d = `${ring} M20 20H80V80H20Z M40 40H60V60H40Z`;
    expect(area(fillTriangles(flatten(d, 0.1), 'evenodd')!)).toBeCloseTo(10000 - 3600 + 400);
  });
  it('a circle is close to πr²', () => {
    const t = fillTriangles(flatten('M50 0A50 50 0 1 1 50 100A50 50 0 1 1 50 0Z', 0.01), 'nonzero')!;
    expect(area(t) / (Math.PI * 2500)).toBeCloseTo(1, 2);
  });
  it('a self-crossing outline is left to SVG', () => {
    expect(fillTriangles(flatten('M0 0L100 100L100 0L0 100Z', 0.1), 'nonzero')).toBeNull();
  });
  it('a glyph-like shape with many holes stays fast', () => {
    let d = 'M0 0H1000V1000H0Z';
    for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) d += `M${i * 50 + 10} ${j * 50 + 10}h30v30h-30Z`;
    const t0 = performance.now();
    const t = fillTriangles(flatten(d, 0.1), 'evenodd')!;
    expect(performance.now() - t0).toBeLessThan(500);
    expect(area(t)).toBeCloseTo(1e6 - 400 * 900);
  });
});

describe('strokeTriangles', () => {
  const style = { width: 2, join: 'miter' as const, cap: 'butt' as const, miterLimit: 4 };
  it('a straight line is a long thin box', () => {
    expect(area(strokeTriangles(flatten('M0 0H10', 0.1), style, 0.1))).toBeCloseTo(20);
  });
  it('square caps add half the width at each end', () => {
    expect(area(strokeTriangles(flatten('M0 0H10', 0.1), { ...style, cap: 'square' }, 0.1))).toBeCloseTo(24);
  });
  it('round caps add a circle', () => {
    expect(area(strokeTriangles(flatten('M0 0H10', 0.1), { ...style, cap: 'round' }, 0.001))).toBeCloseTo(20 + Math.PI, 1);
  });
  it('a closed square gets its corners', () => {
    // Outer 12×12 less inner 8×8 = 80; the pieces overlap at the corners, so the triangles cover at least that.
    const a = area(strokeTriangles(flatten('M0 0H10V10H0Z', 0.1), style, 0.1));
    expect(a).toBeGreaterThanOrEqual(80 - 1e-6);
  });
});

describe('holes in rows and columns', () => {
  it('every layout of holes leaves exactly the holes open', () => {
    for (const [ni, nj] of [
      [1, 2],
      [2, 2],
      [3, 3],
      [5, 5],
    ]) {
      let d = 'M0 0H1000V1000H0Z';
      for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) d += `M${i * 50 + 10} ${j * 50 + 10}h30v30h-30Z`;
      expect(area(fillTriangles(flatten(d, 0.1), 'evenodd')!)).toBeCloseTo(1e6 - ni * nj * 900);
    }
  });
});

describe('round joins on a curve', () => {
  it('fill the outer wedge at each bend, with a few triangles, leaving no notch', () => {
    const c = flatten('M144 384a48 48 0 0 0 48 48', 0.25);
    const n = c[0].pts.length;
    const t = strokeTriangles(c, { width: 32, join: 'round', cap: 'butt', miterLimit: 4 }, 0.25);
    // Two per piece, and a small fan per bend (never a near-full circle).
    expect(t.length / 6).toBeLessThanOrEqual(2 * (n - 1) + 4 * (n - 2));
    // The point midway between two pieces' outer corners, just inside the round edge, is covered.
    const inTri = (x: number, y: number) => {
      for (let i = 0; i < t.length; i += 6) {
        const s = (ax: number, ay: number, bx: number, by: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
        const d1 = s(t[i], t[i + 1], t[i + 2], t[i + 3]),
          d2 = s(t[i + 2], t[i + 3], t[i + 4], t[i + 5]),
          d3 = s(t[i + 4], t[i + 5], t[i], t[i + 1]);
        if ((d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0)) return true;
      }
      return false;
    };
    const pts = c[0].pts;
    for (let i = 1; i < n - 1; i++) {
      // Out from the bend point, away from the arc's centre (192, 384), just under the half width.
      const [px, py] = pts[i];
      const dx = px - 192,
        dy = py - 384,
        l = Math.hypot(dx, dy);
      expect(inTri(px + (dx / l) * 15.9, py + (dy / l) * 15.9)).toBe(true);
    }
  });
});

describe('dashes', () => {
  it('cuts an open line into dashes from the offset', () => {
    const out = dashed(
      [
        {
          pts: [
            [0, 0],
            [10, 0],
          ],
          closed: false,
        },
      ],
      [3, 2],
      0,
    );
    expect(out.map((c) => c.pts.map((p) => p[0]))).toEqual([
      [0, 3],
      [5, 8],
    ]);
    const off = dashed(
      [
        {
          pts: [
            [0, 0],
            [10, 0],
          ],
          closed: false,
        },
      ],
      [3, 2],
      1,
    );
    expect(off.map((c) => c.pts.map((p) => +p[0].toFixed(6)))).toEqual([
      [0, 2],
      [4, 7],
      [9, 10],
    ]);
  });
  it('a closed line dashed across its start keeps the piece whole', () => {
    const sq: Contour = {
      pts: [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
      ],
      closed: true,
    };
    // Offset 2: on 0–4, off 4–6, on 6–12, off 12–14, on 14–16 and round into 0–4 again.
    const out = dashed([sq], [6, 2], 2);
    expect(out.length).toBe(2);
    expect(out[0].pts[0]).toEqual([0, 2]);
    expect(out[0].pts[out[0].pts.length - 1]).toEqual([4, 0]);
    expect(out[0].closed).toBe(false);
  });
  it('no dashing for an all-zero or negative pattern', () => {
    const line: Contour = {
      pts: [
        [0, 0],
        [10, 0],
      ],
      closed: false,
    };
    expect(dashed([line], [0, 0], 0)).toEqual([line]);
    expect(dashed([line], [3, -1], 0)).toEqual([line]);
  });
});

describe('fills cut into level bands', () => {
  const same: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  /** How many triangles cover a point. */
  const over = (t: Float32Array, x: number, y: number) => {
    let n = 0;
    for (let i = 0; i < t.length; i += 6) {
      const side = (a: number, b: number) => (t[i + b] - t[i + a]) * (y - t[i + a + 1]) - (t[i + b + 1] - t[i + a + 1]) * (x - t[i + a]);
      const [p, q, r] = [side(0, 2), side(2, 4), side(4, 0)];
      if ((p > 0 && q > 0 && r > 0) || (p < 0 && q < 0 && r < 0)) n++;
    }
    return n;
  };
  const wind = (cs: { pts: [number, number][] }[], x: number, y: number) => {
    let w = 0;
    for (const { pts } of cs)
      pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length];
        if (a[1] > y === b[1] > y) return;
        if (a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) > x) w += b[1] > a[1] ? 1 : -1;
      });
    return w;
  };

  it('cover each point once where the rule fills it, and nothing else', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 40; k++) {
      const cs = [...Array(1 + (k % 3))].map(() => ({ closed: true, pts: [...Array(3 + (k % 9))].map(() => [rnd() * 100, rnd() * 100] as [number, number]) }));
      for (const rule of ['nonzero', 'evenodd'] as const) {
        const t = bandTriangles(cs, rule, same)!;
        for (let i = 0; i < 200; i++) {
          const [x, y] = [rnd() * 100, rnd() * 100];
          const w = wind(cs, x, y);
          expect(over(t, x, y)).toBe((rule === 'evenodd' ? w & 1 : w) ? 1 : 0);
        }
      }
    }
  });

  it('are placed by the matrix, and a very big outline is left to the stencil', () => {
    const sq = [
      {
        closed: true,
        pts: [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
        ] as [number, number][],
      },
    ];
    const t = bandTriangles(sq, 'nonzero', [0, 2, -2, 0, 50, 0])!;
    expect(t.length).toBe(12);
    expect(over(t, 40, 11)).toBe(1);
    expect(over(t, 55, 11)).toBe(0);
    expect(bandTriangles([{ closed: true, pts: [...Array(1600)].map((_, i) => [i, i % 7] as [number, number]) }], 'nonzero', same)).toBeNull();
  });
});
