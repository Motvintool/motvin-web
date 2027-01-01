import { describe, expect, it } from 'vitest';
import { deleteNodes, moveNodesTo, outermost, shapesByMarkup } from './edit';
import { parseSvg } from './svgDoc';

// Paste to replace: the new shape takes the old one's place in the layer order (Figma), not the top.
describe('paste to replace keeps the depth', () => {
  it('moves the pasted shape after the replaced one, then removes it', () => {
    const src = `<svg viewBox="0 0 24 24">\n  <rect id="a" width="4" height="4" />\n  <circle id="b" r="3" />\n  <rect id="c" width="2" height="2" />\n  <path d="M0 0h1" />\n</svg>`;
    const doc = parseSvg(src);
    const b = doc.shapes.find((s) => s.tag === 'circle')!;
    const pasted = doc.shapes[doc.shapes.length - 1];
    const old = outermost(doc, [b.id]).map((n) => src.slice(n.start, n.end));
    const moved = moveNodesTo(src, [pasted.id], b.id, 'after');
    const md = parseSvg(moved.source);
    const keep = outermost(md, moved.select ?? []).map((n) => moved.source.slice(n.start, n.end));
    const gone = old.flatMap((m) => {
      const h = md.nodes.find((n) => moved.source.slice(n.start, n.end) === m);
      return h ? [h.id] : [];
    });
    const out = deleteNodes(moved.source, gone);
    const od = parseSvg(out);
    expect(od.shapes.map((s) => s.tag)).toEqual(['rect', 'path', 'rect']);
    expect(shapesByMarkup(out, keep)).toEqual([od.shapes[1].id]);
  });
});
