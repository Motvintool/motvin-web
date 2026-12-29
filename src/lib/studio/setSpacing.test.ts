import { expect, test } from 'vitest';
import { setPlaces, shiftVariants } from './setBox';
import { evenSpacing, measureLines, wallsOf } from './snap';
import { reflowSet } from './setSpacing';
import { flow, reorderShifts, respaceShifts, spacingOf } from './spacing';

const box = (x: number, y: number, w = 10, h = 10): [number, number, number, number] => [x, y, x + w, y + h];
const items = (...b: [number, number, number, number][]) => b.map((one, i) => ({ ids: [i], box: one }));

test('spacing two variants moves only the second; swapping them trades places', () => {
  const s = spacingOf(items(box(20, 20), box(20, 50)), 0.1)!;
  expect([s.axis, s.gap]).toEqual(['y', 20]);
  expect(respaceShifts(s, 5)).toEqual([
    [0, 0],
    [0, -15],
  ]);
  expect(reorderShifts(s, 0, 1)).toEqual([
    [0, 30],
    [0, -30],
  ]);
});

test('one taken out or copied: the rest close up with the same gap', () => {
  const s = spacingOf(items(box(0, 0), box(0, 20), box(0, 40)), 0.1)!;
  expect(
    flow(s, [
      [10, 10],
      [10, 10],
    ]),
  ).toEqual([
    [0, 0],
    [0, 20],
  ]);
  const g = spacingOf(items(box(0, 0), box(20, 0), box(0, 20), box(20, 20)), 0.1)!;
  expect(
    flow(
      g,
      Array.from({ length: 5 }, () => [10, 10] as [number, number]),
    )[4],
  ).toEqual([0, 40]);
});

test('⌥ distances: from a variant to each side of its set, or to the one beside it', () => {
  expect(measureLines([0, 0, 100, 200], [20, 20, 80, 60]).map((l) => l.size)).toEqual([20, 20, 20, 140]);
  expect(measureLines(box(0, 0), box(0, 30)).map((l) => l.size)).toEqual([20]);
});

test('in the middle of its set a variant snaps, and both sides are marked', () => {
  const at = evenSpacing([21, 20, 81, 60], wallsOf([0, 0, 100, 200]), 'x', 3);
  expect(at?.shift).toBe(-1);
  expect(at?.gaps.map((g) => g.size)).toEqual([20, 20]);
});

const variant = (key: string, y: number) =>
  `<g data-mvs-symbol="${key}" data-mvs-set="s" data-mvs-set-name="S" data-mvs-variant="P=${key}" data-mvs-set-box="0 0 50 80"><rect x="20" y="${y}" width="10" height="10"/></g>`;
const svg = (vb: string, w: number, h: number, inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}">${inner}</svg>`;

test('variants move on the canvas and in an artboard, and the set grows to hold them', () => {
  const loose = [
    { id: 'a', x: 20, y: 20, free: true, source: svg('20 20 10 10', 10, 10, variant('a', 20)) },
    { id: 'b', x: 20, y: 50, free: true, source: svg('20 50 10 10', 10, 10, variant('b', 50)) },
  ];
  const board = [{ id: 'f', x: 0, y: 0, source: svg('0 0 100 100', 200, 200, variant('a', 20) + variant('b', 50)) }];
  for (const [frames, dy] of [
    [loose, 40],
    [board, 80],
  ] as const) {
    const [s] = setPlaces([...frames]);
    const [out] = setPlaces(shiftVariants([...frames], s, new Map([['b', [0, dy]]])));
    expect(out.mains.map((m) => m.rect[1])).toEqual([20, 90]);
    expect(out.rect[3]).toBeGreaterThan(100);
    expect(out.rect[0]).toBe(0);
  }
});

test('marked variants copied or deleted: the others make room or close up', () => {
  const loose = ['a', 'b', 'c'].map((k, i) => ({
    id: k,
    x: 20,
    y: 20 + i * 30,
    free: true,
    source: svg(`20 ${20 + i * 30} 10 10`, 10, 10, variant(k, 20 + i * 30)),
  }));
  const board = [{ id: 'f', x: 0, y: 0, source: svg('0 0 200 200', 200, 200, variant('a', 20) + variant('b', 50) + variant('c', 80)) }];
  for (const frames of [loose, board]) {
    const [s] = setPlaces([...frames]);
    const sp = spacingOf(
      s.mains.map((m, i) => ({ ids: [i], box: m.page })),
      1,
    )!;
    let n = 0;
    const run = (kind: 'copy' | 'delete', keys: string[]) => setPlaces(reflowSet([...frames], s, sp, kind, keys, () => `n${n++}`))[0];
    const ys = (p: typeof s) => p.mains.map((m) => m.rect[1]).sort((a, b) => a - b);
    expect(ys(run('delete', ['a']))).toEqual([20, 50]);
    const more = run('copy', ['a', 'c']);
    expect(ys(more)).toEqual([20, 50, 80, 110, 140]);
    expect(new Set(more.mains.map((m) => JSON.stringify(m.values))).size).toBe(5);
    expect(more.mains.find((m) => m.key === 'b')!.rect[1]).toBe(80);
  }
});
