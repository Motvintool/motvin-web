import { iconSize } from './edit';
import { loadPaper, ringsOf } from './boolean';
import { SIDE_ATTR } from './strokeSide';
import { CODE_FORMATS, codeFor, componentName, exportSvg, slugName, type CodeFormat } from './share';
import { toEpsWithPictures, toPdfWithPictures, type EpsPicture, type PdfPicture } from './print';
import { parseSvg } from './svgDoc';

/**
 * What the Assets panel downloads. Like Figma's export rows: each row is a format and a size, and one Download gets
 * every row (one file, or a ZIP when there are more). A shared look (colour, padding, background) applies to all.
 */

export type ImageFormat = 'png' | 'jpg' | 'webp';
export type AssetFormat = 'svg' | ImageFormat | 'ico' | 'pdf' | 'eps' | Exclude<CodeFormat, 'svg' | 'html' | 'css'>;
export const ASSET_FORMATS: { value: AssetFormat; label: string }[] = [
  { value: 'svg', label: 'SVG' },
  { value: 'png', label: 'PNG' },
  { value: 'jpg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
  { value: 'ico', label: 'ICO' },
  { value: 'pdf', label: 'PDF' },
  { value: 'eps', label: 'EPS' },
  ...CODE_FORMATS.filter((f) => !['svg', 'html', 'css'].includes(f.value)).map((f) => ({ value: f.value as AssetFormat, label: f.label })),
];
export const isImage = (f: AssetFormat): f is ImageFormat => f === 'png' || f === 'jpg' || f === 'webp';
export const isCode = (f: AssetFormat) => !isImage(f) && f !== 'svg' && f !== 'ico' && f !== 'pdf' && f !== 'eps';

/** Sizes: a scale of the icon (0.5x–4x), or an exact width in pixels (`512`) or height (`512h`). */
export const ASSET_SIZES = [
  '0.5x',
  '0.75x',
  '1x',
  '1.5x',
  '2x',
  '3x',
  '4x',
  '16',
  '24',
  '32',
  '48',
  '64',
  '128',
  '256',
  '512',
  '1024',
  '2048',
  '4096',
] as const;
export const sizeLabel = (size: string) => (/[xh]$/.test(size) ? size : `${size} px`);
/** The size + adds next: 1x, then 2x, 3x…, as Figma does. */
export const nextSize = (used: Set<string>) => ['1x', '2x', '3x', '4x', '1.5x', '0.5x', '0.75x'].find((s) => !used.has(s)) ?? '1x';
/** A size typed like Figma's: 2x, 1.5, 512w, 64h, 800px. A bare number up to 10 is a scale. Null when it's none of these. */
export function typedSize(text: string): string | null {
  const m = /^\s*(\d*\.?\d+)\s*(x|w|h|px)?\s*$/i.exec(text);
  const n = m ? Number(m[1]) : 0;
  if (!m || !(n > 0)) return null;
  const unit = (m[2] ?? (n <= 10 ? 'x' : 'w')).toLowerCase();
  if (unit === 'x') return `${Number(Math.min(n, 100).toFixed(3))}x`;
  return `${Math.max(1, Math.min(8192, Math.round(n)))}${unit === 'h' ? 'h' : ''}`;
}

/** One export: format, size, and (Figma's suffix box) the name ending; left out, the size gives it (@2x). */
export type ExportRow = {
  format: AssetFormat;
  size: string;
  suffix?: string;
  /** SVG: the layers' names go in as ids, like Figma's option. */
  ids?: boolean;
  /** JPG and WebP: how well it's kept, like Figma's Quality (High when not set). */
  quality?: 'medium' | 'low';
};
const QUALITY = { high: 0.92, medium: 0.75, low: 0.5 } as const;
export type BackgroundShape = 'square' | 'rounded' | 'circle';
export type ExportLook = {
  /** Replaces currentColor (null keeps it, so the icon takes the text colour where it's used). */
  color: string | null;
  /** Space around the icon, in icon pixels. */
  padding: number;
  /** A tile behind the icon, in every format (null is see-through; JPG then gets white). */
  background: string | null;
  /** The tile's shape: square, rounded like an app icon, or a circle. */
  shape: BackgroundShape;
};
/** Ready-made sets of rows: a website's favicons, and app icons for iOS and Android stores. */
export const EXPORT_SETS: { label: string; rows: ExportRow[] }[] = [
  {
    label: 'Favicon set',
    rows: [
      { format: 'svg', size: '1x' },
      { format: 'ico', size: '1x' },
      { format: 'png', size: '32' },
      { format: 'png', size: '180' },
      { format: 'png', size: '192' },
      { format: 'png', size: '512' },
    ],
  },
  {
    label: 'App icon set',
    rows: [
      { format: 'png', size: '1024' },
      { format: 'png', size: '512' },
      { format: 'png', size: '192' },
      { format: 'png', size: '180' },
      { format: 'png', size: '144' },
      { format: 'png', size: '96' },
      { format: 'png', size: '48' },
    ],
  },
  {
    label: 'Print set',
    rows: [
      { format: 'pdf', size: '1x' },
      { format: 'eps', size: '1x' },
      { format: 'svg', size: '1x' },
      { format: 'png', size: '4096' },
    ],
  },
];

export const DEFAULT_LOOK: ExportLook = { color: null, padding: 0, background: null, shape: 'rounded' };

export type IconAsset = { name: string; source: string };
export type AssetOut = { filename: string; blob: Blob };

/** The icon's SVG with the look worked in: colour, padding (a bigger box around it), and a background tile. */
export function lookSvg(source: string, look: ExportLook, rings = false, ids = false): string {
  const doc = parseSvg(source);
  let svg = exportSvg(doc, { ...(rings ? { ring: ringsOf(doc) } : {}), ...(ids ? { names: 'id' as const } : {}) });
  if (look.color) svg = svg.replace(/currentColor/g, look.color);
  if (look.padding > 0) {
    const doc = parseSvg(svg);
    const root = doc.root;
    const vb = root?.attrs.find((a) => a.name === 'viewBox');
    if (root && vb) {
      const [x, y, w, h] = vb.value
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const p = look.padding;
      const { w: pw, h: ph } = iconSize(svg);
      const k = pw / w;
      const next = `${x - p} ${y - p} ${w + 2 * p} ${h + 2 * p}`;
      svg = svg.slice(0, vb.valueStart) + next + svg.slice(vb.valueEnd);
      svg = svg
        .replace(/(<svg\b[^>]*?\swidth=")([\d.]+)(")/, (_, a, v, b) => `${a}${Number((Number(v) + 2 * p * k).toFixed(3))}${b}`)
        .replace(/(<svg\b[^>]*?\sheight=")([\d.]+)(")/, (_, a, v, b) => `${a}${Number((Number(v) + 2 * p * (ph / h)).toFixed(3))}${b}`);
    }
  }
  if (look.background) {
    // The tile covers the whole (padded) box, drawn first so the icon sits on top.
    const vb = parseSvg(svg).root?.attrs.find((at) => at.name === 'viewBox');
    if (vb) {
      const [x, y, w, h] = vb.value
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const tile =
        look.shape === 'circle'
          ? `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${Math.min(w, h) / 2}" fill="${look.background}" stroke="none"/>`
          : `<rect x="${x}" y="${y}" width="${w}" height="${h}"${look.shape === 'rounded' ? ` rx="${Number((Math.min(w, h) * 0.22).toFixed(3))}"` : ''} fill="${look.background}" stroke="none"/>`;
      svg = svg.replace(/(<svg\b[^>]*>)/, `$1${tile}`);
    }
  }
  return svg;
}

/** Pixel size for a row: the icon's own size times a scale, or an exact width (height keeps the shape). */
export function pixelSize(svg: string, size: string): { w: number; h: number } {
  const { w, h } = iconSize(svg);
  if (size.endsWith('x')) {
    const k = Number(size.slice(0, -1)) || 1;
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
  }
  if (size.endsWith('h')) {
    const height = Number(size.slice(0, -1)) || h;
    return { w: Math.max(1, Math.round((height * w) / h)), h: height };
  }
  const width = Number(size) || w;
  return { w: width, h: Math.round((width * h) / w) };
}

const EXT: Partial<Record<AssetFormat, string>> = { svg: 'svg', png: 'png', jpg: 'jpg', webp: 'webp', ico: 'ico', pdf: 'pdf', eps: 'eps' };

/** The file name a row makes: icon-name@2x.png, icon-name-64.png, IconName.jsx… */
/** Export settings kept on a layer (or the artboard), like Figma's: "png 2x -big;svg 1x". */
export const EXPORT_ATTR = 'data-mvs-export';
export function exportRowsOf(value: string | undefined): ExportRow[] {
  if (!value) return [];
  return value
    .split(';')
    .map((part) => part.trim().split(' '))
    .filter(([f, size]) => ASSET_FORMATS.some((x) => x.value === f) && !!size)
    .map(([f, size, suffix, ids]) => ({
      format: f as AssetFormat,
      size,
      // A lone % holds the suffix's place when there is none.
      ...(suffix && suffix !== '%' ? { suffix: decodeURIComponent(suffix) } : {}),
      ...(ids === 'ids' ? { ids: true } : {}),
      ...(ids === 'medium' || ids === 'low' ? { quality: ids as 'medium' | 'low' } : {}),
    }));
}
export function exportRowsValue(rows: ExportRow[]): string | null {
  if (!rows.length) return null;
  return rows
    .map(
      (r) =>
        `${r.format} ${r.size}${r.suffix || r.ids || r.quality ? ` ${r.suffix ? encodeURIComponent(r.suffix) : '%'}` : ''}${r.ids ? ' ids' : r.quality ? ` ${r.quality}` : ''}`,
    )
    .join(';');
}

/** The default name ending for a row (what Figma shows greyed in its suffix box). */
export function defaultSuffix(row: ExportRow): string {
  return assetName('a', { ...row, suffix: undefined })
    .replace(/^a/, '')
    .replace(/\.[^.]*$/, '');
}

export function assetName(name: string, row: ExportRow): string {
  if (isCode(row.format)) {
    const f = CODE_FORMATS.find((c) => c.value === row.format)!;
    return row.format === 'android' ? `ic_${slugName(name).replace(/-/g, '_')}.xml` : `${componentName(name)}.${f.ext}`;
  }
  if (row.suffix !== undefined && row.suffix.trim()) return `${slugName(name)}${row.suffix.trim().replace(/[\\/:*?"<>|]/g, '')}.${EXT[row.format]}`;
  const suffix =
    row.format === 'ico' || row.format === 'svg' || row.format === 'pdf' || row.format === 'eps' || row.size === '1x'
      ? ''
      : row.size.endsWith('x')
        ? `@${row.size}`
        : `-${row.size}`;
  return `${slugName(name)}${suffix}.${EXT[row.format]}`;
}

/** Draws an SVG to an image file of the given pixel size. */
/** A PNG of the art at w × h (Copy as PNG). */
export const pngOf = (svg: string, w: number, h: number) => raster(svg, w, h, 'image/png');

async function raster(svg: string, w: number, h: number, type: 'image/png' | 'image/jpeg' | 'image/webp', quality: number = QUALITY.high): Promise<Blob> {
  // currentColor has no colour inside an image, so images use Motvin ink unless a colour was chosen.
  const ink = svg.replace(/currentColor/g, '#0b0c0e');
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Could not draw the icon'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ink)}`;
  });
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const fill = type === 'image/jpeg' ? '#ffffff' : null;
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(image, 0, 0, w, h);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the image'))), type, quality));
}

/** zlib-deflated bytes (what a PDF's FlateDecode reads). */
async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes.buffer as ArrayBuffer]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A picture's pixels (RGBA), drawn at the given size. */
async function pixelsOf(svg: string, w: number, h: number): Promise<Uint8ClampedArray> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Could not draw a picture'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(image, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

/** One picture for EPS: on white (EPS has no see-through pixels). */
async function epsPicture(svg: string, w: number, h: number): Promise<EpsPicture> {
  const px = await pixelsOf(svg, w, h);
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    const a = px[j + 3] / 255;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round(px[j + c] * a + 255 * (1 - a));
  }
  return { w, h, rgb };
}

/** One picture for a PDF: drawn at its size, split into colours and see-through mask. */
async function pdfPicture(svg: string, w: number, h: number): Promise<PdfPicture> {
  const px = await pixelsOf(svg, w, h);
  const rgb = new Uint8Array(w * h * 3);
  const alpha = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    const a = px[j + 3];
    // Canvas pixels come back premultiplied-then-divided; a fully clear pixel has no colour to keep.
    rgb[i * 3] = a ? px[j] : 255;
    rgb[i * 3 + 1] = a ? px[j + 1] : 255;
    rgb[i * 3 + 2] = a ? px[j + 2] : 255;
    alpha[i] = a;
  }
  return { w, h, rgb: await deflate(rgb), alpha: await deflate(alpha) };
}

/** A Windows / browser .ico holding PNGs at 16, 32 and 48 px. */
async function icoFile(svg: string): Promise<Blob> {
  const sizes = [16, 32, 48];
  const pngs = await Promise.all(sizes.map(async (s) => new Uint8Array(await (await raster(svg, s, s, 'image/png')).arrayBuffer())));
  const head = new DataView(new ArrayBuffer(6 + 16 * sizes.length));
  head.setUint16(0, 0, true);
  head.setUint16(2, 1, true); // icon
  head.setUint16(4, sizes.length, true);
  let offset = head.byteLength;
  sizes.forEach((s, i) => {
    const at = 6 + 16 * i;
    head.setUint8(at, s % 256);
    head.setUint8(at + 1, s % 256);
    head.setUint16(at + 4, 1, true); // colour planes
    head.setUint16(at + 6, 32, true); // bits per pixel
    head.setUint32(at + 8, pngs[i].byteLength, true);
    head.setUint32(at + 12, offset, true);
    offset += pngs[i].byteLength;
  });
  return new Blob([head.buffer, ...pngs.map((p) => p.buffer as ArrayBuffer)], { type: 'image/x-icon' });
}

/** One icon, one export row, as a file. */
export async function assetFile(icon: IconAsset, row: ExportRow, look: ExportLook): Promise<AssetOut> {
  // These can't cut a stroke that sits inside or outside its shape: it goes in as a filled outline.
  const rings = ['pdf', 'eps', 'android', 'native'].includes(row.format) && icon.source.includes(SIDE_ATTR);
  if (rings) await loadPaper();
  const svg = lookSvg(icon.source, look, rings, row.format === 'svg' && row.ids);
  const filename = assetName(icon.name, row);
  if (row.format === 'svg') {
    if (row.size === '1x') return { filename, blob: new Blob([svg], { type: 'image/svg+xml' }) };
    const { w, h } = pixelSize(svg, row.size);
    const sized = svg.replace(/(<svg\b[^>]*?\s)width="[^"]*"/, `$1width="${w}"`).replace(/(<svg\b[^>]*?\s)height="[^"]*"/, `$1height="${h}"`);
    return { filename, blob: new Blob([sized], { type: 'image/svg+xml' }) };
  }
  if (row.format === 'ico') return { filename, blob: await icoFile(svg) };
  if (row.format === 'pdf')
    return { filename, blob: new Blob([(await toPdfWithPictures(svg, pdfPicture)).buffer as ArrayBuffer], { type: 'application/pdf' }) };
  if (row.format === 'eps') return { filename, blob: new Blob([await toEpsWithPictures(svg, epsPicture)], { type: 'application/postscript' }) };
  if (isImage(row.format)) {
    const { w, h } = pixelSize(svg, row.size);
    const type = row.format === 'png' ? 'image/png' : row.format === 'jpg' ? 'image/jpeg' : 'image/webp';
    return { filename, blob: await raster(svg, w, h, type, QUALITY[row.quality ?? 'high']) };
  }
  return { filename, blob: new Blob([codeFor(svg, row.format as CodeFormat, icon.name)], { type: 'text/plain' }) };
}

/** Files into one ZIP; names that repeat get -2, -3… */
async function zipFiles(files: AssetOut[]): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const used = new Set<string>();
  for (const { filename, blob } of files) {
    let name = filename;
    const dot = filename.lastIndexOf('.');
    for (let n = 2; used.has(name); n++) name = `${filename.slice(0, dot)}-${n}${filename.slice(dot)}`;
    used.add(name);
    zip.file(name, blob);
  }
  return zip.generateAsync({ type: 'blob' });
}

/** Every row for every icon given: one file when that's all it is, else a ZIP named `zipName`. */
export async function exportAssets(icons: IconAsset[], rows: ExportRow[], look: ExportLook, zipName: string): Promise<AssetOut> {
  const files: AssetOut[] = [];
  for (const icon of icons) for (const row of rows) files.push(await assetFile(icon, row, look));
  if (files.length === 1) return files[0];
  return { filename: `${zipName}.zip`, blob: await zipFiles(files) };
}
