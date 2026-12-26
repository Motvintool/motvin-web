import { describe, expect, it } from 'vitest';
import { hidePictures, showPictures } from './pictureKeys';
import { cleanAttrs, parseSvg } from './svgDoc';

const photo = (n: number, seed = 'A') => `data:image/png;base64,${'iVBOR' + seed.repeat(n)}`;

describe('pictures stood in for by keys while dragging', () => {
  it('swaps big pictures for short keys and puts them back exactly', () => {
    const big = photo(200000);
    const jpg = photo(50000, 'B').replace('png', 'jpeg');
    const src = `<svg viewBox="0 0 10 10"><image href="${big}" width="5" height="5"/><pattern id="p"><image href='${jpg}'/></pattern><image href="${big}"/></svg>`;
    const small = hidePictures(src);
    expect(small.length).toBeLessThan(400);
    expect(showPictures(small)).toBe(src);
  });

  it('keeps the key a picture that is still kept (nothing drops it)', () => {
    const src = `<svg viewBox="0 0 10 10"><image href="${photo(100000)}" width="5" height="5"/></svg>`;
    const doc = parseSvg(hidePictures(src));
    const img = doc.nodes.find((n) => n.tag === 'image')!;
    expect(cleanAttrs(img).some(([k]) => k === 'href')).toBe(true);
  });

  it('leaves small pictures, unsafe data and files without pictures alone', () => {
    const tiny = `<svg><image href="${photo(10)}"/></svg>`;
    expect(hidePictures(tiny)).toBe(tiny);
    const bad = `<svg><image href="data:image/png;base64,${'A'.repeat(9000)}<script>"/></svg>` + ' '.repeat(5000);
    expect(hidePictures(bad)).toBe(bad);
    const none = `<svg>${'<path d="M0 0h1"/>'.repeat(500)}</svg>`;
    expect(hidePictures(none)).toBe(none);
  });

  it('survives an edit made while hidden', () => {
    const big = photo(100000);
    const src = `<svg><image href="${big}" x="0"/><path d="M0 0"/></svg>`;
    const edited = hidePictures(src).replace('x="0"', 'x="4"');
    expect(showPictures(edited)).toBe(src.replace('x="0"', 'x="4"'));
  });
});
