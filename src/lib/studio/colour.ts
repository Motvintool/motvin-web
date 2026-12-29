/** Colour maths for the colour picker. Hue 0–360, the rest 0–1; colours are `#rrggbb`. */
export type Hsv = { h: number; s: number; v: number };
type Three = [number, number, number];

export const COLOUR_FORMATS = ['Hex', 'RGB', 'CSS', 'HSL', 'HSB'] as const;
export type ColourFormat = (typeof COLOUR_FORMATS)[number];

const unit = (n: number) => Math.min(1, Math.max(0, n));
const HEX6 = /^#[0-9a-f]{6}$/i;

export const rgbOf = (hex: string): Three => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0) as Three;
export const hexOf = (rgb: Three): string => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`; // prettier-ignore

export function hsvOf(hex: string): Hsv {
  const [r, g, b] = rgbOf(hex).map((x) => x / 255);
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: v ? d / v : 0, v };
}

export function hexOfHsv({ h, s, v }: Hsv): string {
  const at = (n: number) => {
    const k = (n + h / 60) % 6;
    return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return hexOf([at(5), at(3), at(1)]);
}

const hslOf = ({ h, s, v }: Hsv): Three => {
  const l = v * (1 - s / 2);
  return [h, l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l), l];
};
const hsvOfHsl = ([h, s, l]: Three): Hsv => {
  const v = l + s * Math.min(l, 1 - l);
  return { h, s: v ? 2 * (1 - l / v) : 0, v };
};

/** The numbers a colour has in this format (RGB, HSL, HSB), as the fields show them. */
export function partsIn(format: ColourFormat, hsv: Hsv): Three {
  if (format === 'RGB') return rgbOf(hexOfHsv(hsv));
  const [a, b, c] = format === 'HSL' ? hslOf(hsv) : [hsv.h, hsv.s, hsv.v];
  return [Math.round(a), Math.round(b * 100), Math.round(c * 100)];
}

/** The colour those numbers make. */
export function fromParts(format: ColourFormat, [a, b, c]: Three): Hsv {
  if (format === 'RGB') return hsvOf(hexOf([a, b, c]));
  const p: Three = [((a % 360) + 360) % 360, unit(b / 100), unit(c / 100)];
  return format === 'HSL' ? hsvOfHsl(p) : { h: p[0], s: p[1], v: p[2] };
}

export const cssOf = (hex: string, alpha: number): string => {
  const [r, g, b] = rgbOf(hex);
  return alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${Math.round(alpha * 100) / 100})` : `rgb(${r}, ${g}, ${b})`;
};

/** What's typed in a hex field, like Figma's: "f", "ab", "ff8", "ff8a1f", or with its opacity "ff8a1f80". Null for a typo. */
export function typedHex(typed: string): { hex: string; alpha?: number } | null {
  const t = typed.trim().replace(/^#/, '').toLowerCase();
  if (!/^[0-9a-f]{1,8}$/.test(t)) return null;
  if (t.length === 1) return { hex: `#${t.repeat(6)}` };
  if (t.length === 2) return { hex: `#${t.repeat(3)}` };
  if (t.length === 3 || t.length === 4) {
    const w = [...t].map((c) => c + c).join('');
    return { hex: `#${w.slice(0, 6)}`, ...(t.length === 4 ? { alpha: parseInt(w.slice(6), 16) / 255 } : {}) };
  }
  if (t.length === 8) return { hex: `#${t.slice(0, 6)}`, alpha: parseInt(t.slice(6), 16) / 255 };
  return { hex: `#${t.slice(0, 6).padEnd(6, '0')}` };
}

/** The colours some drawings use, in the order they come: fills, strokes, gradient stops and letters' own. */
export function coloursIn(sources: string[], most = 45): string[] {
  const out = new Set<string>();
  for (const s of sources) {
    for (const m of s.matchAll(/(?:\s(?:fill|stroke|stop-color)="|[; ]color=|decoColor=)(#[0-9a-f]{3,8})\b/gi)) {
      let c = m[1].toLowerCase();
      if (c.length === 4) c = `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
      if (HEX6.test(c.slice(0, 7)) && (c.length === 7 || c.length === 9)) out.add(c);
      if (out.size >= most) return [...out];
    }
  }
  return [...out];
}

/** How far apart two colours are to read, 1 to 21 (WCAG). `alpha`: how solid the first one is over the second. */
export function contrastOf(hex: string, against: string, alpha = 1): number {
  const back = rgbOf(against);
  const light = (rgb: Three) => {
    const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [a, b] = [light(rgbOf(hex).map((v, i) => v * alpha + back[i] * (1 - alpha)) as Three), light(back)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** What the contrast has to reach (WCAG): for normal text, large text and graphics. */
export const CONTRAST_NEEDS = { normal: { AA: 4.5, AAA: 7 }, large: { AA: 3, AAA: 4.5 }, graphics: { AA: 3, AAA: 3 } } as const;

/** Where on the colour square the contrast is just enough: lines of points (saturation, brightness), up to two. */
export function contrastLines(h: number, against: string, alpha: number, need: number): [number, number][][] {
  const lines: [number, number][][] = [[], []];
  for (let i = 0; i <= 24; i++) {
    const s = i / 24;
    const pass = (v: number) => contrastOf(hexOfHsv({ h, s, v }), against, alpha) >= need;
    let was = pass(0);
    for (let k = 1; k <= 50; k++) {
      const now = pass(k / 50);
      if (now !== was) lines[was ? 0 : 1].push([s, (k - 0.5) / 50]);
      was = now;
    }
  }
  return lines.filter((l) => l.length > 1);
}

/** The nearest colour (same hue) with enough contrast, or null when none of them has. */
export function contrastFix({ h, s, v }: Hsv, against: string, alpha: number, need: number): string | null {
  let best: { hex: string; far: number } | null = null;
  for (let i = 0; i <= 50; i++)
    for (let k = 0; k <= 100; k++) {
      const [s2, v2] = [i / 50, k / 100];
      const far = (s2 - s) ** 2 + (v2 - v) ** 2;
      if (best && far >= best.far) continue;
      const hex = hexOfHsv({ h, s: s2, v: v2 });
      if (contrastOf(hex, against, alpha) >= need) best = { hex, far };
    }
  return best?.hex ?? null;
}
