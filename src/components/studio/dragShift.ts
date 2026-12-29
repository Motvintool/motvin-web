/**
 * How far the picked layers have slid in the drag going on (drawing units). The file only changes on release, so the
 * panel's X and Y follow from here, like Figma's. A tiny store: only those two fields redraw.
 */
let shift: readonly [number, number] | null = null;
const listeners = new Set<() => void>();

export function setDragShift(next: readonly [number, number] | null) {
  if (next === shift || (next && shift && next[0] === shift[0] && next[1] === shift[1])) return;
  shift = next;
  // The radius dots hide meanwhile (icon-studio.css).
  document.documentElement.classList.toggle('mvs-dragging-layer', !!next);
  listeners.forEach((l) => l());
}
export const dragShift = () => shift;
export const noDragShift = (): readonly [number, number] | null => null;
export function subscribeDragShift(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
