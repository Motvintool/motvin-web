'use client';

import { iconInk, useStudioTheme } from '@/lib/studio/theme';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject, type ReactNode } from 'react';
import type { VectorTool } from './VectorLayer';
import type { DrawKind, splitPreview } from '@/lib/studio/edit';
import type { Point } from '@/lib/studio/pathData';
import { resizeArtboard, selectionBounds, shapesWithin } from '@/lib/studio/edit';
import { spacingSnap, type GapMark } from '@/lib/studio/frames';
import { shapeHandles } from '@/lib/studio/shapes';
import { fmt } from '@/lib/studio/pathData';
import { exportSvg } from '@/lib/studio/share';
import { attr, FRAME_FILL, isLocked, parseSvg, PREVIEW_BG, PREVIEW_MASK, viewBoxOf, type SvgDoc } from '@/lib/studio/svgDoc';
import { RenameLabel } from './RenameLabel';
import { GUIDES_ATTR, parseGuides, type Guides } from '@/lib/studio/guides';
import type { TypingState } from './TextTyping';
import type { Reference } from '@/lib/studio/reference';
import { EMPTY_SELECTION, FRAME_SELECTION, LayoutGrids, maskPreview, PAD_FRAC, StudioCanvas, type FreeKind, type Selection, type Tool } from './StudioCanvas';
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
  /** The file's other icons, drawn beside it like Figma frames; click one to edit it. */
  others: OtherFrame[];
  /** The open one is a free layer (outside every artboard, like Figma's): no name, frame or background of its own. */
  activeFree?: boolean;
  /** A shape drawn on the open canvas, outside every artboard (canvas pixels; `b` null for a click). */
  onDrawFree?: (kind: DrawKind, a: Point, b: Point | null) => void;
  /** A pencil / brush / blob stroke drawn on the open canvas (canvas pixels), like Figma's top-level vectors. */
  onFreehandFree?: (kind: 'pencil' | 'brush' | 'blob', pts: Point[]) => void;
  /** A pen, curve or text click on the open canvas: a free layer to draw in, covering `view` (canvas pixels). */
  onStartFree?: (tool: 'pen' | 'curve' | 'text', at: Point, view: { x: number; y: number; w: number; h: number }) => void;
  /** Filled with a screen-to-canvas-pixels converter (Paste here). */
  toCanvasRef?: RefObject<((clientX: number, clientY: number) => Point) | null>;
  /** The page's canvas colour (Figma's page background); the theme's when unset. */
  canvasBg?: string;
  /** Cropping a picture: the whole picture, faint, behind the window (see StudioCanvas). */
  cropGhost?: React.ComponentProps<typeof StudioCanvas>['cropGhost'];
  onCropScale?: (box: [number, number, number, number], done: boolean) => void;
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
  onMoveFrames: (moves: { id: string; x: number; y: number }[]) => void;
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
  onPenBend: (out: Point) => void;
  /** The last point of the path the pen is drawing, for the line to the pointer. */
  penFrom?: Point | null;
  /** Icons snap to the pixel grid; a logo's free canvas doesn't. */
  pixelSnap?: boolean;
  /** The Text tool's click (logos). */
  onTextClick?: (at: Point) => void;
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
  /** Ruler guides changed (dragged out of a ruler, moved, or dragged back to remove). */
  onGuides?: (next: Guides) => void;
  /** The Edit / Code / Assets switch, at the toolbar's right end like Figma's mode buttons. */
  modes?: ReactNode;
  /** A shape tool finished drawing. */
  onDrawn?: (ids: number[]) => void;
  /** Layers dragged and let go at a canvas point (canvas pixels): into another artboard, or out onto the canvas. */
  onDropLayers?: (ids: number[], at: Point) => void;
  /** Vector edit mode: its tool, the way in (double-click a shape), and its bar over the toolbar. */
  vectorTool?: VectorTool | null;
  onEnterVector?: () => void;
  onMakeComponent?: () => void;
  vectorBar?: ReactNode;
  showKeylines?: boolean;
  /** Split's preview: the pieces it would make (and where it cuts), drawn over the icon. */
  splitGuide?: ReturnType<typeof splitPreview>;
  /** Where the zoom control goes (the top bar); without it, it stays in the tool bar. */
  zoomSlot?: HTMLElement | null;
};

const ZOOMS = [400, 800, 1200, 1600, 2400, 3200];

/** A red alignment line between icon frames while one is dragged, in icon pixels. */
type FrameGuide = { axis: 'x' | 'y'; at: number; from: number; to: number };

export type OtherFrame = { id: string; name: string; source: string; x: number; y: number; w: number; h: number; free?: boolean };

/** An icon's SVG as an image address (an <img> never runs anything inside the SVG). */
/** Whether a #rgb / #rrggbb colour is light (dark ink reads on it). */
const lightColour = (hex: string) => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.replace(/./g, (c) => c + c) : h.slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return false;
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
};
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

/** The artboard's own Fill (an editor note on the root) drawn into its preview, under the art, as it exports. */
function withFrameFill(source: string): string {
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
  others,
  activeFree = false,
  onDrawFree,
  onFreehandFree,
  onStartFree,
  toCanvasRef,
  canvasBg,
  cropGhost = null,
  onCropScale,
  gradHandles = null,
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
  penFrom = null,
  pixelSnap = true,
  onTextClick,
  onFreehand,
  onCurveClick,
  typing,
  reference,
  onPickReference,
  referenceSelected,
  outlineView,
  pixelPreview = 0,
  fitSignal,
  onGuides,
  modes,
  zoomSlot,
  onDrawn,
  onDropLayers,
  vectorTool,
  onEnterVector,
  onMakeComponent,
  vectorBar,
  showKeylines,
  splitGuide,
}: Props) {
  const themeInk = iconInk(useStudioTheme().resolved);
  // On a page colour of its own, currentColor shows in the ink that reads on it (dark on light, light on dark).
  const ink = canvasBg ? (lightColour(canvasBg) ? '#0b0c0e' : '#ececee') : themeInk;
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
  const marqueeRef = useRef<{ x: number; y: number; keep: number[]; editing: number[]; started: boolean; outside: boolean; keepFrames: string[] } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [frameGuides, setFrameGuides] = useState<FrameGuide[]>([]);
  const pad = Math.max(vw, vh) * PAD_FRAC;
  const canvasW = (vw + pad * 2) * scale;
  const canvasH = (vh + pad * 2) * scale;
  const iconPx = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw;
  const percent = Math.round(((scale * vw) / iconPx) * 100);
  /** Screen px per icon pixel: the zoom every icon on the canvas shares. */
  const pxOnScreen = (scale * vw) / iconPx;
  const guides = parseGuides(doc.root ? attr(doc.root, GUIDES_ATTR) : null);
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
      if (prev.sig === fitSignal) lastFit.current = fitKey;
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
      const clamped = Math.min(Math.max(next, 0.05), 400);
      const moved = { x: cx - (cx - p0.x) * (clamped / s0), y: cy - (cy - p0.y) * (clamped / s0) };
      liveView.current = { scale: clamped, pan: moved };
      setPan(moved);
      setScale(clamped);
    },
    [size.w, size.h],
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
        zoomTo(liveView.current.scale * Math.exp(-e.deltaY * 0.01), e.clientX - rect.left, e.clientY - rect.top);
      } else {
        const p0 = liveView.current.pan;
        const moved = { x: p0.x - e.deltaX, y: p0.y - e.deltaY };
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
  }, [zoomTo, size.w, size.h]);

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

  // Hold Space to pan, like any design tool.
  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !typing(e.target)) {
        e.preventDefault();
        setSpace(true);
      }
      if ((e.metaKey || e.ctrlKey) && !typing(e.target)) {
        // Like Figma, ⌘+ and ⌘− double or halve the zoom.
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          zoomTo(scale * 2);
        } else if (e.key === '-') {
          e.preventDefault();
          zoomTo(scale / 2);
        } else if (e.key === '0') {
          e.preventDefault();
          fit();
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
  }, [scale, zoomTo, fit, zoomToSelection, iconPx, vw]);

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
      if (!e.shiftKey && !onCanvas) onSelect(EMPTY_SELECTION);
      if (!e.shiftKey && picked.length) onPick([]);
      const r = boxRef.current!.getBoundingClientRect();
      marqueeRef.current = {
        x: e.clientX - r.left,
        y: e.clientY - r.top,
        keep: e.shiftKey ? selection.ids : [],
        // With shapes selected, the box picks their points instead, like editing a vector in Figma.
        editing: selection.ids,
        started: false,
        outside: !onCanvas,
        keepFrames: e.shiftKey ? picked : [],
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };
  const onMove = (e: React.PointerEvent) => {
    trackMeasure(e);
    const st = strokeRef.current;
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
      const r = boxRef.current!.getBoundingClientRect();
      if (!fd.moved && Math.hypot(e.clientX - r.left - fd.sx, e.clientY - r.top - fd.sy) >= 4) fd.moved = true;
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
      // With shapes selected the box picks their points, like editing a vector in Figma.
      // Nothing selected: the box picks whole shapes, like Figma at object level.
      const pool = m.editing;
      if (pool.length) {
        const points = pool.flatMap((id) =>
          doc.nodes[id]
            ? shapeHandles(doc.nodes[id])
                .filter((h) => h.kind === 'point' && h.at[0] >= x1 && h.at[0] <= x2 && h.at[1] >= y1 && h.at[1] <= y2)
                .map((h) => ({ id, key: h.key }))
            : [],
        );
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
  // Option held over another artboard or canvas layer: its box, for measuring to it (Figma's ⌥-hover).
  const [measureTo, setMeasureTo] = useState<[number, number, number, number] | null>(null);
  const trackMeasure = (e: React.PointerEvent) => {
    if (!e.altKey) return measureTo && setMeasureTo(null);
    const [px, py] = toIconPx(e.clientX, e.clientY);
    const o = [...others].reverse().find((f) => px >= f.x && px <= f.x + f.w && py >= f.y && py <= f.y + f.h);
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
    const snap = (v: number) => (pixelSnap ? Math.round(v) : Math.round(v * 100) / 100);
    const a: Point = fd.alt ? [fd.a[0] - dx, fd.a[1] - dy] : fd.a;
    return [
      [snap(a[0]), snap(a[1])],
      [snap(fd.a[0] + dx), snap(fd.a[1] + dy)],
    ];
  };
  const onDownCapture = (e: React.PointerEvent) => {
    // Pen, curve, text and the freehand brushes out on the open canvas (past the open drawing and every artboard):
    // they make a free layer there, like Figma's top-level vectors and text.
    const target = e.target as Element;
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
        onStartFree(tool, at, { x: Math.floor(x1), y: Math.floor(y1), w: Math.ceil(x2 - x1), h: Math.ceil(y2 - y1) });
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
  type FreeDrag = { kind: DrawKind; a: Point; b: Point; sx: number; sy: number; moved: boolean; shift: boolean; alt: boolean };
  const freeRef = useRef<FreeDrag | null>(null);
  const [freeDraft, setFreeDraft] = useState<[Point, Point] | null>(null);
  /** A freehand stroke on the open canvas, while it's drawn (canvas pixels). */
  const strokeRef = useRef<{ kind: 'pencil' | 'brush' | 'blob'; pts: Point[] } | null>(null);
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
  const [altDown, setAltDown] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => setAltDown(e.altKey);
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
    let W = W0 + (r.dx * (e.clientX - r.sx) * r.u) / r.s0;
    let H = H0 + (r.dy * (e.clientY - r.sy) * r.u) / r.s0;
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
    if (r.dx && !e.shiftKey) {
      const fixed = r.dx > 0 ? r.x0 : r.x0 + W0;
      gx = snap(r.dx > 0 ? fixed + W : fixed - W, fixed, r.dx, xs);
      if (gx !== null) W = Math.round(Math.abs(gx - fixed));
    }
    if (r.dy && !e.shiftKey) {
      const fixed = r.dy > 0 ? r.y0 : r.y0 + H0;
      gy = snap(r.dy > 0 ? fixed + H : fixed - H, fixed, r.dy, ys);
      if (gy !== null) H = Math.round(Math.abs(gy - fixed));
    }
    const fx = r.dx < 0 ? r.x0 + W0 - W : r.x0;
    const fy = r.dy < 0 ? r.y0 + H0 - H : r.y0;
    setFrameGuides([...(gx !== null ? frameGuidesAt('x', gx, [fy, fy + H]) : []), ...(gy !== null ? frameGuidesAt('y', gy, [fx, fx + W]) : [])]);
    const key = `${W}x${H}`;
    if (key === r.key) return;
    r.key = key;
    // Into grid units; the left/top edge moving out shifts the drawing inside so it stays put on the canvas.
    const w = W / r.u;
    const h = H / r.u;
    const left = r.dx < 0 ? w - r.w0 : 0;
    const top = r.dy < 0 ? h - r.h0 : 0;
    const pad1 = Math.max(w, h) * PAD_FRAC;
    setPan({
      x: r.pan0.x + r.pad0 * r.s0 - (left + pad1) * r.s0,
      y: r.pan0.y + r.pad0 * r.s0 - (top + pad1) * r.s0,
    });
    if (r.dx < 0 || r.dy < 0) {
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
  const startGuide = (axis: 'x' | 'y', index: number | null, e: React.PointerEvent) => {
    if (!onGuides) return;
    e.stopPropagation();
    e.preventDefault();
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const local = axis === 'x' ? e.clientX - box.left : e.clientY - box.top;
    setGuideDrag({ axis, index, at: screenToGuide(axis, local), out: true });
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

  // Arrow keys move the selected icon (or picked icons) by a pixel, ten with Shift, like nudging Figma frames.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!e.key.startsWith('Arrow') || e.metaKey || e.ctrlKey || selection.ids.length) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const ids = picked.length ? picked : selection.frame ? [frameAt.id] : [];
      if (!ids.length) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      const rects = [{ id: frameAt.id, x: frameAt.x, y: frameAt.y }, ...others].filter((f) => ids.includes(f.id));
      if (ids.includes(frameAt.id)) anchored.current = { x: frameAt.x + dx, y: frameAt.y + dy };
      onMoveFrames(rects.map((f) => ({ id: f.id, x: f.x + dx, y: f.y + dy })));
      // The edited icon anchors the view, so the view moves with it.
      if (ids.includes(frameAt.id)) setPan((p) => ({ x: p.x + dx * pxOnScreen, y: p.y + dy * pxOnScreen }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, picked, frameAt, others, onMoveFrames, pxOnScreen]);

  // Dragging icons, like Figma frames: press on any icon (its name or, for the others, anywhere on it) and
  // drag. Several picked icons move together; Shift keeps to a straight line; ⌥ drags out copies, leaving
  // the originals. Edges and centres snap to the other icons with red guides. Whole pixels only.
  // The view follows the edited icon by itself (the anchoring above), so this only moves icons.
  const lastLabelDown = useRef(0);
  const beginFrameDrag = (e: React.PointerEvent, start: string[]) => {
    const k = pxOnScreen;
    const sx = e.clientX;
    const sy = e.clientY;
    const altAtDown = e.altKey;
    const rects = frameRects();
    let ids = start;
    let from = new Map(rects.filter((f) => ids.includes(f.id)).map((f) => [f.id, { x: f.x, y: f.y }]));
    const statics = rects.filter((f) => !start.includes(f.id));
    const box0 = (() => {
      const mine = rects.filter((f) => ids.includes(f.id));
      const x = Math.min(...mine.map((f) => f.x));
      const y = Math.min(...mine.map((f) => f.y));
      return { x, y, w: Math.max(...mine.map((f) => f.x + f.w)) - x, h: Math.max(...mine.map((f) => f.y + f.h)) - y };
    })();
    let moved = false;
    let last = '';
    const tol = 6 / k;
    const snapAxis = (pos: number, size: number, lines: number[]) => {
      let best: number | null = null;
      for (const mine of [0, size / 2, size])
        for (const at of lines) if (Math.abs(at - pos - mine) <= tol && (best === null || Math.abs(at - pos - mine) < Math.abs(best))) best = at - pos - mine;
      return best;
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
          const hits = statics.filter((f) => {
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
      const gx =
        ev.shiftKey && !dx
          ? null
          : snapAxis(
              box0.x + dx,
              box0.w,
              statics.flatMap((f) => [f.x, f.x + f.w / 2, f.x + f.w]),
            );
      const gy =
        ev.shiftKey && !dy
          ? null
          : snapAxis(
              box0.y + dy,
              box0.h,
              statics.flatMap((f) => [f.y, f.y + f.h / 2, f.y + f.h]),
            );
      // Smart spacing, like Figma: an equal gap to a neighbour wins when it's nearer than an edge line.
      const here = { id: '', x: box0.x + dx, y: box0.y + dy, w: box0.w, h: box0.h };
      const spX = ev.shiftKey && !dx ? null : spacingSnap(here, statics, 'x', tol);
      const spY = ev.shiftKey && !dy ? null : spacingSnap(here, statics, 'y', tol);
      const useX = spX && (gx === null || Math.abs(spX.delta) < Math.abs(gx)) ? spX : null;
      const useY = spY && (gy === null || Math.abs(spY.delta) < Math.abs(gy)) ? spY : null;
      if (useX) dx += useX.delta;
      else if (gx !== null) dx = Math.round(dx + gx);
      if (useY) dy += useY.delta;
      else if (gy !== null) dy = Math.round(dy + gy);
      setFrameGuides(guidesFor(box0.x + dx, box0.y + dy).filter((g) => (g.axis === 'x' ? gx !== null && !useX : gy !== null && !useY)));
      setFrameGaps([...(useX?.marks ?? []), ...(useY?.marks ?? [])]);
      const key = `${ids.join()}|${dx},${dy}`;
      if (key === last) return;
      last = key;
      onMoveFrames(ids.map((id) => ({ id, x: from.get(id)!.x + dx, y: from.get(id)!.y + dy })));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setFrameGuides([]);
      setFrameGaps([]);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const onLabelDown = (e: React.PointerEvent) => {
    if (panning || e.button !== 0) return;
    e.stopPropagation();
    if (e.shiftKey || e.metaKey) return onPickToggle(frameAt.id);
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
    '--g-minor': String(Math.max(0, Math.min(1, (pxOnScreen - 5) / 7))),
  } as React.CSSProperties;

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
              zoomTo(scale * 2);
              setZoomOpen(false);
            }}
          >
            Zoom in <kbd>⌘+</kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              zoomTo(scale / 2);
              setZoomOpen(false);
            }}
          >
            Zoom out <kbd>⌘−</kbd>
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
      onGuides?.({ ...guides, [guideDrag.axis]: list });
      setGuideDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  });

  // The Motvin icons button on a picked, empty artboard (shown on its name row).
  const frameAction = !emptyBoard && !activeFree && doc.shapes.length === 0 && (frameOn || picked.includes(frameAt.id)) && vw * scale >= 80;

  return (
    <div className="mvs-stage" style={canvasBg ? ({ '--mvs-stage': canvasBg } as CSSProperties) : undefined}>
      <div
        ref={boxRef}
        className={`mvs-viewport${panning ? ' is-panning' : ''}${tool === 'artboard' ? ' is-artboard' : ''}${emptyBoard ? ' is-board-empty' : ''}${showGrid ? ' has-grid' : ''}`}
        style={canvasBg ? ({ color: ink, '--mvs-ink': ink } as CSSProperties) : undefined}
        onPointerDownCapture={onDownCapture}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {/* The pixel grid's own layer: its zoom and pan values used to sit on the whole canvas, and since every element
            inside inherits them, each zoom or pan step restyled all of them (thousands, in a big file). */}
        {showGrid && <div className="mvs-grid" style={canvasGrid} aria-hidden="true" />}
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
                  <g key={`${axis}${i}`} className={`mvs-guide is-${axis}`} onPointerDown={(e) => startGuide(axis, i, e)}>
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
          {others.map((f) => (
            <div
              key={f.id}
              className={`mvs-frame-other${f.free ? ' is-free' : ''}${picked.includes(f.id) ? ' is-picked' : ''}`}
              style={
                {
                  left: pad * scale + (f.x - frameAt.x) * pxOnScreen,
                  top: pad * scale + (f.y - frameAt.y) * pxOnScreen,
                  width: f.w * pxOnScreen,
                  height: f.h * pxOnScreen,
                  // Its pixel grid (see .mvs-grid): set here, not on the whole canvas.
                  '--g-unit': canvasGrid['--g-unit' as keyof CSSProperties],
                  '--g-minor': canvasGrid['--g-minor' as keyof CSSProperties],
                } as CSSProperties
              }
              onPointerDown={(e) => {
                if (panning || e.button !== 0) return;
                if (f.free) {
                  // A free layer is only its drawing: a press beside it reaches what's underneath.
                  const hit = DRAW_TOOLS.includes(tool) ? null : layerAt(f.source, e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);
                  if (!hit) {
                    const el = e.currentTarget;
                    el.style.pointerEvents = 'none';
                    const below = document.elementFromPoint(e.clientX, e.clientY);
                    el.style.pointerEvents = '';
                    below?.dispatchEvent(new PointerEvent('pointerdown', e.nativeEvent));
                    e.stopPropagation();
                    return;
                  }
                  e.stopPropagation();
                  onActivate(f.id);
                  onSelect({ ids: hit, point: null });
                  return;
                }
                e.stopPropagation();
                if (e.shiftKey || e.metaKey) return onPickToggle(f.id);
                if (picked.length > 1 && picked.includes(f.id)) return beginFrameDrag(e, picked);
                // A press on its name counts as the first half of a double-click: the second lands on the
                // same spot (now the edited icon's name) and renames it.
                if ((e.target as Element).closest('.mvs-frame-label')) lastLabelDown.current = e.timeStamp;
                // On a shape: one click opens the artboard and picks that layer, like Figma.
                const hit = (e.target as Element).closest('.mvs-frame-label')
                  ? null
                  : layerAt(f.source, e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);
                onActivate(f.id);
                if (hit) return onSelect({ ids: hit, point: null });
                // Press and drag moves it straight away, like a Figma frame.
                beginFrameDrag(e, [f.id]);
              }}
              onPointerEnter={() => setHoverFrame(f.id)}
              onPointerLeave={() => setHoverFrame((h) => (h === f.id ? null : h))}
            >
              {!f.free && (
                <span
                  className="mvs-frame-label"
                  style={{ maxWidth: f.w * pxOnScreen }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setRenameNext(true);
                  }}
                >
                  {f.name}
                </span>
              )}
              {(() => {
                // Its preview background and app icon mask show here too, as on the open artboard.
                const rootTag = /<svg\b[^>]*>/i.exec(f.source)?.[0] ?? '';
                const note = (k: string) => new RegExp(`\\s${k}="([^"]*)"`).exec(rootTag)?.[1];
                const bg = note(PREVIEW_BG);
                const vb = (note('viewBox') ?? `0 0 ${f.w} ${f.h}`).split(/[\s,]+/).map(Number);
                const mask = maskPreview(note(PREVIEW_MASK), vb[0], vb[1], vb[2], vb[3]);
                // Its layout grids show too (⌃G), as Figma shows every frame's.
                const grids = showLayout && !f.free ? parseLayout(note(LAYOUT_ATTR)) : [];
                return (
                  <>
                    {bg && /^#[0-9a-f]{3,8}$/i.test(bg) && <div className="mvs-frame-other-bg" style={{ background: bg }} />}
                    {/* eslint-disable-next-line @next/next/no-img-element -- an inline SVG preview, not a photo */}
                    <img src={svgImage(f.source, ink)} alt="" draggable={false} />
                    {grids.length > 0 && (
                      <svg className="mvs-frame-other-mask" viewBox={vb.join(' ')} preserveAspectRatio="none" aria-hidden="true">
                        <LayoutGrids list={grids} x={vb[0]} y={vb[1]} w={vb[2]} h={vb[3]} unit={vb[2] / Math.max(1, f.w * pxOnScreen)} />
                      </svg>
                    )}
                    {mask && (
                      <svg className="mvs-frame-other-mask" viewBox={vb.join(' ')} preserveAspectRatio="none" aria-hidden="true">
                        <path className="mvs-mask-preview" d={mask.cut} fillRule="evenodd" />
                        {mask.safe && <path className="mvs-mask-safe" d={mask.safe} fill="none" vectorEffect="non-scaling-stroke" />}
                      </svg>
                    )}
                  </>
                );
              })()}
            </div>
          ))}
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
          {picked.includes(frameAt.id) && (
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
            measureTo={measureTo}
            cropGhost={cropGhost}
            onCropScale={onCropScale}
            gradHandles={gradHandles}
            scaleTool={scaleTool}
            showLayout={showLayout}
            showComb={showComb}
            doc={doc}
            selection={selection}
            tool={panning ? 'hand' : tool}
            width={canvasW}
            height={canvasH}
            showGrid={showGrid}
            showPoints={showPoints}
            onSelect={onSelect}
            onBeginEdit={onBeginEdit}
            onDrawn={onDrawn}
            onMoved={
              onDropLayers ? (ids, p) => onDropLayers(ids, [frameAt.x + ((p[0] - vx) * iconPx) / vw, frameAt.y + ((p[1] - vy) * iconPx) / vw]) : undefined
            }
            vectorTool={vectorTool}
            onEnterVector={onEnterVector}
            onMakeComponent={onMakeComponent}
            showKeylines={showKeylines}
            splitGuide={splitGuide}
            onLive={onLive}
            onPenClick={onPenClick}
            onPenBend={onPenBend}
            penFrom={penFrom}
            pixelSnap={pixelSnap}
            onTextClick={onTextClick}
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

        {outOfView && (
          <div className="mvs-oov" onPointerDown={(e) => e.stopPropagation()}>
            <span>The icon is out of view.</span>
            <button type="button" onClick={fit}>
              Show
            </button>
          </div>
        )}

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

/**
 * The layer under a point of another artboard's picture: the topmost shape there, lifted to its top-level group
 * (as a first click picks in Figma). Gives the shape ids to select, or null over empty space.
 */
function layerAt(source: string, rect: DOMRect, cx: number, cy: number): number[] | null {
  const d = parseSvg(source);
  if (!d.root || !rect.width || !rect.height) return null;
  const [vx, vy, vw, vh] = viewBoxOf(d);
  const x = vx + ((cx - rect.left) / rect.width) * vw;
  const y = vy + ((cy - rect.top) / rect.height) * vh;
  const shape = [...d.shapes].reverse().find((n) => {
    if (isLocked(d, n) || attr(n, 'visibility') === 'hidden') return false;
    const b = selectionBounds(d, [n.id]);
    return !!b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
  });
  if (!shape) return null;
  let top = shape;
  while (top.parent !== null && d.nodes[top.parent].parent !== null) top = d.nodes[top.parent];
  return top.id === shape.id ? [shape.id] : shapesWithin(d, top);
}

/** The drawing tools that also draw on the open canvas, outside every artboard. */
const DRAW_TOOLS: readonly Tool[] = ['rect', 'ellipse', 'line', 'polygon', 'star', 'roundrect', 'arc', 'spiral', 'grid', 'polar'];
