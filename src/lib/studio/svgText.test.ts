import { readFile } from 'fs/promises';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { parseSvg } from './svgDoc';
import { pickFont, textToLayers } from './svgText';
import { textBox, textOf } from './text';

const read = (file: string) =>
  readFile(join(process.cwd(), 'public', file)).then((b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
const opts = { read, own: [] };
const texts = (svg: string) =>
  parseSvg(svg)
    .nodes.map((n) => ({ n, t: textOf(n) }))
    .filter((x) => x.t);

describe('text from other apps’ SVGs', () => {
  it('becomes editable Motvin text in the same place, size, colour and alignment', async () => {
    const out = await textToLayers(
      '<svg viewBox="0 0 200 100"><rect width="10" height="10"/><text x="100" y="40" font-family="Arial" font-size="20" fill="#ff0000" text-anchor="middle">Hello &amp; bye</text></svg>',
      opts,
    );
    expect(out).not.toContain('<text');
    const [{ n, t }] = texts(out);
    expect(t).toMatchObject({ text: 'Hello & bye', size: 20, align: 'center', font: 'geist' });
    expect(n.attrs.find((a) => a.name === 'fill')?.value).toBe('#ff0000');
    const box = textBox(n)!;
    // Centred on x = 100; the line box holds the baseline at y = 40.
    expect((box[0] + box[2]) / 2).toBeCloseTo(100, 3);
    expect(box[1]).toBeLessThan(40);
    expect(box[3]).toBeGreaterThan(40);
    // Still first in paint order after the rect.
    expect(parseSvg(out).root!.children.map((id) => parseSvg(out).nodes[id].tag)).toEqual(['rect', 'path']);
  });

  it('reads Illustrator’s classes, lines and shifts, and keeps text inside its group', async () => {
    const svg = `<svg viewBox="0 0 300 200"><defs><style>.cls-1{font-size:24px;font-family:Arial-BoldMT, Arial;font-weight:700;fill:#123456;}</style></defs>
      <g opacity="0.5"><text class="cls-1" transform="translate(10 50)"><tspan x="0" y="0">One</tspan><tspan x="0" y="30">Two</tspan></text></g></svg>`;
    const out = await textToLayers(svg, opts);
    const [{ n, t }] = texts(out);
    expect(t).toMatchObject({ text: 'One\nTwo', size: 24, leading: 125, font: 'zt-nature-bold' });
    expect(n.attrs.find((a) => a.name === 'fill')?.value).toBe('#123456');
    expect(parseSvg(out).nodes[n.parent!].tag).toBe('g');
    expect(textBox(n)![0]).toBeCloseTo(10, 3);
  });

  it('uses the person’s own font of that name; hidden text and text in defs are left alone', async () => {
    expect(pickFont({ families: ['Inter'], bold: false, italic: false }, [{ id: 'own-1', label: 'Inter', own: true }])).toBe('own-1');
    expect(pickFont({ families: ['Inter'], bold: false, italic: true }, [])).toBe('zt-nature-italic');
    const svg = '<svg viewBox="0 0 10 10"><defs><text id="d">x</text></defs><text display="none">gone</text></svg>';
    expect(await textToLayers(svg, opts)).toBe(svg);
  });
});
