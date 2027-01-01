import { describe, expect, it } from 'vitest';
import { inPixelUnits, linkedGradientsFilled, stylesAsAttributes } from './pixelUnits';

const archive80 =
  '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 24 24" color="#0F1116"><path d="M5 8h14M5 8a2 2 0 1 1 0-4h14a2 2 0 1 1 0 4M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8m-9 4h4" fill="none" stroke="#0F1116" stroke-width="0.8999999999999999" stroke-linecap="round" stroke-linejoin="round"/></svg>';

describe('inPixelUnits', () => {
  it('redraws a resized library icon in pixels: 80 × 80, stroke 3', () => {
    const out = inPixelUnits(archive80);
    expect(out).toContain('viewBox="0 0 80 80"');
    expect(out).toMatch(/stroke-width="3"/);
    // The drawing grew with it: the box's left edge 5 → 16.667.
    expect(out).toMatch(/M16\.66/);
  });
  it('leaves an icon already in pixels alone', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M5 8h14" stroke="#000" stroke-width="2"/></svg>';
    expect(inPixelUnits(svg)).toBe(svg);
  });
  it('fits a wide drawing shown in a square, centred, at the picked size (1024 × 768 at 55)', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="55" height="55" viewBox="0 0 1024 768" preserveAspectRatio="xMidYMid meet"><path d="M0 0H1024V768H0z" fill="none" stroke="#000" stroke-width="27.9"/></svg>';
    const out = inPixelUnits(svg);
    expect(out).toContain('viewBox="0 0 55 55"');
    // 27.9 units at 55/1024 is 1.5 px.
    expect(out).toMatch(/stroke-width="1\.49/);
    // The drawing is centred: its top is (55 − 41.25) / 2 down.
    expect(out).toMatch(/6\.87/);
  });
  it('moves style colours onto the elements, keeping a blend mode in the style', () => {
    const out = stylesAsAttributes(
      '<svg xmlns="http://www.w3.org/2000/svg"><circle r="2" fill="#000" style="fill:url(#g);stroke:#333;mix-blend-mode:multiply"/></svg>',
    );
    expect(out).toContain('fill="url(#g)"');
    expect(out).toContain('stroke="#333"');
    expect(out).toContain('style="mix-blend-mode:multiply"');
    expect(out).not.toContain('fill="#000"');
  });
  it('gives a linked gradient its own stops and the settings it borrows', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="a"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient><radialGradient id="b" href="#a" cx="5" cy="5" r="2"/></defs><circle r="2" fill="url(#b)"/></svg>';
    const out = linkedGradientsFilled(svg);
    expect(out).toMatch(
      /<radialGradient id="b" cx="5" cy="5" r="2"><stop offset="0" stop-color="#fff"\/><stop offset="1" stop-color="#000"\/><\/radialGradient>/,
    );
  });
});
