import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { setAttrsOn } from './edit';
import { readFontName } from './fontNames';
import { countUsing, loadSwaps, replaceFonts } from './replaceFonts';
import { TEXT_STYLE_ATTR } from './styles';
import { attr, parseSvg } from './svgDoc';
import { makeSymbol, placeInstance, refreshSymbols, mastersOf } from './symbols';
import { addText, DEFAULT_TEXT, loadFont, textFrame, textOf, type LogoText } from './text';

const read = async (file: string) => {
  const buf = await readFile(path.join(process.cwd(), 'public', file));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};
const MISSING = 'own-n:Avenir%20Heavy';
const OTHER = 'own-n:Futura%20Bold';
const swaps = { [MISSING]: 'geist' };
const none = () => false;
const texts = (s: string) => parseSvg(s).nodes.filter((n) => textOf(n));
const only = (s: string) => texts(s)[0];

/** A text drawn with a font that this computer no longer has: only its note names it. */
async function words(t: Partial<LogoText> = {}, font = MISSING, src = '<svg viewBox="0 0 512 512"></svg>', at: [number, number] = [40, 60]) {
  const made = addText(src, await loadFont('zt-nature', read), { ...DEFAULT_TEXT, font: 'zt-nature', text: 'Motvin', size: 48, ...t }, at).source;
  return made.replaceAll('data-mvs-font="zt-nature"', `data-mvs-font="${font}"`);
}

describe('Replace fonts, like Figma’s', () => {
  beforeAll(async () => {
    await Promise.all([loadFont('geist', read), loadFont('zt-nature', read)]);
  });

  it('redraws the text in the new font, at its place, size and colour', async () => {
    const src = setAttrsOn(await words(), [only(await words()).id], { fill: '#ff0000' });
    await loadSwaps([src], swaps);
    const [out] = replaceFonts([src], swaps, none);
    const [was, now] = [only(src), only(out)];
    expect(textOf(now)).toMatchObject({ font: 'geist', text: 'Motvin', size: 48 });
    expect(attr(now, 'd')).not.toBe(attr(was, 'd'));
    expect(attr(now, 'fill')).toBe('#ff0000');
    expect(textFrame(now).x).toBeCloseTo(textFrame(was).x, 1);
    expect(textFrame(now).y).toBeCloseTo(textFrame(was).y, 1);
  });

  it('changes the whole file, and leaves texts in other fonts as they are', async () => {
    const [a, b, plain] = [await words(), await words({ text: 'Two' }), await words({}, 'zt-nature')];
    await loadSwaps([a, b, plain], swaps);
    expect(countUsing([a, b, plain], swaps)).toBe(2);
    const out = replaceFonts([a, b, plain], swaps, none);
    expect(countUsing(out, swaps)).toBe(0);
    expect(out[2]).toBe(plain);
  });

  it('changes only the letters that use it', async () => {
    const src = await words({ runs: [{ from: 0, to: 2, font: MISSING, size: 60 }] }, 'zt-nature');
    await loadSwaps([src], swaps);
    const t = textOf(only(replaceFonts([src], swaps, none)[0]))!;
    expect(t.font).toBe('zt-nature');
    expect(t.runs).toEqual([{ from: 0, to: 2, font: 'geist', size: 60 }]);
  });

  it('leaves a text that also needs another missing font', async () => {
    const src = await words({ runs: [{ from: 0, to: 2, font: OTHER }] });
    await loadSwaps([src], swaps);
    expect(replaceFonts([src], swaps, none)[0]).toBe(src);
    expect(countUsing(replaceFonts([src], { ...swaps, [OTHER]: 'zt-nature' }, none), { ...swaps, [OTHER]: 'zt-nature' })).toBe(0);
  });

  it('keeps the link to the file’s own text style only, and drops font variables', async () => {
    const plain = await words();
    const src = setAttrsOn(plain, [only(plain).id], { [TEXT_STYLE_ATTR]: 't1', 'data-mvs-font-family-var': 'v1', 'data-mvs-font-size-var': 'v2' });
    const kept = only(replaceFonts([src], swaps, (id) => id === 't1')[0]);
    expect(attr(kept, TEXT_STYLE_ATTR)).toBe('t1');
    expect(attr(kept, 'data-mvs-font-family-var')).toBeUndefined();
    expect(attr(kept, 'data-mvs-font-size-var')).toBe('v2');
    expect(attr(only(replaceFonts([src], swaps, none)[0]), TEXT_STYLE_ATTR)).toBeUndefined();
  });

  it('instances follow their main, here and on other artboards, and keep following it after', async () => {
    const plain = await words();
    const main = makeSymbol(plain, [only(plain).id]);
    const both = placeInstance(main.source, main.select!, 0, 200).source;
    const away = both.replace(/<g[^>]*data-mvs-symbol[\s\S]*?<\/g>/, '');
    expect(texts(both)).toHaveLength(2);
    expect(texts(away)).toHaveLength(1);
    await loadSwaps([both], swaps);
    const [out, far] = replaceFonts([both, away], swaps, none);
    expect([...texts(out), ...texts(far)].map((n) => textOf(n)!.font)).toEqual(['geist', 'geist', 'geist']);
    // A later change to the main still reaches them.
    const again = setAttrsOn(out, [texts(out)[0].id], { fill: '#00ff00' });
    expect(texts(refreshSymbols(again)).map((n) => attr(n, 'fill'))).toEqual(['#00ff00', '#00ff00']);
    expect(attr(only(refreshSymbols(far, mastersOf(again))), 'fill')).toBe('#00ff00');
    // Only the library has its main: replaced on its own, and it stays so.
    const lib = mastersOf(both);
    const [alone] = replaceFonts([away], swaps, none, lib);
    expect(textOf(only(refreshSymbols(alone, lib)))!.font).toBe('geist');
  });
});

it('reads the weight and lean from a whole font name', () => {
  expect(readFontName('Avenir Heavy')).toEqual({ weight: 850, italic: false });
  expect(readFontName('Open Sans Semi Bold Italic')).toEqual({ weight: 600, italic: true });
  expect(readFontName('Poppins-Bold')).toEqual({ weight: 700, italic: false });
  expect(readFontName('Avenir Next')).toEqual({ weight: 400, italic: false });
  expect(readFontName('Black')).toEqual({ weight: 400, italic: false });
});
