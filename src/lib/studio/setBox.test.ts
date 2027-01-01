import { describe, expect, it } from 'vitest';
import { makeSymbols } from './commands';
import { selectionBounds, shapesWithin, translateNodes } from './edit';
import { asInstances, freshSets, growBox, instanceToVariant, keepBoxes, rehome, setAt, setPlaces, setSetBox, variantCopy, type SetFrame } from './setBox';
import { attr, nameLayers, ownNames, parseSvg } from './svgDoc';
import { detachSymbol, makeSymbol, mastersOf, placeInstance, refreshSymbols } from './symbols';
import { combine, setsOf, variantLabel } from './variants';

const loose = (id: string, x: number, fill = '#000'): SetFrame => ({
  id,
  x,
  y: 0,
  free: true,
  source: `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="${x} 0 100 100" overflow="visible"><rect x="${x}" y="0" width="100" height="100" fill="${fill}"/></svg>`,
});
const comp = (f: SetFrame, taken: string[] = []) => ({ ...f, source: makeSymbols(f.source, parseSvg(f.source).shapes.map((n) => n.id), taken).source }); // prettier-ignore
const keyOf = (f: SetFrame) => [...mastersOf(f.source).keys()][0];
const nameIn = (f: SetFrame) => [...mastersOf(f.source).values()][0].name;

const parts = [comp(loose('a', 0)), comp(loose('b', 120))];
const values = new Map([
  [keyOf(parts[0]), { 'Property 1': 'Rectangle 1' }],
  [keyOf(parts[1]), { 'Property 1': 'Rectangle 2' }],
]);
const set = keepBoxes(parts.map((f) => ({ ...f, source: combine(f.source, 's', 'Component 1', values) })));

describe("a component set's box", () => {
  it('goes round the variants with 20 px of room, and stays when one leaves', () => {
    const [s] = setPlaces(set);
    expect([s.home, s.stored, s.rect, s.mains.length]).toEqual(['', true, [-20, -20, 240, 120], 2]);
    const out = rehome(set, new Set([keyOf(set[1])]), [400, 300]);
    expect(out.left).toEqual(['Component 1/Rectangle 2']);
    expect(nameIn(out.frames[1])).toBe('Component 1/Rectangle 2');
    const [after] = setPlaces(out.frames);
    expect([after.rect, after.mains.length]).toEqual([[-20, -20, 240, 120], 1]);
    expect(out.frames[1].source).not.toMatch(/data-mvs-(set|variant)/);
  });

  it("an instance nobody renamed follows its main's name", () => {
    const inst = { ...set[1], id: 'i', source: asInstances(set[1].source) };
    const own = { ...inst, id: 'o', source: inst.source.replace('data-name="Component 1"', 'data-name="Mine"') };
    const out = rehome([...set, inst, own], new Set([keyOf(set[1])]), [400, 300]).frames;
    expect(out[2].source).toContain('data-name="Component 1/Rectangle 2"');
    expect(out[3].source).toContain('data-name="Mine"');
  });

  it('an instance stays where it is when its main moves, and shows a part of it that moved', () => {
    const art = `<svg viewBox="0 0 24 24"><rect x="1" y="1" width="5" height="5"/><rect x="7" y="1" width="5" height="5"/></svg>`;
    const made = makeSymbol(art, parseSvg(art).shapes.map((n) => n.id)); // prettier-ignore
    const main = parseSvg(made.source).shapes.map((n) => n.id);
    const inst = placeInstance(made.source, main, 0, 10);
    const at = (src: string) => {
      const d = parseSvg(src);
      const g = d.nodes.find((n) => attr(n, 'data-mvs-instance'))!;
      return shapesWithin(d, g).map((id) => selectionBounds(d, [id])!.slice(0, 2));
    };
    const mains = parseSvg(inst.source).shapes.slice(0, 2).map((n) => n.id); // prettier-ignore
    expect(at(inst.source)).toEqual([[1, 11], [7, 11]]); // prettier-ignore
    expect(at(refreshSymbols(translateNodes(inst.source, mains, 4, 3)))).toEqual([[1, 11], [7, 11]]); // prettier-ignore
    expect(at(refreshSymbols(translateNodes(inst.source, mains.slice(1), 4, 3)))).toEqual([[1, 11], [11, 14]]); // prettier-ignore
  });

  it("a main's layers keep their names next to an instance of it", () => {
    const inst = asInstances(set[1].source);
    expect(ownNames(inst)).toEqual([]);
    expect(nameLayers(set[1].source, ownNames(inst))).toBe(nameLayers(set[1].source));
  });

  it('a detached variant is a plain layer, out of its set', () => {
    const ids = parseSvg(set[0].source).shapes.map((n) => n.id);
    expect(detachSymbol(set[0].source, ids)).not.toMatch(/data-mvs-/);
  });

  it('moved inside its box a variant stays one', () => {
    expect(rehome(set, new Set([keyOf(set[1])]), [50, 50]).frames).toBe(set);
  });

  it('takes a component dropped in it, by its name', () => {
    const out = rehome(set, new Set([keyOf(set[1])]), [400, 300]).frames;
    const back = rehome(out, new Set([keyOf(set[1])]), [100, 50]);
    expect(back.joined).toEqual(['Component 1']);
    expect(setsOf(back.frames.map((f) => f.source)).get('s')!.props).toEqual([{ name: 'Property 1', values: ['Rectangle 1', 'Rectangle 2'] }]);
    const other = [...set, comp(loose('c', 600), ['Component 1'])];
    const joined = rehome(other, new Set([keyOf(other[2])]), [100, 50]).frames;
    expect(variantLabel(parseSvg(joined[2].source).nodes.find((n) => attr(n, 'data-mvs-symbol'))!)).toBe('Component 2');
  });

  it('puts a component in or out by the Layers list', () => {
    expect(rehome(set, new Set([keyOf(set[0])]), null, null).left).toEqual(['Component 1/Rectangle 1']);
    expect(rehome(set, new Set([keyOf(set[0])]), null, 's').frames).toBe(set);
  });

  it('grows for a new variant, and never shrinks', () => {
    const c = { ...set[0], id: 'c', source: variantCopy(set[0].source, keyOf(set[0]), [...values.values()]) };
    const far = { ...c, x: 0, y: 200, source: c.source.replace('viewBox="0 0', 'viewBox="0 0') };
    const [s] = setPlaces(growBox([...set, far], 's'));
    expect(s.rect).toEqual([-20, -20, 240, 320]);
    expect(s.mains[2].values).toEqual({ 'Property 1': 'Variant2' });
    const [big] = setPlaces(growBox(setSetBox(set, 's', '', [-100, -100, 900, 900]), 's'));
    expect(big.rect).toEqual([-100, -100, 900, 900]);
  });

  it('is found under a point, and a copied set is its own', () => {
    expect(setAt(setPlaces(set), [110, 110])?.key).toBe('s');
    expect(setAt(setPlaces(set), [300, 0])).toBe(null);
    const copy = freshSets(set);
    const places = setPlaces([...set, ...copy.map((f) => ({ ...f, id: `${f.id}2` }))]);
    expect(places.length).toBe(2);
    expect(places[1].mains.length).toBe(2);
  });

  it('works inside an artboard, in its own units', () => {
    const art = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24"><rect x="1" y="1" width="5" height="5"/><rect x="8" y="1" width="5" height="5"/></svg>`;
    const src = makeSymbols(art, parseSvg(art).shapes.map((n) => n.id)).source; // prettier-ignore
    const [a, b] = [...mastersOf(src).keys()];
    const made = combine(src, 's', 'Set', new Map([[a, { P: 'A' }], [b, { P: 'B' }]])); // prettier-ignore
    const [f] = keepBoxes([{ id: 'art', x: 100, y: 0, source: made }]);
    const [s] = setPlaces([f]);
    expect([s.home, s.rect, s.page]).toEqual(['art', [0, 0, 14, 7], [100, 0, 128, 14]]);
    const d = parseSvg(f.source);
    const inst = placeInstance(f.source, s.mains[1].ids, 0, 1);
    const v = instanceToVariant(inst.source, inst.select!, s.mains.map((m) => m.values))!; // prettier-ignore
    const [after] = setPlaces([{ ...f, source: v.source }]);
    expect(after.mains.map((m) => m.values.P).sort()).toEqual(['A', 'B', 'Variant2']);
    expect(after.mains.find((m) => m.values.P === 'Variant2')!.rect).toEqual([8, 2, 13, 7]);
    expect(d.shapes.length).toBe(2);
  });
});
