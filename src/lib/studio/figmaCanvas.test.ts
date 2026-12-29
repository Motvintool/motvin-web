import { describe, expect, it } from 'vitest';
import { growFree, hugFree } from './edit';
import { effectReach, exportSvg } from './share';
import { parseSvg, viewBoxOf } from './svgDoc';
import { makeSymbol, SYMBOL_ATTR } from './symbols';
import { addVariant, makeProp, propKindsFor, setsOf } from './variants';
import { selectionBounds, shapesWithin } from './edit';
import { addLive, allSame, refreshLive } from './warp';

const loose = (inner: string, box = '10 10 20 20') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${box.split(' ')[2]}" height="${box.split(' ')[3]}" overflow="visible">${inner}</svg>`;

describe('the open canvas, like Figma’s', () => {
  it('grows a loose layer’s canvas for the pen, and hugs it again after', () => {
    const src = loose('<rect x="10" y="10" width="20" height="20" fill="#111111" />');
    const grown = growFree(src, 10, 10, { x: -50, y: 0, w: 200, h: 100 })!;
    expect(viewBoxOf(parseSvg(grown.source))).toEqual([-50, 0, 200, 100]);
    expect([grown.dx, grown.dy]).toEqual([-60, -10]);
    expect(growFree(grown.source, -50, 0, { x: 0, y: 10, w: 20, h: 20 })).toBeNull();
    const hugged = hugFree(grown.source)!;
    expect(viewBoxOf(parseSvg(hugged.source))).toEqual([10, 10, 20, 20]);
    expect([hugged.dx, hugged.dy]).toEqual([60, 10]);
  });

  it('matches whole loose layers for Select same', () => {
    const a = loose('<rect x="10" y="10" width="20" height="20" fill="#4F46E5" />');
    const b = loose('<circle cx="20" cy="20" r="10" fill="#4f46e5" />');
    const c = loose('<circle cx="20" cy="20" r="10" fill="#4f46e5" /><circle cx="20" cy="20" r="5" fill="#000000" />');
    const id = [parseSvg(a).shapes[0].id];
    expect(allSame(a, id, 'fill', b)).toBe(true);
    expect(allSame(a, id, 'fill', c)).toBe(false);
  });

  it('puts a new variant below the other loose variants', () => {
    const base = loose('<rect data-name="Box" x="10" y="10" width="20" height="20" fill="#111111" />');
    const main = makeSymbol(base, [parseSvg(base).shapes[0].id]);
    const two = addVariant(main.source, main.select!, null)!;
    const set = setsOf([two.source]).get(two.set)!;
    const other = loose('<rect x="10" y="300" width="20" height="20" fill="#111111" />')
      .replace('<rect', `<g ${SYMBOL_ATTR}="z" data-mvs-set="${two.set}"><rect`)
      .replace('</svg>', '</g></svg>');
    const three = addVariant(two.source, main.select!, set, [other])!;
    const d = parseSvg(three.source);
    expect(selectionBounds(d, three.select!)![1]).toBeGreaterThan(320);
  });

  it('offers a property once', () => {
    const base = loose('<rect data-name="Box" x="10" y="10" width="20" height="20" fill="#111111" />');
    const main = makeSymbol(base, [parseSvg(base).shapes[0].id]);
    expect(propKindsFor(parseSvg(main.source), main.select!)).toEqual(['show']);
    const next = makeProp(main.source, main.select!, 'show');
    const d = parseSvg(next);
    expect(
      propKindsFor(
        d,
        shapesWithin(
          d,
          d.nodes.find((n) => n.tag === 'g')!,
        ),
      ),
    ).toEqual([]);
  });
});

describe('exports', () => {
  it('knows how far blurs and shadows reach', () => {
    expect(effectReach('<svg><rect /></svg>')).toBe(0);
    expect(effectReach('<svg><filter id="fx-1"><feGaussianBlur stdDeviation="4" /><feOffset dx="2" dy="6" /></filter></svg>')).toBe(18);
    // A background blur stays inside its shape.
    expect(effectReach('<svg><filter id="b1-f"><feGaussianBlur stdDeviation="40" /></filter></svg>')).toBe(0);
  });

  it('gives a big shadow room on a small shape, and shows it on a flat line', () => {
    const area = (inner: string, r: number) => {
      const src = loose(inner);
      const id = parseSvg(src).shapes[0].id;
      const out = addLive(src, [id], { kind: 'soft', dx: 0, dy: 4, r, spread: 0, color: '#000000', opacity: 0.25 });
      return /<filter[^>]*>/.exec(refreshLive(out.source))![0];
    };
    expect(area('<rect x="10" y="10" width="100" height="100" fill="#111111" />', 2)).toContain('width="200%"');
    expect(area('<rect x="10" y="10" width="100" height="4" fill="#111111" />', 10)).toContain('y="-850%"');
    expect(area('<path d="M10 20H90" fill="none" stroke="#111111" stroke-width="2" />', 2)).toContain('userSpaceOnUse');
  });

  it('leaves slices out', () => {
    const src = loose(
      '<rect x="10" y="10" width="20" height="20" fill="#111111" /><rect data-mvs-shape="slice" x="12" y="12" width="5" height="5" fill="none" />',
    );
    const out = exportSvg(parseSvg(src));
    expect(out.match(/<rect/g)).toHaveLength(1);
  });
});
