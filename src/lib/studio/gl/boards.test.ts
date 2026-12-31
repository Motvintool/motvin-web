import { describe, expect, it } from 'vitest';
import { cardCanDraw, covers, partFor, tolFor } from './boards';

describe('big artboards drawn by the graphics card', () => {
  it('a small one is drawn whole; a zoomed in one only around what is on screen', () => {
    expect(partFor(500, 500, [-100, -100, 900, 700], 2)).toEqual([0, 0, 500, 500]);
    expect(partFor(8000, 8000, [3000, 3000, 4000, 3800], 2)).toEqual([2500, 2600, 4500, 4200]);
    expect(partFor(8000, 8000, [-200, 7500, 800, 8300], 2)).toEqual([0, 7100, 1300, 8000]);
    expect(partFor(500, 500, [2000, 0, 3000, 800], 2)).toBeNull();
  });

  it('a big part starts and ends on whole screen pixels', () => {
    for (const v of partFor(8000.3, 8000.3, [3000.37, 3000.41, 4000.13, 3800.77], 2)!) expect(v * 2).toBeCloseTo(Math.round(v * 2), 6);
  });

  it('knows when what is on screen left the part that is drawn', () => {
    const view = [3000, 3000, 4000, 3800] as [number, number, number, number];
    const part = partFor(8000, 8000, view, 2)!;
    expect(covers(part, 8000, 8000, view)).toBe(true);
    expect(covers(part, 8000, 8000, [3400, 3000, 4400, 3800])).toBe(true);
    expect(covers(part, 8000, 8000, [3600, 3000, 4600, 3800])).toBe(false);
    expect(covers([0, 0, 500, 500], 500, 500, [-900, -900, 900, 900])).toBe(true);
  });

  it('curves are cut finer the closer it is, in steps', () => {
    expect(tolFor(1)).toBe(0.25);
    expect(tolFor(1.5)).toBe(0.25);
    expect(tolFor(0.5)).toBe(0.125);
    expect(tolFor(0)).toBeGreaterThan(0);
  });

  it('leaves what the browser draws differently to the browser', () => {
    expect(cardCanDraw('<svg><path d="M0 0"/><linearGradient/></svg>')).toBe(true);
    for (const el of ['<text>a</text>', '<image href=""/>', '<use href="#a"/>', '<style>a{}</style>', '<path data-mvs-fill="x"/>'])
      expect(cardCanDraw(`<svg>${el}</svg>`)).toBe(false);
  });
});
