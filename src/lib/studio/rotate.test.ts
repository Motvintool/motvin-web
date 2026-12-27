import { describe, expect, it } from 'vitest';
import { BOX_ATTR, localBox, rotateNodes, rotOf, ROT_ATTR } from './edit';
import { attr, parseSvg } from './svgDoc';

const base =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="4" y="4" width="8" height="8" rx="2" fill="#f00" data-name="Rect 1" /></svg>';
const first = (src: string) => parseSvg(src).shapes[0];

describe('turning a rectangle, like Figma', () => {
  it('stays a rectangle with its own size and angle', () => {
    const out = rotateNodes(base, [first(base).id], 30);
    const n = first(out);
    expect(attr(n, BOX_ATTR)).toBe('rect 8 8 2');
    expect(rotOf(n)).toBe(30);
    expect(attr(n, 'data-name')).toBe('Rect 1');
    const lb = localBox(parseSvg(out), n.id)!;
    expect(lb.w).toBeCloseTo(8, 3);
    expect(lb.h).toBeCloseTo(8, 3);
    expect(lb.deg).toBe(30);
    expect(lb.center[0]).toBeCloseTo(8, 3);
    expect(lb.center[1]).toBeCloseTo(8, 3);
  });

  it('turning more adds up; back to 0° it is a plain rect again', () => {
    const a = rotateNodes(base, [first(base).id], 30);
    const b = rotateNodes(a, [first(a).id], 15);
    expect(rotOf(first(b))).toBe(45);
    const back = rotateNodes(b, [first(b).id], -45);
    const n = first(back);
    expect(n.tag).toBe('rect');
    expect(attr(n, ROT_ATTR)).toBeUndefined();
    expect(attr(n, BOX_ATTR)).toBeUndefined();
    expect(parseFloat(attr(n, 'width')!)).toBeCloseTo(8, 3);
    expect(parseFloat(attr(n, 'x')!)).toBeCloseTo(4, 3);
    expect(attr(n, 'fill')).toBe('#f00');
  });
});
