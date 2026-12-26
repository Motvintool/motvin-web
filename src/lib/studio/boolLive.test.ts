import { beforeAll, describe, expect, it } from 'vitest';
import { loadPaper } from './boolean';
import { BOOL_OFF_ATTR, flattenBool, makeBoolGroup, paintTargetsOf, refreshBool, releaseBool } from './boolLive';
import { applyEdits, attr, parseSvg } from './svgDoc';

const two = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect x="10" y="10" width="50" height="50" fill="#f00" />
  <rect x="30" y="30" width="50" height="50" fill="#00f" />
</svg>`;

const ids = (src: string) => parseSvg(src).shapes.map((s) => s.id);
const result = (src: string) => parseSvg(src).shapes.find((s) => attr(s, 'data-mvs-made') === 'bool');

describe('live boolean groups', () => {
  beforeAll(async () => {
    await loadPaper();
  });

  it('keeps both shapes, hidden, inside a Subtract group with a drawn result', () => {
    const r = makeBoolGroup(two, ids(two), 'subtract');
    const doc = parseSvg(r.source);
    const g = doc.nodes.find((n) => attr(n, 'data-mvs-bool') === 'subtract')!;
    expect(attr(g, 'data-name')).toBe('Subtract');
    const rects = doc.shapes.filter((s) => s.tag === 'rect');
    expect(rects).toHaveLength(2);
    expect(rects.every((s) => attr(s, 'visibility') === 'hidden')).toBe(true);
    const made = result(r.source)!;
    expect(attr(made, 'fill')).toBe('#f00');
    expect(attr(made, 'visibility')).toBeUndefined();
    expect(attr(made, 'd')).toMatch(/^M/);
  });

  it('redraws the result when a shape inside moves', () => {
    const r = makeBoolGroup(two, ids(two), 'union');
    const before = attr(result(r.source)!, 'd');
    const doc = parseSvg(r.source);
    const blue = doc.shapes.find((s) => attr(s, 'fill') === '#00f')!;
    const moved = applyEdits(r.source, [
      { start: blue.start, end: blue.end, text: '<rect x="45" y="45" width="50" height="50" fill="#00f" visibility="hidden" />' },
    ]);
    const after = refreshBool(moved);
    expect(attr(result(after)!, 'd')).not.toBe(before);
    expect(after.match(/data-mvs-made="bool"/g)).toHaveLength(1);
  });

  it('changes the operation when the whole group is picked', () => {
    const r = makeBoolGroup(two, ids(two), 'union');
    const r2 = makeBoolGroup(r.source, r.select!, 'intersect');
    expect(r2.source).toMatch(/data-mvs-bool="intersect"/);
    expect(r2.source).toMatch(/data-name="Intersect"/);
    expect(r2.source.match(/data-mvs-bool=/g)).toHaveLength(1);
  });

  it('leaves a switched-off shape out of the result', () => {
    const r = makeBoolGroup(two, ids(two), 'union');
    const doc = parseSvg(r.source);
    const blue = doc.shapes.find((s) => attr(s, 'fill') === '#00f')!;
    const off = refreshBool(applyEdits(r.source, [{ start: blue.start + 5, end: blue.start + 5, text: ` ${BOOL_OFF_ATTR}="true"` }]));
    // Only the red square is left: a plain four-corner outline.
    const d = attr(result(off)!, 'd')!;
    expect(d.match(/[ML]/g)!.length).toBeLessThanOrEqual(5);
  });

  it('flattens to one plain path', () => {
    const r = makeBoolGroup(two, ids(two), 'exclude');
    const f = flattenBool(r.source, r.select!);
    const doc = parseSvg(f.source);
    expect(doc.shapes).toHaveLength(1);
    expect(f.source).not.toMatch(/data-mvs-bool|data-mvs-made|<g/);
    expect(doc.error).toBeFalsy();
  });

  it('ungrouping gives the shapes back, drawn again', () => {
    const r = makeBoolGroup(two, ids(two), 'subtract');
    const doc = parseSvg(r.source);
    const g = doc.nodes.find((n) => attr(n, 'data-mvs-bool'))!;
    const released = applyEdits(r.source, releaseBool(r.source, g, doc));
    expect(released).not.toMatch(/visibility=|data-mvs-made|data-mvs-bool/);
    expect(parseSvg(released).shapes).toHaveLength(2);
  });

  it('removes an emptied group', () => {
    const r = makeBoolGroup(two, ids(two), 'union');
    const doc = parseSvg(r.source);
    const rects = doc.shapes.filter((s) => s.tag === 'rect');
    const emptied = applyEdits(
      r.source,
      rects.map((s) => ({ start: s.start, end: s.end, text: '' })),
    );
    expect(refreshBool(emptied)).not.toMatch(/data-mvs-bool/);
  });
});

describe('exporting a boolean group', () => {
  beforeAll(async () => {
    await loadPaper();
  });
  it('keeps only the result, like Figma', async () => {
    const { exportFromSource } = await import('./share');
    const r = makeBoolGroup(two, ids(two), 'subtract');
    const out = exportFromSource(r.source);
    expect(out).not.toMatch(/<rect/);
    expect(out.match(/<path/g)).toHaveLength(1);
    expect(out).not.toMatch(/visibility|data-mvs/);
  });

  it('a union of lines keeps every line (stroked, like a cross)', () => {
    const lines = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#111" stroke-width="2">
  <path d="M4 12H20" />
  <path d="M12 4V20" />
</svg>`;
    const r = makeBoolGroup(lines, ids(lines), 'union');
    const made = result(r.source)!;
    const d = attr(made, 'd')!;
    expect(d.match(/M/g)).toHaveLength(2);
    expect(attr(made, 'fill-rule')).toBeUndefined();
  });

  it('a line joins a filled shape by the area its stroke covers', () => {
    const mixed = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <rect x="2" y="2" width="8" height="8" fill="#f00" />
  <path d="M12 12H22" fill="none" stroke="#00f" stroke-width="2" />
</svg>`;
    const r = makeBoolGroup(mixed, ids(mixed), 'union');
    const made = result(r.source)!;
    const doc = parseSvg(r.source);
    // The result reaches the line's far end (x 22), so the line took part.
    const xs = (attr(made, 'd') ?? '')
      .match(/-?[\d.]+/g)!
      .map(Number)
      .filter((_, i) => i % 2 === 0);
    expect(Math.max(...xs)).toBeGreaterThan(21);
    expect(attr(made, 'fill')).toBe('#f00');
    expect(doc.shapes.length).toBe(3);
  });

  it('paints a whole boolean group and loose shapes picked together', () => {
    const three = two.replace('</svg>', '  <circle cx="90" cy="90" r="5" />\n</svg>');
    const [a, b] = ids(three);
    const r = makeBoolGroup(three, [a, b], 'subtract');
    const doc = parseSvg(r.source);
    const g = doc.nodes.find((n) => attr(n, 'data-mvs-bool') === 'subtract')!;
    const rects = doc.shapes.filter((s) => s.tag === 'rect').map((s) => s.id);
    const circle = doc.shapes.find((s) => s.tag === 'circle')!.id;
    const all = doc.shapes.filter((s) => s.tag !== 'path' || attr(s, 'data-mvs-made') !== 'bool').map((s) => s.id);
    const made = result(r.source)!.id;
    const picked = paintTargetsOf(doc, [...all, made]);
    expect(picked.groups).toEqual([g.id]);
    expect(picked.loose).toEqual([circle]);
    expect(picked.ids).toEqual(expect.arrayContaining([rects[0], circle]));
    expect(picked.ids).toHaveLength(2);
    // Only part of the group picked: each shape stays itself.
    expect(paintTargetsOf(doc, [rects[1], circle])).toEqual({ ids: [rects[1], circle], groups: [], loose: [rects[1], circle] });
  });
});
