import { describe, expect, it } from 'vitest';
import { parseTransform, transformPathData } from './transform';
import { toAndroidVector } from './share';

describe('transforms', () => {
  it('reads translate, scale and rotate about a point', () => {
    expect(parseTransform('translate(2 3)')).toEqual([1, 0, 0, 1, 2, 3]);
    expect(transformPathData('M0 0L10 0', parseTransform('translate(2 3) scale(2)'))).toBe('M2 3L22 3');
    expect(transformPathData('M12 2L12 6', parseTransform('rotate(90 12 12)'))).toBe('M22 12L18 12');
  });
});

describe('Android export with transforms', () => {
  it('builds group and shape transforms into the points, and scales the stroke', () => {
    const xml = toAndroidVector(
      '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><g transform="translate(4 0)"><path d="M0 2H8" transform="scale(2)"/></g></svg>',
    );
    expect(xml).toContain('android:pathData="M4 4L20 4"');
    expect(xml).toContain('android:strokeWidth="4"');
    expect(xml).not.toContain('Flatten');
  });
  it('moves a viewBox that starts away from 0, 0', () => {
    const xml = toAndroidVector('<svg viewBox="2 2 20 20" fill="black"><path d="M2 2H12V12Z"/></svg>');
    expect(xml).toContain('android:pathData="M0 0L10 0L10 10Z"');
  });
});
