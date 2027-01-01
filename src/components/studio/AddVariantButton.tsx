/** Figma's + under a picked variant, on its set's dashed line: adds another variant. `s`: units in a screen pixel. */
export function AddVariantButton({ x, y, s, onAdd }: { x: number; y: number; s: number; onAdd: () => void }) {
  return (
    <g
      className="mvs-add-variant"
      transform={`translate(${x} ${y}) scale(${s})`}
      role="button"
      aria-label="Add variant"
      pointerEvents="all"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onAdd();
      }}
    >
      <title>Add variant</title>
      <rect x={-9} y={-9} width={18} height={18} rx={4} />
      <path d="M-4.5 0h9M0 -4.5v9" />
    </g>
  );
}
