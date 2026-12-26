/**
 * Which paint card is open in the right panel ('fill' or 'stroke'), so the canvas can show that paint's gradient
 * handles while it's being edited, like Figma's. A tiny store: the panel writes, the canvas reads.
 */
type Open = 'fill' | 'stroke' | null;
let open: Open = null;
const listeners = new Set<() => void>();

export function setPaintOpen(next: Open) {
  if (open === next) return;
  open = next;
  listeners.forEach((l) => l());
}
export const paintOpen = () => open;
export const paintOpenServer = (): Open => null;
export function subscribePaintOpen(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
