import { describe, expect, it } from 'vitest';
import { loadPaper } from './boolean';
import { constructionCircle, curvatureComb, enclosingCircle, inscribedCircle } from './construct';
import { iconFont } from './iconFont';
import { alignPoints } from './points';
import { exportSvg } from './share';
import { shapeHandles } from './shapes';
import { parseSvg } from './svgDoc';

const svg = (body: string, vb = '0 0 100 100') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>`;

describe('construction circles', () => {
  it('finds the smallest circle round points', () => {
    const c = enclosingCircle([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [5, 5],
    ])!;
    expect(c.cx).toBeCloseTo(5, 6);
    expect(c.cy).toBeCloseTo(5, 6);
    expect(c.r).toBeCloseTo(Math.SQRT2 * 5, 6);
  });
  it('finds the biggest circle inside a box', () => {
    const c = inscribedCircle(
      [0, 0, 40, 20],
      ([x, y]) => x >= 0 && x <= 40 && y >= 0 && y <= 20,
      ([x, y]) => Math.min(x, 40 - x, y, 20 - y),
    )!;
    expect(c.r).toBeCloseTo(10, 2);
    expect(c.cy).toBeCloseTo(10, 2);
    expect(c.cx).toBeCloseTo(20, 1);
  });
  it('adds a named outline circle round or inside the picked shapes', async () => {
    const src = svg('<rect x="10" y="20" width="60" height="40" fill="#000"/>');
    const rect = parseSvg(src).shapes[0].id;
    const around = await constructionCircle(src, [rect], 'around');
    const a = parseSvg(around.source).shapes.find((n) => n.tag === 'circle')!;
    const num = (n: typeof a, k: string) => Number(n.attrs.find((x) => x.name === k)?.value);
    expect(num(a, 'cx')).toBeCloseTo(40, 1);
    expect(num(a, 'cy')).toBeCloseTo(40, 1);
    expect(num(a, 'r')).toBeCloseTo(Math.hypot(30, 20), 1);
    expect(around.source).toContain('data-name="Circle around"');
    expect(around.source).toContain('fill="none"');
    const inside = await constructionCircle(src, [rect], 'inside');
    const b = parseSvg(inside.source).shapes.find((n) => n.tag === 'circle')!;
    expect(num(b, 'r')).toBeCloseTo(20, 0);
    // Guides stay out of exports (the canvas can still draw them).
    expect(exportSvg(parseSvg(inside.source))).not.toContain('<circle');
    expect(exportSvg(parseSvg(inside.source))).toContain('<rect');
    expect(exportSvg(parseSvg(inside.source), { guides: true })).toContain('<circle');
  });
});

describe('curvature comb', () => {
  it('draws even teeth on a circle and none on a straight line', async () => {
    const paper = await loadPaper();
    const round = curvatureComb(paper, ['M50 10A40 40 0 1 1 49.99 10Z'], 10);
    expect(round.teeth.length).toBeGreaterThan(0);
    expect(curvatureComb(paper, ['M0 0L100 0'], 10).teeth).toBe('');
  });
});

describe('align picked points', () => {
  it('lines points up and keeps their handles with them', () => {
    const src = svg('<path d="M10 10C20 0 30 0 40 20L70 30"/>');
    const id = parseSvg(src).shapes[0].id;
    const out = alignPoints(
      src,
      [
        { id, key: '0:end' },
        { id, key: '1:end' },
        { id, key: '2:end' },
      ],
      'top',
    );
    const hs = shapeHandles(parseSvg(out).nodes[id]);
    const y = (k: string) => hs.find((h) => h.key === k)!.at[1];
    expect(y('0:end')).toBeCloseTo(10, 6);
    expect(y('1:end')).toBeCloseTo(10, 6);
    expect(y('2:end')).toBeCloseTo(10, 6);
    // The handle before point 1 moved up with it (by 10).
    expect(y('1:c2')).toBeCloseTo(-10, 6);
  });
});

describe('icon font', () => {
  it('makes one glyph per icon in the Private Use Area, outlining strokes', async () => {
    const out = await iconFont(
      [
        { name: 'Home', source: svg('<path d="M3 10L12 3L21 10V21H3Z"/>', '0 0 24 24') },
        { name: 'Line', source: svg('<path d="M4 12H20" fill="none" stroke="#000" stroke-width="2"/>', '0 0 24 24') },
        { name: 'Empty', source: svg('<path d="M4 12H20" fill="none"/>', '0 0 24 24') },
      ],
      'My Icons',
    );
    expect(out?.glyphs).toEqual([
      { name: 'home', code: 0xe000 },
      { name: 'line', code: 0xe001 },
    ]);
    expect(out?.filename).toBe('my-icons-font.zip');
  });
});

describe('fully rounded corner', () => {
  it('still reads as a round (its dot stays) when both lines are used up', async () => {
    const { roundPoint, roundedCorner, maxCornerRadius } = await import('./points');
    const square = 'M0 0L10 0L10 10L0 10Z';
    const max = maxCornerRadius(square, 1);
    const full = roundPoint(square, 1, max)!;
    const k = (await import('./pathData')).parsePath(full).findIndex((s) => s.cmd === 'C');
    const r = roundedCorner(full, k)!;
    expect(r).not.toBeNull();
    expect(r.r).toBeCloseTo(max, 3);
    expect(roundPoint(r.sharp, r.corner, 2)).not.toBeNull();
    // A free curve is not a round.
    expect(roundedCorner('M0 0C3 0 10 4 10 10L0 10Z', 1)).toBeNull();
  });
});
