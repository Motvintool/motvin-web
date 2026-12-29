import { describe, expect, it } from 'vitest';
import { parseSvg } from './svgDoc';
import {
  addShape,
  groupNodes,
  reorderNodes,
  resizeArtboard,
  setGrid,
  setSize,
  ungroupNodes,
  separateCut,
  clickPick,
  drillLayer,
  shapesWithin,
  parentLayer,
  wholeGroupShapes,
} from './edit';
import { isPastableSvg, pasteShapes, shapesToSvg } from './clipboard';

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
  <path d="M1 1h2" />
  <circle cx="12" cy="12" r="4" />
  <rect x="2" y="2" width="4" height="4" />
</svg>`;
const tags = (src: string) => parseSvg(src).shapes.map((n) => n.tag);
const idOf = (src: string, tag: string) => parseSvg(src).shapes.find((n) => n.tag === tag)!.id;

describe('layer order', () => {
  it('brings forward, sends backward, to front and to back', () => {
    const path = idOf(ICON, 'path');
    expect(tags(reorderNodes(ICON, [path], 'forward').source)).toEqual(['circle', 'path', 'rect']);
    expect(tags(reorderNodes(ICON, [path], 'front').source)).toEqual(['circle', 'rect', 'path']);
    const rect = idOf(ICON, 'rect');
    expect(tags(reorderNodes(ICON, [rect], 'backward').source)).toEqual(['path', 'rect', 'circle']);
    expect(tags(reorderNodes(ICON, [rect], 'back').source)).toEqual(['rect', 'path', 'circle']);
  });
  it('keeps the moved shape selected', () => {
    const r = reorderNodes(ICON, [idOf(ICON, 'path')], 'front');
    expect(r.select!.map((id) => parseSvg(r.source).nodes[id].tag)).toEqual(['path']);
  });
});

describe('group and ungroup', () => {
  it('wraps shapes in a group where the topmost was, and selects them', () => {
    const r = groupNodes(ICON, [idOf(ICON, 'path'), idOf(ICON, 'rect')]);
    const doc = parseSvg(r.source);
    const g = doc.nodes.find((n) => n.tag === 'g')!;
    expect(g.children.map((k) => doc.nodes[k].tag)).toEqual(['path', 'rect']);
    expect(doc.root!.children.map((k) => doc.nodes[k].tag)).toEqual(['circle', 'g']);
    expect(r.select!.length).toBe(2);
  });
  it('ungroups and moves the group look onto its children', () => {
    const src = ICON.replace('<path d="M1 1h2" />', '<g stroke="red" transform="translate(1 0)"><path d="M1 1h2" /></g>');
    const r = ungroupNodes(src, [idOf(src, 'path')]);
    expect(r.source).not.toContain('<g');
    expect(r.source).toContain('stroke="red"');
    expect(r.source).toContain('transform="translate(1 0)"');
  });
});

describe('shape tools', () => {
  it('draws a rectangle, a circle when square, an ellipse and a line', () => {
    expect(addShape(ICON, 'rect', [10, 10], [4, 2]).source).toContain('<rect x="4" y="2" width="6" height="8"');
    expect(addShape(ICON, 'ellipse', [2, 2], [8, 8]).source).toContain('<circle cx="5" cy="5" r="3"');
    expect(addShape(ICON, 'ellipse', [2, 2], [8, 6]).source).toContain('<ellipse cx="5" cy="4" rx="3" ry="2"');
    const line = addShape(ICON, 'line', [1, 2], [3, 4]);
    expect(line.source).toContain('<line x1="1" y1="2" x2="3" y2="4"');
    expect(parseSvg(line.source).nodes[line.select![0]].tag).toBe('line');
  });
  it('gives a stroke when the icon has none', () => {
    const filled = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h1"/></svg>';
    expect(addShape(filled, 'rect', [0, 0], [4, 4]).source).toMatch(/<rect [^>]*fill="none"[^>]*stroke="currentColor"/);
    // Logos draw solid shapes; a line is still a stroke.
    expect(addShape(ICON, 'rect', [0, 0], [4, 4], true).source).toMatch(/<rect [^>]*fill="currentColor" stroke="none"/);
    expect(addShape(filled, 'line', [0, 0], [4, 4], true).source).toMatch(/<line [^>]*stroke="currentColor"/);
  });
});

describe('copy and paste', () => {
  it('copies shapes as a standalone SVG carrying inherited settings', () => {
    const text = shapesToSvg(ICON, [idOf(ICON, 'circle')])!;
    expect(text).toContain('viewBox="0 0 24 24"');
    expect(text).toMatch(/<circle [^>]*stroke="currentColor"/);
    expect(text).toMatch(/<circle [^>]*fill="none"/);
    expect(isPastableSvg(text)).toBe(true);
    expect(isPastableSvg('hello')).toBe(false);
  });
  it('pastes into another icon in place and selects what was pasted', () => {
    const text = shapesToSvg(ICON, [idOf(ICON, 'circle')])!;
    const target = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M0 0h1"/></svg>';
    const r = pasteShapes(target, text)!;
    expect(r.source).toMatch(/<circle [^>]*fill="none"[^>]*cx="12" cy="12" r="4"/);
    expect(r.select!.map((id) => parseSvg(r.source).nodes[id].tag)).toEqual(['circle']);
  });
  it('a pasted shape with no fill of its own keeps SVG black when the new icon sets a fill', () => {
    const plain = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="2" height="2"/></svg>';
    const target = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"></svg>';
    expect(pasteShapes(target, plain)!.source).toMatch(/<rect [^>]*fill="#000"/);
  });
  it('an icon drawn at another size is fitted into the icon, with its transforms worked into the shapes', () => {
    const big =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><g transform="translate(512 0)"><path d="M0 0H512V512" stroke="#000" stroke-width="128"/></g></svg>';
    const target = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"></svg>';
    const out = pasteShapes(target, big)!.source;
    expect(out).not.toMatch(/transform=/);
    expect(out).toMatch(/<path d="M12 0 24 0 24 12" stroke="#000" stroke-width="3"/);
  });
});

describe('layers panel drag and lock', () => {
  it('moves a layer over another, under another, and into a group', async () => {
    const { moveNodesTo } = await import('./edit');
    const path = idOf(ICON, 'path');
    const rect = idOf(ICON, 'rect');
    expect(tags(moveNodesTo(ICON, [path], rect, 'after').source)).toEqual(['circle', 'rect', 'path']);
    expect(tags(moveNodesTo(ICON, [rect], path, 'before').source)).toEqual(['rect', 'path', 'circle']);
    const grouped = groupNodes(ICON, [idOf(ICON, 'circle')]).source;
    const g = parseSvg(grouped).nodes.find((n) => n.tag === 'g')!;
    const r = moveNodesTo(grouped, [idOf(grouped, 'rect')], g.id, 'inside');
    const doc = parseSvg(r.source);
    const g2 = doc.nodes.find((n) => n.tag === 'g')!;
    expect(g2.children.map((k) => doc.nodes[k].tag)).toEqual(['circle', 'rect']);
    expect(r.select!.map((id) => doc.nodes[id].tag)).toEqual(['rect']);
  });
  it('will not drop a group into itself', async () => {
    const { moveNodesTo } = await import('./edit');
    const grouped = groupNodes(ICON, [idOf(ICON, 'circle'), idOf(ICON, 'rect')]).source;
    const g = parseSvg(grouped).nodes.find((n) => n.tag === 'g')!;
    expect(moveNodesTo(grouped, [g.id], idOf(grouped, 'rect'), 'before').source).toBe(grouped);
  });
  it('locks and unlocks, and the lock never reaches the exported SVG', async () => {
    const { setLocked } = await import('./edit');
    const { isLocked } = await import('./svgDoc');
    const { exportFromSource } = await import('./share');
    const { tidySvg } = await import('./tidy');
    const locked = setLocked(ICON, [idOf(ICON, 'circle')], true);
    const doc = parseSvg(locked);
    expect(isLocked(doc, doc.nodes[idOf(locked, 'circle')])).toBe(true);
    expect(isLocked(doc, doc.nodes[idOf(locked, 'rect')])).toBe(false);
    expect(exportFromSource(locked)).not.toContain('data-locked');
    expect(tidySvg(locked).source).toContain('data-locked');
    expect(setLocked(locked, [idOf(locked, 'circle')], false)).not.toContain('data-locked');
  });
});

describe('setGrid', () => {
  it('scales the drawing and strokes with the grid', () => {
    const src = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M2 2L22 22"/></svg>';
    const out = setGrid(src, 48, 48);
    expect(out).toContain('viewBox="0 0 48 48"');
    expect(out).toContain('stroke-width="4"');
    expect(out).toContain('cx="24" cy="24" r="8"');
    expect(out).toMatch(/d="M4 4 ?L?44 44"/);
  });
  it('keeps the drawing centred on a wider grid', () => {
    const out = setGrid('<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/></svg>', 32, 24);
    expect(out).toContain('cx="16" cy="12" r="4"');
  });
});

describe('setSize', () => {
  it('sets the size and a matching grid, the drawing scaled to fit', () => {
    const out = setSize('<svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/></svg>', 48, 48);
    expect(out).toContain('width="48" height="48" viewBox="0 0 48 48"');
    expect(out).toContain('cx="24" cy="24" r="8"');
  });
});

describe('resizeArtboard', () => {
  it('grows the frame and keeps the drawing put', () => {
    const src = '<svg width="20" height="20" viewBox="0 0 20 20"><circle cx="10" cy="10" r="4"/></svg>';
    const right = resizeArtboard(src, 0, 0, 30, 20);
    expect(right).toContain('width="30" height="20" viewBox="0 0 30 20"');
    expect(right).toContain('cx="10" cy="10"');
    const left = resizeArtboard(src, 6, 2, 26, 22);
    expect(left).toContain('cx="16" cy="12"');
  });
});

describe('gluedPoints', () => {
  it('glues points on one spot inside one path, never in other layers', async () => {
    const { gluedPoints } = await import('./edit');
    const { parseSvg } = await import('./svgDoc');
    const { shapeHandles } = await import('./shapes');
    const doc = parseSvg('<svg viewBox="0 0 24 24"><path d="M18 4V14M18 14A2 2 0 1 1 18 18A2 2 0 1 1 18 14"/><line x1="18" y1="14" x2="22" y2="14"/></svg>');
    const [path] = doc.shapes;
    const end = shapeHandles(path).find((h) => h.kind === 'point' && h.at[0] === 18 && h.at[1] === 14)!;
    const out = gluedPoints(doc, [{ id: path.id, key: end.key }]);
    // The line's end plus the ring's start and end: all in the path; the separate line layer stays free.
    expect(out.every((r) => r.id === path.id)).toBe(true);
    expect(out.length).toBe(3);
  });
});

describe('separateCut', () => {
  it('gives each half of a cut line its own layer and keeps the rest', () => {
    const src = '<svg viewBox="0 0 24 24"><path d="M6 4V20M18 4 18 9M18 9 18 14" stroke="red" /></svg>';
    const out = separateCut(src, 1, [18, 9]);
    const paths = [...out.source.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
    expect(paths).toEqual(['M6 4V20', 'M18 4 18 9', 'M18 9 18 14']);
    expect(out.select).toEqual([1, 2, 3]);
    expect(out.source.match(/stroke="red"/g)?.length).toBe(3);
  });

  it('never drops a piece when a third line also ends at the cut (a house cut at its corner)', () => {
    const src = '<svg viewBox="0 0 24 24"><path d="M12 3 21 11M21 11 21 21 3 21 3 11 12 3M3 11 21 11" stroke="red" /></svg>';
    const out = separateCut(src, 1, [21, 11]);
    const paths = [...out.source.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
    expect(paths.sort()).toEqual(['M12 3 21 11', 'M21 11 21 21 3 21 3 11 12 3', 'M3 11 21 11'].sort());
  });
});

describe('nested groups, like Figma', () => {
  // Group A holds p1, p2 and group B (p3, p4); p5 sits on its own.
  const src = '<svg viewBox="0 0 24 24"><g><path d="M1 1H2"/><path d="M3 3H4"/><g><path d="M5 5H6"/><path d="M7 7H8"/></g></g><path d="M9 9H10"/></svg>';
  const doc = parseSvg(src);
  const ids = doc.shapes.map((n) => n.id);
  const [p1, p2, p3, p4, p5] = ids;
  it('a click picks the outermost group, or a loose shape', () => {
    expect(clickPick(doc, [], p3)).toEqual([p1, p2, p3, p4]);
    expect(clickPick(doc, [], p5)).toEqual([p5]);
  });
  it('double-click goes one level deeper each time, then null for point editing', () => {
    const a = shapesWithin(doc, drillLayer(doc, [], p3)!);
    expect(a).toEqual([p1, p2, p3, p4]);
    const b = shapesWithin(doc, drillLayer(doc, a, p3)!);
    expect(b).toEqual([p3, p4]);
    const c = shapesWithin(doc, drillLayer(doc, b, p3)!);
    expect(c).toEqual([p3]);
    expect(drillLayer(doc, c, p3)).toBeNull();
  });
  it('inside a group, a click picks at that level', () => {
    expect(clickPick(doc, [p1], p4)).toEqual([p3, p4]);
    expect(clickPick(doc, [p3], p4)).toEqual([p4]);
    expect(clickPick(doc, [p3], p2)).toEqual([p2]);
    expect(clickPick(doc, [p3], p5)).toEqual([p5]);
  });
  it('Esc goes up a level at a time', () => {
    expect(shapesWithin(doc, parentLayer(doc, [p3])!)).toEqual([p3, p4]);
    expect(shapesWithin(doc, parentLayer(doc, [p3, p4])!)).toEqual([p1, p2, p3, p4]);
    expect(parentLayer(doc, [p1, p2, p3, p4])).toBeNull();
  });
  it('a picked inner group shows as one box', () => {
    expect([...wholeGroupShapes(doc, [p3, p4])]).toEqual([p3, p4]);
    expect([...wholeGroupShapes(doc, [p3])]).toEqual([]);
  });
});
