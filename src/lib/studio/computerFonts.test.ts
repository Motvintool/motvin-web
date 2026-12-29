import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bytesOf = (file: string) => {
  const b = readFileSync(join(process.cwd(), 'public/fonts', file));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const regular = bytesOf('zt-nature/ZTNature-Regular.otf');
const bold = bytesOf('zt-nature/ZTNature-Bold.otf');

/** A browser with (or without) fonts it may hand over. */
function browser(state: 'granted' | 'prompt' | 'denied' | 'none', answer = state) {
  const face = (style: string, data: ArrayBuffer) => ({
    postscriptName: `Poppins-${style}`,
    fullName: `Poppins ${style}`,
    family: 'Poppins',
    style,
    blob: async () => new Blob([data]),
  });
  const now = { state };
  const query = vi.fn(async () => {
    now.state = answer;
    if (answer !== 'granted') throw new Error('NotAllowedError');
    return [face('Regular', regular), face('Bold', bold), { ...face('Hidden', bold), fullName: '.Hidden' }];
  });
  vi.stubGlobal('window', { dispatchEvent: () => true, ...(state === 'none' ? {} : { queryLocalFonts: query }) });
  vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: now.state }) } });
  return query;
}

/** Several fonts in one file, as Windows keeps some. */
function collection(...fonts: ArrayBuffer[]): ArrayBuffer {
  const head = 12 + fonts.length * 4;
  const out = new Uint8Array(fonts.reduce((n, f) => n + ((f.byteLength + 3) & ~3), head));
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x74746366);
  v.setUint32(4, 0x00010000);
  v.setUint32(8, fonts.length);
  let at = head;
  fonts.forEach((f, i) => {
    v.setUint32(12 + i * 4, at);
    out.set(new Uint8Array(f), at);
    for (let k = 0; k < v.getUint16(at + 4); k++) v.setUint32(at + 20 + k * 16, v.getUint32(at + 20 + k * 16) + at);
    at += (f.byteLength + 3) & ~3;
  });
  return out.buffer;
}

describe('fonts on this computer', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it('notices a font installed while the page is open, and never asks for it', async () => {
    const query = browser('granted');
    const { fontsChanged, computerFonts } = await import('./computerFonts');
    expect(await computerFonts()).toHaveLength(2);
    expect(await fontsChanged()).toBe(false);
    const now = await query();
    query.mockResolvedValue([...now, { ...now[0], fullName: 'Avenir Heavy' }]);
    expect(await fontsChanged()).toBe(true);
    expect((await computerFonts()).map((f) => f.name)).toContain('Avenir Heavy');
    const asked = browser('prompt', 'granted');
    expect(await fontsChanged()).toBe(false);
    expect(asked).not.toHaveBeenCalled();
  });

  it('never asks by itself; once allowed, lists them and draws with them', async () => {
    const query = browser('prompt', 'granted');
    const text = await import('./text');
    const { askForFonts, fontAccess } = await import('./computerFonts');
    expect((await text.listFonts()).some((f) => f.own)).toBe(false);
    expect(query).not.toHaveBeenCalled();
    expect(await askForFonts()).toBe('yes');
    expect(await fontAccess()).toBe('yes');
    const own = (await text.listFonts()).filter((f) => f.own);
    expect(own.map((f) => [f.id, f.label, f.family, f.style])).toEqual([
      ['own-n:Poppins%20Regular', 'Poppins Regular', 'Poppins', 'Regular'],
      ['own-n:Poppins%20Bold', 'Poppins Bold', 'Poppins', 'Bold'],
    ]);
    expect(await text.missingFonts(['own-n:Poppins%20Bold', 'own-n:Poppins-Bold', 'geist'])).toEqual([]);
    expect((await text.loadFont('own-n:Poppins%20Bold')).glyphs.length).toBeGreaterThan(10);
    // Bold and back, like any family.
    const { turnFont } = await import('./textKeys');
    expect(await turnFont('own-n:Poppins%20Regular', 'bold')).toBe('own-n:Poppins%20Bold');
    expect(await turnFont('own-n:Poppins%20Bold', 'lighter')).toBe('own-n:Poppins%20Regular');
    expect(await turnFont('own-n:Poppins%20Bold', 'bold')).toBe('own-n:Poppins%20Regular');
    expect(await turnFont('own-n:Poppins%20Bold', 'italic')).toBe(null);
  });

  it('⌘B in a family without a Bold takes what it has for one', async () => {
    browser('granted');
    const w = window as unknown as { queryLocalFonts: () => Promise<{ fullName: string; style: string; family: string }[]> };
    const face = (style: string) => ({ postscriptName: style, fullName: `Avenir ${style}`, family: 'Avenir', style });
    w.queryLocalFonts = async () => ['Book', 'Medium', 'Heavy', 'Black', 'Heavy Oblique'].map(face);
    const { turnFont } = await import('./textKeys');
    const { listFonts } = await import('./text');
    await listFonts();
    expect(await turnFont('own-n:Avenir%20Book', 'bold')).toBe('own-n:Avenir%20Heavy');
    expect(await turnFont('own-n:Avenir%20Black', 'bold')).toBe('own-n:Avenir%20Book');
    expect(await turnFont('own-n:Avenir%20Heavy', 'italic')).toBe('own-n:Avenir%20Heavy%20Oblique');
  });

  it('said no, or a browser that can’t: nothing listed, and it says which', async () => {
    browser('prompt', 'denied');
    expect(await (await import('./computerFonts')).askForFonts()).toBe('blocked');
    vi.resetModules();
    browser('none');
    const { askForFonts, computerFonts } = await import('./computerFonts');
    expect(await askForFonts()).toBe('none');
    expect(await computerFonts()).toEqual([]);
  });

  it('a font that isn’t here is named, and its text is left alone', async () => {
    browser('none');
    const text = await import('./text');
    const id = text.ownFontId('Poppins Bold');
    expect(await text.missingFonts([id, 'own-abc12', 'fs:inter:latin:700:normal'])).toEqual([
      { id, name: 'Poppins Bold' },
      { id: 'own-abc12', name: null },
    ]);
    await expect(text.loadFont(id)).rejects.toThrow('Add the font Poppins Bold to edit this text');
    // One letter's font missing: the text isn't drawn with another one in its place.
    const nature = (file: string) => Promise.resolve(bytesOf(file.replace('/fonts/', '')));
    await text.loadFont('zt-nature', nature);
    await expect(text.loadTextFonts({ font: 'zt-nature', runs: [{ from: 0, to: 1, font: id }] }, nature)).rejects.toBeInstanceOf(text.MissingFontError);
    expect(text.textFontNow({ font: 'zt-nature', runs: [{ from: 0, to: 1, font: id }] })).toBe(null);
    expect(text.textFontNow({ font: 'zt-nature' })).not.toBe(null);
  });

  it('finds own fonts in a drawing, a text’s and single letters’', async () => {
    const { addText, DEFAULT_TEXT, loadFont, ownFontId, ownFontsIn } = await import('./text');
    const font = await loadFont('zt-nature', (file) => Promise.resolve(bytesOf(file.replace('/fonts/', ''))));
    const [a, b] = [ownFontId("O'Neil & Sons | Black=1;"), ownFontId('Poppins Bold')];
    const t = { ...DEFAULT_TEXT, text: 'Hi', size: 20, font: a, runs: [{ from: 0, to: 1, font: b }] };
    const { source } = addText('<svg viewBox="0 0 100 100"></svg>', font, t, [10, 10]);
    expect(ownFontsIn(source).sort()).toEqual([a, b].sort());
    expect(ownFontsIn('<svg><path d="M0 0"/></svg>')).toEqual([]);
  });

  it('takes the right font out of a collection', async () => {
    const { oneFont } = await import('./computerFonts');
    const { parse } = await import('opentype.js');
    const both = collection(regular, bold);
    const name = (buf: ArrayBuffer) => (parse(buf).names as unknown as Record<string, { en: string }>).postScriptName.en;
    const [r, b] = [name(regular), name(bold)];
    expect(r).not.toBe(b);
    expect(name(oneFont(both, b))).toBe(b);
    expect(name(oneFont(both, r))).toBe(r);
    expect(parse(oneFont(both, b)).charToGlyph('A').advanceWidth).toBe(parse(bold).charToGlyph('A').advanceWidth);
    expect(oneFont(bold, b)).toBe(bold);
  });
});
