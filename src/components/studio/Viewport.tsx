'use client';

import { iconInk, lightColour, useStudioTheme } from '@/lib/studio/theme';
import { createPortal } from 'react-dom';
import {
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type RefObject,
  type ReactNode,
} from 'react';
import type { VectorTool } from './VectorLayer';
import type { DrawKind, splitPreview } from '@/lib/studio/edit';
import type { Point } from '@/lib/studio/pathData';
import { drawnReach, maskLimits, resizeArtboard, selectionBounds, shapesWithin, translateNodes } from '@/lib/studio/edit';
import { spacingSnap, type GapMark } from '@/lib/studio/frames';
import { measureLines, wallsOf } from '@/lib/studio/snap';
import { nearestItem, reorderShifts, respaceShifts, spacingOf, type Shift, type Spacing } from '@/lib/studio/spacing';
import { shapeHandles } from '@/lib/studio/shapes';
import { fmt } from '@/lib/studio/pathData';
import { effectReach, exportSvg } from '@/lib/studio/share';
import { behindPieces, canvasSvg, layerBoxes, seesBehind, setArea } from '@/lib/studio/canvasView';
import { asOne, memberLook, turnedBounds } from '@/lib/studio/setLook';
import { nameOf, attr, FRAME_FILL, inherited, isLocked, parseSvg, PREVIEW_BG, PREVIEW_MASK, viewBoxOf, type SvgDoc, type SvgNode } from '@/lib/studio/svgDoc';
import { pickAt } from '@/lib/studio/picker';
import { readSettings } from '@/lib/studio/files';
import { sideOf } from '@/lib/studio/strokeSide';
import { TEXT_ATTR } from '@/lib/studio/text';
import { placedTransform } from './renderTree';
import { SYMBOL_ATTR } from '@/lib/studio/symbols';
import { AddVariantButton } from './AddVariantButton';
import { setDragShift } from './dragShift';
import { fitLabel, secondTap } from './labelTap';
import { keepTurn, middle, setAt, setPlaces, setSetBox, turnPoint, type Rect, type SetPlace } from '@/lib/studio/setBox';
import { SET_ATTR } from '@/lib/studio/variantNotes';
import { RenameLabel } from './RenameLabel';
import { GUIDES_ATTR, parseGuides, type Guides } from '@/lib/studio/guides';
import { FreeHover } from './FreeHover';
import { layerHover, noLayerHover, subscribeLayerHover } from './layerHover';
import { useHoverGuard } from './useHoverGuard';
import type { TypingState } from './TextTyping';
import { boardsOver, cardCanDraw, givenUp, onDrawn as onBoards, onScreen, type Board } from '@/lib/studio/gl/boards';
import { GlBoards } from './GlBoards';
import { BIG_PICTURE, OtherPicture } from './OtherPicture';
import type { Reference } from '@/lib/studio/reference';
import {
  isBoolSource,
  EMPTY_SELECTION,
  FRAME_SELECTION,
  LayoutGrids,
  maskPreview,
  PAD_FRAC,
  PixelGrid,
  StudioCanvas,
  type FreeKind,
  type Selection,
  type Tool,
} from './StudioCanvas';
import { LAYOUT_ATTR, parseLayout } from '@/lib/studio/layoutGrid';

/**
 * The middle of the Studio: a grey canvas you can zoom (⌘/Ctrl + scroll, or
 * the zoom menu) and pan (scroll, the hand tool, or hold Space), with the icon
 * as a white frame in it and the tool bar.
 */

/** One choice inside a grouped tool button (e.g. Move / Hand). */
export type ToolChoice = {
  id: string;
  label: string;
  shortcut?: string;
  icon: () => React.JSX.Element;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  /** Pointing at it shows on the canvas what it will do (Split's pieces). */
  onPreview?: (on: boolean) => void;
};

export type ToolItem = {
  id: string;
  label: string;
  icon: () => React.JSX.Element;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  /** When set, the button gets a small arrow that opens these choices, like Figma's tool groups. */
  group?: ToolChoice[];
  /** Action groups (Path, Flip): the main button repeats the last choice used instead of showing a mode. */
  remember?: boolean;
  /** Mode groups: the choice the button shows, ticked in its menu even while another tool is on (like Figma). */
  current?: string;
} | null;

type Props = {
  doc: SvgDoc;
  name: string;
  /** Double-click the frame's name to rename the icon, like a Figma frame. */
  onRename: (next: string) => void;
  /** Where the icon being edited sits among the others, in icon pixels. */
  frameAt: { id: string; x: number; y: number };
  /** Opens the right-click menu for the layer that was just picked. */
  onMenu: (x: number, y: number) => void;
  /** The file's other icons, drawn beside it like Figma frames; click one to edit it. */
  others: OtherFrame[];
  /** The open one is a free layer (outside every artboard, like Figma's): no name, frame or background of its own. */
  activeFree?: boolean;
  /** A shape drawn on the open canvas, outside every artboard (canvas pixels; `b` null for a click). */
  onDrawFree?: (kind: DrawKind, a: Point, b: Point | null) => void;
  /** A pencil / brush / blob stroke drawn on the open canvas (canvas pixels), like Figma's top-level vectors. */
  onFreehandFree?: (kind: 'pencil' | 'brush' | 'blob', pts: Point[]) => void;
  /** A pen, curve or text click on the open canvas: a free layer to draw in, covering `view` (canvas pixels). */
  onStartFree?: (tool: 'pen' | 'curve' | 'text', at: Point, view: { x: number; y: number; w: number; h: number }, box?: Point) => void;
  /** Filled with a screen-to-canvas-pixels converter (Paste here). */
  toCanvasRef?: RefObject<((clientX: number, clientY: number) => Point) | null>;
  /** The page's canvas colour (Figma's page background); the theme's when unset. */
  canvasBg?: string;
  /** The page being opened is still coming down from Google Drive. */
  waiting?: boolean;
  /** Layers in other artboards picked along with the ones here, by artboard. */
  matched?: Map<string, number[]> | null;
  /** Cropping a picture: the whole picture, faint, behind the window (see StudioCanvas). */
  cropGhost?: React.ComponentProps<typeof StudioCanvas>['cropGhost'];
  onCropScale?: (box: [number, number, number, number], done: boolean) => void;
  /** A progressive blur's two ends, shown when there are no gradient handles. */
  fxHandles?: React.ComponentProps<typeof StudioCanvas>['gradHandles'];
  gradHandles?: React.ComponentProps<typeof StudioCanvas>['gradHandles'];
  scaleTool?: boolean;
  showLayout?: boolean;
  showComb?: boolean;
  onActivate: (id: string) => void;
  onMoveFrame: (id: string, x: number, y: number) => void;
  /** Icons picked together (drag-box from empty canvas, Shift-click); dragging one moves them all. */
  picked: string[];
  onPick: (ids: string[]) => void;
  onPickToggle: (id: string) => void;
  onMoveFrames: (moves: { id: string; x: number; y: number }[], step?: 'first' | 'more') => void;
  /** ⌥-drag: puts copies of these icons on the same spot and returns their ids (in the same order). */
  onCopyFrames?: (ids: string[]) => string[];
  /** The Artboard tool (F): drag a box (or click) on the canvas to add an artboard there, in icon pixels. */
  /** Double-click on an artboard's edge or corner: resize it to fit its drawing, like Figma. */
  onFitFrame?: () => void;
  onAddArtboard?: (at: { x: number; y: number; w: number; h: number } | { x: number; y: number }) => void;
  /** No artboard left (the blank one waits unseen until you draw or add one), like an empty Figma page. */
  emptyBoard?: boolean;
  /** The name the next artboard gets ("Icon 4"), shown on the box while it's drawn, like Figma's "Frame 5". */
  nextBoardName?: string;
  /** Set here: moves icons from outside the canvas (align, tidy up), keeping the view still around them. */
  layoutRef?: React.MutableRefObject<((moves: { id: string; x: number; y: number }[]) => void) | null>;
  selection: Selection;
  tool: Tool;
  showGrid: boolean;
  /** Figma's rulers (⇧R): canvas pixels along the top and left, with the selection marked. */
  showRulers?: boolean;
  showPoints: boolean;
  tools: ToolItem[];
  hint: ReactNode;
  onSelect: (selection: Selection) => void;
  onBeginEdit: () => string;
  onLive: (source: string) => void;
  onPenClick: (at: Point) => void;
  /** Dragging out from the pen's new point: bends the path through it. */
  onPenBend: (out: Point | null, into?: Point | null, at?: Point) => void;
  onCancelEdit?: () => void;
  /** The last point of the path the pen is drawing, for the line to the pointer. */
  penFrom?: Point | null;
  /** What's drawn and moved lands on whole pixels (Figma's Snap to pixel grid), in icons and logos alike. */
  pixelSnap?: boolean;
  vectorFile?: boolean;
  onCopied?: (from: Point) => void;
  /** The Text tool's click (logos). */
  onEditText?: (id: number) => void;
  onTextClick?: (at: Point, unit?: number, box?: Point) => void;
  onFreehand?: (kind: FreeKind, pts: Point[]) => void;
  onCurveClick?: (at: Point) => void;
  /** Text being typed on the canvas (logos). */
  typing?: TypingState | null;
  /** A placed picture to draw or trace over, drawn under the art (never exported). */
  reference?: Reference | null;
  onPickReference?: () => void;
  referenceSelected?: boolean;
  /** Outline view: every path as a thin line. */
  outlineView?: boolean;
  /** Pixel preview at 1x or 2x (0 = off), like Figma's View → Pixel preview. */
  pixelPreview?: 0 | 1 | 2;
  /** Bumped by View → Zoom to fit. */
  fitSignal: number;
  /** Figma's Invert zoom direction: ⌘-scroll zooms the other way. */
  invertZoom?: boolean;
  /** Each change zooms to what's picked (a double-click on a layer's icon). */
  zoomSignal?: number;
  /** Ruler guides changed (dragged out of a ruler, moved, or dragged back to remove). */
  onGuides?: (next: Guides) => void;
  /** The Edit / Code / Assets switch, at the toolbar's right end like Figma's mode buttons. */
  modes?: ReactNode;
  /** A shape tool finished drawing. */
  onDrawn?: (ids: number[]) => void;
  /** Layers dragged and let go at a canvas point (canvas pixels): into another artboard, or out onto the canvas. */
  onDropLayers?: (ids: number[], at: Point) => void;
  /** Icons or free layers have been moved (the drag or arrow key is done). */
  /** Artboards or free layers were moved; `at`: where the pointer let them go, `copied`: they're ⌥-drag copies. */
  onFramesMoved?: (ids: string[], at?: Point, copied?: boolean) => void;
  /** Mid-drag: where on the canvas the pointer is (null: the drag is over). */
  onDragOver?: (frames: string[], ids: number[] | null, at: Point | null, base?: string) => string | void;
  /** The set a dragged component would land in ("home key"). */
  overSet?: string | null;
  /** The component set picked as one, with how its box follows its variants. */
  setPick?: { key: string; home: string; off: [number, number] } | null;
  onPickSet?: (key: string, home: string) => void;
  onSizeSet?: (key: string, home: string, rect: Rect, step?: 'first' | 'more') => void;
  /** A set turned by a corner: how far since the press. */
  onTurnSet?: (key: string, home: string, degrees: number, step?: 'first' | 'more') => void;
  onRenameComponent?: (kind: 'set' | 'main', key: string, name: string) => void;
  /** Vector edit mode: its tool, the way in (double-click a shape), and its bar over the toolbar. */
  vectorTool?: VectorTool | null;
  onEnterVector?: () => void;
  onMakeComponent?: () => void;
  /** The variant picked (its key): its set shows a + under it that adds another. */
  variantPicked?: string;
  onAddVariant?: () => void;
  /** Another variant for the set picked as one. */
  onAddToSet?: () => void;
  /** Its variants moved by their spacing handles or rings: how far each went since the press, in canvas pixels. */
  onSpaceSet?: (key: string, home: string, shifts: Map<string, [number, number]>, step?: 'first' | 'more') => void;
  /** Variants marked by their rings, deleted or copied: the others close up. */
  onMarkedSet?: (s: SetPlace, kind: 'delete' | 'copy', keys: string[], spacing: Spacing) => void;
  /** The slot the dragged layer would go into. */
  overSlot?: Rect | null;
  vectorBar?: ReactNode;
  showKeylines?: boolean;
  /** Split's preview: the pieces it would make (and where it cuts), drawn over the icon. */
  splitGuide?: ReturnType<typeof splitPreview>;
  /** Where the zoom control goes (the top bar); without it, it stays in the tool bar. */
  zoomSlot?: HTMLElement | null;
};

/** Pointer moves sent from here (the pointer's last one again, over a moved view): not new ones. */
const ownMoves = new WeakSet<Event>();

const ZOOMS = [50, 200, 400, 800, 1600, 3200];
/** The shortcut modifier as the menus print it. */
const modKey = typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform) ? '⌘' : 'Ctrl+';

/** A red alignment line between icon frames while one is dragged, in icon pixels. */
type FrameGuide = { axis: 'x' | 'y'; at: number; from: number; to: number };

export type OtherFrame = {
  id: string;
  name: string;
  source: string;
  x: number;
  y: number;
  w: number;
  h: number;
  free?: boolean;
  /** A free layer drawn over the open one. */ front?: boolean;
};

/** An icon's SVG as an image address (an <img> never runs anything inside the SVG). */
// An artboard's picture, drawn like the open one: currentColor in the theme's ink (an <img> can't inherit it).
/** How another frame looks: drawn like the export (arcs, own corners, smoothing and star radii as paths), kept per source. */
const drawnCache = new Map<string, string>();
function drawnFrame(source: string): string {
  let out = drawnCache.get(source);
  if (out === undefined) {
    out = exportSvg(parseSvg(withFrameFill(source)), { guides: true });
    if (drawnCache.size > 64) drawnCache.clear();
    drawnCache.set(source, out);
  }
  return out;
}
const svgImage = (source: string, ink: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawnFrame(source).replace(/currentColor/g, ink))}`;

/** (A picture that's ready.) */
const asIs = (src: string) => src;

/** A loose layer's picture, with room round it for its effects: an <img> cuts off all that's past its viewBox. */
const roomyCache = new Map<string, { src: string; room: number }>();
function roomyImage(source: string, ink: string, behind?: ReturnType<typeof behindPieces>): { src: string; room: number } {
  const key = `${ink}|${source}|${behind?.map((p) => p.attrs.map((a) => a[1]).join()).join() ?? ''}`;
  let out = roomyCache.get(key);
  if (!out) {
    const svg = behind ? exportSvg({ ...parseSvg(source), behind: behind as never }, { guides: true }) : drawnFrame(source);
    const room = effectReach(svg, source.includes('data-mvs-brush='));
    const [x, y, w, h] = viewBoxOf(parseSvg(source));
    const wide = svg.replace(/<svg\b[^>]*>/, (tag) =>
      tag
        .replace(/\s(?:viewBox|width|height|preserveAspectRatio)="[^"]*"/g, '')
        .replace(
          '<svg',
          `<svg viewBox="${x - room} ${y - room} ${w + 2 * room} ${h + 2 * room}" width="${w + 2 * room}" height="${h + 2 * room}" preserveAspectRatio="none"`,
        ),
    );
    out = { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent((room ? wide : svg).replace(/currentColor/g, ink))}`, room: room / w };
    if (roomyCache.size > 5000) roomyCache.clear();
    roomyCache.set(key, out);
  }
  return out;
}

/** What an artboard's own tag says about how it looks: its preview background, plain Fill, viewBox and other notes. */
const looks = new Map<string, { bg?: string; fill?: string; vb: number[]; mask?: string; grids?: string }>();
function lookOf(f: OtherFrame) {
  let out = looks.get(f.source);
  if (!out) {
    const tag = /<svg\b[^>]*>/i.exec(f.source)?.[0] ?? '';
    const note = (k: string) => new RegExp(`\\s${k}="([^"]*)"`).exec(tag)?.[1];
    const plain = (v?: string) => (v && /^#[0-9a-f]{3,8}$/i.test(v) ? v : undefined);
    out = {
      bg: plain(note(PREVIEW_BG)),
      // A plain Fill sits under the grid, as on the open artboard (a gradient one is part of its picture).
      fill: plain(note(FRAME_FILL)),
      vb: (note('viewBox') ?? `0 0 ${f.w} ${f.h}`).split(/[\s,]+/).map(Number),
      mask: note(PREVIEW_MASK),
      grids: note(LAYOUT_ATTR),
    };
    if (looks.size > 5000) looks.clear();
    looks.set(f.source, out);
  }
  return out;
}
/** An artboard's drawing without its plain Fill, which is a box under it. */
const unfilled = new Map<string, string>();
function drawnSource(f: OtherFrame): string {
  const { fill } = lookOf(f);
  if (!fill) return f.source;
  let out = unfilled.get(f.source);
  if (out === undefined) {
    if (unfilled.size > 2000) unfilled.clear();
    unfilled.set(f.source, (out = f.source.replace(` ${FRAME_FILL}="${fill}"`, '')));
  }
  return out;
}

/** A box on the page (page units), placed by the zoom on what holds it (see `placed`): zooming it takes no React at all. */
const onPage = (x: number, y: number, w: number, h: number): CSSProperties => ({
  left: `calc(var(--px) + ${x}px * var(--k))`,
  top: `calc(var(--py) + ${y}px * var(--k))`,
  width: `calc(${w}px * var(--k))`,
  height: `calc(${h}px * var(--k))`,
});

type BoxActs = {
  down: (e: React.PointerEvent<HTMLElement>, f: OtherFrame) => void;
  enter: (f: OtherFrame) => void;
  move: (e: React.PointerEvent<HTMLDivElement>, f: OtherFrame) => void;
  leave: (f: OtherFrame) => void;
  rename: () => void;
};

/** An artboard the graphics card draws: only what takes the presses. In page units: the group it's in is what zooms. */
const CardBox = memo(function CardBox({ f, ink, on }: { f: OtherFrame; ink: string; on: BoxActs }) {
  return (
    <div
      data-frame={f.id}
      className="mvs-frame-other is-card"
      style={{ left: f.x, top: f.y, width: f.w, height: f.h }}
      onPointerDown={(e) => on.down(e, f)}
      onPointerEnter={() => on.enter(f)}
      onPointerMove={(e) => on.move(e, f)}
      onPointerLeave={() => on.leave(f)}
    >
      <OtherPicture source={drawnSource(f)} card={f.id} ink={ink} draw={svgImage} />
    </div>
  );
});

/** Its name, above it; none for a spare one (see CardNames). */
const CardName = memo(function CardName({ f, k, lit, on }: { f?: OtherFrame; k: number; lit: boolean; on: BoxActs }) {
  if (!f)
    return (
      <span className="mvs-frame-label" style={{ display: 'none' }}>
        &nbsp;
      </span>
    );
  return (
    <span
      className={`mvs-frame-label${lit ? ' is-on' : ''}`}
      style={{ transform: `translate(${f.x * k}px, ${f.y * k - 22}px)`, maxWidth: f.w * k }}
      onPointerDown={(e) => on.down(e, f)}
      onPointerEnter={() => on.enter(f)}
      onPointerLeave={() => on.leave(f)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        on.rename();
      }}
    >
      {f.name || '\u00a0'}
    </span>
  );
});
/**
 * The names on screen. They take turns in the same elements, with some spare: one put in or taken out of the page makes
 * the browser restyle all of it (the site's `html:has()` rules), at every step of a zoom.
 */
function CardNames({ list, of, k, isLit, on }: { list: OtherFrame[]; of: number; k: number; isLit: (f: OtherFrame) => boolean; on: BoxActs }) {
  const size = (n: number) => 2 ** Math.ceil(Math.log2(n + 1));
  const room = Math.max(size(Math.min(of, 1000)), size(list.length));
  return Array.from({ length: room }, (_, i) => (list[i] ? <CardName key={i} f={list[i]} k={k} lit={isLit(list[i])} on={on} /> : spare(i)));
}
const spares: React.JSX.Element[] = [];
const spare = (i: number) => (spares[i] ??= <CardName key={i} k={0} lit={false} on={NO_ACTS} />);
const NO_ACTS: BoxActs = { down: () => {}, enter: () => {}, move: () => {}, leave: () => {}, rename: () => {} };

/** Names of artboards narrower than this on screen (px) aren't there: they'd be a letter and dots. */
const NAMED_FROM = 24;

/** What shows over an artboard's drawing: its layout grids and app icon mask, and the layers pointed at or matched. */
function BoxMarks({
  f,
  k,
  hovered,
  rowIds,
  marks,
  showLayout,
}: {
  f: OtherFrame;
  k: number;
  hovered?: boolean;
  rowIds?: number[];
  marks?: number[];
  showLayout: boolean;
}) {
  const { vb, mask: maskNote, grids: gridNote } = lookOf(f);
  const mask = maskPreview(maskNote, vb[0], vb[1], vb[2], vb[3]);
  // Its layout grids show too (⌃G), as Figma shows every frame's.
  const grids = showLayout && !f.free ? parseLayout(gridNote) : [];
  return (
    <>
      {grids.length > 0 && (
        <svg className="mvs-frame-other-mask" viewBox={vb.join(' ')} preserveAspectRatio="none" aria-hidden="true">
          <LayoutGrids list={grids} x={vb[0]} y={vb[1]} w={vb[2]} h={vb[3]} unit={vb[2] / Math.max(1, f.w * k)} />
        </svg>
      )}
      {marks && <MatchMarks source={f.source} ids={marks} />}
      {f.free && hovered && <FreeHover source={f.source} />}
      {rowIds && <FreeHover source={f.source} only={rowIds} />}
      {mask && (
        <svg className="mvs-frame-other-mask" viewBox={vb.join(' ')} preserveAspectRatio="none" aria-hidden="true">
          <path className="mvs-mask-preview" d={mask.cut} fillRule="evenodd" />
          {mask.safe && <path className="mvs-mask-safe" d={mask.safe} fill="none" vectorEffect="non-scaling-stroke" />}
        </svg>
      )}
    </>
  );
}

/** One of the artboards the page draws, or a loose layer. */
const OtherBox = memo(function OtherBox({
  f,
  k,
  pictured,
  behind,
  ink,
  picked,
  hovered,
  rowIds,
  marks,
  showGrid,
  showLayout,
  on,
}: {
  f: OtherFrame;
  /** The zoom, for one whose picture depends on it (0 for the others, so zooming doesn't draw them again). */
  k: number;
  /** Its set's picture shows it. */
  pictured: boolean;
  behind?: ReturnType<typeof behindPieces>;
  ink: string;
  picked: boolean;
  hovered: boolean;
  rowIds?: number[];
  marks?: number[];
  showGrid: boolean;
  showLayout: boolean;
  on: BoxActs;
}) {
  // Its preview background and app icon mask show here too, as on the open artboard.
  const { bg, fill, vb } = lookOf(f);
  const roomy = f.free || behind ? roomyImage(f.source, ink, behind) : null;
  const spill = roomy && f.free ? roomy.room * f.w * k : 0;
  return (
    <div
      data-frame={f.id}
      className={`mvs-frame-other${f.free ? ' is-free' : ''}${f.free && !f.front ? ' is-behind' : ''}${picked ? ` is-picked${f.free && COMPONENT_ROOT.test(f.source) ? ' is-component' : ''}` : ''}`}
      style={onPage(f.x, f.y, f.w, f.h)}
      onPointerDown={(e) => on.down(e, f)}
      onPointerEnter={() => on.enter(f)}
      onPointerMove={(e) => on.move(e, f)}
      onPointerLeave={() => on.leave(f)}
    >
      {!f.free && (
        <span
          className="mvs-frame-label"
          style={{ maxWidth: '100%' }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            on.rename();
          }}
        >
          {f.name}
        </span>
      )}
      {bg && <div className="mvs-frame-other-bg" style={{ background: bg }} />}
      {fill && <div className="mvs-frame-other-bg" style={{ background: fill }} />}
      {showGrid && !f.free && (
        <svg className="mvs-frame-other-grid" viewBox={vb.join(' ')} preserveAspectRatio="none" aria-hidden="true">
          <PixelGrid x={vb[0]} y={vb[1]} w={vb[2]} h={vb[3]} iconPx={f.w} />
        </svg>
      )}
      {!pictured && (
        <OtherPicture
          source={roomy ? roomy.src : drawnSource(f)}
          ink={ink}
          draw={roomy ? asIs : svgImage}
          {...(k && f.source.length > BIG_PICTURE ? { w: f.w * k + 2 * spill, h: f.h * k + 2 * spill } : {})}
          style={spill ? { left: -spill, top: -spill, width: f.w * k + 2 * spill, height: f.h * k + 2 * spill, maxWidth: 'none' } : undefined}
        />
      )}
      <BoxMarks f={f} k={k} hovered={hovered && !picked} rowIds={rowIds} marks={marks} showLayout={showLayout} />
    </div>
  );
});

/** A set's corners, in canvas pixels (Figma's are 5 until changed). */
const radiusOf = (s: SetPlace) => Number(s.look?.radius ?? 5);
/** The artboard's own Fill (an editor note on the root) drawn into its preview, under the art, as it exports. */
export function withFrameFill(source: string): string {
  const tag = /<svg\b[^>]*>/i.exec(source);
  const fill = tag ? new RegExp(`\\s${FRAME_FILL}="([^"]*)"`).exec(tag[0])?.[1] : undefined;
  if (!tag || tag[0].endsWith('/>') || !fill || !(/^#[0-9a-f]{3,8}$/i.test(fill) || /^url\(#[\w-]+\)$/.test(fill))) return source;
  const vb = (/\sviewBox="([^"]*)"/.exec(tag[0])?.[1] ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (vb.length !== 4 || !vb.every(Number.isFinite)) return source;
  const at = tag.index + tag[0].length;
  return `${source.slice(0, at)}<rect x="${vb[0]}" y="${vb[1]}" width="${vb[2]}" height="${vb[3]}" fill="${fill}" stroke="none" />${source.slice(at)}`;
}

export function Viewport({
  doc,
  name,
  onRename,
  frameAt,
  onMenu,
  others,
  activeFree = false,
  onDrawFree,
  onFreehandFree,
  onStartFree,
  toCanvasRef,
  canvasBg,
  waiting,
  matched,
  cropGhost = null,
  onCropScale,
  gradHandles = null,
  fxHandles = null,
  scaleTool = false,
  showLayout = true,
  showComb = false,
  onActivate,
  onMoveFrame,
  picked,
  onPick,
  onPickToggle,
  onMoveFrames,
  onFitFrame,
  onCopyFrames,
  onAddArtboard,
  emptyBoard,
  nextBoardName,
  layoutRef,
  selection,
  tool,
  showGrid,
  showRulers,
  showPoints,
  tools,
  hint,
  onSelect,
  onBeginEdit,
  onLive,
  onPenClick,
  onPenBend,
  onCancelEdit,
  penFrom = null,
  pixelSnap = true,
  vectorFile = false,
  onCopied,
  onTextClick,
  onEditText,
  onFreehand,
  onCurveClick,
  typing,
  reference,
  onPickReference,
  referenceSelected,
  outlineView,
  pixelPreview = 0,
  fitSignal,
  invertZoom = false,
  zoomSignal = 0,
  onGuides,
  modes,
  zoomSlot,
  onDrawn,
  onDropLayers,
  onFramesMoved,
  onDragOver,
  overSet,
  setPick,
  onPickSet,
  onSizeSet,
  onTurnSet,
  onRenameComponent,
  vectorTool,
  onEnterVector,
  onMakeComponent,
  variantPicked,
  onAddVariant,
  onAddToSet,
  onSpaceSet,
  onMarkedSet,
  overSlot,
  vectorBar,
  showKeylines,
  splitGuide,
}: Props) {
  const resolvedTheme = useStudioTheme().resolved;
  const themeInk = iconInk(resolvedTheme);
  // On a page colour of its own, currentColor shows in the ink that reads on it (dark on light, light on dark). A page
  // colour as light or dark as the theme follows the theme's ink, so switching the theme redraws "Auto" shapes with it.
  const ink = canvasBg && lightColour(canvasBg) !== (resolvedTheme === 'light') ? (lightColour(canvasBg) ? '#0b0c0e' : '#ececee') : themeInk;
  // Pixel preview: the artboard drawn at its real size (times 1 or 2) into pixels, then shown blown up, square-edged.
  const [pixelDrawn, setPixelDrawn] = useState<{ svg: string; url: string } | null>(null);
  const pixelSvg = useMemo(() => (pixelPreview ? exportSvg(doc).replace(/currentColor/g, ink) : ''), [pixelPreview, doc, ink]);
  useEffect(() => {
    if (!pixelSvg || !doc.root) return;
    const [, , bw, bh] = viewBoxOf(doc);
    const pxW = (parseFloat(attr(doc.root, 'width') ?? '') || bw) * pixelPreview;
    const pxH = pxW * (bh / bw);
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (!live) return;
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(pxW));
      c.height = Math.max(1, Math.round(pxH));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      setPixelDrawn({ svg: pixelSvg, url: c.toDataURL('image/png') });
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(pixelSvg)}`;
    return () => {
      live = false;
    };
  }, [pixelSvg, pixelPreview, doc]);
  // The last drawing stays up while the next one is made (no flash of vectors between edits).
  const pixelImage = pixelPreview && pixelDrawn ? pixelDrawn.url : null;
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [scale, setScale] = useState(16); // screen px per viewBox unit
  const [pan, setPan] = useState({ x: 0, y: 0 }); // canvas top-left inside the viewport
  const [space, setSpace] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const zoomRef = useRef<HTMLDivElement | null>(null);
  // The zoom menu closes on a click elsewhere or Esc, like the other menus.
  useEffect(() => {
    if (!zoomOpen) return;
    const close = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (e.type === 'pointerdown' && zoomRef.current?.contains(e.target as Node)) return;
      setZoomOpen(false);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close);
    };
  }, [zoomOpen]);
  const panRef = useRef<{
    x: number;
    y: number;
    px: number;
    py: number;
  } | null>(null);

  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const marqueeRef = useRef<{
    x: number;
    y: number;
    keep: number[];
    editing: number[];
    keepPoints: { id: number; key: string }[];
    started: boolean;
    outside: boolean;
    keepFrames: string[];
  } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [frameGuides, setFrameGuides] = useState<FrameGuide[]>([]);
  const pad = Math.max(vw, vh) * PAD_FRAC;
  const canvasW = (vw + pad * 2) * scale;
  const canvasH = (vh + pad * 2) * scale;
  const iconPx = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw;
  const percent = Math.round(((scale * vw) / iconPx) * 100);
  /** Screen px per icon pixel: the zoom every icon on the canvas shares. */
  const pxOnScreen = (scale * vw) / iconPx;
  /** Where the page's zero is on the canvas. */
  const pageX = pad * scale - frameAt.x * pxOnScreen;
  const pageY = pad * scale - frameAt.y * pxOnScreen;
  // (Only on what holds such boxes: on the canvas itself, every step of a zoom would restyle all that's in it.)
  const placed = { '--k': pxOnScreen, '--px': `${pageX}px`, '--py': `${pageY}px` } as CSSProperties;
  const guides = parseGuides(doc.root ? attr(doc.root, GUIDES_ATTR) : null);
  const [guidePick, setGuidePick] = useState<{ axis: 'x' | 'y'; at: number } | null>(null);
  const [guideDrag, setGuideDrag] = useState<{ axis: 'x' | 'y'; index: number | null; at: number; out: boolean } | null>(null);

  const fit = useCallback(() => {
    if (!size.w || !size.h) return;
    if (others.length) {
      // Several icons: fit them all, like Figma's Zoom to fit (⇧1), and keep the edited one where it sits among them.
      const h0 = iconPx * (vh / vw);
      const x1 = Math.min(frameAt.x, ...others.map((f) => f.x));
      const y1 = Math.min(frameAt.y, ...others.map((f) => f.y));
      const x2 = Math.max(frameAt.x + iconPx, ...others.map((f) => f.x + f.w));
      const y2 = Math.max(frameAt.y + h0, ...others.map((f) => f.y + f.h));
      const k = Math.max(0.05, Math.min((size.w * 0.7) / (x2 - x1), (size.h * 0.6) / (y2 - y1)));
      const s1 = (k * iconPx) / vw;
      setScale(s1);
      setPan({
        x: (size.w - (x2 - x1) * k) / 2 + (frameAt.x - x1) * k - pad * s1,
        y: (size.h - (y2 - y1) * k) / 2 - 16 + (frameAt.y - y1) * k - pad * s1,
      });
      return;
    }
    const next = Math.max(0.05, Math.min((size.w * 0.62) / (vw + pad * 2), (size.h * 0.66) / (vh + pad * 2)));
    setScale(next);
    setPan({
      x: (size.w - (vw + pad * 2) * next) / 2,
      y: (size.h - (vh + pad * 2) * next) / 2 - 16,
    });
  }, [size.w, size.h, vw, vh, pad, others, frameAt.x, frameAt.y, iconPx]);

  // A narrow canvas area shrinks the tool bar to fit, so no tool is cut off at the edges.
  const toolbarRef = useRef<HTMLElement>(null);
  const [toolbarK, setToolbarK] = useState(1);
  useLayoutEffect(() => {
    const w = toolbarRef.current?.offsetWidth ?? 0;
    setToolbarK(w && size.w ? Math.min(1, Math.max(0.5, (size.w - 24) / w)) : 1);
  }, [size.w, tool]);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // When the area changes size (a side panel is dragged, the window resizes) keep the canvas
    // where it sits relative to the centre, like Figma, instead of pinning it to the left edge.
    // When its edges move on screen instead (the panels fold away, a panel's edge is dragged), the drawing stays
    // exactly where it is on screen, like Figma's collapsed panels: nothing jumps.
    let last: { w: number; h: number; left: number; top: number } | null = null;
    const observer = new ResizeObserver(([entry]) => {
      const r = el.getBoundingClientRect();
      const next = { w: entry.contentRect.width, h: entry.contentRect.height, left: r.left, top: r.top };
      if (last && last.w > 0) {
        const moved = Math.abs(next.left - last.left) > 0.5 || Math.abs(next.top - last.top) > 0.5;
        const dx = moved ? last.left - next.left : (next.w - last.w) / 2;
        const dy = moved ? last.top - next.top : (next.h - last.h) / 2;
        if (dx || dy) setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
      }
      last = next;
      setSize({ w: next.w, h: next.h });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Fit on first measure and on View → Zoom to fit (a new icon bumps the signal too). Resizing the frame
  // doesn't: like Figma, the zoom and the drawing stay put while the frame grows or shrinks.
  const fitKey = `${size.w > 0}|${fitSignal}`;
  const seenZoom = useRef(zoomSignal);
  const lastFit = useRef('');

  // Switching to another icon keeps the whole canvas still (same zoom, nothing moves), like clicking
  // another frame in Figma: the view is re-anchored on the newly edited icon.
  const view = useRef({ id: frameAt.id, x: frameAt.x, y: frameAt.y, pan, scale, pad, k: pxOnScreen, sig: fitSignal });
  /** Where a canvas gesture just put the edited icon, having moved the view itself. */
  const anchored = useRef<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const prev = view.current;
    if (prev.id !== frameAt.id && size.w > 0) {
      const ox = prev.pan.x + prev.pad * prev.scale - prev.x * prev.k;
      const oy = prev.pan.y + prev.pad * prev.scale - prev.y * prev.k;
      const s1 = (prev.k * iconPx) / vw;
      // (A new icon also bumps the fit signal: then Zoom to fit runs right after and shows every icon.)
      // (Nor before the first fit: a file can open one drawing, then the one it was left on, before it's ever shown.)
      if (prev.sig === fitSignal && lastFit.current) lastFit.current = fitKey;
      setScale(s1);
      setPan({ x: ox + frameAt.x * prev.k - pad * s1, y: oy + frameAt.y * prev.k - pad * s1 });
      // Remember the newly opened icon's own spot, so it isn't mistaken for a move of that icon next time.
      view.current = { ...prev, id: frameAt.id, x: frameAt.x, y: frameAt.y };
      anchored.current = null;
      return;
    }
    if (prev.id === frameAt.id && (prev.x !== frameAt.x || prev.y !== frameAt.y)) {
      // The edited icon moved (undo, redo, align, tidy up…): it anchors the view, so the view follows it and
      // nothing jumps on screen. Moves made here on the canvas already moved the view and leave a note.
      const own = anchored.current;
      anchored.current = null;
      if (!own || own.x !== frameAt.x || own.y !== frameAt.y) {
        // A free layer hugging its drawing moves and resizes at once: its margin changes too, and is made up for.
        const dp = (prev.pad - pad) * scale;
        const dx = (frameAt.x - prev.x) * prev.k + dp;
        const dy = (frameAt.y - prev.y) * prev.k + dp;
        view.current = { ...prev, x: frameAt.x, y: frameAt.y, pad, pan: { x: pan.x + dx, y: pan.y + dy } };
        setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
        return;
      }
    }
    if (prev.id === frameAt.id && prev.pad !== pad && prev.pan === pan && prev.scale === scale) {
      // The icon's grid changed size from the panel (16, 24, 32…): the margin round it changes with it, so the
      // view makes up for it and the icon's top-left corner stays still on screen, like resizing a Figma frame.
      const dx = (prev.pad - pad) * scale;
      const next = { x: pan.x + dx, y: pan.y + dx };
      view.current = { ...prev, pad, pan: next, k: pxOnScreen };
      setPan(next);
      return;
    }
    view.current = { id: frameAt.id, x: frameAt.x, y: frameAt.y, pan, scale, pad, k: pxOnScreen, sig: fitSignal };
  }, [frameAt.id, frameAt.x, frameAt.y, size.w, pan, scale, pad, pxOnScreen, iconPx, vw, fitKey, fitSignal]);
  useEffect(() => {
    if (!size.w || lastFit.current === fitKey) return;
    lastFit.current = fitKey;
    fit();
  }, [fitKey, size.w, fit]);

  /**
   * The zoom and pan as of the last wheel event, ahead of what's drawn. A trackpad pinch sends many events between two
   * frames: each worked from the zoom last drawn but the newest pan, so the point under the pointer slid away (the
   * view drifted off the drawing while zooming). Each event now starts where the one before it left off, like Figma.
   */
  const liveView = useRef({ scale, pan });
  useLayoutEffect(() => {
    liveView.current = { scale, pan };
  }, [scale, pan]);

  /** Zooms to `next` keeping the point under (cx, cy) still. */
  const zoomTo = useCallback(
    (next: number, cx = size.w / 2, cy = size.h / 2) => {
      const { scale: s0, pan: p0 } = liveView.current;
      // 2% to 25600%, like Figma's limits.
      const clamped = Math.min(Math.max(next, 0.02 * (iconPx / vw)), 256 * (iconPx / vw));
      const moved = { x: cx - (cx - p0.x) * (clamped / s0), y: cy - (cy - p0.y) * (clamped / s0) };
      liveView.current = { scale: clamped, pan: moved };
      setPan(moved);
      setScale(clamped);
    },
    [size.w, size.h, iconPx, vw],
  );
  /** The next zoom level up or down: 100% doubled or halved, like Figma's ⌘+ and ⌘− (…50, 100, 200, 400%…). */
  const zoomStep = useCallback(
    (from: number, up: boolean) => {
      const one = iconPx / vw;
      const k = Math.log2(from / one);
      return one * 2 ** (up ? Math.floor(k + 1e-6) + 1 : Math.ceil(k - 1e-6) - 1);
    },
    [iconPx, vw],
  );

  // Wheel: scroll pans, ⌘/Ctrl + scroll (and trackpad pinch) zooms. Needs a non-passive listener.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // The box's place on the page, read once: reading it on every wheel event made the browser finish restyling a
    // huge file first, each event.
    let rect: DOMRect | null = null;
    const forget = () => (rect = null);
    window.addEventListener('resize', forget);
    window.addEventListener('scroll', forget, true);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        rect ??= el.getBoundingClientRect();
        zoomTo(liveView.current.scale * Math.exp((invertZoom ? e.deltaY : -e.deltaY) * 0.01), e.clientX - rect.left, e.clientY - rect.top);
      } else {
        const p0 = liveView.current.pan;
        // ⇧ + wheel scrolls sideways, whatever the mouse sends.
        const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
        const moved = { x: p0.x - dx, y: p0.y - dy };
        liveView.current = { ...liveView.current, pan: moved };
        setPan(moved);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', forget);
      window.removeEventListener('scroll', forget, true);
    };
  }, [zoomTo, size.w, size.h, invertZoom]);

  /** ⇧2, like Figma: zoom to what's selected (picked icons, shapes, or the icon), else fit everything. */
  const zoomToSelection = useCallback(() => {
    if (!size.w || !size.h) return;
    // Boxes in view units (screen = pan + u × scale), the same space the edited icon is drawn in.
    const toU = (x: number, y: number): [number, number] => [pad + ((x - frameAt.x) * vw) / iconPx, pad + ((y - frameAt.y) * vw) / iconPx];
    let box: [number, number, number, number] | null = null;
    if (picked.length) {
      const rs = [{ id: frameAt.id, x: frameAt.x, y: frameAt.y, w: iconPx, h: iconPx * (vh / vw) }, ...others].filter((f) => picked.includes(f.id));
      if (rs.length) {
        const [x1, y1] = toU(Math.min(...rs.map((f) => f.x)), Math.min(...rs.map((f) => f.y)));
        const [x2, y2] = toU(Math.max(...rs.map((f) => f.x + f.w)), Math.max(...rs.map((f) => f.y + f.h)));
        box = [x1, y1, x2, y2];
      }
    } else if (selection.ids.length) {
      const b = selectionBounds(doc, selection.ids);
      if (b) box = [pad + b[0] - vx, pad + b[1] - vy, pad + b[2] - vx, pad + b[3] - vy];
    } else if (selection.frame) box = [pad, pad, pad + vw, pad + vh];
    if (!box) return fit();
    const w = Math.max(box[2] - box[0], vw / 50);
    const h = Math.max(box[3] - box[1], vh / 50);
    const s1 = Math.min(Math.max(Math.min((size.w * 0.6) / w, (size.h * 0.6) / h), 0.05), 400);
    setScale(s1);
    setPan({ x: size.w / 2 - ((box[0] + box[2]) / 2) * s1, y: size.h / 2 - ((box[1] + box[3]) / 2) * s1 });
  }, [size.w, size.h, pad, frameAt, vw, vh, iconPx, picked, others, selection, doc, vx, vy, fit]);

  useEffect(() => {
    if (seenZoom.current === zoomSignal) return;
    seenZoom.current = zoomSignal;
    zoomToSelection();
  }, [zoomSignal, zoomToSelection]);

  // Hold Space to pan, like any design tool.
  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !typing(e.target)) {
        e.preventDefault();
        setSpace(true);
      }
      if ((e.metaKey || e.ctrlKey) && !typing(e.target)) {
        // Like Figma, ⌘+ and ⌘− step to the next zoom level; ⌘0 is 100%.
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          zoomTo(zoomStep(scale, true));
        } else if (e.key === '-') {
          e.preventDefault();
          zoomTo(zoomStep(scale, false));
        } else if (e.key === '0') {
          e.preventDefault();
          zoomTo(iconPx / vw);
        }
      } else if (e.shiftKey && !e.altKey && !typing(e.target)) {
        // Figma's zoom keys: ⇧0 100%, ⇧1 fit everything, ⇧2 the selection.
        if (e.code === 'Digit0') zoomTo(iconPx / vw);
        else if (e.code === 'Digit1') fit();
        else if (e.code === 'Digit2') zoomToSelection();
      }
    };
    const up = (e: KeyboardEvent) => e.code === 'Space' && setSpace(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [scale, zoomTo, zoomStep, fit, zoomToSelection, iconPx, vw]);

  /** Figma's Zoom tool, while Z is held: a click zooms in (⌥ out), a drag zooms to the box. */
  const [zKey, setZKey] = useState<'in' | 'out' | null>(null);
  const [zBox, setZBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const zFrom = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
    const key = (e: KeyboardEvent) => {
      if (e.code === 'KeyZ' && e.type === 'keyup') return setZKey(null);
      if (e.code === 'KeyZ' && !e.metaKey && !e.ctrlKey && !e.shiftKey && !typing(e.target)) setZKey(e.altKey ? 'out' : 'in');
      else if (e.key === 'Alt') setZKey((v) => v && (e.type === 'keydown' ? 'out' : 'in'));
    };
    const off = () => setZKey(null);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', off);
    };
  }, []);
  const zAt = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const zUp = (e: React.PointerEvent) => {
    const from = zFrom.current;
    zFrom.current = null;
    setZBox(null);
    if (!from) return;
    const { scale: s0, pan: p0 } = liveView.current;
    if (!zBox || zBox.w < 4 || zBox.h < 4) return zoomTo(e.altKey || zKey === 'out' ? s0 / 2 : s0 * 2, from.x, from.y);
    const s1 = Math.min(400, s0 * Math.min(size.w / zBox.w, size.h / zBox.h));
    const [cx, cy] = [(zBox.x + zBox.w / 2 - p0.x) / s0, (zBox.y + zBox.h / 2 - p0.y) / s0];
    setScale(s1);
    setPan({ x: size.w / 2 - cx * s1, y: size.h / 2 - cy * s1 });
  };

  // Dragging something on the canvas near the edge of the window scrolls it, like Figma.
  const dragAt = useRef<PointerEvent | null>(null);
  useEffect(() => {
    let raf = 0;
    let then = 0;
    const tick = (now: number) => {
      raf = 0;
      const box = boxRef.current?.getBoundingClientRect();
      const e = dragAt.current;
      if (!box || !e || !document.querySelector('svg.mvs-canvas-dragging')) return;
      // Up to 500 pixels a second at the very edge, on any screen.
      const step = 0.5 * Math.min(50, then ? now - then : 0);
      then = now;
      const pull = (at: number, lo: number, hi: number) => {
        const edge = 24;
        return step * (at < lo + edge ? Math.min(1, (lo + edge - at) / edge) : at > hi - edge ? -Math.min(1, (at - hi + edge) / edge) : 0);
      };
      const [dx, dy] = [pull(e.clientX, box.left, box.right), pull(e.clientY, box.top, box.bottom)];
      if (dx || dy) {
        const p0 = liveView.current.pan;
        const moved = { x: p0.x + dx, y: p0.y + dy };
        liveView.current = { ...liveView.current, pan: moved };
        setPan(moved);
      }
      raf = requestAnimationFrame(tick);
    };
    const move = (e: PointerEvent) => {
      if (ownMoves.has(e) || !e.buttons) return;
      dragAt.current = e;
      if (raf || !document.querySelector('svg.mvs-canvas-dragging')) return;
      then = 0;
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener('pointermove', move, true);
    return () => {
      window.removeEventListener('pointermove', move, true);
      cancelAnimationFrame(raf);
    };
  }, []);
  // The view moved during a drag (at the edge, or by the wheel): what's dragged follows the pointer over it.
  useEffect(() => {
    const svg = document.querySelector('svg.mvs-canvas-dragging');
    const e = dragAt.current;
    if (!svg || !e) return;
    svg.dispatchEvent(new Event('mvs-view'));
    const again = new PointerEvent('pointermove', {
      bubbles: true,
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      buttons: e.buttons,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      ctrlKey: e.ctrlKey,
    });
    ownMoves.add(again);
    svg.dispatchEvent(again);
  }, [pan, scale]);

  const panning = tool === 'hand' || space;
  // A free layer has no frame to pick or resize.
  const frameOn = !!selection.frame && !activeFree;

  const onDown = (e: React.PointerEvent) => {
    if (panning || e.button === 1) {
      e.preventDefault();
      panRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button === 0 && tool === 'select') {
      // Off the canvas drawing, a click deselects (the canvas picks frame/none itself).
      const onCanvas = (e.target as Element).closest('.mvs-canvas');
      // The picked artboard moves by a drag on its empty part, like Figma's frame (Shift still draws the drag-select box).
      if (frameOn && onCanvas && !e.shiftKey && !vectorTool && !picked.length) {
        const [ux, uy] = toIconPx(e.clientX, e.clientY);
        if (ux >= frameAt.x && ux <= frameAt.x + iconPx && uy >= frameAt.y && uy <= frameAt.y + iconPx * (vh / vw)) return beginFrameDrag(e, [frameAt.id]);
      }
      if (!e.shiftKey && !onCanvas) onSelect(EMPTY_SELECTION);
      if (!e.shiftKey && picked.length) onPick([]);
      const r = boxRef.current!.getBoundingClientRect();
      marqueeRef.current = {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
        keep: e.shiftKey ? selection.ids : [],
        // In point editing the box picks points of the shapes in edit, wherever it starts (Shift adds to the picked ones),
        // like Figma. Else it picks layers.
        editing: vectorTool ? selection.ids : [],
        keepPoints: vectorTool && e.shiftKey ? (selection.points ?? (selection.point ? [selection.point] : [])) : [],
        started: false,
        outside: !onCanvas && !(vectorTool && selection.ids.length),
        keepFrames: e.shiftKey ? picked : [],
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };
  const onMove = (e: React.PointerEvent) => {
    trackMeasure(e);
    const st = strokeRef.current;
    if (st?.kind === 'text') {
      const [a, b] = [st.pts[0], landed(toIconPx(e.clientX, e.clientY), e)];
      if (st.pts.length === 1 && Math.hypot(b[0] - a[0], b[1] - a[1]) * pxOnScreen < 4) return;
      st.pts = [a, [b[0], a[1]], b, [a[0], b[1]], a];
      setStrokeDraft(st.pts);
      return;
    }
    if (st) {
      st.pts.push(toIconPx(e.clientX, e.clientY) as Point);
      setStrokeDraft([...st.pts]);
      return;
    }
    const fd = freeRef.current;
    if (fd) {
      fd.b = toIconPx(e.clientX, e.clientY) as Point;
      fd.shift = e.shiftKey;
      fd.alt = e.altKey;
      fd.loose = e.metaKey || e.ctrlKey;
      const r = boxRef.current!.getBoundingClientRect();
      if (!fd.moved && Math.hypot(e.clientX - r.left - fd.sx, e.clientY - r.top - fd.sy) >= 5) fd.moved = true;
      if (fd.moved) setFreeDraft(freeEnds(fd));
      return;
    }
    const b = boardRef.current;
    if (b) {
      const [px, py] = toIconPx(e.clientX, e.clientY);
      // Space held: the whole box moves with the pointer, like Figma.
      if (b.space) {
        b.ax += px - b.px;
        b.ay += py - b.py;
      }
      b.px = px;
      b.py = py;
      b.shift = e.shiftKey;
      b.alt = e.altKey;
      const r = boxRef.current!.getBoundingClientRect();
      if (!b.moved && Math.hypot(e.clientX - r.left - b.sx, e.clientY - r.top - b.sy) >= 4) b.moved = true;
      if (b.moved) showBoard(b);
      return;
    }
    const p = panRef.current;
    if (p) setPan({ x: p.px + e.clientX - p.x, y: p.py + e.clientY - p.y });
    const m = marqueeRef.current;
    if (m) {
      const r = boxRef.current!.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (!m.started && Math.hypot(x - m.x, y - m.y) < 4) return;
      m.started = true;
      const box = { x: Math.min(m.x, x), y: Math.min(m.y, y), w: Math.abs(x - m.x), h: Math.abs(y - m.y) };
      setMarquee(box);
      // Started on empty canvas, like Figma: an artboard the box holds whole is picked; one it only crosses gives the
      // layers inside it that the box touches (the artboard itself when it touches none); free layers it touches
      // are picked as they are.
      if (m.outside) {
        const ox = pan.x + pad * scale;
        const oy = pan.y + pad * scale;
        const [X1, Y1] = [(box.x - ox) / pxOnScreen + frameAt.x, (box.y - oy) / pxOnScreen + frameAt.y];
        const [X2, Y2] = [(box.x + box.w - ox) / pxOnScreen + frameAt.x, (box.y + box.h - oy) / pxOnScreen + frameAt.y];
        const rects = frameRects();
        const touches = (f: { x: number; y: number; w: number; h: number }) => f.x <= X2 && f.x + f.w >= X1 && f.y <= Y2 && f.y + f.h >= Y1;
        const holds = (f: { x: number; y: number; w: number; h: number }) => f.x >= X1 && f.x + f.w <= X2 && f.y >= Y1 && f.y + f.h <= Y2;
        const isFree = (id: string) => (id === frameAt.id ? activeFree : !!others.find((o) => o.id === id)?.free);
        const whole = rects.filter((f) => (isFree(f.id) ? touches(f) : holds(f))).map((f) => f.id);
        const crossed = rects.filter((f) => !isFree(f.id) && touches(f) && !holds(f)).map((f) => f.id);
        const ids = [...m.keepFrames, ...whole.filter((id) => !m.keepFrames.includes(id))];
        if (ids.length > 1 || (ids.length === 1 && crossed.length)) {
          if (ids.join() !== picked.join()) onPick(ids);
          if (selection.ids.length || selection.frame) onSelect(EMPTY_SELECTION);
          return;
        }
        if (picked.length) onPick([]);
        if (ids.length === 1) {
          // One artboard held whole: it becomes the selected frame (opening it if it's another one). A free layer opens with its drawing picked.
          if (ids[0] !== frameAt.id) onActivate(ids[0]);
          else if (activeFree) onSelect({ ids: doc.shapes.map((n) => n.id), point: null });
          else if (!selection.frame || selection.ids.length) onSelect(FRAME_SELECTION);
          return;
        }
        if (crossed.length) {
          // Crossing an artboard: open it, then pick the layers inside it that the box touches.
          if (!crossed.includes(frameAt.id) || activeFree) return onActivate(crossed[0]);
          const toVb = (sx: number, sy: number) => [(sx - pan.x) / scale - pad + vx, (sy - pan.y) / scale - pad + vy];
          const [x1, y1] = toVb(box.x, box.y);
          const [x2, y2] = toVb(box.x + box.w, box.y + box.h);
          const hit = (e.metaKey || e.ctrlKey ? deepLayersIn : topLayersIn)(x1, y1, x2, y2);
          const next = hit.length ? { ids: hit, point: null } : FRAME_SELECTION;
          if (next.ids.join() !== selection.ids.join() || !!(next as Selection).frame !== !!selection.frame) onSelect(next);
          return;
        }
        if (selection.ids.length || selection.frame) onSelect(EMPTY_SELECTION);
        return;
      }
      // Drag-select, like Figma: every shape the box touches gets selected.
      const toVb = (sx: number, sy: number) => [(sx - pan.x) / scale - pad + vx, (sy - pan.y) / scale - pad + vy];
      const [x1, y1] = toVb(box.x, box.y);
      const [x2, y2] = toVb(box.x + box.w, box.y + box.h);
      // Point editing: the box picks points.
      const pool = m.editing;
      if (pool.length) {
        const boxed = pool.flatMap((id) =>
          doc.nodes[id]
            ? shapeHandles(doc.nodes[id])
                .filter((h) => h.kind === 'point' && h.at[0] >= x1 && h.at[0] <= x2 && h.at[1] >= y1 && h.at[1] <= y2)
                .map((h) => ({ id, key: h.key }))
            : [],
        );
        const points = [...m.keepPoints, ...boxed.filter((p) => !m.keepPoints.some((k) => k.id === p.id && k.key === p.key))];
        const owners = m.editing;
        {
          const sig = points.map((p) => `${p.id}:${p.key}`).join(',');
          const cur = (selection.points ?? (selection.point ? [selection.point] : [])).map((p) => `${p.id}:${p.key}`).join(',');
          if (sig !== cur || selection.ids.join() !== owners.join()) {
            onSelect({ ids: owners, point: points[0] ?? null, points: points.length > 1 ? points : undefined });
          }
          return;
        }
      }
      // Like Figma, the box picks the artboard's own layers it touches: a group comes whole. With ⌘ (Ctrl) held it
      // picks the single layers inside groups and instances instead.
      const hit = (e.metaKey || e.ctrlKey ? deepLayersIn : topLayersIn)(x1, y1, x2, y2);
      const ids = [...m.keep, ...hit.filter((id) => !m.keep.includes(id))];
      if (ids.length !== selection.ids.length || ids.some((id, i) => id !== selection.ids[i])) onSelect({ ids, point: null });
    }
  };
  /** The artboard's own layers (a group as one) that a box in its units touches, as their shapes; locked and hidden left out. */
  const topLayersIn = (x1: number, y1: number, x2: number, y2: number) =>
    (doc.root?.children ?? [])
      .map((id) => doc.nodes[id])
      .filter((n) => n && n.tag !== 'defs' && !isLocked(doc, n) && attr(n, 'visibility') !== 'hidden' && attr(n, 'data-mvs-made') === undefined)
      .flatMap((n) => {
        const ids = shapesWithin(doc, n).filter((id) => !isLocked(doc, doc.nodes[id]));
        const b = ids.length ? selectionBounds(doc, ids) : null;
        return b && b[0] <= x2 && b[2] >= x1 && b[1] <= y2 && b[3] >= y1 ? ids : [];
      });
  /** Every single layer a box touches, through groups and instances (⌘-drag); locked and hidden left out. */
  const deepLayersIn = (x1: number, y1: number, x2: number, y2: number) =>
    topLayersIn(x1, y1, x2, y2).filter((id) => {
      const n = doc.nodes[id];
      for (let p: number | null = id; p !== null; p = doc.nodes[p].parent) if (attr(doc.nodes[p], 'visibility') === 'hidden') return false;
      const b = n ? selectionBounds(doc, [id]) : null;
      return !!b && b[0] <= x2 && b[2] >= x1 && b[1] <= y2 && b[3] >= y1;
    });
  const onUp = (e: React.PointerEvent) => {
    const st = strokeRef.current;
    if (st) {
      strokeRef.current = null;
      setStrokeDraft(null);
      if (st.kind === 'text') {
        if (e.type === 'pointercancel') return;
        const r = boxRef.current!.getBoundingClientRect();
        const [x1, y1] = toIconPx(r.left, r.top);
        const [x2, y2] = toIconPx(r.right, r.bottom);
        const [a, , b] = st.pts;
        const box: Point | undefined = b && b[0] !== a[0] && b[1] !== a[1] ? [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])] : undefined;
        const at: Point = box ? [Math.min(a[0], b[0]), Math.min(a[1], b[1])] : a;
        onStartFree?.('text', at, { x: Math.floor(x1), y: Math.floor(y1), w: Math.ceil(x2 - x1), h: Math.ceil(y2 - y1) }, box);
        return;
      }
      if (e.type !== 'pointercancel' && st.pts.length > 1) onFreehandFree?.(st.kind, st.pts);
      return;
    }
    const fd = freeRef.current;
    if (fd) {
      freeRef.current = null;
      setFreeDraft(null);
      if (e.type !== 'pointercancel') {
        const [a, b] = freeEnds(fd);
        onDrawFree?.(fd.kind, a, fd.moved ? b : null);
      }
      return;
    }
    panRef.current = null;
    marqueeRef.current = null;
    setMarquee(null);
    const b = boardRef.current;
    if (!b) return;
    boardRef.current = null;
    setBoardDraft(null);
    setFrameGuides([]);
    if (!onAddArtboard || e.type === 'pointercancel') return;
    // A click adds a default-size artboard there; a drag, the box drawn (whole pixels, snapped), like Figma.
    if (!b.moved) return onAddArtboard({ x: Math.round(b.ax), y: Math.round(b.ay) });
    onAddArtboard(boardBox(b).box);
  };
  /** Icon pixels (the canvas's units, where artboards sit) under a point on screen. */
  const toIconPx = (clientX: number, clientY: number) => {
    const r = boxRef.current!.getBoundingClientRect();
    return [(clientX - r.left - pan.x - pad * scale) / pxOnScreen + frameAt.x, (clientY - r.top - pan.y - pad * scale) / pxOnScreen + frameAt.y];
  };
  /** Where a point drawn on the open canvas lands: a whole pixel, or anywhere with the pixel grid off or ⌘ (Ctrl) held. */
  const landed = (p: number[], e: { metaKey: boolean; ctrlKey: boolean }): Point => {
    const k = pixelSnap && !e.metaKey && !e.ctrlKey ? 1 : 100;
    return [Math.round(p[0] * k) / k, Math.round(p[1] * k) / k];
  };
  // Component sets, like Figma's: a place on the canvas with a box of its own, that can be picked, moved and sized.
  const spots = useMemo(
    () => setPlaces([...others, { id: frameAt.id, x: frameAt.x, y: frameAt.y, free: activeFree, source: doc.source }], setPick),
    [others, frameAt.id, frameAt.x, frameAt.y, activeFree, doc.source, setPick],
  );
  // Loose sets with an opacity or effects: the box and its variants are one picture (the open variant draws itself, in a hole cut for it).
  const pictures = useMemo(
    () =>
      spots
        .filter((s) => !s.home && asOne(s.look))
        .map((s) => {
          const mine = others.filter((f) => s.mains.some((m) => m.frame === f.id));
          const box = setArea(s);
          const whole = setPick?.key === s.key && !setPick.home;
          const open =
            activeFree && s.mains.some((m) => m.frame === frameAt.id)
              ? [{ id: frameAt.id, source: doc.source, x: frameAt.x, y: frameAt.y, w: iconPx, h: (iconPx * vh) / vw, free: true }]
              : [];
          const svg = canvasSvg(
            [...mine, ...open],
            [box[0], box[1], box[2] - box[0], box[3] - box[1]],
            undefined,
            'none',
            [s],
            whole ? undefined : open[0]?.id,
          );
          return {
            key: s.key,
            box,
            ids: new Set(mine.map((f) => f.id)),
            src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/currentColor/g, ink))}`,
          };
        }),
    [spots, others, ink, setPick, activeFree, frameAt.id, frameAt.x, frameAt.y, doc.source, iconPx, vh, vw],
  );
  const groupLook = useMemo(() => {
    const s = activeFree ? spots.find((x) => !x.home && asOne(x.look) && x.mains.some((m) => m.frame === frameAt.id)) : undefined;
    // (Picked whole, the open one is in the picture too.)
    if (s && setPick?.key === s.key && !setPick.home) return { opacity: 0, filter: null, effects: [] };
    return s && memberLook(s.look, [vx, vy, vx + vw, vy + vh]);
  }, [spots, setPick, activeFree, frameAt.id, vx, vy, vw, vh]);
  /** For the open drawing's smart guides: the sets it's in, and round a free layer the rest of the canvas, all in its units. */
  const [setsHere, around] = useMemo(() => {
    const k = vw / iconPx;
    const at = ([a, b, c, d]: readonly [number, number, number, number]): Rect => [
      vx + (a - frameAt.x) * k,
      vy + (b - frameAt.y) * k,
      vx + (c - frameAt.x) * k,
      vy + (d - frameAt.y) * k,
    ];
    const here = spots
      .filter((s) => s.home === (activeFree ? '' : frameAt.id))
      .map((s) => ({
        key: s.key,
        rect: at(s.page),
        page: at(turnedBounds(s.page, s.angle)),
        angle: s.angle,
        look: s.look,
        radius: radiusOf(s) * k,
        ids: s.mains.filter((m) => m.frame === frameAt.id).flatMap((m) => m.ids),
      }));
    return [here, activeFree ? others.map((f) => at([f.x, f.y, f.x + f.w, f.y + f.h])) : undefined] as const;
  }, [spots, others, activeFree, frameAt.id, frameAt.x, frameAt.y, vx, vy, vw, iconPx]);
  // Option held over another artboard or canvas layer: its box, for measuring to it (Figma's ⌥-hover).
  const [measureTo, setMeasureTo] = useState<[number, number, number, number] | null>(null);
  /** The same from a picked set: what's under the pointer, one of its own variants too, in canvas pixels. */
  const [setAim, setSetAim] = useState<Rect | null>(null);
  const lastMove = useRef<Point>([-1e6, -1e6]);
  const trackMeasure = (e: { altKey: boolean; clientX: number; clientY: number }) => {
    lastMove.current = [e.clientX, e.clientY];
    // (Its key-up can go missing, to another app or a shortcut: the pointer knows.)
    if (altDown !== e.altKey) setAltDown(e.altKey);
    if (!e.altKey) {
      if (setAim) setSetAim(null);
      return measureTo && setMeasureTo(null);
    }
    const [px, py] = toIconPx(e.clientX, e.clientY);
    const found = [...others].reverse().find((f) => px >= f.x && px <= f.x + f.w && py >= f.y && py <= f.y + f.h);
    const spot = setAt(spots, [px, py]);
    if (setPick) {
      const m = spot && [...spot.mains].reverse().find((x) => px >= x.page[0] && px <= x.page[2] && py >= x.page[1] && py <= x.page[3]);
      const own = spot?.key === setPick.key && spot.home === setPick.home;
      return setSetAim(
        m ? m.page : own ? null : found ? [found.x, found.y, found.x + found.w, found.y + found.h] : spot ? turnedBounds(spot.page, spot.angle) : null,
      );
    }
    // Nothing else there: a variant is measured to its set's sides, like to a frame it's in.
    const o = found ?? (spot && { x: spot.page[0], y: spot.page[1], w: spot.page[2] - spot.page[0], h: spot.page[3] - spot.page[1] });
    if (!o) return measureTo && setMeasureTo(null);
    const k = vw / iconPx;
    const box: [number, number, number, number] = [
      vx + (o.x - frameAt.x) * k,
      vy + (o.y - frameAt.y) * k,
      vx + (o.x + o.w - frameAt.x) * k,
      vy + (o.y + o.h - frameAt.y) * k,
    ];
    if (!measureTo || box.some((v, i) => Math.abs(v - measureTo[i]) > 1e-6)) setMeasureTo(box);
  };
  useEffect(() => {
    if (toCanvasRef) toCanvasRef.current = (x, y) => toIconPx(x, y) as Point;
  });
  // The Artboard tool's drag: where it began (icon pixels, and screen for the click test), the pointer, the keys.
  type BoardDrag = { ax: number; ay: number; px: number; py: number; sx: number; sy: number; moved: boolean; shift: boolean; alt: boolean; space: boolean };
  const boardRef = useRef<BoardDrag | null>(null);
  const [boardDraft, setBoardDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  /**
   * The box being drawn, like Figma's Frame tool: whole pixels; Shift makes it a square; ⌥ draws it out from the
   * start as its centre; the edges being dragged snap to other artboards' edges and centres (red guides).
   */
  const boardBox = (b: BoardDrag): { box: { x: number; y: number; w: number; h: number }; guides: FrameGuide[] } => {
    let dx = b.px - b.ax;
    let dy = b.py - b.ay;
    if (b.shift) {
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * m;
      dy = Math.sign(dy || 1) * m;
    }
    let [x1, x2] = b.alt ? [b.ax - Math.abs(dx), b.ax + Math.abs(dx)] : [Math.min(b.ax, b.ax + dx), Math.max(b.ax, b.ax + dx)];
    let [y1, y2] = b.alt ? [b.ay - Math.abs(dy), b.ay + Math.abs(dy)] : [Math.min(b.ay, b.ay + dy), Math.max(b.ay, b.ay + dy)];
    [x1, x2, y1, y2] = [x1, x2, y1, y2].map(Math.round);
    const guides: FrameGuide[] = [];
    if (!b.alt) {
      // Other artboards and the open artboard's shapes (each top layer's box, in canvas pixels), like Figma.
      const k = iconPx / vw;
      const shapes = (doc.root?.children ?? []).flatMap((id) => {
        const box = doc.nodes[id] && selectionBounds(doc, [id]);
        return box ? [{ x: frameAt.x + (box[0] - vx) * k, y: frameAt.y + (box[1] - vy) * k, w: (box[2] - box[0]) * k, h: (box[3] - box[1]) * k }] : [];
      });
      const rects = [...frameRects(), ...shapes];
      const tol = 6 / pxOnScreen;
      const near = (v: number, lines: number[]) =>
        lines.reduce<number | null>((best, l) => (Math.abs(l - v) <= tol && (best === null || Math.abs(l - v) < Math.abs(best - v)) ? l : best), null);
      const xs = rects.flatMap((f) => [f.x, f.x + f.w / 2, f.x + f.w]);
      const ys = rects.flatMap((f) => [f.y, f.y + f.h / 2, f.y + f.h]);
      const gx = near(dx >= 0 ? x2 : x1, xs);
      const gy = near(dy >= 0 ? y2 : y1, ys);
      if (gx !== null && !b.shift) [x1, x2] = dx >= 0 ? [x1, Math.max(x1 + 1, Math.round(gx))] : [Math.min(x2 - 1, Math.round(gx)), x2];
      if (gy !== null && !b.shift) [y1, y2] = dy >= 0 ? [y1, Math.max(y1 + 1, Math.round(gy))] : [Math.min(y2 - 1, Math.round(gy)), y2];
      const span = (axis: 'x' | 'y', at: number, lo: number, hi: number) => {
        const hits = rects.filter((f) =>
          (axis === 'x' ? [f.x, f.x + f.w / 2, f.x + f.w] : [f.y, f.y + f.h / 2, f.y + f.h]).some((v) => Math.abs(v - at) < 0.5),
        );
        if (!hits.length) return;
        guides.push({
          axis,
          at,
          from: Math.min(lo, ...hits.map((f) => (axis === 'x' ? f.y : f.x))),
          to: Math.max(hi, ...hits.map((f) => (axis === 'x' ? f.y + f.h : f.x + f.w))),
        });
      };
      if (gx !== null && !b.shift) span('x', dx >= 0 ? x2 : x1, y1, y2);
      if (gy !== null && !b.shift) span('y', dy >= 0 ? y2 : y1, x1, x2);
    }
    return { box: { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) }, guides };
  };
  const showBoard = (b: BoardDrag) => {
    const { box, guides } = boardBox(b);
    setBoardDraft(box);
    setFrameGuides(guides);
  };
  /** Where a shape drawn on the open canvas ends: Shift squares it (45° steps for a line), ⌥ draws from the centre. */
  const freeEnds = (fd: FreeDrag): [Point, Point] => {
    let [dx, dy] = [fd.b[0] - fd.a[0], fd.b[1] - fd.a[1]];
    if (fd.shift) {
      if (fd.kind === 'line') {
        const step = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(dx, dy);
        [dx, dy] = [Math.cos(step) * len, Math.sin(step) * len];
      } else {
        const m = Math.max(Math.abs(dx), Math.abs(dy));
        [dx, dy] = [Math.sign(dx || 1) * m, Math.sign(dy || 1) * m];
      }
    }
    const whole = pixelSnap && !fd.loose;
    const snap = (v: number) => (whole ? Math.round(v) : Math.round(v * 100) / 100);
    const a: Point = fd.alt ? [fd.a[0] - dx, fd.a[1] - dy] : fd.a;
    const from: Point = [snap(a[0]), snap(a[1])];
    const [w, h] = drawnReach(fd.kind, [snap(fd.a[0] + dx) - from[0], snap(fd.a[1] + dy) - from[1]], [dx, dy], whole ? 1 : 0.01);
    return [from, [from[0] + w, from[1] + h]];
  };
  // Background blurs and glass see what's round them on the canvas, like Figma's: everything drawn below them.
  const behind = useMemo(() => {
    const out = new Map<string, ReturnType<typeof behindPieces>>();
    const open = { id: frameAt.id, source: doc.source, x: frameAt.x, y: frameAt.y, w: iconPx, h: (iconPx * vh) / vw, free: activeFree };
    if (!seesBehind(open.source) && !others.some((o) => seesBehind(o.source))) return out;
    const boards = [...others.filter((o) => !o.free), ...(activeFree ? [] : [open])];
    const loose = [...others.filter((o) => o.free && !o.front), ...(activeFree ? [open] : []), ...others.filter((o) => o.free && o.front)];
    const all = [...boards, ...loose];
    const bg = canvasBg ?? (lightColour(themeInk) ? '#2b2c30' : '#f0f0f1');
    all.forEach((f, i) => {
      if (seesBehind(f.source))
        out.set(
          f.id,
          behindPieces(f, all.slice(0, i), bg, (src) => svgImage(src, ink)),
        );
    });
    return out;
  }, [frameAt.id, frameAt.x, frameAt.y, doc.source, iconPx, vw, vh, activeFree, others, canvasBg, themeInk, ink]);
  const openBehind = behind.get(frameAt.id);
  // The artboards the graphics card draws, all in one picture (GlBoards). One lying over an artboard the page draws, or
  // over marks the page puts on one (a mask, layout grids), is the page's too, so it still covers them.
  const refused = useSyncExternalStore(onBoards, givenUp, () => 0);
  const boards = useMemo(() => {
    const flat = others.filter((f) => !f.free);
    const own = (f: OtherFrame) => refused >= 0 && !behind.has(f.id) && !pictures.some((p) => p.ids.has(f.id)) && cardCanDraw(drawnSource(f));
    const page = new Set(flat.filter((f) => !own(f)).map((f) => f.id));
    for (let more = true; more;) {
      more = false;
      const marked = (f: OtherFrame) => page.has(f.id) || !!lookOf(f).mask || (showLayout && !!lookOf(f).grids);
      for (const i of boardsOver(flat, (low) => marked(flat[low])))
        if (!page.has(flat[i].id)) {
          page.add(flat[i].id);
          more = true;
        }
    }
    return flat
      .filter((f) => !page.has(f.id))
      .map((f): Board => {
        const { bg, fill } = lookOf(f);
        const under = [bg, fill].filter((c) => c !== undefined);
        return { id: f.id, source: drawnSource(f), ink, x: f.x, y: f.y, w: f.w, h: f.h, under, grid: showGrid ? Math.max(1, Math.ceil(f.w / 128)) : 0 };
      });
  }, [others, behind, pictures, ink, showLayout, showGrid, refused]);
  const onCard = useMemo(() => new Set(boards.map((b) => b.id)), [boards]);
  const drawnDoc = useMemo(() => (openBehind ? { ...doc, behind: openBehind as never } : doc), [doc, openBehind]);
  const openLoose = useMemo(
    () => (activeFree ? { id: frameAt.id, x: frameAt.x, y: frameAt.y, w: iconPx, source: doc.source } : null),
    [activeFree, frameAt.id, frameAt.x, frameAt.y, iconPx, doc.source],
  );
  /** The unopened layer or artboard under a point, the top one first, and what a press there picks in it. */
  const otherAt = (x: number, y: number, only?: (f: (typeof others)[number]) => boolean) => {
    for (const el of document.elementsFromPoint(x, y)) {
      const f = el.matches('.mvs-frame-other') ? others.find((o) => o.id === (el as HTMLElement).dataset.frame) : undefined;
      if (!f || (only && !only(f))) continue;
      const hit = layerAt(f.source, el.getBoundingClientRect(), x, y);
      if (hit || !f.free) return { f, hit };
    }
    return null;
  };
  /** Once what was pressed is open, the same press goes on in it. `click`: also when it was let go by then. */
  const goOnInside = (press: PointerEvent, click = false) => {
    let up: PointerEvent | null = null;
    window.addEventListener('pointerup', (ev) => (up = ev), { once: true, capture: true });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (up && !click) return;
        const svg = boxRef.current?.querySelector('svg.mvs-canvas');
        svg?.dispatchEvent(new PointerEvent('pointerdown', press));
        if (up) for (const type of ['pointermove', 'pointerup']) svg?.dispatchEvent(new PointerEvent(type, up));
      }),
    );
  };
  /**
   * A press on a loose layer's box, beside its drawing: it goes to whatever is really drawn there, the top one first.
   * (Handing it to just the next box down sent it back and forth between two overlapping boxes, and nothing was picked.)
   */
  const pressBelow = (e: React.PointerEvent, from: Element) => {
    const stack = document.elementsFromPoint(e.clientX, e.clientY);
    const drawing = DRAW_TOOLS.includes(tool);
    for (const el of stack.slice(stack.findIndex((s) => from.contains(s)) + 1)) {
      if (from.contains(el)) continue;
      const other = el.closest<HTMLElement>('.mvs-frame-other');
      if (other) {
        const f = others.find((o) => o.id === other.dataset.frame);
        if (!f || (f.free && (drawing || !layerAt(f.source, other.getBoundingClientRect(), e.clientX, e.clientY)))) continue;
      } else if (activeFree && !drawing) {
        const svg = el.closest('svg.mvs-canvas') as (SVGSVGElement & { mvsShapeAt?: (x: number, y: number) => number | null }) | null;
        // (Its handles and its box, for dragging it, still take the press.)
        if (svg && el === svg && (svg.mvsShapeAt?.(e.clientX, e.clientY) ?? null) === null) continue;
      }
      el.dispatchEvent(new PointerEvent('pointerdown', e.nativeEvent));
      return;
    }
  };
  /** A right-click on something that isn't open picks it first, like Figma, so its own menu shows. */
  const onMenuCapture = (e: React.MouseEvent) => {
    if (tool !== 'select' || vectorTool || (e.target as Element).closest('.mvs-toolbar, input, textarea')) return;
    const svg = boxRef.current?.querySelector('svg.mvs-canvas') as (SVGSVGElement & { mvsShapeAt?: (x: number, y: number) => number | null }) | null;
    const mine = !!(e.target as Element).closest('[data-shape-id]') || (svg?.mvsShapeAt?.(e.clientX, e.clientY) ?? null) !== null;
    const at = toIconPx(e.clientX, e.clientY);
    const onOpen = !activeFree && at[0] >= frameAt.x && at[0] <= frameAt.x + iconPx && at[1] >= frameAt.y && at[1] <= frameAt.y + iconPx * (vh / vw);
    const over = otherAt(e.clientX, e.clientY, (f) => (mine ? !!f.front : f.free || !onOpen));
    if (!over) {
      // A right-click on empty canvas: nothing's picked, so the menu is the canvas's, like Figma.
      const onEmpty = !mine && (e.target as Element).matches('.mvs-canvas, .mvs-viewport, .mvs-grid, .mvs-frame-other, .mvs-stage');
      // Inside the open artboard it's the artboard's menu (picked, as a left click would); outside, nothing's picked.
      if (onEmpty) onSelect(onOpen ? FRAME_SELECTION : { ids: [], point: null });
      return;
    }
    if (picked.includes(over.f.id)) return;
    // Opening it redraws the element under the pointer, so the click can't go on to the studio's own handler.
    e.preventDefault();
    e.stopPropagation();
    onActivate(over.f.id);
    if (over.hit) onSelect({ ids: over.hit, point: null });
    onMenu(e.clientX, e.clientY);
  };
  /** A component's or a set's name being typed over, on the canvas. */
  const [nameEdit, setNameEdit] = useState<{ kind: 'set' | 'main'; key: string; value: string; x: number; y: number; w: number } | null>(null);
  const editName = (kind: 'set' | 'main', key: string, value: string, el: Element) => {
    const [r, box] = [el.getBoundingClientRect(), boxRef.current!.getBoundingClientRect()];
    setNameEdit({ kind, key, value, x: r.left - box.left, y: r.top - box.top + r.height / 2, w: r.width });
  };
  /** Drags a picked set, its box and its variants together. `click`: it was only a click. */
  const dragSet = (e: React.PointerEvent, s: SetPlace, click?: () => void) => {
    if (!s.home) return beginFrameDrag(e, [...new Set(s.mains.map((m) => m.frame))], (moved) => !moved && click?.());
    // In an artboard: its variants' shapes move, on whole pixels.
    const [sx, sy] = [e.clientX, e.clientY];
    const ids = s.mains.flatMap((m) => m.ids);
    const u = (s.page[2] - s.page[0]) / (s.rect[2] - s.rect[0]);
    let base: string | null = null;
    const move = (ev: PointerEvent) => {
      if (base === null) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        base = onBeginEdit();
      }
      let [dx, dy] = [Math.round((ev.clientX - sx) / pxOnScreen), Math.round((ev.clientY - sy) / pxOnScreen)];
      if (ev.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const next = translateNodes(base, ids, dx / u, dy / u);
      // (Its box comes along, for a look drawn with it.)
      onLive(
        s.look
          ? setSetBox([{ id: s.home, x: 0, y: 0, source: next }], s.key, s.home, [
              s.rect[0] + dx / u,
              s.rect[1] + dy / u,
              s.rect[2] + dx / u,
              s.rect[3] + dy / u,
            ])[0].source
          : next,
      );
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (base === null) click?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  /** Drags an edge or a corner of the picked set's box: only the box changes. */
  const sizeBox = (e: React.PointerEvent, s: SetPlace, ex: number, ey: number) => {
    e.stopPropagation();
    e.preventDefault();
    const [sx, sy] = [e.clientX, e.clientY];
    let step: 'first' | 'more' = 'first';
    const around = others.filter((f) => !s.mains.some((m) => m.frame === f.id));
    const [xs, ys] = s.angle ? [[], []] : [around.flatMap((f) => [f.x, f.x + f.w / 2, f.x + f.w]), around.flatMap((f) => [f.y, f.y + f.h / 2, f.y + f.h])];
    /** Onto the nearest line within 6 screen pixels (⌘ or Control: not), else onto a whole pixel. */
    const pull = (v: number, lines: number[], ev: PointerEvent) => {
      const near = ev.metaKey || ev.ctrlKey ? [] : lines.filter((l) => Math.abs(l - v) <= 6 / pxOnScreen);
      return near.length ? near.reduce((best, l) => (Math.abs(l - v) < Math.abs(best - v) ? l : best)) : Math.round(v);
    };
    const move = (ev: PointerEvent) => {
      if (step === 'first' && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      const r: Rect = [...s.page];
      // (A turned set is sized along its own sides, and lines up with nothing.)
      const [dx, dy] = turnPoint([(ev.clientX - sx) / pxOnScreen, (ev.clientY - sy) / pxOnScreen], -s.angle, [0, 0]);
      if (ex) r[ex < 0 ? 0 : 2] = pull(r[ex < 0 ? 0 : 2] + dx, xs, ev);
      if (ey) r[ey < 0 ? 1 : 3] = pull(r[ey < 0 ? 1 : 3] + dy, ys, ev);
      if (s.angle) {
        // (Its size in whole pixels.)
        if (ex) r[ex < 0 ? 0 : 2] = ex < 0 ? r[2] - Math.round(s.page[2] - s.page[0] - dx) : r[0] + Math.round(s.page[2] - s.page[0] + dx);
        if (ey) r[ey < 0 ? 1 : 3] = ey < 0 ? r[3] - Math.round(s.page[3] - s.page[1] - dy) : r[1] + Math.round(s.page[3] - s.page[1] + dy);
      }
      if (r[2] - r[0] < 1 || r[3] - r[1] < 1) return;
      setFrameGuides([
        ...(ex && xs.includes(r[ex < 0 ? 0 : 2]) ? frameGuidesAt('x', r[ex < 0 ? 0 : 2], [r[1], r[3]]) : []),
        ...(ey && ys.includes(r[ey < 0 ? 1 : 3]) ? frameGuidesAt('y', r[ey < 0 ? 1 : 3], [r[0], r[2]]) : []),
      ]);
      onSizeSet?.(s.key, s.home, s.angle ? keepTurn(s, r) : s.fromPage(r), step);
      step = 'more';
    };
    const up = () => {
      setFrameGuides([]);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const setPicture = useCallback(
    (p: (typeof pictures)[number], behind: boolean) => (
      // eslint-disable-next-line @next/next/no-img-element -- an inline SVG preview, not a photo
      <img
        key={`set ${p.key}`}
        className={`mvs-set-picture${behind ? ' is-behind' : ''}`}
        src={p.src}
        style={onPage(p.box[0], p.box[1], p.box[2] - p.box[0], p.box[3] - p.box[1])}
        alt=""
        draggable={false}
      />
    ),
    [],
  );
  /** Turns the picked set by a corner, round its middle (Shift: 15 degrees at a time), like Figma's. */
  const [turning, setTurning] = useState<number | null>(null);
  const turnBox = (e: React.PointerEvent, s: SetPlace) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const c = middle(s.page);
    const angleAt = (ev: { clientX: number; clientY: number }) => {
      const p = toIconPx(ev.clientX, ev.clientY);
      return (Math.atan2(p[1] - c[1], p[0] - c[0]) * 180) / Math.PI;
    };
    const from = angleAt(e);
    const [sx, sy] = [e.clientX, e.clientY];
    let step: 'first' | 'more' = 'first';
    const move = (ev: PointerEvent) => {
      if (step === 'first' && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      const by = angleAt(ev) - from;
      const to = ev.shiftKey ? Math.round((s.angle + by) / 15) * 15 : Math.round(s.angle + by);
      onTurnSet?.(s.key, s.home, to - s.angle, step);
      setTurning(((((to + 180) % 360) + 360) % 360) - 180);
      step = 'more';
    };
    const up = () => {
      setTurning(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  /** A press in a set's box, like Figma's: a picked set is dragged (a click picks the variant there), and a click where there's nothing picks the set. */
  const pressSet = (e: React.PointerEvent): boolean => {
    const target = e.target as Element;
    if (e.button !== 0 || panning || tool !== 'select' || vectorTool || !spots.length || e.shiftKey || e.metaKey || e.ctrlKey) return false;
    if (target.closest('.mvs-comp-marks, .mvs-comp-label, .mvs-frame-label, .mvs-toolbar, .mvs-ruler, .mvs-tbox, input, textarea')) return false;
    const p = toIconPx(e.clientX, e.clientY) as Point;
    const s = setAt(spots, p);
    if (!s) return false;
    const main = [...s.mains].reverse().find((m) => p[0] >= m.page[0] && p[0] <= m.page[2] && p[1] >= m.page[1] && p[1] <= m.page[3]);
    if (setPick?.key === s.key && setPick.home === s.home) {
      e.stopPropagation();
      e.preventDefault();
      dragSet(e, s, () => {
        if (!main) return;
        onActivate(main.frame);
        onSelect({ ids: main.ids, point: null });
      });
      return true;
    }
    const svg = boxRef.current?.querySelector('svg.mvs-canvas') as (SVGSVGElement & { mvsShapeAt?: (x: number, y: number) => number | null }) | null;
    if (main || target.closest('[data-shape-id]') || (svg?.mvsShapeAt?.(e.clientX, e.clientY) ?? null) !== null || otherAt(e.clientX, e.clientY)?.hit)
      return false;
    const [sx, sy] = [e.clientX, e.clientY];
    window.addEventListener('pointerup', (up) => Math.hypot(up.clientX - sx, up.clientY - sy) < 3 && setTimeout(() => onPickSet?.(s.key, s.home), 0), {
      once: true,
      capture: true,
    });
    return false;
  };
  const onDownCapture = (e: React.PointerEvent) => {
    if (pressSet(e)) return;
    // Pen, curve, text and the freehand brushes out on the open canvas (past the open drawing and every artboard):
    // they make a free layer there, like Figma's top-level vectors and text.
    const target = e.target as Element;
    // The open free layer, picked together with others: it acts like the rest of them (Shift takes it out, a drag moves
    // them all, a click picks just it).
    if (e.button === 0 && !panning && tool === 'select' && activeFree && picked.includes(frameAt.id)) {
      const svg = target.closest('.mvs-canvas') as (SVGSVGElement & { mvsShapeAt?: (x: number, y: number) => number | null }) | null;
      if (svg && (target.closest('[data-shape-id]') || (svg.mvsShapeAt?.(e.clientX, e.clientY) ?? null) !== null)) {
        e.stopPropagation();
        if (e.shiftKey) return onPickToggle(frameAt.id);
        return beginFrameDrag(e, picked, (moved) => !moved && onActivate(frameAt.id));
      }
    }
    // A free layer drawn over the open one (or over the open artboard) gets the press where it shows, like Figma. While
    // the open one's layers are picked, a drag still moves those, and only a click goes to the one on top (or, in a gap
    // of what's picked, to what shows through it).
    if (e.button === 0 && !panning && tool === 'select' && !vectorTool && target.matches('.mvs-canvas, .mvs-sel-area')) {
      const svg = target.closest('svg.mvs-canvas') as (SVGSVGElement & { mvsShapeAt?: (x: number, y: number) => number | null }) | null;
      const deep = e.metaKey || e.ctrlKey;
      const gap = activeFree && target.matches('.mvs-sel-area') && (svg?.mvsShapeAt?.(e.clientX, e.clientY) ?? null) === null;
      const [sx, sy] = [e.clientX, e.clientY];
      let top: { el: Element; id: string; hit: number[] | null } | null = null;
      for (const el of document.elementsFromPoint(sx, sy)) {
        const f = el.matches('.mvs-frame-other') ? others.find((o) => o.id === (el as HTMLElement).dataset.frame) : undefined;
        if (!f || !(f.front || gap)) continue;
        const hit = layerAt(f.source, el.getBoundingClientRect(), sx, sy, deep);
        if (!hit && f.free) continue;
        top = { el, id: f.id, hit };
        break;
      }
      if (top && !selection.ids.length) {
        e.stopPropagation();
        top.el.dispatchEvent(new PointerEvent('pointerdown', e.nativeEvent));
        return;
      }
      if (top && !e.shiftKey) {
        const { id, hit } = top;
        window.addEventListener(
          'pointerup',
          (up) => {
            if (Math.hypot(up.clientX - sx, up.clientY - sy) >= 3) return;
            setTimeout(() => {
              onActivate(id);
              if (hit) onSelect({ ids: hit, layer: deep ? hit[0] : undefined, point: null });
            });
          },
          { once: true, capture: true },
        );
      }
    }
    // The open free layer is only its drawing too: a press beside it, inside its box, reaches the layer underneath.
    if (e.button === 0 && !panning && tool === 'select' && !vectorTool && activeFree && target.matches('.mvs-canvas')) {
      const svg = target as SVGSVGElement & { mvsShapeAt?: (x: number, y: number) => number | null };
      if ((svg.mvsShapeAt?.(e.clientX, e.clientY) ?? null) === null) {
        const below = document.elementsFromPoint(e.clientX, e.clientY).find((el) => {
          const f = el.matches('.mvs-frame-other') ? others.find((o) => o.id === (el as HTMLElement).dataset.frame) : undefined;
          return !!f && (!f.free || layerAt(f.source, el.getBoundingClientRect(), e.clientX, e.clientY) !== null);
        });
        if (below) {
          e.stopPropagation();
          below.dispatchEvent(new PointerEvent('pointerdown', e.nativeEvent));
          return;
        }
      }
    }
    const at = toIconPx(e.clientX, e.clientY) as Point;
    const inside = (f: { x: number; y: number; w: number; h: number }) => at[0] >= f.x && at[0] <= f.x + f.w && at[1] >= f.y && at[1] <= f.y + f.h;
    // The open drawing's margin (past its artboard's edge) counts as open canvas for text and the brushes, as in Figma.
    const margin =
      (tool === 'text' || tool === 'pencil' || tool === 'brush' || tool === 'blob') &&
      !activeFree &&
      !emptyBoard &&
      target.closest('.mvs-canvas') !== null &&
      !inside({ x: frameAt.x, y: frameAt.y, w: iconPx, h: iconPx * (vh / vw) });
    const open = margin || target.closest('.mvs-canvas, .mvs-toolbar, .mvs-oov, .mvs-ruler, .mvs-frame-name, .mvs-other') === null;
    if (e.button === 0 && !panning && open && (onFreehandFree || onStartFree)) {
      const onBoard = others.filter((f) => !f.free).some(inside);
      if (!onBoard && onFreehandFree && (tool === 'pencil' || tool === 'brush' || tool === 'blob')) {
        e.stopPropagation();
        e.preventDefault();
        strokeRef.current = { kind: tool, pts: [at] };
        setStrokeDraft([at]);
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      if (!onBoard && onStartFree && (tool === 'pen' || tool === 'curve' || tool === 'text')) {
        e.stopPropagation();
        e.preventDefault();
        const r = boxRef.current!.getBoundingClientRect();
        const [x1, y1] = toIconPx(r.left, r.top);
        const [x2, y2] = toIconPx(r.right, r.bottom);
        if (tool === 'text') {
          // Let go: a click starts text there; a drag draws the box its words wrap in, like Figma.
          strokeRef.current = { kind: 'text', pts: [landed(at, e)] };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
        // Its first point on a whole pixel, like the ones after it.
        onStartFree(tool, landed(at, e), {
          x: Math.floor(x1),
          y: Math.floor(y1),
          w: Math.ceil(x2 - x1),
          h: Math.ceil(y2 - y1),
        });
        return;
      }
    }
    // A drawing tool outside every artboard: the shape becomes a free layer on the canvas, like Figma's.
    if (onDrawFree && DRAW_TOOLS.includes(tool) && e.button === 0 && !panning && !(e.target as Element).closest('.mvs-toolbar, .mvs-oov, .mvs-ruler')) {
      const at = toIconPx(e.clientX, e.clientY) as Point;
      const boards = [
        ...(activeFree || emptyBoard ? [] : [{ x: frameAt.x, y: frameAt.y, w: iconPx, h: iconPx * (vh / vw) }]),
        ...others.filter((f) => !f.free),
      ];
      if (!boards.some((f) => at[0] >= f.x && at[0] <= f.x + f.w && at[1] >= f.y && at[1] <= f.y + f.h)) {
        e.stopPropagation();
        e.preventDefault();
        const r = boxRef.current!.getBoundingClientRect();
        freeRef.current = {
          kind: tool as DrawKind,
          a: at,
          b: at,
          sx: e.clientX - r.left,
          sy: e.clientY - r.top,
          moved: false,
          shift: e.shiftKey,
          alt: e.altKey,
          loose: e.metaKey || e.ctrlKey,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (tool !== 'artboard' || e.button !== 0 || panning || !onAddArtboard) return;
    if ((e.target as Element).closest('.mvs-toolbar, .mvs-oov, .mvs-ruler')) return;
    e.stopPropagation();
    e.preventDefault();
    const r = boxRef.current!.getBoundingClientRect();
    const [px, py] = toIconPx(e.clientX, e.clientY);
    boardRef.current = { ax: px, ay: py, px, py, sx: e.clientX - r.left, sy: e.clientY - r.top, moved: false, shift: e.shiftKey, alt: e.altKey, space: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const drawingBoard = !!boardDraft;
  // A shape being drawn on the open canvas (outside every artboard).
  /** `loose`: ⌘ (Ctrl) held, so it lands anywhere, not on whole pixels. */
  type FreeDrag = { kind: DrawKind; a: Point; b: Point; sx: number; sy: number; moved: boolean; shift: boolean; alt: boolean; loose: boolean };
  const freeRef = useRef<FreeDrag | null>(null);
  const [freeDraft, setFreeDraft] = useState<[Point, Point] | null>(null);
  /** A freehand stroke on the open canvas, while it's drawn (canvas pixels). */
  const strokeRef = useRef<{ kind: 'pencil' | 'brush' | 'blob' | 'text'; pts: Point[] } | null>(null);
  const [strokeDraft, setStrokeDraft] = useState<Point[] | null>(null);
  useEffect(() => {
    if (!drawingBoard) return;
    // While drawing: Shift / ⌥ reshape the box at once, Space moves it, Esc cancels it, like Figma.
    const key = (e: KeyboardEvent) => {
      const b = boardRef.current;
      if (!b) return;
      if (e.key === 'Escape' && e.type === 'keydown') {
        e.stopPropagation();
        boardRef.current = null;
        setBoardDraft(null);
        setFrameGuides([]);
        return;
      }
      if (e.code === 'Space') b.space = e.type === 'keydown';
      else if (e.key === 'Shift' || e.key === 'Alt') {
        b.shift = e.shiftKey;
        b.alt = e.altKey;
        showBoard(b);
      }
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', key, true);
    };
  });

  // Frame resize, like a Figma frame: drag an edge or a corner to change the width and height on their own
  // (Shift keeps the proportions). The drawing and the zoom stay put, the opposite edge stays put, and sizes
  // snap to whole pixels and to other icons' edges and centres (red guides).
  const resizeRef = useRef<{
    dx: number;
    dy: number;
    sx: number;
    sy: number;
    s0: number;
    pan0: { x: number; y: number };
    base: string;
    /** Grid size, pad and pixels per grid unit when the drag began. */
    w0: number;
    h0: number;
    pad0: number;
    u: number;
    /** Where the frame sat (icon pixels) when the drag began; a top or left edge moves it. */
    x0: number;
    y0: number;
    key: string;
  } | null>(null);
  const [resizing, setResizing] = useState(false);
  const [frameGaps, setFrameGaps] = useState<GapMark[]>([]);
  // Hold ⌥ with an icon selected and point at another icon: the gaps between them, like Figma's measuring.
  const [hoverFrame, setHoverFrame] = useState<string | null>(null);
  const rowHover = useSyncExternalStore(subscribeLayerHover, layerHover, noLayerHover);
  useHoverGuard(
    hoverFrame !== null,
    (t) => t.closest('.mvs-frame-other')?.getAttribute('data-frame') === hoverFrame,
    () => setHoverFrame(null),
  );
  const [altDown, setAltDown] = useState(false);
  /** ⌥ pressed or let go with the pointer still: the distances show (or go) right there. */
  const aim = useEffectEvent((altKey: boolean) => trackMeasure({ altKey, clientX: lastMove.current[0], clientY: lastMove.current[1] }));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      setAltDown(e.altKey);
      if (e.key === 'Alt') aim(e.altKey);
    };
    const off = () => setAltDown(false);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', off);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', off);
    };
  }, []);
  /** Double-clicking another icon's name opens it and starts renaming it. */
  const [renameNext, setRenameNext] = useState(false);
  /** A red guide along `at` (on `axis`) for every other icon whose edge or centre sits on it, spanning them and `span`. */
  const frameGuidesAt = (axis: 'x' | 'y', at: number, span: [number, number]): FrameGuide[] => {
    const hits = others.filter((f) => {
      const [p, z] = axis === 'x' ? [f.x, f.w] : [f.y, f.h];
      return [p, p + z / 2, p + z].some((v) => Math.abs(v - at) < 0.01);
    });
    if (!hits.length) return [];
    const lo = Math.min(span[0], ...hits.map((f) => (axis === 'x' ? f.y : f.x)));
    const hi = Math.max(span[1], ...hits.map((f) => (axis === 'x' ? f.y + f.h : f.x + f.w)));
    return [{ axis, at, from: lo, to: hi }];
  };
  const onResizeDown = (e: React.PointerEvent, dx: number, dy: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    resizeRef.current = {
      dx,
      dy,
      sx: e.clientX,
      sy: e.clientY,
      s0: scale,
      pan0: pan,
      base: onBeginEdit(),
      w0: vw,
      h0: vh,
      pad0: pad,
      u: iconPx / vw,
      x0: frameAt.x,
      y0: frameAt.y,
      key: '',
    };
    setResizing(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onResizeMove = (e: React.PointerEvent) => {
    const r = resizeRef.current;
    if (!r) return;
    // New size in icon pixels, from how far the pointer moved.
    const W0 = r.w0 * r.u;
    const H0 = r.h0 * r.u;
    // ⌥ resizes from the middle, both sides at once; ⌘ doesn't snap (like Figma).
    const both = e.altKey ? 2 : 1;
    const loose = e.shiftKey || e.altKey || e.metaKey || e.ctrlKey;
    let W = W0 + (both * r.dx * (e.clientX - r.sx) * r.u) / r.s0;
    let H = H0 + (both * r.dy * (e.clientY - r.sy) * r.u) / r.s0;
    if (e.shiftKey) {
      // Shift keeps the proportions: a corner follows the bigger change, an edge carries the other side along.
      const k = r.dx && r.dy ? Math.max(W / W0, H / H0) : r.dx ? W / W0 : H / H0;
      W = W0 * k;
      H = H0 * k;
    }
    W = Math.max(1, Math.round(W));
    H = Math.max(1, Math.round(H));
    // Smart guides: a moving edge snaps to other icons' edges and centres.
    const tol = 6 / pxOnScreen;
    const snap = (moving: number, fixed: number, dir: number, lines: number[]) => {
      let best: number | null = null;
      for (const l of lines) {
        const size = dir > 0 ? l - fixed : fixed - l;
        if (size >= 1 && Math.abs(l - moving) <= tol && (best === null || Math.abs(l - moving) < Math.abs(best - moving))) best = l;
      }
      return best;
    };
    const xs = others.flatMap((f) => [f.x, f.x + f.w / 2, f.x + f.w]);
    const ys = others.flatMap((f) => [f.y, f.y + f.h / 2, f.y + f.h]);
    let gx: number | null = null;
    let gy: number | null = null;
    if (r.dx && !loose) {
      const fixed = r.dx > 0 ? r.x0 : r.x0 + W0;
      gx = snap(r.dx > 0 ? fixed + W : fixed - W, fixed, r.dx, xs);
      if (gx !== null) W = Math.round(Math.abs(gx - fixed));
    }
    if (r.dy && !loose) {
      const fixed = r.dy > 0 ? r.y0 : r.y0 + H0;
      gy = snap(r.dy > 0 ? fixed + H : fixed - H, fixed, r.dy, ys);
      if (gy !== null) H = Math.round(Math.abs(gy - fixed));
    }
    const fx = e.altKey ? r.x0 + Math.round((W0 - W) / 2) : r.dx < 0 ? r.x0 + W0 - W : r.x0;
    const fy = e.altKey ? r.y0 + Math.round((H0 - H) / 2) : r.dy < 0 ? r.y0 + H0 - H : r.y0;
    setFrameGuides([...(gx !== null ? frameGuidesAt('x', gx, [fy, fy + H]) : []), ...(gy !== null ? frameGuidesAt('y', gy, [fx, fx + W]) : [])]);
    const key = `${W}x${H}${e.altKey ? 'm' : ''}`;
    if (key === r.key) return;
    r.key = key;
    // Into grid units; the left/top edge moving out shifts the drawing inside so it stays put on the canvas.
    const w = W / r.u;
    const h = H / r.u;
    const left = (r.x0 - fx) / r.u;
    const top = (r.y0 - fy) / r.u;
    const pad1 = Math.max(w, h) * PAD_FRAC;
    setPan({
      x: r.pan0.x + r.pad0 * r.s0 - (left + pad1) * r.s0,
      y: r.pan0.y + r.pad0 * r.s0 - (top + pad1) * r.s0,
    });
    if (r.dx < 0 || r.dy < 0 || fx !== frameAt.x || fy !== frameAt.y) {
      anchored.current = { x: fx, y: fy };
      onMoveFrame(frameAt.id, fx, fy);
    }
    onLive(resizeArtboard(r.base, left, top, w, h));
  };
  const onResizeUp = () => {
    resizeRef.current = null;
    setResizing(false);
    setFrameGuides([]);
  };

  // Every icon's box in icon pixels (the edited one included), for the drag-box.
  const frameRects = () => [{ id: frameAt.id, x: frameAt.x, y: frameAt.y, w: iconPx, h: iconPx * (vh / vw) }, ...others];

  // Rulers: where canvas pixel 0 sits on screen, and the selection's span to mark on them (in canvas pixels).
  const rulerOrigin = { x: pan.x + pad * scale - frameAt.x * pxOnScreen, y: pan.y + pad * scale - frameAt.y * pxOnScreen };
  // Ruler guides: icon units ↔ screen px inside the viewport.
  const guideToScreen = (axis: 'x' | 'y', v: number) =>
    axis === 'x' ? rulerOrigin.x + (frameAt.x + ((v - vx) * iconPx) / vw) * pxOnScreen : rulerOrigin.y + (frameAt.y + ((v - vy) * iconPx) / vw) * pxOnScreen;
  const screenToGuide = (axis: 'x' | 'y', at: number) =>
    axis === 'x' ? vx + (((at - rulerOrigin.x) / pxOnScreen - frameAt.x) * vw) / iconPx : vy + (((at - rulerOrigin.y) / pxOnScreen - frameAt.y) * vw) / iconPx;
  // A picked guide: Delete removes it, a press anywhere else lets go of it.
  useEffect(() => {
    if (!guidePick) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape') setGuidePick(null);
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const list = [...guides[guidePick.axis]];
      const i = list.indexOf(guidePick.at);
      if (i >= 0) list.splice(i, 1);
      onGuides?.({ ...guides, [guidePick.axis]: list });
      setGuidePick(null);
    };
    const press = (e: PointerEvent) => !(e.target as Element).closest?.('.mvs-guide') && setGuidePick(null);
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', press, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('pointerdown', press, true);
    };
  });
  const startGuide = (axis: 'x' | 'y', index: number | null, e: React.PointerEvent) => {
    if (!onGuides) return;
    e.stopPropagation();
    e.preventDefault();
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const local = axis === 'x' ? e.clientX - box.left : e.clientY - box.top;
    // (A click on a guide just picks it; a click on a ruler makes none.)
    setGuideDrag({ axis, index, at: index === null ? screenToGuide(axis, local) : guides[axis][index], out: index === null });
    setGuidePick(null);
  };
  const rulerMark = () => {
    const rects = frameRects();
    if (picked.length) {
      const mine = rects.filter((f) => picked.includes(f.id));
      if (!mine.length) return null;
      return {
        x1: Math.min(...mine.map((f) => f.x)),
        y1: Math.min(...mine.map((f) => f.y)),
        x2: Math.max(...mine.map((f) => f.x + f.w)),
        y2: Math.max(...mine.map((f) => f.y + f.h)),
      };
    }
    if (selection.ids.length) {
      const b = selectionBounds(doc, selection.ids);
      if (!b) return null;
      const per = iconPx / vw;
      return { x1: frameAt.x + (b[0] - vx) * per, y1: frameAt.y + (b[1] - vy) * per, x2: frameAt.x + (b[2] - vx) * per, y2: frameAt.y + (b[3] - vy) * per };
    }
    if (selection.frame) return { x1: frameAt.x, y1: frameAt.y, x2: frameAt.x + iconPx, y2: frameAt.y + iconPx * (vh / vw) };
    return null;
  };

  /** The ⌥ measuring lines: from the selected icon(s) to the one pointed at, in icon pixels. */
  const frameMeasures = () => {
    if (altDown && setPick) {
      const from = spots.find((x) => x.key === setPick.key && x.home === setPick.home);
      if (!from || !setAim) return [];
      return measureLines(turnedBounds(from.page, from.angle), setAim).map((l) =>
        l.y1 === l.y2 ? { axis: 'x' as const, at: l.y1, from: l.x1, to: l.x2 } : { axis: 'y' as const, at: l.x1, from: l.y1, to: l.y2 },
      );
    }
    if (!altDown || !hoverFrame) return [];
    const rects = frameRects();
    const mine = rects.filter((f) => (picked.length ? picked.includes(f.id) : selection.frame && !selection.ids.length && f.id === frameAt.id));
    const b = rects.find((f) => f.id === hoverFrame);
    if (!mine.length || !b || mine.some((f) => f.id === b.id)) return [];
    const a = {
      x1: Math.min(...mine.map((f) => f.x)),
      y1: Math.min(...mine.map((f) => f.y)),
      x2: Math.max(...mine.map((f) => f.x + f.w)),
      y2: Math.max(...mine.map((f) => f.y + f.h)),
    };
    const out: { axis: 'x' | 'y'; at: number; from: number; to: number }[] = [];
    const midY = Math.max(a.y1, b.y) < Math.min(a.y2, b.y + b.h) ? (Math.max(a.y1, b.y) + Math.min(a.y2, b.y + b.h)) / 2 : (a.y1 + a.y2) / 2;
    const midX = Math.max(a.x1, b.x) < Math.min(a.x2, b.x + b.w) ? (Math.max(a.x1, b.x) + Math.min(a.x2, b.x + b.w)) / 2 : (a.x1 + a.x2) / 2;
    if (b.x >= a.x2) out.push({ axis: 'x', at: midY, from: a.x2, to: b.x });
    else if (b.x + b.w <= a.x1) out.push({ axis: 'x', at: midY, from: b.x + b.w, to: a.x1 });
    if (b.y >= a.y2) out.push({ axis: 'y', at: midX, from: a.y2, to: b.y });
    else if (b.y + b.h <= a.y1) out.push({ axis: 'y', at: midX, from: b.y + b.h, to: a.y1 });
    return out;
  };

  // Moves asked for by the panel or keys (align, distribute, tidy up). The edited icon anchors the view, so
  // when it moves the view moves with it and every icon lands where it should on screen.
  useEffect(() => {
    if (!layoutRef) return;
    layoutRef.current = (moves) => {
      // The view follows the edited icon by itself (see the anchoring above).
      onMoveFrames(moves);
    };
  }, [layoutRef, onMoveFrames]);

  // Arrow keys move the selected icon (or picked icons) by the Nudge amounts from Settings, like nudging Figma frames.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!e.key.startsWith('Arrow') || e.metaKey || e.ctrlKey || selection.ids.length) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const ids = picked.length ? picked : selection.frame ? [frameAt.id] : [];
      if (!ids.length) return;
      e.preventDefault();
      const by = readSettings();
      const step = e.shiftKey ? by.bigNudge : by.nudge;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      const rects = [{ id: frameAt.id, x: frameAt.x, y: frameAt.y }, ...others].filter((f) => ids.includes(f.id));
      if (ids.includes(frameAt.id)) anchored.current = { x: frameAt.x + dx, y: frameAt.y + dy };
      onMoveFrames(rects.map((f) => ({ id: f.id, x: f.x + dx, y: f.y + dy })));
      onFramesMoved?.(ids);
      // The edited icon anchors the view, so the view moves with it.
      if (ids.includes(frameAt.id)) setPan((p) => ({ x: p.x + dx * pxOnScreen, y: p.y + dy * pxOnScreen }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, picked, frameAt, others, onMoveFrames, onFramesMoved, pxOnScreen]);

  // Dragging icons, like Figma frames: press on any icon (its name or, for the others, anywhere on it) and
  // drag. Several picked icons move together; Shift keeps to a straight line; ⌥ drags out copies, leaving
  // the originals. Edges and centres snap to the other icons with red guides. Whole pixels only.
  // The view follows the edited icon by itself (the anchoring above), so this only moves icons.
  const sourceOf = (id: string) => (id === frameAt.id ? doc.source : others.find((f) => f.id === id)?.source);
  const lastLabelDown = useRef(0);
  const beginFrameDrag = (e: React.PointerEvent, start: string[], done?: (moved: boolean, at: Point) => void) => {
    const k = pxOnScreen;
    const sx = e.clientX;
    const sy = e.clientY;
    const altAtDown = e.altKey;
    const rects = frameRects();
    let ids = start;
    let from = new Map(rects.filter((f) => ids.includes(f.id)).map((f) => [f.id, { x: f.x, y: f.y }]));
    const statics = rects.filter((f) => !start.includes(f.id));
    const box0 = (() => {
      const own = setPick && !setPick.home && start.length > 1 ? spots.find((x) => x.key === setPick.key && !x.home) : undefined;
      if (own) {
        const b = turnedBounds(own.page, own.angle);
        return { x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1] };
      }
      const mine = rects.filter((f) => ids.includes(f.id));
      const x = Math.min(...mine.map((f) => f.x));
      const y = Math.min(...mine.map((f) => f.y));
      return { x, y, w: Math.max(...mine.map((f) => f.x + f.w)) - x, h: Math.max(...mine.map((f) => f.y + f.h)) - y };
    })();
    let moved = false;
    /** The drag's undo step is made (its copies made one already). */
    let saved = false;
    let last = '';
    const tol = 6 / k;
    const snapAxis = (pos: number, size: number, lines: number[]) => {
      let best: number | null = null;
      for (const mine of [0, size / 2, size])
        for (const at of lines) if (Math.abs(at - pos - mine) <= tol && (best === null || Math.abs(at - pos - mine) < Math.abs(best))) best = at - pos - mine;
      return best;
    };
    /** A component dragged inside a loose set lines up with the set's sides and middle, and keeps even gaps to them. */
    const isComp = start.some((id) => spots.some((x) => x.mains.some((m) => m.frame === id)) || (sourceOf(id) ?? '').includes(`${SYMBOL_ATTR}="`));
    const loose = isComp && !setPick ? spots.filter((x) => !x.home) : [];
    let edges = statics;
    let near = statics;
    const inSet = (at: Point) => {
      const host = loose.length ? setAt(loose, at) : null;
      const asBox = ([x1, y1, x2, y2]: readonly [number, number, number, number]) => ({ id: '', x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      const sides = host && turnedBounds(host.page, host.angle);
      edges = sides ? [...statics, asBox(sides)] : statics;
      near = host && sides ? [...host.mains.filter((m) => !start.includes(m.frame)).map((m) => asBox(m.page)), ...wallsOf(sides).map(asBox)] : statics;
      return !!host;
    };
    const guidesFor = (bx: number, by: number) => {
      const found: FrameGuide[] = [];
      for (const axis of ['x', 'y'] as const) {
        const [pos, size] = axis === 'x' ? [bx, box0.w] : [by, box0.h];
        let edge = false;
        for (const [mine, isEdge] of [
          [0, true],
          [size, true],
          [size / 2, false],
        ] as const) {
          if (!isEdge && edge) continue;
          const at = pos + mine;
          const hits = edges.filter((f) => {
            const [p, z] = axis === 'x' ? [f.x, f.w] : [f.y, f.h];
            return [p, p + z / 2, p + z].some((v) => Math.abs(v - at) < 0.01);
          });
          if (!hits.length) continue;
          if (isEdge) edge = true;
          const [a0, a1] = axis === 'x' ? [by, by + box0.h] : [bx, bx + box0.w];
          const lo = Math.min(a0, ...hits.map((f) => (axis === 'x' ? f.y : f.x)));
          const hi = Math.max(a1, ...hits.map((f) => (axis === 'x' ? f.y + f.h : f.x + f.w)));
          found.push({ axis, at, from: lo, to: hi });
        }
      }
      return found;
    };
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      if (!moved && (altAtDown || ev.altKey) && onCopyFrames) {
        // ⌥-drag: the copies move, the originals stay where they were.
        const copies = onCopyFrames(ids);
        saved = true;
        from = new Map(ids.map((id, i) => [copies[i], from.get(id)!]));
        ids = copies;
      }
      moved = true;
      let dx = (ev.clientX - sx) / k;
      let dy = (ev.clientY - sy) / k;
      if (ev.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      dx = Math.round(dx);
      dy = Math.round(dy);
      const hosted = inSet(toIconPx(ev.clientX, ev.clientY) as Point);
      // ⌘ or Control held: no snapping, like Figma's.
      const off = ev.metaKey || ev.ctrlKey;
      const gx =
        off || (ev.shiftKey && !dx)
          ? null
          : snapAxis(
              box0.x + dx,
              box0.w,
              edges.flatMap((f) => [f.x, f.x + f.w / 2, f.x + f.w]),
            );
      const gy =
        off || (ev.shiftKey && !dy)
          ? null
          : snapAxis(
              box0.y + dy,
              box0.h,
              edges.flatMap((f) => [f.y, f.y + f.h / 2, f.y + f.h]),
            );
      // Smart spacing, like Figma: an equal gap to a neighbour wins when it's nearer than an edge line.
      const here = { id: '', x: box0.x + dx, y: box0.y + dy, w: box0.w, h: box0.h };
      const spX = off || (ev.shiftKey && !dx) ? null : spacingSnap(here, near, 'x', tol);
      const spY = off || (ev.shiftKey && !dy) ? null : spacingSnap(here, near, 'y', tol);
      const useX = spX && (gx === null || Math.abs(spX.delta) < Math.abs(gx)) ? spX : null;
      const useY = spY && (gy === null || Math.abs(spY.delta) < Math.abs(gy)) ? spY : null;
      if (useX) dx += useX.delta;
      else if (gx !== null) dx = Math.round(dx + gx);
      if (useY) dy += useY.delta;
      else if (gy !== null) dy = Math.round(dy + gy);
      setFrameGuides(guidesFor(box0.x + dx, box0.y + dy).filter((g) => (g.axis === 'x' ? gx !== null && !useX : gy !== null && !useY)));
      // (In a set: also when a guide got it there first, both sides show their gap.)
      const now = { id: '', x: box0.x + dx, y: box0.y + dy, w: box0.w, h: box0.h };
      const evenX = hosted && !off ? spacingSnap(now, near, 'x', 0.01) : useX;
      const evenY = hosted && !off ? spacingSnap(now, near, 'y', 0.01) : useY;
      setFrameGaps([...(evenX?.marks ?? []), ...(evenY?.marks ?? [])]);
      const key = `${ids.join()}|${dx},${dy}`;
      if (key === last) return;
      last = key;
      onMoveFrames(
        ids.map((id) => ({ id, x: from.get(id)!.x + dx, y: from.get(id)!.y + dy })),
        saved ? 'more' : 'first',
      );
      saved = true;
      // The panel's X and Y go along, and a variant leaves or joins a set as it crosses its box, like Figma's.
      setDragShift([dx, dy]);
      if (ids === start) onDragOver?.(ids, null, toIconPx(ev.clientX, ev.clientY) as Point);
    };
    const up = (ev: PointerEvent) => {
      requestAnimationFrame(() => requestAnimationFrame(() => setDragShift(null)));
      onDragOver?.([], null, null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setFrameGuides([]);
      setFrameGaps([]);
      if (ids === start && ev.type === 'pointerup') done?.(moved, toIconPx(ev.clientX, ev.clientY) as Point);
      if (moved) onFramesMoved?.(ids, ev.type === 'pointerup' ? (toIconPx(ev.clientX, ev.clientY) as Point) : undefined, ids !== start);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const onLabelDown = (e: React.PointerEvent) => {
    if (panning || e.button !== 0) return;
    e.stopPropagation();
    if (e.shiftKey) return onPickToggle(frameAt.id);
    if (picked.length > 1 && picked.includes(frameAt.id)) return beginFrameDrag(e, picked);
    onSelect(FRAME_SELECTION);
    if ((e.target as Element).closest('input')) return;
    // A second press soon after the first renames.
    const now = e.timeStamp;
    if (now - lastLabelDown.current < 350) {
      lastLabelDown.current = 0;
      e.preventDefault(); // keep focus in the rename box that opens now
      setRenameNext(true);
      return;
    }
    lastLabelDown.current = now;
    beginFrameDrag(e, [frameAt.id]);
  };

  // Figma-like pixel grid across the canvas: one square per pixel of the exported icon (its width/height,
  // not the viewBox), lined up with the frame. Fades in once a pixel is big enough on screen, like Figma.
  const canvasGrid = {
    '--g-unit': `${pxOnScreen}px`,
    '--g-x': `${pan.x + pad * scale}px`,
    '--g-y': `${pan.y + pad * scale}px`,
    '--g-minor': String(Math.max(0, Math.min(1, (pxOnScreen - 3) / 3))),
  } as React.CSSProperties;

  /** The tool's pointer, on the whole canvas and every artboard, like Figma's (not only over the open one). */
  const cursor = panning ? null : tool === 'text' ? 'text' : tool === 'artboard' || DRAW_TOOLS.includes(tool) ? 'cross' : FREE_CURSOR.has(tool) ? 'pen' : null;
  const outOfView = size.w > 0 && (pan.x > size.w || pan.y > size.h || pan.x + canvasW < 0 || pan.y + canvasH < 0);

  // Zoom % and its menu, shown in the top bar (next to Share, like Figma) when there's a slot for it.
  const zoomEl = (
    <div className="mvs-zoom" ref={zoomRef}>
      <button type="button" className="mvs-zoom-btn" onClick={() => setZoomOpen((v) => !v)} aria-haspopup="menu" aria-expanded={zoomOpen}>
        {percent}%
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M8 10.2c1.4 1.5 2.6 2.6 3.3 3.2.4.4 1 .4 1.4 0 .7-.6 1.9-1.7 3.3-3.2" />
        </svg>
      </button>
      {zoomOpen && (
        <div className="mvs-zoom-pop" role="menu">
          {/* Any zoom, typed, like Figma's. */}
          <div className="mvs-zoom-type">
            <input
              className="mvs-field"
              aria-label="Zoom"
              defaultValue={`${percent}%`}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                e.stopPropagation();
                const z = parseFloat(e.currentTarget.value);
                if (e.key === 'Enter' && z > 0) zoomTo(((z / 100) * iconPx) / vw);
                if (e.key === 'Escape') e.currentTarget.value = `${percent}%`;
                if (e.key === 'Enter' || e.key === 'Escape') setZoomOpen(false);
              }}
              onBlur={(e) => {
                // Leaving the box keeps what was typed, like Figma's.
                const z = parseFloat(e.currentTarget.value);
                if (z > 0 && Math.round(z) !== percent) zoomTo(((z / 100) * iconPx) / vw);
              }}
            />
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              fit();
              setZoomOpen(false);
            }}
          >
            Zoom to fit <kbd>⇧1</kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              zoomToSelection();
              setZoomOpen(false);
            }}
          >
            Zoom to selection <kbd>⇧2</kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              zoomTo(iconPx / vw);
              setZoomOpen(false);
            }}
          >
            Zoom to 100% <kbd>⇧0</kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              zoomTo(zoomStep(scale, true));
              setZoomOpen(false);
            }}
          >
            Zoom in <kbd>{modKey}+</kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              zoomTo(zoomStep(scale, false));
              setZoomOpen(false);
            }}
          >
            Zoom out <kbd>{modKey}−</kbd>
          </button>
          <div className="mvs-menu-sep" />
          {ZOOMS.map((z) => (
            <button
              key={z}
              type="button"
              role="menuitem"
              className={percent === z ? 'is-on' : ''}
              onClick={() => {
                zoomTo(((z / 100) * iconPx) / vw);
                setZoomOpen(false);
              }}
            >
              {z}%
            </button>
          ))}
        </div>
      )}
    </div>
  );

  // A guide being dragged: follows the pointer; let go over the ruler (or off the canvas) and it's gone.
  useEffect(() => {
    if (!guideDrag) return;
    const move = (e: PointerEvent) => {
      const box = boxRef.current?.getBoundingClientRect();
      if (!box) return;
      const local = guideDrag.axis === 'x' ? e.clientX - box.left : e.clientY - box.top;
      const size = guideDrag.axis === 'x' ? box.width : box.height;
      let at = screenToGuide(guideDrag.axis, local);
      if (pixelSnap) at = Math.round(at);
      setGuideDrag({ ...guideDrag, at, out: local < 20 || local > size });
    };
    const up = () => {
      const list = [...guides[guideDrag.axis]];
      if (guideDrag.index !== null) list.splice(guideDrag.index, 1);
      if (!guideDrag.out) list.push(guideDrag.at);
      const was = guideDrag.index === null ? null : guides[guideDrag.axis][guideDrag.index];
      if (guideDrag.out || was !== guideDrag.at) onGuides?.({ ...guides, [guideDrag.axis]: list });
      setGuideDrag(null);
      if (!guideDrag.out) setGuidePick({ axis: guideDrag.axis, at: guideDrag.at });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  });

  // The Motvin icons button on a picked, empty artboard (shown on its name row).
  // The boxes of the page's other artboards. Zooming and panning leave them alone: they're placed by the
  // zoom on what holds them, and what they do when pressed is looked up at the time.
  const acts = useRef<BoxActs | null>(null);
  useLayoutEffect(() => {
    acts.current = {
      down: (e, f) => {
        if (panning || e.button !== 0) return;
        // ⌘-click (Ctrl on Windows) goes straight to the layer under it, through its groups, like Figma.
        const deep = e.metaKey || e.ctrlKey;
        if (f.free) {
          // A free layer is only its drawing: a press beside it reaches what's underneath.
          const hit = DRAW_TOOLS.includes(tool) ? null : layerAt(f.source, e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY, deep);
          if (!hit) {
            e.stopPropagation();
            pressBelow(e, e.currentTarget);
            return;
          }
          e.stopPropagation();
          // Like any Figma layer: Shift adds it to the pick, several picked move together, and one press picks
          // it and drags it (into an artboard too).
          if (e.shiftKey) return onPickToggle(f.id);
          if (picked.length > 1 && picked.includes(f.id)) return beginFrameDrag(e, picked, (moved) => !moved && onActivate(f.id));
          onActivate(f.id);
          onSelect({ ids: hit, layer: deep ? hit[0] : undefined, point: null });
          if (tool !== 'select') return;
          if (hit.length === parseSvg(f.source).shapes.length) return beginFrameDrag(e, [f.id], (moved, at) => moved && onDropLayers?.(hit, at));
          // Only some of its layers: once it's open, the same press goes on there, dragging just those.
          return goOnInside(e.nativeEvent);
        }
        e.stopPropagation();
        const onLabel = !!(e.target as Element).closest('.mvs-frame-label');
        const hit = onLabel ? null : layerAt(f.source, e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY, deep);
        if (!onLabel && tool !== 'select' && tool !== 'artboard') {
          // A tool in hand works on this artboard right away, like Figma's: it opens, and the press goes on there.
          onActivate(f.id);
          return goOnInside(e.nativeEvent, true);
        }
        if (e.shiftKey) return onPickToggle(f.id);
        if (!deep && picked.length > 1 && picked.includes(f.id)) return beginFrameDrag(e, picked);
        // A press on its name counts as the first half of a double-click: the second lands on the
        // same spot (now the edited icon's name) and renames it.
        if (onLabel) lastLabelDown.current = e.timeStamp;
        // On a shape: one click opens the artboard and picks that layer, like Figma.
        onActivate(f.id);
        if (hit) return onSelect({ ids: hit, layer: deep ? hit[0] : undefined, point: null });
        // Press and drag moves it straight away, like a Figma frame.
        beginFrameDrag(e, [f.id]);
      },
      enter: (f) => !f.free && setHoverFrame(f.id),
      move: (e, f) => {
        // A free layer lights up only where it's drawn; beside it, whichever is really under the pointer does.
        if (!f.free || e.buttons) return;
        const over = otherAt(e.clientX, e.clientY);
        setHoverFrame(over?.f.id ?? null);
      },
      leave: (f) => setHoverFrame((h) => (h === f.id ? null : h)),
      rename: () => setRenameNext(true),
    };
  });
  const [boxActs] = useState<BoxActs>(() => ({
    down: (e, f) => acts.current?.down(e, f),
    enter: (f) => acts.current?.enter(f),
    move: (e, f) => acts.current?.move(e, f),
    leave: (f) => acts.current?.leave(f),
    rename: () => acts.current?.rename(),
  }));
  const zooms = useMemo(
    () => new Set(others.filter((f) => f.source.length > BIG_PICTURE || f.free || (showLayout && !!lookOf(f).grids)).map((f) => f.id)),
    [others, showLayout],
  );
  const boxZoom = others.some((f) => zooms.has(f.id) && !onCard.has(f.id)) ? pxOnScreen : 0;
  const boxPicked = setPick ? null : picked;
  const boxHover = tool === 'select' ? hoverFrame : null;
  const boxes = useMemo(() => {
    const inSet = new Map(pictures.flatMap((p) => [...p.ids].map((id) => [id, p] as const)));
    const isPicked = new Set(boxPicked);
    return others.flatMap((f) => {
      if (onCard.has(f.id)) return [];
      const p = inSet.get(f.id);
      const box = (
        <OtherBox
          key={f.id}
          f={f}
          k={zooms.has(f.id) ? boxZoom : 0}
          pictured={!!p}
          behind={behind.get(f.id)}
          ink={ink}
          picked={isPicked.has(f.id)}
          hovered={!!f.free && boxHover === f.id}
          rowIds={(rowHover?.frame === f.id && rowHover.ids) || undefined}
          marks={matched?.get(f.id)}
          showGrid={showGrid}
          showLayout={showLayout}
          on={boxActs}
        />
      );
      return p && p.ids.values().next().value === f.id ? [setPicture(p, !f.front), box] : [box];
    });
  }, [others, pictures, setPicture, onCard, behind, ink, boxPicked, boxHover, rowHover, matched, showGrid, showLayout, zooms, boxZoom, boxActs]);
  const cardFrames = useMemo(() => others.filter((f) => onCard.has(f.id)), [others, onCard]);
  const cardBoxes = useMemo(() => cardFrames.map((f) => <CardBox key={f.id} f={f} ink={ink} on={boxActs} />), [cardFrames, ink, boxActs]);
  const hoverCard = cardFrames.find((f) => f.id === hoverFrame && (setPick || !picked.includes(f.id)));
  const overBox = (f: OtherFrame): CSSProperties => ({ left: f.x * pxOnScreen, top: f.y * pxOnScreen, width: f.w * pxOnScreen, height: f.h * pxOnScreen });
  const inView = (f: OtherFrame, room: number) =>
    onScreen(
      { x: f.x, y: f.y - room / pxOnScreen, w: f.w, h: f.h + room / pxOnScreen },
      { k: pxOnScreen, x: pageX + pan.x, y: pageY + pan.y, ...size, dpr: 1 },
    );

  const frameAction = !emptyBoard && !activeFree && doc.shapes.length === 0 && (frameOn || picked.includes(frameAt.id)) && vw * scale >= 80;

  return (
    <div className="mvs-stage" style={canvasBg ? ({ '--mvs-stage': canvasBg } as CSSProperties) : undefined}>
      {waiting && (
        <div className="mvs-page-wait" role="status" aria-label="Loading page">
          <span />
        </div>
      )}
      {zKey && (
        <div
          className={`mvs-zoom-tool${zKey === 'out' ? ' is-out' : ''}`}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            zFrom.current = zAt(e);
          }}
          onPointerMove={(e) => {
            const from = zFrom.current;
            if (!from) return;
            const p = zAt(e);
            setZBox({ x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), w: Math.abs(p.x - from.x), h: Math.abs(p.y - from.y) });
          }}
          onPointerUp={zUp}
        >
          {zBox && <div style={{ left: zBox.x, top: zBox.y, width: zBox.w, height: zBox.h }} />}
        </div>
      )}
      <div
        ref={boxRef}
        className={`mvs-viewport${panning ? ' is-panning' : ''}${tool === 'artboard' ? ' is-artboard' : ''}${cursor ? ` is-cur-${cursor}` : ''}${emptyBoard ? ' is-board-empty' : ''}${showGrid ? ' has-grid' : ''}`}
        style={canvasBg ? ({ color: ink, '--mvs-ink': ink } as CSSProperties) : undefined}
        onPointerDownCapture={onDownCapture}
        onContextMenuCapture={onMenuCapture}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {/* The pixel grid's own layer: its zoom and pan values used to sit on the whole canvas, and since every element
            inside inherits them, each zoom or pan step restyled all of them (thousands, in a big file). */}
        {showGrid && <div className="mvs-grid" style={canvasGrid} aria-hidden="true" />}
        {nameEdit && (
          <NameEdit
            key={nameEdit.key}
            at={nameEdit}
            onDone={(next) => {
              setNameEdit(null);
              if (next) onRenameComponent?.(nameEdit.kind, nameEdit.key, next);
            }}
          />
        )}
        {boardDraft && (
          // The artboard being drawn, like Figma's Frame tool: its name above, corner handles, a diagonal and the size below.
          <div
            className="mvs-frame-outline mvs-board-draft"
            style={{
              left: pan.x + pad * scale + (boardDraft.x - frameAt.x) * pxOnScreen,
              top: pan.y + pad * scale + (boardDraft.y - frameAt.y) * pxOnScreen,
              width: boardDraft.w * pxOnScreen,
              height: boardDraft.h * pxOnScreen,
            }}
          >
            <span className="mvs-frame-label is-on" style={{ left: 0, top: -22 }}>
              {nextBoardName ?? 'Artboard'}
            </span>
            <svg className="mvs-board-draft-diag" width="100%" height="100%" aria-hidden="true">
              <line x1="0" y1="0" x2="100%" y2="100%" />
            </svg>
            {(
              [
                [0, 0],
                [1, 0],
                [0, 1],
                [1, 1],
              ] as const
            ).map(([dx, dy]) => (
              <span key={`${dx}${dy}`} className="mvs-frame-handle" style={{ left: `${dx * 100}%`, top: `${dy * 100}%` }} />
            ))}
            <span className="mvs-frame-size" style={{ left: '50%', top: boardDraft.h * pxOnScreen + 8 }}>
              {boardDraft.w} × {boardDraft.h}
            </span>
          </div>
        )}
        {strokeDraft && strokeDraft.length > 1 && (
          <svg className="mvs-free-draft is-stroke" aria-hidden="true">
            <polyline
              points={strokeDraft
                .map((p) => `${pan.x + pad * scale + (p[0] - frameAt.x) * pxOnScreen},${pan.y + pad * scale + (p[1] - frameAt.y) * pxOnScreen}`)
                .join(' ')}
            />
          </svg>
        )}
        {freeDraft &&
          (() => {
            // The shape being drawn on the open canvas: its outline and size, like Figma's.
            const toS = (p: Point): Point => [pan.x + pad * scale + (p[0] - frameAt.x) * pxOnScreen, pan.y + pad * scale + (p[1] - frameAt.y) * pxOnScreen];
            const [a, b] = freeDraft.map(toS);
            const [x1, y1, x2, y2] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
            const k = tool as DrawKind;
            const [w, h] = [Math.abs(freeDraft[1][0] - freeDraft[0][0]), Math.abs(freeDraft[1][1] - freeDraft[0][1])];
            return (
              <svg className="mvs-free-draft" aria-hidden="true">
                {k === 'line' || k === 'arc' ? (
                  <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
                ) : k === 'ellipse' ? (
                  <ellipse cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={(x2 - x1) / 2} ry={(y2 - y1) / 2} />
                ) : (
                  <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} />
                )}
                <foreignObject x={(x1 + x2) / 2 - 60} y={y2 + 8} width={120} height={24}>
                  <span className="mvs-size-pill-html">
                    {fmt(w, 2)} × {fmt(h, 2)}
                  </span>
                </foreignObject>
              </svg>
            );
          })()}
        {marquee && <div className="mvs-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
        {showRulers && size.w > 0 && (
          <Rulers
            width={size.w}
            height={size.h}
            origin={rulerOrigin}
            unit={pxOnScreen}
            mark={rulerMark()}
            onDown={onGuides ? (axis, e) => startGuide(axis, null, e) : undefined}
          />
        )}
        {size.w > 0 && (guides.x.length > 0 || guides.y.length > 0 || guideDrag) && (
          <svg className="mvs-guides" width={size.w} height={size.h} aria-hidden="true">
            {(['x', 'y'] as const).flatMap((axis) =>
              guides[axis].map((v, i) => {
                if (guideDrag && guideDrag.axis === axis && guideDrag.index === i) return null;
                const at = Math.round(guideToScreen(axis, v)) + 0.5;
                const line = axis === 'x' ? { x1: at, x2: at, y1: 0, y2: size.h } : { y1: at, y2: at, x1: 0, x2: size.w };
                return (
                  <g
                    key={`${axis}${i}`}
                    className={`mvs-guide is-${axis}${guidePick?.axis === axis && guidePick.at === v ? ' is-picked' : ''}`}
                    onPointerDown={(e) => startGuide(axis, i, e)}
                  >
                    <line {...line} className="mvs-guide-hit" />
                    <line {...line} />
                  </g>
                );
              }),
            )}
            {guideDrag && !guideDrag.out && (
              <g className="mvs-guide is-dragging">
                {guideDrag.axis === 'x' ? (
                  <line x1={guideToScreen('x', guideDrag.at)} x2={guideToScreen('x', guideDrag.at)} y1={0} y2={size.h} />
                ) : (
                  <line y1={guideToScreen('y', guideDrag.at)} y2={guideToScreen('y', guideDrag.at)} x1={0} x2={size.w} />
                )}
                <text
                  x={guideDrag.axis === 'x' ? guideToScreen('x', guideDrag.at) + 6 : 26}
                  y={guideDrag.axis === 'x' ? 34 : guideToScreen('y', guideDrag.at) - 6}
                >
                  {fmt(guideDrag.at, 1)}
                </text>
              </g>
            )}
          </svg>
        )}
        <div className="mvs-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}>
          {/* Loose sets with a fill of their own: under everything on the canvas. */}
          {spots.some((s) => !s.home && s.look?.fill && !asOne(s.look)) && (
            <svg className="mvs-set-fills" aria-hidden="true">
              {spots
                .filter((s) => !s.home && s.look?.fill && !asOne(s.look))
                .map((s) => (
                  <rect
                    key={s.key}
                    x={pad * scale + (s.page[0] - frameAt.x) * pxOnScreen}
                    y={pad * scale + (s.page[1] - frameAt.y) * pxOnScreen}
                    width={(s.page[2] - s.page[0]) * pxOnScreen}
                    height={(s.page[3] - s.page[1]) * pxOnScreen}
                    rx={radiusOf(s) * pxOnScreen}
                    fill={s.look!.fill}
                    transform={
                      s.angle
                        ? `rotate(${s.angle} ${pad * scale + (middle(s.page)[0] - frameAt.x) * pxOnScreen} ${pad * scale + (middle(s.page)[1] - frameAt.y) * pxOnScreen})`
                        : undefined
                    }
                  />
                ))}
            </svg>
          )}
          <ComponentMarks
            open={openLoose}
            others={others}
            left={pad * scale - frameAt.x * pxOnScreen}
            top={pad * scale - frameAt.y * pxOnScreen}
            k={pxOnScreen}
            spots={spots}
            setPick={setPick ?? null}
            canPick={tool === 'select' && !vectorTool && !panning}
            variantPicked={tool === 'select' ? variantPicked : undefined}
            onAddVariant={onAddVariant}
            onAddToSet={onAddToSet}
            onSpaceSet={onSpaceSet}
            onMarkedSet={onMarkedSet}
            measuring={altDown}
            overSet={overSet}
            onSetDown={(e, s) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              if (e.currentTarget.tagName === 'text' && secondTap(s.key, e.timeStamp)) {
                e.preventDefault();
                return editName('set', s.key, s.name, e.currentTarget);
              }
              if (setPick?.key !== s.key || setPick.home !== s.home) onPickSet?.(s.key, s.home);
              dragSet(e, s);
            }}
            onSize={sizeBox}
            onTurn={onTurnSet && turnBox}
            turning={turning}
            onMainDown={(e, m) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              if (e.currentTarget.tagName === 'text' && secondTap(m.key, e.timeStamp)) {
                e.preventDefault();
                return editName('main', m.key, m.name, e.currentTarget);
              }
              if (e.shiftKey) return onPickToggle(m.frame);
              onActivate(m.frame);
              onSelect({ ids: m.ids, point: null });
              beginFrameDrag(e, [m.frame], (moved, at) => moved && onDropLayers?.(m.ids, at));
            }}
          />
          <div className="mvs-page-boxes" style={placed}>
            {pictures.filter((p) => !p.ids.size).map((p) => setPicture(p, true))}
          </div>
          {/* The artboards the card draws: their backgrounds, then all their drawings in one picture; the rest of them goes over it. */}
          {boards.length > 0 && <GlBoards boards={boards} k={pxOnScreen} x={pageX} y={pageY} pan={pan} size={size} theme={themeInk} />}
          {/* The artboards the card draws: the boxes that take the presses are one group, scaled as a whole. */}
          {boards.length > 0 && (
            <div className="mvs-frame-boxes" style={{ transform: `translate(${pageX}px, ${pageY}px) scale(${pxOnScreen})` }}>
              {cardBoxes}
            </div>
          )}
          <div className="mvs-page-boxes" style={placed}>
            {boxes}
          </div>
          <div className="mvs-frame-names" style={{ transform: `translate(${pageX}px, ${pageY}px)` }}>
            {cardFrames.map((f) => {
              const row = rowHover?.frame === f.id ? rowHover.ids : undefined;
              const marks = matched?.get(f.id);
              const isPicked = !setPick && picked.includes(f.id);
              const { mask, grids } = lookOf(f);
              if (!(isPicked || row || marks || mask || (showLayout && grids)) || !inView(f, 0)) return null;
              return (
                <div key={f.id} className={`mvs-frame-over${isPicked ? ' is-picked' : ''}`} style={overBox(f)}>
                  <BoxMarks f={f} k={pxOnScreen} rowIds={row || undefined} marks={marks} showLayout={showLayout} />
                </div>
              );
            })}
            {/* (Always there: see CardNames.) */}
            <div className="mvs-frame-over is-lit" style={hoverCard ? overBox(hoverCard) : { display: 'none' }} />
            <CardNames
              list={cardFrames.filter((f) => f.w * pxOnScreen >= NAMED_FROM && inView(f, 24))}
              of={cardFrames.length}
              k={pxOnScreen}
              isLit={(f) => hoverFrame === f.id || (!setPick && picked.includes(f.id))}
              on={boxActs}
            />
          </div>
          {frameGaps.map((m, i) => {
            const toX = (v: number) => pad * scale + (v - frameAt.x) * pxOnScreen;
            const toY = (v: number) => pad * scale + (v - frameAt.y) * pxOnScreen;
            const len = (m.to - m.from) * pxOnScreen;
            return m.axis === 'x' ? (
              <div key={`g${i}`} className="mvs-frame-gap is-h" style={{ left: toX(m.from), top: toY(m.at), width: len }}>
                <span>{fmt(m.to - m.from, 2)}</span>
              </div>
            ) : (
              <div key={`g${i}`} className="mvs-frame-gap is-v" style={{ top: toY(m.from), left: toX(m.at), height: len }}>
                <span>{fmt(m.to - m.from, 2)}</span>
              </div>
            );
          })}
          {overSlot && (
            <div
              className="mvs-slot-over"
              style={{
                left: pad * scale + (overSlot[0] - frameAt.x) * pxOnScreen,
                top: pad * scale + (overSlot[1] - frameAt.y) * pxOnScreen,
                width: (overSlot[2] - overSlot[0]) * pxOnScreen,
                height: (overSlot[3] - overSlot[1]) * pxOnScreen,
              }}
            />
          )}
          {frameMeasures().map((m, i) => {
            const toX = (v: number) => pad * scale + (v - frameAt.x) * pxOnScreen;
            const toY = (v: number) => pad * scale + (v - frameAt.y) * pxOnScreen;
            const len = (m.to - m.from) * pxOnScreen;
            return m.axis === 'x' ? (
              <div key={`m${i}`} className="mvs-frame-measure is-h" style={{ left: toX(m.from), top: toY(m.at), width: len }}>
                <span>{fmt(m.to - m.from, 2)}</span>
              </div>
            ) : (
              <div key={`m${i}`} className="mvs-frame-measure is-v" style={{ top: toY(m.from), left: toX(m.at), height: len }}>
                <span>{fmt(m.to - m.from, 2)}</span>
              </div>
            );
          })}
          {frameGuides.map((g, i) => {
            const toX = (v: number) => pad * scale + (v - frameAt.x) * pxOnScreen;
            const toY = (v: number) => pad * scale + (v - frameAt.y) * pxOnScreen;
            return g.axis === 'x' ? (
              <div key={i} className="mvs-frame-guide is-v" style={{ left: toX(g.at), top: toY(g.from), height: (g.to - g.from) * pxOnScreen }} />
            ) : (
              <div key={i} className="mvs-frame-guide is-h" style={{ top: toY(g.at), left: toX(g.from), width: (g.to - g.from) * pxOnScreen }} />
            );
          })}
          {picked.includes(frameAt.id) && !setPick && (
            <div className="mvs-frame-pickbox" style={{ left: pad * scale, top: pad * scale, width: vw * scale, height: vh * scale }} />
          )}
          {!emptyBoard && !activeFree && (
            <div
              className={`mvs-frame-label${frameOn || picked.includes(frameAt.id) ? ' is-on' : ''}`}
              style={{ left: pad * scale, top: pad * scale - 22, maxWidth: frameAction ? vw * scale - 28 : vw * scale }}
              onPointerDown={onLabelDown}
            >
              <RenameLabel value={name} onRename={onRename} autoEdit={renameNext} onAutoEdit={() => setRenameNext(false)} />
            </div>
          )}
          {/* The picked artboard's own button on its top edge, like Figma's frame actions: while it's empty, the Motvin
              icons library to start from. Gone with the first shape. */}
          {frameAction && (
            <div className="mvs-frame-actions" style={{ left: pad * scale + vw * scale, top: pad * scale - 22 }}>
              <a
                href="/icons"
                target="_blank"
                rel="noopener"
                className="mvs-frame-action"
                aria-label="Browse icons"
                data-tip="Browse icons"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m16.5 16.5 3.5 3.5" />
                </svg>
              </a>
            </div>
          )}
          <StudioCanvas
            freeLayer={activeFree}
            artUnder={others.some((f) => f.free && f.front)}
            measureTo={measureTo}
            cropGhost={cropGhost}
            onCropScale={onCropScale}
            gradHandles={gradHandles ?? fxHandles}
            scaleTool={scaleTool}
            showLayout={showLayout}
            showComb={showComb}
            doc={drawnDoc}
            selection={selection}
            tool={panning ? 'hand' : tool}
            width={canvasW}
            height={canvasH}
            showGrid={showGrid}
            showPoints={showPoints}
            onSelect={onSelect}
            onBeginEdit={onBeginEdit}
            onDrawn={onDrawn}
            onMoving={(ids, p, base) => onDragOver?.([], ids, p && [frameAt.x + ((p[0] - vx) * iconPx) / vw, frameAt.y + ((p[1] - vy) * iconPx) / vw], base)}
            onMoved={
              onDropLayers ? (ids, p) => onDropLayers(ids, [frameAt.x + ((p[0] - vx) * iconPx) / vw, frameAt.y + ((p[1] - vy) * iconPx) / vw]) : undefined
            }
            vectorTool={vectorTool}
            onEnterVector={onEnterVector}
            onMakeComponent={onMakeComponent}
            wholeSet={!!setPick}
            sets={setsHere}
            groupLook={groupLook}
            around={around}
            onNameDown={(e, kind, key, value) => {
              if (e.currentTarget.tagName !== 'text' || !secondTap(key, e.timeStamp)) return false;
              e.preventDefault();
              editName(kind, key, value, e.currentTarget);
              return true;
            }}
            showKeylines={showKeylines}
            splitGuide={splitGuide}
            onLive={onLive}
            onPenClick={onPenClick}
            onPenBend={onPenBend}
            onCancelEdit={onCancelEdit}
            penFrom={penFrom}
            pixelSnap={pixelSnap}
            vectorFile={vectorFile}
            onCopied={onCopied}
            onTextClick={onTextClick}
            onEditText={onEditText}
            onFreehand={onFreehand}
            onCurveClick={onCurveClick}
            typing={typing}
            reference={reference}
            onPickReference={onPickReference}
            referenceSelected={referenceSelected}
            outlineView={outlineView}
            pixelImage={pixelImage}
            rulerGuides={guides}
          />
          {(frameOn || resizing) && (
            <>
              <div
                className="mvs-frame-outline"
                style={{
                  left: pad * scale,
                  top: pad * scale,
                  width: vw * scale,
                  height: vh * scale,
                }}
              >
                {(
                  [
                    [0, -1],
                    [0, 1],
                    [-1, 0],
                    [1, 0],
                    [-1, -1],
                    [1, -1],
                    [-1, 1],
                    [1, 1],
                  ] as const
                ).map(([dx, dy]) => (
                  <span
                    key={`${dx}${dy}`}
                    className={dx && dy ? 'mvs-frame-handle' : `mvs-frame-edge ${dx ? 'is-v' : 'is-h'}`}
                    style={{
                      left: dx < 0 ? 0 : dx > 0 ? '100%' : undefined,
                      top: dy < 0 ? 0 : dy > 0 ? '100%' : undefined,
                      cursor: !dx ? 'ns-resize' : !dy ? 'ew-resize' : dx === dy ? 'nwse-resize' : 'nesw-resize',
                    }}
                    onPointerDown={(e) => onResizeDown(e, dx, dy)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onFitFrame?.();
                    }}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    onPointerCancel={onResizeUp}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <div
                className={`mvs-frame-size${resizing ? ' is-live' : ''}`}
                style={{
                  // Under the frame like Figma's, but kept on screen and above the toolbar when the frame runs past them.
                  left: Math.min(Math.max(pad * scale + (vw * scale) / 2, 48 - pan.x), size.w - 48 - pan.x),
                  top: Math.max(Math.min((pad + vh) * scale + 8, size.h - 96 - pan.y), pad * scale + 8),
                }}
              >
                {fmt(iconPx, 2)} × {fmt(iconPx * (vh / vw), 2)}
              </div>
            </>
          )}
        </div>

        {hint && <div className="mvs-hint">{hint}</div>}

        {/* (Always there: see CardNames.) */}
        <div className="mvs-oov" style={outOfView ? undefined : { display: 'none' }} onPointerDown={(e) => e.stopPropagation()}>
          <span>The icon is out of view.</span>
          <button type="button" onClick={fit}>
            Show
          </button>
        </div>

        {vectorBar}
        <nav
          ref={toolbarRef}
          className="mvs-toolbar"
          aria-label="Tools"
          style={toolbarK < 1 ? { transform: `translateX(-50%) scale(${toolbarK})` } : undefined}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {tools.map((t, i) =>
            t === null ? (
              <span key={`sep${i}`} className="mvs-toolbar-sep" />
            ) : t.group ? (
              <ToolGroup key={t.id} tool={t} choices={t.group} />
            ) : (
              <button
                key={t.id}
                type="button"
                className={`mvs-tool${t.active ? ' is-on' : ''}`}
                aria-label={t.label}
                aria-pressed={t.active}
                data-tip={t.label}
                disabled={t.disabled ?? false}
                onClick={t.onClick}
              >
                <t.icon />
              </button>
            ),
          )}
          {!zoomSlot && zoomEl}
          {zoomSlot && createPortal(zoomEl, zoomSlot)}
          {modes && (
            <>
              <span className="mvs-toolbar-sep" />
              {modes}
            </>
          )}
        </nav>
      </div>
    </div>
  );
}

/** A tool button plus a small arrow that opens its sibling tools (Move / Hand). */
function ToolGroup({ tool, choices }: { tool: NonNullable<ToolItem>; choices: ToolChoice[] }) {
  const [open, setOpen] = useState(false);
  const [lastId, setLastId] = useState(choices[0]?.id);
  const ref = useRef<HTMLDivElement | null>(null);
  const last = choices.find((c) => c.id === lastId) ?? choices[0];
  // A mode group shows the active tool; an action group shows (and repeats) the last action used.
  const main = tool.remember
    ? {
        label: last.shortcut ? `${last.label} (${last.shortcut})` : last.label,
        icon: last.icon,
        active: false,
        disabled: !!last.disabled,
        onClick: last.onClick,
        preview: last.onPreview,
      }
    : { label: tool.label, icon: tool.icon, active: !!tool.active, disabled: !!tool.disabled, onClick: tool.onClick, preview: undefined };
  const MainIcon = main.icon;
  // A mode group ticks its active tool, or else the one its button shows (Figma's shape menu).
  const ticked = (c: ToolChoice) => !!c.active || (!choices.some((x) => x.active) && c.id === tool.current);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (e.type === 'pointerdown' && ref.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div className="mvs-tool-group" ref={ref}>
      <button
        type="button"
        className={`mvs-tool${main.active ? ' is-on' : ''}`}
        aria-label={main.label}
        aria-pressed={tool.remember ? undefined : main.active}
        data-tip={open ? undefined : main.label}
        disabled={main.disabled}
        onClick={() => {
          main.preview?.(false);
          main.onClick();
        }}
        onPointerEnter={() => main.preview?.(true)}
        onPointerLeave={() => main.preview?.(false)}
        onFocus={() => main.preview?.(true)}
        onBlur={() => main.preview?.(false)}
      >
        <MainIcon />
      </button>
      <button
        type="button"
        className={`mvs-tool-more${open ? ' is-open' : ''}`}
        aria-label={`More: ${tool.label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M8 10.2c1.4 1.5 2.6 2.6 3.3 3.2.4.4 1 .4 1.4 0 .7-.6 1.9-1.7 3.3-3.2" />
        </svg>
      </button>
      {open && (
        <div className="mvs-menu-pop mvs-tool-pop" role="menu">
          {choices.map((c) => (
            <button
              key={c.id}
              type="button"
              role={tool.remember ? 'menuitem' : 'menuitemradio'}
              aria-checked={tool.remember ? undefined : ticked(c)}
              className="mvs-menu-item"
              disabled={c.disabled}
              onClick={() => {
                setOpen(false);
                setLastId(c.id);
                c.onPreview?.(false);
                c.onClick();
              }}
              onPointerEnter={() => c.onPreview?.(true)}
              onPointerLeave={() => c.onPreview?.(false)}
            >
              {!tool.remember && (
                <span className="mvs-menu-check">
                  {ticked(c) && (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M6.5 12.5l3.6 3.4c.3.3.8.3 1.1 0l6.3-7.4" />
                    </svg>
                  )}
                </span>
              )}
              <span className="mvs-tool-pop-icon">
                <c.icon />
              </span>
              <span className="mvs-menu-label">{c.label}</span>
              {c.shortcut && <kbd className="mvs-menu-kbd">{c.shortcut}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Figma-like rulers along the top and left: canvas pixels with numbers, the selection's span shaded. */
const RULER = 20;
const RULER_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
function Rulers({
  width,
  height,
  origin,
  unit,
  mark,
  onDown,
}: {
  width: number;
  height: number;
  origin: { x: number; y: number };
  unit: number;
  mark: { x1: number; y1: number; x2: number; y2: number } | null;
  /** Pressing on a ruler starts a guide: the top ruler a horizontal one (y), the left a vertical one (x). */
  onDown?: (axis: 'x' | 'y', e: React.PointerEvent) => void;
}) {
  const step = RULER_STEPS.find((st) => st * unit >= 50) ?? RULER_STEPS[RULER_STEPS.length - 1];
  const minor = step / (step * unit >= 100 ? 10 : 5);
  const ticks = (length: number, o: number) => {
    const out: { at: number; v: number; major: boolean }[] = [];
    const first = Math.floor((RULER - o) / unit / minor) * minor;
    for (let v = first; v * unit + o <= length; v += minor) {
      const at = v * unit + o;
      if (at < RULER) continue;
      out.push({ at, v: Math.round(v * 100) / 100, major: Math.abs(v / step - Math.round(v / step)) < 1e-6 });
    }
    return out;
  };
  // Like Figma, plain numbers near the selection's own (blue) numbers step aside.
  const clear = (at: number, a: number | undefined, b: number | undefined) =>
    a === undefined || b === undefined || (Math.abs(at - a) > 30 && Math.abs(at - b) > 30);
  const tx = ticks(width, origin.x);
  const ty = ticks(height, origin.y);
  const mx = mark ? [origin.x + mark.x1 * unit, origin.x + mark.x2 * unit] : [];
  const my = mark ? [origin.y + mark.y1 * unit, origin.y + mark.y2 * unit] : [];
  const show = (v: number) => {
    const t = Math.round(v * 100) / 100;
    return String(t);
  };
  return (
    <div className="mvs-rulers" aria-hidden="true">
      <svg className="mvs-ruler is-top" width={width} height={RULER} onPointerDown={onDown ? (e) => onDown('y', e) : undefined}>
        {mark && <rect x={origin.x + mark.x1 * unit} y={0} width={(mark.x2 - mark.x1) * unit} height={RULER} className="mvs-ruler-mark" />}
        {tx.map((t) => (
          <line key={t.at} x1={Math.round(t.at) + 0.5} x2={Math.round(t.at) + 0.5} y1={t.major ? 0 : RULER - 4} y2={RULER} />
        ))}
        {tx
          .filter((t) => t.major && clear(t.at, mx[0], mx[1]))
          .map((t) => (
            <text key={`l${t.at}`} x={Math.round(t.at) + 3} y={10}>
              {show(t.v)}
            </text>
          ))}
        {mark && (
          <>
            <text className="is-mark" x={origin.x + mark.x1 * unit - 3} y={10} textAnchor="end">
              {show(mark.x1)}
            </text>
            <text className="is-mark" x={origin.x + mark.x2 * unit + 3} y={10}>
              {show(mark.x2)}
            </text>
          </>
        )}
      </svg>
      <svg className="mvs-ruler is-left" width={RULER} height={height} onPointerDown={onDown ? (e) => onDown('x', e) : undefined}>
        {mark && <rect x={0} y={origin.y + mark.y1 * unit} width={RULER} height={(mark.y2 - mark.y1) * unit} className="mvs-ruler-mark" />}
        {ty.map((t) => (
          <line key={t.at} y1={Math.round(t.at) + 0.5} y2={Math.round(t.at) + 0.5} x1={t.major ? 0 : RULER - 4} x2={RULER} />
        ))}
        {ty
          .filter((t) => t.major && clear(t.at, my[0], my[1]))
          .map((t) => (
            <text key={`l${t.at}`} transform={`translate(10 ${Math.round(t.at) + 3}) rotate(-90)`} textAnchor="end">
              {show(t.v)}
            </text>
          ))}
        {mark && (
          <>
            <text className="is-mark" transform={`translate(10 ${origin.y + mark.y1 * unit - 3}) rotate(-90)`}>
              {show(mark.y1)}
            </text>
            <text className="is-mark" transform={`translate(10 ${origin.y + mark.y2 * unit + 3}) rotate(-90)`} textAnchor="end">
              {show(mark.y2)}
            </text>
          </>
        )}
      </svg>
      <div className="mvs-ruler-corner" />
    </div>
  );
}

const FREE_CURSOR = new Set<Tool>(['pen', 'curve', 'pencil', 'brush', 'blob', 'knife']);

/**
 * The layer under a point of another artboard's picture: the topmost shape there, lifted to its top-level group
 * (as a first click picks in Figma), or by itself with `deep` (⌘-click). Gives the shape ids to select, or null over empty space.
 */
export function layerAt(source: string, rect: DOMRect, cx: number, cy: number, deep = false): number[] | null {
  const d = parseSvg(source);
  if (!d.root || !rect.width || !rect.height) return null;
  const [vx, vy, vw, vh] = viewBoxOf(d);
  const x = vx + ((cx - rect.left) / rect.width) * vw;
  const y = vy + ((cy - rect.top) / rect.height) * vh;
  // On its fill or its line, like the open one (see StudioCanvas's hitShapes), not anywhere in its box.
  const limits = maskLimits(d);
  const part = (n: SvgNode) => ({ node: n, sig: d.source.slice(n.start, n.end), placed: placedTransform(d, n) });
  const shapes = d.shapes
    .filter((n) => !isLocked(d, n) && !isBoolSource(d, n) && inherited(d, n, 'visibility') !== 'hidden' && inherited(d, n, 'display') !== 'none')
    .map((n) => ({
      ...part(n),
      // Under a mask, only what shows can be clicked.
      within: limits
        .get(n.id)
        ?.map((mask) => mask.map((m) => ({ ...part(m), evenOdd: (inherited(d, m, 'clip-rule') ?? inherited(d, m, 'fill-rule')) === 'evenodd' }))),
      side: sideOf(d, n),
      width: (inherited(d, n, 'stroke') ?? 'none') === 'none' ? 0 : parseFloat(inherited(d, n, 'stroke-width') ?? '1') || 0,
      evenOdd: inherited(d, n, 'fill-rule') === 'evenodd',
      ...(n.tag === 'image' || attr(n, TEXT_ATTR) !== undefined || inherited(d, n, 'fill') !== 'none' ? { inside: true } : { inside: false, lineOnly: true }),
    }));
  const id = pickAt(shapes, [x, y], (12 * vw) / rect.width);
  if (id === null) return null;
  if (deep) return [id];
  const shape = d.nodes[id];
  let top = shape;
  while (top.parent !== null && d.nodes[top.parent].parent !== null) top = d.nodes[top.parent];
  return top.id === shape.id ? [shape.id] : shapesWithin(d, top);
}

/**
 * Figma's smart selection on a picked set whose variants are evenly spaced: a pink bar in every gap changes them all, a
 * ring in each variant drags it to another's place. A click on a ring marks it (⇧ several, a double-click all): ⌫ then
 * deletes them and ⌘D copies them, and the others close up.
 */
function SetSpacing({
  s,
  left,
  top,
  k,
  quiet,
  onSpace,
  onMarked,
}: {
  s: SetPlace;
  left: number;
  top: number;
  k: number;
  quiet: boolean;
  onSpace: (key: string, home: string, shifts: Map<string, [number, number]>, step?: 'first' | 'more') => void;
  onMarked?: (s: SetPlace, kind: 'delete' | 'copy', keys: string[], spacing: Spacing) => void;
}) {
  const [marked, setMarked] = useState<string[]>([]);
  const [drag, setDrag] = useState<{ gap?: number; way?: 'x' | 'y'; from?: string } | null>(null);
  const spacing = useMemo(
    () =>
      spacingOf(
        s.mains.map((m, i) => ({ ids: [i], box: m.flat })),
        1,
      ),
    [s],
  );
  const act = useEffectEvent((e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (!spacing || !marked.length || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable))) return;
    const copy = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd';
    if (!copy && e.key !== 'Backspace' && e.key !== 'Delete' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    setMarked([]);
    if (e.key !== 'Escape') onMarked?.(s, copy ? 'copy' : 'delete', marked, spacing);
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => act(e);
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  const scroll = useEffectEvent((e: WheelEvent) => {
    const way = (e.target as Element | null)?.closest?.('.mvs-gap-press')?.getAttribute('data-way') as 'x' | 'y' | null | undefined;
    if (!spacing || !way || !e.shiftKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const by = Math.sign(e.deltaY || e.deltaX) * -10;
    const gap = (way === 'x' ? spacing.gapX : spacing.gapY) ?? 0;
    onSpace(s.key, s.home, new Map(respaceShifts(spacing, Math.max(0, Math.round(gap + by)), way).map((d, i) => [s.mains[spacing.items[i].ids[0]].key, d])));
  });
  useEffect(() => {
    const wheel = (e: WheelEvent) => scroll(e);
    window.addEventListener('wheel', wheel, { capture: true, passive: false });
    return () => window.removeEventListener('wheel', wheel, true);
  }, []);
  if (!spacing) return null;
  const keyOf = (i: number) => s.mains[spacing.items[i].ids[0]].key;
  /** Follows the pointer from the press on: `at` gives where each variant goes for how far it went (and the arrow keys pressed). */
  const follow = (e: React.PointerEvent, at: (d: Point, keys: Point) => Shift[], done: (moved: boolean) => void) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const [sx, sy] = [e.clientX, e.clientY];
    let last: Point = [0, 0];
    const keys: Point = [0, 0];
    let step: 'first' | 'more' = 'first';
    const put = () => {
      onSpace(s.key, s.home, new Map(at(last, keys).map((d, i) => [keyOf(i), d])), step);
      step = 'more';
    };
    const move = (ev: PointerEvent) => {
      if (step === 'first' && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      last = turnPoint([(ev.clientX - sx) / k, (ev.clientY - sy) / k], -s.angle, [0, 0]);
      put();
    };
    const key = (ev: KeyboardEvent) => {
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
      if (!by) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      keys[0] += by[0] * (ev.shiftKey ? 10 : 1);
      keys[1] += by[1] * (ev.shiftKey ? 10 : 1);
      put();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', key, true);
      setDrag(null);
      done(step === 'more');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('keydown', key, true);
  };
  const [px, py] = [(v: number) => left + v * k, (v: number) => top + v * k];
  const labels = new Set<string>();
  return (
    <g className="mvs-set-spacing">
      {!quiet &&
        spacing.items.flatMap((it, i) =>
          (['x', 'y'] as const).map((way) => {
            const horiz = way === 'x';
            const gap = horiz ? spacing.gapX : spacing.gapY;
            const prev = spacing.items.find((p) => (horiz ? p.row === it.row && p.col === it.col - 1 : p.col === it.col && p.row === it.row - 1));
            if (!prev || gap === null) return null;
            const [a, b] = horiz ? [px(prev.box[2]), px(it.box[0])] : [py(prev.box[3]), py(it.box[1])];
            const C = horiz ? 1 : 0;
            const across = (horiz ? py : px)((Math.max(prev.box[C], it.box[C]) + Math.min(prev.box[C + 2], it.box[C + 2])) / 2);
            const mid = (a + b) / 2;
            const tip = drag?.way === way && !labels.has(way) ? String(Number((drag.gap ?? 0).toFixed(2))) : null;
            if (tip) labels.add(way);
            const at: Point = horiz ? [mid, across] : [across, mid];
            return (
              <g key={`${way}${i}`} className="mvs-gap-handle">
                <rect
                  className="mvs-gap-area"
                  x={horiz ? a : across - 12}
                  y={horiz ? across - 12 : a}
                  width={horiz ? Math.max(0, b - a) : 24}
                  height={horiz ? 24 : Math.max(0, b - a)}
                />
                <rect className="mvs-gap-bar" x={at[0] - (horiz ? 1 : 6)} y={at[1] - (horiz ? 6 : 1)} width={horiz ? 2 : 12} height={horiz ? 12 : 2} rx={1} />
                <rect
                  className="mvs-gap-press"
                  data-way={way}
                  x={at[0] - (horiz ? 4 : 9)}
                  y={at[1] - (horiz ? 9 : 4)}
                  width={horiz ? 8 : 18}
                  height={horiz ? 18 : 8}
                  style={{ cursor: horiz ? 'ew-resize' : 'ns-resize' }}
                  onPointerDown={(e) =>
                    follow(
                      e,
                      (d, keys) => {
                        const next = Math.max(0, Math.round(gap + d[C ? 0 : 1]) + keys[C ? 0 : 1]);
                        setDrag({ gap: next, way });
                        return respaceShifts(spacing, next, way);
                      },
                      () => {},
                    )
                  }
                />
                {tip && (
                  <g className="mvs-gap-tip">
                    <rect x={at[0] + 14} y={at[1] - 10} width={tip.length * 6.8 + 12} height={20} rx={4} />
                    <text x={at[0] + 20 + tip.length * 3.4} y={at[1]} fontSize={11} textAnchor="middle" dominantBaseline="central">
                      {tip}
                    </text>
                  </g>
                )}
              </g>
            );
          }),
        )}
      {spacing.items.map((it, i) => {
        if ((it.box[2] - it.box[0]) * k < 24 || (it.box[3] - it.box[1]) * k < 24) return null;
        const key = keyOf(i);
        const centre: Point = [(it.box[0] + it.box[2]) / 2, (it.box[1] + it.box[3]) / 2];
        return (
          <circle
            key={key}
            className={`mvs-swap-dot${marked.includes(key) || drag?.from === key ? ' is-marked' : ''}${quiet ? ' is-quiet' : ''}`}
            cx={px(centre[0])}
            cy={py(centre[1])}
            r={quiet ? 1.5 : 4.5}
            onDoubleClick={() => setMarked(s.mains.map((m) => m.key))}
            onPointerDown={(e) => {
              const more = e.shiftKey;
              follow(
                e,
                (d) => {
                  setDrag({ from: key });
                  return reorderShifts(spacing, i, nearestItem(spacing, [centre[0] + d[0], centre[1] + d[1]]));
                },
                (moved) => {
                  if (!moved)
                    setMarked((m) => (more ? (m.includes(key) ? m.filter((x) => x !== key) : [...m, key]) : m.length === 1 && m[0] === key ? m : [key]));
                },
              );
            }}
          />
        );
      })}
    </g>
  );
}

/**
 * The loose components' names, and every component set's dashed box and name, like Figma's. A picked set shows how many
 * variants it has (its size while it's sized by its edges) with a + under it; a picked variant has the + on the box's line.
 */
type MainMark = { key: string; name: string; frame: string; ids: number[]; box: Rect };
const ComponentMarks = memo(function ComponentMarks({
  open,
  others,
  left,
  top,
  k,
  spots,
  setPick,
  canPick,
  variantPicked,
  onAddVariant,
  onAddToSet,
  onSpaceSet,
  onMarkedSet,
  measuring,
  overSet,
  onSetDown,
  onSize,
  onTurn,
  turning,
  onMainDown,
}: {
  spots: SetPlace[];
  setPick: { key: string; home: string; off: [number, number] } | null;
  canPick: boolean;
  variantPicked?: string;
  onAddVariant?: () => void;
  onAddToSet?: () => void;
  onSpaceSet?: (key: string, home: string, shifts: Map<string, [number, number]>, step?: 'first' | 'more') => void;
  onMarkedSet?: (s: SetPlace, kind: 'delete' | 'copy', keys: string[], spacing: Spacing) => void;
  /** ⌥ held: distances show, so the handles step back. */
  measuring?: boolean;
  overSet?: string | null;
  onSetDown: (e: React.PointerEvent, s: SetPlace) => void;
  onSize: (e: React.PointerEvent, s: SetPlace, ex: number, ey: number) => void;
  onTurn?: (e: React.PointerEvent, s: SetPlace) => void;
  /** The angle a corner is turning it to. */
  turning?: number | null;
  onMainDown: (e: React.PointerEvent, m: MainMark) => void;
  open: { id: string; x: number; y: number; w: number; source: string } | null;
  others: OtherFrame[];
  left: number;
  top: number;
  k: number;
}) {
  const mains = useMemo(() => {
    const out = new Map<string, MainMark>();
    for (const f of [...others, ...(open ? [open] : [])]) {
      if (!f.source.includes(`${SYMBOL_ATTR}="`)) continue;
      const d = parseSvg(f.source);
      const [vx, vy, vw] = viewBoxOf(d);
      const u = f.w / vw;
      for (const n of d.nodes) {
        const key = attr(n, SYMBOL_ATTR);
        if (!key || attr(n, SET_ATTR) !== undefined) continue;
        const ids = shapesWithin(d, n);
        const b = selectionBounds(d, ids);
        if (b)
          out.set(key, {
            key,
            name: nameOf(n) ?? 'Component',
            frame: f.id,
            ids,
            box: [f.x + (b[0] - vx) * u, f.y + (b[1] - vy) * u, f.x + (b[2] - vx) * u, f.y + (b[3] - vy) * u],
          });
      }
    }
    return [...out.values()];
  }, [open, others]);
  const [sizing, setSizing] = useState(false);
  if (!mains.length && !spots.length) return null;
  const size = (e: React.PointerEvent, s: SetPlace, ex: number, ey: number) => {
    if (e.button === 0) {
      setSizing(true);
      const end = () => {
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        setSizing(false);
      };
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    }
    onSize(e, s, ex, ey);
  };
  const press = canPick ? 'all' : 'none';
  return (
    <svg className="mvs-comp-marks" aria-hidden="true">
      {mains.map((m) => {
        const [x, y] = [left + m.box[0] * k, top + m.box[1] * k];
        const size = { x, y, width: (m.box[2] - m.box[0]) * k, height: (m.box[3] - m.box[1]) * k };
        return (
          <g key={m.key}>
            {/* Several layers: a line round them always shows what's in it. */}
            {m.ids.length > 1 && (
              <>
                <rect className="mvs-comp-box" {...size} />
                <rect className="mvs-comp-edge" {...size} pointerEvents={canPick ? 'stroke' : 'none'} onPointerDown={(e) => onMainDown(e, m)} />
              </>
            )}
            <text x={x} y={y - 6} fontSize={11} className="mvs-comp-label" pointerEvents={press} onPointerDown={(e) => onMainDown(e, m)}>
              ❖ {fitLabel(m.name, size.width)}
            </text>
          </g>
        );
      })}
      {spots.map((s) => {
        const whole = setPick?.key === s.key && setPick.home === s.home;
        const page = s.page;
        const [x, y, x2, y2] = [left + page[0] * k, top + page[1] * k, left + page[2] * k, top + page[3] * k];
        const [w, h] = [x2 - x, y2 - y];
        const over = variantPicked ? s.mains.find((m) => m.key === variantPicked) : undefined;
        const count = s.mains.length;
        const label =
          whole && turning != null
            ? `${Number(turning.toFixed(2))}°`
            : sizing
              ? `${Number((page[2] - page[0]).toFixed(2))} × ${Number((page[3] - page[1]).toFixed(2))}`
              : `${count} ${count === 1 ? 'Variant' : 'Variants'}`;
        return (
          <g key={`${s.home} ${s.key}`} transform={s.angle ? `rotate(${s.angle} ${(x + x2) / 2} ${(y + y2) / 2})` : undefined}>
            <rect
              className={`mvs-comp-set${whole ? ' is-picked' : ''}${overSet === `${s.home} ${s.key}` ? ' is-over' : ''}`}
              // (One drawn with its variants as one has its own line there.)
              style={
                s.look?.stroke && !asOne(s.look)
                  ? { stroke: s.look.stroke, strokeWidth: s.look.width ? Number(s.look.width) * k : undefined }
                  : s.look?.stroke && !whole
                    ? { stroke: 'none' }
                    : undefined
              }
              x={x}
              y={y}
              width={w}
              height={h}
              rx={radiusOf(s) * k}
            />
            {/* Its line takes a press too, a few pixels wide. */}
            <rect
              className="mvs-comp-edge"
              x={x}
              y={y}
              width={w}
              height={h}
              rx={radiusOf(s) * k}
              pointerEvents={canPick ? 'stroke' : 'none'}
              onPointerDown={(e) => onSetDown(e, s)}
            />
            <text x={x} y={y - 6} fontSize={11} className="mvs-comp-label" pointerEvents={press} onPointerDown={(e) => onSetDown(e, s)}>
              ❖ {fitLabel(s.name, w)}
            </text>
            {whole && canPick && (
              <>
                {onTurn &&
                  [
                    [x, y, -1, -1],
                    [x2, y, 1, -1],
                    [x2, y2, 1, 1],
                    [x, y2, -1, 1],
                  ].map(([cx, cy, sx, sy]) => (
                    <circle key={`turn${sx}${sy}`} className="mvs-set-turn" cx={cx + sx * 9} cy={cy + sy * 9} r={10} onPointerDown={(e) => onTurn(e, s)} />
                  ))}
                {[-1, 0, 1].flatMap((ex) =>
                  [-1, 0, 1].map((ey) => {
                    if (!ex && !ey) return null;
                    const at = [ex < 0 ? x : ex ? x2 : x, ey < 0 ? y : ey ? y2 : y];
                    const cursor = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][
                      ((Math.round((Math.atan2(ey, ex) * 180) / Math.PI / 45 + s.angle / 45) % 4) + 4) % 4
                    ];
                    return ex && ey ? (
                      <rect
                        key={`${ex}${ey}`}
                        className="mvs-set-grip"
                        x={at[0] - 4}
                        y={at[1] - 4}
                        width={8}
                        height={8}
                        style={{ cursor }}
                        onPointerDown={(e) => size(e, s, ex, ey)}
                      />
                    ) : (
                      <rect
                        key={`${ex}${ey}`}
                        className="mvs-set-side"
                        x={ex ? at[0] - 3 : x + 6}
                        y={ey ? at[1] - 3 : y + 6}
                        width={ex ? 6 : Math.max(0, w - 12)}
                        height={ey ? 6 : Math.max(0, h - 12)}
                        style={{ cursor }}
                        onPointerDown={(e) => size(e, s, ex, ey)}
                      />
                    );
                  }),
                )}
                {onSpaceSet && !sizing && turning == null && (
                  <SetSpacing key={s.key} s={s} left={left} top={top} k={k} quiet={!!measuring} onSpace={onSpaceSet} onMarked={onMarkedSet} />
                )}
                <g className="mvs-set-size">
                  <rect x={x + w / 2 - label.length * 3.4 - 6} y={y2 + 10} width={label.length * 6.8 + 12} height={20} rx={4} />
                  <text x={x + w / 2} y={y2 + 20} fontSize={11} textAnchor="middle" dominantBaseline="central">
                    {label}
                  </text>
                </g>
                {onAddToSet && !sizing && !measuring && <AddVariantButton x={x + w / 2} y={y2 + 44} s={1} onAdd={onAddToSet} />}
              </>
            )}
            {over && !whole && onAddVariant && (
              // (Under the size label when the box is close to the variant; upright under a turned one, like the label.)
              <g transform={s.angle ? `rotate(${-s.angle} ${(x + x2) / 2} ${(y + y2) / 2})` : undefined}>
                <AddVariantButton
                  x={left + ((over.page[0] + over.page[2]) / 2) * k}
                  y={s.angle ? top + over.page[3] * k + 44 : Math.max(y2, top + over.page[3] * k + 40)}
                  s={1}
                  onAdd={onAddVariant}
                />
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
});

/** A component's name typed over on the canvas: kept on Enter or when it's left, Esc puts it back. */
function NameEdit({ at, onDone }: { at: { value: string; x: number; y: number; w: number }; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(at.value);
  const done = useRef(false);
  const end = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      className="mvs-comp-rename"
      aria-label="Component name"
      autoFocus
      spellCheck={false}
      value={text}
      style={{ left: at.x, top: at.y, width: Math.max(at.w + 12, text.length * 6.6 + 18) }}
      onFocus={(e) => e.currentTarget.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => end(text.trim() && text.trim() !== at.value ? text.trim() : null)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') end(null);
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

/** Outlines round the layers picked along with the open artboard's (Select matching layers). */
function MatchMarks({ source, ids }: { source: string; ids: number[] }) {
  const boxes = useMemo(() => layerBoxes(source, ids), [source, ids]);
  return (
    <>
      {boxes.map((b, i) => (
        <span
          key={i}
          className="mvs-match-mark"
          style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%` }}
        />
      ))}
    </>
  );
}

/** A free layer that is a component or an instance (its outline has their colour). */
const COMPONENT_ROOT = /^[^<]*<svg[^>]*>\s*<g\s[^>]*data-mvs-(?:symbol|instance)="/;

/** The drawing tools that also draw on the open canvas, outside every artboard. */
const DRAW_TOOLS: readonly Tool[] = ['rect', 'ellipse', 'line', 'polygon', 'star', 'roundrect', 'arc', 'spiral', 'grid', 'polar', 'slice'];
