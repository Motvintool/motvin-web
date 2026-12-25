import { describe, expect, it } from 'vitest';
import { parseSvg } from './svgDoc';
import { continueFrom, isSmoothPoint, joinEnds, maxCornerRadius, openEnds, roundPoint, setPointSmooth, transformPointsIn } from './points';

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
