'use client';

import { useEffect, useRef } from 'react';

/**
 * Ends a hover the page never said was over: an element swapped out while it's under the pointer (a layer that opens
 * on a click) gets no "pointer left", so its outline came back later and stayed. While something is hovered, every
 * move checks that the pointer is still `over` it; leaving the window ends it too.
 */
export function useHoverGuard(on: boolean, over: (target: Element) => boolean, end: () => void) {
  const latest = useRef({ over, end });
  useEffect(() => {
    latest.current = { over, end };
  });
  useEffect(() => {
    if (!on) return;
    const move = (e: PointerEvent) => {
      // While a button is held the drag has the pointer, wherever it is.
      if (!e.buttons && !(e.target instanceof Element && latest.current.over(e.target))) latest.current.end();
    };
    const gone = () => latest.current.end();
    window.addEventListener('pointermove', move, true);
    document.documentElement.addEventListener('pointerleave', gone);
    return () => {
      window.removeEventListener('pointermove', move, true);
      document.documentElement.removeEventListener('pointerleave', gone);
    };
  }, [on]);
}
