import { fmt } from './pathData';
import { selectionBounds } from './edit';
import { fillBox } from './imageFill';
import { appendToRootEdit, applyEdits, attr, escapeAttr, gradientRef, num, parseSvg, setAttrEdit, SHAPE_TAGS, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc'; // prettier-ignore

/**
 * Two of Figma's fill types that are drawn, both patterns in the file's <defs> so they show and export everywhere:
 *
 * - Pattern (`mvs-pat-N`): a layer repeated over the shape. The layer keeps a key (`data-mvs-tile-key`), so when it's
 *   changed the pattern follows; when it's deleted the pattern keeps its last look.
 * - Shader (`mvs-shd-N`): a made texture (mesh gradient, clouds, grain…) drawn from a few settings.
 */
const PATTERN = 'mvs-pat-';
const SHADER = 'mvs-shd-';
const SOURCE_KEY = 'data-mvs-tile-key';

/** How the rows sit: straight, or every other row (or column) moved half a step, like Figma's hexagonal ones. */
export const TILE_KINDS = ['grid', 'rows', 'columns'] as const;
export type TileKind = (typeof TILE_KINDS)[number];
/** `gap`: space between copies, as a share of the layer's size. `align`: which point of the shape a copy starts from (0, 0.5, 1). */
export type PatternFill = { kind: 'pattern'; key: string; tile: TileKind; scale: number; gap: [number, number]; align: [number, number] };

export const SHADERS = ['mesh', 'grain', 'clouds', 'marble', 'waves', 'halftone'] as const;
export type ShaderName = (typeof SHADERS)[number];
/** `scale`, `amount`: 0–100. */
export type ShaderFill = { kind: 'shader'; name: ShaderName; colors: string[]; scale: number; amount: number; seed: number };
export type MadeFill = PatternFill | ShaderFill;

export const DEFAULT_SHADER: ShaderFill = {
  kind: 'shader',
  name: 'mesh',
  colors: ['#8b7bff', '#ff7ac6', '#ffd166', '#4b2fd6'],
  scale: 50,
  amount: 50,
  seed: 1,
};

const n3 = (v: number) => fmt(v, 3);
const pair = (v: string | undefined, d: [number, number]): [number, number] => {
  const p = (v ?? '').split(' ').map(Number);
  return p.length === 2 && p.every(Number.isFinite) ? [p[0], p[1]] : d;
};

/** The pattern or shader a paint points at. */
export function madeFillAt(doc: SvgDoc, paint: string | undefined): MadeFill | null {
  const ref = gradientRef(paint);
  if (!ref?.startsWith(PATTERN) && !ref?.startsWith(SHADER)) return null;
  const p = doc.nodes.find((n) => n.tag === 'pattern' && attr(n, 'id') === ref);
  return p ? readFill(p) : null;
}

function readFill(p: SvgNode): MadeFill {
  if (attr(p, 'id')?.startsWith(PATTERN)) {
    const tile = attr(p, 'data-mvs-tile') as TileKind;
    return {
      kind: 'pattern',
      key: attr(p, 'data-mvs-of') ?? '',
      tile: TILE_KINDS.includes(tile) ? tile : 'grid',
      scale: Number(attr(p, 'data-mvs-scale')) || 1,
      gap: pair(attr(p, 'data-mvs-gap'), [0, 0]),
      align: pair(attr(p, 'data-mvs-align'), [0, 0]),
    };
  }
  const [name, scale, amount, seed, ...colors] = (attr(p, 'data-mvs-shader') ?? '').split(' ');
  const inks = colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c));
  return {
    kind: 'shader',
    name: SHADERS.includes(name as ShaderName) ? (name as ShaderName) : 'mesh',
    scale: Number(scale) || 0,
    amount: Number(amount) || 0,
    seed: Number(seed) || 1,
    colors: inks.length > 1 ? inks : DEFAULT_SHADER.colors,
  };
}

/* ------------------------------------------------------------------ pattern */

/** The layer a pattern repeats, if it's still there. */
export const tileSource = (doc: SvgDoc, key: string): SvgNode | undefined => (key ? doc.nodes.find((n) => attr(n, SOURCE_KEY) === key) : undefined);

/** Another artboard's or free layer's drawing to repeat: a copy of its own, since it lives in another drawing. */
export type TileCopy = { name: string; markup: string; size: [number, number, number, number] };
/** `svg`: the drawing, exported (its definitions come along under names of their own). */
export function tileCopy(name: string, svg: string): TileCopy | null {
  const doc = parseSvg(svg);
  const root = doc.root;
  const b = root && selectionBounds(doc, doc.shapes.map((n) => n.id)); // prettier-ignore
  if (!root || !b) return null;
  const tag = `t${Math.random().toString(36).slice(2, 7)}-`;
  const markup = svg.slice(root.openEnd, root.closeStart).replace(/\sid="([\w-]+)"/g, ` id="${tag}$1"`).replace(/url\(#([\w-]+)\)/g, `url(#${tag}$1)`); // prettier-ignore
  // What the drawing's root gives its shapes (colour, line) comes with it.
  const look = root.attrs.filter((a) => /^(fill|stroke|color|opacity)/.test(a.name)).map((a) => ` ${a.name}="${escapeAttr(a.value)}"`).join(''); // prettier-ignore
  return { name, markup: look ? `<g${look}>${markup}</g>` : markup, size: [b[0], b[1], b[2] - b[0], b[3] - b[1]] };
}

/** A layer's markup for a tile: as it is, without the marks that name it. */
const tileMarkup = (source: string, n: SvgNode) =>
  source.slice(n.start, n.end).replace(/\s(?:(?:data-mvs-tile-key|data-name|data-locked|id)="[^"]*"|visibility="hidden")/g, '');

function patternMarkup(id: string, f: PatternFill, inner: string, size: [number, number, number, number], box: [number, number, number, number]): string {
  const [x, y, w, h] = size;
  const s = f.scale;
  const [cw, ch] = [Math.max(w * s * (1 + f.gap[0]), 0.01), Math.max(h * s * (1 + f.gap[1]), 0.01)];
  const [tw, th] = [f.tile === 'columns' ? cw * 2 : cw, f.tile === 'rows' ? ch * 2 : ch];
  const [ox, oy] = [(cw - w * s) / 2, (ch - h * s) / 2];
  const at = (dx: number, dy: number) => `<g transform="translate(${n3(ox + dx - x * s)} ${n3(oy + dy - y * s)}) scale(${fmt(s, 4)})">${inner}</g>`;
  // Moved copies cross the tile's edge: drawn on both sides of it.
  const more =
    f.tile === 'rows' ? at(cw / 2, ch) + at(-cw / 2, ch) : f.tile === 'columns' ? at(cw, ch / 2) + at(cw, -ch / 2) : ''; // prettier-ignore
  const px = box[0] - ox + (box[2] - box[0] - w * s) * f.align[0];
  const py = box[1] - oy + (box[3] - box[1] - h * s) * f.align[1];
  const look = `data-mvs-of="${f.key}" data-mvs-tile="${f.tile}" data-mvs-scale="${fmt(s, 4)}" data-mvs-gap="${f.gap.map(n3).join(' ')}" data-mvs-align="${f.align.join(' ')}" data-mvs-size="${size.map(n3).join(' ')}"`;
  return `<pattern id="${id}" ${look} patternUnits="userSpaceOnUse" x="${n3(px)}" y="${n3(py)}" width="${n3(tw)}" height="${n3(th)}">${at(0, 0)}${more}</pattern>`;
}

/** What's inside one copy of a pattern already drawn (its layer may be gone). */
function drawnTile(source: string, doc: SvgDoc, p: SvgNode): string {
  const g = p.children.map((c) => doc.nodes[c]).find((c) => c.tag === 'g');
  return g && !g.selfClosing ? source.slice(g.openEnd, g.closeStart) : '';
}

const sizeOf = (p: SvgNode): [number, number, number, number] => {
  const v = (attr(p, 'data-mvs-size') ?? '').split(' ').map(Number);
  return v.length === 4 && v.every(Number.isFinite) ? [v[0], v[1], v[2], v[3]] : [0, 0, num(p, 'width', 1), num(p, 'height', 1)];
};

/* ------------------------------------------------------------------- shader */

/** A small steady random, so a shader looks the same each time it's drawn. */
function dice(seed: number) {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
const S = 400;

/** Noise turned into the shader's colours: dark to light becomes first to last, `turns` times over. */
function noiseMap(id: string, f: ShaderFill, type: 'fractalNoise' | 'turbulence', freq: string, octaves: number, turns: number): string {
  const list = Array.from({ length: turns }, (_, k) => (k % 2 ? [...f.colors].reverse() : f.colors)).flat();
  const table = (i: number) => list.map((c) => fmt(channel(c, i), 3)).join(' ');
  // Noise gathers around the middle grey: stretched, so every colour gets its share.
  const k = 1.6 + f.amount / 25;
  const row = `${n3(k)} 0 0 0 ${n3(type === 'turbulence' ? -0.05 : 0.5 - k / 2)}`;
  return (
    `<filter id="${id}-f" x="0" y="0" width="${S}" height="${S}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">` +
    `<feTurbulence type="${type}" baseFrequency="${freq}" numOctaves="${octaves}" seed="${f.seed}" />` +
    `<feColorMatrix type="matrix" values="${row} ${row} ${row} 0 0 0 0 1" />` +
    `<feComponentTransfer>${['R', 'G', 'B'].map((c, i) => `<feFunc${c} type="table" tableValues="${table(i)}" />`).join('')}</feComponentTransfer></filter>` +
    `<rect width="${S}" height="${S}" fill="${f.colors[0]}" stroke="none" filter="url(#${id}-f)" />`
  );
}

function shaderBody(id: string, f: ShaderFill): string {
  const roll = dice(f.seed);
  const size = f.scale / 100;
  const amount = f.amount / 100;
  const flat = (c: string) => `<rect width="${S}" height="${S}" fill="${c}" stroke="none" />`;
  const fade = (turn: number) =>
    `<linearGradient id="${id}-g" gradientUnits="userSpaceOnUse" x1="${n3(S / 2 - Math.cos(turn) * 230)}" y1="${n3(S / 2 - Math.sin(turn) * 230)}" x2="${n3(S / 2 + Math.cos(turn) * 230)}" y2="${n3(S / 2 + Math.sin(turn) * 230)}">` +
    `${f.colors.map((c, i) => `<stop offset="${n3(i / (f.colors.length - 1))}" stop-color="${c}" />`).join('')}</linearGradient>`;
  switch (f.name) {
    case 'mesh': {
      const blur = 25 + amount * 60;
      const spots = Array.from({ length: f.colors.length * 2 - 2 }, (_, i) => {
        const r = (70 + roll() * 60) * (0.6 + size);
        return `<ellipse cx="${n3(roll() * S)}" cy="${n3(roll() * S)}" rx="${n3(r)}" ry="${n3(r * (0.7 + roll() * 0.6))}" fill="${f.colors[1 + (i % (f.colors.length - 1))]}" stroke="none" />`;
      }).join('');
      return (
        `<filter id="${id}-f" x="-200" y="-200" width="800" height="800" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${n3(blur)}" /></filter>` +
        `${flat(f.colors[0])}<g filter="url(#${id}-f)">${spots}</g>`
      );
    }
    case 'grain':
      return (
        fade(roll() * Math.PI * 2) +
        `<filter id="${id}-f" x="0" y="0" width="${S}" height="${S}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">` +
        `<feTurbulence type="fractalNoise" baseFrequency="${n3(1.2 - size * 0.9)}" numOctaves="2" seed="${f.seed}" result="n" />` +
        `<feColorMatrix in="n" type="matrix" values="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 1" result="g" />` +
        `<feComposite in="SourceGraphic" in2="g" operator="arithmetic" k1="0" k2="1" k3="${n3(amount * 1.2)}" k4="${n3(-amount * 0.6)}" /></filter>` +
        `<rect width="${S}" height="${S}" fill="url(#${id}-g)" stroke="none" filter="url(#${id}-f)" />`
      );
    case 'clouds':
      return noiseMap(id, f, 'fractalNoise', fmt(0.022 - size * 0.018, 4), 4, 1);
    case 'marble':
      return noiseMap(id, f, 'fractalNoise', `${fmt(0.008 - size * 0.006, 4)} ${fmt(0.02 - size * 0.014, 4)}`, 2, 4);
    case 'waves': {
      const count = Math.round(16 - size * 12);
      const step = S / count;
      const high = amount * step * 1.6;
      const long = 60 + size * 160;
      const shift = roll() * long;
      let out = flat(f.colors[0]);
      for (let i = 0; i < count + 2; i++) {
        const y = i * step - high;
        let d = `M-20 ${S + 60}L-20 ${n3(y + Math.sin(((-20 + shift) / long) * Math.PI * 2 + i * 0.7) * high)}`;
        for (let x = 0; x <= S + 20; x += 10) d += `L${x} ${n3(y + Math.sin(((x + shift) / long) * Math.PI * 2 + i * 0.7) * high)}`;
        out += `<path d="${d}L${S + 20} ${S + 60}Z" fill="${f.colors[i % f.colors.length]}" stroke="none" />`;
      }
      return out;
    }
    case 'halftone': {
      const step = 8 + size * 24;
      const turn = roll() * Math.PI * 2;
      let d = '';
      for (let y = 0, row = 0; y <= S + step; y += step / 2, row++)
        for (let x = row % 2 ? step / 2 : 0; x <= S + step; x += step) {
          const t = 0.5 + ((x - S / 2) * Math.cos(turn) + (y - S / 2) * Math.sin(turn)) / S;
          const r = step * 0.56 * Math.min(1, Math.max(0, t * (0.5 + amount)));
          if (r > 0.3) d += `M${n3(x - r)} ${n3(y)}a${n3(r)} ${n3(r)} 0 1 0 ${n3(2 * r)} 0a${n3(r)} ${n3(r)} 0 1 0 ${n3(-2 * r)} 0Z`;
        }
      return `${flat(f.colors[0])}<path d="${d}" fill="${f.colors[1]}" stroke="none" />`;
    }
  }
}

const shaderMarkup = (id: string, f: ShaderFill) =>
  `<pattern id="${id}" data-mvs-shader="${[f.name, Math.round(f.scale), Math.round(f.amount), f.seed, ...f.colors].join(' ')}" width="1" height="1" viewBox="0 0 ${S} ${S}" preserveAspectRatio="xMidYMid slice">${shaderBody(id, f)}</pattern>`;

/** A shader as an SVG picture, for its little preview. */
export const shaderPreview = (f: ShaderFill): string =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}">${shaderBody('p', f)}</svg>`)}") center / cover`;

/* ------------------------------------------------------------------ writing */

function defsAtEnd(doc: SvgDoc, markup: string): TextEdit | null {
  const root = doc.root;
  if (!root) return null;
  const last = root.children.length ? doc.nodes[root.children[root.children.length - 1]] : null;
  if (last?.tag === 'defs' && !last.selfClosing && attr(last, 'data-mvs-made') === undefined)
    return { start: last.closeStart, end: last.closeStart, text: markup };
  return appendToRootEdit(doc, `<defs>${markup}</defs>`);
}

/** Everything that shows a paint: shapes, stacked fills, letters. */
const usesOf = (doc: SvgDoc, ref: string) => doc.nodes.filter((n) => n.attrs.some((a) => a.value.includes(`url(#${ref})`)));

/** The box a fill is laid over: a fill in a stack covers its shape's. */
function boxFor(doc: SvgDoc, n: SvgNode): [number, number, number, number] {
  const p = n.parent !== null ? doc.nodes[n.parent] : undefined;
  if (p?.tag === 'pattern') {
    const host = usesOf(doc, attr(p, 'id') ?? '')[0];
    return (host && fillBox(host)) ?? [0, 0, 1, 1];
  }
  return fillBox(n) ?? [0, 0, 1, 1];
}

/**
 * Fills shapes (or a layer of a fill stack) with a pattern or a shader. One only they use is changed in place.
 * `from`: the layer a new pattern repeats.
 */
export function setMadeFill(source: string, ids: number[], f: MadeFill, prop: 'fill' | 'stroke' = 'fill', from?: number | TileCopy): string {
  let doc = parseSvg(source);
  const copied = typeof from === 'object' ? from : null;
  if (f.kind === 'pattern' && copied) f = { ...f, key: '' };
  if (f.kind === 'pattern' && typeof from === 'number' && doc.nodes[from]) {
    // The layer gets a name of its own to be found by.
    const key = attr(doc.nodes[from], SOURCE_KEY) ?? Math.random().toString(36).slice(2, 8);
    f = { ...f, key };
    source = applyEdits(source, [setAttrEdit(doc.nodes[from], SOURCE_KEY, key)]);
    doc = parseSvg(source);
  }
  const nodes = ids.map((i) => doc.nodes[i]).filter((n) => n && SHAPE_TAGS.has(n.tag));
  const edits: TextEdit[] = [];
  let added = '';
  const taken = new Set(doc.nodes.map((n) => attr(n, 'id')));
  const prefix = f.kind === 'pattern' ? PATTERN : SHADER;
  for (const n of nodes) {
    const ref = gradientRef(attr(n, prop));
    const old = ref ? doc.nodes.find((x) => x.tag === 'pattern' && attr(x, 'id') === ref) : undefined;
    const mine = old && ref!.startsWith(prefix) && usesOf(doc, ref!).length === 1;
    let id = mine ? ref! : '';
    while (!id || (!mine && taken.has(id))) id = `${prefix}${Math.random().toString(36).slice(2, 8)}`;
    taken.add(id);
    let markup: string;
    if (f.kind === 'shader') markup = shaderMarkup(id, f);
    else {
      const layer = tileSource(doc, f.key);
      const b = layer ? selectionBounds(doc, [layer.id]) : null;
      const drawn = old && ref!.startsWith(PATTERN) ? old : undefined;
      if (copied) markup = patternMarkup(id, f, copied.markup, copied.size, boxFor(doc, n));
      else if (layer && b) markup = patternMarkup(id, f, tileMarkup(source, layer), [b[0], b[1], b[2] - b[0], b[3] - b[1]], boxFor(doc, n));
      else if (drawn) markup = patternMarkup(id, f, drawnTile(source, doc, drawn), sizeOf(drawn), boxFor(doc, n));
      else continue;
    }
    if (mine) edits.push({ start: old.start, end: old.end, text: markup });
    else {
      added += markup;
      edits.push(setAttrEdit(n, prop, `url(#${id})`));
    }
  }
  if (added) {
    const defs = defsAtEnd(doc, added);
    if (defs) edits.push(defs);
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** Patterns follow the layer they repeat and stay with the shape they fill. Runs with every edit. */
export function refreshPatterns(source: string): string {
  if (!source.includes(`id="${PATTERN}`)) return source;
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const p of doc.nodes) {
    if (p.tag !== 'pattern' || !attr(p, 'id')?.startsWith(PATTERN)) continue;
    const f = readFill(p) as PatternFill;
    const user = usesOf(doc, attr(p, 'id')!)[0];
    if (!user) continue;
    const layer = tileSource(doc, f.key);
    // (A layer that shows this very pattern would hold itself.)
    const b = layer && !source.slice(layer.start, layer.end).includes(`url(#${attr(p, 'id')})`) ? selectionBounds(doc, [layer.id]) : null;
    const next = patternMarkup(
      attr(p, 'id')!,
      f,
      layer && b ? tileMarkup(source, layer) : drawnTile(source, doc, p),
      b ? [b[0], b[1], b[2] - b[0], b[3] - b[1]] : sizeOf(p),
      boxFor(doc, user),
    );
    if (next !== source.slice(p.start, p.end)) edits.push({ start: p.start, end: p.end, text: next });
  }
  return edits.length ? applyEdits(source, edits) : source;
}
