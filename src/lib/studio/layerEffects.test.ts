import { describe, expect, it } from 'vitest';
import { exportSvg } from './share';
import { addLive, liveGroupOf, parseLive, removeLive, setLiveAt, LIVE_ATTR } from './warp';
import { attr, parseSvg } from './svgDoc';

const base =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="4" y="4" width="8" height="8" fill="#f00" /><circle cx="18" cy="18" r="3" fill="#00f" /></svg>';
const soft = { kind: 'soft' as const, dx: 0, dy: 2, r: 2, color: '#000000', opacity: 0.25 };
const rectId = (src: string) => parseSvg(src).shapes.find((n) => n.tag === 'rect')!.id;

describe('layer effects, like Figma', () => {
  it('a drop shadow sits on the shape itself: no new group, same selection', () => {
    const r = addLive(base, [rectId(base)], soft);
    const doc = parseSvg(r.source);
    expect(doc.nodes.filter((n) => n.tag === 'g')).toHaveLength(0);
    const rect = doc.shapes.find((n) => n.tag === 'rect')!;
    expect(attr(rect, 'filter')).toMatch(/^url\(#fx-/);
    expect(r.select).toEqual([rect.id]);
    expect(r.source).toContain('<filter id="fx-');
    // The panel reads the shape's own effects.
    expect(parseLive(attr(liveGroupOf(doc, [rect.id])!, LIVE_ATTR))).toHaveLength(1);
  });

  it('changing and removing it keeps the shape and cleans up', () => {
    const one = addLive(base, [rectId(base)], soft).source;
    const blur = setLiveAt(one, [rectId(one)], 0, { kind: 'blur', r: 3 }).source;
    expect(blur).toContain('feGaussianBlur');
    const gone = removeLive(blur, [rectId(blur)], 0).source;
    expect(gone).not.toContain('<filter');
    expect(gone).not.toContain('filter=');
    expect(gone).not.toContain(LIVE_ATTR);
    expect(parseSvg(gone).shapes).toHaveLength(2);
  });

  it('exports with the filter working', () => {
    const one = addLive(base, [rectId(base)], soft).source;
    const out = exportSvg(parseSvg(one));
    expect(out).toContain('<filter id="fx-');
    expect(out).toMatch(/filter="url\(#fx-/);
    expect(out).not.toContain('data-mvs');
  });
});
