import { describe, expect, it } from 'vitest';
import { shapesWithin } from './edit';
import { addToSlot, canSlot, changesOn, emptySlot, makeSlot, ownSlots, renameSlot, resetChanges, resetSlot, slotsOf } from './instanceEdits';
import { attr, parseSvg, setAttrEdit, applyEdits } from './svgDoc';
import { deleteOrHide, instanceOf, pushToMain, drawnOf, refreshSymbols, swapInstance } from './symbols';
import { combine, exposable, inOrder, layerProps, lookSet, noteMain, orderProperties, orderValues, renameValue, setsOf } from './variants';

const rect = (name: string, x: number, more = '') => `<rect data-name="${name}" x="${x}" y="0" width="10" height="10" fill="#111111"${more}/>`;
const file = (main: string) =>
  refreshSymbols(
    `<svg viewBox="0 0 200 100"><g data-mvs-symbol="a" data-name="A">${main}</g><g data-mvs-instance="a" transform="translate(50 0)" data-name="A"><g data-mvs-made="symbol"></g></g></svg>`,
  );
const inst = (s: string, n = 0) => {
  const d = parseSvg(s);
  const g = d.nodes.filter((x) => attr(x, 'data-mvs-instance') !== undefined)[n];
  return { d, g, ids: shapesWithin(d, g) };
};
const set = (s: string, id: number, k: string, v: string) => applyEdits(s, [setAttrEdit(parseSvg(s).nodes[id], k, v)]);

describe('resetting one thing on an instance', () => {
  it('puts back only that, on the picked layer only', () => {
    let s = file(rect('One', 0) + rect('Two', 20));
    const [one, two] = inst(s).ids;
    s = set(set(set(s, one, 'fill', '#ff0000'), one, 'opacity', '0.5'), two, 'fill', '#00ff00');
    expect(changesOn(s, [one])).toEqual(['fill', 'opacity']);
    const out = resetChanges(s, [one], 'fill');
    const { d, ids } = inst(out);
    expect([attr(d.nodes[ids[0]], 'fill'), attr(d.nodes[ids[0]], 'opacity'), attr(d.nodes[ids[1]], 'fill')]).toEqual(['#111111', '0.5', '#00ff00']);
    expect(changesOn(resetChanges(s, inst(s).ids, null), inst(s).ids)).toEqual([]);
  });
  it('says nothing for a main or a fresh instance', () => {
    const s = file(rect('One', 0));
    expect(
      changesOn(
        s,
        parseSvg(s).shapes.map((n) => n.id),
      ),
    ).toEqual([]);
  });
});

describe('slots', () => {
  const slotted = () => {
    const s = file(rect('One', 0) + rect('Two', 20) + rect('Three', 40));
    const d = parseSvg(s);
    const main = shapesWithin(
      d,
      d.nodes.find((n) => attr(n, 'data-mvs-symbol') === 'a')!,
    );
    expect(canSlot(d, main)).toBe(false);
    return refreshSymbols(makeSlot(s, main.slice(1)).source);
  };
  it('are made from layers of a main, and show in its instances', () => {
    const { d, g } = inst(slotted());
    expect(slotsOf(d, g)).toMatchObject([{ name: 'Slot', own: false, empty: false }]);
  });
  it('hold their own layers while the rest follows the main', () => {
    let s = slotted();
    s = set(s, inst(s).ids[0], 'fill', '#ff0000');
    const out = addToSlot(s, inst(s).g.id, 'Slot', '<circle data-name="Mine" cx="5" cy="5" r="4"/>');
    s = refreshSymbols(out.source);
    expect(inst(s).ids.length).toBe(4);
    // The main changes: its layers outside the slot are drawn again, the slot stays.
    const d = parseSvg(s);
    s = refreshSymbols(set(s, d.shapes[0].id, 'width', '15'));
    const after = inst(s);
    expect(attr(after.d.nodes[after.ids[0]], 'width')).toBe('15');
    expect(attr(after.d.nodes[after.ids[0]], 'fill')).toBe('#ff0000');
    expect(after.ids.map((id) => attr(after.d.nodes[id], 'data-name'))).toEqual(['One', 'Two', 'Three', 'Mine']);
    expect(refreshSymbols(s)).toBe(s);
  });
  it('can be emptied and reset, keeping the other changes', () => {
    let s = slotted();
    s = set(s, inst(s).ids[0], 'fill', '#ff0000');
    const none = emptySlot(s, inst(s).g.id, 'Slot');
    expect(inst(none).ids.length).toBe(1);
    const back = resetSlot(none, inst(none).g.id, 'Slot');
    const { d, g, ids } = inst(back);
    expect(ids.length).toBe(3);
    expect(attr(d.nodes[ids[0]], 'fill')).toBe('#ff0000');
    expect(slotsOf(d, g)[0].own).toBe(false);
  });
  it('let a layer in them really be deleted', () => {
    let s = slotted();
    const { ids } = inst(s);
    expect(deleteOrHide(parseSvg(s), [ids[1]]).hide.length).toBe(1);
    s = ownSlots(s, [ids[1]]);
    expect(deleteOrHide(parseSvg(s), [ids[1]]).remove).toEqual([ids[1]]);
    // The whole instance picked is still one.
    expect(instanceOf(parseSvg(s), ids[1], new Set(ids))?.id).toBe(inst(s).g.id);
    expect(instanceOf(parseSvg(s), ids[1], new Set([ids[1]]))).toBe(null);
  });
  it('keep an instance put in them up to date with its own main', () => {
    let s = slotted().replace('</svg>', '<g data-mvs-symbol="b" data-name="B"><rect x="0" y="50" width="4" height="4" fill="#222222"/></g></svg>');
    s = addToSlot(s, inst(s).g.id, 'Slot', '<g data-mvs-instance="b" data-name="B"><g data-mvs-made="symbol"></g></g>').source;
    const d = parseSvg(s);
    const b = d.shapes.find((n) => attr(n, 'fill') === '#222222' && attr(n, 'data-mvs-m') === undefined)!;
    s = refreshSymbols(set(s, b.id, 'fill', '#00ff00'));
    expect(s.match(/#00ff00/g)!.length).toBe(2);
    expect(s).not.toContain('#222222');
  });
  it('go along when renamed, swapped or pushed', () => {
    let s = slotted();
    s = addToSlot(s, inst(s).g.id, 'Slot', '<circle data-name="Mine" cx="5" cy="5" r="4"/>').source;
    s = refreshSymbols(renameSlot(s, ['a'], 'Slot', 'Icon'));
    expect(slotsOf(inst(s).d, inst(s).g)).toMatchObject([{ name: 'Icon', own: true }]);
    const two = s.replace('</svg>', `<g data-mvs-symbol="b" data-name="B">${rect('One', 0)}<g data-mvs-slot="Icon">${rect('Else', 0)}</g></g></svg>`);
    const other = swapInstance(two, inst(two).ids, 'b', 'B');
    expect(inst(other).ids.map((id) => attr(inst(other).d.nodes[id], 'data-name'))).toContain('Mine');
    const mine = drawnOf(s, inst(s).ids)!;
    expect(pushToMain(s, 'a', mine.inner).split('data-mvs-instance')[0]).not.toContain('slot-own');
  });
});

describe('a set’s order and look', () => {
  const src = () =>
    combine(
      `<svg viewBox="0 0 9 9"><g data-mvs-symbol="a">${rect('x', 0)}</g><g data-mvs-symbol="b">${rect('x', 20)}</g></svg>`,
      's',
      'Set',
      new Map([
        ['a', { Size: 'Small', On: 'Yes' }],
        ['b', { Size: 'Large', On: 'No' }],
      ]),
    );
  const one = (s: string) => setsOf([s]).get('s')!;
  it('properties and values go in the order given', () => {
    const s = orderProperties(src(), 's', ['On', 'Size']);
    expect(one(s).props.map((p) => p.name)).toEqual(['On', 'Size']);
    expect(s).toContain('data-name="On=Yes, Size=Small"');
    const v = orderValues(s, 's', 'Size', ['Large', 'Small']);
    expect(one(v).props[1].values).toEqual(['Large', 'Small']);
    expect(one(renameValue(v, 's', 'Size', 'Large', 'Big')).props[1].values).toEqual(['Big', 'Small']);
  });
  it('a look is kept, and taken off', () => {
    const s = lookSet(src(), 's', { fill: '#ffffff' });
    expect(one(s).look).toEqual({ fill: '#ffffff' });
    expect(one(lookSet(s, 's', {})).look).toBeUndefined();
  });
  it('changing variant keeps only what the two had alike', () => {
    let s = src().replace('</svg>', '<g data-mvs-instance="a" data-name="Set"><g data-mvs-made="symbol"></g></g></svg>');
    s = refreshSymbols(s.replace(/(data-mvs-symbol="b"[\s\S]*?fill=")#111111/, '$1#999999'));
    s = set(set(s, inst(s).ids[0], 'fill', '#ff0000'), inst(s).ids[0], 'opacity', '0.5');
    const out = swapInstance(s, inst(s).ids, 'b', 'Set', undefined, true);
    const { d, ids } = inst(out);
    expect([attr(d.nodes[ids[0]], 'fill'), attr(d.nodes[ids[0]], 'opacity')]).toEqual(['#999999', '0.5']);
  });
  it('layer properties follow their main’s order, and nested ones can be kept out', () => {
    const s = file(rect('One', 0, ' data-mvs-prop-show="P"') + rect('Two', 9, ' data-mvs-prop-show="Q"'));
    const props = layerProps(inst(s).d, inst(s).g);
    expect(inOrder(props, 'show:Q;show:P').map((p) => p.name)).toEqual(['Q', 'P']);
    expect(noteMain(s, ['a'], 'data-mvs-link', 'https://x.y')).toContain('data-mvs-link="https://x.y"');
    const d = parseSvg(
      s.replace('</g><g data-mvs-instance', '<g data-mvs-instance="z" data-mvs-expose="off"><g data-mvs-made="symbol"></g></g></g><g data-mvs-instance'),
    );
    expect(
      exposable(
        d,
        d.nodes.find((n) => attr(n, 'data-mvs-symbol') === 'a')!,
      ),
    ).toMatchObject([{ key: 'z', on: false }]);
  });
});
