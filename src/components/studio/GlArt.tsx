'use client';

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { ArtLayer } from '@/lib/studio/gl/artLayer';
import type { Matrix } from '@/lib/studio/gl/handleLayer';
import type { ScenePaint } from '@/lib/studio/gl/scene';

/** The drawing for the graphics card: its paints in order, the first `clipped` cut to the artboard. */
export type GlArtScene = { paints: ScenePaint[]; clipped: number };

/** How long the view stays still before a heavy drawing is drawn sharp again (it's moved as a picture till then). */
const SETTLE_MS = 120;

/** What the canvas asks the layer: slide the picked shapes while they're dragged (null puts them back). */
export type GlArtApi = { slide: (ids: number[] | null, m?: [number, number, number, number, number, number]) => void };

/**
 * Every card layer on screen (one per run of layers the card draws; layers the SVG draws sit between them): the
 * canvas slides them all together.
 */
export type GlArtHub = Set<GlArtApi>;

/**
 * The drawing on the graphics card, like Figma's canvas: one canvas the size of the viewport, under the editor's
 * SVG (which keeps the outlines, boxes and handles on top) and over the artboard's background (its own SVG layer).
 * Zooming, panning and sliding shapes only change a matrix; an edit uploads the new triangles once.
 */
export function GlArt({
  svgRef,
  scene,
  clip,
  hub,
  onLost,
  onSettle,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  scene: GlArtScene;
  /** The artboard (drawing units) its art is cut to, or null when it doesn't clip. */
  clip: [number, number, number, number] | null;
  hub: GlArtHub;
  onLost: () => void;
  /** Told what's on screen (drawing units: left, top, right, bottom) each time the view settles somewhere new. */
  onSettle?: (area: [number, number, number, number]) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<ArtLayer | null>(null);
  const dirty = useRef(true);
  const clipRef = useRef(clip);
  const sceneRef = useRef(scene);
  const onSettleRef = useRef(onSettle);
  useEffect(() => {
    onSettleRef.current = onSettle;
  }, [onSettle]);
  useEffect(() => {
    clipRef.current = clip;
    dirty.current = true;
  }, [clip]);

  // The layer: made once; given up (the SVG draws the art again) if WebGL 2 isn't there or the card resets.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const layer = ArtLayer.create(canvas);
    if (!layer) {
      onLost();
      return;
    }
    layerRef.current = layer;
    // A picture that has loaded: drawn again (and the tests told every picture is there).
    layer.onReady = () => {
      dirty.current = true;
      if (layer.picturesReady) canvas.dataset.pictures = 'ready';
    };
    layer.setScene(sceneRef.current.paints, sceneRef.current.clipped);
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

  // New drawing: uploaded before the screen shows the frame (a slide that ends with the edit doesn't jump back).
  useLayoutEffect(() => {
    sceneRef.current = scene;
    layerRef.current?.setScene(scene.paints, scene.clipped);
    dirty.current = true;
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.dataset.paints = String(scene.paints.length);
      canvas.dataset.pictures = layerRef.current?.picturesReady === false ? 'loading' : 'ready';
    }
  }, [scene]);

  useEffect(() => {
    const api: GlArtApi = {
      slide: (ids, m) => {
        const layer = layerRef.current;
        if (!layer) return;
        if (!ids || !m) layer.setGlide(null, null);
        else {
          const picked = new Set(ids);
          layer.setGlide((p) => p.path.some((id) => picked.has(id)), m);
        }
        dirty.current = true;
      },
    };
    hub.add(api);
    return () => {
      hub.delete(api);
    };
  }, [hub]);

  // Drawn each frame the view moved (zoom, pan, resize) or the drawing changed; nothing is done otherwise.
  useEffect(() => {
    let frame = 0;
    let last = '';
    // When the view last moved, and whether the frame shows a moved kept picture (drawn sharp once the view stops).
    let moved = 0;
    let rough = false;
    // The view last told to onSettle.
    let told = '';
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const svg = svgRef.current;
      const canvas = canvasRef.current;
      const layer = layerRef.current;
      const vp = svg?.closest('.mvs-viewport');
      const parent = canvas?.offsetParent;
      if (!svg || !canvas || !layer || !vp || !parent) return;
      // The canvas covers the viewport, wherever the panned world it sits in has moved.
      const vb = vp.getBoundingClientRect();
      const pb = parent.getBoundingClientRect();
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const place = `translate(${vb.left - pb.left}px, ${vb.top - pb.top}px)`;
      if (canvas.style.transform !== place) canvas.style.transform = place;
      if (canvas.style.width !== `${vb.width}px`) canvas.style.width = `${vb.width}px`;
      if (canvas.style.height !== `${vb.height}px`) canvas.style.height = `${vb.height}px`;
      const m: Matrix = { a: ctm.a, b: ctm.b, c: ctm.c, d: ctm.d, e: ctm.e - vb.left, f: ctm.f - vb.top };
      const key = `${m.a},${m.b},${m.c},${m.d},${m.e},${m.f},${vb.width},${vb.height},${devicePixelRatio}`;
      const now = performance.now();
      if (key !== last) moved = now;
      const settled = now - moved > SETTLE_MS;
      if (settled && told !== key && m.a && m.d) {
        told = key;
        const xs = [-m.e / m.a, (vb.width - m.e) / m.a];
        const ys = [-m.f / m.d, (vb.height - m.f) / m.d];
        onSettleRef.current?.([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
      }
      if (key === last && !dirty.current && !(rough && settled)) return;
      last = key;
      dirty.current = false;
      rough = !layer.draw(m, vb.width, vb.height, devicePixelRatio, clipRef.current, settled);
      canvas.dataset.drawn = layer.lastDraw;
      canvas.dataset.tiles = layer.tiles;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [svgRef]);

  return <canvas ref={canvasRef} className="mvs-gl-art" aria-hidden="true" />;
}
