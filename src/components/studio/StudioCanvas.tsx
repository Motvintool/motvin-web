'use client';

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  addShape,
  duplicateNodes,
  moveHandleIn,
  type DrawKind,
  movePointsIn,
  gluedPoints,
  rotateNodes,
  selectionBounds,
  setAttrsOn,
  setSelectionBox,
  translateNodes,
  clickPick,
  drillPick,
  wholeGroupShapes,
} from '@/lib/studio/edit';
import { fmt, parsePath, pathBounds, type Point } from '@/lib/studio/pathData';
import { shapeHandles } from '@/lib/studio/shapes';
import { attr, inherited, isLocked, parseSvg, SHAPE_TAGS, viewBoxOf, type SvgDoc, type SvgNode } from '@/lib/studio/svgDoc';
import { renderChildren, rootLook, ShapeGeometry } from './renderTree';
import type { splitPreview } from '@/lib/studio/edit';
import { CutMark, VectorLayer, type VectorTool } from './VectorLayer';
import { evenSpacing, nearestOnLines, type Box, type Gap } from '@/lib/studio/snap';
import { insertPointAt, nearestOn, pathSegs, piecesOf, pointOn, setPathSegs, type Piece } from '@/lib/studio/vector';
import { isSmoothPoint, openEnds, setPointSmooth, transformPointsIn } from '@/lib/studio/points';
import { TEXT_ATTR } from '@/lib/studio/text';
import { TextTyping, type TypingState } from './TextTyping';

/** `frame` = the icon's frame itself is selected (no shapes), like a Figma frame. */
export type Selection = {
  ids: number[];
  point: { id: number; key: string } | null;
  /** Several points picked with the drag-select box (includes `point`). */
  points?: { id: number; key: string }[];
  frame?: boolean;
};
export const EMPTY_SELECTION: Selection = { ids: [], point: null };
export const FRAME_SELECTION: Selection = { ids: [], point: null, frame: true };
export type Tool = 'select' | 'pen' | 'hand' | 'text' | DrawKind;
/** Rectangle (R), ellipse (O) and line (L): drag on the canvas to draw. */
/** Shapes the selection box changes in place of their points. */
const BOXED_TAGS = new Set(['rect', 'circle', 'ellipse']);
export const DRAW_TOOLS: readonly DrawKind[] = ['rect', 'ellipse', 'line', 'polygon', 'star'];
const isDraw = (tool: Tool): tool is DrawKind => (DRAW_TOOLS as readonly string[]).includes(tool);
/** Room around the icon frame, as a share of its size, so edge points stay grabbable. */
export const PAD_FRAC = 0.06;

/** ⌘ (Ctrl on Windows) held: place freely, off the pixel grid and guides. */
const freeKey = (event: { metaKey: boolean; ctrlKey: boolean }) => event.metaKey || event.ctrlKey;

type Drag =
  | {
      mode: 'point';
      base: string;
      id: number;
      key: string;
      started: boolean;
      from: Point;
      targets?: Targets;
      glued?: { id: number; key: string }[];
      control?: boolean;
      /** Where the point started (or, for a curve handle, its point): Shift keeps the drag straight from here. */
      start?: Point;
      /** Path lines the point can be pulled onto. */
      pieces?: Piece[];
      /** A smooth point's other handle: it turns with the one dragged (keeping its length), like Figma. ⌥ breaks it. */
      twin?: { key: string; anchor: Point; len: number };
    }
  | { mode: 'move'; base: string; ids: number[]; started: boolean; from: Point; anchor?: Point; size?: Point; targets?: Targets; boxes?: Box[] }
  | {
      mode: 'scale';
      base: string;
      ids: number[];
      box: [number, number, number, number];
      handle: string;
      started: boolean;
      from: Point;
      targets?: Targets;
      /** Picked points (in point editing): the box resizes them instead of whole shapes. */
      points?: { id: number; key: string }[];
    }
  | { mode: 'rotate'; base: string; ids: number[]; center: Point; start: number; started: boolean; from: Point; points?: { id: number; key: string }[] }
  | { mode: 'radius'; base: string; id: number; corner: Point; dir: Point; max: number; started: boolean; from: Point }
  | { mode: 'draw'; kind: DrawKind; base: string; from: Point; started: boolean; select?: number[]; targets?: Targets }
  | { mode: 'pen'; anchor: Point; started: boolean }
  | { mode: 'points'; base: string; list: { id: number; key: string }[]; grabbed: Point; started: boolean; from: Point; targets?: Targets; pieces?: Piece[] };

/** Lines things can line up with while dragging: x (vertical lines) and y (horizontal), each with the span it covers. */
type Line = { v: number; lo: number; hi: number };
type Targets = { xs: Line[]; ys: Line[] };
type Guide = { x1: number; y1: number; x2: number; y2: number };

/**
 * Shift while dragging a point, like Figma: it moves straight across, straight up and down, or at 45° from where it
 * started. Says which way, so guides only pull it along the way it can still move.
 */
function straighten(p: Point, start: Point): 'x' | 'y' | 'd' {
  const dx = p[0] - start[0];
  const dy = p[1] - start[1];
  const k = Math.round(Math.atan2(Math.abs(dy), Math.abs(dx)) / (Math.PI / 4));
  if (k === 0) {
    p[1] = start[1];
    return 'x';
  }
  if (k === 2) {
    p[0] = start[0];
    return 'y';
  }
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  p[0] = start[0] + (dx < 0 ? -m : m);
  p[1] = start[1] + (dy < 0 ? -m : m);
  return 'd';
}

/** How far a guide runs: across every target on the same line, so it passes through all the points lined up there. */
function spanAt(lines: Line[], v: number): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const l of lines) {
    if (Math.abs(l.v - v) > 1e-6) continue;
    lo = Math.min(lo, l.lo);
    hi = Math.max(hi, l.hi);
  }
  return [lo, hi];
}

/** The closest target to any of `values` within `tol`: how far to shift, and which line it hit. */
function nearest(values: number[], lines: Line[], tol: number): { shift: number; line: Line } | null {
  let best: { shift: number; line: Line } | null = null;
  for (const v of values)
    for (const line of lines) {
      const shift = line.v - v;
      if (Math.abs(shift) <= tol && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, line };
    }
  return best;
}

type Props = {
  doc: SvgDoc;
  selection: Selection;
  tool: Tool;
  /** Pixel size the viewport gives the canvas (frame plus padding). */
  width: number;
  height: number;
  showGrid: boolean;
  showPoints: boolean;
  onSelect: (selection: Selection) => void;
  /** Called once when a drag really starts; returns the source to edit from. */
  onBeginEdit: () => string;
  /** Live result while dragging (not a new undo step). */
  onLive: (source: string) => void;
  onPenClick: (at: Point) => void;
  onPenBend: (out: Point) => void;
  penFrom?: Point | null;
  /** Icons snap to the pixel grid; a logo's free canvas doesn't. */
  pixelSnap?: boolean;
  /** The Text tool's click (logos). */
  onTextClick?: (at: Point) => void;
  /** Text being typed on the canvas (logos). */
  typing?: TypingState | null;
  /** A shape tool finished drawing: select the new shape and go back to Move, like Figma. */
  onDrawn?: (ids: number[]) => void;
  /** Vector edit mode's tool (Figma's bar over the toolbar), or null outside it. */
  vectorTool?: VectorTool | null;
  /** Double-click a shape: into vector edit mode. */
  onEnterVector?: () => void;
  /** Icon keylines (circle, square, portrait and landscape shapes) over the frame. */
  showKeylines?: boolean;
  /** Split's preview: each piece outlined in its own colour and numbered, and a mark where it cuts. */
  splitGuide?: SplitPreview;
};

/** Grid step for snapping: one pixel of the exported icon (its width), in viewBox units — the pixel grid. */
export function snapStep(doc: SvgDoc): number {
  const [, , w] = viewBoxOf(doc);
  const px = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || w;
  return w / px;
}

export function StudioCanvas({
  doc,
  selection,
  tool,
  width,
  height,
  showGrid,
  showPoints,
  onSelect,
  onBeginEdit,
  onLive,
  onPenClick,
  onPenBend,
  penFrom = null,
  pixelSnap = true,
  onTextClick,
  typing,
  onDrawn,
  vectorTool = null,
  onEnterVector,
  showKeylines = false,
  splitGuide = null,
}: Props) {
  const vt = tool === 'select' ? vectorTool : null;
  // In vector mode only Move picks shapes and points; the other tools work on the canvas themselves.
  const picking = vt === null || vt === 'move';
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [pxWidth, setPxWidth] = useState(440);
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const pad = Math.max(vw, vh) * PAD_FRAC;
  const unit = (vw + pad * 2) / pxWidth; // viewBox units per screen pixel
  const step = snapStep(doc);
  // ⌘ (Ctrl) skips snapping; a logo's free canvas never snaps to the pixel grid.
  const free = (event: { metaKey: boolean; ctrlKey: boolean }) => !pixelSnap || freeKey(event);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setPxWidth(entry.contentRect.width || 440));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const selected = useMemo(() => new Set(selection.ids), [selection.ids]);
  // Shapes picked as part of a whole group: no outline or points of their own, just the group's box.
  // In point editing (vector edit mode) every picked shape shows its points, groups too: you're editing them.
  const grouped = useMemo(() => (vt ? new Set<number>() : wholeGroupShapes(doc, selection.ids)), [vt, doc, selection.ids]);
  const [hover, setHover] = useState<number | null>(null);
  /** The curve handles being pulled out with the pen, shown while dragging. */
  const [penHandle, setPenHandle] = useState<{ anchor: Point; out: Point } | null>(null);
  // What a click would pick under the pointer: the shape's whole group (unless you're inside that group already).
  const hoverIds = (() => {
    if (hover === null || selected.has(hover) || !doc.nodes[hover] || !SHAPE_TAGS.has(doc.nodes[hover].tag)) return [];
    return clickPick(doc, selection.ids, hover).filter((id) => !selected.has(id));
  })();
  const hoverBox = hoverIds.length > 1 ? selectionBounds(doc, hoverIds) : null;
  const [guides, setGuides] = useState<Guide[]>([]);
  /** Equal gaps while moving, like Figma's spacing marks. */
  const [gaps, setGaps] = useState<Gap[]>([]);
  /** Where a dragged point sticks to a path line. */
  const [onLine, setOnLine] = useState<Point | null>(null);
  // Option held: measure from the selection to what's under the pointer, like Figma.
  const [measuring, setMeasuring] = useState(false);
  /** The angle while a selection is being turned, for the label under it. */
  const [turn, setTurn] = useState<number | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => setMeasuring(e.altKey && !e.metaKey && !e.ctrlKey);
    const off = () => setMeasuring(false);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', off);
    };
  }, []);
  /** The node's selected point keys, joined (a string so the memoized handles compare cheaply). */
  const activeKeysFor = (id: number): string | null => {
    const list = selection.points?.length ? selection.points : selection.point ? [selection.point] : [];
    const keys = list.filter((p) => p.id === id).map((p) => p.key);
    return keys.length ? `|${keys.join('|')}|` : null;
  };

  const locked = useMemo(() => new Set(doc.shapes.filter((n) => isLocked(doc, n)).map((n) => n.id)), [doc]);

  /** Smart-guide targets, like Figma: the frame's edges and centre, and every other shape's edges and centre. */
  const targetsFor = (skip: number[]): Targets => {
    const xs: Line[] = [vx, vx + vw / 2, vx + vw].map((v) => ({ v, lo: vy, hi: vy + vh }));
    const ys: Line[] = [vy, vy + vh / 2, vy + vh].map((v) => ({ v, lo: vx, hi: vx + vw }));
    for (const n of doc.shapes) {
      if (skip.includes(n.id)) continue;
      const b = selectionBounds(doc, [n.id]);
      if (!b) continue;
      for (const v of [b[0], (b[0] + b[2]) / 2, b[2]]) xs.push({ v, lo: b[1], hi: b[3] });
      for (const v of [b[1], (b[1] + b[3]) / 2, b[3]]) ys.push({ v, lo: b[0], hi: b[2] });
    }
    return { xs, ys };
  };
  /** Like Figma, a dragged point also lines up with every other point, the ones on its own path too. */
  const withPoints = (t: Targets, moving: { id: number; key: string }[]): Targets => {
    const skip = new Set(moving.map((m) => `${m.id}:${m.key}`));
    for (const n of doc.shapes) {
      if (locked.has(n.id)) continue;
      for (const h of shapeHandles(n)) {
        if (h.kind !== 'point' || skip.has(`${n.id}:${h.key}`)) continue;
        t.xs.push({ v: h.at[0], lo: h.at[1], hi: h.at[1] });
        t.ys.push({ v: h.at[1], lo: h.at[0], hi: h.at[0] });
      }
    }
    return t;
  };
  /** Pulls a point onto lines within reach (other points, shape edges, the frame) and gives the red guides through it. */
  const alignPoint = (p: Point, t: Targets, axes: { x: boolean; y: boolean } = { x: true, y: true }): Guide[] => {
    const tol = unit * 6;
    const out: Guide[] = [];
    const gx = axes.x ? nearest([p[0]], t.xs, tol) : null;
    const gy = axes.y ? nearest([p[1]], t.ys, tol) : null;
    if (gx) p[0] = Number((p[0] + gx.shift).toFixed(4));
    if (gy) p[1] = Number((p[1] + gy.shift).toFixed(4));
    if (gx) {
      const [lo, hi] = spanAt(t.xs, gx.line.v);
      out.push({ x1: gx.line.v, y1: Math.min(lo, p[1]), x2: gx.line.v, y2: Math.max(hi, p[1]) });
    }
    if (gy) {
      const [lo, hi] = spanAt(t.ys, gy.line.v);
      out.push({ x1: Math.min(lo, p[0]), y1: gy.line.v, x2: Math.max(hi, p[0]), y2: gy.line.v });
    }
    return out;
  };

  /** Every path line a moving point can stick to, leaving out the lines that move with it. */
  const piecesFor = (moving: Point[]): Piece[] => {
    const out: Piece[] = [];
    const touches = (q: Point) => moving.some((m) => Math.abs(m[0] - q[0]) < 1e-6 && Math.abs(m[1] - q[1]) < 1e-6);
    for (const n of doc.shapes) {
      if (n.tag !== 'path' || locked.has(n.id)) continue;
      for (const pc of piecesOf(pathSegs(doc, n.id))) if (!touches(pc.p0) && !touches(pc.p3)) out.push(pc);
    }
    return out;
  };
  /** The other shapes' boxes, for equal spacing. */
  const boxesFor = (skip: number[]): Box[] =>
    doc.shapes
      .filter((n) => !skip.includes(n.id))
      .flatMap((n) => {
        const b = selectionBounds(doc, [n.id]);
        return b ? [[b[0], b[1], b[2], b[3]] as Box] : [];
      });

  /** Where the pen would put its next point, and the guides it lines up with. Shown before the click, like Figma. */
  const [penAim, setPenAim] = useState<{ at: Point; guides: Guide[] } | null>(null);
  const penTargets = useRef<{ source: string; t: Targets } | null>(null);
  /**
   * The first point of the path being drawn (so it can close), or a loose end of any open line (to carry on from it,
   * or join to it, like Figma's pen): clicking near one lands right on it.
   */
  const penFirst = (at: Point): Point | null => {
    const drawing = selection.ids.length === 1 ? doc.nodes[selection.ids[0]] : undefined;
    const first = drawing?.tag === 'path' ? shapeHandles(drawing).find((h) => h.key === '0:end') : undefined;
    const spots = [
      ...(first ? [first.at] : []),
      ...openEnds(doc, (id) => locked.has(id))
        .map((e) => e.at)
        .filter((q) => !penFrom || Math.hypot(q[0] - penFrom[0], q[1] - penFrom[1]) > 1e-6),
    ];
    let best: Point | null = null;
    let bestD = unit * 10;
    for (const q of spots) {
      const d = Math.hypot(at[0] - q[0], at[1] - q[1]);
      if (d <= bestD) [best, bestD] = [[q[0], q[1]], d];
    }
    return best;
  };
  /** The pen's next point: on the pixel grid, lined up with other points, and straight or at 45° from the last one with Shift. */
  const aimPen = (event: { clientX: number; clientY: number; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    const raw = toSvg(event);
    const first = penFirst(raw);
    if (first) return { at: first, guides: [] as Guide[] };
    const p = snap(raw, free(event));
    const way = event.shiftKey && penFrom ? straighten(p, penFrom) : null;
    if (free(event) || way === 'd') return { at: p, guides: [] as Guide[] };
    if (penTargets.current?.source !== doc.source) penTargets.current = { source: doc.source, t: withPoints(targetsFor([]), []) };
    return { at: p, guides: alignPoint(p, penTargets.current.t, { x: way !== 'y', y: way !== 'x' }) };
  };

  const toSvg = (event: { clientX: number; clientY: number }): Point => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return [0, 0];
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
    return [p.x, p.y];
  };
  // Snaps to the pixel grid, which starts at the frame's corner. ⌘ (Ctrl) skips snapping.
  const snapTo = (v: number, origin: number) => Math.round((v - origin) / step) * step + origin;
  const snap = (p: Point, free: boolean): Point =>
    free ? [Number(p[0].toFixed(2)), Number(p[1].toFixed(2))] : [Number(snapTo(p[0], vx).toFixed(4)), Number(snapTo(p[1], vy).toFixed(4))];

  const startDrag = (event: ReactPointerEvent, drag: Drag) => {
    dragRef.current = drag;
    setHover(null);
    try {
      svgRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // No live pointer (a synthetic event) — the drag still works without capture.
    }
  };

  const onPointerMove = (event: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag) {
      if (tool === 'pen') setPenAim(aimPen(event));
      return;
    }
    const at = toSvg(event);
    if (drag.mode === 'pen') {
      // Pen: dragging from the point just placed pulls out its curve handles (a tenth of a pixel at a time;
      // Shift keeps them at 45° steps; ⌘ moves freely).
      const [ax, ay] = drag.anchor;
      if (!drag.started && Math.hypot(at[0] - ax, at[1] - ay) < unit * 3) return;
      drag.started = true;
      let [dx, dy] = [at[0] - ax, at[1] - ay];
      if (event.shiftKey) {
        const len = Math.hypot(dx, dy);
        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        [dx, dy] = [len * Math.cos(ang), len * Math.sin(ang)];
      }
      const tenth = step / 10;
      const r = (v: number) => (free(event) ? Number(v.toFixed(4)) : Number((Math.round(v / tenth) * tenth).toFixed(4)));
      const out: Point = [r(ax + dx), r(ay + dy)];
      setPenHandle({ anchor: drag.anchor, out });
      onPenBend(out);
      return;
    }
    if (!drag.started) {
      // A few pixels of slack, so a click never nudges anything.
      if (Math.hypot(at[0] - drag.from[0], at[1] - drag.from[1]) < unit * 3) return;
      drag.base = onBeginEdit();
      drag.started = true;
      if (drag.mode === 'move') {
        // Like Figma: the shapes' top-left corner lands on the pixel grid, not just the move distance.
        const b = selectionBounds(doc, drag.ids);
        drag.anchor = b ? [b[0], b[1]] : undefined;
        drag.size = b ? [b[2] - b[0], b[3] - b[1]] : undefined;
        drag.targets = targetsFor(drag.ids);
        drag.boxes = boxesFor(drag.ids);
        // Option-drag, like Figma: leave the originals and drag a copy.
        if (event.altKey) {
          const copy = duplicateNodes(drag.base, drag.ids);
          if (copy.select?.length) {
            drag.base = copy.source;
            drag.ids = copy.select;
            onSelect({ ids: copy.select, point: null });
          }
        }
      } else if (drag.mode === 'point') {
        drag.targets = withPoints(targetsFor([drag.id]), [{ id: drag.id, key: drag.key }, ...(drag.glued ?? [])]);
        if (!drag.control && drag.start) drag.pieces = piecesFor([drag.start]);
      } else if (drag.mode === 'points') {
        drag.targets = withPoints(targetsFor([...new Set(drag.list.map((m) => m.id))]), drag.list);
        const posOf = (m: { id: number; key: string }) => (doc.nodes[m.id] ? shapeHandles(doc.nodes[m.id]).find((h) => h.key === m.key)?.at : undefined);
        drag.pieces = piecesFor(drag.list.map(posOf).filter((q): q is Point => !!q));
      } else if (drag.mode === 'scale')
        drag.targets = withPoints(
          targetsFor(drag.ids),
          drag.points ?? drag.ids.flatMap((id) => (doc.nodes[id] ? shapeHandles(doc.nodes[id]).map((h) => ({ id, key: h.key })) : [])),
        );
      else if (drag.mode === 'draw') drag.targets = withPoints(targetsFor([]), []);
    }
    const tol = unit * 6; // pull to a guide within 6 screen pixels
    const fx = (n: number) => Number(n.toFixed(4));
    if (drag.mode === 'draw') {
      const a0 = drag.from;
      const b = snap(at, free(event));
      setGuides(!free(event) && !event.shiftKey && drag.targets ? alignPoint(b, drag.targets) : []);
      let dx = b[0] - a0[0];
      let dy = b[1] - a0[1];
      // Shift: a square or circle, or a line at a 45° step. Option: drawn from the centre. Like Figma.
      if (event.shiftKey) {
        if (drag.kind === 'line') {
          // Straight across, straight down, or at 45°, keeping the end on the pixel grid.
          const step = Math.round(Math.atan2(Math.abs(dy), Math.abs(dx)) / (Math.PI / 4));
          if (step === 0) dy = 0;
          else if (step === 2) dx = 0;
          else {
            const m = Math.max(Math.abs(dx), Math.abs(dy));
            dx = (dx < 0 ? -1 : 1) * m;
            dy = (dy < 0 ? -1 : 1) * m;
          }
        } else {
          const m = Math.max(Math.abs(dx), Math.abs(dy));
          dx = (dx < 0 ? -1 : 1) * m;
          dy = (dy < 0 ? -1 : 1) * m;
        }
      }
      const a: Point = event.altKey ? [a0[0] - dx, a0[1] - dy] : a0;
      const result = addShape(drag.base, drag.kind, a, [a0[0] + dx, a0[1] + dy]);
      drag.select = result.select;
      onLive(result.source);
      return;
    }
    if (drag.mode === 'scale') {
      // Resize from a side or corner of the selection box. Shift keeps the proportions, Option resizes from the
      // centre, like Figma. The dragged edge lands on the pixel grid.
      const p = snap(at, free(event));
      const h = drag.handle;
      setGuides(
        !free(event) && !event.shiftKey && !event.altKey && drag.targets
          ? alignPoint(p, drag.targets, { x: h.includes('w') || h.includes('e'), y: h.includes('n') || h.includes('s') })
          : [],
      );
      const [bx1, by1, bx2, by2] = drag.box;
      const w0 = bx2 - bx1;
      const h0 = by2 - by1;
      const cx = (bx1 + bx2) / 2;
      const cy = (by1 + by2) / 2;
      let [x1, y1, x2, y2] = drag.box;
      if (h.includes('w')) x1 = p[0];
      if (h.includes('e')) x2 = p[0];
      if (h.includes('n')) y1 = p[1];
      if (h.includes('s')) y2 = p[1];
      if (event.altKey) {
        if (h.includes('w')) x2 = 2 * cx - x1;
        if (h.includes('e')) x1 = 2 * cx - x2;
        if (h.includes('n')) y2 = 2 * cy - y1;
        if (h.includes('s')) y1 = 2 * cy - y2;
      }
      if (event.shiftKey && w0 > 1e-9 && h0 > 1e-9) {
        const horiz = h.includes('w') || h.includes('e');
        const vert = h.includes('n') || h.includes('s');
        const k = horiz && vert ? Math.max((x2 - x1) / w0, (y2 - y1) / h0) : horiz ? (x2 - x1) / w0 : (y2 - y1) / h0;
        const nw = w0 * k;
        const nh = h0 * k;
        // The side opposite the handle stays put (or the centre, with Option).
        if (event.altKey || !horiz) [x1, x2] = [cx - nw / 2, cx + nw / 2];
        else if (h.includes('w')) x1 = x2 - nw;
        else x2 = x1 + nw;
        if (event.altKey || !vert) [y1, y2] = [cy - nh / 2, cy + nh / 2];
        else if (h.includes('n')) y1 = y2 - nh;
        else y2 = y1 + nh;
      }
      const min = step;
      const w = Math.max(min, x2 - x1);
      const hh = Math.max(min, y2 - y1);
      if (x2 - x1 < min && h.includes('w')) x1 = x2 - min;
      if (y2 - y1 < min && h.includes('n')) y1 = y2 - min;
      if (drag.points) {
        // Picked points: each keeps its place in the box as the box resizes (flat sides stay flat).
        const sx = w0 > 1e-9 ? (x2 - x1) / w0 : 1;
        const sy = h0 > 1e-9 ? (y2 - y1) / h0 : 1;
        onLive(transformPointsIn(drag.base, drag.points, ([px, py]) => [x1 + (px - bx1) * sx, y1 + (py - by1) * sy]));
        return;
      }
      onLive(setSelectionBox(drag.base, drag.ids, { x: fx(x1), y: fx(y1), w: fx(w), h: fx(hh) }));
      return;
    }
    if (drag.mode === 'rotate') {
      // Turn about the selection's centre; Shift steps by 15°, like Figma.
      let deg = (Math.atan2(at[1] - drag.center[1], at[0] - drag.center[0]) * 180) / Math.PI - drag.start;
      deg = ((((deg + 180) % 360) + 360) % 360) - 180;
      deg = event.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
      if (drag.points) {
        const [cx, cy] = drag.center;
        const r = (deg * Math.PI) / 180;
        const [co, si] = [Math.cos(r), Math.sin(r)];
        onLive(
          deg
            ? transformPointsIn(drag.base, drag.points, ([px, py]) => [cx + (px - cx) * co - (py - cy) * si, cy + (px - cx) * si + (py - cy) * co])
            : drag.base,
        );
      } else onLive(deg ? rotateNodes(drag.base, drag.ids, deg) : drag.base);
      setTurn(deg);
      return;
    }
    if (drag.mode === 'radius') {
      // Corner radius: how far the dot is pulled in from its corner, on the pixel grid unless ⌘ is held.
      const along = ((at[0] - drag.corner[0]) * drag.dir[0] + (at[1] - drag.corner[1]) * drag.dir[1]) / 2;
      let rr = Math.min(drag.max, Math.max(0, along));
      if (!free(event)) rr = Math.min(drag.max, Math.round(rr / step) * step);
      onLive(setAttrsOn(drag.base, [drag.id], { rx: rr ? String(fx(rr)) : null, ry: null }));
      return;
    }
    if (drag.mode === 'points') {
      // The grabbed point lands on the pixel grid; the rest keep their distance to it.
      const p = snap([drag.grabbed[0] + at[0] - drag.from[0], drag.grabbed[1] + at[1] - drag.from[1]], free(event));
      const way = event.shiftKey ? straighten(p, drag.grabbed) : null;
      const lined = !free(event) && way !== 'd' && drag.targets ? alignPoint(p, drag.targets, { x: way !== 'y', y: way !== 'x' }) : [];
      setGuides(lined);
      // Not lined up with anything: stick to a path line within reach, like Figma.
      const stick =
        !lined.length && !way && !free(event) && drag.pieces
          ? nearestOnLines([drag.grabbed[0] + at[0] - drag.from[0], drag.grabbed[1] + at[1] - drag.from[1]], drag.pieces, tol)
          : null;
      if (stick) [p[0], p[1]] = [fx(stick[0]), fx(stick[1])];
      setOnLine(stick ? [p[0], p[1]] : null);
      onLive(movePointsIn(drag.base, drag.list, p[0] - drag.grabbed[0], p[1] - drag.grabbed[1]));
      return;
    }
    if (drag.mode === 'point') {
      // Points land on the pixel grid; curve handles move smoothly (a tenth of a pixel), like Figma, so a short
      // drag always bends the curve even zoomed right in.
      const tenth = step / 10;
      const p: Point = drag.control && !free(event) ? [fx(Math.round(at[0] / tenth) * tenth), fx(Math.round(at[1] / tenth) * tenth)] : snap(at, free(event));
      // Shift: a point moves straight from where it was; a curve handle turns in 45° steps round its point.
      let way: 'x' | 'y' | 'd' | null = null;
      if (event.shiftKey && drag.start) {
        if (drag.control) {
          const [ax, ay] = drag.start;
          const len = Math.hypot(p[0] - ax, p[1] - ay);
          const ang = Math.round(Math.atan2(p[1] - ay, p[0] - ax) / (Math.PI / 4)) * (Math.PI / 4);
          [p[0], p[1]] = [fx(ax + len * Math.cos(ang)), fx(ay + len * Math.sin(ang))];
          way = 'd';
        } else way = straighten(p, drag.start);
      }
      const lined = !free(event) && way !== 'd' && drag.targets ? alignPoint(p, drag.targets, { x: way !== 'y', y: way !== 'x' }) : [];
      setGuides(lined);
      // Not lined up with anything: stick to a path line within reach, like Figma.
      const stick = !lined.length && !way && !free(event) && drag.pieces ? nearestOnLines(at, drag.pieces, tol) : null;
      if (stick) [p[0], p[1]] = [fx(stick[0]), fx(stick[1])];
      setOnLine(stick ? [p[0], p[1]] : null);
      let out = moveHandleIn(drag.base, drag.id, drag.key, p);
      const tw = drag.twin;
      if (tw && !event.altKey) {
        const [dx, dy] = [p[0] - tw.anchor[0], p[1] - tw.anchor[1]];
        const d = Math.hypot(dx, dy);
        if (d > 1e-6) out = moveHandleIn(out, drag.id, tw.key, [fx(tw.anchor[0] - (dx / d) * tw.len), fx(tw.anchor[1] - (dy / d) * tw.len)]);
      }
      for (const g of drag.glued ?? []) out = moveHandleIn(out, g.id, g.key, p);
      onLive(out);
    } else {
      const raw: Point = [at[0] - drag.from[0], at[1] - drag.from[1]];
      // Shift keeps the move straight (horizontal or vertical), like Figma.
      if (event.shiftKey) raw[Math.abs(raw[0]) >= Math.abs(raw[1]) ? 1 : 0] = 0;
      let d: Point;
      const next: Guide[] = [];
      const even: Gap[] = [];
      if (free(event) || !drag.anchor) d = snap(raw, free(event));
      else {
        const [ax, ay] = drag.anchor;
        d = [fx(snapTo(ax + raw[0], vx) - ax), fx(snapTo(ay + raw[1], vy) - ay)];
        if (drag.size && drag.targets) {
          const [w, h] = drag.size;
          const x = ax + d[0];
          const y = ay + d[1];
          const gx = nearest([x, x + w / 2, x + w], drag.targets.xs, tol);
          const gy = nearest([y, y + h / 2, y + h], drag.targets.ys, tol);
          if (gx) d[0] = fx(d[0] + gx.shift);
          if (gy) d[1] = fx(d[1] + gy.shift);
          const nx = ax + d[0];
          const ny = ay + d[1];
          if (gx) next.push({ x1: gx.line.v, y1: Math.min(gx.line.lo, ny), x2: gx.line.v, y2: Math.max(gx.line.hi, ny + h) });
          if (gy) next.push({ x1: Math.min(gy.line.lo, nx), y1: gy.line.v, x2: Math.max(gy.line.hi, nx + w), y2: gy.line.v });
          // Equal spacing, like Figma: between two neighbours, or the same gap as the next pair along.
          if (drag.boxes) {
            // Already lined up with an edge: still mark the gaps when they happen to be equal there.
            const sx = evenSpacing([ax + d[0], ay + d[1], ax + d[0] + w, ay + d[1] + h], drag.boxes, 'x', gx ? 1e-6 : tol);
            if (sx) {
              d[0] = fx(d[0] + sx.shift);
              even.push(...sx.gaps);
            }
          }
          if (drag.boxes) {
            // Already lined up with an edge: still mark the gaps when they happen to be equal there.
            const sy = evenSpacing([ax + d[0], ay + d[1], ax + d[0] + w, ay + d[1] + h], drag.boxes, 'y', gy ? 1e-6 : tol);
            if (sy) {
              d[1] = fx(d[1] + sy.shift);
              even.push(...sy.gaps);
            }
          }
        }
      }
      if (event.shiftKey) d[Math.abs(raw[0]) >= Math.abs(raw[1]) ? 1 : 0] = 0;
      setGuides(next);
      // Shift may have put one axis back; its gaps no longer hold.
      setGaps(even.filter((g) => (g.y1 === g.y2 ? d[0] !== 0 || !event.shiftKey : d[1] !== 0 || !event.shiftKey)));
      onLive(translateNodes(drag.base, drag.ids, d[0], d[1]));
    }
  };

  const endDrag = (event: ReactPointerEvent) => {
    const d = dragRef.current;
    setTurn(null);
    setPenHandle(null);
    if (d?.mode === 'draw') {
      if (d.started) onDrawn?.(d.select ?? []);
      else {
        // A click without dragging adds the shape at a third of the icon's size, like Figma's default shape.
        const size = Math.max(snapStep(doc), Math.round(vw / 3));
        const end: Point = d.kind === 'line' ? [d.from[0] + size, d.from[1]] : [d.from[0] + size, d.from[1] + size];
        const result = addShape(onBeginEdit(), d.kind, d.from, end);
        onLive(result.source);
        onDrawn?.(result.select ?? []);
      }
    }
    if (dragRef.current && svgRef.current?.hasPointerCapture(event.pointerId)) {
      svgRef.current.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setGuides([]);
    setGaps([]);
    setOnLine(null);
  };

  /** Makes a path point smooth or sharp (toggles when `smooth` is left out), like Figma. */
  const setSmooth = (node: SvgNode, key: string, smooth?: boolean) => {
    if (node.tag !== 'path' || !key.endsWith(':end')) return false;
    const d0 = attr(node, 'd') ?? '';
    const index = Number(key.split(':')[0]);
    const d = setPointSmooth(d0, index, smooth ?? !isSmoothPoint(d0, index));
    if (!d || d === d0) return false;
    onLive(setAttrsOn(onBeginEdit(), [node.id], { d }));
    onSelect({ ids: selection.ids.includes(node.id) ? selection.ids : [node.id], point: { id: node.id, key } });
    return true;
  };

  const onHandleDown = (event: ReactPointerEvent, node: SvgNode, key: string) => {
    if (tool !== 'select' || event.button !== 0) return;
    event.stopPropagation();
    const from = toSvg(event);
    if (vt && event.shiftKey) {
      // Editing points: Shift-click adds a point to the picked points, or takes it out, like Figma.
      const cur = selection.points ?? (selection.point ? [selection.point] : []);
      const has = cur.some((p) => p.id === node.id && p.key === key);
      const next = has ? cur.filter((p) => !(p.id === node.id && p.key === key)) : [...cur, { id: node.id, key }];
      onSelect({ ids: [...new Set([...selection.ids, node.id])], point: next[next.length - 1] ?? null, points: next.length > 1 ? next : undefined });
      return;
    }
    if (vt && event.altKey && shapeHandles(node).find((h) => h.key === key)?.kind === 'point') {
      // Option-click a point: its curve handles go, so it's a sharp corner, like Figma.
      setSmooth(node, key, false);
      return;
    }
    if (event.shiftKey) {
      // Shift-click selects the whole element (and drags it).
      onSelect({ ids: [node.id], point: null });
      startDrag(event, { mode: 'move', base: doc.source, ids: [node.id], started: false, from });
      return;
    }
    // Like Figma: on a shape that isn't picked yet, the first click picks the shape (or its group) and drags it;
    // its points are picked once the shape is (or in point editing).
    if (!vt && !selected.has(node.id)) return onShapeDown(event, node);
    // Grabbing one of several drag-selected points moves them all together.
    const group = selection.points ?? [];
    if (group.length > 1 && group.some((p) => p.id === node.id && p.key === key)) {
      const grabbed = shapeHandles(node).find((h) => h.key === key)?.at ?? from;
      startDrag(event, { mode: 'points', base: doc.source, list: gluedPoints(doc, group), grabbed, started: false, from });
      return;
    }
    onSelect({ ids: [node.id], point: { id: node.id, key } });
    // Points stacked on this one (a line's end on a ring's point) move with it, so they stay joined.
    const glued = gluedPoints(doc, [{ id: node.id, key }]).slice(1);
    const handles = shapeHandles(node);
    const me = handles.find((h) => h.key === key);
    const control = me?.kind === 'control';
    startDrag(event, {
      mode: 'point',
      base: doc.source,
      id: node.id,
      key,
      started: false,
      from,
      glued,
      control,
      start: control ? me?.anchor : me?.at,
      twin: smoothTwin(node.tag, handles, me),
    });
  };

  /**
   * Editing points, like Figma: double-click a point to switch it between sharp and smooth, or a line of a picked
   * path to add a point there. Says whether it did either.
   */
  const pointDoubleClick = (e: { clientX: number; clientY: number }) => {
    const at = toSvg(e);
    const near = unit * 7;
    const paths = selection.ids.map((id) => doc.nodes[id]).filter((n): n is SvgNode => n?.tag === 'path' && !locked.has(n.id));
    for (const n of paths) {
      const h = shapeHandles(n).find((q) => q.kind === 'point' && Math.hypot(q.at[0] - at[0], q.at[1] - at[1]) <= near);
      if (h) return setSmooth(n, h.key) || true;
    }
    let best: { id: number; pc: Piece; t: number; dist: number } | null = null;
    for (const n of paths) {
      for (const pc of piecesOf(pathSegs(doc, n.id))) {
        const hit = nearestOn(pc, at);
        if (hit.dist <= near && (!best || hit.dist < best.dist)) best = { id: n.id, pc, t: hit.t, dist: hit.dist };
      }
    }
    if (!best) return false;
    const spot = pointOn(best.pc, best.t);
    const src = setPathSegs(onBeginEdit(), best.id, insertPointAt(pathSegs(doc, best.id), best.pc.index, best.t).segs);
    onLive(src);
    // Pick the new point.
    const node = parseSvg(src).nodes[best.id];
    const made = node && shapeHandles(node).find((q) => q.kind === 'point' && Math.hypot(q.at[0] - spot[0], q.at[1] - spot[1]) < 1e-3);
    onSelect({ ids: selection.ids, point: made ? { id: best.id, key: made.key } : null });
    return true;
  };

  /**
   * Editing points with Move, like Figma: pressing a line of a picked path picks the two points at its ends and
   * drags them together (Shift adds them to the picked points). Says whether it did.
   */
  const grabSegment = (event: ReactPointerEvent, node: SvgNode) => {
    if (vt !== 'move' || node.tag !== 'path' || !selected.has(node.id) || locked.has(node.id)) return false;
    const at = toSvg(event);
    let best: { pc: Piece; dist: number } | null = null;
    for (const pc of piecesOf(pathSegs(doc, node.id))) {
      const hit = nearestOn(pc, at);
      if (hit.dist <= unit * 6 && (!best || hit.dist < best.dist)) best = { pc, dist: hit.dist };
    }
    if (!best) return false;
    const pts = shapeHandles(node).filter((h) => h.kind === 'point');
    const keyAt = (q: Point) => pts.find((h) => Math.hypot(h.at[0] - q[0], h.at[1] - q[1]) < 1e-6)?.key;
    const keys = [keyAt(best.pc.p0), keyAt(best.pc.p3)].filter((k): k is string => !!k);
    if (!keys.length) return false;
    const ends = [...new Set(keys)].map((key) => ({ id: node.id, key }));
    const cur = event.shiftKey ? (selection.points ?? (selection.point ? [selection.point] : [])) : [];
    const list = [...cur.filter((p) => !ends.some((e) => e.id === p.id && e.key === p.key)), ...ends];
    onSelect({ ids: selection.ids, point: list[list.length - 1], points: list.length > 1 ? list : undefined });
    startDrag(event, { mode: 'points', base: doc.source, list: gluedPoints(doc, list), grabbed: best.pc.p0, started: false, from: at });
    return true;
  };

  const onShapeDown = (event: ReactPointerEvent, node: SvgNode) => {
    if (tool !== 'select' || event.button !== 0) return;
    event.stopPropagation();
    if (grabSegment(event, node)) return;
    let ids = selection.ids;
    // Like Figma, a click picks the shape's whole group; once inside a group (one of its shapes picked alone),
    // clicks pick single shapes in it.
    // ⌘-click (Ctrl on Windows) picks the shape itself, straight through its groups, like Figma's deep select.
    const pickIds = event.metaKey || event.ctrlKey ? [node.id] : clickPick(doc, selection.ids, node.id);
    if (event.shiftKey) ids = selected.has(node.id) ? ids.filter((id) => !pickIds.includes(id)) : [...new Set([...ids, ...pickIds])];
    else if (!selected.has(node.id) || selection.point) ids = pickIds;
    onSelect({ ids, point: null });
    if (ids.includes(node.id)) {
      startDrag(event, { mode: 'move', base: doc.source, ids, started: false, from: toSvg(event) });
    }
  };

  // Stable callbacks for the memoised per-shape layers below; they always call the latest handler.
  const latest = useRef({ onHandleDown, onShapeDown });
  useLayoutEffect(() => {
    latest.current = { onHandleDown, onShapeDown };
  });
  const handleDown = useCallback((e: ReactPointerEvent, n: SvgNode, key: string) => latest.current.onHandleDown(e, n, key), []);
  const shapeDown = useCallback((e: ReactPointerEvent, n: SvgNode) => latest.current.onShapeDown(e, n), []);

  const onBackgroundDown = (event: ReactPointerEvent) => {
    if (event.button !== 0 || tool === 'hand') return;
    if (isDraw(tool)) {
      event.stopPropagation();
      startDrag(event, { mode: 'draw', kind: tool, base: doc.source, from: snap(toSvg(event), free(event)), started: false });
      return;
    }
    if (tool === 'text') {
      // Logos: a click places text there (its top-left corner), like Illustrator's type tool.
      event.stopPropagation();
      onTextClick?.(snap(toSvg(event), free(event)));
      return;
    }
    if (tool === 'pen') {
      event.stopPropagation();
      // Clicking near the first point of the path being drawn lands exactly on it, so the path can close.
      const first = penFirst(toSvg(event));
      if (first) {
        onPenClick(first);
        return;
      }
      const point = aimPen(event).at;
      setPenAim(null);
      onPenClick(point);
      // Keep holding and drag to pull out curve handles, like Figma's pen.
      startDrag(event, { mode: 'pen', anchor: point, started: false });
      return;
    }
    // A click inside the frame selects the frame; the margin around it deselects. The press goes on to the
    // viewport, which draws the drag-select box (Shift keeps the current selection).
    const [x, y] = toSvg(event);
    if (!event.shiftKey) onSelect(x >= vx && x <= vx + vw && y >= vy && y <= vy + vh ? FRAME_SELECTION : EMPTY_SELECTION);
  };

  /*
   * The selection box, like Figma's: drag a side or corner to resize, just outside a corner to rotate, and the dots
   * inside a rectangle's corners to round them. Points drawn on top still win where they sit on the box.
   */
  let transformBox: React.ReactNode = null;
  const boxIds = selection.ids.filter((id) => doc.nodes[id] && !locked.has(id));
  const onlyLine = boxIds.length === 1 && doc.nodes[boxIds[0]].tag === 'line';
  // Several picked points get a box of their own in point editing, like Figma: resize or turn just those points.
  const boxPoints = tool === 'select' && vt === 'move' && (selection.points?.length ?? 0) > 1 ? selection.points! : null;
  const pointsBox = (() => {
    if (!boxPoints) return null;
    const at = boxPoints
      .map((p) => (doc.nodes[p.id] ? shapeHandles(doc.nodes[p.id]).find((h) => h.key === p.key)?.at : undefined))
      .filter((q): q is Point => !!q);
    if (at.length < 2) return null;
    const xs = at.map((q) => q[0]);
    const ys = at.map((q) => q[1]);
    const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
    return b[2] - b[0] > 1e-9 || b[3] - b[1] > 1e-9 ? b : null;
  })();
  const bb =
    pointsBox ??
    (tool === 'select' && !vt && boxIds.length && !onlyLine && !selection.point && !selection.points?.length ? selectionBounds(doc, boxIds) : null);
  const boxPts = pointsBox ? (boxPoints ?? undefined) : undefined;
  // A lone line has no box, but still gets its W × H under it (Figma shows e.g. "12 × 0" for a flat line).
  const lineBox = !bb && onlyLine && tool === 'select' && !vt && !selection.point && !selection.points?.length ? selectionBounds(doc, boxIds) : null;
  if (lineBox) {
    const per = ((doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw) / vw;
    const line = doc.nodes[boxIds[0]];
    const sw = inherited(doc, line, 'stroke') !== 'none' ? parseFloat(inherited(doc, line, 'stroke-width') ?? '1') || 0 : 0;
    const text = `${fmt((lineBox[2] - lineBox[0]) * per, 2)} × ${fmt((lineBox[3] - lineBox[1]) * per, 2)}`;
    transformBox = <SizePill x={(lineBox[0] + lineBox[2]) / 2} y={lineBox[3] + sw / 2 + unit * 8} unit={unit} text={text} />;
  }
  if (bb) {
    const [x1, y1, x2, y2] = bb;
    const w = x2 - x1;
    const h = y2 - y1;
    const hs = unit * 7;
    const tiny = w / unit < 24 || h / unit < 24;
    const begin = (e: ReactPointerEvent, drag: Drag) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      startDrag(e, drag);
    };
    const handles: { k: string; at: Point; cur: string }[] = [
      { k: 'nw', at: [x1, y1] as Point, cur: 'nwse' },
      { k: 'ne', at: [x2, y1] as Point, cur: 'nesw' },
      { k: 'se', at: [x2, y2] as Point, cur: 'nwse' },
      { k: 'sw', at: [x1, y2] as Point, cur: 'nesw' },
      ...(tiny
        ? []
        : [
            { k: 'n', at: [(x1 + x2) / 2, y1] as Point, cur: 'ns' },
            { k: 'e', at: [x2, (y1 + y2) / 2] as Point, cur: 'ew' },
            { k: 's', at: [(x1 + x2) / 2, y2] as Point, cur: 'ns' },
            { k: 'w', at: [x1, (y1 + y2) / 2] as Point, cur: 'ew' },
          ]),
    ].filter((hd) => (w > 1e-9 || !/[we]/.test(hd.k)) && (h > 1e-9 || !/[ns]/.test(hd.k)));
    const center: Point = [(x1 + x2) / 2, (y1 + y2) / 2];
    const single = !boxPts && boxIds.length === 1 ? doc.nodes[boxIds[0]] : null;
    const rect = single?.tag === 'rect' && !attr(single, 'transform') ? single : null;
    // Corner-radius dots: only on a plain rectangle big enough on screen to grab them.
    let dots: { at: Point; corner: Point; dir: Point }[] = [];
    let maxRadius = 0;
    if (rect && w / unit >= 40 && h / unit >= 40) {
      maxRadius = Math.min(w, h) / 2;
      const rx = Math.min(maxRadius, parseFloat(attr(rect, 'rx') ?? attr(rect, 'ry') ?? '0') || 0);
      const d = Math.min(maxRadius, Math.max(rx, unit * 14));
      dots = (
        [
          [
            [x1, y1],
            [1, 1],
          ],
          [
            [x2, y1],
            [-1, 1],
          ],
          [
            [x2, y2],
            [-1, -1],
          ],
          [
            [x1, y2],
            [1, -1],
          ],
        ] as [Point, Point][]
      ).map(([corner, dir]) => ({ corner, dir, at: [corner[0] + dir[0] * d, corner[1] + dir[1] * d] }));
    }
    const rectId = rect?.id ?? -1;
    const onRadiusDown = (e: ReactPointerEvent<SVGCircleElement>) => {
      const dot = dots[Number(e.currentTarget.dataset.corner)];
      if (dot) begin(e, { mode: 'radius', base: doc.source, id: rectId, corner: dot.corner, dir: dot.dir, max: maxRadius, started: false, from: toSvg(e) });
    };
    transformBox = (
      <g className="mvs-tbox">
        <rect x={x1} y={y1} width={Math.max(w, 0)} height={Math.max(h, 0)} className="mvs-tbox-line" vectorEffect="non-scaling-stroke" pointerEvents="none" />
        {/* W × H under the box, like Figma's; it updates live while resizing. */}
        {(() => {
          const px = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw;
          const per = px / vw;
          // While turning it shows the angle instead, like Figma.
          const text = turn !== null ? `${turn}°` : `${fmt(Math.abs(w) * per, 2)} × ${fmt(Math.abs(h) * per, 2)}`;
          const cx = (x1 + x2) / 2;
          // Below the stroke too, not just the outline, so it never sits on the drawing.
          const sw = Math.max(
            0,
            ...boxIds.map(
              (id) => parseFloat(inherited(doc, doc.nodes[id], 'stroke') !== 'none' ? (inherited(doc, doc.nodes[id], 'stroke-width') ?? '1') : '0') || 0,
            ),
          );
          const ty = Math.max(y1, y2) + sw / 2 + unit * 8;
          return <SizePill x={cx} y={ty} unit={unit} text={text} />;
        })()}
        {/* Rotate zones sit just outside each corner. */}
        {[
          [x1, y1, -1, -1],
          [x2, y1, 1, -1],
          [x2, y2, 1, 1],
          [x1, y2, -1, 1],
        ].map(([cx, cy, sx, sy], i) => (
          <circle
            key={`rot${i}`}
            cx={cx + sx * unit * 9}
            cy={cy + sy * unit * 9}
            r={unit * 10}
            className="mvs-tbox-rotate"
            onPointerDown={(e) => {
              const from = toSvg(e);
              begin(e, {
                mode: 'rotate',
                base: doc.source,
                ids: boxIds,
                points: boxPts,
                center,
                start: (Math.atan2(from[1] - center[1], from[0] - center[0]) * 180) / Math.PI,
                started: false,
                from,
              });
            }}
          />
        ))}
        {handles.map((hd) => (
          <rect
            key={hd.k}
            x={hd.at[0] - hs / 2}
            y={hd.at[1] - hs / 2}
            width={hs}
            height={hs}
            className="mvs-tbox-handle"
            data-cur={hd.cur}
            vectorEffect="non-scaling-stroke"
            onPointerDown={(e) =>
              begin(e, { mode: 'scale', base: doc.source, ids: boxIds, box: [x1, y1, x2, y2], handle: hd.k, started: false, from: toSvg(e), points: boxPts })
            }
          />
        ))}
        {rect &&
          dots.map((dot, i) => (
            <circle key={`rad${i}`} cx={dot.at[0]} cy={dot.at[1]} r={unit * 4} className="mvs-tbox-radius" data-corner={i} onPointerDown={onRadiusDown} />
          ))}
      </g>
    );
  }

  /*
   * Option-hover measuring: red lines and pixel distances from the selection to the shape under the pointer, or to
   * the icon's edges when the pointer is on nothing.
   */
  let measure: React.ReactNode = null;
  if (measuring && bb && tool === 'select') {
    const target = hover !== null && !selection.ids.includes(hover) && doc.nodes[hover] ? selectionBounds(doc, [hover]) : ([vx, vy, vx + vw, vy + vh] as const);
    if (target) {
      const [sx1, sy1, sx2, sy2] = bb;
      const [tx1, ty1, tx2, ty2] = target;
      const perPx = ((doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw) / vw;
      const lines: { x1: number; y1: number; x2: number; y2: number }[] = [];
      const midY = (Math.max(sy1, ty1) + Math.min(sy2, ty2)) / 2;
      const midX = (Math.max(sx1, tx1) + Math.min(sx2, tx2)) / 2;
      const overlapY = Math.min(sy2, ty2) > Math.max(sy1, ty1);
      const overlapX = Math.min(sx2, tx2) > Math.max(sx1, tx1);
      const cy = overlapY ? midY : (sy1 + sy2) / 2;
      const cx = overlapX ? midX : (sx1 + sx2) / 2;
      // Side by side: the gap between them. One inside the other: the gap to each side.
      if (tx2 <= sx1) lines.push({ x1: tx2, y1: cy, x2: sx1, y2: cy });
      else if (tx1 >= sx2) lines.push({ x1: sx2, y1: cy, x2: tx1, y2: cy });
      else {
        // Overlapping across: the gap between the left edges and between the right edges.
        if (tx1 !== sx1) lines.push({ x1: Math.min(tx1, sx1), y1: cy, x2: Math.max(tx1, sx1), y2: cy });
        if (tx2 !== sx2) lines.push({ x1: Math.min(tx2, sx2), y1: cy, x2: Math.max(tx2, sx2), y2: cy });
      }
      if (ty2 <= sy1) lines.push({ x1: cx, y1: ty2, x2: cx, y2: sy1 });
      else if (ty1 >= sy2) lines.push({ x1: cx, y1: sy2, x2: cx, y2: ty1 });
      else {
        if (ty1 !== sy1) lines.push({ x1: cx, y1: Math.min(ty1, sy1), x2: cx, y2: Math.max(ty1, sy1) });
        if (ty2 !== sy2) lines.push({ x1: cx, y1: Math.min(ty2, sy2), x2: cx, y2: Math.max(ty2, sy2) });
      }
      const fs = unit * 11;
      measure = (
        <g className="mvs-measure" pointerEvents="none">
          {hover !== null && <rect x={tx1} y={ty1} width={tx2 - tx1} height={ty2 - ty1} className="mvs-measure-box" vectorEffect="non-scaling-stroke" />}
          {lines
            .filter((l) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1) > 1e-6)
            .map((l, i) => {
              const v = Math.hypot(l.x2 - l.x1, l.y2 - l.y1) * perPx;
              const text = String(Number(v.toFixed(2)));
              const tw = (text.length * 6.6 + 10) * unit;
              const mx = (l.x1 + l.x2) / 2;
              const my = (l.y1 + l.y2) / 2;
              const flat = l.y1 === l.y2;
              const lx = flat ? mx - tw / 2 : mx + unit * 6;
              const ly = flat ? my + unit * 6 : my - unit * 9;
              return (
                <g key={i}>
                  <line {...l} className="mvs-measure-line" vectorEffect="non-scaling-stroke" />
                  <rect x={lx} y={ly} width={tw} height={unit * 18} rx={unit * 4} className="mvs-measure-pill" />
                  <text x={lx + tw / 2} y={ly + unit * 12.5} fontSize={fs} textAnchor="middle" className="mvs-measure-text">
                    {text}
                  </text>
                </g>
              );
            })}
        </g>
      );
    }
  }

  // One grid square per pixel of the exported icon (its width, not the viewBox), so the frame's grid
  // matches the canvas pixel grid at any size. Very large icons step a few pixels per line.
  const iconPx = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw;
  const grid = useMemo(() => {
    if (!showGrid) return null;
    const lines: { k: string; x1: number; y1: number; x2: number; y2: number; strong: boolean }[] = [];
    const g = (vw / iconPx) * Math.max(1, Math.ceil(iconPx / 128));
    for (let i = 0; i <= Math.round(vw / g); i++) {
      const x = vx + i * g;
      lines.push({ k: `v${i}`, x1: x, y1: vy, x2: x, y2: vy + vh, strong: i % 4 === 0 });
    }
    for (let i = 0; i <= Math.round(vh / g); i++) {
      const y = vy + i * g;
      lines.push({ k: `h${i}`, x1: vx, y1: y, x2: vx + vw, y2: y, strong: i % 4 === 0 });
    }
    // Built once per grid size, so dragging never re-creates hundreds of lines.
    return lines.map(({ k, strong, ...l }) => (
      <line key={k} {...l} className={strong ? 'mvs-grid mvs-grid--strong' : 'mvs-grid'} vectorEffect="non-scaling-stroke" />
    ));
  }, [showGrid, vx, vy, vw, vh, iconPx]);

  const strokeOf = (node: SvgNode) => {
    const sw = parseFloat(inherited(doc, node, 'stroke-width') ?? '1');
    return Number.isFinite(sw) ? sw : 1;
  };

  const look = rootLook(doc);
  const r = unit * 5.5;

  return (
    <svg
      ref={svgRef}
      className={`mvs-canvas${tool === 'pen' ? ' is-pen' : ''}${tool === 'text' ? ' is-text' : ''}${isDraw(tool) ? ' is-draw' : ''}${vt ? ` is-v-${vt}` : ''}`}
      style={{ width, height }}
      viewBox={`${vx - pad} ${vy - pad} ${vw + pad * 2} ${vh + pad * 2}`}
      onPointerDown={onBackgroundDown}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setPenAim(null)}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={(e) => {
        if (vt === 'move' && pointDoubleClick(e)) return;
        // Double-click a shape to edit its points, like Figma's vector edit mode. On a picked group it first goes
        // inside, picking just the shape clicked.
        // The press's drag holds the pointer, so the event may land on the canvas: look for the shape under it.
        const hit =
          (e.target as Element).closest<SVGElement>('[data-shape-id]') ??
          document
            .elementsFromPoint(e.clientX, e.clientY)
            .map((el) => el.closest<SVGElement>('[data-shape-id]'))
            .find((el): el is SVGElement => !!el);
        if (tool !== 'select' || !hit) return;
        const id = Number(hit.dataset.shapeId);
        // Point editing, like Figma: a double-click picks just the path under the pointer (even inside a group).
        if (vt) {
          if (doc.nodes[id] && !isLocked(doc, doc.nodes[id])) onSelect({ ids: [id], point: null });
          return;
        }
        const deeper = drillPick(doc, selection.ids, id);
        if (deeper) onSelect({ ids: deeper, point: null });
        else onEnterVector?.();
      }}
      role="application"
      aria-label="Icon canvas"
    >
      <rect x={vx} y={vy} width={vw} height={vh} className="mvs-canvas-board" />
      {grid}
      {showKeylines && (pixelSnap ? <Keylines x={vx} y={vy} w={vw} h={vh} /> : <LogoGrid x={vx} y={vy} w={vw} h={vh} />)}

      {/* Halo under each selected element. */}
      <g {...look} className="mvs-halos" pointerEvents="none">
        {doc.shapes
          .filter((n) => selected.has(n.id) && !grouped.has(n.id))
          .map((n) => (
            <ShapeGeometry
              key={n.id}
              node={n}
              fill="none"
              stroke="currentColor"
              strokeWidth={strokeOf(n) + unit * 10}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
      </g>

      {doc.root && (
        <g {...look} className="mvs-art" pointerEvents="none">
          {renderChildren(doc, doc.root)}
        </g>
      )}
      {typing && doc.nodes[typing.id] && (
        <TextTyping key={typing.id} node={doc.nodes[typing.id]} fresh={typing.fresh} onChange={typing.onChange} onDone={typing.onDone} />
      )}

      {/* Path line, like Figma: a thin accent line along each picked shape, drawn over the ink. */}
      <g {...look} pointerEvents="none">
        {doc.shapes
          .filter((n) => selected.has(n.id) && !grouped.has(n.id))
          .map((n) => (
            <ShapeGeometry key={`pl${n.id}`} node={n} className="mvs-path-line" fill="none" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
          ))}
      </g>

      {/* Hit areas: a wide invisible stroke per element. Locked layers can't be picked on the canvas. */}
      {tool === 'select' &&
        picking &&
        doc.shapes
          .filter((n) => !locked.has(n.id))
          .map((n) => (
            <HitArea
              key={`hit${n.id}`}
              sig={doc.source.slice(n.start, n.end)}
              node={n}
              isSel={selected.has(n.id)}
              width={Math.max(strokeOf(n), unit * 12)}
              inside={selected.has(n.id) || inherited(doc, n, 'fill') !== 'none'}
              onDown={shapeDown}
              onHover={setHover}
            />
          ))}
      {/* The pen's next piece, from the last point to the pointer, and the points it lines up with. Like Figma. */}
      {tool === 'pen' && penAim && !penHandle && (
        <g pointerEvents="none">
          {penFrom && <line x1={penFrom[0]} y1={penFrom[1]} x2={penAim.at[0]} y2={penAim.at[1]} className="mvs-pen-next" vectorEffect="non-scaling-stroke" />}
          {penAim.guides.map((g, i) => (
            <line key={i} {...g} className="mvs-guide" vectorEffect="non-scaling-stroke" />
          ))}
        </g>
      )}
      {/* The pen's curve handles while you drag them out: the out handle and its mirror, through the point. */}
      {penHandle && (
        <g className="mvs-handles is-selected" pointerEvents="none">
          <line
            x1={2 * penHandle.anchor[0] - penHandle.out[0]}
            y1={2 * penHandle.anchor[1] - penHandle.out[1]}
            x2={penHandle.out[0]}
            y2={penHandle.out[1]}
            className="mvs-handle-line is-active"
            vectorEffect="non-scaling-stroke"
          />
          {[penHandle.out, [2 * penHandle.anchor[0] - penHandle.out[0], 2 * penHandle.anchor[1] - penHandle.out[1]] as Point].map((p, i) => (
            <circle key={i} cx={p[0]} cy={p[1]} r={unit * 4} className="mvs-handle is-control" vectorEffect="non-scaling-stroke" />
          ))}
        </g>
      )}
      {/* Hover outline, like Figma: a thin accent line round the shape under the pointer. */}
      {/* Over a shape in a group, the whole group lights up with a box round it: a click picks the group. */}
      {tool === 'select' &&
        hoverIds.length > 0 &&
        hoverIds.map((id) => (
          <ShapeGeometry
            key={`hv${id}`}
            node={doc.nodes[id]}
            className="mvs-hover"
            fill="none"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        ))}
      {tool === 'select' && hoverBox && (
        <rect
          x={hoverBox[0]}
          y={hoverBox[1]}
          width={hoverBox[2] - hoverBox[0]}
          height={hoverBox[3] - hoverBox[1]}
          className="mvs-hover-box"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
      )}

      {vt && vt !== 'move' && (
        <VectorLayer
          doc={doc}
          selection={selection}
          tool={vt}
          unit={unit}
          step={step}
          area={[vx - pad, vy - pad, vw + pad * 2, vh + pad * 2]}
          toSvg={toSvg}
          onSelect={onSelect}
          onBeginEdit={onBeginEdit}
          onLive={onLive}
        />
      )}

      {transformBox}
      {measure}

      {showPoints &&
        // A selected rectangle, circle or ellipse is changed with the box, like Figma, so its points step aside.
        doc.shapes
          // A variable-width line's points are its outline's: it's changed with the Variable width tool instead.
          .filter((n) => !(bb && selected.has(n.id) && BOXED_TAGS.has(n.tag)) && !grouped.has(n.id) && attr(n, 'data-vw-d') === undefined)
          // Logos are busy (text, many curves): points show on the picked shape only, like Illustrator. Editable
          // text shows none: it's changed in the Text section until Create outlines.
          .filter((n) => (pixelSnap || selected.has(n.id)) && attr(n, TEXT_ATTR) === undefined)
          .map((n) => (
            <NodeHandles
              key={`h${n.id}`}
              sig={doc.source.slice(n.start, n.end)}
              node={n}
              isSel={selected.has(n.id)}
              activeKey={activeKeysFor(n.id)}
              r={r}
              passive={tool === 'hand' || isDraw(tool) || locked.has(n.id) || !picking}
              onDown={handleDown}
            />
          ))}
      {/* Smart guides while dragging, like Figma. */}
      {guides.map((g, i) => (
        <line key={i} {...g} className="mvs-guide" vectorEffect="non-scaling-stroke" pointerEvents="none" />
      ))}
      {/* Equal spacing marks while moving, like Figma: each equal gap with its size. */}
      {gaps.length > 0 && <GapMarks gaps={gaps} unit={unit} per={((doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw) / vw} />}
      {/* A dragged point stuck to a path line. */}
      {onLine && <circle cx={onLine[0]} cy={onLine[1]} r={unit * 5} className="mvs-on-line" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
      {/* Split's preview sits on top of everything, so every piece and its number can be seen. */}
      {splitGuide && <SplitGuide guide={splitGuide} unit={unit} step={step} />}
    </svg>
  );
}

/*
 * Per-shape layers, memoised on the shape's own source text (`sig`). While shapes are
 * dragged only the moving ones change, so every other shape's handles and hit area skip
 * re-rendering. That keeps dragging smooth in icons with many shapes and points.
 */
type HitProps = {
  sig: string;
  node: SvgNode;
  isSel: boolean;
  width: number;
  /** Grab it anywhere inside, not only on its line: filled shapes, and any shape once selected (like Figma). */
  inside: boolean;
  onDown: (e: ReactPointerEvent, n: SvgNode) => void;
  onHover: (id: number | null) => void;
};

const HitArea = memo(
  function HitArea({ node, isSel, width, inside, onDown, onHover }: HitProps) {
    return (
      <ShapeGeometry
        node={node}
        className={isSel ? 'mvs-hit is-selected' : 'mvs-hit'}
        fill={inside ? 'transparent' : 'none'}
        stroke="transparent"
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
        pointerEvents={inside ? 'all' : 'stroke'}
        data-shape-id={node.id}
        onPointerDown={(e) => onDown(e, node)}
        onPointerEnter={() => onHover(node.id)}
        onPointerLeave={() => onHover(null)}
      />
    );
  },
  (a, b) =>
    a.sig === b.sig &&
    a.node.id === b.node.id &&
    a.isSel === b.isSel &&
    a.width === b.width &&
    a.inside === b.inside &&
    a.onDown === b.onDown &&
    a.onHover === b.onHover,
);

type HandlesProps = {
  sig: string;
  node: SvgNode;
  isSel: boolean;
  activeKey: string | null;
  r: number;
  passive: boolean;
  onDown: (e: ReactPointerEvent, n: SvgNode, key: string) => void;
};

const NodeHandles = memo(
  function NodeHandles({ node, isSel, activeKey, r, passive, onDown }: HandlesProps) {
    const handles = shapeHandles(node).filter((h) => isSel || h.kind === 'point');
    return (
      <g className={isSel ? 'mvs-handles is-selected' : 'mvs-handles'}>
        {isSel &&
          handles
            .filter((h) => h.anchor)
            .map((h) => (
              <line
                key={`l${h.key}`}
                x1={h.anchor![0]}
                y1={h.anchor![1]}
                x2={h.at[0]}
                y2={h.at[1]}
                className={`mvs-handle-line${activeKey?.includes(`|${h.key}|`) ? ' is-active' : ''}`}
                vectorEffect="non-scaling-stroke"
              />
            ))}
        {/* The point or handle you hold gets a soft ring round it, like Figma's active state. */}
        {isSel &&
          handles
            .filter((h) => activeKey?.includes(`|${h.key}|`))
            .map((h) => <circle key={`ring${h.key}`} cx={h.at[0]} cy={h.at[1]} r={r * 2} className="mvs-handle-ring" pointerEvents="none" />)}
        {handles.map((h) => {
          const size = isSel ? (h.kind === 'control' ? r * 0.8 : r) : r * 0.6;
          return (
            <circle
              key={h.key}
              cx={h.at[0]}
              cy={h.at[1]}
              r={size}
              className={`mvs-handle${h.kind === 'control' ? ' is-control' : ''}${activeKey?.includes(`|${h.key}|`) ? ' is-active' : ''}`}
              vectorEffect="non-scaling-stroke"
              onPointerDown={(e) => onDown(e, node, h.key)}
              pointerEvents={passive ? 'none' : undefined}
            />
          );
        })}
      </g>
    );
  },
  (a, b) =>
    a.sig === b.sig &&
    a.node.id === b.node.id &&
    a.isSel === b.isSel &&
    a.activeKey === b.activeKey &&
    a.r === b.r &&
    a.passive === b.passive &&
    a.onDown === b.onDown,
);

/**
 * Icon keylines, like Material's: the circle, square and the two upright and wide rectangles a well balanced icon
 * fills, inside a 2px safe margin, with the centre lines and diagonals. Sized for any frame.
 */
/** Split's preview, easy to read at a glance: every piece it will make in its own colour with its number, and a
 * red cut mark (a gap across the line, like scissors) where it cuts. */
const PIECE_COLOURS = ['#7c5cff', '#16a34a', '#f59e0b', '#0ea5e9', '#ec4899', '#14b8a6', '#ef4444', '#8b5cf6'];
type SplitPreview = ReturnType<typeof splitPreview>;
function SplitGuide({ guide, unit, step }: { guide: NonNullable<SplitPreview>; unit: number; step: number }) {
  return (
    <g className="mvs-split-guide" pointerEvents="none">
      {guide.pieces.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="none"
          stroke={PIECE_COLOURS[i % PIECE_COLOURS.length]}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {guide.pieces.map((d, i) => {
        const b = pathBounds(parsePath(d));
        if (!b) return null;
        const c: Point = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
        const r = 9 * unit;
        return (
          <g key={`n${i}`}>
            <circle
              cx={c[0]}
              cy={c[1]}
              r={r}
              fill={PIECE_COLOURS[i % PIECE_COLOURS.length]}
              stroke="#fff"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
            <text x={c[0]} y={c[1]} fill="#fff" fontSize={11 * unit} fontWeight={600} textAnchor="middle" dominantBaseline="central">
              {i + 1}
            </text>
          </g>
        );
      })}
      {guide.cut &&
        (guide.sides ? (
          <CutMark seg={{ at: guide.cut, pc: guide.sides.pc, before: guide.sides.before, after: guide.sides.after }} unit={unit} step={step} />
        ) : (
          <circle cx={guide.cut[0]} cy={guide.cut[1]} r={unit * 3.5} className="mvs-cut-dot" vectorEffect="non-scaling-stroke" />
        ))}
    </g>
  );
}

/**
 * A logo's construction grid (⇧K on a logo), like the ones logo designers draw: centre lines and diagonals, thirds,
 * golden-ratio lines, and golden-ratio circles (each 1/φ of the one before) round the centre.
 */
function LogoGrid({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const phi = (1 + Math.sqrt(5)) / 2;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const r0 = Math.min(w, h) / 2;
  const radii = [0, 1, 2, 3, 4].map((k) => r0 / phi ** k);
  const gx = [x + w / phi, x + w - w / phi];
  const gy = [y + h / phi, y + h - h / phi];
  const tx = [x + w / 3, x + (2 * w) / 3];
  const ty = [y + h / 3, y + (2 * h) / 3];
  const lines = [
    `M${x} ${y}L${x + w} ${y + h}M${x + w} ${y}L${x} ${y + h}M${cx} ${y}V${y + h}M${x} ${cy}H${x + w}`,
    ...tx.map((v) => `M${v} ${y}V${y + h}`),
    ...ty.map((v) => `M${x} ${v}H${x + w}`),
  ].join('');
  const golden = [...gx.map((v) => `M${v} ${y}V${y + h}`), ...gy.map((v) => `M${x} ${v}H${x + w}`)].join('');
  return (
    <g className="mvs-keylines mvs-logo-grid" pointerEvents="none" fill="none">
      <path d={lines} vectorEffect="non-scaling-stroke" />
      <path d={golden} vectorEffect="non-scaling-stroke" className="is-golden" />
      {radii.map((r) => (
        <circle key={r} cx={cx} cy={cy} r={r} vectorEffect="non-scaling-stroke" className="is-golden" />
      ))}
    </g>
  );
}

function Keylines({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const u = w / 24;
  const v = h / 24;
  const cx = x + w / 2;
  const cy = y + h / 2;
  return (
    <g className="mvs-keylines" pointerEvents="none" fill="none">
      <rect x={x + 2 * u} y={y + 2 * v} width={20 * u} height={20 * v} vectorEffect="non-scaling-stroke" className="is-safe" />
      <circle cx={cx} cy={cy} r={10 * Math.min(u, v)} vectorEffect="non-scaling-stroke" />
      <rect x={cx - 9 * u} y={cy - 9 * v} width={18 * u} height={18 * v} rx={2 * u} vectorEffect="non-scaling-stroke" />
      <rect x={cx - 8 * u} y={cy - 10 * v} width={16 * u} height={20 * v} rx={2 * u} vectorEffect="non-scaling-stroke" />
      <rect x={cx - 10 * u} y={cy - 8 * v} width={20 * u} height={16 * v} rx={2 * u} vectorEffect="non-scaling-stroke" />
      <path d={`M${x} ${y}L${x + w} ${y + h}M${x + w} ${y}L${x} ${y + h}M${cx} ${y}V${y + h}M${x} ${cy}H${x + w}`} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

/**
 * The W × H (or angle) pill under a selection: the frame label's look, 20px tall with 6px either side, sized to its
 * measured text so it fits exactly at any zoom.
 */
/** Equal gaps: a line across each with end ticks and its size in a red tag, like Figma's spacing marks. */
function GapMarks({ gaps, unit, per }: { gaps: Gap[]; unit: number; per: number }) {
  const tick = unit * 4;
  return (
    <g className="mvs-measure" pointerEvents="none">
      {gaps.map((g, i) => {
        const flat = g.y1 === g.y2;
        const text = String(Number((g.size * per).toFixed(2)));
        const tw = (text.length * 6.6 + 10) * unit;
        const mx = (g.x1 + g.x2) / 2;
        const my = (g.y1 + g.y2) / 2;
        const lx = flat ? mx - tw / 2 : mx + unit * 6;
        const ly = flat ? my + unit * 6 : my - unit * 9;
        const ends = flat
          ? [
              { x1: g.x1, y1: g.y1 - tick, x2: g.x1, y2: g.y1 + tick },
              { x1: g.x2, y1: g.y2 - tick, x2: g.x2, y2: g.y2 + tick },
            ]
          : [
              { x1: g.x1 - tick, y1: g.y1, x2: g.x1 + tick, y2: g.y1 },
              { x1: g.x2 - tick, y1: g.y2, x2: g.x2 + tick, y2: g.y2 },
            ];
        return (
          <g key={i}>
            <line x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} className="mvs-measure-line" vectorEffect="non-scaling-stroke" />
            {ends.map((e, j) => (
              <line key={j} {...e} className="mvs-measure-line" vectorEffect="non-scaling-stroke" />
            ))}
            <rect x={lx} y={ly} width={tw} height={unit * 18} rx={unit * 4} className="mvs-measure-pill" />
            <text x={lx + tw / 2} y={ly + unit * 12.5} fontSize={unit * 11} textAnchor="middle" className="mvs-measure-text">
              {text}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function SizePill({ x, y, unit, text }: { x: number; y: number; unit: number; text: string }) {
  const ref = useRef<SVGTextElement | null>(null);
  const [tw, setTw] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) setTw(el.getComputedTextLength());
  }, [text, unit]);
  const w = (tw || text.length * 6.2 * unit) + unit * 12;
  return (
    <g className="mvs-tbox-size" pointerEvents="none">
      <rect x={x - w / 2} y={y} width={w} height={unit * 20} rx={unit * 4} />
      <text ref={ref} x={x} y={y + unit * 10} fontSize={unit * 11} textAnchor="middle" dominantBaseline="central">
        {text}
      </text>
    </g>
  );
}

/**
 * A path's curve handle whose point is smooth (its other handle points straight the opposite way): that other
 * handle, so dragging one turns both and the curve stays smooth, like Figma.
 */
function smoothTwin(tag: string, handles: ReturnType<typeof shapeHandles>, me: ReturnType<typeof shapeHandles>[number] | undefined) {
  if (tag !== 'path' || !me || me.kind !== 'control' || !me.anchor) return undefined;
  const a = me.anchor;
  const twin = handles.find((h) => h.kind === 'control' && h.key !== me.key && h.anchor && Math.hypot(h.anchor[0] - a[0], h.anchor[1] - a[1]) < 1e-6);
  if (!twin) return undefined;
  const u: Point = [me.at[0] - a[0], me.at[1] - a[1]];
  const v: Point = [twin.at[0] - a[0], twin.at[1] - a[1]];
  const lu = Math.hypot(...u);
  const lv = Math.hypot(...v);
  if (lu < 1e-6 || lv < 1e-6) return undefined;
  // Smooth when the two handles point opposite ways (within about 3°).
  if ((u[0] * v[0] + u[1] * v[1]) / (lu * lv) > -0.9986) return undefined;
  return { key: twin.key, anchor: a, len: lv };
}
