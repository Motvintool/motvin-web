import { describe, expect, it } from 'vitest';
import { lineAngle, lineAt, lineOf } from './backdrop';
import { brushArt } from './boolean';
import { behindPieces, canvasSvg, layerBoxes, onlySlices, seesBehind } from './canvasView';
import { fillLayers, removeFillLayer } from './fills';
import { imageFillOf, strokeWithImage, syncFillBoxes, updateImageFill } from './imageFill';
import { joinStyles, joinVariables, libraryMasters, localVariables, makeLibrary, sameLibrary } from './libraries';
import { followEdit, sameIn } from './matching';
import { exportSvg } from './share';
import { ownBrushStyle, parseStrokeStyle, strokeStyleValue, styledStroke } from './strokeStyle';
import { attr, parseSvg } from './svgDoc';
import { mastersOf, refreshSymbols } from './symbols';
import { setAttrsOn, translateNodes } from './edit';
import { parseLive, liveValue } from './warp';

const board = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">${inner}</svg>`;
const PIC = 'data:image/png;base64,iVBORw0KGgo=';
const none = { colour: [], text: [], effect: [] };

describe('blur and glass', () => {
  it('turns a blur to any angle and back', () => {
    for (const a of [0, 30, 90, 145, 200, 300]) expect(lineAngle(lineAt(a, 40, 80), 40, 80)).toBeCloseTo(a, 0);
    expect(lineAngle(lineOf({ dir: 'down' } as never), 10, 10)).toBe(0);
  });
  it('keeps both in the note', () => {
    const list = [
      { kind: 'blur', r: 2, to: 9, line: [0.1, 0.2, 0.8, 0.9] },
      { kind: 'glass', r: 2, angle: 315, light: 80, refraction: 60, depth: 20, dispersion: 50 },
    ] as never[];
    expect(parseLive(liveValue(list))).toEqual(list.map((e) => expect.objectContaining(e)));
  });
});

describe('the whole canvas', () => {
  const at = (id: string, source: string, x: number, free = false) => ({ id, source, x, y: 0, w: 100, h: 100, free });
  it('knows what sees behind it', () => {
    expect(seesBehind('<g data-mvs-live="soft:1;backdrop:4">')).toBe(true);
    expect(seesBehind('<g data-mvs-live="soft:1">')).toBe(false);
  });
  it('places what is under a layer in its own units', () => {
    const p = behindPieces(
      at('a', board('<rect />').replace('0 0 100 100', '0 0 50 50'), 100),
      [at('b', board(''), 40), at('far', board(''), 5000)],
      '#222222',
      () => 'x',
    );
    expect(p).toHaveLength(2);
    expect(Object.fromEntries(p[1].attrs)).toMatchObject({ x: '-30', width: '50' });
  });
  it('cuts a slice out of everything under it, ids kept apart', () => {
    const g = board(
      '<defs><linearGradient id="g"><stop offset="0" stop-color="#ff0000" /></linearGradient></defs><rect width="100" height="100" fill="url(#g)" />',
    );
    const out = canvasSvg([at('a', g, 0), at('b', g, 100, true)], [50, 10, 100, 40]);
    expect(out).toContain('viewBox="50 10 100 40"');
    expect(out).toContain('url(#s0-g)');
    expect(out).toContain('url(#s1-g)');
    expect(out.match(/<clipPath/g)).toHaveLength(1);
  });
  it('keeps a background blur in a slice', () => {
    const blurred = board('<g data-mvs-live="backdrop:6"><rect width="100" height="100" fill="#ffffff" fill-opacity="0.2" /></g>');
    const out = canvasSvg([at('a', board('<rect width="100" height="100" fill="#ff0000" />'), 0), at('b', blurred, 0, true)], [0, 0, 100, 100]);
    expect(out).not.toContain('<image');
    expect(out.match(/fill="#ff0000"/g)).toHaveLength(2);
    // The export's own second pass keeps it.
    expect(exportSvg(parseSvg(out)).match(/fill="#ff0000"/g)).toHaveLength(2);
    expect(out).toContain('feGaussianBlur');
  });
  it('knows a drawing that is only slices', () => {
    expect(onlySlices(board('<rect data-mvs-shape="slice" x="1" />'))).toBe(true);
    expect(onlySlices(board('<rect data-mvs-shape="slice" x="1" /><path d="M0 0" />'))).toBe(false);
  });
});

describe('matching layers', () => {
  const a = board('<g data-name="Bell"><path data-name="Body" d="M10 10H20V20H10Z" fill="#111111" /></g>');
  const b = board(
    '<rect x="1" y="1" width="2" height="2" fill="#111111" /><g data-name="Bell"><path data-name="Body" d="M40 40H60V60H40Z" fill="#222222" /></g>',
  );
  const id = parseSvg(a).shapes[0].id;
  it('finds them by name and group, or by look', () => {
    const d = parseSvg(b);
    expect(sameIn(a, id, 'layer', b).map((i) => attr(d.nodes[i], 'data-name'))).toEqual(['Body']);
    expect(sameIn(a, id, 'fill', b).map((i) => d.nodes[i].tag)).toEqual(['rect']);
  });
  it('gives them the same change', () => {
    const there = sameIn(a, id, 'layer', b);
    const red = setAttrsOn(a, [id], { fill: '#ff0000' });
    const out = followEdit(a, red, [id], b, there);
    expect(out.match(/#ff0000/g)).toHaveLength(1);
    expect(out).toContain('fill="#111111"');
    const moved = followEdit(a, translateNodes(a, [id], 5, 0), [id], b, there);
    expect(layerBoxes(moved, there)[0][0]).toBeCloseTo(0.45);
    expect(followEdit(a, a, [id], b, there)).toBe(b);
  });
});

describe('pictures on strokes', () => {
  const src = board('<path d="M20 20H60V60H20Z" fill="none" stroke="#000000" stroke-width="10" />');
  const id = parseSvg(src).shapes[0].id;
  const made = strokeWithImage(src, [id], PIC, { w: 30, h: 20 });
  const layerOf = (s: string) => fillLayers(parseSvg(s), parseSvg(s).nodes[id], 'stroke')!;
  it('sits in a box round the stroke', () => {
    const d = parseSvg(made);
    expect(layerOf(made)).toHaveLength(1);
    expect(imageFillOf(d, d.nodes[layerOf(made)[0].id])?.href).toBe(PIC);
    expect(made).toMatch(/<pattern id="mvs-strokes-1" data-mvs-box="1" patternUnits="userSpaceOnUse" x="15" y="15" width="50" height="50">/);
    expect(syncFillBoxes(made)).toBe(made);
  });
  it('changes mode, is replaced and goes away', () => {
    expect(updateImageFill(made, layerOf(made)[0].id, { mode: 'tile' })).toContain('data-mvs-mode="tile"');
    const again = strokeWithImage(made, [id], 'data:image/png;base64,AAAA', { w: 5, h: 5 });
    expect(layerOf(again)).toHaveLength(1);
    const gone = removeFillLayer(made, id, layerOf(made)[0].id, 'stroke');
    expect(attr(parseSvg(gone).nodes[id], 'stroke')).toBe('none');
  });
  it('gives a copy somewhere else its own box', () => {
    const shape = /<path[^>]*>/.exec(made)![0];
    const two = syncFillBoxes(made.replace(shape, `${shape}${shape.replace('M20 20H60V60H20Z', 'M0 0H10V10H0Z')}`));
    expect(two).toContain('mvs-strokes-2');
    expect(syncFillBoxes(two)).toBe(two);
  });
});

describe('own brushes', () => {
  it('are fitted, kept in the note and drawn', async () => {
    const src = board('<path d="M10 40L50 30L90 40L50 50Z" fill="#111111" />');
    const art = (await brushArt(src, [parseSvg(src).shapes[0].id], 'stretch'))!;
    expect(art).toMatch(/^M[-\d.]+ /);
    const style = ownBrushStyle('stretch', art);
    expect(parseStrokeStyle(strokeStyleValue(style))).toEqual(style);
    const line = parseSvg(board(`<path d="M10 50H90" stroke="#000000" data-mvs-brush="${strokeStyleValue(style)}" />`)).shapes[0];
    const drawn = styledStroke(line, 8)!;
    expect(drawn.filled).toBe(true);
    const ys = [...drawn.d.matchAll(/[ML][-\d.]+ ([-\d.]+)/g)].map((m) => +m[1]);
    expect(Math.min(...ys)).toBeCloseTo(46, 1);
    expect(Math.max(...ys)).toBeCloseTo(54, 1);
    const dots = ownBrushStyle('scatter', (await brushArt(src, [parseSvg(src).shapes[0].id], 'scatter'))!);
    expect(parseStrokeStyle(strokeStyleValue(dots))).toEqual(dots);
  });
});

it('an instance from another artboard keeps the paint its main had there', () => {
  const plain = board('<g data-mvs-symbol="k9" data-name="Leaf"><path d="M0 0H9V9Z" fill="#22cc88" /></g>');
  const lined = `<svg viewBox="0 0 9 9" fill="none" stroke="currentColor" stroke-width="4"><g data-mvs-instance="k9"><g data-mvs-made="symbol"></g></g></svg>`;
  const out = refreshSymbols(lined, mastersOf(plain));
  expect(out).toMatch(/<g data-mvs-instance="k9"[^>]*stroke="none"/);
  expect(out).not.toMatch(/data-mvs-instance="k9"[^>]* fill=/);
  expect(refreshSymbols(out, mastersOf(plain))).toBe(out);
  // The same look round both: nothing to add.
  const same = lined.replace(' stroke="currentColor" stroke-width="4"', '');
  expect(refreshSymbols(same, mastersOf(plain))).not.toContain('stroke=');
});

describe('libraries', () => {
  const main = board('<g data-mvs-symbol="k1" data-name="Star"><path d="M0 0H9V9Z" fill="#111111" /></g>');
  const red = { id: 's1', name: 'Red', color: '#ff0000' };
  const vars = {
    collections: [{ id: 'c1', name: 'Brand', modes: [{ id: 'm', name: 'Mode 1' }] }],
    vars: [
      { id: 'v1', name: 'Base', collection: 'c1', values: { m: { color: '#123456' } }, hidden: true },
      { id: 'v2', name: 'Accent', collection: 'c1', values: { m: { alias: 'v1' } } },
    ],
  };
  const lib = makeLibrary({ id: 'f1', name: 'Kit' }, { styles: { ...none, colour: [red] }, variables: vars, brushes: [], sources: [main] });
  it('publish what is the file’s own, whole', () => {
    expect(lib.components.map((c) => c.name)).toEqual(['Star']);
    expect(lib.variables.vars).toEqual([expect.objectContaining({ id: 'v2', values: { m: { color: '#123456' } } })]);
    expect(sameLibrary(lib, { ...lib, at: 1, name: 'x' })).toBe(true);
  });
  it('join another file and leave it again', () => {
    const own = { id: 'o', name: 'Own', color: '#000000' };
    const joined = joinStyles({ ...none, colour: [own] }, [lib]);
    expect(joined.colour).toEqual([own, { ...red, lib: { id: 'f1', name: 'Kit' } }]);
    expect(joinStyles(joined, []).colour).toEqual([own]);
    const model = joinVariables({ collections: [], vars: [] }, [lib]);
    expect(model.vars).toHaveLength(1);
    expect(localVariables(model).vars).toHaveLength(0);
    expect(libraryMasters([lib]).get('k1')?.name).toBe('Star');
    // What came from a library isn't published again.
    expect(makeLibrary({ id: 'f2', name: 'B' }, { styles: joined, variables: model, brushes: [], sources: [] }).styles.colour).toEqual([own]);
  });
});

it('exports none of the notes', () => {
  const out = exportSvg(parseSvg(board('<path d="M0 0H9" stroke="#000000" data-mvs-brush="stretch:own,1,M0 -0.5L1 0L0 0.5Z" />')));
  expect(out).not.toContain('data-mvs');
});
