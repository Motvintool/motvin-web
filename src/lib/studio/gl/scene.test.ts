import { describe, expect, it } from 'vitest';
import { parseSvg } from '../svgDoc';
import { picturePaint, planLayers, sceneOf, type ScenePaint } from './scene';
import { setWraps } from '../setLook';
import { PAINT } from './artLayer';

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
    // (An imported blur is the card's now: one run.)
    expect(plan.layers.map((l) => ('gpu' in l ? 'gpu' : 'svg'))).toEqual(['gpu']);
  });
  it('a focal point off the centre is drawn by the card now (see the long tail below)', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><radialGradient id="r" fx="0.2"><stop offset="0" stop-color="#000"/></radialGradient><rect width="10" height="10" fill="url(#r)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    expect('paints' in s && s.paints[0].fill?.kind).toBe('radial');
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
    // (A filter the card has no passes for: the layer as a picture the browser drew, on the card.)
    expect(plan.layers.map((l) => ('svg' in l ? 'svg' : 'gpu'))).toEqual(['gpu']);
    if ('gpu' in plan.layers[0]) expect(plan.layers[0].gpu.paints[0].fill?.kind).toBe('image');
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

describe('masks and clips on the card', () => {
  const opts = { tol: 0.05, color, currentColor: '#000' };
  const sq = '<rect width="10" height="10" fill="#000"/>';
  it('a group with a mask is one layer, its mask shapes marked', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="10" height="10"><circle cx="5" cy="5" r="4" fill="#fff"/></mask></defs><g mask="url(#m)">${sq}<rect x="2" y="2" width="4" height="4" fill="#fff"/></g></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const art = s.paints.filter((p) => !p.masker);
    const mk = s.paints.filter((p) => p.masker);
    expect(art.length).toBe(2);
    expect(mk.length).toBe(1);
    expect(art[0].fx?.[0].mask).toEqual({ kind: 'luma', area: [0, 0, 10, 10] });
    expect(mk[0].fx?.[0]).toBe(art[0].fx?.[0]);
  });
  it('mask-type alpha and the default region (the box, 10% round)', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><mask id="m" mask-type="alpha"><circle cx="5" cy="5" r="4"/></mask></defs><rect x="2" y="2" width="4" height="6" mask="url(#m)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const m = s.paints[0].fx?.[0].mask;
    expect(m?.kind).toBe('alpha');
    expect(m?.area?.map((v) => +v.toFixed(3))).toEqual([1.6, 1.4, 6.4, 8.6]);
  });
  it('a clip takes its shapes’ outlines only, painted solid, no area', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><clipPath id="c"><circle cx="5" cy="5" r="4" fill="red" stroke="#000" stroke-width="3" opacity="0.2"/></clipPath></defs><g clip-path="url(#c)">${sq}</g></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const mk = s.paints.filter((p) => p.masker);
    expect(mk.length).toBe(1);
    expect(mk[0].color).toEqual([0, 0, 0, 1]);
    expect(s.paints[0].fx?.[0].mask).toEqual({ kind: 'alpha', area: null });
  });
  it('box units place the mask on the layer’s box', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><clipPath id="c" clipPathUnits="objectBoundingBox"><rect width="0.5" height="1"/></clipPath></defs><rect x="2" y="4" width="6" height="2" clip-path="url(#c)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const mk = s.paints.find((p) => p.masker)!;
    const xs = [...mk.tris].filter((_, i) => i % 2 === 0);
    const ys = [...mk.tris].filter((_, i) => i % 2 === 1);
    expect([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]).toEqual([2, 4, 5, 6]);
  });
  it('the editor’s own mask group uses its hidden mask layer', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><g mask="url(#mask-m1)" data-mvs-fx="m1"><circle cx="5" cy="5" r="4" data-mvs-masker="1" visibility="hidden"/>${sq}</g><defs><mask id="mask-m1" data-mvs-made="mask" maskUnits="userSpaceOnUse" x="0" y="0" width="10" height="10"><circle cx="5" cy="5" r="4"/></mask></defs></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const mk = s.paints.filter((p) => p.masker);
    expect(mk.length).toBe(1);
    expect(mk[0].id).toBe(doc.nodes.find((n) => n.tag === 'circle' && n.parent === doc.root!.children[0])!.id);
    expect(s.paints.filter((p) => !p.masker).length).toBe(1);
  });
  it('a mask inside a mask: the layer is the browser’s picture of it (the card draws everything)', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><mask id="a"><rect width="10" height="10" fill="#fff"/></mask><mask id="b"><rect width="5" height="5" fill="#fff" mask="url(#a)"/></mask></defs><g mask="url(#b)">${sq}</g></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBe(1);
    expect(s.paints[0].fill?.kind).toBe('image');
  });
});

describe('blend modes on the card', () => {
  const opts = { tol: 0.05, color, currentColor: '#000' };
  it('a layer’s blend mode goes on its picture layer', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#000"/><circle cx="5" cy="5" r="4" fill="#fff" style="mix-blend-mode:multiply"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints[0].fx).toBeUndefined();
    expect(s.paints[1].fx?.[0].blend).toBe('multiply');
    expect(s.paints[1].fx?.[0].opacity).toBe(1);
  });
  it('a group with a blend mode and opacity is one layer with both', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><g style="mix-blend-mode:screen" opacity="0.5"><rect width="5" height="5"/><rect x="5" width="5" height="5"/></g></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBe(2);
    expect(s.paints[0].fx?.[0]).toBe(s.paints[1].fx?.[0]);
    expect(s.paints[0].fx?.[0].blend).toBe('screen');
    expect(s.paints[0].fx?.[0].opacity).toBe(0.5);
  });
  it('a fill with a blend of its own is drawn apart from the stroke', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#000" stroke="#fff" stroke-width="1" data-mvs-fill-blend="difference"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBe(2);
    expect(s.paints[0].fx?.[0].blend).toBe('difference');
    expect(s.paints[1].fx).toBeUndefined();
  });
  it('a stack of fills is one paint per fill, each with its opacity and blend', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><pattern id="mvs-fills-1" patternContentUnits="objectBoundingBox" width="1" height="1"><rect width="1" height="1" fill="#000"/><rect width="1" height="1" fill="#fff" fill-opacity="0.5"/><rect width="1" height="1" fill="#fff" opacity="0" style="mix-blend-mode:overlay"/><rect width="1" height="1" fill="#fff" fill-opacity="0.25" style="mix-blend-mode:overlay"/></pattern></defs><rect width="10" height="10" fill="url(#mvs-fills-1)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.map((p) => +p.color[3].toFixed(2))).toEqual([1, 0.5, 0.25]);
    expect(s.paints.map((p) => p.fx?.[0].blend ?? '')).toEqual(['', '', 'overlay']);
  });
  it('a stack of fills under a group’s fade fades as one', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><pattern id="mvs-fills-1" patternContentUnits="objectBoundingBox" width="1" height="1"><rect width="1" height="1" fill="#000"/><rect width="1" height="1" fill="#fff" fill-opacity="0.5"/></pattern></defs><rect width="10" height="10" fill="url(#mvs-fills-1)" opacity="0.5"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBe(2);
    expect(s.paints[0].fx?.[0].opacity).toBe(0.5);
    expect(s.paints[0].color[3]).toBe(1);
  });
});

describe('strokes drawn by the card', () => {
  const opts = { tol: 0.05, color, currentColor: '#000' };
  it('a dashed stroke is cut into pieces', () => {
    const plain = sceneOf(parseSvg(`<svg viewBox="0 0 10 10"><path d="M0 5H10" stroke="#000" fill="none"/></svg>`), opts);
    const dash = sceneOf(parseSvg(`<svg viewBox="0 0 10 10"><path d="M0 5H10" stroke="#000" fill="none" stroke-dasharray="2 1"/></svg>`), opts);
    if (!('paints' in plain) || !('paints' in dash)) throw new Error('svg');
    expect(dash.paints[0].tris.length).toBeGreaterThan(plain.paints[0].tris.length);
    expect(dash.paints[0].tris.length).toBe(plain.paints[0].tris.length * 4);
  });
  it('a stroke inside its shape is drawn through the shape’s windings', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8" fill="#000" stroke="#fff" stroke-width="2" data-mvs-side="inside"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBe(2);
    const st = s.paints[1];
    expect(st.mode).toBe(PAINT.inside);
    expect(st.cover?.length).toBeGreaterThan(0);
    expect(st.extra?.length).toBe(12);
    // Twice as wide: reaches a unit past the outline on both sides.
    const xs = [...st.tris].filter((_, i) => i % 2 === 0);
    expect(Math.min(...xs)).toBeCloseTo(-1, 5);
  });
  it('an outside stroke uses the outside mode', () => {
    const doc = parseSvg(`<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="3" fill="none" stroke="#000" stroke-width="1" data-mvs-side="outside"/></svg>`);
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints[0].mode).toBe(PAINT.outside);
  });
  it('a width per side becomes a filled band', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8" fill="none" stroke="#000" stroke-width="2" data-mvs-side-widths="2 0 0 0"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBe(1);
    // A filled band (plain, or by the stencil where its outlines touch), not a stroke.
    expect(s.paints[0].anchors).toBeUndefined();
    expect([PAINT.plain, PAINT.nonzero]).toContain(s.paints[0].mode);
  });
  it('letters in other colours are drawn as pieces with their colours', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><path d="M0 0H2V2H0Z M4 0H6V2H4Z M8 0H10V2H8Z" fill="#000" data-mvs-text="1" data-mvs-tints="3;#ffffff 1-1;#ffffff80 2-2"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBe(3);
    expect(s.paints.map((p) => +p.color[3].toFixed(2))).toEqual([1, 1, 0.5]);
    expect(s.paints[1].tris.length).toBe(12);
  });
});

describe('imported filters and backdrops on the card', () => {
  const opts = { tol: 0.05, color, currentColor: '#000' };
  const shadowChain =
    '<feFlood flood-opacity="0" result="BackgroundImageFix"/><feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="hardAlpha"/><feOffset dy="4"/><feGaussianBlur stdDeviation="3"/><feColorMatrix type="matrix" values="0 0 0 0 0.1 0 0 0 0 0.2 0 0 0 0 0.6 0 0 0 0.5 0"/><feBlend mode="normal" in2="BackgroundImageFix" result="effect1_dropShadow"/><feBlend mode="normal" in="SourceGraphic" in2="effect1_dropShadow" result="shape"/>';
  it('a lone blur from another app is a blur effect', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><filter id="f"><feGaussianBlur stdDeviation="1.5"/></filter></defs><rect width="4" height="4" fill="#000" filter="url(#f)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints[0].fx?.[0].effects).toEqual([{ kind: 'blur', r: 1.5 }]);
  });
  it('Figma’s drop shadow chain is a soft shadow with its colour', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 64 64"><defs><filter id="f">${shadowChain}</filter></defs><rect width="4" height="4" fill="#000" filter="url(#f)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const e = s.paints[0].fx?.[0].effects[0];
    expect(e?.kind).toBe('soft');
    if (e?.kind !== 'soft') return;
    expect([e.dx, e.dy, e.r, e.spread]).toEqual([0, 4, 3, 0]);
    expect(e.color.map((v) => +v.toFixed(3))).toEqual([0.05, 0.1, 0.3, 0.5]);
  });
  it('a colour matrix (and saturate) is a matrix effect', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><filter id="f"><feColorMatrix type="saturate" values="0"/></filter></defs><rect width="4" height="4" fill="#f00" filter="url(#f)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const e = s.paints[0].fx?.[0].effects[0];
    expect(e?.kind).toBe('matrix');
    if (e?.kind === 'matrix') expect(e.values.length).toBe(20);
  });
  it('a filter the card has no passes for is drawn as a picture of the layer', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><defs><filter id="f"><feTurbulence baseFrequency="0.1"/><feDisplacementMap in="SourceGraphic" scale="2"/></filter></defs><g transform="translate(2 0)"><rect width="4" height="4" fill="#000" filter="url(#f)"/></g></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBe(1);
    const p = s.paints[0];
    expect(p.fill?.kind).toBe('image');
    if (p.fill?.kind !== 'image') return;
    expect(p.fill.href.startsWith('data:image/svg+xml')).toBe(true);
    expect(decodeURIComponent(p.fill.href)).toContain('feTurbulence');
    // The picture covers the filter's region (-10% / 120% of the box), in the drawing's place.
    const xs = [...p.tris].filter((_, i) => i % 2 === 0);
    expect(Math.min(...xs)).toBeCloseTo(2 - 0.4, 5);
    expect(Math.max(...xs)).toBeCloseTo(2 + 4.4, 5);
  });
  it('a background blur becomes a backdrop layer with the shapes as its mask', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 48 48" data-mvs-fill="#ffffff"><circle cx="14" cy="16" r="10" fill="#e63946"/><g data-mvs-live="backdrop:3" data-mvs-fx="b1"><rect x="10" y="12" width="28" height="24" fill="#fff" fill-opacity="0.25"/></g></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const inLayer = s.paints.filter((p) => p.fx?.some((l) => l.backdrop));
    expect(inLayer.length).toBe(2);
    expect(inLayer.filter((p) => p.masker).length).toBe(1);
    const bd = inLayer[0].fx!.find((l) => l.backdrop)!.backdrop!;
    expect(bd.r).toBe(3);
    expect(bd.board).toEqual([0, 0, 48, 48]);
    expect(bd.fill).toEqual([1, 1, 1, 1]);
    expect(bd.glass).toBeUndefined();
  });
  it('a glass adds its bending and a light along the edge, inside the shape', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 48 48"><rect width="48" height="48" fill="#457b9d"/><g data-mvs-live="glass:2,315,80,80,20,50" data-mvs-fx="g1"><rect x="10" y="12" width="28" height="24" rx="6" fill="#fff" fill-opacity="0.15"/></g></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const bd = s.paints.flatMap((p) => p.fx ?? []).find((l) => l.backdrop)!.backdrop!;
    expect(bd.glass).toBeTruthy();
    const light = s.paints.filter((p) => p.mode === PAINT.inside);
    expect(light.length).toBe(2);
    expect(light.every((p) => p.fill?.kind === 'linear')).toBe(true);
    expect(light[0].fx?.[0].effects[0].kind).toBe('blur');
  });
  it('a backdrop over a layer with a paint the card cannot colour still stays on the card (the layer as a picture)', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 48 48"><rect width="20" height="20" fill="var(--c)"/><g data-mvs-live="backdrop:3" data-mvs-fx="b1"><rect x="10" y="12" width="28" height="24" fill="#fff" fill-opacity="0.25"/></g></svg>`,
    );
    const plan = planLayers(doc, opts, doc.root!.children);
    if ('reason' in plan) throw new Error(plan.reason);
    expect(plan.layers.map((l) => ('svg' in l ? 'svg' : 'gpu'))).toEqual(['gpu']);
  });
});

describe('the long tail on the card', () => {
  const opts = { tol: 0.05, color, currentColor: '#000' };
  it('a radial gradient with a focal point carries it, in the gradient’s space', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><radialGradient id="r" fx="0.2" fy="0.5"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient><rect width="10" height="10" fill="url(#r)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const f = s.paints[0].fill;
    expect(f?.kind).toBe('radial');
    if (f?.kind !== 'radial') return;
    // (0.2 − 0.5) / 0.5 = −0.6 across, on the centre line, no focal radius.
    expect(f.focal?.map((v) => +v.toFixed(6))).toEqual([-0.6, 0, 0]);
    expect(f.key).toContain('-0.6,0,0');
  });
  it('a focal point outside the circle is kept just inside, as browsers keep it', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><radialGradient id="r" fx="1.5" fy="0.5"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient><rect width="10" height="10" fill="url(#r)"/></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    const f = s.paints[0].fill;
    if (f?.kind !== 'radial') throw new Error('radial');
    expect(f.focal?.[0]).toBeCloseTo(0.99, 6);
  });
  it('a repeating pattern fill and text are drawn as the browser’s pictures of them', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 20 20"><defs><pattern id="p" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="2" height="2"/></pattern></defs><rect x="2" y="2" width="10" height="10" fill="url(#p)" stroke="#000" stroke-width="2"/><text x="2" y="18" font-size="4">hi</text></svg>`,
    );
    const s = sceneOf(doc, opts);
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBe(2);
    expect(s.paints.every((p) => p.fill?.kind === 'image' && p.fill.href.startsWith('data:image/svg+xml'))).toBe(true);
    // The picture takes in the stroke: the box plus half its width and a unit.
    const xs = [...s.paints[0].tris].filter((_, i) => i % 2 === 0);
    expect(Math.min(...xs)).toBeCloseTo(0, 5);
    expect(Math.max(...xs)).toBeCloseTo(14, 5);
    expect(decodeURIComponent((s.paints[1].fill as { href: string }).href)).toContain('<text');
  });
  it('a stroke that keeps its width on screen is as wide as the zoom makes it', () => {
    const doc = parseSvg(`<svg viewBox="0 0 10 10"><path d="M0 5H10" stroke="#000" stroke-width="2" fill="none" vector-effect="non-scaling-stroke"/></svg>`);
    const wide = sceneOf(doc, { ...opts, zoom: 4 });
    const plain = sceneOf(doc, opts);
    if (!('paints' in wide) || !('paints' in plain)) throw new Error('svg');
    const ys = (p: ScenePaint) => [...p.tris].filter((_, i) => i % 2 === 1);
    expect(Math.max(...ys(plain.paints[0])) - Math.min(...ys(plain.paints[0]))).toBeCloseTo(2, 5);
    expect(Math.max(...ys(wide.paints[0])) - Math.min(...ys(wide.paints[0]))).toBeCloseTo(0.5, 5);
  });
});

describe('view modes on the card', () => {
  const opts = { tol: 0.05, color, currentColor: '#000' };
  it('outline view draws every shape as a one-pixel ink line, nothing filled, nothing hidden or faded', () => {
    const doc = parseSvg(
      `<svg viewBox="0 0 10 10"><rect width="4" height="4" fill="#000" opacity="0.2"/><circle cx="7" cy="7" r="2" fill="#000" visibility="hidden" stroke="#000" stroke-width="2" stroke-dasharray="1 1"/></svg>`,
    );
    const s = sceneOf(doc, { ...opts, outline: '#fff', zoom: 4 });
    if (!('paints' in s)) throw new Error(s.reason);
    expect(s.paints.length).toBe(2);
    for (const p of s.paints) {
      expect(p.color).toEqual([1, 1, 1, 1]);
      expect(p.fx).toBeUndefined();
      expect(p.anchors).toBeDefined();
    }
    // One screen pixel at zoom 4: a quarter unit wide.
    const xs = [...s.paints[0].tris].filter((_, i) => i % 2 === 0);
    expect(Math.min(...xs)).toBeCloseTo(-0.125, 5);
  });
  it('a component set with a look is drawn as one: its box under, its variants, its stroke over, faded together', () => {
    const src = `<svg viewBox="0 0 100 60" width="100" height="60"><g data-mvs-symbol="a" data-mvs-set="S" data-mvs-set-name="Button" data-mvs-variant="Size=a" data-mvs-set-box="2 2 96 56" data-mvs-set-look="fill=#eeeeee;stroke=#333333;width=2;opacity=0.5"><rect x="10" y="10" width="20" height="20" fill="#000"/></g><g data-mvs-symbol="b" data-mvs-set="S" data-mvs-set-name="Button" data-mvs-variant="Size=b" data-mvs-set-box="2 2 96 56"><rect x="50" y="10" width="20" height="20" fill="#000"/></g></svg>`;
    const doc = parseSvg(src);
    const plan = planLayers(doc, opts, doc.root!.children);
    if ('reason' in plan) throw new Error(plan.reason);
    expect(setWraps(doc).length).toBe(1);
    expect(plan.layers.length).toBe(1);
    const l = plan.layers[0];
    if (!('gpu' in l)) throw new Error('svg');
    expect(l.gpu.paints.length).toBeGreaterThanOrEqual(3);
    expect(l.gpu.paints.every((p) => p.fx?.[0].opacity === 0.5)).toBe(true);
    expect(l.gpu.paints[0].id).toBe(-1);
  });
  it('an open variant of a loose set: the whole drawing in one faded layer with the set’s effects', () => {
    const doc = parseSvg(`<svg viewBox="0 0 10 10"><rect width="4" height="4" fill="#000"/><circle cx="7" cy="7" r="2" fill="#000"/></svg>`);
    const plan = planLayers(doc, { ...opts, wrapAll: { opacity: 0.4, effects: [{ kind: 'blur', r: 1 }] } }, doc.root!.children);
    if ('reason' in plan) throw new Error(plan.reason);
    expect(plan.layers.length).toBe(1);
    const l = plan.layers[0];
    if (!('gpu' in l)) throw new Error('svg');
    expect(l.gpu.paints.length).toBe(2);
    expect(l.gpu.paints.map((p) => p.fx?.[0].id)).toEqual([-(1 << 20), -(1 << 20)]);
    expect(l.gpu.paints[0].fx?.[0].effects).toEqual([{ kind: 'blur', r: 1 }]);
    expect(l.gpu.paints[0].fx?.[0].opacity).toBe(0.4);
  });
  it('a picture is drawn again at the zoom’s size, within the card’s limit', () => {
    const doc = parseSvg(`<svg viewBox="0 0 100 50"><text x="10" y="30" font-size="20" fill="#000">Hi</text></svg>`);
    const size = (sharp?: number) => {
      const s = sceneOf(doc, { ...opts, ...(sharp ? { sharp } : {}) });
      if (!('paints' in s) || s.paints[0].fill?.kind !== 'image') throw new Error('no picture');
      return /width="(\d+)" height="(\d+)"/.exec(decodeURIComponent(s.paints[0].fill.href))!.slice(1, 3).map(Number);
    };
    // The text's picture covers the drawing and half as much again round it, plus a unit each side: 202 by 102 units.
    expect(size()).toEqual([2048, 1034]);
    expect(size(4)).toEqual([808, 408]);
    expect(size(0.1)).toEqual([256, 129]);
    expect(size(100)).toEqual([4096, 2068]);
  });
  it('the pixel preview is one sharp picture over the artboard', () => {
    const p = picturePaint(PNG, [0, 0, 24, 24], true);
    expect(p?.fill?.kind).toBe('image');
    if (p?.fill?.kind !== 'image') return;
    expect(p.fill.sharp).toBe(true);
    expect([...p.tris].filter((_, i) => i % 2 === 0).sort((a, b) => a - b)).toEqual([0, 0, 0, 24, 24, 24]);
  });
});
