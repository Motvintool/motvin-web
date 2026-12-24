import { describe, expect, it } from 'vitest';
import { loadPaper } from './boolean';
import { applyWidths, buildShapes, faceRegions, paintFace, simplifyPaths, widthAt, widthInfo } from './regions';
import { exportFromSource } from './share';
import { parseSvg } from './svgDoc';
import { normalizePath } from './vector';

const TWO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
  <circle cx="9" cy="12" r="5" />
  <circle cx="15" cy="12" r="5" />
</svg>`;
const ids = (s: string) => parseSvg(s).shapes.map((n) => n.id);

describe('region tools', () => {
  it('finds the three areas two overlapping circles make', async () => {
    const paper = await loadPaper();
    const faces = faceRegions(paper, TWO, ids(TWO));
    expect(faces.length).toBe(3);
    expect(faces.map((f) => f.owners.length).sort()).toEqual([1, 1, 2]);
  });
  it('paints an area and unpaints it', async () => {
    const paper = await loadPaper();
    const lens = faceRegions(paper, TWO, ids(TWO)).find((f) => f.owners.length === 2)!;
    const painted = paintFace(paper, TWO, ids(TWO), lens);
    expect(painted.source).toMatch(/<path d="[^"]+" fill="currentColor" stroke="none" data-paint="true"/);
    expect(parseSvg(painted.source).shapes.length).toBe(3);
    const again = paintFace(
      paper,
      painted.source,
      painted.select!,
      faceRegions(paper, painted.source, painted.select!).find((f) => f.owners.length === 2)!,
    );
    expect(again.source).toBe(TWO);
  });
  it('merges all areas into one shape, or cuts one away', async () => {
    const paper = await loadPaper();
    const faces = faceRegions(paper, TWO, ids(TWO));
    const all = buildShapes(paper, TWO, ids(TWO), faces, 'merge');
    expect(parseSvg(all.source).shapes.length).toBe(1);
    expect(all.select!.length).toBe(1);
    const lens = faces.find((f) => f.owners.length === 2)!;
    const cut = buildShapes(paper, TWO, ids(TWO), [lens], 'remove');
    expect(parseSvg(cut.source).shapes.length).toBe(2);
    const merge = buildShapes(paper, TWO, ids(TWO), [lens], 'merge');
    expect(parseSvg(merge.source).shapes.length).toBe(3);
  });
  it('simplifies a path drawn with too many points', async () => {
    const paper = await loadPaper();
    const pts = Array.from(
      { length: 40 },
      (_, i) => `${(12 + 8 * Math.cos((i / 40) * 2 * Math.PI)).toFixed(3)} ${(12 + 8 * Math.sin((i / 40) * 2 * Math.PI)).toFixed(3)}`,
    );
    const src = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M${pts.join('L')}Z" /></svg>`;
    const out = simplifyPaths(paper, src, ids(src));
    const d = parseSvg(out).shapes[0].attrs.find((a) => a.name === 'd')!.value;
    expect(normalizePath(d).length).toBeLessThan(20); // was 42: a move, 40 lines and a close
  });
  it('gives a line a changing width, keeps its centre line, and goes back', async () => {
    const paper = await loadPaper();
    const src =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 12H20" /></svg>';
    const id = ids(src)[0];
    const wide = applyWidths(paper, src, id, [{ t: 0.5, w: 6 }]);
    const n = parseSvg(wide).nodes[id];
    expect(n.attrs.find((a) => a.name === 'fill')!.value).toBe('currentColor');
    expect(n.attrs.find((a) => a.name === 'stroke')!.value).toBe('none');
    const info = widthInfo(parseSvg(wide), n)!;
    expect(info.center).toBe('M4 12H20');
    expect(info.stops).toEqual([{ t: 0.5, w: 6 }]);
    expect(exportFromSource(wide)).not.toContain('data-vw');
    const box = new paper.CompoundPath({ pathData: n.attrs.find((a) => a.name === 'd')!.value, insert: false }).bounds;
    expect(box.height).toBeCloseTo(6, 0);
    expect(box.left).toBeCloseTo(3, 0);
    expect(applyWidths(paper, wide, id, [])).toBe(src);
  });
  it('eases widths between the set points', () => {
    expect(widthAt(2, [{ t: 0.5, w: 6 }], 0)).toBe(2);
    expect(widthAt(2, [{ t: 0.5, w: 6 }], 0.5)).toBe(6);
    expect(widthAt(2, [{ t: 0.5, w: 6 }], 0.25)).toBeCloseTo(4, 5);
  });
});
