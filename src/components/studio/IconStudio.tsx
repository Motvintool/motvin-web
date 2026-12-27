'use client';

import { constructionCircle } from '@/lib/studio/construct';
import { layoutValue, scaleLayout, withLayout, type LayoutGrid } from '@/lib/studio/layoutGrid';
import { THEME_OPTIONS, iconInk, useStudioTheme } from '@/lib/studio/theme';
import { useRouter } from 'next/navigation';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAuthModal } from '@/components/shared/AuthModal';
import { useOwner } from '@/components/studio-home/common';
import {
  blankIcon,
  createFile,
  createProject,
  listProjects,
  readSettings,
  updateFile,
  type StudioFrame,
  type StudioPage,
  type StudioProject,
  type StudioTool,
} from '@/lib/studio/files';
import { toDataUrl, toPngDataUrl } from '@/lib/render/editor';
import { DEFAULT_LOOK, EXPORT_ATTR, exportAssets, exportRowsOf, exportRowsValue, pngOf, type ExportRow } from '@/lib/studio/assets';
import {
  addPath,
  appendPoint,
  convertToPath,
  deleteNodes,
  fitArtboard,
  addShape,
  setSelectionBox,
  hugFree,
  deletePoint,
  deletePoints,
  closePath,
  dropLonePath,
  penBend,
  movePointsIn,
  flipNodes,
  joinNodes,
  setAttrsOn,
  moveHandleIn,
  splitNode,
  translateNodes,
  iconSize,
  setSize,
  setRootAttr,
} from '@/lib/studio/edit';
import { fmt, parsePath, type Point } from '@/lib/studio/pathData';
import { appendShapes, freehandD, mirrorPoints, smoothD } from '@/lib/studio/draw';
import {
  addVariable,
  bindEffect,
  bindProp,
  bindVariable,
  fxLinks,
  layersUsing,
  modesAt,
  ownModes,
  setNodeMode,
  shiftFxLinks,
  variableUses,
  boundVariable,
  detachVariable,
  emptyVariables,
  modesOf,
  refreshVariables,
  setArtboardMode,
  unlinkChanged,
  type Variables,
} from '@/lib/studio/variables';
import { VariablesManager, type VarTools } from './VariablesUI';
import { distortShapes, knifeCut, makeCompound, pathfinder, type Pathfinder } from '@/lib/studio/pathfx';
import {
  applyColourStyle,
  colourStyleOf,
  detachColourStyle,
  newStyleId,
  restyleColour,
  restylePicture,
  styleFillsOf,
  stylePictureOf,
  topFill,
  TEXT_STYLE_ATTR,
  textsWithStyle,
  withTextStyle,
  applyEffectStyle,
  effectStyleOf,
  restyleEffects,
  styleEffectsOf,
  EFFECT_STYLE_ATTR,
  type EffectStyle,
  type ColourStyle,
  type TextStyle,
} from '@/lib/studio/styles';
import { pasteAsInstances, rekeyMains, resetInstance, restoreMain, swapInstance, mastersOf, type Masters } from '@/lib/studio/symbols';
import { deleteOrHide, detachSymbol, duplicateOrInstance, mainOf, makeSymbol, placeInstance, refreshSymbols, symbolOf } from '@/lib/studio/symbols';
import { GUIDES_ATTR, guidesValue } from '@/lib/studio/guides';
import { blendSteps, fillOf, halftone, offsetRings, sunburst } from '@/lib/studio/effects';
import { addArrowheads, alignStroke, brushAlong, meshFill, patternFill, recolour, setBlend } from '@/lib/studio/paint';
import {
  addLive,
  expandLive,
  liveGroupOf,
  refreshLive,
  removeLive,
  maskByBottom,
  setLiveAt,
  type LiveEffect,
  repeatGrid,
  selectSame,
  skewShapes,
  transformEach,
  warpShapes,
} from '@/lib/studio/warp';
import { imageAngle, shapeHandles, shapeToPathData } from '@/lib/studio/shapes';
import { continueFrom, joinEnds, openEnds } from '@/lib/studio/points';
import { hidePictures, showPictures } from '@/lib/studio/pictureKeys';
import { CODE_FORMATS, codeFor, componentName, decodeValue, exportSvg, slugName, studioHref, type CodeFormat } from '@/lib/studio/share';
import {
  appendToRootEdit,
  insertAfterEdit,
  applyEdits,
  attr,
  inherited,
  setAttrEdit,
  isLocked,
  NAME_ATTR,
  nameLayers,
  parseSvg,
  removeNodeEdit,
  SHAPE_TAGS,
  viewBoxOf,
  type SvgDoc,
  type SvgNode,
} from '@/lib/studio/svgDoc';
import { fillLayers } from '@/lib/studio/fills';
import { convertToStroke, strokeTargets } from '@/lib/studio/centerline';
import { prettifySvg, tidySvg } from '@/lib/studio/tidy';
import {
  CanvasPanel,
  PictureSection,
  EditPanel,
  LOGO_GROUPS,
  LogoGroupPanel,
  type LogoGroup,
  type PictureTools,
  ModeSwitch,
  type LogoTools,
  type LogoAction,
  type LogoOpts,
  type PanelMode,
  type StyleTools,
} from './EditPanel';
import { gradientOf, mirrorCopy, repeatAround, setGradient } from '@/lib/studio/logo';
import { imageLayerData, isImageFile, layerPixels, placeImage, referencePixels, type Reference } from '@/lib/studio/reference';
import {
  addImageRect,
  anchorTiles,
  cropFor,
  fillBox,
  fillWithImage,
  imageFillOf,
  picturePlacement,
  turnTransform,
  updateImageFill,
  bringPictureFill,
  dropUnusedPictures,
  followPins,
  imageDefsFor,
  pinTurnedPictures,
  syncFillBoxes,
  upgradeImageLayers,
} from '@/lib/studio/imageFill';

/** `layer`: a picture in the shape's fill stack, by its place there (null: the shape's own fill). */
type CropBase = { id: number; layer: number | null; box: [number, number, number, number]; picture: [number, number, number, number] };
/** The shape being cropped and the node holding the picture (itself, or a layer of its fill stack). */
function cropNodes(d: SvgDoc, id: number, layer: number | null): { shape: SvgNode; pic: SvgNode } | null {
  const shape = d.nodes[id];
  if (!shape) return null;
  if (layer === null) return { shape, pic: shape };
  const l = fillLayers(d, shape)?.[layer];
  return l ? { shape, pic: d.nodes[l.id] } : null;
}
/** Where a cropped picture's shape and whole picture are now: what the next crop drag starts from. */
function cropBase(source: string, id: number, layer: number | null = null): CropBase | null {
  const d = parseSvg(source);
  const t = cropNodes(d, id, layer);
  const f = t ? imageFillOf(d, t.pic) : null;
  const box = t ? fillBox(t.shape) : null;
  return f && box ? { id, layer, box, picture: picturePlacement(f, box) } : null;
}
import { roundTraced, traceImage, traceSize, type TraceOptions } from '@/lib/studio/trace';
import { addText, circlePath, DEFAULT_TEXT, loadFont, outlineText, setText, TEXT_ATTR, textOf } from '@/lib/studio/text';
import type { TypingState } from './TextTyping';
import { AssetsPanel, LayerExport } from './AssetsPanel';
import { scaleLooks } from '@/lib/studio/scaleTool';
import { paintOpen, paintOpenServer, subscribePaintOpen } from './paintEditing';
import { PlaceImage } from './PlaceImage';
import { isPastableSvg, pasteShapes, shapesToSvg } from '@/lib/studio/clipboard';
import { booleanShapes, loadPaper, offsetPath, outlineStroke, type BooleanOp } from '@/lib/studio/boolean';
import { BOOL_OFF_ATTR, boolGroupOf, boolInsidePick, boolOf, flattenBool, makeBoolGroup, refreshBool, releaseBool } from '@/lib/studio/boolLive';
import { simplifyPaths } from '@/lib/studio/regions';
import { pixelFit } from '@/lib/studio/vector';
import { VectorBar } from './VectorBar';
import { alignFrames, distributeFrames, framesBounds, placeFrames, tidyFrames, type FrameBox, type FrameMove } from '@/lib/studio/frames';
import type { VectorTool } from './VectorLayer';
import {
  alignNodes,
  groupNodes,
  moveNodesTo,
  distributeNodes,
  renameCopies,
  selectionBounds,
  reorderNodes,
  markCutSpot,
  parentPick,
  selectedLayer,
  pickedLayers,
  siblingPick,
  setLocked,
  splitPreview,
  ungroupNodes,
  shapesWithin,
  wholeGroupShapes,
  type LayerOrder,
} from '@/lib/studio/edit';
import { AppMenu, ContextMenu, ToolIcon, type Menu, type MenuItem } from './MenuBar';
import { ArtboardPresets } from './ArtboardPresets';
import { CopyButton } from './CopyButton';
import { LayersPanel, layerIconTag, layerNames } from './LayersPanel';
import { BatchRename } from './BatchRename';
import { ShortcutsPanel } from './ShortcutsPanel';
import { PerformancePanel } from './PerformancePanel';
import { VersionHistory } from './VersionHistory';
import { saveVersion, type FileVersion } from '@/lib/studio/versions';
import { PanelResizer, useSavedPanelWidths } from './PanelResizer';
import { highlight, SourceEditor, type Mark } from './SourceEditor';
import { DRAW_TOOLS, EMPTY_SELECTION, FRAME_SELECTION, snapStep, type Selection, type Tool } from './StudioCanvas';
import type { DrawKind as ShapeKind } from '@/lib/studio/edit';
import { TitlePopover } from './TitlePopover';
import { Viewport, type ToolItem } from './Viewport';

/**
 * Motvin Icons Studio: open, edit and manage one icon.
 *
 * The SVG source string is the whole state of the icon. The canvas, the Source
 * tab, colours and code all read from it, every action writes a new string,
 * and undo is a stack of strings.
 */

/** What Copy properties carries: fill, line and their settings (opacity is added on its own). */
const LOOK_ATTRS = ['fill', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray'];

const STARTER = `<svg
  xmlns="http://www.w3.org/2000/svg"
  width="24"
  height="24"
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
>
  <rect x="4" y="4" width="16" height="16" rx="4" />
  <path d="M12 8v8" />
  <path d="M8 12h8" />
</svg>`;

/** A new empty icon at the size and stroke chosen in Settings (read when it is made, not during render). */
const newBlank = () => {
  const { defaultSize, defaultStroke } = readSettings();
  return blankIcon(defaultSize, defaultStroke);
};

/** A blank artboard of any size (the Artboard tool and its presets). */
/** A variant's set name: "Arrow / 24" → "Arrow". */
function variantBase(name: string): string {
  return name.split(' / ')[0].trim() || name;
}

const blankBoard = (w: number, h: number) =>
  newBlank()
    .replace(/\bwidth="[^"]*"/, `width="${w}"`)
    .replace(/\bheight="[^"]*"/, `height="${h}"`)
    .replace(/viewBox="[^"]*"/, `viewBox="0 0 ${w} ${h}"`);

/**
 * Deleting the last artboard leaves an empty canvas, like a Figma page: a blank artboard stays behind, unseen and
 * marked with this, until you draw on it or add an artboard.
 */
const EMPTY_BOARD = 'data-mvs-empty';
const isEmptyBoard = (source: string) => /^\s*<svg\b[^>]*\sdata-mvs-empty="1"/.test(source);

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
const noSubscribe = () => () => {};

/** Shapes that become paths for point editing (a double-click converts them). */
const SHAPE_ONLY_TAGS = new Set(['rect', 'circle', 'ellipse', 'line', 'polygon', 'polyline']);

function download(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function textHref(text: string, type: string) {
  return URL.createObjectURL(new Blob([text], { type }));
}

/** A file from the Studio's file store: the editor saves back to it as you work. */
export type StudioFileRef = {
  id: string;
  owner: string;
  source: string;
  /** Every icon on the file's canvas (missing on one-icon files). */
  frames?: StudioFrame[];
  name: string;
  projectId?: string | null;
  showGrid: boolean;
  showPoints: boolean;
  /** Icon or logo (files made before logos are icons). */
  tool?: StudioTool;
  /** A logo's saved colours. */
  swatches?: string[];
  colourStyles?: ColourStyle[];
  variables?: Variables;
  textStyles?: TextStyle[];
  effectStyles?: EffectStyle[];
  /** A placed picture to draw or trace over. */
  reference?: Reference | null;
  /** Figma's pages (missing on one-page files) and the one open. */
  pages?: StudioPage[];
  pageId?: string;
};

/** One undo step: the whole file as it was (every icon, its name and place) and which icon was open. Like Figma, one
 * history covers the file: drawing, adding, deleting, moving and renaming icons all undo in order. */
/** One undo step: the file, the open icon, and what was picked then (undo brings the picking back too, like Figma). */
type Snapshot = { frames: StudioFrame[]; activeId: string; selection?: Selection; variables?: Variables; pages?: StudioPage[]; pageId?: string };
/**
 * Undo keeps each picture once: in a history step a picture's embedded data is a short key into this store, so a
 * big photo isn't copied into every step (Figma keeps one copy of an image too).
 */
// Kept on the page, not the module, so a hot reload (dev) doesn't lose pictures the undo history still points at.
const picStore = ((globalThis as { __mvsPics?: { key: Map<string, string>; data: Map<string, string> } }).__mvsPics ??= { key: new Map(), data: new Map() });
const PIC_KEY = picStore.key;
const PIC_DATA = picStore.data;
const PIC_RE = /data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*/g;
const packPics = (src: string) =>
  src.length < 4096 || !src.includes('data:image/')
    ? src
    : src.replace(PIC_RE, (d) => {
        let k = PIC_KEY.get(d);
        if (!k) {
          k = `mvs-pic:${PIC_KEY.size + 1}`;
          PIC_KEY.set(d, k);
          PIC_DATA.set(k, d);
        }
        return k;
      });
const unpackPics = (src: string) => (src.includes('mvs-pic:') ? src.replace(/mvs-pic:\d+/g, (k) => PIC_DATA.get(k) ?? k) : src);
const packFrames = (frames: StudioFrame[]) => frames.map((f) => (f.source.length < 4096 ? f : { ...f, source: packPics(f.source) }));
const unpackFrames = (frames: StudioFrame[]) => frames.map((f) => (f.source.includes('mvs-pic:') ? { ...f, source: unpackPics(f.source) } : f));
const PHONE = '(max-width: 640px)';
const subscribePhone = (on: () => void) => {
  const q = window.matchMedia(PHONE);
  q.addEventListener('change', on);
  return () => q.removeEventListener('change', on);
};
const phoneNow = () => window.matchMedia(PHONE).matches;
const freshHistory = () => ({ past: [] as Snapshot[], future: [] as Snapshot[], lastKey: null as string | null, lastAt: 0 });
const newFrameId = () => `icon-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** What the file store keeps, as one string, to tell whether anything changed since the last save. */
const saveKey = (fileName: string, frames: StudioFrame[], pages: StudioPage[], pageId: string) => JSON.stringify([fileName, frames, pages, pageId]);
/** Where the canvas is on screen (for the middle of the view). */
const boxRefOfViewport = () => (typeof document === 'undefined' ? null : (document.querySelector('.mvs-viewport')?.getBoundingClientRect() ?? null));
const newPageId = () => `page-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** A one-page file's page, as Figma names it. */
const firstPage = (): StudioPage => ({ id: 'page-1', name: 'Page 1', frames: [] });

type SaveState = 'saved' | 'saving' | 'error';

export function IconStudio({ initialValue, initialName, file }: { initialValue: string | null; initialName: string | null; file?: StudioFileRef }) {
  const { theme, resolved: shade, setTheme } = useStudioTheme();

  // A clicked tool hides its tip until the pointer leaves it, like Figma.
  useEffect(() => {
    const down = (e: PointerEvent) => (e.target as Element | null)?.closest?.('.mvs-tool, .mvs-mode button')?.classList.add('is-tipless');
    const out = (e: PointerEvent) => {
      const tool = (e.target as Element | null)?.closest?.('.mvs-tool, .mvs-mode button');
      if (tool && !tool.contains(e.relatedTarget as Node | null)) tool.classList.remove('is-tipless');
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerout', out, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerout', out, true);
    };
  }, []);
  const [source, setSource] = useState(() => {
    if (file) return nameLayers(file.frames?.[0]?.source ?? file.source);
    const decoded = decodeValue(initialValue);
    return nameLayers(decoded ? prettifySvg(decoded) : STARTER);
  });
  const [name, setName] = useState(() => {
    if (file?.frames?.[0]?.name) return file.frames[0].name;
    const named = slugName(file?.name || initialName || (initialValue ? 'icon' : 'motvin-icon'));
    // A new, unnamed file's first icon is Icon 1, like Figma's Frame 1.
    return named === 'untitled' ? 'Icon 1' : named;
  });
  // Like Figma frames: one file holds several icons side by side. The one being edited lives in
  // `source`/`name` (with its own undo history); the others wait in `frames` until you pick them.
  const [fileName, setFileName] = useState(() => file?.name ?? '');
  // The browser tab follows the file's name as you rename it (the page title only knew the name it opened with).
  useEffect(() => {
    if (file) document.title = `${fileName.trim() || 'Untitled'} · Motvin Studio`;
  }, [file, fileName]);
  const [projectId, setProjectId] = useState(() => file?.projectId ?? null);

  // Icon or logo: a logo is a free canvas, so nothing snaps to the pixel grid.
  const [kind, setKind] = useState<StudioTool>(() => file?.tool ?? 'icon');
  const [swatches, setSwatches] = useState<string[]>(() => file?.swatches ?? []);
  // Colour styles start from a file's old saved colours (named by their hex) until it has its own.
  const [colourStyles, setColourStyles] = useState<ColourStyle[]>(
    () => file?.colourStyles ?? (file?.swatches ?? []).map((c) => ({ id: newStyleId(), name: c.toUpperCase(), color: c })),
  );
  const [textStyles, setTextStyles] = useState<TextStyle[]>(() => file?.textStyles ?? []);
  const [effectStyles, setEffectStyles] = useState<EffectStyle[]>(() => file?.effectStyles ?? []);
  // Colour variables (Figma's): kept with the file, and part of undo like any edit.
  const [variables, setVariablesState] = useState<Variables>(() => file?.variables ?? emptyVariables());
  const varsRef = useRef(variables);
  const [varsOpen, setVarsOpen] = useState(false);
  /** A placed picture to draw or trace over (never in the SVG). */
  const [reference, setReferenceState] = useState<Reference | null>(() => file?.reference ?? null);
  const [tracing, setTracing] = useState(false);
  /** Outline view (⌘Y), like Illustrator's: every path as a thin line, to see what's really there. */
  const [outlineView, setOutlineView] = useState(false);
  /** Pixel preview (⌃P), like Figma's: 0 off, else 1x or 2x. */
  const [pixelPreview, setPixelPreview] = useState<0 | 1 | 2>(0);
  /** Layout grids shown (⌃G), like Figma's. */
  const [showLayout, setShowLayout] = useState(true);
  /** Curvature comb over the picked shapes (View menu), to see how smoothly curves flow. */
  const [showComb, setShowComb] = useState(false);
  /** Symmetry drawing: freehand and curvature lines are mirrored across the frame's middle as you draw. */
  const [symmetry, setSymmetry] = useState(false);
  /** The Curvature tool's path being drawn and the points it goes through. */
  const curveRef = useRef<{ ids: number[]; pts: Point[] } | null>(null);
  const [lastFree, setLastFree] = useState<'pencil' | 'brush' | 'blob' | 'curve' | 'knife'>('pencil');
  const imageRef = useRef<HTMLInputElement | null>(null);
  const layerImageRef = useRef<HTMLInputElement | null>(null);
  /** The top bar's Insert or Shapes menu. */
  const [logoPop, setLogoPop] = useState<{ group: LogoGroup; x: number; y: number } | null>(null);
  const logoPopRef = useRef<HTMLDivElement | null>(null);
  const logoTabsRef = useRef<HTMLDivElement | null>(null);
  // The logo tool panel closes on Esc or a press outside it (its own menus, like Warp's styles, count as inside).
  useEffect(() => {
    if (!logoPop) return;
    const close = (e: Event) => {
      if (e.type === 'keydown') {
        if ((e as KeyboardEvent).key !== 'Escape') return;
        e.stopPropagation();
      } else {
        const t = e.target as Element | null;
        if (logoPopRef.current?.contains(t) || t?.closest?.('.mvs-context, .mvs-logo-pop, [aria-label="Logo tools"]')) return;
      }
      setLogoPop(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
    };
  }, [logoPop]);
  const [frames, setFrames] = useState<StudioFrame[]>(() => (file?.frames?.length ? file.frames : [{ id: newFrameId(), name, source, x: 0, y: 0 }]));
  const [activeId, setActiveId] = useState(() => frames[0].id);
  // Figma's pages: the open one's artboards are `frames`; the others keep theirs in `pages`.
  const [pages, setPagesState] = useState<StudioPage[]>(() => (file?.pages?.length ? file.pages : [firstPage()]));
  const [pageId, setPageIdState] = useState(() => (file?.pageId && pages.some((p) => p.id === file.pageId) ? file.pageId : pages[0].id));
  const pagesRef = useRef(pages);
  const pageRef = useRef(pageId);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const { owner: signedInOwner } = useOwner();
  const { open: openAuth } = useAuthModal();
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  // The picture's layer row was clicked: it stays picked until anything else is (a new selection object).
  const [pictureSel, setPictureSel] = useState<Selection | null>(null);
  const pictureOn = pictureSel !== null && pictureSel === selection;
  const selectionRef = useRef<Selection>(EMPTY_SELECTION);
  /** The layer whose name is being typed in the Layers panel (⌘R). */
  const [renaming, setRenaming] = useState<number | null>(null);
  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);
  /** Several icons picked at once (drag-box from empty canvas, or Shift-click), like selecting Figma frames. */
  const [picked, setPicked] = useState<string[]>([]);
  /** Picking a shape or one icon's frame ends a multi-icon pick. */
  const select = useCallback((next: Selection) => {
    setSelection(next);
    if (next.ids.length || next.frame || next.point) setPicked([]);
  }, []);
  const [tool, setTool] = useState<Tool>('select');
  /** Figma's Scale tool (K; S in logos, where K is the knife): the Move tool, but resizing scales the whole look. */
  const [scaleOn, setScaleOn] = useState(false);
  // The shape button keeps showing the last shape used, like Figma's.
  const [lastShape, setLastShape] = useState<ShapeKind>('rect');
  // Vector edit mode (Enter or double-click a shape), with Figma's bar of tools over the toolbar.
  const [vector, setVector] = useState<VectorTool | null>(null);
  const [keylines, setKeylines] = useState(false);
  const [rulers, setRulers] = useState(false);
  // Pointing at Split: the canvas shows the pieces it will make.
  const [splitHover, setSplitHover] = useState(false);
  const [penPath, setPenPath] = useState<number | null>(null);
  // The undo steps there were just after the pen's last new path started (its first click).
  const loneStep = useRef<{ id: number; steps: number } | null>(null);
  /** The pen's last point was dragged into a curve: the handle the next piece leaves along (Figma's pen). */
  const penOut = useRef<Point | null>(null);
  const [codeFormat, setCodeFormat] = useState<CodeFormat>('svg');
  const [mode, setMode] = useState<PanelMode>('edit');
  const [zoomSlot, setZoomSlot] = useState<HTMLElement | null>(null);
  const [copyFormat, setCopyFormat] = useState<CodeFormat>('svg');
  const [showGrid, setShowGrid] = useState(file?.showGrid ?? true);
  const [showPoints, setShowPoints] = useState(file?.showPoints ?? true);
  const [fitSignal, setFitSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [counts, setCounts] = useState({ past: 0, future: 0 });
  const history = useRef(freshHistory());
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [contextAt, setContextAt] = useState<{ x: number; y: number } | null>(null);
  /** Figma's ⌘\: the panels and toolbars hide, leaving only the canvas. */
  const [uiHidden, setUiHidden] = useState(false);
  /** Figma's collapsed panels (⇧⌘\): the side panels fold away and the top bar's ends float over the canvas. */
  const [panelsCollapsed, setPanelsCollapsed] = useState(false);
  const collapsePanels = useCallback(() => setPanelsCollapsed(true), []);
  /** Screen to canvas pixels, from the viewport (for Paste here). */
  const toCanvasRef = useRef<((clientX: number, clientY: number) => Point) | null>(null);
  const closeContext = useCallback(() => setContextAt(null), []);
  // A page row's right-click menu, and the page to rename from it.
  const [pageMenu, setPageMenu] = useState<{ id: string; at: { x: number; y: number } } | null>(null);
  const openPageMenu = useCallback((id: string, at: { x: number; y: number }) => setPageMenu({ id, at }), []);
  const closePageMenu = useCallback(() => setPageMenu(null), []);
  const [renamingPage, setRenamingPage] = useState<string | null>(null);
  const pageRenameStarted = useCallback(() => setRenamingPage(null), []);
  useSavedPanelWidths(shellRef);
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
  }, [source]);
  const nameRef = useRef(name);
  const framesRef = useRef(frames);
  const activeRef = useRef(activeId);
  useEffect(() => {
    nameRef.current = name;
    framesRef.current = frames;
    activeRef.current = activeId;
  }, [name, frames, activeId]);
  /** Every icon, with the one being edited as it is right now. */
  const allFrames = useMemo(() => frames.map((f) => (f.id === activeId ? { ...f, name, source } : f)), [frames, activeId, name, source]);
  // A free layer lists as its own top layer (name and kind), like a Figma layer outside any frame.
  const freeLabel = (f: StudioFrame) => {
    if (!f.free) return f.name;
    const d = parseSvg(f.source);
    const top = d.root?.children.map((c) => d.nodes[c]).find((n) => n.tag !== 'defs');
    return `${(top && attr(top, 'data-name')) || 'Layer'}\u0002${top ? layerIconTag(top) : 'path'}`;
  };
  const frameNames = allFrames.map((f) => `${f.id}\u0000${f.free ? '1' : ''}\u0000${f.id === activeId ? f.name : freeLabel(f)}`).join('\u0001');
  const layerFrames = useMemo(
    () =>
      frameNames.split('\u0001').map((x) => {
        const [id, free, label] = x.split('\u0000');
        const [name, tag] = label.split('\u0002');
        return { id, name, ...(free ? { free: true, tag } : {}) };
      }),
    [frameNames],
  );
  // Several icons picked: their boxes, for the panel's align / distribute / tidy up (like Figma's frames).
  const layoutRef = useRef<((moves: FrameMove[]) => void) | null>(null);
  const pickedBoxes = useMemo<FrameBox[]>(
    () =>
      allFrames
        .filter((f) => picked.includes(f.id))
        .map((f) => {
          const { w, h } = iconSize(f.source);
          return { id: f.id, x: f.x, y: f.y, w, h };
        }),
    [allFrames, picked],
  );
  const layoutIcons = useCallback(
    (moves: FrameMove[]) => {
      const before = new Map(pickedBoxes.map((b) => [b.id, b]));
      const changed = moves.filter((m) => before.get(m.id)?.x !== m.x || before.get(m.id)?.y !== m.y);
      if (changed.length) layoutRef.current?.(changed);
    },
    [pickedBoxes],
  );
  const activeFrame = allFrames.find((f) => f.id === activeId) ?? allFrames[0];
  const otherFrames = useMemo(() => frames.filter((f) => f.id !== activeId).map((f) => ({ ...f, ...iconSize(f.source) })), [frames, activeId]);

  const doc = useMemo(() => parseSvg(source), [source]);
  const emptyBoard = frames.length <= 1 && isEmptyBoard(source);
  // Only free layers on the canvas and none picked: the canvas's own panel, as on an empty canvas (no artboard to show).
  const canvasOnly = !!activeFrame.free && !selection.ids.length && !selection.point && frames.every((f) => f.free);
  // The pen's last point, so the canvas can draw a line from it to the pointer, like Figma.
  const penFrom = useMemo(() => {
    const node = tool === 'pen' && penPath !== null ? doc.nodes[penPath] : undefined;
    if (node?.tag !== 'path') return null;
    const segs = parsePath(attr(node, 'd') ?? '');
    const last = segs[segs.length - 1];
    return last && last.cmd !== 'Z' ? last.end : null;
  }, [doc, penPath, tool]);
  const viewBox = viewBoxOf(doc);
  // The file as exported (Copy, Download, Code) follows a step behind while you drag: exported on every frame, a file
  // with a big photo lagged.
  const outDoc = useDeferredValue(doc);
  const svgOut = useMemo(() => exportSvg(outDoc), [outDoc]);

  const shapeIds = useMemo(() => new Set(doc.shapes.map((n) => n.id)), [doc]);
  // Drop selected ids that no longer point at an element (after typing in the source).
  const selNow: Selection = useMemo(() => {
    const ids = selection.ids.filter((id) => shapeIds.has(id));
    const point =
      selection.point && shapeIds.has(selection.point.id) && shapeHandles(doc.nodes[selection.point.id]).some((h) => h.key === selection.point!.key)
        ? selection.point
        : null;
    const points = selection.points?.filter((p) => shapeIds.has(p.id) && shapeHandles(doc.nodes[p.id]).some((h) => h.key === p.key));
    return { ids, point, points: points && points.length > 1 ? points : undefined, frame: ids.length === 0 && !!selection.frame };
  }, [selection, shapeIds, doc]);
  // The same selection stays the same object while the drawing changes under it (a drag), so panels that only
  // show the selection don't redraw on every move.
  const selKey = JSON.stringify(selNow);
  const sel: Selection = useMemo(() => JSON.parse(selKey) as Selection, [selKey]);

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((t) => (t === message ? null : t)), 1800);
  }, []);
  /* ---------------------------------------------------------- history */

  /** The file as it is now, for the undo history. */
  const snapshot = useCallback(
    (): Snapshot => ({
      frames: packFrames(framesRef.current.map((f) => (f.id === activeRef.current ? { ...f, name: nameRef.current, source: sourceRef.current } : f))),
      activeId: activeRef.current,
      selection: selectionRef.current,
      variables: varsRef.current,
      pages: pagesRef.current.map((pg) => (pg.frames.length ? { ...pg, frames: packFrames(pg.frames) } : pg)),
      pageId: pageRef.current,
    }),
    [],
  );
  const pushPast = useCallback((snap: Snapshot, key: string | null) => {
    const h = history.current;
    const now = Date.now();
    const joins = key !== null && h.lastKey === key && now - h.lastAt < 900;
    if (!joins) h.past.push(snap);
    if (h.past.length > 150) h.past.shift();
    h.future = [];
    h.lastKey = key;
    h.lastAt = now;
    setCounts({ past: h.past.length, future: h.future.length });
  }, []);
  /** Marks an undo step before a change to the file's icons (add, delete, move, rename…). A repeated `key` joins the last step. */
  const record = useCallback((key: string | null = null) => pushPast(snapshot(), key), [pushPast, snapshot]);

  /**
   * Main components in the file's other artboards, for instances here to draw from (like Figma, an instance can sit
   * in any artboard). Kept in a ref: read on every edit, rebuilt only when the other artboards change.
   */
  const otherMasters = useRef<{ frames: StudioFrame[] | null; active: string; masters: Masters }>({ frames: null, active: '', masters: new Map() });
  const externalMasters = useCallback((): Masters => {
    const c = otherMasters.current;
    if (c.frames !== framesRef.current || c.active !== activeRef.current) {
      const masters: Masters = new Map();
      for (const f of framesRef.current) if (f.id !== activeRef.current) for (const [k, v] of mastersOf(f.source)) if (!masters.has(k)) masters.set(k, v);
      otherMasters.current = { frames: framesRef.current, active: activeRef.current, masters };
    }
    return otherMasters.current.masters;
  }, []);
  /** After an edit here: instances of this artboard's main components in other artboards redraw too (same undo step). */
  const syncOtherInstances = useCallback(
    (next: string) => {
      if (!next.includes('data-mvs-symbol') || framesRef.current.length < 2) return;
      const masters: Masters = new Map([...externalMasters(), ...mastersOf(next)]);
      let changed = false;
      const list = framesRef.current.map((f) => {
        if (f.id === activeRef.current || !f.source.includes('data-mvs-instance')) return f;
        const out = refreshSymbols(f.source, masters);
        if (out === f.source) return f;
        changed = true;
        return { ...f, source: out };
      });
      if (!changed) return;
      framesRef.current = list;
      setFrames(list);
    },
    [externalMasters],
  );

  /**
   * Layout grids: the same on every artboard of every page (an icon set shares one grid), as one undo step. Free
   * layers have no grid, and a page never opened has no artboards yet.
   */
  const layoutToAll = useCallback(
    (grids: LayoutGrid[], width: number) => {
      const isBoard = (f: StudioFrame) => !f.free;
      const here = framesRef.current.filter((f) => f.id !== activeRef.current && isBoard(f));
      const away = pagesRef.current.filter((p) => p.id !== pageRef.current).flatMap((p) => p.frames.filter(isBoard));
      if (!here.length && !away.length) return;
      pushPast(snapshot(), null);
      // Scaled to each artboard's width, so a 24 grid on a 24 icon is a 48 grid's double on a 48 one.
      const widthOf = (src: string) => Number(/viewBox="[^"]*?([\d.]+)\s+[\d.]+"/.exec(src)?.[1]) || width;
      const put = (f: StudioFrame) => ({
        ...f,
        source: withLayout(f.source, grids.length ? layoutValue(scaleLayout(grids, widthOf(f.source) / width)) : null),
      });
      if (here.length) {
        const list = framesRef.current.map((f) => (here.includes(f) ? put(f) : f));
        framesRef.current = list;
        setFrames(list);
      }
      if (away.length) {
        const next = pagesRef.current.map((p) => (p.id === pageRef.current ? p : { ...p, frames: p.frames.map((f) => (isBoard(f) ? put(f) : f)) }));
        pagesRef.current = next;
        setPagesState(next);
      }
      const pageCount = 1 + pagesRef.current.filter((p) => p.id !== pageRef.current && p.frames.some(isBoard)).length;
      flash(`Layout grid on ${here.length + away.length + 1} artboards${pageCount > 1 ? ` on ${pageCount} pages` : ''}`);
    },
    [pushPast, snapshot, flash],
  );

  /** Every main component's key in the file (all artboards). */
  const fileComponentKeys = useCallback(() => new Set([...externalMasters().keys(), ...mastersOf(sourceRef.current).keys()]), [externalMasters]);

  /**
   * Drawn on an empty canvas, like Figma: there's no frame there, so what's drawn is a free layer on the canvas (no
   * artboard comes back, nothing clips it, it hugs its drawing). Gives the source to use.
   */
  const leaveEmpty = useCallback((next: string) => {
    if (!isEmptyBoard(next) || !parseSvg(next).shapes.length) return next;
    const out = setRootAttr(setRootAttr(next, EMPTY_BOARD, null), 'overflow', 'visible');
    const id = activeRef.current;
    if (framesRef.current.length === 1 && framesRef.current[0].id === id && !framesRef.current[0].free) {
      const list = [{ ...framesRef.current[0], name: 'Layer', free: true }];
      framesRef.current = list;
      nameRef.current = 'Layer';
      setFrames(list);
      setName('Layer');
    }
    return out;
  }, []);

  /** Layer names in the other free layers: a free layer's layers number on from them (Path 1, Path 2), like Figma's canvas. */
  const otherFreeNames = useCallback(() => {
    const f = framesRef.current.find((x) => x.id === activeRef.current);
    if (!f?.free) return [];
    return framesRef.current.filter((x) => x.free && x.id !== f.id).flatMap((x) => [...x.source.matchAll(/ data-name="([^"]*)"/g)].map((m) => m[1]));
  }, []);

  /** Makes `next` the source as a new undo step. A repeated `key` within a moment joins the last step. */
  /**
   * Cropping a picture (Figma's crop mode): the picture stays where it is on the canvas while the shape is moved or
   * resized over it, so the shape is a window choosing what shows.
   */
  const cropRef = useRef<CropBase | null>(null);
  const [cropping, setCropping] = useState<{ id: number; layer: number | null; frame: string } | null>(null);
  /** Pictures follow edits: tiles stay on their shapes, a crop keeps its picture in place. */
  const keepPictures = useCallback((src: string) => {
    let out = dropUnusedPictures(anchorTiles(followPins(syncFillBoxes(upgradeImageLayers(src)))));
    const crop = cropRef.current;
    if (!crop) return out;
    const d = parseSvg(out);
    const t = cropNodes(d, crop.id, crop.layer);
    const n = t?.shape;
    const f = t ? imageFillOf(d, t.pic) : null;
    const b = n ? fillBox(n) : null;
    if (!t || !n || f?.mode !== 'crop' || !b) return out;
    const same = (p: number, q: number) => Math.abs(p - q) < 1e-6;
    const o = crop.box;
    if (b.every((v, i) => same(v, o[i]))) return out;
    let picture = crop.picture;
    let box = b;
    // (Snapping can nudge a moved box's size by a hair: still a drag.)
    const near = (p: number, q: number) => Math.abs(p - q) <= Math.max(1e-3, Math.abs(q) * 1e-3);
    if (near(b[2] - b[0], o[2] - o[0]) && near(b[3] - b[1], o[3] - o[1])) {
      // Dragged, not resized: the picture moves under the shape, which stays (Figma's crop mode).
      const [dx, dy] = [b[0] - o[0], b[1] - o[1]];
      out = syncFillBoxes(translateNodes(out, [crop.id], -dx, -dy));
      // A turned picture moves along its own sides.
      const rad = (-(n.tag === 'rect' ? imageAngle(n) : 0) * Math.PI) / 180;
      const [lx, ly] = [dx * Math.cos(rad) - dy * Math.sin(rad), dx * Math.sin(rad) + dy * Math.cos(rad)];
      picture = [picture[0] + lx, picture[1] + ly, picture[2], picture[3]];
      box = o;
    } else {
      // Resized: a turned shape turns about its new middle, so the picture is shifted to stay where it is on screen.
      const deg = n.tag === 'rect' ? imageAngle(n) : 0;
      if (deg) {
        const r = (-deg * Math.PI) / 180;
        const [ex, ey] = [(o[0] + o[2] - b[0] - b[2]) / 2, (o[1] + o[3] - b[1] - b[3]) / 2];
        const [rx, ry] = [ex * Math.cos(r) - ey * Math.sin(r), ex * Math.sin(r) + ey * Math.cos(r)];
        picture = [picture[0] + rx - ex, picture[1] + ry - ey, picture[2], picture[3]];
      }
    }
    // (The pan above moved nothing in the defs, so the picture node is where it was.)
    return updateImageFill(out, t.pic.id, { crop: cropFor(f, box, picture) });
  }, []);
  const commit = useCallback(
    (raw: string, key: string | null = null) => {
      // Typing in the code view is left as typed (names appearing under the caret would get in the way).
      let next =
        key === 'type'
          ? raw
          : nameLayers(
              refreshVariables(
                refreshSymbols(refreshBool(refreshLive(refreshVariables(unlinkChanged(sourceRef.current, raw), varsRef.current))), externalMasters()),
                varsRef.current,
              ),
              otherFreeNames(),
            );
      next = keepPictures(leaveEmpty(next));
      if (next === sourceRef.current) return;
      pushPast(snapshot(), key);
      sourceRef.current = next;
      setSource(next);
      syncOtherInstances(next);
      // Cropping: what the next drag starts from.
      if (cropRef.current) cropRef.current = cropBase(next, cropRef.current.id, cropRef.current.layer);
    },
    [pushPast, snapshot, externalMasters, syncOtherInstances, leaveEmpty, otherFreeNames, keepPictures],
  );

  const beginEdit = useCallback(() => {
    pushPast(snapshot(), null);
    // Cropping: a drag starts from where the shape and picture are now.
    if (cropRef.current) cropRef.current = cropBase(sourceRef.current, cropRef.current.id, cropRef.current.layer);
    return sourceRef.current;
  }, [pushPast, snapshot]);

  // Live drag results: the ref is current at once, the screen updates at most once per frame.
  const liveFrame = useRef(0);
  const live = useCallback(
    (next: string) => {
      // Big pictures are short keys while the steps below read the file (each reads it whole), then put back: with
      // a photo in the file, every frame of a drag lagged.
      // Boolean results follow the drag too, like Figma.
      let out = nameLayers(
        refreshVariables(
          refreshSymbols(
            refreshBool(refreshLive(refreshVariables(unlinkChanged(hidePictures(sourceRef.current), hidePictures(next)), varsRef.current))),
            externalMasters(),
          ),
          varsRef.current,
        ),
        otherFreeNames(),
      );
      // Drawing on an empty canvas: the shape shows (as a free layer) from the first move, not on release.
      out = showPictures(keepPictures(leaveEmpty(out)));
      sourceRef.current = out;
      if (liveFrame.current) return;
      liveFrame.current = requestAnimationFrame(() => {
        liveFrame.current = 0;
        setSource(sourceRef.current);
      });
    },
    [externalMasters, leaveEmpty, otherFreeNames, keepPictures],
  );
  useEffect(() => () => cancelAnimationFrame(liveFrame.current), []);
  // A file with boolean groups needs paper.js to redraw their results; load it as soon as one shows up.
  const hasBool = source.includes('data-mvs-bool');
  useEffect(() => {
    if (hasBool) void loadPaper();
  }, [hasBool]);

  /** Puts the file back as `snap` had it, opening the icon that changed (like Figma jumping to the undone change). */
  const restore = useCallback((packed: Snapshot) => {
    const snap: Snapshot = {
      ...packed,
      frames: unpackFrames(packed.frames),
      pages: packed.pages?.map((pg) => (pg.frames.length ? { ...pg, frames: unpackFrames(pg.frames) } : pg)),
    };
    cancelAnimationFrame(liveFrame.current);
    liveFrame.current = 0;
    const target = snap.frames.find((f) => f.id === snap.activeId) ?? snap.frames[0];
    const switched = target.id !== activeRef.current;
    framesRef.current = snap.frames;
    activeRef.current = target.id;
    sourceRef.current = nameLayers(target.source);
    nameRef.current = target.name;
    setFrames(snap.frames);
    setActiveId(target.id);
    setSource(sourceRef.current);
    setName(target.name);
    // Like Figma, picked icons stay picked through undo and redo (those that still exist).
    setPicked((p) => {
      const kept = p.filter((id) => snap.frames.some((f) => f.id === id));
      return kept.length > 1 ? kept : [];
    });
    // The step's own selection comes back too, also when undo goes back to another artboard.
    if (snap.selection) setSelection(snap.selection);
    else if (switched) setSelection(FRAME_SELECTION);
    // Undo back past the double-click that made the shapes paths: the rectangle (circle, line…) is back, and point
    // editing ends with it, like Figma's.
    const back = parseSvg(sourceRef.current);
    if ((snap.selection?.ids ?? []).some((id) => SHAPE_ONLY_TAGS.has(back.nodes[id]?.tag ?? ''))) setVector(null);
    if (snap.variables && snap.variables !== varsRef.current) {
      varsRef.current = snap.variables;
      setVariablesState(snap.variables);
    }
    // Undo goes back to the page the change was made on, like Figma's.
    if (snap.pages && snap.pageId) {
      pagesRef.current = snap.pages;
      pageRef.current = snap.pageId;
      setPagesState(snap.pages);
      setPageIdState(snap.pageId);
    }
  }, []);

  const undo = useCallback(() => {
    const h = history.current;
    const prev = h.past.pop();
    if (prev === undefined) return;
    h.future.push(snapshot());
    h.lastKey = null;
    restore(prev);
    setCounts({ past: h.past.length, future: h.future.length });
  }, [snapshot, restore]);

  const redo = useCallback(() => {
    const h = history.current;
    const next = h.future.pop();
    if (next === undefined) return;
    h.past.push(snapshot());
    h.lastKey = null;
    restore(next);
    setCounts({ past: h.past.length, future: h.future.length });
  }, [snapshot, restore]);

  /* ---------------------------------------------------- share address */

  // Without a file, the address carries the icon, so a copied URL reopens it as it is now.
  useEffect(() => {
    if (file) return;
    const id = window.setTimeout(() => {
      window.history.replaceState(window.history.state, '', studioHref(source, name));
    }, 400);
    return () => window.clearTimeout(id);
  }, [source, name, file]);

  // With a file, every change is saved to it shortly after you stop.
  const [savedKey] = useState(() => saveKey(fileName, allFrames, pages, pageId));
  const savedRef = useRef(savedKey);
  useEffect(() => {
    if (!file) return;
    const key = saveKey(fileName, allFrames, pages, pageId);
    if (key === savedRef.current) return;
    const id = window.setTimeout(() => {
      setSaveState('saving');
      // The first page's first icon is also the file's own source (its thumbnail in My files).
      const first = pages[0].id === pageId ? allFrames[0] : (pages[0].frames[0] ?? allFrames[0]);
      // A one-page file keeps no page list (as before pages); the open page's entry keeps no artboards (they're `frames`).
      const pageList = pages.length > 1 || pages[0].bg ? pages.map((p) => (p.id === pageId ? { ...p, frames: [] } : p)) : undefined;
      updateFile(file.owner, file.id, { name: fileName, source: first.source, frames: allFrames, pages: pageList, pageId: pageList ? pageId : undefined })
        .then((saved) => {
          savedRef.current = key;
          setSaveState(saved ? 'saved' : 'error');
        })
        .catch(() => setSaveState('error'));
    }, 500);
    return () => window.clearTimeout(id);
  }, [allFrames, fileName, file, pages, pageId]);

  /* ---------------------------------------------------- version history */

  const [versionsOpen, setVersionsOpen] = useState(false);
  /** The whole file now (every page with its artboards), for a version. */
  const snapshotNow = useCallback(() => {
    const all = pages.map((p) => (p.id === pageId ? { ...p, frames: allFrames } : p));
    return { frames: allFrames, pages: all.length > 1 || all[0].bg ? all : undefined, pageId };
  }, [pages, pageId, allFrames]);
  const saveNamedVersion = useCallback(
    async (name: string) => {
      if (!file) return;
      await saveVersion({ fileId: file.id, name, ...snapshotNow() });
      flash('Saved to version history');
    },
    [file, snapshotNow, flash],
  );
  // Autosave, like Figma's: a version every 10 minutes while the file is being changed.
  const lastVersionKey = useRef(savedKey);
  useEffect(() => {
    if (!file) return;
    const id = window.setInterval(
      () => {
        const key = saveKey(fileName, allFrames, pages, pageId);
        if (key === lastVersionKey.current) return;
        lastVersionKey.current = key;
        void saveVersion({ fileId: file.id, ...snapshotNow() }).catch(() => {});
      },
      10 * 60 * 1000,
    );
    return () => window.clearInterval(id);
  }, [file, fileName, allFrames, pages, pageId, snapshotNow]);
  const restoreVersion = useCallback(
    async (v: FileVersion) => {
      if (!file) return;
      // The work as it is now becomes a version first, so a restore can be undone from the list.
      await saveVersion({ fileId: file.id, name: 'Before restore', ...snapshotNow() });
      const first = v.pages?.find((p) => p.id === v.pageId)?.frames[0] ?? v.frames[0];
      const pageList = v.pages?.map((p) => (p.id === v.pageId ? { ...p, frames: [] } : p));
      await updateFile(file.owner, file.id, { source: first?.source ?? source, frames: v.frames, pages: pageList, pageId: pageList ? v.pageId : undefined });
      // Nothing left to warn about: the restored file is what's saved.
      savedRef.current = saveKey(fileName, allFrames, pages, pageId);
      window.location.reload();
    },
    [file, snapshotNow, source, fileName, allFrames, pages, pageId],
  );

  // Don't lose the last half second of work when the tab closes.
  useEffect(() => {
    if (!file) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (saveKey(fileName, allFrames, pages, pageId) !== savedRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [allFrames, fileName, file, pages, pageId]);

  // Folders for the title card's Folder menu (files only).
  const [folders, setFolders] = useState<StudioProject[] | null>(null);
  useEffect(() => {
    if (!file) return;
    let alive = true;
    void listProjects(file.owner).then((list) => alive && setFolders(list));
    return () => {
      alive = false;
    };
  }, [file]);
  const moveToFolder = useCallback(
    (id: string | null) => {
      if (!file) return;
      setProjectId(id);
      void updateFile(file.owner, file.id, { projectId: id }, { touch: false });
    },
    [file],
  );
  const newFolder = useCallback(
    async (folderName: string) => {
      if (!file) return;
      const made = await createProject(file.owner, folderName);
      setFolders((list) => [...(list ?? []), made].sort((a, b) => a.name.localeCompare(b.name)));
      moveToFolder(made.id);
      flash(`Moved to ${made.name}`);
    },
    [file, moveToFolder, flash],
  );
  const changeKind = (k: StudioTool) => {
    if (!file || k === kind) return;
    setKind(k);
    void updateFile(file.owner, file.id, { tool: k }, { touch: false });
    flash(k === 'logo' ? 'Logo: free canvas, no pixel snapping' : 'Icon: snaps to the pixel grid');
  };

  /* ----------------------------------------------------------- frames */

  /** Every icon with the one being edited written back into the list. */
  const syncedFrames = useCallback(
    () => framesRef.current.map((f) => (f.id === activeRef.current ? { ...f, name: nameRef.current, source: sourceRef.current } : f)),
    [],
  );

  /** Makes `target` the icon being edited. */
  const loadFrame = useCallback((target: StudioFrame, list: StudioFrame[], pick?: Selection) => {
    cancelAnimationFrame(liveFrame.current);
    liveFrame.current = 0;
    framesRef.current = list;
    activeRef.current = target.id;
    sourceRef.current = nameLayers(target.source);
    nameRef.current = target.name;
    setFrames(list);
    setActiveId(target.id);
    setSource(sourceRef.current);
    setName(target.name);
    // A free layer has no frame to pick: its drawing is picked instead.
    setSelection(pick ?? (target.free ? { ids: parseSvg(sourceRef.current).shapes.map((n) => n.id), point: null } : FRAME_SELECTION));
    setPicked([]);
    setPenPath(null);
  }, []);

  const activateFrame = useCallback(
    (id: string) => {
      if (id === activeRef.current)
        return framesRef.current.find((f) => f.id === id)?.free
          ? setSelection({ ids: parseSvg(sourceRef.current).shapes.map((n) => n.id), point: null })
          : setSelection(FRAME_SELECTION);
      const list = syncedFrames();
      const target = list.find((f) => f.id === id);
      if (target) loadFrame(target, list);
    },
    [syncedFrames, loadFrame],
  );

  const moveFrame = useCallback(
    (id: string, x: number, y: number) => {
      record(`move:${id}`);
      setFrames((list) => list.map((f) => (f.id === id ? { ...f, x, y } : f)));
    },
    [record],
  );

  const moveFrames = useCallback(
    (moves: { id: string; x: number; y: number }[]) => {
      record(`move:${moves.map((m) => m.id).join()}`);
      const at = new Map(moves.map((m) => [m.id, m]));
      setFrames((list) => list.map((f) => (at.has(f.id) ? { ...f, x: at.get(f.id)!.x, y: at.get(f.id)!.y } : f)));
    },
    [record],
  );
  /** Renames the open icon (one undo step). */
  const renameIcon = useCallback(
    (next: string) => {
      // Names read like Figma's ("Icon 1", "Home"); downloads turn them into file names (icon-1.svg).
      const clean = next.trim().replace(/\s+/g, ' ') || 'Icon';
      if (clean === nameRef.current) return;
      record();
      nameRef.current = clean;
      setName(clean);
    },
    [record],
  );
  const togglePick = useCallback(
    (id: string) => {
      const base = picked.length ? picked : selection.frame ? [activeRef.current] : [];
      const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
      if (next.length > 1) {
        setPicked(next);
        setSelection(EMPTY_SELECTION);
        return;
      }
      setPicked([]);
      // Down to one icon: same as a plain click on it.
      if (next.length === 1) activateFrame(next[0]);
    },
    [picked, selection.frame, activateFrame],
  );
  /** Several icons picked: W / H set every one of them to that size (a missing value keeps each one's own). */
  const resizeFrames = useCallback(
    (ids: string[], w: number | null, h: number | null) => {
      const list = syncedFrames();
      record('size:icons');
      const next = list.map((f) => {
        if (!ids.includes(f.id)) return f;
        const now = iconSize(f.source);
        return { ...f, source: setSize(f.source, w ?? now.w, h ?? now.h) };
      });
      framesRef.current = next;
      setFrames(next);
      const mine = next.find((f) => f.id === activeRef.current);
      if (mine && ids.includes(mine.id)) {
        sourceRef.current = mine.source;
        setSource(mine.source);
      }
    },
    [syncedFrames, record],
  );
  const pickRange = useCallback(
    (ids: string[]) => {
      if (ids.length < 2) return ids[0] && activateFrame(ids[0]);
      setPicked(ids);
      setSelection(EMPTY_SELECTION);
    },
    [activateFrame],
  );
  const deleteFrames = useCallback(
    (ids: string[]) => {
      const list = syncedFrames();
      let rest = list.filter((f) => !ids.includes(f.id));
      setPicked([]);
      record();
      // Deleting every icon is fine: a fresh blank one takes the first one's place to draw on (⌘Z brings them back).
      if (!rest.length) {
        const first = list[0];
        rest = [{ id: newFrameId(), name: 'Icon 1', source: setRootAttr(newBlank(), EMPTY_BOARD, '1'), x: first?.x ?? 0, y: first?.y ?? 0 }];
        loadFrame(rest[0], rest);
        return setSelection(EMPTY_SELECTION);
      }
      if (ids.includes(activeRef.current)) {
        const i = list.findIndex((f) => f.id === activeRef.current);
        loadFrame(rest[Math.min(rest.length - 1, Math.max(0, i - 1))], rest);
      } else {
        framesRef.current = rest;
        setFrames(rest);
      }
    },
    [syncedFrames, loadFrame, record],
  );
  /** Copies of the picked icons, keeping their layout, placed to the right of everything; the copies end up picked. */
  /** Adds copies of `chosen` (keeping their layout) to the right of every icon; one copy opens, several get picked. */
  const placeCopies = useCallback(
    (chosen: StudioFrame[]) => {
      const list = syncedFrames();
      if (!chosen.length) return;
      const right = Math.max(...list.map((f) => f.x + iconSize(f.source).w));
      const left = Math.min(...chosen.map((f) => f.x));
      const gap = Math.max(8, Math.round(iconSize(chosen[0].source).w * 0.67));
      // Like Figma: a numbered default name counts on (Icon 3 → Icon 4), a name you gave is kept.
      const names = list.map((f) => f.name);
      const sources = list.map((f) => f.source);
      const copies = chosen.map((f) => {
        const name = isAutoName(f.name) ? nextIconName(names) : f.name;
        names.push(name);
        // Its main components become new ones, like duplicating a main in Figma.
        const source = rekeyMains(f.source, sources);
        sources.push(source);
        return { ...f, id: newFrameId(), name, source, x: f.x - left + right + gap };
      });
      const next = [...list, ...copies];
      record();
      setFitSignal((n) => n + 1);
      if (copies.length === 1) return loadFrame(copies[0], next);
      framesRef.current = next;
      setFrames(next);
      setPicked(copies.map((c) => c.id));
      setSelection(EMPTY_SELECTION);
    },
    [syncedFrames, record, loadFrame],
  );
  /**
   * Size variants, like a Figma variant set for icons: copies of the open artboard at other sizes (the drawing scales
   * with it), named "Name / 24", side by side. The open artboard joins the set under its own size.
   */
  const addVariant = useCallback(
    (size: number) => {
      const list = syncedFrames();
      const current = list.find((f) => f.id === activeRef.current) ?? list[0];
      const base = variantBase(current.name);
      const { w, h } = iconSize(current.source);
      const named = current.name.includes(' / ') ? current : { ...current, name: `${base} / ${Math.round(w)}` };
      const set = list.filter((f) => variantBase(f.name) === base && (f.name.includes(' / ') || f.id === current.id));
      if (set.some((f) => Math.round(iconSize(f.source).w) === size)) return flash(`${base} / ${size} is already there`);
      const right = Math.max(...set.map((f) => f.x + iconSize(f.source).w));
      const variant: StudioFrame = {
        id: newFrameId(),
        name: `${base} / ${size}`,
        source: rekeyMains(
          setSize(current.source, size, Math.max(1, Math.round((size * h) / w))),
          list.map((f) => f.source),
        ),
        x: right + Math.max(8, Math.round(w * 0.67)),
        y: current.y,
      };
      record();
      loadFrame(variant, [...list.map((f) => (f.id === current.id ? named : f)), variant]);
      setFitSignal((n) => n + 1);
    },
    [syncedFrames, record, loadFrame, flash],
  );
  /** ⌥-drag, like Figma: copies of `ids` on the same spot, which the drag then moves (the originals stay). One undo step with the move. */
  const copyFramesInPlace = useCallback(
    (ids: string[]) => {
      const list = syncedFrames();
      const names = list.map((f) => f.name);
      const sources = list.map((f) => f.source);
      const copies = list
        .filter((f) => ids.includes(f.id))
        .map((f) => {
          const name = isAutoName(f.name) ? nextIconName(names) : f.name;
          names.push(name);
          const source = rekeyMains(f.source, sources);
          sources.push(source);
          return { ...f, id: newFrameId(), name, source };
        });
      if (!copies.length) return ids;
      // Same key as the drag's moves, so the copy and the move undo together.
      record(`move:${copies.map((c) => c.id).join()}`);
      const next = [...list, ...copies];
      if (copies.length === 1) loadFrame(copies[0], next);
      else {
        framesRef.current = next;
        setFrames(next);
        setPicked(copies.map((c) => c.id));
        setSelection(EMPTY_SELECTION);
      }
      return copies.map((c) => c.id);
    },
    [syncedFrames, record, loadFrame],
  );
  const duplicateFrames = useCallback((ids: string[]) => placeCopies(syncedFrames().filter((f) => ids.includes(f.id))), [placeCopies, syncedFrames]);

  /** A new icon (blank, or a copy of the one being edited) placed to the right of the others, like a new Figma frame. */
  const addFrame = useCallback(
    (copy: boolean) => {
      const list = syncedFrames();
      const current = list.find((f) => f.id === activeRef.current) ?? list[0];
      const right = Math.max(...list.map((f) => f.x + iconSize(f.source).w));
      const gap = Math.max(8, Math.round(iconSize(current.source).w * 0.67));
      // Like Figma's Frame 1, Frame 2…: new icons and copies of numbered ones take the next number; a name you gave is kept.
      const nextName = copy && !isAutoName(current.name) ? current.name : nextIconName(list.map((f) => f.name));
      const frame: StudioFrame = {
        id: newFrameId(),
        name: nextName,
        source: copy
          ? rekeyMains(
              current.source,
              list.map((f) => f.source),
            )
          : newBlank(),
        x: right + gap,
        y: current.y,
      };
      record();
      loadFrame(frame, [...list, frame]);
      setFitSignal((n) => n + 1);
    },
    [syncedFrames, loadFrame, record],
  );

  /* ------------------------------------------------------------ pages */

  /** The page list with the open page's artboards written into its entry (to keep them while another opens). */
  const pagesWithOpen = useCallback((): StudioPage[] => {
    const list = syncedFrames();
    return pagesRef.current.map((p) => (p.id === pageRef.current ? { ...p, frames: list } : p));
  }, [syncedFrames]);
  const setPages = useCallback((next: StudioPage[], open?: string) => {
    pagesRef.current = next;
    setPagesState(next);
    if (open !== undefined) {
      pageRef.current = open;
      setPageIdState(open);
    }
  }, []);
  /** A page's artboards, or the empty canvas for a new page. */
  const pageFrames = useCallback(
    (p: StudioPage): StudioFrame[] => {
      if (p.frames.length) return p.frames;
      const dflt = kind === 'logo' ? 512 : readSettings().defaultSize;
      return [{ id: newFrameId(), name: nextIconName([]), source: setRootAttr(blankBoard(dflt, dflt), EMPTY_BOARD, '1'), x: 0, y: 0 }];
    },
    [kind],
  );
  /** Opens another page, like Figma's Pages list: no undo step (undo still goes back to where a change was made). */
  const openPage = useCallback(
    (id: string, list?: StudioPage[]) => {
      const all = list ?? pagesWithOpen();
      const target = all.find((p) => p.id === id);
      if (!target || (id === pageRef.current && !list)) return;
      const next = pageFrames(target);
      setPages(
        all.map((p) => (p.id === id ? { ...p, frames: [] } : p)),
        id,
      );
      loadFrame(next[0], next, EMPTY_SELECTION);
      setFitSignal((n) => n + 1);
    },
    [pagesWithOpen, pageFrames, setPages, loadFrame],
  );
  const addPage = useCallback(() => {
    record();
    const all = pagesWithOpen();
    const taken = new Set(all.map((p) => p.name));
    let n = all.length + 1;
    while (taken.has(`Page ${n}`)) n += 1;
    const page: StudioPage = { id: newPageId(), name: `Page ${n}`, frames: [] };
    openPage(page.id, [...all, page]);
  }, [record, pagesWithOpen, openPage]);
  const renamePage = useCallback(
    (id: string, to: string) => {
      const name = to.trim();
      if (!name) return;
      record();
      setPages(pagesRef.current.map((p) => (p.id === id ? { ...p, name } : p)));
    },
    [record, setPages],
  );
  const duplicatePage = useCallback(
    (id: string) => {
      record();
      const all = pagesWithOpen();
      const from = all.find((p) => p.id === id);
      if (!from) return;
      const page: StudioPage = { ...from, id: newPageId(), name: `${from.name} copy`, frames: from.frames.map((f) => ({ ...f, id: newFrameId() })) };
      const at = all.indexOf(from) + 1;
      openPage(page.id, [...all.slice(0, at), page, ...all.slice(at)]);
    },
    [record, pagesWithOpen, openPage],
  );
  const deletePage = useCallback(
    (id: string) => {
      const all = pagesWithOpen();
      if (all.length < 2) return;
      record();
      const at = all.findIndex((p) => p.id === id);
      const rest = all.filter((p) => p.id !== id);
      if (id === pageRef.current) openPage(rest[Math.max(0, at - 1)].id, rest);
      else setPages(rest.map((p) => (p.id === pageRef.current ? { ...p, frames: [] } : p)));
    },
    [record, pagesWithOpen, openPage, setPages],
  );
  const movePage = useCallback(
    (id: string, before: string | null) => {
      const all = pagesRef.current;
      const page = all.find((p) => p.id === id);
      if (!page || id === before) return;
      record();
      const rest = all.filter((p) => p.id !== id);
      const at = before === null ? rest.length : rest.findIndex((p) => p.id === before);
      setPages([...rest.slice(0, at), page, ...rest.slice(at)]);
    },
    [record, setPages],
  );
  const pageBg = pages.find((p) => p.id === pageId)?.bg;
  const setPageBg = useCallback(
    (bg: string | null, key: string | null) => {
      record(key);
      setPages(pagesRef.current.map((p) => (p.id === pageRef.current ? { ...p, bg: bg ?? undefined } : p)));
    },
    [record, setPages],
  );

  /**
   * The Artboard tool, like Figma's Frame tool: a box dragged on the canvas, a click (default size there) or a preset
   * (placed to the right of the others). On an empty canvas the new artboard takes the unseen blank one's place.
   */
  const addArtboard = useCallback(
    (at: { x: number; y: number; w?: number; h?: number } | null, size?: { w: number; h: number; name?: string }) => {
      const list = syncedFrames();
      const empty = list.length === 1 && isEmptyBoard(list[0].source);
      const base = empty ? [] : list;
      const dflt = kind === 'logo' ? 512 : readSettings().defaultSize;
      const w = at?.w ?? size?.w ?? dflt;
      const h = at?.h ?? size?.h ?? w;
      const current = list.find((f) => f.id === activeRef.current) ?? list[0];
      const x = at ? at.x : empty ? current.x : Math.max(...list.map((f) => f.x + iconSize(f.source).w)) + Math.max(8, Math.round(Math.min(w, 400) * 0.25));
      const y = at ? at.y : current.y;
      const frame: StudioFrame = { id: newFrameId(), name: size?.name ?? nextIconName(base.map((f) => f.name)), source: blankBoard(w, h), x, y };
      record();
      loadFrame(frame, [...base, frame]);
      // A preset lands out of view, so the view fits it in; one drawn on the canvas leaves the view still, as in Figma.
      if (!at) setFitSignal((n) => n + 1);
      setTool('select');
    },
    [syncedFrames, loadFrame, record, kind],
  );

  /**
   * Layers dragged and let go, like Figma: over another artboard they move into it; out on the canvas, past every
   * artboard, they become a free layer; a free layer let go over an artboard joins it. They land exactly where they
   * were dropped, keeping their kind (a rectangle stays a rectangle).
   */
  const dropLayers = useCallback(
    (ids: number[], at: Point) => {
      const list = syncedFrames();
      const from = list.find((f) => f.id === activeRef.current);
      if (!from || !ids.length) return;
      const over = (f: StudioFrame) => {
        const s0 = iconSize(f.source);
        return at[0] >= f.x && at[0] <= f.x + s0.w && at[1] >= f.y && at[1] <= f.y + s0.h;
      };
      const dest = [...list].reverse().find((f) => !f.free && over(f)) ?? null;
      if (dest?.id === from.id || (!dest && from.free)) return;
      const docA = parseSvg(from.source);
      const vbA = viewBoxOf(docA);
      const sA = iconSize(from.source);
      const kA = sA.w / vbA[2];
      const box = selectionBounds(docA, ids);
      if (!box) return;
      const target: StudioFrame = dest ?? {
        id: newFrameId(),
        name: 'Layer',
        // A free layer's units are canvas pixels (its viewBox sits where it is on the canvas).
        source: `<svg xmlns="http://www.w3.org/2000/svg" width="${sA.w}" height="${sA.h}" viewBox="${from.x} ${from.y} ${sA.w} ${sA.h}" overflow="visible"></svg>`,
        x: from.x,
        y: from.y,
        free: true,
      };
      const vbB = viewBoxOf(parseSvg(target.source));
      const kB = iconSize(target.source).w / vbB[2];
      // Where the layers sit in the target's units: through canvas pixels.
      const toB = (x: number, y: number): Point => [
        (from.x + (x - vbA[0]) * kA - target.x) / kB + vbB[0],
        (from.y + (y - vbA[1]) * kA - target.y) / kB + vbB[1],
      ];
      const [x1, y1] = toB(box[0], box[1]);
      const [x2, y2] = toB(box[2], box[3]);
      const placed = setSelectionBox(from.source, ids, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      const clip = shapesToSvg(placed, ids)?.replace(/viewBox="[^"]*"/, `viewBox="${vbB.join(' ')}"`);
      const pasted = clip ? pasteShapes(target.source, clip) : null;
      if (!pasted) return;
      const rest = deleteNodes(from.source, ids);
      // Part of the drag's own step (it saved the file before moving): one undo puts it all back, like Figma.
      let next = list.map((f) => (f.id === from.id ? { ...f, source: rest } : f.id === target.id ? { ...f, source: pasted.source } : f));
      if (!dest) next.push({ ...target, source: pasted.source });
      // A free layer moved whole is gone from where it was.
      if (from.free && !parseSvg(rest).shapes.length) next = next.filter((f) => f.id !== from.id);
      loadFrame(
        next.find((f) => f.id === target.id)!,
        next,
        { ids: pasted.select ?? [], point: null },
      );
    },
    [syncedFrames, loadFrame],
  );

  /**
   * A free layer hugs its drawing after every change (like a Figma layer, it has no box of its own), and one whose
   * drawing is gone is gone too. Waits for the pointer to come up, so a drag in progress never shifts under it.
   */
  const pressing = useRef(false);
  /** A path being drawn with the pen or curve tool, or text being typed: the free layer waits until it's done. */
  const hugHold = useRef(false);
  /** A free layer just opened to draw in (pen, text, a brush stroke): kept while empty, until its tool is put down. */
  const freshFree = useRef<{ id: string; tool: Tool } | null>(null);
  const hugNow = useCallback(() => {
    const f = framesRef.current.find((x) => x.id === activeRef.current);
    if (!f?.free || pressing.current || hugHold.current) return;
    const src = sourceRef.current;
    if (freshFree.current?.id === f.id) {
      if (!parseSvg(src).shapes.length) return;
      freshFree.current = null;
    }
    const sel0 = selectionRef.current;
    // Nothing picked in a free layer (a click on empty canvas, Esc): back to the artboard, nothing picked, like Figma.
    if (!sel0.ids.length && !sel0.point && parseSvg(src).shapes.length) {
      const list = syncedFrames();
      const target = [...list].reverse().find((x) => !x.free);
      if (target) loadFrame(target, list, EMPTY_SELECTION);
      return;
    }
    if (!parseSvg(src).shapes.length) {
      const rest = syncedFrames().filter((x) => x.id !== f.id);
      const dflt = kind === 'logo' ? 512 : readSettings().defaultSize;
      const list = rest.length
        ? rest
        : [{ id: newFrameId(), name: nextIconName([]), source: setRootAttr(blankBoard(dflt, dflt), EMPTY_BOARD, '1'), x: f.x, y: f.y }];
      const target = [...list].reverse().find((x) => !x.free) ?? list[list.length - 1];
      loadFrame(target, list, EMPTY_SELECTION);
      return;
    }
    const fit = hugFree(src);
    if (!fit) return;
    sourceRef.current = fit.source;
    setSource(fit.source);
    const list = framesRef.current.map((x) => (x.id === f.id ? { ...x, x: x.x + fit.dx, y: x.y + fit.dy } : x));
    framesRef.current = list;
    setFrames(list);
  }, [syncedFrames, loadFrame, kind]);
  useEffect(() => {
    const down = () => (pressing.current = true);
    const up = () => {
      pressing.current = false;
      setTimeout(hugNow, 0);
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, [hugNow]);
  useEffect(() => {
    const t = setTimeout(hugNow, 0);
    return () => clearTimeout(t);
  }, [source, selection, hugNow]);

  /**
   * Frame selection, like Figma's (⌥⌘G): the picked shapes move into a new artboard that wraps them, on the same
   * spot on the canvas; the rest stay where they were.
   */
  const frameSelection = useCallback(() => {
    const ids = selectionRef.current.ids;
    if (!ids.length) return;
    const src = sourceRef.current;
    const d = parseSvg(src);
    const picked = new Set(ids);
    const inPicked = (n: SvgNode) => {
      for (let id: number | null = n.id; id !== null && id !== undefined; id = d.nodes[id].parent) if (picked.has(id)) return true;
      return false;
    };
    const fit = fitArtboard(
      deleteNodes(
        src,
        d.shapes.filter((n) => !inPicked(n)).map((n) => n.id),
      ),
    );
    if (!fit) return;
    const list = syncedFrames();
    const current = list.find((f) => f.id === activeRef.current) ?? list[0];
    const frame: StudioFrame = {
      id: newFrameId(),
      name: nextIconName(list.map((f) => f.name)),
      source: fit.source,
      x: current.x + fit.dx,
      y: current.y + fit.dy,
    };
    record();
    const rest = list.map((f) => (f.id === current.id ? { ...f, source: deleteNodes(src, ids) } : f));
    loadFrame(frame, [...rest, frame]);
  }, [syncedFrames, loadFrame, record]);

  /** Resize to fit, like Figma's (a double-click on a frame's edge): the artboard wraps its drawing, which stays put. */
  const fitFrame = useCallback(() => {
    const fit = fitArtboard(sourceRef.current);
    if (!fit) return;
    const list = syncedFrames();
    const current = list.find((f) => f.id === activeRef.current) ?? list[0];
    const next = { ...current, source: fit.source, x: current.x + fit.dx, y: current.y + fit.dy };
    record();
    loadFrame(
      next,
      list.map((f) => (f.id === current.id ? next : f)),
    );
  }, [syncedFrames, loadFrame, record]);

  const deleteFrame = useCallback(() => {
    const list = syncedFrames();
    if (list.length < 2) return deleteFrames([activeRef.current]);
    const gone = activeRef.current;
    const i = list.findIndex((f) => f.id === gone);
    const rest = list.filter((f) => f.id !== gone);
    record();
    loadFrame(rest[Math.max(0, i - 1)], rest);
  }, [syncedFrames, loadFrame, record, deleteFrames]);

  /** Without a file: keep this icon in My files (needs a Motvin account). */
  const saveToFiles = async () => {
    if (!signedInOwner) {
      openAuth('login');
      return;
    }
    const created = await createFile(signedInOwner, { name, source: sourceRef.current });
    router.push(`/studio/icon/${created.id}`);
  };

  const shareUrl = () => `${window.location.origin}${studioHref(sourceRef.current, name)}`;

  const copy = useCallback(
    async (text: string, message: string) => {
      try {
        await navigator.clipboard.writeText(text);
        flash(message);
      } catch {
        flash('Copy failed — your browser blocked the clipboard');
      }
    },
    [flash],
  );

  /* ------------------------------------------------- copy / paste as */

  // The picked shapes as their own SVG, else the whole icon.
  // Clean, as an export: editor notes gone, smoothed or rounded corners drawn as paths (it leaves the app).
  const pickedSvg = useCallback(() => {
    const picked = sel.ids.length ? shapesToSvg(sourceRef.current, sel.ids, { paints: true }) : null;
    return exportSvg(parseSvg(picked || sourceRef.current));
  }, [sel]);
  /** ⇧⌘C: a PNG of the picked shapes (or the icon), 512px, to paste into chats, docs or design apps. */
  /** The picked shapes alone (or the icon), cropped to them with their strokes, like Figma's layer copies and exports. */
  const croppedSvg = useCallback(() => {
    let svg = pickedSvg();
    const d = parseSvg(sourceRef.current);
    let [, , vw, vh] = viewBoxOf(d);
    // The picked shapes alone, cropped to them (their strokes included), like Figma's.
    const b = sel.ids.length ? selectionBounds(d, sel.ids) : null;
    if (b) {
      const pad = Math.max(
        0,
        ...sel.ids.map((id) => {
          const n = d.nodes[id];
          const st = n ? inherited(d, n, 'stroke') : undefined;
          return n && st && st !== 'none' ? (parseFloat(inherited(d, n, 'stroke-width') ?? '1') || 0) / 2 : 0;
        }),
      );
      const box = [b[0] - pad, b[1] - pad, b[2] - b[0] + 2 * pad, b[3] - b[1] + 2 * pad].map((v) => +v.toFixed(3));
      [vw, vh] = [box[2], box[3]];
      svg = svg.replace(/<svg\b[^>]*>/, (tag) =>
        tag
          .replace(/\sviewBox="[^"]*"/, ` viewBox="${box.join(' ')}"`)
          .replace(/\swidth="[^"]*"/, ` width="${box[2]}"`)
          .replace(/\sheight="[^"]*"/, ` height="${box[3]}"`),
      );
    }
    return { svg, vw, vh };
  }, [pickedSvg, sel]);
  const copyPng = useCallback(() => {
    const { svg, vw, vh } = croppedSvg();
    // At 2×, like Figma's, at most 4096 across, and its own shape (not squared).
    const k = Math.min(2, 4096 / Math.max(vw, vh, 1));
    const [pw, ph] = [Math.max(1, Math.round(vw * k)), Math.max(1, Math.round(vh * k))];
    // The image is made inside the clipboard write, so the browser still counts it as part of the click.
    const png = pngOf(svg, pw, ph);
    navigator.clipboard
      .write([new ClipboardItem({ 'image/png': png })])
      .then(() => flash('PNG copied'))
      .catch(() => flash('Copy failed — your browser blocked the clipboard'));
  }, [croppedSvg, flash]);
  /** Copy properties (⌥⌘C) / Paste properties (⌥⌘V): the colours, line and opacity of one shape onto others. */
  const copiedLook = useRef<Record<string, string | null> | null>(null);
  // A picture fill's own data, for pasting into another artboard.
  const copiedLookDefs = useRef('');
  const [hasLook, setHasLook] = useState(false);
  const copyLook = useCallback(() => {
    const n = doc.nodes[sel.ids[0]];
    if (!n) return;
    copiedLook.current = {
      ...Object.fromEntries(LOOK_ATTRS.map((k) => [k, inherited(doc, n, k) ?? null])),
      opacity: attr(n, 'opacity') ?? null,
    };
    const live0 = parseSvg(sourceRef.current);
    copiedLookDefs.current = live0.nodes[n.id] ? imageDefsFor(sourceRef.current, live0, [live0.nodes[n.id]]) : '';
    setHasLook(true);
    flash('Properties copied');
  }, [doc, sel, flash]);
  const pasteLook = useCallback(() => {
    const look = copiedLook.current;
    if (!look) return flash('Copy properties from a shape first');
    if (!sel.ids.length) return;
    // A picked group passes the look on to every shape in it.
    const ids = new Set<number>();
    const walk = (id: number) => {
      const n = doc.nodes[id];
      if (!n) return;
      if (n.tag === 'g') n.children.forEach(walk);
      else ids.add(id);
    };
    sel.ids.forEach(walk);
    const brought = bringPictureFill(sourceRef.current, look.fill ?? null, copiedLookDefs.current);
    commit(setAttrsOn(brought.source, [...ids], { ...look, fill: brought.fill }));
  }, [doc, sel, commit, flash]);

  /* ------------------------------------------------------------ actions */

  const tidy = useCallback(() => {
    const result = tidySvg(sourceRef.current);
    if (result.error) {
      flash(`Can't tidy yet: ${result.error}`);
      return;
    }
    if (result.source === sourceRef.current) {
      flash('Already tidy');
      return;
    }
    commit(result.source);
    setSelection(EMPTY_SELECTION);
    flash('Tidied');
  }, [commit, flash]);

  const remove = useCallback(() => {
    if (sel.points) {
      commit(deletePoints(sourceRef.current, sel.points));
      setSelection({ ids: [...new Set(sel.points.map((p) => p.id))], point: null });
    } else if (sel.point) {
      commit(deletePoint(sourceRef.current, sel.point.id, sel.point.key));
      setSelection({ ids: [sel.point.id], point: null });
    } else if (sel.ids.length) {
      // Like Figma: layers inside an instance are hidden, not deleted (the instance keeps them, hidden).
      const { remove: gone, hide } = deleteOrHide(parseSvg(sourceRef.current), sel.ids);
      const hidden = hide.length ? setAttrsOn(sourceRef.current, hide, { visibility: 'hidden' }) : sourceRef.current;
      commit(gone.length ? deleteNodes(hidden, gone) : hidden);
      setSelection(EMPTY_SELECTION);
    } else if (sel.frame) {
      // The artboard itself is selected: Delete removes the icon, like deleting a Figma frame.
      deleteFrame();
    }
  }, [sel, commit, deleteFrame]);

  const canSplit = sel.ids.length === 1 && doc.nodes[sel.ids[0]]?.tag === 'path' && splitNode(source, sel.ids[0], sel.point?.key).source !== source;

  /** Starts (or, with null, ends) cropping a picture on the canvas: the shape becomes a window onto it. */
  const cropImage = useCallback(
    (id: number | null, layer: number | null = null) => {
      if (id === null) {
        cropRef.current = null;
        setCropping(null);
        return;
      }
      const d = parseSvg(sourceRef.current);
      const t = cropNodes(d, id, layer);
      const f = t ? imageFillOf(d, t.pic) : null;
      const b = t ? fillBox(t.shape) : null;
      if (!t || !f || !b) return;
      if (f.mode !== 'crop') commit(updateImageFill(sourceRef.current, t.pic.id, { mode: 'crop', crop: cropFor(f, b, picturePlacement(f, b)) }));
      cropRef.current = cropBase(sourceRef.current, id, layer);
      setCropping({ id, layer, frame: activeRef.current });
    },
    [commit],
  );
  /** Cropping: a corner of the whole picture dragged, scaling it; one undo step on release. */
  const cropScaleStart = useRef<string | null>(null);
  const cropScale = useCallback(
    (box: [number, number, number, number], done: boolean) => {
      const crop = cropRef.current;
      if (!crop) return;
      cropScaleStart.current ??= sourceRef.current;
      const start = cropScaleStart.current;
      const d = parseSvg(start);
      const t = cropNodes(d, crop.id, crop.layer);
      const f = t ? imageFillOf(d, t.pic) : null;
      if (!t || !f) return;
      const next = updateImageFill(start, t.pic.id, { crop: cropFor(f, crop.box, [box[0], box[1], box[2], box[3]]) });
      if (!done) return live(next);
      cropScaleStart.current = null;
      sourceRef.current = start;
      commit(next);
    },
    [commit, live],
  );
  // Figma's gradient handles: on the picked shape while its Fill (or Stroke) card is open and it has a gradient.
  const paintEdit = useSyncExternalStore(subscribePaintOpen, paintOpen, paintOpenServer);
  // The phone card's picture is made only on a phone: made on every change (hidden on a computer), a file with a big
  // photo lagged on every drag.
  const onPhone = useSyncExternalStore(subscribePhone, phoneNow, () => false);
  const gradStart = useRef<string | null>(null);
  const gradHandles = (() => {
    const id = sel.ids[0];
    const node = paintEdit && id !== undefined ? doc.nodes[id] : undefined;
    const g = node && paintEdit ? gradientOf(doc, node, paintEdit) : null;
    const b = g ? selectionBounds(doc, [id]) : null;
    if (!g || !b || !paintEdit) return null;
    const prop = paintEdit;
    return {
      kind: g.kind,
      box: [b[0], b[1], b[2] - b[0], b[3] - b[1]] as const,
      angle: g.angle,
      onAngle: (angle: number, done: boolean) => {
        gradStart.current ??= sourceRef.current;
        const start = gradStart.current;
        const next = setGradient(start, sel.ids, { ...g, angle }, prop);
        if (!done) return live(next);
        gradStart.current = null;
        sourceRef.current = start;
        commit(next);
      },
      center: g.center,
      radius: g.radius,
      onRadial: (center: [number, number], radius: number, done: boolean) => {
        gradStart.current ??= sourceRef.current;
        const start = gradStart.current;
        const next = setGradient(start, sel.ids, { ...g, center, radius }, prop);
        if (!done) return live(next);
        gradStart.current = null;
        sourceRef.current = start;
        commit(next);
      },
    };
  })();
  // Cropping ends when the picture is let go (another pick, Esc, another artboard), like Figma's.
  // (The artboard's own picture crops while the artboard is picked.)
  const cropOnRoot = !!cropping && cropping.id === doc.root?.id && sel.ids.length === 0 && !!sel.frame;
  const cropOn = cropping && cropping.frame === activeId && ((sel.ids.length === 1 && sel.ids[0] === cropping.id) || cropOnRoot) ? cropping : null;
  const cropGhost = (() => {
    const t = cropOn ? cropNodes(doc, cropOn.id, cropOn.layer) : null;
    const n = t?.shape;
    const f = t ? imageFillOf(doc, t.pic) : null;
    const b = n ? fillBox(n) : null;
    if (!f || !b) return null;
    const [nw, nh] = f.turn % 2 ? [f.h, f.w] : [f.w, f.h];
    const angle = n && n.tag === 'rect' ? imageAngle(n) : 0;
    return {
      href: f.href,
      box: picturePlacement(f, b),
      w: f.w,
      h: f.h,
      turn: f.turn,
      transform: turnTransform(f.turn, nw, nh),
      // Its adjustments (exposure, …) show on the faint part too.
      filter: attr(f.image, 'filter'),
      // A turned shape: the picture turns with it, about the shape's middle.
      angle,
      center: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] as [number, number],
      // The artboard can't be dragged to pan its picture (that moves the artboard): the picture is dragged instead.
      pan: n === doc.root,
    };
  })();
  useEffect(() => {
    if (!cropOn) cropRef.current = null;
    if (cropOn || !cropping) return;
    const t = setTimeout(() => setCropping(null));
    return () => clearTimeout(t);
  }, [cropOn, cropping]);
  const imagePickFor = useRef<number[] | null>(null);
  /** A picture style waiting for its new picture (Replace, from the Colour styles list). */
  const stylePicFor = useRef<string | null>(null);
  /** One picture into shapes: pictures already there are replaced (their mode kept); the other shapes get one. */
  const fillShapesWith = useCallback(
    (picture: Blob, targets: number[]) =>
      void imageLayerData(picture)
        .then(({ href, width, height }) => {
          const d = parseSvg(sourceRef.current);
          const has = targets.filter((t) => imageFillOf(d, d.nodes[t]));
          const rest = targets.filter((t) => !has.includes(t));
          let next = rest.length ? fillWithImage(sourceRef.current, rest, href, { w: width, h: height }) : sourceRef.current;
          for (const t of has) next = updateImageFill(next, t, { href, w: width, h: height });
          // A picture chosen by hand unlinks a picture style, like Figma's.
          if (next !== sourceRef.current) commit(detachColourStyle(next, targets, 'fill'));
        })
        .catch((err: Error) => flash(err.message)),
    [commit, flash],
  );
  /** Figma's Place image: pictures waiting under the cursor, placed one per click or drag. */
  const [placing, setPlacing] = useState<{
    files: File[];
    url: string;
    ratio: number;
    area: { left: number; top: number; width: number; height: number };
  } | null>(null);
  const startPlacing = useCallback(
    (files: File[]) => {
      const r = boxRefOfViewport();
      if (!files.length || !r) return setPlacing(null);
      const url = URL.createObjectURL(files[0]);
      const img = new Image();
      img.onload = () =>
        setPlacing({
          files,
          url,
          ratio: img.naturalHeight / Math.max(1, img.naturalWidth),
          area: { left: r.left, top: r.top, width: r.width, height: r.height },
        });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        flash('Could not read that picture');
      };
      img.src = url;
    },
    [flash],
  );
  const imageTools = useMemo(
    () => ({
      // Like Figma: one picture for every selected shape (and every fill picked).
      onChoose: (ids: number | number[]) => {
        imagePickFor.current = Array.isArray(ids) ? ids : [ids];
        layerImageRef.current?.click();
      },
      onResetSize: (id: number) => {
        const d = parseSvg(sourceRef.current);
        const n = d.nodes[id];
        const f = imageFillOf(d, n);
        if (!n || !f || n.tag !== 'rect') return;
        // The picture's own pixels, in this artboard's units (a canvas layer's are pixels already).
        const k = viewBoxOf(d)[2] / iconSize(sourceRef.current).w;
        const sized = setAttrsOn(sourceRef.current, [id], { width: fmt(f.w * k, 3), height: fmt(f.h * k, 3) });
        commit(updateImageFill(sized, id, { mode: 'fill' }));
      },
      onCrop: (id: number | null, layer: number | null = null) => cropImage(id, layer),
      cropping: cropOn?.id ?? null,
      croppingLayer: cropOn?.layer ?? null,
      onExport: (id: number) => {
        // The picture itself, in the format it was dropped in (its own file when it was small enough to keep).
        const d = parseSvg(sourceRef.current);
        const f = imageFillOf(d, d.nodes[id]);
        if (!f) return;
        const ext = { png: 'png', jpeg: 'jpg', webp: 'webp', gif: 'gif' }[/^data:image\/(\w+)/.exec(f.href)?.[1] ?? ''] ?? 'png';
        // Decoded right here (it's embedded data, nothing to ask a server for).
        const [head, data] = f.href.split(',');
        const bytes = Uint8Array.from(atob(data ?? ''), (c) => c.charCodeAt(0));
        const b = new Blob([bytes], { type: /^data:([^;]+)/.exec(head)?.[1] ?? 'image/png' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        // A picture in a fill stack takes its shape's name.
        const host = d.nodes[id].parent !== null ? attr(d.nodes[d.nodes[id].parent!], 'id') : undefined;
        const owner = host ? d.shapes.find((n) => attr(n, 'fill') === `url(#${host})`) : undefined;
        a.download = `${(attr(d.nodes[id], 'data-name') ?? (owner && attr(owner, 'data-name')) ?? 'Image').replace(/[\\/:*?"<>|]+/g, '-')}.${ext}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      },
      tracing,
      onTrace: (id: number, opts: TraceOptions) => {
        if (tracing) return;
        const d = parseSvg(sourceRef.current);
        const n = d.nodes[id];
        if (!n) return;
        // The picture as it shows in its shape: an image fill (in its mode, crop and turn) or an <image> element.
        const f = n.tag === 'image' ? null : imageFillOf(d, n);
        let src: { href: string; box: [number, number, number, number]; place: [number, number, number, number]; turn: number } | null = null;
        if (f) {
          const b = fillBox(n);
          if (b) src = { href: f.href, box: b, place: picturePlacement(f, b), turn: f.turn };
        } else if (n.tag === 'image') {
          const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => parseFloat(attr(n, k) ?? '0') || 0);
          if (w > 0 && h > 0) src = { href: attr(n, 'href') ?? attr(n, 'xlink:href') ?? '', box: [x, y, x + w, y + h], place: [x, y, w, h], turn: 0 };
        }
        if (!src?.href) return flash('This picture can’t be traced');
        setTracing(true);
        void layerPixels(src.href, src.box, src.place, src.turn, traceSize(opts.detail))
          .then((px) => traceImage(px, opts, { x: src.box[0], y: src.box[1], width: src.box[2] - src.box[0], height: src.box[3] - src.box[1] }))
          .then((markup) => {
            if (!markup) return flash('Nothing to trace: try more colours');
            const now = sourceRef.current;
            const d2 = parseSvg(now);
            const node = d2.nodes[id];
            if (!node) return;
            // Right above the picture, turned and moved with it (its own transform); the artboard's picture: on top.
            const t = node.parent !== null ? attr(node, 'transform') : undefined;
            const shapes = roundTraced(t ? markup.replace('<g data-name="Trace">', `<g data-name="Trace" transform="${t}">`) : markup);
            const edit = node.parent === null ? appendToRootEdit(d2, shapes) : insertAfterEdit(now, node, shapes);
            if (!edit) return;
            const added = applyEdits(now, [edit]);
            const after = parseSvg(added);
            // The new group: the element that starts where the inserted markup does.
            const at = edit.start + edit.text.indexOf('<');
            const traced = after.nodes.find((x) => x.start === at)?.id;
            // The picture is hidden, so the shapes read on their own (its eye in Layers brings it back).
            const next = node.parent === null ? added : setAttrsOn(added, [id], { visibility: 'hidden' });
            commit(next);
            // Its shapes picked (a selection holds shapes, not groups).
            setSelection({ ids: traced !== undefined ? (after.nodes[traced]?.children ?? []) : [], point: null });
          })
          .catch(() => flash('Could not trace that picture'))
          .finally(() => setTracing(false));
      },
    }),
    [commit, cropImage, cropOn, tracing, flash],
  );
  // A picture has no outline to edit: path tools leave image layers alone (they'd only find a rectangle there).
  const pickedImage = sel.ids.some((id) => doc.nodes[id] && shapesWithin(doc, doc.nodes[id]).some((s) => doc.nodes[s]?.tag === 'image'));
  const pickedImageRef = useRef(pickedImage);
  useEffect(() => {
    pickedImageRef.current = pickedImage;
  });
  const noImages = useCallback(() => {
    if (pickedImageRef.current) flash('Pictures can’t be edited as paths');
    return !pickedImageRef.current;
  }, [flash]);
  const split = useCallback(() => {
    if (sel.ids.length !== 1 || !noImages()) return;
    const cut = splitPreview(sourceRef.current, sel.ids[0], sel.point?.key)?.cut;
    const result = splitNode(sourceRef.current, sel.ids[0], sel.point?.key);
    if (result.source === sourceRef.current) return;
    if (cut) markCutSpot(cut);
    commit(result.source);
    setSelection({ ids: result.select ?? [], point: null });
  }, [noImages, sel, commit]);

  const join = useCallback(() => {
    if (!noImages()) return;
    // A boolean group picked: Flatten makes it its result, one path (like Figma's ⌘E).
    // A turned picture keeps its angle in the path it becomes.
    const src = pinTurnedPictures(sourceRef.current, sel.ids);
    const d0 = parseSvg(src);
    const bg = boolGroupOf(d0, sel.ids);
    const result = bg && shapesWithin(d0, bg).every((id) => sel.ids.includes(id)) ? flattenBool(src, sel.ids) : joinNodes(src, sel.ids);
    if (result.source === src) return;
    commit(result.source);
    setSelection({ ids: result.select ?? [], point: null });
  }, [noImages, sel, commit]);

  const duplicate = useCallback(() => {
    // With the icon itself selected (its frame), ⌘D copies the whole icon, like duplicating a Figma frame.
    if (!sel.ids.length && sel.frame) return addFrame(true);
    if (!sel.ids.length) return;
    const result = duplicateOrInstance(sourceRef.current, sel.ids);
    commit(result.source);
    setSelection({ ids: result.select ?? [], point: null });
  }, [sel, commit, addFrame]);

  const toPath = useCallback(() => {
    const src = pinTurnedPictures(sourceRef.current, sel.ids);
    const next = convertToPath(src, sel.ids);
    if (next !== src) commit(next);
  }, [sel, commit]);
  const flip = useCallback((axis: 'h' | 'v') => commit(flipNodes(sourceRef.current, sel.ids, axis)), [sel, commit]);
  /** Scale tool's typed percentage: the picked layers grow from their top-left corner, their look with them (Figma's). */
  const scaleSelection = useCallback(
    (k: number) => {
      const src = sourceRef.current;
      const box = selectionBounds(parseSvg(src), sel.ids);
      if (!box || !(k > 0)) return;
      const [w, h] = [box[2] - box[0], box[3] - box[1]];
      const sized = setSelectionBox(src, sel.ids, { x: box[0], y: box[1], w: w * k, h: h * k });
      commit(scaleLooks(sized, sel.ids, k, [box[0], box[1]], [box[0], box[1]]));
    },
    [sel, commit],
  );

  /** Layer order, group and ungroup, like Figma's Object menu. */
  const applyResult = useCallback(
    (result: { source: string; select?: number[] }) => {
      if (result.source === sourceRef.current) return;
      commit(result.source);
      setSelection({ ids: result.select ?? [], point: null });
    },
    [commit],
  );

  const saveReference = useCallback(
    (next: Reference | null) => {
      setReferenceState(next);
      if (file) void updateFile(file.owner, file.id, { reference: next }, { touch: false });
    },
    [file],
  );
  const togglePicture = useCallback(() => {
    if (reference) saveReference({ ...reference, visible: !reference.visible });
  }, [reference, saveReference]);
  // The picture's settings show on the right when nothing is picked.
  const pickPicture = useCallback(() => {
    const s: Selection = { ids: [], point: null };
    setSelection(s);
    setPictureSel(s);
  }, []);
  /** Place a picture to draw or trace over, fitted inside the frame. */
  const placePicture = useCallback(
    (blob: Blob) => {
      const [x, y, width, height] = viewBoxOf(parseSvg(sourceRef.current));
      void placeImage(blob, { x, y, width, height })
        .then((ref) => {
          saveReference(ref);
          setSelection(EMPTY_SELECTION);
          flash('Picture placed. Trace it, or draw over it');
        })
        .catch((err: Error) => flash(err.message));
    },
    [saveReference, flash],
  );
  /**
   * A dropped, pasted or placed picture becomes an image layer, like Figma: at its own size, centred on `at` (canvas
   * pixels; the middle of the view when not given). Over an artboard it goes into that artboard (shrunk to fit it
   * when bigger); elsewhere it is a layer of its own on the canvas.
   */
  const placeImageLayer = useCallback(
    (blobs: Blob | Blob[], at?: Point, onto?: number | null, box?: [number, number, number, number]) => {
      const files = (Array.isArray(blobs) ? blobs : [blobs]).slice(0, 24);
      void Promise.all(
        files.map((blob) =>
          imageLayerData(blob).then((d) => ({ ...d, name: blob instanceof File ? blob.name.replace(/\.[a-z0-9]+$/i, '') || undefined : undefined })),
        ),
      )
        .then((pics) => {
          if (!pics.length) return;
          // Dropped on a shape: the shape is filled with the picture, like Figma's.
          if (onto !== undefined && onto !== null && pics.length === 1) {
            const next = fillWithImage(sourceRef.current, [onto], pics[0].href, { w: pics[0].width, h: pics[0].height });
            if (next !== sourceRef.current) applyResult({ source: next, select: [onto] });
            return;
          }
          const r = boxRefOfViewport();
          // `box` (canvas px): dragged out with Place image, the picture goes exactly there.
          const p: Point = box
            ? [box[0] + box[2] / 2, box[1] + box[3] / 2]
            : (at ?? (r && toCanvasRef.current ? toCanvasRef.current(r.left + r.width / 2, r.top + r.height / 2) : [0, 0]));
          const sc = box ? box[2] / pics[0].width : 1;
          // Several pictures go side by side, like Figma's, a gap apart, the row centred where they were dropped.
          const GAP = 20;
          const rowW = pics.reduce((t, q) => t + q.width * sc, 0) + GAP * (pics.length - 1);
          const rowH = Math.max(...pics.map((q) => q.height * sc));
          const list = syncedFrames();
          const empty = list.length === 1 && isEmptyBoard(list[0].source);
          const board = empty
            ? null
            : [...list].reverse().find((f) => {
                if (f.free) return false;
                const sz = iconSize(f.source);
                return p[0] >= f.x && p[0] <= f.x + sz.w && p[1] >= f.y && p[1] <= f.y + sz.h;
              });
          if (board) {
            // Over an artboard: into it, shrunk together to fit it when bigger.
            if (board.id !== activeRef.current) loadFrame(board, list, EMPTY_SELECTION);
            const d = parseSvg(sourceRef.current);
            const [vx, vy, vw, vh] = viewBoxOf(d);
            const k = vw / iconSize(sourceRef.current).w;
            const fit = box ? 1 : Math.min(1, vw / (rowW * k), vh / (rowH * k));
            const c: Point = [vx + (p[0] - board.x) * k, vy + (p[1] - board.y) * k];
            let x = box ? c[0] - (rowW * k) / 2 : Math.min(Math.max(c[0] - (rowW * k * fit) / 2, vx), vx + vw - rowW * k * fit);
            let src = sourceRef.current;
            const ids: number[] = [];
            for (const q of pics) {
              const [w, h] = [q.width * sc * k * fit, q.height * sc * k * fit];
              const y = box ? c[1] - h / 2 : Math.min(Math.max(c[1] - h / 2, vy), vy + vh - h);
              const added = addImageRect(src, q.href, { w: q.width, h: q.height }, [x, y, w, h], q.name);
              src = added.source;
              ids.push(...added.select);
              x += w + GAP * k * fit;
            }
            applyResult({ source: src, select: ids });
            return;
          }
          // On the canvas: each picture a layer of its own, in canvas pixels.
          let frames = empty ? [] : list;
          let x = p[0] - rowW / 2;
          let last: { frame: StudioFrame; ids: number[] } | null = null;
          for (const q of pics) {
            const [qw, qh] = [q.width * sc, q.height * sc];
            const y = p[1] - qh / 2;
            const blank = setRootAttr(
              setRootAttr(blankBoard(qw, qh), 'viewBox', `${fmt(x, 3)} ${fmt(y, 3)} ${fmt(qw, 3)} ${fmt(qh, 3)}`),
              'overflow',
              'visible',
            );
            const added = addImageRect(blank, q.href, { w: q.width, h: q.height }, [x, y, qw, qh], q.name);
            const taken = frames.filter((f) => f.free).flatMap((f) => [...f.source.matchAll(/ data-name="([^"]*)"/g)].map((m) => m[1]));
            const src = nameLayers(added.source, taken);
            const hug = hugFree(src);
            const out = hug ? hug.source : src;
            const [fx, fy] = viewBoxOf(parseSvg(out));
            const frame: StudioFrame = { id: newFrameId(), name: 'Layer', source: out, x: fx, y: fy, free: true };
            frames = [...frames, frame];
            last = { frame, ids: added.select };
            x += qw + GAP;
          }
          if (!last) return;
          record();
          loadFrame(last.frame, frames, { ids: last.ids, point: null });
        })
        .catch((err: Error) => flash(err.message));
    },
    [syncedFrames, loadFrame, applyResult, record, flash],
  );
  /** Image Trace: the picture becomes filled shapes, in one group, picked so it can be moved or ungrouped. */
  const tracePicture = useCallback(
    (opts: TraceOptions) => {
      if (!reference || tracing) return;
      setTracing(true);
      void referencePixels(reference, traceSize(opts.detail))
        .then((px) => traceImage(px, opts, reference))
        .then((markup) => {
          if (!markup) return flash('Nothing to trace: try more colours');
          const d = parseSvg(sourceRef.current);
          const edit = appendToRootEdit(d, roundTraced(markup));
          if (!edit) return;
          const next = applyEdits(sourceRef.current, [edit]);
          const after = parseSvg(next);
          const root = after.root;
          const id = root?.children[root.children.length - 1];
          // The traced shapes picked (a selection holds shapes, not their group).
          applyResult({ source: next, select: id !== undefined ? (after.nodes[id]?.children ?? []) : [] });
          // The picture dims so the traced shapes read on top of it.
          saveReference({ ...reference, opacity: Math.min(reference.opacity, 0.25) });
        })
        .catch(() => flash('Could not trace that picture'))
        .finally(() => setTracing(false));
    },
    [reference, tracing, applyResult, saveReference, flash],
  );
  const pictureTools = useMemo<PictureTools | null>(
    () =>
      kind === 'logo'
        ? {
            picture: reference,
            tracing,
            onPlace: () => imageRef.current?.click(),
            onChange: saveReference,
            onRemove: () => saveReference(null),
            onTrace: tracePicture,
          }
        : null,
    [kind, reference, tracing, saveReference, tracePicture],
  );
  /** Eyedropper (I): picks any colour on screen (the picture, another shape) and fills the picked shapes with it. */
  const pickColour = useCallback(() => {
    const Dropper = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (!Dropper) return flash('This browser has no eyedropper (try Chrome or Edge)');
    const ids = sel.ids;
    if (!ids.length) return flash('Pick a shape first, then its colour');
    void new Dropper()
      .open()
      .then((r) => commit(setAttrsOn(sourceRef.current, ids, { fill: r.sRGBHex })))
      .catch(() => {});
  }, [sel, commit, flash]);

  // The layer list's handlers and icons stay the same object between edits, so it only redraws when it changes.
  const toggleVisible = useCallback(
    (id: number, visible: boolean) => {
      // A shape in a boolean group: its eye leaves it out of the result (it is never drawn itself).
      const d0 = parseSvg(sourceRef.current);
      const parent = d0.nodes[d0.nodes[id]?.parent ?? -1];
      if (boolOf(parent)) return commit(setAttrsOn(sourceRef.current, [id], { [BOOL_OFF_ATTR]: visible ? null : 'true' }));
      commit(setAttrsOn(sourceRef.current, [id], { visibility: visible ? null : 'hidden' }));
    },
    [commit],
  );
  const renameLayer = useCallback(
    (id: number, next: string) => {
      const doc0 = parseSvg(sourceRef.current);
      const node = doc0.nodes[id];
      if (!node) return;
      // An empty name goes back to the numbered one ("Path 3").
      commit(setAttrsOn(sourceRef.current, [id], { [NAME_ATTR]: next.trim() || null }));
    },
    [commit],
  );
  const doneRenaming = useCallback(() => setRenaming(null), []);
  /** The Keyboard shortcuts panel (⌃⇧?). */
  const [keysOpen, setKeysOpen] = useState(false);
  /** The Performance panel (like Spline's), dropping down under its button: the button's box, or null when closed. */
  const [perfAt, setPerfAt] = useState<DOMRect | null>(null);
  /** Rename layers (⌘R with several picked): their ids in layer order (top first). */
  const [batchRename, setBatchRename] = useState<number[] | null>(null);
  const applyBatchRename = useCallback(
    (ids: number[], next: string[]) => {
      let src = sourceRef.current;
      ids.forEach((id, i) => {
        src = setAttrsOn(src, [id], { [NAME_ATTR]: next[i]?.trim() || null });
      });
      commit(src);
    },
    [commit],
  );
  const toggleLayerLock = useCallback((id: number, locked: boolean) => commit(setLocked(sourceRef.current, [id], locked)), [commit]);
  const moveLayers = useCallback(
    (ids: number[], target: number, place: Parameters<typeof moveNodesTo>[3]) => applyResult(moveNodesTo(sourceRef.current, ids, target, place)),
    [applyResult],
  );
  const arrange = useCallback((order: LayerOrder) => sel.ids.length && applyResult(reorderNodes(sourceRef.current, sel.ids, order)), [sel, applyResult]);
  const group = useCallback(() => sel.ids.length && applyResult(groupNodes(sourceRef.current, sel.ids)), [sel, applyResult]);
  // Components, like Figma's: ⌥⌘K makes the selection a main component, ⌥⌘B detaches an instance.
  const createComponent = useCallback(() => sel.ids.length && applyResult(makeSymbol(sourceRef.current, sel.ids)), [sel, applyResult]);
  const createInstance = useCallback(() => {
    if (!sel.ids.length) return;
    // Next to the original, inside the artboard where it fits: right, below, left, above; else nudged over it.
    const d = parseSvg(sourceRef.current);
    const [vx, vy, vw, vh] = viewBoxOf(d);
    const unit = vw / 24;
    const b = selectionBounds(d, sel.ids);
    let at: [number, number] = [unit * 2, unit * 2];
    if (b) {
      const [w, h, gap] = [b[2] - b[0], b[3] - b[1], unit];
      const fits = ([dx, dy]: [number, number]) => b[0] + dx >= vx && b[1] + dy >= vy && b[2] + dx <= vx + vw && b[3] + dy <= vy + vh;
      const spot = (
        [
          [w + gap, 0],
          [0, h + gap],
          [-(w + gap), 0],
          [0, -(h + gap)],
        ] as [number, number][]
      ).find(fits);
      at = spot ?? [Math.min(at[0], vx + vw - b[2]), Math.min(at[1], vy + vh - b[3])];
    }
    applyResult(placeInstance(sourceRef.current, sel.ids, at[0], at[1]));
  }, [sel, applyResult]);
  const detachInstance = useCallback(() => {
    if (!sel.ids.length) return;
    const next = detachSymbol(sourceRef.current, sel.ids);
    if (next !== sourceRef.current) commit(next);
  }, [sel, commit]);
  /* ------------------------------------------------------- styles */

  // Styles are kept with the file (not undo steps), like Figma's local styles.
  const saveColourStyles = useCallback(
    (list: ColourStyle[]) => {
      setColourStyles(list);
      if (file) void updateFile(file.owner, file.id, { colourStyles: list }, { touch: false });
    },
    [file],
  );
  const saveTextStyles = useCallback(
    (list: TextStyle[]) => {
      setTextStyles(list);
      if (file) void updateFile(file.owner, file.id, { textStyles: list }, { touch: false });
    },
    [file],
  );
  const saveEffectStyles = useCallback(
    (list: EffectStyle[]) => {
      setEffectStyles(list);
      if (file) void updateFile(file.owner, file.id, { effectStyles: list }, { touch: false });
    },
    [file],
  );
  /** Rewrites every artboard at once (one undo step): for a style change that reaches linked shapes everywhere. */
  const rewriteAll = useCallback(
    (fn: (source: string) => string, key: string | null) => {
      const list = syncedFrames();
      // Instances redraw from their (restyled) main components too.
      const all = list.map((f) => fn(f.source));
      const masters: Masters = new Map(all.flatMap((src) => [...mastersOf(src)]));
      const next = list.map((f, i) => ({ ...f, source: refreshSymbols(all[i], masters) }));
      if (next.every((f, i) => f.source === list[i].source)) return;
      record(key);
      framesRef.current = next;
      setFrames(next);
      const active = next.find((f) => f.id === activeRef.current);
      if (active && active.source !== sourceRef.current) {
        sourceRef.current = active.source;
        setSource(active.source);
      }
    },
    [syncedFrames, record],
  );
  const styleTools = useMemo<StyleTools>(() => {
    const d = doc;
    const ids = sel.ids;
    const textId = ids.length === 1 && d.nodes[ids[0]] && textOf(d.nodes[ids[0]]) ? ids[0] : null;
    const textNow = textId !== null ? textOf(d.nodes[textId]) : null;
    return {
      colours: colourStyles,
      texts: textStyles,
      effects: effectStyles,
      effectStyle: ids.length ? effectStyleOf(d, ids) : null,
      effectsPicked: ids.length > 0 && styleEffectsOf(d, ids).length > 0,
      onAddEffect: () => {
        const list = styleEffectsOf(d, ids);
        if (!list.length) return;
        const style: EffectStyle = { id: newStyleId(), name: `Effect ${effectStyles.length + 1}`, effects: list };
        saveEffectStyles([...effectStyles, style]);
        commit(applyEffectStyle(sourceRef.current, ids, style));
      },
      onRenameEffect: (id, name) => saveEffectStyles(effectStyles.map((s) => (s.id === id ? { ...s, name: name.trim() || s.name } : s))),
      onRemoveEffect: (id) => {
        saveEffectStyles(effectStyles.filter((s) => s.id !== id));
        // The layers keep their effects; only the link goes, like Figma.
        rewriteAll((src) => src.replace(new RegExp(`\\s+${EFFECT_STYLE_ATTR}="${id}"`, 'g'), ''), null);
      },
      onApplyEffect: (id) => {
        const style = effectStyles.find((s) => s.id === id);
        if (style && ids.length) commit(applyEffectStyle(sourceRef.current, ids, style));
      },
      onDetachEffect: () => ids.length && commit(applyEffectStyle(sourceRef.current, ids, null)),
      onUpdateEffect: (id) => {
        const list = styleEffectsOf(d, ids);
        const old = effectStyles.find((s) => s.id === id);
        if (!old || !list.length) return;
        const style = { ...old, effects: list };
        saveEffectStyles(effectStyles.map((s) => (s.id === id ? style : s)));
        rewriteAll((src) => restyleEffects(src, style), null);
      },
      fillStyle: ids.length ? colourStyleOf(d, ids, 'fill') : null,
      strokeStyle: ids.length ? colourStyleOf(d, ids, 'stroke') : null,
      textStyle: textId !== null ? (attr(d.nodes[textId], TEXT_STYLE_ATTR) ?? null) : null,
      hasSel: ids.length > 0,
      textPicked: !!textNow,
      onAddColour: () => {
        // Made from the picked shape's own colour (its fill, else its stroke), like Figma: it uses the style from now on.
        const n = ids.length ? d.nodes[ids[0]] : undefined;
        const isHex = (v?: string) => !!v && /^#[0-9a-f]{3,8}$/i.test(v);
        const fill = n ? inherited(d, n, 'fill') : undefined;
        const stroke = n ? inherited(d, n, 'stroke') : undefined;
        const paint: 'fill' | 'stroke' | null = isHex(fill) ? 'fill' : (!fill || fill === 'none') && isHex(stroke) ? 'stroke' : null;
        // A picked picture fill makes a picture style, like Figma's image style.
        const pic = n ? imageFillOf(d, n) : null;
        if (pic && ids.length) {
          const style: ColourStyle = {
            id: newStyleId(),
            name: `Image ${colourStyles.filter((c) => c.picture).length + 1}`,
            color: '#d9d9d9',
            picture: stylePictureOf(pic),
          };
          saveColourStyles([...colourStyles, style]);
          commit(applyColourStyle(sourceRef.current, ids, style, 'fill'));
          return;
        }
        // Several fills (plain colours) make a style with all of them, like Figma's.
        const stack = n && fillLayers(d, n) ? styleFillsOf(d, n) : null;
        if (stack && ids.length) {
          const style: ColourStyle = { id: newStyleId(), name: `Colour ${colourStyles.length + 1}`, color: topFill(stack), fills: stack };
          saveColourStyles([...colourStyles, style]);
          commit(applyColourStyle(sourceRef.current, ids, style, 'fill'));
          return;
        }
        const color = paint === 'fill' ? fill!.toLowerCase() : paint === 'stroke' ? stroke!.toLowerCase() : '#6555dc';
        const style = { id: newStyleId(), name: `Colour ${colourStyles.length + 1}`, color };
        saveColourStyles([...colourStyles, style]);
        // A shape in Auto colour (currentColor) keeps it: the style is only saved, never painted over it.
        if (ids.length && paint) commit(applyColourStyle(sourceRef.current, ids, style, paint));
      },
      pictureSelected: ids.length === 1 && !!d.nodes[ids[0]] && !!imageFillOf(d, d.nodes[ids[0]]),
      fillsSelected: ids.length === 1 && !!d.nodes[ids[0]] && !!fillLayers(d, d.nodes[ids[0]]) && !!styleFillsOf(d, d.nodes[ids[0]]),
      onUpdatePicture: (id) => {
        // Like Figma's Update style: the picked shape's picture, adjustments and fit become the style's.
        const n = ids.length === 1 ? d.nodes[ids[0]] : undefined;
        const pic = n ? imageFillOf(d, n) : null;
        const old = colourStyles.find((c) => c.id === id);
        // A style with several fills takes the picked shape's stack the same way.
        const stack = n && old?.fills ? styleFillsOf(d, n) : null;
        if (old?.fills && stack && stack.length > 1) {
          const style = { ...old, fills: stack, color: topFill(stack) };
          saveColourStyles(colourStyles.map((c) => (c.id === id ? style : c)));
          const cur = sourceRef.current;
          // Every linked shape follows, then the picked one is linked (its stack is already the style's).
          rewriteAll((src) => {
            const out = restyleColour(src, style, old.color, old.fills);
            return src === cur ? applyColourStyle(out, ids, style, 'fill') : out;
          }, null);
          return;
        }
        if (!pic || !old?.picture) return;
        const style = { ...old, picture: stylePictureOf(pic) };
        saveColourStyles(colourStyles.map((c) => (c.id === id ? style : c)));
        // One undo step: the picked shape is linked, then every linked shape in every artboard follows.
        const cur = sourceRef.current;
        rewriteAll((src) => restylePicture(src === cur ? applyColourStyle(src, ids, style, 'fill') : src, style), null);
      },
      onReplacePicture: (id) => {
        stylePicFor.current = id;
        layerImageRef.current?.click();
      },
      onRenameColour: (id, name) => saveColourStyles(colourStyles.map((c) => (c.id === id ? { ...c, name: name.trim() || c.name } : c))),
      onEditColour: (id, color) => {
        const old = colourStyles.find((c) => c.id === id);
        if (!old || old.color === color) return;
        // Several fills: the swatch edits the top visible one.
        const top = old.fills ? old.fills.map((l) => !l.hidden).lastIndexOf(true) : -1;
        const fills = old.fills?.map((l, i) => (i === (top < 0 ? old.fills!.length - 1 : top) ? { ...l, fill: color } : l));
        const style = { ...old, color, ...(fills ? { fills } : {}) };
        saveColourStyles(colourStyles.map((c) => (c.id === id ? style : c)));
        rewriteAll((src) => restyleColour(src, style, old.color, old.fills), `style:${id}`);
      },
      onRemoveColour: (id) => {
        saveColourStyles(colourStyles.filter((c) => c.id !== id));
        rewriteAll((src) => src.replace(new RegExp(`\\s+data-mvs-(fill|stroke)-style="${id}"`, 'g'), ''), null);
      },
      onApplyColour: (id, paint) => {
        const style = colourStyles.find((c) => c.id === id);
        if (style && ids.length) commit(applyColourStyle(sourceRef.current, ids, style, paint));
      },
      onDetachColour: (paint) => ids.length && commit(detachColourStyle(sourceRef.current, ids, paint)),
      onAddText: () => {
        if (!textNow || textId === null) return;
        const style: TextStyle = {
          id: newStyleId(),
          name: `Text ${textStyles.length + 1}`,
          font: textNow.font,
          size: textNow.size,
          spacing: textNow.spacing,
          leading: textNow.leading,
          textCase: textNow.textCase,
        };
        saveTextStyles([...textStyles, style]);
        commit(setAttrsOn(sourceRef.current, [textId], { [TEXT_STYLE_ATTR]: style.id }));
      },
      onRenameText: (id, name) => saveTextStyles(textStyles.map((t) => (t.id === id ? { ...t, name: name.trim() || t.name } : t))),
      onRemoveText: (id) => {
        saveTextStyles(textStyles.filter((t) => t.id !== id));
        rewriteAll((src) => src.replace(new RegExp(`\\s+${TEXT_STYLE_ATTR}="${id}"`, 'g'), ''), null);
      },
      onApplyText: (id) => {
        const style = textStyles.find((t) => t.id === id);
        if (!style || !textNow || textId === null) return;
        void loadFont(style.font)
          .then((font) =>
            commit(setAttrsOn(setText(sourceRef.current, textId, font, withTextStyle(textNow, style)), [textId], { [TEXT_STYLE_ATTR]: style.id })),
          )
          .catch(() => flash('Could not load that font'));
      },
      onDetachText: () => textId !== null && commit(setAttrsOn(sourceRef.current, [textId], { [TEXT_STYLE_ATTR]: null })),
      // Update style, like Figma's: this text's settings become the style's, and every linked text follows.
      onUpdateText: (id) => {
        if (!textNow) return;
        const style: TextStyle = {
          ...textStyles.find((t) => t.id === id)!,
          font: textNow.font,
          size: textNow.size,
          spacing: textNow.spacing,
          leading: textNow.leading,
          textCase: textNow.textCase,
        };
        saveTextStyles(textStyles.map((t) => (t.id === id ? style : t)));
        void loadFont(style.font)
          .then((font) =>
            rewriteAll((src) => {
              const dd = parseSvg(src);
              let out = src;
              // Back to front, so earlier node positions stay right as later ones change.
              for (const tid of textsWithStyle(dd, id).reverse()) {
                const t = textOf(parseSvg(out).nodes[tid]);
                if (t) out = setText(out, tid, font, withTextStyle(t, style));
              }
              return out;
            }, null),
          )
          .catch(() => flash('Could not load that font'));
      },
    };
  }, [doc, sel, colourStyles, textStyles, effectStyles, saveColourStyles, saveTextStyles, saveEffectStyles, rewriteAll, commit, flash]);

  /* ---------------------------------------------------- colour variables */

  /**
   * A change to the variables (one undo step, like any edit): every artboard's bound fills and strokes redraw in the
   * new values, instances from their redrawn mains.
   */
  const setVariables = useCallback(
    (next: Variables, key: string | null = null) => {
      if (next === varsRef.current) return;
      record(key);
      varsRef.current = next;
      setVariablesState(next);
      const list = syncedFrames();
      const all = list.map((f) => refreshVariables(f.source, next));
      const masters: Masters = new Map(all.flatMap((src) => [...mastersOf(src)]));
      // Effects redraw from their new colours; instances from their mains, then in their own modes.
      const frames2 = list.map((f, i) => ({
        ...f,
        source: all[i] === f.source ? f.source : refreshVariables(refreshSymbols(refreshLive(all[i]), masters), next),
      }));
      if (frames2.some((f, i) => f.source !== list[i].source)) {
        framesRef.current = frames2;
        setFrames(frames2);
        const active = frames2.find((f) => f.id === activeRef.current);
        if (active && active.source !== sourceRef.current) {
          sourceRef.current = active.source;
          setSource(active.source);
        }
      }
    },
    [record, syncedFrames],
  );
  // Saved with the file whenever they change (an undo too).
  const savedVars = useRef(variables);
  useEffect(() => {
    if (variables === savedVars.current || !file) return;
    savedVars.current = variables;
    void updateFile(file.owner, file.id, { variables }, { touch: false });
  }, [variables, file]);

  const varTools = useMemo<VarTools>(() => {
    const ids = sel.ids;
    return {
      model: variables,
      fillVar: ids.length ? boundVariable(doc, ids, 'fill') : null,
      strokeVar: ids.length ? boundVariable(doc, ids, 'stroke') : null,
      // The picked layer's modes (a group's own count), else the artboard's: chips show what's drawn.
      modes: ids.length && doc.nodes[ids[0]] ? modesAt(doc, doc.nodes[ids[0]]) : modesOf(source),
      onBind: (id, paint, only) => {
        const at = only ?? ids;
        if (!at.length) return;
        commit(bindVariable(sourceRef.current, at, id, paint, varsRef.current));
      },
      onDetach: (paint, only) => commit(detachVariable(sourceRef.current, only ?? ids, paint)),
      onCreate: (paint, collection, name, colour, only) => {
        const at = only ?? ids;
        const made = addVariable(varsRef.current, colour, { collection, name });
        setVariables(made.model, null);
        // The same undo step: the new variable and the shapes now using it.
        if (at.length) {
          const next = bindVariable(sourceRef.current, at, made.id, paint, made.model);
          sourceRef.current = nameLayers(next);
          setSource(sourceRef.current);
        }
        flash(`Created variable “${name}”`);
      },
      onBindProp: (prop, id, only) => {
        const at = only ?? ids;
        if (at.length) commit(bindProp(sourceRef.current, at, prop, id, varsRef.current));
      },
      onBindTargets: (targets, id) => {
        let out = sourceRef.current;
        for (const prop of ['fill', 'stroke'] as const) {
          const at = targets.filter((t) => t.prop === prop).map((t) => t.id);
          if (at.length) out = bindProp(out, at, prop, id, varsRef.current);
        }
        commit(out);
      },
      effectVars: (() => {
        const owner = ids.length ? liveGroupOf(doc, ids) : null;
        return owner ? fxLinks(owner) : {};
      })(),
      onBindEffect: (index, id) => {
        const owner = liveGroupOf(parseSvg(sourceRef.current), ids);
        if (owner) commit(bindEffect(sourceRef.current, owner.id, index, id, varsRef.current));
      },
      nodeModes: (() => {
        // A picked group (its shapes picked whole) or instance, like Figma's layer modes.
        let n = ids.length === 1 && doc.nodes[ids[0]]?.tag === 'g' ? doc.nodes[ids[0]] : undefined;
        if (!n && ids.length) {
          const want = new Set(ids);
          for (let p = doc.nodes[ids[0]]?.parent ?? null; p !== null && doc.nodes[p] !== doc.root; p = doc.nodes[p].parent) {
            const inside = shapesWithin(doc, doc.nodes[p]);
            if (doc.nodes[p].tag === 'g' && inside.length === want.size && inside.every((id) => want.has(id))) {
              n = doc.nodes[p];
              break;
            }
          }
        }
        return n ? { id: n.id, modes: ownModes(n) } : null;
      })(),
      text: ids.length > 0 && ids.every((id) => doc.nodes[id]?.tag === 'text'),
      onCreateStyle: (paint, name, colour) => {
        const style = { id: newStyleId(), name, color: colour };
        saveColourStyles([...colourStyles, style]);
        if (ids.length) commit(applyColourStyle(sourceRef.current, ids, style, paint));
      },
      onOpen: () => setVarsOpen(true),
      onSetMode: (collection, mode, nodeId) =>
        commit(nodeId === undefined ? setArtboardMode(sourceRef.current, collection, mode) : setNodeMode(sourceRef.current, nodeId, collection, mode)),
    };
  }, [doc, sel, source, variables, commit, setVariables, flash, saveColourStyles, colourStyles]);

  /** Figma's Select matching layers: the layers using a variable, here, else in the first artboard that has some. */
  const selectUses = useCallback(
    (id: string) => {
      const list = syncedFrames();
      const here = layersUsing(sourceRef.current, id);
      if (here.length) {
        setVarsOpen(false);
        return setSelection({ ids: here, point: null });
      }
      const other = list.find((f) => layersUsing(f.source, id).length);
      if (!other) return flash('No layers use this variable');
      setVarsOpen(false);
      loadFrame(other, list, { ids: layersUsing(nameLayers(other.source), id), point: null });
    },
    [syncedFrames, loadFrame, flash],
  );
  const varUses = useMemo(
    () => (varsOpen ? variableUses(frames.map((f) => (f.id === activeId ? source : f.source))) : new Map<string, number>()),
    [varsOpen, frames, activeId, source],
  );

  // Go to main component, like Figma's: even in another artboard (it opens that artboard).
  const goToMain = useCallback(() => {
    const d = parseSvg(sourceRef.current);
    const here = mainOf(d, sel.ids);
    if (here) return setSelection({ ids: shapesWithin(d, here), point: null });
    const g = symbolOf(d, sel.ids);
    const key = g ? attr(g, 'data-mvs-instance') : undefined;
    const frame = key ? framesRef.current.find((f) => f.id !== activeRef.current && mastersOf(f.source).has(key)) : undefined;
    if (!frame) return flash('Main component not found');
    activateFrame(frame.id);
    const d2 = parseSvg(sourceRef.current);
    const main = d2.nodes.find((n) => attr(n, 'data-mvs-symbol') === key);
    if (main) setSelection({ ids: shapesWithin(d2, main), point: null });
  }, [sel, activateFrame, flash]);
  const resetInstanceSel = useCallback(
    () => sel.ids.length && commit(resetInstance(sourceRef.current, sel.ids, externalMasters())),
    [sel, commit, externalMasters],
  );
  const swapInstanceSel = useCallback(
    (key: string) => {
      const main = externalMasters().get(key) ?? mastersOf(sourceRef.current).get(key);
      if (main && sel.ids.length) commit(swapInstance(sourceRef.current, sel.ids, key, main.name, externalMasters()));
    },
    [sel, commit, externalMasters],
  );
  const restoreMainSel = useCallback(() => sel.ids.length && applyResult(restoreMain(sourceRef.current, sel.ids)), [sel, applyResult]);
  /** Every main component in the file, for the Components list and Swap instance. */
  const fileComponents = useMemo(() => {
    const out: { key: string; name: string; frameId: string; frameName: string }[] = [];
    // One row per component (a file saved before keys were unique may repeat one: its first main counts).
    const seen = new Set<string>();
    for (const f of allFrames)
      for (const [key, m] of mastersOf(f.source)) {
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, name: m.name, frameId: f.id, frameName: f.name });
      }
    return out;
  }, [allFrames]);
  /** Puts an instance of a component in the open artboard, centred, like dragging one in from Figma's Assets. */
  const insertInstance = useCallback(
    (key: string) => {
      const src = sourceRef.current;
      const home = framesRef.current.find((f) => mastersOf(f.id === activeRef.current ? src : f.source).has(key));
      const homeSrc = home ? (home.id === activeRef.current ? src : home.source) : src;
      const hd = parseSvg(homeSrc);
      const main = hd.nodes.find((n) => attr(n, 'data-mvs-symbol') === key);
      const box = main ? selectionBounds(hd, shapesWithin(hd, main)) : null;
      const [vx, vy, vw, vh] = viewBoxOf(parseSvg(src));
      const [dx, dy] = box ? [vx + vw / 2 - (box[0] + box[2]) / 2, vy + vh / 2 - (box[1] + box[3]) / 2] : [0, 0];
      const name = main ? (attr(main, 'data-name') ?? 'Component') : 'Component';
      const d = parseSvg(src);
      const edit = appendToRootEdit(
        d,
        `<g data-mvs-instance="${key}" transform="translate(${fmt(dx)} ${fmt(dy)})" data-name="${name}"><g data-mvs-made="symbol"></g></g>`,
      );
      if (!edit) return;
      const next = refreshSymbols(applyEdits(src, [edit]), externalMasters());
      const after = parseSvg(next);
      const inst = after.nodes.filter((n) => attr(n, 'data-mvs-instance') === key).pop();
      commit(next);
      if (inst) setSelection({ ids: shapesWithin(parseSvg(sourceRef.current), parseSvg(sourceRef.current).nodes[inst.id]), point: null });
    },
    [commit, externalMasters],
  );
  const ungroup = useCallback(() => {
    if (!sel.ids.length) return;
    // A boolean group comes apart into its shapes, drawn again as they were.
    const d0 = parseSvg(sourceRef.current);
    const bg = boolGroupOf(d0, sel.ids);
    if (bg && shapesWithin(d0, bg).every((id) => sel.ids.includes(id))) {
      const released = applyEdits(sourceRef.current, releaseBool(sourceRef.current, bg, d0));
      const d1 = parseSvg(released);
      const g1 = d1.nodes.find((n) => n.tag === 'g' && n.start === bg.start);
      if (g1) return applyResult(ungroupNodes(released, shapesWithin(d1, g1)));
    }
    applyResult(ungroupNodes(sourceRef.current, sel.ids));
  }, [sel, applyResult]);
  /** Union / Subtract / Intersect / Exclude, like Figma's boolean operations (two or more shapes). */
  const combine = useCallback(
    async (op: BooleanOp) => {
      if (sel.ids.length < 2) return flash('Select two or more shapes');
      if (!noImages()) return;
      try {
        // Live, like Figma: the shapes stay inside a boolean group, editable; Flatten (⌘E) makes it one path.
        await loadPaper();
        applyResult(makeBoolGroup(pinTurnedPictures(sourceRef.current, sel.ids), sel.ids, op));
      } catch {
        flash('Could not combine those shapes');
      }
    },
    [noImages, sel, applyResult, flash],
  );
  /** Outline stroke: the stroke becomes a filled shape. */
  const outline = useCallback(async () => {
    if (!sel.ids.length || !noImages()) return;
    try {
      const result = await outlineStroke(sourceRef.current, sel.ids, true);
      if (result.source === sourceRef.current) return flash('Nothing with a stroke selected');
      applyResult(result);
    } catch {
      flash('Could not outline that stroke');
    }
  }, [noImages, sel, applyResult, flash]);
  /** Logo files: Illustrator-like repeat, mirror and offset for the picked shapes, around the logo's centre. */
  /** Construction circles: the smallest circle round the picked shapes, or the biggest inside them (logo building). */
  const addCircle = useCallback(
    async (mode: 'around' | 'inside') => {
      const ids = selectionRef.current.ids;
      if (!ids.length) return;
      const out = await constructionCircle(sourceRef.current, ids, mode);
      if (out.source === sourceRef.current) return flash(mode === 'inside' ? 'Pick a closed shape' : 'Nothing to circle');
      applyResult(out);
    },
    [applyResult, flash],
  );

  /** Type on a path (the picked path, which the words then replace) or round a circle fitted to the words. */
  const textOnPath = useCallback(async (src: string, ids: number[], circle: boolean) => {
    const d0 = parseSvg(src);
    const textId = ids.find((id) => textOf(d0.nodes[id]));
    if (textId === undefined) return { source: src, select: ids };
    const t = textOf(d0.nodes[textId])!;
    const font = await loadFont(t.font);
    if (circle) {
      const box = selectionBounds(d0, [textId]);
      if (!box) return { source: src, select: ids };
      const width = box[2] - box[0];
      const r = Math.max(t.size, width / Math.PI);
      const cx = (box[0] + box[2]) / 2;
      const next = setText(src, textId, font, { ...t, align: 'center', onPath: circlePath(cx, box[3] + r - t.size, r), wrap: 0 });
      return { source: next, select: [textId] };
    }
    const pathNode = ids.map((id) => d0.nodes[id]).find((n) => n && n.id !== textId && SHAPE_TAGS.has(n.tag));
    const d = pathNode ? shapeToPathData(pathNode) : null;
    if (!pathNode || !d) return { source: src, select: ids };
    const placed = setText(src, textId, font, { ...t, align: 'center', onPath: d, wrap: 0 });
    const gone = applyEdits(placed, [removeNodeEdit(placed, parseSvg(placed).nodes[pathNode.id])]);
    const after = parseSvg(gone);
    const keep = after.shapes.find((n) => textOf(n) && attr(n, TEXT_ATTR) === attr(parseSvg(placed).nodes[textId], TEXT_ATTR));
    return { source: gone, select: keep ? [keep.id] : [] };
  }, []);

  const logoTools = useMemo<LogoTools | null>(() => {
    if (kind !== 'logo') return null;
    const [vx, vy, vw, vh] = viewBoxOf(doc);
    const center: Point = [vx + vw / 2, vy + vh / 2];
    return {
      onRepeat: (count) => applyResult(repeatAround(sourceRef.current, sel.ids, count, center)),
      onMirror: (axis) => applyResult(mirrorCopy(sourceRef.current, sel.ids, axis, center)),
      swatches,
      onSwatches: (list) => {
        setSwatches(list);
        if (file) void updateFile(file.owner, file.id, { swatches: list }, { touch: false });
      },
      onText: (id, t) =>
        void loadFont(t.font)
          .then((font) => commit(setText(sourceRef.current, id, font, t), `text:${id}`))
          .catch(() => flash('Could not load that font')),
      onOutlineText: (ids) => commit(outlineText(sourceRef.current, ids)),
      onError: flash,
      picked: sel.ids.length,
      run: (action, o = {}) => {
        const src = sourceRef.current;
        // `all`: nothing is picked, so the action is for the whole icon (its top-level layers), like effects on a Figma frame.
        const whole = parseSvg(src);
        const ids =
          sel.ids.length || !o.all
            ? sel.ids
            : (whole.root?.children ?? []).filter((id) => whole.nodes[id]?.tag === 'g' || whole.shapes.some((n) => n.id === id));
        const sync = (r: { source: string; select?: number[] } | string) => Promise.resolve(typeof r === 'string' ? { source: r, select: ids } : r);
        const unit = vw / 100;
        // Shadow defaults in Figma's pixels: real pixels in a logo, icon pixels (24 to the icon) in an icon.
        const shadowPx = kind === 'logo' ? 1 : vw / 24;
        // Effects (Phase 7) and one-click styles: each a live effect or a plain-shape effect.
        const effect = (): Promise<{ source: string; select?: number[] }> | null => {
          switch (action) {
            case 'live-clip':
            case 'live-mask':
            case 'live-alpha':
              return sync(addLive(src, ids, { kind: action === 'live-clip' ? 'clip' : action === 'live-alpha' ? 'alpha' : 'mask' }));
            case 'live-blur':
              return sync(addLive(src, ids, { kind: 'blur', r: o.amount ?? unit }));
            case 'live-glow':
              return sync(addLive(src, ids, { kind: 'glow', r: o.amount ?? unit * 2, color: o.color ?? '#a78bfa' }));
            case 'live-soft':
              return sync(
                // Figma's drop shadow defaults: X 0, Y 4, Blur 4, Spread 0, black at 25% (in icon pixels, 24 to the icon).
                addLive(src, ids, {
                  kind: 'soft',
                  dx: o.x ?? 0,
                  dy: o.y ?? shadowPx * 4,
                  r: o.amount ?? shadowPx * 2,
                  color: o.color ?? '#000000',
                  opacity: 0.25,
                }),
              );
            case 'live-inner':
              // Figma's inner shadow defaults: X 0, Y 4, Blur 4, black at 25%.
              return sync(
                addLive(src, ids, {
                  kind: 'inner',
                  dx: o.x ?? 0,
                  dy: o.y ?? shadowPx * 4,
                  r: o.amount ?? shadowPx * 2,
                  color: o.color ?? '#000000',
                  opacity: 0.25,
                }),
              );
            case 'live-grain':
              return sync(addLive(src, ids, { kind: 'grain', amount: (o.amount ?? 35) / 100 }));
            case 'live-texture':
              // Figma's Texture defaults: size 4, radius 2, clipped to the shape (in pixels; icon pixels in an icon).
              return sync(addLive(src, ids, { kind: 'texture', size: shadowPx * 4, radius: shadowPx * 2, clip: true }));
            case 'live-remove': {
              // Effect colour links above the one taken off move down with their effects.
              const owner = liveGroupOf(parseSvg(src), ids);
              const out = removeLive(owner ? shiftFxLinks(src, owner.id, o.count ?? 0) : src, ids, o.count ?? 0);
              return sync(out);
            }
            case 'live-set':
              return o.effect ? sync(setLiveAt(src, ids, o.count ?? 0, o.effect)) : null;
            case 'symbol':
              return sync(makeSymbol(src, ids));
            case 'symbol-copy':
              return sync(placeInstance(src, ids, unit * 6, unit * 6));
            case 'symbol-detach':
              return sync(detachSymbol(src, ids));
            case 'blend-steps':
              return blendSteps(src, ids, o.count ?? 5);
            case 'rings':
              return offsetRings(src, ids, o.count ?? 2, o.amount ?? unit * 2, [o.color ?? '#ffffff', o.colors?.[0] ?? '#1d1442']);
            case 'sunburst':
              return sync(sunburst(src, ids, o.count ?? 16, o.color ?? '#fde68a', 0.6));
            case 'halftone':
              return halftone(src, ids, o.amount ?? unit * 3, o.rotate ?? 0, o.color ?? '#1d1442');
            case 'style': {
              const fill = fillOf(src, ids[0]);
              const tint = fill && /^#[0-9a-f]{3,6}$/i.test(fill) ? fill : '#a78bfa';
              const steps: LiveEffect[] =
                o.look === 'sticker'
                  ? [
                      { kind: 'outline', width: unit * 2.5, color: '#ffffff' },
                      { kind: 'soft', dx: 0, dy: unit, r: unit * 1.5, color: '#000000', opacity: 0.3 },
                    ]
                  : o.look === 'retro'
                    ? [
                        { kind: 'outline', width: unit * 1.2, color: '#1d1442' },
                        { kind: 'extrude', depth: unit * 4, color: '#1d1442' },
                      ]
                    : o.look === 'neon'
                      ? [
                          { kind: 'glow', r: unit * 1.5, color: tint },
                          { kind: 'glow', r: unit * 4, color: tint },
                        ]
                      : [
                          { kind: 'outline', width: unit * 1.5, color: '#ffffff' },
                          { kind: 'outline', width: unit * 3.5, color: '#1d1442' },
                          { kind: 'shadow', dx: 0, dy: unit, color: '#1d1442' },
                        ];
              let out: { source: string; select?: number[] } = { source: src, select: ids };
              for (const e of steps) out = addLive(out.source, out.select ?? ids, e);
              return sync(out);
            }
            default:
              return null;
          }
        };
        const job =
          effect() ??
          (action === 'compound'
            ? sync(makeCompound(src, ids))
            : action === 'pucker' || action === 'twist' || action === 'roughen'
              ? distortShapes(src, ids, action, o.amount ?? 0)
              : action === 'skew'
                ? sync(skewShapes(src, ids, o.x ?? 0, o.y ?? 0))
                : action === 'each'
                  ? sync(transformEach(src, ids, o.scale ?? 100, o.rotate ?? 0))
                  : action === 'grid'
                    ? sync(repeatGrid(src, ids, o.cols ?? 3, o.rows ?? 3, o.gap ?? 0, o.fit))
                    : action === 'warp'
                      ? warpShapes(src, ids, o.style ?? 'arc', o.amount ?? 0)
                      : action === 'live-mirror-h' || action === 'live-mirror-v'
                        ? sync(addLive(src, ids, { kind: 'mirror', axis: action === 'live-mirror-h' ? 'h' : 'v' }))
                        : action === 'live-radial'
                          ? sync(addLive(src, ids, { kind: 'radial', count: o.count ?? 6 }))
                          : action === 'live-shadow'
                            ? sync(addLive(src, ids, { kind: 'shadow', dx: o.x ?? 0, dy: o.y ?? 0, color: o.color ?? '#1d1442' }))
                            : action === 'live-extrude'
                              ? sync(addLive(src, ids, { kind: 'extrude', depth: o.amount ?? 8, color: o.color ?? '#1d1442' }))
                              : action === 'expand'
                                ? sync(expandLive(src, ids))
                                : action === 'align-inside' || action === 'align-outside'
                                  ? alignStroke(src, ids, action === 'align-inside' ? 'inside' : 'outside')
                                  : action === 'arrows'
                                    ? sync(addArrowheads(src, ids, o.ends ?? 'end', o.arrow ?? 'triangle'))
                                    : action === 'mesh'
                                      ? sync(meshFill(src, ids, (o.colors ?? []) as [string, string, string, string], o.amount ?? 80))
                                      : action === 'pattern'
                                        ? patternFill(src, ids, o.pattern ?? 'dots', o.amount ?? 0, o.color ?? '')
                                        : action === 'brush'
                                          ? brushAlong(src, ids, o.brush ?? 'scatter', o.count ?? 8)
                                          : action === 'blend'
                                            ? sync(setBlend(src, ids, o.blend ?? 'normal'))
                                            : action === 'live-outline'
                                              ? sync(addLive(src, ids, { kind: 'outline', width: o.amount ?? 8, color: o.color ?? '#ffffff' }))
                                              : action === 'recolour'
                                                ? sync({ source: recolour(src, o.harmony ?? 'shift', o.amount ?? 0, o.map), select: ids })
                                                : action === 'text-circle' || action === 'text-path'
                                                  ? textOnPath(src, ids, action === 'text-circle')
                                                  : pathfinder(src, ids, action as Pathfinder));
        void job
          .then((result) =>
            result.source === sourceRef.current
              ? flash(
                  action === 'arrows'
                    ? 'Arrowheads go on open lines'
                    : action === 'blend-steps' && ids.length !== 2
                      ? 'Pick two shapes to blend'
                      : 'Nothing changed',
                )
              : applyResult(result),
          )
          .catch(() => flash('Could not do that here'));
      },
      onOffset: (by, corners, replace) =>
        void offsetPath(sourceRef.current, sel.ids, by, corners, replace)
          .then((result) => (result.source === sourceRef.current ? flash('Nothing to offset') : applyResult(result)))
          .catch(() => flash('Could not offset that shape')),
    };
  }, [kind, doc, sel, applyResult, flash, swatches, file, commit, textOnPath]);
  // The Effect menu runs the panel's effects; a callback so the menu never reads the tools while drawing.
  const logoToolsRef = useRef(logoTools);
  useEffect(() => {
    logoToolsRef.current = logoTools;
  }, [logoTools]);
  const runEffect = useCallback((action: LogoAction, opts: LogoOpts = {}) => logoToolsRef.current?.run(action, opts), []);

  /** Convert to stroke: the reverse of Outline stroke; a filled outline becomes lines down its middle, with a stroke. */
  const toStroke = useCallback(async () => {
    if (!sel.ids.length || !noImages()) return;
    try {
      const result = await convertToStroke(sourceRef.current, sel.ids);
      if (result.source === sourceRef.current) return flash('Works on thin filled shapes, like an outlined line');
      applyResult(result);
    } catch {
      flash('Could not turn that shape into strokes');
    }
  }, [noImages, sel, applyResult, flash]);
  // Something picked is filled and has no stroke of its own: Convert to stroke can work on it.
  const canStroke = strokeTargets(doc, sel.ids).length > 0;
  /** ⌃⌘M, Figma's Use as mask: the bottom picked layer masks the rest; on a masked group it releases the mask. */
  const maskSelection = useCallback(() => {
    if (!sel.ids.length) return;
    const out = maskByBottom(sourceRef.current, sel.ids);
    if (out.source === sourceRef.current) return flash('Pick the mask shape and the layers it masks');
    applyResult(out);
  }, [sel, applyResult, flash]);
  /** ⇧⌘L: lock the selection, or unlock it when it's all locked already. ⇧⌘H: hide or show it. */
  const allLocked = sel.ids.length > 0 && sel.ids.every((id) => doc.nodes[id] && isLocked(doc, doc.nodes[id]));
  const allHidden = sel.ids.length > 0 && sel.ids.every((id) => doc.nodes[id] && attr(doc.nodes[id], 'visibility') === 'hidden');
  const toggleLock = useCallback(() => {
    if (!sel.ids.length) return;
    const d = parseSvg(sourceRef.current);
    const lockedNow = sel.ids.every((id) => d.nodes[id] && isLocked(d, d.nodes[id]));
    // Unlocking also clears a lock set on the group the shapes sit in.
    const targets = lockedNow
      ? [
          ...new Set(
            sel.ids.flatMap((id) => {
              const out: number[] = [];
              for (let c: number | null = id; c !== null; c = d.nodes[c].parent) out.push(c);
              return out;
            }),
          ),
        ]
      : sel.ids;
    // Like Figma, the layers stay picked, so ⇧⌘L again unlocks them.
    commit(setLocked(sourceRef.current, targets, !lockedNow));
  }, [sel, commit]);
  const toggleHidden = useCallback(() => {
    if (!sel.ids.length) return;
    const d = parseSvg(sourceRef.current);
    const hiddenNow = sel.ids.every((id) => d.nodes[id] && attr(d.nodes[id], 'visibility') === 'hidden');
    commit(setAttrsOn(sourceRef.current, sel.ids, { visibility: hiddenNow ? null : 'hidden' }));
  }, [sel, commit]);
  /** Text being typed on the canvas: placed with the Text tool, or opened with a double-click or Enter. */
  const [typingText, setTypingText] = useState<{ id: number; fresh: boolean } | null>(null);
  // A free layer opened for a tool and left empty goes once that tool is put down (Esc, another tool).
  useEffect(() => {
    if (!freshFree.current || freshFree.current.tool === tool) return;
    freshFree.current = null;
    const t = setTimeout(hugNow, 0);
    return () => clearTimeout(t);
  }, [tool, hugNow]);
  // The free layer hugs its drawing once the pen path or the typing is done, not under it (Figma's layer box too).
  const holding = tool === 'pen' || tool === 'curve' || penPath !== null || typingText !== null;
  useEffect(() => {
    hugHold.current = holding;
    if (holding) return;
    const t = setTimeout(hugNow, 0);
    return () => clearTimeout(t);
  }, [holding, hugNow]);
  /** Vector edit mode is on while something is selected; deselecting leaves it, like Figma. */
  const vectorOn = vector !== null && sel.ids.length > 0 && tool === 'select';
  const enterVector = useCallback(() => {
    // A picture: Enter or a double-click crops it, like Figma's.
    if (sel.ids.length === 1) {
      const d0 = parseSvg(sourceRef.current);
      if (imageFillOf(d0, d0.nodes[sel.ids[0]])) return cropImage(sel.ids[0]);
    }
    if (!sel.ids.length || !noImages()) return;
    const d = parseSvg(sourceRef.current);
    // A boolean group has no points of its own, like Figma: Enter goes inside it, to the shapes it's made from.
    const inside = boolInsidePick(d, sel.ids);
    if (inside?.length) return setSelection({ ids: inside, point: null });
    // Editable text opens for typing instead (its points come with Create outlines).
    if (sel.ids.length === 1 && textOf(d.nodes[sel.ids[0]])) return setTypingText({ id: sel.ids[0], fresh: false });
    // Point tools work on paths, so rectangles, circles and lines become paths (Figma does the same).
    if (sel.ids.some((id) => d.nodes[id] && d.nodes[id].tag !== 'path')) commit(convertToPath(sourceRef.current, sel.ids));
    void loadPaper();
    setTool('select');
    setVector('move');
  }, [noImages, sel, commit, cropImage]);
  /** Icon tools: points onto the pixel grid, and fewer points with the same shape. */
  const fitPixels = useCallback(() => {
    const ids = sel.ids.length ? sel.ids : doc.shapes.map((n) => n.id);
    const next = pixelFit(sourceRef.current, ids);
    if (next === sourceRef.current) return flash('Already on the pixel grid');
    commit(next);
  }, [sel, doc, commit, flash]);
  const simplify = useCallback(async () => {
    const ids = sel.ids.length ? sel.ids : doc.shapes.map((n) => n.id);
    const paper = await loadPaper();
    const next = simplifyPaths(paper, sourceRef.current, ids);
    if (next === sourceRef.current) return flash('Nothing to simplify');
    commit(next);
  }, [sel, doc, commit, flash]);
  const inGroup = sel.ids.some((id) => {
    const parent = doc.nodes[id]?.parent;
    return parent !== null && parent !== undefined && doc.nodes[parent].tag === 'g';
  });

  /** ⌘A like Figma: with a shape selected (or one icon in the file), every shape; otherwise every icon. */
  /** Figma's Select inverse (⇧⌘A): every unlocked shape that isn't picked (a group counts as its shapes). */
  const selectInverse = useCallback(() => {
    const picked = wholeGroupShapes(doc, sel.ids);
    for (const id of sel.ids) picked.add(id);
    setSelection({ ids: doc.shapes.filter((n) => !isLocked(doc, n) && !picked.has(n.id)).map((n) => n.id), point: null });
  }, [sel, doc]);
  /** Figma's Round to pixels: each picked layer's position and size land on whole pixels (the grid's step). */
  const roundToPixels = useCallback(() => {
    const step = snapStep(doc);
    const r = (v: number) => Math.round(v / step) * step;
    let src = sourceRef.current;
    for (const layer of pickedLayers(parseSvg(src), sel.ids)) {
      const d = parseSvg(src);
      const ids = SHAPE_TAGS.has(layer.tag) ? [layer.id] : shapesWithin(d, layer);
      const b = selectionBounds(d, ids);
      if (!b) continue;
      const [x, y] = [r(b[0]), r(b[1])];
      const [w, h] = [Math.max(step, r(b[2]) - x), Math.max(step, r(b[3]) - y)];
      src = setSelectionBox(src, ids, { x, y, w, h });
    }
    commit(src);
  }, [sel, doc, commit]);
  /** Collapse layers (⌥L): a change folds every group in the Layers panel. */
  const [collapseSignal, setCollapseSignal] = useState(0);
  const selectAll = useCallback(() => {
    if (sel.ids.length || allFrames.length < 2) {
      setPicked([]);
      // Like Figma, ⌘A leaves locked layers out.
      setSelection({ ids: doc.shapes.filter((n) => !isLocked(doc, n)).map((n) => n.id), point: null });
    } else {
      setPicked(allFrames.map((f) => f.id));
      setSelection(EMPTY_SELECTION);
    }
  }, [sel, allFrames, doc]);

  const nudge = useCallback(
    (dx: number, dy: number) => {
      const src = sourceRef.current;
      if (sel.points) {
        commit(movePointsIn(src, sel.points, dx, dy), 'nudge');
      } else if (sel.point) {
        const node = doc.nodes[sel.point.id];
        const handle = shapeHandles(node).find((h) => h.key === sel.point!.key);
        if (!handle) return;
        commit(moveHandleIn(src, sel.point.id, sel.point.key, [handle.at[0] + dx, handle.at[1] + dy]), 'nudge');
      } else if (sel.ids.length) {
        // Locked layers stay put, as in Figma, even while picked.
        const free = sel.ids.filter((id) => doc.nodes[id] && !isLocked(doc, doc.nodes[id]));
        if (free.length) commit(translateNodes(src, free, dx, dy), 'nudge');
      }
    },
    [sel, doc, commit],
  );

  // The Arrow tool is the Line tool with an arrowhead added once the line is drawn.
  const arrowNext = useRef(false);
  const [arrowOn, setArrowOn] = useState(false);
  const chooseTool = useCallback((next: Tool) => {
    penOut.current = null;
    arrowNext.current = false;
    setArrowOn(false);
    if ((DRAW_TOOLS as readonly string[]).includes(next)) setLastShape(next as ShapeKind);
    if (next === 'pencil' || next === 'brush' || next === 'blob' || next === 'curve' || next === 'knife') setLastFree(next);
    curveRef.current = null;
    setTool(next);
    setScaleOn(false);
    setPenPath(null);
    setVector(null);
  }, []);
  const chooseScale = useCallback(() => {
    chooseTool('select');
    setScaleOn(true);
  }, [chooseTool]);
  const chooseArrow = useCallback(() => {
    chooseTool('line');
    arrowNext.current = true;
    setArrowOn(true);
  }, [chooseTool]);

  /**
   * A shape drawn on the open canvas, outside every artboard: a free layer of its own, like Figma's top-level layers.
   * It draws in the file's own style (a stroke as thick as in an artboard of the default size) and hugs its drawing.
   */
  const drawFree = useCallback(
    (shape: ShapeKind, a: Point, b: Point | null) => {
      const list = syncedFrames();
      const base = list.length === 1 && isEmptyBoard(list[0].source) ? [] : list;
      const dflt = kind === 'logo' ? 512 : readSettings().defaultSize;
      // A click draws Figma's default 100 × 100 (a fifth of a logo artboard; the default icon size for icons).
      const size = kind === 'logo' ? 100 : dflt;
      const end: Point = b ?? (shape === 'line' ? [a[0] + size, a[1]] : [a[0] + size, a[1] + size]);
      // Drawn in canvas pixels: a free layer's own units are the canvas's, so X and Y read where it sits, like Figma.
      const drawn = addShape(blankBoard(dflt, dflt), shape, a, end, kind === 'logo');
      let src = setRootAttr(drawn.source, 'overflow', 'visible');
      if (arrowNext.current && shape === 'line' && drawn.select?.length)
        src = setAttrsOn(addArrowheads(src, drawn.select, 'end', 'triangle').source, drawn.select, { 'data-mvs-shape': 'arrow', 'data-name': null });
      // Numbered on from the other free layers' names (Rect 1, then Rect 2), like Figma's canvas.
      const taken = base.filter((f) => f.free).flatMap((f) => [...f.source.matchAll(/ data-name="([^"]*)"/g)].map((m) => m[1]));
      const fit = hugFree(nameLayers(src, taken));
      if (!fit) return;
      const frame: StudioFrame = { id: newFrameId(), name: 'Layer', source: fit.source, x: fit.dx, y: fit.dy, free: true };
      record();
      loadFrame(frame, [...base, frame], { ids: drawn.select ?? [], point: null });
      chooseTool('select');
    },
    [syncedFrames, loadFrame, record, kind, chooseTool],
  );

  /**
   * Pen, curve and text out on the open canvas, like Figma's top-level vectors and text: a free layer covering the
   * visible canvas opens to draw in (it hugs its drawing once done, and goes if nothing was drawn), then the click
   * goes on in it.
   */
  const freeTools = useRef<{ pen: (at: Point) => void; curve: (at: Point) => void; text: (at: Point, unit?: number) => void; hand: typeof freehand | null }>({
    pen: () => {},
    curve: () => {},
    text: () => {},
    hand: null,
  });
  const openFree = useCallback(
    (view: { x: number; y: number; w: number; h: number }) => {
      const list = syncedFrames();
      const base = list.length === 1 && isEmptyBoard(list[0].source) ? [] : list;
      const dflt = kind === 'logo' ? 512 : readSettings().defaultSize;
      // Drawn in canvas pixels, in the file's own stroke width (as in an artboard of the default size).
      const look = blankBoard(dflt, dflt);
      const src = setRootAttr(
        look
          .replace(/\bwidth="[^"]*"/, `width="${view.w}"`)
          .replace(/\bheight="[^"]*"/, `height="${view.h}"`)
          .replace(/viewBox="[^"]*"/, `viewBox="${view.x} ${view.y} ${view.w} ${view.h}"`),
        'overflow',
        'visible',
      );
      const frame: StudioFrame = { id: newFrameId(), name: 'Layer', source: src, x: view.x, y: view.y, free: true };
      record();
      freshFree.current = { id: frame.id, tool };
      loadFrame(frame, [...base, frame], EMPTY_SELECTION);
    },
    [syncedFrames, loadFrame, record, kind, tool],
  );
  const startFree = useCallback(
    (t: 'pen' | 'curve' | 'text', at: Point, view: { x: number; y: number; w: number; h: number }) => {
      openFree(view);
      // Icons sit on the pixel grid, as clicks in an artboard do.
      const p: Point = kind === 'icon' ? [Math.round(at[0]), Math.round(at[1])] : at;
      const unit = kind === 'logo' ? 512 : readSettings().defaultSize;
      setTimeout(() => (t === 'text' ? freeTools.current.text(p, unit) : freeTools.current[t](p)), 0);
    },
    [openFree, kind],
  );
  /** A pencil / brush / blob stroke out on the open canvas: a free layer of its own, like a Figma pencil vector. */
  const freehandFree = useCallback(
    (fk: 'pencil' | 'brush' | 'blob', pts: Point[]) => {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const pad = 64;
      const [x1, y1] = [Math.floor(Math.min(...xs) - pad), Math.floor(Math.min(...ys) - pad)];
      openFree({ x: x1, y: y1, w: Math.ceil(Math.max(...xs) + pad) - x1, h: Math.ceil(Math.max(...ys) + pad) - y1 });
      setTimeout(() => freeTools.current.hand?.(fk, pts, kind === 'logo' ? 512 : readSettings().defaultSize), 0);
    },
    [openFree, kind],
  );

  /** Logos: the Text tool's click places text there and starts typing (its placeholder picked), like Illustrator. */
  const textClick = useCallback(
    (at: Point, unit?: number) => {
      // `unit`: the width to size the text by (out on the canvas, the default artboard's, as in one).
      const vw = unit ?? viewBoxOf(doc)[2];
      const t = { ...DEFAULT_TEXT, text: 'Text', size: Math.max(8, Math.round(vw * 0.18)) };
      void loadFont(t.font)
        .then((font) => {
          const result = addText(sourceRef.current, font, t, at);
          applyResult(result);
          chooseTool('select');
          if (result.select?.length) setTypingText({ id: result.select[0], fresh: true });
        })
        .catch(() => flash('Could not load the font'));
    },
    [doc, applyResult, chooseTool, flash],
  );
  const typing = useMemo<TypingState | null>(() => {
    // Typing ends when that text is no longer the one picked (another pick, undo, delete).
    if (!typingText || sel.ids.length !== 1 || sel.ids[0] !== typingText.id || !textOf(doc.nodes[typingText.id])) return null;
    const id = typingText.id;
    return {
      id,
      fresh: typingText.fresh,
      onChange: (text) => {
        const t = textOf(parseSvg(sourceRef.current).nodes[id]);
        if (!t) return;
        void loadFont(t.font)
          .then((font) => commit(setText(sourceRef.current, id, font, { ...t, text }), `text:${id}`))
          .catch(() => flash('Could not load that font'));
      },
      onDone: (text) => {
        setTypingText(null);
        // Nothing typed: the empty text goes, like Illustrator.
        if (!text.trim()) {
          const n = parseSvg(sourceRef.current).nodes[id];
          if (n) {
            commit(applyEdits(sourceRef.current, [{ start: n.start, end: n.end, text: '' }]));
            setSelection(EMPTY_SELECTION);
          }
        }
      },
    };
  }, [typingText, sel, doc, commit, flash]);
  /** A freehand line becomes a clean smooth path: a thin line (Pencil), a round brush stroke, or a filled blob. */
  const freehand = useCallback(
    (fk: 'pencil' | 'brush' | 'blob' | 'knife', pts: Point[], unit?: number) => {
      if (fk === 'knife') {
        // The Knife: a straight cut from where the drag started to where it ended, through every shape it crosses.
        void knifeCut(sourceRef.current, sel.ids, pts[0], pts[pts.length - 1])
          .then((r) => (r.source === sourceRef.current ? flash('Drag right across a shape to cut it') : applyResult(r)))
          .catch(() => flash('Could not cut that'));
        return;
      }
      const d0 = parseSvg(sourceRef.current);
      const [vx, , boxW] = viewBoxOf(d0);
      // `unit`: the width to size the stroke by (a free layer's own box is just the stroke, so the default artboard's).
      const vw = unit ?? boxW;
      const runs = symmetry && unit === undefined ? [pts, mirrorPoints(pts, vx + vw / 2)] : [pts];
      const width = fk === 'pencil' ? Math.max(1, vw / 128) : Math.max(2, vw / 40);
      const markups = runs
        .map((run) => freehandD(run, vw / 300))
        .filter((r) => r.d)
        .map((r) => `<path d="${r.d}" fill="none" stroke="currentColor" stroke-width="${fmt(width)}" stroke-linecap="round" stroke-linejoin="round" />`);
      if (!markups.length) return;
      const prev = sel.ids;
      const added = appendShapes(sourceRef.current, markups);
      if (fk !== 'blob') return applyResult(added);
      // Blob brush: the stroke becomes a filled shape, merged with the picked filled shape it touches, like Illustrator.
      void outlineStroke(added.source, added.select)
        .then(async (out) => {
          const ids = out.select ?? [];
          const doc1 = parseSvg(out.source);
          const keep = prev.filter((id) => doc1.nodes[id] && attr(doc1.nodes[id], 'fill') && attr(doc1.nodes[id], 'fill') !== 'none');
          if (ids.length + keep.length > 1) return applyResult(await booleanShapes(out.source, [...keep, ...ids], 'union'));
          applyResult(out);
        })
        .catch(() => applyResult(added));
    },
    [symmetry, sel, applyResult, flash],
  );
  /** Curvature tool: each click adds a point the line bends smoothly through; clicking the first point closes it. */
  const curveClick = useCallback(
    (at: Point) => {
      const d0 = parseSvg(sourceRef.current);
      const [vx, , boxW] = viewBoxOf(d0);
      // A free layer's box is only its drawing, so sizes go by the default artboard's width there, and no mirror.
      const free = !!framesRef.current.find((f) => f.id === activeRef.current)?.free;
      const vw = free ? (kind === 'logo' ? 512 : readSettings().defaultSize) : boxW;
      const sym = symmetry && !free;
      const cur = curveRef.current && curveRef.current.ids.every((id) => d0.nodes[id]?.tag === 'path') ? curveRef.current : null;
      const look = `fill="none" stroke="currentColor" stroke-width="${fmt(Math.max(1, vw / 128))}" stroke-linecap="round" stroke-linejoin="round"`;
      if (!cur) {
        const runs = sym ? [[at], mirrorPoints([at], vx + vw / 2)] : [[at]];
        const added = appendShapes(
          sourceRef.current,
          runs.map((r) => `<path d="M${fmt(r[0][0])} ${fmt(r[0][1])}" ${look} />`),
        );
        commit(added.source);
        curveRef.current = { ids: added.select, pts: [at] };
        setSelection({ ids: added.select, point: null });
        return;
      }
      const first = cur.pts[0];
      const close = cur.pts.length >= 3 && Math.hypot(at[0] - first[0], at[1] - first[1]) < vw / 60;
      const pts = close ? cur.pts : [...cur.pts, at];
      const runs = sym && cur.ids.length > 1 ? [pts, mirrorPoints(pts, vx + vw / 2)] : [pts];
      const edits = cur.ids.map((id, i) => setAttrEdit(d0.nodes[id], 'd', smoothD(runs[i], close)));
      commit(applyEdits(sourceRef.current, edits), close ? null : `curve:${cur.ids[0]}`);
      curveRef.current = close ? null : { ids: cur.ids, pts };
      setSelection({ ids: cur.ids, point: null });
      if (close) chooseTool('select');
    },
    [symmetry, commit, chooseTool, kind],
  );

  /** Enter or Esc ends the pen, like Figma: the path you drew stays picked as a whole (not its last point). */
  const finishPen = useCallback(() => {
    setSelection((s) => ({ ids: s.ids, point: null }));
    chooseTool('select');
  }, [chooseTool]);

  const penClick = useCallback(
    (at: Point) => {
      const src = sourceRef.current;
      if (penPath !== null && parseSvg(src).nodes[penPath]?.tag === 'path') {
        const node = parseSvg(src).nodes[penPath];
        const segs0 = parsePath(attr(node, 'd') ?? '');
        const start = segs0[0]?.end;
        const last = segs0[segs0.length - 1]?.end;
        const same = (q?: Point) => !!q && q[0] === at[0] && q[1] === at[1];
        // A click on the point just placed, or on the first point before there are enough to close, adds nothing
        // (it would only stack a second point on the first, as a click snapped onto it did).
        if (same(last) || (same(start) && segs0.length < 3)) return;
        // Clicking the first point again closes the path (needs at least two more points), like Figma.
        if (start && segs0.length >= 3 && start[0] === at[0] && start[1] === at[1]) {
          // A curve dragged out of the last point bends the closing piece too.
          commit(closePath(penOut.current ? appendPoint(src, penPath, start, penOut.current) : src, penPath));
          penOut.current = null;
          setPenPath(null);
          setSelection({ ids: [penPath], point: null });
          return;
        }
        // Landing on a loose end of another line joins the two into one line, like Figma.
        const lastKey = `${segs0.length - 1}:end`;
        const doc0 = parseSvg(src);
        const target = openEnds(doc0, (id) => isLocked(doc0, doc0.nodes[id])).find(
          (e) => e.at[0] === at[0] && e.at[1] === at[1] && !(e.id === penPath && e.key === lastKey),
        );
        if (target) {
          const added = appendPoint(src, penPath, at, penOut.current);
          const addedSegs = parsePath(attr(parseSvg(added).nodes[penPath], 'd') ?? '');
          const joined = joinEnds(added, { id: penPath, key: `${addedSegs.length - 1}:end` }, target);
          if (joined) {
            commit(joined.source);
            penOut.current = null;
            setPenPath(null);
            setSelection({ ids: joined.select ?? [penPath], point: null });
            return;
          }
        }
        commit(appendPoint(src, penPath, at, penOut.current));
        penOut.current = null;
        const segs = parsePath(attr(parseSvg(sourceRef.current).nodes[penPath], 'd') ?? '');
        setSelection({ ids: [penPath], point: { id: penPath, key: `${segs.length - 1}:end` } });
        return;
      }
      penOut.current = null;
      // Clicking a loose end of an open line carries that line on, like Figma's pen.
      const doc0 = parseSvg(src);
      const end = openEnds(doc0, (id) => isLocked(doc0, doc0.nodes[id])).find((e) => e.at[0] === at[0] && e.at[1] === at[1]);
      const resumed = end ? continueFrom(src, end) : null;
      if (end && resumed) {
        commit(resumed);
        const segs = parsePath(attr(parseSvg(sourceRef.current).nodes[end.id], 'd') ?? '');
        setPenPath(end.id);
        setSelection({ ids: [end.id], point: { id: end.id, key: `${segs.length - 1}:end` } });
        return;
      }
      const result = addPath(src, at);
      commit(result.source);
      const id = result.select?.[0] ?? null;
      loneStep.current = id === null ? null : { id, steps: history.current.past.length };
      setPenPath(id);
      if (id !== null) setSelection({ ids: [id], point: { id, key: '0:end' } });
    },
    [penPath, commit],
  );
  // When the pen moves on from a path (Esc, Enter, another tool, closing), a path that is still just its first point
  // goes, like Figma: one click (or a click after a path closed early) left a point that drew nothing.
  // Only in the icon it was drawn in: opening another icon also ends the pen, and its ids are another file's.
  const penWas = useRef<{ id: number; frame: string } | null>(null);
  useEffect(() => {
    const was = penWas.current;
    penWas.current = penPath === null ? null : { id: penPath, frame: activeRef.current };
    if (!was || was.id === penPath || was.frame !== activeRef.current) return;
    const next = dropLonePath(sourceRef.current, was.id);
    if (next === null) return;
    const h = history.current;
    const steps = h.past.length;
    commit(next);
    setSelection(EMPTY_SELECTION);
    // The click that placed the point and its going add up to nothing: neither stays an undo step (when nothing came
    // between them), so Undo goes straight to what was drawn before.
    const lone = loneStep.current;
    loneStep.current = null;
    if (lone?.id === was.id && steps === lone.steps && h.past.length === steps + 1) {
      h.past.splice(-2);
      h.lastKey = null;
      setCounts({ past: h.past.length, future: h.future.length });
    }
  }, [penPath, commit]);
  // The free-layer tools call the latest of these (they run just after the new free layer opens).
  useEffect(() => {
    freeTools.current = { pen: penClick, curve: curveClick, text: textClick, hand: freehand };
  });

  /** Dragging out from the point just placed bends the path through it; the drag joins the click's undo step. */
  const penBendAt = useCallback(
    (out: Point) => {
      if (penPath === null) return;
      penOut.current = out;
      live(penBend(sourceRef.current, penPath, out));
    },
    [penPath, live],
  );

  const newFile = () => {
    if (!file) return;
    void createFile(file.owner, { name: 'Untitled', source: newBlank() }).then((f) => router.push(`/studio/icon/${f.id}`));
  };

  const openText = useCallback(
    (text: string, fileName?: string) => {
      if (!/<svg[\s>]/i.test(text)) {
        flash('That isn’t an SVG file');
        return;
      }
      const start = text.search(/<svg[\s>]/i);
      commit(prettifySvg(text.slice(start)));
      if (fileName) setName(slugName(fileName.replace(/\.svg$/i, '')));
      setSelection(EMPTY_SELECTION);
      flash('Opened');
    },
    [commit, flash],
  );

  /* -------------------------------------------------------- clipboard */

  // What this editor last copied. Pasting the same text back brings whole icons back as icons.
  const clip = useRef<{ text: string; frames?: StudioFrame[] } | null>(null);

  /** Copies what's selected, like Figma: picked icons, the icon itself (its frame), or shapes. Returns the clipboard text. */
  const copySelection = useCallback((): string | null => {
    const list = syncedFrames();
    const iconIds = picked.length ? picked : sel.frame ? [activeRef.current] : [];
    if (iconIds.length) {
      const frames = list.filter((f) => iconIds.includes(f.id));
      const text = frames.map((f) => exportSvg(parseSvg(f.source))).join('\n');
      clip.current = { text, frames };
      return text;
    }
    if (!sel.ids.length) return null;
    const text = shapesToSvg(sourceRef.current, sel.ids);
    clip.current = text ? { text } : null;
    return text;
  }, [picked, sel, syncedFrames]);

  /**
   * Shapes pasted while a free layer is open come in as a new top-level layer of their own, like Figma's canvas:
   * where they were copied from, or with their top-left at `at` (Paste here). False when no free layer is open.
   */
  const pasteFree = useCallback(
    (svg: string, at?: Point): boolean => {
      const list = syncedFrames();
      const cur = list.find((f) => f.id === activeRef.current);
      if (!cur?.free) return false;
      const d0 = parseSvg(cur.source);
      const blank = deleteNodes(cur.source, d0.root ? d0.root.children.filter((id) => d0.nodes[id]?.tag !== 'defs') : []);
      const pasted = pasteShapes(blank, pasteAsInstances(svg, fileComponentKeys()), { canvas: true });
      if (!pasted) return false;
      const taken = list.filter((f) => f.free).flatMap((f) => [...f.source.matchAll(/ data-name="([^"]*)"/g)].map((m) => m[1]));
      let src = nameLayers(pasted.source, taken);
      if (at) {
        const tops = parseSvg(src).root?.children ?? [];
        const box = selectionBounds(parseSvg(src), pasted.select ?? []);
        if (box) src = translateNodes(src, tops, at[0] - box[0], at[1] - box[1]);
      }
      const fit = hugFree(src);
      const out = fit ? fit.source : src;
      const [x, y] = viewBoxOf(parseSvg(out));
      const frame: StudioFrame = { id: newFrameId(), name: 'Layer', source: out, x, y, free: true };
      record();
      loadFrame(frame, [...list, frame], { ids: pasted.select ?? [], point: null });
      return true;
    },
    [syncedFrames, fileComponentKeys, record, loadFrame],
  );

  /** Pastes like Figma: copied icons come back as icons; shapes go into the open icon; an SVG from elsewhere goes into
   * the open icon when it (or a shape in it) is selected, otherwise it becomes a new icon. */
  /** When ⇧⌘V was pressed: the next paste lands centred over the selection (Figma's Paste over selection). */
  const pasteOverAt = useRef(0);
  const pasteText = useCallback(
    (raw: string) => {
      const text = raw.trim();
      const mine = clip.current && clip.current.text.trim() === text ? clip.current : null;
      if (mine?.frames) return placeCopies(mine.frames);
      if (!isPastableSvg(text)) {
        if (text) flash('Only SVG can be pasted here');
        return;
      }
      const intoIcon = mine || sel.ids.length || sel.frame || !doc.shapes.length;
      if (intoIcon && pasteFree(text.slice(text.search(/<svg[\s>]/i)))) return;
      if (intoIcon) {
        const result = pasteShapes(sourceRef.current, pasteAsInstances(text.slice(text.search(/<svg[\s>]/i)), fileComponentKeys()));
        if (!result) return flash('Nothing to paste');
        const over = Date.now() - pasteOverAt.current < 1500 ? selectionBounds(doc, sel.ids) : null;
        pasteOverAt.current = 0;
        if (over && result.select?.length) {
          const box = selectionBounds(parseSvg(result.source), result.select);
          if (box) {
            const dx = (over[0] + over[2]) / 2 - (box[0] + box[2]) / 2;
            const dy = (over[1] + over[3]) / 2 - (box[1] + box[3]) / 2;
            result.source = translateNodes(result.source, result.select, dx, dy);
          }
        }
        commit(result.source);
        setSelection({ ids: result.select ?? [], point: null });
        return;
      }
      const start = text.search(/<svg[\s>]/i);
      placeCopies([{ id: '', name: 'pasted', source: prettifySvg(text.slice(start)), x: 0, y: 0 }]);
    },
    [placeCopies, flash, sel, doc, commit, fileComponentKeys, pasteFree],
  );

  const copyToClipboard = useCallback(async () => {
    const text = copySelection();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      flash('Copy blocked by the browser');
    }
  }, [copySelection, flash]);
  const cutSelection = useCallback(() => {
    const iconIds = picked.length ? picked : sel.frame ? [activeRef.current] : [];
    if (iconIds.length) deleteFrames(iconIds);
    else remove();
  }, [picked, sel, deleteFrames, remove]);

  // ⌘C / ⌘X / ⌘V go through the browser's own copy and paste, so they work without asking for clipboard access.
  useEffect(() => {
    const typing = (e: Event) => {
      const t = e.target as HTMLElement | null;
      return Boolean(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable));
    };
    const onCopy = (e: ClipboardEvent) => {
      if (typing(e) || window.getSelection()?.toString()) return;
      const text = copySelection();
      if (!text || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', text);
      if (e.type === 'cut') cutSelection();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (typing(e) || !e.clipboardData) return;
      e.preventDefault();
      // A copied picture (a screenshot, an image from the web) is placed to trace or draw over.
      const images = [...e.clipboardData.files].filter(isImageFile);
      if (images.length) {
        // Like Figma: pasted onto picked shapes, the picture fills them; otherwise each picture is a new layer.
        const d = parseSvg(sourceRef.current);
        const shapes = selectionRef.current.ids.filter((id) => d.shapes.some((n) => n.id === id));
        if (shapes.length && images.length === 1) return fillShapesWith(images[0], shapes);
        return placeImageLayer(images);
      }
      pasteText(e.clipboardData.getData('text/plain'));
    };
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCopy);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCopy);
      document.removeEventListener('paste', onPaste);
    };
  }, [copySelection, cutSelection, pasteText, placeImageLayer, fillShapesWith]);

  /** Paste in front (⌘F) or in back (⌘B), like Illustrator: the copied shapes land right above or below the picked one. */
  const pasteBeside = useCallback(
    async (where: 'front' | 'back') => {
      let text = clip.current?.text ?? '';
      if (!text) {
        try {
          text = await navigator.clipboard.readText();
        } catch {
          return flash('Paste blocked — copy the shapes here first');
        }
      }
      if (!isPastableSvg(text.trim())) return flash('Copy some shapes first');
      const pasted = pasteShapes(sourceRef.current, pasteAsInstances(text.trim().slice(text.trim().search(/<svg[\s>]/i)), fileComponentKeys()));
      if (!pasted?.select?.length) return flash('Nothing to paste');
      const target = sel.ids.length ? (where === 'back' ? Math.min(...sel.ids) : Math.max(...sel.ids)) : null;
      const placed = target !== null ? moveNodesTo(pasted.source, pasted.select, target, where === 'back' ? 'before' : 'after') : pasted;
      applyResult({ ...placed, source: renameCopies(placed.source, placed.select ?? []) });
    },
    [sel, flash, applyResult, fileComponentKeys],
  );

  const pasteSvg = async () => {
    try {
      pasteText(await navigator.clipboard.readText());
    } catch {
      flash('Paste blocked — use ⌘V instead');
    }
  };
  /** What's on the clipboard: this editor's own copy when it is there, else the system's (may ask for access). */
  const clipText = async (): Promise<string | null> => {
    try {
      return (await navigator.clipboard.readText()).trim();
    } catch {
      return clip.current?.text.trim() ?? null;
    }
  };
  /** Figma's Paste here: the copied shapes land with their top-left where the canvas was right-clicked. */
  const pasteHere = async (at: Point) => {
    const text = await clipText();
    if (!text || !isPastableSvg(text)) return flash('Only SVG can be pasted here');
    const svg = text.slice(text.search(/<svg[\s>]/i));
    if (pasteFree(svg, at)) return;
    // In an artboard: pasted, then moved so its top-left is at the point (in the artboard's own units).
    const result = pasteShapes(sourceRef.current, pasteAsInstances(svg, fileComponentKeys()));
    if (!result?.select?.length) return flash('Nothing to paste');
    const box = selectionBounds(parseSvg(result.source), result.select);
    const [vx, vy, vw] = viewBoxOf(parseSvg(result.source));
    const f = framesRef.current.find((x) => x.id === activeRef.current);
    const k = vw / iconSize(sourceRef.current).w;
    const local: Point = f ? [vx + (at[0] - f.x) * k, vy + (at[1] - f.y) * k] : at;
    const tops = result.select.filter((id) => parseSvg(result.source).root?.children.includes(id));
    const moved = box ? translateNodes(result.source, tops.length ? tops : result.select, local[0] - box[0], local[1] - box[1]) : result.source;
    commit(moved);
    setSelection({ ids: result.select, point: null });
  };
  /** Figma's Paste to replace (⇧⌘R): the copied shapes take the selection's place, centred on it. */
  const pasteReplace = async () => {
    const text = await clipText();
    if (!text || !isPastableSvg(text) || !sel.ids.length) return flash('Only SVG can be pasted here');
    const before = parseSvg(sourceRef.current);
    const old = selectionBounds(before, sel.ids);
    const free = !!framesRef.current.find((f) => f.id === activeRef.current)?.free;
    const result = pasteShapes(sourceRef.current, pasteAsInstances(text.slice(text.search(/<svg[\s>]/i)), fileComponentKeys()), { canvas: free });
    if (!result?.select?.length || !old) return flash('Nothing to paste');
    const box = selectionBounds(parseSvg(result.source), result.select);
    const tops = result.select.filter((id) => parseSvg(result.source).root?.children.includes(id));
    let next = box
      ? translateNodes(
          result.source,
          tops.length ? tops : result.select,
          (old[0] + old[2]) / 2 - (box[0] + box[2]) / 2,
          (old[1] + old[3]) / 2 - (box[1] + box[3]) / 2,
        )
      : result.source;
    // The old shapes go; the new ones stay on top, as Figma's do.
    const count = parseSvg(next).nodes.length;
    next = deleteNodes(next, sel.ids);
    const removed = count - parseSvg(next).nodes.length;
    commit(next);
    setSelection({ ids: result.select.map((id) => id - removed), point: null });
  };

  const downloadSvg = () => {
    const href = textHref(svgOut, 'image/svg+xml');
    download(href, `${slugName(name)}.svg`);
    URL.revokeObjectURL(href);
  };

  const downloadPng = async () => {
    try {
      // currentColor has no colour inside an image, so the PNG uses Motvin ink.
      const ink = svgOut.replace(/currentColor/g, '#0b0c0e');
      download(await toPngDataUrl(ink, 512), `${slugName(name)}-512.png`);
    } catch {
      flash('PNG export failed');
    }
  };

  const code = useMemo(() => codeFor(svgOut, codeFormat, name), [svgOut, codeFormat, name]);
  const format = CODE_FORMATS.find((f) => f.value === codeFormat)!;
  const copyMain = useCallback(() => {
    const f = CODE_FORMATS.find((x) => x.value === copyFormat)!;
    copy(codeFor(svgOut, copyFormat, name), `${f.label} copied`);
  }, [copyFormat, svgOut, name]); // eslint-disable-line react-hooks/exhaustive-deps -- copy only shows a toast

  const downloadCode = () => {
    const href = textHref(code, 'text/plain');
    // Component files take the component's name (ArrowRight.jsx, ArrowRight.svelte); Android wants snake_case (ic_arrow_right.xml).
    const file =
      codeFormat === 'react' || codeFormat === 'native' || codeFormat === 'svelte'
        ? `${componentName(name)}.${format.ext}`
        : codeFormat === 'android'
          ? `ic_${slugName(name).replace(/-/g, '_')}.xml`
          : `${slugName(name)}.${format.ext}`;
    download(href, file);
    URL.revokeObjectURL(href);
  };

  /* ----------------------------------------------------------- assets */

  const saveBlob = (blob: Blob, filename: string) => {
    const href = URL.createObjectURL(blob);
    download(href, filename);
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  const assetsView = <AssetsPanel icon={{ name, source }} all={allFrames} fileName={fileName} save={saveBlob} flash={flash} />;
  // Figma's Export on the picked layers: the picked shapes alone, cropped to them; one layer gives its name.
  // The layer that holds the export settings: the picked layer (one shape, a group), or the artboard itself.
  const exportNode = sel.ids.length
    ? (selectedLayer(doc, sel.ids) ?? (sel.ids.length === 1 ? doc.nodes[sel.ids[0]] : null) ?? null)
    : sel.frame
      ? doc.root
      : null;
  const exportName =
    exportNode && exportNode === doc.root ? name : (exportNode && attr(exportNode, 'data-name')) || (sel.ids.length > 1 ? 'selection' : 'layer');
  const exportRows = exportRowsOf(exportNode ? attr(exportNode, EXPORT_ATTR) : undefined);
  const runExport = async (rows: ExportRow[], label: string) => {
    try {
      const out = await exportAssets([{ name: label, source: croppedSvg().svg }], rows, DEFAULT_LOOK, slugName(label));
      saveBlob(out.blob, out.filename);
    } catch {
      flash('Export failed');
    }
  };
  const layerExport = (
    <LayerExport
      key={`export:${sel.frame ? 'frame' : sel.ids.join(',')}`}
      name={exportName}
      rows={exportRows}
      setRows={(rows) => {
        // Several picked shapes with no one layer: each keeps the same settings.
        const ids = exportNode ? [exportNode.id] : sel.ids;
        commit(setAttrsOn(sourceRef.current, ids, { [EXPORT_ATTR]: exportRowsValue(rows) }), `export:${ids.join(',')}`);
      }}
      preview={() => croppedSvg().svg}
      onExport={(rows) => runExport(rows, exportName)}
    />
  );
  // ⇧⌘E, like Figma's Export: the picked layer's (or artboard's) export settings; none set, a 1x PNG.
  const exportShortcut = useRef(() => {});
  useEffect(() => {
    exportShortcut.current = () => {
      if (!sel.ids.length && !sel.frame) return;
      void runExport(exportRows.length ? exportRows : [{ format: 'png', size: '1x' }], exportName);
    };
  });

  /* -------------------------------------------------------- keyboard */

  const pasteReplaceRef = useRef(pasteReplace);
  useEffect(() => {
    pasteReplaceRef.current = pasteReplace;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        // The source box shares one undo history with the canvas.
        if (typing && target?.tagName === 'INPUT') return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && k === 'y') {
        e.preventDefault();
        // ⌘Y is Outline view, like Illustrator; Ctrl+Y (Windows) stays Redo.
        if (e.metaKey) setOutlineView((v) => !v);
        else redo();
        return;
      }
      if (typing) return;
      if (mod && e.shiftKey && (e.code === 'Backslash' || e.key === '|')) {
        // Figma's ⇧⌘\: fold the side panels away, or bring them back.
        e.preventDefault();
        setPanelsCollapsed((v) => !v);
        return;
      }
      if (mod && (e.key === '\\' || e.key === '.')) {
        // Figma's ⌘\ (and ⌘.): show or hide the panels and toolbars.
        e.preventDefault();
        setUiHidden((v) => !v);
        return;
      }
      if (mod && e.shiftKey && k === 'r' && sel.ids.length) {
        e.preventDefault();
        void pasteReplaceRef.current();
        return;
      }
      if (mod && !e.shiftKey && (k === 'f' || k === 'b') && kind === 'logo') {
        e.preventDefault();
        void pasteBeside(k === 'f' ? 'front' : 'back');
        return;
      }
      if (mod && e.shiftKey && k === 'k') {
        // Figma's Place image (⇧⌘K): a picture from the computer, as an image layer.
        e.preventDefault();
        layerImageRef.current?.click();
        return;
      }
      if (mod && e.shiftKey && k === 'p') {
        e.preventDefault();
        imageRef.current?.click();
        return;
      }
      // Several icons picked: Delete, ⌘D and Esc act on those icons.
      if (picked.length) {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          return deleteFrames(picked);
        }
        if (mod && k === 'd') {
          e.preventDefault();
          return duplicateFrames(picked);
        }
        if (e.key === 'Escape') return setPicked([]);
        const how = e.altKey && !mod && !e.shiftKey ? ALIGN_KEYS[e.code] : undefined;
        if (how) {
          e.preventDefault();
          return layoutIcons(alignFrames(pickedBoxes, how));
        }
        // Figma's ⌃⌥V / ⌃⌥H: distribute vertical / horizontal spacing.
        if (e.altKey && e.ctrlKey && !e.metaKey && (e.code === 'KeyH' || e.code === 'KeyV')) {
          e.preventDefault();
          return layoutIcons(distributeFrames(pickedBoxes, e.code === 'KeyH' ? 'h' : 'v'));
        }
        if (e.altKey && e.ctrlKey && e.code === 'KeyT') {
          e.preventDefault();
          return layoutIcons(tidyFrames(pickedBoxes));
        }
      }
      // ⌥A, ⌥D, ⌥H, ⌥W, ⌥S, ⌥V align the selected shapes to the icon, like Figma.
      if (sel.ids.length && e.altKey && !mod && !e.shiftKey && ALIGN_KEYS[e.code]) {
        e.preventDefault();
        const [vx, vy, vw, vh] = viewBoxOf(doc);
        return commit(alignNodes(sourceRef.current, sel.ids, ALIGN_KEYS[e.code], [vx, vy, vx + vw, vy + vh]));
      }
      if (e.ctrlKey && e.shiftKey && !e.altKey && (e.key === '?' || e.code === 'Slash')) {
        // ⌃⇧?: every shortcut, like Figma's Keyboard shortcuts panel.
        e.preventDefault();
        return setKeysOpen(true);
      }
      const onMac = /Mac|iP(hone|ad|od)/.test(navigator.platform);
      if ((onMac && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.code === 'KeyG') || (!onMac && e.ctrlKey && e.shiftKey && e.code === 'Digit4')) {
        // ⌃G: layout grids on or off, like Figma's.
        e.preventDefault();
        return setShowLayout((v) => !v);
      }
      if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.code === 'KeyP') {
        // ⌃P: pixel preview, like Figma's.
        e.preventDefault();
        return setPixelPreview((v) => (v ? 0 : 1));
      }
      if (!mod && !e.altKey && e.shiftKey && e.code === 'KeyR') {
        e.preventDefault();
        return setRulers((v) => !v);
      }
      if (!mod && !e.altKey && e.shiftKey && e.code === 'KeyK') {
        e.preventDefault();
        return setKeylines((v) => !v);
      }
      // Crop mode, like Figma's: Esc or Enter leaves it, the picture staying picked.
      if (cropOn && !mod && (e.key === 'Escape' || e.key === 'Enter')) {
        e.preventDefault();
        return cropImage(null);
      }
      if (vectorOn && !mod && !e.altKey) {
        // Vector edit mode's keys, like Figma's; Esc or Enter leaves it.
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          // Like Figma: Esc first lets go of the picked points, then leaves.
          if (e.key === 'Escape' && (sel.point || sel.points?.length)) return setSelection({ ids: sel.ids, point: null });
          return setVector(null);
        }
        const keys: Record<string, VectorTool> = { KeyV: 'move', KeyQ: 'lasso', KeyB: 'paint', KeyN: 'bend', KeyK: 'cut', KeyE: 'erase', KeyM: 'builder' };
        const next = e.shiftKey ? (e.code === 'KeyW' ? 'width' : null) : keys[e.code];
        if (next) {
          e.preventDefault();
          return setVector(next);
        }
      }
      if (e.altKey && e.ctrlKey && !e.metaKey && (e.code === 'KeyH' || e.code === 'KeyV') && sel.ids.length) {
        // ⌃⌥H / ⌃⌥V: distribute the picked shapes' spacing, like Figma's.
        e.preventDefault();
        return commit(distributeNodes(sourceRef.current, sel.ids, e.code === 'KeyH' ? 'h' : 'v'));
      }
      if (mod && k === 'd') {
        e.preventDefault();
        duplicate();
      } else if (mod && k === 'a' && vectorOn && sel.ids.length) {
        // Editing points: ⌘A picks every point of the picked paths, like Figma.
        e.preventDefault();
        const all = sel.ids.flatMap((id) =>
          doc.nodes[id]
            ? shapeHandles(doc.nodes[id])
                .filter((h) => h.kind === 'point')
                .map((h) => ({ id, key: h.key }))
            : [],
        );
        setSelection({ ids: sel.ids, point: all[0] ?? null, points: all.length > 1 ? all : undefined });
      } else if (mod && k === 'j' && vectorOn && sel.points?.length === 2) {
        // ⌘J joins the two picked end points: one line closes, two lines become one.
        e.preventDefault();
        const res = joinEnds(sourceRef.current, sel.points[0], sel.points[1]);
        if (res) {
          commit(res.source);
          setSelection({ ids: res.select ?? sel.ids, point: null });
        }
      } else if (!mod && e.altKey && !e.shiftKey && e.code === 'KeyL') {
        // ⌥L folds every group in the Layers panel, like Figma's Collapse layers.
        e.preventDefault();
        setCollapseSignal((v) => v + 1);
      } else if (mod && e.shiftKey && !e.altKey && k === 'a') {
        e.preventDefault();
        selectInverse();
      } else if (mod && k === 'a') {
        e.preventDefault();
        selectAll();
      } else if (mod && e.altKey && !e.shiftKey && e.code === 'KeyS') {
        // ⌥⌘S: save a named version, like Figma's Save to version history.
        e.preventDefault();
        if (file) void saveNamedVersion('Saved version');
      } else if (!mod && e.altKey && e.shiftKey && ['KeyU', 'KeyS', 'KeyI', 'KeyE'].includes(e.code)) {
        // Figma's boolean keys: ⌥⇧U union, ⌥⇧S subtract, ⌥⇧I intersect, ⌥⇧E exclude.
        e.preventDefault();
        void combine(({ KeyU: 'union', KeyS: 'subtract', KeyI: 'intersect', KeyE: 'exclude' } as const)[e.code as 'KeyU']);
      } else if (mod && e.altKey && e.code === 'KeyO') {
        e.preventDefault();
        void outline();
      } else if (e.code === 'KeyM' && !e.shiftKey && ((e.metaKey && e.ctrlKey && !e.altKey) || (!e.metaKey && e.ctrlKey && e.altKey))) {
        // ⌃⌘M (Ctrl+Alt+M elsewhere), like Figma: use as mask, or release it.
        e.preventDefault();
        maskSelection();
      } else if (mod && !e.altKey && e.shiftKey && e.code === 'KeyE') {
        e.preventDefault();
        exportShortcut.current();
      } else if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyE') {
        // ⌘E flattens the selection into one path.
        e.preventDefault();
        if (sel.ids.length > 1) join();
        else if (sel.ids.length === 1) toPath();
      } else if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyR') {
        // ⌘R renames the picked layer in the Layers panel, like Figma; several picked open Rename layers.
        const many = pickedLayers(doc, sel.ids);
        if (many.length > 1) {
          e.preventDefault();
          setBatchRename(many.map((n) => n.id));
          return;
        }
        const layer = selectedLayer(doc, sel.ids);
        if (layer) {
          e.preventDefault();
          setRenaming(layer.id);
        }
      } else if (mod && e.shiftKey && e.code === 'KeyL') {
        e.preventDefault();
        toggleLock();
      } else if (mod && e.shiftKey && e.code === 'KeyH') {
        e.preventDefault();
        toggleHidden();
      } else if (mod && e.shiftKey && !e.altKey && e.code === 'KeyV') {
        // ⇧⌘V: the browser's paste still runs (no clipboard prompt); it lands centred over the selection.
        pasteOverAt.current = Date.now();
      } else if (mod && (e.code === 'KeyC' || e.code === 'KeyV') && (e.altKey || (e.shiftKey && e.code === 'KeyC'))) {
        // ⇧⌘C copies a PNG; ⌥⌘C / ⌥⌘V copy and paste a shape's look (stopping here keeps the plain copy or paste out).
        e.preventDefault();
        if (!e.altKey) copyPng();
        else if (e.code === 'KeyC') copyLook();
        else pasteLook();
      } else if (mod && e.altKey && (e.code === 'KeyK' || e.code === 'KeyB')) {
        // ⌥⌘K creates a component, ⌥⌘B detaches an instance, like Figma.
        e.preventDefault();
        if (e.code === 'KeyK') createComponent();
        else detachInstance();
      } else if (mod && e.code === 'KeyG') {
        // ⌘G groups, ⇧⌘G ungroups.
        e.preventDefault();
        if (e.altKey && !e.shiftKey) frameSelection();
        else if (e.shiftKey) ungroup();
        else group();
      } else if (mod && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
        // ⌘] forward, ⌘[ backward; with ⌥ all the way to the front or back.
        e.preventDefault();
        const up = e.code === 'BracketRight';
        arrange(e.altKey ? (up ? 'front' : 'back') : up ? 'forward' : 'backward');
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        // The picture's row is picked: Delete takes the picture away.
        if (pictureOn) {
          saveReference(null);
          setPictureSel(null);
        } else remove();
      } else if (e.key === 'Escape') {
        if (tool === 'pen' || tool === 'curve') return finishPen();
        // Like Figma: inside a group, Esc goes up to that group; at the top it clears the selection.
        const up = parentPick(doc, sel.ids);
        setSelection(up ? { ids: up, point: null } : EMPTY_SELECTION);
      } else if (e.key === 'Enter' || e.key === '\\') {
        if (tool === 'pen' || tool === 'curve') return finishPen();
        e.preventDefault();
        // Enter goes into the icon (its shapes); ⇧Enter or \ goes back up to the icon, like Figma's child/parent keys.
        if (e.shiftKey || e.key === '\\') {
          const up = parentPick(doc, sel.ids);
          if (up) setSelection({ ids: up, point: null });
          else if (sel.ids.length) setSelection(FRAME_SELECTION);
        } else if (sel.frame && doc.shapes.length) setSelection({ ids: doc.shapes.map((n) => n.id), point: null });
        else if (sel.ids.length) enterVector();
      } else if (e.key === 'Tab') {
        // Tab / ⇧Tab: the next or previous layer at the same level (a group is one step), like Figma.
        const next = siblingPick(doc, sel.ids, e.shiftKey);
        if (!next) return;
        e.preventDefault();
        select({ ids: next, point: null });
      } else if (e.key.startsWith('Arrow')) {
        if (!sel.ids.length) return;
        e.preventDefault();
        // Like Figma: arrows move one pixel, Shift+arrows ten.
        const step = e.shiftKey ? snapStep(doc) * 10 : snapStep(doc);
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        nudge(dx, dy);
      } else if (!mod && !e.shiftKey && k === 'v') chooseTool('select');
      else if (!mod && !e.shiftKey && (k === 's' || (k === 'k' && kind !== 'logo'))) chooseScale();
      else if (!mod && !e.shiftKey && k === 'c') copyMain();
      else if (!mod && k === 'p') chooseTool('pen');
      else if (!mod && !e.shiftKey && k === 'i') pickColour();
      else if (!mod && !e.shiftKey && k === 't' && kind === 'logo') chooseTool('text');
      else if (!mod && !e.shiftKey && k === 'n' && kind === 'logo') chooseTool('pencil');
      else if (!mod && k === 'b' && kind === 'logo') chooseTool(e.shiftKey ? 'blob' : 'brush');
      else if (!mod && e.key === '~' && kind === 'logo') chooseTool('curve');
      else if (!mod && !e.shiftKey && k === 'k' && kind === 'logo') chooseTool('knife');
      else if (!mod && !e.shiftKey && (k === 'f' || k === 'a')) chooseTool('artboard');
      else if (!mod && !e.shiftKey && k === 'r') chooseTool('rect');
      else if (!mod && !e.shiftKey && k === 'o') chooseTool('ellipse');
      else if (!mod && !e.shiftKey && k === 'l') chooseTool('line');
      else if (!mod && e.shiftKey && k === 'l') chooseArrow();
      else if (!mod && k === 'h' && !e.shiftKey) chooseTool('hand');
      else if (!mod && k === 'x') split();
      else if (!mod && k === 'j' && sel.ids.length > 1) join();
      else if (!mod && e.shiftKey && k === 'h') flip('h');
      else if (!mod && e.shiftKey && k === 'v') flip('v');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    kind,
    chooseArrow,
    chooseScale,
    file,
    saveNamedVersion,
    selectInverse,
    frameSelection,
    createComponent,
    detachInstance,
    pictureOn,
    saveReference,
    pickColour,
    pasteBeside,
    finishPen,
    undo,
    commit,
    layoutIcons,
    pickedBoxes,
    redo,
    duplicate,
    remove,
    nudge,
    split,
    join,
    flip,
    chooseTool,
    tool,
    sel,
    doc,
    copyMain,
    picked,
    deleteFrames,
    duplicateFrames,
    selectAll,
    group,
    ungroup,
    arrange,
    select,
    combine,
    outline,
    toPath,
    toggleLock,
    toggleHidden,
    vectorOn,
    enterVector,
    copyPng,
    copyLook,
    pasteLook,
    cropOn,
    cropImage,
    maskSelection,
  ]);

  /* ---------------------------------------------------- source marks */

  const marks: Mark[] = useMemo(() => {
    const out: Mark[] = [];
    for (const id of sel.ids) {
      const node = doc.nodes[id];
      const d = node.attrs.find((a) => a.name === 'd');
      if (node.tag === 'path' && d) {
        out.push({ start: d.valueStart, end: d.valueEnd, kind: 'sel' });
        if (sel.point?.id === id) {
          const seg = parsePath(d.value)[Number(sel.point.key.split(':')[0])];
          if (seg?.srcStart !== undefined && seg.srcEnd !== undefined) {
            out.push({ start: d.valueStart + seg.srcStart, end: d.valueStart + seg.srcEnd, kind: 'pt' });
          }
        }
      } else {
        out.push({ start: node.start, end: node.openEnd, kind: 'sel' });
      }
    }
    return out;
  }, [sel, doc]);

  /** Caret in the source → select the element (and point) under it. */
  const onCaret = useCallback(
    (pos: number) => {
      const node = doc.shapes.find((n) => n.start <= pos && pos <= n.end);
      if (!node) return;
      const d = node.attrs.find((a) => a.name === 'd');
      if (node.tag === 'path' && d && pos >= d.valueStart && pos <= d.valueEnd) {
        const offset = pos - d.valueStart;
        const segs = parsePath(d.value);
        const index = segs.findIndex((s) => s.srcStart! <= offset && offset <= s.srcEnd! && s.cmd !== 'Z');
        if (index >= 0) {
          setSelection({ ids: [node.id], point: { id: node.id, key: `${index}:end` } });
          return;
        }
      }
      setSelection({ ids: [node.id], point: null });
    },
    [doc],
  );

  /* ------------------------------------------------------------ menus */

  // Read after hydration, so the server's HTML (Ctrl+) and the first browser render agree.
  const mod = useSyncExternalStore(
    noSubscribe,
    () => (isMac() ? '⌘' : 'Ctrl+'),
    () => 'Ctrl+',
  );
  const selComp = sel.ids.length ? symbolOf(doc, sel.ids) : null;
  const isInstance = !!selComp && attr(selComp, 'data-mvs-instance') !== undefined;
  // Figma's component rows: Create component; on a component, Create instance, Go to main, Detach instance.
  const compKey = selComp ? (attr(selComp, 'data-mvs-instance') ?? attr(selComp, 'data-mvs-symbol')) : undefined;
  const mainMissing = isInstance && !!compKey && !fileComponents.some((c) => c.key === compKey);
  const componentItems: MenuItem[] = selComp
    ? [
        ...(mainMissing ? [{ label: 'Restore main component', onSelect: restoreMainSel }] : [{ label: 'Create instance', onSelect: createInstance }]),
        ...(isInstance && !mainMissing ? [{ label: 'Go to main component', onSelect: goToMain }] : []),
        ...(isInstance ? [{ label: 'Reset instance', onSelect: resetInstanceSel }] : []),
        { label: isInstance ? 'Detach instance' : 'Detach component', shortcut: `⌥${mod}B`, onSelect: detachInstance },
      ]
    : [{ label: 'Create component', shortcut: `⌥${mod}K`, onSelect: createComponent, disabled: !sel.ids.length }];
  const hasSel = sel.ids.length > 0;
  const quickItems: MenuItem[] = [
    file
      ? {
          label: 'Go to My files',
          icon: <MenuGlyph d="M3.5 7.5a2 2 0 012-2h3.6c.5 0 1 .2 1.4.6l1.4 1.4h6.6a2 2 0 012 2V17a2 2 0 01-2 2h-13a2 2 0 01-2-2z" />,
          onSelect: () => router.push('/studio'),
        }
      : { label: 'Back to icons', icon: <MenuGlyph d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z" />, onSelect: () => router.push('/icons') },
    ...(file
      ? [
          {
            label: 'Settings',
            icon: (
              <MenuGlyph d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z">
                <circle cx="12" cy="12" r="3" />
              </MenuGlyph>
            ),
            onSelect: () => router.push('/studio/settings'),
          },
        ]
      : []),
    {
      label: 'New icon',
      icon: (
        <MenuGlyph d="M12 9v6M9 12h6">
          <rect x="4" y="4" width="16" height="16" rx="5" />
        </MenuGlyph>
      ),
      onSelect: () => addFrame(false),
    },
  ];

  const menus: Menu[] = [
    {
      label: 'File',
      items: [
        { label: 'New icon', onSelect: () => addFrame(false) },
        ...(file ? [{ label: 'New file', onSelect: newFile }] : []),
        { label: 'Open SVG file…', onSelect: () => fileRef.current?.click() },
        { label: 'Place image…', shortcut: `⇧${mod}K`, onSelect: () => layerImageRef.current?.click() },
        { label: 'Place picture…', shortcut: `⇧${mod}P`, onSelect: () => imageRef.current?.click() },
        { label: 'Paste SVG', onSelect: pasteSvg },
        { kind: 'separator' },
        { label: 'Download SVG', onSelect: downloadSvg },
        { label: 'Download PNG (512)', onSelect: downloadPng },
        { kind: 'separator' },
        ...(file
          ? [
              { label: 'Save to version history', shortcut: `⌥${mod}S`, onSelect: () => void saveNamedVersion('Saved version') },
              { label: 'Show version history', onSelect: () => setVersionsOpen(true) },
            ]
          : [{ label: 'Save to my files', onSelect: () => void saveToFiles() }]),
      ],
    },
    {
      label: 'Edit',
      items: [
        { label: 'Undo', shortcut: `${mod}Z`, onSelect: undo, disabled: !counts.past },
        { label: 'Redo', shortcut: `⇧${mod}Z`, onSelect: redo, disabled: !counts.future },
        { kind: 'separator' },
        { label: 'Copy', shortcut: `${mod}C`, onSelect: () => void copyToClipboard(), disabled: !hasSel && !sel.frame && !picked.length },
        { label: 'Cut', shortcut: `${mod}X`, onSelect: () => void copyToClipboard().then(cutSelection), disabled: !hasSel && !sel.frame && !picked.length },
        { label: 'Paste', shortcut: `${mod}V`, onSelect: () => void pasteSvg() },
        ...(kind === 'logo'
          ? [
              { label: 'Paste in front', shortcut: `${mod}F`, onSelect: () => void pasteBeside('front') },
              {
                label: 'Paste over selection',
                shortcut: `⇧${mod}V`,
                onSelect: () => {
                  pasteOverAt.current = Date.now();
                  void pasteSvg();
                },
              },
              { label: 'Paste in back', shortcut: `${mod}B`, onSelect: () => void pasteBeside('back') },
            ]
          : []),
        { kind: 'separator' },
        { label: 'Tidy SVG', onSelect: tidy },
        { label: 'Select all', shortcut: `${mod}A`, onSelect: selectAll },
        { label: 'Select inverse', shortcut: `⇧${mod}A`, onSelect: selectInverse, disabled: !hasSel },
        ...(kind === 'logo'
          ? [
              {
                label: 'Select same fill',
                onSelect: () => setSelection({ ids: selectSame(sourceRef.current, sel.ids, 'fill'), point: null }),
                disabled: !hasSel,
              },
              {
                label: 'Select same stroke',
                onSelect: () => setSelection({ ids: selectSame(sourceRef.current, sel.ids, 'stroke'), point: null }),
                disabled: !hasSel,
              },
            ]
          : []),
        { label: 'Duplicate', shortcut: `${mod}D`, onSelect: duplicate, disabled: !hasSel && !sel.frame },
        { label: 'Delete', shortcut: '⌫', onSelect: remove, disabled: !hasSel && !sel.frame },
        { kind: 'separator' },
        { label: 'Duplicate icon', onSelect: () => addFrame(true) },
        { label: 'Delete icon', onSelect: deleteFrame },
      ],
    },
    {
      label: 'Tool',
      items: [
        { label: 'Move', shortcut: 'V', checked: tool === 'select' && !scaleOn, onSelect: () => chooseTool('select') },
        { label: 'Scale', shortcut: kind === 'logo' ? 'S' : 'K', checked: scaleOn, onSelect: chooseScale },
        { label: 'Hand', shortcut: 'H', checked: tool === 'hand', onSelect: () => chooseTool('hand') },
        { label: 'Artboard', shortcut: 'F', checked: tool === 'artboard', onSelect: () => chooseTool('artboard') },
        { label: 'Pen', shortcut: 'P', checked: tool === 'pen', onSelect: () => chooseTool('pen') },
        { kind: 'separator' },
        { label: 'Rectangle', shortcut: 'R', checked: tool === 'rect', onSelect: () => chooseTool('rect') },
        { label: 'Ellipse', shortcut: 'O', checked: tool === 'ellipse', onSelect: () => chooseTool('ellipse') },
        { label: 'Line', shortcut: 'L', checked: tool === 'line' && !arrowOn, onSelect: () => chooseTool('line') },
        { label: 'Arrow', shortcut: '⇧L', checked: tool === 'line' && arrowOn, onSelect: chooseArrow },
        { label: 'Polygon', checked: tool === 'polygon', onSelect: () => chooseTool('polygon') },
        { label: 'Star', checked: tool === 'star', onSelect: () => chooseTool('star') },
        // The same shape list as the toolbar's flyout, in Icon and Logo.
        { label: 'Rounded rectangle', checked: tool === 'roundrect', onSelect: () => chooseTool('roundrect') },
        { label: 'Arc', checked: tool === 'arc', onSelect: () => chooseTool('arc') },
        { label: 'Spiral', checked: tool === 'spiral', onSelect: () => chooseTool('spiral') },
        { label: 'Grid', checked: tool === 'grid', onSelect: () => chooseTool('grid') },
        { label: 'Polar grid', checked: tool === 'polar', onSelect: () => chooseTool('polar') },
        // Logos: the same extra tools as the toolbar's flyouts, so the menu lists every tool.
        ...(kind === 'logo'
          ? ([
              { kind: 'separator' },
              { label: 'Pencil', shortcut: 'N', checked: tool === 'pencil', onSelect: () => chooseTool('pencil') },
              { label: 'Brush', shortcut: 'B', checked: tool === 'brush', onSelect: () => chooseTool('brush') },
              { label: 'Blob brush', shortcut: '⇧B', checked: tool === 'blob', onSelect: () => chooseTool('blob') },
              { label: 'Curvature', shortcut: '⇧~', checked: tool === 'curve', onSelect: () => chooseTool('curve') },
              { label: 'Knife', shortcut: 'K', checked: tool === 'knife', onSelect: () => chooseTool('knife') },
              { label: 'Text', shortcut: 'T', checked: tool === 'text', onSelect: () => chooseTool('text') },
            ] as const)
          : []),
      ],
    },
    {
      label: 'Object',
      items: [
        { label: 'Group selection', shortcut: `${mod}G`, onSelect: group, disabled: !hasSel },
        { label: 'Frame selection', shortcut: `⌥${mod}G`, onSelect: frameSelection, disabled: !hasSel },
        ...componentItems,
        { label: 'Use as mask', shortcut: mod === '⌘' ? '⌃⌘M' : 'Ctrl+Alt+M', onSelect: maskSelection, disabled: !hasSel },
        { label: 'Ungroup', shortcut: `⇧${mod}G`, onSelect: ungroup, disabled: !inGroup },
        { kind: 'separator' },
        { label: 'Bring to front', shortcut: `⌥${mod}]`, onSelect: () => arrange('front'), disabled: !hasSel },
        { label: 'Bring forward', shortcut: `${mod}]`, onSelect: () => arrange('forward'), disabled: !hasSel },
        { label: 'Send backward', shortcut: `${mod}[`, onSelect: () => arrange('backward'), disabled: !hasSel },
        { label: 'Send to back', shortcut: `⌥${mod}[`, onSelect: () => arrange('back'), disabled: !hasSel },
        { kind: 'separator' },
        { label: 'Union selection', shortcut: '⌥⇧U', onSelect: () => void combine('union'), disabled: sel.ids.length < 2 },
        { label: 'Subtract selection', shortcut: '⌥⇧S', onSelect: () => void combine('subtract'), disabled: sel.ids.length < 2 },
        { label: 'Intersect selection', shortcut: '⌥⇧I', onSelect: () => void combine('intersect'), disabled: sel.ids.length < 2 },
        { label: 'Exclude selection', shortcut: '⌥⇧E', onSelect: () => void combine('exclude'), disabled: sel.ids.length < 2 },
        { kind: 'separator' },
        { label: 'Flatten', shortcut: `${mod}E`, onSelect: () => (sel.ids.length > 1 ? join() : toPath()), disabled: !hasSel },
        { label: 'Outline stroke', shortcut: `⌥${mod}O`, onSelect: () => void outline(), disabled: !hasSel },
        { label: 'Convert to stroke', onSelect: () => void toStroke(), disabled: !canStroke },
        { label: 'Edit vector', shortcut: '↵', onSelect: enterVector, disabled: !hasSel },
        { label: 'Pixel fit', onSelect: fitPixels, disabled: !doc.shapes.length },
        { label: 'Simplify path', onSelect: () => void simplify(), disabled: !doc.shapes.length },
        { kind: 'separator' },
        { label: allHidden ? 'Show' : 'Hide', shortcut: `⇧${mod}H`, onSelect: toggleHidden, disabled: !hasSel },
        { label: allLocked ? 'Unlock' : 'Lock', shortcut: `⇧${mod}L`, onSelect: toggleLock, disabled: !hasSel },
      ],
    },
    {
      label: 'Path',
      items: [
        { label: sel.point ? 'Split path at point' : 'Split into separate paths', shortcut: 'X', onSelect: split, disabled: !canSplit },
        { label: 'Join into one path', shortcut: 'J', onSelect: join, disabled: sel.ids.length < 2 },
        { label: 'Convert to path', onSelect: toPath, disabled: !sel.ids.some((id) => doc.nodes[id]?.tag !== 'path') },
        { kind: 'separator' },
        { label: 'Flip horizontal', shortcut: '⇧H', onSelect: () => flip('h'), disabled: !hasSel },
        { label: 'Flip vertical', shortcut: '⇧V', onSelect: () => flip('v'), disabled: !hasSel },
        { kind: 'separator' },
        { label: 'Circle around selection', onSelect: () => void addCircle('around'), disabled: !hasSel },
        { label: 'Circle inside shape', onSelect: () => void addCircle('inside'), disabled: !hasSel },
      ],
    },
    // Logos: the panel's effects as menu commands too, so ⌘K finds them by name.
    ...(kind === 'logo'
      ? [
          {
            label: 'Effect',
            items: [
              { label: 'Retro 3D', onSelect: () => runEffect('style', { look: 'retro' }), disabled: !hasSel },
              { label: 'Sticker', onSelect: () => runEffect('style', { look: 'sticker' }), disabled: !hasSel },
              { label: 'Badge', onSelect: () => runEffect('style', { look: 'badge' }), disabled: !hasSel },
              { label: 'Neon', onSelect: () => runEffect('style', { look: 'neon' }), disabled: !hasSel },
              { label: 'Glow', onSelect: () => runEffect('live-glow', {}), disabled: !hasSel },
              { label: 'Blur', onSelect: () => runEffect('live-blur', {}), disabled: !hasSel },
              { label: 'Drop shadow', onSelect: () => runEffect('live-soft', {}), disabled: !hasSel },
              { label: 'Inner shadow', onSelect: () => runEffect('live-inner', {}), disabled: !hasSel },
              { label: 'Noise', onSelect: () => runEffect('live-grain', {}), disabled: !hasSel },
              { label: 'Texture', onSelect: () => runEffect('live-texture', {}), disabled: !hasSel },
              { label: 'Long shadow', onSelect: () => runEffect('live-shadow', { x: 10, y: 10, color: '#1d1442' }), disabled: !hasSel },
              { label: '3D extrude', onSelect: () => runEffect('live-extrude', { amount: 24, color: '#1d1442' }), disabled: !hasSel },
              { label: 'Mirror left ↔ right', onSelect: () => runEffect('live-mirror-h', {}), disabled: !hasSel },
              { label: 'Round repeat', onSelect: () => runEffect('live-radial', { count: 6 }), disabled: !hasSel },
              { label: 'Offset rings', onSelect: () => runEffect('rings', {}), disabled: !hasSel },
              { label: 'Halftone', onSelect: () => runEffect('halftone', {}), disabled: !hasSel },
              { label: 'Sunburst', onSelect: () => runEffect('sunburst', {}), disabled: !hasSel },
              { label: 'Clipping mask', onSelect: () => runEffect('live-clip', {}), disabled: !hasSel },
              { label: 'Opacity mask', onSelect: () => runEffect('live-mask', {}), disabled: !hasSel },
              { label: 'Alpha mask', onSelect: () => runEffect('live-alpha', {}), disabled: !hasSel },
              { label: 'Blend steps', onSelect: () => runEffect('blend-steps', {}), disabled: !hasSel },
              { label: 'Divide', onSelect: () => runEffect('divide', {}), disabled: !hasSel },
              { label: 'Trim', onSelect: () => runEffect('trim', {}), disabled: !hasSel },
              { label: 'Merge', onSelect: () => runEffect('merge', {}), disabled: !hasSel },
              { label: 'Crop', onSelect: () => runEffect('crop', {}), disabled: !hasSel },
              { label: 'Minus back', onSelect: () => runEffect('minusback', {}), disabled: !hasSel },
              { label: 'Compound path', onSelect: () => runEffect('compound', {}), disabled: !hasSel },
              { label: 'Expand effects', onSelect: () => runEffect('expand', {}), disabled: !hasSel },
            ],
          },
        ]
      : []),
    {
      label: 'View',
      items: [
        { label: 'Grid', onSelect: () => setShowGrid((v) => !v), checked: showGrid },
        ...(kind === 'logo'
          ? [
              {
                label: 'Checks',
                onSelect: () => {
                  const r = logoTabsRef.current?.getBoundingClientRect();
                  setLogoPop({ group: 'checks', x: r?.left ?? 240, y: (r?.bottom ?? 44) + 8 });
                },
              },
            ]
          : []),
        { label: 'Points', onSelect: () => setShowPoints((v) => !v), checked: showPoints },
        { label: kind === 'logo' ? 'Logo grid' : 'Keylines', shortcut: '⇧K', onSelect: () => setKeylines((v) => !v), checked: keylines },
        { label: 'Rulers', shortcut: '⇧R', onSelect: () => setRulers((v) => !v), checked: rulers },
        {
          label: 'Clear guides',
          onSelect: () => commit(setRootAttr(sourceRef.current, GUIDES_ATTR, null)),
          disabled: !doc.root || attr(doc.root, GUIDES_ATTR) === undefined,
        },
        { label: 'Outline', shortcut: `${mod}Y`, onSelect: () => setOutlineView((v) => !v), checked: outlineView },
        { label: 'Pixel preview 1x', shortcut: '⌃P', onSelect: () => setPixelPreview((v) => (v === 1 ? 0 : 1)), checked: pixelPreview === 1 },
        { label: 'Pixel preview 2x', onSelect: () => setPixelPreview((v) => (v === 2 ? 0 : 2)), checked: pixelPreview === 2 },
        {
          label: 'Curvature comb',
          // paper.js measures the curves: load it first, then show.
          onSelect: () => (showComb ? setShowComb(false) : void loadPaper().then(() => setShowComb(true))),
          checked: showComb,
        },
        { label: 'Layout grids', shortcut: mod === '⌘' ? '⌃G' : 'Ctrl+Shift+4', onSelect: () => setShowLayout((v) => !v), checked: showLayout },
        { label: 'Collapse layers', shortcut: '⌥L', onSelect: () => setCollapseSignal((v) => v + 1) },
        { label: 'Keyboard shortcuts', shortcut: '⌃⇧?', onSelect: () => setKeysOpen(true) },
        ...(reference ? [{ label: 'Picture', onSelect: () => saveReference({ ...reference, visible: !reference.visible }), checked: reference.visible }] : []),
        { kind: 'separator' },
        { label: 'Zoom to fit', shortcut: `${mod}0`, onSelect: () => setFitSignal((n) => n + 1) },
      ],
    },
    {
      label: 'Share',
      items: [
        { label: 'Copy link', onSelect: () => copy(shareUrl(), 'Link copied') },
        { label: 'Copy SVG', onSelect: () => copy(svgOut, 'SVG copied') },
        { label: 'Copy React component', onSelect: () => copy(codeFor(svgOut, 'react', name), 'React copied') },
      ],
    },
    {
      label: 'Theme',
      items: THEME_OPTIONS.map((o) => ({ label: o.label, checked: theme === o.value, onSelect: () => setTheme(o.value) })),
    },
  ];

  // Copy/Paste as: the picked shapes in other forms, like Figma's.
  const copyPasteAs: MenuItem = {
    label: 'Copy/Paste as',
    onSelect: () => {},
    items: [
      { label: 'Copy link', onSelect: () => copy(shareUrl(), 'Link copied') },
      {
        label: 'Copy as code',
        onSelect: () => {},
        items: CODE_FORMATS.filter((f) => f.value !== 'svg').map((f) => ({
          label: f.label,
          onSelect: () => copy(codeFor(pickedSvg(), f.value, name), `${f.label} copied`),
        })),
      },
      { label: 'Copy as SVG', onSelect: () => copy(pickedSvg(), 'SVG copied') },
      { label: 'Copy as PNG', shortcut: `⇧${mod}C`, onSelect: copyPng },
      { kind: 'separator' },
      { label: 'Copy properties', shortcut: `⌥${mod}C`, onSelect: copyLook },
      { label: 'Paste properties', shortcut: `⌥${mod}V`, onSelect: pasteLook, disabled: !hasLook },
    ],
  };

  // Right-click menu (canvas and layers), same actions and look as the menu bar.
  // Like Figma, a shape's menu lists only what works on the picked shapes (greyed rows made it taller than the window).
  /** A page's menu, like Figma's: rename, duplicate, delete (not the last page). */
  const pageMenuItems: MenuItem[] = pageMenu
    ? [
        { label: 'Rename', onSelect: () => setRenamingPage(pageMenu.id) },
        { label: 'Duplicate', onSelect: () => duplicatePage(pageMenu.id) },
        { kind: 'separator' },
        { label: 'Delete', onSelect: () => deletePage(pageMenu.id), disabled: pages.length < 2 },
      ]
    : [];
  const contextItems: MenuItem[] = hasSel
    ? [
        { label: 'Copy', shortcut: `${mod}C`, onSelect: () => void copyToClipboard() },
        { label: 'Cut', shortcut: `${mod}X`, onSelect: () => void copyToClipboard().then(cutSelection) },
        { label: 'Paste', shortcut: `${mod}V`, onSelect: () => void pasteSvg() },
        { label: 'Paste to replace', shortcut: `⇧${mod}R`, onSelect: () => void pasteReplace() },
        copyPasteAs,
        { kind: 'separator' },
        { label: 'Duplicate', shortcut: `${mod}D`, onSelect: duplicate },
        { label: 'Delete', shortcut: '⌫', onSelect: remove },
        { kind: 'separator' },
        { label: 'Group selection', shortcut: `${mod}G`, onSelect: group, disabled: !hasSel },
        { label: 'Frame selection', shortcut: `⌥${mod}G`, onSelect: frameSelection, disabled: !hasSel },
        ...componentItems,
        { label: 'Use as mask', shortcut: mod === '⌘' ? '⌃⌘M' : 'Ctrl+Alt+M', onSelect: maskSelection, disabled: !hasSel },
        { label: 'Ungroup', shortcut: `⇧${mod}G`, onSelect: ungroup, disabled: !inGroup },
        { kind: 'separator' },
        { label: 'Bring to front', shortcut: `⌥${mod}]`, onSelect: () => arrange('front'), disabled: !hasSel },
        { label: 'Bring forward', shortcut: `${mod}]`, onSelect: () => arrange('forward'), disabled: !hasSel },
        { label: 'Send backward', shortcut: `${mod}[`, onSelect: () => arrange('backward'), disabled: !hasSel },
        { label: 'Send to back', shortcut: `⌥${mod}[`, onSelect: () => arrange('back'), disabled: !hasSel },
        { kind: 'separator' },
        { label: 'Union selection', shortcut: '⌥⇧U', onSelect: () => void combine('union'), disabled: sel.ids.length < 2 },
        { label: 'Subtract selection', shortcut: '⌥⇧S', onSelect: () => void combine('subtract'), disabled: sel.ids.length < 2 },
        { label: 'Intersect selection', shortcut: '⌥⇧I', onSelect: () => void combine('intersect'), disabled: sel.ids.length < 2 },
        { label: 'Exclude selection', shortcut: '⌥⇧E', onSelect: () => void combine('exclude'), disabled: sel.ids.length < 2 },
        { kind: 'separator' },
        { label: 'Flatten', shortcut: `${mod}E`, onSelect: () => (sel.ids.length > 1 ? join() : toPath()), disabled: !hasSel },
        { label: 'Outline stroke', shortcut: `⌥${mod}O`, onSelect: () => void outline(), disabled: !hasSel },
        { label: 'Convert to stroke', onSelect: () => void toStroke(), disabled: !canStroke },
        { label: 'Edit vector', shortcut: '↵', onSelect: enterVector, disabled: !hasSel },
        { label: 'Pixel fit', onSelect: fitPixels, disabled: !doc.shapes.length },
        { label: 'Simplify path', onSelect: () => void simplify(), disabled: !doc.shapes.length },
        { kind: 'separator' },
        { label: allHidden ? 'Show' : 'Hide', shortcut: `⇧${mod}H`, onSelect: toggleHidden, disabled: !hasSel },
        { label: allLocked ? 'Unlock' : 'Lock', shortcut: `⇧${mod}L`, onSelect: toggleLock, disabled: !hasSel },
        { kind: 'separator' },
        { label: sel.point ? 'Split path at point' : 'Split into separate paths', shortcut: 'X', onSelect: split, disabled: !canSplit },
        { label: 'Join into one path', shortcut: 'J', onSelect: join, disabled: sel.ids.length < 2 },
        { label: 'Convert to path', onSelect: toPath, disabled: !sel.ids.some((id) => doc.nodes[id]?.tag !== 'path') },
        { kind: 'separator' },
        { label: 'Flip horizontal', shortcut: '⇧H', onSelect: () => flip('h') },
        { label: 'Flip vertical', shortcut: '⇧V', onSelect: () => flip('v') },
        { label: 'Round to pixels', onSelect: roundToPixels },
        { kind: 'separator' },
        { label: 'Select all', shortcut: `${mod}A`, onSelect: selectAll },
        { label: 'Select inverse', shortcut: `⇧${mod}A`, onSelect: selectInverse },
      ]
    : picked.length
      ? [
          { label: 'Copy', shortcut: `${mod}C`, onSelect: () => void copyToClipboard() },
          { label: 'Cut', shortcut: `${mod}X`, onSelect: () => void copyToClipboard().then(cutSelection) },
          { label: 'Paste', shortcut: `${mod}V`, onSelect: () => void pasteSvg() },
          { kind: 'separator' },
          { label: `Duplicate ${picked.length} icons`, shortcut: `${mod}D`, onSelect: () => duplicateFrames(picked) },
          { label: `Delete ${picked.length} icons`, shortcut: '⌫', onSelect: () => deleteFrames(picked) },
        ]
      : [
          { label: 'New icon', onSelect: () => addFrame(false) },
          ...(sel.frame
            ? [
                { label: 'Duplicate icon', shortcut: `${mod}D`, onSelect: () => addFrame(true) },
                { label: 'Delete icon', onSelect: deleteFrame },
              ]
            : []),
          { kind: 'separator' },
          ...(sel.frame
            ? [
                { label: 'Copy', shortcut: `${mod}C`, onSelect: () => void copyToClipboard() },
                { label: 'Cut', shortcut: `${mod}X`, onSelect: () => void copyToClipboard().then(cutSelection) },
              ]
            : []),
          { label: 'Paste', shortcut: `${mod}V`, onSelect: () => void pasteSvg() },
          ...(!sel.frame && contextAt
            ? [
                {
                  label: 'Paste here',
                  onSelect: () => {
                    const at = toCanvasRef.current?.(contextAt.x, contextAt.y);
                    if (at) void pasteHere(at);
                  },
                },
              ]
            : []),
          ...(sel.frame ? [copyPasteAs] : []),
          {
            label: 'Select all',
            shortcut: `${mod}A`,
            onSelect: selectAll,
            disabled: !doc.shapes.length,
          },
          { kind: 'separator' },
          { label: 'Grid', onSelect: () => setShowGrid((v) => !v), checked: showGrid },
          { label: 'Points', onSelect: () => setShowPoints((v) => !v), checked: showPoints },
          { kind: 'separator' },
          { label: 'Zoom to fit', shortcut: `${mod}0`, onSelect: () => setFitSignal((n) => n + 1) },
          { label: uiHidden ? 'Show UI' : 'Hide UI', shortcut: `${mod}\\`, onSelect: () => setUiHidden((v) => !v) },
          { label: panelsCollapsed ? 'Expand panels' : 'Collapse panels', shortcut: `⇧${mod}\\`, onSelect: () => setPanelsCollapsed((v) => !v) },
        ];

  /** The top bar's Insert and Shapes menus (built when opened). */
  const tools: ToolItem[] = [
    {
      id: 'move',
      label: tool === 'hand' ? 'Hand (H)' : scaleOn ? `Scale (${kind === 'logo' ? 'S' : 'K'})` : 'Move (V)',
      icon: tool === 'hand' ? ToolIcon.hand : scaleOn ? ToolIcon.scale : ToolIcon.select,
      active: tool === 'select' || tool === 'hand',
      onClick: () => (scaleOn ? chooseScale() : chooseTool(tool === 'hand' ? 'hand' : 'select')),
      group: [
        { id: 'select', label: 'Move', shortcut: 'V', icon: ToolIcon.select, active: tool === 'select', onClick: () => chooseTool('select') },
        { id: 'hand', label: 'Hand tool', shortcut: 'H', icon: ToolIcon.hand, active: tool === 'hand', onClick: () => chooseTool('hand') },
        { id: 'scale', label: 'Scale', shortcut: kind === 'logo' ? 'S' : 'K', icon: ToolIcon.scale, active: scaleOn, onClick: chooseScale },
      ],
    },
    { id: 'artboard', label: 'Artboard (F)', icon: ToolIcon.artboard, active: tool === 'artboard', onClick: () => chooseTool('artboard') },
    {
      // Shape tools, grouped like Figma's: the button shows the one last picked.
      id: 'shape',
      label: {
        rect: 'Rectangle (R)',
        ellipse: 'Ellipse (O)',
        line: 'Line (L)',
        polygon: 'Polygon',
        star: 'Star',
        roundrect: 'Rounded rectangle',
        arc: 'Arc',
        spiral: 'Spiral',
        grid: 'Grid',
        polar: 'Polar grid',
      }[lastShape],
      icon: ToolIcon[lastShape],
      active: (DRAW_TOOLS as readonly string[]).includes(tool),
      current: lastShape,
      onClick: () => chooseTool(lastShape),
      group: [
        { id: 'rect', label: 'Rectangle', shortcut: 'R', icon: ToolIcon.rect, active: tool === 'rect', onClick: () => chooseTool('rect') },
        { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: ToolIcon.ellipse, active: tool === 'ellipse', onClick: () => chooseTool('ellipse') },
        { id: 'line', label: 'Line', shortcut: 'L', icon: ToolIcon.line, active: tool === 'line' && !arrowOn, onClick: () => chooseTool('line') },
        { id: 'arrow', label: 'Arrow', shortcut: '⇧L', icon: ToolIcon.arrow, active: tool === 'line' && arrowOn, onClick: chooseArrow },
        // Polygon and star, like Figma's and Illustrator's: point count and inner radius stay editable in the panel.
        { id: 'polygon', label: 'Polygon', icon: ToolIcon.polygon, active: tool === 'polygon', onClick: () => chooseTool('polygon') },
        { id: 'star', label: 'Star', icon: ToolIcon.star, active: tool === 'star', onClick: () => chooseTool('star') },
        // Illustrator's other drag tools: the same list in Icon and Logo.
        { id: 'roundrect', label: 'Rounded rectangle', icon: ToolIcon.roundrect, active: tool === 'roundrect', onClick: () => chooseTool('roundrect') },
        { id: 'arc', label: 'Arc', icon: ToolIcon.arc, active: tool === 'arc', onClick: () => chooseTool('arc') },
        { id: 'spiral', label: 'Spiral', icon: ToolIcon.spiral, active: tool === 'spiral', onClick: () => chooseTool('spiral') },
        { id: 'grid', label: 'Grid', icon: ToolIcon.grid, active: tool === 'grid', onClick: () => chooseTool('grid') },
        { id: 'polar', label: 'Polar grid', icon: ToolIcon.polar, active: tool === 'polar', onClick: () => chooseTool('polar') },
      ],
    },
    { id: 'pen', label: 'Pen (P)', icon: ToolIcon.pen, active: tool === 'pen', onClick: () => chooseTool('pen') },
    // Logos: Illustrator's drawing tools in one flyout, with symmetry (mirror as you draw).
    ...(kind === 'logo'
      ? [
          {
            id: 'free',
            label: { pencil: 'Pencil (N)', brush: 'Brush (B)', blob: 'Blob brush (⇧B)', curve: 'Curvature (⇧~)', knife: 'Knife (K)' }[lastFree],
            icon: ToolIcon[lastFree],
            active: tool === 'pencil' || tool === 'brush' || tool === 'blob' || tool === 'curve' || tool === 'knife',
            current: lastFree,
            onClick: () => chooseTool(lastFree),
            group: [
              { id: 'pencil', label: 'Pencil', shortcut: 'N', icon: ToolIcon.pencil, active: tool === 'pencil', onClick: () => chooseTool('pencil') },
              { id: 'brush', label: 'Brush', shortcut: 'B', icon: ToolIcon.brush, active: tool === 'brush', onClick: () => chooseTool('brush') },
              { id: 'blob', label: 'Blob brush', shortcut: '⇧B', icon: ToolIcon.blob, active: tool === 'blob', onClick: () => chooseTool('blob') },
              { id: 'curve', label: 'Curvature', shortcut: '⇧~', icon: ToolIcon.curve, active: tool === 'curve', onClick: () => chooseTool('curve') },
              { id: 'knife', label: 'Knife', shortcut: 'K', icon: ToolIcon.knife, active: tool === 'knife', onClick: () => chooseTool('knife') },
              { id: 'symmetry', label: 'Mirror as you draw', icon: ToolIcon.symmetry, active: symmetry, onClick: () => setSymmetry((v) => !v) },
            ],
          },
        ]
      : []),
    // Logos get Illustrator-like type: click to place words, drawn as paths you can still edit.
    ...(kind === 'logo' ? [{ id: 'text', label: 'Text (T)', icon: ToolIcon.text, active: tool === 'text', onClick: () => chooseTool('text') }] : []),
    {
      id: 'path',
      label: 'Path',
      icon: ToolIcon.split,
      onClick: split,
      remember: true,
      group: [
        { id: 'split', label: 'Split', shortcut: 'X', icon: ToolIcon.split, disabled: !canSplit, onClick: split, onPreview: setSplitHover },
        { id: 'join', label: 'Join', shortcut: 'J', icon: ToolIcon.join, disabled: sel.ids.length < 2, onClick: join },
        { id: 'topath', label: 'Convert to path', icon: ToolIcon.toPath, disabled: !sel.ids.some((id) => doc.nodes[id]?.tag !== 'path'), onClick: toPath },
        { id: 'tostroke', label: 'Convert to stroke', icon: ToolIcon.toStroke, disabled: !canStroke, onClick: () => void toStroke() },
      ],
    },
    {
      id: 'boolean',
      label: 'Boolean',
      icon: ToolIcon.union,
      onClick: () => void combine('union'),
      remember: true,
      group: [
        { id: 'union', label: 'Union', shortcut: '⌥⇧U', icon: ToolIcon.union, disabled: sel.ids.length < 2, onClick: () => void combine('union') },
        { id: 'subtract', label: 'Subtract', shortcut: '⌥⇧S', icon: ToolIcon.subtract, disabled: sel.ids.length < 2, onClick: () => void combine('subtract') },
        {
          id: 'intersect',
          label: 'Intersect',
          shortcut: '⌥⇧I',
          icon: ToolIcon.intersect,
          disabled: sel.ids.length < 2,
          onClick: () => void combine('intersect'),
        },
        { id: 'exclude', label: 'Exclude', shortcut: '⌥⇧E', icon: ToolIcon.exclude, disabled: sel.ids.length < 2, onClick: () => void combine('exclude') },
      ],
    },
    {
      id: 'flip',
      label: 'Flip',
      icon: ToolIcon.flipH,
      onClick: () => flip('h'),
      remember: true,
      group: [
        { id: 'fliph', label: 'Flip horizontal', shortcut: '⇧H', icon: ToolIcon.flipH, disabled: !hasSel, onClick: () => flip('h') },
        { id: 'flipv', label: 'Flip vertical', shortcut: '⇧V', icon: ToolIcon.flipV, disabled: !hasSel, onClick: () => flip('v') },
      ],
    },
  ];

  // Only a broken SVG gets a note on the canvas; the canvas itself shows what's selected.
  const splitGuide = splitHover && canSplit ? splitPreview(source, sel.ids[0], sel.point?.key) : null;
  const hint = doc.error ? (
    <span className="mvs-error">{doc.error}</span>
  ) : splitGuide ? (
    <span>
      Split makes {splitGuide.pieces.length} separate paths{splitGuide.cut ? ', cutting at the red mark' : ''}
    </span>
  ) : null;

  const [, , vbW, vbH] = viewBox;
  const iconW = doc.root ? (attr(doc.root, 'width') ?? String(vbW)) : String(vbW);
  const iconH = doc.root ? (attr(doc.root, 'height') ?? String(vbH)) : String(vbH);

  const sourceView = (
    <div className="mvs-pane">
      <div className="mvs-pane-head">
        <span className="mvs-muted">Edit the SVG; the canvas follows.</span>
        <button type="button" className="mvs-ghost" onClick={tidy} title="Clean and format the SVG">
          <ToolIcon.tidy />
          Tidy
        </button>
      </div>
      <SourceEditor value={source} marks={marks} onChange={(v) => commit(v, 'type')} onCaret={onCaret} />
    </div>
  );

  // How to use the code, for the format on show (none for plain SVG, HTML and CSS: they paste in as they are).
  const comp = componentName(name);
  const res = `ic_${slugName(name).replace(/-/g, '_')}`;
  const usage =
    codeFormat === 'react' || codeFormat === 'native'
      ? {
          where: codeFormat === 'react' ? 'React' : 'React Native',
          file: `${comp}.jsx`,
          code: `import { ${comp} } from './${comp}';\n\n<${comp} width={24} height={24} />`,
        }
      : codeFormat === 'svelte'
        ? {
            where: 'Svelte',
            file: `${comp}.svelte`,
            code: `<script>\n  import ${comp} from './${comp}.svelte';\n</script>\n\n<${comp} width="24" height="24" />`,
          }
        : codeFormat === 'vue'
          ? { where: 'Vue', file: `${comp}.vue`, code: `import ${comp} from './${comp}.vue';\n\n<${comp} width="24" height="24" />` }
          : codeFormat === 'android'
            ? {
                where: 'Android',
                file: `res/drawable/${res}.xml`,
                code: `// Jetpack Compose\nIcon(painterResource(R.drawable.${res}), contentDescription = null)\n\n<!-- XML layouts -->\n<ImageView android:src="@drawable/${res}" />`,
              }
            : null;
  const codeView = (
    <div className="mvs-pane mvs-code">
      <div className="mvs-seg mvs-formats" role="radiogroup" aria-label="Code format">
        {CODE_FORMATS.map((f) => (
          <button
            key={f.value}
            type="button"
            role="radio"
            aria-checked={codeFormat === f.value}
            className={codeFormat === f.value ? 'is-on' : ''}
            onClick={() => setCodeFormat(f.value)}
          >
            {'tab' in f ? f.tab : f.label}
          </button>
        ))}
      </div>
      <CodeBlock text={code} plain={codeFormat === 'css'} />
      <div className="mvs-side-actions mvs-side-actions--two">
        <button type="button" className="mvs-side-btn mvs-side-btn--dark" onClick={() => copy(code, `${format.label} copied`)}>
          Copy {format.label}
        </button>
        <button type="button" className="mvs-side-btn" onClick={downloadCode}>
          Download
        </button>
      </div>
      <div className="mvs-usage">
        {usage && (
          <>
            <h3>Use it in {usage.where}</h3>
            <p className="mvs-muted">
              Save the code as <code className="mvs-mono">{usage.file}</code>, then:
            </p>
            <pre className="mvs-code-block mvs-mono">{usage.code}</pre>
          </>
        )}
        <button type="button" className="mvs-link-btn" onClick={() => copy(toDataUrl(svgOut), 'Data URL copied')}>
          Copy as data URL
        </button>
      </div>
    </div>
  );

  return (
    <div
      className={`mvs-app${uiHidden ? ' is-ui-hidden' : ''}${panelsCollapsed ? ' is-panels-collapsed' : ''}`}
      onContextMenu={(e) => {
        // Like Figma and Framer: the browser's own menu never shows in the editor (top bar, panels,
        // empty spots), only in text boxes, where copy and paste are useful.
        if (!(e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) e.preventDefault();
      }}
    >
      {versionsOpen && file && (
        <VersionHistory fileId={file.id} onSave={saveNamedVersion} onRestore={(v) => void restoreVersion(v)} onClose={() => setVersionsOpen(false)} />
      )}
      {perfAt && (
        <PerformancePanel
          source={source}
          exported={svgOut}
          anchor={perfAt}
          onClose={() => setPerfAt(null)}
          onSelect={(ids) => setSelection({ ids, point: null })}
          onCommit={(next) => {
            // Ids shift once layers go: nothing stays picked.
            commit(next);
            setSelection({ ids: [], point: null });
          }}
          onSimplify={async (ids) => {
            const paper = await loadPaper();
            const next = simplifyPaths(paper, sourceRef.current, ids);
            if (next === sourceRef.current) return flash('Nothing to simplify');
            commit(next);
            setSelection({ ids: [], point: null });
          }}
        />
      )}
      {keysOpen && <ShortcutsPanel mod={mod} logo={kind === 'logo'} onClose={() => setKeysOpen(false)} />}
      {batchRename && (
        <BatchRename
          names={(() => {
            const all = layerNames(doc);
            return [...batchRename].sort((a, b) => b - a).map((id) => all.get(id) ?? '');
          })()}
          onApply={(next) =>
            applyBatchRename(
              [...batchRename].sort((a, b) => b - a),
              next,
            )
          }
          onClose={() => setBatchRename(null)}
        />
      )}
      {/* Phones: like Framer, editing waits for a bigger screen; the icon can still be copied or downloaded. */}
      <div className="mvs-phone" role="dialog" aria-label="Open on a bigger screen">
        <div className="mvs-phone-card">
          <div className="mvs-phone-preview">
            {/* eslint-disable-next-line @next/next/no-img-element -- the icon itself, as an SVG data URI */}
            {onPhone && <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOut.replace(/currentColor/g, iconInk(shade)))}`} alt="" />}
          </div>
          <strong>{file ? fileName || name : name}</strong>
          <p>Editing works on a computer or tablet. Open this link on a bigger screen to keep designing.</p>
          <div className="mvs-phone-actions">
            <button type="button" className="mvs-phone-btn is-primary" onClick={() => copy(svgOut, 'SVG copied')}>
              Copy SVG
            </button>
            <button type="button" className="mvs-phone-btn" onClick={downloadSvg}>
              Download SVG
            </button>
            <button type="button" className="mvs-phone-btn is-ghost" onClick={() => router.push(file ? '/studio' : '/icons')}>
              {file ? 'Go to My files' : 'Back to icons'}
            </button>
          </div>
        </div>
      </div>
      <header className="mvs-top">
        <div className="mvs-top-left">
          <AppMenu
            // eslint-disable-next-line @next/next/no-img-element -- small static logo
            logo={<img src="/ASSET/Icons/nav-icon-motvin-logo.svg" alt="" width={18} height={18} />}
            name="Vector Studio"
            quick={quickItems}
            menus={menus}
          />
          {/* Folded panels: the pill names the file, like Figma's. */}
          <span className="mvs-collapsed-name">{file ? fileName : name}</span>
          <button
            type="button"
            className="mvs-icon-btn mvs-panels-btn"
            onClick={() => setPanelsCollapsed((v) => !v)}
            aria-label={panelsCollapsed ? 'Expand panels' : 'Collapse panels'}
            aria-pressed={panelsCollapsed}
            data-tip={`${panelsCollapsed ? 'Expand' : 'Collapse'} panels ⇧${mod}\\`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
              <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
              <path d="M9.5 5v14" />
            </svg>
          </button>
          {/* Logo tools, like Spline's top bar: each opens its own panel, so the side panel stays short. */}
          {kind === 'logo' && (
            <div className="mvs-top-tabs" role="toolbar" aria-label="Logo tools" ref={logoTabsRef}>
              {LOGO_GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={logoPop?.group === g.id ? 'is-on' : ''}
                  aria-expanded={logoPop?.group === g.id}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setLogoPop((p) => (p?.group === g.id ? null : { group: g.id, x: r.left, y: r.bottom + 8 }));
                  }}
                >
                  {g.label}
                </button>
              ))}
            </div>
          )}
          {logoPop && kind === 'logo' && (
            <div
              className="mvs-menu-pop mvs-logo-pop"
              ref={logoPopRef}
              style={{ left: logoPop.x, top: logoPop.y }}
              role="dialog"
              aria-label={LOGO_GROUPS.find((g) => g.id === logoPop.group)?.label ?? 'Checks'}
            >
              <LogoGroupPanel group={logoPop.group} tools={logoTools} doc={doc} ids={sel.ids} />
            </div>
          )}
          <button type="button" className="mvs-icon-btn" onClick={undo} disabled={!counts.past} aria-label="Undo" data-tip={`Undo ${mod}Z`}>
            <ToolIcon.undo />
          </button>
          <button type="button" className="mvs-icon-btn" onClick={redo} disabled={!counts.future} aria-label="Redo" data-tip={`Redo ⇧${mod}Z`}>
            <ToolIcon.redo />
          </button>
        </div>

        <div className="mvs-top-center">
          {file ? (
            <TitlePopover
              title={fileName}
              onRename={setFileName}
              folders={folders ?? []}
              folderId={projectId}
              onFolder={moveToFolder}
              onCreateFolder={newFolder}
            />
          ) : (
            <TitlePopover title={name} onRename={renameIcon} />
          )}
          {/* An artboard's size; the open canvas and its free layers have none (Figma's title shows none either). */}
          {!emptyBoard && !activeFrame.free && (
            <span className="mvs-title-chip">
              {iconW} × {iconH}
            </span>
          )}
          {file && (
            <span className={`mvs-save mvs-save--${saveState}`} role="status">
              {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Not saved' : 'Saved'}
            </span>
          )}
        </div>

        <div className="mvs-top-right">
          <span ref={setZoomSlot} className="mvs-zoom-slot" />
          <button
            type="button"
            className={`mvs-soft-btn mvs-perf-btn${perfAt ? ' is-on' : ''}`}
            aria-label="Performance"
            aria-expanded={!!perfAt}
            title="Performance"
            onClick={(e) => setPerfAt(perfAt ? null : e.currentTarget.getBoundingClientRect())}
          >
            <svg style={{ width: 16, height: 16, flex: "none" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12h3.5l2.5-6.5 4.5 13 3-8.5 1.5 2H21" />
            </svg>
          </button>
          <button type="button" className="mvs-soft-btn" onClick={() => copy(shareUrl(), 'Link copied — it opens this exact icon')}>
            Share
          </button>
          <CopyButton
            format={copyFormat}
            onFormat={setCopyFormat}
            onCopy={copyMain}
            extras={[
              null,
              { label: 'Copy as data URL', onSelect: () => copy(toDataUrl(svgOut), 'Data URL copied') },
              { label: 'Download SVG', onSelect: downloadSvg },
              { label: 'Download PNG (512)', onSelect: downloadPng },
            ]}
          />
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".svg,image/svg+xml"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) openText(await file.text(), file.name);
            e.target.value = '';
          }}
        />
        <input
          ref={layerImageRef}
          multiple
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
          hidden
          onChange={(e) => {
            const all = [...(e.target.files ?? [])].slice(0, 24);
            const picture = all[0];
            e.target.value = '';
            const styleId = stylePicFor.current;
            stylePicFor.current = null;
            if (!picture) return;
            // A picture style's new picture: every shape linked to it follows, in every artboard.
            if (styleId) {
              void imageLayerData(picture)
                .then(({ href, width, height }) => {
                  const old = colourStyles.find((c) => c.id === styleId);
                  if (!old?.picture) return;
                  // A new picture, the style's adjustments and fit kept.
                  const style = { ...old, picture: { ...old.picture, href, w: width, h: height } };
                  saveColourStyles(colourStyles.map((c) => (c.id === styleId ? style : c)));
                  rewriteAll((src) => restylePicture(src, style), null);
                })
                .catch((err: Error) => flash(err.message));
              return;
            }
            // From the Fill card (Replace, or a solid fill turned into a picture), else a new layer.
            const targets = imagePickFor.current;
            imagePickFor.current = null;
            if (!targets?.length) return startPlacing(all);
            fillShapesWith(picture, targets);
          }}
        />
        <input
          ref={imageRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
          hidden
          onChange={(e) => {
            const picture = e.target.files?.[0];
            e.target.value = '';
            if (picture) placePicture(picture);
          }}
        />
      </header>

      <div
        className="mvs-shell"
        ref={shellRef}
        onDragOver={(e) => {
          if ([...e.dataTransfer.items].some((it) => it.kind === 'file')) e.preventDefault();
        }}
        onDrop={(e) => {
          const dropped = [...e.dataTransfer.files];
          const pictures = dropped.filter(isImageFile);
          const picture = pictures[0];
          const svgFile = dropped.find((f) => f.type === 'image/svg+xml' || f.name.endsWith('.svg'));
          if (!picture && !svgFile) return;
          e.preventDefault();
          if (svgFile) void svgFile.text().then((t) => openText(t, svgFile.name));
          else if (picture) {
            // Over a shape of the open artboard or layer: that shape takes the picture as its fill.
            const hit = document
              .elementsFromPoint(e.clientX, e.clientY)
              .map((el) => el.getAttribute('data-shape-id'))
              .find((v) => v !== null);
            placeImageLayer(pictures, toCanvasRef.current?.(e.clientX, e.clientY), hit ? Number(hit) : null);
          }
        }}
        onContextMenu={(e) => {
          const target = e.target as HTMLElement;
          // Text fields keep the browser's own menu (copy, paste…); the edit panel shows none.
          if (target.closest('input, textarea, [contenteditable="true"], .mvs-side')) return;
          e.preventDefault();
          // Right-clicking a shape that isn't selected selects it first, like Figma.
          const hit = target.closest<SVGElement>('[data-shape-id]');
          const id = hit ? Number(hit.dataset.shapeId) : NaN;
          if (Number.isFinite(id) && !sel.ids.includes(id)) setSelection({ ids: [id], point: null });
          setContextAt({ x: e.clientX, y: e.clientY });
        }}
      >
        <PanelResizer side="left" shellRef={shellRef} />
        <PanelResizer side="right" shellRef={shellRef} />
        <LayersPanel
          collapseSignal={collapseSignal}
          doc={doc}
          name={name}
          frames={emptyBoard ? [] : layerFrames}
          activeId={activeId}
          onActivate={activateFrame}
          onRename={renameIcon}
          selection={sel}
          onSelect={select}
          picked={picked}
          onPickToggle={togglePick}
          onPickRange={pickRange}
          onToggleVisible={toggleVisible}
          onToggleLock={toggleLayerLock}
          onRenameLayer={renameLayer}
          renaming={renaming}
          onRenamingStarted={doneRenaming}
          onMoveLayers={moveLayers}
          pictureVisible={reference ? reference.visible : null}
          onTogglePicture={togglePicture}
          onPickPicture={pickPicture}
          pages={pages}
          pageId={pageId}
          onOpenPage={openPage}
          onAddPage={addPage}
          onCollapse={collapsePanels}
          onRenamePage={renamePage}
          onPageMenu={openPageMenu}
          onMovePage={movePage}
          renamingPage={renamingPage}
          onRenamingPageStarted={pageRenameStarted}
          pictureSelected={pictureOn}
        />

        {placing && (
          <PlaceImage
            url={placing.url}
            ratio={placing.ratio}
            left={placing.files.length - 1}
            area={placing.area}
            onCancel={() => {
              URL.revokeObjectURL(placing.url);
              setPlacing(null);
            }}
            onPlace={(from, to) => {
              const toCanvas = toCanvasRef.current;
              const [file, ...rest] = placing.files;
              URL.revokeObjectURL(placing.url);
              setPlacing(null);
              if (!toCanvas) return;
              const a = toCanvas(from[0], from[1]);
              if (!to) placeImageLayer([file], a);
              else {
                const b = toCanvas(to[0], to[1]);
                placeImageLayer([file], a, null, [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]);
              }
              if (rest.length) startPlacing(rest);
            }}
          />
        )}
        <Viewport
          doc={doc}
          name={name}
          onRename={renameIcon}
          home={file ? null : { href: '/icons', label: 'Icons' }}
          frameAt={{ id: activeFrame.id, x: activeFrame.x, y: activeFrame.y }}
          others={otherFrames}
          activeFree={!!activeFrame.free}
          onDrawFree={drawFree}
          onFreehandFree={freehandFree}
          onStartFree={startFree}
          toCanvasRef={toCanvasRef}
          canvasBg={pageBg}
          cropGhost={cropGhost}
          onCropScale={cropScale}
          gradHandles={gradHandles}
          scaleTool={scaleOn}
          showLayout={showLayout}
          showComb={showComb}
          onDropLayers={dropLayers}
          onActivate={activateFrame}
          onMoveFrame={moveFrame}
          picked={picked}
          onPick={setPicked}
          onPickToggle={togglePick}
          onMoveFrames={moveFrames}
          onCopyFrames={copyFramesInPlace}
          layoutRef={layoutRef}
          selection={sel}
          tool={tool}
          showGrid={showGrid}
          showRulers={rulers}
          showPoints={showPoints}
          tools={tools}
          hint={hint}
          onSelect={emptyBoard ? (next) => select(next.frame && !next.ids.length ? EMPTY_SELECTION : next) : select}
          onAddArtboard={(at) => addArtboard(at)}
          onFitFrame={fitFrame}
          emptyBoard={emptyBoard}
          nextBoardName={nextIconName(emptyBoard ? [] : layerFrames.map((f) => f.name))}
          onBeginEdit={beginEdit}
          onLive={live}
          onPenClick={penClick}
          onPenBend={penBendAt}
          onTextClick={textClick}
          onFreehand={freehand}
          onCurveClick={curveClick}
          typing={typing}
          reference={reference}
          onPickReference={pickPicture}
          referenceSelected={pictureOn}
          outlineView={outlineView}
          pixelPreview={pixelPreview}
          penFrom={penFrom}
          fitSignal={fitSignal}
          onGuides={(g) => commit(setRootAttr(sourceRef.current, GUIDES_ATTR, guidesValue(g)), 'guides')}
          modes={<ModeSwitch kind={kind} mode={mode} onKind={file ? changeKind : undefined} onMode={setMode} />}
          pixelSnap={kind === 'icon'}
          vectorTool={vectorOn ? vector : null}
          onEnterVector={enterVector}
          onMakeComponent={createComponent}
          showKeylines={keylines}
          splitGuide={splitGuide}
          vectorBar={
            vectorOn && vector ? (
              <VectorBar
                tool={vector}
                onTool={setVector}
                onPixelFit={fitPixels}
                onSimplify={() => void simplify()}
                keylines={keylines}
                onKeylines={() => setKeylines((v) => !v)}
                onDone={() => setVector(null)}
              />
            ) : null
          }
          onDrawn={(ids) => {
            // The Arrow tool (⇧L), like Figma's: a line with an arrowhead at its end.
            if (arrowNext.current && ids.length) {
              // Part of the same step as the line (one undo removes the arrow).
              const out = addArrowheads(sourceRef.current, ids, 'end', 'triangle');
              // Named an arrow in Layers (Arrow 1), like Figma, not the line it started as.
              if (out.source !== sourceRef.current) live(setAttrsOn(out.source, ids, { 'data-mvs-shape': 'arrow', 'data-name': null }));
            }
            select({ ids, point: null });
            chooseTool('select');
          }}
          zoomSlot={zoomSlot}
        />

        <EditPanel
          onLayoutToAll={
            frames.filter((f) => !f.free).length > 1 || pages.some((p) => p.id !== pageId && p.frames.some((f) => !f.free)) ? layoutToAll : undefined
          }
          doc={doc}
          selection={sel}
          apply={(fn, key) => commit(fn(sourceRef.current), key ?? null)}
          onCopy={copy}
          onDuplicate={duplicate}
          onDelete={remove}
          onConvert={toPath}
          logo={logoTools}
          picture={pictureTools}
          images={imageTools}
          sourceView={sourceView}
          codeView={codeView}
          assetsView={assetsView}
          layerExport={layerExport}
          scaleBy={scaleOn ? scaleSelection : null}
          styles={styleTools}
          variables={varTools}
          component={
            selComp
              ? {
                  kind: isInstance ? 'instance' : 'main',
                  name: attr(selComp, 'data-name') ?? 'Component',
                  mainMissing,
                  components: fileComponents.map((c) => ({ key: c.key, name: c.name, where: c.frameName, current: c.key === compKey })),
                  onGoToMain: goToMain,
                  onReset: resetInstanceSel,
                  onSwap: swapInstanceSel,
                  onDetach: detachInstance,
                  onCreateInstance: createInstance,
                  onRestore: restoreMainSel,
                }
              : null
          }
          componentList={fileComponents.map((c) => ({ key: c.key, name: c.name, where: c.frameName }))}
          onInsertComponent={insertInstance}
          variants={(() => {
            const base = variantBase(name);
            const set = allFrames.filter((f) => variantBase(f.name) === base && (f.name.includes(' / ') || f.id === activeId));
            return {
              base,
              items: set.map((f) => ({ id: f.id, size: Math.round(iconSize(f.source).w), active: f.id === activeId })).sort((a, b) => a.size - b.size),
              onAdd: addVariant,
              onOpen: activateFrame,
            };
          })()}
          artboards={
            tool === 'artboard' ? (
              <ArtboardPresets kind={kind} onPick={(p) => addArtboard(null, { w: p.w, h: p.h, name: p.name })} />
            ) : pictureOn && reference && kind === 'logo' ? (
              <PictureSection tools={pictureTools!} />
            ) : emptyBoard || canvasOnly || (tool === 'select' && !sel.ids.length && !sel.point && !sel.frame) ? (
              <CanvasPanel bg={pageBg} onBg={setPageBg} styles={styleTools} variables={varTools} />
            ) : undefined
          }
          mode={mode}
          place={
            !picked.length
              ? {
                  x: activeFrame.x,
                  y: activeFrame.y,
                  onPlace: (x: number, y: number) => layoutIcons([{ id: activeFrame.id, x: Math.round(x), y: Math.round(y) }]),
                }
              : null
          }
          icons={
            pickedBoxes.length > 1
              ? {
                  count: pickedBoxes.length,
                  box: framesBounds(pickedBoxes)!,
                  onAlign: (how) => layoutIcons(alignFrames(pickedBoxes, how)),
                  onDistribute: (axis) => layoutIcons(distributeFrames(pickedBoxes, axis)),
                  onTidy: () => layoutIcons(tidyFrames(pickedBoxes)),
                  onPlace: (x, y) => layoutIcons(placeFrames(pickedBoxes, x, y)),
                  size: {
                    w: pickedBoxes[0].w,
                    h: pickedBoxes[0].h,
                    mixedW: pickedBoxes.some((b) => b.w !== pickedBoxes[0].w),
                    mixedH: pickedBoxes.some((b) => b.h !== pickedBoxes[0].h),
                  },
                  onResize: (w, h) => resizeFrames(picked, w, h),
                }
              : null
          }
        />
      </div>

      <ContextMenu at={contextAt} items={contextItems} onClose={closeContext} onlyActive={hasSel} />
      <ContextMenu at={pageMenu?.at ?? null} items={pageMenuItems} onClose={closePageMenu} />

      {varsOpen && (
        <VariablesManager
          model={variables}
          onChange={(next, key) => setVariables(next, key ?? null)}
          onClose={() => setVarsOpen(false)}
          uses={varUses}
          onSelectUses={selectUses}
          onCopy={copy}
        />
      )}
      {toast && (
        <div className="mvs-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

/** A small line icon for the app menu's quick links. */
function MenuGlyph({ d, children }: { d: string; children?: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
      {children}
    </svg>
  );
}

/** A default name the studio gave (icon-3, untitled, untitled-copy-2…), as opposed to one the user typed. */
function isAutoName(name: string): boolean {
  return /^(icon|untitled|motvin-icon)(-copy)*(-\d+)?$/i.test(name) || /^icon \d+$/i.test(name);
}

/** The next free numbered name, like Figma's Frame N: one past the highest "Icon N" in the file. */
function nextIconName(names: string[]): string {
  const top = Math.max(0, ...names.map((n) => Number(/^icon[ -](\d+)$/i.exec(n)?.[1] ?? 0)));
  return `Icon ${top + 1}`;
}

/** Figma's align keys (with ⌥), by key position so they work on any keyboard layout. */
const ALIGN_KEYS: Record<string, 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'> = {
  KeyA: 'left',
  KeyH: 'hcenter',
  KeyD: 'right',
  KeyW: 'top',
  KeyV: 'vcenter',
  KeyS: 'bottom',
};

/** The coloured code, worked out only while the Code view is open (not on every edit while it's hidden). */
function CodeBlock({ text, plain }: { text: string; plain: boolean }) {
  const coloured = useMemo(() => (plain ? text : highlight(text)), [text, plain]);
  return <pre className="mvs-code-block mvs-mono">{coloured}</pre>;
}
