import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/config/share';
import { IconStudio } from '@/components/studio/IconStudio';
import '@/styles/theme.css';
import '@/styles/icon-studio.css';

/**
 * Motvin Icons Studio — /icons/studio?value=…&name=…
 *
 * The icon travels in the address (`value` is the SVG in URL-safe base64), so
 * the page fetches nothing: the library's "Edit in Studio" link and a shared
 * link both open straight from it. Lives beside the library page; next.config.ts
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
  return <IconStudio initialValue={one(params.value)} initialName={one(params.name)} />;
}
