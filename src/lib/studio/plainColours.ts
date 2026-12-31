import { applyEdits, parseSvg, type SvgAttr, type SvgNode, type TextEdit } from './svgDoc';

/**
 * Colours written with their own see-through part (`rgba(0,0,0,0.04)`, `#0000000a`, `hsla(…)`) as the editor
 * keeps them: a six-digit hex and the opacity next to it (`fill="#000000" fill-opacity="0.04"`), the way Figma
 * shows a 4% black. Everything that comes in from another app passes through here.
 */
const OPACITY: Record<string, string> = { fill: 'fill-opacity', stroke: 'stroke-opacity', 'stop-color': 'stop-opacity' };

const hex2 = (n: number) =>
  Math.round(Math.min(255, Math.max(0, n)))
    .toString(16)
    .padStart(2, '0');

const hslToRgb = (h: number, s: number, l: number): [number, number, number] => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return [f(0), f(8), f(4)];
};

/** A colour's opaque hex and its own alpha, or null when it is already plain (a hex, a name, none, a url). */
export function splitColour(css: string): { hex: string; alpha: number } | null {
  const v = css.trim().toLowerCase();
  const short = /^#([0-9a-f]{4}|[0-9a-f]{8})$/.exec(v)?.[1];
  if (short) {
    const w = short.length === 4 ? [...short].map((c) => c + c).join('') : short;
    return { hex: `#${w.slice(0, 6)}`, alpha: parseInt(w.slice(6), 16) / 255 };
  }
  const fn = /^(rgba?|hsla?)\(\s*([^)]*)\)$/.exec(v);
  if (!fn) return null;
  const parts = fn[2]
    .split(/\s*[,/]\s*|\s+/)
    .filter(Boolean)
    .map((p) => (p.endsWith('%') ? { n: parseFloat(p), pct: true } : { n: parseFloat(p), pct: false }));
  if (parts.length < 3 || parts.length > 4 || parts.some((p) => !Number.isFinite(p.n))) return null;
  const a = parts[3] ? Math.min(1, Math.max(0, parts[3].pct ? parts[3].n / 100 : parts[3].n)) : 1;
  const rgb = fn[1].startsWith('rgb')
    ? (parts.slice(0, 3).map((p) => (p.pct ? (p.n / 100) * 255 : p.n)) as [number, number, number])
    : hslToRgb(parts[0].n, Math.min(1, Math.max(0, parts[1].n / 100)), Math.min(1, Math.max(0, parts[2].n / 100)));
  return { hex: `#${rgb.map(hex2).join('')}`, alpha: a };
}

const round = (n: number) => String(Math.round(n * 1000) / 1000);

export function plainColours(svg: string): string {
  if (!/rgba?\(|hsla?\(|#[0-9a-f]{8}\b|#[0-9a-f]{4}\b/i.test(svg)) return svg;
  const doc = parseSvg(svg);
  if (doc.error) return svg;
  const edits: TextEdit[] = [];
  for (const n of doc.nodes as SvgNode[]) {
    for (const a of n.attrs as SvgAttr[]) {
      const op = OPACITY[a.name];
      if (!op) continue;
      const c = splitColour(a.value);
      if (!c) continue;
      edits.push({ start: a.valueStart, end: a.valueEnd, text: c.hex });
      if (c.alpha >= 1) continue;
      const had = n.attrs.find((x) => x.name === op);
      const was = had ? parseFloat(had.value) : 1;
      const alpha = round((Number.isFinite(was) ? Math.min(1, Math.max(0, was)) : 1) * c.alpha);
      if (had) edits.push({ start: had.valueStart, end: had.valueEnd, text: alpha });
      else edits.push({ start: a.end, end: a.end, text: ` ${op}="${alpha}"` });
    }
  }
  return applyEdits(svg, edits);
}
