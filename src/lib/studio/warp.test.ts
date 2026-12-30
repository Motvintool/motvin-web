import { describe, expect, it } from 'vitest';
import { attr, nameLayers, parseSvg } from './svgDoc';
import { addLive, expandLive, maskByBottom, refreshLive, repeatGrid, selectSame, skewShapes, transformEach, warpShapes, WARP_STYLES } from './warp';

const doc = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n  ${body}\n</svg>`;
const SQ = doc(
  '<rect x="10" y="10" width="20" height="20" fill="#f00" />\n  <rect x="60" y="60" width="20" height="20" fill="#f00" />\n  <circle cx="50" cy="50" r="5" fill="#00f" />',
);
const ids = (src: string) => parseSvg(src).shapes.map((s) => s.id);

describe('transform and warp', () => {
  it('skews, transforms each and repeats in a grid', () => {
    const [a] = ids(SQ);
    expect(skewShapes(SQ, [a], 20, 0)).toMatch(/<path d="M/);
    const each = transformEach(SQ, ids(SQ).slice(0, 2), 50, 0);
    expect(each).toMatch(/M15 15/);
    const grid = repeatGrid(SQ, [a], 3, 2, 5);
    expect(parseSvg(grid.source).shapes).toHaveLength(3 + 5);
    expect(selectSame(SQ, [a], 'fill')).toHaveLength(2);
  });

  it('warps in every style', async () => {
    for (const [style] of WARP_STYLES) {
      const out = await warpShapes(SQ, ids(SQ), style, 50);
      expect(out.source, style).not.toBe(SQ);
      expect(parseSvg(out.source).shapes, style).toHaveLength(3);
    }
  });

  it('waves a flat straight line', async () => {
    const LINE = doc('<line x1="10" y1="50" x2="90" y2="50" stroke="#000" stroke-width="4" />');
    const out = await warpShapes(LINE, ids(LINE), 'wave', 40);
    const d = out.source.match(/ d="([^"]+)"/)?.[1] ?? '';
    const ys = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).filter((_, i) => i % 2 === 1);
    // The line now goes up and down around its old height, and keeps its stroke.
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(4);
    expect(out.source).toMatch(/stroke="#000"/);
  });

  it('keeps a shape’s live effect and filter when it bends it (the filter would point nowhere otherwise)', async () => {
    const src = `<svg viewBox="0 0 100 100"><defs data-mvs-made="shape-fx"><filter id="fx-a1"><feGaussianBlur stdDeviation="2"/></filter></defs><rect x="10" y="10" width="50" height="40" fill="#f00" data-mvs-live="soft:0,4,2,#000000,0.25,0,0" filter="url(#fx-a1)" data-mvs-fx="a1"/></svg>`;
    const out = await warpShapes(src, ids(src), 'arc', 40);
    const bent = parseSvg(out.source);
    const path = bent.shapes.find((n) => n.tag === 'path')!;
    expect(attr(path, 'data-mvs-live')).toBe('soft:0,4,2,#000000,0.25,0,0');
    expect(attr(path, 'data-mvs-fx')).toBe('a1');
    expect(attr(path, 'filter')).toBe('url(#fx-a1)');
    // Refreshed, the filter is made again for the path.
    expect(refreshLive(out.source)).toContain('<filter id="fx-a1"');
  });

  it('keeps live mirrors and shadows up to date', () => {
    const [a] = ids(SQ);
    const live = addLive(SQ, [a], { kind: 'mirror', axis: 'h' });
    expect(live.source).toMatch(/data-mvs-made="front"[^>]*><g data-name="copy" transform="matrix\(-1 0 0 1 100 0\)">/);
    // Editing the shape redraws its copy.
    const moved = live.source.replace('x="10"', 'x="12"');
    const again = refreshLive(moved);
    expect(again.match(/x="12"/g)).toHaveLength(2);
    expect(nameLayers(again)).toBe(nameLayers(nameLayers(again)));
    const shadow = addLive(again, live.select ?? [], { kind: 'shadow', dx: 3, dy: 3, color: '#000000' });
    expect(shadow.source).toMatch(/data-mvs-made="back"[^>]*><g data-name="copy" transform="translate\(3 3\)"><rect data-name="copy"[^>]*fill="#000000"/);
    const flat = expandLive(shadow.source, shadow.select ?? []);
    expect(flat).not.toMatch(/data-mvs-live|data-mvs-made/);
  });
});

describe('use as mask (⌃⌘M)', () => {
  it('masks the others with the bottom layer by alpha, and releases it again', () => {
    const out = maskByBottom(SQ, [1, 2, 3]);
    expect(out.source).toContain('mask-type="alpha"');
    const d = parseSvg(out.source);
    const g = d.nodes.find((n) => n.tag === 'g' && n.attrs.some((a) => a.name === 'data-mvs-live'))!;
    const kids = g.children.map((c) => d.nodes[c]).filter((n) => !n.attrs.some((a) => a.name === 'data-mvs-made'));
    // The bottom layer (the first rect) is now on top, as the mask, and hidden.
    expect(kids[kids.length - 1].attrs.find((a) => a.name === 'x')?.value).toBe('10');
    expect(kids[kids.length - 1].attrs.find((a) => a.name === 'visibility')?.value).toBe('hidden');
    const back = maskByBottom(out.source, out.select ?? []);
    expect(back.released).toBe(true);
    expect(back.source).not.toContain('mask-type');
    expect(back.source).not.toContain('visibility="hidden"');
    // The mask layer is back at the bottom.
    expect(
      parseSvg(back.source)
        .shapes.find((n) => n.tag === 'rect')!
        .attrs.find((a) => a.name === 'x')?.value,
    ).toBe('10');
  });

  it('needs two layers', () => {
    expect(maskByBottom(SQ, [1]).source).toBe(SQ);
  });
});
