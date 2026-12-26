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
  it('take the gradients they use only when asked (exports), not on an in-app copy', () => {
    const src = setGradient(
      '<svg viewBox="0 0 100 100" fill="currentColor"><rect x="10" y="10" width="40" height="40" /><circle cx="70" cy="70" r="10" /></svg>',
      [1],
      {
        ...DEFAULT_GRADIENT,
        kind: 'diamond',
      },
    );
    expect(shapesToSvg(src, [1])).not.toContain('<pattern');
    const out = shapesToSvg(src, [1], { paints: true })!;
    expect(out).toContain('<pattern');
    expect(out).toContain('-q0');
    expect(shapesToSvg(src, [2], { paints: true })).not.toContain('<pattern');
  });
});
