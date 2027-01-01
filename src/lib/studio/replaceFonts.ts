import { setAttrsOn } from './edit';
import { attr, parseSvg } from './svgDoc';
import { TEXT_STYLE_ATTR } from './styles';
import { DRAWN_ATTR, mastersOf, refreshSymbols, type Masters } from './symbols';
import { loadTextFonts, ownFontsIn, setText, textFontNow, textOf, type LogoText } from './text';
import { varAttr } from './variables';

/** Fonts to replace: the id a text has, to the id it gets. */
export type FontSwaps = Record<string, string>;

const swap = (id: string, swaps: FontSwaps) => (Object.hasOwn(swaps, id) ? swaps[id] : id);
const uses = (t: LogoText, swaps: FontSwaps) => [t.font, ...(t.runs ?? []).map((r) => r.font)].some((f) => !!f && Object.hasOwn(swaps, f));
const swapped = (t: LogoText, swaps: FontSwaps): LogoText => ({
  ...t,
  font: swap(t.font, swaps),
  runs: t.runs?.map((r) => (r.font ? { ...r, font: swap(r.font, swaps) } : r)),
});

/** Every text in these artboards using a font that's being replaced. */
function textsUsing(source: string, swaps: FontSwaps) {
  if (!ownFontsIn(source).some((id) => Object.hasOwn(swaps, id))) return [];
  return parseSvg(source).nodes.flatMap((n) => {
    const t = textOf(n);
    return t && uses(t, swaps) ? [{ id: n.id, t, copy: attr(n, DRAWN_ATTR) !== undefined }] : [];
  });
}

/** Loads every font the changed texts will need. A new font that can't load stops it here, before anything changes. */
export async function loadSwaps(sources: string[], swaps: FontSwaps): Promise<void> {
  await Promise.all([...new Set(Object.values(swaps))].map((font) => loadTextFonts({ font })));
  // (A text can also use another missing font: that one stays as it is.)
  await Promise.all(sources.flatMap((s) => textsUsing(s, swaps)).map(({ t }) => loadTextFonts(swapped(t, swaps)).catch(() => null)));
}

/**
 * One artboard: each text using a replaced font is redrawn in the new one, in single letters
 * too; size, colour and place stay. The fonts must be loaded (`loadSwaps`).
 * `copies`: also texts drawn by an instance. They follow their main, so it's asked only for the ones left after that.
 * `keepLink`: whether a text stays linked to its text style (the style is getting the new font as well).
 */
function replaceIn(source: string, swaps: FontSwaps, { copies, keepLink }: { copies: boolean; keepLink: (styleId: string) => boolean }): string {
  let out = source;
  // Last first, so earlier texts keep their place in the markup.
  for (const { id, t, copy } of textsUsing(source, swaps).reverse()) {
    if (copy && !copies) continue;
    const next = swapped(t, swaps);
    const font = textFontNow(next);
    if (!font) continue;
    out = setText(out, id, font, next);
    // A variable (or a library's style) naming the old font would bring it back.
    const style = attr(parseSvg(out).nodes[id], TEXT_STYLE_ATTR);
    const drop = [
      ...(t.font === next.font ? [] : ['font-family', 'font-style', 'font-weight'].map(varAttr)),
      ...(style && !keepLink(style) ? [TEXT_STYLE_ATTR] : []),
    ];
    const has = drop.filter((k) => attr(parseSvg(out).nodes[id], k) !== undefined);
    if (has.length) out = setAttrsOn(out, [id], Object.fromEntries(has.map((k) => [k, null])));
  }
  return out;
}

/**
 * Figma's Replace fonts: every text of the file (all its artboards, on every page). Instances follow their mains first,
 * so they stay plain copies; what still has an old font (changed by hand, or a library's) is replaced on its own.
 */
export function replaceFonts(sources: string[], swaps: FontSwaps, keepLink: (styleId: string) => boolean, libraries: Masters = new Map()): string[] {
  const mains = sources.map((s) => replaceIn(s, swaps, { copies: false, keepLink }));
  const masters: Masters = new Map([...libraries, ...mains.flatMap((s) => [...mastersOf(s)])]);
  return mains.map((s) => replaceIn(s.includes('data-mvs-instance') ? refreshSymbols(s, masters) : s, swaps, { copies: true, keepLink }));
}

/** How many texts still use one of these fonts. */
export const countUsing = (sources: string[], swaps: FontSwaps) => sources.reduce((n, s) => n + textsUsing(s, swaps).length, 0);
