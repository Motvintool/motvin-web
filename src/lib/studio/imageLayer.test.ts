import { describe, expect, it } from 'vitest';
import { refreshLive } from './warp';
import { addImageLayer, convertToPath, rotateNodes, selectionBounds, setAttrsOn, translateNodes } from './edit';
import { exportSvg } from './share';
import { tidySvg } from './tidy';
import {
  addImageRect,
  anchorTiles,
  cropFor,
  dropUnusedPictures,
  followPins,
  pinTurnedPictures,
  fillWithImage,
  imageFillOf,
  NO_ADJUST,
  picturePlacement,
  syncFillBoxes,
  updateImageFill,
  upgradeImageLayers,
} from './imageFill';
import { addFillLayer, fillLayers, removeFillLayer } from './fills';
import { pasteShapes, shapesToSvg } from './clipboard';
import { attr, parseSvg } from './svgDoc';
import { makeSymbol, mastersOf, refreshSymbols } from './symbols';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const board = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100" fill="none"></svg>';

describe('image layers', () => {
  it('adds a picture as a layer, picked', () => {
    const out = addImageLayer(board, PNG, [10, 20, 40, 30], 'photo');
    const doc = parseSvg(out.source);
    const img = doc.nodes[out.select![0]];
    expect(img.tag).toBe('image');
    expect(attr(img, 'data-name')).toBe('photo');
    expect(selectionBounds(doc, out.select!)).toEqual([10, 20, 50, 50]);
  });

  it('keeps only embedded pictures in the export', () => {
    const safe = exportSvg(parseSvg(addImageLayer(board, PNG, [0, 0, 10, 10]).source));
    expect(safe).toContain(PNG);
    const outside = board.replace('</svg>', '<image href="https://example.com/a.png" x="0" y="0" width="10" height="10" /></svg>');
    expect(exportSvg(parseSvg(outside))).not.toContain('example.com');
  });

  it('moves, turns and stays a picture', () => {
    const added = addImageLayer(board, PNG, [10, 10, 40, 20]);
    const id = added.select![0];
    const moved = translateNodes(added.source, [id], 5, 5);
    expect(selectionBounds(parseSvg(moved), [id])).toEqual([15, 15, 55, 35]);
    const turned = rotateNodes(moved, [id], 90);
    const img = parseSvg(turned).nodes[id];
    expect(img.tag).toBe('image');
    expect(attr(img, 'transform')).toMatch(/^rotate\(90 35 25\)$/);
    const box = selectionBounds(parseSvg(turned), [id])!;
    expect(box.map((v) => Math.round(v))).toEqual([25, 5, 45, 45]);
    // Path tools leave it alone.
    expect(parseSvg(convertToPath(turned, [id])).nodes[id].tag).toBe('image');
  });
});

describe('image fills (Figma model)', () => {
  const pic = (src = board) => addImageRect(src, PNG, { w: 200, h: 100 }, [10, 10, 40, 40], 'photo');

  it('drops a picture as a rectangle filled with it, exported whole', () => {
    const out = pic();
    const doc = parseSvg(out.source);
    const n = doc.nodes[out.select[0]];
    expect(n.tag).toBe('rect');
    const f = imageFillOf(doc, n)!;
    expect(f.mode).toBe('fill');
    expect([f.w, f.h]).toEqual([200, 100]);
    const svg = exportSvg(doc);
    expect(svg).toContain('<pattern');
    expect(svg).toContain(PNG);
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(svg).not.toContain('data-mvs-mode');
  });

  it('changes mode, adjustments and tile; copies a shared fill first', () => {
    const out = pic();
    const id = out.select[0];
    let src = updateImageFill(out.source, id, { mode: 'fit', adjust: { ...NO_ADJUST, saturation: -100, exposure: 20 } });
    let f = imageFillOf(parseSvg(src), parseSvg(src).nodes[id])!;
    expect(f.mode).toBe('fit');
    expect(f.adjust.saturation).toBe(-100);
    expect(exportSvg(parseSvg(src))).toContain('feComponentTransfer');
    src = updateImageFill(src, id, { mode: 'tile', scale: 0.5 });
    f = imageFillOf(parseSvg(src), parseSvg(src).nodes[id])!;
    expect(f.mode).toBe('tile');
    expect(f.scale).toBeCloseTo(0.5);
    // Tiles follow the shape.
    const moved = anchorTiles(translateNodes(src, [id], 5, 0));
    expect(imageFillOf(parseSvg(moved), parseSvg(moved).nodes[id])!.pattern.attrs.find((a) => a.name === 'x')?.value).toBe('15');
  });

  it('crops: the picture stays put while the box changes', () => {
    const out = pic();
    const id = out.select[0];
    const doc = parseSvg(out.source);
    const f = imageFillOf(doc, doc.nodes[id])!;
    // Fill shows the middle 100×100 of the 200×100 picture in a 40×40 box: the picture spans 80×40.
    const place = picturePlacement(f, [10, 10, 50, 50]);
    expect(place).toEqual([-10, 10, 80, 40]);
    const crop = cropFor(f, [10, 10, 30, 50], place);
    expect(crop.map((v) => Math.round(v))).toEqual([50, 0, 50, 100]);
  });

  it('turns as a box with its picture, and pastes with its picture', () => {
    const out = pic();
    const id = out.select[0];
    const turned = rotateNodes(out.source, [id], 30);
    const n = parseSvg(turned).nodes[id];
    expect(n.tag).toBe('rect');
    expect(attr(n, 'transform')).toMatch(/^rotate\(30 /);
    const clip = shapesToSvg(out.source, [id])!;
    expect(clip).toContain(PNG);
    const pasted = pasteShapes(out.source, clip, { canvas: true })!;
    const d = parseSvg(pasted.source);
    const fills = d.shapes.map((s) => attr(s, 'fill'));
    expect(new Set(fills).size).toBe(2);
    expect(imageFillOf(d, d.nodes[pasted.select![0]])?.href).toBe(PNG);
  });

  it('fills an existing shape with a picture', () => {
    const src = board.replace('</svg>', '<circle cx="50" cy="50" r="20" fill="#f00" /></svg>');
    const id = parseSvg(src).shapes[0].id;
    const next = fillWithImage(src, [id], PNG, { w: 10, h: 10 });
    expect(imageFillOf(parseSvg(next), parseSvg(next).nodes[id])?.mode).toBe('fill');
  });
});

describe('pasting a turned picture', () => {
  it('stays a rectangle with its angle', () => {
    const out = addImageRect(board, PNG, { w: 200, h: 100 }, [10, 10, 40, 20]);
    const id = out.select[0];
    const turned = rotateNodes(out.source, [id], 30);
    const pasted = pasteShapes(turned, shapesToSvg(turned, [id])!, { canvas: true })!;
    const n = parseSvg(pasted.source).nodes[pasted.select![0]];
    expect(n.tag).toBe('rect');
    expect(attr(n, 'transform')).toMatch(/^rotate\(30 30 20\)$/);
  });
});

describe('image fill extras', () => {
  it('turns the picture a quarter, with its own opacity', () => {
    const out = addImageRect(board, PNG, { w: 200, h: 100 }, [0, 0, 40, 40]);
    const id = out.select[0];
    const src = updateImageFill(out.source, id, { turn: 1, opacity: 0.5 });
    const f = imageFillOf(parseSvg(src), parseSvg(src).nodes[id])!;
    expect([f.turn, f.w, f.h, f.opacity]).toEqual([1, 100, 200, 0.5]);
    expect(attr(f.image, 'transform')).toBe('translate(100 0) rotate(90)');
    expect(attr(f.image, 'width')).toBe('200');
  });

  it('lays a picture in a fill stack out at the shape box', () => {
    const out = addImageRect(board, PNG, { w: 20, h: 10 }, [10, 20, 40, 30]);
    const id = out.select[0];
    const stacked = syncFillBoxes(addFillLayer(out.source, id));
    const doc = parseSvg(stacked);
    const p = doc.nodes.find((n) => n.tag === 'pattern' && attr(n, 'id')?.startsWith('mvs-fills-'))!;
    expect([attr(p, 'patternUnits'), attr(p, 'x'), attr(p, 'width')]).toEqual(['userSpaceOnUse', '10', '40']);
    const layers = p.children.map((c) => doc.nodes[c]);
    expect(imageFillOf(doc, layers[0])?.href).toBe(PNG);
    expect(attr(layers[1], 'width')).toBe('40');
    // Follows a move.
    const moved = syncFillBoxes(translateNodes(stacked, [id], 5, 0));
    expect(
      attr(
        parseSvg(moved).nodes.find((n) => n.tag === 'pattern' && attr(n, 'id')?.startsWith('mvs-fills-'))!,
        'x',
      ),
    ).toBe('15');
  });

  it('upgrades an old picture layer to an image fill', () => {
    const old = board.replace('</svg>', `<image href="${PNG}" x="1" y="2" width="30" height="20" preserveAspectRatio="xMidYMid meet" data-name="pic" /></svg>`);
    const up = upgradeImageLayers(old);
    const doc = parseSvg(up);
    const n = doc.shapes[0];
    expect(n.tag).toBe('rect');
    expect(attr(n, 'data-name')).toBe('pic');
    expect(imageFillOf(doc, n)?.mode).toBe('fit');
  });

  it('drops a picture nothing shows any more', () => {
    const out = addImageRect(board, PNG, { w: 20, h: 10 }, [0, 0, 20, 10]);
    const adj = updateImageFill(out.source, out.select[0], { adjust: { ...NO_ADJUST, exposure: 0.5 } });
    expect(adj).toContain('mvs-adj-');
    const solid = setAttrsOn(adj, out.select, { fill: '#D9D9D9' });
    const clean = dropUnusedPictures(solid);
    expect(clean).not.toContain('mvs-img-');
    expect(clean).not.toContain('mvs-adj-');
    expect(dropUnusedPictures(adj)).toBe(adj);
  });

  it('keeps a turned picture at its angle when it becomes a path', () => {
    const out = addImageRect(board, PNG, { w: 20, h: 10 }, [0, 0, 20, 10]);
    const turned = rotateNodes(out.source, out.select, 30, [10, 5]);
    const pinned = pinTurnedPictures(turned, out.select);
    const path = followPins(convertToPath(pinned, out.select));
    const doc = parseSvg(path);
    const n = doc.shapes[0];
    expect(n.tag).toBe('path');
    expect(attr(n, 'transform')).toBeUndefined();
    const p = imageFillOf(doc, n)!.pattern;
    expect(attr(p, 'patternTransform')).toBe('rotate(30 10 5)');
    // Moving the path moves the picture with it.
    const moved = followPins(translateNodes(path, [n.id], 5, 0));
    expect(attr(imageFillOf(parseSvg(moved), parseSvg(moved).shapes[0])!.pattern, 'x')).toBe('5');
  });

  it("gives an instance in another artboard its main's picture", () => {
    const out = addImageRect(board, PNG, { w: 20, h: 10 }, [0, 0, 20, 10]);
    const main = makeSymbol(out.source, out.select);
    const masters = mastersOf(main.source);
    const key = [...masters.keys()][0];
    const other = board.replace('</svg>', `<g data-mvs-instance="${key}"><g data-mvs-made="symbol"></g></g></svg>`);
    const drawn = refreshSymbols(other, masters);
    const doc = parseSvg(drawn);
    const pic = doc.shapes.find((n) => imageFillOf(doc, n));
    expect(pic && imageFillOf(doc, pic)?.href).toBe(PNG);
  });

  it("an instance's changed picture is its own; the main's changes reach instances elsewhere", () => {
    const out = addImageRect(board, PNG, { w: 20, h: 10 }, [0, 0, 20, 10]);
    const main = makeSymbol(out.source, out.select);
    const key = [...mastersOf(main.source).keys()][0];
    const other = refreshSymbols(board.replace('</svg>', `<g data-mvs-instance="${key}"><g data-mvs-made="symbol"></g></g></svg>`), mastersOf(main.source));
    const pic = (src: string) => {
      const d = parseSvg(src);
      const n = d.shapes.find((x) => imageFillOf(d, x))!;
      return { id: n.id, fill: imageFillOf(d, n)! };
    };
    const own = updateImageFill(other, pic(other).id, { opacity: 0.5 });
    expect(attr(parseSvg(own).nodes[pic(own).id], 'fill')).not.toBe(attr(parseSvg(other).nodes[pic(other).id], 'fill'));
    // Kept through a redraw (an override).
    expect(pic(refreshSymbols(own, mastersOf(main.source))).fill.opacity).toBe(0.5);
    // The main's picture changed: the untouched instance follows.
    const PNG2 = 'data:image/png;base64,AAAA';
    const mainId = pic(main.source).id;
    const changed = updateImageFill(main.source, mainId, { href: PNG2, w: 20, h: 10 });
    expect(pic(refreshSymbols(other, mastersOf(changed))).fill.href).toBe(PNG2);
  });

  it('fills the artboard with a picture and exports it under the art', () => {
    const withRect = addImageRect(board, PNG, { w: 20, h: 10 }, [0, 0, 20, 10]).source;
    const doc0 = parseSvg(board);
    const framed = fillWithImage(board, [doc0.root!.id], PNG, { w: 40, h: 40 });
    const doc = parseSvg(framed);
    const f = imageFillOf(doc, doc.root!);
    expect(f?.href).toBe(PNG);
    const out = exportSvg(doc);
    expect(out).toMatch(/<svg[^>]*>\n  <rect x="0" y="0" width="100" height="100" fill="url\(#mvs-img-[\w]+\)" stroke="none" \/>/);
    expect(out).toContain('<pattern');
    expect(out).not.toContain('data-mvs-fill');
    // Tidy keeps picture fills (shapes' and the artboard's).
    const both = fillWithImage(withRect, [parseSvg(withRect).root!.id], PNG, { w: 40, h: 40 });
    const tidy = tidySvg(both).source;
    expect(tidy).toMatch(/<rect[^>]*fill="url\(#mvs-img-/);
    expect(tidy).toMatch(/data-mvs-fill="url\(#mvs-img-/);
  });

  it('stacks several fills on the artboard, like a Figma frame', () => {
    const one = board.replace('fill="none"', 'fill="none" data-mvs-fill="#ff0000"');
    const two = addFillLayer(one, parseSvg(one).root!.id);
    const d = parseSvg(two);
    const layers = fillLayers(d, d.root!);
    expect(layers?.map((l) => l.fill)).toEqual(['#ff0000', '#000000']);
    // The art keeps its own fill: nothing moves onto the artboard's fill attribute.
    expect(d.root && d.root.attrs.find((a) => a.name === 'fill')?.value).toBe('none');
    expect(exportSvg(d)).toMatch(/<rect x="0" y="0" width="100" height="100" fill="url\(#mvs-fills-1\)"/);
    const back = removeFillLayer(two, d.root!.id, layers![1].id);
    expect(back).toContain('data-mvs-fill="#ff0000"');
    expect(back).not.toContain('mvs-fills-');
  });
});

describe('a picture added after an effect', () => {
  // The effects' <defs> is rebuilt on every change: a picture put in it was wiped (a pasted picture showed nothing).
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const src = '<svg viewBox="0 0 24 24"><rect width="4" height="4"/><defs data-mvs-made="shape-fx"><filter id="f"/></defs></svg>';
  it('keeps a pasted picture', () => {
    const out = refreshLive(addImageRect(src, PNG, { w: 1, h: 1 }, [2, 2, 8, 8]).source);
    expect(out).toContain('<pattern');
    expect(out).toContain(PNG);
  });
  it('keeps a picture fill', () => {
    const out = refreshLive(fillWithImage(src, [1], PNG, { w: 1, h: 1 }));
    expect(out).toContain('<pattern');
  });
});

describe('hidden layers in the export', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  it('leaves out a hidden picture (a traced photo) and its data', () => {
    const src = addImageRect('<svg viewBox="0 0 24 24"><path d="M0 0h4v4z"/></svg>', PNG, { w: 1, h: 1 }, [2, 2, 8, 8]).source;
    const hidden = setAttrsOn(src, [parseSvg(src).shapes.find((n) => n.tag === 'rect')!.id], { visibility: 'hidden' });
    const out = exportSvg(parseSvg(hidden));
    expect(out).toContain('<path');
    expect(out).not.toContain('<rect');
    expect(out).not.toContain(PNG);
  });
  it('leaves out an eye-closed layer, keeps one used by id or shown again inside', () => {
    const out = exportSvg(
      parseSvg(
        '<svg viewBox="0 0 24 24"><circle r="2" display="none"/><path id="p" d="M0 0h1" visibility="hidden"/><use href="#p"/><g visibility="hidden"><rect width="1" height="1" visibility="visible"/></g></svg>',
      ),
    );
    expect(out).not.toContain('<circle');
    expect(out).toContain('M0 0h1');
    expect(out).toContain('<rect');
  });
});
