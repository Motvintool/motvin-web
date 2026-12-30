/**
 * The row the pointer is on in Layers, so the canvas lights that layer up, like Figma's. A tiny store: a pointer going
 * down a long list redraws only what shows it, not the whole editor.
 */
/** `frame`: its artboard or free layer. `ids`: the shapes of the layer (null: the artboard itself). `open`: that artboard is the open one. */
export type LayerHover = { frame: string; ids: number[] | null; open: boolean };
let hover: LayerHover | null = null;
const listeners = new Set<() => void>();

export function setLayerHover(next: LayerHover | null) {
  if (next === hover) return;
  hover = next;
  listeners.forEach((l) => l());
}
export const layerHover = () => hover;

/** The shape under the pointer on the canvas, so its row in Layers lights up too, like Figma's. */
let canvasHover: number | null = null;
export function setCanvasHover(id: number | null) {
  if (id === canvasHover) return;
  canvasHover = id;
  listeners.forEach((l) => l());
}
export const canvasHoverId = () => canvasHover;
export const noLayerHover = (): LayerHover | null => null;
export function subscribeLayerHover(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
