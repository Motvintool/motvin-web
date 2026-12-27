import { describe, expect, it } from 'vitest';
import { ascii85Lines, toEps, toEpsWithPictures, toPdf, toPdfWithPictures } from './print';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 50 50">
  <defs><clipPath id="c"><circle cx="25" cy="25" r="20"/></clipPath></defs>
  <g clip-path="url(#c)" opacity="0.5"><rect width="50" height="50" fill="#ff0000"/></g>
  <path d="M5 5L45 45" stroke="#0000ff" stroke-width="2" fill="none" transform="translate(1 0)"/>
</svg>`;

describe('print export', () => {
  it('writes a vector PDF', () => {
    const text = new TextDecoder().decode(toPdf(svg));
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toMatch(/\/MediaBox \[0 0 100 100\]/);
    expect(text).toMatch(/W n/);
    expect(text).toMatch(/1 0 0 rg/);
    expect(text).toMatch(/\/ca 0\.5/);
    // y is flipped: (6,5) in the art → (12, 90) on the page.
    expect(text).toMatch(/12 90 m\n92 10 l/);
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe('xref');
  });

  it('writes EPS', () => {
    const eps = toEps(svg);
    expect(eps).toMatch(/^%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 100 100/);
    expect(eps).toMatch(/clip newpath/);
    expect(eps).toMatch(/0 0 1 setrgbcolor 4 setlinewidth/);
  });

  it('puts pictures in the PDF as images, drawn as they show', async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" width="100" height="50"><rect x="10" y="5" width="40" height="20" fill="url(#mvs-img-ab)" stroke="#ff0000" />' +
      '<defs><pattern id="mvs-img-ab" patternUnits="objectBoundingBox" width="1" height="1" viewBox="0 0 4 2"><image href="data:image/png;base64,AAAA" width="4" height="2" /></pattern></defs></svg>';
    const drawn: string[] = [];
    const pdf = await toPdfWithPictures(svg, async (s, w, h) => {
      drawn.push(s);
      return { w, h, rgb: new Uint8Array([1, 2, 3]), alpha: new Uint8Array([4]) };
    });
    const text = new TextDecoder().decode(pdf);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toContain('mvs-img-ab');
    expect(drawn[0]).toContain('viewBox="10 5 40 20"');
    expect(text).toContain('/XObject << /Im0 6 0 R >>');
    expect(text).toContain('40 0 0 20 10 25 cm /Im0 Do');
    // The outline still prints as a vector line.
    expect(text).toContain('1 0 0 RG');
    // The cross-reference points at each object exactly (byte offsets).
    const offs = [...text.matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
    offs.forEach((o, i) => expect(text.slice(o).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
  });

  it('puts pictures in EPS clipped to their shape, and masked groups in the PDF', async () => {
    const pic =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" width="100" height="50"><rect x="10" y="5" width="40" height="20" fill="url(#mvs-img-ab)" />' +
      '<defs><pattern id="mvs-img-ab" patternUnits="objectBoundingBox" width="1" height="1" viewBox="0 0 4 2"><image href="data:image/png;base64,AAAA" width="4" height="2" /></pattern></defs></svg>';
    const eps = await toEpsWithPictures(pic, async (_s, w, h) => ({ w, h, rgb: new Uint8Array(w * h * 3).fill(255) }));
    expect(eps).toContain('clip newpath');
    expect(eps).toContain('false 3 colorimage');
    // White pixels in ASCII85.
    expect(eps).toContain('ASCII85Decode');
    expect(eps).toMatch(/colorimage\ns8W-!/);
    const masked =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" width="100" height="50"><g mask="url(#mask-a)" fill="#ff0000"><rect x="0" y="0" width="50" height="50" />' +
      '<circle cx="25" cy="25" r="20" fill="#fff" visibility="hidden" /><mask id="mask-a"><circle cx="25" cy="25" r="20" fill="#fff" /></mask></g></svg>';
    const drawn: string[] = [];
    const pdf = new TextDecoder().decode(
      await toPdfWithPictures(masked, async (s, w, h) => {
        drawn.push(s);
        return { w, h, rgb: new Uint8Array([1]), alpha: new Uint8Array([1]) };
      }),
    );
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toContain('<mask id="mask-a">');
    expect(drawn[0]).toContain('viewBox="0 0 50 50"');
    expect(pdf).toContain('/Im0 Do');
    // Not also printed as a plain red square.
    expect(pdf).not.toContain('1 0 0 rg');
  });

  it('writes ASCII85 the standard way', () => {
    const enc = (s: string) => ascii85Lines(new TextEncoder().encode(s)).join('');
    expect(enc('Man ')).toBe('9jqo^~>');
    expect(enc('sure.')).toBe('F*2M7/c~>');
    expect(ascii85Lines(new Uint8Array(8)).join('')).toBe('zz~>');
  });
});
