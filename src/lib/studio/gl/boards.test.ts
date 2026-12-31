import { describe, expect, it } from 'vitest';
import { aheadFor, boardsOver, cardCanDraw, nearOf, onScreen, tolFor } from './boards';

describe('artboards drawn by the graphics card', () => {
  it('knows which are on screen, and where', () => {
    const view = { k: 2, x: 100, y: -50, w: 1000, h: 800, dpr: 2 };
    expect(onScreen({ x: 0, y: 0, w: 100, h: 200 }, view)).toEqual([100, -50, 300, 350]);
    expect(onScreen({ x: -200, y: 0, w: 100, h: 200 }, view)).toBeNull();
    expect(onScreen({ x: 450, y: 0, w: 100, h: 200 }, view)).toBeNull();
    expect(onScreen({ x: 0, y: 424, w: 100, h: 200 }, view)).toEqual([100, 798, 300, 1198]);
  });

  it('knows which lie over an earlier one, however they are placed', () => {
    const at = (x: number, y: number, w = 100) => ({ x, y, w, h: 100 });
    expect([...boardsOver([at(0, 0), at(200, 0), at(400, 0)])]).toEqual([]);
    // Side by side, touching: not over.
    expect([...boardsOver([at(0, 0), at(100, 0), at(0, 100)])]).toEqual([]);
    expect([...boardsOver([at(50, 50), at(0, 0)])]).toEqual([1]);
    expect([...boardsOver([at(0, 0), at(50, 50)])]).toEqual([1]);
    expect([...boardsOver([at(0, 0, 1000), at(900, 50), at(500, 0)])].sort()).toEqual([1, 2]);
    // Only over the ones that count.
    expect([...boardsOver([at(0, 0), at(50, 0), at(500, 0), at(550, 0)], (low) => low === 2)]).toEqual([3]);
  });

  it('curves are cut finer the closer it is, in steps', () => {
    expect(tolFor(1)).toBe(0.25);
    expect(tolFor(1.5)).toBe(0.25);
    expect(tolFor(0.5)).toBe(0.125);
    expect(tolFor(0)).toBeGreaterThan(0);
  });

  it('cuts small drawings well ahead of a zoom, big ones less', () => {
    expect(aheadFor(500)).toBeGreaterThan(aheadFor(20_000));
    expect(aheadFor(20_000)).toBeGreaterThan(aheadFor(400_000));
    expect(aheadFor(400_000)).toBeGreaterThan(1);
  });

  it('knows which part of a drawing shows, in its own units', () => {
    const view = { k: 10, x: -1000, y: -2000, w: 500, h: 400, dpr: 2 };
    // 100..150 × 200..240 of the page: twice that in a drawing with a viewBox twice its size.
    expect(nearOf({ x: 0, y: 0, w: 500, h: 500 }, [0, 0, 1000, 1000], view, 0)).toEqual([200, 400, 300, 480]);
    expect(nearOf({ x: 100, y: 200, w: 500, h: 500 }, [5, 5, 500, 500], view)).toEqual([-45, -35, 105, 85]);
  });

  it('leaves what the browser draws differently to the browser', () => {
    for (const el of ['<path d="M0 0"/><linearGradient/>', '<text>a</text>', '<image href=""/>']) expect(cardCanDraw(`<svg>${el}</svg>`)).toBe(true);
    for (const el of ['<use href="#a"/>', '<style>a{}</style>', '<path data-mvs-fill="x"/>']) expect(cardCanDraw(`<svg>${el}</svg>`)).toBe(false);
  });
});
