import { describe, expect, it } from 'vitest';
import { setAttrsOn, shapesWithin, selectionBounds } from './edit';
import { exportSvg } from './share';
import { parseStrokeStyle, strokeStyleValue, styledStroke, SCATTER_BRUSHES, STRETCH_BRUSHES, brushStyle } from './strokeStyle';
import { attr, parseSvg, type SvgNode } from './svgDoc';
import { detachSymbol, INSTANCE_ATTR, makeSymbol, mastersOf, placeInstance, refreshSymbols, swapInstance, SYMBOL_ATTR } from './symbols';
import {
  addVariant,
  clashes,
  layerProps,
  makeProp,
  nestedOf,
  renameProperty,
  setShown,
  setsOf,
  setSwap,
  setVariantValue,
  valuesFromNames,
  variantFor,
} from './variants';
import { addLive, liveValue, parseLive, refreshLive } from './warp';

const wrap = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${inner}</svg>`;
const inst = (src: string): SvgNode =>
  parseSvg(src).nodes.find((n) => attr(n, INSTANCE_ATTR) !== undefined && attr(parseSvg(src).nodes[n.parent!], 'data-mvs-made') === undefined)!;
const idsOf = (src: string, n: SvgNode) => shapesWithin(parseSvg(src), n);

describe('component variants', () => {
  const base = wrap('<rect data-name="Box" x="10" y="10" width="20" height="10" fill="#111111" />');
  const main = makeSymbol(base, [parseSvg(base).shapes[0].id]);

  it('adds a variant beside the main, in one set', () => {
    const v = addVariant(main.source, main.select!, null)!;
    const set = [...setsOf([v.source]).values()][0];
    expect(set.props).toEqual([{ name: 'Property 1', values: ['Default', 'Variant2'] }]);
    expect(mastersOf(v.source).size).toBe(2);
    expect(selectionBounds(parseSvg(v.source), v.select!)![1]).toBeGreaterThan(20);
    const third = addVariant(v.source, v.select!, set)!;
    expect([...setsOf([third.source]).values()][0].variants).toHaveLength(3);
  });

  it('an instance changes variant and keeps its own colour', () => {
    const v = addVariant(main.source, main.select!, null)!;
    let src = setAttrsOn(v.source, v.select!, { width: '40' });
    src = placeInstance(src, main.select!, 0, 50).source;
    src = refreshSymbols(setAttrsOn(src, idsOf(src, inst(src)), { fill: '#ff0000' }));
    const set = [...setsOf([src]).values()][0];
    const to = variantFor(set, attr(inst(src), INSTANCE_ATTR)!, 'Property 1', 'Variant2')!;
    const out = swapInstance(src, idsOf(src, inst(src)), to, set.name);
    const shape = parseSvg(out).nodes[idsOf(out, inst(out))[0]];
    expect(attr(shape, 'width')).toBe('40');
    expect(attr(shape, 'fill')).toBe('#ff0000');
    expect(attr(inst(out), 'data-name')).toBe('Component 1');
    // Still its own after another change to the main.
    expect(attr(parseSvg(refreshSymbols(out)).nodes[idsOf(out, inst(out))[0]], 'fill')).toBe('#ff0000');
  });

  it('renames values and properties, and tells when two match', () => {
    const v = addVariant(main.source, main.select!, null)!;
    const set = [...setsOf([v.source]).values()][0];
    let src = setVariantValue(v.source, set.key, set.variants[1].key, 'Property 1', 'Large');
    src = renameProperty(src, set.key, 'Property 1', 'Size');
    const now = [...setsOf([src]).values()][0];
    expect(now.props).toEqual([{ name: 'Size', values: ['Default', 'Large'] }]);
    expect(clashes(now)).toBe(false);
    expect(clashes([...setsOf([setVariantValue(src, set.key, set.variants[1].key, 'Size', 'Default')]).values()][0])).toBe(true);
  });

  it('reads properties out of slash names', () => {
    expect(valuesFromNames(['Icon/Small/On', 'Icon/Big/Off'])).toEqual({
      name: 'Icon',
      values: [
        { 'Property 1': 'Small', 'Property 2': 'On' },
        { 'Property 1': 'Big', 'Property 2': 'Off' },
      ],
    });
  });

  it('a show property hides the layer in one instance only', () => {
    const two = wrap('<rect data-name="Box" width="20" height="10" /><circle data-name="Dot" cx="5" cy="5" r="2" />');
    const m = makeSymbol(
      two,
      parseSvg(two).shapes.map((n) => n.id),
    );
    let src = makeProp(m.source, [m.select![1]], 'show');
    src = placeInstance(src, m.select!, 0, 50).source;
    const dot = (from: string) => layerProps(parseSvg(from), inst(from))[0].at;
    src = refreshSymbols(setShown(src, dot(src), false));
    const doc = parseSvg(src);
    expect(layerProps(doc, inst(src))[0].on).toBe(false);
    expect(
      layerProps(
        doc,
        doc.nodes.find((n) => attr(n, SYMBOL_ATTR) !== undefined)!,
      )[0].on,
    ).toBe(true);
    expect(layerProps(parseSvg(refreshSymbols(setShown(src, dot(src), true))), inst(src))[0].on).toBe(true);
  });

  it('a component inside a component follows its main, and can be swapped in one instance', () => {
    const two = wrap('<rect data-name="A" width="10" height="10" fill="#111111" />');
    const a = makeSymbol(two, [parseSvg(two).shapes[0].id]);
    const withB = a.source.replace('</svg>', '<circle data-name="B" cx="50" cy="5" r="5" fill="#222222" /></svg>');
    const b = makeSymbol(withB, [parseSvg(withB).shapes.at(-1)!.id]);
    const keyB = attr(parseSvg(b.source).nodes.filter((n) => attr(n, SYMBOL_ATTR) !== undefined)[1], SYMBOL_ATTR)!;
    // An instance of A, then a main made of that instance, then an instance of that.
    const p = placeInstance(b.source, a.select!, 0, 30);
    const outer = makeSymbol(p.source, p.select!);
    let src = makeProp(outer.source, outer.select!, 'swap');
    if (!src.includes('data-mvs-prop-swap')) src = outer.source.replace(/ data-mvs-instance=/, ' data-mvs-prop-swap="Icon" data-mvs-instance=');
    src = placeInstance(src, outer.select!, 0, 30).source;
    const d = parseSvg(src);
    const top = d.nodes.filter((n) => attr(n, INSTANCE_ATTR) !== undefined && !n.attrs.some((x) => x.name === 'data-mvs-prop-swap'))[0];
    const mainA = d.nodes.find((n) => attr(n, SYMBOL_ATTR) !== undefined)!;
    // The change goes through both levels.
    const blue = refreshSymbols(setAttrsOn(src, shapesWithin(d, mainA), { fill: '#0000ff' }));
    expect(blue.match(/fill="#0000ff"/g)!.length).toBe(3);
    expect(nestedOf(d, top)).toHaveLength(1);
    const prop = layerProps(d, top)[0];
    const swapped = refreshSymbols(setSwap(src, shapesWithin(d, top), prop.name, keyB));
    expect(swapped.match(/<circle/g)).toHaveLength(2);
    expect(refreshSymbols(swapped)).toBe(swapped);
    // Detached, the component inside goes on as its own instance, with the colour changed on it.
    const own = refreshSymbols(setAttrsOn(src, shapesWithin(d, top), { fill: '#00ff00' }));
    const loose = refreshSymbols(detachSymbol(own, shapesWithin(parseSvg(own), parseSvg(own).nodes[top.id])));
    expect(loose).toContain('#00ff00');
    expect(refreshSymbols(loose.replace('fill="#111111"', 'fill="#0000ff"'))).toContain('#00ff00');
  });
});

describe('stroke styles', () => {
  const line = parseSvg(wrap('<path d="M10 50C30 10 70 90 90 50" fill="none" stroke="#111111" stroke-width="6" />'));
  it('every brush draws, and its settings survive', () => {
    for (const b of [...STRETCH_BRUSHES, ...SCATTER_BRUSHES]) {
      const v = strokeStyleValue(brushStyle(b));
      expect(strokeStyleValue(parseStrokeStyle(v)!)).toBe(v);
      const src = setAttrsOn(line.source, [line.shapes[0].id], { 'data-mvs-brush': v });
      const out = styledStroke(parseSvg(src).shapes[0], 6)!;
      expect(out.filled).toBe(true);
      expect(out.d).not.toMatch(/NaN|undefined/);
      const svg = exportSvg(parseSvg(src));
      expect(svg).not.toContain('data-mvs');
      expect(svg).toMatch(/fill="#111111"/);
    }
  });
  it('a dynamic line stays a stroke', () => {
    const src = setAttrsOn(line.source, [line.shapes[0].id], { 'data-mvs-brush': 'dynamic:50,40,60' });
    expect(exportSvg(parseSvg(src))).toMatch(/stroke-width="6"/);
    // It keeps to its path: a wobble, not another shape.
    const { d } = styledStroke(parseSvg(src).shapes[0], 6)!;
    const ys = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=C|$)/g)].map((m) => Number(m[2]));
    expect(Math.min(...ys)).toBeLessThan(44);
    expect(Math.max(...ys)).toBeGreaterThan(56);
    // Sharp corners stay.
    const box = wrap('<rect x="10" y="10" width="80" height="80" fill="none" stroke="#111111" stroke-width="4" data-mvs-brush="dynamic:50,0,60" />');
    expect(styledStroke(parseSvg(box).shapes[0], 4)!.d).toMatch(/ 90 90C/);
  });
});

describe('blurs', () => {
  const src = wrap('<rect x="0" y="0" width="60" height="60" fill="#ff0000" /><rect x="30" y="30" width="60" height="60" fill="#ffffff" fill-opacity="0.2" />');
  it('a background blur draws what is under it, and nothing extra in the file', () => {
    const id = parseSvg(src).shapes[1].id;
    const out = addLive(src, [id], { kind: 'backdrop', r: 4 });
    expect(out.select).toEqual([id]);
    expect(parseSvg(out.source).shapes).toHaveLength(2);
    const svg = exportSvg(parseSvg(out.source));
    expect(svg.match(/#ff0000/g)).toHaveLength(2);
    expect(svg).toMatch(/stdDeviation="4"/);
    expect(parseSvg(svg).shapes.length).toBeGreaterThan(2);
  });
  it('a progressive blur grows in strips, and follows the shape', () => {
    const v = 'blur:0,8,right';
    expect(liveValue(parseLive(v))).toBe(v);
    const one = refreshLive(setAttrsOn(src, [parseSvg(src).shapes[0].id], { 'data-mvs-live': v }));
    expect(one.match(/<feGaussianBlur/g)!.length).toBeGreaterThan(10);
    expect(one).toMatch(/stdDeviation="8"/);
  });
});
