import { useEffect, useRef } from 'react';

/** Where a card floats beside the panel. */
export type PopAt = { top: number; left?: number; right?: number };

/** A place for a card beside the panel (or card) an element is in: left of the right panel, right of a left one. */
export function besidePanel(el: HTMLElement, tall = 380): PopAt {
  const r = el.getBoundingClientRect();
  const box = (el.closest('.mvs-fx-pop, aside') ?? el).getBoundingClientRect();
  const top = Math.max(8, Math.min(r.top - 8, window.innerHeight - tall));
  return box.left > 300 && box.right > window.innerWidth / 2 ? { top, right: window.innerWidth - box.left + 8 } : { top, left: box.right + 8 };
}

/**
 * Closes on a click outside `ref` (menus and cards it opened count as inside) or Esc, which only the topmost card
 * takes, one at a time.
 */
const openCards: symbol[] = [];
export function useDismiss(ref: React.RefObject<HTMLElement | null>, onClose: () => void, on = true) {
  // The latest one is kept aside, so a redraw doesn't change which card is on top.
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    if (!on) return;
    const me = Symbol();
    openCards.push(me);
    const close = (e: Event) => {
      if (e.type === 'keydown') {
        if ((e as KeyboardEvent).key !== 'Escape' || openCards[openCards.length - 1] !== me || document.querySelector('.mvs-context')) return;
        e.stopPropagation();
        return latest.current();
      }
      const t = e.target as Element | null;
      if (ref.current?.contains(t) || t?.closest?.('.mvs-menu-pop, .mvs-var-pop')) return;
      latest.current();
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    return () => {
      openCards.splice(openCards.indexOf(me), 1);
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
    };
  }, [ref, on]);
}
