import { describe, expect, it } from 'vitest';
import { blendSteps, halftone, offsetRings, sunburst } from './effects';
import { parseSvg } from './svgDoc';
import { addLive, refreshLive } from './warp';

const doc = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n  ${body}\n</svg>`;
const ids = (src: string) => parseSvg(src).shapes.map((s) => s.id);

describe('logo effects', () => {
  it('blends, rings, sunbursts and halftones', async () => {
    const two = doc('<circle cx="20" cy="50" r="10" fill="#ff0000" />\n  <rect x="70" y="40" width="20" height="20" fill="#0000ff" />');
    const bl = await blendSteps(two, ids(two), 3);
    expect(parseSvg(bl.source).shapes).toHaveLength(5);
    expect(bl.select).toHaveLength(3);
    expect(bl.source).toMatch(/fill="#800080"/);

    const one = doc('<circle cx="50" cy="50" r="20" fill="#ff0000" />');
    const rings = await offsetRings(one, ids(one), 2, 4, ['#ffffff', '#000000']);
    const shapes = parseSvg(rings.source).shapes;
    expect(shapes).toHaveLength(3);
    // Outermost first (behind), the shape last.
    expect(rings.source.indexOf('#000000')).toBeLessThan(rings.source.indexOf('#ffffff'));
    expect(rings.source.indexOf('#ffffff')).toBeLessThan(rings.source.indexOf('#ff0000'));

    const sb = sunburst(one, [], 12, '#ffcc00', 0.5);
    expect(sb.source.indexOf('Sunburst')).toBeLessThan(sb.source.indexOf('<circle'));
    const ht = await halftone(one, ids(one), 6, 0, '#000000');
    expect(ht.source).toMatch(/data-name="Halftone"/);
  });

  it('makes clipping masks and filters as live effects', () => {
    const two = doc('<rect width="100" height="100" fill="#ff0000" />\n  <circle cx="50" cy="50" r="30" fill="#000" />');
    const clip = addLive(two, ids(two), { kind: 'clip' });
    expect(clip.source).toMatch(/<clipPath id="clip-[a-z0-9]+"/);
    expect(clip.source).toMatch(/clip-path="url\(#clip-[a-z0-9]+\)"/);
    expect(clip.source).toMatch(/visibility="hidden"/);
    const blur = addLive(clip.source, clip.select ?? [], { kind: 'glow', r: 6, color: '#ff00ff' });
    expect(blur.source).toMatch(/<filter id="fx-[a-z0-9]+"[^>]*><feGaussianBlur in="SourceAlpha" stdDeviation="6"/);
    // Refresh is stable.
    expect(refreshLive(blur.source)).toBe(blur.source);
  });
});

describe('deleting next to made parts', () => {
  it('keeps the markup whole when neighbours share a line', async () => {
    const { deleteNodes } = await import('./edit');
    const two = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n  <rect width="50" height="50" fill="#f00" />\n  <circle cx="50" cy="50" r="30" fill="#000" />\n</svg>`;
    const clip = addLive(
      two,
      parseSvg(two).shapes.map((s) => s.id),
      { kind: 'clip' },
    );
    const gone = deleteNodes(
      clip.source,
      parseSvg(clip.source).shapes.map((s) => s.id),
    );
    expect(parseSvg(gone).error).toBeFalsy();
    expect(parseSvg(refreshLive(gone)).error).toBeFalsy();
  });
});

describe('empty live groups', () => {
  it('go away once nothing of their own is left', () => {
    const empty = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n  <g data-mvs-live="glow:8,#a78bfa" data-mvs-fx="ab" data-name="Glow" filter="url(#fx-ab)">\n  </g>\n  <rect width="5" height="5" />\n</svg>`;
    const out = refreshLive(empty);
    expect(out).not.toMatch(/Glow/);
    expect(out).toMatch(/<rect/);
  });
});

describe('removing a live effect', () => {
  it('takes one off, and the last one leaves a plain group', async () => {
    const { removeLive } = await import('./warp');
    const one = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n  <rect width="50" height="50" fill="#f00" />\n</svg>`;
    const a = addLive(
      one,
      parseSvg(one).shapes.map((s) => s.id),
      { kind: 'glow', r: 4, color: '#ff00ff' },
    );
    const b = addLive(a.source, a.select!, { kind: 'outline', width: 3, color: '#ffffff' });
    const c = removeLive(b.source, b.select!, 0);
    expect(c.source).toMatch(/data-mvs-live="outline:3,#ffffff"/);
    expect(c.source).not.toMatch(/filter=/);
    const d = removeLive(c.source, c.select!, 0);
    expect(d.source).not.toMatch(/data-mvs-live|data-mvs-made/);
    expect(parseSvg(d.source).error).toBeFalsy();
  });
});
