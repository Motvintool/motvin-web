import { describe, expect, it } from 'vitest';
import { makeSymbol, SYMBOL_ATTR } from './symbols';
import { attr, parseSvg } from './svgDoc';

const doc = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n  ${body}\n</svg>`;

describe('Create component on a group picked whole', () => {
  it('makes the group itself the main, keeping its name, like Figma', () => {
    const src = doc(
      '<g id="pair" data-name="Pair">\n    <circle cx="30" cy="50" r="10" fill="#f00" />\n    <circle cx="70" cy="50" r="10" fill="#00f" />\n  </g>',
    );
    const d = parseSvg(src);
    const out = makeSymbol(
      src,
      d.shapes.map((s) => s.id),
    );
    const after = parseSvg(out.source);
    const groups = after.nodes.filter((n) => n.tag === 'g');
    expect(groups).toHaveLength(1);
    expect(attr(groups[0], SYMBOL_ATTR)).toBeTruthy();
    expect(attr(groups[0], 'data-name')).toBe('Pair');
    expect(out.select).toEqual(after.shapes.map((s) => s.id));
  });

  it('still wraps loose shapes in a new component group', () => {
    const src = doc('<circle cx="30" cy="50" r="10" fill="#f00" />\n  <circle cx="70" cy="50" r="10" fill="#00f" />');
    const d = parseSvg(src);
    const out = makeSymbol(
      src,
      d.shapes.map((s) => s.id),
    );
    const after = parseSvg(out.source);
    const g = after.nodes.find((n) => n.tag === 'g')!;
    expect(attr(g, SYMBOL_ATTR)).toBeTruthy();
    expect(attr(g, 'data-name')).toBe('Component 1');
  });
});
