'use client';

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  addShape,
  deletePoint,
  moveHandleIn,
  type DrawKind,
  movePointsIn,
  gluedPoints,
  localBox,
  turnPoint,
  rotateNodes,
  maskLimits,
  outlinedIds,
  selectionBounds,
  setAttrsOn,
  setSelectionBox,
  flipNodes,
  translateNodes,
  clickLayer,
  clickPick,
  drawnReach,
  drillLayer,
  wholeGroupShapes,
  shapesWithin,
} from '@/lib/studio/edit';
import { fmt, parsePath, pathBounds, type Point } from '@/lib/studio/pathData';
import { scaleLooks } from '@/lib/studio/scaleTool';
import { isUnmirrored, keptMirroring } from '@/lib/studio/mirroring';
import { layerHover, noLayerHover, setCanvasHover, subscribeLayerHover } from './layerHover';
import { straightEnds } from '@/lib/studio/ends';
import { ratioLocked } from '@/lib/studio/ratio';
import { knobsOf, turnKnob, type KnobKind } from '@/lib/studio/knobs';
import { nearestItem, reorder, respace, smartSpacing, type Spacing } from '@/lib/studio/spacing';
import {
  extraPath,
  gridArea,
  gridCircles,
  isHalfPixel,
  LAYOUT_ATTR,
  keylineSizes,
  layoutSnapLines,
  parseLayout,
  slantedLines,
  straightLines,
  type LayoutGrid,
} from '@/lib/studio/layoutGrid';
import { paperNow } from '@/lib/studio/boolean';
import { curvatureComb } from '@/lib/studio/construct';
import { CORNERS_ATTR, shapeHandles, shapeToPathData, type ShapeHandle } from '@/lib/studio/shapes';
import { componentKind, duplicateOrInstance, instanceOf, symbolOf } from '@/lib/studio/symbols';
import { SET_ATTR } from '@/lib/studio/variantNotes';
import {
  nameOf,
  attr,
  inherited,
  isLocked,
  parseSvg,
  PREVIEW_BG,
  frameFillOf,
  PREVIEW_MASK,
  SHAPE_TAGS,
  viewBoxOf,
  type SvgDoc,
  type SvgNode,
} from '@/lib/studio/svgDoc';
import type { Guides } from '@/lib/studio/guides';
import { handleSize, handleView } from '@/lib/studio/handleView';
import { GlHandles, type GlHandlesApi } from './GlHandles';
import { sideOf, strokeReach, type Piece as DrawnPiece } from '@/lib/studio/strokeSide';
import { placedTransform, renderChildren, renderPiece, rootLook, ShapeGeometry } from './renderTree';
import type { splitPreview } from '@/lib/studio/edit';
import { CutMark, VectorLayer, type VectorTool } from './VectorLayer';
import { evenSpacing, nearestOnLines, wallsOf, type Box, type Gap } from '@/lib/studio/snap';
import type { SetLook } from '@/lib/studio/variants';
import { setWraps } from '@/lib/studio/setLook';
import { insertPointAt, nearestOn, pathSegs, piecesOf, pointOn, setPathSegs, type Piece } from '@/lib/studio/vector';
import { cornerWidget, isSmoothPoint, roundedCorner, roundedCorners, openEnds, roundPoints, setPointSmooth, transformPointsIn } from '@/lib/studio/points';
import { paintStop, setPaintStop, subscribePaintOpen } from './paintEditing';
import { stopColourAt, stopOpacityAt, type GradientStop } from '@/lib/studio/logo';
import { loadTextFonts, setText, textFontNow, TEXT_ATTR, textOf, wrapTextTo } from '@/lib/studio/text';
import { useHoverGuard } from './useHoverGuard';
import { fitLabel } from './labelTap';
import { TextLines, TextTyping, type TypingState } from './TextTyping';
import type { Reference } from '@/lib/studio/reference';
import { boolOf } from '@/lib/studio/boolLive';
import { parseTransform } from '@/lib/studio/transform';
import { GlArt, type GlArtHub, type GlArtScene } from './GlArt';
import { GlOutlines, type GlOutlineItem } from './GlOutlines';
import { cutLayers, planLayers, type Area, type SceneOptions } from '@/lib/studio/gl/scene';
import { maskLayersIn } from '@/lib/studio/warp';
import { flushSync } from 'react-dom';
import { setDragShift } from './dragShift';
import { gridPreview, noGridPreview, subscribeGridPreview } from './gridPreview';
import { pickAt, type Pickable } from '@/lib/studio/picker';
import { cssColor } from '@/lib/studio/gl/cssColor';

/** `frame` = the icon's frame itself is selected (no shapes), like a Figma frame. */
export type Selection = {
  ids: number[];
  /** The layer that was picked (a node), when it's one: a group holding a single layer has the same shapes as that layer. */
  layer?: number;
  point: { id: number; key: string } | null;
  /** Several points picked with the drag-select box (includes `point`). */
  points?: { id: number; key: string }[];
  frame?: boolean;
};
export const EMPTY_SELECTION: Selection = { ids: [], point: null };
export const FRAME_SELECTION: Selection = { ids: [], point: null, frame: true };
export type Tool = 'select' | 'pen' | 'hand' | 'text' | 'artboard' | FreeKind | 'curve' | DrawKind;
/** Freehand tools (logos): Pencil, Paintbrush and Blob brush, like Illustrator's. */
export type FreeKind = 'pencil' | 'brush' | 'blob' | 'knife';
const FREE_TOOLS: readonly Tool[] = ['pencil', 'brush', 'blob', 'knife'];
const isFree = (tool: Tool): tool is FreeKind => FREE_TOOLS.includes(tool);
/** Rectangle (R), ellipse (O) and line (L): drag on the canvas to draw. */
/** Shapes the selection box changes in place of their points. */
const BOXED_TAGS = new Set(['rect', 'circle', 'ellipse']);
export const DRAW_TOOLS: readonly DrawKind[] = ['rect', 'ellipse', 'line', 'polygon', 'star', 'roundrect', 'arc', 'spiral', 'grid', 'polar', 'slice'];
const isDraw = (tool: Tool): tool is DrawKind => (DRAW_TOOLS as readonly string[]).includes(tool);
/** Room around the icon frame, as a share of its size, so edge points stay grabbable. */
export const PAD_FRAC = 0.06;

/** ⌘ (Ctrl on Windows) held: place freely, off the pixel grid and guides. */
const freeKey = (event: { metaKey: boolean; ctrlKey: boolean }) => event.metaKey || event.ctrlKey;

/** A shape that can be clicked: the masks it's seen through, and whether it's a (picked) mask itself. */
type HitShape = Pickable & { masks?: Pickable['within']; isMask: boolean; solid: boolean };

type Drag =
  | {
      mode: 'point';
      /** An end of a picked line: where its other end is. */
      lineFrom?: Point;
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
      twin?: { key: string; anchor: Point; len: number; same?: boolean };
    }
  | {
      mode: 'move';
      /** What a click here picks, when the press never becomes a drag. */
      tap?: number[];
      tapLayer?: number;
      /** An ⌥-drag: where the originals sit (their top-left corner), for ⌘D to repeat the distance. */
      copiedFrom?: Point;
      /** The file and selection before ⌥ made a copy: letting go of ⌥ before the drop goes back to moving these. */
      plain?: { base: string; ids: number[] };
      base: string;
      ids: number[];
      started: boolean;
      from: Point;
      anchor?: Point;
      size?: Point;
      targets?: Targets;
      boxes?: Box[];
      /** Sliding the drawn shapes (not rewriting the file) until release, like Figma; and how far, so far. */
      glide?: boolean;
      shift?: Point;
    }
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
      /** A turned shape: the box (and the pointer) are in its own frame; `flat` is the file with it turned back. */
      turn?: { deg: number; center: Point };
      flat?: string;
      /** Stretching the drawn shapes on screen until release (see `canStretch`), and the box so far. */
      glide?: boolean;
      stretch?: { x: number; y: number; w: number; h: number; flips: { h: boolean; v: boolean } };
    }
  | {
      mode: 'rotate';
      base: string;
      ids: number[];
      center: Point;
      start: number;
      started: boolean;
      from: Point;
      points?: { id: number; key: string }[];
      /** Turning the drawn shapes on screen until release, like a move's glide; and by how much, so far. */
      glide?: boolean;
      deg?: number;
    }
  | { mode: 'gap'; base: string; started: boolean; from: Point; spacing: Spacing; way: 'x' | 'y' }
  /** A centre dot of evenly spaced layers: dragging it onto another's place moves it there. */
  | { mode: 'swap'; base: string; started: boolean; from: Point; spacing: Spacing; index: number }
  /** A dot of an arc, polygon or star. `flat`: the file with the shape turned back level. */
  | { mode: 'knob'; base: string; started: boolean; from: Point; id: number; kind: KnobKind; flat: string; turn?: { deg: number; center: Point } }
  | {
      mode: 'radius';
      base: string;
      id: number;
      corner: Point;
      dir: Point;
      max: number;
      started: boolean;
      from: Point;
      /** Which corner (clockwise from top left), and whether only it changes (⌥, or independent corners on). */
      index: number;
      one: boolean;
      radii: number[];
      turn?: { deg: number; center: Point };
      flat?: string;
    }
  | {
      mode: 'corner';
      base: string;
      /** The path with this corner sharp, when it's rounded now (its radius is changed from sharp). */
      sharp: string | null;
      ref: { id: number; key: string };
      corner: Point;
      dir: Point;
      per: number;
      /** How far inside the curve's middle the dot sits (it's drawn at off + radius × per from the corner). */
      off: number;
      max: number;
      started: boolean;
      from: Point;
      /** The latest result while dragging. */
      last?: string;
    }
  | { mode: 'draw'; kind: DrawKind; base: string; from: Point; pressed: Point; started: boolean; select?: number[]; targets?: Targets }
  | { mode: 'textbox'; from: Point; to: Point; started: boolean }
  | { mode: 'pen'; anchor: Point; started: boolean; out?: Point; into?: Point | null; alt?: boolean }
  | { mode: 'free'; kind: FreeKind; pts: Point[]; started: boolean }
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
    if (Math.abs(l.v - v) > 1e-3) continue;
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
  /** A free layer (outside every artboard, like Figma's): no board, grid or frame of its own. */
  freeLayer?: boolean;
  /** Loose layers sit in front of this drawing: it goes in the SVG under them, as the graphics card's does. */
  artUnder?: boolean;
  /** Option-measuring: the box of another artboard or canvas layer under the pointer, in this icon's units. */
  measureTo?: readonly [number, number, number, number] | null;
  /** Cropping a picture: the whole picture, faint, where it sits (Figma's crop mode shows what's cut off). */
  cropGhost?: {
    href: string;
    /** Where the whole picture sits, x y w h. */
    box: readonly [number, number, number, number];
    /** The picture's size as turned, its quarter turns and the transform that turns it. */
    w: number;
    h: number;
    turn: number;
    transform: string;
    filter?: string;
    /** The shape's own turn (degrees) about `center`: the picture and its corners turn with it. */
    angle?: number;
    center?: [number, number];
    /** Drag the picture itself to move it (the artboard's picture: dragging the artboard moves the artboard). */
    pan?: boolean;
  } | null;
  /** Cropping: a corner of the whole picture dragged, scaling it (the shape stays). `done` on release. */
  onCropScale?: (box: [number, number, number, number], done: boolean) => void;
  /** A gradient being edited (its paint card open): handles to turn it on the shape, like Figma's. */
  gradHandles?: GradHandles | null;
  /** Figma's Scale tool: resizing keeps the proportions and scales strokes, radii, text and effects too. */
  scaleTool?: boolean;
  /** Figma's pixel preview: the artboard drawn at its real pixels (a PNG), shown pixelated in place of the vectors. */
  pixelImage?: string | null;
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
  /** Dragging out of the pen's new point: its handle, the arriving side's own handle (⌥; null for none), and the point itself (Space). */
  onPenBend: (out: Point | null, into?: Point | null, at?: Point) => void;
  /** Esc during a drag: forgets the step it began. */
  onCancelEdit?: () => void;
  penFrom?: Point | null;
  /** What's drawn, moved and resized lands on whole pixels (Figma's Snap to pixel grid). */
  pixelSnap?: boolean;
  /** Layers were copied by ⌥-dragging; `from` is the originals' top-left corner. */
  onCopied?: (from: Point) => void;
  /** A vector (logo) file: shapes start filled, and the picked ones show their points. */
  vectorFile?: boolean;
  /** The Text tool's click (logos). */
  /** The Text tool was clicked on a text that's there already. */
  onEditText?: (id: number) => void;
  /** `box`: the width and height dragged out, for text that wraps in a box. */
  onTextClick?: (at: Point, unit?: number, box?: Point) => void;
  /** Text being typed on the canvas (logos). */
  typing?: TypingState | null;
  /** A placed picture to draw or trace over, drawn under the art (never exported). */
  reference?: Reference | null;
  /** A click on the placed picture (where no shape is) picks it, like a layer. */
  onPickReference?: () => void;
  referenceSelected?: boolean;
  /** Outline view: every path as a thin line. */
  outlineView?: boolean;
  /** A shape tool finished drawing: select the new shape and go back to Move, like Figma. */
  onDrawn?: (ids: number[]) => void;
  /** A move drag ended: the layers moved and where the pointer let go (in the icon's units), to drop them into another artboard or onto the canvas. */
  onMoved?: (ids: number[], at: Point) => void;
  /** Mid-move: where the pointer is (null: it's over). */
  /** Mid-drag. `base`: the drawing the drag began from; gives another when that changed (a variant left its set). */
  onMoving?: (ids: number[] | null, at: Point | null, base?: string) => string | void;
  /** A freehand line just drawn (its points), for the editor to add. */
  onFreehand?: (kind: FreeKind, pts: Point[]) => void;
  /** The Curvature tool's click: a point the curve goes through. */
  onCurveClick?: (at: Point) => void;
  /** Vector edit mode's tool (Figma's bar over the toolbar), or null outside it. */
  vectorTool?: VectorTool | null;
  /** Double-click a shape: into vector edit mode. */
  onEnterVector?: () => void;
  /** The ✧ button by a selection, like Figma's: makes it a component. */
  onMakeComponent?: () => void;
  /** A component set is picked as one: its own box has the handles (see the view's ComponentMarks). */
  wholeSet?: boolean;
  /** Component sets here (`ids`: this drawing's shapes in it): what's dragged in one lines up with its sides and middle. */
  sets?: { key: string; rect: Box; look?: SetLook; radius: number; angle: number; page: Box; ids: number[] }[];
  /** The open free layer is a variant of a set drawn as one: its opacity and effects. */
  groupLook?: { opacity: number; filter: DrawnPiece | null };
  /** A free layer: the other layers and artboards on the canvas, in its units, to line up with. */
  around?: Box[];
  /** A press on a component's name: true when it opened for typing (a double-click). */
  onNameDown?: (e: ReactPointerEvent, kind: 'set' | 'main', key: string, value: string) => boolean;
  /** Icon keylines (circle, square, portrait and landscape shapes) over the frame. */
  showKeylines?: boolean;
  /** Figma's layout grids (⌃G shows or hides them). */
  showLayout?: boolean;
  /** Curvature comb over the picked shapes (paper.js must have loaded). */
  showComb?: boolean;
  /** Split's preview: each piece outlined in its own colour and numbered, and a mark where it cuts. */
  splitGuide?: SplitPreview;
  /** Ruler guides to snap to, in icon units. */
  rulerGuides?: Guides;
};

/**
 * An artboard's pixel grid: a line per pixel of the exported icon, every fourth one stronger (very large icons step a few
 * pixels per line). The open artboard and the others draw the same one, so opening a layer never changes how they look.
 */
export const PixelGrid = memo(function PixelGrid({ x, y, w, h, iconPx }: { x: number; y: number; w: number; h: number; iconPx: number }) {
  const g = (w / iconPx) * Math.max(1, Math.ceil(iconPx / 128));
  const lines = (strong: boolean) => {
    let d = '';
    for (let i = 0; i <= Math.round(w / g); i++) if ((i % 4 === 0) === strong) d += `M${x + i * g} ${y}v${h}`;
    for (let i = 0; i <= Math.round(h / g); i++) if ((i % 4 === 0) === strong) d += `M${x} ${y + i * g}h${w}`;
    return d;
  };
  return (
    <>
      <path d={lines(false)} className="mvs-grid" fill="none" vectorEffect="non-scaling-stroke" pointerEvents="none" />
      <path d={lines(true)} className="mvs-grid mvs-grid--strong" fill="none" vectorEffect="non-scaling-stroke" pointerEvents="none" />
    </>
  );
});

/** Grid step for snapping: one pixel of the exported icon (its width), in viewBox units — the pixel grid. */
export function snapStep(doc: SvgDoc): number {
  const [, , w] = viewBoxOf(doc);
  const px = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || w;
  return w / px;
}

/** Turned over left to right and/or top to bottom, in place. */
function flipped(source: string, ids: number[], flips: { h: boolean; v: boolean }): string {
  const across = flips.h ? flipNodes(source, ids, 'h') : source;
  return flips.v ? flipNodes(across, ids, 'v') : across;
}

export function StudioCanvas({
  freeLayer = false,
  artUnder = false,
  measureTo = null,
  cropGhost = null,
  onCropScale,
  gradHandles = null,
  scaleTool = false,
  pixelImage = null,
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
  onCancelEdit,
  penFrom = null,
  pixelSnap = true,
  onCopied,
  vectorFile = false,
  onTextClick,
  onEditText,
  typing,
  reference,
  onPickReference,
  referenceSelected = false,
  outlineView,
  onDrawn,
  onMoved,
  onMoving,
  onFreehand,
  onCurveClick,
  vectorTool = null,
  onEnterVector,
  onMakeComponent,
  wholeSet,
  sets,
  groupLook,
  around,
  onNameDown,
  showKeylines = false,
  showLayout = true,
  showComb = false,
  splitGuide = null,
  rulerGuides,
}: Props) {
  const clipKey = useId();
  const vt = tool === 'select' ? vectorTool : null;
  // In vector mode only Move picks shapes and points; the other tools work on the canvas themselves.
  const picking = vt === null || vt === 'move';
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<Drag | null>(null);
  /** Point editing: the shape whose area the pointer is on (its area gets diagonal lines, like Figma's). */
  const [editHover, setEditHover] = useState<number | null>(null);

  /**
   * Moving picked shapes, like Figma and Illustrator: while the pointer is down the drawn shapes (and the selection's
   * outline and box) just slide, and the file is rewritten once on release. Rewriting hundreds of shapes on every
   * frame made a big selection lag. Shapes drawn from others (symbol copies, boolean results, live effects) still
   * move the old way, so what they're made from follows them.
   */
  const gliding = useRef<{ els: { el: Element; was: string | null; now?: string }[]; done: boolean; gl?: boolean; was?: string } | null>(null);
  const canGlide = (ids: number[]): boolean => {
    if (pixelImage || !doc.root || !svgRef.current) return false;
    const moved = new Set<number>();
    const add = (id: number) => {
      const n = doc.nodes[id];
      if (!n || moved.has(id)) return;
      moved.add(id);
      n.children.forEach(add);
    };
    ids.forEach(add);
    // (A mask stays where it is while a layer under it moves.)
    const stillMask = (g: SvgNode, ids: Set<number>) =>
      /^(clip|mask|alpha)$/.test(attr(g, 'data-mvs-live') ?? '') && !g.children.some((c) => ids.has(c) && attr(doc.nodes[c], 'data-mvs-masker') !== undefined);
    const LIVE = ['data-mvs-made', 'data-mvs-instance', 'data-mvs-symbol', 'data-mvs-bool', 'data-mvs-live', 'data-mvs-onpath'];
    for (const id of moved) {
      // In a group that's turned or sized, a slide in canvas units isn't the group's own: move the old way.
      for (let p = doc.nodes[id].parent; p !== null && p !== undefined && doc.nodes[p] !== doc.root; p = doc.nodes[p].parent)
        if (
          (LIVE.some((a) => attr(doc.nodes[p!], a) !== undefined) && !stillMask(doc.nodes[p], moved)) ||
          (!moved.has(p) && attr(doc.nodes[p], 'transform') !== undefined)
        )
          return false;
      if (LIVE.some((a) => attr(doc.nodes[id], a) !== undefined)) return false;
    }
    // Live effects elsewhere in the file follow their sources: they'd stay behind.
    return !doc.nodes.some((n) => !['defs', 'clipPath', 'mask'].includes(n.tag) && attr(n, 'data-mvs-made') !== undefined);
  };
  const glideTo = (ids: number[], d: Point) => glideWith(ids, `translate(${d[0]} ${d[1]})`);
  /**
   * The glide with any transform: a turn (rotate) or a stretch (resize) too. `follow` false leaves the selection's
   * outline and box out (a stretch would squash the handles): the stretch draws its own box (see `stretchBox`).
   */
  const glideWith = (ids: number[], slide: string, follow = true) => {
    const svg = svgRef.current;
    if (!svg) return;
    let g = gliding.current;
    if (!g) {
      const picked = new Set(ids.map(String));
      const els: { el: Element; was: string | null }[] = [];
      // Only the outermost drawn element of each picked one (a picked group's shapes slide with it).
      // The drawn shapes: in this SVG, or in the SVG layers between the card's (see glPlan).
      (svg.parentElement ?? svg).querySelectorAll('[data-mvs-node]').forEach((el) => {
        if (picked.has(el.getAttribute('data-mvs-node') ?? '') && !el.parentElement?.closest('[data-mvs-node].mvs-gliding')) {
          el.classList.add('mvs-gliding');
          els.push({ el, was: el.getAttribute('transform') });
        }
      });
      // Many shapes (Select all on a huge file): where every drawing in a group slides, the group slides instead, up to
      // the art layer itself. One transform a frame instead of 15,000, which each made the browser restyle the shape.
      let moving = els.map((e) => e.el);
      for (let changed = true; changed && moving.length > 1;) {
        changed = false;
        const set = new Set(moving);
        const byParent = new Map<Element, number>();
        for (const el of moving) if (el.parentElement) byParent.set(el.parentElement, (byParent.get(el.parentElement) ?? 0) + 1);
        for (const [parent, count] of byParent) {
          const drawn = [...parent.children].filter((c) => c.hasAttribute('data-mvs-node'));
          const climb = parent.hasAttribute('data-mvs-node') || parent.classList.contains('mvs-art') || parent.classList.contains('mvs-art-outside');
          if (!climb || count < 2 || count !== drawn.length || !drawn.every((c) => set.has(c))) continue;
          moving = moving.filter((el) => el.parentElement !== parent).concat(parent);
          changed = true;
        }
      }
      const glideEls = moving.length < els.length ? moving.map((el) => ({ el, was: el.getAttribute('transform') })) : els;
      if (follow) svg.querySelectorAll('.mvs-follow').forEach((el) => glideEls.push({ el, was: el.getAttribute('transform') }));
      if (glideEls !== els) for (const e of els) e.el.classList.remove('mvs-gliding');
      for (const e of glideEls) e.el.classList.add('mvs-gliding');
      g = gliding.current = { els: glideEls, done: false, gl: glHub.size > 0 && !!glPlan };
      svg.classList.add('is-gliding');
      if (!follow) svg.classList.add('is-stretching');
    }
    for (const e of g.els) {
      e.now = e.was ? `${slide} ${e.was}` : slide;
      e.el.setAttribute('transform', e.now);
    }
    // The drawing on the graphics card slides by the same transform (one matrix, whatever the number of shapes).
    if (g.gl) for (const a of glHub) a.slide(ids, parseTransform(slide));
  };
  /** The selection box while a stretch glides: one outline at the new size (the real box hides till release). */
  const stretchBox = (b: { x: number; y: number; w: number; h: number }) => {
    const svg = svgRef.current;
    if (!svg) return;
    let r = svg.querySelector<SVGRectElement>(':scope > rect.mvs-stretch-box');
    if (!r) {
      r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r.setAttribute('class', 'mvs-stretch-box');
      r.setAttribute('vector-effect', 'non-scaling-stroke');
      r.setAttribute('pointer-events', 'none');
      svg.appendChild(r);
    }
    r.setAttribute('x', String(b.x));
    r.setAttribute('y', String(b.y));
    r.setAttribute('width', String(b.w));
    r.setAttribute('height', String(b.h));
  };
  /**
   * Whether a resize can stretch the drawn shapes on screen and look just as the file will after release: filled
   * shapes (a rounded corner, text, picture or effect would look different from the real resize), and lines too
   * where the graphics card draws them (it keeps their width while stretching, as the real resize does); not turned,
   * and nothing else that follows them.
   */
  const canStretch = (ids: number[]): boolean => {
    if (!canGlide(ids)) return false;
    // Lines on the card: their top layer isn't one the SVG draws between the card's.
    const onCard = (n: SvgNode): boolean => {
      if (!glPlan || !doc.root) return false;
      let top = n;
      while (top.parent !== null && doc.nodes[top.parent] !== doc.root) top = doc.nodes[top.parent];
      return !glPlan.some((p) => 'svg' in p && p.svg.has(top.id));
    };
    const plain = new Set(['path', 'polygon', 'circle', 'ellipse', 'rect', 'g']);
    const seen = new Set<number>();
    const ok = (id: number): boolean => {
      const n = doc.nodes[id];
      if (!n || seen.has(id)) return true;
      seen.add(id);
      if (!plain.has(n.tag)) return false;
      if (n.tag === 'rect' && (parseFloat(attr(n, 'rx') ?? '0') || parseFloat(attr(n, 'ry') ?? '0'))) return false;
      if (n.tag !== 'g' && (inherited(doc, n, 'stroke') ?? 'none') !== 'none' && !onCard(n)) return false;
      for (const a of ['filter', 'mask', 'clip-path', 'transform', 'data-mvs-rot']) if (attr(n, a) !== undefined) return false;
      if (attr(n, 'fill')?.startsWith('url(')) return false;
      return n.children.every(ok);
    };
    return ids.every(ok);
  };
  const endGlide = () => {
    const g = gliding.current;
    if (!g) return;
    gliding.current = null;
    setDragShift(null);
    if (g.gl) for (const a of glHub) a.slide(null);
    for (const { el, was, now } of g.els) {
      el.classList.remove('mvs-gliding');
      // (Drawn in its new place meanwhile, with a transform of its own: the old one would take it back.)
      if (now !== undefined && el.getAttribute('transform') !== now) continue;
      if (was === null) el.removeAttribute('transform');
      else el.setAttribute('transform', was);
    }
    svgRef.current?.classList.remove('is-gliding', 'is-stretching');
    svgRef.current?.querySelector(':scope > rect.mvs-stretch-box')?.remove();
  };
  // The moved shapes are drawn in their new place: take the slide off before the screen shows them (no jump).
  // (Only then: the file comes a frame after the release, and anything else drawn in between would show them back at
  // the start.)
  useLayoutEffect(() => {
    if (gliding.current?.done && gliding.current.was !== doc.source) endGlide();
  });
  const settleGlide = (next: string) => {
    const g = gliding.current;
    if (!g || next === doc.source) return endGlide();
    g.done = true;
    g.was = doc.source;
    onLive(next);
    // (The result was the same after all.)
    setTimeout(() => gliding.current === g && endGlide(), 400);
  };
  // Zooming a big file, like Figma: the graphics card scales the last picture of the drawing while you zoom, and the
  // drawing is redrawn sharp at the new size once you stop. Redrawing 15,000 shapes at every step of a pinch was what
  // made zooming lag. Small files redraw sharp every step (it's cheap); a change of shape (a new frame size) at once.
  const heavy = doc.shapes.length > 400;
  const [settledSize, setSettledSize] = useState({ w: width, h: height });
  const sameShape = Math.abs(width * settledSize.h - height * settledSize.w) < 1e-6 * Math.max(1, width * settledSize.h);
  const shownSize = heavy && sameShape && settledSize.w > 0 ? settledSize : { w: width, h: height };
  const zoomK = shownSize.w > 0 ? width / shownSize.w : 1;
  useEffect(() => {
    if (settledSize.w === width && settledSize.h === height) return;
    const t = setTimeout(() => setSettledSize({ w: width, h: height }), heavy && sameShape ? 160 : 0);
    return () => clearTimeout(t);
  }, [width, height, settledSize, heavy, sameShape]);
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const pad = Math.max(vw, vh) * PAD_FRAC;
  // Viewbox units per screen pixel, from the size it's drawn at now. (Measured from the page it came a frame late: opening
  // a layer of another scale flashed its handles many times too big.)
  const unit = (vw + pad * 2) / (shownSize.w || 440);
  // The hit areas' zoom part follows the zoom once it settles: while zooming nobody clicks, and resizing every hit area
  // each frame restyled all of them (15,000 on a huge file).
  const [hitUnit, setHitUnit] = useState(unit);
  const [hitView, setHitView] = useState(vw);
  if (hitView !== vw) {
    // Another drawing opened (or its artboard's size changed): its hit areas fit at once.
    setHitView(vw);
    setHitUnit(unit);
  }
  useEffect(() => {
    if (hitUnit === unit) return;
    const t = setTimeout(() => setHitUnit(unit), 150);
    return () => clearTimeout(t);
  }, [unit, hitUnit]);
  // The artboard's layout grids (Figma's columns, rows and grid), read from its notes.
  const layouts = doc.root ? parseLayout(attr(doc.root, LAYOUT_ATTR)) : [];
  // A grid the pointer is over in the picker, drawn before it's picked (also with layout grids hidden).
  const gridsTried = useSyncExternalStore(subscribeGridPreview, gridPreview, noGridPreview);
  const gridsShown = gridsTried ?? (showLayout ? layouts : []);
  const step = snapStep(doc);
  // ⌘ (Ctrl) skips snapping, to the pixel grid and to other layers.
  const free = freeKey;

  const selected = useMemo(() => new Set(selection.ids), [selection.ids]);
  const [glOk, setGlOk] = useState(true);
  const glLost = useCallback(() => setGlOk(false), []);
  const glApi = useRef<GlHandlesApi | null>(null);
  // The drawing itself on the graphics card (see GlArt); the SVG draws it again if the card can't.
  // `mvs-gl-art` = off in this browser's storage keeps the SVG drawing (to compare, or if a card draws wrongly).
  const [glArtOk, setGlArtOk] = useState(() => typeof localStorage === 'undefined' || localStorage.getItem('mvs-gl-art') !== 'off');
  const glArtLost = useCallback(() => setGlArtOk(false), []);
  // The card layers on screen, slid together while shapes are dragged.
  const [glHub] = useState<GlArtHub>(() => new Set());
  // What currentColor means on the canvas (the theme's ink), read from the page; again when the theme changes.
  const [ink, setInk] = useState<string | null>(null);
  // False on the server and while the page hydrates, so both draw the same first frame (then the card takes over).
  const inBrowser = useSyncExternalStore(noSubscribe, isBrowser, isServer);
  useLayoutEffect(() => {
    const read = () => {
      const svg = svgRef.current;
      if (svg) setInk(getComputedStyle(svg).color);
    };
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    return () => watch.disconnect();
  }, []);
  const ctmCache = useRef<{ drag: unknown; inv: DOMMatrix } | null>(null);
  // A wheel zoom or pan mid-drag moves the view: the next point is read afresh.
  useEffect(() => {
    const forget = () => (ctmCache.current = null);
    window.addEventListener('wheel', forget, { capture: true, passive: true });
    window.addEventListener('resize', forget);
    return () => {
      window.removeEventListener('wheel', forget, { capture: true });
      window.removeEventListener('resize', forget);
    };
  }, []);
  // Shapes picked as part of a whole group: no outline or points of their own, just the group's box.
  // In point editing (vector edit mode) every picked shape shows its points, groups too: you're editing them.
  const grouped = useMemo(() => (vt ? new Set<number>() : wholeGroupShapes(doc, selection.ids)), [vt, doc, selection.ids]);
  const [hover, setHover] = useState<number | null>(null);
  /** The curve handles being pulled out with the pen, shown while dragging. */
  const [penHandle, setPenHandle] = useState<{ anchor: Point; out: Point; into?: Point | null } | null>(null);
  // What a click would pick under the pointer: the shape's whole group (unless you're inside that group already).
  // ⌘ (Ctrl) held, like Figma's deep select: the single layer under the pointer lights up, through groups and
  // instances, even inside what's selected.
  const [deep, setDeep] = useState(false);
  const rowHover = useSyncExternalStore(subscribeLayerHover, layerHover, noLayerHover);
  // The hovered shape's row lights up in Layers, like Figma's.
  useEffect(() => {
    setCanvasHover(tool === 'select' && hover !== null && doc.nodes[hover] ? hover : null);
    return () => setCanvasHover(null);
  }, [hover, tool, doc]);
  const hoverIds = (() => {
    // A row pointed at in Layers: that layer lights up.
    if (rowHover?.open && rowHover.ids) return rowHover.ids.filter((id) => doc.nodes[id] && !selected.has(id));
    if (hover === null || !doc.nodes[hover] || !SHAPE_TAGS.has(doc.nodes[hover].tag)) return [];
    if (deep) return selection.ids.length === 1 && selection.ids[0] === hover ? [] : [hover];
    if (selected.has(hover)) return [];
    return clickPick(doc, selection.ids, hover, selection.layer).filter((id) => !selected.has(id));
  })();
  // Over a boolean group, like Figma: only its result lights up (the shapes it's made from are hidden), no box.
  const hoverBoolResult = hoverIds.some((id) => attr(doc.nodes[id], 'data-mvs-made') === 'bool');
  const hoverLines = hoverBoolResult
    ? hoverIds.filter((id) => !inBoolGroup(doc, doc.nodes[id]) || attr(doc.nodes[id], 'data-mvs-made') === 'bool')
    : outlinedIds(doc, hoverIds);
  const hoverBox = hoverIds.length > 1 ? selectionBounds(doc, hoverIds) : null;
  // Components read purple, like Figma's: the selection box, the hover line, and a ❖ name over each main component.
  const selComponent = selection.ids.length ? symbolOf(doc, selection.ids) : null;
  const hoverComponent = hoverIds.length > 0 && !!symbolOf(doc, hoverIds);
  const componentLabels = useMemo(
    () =>
      doc.nodes
        .filter((n) => componentKind(n) === 'component' && attr(n, SET_ATTR) === undefined)
        .map((n) => ({ id: n.id, key: attr(n, 'data-mvs-symbol') ?? '', name: nameOf(n) ?? 'Component', box: selectionBounds(doc, shapesWithin(doc, n)) }))
        .filter((l): l is { id: number; key: string; name: string; box: [number, number, number, number] } => !!l.box),
    [doc],
  );
  /**
   * Smart guides, drawn straight away with the shapes they belong to: through React they came a frame behind a drag.
   */
  const guidesRef = useRef<SVGGElement | null>(null);
  const setGuides = (list: Guide[]) => {
    guidesRef.current?.replaceChildren(
      ...list.map((g) => {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        for (const [k, v] of Object.entries(g)) line.setAttribute(k, String(v));
        line.setAttribute('class', 'mvs-guide');
        line.setAttribute('vector-effect', 'non-scaling-stroke');
        return line;
      }),
    );
  };
  /** Equal gaps while moving, like Figma's spacing marks. */
  const [gaps, setGapsNow] = useState<Gap[]>([]);
  const setGaps = (list: Gap[]) => {
    if (list.length || gaps.length) flushSync(() => setGapsNow(list));
  };
  /** Where a dragged point sticks to a path line. */
  const [onLine, setOnLine] = useState<Point | null>(null);
  // Option held: measure from the selection to what's under the pointer, like Figma.
  const [measuring, setMeasuring] = useState(false);
  /** Space held during a drag (what's being drawn moves), and where that started. */
  const spaceHeld = useRef(false);
  const heldAt = useRef<{ at: Point; start: Point; out?: Point } | null>(null);
  /** What a drag began from, for Esc. */
  const dragWas = useRef<{ source: string; selection: Selection } | null>(null);
  const dragKeys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    // Before the viewport's own keys: Space there pans, Esc there lets go of the selection.
    const key = (e: KeyboardEvent) => dragKeys.current(e);
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', key, true);
    };
  }, []);
  /** The angle while a selection is being turned, for the label under it. */
  const [turn, setTurn] = useState<number | null>(null);
  /** What a dragged arc, polygon or star dot is now, shown in the size pill ("Sweep 75%"). */
  const [knobText, setKnobText] = useState('');
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      setMeasuring(e.altKey && !e.metaKey && !e.ctrlKey);
      setDeep(e.metaKey || e.ctrlKey);
    };
    const off = () => {
      setMeasuring(false);
      setDeep(false);
    };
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
  // Picked text: its font loads now, so dragging the box's side can re-wrap the words straight away.
  const pickedText = selection.ids.length === 1 ? textOf(doc.nodes[selection.ids[0]]) : null;
  const pickedFonts = pickedText ? [pickedText.font, ...(pickedText.runs ?? []).map((r) => r.font ?? '')].join('|') : '';
  useEffect(() => {
    if (pickedText) void loadTextFonts(pickedText).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only its fonts matter
  }, [pickedFonts]);
  /** Hidden layers, and a boolean group's own shapes while you're not inside it: nothing to see, so nothing to snap to. */
  const unseen = (n: SvgNode) =>
    isBoolSource(doc, n) ? !insideBool(doc, n, selected) : inherited(doc, n, 'visibility') === 'hidden' || inherited(doc, n, 'display') === 'none';

  /** Smart-guide targets, like Figma: the frame's edges and centre, and every other shape's edges and centre. */
  const targetsFor = (skip: number[]): Targets => {
    // Layout grid lines pull too, like Figma's columns and grid.
    const lay = showLayout ? layoutSnapLines(layouts, [vx, vy, vw, vh]) : { xs: [], ys: [] };
    // (A free layer has no frame round it: its box is only where it was.)
    const own = !freeLayer;
    const xs: Line[] = [...(own ? [vx, vx + vw / 2, vx + vw] : []), ...(rulerGuides?.x ?? []), ...lay.xs].map((v) => ({ v, lo: vy, hi: vy + vh }));
    const ys: Line[] = [...(own ? [vy, vy + vh / 2, vy + vh] : []), ...(rulerGuides?.y ?? []), ...lay.ys].map((v) => ({ v, lo: vx, hi: vx + vw }));
    const boxes: Box[] = wholeSet ? [] : [...(sets ?? []).map((s) => s.page), ...(around ?? [])];
    for (const n of doc.shapes) {
      const b = skip.includes(n.id) || unseen(n) ? null : selectionBounds(doc, [n.id]);
      if (b) boxes.push([b[0], b[1], b[2], b[3]]);
    }
    for (const b of boxes) {
      for (const v of [b[0], (b[0] + b[2]) / 2, b[2]]) xs.push({ v, lo: b[1], hi: b[3] });
      for (const v of [b[1], (b[1] + b[3]) / 2, b[3]]) ys.push({ v, lo: b[0], hi: b[2] });
    }
    return { xs, ys };
  };
  /** Like Figma, a dragged point also lines up with every other point, the ones on its own path too. */
  const withPoints = (t: Targets, moving: { id: number; key: string }[]): Targets => {
    const skip = new Set(moving.map((m) => `${m.id}:${m.key}`));
    for (const n of doc.shapes) {
      if (locked.has(n.id) || unseen(n)) continue;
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
  const boxesFor = (skip: number[]): Box[] => {
    const shapes = doc.shapes
      .filter((n) => !skip.includes(n.id) && !unseen(n))
      .flatMap((n) => {
        const b = selectionBounds(doc, [n.id]);
        return b ? [[b[0], b[1], b[2], b[3]] as Box] : [];
      });
    // In a component set, its sides count too: as far from one as from the other shows both gaps.
    const own = wholeSet ? undefined : (sets ?? []).find((s) => skip.some((id) => s.ids.includes(id)));
    return [...shapes, ...(around ?? []), ...(own ? wallsOf(own.page) : [])];
  };

  /** Where the pen would put its next point, and the guides it lines up with. Shown before the click, like Figma. */
  const [penAim, setPenAim] = useState<{ at: Point; guides: Guide[] } | null>(null);
  /** The freehand line being drawn, shown live before it becomes a clean path. */
  const sideTap = useRef<{ id: number; side: string; at: number } | null>(null);
  /** When a text box's side was last double-clicked (to change how it fits): that double-click starts no typing. */
  const sideFitAt = useRef(0);
  const [freeLine, setFreeLine] = useState<Point[] | null>(null);
  /** The arriving side's handle: the leaving one's mirror, or where ⌥ left it. */
  const penIn: Point | null = !penHandle
    ? null
    : penHandle.into !== undefined
      ? penHandle.into
      : [2 * penHandle.anchor[0] - penHandle.out[0], 2 * penHandle.anchor[1] - penHandle.out[1]];
  /**
   * What the pen would do to a picked path under the pointer, like Figma: a click on its line adds a point there
   * (`t` along piece `pc`), ⌥ on one of its points takes the point away.
   */
  const penEdit = (at: Point, alt: boolean): { id: number; at: Point; key?: string; pc?: Piece; t?: number } | null => {
    const near = unit * 7;
    const paths = selection.ids.map((id) => doc.nodes[id]).filter((n): n is SvgNode => n?.tag === 'path' && !locked.has(n.id) && !textOf(n));
    const points = paths.flatMap((n) =>
      shapeHandles(n)
        .filter((h) => h.kind === 'point')
        .map((h) => ({ id: n.id, at: h.at, key: h.key })),
    );
    const on = points.find((p) => Math.hypot(p.at[0] - at[0], p.at[1] - at[1]) <= near);
    if (alt) return on ?? null;
    if (on || penFrom) return null;
    let best: { id: number; pc: Piece; t: number; dist: number } | null = null;
    for (const n of paths)
      for (const pc of piecesOf(pathSegs(doc, n.id))) {
        const hit = nearestOn(pc, at);
        if (hit.dist <= near && (!best || hit.dist < best.dist)) best = { id: n.id, pc, t: hit.t, dist: hit.dist };
      }
    return best && { id: best.id, at: pointOn(best.pc, best.t), pc: best.pc, t: best.t };
  };
  const [penMark, setPenMark] = useState<{ at: Point; add: boolean } | null>(null);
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

  // The view can move during a drag (scrolled at the edge or with the wheel): then it is read again.
  useEffect(() => {
    const svg = svgRef.current;
    const clear = () => {
      ctmCache.current = null;
    };
    svg?.addEventListener('mvs-view', clear);
    return () => svg?.removeEventListener('mvs-view', clear);
  }, []);
  const toSvg = (event: { clientX: number; clientY: number }): Point => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    // Read once per drag (and when the view moves): reading it after each move's redraw made the
    // browser lay out the whole canvas first, every move (a traced logo with 12,000 points dragged at 6 frames a second).
    const drag = dragRef.current;
    let inv = drag && ctmCache.current?.drag === drag ? ctmCache.current.inv : null;
    if (!inv) {
      const ctm = svg.getScreenCTM();
      if (!ctm) return [0, 0];
      inv = ctm.inverse();
      ctmCache.current = drag ? { drag, inv } : null;
    }
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(inv);
    return [p.x, p.y];
  };
  // Snaps to the pixel grid, which starts at the frame's corner (a free layer's is the canvas's own). ⌘ (Ctrl) skips
  // snapping. With the pixel grid off, positions keep two decimals and only line up with other layers. A half-pixel
  // grid that shows moves it between the pixels.
  const between = showLayout && !freeLayer && layouts.some((g) => !g.off && g.snap && isHalfPixel(g, step)) ? step / 2 : 0;
  const snapTo = (v: number, corner: number) => {
    if (!pixelSnap) return Number(v.toFixed(2));
    const origin = freeLayer ? 0 : corner + between;
    return Math.round((v - origin) / step) * step + origin;
  };
  const snap = (p: Point, free: boolean): Point =>
    free ? [Number(p[0].toFixed(2)), Number(p[1].toFixed(2))] : [Number(snapTo(p[0], vx).toFixed(4)), Number(snapTo(p[1], vy).toFixed(4))];

  const startDrag = (event: ReactPointerEvent, drag: Drag) => {
    dragRef.current = drag;
    setHover(null);
    // While dragging, pictures draw with quick scaling (like Figma's lower quality while you move): smoothing a big
    // photo again on every frame made the drag lag. Full quality comes back on release.
    svgRef.current?.classList.add('mvs-canvas-dragging');
    try {
      svgRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // No live pointer (a synthetic event) — the drag still works without capture.
    }
  };

  const onPointerMove = (event: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag) {
      if (tool === 'pen') {
        const edit = penEdit(toSvg(event), event.altKey);
        setPenMark(edit && { at: edit.at, add: !edit.key });
        setPenAim(edit ? null : aimPen(event));
      }
      return;
    }
    const at = toSvg(event);
    if (drag.mode === 'free') {
      drag.pts.push(at);
      setFreeLine([...drag.pts]);
      return;
    }
    if (drag.mode === 'textbox') {
      // Text: a drag draws the box the words will wrap in, like Figma.
      drag.to = snap(at, free(event));
      const [[ax, ay], [bx, by]] = [drag.from, drag.to];
      if (!drag.started && Math.hypot(bx - ax, by - ay) < unit * 4) return;
      drag.started = true;
      setFreeLine([
        [ax, ay],
        [bx, ay],
        [bx, by],
        [ax, by],
        [ax, ay],
      ]);
      return;
    }
    // Space while drawing moves what's being drawn, like Figma: the shape's start, or the pen's point.
    if (spaceHeld.current && (drag.mode === 'draw' || drag.mode === 'pen')) {
      const start = drag.mode === 'draw' ? drag.from : drag.anchor;
      const hold = (heldAt.current ??= { at, start, out: drag.mode === 'pen' ? drag.out : undefined });
      const p = snap([hold.start[0] + at[0] - hold.at[0], hold.start[1] + at[1] - hold.at[1]], free(event));
      if (drag.mode === 'draw') drag.from = p;
      else {
        const [dx, dy] = [p[0] - hold.start[0], p[1] - hold.start[1]];
        drag.anchor = p;
        drag.out = hold.out && [hold.out[0] + dx, hold.out[1] + dy];
        drag.into = drag.into && [drag.into[0] + p[0] - start[0], drag.into[1] + p[1] - start[1]];
        if (drag.out) setPenHandle({ anchor: p, out: drag.out, into: drag.into });
        onPenBend(drag.out ?? null, drag.into, p);
        return;
      }
    } else heldAt.current = null;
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
      // ⌥ breaks the handles apart, like Figma: the arriving side stays as it was, only the leaving one turns.
      if (event.altKey && !drag.alt) drag.into = drag.out ? [2 * ax - drag.out[0], 2 * ay - drag.out[1]] : null;
      drag.alt = event.altKey;
      if (!drag.alt) drag.into = undefined;
      drag.out = out;
      setPenHandle({ anchor: drag.anchor, out, into: drag.into });
      onPenBend(out, drag.into);
      return;
    }
    if (!drag.started) {
      // A few pixels of slack, so a click never nudges anything.
      // (A new shape's start is on the grid, not where the press was: that press is measured from.)
      const pressed = drag.mode === 'draw' ? drag.pressed : drag.from;
      if (Math.hypot(at[0] - pressed[0], at[1] - pressed[1]) < unit * (drag.mode === 'draw' ? 5 : 3)) return;
      drag.base = onBeginEdit();
      dragWas.current = { source: drag.base, selection };
      drag.started = true;
      if (drag.mode === 'move') {
        // Like Figma: the shapes' top-left corner lands on the pixel grid, not just the move distance.
        const b = selectionBounds(doc, drag.ids);
        drag.anchor = b ? [b[0], b[1]] : undefined;
        drag.size = b ? [b[2] - b[0], b[3] - b[1]] : undefined;
        drag.targets = targetsFor(drag.ids);
        drag.boxes = boxesFor(drag.ids);
        drag.glide = !event.altKey && canGlide(drag.ids);
        // Option-drag, like Figma: leave the originals and drag a copy. (⌥ pressed or let go mid-drag: see dragKeys.)
        if (event.altKey) copyForDrag(drag);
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
      [dx, dy] = drawnReach(drag.kind, [dx, dy], [at[0] - a0[0], at[1] - a0[1]], step);
      const a: Point = event.altKey ? [a0[0] - dx, a0[1] - dy] : a0;
      const result = addShape(drag.base, drag.kind, a, [a0[0] + dx, a0[1] + dy], vectorFile);
      drag.select = result.select;
      onLive(result.source);
      return;
    }
    if (drag.mode === 'scale') {
      // Resize from a side or corner of the selection box. Shift keeps the proportions, Option resizes from the
      // centre, like Figma. The dragged edge lands on the pixel grid. A turned shape resizes in its own frame.
      const turn = drag.turn;
      const local = turn ? turnAbout(at, -turn.deg, turn.center) : at;
      const p = turn ? local : snap(at, free(event));
      const h = drag.handle;
      setGuides(
        !turn && !free(event) && !event.shiftKey && !event.altKey && drag.targets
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
      // The Scale tool keeps the proportions, like Figma's K.
      const locks = !drag.points && ratioLocked(doc, drag.ids);
      const keep = event.shiftKey || scaleTool || locks;
      if (keep && w0 > 1e-9 && h0 > 1e-9) {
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
      // Like Figma: a side dragged past the opposite one turns the shape over (not text, nor while proportions are kept).
      const over = !keep && !drag.points && !(drag.ids.length === 1 && doc.nodes[drag.ids[0]] && textOf(doc.nodes[drag.ids[0]]));
      const flips = { h: over && x2 < x1 - 1e-9, v: over && y2 < y1 - 1e-9 };
      if (flips.h) [x1, x2] = [x2, x1];
      if (flips.v) [y1, y2] = [y2, y1];
      const turned = (src: string) => flipped(src, drag.ids, flips);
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
      // A text box, like Figma: its sides set the width and the words wrap (Auto height); the top, bottom or a
      // corner make it Fixed size (the box keeps that height, the words stay at its top). The letters never stretch:
      // change their size with Size.
      const textNode = drag.ids.length === 1 ? doc.nodes[drag.ids[0]] : null;
      const t = textNode ? textOf(textNode) : null;
      const font = t && !t.onPath && !attr(textNode!, 'transform') ? textFontNow(t) : null;
      if (t && font && !scaleTool) {
        const vert = h.includes('n') || h.includes('s');
        let [l, r] = [x1, x1 + w];
        if (!h.includes('w') && !h.includes('e')) [l, r] = [drag.box[0], drag.box[2]];
        onLive(wrapTextTo(drag.base, textNode!.id, font, fx(l), fx(Math.max(min, r - l)), vert ? { top: fx(y1), height: fx(hh) } : undefined));
        return;
      }
      // Scale tool: strokes, radii, text and effects grow with the shape.
      const looks = (src: string) => (scaleTool && w0 > 1e-9 ? scaleLooks(src, drag.ids, fx(w) / w0, [bx1, by1], [fx(x1), fx(y1)]) : src);
      if (turn && drag.flat !== undefined) {
        onLive(
          rotateNodes(turned(looks(setSelectionBox(drag.flat, drag.ids, { x: fx(x1), y: fx(y1), w: fx(w), h: fx(hh) }))), drag.ids, turn.deg, turn.center),
        );
        return;
      }
      if (drag.glide === undefined) drag.glide = !scaleTool && canStretch(drag.ids);
      if (drag.glide && w0 > 1e-9 && h0 > 1e-9) {
        // Like Figma: the shapes stretch on screen; the file is rewritten once, on release.
        const b = { x: fx(x1), y: fx(y1), w: fx(w), h: fx(hh) };
        drag.stretch = { ...b, flips };
        const [ox, oy] = [b.x + (flips.h ? b.w : 0), b.y + (flips.v ? b.h : 0)];
        glideWith(
          drag.ids,
          `translate(${ox} ${oy}) scale(${((flips.h ? -1 : 1) * b.w) / w0} ${((flips.v ? -1 : 1) * b.h) / h0}) translate(${-bx1} ${-by1})`,
          false,
        );
        stretchBox(b);
        return;
      }
      onLive(turned(looks(setSelectionBox(drag.base, drag.ids, { x: fx(x1), y: fx(y1), w: fx(w), h: fx(hh) }))));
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
      } else {
        if (drag.glide === undefined) drag.glide = canGlide(drag.ids);
        if (drag.glide) {
          // Like Figma: the shapes turn on screen; the file is rewritten once, on release.
          drag.deg = deg;
          glideWith(drag.ids, `rotate(${deg} ${drag.center[0]} ${drag.center[1]})`);
        } else onLive(deg ? rotateNodes(drag.base, drag.ids, deg) : drag.base);
      }
      setTurn(deg);
      return;
    }
    if (drag.mode === 'corner') {
      // One picked corner, like Illustrator's live corner: how far its dot is pulled in sets its radius.
      const along = (at[0] - drag.corner[0]) * drag.dir[0] + (at[1] - drag.corner[1]) * drag.dir[1];
      let rr = Math.min(drag.max, Math.max(0, (along - drag.off) / drag.per));
      if (!free(event)) rr = Math.min(drag.max, Math.round(rr / step) * step);
      const base = drag.sharp === null ? drag.base : setAttrsOn(drag.base, [drag.ref.id], { d: drag.sharp });
      // Back at the corner: sharp again, like Figma's radius 0.
      drag.last = rr > 0 ? roundPoints(base, [drag.ref], rr) : base;
      onLive(drag.last);
      return;
    }
    if (drag.mode === 'gap') {
      // Smart selection: every gap changes together, on the pixel grid unless ⌘ is held.
      const k = drag.way === 'x' ? 0 : 1;
      let gap = (k ? drag.spacing.gapY : drag.spacing.gapX)! + (at[k] - drag.from[k]);
      if (!free(event)) gap = Math.round(gap / step) * step;
      onLive(respace(drag.base, drag.spacing, fx(Math.max(0, gap)), drag.way));
      return;
    }
    if (drag.mode === 'swap') {
      onLive(reorder(drag.base, drag.spacing, drag.index, nearestItem(drag.spacing, at)));
      return;
    }
    if (drag.mode === 'knob') {
      const t = drag.turn;
      const r = turnKnob(drag.flat, drag.id, drag.kind, t ? turnPoint(at, -t.deg, t.center) : at, event.shiftKey);
      setKnobText(r.text);
      onLive(t ? rotateNodes(r.source, [drag.id], t.deg, t.center) : r.source);
      return;
    }
    if (drag.mode === 'radius') {
      // Corner radius: how far the dot is pulled in from its corner, on the pixel grid unless ⌘ is held.
      const t = drag.turn;
      const p = t ? turnPoint(at, -t.deg, t.center) : at;
      const set = (patch: Record<string, string | null>) => {
        const next = setAttrsOn(drag.flat ?? drag.base, [drag.id], patch);
        onLive(t ? rotateNodes(next, [drag.id], t.deg, t.center) : next);
      };
      const along = ((p[0] - drag.corner[0]) * drag.dir[0] + (p[1] - drag.corner[1]) * drag.dir[1]) / 2;
      let rr = Math.min(drag.max, Math.max(0, along));
      if (!free(event)) rr = Math.min(drag.max, Math.round(rr / step) * step);
      if (drag.one) {
        // Figma's ⌥-drag: just this corner (the others keep theirs).
        const radii = drag.radii.map((c, k) => (k === drag.index ? fx(rr) : c));
        const max = Math.max(...radii);
        set({ [CORNERS_ATTR]: radii.map((c) => String(c)).join(' '), rx: max ? String(fx(max)) : null, ry: null });
        return;
      }
      set({ rx: rr ? String(fx(rr)) : null, ry: null, [CORNERS_ATTR]: null });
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
        if (drag.control || drag.lineFrom) {
          const [ax, ay] = drag.lineFrom ?? drag.start;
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
        // Angle and length: the other handle matches this one's length too (Figma's mirroring).
        const len = tw.same ? d : tw.len;
        if (d > 1e-6) out = moveHandleIn(out, drag.id, tw.key, [fx(tw.anchor[0] - (dx / d) * len), fx(tw.anchor[1] - (dy / d) * len)]);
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
      // (With nothing to place, the distance itself is snapped, never by the half-pixel grid's half.)
      if (free(event) || !drag.anchor) d = free(event) ? snap(raw, true) : [fx(snapTo(raw[0], vx) - between), fx(snapTo(raw[1], vy) - between)];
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
          // Every edge and centre that's lined up now, each line running to all it's lined up with, like Figma.
          for (const v of gx ? new Set([nx, nx + w / 2, nx + w]) : []) {
            const [lo, hi] = spanAt(drag.targets.xs, v);
            if (lo <= hi) next.push({ x1: v, y1: Math.min(lo, ny), x2: v, y2: Math.max(hi, ny + h) });
          }
          for (const v of gy ? new Set([ny, ny + h / 2, ny + h]) : []) {
            const [lo, hi] = spanAt(drag.targets.ys, v);
            if (lo <= hi) next.push({ x1: Math.min(lo, nx), y1: v, x2: Math.max(hi, nx + w), y2: v });
          }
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
      if (!drag.copiedFrom) drag.base = onMoving?.(drag.ids, toSvg(event), drag.base) || drag.base;
      drag.shift = d;
      if (drag.glide) {
        glideTo(drag.ids, d);
        setDragShift(d);
      } else onLive(translateNodes(drag.base, drag.ids, d[0], d[1]));
      setGuides(next);
      // Shift may have put one axis back; its gaps no longer hold.
      setGaps(even.filter((g) => (g.y1 === g.y2 ? d[0] !== 0 || !event.shiftKey : d[1] !== 0 || !event.shiftKey)));
    }
  };

  const endDrag = (event: ReactPointerEvent) => {
    const d = dragRef.current;
    setTurn(null);
    setKnobText('');
    setPenHandle(null);
    if (d?.mode === 'textbox') {
      setFreeLine(null);
      const [[ax, ay], [bx, by]] = [d.from, d.to];
      const box: Point = [Math.abs(bx - ax), Math.abs(by - ay)];
      if (d.started && box[0] > 0 && box[1] > 0) onTextClick?.([Math.min(ax, bx), Math.min(ay, by)], undefined, box);
      else {
        // Like Figma: the Text tool on a text goes into it, with the caret there; anywhere else it starts a new one.
        const on = pickAt(
          hitShapes.filter((h) => textOf(h.node)).map((h) => ({ ...h, inside: true, within: h.masks })),
          d.from,
          0,
        );
        if (on !== null) onEditText?.(on);
        else onTextClick?.(d.from);
      }
    }
    if (d?.mode === 'free') {
      setFreeLine(null);
      if (d.pts.length > 1) onFreehand?.(d.kind, d.pts);
    }
    if (d?.mode === 'move' && d.glide && d.started) {
      // Like Figma: the shapes slid while dragged; the file changes once, now. The slide comes off as the moved
      // shapes are drawn (see the layout effect on the glide), so nothing jumps back for a frame.
      const next = d.shift ? translateNodes(d.base, d.ids, d.shift[0], d.shift[1]) : d.base;
      settleGlide(next);
    }
    if ((d?.mode === 'rotate' || d?.mode === 'scale') && d.glide && d.started) {
      // A turn or resize that glided: the file changes once, now (the glide comes off as the result is drawn).
      const next =
        d.mode === 'rotate'
          ? d.deg
            ? rotateNodes(d.base, d.ids, d.deg)
            : d.base
          : d.stretch
            ? flipped(setSelectionBox(d.base, d.ids, d.stretch), d.ids, d.stretch.flips)
            : d.base;
      settleGlide(next);
    }
    if (d?.mode === 'move' && d.started && d.copiedFrom) onCopied?.(d.copiedFrom);
    if (d?.mode === 'move' && d.started) onMoving?.(null, null);
    if (d?.mode === 'move' && d.started && !vt) onMoved?.(d.ids, toSvg(event));
    // A click (no drag) on something picked under a mask goes to what's seen there, like Figma: another shape, or, where
    // the mask lets nothing show, nothing.
    // So does a click inside a picked shape with no fill (its middle only drags it).
    if (d?.mode === 'move' && !d.started && !vt && !event.shiftKey && hitShapes.some((h) => h.isMask || ((h.masks || !h.solid) && selected.has(h.node.id)))) {
      const at = toSvg(event);
      const seen = pickAt(
        hitShapes.filter((h) => !h.isMask).map((h) => ({ ...h, inside: h.solid, within: h.masks })),
        at,
        hitUnit * 12,
      );
      if (seen === null) onSelect(at[0] >= vx && at[0] <= vx + vw && at[1] >= vy && at[1] <= vy + vh && !freeLayer ? FRAME_SELECTION : EMPTY_SELECTION);
      else if (!selected.has(seen)) {
        const to = free(event) ? doc.nodes[seen] : clickLayer(doc, selection.ids, seen, selection.layer);
        onSelect({ ids: shapesWithin(doc, to), layer: to.id, point: null });
      } else if (d.tap?.length) onSelect({ ids: d.tap, layer: d.tapLayer, point: null });
    } else if (d?.mode === 'move' && !d.started && d.tap) {
      // (An empty tap: a click in a gap between the picked shapes, which lets go of them, like Figma.)
      if (d.tap.length || event.shiftKey) onSelect({ ids: d.tap, layer: d.tapLayer, point: null });
      else {
        const [x, y] = toSvg(event);
        onSelect(!freeLayer && x >= vx && x <= vx + vw && y >= vy && y <= vy + vh ? FRAME_SELECTION : EMPTY_SELECTION);
      }
    } else if (d && !d.started && !vt && (d.mode === 'scale' || d.mode === 'rotate' || d.mode === 'swap' || d.mode === 'gap')) {
      // A click (no drag) on a handle, a spacing bar or a swap dot is a click on the shape under it, like Figma: out of
      // several picked, it picks that one alone (Shift: takes it out).
      const at = toSvg(event);
      const seen = pickAt(
        hitShapes.filter((h) => !h.isMask && selected.has(h.node.id)).map((h) => ({ ...h, inside: h.solid, within: h.masks })),
        at,
        hitUnit * 12,
      );
      if (seen !== null) {
        const to = clickLayer(doc, selection.ids, seen, selection.layer);
        const mine = shapesWithin(doc, to);
        if (event.shiftKey) onSelect({ ids: selection.ids.filter((id) => !mine.includes(id)), point: null });
        else if (mine.length !== selection.ids.length) onSelect({ ids: mine, layer: to.id, point: null });
      }
    }
    if (d?.mode === 'draw') {
      if (d.started) onDrawn?.(d.select ?? []);
      else {
        // A click without dragging adds Figma's default 100 × 100 shape; on a small artboard, a third of its size.
        const size = vw / step >= 200 ? 100 * step : Math.max(step, Math.round(vw / 3));
        const end: Point = d.kind === 'line' ? [d.from[0] + size, d.from[1]] : [d.from[0] + size, d.from[1] + size];
        const result = addShape(onBeginEdit(), d.kind, d.from, end, vectorFile);
        onLive(result.source);
        onDrawn?.(result.select ?? []);
      }
    }
    if (dragRef.current && svgRef.current?.hasPointerCapture(event.pointerId)) {
      svgRef.current.releasePointerCapture(event.pointerId);
    }
    if (d?.mode === 'corner' && d.started) {
      // The corner stays picked (as the round's end, when it's rounded), so its dot stays to change it again.
      const now = parseSvg(d.last ?? doc.source).nodes[d.ref.id];
      const nd = now ? (attr(now, 'd') ?? '') : '';
      const i = Number(d.ref.key.split(':')[0]);
      const key = roundedCorner(nd, i + 1) ? `${i + 1}:end` : roundedCorner(nd, i) || cornerWidget(nd, i) ? `${i}:end` : null;
      onSelect({ ids: [d.ref.id], point: key ? { id: d.ref.id, key } : null });
    }
    dragRef.current = null;
    svgRef.current?.classList.remove('mvs-canvas-dragging');
    setGuides([]);
    setGaps([]);
    setOnLine(null);
  };

  /** Swaps the moving shapes for a copy of them, leaving the originals where they were (⌥-drag). */
  const copyForDrag = (drag: Extract<Drag, { mode: 'move' }>) => {
    const copy = duplicateOrInstance(drag.base, drag.ids);
    if (!copy.select?.length) return;
    drag.plain = { base: drag.base, ids: drag.ids };
    drag.copiedFrom = drag.anchor;
    drag.base = copy.source;
    drag.ids = copy.select;
    onSelect({ ids: copy.select, point: null });
  };

  useEffect(() => {
    dragKeys.current = (e) => {
      const d = dragRef.current;
      // ⌥ pressed during a move leaves the originals and moves a copy from here; let go, and it's a plain move again,
      // like Figma.
      if (e.key === 'Alt' && d?.mode === 'move' && d.started && !e.repeat) {
        const press = e.type === 'keydown';
        if (press === !!d.copiedFrom) return;
        if (gliding.current) endGlide();
        d.glide = false;
        if (press) copyForDrag(d);
        else if (d.plain) {
          d.base = d.plain.base;
          d.ids = d.plain.ids;
          d.plain = undefined;
          d.copiedFrom = undefined;
          onSelect({ ids: d.ids, point: null });
        }
        const [dx, dy] = d.shift ?? [0, 0];
        onLive(translateNodes(d.base, d.ids, dx, dy));
        return;
      }
      if (e.code === 'Space') {
        if (e.type === 'keyup') spaceHeld.current = false;
        else if (d?.mode === 'draw' || d?.mode === 'pen') {
          spaceHeld.current = true;
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      if (e.key !== 'Escape' || e.type !== 'keydown' || !d?.started || d.mode === 'pen') return;
      // Esc during a drag puts everything back, like Figma.
      e.preventDefault();
      e.stopImmediatePropagation();
      dragRef.current = null;
      svgRef.current?.classList.remove('mvs-canvas-dragging');
      setTurn(null);
      setKnobText('');
      setFreeLine(null);
      setGuides([]);
      setGaps([]);
      setOnLine(null);
      if (d.mode === 'textbox' || d.mode === 'free') return;
      const was = dragWas.current;
      if (gliding.current) endGlide();
      if (!was) return;
      onLive(was.source);
      onCancelEdit?.();
      onSelect(was.selection);
    };
  });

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
    if (vt && event.shiftKey && shapeHandles(node).find((h) => h.key === key)?.kind !== 'control') {
      // Editing points: Shift-click adds a point to the picked points, or takes it out, like Figma. (Shift on a curve
      // handle keeps its drag straight instead, below.)
      const cur = selection.points ?? (selection.point ? [selection.point] : []);
      const has = cur.some((p) => p.id === node.id && p.key === key);
      if (!has) {
        const next = [...cur, { id: node.id, key }];
        onSelect({ ids: [...new Set([...selection.ids, node.id])], point: next[next.length - 1] ?? null, points: next.length > 1 ? next : undefined });
        return;
      }
      // (A picked point: Shift-drag moves the picked points straight, below; a click without a move takes it out.)
    }
    if (vt && event.altKey && shapeHandles(node).find((h) => h.key === key)?.kind === 'point') {
      // Option-click a point: its curve handles go, so it's a sharp corner, like Figma.
      setSmooth(node, key, false);
      return;
    }
    if (lineEnds && node.id === boxIds[0]) {
      // A picked line, like Figma: an end is dragged on its own, the line stays picked (Shift: 45° steps from the other end).
      const ends = shapeHandles(node).filter((h) => h.kind === 'point');
      const other = ends.find((h) => h.key !== key)?.at;
      startDrag(event, {
        mode: 'point',
        base: doc.source,
        id: node.id,
        key,
        started: false,
        from,
        start: ends.find((h) => h.key === key)?.at,
        lineFrom: other,
      });
      return;
    }
    if (event.shiftKey && !vt) {
      // Shift-click selects the whole element (and drags it). Editing points, Shift keeps a handle's drag straight instead.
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
    // Editing points of several shapes keeps them all in edit, like Figma (the same ids, so nothing else redraws: on a
    // traced logo, narrowing to one shape redrew the other shapes' thousands of points as the drag began).
    onSelect({ ids: vt && selected.has(node.id) ? selection.ids : [node.id], point: { id: node.id, key } });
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
      twin: me?.anchor && isUnmirrored(node, me.anchor) ? undefined : keptTwin(node, handles, me),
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
    // Point editing, like Figma: a click on a boolean group's result goes on with the shape under the pointer.
    // So does ⌘-click (deep select): the result itself can't be moved.
    if ((vt || event.metaKey || event.ctrlKey) && attr(node, 'data-mvs-made') === 'bool') {
      const inner = boolSourceAt(doc, node, toSvg(event));
      if (inner !== null) return onSelect({ ids: [inner], point: null });
    }
    let ids = selection.ids;
    // Like Figma, a click picks the shape's whole group; once inside a group (one of its shapes picked alone),
    // clicks pick single shapes in it.
    // ⌘-click (Ctrl on Windows) picks the shape itself, straight through its groups, like Figma's deep select.
    const deepClick = event.metaKey || event.ctrlKey;
    const target = deepClick ? node : clickLayer(doc, selection.ids, node.id, selection.layer);
    const pickIds = shapesWithin(doc, target);
    let layer: number | undefined;
    if (event.shiftKey) ids = selected.has(node.id) ? ids.filter((id) => !pickIds.includes(id)) : [...new Set([...ids, ...pickIds])];
    // ⌘-click on a layer of what's selected picks just that layer, like Figma (a plain click keeps the group to drag).
    else if (!selected.has(node.id) || selection.point || deepClick) [ids, layer] = [pickIds, target.id];
    else layer = selection.layer;
    // Like Figma: a press on what's picked can still become a drag of all of it (straight, with Shift). Only a click
    // that doesn't move takes it out (Shift) or picks just it out of several.
    const same = ids.length === selection.ids.length && ids.every((id) => selected.has(id));
    const one = same && !event.shiftKey ? pickIds : ids;
    const tap = selected.has(node.id) && !vt && (event.shiftKey || one.length !== selection.ids.length) ? one : undefined;
    if (tap && !selection.point)
      return startDrag(event, {
        mode: 'move',
        base: doc.source,
        ids: selection.ids,
        started: false,
        from: toSvg(event),
        tap,
        tapLayer: event.shiftKey ? undefined : target.id,
      });
    onSelect({ ids, layer, point: null });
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
      startDrag(event, { mode: 'draw', kind: tool, base: doc.source, from: snap(toSvg(event), free(event)), pressed: toSvg(event), started: false });
      return;
    }
    if (isFree(tool)) {
      event.stopPropagation();
      const at = toSvg(event);
      startDrag(event, { mode: 'free', kind: tool, pts: [at], started: false });
      setFreeLine([at]);
      return;
    }
    if (tool === 'curve') {
      event.stopPropagation();
      onCurveClick?.(snap(toSvg(event), free(event)));
      return;
    }
    if (tool === 'text') {
      // Logos: a click places text there (its top-left corner), like Illustrator's type tool.
      // No default focus move on the press: it would take the focus from the new text box, so typing went nowhere.
      event.stopPropagation();
      event.preventDefault();
      const from = snap(toSvg(event), free(event));
      startDrag(event, { mode: 'textbox', from, to: from, started: false });
      return;
    }
    if (tool === 'pen') {
      event.stopPropagation();
      const edit = penEdit(toSvg(event), event.altKey);
      if (edit) {
        setPenMark(null);
        if (edit.key) {
          const out = deletePoint(onBeginEdit(), edit.id, edit.key);
          onLive(out);
          // Its last point gone, the path is too (and the ones after it move up a place).
          const gone = parseSvg(out).shapes.length < doc.shapes.length;
          onSelect({ ids: gone ? selection.ids.filter((k) => k !== edit.id).map((k) => (k > edit.id ? k - 1 : k)) : selection.ids, point: null });
        } else {
          const src = setPathSegs(onBeginEdit(), edit.id, insertPointAt(pathSegs(doc, edit.id), edit.pc!.index, edit.t!).segs);
          onLive(src);
          const node = parseSvg(src).nodes[edit.id];
          const made = node && shapeHandles(node).find((q) => q.kind === 'point' && Math.hypot(q.at[0] - edit.at[0], q.at[1] - edit.at[1]) < 1e-3);
          onSelect({ ids: selection.ids, point: made ? { id: edit.id, key: made.key } : null });
        }
        return;
      }
      if (event.altKey && !penFrom) return;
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
    const r = reference;
    if (!event.shiftKey && r?.visible && onPickReference && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) {
      // Picked here; the press doesn't go on to draw a drag-select box (which would pick nothing on release).
      event.stopPropagation();
      onPickReference();
      return;
    }
    // Editing points, a press on empty canvas lets go of the points but stays in the edit, like Figma.
    if (!event.shiftKey)
      onSelect(vt ? { ids: selection.ids, point: null } : !freeLayer && x >= vx && x <= vx + vw && y >= vy && y <= vy + vh ? FRAME_SELECTION : EMPTY_SELECTION);
  };

  /*
   * The selection box, like Figma's: drag a side or corner to resize, just outside a corner to rotate, and the dots
   * inside a rectangle's corners to round them. Points drawn on top still win where they sit on the box.
   */
  /** Double-click a side of a text box, like Figma: left or right makes it Auto width, top or bottom Auto height. */
  const fitText = (node: SvgNode, side: string, e: ReactPointerEvent): boolean => {
    const t = textOf(node);
    if (!t || t.onPath) return false;
    const last = sideTap.current;
    sideTap.current = { id: node.id, side, at: e.timeStamp };
    if (!last || last.id !== node.id || last.side !== side || e.timeStamp - last.at > 400 || !t.wrap) return false;
    const font = textFontNow(t);
    if (!font) return false;
    e.stopPropagation();
    sideTap.current = null;
    sideFitAt.current = e.timeStamp;
    onLive(setText(onBeginEdit(), node.id, font, { ...t, wrap: side === 'n' || side === 's' ? t.wrap : 0, boxH: 0 }));
    return true;
  };
  let transformBox: React.ReactNode = null;
  const boxIds = useMemo(() => selection.ids.filter((id) => doc.nodes[id] && !locked.has(id)), [selection.ids, doc, locked]);
  const arrowEnds = boxIds.length === 1 ? straightEnds(doc.nodes[boxIds[0]]) : null;
  const onlyLine = boxIds.length === 1 && (doc.nodes[boxIds[0]].tag === 'line' || arrowEnds !== null);
  /** A picked line shows its two ends to drag, like Figma. */
  const lineEnds = onlyLine && tool === 'select' && !vt && picking && !grouped.has(boxIds[0]) && !instanceOf(doc, boxIds[0]);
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
    (tool === 'select' && !vt && !typing && boxIds.length && !onlyLine && !selection.point && !selection.points?.length ? sameBounds(doc, boxIds) : null);
  const boxPts = pointsBox ? (boxPoints ?? undefined) : undefined;
  // A lone line has no box, but still gets its W × H under it (Figma shows e.g. "12 × 0" for a flat line).
  const lineBox =
    !bb && onlyLine && tool === 'select' && !vt && !selection.point && !selection.points?.length
      ? arrowEnds
        ? ([
            Math.min(arrowEnds[0][0], arrowEnds[1][0]),
            Math.min(arrowEnds[0][1], arrowEnds[1][1]),
            Math.max(arrowEnds[0][0], arrowEnds[1][0]),
            Math.max(arrowEnds[0][1], arrowEnds[1][1]),
          ] as const)
        : selectionBounds(doc, boxIds)
      : null;
  if (lineBox) {
    const per = ((doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw) / vw;
    const line = doc.nodes[boxIds[0]];
    const reach = strokeReach(doc, line);
    const text = `${fmt((lineBox[2] - lineBox[0]) * per, 2)} × ${fmt((lineBox[3] - lineBox[1]) * per, 2)}`;
    transformBox = <SizePill x={(lineBox[0] + lineBox[2]) / 2} y={lineBox[3] + reach + unit * 8} unit={unit} text={text} />;
  }
  // One turned shape: its box turns with it, like Figma's (drawn in the shape's own frame).
  const turnedBox = bb && !boxPts && boxIds.length === 1 ? localBox(doc, boxIds[0]) : null;
  if (bb) {
    const [x1, y1, x2, y2] = turnedBox
      ? [
          turnedBox.center[0] - turnedBox.w / 2,
          turnedBox.center[1] - turnedBox.h / 2,
          turnedBox.center[0] + turnedBox.w / 2,
          turnedBox.center[1] + turnedBox.h / 2,
        ]
      : bb;
    const turnTf = turnedBox ? `rotate(${turnedBox.deg} ${turnedBox.center[0]} ${turnedBox.center[1]})` : undefined;
    const turnInfo = turnedBox ? { deg: turnedBox.deg, center: turnedBox.center } : undefined;
    const w = x2 - x1;
    const h = y2 - y1;
    const hs = unit * 7;
    const tiny = w / unit < 24 || h / unit < 24;
    // Evenly spaced layers (2 or more, side by side): their gaps get handles, like Figma's smart selection.
    const spacing = !turnedBox && boxIds.length > 1 ? sameSpacing(doc, boxIds, unit * 1.5) : null;
    const begin = (e: ReactPointerEvent, drag: Drag) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      startDrag(e, drag);
    };
    // Like Figma: only the corners show; each side is grabbed anywhere along it.
    const handles: { k: string; at: Point; cur: string; w?: number; h?: number }[] = [
      ...(tiny
        ? []
        : [
            { k: 'n', at: [(x1 + x2) / 2, y1] as Point, cur: 'ns', w, h: hs },
            { k: 'e', at: [x2, (y1 + y2) / 2] as Point, cur: 'ew', w: hs, h },
            { k: 's', at: [(x1 + x2) / 2, y2] as Point, cur: 'ns', w, h: hs },
            { k: 'w', at: [x1, (y1 + y2) / 2] as Point, cur: 'ew', w: hs, h },
          ]),
      { k: 'nw', at: [x1, y1] as Point, cur: 'nwse' },
      { k: 'ne', at: [x2, y1] as Point, cur: 'nesw' },
      { k: 'se', at: [x2, y2] as Point, cur: 'nwse' },
      { k: 'sw', at: [x1, y2] as Point, cur: 'nesw' },
    ].filter((hd) => (w > 1e-9 || !/[we]/.test(hd.k)) && (h > 1e-9 || !/[ns]/.test(hd.k)));
    const center: Point = [(x1 + x2) / 2, (y1 + y2) / 2];
    const single = !boxPts && boxIds.length === 1 ? doc.nodes[boxIds[0]] : null;
    // (A turned one is worked on turned back level, then turned again.)
    const level = turnedBox && single ? levelOf(doc, single.id, turnedBox.deg, turnedBox.center) : null;
    const plain = level ? level.nodes[single!.id] : single;
    // Neither shows on an instance, like Figma: its shape is the main component's.
    const own = !!plain && !attr(plain, 'transform') && !instanceOf(doc, single!.id) && !placedTransform(doc, single!);
    const rect = own && plain.tag === 'rect' && attr(plain, 'data-mvs-shape') !== 'slice' ? plain : null;
    const knobs = plain && own && w / unit >= 40 && h / unit >= 40 ? knobsOf(plain, unit * 14) : [];
    // Corner-radius dots: only on a plain rectangle big enough on screen to grab them.
    let dots: { at: Point; corner: Point; dir: Point }[] = [];
    let maxRadius = 0;
    let radii = [0, 0, 0, 0];
    if (rect && w / unit >= 40 && h / unit >= 40) {
      maxRadius = Math.min(w, h) / 2;
      const rx = Math.min(maxRadius, parseFloat(attr(rect, 'rx') ?? attr(rect, 'ry') ?? '0') || 0);
      // Each dot sits at its own corner's radius (independent corners), or at the shared one.
      const own = (attr(rect, CORNERS_ATTR) ?? '').trim().split(/\s+/).map(Number);
      radii = own.length === 4 && own.every(Number.isFinite) ? own : [rx, rx, rx, rx];
      const dAt = (k: number) => Math.min(maxRadius, Math.max(Math.min(maxRadius, radii[k]), unit * 14));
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
      ).map(([corner, dir], k) => ({ corner, dir, at: [corner[0] + dir[0] * dAt(k), corner[1] + dir[1] * dAt(k)] }));
    }
    const rectId = rect?.id ?? -1;
    const onRadiusDown = (e: ReactPointerEvent<SVGCircleElement>) => {
      const index = Number(e.currentTarget.dataset.corner);
      const dot = dots[index];
      const one = e.altKey || (rect ? attr(rect, CORNERS_ATTR) !== undefined : false);
      if (dot)
        begin(e, {
          mode: 'radius',
          base: doc.source,
          turn: turnInfo,
          flat: level?.source,
          id: rectId,
          corner: dot.corner,
          dir: dot.dir,
          max: maxRadius,
          started: false,
          from: toSvg(e),
          index,
          one,
          radii,
        });
    };
    transformBox = (
      <g className={`mvs-tbox${selComponent ? ' is-component' : ''}`}>
        <rect
          x={x1}
          y={y1}
          width={Math.max(w, 0)}
          height={Math.max(h, 0)}
          transform={turnTf}
          className="mvs-tbox-line"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
        {/* W × H under the box, like Figma's; it updates live while resizing. */}
        {(() => {
          const px = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw;
          const per = px / vw;
          // While turning it shows the angle instead, like Figma.
          const text = knobText || turn !== null ? knobText || `${turn === null ? 0 : -turn}°` : `${fmt(Math.abs(w) * per, 2)} × ${fmt(Math.abs(h) * per, 2)}`;
          // A turned box: the pill sits under the whole turned shape, level.
          const cx = turnedBox ? (bb[0] + bb[2]) / 2 : (x1 + x2) / 2;
          // Below the stroke too, not just the outline, so it never sits on the drawing.
          const reach = Math.max(0, ...boxIds.map((id) => strokeReach(doc, doc.nodes[id])));
          const ty = (turnedBox ? bb[3] : Math.max(y1, y2)) + reach + unit * 8;
          return <SizePill x={cx} y={ty} unit={unit} text={text} />;
        })()}
        {/* Rotate zones sit just outside each corner. */}
        <g transform={turnTf}>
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
              x={hd.at[0] - (hd.w ?? hs) / 2}
              y={hd.at[1] - (hd.h ?? hs) / 2}
              width={hd.w ?? hs}
              height={hd.h ?? hs}
              data-side={hd.k}
              className={`mvs-tbox-handle${hd.w ? ' is-side' : ''}`}
              data-cur={hd.cur}
              vectorEffect="non-scaling-stroke"
              onPointerDown={(e) => {
                if (e.button === 0 && single && fitText(single, hd.k, e)) return;
                begin(e, {
                  mode: 'scale',
                  base: doc.source,
                  ids: boxIds,
                  box: [x1, y1, x2, y2],
                  handle: hd.k,
                  started: false,
                  from: toSvg(e),
                  points: boxPts,
                  turn: turnInfo,
                  flat: turnInfo ? rotateNodes(doc.source, boxIds, -turnInfo.deg, turnInfo.center) : undefined,
                });
              }}
            />
          ))}
        </g>
        {!gradHandles && (rect || knobs.length > 0) && (
          <g transform={turnTf}>
            {rect &&
              dots.map((dot, i) => (
                <circle key={`rad${i}`} cx={dot.at[0]} cy={dot.at[1]} r={unit * 4} className="mvs-tbox-radius" data-corner={i} onPointerDown={onRadiusDown} />
              ))}
            {/* An arc's, polygon's or star's own dots, like Figma's. */}
            {knobs.map((k) => (
              <circle
                key={k.kind}
                cx={k.at[0]}
                cy={k.at[1]}
                r={unit * 4}
                className="mvs-tbox-radius"
                data-knob={k.kind}
                onPointerDown={(e) =>
                  begin(e, {
                    mode: 'knob',
                    base: doc.source,
                    started: false,
                    from: toSvg(e),
                    id: single!.id,
                    kind: k.kind,
                    flat: level?.source ?? doc.source,
                    turn: turnInfo,
                  })
                }
              >
                <title>{k.label}</title>
              </circle>
            ))}
          </g>
        )}
        {/* Figma's smart selection: a pink bar in each even gap changes them all; a ring in each layer moves it to another's place. */}
        {spacing &&
          spacing.items.flatMap((it, i) =>
            (['x', 'y'] as const).map((way) => {
              const horiz = way === 'x';
              const prev = spacing.items.find((p) => (horiz ? p.row === it.row && p.col === it.col - 1 : p.col === it.col && p.row === it.row - 1));
              if (!prev || (horiz ? spacing.gapX : spacing.gapY) === null) return null;
              const a = horiz ? prev.box[2] : prev.box[3];
              const b = horiz ? it.box[0] : it.box[1];
              const lo = horiz ? Math.max(prev.box[1], it.box[1]) : Math.max(prev.box[0], it.box[0]);
              const hi = horiz ? Math.min(prev.box[3], it.box[3]) : Math.min(prev.box[2], it.box[2]);
              const mid = (a + b) / 2;
              const across = lo <= hi ? (lo + hi) / 2 : horiz ? (y1 + y2) / 2 : (x1 + x2) / 2;
              const len = unit * 12;
              return (
                <g key={`gap${way}${i}`} className="mvs-gap-handle" data-gap={i - 1}>
                  <rect
                    x={horiz ? a : across - len}
                    y={horiz ? across - len : a}
                    width={horiz ? Math.max(0, b - a) : len * 2}
                    height={horiz ? len * 2 : Math.max(0, b - a)}
                    className="mvs-gap-area"
                  />
                  <rect
                    x={horiz ? mid - unit : across - len / 2}
                    y={horiz ? across - len / 2 : mid - unit}
                    width={horiz ? unit * 2 : len}
                    height={horiz ? len : unit * 2}
                    rx={unit}
                    className="mvs-gap-bar"
                    style={{ cursor: horiz ? 'ew-resize' : 'ns-resize' }}
                    onPointerDown={(e) => begin(e, { mode: 'gap', base: doc.source, started: false, from: toSvg(e), spacing, way })}
                  />
                </g>
              );
            }),
          )}
        {spacing &&
          spacing.items.length > 1 &&
          spacing.items.map((it, i) =>
            (it.box[2] - it.box[0]) / unit < 24 || (it.box[3] - it.box[1]) / unit < 24 ? null : (
              <circle
                key={`swap${i}`}
                cx={(it.box[0] + it.box[2]) / 2}
                cy={(it.box[1] + it.box[3]) / 2}
                r={unit * 4}
                className="mvs-swap-dot"
                data-swap={i}
                onPointerDown={(e) => begin(e, { mode: 'swap', base: doc.source, started: false, from: toSvg(e), spacing, index: i })}
              />
            ),
          )}
      </g>
    );
  }

  // Point editing, one corner picked: a dot inside it to round just that corner (or change its round, or make it
  // sharp again by pulling the dot back to the corner), like Illustrator's live corners.
  let cornerDot: React.ReactNode = null;
  if (vt && tool === 'select' && !(selection.points && selection.points.length > 1)) {
    type Corner = { id: number; index: number; rounded: ReturnType<typeof roundedCorner>; w: NonNullable<ReturnType<typeof cornerWidget>> };
    const corners: Corner[] = [];
    const pathOf = (id: number) => {
      const n = doc.nodes[id];
      return n?.tag === 'path' && !attr(n, 'transform') && attr(n, TEXT_ATTR) === undefined ? (attr(n, 'd') ?? '') : null;
    };
    // Every rounded corner of the shapes being edited keeps its dot, so its round can be changed (or made sharp) any time.
    for (const id of selection.ids.slice(0, 12)) {
      const d = pathOf(id);
      if (d === null) continue;
      for (const { index, rounded } of roundedCorners(d)) {
        const w = cornerWidget(rounded.sharp, rounded.corner);
        if (w) corners.push({ id, index, rounded, w });
      }
    }
    // A picked sharp corner gets one too, to round it.
    const pt = selection.point;
    const pd = pt && pt.key.endsWith(':end') ? pathOf(pt.id) : null;
    if (pt && pd !== null) {
      const index = Number(pt.key.split(':')[0]);
      const w = roundedCorner(pd, index) ? null : cornerWidget(pd, index);
      if (w) corners.push({ id: pt.id, index, rounded: null, w });
    }
    // The dot sits a little inside the middle of the curve (corner → curve middle is r × (per − 1)), so a full round's
    // dot never lands on the round's centre, where another point often is. Near-straight corners keep a usable pull.
    const dotOff = unit * 18;
    const dotPer = (per: number) => Math.max(per - 1, 0.25);
    const onCornerDown = (e: ReactPointerEvent<SVGCircleElement>) => {
      const c = corners[Number(e.currentTarget.dataset.corner)];
      if (!c || e.button !== 0) return;
      e.stopPropagation();
      startDrag(e, {
        mode: 'corner',
        base: doc.source,
        sharp: c.rounded?.sharp ?? null,
        ref: { id: c.id, key: `${c.rounded ? c.rounded.corner : c.index}:end` },
        corner: c.w.at,
        dir: c.w.dir,
        per: dotPer(c.w.perRadius),
        off: dotOff,
        max: c.w.max,
        started: false,
        from: toSvg(e),
      });
    };
    cornerDot = corners.map(({ id, index, rounded, w }, i) => {
      const gap = dotOff + (rounded?.r ?? 0) * dotPer(w.perRadius);
      return (
        <circle
          key={`corner${id}:${index}`}
          cx={w.at[0] + w.dir[0] * gap}
          cy={w.at[1] + w.dir[1] * gap}
          r={unit * 4}
          className="mvs-tbox-radius"
          data-corner={i}
          onPointerDown={onCornerDown}
        />
      );
    });
  }

  /*
   * Option-hover measuring: red lines and pixel distances from the selection to the shape under the pointer, or to
   * the icon's edges when the pointer is on nothing.
   */
  let measure: React.ReactNode = null;
  if (measuring && bb && tool === 'select') {
    // Like Figma: to the shape under the pointer; else to another artboard or canvas layer there; else to this
    // artboard's edges (a canvas layer has none: nothing to measure to).
    const onShape = hover !== null && !selection.ids.includes(hover) && doc.nodes[hover];
    const target = onShape ? selectionBounds(doc, [hover]) : (measureTo ?? (freeLayer ? null : ([vx, vy, vx + vw, vy + vh] as const)));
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
          {(onShape || measureTo) && (
            <rect x={tx1} y={ty1} width={tx2 - tx1} height={ty2 - ty1} className="mvs-measure-box" vectorEffect="non-scaling-stroke" />
          )}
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
  const grid = showGrid ? <PixelGrid x={vx} y={vy} w={vw} h={vh} iconPx={iconPx} /> : null;

  const look = rootLook(doc);
  // The frame clips its art like Figma's Clip content (the exported SVG crops to its box the same way).
  const frameClip = `mvs-frame-clip-${clipKey.replace(/:/g, '')}`;
  const clipOn = !!doc.root && attr(doc.root, 'overflow') !== 'visible';
  const bgNote = doc.root ? attr(doc.root, PREVIEW_BG) : undefined;
  const previewBg = bgNote && /^#[0-9a-f]{3,8}$/i.test(bgNote) ? bgNote : null;
  const frameFill = frameFillOf(doc);
  // App icon mask previews (editor only): the dim part is what the platform cuts off; Android also shows its safe zone.
  const previewMask = maskPreview(doc.root ? attr(doc.root, PREVIEW_MASK) : undefined, vx, vy, vw, vh);
  const offFrame = useMemo(() => {
    const out = new Set<number>();
    if (!clipOn || !doc.root) return out;
    for (const id of doc.root.children) {
      const n = doc.nodes[id];
      if (n.tag === 'defs' || n.tag.endsWith('Gradient') || n.tag === 'pattern' || n.tag === 'clipPath' || n.tag === 'mask') continue;
      // A group: measured by the shapes inside it.
      const inside: number[] = [];
      const walk = (k: number) => (doc.nodes[k].children.length ? doc.nodes[k].children.forEach(walk) : inside.push(k));
      walk(id);
      const b = selectionBounds(doc, inside);
      if (b && (b[2] < vx || b[0] > vx + vw || b[3] < vy || b[1] > vy + vh)) out.add(id);
    }
    return out;
  }, [doc, clipOn, vx, vy, vw, vh]);
  // The drawing for the graphics card, like Figma's canvas: built when the file changes (only changed shapes are cut
  // into triangles again) or the zoom needs finer curves. Null when the file uses something only the SVG draws (a
  // gradient, a picture, text, a mask, an effect…): then the SVG draws it as before.
  // The curves' detail follows the zoom in steps of two, a step behind (or two ahead) before it's cut again: each cut
  // redoes every shape, which on a heavy drawing is a pause, so zooming in and out doesn't cut it at every step.
  const wantTol = 2 ** Math.floor(Math.log2(Math.max(1e-9, hitUnit * 0.25)));
  const [glTol, setGlTol] = useState(wantTol);
  if (glTol > wantTol * 2 || glTol < wantTol / 4) setGlTol(wantTol);
  // Around what's on screen (three screens wide and high), for a heavy drawing's full detail (see SceneOptions.near):
  // moved once the view settles outside it.
  const [glNear, setGlNear] = useState<Area | null>(null);
  const onGlSettle = useCallback((a: Area) => {
    setGlNear((n) => {
      if (n) {
        const mx = (a[2] - a[0]) / 4;
        const my = (a[3] - a[1]) / 4;
        // Still well inside: the same.
        if (a[0] - mx >= n[0] && a[1] - my >= n[1] && a[2] + mx <= n[2] && a[3] + my <= n[3] && n[2] - n[0] <= 4 * (a[2] - a[0])) return n;
      }
      const w = a[2] - a[0];
      const h = a[3] - a[1];
      return [a[0] - w, a[1] - h, a[2] + w, a[3] + h];
    });
  }, []);
  // The shapes that can be clicked on the canvas, in paint order. Locked layers can't be picked on the canvas.
  const hitShapes = useMemo((): HitShape[] => {
    const limits = maskLimits(doc);
    // A picked mask group: its mask (not drawn) lies under everything here, so a press finds what's seen first and the
    // mask only where nothing is. Picked by itself, the mask keeps its place, so it can be dragged by its middle.
    const masks = maskLayersIn(doc, [...selected]);
    const isMask = new Set(masks);
    const under = new Set(masks.length < selected.size ? masks : []);
    const lowFirst = (list: HitShape[]) => (under.size ? [...list.filter((h) => under.has(h.node.id)), ...list.filter((h) => !under.has(h.node.id))] : list);
    const solid = (n: SvgNode) => n.tag === 'image' || attr(n, TEXT_ATTR) !== undefined || inherited(doc, n, 'fill') !== 'none';
    const part = (n: SvgNode) => ({ node: n, sig: doc.source.slice(n.start, n.end), placed: placedTransform(doc, n) });
    return lowFirst(
      doc.shapes
        // A boolean group's own shapes aren't drawn, so they can't be clicked (the result can), unless one is picked alone.
        .filter((n) => !locked.has(n.id) && !(isBoolSource(doc, n) && !insideBool(doc, n, selected)))
        // A hidden layer (a traced picture, say) can't be hovered or clicked on the canvas, like Figma: it's picked in
        // Layers. Before, its invisible box lit up and took clicks in the gaps between the shapes over it.
        .filter(
          (n) => selected.has(n.id) || (inherited(doc, n, 'display') !== 'none' && (isBoolSource(doc, n) || inherited(doc, n, 'visibility') !== 'hidden')),
        )
        .map((n) => {
          const over = limits
            .get(n.id)
            ?.map((mask) => mask.map((m) => ({ ...part(m), evenOdd: (inherited(doc, m, 'clip-rule') ?? inherited(doc, m, 'fill-rule')) === 'evenodd' })));
          return {
            ...part(n),
            // Under a mask, only what shows can be clicked, like Figma. Picked by itself, all of it can be dragged.
            within: selected.has(n.id) && !masks.length ? undefined : over,
            masks: over,
            isMask: isMask.has(n.id),
            side: sideOf(doc, n),
            width: (() => {
              // (Without a line, no width of one: it would take clicks meant for what's beside it.)
              if ((inherited(doc, n, 'stroke') ?? 'none') === 'none') return 0;
              const sw = parseFloat(inherited(doc, n, 'stroke-width') ?? '1');
              return Number.isFinite(sw) ? sw : 1;
            })(),
            inside: selected.has(n.id) || solid(n),
            solid: solid(n),
            lineOnly: !solid(n),
            evenOdd: inherited(doc, n, 'fill-rule') === 'evenodd',
          };
        }),
    );
  }, [doc, locked, selected]);
  const hitsRef = useRef<SVGGElement | null>(null);
  // The drawing in full detail, built when the file changes or the zoom needs finer curves.
  // The detail the card draws now. A new one (zoomed, or moved round a heavy drawing zoomed in) is cut in the
  // background a few milliseconds a frame, like Figma's tiles, while this one shows; then taken up at once.
  const [glCut, setGlCut] = useState<GlCut>(() => ({ tol: wantTol, near: null, forTol: wantTol, forNear: null }));
  const cutOpts = (c: Pick<GlCut, 'tol' | 'near'>): SceneOptions => ({
    tol: c.tol,
    color: cssColor,
    currentColor: ink ?? '#000',
    ...(c.near ? { near: c.near, farTol: c.tol * 16 } : {}),
  });
  // The drawing at that detail, built when the file changes (only changed shapes are cut again) or the detail does.
  const glFull = useMemo((): ReturnType<typeof planParts> => {
    if (!glArtOk) return { off: 'switched off' };
    if (!doc.root) return { off: 'empty' };
    if (pixelImage) return { off: 'pixel preview' };
    if (outlineView) return { off: 'outline view' };
    if (groupLook || setWraps(doc).some((w) => !w.plain)) return { off: 'a component set drawn as one' };
    if (!inBrowser) return { off: 'server' };
    if (ink === null && doc.source.includes('currentColor')) return { off: 'reading colours' };
    return planParts(doc, doc.root, cutOpts(glCut), offFrame, clipOn);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cutOpts reads only glCut and ink
  }, [doc, glArtOk, pixelImage, outlineView, ink, glCut, offFrame, clipOn, inBrowser, groupLook]);
  // The next detail, cut in the background: all of it in full; too much for the card, full detail only around the
  // view (like Figma; the rest, off screen, coarser); still too much, coarser all round. A heavy drawing that fits
  // isn't cut again when it's panned.
  useEffect(() => {
    if ('off' in glFull || !doc.root) return;
    // Already cut for this zoom: in full (the view doesn't matter then), or for this view.
    const full = glCut.near === null && glCut.tol === glCut.forTol;
    if (glCut.forTol === glTol && (full || glCut.forNear === glNear)) return;
    const tries: GlCut[] = [];
    const ask = { forTol: glTol, forNear: glNear };
    // Full detail, unless it was just found too much at this zoom.
    if (!(glCut.forTol === glTol && !full)) tries.push({ tol: glTol, near: null, ...ask });
    for (let t = glTol, k = 0; k < 12; t *= 2, k++) tries.push({ tol: t, near: glNear, ...ask });
    const ids = doc.root.children;
    let at = 0;
    let job = cutLayers(doc, cutOpts(tries[0]), ids);
    let triangles = 0;
    let frame = 0;
    const step = () => {
      const end = performance.now() + 6;
      while (performance.now() < end) {
        const r = job.next();
        if (r.done) {
          setGlCut(tries[at]);
          return;
        }
        triangles += r.value;
        if (triangles > GL_ART_MAX_TRIANGLES && at < tries.length - 1) {
          at++;
          triangles = 0;
          job = cutLayers(doc, cutOpts(tries[at]), ids);
        }
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cutOpts reads only its argument and ink
  }, [glFull, doc, glTol, glNear, glCut, ink]);
  // The file grew past what the card holds at this detail (an edit, before the next cut): coarser all round.
  const glArtState = useMemo((): { parts: ArtPart[] } | { off: string } => {
    if ('off' in glFull) return glFull;
    if (glFull.triangles <= GL_ART_MAX_TRIANGLES) return { parts: glFull.parts };
    let plan: ReturnType<typeof planParts> = glFull;
    for (let tol = glCut.tol * 2, tries = 0; 'triangles' in plan && plan.triangles > GL_ART_MAX_TRIANGLES && tries < 12; tol *= 2, tries++)
      plan = planParts(doc, doc.root!, cutOpts({ tol, near: glCut.near }), offFrame, clipOn);
    if ('off' in plan) return plan;
    if (plan.triangles > GL_ART_MAX_TRIANGLES) return { off: 'too many triangles' };
    return { parts: plan.parts };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cutOpts reads only its argument and ink
  }, [glFull, doc, glCut, ink, offFrame, clipOn]);
  const glPlan = 'parts' in glArtState ? glArtState.parts : null;
  const cardPick = !!glPlan;
  // (Shapes the card draws have no area of their own: over the canvas, its own move finds them.)
  useHoverGuard(
    hover !== null,
    (t) => !!svgRef.current?.contains(t),
    () => setHover(null),
  );
  /** The shape under a pointer event, unless something drawn over the shapes (a handle, a box) is under it. */
  const shapeUnder = (e: { clientX: number; clientY: number; target: EventTarget }): number | null => {
    const marker = hitsRef.current;
    const t = e.target as Node;
    if (marker && t instanceof Node && marker.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) return null;
    return pickAt(hitShapes, toSvg(e), hitUnit * 12);
  };
  // Pages around the canvas (a right-click, a dropped picture) ask it which shape is at a point.
  const shapeAtRef = useRef<(x: number, y: number) => number | null>(() => null);
  /** The shape being edited under the pointer, when it closes an area. */
  const editAreaAt = (e: { clientX: number; clientY: number }) =>
    pickAt(
      hitShapes.filter(({ node }) => {
        if (!selected.has(node.id) || node.tag === 'line') return false;
        return inherited(doc, node, 'fill') !== 'none' || (node.tag !== 'polyline' && (node.tag !== 'path' || /z\s*$/i.test(attr(node, 'd') ?? '')));
      }),
      toSvg(e),
      0,
    );
  shapeAtRef.current = (x, y) => {
    return pickAt(hitShapes, toSvg({ clientX: x, clientY: y }), hitUnit * 12);
  };
  /** Every shape at a point, the top one first (Figma's Select layer menu). */
  const shapesAtRef = useRef<(x: number, y: number) => number[]>(() => []);
  shapesAtRef.current = (x, y) => {
    const at = toSvg({ clientX: x, clientY: y });
    const out: number[] = [];
    for (let left = hitShapes; out.length < 40; left = left.filter((h) => h.node.id !== out[out.length - 1])) {
      const id = pickAt(left, at, hitUnit * 12);
      if (id === null) break;
      out.push(id);
    }
    return out;
  };
  useEffect(() => {
    const svg = svgRef.current as
      (SVGSVGElement & { mvsShapeAt?: (x: number, y: number) => number | null; mvsShapesAt?: (x: number, y: number) => number[] }) | null;
    if (svg) svg.mvsShapeAt = (x, y) => shapeAtRef.current(x, y);
    if (svg) svg.mvsShapesAt = (x, y) => shapesAtRef.current(x, y);
  }, []);
  // The layers the SVG draws between the card's: built when the file changes, like `art`.
  const islands = useMemo(
    () =>
      glPlan && doc.root
        ? glPlan.map((p) => ('svg' in p ? renderChildren(doc, doc.root!, `i${p.key}`, (id) => p.svg.has(id) || ART_DEFS.has(doc.nodes[id].tag), true) : null))
        : [],
    [doc, glPlan],
  );
  // The drawing only changes with the file: built once, so zooming and panning a 15,000-shape file skip it.
  const art = useMemo(
    () => (doc.root && !glPlan ? renderChildren(doc, doc.root, 'n', clipOn && offFrame.size ? (id) => !offFrame.has(id) : undefined, true) : null),
    [doc, clipOn, offFrame, glPlan],
  );
  const artOutside = useMemo(
    () => (doc.root && clipOn && offFrame.size && !glPlan ? renderChildren(doc, doc.root, 'o', (id) => offFrame.has(id), true) : null),
    [doc, clipOn, offFrame, glPlan],
  );
  // A fresh key per selection: React then builds the picked outlines off-page and adds them in one go. Adding thousands
  // into a live group one by one (Select all on a huge file) costs React a walk over the rest for each one.
  const selKey = selectionKey(selected);

  // Points show inside a shape (double-click or Enter, like Figma's edit mode) and while drawing with the Pen or
  // Curvature tool. A shape that's only picked shows its box: hundreds of dots on a traced logo hid the drawing.
  const pointShapes = lineEnds
    ? [doc.nodes[boxIds[0]]]
    : !!vt || tool === 'pen' || tool === 'curve'
      ? // A selected rectangle, circle or ellipse is changed with the box, like Figma, so its points step aside.
        doc.shapes
          // A variable-width line's points are its outline's: it's changed with the Variable width tool instead.
          .filter(
            (n) =>
              !(bb && selected.has(n.id) && (BOXED_TAGS.has(n.tag) || attr(n, 'data-mvs-box') !== undefined)) &&
              !grouped.has(n.id) &&
              attr(n, 'data-vw-d') === undefined,
          )
          // Logos are busy (text, many curves): points show on the picked shape only, like Illustrator. Editable
          // text shows none: it's changed in the Text section until Create outlines.
          // "Show points" off (Settings, View menu): the picked shape only, so it can still be edited.
          .filter((n) => ((!vectorFile && showPoints) || selected.has(n.id)) && attr(n, TEXT_ATTR) === undefined)
          // A boolean group's result is drawn from its shapes (no points of its own), and its hidden shapes show
          // their points only once you're inside it, like Figma.
          .filter((n) => attr(n, 'data-mvs-made') === undefined && !unseen(n) && !hiddenSource(doc, n, selected))
          // An instance's shapes are drawn from its main: their points are edited there, like Figma.
          .filter((n) => !instanceOf(doc, n.id))
          // A layer hidden with the eye shows no points, like Figma.
          .filter(
            (n) => selected.has(n.id) || (inherited(doc, n, 'display') !== 'none' && (isBoolSource(doc, n) || inherited(doc, n, 'visibility') !== 'hidden')),
          )
      : [];
  const handlesPassive = tool === 'hand' || isDraw(tool) || isFree(tool) || tool === 'curve' || !picking;
  // Like Figma, points are drawn by the graphics card (GlHandles) when the browser can; the SVG dots otherwise.
  const glOn = glOk && pointShapes.length > 0;

  // While the card draws the art, it draws the picked shapes' path lines too (GlOutlines); the SVG's otherwise.
  const outlineItems = useMemo((): GlOutlineItem[] => {
    if (!cardPick) return [];
    const rootT = doc.root ? attr(doc.root, 'transform') : undefined;
    const at = (n: SvgNode) => [rootT, placedTransform(doc, n)].filter(Boolean).join(' ');
    return doc.shapes
      .filter(
        (n) =>
          selected.has(n.id) &&
          attr(n, TEXT_ATTR) === undefined &&
          ((!grouped.has(n.id) && !hiddenSource(doc, n, selected)) || (grouped.has(n.id) && inBoolGroup(doc, n) && attr(n, 'data-mvs-made') === 'bool')),
      )
      .map((n) => ({ node: n, sig: doc.source.slice(n.start, n.end), placed: at(n), thin: grouped.has(n.id) }));
  }, [cardPick, doc, selected, grouped]);
  // The picked shapes' path lines change with the file and the selection only, not as you zoom or pan.
  const followLines = useMemo(
    () => (
      <g className={`mvs-follow${selComponent ? ' is-component' : ''}`}>
        {/* Picked text, like Figma: a line under its words, and no outline round its letters. */}
        {doc.shapes
          .filter((n) => selected.has(n.id) && n.id !== typing?.id && attr(n, TEXT_ATTR) !== undefined && !hiddenSource(doc, n, selected))
          .map((n) => (
            <TextLines
              key={`tl${n.id}`}
              node={n}
              sig={doc.source.slice(n.start, n.end)}
              placed={placedTransform(doc, n)}
              width={1.5}
              className="mvs-path-line"
              other={
                <ShapeGeometry
                  node={n}
                  doc={doc}
                  className="mvs-path-line"
                  fill="none"
                  strokeWidth={1.25}
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
              }
            />
          ))}
        {!cardPick && (
          <g key={selKey} {...look} pointerEvents="none">
            {doc.shapes
              .filter((n) => selected.has(n.id) && !grouped.has(n.id) && attr(n, TEXT_ATTR) === undefined && !hiddenSource(doc, n, selected))
              .map((n) => (
                <PathLine key={`pl${n.id}`} node={n} doc={doc} sig={doc.source.slice(n.start, n.end)} placed={placedTransform(doc, n)} width={1.25} />
              ))}
            {/* A picked boolean group, like Figma: its result's outline (the shapes it's made from stay out of sight). */}
            {doc.shapes
              .filter((n) => selected.has(n.id) && grouped.has(n.id) && inBoolGroup(doc, n) && attr(n, 'data-mvs-made') === 'bool')
              .map((n) => (
                <PathLine key={`bl${n.id}`} node={n} doc={doc} sig={doc.source.slice(n.start, n.end)} placed={placedTransform(doc, n)} width={1} />
              ))}
          </g>
        )}
      </g>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, selected, grouped, selKey, cardPick, typing?.id],
  );

  const svgStyle: CSSProperties = {
    width: shownSize.w,
    height: shownSize.h,
    overflow: freeLayer ? 'visible' : undefined,
    ...(zoomK !== 1 ? { transform: `scale(${zoomK})`, transformOrigin: '0 0', willChange: 'transform' } : null),
  };
  const svgViewBox = `${vx - pad} ${vy - pad} ${vw + pad * 2} ${vh + pad * 2}`;
  // What sits under the drawing: the board, its fills, the grids and keylines, the crop's faint picture, a reference.
  // These go in an SVG of their own under it (the card's canvas sits between, and so do free layers: the board never
  // covers one).
  const underArt = (
    <>
      {!freeLayer && <rect x={vx} y={vy} width={vw} height={vh} className="mvs-canvas-board" />}
      {/* A background to judge the logo on (editor only: the export stays transparent). */}
      {previewBg && !freeLayer && <rect x={vx} y={vy} width={vw} height={vh} fill={previewBg} pointerEvents="none" />}
      {/* The artboard's own Fill (exported), over the preview colour and under the art. */}
      {frameFill && !freeLayer && <rect x={vx} y={vy} width={vw} height={vh} fill={frameFill} pointerEvents="none" />}
      {!freeLayer &&
        sets?.map(
          ({ key, rect: b, look, radius, angle }) =>
            look?.fill &&
            !setWraps(doc).some((w) => w.key === key && !w.plain) && (
              <rect
                key={key}
                x={b[0]}
                y={b[1]}
                width={b[2] - b[0]}
                height={b[3] - b[1]}
                rx={radius}
                fill={look.fill}
                pointerEvents="none"
                transform={angle ? `rotate(${angle} ${(b[0] + b[2]) / 2} ${(b[1] + b[3]) / 2})` : undefined}
              />
            ),
        )}
      {!freeLayer && grid}
      {gridsShown.length > 0 && !freeLayer && <LayoutGrids list={gridsShown} x={vx} y={vy} w={vw} h={vh} unit={unit} />}
      {showKeylines && !freeLayer && (!vectorFile ? <Keylines x={vx} y={vy} w={vw} h={vh} px={step} /> : <LogoGrid x={vx} y={vy} w={vw} h={vh} />)}

      {/* Behind the drawing: only what the crop cuts off shows faint. */}
      {cropGhost && (
        <g
          className="mvs-crop-ghost"
          pointerEvents="none"
          transform={cropGhost.angle && cropGhost.center ? `rotate(${cropGhost.angle} ${cropGhost.center[0]} ${cropGhost.center[1]})` : undefined}
        >
          <svg
            x={cropGhost.box[0]}
            y={cropGhost.box[1]}
            width={cropGhost.box[2]}
            height={cropGhost.box[3]}
            viewBox={`0 0 ${cropGhost.w} ${cropGhost.h}`}
            preserveAspectRatio="none"
            overflow="visible"
          >
            <image
              href={cropGhost.href}
              width={cropGhost.turn % 2 ? cropGhost.h : cropGhost.w}
              height={cropGhost.turn % 2 ? cropGhost.w : cropGhost.h}
              transform={cropGhost.transform || undefined}
              filter={cropGhost.filter}
              opacity={0.35}
            />
          </svg>
          <rect x={cropGhost.box[0]} y={cropGhost.box[1]} width={cropGhost.box[2]} height={cropGhost.box[3]} fill="none" vectorEffect="non-scaling-stroke" />
        </g>
      )}
      {reference?.visible && (
        <image
          className="mvs-reference"
          href={reference.src}
          x={reference.x}
          y={reference.y}
          width={reference.width}
          height={reference.height}
          opacity={reference.opacity}
          preserveAspectRatio="none"
          pointerEvents="none"
        />
      )}
      {reference?.visible && referenceSelected && (
        <rect
          className="mvs-reference-sel"
          x={reference.x}
          y={reference.y}
          width={reference.width}
          height={reference.height}
          fill="none"
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
      )}
    </>
  );

  const drawing = (
    <>
      <g clipPath={clipOn ? `url(#${frameClip})` : undefined} pointerEvents="none">
        {pixelImage ? (
          <image href={pixelImage} x={vx} y={vy} width={vw} height={vh} preserveAspectRatio="none" className="mvs-pixel-preview" />
        ) : (
          <g {...look} className="mvs-art" pointerEvents="none">
            {groupLook ? (
              <>
                {groupLook.filter && renderPiece(groupLook.filter, 'gf')}
                <g opacity={groupLook.opacity} filter={groupLook.filter ? 'url(#set-open-fx)' : undefined}>
                  {art}
                </g>
              </>
            ) : (
              art
            )}
          </g>
        )}
      </g>
      {clipOn && offFrame.size > 0 && (
        // Layers wholly off the artboard sit on the canvas, like a Figma layer dragged out of its frame: shown
        // in full, never clipped (the exported SVG still crops to the artboard).
        <g {...look} className="mvs-art-outside" pointerEvents="none">
          {artOutside}
        </g>
      )}
    </>
  );
  const lowArt = artUnder && !outlineView && !glPlan;

  return (
    <>
      <svg className="mvs-canvas-under" style={svgStyle} viewBox={svgViewBox} aria-hidden="true">
        {underArt}
      </svg>
      {lowArt && doc.root && (
        <svg className="mvs-canvas-under" style={svgStyle} viewBox={svgViewBox} aria-hidden="true">
          {drawing}
        </svg>
      )}
      {glPlan?.map((p, i) =>
        'gpu' in p ? (
          <GlArt key={p.key} svgRef={svgRef} scene={p.gpu} clip={clipOn ? [vx, vy, vw, vh] : null} hub={glHub} onLost={glArtLost} onSettle={onGlSettle} />
        ) : (
          // A layer the card can't draw (an effect, a mask…), drawn by the SVG in its place.
          <svg key={p.key} className="mvs-canvas-under mvs-canvas-island" style={svgStyle} viewBox={svgViewBox} aria-hidden="true">
            {p.clip && (
              <clipPath id={`${frameClip}-${p.key}`}>
                <rect x={vx} y={vy} width={vw} height={vh} />
              </clipPath>
            )}
            <g clipPath={p.clip ? `url(#${frameClip}-${p.key})` : undefined} pointerEvents="none">
              <g {...look} className="mvs-art" pointerEvents="none">
                {islands[i]}
              </g>
            </g>
          </svg>
        ),
      )}
      {glPlan && !wholeSet && outlineItems.length > 0 && (
        <GlOutlines svgRef={svgRef} items={outlineItems} unit={hitUnit} hub={glHub} component={!!selComponent} onLost={glArtLost} />
      )}
      <svg
        ref={svgRef}
        // Who draws the art: "gpu", or why the SVG does (for the Performance panel and tests).
        data-gl-art={'off' in glArtState ? glArtState.off : glArtState.parts.length > 1 ? `gpu+svg ${glArtState.parts.length}` : 'gpu'}
        className={`mvs-canvas${tool === 'pen' ? ' is-pen' : ''}${tool === 'text' ? ' is-text' : ''}${isFree(tool) || tool === 'curve' ? ' is-pen' : ''}${outlineView ? ' is-outline' : ''}${isDraw(tool) ? ' is-draw' : ''}${vt ? ` is-v-${vt}` : ''}`}
        style={svgStyle}
        viewBox={svgViewBox}
        onPointerDownCapture={(e) => {
          if (tool !== 'select' || e.button !== 0) return;
          // The graphics card's dots aren't page elements: a press on one is found here, before the shapes under it.
          if (glOn) {
            const hit = glApi.current?.pick(e.clientX, e.clientY);
            const node = hit && !locked.has(hit.id) ? doc.nodes[hit.id] : undefined;
            if (hit && node) {
              onHandleDown(e, node, hit.key);
              return;
            }
          }
          // Nor are the shapes the card draws: the one under the press, unless a handle or box over them is.
          if (!picking) return;
          const id = shapeUnder(e);
          if (id === null) return;
          // Like Figma, a press on a picked shape under another one drags the picked one (picked in Layers, say); a click
          // that doesn't move goes to the one on top.
          if (tool === 'select' && !e.button && !vt && !selection.point && !e.shiftKey && !selected.has(id)) {
            const mine = pickAt(
              hitShapes.filter((h) => selected.has(h.node.id)).map((h) => ({ ...h, inside: h.solid })),
              toSvg(e),
              0,
            );
            if (mine !== null) {
              e.stopPropagation();
              // ⌘-click: the shape itself, through its groups and instances, like Figma's deep select.
              const to = e.metaKey || e.ctrlKey ? doc.nodes[id] : clickLayer(doc, selection.ids, id, selection.layer);
              startDrag(e, {
                mode: 'move',
                base: doc.source,
                ids: selection.ids,
                started: false,
                from: toSvg(e),
                tap: shapesWithin(doc, to),
                tapLayer: to.id,
              });
              return;
            }
          }
          shapeDown(e, doc.nodes[id]);
        }}
        onPointerMoveCapture={(e) => {
          if (vt && !e.buttons) setEditHover(editAreaAt(e));
          if (!picking || tool !== 'select' || e.buttons) return;
          setHover(shapeUnder(e));
        }}
        onPointerDown={onBackgroundDown}
        onPointerMove={onPointerMove}
        onPointerLeave={() => {
          setPenAim(null);
          setEditHover(null);
          setHover(null);
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={(e) => {
          if (e.timeStamp - sideFitAt.current < 400) return;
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
          const picked = hit ? Number(hit.dataset.shapeId) : shapeAtRef.current(e.clientX, e.clientY);
          if (tool !== 'select' || picked === null) return;
          let id = picked;
          // A boolean group's result stands for the shapes it's made from: go for the one under the pointer, like Figma.
          if (attr(doc.nodes[id], 'data-mvs-made') === 'bool') id = boolSourceAt(doc, doc.nodes[id], toSvg(e)) ?? id;
          // Point editing, like Figma: a double-click picks just the path under the pointer (even inside a group).
          if (vt) {
            if (doc.nodes[id] && !isLocked(doc, doc.nodes[id])) onSelect({ ids: [id], point: null });
            return;
          }
          const deeper = drillLayer(doc, selection.ids, id, selection.layer);
          if (deeper) onSelect({ ids: shapesWithin(doc, deeper), layer: deeper.id, point: null });
          else {
            onEnterVector?.();
            setEditHover(id);
          }
        }}
        role="application"
        aria-label="Icon canvas"
      >
        {doc.root && (
          <>
            <clipPath id={frameClip}>
              <rect x={vx} y={vy} width={vw} height={vh} />
            </clipPath>
            {!lowArt && drawing}
          </>
        )}
        {previewMask && (
          // The app icon mask (iOS rounded square or a circle), dimming what the store would cut off: editor only.
          <>
            <path className="mvs-mask-preview" d={previewMask.cut} fillRule="evenodd" pointerEvents="none" />
            {previewMask.safe && <path className="mvs-mask-safe" d={previewMask.safe} fill="none" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
          </>
        )}
        {freeLine && freeLine.length > 1 && (
          <polyline
            className="mvs-free-line"
            points={(tool === 'knife' ? [freeLine[0], freeLine[freeLine.length - 1]] : freeLine).map((p) => p.join(',')).join(' ')}
            fill="none"
            stroke="var(--mvs-accent)"
            strokeWidth={unit * (tool === 'pencil' || tool === 'knife' ? 1.5 : tool === 'text' ? 1 : 6)}
            strokeDasharray={tool === 'knife' ? `${unit * 4} ${unit * 3}` : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
            pointerEvents="none"
          />
        )}
        {/* Path line, like Figma: a thin accent line along each picked shape, drawn over the ink. */}
        {!wholeSet && followLines}

        {/* Inside the selection's box, like Figma: a press in a gap between its shapes (a traced logo) keeps the selection
          and drags it, instead of dropping it. Shapes on top still take their own clicks. */}
        {tool === 'select' && picking && bb && !pointsBox && (
          <g className="mvs-follow">
            <rect
              x={bb[0]}
              y={bb[1]}
              width={bb[2] - bb[0]}
              height={bb[3] - bb[1]}
              fill="transparent"
              className="mvs-sel-area"
              onPointerDown={(e) => {
                if (e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey) return;
                e.stopPropagation();
                startDrag(e, { mode: 'move', base: doc.source, ids: boxIds, started: false, from: toSvg(e), ...(vt ? {} : { tap: [] }) });
              }}
            />
          </g>
        )}
        {/* Where the shapes are picked (from their geometry, see picker): what's drawn after this takes its own presses. */}
        {tool === 'select' && picking && <g className="mvs-hits" ref={hitsRef} />}
        {tool === 'pen' && penMark && !penHandle && (
          <g pointerEvents="none" className="mvs-pen-mark">
            <circle cx={penMark.at[0]} cy={penMark.at[1]} r={unit * 6} vectorEffect="non-scaling-stroke" />
            <path
              d={`M${penMark.at[0] - unit * 3} ${penMark.at[1]}h${unit * 6}${penMark.add ? `M${penMark.at[0]} ${penMark.at[1] - unit * 3}v${unit * 6}` : ''}`}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}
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
              x1={penHandle.anchor[0]}
              y1={penHandle.anchor[1]}
              x2={penHandle.out[0]}
              y2={penHandle.out[1]}
              className="mvs-handle-line is-active"
              vectorEffect="non-scaling-stroke"
            />
            {penIn && (
              <line
                x1={penHandle.anchor[0]}
                y1={penHandle.anchor[1]}
                x2={penIn[0]}
                y2={penIn[1]}
                className="mvs-handle-line is-active"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {[penHandle.out, ...(penIn ? [penIn] : [])].map((p, i) => (
              <circle key={i} cx={p[0]} cy={p[1]} r={unit * 4} className="mvs-handle is-control" vectorEffect="non-scaling-stroke" />
            ))}
          </g>
        )}
        {/* Each main component's name above it, purple with Figma's ❖, like a frame's label. */}
        {/* (On the open canvas the view draws them, for every loose component at once: see ComponentMarks.) */}
        {!vt &&
          !freeLayer &&
          componentLabels.map((l) => {
            // Its name or its line picks the component, and drags it, like Figma's.
            const ids = shapesWithin(doc, doc.nodes[l.id]);
            const press = tool === 'select' && picking;
            const down = (e: ReactPointerEvent) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              if (onNameDown?.(e, 'main', l.key, l.name)) return;
              onSelect({ ids, point: null });
              startDrag(e, { mode: 'move', base: doc.source, ids, started: false, from: toSvg(e) });
            };
            const size = { x: l.box[0], y: l.box[1], width: l.box[2] - l.box[0], height: l.box[3] - l.box[1] };
            return (
              <g key={`cl${l.id}`}>
                {ids.length > 1 && (
                  <>
                    <rect className="mvs-comp-box" vectorEffect="non-scaling-stroke" {...size} />
                    <rect
                      className="mvs-comp-edge"
                      vectorEffect="non-scaling-stroke"
                      {...size}
                      pointerEvents={press ? 'stroke' : 'none'}
                      onPointerDown={down}
                    />
                  </>
                )}
                <text
                  x={l.box[0]}
                  y={l.box[1] - unit * 6}
                  fontSize={unit * 11}
                  className="mvs-comp-label"
                  pointerEvents={press ? 'all' : 'none'}
                  onPointerDown={down}
                >
                  ❖ {fitLabel(l.name, size.width / unit)}
                </text>
              </g>
            );
          })}
        {/* The ✧ button by a selection that isn't a component yet: one click makes it one, like Figma's. */}
        {!vt &&
          tool === 'select' &&
          onMakeComponent &&
          !typing &&
          selection.ids.length > 0 &&
          !selComponent &&
          !selection.ids.every((id) => doc.nodes[id] && attr(doc.nodes[id], 'data-mvs-shape') === 'slice') &&
          (() => {
            const b = selectionBounds(doc, selection.ids);
            if (!b) return null;
            const s = unit * 14;
            const [cx, cy] = [b[2] - s * 0.4, b[1] - unit * 16];
            return (
              <g
                // (It moves along when its layers are dragged.)
                className="mvs-comp-quick mvs-follow"
                transform={`translate(${cx - s / 2} ${cy - s / 2}) scale(${s / 24})`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onMakeComponent();
                }}
                role="button"
                aria-label="Create component"
              >
                <rect width="24" height="24" fill="transparent" />
                <path
                  d="M12 2.5c.7 4.6 2.9 6.8 7.5 7.5v0-.1V10c-4.6.7-6.8 2.9-7.5 7.5h0C11.3 12.9 9.1 10.7 4.5 10c4.6-.7 6.8-2.9 7.5-7.5z"
                  transform="translate(0 2)"
                />
              </g>
            );
          })()}
        {/* Hover outline, like Figma: a thin accent line round the shape under the pointer. */}
        {/* Over a shape in a group, the whole group lights up with a box round it: a click picks the group. */}
        {tool === 'select' &&
          hoverLines.length > 0 &&
          hoverLines.map((id) => {
            const line = (
              <ShapeGeometry
                key={`hv${id}`}
                node={doc.nodes[id]}
                doc={doc}
                className={`mvs-hover${hoverComponent ? ' is-component' : ''}`}
                fill="none"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
            );
            const n = doc.nodes[id];
            // Text gets a line under its words, like Figma.
            return attr(n, TEXT_ATTR) === undefined ? (
              line
            ) : (
              <TextLines
                key={`hv${id}`}
                node={n}
                sig={doc.source.slice(n.start, n.end)}
                placed={placedTransform(doc, n)}
                width={2}
                className={`mvs-hover${hoverComponent ? ' is-component' : ''}`}
                other={line}
              />
            );
          })}
        {tool === 'select' && hoverBox && (
          <rect
            x={hoverBox[0]}
            y={hoverBox[1]}
            width={hoverBox[2] - hoverBox[0]}
            height={hoverBox[3] - hoverBox[1]}
            className={`mvs-hover-box${hoverComponent ? ' is-component' : ''}`}
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        )}

        {/* Editing a shape, like Figma: diagonal lines over all of its area while the pointer is on it, the part a mask
            hides too. */}
        {vt && vt !== 'paint' && vt !== 'builder' && editHover !== null && doc.nodes[editHover] && selected.has(editHover) && (
          <g className="mvs-edit-hatch" pointerEvents="none">
            <defs>
              <pattern id="mvs-hatch" width={unit * 9} height={unit * 9} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1={unit * 4.5} y1={0} x2={unit * 4.5} y2={unit * 9} strokeWidth={unit * 1.25} />
              </pattern>
            </defs>
            <ShapeGeometry node={doc.nodes[editHover]} doc={doc} fill="url(#mvs-hatch)" stroke="none" />
          </g>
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

        {transformBox && !wholeSet && <g className="mvs-follow">{transformBox}</g>}
        {typing && doc.nodes[typing.id] && (
          <TextTyping
            {...typing}
            key={typing.id}
            node={doc.nodes[typing.id]}
            sig={doc.source.slice(doc.nodes[typing.id].start, doc.nodes[typing.id].end)}
            placed={placedTransform(doc, doc.nodes[typing.id])}
          />
        )}
        {gradHandles && <GradientHandles g={gradHandles} unit={unit} toSvg={toSvg} />}
        {cropGhost && onCropScale && (
          // Figma's crop mode: the picture's own corners scale it, keeping its shape, the far corner staying put.
          <g
            className="mvs-crop-handles"
            transform={cropGhost.angle && cropGhost.center ? `rotate(${cropGhost.angle} ${cropGhost.center[0]} ${cropGhost.center[1]})` : undefined}
          >
            {cropGhost.pan && (
              <rect
                x={cropGhost.box[0]}
                y={cropGhost.box[1]}
                width={cropGhost.box[2]}
                height={cropGhost.box[3]}
                fill="transparent"
                style={{ cursor: 'move' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  const el = e.currentTarget;
                  el.setPointerCapture(e.pointerId);
                  const [x0, y0] = toSvg(e);
                  const [bx, by, bw, bh] = cropGhost.box;
                  const boxAt = (ev: { clientX: number; clientY: number }): [number, number, number, number] => {
                    const [x1, y1] = toSvg(ev);
                    return [bx + x1 - x0, by + y1 - y0, bw, bh];
                  };
                  const move = (ev: PointerEvent) => onCropScale(boxAt(ev), false);
                  const up = (ev: PointerEvent) => {
                    el.removeEventListener('pointermove', move);
                    el.removeEventListener('pointerup', up);
                    el.removeEventListener('pointercancel', up);
                    onCropScale(boxAt(ev), true);
                  };
                  el.addEventListener('pointermove', move);
                  el.addEventListener('pointerup', up);
                  el.addEventListener('pointercancel', up);
                }}
              />
            )}
            {[0, 1, 2, 3].map((i) => {
              const [bx, by, bw, bh] = cropGhost.box;
              const cx = i % 3 === 0 ? bx : bx + bw;
              const cy = i < 2 ? by : by + bh;
              const ox = i % 3 === 0 ? bx + bw : bx;
              const oy = i < 2 ? by + bh : by;
              return (
                <rect
                  key={i}
                  x={cx - unit * 4}
                  y={cy - unit * 4}
                  width={unit * 8}
                  height={unit * 8}
                  className="mvs-crop-handle"
                  style={{ cursor: i % 2 === 0 ? 'nwse-resize' : 'nesw-resize' }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    const el = e.currentTarget;
                    el.setPointerCapture(e.pointerId);
                    const boxAt = (ev: { clientX: number; clientY: number }): [number, number, number, number] => {
                      // In the picture's own (unturned) units.
                      let [px, py] = toSvg(ev);
                      if (cropGhost.angle && cropGhost.center) {
                        const r = (-cropGhost.angle * Math.PI) / 180;
                        const [qx, qy] = [px - cropGhost.center[0], py - cropGhost.center[1]];
                        [px, py] = [cropGhost.center[0] + qx * Math.cos(r) - qy * Math.sin(r), cropGhost.center[1] + qx * Math.sin(r) + qy * Math.cos(r)];
                      }
                      const k = Math.max(Math.abs(px - ox) / bw, Math.abs(py - oy) / bh, 0.02);
                      const [nw, nh] = [bw * k, bh * k];
                      return [ox < cx ? ox : ox - nw, oy < cy ? oy : oy - nh, nw, nh];
                    };
                    const move = (ev: PointerEvent) => onCropScale(boxAt(ev), false);
                    const up = (ev: PointerEvent) => {
                      el.removeEventListener('pointermove', move);
                      el.removeEventListener('pointerup', up);
                      el.removeEventListener('pointercancel', up);
                      onCropScale(boxAt(ev), true);
                    };
                    el.addEventListener('pointermove', move);
                    el.addEventListener('pointerup', up);
                    el.addEventListener('pointercancel', up);
                  }}
                />
              );
            })}
          </g>
        )}
        {measure}

        {/* Hidden while picked shapes slide (they'd stay behind); back on release. */}
        <g className="mvs-glide-hide">
          {cornerDot}
          {showComb && selection.ids.length > 0 && <CurvatureComb doc={doc} ids={selection.ids} unit={unit} reach={Math.max(vw, vh) / 8} />}
          {/* Points show inside a shape (double-click or Enter, like Figma's edit mode) and while drawing with the Pen or
            Curvature tool. A shape that's only picked shows its box: hundreds of dots on a traced logo hid the drawing. */}
          {glOn ? (
            <GlHandles
              svgRef={svgRef}
              items={pointShapes.map((n) => ({ node: n, sig: doc.source.slice(n.start, n.end), isSel: selected.has(n.id), activeKey: activeKeysFor(n.id) }))}
              r={hitUnit * 5.5}
              unit={hitUnit}
              passive={handlesPassive}
              apiRef={glApi}
              onLost={glLost}
            />
          ) : (
            pointShapes.map((n) => (
              <NodeHandles
                key={`h${n.id}`}
                sig={doc.source.slice(n.start, n.end)}
                node={n}
                isSel={selected.has(n.id)}
                pack={selected.size > PACK_SHAPES}
                activeKey={activeKeysFor(n.id)}
                r={hitUnit * 5.5}
                passive={handlesPassive || locked.has(n.id)}
                onDown={handleDown}
              />
            ))
          )}
        </g>
        {/* Smart guides while dragging, like Figma. */}
        <g ref={guidesRef} pointerEvents="none" />
        {/* Equal spacing marks while moving, like Figma: each equal gap with its size. */}
        {gaps.length > 0 && <GapMarks gaps={gaps} unit={unit} per={((doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw) / vw} />}
        {/* A dragged point stuck to a path line. */}
        {onLine && <circle cx={onLine[0]} cy={onLine[1]} r={unit * 5} className="mvs-on-line" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        {/* Split's preview sits on top of everything, so every piece and its number can be seen. */}
        {splitGuide && <SplitGuide guide={splitGuide} unit={unit} step={step} />}
      </svg>
    </>
  );
}

/** A shape a boolean group is made from, picked along with that group's result: hidden, so not outlined. */
function hiddenSource(doc: SvgDoc, n: SvgNode, selected: Set<number>): boolean {
  if (attr(n, 'data-mvs-made') === 'bool') return false;
  for (let p = n.parent; p !== null; p = doc.nodes[p].parent) {
    const g = doc.nodes[p];
    if (boolOf(g) && g.children.some((c) => selected.has(c) && attr(doc.nodes[c], 'data-mvs-made') === 'bool')) return true;
  }
  return false;
}

/** The shape of a boolean group under a point (the top one), or its bottom shape when none is (an Intersect's edge). */
function boolSourceAt(doc: SvgDoc, result: SvgNode, at: Point): number | null {
  const group = result.parent === null ? null : doc.nodes[result.parent];
  if (!group) return null;
  const shapes = group.children
    .map((c) => doc.nodes[c])
    .filter((c) => attr(c, 'data-mvs-made') === undefined)
    .flatMap((c) => shapesWithin(doc, c).map((i) => doc.nodes[i]));
  if (!shapes.length) return null;
  const ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  if (ctx)
    for (let k = shapes.length - 1; k >= 0; k--) {
      const d = shapeToPathData(shapes[k]);
      if (d && ctx.isPointInPath(new Path2D(d), at[0], at[1])) return shapes[k].id;
    }
  return shapes[0].id;
}

/**
 * Inside a boolean group, like Figma: once one of its shapes is picked on its own, all of them can be clicked (and
 * hovered); otherwise only its result can.
 */
function insideBool(doc: SvgDoc, n: SvgNode, selected: Set<number>): boolean {
  for (let p = n.parent; p !== null; p = doc.nodes[p].parent) {
    const g = doc.nodes[p];
    if (!boolOf(g)) continue;
    const kids = shapesWithin(doc, g);
    const resultPicked = kids.some((i) => selected.has(i) && attr(doc.nodes[i], 'data-mvs-made') === 'bool');
    return !resultPicked && kids.some((i) => selected.has(i));
  }
  return false;
}

/** Bounds and spacing of a selection, kept while the file, the picked ids and the zoom stay the same (pan, hover). */
let boundsMemo: { doc: SvgDoc; ids: number[]; out: ReturnType<typeof selectionBounds> } | null = null;
function sameBounds(doc: SvgDoc, ids: number[]) {
  if (boundsMemo?.doc !== doc || boundsMemo.ids !== ids) boundsMemo = { doc, ids, out: selectionBounds(doc, ids) };
  return boundsMemo.out;
}
/** The file with one turned shape turned back level (kept while neither changes). */
let levelMemo: { doc: SvgDoc; id: number; out: SvgDoc } | null = null;
function levelOf(doc: SvgDoc, id: number, deg: number, center: Point): SvgDoc {
  if (levelMemo?.doc !== doc || levelMemo.id !== id) levelMemo = { doc, id, out: parseSvg(rotateNodes(doc.source, [id], -deg, center)) };
  return levelMemo.out;
}
let spacingMemo: { doc: SvgDoc; ids: number[]; tol: number; out: ReturnType<typeof smartSpacing> } | null = null;
function sameSpacing(doc: SvgDoc, ids: number[], tol: number) {
  if (spacingMemo?.doc !== doc || spacingMemo.ids !== ids || spacingMemo.tol !== tol) spacingMemo = { doc, ids, tol, out: smartSpacing(doc, ids, tol) };
  return spacingMemo.out;
}

/** A run of top-level layers: drawn by one card layer, or by an SVG layer between them (see glArtState). */
type ArtPart = { gpu: GlArtScene; key: string } | { svg: Set<number>; clip: boolean; key: string };
/** Most card layers on screen at once (each is a canvas and a WebGL context of its own). */
const GL_ART_MAX_CARDS = 4;
/** What the SVG layers between the card's need from the top of the file: its paints, clips and effects. */
const ART_DEFS = new Set(['defs', 'linearGradient', 'radialGradient', 'pattern', 'clipPath', 'mask', 'filter']);
/** Above this many triangles the drawing stays on the SVG (see glArtState). */
const noSubscribe = () => () => {};
const isBrowser = () => true;
const isServer = () => false;

/** The detail the card's curves are cut to: how finely, and (zoomed into a heavy drawing) around where. */
type GlCut = {
  tol: number;
  near: Area | null;
  /** The detail asked for when it was cut (it may have come out coarser, to fit the card). */
  forTol: number;
  forNear: Area | null;
};

/**
 * A heavy drawing keeps its drawn pictures on the card (see ArtLayer.draw); past this many triangles even uploading
 * it is too much for the card's memory (its curves are cut coarser, else the SVG draws it).
 */
const GL_ART_MAX_TRIANGLES = 1_500_000;

/**
 * The drawing's layers as runs for the card and the SVG (see planLayers), with how many triangles the card's hold;
 * `off` says why the SVG draws it all.
 */
function planParts(
  doc: SvgDoc,
  root: SvgNode,
  opts: SceneOptions,
  offFrame: Set<number>,
  clipOn: boolean,
): { parts: ArtPart[]; triangles: number } | { off: string } {
  const inside = planLayers(doc, opts, offFrame.size ? root.children.filter((id) => !offFrame.has(id)) : root.children);
  if ('reason' in inside) return { off: inside.reason };
  const outside = offFrame.size
    ? planLayers(
        doc,
        opts,
        root.children.filter((id) => offFrame.has(id)),
      )
    : { layers: [] };
  if ('reason' in outside) return { off: outside.reason };
  // Runs of layers in paint order: the card's, and the SVG's between them. Layers off the artboard come last,
  // never cut to it.
  const parts: ArtPart[] = [];
  let triangles = 0;
  let firstSvg: string | null = null;
  for (const [list, inFrame] of [
    [inside.layers, true],
    [outside.layers, false],
  ] as const) {
    for (const l of list) {
      const last = parts[parts.length - 1];
      if ('svg' in l) {
        firstSvg ??= l.reason;
        parts.push({ svg: new Set(l.svg), clip: inFrame && clipOn, key: `s${l.svg[0]}` });
        continue;
      }
      triangles += l.gpu.triangles;
      if (last && 'gpu' in last) last.gpu = { paints: [...last.gpu.paints, ...l.gpu.paints], clipped: last.gpu.clipped + (inFrame ? l.gpu.paints.length : 0) };
      else parts.push({ gpu: { paints: l.gpu.paints, clipped: inFrame ? l.gpu.paints.length : 0 }, key: `g${parts.length}` });
    }
  }
  const cards = parts.filter((p) => 'gpu' in p).length;
  // Nothing for the card: the SVG draws it all, as before.
  if (!cards) return { off: firstSvg ?? 'empty' };
  // Each card layer is a canvas of its own: past a few, the SVG draws it all.
  if (cards > GL_ART_MAX_CARDS) return { off: `${firstSvg} (too many mixed layers)` };
  return { parts, triangles };
}

const selectionKeys = new WeakMap<Set<number>, number>();
let selectionCount = 0;
/** A number per selection set, new each time the selection changes. */
function selectionKey(set: Set<number>): number {
  let k = selectionKeys.get(set);
  if (k === undefined) selectionKeys.set(set, (k = ++selectionCount));
  return k;
}

export const isBoolSource = (doc: SvgDoc, n: SvgNode) => attr(n, 'data-mvs-made') !== 'bool' && inBoolGroup(doc, n);

function inBoolGroup(doc: SvgDoc, n: SvgNode): boolean {
  for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (boolOf(doc.nodes[p])) return true;
  return false;
}

/**
 * A picked shape's path line. Redrawn only when that shape (or where its groups place it) changes: dragging one point
 * of 167 picked paths redrew all 167 lines on every move.
 */
const PathLine = memo(
  function PathLine({ node, doc, width }: { node: SvgNode; doc: SvgDoc; sig: string; placed: string; width: number }) {
    return <ShapeGeometry node={node} doc={doc} className="mvs-path-line" fill="none" strokeWidth={width} vectorEffect="non-scaling-stroke" />;
  },
  (a, b) => a.sig === b.sig && a.placed === b.placed && a.width === b.width,
);

/*
 * Per-shape layers, memoised on the shape's own source text (`sig`). While shapes are dragged only the moving ones
 * change, so every other shape's handles skip re-rendering.
 */
type HandlesProps = {
  sig: string;
  node: SvgNode;
  isSel: boolean;
  /** Many shapes in edit at once (a traced logo): every shape's dots are drawn as one path, not a circle each. */
  pack: boolean;
  activeKey: string | null;
  r: number;
  passive: boolean;
  onDown: (e: ReactPointerEvent, n: SvgNode, key: string) => void;
};

const NodeHandles = memo(
  function NodeHandles({ node, isSel, pack, activeKey, r, passive, onDown }: HandlesProps) {
    const { handles, dot } = handleView(shapeHandles(node), isSel, activeKey, r);
    if (pack || handles.length > PACK_HANDLES)
      return <PackedHandles node={node} handles={handles} isSel={isSel} activeKey={activeKey} dot={dot} passive={passive} onDown={onDown} />;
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
            .map((h) => <circle key={`ring${h.key}`} cx={h.at[0]} cy={h.at[1]} r={dot * 2} className="mvs-handle-ring" pointerEvents="none" />)}
        {handles.map((h) => {
          const size = handleSize(h, isSel, dot);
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
    a.pack === b.pack &&
    a.activeKey === b.activeKey &&
    a.r === b.r &&
    a.passive === b.passive &&
    a.onDown === b.onDown,
);

/** Past this many handles on one shape, its dots are drawn packed (see PackedHandles). */
const PACK_HANDLES = 200;
/** Past this many shapes in point editing, every shape's dots are packed (thousands of circles weighed the page down). */
const PACK_SHAPES = 24;

/** A dot as path data: two arcs round (x, y). */
const dotPath = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

/**
 * A shape with many points (a traced logo) has its dots drawn like Figma does: all of them as one drawing (one path for
 * the points, one for the curve handles, one for their lines) instead of an element each, and a press or hover finds
 * the nearest dot by distance. Thousands of separate dots made editing lag. The dots you hold are still drawn on their
 * own, on top.
 */
function PackedHandles({
  node,
  handles,
  isSel,
  activeKey,
  dot,
  passive,
  onDown,
}: {
  node: SvgNode;
  handles: ShapeHandle[];
  isSel: boolean;
  activeKey: string | null;
  dot: number;
  passive: boolean;
  onDown: HandlesProps['onDown'];
}) {
  const hoverRef = useRef<SVGCircleElement | null>(null);
  const active = (h: ShapeHandle) => !!activeKey?.includes(`|${h.key}|`);
  const size = (h: ShapeHandle) => handleSize(h, isSel, dot);
  const f = (n: number) => Number(n.toFixed(3));
  const points = handles.filter((h) => h.kind === 'point' && !active(h));
  const controls = handles.filter((h) => h.kind === 'control' && !active(h));
  const held = handles.filter(active);
  const lines = isSel ? handles.filter((h) => h.anchor) : [];
  const dots = (list: ShapeHandle[]) => list.map((h) => dotPath(f(h.at[0]), f(h.at[1]), f(size(h)))).join('');
  // The dot under the pointer: the nearest one (the press landed on a drawn dot, so one is right there).
  const nearest = (e: { clientX: number; clientY: number; currentTarget: SVGGraphicsElement }) => {
    const m = e.currentTarget.getScreenCTM();
    if (!m) return null;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    let best: ShapeHandle | null = null;
    let bestD = Infinity;
    for (const h of handles) {
      const d = Math.hypot(h.at[0] - q.x, h.at[1] - q.y);
      if (d < bestD) [best, bestD] = [h, d];
    }
    return best;
  };
  const hover = (h: ShapeHandle | null) => {
    const c = hoverRef.current;
    if (!c) return;
    if (!h) return c.setAttribute('display', 'none');
    c.setAttribute('display', 'inline');
    c.setAttribute('cx', String(h.at[0]));
    c.setAttribute('cy', String(h.at[1]));
    c.setAttribute('r', String(size(h)));
  };
  const events = passive
    ? { pointerEvents: 'none' as const }
    : {
        onPointerDown: (e: ReactPointerEvent<SVGPathElement>) => {
          const h = nearest(e);
          hover(null);
          if (h) onDown(e, node, h.key);
        },
        onPointerMove: (e: ReactPointerEvent<SVGPathElement>) => hover(nearest(e)),
        onPointerLeave: () => hover(null),
      };
  return (
    <g className={isSel ? 'mvs-handles is-selected' : 'mvs-handles'}>
      {lines.length > 0 && (
        <path
          d={lines
            .filter((h) => !active(h))
            .map((h) => `M${f(h.anchor![0])} ${f(h.anchor![1])}L${f(h.at[0])} ${f(h.at[1])}`)
            .join('')}
          className="mvs-handle-line"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {lines.filter(active).map((h) => (
        <line
          key={`l${h.key}`}
          x1={h.anchor![0]}
          y1={h.anchor![1]}
          x2={h.at[0]}
          y2={h.at[1]}
          className="mvs-handle-line is-active"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {isSel && held.map((h) => <circle key={`ring${h.key}`} cx={h.at[0]} cy={h.at[1]} r={dot * 2} className="mvs-handle-ring" pointerEvents="none" />)}
      {controls.length > 0 && <path d={dots(controls)} className="mvs-handle is-control is-packed" vectorEffect="non-scaling-stroke" {...events} />}
      {points.length > 0 && <path d={dots(points)} className="mvs-handle is-packed" vectorEffect="non-scaling-stroke" {...events} />}
      <circle ref={hoverRef} display="none" className="mvs-handle is-hover" vectorEffect="non-scaling-stroke" pointerEvents="none" />
      {held.map((h) => (
        <circle
          key={h.key}
          cx={h.at[0]}
          cy={h.at[1]}
          r={size(h)}
          className={`mvs-handle${h.kind === 'control' ? ' is-control' : ''} is-active`}
          vectorEffect="non-scaling-stroke"
          onPointerDown={(e) => onDown(e, node, h.key)}
          pointerEvents={passive ? 'none' : undefined}
        />
      ))}
    </g>
  );
}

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

function Keylines({ x, y, w, h, px }: { x: number; y: number; w: number; h: number; px: number }) {
  // The same sizes as the Keylines layout grid: on whole pixels on small artboards too.
  const side = Math.min(w, h);
  const k = keylineSizes(side, px);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const box = (bw: number, bh: number, rx: number) => {
    const [ww, hh] = [(bw / 24) * side, (bh / 24) * side];
    return <rect x={cx - ww / 2} y={cy - hh / 2} width={ww} height={hh} rx={rx} vectorEffect="non-scaling-stroke" />;
  };
  return (
    <g className="mvs-keylines" pointerEvents="none" fill="none">
      <g className="is-safe">{box(k.long, k.long, 0)}</g>
      <circle cx={cx} cy={cy} r={(k.circle / 48) * side} vectorEffect="non-scaling-stroke" />
      {box(k.square, k.square, k.corner)}
      {box(k.short, k.long, k.corner)}
      {box(k.long, k.short, k.corner)}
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

/**
 * The pill's text width at 11px, measured on a canvas in the page's font (cached). Measuring the SVG text itself
 * forced a layout of the whole canvas on every frame, which lagged a drag with many shapes picked.
 */
let pillFont = '';
let pillCtx: CanvasRenderingContext2D | null = null;
const pillWidths = new Map<string, number>();
function pillTextWidth(text: string): number {
  if (typeof document === 'undefined') return 0;
  let w = pillWidths.get(text);
  if (w !== undefined) return w;
  pillFont ||= getComputedStyle(document.body).fontFamily || 'sans-serif';
  pillCtx ??= document.createElement('canvas').getContext('2d');
  if (!pillCtx) return 0;
  pillCtx.font = `500 11px ${pillFont}`;
  w = pillCtx.measureText(text).width;
  if (pillWidths.size > 300) pillWidths.clear();
  pillWidths.set(text, w);
  return w;
}

function SizePill({ x, y, unit, text }: { x: number; y: number; unit: number; text: string }) {
  const tw = pillTextWidth(text) * unit;
  const w = (tw || text.length * 6.2 * unit) + unit * 12;
  return (
    <g className="mvs-tbox-size" pointerEvents="none">
      <rect x={x - w / 2} y={y} width={w} height={unit * 20} rx={unit * 4} />
      <text x={x} y={y + unit * 10} fontSize={unit * 11} textAnchor="middle" dominantBaseline="central">
        {text}
      </text>
    </g>
  );
}

/**
 * A path's curve handle whose point is smooth (its other handle points straight the opposite way): that other
 * handle, so dragging one turns both and the curve stays smooth, like Figma.
 */
/** The other handle to carry along, following the mirroring chosen for the point when one was (else as the handles lie). */
function keptTwin(node: SvgNode, handles: ReturnType<typeof shapeHandles>, me: ReturnType<typeof shapeHandles>[number] | undefined) {
  const twin = smoothTwin(node.tag, handles, me);
  const kept = me?.anchor ? keptMirroring(node, me.anchor) : undefined;
  return twin && kept ? { ...twin, same: kept === 'length' } : twin;
}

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
  return { key: twin.key, anchor: a, len: lv, same: Math.abs(lu - lv) <= Math.max(lu, lv) * 0.01 };
}

/** App icon mask previews (editor only): `cut` is the dim part the platform cuts off; Android also has its safe zone. */
export function maskPreview(kind: string | undefined, vx: number, vy: number, vw: number, vh: number): { cut: string; safe?: string } | null {
  const outer = `M${vx} ${vy}h${vw}v${vh}h${-vw}Z`;
  const side = Math.min(vw, vh);
  const [cx, cy] = [vx + vw / 2, vy + vh / 2];
  const circle = (d: number) => `M${cx - d / 2} ${cy}a${d / 2} ${d / 2} 0 1 0 ${d} 0a${d / 2} ${d / 2} 0 1 0 ${-d} 0Z`;
  const rounded = (s: number, r: number) => {
    const [x, y] = [cx - s / 2, cy - s / 2];
    return `M${x + r} ${y}h${s - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${s - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(s - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(s - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
  };
  // iOS: the full square with Apple's ~22.37% corner.
  if (kind === 'ios') return { cut: outer + rounded(side, side * 0.2237) };
  // macOS (Big Sur on): a smaller rounded square, 824 of 1024 with a 185 corner, centred.
  if (kind === 'macos') return { cut: outer + rounded(side * (824 / 1024), side * (185.4 / 1024)) };
  // Android adaptive: 108dp canvas, 72dp shown, 66dp safe zone (keep the logo inside the dashed circle).
  if (kind === 'android') return { cut: outer + circle(side * (72 / 108)), safe: circle(side * (66 / 108)) };
  if (kind === 'circle') return { cut: outer + circle(side) };
  return null;
}

/** A point turned by `deg` about `c`. */
function turnAbout(p: Point, deg: number, c: Point): Point {
  const r = (deg * Math.PI) / 180;
  const [co, si] = [Math.cos(r), Math.sin(r)];
  return [c[0] + (p[0] - c[0]) * co - (p[1] - c[1]) * si, c[1] + (p[0] - c[0]) * si + (p[1] - c[1]) * co];
}

export type GradHandles = {
  kind: 'linear' | 'radial' | 'angular' | 'diamond';
  /** The shape's box, x y w h: gradients sit in it (objectBoundingBox). */
  box: readonly [number, number, number, number];
  /** Start (or centre), end, and the end of its width, in the box (0–1), and where dragging puts them. */
  at: readonly number[];
  onAt: (at: number[], done: boolean) => void;
  /** Its colours along the line, and what dragging, adding or removing one makes of them. */
  stops: GradientStop[];
  onStops: (stops: GradientStop[], done: boolean) => void;
};

/** Follows the pointer until it's let go. `end` runs once, and only after it moved. */
function followPointer(el: SVGElement, pointerId: number, move: (ev: PointerEvent, done: boolean) => void, moved = false) {
  el.setPointerCapture(pointerId);
  const go = (ev: PointerEvent) => {
    moved = true;
    move(ev, false);
  };
  const up = (ev: PointerEvent) => {
    el.removeEventListener('pointermove', go);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    if (moved) move(ev, true);
  };
  el.addEventListener('pointermove', go);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

/**
 * Figma's on-canvas gradient handles. Linear: a line with a dot at each end, dragged anywhere (Shift: 15° steps).
 * Radial, angular and diamond: from the centre to the end, which sizes and turns it, and a third dot for its width. The
 * colours stand beside the line (round the ring for an angular one): drag one along, press the line to add one there,
 * Delete to remove the picked one (two always stay).
 */
function GradientHandles({ g, unit, toSvg }: { g: GradHandles; unit: number; toSvg: (e: { clientX: number; clientY: number }) => [number, number] }) {
  const on = useSyncExternalStore(subscribePaintOpen, paintStop, () => 0);
  const { stops, onStops } = g;
  const [bx, by, bw, bh] = g.box;
  type P = [number, number];
  const place = (i: number): P => [bx + bw * g.at[i], by + bh * g.at[i + 1]];
  const [from, to, side] = [place(0), place(2), place(4)];
  const linear = g.kind === 'linear';
  const ring = g.kind === 'angular';
  const put = (points: P[], done: boolean) =>
    g.onAt(
      points.flatMap(([x, y]) => [(x - bx) / Math.max(bw, 1e-6), (y - by) / Math.max(bh, 1e-6)].map((v) => Math.round(v * 10000) / 10000)),
      done,
    );
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const len = Math.max(Math.hypot(dx, dy), 1e-6);
  const wide = Math.hypot(side[0] - from[0], side[1] - from[1]);
  // Which side the width is on (a flipped shape's is on the other one).
  const hand = (side[0] - from[0]) * -dy + (side[1] - from[1]) * dx < 0 ? -1 : 1;
  /** Shift: the direction from `o` in 15° steps. */
  const snap = (p: P, o: P, shift: boolean): P => {
    if (!shift) return p;
    const a = (Math.round((Math.atan2(p[1] - o[1], p[0] - o[0]) * 12) / Math.PI) * Math.PI) / 12;
    const r = Math.hypot(p[0] - o[0], p[1] - o[1]);
    return [o[0] + Math.cos(a) * r, o[1] + Math.sin(a) * r];
  };
  const drag = (which: 0 | 1 | 2) => (e: React.PointerEvent<SVGCircleElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    followPointer(e.currentTarget, e.pointerId, (ev, done) => {
      const p = toSvg(ev);
      if (linear) return put(which === 0 ? [snap(p, to, ev.shiftKey), to] : [from, snap(p, from, ev.shiftKey)], done);
      if (which === 0) return put([p, [p[0] + dx, p[1] + dy], [p[0] + side[0] - from[0], p[1] + side[1] - from[1]]], done);
      if (which === 1) {
        // Its width turns along with it.
        const end = snap(p, from, ev.shiftKey);
        const l = Math.max(Math.hypot(end[0] - from[0], end[1] - from[1]), 1e-6);
        const k = (hand * wide) / l;
        return put([from, end, [from[0] - (end[1] - from[1]) * k, from[1] + (end[0] - from[0]) * k]], done);
      }
      const w = Math.max(unit, Math.abs(((p[0] - from[0]) * -dy + (p[1] - from[1]) * dx) / len)) * hand;
      put([from, to, [from[0] - (dy / len) * w, from[1] + (dx / len) * w]], done);
    });
  };
  const offsetAt = (ev: { clientX: number; clientY: number }) => {
    const [x, y] = toSvg(ev);
    let t = ((x - from[0]) * dx + (y - from[1]) * dy) / (len * len);
    if (ring) {
      const across = ((x - from[0]) * -dy + (y - from[1]) * dx) / (len * Math.max(wide, 1e-6) * hand);
      t = (Math.atan2(across, t) / (2 * Math.PI) + 1) % 1;
    }
    return Math.round(Math.min(1, Math.max(0, t)) * 1000) / 1000;
  };
  const onRing = (t: number, out = 0): P => {
    const [c, s] = [Math.cos(t * 2 * Math.PI) * (1 + out / len), Math.sin(t * 2 * Math.PI) * (1 + out / Math.max(wide, 1e-6))];
    return [from[0] + dx * c + (side[0] - from[0]) * s, from[1] + dy * c + (side[1] - from[1]) * s];
  };
  const chipAt = (t: number): P => (ring ? onRing(t, unit * 16) : [from[0] + dx * t - (dy / len) * unit * 16, from[1] + dy * t + (dx / len) * unit * 16]);
  const follow = (e: React.PointerEvent<SVGElement>, list: GradientStop[], i: number, added: boolean) =>
    followPointer(
      e.currentTarget,
      e.pointerId,
      (ev, done) =>
        onStops(
          list.map((s, k) => (k === i ? { ...s, offset: offsetAt(ev) } : s)),
          done,
        ),
      added,
    );
  const round = (n: number) => onRing(n / 72).join(' ');
  const outline = ring || g.kind === 'radial' ? `M${Array.from({ length: 72 }, (_, n) => round(n)).join('L')}Z` : '';
  const line = ring ? outline : `M${from.join(' ')}L${to.join(' ')}`;
  const chip = unit * 13;
  const dot = (p: P, which: 0 | 1 | 2) => (
    <circle key={which} cx={p[0]} cy={p[1]} r={unit * (which === 2 ? 4 : 5)} className="mvs-grad-handle" onPointerDown={drag(which)} />
  );
  return (
    <g className="mvs-grad-handles">
      {outline && <path d={outline} className="mvs-grad-line" fill="none" strokeWidth={unit * 1.5} />}
      <path d={`M${from.join(' ')}L${to.join(' ')}`} className="mvs-grad-line" fill="none" strokeWidth={unit * 1.5} />
      {stops.length > 0 && (
        <path
          d={line}
          fill="none"
          className="mvs-grad-add"
          strokeWidth={unit * 12}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.preventDefault();
            const t = offsetAt(e);
            const opacity = stopOpacityAt(stops, t);
            const fresh: GradientStop = { offset: t, color: stopColourAt(stops, t), ...(opacity < 1 ? { opacity: Math.round(opacity * 1000) / 1000 } : {}) };
            setPaintStop(stops.length);
            follow(e, [...stops, fresh], stops.length, true);
          }}
        />
      )}
      {stops.map((s, i) => {
        const [cx, cy] = chipAt(s.offset);
        return (
          <rect
            key={i}
            x={cx - chip / 2}
            y={cy - chip / 2}
            width={chip}
            height={chip}
            rx={unit * 3}
            // A diamond, its point at the line.
            transform={`rotate(45 ${cx} ${cy})`}
            fill={s.color}
            className={`mvs-grad-chip${on === i ? ' is-on' : ''}`}
            role="slider"
            aria-label={`Colour stop ${Math.round(s.offset * 100)}%`}
            aria-valuenow={Math.round(s.offset * 100)}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              e.preventDefault();
              setPaintStop(i);
              // (The stop bar takes the keys: Delete, arrows. Letters being typed keep their caret till then.)
              document.querySelector<HTMLElement>('.mvs-grad-bar')?.focus({ preventScroll: true });
              follow(e, stops, i, false);
            }}
          />
        );
      })}
      {dot(from, 0)}
      {!linear && dot(side, 2)}
      {dot(to, 1)}
    </g>
  );
}

/**
 * Construction grids drawn over the artboard: square modules (every Nth line stronger), divisions, golden-ratio lines
 * and circles, radial rings and spokes, or an angled lattice; each inside its inset, solid or dashed.
 */
/** The curvature comb over the picked shapes (and the shapes in picked groups). */
function CurvatureComb({ doc, ids, unit, reach }: { doc: SvgDoc; ids: number[]; unit: number; reach: number }) {
  const paper = paperNow();
  const comb = useMemo(() => {
    if (!paper) return null;
    const set = new Set(ids);
    const picked = doc.shapes.filter((n) => {
      for (let p: SvgNode | undefined = n; p; p = p.parent === null || p.parent === undefined || p.parent < 0 ? undefined : doc.nodes[p.parent])
        if (set.has(p.id)) return true;
      return false;
    });
    const data = picked.map((n) => shapeToPathData(n)).filter((d): d is string => !!d);
    return data.length ? curvatureComb(paper, data, reach) : null;
  }, [paper, doc, ids, reach]);
  if (!comb) return null;
  return (
    <g className="mvs-comb" pointerEvents="none" fill="none">
      <path d={comb.teeth} stroke="#ff4d4d" strokeOpacity={0.45} strokeWidth={unit} />
      <path d={comb.tips} stroke="#ff4d4d" strokeWidth={unit * 1.5} />
    </g>
  );
}

/** Layout grids drawn over an artboard (also over the artboards that aren't open, in the viewport). */
export function LayoutGrids({ list, x, y, w, h, unit }: { list: LayoutGrid[]; x: number; y: number; w: number; h: number; unit: number }) {
  return (
    <g className="mvs-layout-grids" pointerEvents="none" fill="none">
      {list.map((g, i) => {
        if (g.off) return null;
        // Too fine to see at this zoom: left out, like a grid finer than a few screen pixels.
        if ((g.kind === 'grid' || g.kind === 'angled') && g.size / unit < 3) return null;
        const area = gridArea(g, [x, y, w, h]);
        const [ax, ay, aw, ah] = area;
        const lines = straightLines(g, area);
        const path = (xs: number[], ys: number[]) => [...xs.map((v) => `M${v} ${ay}V${ay + ah}`), ...ys.map((v) => `M${ax} ${v}H${ax + aw}`)].join('');
        const slanted = slantedLines(g, area)
          .map(([x1, y1, x2, y2]) => `M${x1} ${y1}L${x2} ${y2}`)
          .join('');
        // Line weight in screen pixels, like the rest of the editor's guides.
        const sw = unit * g.weight;
        return (
          <g key={i} stroke={g.color} strokeOpacity={g.opacity} strokeWidth={sw} strokeDasharray={g.dashed ? `${sw * 4} ${sw * 3}` : undefined}>
            <path d={path(lines.xs, lines.ys) + slanted + extraPath(g, area)} />
            {g.kind === 'type' && (
              // Each type line's name, small, at its left end.
              <g stroke="none" fill={g.color} fillOpacity={Math.min(1, g.opacity * 1.6)} fontSize={unit * 10} fontFamily="Inter, system-ui, sans-serif">
                {(
                  [
                    // Ascender and descender sit at the right end, so close lines' names don't overlap.
                    ['Ascender', -g.ascender, true],
                    ['Cap height', -g.capHeight, false],
                    ['x-height', -g.xHeight, false],
                    ['Baseline', 0, false],
                    ['Descender', g.descender, true],
                  ] as const
                ).map(([name, dy, right]) => (
                  <text key={name} x={right ? ax + aw - unit * 4 : ax + unit * 4} y={ay + g.baseline + dy - unit * 3} textAnchor={right ? 'end' : undefined}>
                    {name}
                  </text>
                ))}
              </g>
            )}
            {/* Every Nth square-grid line, drawn stronger. */}
            {(lines.major.xs.length > 0 || lines.major.ys.length > 0) && (
              <path d={path(lines.major.xs, lines.major.ys)} strokeOpacity={Math.min(1, g.opacity * 2)} strokeWidth={sw * 1.5} />
            )}
            {gridCircles(g, area).map((r, k) => (
              <circle key={k} cx={ax + aw / 2} cy={ay + ah / 2} r={r} />
            ))}
            {/* The inset's edge: the live area the grid fills. */}
            {g.inset > 0 && <rect x={ax} y={ay} width={aw} height={ah} strokeOpacity={Math.min(1, g.opacity * 2)} />}
          </g>
        );
      })}
    </g>
  );
}
