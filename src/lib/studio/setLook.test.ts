import { expect, test } from 'vitest';
import { canvasSvg, setArea } from './canvasView';
import { selectionBounds, shapesWithin } from './edit';
import { placeNew, setAt, setPlaces, shiftVariants, turnSet } from './setBox';
import { asOne, effectsText, setEffects, setWraps } from './setLook';
import { exportSvg } from './share';
import { attr, parseSvg } from './svgDoc';
import { mastersOf, pushToMain, refreshSymbols } from './symbols';

const variant = (key: string, y: number, look = '') =>
  `<g data-mvs-symbol="${key}" data-mvs-set="s" data-mvs-set-name="Button" data-mvs-variant="Size=${key}" data-mvs-set-box="0 0 60 100"${look && ` data-mvs-set-look="${look}"`}><rect x="20" y="${y}" width="20" height="10" fill="#f00" /></g>`;
const board = (look = '', extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">${variant('a', 20, look)}${extra}${variant('b', 50, look)}</svg>`;
const loose = (key: string, y: number, look = '') => ({
  id: key,
  x: 20,
  y,
  w: 20,
  h: 10,
  free: true,
  source: `<svg width="20" height="10" viewBox="20 ${y} 20 10" overflow="visible">${variant(key, y, look)}</svg>`,
});
const shadow = effectsText([
  { kind: 'soft', dx: 0, dy: 4, r: 2, color: '#000000', opacity: 0.25 },
  { kind: 'blur', r: 1 },
])!;

test('effects are kept in the look and read back', () => {
  expect(shadow).not.toContain(';');
  expect(setEffects({ effects: shadow }).map((e) => e.kind)).toEqual(['soft', 'blur']);
  expect(asOne({ fill: '#fff' })).toBe(false);
  expect(asOne({ opacity: '0.5' })).toBe(true);
});

test("a set's fill, stroke, opacity and effects are exported once, round all its variants", () => {
  const svg = exportSvg(parseSvg(board(`fill=#00ff00;stroke=#0000ff;width=2;radius=8;opacity=0.5;effects=${shadow}`, '<circle cx="150" cy="150" r="5" />')));
  expect(svg.match(/#00ff00/g)).toHaveLength(1);
  expect(svg).toMatch(/<g opacity="0.5" filter="url\(#set-s-fx\)">\s*<rect x="0" y="0" width="60" height="100" rx="8" fill="#00ff00"/);
  expect(svg).toMatch(/stroke="#0000ff" stroke-width="2"/);
  // Both variants are in the group, the circle between them isn't.
  const group = svg.slice(svg.indexOf('<g opacity'), svg.indexOf('stroke="#0000ff"'));
  expect(group.match(/fill="#f00"/g)).toHaveLength(2);
  expect(group).not.toContain('circle');
  expect(exportSvg(parseSvg(board()))).not.toContain('opacity');
});

test('an unsafe colour in a look is left out', () => {
  expect(exportSvg(parseSvg(board('fill=url(https://x.test/a)')))).not.toContain('x.test');
});

test('only a fill at the back is left to the editor to draw', () => {
  expect(setWraps(parseSvg(board('fill=#fff')))[0].plain).toBe(true);
  expect(setWraps(parseSvg(board('fill=#fff;opacity=0.4')))[0].plain).toBe(false);
});

test("instances don't get the set's opacity or effects", () => {
  expect(mastersOf(board(`opacity=0.5;effects=${shadow}`)).get('a')!.inner).toBe(mastersOf(board()).get('a')!.inner);
});

test('a loose set goes out as one picture', () => {
  const list = [loose('a', 20, 'fill=#00ff00;opacity=0.5'), loose('b', 50, 'fill=#00ff00;opacity=0.5')];
  const [s] = setPlaces(list);
  const [x1, y1, x2, y2] = setArea(s);
  expect([x1, y1, x2, y2]).toEqual([0, 0, 60, 100]);
  const svg = canvasSvg(list, [x1, y1, x2 - x1, y2 - y1]);
  expect(svg.match(/#00ff00/g)).toHaveLength(1);
  expect(svg.match(/opacity="0.5"/g)).toHaveLength(1);
  expect(svg.match(/fill="#f00"/g)).toHaveLength(2);
});

test('turning a set turns its variants round its middle, and not their instances', () => {
  const src = board('', '<g data-mvs-instance="a" transform="translate(100 0)" data-name="Button"><g data-mvs-made="symbol"></g></g>');
  const before = refreshSymbols(src);
  const frame = { id: 'f', x: 0, y: 0, source: before };
  const [s] = setPlaces([frame]);
  const next = turnSet([frame], s, 90);
  const [t] = setPlaces(next);
  expect(t.angle).toBe(90);
  expect(t.rect).toEqual(s.rect);
  // Its middle is 30,50: the first variant (30,25) goes to 55,50.
  expect(t.mains[0].rect.map(Math.round)).toEqual([50, 40, 60, 60]);
  expect(t.mains[0].flat.map((v) => Math.round(v))).toEqual([20, 20, 40, 30]);
  // The instance is where it was, still upright, at any angle.
  const inst = (x: string) => {
    const d = parseSvg(x);
    const n = d.nodes.find((k) => attr(k, 'data-mvs-instance'))!;
    const ids = shapesWithin(d, n);
    return [d.nodes[ids[0]].tag, ...selectionBounds(d, ids)!.map((v) => Math.round(v * 100) / 100)];
  };
  expect(inst(before)).toEqual(['rect', 120, 20, 140, 30]);
  expect(inst(refreshSymbols(next[0].source))).toEqual(inst(before));
  const slanted = turnSet([frame], s, 30)[0].source;
  expect(inst(refreshSymbols(slanted))).toEqual(inst(before));
  // An instance's changes pushed to its main: the main stays turned.
  const pushed = pushToMain(slanted, 'a', mastersOf(slanted).get('a')!.inner.replace('#f00', '#0f0'));
  expect(pushed).toContain('#0f0');
  setPlaces([{ ...frame, source: pushed }])[0].mains[0].flat.forEach((v, i) => expect(v).toBeCloseTo([20, 20, 40, 30][i], 1));
  // And back.
  const back = turnSet(next, t, -90);
  expect(setPlaces(back)[0].angle).toBe(0);
  expect(back[0].source).not.toContain('data-mvs-turned');
});

test('at any angle: points, gaps and new variants follow its own sides', () => {
  const list = [loose('a', 20), loose('b', 50)];
  const turned = turnSet(list, setPlaces(list)[0], 30);
  const [s] = setPlaces(turned);
  s.mains.forEach((m, i) => m.flat.forEach((v, j) => expect(v).toBeCloseTo([20, 20 + i * 30, 40, 30 + i * 30][j], 1)));
  // The straight box's corner isn't in the turned one.
  expect(setAt([s], [1, 1])).toBe(null);
  expect(setAt([s], [30, 50])).toBe(s);
  const moved = setPlaces(shiftVariants(turned, s, new Map([['b', [0, 10]]])))[0];
  expect(moved.mains[1].flat[1]).toBeCloseTo(60, 1);
  expect(moved.mains[1].flat[0]).toBeCloseTo(20, 1);
  const three = [...turned, { ...turned[0], id: 'c', source: turned[0].source.replace('data-mvs-symbol="a"', 'data-mvs-symbol="c"') }];
  const placed = setPlaces(placeNew(three, 's', '', 'a', 'c'))[0];
  const [b, c] = ['b', 'c'].map((k) => placed.mains.find((m) => m.key === k)!.flat);
  expect(c[1] - b[3]).toBeCloseTo(20, 0);
  expect(c[0]).toBeCloseTo(b[0], 1);
});
