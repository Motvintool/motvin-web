/**
 * Which paint card is open in the right panel, so the canvas can show that paint's gradient handles while it's being
 * edited, like Figma's; the colour stop picked, in the card or on the canvas; and a layer being chosen on the canvas
 * for a pattern. A tiny store: the panel and the canvas both read and write it.
 */
/** `layer`: its place in a stack of fills (null: the shape's own). `letters`: the picked letters of a text being typed. */
export type PaintTarget = { prop: 'fill' | 'stroke'; layer: number | null; letters?: boolean };
type State = {
  /** The effect whose settings are open and has points on the canvas (a progressive blur), by its place in the list. */
  fx: number | null;
  open: PaintTarget | null;
  stop: number; /** Given the layer's id, or another artboard's or free layer's. */
  picking: ((id: number | string) => void) | null;
};
let state: State = { fx: null, open: null, stop: 0, picking: null };
const listeners = new Set<() => void>();
const put = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

export function setPaintOpen(next: PaintTarget | null) {
  const { open } = state;
  if (open === next || (open && next && open.prop === next.prop && open.layer === next.layer && !!open.letters === !!next.letters)) return;
  put({ open: next, stop: 0 });
}
export const setPaintStop = (stop: number) => stop !== state.stop && put({ stop });
export const setLayerPicking = (picking: State['picking']) => put({ picking });
export const setFxOpen = (fx: number | null) => fx !== state.fx && put({ fx });
export const fxOpen = () => state.fx;
export const paintOpen = () => state.open;
export const paintStop = () => state.stop;
export const layerPicking = () => state.picking;
export const paintOpenServer = (): PaintTarget | null => null;
export function subscribePaintOpen(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
