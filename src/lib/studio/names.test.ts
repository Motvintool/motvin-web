import { describe, expect, it } from 'vitest';
import { addShape, separateCut, shapesWithin, siblingLayer } from './edit';
import { exportSvg } from './share';
import { attr, nameLayers, NAME_ATTR, parseSvg } from './svgDoc';

const names = (source: string) =>
  parseSvg(source)
    .nodes.filter((n) => n.tag !== 'svg')
    .map((n) => attr(n, NAME_ATTR));

describe('nameLayers', () => {
  it('names arcs, spirals, grids and arrows for what they are, like Figma', () => {
    let src = '<svg viewBox="0 0 100 100"></svg>';
    for (const kind of ['arc', 'spiral', 'grid', 'polar'] as const) src = addShape(src, kind, [10, 10], [40, 40]).source;
    src = src.replace('</svg>', '<path d="M0 0L9 9" data-mvs-shape="arrow"/></svg>');
    expect(names(nameLayers(src))).toEqual(['Arc 1', 'Spiral 1', 'Grid 1', 'Polar grid 1', 'Arrow 1']);
  });
  const icon = '<svg viewBox="0 0 24 24"><g><path d="M5 3V9"/><path d="M5 13V21"/></g><path d="M19 3V13"/></svg>';

  it('numbers unnamed layers per kind, in drawing order', () => {
    expect(names(nameLayers(icon))).toEqual(['Group 1', 'Path 1', 'Path 2', 'Path 3']);
  });

  it('changes nothing when every layer already has its own name', () => {
    const named = nameLayers(icon);
    expect(nameLayers(named)).toBe(named);
  });

  it('keeps names when a cut adds layers: the new pieces get the next numbers', () => {
    const named = nameLayers(icon);
    const doc = parseSvg(named);
    const line = doc.nodes.find((n) => attr(n, NAME_ATTR) === 'Path 1')!;
    const cut = nameLayers(separateCut(markCut(named, line.id), line.id, [5, 6]).source);
    const after = names(cut);
    // The layers that were there keep their names; the cut-off piece is new.
    expect(after).toContain('Path 1');
    expect(after).toContain('Path 2');
    expect(after).toContain('Path 3');
    expect(after).toContain('Path 4');
    expect(new Set(after).size).toBe(after.length);
  });

  it('gives a copied name a new number', () => {
    const twice = '<svg viewBox="0 0 24 24"><path d="M1 1H5" data-name="Path 2"/><path d="M1 3H5" data-name="Path 2"/></svg>';
    expect(names(nameLayers(twice))).toEqual(['Path 2', 'Path 3']);
  });

  it('lets names you typed repeat', () => {
    const typed = '<svg viewBox="0 0 24 24"><path d="M1 1H5" data-name="Bar"/><path d="M1 3H5" data-name="Bar"/></svg>';
    expect(nameLayers(typed)).toBe(typed);
  });

  it('never exports the names', () => {
    expect(exportSvg(parseSvg(nameLayers(icon)))).not.toContain('data-name');
  });
});

/** A path with a point at the cut spot, so separateCut has two halves to split off. */
function markCut(source: string, id: number): string {
  const node = parseSvg(source).nodes[id];
  const d = attr(node, 'd')!;
  return source.replace(`d="${d}"`, 'd="M5 3V6M5 6V9"');
}

describe('siblingLayer (Tab)', () => {
  // Layers panel order, top first: Path 3, Group 1 (Path 2, Path 1).
  const doc = parseSvg('<svg viewBox="0 0 24 24"><g><path d="M5 3V9"/><path d="M5 13V21"/></g><path d="M19 3V13"/></svg>');
  it('starts at the top layer and treats a group as one step', () => {
    expect(shapesWithin(doc, siblingLayer(doc, [], false)!)).toEqual([4]);
    expect(shapesWithin(doc, siblingLayer(doc, [4], false)!)).toEqual([2, 3]);
    expect(shapesWithin(doc, siblingLayer(doc, [2, 3], false)!)).toEqual([4]);
    expect(shapesWithin(doc, siblingLayer(doc, [4], true)!)).toEqual([2, 3]);
  });
  it('stays inside the group when a layer in it is picked', () => {
    expect(shapesWithin(doc, siblingLayer(doc, [3], false)!)).toEqual([2]);
    expect(shapesWithin(doc, siblingLayer(doc, [2], false)!)).toEqual([3]);
  });
});
