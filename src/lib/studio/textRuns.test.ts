import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSvg } from './svgDoc';
import { addText, caretLines, DEFAULT_TEXT, layoutText, lettersStyle, loadFont, retext, setText, styleLetters, textFrame, textOf, type LogoText } from './text';

const read = async (file: string) => {
  const buf = await readFile(path.join(process.cwd(), 'public', file));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};
const blank = '<svg viewBox="0 0 512 512" fill="none" stroke="currentColor"></svg>';
const t: LogoText = { ...DEFAULT_TEXT, font: 'zt-nature', text: 'Motvin', size: 100 };

describe('letters with their own style, like Figma', () => {
  it('styles some letters, says which settings differ, and joins them again', () => {
    const big = styleLetters(t, 0, 3, { size: 200 });
    expect(big.runs).toEqual([{ from: 0, to: 3, size: 200 }]);
    expect([...lettersStyle(big, 0, 6).mixed]).toEqual(['size']);
    expect(lettersStyle(big, 3, 6).style.size).toBe(100);
    const all = styleLetters(big, 3, 6, { size: 200 });
    expect(all.runs).toBeUndefined();
    expect(all.size).toBe(200);
    expect(styleLetters(big, 0, 6, { size: 50 })).toMatchObject({ size: 50, runs: undefined });
  });

  it('keeps the styles on their letters while typing', () => {
    const big = styleLetters(t, 3, 6, { size: 200 });
    expect(retext(big, 'AMotvin').runs).toEqual([{ from: 4, to: 7, size: 200 }]);
    expect(retext(big, 'Motvinx').runs).toEqual([{ from: 3, to: 7, size: 200 }]);
    expect(retext(big, 'Mot').runs).toBeUndefined();
    expect(retext(t, 'Motvin!', { size: 20 }).runs).toEqual([{ from: 6, to: 7, size: 20 }]);
  });

  it('lays them out on one baseline, in the tallest line height, and keeps them in the file', async () => {
    const font = await loadFont('zt-nature', read);
    const plain = layoutText(font, t, [0, 0]);
    const big = styleLetters(t, 0, 3, { size: 200 });
    const lay = layoutText(font, big, [0, 0]);
    expect(lay.height).toBeCloseTo(240, 1);
    expect(lay.width).toBeGreaterThan(plain.width);
    const added = addText(blank, font, t, [10, 20]);
    const id = added.select![0];
    const next = setText(added.source, id, font, big);
    expect(textOf(parseSvg(next).nodes[id])!.runs).toEqual(big.runs);
    expect(textOf(parseSvg(setText(next, id, font, t)).nodes[id])!.runs).toBeUndefined();
  });
});

describe('the caret, like Figma', () => {
  it('knows where every letter starts, on every line', async () => {
    const font = await loadFont('zt-nature', read);
    const lines = caretLines(font, { ...t, text: 'ab c\n\nd' }, [5, 0]);
    expect(lines.map((l) => [l.from, l.stop, l.xs.length])).toEqual([
      [0, 4, 5],
      [5, 5, 1],
      [6, 7, 2],
    ]);
    expect(lines[0].xs[0]).toBe(5);
    expect(lines[0].xs[4] - 5).toBeCloseTo(lines[0].width, 3);
    expect(lines[1].top).toBeCloseTo(120, 3);
  });

  it('breaks a word wider than its box between letters, and stretches justified lines', async () => {
    const font = await loadFont('zt-nature', read);
    const long = caretLines(font, { ...t, text: 'Motvinstudio', wrap: 200 }, [0, 0]);
    expect(long.length).toBeGreaterThan(2);
    expect(long.every((l) => l.width <= 200)).toBe(true);
    const just = caretLines(font, { ...t, size: 40, text: 'one two three four', wrap: 200, align: 'justify' }, [0, 0]);
    expect(just[0].width).toBe(200);
    expect(just[0].xs[just[0].to - just[0].from]).toBeCloseTo(200, 2);
    expect(just[just.length - 1].width).toBeLessThan(200);
  });

  it('starts empty at its place, and stays there when every letter is taken away', async () => {
    const font = await loadFont('zt-nature', read);
    const added = addText(blank, font, { ...t, text: '' }, [30, 40]);
    const id = added.select![0];
    expect(textFrame(parseSvg(added.source).nodes[id])).toMatchObject({ x: 30, y: 40 });
    const typed = setText(added.source, id, font, t);
    expect(textFrame(parseSvg(typed).nodes[id])).toMatchObject({ x: 30, y: 40 });
    const empty = setText(typed, id, font, { ...t, text: '' });
    expect(textFrame(parseSvg(empty).nodes[id])).toMatchObject({ x: 30, y: 40 });
  });
});
