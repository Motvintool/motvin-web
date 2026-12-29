import { describe, expect, it } from 'vitest';
import { pixelSize, typedSize, nextSize, exportRowsOf, exportRowsValue } from './assets';
import { localBox, rotateNodes, setAttrsOn, tidyNodes, translateNodes } from './edit';
import { endsOf, ENDS_ATTR, refreshEnds, setLineEnds } from './ends';
import { knobsOf, turnKnob } from './knobs';
import { spikyMarkup } from './logo';
import { KEEP_ATTR, keepRatio } from './ratio';
import { ARC_ATTR, arcOf } from './shapes';
import { nearestItem, reorder, respace, spacingIn } from './spacing';
import { dashPattern, miterAngle, miterLimit, refreshSides, setSides, sidesOf } from './sides';
import { batchNames } from './rename';
import { replaceIn } from './findText';
import { drawnOf, INSTANCE_ATTR, makeSymbol, placeInstance, pushToMain, refreshSymbols } from './symbols';
import { exportSvg } from './share';
import { attr, parseSvg } from './svgDoc';
import { selectSame } from './warp';

const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${inner}</svg>`;
const ids = (s: string) => parseSvg(s).shapes.map((n) => n.id);
const one = (s: string) => parseSvg(s).shapes[0];
const line = svg('<line x1="10" y1="50" x2="90" y2="50" stroke="#000" stroke-width="2" data-name="Rule" />');

describe('line ends, like Figma', () => {
  it('sets each end on its own and keeps the layer', () => {
    const out = setLineEnds(line, ids(line), { end: 'triangle' });
    expect(endsOf(one(out))).toEqual({ start: 'none', end: 'triangle' });
    expect(attr(one(out), 'data-name')).toBe('Rule');
    const both = setLineEnds(out, ids(out), { start: 'circle' });
    expect(endsOf(one(both))).toEqual({ start: 'circle', end: 'triangle' });
    expect(parseSvg(both).shapes).toHaveLength(1);
  });
  it('goes back to a bare line', () => {
    const out = setLineEnds(setLineEnds(line, ids(line), { start: 'diamond', end: 'arrow' }), ids(line), { start: 'none', end: 'none' });
    expect(attr(one(out), ENDS_ATTR)).toBeUndefined();
    expect(attr(one(out), 'd')).toBe('M10 50 90 50');
  });
  it('follows a new width, and settles', () => {
    const out = setLineEnds(line, ids(line), { end: 'arrow' });
    expect(refreshEnds(out)).toBe(out);
    const wide = refreshEnds(setAttrsOn(out, ids(out), { 'stroke-width': '6' }));
    expect(attr(one(wide), 'd')).toContain('M78 62L90 50L78 38');
    expect(refreshEnds(wide)).toBe(wide);
    const at = refreshEnds(translateNodes(out, ids(out), 5, 5));
    expect(refreshEnds(at)).toBe(at);
  });
  it('leaves closed shapes and text alone', () => {
    const s = svg('<path d="M0 0L10 0L10 10Z" stroke="#000" /><rect width="10" height="10" />');
    expect(parseSvg(s).shapes.map((n) => endsOf(n))).toEqual([null, null]);
    expect(setLineEnds(s, ids(s), { end: 'arrow' })).toBe(s);
  });
});

describe('dots on arcs, polygons and stars', () => {
  const circle = svg('<ellipse cx="50" cy="50" rx="40" ry="20" fill="#f00" />');
  it('sweeps, holes and starts an arc', () => {
    const id = ids(circle)[0];
    const quarter = turnKnob(circle, id, 'sweep', [50, 65], false);
    expect(arcOf(one(quarter.source))).toEqual({ start: 0, sweep: 0.25, ratio: 0 });
    expect(quarter.text).toBe('Sweep 25%');
    const ring = turnKnob(quarter.source, id, 'hole', [70, 50], false).source;
    expect(arcOf(one(ring))!.ratio).toBeCloseTo(0.5, 3);
    expect(knobsOf(one(ring), 1).map((k) => k.kind)).toEqual(['hole', 'start', 'sweep']);
  });
  it('changes a star by its dots', () => {
    const s = svg(spikyMarkup({ kind: 'star', count: 5, ratio: 0.4 }, 10, 10, 80, 80, ''));
    const n = one(s);
    expect(knobsOf(n, 5).map((k) => k.kind)).toEqual(['round', 'count', 'inner']);
    for (const k of knobsOf(n, 0))
      if (k.kind !== 'round') expect(turnKnob(s, n.id, k.kind, k.at, false).text).toBe(k.kind === 'count' ? 'Count 5' : 'Ratio 40%');
    expect(turnKnob(s, n.id, 'round', [n.id, 90], false).text).toMatch(/^Radius/);
  });
  it('keeps an arc when it is turned and turned back', () => {
    const s = setAttrsOn(circle, ids(circle), { [ARC_ATTR]: '0 0.25 0.5' });
    const turned = rotateNodes(s, ids(s), 30, [50, 50]);
    const back = one(rotateNodes(turned, ids(s), -30, [50, 50]));
    expect(back.tag).toBe('ellipse');
    expect(arcOf(back)).toEqual({ start: 0, sweep: 0.25, ratio: 0.5 });
    expect(Number(attr(back, 'cx'))).toBeCloseTo(50, 1);
    expect(localBox(parseSvg(turned), ids(turned)[0])!.deg).toBeCloseTo(30, 6);
    const most = svg(`<ellipse cx="103.5" cy="413" rx="68.5" ry="68" ${ARC_ATTR}="20 0.75 0.469" />`);
    expect(arcOf(one(rotateNodes(rotateNodes(most, [1], 30), [1], -30)))).toEqual({ start: 20, sweep: 0.75, ratio: 0.469 });
  });
});

describe('smart selection', () => {
  const cells = [0, 1, 2, 3, 4].map((i) => `<rect x="${(i % 3) * 20}" y="${Math.floor(i / 3) * 15}" width="10" height="10" />`).join('');
  const grid = svg(cells);
  const at = (s: string) => parseSvg(s).shapes.map((n) => [Number(attr(n, 'x')), Number(attr(n, 'y'))]);
  it('spaces a grid across and down', () => {
    const s = spacingIn(grid, ids(grid), 0.1)!;
    expect([s.axis, s.gapX, s.gapY]).toEqual(['grid', 10, 5]);
    expect(at(respace(grid, s, 2, 'x'))[2]).toEqual([24, 0]);
    expect(at(respace(grid, s, 2, 'y'))[3]).toEqual([0, 12]);
  });
  it('swaps in a grid, moves along in a row', () => {
    const g = spacingIn(grid, ids(grid), 0.1)!;
    const out = at(reorder(grid, g, 0, 4));
    expect([out[0], out[4]]).toEqual([
      [20, 15],
      [0, 0],
    ]);
    const row = svg('<rect x="0" y="0" width="10" height="10" /><rect x="15" y="0" width="20" height="10" /><rect x="40" y="0" width="10" height="10" />');
    const s = spacingIn(row, ids(row), 0.1)!;
    expect(at(reorder(row, s, 0, 2)).map((p) => p[0])).toEqual([40, 0, 25]);
    expect(nearestItem(s, [44, 3])).toBe(2);
  });
  it('keeps the gaps when two of different sizes swap in a grid', () => {
    const g = svg(
      '<rect x="0" y="0" width="10" height="10" /><rect x="15" y="0" width="10" height="10" /><rect x="0" y="15" width="10" height="10" /><rect x="15" y="15" width="6" height="6" />',
    );
    const next = spacingIn(reorder(g, spacingIn(g, ids(g), 0.1)!, 3, 0), ids(g), 0.1);
    expect([next?.gapX, next?.gapY]).toEqual([5, 5]);
  });
  it('tidies uneven layers into even ones', () => {
    const s = svg('<rect x="0" y="0" width="10" height="10" /><rect x="13" y="1" width="10" height="10" /><rect x="40" y="0" width="10" height="10" />');
    expect(spacingIn(tidyNodes(s, ids(s), 1), ids(s), 0.1)).not.toBeNull();
  });
});

describe('SVG export with layer names', () => {
  it('writes each name once, as an id, and only when asked', () => {
    const s = svg('<g data-name="My icon"><rect data-name="Dot" width="4" height="4" /><rect data-name="Dot" x="9" width="4" height="4" /></g>');
    expect([...exportSvg(parseSvg(s), { names: 'id' }).matchAll(/ id="([^"]*)"/g)].map((m) => m[1])).toEqual(['My-icon', 'Dot', 'Dot_2']);
    expect(exportSvg(parseSvg(s))).not.toMatch(/ id=|data-name/);
    // A picked layer is cropped out first (names kept), then exported.
    expect(exportSvg(parseSvg(exportSvg(parseSvg(s), { names: 'keep' })), { names: 'id' })).toContain('id="Dot_2"');
    const rows = [
      { format: 'svg' as const, size: '1x', ids: true },
      { format: 'svg' as const, size: '2x', suffix: '-a b', ids: true },
    ];
    expect(exportRowsOf(exportRowsValue(rows)!)).toEqual(rows);
  });
});

describe('sizes and matching', () => {
  it('reads typed export sizes', () => {
    expect(['2x', '1.5', '512w', '64h', '800px', 'abc', '0'].map(typedSize)).toEqual(['2x', '1.5x', '512', '64h', '800', null, null]);
    expect(pixelSize('<svg viewBox="0 0 200 100"/>', '64h')).toEqual({ w: 128, h: 64 });
    expect(pixelSize('<svg viewBox="0 0 25 25"/>', '0.5x')).toEqual({ w: 13, h: 13 });
    expect(nextSize(new Set(['1x', '2x']))).toBe('3x');
    expect(exportRowsOf('png 64h;svg 1x')).toHaveLength(2);
  });
  it('keeps the shape of a locked layer', () => {
    const s = svg(`<rect width="20" height="10" ${KEEP_ATTR}="1" />`);
    expect(keepRatio(parseSvg(s), ids(s), 20, 10, 40, 10, 'w')).toEqual([40, 20]);
  });
  it('selects layers with the same effect', () => {
    const s = svg('<g data-mvs-live="blur:2"><rect width="5" height="5" /></g><g data-mvs-live="blur:2"><circle r="5" /></g><rect width="9" height="9" />');
    expect(selectSame(s, [ids(s)[0]], 'effect')).toEqual(ids(s).slice(0, 2));
    expect(selectSame(s, [ids(s)[2]], 'effect')).toEqual([ids(s)[2]]);
  });
});

describe('strokes per side, miters and dashes', () => {
  const box = svg('<rect x="10" y="10" width="40" height="20" stroke="#000" />');
  const dash = (s: string) => attr(one(s), 'stroke-dasharray');
  it('draws only the sides that are on', () => {
    const noTop = setSides(box, ids(box), 'top', false);
    expect(dash(noTop)).toBe('0 40 80 0');
    const only = setSides(setSides(noTop, ids(box), 'right', false), ids(box), 'left', false);
    expect(dash(only)).toBe('0 60 40 20');
    expect(sidesOf(one(only))).toEqual(['bottom']);
    const wide = refreshSides(setAttrsOn(only, ids(box), { width: '100' }));
    expect(dash(wide)).toBe('0 120 100 20');
    const all = ['top', 'right', 'left'].reduce((s, k) => setSides(s, ids(s), k as 'top', true), only);
    expect(dash(all)).toBeUndefined();
  });
  it('reads miter angles and dash patterns', () => {
    expect(miterAngle(4)).toBeCloseTo(28.96, 2);
    expect(miterLimit(miterAngle(7))).toBeCloseTo(7, 6);
    expect(['4, 2, 1', '0', 'x', ''].map(dashPattern)).toEqual(['4 2 1', null, null, null]);
  });
});

describe('names, words and components', () => {
  it('renames by pattern, with padded numbers', () => {
    const r = { to: '$&-$nn', match: '(\\w+)\\d', replace: '$1', start: 9 };
    expect(batchNames(['Icon1', 'Icon2'], { ...r, regex: true })).toEqual(['Icon-09', 'Icon-10']);
    expect(batchNames(['a'], { to: '', match: '(', replace: 'b', start: 1, regex: true })).toEqual(['a']);
  });
  it('replaces words as asked', () => {
    const r = { find: 'cat', replace: '$&', matchCase: false, whole: true };
    expect(replaceIn('Cat, concat, cat.', r)).toBe('$&, concat, $&.');
    expect(replaceIn('Cat cat', { ...r, matchCase: true })).toBe('Cat $&');
  });
  it('pushes an instance back to its main', () => {
    const s = svg('<rect x="0" y="0" width="10" height="10" fill="#f00" />');
    const made = makeSymbol(s, ids(s));
    const two = placeInstance(made.source, made.select!, 20, 0);
    const doc = parseSvg(two.source);
    const inst = doc.shapes.filter((n) => two.select!.includes(n.id))[0];
    const own = refreshSymbols(setAttrsOn(two.source, [inst.id], { fill: '#00f' }));
    const mine = drawnOf(own, [inst.id])!;
    const out = refreshSymbols(pushToMain(own, mine.key, mine.inner));
    expect(parseSvg(out).shapes.map((n) => attr(n, 'fill'))).toEqual(['#00f', '#00f']);
    expect(parseSvg(out).nodes.filter((n) => attr(n, INSTANCE_ATTR)).length).toBe(1);
  });
});
