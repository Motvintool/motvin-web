import { describe, expect, it } from 'vitest';
import { rotateNodes, selectionBounds, setSelectionBox, translateNodes } from './edit';
import { flattened, flattenTransforms, needsFlatten } from './flatten';
import { inPixelUnits, stylesAsAttributes } from './pixelUnits';
import { attr, parseSvg } from './svgDoc';

const svg = (body: string, box = '0 0 32 32', size = 64) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${box}">${body}</svg>`;

// A Fluent Emoji medal in short: a coin with a gradient in the drawing's units, in a group with a blur.
const medal = svg(
  '<g filter="url(#f)"><circle cx="16" cy="20" r="10" fill="url(#g)"/></g><path d="M4 2h8v6H4z" fill="#c00"/>' +
    '<defs><filter id="f" x="5" y="9" width="22" height="22" filterUnits="userSpaceOnUse"><feOffset dx="1" dy="-1"/><feGaussianBlur stdDeviation="0.5"/></filter>' +
    '<linearGradient id="g" x1="16" y1="10" x2="16" y2="30" gradientUnits="userSpaceOnUse"><stop stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient></defs>',
);
const boxOf = (source: string, tag: string) => {
  const doc = parseSvg(source);
  return selectionBounds(doc, [doc.shapes.find((n) => n.tag === tag)!.id])!.map((v) => Math.round(v * 100) / 100);
};

describe('a colour drawing opened at another size', () => {
  const out = inPixelUnits(medal);
  it('has its selection box where the shape shows', () => {
    expect(out).not.toMatch(/\stransform=/);
    expect(boxOf(out, 'circle')).toEqual([12, 20, 52, 60]);
  });
  it('keeps its gradient and filter area beside the shape, and scales the blur and offset', () => {
    expect(out).toMatch(/<linearGradient id="g-2"[^>]*gradientTransform="matrix\(0\.05 0 0 0\.05 -0\.3 -0\.5\)"/);
    expect(out).not.toContain('userSpaceOnUse');
    expect(out).toMatch(/<filter id="f-2" x="-0\.05" y="-0\.05" width="1\.1" height="1\.1"/);
    expect(out).toContain('dx="2" dy="-2"');
    expect(out).toContain('stdDeviation="1"');
  });
  it('moves and resizes by what the box says', () => {
    const doc = parseSvg(out);
    const id = doc.shapes.find((n) => n.tag === 'circle')!.id;
    expect(boxOf(translateNodes(out, [id], 5, -3), 'circle')).toEqual([17, 17, 57, 57]);
    expect(boxOf(setSelectionBox(out, [id], { x: 0, y: 0, w: 20, h: 20 }), 'circle')).toEqual([0, 0, 20, 20]);
  });
});

describe('flattened', () => {
  it('fixes a saved file whose layers carry the scale', () => {
    const saved = svg('<g transform="matrix(2 0 0 2 0 0)"><circle cx="16" cy="20" r="10" fill="#fc0" stroke="#000"/></g>', '0 0 64 64');
    const out = flattened(saved);
    expect(boxOf(out, 'circle')).toEqual([12, 20, 52, 60]);
    expect(out).toContain('stroke-width="2"');
  });
  it('leaves files without transforms, components and turned pictures exactly as they are', () => {
    for (const body of [
      '<path d="M0 0h4v4z"/>',
      '<g data-mvs-instance="a" transform="translate(4 4)"><path d="M0 0h4v4z"/></g>',
      '<image href="data:image/png;base64,AAAA" x="0" y="0" width="4" height="4" transform="rotate(30 2 2)"/>',
    ]) {
      expect(needsFlatten(svg(body))).toBe(false);
      expect(flattened(svg(body))).toBe(svg(body));
    }
  });
  it('works turns, stretches and nested groups into the shapes', () => {
    const out = flattenTransforms(
      svg('<g transform="translate(10 0)"><rect x="0" y="0" width="4" height="2" transform="rotate(90)"/><circle r="2" transform="scale(2 1)"/></g>'),
    )!;
    expect(boxOf(out, 'path')).toEqual([8, 0, 10, 4]);
    expect(boxOf(out, 'ellipse')).toEqual([6, -2, 14, 2]);
  });
  it('writes out what a <use> shows', () => {
    const out = flattenTransforms(svg('<defs><path id="a" d="M0 0h4v4H0z"/></defs><use href="#a" x="3" y="5" fill="#f00"/>'))!;
    expect(boxOf(out, 'path')).toEqual([3, 5, 7, 9]);
    expect(out).toContain('fill="#f00"');
  });
  it('keeps a mask’s own colour, which Studio would drop', () => {
    const out = flattenTransforms(svg('<defs><mask id="m" fill="#fff"><path d="M0 0h9v9H0z"/></mask></defs><path mask="url(#m)" d="M0 0h20v20H0z"/>'))!;
    expect(out).toMatch(/<mask id="m-2"><g fill="#fff"><path/);
  });
});

describe('a clipped layer', () => {
  const source = svg(
    '<defs><clipPath id="c"><rect x="2" y="2" width="6" height="6"/></clipPath></defs><g clip-path="url(#c)"><circle cx="5" cy="5" r="5"/><circle cx="6" cy="6" r="1"/></g>',
  );
  const doc = parseSvg(source);
  const ids = doc.shapes.map((n) => n.id);
  const clip = (s: string) => parseSvg(s).nodes.find((n) => n.tag === 'rect' || n.tag === 'path')!;
  it('takes its clip along when it is moved whole', () => {
    expect(attr(clip(translateNodes(source, ids, 10, 0)), 'x')).toBe('12');
  });
  it('leaves the clip when only one shape in it moves', () => {
    expect(attr(clip(translateNodes(source, [ids[0]], 10, 0)), 'x')).toBe('2');
  });
  it('turns the clip too', () => {
    expect(clip(rotateNodes(source, ids, 45)).tag).toBe('path');
  });
});

it('reads colours from classes in a <style>, under the element’s own style', () => {
  const out = stylesAsAttributes(
    svg('<style>.a,.b{fill:#f00;filter:url(#x)} path{fill:#00f}</style><path class="a" d="M0 0h1"/><path class="b" style="fill:#0f0" d="M0 0h1"/>'),
  );
  const [a, b] = parseSvg(out).shapes;
  expect([attr(a, 'fill'), attr(b, 'fill'), attr(a, 'filter')]).toEqual(['#f00', '#0f0', 'url(#x)']);
});
