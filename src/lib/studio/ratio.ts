import { pickedLayers } from './edit';
import { attr, type SvgDoc } from './svgDoc';

/** Figma's Lock aspect ratio, kept on the layer (Studio's own note: left out of exports). */
export const KEEP_ATTR = 'data-mvs-keep';

/** Whether every picked layer keeps its proportions. */
export function ratioLocked(doc: SvgDoc, ids: number[]): boolean {
  const layers = pickedLayers(doc, ids);
  return layers.length > 0 && layers.every((n) => attr(n, KEEP_ATTR) !== undefined);
}

/** The new size `nw` × `nh` with the proportions kept when they're locked: the other side follows the one changed. */
export function keepRatio(doc: SvgDoc, ids: number[], w: number, h: number, nw: number, nh: number, changed: 'w' | 'h'): [number, number] {
  if (w < 1e-9 || h < 1e-9 || !ratioLocked(doc, ids)) return [nw, nh];
  return changed === 'w' ? [nw, (nw * h) / w] : [(nh * w) / h, nh];
}
