import { describe, expect, it } from 'vitest';
import { hugFree } from './edit';
import { parseSvg, viewBoxOf } from './svgDoc';

describe('free layers (outside every artboard)', () => {
  it('hug their drawing by the viewBox only: the shape keeps its canvas coordinates', () => {
    const src =
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="-40" y="10" width="8" height="6" fill="#000"/></svg>';
    const fit = hugFree(src)!;
    expect(fit.dx).toBe(-40);
    expect(fit.dy).toBe(10);
    const doc = parseSvg(fit.source);
    expect(viewBoxOf(doc)).toEqual([-40, 10, 8, 6]);
    expect(fit.source).toContain('x="-40"');
    expect(hugFree(fit.source)).toBeNull();
  });
});
