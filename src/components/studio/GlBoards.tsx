'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BoardPainter, type Board, type Look, type View } from '@/lib/studio/gl/boards';

/** The theme's colours for the artboards' backgrounds and grids. */
function lookNow(el: Element): Look {
  const css = getComputedStyle(el);
  return {
    board: css.getPropertyValue('--st-board').trim(),
    grid: css.getPropertyValue('--st-grid').trim(),
    strong: css.getPropertyValue('--st-grid-strong').trim(),
  };
}

/**
 * Every artboard but the open one, with its background and grid, in one picture the size of the viewport
 * (see BoardPainter). It sits under everything else, and is drawn in the same frame the canvas moves in, like the open one (GlArt).
 */
export function GlBoards({
  boards,
  k,
  x,
  y,
  pan,
  size,
  theme,
}: {
  boards: Board[];
  /** Page units → the canvas's pixels, and where the page's zero is on it. */
  k: number;
  x: number;
  y: number;
  /** Where the canvas is in the viewport, and the viewport's size. */
  pan: { x: number; y: number };
  size: { w: number; h: number };
  /** Changes with the theme. */
  theme: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const painter = useRef<BoardPainter | null>(null);
  const view = useRef<View | null>(null);
  const list = useRef(boards);
  // (The card was reset: a new canvas starts again.)
  const [life, setLife] = useState(0);
  useLayoutEffect(() => {
    list.current = boards;
    painter.current?.setBoards(boards);
  }, [boards]);
  useLayoutEffect(() => {
    if (canvasRef.current) painter.current?.setLook(lookNow(canvasRef.current));
  }, [theme]);
  // Drawn right as the page moves, so the picture and the page are never a frame apart.
  useLayoutEffect(() => {
    view.current = { k, x: x + pan.x, y: y + pan.y, w: size.w, h: size.h, dpr: devicePixelRatio };
    painter.current?.show(view.current);
  }, [boards, k, x, y, pan.x, pan.y, size.w, size.h]);
  useEffect(() => {
    const canvas = canvasRef.current;
    const p = canvas && BoardPainter.create(canvas);
    if (!canvas || !p) return;
    painter.current = p;
    p.setBoards(list.current);
    p.setLook(lookNow(canvas));
    let looked = 0;
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const v = view.current;
      if (!v?.w || !v.h || document.hidden) return;
      // (The page's colours can change a moment after React hears of it.)
      if (performance.now() - looked > 500) {
        looked = performance.now();
        p.setLook(lookNow(canvas));
      }
      p.tick(v.dpr === devicePixelRatio ? v : (view.current = { ...v, dpr: devicePixelRatio }));
    };
    frame = requestAnimationFrame(tick);
    const lost = () => {
      cancelAnimationFrame(frame);
      p.dispose(true);
      painter.current = null;
      setTimeout(() => setLife((n) => n + 1), 500);
    };
    canvas.addEventListener('webglcontextlost', lost);
    (canvas as { painter?: BoardPainter }).painter = p;
    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('webglcontextlost', lost);
      if (painter.current) p.dispose();
      painter.current = null;
    };
  }, [life]);
  return (
    <canvas
      key={life}
      ref={canvasRef}
      className="mvs-gl-boards"
      style={{ width: size.w, height: size.h, transform: `translate(${-pan.x}px, ${-pan.y}px)` }}
      aria-hidden="true"
    />
  );
}
