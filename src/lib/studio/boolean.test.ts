import { describe, expect, it } from 'vitest';
import { parseSvg } from './svgDoc';
import { booleanShapes, outlineStroke } from './boolean';
import paper from 'paper/dist/paper-core';

const TWO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
  <rect x="2" y="2" width="10" height="10" />
  <rect x="6" y="6" width="10" height="10" />
</svg>`;
const ids = (src: string) => parseSvg(src).shapes.map((n) => n.id);
const only = (src: string) => {
  const doc = parseSvg(src);
  expect(doc.shapes.length).toBe(1);
  return doc.shapes[0];
};

describe('boolean shapes', () => {
  it('union makes one outline round both squares', async () => {
    const r = await booleanShapes(TWO, ids(TWO), 'union');
    const p = only(r.source);
    expect(p.tag).toBe('path');
    expect(r.select).toEqual([p.id]);
    const d = p.attrs.find((a) => a.name === 'd')!.value;
    expect(d).toContain('16');
    expect(d).toContain('2');
  });
  it('intersect keeps only the overlap', async () => {
    const r = await booleanShapes(TWO, ids(TWO), 'intersect');
    const d = only(r.source).attrs.find((a) => a.name === 'd')!.value;
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    expect(Math.min(...nums)).toBe(6);
    expect(Math.max(...nums)).toBe(12);
  });
  it('subtract cuts the top shape out of the bottom one', async () => {
    const r = await booleanShapes(TWO, ids(TWO), 'subtract');
    const d = only(r.source).attrs.find((a) => a.name === 'd')!.value;
    const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    expect(Math.max(...nums)).toBe(12);
    expect(Math.min(...nums)).toBe(2);
  });
  it('exclude leaves a hole, drawn even-odd', async () => {
    const r = await booleanShapes(TWO, ids(TWO), 'exclude');
    expect(only(r.source).tag).toBe('path');
    expect(r.source).toContain('fill-rule="evenodd"');
  });
  it('needs two shapes', async () => {
    const one = TWO.replace('<rect x="6" y="6" width="10" height="10" />', '');
    expect((await booleanShapes(one, ids(one), 'union')).source).toBe(one);
  });
});

describe('outline stroke', () => {
  it('outlines a long, detailed line quickly (pieces joined in pairs, not one by one)', async () => {
    // A closed wavy loop of 120 curves on a 512 artboard, like a hand-drawn logo part with a 4px stroke.
    let d = 'M256 56';
    for (let i = 1; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const r = 200 + (i % 2 ? 14 : -14);
      d += ` Q${(256 + (r + 20) * Math.sin(a - 0.02)).toFixed(1)} ${(256 - (r + 20) * Math.cos(a - 0.02)).toFixed(1)} ${(256 + r * Math.sin(a)).toFixed(1)} ${(256 - r * Math.cos(a)).toFixed(1)}`;
    }
    const src = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"><path d="${d}Z" /></svg>`;
    const t = performance.now();
    const r = await outlineStroke(src, ids(src));
    expect(performance.now() - t).toBeLessThan(4000);
    // A ring: the outside and the inside edge of the band.
    expect(only(r.source).attrs.find((a) => a.name === 'fill-rule')?.value).toBe('evenodd');
  });
  it('turns a stroked line into a filled shape of the stroke colour', async () => {
    const src =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="12" x2="20" y2="12" /></svg>';
    const r = await outlineStroke(src, ids(src));
    const p = only(r.source);
    expect(p.tag).toBe('path');
    expect(r.source).toMatch(/<path [^>]*fill="currentColor"[^>]*stroke="none"/);
    const box = new paper.CompoundPath(p.attrs.find((a) => a.name === 'd')!.value).bounds;
    const [x1, y1, x2, y2] = [box.left, box.top, box.right, box.bottom];
    // Round ends reach 1 unit past each end; the band is 2 units tall.
    expect(x1).toBeCloseTo(3, 1);
    expect(x2).toBeCloseTo(21, 1);
    expect(y1).toBeCloseTo(11, 1);
    expect(y2).toBeCloseTo(13, 1);
    expect(r.select).toEqual([p.id]);
  });
  it("keeps a filled shape's fill, as a group of the fill and the outlined line, like Figma", async () => {
    const src =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect data-name="Card" x="4" y="4" width="16" height="16" fill="#ff0000" stroke="#0000ff" stroke-width="2" /></svg>';
    const r = await outlineStroke(src, ids(src), true);
    const doc = parseSvg(r.source);
    const g = doc.nodes.find((n) => n.tag === 'g')!;
    expect(g.attrs.find((a) => a.name === 'data-name')?.value).toBe('Card');
    const kids = g.children.map((c) => doc.nodes[c]);
    expect(kids.map((k) => k.tag)).toEqual(['rect', 'path']);
    expect(r.source).toMatch(/<rect stroke="none"[^>]*fill="#ff0000"/);
    expect(r.source).toMatch(/<path fill="#0000ff" stroke="none"/);
    expect(r.select).toEqual(kids.map((k) => k.id));
  });
  it('leaves shapes without a stroke alone', async () => {
    const src = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="4" height="4" /></svg>';
    expect((await outlineStroke(src, ids(src))).source).toBe(src);
  });
});
