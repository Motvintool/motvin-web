/**
 * A file's picture for My files, small enough to come down for every file on the page (the files themselves only come
 * when they're opened). A drawing stays an SVG, so it takes the light or dark Studio's ink; a big one becomes a picture.
 */
import { thumbBg } from './commands';
import type { StudioFile } from './files';
import { pagePicture, type PagePicture } from './pagePicture';
import { iconInk, lightColour } from './theme';

export type Cover = PagePicture & { dark?: string; bg?: string };

/** Goes up when pictures are made another way: every one is made again. */
export const PICTURES = 4;
/** An SVG of more letters than this is sent as a picture instead. */
const AS_SVG = 60_000;
const WIDE = 800;

/** What a picture is made from: the page as one SVG, however big. */
export type Drawing = PagePicture & { bg?: string };
export function drawingOf(f: StudioFile): Drawing | null {
  const { source, fill } = pagePicture(f);
  return source.trim() ? { source, fill, bg: thumbBg(f) ?? undefined } : null;
}

export async function coverOf(f: StudioFile): Promise<Cover | null> {
  const d = drawingOf(f);
  return d && coverFrom(d);
}

export async function coverFrom({ source, fill, bg }: Drawing): Promise<Cover | null> {
  if (source.length <= AS_SVG) return { source, fill, bg };
  const inks = bg ? [iconInk(lightColour(bg) ? 'light' : 'dark')] : source.includes('currentColor') ? [iconInk('light'), iconInk('dark')] : [iconInk('light')];
  const [light, dark] = await Promise.all(inks.map((ink) => picture(source, ink)));
  return light ? { source: light, ...(dark ? { dark } : {}), fill, bg } : null;
}

/** An SVG drawn small, as an SVG that holds the picture. Null where there's nothing to draw with, or it takes too long. */
async function picture(source: string, ink: string): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  const url = URL.createObjectURL(new Blob([source.replace(/currentColor/g, ink)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    const drawn = new Promise<boolean>((resolve) => {
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      setTimeout(() => resolve(false), 5000);
    });
    img.src = url;
    if (!(await drawn) || !img.naturalWidth || !img.naturalHeight) return null;
    // (Drawn from shapes: as sharp at any size.)
    const by = WIDE / Math.max(img.naturalWidth, img.naturalHeight);
    const [w, h] = [Math.max(1, Math.round(img.naturalWidth * by)), Math.max(1, Math.round(img.naturalHeight * by))];
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    canvas.getContext('2d')?.drawImage(img, 0, 0, w, h);
    const data = canvas.toDataURL('image/webp', 0.8);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image href="${data}" width="${w}" height="${h}"/></svg>`;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function readCover(v: unknown): Cover | null {
  const c = v as Partial<Cover> | null;
  if (typeof c?.source !== 'string') return null;
  return {
    source: c.source,
    ...(typeof c.dark === 'string' ? { dark: c.dark } : {}),
    ...(typeof c.bg === 'string' ? { bg: c.bg } : {}),
    ...(c.fill === true ? { fill: true } : {}),
  };
}
