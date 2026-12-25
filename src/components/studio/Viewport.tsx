'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { VectorTool } from './VectorLayer';
import type { splitPreview } from '@/lib/studio/edit';
import type { Point } from '@/lib/studio/pathData';
import { resizeArtboard, selectionBounds } from '@/lib/studio/edit';
import { spacingSnap, type GapMark } from '@/lib/studio/frames';
import { shapeHandles } from '@/lib/studio/shapes';
import { fmt } from '@/lib/studio/pathData';
import { attr, isLocked, viewBoxOf, type SvgDoc } from '@/lib/studio/svgDoc';
import { RenameLabel } from './RenameLabel';
import type { TypingState } from './TextTyping';
import { EMPTY_SELECTION, FRAME_SELECTION, PAD_FRAC, StudioCanvas, type Selection, type Tool } from './StudioCanvas';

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
  /** Where the breadcrumb's first step goes. */
  /** Breadcrumb back to where the editor was opened from; only when opened from the icon library. */
  home?: { href: string; label: string } | null;
  /** Where the icon being edited sits among the others, in icon pixels. */
  frameAt: { id: string; x: number; y: number };
  /** The file's other icons, drawn beside it like Figma frames; click one to edit it. */
  others: OtherFrame[];
  onActivate: (id: string) => void;
  onMoveFrame: (id: string, x: number, y: number) => void;
  /** Icons picked together (drag-box from empty canvas, Shift-click); dragging one moves them all. */
  picked: string[];
  onPick: (ids: string[]) => void;
  onPickToggle: (id: string) => void;
  onMoveFrames: (moves: { id: string; x: number; y: number }[]) => void;
  /** ⌥-drag: puts copies of these icons on the same spot and returns their ids (in the same order). */
  onCopyFrames?: (ids: string[]) => string[];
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
  /** Text being typed on the canvas (logos). */
  typing?: TypingState | null;
  /** Bumped by View → Zoom to fit. */
  fitSignal: number;
  /** The Edit / Code / Assets switch, at the toolbar's right end like Figma's mode buttons. */
  modes?: ReactNode;
  /** A shape tool finished drawing. */
  onDrawn?: (ids: number[]) => void;
  /** Vector edit mode: its tool, the way in (double-click a shape), and its bar over the toolbar. */
  vectorTool?: VectorTool | null;
  onEnterVector?: () => void;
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

export type OtherFrame = { id: string; name: string; source: string; x: number; y: number; w: number; h: number };

/** An icon's SVG as an image address (an <img> never runs anything inside the SVG). */
const svgImage = (source: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;

export function Viewport({
  doc,
  name,
  onRename,
  home,
  frameAt,
  others,
  onActivate,
  onMoveFrame,
  picked,
  onPick,
  onPickToggle,
  onMoveFrames,
  onCopyFrames,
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
  typing,
  fitSignal,
  modes,
  zoomSlot,
  onDrawn,
  vectorTool,
  onEnterVector,
  vectorBar,
  showKeylines,
  splitGuide,
}: Props) {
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
  const pad = Math.max(vw, vh) * PAD_FRAC;
  const canvasW = (vw + pad * 2) * scale;
  const canvasH = (vh + pad * 2) * scale;
  const iconPx = (doc.root && parseFloat(attr(doc.root, 'width') ?? '')) || vw;
  const percent = Math.round(((scale * vw) / iconPx) * 100);
  /** Screen px per icon pixel: the zoom every icon on the canvas shares. */
  const pxOnScreen = (scale * vw) / iconPx;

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

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // When the area changes size (a side panel is dragged, the window resizes) keep the canvas
    // where it sits relative to the centre, like Figma, instead of pinning it to the left edge.
    let last: { w: number; h: number } | null = null;
    const observer = new ResizeObserver(([entry]) => {
      const next = { w: entry.contentRect.width, h: entry.contentRect.height };
      if (last && last.w > 0) {
        const dx = (next.w - last.w) / 2;
        const dy = (next.h - last.h) / 2;
        if (dx || dy) setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
      }
      last = next;
      setSize(next);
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
        const dx = (frameAt.x - prev.x) * prev.k;
        const dy = (frameAt.y - prev.y) * prev.k;
        view.current = { ...prev, x: frameAt.x, y: frameAt.y, pan: { x: pan.x + dx, y: pan.y + dy } };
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

  /** Zooms to `next` keeping the point under (cx, cy) still. */
  const zoomTo = useCallback(
    (next: number, cx = size.w / 2, cy = size.h / 2) => {
      const clamped = Math.min(Math.max(next, 0.05), 400);
      setPan((p) => ({
        x: cx - (cx - p.x) * (clamped / scale),
        y: cy - (cy - p.y) * (clamped / scale),
      }));
      setScale(clamped);
    },
    [scale, size.w, size.h],
  );

  // Wheel: scroll pans, ⌘/Ctrl + scroll (and trackpad pinch) zooms. Needs a non-passive listener.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const rect = el.getBoundingClientRect();
        zoomTo(scale * Math.exp(-e.deltaY * 0.01), e.clientX - rect.left, e.clientY - rect.top);
      } else {
        setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [scale, zoomTo]);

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
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          zoomTo(scale * 1.25);
        } else if (e.key === '-') {
          e.preventDefault();
          zoomTo(scale / 1.25);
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
  const frameOn = !!selection.frame;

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
      // Started on empty canvas: like Figma, the box selects the icons (frames) it touches, even just one.
      // A box started inside an icon picks that icon's shapes instead.
      if (m.outside) {
        const ox = pan.x + pad * scale;
        const oy = pan.y + pad * scale;
        const [X1, Y1] = [(box.x - ox) / pxOnScreen + frameAt.x, (box.y - oy) / pxOnScreen + frameAt.y];
        const [X2, Y2] = [(box.x + box.w - ox) / pxOnScreen + frameAt.x, (box.y + box.h - oy) / pxOnScreen + frameAt.y];
        const touched = frameRects()
          .filter((f) => f.x <= X2 && f.x + f.w >= X1 && f.y <= Y2 && f.y + f.h >= Y1)
          .map((f) => f.id);
        const ids = [...m.keepFrames, ...touched.filter((id) => !m.keepFrames.includes(id))];
        if (ids.length > 1) {
          if (ids.join() !== picked.join()) onPick(ids);
          if (selection.ids.length || selection.frame) onSelect(EMPTY_SELECTION);
          return;
        }
        if (picked.length) onPick([]);
        // Just one icon touched: it becomes the selected frame (opening it if it's another icon).
        if (ids.length === 1) {
          if (ids[0] !== frameAt.id) onActivate(ids[0]);
          else if (!selection.frame || selection.ids.length) onSelect(FRAME_SELECTION);
          return;
        }
        if (selection.ids.length || selection.frame) onSelect(EMPTY_SELECTION);
        return;
      }
      // Drag-select, like Figma: every shape the box touches gets selected.
      const toVb = (sx: number, sy: number) => [(sx - pan.x) / scale - pad + vx, (sy - pan.y) / scale - pad + vy];
      const [x1, y1] = toVb(box.x, box.y);
      const [x2, y2] = toVb(box.x + box.w, box.y + box.h);
      // Points are always on show, so the box picks the points inside it (only the selected shapes' points
      // when shapes are selected, like editing a vector in Figma). No points inside → it selects shapes.
      const pool = m.editing.length ? m.editing : doc.shapes.filter((n) => !isLocked(doc, n)).map((n) => n.id);
      {
        const points = pool.flatMap((id) =>
          doc.nodes[id]
            ? shapeHandles(doc.nodes[id])
                .filter((h) => h.kind === 'point' && h.at[0] >= x1 && h.at[0] <= x2 && h.at[1] >= y1 && h.at[1] <= y2)
                .map((h) => ({ id, key: h.key }))
            : [],
        );
        const owners = m.editing.length ? m.editing : [...new Set(points.map((p) => p.id))];
        if (points.length || m.editing.length) {
          const sig = points.map((p) => `${p.id}:${p.key}`).join(',');
          const cur = (selection.points ?? (selection.point ? [selection.point] : [])).map((p) => `${p.id}:${p.key}`).join(',');
          if (sig !== cur || selection.ids.join() !== owners.join()) {
            onSelect({ ids: owners, point: points[0] ?? null, points: points.length > 1 ? points : undefined });
          }
          return;
        }
      }
      const hit = doc.shapes
        .filter((n) => {
          if (isLocked(doc, n)) return false;
          const b = selectionBounds(doc, [n.id]);
          return b && b[0] <= x2 && b[2] >= x1 && b[1] <= y2 && b[3] >= y1;
        })
        .map((n) => n.id);
      const ids = [...m.keep, ...hit.filter((id) => !m.keep.includes(id))];
      if (ids.length !== selection.ids.length || ids.some((id, i) => id !== selection.ids[i])) onSelect({ ids, point: null });
    }
  };
  const onUp = () => {
    panRef.current = null;
    marqueeRef.current = null;
    setMarquee(null);
  };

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
  const [frameGuides, setFrameGuides] = useState<FrameGuide[]>([]);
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
              zoomTo(scale * 1.25);
              setZoomOpen(false);
            }}
          >
            Zoom in <kbd>⌘+</kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              zoomTo(scale / 1.25);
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

  return (
    <div className="mvs-stage">
      {home && (
        <div className="mvs-crumbs">
          <Link href={home.href} className="mvs-crumb">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <rect x="4" y="4" width="7" height="7" rx="2" />
              <rect x="13" y="4" width="7" height="7" rx="2" />
              <rect x="4" y="13" width="7" height="7" rx="2" />
              <rect x="13" y="13" width="7" height="7" rx="2" />
            </svg>
            {home.label}
          </Link>
          <span className="mvs-crumb-sep">›</span>
          <span className="mvs-crumb is-current">
            <FrameGlyph />
            {name}
          </span>
        </div>
      )}

      <div
        ref={boxRef}
        className={`mvs-viewport${panning ? ' is-panning' : ''}${showGrid ? ' has-grid' : ''}`}
        style={canvasGrid}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {marquee && <div className="mvs-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
        {showRulers && size.w > 0 && <Rulers width={size.w} height={size.h} origin={rulerOrigin} unit={pxOnScreen} mark={rulerMark()} />}
        <div className="mvs-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}>
          {others.map((f) => (
            <div
              key={f.id}
              className={`mvs-frame-other${picked.includes(f.id) ? ' is-picked' : ''}`}
              style={{
                left: pad * scale + (f.x - frameAt.x) * pxOnScreen,
                top: pad * scale + (f.y - frameAt.y) * pxOnScreen,
                width: f.w * pxOnScreen,
                height: f.h * pxOnScreen,
              }}
              onPointerDown={(e) => {
                if (panning || e.button !== 0) return;
                e.stopPropagation();
                if (e.shiftKey || e.metaKey) return onPickToggle(f.id);
                if (picked.length > 1 && picked.includes(f.id)) return beginFrameDrag(e, picked);
                // A press on its name counts as the first half of a double-click: the second lands on the
                // same spot (now the edited icon's name) and renames it.
                if ((e.target as Element).closest('.mvs-frame-label')) lastLabelDown.current = e.timeStamp;
                onActivate(f.id);
                // Press and drag moves it straight away, like a Figma frame.
                beginFrameDrag(e, [f.id]);
              }}
              onPointerEnter={() => setHoverFrame(f.id)}
              onPointerLeave={() => setHoverFrame((h) => (h === f.id ? null : h))}
            >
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
              {/* eslint-disable-next-line @next/next/no-img-element -- an inline SVG preview, not a photo */}
              <img src={svgImage(f.source)} alt="" draggable={false} />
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
          <div
            className={`mvs-frame-label${frameOn || picked.includes(frameAt.id) ? ' is-on' : ''}`}
            style={{ left: pad * scale, top: pad * scale - 22, maxWidth: vw * scale }}
            onPointerDown={onLabelDown}
          >
            <RenameLabel value={name} onRename={onRename} autoEdit={renameNext} onAutoEdit={() => setRenameNext(false)} />
          </div>
          <StudioCanvas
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
            vectorTool={vectorTool}
            onEnterVector={onEnterVector}
            showKeylines={showKeylines}
            splitGuide={splitGuide}
            onLive={onLive}
            onPenClick={onPenClick}
            onPenBend={onPenBend}
            penFrom={penFrom}
            pixelSnap={pixelSnap}
            onTextClick={onTextClick}
            typing={typing}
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
        <nav className="mvs-toolbar" aria-label="Tools" onPointerDown={(e) => e.stopPropagation()}>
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

function FrameGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M8 3v18M16 3v18M3 8h18M3 16h18" />
    </svg>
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
}: {
  width: number;
  height: number;
  origin: { x: number; y: number };
  unit: number;
  mark: { x1: number; y1: number; x2: number; y2: number } | null;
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
      <svg className="mvs-ruler is-top" width={width} height={RULER}>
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
      <svg className="mvs-ruler is-left" width={RULER} height={height}>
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
