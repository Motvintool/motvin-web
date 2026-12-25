import type { ReactNode, SVGProps } from 'react';
import { cleanAttrs, CONTAINER_TAGS, GRADIENT_TAGS, SHAPE_TAGS, type SvgDoc, type SvgNode } from '@/lib/studio/svgDoc';

/**
 * Draws a parsed icon as React SVG elements — never as raw markup, so a shared
 * link can only ever carry shapes and the attributes in ALLOWED_ATTRS.
 */

const ROOT_ONLY = new Set(['width', 'height', 'viewBox', 'xmlns']);
const GEOMETRY = new Set(['d', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'points', 'transform']);

const camel = (name: string) => (name.startsWith('aria-') ? name : name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase()));

export function toProps(pairs: [string, string][]): Record<string, string> {
  const props: Record<string, string> = {};
  for (const [k, v] of pairs) props[camel(k)] = v;
  return props;
}

/** The root's own look (stroke, fill…), to put on a wrapping <g>. */
export function rootLook(doc: SvgDoc, overrides: Record<string, string> = {}): Record<string, string> {
  if (!doc.root) return overrides;
  const pairs = cleanAttrs(doc.root).filter(([k]) => !ROOT_ONLY.has(k));
  return { ...toProps(pairs), ...overrides };
}

/** One shape with only its geometry, for outlines and hit areas. */
export function ShapeGeometry({ node, ...rest }: { node: SvgNode } & SVGProps<SVGElement>) {
  const Tag = node.tag as 'path';
  const geometry = toProps(cleanAttrs(node).filter(([k]) => GEOMETRY.has(k)));
  return <Tag {...geometry} {...(rest as SVGProps<SVGPathElement>)} />;
}

export function renderChildren(doc: SvgDoc, node: SvgNode, prefix = 'n'): ReactNode[] {
  return node.children.map((id) => {
    const child = doc.nodes[id];
    const key = `${prefix}${id}`;
    if (SHAPE_TAGS.has(child.tag)) {
      const Tag = child.tag as 'path';
      return <Tag key={key} {...toProps(cleanAttrs(child))} />;
    }
    if (GRADIENT_TAGS.has(child.tag)) {
      // A logo's gradients: drawn as they are (the attributes are already limited to safe gradient ones).
      const Tag = child.tag as 'linearGradient';
      return (
        <Tag key={key} {...toProps(cleanAttrs(child))}>
          {renderChildren(doc, child, prefix)}
        </Tag>
      );
    }
    if (CONTAINER_TAGS.has(child.tag) && child.tag !== 'svg') {
      return (
        <g key={key} {...toProps(cleanAttrs(child))}>
          {renderChildren(doc, child, prefix)}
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
