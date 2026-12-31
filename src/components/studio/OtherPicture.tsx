'use client';

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { cardCanDraw, covers, drawBoard, partFor, type Part } from '@/lib/studio/gl/boards';

/**
 * An artboard's picture on the canvas. The browser builds a small page for every SVG picture, so a file with
 * thousands of artboards can't load them all as it opens: the first ones show right away, and the rest come when
 * they're on screen (or close to it), a batch at a time. A picture that's there stays, and an edit swaps it at once.
 */

/** How many show right away, before the others take turns. */
const AT_ONCE = 80;
/** How many load at the same time after that. */
const TOGETHER = 150;
/** A picture that says neither loaded nor failed gives its turn up after this. */
const TURN_MS = 3000;

let direct = 0;
let resetting = false;
/** Whether a new picture can show right away: few are being made just now. */
function room(): boolean {
  if (!resetting) {
    resetting = true;
    setTimeout(() => {
      direct = 0;
      resetting = false;
    }, 1000);
  }
  return direct++ < AT_ONCE;
}

const waiting = new Set<() => void>();
let loading = 0;
function next() {
  for (const go of waiting) {
    if (loading >= TOGETHER) return;
    waiting.delete(go);
    loading++;
    go();
  }
}

const seen = new WeakMap<Element, () => void>();
let watcher: IntersectionObserver | null = null;
/** Calls `near` once, when the element is on screen or about to be. */
function watch(el: Element, near: () => void): () => void {
  watcher ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        watcher?.unobserve(e.target);
        seen.get(e.target)?.();
      }
    },
    { rootMargin: '400px' },
  );
  seen.set(el, near);
  watcher.observe(el);
  return () => watcher?.unobserve(el);
}

/** A drawing of more letters than this is big: thousands of shapes. */
export const BIG_PICTURE = 60_000;
/** Zooming is over once the size stayed the same this long. */
const SETTLE_MS = 160;
/** Then the big ones are drawn sharp one after another, this far apart, so the canvas keeps moving. */
const APART_MS = 24;
let sharpAt = 0;

/**
 * Like the open artboard's drawing: while zooming, the graphics card scales the picture that's there, and it's drawn
 * sharp at the new size once the zoom stops. (Drawing 24 artboards of 2,000 shapes at every step made zooming lag.)
 */
function useStill(w?: number, h?: number, hold = false): CSSProperties | null {
  const [size, setSize] = useState({ w, h });
  useEffect(() => {
    if (hold || (size.w === w && size.h === h)) return;
    let late: ReturnType<typeof setTimeout>;
    const settled = setTimeout(() => {
      const now = performance.now();
      sharpAt = Math.max(now, sharpAt + APART_MS);
      late = setTimeout(() => setSize({ w, h }), sharpAt - now);
    }, SETTLE_MS);
    return () => {
      clearTimeout(settled);
      clearTimeout(late);
    };
  }, [size, w, h, hold]);
  if (!w || !h) return null;
  const at = size.w && size.h ? { w: size.w, h: size.h } : { w, h };
  // (right and bottom off, or they'd set the size; a layer of its own, so scaling it redraws nothing.)
  return {
    right: 'auto',
    bottom: 'auto',
    width: at.w,
    height: at.h,
    maxWidth: 'none',
    transformOrigin: '0 0',
    transform: at.w === w && at.h === h ? 'none' : `scale(${w / at.w}, ${h / at.h})`,
    willChange: 'transform',
  };
}

/** How often a big artboard looks whether what's on screen is drawn (ms). */
const LOOK_MS = 120;
type Drawn = { source: string; ink: string; w: number; h: number; part: Part };

/** A big artboard's drawing by the graphics card, over the browser's picture (which shows till it's there). */
function useCard(source: string, ink: string, on: boolean, w = 0, h = 0) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [last, setDrawn] = useState<Drawn | null>(null);
  const able = useMemo(() => on && cardCanDraw(source), [on, source]);
  const drawn = able && last?.source === source && last.ink === ink ? last : null;
  useEffect(() => {
    if (!able || !w || !h) return;
    let stop: (() => void) | null = null;
    let no = false;
    const look = () => {
      const canvas = ref.current;
      const box = canvas?.parentElement?.getBoundingClientRect();
      const vp = canvas?.closest('.mvs-viewport')?.getBoundingClientRect();
      if (!canvas || !box || !vp || stop || no || document.hidden) return;
      const view: Part = [vp.left - box.left, vp.top - box.top, vp.right - box.left, vp.bottom - box.top];
      const part = partFor(w, h, view, devicePixelRatio);
      if (!part) {
        // Far off screen: its memory is let go.
        if (canvas.width > 1 && (view[2] < -vp.width || view[3] < -vp.height || view[0] > w + vp.width || view[1] > h + vp.height)) {
          canvas.width = canvas.height = 1;
          setDrawn(null);
        }
        return;
      }
      if (drawn?.w === w && drawn.h === h && covers(drawn.part, w, h, view)) return;
      stop = drawBoard({
        source,
        ink,
        canvas,
        w,
        h,
        part,
        done: (ok) => {
          stop = null;
          if (!ok) return void (no = true);
          // (In the same frame: the canvas has its new picture already.)
          flushSync(() => setDrawn({ source, ink, w, h, part }));
        },
      });
    };
    const timer = setInterval(look, LOOK_MS);
    return () => {
      clearInterval(timer);
      stop?.();
    };
  }, [able, source, ink, w, h, drawn]);
  if (!able) return null;
  const k = drawn ? w / drawn.w : 1;
  const [x0, y0, x1, y1] = drawn?.part ?? [0, 0, 0, 0];
  const pc = (v: number, of: number) => `${(100 * v) / of}%`;
  return {
    canvas: (
      <canvas
        ref={ref}
        className="mvs-frame-other-card"
        data-drawn={drawn ? `${Math.round(drawn.w)}` : undefined}
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: x1 - x0,
          height: y1 - y0,
          maxWidth: 'none',
          pointerEvents: 'none',
          transformOrigin: '0 0',
          transform: `translate(${x0 * k}px, ${y0 * k}px)${k === 1 ? '' : ` scale(${k})`}`,
          visibility: drawn ? 'visible' : 'hidden',
        }}
      />
    ),
    // The browser's picture shows only where the card's isn't.
    under: (!drawn
      ? {}
      : x0 <= 0 && y0 <= 0 && x1 >= drawn.w && y1 >= drawn.h
        ? { visibility: 'hidden' }
        : {
            clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${[
              [x0, y0],
              [x1, y0],
              [x1, y1],
              [x0, y1],
              [x0, y0],
            ]
              .map(([x, y]) => `${pc(x, drawn.w)} ${pc(y, drawn.h)}`)
              .join(', ')})`,
          }) as CSSProperties,
    drawn: !!drawn,
  };
}

export const OtherPicture = memo(function OtherPicture({
  source,
  ink,
  draw,
  w,
  h,
  card = false,
  style,
}: {
  source: string;
  ink: string;
  /** The picture's address (the same function each time). */
  draw: (source: string, ink: string) => string;
  /** A big drawing's size on screen: see `useStill`. Not given for a small one, which is quick to draw at every size. */
  w?: number;
  h?: number;
  /** The graphics card may draw it (a big artboard; a loose layer has room round it that only its picture has). */
  card?: boolean;
  style?: CSSProperties;
}) {
  const byCard = useCard(source, ink, card && !!w && !!h, w, h);
  const still = useStill(w, h, byCard?.drawn);
  const [shown, setShown] = useState(room);
  const spot = useRef<HTMLSpanElement | null>(null);
  const turn = useRef<(() => void) | null>(null);
  useEffect(() => {
    const el = spot.current;
    if (shown || !el) return;
    const go = () => {
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        clearTimeout(late);
        loading--;
        next();
      };
      const late = setTimeout(end, TURN_MS);
      turn.current = end;
      setShown(true);
    };
    const stop = watch(el, () => {
      waiting.add(go);
      next();
    });
    return () => {
      stop();
      waiting.delete(go);
    };
  }, [shown]);
  useEffect(() => () => turn.current?.(), []);
  const src = useMemo(() => (shown ? draw(source, ink) : ''), [shown, draw, source, ink]);
  if (!shown) return <span ref={spot} style={{ position: 'absolute', inset: 0 }} aria-hidden="true" />;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- an inline SVG preview, not a photo */}
      <img
        src={src}
        style={still ? { ...style, ...still, ...byCard?.under } : style}
        alt=""
        draggable={false}
        onLoad={() => turn.current?.()}
        onError={() => turn.current?.()}
      />
      {byCard?.canvas}
    </>
  );
});
