import type { Font } from 'opentype.js';
import { knownFont, parseWebFont, WEIGHT_NAMES, webFontId } from './fonts';
import { fontNow, isOwnFont, loadTextFonts, LOGO_FONTS, ownFonts, type LogoText } from './text';

/**
 * Fonts by name, for string and number variables (Figma's font family, style and weight): "Inter", "Bold Italic", 600.
 */

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const WEIGHTS: Record<string, number> = {
  ...Object.fromEntries(Object.entries(WEIGHT_NAMES).map(([w, name]) => [plain(name), Number(w)])),
  hairline: 100,
  ultralight: 200,
  normal: 400,
  book: 400,
  roman: 400,
  demibold: 600,
  heavy: 850, // (Avenir's sits between Bold and Black)
  ultrabold: 800,
};

/** A style's name as a weight and a lean: "Medium Italic" → 500, italic. An unknown weight gives none. */
export function readStyle(name: string): { weight: number | null; italic: boolean } {
  const italic = /italic|oblique/i.test(name);
  const rest = plain(name.replace(/italic|oblique/gi, ''));
  return { weight: rest ? (WEIGHTS[rest] ?? null) : italic ? 400 : null, italic };
}

/** A whole font name's weight and lean: "Avenir Heavy Oblique" → 850, italic (400 when it names none). */
export function readFontName(name: string): { weight: number; italic: boolean } {
  const words = name.split(/[\s-]+/);
  // The longest ending that is a style ("Semi Bold Italic"), never the whole name.
  for (let i = Math.max(1, words.length - 3); i < words.length; i++) {
    const { weight, italic } = readStyle(words.slice(i).join(' '));
    if (weight !== null) return { weight, italic };
  }
  return { weight: 400, italic: false };
}

/** A font's file fonts (ours and the person's own) as family, weight and lean. */
const filed = () =>
  [...LOGO_FONTS, ...ownFonts()].map((f) => {
    if (f.family) {
      const style = readStyle(f.style ?? '');
      return { id: f.id, family: plain(f.family), weight: style.weight ?? 400, italic: style.italic };
    }
    const m =
      /^(.*?)[\s-]+((?:thin|hairline|extra ?light|ultra ?light|light|regular|normal|book|medium|semi ?bold|demi ?bold|extra ?bold|ultra ?bold|bold|black|heavy)?\s*(?:italic|oblique)?)$/i.exec(
        f.label,
      );
    const style = m?.[2] ? readStyle(m[2]) : { weight: 400, italic: false };
    return { id: f.id, family: plain(m?.[2] ? m[1] : f.label), weight: style.weight ?? 400, italic: style.italic };
  });

/** The font these names ask for, starting from the one in use; null when nothing fits. */
export function fontNamed(current: string, want: { family?: string; style?: string; weight?: number }): string | null {
  const files = filed();
  const now = files.find((f) => f.id === current);
  const web = parseWebFont(current);
  const style = want.style !== undefined ? readStyle(want.style) : null;
  const weight = want.weight ?? style?.weight ?? web?.weight ?? now?.weight ?? 400;
  const italic = style ? style.italic : web ? web.style === 'italic' : (now?.italic ?? false);
  const near = <T extends { weight: number }>(list: T[]) => [...list].sort((a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight))[0];
  const family = want.family !== undefined ? plain(want.family) : (now?.family ?? null);
  if (want.family !== undefined && !family) return null;
  const same = files.filter((f) => f.family === family);
  if (same.length) return near(same.filter((f) => f.italic === italic))?.id ?? near(same)!.id;
  // A web font: by its name as an id ("Open Sans" → open-sans). What it has is known once the font list has shown it.
  const id =
    want.family !== undefined
      ? want.family
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
      : web?.id;
  if (!id) return null;
  const known = knownFont(id);
  const w = known ? near(known.weights.map((x) => ({ weight: x }))).weight : Math.min(900, Math.max(100, Math.round(weight / 100) * 100));
  const lean = italic && (!known || known.styles.includes('italic')) ? 'italic' : 'normal';
  return webFontId({ id, subset: known?.subset ?? (web && web.id === id ? web.subset : 'latin') }, w, lean);
}

const asked = new Set<string>();
const waiting = new Set<() => void>();

/** Runs `then` each time a font a variable asked for has come (linked texts can be drawn again). */
export function onFontReady(then: () => void): () => void {
  waiting.add(then);
  return () => void waiting.delete(then);
}

/** A text's font if everything it uses is loaded; otherwise asks for it (once) and gives null. */
export function loadedFont(t: Pick<LogoText, 'font' | 'runs'>): Font | null {
  const all = [t.font, ...(t.runs ?? []).map((r) => r.font).filter((f): f is string => !!f)];
  const font = fontNow(t.font);
  if (font && all.every((id) => fontNow(id) || (asked.has(id) && !isOwnFont(id)))) return font; // (a missing own font: left as it is)
  const key = all.find((id) => !fontNow(id))!;
  if (typeof window !== 'undefined' && !asked.has(key)) {
    asked.add(key);
    void loadTextFonts(t)
      .then(() => waiting.forEach((fn) => fn()))
      .catch(() => setTimeout(() => asked.delete(key), 30_000));
  }
  return null;
}
