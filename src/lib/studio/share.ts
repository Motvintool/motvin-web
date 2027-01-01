/**
 * Links into Motvin Studio (its own app, motvin-studio, at motvin.com/studio). A link carries the whole icon in the
 * address (`/icons/studio?value=…&name=…`), so it opens the same icon anywhere with no storage and no request.
 * next.config.ts sends that address on to Studio's `/studio/open`. What a link holds is read back in motvin-studio's
 * src/lib/studio/share.ts: keep the two in step.
 */

const STUDIO_PATH = '/icons/studio';

/** UTF-8 safe, URL-safe base64. */
function encodeValue(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** "Arrow Right" → "arrow-right". */
function slugName(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'icon'
  );
}

export function studioHref(svg: string, name: string, tool?: 'logo'): string {
  // A logo or illustration opens on a free canvas (Logo mode); an icon on its pixel grid.
  const params = new URLSearchParams({ value: encodeValue(svg), name: slugName(name), ...(tool ? { tool } : {}) });
  return `${STUDIO_PATH}?${params.toString()}`;
}

/** Longest link the Studio button puts the drawing in; servers refuse much longer addresses (HTTP 431). */
const MAX_LINK = 6000;
const HANDOFF = 'motvin-studio-handoff:';

/**
 * The Studio button's link. A small drawing travels in the address like a shared link; a big one (an illustration
 * can be hundreds of KB) is handed over through this site's storage, so the address stays short: `?key=…`.
 * Call it on click, since it may write to storage.
 */
export function studioOpenHref(svg: string, name: string, tool?: 'logo'): string {
  const href = studioHref(svg, name, tool);
  if (href.length <= MAX_LINK) return href;
  try {
    // Leftovers from links never opened go first.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(HANDOFF)) localStorage.removeItem(k);
    }
    const key = Math.random().toString(36).slice(2, 10);
    localStorage.setItem(HANDOFF + key, svg);
    const params = new URLSearchParams({ key, name: slugName(name), ...(tool ? { tool } : {}) });
    return `${STUDIO_PATH}?${params.toString()}`;
  } catch {
    return href;
  }
}
