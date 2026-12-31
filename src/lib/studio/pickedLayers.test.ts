import { describe, expect, it } from 'vitest';
import { pickedLayers, setAttrsOn, shapesWithin } from './edit';
import { attr, parseSvg } from './svgDoc';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">
  <rect id="bg" width="40" height="40" fill="#000" fill-opacity="0.04"/>
  <g id="dot" opacity="0">
    <circle id="ring" cx="20" cy="20" r="7" fill="#fff"/>
    <circle id="core" cx="20" cy="20" r="4" fill="#e95349"/>
  </g>
</svg>`;

const byId = (src: string, id: string) => parseSvg(src).nodes.find((n) => attr(n, 'id') === id)!;

describe('a group picked whole owns its opacity, like Figma', () => {
  it('stands for the group, not its shapes', () => {
    const doc = parseSvg(SVG);
    const g = byId(SVG, 'dot');
    expect(pickedLayers(doc, shapesWithin(doc, g)).map((n) => n.id)).toEqual([g.id]);
    // One shape inside it is just that shape; the background rectangle is itself.
    expect(pickedLayers(doc, [byId(SVG, 'ring').id]).map((n) => n.id)).toEqual([byId(SVG, 'ring').id]);
    expect(pickedLayers(doc, [byId(SVG, 'bg').id, ...shapesWithin(doc, g)]).map((n) => n.id)).toEqual([byId(SVG, 'bg').id, g.id]);
  });

  it('typing 100% on the picked group clears the group, so it shows again', () => {
    const doc = parseSvg(SVG);
    const g = byId(SVG, 'dot');
    const out = setAttrsOn(
      SVG,
      pickedLayers(doc, shapesWithin(doc, g)).map((n) => n.id),
      { opacity: null },
    );
    expect(attr(byId(out, 'dot'), 'opacity')).toBeUndefined();
    expect(attr(byId(out, 'ring'), 'opacity')).toBeUndefined();
  });
});
