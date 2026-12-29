import type { ReactNode } from 'react';
import type { StudioTool } from '@/lib/studio/files';

/** The solid arrow both pictures share, so it stays clear when small. */
const ARROW = (
  <path
    className="mvs-mode-tool"
    d="M11.2 11.2l3.7 9.6c.2.5.9.5 1.1 0l1.5-3.6 3.6-1.5c.5-.2.5-.9 0-1.1L11.2 11.2Z"
    fill="currentColor"
    stroke="currentColor"
    strokeWidth="1.33"
  />
);

/** Studio's Icon and Logo pictures, on a 24 grid: the editor's mode buttons and the home page's tiles draw these.
 * A square looks bigger than a diamond of the same width, so its frame is drawn a little smaller: they look the same size. */
export const KIND_ICONS: Record<StudioTool, ReactNode> = {
  // An icon's frame with its centre marks, and the arrow working in it.
  icon: (
    <>
      <path d="M19.3 8.2V6.3a2.4 2.4 0 0 0-2.4-2.4H6.3a2.4 2.4 0 0 0-2.4 2.4v10.6a2.4 2.4 0 0 0 2.4 2.4h1.9" />
      <path d="M11.6 3.9v2.2M3.9 11.6h2.2" />
      {ARROW}
    </>
  ),
  // A mark, one diamond in another, and the arrow shaping it.
  logo: (
    <>
      <path d="M20 8.9 13.9 2.8a2.67 2.67 0 0 0-3.8 0l-7.3 7.3a2.67 2.67 0 0 0 0 3.8L8.9 20" />
      <path d="M14.4 8.6 12.95 7.15a1.33 1.33 0 0 0-1.9 0l-3.9 3.9a1.33 1.33 0 0 0 0 1.9L8.6 14.4" />
      {ARROW}
    </>
  ),
};
