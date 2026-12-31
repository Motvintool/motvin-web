/** A file's first page: the one it opens on from My files, and the one its picture shows, like Figma's. */
import type { StudioFile, StudioPage } from './files';

type Paged = Pick<StudioFile, 'source' | 'frames' | 'pages' | 'pageId'>;

/** Null: a file of one page, that never had a list of them. (A divider, `---`, isn't a page to open.) */
export function firstPageOf(f: Pick<Paged, 'pages' | 'pageId'>): StudioPage | null {
  const divider = (p: StudioPage) => !p.away && p.id !== f.pageId && p.frames.length === 0 && /^[-–—]{2,}$/.test(p.name.trim());
  return f.pages?.find((p) => !divider(p)) ?? f.pages?.[0] ?? null;
}

/** The file with that page open. As it was when the page isn't in it, or isn't on this computer. */
export function onPage<T extends Paged>(f: T, id: string | undefined): T {
  const to = f.pages?.find((p) => p.id === id);
  if (!to || to.away || id === f.pageId || !f.pages?.some((p) => p.id === f.pageId)) return f;
  // (The open page's artboards are the file's own `frames`; a page nothing was ever drawn on has none.)
  if (!to.frames.length) return f;
  const pages = f.pages.map((p) => (p.id === id ? { ...p, frames: [] } : p.id === f.pageId ? { ...p, frames: f.frames ?? [] } : p));
  return { ...f, frames: to.frames, pages, pageId: id };
}
