import type { ReactNode, SVGProps } from 'react';
import { cleanAttrs, CONTAINER_TAGS, GRADIENT_TAGS, SHAPE_TAGS, type SvgDoc, type SvgNode } from '@/lib/studio/svgDoc';
import { drawsAsPath, shapeToPathData } from '@/lib/studio/shapes';

/**
 * Draws a parsed icon as React SVG elements — never as raw markup, so a shared
 * link can only ever carry shapes and the attributes in ALLOWED_ATTRS.
 */

const ROOT_ONLY = new Set(['width', 'height', 'viewBox', 'xmlns']);
const GEOMETRY = new Set(['d', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'points', 'transform']);

/** A smoothed rectangle or a rounded star draws as its path (it stays a rect or polygon in the file). */
const OWN_GEOMETRY = new Set(['x', 'y', 'width', 'height', 'rx', 'ry', 'points', 'cx', 'cy', 'r']);
const smoothRect = drawsAsPath;
const drawnPairs = (node: SvgNode): [string, string][] =>
  smoothRect(node) ? [['d', shapeToPathData(node) ?? ''], ...cleanAttrs(node).filter(([k]) => !OWN_GEOMETRY.has(k))] : cleanAttrs(node);

// React has no name for mask-type: it goes through as written.

const camel = (name: string) => (name.startsWith('aria-') || name === 'mask-type' ? name : name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase()));

export function toProps(pairs: [string, string][]): Record<string, string> {
  const props: Record<string, string> = {};
  for (const [k, v] of pairs) {
    // React takes a style as an object: the only style kept is a blend mode.
    if (k === 'style') {
      const m = /mix-blend-mode:\s*([a-z-]+)/.exec(v);
      if (m) (props as Record<string, unknown>).style = { mixBlendMode: m[1] };
      continue;
    }
    props[camel(k)] = v;
  }
  return props;
}

/** The root's own look (stroke, fill…), to put on a wrapping <g>. */
export function rootLook(doc: SvgDoc, overrides: Record<string, string> = {}): Record<string, string> {
  if (!doc.root) return overrides;
  const pairs = cleanAttrs(doc.root).filter(([k]) => !ROOT_ONLY.has(k));
  return { ...toProps(pairs), ...overrides };
}

/** One shape with only its geometry, for outlines and hit areas. */
export function ShapeGeometry({ node, doc, ...rest }: { node: SvgNode; doc?: SvgDoc } & SVGProps<SVGElement>) {
  // A picture's outline (and the area that picks it) is its box.
  const Tag = (node.tag === 'image' ? 'rect' : smoothRect(node) ? 'path' : node.tag) as 'path';
  const geometry = toProps(drawnPairs(node).filter(([k]) => GEOMETRY.has(k)));
  // Where it shows: through the transforms of the groups it sits in (an instance's place and size).
  const placed = doc ? placedTransform(doc, node) : '';
  if (placed) geometry.transform = geometry.transform ? `${placed} ${geometry.transform}` : placed;
  return <Tag {...geometry} {...(rest as SVGProps<SVGPathElement>)} />;
}

/** The transforms of the groups a node sits in, outermost first (empty when none). */
export function placedTransform(doc: SvgDoc, node: SvgNode): string {
  const list: string[] = [];
  for (let p = node.parent; p !== null && p !== undefined && doc.nodes[p].parent !== null; p = doc.nodes[p].parent) {
    const t = doc.nodes[p].attrs.find((a) => a.name === 'transform')?.value;
    if (t) list.unshift(t);
  }
  return list.join(' ');
}

/**
 * `mark` tags each drawn element with its node id (data-mvs-node), so the editor can slide picked shapes while they're
 * dragged without redrawing them (see StudioCanvas's glide).
 */
export function renderChildren(doc: SvgDoc, node: SvgNode, prefix = 'n', only?: (id: number) => boolean, mark = false): ReactNode[] {
  return (only ? node.children.filter(only) : node.children).map((id) => {
    const child = doc.nodes[id];
    const key = `${prefix}${id}`;
    const tag = mark ? { 'data-mvs-node': id } : undefined;
    if (SHAPE_TAGS.has(child.tag)) {
      const Tag = (smoothRect(child) ? 'path' : child.tag) as 'path';
      return <Tag key={key} {...toProps(drawnPairs(child))} {...tag} />;
    }
    if (GRADIENT_TAGS.has(child.tag)) {
      // A logo's gradients: drawn as they are (the attributes are already limited to safe gradient ones).
      const Tag = child.tag as 'linearGradient';
      return (
        <Tag key={key} {...toProps(cleanAttrs(child))}>
          {renderChildren(doc, child, prefix, undefined, mark)}
        </Tag>
      );
    }
    if (CONTAINER_TAGS.has(child.tag) && child.tag !== 'svg') {
      return (
        <g key={key} {...toProps(cleanAttrs(child))} {...tag}>
          {renderChildren(doc, child, prefix, undefined, mark)}
        </g>
      );
    }
    return null;
  });
}

/** The icon at a pixel size, for the preview tiles. */
export function IconPreview({ doc, size, viewBox, strokeWidth }: { doc: SvgDoc; size: number; viewBox: string; strokeWidth?: number | null }) {
  if (!doc.root) return null;
  const look = rootLook(doc, strokeWidth ? { strokeWidth: String(strokeWidth) } : {});
  return (
    <svg width={size} height={size} viewBox={viewBox} aria-hidden="true" style={{ overflow: 'visible' }}>
      <g {...look}>{renderChildren(doc, doc.root)}</g>
    </svg>
  );
}
