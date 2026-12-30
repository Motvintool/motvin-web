import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/config/share';
import { InlineScript } from '@/components/shared/InlineScript';
import { StudioLinkRoute } from '@/components/studio-home/routes';
import { StudioThemeSync } from '@/components/studio-home/StudioThemeSync';
import { THEME_SCRIPT } from '@/lib/studio/theme-script';
import '@/styles/theme.css';
import '@/styles/studio-theme.css';
import '@/styles/icon-studio.css';
import '@/styles/studio-home.css';

/**
 * Motvin Icons Studio — /icons/studio?value=…&name=…
 *
 * The icon travels in the address (`value` is the SVG in URL-safe base64): the
 * library's "Edit in Studio" link and a shared link both save it as a new file
 * in My files and open it in the Studio editor (signing in first). Lives beside the library page; next.config.ts
 * rewrites the short address /icons/studio here (and redirects this folder path
 * back to it), like /icons → /motvin-library/icons.
 */

export const metadata: Metadata = pageMetadata(
  'Icons Studio',
  'Open, edit and tidy any Motvin icon: move its points on a grid, edit the SVG, change colours, and copy it as SVG, React, Vue, HTML or CSS.',
  '/icons/studio',
);

export default async function IconStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  // Saves the icon as a new file and opens it in the Studio editor (sign-in first), in Studio's colours and theme.
  return (
    <>
      <InlineScript html={THEME_SCRIPT} />
      <StudioThemeSync />
      <StudioLinkRoute value={one(params.value)} keyId={one(params.key)} fileLink={one(params.file)} name={one(params.name)} tool={one(params.tool) === 'logo' ? 'logo' : null} />
    </>
  );
}
