import { lengthScale, multiply, parseTransform, transformPathData, type Matrix } from './transform';
import { toCssMask, toDataUrl, toHtmlImg, toJsx, toVue } from '../render/editor';
import { drawsAsPath, shapeToPathData } from './shapes';
import { sideDrawing, type Piece } from './strokeSide';
import { backdropOf } from './backdrop';
import { backdropLook } from './warp';
import { setWraps } from './setLook';
import { packMot, readMot } from './mot';
import type { StudioFile } from './files';
import {
  attr,
  nameOf,
  cleanAttrs,
  escapeAttr,
  frameFillOf,
  inherited,
  parseSvg,
  pruneDefs,
  SHAPE_TAGS,
  CONTAINER_TAGS,
  GRADIENT_TAGS,
  viewBoxOf,
  type SvgDoc,
  type SvgNode,
  NAME_ATTR,
} from './svgDoc';

/**
 * Icons Studio links and code. A link carries the whole icon in the address
 * (`/icons/studio?value=…&name=…`), so it opens the same icon anywhere with no
 * storage and no request.
 */

export const STUDIO_PATH = '/icons/studio';

/** UTF-8 safe, URL-safe base64. */
export function encodeValue(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Reads a `value` back: URL-safe or plain base64, or raw SVG text. */
export function decodeValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.startsWith('<')) return trimmed;
  try {
    const b64 = trimmed.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '+');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const text = new TextDecoder().decode(bytes);
    return text.includes('<svg') ? text : null;
  } catch {
    return null;
  }
}

/** Longest link to a whole file (`?file=`); longer than this, servers refuse the address (HTTP 431). */
const MAX_FILE_LINK = 7000;

/**
 * A link to a copy of the whole file (every page and artboard, its styles and variables), not just one artboard:
 * the `.mot` form of it, compressed, in the address. Null when the file is too big for an address; then a local
 * copy (`.mot`) is the way to pass it on.
 */
export async function fileHref(file: Omit<StudioFile, 'owner'> & { owner?: string }): Promise<string | null> {
  const { owner: _owner, ...bare } = file;
  void _owner;
  const bytes = new Uint8Array(await (await packMot({ ...bare, owner: '' } as StudioFile)).arrayBuffer());
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  const params = new URLSearchParams({ file: btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), name: file.name });
  const href = `${STUDIO_PATH}?${params.toString()}`;
  return href.length <= MAX_FILE_LINK ? href : null;
}

/** The file a `?file=` link carries, or null when it isn't one. */
export async function decodeFileLink(value: string | null | undefined): Promise<Omit<StudioFile, 'owner'> | null> {
  if (!value) return null;
  try {
    const b64 = value.trim().replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    return await readMot(new Blob([Uint8Array.from(binary, (c) => c.charCodeAt(0))]));
  } catch {
    return null;
  }
}

export function studioHref(svg: string, name: string, tool?: 'logo'): string {
  // A logo or illustration opens on a free canvas (Logo mode); an icon on its pixel grid.
  const params = new URLSearchParams({ value: encodeValue(svg), name: slugName(name), ...(tool ? { tool } : {}) });
  return `${STUDIO_PATH}?${params.toString()}`;
}

/** Longest link the Studio button puts the drawing in; servers refuse much longer addresses (HTTP 431). */
const MAX_LINK = 6000;
const HANDOFF = 'motvin-studio-handoff:';

/**
 * The Studio button's link. A small drawing travels in the address like a shared link; a big one (an illustration
 * can be hundreds of KB) is handed over through this site's storage, so the address stays short: `?key=…`.
 * Call it on click, since it may write to storage.
 */
export function studioOpenHref(svg: string, name: string, tool?: 'logo'): string {
  const href = studioHref(svg, name, tool);
  if (href.length <= MAX_LINK) return href;
  try {
    // Leftovers from links never opened go first.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(HANDOFF)) localStorage.removeItem(k);
    }
    const key = Math.random().toString(36).slice(2, 10);
    localStorage.setItem(HANDOFF + key, svg);
    const params = new URLSearchParams({ key, name: slugName(name), ...(tool ? { tool } : {}) });
    return `${STUDIO_PATH}?${params.toString()}`;
  } catch {
    return href;
  }
}

/** The drawing a Studio button handed over by `key`, read once (it is removed). */
export function takeHandoff(key: string | null): string | null {
  if (!key) return null;
  try {
    const svg = localStorage.getItem(HANDOFF + key);
    localStorage.removeItem(HANDOFF + key);
    return svg;
  } catch {
    return null;
  }
}

/** "Arrow Right" → "arrow-right". */
export function slugName(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'icon'
  );
}

/** "arrow-right" → "ArrowRight" (always starts with a letter). */
export function componentName(name: string): string {
  const pascal = slugName(name)
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
  return /^[A-Z]/.test(pascal) ? pascal : `Icon${pascal}`;
}

/* ------------------------------------------------------------------- code */

/** Shapes, groups and a logo's gradients (an empty <defs> is left out). */
/** Construction guides (the Path menu's circles): drawn while you design, left out of every export. */
export const GUIDE_ATTR = 'data-mvs-guide';
/** Figma's Slice: an area to export, drawn while you design and never part of what's exported. */
export const isSlice = (c: SvgNode | undefined) => !!c && attr(c, 'data-mvs-shape') === 'slice';
export const isGuide = (c: SvgNode) => c.attrs.some((a) => a.name === GUIDE_ATTR) || isSlice(c);

const keptTag = (c: SvgNode) =>
  SHAPE_TAGS.has(c.tag) || (GRADIENT_TAGS.has(c.tag) && !(c.tag === 'defs' && !c.children.length)) || (CONTAINER_TAGS.has(c.tag) && c.tag !== 'svg');

/**
 * A live boolean group (see boolLive) exports as its result only, like Figma: the shapes it's made from are hidden
 * while editing and aren't part of the icon.
 */
const boolSource = (parent: SvgNode, c: SvgNode) =>
  parent.tag === 'g' && parent.attrs.some((a) => a.name === 'data-mvs-bool') && !c.attrs.some((a) => a.name === 'data-mvs-made');

/**
 * Hidden layers (eye closed, or a traced picture) are left out, like Figma's export: a traced photo stayed in the
 * file at full size. Kept when something points at it by id, or a part of it is shown again (visibility="visible").
 */
function hiddenOut(doc: SvgDoc): (c: SvgNode) => boolean {
  const used = new Set<string>();
  for (const n of doc.nodes)
    for (const a of n.attrs) {
      for (const m of a.value.matchAll(/url\(\s*['"]?#([^)'"\s]+)/g)) used.add(m[1]);
      if ((a.name === 'href' || a.name === 'xlink:href') && a.value.startsWith('#')) used.add(a.value.slice(1));
    }
  const pointedAt = (n: SvgNode): boolean => used.has(attr(n, 'id') ?? '') || n.children.some((c) => pointedAt(doc.nodes[c]));
  const shownAgain = (n: SvgNode): boolean => n.children.some((c) => attr(doc.nodes[c], 'visibility') === 'visible' || shownAgain(doc.nodes[c]));
  return (c) => {
    const off = attr(c, 'display') === 'none' ? 'display' : attr(c, 'visibility') === 'hidden' ? 'visibility' : null;
    if (!off || (!SHAPE_TAGS.has(c.tag) && c.tag !== 'g')) return true;
    return pointedAt(c) || (off === 'visibility' && shownAgain(c));
  };
}

export function writePiece(p: Piece, depth: number): string {
  const pad = '  '.repeat(depth);
  const open = `${pad}<${p.tag}${p.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('')}`;
  return p.kids.length ? `${open}>\n${p.kids.map((k) => writePiece(k, depth + 1)).join('\n')}\n${pad}</${p.tag}>` : `${open} />`;
}

type Ring = (n: SvgNode) => string | null;
type Label = (n: SvgNode) => [string, string] | null;

/** Layer names as ids (each once), like Figma's Include "id" attribute; or kept as they are, for a later export. */
function labelsOf(doc: SvgDoc, how: 'id' | 'keep'): Label {
  const used = new Set(doc.nodes.map((n) => attr(n, 'id')).filter((x) => x !== undefined));
  return (n) => {
    const name = nameOf(n)?.trim();
    if (!name || (!SHAPE_TAGS.has(n.tag) && n.tag !== 'g')) return null;
    if (how === 'keep') return [NAME_ATTR, name];
    if (attr(n, 'id') !== undefined) return null;
    const base = name.replace(/\s+/g, '-');
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}_${i}`;
    used.add(id);
    return ['id', id];
  };
}

/** A layer's background blur (see backdrop.ts), written before the layer. Empty when it has none. */
function writeBackdrop(doc: SvgDoc, node: SvgNode, depth: number, keptChild: (c: SvgNode) => boolean, ring?: Ring): { under: string; over: string } {
  const look = backdropLook(node);
  // (Each one drawn under another is drawn again in it: a few deep is all that shows.)
  const b = look && depth < 40 ? backdropOf(doc, node, look) : null;
  if (!b) return { under: '', over: '' };
  const pad = '  '.repeat(depth);
  const under = b.under
    .map(({ ids, transform }) => {
      const kids = [...ids].map((id) => doc.nodes[id]).filter(keptChild);
      if (!kids.length) return '';
      return `<g transform="${transform}">\n${kids.map((c) => writeNode(doc, c, depth + 12, keptChild, ring)).join('\n')}\n</g>`;
    })
    .filter(Boolean)
    .join('\n');
  const all = `${[...b.canvas, ...(b.back ? [b.back] : [])].map((p) => writePiece(p, 0)).join('\n')}${under}`;
  const over = b.over.map((p) => `\n${writePiece(p, depth)}`).join('');
  if (!all && !over) return { under: '', over: '' };
  const defs = b.defs.map((p) => writePiece(p, depth)).join('\n');
  if (!all) return { under: `${defs}\n`, over };
  const drawn = (t: string, f: string, blend = false) => `<g transform="${t}" filter="${f}"${blend ? ' style="mix-blend-mode:screen"' : ''}>\n${all}\n</g>`;
  const rim = b.rim ? `\n<g mask="${b.rim.mask}">\n${b.rim.copies.map((c) => drawn(c.transform, c.filter, c.blend)).join('\n')}\n</g>` : '';
  return { under: `${defs}\n${pad}<g clip-path="${b.clip}">\n${drawn(b.transform, b.filter)}${rim}\n${pad}</g>\n`, over };
}

function writeNode(doc: SvgDoc, node: SvgNode, depth: number, keptChild: (c: SvgNode) => boolean, ring?: Ring, label?: Label): string {
  const glass = writeBackdrop(doc, node, depth, keptChild, ring);
  return glass.under + writeOwn(doc, node, depth, keptChild, ring, label) + glass.over;
}

function writeOwn(doc: SvgDoc, node: SvgNode, depth: number, keptChild: (c: SvgNode) => boolean, ring?: Ring, label?: Label): string {
  const pad = '  '.repeat(depth);
  // A smoothed rectangle or a rounded star goes out as its path (no SVG rect or polygon can draw those corners).
  const smooth = drawsAsPath(node);
  const RECT = ['x', 'y', 'width', 'height', 'rx', 'ry', 'points', 'cx', 'cy', 'r'];
  const pairs: [string, string][] = smooth
    ? [['d', shapeToPathData(node) ?? ''], ...cleanAttrs(node, doc).filter(([k]) => !RECT.includes(k))]
    : cleanAttrs(node, doc);
  const name = label?.(node);
  if (name) pairs.unshift(name);
  const tag = smooth ? 'path' : node.tag;
  // A stroke inside or outside its shape (a clip takes only the shape itself, never its stroke).
  const side =
    SHAPE_TAGS.has(node.tag) && (node.parent === null || doc.nodes[node.parent].tag !== 'clipPath') ? sideDrawing(doc, node, tag, pairs, ring) : null;
  if (side) return writePiece(side, depth);
  const attrs = pairs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
  const kids = node.children
    .map((id) => doc.nodes[id])
    .filter(keptChild)
    .filter((c) => !boolSource(node, c));
  if (!kids.length) return `${pad}<${tag}${attrs} />`;
  return `${pad}<${tag}${attrs}>\n${writeKids(doc, kids, depth + 1, keptChild, ring, label).join('\n')}\n${pad}</${node.tag}>`;
}

/** Layers in order; a component set's variants together, in its own box with its fill, stroke, opacity and effects. */
function writeKids(doc: SvgDoc, kids: SvgNode[], depth: number, keptChild: (c: SvgNode) => boolean, ring?: Ring, label?: Label): string[] {
  const wraps = setWraps(doc);
  return kids.flatMap((c) => {
    const w = wraps.find((x) => x.ids.includes(c.id));
    if (!w) return [writeNode(doc, c, depth, keptChild, ring, label)];
    const mine = kids.filter((k) => w.ids.includes(k.id));
    if (mine[0] !== c) return [];
    const [pad, d] = ['  '.repeat(depth), w.attrs.length ? depth + 1 : depth];
    const inside = [
      ...w.under.map((p) => writePiece(p, d)),
      ...mine.map((k) => writeNode(doc, k, d, keptChild, ring, label)),
      ...w.over.map((p) => writePiece(p, d)),
    ];
    if (!w.attrs.length) return inside;
    return [...w.defs.map((p) => writePiece(p, depth)), `${pad}<g${w.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('')}>`, ...inside, `${pad}</g>`];
  });
}

/**
 * The icon as clean, safe SVG: allowed elements and attributes only. `ring`: strokes inside or outside their shapes go
 * out as filled outlines (see boolean's ringsOf), for formats that can't cut a stroke.
 */
export function exportSvg(doc: SvgDoc, opts: { guides?: boolean; ring?: Ring; names?: 'id' | 'keep' } = {}): string {
  if (!doc.root) return '';
  // Guides stay out unless asked for (the canvas drawing other artboards wants them).
  const shown = hiddenOut(doc);
  const keptChild = (c: SvgNode) => keptTag(c) && (opts.guides || !isGuide(c)) && shown(c);
  const root = doc.root;
  const label = opts.names ? labelsOf(doc, opts.names) : undefined;
  const pairs = cleanAttrs(root).filter(([k]) => k !== 'xmlns');
  const attrs = [['xmlns', 'http://www.w3.org/2000/svg'], ...pairs].map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
  const kids = root.children.map((id) => doc.nodes[id]).filter(keptChild);
  // The artboard's own Fill (a colour or a picture), like a Figma frame's: a rectangle under everything.
  const ff = frameFillOf(doc);
  const vb = (attr(root, 'viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const back =
    ff && vb.length === 4 && vb.every(Number.isFinite)
      ? [`  <rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="${escapeAttr(ff)}" stroke="none" />`]
      : [];
  // Gradients and patterns nothing uses aren't exported.
  return pruneDefs(`<svg${attrs}>\n${[...back, ...writeKids(doc, kids, 1, keptChild, opts.ring, label)].join('\n')}\n</svg>`);
}

export const CODE_FORMATS = [
  { value: 'svg', label: 'SVG', ext: 'svg' },
  { value: 'react', label: 'React', ext: 'jsx' },
  { value: 'vue', label: 'Vue', ext: 'vue' },
  { value: 'html', label: 'HTML', ext: 'html' },
  { value: 'css', label: 'CSS', ext: 'css' },
  { value: 'svelte', label: 'Svelte', ext: 'svelte' },
  { value: 'native', label: 'React Native', tab: 'Native', ext: 'jsx' },
  { value: 'android', label: 'Android', ext: 'xml' },
] as const;

export type CodeFormat = (typeof CODE_FORMATS)[number]['value'];

/** A React component file, built on the site's own JSX conversion. */
export function toReactComponent(svg: string, name: string): string {
  const jsx = toJsx(svg).replace(/^<svg([^>]*)>/, (_m, a: string) => `<svg${a} {...props}>`);
  const body = jsx
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');
  return `export function ${componentName(name)}(props) {\n  return (\n${body}\n  );\n}\n`;
}

export function codeFor(svg: string, format: CodeFormat, name: string): string {
  switch (format) {
    case 'react':
      return toReactComponent(svg, name);
    case 'vue':
      return toVue(svg);
    case 'html':
      return toHtmlImg(svg, slugName(name));
    case 'css':
      return toCssMask(svg, slugName(name));
    case 'svelte':
      return toSvelte(svg);
    case 'native':
      return toReactNative(svg, name);
    case 'android':
      return toAndroidVector(svg);
    case 'svg':
    default:
      return svg;
  }
}

export { toDataUrl };

/** Parses once and gives the clean SVG, or '' when the source can't be read. */
export function exportFromSource(source: string): string {
  return exportSvg(parseSvg(source));
}

/* ------------------------------------------------- more platforms */

/** A Svelte component: the SVG, taking any props given to it (size, class, colour…). */
export function toSvelte(svg: string): string {
  return svg.replace(/^<svg([^>]*)>/, (_m, a: string) => `<svg${a} {...$$restProps}>`) + '\n';
}

const NATIVE_TAGS: Record<string, string> = {
  svg: 'Svg',
  path: 'Path',
  circle: 'Circle',
  ellipse: 'Ellipse',
  rect: 'Rect',
  line: 'Line',
  polyline: 'Polyline',
  polygon: 'Polygon',
  g: 'G',
};

/** A React Native component for react-native-svg (Svg, Path…); colour comes from the `color` prop. */
export function toReactNative(svg: string, name: string): string {
  const used = new Set<string>();
  const jsx = toJsx(svg)
    .replace(/<(\/?)([a-z]+)\b/g, (m, slash: string, tag: string) => {
      const to = NATIVE_TAGS[tag];
      if (!to) return m;
      used.add(to);
      return `<${slash}${to}`;
    })
    .replace(/^<Svg([^>]*)>/, (_m, a: string) => `<Svg${a} {...props}>`);
  const body = jsx
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');
  const others = [...used].filter((t) => t !== 'Svg').sort();
  const imports = `import Svg${others.length ? `, { ${others.join(', ')} }` : ''} from 'react-native-svg';`;
  return `${imports}\n\nexport function ${componentName(name)}(props) {\n  return (\n${body}\n  );\n}\n`;
}

const NAMED: Record<string, string> = { black: '#000000', white: '#FFFFFF', red: '#FF0000', green: '#008000', blue: '#0000FF' };
const androidColor = (value: string, tinted: boolean) => {
  const v = value.trim().toLowerCase();
  if (v === 'currentcolor') return tinted ? '@android:color/white' : '#FF000000';
  if (NAMED[v]) return NAMED[v];
  const m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m)
    return `#${m[1]
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase()}`;
  return /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v) ? v.toUpperCase() : '#FF000000';
};

/**
 * An Android Vector Drawable. Every shape becomes a <path> (circles, rectangles… turned into path data);
 * currentColor icons get a theme tint, like Material's. Rotated or moved groups need flattening first.
 */
export function toAndroidVector(svg: string): string {
  const doc = parseSvg(svg);
  if (!doc.root) return '';
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const width = parseFloat(attr(doc.root, 'width') ?? '') || vw;
  const height = parseFloat(attr(doc.root, 'height') ?? '') || vh;
  const shapes = doc.shapes.filter((n) => inherited(doc, n, 'visibility') !== 'hidden' && inherited(doc, n, 'display') !== 'none');
  const colours = shapes.flatMap((n) => [inherited(doc, n, 'fill') ?? 'black', inherited(doc, n, 'stroke') ?? 'none']).filter((c) => c !== 'none');
  const tinted = colours.length > 0 && colours.every((c) => c.toLowerCase() === 'currentcolor');
  // Android has no SVG transforms (and its viewport starts at 0, 0): each shape's transforms, its groups' and the
  // viewBox's offset are built into its points, so the drawing comes out exactly the same.
  const matrixOf = (n: SvgNode): Matrix => {
    let m: Matrix = [1, 0, 0, 1, -vx, -vy];
    const chain: SvgNode[] = [];
    for (let cur: SvgNode | null = n; cur && cur !== doc.root; cur = cur.parent === null ? null : doc.nodes[cur.parent]) chain.unshift(cur);
    for (const c of chain) m = multiply(m, parseTransform(attr(c, 'transform')));
    return m;
  };
  const paths = shapes
    .map((n) => {
      const raw = n.tag === 'path' ? attr(n, 'd') : shapeToPathData(n);
      if (!raw) return '';
      const m = matrixOf(n);
      const d = transformPathData(raw, m);
      const fill = inherited(doc, n, 'fill') ?? 'black';
      const stroke = inherited(doc, n, 'stroke') ?? 'none';
      const lines = [`android:pathData="${escapeAttr(d)}"`];
      if (fill !== 'none') lines.push(`android:fillColor="${androidColor(fill, tinted)}"`);
      if (inherited(doc, n, 'fill-rule') === 'evenodd') lines.push('android:fillType="evenOdd"');
      if (stroke !== 'none') {
        lines.push(`android:strokeColor="${androidColor(stroke, tinted)}"`);
        const sw = parseFloat(inherited(doc, n, 'stroke-width') ?? '1') * lengthScale(m);
        lines.push(`android:strokeWidth="${Number(sw.toFixed(4))}"`);
        const cap = inherited(doc, n, 'stroke-linecap');
        const join = inherited(doc, n, 'stroke-linejoin');
        if (cap && cap !== 'butt') lines.push(`android:strokeLineCap="${cap}"`);
        if (join && join !== 'miter') lines.push(`android:strokeLineJoin="${join}"`);
      }
      const alpha = parseFloat(inherited(doc, n, 'opacity') ?? '1');
      if (alpha < 1) lines.push(...(fill !== 'none' ? [`android:fillAlpha="${alpha}"`] : []), ...(stroke !== 'none' ? [`android:strokeAlpha="${alpha}"`] : []));
      return `  <path\n      ${lines.join('\n      ')} />`;
    })
    .filter(Boolean);
  return [
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"',
    `    android:width="${width}dp"`,
    `    android:height="${height}dp"`,
    `    android:viewportWidth="${vw}"`,
    `    android:viewportHeight="${vh}"${tinted ? '\n    android:tint="?attr/colorControlNormal"' : ''}>`,
    ...paths,
    '</vector>',
    '',
  ].join('\n');
}

export { effectReach } from './backdrop';
