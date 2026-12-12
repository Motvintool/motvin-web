'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import type { App } from '@/lib/inspirations/types';

/**
 * The app's own colour, read off its logo, for the faint tint behind its card's screen: Memrise's yellow,
 * Deepstash's red, Elevate's blue. The logo is drawn small, its strongly coloured pixels averaged (white,
 * black and greys left out, so a black-and-white mark like ChatGPT's has none and keeps the plain grey).
 * Remembered per logo in this browser, so each is read once. Null until known, or when the logo has no colour.
 */
const KEY = 'motvin:logo-tint:';
const memory = new Map<string, string | null>();
const listeners = new Set<() => void>();
const loading = new Set<string>();

function readCache(src: string): string | null | undefined {
  if (memory.has(src)) return memory.get(src);
  try {
    const stored = localStorage.getItem(KEY + src);
    if (stored === null) return undefined;
    const value = stored === '' ? null : stored;
    memory.set(src, value);
    return value;
  } catch {
    return undefined;
  }
}

function writeCache(src: string, value: string | null) {
  memory.set(src, value);
  listeners.forEach((fn) => fn());
  try {
    localStorage.setItem(KEY + src, value ?? '');
  } catch {
    // Private mode or full storage: read again next visit.
  }
}

function colourOf(image: HTMLImageElement): string | null {
  const size = 24;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    const max = Math.max(data[i], data[i + 1], data[i + 2]);
    const min = Math.min(data[i], data[i + 1], data[i + 2]);
    // Coloured enough, and neither near-white nor near-black.
    if (max - min < 60 || max < 60 || min > 235) continue;
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
    n += 1;
  }
  // A mark with only a sliver of colour (a small dot on black) is treated as colourless.
  if (n < size * size * 0.06) return null;
  return `rgb(${Math.round(r / n)}, ${Math.round(g / n)}, ${Math.round(b / n)})`;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function load(src: string) {
  if (loading.has(src) || readCache(src) !== undefined) return;
  loading.add(src);
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.onload = () => {
    let value: string | null = null;
    try {
      value = colourOf(image);
    } catch {
      value = null;
    }
    loading.delete(src);
    writeCache(src, value);
  };
  image.onerror = () => {
    loading.delete(src);
    memory.set(src, null);
      listeners.forEach((fn) => fn());
  };
  image.src = src;
}

export function useLogoTint(app: App): string | null {
  // The server reads every logo's colour once (logo-colour.ts) and sends it with the app: used as is, so a card's
  // tint is always the colour the filter counts it under. The logo is read here only for an app sent without it.
  const known = app.tint !== undefined;
  const src = known ? null : inspirationsApi.mediaUrl(app.logo);
  useEffect(() => {
    if (src) load(src);
  }, [src]);
  // Nothing on the server (no logo read there), so the page hydrates as rendered and the tint fades in after.
  const read = useSyncExternalStore(
    subscribe,
    () => (src ? readCache(src) ?? null : null),
    () => null,
  );
  return known ? app.tint ?? null : read;
}
