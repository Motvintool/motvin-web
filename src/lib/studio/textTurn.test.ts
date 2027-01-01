import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { localBox, rotateNodes, rotOf, selectionBounds, translateNodes } from './edit';
import { parseSvg } from './svgDoc';
import { addText, DEFAULT_TEXT, loadFont, setText, textArea, textOf, textTurn } from './text';

const read = async (file: string) => {
  const buf = await readFile(path.join(process.cwd(), 'public', file));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"></svg>';

/** The text box's top-left corner where it's drawn. */
const corner = (source: string, id: number) => {
  const n = parseSvg(source).nodes[id];
  const [x, y] = textArea(n)!;
  const m = textTurn(n)?.m ?? [1, 0, 0, 1, 0, 0];
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
};

describe('turned text', () => {
  it('stays turned, its corner in place, while its words change', async () => {
    const font = await loadFont('zt-nature', read);
    const made = addText(SVG, font, { ...DEFAULT_TEXT, font: 'zt-nature', text: 'Turn me', size: 40 }, [100, 200]);
    const id = made.select![0];
    const flat = selectionBounds(parseSvg(made.source), [id])!;
    const turned = translateNodes(rotateNodes(made.source, [id], 20), [id], 15, -8);
    const lb = localBox(parseSvg(turned), id)!;
    expect(lb.w).toBeCloseTo(flat[2] - flat[0], 1);
    expect(lb.h).toBeCloseTo(flat[3] - flat[1], 1);
    const was = corner(turned, id);
    const typed = setText(turned, id, font, { ...textOf(parseSvg(turned).nodes[id])!, text: 'Turn me round\nand on' });
    expect(rotOf(parseSvg(typed).nodes[id])).toBe(20);
    expect(corner(typed, id)[0]).toBeCloseTo(was[0], 1);
    expect(corner(typed, id)[1]).toBeCloseTo(was[1], 1);
    // Turned back, it's just the straight text.
    const back = rotateNodes(typed, [id], -20);
    expect(textTurn(parseSvg(back).nodes[id])).toBeNull();
    expect(localBox(parseSvg(typed), id)!.h).toBeCloseTo(selectionBounds(parseSvg(back), [id])![3] - selectionBounds(parseSvg(back), [id])![1], 1);
  });
});
