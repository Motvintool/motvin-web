import { pasteShapes, shapesToSvg } from './clipboard';
import { describe, expect, it } from 'vitest';
import { drillLayer, fitArtboard, rotateNodes, selectionBounds, setAttrsOn, setSelectionBox, shapesWithin, translateNodes } from './edit';
import { nameLayers, parseSvg } from './svgDoc';
import {
  detachSymbol,
  duplicateOrInstance,
  INSTANCE_ATTR,
  makeSymbol,
  mastersOf,
  pasteAsInstances,
  placeInstance,
  refreshSymbols,
  resetInstance,
  restoreMain,
  swapInstance,
  SYMBOL_ATTR,
} from './symbols';

const base = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect x="1" y="1" width="4" height="4" fill="#111111" /></svg>';

function withInstance() {
  const m = makeSymbol(base, [parseSvg(base).shapes[0].id]);
  return placeInstance(m.source, m.select!, 10, 0);
}
const instShapes = (src: string) => {
  const d = parseSvg(src);
  return shapesWithin(
    d,
    d.nodes.find((n) => n.attrs.some((a) => a.name === INSTANCE_ATTR))!,
  );
};
const mainShapes = (src: string) => {
  const d = parseSvg(src);
  return shapesWithin(
    d,
    d.nodes.find((n) => n.attrs.some((a) => a.name === SYMBOL_ATTR))!,
  );
};
const fillOf = (src: string, id: number) => parseSvg(src).nodes[id].attrs.find((a) => a.name === 'fill')?.value;

describe('components, like Figma', () => {
  it('an instance keeps its own colour while the main changes', () => {
    const one = withInstance().source;
    const over = refreshSymbols(setAttrsOn(one, instShapes(one), { fill: '#ff0000' }));
    expect(fillOf(over, instShapes(over)[0])).toBe('#ff0000');
    // The main changes colour and moves: the override stays, the geometry follows.
    const mainMoved = refreshSymbols(translateNodes(setAttrsOn(over, mainShapes(over), { fill: '#00ff00' }), mainShapes(over), 0, 0));
    expect(fillOf(mainMoved, instShapes(mainMoved)[0])).toBe('#ff0000');
    const resized = refreshSymbols(setAttrsOn(mainMoved, mainShapes(mainMoved), { width: '8' }));
    expect(parseSvg(resized).nodes[instShapes(resized)[0]].attrs.find((a) => a.name === 'width')?.value).toBe('8');
  });

  it('a main change reaches instances without overrides', () => {
    const one = withInstance().source;
    const out = refreshSymbols(setAttrsOn(one, mainShapes(one), { fill: '#00ff00' }));
    expect(fillOf(out, instShapes(out)[0])).toBe('#00ff00');
  });

  it('Reset instance drops overrides', () => {
    const one = withInstance().source;
    const over = refreshSymbols(setAttrsOn(one, instShapes(one), { fill: '#ff0000' }));
    const reset = resetInstance(over, instShapes(over));
    expect(fillOf(reset, instShapes(reset)[0])).toBe('#111111');
  });

  it('resizing an instance scales it as a whole', () => {
    const one = withInstance().source;
    const ids = instShapes(one);
    const out = setSelectionBox(one, ids, { x: 11, y: 1, w: 8, h: 8 });
    expect(out).toMatch(/data-mvs-instance="[^"]+" transform="matrix\(2 0 0 2/);
    // Still drawn from the main: a main change reaches it.
    const after = refreshSymbols(setAttrsOn(out, mainShapes(out), { fill: '#00ff00' }));
    expect(fillOf(after, instShapes(after)[0])).toBe('#00ff00');
  });

  it('an instance draws from a main in another artboard', () => {
    const one = withInstance().source;
    const masters = mastersOf(one);
    const key = [...masters.keys()][0];
    const other = `<svg viewBox="0 0 48 48"><g ${INSTANCE_ATTR}="${key}" data-name="Component 1"><g data-mvs-made="symbol"></g></g></svg>`;
    const drawn = refreshSymbols(other, masters);
    expect(drawn).toContain('fill="#111111"');
  });

  it('swap, restore main and paste-as-instance', () => {
    const one = withInstance().source;
    const second = makeSymbol(one.replace('</svg>', '<circle cx="30" cy="30" r="3" fill="#0000ff" /></svg>'), [
      parseSvg(one.replace('</svg>', '<circle cx="30" cy="30" r="3" fill="#0000ff" /></svg>')).shapes.slice(-1)[0].id,
    ]);
    const key2 = [...mastersOf(second.source).keys()].find((k) => !one.includes(k))!;
    const swapped = swapInstance(second.source, instShapes(second.source), key2, 'Component 2');
    expect(swapped).toContain('fill="#0000ff"');
    // Keeps its top-left corner.
    const cornerOf = (src: string) => {
      const dd = parseSvg(src);
      return selectionBounds(dd, instShapes(src))!.slice(0, 2);
    };
    expect(cornerOf(swapped)).toEqual(cornerOf(second.source));
    // Main deleted: instance keeps its look, Restore brings the main back.
    const d = parseSvg(one);
    const main = d.nodes.find((n) => n.attrs.some((a) => a.name === SYMBOL_ATTR))!;
    const noMain = one.slice(0, main.start) + one.slice(main.end);
    const restored = restoreMain(noMain, instShapes(noMain)).source;
    expect(restored).toContain(SYMBOL_ATTR);
    const clip = `<svg><g ${SYMBOL_ATTR}="${[...mastersOf(one).keys()][0]}" data-name="Component 1"><rect width="2" height="2" /></g></svg>`;
    expect(pasteAsInstances(clip, new Set(mastersOf(one).keys()))).toContain(INSTANCE_ATTR);
  });

  it('an instance measures where it shows, and Resize to fit keeps it in place', () => {
    const s =
      '<svg viewBox="0 0 24 24" width="24" height="24"><g data-mvs-instance="k" transform="translate(6 6)"><g data-mvs-made="symbol"><rect x="1" y="1" width="4" height="4" /></g></g></svg>';
    const fit = fitArtboard(s)!;
    expect(fit.dx).toBe(7);
    expect(fit.source).toContain('transform="translate(-1 -1)"');
    expect(fit.source).toContain('viewBox="0 0 4 4"');
  });

  it('rotating an instance turns it as a whole', () => {
    const one = withInstance().source;
    const out = rotateNodes(one, instShapes(one), 90);
    expect(out).toMatch(/data-mvs-instance="[^"]+" transform="matrix\(0 1 -1 0/);
    const after = refreshSymbols(setAttrsOn(out, mainShapes(out), { fill: '#00ff00' }));
    expect(fillOf(after, instShapes(after)[0])).toBe('#00ff00');
  });

  it('a pasted instance stays where it was copied from', () => {
    const one = withInstance().source;
    const doc = parseSvg(one);
    const inst = doc.nodes.find((n) => n.attrs.some((a) => a.name === 'data-mvs-instance'))!;
    const before = inst.attrs.find((a) => a.name === 'transform')!.value;
    const clip = shapesToSvg(one, [inst.id])!;
    const out = pasteShapes(one, clip)!.source;
    const insts = parseSvg(out).nodes.filter((n) => n.attrs.some((a) => a.name === 'data-mvs-instance'));
    expect(insts).toHaveLength(2);
    const t = insts[1].attrs.find((a) => a.name === 'transform')!.value;
    const [, , , , e, f] = t
      .replace(/[^\d.\s-]/g, ' ')
      .trim()
      .split(/\s+/)
      .map(Number);
    const [bx, by] = before
      .replace(/[^\d.\s-]/g, ' ')
      .trim()
      .split(/\s+/)
      .map(Number);
    expect([e, f]).toEqual([bx, by]);
  });

  it('detaching an instance leaves plain layers with no extra wrapper or notes', () => {
    const one = withInstance().source;
    const out = detachSymbol(one, instShapes(one));
    expect(out).not.toContain('data-mvs-made');
    expect(out).not.toContain('data-mvs-m=');
    expect(out).not.toContain('data-name="copy"');
    expect(out).not.toContain('data-mvs-instance');
  });
});

describe('figma component picking and copying', () => {
  const made = () => {
    const src = nameLayers(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g><circle cx="6" cy="6" r="3"/><rect x="12" y="12" width="4" height="4"/></g></svg>',
    );
    const doc = parseSvg(src);
    return makeSymbol(
      src,
      doc.shapes.map((n) => n.id),
    );
  };

  it('double-click goes into a component that holds one group, to the shape clicked', () => {
    // (Create component on a group makes the group itself the main, like Figma; this main was drawn holding a group.)
    const source = nameLayers(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g data-mvs-symbol="k1" data-name="Component 1"><g><circle cx="6" cy="6" r="3"/><rect x="12" y="12" width="4" height="4"/></g></g></svg>',
    );
    const doc = parseSvg(source);
    const select = doc.shapes.map((n) => n.id);
    const circle = doc.shapes.find((n) => n.tag === 'circle')!;
    // One level at a time: the group inside, then the shape, then no further.
    const group = drillLayer(doc, select!, circle.id)!;
    expect(group.id).toBe(circle.parent);
    expect(drillLayer(doc, select!, circle.id, group.id)?.id).toBe(circle.id);
    expect(drillLayer(doc, [circle.id], circle.id, circle.id)).toBeNull();
  });

  it('⌘D / Option-drag on a main gives an instance with the main layer names', () => {
    const { source, select } = made();
    const out = nameLayers(duplicateOrInstance(source, select!).source);
    const doc = parseSvg(out);
    expect(doc.nodes.filter((n) => n.attrs.some((a) => a.name === 'data-mvs-symbol'))).toHaveLength(1);
    const inst = doc.nodes.find((n) => n.attrs.some((a) => a.name === INSTANCE_ATTR))!;
    const names = shapesWithin(doc, inst).map((id) => doc.nodes[id].attrs.find((a) => a.name === 'data-name')?.value);
    expect(names).toEqual(['Ellipse 1', 'Rectangle 1']);
  });
});
