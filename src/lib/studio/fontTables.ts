/**
 * What opentype.js leaves out of a font file, read straight from its bytes: the names of its stylistic sets, kerning kept in
 * extension tables (many web fonts), and the outlines of a variable font at any point of its axes.
 */
import type { Font } from 'opentype.js';
import { fmt } from './pathData';

const files = new WeakMap<Font, ArrayBuffer>();
/** Keeps a font's file by it (call once, when it's read). */
export const keepFile = (font: Font, data: ArrayBuffer) => void files.set(font, data);

const cached = <T>(make: (font: Font) => T) => {
  const map = new WeakMap<Font, { v: T }>();
  return (font: Font): T => {
    let hit = map.get(font);
    if (!hit) map.set(font, (hit = { v: make(font) }));
    return hit.v;
  };
};

/** A font's tables by tag. None for a packed file (.woff): opentype.js unpacks those itself. */
const tables = cached((font): Map<string, DataView> => {
  const out = new Map<string, DataView>();
  const buf = files.get(font);
  if (!buf || buf.byteLength < 12) return out;
  const v = new DataView(buf);
  const kind = v.getUint32(0);
  if (kind !== 0x00010000 && kind !== 0x4f54544f && kind !== 0x74727565) return out;
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + i * 16;
    if (at + 16 > buf.byteLength) break;
    const tag = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
    const [start, length] = [v.getUint32(at + 8), v.getUint32(at + 12)];
    if (start + length <= buf.byteLength) out.set(tag, new DataView(buf, start, length));
  }
  return out;
});

/** Reads that go past the end of a broken table give up on that part of the font instead of failing the text. */
const safely = <T>(read: () => T, other: T): T => {
  try {
    return read();
  } catch {
    return other;
  }
};

/* ---------------------------------------------------------------- names */

const nameOf = (font: Font, id: number): string | undefined => {
  const n = (font.names as unknown as Record<string, Record<string, string> | undefined>)[String(id)];
  return n ? (n.en ?? Object.values(n)[0]) : undefined;
};

/** The names a font gives its stylistic sets (ss01…) and character variants (cv01…). */
export const featureNames = cached((font): Map<string, string> => {
  const out = new Map<string, string>();
  const v = tables(font).get('GSUB');
  if (!v) return out;
  return safely(() => {
    const list = v.getUint16(6);
    for (let i = 0; i < v.getUint16(list); i++) {
      const at = list + 2 + i * 6;
      const tag = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
      if (!/^(ss|cv)\d\d$/.test(tag) || out.has(tag)) continue;
      const feature = list + v.getUint16(at + 4);
      const params = v.getUint16(feature);
      if (!params) continue;
      // Both kinds start with a format (or version) and then the id of their name.
      const name = nameOf(font, v.getUint16(feature + params + 2));
      if (name) out.set(tag, name);
    }
    return out;
  }, out);
});

/* -------------------------------------------------------------- kerning */

type ClassOf = (glyph: number) => number;

function coverageAt(v: DataView, at: number): Map<number, number> {
  const map = new Map<number, number>();
  const n = v.getUint16(at + 2);
  if (v.getUint16(at) === 1) for (let i = 0; i < n; i++) map.set(v.getUint16(at + 4 + i * 2), i);
  else
    for (let i = 0; i < n; i++) {
      const [a, b, c] = [v.getUint16(at + 4 + i * 6), v.getUint16(at + 6 + i * 6), v.getUint16(at + 8 + i * 6)];
      for (let g = a; g <= b; g++) map.set(g, c + g - a);
    }
  return map;
}

function classesAt(v: DataView, at: number): ClassOf {
  const map = new Map<number, number>();
  if (v.getUint16(at) === 1) {
    const first = v.getUint16(at + 2);
    for (let i = 0; i < v.getUint16(at + 4); i++) map.set(first + i, v.getUint16(at + 6 + i * 2));
  } else
    for (let i = 0; i < v.getUint16(at + 2); i++) {
      const [a, b, c] = [v.getUint16(at + 4 + i * 6), v.getUint16(at + 6 + i * 6), v.getUint16(at + 8 + i * 6)];
      for (let g = a; g <= b; g++) map.set(g, c);
    }
  return (g) => map.get(g) ?? 0;
}

const bits = (n: number) => {
  let c = 0;
  for (let b = n; b; b >>= 1) c += b & 1;
  return c;
};
/** The advance change in a value record (format `f`) at `at`. */
const advanceIn = (v: DataView, at: number, f: number) => (f & 4 ? v.getInt16(at + bits(f & 3) * 2) : 0);

type Adjust = { pairs: ((l: number, r: number) => number | null)[][]; singles: ((g: number) => number | null)[][] };

/** The adjustments of one GPOS feature: between pairs (kern) and to single glyphs (cpsp), whichever tables they sit in. */
const adjustOf = (tag: string) =>
  cached((font): Adjust | null => {
    const v = tables(font).get('GPOS');
    if (!v) return null;
    return safely<Adjust | null>(() => {
      const [features, lookups] = [v.getUint16(6), v.getUint16(8)];
      const used = new Set<number>();
      // The Latin (or default) script's own features, else every feature of that name.
      const scripts = v.getUint16(4);
      let picked: number[] | null = null;
      for (let i = 0; i < v.getUint16(scripts); i++) {
        const at = scripts + 2 + i * 6;
        const name = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
        if (name !== 'latn' && !(name === 'DFLT' && !picked)) continue;
        const script = scripts + v.getUint16(at + 4);
        const lang = v.getUint16(script);
        if (lang) picked = Array.from({ length: v.getUint16(script + lang + 4) }, (_x, k) => v.getUint16(script + lang + 6 + k * 2));
      }
      for (let i = 0; i < v.getUint16(features); i++) {
        const at = features + 2 + i * 6;
        const name = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
        if (name !== tag || (picked && !picked.includes(i))) continue;
        const f = features + v.getUint16(at + 4);
        for (let k = 0; k < v.getUint16(f + 2); k++) used.add(v.getUint16(f + 4 + k * 2));
      }
      const out: Adjust = { pairs: [], singles: [] };
      for (const id of [...used].sort((a, b) => a - b)) {
        const lookup = lookups + v.getUint16(lookups + 2 + id * 2);
        const pairs: Adjust['pairs'][number] = [];
        const singles: Adjust['singles'][number] = [];
        for (let k = 0; k < v.getUint16(lookup + 4); k++) {
          let type = v.getUint16(lookup);
          let s = lookup + v.getUint16(lookup + 6 + k * 2);
          if (type === 9) {
            type = v.getUint16(s + 2);
            s += v.getUint32(s + 4);
          }
          const sub = s;
          const cover = type === 1 || type === 2 ? coverageAt(v, sub + v.getUint16(sub + 2)) : null;
          if (!cover) continue;
          const format = v.getUint16(sub);
          const f1 = v.getUint16(sub + 4);
          if (type === 1) {
            const size = bits(f1) * 2;
            singles.push((g) => {
              const i = cover.get(g);
              return i === undefined ? null : format === 1 ? advanceIn(v, sub + 6, f1) : advanceIn(v, sub + 8 + i * size, f1);
            });
            continue;
          }
          const f2 = v.getUint16(sub + 6);
          const [s1, s2] = [bits(f1) * 2, bits(f2) * 2];
          if (format === 1) {
            pairs.push((l, r) => {
              const i = cover.get(l);
              if (i === undefined) return null;
              const set = sub + v.getUint16(sub + 10 + i * 2);
              const row = 2 + s1 + s2;
              let [lo, hi] = [0, v.getUint16(set) - 1];
              while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                const g = v.getUint16(set + 2 + mid * row);
                if (g === r) return advanceIn(v, set + 4 + mid * row, f1);
                if (g < r) lo = mid + 1;
                else hi = mid - 1;
              }
              return null;
            });
          } else {
            const [c1, c2] = [classesAt(v, sub + v.getUint16(sub + 8)), classesAt(v, sub + v.getUint16(sub + 10))];
            const count2 = v.getUint16(sub + 14);
            pairs.push((l, r) => (cover.has(l) ? advanceIn(v, sub + 16 + (c1(l) * count2 + c2(r)) * (s1 + s2), f1) : null));
          }
        }
        if (pairs.length) out.pairs.push(pairs);
        if (singles.length) out.singles.push(singles);
      }
      return out;
    }, null);
  });

const kernOf = adjustOf('kern');
const capsOf = adjustOf('cpsp');
/** The first table of each lookup that knows the glyphs has the say; the lookups add up. */
const total = <A extends unknown[]>(lists: ((...a: A) => number | null)[][], ...a: A) => {
  let sum = 0;
  for (const list of lists)
    for (const read of list) {
      const v = read(...a);
      if (v !== null) {
        sum += v;
        break;
      }
    }
  return sum;
};

/** The space a font adds (or takes) between two glyphs, in font units. */
export function kerning(font: Font, left: number, right: number): number {
  const own = kernOf(font);
  if (own?.pairs.length) return safely(() => total(own.pairs, left, right), 0);
  return font.getKerningValue(font.glyphs.get(left), font.glyphs.get(right)) || 0;
}

/** Capital spacing: extra room after a glyph set in capitals, or null when the font has none. */
export function capitalSpacing(font: Font): ((glyph: number) => number) | null {
  const own = capsOf(font);
  return own?.singles.length ? (g) => safely(() => total(own.singles, g), 0) : null;
}

/* ------------------------------------------------------- variable fonts */

export type FontAxis = { tag: string; name: string; min: number; max: number; def: number };

/** Where a font starts on its axes, when that isn't where its file does. */
const starts = new WeakMap<Font, Record<string, number>>();
/** A variable font installed on the computer comes as one file for all its styles: this one starts at the style named. */
export function startAtStyle(font: Font, style: string) {
  const v = tables(font).get('fvar');
  const axes = fileAxes(font);
  if (!v || !axes.length) return;
  const plain = (s: string | undefined) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const at = safely<Record<string, number> | null>(() => {
    const first = v.getUint16(4) + axes.length * v.getUint16(10);
    for (let i = 0; i < v.getUint16(12); i++) {
      const p = first + i * v.getUint16(14);
      if (plain(nameOf(font, v.getUint16(p))) === plain(style)) return Object.fromEntries(axes.map((a, k) => [a.tag, v.getInt32(p + 4 + k * 4) / 65536]));
    }
    return null;
  }, null);
  if (at && axes.some((a) => Math.abs(at[a.tag] - a.def) > 0.01)) starts.set(font, at);
}

/** The axes a variable font can be set along (hidden ones left out). Empty for a font with one fixed shape. */
export const fontAxes = cached((font): FontAxis[] => fileAxes(font).map((a) => ({ ...a, def: starts.get(font)?.[a.tag] ?? a.def })));
const fileAxes = cached((font): FontAxis[] => {
  const t = tables(font);
  const v = t.get('fvar');
  if (!v || !t.has('gvar') || !t.has('glyf')) return [];
  return safely(
    () =>
      Array.from({ length: v.getUint16(8) }, (_x, i) => {
        const at = v.getUint16(4) + i * v.getUint16(10);
        const tag = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
        const num = (o: number) => Math.round((v.getInt32(at + o) / 65536) * 100) / 100;
        return { tag, name: nameOf(font, v.getUint16(at + 18)) ?? AXIS_NAMES[tag] ?? tag, min: num(4), def: num(8), max: num(12) };
      }),
    [],
  );
});

export const AXIS_NAMES: Record<string, string> = { wght: 'Weight', wdth: 'Width', opsz: 'Optical size', slnt: 'Slant', ital: 'Italic', GRAD: 'Grade' };

/** `wght:450,opsz:20` as numbers by tag. */
export const readAxes = (note: string | undefined): Record<string, number> =>
  Object.fromEntries(
    (note ?? '')
      .split(',')
      .map((p) => p.split(':'))
      .filter(([k, n]) => k && Number.isFinite(Number(n)) && n !== '')
      .map(([k, n]) => [k, Number(n)]),
  );
export const writeAxes = (axes: Record<string, number>): string | undefined =>
  Object.entries(axes)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, n]) => `${k}:${fmt(n, 2)}`)
    .join(',') || undefined;

/** Where a setting sits along each axis, from -1 to 1 (0 is the font as it comes), through the font's own avar map. */
function normalized(font: Font, note: string | undefined): number[] | null {
  const axes = fileAxes(font);
  const set = { ...starts.get(font), ...readAxes(note) };
  const at = axes.map((a) => {
    const v = Math.max(a.min, Math.min(a.max, set[a.tag] ?? a.def));
    return v < a.def ? (v - a.def) / (a.def - a.min) : v > a.def ? (v - a.def) / (a.max - a.def) : 0;
  });
  if (!at.some((v) => v)) return null;
  const avar = tables(font).get('avar');
  if (!avar) return at;
  return safely(() => {
    let p = 8;
    return at.map((v) => {
      const n = avar.getUint16(p);
      const map = Array.from({ length: n }, (_x, i) => [avar.getInt16(p + 2 + i * 4) / 16384, avar.getInt16(p + 4 + i * 4) / 16384]);
      p += 2 + n * 4;
      const i = map.findIndex(([from]) => from >= v);
      if (i <= 0) return map[i]?.[1] ?? v;
      const [a, b] = [map[i - 1], map[i]];
      return a[1] + ((v - a[0]) / (b[0] - a[0] || 1)) * (b[1] - a[1]);
    });
  }, at);
}

type Pt = { x: number; y: number; on: boolean };
type Part = { glyph: number; x: number; y: number; m: [number, number, number, number] };
type Raw = { points: Pt[]; ends: number[]; parts: Part[]; xMin: number };

function glyphAt(font: Font, id: number): Raw | null {
  const t = tables(font);
  const [glyf, loca, head] = [t.get('glyf'), t.get('loca'), t.get('head')];
  if (!glyf || !loca || !head) return null;
  const long = head.getInt16(50) === 1;
  const off = (i: number) => (long ? loca.getUint32(i * 4) : loca.getUint16(i * 2) * 2);
  const [start, end] = [off(id), off(id + 1)];
  if (end <= start) return { points: [], ends: [], parts: [], xMin: 0 };
  const count = glyf.getInt16(start);
  const raw: Raw = { points: [], ends: [], parts: [], xMin: glyf.getInt16(start + 2) };
  let p = start + 10;
  if (count >= 0) {
    for (let i = 0; i < count; i++, p += 2) raw.ends.push(glyf.getUint16(p));
    p += 2 + glyf.getUint16(p);
    const n = count ? raw.ends[count - 1] + 1 : 0;
    const flags: number[] = [];
    while (flags.length < n) {
      const f = glyf.getUint8(p++);
      flags.push(f);
      if (f & 8) for (let r = glyf.getUint8(p++); r > 0; r--) flags.push(f);
    }
    const read = (short: number, same: number) => {
      let v = 0;
      return flags.map((f) => {
        if (f & short) v += f & same ? glyf.getUint8(p++) : -glyf.getUint8(p++);
        else if (!(f & same)) {
          v += glyf.getInt16(p);
          p += 2;
        }
        return v;
      });
    };
    const xs = read(2, 16);
    const ys = read(4, 32);
    raw.points = xs.map((x, i) => ({ x, y: ys[i], on: !!(flags[i] & 1) }));
    return raw;
  }
  for (let more = true; more;) {
    const f = glyf.getUint16(p);
    const part: Part = { glyph: glyf.getUint16(p + 2), x: 0, y: 0, m: [1, 0, 0, 1] };
    p += 4;
    if (f & 1) {
      if (f & 2) [part.x, part.y] = [glyf.getInt16(p), glyf.getInt16(p + 2)];
      p += 4;
    } else {
      if (f & 2) [part.x, part.y] = [glyf.getInt8(p), glyf.getInt8(p + 1)];
      p += 2;
    }
    const f2 = () => {
      p += 2;
      return glyf.getInt16(p - 2) / 16384;
    };
    if (f & 8) {
      const s = f2();
      part.m = [s, 0, 0, s];
    } else if (f & 64) part.m = [f2(), 0, 0, f2()];
    else if (f & 128) part.m = [f2(), f2(), f2(), f2()];
    raw.parts.push(part);
    more = !!(f & 32);
  }
  return raw;
}

/** How far each point of a glyph moves at a place along the axes (its four phantom points, which hold the advance, too). */
function deltas(font: Font, id: number, at: number[], base: { x: number; y: number }[], ends: number[]): { x: number; y: number }[] {
  const out = base.map(() => ({ x: 0, y: 0 }));
  const v = tables(font).get('gvar');
  if (!v || id >= v.getUint16(12)) return out;
  const axes = v.getUint16(4);
  const shared = v.getUint32(8);
  const long = v.getUint16(14) & 1;
  const off = (i: number) => (long ? v.getUint32(20 + i * 4) : v.getUint16(20 + i * 2) * 2);
  const start = v.getUint32(16) + off(id);
  if (off(id + 1) <= off(id)) return out;
  const n = base.length;
  const points = (p: number): [number[] | null, number] => {
    let count = v.getUint8(p++);
    if (count & 128) count = ((count & 127) << 8) | v.getUint8(p++);
    if (!count) return [null, p];
    const list: number[] = [];
    let last = 0;
    while (list.length < count) {
      const c = v.getUint8(p++);
      for (let k = 0; k <= (c & 127); k++) {
        last += c & 128 ? v.getUint16(p) : v.getUint8(p);
        p += c & 128 ? 2 : 1;
        list.push(last);
      }
    }
    return [list, p];
  };
  const packed = (p: number, count: number): [number[], number] => {
    const list: number[] = [];
    while (list.length < count) {
      const c = v.getUint8(p++);
      for (let k = 0; k <= (c & 63); k++) {
        if (c & 128) list.push(0);
        else if (c & 64) {
          list.push(v.getInt16(p));
          p += 2;
        } else list.push(v.getInt8(p++));
      }
    }
    return [list, p];
  };
  const head = v.getUint16(start);
  let data = start + v.getUint16(start + 2);
  let common: number[] | null = null;
  if (head & 0x8000) [common, data] = points(data);
  let h = start + 4;
  for (let i = 0; i < (head & 0x0fff); i++) {
    const [size, index] = [v.getUint16(h), v.getUint16(h + 2)];
    h += 4;
    const tuple = (p: number) => Array.from({ length: axes }, (_x, k) => v.getInt16(p + k * 2) / 16384);
    let peak: number[];
    if (index & 0x8000) {
      peak = tuple(h);
      h += axes * 2;
    } else peak = tuple(shared + (index & 0x0fff) * axes * 2);
    let [lo, hi] = [peak.map((q) => Math.min(q, 0)), peak.map((q) => Math.max(q, 0))];
    if (index & 0x4000) {
      [lo, hi] = [tuple(h), tuple(h + axes * 2)];
      h += axes * 4;
    }
    let k = 1;
    for (let a = 0; a < axes && k; a++) {
      const [q, x] = [peak[a], at[a] ?? 0];
      if (!q || x === q) continue;
      if (x <= lo[a] || x >= hi[a]) k = 0;
      else k *= x < q ? (x - lo[a]) / (q - lo[a]) : (hi[a] - x) / (hi[a] - q);
    }
    const next = data + size;
    if (k) {
      let p = data;
      let list = common;
      if (index & 0x2000) [list, p] = points(p);
      const count = list?.length ?? n;
      const [dx, p2] = packed(p, count);
      const [dy] = packed(p2, count);
      if (!list) for (let q = 0; q < n; q++) [out[q].x, out[q].y] = [out[q].x + dx[q] * k, out[q].y + dy[q] * k];
      else {
        const own = new Map(list.map((q, j) => [q, j]));
        const part: { x: number; y: number }[] = base.map((_b, q) => (own.has(q) ? { x: dx[own.get(q)!], y: dy[own.get(q)!] } : { x: 0, y: 0 }));
        // Points in between follow the moved ones on either side of them, contour by contour.
        let from = 0;
        for (const end of ends) {
          const moved = Array.from({ length: end - from + 1 }, (_x, q) => from + q).filter((q) => own.has(q));
          if (moved.length)
            for (let j = 0; j < moved.length; j++) {
              const [a, b] = [moved[j], moved[(j + 1) % moved.length]];
              for (let q = a === end ? from : a + 1; q !== b; q = q === end ? from : q + 1) {
                for (const c of ['x', 'y'] as const) {
                  const [l, r, me] = [base[a][c], base[b][c], base[q][c]];
                  const [dl, dr] = [part[a][c], part[b][c]];
                  const low = l <= r;
                  if (l === r) part[q][c] = dl === dr ? dl : 0;
                  else if (me <= Math.min(l, r)) part[q][c] = low ? dl : dr;
                  else if (me >= Math.max(l, r)) part[q][c] = low ? dr : dl;
                  else part[q][c] = dl + ((me - l) / (r - l)) * (dr - dl);
                }
              }
            }
          from = end + 1;
        }
        for (let q = 0; q < n; q++) [out[q].x, out[q].y] = [out[q].x + part[q].x * k, out[q].y + part[q].y * k];
      }
    }
    data = next;
  }
  return out;
}

/** A glyph of a variable font at a place along its axes: its contours and its advance, in font units. */
export type Shape = { contours: Pt[][]; advance: number };

function shapeAt(font: Font, id: number, at: number[], depth = 0): Shape {
  const raw = glyphAt(font, id);
  const g = font.glyphs.get(id);
  const advance = g.advanceWidth ?? 0;
  if (!raw || depth > 6) return { contours: [], advance };
  const left = raw.xMin - ((g as unknown as { leftSideBearing?: number }).leftSideBearing ?? raw.xMin);
  const phantom = [
    { x: left, y: 0 },
    { x: left + advance, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ];
  const base = [...(raw.parts.length ? raw.parts : raw.points).map(({ x, y }) => ({ x, y })), ...phantom];
  const move = deltas(font, id, at, base, raw.parts.length ? [] : raw.ends);
  const n = base.length - 4;
  const x0 = left + move[n].x;
  const wide = left + advance + move[n + 1].x - x0;
  const contours: Pt[][] = [];
  if (raw.parts.length)
    raw.parts.forEach((part, i) => {
      const [dx, dy] = [part.x + move[i].x - x0, part.y + move[i].y];
      const [a, b, c, d] = part.m;
      // (A part's own side bearing doesn't count: it's placed by its outline.)
      const own = shapeAt(font, part.glyph, at, depth + 1);
      for (const k of own.contours) contours.push(k.map((q) => ({ x: a * q.x + c * q.y + dx, y: b * q.x + d * q.y + dy, on: q.on })));
    });
  else {
    let from = 0;
    for (const end of raw.ends) {
      contours.push(raw.points.slice(from, end + 1).map((q, i) => ({ x: q.x + move[from + i].x - x0, y: q.y + move[from + i].y, on: q.on })));
      from = end + 1;
    }
  }
  return { contours, advance: wide };
}

const varied = new WeakMap<Font, Map<string, Shape>>();

/** A glyph along the axes in `note`, or null when the font (as it comes, or without axes) already draws it right. */
export function variedGlyph(font: Font, id: number, note: string | undefined): Shape | null {
  if ((!note && !starts.has(font)) || !fontAxes(font).length) return null;
  let map = varied.get(font);
  if (!map) varied.set(font, (map = new Map()));
  const key = `${note ?? ''}|${id}`;
  let hit = map.get(key);
  if (!hit) {
    const at = normalized(font, note);
    if (!at) return null;
    hit = safely<Shape | undefined>(() => shapeAt(font, id, at), undefined);
    if (!hit) return null;
    if (map.size > 4000) map.clear();
    map.set(key, hit);
  }
  return hit;
}

/** Contours as path data, scaled by `k`, with their origin at (x, y) and y going down. */
export function shapePath(shape: Shape, x: number, y: number, k: number): string {
  const at = (p: { x: number; y: number }) => `${fmt(x + p.x * k, 3)} ${fmt(y - p.y * k, 3)}`;
  const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
  let d = '';
  for (const c of shape.contours) {
    if (c.length < 2) continue;
    const s = c.findIndex((p) => p.on);
    const start = s >= 0 ? c[s] : mid(c[c.length - 1], c[0]);
    const rest = s >= 0 ? [...c.slice(s + 1), ...c.slice(0, s)] : c;
    d += `M${at(start)}`;
    for (let i = 0; i < rest.length; i++) {
      const p = rest[i];
      if (p.on) d += `L${at(p)}`;
      else {
        const next = rest[i + 1] ?? start;
        d += `Q${at(p)} ${at(next.on ? next : mid(p, next))}`;
        if (next.on) i++;
      }
    }
    d += 'Z';
  }
  return d;
}
