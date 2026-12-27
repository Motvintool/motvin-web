import { describe, expect, it } from 'vitest';
import {
  bendSegment,
  crossings,
  cuttablePoints,
  cutAfter,
  cutSpot,
  tightPathBounds,
  eraseSegment,
  insertPointAt,
  insidePolygon,
  nearestOn,
  normalizePath,
  piecesOf,
  pixelFit,
  pointOn,
  writePath,
} from './vector';
import { parseSvg } from './svgDoc';

describe('vector edit tools', () => {
  it('reads every path command as M / L / C / Z', () => {
    const segs = normalizePath('M2 2h4v4q2 2 4 0t4 0a2 2 0 0 1 4 0s2 2 4 0z');
    expect(segs.map((s) => s.cmd).join('')).toMatch(/^MLLCCC+CZ$/);
    expect(segs.at(-2)!.end).toEqual([22, 6]);
  });
  it('bends a line so the curve passes through the pointer', () => {
    const segs = normalizePath('M0 0L12 0');
    const bent = bendSegment(segs, 1, 0.5, [6, 4]);
    expect(bent[1].cmd).toBe('C');
    const pc = piecesOf(bent)[0];
    const mid = pointOn(pc, 0.5);
    expect(mid[0]).toBeCloseTo(6, 5);
    expect(mid[1]).toBeCloseTo(4, 5);
    const off = nearestOn(pc, [3, 3]);
    expect(off.dist).toBeLessThan(1);
  });
  it('cuts a line in two at a spot', () => {
    const { segs, at } = insertPointAt(normalizePath('M0 0L10 0L10 10'), 1, 0.3);
    expect(writePath(cutAfter(segs, at))).toBe('M0 0 3 0M3 0 10 0 10 10');
  });
  it('cuts a closed loop open at a spot', () => {
    const { segs, at } = insertPointAt(normalizePath('M0 0H10V10H0Z'), 1, 0.5);
    expect(writePath(cutAfter(segs, at))).toBe('M5 0 10 0 10 10 0 10 0 0 5 0');
  });
  it('erases one segment of a line, and of a loop', () => {
    expect(writePath(eraseSegment(normalizePath('M0 0L10 0L10 10L0 10'), 2))).toBe('M0 0 10 0M10 10 0 10');
    expect(writePath(eraseSegment(normalizePath('M0 0H10V10H0Z'), 2))).toBe('M10 10 0 10 0 0 10 0');
    expect(writePath(eraseSegment(normalizePath('M0 0L10 0'), 1))).toBe('');
  });
  it('lasso tests points against a drawn loop', () => {
    const loop: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    expect(insidePolygon([5, 5], loop)).toBe(true);
    expect(insidePolygon([15, 5], loop)).toBe(false);
  });
  it('pixel-fits points, putting 1px-wide lines on half pixels', () => {
    const src =
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1"><path d="M2.3 3.8L20.1 3.9" /><circle cx="12.2" cy="11.7" r="4" stroke-width="2" /></svg>';
    const ids = parseSvg(src).shapes.map((n) => n.id);
    const out = pixelFit(src, ids);
    expect(out).toContain('d="M2.5 3.5 20.5 3.5"');
    expect(out).toContain('cx="12" cy="12"');
  });
});

describe('cutSpot', () => {
  const line = piecesOf(normalizePath('M12 4V20'))[0];
  it('lands on whole pixels along a straight line, and tells each side', () => {
    const c = cutSpot(line, [12.3, 9.4], 1);
    expect(c.at[1]).toBeCloseTo(9);
    expect(c.before).toBeCloseTo(5);
    expect(c.after).toBeCloseTo(11);
  });
  it('keeps the exact spot when free, and never cuts at an end', () => {
    expect(cutSpot(line, [12, 9.4], 1, true).at[1]).toBeCloseTo(9.4);
    expect(cutSpot(line, [12, 4.1], 1).at[1]).toBeCloseTo(5);
  });
});

describe('tightPathBounds', () => {
  it('measures a ring drawn with arcs at its real width', () => {
    expect(tightPathBounds('M18 4V14M18 14A2 2 0 1 1 18 18A2 2 0 1 1 18 14')).toEqual([16, 4, 20, 18]);
  });
  it('measures a curve where it turns, not at its handles', () => {
    expect(tightPathBounds('M0 0C0 10 10 10 10 0')).toEqual([0, 0, 10, 7.5]);
  });
});

describe('crossings (drag-cut)', () => {
  it('finds where a line crosses a straight piece and a curve', () => {
    const [line] = piecesOf(normalizePath('M2 12 L22 12'));
    expect(crossings(line, [12, 4], [12, 20])).toEqual([0.5]);
    expect(crossings(line, [12, 4], [12, 10])).toEqual([]);
    const [curve] = piecesOf(normalizePath('M2 12 C2 2 22 2 22 12'));
    const ts = crossings(curve, [2, 9], [22, 9]);
    expect(ts).toHaveLength(2);
    for (const t of ts) expect(pointOn(curve, t)[1]).toBeCloseTo(9, 1);
  });
});

describe('cuttablePoints', () => {
  it('gives every corner of a loop and the inner points of a line', () => {
    const house = normalizePath('M3 11 L12 3 L21 11 V21 H3 Z M3 11 H21');
    const pts = cuttablePoints(house).map((p) => p.at.join(','));
    expect(pts).toEqual(['3,11', '12,3', '21,11', '21,21', '3,21']);
    expect(cuttablePoints(normalizePath('M2 2 L10 2 L10 10')).map((p) => p.at.join(','))).toEqual(['10,2']);
  });

  it('opens a loop at a corner and splits a line at an inner point', () => {
    const box = normalizePath('M2 2 H10 V10 H2 Z');
    const corner = cuttablePoints(box).find((p) => p.at.join(',') === '10,10')!;
    const open = writePath(cutAfter(box, corner.index));
    expect(open.startsWith('M10 10')).toBe(true);
    expect(open).not.toContain('Z');
    const line = normalizePath('M2 2 L10 2 L10 10');
    expect(writePath(cutAfter(line, cuttablePoints(line)[0].index)).match(/M/g)).toHaveLength(2);
  });
});
