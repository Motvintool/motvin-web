import { describe, expect, it } from 'vitest';
import { addFillLayer, fillLayers, moveFillLayer, removeFillLayer, setFillLayer } from './fills';
import { cleanAttrs, parseSvg } from './svgDoc';

const SRC = '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" fill="#8b5cf6" /></svg>';
const rectId = (src: string) => parseSvg(src).shapes[0].id;
const layersOf = (src: string) => fillLayers(parseSvg(src), parseSvg(src).shapes[0])!;

describe('several fills', () => {
  it('turns a plain fill into two layers, the new one black at 20% on top', () => {
    const out = addFillLayer(SRC, rectId(SRC));
    expect(parseSvg(out).shapes).toHaveLength(1);
    expect(layersOf(out).map((l) => [l.fill, l.opacity])).toEqual([
      ['#8b5cf6', 1],
      ['#000000', 0.2],
    ]);
    // The pattern survives the cleaner.
    expect(cleanAttrs(parseSvg(out).shapes[0], parseSvg(out))).toContainEqual(['fill', 'url(#mvs-fills-1)']);
  });

  it('edits, hides, reorders and removes layers', () => {
    let out = addFillLayer(SRC, rectId(SRC));
    out = addFillLayer(out, rectId(out));
    expect(layersOf(out)).toHaveLength(3);
    out = setFillLayer(out, layersOf(out)[2].id, { fill: '#ff0000', opacity: 1 });
    expect(layersOf(out)[2]).toMatchObject({ fill: '#ff0000', opacity: 1 });
    out = setFillLayer(out, layersOf(out)[0].id, { hidden: true });
    expect(layersOf(out)[0].hidden).toBe(true);
    out = moveFillLayer(out, layersOf(out)[2].id, -1);
    expect(layersOf(out)[1].fill).toBe('#ff0000');
    out = removeFillLayer(out, rectId(out), layersOf(out)[1].id);
    out = removeFillLayer(out, rectId(out), layersOf(out)[1].id);
    // One left: back to a plain fill (still hidden), no pattern left over.
    expect(fillLayers(parseSvg(out), parseSvg(out).shapes[0])).toBeNull();
    expect(out).toContain('fill="#8b5cf6"');
    expect(out).toContain('fill-opacity="0"');
    expect(out).not.toContain('pattern');
  });
});

describe('several fills keep ids', () => {
  it('adds the pattern after every shape, so the picked shape keeps its id', () => {
    const src =
      '<svg viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" /></linearGradient></defs><rect width="4" height="4" fill="red" /><circle r="2" fill="blue" /></svg>';
    const id = parseSvg(src).shapes[0].id;
    const out = addFillLayer(src, id);
    expect(parseSvg(out).nodes[id].tag).toBe('rect');
    expect(parseSvg(out).shapes.map((s) => s.id)).toEqual(parseSvg(src).shapes.map((s) => s.id));
  });
});

describe('several fills in Colours', () => {
  it('lists each layer colour as a fill', async () => {
    const { listColors } = await import('./edit');
    const out = addFillLayer(SRC, rectId(SRC));
    expect(
      listColors(parseSvg(out))
        .filter((c) => c.attr === 'fill')
        .map((c) => c.value),
    ).toEqual(['#8b5cf6', '#000000']);
  });
});

describe('several strokes', () => {
  const LINE = '<svg viewBox="0 0 24 24"><path d="M2 12H22" stroke="#8b5cf6" stroke-width="2" /></svg>';
  it('stacks strokes in the icon units (a straight line has no area) and folds back to one', () => {
    const id = parseSvg(LINE).shapes[0].id;
    let out = addFillLayer(LINE, id, 'stroke');
    const layers = fillLayers(parseSvg(out), parseSvg(out).nodes[id], 'stroke')!;
    expect(layers.map((l) => [l.fill, l.opacity])).toEqual([
      ['#8b5cf6', 1],
      ['#000000', 1],
    ]);
    expect(out).toContain('patternUnits="userSpaceOnUse"');
    expect(out).toContain('x="-96" y="-96" width="216" height="216"');
    out = addFillLayer(out, id, 'stroke');
    expect(out.match(/width="216"/g)).toHaveLength(4);
    out = removeFillLayer(out, id, fillLayers(parseSvg(out), parseSvg(out).nodes[id], 'stroke')![2].id, 'stroke');
    out = removeFillLayer(out, id, fillLayers(parseSvg(out), parseSvg(out).nodes[id], 'stroke')![1].id, 'stroke');
    expect(out).toContain('stroke="#8b5cf6"');
    expect(out).not.toContain('pattern');
  });
});

describe('layer names', () => {
  it('names live text "Text", like Figma', async () => {
    const { nameLayers } = await import('./svgDoc');
    expect(nameLayers('<svg viewBox="0 0 24 24"><path d="M0 0H4" data-mvs-text="Hi" /></svg>')).toContain('data-name="Text 1"');
  });
});

describe('pasted copies', () => {
  it('a copy placed before its original takes the next number, the original keeps its name', async () => {
    const { renameCopies } = await import('./edit');
    const src = '<svg viewBox="0 0 24 24"><circle r="2" data-name="Circle 1" /><circle r="2" data-name="Circle 1" /><rect data-name="Circle 3" /></svg>';
    const copy = parseSvg(src).shapes[0].id;
    const out = renameCopies(src, [copy]);
    expect(parseSvg(out).shapes.map((s) => s.attrs.find((a) => a.name === 'data-name')?.value)).toEqual(['Circle 4', 'Circle 1', 'Circle 3']);
  });
});

describe('distribute spacing', () => {
  it('keeps the outer two and evens the gaps, a group counting once', async () => {
    const { distributeNodes, selectionBounds } = await import('./edit');
    const src =
      '<svg viewBox="0 0 24 24"><rect x="0" y="0" width="2" height="2" /><g><rect x="3" y="0" width="2" height="2" /><rect x="5" y="0" width="2" height="2" /></g><rect x="20" y="0" width="4" height="2" /></svg>';
    const doc = parseSvg(src);
    const g = doc.nodes.find((n) => n.tag === 'g')!.id;
    const ids = [doc.shapes[0].id, g, ...doc.nodes[g].children, doc.shapes[3].id];
    const out = parseSvg(distributeNodes(src, ids, 'h'));
    // Sizes 2 + 4 + 4 = 10 across 24: gaps of 7.
    expect(selectionBounds(out, out.nodes.find((n) => n.tag === 'g')!.children)![0]).toBeCloseTo(9);
    expect(selectionBounds(out, [out.shapes[0].id])![0]).toBe(0);
    expect(selectionBounds(out, [out.shapes[3].id])![0]).toBe(20);
  });
});

describe('align with a group', () => {
  it('moves a group as one block, its shapes keeping their places', async () => {
    const { alignNodes } = await import('./edit');
    const src =
      '<svg viewBox="0 0 24 24"><g><rect x="3" y="3" width="2" height="2" /><rect x="10" y="3" width="2" height="2" /></g><rect x="6" y="20" width="2" height="2" /></svg>';
    const doc = parseSvg(src);
    const g = doc.nodes.find((n) => n.tag === 'g')!;
    const out = parseSvg(alignNodes(src, [g.id, ...g.children, doc.shapes[2].id], 'left', [0, 0, 24, 24]));
    expect(out.shapes.map((s) => s.attrs.find((a) => a.name === 'x')?.value)).toEqual(['3', '10', '3']);
    // One group alone lines up with the frame, whole.
    const one = parseSvg(alignNodes(src, [g.id, ...g.children], 'right', [0, 0, 24, 24]));
    expect(one.shapes.map((s) => s.attrs.find((a) => a.name === 'x')?.value)).toEqual(['15', '22', '6']);
  });
});

describe('align a picked group (its shapes picked)', () => {
  it('treats a group whose shapes are all picked as the group', async () => {
    const { alignNodes } = await import('./edit');
    const src = '<svg viewBox="0 0 24 24"><g><rect x="3" y="3" width="2" height="2" /><rect x="10" y="3" width="2" height="2" /></g></svg>';
    const doc = parseSvg(src);
    const out = parseSvg(
      alignNodes(
        src,
        doc.shapes.map((s) => s.id),
        'right',
        [0, 0, 24, 24],
      ),
    );
    expect(out.shapes.map((s) => s.attrs.find((a) => a.name === 'x')?.value)).toEqual(['15', '22']);
  });
});
