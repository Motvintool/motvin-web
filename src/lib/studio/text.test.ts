import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePath, pathBounds } from './pathData';
import { attr, parseSvg } from './svgDoc';
import { addText, circlePath, DEFAULT_TEXT, layoutText, loadFont, outlineText, setText, textFrame, textLayerName, textOf, type LogoText } from './text';

const read = async (file: string) => {
  const buf = await readFile(path.join(process.cwd(), 'public', file));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};
const blank = '<svg viewBox="0 0 512 512" fill="none" stroke="currentColor"></svg>';
const box = (src: string, id: number) => pathBounds(parsePath(attr(parseSvg(src).nodes[id], 'd')!))!;

describe('logo text', () => {
  const t: LogoText = { ...DEFAULT_TEXT, font: 'zt-nature', text: 'Motvin', size: 96 };

  it('names a text layer by its words until it is renamed, like Figma', async () => {
    const font = await loadFont('zt-nature', read);
    const out = addText(blank, font, { ...t, text: 'Text' }, [40, 200]);
    const id = out.select![0];
    const named = (src: string) => attr(parseSvg(src).nodes[id], 'data-name');
    const typed = setText(out.source, id, font, { ...t, text: 'Hello\nthere' });
    expect(named(typed)).toBe('Hello');
    const again = setText(typed, id, font, { ...t, text: 'Bye' });
    expect(named(again)).toBe('Bye');
    // Renamed by hand: the name stays.
    const renamed = again.replace('data-name="Bye"', 'data-name="Brand"');
    expect(named(setText(renamed, id, font, { ...t, text: 'New' }))).toBe('Brand');
    expect(textLayerName('x'.repeat(50))).toHaveLength(40);
  });

  it('draws words as a filled path that stays editable, then outlines it', async () => {
    const font = await loadFont('zt-nature', read);
    const out = addText(blank, font, t, [40, 200]);
    const id = out.select![0];
    const node = parseSvg(out.source).nodes[id];
    expect(node.tag).toBe('path');
    expect(attr(node, 'fill')).toBe('currentColor');
    expect(textOf(node)).toMatchObject(t);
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

describe('logo type options', () => {
  it('sets case, wraps area type and runs text round a circle', async () => {
    const font = await loadFont('zt-nature-bold', read);
    const base = { ...DEFAULT_TEXT, text: 'Hello brand world', size: 40 };
    const plain = layoutText(font, base, [0, 0]);
    const caps = layoutText(font, { ...base, textCase: 'upper' }, [0, 0]);
    expect(caps.d).not.toBe(plain.d);
    const small = layoutText(font, { ...base, textCase: 'small' }, [0, 0]);
    expect(small.width).toBeLessThan(caps.width);
    const wrapped = layoutText(font, { ...base, wrap: 120 }, [0, 0]);
    expect(wrapped.height).toBeGreaterThan(plain.height * 1.5);
    const round = layoutText(font, { ...base, align: 'center', onPath: circlePath(200, 200, 150) }, [0, 0]);
    const box = pathBounds(parsePath(round.d))!;
    // Over the top of the circle: the letters sit above its middle.
    expect(box[1]).toBeLessThan(60);
    expect(box[3]).toBeLessThan(200);
  });
});

describe('text decoration, like Figma', () => {
  const t: LogoText = { ...DEFAULT_TEXT, font: 'zt-nature', text: 'Motvin', size: 96 };
  it('adds a bar under (or through) each line, kept through a reload of its settings', async () => {
    const font = await loadFont('zt-nature', read);
    const plain = layoutText(font, t, [0, 0]);
    const under = layoutText(font, { ...t, decoration: 'underline' }, [0, 0]);
    const strike = layoutText(font, { ...t, decoration: 'strike' }, [0, 0]);
    const subpaths = (d: string) => (d.match(/M/g) ?? []).length;
    expect(subpaths(under.d)).toBe(subpaths(plain.d) + 1);
    expect(subpaths(strike.d)).toBe(subpaths(plain.d) + 1);
    // The underline reaches below the letters' baseline area; the strike stays inside the letters' height.
    const [pb, ub, sb] = [plain.d, under.d, strike.d].map((d) => pathBounds(parsePath(d))!);
    expect(ub[3]).toBeGreaterThanOrEqual(pb[3] - 0.01);
    expect(sb[1]).toBeCloseTo(pb[1], 0);
    const out = addText(blank, font, { ...t, decoration: 'underline' }, [40, 200]);
    expect(textOf(parseSvg(out.source).nodes[out.select![0]])!.decoration).toBe('underline');
  });
});

describe('paragraph spacing and vertical alignment, like Figma', () => {
  const t: LogoText = { ...DEFAULT_TEXT, font: 'zt-nature', text: 'One\nTwo', size: 40 };
  it('adds space after each paragraph and moves words down in a fixed box', async () => {
    const font = await loadFont('zt-nature', read);
    const base = layoutText(font, t, [0, 0]);
    const spaced = layoutText(font, { ...t, paragraph: 30 }, [0, 0]);
    expect(spaced.height).toBeCloseTo(base.height + 30, 3);
    const boxed = { ...t, wrap: 400, boxH: 400 };
    const top = pathBounds(parsePath(layoutText(font, boxed, [0, 0]).d))!;
    const bottom = pathBounds(parsePath(layoutText(font, { ...boxed, valign: 'bottom' }, [0, 0]).d))!;
    const middle = pathBounds(parsePath(layoutText(font, { ...boxed, valign: 'middle' }, [0, 0]).d))!;
    expect(bottom[1] - top[1]).toBeCloseTo(400 - base.height, 2);
    expect(middle[1] - top[1]).toBeCloseTo((400 - base.height) / 2, 2);
  });
});
