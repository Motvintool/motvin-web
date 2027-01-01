'use client';

import { useApplyStudioTheme } from '@/lib/studio/theme';
import '@/lib/studio/startWorker'; // (Here as it's on every Studio page.)

/** Keeps the Studio's light/dark theme on <html> in step with the setting (and the computer, for System). */
export function StudioThemeSync() {
  useApplyStudioTheme();
  return null;
}
