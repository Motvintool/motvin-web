'use client';

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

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
function useStill(w?: number, h?: number): CSSProperties | null {
  const [size, setSize] = useState({ w, h });
  useEffect(() => {
    if (size.w === w && size.h === h) return;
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
  }, [size, w, h]);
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

export const OtherPicture = memo(function OtherPicture({
  source,
  ink,
  draw,
  w,
  h,
  style,
}: {
  source: string;
  ink: string;
  /** The picture's address (the same function each time). */
  draw: (source: string, ink: string) => string;
  /** A big drawing's size on screen: see `useStill`. Not given for a small one, which is quick to draw at every size. */
  w?: number;
  h?: number;
  style?: CSSProperties;
}) {
  const still = useStill(w, h);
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
    // eslint-disable-next-line @next/next/no-img-element -- an inline SVG preview, not a photo
    <img src={src} style={still ? { ...style, ...still } : style} alt="" draggable={false} onLoad={() => turn.current?.()} onError={() => turn.current?.()} />
  );
});
