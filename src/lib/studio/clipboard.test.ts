import { describe, expect, it } from 'vitest';
import { pasteShapes, shapesToSvg } from './clipboard';
import { DEFAULT_GRADIENT, setGradient } from './logo';
import { selectionBounds } from './edit';
import { parseSvg } from './svgDoc';

// Two free canvas layers: their viewBoxes are in canvas pixels, at different places and sizes.
const layerA = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="100 50 40 40"><circle cx="120" cy="70" r="20" /></svg>';
const layerB =
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="500 400 300 200"><rect x="500" y="400" width="300" height="200" /></svg>';

describe('pasting on the canvas', () => {
  it('keeps a canvas copy at its own size and place', () => {
    const out = pasteShapes(layerB, layerA, { canvas: true })!;
    const box = selectionBounds(parseSvg(out.source), out.select!);
    expect(box).toEqual([100, 50, 140, 90]);
  });

  it('fits it into an artboard as before', () => {
    const out = pasteShapes(layerB, layerA)!;
    const box = selectionBounds(parseSvg(out.source), out.select!)!;
    expect(box[3] - box[1]).toBeCloseTo(200);
  });
});

describe('picked shapes leaving the app', () => {
  it('take the gradients they use, and only those', () => {
    const src = setGradient(
      '<svg viewBox="0 0 100 100" fill="currentColor"><rect x="10" y="10" width="40" height="40" /><circle cx="70" cy="70" r="10" /></svg>',
      [1],
      {
        ...DEFAULT_GRADIENT,
        kind: 'diamond',
      },
    );
    const out = shapesToSvg(src, [1])!;
    expect(out).toContain('<pattern');
    expect(out).toContain('-q0');
    expect(shapesToSvg(src, [2])).not.toContain('<pattern');
  });
});

describe('what a shape is drawn with', () => {
  const board = (body: string, size = 100) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>`;
  const grad = (id: string, colour: string) => `<linearGradient id="${id}"><stop offset="0" stop-color="${colour}"/></linearGradient>`;
  const from = board(`<defs>${grad('a', '#f00')}</defs><rect id="r" x="10" y="10" width="20" height="20" fill="url(#a)" />`);
  const pick = (src: string) => parseSvg(src).shapes.map((s) => s.id);

  it('goes along to another artboard, under a new id when that one is taken', () => {
    const plain = pasteShapes(board(''), shapesToSvg(from, pick(from))!)!.source;
    expect(plain).toContain('fill="url(#a)"');
    expect(plain).toContain('stop-color="#f00"');
    const busy = board(`<defs>${grad('a', '#00f')}</defs><circle r="5" fill="url(#a)" />`);
    const out = pasteShapes(busy, shapesToSvg(from, pick(from))!)!;
    expect(out.source).toContain('<rect id="r" x="10" y="10" width="20" height="20" fill="url(#a-2)"');
    expect(out.source).toContain('<linearGradient id="a-2"><stop offset="0" stop-color="#f00"/>');
    expect(out.select!.map((id) => parseSvg(out.source).nodes[id].tag)).toEqual(['rect']);
  });

  it('is shared when pasted back where it came from', () => {
    const out = pasteShapes(from, shapesToSvg(from, pick(from))!)!.source;
    expect(out.match(/<linearGradient/g)).toHaveLength(1);
  });

  it('is sized with it', () => {
    const user = board(
      `<defs><linearGradient id="u" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="0"><stop offset="0" stop-color="#f00"/></linearGradient></defs><rect width="100" height="100" fill="url(#u)" />`,
    );
    const out = pasteShapes(board('', 200), shapesToSvg(user, pick(user))!)!.source;
    // In the shape's own box now, so it follows it.
    expect(out).not.toContain('userSpaceOnUse');
    expect(out).toContain('gradientTransform="matrix(0.01 0 0 0.01 0 0)"');
    expect(selectionBounds(parseSvg(out), pick(out))).toEqual([0, 0, 200, 200]);
  });

  it('brings a clip as a mask group', () => {
    const cut = board(
      `<defs><clipPath id="c"><circle cx="50" cy="50" r="20"/></clipPath></defs><g clip-path="url(#c)"><rect width="50" height="50"/><rect x="50" width="50" height="50"/></g>`,
    );
    const out = pasteShapes(board('', 200), shapesToSvg(cut, pick(cut))!)!.source;
    const d = parseSvg(out);
    const mask = d.shapes.find((s) => s.attrs.some((a) => a.name === 'data-mvs-masker'))!;
    expect(selectionBounds(d, [mask.id])!.map(Math.round)).toEqual([60, 60, 140, 140]);
    expect(out.match(/<clipPath/g)).toHaveLength(1);
  });
});
