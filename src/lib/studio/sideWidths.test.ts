import { describe, expect, it } from 'vitest';
import { rotateNodes } from './edit';
import { exportSvg } from './share';
import { sideBand, SIDE_WIDTHS_ATTR } from './sideWidths';
import { setSides, setSideWidths, setWholeWidth, sidesOf, widthsOf } from './sides';
import { attr, parseSvg } from './svgDoc';

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${body}</svg>`;
const rect = svg('<rect x="4" y="4" width="16" height="10" />');
const first = (s: string) => parseSvg(s).shapes[0];
const id = first(rect).id;
const box = (d: string) => {
  const v = d.match(/-?[\d.]+/g)!.map(Number);
  const xs = v.filter((_, i) => i % 2 === 0);
  const ys = v.filter((_, i) => i % 2);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((n) => Math.round(n * 100) / 100);
};

describe('a stroke width for each side', () => {
  it('sets one side, and keeps the others', () => {
    const out = setSideWidths(rect, [id], { 0: 4 });
    expect(widthsOf(parseSvg(out), first(out))).toEqual([4, 2, 2, 2]);
    expect(attr(first(out), 'stroke-width')).toBe('4');
    expect(sidesOf(first(out))).toHaveLength(4);
  });

  it('is an ordinary stroke again when the drawn sides match', () => {
    const own = setSideWidths(rect, [id], { 0: 4 });
    const same = setSideWidths(own, [id], { 0: 2 });
    expect(same).not.toContain(SIDE_WIDTHS_ATTR);
    expect(attr(first(same), 'stroke-width')).toBe('2');
    const some = setSideWidths(rect, [id], { 0: 0 });
    expect(attr(first(some), 'data-mvs-sides')).toBe('right bottom left');
    const whole = setWholeWidth(own, [id], 3);
    expect(widthsOf(parseSvg(whole), first(whole))).toEqual([3, 3, 3, 3]);
  });

  it('turns sides off and on', () => {
    const own = setSideWidths(rect, [id], { 0: 4, 1: 1 });
    const off = setSides(own, [id], 'left', false);
    expect(widthsOf(parseSvg(off), first(off))).toEqual([4, 1, 2, 0]);
    const on = setSides(off, [id], 'left', true);
    expect(widthsOf(parseSvg(on), first(on))).toEqual([4, 1, 2, 4]);
  });

  it('draws the band inside, centred or outside', () => {
    const n = first(setSideWidths(rect, [id], { 0: 4, 1: 0 }));
    expect(box(sideBand(n, 4, undefined)!)).toEqual([3, 2, 20, 15]);
    expect(box(sideBand(n, 4, 'inside')!)).toEqual([4, 4, 20, 14]);
    expect(box(sideBand(n, 4, 'outside')!)).toEqual([2, 0, 20, 16]);
    // Scaled with its stroke.
    expect(box(sideBand(n, 8, 'outside')!)).toEqual([0, -4, 20, 18]);
  });

  it('exports as plain shapes, turned too', () => {
    const own = setSideWidths(rect, [id], { 0: 4 });
    const out = exportSvg(parseSvg(own));
    expect(out).not.toContain('data-mvs');
    expect(out).toContain('fill="currentColor"');
    const turned = rotateNodes(own, [id], 90 / 2);
    const n = first(turned);
    expect(n.tag).toBe('path');
    expect(widthsOf(parseSvg(turned), n)).toEqual([4, 2, 2, 2]);
    expect(sideBand(n, 4, undefined)).toBeTruthy();
    const back = rotateNodes(turned, [n.id], -45);
    expect(widthsOf(parseSvg(back), first(back))).toEqual([4, 2, 2, 2]);
  });
});
