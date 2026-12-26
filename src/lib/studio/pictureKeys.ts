import { SAFE_IMAGE_HREF } from './svgDoc';

/**
 * Big pictures stood in for by short keys while a drag works on the file. A photo's data is megabytes, and the steps
 * a drag runs on every frame (names, boolean results, variables, picture boxes) read the whole text many times: with
 * a photo in the file, dragging anything lagged. No step reads a picture's data, so each step gets a short key in its
 * place (still a valid picture link, so nothing drops it) and the data is put back at the end.
 */

const HEAD = 'data:image/';
const KEY = 'MvsPic';
/** Pictures smaller than this are left as they are (they cost nothing to read). */
const BIG = 4096;
const byKey = new Map<string, string>();
const byPrint = new Map<string, string[]>();
let made = 0;

// A quick print of a picture's data (its size and a few spots), so the same picture is found again without hashing
// megabytes; a match is still checked in full.
const print = (d: string) => `${d.length}|${d.slice(0, 40)}|${d.slice(-40)}|${d.charCodeAt(d.length >> 1)}|${d.charCodeAt(d.length >> 2)}`;

function keyFor(data: string, head: string): string | null {
  const p = print(data);
  const known = byPrint.get(p);
  for (const k of known ?? []) if (byKey.get(k) === data) return k;
  // Only a picture that's safe to keep gets a key (one that isn't stays as it is, and is dropped as before).
  if (!SAFE_IMAGE_HREF.test(data)) return null;
  const k = `${head}${KEY}${++made}`;
  byKey.set(k, data);
  byPrint.set(p, [...(known ?? []), k]);
  // Only a few pictures are kept (the ones in the file being dragged in).
  if (byKey.size > 24) {
    const [old, oldData] = byKey.entries().next().value!;
    byKey.delete(old);
    const op = print(oldData);
    const rest = (byPrint.get(op) ?? []).filter((x) => x !== old);
    if (rest.length) byPrint.set(op, rest);
    else byPrint.delete(op);
  }
  return k;
}

/** The file with each big picture's data swapped for a short key. */
export function hidePictures(src: string): string {
  if (src.length < BIG || !src.includes(HEAD)) return src;
  let out = '';
  // `copied`: how far the text is copied out; `from`: where the next picture is looked for.
  let copied = 0;
  for (let i = src.indexOf(HEAD); i >= 0; i = src.indexOf(HEAD, i + HEAD.length)) {
    if (i < copied) continue;
    const comma = src.indexOf(',', i);
    const head = comma < 0 ? '' : src.slice(i, comma + 1);
    // The data ends where its attribute's quote does.
    const q1 = src.indexOf('"', comma);
    const q2 = src.indexOf("'", comma);
    const end = q1 < 0 ? q2 : q2 < 0 ? q1 : Math.min(q1, q2);
    if (!/^data:image\/(png|jpeg|webp|gif);base64,$/.test(head) || end < 0 || end - i < BIG) continue;
    const k = keyFor(src.slice(i, end), head);
    if (!k) continue;
    out += src.slice(copied, i) + k;
    copied = end;
  }
  return copied ? out + src.slice(copied) : src;
}

/** The file with every key put back as its picture's data. */
export function showPictures(src: string): string {
  if (!src.includes(KEY)) return src;
  return src.replace(/data:image\/(?:png|jpeg|webp|gif);base64,MvsPic\d+(?![A-Za-z0-9+/=])/g, (k) => byKey.get(k) ?? k);
}
