import { describe, expect, it } from 'vitest';
import { addArrowheads, alignStroke, blendOf, brushAlong, logoColors, meshFill, patternFill, recolour, setBlend } from './paint';
import { cleanAttrs, parseSvg } from './svgDoc';
import { addLive } from './warp';

const doc = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n  ${body}\n</svg>`;
const ids = (src: string) => parseSvg(src).shapes.map((s) => s.id);

describe('colour and strokes', () => {
  it('aligns strokes inside and outside', async () => {
    const sq = doc('<rect x="20" y="20" width="60" height="60" fill="#ff0000" stroke="#0000ff" stroke-width="4" />');
    for (const where of ['inside', 'outside'] as const) {
      const out = await alignStroke(sq, ids(sq), where);
      const shapes = parseSvg(out.source).shapes;
      expect(shapes).toHaveLength(2);
      expect(out.source).toMatch(/stroke="none"/);
      expect(out.source).toMatch(/<path d="M[^"]+" fill="#0000ff"/);
      expect(out.select).toHaveLength(1);
    }
  });

  it('adds arrowheads, a mesh, patterns and brushes', async () => {
    const line = doc('<path d="M10 50L90 50" fill="none" stroke="#000000" stroke-width="2" />');
    const arrows = addArrowheads(line, ids(line), 'both', 'triangle');
    // Like Figma: the arrowheads are part of the line (one layer), and choosing again replaces them.
    expect(parseSvg(arrows.source).shapes).toHaveLength(1);
    expect(arrows.source.match(/M/g)).toHaveLength(3);
    const again = addArrowheads(arrows.source, ids(arrows.source), 'end', 'triangle');
    expect(again.source.match(/M/g)).toHaveLength(2);
    const sq = doc('<rect x="0" y="0" width="100" height="100" fill="#ff0000" />');
    const mesh = meshFill(sq, ids(sq), ['#ff0000', '#00ff00', '#0000ff', '#ffff00'], 80);
    expect(mesh.source.match(/<radialGradient/g)).toHaveLength(4);
    expect(parseSvg(mesh.source).shapes).toHaveLength(5);
    for (const kind of ['dots', 'stripes', 'checks', 'waves'] as const) {
      const pat = await patternFill(sq, ids(sq), kind, 20, '#ffffff');
      expect(pat.source, kind).toMatch(/data-name="Pattern"/);
    }
    const two = doc('<path d="M10 80C30 20 70 20 90 80" fill="none" stroke="#000" />\n  <circle cx="50" cy="50" r="4" fill="#f00" />');
    for (const mode of ['scatter', 'pattern', 'art'] as const) {
      const out = await brushAlong(two, ids(two), mode, 5);
      expect(out.source, mode).toMatch(/data-name="(Scatter|Pattern brush|Art brush)"/);
      expect(out.source, mode).not.toMatch(/C30 20 70 20 90 80/);
    }
  });

  it('recolours, blends and outlines', () => {
    const two = doc('<rect width="10" height="10" fill="#ff0000" />\n  <rect x="20" width="10" height="10" fill="#00ff00" />');
    expect(logoColors(two)).toHaveLength(2);
    expect(recolour(two, 'shift', 120)).toMatch(/fill="#00ff00"[\s\S]*fill="#0000ff"/);
    expect(recolour(two, 'gray')).not.toMatch(/#ff0000/);
    const blended = setBlend(two, [ids(two)[0]], 'multiply');
    const node = parseSvg(blended).shapes[0];
    expect(blendOf(node)).toBe('multiply');
    expect(cleanAttrs(node)).toContainEqual(['style', 'mix-blend-mode:multiply']);
    expect(cleanAttrs({ ...node, attrs: [{ ...node.attrs[0], name: 'style', value: 'background:url(x)' }] })).toEqual([]);
    const out = addLive(two, ids(two), { kind: 'outline', width: 3, color: '#ffffff' });
    const again = addLive(out.source, out.select ?? [], { kind: 'outline', width: 6, color: '#000000' });
    expect(again.source).toMatch(/data-mvs-live="outline:3,#ffffff;outline:6,#000000"/);
    expect(again.source).toMatch(/stroke="#000000" stroke-width="12"/);
  });
});

describe('logoColors', () => {
  it('skips colours of gradients nothing uses', () => {
    const src =
      '<svg viewBox="0 0 24 24"><defs><radialGradient id="g1"><stop stop-color="#ff0000"/></radialGradient><linearGradient id="g2"><stop stop-color="#00ff00"/></linearGradient></defs><rect fill="url(#g2)" width="4" height="4"/><rect fill="#202d46" width="4" height="4"/></svg>';
    expect(logoColors(src).sort()).toEqual(['#00ff00', '#202d46']);
  });
});

describe('pruneDefs', () => {
  it('drops gradients nothing uses, chained ones and an empty defs', async () => {
    const { pruneDefs } = await import('./svgDoc');
    const src =
      '<svg viewBox="0 0 24 24">\n  <defs>\n    <linearGradient id="a"><stop stop-color="#f00"/></linearGradient>\n    <linearGradient id="b" href="#a"/>\n  </defs>\n  <rect width="4" height="4"/>\n</svg>';
    expect(pruneDefs(src)).toBe('<svg viewBox="0 0 24 24">\n  <rect width="4" height="4"/>\n</svg>');
    const kept = src.replace('<rect ', '<rect fill="url(#b)" ');
    expect(pruneDefs(kept)).toBe(kept);
  });
  it('deleting a meshed shape leaves no gradients', async () => {
    const { deleteNodes } = await import('./edit');
    const src = '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" fill="#8b5cf6"/></svg>';
    const meshed = await meshFill(src, [1], ['#8b7bff', '#ff7ab6', '#38bdf8', '#fde047'], 80);
    const group = parseSvg(meshed.source).nodes.find((n) => n.tag === 'g')!;
    expect(deleteNodes(meshed.source, [group.id])).not.toMatch(/Gradient/);
  });
});
