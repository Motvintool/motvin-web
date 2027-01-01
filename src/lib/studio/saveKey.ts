import type { StudioFrame, StudioPage } from './files';

/**
 * Tells whether a file changed since the last save, without comparing all of it. Every artboard is boiled down to a
 * short mark, once: an edit only makes a new mark for the artboard it's in, so a 100 MB file is as quick as a small one.
 */
const marks = new WeakMap<object, string>();

/** A text's fingerprint: its length and two numbers of 53 bits. The same for the same text, and never for another. */
export function printOf(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  let c = 0x2f8a6d13;
  let d = 0x9b05688c;
  for (let i = 0; i < text.length; i++) {
    const x = text.charCodeAt(i);
    a = Math.imul(a ^ x, 2654435761);
    b = Math.imul(b ^ x, 1597334677);
    c = Math.imul(c ^ x, 3432918353) + 0x6d2b79f5;
    d = Math.imul(d ^ x, 461845907) + 0x3c6ef372;
  }
  const mix = (p: number, q: number) => {
    p = Math.imul(p ^ (p >>> 16), 2246822507) ^ Math.imul(q ^ (q >>> 13), 3266489909);
    q = Math.imul(q ^ (q >>> 16), 2246822507) ^ Math.imul(p ^ (p >>> 13), 3266489909);
    return (4294967296 * (2097151 & q) + (p >>> 0)).toString(36);
  };
  return `${text.length.toString(36)}.${mix(a, b)}.${mix(c, d)}`;
}
const prints = new WeakMap<object, string>();
/** An artboard's drawing's fingerprint, worked out once. */
export function printOfFrame(f: { source: string }): string {
  let p = prints.get(f);
  if (p === undefined) prints.set(f, (p = printOf(f.source)));
  return p;
}

/** The fingerprint is known already (it came with the drawing): not worked out again. */
export function notePrint<T extends { source: string }>(f: T, print: string): T {
  prints.set(f, print);
  return f;
}

/** (Artboards are never changed in place: a changed one is a new object, with a mark of its own.) */
function markOf(f: StudioFrame): string {
  let m = marks.get(f);
  if (m === undefined) {
    const { source: _source, ...rest } = f;
    void _source;
    marks.set(f, (m = `${JSON.stringify(rest)} ${printOfFrame(f)}`));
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
