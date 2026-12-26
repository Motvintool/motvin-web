/**
 * Ruler guides, like Illustrator's and Figma's: lines dragged out of the rulers that shapes snap to. Kept on the
 * root as `data-mvs-guides="x:120,256;y:64"` (an editor attribute, so exports never carry them), in icon units.
 */
export const GUIDES_ATTR = 'data-mvs-guides';

export type Guides = { x: number[]; y: number[] };

export function parseGuides(value: string | undefined | null): Guides {
  const out: Guides = { x: [], y: [] };
  for (const part of (value ?? '').split(';')) {
    const [axis, list = ''] = part.split(':');
    if (axis !== 'x' && axis !== 'y') continue;
    out[axis] = list
      .split(',')
      .map(Number)
      .filter((n) => Number.isFinite(n))
      .slice(0, 200);
  }
  return out;
}

export function guidesValue(g: Guides): string | null {
  const parts = (['x', 'y'] as const).filter((a) => g[a].length).map((a) => `${a}:${g[a].map((n) => Math.round(n * 100) / 100).join(',')}`);
  return parts.length ? parts.join(';') : null;
}
