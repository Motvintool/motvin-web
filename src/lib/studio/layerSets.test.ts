import { describe, expect, it } from 'vitest';
import { makeSymbols } from './commands';
import { mastersOf } from './symbols';
import { attr, parseSvg } from './svgDoc';
import { combine, renameVariant, setsOf, variantLabel } from './variants';

const TWO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="1" y="1" width="4" height="4"/><rect x="8" y="8" width="4" height="4"/></svg>';
const made = makeSymbols(TWO, parseSvg(TWO).shapes.map((n) => n.id), ['Component 1']).source; // prettier-ignore
const [a, b] = [...mastersOf(made).keys()];
const variants = (src: string) => parseSvg(src).nodes.flatMap((n) => (attr(n, 'data-mvs-symbol') ? [variantLabel(n)] : []));

describe('component sets in Layers', () => {
  it('new components take the next free numbers in the file', () => {
    expect([...mastersOf(made).values()].map((m) => m.name)).toEqual(['Component 2', 'Component 3']);
    expect(variants(made)).toEqual([undefined, undefined]);
  });

  it('a variant shows its values only, and typing a name changes them', () => {
    const one = combine(made, 's', 'Component 4', new Map([[a, { 'Property 1': 'Rectangle 1' }], [b, { 'Property 1': 'Rectangle 2' }]])); // prettier-ignore
    expect(variants(one)).toEqual(['Rectangle 1', 'Rectangle 2']);
    expect(variants(renameVariant(one, 's', a, 'Big'))).toEqual(['Big', 'Rectangle 2']);
    const two = combine(made, 's', 'Button', new Map([[a, { Size: 'S', State: 'On' }], [b, { Size: 'L', State: 'Off' }]])); // prettier-ignore
    const out = renameVariant(two, 's', a, 'M, Off');
    expect(variants(out)).toEqual(['M, Off', 'L, Off']);
    expect(variants(renameVariant(out, 's', a, 'XL'))[0]).toBe('XL, Off');
    expect(variants(renameVariant(out, 's', a, ' '))[0]).toBe('M, Off');
    expect(setsOf([out]).get('s')!.name).toBe('Button');
  });
});
