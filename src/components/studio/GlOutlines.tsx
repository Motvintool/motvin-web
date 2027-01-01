'use client';

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { HandleLayer, LINE, LINE_FLOATS, type Matrix } from '@/lib/studio/gl/handleLayer';
import { flatten } from '@/lib/studio/gl/tessellate';
import { outline } from '@/lib/studio/picker';
import type { SvgNode } from '@/lib/studio/svgDoc';
import { multiply, parseTransform } from '@/lib/studio/transform';
import type { GlArtApi, GlArtHub } from './GlArt';
import { readColors } from './GlHandles';

/** A picked shape whose outline shows: its place (its groups' transforms) and how thick the line is. */
export type GlOutlineItem = { node: SvgNode; sig: string; placed: string; thin: boolean };

/** Each shape's outline as line pieces (drawing units), kept while it, its place and the zoom stay the same. */
const kept = new Map<string, Float32Array>();
function piecesOf(item: GlOutlineItem, tol: number): Float32Array {
  const key = `${item.node.id}|${item.placed}|${item.thin}|${tol}|${item.sig}`;
  let out = kept.get(key);
  if (out) return out;
  const own = item.node.attrs.find((a) => a.name === 'transform')?.value;
  const m = multiply(item.placed ? parseTransform(item.placed) : [1, 0, 0, 1, 0, 0], own ? parseTransform(own) : [1, 0, 0, 1, 0, 0]);
  const d = outline(item.node);
  const style = item.thin ? LINE.thin : LINE.active;
  const list: number[] = [];
  if (d) {
    const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    for (const c of flatten(d, tol / scale, m)) {
      const n = c.pts.length;
      for (let i = 1; i < n; i++) list.push(c.pts[i - 1][0], c.pts[i - 1][1], c.pts[i][0], c.pts[i][1], style);
      if (c.closed && n > 2) list.push(c.pts[n - 1][0], c.pts[n - 1][1], c.pts[0][0], c.pts[0][1], style);
    }
  }
  out = new Float32Array(list);
  if (kept.size > 20_000) kept.clear();
  kept.set(key, out);
  return out;
}

/**
 * The picked shapes' outlines on the graphics card, while the card draws the art: thousands of picked shapes were
 * thousands of outline elements the browser rewrote on every move of a resize. One canvas over the art, under the
 * editor's boxes and handles (like the SVG outlines were). They follow a slide or turn (see GlArtHub) and hide while
 * the shapes stretch, as the SVG outlines did.
 */
export function GlOutlines({
  svgRef,
  items,
  unit,
  hub,
  component = false,
  onLost,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  items: GlOutlineItem[];
  /** Drawing units per screen pixel (how finely curves are cut). */
  unit: number;
  hub: GlArtHub;
  /** A component is picked: the lines have the components' colour, like its box. */
  component?: boolean;
  onLost: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<HandleLayer | null>(null);
  const dirty = useRef(true);
  const slide = useRef<[number, number, number, number, number, number] | null>(null);
  const lines = useMemo(() => {
    const tol = unit * 0.25;
    const parts = items.map((it) => piecesOf(it, tol));
    const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      all.set(p, at);
      at += p.length;
    }
    return all;
  }, [items, unit]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const layer = HandleLayer.create(canvas);
    if (!layer) {
      onLost();
      return;
    }
    layerRef.current = layer;
    dirty.current = true;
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
  }, [onLost]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    // (The box round it has that colour already.)
    const from = (component && svgRef.current?.querySelector<SVGElement>('.mvs-tbox')) || svgRef.current;
    if (from) layer.setColors(readColors(from));
    layer.setData(new Float32Array(0), lines);
    dirty.current = true;
    if (canvasRef.current) canvasRef.current.dataset.lines = String(lines.length / LINE_FLOATS);
  }, [lines, svgRef, component]);

  // Every picked shape moves in a slide or turn, so its outline follows the whole slide.
  useEffect(() => {
    const api: GlArtApi = {
      slide: (ids, m) => {
        slide.current = ids && m ? m : null;
        dirty.current = true;
      },
    };
    hub.add(api);
    return () => {
      hub.delete(api);
    };
  }, [hub]);

  useEffect(() => {
    let frame = 0;
    let last = '';
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const svg = svgRef.current;
      const canvas = canvasRef.current;
      const layer = layerRef.current;
      const vp = svg?.closest('.mvs-viewport');
      const parent = canvas?.offsetParent;
      if (!svg || !canvas || !layer || !vp || !parent) return;
      const vb = vp.getBoundingClientRect();
      const pb = parent.getBoundingClientRect();
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const place = `translate(${vb.left - pb.left}px, ${vb.top - pb.top}px)`;
      if (canvas.style.transform !== place) canvas.style.transform = place;
      if (canvas.style.width !== `${vb.width}px`) canvas.style.width = `${vb.width}px`;
      if (canvas.style.height !== `${vb.height}px`) canvas.style.height = `${vb.height}px`;
      const hidden = svg.classList.contains('is-stretching');
      const s = slide.current ?? [1, 0, 0, 1, 0, 0];
      const v = [ctm.a, ctm.b, ctm.c, ctm.d, ctm.e - vb.left, ctm.f - vb.top] as [number, number, number, number, number, number];
      const k = multiply(v, s);
      const m: Matrix = { a: k[0], b: k[1], c: k[2], d: k[3], e: k[4], f: k[5] };
      const key = `${k.join(',')},${vb.width},${vb.height},${hidden},${devicePixelRatio}`;
      if (key === last && !dirty.current) return;
      last = key;
      dirty.current = false;
      layer.draw(m, vb.width, vb.height, devicePixelRatio, !hidden);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [svgRef]);

  return <canvas ref={canvasRef} className="mvs-gl-art mvs-gl-lines" aria-hidden="true" />;
}
