import { describe, expect, it } from 'vitest';
import { batchNames } from './rename';
import { scaleLooks } from './scaleTool';
import { setSelectionBox } from './edit';
import { attr, parseSvg } from './svgDoc';
import { addLive, parseLive, LIVE_ATTR } from './warp';

const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" stroke="currentColor" stroke-width="2">${inner}</svg>`;

describe('scale tool, like Figma (K)', () => {
  it('scales strokes (own or inherited), dashes and corners with the shape', () => {
    const src = svg(
      '<rect x="10" y="10" width="20" height="20" rx="4" data-mvs-corners="4 0 2 0" /><path d="M0 0L10 10" stroke-width="3" stroke-dasharray="2 1" />',
    );
    const doc = parseSvg(src);
    const [rect, path] = doc.shapes;
    const sized = setSelectionBox(src, [rect.id, path.id], { x: 0, y: 0, w: 60, h: 60 });
    const out = parseSvg(scaleLooks(sized, [rect.id, path.id], 2, [0, 0], [0, 0]));
    const [r2, p2] = out.shapes;
    expect(attr(r2, 'stroke-width')).toBe('4');
    expect(attr(r2, 'data-mvs-corners')).toBe('8 0 4 0');
    expect(attr(p2, 'stroke-width')).toBe('6');
    expect(attr(p2, 'stroke-dasharray')).toBe('4 2');
    // The parent's own width stays.
    expect(attr(out.root!, 'stroke-width')).toBe('2');
  });

  it('scales effects and text settings', () => {
    const src = svg('<rect x="10" y="10" width="20" height="20" fill="#f00" stroke="none" />');
    const id = parseSvg(src).shapes[0].id;
    const fx = addLive(src, [id], { kind: 'soft', dx: 0, dy: 2, r: 3, color: '#000000', opacity: 0.25 }).source;
    const out = scaleLooks(fx, [id], 2, [10, 10], [10, 10]);
    const list = parseLive(attr(parseSvg(out).shapes[0], LIVE_ATTR));
    expect(list[0]).toMatchObject({ dy: 4, r: 6 });
    const text = svg('<path d="M0 0L1 1" data-mvs-text="Hi" data-mvs-size="20" data-mvs-frame="10 10 40 0" data-mvs-ink="10 12" />');
    const t = parseSvg(scaleLooks(text, [parseSvg(text).shapes[0].id], 3, [10, 10], [5, 5])).shapes[0];
    expect(attr(t, 'data-mvs-size')).toBe('60');
    expect(attr(t, 'data-mvs-frame')).toBe('5 5 120 0');
    expect(attr(t, 'data-mvs-ink')).toBe('5 11');
  });
});

describe('rename layers, like Figma', () => {
  it('uses $& and counts with $n / $N, and matches and replaces', () => {
    expect(batchNames(['A', 'B', 'C'], { to: 'Icon $n', match: '', replace: '', start: 1 })).toEqual(['Icon 1', 'Icon 2', 'Icon 3']);
    expect(batchNames(['A', 'B'], { to: '$& / $N', match: '', replace: '', start: 0 })).toEqual(['A / 1', 'B / 0']);
    expect(batchNames(['Path 1', 'Path 2'], { to: '', match: 'Path', replace: 'Leaf', start: 1 })).toEqual(['Leaf 1', 'Leaf 2']);
  });
});
