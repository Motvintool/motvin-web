/** Figma's text shortcuts, the same while typing and with a text picked. */
import { fontsByIds, knownFont, parseWebFont, webFontId } from './fonts';
import { readStyle } from './fontNames';
import { fontNow, lineMetrics, listFonts, LOGO_FONTS, ownFont, type LogoText, type TextList } from './text';

export type TextKey = { font: 'bold' | 'italic' | 'heavier' | 'lighter' } | { list: TextList } | { change: (t: LogoText) => Partial<LogoText> };

type Keys = Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'code'>;

/** The line height in use, % of the size: what Auto comes to, so a step starts from there. */
/** The line height in force: the set percentage, or what Auto comes to for the font. */
export const leadingNow = (t: LogoText) => {
  const font = t.autoLead ? fontNow(t.font) : null;
  return font ? Math.round((lineMetrics(font, t).lh / t.size) * 100) : t.leading;
};

/** What a key press does to text (`t` holds the settings of the letters it's for), or null. */
export function textKey(e: Keys): TextKey | null {
  const mod = e.metaKey || e.ctrlKey;
  const change = (fn: (t: LogoText) => Partial<LogoText>): TextKey => ({ change: fn });
  if (mod && !e.altKey && !e.shiftKey) {
    if (e.code === 'KeyB') return { font: 'bold' };
    if (e.code === 'KeyI') return { font: 'italic' };
    if (e.code === 'KeyU') return change((t) => ({ decoration: t.decoration === 'underline' ? 'none' : 'underline' }));
  }
  if (mod && e.shiftKey && !e.altKey) {
    if (e.code === 'KeyX') return change((t) => ({ decoration: t.decoration === 'strike' ? 'none' : 'strike' }));
    if (e.code === 'Digit8') return { list: 'bullet' };
    if (e.code === 'Digit7') return { list: 'number' };
    if (e.code === 'Period') return change((t) => ({ size: Math.round(t.size) + 1 }));
    if (e.code === 'Comma') return change((t) => ({ size: Math.max(1, Math.round(t.size) - 1) }));
  }
  if (mod && e.altKey && !e.shiftKey) {
    if (e.code === 'Period') return { font: 'heavier' };
    if (e.code === 'Comma') return { font: 'lighter' };
    const align = ({ KeyL: 'left', KeyT: 'center', KeyR: 'right', KeyJ: 'justify' } as const)[e.code as 'KeyL'];
    if (align) return change(() => ({ align }));
  }
  if (!mod && e.altKey && (e.code === 'Period' || e.code === 'Comma')) {
    const by = e.code === 'Period' ? 1 : -1;
    return e.shiftKey
      ? change((t) => ({ leading: Math.max(1, leadingNow(t) + by), autoLead: false }))
      : change((t) => ({ spacing: Math.round((t.spacing + by) * 100) / 100 }));
  }
  return null;
}

/** The same family's bold (or italic), or back from it, or its next weight; null when the family has none. */
export async function turnFont(id: string, how: 'bold' | 'italic' | 'heavier' | 'lighter'): Promise<string | null> {
  const web = parseWebFont(id);
  if (web) {
    const f = knownFont(web.id) ?? (await fontsByIds([web.id]).catch(() => []))[0];
    if (!f) return null;
    if (how === 'italic') {
      const style = web.style === 'italic' ? 'normal' : 'italic';
      return f.styles.includes(style) ? webFontId(f, web.weight, style) : null;
    }
    if (how !== 'bold') {
      const steps = f.weights.filter((w) => (how === 'heavier' ? w > web.weight : w < web.weight));
      return steps.length ? webFontId(f, how === 'heavier' ? Math.min(...steps) : Math.max(...steps), web.style) : null;
    }
    const weight = web.weight >= 700 ? 400 : 700;
    return f.weights.includes(weight) ? webFontId(f, weight, web.style) : null;
  }
  const mine = ownFont(id);
  if (mine?.family) {
    const styles = (await listFonts()).filter((f) => f.own && f.family === mine.family).map((f) => ({ id: f.id, ...readStyle(f.style ?? '') }));
    const now = readStyle(mine.style ?? '');
    const weight = now.weight ?? 400;
    const of = (w: number, italic: boolean) => styles.find((f) => (f.weight ?? 400) === w && f.italic === italic)?.id ?? null;
    if (how === 'italic') return of(weight, !now.italic);
    if (how === 'bold') {
      // (A family without a Bold has a Heavy or a Semibold for it.)
      const [want, bold] = weight >= 600 ? [400, false] : [700, true];
      const near = styles.filter((f) => f.italic === now.italic && (f.weight ?? 400) >= 600 === bold);
      return near.sort((a, b) => Math.abs((a.weight ?? 400) - want) - Math.abs((b.weight ?? 400) - want))[0]?.id ?? null;
    }
    const steps = styles.flatMap((f) =>
      f.italic === now.italic && f.weight !== null && (how === 'heavier' ? f.weight > weight : f.weight < weight) ? [f.weight] : [],
    );
    return steps.length ? of(how === 'heavier' ? Math.min(...steps) : Math.max(...steps), now.italic) : null;
  }
  const label = LOGO_FONTS.find((f) => f.id === id)?.label;
  if (!label) return null;
  const family = label.replace(/ (Bold Italic|Bold|Italic)$/, '');
  const heavy = / Bold/.test(label);
  if (heavy ? how === 'heavier' : how === 'lighter') return null;
  const bold = heavy !== (how !== 'italic');
  const italic = / Italic/.test(label) !== (how === 'italic');
  const want = `${family}${bold ? ' Bold' : ''}${italic ? ' Italic' : ''}`;
  return LOGO_FONTS.find((f) => f.label === want)?.id ?? null;
}
