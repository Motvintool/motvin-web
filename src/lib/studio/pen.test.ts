import { describe, expect, it } from 'vitest';
import { addPath, appendPoint, closePath, dropLonePath, penBend } from './edit';
import { attr, parseSvg } from './svgDoc';

const d = (source: string) => attr(parseSvg(source).shapes[0], 'd');

describe('pen curves (click and drag, like Figma)', () => {
  const start = addPath('<svg viewBox="0 0 24 24"></svg>', [3, 14]);
  const id = start.select![0];

  it('a click adds a straight piece', () => {
    expect(d(appendPoint(start.source, id, [12, 10]))).toBe('M3 14 12 10');
  });

  it('dragging out from the new point bends the piece arriving at it (mirrored handle)', () => {
    const two = appendPoint(start.source, id, [12, 10]);
    expect(d(penBend(two, id, [16, 10]))).toBe('M3 14C3 14 8 10 12 10');
  });

  it('the next piece leaves along the drag', () => {
    const two = penBend(appendPoint(start.source, id, [12, 10]), id, [16, 10]);
    expect(d(appendPoint(two, id, [21, 14], [16, 10]))).toBe('M3 14C3 14 8 10 12 10 16 10 21 14 21 14');
  });

  it('dragging the first point changes nothing yet (its handle waits for the next piece)', () => {
    expect(penBend(start.source, id, [5, 12])).toBe(start.source);
  });
});

describe('pen leaves no lone points behind (like Figma)', () => {
  const base = '<svg viewBox="0 0 24 24"><path d="M2 2 8 2 8 8Z" /></svg>';
  it('a path of one click goes when the pen moves on', () => {
    const one = addPath(base, [12, 12]);
    const next = dropLonePath(one.source, one.select![0]);
    expect(parseSvg(next!).shapes.map((n) => attr(n, 'd'))).toEqual(['M2 2 8 2 8 8Z']);
  });
  it('a drawn path stays, open or closed', () => {
    const one = addPath(base, [12, 12]);
    const id = one.select![0];
    const two = appendPoint(one.source, id, [20, 12]);
    expect(dropLonePath(two, id)).toBeNull();
    expect(dropLonePath(closePath(appendPoint(two, id, [20, 20]), id), id)).toBeNull();
    expect(dropLonePath(base, parseSvg(base).shapes[0].id)).toBeNull();
  });
});
