import type { StudioFrame, StudioPage } from './files';

/**
 * Tells whether a file changed since the last save, without comparing all of it. Every artboard is boiled down to a
 * short mark, once: an edit only makes a new mark for the artboard it's in, so a 100 MB file is as quick as a small one.
 */
const marks = new WeakMap<object, string>();

/** A text as a number (53 bits), the same for the same text. */
function sum(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length}.${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** (Artboards are never changed in place: a changed one is a new object, with a mark of its own.) */
function markOf(f: StudioFrame): string {
  let m = marks.get(f);
  if (m === undefined) {
    const { source, ...rest } = f;
    marks.set(f, (m = `${JSON.stringify(rest)} ${sum(source)}`));
  }
  return m;
}

/** A page in the key: its artboards as marks. */
const marked = (p: StudioPage) => ({ ...p, frames: p.frames.map(markOf) });
type Marked = ReturnType<typeof marked>;

/** What a file holds, to tell whether it changed. Which page is open doesn't count, nor whether another one came down from Drive yet. */
export const saveKey = (fileName: string, frames: StudioFrame[], pages: StudioPage[], pageId: string): string =>
  JSON.stringify([fileName, pages.map((p) => marked(p.id === pageId ? { ...p, frames } : p))]);

export const nameInKey = (key: string): string => (JSON.parse(key) as [string])[0];
export const renamedKey = (key: string, name: string): string => JSON.stringify([name, ...(JSON.parse(key) as unknown[]).slice(1)]);

/** The key once pages came down from Drive: `down` gives a page with its artboards, or the same one when it didn't come. */
export function keyWithDown(key: string, down: (p: StudioPage) => StudioPage): string {
  const [name, list] = JSON.parse(key) as [string, Marked[]];
  return JSON.stringify([
    name,
    list.map((p) => {
      const page = p as unknown as StudioPage;
      const came = down(page);
      return came === page ? p : marked(came);
    }),
  ]);
}
