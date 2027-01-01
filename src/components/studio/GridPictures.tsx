import type { ReactNode } from 'react';
import { goldenSpiral, type GridKind, type PresetId } from '@/lib/studio/layoutGrid';

/**
 * The grid picker's pictures, on a 49 square with its middle at 24.5 so lines stay sharp. Each shows one idea: its main
 * shape in the grids' red, what helps it fainter, and the artboard's squares in grey. (The real grid shows on the
 * artboard while the pointer is over a picture.)
 */
const C = 24.5;
const box = (side: number, r = 0, cls = '') => <rect className={cls} x={C - side / 2} y={C - side / 2} width={side} height={side} rx={r} />;
const ring = (r: number, cls = '') => <circle className={cls} cx={C} cy={C} r={r} />;
/** Grey squares, `step` apart, in a `side` wide frame. */
const squares = (side: number, step: number) => {
  const a = C - side / 2;
  let d = '';
  for (let v = a + step; v < a + side - 0.1; v += step) d += `M${v} ${a}v${side}M${a} ${v}h${side}`;
  return (
    <g className="is-grey">
      <path d={d} />
      {box(side)}
    </g>
  );
};
const cross = (side: number, cls = 'is-grey') => <path className={cls} d={`M${C} ${C - side / 2}v${side}M${C - side / 2} ${C}h${side}`} />;
const at = (deg: number, r: number) => `${(C + r * Math.cos((deg * Math.PI) / 180)).toFixed(2)} ${(C + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)}`;
const poly = (n: number, r: number, from: number, cls = '') => (
  <path className={cls} d={`M${Array.from({ length: n }, (_, i) => at(from + (i * 360) / n, r)).join('L')}Z`} />
);
const spokes = (n: number, r: number, cls: string) => (
  <path className={cls} d={Array.from({ length: n }, (_, i) => `M${C} ${C}L${at((i * 360) / n, r)}`).join('')} />
);

const golden = (() => {
  const g = goldenSpiral((1 + Math.sqrt(5)) / 2, [4.5, 12.1, 40, 24.72]);
  const [x, y, w, h] = g.outline;
  return (
    <>
      <path
        className="is-soft"
        d={`M${x} ${y}h${w}v${h}h${-w}Z${g.cuts
          .slice(0, 5)
          .map(([a, b, c, d]) => `M${a} ${b}L${c} ${d}`)
          .join('')}`}
      />
      <path d={g.spiral} />
    </>
  );
})();

const PRESET_PICTURES: Record<PresetId, ReactNode> = {
  normal: (
    <>
      {squares(36, 4)}
      {box(28)}
    </>
  ),
  small: (
    <>
      {squares(36, 9)}
      {box(18)}
    </>
  ),
  // A circle, a square and the tall and wide boxes, each its own size so they look equal.
  keylines: (
    <>
      {box(40, 0, 'is-grey')}
      <rect className="is-soft" x={C - 13} y={C - 17} width="26" height="34" rx="3" />
      <rect className="is-soft" x={C - 17} y={C - 13} width="34" height="26" rx="3" />
      {ring(17)}
    </>
  ),
  app: (
    <>
      {cross(38)}
      {ring(14, 'is-soft')}
      {ring(8, 'is-soft')}
      {box(38, 9)}
    </>
  ),
  badge: (
    <>
      {box(30, 4, 'is-grey')}
      <circle className="is-soft" cx="34.5" cy="34.5" r="10" />
      <circle className="is-fill" cx="34.5" cy="34.5" r="6" />
    </>
  ),
  triangle: (
    <>
      {ring(18, 'is-soft')}
      {cross(40)}
      {poly(3, 18, 0)}
    </>
  ),
  // The lanes are as wide as the lines drawn in them.
  lanes: (
    <>
      <g className="is-lane">
        {box(30, 4)}
        {cross(30, '')}
      </g>
      {box(30, 4)}
      {cross(30, '')}
    </>
  ),
  // A thin line in the middle of its row of squares.
  thin: (
    <>
      {squares(40, 8)}
      <path className="is-lane is-wide" d="M4.5 24.5h40" />
      <path d="M4.5 24.5h40" />
    </>
  ),
  golden,
  circles: (
    <>
      {spokes(12, 19, 'is-grey')}
      {ring(6, 'is-soft')}
      {ring(12.5, 'is-soft')}
      {ring(19)}
    </>
  ),
  wordmark: (
    <>
      <text x={C} y="33.5" textAnchor="middle" fontSize="25" fontWeight="600">
        Ag
      </text>
      <path className="is-soft" d="M4.5 15.5h40M4.5 20.5h40M4.5 39.5h40" />
      <path d="M4.5 33.5h40" />
    </>
  ),
  isometric: (
    <>
      {poly(6, 19, -90, 'is-soft')}
      <path d={`M${C} ${C}L${at(-150, 19)}M${C} ${C}L${at(-30, 19)}M${C} ${C}L${at(90, 19)}`} />
    </>
  ),
  triangles: (
    <>
      <path className="is-soft" d="M14.5 26.5h20L24.5 43.5ZM14.5 26.5 24.5 9.5l10 17" />
      <path d="M24.5 9.5l20 34h-40Z" />
    </>
  ),
  hexagon: (
    <>
      {spokes(6, 19, 'is-grey')}
      {poly(6, 10, 0, 'is-soft')}
      {poly(6, 19, 0)}
    </>
  ),
  diagonals: (
    <>
      {box(36, 0, 'is-soft')}
      {cross(36)}
      <path d="M6.5 6.5l36 36M42.5 6.5l-36 36" />
    </>
  ),
};

const KIND_PICTURES: Partial<Record<GridKind, ReactNode>> = {
  grid: (
    <>
      <path className="is-soft" d="M15.5 6.5v36M33.5 6.5v36M6.5 15.5h36M6.5 33.5h36" />
      {cross(36, '')}
      {box(36)}
    </>
  ),
  divide: (
    <>
      <path className="is-soft" d="M6.5 24.5h36" />
      <path d="M18.5 6.5v36M30.5 6.5v36" />
      {box(36)}
    </>
  ),
  golden,
  radial: PRESET_PICTURES.circles,
  angled: (
    <>
      {box(36, 0, 'is-grey')}
      <path d="M6.5 18.5l12-12M6.5 30.5l24-24M6.5 42.5l36-36M18.5 42.5l24-24M30.5 42.5l12-12" />
    </>
  ),
  type: PRESET_PICTURES.wordmark,
};

/** A ready-made grid's picture, or a plain type's. */
export function GridPicture({ preset, kind }: { preset?: PresetId; kind?: GridKind }) {
  return (
    <svg className="mvs-grid-pic" width="49" height="49" viewBox="0 0 49 49" fill="none" aria-hidden="true">
      {preset ? PRESET_PICTURES[preset] : kind && KIND_PICTURES[kind]}
    </svg>
  );
}
