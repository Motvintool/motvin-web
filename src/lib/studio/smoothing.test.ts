import { describe, expect, it } from 'vitest';
import { rotateNodes } from './edit';
import { parsePath, pathBounds } from './pathData';
import { exportFromSource } from './share';
import { ARC_ATTR, arcPath, CORNERS_ATTR, RADIUS_ATTR, roundedPolygonPath, shapeToPathData, SMOOTH_ATTR, squirclePath } from './shapes';
import { DEFAULT_GRADIENT, gradientOf, setGradient, stopColourAt, stopOpacityAt } from './logo';
import { attr, parseSvg } from './svgDoc';

const src = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="60" rx="20" ${SMOOTH_ATTR}="0.6" fill="#f00" /></svg>`;

describe('corner smoothing, like Figma', () => {
  it('draws a squircle that fills the same box', () => {
    const d = squirclePath(10, 10, 80, 60, 20, 0.6);
    const [x0, y0, x1, y1] = pathBounds(parsePath(d))!;
    expect([x0, y0, x1, y1].map((v) => Math.round(v * 100) / 100)).toEqual([10, 10, 90, 70]);
    expect(d.match(/C/g)).toHaveLength(8);
  });

  it('at 0% is a plain rounded rectangle', () => {
    const plain = parseSvg(src.replace(` ${SMOOTH_ATTR}="0.6"`, '')).shapes[0];
    expect(shapeToPathData(plain)).not.toContain('C');
  });

  it('exports as a path, with no editor note', () => {
    const out = exportFromSource(src);
    expect(out).toContain('<path d="M');
    expect(out).not.toContain('<rect');
    expect(out).not.toContain(SMOOTH_ATTR);
  });

  it('keeps its smoothing when turned and turned back', () => {
    const id = parseSvg(src).shapes[0].id;
    const turned = rotateNodes(src, [id], 30);
    const back = rotateNodes(turned, [parseSvg(turned).shapes[0].id], -30);
    const n = parseSvg(back).shapes[0];
    expect(n.tag).toBe('rect');
    expect(attr(n, SMOOTH_ATTR)).toBe('0.6');
  });
});

describe('rounded stars and polygons, like Figma', () => {
  const tri = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><polygon points="50,10 90,90 10,90" data-mvs-shape="polygon" data-mvs-count="3" ${RADIUS_ATTR}="10" fill="#f00" /></svg>`;
  it('rounds every corner inside the shape and exports a path', () => {
    const d = roundedPolygonPath(
      [
        [50, 10],
        [90, 90],
        [10, 90],
      ],
      10,
    );
    expect(d.match(/C/g)).toHaveLength(3);
    const [x0, y0, x1, y1] = pathBounds(parsePath(d))!;
    expect(x0).toBeGreaterThan(10);
    expect(y0).toBeGreaterThan(10);
    expect(x1).toBeLessThan(90);
    expect(y1).toBeLessThanOrEqual(90.001);
    const out = exportFromSource(tri);
    expect(out).toContain('<path d="M');
    expect(out).not.toContain('<polygon');
    expect(out).not.toContain(RADIUS_ATTR);
  });
  it('without a radius stays a polygon', () => {
    expect(shapeToPathData(parseSvg(tri.replace(` ${RADIUS_ATTR}="10"`, '')).shapes[0])).not.toContain('C');
  });
});

describe('gradient stops, like Figma', () => {
  const src = '<svg viewBox="0 0 100 100" fill="currentColor"><rect x="10" y="10" width="40" height="40" /></svg>';
  const three = [
    { offset: 0, color: '#ff0000' },
    { offset: 0.5, color: '#00ff00' },
    { offset: 1, color: '#0000ff' },
  ];
  it('keeps any number of stops, in every kind', () => {
    for (const kind of ['linear', 'radial', 'angular', 'diamond'] as const) {
      const out = setGradient(src, [1], { ...DEFAULT_GRADIENT, kind, stops: three });
      expect(gradientOf(parseSvg(out), parseSvg(out).shapes[0])!.stops.map((s) => s.color)).toEqual(three.map((s) => s.color));
    }
  });
  it('a stop added between two takes the colour there', () => {
    expect(stopColourAt(three, 0.25)).toBe('#808000');
  });
});

describe('stop opacity and radial handles, like Figma', () => {
  const src = '<svg viewBox="0 0 100 100" fill="currentColor"><rect x="10" y="10" width="40" height="40" /></svg>';
  const stops = [
    { offset: 0, color: '#ff0000', opacity: 0.25 },
    { offset: 1, color: '#0000ff' },
  ];
  it('keeps each stop opacity in every kind', () => {
    for (const kind of ['linear', 'radial', 'angular', 'diamond'] as const) {
      const out = setGradient(src, [1], { ...DEFAULT_GRADIENT, kind, stops });
      const g = gradientOf(parseSvg(out), parseSvg(out).shapes[0])!;
      expect(g.stops[0].opacity).toBe(0.25);
      expect(g.stops[1].opacity).toBeUndefined();
    }
    expect(stopOpacityAt(stops, 0.5)).toBeCloseTo(0.625);
  });
  it('keeps a radial centre and radius', () => {
    const out = setGradient(src, [1], { ...DEFAULT_GRADIENT, kind: 'radial', center: [0.3, 0.7], radius: 0.8 });
    const g = gradientOf(parseSvg(out), parseSvg(out).shapes[0])!;
    expect(g.center).toEqual([0.3, 0.7]);
    expect(g.radius).toBe(0.8);
  });
});

describe('independent corners, like Figma', () => {
  const rect = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="60" rx="20" ${CORNERS_ATTR}="20 0 10 0" fill="#f00" /></svg>`;
  it('rounds only the corners that have a radius, and exports a path', () => {
    const d = shapeToPathData(parseSvg(rect).shapes[0])!;
    expect(d.match(/C/g)).toHaveLength(2);
    expect(exportFromSource(rect)).not.toContain('<rect');
  });
  it('all one radius is a plain rounded rectangle again', () => {
    expect(shapeToPathData(parseSvg(rect.replace('20 0 10 0', '20 20 20 20')).shapes[0])).toContain('A');
  });
  it('keeps them when turned and turned back', () => {
    const turned = rotateNodes(rect, [parseSvg(rect).shapes[0].id], 30);
    const back = rotateNodes(turned, [parseSvg(turned).shapes[0].id], -30);
    const n = parseSvg(back).shapes[0];
    expect(n.tag).toBe('rect');
    expect(attr(n, CORNERS_ATTR)).toBe('20 0 10 0');
  });
});

describe('ellipse arcs, like Figma', () => {
  const circ = (arc: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" ${ARC_ATTR}="${arc}" fill="#f00" /></svg>`;
  it('draws a pie slice, a band and a full ring', () => {
    expect(arcPath(50, 50, 40, 40, { start: 0, sweep: 0.25, ratio: 0 })).toMatch(/L50 50Z$/);
    const band = arcPath(50, 50, 40, 40, { start: 0, sweep: 0.75, ratio: 0.5 });
    expect(band.match(/A/g)).toHaveLength(2);
    expect(band).toContain(' 0 1 1 ');
    const ring = arcPath(50, 50, 40, 40, { start: 0, sweep: 1, ratio: 0.5 });
    expect(ring.match(/M/g)).toHaveLength(2);
  });
  it('exports as a path and stays a circle in the file', () => {
    const src = circ('0 0.5 0.6');
    expect(parseSvg(src).shapes[0].tag).toBe('circle');
    const out = exportFromSource(src);
    expect(out).toContain('<path d="M');
    expect(out).not.toContain('<circle');
    expect(out).not.toContain(ARC_ATTR);
  });
  it('a whole ellipse with no hole is a plain circle again', () => {
    expect(exportFromSource(circ('0 1 0'))).toContain('<circle');
  });
});
