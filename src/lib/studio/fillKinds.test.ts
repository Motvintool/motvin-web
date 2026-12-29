import { describe, expect, it } from 'vitest';
import { contrastFix, contrastLines, contrastOf, hsvOf } from './colour';
import { addFillLayer, fillLayers, moveFillTo, setFillLayer } from './fills';
import { asFill, bringPaint, letterPaintEdit } from './letterPaint';
import { gradientHandles, gradientOf, setGradient, turnGradient, withHandles, DEFAULT_GRADIENT } from './logo';
import { DEFAULT_SHADER, madeFillAt, refreshPatterns, setMadeFill, SHADERS, tileCopy } from './madeFill';
import { exportSvg } from './share';
import { attr, parseSvg } from './svgDoc';
import { typedNumber } from './typedNumber';

const two = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="0" y="0" width="10" height="20" fill="#ff0000"/><rect x="20" y="20" width="60" height="60" fill="#00ff00"/></svg>`;
const [tile, big] = parseSvg(two).shapes.map((n) => n.id);
const node = (src: string, id: number) => parseSvg(src).nodes[id];

describe('typed numbers', () => {
  it('does sums, like Figma', () => {
    expect(typedNumber('24*2')).toBe(48);
    expect(typedNumber('(12 + 4) / 2')).toBe(8);
    expect(typedNumber('-5', 20)).toBe(-5);
    expect(typedNumber('+10', 20)).toBe(30);
    expect(typedNumber('*2', 20)).toBe(40);
    expect(typedNumber('12px')).toBe(12);
    expect(typedNumber('45°')).toBe(45);
    expect(typedNumber('2^3')).toBe(8);
  });
  it('says no to a typo', () => {
    for (const t of ['', 'abc', '12+', '(3', '1/0', '4 5']) expect(typedNumber(t)).toBeNull();
  });
});

describe('gradient handles', () => {
  const at = (g: Parameters<typeof setGradient>[2]) => {
    const src = setGradient(two, [big], g);
    return { src, g: gradientOf(parseSvg(src), node(src, big))! };
  };
  it.each(['linear', 'radial', 'angular', 'diamond'] as const)('keeps where they were dragged: %s', (kind) => {
    const h = kind === 'linear' ? [-0.2, 0.1, 0.7, 1.3] : [0.3, 0.4, 0.8, 0.6, 0.1, 0.9];
    const { g } = at(withHandles({ ...DEFAULT_GRADIENT, kind }, h));
    gradientHandles(g).slice(0, h.length).forEach((v, i) => expect(v).toBeCloseTo(h[i], 3)); // prettier-ignore
  });
  it('one through the middle is still just an angle', () => {
    const { g } = at({ ...DEFAULT_GRADIENT, kind: 'linear', angle: 30 });
    expect(g.at).toBeUndefined();
    expect(g.angle).toBe(30);
  });
  it('turns a quarter, four times back to where it was', () => {
    let g = withHandles(DEFAULT_GRADIENT, [0.1, 0.2, 0.6, 0.9]);
    const h = gradientHandles(g);
    for (let i = 0; i < 4; i++) g = turnGradient(g);
    gradientHandles(g).slice(0, 4).forEach((v, i) => expect(v).toBeCloseTo(h[i], 6)); // prettier-ignore
  });
});

describe('patterns', () => {
  const made = setMadeFill(two, [big], { kind: 'pattern', key: '', tile: 'grid', scale: 1, gap: [0, 0], align: [0, 0] }, 'fill', tile);
  it('repeat a layer and follow it', () => {
    const f = madeFillAt(parseSvg(made), attr(node(made, big), 'fill'));
    expect(f?.kind).toBe('pattern');
    const later = refreshPatterns(made.replace('fill="#ff0000"', 'fill="#123456"'));
    expect(later.match(/#123456/g)).toHaveLength(2);
    expect(refreshPatterns(later)).toBe(later);
  });
  it('keep their look when the layer is deleted', () => {
    const n = node(made, tile);
    const gone = refreshPatterns(made.slice(0, n.start) + made.slice(n.end));
    expect(gone).toContain('#ff0000');
    expect(exportSvg(parseSvg(gone))).not.toContain('data-mvs');
    expect(exportSvg(parseSvg(gone))).toContain('<pattern');
  });
  it('take a drawing from another artboard, its gradient with it', () => {
    const other = exportSvg(parseSvg(setGradient(two, [tile], DEFAULT_GRADIENT)));
    const copy = tileCopy('Other', other)!;
    const out = setMadeFill(two, [big], { kind: 'pattern', key: '', tile: 'rows', scale: 1, gap: [0, 0], align: [0, 0] }, 'fill', copy);
    const svg = exportSvg(parseSvg(refreshPatterns(out)));
    for (const m of svg.matchAll(/url\(#([\w-]+)\)/g)) expect(svg).toContain(`id="${m[1]}"`);
  });
});

describe('shaders', () => {
  it.each(SHADERS)('%s exports whole', (name) => {
    const out = setMadeFill(two, [big], { ...DEFAULT_SHADER, name });
    expect(madeFillAt(parseSvg(out), attr(node(out, big), 'fill'))).toMatchObject({ kind: 'shader', name });
    const svg = exportSvg(parseSvg(out));
    for (const m of svg.matchAll(/url\(#([\w-]+)\)/g)) expect(svg).toContain(`id="${m[1]}"`);
    expect(svg).not.toContain('NaN');
  });
});

describe('fills that blend', () => {
  it('are drawn apart, each with its mode', () => {
    let out = addFillLayer(two, big);
    const layers = fillLayers(parseSvg(out), node(out, big))!;
    out = setFillLayer(out, layers[1].id, { blend: 'multiply' });
    expect(fillLayers(parseSvg(out), node(out, big))![1].blend).toBe('multiply');
    const svg = exportSvg(parseSvg(out));
    expect(svg).toContain('mix-blend-mode:multiply');
    expect(svg).not.toContain('<pattern');
  });
  it('go to any place in the list', () => {
    let out = addFillLayer(addFillLayer(two, big), big);
    const l = fillLayers(parseSvg(out), node(out, big))!;
    out = moveFillTo(setFillLayer(out, l[2].id, { fill: '#abcdef' }), l[2].id, 0);
    expect(fillLayers(parseSvg(out), node(out, big))!.map((x) => x.fill)[0]).toBe('#abcdef');
  });
});

describe('letters’ paint', () => {
  it('is changed as a shape’s, leaving the text’s own fill', () => {
    const made = letterPaintEdit(two, big, '#0000ff80!screen', (src) => setGradient(src, [big], DEFAULT_GRADIENT));
    expect(made.paint).toMatch(/^url\(#[\w-]+\)\/0\.50\d!screen$/);
    expect(attr(node(made.source, big), 'fill')).toBe('#00ff00');
    expect(attr(node(made.source, big), 'fill-opacity')).toBeUndefined();
    const again = letterPaintEdit(made.source, big, made.paint, (src) => setGradient(src, [big], { ...DEFAULT_GRADIENT, angle: 45 }));
    expect(again.paint).toBe(made.paint);
    const copy = letterPaintEdit(made.source, big, made.paint, (src) => setGradient(src, [big], { ...DEFAULT_GRADIENT, angle: 45 }), true);
    expect(copy.paint).not.toBe(made.paint);
    expect(copy.source).not.toContain('data-mvs-stand');
  });
  it('can be several fills, copied before they change when others have them', () => {
    const made = letterPaintEdit(two, big, '#0000ff', (src) => addFillLayer(src, big));
    const stack = (s: { source: string; paint: string }) => fillLayers(parseSvg(s.source), asFill(s.paint))!;
    expect(stack(made)).toHaveLength(2);
    const copy = letterPaintEdit(
      made.source,
      big,
      made.paint,
      (src) => setFillLayer(src, fillLayers(parseSvg(src), node(src, big))![0].id, { fill: '#ff00ff' }),
      true,
    );
    expect(copy.paint).not.toBe(made.paint);
    expect(stack(copy)[0].fill).toBe('#ff00ff');
    expect(fillLayers(parseSvg(copy.source), asFill(made.paint))![0].fill).toBe('#0000ff');
  });
  it('comes along to another version of the drawing', () => {
    const made = letterPaintEdit(two, big, null, (src) => setGradient(src, [big], DEFAULT_GRADIENT));
    const out = bringPaint(two, made.paint, made.source);
    expect(gradientOf(parseSvg(out), asFill(made.paint))).not.toBeNull();
    expect(bringPaint(out, made.paint, made.source)).toBe(out);
  });
});

describe('contrast', () => {
  it('is WCAG’s', () => {
    expect(contrastOf('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastOf('#767676', '#ffffff')).toBeCloseTo(4.54, 1);
    expect(contrastOf('#000000', '#ffffff', 0)).toBe(1);
  });
  it('finds the nearest colour that passes', () => {
    const fixed = contrastFix(hsvOf('#ffcc00'), '#ffffff', 1, 4.5)!;
    expect(contrastOf(fixed, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastLines(50, '#ffffff', 1, 4.5)).toHaveLength(1);
  });
});
