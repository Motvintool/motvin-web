import { textOf } from './text';
import { parseSvg } from './svgDoc';

/** Figma's Find and replace: the texts of a file that hold some words. */
export type FoundText = { frame: string; frameName: string; id: number; text: string };
export type FindRules = { find: string; replace: string; matchCase: boolean; whole: boolean };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole words by letters and numbers of any language (\b knows only English ones). */
const pattern = (r: FindRules) => new RegExp(r.whole ? `(?<![\\p{L}\\p{N}_])${escape(r.find)}(?![\\p{L}\\p{N}_])` : escape(r.find), r.matchCase ? 'gu' : 'giu');

export function findTexts(frames: { id: string; name: string; source: string }[], r: FindRules): FoundText[] {
  if (!r.find) return [];
  return frames.flatMap((f) => {
    if (!f.source.includes('data-mvs-text')) return [];
    return parseSvg(f.source).shapes.flatMap((n) => {
      const t = textOf(n);
      return t && pattern(r).test(t.text) ? [{ frame: f.id, frameName: f.name, id: n.id, text: t.text }] : [];
    });
  });
}

export const replaceIn = (text: string, r: FindRules): string => (r.find ? text.replace(pattern(r), () => r.replace) : text);
