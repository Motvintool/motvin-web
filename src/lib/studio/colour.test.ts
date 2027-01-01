import { describe, expect, it } from 'vitest';
import { coloursIn, cssOf, fromParts, hexOfHsv, hsvOf, partsIn, typedHex, type ColourFormat } from './colour';

describe('the colour picker’s maths', () => {
  it('goes there and back in every format', () => {
    for (const hex of ['#000000', '#ffffff', '#ff0000', '#86efac', '#1d4ed8', '#7f7f7f', '#0a84ff']) {
      expect(hexOfHsv(hsvOf(hex))).toBe(hex);
      expect(hexOfHsv(fromParts('RGB', partsIn('RGB', hsvOf(hex))))).toBe(hex);
    }
    for (const f of ['RGB', 'HSL', 'HSB'] as ColourFormat[]) expect(hexOfHsv(fromParts(f, partsIn(f, hsvOf('#ff0000'))))).toBe('#ff0000');
    expect(partsIn('HSL', hsvOf('#1d4ed8'))).toEqual([224, 76, 48]);
    expect(cssOf('#ff0000', 0.5)).toBe('rgba(255, 0, 0, 0.5)');
  });

  it('reads short hex like Figma', () => {
    expect(typedHex('f')?.hex).toBe('#ffffff');
    expect(typedHex('ab')?.hex).toBe('#ababab');
    expect(typedHex('#f80')?.hex).toBe('#ff8800');
    expect(typedHex('ff000080')).toEqual({ hex: '#ff0000', alpha: 128 / 255 });
    expect(typedHex('red')).toBeNull();
  });

  it('lists the colours in use once each', () => {
    const src = '<path fill="#F00" stroke="#00ff00"/><stop stop-color="#0000ff"/><path fill="#ff0000" data-mvs-runs="0-2;color=#ffcc0080"/>';
    expect(coloursIn([src])).toEqual(['#ff0000', '#00ff00', '#0000ff', '#ffcc0080']);
  });
});
