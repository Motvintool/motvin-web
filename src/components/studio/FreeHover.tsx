'use client';

import { memo, useMemo } from 'react';
import { outlinedIds, selectionBounds } from '@/lib/studio/edit';
import { attr, isLocked, parseSvg, viewBoxOf } from '@/lib/studio/svgDoc';
import { TEXT_ATTR } from '@/lib/studio/text';
import { placedTransform, ShapeGeometry } from './renderTree';
import { TextLines } from './TextTyping';

/**
 * A free layer that isn't open, under the pointer: the same outline it gets when it's open, like Figma's. Text gets a line
 * under its words, a shape its own outline, and a group its box.
 */
/** `only`: just these layers of it (a row pointed at in Layers). */
export const FreeHover = memo(function FreeHover({ source, only }: { source: string; only?: number[] }) {
  const doc = useMemo(() => parseSvg(source), [source]);
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const ids = only ? only.filter((id) => doc.nodes[id]) : doc.shapes.filter((n) => !isLocked(doc, n)).map((n) => n.id);
  const box = ids.length > 1 ? selectionBounds(doc, ids) : null;
  return (
    <svg className="mvs-free-hover" viewBox={`${vx} ${vy} ${vw} ${vh}`} preserveAspectRatio="none" aria-hidden="true">
      {outlinedIds(doc, ids).map((id) => {
        const n = doc.nodes[id];
        const line = <ShapeGeometry key={id} node={n} doc={doc} className="mvs-hover" fill="none" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />;
        return attr(n, TEXT_ATTR) === undefined ? (
          line
        ) : (
          <TextLines key={id} node={n} sig={doc.source.slice(n.start, n.end)} placed={placedTransform(doc, n)} width={2} className="mvs-hover" other={line} />
        );
      })}
      {box && <rect x={box[0]} y={box[1]} width={box[2] - box[0]} height={box[3] - box[1]} className="mvs-hover-box" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
});
