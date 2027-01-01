import { describe, expect, it } from 'vitest';
import { BOX_ATTR, localBox, rotateNodes, rotOf, ROT_ATTR, selectionBounds } from './edit';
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

describe('turning on from a right angle', () => {
  const turn = (svg: string, ...steps: number[]) => steps.reduce((s, d) => rotateNodes(s, [parseSvg(s).shapes[0].id], d), svg);
  const wrap = (shape: string) => `<svg viewBox="0 0 512 512">${shape}</svg>`;
  it.each([
    ['a rectangle', '<rect x="10" y="10" width="99" height="44" rx="4"/>'],
    ['its own corners', '<rect x="10" y="10" width="99" height="44" rx="4" data-mvs-corners="0 4 8 12"/>'],
    ['an ellipse', '<ellipse cx="60" cy="40" rx="50" ry="22"/>'],
    ['a small circle', '<ellipse cx="8" cy="8" rx="3" ry="3"/>'],
  ])('keeps the angle and size of %s, and comes back whole', (_, shape) => {
    for (const first of [90, -90, 180]) {
      const out = turn(wrap(shape), first, 15);
      const doc = parseSvg(out);
      const box = localBox(doc, doc.shapes[0].id)!;
      const straight = selectionBounds(parseSvg(wrap(shape)), [parseSvg(wrap(shape)).shapes[0].id])!;
      expect(rotOf(doc.shapes[0])).toBeCloseTo(first === 180 ? -165 : first + 15, 3);
      expect(box.w).toBeCloseTo(straight[2] - straight[0], 1);
      expect(box.h).toBeCloseTo(straight[3] - straight[1], 1);
      const back = parseSvg(turn(out, -15, -first)).shapes[0];
      const start = parseSvg(wrap(shape)).shapes[0];
      expect(back.tag).toBe(start.tag);
      for (const k of ['width', 'height', 'rx', 'ry', 'data-mvs-corners'])
        if (attr(start, k)) expect((attr(back, k) ?? '').split(/[ ,]+/).map(Number)).toEqual(attr(start, k)!.split(' ').map(Number));
    }
  });

  it('leaves an oval reshaped while turned as a path', () => {
    const out = turn(wrap('<ellipse cx="60" cy="40" rx="50" ry="22"/>'), 90);
    const kept = out.replace(
      /<ellipse[^>]*>/,
      '<path d="M38 40C38 80 47.85 90 60 90 72.15 90 82 67.614 82 40 82 12.386 72.15-10 60-10 47.85-10 38 12.386 38 40Z" data-mvs-rot="90" data-mvs-box="ellipse 100 44"/>',
    );
    expect(parseSvg(turn(kept, -90)).shapes[0].tag).toBe('path');
  });
});
