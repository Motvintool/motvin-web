import { toPngDataUrl } from '@/lib/render/editor';
import { iconSize } from './edit';
import { codeFor, componentName, exportSvg, slugName } from './share';
import { parseSvg } from './svgDoc';

/** What the Assets panel downloads: the icon as an SVG file, a PNG, or a React component. */
export type AssetFormat = 'svg' | 'png' | 'react';
export const PNG_SCALES = [1, 2, 3, 4] as const;

export type IconAsset = { name: string; source: string };

/** One icon as a downloadable file. PNGs are `scale` × the icon's own pixel size, drawn in Motvin ink. */
export async function assetFile(icon: IconAsset, format: AssetFormat, scale: number): Promise<{ filename: string; blob: Blob }> {
  const svg = exportSvg(parseSvg(icon.source));
  if (format === 'react') {
    return { filename: `${componentName(icon.name)}.jsx`, blob: new Blob([codeFor(svg, 'react', icon.name)], { type: 'text/plain' }) };
  }
  if (format === 'svg') return { filename: `${slugName(icon.name)}.svg`, blob: new Blob([svg], { type: 'image/svg+xml' }) };
  const size = Math.round(iconSize(icon.source).w * scale);
  // currentColor has no colour inside an image, so the PNG uses Motvin ink.
  const url = await toPngDataUrl(svg.replace(/currentColor/g, '#0b0c0e'), size);
  const blob = await (await fetch(url)).blob(); // a data: address, read locally
  return { filename: `${slugName(icon.name)}${scale === 1 ? '' : `@${scale}x`}.png`, blob };
}

/** Every icon in one ZIP, same format and scale; names that repeat get -2, -3… */
export async function assetsZip(icons: IconAsset[], format: AssetFormat, scale: number): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const used = new Set<string>();
  for (const icon of icons) {
    const { filename, blob } = await assetFile(icon, format, scale);
    let name = filename;
    const dot = filename.lastIndexOf('.');
    for (let n = 2; used.has(name); n++) name = `${filename.slice(0, dot)}-${n}${filename.slice(dot)}`;
    used.add(name);
    zip.file(name, blob);
  }
  return zip.generateAsync({ type: 'blob' });
}
