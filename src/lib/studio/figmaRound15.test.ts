import { describe, expect, it } from 'vitest';
import {
  defaultLayout,
  extraPath,
  keylineShapes,
  withLayout,
  goldenSpiral,
  gridArea,
  layoutPresets,
  gridCircles,
  layoutSnapLines,
  layoutValue,
  parseLayout,
  slantedLines,
  straightLines,
  type LayoutGrid,
} from './layoutGrid';
import { mirroringOf, setMirroring } from './mirroring';
import { respace, spacingIn } from './spacing';
import { applyEffectStyle, effectStyleOf, restyleEffects, styleEffectsOf, type EffectStyle } from './styles';
import { attr, parseSvg } from './svgDoc';
import { addLive, parseLive, LIVE_ATTR } from './warp';
import { shapeHandles } from './shapes';

const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${inner}</svg>`;
const rect = svg('<rect x="10" y="10" width="20" height="20" fill="#f00" />');
const rid = (s: string) => parseSvg(s).shapes[0].id;

describe('inner shadow, like Figma', () => {
  it('is stored and drawn inside the shape', () => {
    const out = addLive(rect, [rid(rect)], { kind: 'inner', dx: 0, dy: 2, r: 2, color: '#000000', opacity: 0.25 }).source;
    expect(parseLive(attr(parseSvg(out).shapes[0], LIVE_ATTR))[0]).toMatchObject({ kind: 'inner', dy: 2 });
    expect(out).toContain('operator="arithmetic"');
    // A drop shadow and an inner shadow stack.
    const both = addLive(out, [rid(out)], { kind: 'soft', dx: 0, dy: 4, r: 4, color: '#000000', opacity: 0.25 }).source;
    expect(parseLive(attr(parseSvg(both).shapes[0], LIVE_ATTR)).map((e) => e.kind)).toEqual(['inner', 'soft']);
  });
});

describe('effect styles, like Figma', () => {
  it('links a layer, and linked layers follow an update', () => {
    const style: EffectStyle = { id: 'e1', name: 'Shadow', effects: [{ kind: 'soft', dx: 0, dy: 4, r: 4, color: '#000000', opacity: 0.25 }] };
    const linked = applyEffectStyle(rect, [rid(rect)], style);
    const doc = parseSvg(linked);
    expect(effectStyleOf(doc, [rid(linked)])).toBe('e1');
    expect(styleEffectsOf(doc, [rid(linked)])).toHaveLength(1);
    const updated = restyleEffects(linked, { ...style, effects: [{ kind: 'blur', r: 3 }] });
    expect(styleEffectsOf(parseSvg(updated), [rid(updated)]).map((e) => e.kind)).toEqual(['blur']);
    const detached = applyEffectStyle(updated, [rid(updated)], null);
    expect(effectStyleOf(parseSvg(detached), [rid(detached)])).toBeNull();
  });
});

describe('layout grids for icons and logos', () => {
  const box: [number, number, number, number] = [0, 0, 100, 100];
  it('round-trips every kind with its settings', () => {
    const list = (['grid', 'keyline', 'divide', 'golden', 'radial', 'angled', 'type'] as const).map((k) => defaultLayout(k, 512));
    list[0] = { ...list[0], inset: 2, dashed: true, snap: false, off: true } as LayoutGrid;
    expect(parseLayout(layoutValue(list))).toEqual(list);
  });
  it('reads the first version and drops old columns', () => {
    expect(parseLayout('thirds:#00ff00,0.4')[0]).toMatchObject({ kind: 'divide', cols: 3, rows: 3, center: true, color: '#00ff00' });
    expect(parseLayout('grid:10,#ff0000,0.2')[0]).toMatchObject({ kind: 'grid', size: 10, major: 0 });
    expect(parseLayout('columns:5,20,0,#ff0000,0.1')).toEqual([]);
  });
  it('places lines: modules with bold lines, divisions, ratios, inside the inset', () => {
    const grid = { ...defaultLayout('grid', 100), size: 25, major: 2 } as LayoutGrid;
    const l = straightLines(grid, box);
    expect(l.major.xs).toEqual([0, 50, 100]);
    expect(l.xs).toEqual([25, 75]);
    const div = { ...defaultLayout('divide', 100), cols: 4, rows: 2, center: true } as LayoutGrid;
    expect(straightLines(div, box).xs).toEqual([0, 25, 50, 75, 100]);
    expect(straightLines(div, box).ys).toEqual([0, 50, 100]);
    const golden = straightLines(defaultLayout('golden', 100), box).xs.map((v) => Number(v.toFixed(1)));
    expect(golden).toEqual([0, 38.2, 50, 61.8, 100]);
    const inset = gridArea({ ...defaultLayout('divide', 100), inset: 10 }, box);
    expect(inset).toEqual([10, 10, 80, 80]);
  });
  it('draws circles, spokes and the angled lattice', () => {
    const radial = { ...defaultLayout('radial', 100), rings: 2, spokes: 4 } as LayoutGrid;
    expect(gridCircles(radial, box)).toEqual([25, 50]);
    const spokes = slantedLines(radial, box).map((sg) => sg.map((v) => Math.round(v)));
    expect(spokes[0]).toEqual([50, 50, 50, 0]);
    const angled = { ...defaultLayout('angled', 100), angle: 45, size: 20 } as LayoutGrid;
    const lat = slantedLines(angled, box);
    expect(lat.length).toBeGreaterThan(8);
    const all = lat.flat();
    expect(Math.min(...all)).toBeGreaterThanOrEqual(-1e-6);
    expect(Math.max(...all)).toBeLessThanOrEqual(100 + 1e-6);
  });
  it('snaps to grid lines and inset edges, never to a grid with snapping off', () => {
    const div = { ...defaultLayout('divide', 100), cols: 2, rows: 2, center: false, inset: 10 } as LayoutGrid;
    expect(layoutSnapLines([div], box).xs).toEqual(expect.arrayContaining([10, 50, 90]));
    expect(layoutSnapLines([{ ...div, snap: false }], box).xs).toEqual([]);
  });
});

describe('more layout grid options', () => {
  const box: [number, number, number, number] = [0, 0, 100, 100];
  it('keeps weight and the new switches through save', () => {
    const list = [
      { ...defaultLayout('divide', 100), diagonals: true, weight: 2 },
      { ...defaultLayout('golden', 100), spiral: true },
      { ...defaultLayout('radial', 100), polygon: true },
      { ...defaultLayout('angled', 100), cross: 'vertical' },
    ] as LayoutGrid[];
    expect(parseLayout(layoutValue(list))).toEqual(list);
  });
  it('places type lines from the baseline', () => {
    const t = { ...defaultLayout('type', 100), baseline: 60, ascender: 40, capHeight: 30, xHeight: 20, descender: 10 } as LayoutGrid;
    const l = straightLines(t, box);
    expect(l.major.ys).toEqual([60]);
    expect(l.ys).toEqual([20, 30, 40, 70]);
  });
  it('cuts the golden rectangle into squares with a spiral', () => {
    const sp = goldenSpiral((1 + Math.sqrt(5)) / 2, [0, 0, 161.8, 100]);
    expect(sp.outline[2]).toBeCloseTo(161.8, 1);
    expect(sp.cuts[0][0]).toBeCloseTo(100, 1);
    expect(sp.spiral.startsWith('M')).toBe(true);
    expect(sp.spiral.split('A').length - 1).toBe(sp.cuts.length);
  });
  it('draws polygons instead of rings, diagonals, and cross lines on lattice crossings', () => {
    const hex = { ...defaultLayout('radial', 100), spokes: 6, rings: 2, polygon: true } as LayoutGrid;
    expect(gridCircles(hex, box)).toEqual([]);
    expect(extraPath(hex, box).match(/Z/g)?.length).toBe(2);
    expect(extraPath({ ...defaultLayout('divide', 100), diagonals: true } as LayoutGrid, box)).toBe('M0 0L100 100M100 0L0 100');
    const iso = { ...defaultLayout('angled', 100), angle: 30, size: 10, cross: 'vertical' } as LayoutGrid;
    expect(straightLines(iso, box).xs[1]).toBeCloseTo(10, 6);
  });
  it('offers presets sized to the artboard', () => {
    const p = layoutPresets(24, 24);
    expect(p.length).toBeGreaterThanOrEqual(6);
    expect(p[0].grids[0]).toMatchObject({ kind: 'grid', size: 1 });
    expect(p[0].grids[1]).toMatchObject({ kind: 'divide', inset: 2 });
  });
});

describe('icon and logo grid extras', () => {
  const box: [number, number, number, number] = [0, 0, 24, 24];
  it('steps a grid out from the centre, bold lines counted from it', () => {
    const g = { ...defaultLayout('grid', 25), size: 2, major: 2, centred: true } as LayoutGrid;
    const l = straightLines(g, [0, 0, 25, 25]);
    expect(l.major.xs).toContain(12.5);
    expect([...l.xs, ...l.major.xs].sort((a, b) => a - b)[0]).toBeCloseTo(0.5, 6);
  });
  it('draws icon keylines at 20 / 18 / 16 × 20 on 24 and snaps to their edges', () => {
    const k = defaultLayout('keyline', 24) as Extract<LayoutGrid, { kind: 'keyline' }>;
    const sh = keylineShapes(k, box);
    expect(sh.r).toBeCloseTo(10, 6);
    expect(sh.boxes.map((b) => b.map((v) => Math.round(v)))).toEqual([
      [3, 3, 18, 18],
      [4, 2, 16, 20],
      [2, 4, 20, 16],
    ]);
    expect(extraPath(k, box)).toContain('a2 2 0 0 1');
    expect(layoutSnapLines([k], box).xs).toEqual(expect.arrayContaining([2, 3, 4, 20, 21, 22]));
  });
  it('flips the golden spiral and its squares', () => {
    const r = (1 + Math.sqrt(5)) / 2;
    const a = goldenSpiral(r, [0, 0, 161.8, 100]);
    const b = goldenSpiral(r, [0, 0, 161.8, 100], { x: true });
    expect(b.cuts[0][0]).toBeCloseTo(161.8 - a.cuts[0][0], 6);
    expect(b.spiral).toContain(' 0 0 0 ');
    expect(goldenSpiral(r, [0, 0, 161.8, 100], { x: true, y: true }).spiral).toContain(' 0 0 1 ');
  });
  it('adds overshoot lines past the baseline, x-height and cap height', () => {
    const t = { ...defaultLayout('type', 100), baseline: 60, ascender: 40, capHeight: 30, xHeight: 20, descender: 10, overshoot: 2 } as LayoutGrid;
    expect(straightLines(t, [0, 0, 100, 100]).ys).toEqual(expect.arrayContaining([62, 38, 28]));
  });
  it('sets or clears the grids on an artboard source', () => {
    const src = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0"/></svg>';
    const on = withLayout(src, 'grid:size=1');
    expect(on).toContain('<svg data-mvs-layout="grid:size=1" xmlns');
    expect(withLayout(withLayout(on, 'divide:cols=2'), null)).toBe(src);
  });
});

describe('mirroring, like Figma', () => {
  const path = svg('<path d="M0 50C10 40 20 40 30 50C40 60 45 60 60 50" fill="none" stroke="#000" />');
  const point = () => shapeHandles(parseSvg(path).shapes[0]).find((h) => h.kind === 'point' && h.key !== '0:end' && /:end$/.test(h.key))!.key;
  it('sets angle, angle and length, and none', () => {
    const id = rid(path);
    const k = point();
    const len = setMirroring(path, id, k, 'length');
    expect(mirroringOf(parseSvg(len).shapes[0], k)).toBe('length');
    const none = setMirroring(len, id, k, 'none');
    expect(mirroringOf(parseSvg(none).shapes[0], k)).toBe('none');
    const angle = setMirroring(none, id, k, 'angle');
    expect(['angle', 'length']).toContain(mirroringOf(parseSvg(angle).shapes[0], k));
  });
});

describe('smart selection spacing, like Figma', () => {
  const row = svg('<rect x="0" y="0" width="10" height="10" /><rect x="20" y="0" width="10" height="10" /><rect x="40" y="0" width="10" height="10" />');
  it('finds even gaps and changes them all', () => {
    const ids = parseSvg(row).shapes.map((n) => n.id);
    const s = spacingIn(row, ids, 0.5)!;
    expect(s.axis).toBe('x');
    expect(s.gap).toBe(10);
    const out = parseSvg(respace(row, s, 4));
    expect(out.shapes.map((n) => attr(n, 'x'))).toEqual(['0', '14', '28']);
    expect(
      spacingIn(
        svg('<rect x="0" y="0" width="10" height="10" /><rect x="20" y="0" width="10" height="10" /><rect x="55" y="0" width="10" height="10" />'),
        ids,
        0.5,
      ),
    ).toBeNull();
  });
});

describe('shape to path keeps its effects', () => {
  it('keeps effect and style notes, drops corner notes', async () => {
    const { convertToPath } = await import('./edit');
    const src = svg('<rect x="10" y="10" width="20" height="20" data-mvs-live="blur:2" data-mvs-effect-style="e1" data-mvs-radius="3" data-name="Box" />');
    const out = convertToPath(src, [rid(src)]);
    expect(out).toContain('<path');
    expect(out).toContain('data-mvs-live="blur:2"');
    expect(out).toContain('data-mvs-effect-style="e1"');
    expect(out).not.toContain('data-mvs-radius');
    expect(out.match(/data-name=/g)).toHaveLength(1);
  });
});

describe('ellipse to path, like Figma', () => {
  it('is 4 curve points, each with mirrored handles', async () => {
    const { convertToPath } = await import('./edit');
    const src = svg('<ellipse cx="50" cy="50" rx="40" ry="20" fill="#f00" />');
    const out = convertToPath(src, [rid(src)]);
    const d = attr(parseSvg(out).shapes[0], 'd') ?? '';
    expect(d).not.toMatch(/A/);
    const { normalizePath } = await import('./vector');
    expect(normalizePath(d).filter((g) => g.cmd === 'C')).toHaveLength(4);
    const node = parseSvg(out).shapes[0];
    const points = shapeHandles(node).filter((h) => h.kind === 'point');
    expect(points.length).toBeGreaterThanOrEqual(4);
    expect(points.map((p) => mirroringOf(node, p.key)).filter((m) => m === 'length').length).toBeGreaterThanOrEqual(3);
  });
});

describe('mirroring from a picked handle', () => {
  it('reads and sets the handle’s point', () => {
    const path = svg('<path d="M0 50C10 40 20 40 30 50C40 60 45 60 60 50" fill="none" stroke="#000" />');
    const node = parseSvg(path).shapes[0];
    const handle = shapeHandles(node).find((h) => h.kind === 'control' && h.anchor && h.anchor[0] === 30)!;
    expect(mirroringOf(node, handle.key)).not.toBeNull();
    const out = setMirroring(path, node.id, handle.key, 'length');
    expect(mirroringOf(parseSvg(out).shapes[0], handle.key)).toBe('length');
  });
});

describe('texture and noise, like Figma', () => {
  it('round-trip and draw', () => {
    const t = addLive(rect, [rid(rect)], { kind: 'texture', size: 4, radius: 2, clip: true }).source;
    expect(parseLive(attr(parseSvg(t).shapes[0], LIVE_ATTR))[0]).toEqual({ kind: 'texture', size: 4, radius: 2, clip: true });
    expect(t).toContain('feDisplacementMap');
    const g = addLive(rect, [rid(rect)], { kind: 'grain', amount: 0.5, size: 2, color: '#ff0000' }).source;
    expect(parseLive(attr(parseSvg(g).shapes[0], LIVE_ATTR))[0]).toEqual({ kind: 'grain', amount: 0.5, size: 2, color: '#ff0000' });
    expect(parseLive('grain:0.35')[0]).toEqual({ kind: 'grain', amount: 0.35 });
  });
});

describe('texture survives the safe-SVG filter', () => {
  it('keeps its displacement step when exported', async () => {
    const { exportFromSource } = await import('./share');
    const t = addLive(rect, [rid(rect)], { kind: 'texture', size: 4, radius: 2, clip: true }).source;
    expect(exportFromSource(t)).toMatch(/<feDisplacementMap[^>]*scale="4"[^>]*xChannelSelector="R"/);
  });
});

describe('copying grids to other artboards', () => {
  it('scales lengths in px and keeps counts, parts and angles', async () => {
    const { scaleLayout } = await import('./layoutGrid');
    const [g, k] = scaleLayout(
      [{ ...defaultLayout('grid', 48), size: 2, inset: 4 } as LayoutGrid, { ...defaultLayout('keyline', 48), corner: 4 } as LayoutGrid],
      0.5,
    );
    expect(g).toMatchObject({ size: 1, inset: 2, major: 4 });
    expect(k).toMatchObject({ corner: 2, circle: 20, square: 18 });
  });
});

describe('grid sizes that fit the artboard', () => {
  it('defaults to a whole size that splits the artboard evenly', () => {
    expect(defaultLayout('grid', 40)).toMatchObject({ size: 2 });
    expect(defaultLayout('grid', 24)).toMatchObject({ size: 2 });
    expect(defaultLayout('grid', 512)).toMatchObject({ size: 32 });
  });
  it('knows when a size leaves a strip and offers the nearest that fit', async () => {
    const { evenSizes, gridFits } = await import('./layoutGrid');
    expect(gridFits(3, [0, 0, 40, 40])).toBe(false);
    expect(gridFits(4, [0, 0, 40, 40])).toBe(true);
    expect(evenSizes(40, 40, 3)).toEqual([4, 2, 5]);
  });
});
