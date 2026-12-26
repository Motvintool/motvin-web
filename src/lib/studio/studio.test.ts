import { describe, expect, it } from 'vitest';
import { parsePath, serializePath, splitPathAt } from './pathData';
import { parseSvg, viewBoxOf } from './svgDoc';
import {
  appendPoint,
  addPath,
  deleteNodes,
  deletePoint,
  duplicateNodes,
  flipNodes,
  joinNodes,
  listColors,
  moveHandleIn,
  replaceColor,
  splitNode,
  translateNodes,
  convertToPath,
} from './edit';
import { prettifySvg, tidySvg } from './tidy';
import { codeFor, decodeValue, encodeValue, exportFromSource, componentName, slugName } from './share';
import { shapeHandles } from './shapes';

const ARROW = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="m12 5 7 7-7 7" />
  <path d="M5 12h14" />
</svg>`;

describe('path data', () => {
  it('reads relative, implicit and H/V commands as absolute points', () => {
    const segs = parsePath('m12 5 7 7-7 7');
    expect(segs.map((s) => s.end)).toEqual([
      [12, 5],
      [19, 12],
      [12, 19],
    ]);
    expect(parsePath('M5 12h14')[1]).toMatchObject({ end: [19, 12], hv: 'H' });
  });

  it('writes back what it read', () => {
    for (const d of ['m12 5 7 7-7 7', 'M5 12h14', 'M3 3C4 4 5 5 6 6S8 8 9 9Z', 'M2 2a1 1 0 0 1 2 2']) {
      expect(serializePath(parsePath(d))).toBe(d);
    }
  });

  it('reads compact arc flags', () => {
    expect(parsePath('M0 0a1 1 0 011 1')[1]).toMatchObject({ cmd: 'A', arc: [1, 1, 0, 0, 1], end: [1, 1] });
  });

  it('writes the shortest form when asked', () => {
    expect(serializePath(parsePath('M 5.000 12.000 L 19 12'), { mode: 'shortest' })).toBe('m5 12h14');
  });

  it('splits a path at a point', () => {
    const parts = splitPathAt(parsePath('M0 0L10 0L10 10'), 1);
    expect(parts && parts.map((p) => serializePath(p))).toEqual(['M0 0 10 0', 'M10 0 10 10']);
  });
});

describe('svg document', () => {
  it('finds shapes and knows where their attributes are', () => {
    const doc = parseSvg(ARROW);
    expect(doc.error).toBeNull();
    expect(doc.shapes.map((s) => s.tag)).toEqual(['path', 'path']);
    const d = doc.shapes[0].attrs.find((a) => a.name === 'd')!;
    expect(ARROW.slice(d.valueStart, d.valueEnd)).toBe('m12 5 7 7-7 7');
    expect(viewBoxOf(doc)).toEqual([0, 0, 24, 24]);
  });

  it('reports a tag that is never closed', () => {
    expect(parseSvg('<svg><g><path d="M0 0"/></svg>').error).toBeTruthy();
  });
});

describe('edits', () => {
  const doc = parseSvg(ARROW);
  const [chevron, bar] = doc.shapes;

  it('moves one point and leaves the rest of a relative path in place', () => {
    const out = moveHandleIn(ARROW, chevron.id, '1:end', [20, 12]);
    expect(parsePath(parseSvg(out).shapes[0].attrs.find((a) => a.name === 'd')!.value).map((s) => s.end)).toEqual([
      [12, 5],
      [20, 12],
      [12, 19],
    ]);
  });

  it('moves whole elements, flips them, deletes them', () => {
    expect(translateNodes(ARROW, [bar.id], 1, 0)).toContain('d="M6 12h14"');
    expect(flipNodes(ARROW, [chevron.id], 'h')).toContain('d="m19 5-7 7 7 7"');
    const gone = deleteNodes(ARROW, [bar.id]);
    expect(parseSvg(gone).shapes).toHaveLength(1);
    expect(gone).not.toContain('M5 12h14');
  });

  it('deleting everything in a group deletes the group too, up through emptied groups', () => {
    const src =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g id="a"><g id="b"><path d="M1 1h2"/></g></g><g id="c"><path d="M4 4h2"/><path d="M8 8h2"/></g></svg>';
    const doc = parseSvg(src);
    const [p1, p2] = doc.shapes;
    const out = deleteNodes(src, [p1.id, p2.id]);
    expect(out).not.toContain('id="a"');
    expect(out).not.toContain('id="b"');
    expect(out).toContain('id="c"');
    expect(parseSvg(out).shapes).toHaveLength(1);
  });

  it('deletes a point, and the path when nothing is left to draw', () => {
    expect(deletePoint(ARROW, chevron.id, '2:end')).toContain('d="m12 5 7 7"');
    expect(parseSvg(deletePoint(ARROW, bar.id, '1:end')).shapes).toHaveLength(1);
  });

  it('duplicates, splits and joins', () => {
    const dup = duplicateNodes(ARROW, [bar.id]);
    expect(parseSvg(dup.source).shapes).toHaveLength(3);
    expect(dup.select).toEqual([bar.id + 1]);

    const split = splitNode(ARROW, chevron.id, '1:end');
    expect(parseSvg(split.source).shapes.map((s) => s.attrs.find((a) => a.name === 'd')?.value)).toEqual(['m12 5 7 7', 'M19 12l-7 7', 'M5 12h14']);

    const joined = joinNodes(ARROW, [chevron.id, bar.id]);
    const shapes = parseSvg(joined.source).shapes;
    expect(shapes).toHaveLength(1);
    expect(shapes[0].attrs.find((a) => a.name === 'd')?.value).toBe('M12 5l7 7-7 7M5 12h14');
  });

  it('draws with the pen: new path, then more points', () => {
    const started = addPath(ARROW, [2, 2]);
    expect(started.select).toHaveLength(1);
    const more = appendPoint(started.source, started.select![0], [4, 4]);
    expect(more).toContain('d="M2 2 4 4"');
  });

  it('turns shapes into paths', () => {
    const src = '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="4" height="4" fill="red"/></svg>';
    const out = convertToPath(src, [parseSvg(src).shapes[0].id]);
    expect(out).toBe('<svg viewBox="0 0 24 24"><path d="M2 2H6V6H2Z" fill="red" /></svg>');
  });

  it('lists colours and changes every use of one', () => {
    const colors = listColors(doc);
    expect(colors).toEqual([{ attr: 'stroke', value: 'currentColor', count: 1 }]);
    expect(replaceColor(ARROW, colors[0], '#ff0000')).toContain('stroke="#ff0000"');
  });

  it('leaves out an icon-wide colour no shape paints with', () => {
    const src = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect width="4" height="4" fill="currentColor" stroke="none"/></svg>';
    expect(listColors(parseSvg(src))).toEqual([{ attr: 'fill', value: 'currentColor', count: 1 }]);
  });

  it('shows handles for every kind of shape', () => {
    const src = '<svg><circle cx="12" cy="12" r="4"/><line x1="0" y1="0" x2="3" y2="3"/></svg>';
    const [circle, line] = parseSvg(src).shapes;
    expect(shapeHandles(circle).map((h) => h.at)).toEqual([
      [12, 12],
      [16, 12],
    ]);
    expect(shapeHandles(line)).toHaveLength(2);
  });
});

describe('tidy', () => {
  it('removes junk, unwraps groups, rounds numbers and moves shared strokes up', () => {
    const messy = `<?xml version="1.0"?><!-- made in a tool --><svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" class="x"><title>arrow</title><g clip-path="url(#a)" id="layer"><path d="M 5.0001 12.0004 L 19 12" stroke="#0F1116" style="stroke-width:2;stroke-linecap:round"/><path d="M12 5L19 12L12 19" stroke="#0F1116" stroke-width="2" stroke-linecap="round"/></g><defs><clipPath id="a"><rect width="24" height="24" fill="white"/></clipPath></defs></svg>`;
    const { source, error } = tidySvg(messy);
    expect(error).toBeNull();
    expect(source).toBe(`<svg
  xmlns="http://www.w3.org/2000/svg"
  width="24"
  height="24"
  viewBox="0 0 24 24"
  fill="none"
  stroke="#0f1116"
  stroke-width="2"
  stroke-linecap="round"
>
  <path d="m5 12h14" />
  <path d="m12 5 7 7-7 7" />
</svg>`);
    // Tidy is stable.
    expect(tidySvg(source).source).toBe(source);
  });

  it('keeps the source alone when it cannot be read', () => {
    expect(tidySvg('<svg><path').error).toBeTruthy();
  });

  it('lays out a one-line SVG without removing anything', () => {
    const out = prettifySvg('<svg viewBox="0 0 24 24" fill="none"><title>t</title><path d="M0 0L1 1"/></svg>');
    expect(out).toBe('<svg\n  viewBox="0 0 24 24"\n  fill="none"\n>\n  <title>t</title>\n  <path d="M0 0L1 1"/>\n</svg>');
  });
});

describe('share and code', () => {
  it('round-trips an icon through the link value', () => {
    const svg = '<svg><path d="M0 0"/><!-- é ✓ --></svg>';
    expect(decodeValue(encodeValue(svg))).toBe(svg);
    // A plain base64 value (as other tools write it) reads too.
    expect(decodeValue(btoa('<svg></svg>'))).toBe('<svg></svg>');
    expect(decodeValue('not base64 at all!')).toBeNull();
  });

  it('never lets markup outside the allow-list into exported code', () => {
    const out = exportFromSource('<svg onload="alert(1)" viewBox="0 0 24 24"><script>x</script><path d="M0 0L1 1" onclick="x" fill="url(#g)"/></svg>');
    expect(out).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">\n  <path d="M0 0L1 1" />\n</svg>');
  });

  it('writes a React component and file names', () => {
    expect(componentName('arrow right')).toBe('ArrowRight');
    expect(componentName('3d box')).toBe('Icon3dBox');
    expect(slugName('Arrow Right!')).toBe('arrow-right');
    const react = codeFor('<svg xmlns="http://www.w3.org/2000/svg" stroke-width="2">\n  <path d="M0 0" />\n</svg>', 'react', 'arrow-right');
    expect(react).toContain('export function ArrowRight(props)');
    expect(react).toContain('<svg strokeWidth="2" {...props}>');
  });
});

describe('edit panel actions', () => {
  const SRC = '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="4" height="4"/><circle cx="12" cy="12" r="2"/></svg>';
  const doc = parseSvg(SRC);
  const [rect, circle] = doc.shapes;

  it('measures, moves and resizes the selection box', async () => {
    const { selectionBounds, setSelectionBox } = await import('./edit');
    expect(selectionBounds(doc, [rect.id, circle.id])).toEqual([2, 2, 14, 14]);
    const out = setSelectionBox(SRC, [rect.id], { x: 10, y: 10, w: 8, h: 4 });
    expect(out).toContain('<rect x="10" y="10" width="8" height="4"/>');
  });

  it('aligns one element to the frame', async () => {
    const { alignNodes } = await import('./edit');
    expect(alignNodes(SRC, [circle.id], 'left', [0, 0, 24, 24])).toContain('cx="2"');
    expect(alignNodes(SRC, [rect.id], 'bottom', [0, 0, 24, 24])).toContain('y="20"');
  });

  it('rotates paths, and turns a rect into a path for odd angles', async () => {
    const { rotateNodes } = await import('./edit');
    const line = '<svg><path d="M0 0H10"/></svg>';
    expect(rotateNodes(line, [parseSvg(line).shapes[0].id], 90)).toContain('d="M5-5 5 5"');
    const out = rotateNodes(SRC, [rect.id], 45);
    expect(parseSvg(out).shapes[0].tag).toBe('path');
  });

  it('sets and removes attributes on elements and the root', async () => {
    const { setAttrsOn } = await import('./edit');
    const out = setAttrsOn(SRC, [doc.root!.id, rect.id], { 'stroke-width': '1.5' });
    expect(out.match(/stroke-width="1.5"/g)).toHaveLength(2);
    expect(setAttrsOn(out, [rect.id], { 'stroke-width': null })).toContain('<rect x="2" y="2" width="4" height="4"/>');
  });
});
