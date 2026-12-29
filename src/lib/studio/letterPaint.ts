import { joinColour, letterBlend, splitColour, withBlend } from './letterColours';
import { applyEdits, appendToRootEdit, attr, gradientRef, parseSvg, removeAttrEdit, setAttrEdit, type SvgDoc, type SvgNode } from './svgDoc';

const BLEND = 'data-mvs-fill-blend';

/**
 * A gradient, picture, pattern or shader for some of a text's letters: `edit` is what gives one to a shape, run with
 * the letters' paint as the text's own fill, which then goes back to what it was. Gives the source with the paint's
 * definition and the paint that points at it. `was`: the letters' paint now, changed in place unless something else
 * shows it too (`shared`: other letters of the same text).
 */
export function letterPaintEdit(
  source: string,
  id: number,
  was: string | null,
  edit: (source: string) => string,
  shared = false,
): { source: string; paint: string } {
  const doc = parseSvg(source);
  const node = doc.nodes[id];
  if (!node) return { source, paint: '' };
  const { hex, alpha } = splitColour(was ?? '#000000');
  const blend = was ? letterBlend(was) : '';
  const ref = gradientRef(hex);
  const own = ref ? doc.nodes.find((n) => attr(n, 'id') === ref) : undefined;
  const shows = (n: SvgNode) => n.attrs.some((a) => a.value.includes(`url(#${ref})`));
  const copy = !!own && (shared || gradientRef(attr(node, 'fill')) === ref || doc.nodes.some((n) => n !== node && shows(n)));
  if (copy && ref!.startsWith('mvs-fills-')) {
    // A stack of fills: its rows are changed one by one, so these letters get their own stack first.
    const taken = new Set(doc.nodes.map((n) => attr(n, 'id')));
    let k = 1;
    while (taken.has(`mvs-fills-${k}`)) k++;
    const markup = source.slice(own.start, own.end).replace(`id="${ref}"`, `id="mvs-fills-${k}"`);
    const added = appendToRootEdit(doc, `<defs>${markup}</defs>`);
    if (added) return letterPaintEdit(applyEdits(source, [added]), id, was!.replace(`#${ref})`, `#mvs-fills-${k})`), edit);
  }
  // (Seen as another shape's too, a paint is copied before it's changed: this one is there only for that.)
  const other = copy ? appendToRootEdit(doc, `<path data-mvs-stand="1" d="M0 0" fill="url(#${ref})" />`) : null;
  // The letters' own notes name the paint as well: out of the way, or it would look shared.
  const notes = node.attrs.filter((a) => a.value.includes('url(#') && a.name.startsWith('data-mvs-'));
  const LOOK = ['fill', 'fill-opacity', BLEND, 'data-mvs-fill-var', 'data-mvs-fill-style'];
  const before = LOOK.map((k) => attr(node, k));
  const put = (src: string, look: (string | undefined)[]) => {
    for (const [i, k] of LOOK.entries()) {
      const n = parseSvg(src).nodes[id];
      const e = look[i] === undefined ? removeAttrEdit(src, n, k) : setAttrEdit(n, k, look[i]);
      if (e) src = applyEdits(src, [e]);
    }
    return src;
  };
  let out = applyEdits(source, [...notes.map((a) => setAttrEdit(node, a.name, '')), ...(other ? [other] : [])]);
  out = edit(put(out, [hex, alpha < 1 ? String(alpha) : undefined, blend || undefined]));
  const now = parseSvg(out);
  const made = now.nodes[id];
  const stand = now.nodes.find((n) => attr(n, 'data-mvs-stand') !== undefined);
  const paint = withBlend(joinColour(attr(made, 'fill') ?? '', Number(attr(made, 'fill-opacity') ?? 1)), attr(made, BLEND) ?? '');
  out = applyEdits(out, [...notes.map((a) => setAttrEdit(made, a.name, a.value)), ...(stand ? [{ start: stand.start, end: stand.end, text: '' }] : [])]);
  return { source: put(out, before), paint };
}

/** A stand-in for a shape filled with some letters' paint, for whatever reads a shape's fill. */
export const asFill = (paint: string): SvgNode =>
  ({ tag: 'path', parent: -1, attrs: [{ name: 'fill', value: paint, start: 0, end: 0 }], children: [] }) as unknown as SvgNode;

/** The definitions a paint needs (its gradient or pattern, and what those use), as markup. */
export function defsOf(doc: SvgDoc, paint: string, skip: (id: string) => boolean = () => false): string {
  const seen = new Set<string>();
  let out = '';
  const add = (text: string) => {
    for (const m of text.matchAll(/url\(#([\w-]+)\)/g)) {
      if (seen.has(m[1]) || skip(m[1])) continue;
      seen.add(m[1]);
      const n = doc.nodes.find((x) => attr(x, 'id') === m[1]);
      if (!n) continue;
      const markup = doc.source.slice(n.start, n.end);
      add(markup);
      out += markup;
    }
  };
  add(paint);
  return out;
}

/** A source with the definitions a paint needs brought in from another version of it. */
export function bringPaint(source: string, paint: string, from: string): string {
  const doc = parseSvg(source);
  const have = new Set(doc.nodes.map((n) => attr(n, 'id')).filter(Boolean));
  const defs = defsOf(parseSvg(from), paint, (id) => have.has(id));
  const edit = defs ? appendToRootEdit(doc, `<defs>${defs}</defs>`) : null;
  return edit ? applyEdits(source, [edit]) : source;
}

/** What a paint looks like on a box, as a picture for a little square. */
export function paintPicture(doc: SvgDoc, paint: string, box: readonly [number, number, number, number]): string {
  const [x, y, w, h] = [box[0], box[1], Math.max(box[2] - box[0], 0.01), Math.max(box[3] - box[1], 0.01)];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" color="#888"><defs>${defsOf(doc, paint)}</defs><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${paint}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / cover`;
}
