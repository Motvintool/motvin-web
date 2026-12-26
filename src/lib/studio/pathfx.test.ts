import { describe, expect, it } from 'vitest';
import { distortShapes, knifeCut, makeCompound, pathfinder } from './pathfx';
import { parseSvg } from './svgDoc';

const doc = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n  ${body}\n</svg>`;
const TWO = doc('<rect x="0" y="0" width="60" height="60" fill="#f00" />\n  <rect x="30" y="30" width="60" height="60" fill="#00f" />');
const ids = (src: string) => parseSvg(src).shapes.map((s) => s.id);
const fills = (src: string) => parseSvg(src).shapes.map((s) => s.attrs.find((a) => a.name === 'fill')?.value);

describe('path tools', () => {
  it('runs the pathfinder', async () => {
    const divided = await pathfinder(TWO, ids(TWO), 'divide');
    expect(fills(divided.source).sort()).toEqual(['#00f', '#00f', '#f00']);
    const trimmed = await pathfinder(TWO, ids(TWO), 'trim');
    expect(fills(trimmed.source)).toEqual(['#f00', '#00f']);
    const cropped = await pathfinder(TWO, ids(TWO), 'crop');
    expect(fills(cropped.source)).toEqual(['#f00']);
    const minus = await pathfinder(TWO, ids(TWO), 'minusback');
    expect(fills(minus.source)).toEqual(['#00f']);
    const same = TWO.replace('#00f', '#f00');
    const merged = await pathfinder(same, ids(same), 'merge');
    expect(parseSvg(merged.source).shapes).toHaveLength(1);
  });

  it('cuts with the knife and distorts', async () => {
    const one = doc('<rect x="10" y="10" width="80" height="80" fill="#f00" />');
    const cut = await knifeCut(one, [], [50, 0], [50, 100]);
    expect(parseSvg(cut.source).shapes).toHaveLength(2);
    expect(cut.select).toHaveLength(2);
    for (const kind of ['pucker', 'twist', 'roughen'] as const) {
      const out = await distortShapes(one, ids(one), kind, kind === 'twist' ? 60 : -40);
      expect(out.source).toMatch(/<path d="M/);
      expect(out.select).toHaveLength(1);
    }
    const compound = makeCompound(TWO, ids(TWO));
    expect(parseSvg(compound.source).shapes).toHaveLength(1);
    expect(compound.source).toMatch(/fill-rule="evenodd"/);
  });
});
