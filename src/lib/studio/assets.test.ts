import { describe, expect, it } from 'vitest';
import { assetName, DEFAULT_LOOK, defaultSuffix, exportRowsOf, exportRowsValue, lookSvg, pixelSize } from './assets';

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M4 4h16v16H4z" stroke="currentColor"/></svg>';

describe('export assets', () => {
  it('names files like Figma: scale suffix, pixel suffix, component names', () => {
    expect(assetName('Icon 1', { format: 'svg', size: '1x' })).toBe('icon-1.svg');
    expect(assetName('Icon 1', { format: 'png', size: '2x' })).toBe('icon-1@2x.png');
    expect(assetName('Icon 1', { format: 'webp', size: '64' })).toBe('icon-1-64.webp');
    expect(assetName('Icon 1', { format: 'ico', size: '1x' })).toBe('icon-1.ico');
    expect(assetName('Icon 1', { format: 'react', size: '1x' })).toMatch(/^Icon1\.jsx$/);
    expect(assetName('Icon 1', { format: 'android', size: '1x' })).toBe('ic_icon_1.xml');
  });

  it('sizes by scale or exact width', () => {
    expect(pixelSize(ICON, '3x')).toEqual({ w: 72, h: 72 });
    expect(pixelSize(ICON, '512')).toEqual({ w: 512, h: 512 });
  });

  it('works colour, padding and a background tile into the SVG', () => {
    const out = lookSvg(ICON, { ...DEFAULT_LOOK, color: '#e11', padding: 2, background: '#fff', shape: 'circle' });
    expect(out).toContain('viewBox="-2 -2 28 28"');
    expect(out).toContain('width="28"');
    expect(out).toContain('stroke="#e11"');
    expect(out).not.toContain('currentColor');
    expect(out).toMatch(/<svg[^>]*><circle cx="12" cy="12" r="14" fill="#fff"/);
    expect(lookSvg(ICON, { ...DEFAULT_LOOK, background: '#000' })).toContain('<rect x="0" y="0" width="24" height="24" rx="5.28" fill="#000"');
  });
});

describe('export suffix, like Figma', () => {
  it('uses the typed suffix, or the size when it is empty', () => {
    expect(assetName('Logo Mark', { format: 'png', size: '2x' })).toBe('logo-mark@2x.png');
    expect(assetName('Logo Mark', { format: 'png', size: '2x', suffix: '-retina' })).toBe('logo-mark-retina.png');
    expect(assetName('Logo Mark', { format: 'png', size: '2x', suffix: '  ' })).toBe('logo-mark@2x.png');
    expect(defaultSuffix({ format: 'png', size: '3x' })).toBe('@3x');
    expect(defaultSuffix({ format: 'svg', size: '1x' })).toBe('');
  });
});

describe('export settings kept on a layer', () => {
  it('round-trips rows, suffixes with spaces included', () => {
    const rows = [
      { format: 'png' as const, size: '2x', suffix: ' big one' },
      { format: 'svg' as const, size: '1x' },
    ];
    const v = exportRowsValue(rows)!;
    expect(exportRowsOf(v)).toEqual(rows);
    expect(exportRowsValue([])).toBeNull();
    expect(exportRowsOf('nope 2x;png')).toEqual([]);
  });
});
