import { iconSize, pickedLayers, type EditResult } from './edit';
import { IMAGE_PREFIX, imageDefsFor, rekeyImageDefs } from './imageFill';
import { tidyD } from './boolean';
import { flattenTransforms } from './flatten';
import { masksAsLayers } from './masks';
import { GEOMETRY_ATTRS, mapShape, shapeToPathData, turnsAsBox } from './shapes';
import { IDENTITY, lengthScale, multiply, parseTransform, transformPathData, type Matrix } from './transform';
import { applyEdits, appendToRootEdit, attr, escapeAttr, inherited, parseSvg, SHAPE_TAGS, viewBoxOf, type SvgDoc, type SvgNode } from './svgDoc';
import { refreshLive } from './warp';

/**
 * Copy and paste of shapes, like Figma. Copied shapes become a small,
 * self-contained SVG (colours and stroke settings they inherited are written
 * on them), so the clipboard text also pastes into Figma, code or any app.
 */

/** Inherited settings a copied shape must carry with it. */
const CARRIED = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'fill-rule', 'clip-rule'] as const;
/** What SVG uses when a setting is missing anywhere up the tree. */
const SVG_DEFAULT: Record<(typeof CARRIED)[number], string> = {
  fill: '#000',
  stroke: 'none',
  'stroke-width': '1',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-miterlimit': '4',
  'fill-rule': 'nonzero',
  'clip-rule': 'nonzero',
};

/** An element's markup with `extra` attributes added where it has none of its own. */
function withAttrs(source: string, node: SvgNode, extra: [string, string][]): string {
  const markup = source.slice(node.start, node.end);
  const missing = extra.filter(([k]) => attr(node, k) === undefined);
  if (!missing.length) return markup;
  const at = node.nameEnd - node.start;
  return `${markup.slice(0, at)} ${missing.map(([k, v]) => `${k}="${escapeAttr(v)}"`).join(' ')}${markup.slice(at)}`;
}

const hasAncestorIn = (doc: SvgDoc, node: SvgNode, ids: Set<number>) => {
  for (let p = node.parent; p !== null; p = doc.nodes[p].parent) if (ids.has(p)) return true;
  return false;
};

const REF = /url\(\s*['"]?#([^'")\s]+)['"]?\s*\)|\bhref="#([^"]+)"/g;
const refsIn = (markup: string) => [...markup.matchAll(REF)].map((m) => m[1] ?? m[2]);
const DEF_TAGS = new Set(['linearGradient', 'radialGradient', 'pattern', 'clipPath', 'mask', 'filter']);

/**
 * What `markup` is drawn with, from its file: gradients, patterns, clips, masks and effects, and what those use in
 * turn. (Picture fills go their own way, see imageDefsFor; what the markup brings itself is left out.)
 */
function defsUsedBy(doc: SvgDoc, markup: string): SvgNode[] {
  const byId = new Map<string, SvgNode>();
  for (const n of doc.nodes) if (DEF_TAGS.has(n.tag) && !byId.has(attr(n, 'id') ?? '')) byId.set(attr(n, 'id') ?? '', n);
  const out = new Map<string, SvgNode>();
  const own = new Set([...markup.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const look = (text: string) => {
    for (const id of refsIn(text)) {
      const n = byId.get(id);
      if (!n || out.has(id) || own.has(id) || id.startsWith(IMAGE_PREFIX)) continue;
      out.set(id, n);
      look(doc.source.slice(n.start, n.end));
    }
  };
  look(markup);
  // One written inside another comes with it.
  const all = [...out.values()];
  return all.filter((n) => !all.some((o) => o !== n && o.start <= n.start && o.end >= n.end));
}

/**
 * Definitions coming into another file: each keeps its id when that's free there, takes a new one when it isn't, and
 * is left out when the file has the very same one (a copy pasted where it came from shares its gradient). Clips and
 * masks are never shared: they move with their own layer.
 */
function defsInto(target: SvgDoc, markup: string, defs: string[]): { markup: string; defs: string } {
  const there = new Map<string, SvgNode>();
  for (const n of target.nodes) if (attr(n, 'id') !== undefined) there.set(attr(n, 'id')!, n);
  const taken = new Set(there.keys());
  const names = new Map<string, string>();
  const kept = defs.filter((d) => {
    const ids = [...d.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    const same = there.get(ids[0] ?? '');
    if (same && !/^<(clipPath|mask)\b/.test(d) && target.source.slice(same.start, same.end) === d) return false;
    for (const id of ids) {
      let next = id;
      for (let k = 2; taken.has(next); k++) next = `${id}-${k}`;
      taken.add(next);
      if (next !== id) names.set(id, next);
    }
    return true;
  });
  if (!names.size) return { markup, defs: kept.join('') };
  const swap = (text: string) =>
    text
      .replace(REF, (all, a?: string, b?: string) => {
        const to = names.get((a ?? b)!);
        return to ? all.replace(`#${a ?? b}`, () => `#${to}`) : all;
      })
      .replace(/(\bid=")([^"]+)"/g, (all, pre: string, id: string) => (names.has(id) ? `${pre}${names.get(id)}"` : all));
  return { markup: swap(markup), defs: kept.map(swap).join('') };
}

/**
 * The chosen elements as a standalone SVG the size of the icon, in document order, with the gradients, clips, masks and
 * effects they use.
 */
export function shapesToSvg(source: string, ids: number[]): string | null {
  const doc = parseSvg(source);
  if (!doc.root) return null;
  // A group picked whole (a boolean group too) is copied as the group, like Figma.
  const lifted = pickedLayers(doc, ids).map((n) => n.id);
  const chosen = new Set([...lifted, ...ids.filter((id) => doc.nodes[id] && !SHAPE_TAGS.has(doc.nodes[id].tag))]);
  const nodes = [...chosen]
    .sort((a, b) => a - b)
    .map((id) => doc.nodes[id])
    .filter((n): n is SvgNode => Boolean(n) && n.id !== doc.root!.id && !hasAncestorIn(doc, n, chosen));
  if (!nodes.length) return null;
  const parts = nodes.map((n) =>
    withAttrs(
      source,
      n,
      CARRIED.map((k) => [k, inherited(doc, n, k)] as [string, string | undefined]).filter((p): p is [string, string] => p[1] !== undefined),
    ),
  );
  const { w, h } = iconSize(source);
  // Picture layers take their image fills along, or they'd paste empty.
  const used = defsUsedBy(doc, parts.join(''));
  const defs = imageDefsFor(source, doc, [...nodes, ...used]) + used.map((n) => source.slice(n.start, n.end)).join('');
  if (defs) parts.push(`<defs>${defs}</defs>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${viewBoxOf(doc).join(' ')}">\n  ${parts.join('\n  ')}\n</svg>`;
}

/** Elements of a pasted SVG worth pasting: drawable shapes and groups at its top level. */
function topLevel(doc: SvgDoc): SvgNode[] {
  if (!doc.root) return [];
  return doc.root.children.map((id) => doc.nodes[id]).filter((n) => SHAPE_TAGS.has(n.tag) || n.tag === 'g');
}

/** True when `text` is an SVG with something to paste. */
export function isPastableSvg(text: string): boolean {
  if (!/<svg[\s>]/i.test(text)) return false;
  const doc = parseSvg(text.trim());
  return !doc.error && topLevel(doc).length > 0;
}

/**
 * Adds a pasted SVG's top-level shapes to the icon, in place (same coordinates),
 * looking as they did where they came from. Selects what was pasted.
 */
/**
 * `canvas`: the target is a free canvas layer, whose units are canvas pixels: the shapes keep their own size and
 * place (a copy from another canvas layer lands where it was), like pasting on Figma's canvas, instead of being
 * fitted into the target's box.
 */
export function pasteShapes(
  target: string,
  clip: string,
  {
    canvas = false,
    same = false,
  }: { canvas?: boolean; /** A copy from this editor: it keeps its size, like Figma's (only its place is re-based). */ same?: boolean } = {},
): EditResult | null {
  let text = clip.trim();
  let from = parseSvg(text);
  const doc = parseSvg(target);
  if (!topLevel(from).length || !doc.root || !from.root) return null;
  let fit = canvas ? canvasMatrix(from) : same ? sameSizeMatrix(viewBoxOf(from), viewBoxOf(doc)) : fitMatrix(viewBoxOf(from), viewBoxOf(doc));
  // With gradients, clips or effects: each is worked in at the new place with its shape, and clips become mask groups.
  if (refsIn(text).length) {
    const flat = flattenTransforms(text, fit);
    if (flat) {
      fit = IDENTITY;
      text = flat;
    }
    if (fit === IDENTITY || isIdentity(fit)) text = masksAsLayers(text);
    from = parseSvg(text);
  }
  const tops = topLevel(from);
  if (!tops.length || !from.root) return null;
  const markup = tops
    .map((n) => {
      // What the shape had from its old root, else SVG's default where the new root would change it.
      const extra = CARRIED.map((k): [string, string] | null => {
        const own = inherited(from, n, k);
        if (own !== undefined) return [k, own];
        return attr(doc.root!, k) !== undefined ? [k, SVG_DEFAULT[k]] : null;
      }).filter((p): p is [string, string] => p !== null);
      return bake(text, from, n, fit, extra);
    })
    .join('\n  ');
  // Image fills the pasted shapes use come along under fresh ids.
  // (The filters Studio makes for its own effects are made again for the pasted layer.)
  const used = defsUsedBy(from, markup).filter((n) => n.parent === null || attr(from.nodes[n.parent], 'data-mvs-made') === undefined);
  const pics = imageDefsFor(text, from, [...tops, ...used]);
  const sep = '<!--defs-->';
  const brought = used.map((n) => bakeDef(text, from, n, fit));
  const imaged = pics ? rekeyImageDefs(doc, `${markup}${sep}${brought.join(sep)}`, pics) : { markup: `${markup}${sep}${brought.join(sep)}`, defs: '' };
  const [shapes, ...own] = imaged.markup.split(sep);
  const keyed = defsInto(doc, shapes, own.filter(Boolean));
  const defs = imaged.defs + keyed.defs;
  const edit = appendToRootEdit(doc, defs ? `${keyed.markup}\n  <defs>${defs}</defs>` : keyed.markup);
  if (!edit) return null;
  const next = refreshLive(applyEdits(target, [edit]));
  const after = parseSvg(next);
  // The pasted shapes come after everything that was there.
  const firstNew = after.root?.children[doc.root.children.length];
  const select = firstNew === undefined ? [] : after.shapes.filter((s) => s.id >= firstNew).map((s) => s.id);
  return { source: next, select };
}

/**
 * Fits a pasted SVG's box into the icon's box: an icon drawn at 1024 comes in at 24, centred, keeping its shape.
 * The same size (a copy from another icon) stays where it was.
 */
function fitMatrix(from: [number, number, number, number], to: [number, number, number, number]): Matrix {
  const [fx, fy, fw, fh] = from;
  const [tx, ty, tw, th] = to;
  if (Math.abs(fw - tw) < 1e-6 && Math.abs(fh - th) < 1e-6) return [1, 0, 0, 1, tx - fx, ty - fy];
  const k = Math.min(tw / fw, th / fh);
  return [k, 0, 0, k, tx + (tw - fw * k) / 2 - fx * k, ty + (th - fh * k) / 2 - fy * k];
}

/** The same size in the new icon: the shapes move with the viewBox origin only. */
function sameSizeMatrix(from: [number, number, number, number], to: [number, number, number, number]): Matrix {
  return [1, 0, 0, 1, to[0] - from[0], to[1] - from[1]];
}

/** Canvas pixels from a pasted SVG's units: its width over its viewBox (1 for a copy from a canvas layer). */
function canvasMatrix(from: SvgDoc): Matrix {
  const [, , fw] = viewBoxOf(from);
  const w = from.root ? parseFloat(attr(from.root, 'width') ?? '') : NaN;
  const k = Number.isFinite(w) && w > 0 && fw > 0 ? w / fw : 1;
  return [k, 0, 0, k, 0, 0];
}

const isIdentity = (m: Matrix) => m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-9);
const num = (v: number) => String(Number(v.toFixed(3)));

/**
 * A pasted element's markup with every transform (its own, its groups' and the fit into the icon) worked into the
 * shapes themselves, so what the editor measures and outlines is exactly what is drawn. Line widths scale with it.
 * `extra` are inherited settings to write on it (top level only).
 */
function bake(text: string, from: SvgDoc, node: SvgNode, outer: Matrix, extra: [string, string][]): string {
  const m = multiply(outer, parseTransform(attr(node, 'transform')));
  if (isIdentity(m)) return withAttrs(text, node, extra);
  const scale = lengthScale(m);
  const drop = new Set(['transform', ...(SHAPE_TAGS.has(node.tag) ? ['d', ...GEOMETRY_ATTRS] : [])]);
  const own = node.attrs.filter((a) => !drop.has(a.name)).map((a) => (a.name === 'stroke-width' ? scaledWidth(a.value, scale) : text.slice(a.start, a.end)));
  const added = extra.filter(([k]) => attr(node, k) === undefined).map(([k, v]) => (k === 'stroke-width' ? scaledWidth(v, scale) : `${k}="${escapeAttr(v)}"`));
  // A picture layer stays a box carrying its angle (a path would draw its picture upright, stretched), as long as
  // the move is only a shift and scale.
  if (SHAPE_TAGS.has(node.tag) && turnsAsBox(node) && Math.abs(outer[1]) < 1e-9 && Math.abs(outer[2]) < 1e-9) {
    const upd = mapShape(node, (p) => [outer[0] * p[0] + outer[4], outer[3] * p[1] + outer[5]]);
    for (const k of ['rx', 'ry']) if (attr(node, k) !== undefined) upd[k] = num(parseFloat(attr(node, k)!) * Math.abs(outer[0]));
    const keep = node.attrs
      .filter((a) => !(a.name in upd) && a.name !== 'transform')
      .map((a) => (a.name === 'stroke-width' ? scaledWidth(a.value, scale) : text.slice(a.start, a.end)));
    const set = Object.entries(upd)
      .filter(([, v]) => v !== '')
      .map(([k, v]) => `${k}="${escapeAttr(v)}"`);
    return `<${node.tag} ${[...set, ...keep, ...added].join(' ')} />`;
  }
  if (SHAPE_TAGS.has(node.tag)) {
    const raw = node.tag === 'path' ? attr(node, 'd') : shapeToPathData(node);
    if (!raw) return '';
    return `<path d="${escapeAttr(tidyD(transformPathData(raw, m)))}" ${[...own, ...added].join(' ')} />`.replace(/ {2,}/g, ' ');
  }
  if (node.tag === 'g' && attr(node, 'data-mvs-instance') !== undefined) {
    // An instance keeps its transform: its drawing comes from the main component, so baking it in would be lost.
    const t = `transform="matrix(${m.map(num).join(' ')})"`;
    const tag = text.slice(node.start, node.end);
    const at = node.nameEnd - node.start;
    const body = tag.slice(at).replace(/\s+transform="[^"]*"/, '');
    const extraAttrs = added.length ? ` ${added.join(' ')}` : '';
    return `${tag.slice(0, at)} ${t}${extraAttrs}${body}`;
  }
  if (node.tag === 'g') {
    const kids = node.children
      .map((id) => from.nodes[id])
      .map((k) => (SHAPE_TAGS.has(k.tag) || k.tag === 'g' ? bake(text, from, k, m, []) : text.slice(k.start, k.end)));
    return `<g${[...own, ...added].map((a) => ` ${a}`).join('')}>\n    ${kids.filter(Boolean).join('\n    ')}\n  </g>`;
  }
  return withAttrs(text, node, extra);
}

/** A definition at the pasted size and place. (Most are in their shape's own box, and follow it by themselves.) */
function bakeDef(text: string, from: SvgDoc, n: SvgNode, m: Matrix): string {
  const raw = text.slice(n.start, n.end);
  if (isIdentity(m)) return raw;
  const head = text.slice(n.start, n.nameEnd);
  const with_ = (name: string) => {
    const t = attr(n, name);
    const rest = raw.slice(n.nameEnd - n.start).replace(new RegExp(`\\s${name}="[^"]*"`), '');
    return `${head} ${name}="matrix(${m.map(num).join(' ')})${t ? ` ${escapeAttr(t)}` : ''}"${rest}`;
  };
  if (n.tag === 'pattern') return attr(n, 'patternUnits') === 'userSpaceOnUse' ? with_('patternTransform') : raw;
  if (n.tag.endsWith('Gradient')) return attr(n, 'gradientUnits') === 'userSpaceOnUse' ? with_('gradientTransform') : raw;
  if (n.tag !== 'clipPath' && n.tag !== 'mask') return raw;
  if (attr(n, n.tag === 'mask' ? 'maskContentUnits' : 'clipPathUnits') === 'objectBoundingBox') return raw;
  const kids = n.children.map((id) => from.nodes[id]).map((k) => (SHAPE_TAGS.has(k.tag) || k.tag === 'g' ? bake(text, from, k, m, []) : ''));
  let attrs = n.attrs;
  let area = '';
  if (n.tag === 'mask' && attr(n, 'maskUnits') === 'userSpaceOnUse') {
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => parseFloat(attr(n, k) ?? '0'));
    attrs = attrs.filter((a) => !['x', 'y', 'width', 'height'].includes(a.name));
    area = ` x="${num(m[0] * x + m[4])}" y="${num(m[3] * y + m[5])}" width="${num(w * m[0])}" height="${num(h * m[3])}"`;
  }
  return `${head}${attrs.map((a) => ` ${text.slice(a.start, a.end)}`).join('')}${area}>${kids.join('')}</${n.tag}>`;
}

const scaledWidth = (value: string, scale: number) => {
  const w = parseFloat(value);
  return `stroke-width="${Number.isFinite(w) ? num(w * scale) : escapeAttr(value)}"`;
};
