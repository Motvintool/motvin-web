import { describe, expect, it } from 'vitest';
import {
  applyColourStyle,
  colourStyleOf,
  detachColourStyle,
  restyleColour,
  restylePicture,
  STYLE_ATTR,
  styleFillsOf,
  topFill,
  unlinkChangedPicture,
} from './styles';
import { fillLayers, setFillLayer } from './fills';
import { imageFillOf, NO_ADJUST, updateImageFill } from './imageFill';
import { parseSvg } from './svgDoc';

const src =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="1" y="1" width="4" height="4" fill="#111111" /><circle cx="12" cy="12" r="3" fill="#111111" /></svg>';
const ids = (s: string) => parseSvg(s).shapes.map((n) => n.id);

describe('colour styles, like Figma', () => {
  const brand = { id: 'b1', name: 'Brand', color: '#6555dc' };

  it('applying fills the shapes and links them', () => {
    const out = applyColourStyle(src, ids(src), brand, 'fill');
    expect(out.match(/fill="#6555dc"/g)).toHaveLength(2);
    expect(colourStyleOf(parseSvg(out), ids(out), 'fill')).toBe('b1');
  });

  it('changing the style recolours linked shapes; one changed by hand counts as detached', () => {
    const linked = applyColourStyle(src, ids(src), brand, 'fill');
    const handEdited = linked.replace('<circle cx="12" cy="12" r="3" fill="#6555dc"', '<circle cx="12" cy="12" r="3" fill="#ff0000"');
    const out = restyleColour(handEdited, { ...brand, color: '#00aa55' }, '#6555dc');
    expect(out).toContain('<rect x="1" y="1" width="4" height="4" fill="#00aa55"');
    expect(out).toContain('fill="#ff0000"');
    expect(out.match(new RegExp(STYLE_ATTR.fill, 'g'))).toHaveLength(1);
  });

  it('detaching keeps the colour and drops the link', () => {
    const linked = applyColourStyle(src, ids(src), brand, 'fill');
    const out = detachColourStyle(linked, ids(linked), 'fill');
    expect(out).not.toContain(STYLE_ATTR.fill);
    expect(out).toContain('#6555dc');
  });

  it('a picture style fills shapes with its picture and follows a new one', () => {
    const A = 'data:image/png;base64,AAAA';
    const B = 'data:image/png;base64,BBBB';
    const style = { id: 'p1', name: 'Image 1', color: '#d9d9d9', picture: { href: A, w: 10, h: 5 } };
    const out = applyColourStyle(src, ids(src), style, 'fill');
    const d = parseSvg(out);
    expect(d.shapes.map((n) => imageFillOf(d, n)?.href)).toEqual([A, A]);
    expect(colourStyleOf(d, ids(out), 'fill')).toBe('p1');
    // Never as a stroke.
    expect(applyColourStyle(src, ids(src), style, 'stroke')).toBe(src);
    const next = restylePicture(out, { ...style, picture: { href: B, w: 20, h: 10 } });
    const d2 = parseSvg(next);
    expect(d2.shapes.map((n) => imageFillOf(d2, n)?.href)).toEqual([B, B]);
    expect(next).not.toContain(A);
  });

  it('a picture style carries its adjustments and fit; a hand change unlinks', () => {
    const A = 'data:image/png;base64,AAAA';
    const adjust = { ...NO_ADJUST, saturation: -100 };
    const style = { id: 'p2', name: 'Image 2', color: '#d9d9d9', picture: { href: A, w: 10, h: 5, adjust, mode: 'fit' as const } };
    const out = applyColourStyle(src, ids(src), style, 'fill');
    const d = parseSvg(out);
    const f = imageFillOf(d, d.shapes[0])!;
    expect(f.adjust.saturation).toBe(-100);
    expect(f.mode).toBe('fit');
    // Only the picture's own opacity changed: still linked.
    const id0 = d.shapes[0].id;
    expect(unlinkChangedPicture(updateImageFill(out, id0, { opacity: 0.5 }), [id0], { opacity: 0.5 })).toContain('data-mvs-fill-style="p2"');
    const change = { adjust: { ...adjust, exposure: 20 } };
    const changed = unlinkChangedPicture(updateImageFill(out, id0, change), [id0], change);
    const d2 = parseSvg(changed);
    expect(colourStyleOf(d2, [id0], 'fill')).toBe(null);
    expect(colourStyleOf(d2, [d2.shapes[1].id], 'fill')).toBe('p2');
  });

  it('a style with several fills gives each shape the stack, follows edits, and lets go of a hand-changed one', () => {
    const fills = [
      { fill: '#ff0000', opacity: 1 },
      { fill: '#000000', opacity: 0.2 },
    ];
    const stack = { id: 'f1', name: 'Stack', color: topFill(fills), fills };
    expect(stack.color).toBe('#000000');
    const out = applyColourStyle(src, ids(src), stack, 'fill');
    const d = parseSvg(out);
    for (const n of d.shapes) {
      expect(styleFillsOf(d, n)).toEqual(fills);
      expect(colourStyleOf(d, [n.id], 'fill')).toBe('f1');
    }
    // One shape's top fill changed by hand: it's detached when the style changes; the other follows.
    const top = fillLayers(d, d.shapes[0])!;
    const hand = setFillLayer(out, top[1].id, { fill: '#00ff00' });
    const next = [fills[0], { fill: '#6555dc', opacity: 0.2 }];
    const re = restyleColour(hand, { ...stack, fills: next, color: '#6555dc' }, stack.color, fills);
    const d2 = parseSvg(re);
    expect(colourStyleOf(d2, [d2.shapes[0].id], 'fill')).toBe(null);
    expect(styleFillsOf(d2, d2.shapes[0])![1].fill).toBe('#00ff00');
    expect(colourStyleOf(d2, [d2.shapes[1].id], 'fill')).toBe('f1');
    expect(styleFillsOf(d2, d2.shapes[1])).toEqual(next);
  });
});
