'use client';

import { useApplyStudioTheme } from '@/lib/studio/theme';

/** Keeps the Studio's light/dark theme on <html> in step with the setting (and the computer, for System). */
export function StudioThemeSync() {
  useApplyStudioTheme();
  return null;
}
