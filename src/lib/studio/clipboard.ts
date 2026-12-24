import { iconSize, type EditResult } from './edit';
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
  const markup = tops
    .map((n) => {
      // What the shape had from its old root, else SVG's default where the new root would change it.
      const extra = CARRIED.map((k): [string, string] | null => {
        const own = inherited(from, n, k);
        if (own !== undefined) return [k, own];
        return attr(doc.root!, k) !== undefined ? [k, SVG_DEFAULT[k]] : null;
      }).filter((p): p is [string, string] => p !== null);
      return withAttrs(text, n, extra);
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
