import { iconSize, type EditResult } from './edit';
import { tidyD } from './boolean';
import { GEOMETRY_ATTRS, shapeToPathData } from './shapes';
import { IDENTITY, lengthScale, multiply, parseTransform, transformPathData, type Matrix } from './transform';
import { applyEdits, appendToRootEdit, attr, escapeAttr, inherited, parseSvg, SHAPE_TAGS, viewBoxOf, type SvgDoc, type SvgNode } from './svgDoc';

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

/** The chosen elements as a standalone SVG the size of the icon, in document order. */
export function shapesToSvg(source: string, ids: number[]): string | null {
  const doc = parseSvg(source);
  if (!doc.root) return null;
  const chosen = new Set(ids);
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
export function pasteShapes(target: string, clip: string): EditResult | null {
  const text = clip.trim();
  const from = parseSvg(text);
  const tops = topLevel(from);
  const doc = parseSvg(target);
  if (!tops.length || !doc.root || !from.root) return null;
  const fit = fitMatrix(viewBoxOf(from), viewBoxOf(doc));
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
  const edit = appendToRootEdit(doc, markup);
  if (!edit) return null;
  const next = applyEdits(target, [edit]);
  const after = parseSvg(next);
  const firstNew = after.root ? after.root.children[after.root.children.length - tops.length] : undefined;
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
  if (SHAPE_TAGS.has(node.tag)) {
    const raw = node.tag === 'path' ? attr(node, 'd') : shapeToPathData(node);
    if (!raw) return '';
    return `<path d="${escapeAttr(tidyD(transformPathData(raw, m)))}" ${[...own, ...added].join(' ')} />`.replace(/ {2,}/g, ' ');
  }
  if (node.tag === 'g') {
    const kids = node.children
      .map((id) => from.nodes[id])
      .map((k) => (SHAPE_TAGS.has(k.tag) || k.tag === 'g' ? bake(text, from, k, m, []) : text.slice(k.start, k.end)));
    return `<g${[...own, ...added].map((a) => ` ${a}`).join('')}>\n    ${kids.filter(Boolean).join('\n    ')}\n  </g>`;
  }
  return withAttrs(text, node, extra);
}

const scaledWidth = (value: string, scale: number) => {
  const w = parseFloat(value);
  return `stroke-width="${Number.isFinite(w) ? num(w * scale) : escapeAttr(value)}"`;
};
