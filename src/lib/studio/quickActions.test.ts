import { beforeAll, describe as group, expect, it } from 'vitest';
import { rotateNodes } from './edit';
import { makeBoolGroup } from './boolLive';
import { loadPaper } from './boolean';
import { exportSvg } from './share';
import { attr, parseSvg } from './svgDoc';
import { describe, detachSymbol, makeSymbol, mastersOf } from './symbols';
import { libraryMasters, makeLibrary } from './libraries';
import { maskOf, maskPicked } from './warp';

const wrap = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${inner}</svg>`;
const THREE = wrap('<rect x="1" y="1" width="4" height="4"/><circle cx="8" cy="8" r="3"/><path d="M4 4 9 9"/>');
const ids = (s: string) => parseSvg(s).shapes.map((n) => n.id);

group('quick actions', () => {
  beforeAll(async () => void (await loadPaper()));

  it('one layer masks the layers above it only, stays picked, and the same again takes it off', () => {
    const out = maskPicked(THREE, [ids(THREE)[1]]);
    const doc = parseSvg(out.source);
    expect(out.select).toHaveLength(1);
    expect(doc.nodes[out.select![0]].tag).toBe('circle');
    const g = doc.nodes[maskOf(doc, out.select!)!.group];
    expect(g.children.map((c) => doc.nodes[c].tag).filter((t) => t !== 'defs' && t !== 'mask')).toEqual(['path', 'circle']);
    expect(doc.shapes[0].tag).toBe('rect');
    const back = maskPicked(out.source, out.select!);
    expect(back.released).toBe(true);
    expect(maskOf(parseSvg(back.source), back.select!)).toBeNull();
    // As it was: the same order, no group left, the same layer picked.
    expect(parseSvg(back.source).shapes.map((n) => n.tag)).toEqual(['rect', 'circle', 'path']);
    expect(back.source).not.toContain('<g');
    expect(back.select!.map((id) => parseSvg(back.source).nodes[id].tag)).toEqual(['circle']);
  });

  it('nothing above: nothing to mask', () => {
    expect(maskPicked(THREE, [ids(THREE)[2]]).source).toBe(THREE);
  });

  it.each(['union', 'subtract', 'intersect', 'exclude'] as const)('one shape makes a %s group', (op) => {
    const out = makeBoolGroup(THREE, [ids(THREE)[0]], op);
    expect(out.source).toContain(`data-mvs-bool="${op}"`);
    expect(parseSvg(out.source).error).toBeNull();
    // Another operation changes it, not nests it.
    expect(makeBoolGroup(out.source, out.select!, 'union').source.match(/data-mvs-bool=/g)).toHaveLength(1);
  });

  it('a rectangle turned and turned back is a rectangle again', () => {
    const t = rotateNodes(THREE, [ids(THREE)[0]], 45);
    expect(parseSvg(rotateNodes(t, [ids(t)[0]], -45)).shapes[0].tag).toBe('rect');
  });
});

group('component descriptions', () => {
  const made = makeSymbol(THREE, [ids(THREE)[0]]).source;
  const key = [...mastersOf(made).keys()][0];
  const words = 'Use "this" <for> A & B\nSecond line';

  it('keeps any words and line breaks, and empty takes it off', () => {
    const out = describe(made, [key], words);
    expect(parseSvg(out).error).toBeNull();
    expect(mastersOf(out).get(key)!.desc).toBe(words);
    expect(out.split('\n').length).toBe(made.split('\n').length);
    expect(describe(out, [key], 'New')).toContain('data-mvs-desc="New"');
    expect(describe(out, [key], ' ')).toBe(made);
  });

  it('goes with a library, not with an export or a detached one', () => {
    const out = describe(made, [key], words);
    const lib = makeLibrary(
      { id: 'l', name: 'L' },
      { styles: { colour: [], text: [], effect: [] }, variables: { collections: [], vars: [] }, brushes: [], sources: [out] },
    );
    expect(libraryMasters([lib]).get(key)!.desc).toBe(words);
    expect(exportSvg(parseSvg(out))).not.toContain('data-mvs');
    const d = parseSvg(out);
    const g = d.nodes.find((n) => attr(n, 'data-mvs-desc') !== undefined)!;
    expect(detachSymbol(out, [d.shapes.find((n) => n.parent === g.id)!.id])).not.toContain('data-mvs-desc');
  });
});
