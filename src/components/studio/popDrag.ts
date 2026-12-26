import type { PointerEvent as ReactPointerEvent } from 'react';

/**
 * Drag a floating card (fonts, fill, stroke, effect settings) by its header, like Figma's panels. The card moves by
 * its CSS `translate`, so it starts where it opens each time; it stays inside the window.
 */
export function dragByHead(e: ReactPointerEvent<HTMLElement>) {
  if (e.button !== 0 || (e.target as Element).closest('button, input, select, textarea, a')) return;
  const pop = e.currentTarget.closest<HTMLElement>('.mvs-fx-pop');
  if (!pop) return;
  e.preventDefault();
  const [tx, ty] = (pop.style.translate || '0px 0px').split(' ').map((v) => parseFloat(v) || 0);
  const box = pop.getBoundingClientRect();
  const x0 = e.clientX;
  const y0 = e.clientY;
  const head = e.currentTarget;
  head.setPointerCapture(e.pointerId);
  head.classList.add('is-dragging');
  const move = (ev: PointerEvent) => {
    // Keep at least the header on screen.
    const dx = Math.max(-box.left, Math.min(window.innerWidth - box.right, ev.clientX - x0));
    const dy = Math.max(-box.top, Math.min(window.innerHeight - box.top - 48, ev.clientY - y0));
    pop.style.translate = `${tx + dx}px ${ty + dy}px`;
  };
  const up = () => {
    head.classList.remove('is-dragging');
    head.removeEventListener('pointermove', move);
    head.removeEventListener('pointerup', up);
    head.removeEventListener('pointercancel', up);
  };
  head.addEventListener('pointermove', move);
  head.addEventListener('pointerup', up);
  head.addEventListener('pointercancel', up);
}
