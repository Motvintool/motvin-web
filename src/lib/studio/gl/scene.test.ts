import { describe, expect, it } from 'vitest';
import { parseSvg } from '../svgDoc';
import { planLayers, sceneOf, type ScenePaint } from './scene';

const color = (css: string): [number, number, number, number] | null => (css === '#000' || css === '#000000' ? [0, 0, 0, 1] : [1, 1, 1, 1]);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('scene support', () => {
  it('a hidden traced picture does not stop the GPU drawing', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><image href="${PNG}" width="10" height="10" visibility="hidden"/><g><path d="M0 0H5V5Z" fill="#000"/></g></svg>`,
    );
    expect('paints' in sceneOf(doc, { tol: 0.05, color, currentColor: '#000' })).toBe(true);
    const s = sceneOf(doc, { tol: 0.01, color, currentColor: '#000' });
    expect('paints' in s && s.paints.length).toBe(1);
  });
  it('a hidden box filled with a picture does not stop it either', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><pattern id="mvs-img-a" width="1" height="1"><image href="${PNG}" width="10" height="10"/></pattern></defs><rect width="10" height="10" visibility="hidden" fill="url(#mvs-img-a)"/><path d="M0 0H5V5Z" fill="#000"/></svg>`,
    );
    expect('paints' in sceneOf(doc, { tol: 0.05, color, currentColor: '#000' })).toBe(true);
    const s = sceneOf(doc, { tol: 0.01, color, currentColor: '#000' });
    expect('paints' in s && s.paints.length).toBe(1);
  });
  it('a shown embedded picture is drawn on the card now', () => {
    const doc = parseSvg(`<svg viewBox="0 0 10 10"><image href="${PNG}" width="10" height="10"/><path d="M0 0H5V5Z"/></svg>`);
    expect('paints' in sceneOf(doc, { tol: 0.05, color, currentColor: '#000' })).toBe(true);
  });
  it('a picture shown again inside a hidden group is drawn (and a hidden one isn’t)', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><g visibility="hidden"><image href="${PNG}" width="10" height="10" visibility="visible"/><image href="${PNG}" width="5" height="5"/></g></svg>`,
    );
    const s = sceneOf(doc, { tol: 0.05, color, currentColor: '#000' });
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.map((p) => p.fill?.kind)).toEqual(['image']);
  });
});

describe('gradients, pictures and mixed layers', () => {
  const opts = { tol: 0.05, color, currentColor: '#000' };
  const at = (f: NonNullable<ScenePaint['fill']>, x: number, y: number) => [f.m[0] * x + f.m[2] * y + f.m[4], f.m[1] * x + f.m[3] * y + f.m[5]];
  it('a linear gradient runs 0 → 1 across the shape’s box', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 100 100"><defs><linearGradient id="g"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient></defs><rect x="10" y="20" width="50" height="10" fill="url(#g)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const f = s.paints[0].fill!;
    expect(f.kind).toBe('linear');
    expect(at(f, 10, 25)[0]).toBeCloseTo(0);
    expect(at(f, 60, 25)[0]).toBeCloseTo(1);
    expect(at(f, 35, 25)[0]).toBeCloseTo(0.5);
  });
  it('a radial gradient has its edge at distance 1, in user units too, through a transform', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 100 100"><radialGradient id="r" gradientUnits="userSpaceOnUse" cx="50" cy="50" r="20"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient><g transform="translate(10 0)"><circle cx="50" cy="50" r="30" fill="url(#r)"/></g></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const f = s.paints[0].fill!;
    const [u, v] = at(f, 80, 50);
    expect(Math.hypot(u, v)).toBeCloseTo(1);
    expect(at(f, 60, 50)[0]).toBeCloseTo(0);
  });
  it('a gradient whose stops change is cut again (not taken from the cache)', () => {
    const src = (c: string) =>
      `<svg viewBox="0 0 10 10"><linearGradient id="g"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="#fff"/></linearGradient><rect width="10" height="10" fill="url(#g)"/></svg>`;
    const a = sceneOf(parseSvg(src('#000')), opts);
    const b = sceneOf(parseSvg(src('#f00')), opts);
    if (!('paints' in a) || !('paints' in b)) throw new Error('not drawn');
    expect(a.paints[0].fill).not.toEqual(b.paints[0].fill);
  });
  it('the editor’s picture fill maps the shape’s box onto the picture, as slice fits it', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 512 512"><defs><pattern id="mvs-img-a" patternUnits="objectBoundingBox" width="1" height="1" viewBox="0 0 960 1440" preserveAspectRatio="xMidYMid slice"><image href="${PNG}" width="960" height="1440"/></pattern></defs><rect x="85.333" y="0" width="341.333" height="512" fill="url(#mvs-img-a)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const f = s.paints[0].fill!;
    expect(f.kind).toBe('image');
    // The picture's box covers the rect exactly (same 2:3 shape).
    expect(at(f, 85.333, 0)[0]).toBeCloseTo(0, 3);
    expect(at(f, 426.666, 512)[1]).toBeCloseTo(1, 3);
  });
  it('an image layer is drawn as its picture', () => {
    const doc = parseSvg(`<svg viewBox="0 0 10 10"><image href="${PNG}" x="1" y="2" width="4" height="4" preserveAspectRatio="none"/></svg>`);
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints[0].fill?.kind).toBe('image');
    expect(s.paints[0].tris.length).toBe(12);
  });
  it('a layer with an effect goes to the SVG, in its place between the card’s layers', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><filter id="fx"><feGaussianBlur stdDeviation="2"/></filter></defs><path d="M0 0H5V5Z"/><g filter="url(#fx)"><path d="M1 1H6V6Z"/></g><path d="M2 2H7V7Z"/></svg>`,
    );
    const ids = doc.root!.children;
    const plan = planLayers(doc, opts, ids);
    if ('reason' in plan) throw new Error(plan.reason);
    expect(plan.layers.map((l) => ('gpu' in l ? 'gpu' : 'svg'))).toEqual(['gpu', 'svg', 'gpu']);
    expect('svg' in plan.layers[1] && plan.layers[1].reason).toBe('filter');
  });
  it('a focal point off the centre goes to the SVG', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><radialGradient id="r" fx="0.2"><stop offset="0" stop-color="#000"/></radialGradient><rect width="10" height="10" fill="url(#r)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    expect('reason' in s && s.reason).toBe('focal point');
  });
});

describe('effects and see-through groups on the card', () => {
  const opts = { tol: 0.05, color, currentColor: '#000' };
  const base = `<svg viewBox="0 0 100 100"><rect data-name="A" x="10" y="10" width="30" height="30" fill="#000"/><g data-name="G" opacity="0.5"><rect x="50" y="50" width="20" height="20" fill="#000"/><rect x="60" y="60" width="20" height="20" fill="#000"/></g><circle data-name="F" cx="20" cy="80" r="10" fill="#fff" stroke="#000" stroke-width="4" opacity="0.5"/></svg>`;
  const idOf = (src: string, name: string) => parseSvg(src).nodes.find((n) => n.attrs.some((a) => a.name === 'data-name' && a.value === name))!.id;
  it('the editor’s drop shadow, glow, blur and inner shadow are drawn on the card', async () => {
    const { addLive } = await import('../warp');
    let src = base;
    src = addLive(src, [idOf(src, 'A')], { kind: 'soft', dx: 2, dy: 4, r: 3, color: '#000000', opacity: 0.4, spread: 1 }).source;
    src = addLive(src, [idOf(src, 'A')], { kind: 'inner', dx: 1, dy: 1, r: 2, color: '#000000', opacity: 0.5 }).source;
    src = addLive(src, [idOf(src, 'A')], { kind: 'glow', r: 4, color: '#000000' }).source;
    src = addLive(src, [idOf(src, 'A')], { kind: 'blur', r: 1 }).source;
    const s = sceneOf(parseSvg(src), opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const a = s.paints.find((p) => p.id === idOf(src, 'A'))!;
    expect(a.fx?.map((l) => l.effects.map((e) => e.kind))).toEqual([['soft', 'inner', 'glow', 'blur']]);
    expect(a.fx?.[0].effects[0]).toMatchObject({ dx: 2, dy: 4, r: 3, spread: 1, color: [0, 0, 0, 0.4] });
  });
  it('a see-through group, and a faded shape with fill and stroke, fade as one picture', () => {
    const s = sceneOf(parseSvg(base), opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const g = s.paints.filter((p) => p.fx?.[0].id === idOf(base, 'G'));
    expect(g).toHaveLength(2);
    // Drawn whole inside the group's picture, then faded together.
    expect(g.every((p) => p.color[3] === 1 && p.fx![0].opacity === 0.5)).toBe(true);
    const f = s.paints.filter((p) => p.id === idOf(base, 'F'));
    expect(f).toHaveLength(2);
    expect(f.every((p) => p.fx?.[0].opacity === 0.5 && p.color[3] === 1)).toBe(true);
    // A plain shape takes its own opacity, as before.
    expect(s.paints.find((p) => p.id === idOf(base, 'A'))!.fx).toBeUndefined();
  });
  it('noise and texture are drawn on the card too; a filter from another app stays on the SVG', async () => {
    const { addLive } = await import('../warp');
    let src = addLive(base, [idOf(base, 'A')], { kind: 'grain', amount: 0.3, size: 2, color: '#000000' }).source;
    src = addLive(src, [idOf(src, 'A')], { kind: 'texture', size: 4, radius: 2, clip: true }).source;
    const s = sceneOf(parseSvg(src), opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const a = s.paints.find((p) => p.id === idOf(src, 'A'))!;
    expect(a.fx?.[0].effects).toEqual([
      { kind: 'grain', amount: 0.3, size: 2, color: [0, 0, 0, 1] },
      { kind: 'texture', size: 4, radius: 2, clip: true },
    ]);
    const foreign = `<svg viewBox="0 0 10 10"><defs><filter id="n"><feTurbulence baseFrequency="1"/></filter></defs><path d="M0 0H5V5Z" filter="url(#n)"/></svg>`;
    const plan = planLayers(parseSvg(foreign), opts, parseSvg(foreign).root!.children);
    if ('reason' in plan) throw new Error(plan.reason);
    expect(plan.layers.map((l) => ('svg' in l ? 'svg' : 'gpu'))).toEqual(['svg']);
  });
});

describe('text on the card', () => {
  it('text made in the editor (real letter shapes) is drawn by the card', async () => {
    const { readFile } = await import('node:fs/promises');
    const path = await import('node:path');
    const { addText, DEFAULT_TEXT, loadFont } = await import('../text');
    const read = async (file: string) => {
      const buf = await readFile(path.join(process.cwd(), 'public', file));
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    };
    const font = await loadFont('zt-nature', read);
    const out = addText('<svg viewBox="0 0 512 512"></svg>', font, { ...DEFAULT_TEXT, font: 'zt-nature', text: 'Motvin', size: 96 }, [40, 200]);
    const s = sceneOf(parseSvg(out.source), { tol: 0.05, color, currentColor: '#000' });
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBeGreaterThan(0);
    expect(s.paints.every((p) => p.id === out.select![0])).toBe(true);
  });
});

describe('noise tables', () => {
  it('are the SVG spec’s: same seed, same tables; the lattice a shuffle of 0–255', async () => {
    const { turbulenceTable } = await import('./fxPass');
    const a = turbulenceTable(7);
    expect(turbulenceTable(7)).toEqual(a);
    expect(turbulenceTable(3)).not.toEqual(a);
    const lat = Array.from({ length: 256 }, (_, i) => a[(2 * 514 + i) * 4]);
    expect([...lat].sort((p, q) => p - q)).toEqual(Array.from({ length: 256 }, (_, i) => i));
    for (let i = 0; i < 514; i++) expect(Math.hypot(a[i * 4], a[i * 4 + 1])).toBeCloseTo(1, 5);
  });
});

describe('detail where it’s looked at', () => {
  it('cuts shapes away from the view coarser, and those near it in full', () => {
    const src = '<svg viewBox="0 0 1000 100"><circle cx="50" cy="50" r="40"/><circle cx="950" cy="50" r="40"/></svg>';
    const doc = parseSvg(src);
    const o = { tol: 0.01, color: () => [0, 0, 0, 1] as [number, number, number, number], currentColor: '#000' };
    const tris = (p: ReturnType<typeof planLayers>) => ('layers' in p && 'gpu' in p.layers[0] ? p.layers[0].gpu.paints.map((x) => x.tris.length) : []);
    const [a, b] = tris(planLayers(doc, o, doc.root!.children));
    const [c, d] = tris(planLayers(doc, { ...o, near: [0, 0, 200, 100], farTol: 1 }, doc.root!.children));
    expect(a).toBe(b);
    expect(c).toBe(a);
    expect(d).toBeLessThan(b / 4);
  });
});

describe('cutting in the background', () => {
  it('cuts the same shapes, in the same way, as the drawing then asks for', async () => {
    const { cutLayers } = await import('./scene');
    const src = `<svg viewBox="0 0 100 100" fill="#123"><g transform="translate(5 5)" opacity="0.5"><circle cx="20" cy="20" r="10"/><rect x="40" y="40" width="20" height="10" rx="3" stroke="#f00" stroke-width="2"/></g>
      <path d="M10 80 C 30 60 60 100 90 80" fill="none" stroke="#000" stroke-width="3" opacity="0.7"/><ellipse cx="70" cy="20" rx="12" ry="6" fill="#0a0" stroke="#000" opacity="0.4"/></svg>`;
    const doc = parseSvg(src);
    const o = { tol: 0.0123, color: () => [0, 0, 0, 1] as [number, number, number, number], currentColor: '#000' };
    let cutTotal = 0;
    for (const n of cutLayers(doc, o, doc.root!.children)) cutTotal += n;
    const plan = planLayers(doc, o, doc.root!.children);
    if (!('layers' in plan)) throw new Error('plan');
    const planned = plan.layers.reduce((n, l) => n + ('gpu' in l ? l.gpu.triangles : 0), 0);
    expect(cutTotal).toBe(planned);
    expect(cutTotal).toBeGreaterThan(0);
  });
});
