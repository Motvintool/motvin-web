import { describe, expect, it } from 'vitest';
import paper from 'paper/dist/paper-core';
import { booleanShapes, outlineStroke } from './boolean';
import { centerline, convertToStroke } from './centerline';
import { parseSvg } from './svgDoc';

paper.setup(new paper.Size(1, 1));

const svg = (body: string, width = 2) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">\n  ${body}\n</svg>`;
const ids = (src: string) => parseSvg(src).shapes.map((n) => n.id);
const dOf = (src: string) => parseSvg(src).shapes.map((n) => n.attrs.find((a) => a.name === 'd')?.value ?? '');
const attrOf = (src: string, name: string) => parseSvg(src).shapes[0].attrs.find((a) => a.name === name)?.value;

/** Outlines a stroked drawing, then converts it back. */
async function roundTrip(body: string, width = 2) {
  const src = svg(body, width);
  const outlined = await outlineStroke(src, ids(src));
  const back = await convertToStroke(outlined.source, ids(outlined.source));
  return back.source;
}

/** The farthest any point of `a` is from the line `b` (both path data), sampled. */
function farthest(a: string, b: string) {
  const pa = new paper.CompoundPath({ pathData: a, insert: false });
  const pb = new paper.CompoundPath({ pathData: b, insert: false });
  let worst = 0;
  for (const child of pa.children as paper.Path[])
    for (let t = 0; t <= child.length; t += 0.25) worst = Math.max(worst, pb.getNearestPoint(child.getPointAt(t)).getDistance(child.getPointAt(t)));
  return worst;
}

describe('convert to stroke', () => {
  it('a straight line comes back as the same line and width', async () => {
    const out = await roundTrip('<path d="M4 12H20" />');
    expect(attrOf(out, 'stroke-width')).toBe('2');
    expect(attrOf(out, 'fill')).toBe('none');
    expect(farthest(dOf(out)[0], 'M4 12H20')).toBeLessThan(0.3);
    expect(farthest('M4 12H20', dOf(out)[0])).toBeLessThan(0.3);
  });

  it('keeps a thinner width', async () => {
    const out = await roundTrip('<path d="M4 6L20 18" />', 1.5);
    expect(attrOf(out, 'stroke-width')).toBe('1.5');
  });

  it('an L shape keeps its corner', async () => {
    const out = await roundTrip('<path d="M6 4V18H18" />');
    const d = dOf(out)[0];
    expect(farthest(d, 'M6 4V18H18')).toBeLessThan(0.35);
    expect(farthest('M6 4V18H18', d)).toBeLessThan(0.35);
  });

  it('a ring becomes a circle line', async () => {
    const out = await roundTrip('<circle cx="12" cy="12" r="7" />');
    const d = dOf(out)[0];
    const circle = 'M5 12A7 7 0 1 0 19 12A7 7 0 1 0 5 12Z';
    expect(farthest(d, circle)).toBeLessThan(0.3);
    expect(farthest(circle, d)).toBeLessThan(0.3);
  });

  it('a T keeps all three arms', async () => {
    const out = await roundTrip('<path d="M4 6H20M12 6V20" />');
    const d = dOf(out)[0];
    expect(farthest('M4 6H20M12 6V20', d)).toBeLessThan(0.4);
    expect(farthest(d, 'M4 6H20M12 6V20')).toBeLessThan(0.4);
  });

  it('a rounded box (frame) comes back as one line', async () => {
    const out = await roundTrip('<rect x="3" y="4" width="18" height="16" rx="3" />');
    const d = dOf(out)[0];
    expect(farthest(d, 'M6 4H18A3 3 0 0 1 21 7V17A3 3 0 0 1 18 20H6A3 3 0 0 1 3 17V7A3 3 0 0 1 6 4Z')).toBeLessThan(0.35);
  });

  it('leaves stroked shapes alone', async () => {
    const src = svg('<path d="M4 12H20" stroke="red" />');
    const r = await convertToStroke(src, ids(src));
    expect(r.source).toBe(src);
  });

  it('a pen (one filled shape: body, a cap line off its side, a separate bar) comes back as three clean lines', async () => {
    const src = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#0F1116" stroke-width="1.33" stroke-linejoin="round"><path d="M3.65 19.35V16.1L15.25 4.5 18.65 7.9 6.95 19.35Z"/><path d="M16.95 6.2 19.55 3.6"/><path d="M6.75 9.75 11.7 4.8"/></svg>`;
    const outlined = await outlineStroke(src, ids(src));
    const one = await booleanShapes(outlined.source, ids(outlined.source), 'union');
    const out = await convertToStroke(one.source, ids(one.source));
    expect(attrOf(out.source, 'stroke-width')).toBe('1.33');
    const d = dOf(out.source)[0];
    // The body is one closed line, plus the cap and the bar.
    expect(d.match(/M/g)).toHaveLength(3);
    expect(d.match(/Z/g)).toHaveLength(1);
    expect(farthest(d, 'M3.65 19.35V16.1L15.25 4.5 18.65 7.9 6.95 19.35ZM16.95 6.2 19.55 3.6M6.75 9.75 11.7 4.8')).toBeLessThan(0.45);
    // The cap line reaches the body's edge.
    const cap = new paper.Path({
      pathData: d
        .split('M')
        .filter(Boolean)
        .map((p) => 'M' + p)
        .find((p) => p.startsWith('M19'))!,
      insert: false,
    });
    const body = new paper.Path({ pathData: 'M3.65 19.35V16.1L15.25 4.5 18.65 7.9 6.95 19.35Z', insert: false });
    expect(body.getNearestPoint(cap.lastSegment.point).getDistance(cap.lastSegment.point)).toBeLessThan(0.2);
  });
  it('a pen nib: lines join up, the tip is one sharp V, and square corners stay sharp', async () => {
    const src = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#0F1116" stroke-width="2.1" stroke-linejoin="miter"><path d="M4.15 1.5H20.05V2.5C20.05 4.3 18.8 5.5 17 5.5H7.2C5.4 5.5 4.15 4.3 4.15 2.5Z"/><path d="M7.4 6.5 5.35 14.6 12.15 21.5 18.95 14.6 16.9 6.5"/><path d="M12.15 12 12.15 21"/></svg>`;
    const outlined = await outlineStroke(src, ids(src));
    const one = await booleanShapes(outlined.source, ids(outlined.source), 'union');
    const out = await convertToStroke(one.source, ids(one.source));
    expect(attrOf(out.source, 'stroke-linejoin')).toBe('miter');
    const parts = dOf(out.source)[0]
      .split('M')
      .filter(Boolean)
      .map((p) => 'M' + p);
    // The cap is one closed line; the nib is one line through its tip; the slit reaches the tip.
    expect(parts).toHaveLength(3);
    expect(parts.filter((p) => p.endsWith('Z'))).toHaveLength(1);
    const nib = new paper.Path({ pathData: parts.find((p) => !p.endsWith('Z') && p.includes('14.5'))!, insert: false });
    expect(nib.segments.some((sg) => Math.abs(sg.point.x - 12.15) < 0.2 && Math.abs(sg.point.y - 21.45) < 0.2)).toBe(true);
    // Its top ends sit on the cap's bottom line.
    expect(Math.abs(nib.firstSegment.point.y - 5.5)).toBeLessThan(0.2);
    expect(Math.abs(nib.lastSegment.point.y - 5.5)).toBeLessThan(0.2);
    // Sharp top corners of the cap.
    expect(parts.find((p) => p.endsWith('Z'))).toMatch(/4\.25 1\.5|20 1\.5/);
  });
  it('a filled blob too small to be a line gives nothing', () => {
    expect(centerline(paper, '', false)).toBeNull();
  });
});
