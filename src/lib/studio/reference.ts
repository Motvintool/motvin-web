import type { Pixels } from './trace';

/**
 * A placed picture (a sketch, a photo, an old logo) to draw or trace over, like Illustrator's template layer. It is kept
 * with the file but never in the SVG: it isn't exported, shared or copied. Every picture is redrawn through a canvas
 * when placed, so what's kept is always a plain bitmap (no SVG, no scripts), and big pictures are made smaller.
 */
export type Reference = {
  /** The picture, as a data URL (WebP or PNG). */
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  visible: boolean;
};

const MAX_SIDE = 1600;
const MAX_BYTES = 20 * 1024 * 1024;

export const isImageFile = (f: { type: string }) => /^image\/(png|jpe?g|webp|gif|bmp)$/i.test(f.type);

function decode(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That picture couldn’t be read.'));
    };
    img.src = url;
  });
}

/** A picture file (png, jpg, webp, gif, bmp) as a reference that fits inside the frame `fit`, centred. */
export async function placeImage(blob: Blob, fit: { x: number; y: number; width: number; height: number }): Promise<Reference> {
  if (!isImageFile(blob)) throw new Error('Use a PNG, JPG, WebP, GIF or BMP picture.');
  if (blob.size > MAX_BYTES) throw new Error('That picture is over 20 MB.');
  const img = await decode(blob);
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k));
  const h = Math.max(1, Math.round(img.naturalHeight * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser can’t place pictures.');
  ctx.drawImage(img, 0, 0, w, h);
  let src = canvas.toDataURL('image/webp', 0.9);
  if (!src.startsWith('data:image/webp')) src = canvas.toDataURL('image/png');
  const scale = Math.min(fit.width / w, fit.height / h);
  const [rw, rh] = [w * scale, h * scale];
  return { src, x: fit.x + (fit.width - rw) / 2, y: fit.y + (fit.height - rh) / 2, width: rw, height: rh, opacity: 1, visible: true };
}

/** The reference's pixels, drawn at most `maxSide` across, for Image Trace. */
export async function referencePixels(ref: Reference, maxSide: number): Promise<Pixels> {
  const img = await decode(await (await fetch(ref.src)).blob());
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k));
  const h = Math.max(1, Math.round(img.naturalHeight * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser can’t trace pictures.');
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  return { data: data.data, width: w, height: h };
}

/**
 * A picture made ready to be an image layer (Figma's dropped or pasted image): its pixels as embedded data, at most
 * 4096 across (WebP keeps transparency; PNG where WebP can't be made), and the size it shows at (its own pixels).
 */
export async function imageLayerData(blob: Blob): Promise<{ href: string; width: number; height: number }> {
  if (!isImageFile(blob)) throw new Error('Use a PNG, JPG, WebP, GIF or BMP picture.');
  if (blob.size > MAX_BYTES) throw new Error('That picture is over 20 MB.');
  const img = await decode(blob);
  // Kept as dropped (exported as the same file, like Figma's original) when it is a web picture of a sane size;
  // otherwise redrawn at most 4096 across.
  if (/^image\/(png|jpeg|webp|gif)$/.test(blob.type) && blob.size <= 6 * 1024 * 1024 && Math.max(img.naturalWidth, img.naturalHeight) <= 4096) {
    const href = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error('That picture could not be read.'));
      r.readAsDataURL(blob);
    });
    if (/^data:image\/(png|jpeg|webp|gif);base64,/.test(href)) return { href, width: img.naturalWidth, height: img.naturalHeight };
  }
  const k = Math.min(1, 4096 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k));
  const h = Math.max(1, Math.round(img.naturalHeight * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser can’t place pictures.');
  ctx.drawImage(img, 0, 0, w, h);
  let href = canvas.toDataURL('image/webp', 0.9);
  if (!href.startsWith('data:image/webp')) href = canvas.toDataURL('image/png');
  return { href, width: img.naturalWidth, height: img.naturalHeight };
}

/**
 * A picture layer's pixels as it shows in its box (`box`: the shape's box; `place`: where the whole picture sits, as
 * x, y, width, height; `turn`: quarter turns), drawn at most `maxSide` across. Outside the picture is see-through.
 */
export async function layerPixels(
  href: string,
  box: [number, number, number, number],
  place: [number, number, number, number],
  turn: number,
  maxSide: number,
): Promise<Pixels> {
  const img = await decode(await (await fetch(href)).blob());
  const [x0, y0, x1, y1] = box;
  const bw = Math.max(1e-6, x1 - x0);
  const bh = Math.max(1e-6, y1 - y0);
  const k = maxSide / Math.max(bw, bh);
  const w = Math.max(1, Math.round(bw * k));
  const h = Math.max(1, Math.round(bh * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser can’t trace pictures.');
  const [px, py, pw, ph] = place;
  ctx.translate((px - x0 + pw / 2) * k, (py - y0 + ph / 2) * k);
  ctx.rotate((turn * Math.PI) / 2);
  // `place` is the picture as turned: drawn unturned, then turned about its middle.
  const [dw, dh] = turn % 2 ? [ph * k, pw * k] : [pw * k, ph * k];
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  const data = ctx.getImageData(0, 0, w, h);
  return { data: data.data, width: w, height: h };
}
