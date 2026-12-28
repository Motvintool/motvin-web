'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { DOT, DOT_FLOATS, HandleLayer, LINE, type HandleColors, type Matrix } from '@/lib/studio/gl/handleLayer';
import { PointIndex } from '@/lib/studio/gl/pointIndex';
import { handleSize, handleView } from '@/lib/studio/handleView';
import { shapeHandles } from '@/lib/studio/shapes';
import type { SvgNode } from '@/lib/studio/svgDoc';

/** One shape whose points show. */
export type GlHandleItem = { node: SvgNode; sig: string; isSel: boolean; activeKey: string | null };

/** What the canvas asks the layer: the point under the pointer, as the SVG dots' own clicks used to tell it. */
export type GlHandlesApi = { pick: (clientX: number, clientY: number) => { id: number; key: string } | null };

type Hit = { id: number; key: string; x: number; y: number; r: number; sel: boolean };
type Built = { dots: number[]; lines: number[]; hits: Hit[] };

/** How close to a dot's edge, in screen pixels, still counts as on it (the SVG dots took clicks this close). */
const REACH_PX = 3;

/** CSS colours (hex, rgb(), named, color-mix…) as WebGL's 0–1 RGBA, read through a 2D canvas. */
// Read once per colour: a CPU canvas (willReadFrequently) and a cache, so an edit never waits on reading pixels back.
const seenColors = new Map<string, [number, number, number, number]>();
let paintCtx: CanvasRenderingContext2D | null = null;
function rgba(css: string, fallback: [number, number, number, number]): [number, number, number, number] {
  const key = css.trim();
  if (!key) return fallback;
  const known = seenColors.get(key);
  if (known) return known;
  paintCtx ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!paintCtx) return fallback;
  paintCtx.clearRect(0, 0, 1, 1);
  paintCtx.fillStyle = '#000';
  paintCtx.fillStyle = key;
  paintCtx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = paintCtx.getImageData(0, 0, 1, 1).data;
  const out: [number, number, number, number] = a ? [r / 255, g / 255, b / 255, a / 255] : fallback;
  seenColors.set(key, out);
  return out;
}

export function readColors(el: Element): HandleColors {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name);
  return {
    line: rgba(v('--st-line'), [0.55, 0.57, 0.62, 1]),
    accent: rgba(v('--mvs-accent'), [0.49, 0.36, 1, 1]),
    white: [1, 1, 1, 1],
    tint: rgba(v('--st-accent-tint'), [0.88, 0.85, 1, 1]),
    surface: rgba(v('--st-surface'), [0.12, 0.12, 0.13, 1]),
  };
}

/** One shape's dots and lines, kept while the shape, its picked points and the zoom stay the same. */
function buildOne(item: GlHandleItem, r: number): Built {
  const { node, isSel, activeKey } = item;
  const { handles, dot } = handleView(shapeHandles(node), isSel, activeKey, r);
  const out: Built = { dots: [], lines: [], hits: [] };
  const active = (key: string) => !!activeKey?.includes(`|${key}|`);
  if (isSel) for (const h of handles) if (h.anchor) out.lines.push(h.anchor[0], h.anchor[1], h.at[0], h.at[1], active(h.key) ? LINE.active : LINE.dashed);
  for (const h of handles) {
    const size = handleSize(h, isSel, dot);
    const on = active(h.key);
    if (isSel && on) out.dots.push(h.at[0], h.at[1], dot * 2, DOT.ring);
    out.dots.push(h.at[0], h.at[1], size, !isSel ? DOT.dim : on ? DOT.active : h.kind === 'control' ? DOT.control : DOT.point);
    out.hits.push({ id: node.id, key: h.key, x: h.at[0], y: h.at[1], r: size, sel: isSel });
  }
  return out;
}

/** Shapes already worked out, by shape, text, picked points and zoom: an edit redoes only the shape it changed. */
const built = new Map<string, Built>();
function builtFor(item: GlHandleItem, r: number): Built {
  const key = `${item.node.id}|${r}|${item.isSel}|${item.activeKey ?? ''}|${item.sig}`;
  let b = built.get(key);
  if (!b) {
    if (built.size > 50_000) built.clear();
    built.set(key, (b = buildOne(item, r)));
  }
  return b;
}

/**
 * Point editing drawn on the graphics card (see handleLayer): a canvas the size of the view over the drawing, redrawn
 * as you zoom, pan or edit. Its dots aren't page elements, so it finds the one under the pointer itself (pick), and
 * shows hover the same way. `onLost` is called if the browser can't draw with WebGL 2, so the SVG dots take over.
 */
export function GlHandles({
  svgRef,
  items,
  r,
  unit,
  passive,
  apiRef,
  onLost,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  items: GlHandleItem[];
  r: number;
  /** The drawing units per screen pixel that `r` was worked out for. */
  unit: number;
  passive: boolean;
  apiRef: { current: GlHandlesApi | null };
  onLost: () => void;
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<HandleLayer | null>(null);
  const dirty = useRef(true);
  const hover = useRef<Hit | null>(null);
  const view = useRef<{ m: Matrix; w: number; h: number } | null>(null);
  // Dot sizes are worked out for the zoom the canvas last settled at (`unit` drawing units per pixel): drawn at that
  // scale, they stay the same size on screen while a zoom is under way, like Figma's.
  const sizeScale = useRef(1 / unit);
  useEffect(() => {
    sizeScale.current = 1 / unit;
    dirty.current = true;
  }, [unit]);

  useLayoutEffect(() => {
    const svg = svgRef.current;
    setHost((svg?.closest('.mvs-viewport') as HTMLElement | null) ?? svg?.parentElement ?? null);
  }, [svgRef]);

  // Everything to draw, and the dots to pick from. Only shapes that changed are worked out again.
  const scene = useMemo(() => {
    const parts = items.map((it) => builtFor(it, r));
    // Picked shapes' dots on top of the others', like the SVG (picked shapes come later in the list).
    parts.sort((a, b) => Number(a.hits[0]?.sel ?? false) - Number(b.hits[0]?.sel ?? false));
    const nDots = parts.reduce((a, p) => a + p.dots.length, 0);
    const nLines = parts.reduce((a, p) => a + p.lines.length, 0);
    const dots = new Float32Array(nDots + DOT_FLOATS);
    const lines = new Float32Array(nLines);
    let di = 0;
    let li = 0;
    const index = new PointIndex<Hit>(Math.max(r * 8, 1e-6));
    for (const p of parts) {
      dots.set(p.dots, di);
      di += p.dots.length;
      lines.set(p.lines, li);
      li += p.lines.length;
      for (const h of p.hits) index.add(h.x, h.y, h.r, h);
    }
    return { dots, lines, count: nDots / DOT_FLOATS, index };
  }, [items, r]);

  // The layer: made once the canvas is on the page; given up (SVG dots instead) if WebGL 2 isn't there.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const layer = HandleLayer.create(canvas);
    if (!layer) {
      onLost();
      return;
    }
    layerRef.current = layer;
    const lost = (e: Event) => {
      e.preventDefault();
      onLost();
    };
    canvas.addEventListener('webglcontextlost', lost);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      layer.dispose();
      layerRef.current = null;
    };
  }, [host, onLost]);

  // New dots: uploaded, with the hover dot (if any) on top.
  const upload = () => {
    const layer = layerRef.current;
    if (!layer) return;
    const h = hover.current;
    const n = scene.count * DOT_FLOATS;
    if (h) scene.dots.set([h.x, h.y, h.r, h.sel ? DOT.hover : DOT.dimHover], n);
    layer.setData(h ? scene.dots : scene.dots.subarray(0, n), scene.lines);
    dirty.current = true;
  };
  useEffect(() => {
    if (hover.current && !scene.index.nearest(hover.current.x, hover.current.y, 0)) hover.current = null;
    if (layerRef.current && svgRef.current) layerRef.current.setColors(readColors(svgRef.current));
    upload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, host]);

  // Drawn each frame the view moved (zoom, pan, resize) or the dots changed; nothing is done otherwise.
  useEffect(() => {
    let frame = 0;
    let last = '';
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const svg = svgRef.current;
      const canvas = canvasRef.current;
      const layer = layerRef.current;
      if (!svg || !canvas || !layer) return;
      const hidden = svg.classList.contains('is-gliding');
      const ctm = svg.getScreenCTM();
      const box = canvas.getBoundingClientRect();
      if (!ctm) return;
      const m: Matrix = { a: ctm.a, b: ctm.b, c: ctm.c, d: ctm.d, e: ctm.e - box.left, f: ctm.f - box.top };
      const key = `${m.a},${m.b},${m.c},${m.d},${m.e},${m.f},${box.width},${box.height},${hidden},${devicePixelRatio},${sizeScale.current}`;
      if (key === last && !dirty.current) return;
      last = key;
      dirty.current = false;
      view.current = { m, w: box.width, h: box.height };
      // Hidden while picked shapes slide (the dots would stay behind), like the SVG handles.
      layer.draw(m, box.width, box.height, devicePixelRatio, !hidden, sizeScale.current);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, scene]);

  // Picking: the dot nearest the pointer, in the drawing's units.
  const pick = (clientX: number, clientY: number): Hit | null => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    const scale = Math.hypot(ctm.a, ctm.b) || 1;
    return scene.index.nearest(p.x, p.y, REACH_PX / scale);
  };
  useEffect(() => {
    apiRef.current = passive ? null : { pick: (x, y) => pick(x, y) };
    return () => {
      apiRef.current = null;
    };
  });

  // Hover, like the SVG dots' :hover: the dot under a still pointer lights up and the pointer shows a hand.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || passive) return;
    const set = (h: Hit | null) => {
      const was = hover.current;
      if (was?.id === h?.id && was?.key === h?.key) return;
      hover.current = h;
      svg.classList.toggle('is-gl-hover', !!h);
      upload();
    };
    const move = (e: PointerEvent) => set(e.buttons ? null : pick(e.clientX, e.clientY));
    const leave = () => set(null);
    svg.addEventListener('pointermove', move, { passive: true });
    svg.addEventListener('pointerleave', leave);
    return () => {
      svg.removeEventListener('pointermove', move);
      svg.removeEventListener('pointerleave', leave);
    };
  });
  // The hand pointer goes with the layer (leaving point editing) or when the dots stop taking clicks.
  useEffect(() => {
    const svg = svgRef.current;
    return () => {
      hover.current = null;
      svg?.classList.remove('is-gl-hover');
    };
  }, [svgRef, passive]);

  // For tests: where a dot is on screen, and how many there are.
  useEffect(() => {
    const canvas = canvasRef.current as (HTMLCanvasElement & { mvsDotAt?: (i: number) => [number, number] | null }) | null;
    if (!canvas) return;
    canvas.dataset.dots = String(scene.count);
    canvas.mvsDotAt = (i: number) => {
      const v = view.current;
      const box = canvas.getBoundingClientRect();
      if (!v || i < 0 || i >= scene.count) return null;
      const x = scene.dots[i * DOT_FLOATS];
      const y = scene.dots[i * DOT_FLOATS + 1];
      return [box.left + v.m.a * x + v.m.c * y + v.m.e, box.top + v.m.b * x + v.m.d * y + v.m.f];
    };
  }, [scene, host]);

  if (!host) return null;
  return createPortal(<canvas ref={canvasRef} className="mvs-gl-handles" aria-hidden="true" />, host);
}
