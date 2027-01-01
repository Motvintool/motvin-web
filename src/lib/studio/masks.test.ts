import { describe, expect, it } from 'vitest';
import { deleteNodes, duplicateNodes, maskLimits, moveNodesTo, selectionBounds, shapesWithin, ungroupNodes } from './edit';
import { masksAsLayers } from './masks';
import { attr, parseSvg } from './svgDoc';
import { addLive, liveGroupOf, maskByBottom, maskGroupOf, MASKER_ATTR, maskOf, refreshLive, setMask, withoutMasks } from './warp';

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`;
const clipped = svg(
  '<defs><clipPath id="c"><circle cx="50" cy="50" r="20"/></clipPath></defs><g clip-path="url(#c)"><rect width="60" height="60" fill="#f00"/><rect x="40" width="60" height="60" fill="#00f"/></g>',
);
const maskers = (s: string) => parseSvg(s).nodes.filter((n) => attr(n, MASKER_ATTR) !== undefined);
const shapes = (s: string) => parseSvg(s).shapes.map((n) => n.id);
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('clips and masks from elsewhere', () => {
  it('become a mask group with the mask as a layer', () => {
    const out = masksAsLayers(clipped);
    expect(out).toContain('data-name="Mask group"');
    expect(maskers(out)).toHaveLength(1);
    expect(maskers(out)[0].tag).toBe('circle');
    expect(count(out, /<clipPath/g)).toBe(1);
    // Done once: opening it again changes nothing.
    expect(masksAsLayers(out)).toBe(out);
    expect(refreshLive(out)).toBe(out);
  });

  it('wrap a lone shape, and work inside one another', () => {
    const out = masksAsLayers(
      svg(
        '<defs><clipPath id="a"><rect width="50" height="50"/></clipPath><clipPath id="b"><circle r="30"/></clipPath></defs><g clip-path="url(#a)"><path d="M0 0H90V90Z" clip-path="url(#b)"/></g>',
      ),
    );
    const d = parseSvg(out);
    expect(d.error).toBeFalsy();
    expect(maskers(out)).toHaveLength(2);
    const inner = d.nodes[maskers(out).find((n) => n.tag === 'circle')!.parent!];
    expect(maskers(out).find((n) => n.tag === 'rect')!.parent).toBe(inner.parent);
  });

  it('keep a clip of several shapes as shapes (SVG takes no group there)', () => {
    const out = masksAsLayers(
      svg(
        '<defs><clipPath id="c" clip-rule="evenodd"><rect width="20" height="20"/><circle r="9"/></clipPath></defs><g clip-path="url(#c)"><rect width="60" height="60"/></g>',
      ),
    );
    expect(out).toMatch(/<clipPath id="clip-m1"[^>]*><rect clip-rule="evenodd"[^>]*><circle clip-rule="evenodd"[^>]*><\/clipPath>/);
  });

  it('keep a mask’s own colours, not its new group’s', () => {
    const out = masksAsLayers(
      svg(
        '<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="50" height="50"/></mask><g fill="#0f0" mask="url(#m)"><rect width="60" height="60"/></g>',
      ),
    );
    expect(out).toMatch(/<mask id="mask-m1"[^>]*><rect[^>]*fill="#000"/);
    expect(out).toContain('data-mvs-live="mask"');
  });

  it('are left alone when they can’t be the same', () => {
    const box = svg(
      '<defs><clipPath id="c" clipPathUnits="objectBoundingBox"><rect width=".5" height=".5"/></clipPath></defs><g clip-path="url(#c)"><rect width="60" height="60"/></g>',
    );
    expect(masksAsLayers(box)).toBe(box);
  });
});

describe('mask groups', () => {
  const open = masksAsLayers(clipped);
  it('release: the mask is an ordinary layer again', () => {
    const d = parseSvg(open);
    const out = maskByBottom(open, shapes(open));
    expect(out.released).toBe(true);
    expect(out.source).not.toMatch(/clip-path|clipPath|masker|hidden|data-mvs-live|Mask group/);
    expect(parseSvg(out.source).shapes.map((s) => s.tag)).toEqual(['circle', 'rect', 'rect']);
    expect(maskGroupOf(d, [maskers(open)[0].id])).not.toBeNull();
    expect(maskGroupOf(d, [shapes(open)[0]])).toBeNull();
  });

  it('can be made inside another group, masking only what was picked', () => {
    const src = svg('<g><circle r="30"/><rect width="9" height="9"/><rect x="50" width="9" height="9"/></g>');
    const [a, b] = shapes(src);
    const out = maskByBottom(src, [a, b]);
    const d = parseSvg(out.source);
    expect(maskers(out.source)[0].tag).toBe('circle');
    expect(shapesWithin(d, d.nodes[maskers(out.source)[0].parent!])).toHaveLength(2);
  });

  it('can be a group picked whole: its bottom layer masks the rest', () => {
    const src = svg('<g data-name="Group 1"><circle r="30"/><rect width="9" height="9"/></g>');
    const out = maskByBottom(src, shapes(src));
    expect(out.source).toContain('data-name="Mask group"');
    expect(maskers(out.source).map((n) => n.tag)).toEqual(['circle']);
    expect(out.select).toEqual(shapes(out.source));
    expect(maskByBottom(out.source, out.select!).released).toBe(true);
  });

  it('are as big as the mask when picked whole, and only clickable where they show', () => {
    const src = svg('<rect width="4" height="4"/><circle cx="50" cy="50" r="40"/>');
    const { source, select } = maskByBottom(src, shapes(src));
    const doc = parseSvg(source);
    expect(selectionBounds(doc, select!)).toEqual([0, 0, 4, 4]);
    const circle = doc.nodes.find((n) => n.tag === 'circle')!;
    expect(selectionBounds(doc, [circle.id])).toEqual([10, 10, 90, 90]);
    expect(
      maskLimits(doc)
        .get(circle.id)!
        .map((m) => m.map((n) => n.tag)),
    ).toEqual([['rect']]);
    const { group } = maskOf(doc, select!)!;
    const clip = setMask(source, group, { kind: 'clip' });
    expect(maskOf(parseSvg(clip), select!)).toEqual({ group, kind: 'clip', off: false });
    expect(clip).toContain('clip-path="url(#clip-');
    const off = setMask(source, group, { off: true });
    expect(maskOf(parseSvg(off), select!)).toMatchObject({ kind: 'alpha', off: true });
    expect(maskLimits(parseSvg(off)).size).toBe(0);
  });

  it('lose the mask with its layer, and never take another layer as one', () => {
    const out = refreshLive(deleteNodes(open, [maskers(open)[0].id]));
    expect(out).not.toMatch(/clip-path|visibility|data-mvs-live="clip"/);
    expect(parseSvg(out).shapes).toHaveLength(2);
  });

  it('show the mask layer once it’s out of the group', () => {
    const src = open.replace('</svg>', '<rect id="z" width="1" height="1"/></svg>');
    const z = parseSvg(src).shapes.at(-1)!.id;
    const out = refreshLive(moveNodesTo(src, [maskers(src)[0].id], z, 'after').source);
    expect(out).not.toMatch(/masker|hidden|clip-path/);
  });

  it('ungroup into plain layers', () => {
    const out = refreshLive(ungroupNodes(open, shapes(open)).source);
    expect(out).not.toMatch(/masker|hidden|clip-path/);
    expect(parseSvg(out).shapes).toHaveLength(3);
  });

  it('copies have a mask of their own', () => {
    const out = refreshLive(duplicateNodes(open, shapes(open)).source);
    expect(new Set([...out.matchAll(/<clipPath id="([^"]+)"/g)].map((m) => m[1])).size).toBe(2);
    expect(refreshLive(out)).toBe(out);
  });

  it('leave effects and colours of a layer inside to that layer', () => {
    const d = parseSvg(open);
    expect(liveGroupOf(d, [d.shapes[0].id])).toBeNull();
    expect(liveGroupOf(d, shapes(open))).not.toBeNull();
    expect(withoutMasks(d, shapes(open))).toHaveLength(2);
    expect(addLive(open, [d.shapes[0].id], { kind: 'blur', r: 2 }).source).toMatch(/<rect[^>]*data-mvs-live="blur:2"/);
  });

  it('from before the mark still work', () => {
    const old = open.replace(` ${MASKER_ATTR}="1"`, '');
    expect(maskers(refreshLive(old))).toHaveLength(1);
  });
});
