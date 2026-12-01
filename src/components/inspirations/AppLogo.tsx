import { useCallback, useState } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import type { App } from '@/lib/inspirations/types';

/**
 * App mark.
 *
 * Shows the logo stored in `data/inspirations/logos` when the app has one.
 * Otherwise it falls back to the app's initials on a neutral tile — a plain
 * label, not an invented brand colour.
 */
/**
 * True when the logo's outer edge is white or near white (Apple's white tile, Uxcel's white icon),
 * so it would melt into the white page. Looks inward from the middle of each side to the first
 * solid pixel, which finds the edge of a rounded icon as well as a square tile.
 */
function hasLightEdge(img: HTMLImageElement): boolean {
  try {
    const n = 32;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, n, n);
    const { data } = ctx.getImageData(0, 0, n, n);
    const mid = n >> 1;
    const sides: Array<(k: number) => number> = [
      (k) => mid * n + k, (k) => mid * n + (n - 1 - k),
      (k) => k * n + mid, (k) => (n - 1 - k) * n + mid,
    ];
    return sides.every((at) => {
      for (let k = 0; k < mid; k++) {
        const i = at(k) * 4;
        if (data[i + 3] > 200) return data[i] > 225 && data[i + 1] > 225 && data[i + 2] > 225;
      }
      return false;
    });
  } catch {
    return false;
  }
}

export function AppLogo({ app, size = 20, className = '' }: { app: App; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const [light, setLight] = useState(false);
  // A logo that loaded before the page woke up never fires onLoad, so look at it when it mounts too.
  const watch = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth) setLight(hasLightEdge(img));
  }, []);
  const src = inspirationsApi.mediaUrl(app.logo);

  if (src && !failed) {
    return (
      <img
        ref={watch}
        src={src}
        alt=""
        width={size}
        height={size}
        className={`ins-app-logo ${light ? 'ins-app-logo--light' : ''} ${className}`}
        style={{ width: size, height: size }}
        loading="lazy"
        crossOrigin="anonymous"
        onLoad={(event) => setLight(hasLightEdge(event.currentTarget))}
        onError={() => setFailed(true)}
      />
    );
  }

  const initials = app.name
    .split(/\s+/)
    .map((word) => word[0])
    .filter(Boolean)
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <span
      className={`ins-app-logo ins-app-logo--initials ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.4)) }}
      aria-hidden
    >
      {initials}
    </span>
  );
}
