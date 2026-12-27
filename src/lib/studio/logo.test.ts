import { describe, expect, it } from 'vitest';
import { addShape } from './edit';
import { offsetPath } from './boolean';
import { DEFAULT_GRADIENT, gradientOf, mirrorCopy, repeatAround, setGradient, setSpiky, spikyOf, spikyPoints, STAR_DEFAULT } from './logo';
import { exportFromSource } from './share';
import { tidySvg } from './tidy';
import { parsePath, pathBounds } from './pathData';
import { attr, cleanAttrs, parseSvg } from './svgDoc';

const blank = '<svg viewBox="0 0 512 512" fill="none" stroke="currentColor" stroke-width="32"></svg>';

describe('star and polygon', () => {
  it('fills the drawn box exactly', () => {
    const pts = spikyPoints(STAR_DEFAULT, 10, 20, 100, 80);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    expect(Math.min(...xs)).toBeCloseTo(10);
    expect(Math.max(...xs)).toBeCloseTo(110);
    expect(Math.min(...ys)).toBeCloseTo(20);
    expect(Math.max(...ys)).toBeCloseTo(100);
    expect(pts).toHaveLength(10);
  });

  it('draws a star that stays editable', () => {
    const out = addShape(blank, 'star', [0, 0], [100, 100]);
    const node = parseSvg(out.source).nodes[out.select![0]];
    expect(spikyOf(node)).toEqual({ kind: 'star', count: 5, ratio: 0.382 });
    const more = setSpiky(out.source, node.id, { count: 8 });
    const n2 = parseSvg(more).nodes[node.id];
    expect(attr(n2, 'points')!.split(' ')).toHaveLength(16);
    expect(spikyOf(n2)!.count).toBe(8);
  });

  it('draws a triangle with the polygon tool', () => {
    const out = addShape(blank, 'polygon', [0, 0], [90, 90]);
    expect(attr(parseSvg(out.source).nodes[out.select![0]], 'points')!.split(' ')).toHaveLength(3);
  });
});

describe('repeat, mirror and offset', () => {
  const src = '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="4"><circle cx="50" cy="20" r="8" data-name="Dot" /></svg>';

  it('repeats a shape around the centre', () => {
    const out = repeatAround(src, [1], 4, [50, 50]);
    const doc = parseSvg(out.source);
    expect(doc.shapes).toHaveLength(4);
    expect(out.select).toEqual([1, 2, 3, 4]);
    const spots = doc.shapes.map((n) => `${attr(n, 'cx')},${attr(n, 'cy')}`);
    expect(spots).toEqual(['50,20', '80,50', '50,80', '20,50']);
    // Copies get fresh layer names.
    expect(out.source.match(/data-name/g)).toHaveLength(1);
  });

  it('mirrors a copy across the centre', () => {
    const out = mirrorCopy(src.replace('cx="50"', 'cx="30"'), [1], 'h', [50, 50]);
    expect(parseSvg(out.source).shapes.map((n) => attr(n, 'cx'))).toEqual(['30', '70']);
  });

  it('grows and shrinks a square evenly', async () => {
    const sq = '<svg viewBox="0 0 100 100" fill="currentColor"><rect x="20" y="20" width="40" height="40" /></svg>';
    const grown = await offsetPath(sq, [1], 5, 'miter');
    const bigger = parseSvg(grown.source).nodes[grown.select![0]];
    expect(bigger.tag).toBe('path');
    expect(pathBounds(parsePath(attr(bigger, 'd')!))!.map((v) => Math.round(v))).toEqual([15, 15, 65, 65]);
    const shrunk = await offsetPath(sq, [1], -5, 'miter');
    const smaller = parseSvg(shrunk.source).nodes[shrunk.select![0]];
    expect(pathBounds(parsePath(attr(smaller, 'd')!))!.map((v) => Math.round(v))).toEqual([25, 25, 55, 55]);
  });
});

describe('gradients', () => {
  const src = '<svg viewBox="0 0 100 100" fill="currentColor"><rect x="10" y="10" width="40" height="40" /><circle cx="70" cy="70" r="10" /></svg>';
  it('fills shapes with a shared gradient kept at the end, then changes it in place', () => {
    const a = setGradient(src, [1, 2], DEFAULT_GRADIENT);
    const doc = parseSvg(a);
    expect(attr(doc.nodes[1], 'fill')).toBe('url(#mvs-g1)');
    expect(attr(doc.nodes[2], 'fill')).toBe('url(#mvs-g1)');
    expect(gradientOf(doc, doc.nodes[1])).toEqual(DEFAULT_GRADIENT);
    const b = setGradient(a, [1, 2], { ...DEFAULT_GRADIENT, kind: 'radial' });
    expect(b.match(/Gradient id=/g)).toHaveLength(1);
    expect(gradientOf(parseSvg(b), parseSvg(b).nodes[2])!.kind).toBe('radial');
  });

  it('draws angular and diamond gradients as patterns that read back, change kind, and survive Tidy and export', () => {
    for (const kind of ['angular', 'diamond'] as const) {
      const a = setGradient(src, [1, 2], { ...DEFAULT_GRADIENT, kind, angle: 30 });
      const doc = parseSvg(a);
      expect(attr(doc.nodes[1], 'fill')).toMatch(/^url\(#mvs-g\d+\)$/);
      const g = gradientOf(doc, doc.nodes[1])!;
      expect(g.kind).toBe(kind);
      expect(g.angle).toBe(30);
      expect(g.stops.map((s) => s.color)).toEqual(DEFAULT_GRADIENT.stops.map((s) => s.color));
      // Colour lists stay clean: the drawn parts use rgb(), not hex.
      expect(a.match(/fill="#[0-9a-f]{3,8}"/gi) ?? []).toHaveLength(0);
      const back = setGradient(a, [1, 2], { ...g, kind: 'linear' });
      expect(gradientOf(parseSvg(back), parseSvg(back).nodes[1])!.kind).toBe('linear');
      expect(back).not.toContain('data-mvs-grad');
      expect(tidySvg(a).source).toContain('<pattern');
      expect(exportFromSource(a)).toContain('<pattern');
    }
  });

  it('gives one shape its own gradient when another shares it', () => {
    const a = setGradient(src, [1, 2], DEFAULT_GRADIENT);
    const b = setGradient(a, [2], { ...DEFAULT_GRADIENT, angle: 0 });
    expect(attr(parseSvg(b).nodes[2], 'fill')).toBe('url(#mvs-g2)');
    expect(gradientOf(parseSvg(b), parseSvg(b).nodes[1])!.angle).toBe(90);
  });

  it('keeps gradients through Tidy, but no outside links', () => {
    const a = setGradient(src, [1], DEFAULT_GRADIENT);
    const tidy = tidySvg(a).source;
    expect(tidy).toContain('linearGradient');
    expect(tidy).toContain('<stop');
    expect(tidy).toContain('url(#mvs-g1)');
    const evil =
      '<svg viewBox="0 0 10 10"><rect width="5" height="5" fill="url(https://x.test/a.svg#g)" /><rect width="5" height="5" fill="url(#a) red" /></svg>';
    expect(tidySvg(evil).source).not.toContain('url(');
    expect(exportFromSource(a)).toContain('<linearGradient id="mvs-g1"');
    expect(exportFromSource(a)).toContain('fill="url(#mvs-g1)"');
    expect(
      parseSvg(evil)
        .shapes.flatMap((n) => cleanAttrs(n))
        .some(([, v]) => v.includes('url(')),
    ).toBe(false);
  });
});
