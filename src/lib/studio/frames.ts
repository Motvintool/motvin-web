/**
 * Laying out several icons (artboards) on the canvas, like Figma's frame tools: align, distribute and tidy up.
 * Positions are icon pixels and every result lands on whole pixels.
 */

export type FrameBox = { id: string; x: number; y: number; w: number; h: number };
export type FrameMove = { id: string; x: number; y: number };
export type FrameAlign = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

/** One box around all of them. */
export function framesBounds(boxes: FrameBox[]): { x: number; y: number; w: number; h: number } | null {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map((b) => b.x + b.w));
  const y2 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: x2 - x, h: y2 - y };
}

/** Lines them up on an edge or centre of the box around them all. */
export function alignFrames(boxes: FrameBox[], how: FrameAlign): FrameMove[] {
  const all = framesBounds(boxes);
  if (!all || boxes.length < 2) return [];
  return boxes.map((b) => {
    let { x, y } = b;
    if (how === 'left') x = all.x;
    if (how === 'right') x = all.x + all.w - b.w;
    if (how === 'hcenter') x = Math.round(all.x + (all.w - b.w) / 2);
    if (how === 'top') y = all.y;
    if (how === 'bottom') y = all.y + all.h - b.h;
    if (how === 'vcenter') y = Math.round(all.y + (all.h - b.h) / 2);
    return { id: b.id, x, y };
  });
}

/** Even gaps between them along one axis; the first and last stay put (Figma's Distribute spacing). */
export function distributeFrames(boxes: FrameBox[], axis: 'h' | 'v'): FrameMove[] {
  if (boxes.length < 3) return [];
  const pos = (b: FrameBox) => (axis === 'h' ? b.x : b.y);
  const size = (b: FrameBox) => (axis === 'h' ? b.w : b.h);
  const order = [...boxes].sort((a, b) => pos(a) - pos(b));
  const first = order[0];
  const last = order[order.length - 1];
  const span = pos(last) + size(last) - pos(first);
  const gap = (span - order.reduce((s, b) => s + size(b), 0)) / (order.length - 1);
  let at = pos(first);
  return order.map((b) => {
    const p = Math.round(at);
    at += size(b) + gap;
    return axis === 'h' ? { id: b.id, x: p, y: b.y } : { id: b.id, x: b.x, y: p };
  });
}

/**
 * Figma's Tidy up: into a neat grid, keeping their rough rows and order, with one even gap (the typical gap
 * between neighbours now, so a tidy row stays as it is).
 */
export function tidyFrames(boxes: FrameBox[]): FrameMove[] {
  if (boxes.length < 2) return [];
  // Rows: boxes whose middles sit within the row's height of each other, top to bottom, each left to right.
  const byY = [...boxes].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const rows: FrameBox[][] = [];
  for (const b of byY) {
    const row = rows[rows.length - 1];
    // The same row: it overlaps the row's band (a slightly uneven row stays one row).
    const top = row ? Math.min(...row.map((r) => r.y)) : 0;
    const bottom = row ? Math.max(...row.map((r) => r.y + r.h)) : 0;
    if (row && b.y < bottom && b.y + b.h > top) row.push(b);
    else rows.push([b]);
  }
  rows.forEach((r) => r.sort((a, b) => a.x - b.x));
  // The gap: the middle of today's gaps (the smaller one of an even count) between neighbours in a row (or between rows), never below 0.
  const gaps = rows.flatMap((r) => r.slice(1).map((b, i) => b.x - (r[i].x + r[i].w)));
  for (let i = 1; i < rows.length; i++) gaps.push(Math.min(...rows[i].map((b) => b.y)) - Math.max(...rows[i - 1].map((b) => b.y + b.h)));
  const sorted = gaps.filter((g) => g >= 0).sort((a, b) => a - b);
  const gap = Math.round(sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0);
  const cols = Math.max(...rows.map((r) => r.length));
  const colW = Array.from({ length: cols }, (_, c) => Math.max(0, ...rows.map((r) => r[c]?.w ?? 0)));
  const all = framesBounds(boxes)!;
  const moves: FrameMove[] = [];
  let y = all.y;
  for (const row of rows) {
    let x = all.x;
    row.forEach((b, c) => {
      moves.push({ id: b.id, x, y });
      x += colW[c] + gap;
    });
    y += Math.max(...row.map((b) => b.h)) + gap;
  }
  return moves;
}

/** Moves them all together so the box around them starts at (x, y). */
export function placeFrames(boxes: FrameBox[], x: number, y: number): FrameMove[] {
  const all = framesBounds(boxes);
  if (!all) return [];
  const dx = Math.round(x - all.x);
  const dy = Math.round(y - all.y);
  return boxes.map((b) => ({ id: b.id, x: b.x + dx, y: b.y + dy }));
}

/** A gap marker: a span along `axis` (from → to) drawn at `at` across it. */
export type GapMark = { axis: 'x' | 'y'; from: number; to: number; at: number };

/**
 * Figma's smart spacing while dragging: snaps `box` so its gap to a neighbour in the same row (axis 'x') or
 * column (axis 'y') equals a gap already used between two other icons there, or so it sits centred between
 * its two neighbours. Returns how far to move it and the equal gaps to mark, or null when nothing is near.
 */
export function spacingSnap(box: FrameBox, others: FrameBox[], axis: 'x' | 'y', tol: number): { delta: number; marks: GapMark[] } | null {
  const pos = (f: FrameBox) => (axis === 'x' ? f.x : f.y);
  const len = (f: FrameBox) => (axis === 'x' ? f.w : f.h);
  const cpos = (f: FrameBox) => (axis === 'x' ? f.y : f.x);
  const clen = (f: FrameBox) => (axis === 'x' ? f.h : f.w);
  const line = others.filter((f) => cpos(f) < cpos(box) + clen(box) && cpos(f) + clen(f) > cpos(box)).sort((a, b) => pos(a) - pos(b));
  if (!line.length) return null;
  const mid = (a: FrameBox, b: FrameBox) => {
    const lo = Math.max(cpos(a), cpos(b));
    const hi = Math.min(cpos(a) + clen(a), cpos(b) + clen(b));
    return hi > lo ? (lo + hi) / 2 : (cpos(a) + clen(a) / 2 + cpos(b) + clen(b) / 2) / 2;
  };
  const pairs: { gap: number; mark: GapMark }[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    const gap = pos(b) - (pos(a) + len(a));
    if (gap > 0) pairs.push({ gap, mark: { axis, from: pos(a) + len(a), to: pos(b), at: mid(a, b) } });
  }
  const centre = pos(box) + len(box) / 2;
  const before = line.filter((f) => pos(f) + len(f) / 2 < centre && pos(f) + len(f) <= pos(box) + tol).sort((a, b) => pos(b) + len(b) - (pos(a) + len(a)))[0];
  const after = line.filter((f) => pos(f) + len(f) / 2 > centre && pos(f) >= pos(box) + len(box) - tol).sort((a, b) => pos(a) - pos(b))[0];
  let best: { delta: number; gap: number; sides: ('before' | 'after')[] } | null = null;
  const consider = (target: number, gap: number, sides: ('before' | 'after')[]) => {
    const delta = Math.round(target) - pos(box);
    if (gap <= 0 || Math.abs(delta) > tol) return;
    if (!best || Math.abs(delta) < Math.abs(best.delta)) best = { delta, gap, sides };
  };
  for (const { gap } of pairs) {
    if (before) consider(pos(before) + len(before) + gap, gap, ['before']);
    if (after) consider(pos(after) - gap - len(box), gap, ['after']);
  }
  if (before && after) {
    const gap = (pos(after) - (pos(before) + len(before)) - len(box)) / 2;
    if (Number.isInteger(gap)) consider(pos(before) + len(before) + gap, gap, ['before', 'after']);
  }
  if (!best) return null;
  const { delta, gap, sides } = best as { delta: number; gap: number; sides: ('before' | 'after')[] };
  const moved = axis === 'x' ? { ...box, x: box.x + delta } : { ...box, y: box.y + delta };
  const marks = pairs.filter((p) => p.gap === gap).map((p) => p.mark);
  if (sides.includes('before') && before) marks.push({ axis, from: pos(before) + len(before), to: pos(moved), at: mid(before, moved) });
  if (sides.includes('after') && after) marks.push({ axis, from: pos(moved) + len(moved), to: pos(after), at: mid(moved, after) });
  return { delta, marks };
}
