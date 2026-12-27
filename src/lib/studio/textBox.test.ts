import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { selectionBounds } from './edit';
import { parseSvg } from './svgDoc';
import { addText, DEFAULT_TEXT, loadFont, setText, textOf, wrapTextTo, type LogoText } from './text';

const read = async (file: string) => {
  const buf = await readFile(path.join(process.cwd(), 'public', file));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};
const blank = '<svg viewBox="0 0 512 512" fill="none" stroke="currentColor"></svg>';

describe('text box, like Figma', () => {
  const t: LogoText = { ...DEFAULT_TEXT, font: 'zt-nature', text: 'Motvin', size: 96 };

  it('Auto width, Auto height and Fixed size set the selection box; letters never stretch', async () => {
    const font = await loadFont('zt-nature', read);
    const out = addText(blank, font, t, [40, 200]);
    const id = out.select![0];
    const auto = selectionBounds(parseSvg(out.source), [id])!;
    // The line box: from the top of the frame, about one line high.
    expect(auto[1]).toBeCloseTo(200, 3);
    expect(auto[3] - auto[1]).toBeGreaterThan(96);

    const fixed = setText(out.source, id, font, { ...textOf(parseSvg(out.source).nodes[id])!, wrap: 600, boxH: 300 });
    const b = selectionBounds(parseSvg(fixed), [id])!;
    expect(b[2] - b[0]).toBeCloseTo(600, 3);
    expect(b[3] - b[1]).toBeCloseTo(300, 3);

    // Dragging the bottom: Fixed size with that height, the words stay at the top.
    const dragged = wrapTextTo(out.source, id, font, 40, 500, { top: 200, height: 400 });
    const d = selectionBounds(parseSvg(dragged), [id])!;
    expect(d[3] - d[1]).toBeCloseTo(400, 3);
    expect(textOf(parseSvg(dragged).nodes[id])!.size).toBe(96);

    // Fixed, then a new height from the panel.
    const again = setText(fixed, id, font, { ...textOf(parseSvg(fixed).nodes[id])!, boxH: 500 });
    const a = selectionBounds(parseSvg(again), [id])!;
    expect(a[3] - a[1]).toBeCloseTo(500, 3);
  });
});
