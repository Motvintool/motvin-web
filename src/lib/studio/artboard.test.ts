import { describe, expect, it } from 'vitest';
import { fitArtboard, iconSize, resizeArtboardPx } from './edit';
import { exportSvg } from './share';
import { parseSvg, viewBoxOf } from './svgDoc';

const src = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24"><rect x="4" y="6" width="10" height="8" /></svg>';

describe('artboards, like Figma frames', () => {
  it('a preset or orientation swap changes the frame, not the drawing', () => {
    const out = resizeArtboardPx(src, 96, 48);
    expect(iconSize(out)).toEqual({ w: 96, h: 48 });
    expect(viewBoxOf(parseSvg(out))).toEqual([0, 0, 48, 24]);
    expect(out).toContain('x="4"');
    expect(out).toContain('width="10"');
  });

  it('Resize to fit wraps the drawing and says how far the frame moved', () => {
    const fit = fitArtboard(src)!;
    expect(viewBoxOf(parseSvg(fit.source))).toEqual([0, 0, 10, 8]);
    expect(iconSize(fit.source)).toEqual({ w: 20, h: 16 });
    expect(fit.dx).toBe(8);
    expect(fit.dy).toBe(12);
    expect(fitArtboard('<svg viewBox="0 0 24 24"></svg>')).toBeNull();
  });

  it('the background and mask previews never reach the export', () => {
    const out = exportSvg(parseSvg(src.replace('<svg ', '<svg data-mvs-bg="#000000" data-mvs-mask="ios" ')));
    expect(out).not.toContain('data-mvs');
    expect(out).toContain('<rect');
  });

  it('Resize to fit keeps a thick outline whole', () => {
    const fit = fitArtboard(
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="10" height="10" /></svg>',
    )!;
    expect(viewBoxOf(parseSvg(fit.source))).toEqual([0, 0, 12, 12]);
    expect(fit.source).toContain('x="1"');
  });
});
