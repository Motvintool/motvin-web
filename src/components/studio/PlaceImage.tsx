'use client';

import { useEffect, useRef, useState } from 'react';

type Box = { left: number; top: number; width: number; height: number };

/**
 * Figma's Place image: the picked pictures wait under the cursor, the next one shown small beside it. A click places
 * it at its own size; a drag places it at the size dragged (its shape kept). Esc or a right-click stops.
 * `onPlace` gets screen points: the click, or the drag's start and end corners.
 */
export function PlaceImage({
  url,
  ratio,
  left,
  area,
  onPlace,
  onCancel,
}: {
  url: string;
  /** Height over width of the picture. */
  ratio: number;
  /** How many more wait after this one. */
  left: number;
  /** The canvas on screen. */
  area: Box;
  onPlace: (from: [number, number], to: [number, number] | null) => void;
  onCancel: () => void;
}) {
  const [at, setAt] = useState<[number, number] | null>(null);
  const [from, setFrom] = useState<[number, number] | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onCancel]);
  // The dragged box, with the picture's shape: as wide as dragged, the height following.
  const end = (a: [number, number], b: [number, number]): [number, number] => {
    const w = b[0] - a[0];
    const h = Math.abs(w) * ratio * Math.sign(b[1] - a[1] || 1);
    return [b[0], a[1] + h];
  };
  const drag = from && at && Math.hypot(at[0] - from[0], at[1] - from[1]) > 4 ? end(from, at) : null;
  return (
    <div
      ref={ref}
      className="mvs-place-image"
      style={{ left: area.left, top: area.top, width: area.width, height: area.height }}
      onPointerMove={(e) => setAt([e.clientX, e.clientY])}
      onPointerLeave={() => !from && setAt(null)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setFrom([e.clientX, e.clientY]);
        setAt([e.clientX, e.clientY]);
      }}
      onPointerUp={(e) => {
        if (!from) return;
        const to: [number, number] = [e.clientX, e.clientY];
        const far = Math.hypot(to[0] - from[0], to[1] - from[1]) > 4;
        setFrom(null);
        onPlace(from, far ? end(from, to) : null);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      {drag && from && (
        <div
          className="mvs-place-image__box"
          style={{
            left: Math.min(from[0], drag[0]) - area.left,
            top: Math.min(from[1], drag[1]) - area.top,
            width: Math.abs(drag[0] - from[0]),
            height: Math.abs(drag[1] - from[1]),
            backgroundImage: `url("${url}")`,
          }}
        />
      )}
      {at && !drag && (
        <div className="mvs-place-image__thumb" style={{ left: at[0] - area.left + 14, top: at[1] - area.top + 14 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a local picture under the cursor, not a page image */}
          <img src={url} alt="" />
          {left > 0 && <span>{left + 1}</span>}
        </div>
      )}
    </div>
  );
}
