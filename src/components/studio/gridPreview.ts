import type { LayoutGrid } from '@/lib/studio/layoutGrid';

/**
 * The grids the grid picker shows while the pointer is over one of its pictures: drawn on the open artboard in place of
 * its own, never saved. A tiny store: only the canvas redraws.
 */
let preview: LayoutGrid[] | null = null;
const listeners = new Set<() => void>();

export function setGridPreview(next: LayoutGrid[] | null) {
  if (next === preview) return;
  preview = next;
  listeners.forEach((l) => l());
}
export const gridPreview = () => preview;
export const noGridPreview = (): LayoutGrid[] | null => null;
export function subscribeGridPreview(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
