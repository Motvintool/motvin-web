'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { onSettingsSynced, readSettings, writeSettings, type StudioSettings } from './files';
import { DARK_QUERY } from './theme-script';

export type StudioTheme = StudioSettings['theme'];
export type ResolvedTheme = 'light' | 'dark';

export const THEME_OPTIONS: { value: StudioTheme; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System theme' },
];

const EVENT = 'motvin-studio:theme';

function resolve(theme: StudioTheme): ResolvedTheme {
  if (theme === 'system') return typeof matchMedia !== 'undefined' && matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
  return theme;
}

function subscribe(onChange: () => void) {
  const media = matchMedia(DARK_QUERY);
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onChange);
  media.addEventListener('change', onChange);
  const off = onSettingsSynced(onChange); // (chosen on another computer)
  return () => {
    off();
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onChange);
    media.removeEventListener('change', onChange);
  };
}

/** The chosen theme and what it looks like right now ('system' follows the computer). */
export function useStudioTheme(): { theme: StudioTheme; resolved: ResolvedTheme; setTheme: (theme: StudioTheme) => void } {
  const theme = useSyncExternalStore(
    subscribe,
    () => readSettings().theme,
    () => 'dark' as StudioTheme,
  );
  const resolved = useSyncExternalStore(
    subscribe,
    () => resolve(readSettings().theme),
    () => 'dark' as ResolvedTheme,
  );
  return { theme, resolved, setTheme };
}

export function setTheme(theme: StudioTheme) {
  writeSettings({ theme });
  window.dispatchEvent(new Event(EVENT));
}

/** Keeps html[data-studio-theme] in step with the setting while a Studio page is open. */
export function useApplyStudioTheme() {
  const { resolved } = useStudioTheme();
  useEffect(() => {
    document.documentElement.dataset.studioTheme = resolved;
  }, [resolved]);
}

/** The colour `currentColor` icons are drawn in on screen, so they show on dark tiles too. */
export function iconInk(resolved: ResolvedTheme): string {
  return resolved === 'dark' ? '#ececee' : '#0b0c0e';
}

/** Is this colour light, so dark lines show on it? */
export const lightColour = (hex: string) => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.replace(/./g, (c) => c + c) : h.slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return false;
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
};
