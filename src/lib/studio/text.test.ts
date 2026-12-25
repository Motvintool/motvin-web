import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePath, pathBounds } from './pathData';
import { attr, parseSvg } from './svgDoc';
import { addText, DEFAULT_TEXT, loadFont, outlineText, setText, textFrame, textOf, type LogoText } from './text';

const read = async (file: string) => {
  const buf = await readFile(path.join(process.cwd(), 'public', file));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};
const blank = '<svg viewBox="0 0 512 512" fill="none" stroke="currentColor"></svg>';
const box = (src: string, id: number) => pathBounds(parsePath(attr(parseSvg(src).nodes[id], 'd')!))!;

describe('logo text', () => {
  const t: LogoText = { ...DEFAULT_TEXT, font: 'zt-nature', text: 'Motvin', size: 96 };

  it('draws words as a filled path that stays editable, then outlines it', async () => {
    const font = await loadFont('zt-nature', read);
    const out = addText(blank, font, t, [40, 200]);
    const id = out.select![0];
    const node = parseSvg(out.source).nodes[id];
    expect(node.tag).toBe('path');
    expect(attr(node, 'fill')).toBe('currentColor');
    expect(textOf(node)).toEqual(t);
    expect(textFrame(node).x).toBeCloseTo(40, 3);

    // Wider spacing makes the word wider, from the same left edge.
    const wide = setText(out.source, id, font, { ...t, spacing: 20 });
    expect(box(wide, id)[2] - box(wide, id)[0]).toBeGreaterThan(box(out.source, id)[2] - box(out.source, id)[0]);
    expect(box(wide, id)[0]).toBeCloseTo(box(out.source, id)[0], 1);

    const outlined = outlineText(wide, [id]);
    expect(textOf(parseSvg(outlined).nodes[id])).toBeNull();
    expect(outlined).not.toContain('data-mvs-');
  });

  it('keeps several lines, centring, slant and a moved place', async () => {
    const font = await loadFont('zt-nature', read);
    const two = { ...t, text: 'Mot\nvin', align: 'center' as const };
    const out = addText(blank, font, two, [100, 100]);
    const id = out.select![0];
    expect(textOf(parseSvg(out.source).nodes[id])!.text).toBe('Mot\nvin');
    const tall = box(out.source, id);
    expect(tall[3] - tall[1]).toBeGreaterThan(96);

    // Centred text grows both ways from its middle.
    const mid = (tall[0] + tall[2]) / 2;
    const longer = setText(out.source, id, font, { ...two, text: 'Motvin\nvin' });
    const b2 = box(longer, id);
    expect((b2[0] + b2[2]) / 2).toBeCloseTo(mid, -1);

    // A slant leans the tops to the right.
    const leaning = setText(out.source, id, font, { ...two, slant: 15 });
    expect(box(leaning, id)[2]).toBeGreaterThan(tall[2]);

    // Moved with the Move tool (the drawing shifts by 50), an edit stays in the new place.
    const moved = out.source.replace(
      / d="([^"]+)"/,
      (_m, d: string) => ` d="${d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_n, x: string, y: string) => `${+x + 50} ${y}`)}"`,
    );
    const edited = setText(moved, id, font, { ...two, spacing: 5 });
    expect(textFrame(parseSvg(edited).nodes[id]).x).toBeGreaterThan(textFrame(parseSvg(out.source).nodes[id]).x + 40);
  });
});
