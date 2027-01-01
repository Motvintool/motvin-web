/**
 * Letters to glyphs: a font's OpenType features (ligatures, fractions, old-style numbers, stylistic sets…) and its kerning,
 * as Figma applies them. opentype.js reads the tables; this puts them to work.
 */
import type { Font, Glyph } from 'opentype.js';
import { capitalSpacing, kerning, variedGlyph } from './fontTables';

/** One glyph of a shaped text: the letters it stands for (from `at`, `len` of them) and how far the next one is, in font units. */
export type Shaped = { glyph: Glyph; at: number; len: number; advance: number };

type Coverage = unknown;
type Lookup = { lookupType: number; subtables: Sub[] };
type Sub = {
  substFormat: number;
  lookupType?: number;
  extension?: Sub;
  coverage: Coverage;
  deltaGlyphId?: number;
  substitute?: number[];
  sequences?: number[][];
  alternateSets?: number[][];
  ligatureSets?: { ligGlyph: number; components: number[] }[][];
  ruleSets?: (Rule[] | undefined)[];
  classSets?: (Rule[] | undefined)[];
  classDef?: unknown;
  coverages?: Coverage[];
  chainRuleSets?: (Rule[] | undefined)[];
  chainClassSet?: (Rule[] | undefined)[];
  backtrackClassDef?: unknown;
  inputClassDef?: unknown;
  lookaheadClassDef?: unknown;
  backtrackCoverage?: Coverage[];
  inputCoverage?: Coverage[];
  lookaheadCoverage?: Coverage[];
  lookupRecords?: Record2[];
  substitutes?: number[];
};
type Record2 = { sequenceIndex: number; lookupListIndex: number };
type Rule = { input?: number[]; classes?: number[]; backtrack?: number[]; lookahead?: number[]; lookupRecords: Record2[] };
type LangSys = { reqFeatureIndex: number; featureIndexes: number[] };
type Gsub = {
  scripts: { tag: string; script: { defaultLangSys?: LangSys; langSysRecords: { langSys: LangSys }[] } }[];
  features: { tag: string; feature: { lookupListIndexes: number[] } }[];
  lookups: Lookup[];
};
type Finder = { getCoverageIndex(c: Coverage, g: number): number; getGlyphClass(c: unknown, g: number): number };

const gsubOf = (font: Font) => (font.tables as { gsub?: Gsub }).gsub;
const finder = (font: Font) => (font as unknown as { substitution: Finder }).substitution;

/** What every text gets unless it's turned off, as browsers and Figma do. */
const ALWAYS = ['ccmp', 'locl', 'rlig'];
const USUAL = ['liga', 'clig', 'calt'];

/** Settings as written in the file: `onum,ss01,-calt` (a minus turns off one that's usually on), by tag. */
export const readFeatures = (note: string | undefined): Map<string, boolean> =>
  new Map(
    (note ?? '')
      .split(',')
      .filter((x) => /^-?[A-Za-z0-9]{4}$/.test(x))
      .map((x) => (x[0] === '-' ? [x.slice(1), false] : [x, true])),
  );
export const writeFeatures = (set: Map<string, boolean>): string | undefined =>
  [...set]
    .map(([k, on]) => (on ? k : `-${k}`))
    .sort()
    .join(',') || undefined;

/** Turns features on or off: `null` puts one back to how it usually is. */
export function withFeatures(note: string | undefined, change: Record<string, boolean | null>): string | undefined {
  const set = readFeatures(note);
  for (const [k, on] of Object.entries(change)) {
    if (on === null || on === USUAL.includes(k)) set.delete(k);
    else set.set(k, on);
  }
  return writeFeatures(set);
}

/** True when a feature is on: as set, else as it usually is. */
export const featureOn = (note: string | undefined, tag: string): boolean => readFeatures(note).get(tag) ?? USUAL.includes(tag);

/** The features a font has. */
const having = new WeakMap<Font, Set<string>>();
export function fontFeatures(font: Font): Set<string> {
  let set = having.get(font);
  if (!set) {
    set = new Set((gsubOf(font)?.features ?? []).map((f) => f.tag));
    if (capitalSpacing(font)) set.add('cpsp');
    having.set(font, set);
  }
  return set;
}

const scriptOf = (text: string) => (/\p{Script=Cyrillic}/u.test(text) ? 'cyrl' : /\p{Script=Greek}/u.test(text) ? 'grek' : 'latn');

/** The lookups the features in `on` ask for, in the font's own order. */
function lookupsFor(gsub: Gsub, script: string, on: Set<string>): number[] {
  const s = gsub.scripts.find((x) => x.tag === script) ?? gsub.scripts.find((x) => x.tag === 'DFLT') ?? gsub.scripts.find((x) => x.tag === 'latn');
  const lang = s?.script.defaultLangSys ?? s?.script.langSysRecords[0]?.langSys;
  const list = lang ? lang.featureIndexes.map((i) => gsub.features[i]).filter(Boolean) : gsub.features;
  // A feature the script doesn't list but the font has (some fonts leave stylistic sets out) works all the same.
  const listed = new Set(list.map((f) => f.tag));
  const more = gsub.features.filter((f) => !listed.has(f.tag));
  const out = new Set<number>();
  for (const f of [...list, ...more]) if (on.has(f.tag)) for (const i of f.feature.lookupListIndexes) out.add(i);
  return [...out].sort((a, b) => a - b);
}

type Item = { g: number; at: number; len: number };

/** Tries a lookup on the glyph at `i`. Gives where to go on from, or -1 when it doesn't apply there. */
function applyAt(font: Font, gsub: Gsub, lookup: Lookup | undefined, buf: Item[], i: number, depth: number): number {
  if (!lookup || depth > 8 || !buf[i]) return -1;
  const find = finder(font);
  const covered = (c: Coverage, k: number) => !!buf[k] && find.getCoverageIndex(c, buf[k].g) >= 0;
  /** Runs a matched rule's own lookups; the glyphs after it move as it adds or joins some. */
  const run = (records: Record2[], length: number) => {
    let end = i + length;
    for (const r of records) {
      const before = buf.length;
      if (i + r.sequenceIndex < end) applyAt(font, gsub, gsub.lookups[r.lookupListIndex], buf, i + r.sequenceIndex, depth + 1);
      end += buf.length - before;
    }
    return Math.max(i + 1, end);
  };
  const rules = (sets: (Rule[] | undefined)[] | undefined, set: number, same: (want: number, k: number, part: 'b' | 'i' | 'l') => boolean) => {
    for (const rule of sets?.[set] ?? []) {
      const input = rule.input ?? rule.classes ?? [];
      const [back, ahead] = [rule.backtrack ?? [], rule.lookahead ?? []];
      if (
        input.every((w, k) => same(w, i + 1 + k, 'i')) &&
        back.every((w, k) => same(w, i - 1 - k, 'b')) &&
        ahead.every((w, k) => same(w, i + 1 + input.length + k, 'l'))
      )
        return run(rule.lookupRecords, input.length + 1);
    }
    return -1;
  };
  for (const outer of lookup.subtables) {
    const sub = lookup.lookupType === 7 ? outer.extension : outer;
    const type = lookup.lookupType === 7 ? outer.lookupType! : lookup.lookupType;
    if (!sub) continue;
    const g = buf[i].g;
    if ((type === 5 || type === 6) && sub.substFormat === 3) {
      const input = (type === 5 ? sub.coverages : sub.inputCoverage) ?? [];
      const ok =
        input.length > 0 &&
        input.every((c, k) => covered(c, i + k)) &&
        (sub.backtrackCoverage ?? []).every((c, k) => covered(c, i - 1 - k)) &&
        (sub.lookaheadCoverage ?? []).every((c, k) => covered(c, i + input.length + k));
      if (ok) return run(sub.lookupRecords ?? [], input.length);
      continue;
    }
    const c = find.getCoverageIndex(sub.coverage, g);
    if (c < 0) continue;
    if (type === 1) {
      buf[i].g = sub.substFormat === 1 ? (g + sub.deltaGlyphId!) & 0xffff : (sub.substitute![c] ?? g);
      return i + 1;
    }
    if (type === 2) {
      const seq = sub.sequences?.[c] ?? [];
      if (!seq.length) continue;
      buf.splice(i, 1, ...seq.map((x) => ({ ...buf[i], g: x })));
      return i + seq.length;
    }
    if (type === 3) {
      const alt = sub.alternateSets?.[c]?.[0];
      if (alt === undefined) continue;
      buf[i].g = alt;
      return i + 1;
    }
    if (type === 4) {
      const lig = sub.ligatureSets?.[c]?.find((l) => l.components.every((x, k) => buf[i + 1 + k]?.g === x));
      if (!lig) continue;
      const last = buf[i + lig.components.length];
      buf.splice(i, lig.components.length + 1, { g: lig.ligGlyph, at: buf[i].at, len: last.at + last.len - buf[i].at });
      return i + 1;
    }
    if (type === 5 || type === 6) {
      const plain = sub.substFormat === 1;
      const classAt = (def: unknown, k: number) => find.getGlyphClass(def, buf[k].g);
      const input = type === 5 ? sub.classDef : sub.inputClassDef;
      const next = plain
        ? rules(type === 5 ? sub.ruleSets : sub.chainRuleSets, c, (w, k) => buf[k]?.g === w)
        : rules(
            type === 5 ? sub.classSets : sub.chainClassSet,
            classAt(input, i),
            (w, k, part) => !!buf[k] && classAt(part === 'i' ? input : part === 'b' ? sub.backtrackClassDef : sub.lookaheadClassDef, k) === w,
          );
      if (next >= 0) return next;
      continue;
    }
    if (type === 8) {
      if ((sub.backtrackCoverage ?? []).every((x, k) => covered(x, i - 1 - k)) && (sub.lookaheadCoverage ?? []).every((x, k) => covered(x, i + 1 + k))) {
        buf[i].g = sub.substitutes?.[c] ?? g;
        return i + 1;
      }
    }
  }
  return -1;
}

export type ShapeOptions = { features?: string; liga?: boolean; kern?: boolean; axes?: string; /** Small capitals from the font's own. */ smallCaps?: boolean };

/** Scripts whose letters join or run right to left: opentype.js has its own way with those. */
const JOINED = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const kept = new WeakMap<Font, Map<string, Shaped[]>>();

/** A stretch of letters as glyphs, with the font's features and kerning. */
export function shape(font: Font, text: string, o: ShapeOptions): Shaped[] {
  let map = kept.get(font);
  if (!map) kept.set(font, (map = new Map()));
  const key = `${o.features ?? ''}|${o.liga === false ? 0 : 1}${o.kern === false ? 0 : 1}${o.smallCaps ? 1 : 0}|${o.axes ?? ''}|${text}`;
  const had = map.get(key);
  if (had) return had;
  const want = readFeatures(o.features);
  let buf: Item[] = [];
  if (JOINED.test(text)) {
    const glyphs = font.stringToGlyphs(text);
    // Which letters each one stands for isn't known: they share the line evenly.
    buf = glyphs.map((g, i) => ({ g: g.index, at: Math.floor((i * text.length) / glyphs.length), len: 1 }));
  } else {
    let at = 0;
    for (const ch of text) {
      buf.push({ g: font.charToGlyphIndex(ch), at, len: ch.length });
      at += ch.length;
    }
    const gsub = gsubOf(font);
    if (gsub) {
      const on = new Set([...ALWAYS, ...USUAL]);
      if (o.liga === false) for (const k of ['liga', 'clig']) on.delete(k);
      if (o.smallCaps) on.add('smcp');
      for (const [k, yes] of want) if (yes) on.add(k);
      for (const [k, yes] of want) if (!yes) on.delete(k);
      try {
        for (const id of lookupsFor(gsub, scriptOf(text), on)) {
          const lookup = gsub.lookups[id];
          const back = lookup?.lookupType === 8 || (lookup?.lookupType === 7 && lookup.subtables[0]?.lookupType === 8);
          if (back) for (let i = buf.length - 1; i >= 0; i--) applyAt(font, gsub, lookup, buf, i, 0);
          else for (let i = 0; i < buf.length;) i = Math.max(i + 1, applyAt(font, gsub, lookup, buf, i, 0));
        }
      } catch {
        // A table the reader got wrong: the letters stay as far as they came.
      }
    }
  }
  const caps = want.get('cpsp') ? capitalSpacing(font) : null;
  const out = buf.map((b, i): Shaped => {
    const glyph = font.glyphs.get(b.g) ?? font.glyphs.get(0);
    const own = variedGlyph(font, b.g, o.axes)?.advance ?? glyph.advanceWidth ?? 0;
    const pair = o.kern !== false && buf[i + 1] ? kerning(font, b.g, buf[i + 1].g) : 0;
    return { glyph, at: b.at, len: b.len, advance: own + pair + (caps ? caps(b.g) : 0) };
  });
  if (map.size > 3000) map.clear();
  map.set(key, out);
  return out;
}
