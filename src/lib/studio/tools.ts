import type { StudioTool } from './files';

/**
 * The tools Motvin Studio offers. The dashboard's Create menu, the type filter
 * and the empty state all read this list, so a new tool is added here once.
 */
export type StudioToolInfo = {
  id: StudioTool;
  /** Menu name, e.g. "Icon". */
  label: string;
  /** Filter name, e.g. "Icons". */
  plural: string;
  /** One short line under the name. */
  blurb: string;
  /** Tile colour behind the tool's glyph. */
  tint: string;
};

export const STUDIO_TOOLS: StudioToolInfo[] = [
  { id: 'icon', label: 'Icon', plural: 'Icons', blurb: 'Vector icons on a pixel grid', tint: '#6555dc' },
  { id: 'logo', label: 'Logo', plural: 'Logos', blurb: 'Logos on a free canvas, any size', tint: '#d9583b' },
];

export function toolInfo(id: StudioTool): StudioToolInfo {
  return STUDIO_TOOLS.find((t) => t.id === id) ?? STUDIO_TOOLS[0];
}
