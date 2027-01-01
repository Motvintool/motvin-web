import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  scaleMore,
  addText,
  caretLines,
  DEFAULT_TEXT,
  layoutText,
  listAt,
  listItems,
  listKey,
  loadFont,
  retext,
  setListAt,
  setText,
  styleLetters,
  textOf,
  type LogoText,
} from './text';
import { fontFeatures, shape, withFeatures } from './shaping';
import { attr, parseSvg } from './svgDoc';
import { readAxes, writeAxes } from './fontTables';

const read = async (file: string) => {
  const buf = await readFile(path.join(process.cwd(), 'public', file));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
};
const blank = '<svg viewBox="0 0 512 512" fill="none" stroke="currentColor"></svg>';
const t: LogoText = { ...DEFAULT_TEXT, font: 'zt-nature', text: 'Motvin', size: 32 };
const words = 'The quick brown fox jumps over the lazy dog and runs away home';
const font = () => loadFont('zt-nature', read);

describe('type settings, like Figma’s', () => {
  it('uses the font’s own features', async () => {
    const f = await font();
    expect(fontFeatures(f).has('frac')).toBe(true);
    const plain = shape(f, '1/2', {}).map((g) => g.glyph.index);
    const frac = shape(f, '1/2', { features: 'frac' }).map((g) => g.glyph.index);
    expect(frac).not.toEqual(plain);
    expect(layoutText(f, { ...t, text: 'x2', features: 'sups' }, [0, 0]).width).toBeLessThan(layoutText(f, { ...t, text: 'x2' }, [0, 0]).width);
    expect(withFeatures('onum', { lnum: true, onum: null })).toBe('lnum');
    expect(withFeatures(undefined, { calt: false })).toBe('-calt');
    expect(withFeatures('-calt', { calt: true })).toBeUndefined();
  });

  it('indents lists and paragraphs, and hangs marks outside', async () => {
    const f = await font();
    const text = 'One\nTwo';
    const at = (p: Partial<LogoText>) => caretLines(f, { ...t, text, wrap: 300, ...p }, [0, 0]).map((l) => Math.round(l.x));
    expect(at({ list: 'bullet' })).toEqual([48, 48]);
    expect(at({ list: 'number', hangList: true })).toEqual([0, 0]);
    expect(at({ indent: 20 })).toEqual([20, 20]);
    expect(at({ indent: 20, text: words })[1]).toBe(0);
  });

  it('cuts off what doesn’t fit with "…"', async () => {
    const f = await font();
    const line = layoutText(f, { ...t, text: 'x' }, [0, 0]).height;
    const two = { ...t, text: words, wrap: 300, truncate: true, maxLines: 2 };
    expect(layoutText(f, two, [0, 0]).height).toBeCloseTo(line * 2);
    expect(layoutText(f, two, [0, 0]).width).toBe(300);
    expect(layoutText(f, { ...two, maxLines: 0, boxH: line * 1.5 }, [0, 0]).height).toBeCloseTo(line);
    expect(layoutText(f, { ...two, truncate: false }, [0, 0]).height).toBeGreaterThan(line * 2.5);
  });

  it('always has something to cut by: Max lines, or a fixed box', async () => {
    const f = await font();
    const line = layoutText(f, { ...t, text: 'x' }, [0, 0]).height;
    const { source, select } = addText(blank, f, { ...t, text: words, wrap: 200 }, [0, 0]);
    const id = select![0];
    const now = (s: string) => textOf(parseSvg(s).nodes[id])!;
    const box = (s: string) => Number(attr(parseSvg(s).nodes[id], 'data-mvs-frame')!.split(' ')[3]);
    const full = box(source);
    expect(full).toBeGreaterThan(line * 3.5);
    // Turned on: one line, then as many as asked for.
    const on = setText(source, id, f, { ...now(source), truncate: true });
    expect(now(on).maxLines).toBe(1);
    expect(box(on)).toBeCloseTo(line);
    const three = setText(on, id, f, { ...now(on), maxLines: 3 });
    expect(box(three)).toBeCloseTo(line * 3);
    // Made fixed, the box decides; let go again, the lines that showed stay.
    const fixed = setText(three, id, f, { ...now(three), boxH: line * 2.5 });
    expect(now(fixed).maxLines ?? 0).toBe(0);
    expect(now(setText(fixed, id, f, { ...now(fixed), boxH: 0 })).maxLines).toBe(2);
    // Turned off, every line is back.
    expect(box(setText(on, id, f, { ...now(on), truncate: false, maxLines: 0 }))).toBeCloseTo(full);
    // Auto width: whole lines go.
    const auto = { ...t, text: 'One\nTwo\nThree', truncate: true, maxLines: 2 };
    expect(layoutText(f, auto, [0, 0]).height).toBeCloseTo(line * 2);
  });

  it('makes lists paragraph by paragraph, like Figma', async () => {
    const f = await font();
    const kinds = (x: LogoText) => listItems(x).map((i) => (i ? `${i.kind[0]}${i.level}` : '-')).join(); // prettier-ignore
    const plain: LogoText = { ...t, text: 'Title\nOne\nTwo' };
    const two = setListAt(plain, 6, 12, 'bullet');
    expect(kinds(two)).toBe('-,b1,b1');
    expect([listAt(two, 0, 3), listAt(two, 7, 7), listAt(two, 0, 9)]).toEqual(['none', 'bullet', 'mixed']);
    // A new line is an item like the one before it, and a joined one goes.
    const more = retext(two, 'Title\nOne\nOne b\nTwo');
    expect(kinds(more)).toBe('-,b1,b1,b1');
    expect(kinds(retext(more, 'Title\nOneOne b\nTwo'))).toBe('-,b1,b1');
    // Tab, Return on an empty item, Backspace before one.
    const deep = listKey(two, 10, 10, { nest: 1 })!;
    expect(kinds(deep)).toBe('-,b1,b2');
    expect(listKey(two, 0, 0, { nest: 1 })).toBeNull();
    const empty = retext(deep, 'Title\nOne\nTwo\n');
    const out = listKey(empty, 14, 14, { end: true })!;
    expect(kinds(out)).toBe('-,b1,b2,b1');
    expect(kinds(listKey(out, 14, 14, { end: true })!)).toBe('-,b1,b2,-');
    expect(listKey(two, 8, 8, { end: true })).toBeNull();
    const bare = listKey(two, 6, 6, { unmark: true })!;
    expect(kinds(bare)).toBe('-,p1,b1');
    expect(kinds(listKey(bare, 6, 6, { unmark: true })!)).toBe('-,-,b1');
    // "1. " typed.
    const typed = listKey({ ...t, text: 'Hi\n1. ' }, 6, 6, { start: 'number', cut: 3 })!;
    expect([typed.text, kinds(typed)]).toEqual(['Hi\n', '-,n1']);
    // Kept in the file, and drawn a level further in.
    const { source, select } = addText(blank, f, deep, [0, 0]);
    expect(kinds(textOf(parseSvg(source).nodes[select![0]])!)).toBe('-,b1,b2');
    const xs = caretLines(f, deep, [0, 0]).map((l) => l.x);
    expect(xs[0]).toBe(0);
    expect(xs[2]).toBeCloseTo(xs[1] * 2);
    const gap = layoutText(f, { ...two, listGap: 10, paragraph: 50 }, [0, 0]).height - layoutText(f, two, [0, 0]).height;
    expect(gap).toBeCloseTo(60);
  });

  it('makes a superscript the font hasn’t got, and indents only text on the left', async () => {
    const f = await loadFont('geist', read);
    const has = fontFeatures(f).has('sups');
    const [plain, up, down] = [undefined, 'sups', 'subs'].map((features) => layoutText(f, { ...t, font: 'geist', text: 'QQ', features }, [0, 0]));
    if (!has) expect(up.width).toBeCloseTo(plain.width * 0.6, 0);
    expect(up.width).toBeLessThan(plain.width);
    expect(down.width).toBeLessThan(plain.width);
    const x = (p: Partial<LogoText>) => caretLines(f, { ...t, text: 'ab', indent: 20, ...p }, [0, 0])[0].x;
    expect(x({})).toBe(20);
    expect(x({ align: 'right' })).toBe(0);
  });

  it('keeps the box in place when the alignment changes, and grows from the side it’s aligned to', async () => {
    const f = await font();
    const { source, select } = addText(blank, f, { ...t, text: 'Motvin' }, [100, 50]);
    const id = select![0];
    const box = (s: string) => attr(parseSvg(s).nodes[id], 'data-mvs-frame')!.split(' ').map(Number); // prettier-ignore
    const now = (s: string) => textOf(parseSvg(s).nodes[id])!;
    const [x, , w] = box(source);
    const right = setText(source, id, f, { ...now(source), align: 'right' });
    expect(box(right)[0]).toBeCloseTo(x, 1);
    const longer = box(setText(right, id, f, { ...now(right), text: 'Motvin Studio' }));
    expect(longer[0] + longer[2]).toBeCloseTo(x + w, 1);
  });

  it('trims to the capitals, and breaks lines evenly', async () => {
    const f = await font();
    const h = layoutText(f, { ...t, text: 'H' }, [0, 0]).height;
    const trimmed = layoutText(f, { ...t, text: 'H', trim: true }, [0, 0]);
    expect(trimmed.height).toBeLessThan(h * 0.75);
    expect(trimmed.ink?.[1]).toBeCloseTo(0, 0);
    const widths = (p: Partial<LogoText>) => caretLines(f, { ...t, text: 'The quick brown fox jumps over', wrap: 380, ...p }, [0, 0]).map((l) => l.width);
    const [a, b] = [widths({}), widths({ wrapStyle: 'balance' })];
    expect(b.length).toBe(a.length);
    expect(Math.max(...b) - Math.min(...b)).toBeLessThan(Math.max(...a) - Math.min(...a));
  });

  it('keeps the caret on the letters', async () => {
    const f = await font();
    const [l] = caretLines(f, { ...t, text: 'ab cd' }, [10, 0]);
    expect(l.xs).toHaveLength(6);
    expect(l.xs.every((x, i) => i === 0 || x > l.xs[i - 1])).toBe(true);
    const [w] = caretLines(f, { ...t, text: 'ab   cd', wrap: 45 }, [0, 0]);
    expect(w.xs).toHaveLength(w.stop - w.from + 1);
    expect(w.xs.at(-1)).toBeGreaterThan(w.width);
  });

  it('keeps every setting in the file, and drops the ones put back', async () => {
    const f = await font();
    const all: Partial<LogoText> = {
      autoLead: true,
      features: 'frac,-calt',
      trim: true,
      list: 'number',
      indent: 12,
      truncate: true,
      maxLines: 3,
      wrapStyle: 'pretty',
      decoStyle: 'wavy',
      decoThick: 2,
      decoOffset: 4,
      decoSkip: false,
      hangList: true,
      hangPunct: true,
      axes: 'wght:450',
    };
    const { source, select } = addText(blank, f, { ...t, ...all }, [0, 0]);
    expect(textOf(parseSvg(source).nodes[select![0]])).toMatchObject(all);
    const back = setText(source, select![0], f, t);
    expect(textOf(parseSvg(back).nodes[select![0]])?.list).toBeUndefined();
    expect(attr(parseSvg(back).nodes[select![0]], 'data-mvs-more')).toBe('');
    expect(scaleMore('trim=1;indent=12;decoThick=2', 2)).toBe('trim=1;indent=24;decoThick=4');
    const some = styleLetters(t, 0, 2, { features: 'sups' });
    const kept = addText(blank, f, some, [0, 0]);
    expect(textOf(parseSvg(kept.source).nodes[kept.select![0]])?.runs).toEqual([{ from: 0, to: 2, features: 'sups' }]);
    expect(writeAxes(readAxes('wght:450.5,opsz:20'))).toBe('opsz:20,wght:450.5');
  });
});
