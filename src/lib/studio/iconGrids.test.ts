import { describe, expect, it } from 'vitest';
import {
  bestPreset,
  defaultLayout,
  extraPath,
  gridItems,
  iconGuide,
  isHalfPixel,
  keylineShapes,
  keylineSizes,
  layoutPresets,
  layoutSnapLines,
  layoutValue,
  parseLayout,
  scaleLayout,
  straightLines,
  type Box,
  type LayoutGrid,
} from './layoutGrid';

type Icon = Extract<LayoutGrid, { kind: 'icon' }>;
const box: Box = [0, 0, 24, 24];
const icon = (extra: Partial<Icon>) => ({ ...defaultLayout('icon', 24), ...extra }) as Icon;
const round = (a: number[]) => a.map((v) => Number(v.toFixed(2)));

describe('icon guides', () => {
  it('are saved and read back with their settings', () => {
    const list = [
      icon({ guide: 'app' }),
      icon({ guide: 'badge', spot: 'tl', badge: 6, gap: 1 }),
      icon({ guide: 'triangle', turn: 'down' }),
      icon({ guide: 'lanes', stroke: 1.5 }),
    ];
    expect(parseLayout(layoutValue(list))).toEqual(list);
  });
  it('puts the badge in the picked corner of the live area, with its gap', () => {
    const at = (spot: Icon['spot']) => iconGuide(icon({ guide: 'badge', spot }), box).circles[0].c;
    expect([at('tl'), at('tr'), at('bl'), at('br')]).toEqual([
      [6, 6],
      [18, 6],
      [6, 18],
      [18, 18],
    ]);
    expect(iconGuide(icon({ guide: 'badge' }), box).circles.map((c) => c.r)).toEqual([4, 6]);
    expect(iconGuide(icon({ guide: 'badge', gap: 0 }), box).circles).toHaveLength(1);
    expect(straightLines(icon({ guide: 'badge' }), box).xs).toEqual([]);
  });
  it('turns the triangle, its corners on the keyline circle', () => {
    expect(round(iconGuide(icon({ guide: 'triangle' }), box).xs)).toEqual([22, 7, 7]);
    expect(round(iconGuide(icon({ guide: 'triangle', turn: 'left' }), box).xs)).toEqual([2, 17, 17]);
    expect(round(iconGuide(icon({ guide: 'triangle', turn: 'up' }), box).ys)).toEqual([2, 17, 17]);
    expect(round(iconGuide(icon({ guide: 'triangle', turn: 'down' }), box).ys)).toEqual([22, 7, 7]);
  });
  it('snaps a stroke to the middle of its lane', () => {
    const { xs, ys } = layoutSnapLines([icon({ guide: 'lanes' })], box);
    expect(xs).toEqual(expect.arrayContaining([3, 12, 21]));
    expect(ys).toEqual(expect.arrayContaining([3, 12, 21]));
    expect(iconGuide(icon({ guide: 'lanes' }), box).boxes.map((b) => b.box)).toEqual([
      [2, 2, 20, 20],
      [4, 4, 16, 16],
    ]);
  });
  it('stays centred and square on a wide artboard, and draws real numbers at any size', () => {
    expect(iconGuide(icon({ guide: 'app' }), [0, 0, 48, 24]).boxes[0].box).toEqual([12, 0, 24, 24]);
    for (const guide of ['app', 'badge', 'triangle', 'lanes'] as const)
      for (const b of [box, [0, 0, 512, 512], [5, 5, 1, 1], [0, 0, 0, 0]] as Box[]) {
        const d = extraPath(icon({ guide, stroke: 40 }), b);
        expect(d).toMatch(/^M/);
        expect(d).not.toMatch(/NaN|Infinity/);
      }
  });
});

describe('half-pixel grid', () => {
  const half = (w: number, px = 1) => layoutPresets(w, w, px).find((p) => p.id === 'thin')?.grids[0];
  it('has a line in the middle of every pixel', () => {
    const { xs } = straightLines(half(24)!, [0.5, 0.5, 23, 23]);
    expect([xs[0], xs[1], xs.at(-1), xs.length]).toEqual([0.5, 1.5, 23.5, 24]);
  });
  it('is known as one, also when the artboard is drawn at another size', () => {
    expect(isHalfPixel(half(24)!)).toBe(true);
    expect(isHalfPixel(half(24, 0.5)!, 0.5)).toBe(true);
    expect(isHalfPixel({ ...half(24)!, inset: 2.5 })).toBe(true);
    expect(isHalfPixel({ ...half(24)!, inset: 1 })).toBe(false);
    expect(isHalfPixel(defaultLayout('grid', 24))).toBe(false);
  });
  it('is not offered where its lines would be too many, and stays on the half when copied to another size', () => {
    expect(half(512)).toBeUndefined();
    expect(scaleLayout([half(24)!], 2)).toEqual([half(24)]);
    expect(scaleLayout([icon({ guide: 'lanes' })], 2)[0]).toMatchObject({ stroke: 4 });
  });
});

describe('ready-made grids', () => {
  it('are in icon, logo and shape lists, sized to the artboard', () => {
    const all = layoutPresets(16, 16);
    expect(all.filter((p) => p.group === 'icon')).toHaveLength(8);
    expect(all.filter((p) => p.group === 'logo')).toHaveLength(3);
    expect(all.filter((p) => p.group === 'shape')).toHaveLength(4);
    const small = all.find((p) => p.id === 'small')!;
    expect(small.grids[0]).toMatchObject({ kind: 'grid', size: 1 });
    expect(small.grids[1]).toMatchObject({ kind: 'divide', inset: 1 });
  });
});

describe('grid circles', () => {
  it('stay round at any size: the arc is never wider than half its span, which would bulge', () => {
    for (const w of [16, 20, 24, 28, 32, 40, 48, 100, 512])
      for (const g of [defaultLayout('keyline', w), icon({ guide: 'app' }), icon({ guide: 'triangle' }), icon({ guide: 'badge' })])
        for (const m of extraPath(g, [0, 0, w, w]).matchAll(/a([\d.]+) [\d.]+ 0 1 0 (-?[\d.]+) 0/g))
          expect(Number(m[1])).toBeLessThan(Math.abs(Number(m[2])) / 2);
  });
});

describe('whole pixels on small artboards', () => {
  const edges = (w: number) => {
    const k = keylineShapes({ ...defaultLayout('keyline', w) } as Extract<LayoutGrid, { kind: 'keyline' }>, [0, 0, w, w]);
    return [k.c[0] - k.r, k.c[0] + k.r, ...k.boxes.flatMap(([x, y, bw, bh]) => [x, y, x + bw, y + bh])];
  };
  it('puts every keyline edge on a pixel, and leaves 24 as it is', () => {
    for (const w of [16, 18, 20, 24, 28, 32, 40, 48, 64]) for (const v of edges(w)) expect(Math.abs(v - Math.round(v))).toBeLessThan(0.01);
    expect(keylineSizes(24)).toEqual({ circle: 20, square: 18, short: 16, long: 20, corner: 2 });
    const k = keylineSizes(16);
    expect([k.circle, k.square, k.short, k.long].map((v) => (v * 16) / 24)).toEqual([14, 12, 10, 14]);
  });
  it('does the same for the badge, triangle tip and line guide', () => {
    for (const w of [16, 20, 32]) {
      const b = iconGuide({ ...defaultLayout('icon', w), guide: 'badge' } as Icon, [0, 0, w, w]).circles[0];
      expect(Number.isInteger(b.c[0] - b.r) && Number.isInteger(b.c[0] + b.r)).toBe(true);
      expect(Number.isInteger(Math.max(...iconGuide({ ...defaultLayout('icon', w), guide: 'triangle' } as Icon, [0, 0, w, w]).xs))).toBe(true);
      for (const x of iconGuide({ ...defaultLayout('icon', w), guide: 'lanes' } as Icon, [0, 0, w, w]).boxes) expect(x.box.every(Number.isInteger)).toBe(true);
    }
  });
  it('keeps the squares and edge space whole at any whole size', () => {
    for (const w of [16, 20, 24, 32, 40, 48, 64, 512])
      for (const id of ['normal', 'small'])
        for (const g of layoutPresets(w, w).find((p) => p.id === id)!.grids) {
          if (g.kind === 'grid') expect([Number.isInteger(g.size), w % g.size]).toEqual([true, 0]);
          expect(Number.isInteger(g.inset)).toBe(true);
        }
  });
});

describe('ready-made grids as one item', () => {
  const small = layoutPresets(16, 16).find((p) => p.id === 'small')!.grids;
  it('keeps its name when saved, two of the same staying two items', () => {
    const back = parseLayout(layoutValue([...small, ...small, defaultLayout('radial', 16)]));
    expect(gridItems(back).map((i) => [i.from, i.set, i.grids.length])).toEqual([
      [0, 'small', 2],
      [2, 'small', 2],
      [4, undefined, 1],
    ]);
  });
  it('reads grids saved before names as they were, old keylines too', () => {
    const [k] = parseLayout('keyline:circle=20,square=18,rects=1,corner=2,inset=0,color=#ff4d4d,op=0.5,dash=0,snap=1,w=1');
    expect(k).toMatchObject({ short: 16, long: 20 });
    expect(gridItems([k])).toEqual([{ from: 0, set: undefined, grids: [k] }]);
    expect(gridItems(parseLayout('grid:size=2,set=nope'))[0].set).toBeUndefined();
    expect(gridItems(parseLayout('grid:size=2,join=1'))).toHaveLength(1);
  });
  it('is made again for another size when copied there, with its own look, unless it was changed', () => {
    const at24 = layoutPresets(24, 24)
      .find((p) => p.id === 'keylines')!
      .grids.map((g) => ({ ...g, color: '#00ff00', off: true }));
    expect(scaleLayout(at24, 16 / 24, 16)).toEqual(
      layoutPresets(16, 16)
        .find((p) => p.id === 'keylines')!
        .grids.map((g) => ({ ...g, color: '#00ff00', off: true })),
    );
    const mine = [{ ...at24[0], circle: 12 } as LayoutGrid];
    expect(scaleLayout(mine, 16 / 24, 16)[0]).toMatchObject({ circle: 12, square: 18 });
  });
  it('marks the best one for the size', () => {
    expect([16, 20, 24, 48, 512].map((w) => bestPreset(w, w))).toEqual(['small', 'small', 'normal', 'normal', 'app']);
    expect(bestPreset(100, 24)).toBeNull();
    expect(bestPreset(0, 0)).toBeNull();
  });
});
