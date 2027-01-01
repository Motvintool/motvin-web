import { describe, expect, it } from 'vitest';
import { assetFile, DEFAULT_LOOK } from './assets';
import { loadPaper, outlineStroke, ringsOf } from './boolean';
import { duplicateNodes } from './edit';
import { setStrokeSide } from './paint';
import { exportSvg } from './share';
import { shapeBounds } from './shapes';
import { attr, parseSvg } from './svgDoc';
import { canSide, sideOf, SIDE_ATTR, strokeReach } from './strokeSide';

const doc = (body: string, root = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" ${root}>\n  ${body}\n</svg>`;
const ids = (src: string) => parseSvg(src).shapes.map((s) => s.id);
const LOOK = 'fill="#ff0000" stroke="#0000ff" stroke-width="4"';
const TRI = `<path d="M20 80L50 20L80 80Z" ${LOOK} />`;

describe('stroke position', () => {
  it('keeps the shape and its real width, with a note of the side', () => {
    const src = doc(TRI);
    const inside = setStrokeSide(src, ids(src), 'inside').source;
    const n = parseSvg(inside).shapes[0];
    expect(parseSvg(inside).shapes).toHaveLength(1);
    expect(attr(n, SIDE_ATTR)).toBe('inside');
    expect(attr(n, 'stroke-width')).toBe('4');
    expect(setStrokeSide(inside, ids(inside), 'center').source).toBe(src);
  });

  it('is only for shapes that close an area', () => {
    const can = (body: string) => canSide(parseSvg(doc(body)).shapes[0]);
    expect(can('<path d="M0 0L10 0L10 10Z" />')).toBe(true);
    expect(can('<path d="M0 0L10 0L10 10L0 0" />')).toBe(true);
    expect(can('<path d="M0 0L10 0L10 10" />')).toBe(false);
    expect(can('<path d="M0 0L10 0L10 10ZM20 20L30 30" />')).toBe(false);
    expect(can('<line x1="0" y1="0" x2="9" y2="9" />')).toBe(false);
    expect(can('<circle cx="5" cy="5" r="4" />')).toBe(true);
    const open = doc('<path d="M0 0L10 0L10 10" stroke="#000" />');
    expect(setStrokeSide(open, ids(open), 'inside').source).toBe(open);
  });

  it('draws a double stroke cut to its side, with effects over both parts', () => {
    const src = doc(TRI.replace('<path', `<path opacity="0.5" ${SIDE_ATTR}="inside"`));
    const out = exportSvg(parseSvg(src));
    expect(out).not.toContain('data-mvs');
    expect(out).toMatch(/<g opacity="0.5">/);
    expect(out).toMatch(/<clipPath id="(mvs-inside-[\w-]+)">[\s\S]*<g clip-path="url\(#\1\)">\s*<path[^>]*stroke-width="8"/);
    const outside = exportSvg(parseSvg(src.replace('"inside"', '"outside"')));
    expect(outside).toMatch(/<mask id="(mvs-outside-[\w-]+)"[\s\S]*<g mask="url\(#\1\)">\s*<path[^>]*stroke-width="8"/);
  });

  it('exports plain rectangles and circles as resized ones, like Figma', () => {
    const rect = doc(`<rect x="20" y="20" width="60" height="40" rx="10" ${LOOK} ${SIDE_ATTR}="inside" />`);
    expect(exportSvg(parseSvg(rect))).toMatch(/<rect x="22" y="22" width="56" height="36" rx="8"[^>]*stroke-width="4"/);
    const circle = doc(`<circle cx="50" cy="50" r="20" fill="none" stroke="#000" stroke-width="4" ${SIDE_ATTR}="outside" />`);
    const out = exportSvg(parseSvg(circle));
    expect(out).toMatch(/r="22"/);
    expect(out.match(/<circle/g)).toHaveLength(1);
    // Too thick for that, or sharper outside than its inner corner: cut instead.
    expect(exportSvg(parseSvg(rect.replace('stroke-width="4"', 'stroke-width="30"')))).toContain('clip-path');
  });

  it('takes stroke and width from the groups around it', () => {
    const src = doc(`<g><path d="M20 80L50 20L80 80Z" ${SIDE_ATTR}="outside" /></g>`, 'fill="none" stroke="#000" stroke-width="3"');
    const d = parseSvg(src);
    expect(sideOf(d, d.shapes[0])).toBe('outside');
    expect(strokeReach(d, d.shapes[0])).toBe(3);
    expect(exportSvg(d)).toContain('stroke-width="6"');
  });

  it('is left as the shape alone in a clip', () => {
    const src = doc(
      `<defs><clipPath id="c">${TRI.replace('<path', `<path ${SIDE_ATTR}="inside"`)}</clipPath></defs><g clip-path="url(#c)"><rect width="90" height="90" /></g>`,
    );
    expect(exportSvg(parseSvg(src))).not.toContain('mvs-inside');
  });

  it('outlines the stroke on its side', async () => {
    for (const [side, box] of [
      ['inside', [20, 20, 80, 80]],
      ['outside', [16, 16, 84, 84]],
    ] as const) {
      const src = doc(`<rect x="20" y="20" width="60" height="60" fill="none" stroke="#00f" stroke-width="4" ${SIDE_ATTR}="${side}" />`);
      const out = parseSvg((await outlineStroke(src, ids(src), true)).source);
      expect(out.source).not.toContain(SIDE_ATTR);
      shapeBounds(out.shapes[0])!.forEach((v, i) => expect(v).toBeCloseTo(box[i], 1));
    }
  });

  it('goes out as a filled outline where strokes cannot be cut', async () => {
    await loadPaper();
    const d = parseSvg(doc(TRI.replace('<path', `<path ${SIDE_ATTR}="outside"`)));
    const out = exportSvg(d, { ring: ringsOf(d) });
    expect(out).not.toMatch(/mask|clip/);
    expect(out).toMatch(/fill="#0000ff" fill-rule="evenodd" stroke="none"/);
  });

  it('goes into a PDF as shapes, not a picture', async () => {
    const source = doc(TRI.replace('<path', `<path ${SIDE_ATTR}="outside"`));
    const row = { id: 1, format: 'pdf', size: '1x' } as unknown as Parameters<typeof assetFile>[1];
    const text = await (await assetFile({ name: 'a', source }, row, DEFAULT_LOOK)).blob.text();
    expect(text).toContain('%PDF');
    expect(text).not.toContain('/Subtype /Image');
    expect(text).not.toMatch(/\b8 w\b/);
  });

  it('stays on copies', () => {
    const src = doc(TRI.replace('<path', `<path ${SIDE_ATTR}="outside"`));
    expect(duplicateNodes(src, ids(src)).source.match(/data-mvs-side="outside"/g)).toHaveLength(2);
  });
});
