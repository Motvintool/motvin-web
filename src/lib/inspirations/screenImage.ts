import { inspirationsApi } from './api';
import type { Screen } from './types';

/**
 * A screen's picture as one image, for copying and downloading. A website page saved in parts (taller than WebP
 * holds) is joined back into one picture. A canvas has limits (Safari's is about 16.7 million pixels), so a page
 * too big for one is joined a little smaller rather than not at all.
 */
export async function screenImageBlob(screen: Screen): Promise<Blob> {
  const parts = screen.parts && screen.parts.length > 1 ? screen.parts : null;
  if (!parts) {
    const src = inspirationsApi.mediaUrl(screen.url);
    if (!src) throw new Error('No source');
    const res = await fetch(src);
    if (!res.ok) throw new Error('The picture could not be fetched');
    return res.blob();
  }
  const bitmaps = await Promise.all(
    parts.map(async (part) => {
      const src = inspirationsApi.mediaUrl(part.url);
      if (!src) throw new Error('No source');
      const res = await fetch(src);
      if (!res.ok) throw new Error('A part of the page could not be fetched');
      return createImageBitmap(await res.blob());
    }),
  );
  const width = bitmaps[0].width;
  const height = bitmaps.reduce((n, b) => n + b.height, 0);
  // Chrome holds a 268-million-pixel canvas up to 65,535 px tall; Safari about 16.7 million pixels.
  for (const area of [268_000_000, 16_700_000]) {
    const scale = Math.min(1, 65_535 / height, Math.sqrt(area / (width * height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    let y = 0;
    for (const b of bitmaps) {
      const h = b.height * scale;
      ctx.drawImage(b, 0, y, canvas.width, h);
      y += h;
    }
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (blob) {
      bitmaps.forEach((b) => b.close());
      return blob;
    }
  }
  bitmaps.forEach((b) => b.close());
  throw new Error('The page is too big to put together in this browser');
}
