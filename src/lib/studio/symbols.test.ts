import { describe, expect, it } from 'vitest';
import { shapesWithin, translateNodes } from './edit';
import { parseSvg } from './svgDoc';
import { detachSymbol, INSTANCE_ATTR, makeSymbol, placeInstance, refreshSymbols, SYMBOL_ATTR } from './symbols';
import { attr } from './svgDoc';

const doc = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n  <rect x="10" y="10" width="10" height="10" fill="#f00" />\n</svg>`;

describe('symbols', () => {
  it('places copies that follow the master and move as wholes', () => {
    const sym = makeSymbol(
      doc,
      parseSvg(doc).shapes.map((s) => s.id),
    );
    expect(sym.source).toMatch(/data-mvs-symbol="c\w+"/);
    const key = /data-mvs-symbol="(c\w+)"/.exec(sym.source)![1];
    const inst = placeInstance(sym.source, sym.select!, 30, 0);
    expect(inst.source).toContain(`data-mvs-instance="${key}" transform="translate(30 0)"`);
    expect(inst.source.match(/<rect /g)).toHaveLength(2);
    expect(parseSvg(inst.source).error).toBeFalsy();
    expect(inst.source).toMatch(/<\/rect>|\/><\/g><\/g>/);
    // Change the master: the copy follows.
    const recoloured = refreshSymbols(inst.source.replace('fill="#f00"', 'fill="#00f"'));
    expect(recoloured.match(/fill="#00f"/g)).toHaveLength(2);
    // Move the copy: only its translate changes.
    const moved = translateNodes(recoloured, inst.select!, 5, 5);
    expect(moved).toMatch(/translate\(35 5\)/);
    // Move the whole master: the copy stays where it is on the page.
    const d = parseSvg(moved);
    const master = d.nodes.find((n) => attr(n, SYMBOL_ATTR) !== undefined)!;
    const both = refreshSymbols(translateNodes(moved, shapesWithin(d, master), 10, 0));
    expect(both).toMatch(/translate\(25 5\)/);
    expect(both).toMatch(/<rect data-name="copy" x="20"/);
    const plain = detachSymbol(both, inst.select!);
    expect(plain.split(INSTANCE_ATTR)).toHaveLength(1);
  });

  it('a copied main component becomes its own component, like Figma', () => {
    const one =
      '<svg viewBox="0 0 24 24"><g data-mvs-symbol="s1" data-name="Component 1"><rect width="2" height="2" /></g><g data-mvs-symbol="s1" data-name="Component 1"><rect width="2" height="2" /></g></svg>';
    const out = refreshSymbols(one);
    expect(out.match(/data-mvs-symbol="([^"]+)"/g)!.length).toBe(2);
    expect(new Set(out.match(/data-mvs-symbol="([^"]+)"/g)).size).toBe(2);
    expect(out).toContain('Component 2');
  });
});

describe('delete inside an instance', () => {
  it('hides the layer (an override that stays), deletes a whole instance', async () => {
    const { deleteOrHide } = await import('./symbols');
    const { setAttrsOn } = await import('./edit');
    const two = `<svg viewBox="0 0 100 100"><rect x="1" y="1" width="4" height="4"/><circle cx="20" cy="20" r="3"/></svg>`;
    const main = makeSymbol(two, [1, 2]);
    const placed = placeInstance(main.source, main.select!, 40, 0);
    const d = parseSvg(placed.source);
    const inst = d.nodes.find((n) => attr(n, INSTANCE_ATTR) !== undefined)!;
    const inner = shapesWithin(d, inst);
    expect(deleteOrHide(d, [inner[0]])).toEqual({ remove: [], hide: [inner[0]] });
    expect(deleteOrHide(d, inner)).toEqual({ remove: inner, hide: [] });
    const mainShape = shapesWithin(
      d,
      d.nodes.find((n) => attr(n, SYMBOL_ATTR) !== undefined)!,
    )[0];
    expect(deleteOrHide(d, [mainShape]).remove).toEqual([mainShape]);
    // The hidden layer stays hidden when the instance is redrawn, even after the main changes.
    const hidden = setAttrsOn(placed.source, [inner[0]], { visibility: 'hidden' });
    const changed = hidden.replace('width="4"', 'width="6"');
    const out = parseSvg(refreshSymbols(changed));
    const instAfter = out.nodes.find((n) => attr(n, INSTANCE_ATTR) !== undefined)!;
    const rect = out.nodes[shapesWithin(out, instAfter)[0]];
    expect(attr(rect, 'visibility')).toBe('hidden');
    expect(attr(rect, 'width')).toBe('6');
  });
});
