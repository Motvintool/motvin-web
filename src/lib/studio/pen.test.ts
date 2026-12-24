import { describe, expect, it } from 'vitest';
import { addPath, appendPoint, penBend } from './edit';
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
