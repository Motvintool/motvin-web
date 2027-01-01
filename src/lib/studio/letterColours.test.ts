import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { listColors, replaceColor, translateNodes } from './edit';
import { sideDrawing } from './strokeSide';
import { tintsOf, TINTS_ATTR } from './letterColours';
import { DEFAULT_GRADIENT, gradientAt, letterGradient } from './logo';
import { restyleLetters } from './styles';
import { addVariable, refreshVariables } from './variables';
import { exportSvg } from './share';
import { attr, parseSvg } from './svgDoc';
import {
  addText,
  DEFAULT_TEXT,
  layoutText,
  lettersStyle,
  loadFont,
  oneColour,
  outlineText,
  retext,
  setText,
  styleLetters,
  textOf,
  type LogoText,
} from './text';

const font = () => loadFont(DEFAULT_TEXT.font, (file) => readFile(`public${file}`).then((b) => new Uint8Array(b).buffer));
const blank = '<svg viewBox="0 0 512 512"></svg>';
const RED = '#ff0000';

async function made(change: (t: LogoText) => LogoText, text = 'Hello AVA world') {
  const f = await font();
  const first = addText(blank, f, { ...DEFAULT_TEXT, size: 40, text }, [20, 50]);
  const id = first.select![0];
  const now = (s: string) => textOf(parseSvg(s).nodes[id])!;
  const source = setText(first.source, id, f, change(now(first.source)));
  return { f, id, now, plain: first.source, source };
}

describe('letters in colours of their own', () => {
  it('colours a word without moving a letter', async () => {
    const { id, plain, source, now } = await made((t) => styleLetters(t, 6, 8, { color: RED }));
    // (Even in the middle of a kerned word.)
    expect(attr(parseSvg(source).nodes[id], 'd')).toBe(attr(parseSvg(plain).nodes[id], 'd'));
    expect(now(source).runs).toEqual([{ from: 6, to: 8, color: RED }]);
    expect(tintsOf(parseSvg(source).nodes[id])!.tints).toHaveLength(1);
    expect(lettersStyle(now(source), 0, 15).mixed.has('color')).toBe(true);
  });

  it('exports each colour as its own path, with its opacity', async () => {
    const { source } = await made((t) => styleLetters(t, 0, 5, { color: '#ff000080' }));
    const out = exportSvg(parseSvg(source));
    expect(out.match(/<path/g)).toHaveLength(2);
    expect(out).toContain('fill="#ff0000"');
    expect(out).toMatch(/fill-opacity="0\.50\d*"/);
    expect(out).not.toContain('data-mvs');
  });

  it('keeps the colours when the text moves, and new letters follow the one before them', async () => {
    const { f, id, now, source } = await made((t) => styleLetters(t, 0, 5, { color: RED }));
    const moved = translateNodes(source, [id], 30, 12);
    expect(tintsOf(parseSvg(moved).nodes[id])!.tints[0].hex).toBe(RED);
    const typed = setText(moved, id, f, retext(now(moved), 'Hello! AVA world'));
    expect(now(typed).runs).toEqual([{ from: 0, to: 6, color: RED }]);
  });

  it('makes one colour on every letter the layer’s fill', async () => {
    const { id, source, now } = await made((t) => styleLetters(t, 0, t.text.length, { color: RED }));
    const n = parseSvg(source).nodes[id];
    expect(attr(n, 'fill')).toBe(RED);
    expect(now(source).runs).toBeUndefined();
    expect(attr(n, TINTS_ATTR) || '').toBe('');
  });

  it('gives letters back the text’s colour, and + makes mixed text one colour', async () => {
    const { f, id, now, source } = await made((t) => styleLetters(styleLetters(t, 0, 5, { color: RED }), 6, 9, { size: 60 }));
    const back = setText(source, id, f, styleLetters(now(source), 0, 5, { color: '' }));
    expect(now(back).runs).toEqual([{ from: 6, to: 9, size: 60 }]);
    const one = parseSvg(oneColour(source, [id], true)).nodes[id];
    expect(attr(one, 'fill')).toBe(RED);
    expect(tintsOf(one)).toBeNull();
    expect(textOf(one)!.runs).toEqual([{ from: 6, to: 9, size: 60 }]);
  });

  it('gives an underline its own colour, or its letters’', async () => {
    const f = await font();
    const t: LogoText = { ...DEFAULT_TEXT, size: 40, text: 'Hello you', decoration: 'underline' };
    const own = layoutText(f, { ...t, decoColor: '#00ff00' }, [0, 0]);
    expect(own.tints).toMatch(/;#00ff00 /);
    const letters = layoutText(f, styleLetters(t, 0, 5, { color: RED }), [0, 0]);
    // The red letters and their stretch of the line.
    expect(letters.tints.split(',').length).toBeGreaterThan(1);
  });

  it('lists the colours with the drawing’s, and changes them there', async () => {
    const { id, now, source } = await made((t) => styleLetters(t, 0, 5, { color: '#ff000080' }));
    const use = listColors(parseSvg(source)).find((c) => c.value === RED)!;
    const next = replaceColor(source, use, '#0000ff');
    expect(now(next).runs![0].color).toBe('#0000ff80');
    expect(tintsOf(parseSvg(next).nodes[id])!.tints[0].hex).toBe('#0000ff');
  });

  it('becomes a group with a path for each colour when it’s outlined', async () => {
    const { id, source } = await made((t) => styleLetters(t, 0, 5, { color: RED }));
    const doc = parseSvg(outlineText(source, [id]));
    expect(doc.nodes[id].tag).toBe('g');
    expect(doc.shapes.map((s) => attr(s, 'fill'))).toEqual(['currentColor', RED]);
    expect(doc.shapes.some((s) => textOf(s))).toBe(false);
  });

  it('draws its stroke once, over all its letters', async () => {
    const { id, source } = await made((t) => styleLetters(t, 0, 5, { color: RED }));
    const doc = parseSvg(source.replace('stroke="none"', 'stroke="#0000ff" stroke-width="2"'));
    const n = doc.nodes[id];
    const kids = sideDrawing(doc, n, 'path', n.attrs.filter((a) => !a.name.startsWith('data-')).map((a) => [a.name, a.value]))!.kids; // prettier-ignore
    const of = (k: string) => kids.map((p) => p.attrs.find(([name]) => name === k)?.[1]);
    expect(of('stroke')).toEqual(['none', 'none', '#0000ff']);
    expect(of('fill')).toEqual(['currentColor', RED, 'none']);
  });

  it('takes a gradient that spreads over the whole text, changed in place', async () => {
    const { f, id, now, source } = await made((t) => t);
    const g = { ...DEFAULT_GRADIENT, angle: 0 };
    const one = letterGradient(source, id, g, null);
    const on = setText(one.source, id, f, styleLetters(now(one.source), 0, 5, { color: one.paint }));
    expect(attr(parseSvg(on).nodes[id], 'fill')).toBe('currentColor');
    const out = exportSvg(parseSvg(on));
    expect(out).toMatch(/fill="url\(#mvs-g1\)"/);
    expect(out).toContain('<linearGradient id="mvs-g1"');
    const two = letterGradient(on, id, { ...g, angle: 90 }, one.paint);
    expect(two.paint).toBe(one.paint);
    expect(gradientAt(parseSvg(two.source), two.paint)!.angle).toBe(90);
  });

  it('can have no fill', async () => {
    const { source } = await made((t) => styleLetters(t, 0, 5, { color: 'none' }));
    expect(exportSvg(parseSvg(source)).match(/<path/g)).toHaveLength(1);
  });

  it('follows a colour variable and a colour style', async () => {
    const { model, id: v } = addVariable({ collections: [], vars: [] }, '#ff0000', { name: 'Red' });
    const { id, now, source } = await made((t) => styleLetters(styleLetters(t, 0, 5, { color: `#ff0000@v:${v}` }), 6, 9, { color: '#00ff00@s:abc' }));
    const blue = refreshVariables(source, { ...model, vars: model.vars.map((x) => ({ ...x, values: Object.fromEntries(Object.keys(x.values).map((k) => [k, { color: '#0000ff' }])) })) }); // prettier-ignore
    expect(now(blue).runs![0].color).toBe(`#0000ff@v:${v}`);
    expect(tintsOf(parseSvg(blue).nodes[id])!.tints.map((x) => x.hex)).toEqual(['#0000ff', '#00ff00']);
    expect(now(restyleLetters(blue, { id: 'abc', name: 'Pink', color: '#ff00ff' })).runs![1].color).toBe('#ff00ff@s:abc');
    // The variable goes: the colour stays.
    expect(now(refreshVariables(blue, { ...model, vars: [] })).runs![0].color).toBe('#0000ff');
  });
});
