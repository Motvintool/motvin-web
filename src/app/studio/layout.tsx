import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { InlineScript } from '@/components/shared/InlineScript';
import { StudioThemeSync } from '@/components/studio-home/StudioThemeSync';
import { SHOWN_SCRIPT } from '@/lib/studio/shown';
import { THEME_SCRIPT } from '@/lib/studio/theme-script';
import '@/styles/theme.css';
import '@/styles/studio-theme.css';
import '@/styles/icon-studio.css';
import '@/styles/studio-home.css';

/**
 * Motvin Studio (/studio): your files, projects and settings, and the editors
 * that open them. Private to each account, so search engines skip it.
 */
export const metadata: Metadata = {
  title: { default: 'Motvin Studio', template: '%s · Motvin Studio' },
  robots: { index: false, follow: false },
};

export default function StudioLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Sets the Studio's light or dark theme, and how many grey cards to show, before the first paint (full loads); StudioThemeSync keeps the theme after. */}
      <InlineScript html={THEME_SCRIPT + ';' + SHOWN_SCRIPT} />
      <StudioThemeSync />
      {children}
    </>
  );
}
