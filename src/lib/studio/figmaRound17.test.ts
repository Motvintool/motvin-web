import { describe, expect, it } from 'vitest';
import { exportRowsOf, exportRowsValue } from './assets';
import {
  cutPath,
  cutPoints,
  isDivider,
  makeSymbols,
  packNodes,
  rotateBy,
  smartQuote,
  smoothJoin,
  stepFrame,
  stepPage,
  swapForPicture,
  thumbBg,
  thumbSource,
  unlockAll,
} from './commands';
import { selectionBounds } from './edit';
import { exportSvg } from './share';
import { clickLayer, drawnReach, drillLayer, parentLayer, selectedLayer, siblingLayer } from './edit';
import { attr, nameOf, parseSvg } from './svgDoc';
import { liveValue, parseLive } from './warp';

const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">\n  ${inner}\n</svg>`;
const at = (src: string, name: string) => parseSvg(src).nodes.find((n) => attr(n, 'data-name') === name)!;

describe('Figma’s smaller commands', () => {
  const two = svg('<rect data-name="A" x="10" y="10" width="20" height="10" />\n  <rect data-name="B" x="50" y="40" width="10" height="30" />');
  const ids = [at(two, 'A').id, at(two, 'B').id];

  it('rotates a quarter about the middle of the pick', () => {
    const out = rotateBy(two, [ids[0]], 90);
    expect(selectionBounds(parseSvg(out), [ids[0]])!.map(Math.round)).toEqual([15, 5, 25, 25]);
    expect(selectionBounds(parseSvg(rotateBy(two, ids, 180)), ids)!.map(Math.round)).toEqual([10, 10, 60, 70]);
  });
  it('packs with no gap', () => {
    const h = parseSvg(packNodes(two, ids, 'h'));
    expect(selectionBounds(h, [ids[1]])!.slice(0, 2)).toEqual([30, 40]);
    const v = parseSvg(packNodes(two, ids, 'v'));
    expect(selectionBounds(v, [ids[1]])!.slice(0, 2)).toEqual([50, 20]);
  });
  it('unlocks everything, groups too', () => {
    const out = unlockAll(svg('<g data-locked="true"><rect data-locked="true" width="5" height="5" /></g>'));
    expect(out).not.toContain('data-locked');
    expect(unlockAll(two)).toBe(two);
  });
  it('makes a component of each layer', () => {
    const out = makeSymbols(two, ids);
    const mains = parseSvg(out.source).nodes.filter((n) => attr(n, 'data-mvs-symbol') !== undefined);
    expect(mains).toHaveLength(2);
    expect(new Set(mains.map((n) => attr(n, 'data-mvs-symbol'))).size).toBe(2);
  });
  it('puts a picture where the layers were, at their depth', () => {
    const three = two.replace('</svg>', '  <circle data-name="Top" cx="20" cy="15" r="4" />\n</svg>');
    const out = swapForPicture(three, [ids[0]], 'data:image/png;base64,AA==', { w: 40, h: 20 }, [10, 10, 20, 10]);
    const doc = parseSvg(out.source);
    expect(doc.shapes.map((n) => attr(n, 'data-name'))).toEqual(['A', 'B', 'Top']);
    expect(attr(doc.nodes[out.select![0]], 'fill')).toMatch(/^url\(#/);
    expect(attr(doc.nodes[out.select![0]], 'data-name')).toBe('A');
  });
});

describe('Delete leaves a gap, like Figma', () => {
  it('in an open path', () => {
    expect(cutPath('M0 0L10 0L20 0L30 0L40 0', new Set([2]))).toBe('M0 0 10 0M30 0 40 0');
    expect(cutPath('M0 0L10 0L20 0', new Set([0]))).toBe('M10 0 20 0');
  });
  it('in a closed path: it opens, in one piece', () => {
    const d = cutPath('M0 0L10 0L10 10L0 10Z', new Set([1]));
    expect(d.match(/M/g)).toHaveLength(1);
    expect(d).not.toMatch(/z/i);
    expect(d.startsWith('M10 10')).toBe(true);
  });
  it('nothing left: the layer goes', () => {
    expect(cutPath('M0 0L10 0', new Set([1]))).toBe('');
    const src = svg('<path data-name="P" d="M0 0L10 0" />');
    expect(parseSvg(cutPoints(src, [{ id: at(src, 'P').id, key: '1:end' }])).shapes).toHaveLength(0);
  });
  it('leaves the other parts of the path alone', () => {
    expect(cutPath('M0 0L10 0L10 10ZM50 50L60 50', new Set([1]))).toContain('M50 50 60 50');
  });
});

it('Smooth join carries both lines on in a curve', () => {
  const src = svg('<path data-name="P" d="M0 0L10 0M30 20L40 20" />');
  const id = at(src, 'P').id;
  const res = smoothJoin(src, { id, key: '1:end' }, { id, key: '2:end' })!;
  const d = attr(parseSvg(res.source).nodes[res.select![0]], 'd')!;
  expect(d).toMatch(/c/i);
  expect(d.match(/M/g)).toHaveLength(1);
});

it('steps through artboards in reading order, and pages past dividers', () => {
  const f = (id: string, x: number, y: number, free = false) => ({ id, x, y, w: 10, h: 10, free });
  const list = [f('c', 0, 30), f('b', 20, 1), f('a', 0, 0), f('loose', 5, 5, true)];
  expect(stepFrame(list, 'a', false)).toBe('b');
  expect(stepFrame(list, 'b', false)).toBe('c');
  expect(stepFrame(list, 'c', false)).toBe('a');
  expect(stepFrame(list, 'a', true)).toBe('c');
  expect(stepFrame([f('x', 0, 0, true)], 'x', false)).toBeNull();
  const pages = [
    { id: '1', name: 'One', frames: [] },
    { id: '2', name: '---', frames: [] },
    { id: '3', name: 'Two', frames: [] },
  ];
  expect(isDivider(pages[1])).toBe(true);
  expect(stepPage(pages, '1', false)).toBe('3');
  expect(stepPage(pages, '3', true)).toBe('1');
  expect(stepPage(pages, '3', false)).toBeNull();
});

it('shows the artboard set as thumbnail, else the first', () => {
  const frame = { id: 'b', name: 'B', source: 'two', x: 0, y: 0 };
  expect(thumbSource({ source: 'one', frames: [frame], thumbId: 'b' })).toBe('two');
  expect(thumbSource({ source: 'one', frames: [frame], thumbId: 'gone' })).toBe('one');
  expect(thumbSource({ source: 'one', pages: [{ id: 'p', name: 'P', frames: [frame] }], thumbId: 'b' })).toBe('two');
});

it('a file’s card has the background of the page its picture is on', () => {
  const at = (id: string) => ({ id, name: id, source: id, x: 0, y: 0 });
  const pages = [
    { id: '1', name: 'One', frames: [], bg: '#ebebeb' },
    { id: '2', name: 'Two', frames: [at('b')], bg: '#101010' },
  ];
  expect(thumbBg({ frames: [at('a')], pages, pageId: '1' })).toBe('#ebebeb');
  expect(thumbBg({ frames: [at('a')], pages, pageId: '1', thumbId: 'b' })).toBe('#101010');
  expect(thumbBg({ frames: [at('a')], pages, pageId: '1', thumbId: 'a' })).toBe('#ebebeb');
  expect(thumbBg({ frames: [at('a')] })).toBeNull();
  expect(thumbBg({ pages: [{ id: '1', name: 'One', frames: [], bg: 'url(https://x.example/a.png)' }] })).toBeNull();
});

it('smart quotes only touch the quote just typed', () => {
  expect(smartQuote('', '"', 1)).toBe('“');
  expect(smartQuote('“Hi', '“Hi"', 4)).toBe('“Hi”');
  expect(smartQuote('don', "don'", 4)).toBe('don’');
  expect(smartQuote('a "b"', 'a "b"c', 6)).toBe('a "b"c');
  expect(smartQuote('', '"pasted"', 8)).toBe('"pasted"');
});

it('keeps JPG quality and the shadow’s Show behind setting', () => {
  const rows = [{ format: 'jpg' as const, size: '2x', quality: 'low' as const }];
  expect(exportRowsOf(exportRowsValue(rows)!)).toEqual(rows);
  const v = 'soft:4,8,8,#000000,0.35,0,0';
  expect(liveValue(parseLive(v))).toBe(v);
  expect(liveValue(parseLive('soft:4,8,8,#000000,0.35'))).toBe('soft:4,8,8,#000000,0.35');
});

it('names with quotes read as typed, and leave the file escaped once', () => {
  const src = svg('<rect data-name="&quot;Hi&quot; &amp; bye" width="5" height="5" />');
  expect(nameOf(parseSvg(src).shapes[0])).toBe('"Hi" & bye');
  expect(exportSvg(parseSvg(src), { names: 'keep' })).toContain('data-name="&quot;Hi&quot; &amp; bye"');
});

it('tells a group from the only layer in it', () => {
  const doc = parseSvg(svg('<g data-name="G"><path data-name="P" d="M0 0H5V5Z"/></g><path data-name="Q" d="M8 8H9V9Z"/>'));
  const [p, q] = doc.shapes;
  const g = doc.nodes[p.parent!];
  expect(selectedLayer(doc, [p.id])?.id).toBe(g.id);
  expect(selectedLayer(doc, [p.id], p.id)?.id).toBe(p.id);
  // A layer that no longer fits what's picked is ignored.
  expect(selectedLayer(doc, [q.id], p.id)?.id).toBe(q.id);
  expect(clickLayer(doc, [], p.id).id).toBe(g.id);
  expect(clickLayer(doc, [p.id], p.id, p.id).id).toBe(p.id);
  expect(clickLayer(doc, [p.id], p.id, g.id).id).toBe(g.id);
  expect(drillLayer(doc, [p.id], p.id, g.id)?.id).toBe(p.id);
  expect(parentLayer(doc, [p.id], p.id)?.id).toBe(g.id);
  expect(siblingLayer(doc, [p.id], false, g.id)?.id).toBe(q.id);
});

it('never draws a shape of no size', () => {
  expect(drawnReach('rect', [0, 0], [0.3, -0.2], 1)).toEqual([1, -1]);
  expect(drawnReach('rect', [4, 0], [4.2, 0.1], 1)).toEqual([4, 1]);
  expect(drawnReach('line', [4, 0], [4.2, 0.1], 1)).toEqual([4, 0]);
  expect(drawnReach('line', [0, 0], [0.1, -0.3], 1)).toEqual([0, -1]);
});
