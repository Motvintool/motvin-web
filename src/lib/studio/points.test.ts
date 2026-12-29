import { describe, expect, it } from 'vitest';
import { parseSvg } from './svgDoc';
import { parsePath } from './pathData';
import {
  canRound,
  continueFrom,
  cornerWidget,
  roundedCorner,
  roundedCorners,
  isSmoothPoint,
  joinEnds,
  maxCornerRadius,
  openEnds,
  roundPoint,
  setPointSmooth,
  transformPointsIn,
} from './points';

describe('setPointSmooth', () => {
  it('makes a corner smooth, with handles in line with its neighbours', () => {
    const d = setPointSmooth('M2 12 L12 4 L22 12', 1, true)!;
    expect(d).toContain('C');
    expect(isSmoothPoint(d, 1)).toBe(true);
    // Handles level with the point: the neighbours are level, so the tangent is flat.
    expect(d).toMatch(/12 4/);
  });

  it('makes a smooth point sharp again, back to straight lines', () => {
    const smooth = setPointSmooth('M2 12 L12 4 L22 12', 1, true)!;
    const sharp = setPointSmooth(smooth, 1, false)!;
    expect(isSmoothPoint(sharp, 1)).toBe(false);
    expect(sharp).not.toContain('C');
  });

  it('smooths a loop corner and its start point', () => {
    const box = 'M2 2 H10 V10 H2 Z';
    const corner = setPointSmooth(box, 2, true)!;
    expect(isSmoothPoint(corner, 2)).toBe(true);
    const start = setPointSmooth(box, 0, true)!;
    expect(isSmoothPoint(start, 0)).toBe(true);
    expect(start.endsWith('Z') || start.endsWith('z')).toBe(true);
  });
});

describe('joinEnds', () => {
  const wrap = (body: string) => `<svg viewBox="0 0 24 24">${body}</svg>`;
  it('closes a line whose two ends are picked', () => {
    const out = joinEnds(wrap('<path d="M2 2 L10 2 L10 10" />'), { id: 1, key: '0:end' }, { id: 1, key: '2:end' })!;
    expect(out.source).toMatch(/d="M2 2 10 2 10 10Z"/i);
  });

  it('joins two lines of two paths into one', () => {
    const out = joinEnds(wrap('<path d="M2 2 L8 2" /><path d="M12 2 L20 2" />'), { id: 1, key: '1:end' }, { id: 2, key: '0:end' })!;
    expect(out.source.match(/<path/g)).toHaveLength(1);
    expect(out.source).toMatch(/d="M2 2 8 2 12 2 20 2"/);
    expect(out.select).toEqual([1]);
  });

  it('turns a line round when its start is picked first', () => {
    const out = joinEnds(wrap('<path d="M8 2 L2 2 M12 2 L20 2" />'), { id: 1, key: '0:end' }, { id: 1, key: '2:end' })!;
    expect(out.source).toMatch(/d="M2 2 8 2 12 2 20 2"/);
  });

  it('refuses points that are not ends', () => {
    expect(joinEnds(wrap('<path d="M2 2 L8 2 L8 8" />'), { id: 1, key: '1:end' }, { id: 1, key: '2:end' })).toBeNull();
  });
});

describe('roundPoint', () => {
  it('rounds a square corner with a quarter circle', () => {
    const d = roundPoint('M2 2 L10 2 L10 10', 1, 3)!;
    expect(d).toMatch(/^M2 2 7 2C8\.657 2 10 3\.343 10 5L10 10$/);
  });

  it('rounds a loop at its start point', () => {
    const d = roundPoint('M2 2 H10 V10 H2 Z', 0, 2)!;
    expect(d.startsWith('M4 2')).toBe(true);
    expect(d).toContain('C');
    expect(/z$/i.test(d)).toBe(true);
  });

  it('fits the radius on short lines and refuses line ends', () => {
    expect(maxCornerRadius('M8 2 L10 2 L10 10', 1)).toBeCloseTo(2);
    expect(roundPoint('M2 2 L10 2', 1, 2)).toBeNull();
  });
});

describe('transformPointsIn', () => {
  it('turns picked points and their handles', () => {
    const src = '<svg viewBox="0 0 24 24"><path d="M2 2 L10 2 L10 10" /></svg>';
    const out = transformPointsIn(
      src,
      [
        { id: 1, key: '1:end' },
        { id: 1, key: '2:end' },
      ],
      ([x, y]) => [x * 2, y],
    );
    expect(out).toContain('d="M2 2 20 2 20 10"');
  });
});

describe('pen carrying on', () => {
  const src = '<svg viewBox="0 0 24 24"><path d="M2 2 L8 2 M12 12 L20 12" /></svg>';
  it('lists the loose ends', () => {
    expect(openEnds(parseSvg(src)).map((e) => e.key)).toEqual(['0:end', '1:end', '2:end', '3:end']);
  });
  it('puts the clicked line last, turned round from its start', () => {
    expect(continueFrom(src, { id: 1, key: '0:end' })).toContain('d="M12 12 20 12M8 2 2 2"');
  });
});

describe('cornerWidget', () => {
  it('points into a square corner, and its distance is r·√2', () => {
    const w = cornerWidget('M0 0L10 0L10 10L0 10Z', 1)!;
    expect(w.at).toEqual([10, 0]);
    expect(w.dir[0]).toBeCloseTo(-Math.SQRT1_2);
    expect(w.dir[1]).toBeCloseTo(Math.SQRT1_2);
    expect(w.perRadius).toBeCloseTo(Math.SQRT2);
    expect(w.max).toBeCloseTo(10);
  });
  it('is null on a curve point', () => {
    expect(cornerWidget('M0 0C5 5 5 5 10 0', 1)).toBeNull();
  });
});

describe('roundedCorner', () => {
  const square = 'M0 0L10 0L10 10L0 10Z';
  it('finds a round from either end and makes it sharp again', () => {
    const round = roundPoint(square, 1, 4)!;
    for (const i of [1, 2]) {
      const c = roundedCorner(round, i)!;
      expect(c.r).toBeCloseTo(4);
      const pts = parsePath(c.sharp)
        .filter((s) => s.end)
        .map((s) => s.end);
      expect(pts).toContainEqual([10, 0]);
      expect(parsePath(c.sharp)[c.corner].end).toEqual([10, 0]);
      expect(parsePath(c.sharp).some((s) => s.cmd === 'C')).toBe(false);
    }
  });
  it('works on the loop start corner', () => {
    const round = roundPoint(square, 0, 3)!;
    const ends = parsePath(round).map((s, i) => [i, s.cmd] as const);
    const curveIdx = ends.find(([, c]) => c === 'C')![0];
    const c = roundedCorner(round, curveIdx)!;
    expect(c.r).toBeCloseTo(3);
    expect(parsePath(c.sharp)[c.corner].end).toEqual([0, 0]);
  });
  it('is null on a sharp corner', () => {
    expect(roundedCorner(square, 1)).toBeNull();
  });
});

describe('roundedCorner on a small icon', () => {
  it('still finds the round when its numbers are cut to 2 decimals', () => {
    const round = roundPoint('M2.76 5.51L16.7 5.51L16.7 18.14L2.76 18.14Z', 1, 4.9)!.replace(/-?\d+\.\d+/g, (n) => String(Number(Number(n).toFixed(2))));
    const c = roundedCorner(round, 2);
    expect(c).not.toBeNull();
    expect(c!.r).toBeCloseTo(4.9, 1);
  });
});

describe('roundedCorners', () => {
  // The same as asking roundedCorner about every curve, one by one.
  const oneByOne = (d: string) =>
    parsePath(d)
      .map((s, k) => (s.cmd === 'C' ? { index: k, rounded: roundedCorner(d, k) } : null))
      .filter((c): c is { index: number; rounded: NonNullable<ReturnType<typeof roundedCorner>> } => !!c?.rounded);
  const square = 'M0 0L10 0L10 10L0 10Z';
  const cases = [
    square,
    roundPoint(square, 1, 4)!,
    roundPoint(roundPoint(square, 0, 3)!, 3, 2)!,
    roundPoint(roundPoint(roundPoint(roundPoint(square, 3, 2)!, 2, 2)!, 1, 2)!, 0, 2)!,
    // Two loops, one rounded, and an open line rounded in the middle.
    `${roundPoint(square, 2, 3)!} M20 0L30 0L30 10Z`,
    roundPoint('M0 0L10 0L10 10', 1, 3)!,
    // Free curves (a traced shape): none are rounds.
    'M0 0C3 -2 7 -2 10 0C12 4 12 6 10 10C7 12 3 12 0 10C-2 6 -2 4 0 0Z',
  ];
  it('finds what roundedCorner finds, curve by curve', () => {
    for (const d of cases) expect(roundedCorners(d)).toEqual(oneByOne(d));
    expect(roundedCorners(cases[3])).toHaveLength(4);
    expect(roundedCorners(cases[6])).toHaveLength(0);
  });
  // Many loops, each tried on its own: rounds in later loops, relative commands, and curves between lines that aren't rounds.
  const loops = (n: number, roundEvery = 3) =>
    Array.from({ length: n }, (_, i) => {
      const x = (i % 20) * 30;
      const y = Math.floor(i / 20) * 30;
      if (i % roundEvery === 0) return roundPoint(`M${x} ${y}L${x + 10} ${y}L${x + 10} ${y + 10}L${x} ${y + 10}Z`, 1 + (i % 4), 3)!;
      if (i % 3 === 1) return `M${x} ${y}l10 0c2 3 2 7 0 10l-10 0z`;
      return `M${x} ${y}L${x + 10} ${y}C${x + 13} ${y + 2} ${x + 12} ${y + 8} ${x + 10} ${y + 10}L${x} ${y + 10}Z`;
    }).join(' ');
  it('finds the same in a path of many loops', () => {
    const d = loops(40);
    expect(roundedCorners(d)).toEqual(oneByOne(d));
    expect(roundedCorners(d).length).toBeGreaterThan(5);
  });
  it('stays quick on a big traced shape (it runs on every frame of a point drag)', () => {
    const d = loops(900, 90);
    const t = performance.now();
    roundedCorners(d);
    expect(performance.now() - t).toBeLessThan(400);
  });

  it('knows which points can be rounded, the same for one loop of many', () => {
    const loops = 'M0 0L10 0L10 10L0 10ZM20 0L30 0C30 5 30 5 25 10C20 10 20 5 20 0ZM40 0L50 0L60 0';
    const doc = parseSvg(`<svg viewBox="0 0 24 24"><path d="${loops}"/></svg>`);
    const id = doc.shapes[0].id;
    for (let i = 0; i < 14; i++) expect(canRound(doc, [{ id, key: `${i}:end` }])).toBe(maxCornerRadius(loops, i) > 0);
  });
});
