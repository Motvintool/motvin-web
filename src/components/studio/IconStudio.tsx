'use client';

import { constructionCircle } from '@/lib/studio/construct';
import { GRID_STYLE_ATTR, LAYOUT_ATTR, layoutValue, parseLayout, scaleLayout, withLayout, type LayoutGrid } from '@/lib/studio/layoutGrid';
import { THEME_OPTIONS, iconInk, useStudioTheme } from '@/lib/studio/theme';
import { useRouter } from 'next/navigation';
import { useCallback, useDeferredValue, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAuthModal } from '@/components/shared/AuthModal';
import { useOwner } from '@/components/studio-home/common';
import {
  asVersion,
  getFile,
  onFilesChange,
  onFilesSynced,
  blankIcon,
  createFile,
  createProject,
  listProjects,
  readSettings,
  writeSettings,
  vectorLineWidth,
  updateFile,
  type StudioFrame,
  type GridStyle,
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
  shapesByMarkup,
  outermost,
  fitArtboard,
  addShape,
  setSelectionBox,
  growFree,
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
import {
  cutPoints,
  DIVIDER_NAME,
  isDivider,
  makeSymbols,
  packNodes,
  rotateBy,
  smoothJoin,
  stepFrame,
  stepPage,
  swapForPicture,
  unlockAll,
} from '@/lib/studio/commands';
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
  moveFxLinks,
  variableUses,
  boundVariable,
  detachVariable,
  emptyVariables,
  modesOf,
  refreshVariables,
  setArtboardMode,
  unlinkChanged,
  type Variables,
  TEXT_PROPS,
  VAR_ATTR,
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
  letterStylePaint,
  relinkColour,
  restyleLetters,
  restyleGradient,
  STYLE_ATTR,
  textStyleOf,
  unlinkChangedStyles,
  type Paint,
} from '@/lib/studio/styles';
import { relinkLetters } from '@/lib/studio/letterColours';
import { coloursIn } from '@/lib/studio/colour';
import { ContrastBack, PageColours } from './ColourPicker';
import { asFill, bringPaint, letterPaintEdit } from '@/lib/studio/letterPaint';
import { asLetterColour, splitColour } from '@/lib/studio/letterColours';
import { behind, OtherTiles, VideoFrame } from './FillCard';
import { refreshPatterns, tileCopy } from '@/lib/studio/madeFill';
import { onFontReady } from '@/lib/studio/fontNames';
import type { AnyStyle, StyleKind, StyleTools } from './StylesUI';
import { pasteAsInstances, rekeyMains, resetInstance, restoreMain, swapInstance, mastersIn, mastersOf, type Masters } from '@/lib/studio/symbols';
import { deleteOrHide, detachSymbol, duplicateOrInstance, mainOf, makeSymbol, placeInstance, refreshSymbols, symbolOf } from '@/lib/studio/symbols';
import { GUIDES_ATTR, guidesValue } from '@/lib/studio/guides';
import { blendSteps, fillOf, halftone, offsetRings, sunburst } from '@/lib/studio/effects';
import { addArrowheads, setStrokeSide, blendOf, brushAlong, meshFill, patternFill, recolour, setBlend, type BlendMode } from '@/lib/studio/paint';
import {
  FX_ATTR,
  LIVE_ATTR,
  addLive,
  expandLive,
  liveGroupOf,
  refreshLive,
  removeLive,
  maskByBottom,
  maskPicked,
  maskGroupOf,
  withoutMasks,
  setLiveAt,
  moveLive,
  type LiveEffect,
  repeatGrid,
  allSame,
  parseLive,
  selectSame,
  type SameBy,
  skewShapes,
  transformEach,
  warpShapes,
  MASKER_ATTR,
  setMask,
  effectPx,
} from '@/lib/studio/warp';
import { imageAngle, shapeHandles, shapeToPathData } from '@/lib/studio/shapes';
import { alignPoints, continueFrom, joinEnds, openEnds } from '@/lib/studio/points';
import { fadeTo } from '@/lib/studio/pageFade';
import { hidePictures, showPictures } from '@/lib/studio/pictureKeys';
import { SIDE_ATTR, strokeReach } from '@/lib/studio/strokeSide';
import { CODE_FORMATS, codeFor, componentName, exportSvg, fileHref, slugName, studioHref, type CodeFormat } from '@/lib/studio/share';
import { effectReach, isSlice } from '@/lib/studio/share';
import { turnedBounds } from '@/lib/studio/setLook';
import { canvasSvg, onlySlices, setArea } from '@/lib/studio/canvasView';
import {
  joinBrushes,
  joinStyles,
  joinVariables,
  libraryMasters,
  localOnly,
  localVariables,
  makeLibrary,
  type FileStyles,
  type Library,
  type OwnBrush,
} from '@/lib/studio/libraries';
import { lineOf, type BlurLine } from '@/lib/studio/backdrop';
import { followEdit, sameIn, type Match } from '@/lib/studio/matching';
import { BRUSH_ATTR } from '@/lib/studio/strokeStyle';
import {
  nameOf,
  appendToRootEdit,
  insertAfterEdit,
  applyEdits,
  attr,
  escapeAttr,
  inherited,
  setAttrEdit,
  isLocked,
  NAME_ATTR,
  nameLayers,
  ownNames,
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
  type SetTools,
  Section,
} from './EditPanel';
import type { GridStyleTools } from './LayoutGridPanel';
import { gradientHandles, gradientOf, mirrorCopy, repeatAround, setGradient, withHandles, type Gradient, type GradientStop } from '@/lib/studio/logo';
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
  strokeBox,
  strokeWithImage,
  syncFillBoxes,
  upgradeImageLayers,
} from '@/lib/studio/imageFill';

/** `layer`: a picture in the shape's fill stack, by its place there (null: the shape's own fill). */
type CropBase = { id: number; layer: number | null; prop: 'fill' | 'stroke'; box: [number, number, number, number]; picture: [number, number, number, number] };
/** The shape being cropped and the node holding the picture (itself, or a layer of its fill stack). */
type PaintProp = 'fill' | 'stroke';
function cropNodes(d: SvgDoc, id: number, layer: number | null, prop: PaintProp = 'fill'): { shape: SvgNode; pic: SvgNode } | null {
  const shape = d.nodes[id];
  if (!shape) return null;
  if (layer === null) return { shape, pic: shape };
  const l = fillLayers(d, shape, prop)?.[layer];
  return l ? { shape, pic: d.nodes[l.id] } : null;
}
/** Where a cropped picture's shape and whole picture are now: what the next crop drag starts from. */
/** The box a cropped picture shows through: the shape's, or its stroke's. */
const cropBox = (d: SvgDoc, shape: SvgNode, prop: PaintProp) => (prop === 'stroke' ? strokeBox(d, shape) : fillBox(shape));
function cropBase(source: string, id: number, layer: number | null = null, prop: PaintProp = 'fill'): CropBase | null {
  const d = parseSvg(source);
  const t = cropNodes(d, id, layer, prop);
  const f = t ? imageFillOf(d, t.pic) : null;
  const box = t ? cropBox(d, t.shape, prop) : null;
  return f && box ? { id, layer, prop, box, picture: picturePlacement(f, box) } : null;
}
import { roundTraced, traceImage, traceSize, type TraceOptions } from '@/lib/studio/trace';
import { hasSvgText, textToLayers } from '@/lib/studio/svgText';
import {
  addText,
  circlePath,
  DEFAULT_TEXT,
  lettersStyle,
  listAt,
  listKey,
  fontProblem,
  loadFont,
  MissingFontError,
  textFontNow,
  loadTextFonts,
  outlineText,
  retext,
  oneColour,
  RUN_KEYS,
  setListAt,
  setFontOwner,
  setText,
  styleLetters,
  TEXT_ATTR,
  textArea,
  textLayerName,
  textTurn,
  textOf,
  type LogoText,
  type RunStyle,
  textFrame,
  wrapTextTo,
} from '@/lib/studio/text';
import { FileTooBigError, StorageFullError } from '@/lib/studio/browserStore';
import { downloadMot } from '@/lib/studio/mot';
import { useOnline } from '@/lib/studio/online';
import { textKey, turnFont, type TextKey } from '@/lib/studio/textKeys';
import type { TypingState } from './TextTyping';
import { MissingFonts, useMissingFonts } from './MissingFonts';
import { countUsing, loadSwaps, replaceFonts, type FontSwaps } from '@/lib/studio/replaceFonts';
import { AssetsPanel, LayerExport } from './AssetsPanel';
import { refreshEnds } from '@/lib/studio/ends';
import { keepRatio } from '@/lib/studio/ratio';
import { scaleLooks } from '@/lib/studio/scaleTool';
import { fxOpen, layerPicking, paintOpen, paintOpenServer, subscribePaintOpen } from './paintEditing';
import { PlaceImage } from './PlaceImage';
import { masksAsLayers } from '@/lib/studio/masks';
import { isPastableSvg, pasteShapes, shapesToSvg } from '@/lib/studio/clipboard';
import { booleanShapes, brushArt, loadPaper, offsetPath, outlineStroke, ringsOf, type BooleanOp } from '@/lib/studio/boolean';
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
  tidyNodes,
  renameCopies,
  selectionBounds,
  reorderNodes,
  markCutSpot,
  parentLayer,
  selectedLayer,
  pickedLayers,
  siblingLayer,
  setLocked,
  splitPreview,
  ungroupNodes,
  shapesWithin,
  wholeGroupShapes,
  type LayerOrder,
} from '@/lib/studio/edit';
import type { QuickTools } from './QuickActions';
import { AppMenu, ContextMenu, ToolIcon, type Menu, type MenuItem } from './MenuBar';
import { ArtboardPresets } from './ArtboardPresets';
import { CopyButton } from './CopyButton';
import { LayersPanel, layerNames } from './LayersPanel';
import { BatchRename } from './BatchRename';
import { FindText } from './FindText';
import { describe, drawnOf, newComponentKey, pushToMain, SYMBOL_ATTR } from '@/lib/studio/symbols';
import { EXPOSE_ATTR, LINK_ATTR, ORDER_ATTR, PREFER_ATTR, SET_ATTR, SET_LOOK } from '@/lib/studio/variantNotes';
import {
  addToSlot,
  canSlot,
  changesOn,
  emptySlot,
  makeSlot,
  ownSlots,
  renameSlot,
  resetChanges,
  RESET_LABEL,
  resetSlot,
  slotsOf,
} from '@/lib/studio/instanceEdits';
import { ComponentPicker, ComponentsList, thumbOf } from './ComponentPicker';
import { setLayerHover } from './layerHover';
import { reflowSet } from '@/lib/studio/setSpacing';
import { respaceShifts, spacingOf, type Spacing } from '@/lib/studio/spacing';
import {
  boxOffset,
  copySet,
  freshSets,
  growBox,
  instanceAt,
  instanceToVariant,
  keepBoxes,
  moveBoxHome,
  shiftVariants,
  keepTurn,
  middle,
  placeNew,
  turnPoint,
  turnSet,
  rehome,
  followNames,
  setAt,
  setPlaces,
  setSetBox,
  variantCopy,
  wholeMains,
  masterKeyOf,
  asInstances,
  type Rect,
} from '@/lib/studio/setBox';
import {
  addProperty,
  addVariant as addComponentVariant,
  clashes,
  combine as combineVariants,
  exposable,
  freeName,
  inOrder,
  layerProps,
  lookSet,
  makeProp,
  nestedOf,
  noteMain,
  orderProperties,
  orderValues,
  propKindsFor,
  removeProperty,
  renameProp,
  renameProperty,
  renameSet,
  setShown,
  setsOf,
  renameValue,
  renameVariant,
  setSwap,
  setVariantValue,
  valuesFromNames,
  variantFor,
} from '@/lib/studio/variants';
import { replaceIn, type FindRules, type FoundText } from '@/lib/studio/findText';
import { refreshSides } from '@/lib/studio/sides';
import { SIDE_WIDTHS_ATTR } from '@/lib/studio/sideWidths';
import { ShortcutsPanel } from './ShortcutsPanel';
import { LibrariesPanel, LibrariesSection, useLibraryNews } from './LibrariesPanel';
import { MemoryWarning } from './MemoryWarning';
import { PerformancePanel } from './PerformancePanel';
import { VersionHistory } from './VersionHistory';
import { syncNow } from '@/lib/studio/driveSync';
import { keyWithDown, nameInKey, renamedKey, saveKey } from '@/lib/studio/saveKey';
import { bringPages, wholeFile } from '@/lib/studio/fileDown';
import { opened } from '@/lib/studio/opened';
import { noteOpenPage } from '@/lib/studio/openPage';
import { usePageTitle } from '@/lib/studio/pageTitle';
import { BEFORE_RESTORE, saveVersion, saveVersionIfNew, type FileVersion } from '@/lib/studio/versions';
import { PanelResizer, useSavedPanelWidths } from './PanelResizer';
import { highlight, SourceEditor, type Mark } from './SourceEditor';
import { DRAW_TOOLS, EMPTY_SELECTION, FRAME_SELECTION, snapStep, type Selection, type Tool } from './StudioCanvas';
import type { DrawKind as ShapeKind } from '@/lib/studio/edit';
import { TitlePopover } from './TitlePopover';
import { layerAt, Viewport, type ToolItem } from './Viewport';

/**
 * Motvin Icons Studio: open, edit and manage one icon.
 *
 * The SVG source string is the whole state of the icon. The canvas, the Source
 * tab, colours and code all read from it, every action writes a new string,
 * and undo is a stack of strings.
 */

/** What Copy properties carries: fill, line and their settings (opacity is added on its own). */
const LOOK_ATTRS = [
  'fill',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  SIDE_ATTR,
  SIDE_WIDTHS_ATTR,
];

const noPicking = (): ReturnType<typeof layerPicking> => null;

/** Whether letters outside the picked ones have this paint too. */
function sharesPaint(node: SvgNode, paint: string, range: { from: number; to: number } | null): boolean {
  const own = splitColour(paint).hex;
  return !!range && (textOf(node)?.runs ?? []).some((r) => r.color && splitColour(r.color).hex === own && (r.from < range.from || r.to > range.to));
}

/** A new empty icon at the size and stroke chosen in Settings (read when it is made, not during render). */
/** The shape at a screen point on the canvas, when the graphics card draws it (its shapes aren't page elements then). */
/** Every shape at a point on the screen, the top one first. */
const canvasShapesAt = (x: number, y: number): number[] =>
  (document.querySelector('svg.mvs-canvas') as (SVGSVGElement & { mvsShapesAt?: (x: number, y: number) => number[] }) | null)?.mvsShapesAt?.(x, y) ?? [];

const clock = () => Date.now();
const canvasShapeAt = (x: number, y: number): number | null =>
  (document.querySelector('svg.mvs-canvas') as (SVGSVGElement & { mvsShapeAt?: (x: number, y: number) => number | null }) | null)?.mvsShapeAt?.(x, y) ?? null;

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
/** The layer effects that, asked for the whole artboard, go on one group of everything (see `run`). */
const WHOLE_FX = new Set(['live-soft', 'live-inner', 'live-blur', 'live-backdrop', 'live-glass', 'live-glow', 'live-grain', 'live-texture']);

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
  thumbId?: string | null;
  gridStyles?: GridStyle[];
  brushes?: OwnBrush[];
  /** The libraries this file uses. */
  libraries?: Library[];
  /** A placed picture to draw or trace over. */
  reference?: Reference | null;
  /** Figma's pages (missing on one-page files) and the one open. */
  pages?: StudioPage[];
  pageId?: string;
  /** Said once as it opens. */
  hello?: string;
};

/** One undo step: the whole file as it was (every icon, its name and place) and which icon was open. Like Figma, one
 * history covers the file: drawing, adding, deleting, moving and renaming icons all undo in order. */
/** One undo step: the file, the open icon, and what was picked then (undo brings the picking back too, like Figma). */
/** The file's styles; a change to them is an undo step, like Figma's. */
type Snapshot = {
  frames: StudioFrame[];
  activeId: string;
  selection?: Selection;
  picked?: string[];
  variables?: Variables;
  styles?: FileStyles;
  brushes?: OwnBrush[];
  libs?: Library[];
  pages?: StudioPage[];
  pageId?: string;
  owed?: Owed[];
};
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
/** Redraws the layers linked to a colour or effect style as it changes from `old` to `style`. */
function restyler(kind: 'colour' | 'effect', old: AnyStyle, style: AnyStyle): (src: string) => string {
  if (kind === 'effect') return (src) => restyleEffects(src, style as EffectStyle);
  const [was, now] = [old as ColourStyle, style as ColourStyle];
  const redraw = (src: string) =>
    now.picture
      ? restylePicture(src, now)
      : now.gradient && was.gradient
        ? restyleGradient(src, now)
        : now.gradient || was.gradient || !now.fills !== !was.fills
          ? relinkColour(src, now)
          : restyleColour(src, now, was.color, was.fills);
  return (src) => restyleLetters(redraw(src), now);
}
/** The same for a text style, once the fonts its texts in these artboards need are loaded. */
async function textRestyler(style: TextStyle, frames: { source: string }[]): Promise<(src: string) => string> {
  // Letters styled on their own keep it; the rest of each linked text follows.
  const restyled = (t: LogoText) => ({ ...withTextStyle(t, style), runs: t.runs });
  const linked = frames.flatMap((f) => {
    const d = parseSvg(f.source);
    return textsWithStyle(d, style.id).flatMap((id) => textOf(d.nodes[id]) ?? []);
  });
  // (A text with a letter whose font isn't on this computer stays as it is.)
  const [font] = await Promise.all([loadFont(style.font), ...linked.map((t) => loadTextFonts(restyled(t)).catch(() => null))]);
  return (src) => {
    let out = src;
    for (const id of textsWithStyle(parseSvg(src), style.id).reverse()) {
      const t = textOf(parseSvg(out).nodes[id]);
      if (t && textFontNow(restyled(t))) out = setText(out, id, font, restyled(t));
    }
    return out;
  };
}
const freshHistory = () => ({ past: [] as Snapshot[], future: [] as Snapshot[], lastKey: null as string | null, lastAt: 0 });
const newFrameId = () => `icon-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** A change to every artboard of the file, still owed to pages that are only in Drive so far. */
type Owed = (f: StudioFrame) => StudioFrame;
/** A page with its artboards, if they came down from Drive since (with what was done to every artboard meanwhile). */
function withDown(p: StudioPage, down: Map<string, StudioFrame[]>, owed: Owed[] = []): StudioPage {
  const frames = p.away && down.get(p.id);
  if (!frames) return p;
  const { away: _away, ...rest } = p;
  void _away;
  return { ...rest, frames: owed.length ? frames.map((f) => owed.reduce((x, fn) => fn(x), f)) : frames };
}
/** Where the canvas is on screen (for the middle of the view). */
const boxRefOfViewport = () => (typeof document === 'undefined' ? null : (document.querySelector('.mvs-viewport')?.getBoundingClientRect() ?? null));
const newPageId = () => `page-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** A one-page file's page, as Figma names it. */
const firstPage = (): StudioPage => ({ id: 'page-1', name: 'Page 1', frames: [] });

type SaveState = 'saved' | 'saving' | 'error';

/** A loose text with no words in it (typing was cut short): nothing to see, so it isn't kept. */
function isLeftText(f: StudioFrame): boolean {
  if (!f.free) return false;
  const { shapes } = parseSvg(f.source);
  return shapes.length === 1 && textOf(shapes[0])?.text.trim() === '';
}

/** The text under a point of the canvas in a free layer, if there is one. */
function freeTextAt(f: StudioFrame, at: Point): number | null {
  const doc = parseSvg(f.source);
  const [vx, vy, vw] = viewBoxOf(doc);
  const k = iconSize(f.source).w / vw;
  const [x, y] = [vx + (at[0] - f.x) / k, vy + (at[1] - f.y) / k];
  const hit = doc.shapes.findLast((n) => {
    const b = attr(n, 'transform') || textTurn(n) ? selectionBounds(doc, [n.id]) : textArea(n);
    return textOf(n) && b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
  });
  return hit?.id ?? null;
}

/** The picked layers' names, to tell whether the last copies are still what's picked. */
const layerKey = (doc: SvgDoc, ids: number[]) =>
  pickedLayers(doc, ids)
    .map((n) => attr(n, NAME_ATTR) ?? '')
    .join('\n');

/** Copies layers of one artboard (or free layer) into another, landing exactly where they are on the canvas. */
function carryLayers(from: StudioFrame, ids: number[], target: StudioFrame): { source: string; select?: number[] } | null {
  const docA = parseSvg(from.source);
  const vbA = viewBoxOf(docA);
  const kA = iconSize(from.source).w / vbA[2];
  const box = selectionBounds(docA, ids);
  if (!box) return null;
  const vbB = viewBoxOf(parseSvg(target.source));
  const kB = iconSize(target.source).w / vbB[2];
  // Where the layers sit in the target's units: through canvas pixels.
  const toB = (x: number, y: number): Point => [(from.x + (x - vbA[0]) * kA - target.x) / kB + vbB[0], (from.y + (y - vbA[1]) * kA - target.y) / kB + vbB[1]];
  const [x1, y1] = toB(box[0], box[1]);
  const [x2, y2] = toB(box[2], box[3]);
  const placed = setSelectionBox(from.source, ids, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
  const clip = shapesToSvg(placed, ids)?.replace(/viewBox="[^"]*"/, `viewBox="${vbB.join(' ')}"`);
  return clip ? pasteShapes(target.source, clip) : null;
}

/**
 * A free layer that holds several layers, as one free layer each (in the same places and order), with which of them
 * are picked. Null when it holds just one.
 */
function splitFree(f: StudioFrame, ids: number[]): { frames: StudioFrame[]; picked: { frame: StudioFrame; ids: number[] }[] } | null {
  const doc = parseSvg(f.source);
  const layers = (doc.root?.children ?? [])
    .map((c) => doc.nodes[c])
    .filter((n) => attr(n, 'data-mvs-made') === undefined && (SHAPE_TAGS.has(n.tag) || (n.tag !== 'defs' && shapesWithin(doc, n).length > 0)));
  if (layers.length < 2) return null;
  const size = iconSize(f.source);
  const frames: StudioFrame[] = [];
  const picked: { frame: StudioFrame; ids: number[] }[] = [];
  for (const [i, n] of layers.entries()) {
    const mine = SHAPE_TAGS.has(n.tag) ? [n.id] : shapesWithin(doc, n);
    const blank = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}" viewBox="${f.x} ${f.y} ${size.w} ${size.h}" overflow="visible"></svg>`;
    const out = carryLayers(f, mine, { ...f, source: blank });
    if (!out?.select || out.select.length !== mine.length) return null;
    const source = nameLayers(out.source);
    const fit = hugFree(source);
    const frame = { ...f, id: i === 0 ? f.id : newFrameId(), source: fit?.source ?? source, x: f.x + (fit?.dx ?? 0), y: f.y + (fit?.dy ?? 0) };
    frames.push(frame);
    const on = out.select.filter((_, k) => ids.includes(mine[k]));
    if (on.length) picked.push({ frame, ids: on });
  }
  return { frames, picked };
}

/** A free layer with its box around its drawing: the open one's waits for the pointer to come up (see hugNow). */
function hugged(f: StudioFrame): StudioFrame {
  const fit = f.free ? hugFree(f.source) : null;
  return fit ? { ...f, source: fit.source, x: f.x + fit.dx, y: f.y + fit.dy } : f;
}

/** The type settings' variable links (a text style takes their place). */
const TYPE_LINKS = Object.keys(TEXT_PROPS)
  .filter((k) => k !== 'text-content')
  .map((k) => `data-mvs-${k}-var`);

/** The canvas's own colour as shown, when the page has none. */
const stageColour = () =>
  typeof document === 'undefined'
    ? '#ffffff'
    : (asLetterColour(getComputedStyle(document.querySelector('.mvs-stage') ?? document.body).backgroundColor)?.slice(0, 7) ?? '#ffffff');

const slotsKept = new WeakMap<StudioFrame, boolean>();
/** Whether an artboard has slots, looked for once (this is asked at every step of a drag). */
function hasSlot(f: StudioFrame): boolean {
  let has = slotsKept.get(f);
  if (has === undefined) slotsKept.set(f, (has = f.source.includes('data-mvs-slot')));
  return has;
}
/** The instance's slot a dragged layer would go into: components' own main layers and parts of instances don't. */
function slotFor(list: StudioFrame[], from: StudioFrame, layers: number[] | null, at: [number, number]): [number, number, number, number] | null {
  if (!list.some(hasSlot)) return null;
  const d = parseSvg(from.source);
  if (!layers) return from.free && !from.source.includes('data-mvs-symbol') ? (instanceAt(list, at, [from.id])?.page ?? null) : null;
  if (from.free && layers.length === d.shapes.length) return from.source.includes('data-mvs-symbol') ? null : (instanceAt(list, at, [from.id])?.page ?? null);
  if (from.free || wholeMains(from.source, layers).size || d.nodes.some((n) => attr(n, 'data-mvs-instance') !== undefined && partOf(d, n, layers))) return null;
  // (Without what's dragged: an instance is never over itself.)
  if (!instanceAt(list, at)?.page) return null;
  const rest = list.map((f) => (f.id === from.id ? { ...f, source: deleteNodes(f.source, layers) } : f));
  return instanceAt(rest, at)?.page ?? null;
}
/** Only some of an instance's own shapes. */
const partOf = (d: ReturnType<typeof parseSvg>, n: ReturnType<typeof parseSvg>['nodes'][number], layers: number[]) => {
  const own = shapesWithin(d, n);
  return own.some((id) => layers.includes(id)) && !own.every((id) => layers.includes(id));
};

export function IconStudio({ file, onNewer }: { file: StudioFileRef; /** Another computer's newer drawing came in: open that. */ onNewer?: () => void }) {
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
    return nameLayers(file.frames?.[0]?.source ?? file.source);
  });
  const [name, setName] = useState(() => {
    if (file.frames?.[0]?.name) return file.frames[0].name;
    const named = slugName(file.name || 'motvin-icon');
    // A new, unnamed file's first icon is Icon 1, like Figma's Frame 1.
    return named === 'untitled' ? 'Icon 1' : named;
  });
  // Like Figma frames: one file holds several icons side by side. The one being edited lives in
  // `source`/`name` (with its own undo history); the others wait in `frames` until you pick them.
  const [fileName, setFileName] = useState(() => file.name ?? '');
  // The browser tab follows the file's name as you rename it (the page title only knew the name it opened with).
  usePageTitle(`${fileName.trim() || 'Untitled'} · Motvin Studio`);
  const [projectId, setProjectId] = useState(() => file.projectId ?? null);

  // Icon or logo: the same canvas with its own tools, artboard size and new-shape look. Snapping is one setting for both.
  const [kind, setKind] = useState<StudioTool>(() => file.tool ?? 'icon');
  const [swatches, setSwatches] = useState<string[]>(() => file.swatches ?? []);
  // Colour styles start from a file's old saved colours (named by their hex) until it has its own.
  const [libs, setLibs] = useState<Library[]>(() => file.libraries ?? []);
  const libsRef = useRef(libs);
  const [brushes, setBrushesState] = useState<OwnBrush[]>(() => joinBrushes(file.brushes ?? [], file.libraries ?? []));
  const brushesRef = useRef(brushes);
  const [styles, setStylesState] = useState<FileStyles>(() =>
    joinStyles(
      {
        colour: file.colourStyles ?? (file.swatches ?? []).map((c) => ({ id: newStyleId(), name: c.toUpperCase(), color: c })),
        text: file.textStyles ?? [],
        effect: file.effectStyles ?? [],
      },
      file.libraries ?? [],
    ),
  );
  const stylesRef = useRef(styles);
  // Colour variables (Figma's): kept with the file, and part of undo like any edit.
  const [variables, setVariablesState] = useState<Variables>(() => joinVariables(file.variables ?? emptyVariables(), file.libraries ?? []));
  const varsRef = useRef(variables);
  const [varsOpen, setVarsOpen] = useState(false);
  const [libsOpen, setLibsOpen] = useState(false);
  /** A placed picture to draw or trace over (never in the SVG). */
  const [reference, setReferenceState] = useState<Reference | null>(() => file.reference ?? null);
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
  const [frames, setFrames] = useState<StudioFrame[]>(() =>
    file.frames?.length
      ? file.frames.filter((f, i) => i === 0 || !isLeftText(f)).map((f, i) => (i === 0 ? f : hugged(f)))
      : [{ id: newFrameId(), name, source, x: 0, y: 0 }],
  );
  const [activeId, setActiveId] = useState(() => frames[0].id);
  // Figma's pages: the open one's artboards are `frames`; the others keep theirs in `pages`.
  const [pages, setPagesState] = useState<StudioPage[]>(() => (file.pages?.length ? file.pages : [firstPage()]));
  const [pageId, setPageIdState] = useState(() => (file.pageId && pages.some((p) => p.id === file.pageId) ? file.pageId : pages[0].id));
  const pagesRef = useRef(pages);
  const pageRef = useRef(pageId);
  // (A refresh stays on the page you're on.)
  useEffect(() => noteOpenPage(file.id, pageId), [file, pageId]);
  // Pages that are only in Google Drive so far (`away`, on a computer that never opened them): each comes down when
  // it's opened, like Figma's, and the rest once something is changed. What a change does to every artboard waits here
  // for them; `cameDown` keeps each as it came, for an undo to a moment before it did.
  const owedRef = useRef<Owed[]>([]);
  const cameDown = useRef(new Map<string, StudioFrame[]>());
  useState(() => setFontOwner(file.owner)); // (whose own fonts the lists show; before they're read)
  const online = useOnline();
  const [saveState, setSaveState] = useState<SaveState>('saved');
  /** Why it can't be saved, when there's something to do about it: the computer is full, or the file too big. */
  const [full, setFull] = useState<StorageFullError | FileTooBigError | null>(null);
  const [again, setAgain] = useState(0);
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
  const selectMatchingRef = useRef<() => void>(() => {});
  /** Several icons picked at once (drag-box from empty canvas, or Shift-click), like selecting Figma frames. */
  const [picked, setPicked] = useState<string[]>([]);
  const pickedRef = useRef<string[]>([]);
  useEffect(() => {
    pickedRef.current = picked;
  }, [picked]);
  /** Picking a shape or one icon's frame ends a multi-icon pick. */
  /**
   * A component set picked as one (its row, its name or its box), like Figma's: its variants are picked, and `off` is
   * where its box starts from them, so the box goes along when they move.
   */
  const [setPick, setSetPick] = useState<{ key: string; home: string; off: [number, number]; size: [number, number] } | null>(null);
  /** The same, while it holds (nothing else is picked). */
  const setPickRef = useRef<typeof setPick>(null);
  const select = useCallback((next: Selection) => {
    setSetPick(null);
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
  /** Shapes made paths on entering point editing: the file right after, and the undo depth, to turn them back if untouched. */
  const lazyPath = useRef<{ after: string; depth: number } | null>(null);
  /** The pen was picked while editing points: Esc or Enter goes back to them. */
  const [penInVector, setPenInVector] = useState(false);
  /** A pick in Layers. A whole group picked there leaves point editing, like Figma (its shapes' points all opened at once). */
  const pickLayer = useCallback(
    (next: Selection) => {
      if (next.ids.length > 1) setVector(null);
      select(next);
    },
    [select],
  );
  const [keylines, setKeylines] = useState(false);
  const [rulers, setRulers] = useState(false);
  // Figma's Snap to pixel grid, kept for every file.
  const [pixelSnap, setPixelSnap] = useState(() => readSettings().pixelSnap);
  /** Figma's Preferences, kept in this browser. */
  const [prefs, setPrefs] = useState(() => readSettings());
  const togglePref = (key: 'keepTool' | 'showSizes' | 'hoverOutline' | 'smartQuotes' | 'invertZoom') =>
    setPrefs(writeSettings({ [key]: !readSettings()[key] }));
  /** Which artboard My files shows (Figma's Set as thumbnail); null is the first one. */
  const [thumbId, setThumbId] = useState<string | null>(() => file.thumbId ?? null);
  /** Saved sets of layout grids (Figma's layout guide styles). */
  const [gridStyles, setGridStyles] = useState<GridStyle[]>(() => file.gridStyles ?? []);
  const togglePixelSnap = useCallback(() => setPixelSnap(writeSettings({ pixelSnap: !readSettings().pixelSnap }).pixelSnap), []);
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
  const [showGrid, setShowGrid] = useState(file.showGrid ?? true);
  const [showPoints, setShowPoints] = useState(file.showPoints ?? true);
  const [fitSignal, setFitSignal] = useState(0);
  const [zoomSignal, setZoomSignal] = useState(0);
  const zoomToPick = useCallback(() => setZoomSignal((n) => n + 1), []);
  const [toast, setToast] = useState<string | null>(null);
  const [counts, setCounts] = useState({ past: 0, future: 0 });
  const history = useRef(freshHistory());
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  /** The canvas menu: where it opened, and the unopened top layers under it (for Select layer). */
  const [contextAt, setContextAt] = useState<{ x: number; y: number; below?: { id: string; ids: number[]; label: string }[] } | null>(null);
  /** Figma's ⌘\: the panels and toolbars hide, leaving only the canvas. */
  const [uiHidden, setUiHidden] = useState(false);
  /** Figma's collapsed panels (⇧⌘\): the side panels fold away and the top bar's ends float over the canvas. */
  const [panelsCollapsed, setPanelsCollapsed] = useState(false);
  const collapsePanels = useCallback(() => setPanelsCollapsed(true), []);
  /** Screen to canvas pixels, from the viewport (for Paste here). */
  const toCanvasRef = useRef<((clientX: number, clientY: number) => Point) | null>(null);
  /** Figma's Find (⌘F): straight to the box over the layers, its words picked. */
  const findLayer = useCallback(() => {
    setUiHidden(false);
    setPanelsCollapsed(false);
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.mvs-layer-search input')?.select());
  }, []);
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
  // The colour picker's "On this page".
  const onPage = useRef(allFrames);
  useEffect(() => {
    onPage.current = allFrames;
  }, [allFrames]);
  /** What else a pattern can repeat: the page's other artboards and free layers. */
  const otherTiles = useMemo(
    () => allFrames.filter((f) => f.id !== activeId).map((f) => ({ id: f.id, name: f.name, tile: () => tileCopy(f.name, exportSvg(parseSvg(f.source))) })),
    [allFrames, activeId],
  );
  const pageColours = useCallback(() => coloursIn(onPage.current.map((f) => f.source)), []);
  const layerFrames = useMemo(() => {
    // Each closed one's own SVG, for its layers in the list (the open one's come from `doc`).
    const list: { id: string; name: string; free?: boolean; source?: string }[] = frames.map((f) => ({
      id: f.id,
      name: f.id === activeId ? name : f.name,
      ...(f.free ? { free: true } : {}),
      ...(f.id === activeId ? {} : { source: f.source }),
    }));
    // Free layers come first (they're drawn above the artboards), the front one on top, like any layers.
    return [...list.filter((f) => f.free).reverse(), ...list.filter((f) => !f.free)];
  }, [frames, activeId, name]);
  // Several icons picked: their boxes, for the panel's align / distribute / tidy up (like Figma's frames).
  const layoutRef = useRef<((moves: FrameMove[]) => void) | null>(null);
  const settleRef = useRef<((ids: string[]) => void) | null>(null);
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
      if (!changed.length) return;
      layoutRef.current?.(changed);
      settleRef.current?.(changed.map((m) => m.id));
    },
    [pickedBoxes],
  );
  const activeFrame = allFrames.find((f) => f.id === activeId) ?? allFrames[0];
  const otherFrames = useMemo(() => {
    // Free layers sit above every artboard, and among themselves in the file's order (`front`: over the open one).
    const at = frames.findIndex((f) => f.id === activeId);
    const front = (f: StudioFrame, i: number) => !!f.free && (!frames[at]?.free || i > at);
    return frames.map((f, i) => ({ ...f, ...iconSize(f.source), front: front(f, i) })).filter((f) => f.id !== activeId);
  }, [frames, activeId]);

  const doc = useMemo(() => parseSvg(source), [source]);
  /** Where the page's component sets are. */
  const setSpots = useMemo(() => setPlaces(frames.map((f) => (f.id === activeId ? { ...f, source } : f))), [frames, activeId, source]);
  const emptyBoard = frames.length <= 1 && isEmptyBoard(source);
  // Only free layers on the canvas and none picked: the canvas's own panel, as on an empty canvas (no artboard to show).
  const canvasOnly = !!activeFrame.free && !picked.length && !selection.ids.length && !selection.point && frames.every((f) => f.free);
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
    return { ids, layer: selection.layer, point, points: points && points.length > 1 ? points : undefined, frame: ids.length === 0 && !!selection.frame };
  }, [selection, shapeIds, doc]);
  // The same selection stays the same object while the drawing changes under it (a drag), so panels that only
  // show the selection don't redraw on every move.
  const selKey = JSON.stringify(selNow);
  const sel: Selection = useMemo(() => JSON.parse(selKey) as Selection, [selKey]);

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((t) => (t === message ? null : t)), 1800);
  }, []);
  // Fonts the file uses that aren't on this computer, on any page or in its own text styles.
  const missing = useMissingFonts(
    useMemo(
      () => [
        ...frames.map((f) => (f.id === activeId ? { id: f.id, source } : f)),
        ...pages.filter((p) => p.id !== pageId).flatMap((p) => p.frames),
        {
          id: 'styles',
          source: styles.text
            .filter((s) => !s.lib)
            .map((s) => `font=${s.font}`)
            .join(';'),
        },
      ],
      [frames, activeId, source, pages, pageId, styles.text],
    ),
  );
  const [fontAsked, setFontAsked] = useState(0);
  const missingRef = useRef(missing);
  useEffect(() => {
    missingRef.current = missing;
  });
  /** A text whose font isn't here can't be typed in: says so (true). Its words keep their look, as shapes. */
  const needsFont = useCallback(
    (id: number) => {
      const t = textOf(parseSvg(sourceRef.current).nodes[id]);
      const font = t && [t.font, ...(t.runs ?? []).map((r) => r.font)].find((f) => missingRef.current.some((m) => m.id === f));
      if (!font) return false;
      setFontAsked((n) => n + 1);
      flash(fontProblem(new MissingFontError(font)));
      return true;
    },
    [flash],
  );
  /* ---------------------------------------------------------- history */

  /** The file as it is now, for the undo history. */
  const snapshot = useCallback(
    (): Snapshot => ({
      frames: packFrames(framesRef.current.map((f) => (f.id === activeRef.current ? { ...f, name: nameRef.current, source: sourceRef.current } : f))),
      activeId: activeRef.current,
      selection: selectionRef.current,
      picked: pickedRef.current,
      variables: varsRef.current,
      styles: stylesRef.current,
      brushes: brushesRef.current,
      libs: libsRef.current,
      pages: pagesRef.current.map((pg) => (pg.frames.length ? { ...pg, frames: packFrames(pg.frames) } : pg)),
      pageId: pageRef.current,
      owed: owedRef.current,
    }),
    [],
  );
  const pushPast = useCallback((snap: Snapshot, key: string | null) => {
    const h = history.current;
    const now = Date.now();
    const joins = key !== null && h.lastKey === key && (now - h.lastAt < 900 || key.startsWith('sweep:'));
    if (!joins) h.past.push(snap);
    if (h.past.length > 500) h.past.shift();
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
  const otherMasters = useRef<{ frames: StudioFrame[] | null; pages: StudioPage[] | null; libs: Library[] | null; active: string; masters: Masters }>({
    frames: null,
    pages: null,
    libs: null,
    active: '',
    masters: new Map(),
  });
  const externalMasters = useCallback((): Masters => {
    const c = otherMasters.current;
    if (c.frames !== framesRef.current || c.active !== activeRef.current || c.pages !== pagesRef.current || c.libs !== libsRef.current) {
      const masters: Masters = new Map();
      for (const f of framesRef.current) if (f.id !== activeRef.current) for (const [k, v] of mastersIn(f)) if (!masters.has(k)) masters.set(k, v);
      // The other pages' components, then the libraries', like Figma's.
      for (const p of pagesRef.current)
        if (p.id !== pageRef.current) for (const f of p.frames) for (const [k, v] of mastersIn(f)) if (!masters.has(k)) masters.set(k, v);
      libraryMasters(libsRef.current, masters);
      otherMasters.current = { frames: framesRef.current, pages: pagesRef.current, libs: libsRef.current, active: activeRef.current, masters };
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
        return hugged({ ...f, source: out });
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
      const inDrive = pagesRef.current.some((p) => p.away);
      if (!here.length && !away.length && !inDrive) return;
      pushPast(snapshot(), null);
      // Scaled to each artboard's width, so a 24 grid on a 24 icon is a 48 grid's double on a 48 one.
      const widthOf = (src: string) => Number(/viewBox="[^"]*?([\d.]+)\s+[\d.]+"/.exec(src)?.[1]) || width;
      const put = (f: StudioFrame) => ({
        ...f,
        source: withLayout(f.source, grids.length ? layoutValue(scaleLayout(grids, widthOf(f.source) / width, widthOf(f.source))) : null),
      });
      if (inDrive) owedRef.current = [...owedRef.current, (f) => (isBoard(f) ? put(f) : f)];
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
    return framesRef.current.filter((x) => x.free && x.id !== f.id).flatMap((x) => ownNames(x.source));
  }, []);

  /** Makes `next` the source as a new undo step. A repeated `key` within a moment joins the last step. */
  /**
   * Cropping a picture (Figma's crop mode): the picture stays where it is on the canvas while the shape is moved or
   * resized over it, so the shape is a window choosing what shows.
   */
  const cropRef = useRef<CropBase | null>(null);
  const [cropping, setCropping] = useState<{ id: number; layer: number | null; prop: PaintProp; frame: string } | null>(null);
  /** Pictures follow edits: tiles stay on their shapes, a crop keeps its picture in place. */
  const keepPictures = useCallback((src: string) => {
    let out = dropUnusedPictures(refreshPatterns(anchorTiles(followPins(syncFillBoxes(upgradeImageLayers(src))))));
    const crop = cropRef.current;
    if (!crop) return out;
    const d = parseSvg(out);
    const t = cropNodes(d, crop.id, crop.layer, crop.prop);
    const n = t?.shape;
    const f = t ? imageFillOf(d, t.pic) : null;
    const b = n ? cropBox(d, n, crop.prop) : null;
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
  /** The next edit belongs to the step just recorded (a new variable, then the layer that uses it). */
  const joinStep = useRef(false);
  /** Layers in other artboards picked with these (Select same, Select matching layers): each edit here is done there too. */
  const [also, setAlso] = useState<{ frame: string; key: string; list: Match[] } | null>(null);
  const alsoRef = useRef<{ frame: string; key: string; list: Match[] } | null>(null);
  /** Multi-edit variants is on: the variant it's shown from, and the layers picked there. */
  const [multi, setMulti] = useState<{ key: string; set: string; ids: number[] } | null>(null);
  /** The component picker (⇧I), and the list in the panel asked for (⌥2). */
  const [insertOpen, setInsertOpen] = useState(false);
  const slotKeyRef = useRef<(() => void) | null>(null);
  const multiKeyRef = useRef<(() => void) | null>(null);
  const [assetsAsk, setAssetsAsk] = useState(0);
  useEffect(() => {
    alsoRef.current = also;
  }, [also]);
  /** The open artboard and the others as they were when a drag began: the others follow from there. */
  const alsoFrom = useRef<{ source: string; frames: StudioFrame[] } | null>(null);
  const followAlso = useCallback(
    (before: string, after: string, from: StudioFrame[] = framesRef.current) => {
      const on = alsoRef.current;
      if (!on || on.frame !== activeRef.current || on.key !== JSON.stringify(selectionRef.current.ids)) return;
      const masters = externalMasters();
      let changed = from !== framesRef.current;
      const list = from.map((f) => {
        const m = on.list.find((x) => x.frame === f.id);
        if (!m) return f;
        const raw = followEdit(before, after, selectionRef.current.ids, f.source, m.ids);
        if (raw === f.source) return f;
        changed = true;
        const vars = varsRef.current;
        const made = refreshVariables(refreshSymbols(refreshBool(refreshLive(refreshVariables(refreshSides(refreshEnds(raw)), vars))), masters), vars);
        return hugged({ ...f, source: dropUnusedPictures(refreshPatterns(anchorTiles(followPins(syncFillBoxes(made))))) });
      });
      if (!changed) return;
      framesRef.current = list;
      setFrames(list);
    },
    [externalMasters],
  );
  const commit = useCallback(
    (raw: string, key: string | null = null) => {
      // Typing in the code view is left as typed (names appearing under the caret would get in the way).
      let next =
        key === 'type'
          ? raw
          : nameLayers(
              refreshVariables(
                refreshSymbols(
                  refreshBool(
                    refreshLive(
                      refreshVariables(
                        unlinkChangedStyles(sourceRef.current, unlinkChanged(sourceRef.current, refreshSides(refreshEnds(raw)))),
                        varsRef.current,
                      ),
                    ),
                  ),
                  externalMasters(),
                ),
                varsRef.current,
              ),
              otherFreeNames(),
            );
      next = keepPictures(leaveEmpty(next));
      if (next === sourceRef.current) return;
      if (alsoFrom.current) framesRef.current = alsoFrom.current.frames;
      if (!joinStep.current) pushPast(snapshot(), key);
      const was = alsoFrom.current?.source ?? sourceRef.current;
      alsoFrom.current = null;
      sourceRef.current = next;
      setSource(next);
      followAlso(was, next);
      syncOtherInstances(next);
      // Cropping: what the next drag starts from.
      if (cropRef.current) cropRef.current = cropBase(next, cropRef.current.id, cropRef.current.layer);
    },
    [pushPast, snapshot, externalMasters, syncOtherInstances, followAlso, leaveEmpty, otherFreeNames, keepPictures],
  );

  const fixBoxesRef = useRef<(() => void) | null>(null);
  const addVariantRef = useRef<(() => void) | null>(null);
  const beginEdit = useCallback(() => {
    fixBoxesRef.current?.();
    pushPast(snapshot(), null);
    // Cropping: a drag starts from where the shape and picture are now.
    if (cropRef.current) cropRef.current = cropBase(sourceRef.current, cropRef.current.id, cropRef.current.layer);
    return sourceRef.current;
  }, [pushPast, snapshot]);

  // Live drag results: the ref is current at once, the screen updates at most once per frame.
  const liveFrame = useRef(0);
  /** Esc during a drag: the step it began goes too, as if it never happened. */
  const cancelEdit = useCallback((): void => {
    const h = history.current;
    h.past.pop();
    h.lastKey = null;
    setCounts({ past: h.past.length, future: h.future.length });
  }, []);
  const live = useCallback(
    (next: string) => {
      const was = hidePictures(sourceRef.current);
      // Big pictures are short keys while the steps below read the file (each reads it whole), then put back: with
      // a photo in the file, every frame of a drag lagged.
      // Boolean results follow the drag too, like Figma.
      let out = nameLayers(
        refreshVariables(
          refreshSymbols(
            refreshBool(
              refreshLive(refreshVariables(unlinkChangedStyles(was, unlinkChanged(was, refreshSides(refreshEnds(hidePictures(next))))), varsRef.current)),
            ),
            externalMasters(),
          ),
          varsRef.current,
        ),
        otherFreeNames(),
      );
      // Drawing on an empty canvas: the shape shows (as a free layer) from the first move, not on release.
      out = showPictures(keepPictures(leaveEmpty(out)));
      if (alsoRef.current) alsoFrom.current ??= { source: sourceRef.current, frames: framesRef.current };
      sourceRef.current = out;
      if (liveFrame.current) return;
      liveFrame.current = requestAnimationFrame(() => {
        liveFrame.current = 0;
        setSource(sourceRef.current);
        const base = alsoFrom.current;
        if (!base) return;
        followAlso(base.source, sourceRef.current, base.frames);
        // (Dragged back to where it began, or given up.)
        if (base.source === sourceRef.current) alsoFrom.current = null;
      });
    },
    [externalMasters, followAlso, leaveEmpty, otherFreeNames, keepPictures],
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
      pages: packed.pages?.map((pg) => (pg.frames.length ? { ...pg, frames: unpackFrames(pg.frames) } : withDown(pg, cameDown.current, packed.owed))),
    };
    owedRef.current = packed.owed ?? [];
    cancelAnimationFrame(liveFrame.current);
    liveFrame.current = 0;
    alsoFrom.current = null;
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
      const kept = (snap.picked?.length ? snap.picked : p).filter((id) => snap.frames.some((f) => f.id === id));
      return kept.length > 1 ? kept : [];
    });
    // A picked set stays picked, with the box it had then.
    setSetPick((p) => {
      const s = p && setPlaces(snap.frames).find((x) => x.key === p.key && x.home === p.home);
      return s ? { key: s.key, home: s.home, ...boxOffset(s) } : null;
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
    if (snap.styles && snap.styles !== stylesRef.current) {
      stylesRef.current = snap.styles;
      setStylesState(snap.styles);
    }
    if (snap.brushes && snap.brushes !== brushesRef.current) {
      brushesRef.current = snap.brushes;
      setBrushesState(snap.brushes);
    }
    if (snap.libs && snap.libs !== libsRef.current) {
      libsRef.current = snap.libs;
      setLibs(snap.libs);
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

  // With a file, every change is saved to it shortly after you stop.
  const [savedKey] = useState(() => saveKey(fileName, allFrames, pages, pageId));
  const savedRef = useRef(savedKey);
  /** The page it was left on, as saved: going to another one is kept, but is no change to the file. */
  const leftOn = useRef(pageId);
  /** Saves what isn't saved yet without the wait; false when it couldn't be. */
  const saveNowRef = useRef<() => Promise<boolean>>(async () => true);
  useEffect(() => {
    const key = saveKey(fileName, allFrames, pages, pageId);
    const save = async () => {
      const looked = key === savedRef.current;
      if (looked && leftOn.current === pageId) return true;
      if (!looked) setSaveState('saving');
      // The first page's first icon is also the file's own source (its thumbnail in My files).
      // (Not down from Drive yet: it stays what it was.)
      const first = pages[0].id === pageId ? allFrames[0] : pages[0].away ? null : (pages[0].frames[0] ?? allFrames[0]);
      // A one-page file keeps no page list (as before pages); the open page's entry keeps no artboards (they're `frames`).
      const pageList = pages.length > 1 || pages[0].bg ? pages.map((p) => (p.id === pageId ? { ...p, frames: [] } : p)) : undefined;
      return updateFile(
        file.owner,
        file.id,
        {
          name: fileName,
          ...(first ? { source: first.source } : {}),
          frames: allFrames.map(hugged),
          pages: pageList,
          pageId: pageList ? pageId : undefined,
        },
        { quiet: looked },
      )
        .then((saved) => {
          leftOn.current = pageId;
          if (looked) return Boolean(saved);
          savedRef.current = key;
          knownAt.current = Date.now();
          setSaveState(saved ? 'saved' : 'error');
          setFull(null);
          return Boolean(saved);
        })
        .catch((e) => {
          if (looked) return true;
          setSaveState('error');
          setFull(e instanceof StorageFullError || e instanceof FileTooBigError ? e : null);
          // (Tried again by itself: once there's room, it's kept.)
          window.setTimeout(() => setAgain((n) => n + 1), 5000);
          return false;
        });
    };
    const id = key === savedRef.current && leftOn.current === pageId ? undefined : window.setTimeout(() => void save(), 500);
    saveNowRef.current = () => {
      window.clearTimeout(id);
      return save();
    };
    return () => window.clearTimeout(id);
  }, [allFrames, fileName, file, pages, pageId, again]);
  // Leaving the editor (Back, Go to My files, closing the tab) in the half second after an edit: saved now, not lost.
  useEffect(() => {
    const flush = () => void saveNowRef.current();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  // ⌘S, for the habit: saved right away and sent to Drive now (everywhere in the editor, also while typing or in a dialog).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      void saveNowRef.current().then((ok) => {
        flash(ok ? 'Saved' : 'Not saved');
        if (ok) syncNow(file.owner);
      });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [file, flash]);

  // Google Drive brought in another computer's changes while this file is open: show those instead of saving over them.
  const [hello] = useState(file.hello);
  useEffect(() => {
    const id = window.setTimeout(() => hello && flash(hello), 0);
    return () => window.clearTimeout(id);
  }, [hello, flash]);
  const keyNow = useMemo(() => saveKey(fileName, allFrames, pages, pageId), [fileName, allFrames, pages, pageId]);
  const keyNowRef = useRef(keyNow);
  useEffect(() => {
    keyNowRef.current = keyNow;
  }, [keyNow]);
  // Another tab of this browser saved this file: shown here when nothing's changed here, else kept in Version history
  // (the same as a change from another computer), so two tabs never silently write over each other.
  const knownAt = useRef(0);
  useEffect(() => {
    // The saved time this tab opened with, read right away: only a later one is news (read on the first change
    // instead, the other tab's first save was taken for it and never shown).
    const seeded = knownAt.current
      ? Promise.resolve()
      : getFile(file.owner, file.id).then((f) => {
          if (!knownAt.current) knownAt.current = f?.updatedAt ?? Date.now();
        });
    return onFilesChange((from) => {
      if (from !== 'tab') return;
      void seeded
        .then(() => getFile(file.owner, file.id))
        .then((f) => {
          if (!f || f.trashedAt !== null || f.updatedAt <= knownAt.current) return;
          knownAt.current = f.updatedAt;
          if (keyNowRef.current === savedRef.current) return onNewer?.();
          void saveVersion({ fileId: f.id, name: 'From another tab', ...asVersion(f) });
          flash('Another tab’s copy is in Version history');
        });
    });
  }, [file, flash, onNewer]);
  useEffect(
    () =>
      onFilesSynced(({ ids, redrawn }) => {
        if (!ids.includes(file.id)) return;
        void getFile(file.owner, file.id).then((f) => {
          if (!f || f.trashedAt !== null) return flash(f ? 'Moved to Trash on another computer' : 'Deleted on another computer');
          const clean = keyNowRef.current === savedRef.current;
          if (redrawn.includes(f.id)) {
            if (clean) return onNewer?.();
            // (Being drawn on right now: this one stays, theirs goes to the version history.)
            void saveVersion({ fileId: f.id, name: 'From another computer', ...asVersion(f) });
            return flash('Another computer’s copy is in Version history');
          }
          if (clean) {
            savedRef.current = renamedKey(savedRef.current, f.name);
            setFileName(f.name);
          }
          setProjectId(f.projectId);
        });
      }),
    [file, flash, onNewer],
  );

  /* ---------------------------------------------------- version history */

  const [versionsOpen, setVersionsOpen] = useState(false);
  /** The page being opened that's still coming down from Drive. */
  const [pageComing, setPageComing] = useState<string | null>(null);
  const lastVersionKey = useRef(savedKey);
  /**
   * Pages that are only in Google Drive come down: these, or all of them (for what needs the whole file). False when
   * they can't, which it says unless `quietly`. Not a change to the file.
   */
  const bring = useCallback(
    async (only?: string[] | null, quietly = false): Promise<boolean> => {
      const missing = () => pagesRef.current.some((p) => p.away && (!only || only.includes(p.id)));
      if (!missing()) return true;
      try {
        const came = await bringPages(file.owner, file.id, only ?? undefined);
        for (const [id, frames] of came)
          cameDown.current.set(
            id,
            frames.map((f) => ({ ...f, source: opened(f.source) })),
          );
      } catch (e) {
        if (!quietly) flash((e as Error).message);
        return false;
      }
      const next = pagesRef.current.map((p) => withDown(p, cameDown.current, owedRef.current));
      pagesRef.current = next;
      setPagesState(next);
      // What's saved has them too now, as they came.
      const known = (key: string) => keyWithDown(key, (p) => withDown(p, cameDown.current));
      savedRef.current = known(savedRef.current);
      lastVersionKey.current = known(lastVersionKey.current);
      return !missing();
    },
    [file, flash],
  );
  // Something changed: the other pages come down now, so what goes up to Drive (and its version history) is whole.
  const unfinished = pages.some((p) => p.away);
  useEffect(() => {
    if (!unfinished || keyNow === savedRef.current) return;
    const id = window.setTimeout(() => void bring(null, true), 300);
    return () => window.clearTimeout(id);
  }, [unfinished, keyNow, bring]);
  /** The whole file now (every page with its artboards), for a version. */
  const snapshotNow = useCallback(() => {
    // (From the ref: pages that just came down from Drive are in it already.)
    const all = pagesRef.current.map((p) => (p.id === pageId ? { ...p, frames: allFrames } : p));
    return { frames: allFrames, pages: all.length > 1 || all[0].bg ? all : undefined, pageId };
  }, [pageId, allFrames]);
  /** Figma's Save local copy: the whole file on this computer, to open in Studio again. */
  const saveLocalCopy = useCallback(async () => {
    if (!(await bring())) return;
    const kept = await getFile(file.owner, file.id);
    if (!kept) return;
    const now = snapshotNow();
    await downloadMot({
      ...kept,
      from: undefined,
      cover: undefined,
      name: fileName,
      source: now.frames[0]?.source ?? kept.source,
      frames: now.frames,
      pages: now.pages,
      pageId: now.pages ? now.pageId : undefined,
    });
    flash('Saved a copy to this computer');
  }, [file, fileName, snapshotNow, flash, bring]);
  const saveNamedVersion = useCallback(
    async (name: string) => {
      if (!(await bring())) return;
      const saved = await saveVersionIfNew({ fileId: file.id, name, ...snapshotNow() });
      flash(saved ? 'Saved to version history' : 'Already saved');
    },
    [file, snapshotNow, flash, bring],
  );
  // Autosave, like Figma's: a version every 10 minutes while the file is being changed.
  useEffect(() => {
    const id = window.setInterval(
      () => {
        const key = saveKey(fileName, allFrames, pages, pageId);
        if (key === lastVersionKey.current || pages.some((p) => p.away)) return;
        lastVersionKey.current = key;
        void saveVersionIfNew({ fileId: file.id, ...snapshotNow() }).catch(() => {});
      },
      10 * 60 * 1000,
    );
    return () => window.clearInterval(id);
  }, [file, fileName, allFrames, pages, pageId, snapshotNow]);
  const restoreVersion = useCallback(
    async (v: FileVersion) => {
      if (!(await bring())) return;
      // The work as it is now becomes a version first, so a restore can be undone from the list.
      await saveVersionIfNew({ fileId: file.id, name: BEFORE_RESTORE, ...snapshotNow() });
      const first = v.pages?.find((p) => p.id === v.pageId)?.frames[0] ?? v.frames[0];
      const pageList = v.pages?.map((p) => (p.id === v.pageId ? { ...p, frames: [] } : p));
      await updateFile(file.owner, file.id, { source: first?.source ?? source, frames: v.frames, pages: pageList, pageId: pageList ? v.pageId : undefined });
      // Nothing left to warn about: the restored file is what's saved.
      savedRef.current = saveKey(fileName, allFrames, pages, pageId);
      window.location.reload();
    },
    [file, snapshotNow, source, fileName, allFrames, pages, pageId, bring],
  );

  // Don't lose the last half second of work when the tab closes.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saveKey(fileName, allFrames, pages, pageId) !== savedRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [allFrames, fileName, file, pages, pageId]);

  // Folders for the title card's Folder menu (files only).
  const [folders, setFolders] = useState<StudioProject[] | null>(null);
  useEffect(() => {
    let alive = true;
    void listProjects(file.owner).then((list) => alive && setFolders(list));
    return () => {
      alive = false;
    };
  }, [file]);
  const moveToFolder = useCallback(
    (id: string | null) => {
      setProjectId(id);
      void updateFile(file.owner, file.id, { projectId: id }, { touch: false });
    },
    [file],
  );
  const newFolder = useCallback(
    async (folderName: string) => {
      const made = await createProject(file.owner, folderName);
      setFolders((list) => [...(list ?? []), made].sort((a, b) => a.name.localeCompare(b.name)));
      moveToFolder(made.id);
      flash(`Moved to ${made.name}`);
    },
    [file, moveToFolder, flash],
  );
  const changeKind = (k: StudioTool) => {
    if (k === kind) return;
    setKind(k);
    // A saved file keeps the choice; an icon opened from the library uses it till the page closes.
    void updateFile(file.owner, file.id, { tool: k }, { touch: false });
    flash(k === 'logo' ? 'Switched to Logo tools' : 'Switched to Icon tools');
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
      setSetPick(null);
      setPicked([]);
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

  const openMenuAt = useCallback(
    (x: number, y: number) =>
      setContextAt({
        x,
        y,
        below: document.elementsFromPoint(x, y).flatMap((el) => {
          const f = el.matches('.mvs-frame-other') ? framesRef.current.find((o) => o.id === (el as HTMLElement).dataset.frame) : undefined;
          const ids = f?.free ? layerAt(f.source, el.getBoundingClientRect(), x, y) : null;
          if (!f || !ids) return [];
          const there = parseSvg(f.source);
          let top = there.nodes[ids[0]];
          while (top.parent !== null && there.nodes[top.parent].parent !== null) top = there.nodes[top.parent];
          return [{ id: f.id, ids, label: layerNames(there).get(top.id) ?? f.name }];
        }),
      }),
    [],
  );
  // Just opened by the click: the menu reads its layers off the canvas, once it's drawn.
  const openMenuSoon = useCallback((x: number, y: number) => requestAnimationFrame(() => requestAnimationFrame(() => openMenuAt(x, y))), [openMenuAt]);

  const moveFrame = useCallback(
    (id: string, x: number, y: number) => {
      record(`move:${id}`);
      setFrames((list) => list.map((f) => (f.id === id ? { ...f, x, y } : f)));
    },
    [record],
  );

  /** Takes changed artboards and layers in place: nothing opens, and what's picked stays. */
  const putFrames = useCallback((next: StudioFrame[]) => {
    if (next === framesRef.current) return;
    framesRef.current = next;
    setFrames(next);
    const mine = next.find((f) => f.id === activeRef.current);
    if (mine && mine.source !== sourceRef.current) {
      sourceRef.current = mine.source;
      setSource(mine.source);
    }
  }, []);
  /** Before variants move, come or go: sets from before they had a box of their own get one, where it shows now. */
  const fixBoxes = useCallback(() => {
    const list = syncedFrames();
    const next = keepBoxes(list);
    if (next !== list) putFrames(next);
  }, [syncedFrames, putFrames]);
  useEffect(() => {
    fixBoxesRef.current = fixBoxes;
  }, [fixBoxes]);
  /** Picks a component set as one. */
  const pickSet = useCallback(
    (key: string, home: string) => {
      const s = setPlaces(syncedFrames()).find((x) => x.key === key && x.home === home);
      if (!s) return;
      const ids = [...new Set(s.mains.map((m) => m.frame))];
      if (home) {
        if (home !== activeRef.current) activateFrame(home);
        setPicked([]);
        setSelection({ ids: s.mains.flatMap((m) => m.ids), point: null });
      } else if (ids.length > 1) {
        setPicked(ids);
        setSelection(EMPTY_SELECTION);
      } else activateFrame(ids[0]);
      setSetPick({ key, home, ...boxOffset(s) });
    },
    [syncedFrames, activateFrame],
  );
  /** A set's box dragged by its edges, or sized in the panel: only the box changes, like Figma's. */
  const sizeSet = useCallback(
    (key: string, home: string, rect: Rect, step?: 'first' | 'more') => {
      if (step !== 'more') record(step ? null : `set:${key}`);
      const next = setSetBox(syncedFrames(), key, home, rect);
      putFrames(next);
      const s = setPlaces(next).find((x) => x.key === key && x.home === home);
      if (s) setSetPick((p) => (p?.key === key && p.home === home ? { key, home, ...boxOffset(s) } : p));
    },
    [record, syncedFrames, putFrames],
  );
  /** Its variants spaced or reordered by the handles in it (`shifts`: since the press), or its gap typed: like Figma's smart selection. */
  const spaceFrom = useRef<StudioFrame[]>([]);
  const putSet = useCallback(
    (next: StudioFrame[], key: string, home: string) => {
      putFrames(next);
      const s = setPlaces(next).find((x) => x.key === key && x.home === home);
      if (s) setSetPick((p) => (p?.key === key && p.home === home ? { key, home, ...boxOffset(s) } : p));
    },
    [putFrames],
  );
  const spaceSet = useCallback(
    (key: string, home: string, shifts: Map<string, [number, number]>, step?: 'first' | 'more') => {
      if (step !== 'more') {
        fixBoxes();
        record(step ? null : `space:${key}`);
        spaceFrom.current = syncedFrames();
      }
      const s = setPlaces(spaceFrom.current).find((x) => x.key === key && x.home === home);
      if (s) putSet(shiftVariants(spaceFrom.current, s, shifts), key, home);
    },
    [fixBoxes, record, syncedFrames, putSet],
  );
  const turnWhole = useCallback(
    (key: string, home: string, degrees: number, step?: 'first' | 'more') => {
      if (step !== 'more') {
        fixBoxes();
        record(step ? null : `turn:${key}`);
        spaceFrom.current = syncedFrames();
      }
      const s = setPlaces(spaceFrom.current).find((x) => x.key === key && x.home === home);
      if (!s) return;
      const next = turnSet(spaceFrom.current, s, degrees, (src) => refreshBool(refreshLive(src)));
      const masters: Masters = new Map([...externalMasters(), ...next.flatMap((f) => [...mastersIn(f)])]);
      putSet(
        next.map((f) => ({ ...f, source: refreshSymbols(f.source, masters) })),
        key,
        home,
      );
    },
    [fixBoxes, record, syncedFrames, putSet, externalMasters],
  );
  const moveFrames = useCallback(
    (moves: { id: string; x: number; y: number }[], step?: 'first' | 'more') => {
      if (step !== 'more') fixBoxes();
      // A drag is one undo step however long it takes; arrow keys and the panel join up when they come close together.
      if (step !== 'more') record(step ? null : `move:${moves.map((m) => m.id).join()}`);
      const at = new Map(moves.map((m) => [m.id, m]));
      setFrames((list) => list.map((f) => (at.has(f.id) ? { ...f, x: at.get(f.id)!.x, y: at.get(f.id)!.y } : f)));
    },
    [record, fixBoxes],
  );
  /**
   * Free layers moved as a whole: their shapes' own numbers follow, so X and Y show where they are on the canvas. Part
   * of the move's undo step.
   */
  const settleFree = useCallback(
    (ids: string[]) =>
      requestAnimationFrame(() => {
        let changed = false;
        const next = syncedFrames().map((f) => {
          if (!f.free || !ids.includes(f.id)) return f;
          const d = parseSvg(f.source);
          const [bx, by, bw, bh] = viewBoxOf(d);
          const [dx, dy] = [f.x - bx, f.y - by];
          if (!d.root || Math.abs(iconSize(f.source).w / bw - 1) > 1e-3 || (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01)) return f;
          changed = true;
          const shapes = d.shapes.map((n) => n.id);
          const source = refreshBool(refreshLive(translateNodes(setRootAttr(f.source, 'viewBox', `${f.x} ${f.y} ${bw} ${bh}`), shapes, dx, dy)));
          return { ...f, source };
        });
        if (!changed) return;
        framesRef.current = next;
        setFrames(next);
        const mine = next.find((f) => f.id === activeRef.current);
        if (mine && mine.source !== sourceRef.current) {
          sourceRef.current = mine.source;
          setSource(mine.source);
        }
      }),
    [syncedFrames],
  );
  useEffect(() => {
    settleRef.current = settleFree;
  }, [settleFree]);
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
      setSetPick(null);
      const open = framesRef.current.find((f) => f.id === activeRef.current);
      const base = picked.length ? picked : (open?.free ? selection.ids.length : selection.frame) ? [activeRef.current] : [];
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
    [picked, selection, activateFrame],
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
      setSetPick(null);
      setPicked(ids);
      setSelection(EMPTY_SELECTION);
    },
    [activateFrame],
  );
  const deleteFrames = useCallback(
    (ids: string[]) => {
      fixBoxes();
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
    [syncedFrames, loadFrame, record, fixBoxes],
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
      let copies = chosen.map((f) => {
        const name = isAutoName(f.name) ? nextIconName(names) : f.name;
        names.push(name);
        // A component's copy is an instance, like Figma's; an artboard's main components become new ones.
        const source = f.free && !setPickRef.current ? asInstances(f.source) : rekeyMains(f.source, sources);
        sources.push(source);
        return { ...f, id: newFrameId(), name, source, x: f.x - left + right + gap };
      });
      const whole = setPickRef.current;
      copies = freshSets(copies);
      if (whole && !whole.home)
        for (const s of setPlaces(copies)) {
          const dx = right + gap - left;
          copies = setSetBox(copies, s.key, '', [s.rect[0] + dx, s.rect[1], s.rect[2] + dx, s.rect[3]]);
        }
      const next = [...list, ...copies];
      // The view stays where it is, as in Figma.
      record();
      if (copies.length === 1) return loadFrame(copies[0], next);
      framesRef.current = next;
      setFrames(next);
      setPicked(copies.map((c) => c.id));
      setSelection(EMPTY_SELECTION);
      const made = whole && setPlaces(copies)[0];
      if (made) setSetPick({ key: made.key, home: '', ...boxOffset(made) });
      else setSetPick(null);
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
      const whole = setPickRef.current;
      let copies = list
        .filter((f) => ids.includes(f.id))
        .map((f) => {
          const name = isAutoName(f.name) ? nextIconName(names) : f.name;
          names.push(name);
          // ⌥-dragging a component leaves an instance of it, like Figma's; a whole set or an artboard is copied as it is.
          const source = f.free && !whole ? asInstances(f.source) : rekeyMains(f.source, sources);
          sources.push(source);
          return { ...f, id: newFrameId(), name, source };
        });
      if (!copies.length) return ids;
      copies = freshSets(copies);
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
      const made = whole && setPlaces(copies)[0];
      if (made) setSetPick({ key: made.key, home: '', ...boxOffset(made) });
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
      const gap = Math.max(8, Math.round(iconSize(current.source).w / 8));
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
      // A copy sits next to its original, in view already; a new blank artboard brings the view to it.
      if (!copy) setFitSignal((n) => n + 1);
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
  const goingTo = useRef<string | null>(null);
  const openPageRef = useRef<(id: string) => void>(() => {});
  const openPage = useCallback(
    (id: string, list?: StudioPage[]) => {
      goingTo.current = null;
      setPageComing(null);
      if (!list && pagesRef.current.some((p) => p.id === id && p.away)) {
        // Never opened on this computer: it comes down from Drive first, like Figma's.
        goingTo.current = id;
        setPageComing(id);
        void bring([id]).then((ok) => {
          if (goingTo.current !== id) return; // (on to another one meanwhile)
          goingTo.current = null;
          setPageComing(null);
          if (ok) openPageRef.current(id);
        });
        return;
      }
      const all = list ?? pagesWithOpen();
      const target = all.find((p) => p.id === id);
      if (!target || (id === pageRef.current && !list)) return;
      const name = nameInKey(keyNowRef.current);
      const before = saveKey(name, syncedFrames(), pagesRef.current, pageRef.current);
      // What changed on other pages while this one was shut reaches it now: variables, and its instances' mains.
      const masters: Masters = new Map([...externalMasters(), ...all.flatMap((p) => p.frames.flatMap((f) => [...mastersIn(f)]))]);
      const next = pageFrames(target).map((f) => {
        const source = refreshVariables(refreshSymbols(f.source, masters), varsRef.current);
        return source === f.source ? f : { ...f, source };
      });
      setPages(
        all.map((p) => (p.id === id ? { ...p, frames: [] } : p)),
        id,
      );
      loadFrame(next[0], next, EMPTY_SELECTION);
      setFitSignal((n) => n + 1);
      if (list) return;
      // Looking at a page is no change to the file, though opening it names its layers and brings its instances up to date.
      const after = saveKey(name, syncedFrames(), pagesRef.current, pageRef.current);
      if (savedRef.current === before) savedRef.current = after;
      if (lastVersionKey.current === before) lastVersionKey.current = after;
    },
    [pagesWithOpen, pageFrames, setPages, loadFrame, externalMasters, bring, syncedFrames],
  );
  useEffect(() => {
    openPageRef.current = openPage;
  }, [openPage]);
  const addPage = useCallback(() => {
    record();
    const all = pagesWithOpen();
    const taken = new Set(all.map((p) => p.name));
    let n = all.length + 1;
    while (taken.has(`Page ${n}`)) n += 1;
    const page: StudioPage = { id: newPageId(), name: `Page ${n}`, frames: [] };
    openPage(page.id, [...all, page]);
    // Its name is ready to type over, like Figma's new page.
    setRenamingPage(page.id);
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
    async (id: string) => {
      if (!(await bring([id]))) return;
      record();
      const all = pagesWithOpen();
      const from = all.find((p) => p.id === id);
      if (!from) return;
      const page: StudioPage = { ...from, id: newPageId(), name: `Copy of ${from.name}`, frames: from.frames.map((f) => ({ ...f, id: newFrameId() })) };
      const at = all.indexOf(from) + 1;
      openPage(page.id, [...all.slice(0, at), page, ...all.slice(at)]);
    },
    [record, pagesWithOpen, openPage, bring],
  );
  const deletePage = useCallback(
    async (id: string) => {
      // (The page it goes to instead has to be here.)
      if (id === pageRef.current && !(await bring())) return;
      const all = pagesWithOpen();
      // (A divider can always go; the last real page can't.)
      if (id === pageRef.current ? all.filter((p) => p.id === id || !isDivider(p)).length < 2 : all.length < 2) return;
      record();
      const at = all.findIndex((p) => p.id === id);
      const rest = all.filter((p) => p.id !== id);
      if (id === pageRef.current)
        openPage(
          (
            rest
              .slice(0, at)
              .reverse()
              .find((p) => !isDivider(p)) ??
            rest.find((p) => !isDivider(p)) ??
            rest[0]
          ).id,
          rest,
        );
      else setPages(rest.map((p) => (p.id === pageRef.current ? { ...p, frames: [] } : p)));
    },
    [record, pagesWithOpen, openPage, setPages, bring],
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
  /** Figma's Move to page: whole artboards or loose layers, or just the picked layers (loose there), at the same place. */
  const moveToPage = useCallback(
    async (to: string) => {
      if (!(await bring([to]))) return;
      const list = syncedFrames();
      const s = selectionRef.current;
      const open = list.find((f) => f.id === activeRef.current);
      if (!open || to === pageRef.current) return;
      const doc = parseSvg(sourceRef.current);
      const all = open.free && s.ids.length > 0 && doc.shapes.every((n) => s.ids.includes(n.id));
      const whole = pickedRef.current.length ? pickedRef.current : s.frame || all ? [open.id] : [];
      let moved: StudioFrame[];
      let rest: StudioFrame[];
      if (whole.length) {
        moved = list.filter((f) => whole.includes(f.id));
        rest = list.filter((f) => !whole.includes(f.id));
      } else {
        if (!s.ids.length) return;
        const kept = new Set(s.ids);
        const others = doc.shapes.filter((n) => {
          for (let id: number | null = n.id; id !== null; id = doc.nodes[id].parent) if (kept.has(id)) return false;
          return true;
        });
        const alone = deleteNodes(
          sourceRef.current,
          others.map((n) => n.id),
        );
        const fit = hugFree(setAttrsOn(alone, [parseSvg(alone).root?.id ?? 0], { overflow: 'visible', [LAYOUT_ATTR]: null, 'data-mvs-guides': null }));
        if (!fit) return;
        moved = [{ id: newFrameId(), name: 'Layer', source: fit.source, x: open.x + fit.dx, y: open.y + fit.dy, free: true }];
        rest = list.map((f) => (f.id === open.id ? { ...f, source: deleteNodes(sourceRef.current, s.ids) } : f));
      }
      record();
      setPages(pagesRef.current.map((p) => (p.id === to ? { ...p, frames: [...p.frames.filter((f) => !isEmptyBoard(f.source)), ...moved] } : p)));
      if (!rest.length) {
        const [first] = list;
        rest = [{ id: newFrameId(), name: nextIconName([]), source: setRootAttr(newBlank(), EMPTY_BOARD, '1'), x: first.x, y: first.y }];
      }
      loadFrame(rest.find((f) => f.id === open.id) ?? rest[0], rest, EMPTY_SELECTION);
      flash(`Moved to ${pagesRef.current.find((p) => p.id === to)?.name ?? 'the page'}`);
    },
    [syncedFrames, record, setPages, loadFrame, flash, bring],
  );
  /** Figma's page divider: a line between pages, under the one whose menu was used. */
  const addDivider = useCallback(
    (after: string) => {
      record();
      const all = pagesRef.current;
      const at = all.findIndex((p) => p.id === after) + 1;
      setPages([...all.slice(0, at), { id: newPageId(), name: DIVIDER_NAME, frames: [] }, ...all.slice(at)]);
    },
    [record, setPages],
  );
  /** N and ⇧N: the next or previous artboard, zoomed to. PageUp and PageDown: the page above or below. */
  const stepBoard = useCallback(
    (back: boolean) => {
      const to = stepFrame(
        syncedFrames().map((f) => ({ ...f, ...iconSize(f.source) })),
        activeRef.current,
        back,
      );
      if (!to) return;
      activateFrame(to);
      setZoomSignal((n) => n + 1);
    },
    [syncedFrames, activateFrame],
  );
  const stepPages = useCallback(
    (back: boolean) => {
      const to = stepPage(pagesWithOpen(), pageRef.current, back);
      if (to) openPage(to);
    },
    [pagesWithOpen, openPage],
  );
  const setThumb = useCallback(
    (id: string | null) => {
      setThumbId(id);
      void updateFile(file.owner, file.id, { thumbId: id }, { touch: false });
      flash(id ? 'This artboard is now the file’s thumbnail' : 'The first artboard is the thumbnail again');
    },
    [file, flash],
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

  /** A layer let go over an instance's slot goes into it, like Figma's. */
  const dropInSlot = useCallback(
    (list: StudioFrame[], id: string, at: Point): boolean => {
      const f = list.find((x) => x.id === id);
      const spot = f?.free && !f.source.includes('data-mvs-symbol') ? instanceAt(list, at, [id]) : null;
      const host = spot?.slot ? list.find((x) => x.id === spot.frame) : undefined;
      if (!f || !spot?.slot || !host) return false;
      const d = parseSvg(f.source);
      const root = d.root!;
      const kids = root.children.map((c) => d.nodes[c]);
      const text = (of: typeof kids) => of.map((n) => f.source.slice(n.start, n.end)).join('');
      const out = addToSlot(host.source, spot.id, spot.slot, text(kids.filter((n) => n.tag !== 'defs')), externalMasters());
      const b = out.select?.length ? selectionBounds(parseSvg(out.source), out.select) : null;
      const own = selectionBounds(
        d,
        d.shapes.map((n) => n.id),
      );
      if (!b || !own) return false;
      // Right where it was let go.
      const [vx, vy, vw] = viewBoxOf(d);
      const u = iconSize(f.source).w / vw;
      const hd = viewBoxOf(parseSvg(host.source));
      const hu = iconSize(host.source).w / hd[2];
      const cx = hd[0] + (f.x + ((own[0] + own[2]) / 2 - vx) * u - host.x) / hu;
      const cy = hd[1] + (f.y + ((own[1] + own[3]) / 2 - vy) * u - host.y) / hu;
      let source = translateNodes(out.source, out.select!, cx - (b[0] + b[2]) / 2, cy - (b[1] + b[3]) / 2);
      const defs = text(kids.filter((n) => n.tag === 'defs'));
      if (defs) source = source.replace(/<\/svg>\s*$/, `${defs}</svg>`);
      const next = { ...host, source };
      loadFrame(
        next,
        list.filter((x) => x.id !== id).map((x) => (x.id === host.id ? next : x)),
        { ids: out.select!, point: null },
      );
      return true;
    },
    [loadFrame, externalMasters],
  );

  /**
   * Layers dragged and let go, like Figma: over another artboard they move into it; out on the canvas, past every
   * artboard, they become a free layer; a free layer let go over an artboard joins it. They land exactly where they
   * were dropped, keeping their kind (a rectangle stays a rectangle).
   */
  /** An ⌥-drag's copy was just let go (see onCopied). */
  const freshCopy = useRef(false);
  const dropLayers = useCallback(
    (ids: number[], at: Point) => {
      const copied = freshCopy.current;
      freshCopy.current = false;
      let list = syncedFrames();
      let from = list.find((f) => f.id === activeRef.current);
      if (!from || !ids.length) return;
      const home = from.free ? '' : from.id;
      const whole = setPickRef.current;
      const places = list.some((f) => f.source.includes('data-mvs-symbol')) ? setPlaces(list) : [];
      const spot = places.length ? setAt(places, at) : null;
      if (spot && copied && spot.home === home) {
        // A variant ⌥-dragged inside its set: another variant, like Figma's.
        const made = instanceToVariant(
          from.source,
          ids,
          spot.mains.map((m) => m.values),
        );
        if (made && spot.mains.some((m) => m.key === masterKeyOf(from!.source, ids))) {
          const next = { ...from, source: made.source };
          return loadFrame(
            next,
            list.map((f) => (f.id === next.id ? next : f)),
            { ids: made.select, point: null },
          );
        }
      }
      const mains = whole ? new Set<string>() : wholeMains(from.source, ids);
      if (!whole && !copied && slotFor(list, from, ids, at)) {
        // Over an instance's slot: into it. (As a layer of its own first, then like any other let go there.)
        if (from.free) {
          if (dropInSlot(list, from.id, at)) return;
        } else {
          const size = iconSize(from.source);
          const alone: StudioFrame = {
            id: newFrameId(),
            name: 'Layer',
            source: `<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}" viewBox="${from.x} ${from.y} ${size.w} ${size.h}" overflow="visible"></svg>`,
            x: from.x,
            y: from.y,
            free: true,
          };
          const lifted = carryLayers(from, ids, alone);
          const rest = { ...from, source: deleteNodes(from.source, ids) };
          if (lifted && dropInSlot([...list.map((f) => (f.id === rest.id ? rest : f)), { ...alone, source: lifted.source }], alone.id, at)) return;
        }
      }
      if (mains.size) {
        // Out of its set's box a variant is a component of its own; in a set's box a component is its variant.
        const out = rehome(list, mains, at);
        const stays = spot?.home === home;
        if (out.frames !== list) {
          list = out.frames;
          from = list.find((f) => f.id === activeRef.current)!;
          loadFrame(from, list, { ids, point: null });
          if (out.joined.length) flash(`Added to ${out.joined[0]}`);
        }
        if (stays) return;
      }
      const over = (f: StudioFrame) => {
        const s0 = iconSize(f.source);
        return at[0] >= f.x && at[0] <= f.x + s0.w && at[1] >= f.y && at[1] <= f.y + s0.h;
      };
      const dest = [...list].reverse().find((f) => !f.free && over(f)) ?? null;
      if (dest?.id === from.id || (!dest && from.free)) return;
      const sA = iconSize(from.source);
      const origin = from;
      const target: StudioFrame = dest ?? {
        id: newFrameId(),
        name: 'Layer',
        // A free layer's units are canvas pixels (its viewBox sits where it is on the canvas).
        source: `<svg xmlns="http://www.w3.org/2000/svg" width="${sA.w}" height="${sA.h}" viewBox="${from.x} ${from.y} ${sA.w} ${sA.h}" overflow="visible"></svg>`,
        x: from.x,
        y: from.y,
        free: true,
      };
      const pasted = carryLayers(from, ids, target);
      if (!pasted) return;
      const rest = deleteNodes(from.source, ids);
      // Part of the drag's own step (it saved the file before moving): one undo puts it all back, like Figma.
      let next = list.map((f) => (f.id === from.id ? { ...f, source: rest } : f.id === target.id ? { ...f, source: pasted.source } : f));
      if (!dest) next.push({ ...target, source: pasted.source });
      // A free layer moved whole is gone from where it was.
      if (origin.free && !parseSvg(rest).shapes.length) next = next.filter((f) => f.id !== origin.id);
      // A set moved whole keeps its box, now in its new place's units; a component let go over a set there joins it.
      if (mains.size) next = rehome(next, mains, at).frames;
      if (whole) next = moveBoxHome(next, whole, places, dest ? dest.id : '');
      loadFrame(
        next.find((f) => f.id === target.id)!,
        next,
        { ids: pasted.select ?? [], point: null },
      );
    },
    [syncedFrames, loadFrame, flash, dropInSlot],
  );
  /** The set the dragged component is over ("home key"): its line shows it. */
  const [overSet, setOverSet] = useState<string | null>(null);
  /** The slot what's dragged would go into, in canvas pixels. */
  const [overSlot, setOverSlot] = useState<[number, number, number, number] | null>(null);
  /**
   * Mid-drag, like Figma's: a loose variant that crosses its set's box becomes a component of its own right away (its
   * name, Layers and the panel follow), and one that crosses into a box is its variant. Part of the drag's undo step.
   */
  const dragOver = useCallback((ids: string[], layers: number[] | null, at: Point | null, base?: string): string | void => {
    const list =
      at && !setPickRef.current ? framesRef.current.map((f) => (f.id === activeRef.current ? { ...f, source: (layers && base) || sourceRef.current } : f)) : [];
    const from = list.filter((f) => (layers ? f.id === activeRef.current : ids.includes(f.id)));
    // A plain layer over an instance's slot: the slot lights up, that's where it goes.
    setOverSlot(at && from.length === 1 ? slotFor(list, from[0], layers, at) : null);
    if (!at || !from.some((f) => f.source.includes('data-mvs-symbol'))) return setOverSet(null);
    const places = setPlaces(list);
    const keys = new Set(from.flatMap((f) => (layers ? [...wholeMains(f.source, layers)] : f.free ? [...mastersIn(f).keys()] : [])));
    const home = from[0].free ? '' : from[0].id;
    const spot = keys.size ? setAt(places, at) : null;
    setOverSet(spot ? `${spot.home} ${spot.key}` : null);
    // (The last one in a set waits for the end: with it gone, there'd be no box to come back to.)
    if (!keys.size || (spot && spot.home !== home) || places.some((s) => s.key !== spot?.key && s.mains.every((m) => keys.has(m.key)))) return;
    const next = rehome(list, keys, at).frames;
    if (next === list) return;
    // (Only what they're made of: where they are is the drag's own to say.)
    const made = new Map(next.map((f) => [f.id, f.source]));
    const put = (all: StudioFrame[]) => all.map((f) => (made.has(f.id) && made.get(f.id) !== f.source ? { ...f, source: made.get(f.id)! } : f));
    framesRef.current = put(framesRef.current);
    setFrames(put);
    const mine = made.get(activeRef.current);
    if (mine && mine !== sourceRef.current) {
      sourceRef.current = mine;
      setSource(mine);
    }
    return mine;
  }, []);
  /** Artboards and free layers let go after a drag: into an artboard, a set, or out of one, like Figma. */
  const framesDropped = useCallback(
    (ids: string[], at?: Point, copied?: boolean) => {
      const list = syncedFrames();
      const mine = list.filter((f) => ids.includes(f.id) && f.free);
      if (!at || !mine.length) return settleFree(ids);
      const whole = setPickRef.current;
      if (!whole && mine.length === 1 && ids.length === 1 && dropInSlot(list, mine[0].id, at)) return;
      let next = list;
      const places = list.some((f) => f.source.includes('data-mvs-symbol')) ? setPlaces(list) : [];
      if (copied && !whole) {
        // A variant ⌥-dragged inside its set: another variant, like Figma's; anywhere else it's an instance.
        const spot = setAt(places, at);
        const taken = spot?.mains.map((m) => m.values) ?? [];
        for (const f of mine) {
          const key = f.source.match(/data-mvs-instance="([^"]*)"/)?.[1];
          const main = spot && !spot.home ? spot.mains.find((m) => m.key === key) : undefined;
          const origin = main && list.find((x) => x.id === main.frame);
          if (!main || !origin) continue;
          const source = variantCopy(origin.source, main.key, taken);
          taken.push(...(setPlaces([{ ...f, source }])[0]?.mains.map((m) => m.values) ?? []));
          next = next.map((x) => (x.id === f.id ? { ...x, source } : x));
        }
      } else if (!whole && places.length + next.length) {
        const keys = new Set(mine.flatMap((f) => [...mastersIn(f).keys()]));
        if (keys.size) next = rehome(next, keys, at).frames;
      }
      if (next !== list) putFrames(next);
      // Several layers go into the artboard under the pointer together.
      const over = [...next].reverse().find((f) => {
        const s = iconSize(f.source);
        return !f.free && at[0] >= f.x && at[0] <= f.x + s.w && at[1] >= f.y && at[1] <= f.y + s.h;
      });
      const inSet = !whole && setAt(setPlaces(next), at);
      if (!over || mine.length < (whole ? 1 : 2) || mine.length !== ids.length || (inSet && !inSet.home)) return settleFree(ids);
      let target = over;
      for (const f of next.filter((x) => ids.includes(x.id))) {
        const out = carryLayers(
          f,
          parseSvg(f.source).shapes.map((n) => n.id),
          target,
        );
        if (!out) return settleFree(ids);
        target = { ...target, source: nameLayers(out.source) };
      }
      const had = parseSvg(over.source).shapes.length;
      let done = next.filter((f) => !ids.includes(f.id)).map((f) => (f.id === target.id ? target : f));
      if (whole) done = moveBoxHome(done, whole, places, target.id);
      const open = done.find((f) => f.id === target.id)!;
      const fresh = parseSvg(open.source).shapes.slice(had);
      loadFrame(open, done, { ids: fresh.map((n) => n.id), point: null });
      if (whole) pickSet(whole.key, target.id);
    },
    [syncedFrames, settleFree, putFrames, loadFrame, pickSet, dropInSlot],
  );

  /**
   * A free layer hugs its drawing after every change (like a Figma layer, it has no box of its own), and one whose
   * drawing is gone is gone too. Waits for the pointer to come up, so a drag in progress never shifts under it.
   */
  const pressing = useRef(false);
  /** Where the last press was, on the screen. */
  const lastPress = useRef<Point | undefined>(undefined);
  /** A path being drawn with the pen or curve tool, or text being typed: the free layer waits until it's done. */
  const hugHold = useRef(false);
  /** Point editing is on: the free layer stays one piece until it ends. */
  const pointEditing = useRef(false);
  // A main changed by a drag: its instances elsewhere redraw when it's let go (part of the drag's step), like Figma's.
  useEffect(() => {
    if (!source.includes('data-mvs-symbol')) return;
    let t = 0;
    const run = () => {
      if (pressing.current) t = window.setTimeout(run, 60);
      else syncOtherInstances(sourceRef.current);
    };
    t = window.setTimeout(run, 0);
    return () => clearTimeout(t);
  }, [source, syncOtherInstances]);
  /** A free layer just opened to draw in (pen, text, a brush stroke): kept while empty, until its tool is put down. */
  const freshFree = useRef<{ id: string; tool: Tool } | null>(null);
  const hugNow = useCallback(() => {
    const f = framesRef.current.find((x) => x.id === activeRef.current);
    if (!f?.free || pressing.current || hugHold.current || pickedRef.current.length) return;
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
    // Several layers in it (a copy, a paste, an ungroup): each becomes a free layer of its own, like Figma's canvas.
    const parts = pointEditing.current ? null : splitFree({ ...f, source: src }, sel0.ids);
    if (parts) {
      const list = syncedFrames().flatMap((x) => (x.id === f.id ? parts.frames : [x]));
      const mine = parts.picked.length === 1 ? parts.picked[0] : null;
      loadFrame(mine?.frame ?? parts.picked[0]?.frame ?? parts.frames[parts.frames.length - 1], list, mine ? { ids: mine.ids, point: null } : EMPTY_SELECTION);
      if (parts.picked.length > 1) setPicked(parts.picked.map((p) => p.frame.id));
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
    const down = (e: PointerEvent) => {
      pressing.current = true;
      lastPress.current = [e.clientX, e.clientY];
    };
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
    fadeTo(() => router.push(`/studio/icon/${created.id}`));
  };

  const shareUrl = () => `${window.location.origin}${studioHref(sourceRef.current, name)}`;
  /**
   * Share: a link that opens a copy of the whole file (every page and artboard). The unsaved edits go in first; a
   * file too big for an address falls back to a link to the open artboard, and says so.
   */
  const shareFile = async () => {
    const text = (async () => {
      if (await bring()) await new Promise((r) => setTimeout(r, 50)); // (every page, then saved with them)
      await saveNowRef.current();
      const f = await wholeFile(file.owner, file.id).catch(() => null);
      const href = f ? await fileHref(f) : null;
      return href
        ? { url: `${window.location.origin}${href}`, note: 'Link copied — it opens a copy of this file' }
        : { url: shareUrl(), note: 'Link copied — the file is too big for a link, so it opens this artboard' };
    })();
    try {
      // The clipboard write starts in the click (Safari asks for that); the text arrives when it's ready.
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t.url], { type: 'text/plain' })) })]);
      flash((await text).note);
    } catch {
      const t = await text;
      void copy(t.url, t.note);
    }
  };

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
  /** A loose component set picked as one: its box and all its variants, like Figma's. */
  const looseSetSvg = useCallback(
    (names?: 'keep') => {
      const whole = setPickRef.current;
      const set = whole && !whole.home && setPlaces(syncedFrames()).find((x) => x.key === whole.key && !x.home);
      if (!set) return null;
      const [x1, y1, x2, y2] = setArea(set);
      const mine = syncedFrames().filter((f) => set.mains.some((m) => m.frame === f.id));
      const list = mine.map((f) => ({ id: f.id, source: f.source, x: f.x, y: f.y, ...iconSize(f.source), free: f.free }));
      return { svg: canvasSvg(list, [x1, y1, x2 - x1, y2 - y1], names, 'none', [set]), vw: x2 - x1, vh: y2 - y1 };
    },
    [syncedFrames],
  );
  const pickedDoc = useCallback(() => {
    const loose = looseSetSvg();
    if (loose) return parseSvg(loose.svg);
    const own = sel.ids.length ? shapesToSvg(sourceRef.current, sel.ids) : null;
    if (!own) return parseSvg(sourceRef.current);
    // (A set's own look goes out with the whole set, not with one of its variants.)
    return parseSvg(setPickRef.current ? own : own.replace(new RegExp(` ${SET_LOOK}="[^"]*"`, 'g'), ''));
  }, [sel, looseSetSvg]);
  const pickedSvg = useCallback((names?: 'keep') => exportSvg(pickedDoc(), { names }), [pickedDoc]);
  /** ⇧⌘C: a PNG of the picked shapes (or the icon), 512px, to paste into chats, docs or design apps. */
  /** The picked shapes alone (or the icon), cropped to them with their strokes, like Figma's layer copies and exports. */
  const croppedSvg = useCallback(
    (names?: 'keep') => {
      const d = parseSvg(sourceRef.current);
      // A slice, like Figma's: everything in the artboard that falls inside it.
      const slice = sel.ids.length === 1 && isSlice(d.nodes[sel.ids[0]]);
      if (slice) {
        const s = selectionBounds(d, sel.ids);
        const open = framesRef.current.find((f) => f.id === activeRef.current);
        if (s && open) {
          // Whatever is under it on the canvas, from the back: artboards, then loose layers.
          const [ox, oy, ow] = viewBoxOf(d);
          const k = iconSize(d.source).w / ow;
          const box: [number, number, number, number] = [open.x + (s[0] - ox) * k, open.y + (s[1] - oy) * k, (s[2] - s[0]) * k, (s[3] - s[1]) * k];
          const all = framesRef.current.map((f) => {
            const source = f.id === open.id ? sourceRef.current : f.source;
            return { id: f.id, source, x: f.x, y: f.y, ...iconSize(source), free: f.free };
          });
          return { svg: canvasSvg([...all.filter((f) => !f.free), ...all.filter((f) => f.free)], box, names, pageBg ?? stageColour()), vw: box[2], vh: box[3] };
        }
      }
      const loose = looseSetSvg(names);
      if (loose) return loose;
      const whole = setPickRef.current;
      const set = whole && setPlaces(syncedFrames()).find((x) => x.key === whole.key && x.home === whole.home);
      let svg = pickedSvg(names);
      let [, , vw, vh] = viewBoxOf(d);
      // The picked shapes alone, cropped to them (their strokes included), like Figma's.
      const area = set && set.fromPage(setArea(set));
      const b = area ?? (sel.ids.length ? selectionBounds(d, sel.ids) : null);
      if (b) {
        const pad = area
          ? 0
          : Math.max(
              0,
              ...sel.ids.map((id) => {
                const n = d.nodes[id];
                return n ? strokeReach(d, n) : 0;
              }),
              // Their blurs and shadows come along whole, like Figma's.
              slice
                ? 0
                : effectReach(
                    svg,
                    sel.ids.some((id) => d.nodes[id] && attr(d.nodes[id], BRUSH_ATTR) !== undefined),
                  ),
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
    },
    [pickedSvg, looseSetSvg, sel, pageBg, syncedFrames],
  );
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
  // Its gradients and blend mode: each shape they're pasted on gets a gradient of its own, in any artboard.
  const copiedPaint = useRef<{ fill: Gradient | null; stroke: Gradient | null; blend: BlendMode }>({ fill: null, stroke: null, blend: 'normal' });
  const [hasLook, setHasLook] = useState(false);
  const copyLook = useCallback(() => {
    const n = doc.nodes[sel.ids[0]];
    if (!n) return;
    copiedLook.current = {
      ...Object.fromEntries(LOOK_ATTRS.map((k) => [k, inherited(doc, n, k) ?? null])),
      opacity: attr(n, 'opacity') ?? null,
      // Its effects come along too, like Figma's.
      [LIVE_ATTR]: SHAPE_TAGS.has(n.tag) ? (attr(n, LIVE_ATTR) ?? null) : null,
    };
    copiedPaint.current = { fill: gradientOf(doc, n, 'fill'), stroke: gradientOf(doc, n, 'stroke'), blend: blendOf(n) };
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
    const paint = copiedPaint.current;
    const attrs: Record<string, string | null> = { ...look, fill: brought.fill };
    if (!look[LIVE_ATTR]) Object.assign(attrs, { filter: null, [FX_ATTR]: null });
    for (const prop of ['fill', 'stroke'] as const) if (paint[prop]) delete attrs[prop];
    let next = setAttrsOn(brought.source, [...ids], attrs);
    for (const prop of ['fill', 'stroke'] as const) if (paint[prop]) next = setGradient(next, [...ids], paint[prop], prop);
    commit(setBlend(next, [...ids], paint.blend));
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

  /** Delete; on points it leaves a gap, and `heal` (⇧⌫) keeps the path joined, both like Figma. */
  const removePicked = useCallback(
    (heal = false) => {
      fixBoxes();
      if (sel.points) {
        commit(heal ? deletePoints(sourceRef.current, sel.points) : cutPoints(sourceRef.current, sel.points));
        setSelection({ ids: [...new Set(sel.points.map((p) => p.id))], point: null });
      } else if (sel.point) {
        commit(heal ? deletePoint(sourceRef.current, sel.point.id, sel.point.key) : cutPoints(sourceRef.current, [sel.point]));
        setSelection({ ids: [sel.point.id], point: null });
      } else if (sel.ids.length) {
        // Like Figma: layers inside an instance are hidden, not deleted (the instance keeps them, hidden).
        // (What's in a slot is the instance's own, and can go.)
        const src = ownSlots(sourceRef.current, sel.ids);
        const { remove: gone, hide } = deleteOrHide(parseSvg(src), sel.ids, sel.layer);
        const hidden = hide.length ? setAttrsOn(src, hide, { visibility: 'hidden' }) : src;
        const matched = alsoRef.current?.frame === activeRef.current && alsoRef.current.key === JSON.stringify(sel.ids) ? alsoRef.current.list : [];
        commit(gone.length ? deleteNodes(hidden, gone) : hidden);
        if (matched.length) {
          // The matching layers go too (the same undo step); a loose one left with nothing goes with it.
          const list = framesRef.current.flatMap((f) => {
            const m = matched.find((x) => x.frame === f.id);
            if (!m) return [f];
            const cut = deleteOrHide(parseSvg(f.source), m.ids);
            const shown = cut.hide.length ? setAttrsOn(f.source, cut.hide, { visibility: 'hidden' }) : f.source;
            const next = { ...f, source: refreshLive(cut.remove.length ? deleteNodes(shown, cut.remove) : shown) };
            return next.free && !parseSvg(next.source).shapes.length ? [] : [hugged(next)];
          });
          framesRef.current = list;
          setFrames(list);
          setAlso(null);
        }
        // A layer hidden inside an instance stays picked (its eye is off; Reset or ⇧⌘H bring it back), like Figma.
        setSelection(gone.length ? EMPTY_SELECTION : { ids: sel.ids, layer: sel.layer, point: null });
      } else if (sel.frame) {
        // The artboard itself is selected: Delete removes the icon, like deleting a Figma frame.
        deleteFrame();
      }
    },
    [sel, commit, deleteFrame, fixBoxes],
  );
  const remove = useCallback(() => removePicked(), [removePicked]);
  const healPoints = useCallback(() => removePicked(true), [removePicked]);

  const canSplit = sel.ids.length === 1 && doc.nodes[sel.ids[0]]?.tag === 'path' && splitNode(source, sel.ids[0], sel.point?.key).source !== source;

  /** Starts (or, with null, ends) cropping a picture on the canvas: the shape becomes a window onto it. */
  const cropImage = useCallback(
    (id: number | null, layer: number | null = null, prop: PaintProp = 'fill') => {
      if (id === null) {
        cropRef.current = null;
        setCropping(null);
        return;
      }
      const d = parseSvg(sourceRef.current);
      const t = cropNodes(d, id, layer, prop);
      const f = t ? imageFillOf(d, t.pic) : null;
      const b = t ? cropBox(d, t.shape, prop) : null;
      if (!t || !f || !b) return;
      if (f.mode !== 'crop') commit(updateImageFill(sourceRef.current, t.pic.id, { mode: 'crop', crop: cropFor(f, b, picturePlacement(f, b)) }));
      cropRef.current = cropBase(sourceRef.current, id, layer, prop);
      setCropping({ id, layer, prop, frame: activeRef.current });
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
      const t = cropNodes(d, crop.id, crop.layer, crop.prop);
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
  // Cropping ends when the picture is let go (another pick, Esc, another artboard), like Figma's.
  // (The artboard's own picture crops while the artboard is picked.)
  const cropOnRoot = !!cropping && cropping.id === doc.root?.id && sel.ids.length === 0 && !!sel.frame;
  const cropOn = cropping && cropping.frame === activeId && ((sel.ids.length === 1 && sel.ids[0] === cropping.id) || cropOnRoot) ? cropping : null;
  const cropGhost = (() => {
    const t = cropOn ? cropNodes(doc, cropOn.id, cropOn.layer, cropOn.prop) : null;
    const n = t?.shape;
    const f = t ? imageFillOf(doc, t.pic) : null;
    const b = n && cropOn ? cropBox(doc, n, cropOn.prop) : null;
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
  /** What's behind the picked shape, for the picker's contrast check, and what kind of thing it is. */
  const contrastBack = useCallback(() => {
    const id = sel.ids[0];
    const words = id !== undefined ? textOf(doc.nodes[id]) : null;
    const theme = stageColour();
    const page = pageBg && /^#[0-9a-f]{6}/i.test(pageBg) ? pageBg.slice(0, 7) : theme;
    const px = words ? (words.size * iconSize(doc.source).w) / viewBoxOf(doc)[2] : 0;
    return {
      hex: id === undefined ? page : behind(doc, id, (n) => selectionBounds(doc, [n]), page),
      auto: words ? (px >= 24 ? ('large' as const) : ('normal' as const)) : ('graphics' as const),
    };
  }, [doc, sel, pageBg]);
  const imagePickFor = useRef<{ ids: number[]; letters?: string | null; layer?: number; prop?: PaintProp } | null>(null);
  /** A video chosen for a fill: the card to pick its frame in. */
  const videoRef = useRef<HTMLInputElement | null>(null);
  const [videoFor, setVideoFor] = useState<{ file: File; ids: number[]; letters?: string | null; layer?: number; prop?: PaintProp } | null>(null);
  /** A picture style waiting for its new picture (Replace, from the Colour styles list). */
  const stylePicFor = useRef<string | null>(null);
  /** One picture into shapes: pictures already there are replaced (their mode kept); the other shapes get one. */
  const fillShapesWith = useCallback(
    (picture: Blob, targets: number[], prop: PaintProp = 'fill') =>
      void imageLayerData(picture)
        .then(({ href, width, height }) => {
          if (prop === 'stroke') {
            const next = strokeWithImage(sourceRef.current, targets, href, { w: width, h: height });
            if (next !== sourceRef.current) commit(detachColourStyle(next, targets, 'stroke'));
            return;
          }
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
      onChoose: (ids: number | number[], letters?: string | null, layer?: number, prop?: PaintProp) => {
        imagePickFor.current = { ids: Array.isArray(ids) ? ids : [ids], letters, layer, prop };
        layerImageRef.current?.click();
      },
      onVideo: (ids: number | number[], letters?: string | null, layer?: number, prop?: PaintProp) => {
        imagePickFor.current = { ids: Array.isArray(ids) ? ids : [ids], letters, layer, prop };
        videoRef.current?.click();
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
      onCrop: (id: number | null, layer: number | null = null, prop: PaintProp = 'fill') => cropImage(id, layer, prop),
      cropping: cropOn?.id ?? null,
      croppingLayer: cropOn?.layer ?? null,
      croppingProp: cropOn?.prop ?? 'fill',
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
        const owner = host ? d.shapes.find((n) => attr(n, 'fill') === `url(#${host})` || attr(n, 'stroke') === `url(#${host})`) : undefined;
        a.download = `${(nameOf(d.nodes[id]) ?? (owner && nameOf(owner)) ?? 'Image').replace(/[\\/:*?"<>|]+/g, '-')}.${ext}`;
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

  const lastCopy = useRef<{ from: Point; key: string } | null>(null);
  const duplicate = useCallback(() => {
    // With the icon itself selected (its frame), ⌘D copies the whole icon, like duplicating a Figma frame.
    if (!sel.ids.length && sel.frame) return addFrame(true);
    if (!sel.ids.length) return;
    const whole = setPickRef.current;
    if (whole && !whole.home) return duplicateFrames([activeRef.current]);
    if (whole) {
      // A set in an artboard: a set of its own beside it.
      const src = sourceRef.current;
      const s = setPlaces(syncedFrames()).find((x) => x.key === whole.key && x.home === whole.home);
      if (!s) return;
      const out = copySet(src, s, activeRef.current);
      commit(out.source);
      return pickSet(out.key, whole.home);
    }
    // A variant's copy is another variant of its set, like Figma's.
    const main = [...wholeMains(sourceRef.current, sel.ids)];
    if (main.length === 1 && setPlaces(syncedFrames()).some((s) => s.mains.some((m) => m.key === main[0]))) return addVariantRef.current?.();
    const result = duplicateOrInstance(sourceRef.current, sel.ids);
    // Figma's step and repeat: a copy that was moved, copied again, goes the same distance on.
    const now = parseSvg(sourceRef.current);
    const box = selectionBounds(now, sel.ids);
    const prev = lastCopy.current;
    const [dx, dy] = box && prev && prev.key === layerKey(now, sel.ids) ? [box[0] - prev.from[0], box[1] - prev.from[1]] : [0, 0];
    commit(dx || dy ? translateNodes(result.source, result.select ?? [], dx, dy) : result.source);
    const made = result.select ?? [];
    setSelection({ ids: made, point: null });
    lastCopy.current = box ? { from: [box[0], box[1]], key: layerKey(parseSvg(sourceRef.current), made) } : null;
  }, [sel, commit, addFrame, syncedFrames, pickSet, duplicateFrames]);
  // An ⌥-drag made the copies: the next ⌘D repeats that distance.
  const onCopied = useCallback((from: Point) => {
    freshCopy.current = true;
    setTimeout(() => {
      lastCopy.current = { from, key: layerKey(parseSvg(sourceRef.current), selectionRef.current.ids) };
      // (Once a free layer's copy has become a layer of its own.)
    }, 60);
  }, []);

  const toPath = useCallback(() => {
    const src = pinTurnedPictures(sourceRef.current, sel.ids);
    const next = convertToPath(src, sel.ids);
    if (next !== src) commit(next);
  }, [sel, commit]);
  /** Figma's number keys: 5 is 50% opacity, 0 is 100%; two pressed quickly make one number (2 then 5 is 25%, 0 0 is 0%). */
  const lastDigit = useRef<{ d: string; at: number } | null>(null);
  const opacityKey = useCallback(
    (d: string) => {
      if (!sel.ids.length) return;
      const prev = lastDigit.current;
      const now = Date.now();
      const pair = prev && now - prev.at < 600 ? prev.d + d : null;
      lastDigit.current = pair ? null : { d, at: now };
      const pct = pair ? Number(pair) : d === '0' ? 100 : Number(d) * 10;
      commit(setAttrsOn(sourceRef.current, sel.ids, { opacity: pct >= 100 ? null : String(pct / 100) }), 'opacity');
    },
    [sel, commit],
  );
  /** Figma's ⇧X: each picked shape's fill and stroke colours change places. */
  /** Figma's Remove fill (⌥/) and Remove stroke (⇧/). */
  const dropPaint = useCallback(
    (paint: 'fill' | 'stroke') => {
      const src = oneColour(sourceRef.current, sel.ids);
      commit(setAttrsOn(src, sel.ids, { [paint]: 'none', [`${paint}-opacity`]: null, [`data-mvs-${paint}-style`]: null, [VAR_ATTR[paint]]: null }));
    },
    [sel, commit],
  );
  const swapPaint = useCallback(() => {
    if (!sel.ids.length) return;
    let src = oneColour(sourceRef.current, sel.ids);
    for (const id of sel.ids) {
      const d = parseSvg(src);
      const n = d.nodes[id];
      if (!n) continue;
      const of = (k: string) => inherited(d, n, k) ?? null;
      const [fill, stroke] = [of('fill') ?? 'currentColor', of('stroke') ?? 'none'];
      src = setAttrsOn(src, [id], { fill: stroke, stroke: fill, 'fill-opacity': of('stroke-opacity'), 'stroke-opacity': of('fill-opacity') });
    }
    commit(src);
  }, [sel, commit]);
  const flip = useCallback((axis: 'h' | 'v') => commit(flipNodes(sourceRef.current, sel.ids, axis)), [sel, commit]);
  const turn = useCallback((degrees: number) => commit(rotateBy(sourceRef.current, sel.ids, degrees)), [sel, commit]);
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
  /**
   * Several free layers picked together (shapes on no artboard), like Figma: Group, Use as mask, a boolean and the like
   * bring them into one layer first, each staying where it is. One undo step. False when that isn't what's picked.
   */
  const onPickedLayers = useCallback(
    (work: (source: string, ids: number[]) => { source: string; select?: number[] }): boolean => {
      if (picked.length < 2) return false;
      const list = syncedFrames();
      const parts = list.filter((f) => picked.includes(f.id));
      if (parts.length < 2 || !parts.every((f) => f.free)) return false;
      const top = parts[parts.length - 1];
      const size = iconSize(top.source);
      let joined: StudioFrame = {
        ...top,
        source: `<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}" viewBox="${top.x} ${top.y} ${size.w} ${size.h}" overflow="visible"></svg>`,
      };
      // Bottom layer first, so what was on top stays on top.
      for (const f of parts) {
        const out = carryLayers(
          f,
          parseSvg(f.source).shapes.map((n) => n.id),
          joined,
        );
        if (!out) return false;
        joined = { ...joined, source: out.source };
      }
      const result = work(
        joined.source,
        parseSvg(joined.source).shapes.map((n) => n.id),
      );
      if (result.source === joined.source) return false;
      const target = { ...joined, source: result.source };
      record();
      loadFrame(
        target,
        list.filter((f) => f.id === top.id || !picked.includes(f.id)).map((f) => (f.id === top.id ? target : f)),
        { ids: result.select ?? [], point: null },
      );
      return true;
    },
    [picked, syncedFrames, record, loadFrame],
  );

  const join = useCallback(() => {
    if (!noImages()) return;
    if (onPickedLayers((src, ids) => joinNodes(pinTurnedPictures(src, ids), ids))) return;
    // A boolean group picked: Flatten makes it its result, one path (like Figma's ⌘E).
    // A turned picture keeps its angle in the path it becomes.
    const src = pinTurnedPictures(sourceRef.current, sel.ids);
    const d0 = parseSvg(src);
    const bg = boolGroupOf(d0, sel.ids);
    const result = bg && shapesWithin(d0, bg).every((id) => sel.ids.includes(id)) ? flattenBool(src, sel.ids) : joinNodes(src, sel.ids);
    if (result.source === src) return;
    commit(result.source);
    setSelection({ ids: result.select ?? [], point: null });
  }, [noImages, sel, commit, onPickedLayers]);

  const applyResult = useCallback(
    (result: { source: string; select?: number[] }, key: string | null = null) => {
      if (result.source === sourceRef.current) return;
      commit(result.source, key);
      // (An action may name a shape twice, as Offset rings can: each is picked once.)
      setSelection({ ids: [...new Set(result.select ?? [])], point: null });
    },
    [commit],
  );

  /** ⌘J joins two picked end points with a straight line; ⇧⌘J (Figma's Smooth join) with a curve that carries on both. */
  const joinPicked = useCallback(
    (smooth: boolean) => {
      if (sel.points?.length !== 2) return;
      const res = (smooth ? smoothJoin : joinEnds)(sourceRef.current, sel.points[0], sel.points[1]);
      if (!res) return flash('Pick the two open ends of a line');
      commit(res.source);
      setSelection({ ids: res.select ?? sel.ids, point: null });
    },
    [sel, commit, flash],
  );
  /** Figma's Rasterize selection: the picked layers become one picture (sharp: at least twice their size). */
  const rasterize = useCallback(async () => {
    const src = sourceRef.current;
    const frame = activeRef.current;
    const ids = sel.ids;
    if (!ids.length) return;
    const { svg, vw, vh } = croppedSvg();
    const box = /viewBox="([^"]*)"/
      .exec(svg)?.[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (box?.length !== 4) return;
    const k = Math.min(4096 / Math.max(vw, vh, 1), Math.max(2, 1024 / Math.max(vw, vh, 1)));
    const [w, h] = [Math.max(1, Math.round(vw * k)), Math.max(1, Math.round(vh * k))];
    try {
      const blob = await pngOf(svg, w, h);
      const href = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
      });
      // Changed while the picture was being made: leave it be.
      if (sourceRef.current !== src || activeRef.current !== frame) return;
      applyResult(swapForPicture(src, ids, href, { w, h }, box as [number, number, number, number]));
    } catch {
      flash('Could not make a picture of these layers');
    }
  }, [sel, croppedSvg, applyResult, flash]);

  const saveReference = useCallback(
    (next: Reference | null) => {
      setReferenceState(next);
      void updateFile(file.owner, file.id, { reference: next }, { touch: false });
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
      .then((r) => commit(setAttrsOn(oneColour(sourceRef.current, ids), ids, { fill: r.sRGBHex })))
      .catch(() => {});
  }, [sel, commit, flash]);

  // The layer list's handlers and icons stay the same object between edits, so it only redraws when it changes.
  const toggleVisible = useCallback(
    (id: number, visible: boolean, step?: string) => {
      // A shape in a boolean group: its eye leaves it out of the result (it is never drawn itself).
      const d0 = parseSvg(sourceRef.current);
      const parent = d0.nodes[d0.nodes[id]?.parent ?? -1];
      // A mask layer: its eye switches the mask off and on.
      if (attr(d0.nodes[id], MASKER_ATTR) !== undefined && parent) return commit(setMask(sourceRef.current, parent.id, { off: !visible }), step);
      if (boolOf(parent)) return commit(setAttrsOn(sourceRef.current, [id], { [BOOL_OFF_ATTR]: visible ? null : 'true' }), step);
      commit(setAttrsOn(sourceRef.current, [id], { visibility: visible ? null : 'hidden' }), step);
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
  const toggleLayerLock = useCallback((id: number, locked: boolean, step?: string) => commit(setLocked(sourceRef.current, [id], locked), step), [commit]);
  const moveLayers = useCallback(
    (ids: number[], target: number, place: Parameters<typeof moveNodesTo>[3], set?: string | null) => {
      fixBoxes();
      const d = parseSvg(sourceRef.current);
      const mains = wholeMains(
        sourceRef.current,
        ids.flatMap((id) => (d.nodes[id] ? shapesWithin(d, d.nodes[id]) : [])),
      );
      applyResult(moveNodesTo(sourceRef.current, ids, target, place));
      // Dragged in the list out of its set, or into one: the same as on the canvas.
      if (set !== undefined && mains.size) putFrames(rehome(syncedFrames(), mains, null, set).frames);
    },
    [applyResult, fixBoxes, putFrames, syncedFrames],
  );
  /** A layer dragged in Layers from one artboard to another, like Figma: beside or into a layer there, or on top (null). */
  const moveAcross = useCallback(
    (fromId: string, ids: number[], toId: string, target: number | null, place: Parameters<typeof moveNodesTo>[3], set?: string | null) => {
      fixBoxes();
      const list = syncedFrames();
      const from = list.find((f) => f.id === fromId);
      const to = list.find((f) => f.id === toId);
      if (!from || !to) return;
      const d0 = parseSvg(from.source);
      const shapes = ids.flatMap((id) => (d0.nodes[id] ? shapesWithin(d0, d0.nodes[id]) : []));
      const mains = set === undefined ? new Set<string>() : wholeMains(from.source, shapes);
      // A set carried whole keeps its box, in its new place's units.
      const places = set === undefined ? setPlaces(list) : [];
      const all0 = set === undefined ? wholeMains(from.source, shapes) : new Set<string>();
      const sets = places.filter((s) => s.mains.length && s.mains.every((m) => m.frame === fromId && all0.has(m.key)));
      const homed = (all: StudioFrame[]) =>
        mains.size
          ? rehome(all, mains, null, set).frames
          : sets.reduce((a, s) => (fromId === toId ? a : moveBoxHome(a, { key: s.key, off: boxOffset(s).off }, places, to.free ? '' : toId)), all);
      record();
      if (fromId === toId) {
        // Within an artboard that isn't open: it opens, changed.
        const moved = target === null ? { source: from.source, select: shapes } : moveNodesTo(from.source, ids, target, place);
        const next = { ...from, source: moved.source };
        const all = homed(list.map((f) => (f.id === fromId ? next : f)));
        return loadFrame(
          all.find((f) => f.id === fromId)!,
          all,
          { ids: moved.select ?? [], point: null },
        );
      }
      const pasted = carryLayers(from, shapes, to);
      if (!pasted?.select?.length) return;
      let src = pasted.source;
      // It stays where it is on the canvas; when that's outside the artboard, it takes the same place in it instead.
      const d1 = parseSvg(src);
      const [vx, vy, vw, vh] = viewBoxOf(d1);
      const b = selectionBounds(d1, pasted.select);
      const was = selectionBounds(d0, shapes);
      const [ox, oy, ow, oh] = viewBoxOf(d0);
      if (b && was && (b[2] < vx || b[0] > vx + vw || b[3] < vy || b[1] > vy + vh)) {
        const at = (v: number, o: number, size: number, base: number, room: number, len: number) =>
          base + Math.min(Math.max(((v - o) / size) * room, 0), Math.max(0, room - len));
        src = translateNodes(src, pasted.select, at(was[0], ox, ow, vx, vw, b[2] - b[0]) - b[0], at(was[1], oy, oh, vy, vh, b[3] - b[1]) - b[1]);
      }
      const placed = target === null ? { source: src, select: pasted.select } : moveNodesTo(src, pasted.select, target, place);
      const rest = deleteNodes(from.source, shapes);
      const gone = from.free && !parseSvg(rest).shapes.length;
      const next = homed(
        list
          .filter((f) => !(gone && f.id === fromId))
          .map((f) => (f.id === fromId ? { ...f, source: rest } : f.id === toId ? { ...f, source: placed.source } : f)),
      );
      loadFrame(
        next.find((f) => f.id === toId)!,
        next,
        { ids: placed.select ?? [], point: null },
      );
    },
    [syncedFrames, loadFrame, record, fixBoxes],
  );
  /** An artboard (or free layer) dragged above or below another in Layers. */
  const orderFrame = useCallback(
    (id: string | string[], target: string, above: boolean, set?: string | null) => {
      fixBoxes();
      const ids = Array.isArray(id) ? id : [id];
      const list = syncedFrames();
      const moving = list.filter((f) => ids.includes(f.id));
      const [moved] = moving;
      if (!moved || ids.includes(target)) return;
      const rest = list.filter((f) => !ids.includes(f.id));
      const i = rest.findIndex((f) => f.id === target);
      // Free layers are listed front first, artboards in the file's order.
      const at = moved.free ? (above ? i + 1 : i) : above ? i : i + 1;
      record();
      let next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
      const mains = new Set(moving.flatMap((f) => (f.free ? [...mastersIn(f).keys()] : [])));
      if (set !== undefined && mains.size) next = rehome(next, mains, null, set).frames;
      putFrames(next);
    },
    [syncedFrames, record, fixBoxes, putFrames],
  );
  const arrange = useCallback(
    (order: LayerOrder) => {
      const list = syncedFrames();
      const open = list.find((f) => f.id === activeRef.current);
      const loose = picked.length > 1 ? picked : open?.free && sel.ids.length && sel.ids.length === doc.shapes.length ? [open.id] : [];
      if (!loose.length || !loose.every((id) => list.find((f) => f.id === id)?.free)) {
        if (sel.ids.length) applyResult(reorderNodes(sourceRef.current, sel.ids, order));
        return;
      }
      // Free layers picked whole: they change places among the page's free layers.
      const all = list.filter((f) => f.free);
      const mine = (f: StudioFrame) => loose.includes(f.id);
      let next = [...all];
      if (order === 'front') next = [...all.filter((f) => !mine(f)), ...all.filter(mine)];
      else if (order === 'back') next = [...all.filter(mine), ...all.filter((f) => !mine(f))];
      else if (order === 'forward') {
        for (let i = next.length - 2; i >= 0; i--) if (mine(next[i]) && !mine(next[i + 1])) [next[i], next[i + 1]] = [next[i + 1], next[i]];
      } else for (let i = 1; i < next.length; i++) if (mine(next[i]) && !mine(next[i - 1])) [next[i], next[i - 1]] = [next[i - 1], next[i]];
      if (next.every((f, i) => f === all[i])) return;
      record();
      let i = 0;
      const frames2 = list.map((f) => (f.free ? next[i++] : f));
      framesRef.current = frames2;
      setFrames(frames2);
    },
    [sel, doc, picked, syncedFrames, record, applyResult],
  );
  const group = useCallback(() => {
    if (!onPickedLayers(groupNodes) && sel.ids.length) applyResult(groupNodes(sourceRef.current, sel.ids));
  }, [sel, applyResult, onPickedLayers]);
  /** The names components in this file have, so a new one gets the next number (Component 2). */
  const componentNames = useCallback(() => [...new Set(syncedFrames().flatMap((f) => [...mastersIn(f).values()].map((m) => m.name)))], [syncedFrames]);
  // Components, like Figma's: ⌥⌘K makes the selection a main component, ⌥⌘B detaches an instance.
  const createComponent = useCallback(() => {
    const make = (src: string, ids: number[]) => makeSymbol(src, ids, componentNames());
    if (!onPickedLayers(make) && sel.ids.length) applyResult(make(sourceRef.current, sel.ids));
  }, [sel, applyResult, onPickedLayers, componentNames]);
  /** Figma's Create multiple components: one from each picked layer. */
  const createComponents = useCallback(() => {
    const taken = componentNames();
    if (picked.length > 1) {
      const list = syncedFrames().map((f) => {
        if (!picked.includes(f.id)) return f;
        const { source } = makeSymbol(
          f.source,
          parseSvg(f.source).shapes.map((n) => n.id),
          taken,
        );
        taken.push(...[...mastersOf(source).values()].map((m) => m.name));
        return { ...f, source };
      });
      record();
      const open = list.find((f) => f.id === activeRef.current) ?? list[0];
      loadFrame(open, list);
      return setPicked(picked);
    }
    if (sel.ids.length) applyResult(makeSymbols(sourceRef.current, sel.ids, taken));
  }, [sel, picked, syncedFrames, record, loadFrame, applyResult, componentNames]);
  const createInstance = useCallback(() => {
    if (!sel.ids.length) return;
    // Next to the original, inside the artboard where it fits: right, below, left, above; else nudged over it.
    const d = parseSvg(sourceRef.current);
    const [vx, vy, vw, vh] = viewBoxOf(d);
    const unit = vw / 24;
    const b = selectionBounds(d, sel.ids);
    let at: [number, number] = [unit * 2, unit * 2];
    const free = framesRef.current.find((f) => f.id === activeRef.current && f.free);
    if (b && free) {
      // Out on the open canvas there's always room: just right of it, or of its set (an instance isn't one of the variants).
      const box = setPlaces(syncedFrames()).find((x) => !x.home && x.mains.some((m) => m.frame === free.id))?.page;
      at = [Math.ceil(box ? box[2] - (free.x + b[0] - vx) : b[2] - b[0]) + 24, 0];
    } else if (b) {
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
  }, [sel, applyResult, syncedFrames]);
  const detachInstance = useCallback(() => {
    if (!sel.ids.length) return;
    const d0 = parseSvg(sourceRef.current);
    const g = symbolOf(d0, sel.ids);
    const next = detachSymbol(sourceRef.current, sel.ids, externalMasters());
    if (next === sourceRef.current) return;
    commit(next);
    // The detached group stays picked (its place in the file is the same), like Figma.
    const d1 = parseSvg(next);
    if (g && d1.nodes[g.id]?.tag === 'g') setSelection({ ids: shapesWithin(d1, d1.nodes[g.id]), layer: g.id, point: null });
  }, [sel, commit, externalMasters]);
  /* ------------------------------------------------------- styles */

  /** Rewrites every artboard at once (one undo step): for a style change that reaches linked shapes everywhere. */
  const rewriteAll = useCallback(
    (fn: (source: string) => string, key: string | null, recorded = false) => {
      const list = syncedFrames();
      // Instances redraw from their (restyled) main components too.
      const all = list.map((f) => fn(f.source));
      const masters: Masters = libraryMasters(libsRef.current, new Map(all.flatMap((src) => [...mastersOf(src)])));
      const next = list.map((f, i) => ({ ...f, source: refreshSymbols(all[i], masters) }));
      // Linked layers on the other pages too, like Figma's.
      const away = pagesRef.current.map((p) => {
        if (p.id === pageRef.current) return p;
        const frames = p.frames.map((f) => {
          const source = fn(f.source);
          return source === f.source ? f : { ...f, source };
        });
        return frames.every((f, i) => f === p.frames[i]) ? p : { ...p, frames };
      });
      const awayChanged = away.some((p, i) => p !== pagesRef.current[i]);
      const inDrive = pagesRef.current.some((p) => p.away);
      if (!awayChanged && !inDrive && next.every((f, i) => f.source === list[i].source)) return;
      if (!recorded) record(key);
      if (inDrive) owedRef.current = [...owedRef.current, (f) => ({ ...f, source: fn(f.source) })];
      if (awayChanged) {
        pagesRef.current = away;
        setPagesState(away);
      }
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
  /** Changes the file's styles and, with `redraw`, every artboard's linked layers: one undo step, like Figma's. */
  const setStyles = useCallback(
    (kind: StyleKind, list: AnyStyle[], redraw?: ((source: string) => string) | null, key: string | null = null) => {
      record(key);
      const next = joinStyles({ ...stylesRef.current, [kind]: list } as FileStyles, libsRef.current);
      stylesRef.current = next;
      setStylesState(next);
      if (redraw) rewriteAll(redraw, null, true);
    },
    [record, rewriteAll],
  );
  // Saved with the file whenever they change (an undo too).
  const savedStyles = useRef(styles);
  useEffect(() => {
    if (styles === savedStyles.current) return;
    savedStyles.current = styles;
    void updateFile(
      file.owner,
      file.id,
      { colourStyles: localOnly(styles.colour), textStyles: localOnly(styles.text), effectStyles: localOnly(styles.effect) },
      { touch: false },
    );
  }, [styles, file]);

  /* Layout guide styles, like Figma's: saved with the file; the artboards using one are linked to it. */
  const keepGridStyles = (list: GridStyle[]) => {
    setGridStyles(list);
    void updateFile(file.owner, file.id, { gridStyles: list }, { touch: false });
  };
  const gridsFor = (style: GridStyle, src: string) => {
    const w = viewBoxOf(parseSvg(src))[2];
    return layoutValue(scaleLayout(parseLayout(style.value), w / style.w, w));
  };
  const putGridStyle = (style: GridStyle) => commit(setRootAttr(withLayout(sourceRef.current, gridsFor(style, sourceRef.current)), GRID_STYLE_ATTR, style.id));
  const linkedGrid = doc.root ? attr(doc.root, GRID_STYLE_ATTR) : undefined;
  const gridStyleTools: GridStyleTools = {
    list: gridStyles,
    linked: gridStyles.find((s) => s.id === linkedGrid) ?? null,
    onCreate: () => {
      const value = doc.root && attr(doc.root, LAYOUT_ATTR);
      if (!value) return;
      let n = 1;
      while (gridStyles.some((s) => s.name === `Grid style ${n}`)) n++;
      const style: GridStyle = { id: `grid${Date.now().toString(36)}`, name: `Grid style ${n}`, value, w: viewBoxOf(doc)[2] };
      keepGridStyles([...gridStyles, style]);
      putGridStyle(style);
    },
    onApply: (id) => {
      const style = gridStyles.find((s) => s.id === id);
      if (style) putGridStyle(style);
    },
    onUpdate: (id) => {
      const value = doc.root && attr(doc.root, LAYOUT_ATTR);
      const was = gridStyles.find((s) => s.id === id);
      if (!value || !was) return;
      const style = { ...was, value, w: viewBoxOf(doc)[2] };
      keepGridStyles(gridStyles.map((s) => (s.id === id ? style : s)));
      commit(setRootAttr(sourceRef.current, GRID_STYLE_ATTR, id));
      const uses = ` ${GRID_STYLE_ATTR}="${id}"`;
      rewriteAll((src) => (src.includes(uses) ? withLayout(src, gridsFor(style, src)) : src), null, true);
    },
    onRename: (id, to) => keepGridStyles(gridStyles.map((s) => (s.id === id ? { ...s, name: to } : s))),
    onDetach: () => commit(setRootAttr(sourceRef.current, GRID_STYLE_ATTR, null)),
    // (Its artboards keep their grids, as plain ones.)
    onDelete: (id) => keepGridStyles(gridStyles.filter((s) => s.id !== id)),
  };

  const styleTools = useMemo<StyleTools>(() => {
    const ids = sel.ids;
    const textsIn = (d: SvgDoc) => ids.filter((id) => d.nodes[id] && textOf(d.nodes[id]));
    const texts = textsIn(doc);
    const textLinks = new Set(texts.map((id) => attr(doc.nodes[id], TEXT_STYLE_ATTR) ?? ''));
    const noFont = (e: unknown) => flash(fontProblem(e));
    /** The picked layers using a style (a text style's font is loaded first). */
    const used = (source: string, kind: StyleKind, style: AnyStyle, paint: Paint, font?: Awaited<ReturnType<typeof loadFont>>) => {
      if (kind === 'effect') return applyEffectStyle(source, ids, style as EffectStyle);
      // (A new fill for a whole text is for every letter, also the ones in other colours.)
      if (kind === 'colour') return applyColourStyle(paint === 'fill' ? oneColour(source, ids) : source, ids, style as ColourStyle, paint);
      // A text style takes the place of the type settings' variables, like Figma's (the words keep theirs).
      const link = { [TEXT_STYLE_ATTR]: style.id, ...Object.fromEntries(TYPE_LINKS.map((k) => [k, null])) };
      let out = source;
      // Back to front, so earlier layers' places stay right as later ones change.
      for (const id of textsIn(parseSvg(out)).reverse()) {
        const t = textOf(parseSvg(out).nodes[id]);
        if (t && font) out = setAttrsOn(setText(out, id, font, withTextStyle(t, style as TextStyle)), [id], link);
      }
      return out;
    };
    const fontOf = (kind: StyleKind, style: AnyStyle) => (kind === 'text' ? loadFont((style as TextStyle).font) : Promise.resolve(undefined));
    return {
      colours: styles.colour,
      texts: styles.text,
      effects: styles.effect,
      fillStyle: ids.length ? colourStyleOf(doc, ids, 'fill') : null,
      strokeStyle: ids.length ? colourStyleOf(doc, ids, 'stroke') : null,
      textStyle: textLinks.size === 1 ? [...textLinks][0] || null : null,
      effectStyle: ids.length ? effectStyleOf(doc, ids) : null,
      hasSel: ids.length > 0,
      textPicked: texts.length > 0,
      draft: (kind, paint = 'fill') => {
        const base = { id: newStyleId(), name: '' };
        const n = ids.length ? doc.nodes[ids[0]] : undefined;
        if (kind === 'text') {
          const t = texts.length ? textOf(doc.nodes[texts[0]]) : null;
          return { ...base, ...textStyleOf(t ?? { ...DEFAULT_TEXT, text: '', size: 16 }) };
        }
        if (kind === 'effect') {
          const effects = styleEffectsOf(doc, ids);
          return { ...base, effects: effects.length ? effects : [{ kind: 'soft', dx: 0, dy: 4, r: 2, color: '#000000', opacity: 0.25 }] };
        }
        const pic = n && paint === 'fill' ? imageFillOf(doc, n) : null;
        if (pic) return { ...base, color: '#d9d9d9', picture: stylePictureOf(pic) };
        const grad = n ? gradientOf(doc, n, paint) : null;
        if (grad) return { ...base, color: grad.stops[0].color, gradient: { ...grad, stops: grad.stops.map((st) => ({ ...st, var: undefined })) } };
        // Several fills make a style with all of them, like Figma's.
        const fills = n && paint === 'fill' ? styleFillsOf(doc, n) : null;
        if (fills && fills.every((l) => l.fill !== 'currentColor')) {
          const plain = fills.length === 1 && fills[0].opacity >= 1 && !fills[0].hidden;
          return { ...base, color: topFill(fills), ...(plain ? {} : { fills }) };
        }
        const own = n ? inherited(doc, n, paint) : undefined;
        return { ...base, color: own && /^#[0-9a-f]{3,8}$/i.test(own) ? own.toLowerCase() : n ? '#000000' : '#d9d9d9' };
      },
      onCreate: (kind, style, use) => {
        void fontOf(kind, style)
          .then((font) => {
            setStyles(kind, [...stylesRef.current[kind], style]);
            if (use && ids.length) {
              // The same undo step: the new style and the layers now using it.
              joinStep.current = true;
              commit(used(sourceRef.current, kind, style, use === true ? 'fill' : use, font));
              joinStep.current = false;
            }
          })
          .catch(noFont);
      },
      onSave: (kind, style) => {
        const old = stylesRef.current[kind].find((s) => s.id === style.id);
        if (!old) return;
        if (old.lib) return flash(`This style is from “${old.lib.name}”. Change it there`);
        const list = () => stylesRef.current[kind].map((s) => (s.id === style.id ? style : s));
        // Quick changes to the same setting (a colour dragged) join one undo step; another setting, or a paint or
        // effect added, starts a new one.
        const parts = Object.entries(style).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((old as Record<string, unknown>)[k]));
        const key = `style:${style.id}:${parts.map(([k, v]) => k + (Array.isArray(v) ? v.length : '')).join()}`;
        const look = (s: AnyStyle) => JSON.stringify({ ...s, name: '', description: '' });
        if (look(old) === look(style)) return setStyles(kind, list(), null, key);
        if (kind !== 'text') return setStyles(kind, list(), restyler(kind, old, style), key);
        void bring()
          .then((ok) => (ok ? textRestyler(style as TextStyle, [...syncedFrames(), ...pagesRef.current.flatMap((p) => p.frames)]) : null))
          .then((redraw) => redraw && setStyles(kind, list(), redraw, key))
          .catch(noFont);
      },
      onRemove: (kind, ids_) => {
        // (A library's go with the library.)
        const gone = ids_.filter((id) => !stylesRef.current[kind].find((s) => s.id === id)?.lib);
        if (!gone.length) return;
        // The layers keep their look; only the link goes, like Figma.
        const name = kind === 'colour' ? '(?:fill|stroke)' : kind;
        const link = new RegExp(`\\s+data-mvs-${name}-style="(?:${gone.join('|')})"`, 'g');
        setStyles(
          kind,
          stylesRef.current[kind].filter((s) => !gone.includes(s.id)),
          (src) => relinkLetters(src.replace(link, ''), 's', (_n, id) => (kind === 'colour' && gone.includes(id) ? null : undefined)),
        );
      },
      onApply: (kind, id, paint = 'fill') => {
        const style = stylesRef.current[kind].find((s) => s.id === id);
        if (!style || !ids.length) return;
        void fontOf(kind, style)
          .then((font) => commit(used(sourceRef.current, kind, style, paint, font)))
          .catch(noFont);
      },
      onDetach: (kind, paint = 'fill') => {
        if (!ids.length) return;
        const src = sourceRef.current;
        commit(
          kind === 'effect'
            ? applyEffectStyle(src, ids, null)
            : kind === 'colour'
              ? detachColourStyle(src, ids, paint)
              : setAttrsOn(src, texts, { [TEXT_STYLE_ATTR]: null }),
        );
      },
      onArrange: (kind, list) => setStyles(kind, list),
      onSelectUses: (kind, id) => {
        const names = kind === 'colour' ? [STYLE_ATTR.fill, STYLE_ATTR.stroke] : [kind === 'text' ? TEXT_STYLE_ATTR : EFFECT_STYLE_ATTR];
        const uses = (src: string) => {
          const d = parseSvg(src);
          return [...new Set(d.nodes.filter((n) => names.some((k) => attr(n, k) === id)).flatMap((n) => (n.tag === 'g' ? shapesWithin(d, n) : [n.id])))];
        };
        const here = uses(sourceRef.current);
        if (here.length) return setSelection({ ids: here, point: null });
        const list = syncedFrames();
        const other = list.find((f) => uses(f.source).length);
        if (!other) return flash('No layers use this style');
        loadFrame(other, list, { ids: uses(nameLayers(other.source)), point: null });
      },
      onReplacePicture: (id) => {
        stylePicFor.current = id;
        layerImageRef.current?.click();
      },
    };
  }, [doc, sel, styles, setStyles, syncedFrames, loadFrame, commit, flash, bring]);

  /* ---------------------------------------------------- colour variables */

  /**
   * A change to the variables (one undo step, like any edit): every artboard's bound fills and strokes redraw in the
   * new values, instances from their redrawn mains.
   */
  const setVariables = useCallback(
    (asked: Variables, key: string | null = null) => {
      if (asked === varsRef.current) return;
      // (What a library brought changes only through the library.)
      const next = joinVariables(asked, libsRef.current);
      record(key);
      varsRef.current = next;
      setVariablesState(next);
      const list = syncedFrames();
      const all = list.map((f) => refreshVariables(f.source, next));
      const masters: Masters = libraryMasters(libsRef.current, new Map(all.flatMap((src) => [...mastersOf(src)])));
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
    if (variables === savedVars.current) return;
    savedVars.current = variables;
    void updateFile(file.owner, file.id, { variables: localVariables(variables) }, { touch: false });
  }, [variables, file]);
  const savedMore = useRef({ brushes, libs });
  useEffect(() => {
    if (brushes === savedMore.current.brushes && libs === savedMore.current.libs) return;
    savedMore.current = { brushes, libs };
    void updateFile(file.owner, file.id, { brushes: localOnly(brushes), libraries: libs }, { touch: false });
  }, [brushes, libs, file]);

  /* ----------------------------------------------- libraries and brushes */

  /** What this file would publish now: everything of its own, on every page. */
  const makeFileLibrary = useCallback(
    () =>
      makeLibrary(
        { id: file.id, name: fileName.trim() || 'Untitled' },
        {
          styles: stylesRef.current,
          variables: varsRef.current,
          brushes: brushesRef.current,
          sources: [...syncedFrames(), ...pagesRef.current.filter((p) => p.id !== pageRef.current).flatMap((p) => p.frames)].map((f) => f.source),
        },
      ),
    [file, fileName, syncedFrames],
  );
  /** The libraries this file uses from now on (added, removed or updated): linked layers take their new looks, one undo step. */
  const applyLibraries = useCallback(
    async (next: Library[]) => {
      if (!(await bring())) return;
      const now = joinStyles(stylesRef.current, next);
      const redraws: ((src: string) => string)[] = [];
      const everywhere = [...syncedFrames(), ...pagesRef.current.flatMap((p) => p.frames)];
      try {
        for (const kind of ['colour', 'text', 'effect'] as const)
          for (const s of now[kind] as AnyStyle[]) {
            const old = s.lib && (stylesRef.current[kind] as AnyStyle[]).find((x) => x.id === s.id);
            if (!old || JSON.stringify(old) === JSON.stringify(s)) continue;
            redraws.push(kind === 'text' ? await textRestyler(s as TextStyle, everywhere) : restyler(kind, old, s));
          }
      } catch (e) {
        return flash(fontProblem(e));
      }
      record();
      libsRef.current = next;
      setLibs(next);
      stylesRef.current = now;
      setStylesState(now);
      const vars = joinVariables(varsRef.current, next);
      varsRef.current = vars;
      setVariablesState(vars);
      const made = joinBrushes(brushesRef.current, next);
      brushesRef.current = made;
      setBrushesState(made);
      rewriteAll(
        (src) =>
          refreshVariables(
            refreshLive(
              refreshVariables(
                redraws.reduce((s, f) => f(s), src),
                vars,
              ),
            ),
            vars,
          ),
        null,
        true,
      );
    },
    [record, rewriteAll, syncedFrames, flash, bring],
  );
  const { fresh: freshLibs } = useLibraryNews(file.owner, libs);
  /** Libraries: what this file would publish is on every page of it. */
  const openLibs = useCallback(() => void bring().then((ok) => ok && setLibsOpen(true)), [bring]);
  const updateLibraries = useCallback(
    (list: Library[]) => {
      void applyLibraries(libsRef.current.map((l) => list.find((x) => x.id === l.id) ?? l));
      flash(list.length === 1 ? `Updated from “${list[0].name}”` : 'Libraries updated');
    },
    [applyLibraries, flash],
  );
  const setBrushes = useCallback(
    (list: OwnBrush[], key: string | null = null) => {
      record(key);
      const next = joinBrushes(list, libsRef.current);
      brushesRef.current = next;
      setBrushesState(next);
    },
    [record],
  );
  /** Figma's Create brush: the picked layers become a brush for strokes, stretched along them or scattered on them. */
  const createBrush = useCallback(
    async (how: 'stretch' | 'scatter') => {
      if (!sel.ids.length) return;
      try {
        const art = await brushArt(sourceRef.current, sel.ids, how);
        if (!art) return flash('Pick a shape with a fill or stroke');
        if (art.length > 40000) return flash('Too detailed for a brush. Simplify it first');
        const first = parseSvg(sourceRef.current).nodes[sel.ids[0]];
        const base = (first && nameOf(first)) || 'Brush';
        const taken = new Set(brushesRef.current.map((b) => b.name));
        let brushName = base;
        for (let k = 2; taken.has(brushName); k++) brushName = `${base} ${k}`;
        setBrushes([...brushesRef.current, { id: newStyleId(), name: brushName, kind: how, art }]);
        flash(`Brush “${brushName}” made. Pick it in a stroke's Brush list`);
      } catch {
        flash('Could not make a brush of that');
      }
    },
    [sel, setBrushes, flash],
  );
  const brushTools = useMemo(
    () => ({
      list: brushes,
      onRename: (id: string, to: string) =>
        setBrushes(
          brushesRef.current.map((b) => (b.id === id ? { ...b, name: to } : b)),
          `brush:${id}`,
        ),
      onRemove: (id: string) => setBrushes(brushesRef.current.filter((b) => b.id !== id)),
    }),
    [brushes, setBrushes],
  );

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
        commit(bindVariable(id && paint === 'fill' ? oneColour(sourceRef.current, at) : sourceRef.current, at, id, paint, varsRef.current));
      },
      onDetach: (paint, only) => commit(detachVariable(sourceRef.current, only ?? ids, paint)),
      onCreate: (paint, collection, name, colour, only) => {
        const at = only ?? ids;
        const made = addVariable(varsRef.current, colour, { collection, name });
        setVariables(made.model, null);
        // The same undo step: the new variable and the shapes now using it.
        if (at.length) {
          const next = bindVariable(paint === 'fill' ? oneColour(sourceRef.current, at) : sourceRef.current, at, made.id, paint, made.model);
          sourceRef.current = nameLayers(next);
          setSource(sourceRef.current);
        }
        flash(`Created variable “${name}”`);
        return made.id;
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
      onCreateValue: (value, type, name) => {
        const made = addVariable(varsRef.current, value, { type, name });
        setVariables(made.model, null);
        flash(`Created variable “${name}”`);
        // The field follows it right after: one undo step.
        joinStep.current = true;
        queueMicrotask(() => (joinStep.current = false));
        return made.id;
      },
      onOpen: () => setVarsOpen(true),
      onSetMode: (collection, mode, nodeId) =>
        commit(nodeId === undefined ? setArtboardMode(sourceRef.current, collection, mode) : setNodeMode(sourceRef.current, nodeId, collection, mode)),
    };
  }, [doc, sel, source, variables, commit, setVariables, flash]);

  // A font a variable names has loaded: the texts that follow it are drawn in it (not an undo step).
  useEffect(
    () =>
      onFontReady(() => {
        const list = syncedFrames();
        const next = list.map((f) => ({ ...f, source: refreshVariables(f.source, varsRef.current) }));
        if (next.every((f, i) => f.source === list[i].source)) return;
        framesRef.current = next;
        setFrames(next);
        const active = next.find((f) => f.id === activeRef.current);
        if (active && active.source !== sourceRef.current) {
          sourceRef.current = active.source;
          setSource(active.source);
        }
      }),
    [syncedFrames],
  );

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
  /** The instance Go to main component was used on: Return to instance goes back to it. */
  const [cameFrom, setCameFrom] = useState<{ page: string; frame: string; order: number; key: string } | null>(null);
  const returnToInstance = () => {
    if (!cameFrom) return;
    setCameFrom(null);
    if (cameFrom.page !== pageRef.current) openPage(cameFrom.page);
    if (!framesRef.current.some((f) => f.id === cameFrom.frame)) return flash('That instance is gone');
    if (cameFrom.frame !== activeRef.current) activateFrame(cameFrom.frame);
    const d = parseSvg(sourceRef.current);
    const g = d.nodes.filter((n) => attr(n, 'data-mvs-instance') !== undefined)[cameFrom.order];
    if (g) setSelection({ ids: shapesWithin(d, g), point: null });
  };
  const goToMain = useCallback(async () => {
    const d = parseSvg(sourceRef.current);
    const inst = symbolOf(d, sel.ids);
    const instKey = inst && attr(inst, 'data-mvs-instance');
    if (inst && instKey)
      setCameFrom({
        page: pageRef.current,
        frame: activeRef.current,
        order: d.nodes.filter((n) => attr(n, 'data-mvs-instance') !== undefined).indexOf(inst),
        key: instKey,
      });
    const here = mainOf(d, sel.ids);
    if (here) return setSelection({ ids: shapesWithin(d, here), point: null });
    const g = symbolOf(d, sel.ids);
    const key = g ? attr(g, 'data-mvs-instance') : undefined;
    const frame = key ? framesRef.current.find((f) => f.id !== activeRef.current && mastersIn(f).has(key)) : undefined;
    if (!frame) {
      const lib = key ? libsRef.current.find((l) => l.components.some((c) => c.key === key)) : undefined;
      if (lib) return flash(`The main component is in “${lib.name}”`);
      const holder = () => (key ? pagesRef.current.find((p) => p.id !== pageRef.current && p.frames.some((f) => mastersIn(f).has(key))) : undefined);
      // (It may be on a page that's only in Drive so far.)
      if (key && !holder() && !(await bring())) return;
      const page = holder();
      if (!page || !key) return flash('Main component not found');
      // On another page: that page opens at it.
      openPage(page.id);
      const at = framesRef.current.find((f) => mastersIn(f).has(key));
      if (at) activateFrame(at.id);
    } else activateFrame(frame.id);
    const d2 = parseSvg(sourceRef.current);
    const main = d2.nodes.find((n) => attr(n, 'data-mvs-symbol') === key);
    if (main) setSelection({ ids: shapesWithin(d2, main), point: null });
  }, [sel, activateFrame, openPage, flash, bring]);
  const resetInstanceSel = useCallback(
    () => sel.ids.length && commit(resetInstance(sourceRef.current, sel.ids, externalMasters())),
    [sel, commit, externalMasters],
  );
  /** Figma's Push changes to main component: the main (here or on another artboard) takes the instance's changes. */
  const pushToMainSel = useCallback(() => {
    const mine = drawnOf(sourceRef.current, sel.ids, externalMasters());
    if (!mine) return;
    const inst = parseSvg(sourceRef.current);
    const has = (src: string) => mastersOf(src).has(mine.key);
    if (has(sourceRef.current)) {
      // (This instance has nothing of its own left: the main draws the same now.)
      const order = inst.nodes.filter((n) => attr(n, 'data-mvs-instance') !== undefined).indexOf(symbolOf(inst, sel.ids)!);
      const next = pushToMain(sourceRef.current, mine.key, mine.inner);
      const d = parseSvg(next);
      const g = d.nodes.filter((n) => attr(n, 'data-mvs-instance') !== undefined)[order];
      return commit(g ? resetInstance(next, shapesWithin(d, g), externalMasters()) : next);
    }
    const list = syncedFrames();
    const home = list.find((f) => has(f.source));
    const here = list.find((f) => f.id === activeRef.current);
    if (!home && libsRef.current.some((l) => l.components.some((c) => c.key === mine.key))) return flash('The main component is in a library. Change it there');
    if (!home || !here) return flash('Main component not found');
    const source = pushToMain(home.source, mine.key, mine.inner);
    const masters = mastersOf(source);
    record();
    const next = list.map((f) =>
      f.id === home.id
        ? { ...f, source }
        : f.id === here.id
          ? { ...f, source: resetInstance(f.source, sel.ids, masters) }
          : { ...f, source: refreshSymbols(f.source, masters) },
    );
    loadFrame(
      next.find((f) => f.id === here.id)!,
      next,
    );
  }, [sel, commit, externalMasters, syncedFrames, record, loadFrame, flash]);
  const [finding, setFinding] = useState(false);
  /** Find and replace: the words change in every text given, on any artboard, in one undo step. */
  const replaceTexts = useCallback(
    async (found: FoundText[], rules: FindRules) => {
      try {
        const list = syncedFrames();
        let left = 0; // (their font isn't on this computer)
        const next = await Promise.all(
          list.map(async (f) => {
            let source = f.source;
            // Last first: a changed text can add or drop nodes after it.
            for (const hit of found.filter((x) => x.frame === f.id).sort((a, b) => b.id - a.id)) {
              const t = textOf(parseSvg(source).nodes[hit.id]);
              const font = t && (await loadTextFonts(t).catch((e) => (e instanceof MissingFontError ? null : Promise.reject(e))));
              if (font) source = setText(source, hit.id, font, retext(t, replaceIn(t.text, rules)));
              else if (t) left++;
            }
            return source === f.source ? f : { ...f, source };
          }),
        );
        const active = next.find((f) => f.id === activeRef.current);
        if (!active) return;
        record();
        // What's picked stays picked: the changed text itself, or a layer the change didn't touch.
        const here = found.filter((x) => x.frame === active.id);
        loadFrame(active, next, here.length === 1 ? { ids: [here[0].id], point: null } : here.length ? undefined : sel);
        const done = found.length - left;
        flash(`${done} text${done === 1 ? '' : 's'} changed${left ? `. ${left} left as ${left === 1 ? 'it was' : 'they were'}: missing font` : ''}`);
      } catch (e) {
        flash(fontProblem(e));
      }
    },
    [syncedFrames, record, loadFrame, flash, sel],
  );
  /** Figma's Replace fonts: missing fonts give way to others in the whole file (every page, and its text styles), one undo step. */
  const swapFonts = useCallback(
    async (swaps: FontSwaps): Promise<boolean> => {
      const everywhere = () => pagesWithOpen().flatMap((p) => p.frames.map((f) => f.source));
      try {
        await loadSwaps(everywhere(), swaps);
      } catch (e) {
        flash(fontProblem(e));
        return false;
      }
      const all = pagesWithOpen();
      const sources = everywhere();
      const before = countUsing(sources, swaps);
      const own = new Set(stylesRef.current.text.filter((s) => !s.lib).map((s) => s.id));
      const made = replaceFonts(sources, swaps, (id) => own.has(id), libraryMasters(libsRef.current, new Map()));
      const left = countUsing(made, swaps);
      record();
      const text = stylesRef.current.text.map((s) => (!s.lib && Object.hasOwn(swaps, s.font) ? { ...s, font: swaps[s.font] } : s));
      stylesRef.current = { ...stylesRef.current, text };
      setStylesState(stylesRef.current);
      let i = 0;
      const next = all.map((p) => ({
        ...p,
        frames: p.frames.map((f) => {
          const source = made[i++];
          return source === f.source ? f : hugged({ ...f, source });
        }),
      }));
      const list = next.find((p) => p.id === pageRef.current)!.frames;
      setPages(next.map((p) => (p.id === pageRef.current ? { ...p, frames: [] } : p)));
      const active = list.find((f) => f.id === activeRef.current)!;
      const same = parseSvg(active.source).nodes.length === parseSvg(sourceRef.current).nodes.length;
      loadFrame(active, list, same ? selectionRef.current : undefined);
      const done = before - left;
      flash(`${done} text${done === 1 ? '' : 's'} changed${left ? `. ${left} still need${left === 1 ? 's' : ''} another missing font` : ''}`);
      return true;
    },
    [pagesWithOpen, setPages, loadFrame, record, flash],
  );
  /**
   * A change to a component set (its names, values, properties): made on every artboard, as one step, and every instance
   * redraws.
   */
  const editSets = useCallback(
    (change: (source: string) => string, key?: string) => {
      const list = syncedFrames();
      const next = list.map((f) => ({ ...f, source: change(f.source) }));
      if (next.every((f, i) => f.source === list[i].source)) return;
      const masters: Masters = new Map(next.flatMap((f) => [...mastersIn(f)]));
      const drawn = followNames(
        list,
        next.map((f) => ({ ...f, source: refreshSymbols(f.source, masters) })),
      );
      const active = drawn.find((f) => f.id === activeRef.current);
      if (!active) return;
      record(key);
      loadFrame(active, drawn, sel);
      if (picked.length > 1) setPicked(picked);
    },
    [syncedFrames, record, loadFrame, sel, picked],
  );
  /** A name typed over a component's or a set's name on the canvas. */
  const renameComponent = useCallback(
    (kind: 'set' | 'main', key: string, next: string) =>
      editSets((src) => {
        if (kind === 'set') return renameSet(src, key, next);
        const ids = src.includes(key) ? parseSvg(src).nodes.flatMap((n) => (attr(n, 'data-mvs-symbol') === key ? [n.id] : [])) : [];
        return ids.length && next.trim() ? setAttrsOn(src, ids, { [NAME_ATTR]: next.trim() }) : src;
      }),
    [editSets],
  );
  /** A set's own row in Layers: its name, or all its variants hidden or locked. */
  const changeSet = useCallback(
    (set: string, change: { name?: string; visible?: boolean; locked?: boolean }) =>
      editSets((src) => {
        if (change.name !== undefined) return renameSet(src, set, change.name);
        const ids = src.includes(set) ? parseSvg(src).nodes.flatMap((n) => (attr(n, SET_ATTR) === set ? [n.id] : [])) : [];
        if (!ids.length) return src;
        if (change.locked !== undefined) return setLocked(src, ids, change.locked);
        return setAttrsOn(src, ids, { visibility: change.visible ? null : 'hidden' });
      }),
    [editSets],
  );
  const renameLayer = useCallback(
    (id: number, next: string) => {
      const doc0 = parseSvg(sourceRef.current);
      const node = doc0.nodes[id];
      if (!node) return;
      const [set, main] = [attr(node, SET_ATTR), attr(node, 'data-mvs-symbol')];
      if (set && main) return editSets((src) => renameVariant(src, set, main, next));
      if (main && next.trim()) return renameComponent('main', main, next);
      // An empty name goes back to the numbered one ("Path 3").
      commit(setAttrsOn(sourceRef.current, [id], { [NAME_ATTR]: next.trim() || null }));
    },
    [commit, editSets, renameComponent],
  );
  /** Add variant, like Figma's: a copy of the picked main in the same set, below it, picked to change. */
  const addVariantSel = useCallback(() => {
    fixBoxes();
    const d = parseSvg(sourceRef.current);
    const g = symbolOf(d, sel.ids);
    const key = g ? attr(g, SET_ATTR) : undefined;
    const list = syncedFrames();
    const set = key ? (setsOf(list.map((f) => f.source)).get(key) ?? null) : null;
    const free = list.find((f) => f.id === activeRef.current)?.free;
    const loose = free ? list.filter((f) => f.free && f.id !== activeRef.current).map((f) => f.source) : [];
    const out = addComponentVariant(sourceRef.current, sel.ids, set, loose);
    if (!out) return;
    applyResult(out);
    // The set grows to hold it, like Figma's.
    const now = syncedFrames();
    const made = attr(symbolOf(parseSvg(sourceRef.current), out.select ?? []) ?? d.root!, SYMBOL_ATTR);
    const spot = placeNew(now, out.set, free ? '' : activeRef.current, attr(g!, SYMBOL_ATTR)!, made ?? '');
    putFrames(spot === now ? growBox(now, out.set) : spot);
  }, [sel, syncedFrames, applyResult, fixBoxes, putFrames]);
  useEffect(() => {
    addVariantRef.current = addVariantSel;
  }, [addVariantSel]);
  /** The main components picked whole: in the open artboard, or as several free layers. */
  const pickedMains = useMemo(() => {
    const out: { key: string; name: string; set?: string }[] = [];
    const add = (d: ReturnType<typeof parseSvg>, has: (id: number) => boolean) => {
      for (const n of d.nodes) {
        const key = attr(n, 'data-mvs-symbol');
        if (key && shapesWithin(d, n).every(has)) out.push({ key, name: nameOf(n) ?? 'Component', set: attr(n, SET_ATTR) });
      }
    };
    if (picked.length > 1)
      for (const f of allFrames) {
        if (picked.includes(f.id) && f.free) add(parseSvg(f.source), () => true);
      }
    else if (sel.ids.length > 1) {
      const ids = new Set(sel.ids);
      add(doc, (id) => ids.has(id));
    }
    return out;
  }, [picked, allFrames, sel.ids, doc]);
  const canCombine = pickedMains.length > 1 && pickedMains.every((m) => !m.set);
  /** Combine as variants, like Figma's: the picked mains become one set, their values read from their names. */
  const combineSel = () => {
    if (!canCombine) return;
    const { name: setName, values } = valuesFromNames(pickedMains.map((m) => m.name));
    const key = newComponentKey();
    const by = new Map(pickedMains.map((m, i) => [m.key, values[i]]));
    editSets((src) => combineVariants(src, key, setName, by));
    fixBoxes();
    pickSet(key, setPlaces(syncedFrames()).find((s) => s.key === key)?.home ?? '');
    flash('Combined as variants');
  };
  /** Create component set, like Figma's: each picked layer becomes a component, and they become one set's variants. */
  const createComponentSet = () => {
    const list = syncedFrames();
    let select = sel.ids;
    const next = list.map((f) => {
      if (picked.length > 1) {
        const d = parseSvg(f.source);
        if (!picked.includes(f.id) || !f.free || mastersIn(f).size) return f;
        return {
          ...f,
          source: makeSymbol(
            f.source,
            d.shapes.map((n) => n.id),
          ).source,
        };
      }
      if (f.id !== activeRef.current) return f;
      const made = makeSymbols(f.source, sel.ids);
      select = made.select ?? select;
      return { ...f, source: made.source };
    });
    const had = new Set(list.flatMap((f) => [...mastersIn(f).keys()]));
    const mains = [...new Map(next.flatMap((f) => [...mastersIn(f)]))].filter(([key]) => !had.has(key) || pickedMains.some((m) => m.key === key));
    const active = next.find((f) => f.id === activeRef.current);
    if (mains.length < 2 || pickedMains.some((m) => m.set) || !active) return flash('Pick two or more layers that aren’t in a set');
    // Each variant goes by its layer's name (Rectangle 6), like Figma's; the set is the next Component.
    const layerIn = new Map(
      next.flatMap((f) => {
        const d = parseSvg(f.source);
        return d.nodes.flatMap((n) => {
          const k = attr(n, 'data-mvs-symbol');
          const kids = n.children.map((c) => d.nodes[c]);
          return k && !had.has(k) && kids.length === 1 ? [[k, nameOf(kids[0])] as const] : [];
        });
      }),
    );
    const named = valuesFromNames(mains.map(([k, m]) => layerIn.get(k) ?? m.name));
    const taken = new Set(componentNames());
    let n = 1;
    while (taken.has(`Component ${n}`)) n++;
    const values = named.values;
    const setName = Object.keys(values[0]).length > 1 || named.name !== (layerIn.get(mains[0][0]) ?? mains[0][1].name) ? named.name : `Component ${n}`;
    const by = new Map(mains.map(([key], i) => [key, values[i]]));
    const key = newComponentKey();
    const made = keepBoxes(next.map((f) => ({ ...f, source: combineVariants(f.source, key, setName, by) })));
    record();
    loadFrame(
      made.find((f) => f.id === active.id)!,
      made,
      { ids: select, point: null },
    );
    pickSet(key, active.free ? '' : active.id);
    flash('Component set created');
  };
  const swapInstanceSel = useCallback(
    (key: string) => {
      const main = externalMasters().get(key) ?? mastersOf(sourceRef.current).get(key);
      const g = symbolOf(parseSvg(sourceRef.current), sel.ids);
      const from = g && attr(g, 'data-mvs-instance');
      // Another variant of the same set carries over less than another component does, like Figma's.
      const variant = [...setsOf(syncedFrames().map((f) => f.source)).values()].some((s) => [from, key].every((k) => s.variants.some((v) => v.key === k)));
      if (main && sel.ids.length) commit(swapInstance(sourceRef.current, sel.ids, key, main.name, externalMasters(), variant));
    },
    [sel, commit, externalMasters, syncedFrames],
  );
  const restoreMainSel = useCallback(() => sel.ids.length && applyResult(restoreMain(sourceRef.current, sel.ids)), [sel, applyResult]);
  /** Every main component in the file, for the Components list and Swap instance. */
  const fileComponents = useMemo(() => {
    const out: {
      key: string;
      name: string;
      desc?: string;
      link?: string;
      order?: string;
      main?: Parameters<typeof thumbOf>[0];
      frameId: string;
      frameName: string;
      set?: string;
    }[] = [];
    const sets = setsOf(allFrames.filter((f) => mastersIn(f).size).map((f) => f.source));
    const setFor = new Map([...sets.values()].flatMap((s) => s.variants.map((v) => [v.key, s.key] as const)));
    // One row per component (a file saved before keys were unique may repeat one: its first main counts).
    const seen = new Set<string>();
    for (const f of allFrames)
      for (const [key, m] of mastersIn(f)) {
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, name: m.name, desc: m.desc, link: m.link, order: m.order, main: m, frameId: f.id, frameName: f.name, set: setFor.get(key) });
      }
    // The other pages' components, then the libraries'.
    for (const p of pages)
      if (p.id !== pageId)
        for (const f of p.frames)
          for (const [key, m] of mastersIn(f)) {
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ key, name: m.name, desc: m.desc, link: m.link, order: m.order, main: m, frameId: f.id, frameName: p.name });
          }
    for (const l of libs)
      for (const c of l.components) {
        if (seen.has(c.key)) continue;
        seen.add(c.key);
        out.push({ key: c.key, name: c.name, desc: c.desc, frameId: '', frameName: l.name });
      }
    return out;
  }, [allFrames, pages, pageId, libs]);
  /** Puts an instance of a component in the open artboard, centred, like dragging one in from Figma's Assets. */
  const insertInstance = useCallback(
    (key: string) => {
      const src = sourceRef.current;
      const home = [...framesRef.current, ...pagesRef.current.flatMap((p) => (p.id === pageRef.current ? [] : p.frames))].find((f) =>
        mastersOf(f.id === activeRef.current ? src : f.source).has(key),
      );
      const shared = home ? undefined : libsRef.current.flatMap((l) => l.components).find((c) => c.key === key);
      const homeSrc = home ? (home.id === activeRef.current ? src : home.source) : src;
      const hd = parseSvg(homeSrc);
      const main = hd.nodes.find((n) => attr(n, 'data-mvs-symbol') === key);
      const box = main ? selectionBounds(hd, shapesWithin(hd, main)) : (shared?.box ?? null);
      const [vx, vy, vw, vh] = viewBoxOf(parseSvg(src));
      const [dx, dy] = box ? [vx + vw / 2 - (box[0] + box[2]) / 2, vy + vh / 2 - (box[1] + box[3]) / 2] : [0, 0];
      const name = escapeAttr(mastersOf(homeSrc).get(key)?.name ?? shared?.name ?? 'Component');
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
      // (One shape makes a boolean group too, like Figma: more can be dragged into it.)
      if (!sel.ids.length && picked.length < 2) return flash('Select a shape first');
      if (!noImages()) return;
      try {
        // Live, like Figma: the shapes stay inside a boolean group, editable; Flatten (⌘E) makes it one path.
        await loadPaper();
        if (onPickedLayers((src, ids) => makeBoolGroup(pinTurnedPictures(src, ids), ids, op))) return;
        if (!sel.ids.length) return flash('Those can’t be combined');
        applyResult(makeBoolGroup(pinTurnedPictures(sourceRef.current, sel.ids), sel.ids, op));
      } catch {
        flash('Could not combine those shapes');
      }
    },
    [noImages, sel, picked, applyResult, flash, onPickedLayers],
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

  /** Text being typed on the canvas: placed with the Text tool, or opened with a double-click or Enter. */
  const [typingText, setTypingText] = useState<{ id: number; fresh: boolean; at?: Point; steps?: number } | null>(null);
  /** The letters picked while typing; at a caret, `next` is the style the next letters typed get. */
  const [textRange, setTextRange] = useState<{ id: number; from: number; to: number; next?: RunStyle; made?: string } | null>(null);
  /**
   * Keys pressed between the Text tool's click and the caret showing (the font loads first): kept for the text, so quick
   * typing loses no letters and sets off no shortcuts.
   */
  const earlyKeys = useRef<{ text: string; done: boolean; stop: () => void } | null>(null);
  const holdKeys = useCallback(() => {
    if (earlyKeys.current) return;
    const down = (e: KeyboardEvent) => {
      const held = earlyKeys.current;
      if (!held || (e.target as Element | null)?.closest?.('input, textarea, [contenteditable="true"]')) return;
      if (e.key === 'Escape') held.done = true;
      else if (e.metaKey || e.ctrlKey || e.isComposing) return;
      else if (e.key === 'Backspace') held.text = held.text.slice(0, -1);
      else if (e.key === 'Enter') held.text += '\n';
      else if (e.key.length === 1) held.text += e.key;
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const stop = () => {
      window.removeEventListener('keydown', down, true);
      clearTimeout(late);
      earlyKeys.current = null;
    };
    // The text never came (its font didn't load): the keys are the editor's again.
    const late = setTimeout(stop, 8000);
    earlyKeys.current = { text: '', done: false, stop };
    window.addEventListener('keydown', down, true);
  }, []);
  const takeKeys = useCallback(() => {
    const held = earlyKeys.current;
    held?.stop();
    return { text: held?.text ?? '', done: held?.done ?? false };
  }, []);
  /** The settings last picked for a text: the next new text starts with them, like Figma. */
  const lastText = useRef<Partial<LogoText>>({});
  /**
   * Changes a text's settings: the letters picked while typing, else the whole text. With only a caret there, the font,
   * size and so on wait for the next letters typed. Alignment, line height and the box are always the whole text's.
   */
  const restyleText = useCallback(
    // `defs`: what the change needs in the source too (its gradient), in the same step. `join`: part of the step before.
    (id: number, change: Partial<LogoText> | ((t: LogoText) => Partial<LogoText>), defs?: (source: string) => string, join = false) => {
      const range = typingText?.id === id && textRange?.id === id ? textRange : null;
      const read = (): LogoText | null => textOf(parseSvg(sourceRef.current).nodes[id]);
      const now = read();
      if (!now) return;
      const [from, to] = range && range.to > range.from ? [range.from, range.to] : [0, now.text.length];
      const shown = { ...now, ...lettersStyle(now, range ? range.from : from, range ? range.to : to).style, ...range?.next };
      const patch = typeof change === 'function' ? change(shown) : change;
      const own: RunStyle = Object.fromEntries(RUN_KEYS.filter((k) => patch[k] !== undefined).map((k) => [k, patch[k]]));
      const whole = Object.fromEntries(Object.entries(patch).filter(([k]) => k !== 'text' && k !== 'list' && !(RUN_KEYS as readonly string[]).includes(k)));
      const keep = Object.fromEntries(
        Object.entries(whole).filter(([k]) => !['onPath', 'wrap', 'boxH', 'pathStart', 'listGap', 'truncate', 'maxLines'].includes(k)),
      );
      // (A colour picked for some letters isn't one for the next text.)
      lastText.current = { ...lastText.current, ...own, ...keep, color: undefined };
      if (range && range.from === range.to && now.text && Object.keys(own).length) {
        setTextRange({ ...range, next: { ...range.next, ...own } });
        if (own.font) void loadFont(own.font).catch((e) => flash(fontProblem(e)));
        if (!Object.keys(whole).length && !('list' in patch)) return;
      }
      const next = (t: LogoText): LogoText => {
        let out: LogoText = patch.text !== undefined ? retext(t, patch.text) : t;
        if (!range || range.to > range.from || !now.text) out = styleLetters(out, from, range ? to : out.text.length, own);
        // A list is made of the paragraphs picked (or the caret's) while typing, or of all of them.
        if ('list' in patch) out = setListAt(out, range?.from ?? 0, range?.to ?? out.text.length, patch.list);
        return { ...out, ...whole };
      };
      void loadTextFonts(next(now))
        .then((font) => {
          const t = read();
          if (!t) return;
          // Before its first letters, a new text's settings belong to the step that placed it.
          const h = history.current;
          const placing = !t.text && h.lastKey === `text:${id}`;
          if (placing) h.lastAt = Date.now();
          joinStep.current = join;
          commit(
            setText(defs ? defs(sourceRef.current) : sourceRef.current, id, font, next(t)),
            placing ? `text:${id}` : `text:${id}:${Object.keys(patch).join()}`,
          );
          joinStep.current = false;
        })
        .catch((e) => flash(fontProblem(e)));
    },
    [typingText, textRange, commit, flash],
  );
  const textKeyRun = useCallback(
    (id: number, key: TextKey) => {
      if ('change' in key) return restyleText(id, key.change);
      const t = textOf(parseSvg(sourceRef.current).nodes[id]);
      if (!t) return;
      const range = typingText?.id === id && textRange?.id === id ? textRange : null;
      if ('list' in key) {
        const [from, to] = range ? [range.from, range.to] : [0, t.text.length];
        return restyleText(id, { list: listAt(t, from, to) === key.list ? undefined : key.list });
      }
      const font = range?.next?.font ?? lettersStyle(t, range?.from ?? 0, range?.to ?? t.text.length).style.font ?? t.font;
      void turnFont(font, key.font).then((id2) =>
        id2
          ? restyleText(id, { font: id2 })
          : flash(key.font === 'heavier' || key.font === 'lighter' ? `This font has no ${key.font} weight` : `This font has no ${key.font} style`),
      );
    },
    [restyleText, typingText, textRange, flash],
  );
  /** A paint with a definition (a gradient, picture, pattern, shader) or a colour style on the letters picked. */
  const paintLetters = useCallback(
    (id: number, made: { source: string; paint: string } | null, join = false) => {
      if (!made?.paint) return;
      const { source: from, paint } = made;
      const defined = paint.startsWith('url(');
      // At a caret it waits, with its definition, for the next letters typed.
      if (defined && textRange?.id === id && textRange.from === textRange.to && textOf(parseSvg(sourceRef.current).nodes[id])?.text)
        return setTextRange({ ...textRange, next: { ...textRange.next, color: paint }, made: from });
      restyleText(id, { color: paint }, defined ? () => from : undefined, join);
    },
    [restyleText, textRange],
  );
  const paintLettersRef = useRef(paintLetters);
  useEffect(() => {
    paintLettersRef.current = paintLetters;
  }, [paintLetters]);
  /** Changes the picked letters' paint as a shape's is changed (see letterPaintEdit). */
  const editLetterPaint = useCallback(
    (id: number, was: string | null, edit: (source: string, id: number) => string) => {
      const from = textRange?.id === id && textRange.made ? textRange.made : sourceRef.current;
      const node = parseSvg(from).nodes[id];
      if (node)
        paintLetters(
          id,
          letterPaintEdit(from, id, was, (src) => edit(src, id), !!was && sharesPaint(node, was, textRange)),
        );
    },
    [paintLetters, textRange],
  );
  const fillLettersWith = useCallback(
    (picture: Blob, id: number, was: string | null, layer?: number) =>
      void imageLayerData(picture)
        .then(({ href, width, height }) =>
          editLetterPaint(id, was, (src) => {
            const d = parseSvg(src);
            // One of the letters' several fills, or their only one.
            const at = layer === undefined ? id : fillLayers(d, d.nodes[id])?.[layer]?.id;
            if (at === undefined) return src;
            return imageFillOf(d, d.nodes[at])
              ? updateImageFill(src, at, { href, w: width, h: height })
              : fillWithImage(src, [at], href, { w: width, h: height });
          }),
        )
        .catch((err: Error) => flash(err.message)),
    [editLetterPaint, flash],
  );
  // A pattern's layer being chosen (its card is open): the next press on the canvas or in Layers gives it, and nothing else.
  const picking = useSyncExternalStore(subscribePaintOpen, layerPicking, noPicking);
  useEffect(() => {
    if (!picking) return;
    const stop = (e: Event) => {
      const t = e.target as Element | null;
      if (!t?.closest('.mvs-stage, [data-layer-id]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type !== 'pointerdown') return;
      const { clientX, clientY } = e as PointerEvent;
      const other = t.closest<HTMLElement>('[data-frame]')?.dataset.frame;
      if (other) return picking(other);
      const row = t.closest<HTMLElement>('[data-layer-id]')?.dataset.layerId;
      const hit = t.closest<SVGElement>('[data-shape-id]')?.dataset.shapeId;
      const id = row ?? hit ?? canvasShapeAt(clientX, clientY);
      if (id !== null && id !== undefined) picking(Number(id));
    };
    const all = ['pointerdown', 'mousedown', 'click', 'dblclick'] as const;
    all.forEach((k) => window.addEventListener(k, stop, true));
    return () => all.forEach((k) => window.removeEventListener(k, stop, true));
  }, [picking]);
  const closeVideo = useCallback(() => setVideoFor(null), []);
  const gradStart = useRef<string | null>(null);
  const gradHandles = (() => {
    const id = sel.ids[0];
    const node = paintEdit && id !== undefined ? doc.nodes[id] : undefined;
    if (!paintEdit || !node) return null;
    const { prop, layer, letters } = paintEdit;
    // Whose gradient: the shape's, one of its several fills', or the picked letters'.
    const range = letters && textRange?.id === id ? textRange : null;
    const words = range ? textOf(node) : null;
    const own = range && words ? (range.next?.color ?? lettersStyle(words, range.from, range.to).style.color) : undefined;
    if (letters && (!range || range.made)) return null;
    const paint = letters ? (own ? asFill(splitColour(own).hex) : node) : node;
    const at = layer === null ? paint : doc.nodes[fillLayers(doc, paint, letters ? 'fill' : prop)?.[layer]?.id ?? -1];
    const g = gradientOf(doc, at, layer === null ? prop : 'fill');
    const b = g ? selectionBounds(doc, [id]) : null;
    if (!g || !b || !at) return null;
    // Letters outside the picked ones with the same gradient: theirs stays, so it changes once it's let go.
    const spread = !!letters && !!own && sharesPaint(node, own, textRange);
    const run = (next: Gradient, done: boolean) => {
      gradStart.current ??= sourceRef.current;
      const start = gradStart.current;
      const change = (src: string, shape: number) => {
        if (layer === null) return setGradient(src, letters ? [shape] : sel.ids, next, prop);
        const d = parseSvg(src);
        const l = fillLayers(d, d.nodes[shape], letters ? 'fill' : prop)?.[layer];
        return l ? setGradient(src, [l.id], next) : src;
      };
      let out: string | null;
      if (!letters) out = change(start, id);
      else {
        const made = letterPaintEdit(start, id, own ?? attr(node, 'fill') ?? null, (src) => change(src, id), spread);
        out = made.paint === own?.split('@')[0] ? made.source : null;
        if (out === null) {
          if (!done) return;
          gradStart.current = null;
          sourceRef.current = start;
          return paintLettersRef.current(id, made);
        }
      }
      if (!done) return live(out);
      gradStart.current = null;
      sourceRef.current = start;
      commit(out);
    };
    return {
      kind: g.kind,
      box: [b[0], b[1], b[2] - b[0], b[3] - b[1]] as const,
      at: gradientHandles(g),
      onAt: (to: number[], done: boolean) => run(withHandles(g, to), done),
      stops: g.stops,
      onStops: (stops: GradientStop[], done: boolean) => run({ ...g, stops }, done),
    };
  })();
  /** A progressive blur's two ends on the canvas, while its settings are open (Figma's blur points). */
  const fxAt = useSyncExternalStore(subscribePaintOpen, fxOpen, () => null);
  const fxStart = useRef<string | null>(null);
  const fxHandles = (() => {
    if (fxAt === null || !sel.ids.length) return null;
    const owner = liveGroupOf(doc, sel.ids);
    const e = owner ? parseLive(attr(owner, LIVE_ATTR))[fxAt] : undefined;
    const b = selectionBounds(doc, sel.ids);
    if (!b || !e || (e.kind !== 'blur' && e.kind !== 'backdrop') || e.to === undefined) return null;
    const at = lineOf(e);
    return {
      kind: 'linear' as const,
      box: [b[0], b[1], b[2] - b[0], b[3] - b[1]] as const,
      at: [...at, at[0], at[1]],
      stops: [],
      onStops: () => {},
      onAt: (to: number[], done: boolean) => {
        fxStart.current ??= sourceRef.current;
        const start = fxStart.current;
        const line = to.slice(0, 4).map((v) => Math.round(v * 1000) / 1000) as BlurLine;
        const out = setLiveAt(start, sel.ids, fxAt, { ...e, dir: undefined, line }).source;
        if (!done) return live(out);
        fxStart.current = null;
        sourceRef.current = start;
        commit(out);
      },
    };
  })();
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
        void updateFile(file.owner, file.id, { swatches: list }, { touch: false });
      },
      onText: restyleText,
      onLetterVariable: (id, color) => restyleText(id, { color }, undefined, true),
      onLetterPaint: (id, was, edit) => editLetterPaint(id, was, edit),
      onLetterStyle: (id, pick) => {
        const style = typeof pick === 'string' ? stylesRef.current.colour.find((c) => c.id === pick) : pick;
        if (style) paintLetters(id, letterStylePaint(sourceRef.current, id, style), typeof pick !== 'string');
      },
      textRange: typingText && textRange?.id === typingText.id ? textRange : null,
      onOutlineText: (ids) => {
        // One at a time: letters in several colours become a group, which moves the ids after it.
        let source = sourceRef.current;
        let moved = 0;
        const select = [...ids]
          .sort((a, b) => a - b)
          .map((id) => {
            const before = parseSvg(source).nodes.length;
            const at = id + moved;
            source = outlineText(source, [at]);
            moved += parseSvg(source).nodes.length - before;
            return at;
          });
        // (A picked group is the shapes in it.)
        const out = parseSvg(source);
        applyResult({ source, select: select.flatMap((id) => shapesWithin(out, out.nodes[id])) });
      },
      onError: flash,
      picked: sel.ids.length,
      run: (action, o = {}) => {
        let src = sourceRef.current;
        // `all`: nothing is picked, so the action is for the whole icon (its top-level layers), like effects on a Figma frame.
        let whole = parseSvg(src);
        let ids =
          sel.ids.length || !o.all
            ? sel.ids
            : (whole.root?.children ?? []).filter((id) => whole.nodes[id]?.tag === 'g' || whole.shapes.some((n) => n.id === id));
        // A layer effect on the whole artboard, like a Figma frame's: once, on everything together (one group named
        // Effects takes it), not one shadow per layer, so inner layers cast no shadows on the ones under them and the
        // export carries one filter.
        const wholeBoard = o.all && !sel.ids.length && WHOLE_FX.has(action);
        if (wholeBoard && ids.length > 1) {
          const grouped = groupNodes(src, ids);
          const d = parseSvg(grouped.source);
          const g = d.root?.children.map((id) => d.nodes[id]).find((n) => n?.tag === 'g' && grouped.select?.every((id) => shapesWithin(d, n).includes(id)));
          if (g) {
            src = setAttrsOn(grouped.source, [g.id], { [NAME_ATTR]: 'Effects' });
            whole = parseSvg(src);
            ids = [g.id];
          }
        }
        const sync = (r: { source: string; select?: number[] } | string) => Promise.resolve(typeof r === 'string' ? { source: r, select: ids } : r);
        /** Several layers each with effects of their own (no shared live group): a change goes on each of them, like Figma's. */
        const eachOwn = (fn: (s: string, one: number[]) => { source: string }) =>
          ids.length > 1 && !liveGroupOf(parseSvg(src), ids) ? sync({ source: ids.reduce((s, id) => fn(s, [id]).source, src), select: ids }) : null;
        const unit = vw / 100;
        const shadowPx = effectPx(whole);
        // Effects (Phase 7) and one-click styles: each a live effect or a plain-shape effect.
        const effect = (): Promise<{ source: string; select?: number[] }> | null => {
          switch (action) {
            case 'live-clip':
            case 'live-mask':
            case 'live-alpha':
              return sync(addLive(src, ids, { kind: action === 'live-clip' ? 'clip' : action === 'live-alpha' ? 'alpha' : 'mask' }));
            case 'live-blur':
              return sync(addLive(src, ids, { kind: 'blur', r: o.amount ?? shadowPx * 2 }));
            case 'live-backdrop':
              return sync(addLive(src, ids, { kind: 'backdrop', r: o.amount ?? shadowPx * 2 }));
            case 'live-glass': {
              const lit = addLive(src, ids, { kind: 'glass', r: shadowPx * 2, angle: 315, light: 80, refraction: 80, depth: 20, dispersion: 50 });
              return sync(lit);
            }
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
                  under: false,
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
              const takeOff = (s: string, one: number[]) => {
                // Effect colour links above the one taken off move down with their effects.
                const owner = liveGroupOf(parseSvg(s), one);
                return removeLive(owner ? shiftFxLinks(s, owner.id, o.count ?? 0) : s, one, o.count ?? 0);
              };
              return eachOwn(takeOff) ?? sync(takeOff(src, ids));
            }
            case 'live-set':
              return o.effect ? (eachOwn((s, one) => setLiveAt(s, one, o.count ?? 0, o.effect!)) ?? sync(setLiveAt(src, ids, o.count ?? 0, o.effect))) : null;
            case 'live-move': {
              const [from, to] = [o.count ?? 0, o.to ?? 0];
              const shift = (s: string, one: number[]) => {
                const owner = liveGroupOf(parseSvg(s), one);
                return moveLive(owner ? moveFxLinks(s, owner.id, from, to) : s, one, from, to);
              };
              return eachOwn(shift) ?? sync(shift(src, ids));
            }
            case 'symbol':
              return sync(makeSymbol(src, ids));
            case 'symbol-copy':
              return sync(placeInstance(src, ids, unit * 6, unit * 6));
            case 'symbol-detach':
              return sync(detachSymbol(src, ids, externalMasters()));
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
                                  ? sync(setStrokeSide(src, ids, action === 'align-inside' ? 'inside' : 'outside'))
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
                                                ? sync({
                                                    source: recolour(src, o.harmony ?? 'shift', o.amount ?? 0, o.map, o.all ? undefined : ids),
                                                    select: ids,
                                                  })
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
              : applyResult(result, o.join ?? null),
          )
          // The artboard stays picked after an effect on the whole of it, so its Effects rows are there to edit.
          .then(() => wholeBoard && setSelection(FRAME_SELECTION))
          .catch(() => flash('Could not do that here'));
      },
      onOffset: (by, corners, replace) =>
        void offsetPath(sourceRef.current, sel.ids, by, corners, replace)
          .then((result) => (result.source === sourceRef.current ? flash('Nothing to offset') : applyResult(result)))
          .catch(() => flash('Could not offset that shape')),
    };
  }, [restyleText, paintLetters, editLetterPaint, textRange, typingText, kind, doc, sel, applyResult, flash, swatches, file, textOnPath, externalMasters]);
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
    if (onPickedLayers(maskByBottom) || !sel.ids.length) return;
    const out = maskPicked(sourceRef.current, sel.ids);
    const alone = framesRef.current.find((f) => f.id === activeRef.current)?.free;
    if (out.source === sourceRef.current) return flash(alone ? 'Pick the layers it should mask too' : 'There is no layer above it to mask');
    applyResult(out);
  }, [sel, applyResult, flash, onPickedLayers]);
  const onMask = useMemo(() => maskGroupOf(doc, sel.ids) !== null, [doc, sel.ids]);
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
  // A free layer opened for a tool and left empty goes once that tool is put down (Esc, another tool).
  useEffect(() => {
    if (!freshFree.current || freshFree.current.tool === tool) return;
    freshFree.current = null;
    const t = setTimeout(hugNow, 0);
    return () => clearTimeout(t);
  }, [tool, hugNow]);
  // The free layer hugs its drawing once the pen path or the typing is done, not under it (Figma's layer box too).
  const holding = tool === 'pen' || tool === 'curve' || tool === 'knife' || penPath !== null || typingText !== null;
  useEffect(() => {
    hugHold.current = holding;
    if (holding) return;
    const t = setTimeout(hugNow, 0);
    return () => clearTimeout(t);
  }, [holding, hugNow]);
  /** Vector edit mode is on while something is selected; deselecting leaves it, like Figma. */
  const vectorOn = vector !== null && sel.ids.length > 0 && tool === 'select';
  useEffect(() => {
    pointEditing.current = vectorOn;
  }, [vectorOn]);
  // Left for good, not only hidden: the next shape picked would open with its points showing. It waits for the press to
  // end, since a drag-select box empties the pick first and then picks points of the shape in edit.
  const editLeft = vector !== null && !sel.ids.length;
  useEffect(() => {
    if (!editLeft) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const leave = () => {
      t ??= setTimeout(() => setVector(null), 0);
    };
    window.addEventListener('pointerup', leave, true);
    window.addEventListener('pointercancel', leave, true);
    window.addEventListener('keyup', leave, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointerup', leave, true);
      window.removeEventListener('pointercancel', leave, true);
      window.removeEventListener('keyup', leave, true);
    };
  }, [editLeft]);
  /** The group Enter last stepped into (its id and the shapes picked), so Enter again goes on to point editing. */
  const enteredKids = useRef<string | null>(null);
  const enterVector = useCallback(
    (byKey?: unknown) => {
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
      // Nor has a mask group picked whole: Enter goes to the layers seen through the mask, and Enter again edits those.
      const seen = withoutMasks(d, sel.ids);
      if (seen.length < sel.ids.length && maskGroupOf(d, sel.ids)) return setSelection({ ids: seen, point: null });
      // Enter on a group picked whole goes one level down, to its layers, like Figma (double-click already does).
      if (byKey === true) {
        const g = selectedLayer(d, sel.ids, sel.layer);
        if (g && g.tag === 'g' && g.children.length) {
          const kids = g.children.map((c) => d.nodes[c]);
          const kidIds = kids.flatMap((k) => shapesWithin(d, k));
          // The first Enter goes to its layers; the next one, on the same layers, edits their points.
          const key = `${g.id}:${[...sel.ids].sort((a, b) => a - b).join()}`;
          if (enteredKids.current !== key) {
            enteredKids.current = key;
            return setSelection({ ids: kidIds, layer: kids.length === 1 ? kids[0].id : undefined, point: null });
          }
        }
      }
      // Editable text opens for typing instead (its points come with Create outlines).
      if (sel.ids.length === 1 && textOf(d.nodes[sel.ids[0]])) {
        // Enter and a double-click pick all the words, like Figma (the Text tool's click puts the caret where clicked).
        setTextRange(null);
        if (needsFont(sel.ids[0])) return;
        void byKey;
        return setTypingText({ id: sel.ids[0], fresh: true });
      }
      // Point tools work on paths, so rectangles, circles and lines become paths (Figma does the same). Left as they
      // were, they turn back on the way out (see below), like Figma's lazy conversion.
      if (sel.ids.some((id) => d.nodes[id] && d.nodes[id].tag !== 'path')) {
        const made = convertToPath(sourceRef.current, sel.ids);
        commit(made);
        // (What commit kept: it names the new paths, so `made` itself is never the file.)
        lazyPath.current = { after: sourceRef.current, depth: history.current.past.length };
      }
      void loadPaper();
      setTool('select');
      setVector('move');
    },
    [noImages, sel, commit, cropImage, needsFont],
  );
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
    // A free layer's neighbours are the page's other layers and artboards, like Figma's.
    if ((sel.ids.length && !activeFrame.free) || allFrames.length < 2) {
      setPicked([]);
      // Inside a group, Select all picks that group's layers, like Figma.
      const up = sel.ids.length ? parentLayer(doc, sel.ids, sel.layer) : null;
      if (up && up.tag === 'g')
        return setSelection({ ids: shapesWithin(doc, up).filter((id) => !isLocked(doc, doc.nodes[id])), layer: sel.layer, point: null });
      // Like Figma, ⌘A leaves locked layers out.
      setSelection({ ids: doc.shapes.filter((n) => !isLocked(doc, n)).map((n) => n.id), point: null });
    } else {
      setPicked(allFrames.map((f) => f.id));
      setSelection(EMPTY_SELECTION);
    }
  }, [sel, allFrames, activeFrame, doc]);

  /** ⌘ and the arrows, like Figma: the picked shapes get wider or narrower, taller or shorter, from their top left corner. */
  const growBy = useCallback(
    (dw: number, dh: number) => {
      const src = sourceRef.current;
      const d = parseSvg(src);
      const free = sel.ids.filter((id) => d.nodes[id] && !isLocked(d, d.nodes[id]));
      const box = free.length ? selectionBounds(d, free) : null;
      if (!box) return;
      const min = snapStep(d);
      const [w, h] = [box[2] - box[0], box[3] - box[1]];
      // A text's box widens (its words wrap in it); its letters never stretch.
      const only = free.length === 1 ? d.nodes[free[0]] : null;
      const t = only ? textOf(only) : null;
      if (only && t) {
        const font = textFontNow(t);
        if (!font || t.onPath || attr(only, 'transform')) return;
        const f = textFrame(only);
        const size = { top: f.y, height: Math.max(min, f.height + dh) };
        return commit(wrapTextTo(src, only.id, font, f.x, Math.max(min, f.width + dw), dh ? size : undefined), 'grow');
      }
      const [nw, nh] = keepRatio(d, free, w, h, Math.max(min, w + dw), Math.max(min, h + dh), dw ? 'w' : 'h');
      commit(setSelectionBox(src, free, { x: box[0], y: box[1], w: w > 1e-9 ? nw : w, h: h > 1e-9 ? nh : h }), 'grow');
    },
    [sel, commit],
  );
  const nudge = useCallback(
    (dx: number, dy: number) => {
      fixBoxes();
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
    [sel, doc, commit, fixBoxes],
  );

  // The Arrow tool is the Line tool with an arrowhead added once the line is drawn.
  const arrowNext = useRef(false);
  const [arrowOn, setArrowOn] = useState(false);
  const chooseTool = useCallback((next: Tool) => {
    penOut.current = null;
    arrowNext.current = false;
    setArrowOn(false);
    if (next !== 'slice' && (DRAW_TOOLS as readonly string[]).includes(next)) setLastShape(next as ShapeKind);
    if (next === 'pencil' || next === 'brush' || next === 'blob' || next === 'curve' || next === 'knife') setLastFree(next);
    curveRef.current = null;
    setTool(next);
    setScaleOn(false);
    setPenPath(null);
    setVector(null);
    setPenInVector(false);
  }, []);
  // Leaving point editing with the shapes untouched takes their path conversion back out, so a rectangle stays a
  // rectangle (and the undo list stays clean), like Figma.
  useEffect(() => {
    if (vector !== null) return;
    // Out of point editing, no point stays picked (the Point section goes with the edit), like Figma.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the edit ends in many places; one exit covers them all
    setSelection((s) => (s.point || s.points ? { ...s, point: null, points: undefined } : s));
    if (!lazyPath.current) return;
    const lazy = lazyPath.current;
    lazyPath.current = null;
    if (sourceRef.current === lazy.after && history.current.past.length === lazy.depth) undo();
  }, [vector, undo]);
  /** A tool of the vector edit bar. The pen is one too: it draws on in the edit, and leaving it comes back here. */
  const pickVector = useCallback(
    (next: VectorTool | 'pen') => {
      chooseTool(next === 'pen' ? 'pen' : 'select');
      if (next === 'pen') setPenInVector(true);
      else setVector(next);
    },
    [chooseTool],
  );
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
      // (Figma's Keep tool selected after use, when that's on.)
      if (!readSettings().keepTool) chooseTool('select');
    },
    [syncedFrames, loadFrame, record, kind, chooseTool],
  );

  /**
   * Pen, curve and text out on the open canvas, like Figma's top-level vectors and text: a free layer covering the
   * visible canvas opens to draw in (it hugs its drawing once done, and goes if nothing was drawn), then the click
   * goes on in it.
   */
  const freeTools = useRef<{
    pen: (at: Point) => void;
    curve: (at: Point) => void;
    text: (at: Point, unit?: number, box?: Point) => void;
    hand: typeof freehand | null;
    edit: (id: number) => void;
  }>({
    pen: () => {},
    curve: () => {},
    text: () => {},
    hand: null,
    edit: () => {},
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
  /** The open free layer's canvas, made to reach over all that's on screen, so the pen can carry its line on anywhere. */
  const growOpen = useCallback((view?: { x: number; y: number; w: number; h: number }) => {
    const f = framesRef.current.find((x) => x.id === activeRef.current);
    if (!f?.free) return;
    let area = view;
    if (!area) {
      const r = document.querySelector('.mvs-viewport')?.getBoundingClientRect();
      const a = r && toCanvasRef.current?.(r.left, r.top);
      const b = r && toCanvasRef.current?.(r.right, r.bottom);
      if (!a || !b) return;
      area = { x: Math.floor(a[0]), y: Math.floor(a[1]), w: Math.ceil(b[0] - a[0]), h: Math.ceil(b[1] - a[1]) };
    }
    const grown = growFree(sourceRef.current, f.x, f.y, area);
    if (!grown) return;
    sourceRef.current = grown.source;
    setSource(grown.source);
    const list = framesRef.current.map((x) => (x.id === f.id ? { ...x, x: x.x + grown.dx, y: x.y + grown.dy } : x));
    framesRef.current = list;
    setFrames(list);
  }, []);
  // The knife too: a cut starts and ends outside the shape. (After the frame opened: its own canvas is the one that grows.)
  useEffect(() => {
    if (penPath !== null || tool === 'knife') growOpen();
  }, [penPath, tool, activeId, growOpen]);
  const startFree = useCallback(
    (t: 'pen' | 'curve' | 'text', at: Point, view: { x: number; y: number; w: number; h: number }, box?: Point) => {
      // Like Figma: the Text tool on a loose text goes into it.
      const on =
        t === 'text' && !box
          ? [...framesRef.current]
              .reverse()
              .map((f) => ({ f, id: f.free ? freeTextAt(f, at) : null }))
              .find((x) => x.id !== null)
          : undefined;
      if (on) {
        if (on.f.id !== activeRef.current) loadFrame(on.f, syncedFrames(), { ids: [on.id!], point: null });
        return void setTimeout(() => freeTools.current.edit(on.id!), 0);
      }
      if (t === 'text') holdKeys();
      if (t === 'pen') {
        // A line being drawn goes on in its own layer, however far the click is.
        if (penPath !== null && framesRef.current.find((f) => f.id === activeRef.current)?.free) {
          growOpen(view);
          return void setTimeout(() => freeTools.current.pen(at), 0);
        }
        // On a loose end of a line on the canvas: the pen carries that line on, like Figma.
        const near = (8 * view.w) / (document.querySelector('.mvs-viewport')?.clientWidth || view.w);
        for (const f of [...framesRef.current].reverse()) {
          if (!f.free) continue;
          const d = parseSvg(f.source);
          const [vx, vy, vw] = viewBoxOf(d);
          const k = iconSize(f.source).w / vw;
          const end = openEnds(d, (id) => isLocked(d, d.nodes[id])).find(
            (e) => Math.hypot(f.x + (e.at[0] - vx) * k - at[0], f.y + (e.at[1] - vy) * k - at[1]) <= near,
          );
          if (!end) continue;
          if (f.id !== activeRef.current) loadFrame(f, syncedFrames(), EMPTY_SELECTION);
          return void setTimeout(() => freeTools.current.pen(end.at), 0);
        }
      }
      openFree(view);
      const unit = kind === 'logo' ? 512 : readSettings().defaultSize;
      setTimeout(() => (t === 'text' ? freeTools.current.text(at, unit, box) : freeTools.current[t](at)), 0);
    },
    [openFree, kind, loadFrame, syncedFrames, holdKeys, penPath, growOpen],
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

  /** The Text tool's click places an empty text there and starts typing, like Figma. */
  const textClick = useCallback(
    (at: Point, unit?: number, box?: Point) => {
      // `unit`: the width to size the text by (out on the canvas, the default artboard's, as in one).
      // `box`: a dragged box's width and height, which the words wrap in (Figma's fixed-size text).
      const inFree = framesRef.current.find((f) => f.id === activeRef.current)?.free;
      const vw = unit ?? (inFree ? (kind === 'logo' ? 512 : readSettings().defaultSize) : viewBoxOf(doc)[2]);
      const t: LogoText = {
        ...DEFAULT_TEXT,
        // New text starts with Auto line height, like Figma's.
        autoLead: true,
        text: '',
        size: Math.max(8, Math.round(vw * 0.18)),
        ...lastText.current,
        ...(box ? { wrap: box[0], boxH: box[1] } : {}),
      };
      // The free layer it may sit in waits: it isn't empty, nor left, while the text is on its way.
      hugHold.current = true;
      holdKeys();
      void loadFont(t.font)
        .then((font) => {
          const steps = history.current.past.length;
          const result = addText(sourceRef.current, font, t, at);
          const id = result.select?.[0];
          // (The first letters typed join this step, so one undo takes the new text away.)
          commit(result.source, id === undefined ? null : `text:${id}`);
          setSelection({ ids: result.select ?? [], point: null });
          chooseTool('select');
          setTextRange(null);
          if (id !== undefined) setTypingText({ id, fresh: true, steps });
          else {
            takeKeys();
            hugHold.current = false;
          }
        })
        .catch((e) => {
          takeKeys();
          hugHold.current = false;
          flash(fontProblem(e));
        });
    },
    [doc, commit, chooseTool, flash, kind, holdKeys, takeKeys],
  );
  /** The Text tool on a text that's there: goes into it, the caret where it was clicked. */
  const editText = useCallback(
    (id: number) => {
      chooseTool('select');
      setSelection({ ids: [id], point: null });
      setTextRange(null);
      if (!needsFont(id)) setTypingText({ id, fresh: false, at: lastPress.current });
    },
    [chooseTool, needsFont],
  );
  // Typing ends when that text is no longer the one picked (another pick, undo, delete).
  const typingHere = !!typingText && sel.ids.length === 1 && sel.ids[0] === typingText.id && !!textOf(doc.nodes[typingText.id]);
  const typing = useMemo<TypingState | null>(() => {
    if (!typingText || !typingHere) return null;
    const id = typingText.id;
    return {
      id,
      fresh: typingText.fresh,
      at: typingText.at,
      early: takeKeys,
      onChange: (text) => {
        const t = textOf(parseSvg(sourceRef.current).nodes[id]);
        if (!t) return;
        const style = textRange?.id === id && text.length > t.text.length ? textRange.next : undefined;
        // The first letters of a new text belong to the step that placed it, however long the pause before them.
        const h = history.current;
        if (!t.text && typingText.steps !== undefined && h.past.length === typingText.steps + 1 && h.lastKey === `text:${id}`) h.lastAt = Date.now();
        void loadTextFonts({ font: t.font, runs: [...(t.runs ?? []), ...(style ? [{ from: 0, to: 1, ...style }] : [])] })
          .then((font) => {
            const now = textOf(parseSvg(sourceRef.current).nodes[id]);
            const src = style?.color && textRange?.made ? bringPaint(sourceRef.current, style.color, textRange.made) : sourceRef.current;
            if (now) commit(setText(src, id, font, retext(now, text, style)), `text:${id}`);
          })
          .catch((e) => flash(fontProblem(e)));
      },
      onRange: (from, to) => setTextRange({ id, from, to }),
      onKey: (key) => textKeyRun(id, key),
      onList: (key, from, to, typed) => {
        const t = textOf(parseSvg(sourceRef.current).nodes[id]);
        if (!t) return;
        void loadTextFonts(t)
          .then((font) => {
            const now = textOf(parseSvg(sourceRef.current).nodes[id]);
            if (!now) return;
            // "- " typed: the letters are a step of their own, so one undo gives them back, like Figma.
            const words = typed === undefined ? now : retext(now, typed);
            if (typed !== undefined) commit(setText(sourceRef.current, id, font, words), `text:${id}`);
            const next = listKey(words, from, to, key);
            if (next) commit(setText(sourceRef.current, id, font, next));
          })
          .catch((e) => flash(fontProblem(e)));
      },
      onUndo: (again) => (again ? redo() : undo()),
      onDone: (text) => {
        setTypingText(null);
        // Nothing typed: the empty text goes, like Illustrator.
        if (!text.trim()) {
          const n = parseSvg(sourceRef.current).nodes[id];
          if (n) {
            commit(applyEdits(sourceRef.current, [{ start: n.start, end: n.end, text: '' }]));
            setSelection(EMPTY_SELECTION);
            // Placed and left empty: nothing happened, so there's nothing to undo either.
            const h = history.current;
            if (typingText.steps !== undefined && h.past.length <= typingText.steps + 2) {
              h.past.splice(typingText.steps);
              h.lastKey = null;
              setCounts({ past: h.past.length, future: h.future.length });
            }
          }
        }
      },
    };
  }, [typingText, typingHere, textRange, textKeyRun, undo, redo, commit, flash, takeKeys]);
  // Truncated text shows all its words while they're typed (on the canvas only; the file keeps the cut).
  const cutId = typingText && typingHere && textOf(doc.nodes[typingText.id])?.truncate ? typingText.id : null;
  const cutFont = cutId === null ? '' : textOf(doc.nodes[cutId])!.font;
  const [wholeFont, setWholeFont] = useState<{ id: string; font: Awaited<ReturnType<typeof loadTextFonts>> } | null>(null);
  useEffect(() => {
    const t = cutId === null ? null : textOf(parseSvg(sourceRef.current).nodes[cutId]);
    if (!t) return;
    let live = true;
    loadTextFonts(t)
      .then((font) => live && setWholeFont({ id: t.font, font }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [cutId, cutFont]);
  const typingDoc = useMemo(() => {
    const t = cutId === null ? null : textOf(doc.nodes[cutId]);
    if (!t || cutId === null || wholeFont?.id !== t.font) return doc;
    return parseSvg(setText(doc.source, cutId, wholeFont.font, { ...t, truncate: false }));
  }, [doc, cutId, wholeFont]);
  // Typing ended some other way (its text no longer picked): one with no words in it goes too, wherever it is now.
  const typingOver = !!typingText && !typingHere;
  useEffect(() => {
    if (!typingOver || !typingText) return;
    const t = setTimeout(() => {
      takeKeys();
      setTypingText(null);
      const isBlank = (n: SvgNode | undefined) => textOf(n)?.text.trim() === '';
      const n = parseSvg(sourceRef.current).nodes[typingText.id];
      if (isBlank(n)) return commit(applyEdits(sourceRef.current, [{ start: n.start, end: n.end, text: '' }]));
      // Another layer was opened meanwhile: the empty text was a loose layer of its own.
      const list = syncedFrames();
      const kept = list.filter((f) => f.id === activeRef.current || !isLeftText(f));
      if (kept.length === list.length) return;
      framesRef.current = kept;
      setFrames(kept);
    });
    return () => clearTimeout(t);
  }, [typingOver, typingText, commit, takeKeys, syncedFrames]);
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
      const width = fk === 'pencil' ? vectorLineWidth(vw) : Math.max(2, vw / 40);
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
      const look = `fill="none" stroke="currentColor" stroke-width="${fmt(vectorLineWidth(vw))}" stroke-linecap="round" stroke-linejoin="round"`;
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
  const finishPen = useCallback(
    (all = false) => {
      setSelection((s) => ({ ids: s.ids, point: null }));
      // Figma's: Esc first ends the line, then the pen; Enter ends both.
      if (penPath !== null && !all) {
        penOut.current = null;
        setPenPath(null);
        return;
      }
      const back = penInVector;
      chooseTool('select');
      if (back) setVector('move');
    },
    [chooseTool, penInVector, penPath],
  );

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
    freeTools.current = { pen: penClick, curve: curveClick, text: textClick, hand: freehand, edit: editText };
  });

  /** Dragging out from the point just placed bends the path through it; the drag joins the click's undo step. */
  const penBendAt = useCallback(
    (out: Point | null, into?: Point | null, at?: Point) => {
      if (penPath === null) return;
      penOut.current = out;
      live(penBend(sourceRef.current, penPath, out ?? at ?? [0, 0], out ? into : null, at));
    },
    [penPath, live],
  );

  const newFile = () => {
    void createFile(file.owner, { name: 'Untitled', source: newBlank() }).then((f) => fadeTo(() => router.push(`/studio/icon/${f.id}`)));
  };

  const openText = useCallback(
    (text: string, fileName?: string) => {
      if (!/<svg[\s>]/i.test(text)) {
        flash('That isn’t an SVG file');
        return;
      }
      const start = text.search(/<svg[\s>]/i);
      const done = (svg: string) => {
        commit(prettifySvg(masksAsLayers(svg)));
        if (fileName) setName(slugName(fileName.replace(/\.svg$/i, '')));
        setSelection(EMPTY_SELECTION);
        flash('Opened');
      };
      // Text from another app becomes Motvin text (once its fonts are in).
      if (hasSvgText(text)) void textToLayers(text.slice(start)).then(done);
      else done(text.slice(start));
    },
    [commit, flash],
  );

  /**
   * SVG files brought in, like Figma's: onto an artboard they go into it, each a group named after its file; anywhere
   * else each is an artboard of its own, side by side from `at` (canvas px; the middle of the view when left out).
   * Only an empty file takes the first one as its drawing.
   */
  const placeSvgs = useCallback(
    async (files: { name: string; text: string }[], at?: Point) => {
      const good = files.filter((f) => /<svg[\s>]/i.test(f.text)).slice(0, 100);
      if (!good.length) return flash('That isn’t an SVG file');
      const list0 = syncedFrames();
      // One file into a file with one artboard and nothing drawn yet: it becomes that artboard (so the file's own
      // picture and exports are the drawing), wherever it was dropped.
      if (good.length === 1 && list0.length === 1 && (isEmptyBoard(list0[0].source) || !parseSvg(list0[0].source).shapes.length))
        return openText(good[0].text, good[0].name);
      const svgs = await Promise.all(
        good.map(async (f) => {
          const text = f.text.slice(f.text.search(/<svg[\s>]/i));
          return { name: slugName(f.name.replace(/\.svg$/i, '')), svg: hasSvgText(text) ? await textToLayers(text) : text };
        }),
      );
      const list = syncedFrames();
      const board = at
        ? [...list].reverse().find((f) => {
            const s = iconSize(f.source);
            return !f.free && at[0] >= f.x && at[0] <= f.x + s.w && at[1] >= f.y && at[1] <= f.y + s.h;
          })
        : undefined;
      if (at && board) {
        if (board.id !== activeRef.current) loadFrame(board, list, EMPTY_SELECTION);
        let src = sourceRef.current;
        const [vx, vy, vw, vh] = viewBoxOf(parseSvg(src));
        const k = vw / iconSize(src).w;
        let picked: number[] = [];
        let x = vx + (at[0] - board.x) * k;
        const y = vy + (at[1] - board.y) * k;
        for (const f of svgs) {
          const size = iconSize(f.svg);
          const pasted = pasteShapes(src, pasteAsInstances(f.svg, fileComponentKeys()));
          if (!pasted?.select?.length) continue;
          const grouped = pasted.select.length > 1 ? groupNodes(pasted.source, pasted.select) : pasted;
          src = grouped.source;
          const ids = grouped.select ?? [];
          const top = pickedLayers(parseSvg(src), ids)[0];
          if (top) src = setAttrsOn(src, [top.id], { [NAME_ATTR]: f.name });
          // Its own size (smaller only when the artboard is smaller), centred where it was dropped.
          const box = selectionBounds(parseSvg(src), ids);
          if (!box) continue;
          const fitK = Math.min(vw / (size.w * k), vh / (size.h * k));
          const scale = fitK > 1 ? 1 / fitK : 1;
          const [w, h] = [(box[2] - box[0]) * scale, (box[3] - box[1]) * scale];
          if (scale !== 1) src = scaleLooks(setSelectionBox(src, ids, { x: box[0], y: box[1], w, h }), ids, scale, [box[0], box[1]], [box[0], box[1]]);
          const cx = Math.min(Math.max(x, vx + w / 2), Math.max(vx + w / 2, vx + vw - w / 2));
          const cy = Math.min(Math.max(y, vy + h / 2), Math.max(vy + h / 2, vy + vh - h / 2));
          const now = selectionBounds(parseSvg(src), ids);
          if (now) src = translateNodes(src, ids, cx - (now[0] + now[2]) / 2, cy - (now[1] + now[3]) / 2);
          picked = [...picked, ...ids];
          x += w + 8 * k;
        }
        if (!picked.length) return flash('Nothing to import');
        applyResult({ source: src, select: picked });
        return;
      }
      const r = boxRefOfViewport();
      const from: Point = at ?? (r && toCanvasRef.current ? toCanvasRef.current(r.left + r.width / 2, r.top + r.height / 2) : [0, 0]);
      const names = list.map((f) => f.name);
      const sizes = svgs.map((f) => iconSize(f.svg));
      const GAP = 20;
      let x = Math.round(from[0] - (sizes.reduce((t, s) => t + s.w, 0) + GAP * (svgs.length - 1)) / 2);
      const added = svgs.map((f, i) => {
        const name = f.name || nextIconName(names);
        names.push(name);
        const frame: StudioFrame = { id: newFrameId(), name, source: prettifySvg(masksAsLayers(f.svg)), x, y: Math.round(from[1] - sizes[i].h / 2) };
        x += Math.round(sizes[i].w) + GAP;
        return frame;
      });
      // An empty file's own blank artboard makes way for them.
      const base = list.length === 1 && isEmptyBoard(list[0].source) ? [] : list;
      record();
      const next = [...base, ...added];
      loadFrame(added[0], next, FRAME_SELECTION);
      if (added.length > 1) setPicked(added.map((f) => f.id));
      if (!at) setFitSignal((n) => n + 1);
    },
    [flash, syncedFrames, openText, loadFrame, fileComponentKeys, applyResult, record],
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
  const pasteWords = useRef<(words: string) => void>(() => {});
  useEffect(() => {
    pasteWords.current = (words) => {
      const [vx, vy, vw, vh] = viewBoxOf(doc);
      const t: LogoText = { ...DEFAULT_TEXT, autoLead: true, size: Math.max(8, Math.round(vw * 0.18)), ...lastText.current, text: words };
      void loadFont(t.font)
        .then((font) => {
          const added = addText(sourceRef.current, font, t, [vx, vy]);
          const box = added.select?.length ? selectionBounds(parseSvg(added.source), added.select) : null;
          if (!box) return;
          const [dx, dy] = [vx + vw / 2 - (box[0] + box[2]) / 2, vy + vh / 2 - (box[1] + box[3]) / 2];
          applyResult({
            ...added,
            source: setAttrsOn(translateNodes(added.source, added.select!, dx, dy), added.select!, { [NAME_ATTR]: textLayerName(words) }),
          });
        })
        .catch((e) => flash(fontProblem(e)));
    };
  });
  const pasteText = useCallback(
    (raw: string) => {
      const text = raw.trim();
      const mine = clip.current && clip.current.text.trim() === text ? clip.current : null;
      if (mine?.frames) return placeCopies(mine.frames);
      if (!isPastableSvg(text)) {
        // Plain words become a text layer in the middle of the view, like Figma.
        if (text && kind === 'logo') return pasteWords.current(text.replace(/\r\n?/g, '\n').slice(0, 5000));
        if (text) flash('Only SVG can be pasted here');
        return;
      }
      const intoIcon = mine || sel.ids.length || sel.frame || !doc.shapes.length;
      if (intoIcon && pasteFree(text.slice(text.search(/<svg[\s>]/i)))) return;
      if (intoIcon) {
        const result = pasteShapes(sourceRef.current, pasteAsInstances(text.slice(text.search(/<svg[\s>]/i)), fileComponentKeys()), { same: !!mine });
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
        } else if (result.select?.length) {
          // Pasted out of view, the shapes land in the middle of the view instead, like Figma's.
          const box = selectionBounds(parseSvg(result.source), result.select);
          const r = document.querySelector('.mvs-viewport')?.getBoundingClientRect();
          const a = r && toCanvasRef.current?.(r.left, r.top);
          const b = r && toCanvasRef.current?.(r.right, r.bottom);
          const frame = framesRef.current.find((f) => f.id === activeRef.current);
          if (box && a && b && frame) {
            // Canvas pixels from the icon's units.
            const [vx, vy, vw] = viewBoxOf(doc);
            const k = iconSize(sourceRef.current).w / vw;
            const toU = (p: Point): Point => [(p[0] - frame.x) / k + vx, (p[1] - frame.y) / k + vy];
            const [[x1, y1], [x2, y2]] = [toU(a), toU(b)];
            if (box[2] < x1 || box[0] > x2 || box[3] < y1 || box[1] > y2) {
              const dx = (x1 + x2) / 2 - (box[0] + box[2]) / 2;
              const dy = (y1 + y2) / 2 - (box[1] + box[3]) / 2;
              result.source = translateNodes(result.source, result.select, Math.round(dx), Math.round(dy));
            }
          }
        }
        commit(result.source);
        setSelection({ ids: result.select ?? [], point: null });
        return;
      }
      const start = text.search(/<svg[\s>]/i);
      placeCopies([{ id: '', name: 'pasted', source: prettifySvg(masksAsLayers(text.slice(start))), x: 0, y: 0 }]);
    },
    [placeCopies, flash, sel, doc, commit, fileComponentKeys, pasteFree, kind],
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
      // Text from another app's SVG becomes Motvin text first (its fonts load), then it's pasted.
      void textToLayers(e.clipboardData.getData('text/plain')).then(pasteText);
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

  /** Paste in front, or in back (⌘B), like Illustrator: the copied shapes land right above or below the picked one. */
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
      pasteText(await textToLayers(await navigator.clipboard.readText()));
    } catch {
      flash('Paste blocked — use ⌘V instead');
    }
  };
  /** What's on the clipboard: this editor's own copy when it is there, else the system's (may ask for access). */
  const clipText = async (): Promise<string | null> => {
    try {
      return (await textToLayers(await navigator.clipboard.readText())).trim();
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
    const next = box
      ? translateNodes(
          result.source,
          tops.length ? tops : result.select,
          (old[0] + old[2]) / 2 - (box[0] + box[2]) / 2,
          (old[1] + old[3]) / 2 - (box[1] + box[3]) / 2,
        )
      : result.source;
    // The new shapes take the old ones' place in the layer order, then the old shapes go, as in Figma.
    const olds = outermost(before, sel.ids).map((n) => sourceRef.current.slice(n.start, n.end));
    const nextDoc = parseSvg(next);
    const fresh = new Set(result.select);
    const oldIds = olds.flatMap((m) => {
      const hit = nextDoc.nodes.find((n) => !fresh.has(n.id) && next.slice(n.start, n.end) === m);
      return hit ? [hit.id] : [];
    });
    const topOld = oldIds[oldIds.length - 1];
    const moved = topOld === undefined ? { source: next, select: result.select } : moveNodesTo(next, tops.length ? tops : result.select, topOld, 'after');
    const movedDoc = parseSvg(moved.source);
    const keep = outermost(movedDoc, moved.select ?? []).map((n) => moved.source.slice(n.start, n.end));
    const gone = olds.flatMap((m) => {
      const hit = movedDoc.nodes.find((n) => moved.source.slice(n.start, n.end) === m && !keep.includes(m));
      return hit ? [hit.id] : [];
    });
    const out = deleteNodes(moved.source, gone);
    commit(out);
    setSelection({ ids: shapesByMarkup(out, keep), point: null });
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

  // Android and React Native can't cut a stroke that sits inside or outside its shape: there it's a filled outline,
  // which paper.js works out (loaded once such a stroke is in the file).
  const hasSides = outDoc.source.includes(SIDE_ATTR);
  const [ringsReady, setRingsReady] = useState(false);
  useEffect(() => {
    if (!hasSides || ringsReady) return;
    let on = true;
    void loadPaper().then(() => on && setRingsReady(true));
    return () => {
      on = false;
    };
  }, [hasSides, ringsReady]);
  const codeOf = useCallback(
    (d: SvgDoc, format: CodeFormat) =>
      codeFor(
        (format === 'android' || format === 'native') && d.source.includes(SIDE_ATTR)
          ? exportSvg(d, { ring: ringsReady ? ringsOf(d) : undefined })
          : exportSvg(d),
        format,
        name,
      ),
    [name, ringsReady],
  );
  const code = useMemo(() => codeOf(outDoc, codeFormat), [codeOf, outDoc, codeFormat]);
  const format = CODE_FORMATS.find((f) => f.value === codeFormat)!;
  const copyMain = useCallback(
    (as: CodeFormat = copyFormat) => {
      const f = CODE_FORMATS.find((x) => x.value === as)!;
      copy(codeOf(outDoc, as), `${f.label} copied`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- copy only shows a toast
    [copyFormat, outDoc, codeOf],
  );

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
  // (A slice on the canvas is what it cuts out, not a drawing of its own.)
  const assetFrames = useMemo(() => (allFrames.some((f) => onlySlices(f.source)) ? allFrames.filter((f) => !onlySlices(f.source)) : allFrames), [allFrames]);
  const assetsView = <AssetsPanel icon={{ name, source }} all={assetFrames} fileName={fileName} save={saveBlob} flash={flash} />;
  // Figma's Export on the picked layers: the picked shapes alone, cropped to them; one layer gives its name.
  // The layer that holds the export settings: the picked layer (one shape, a group), or the artboard itself.
  const exportNode = sel.ids.length
    ? (selectedLayer(doc, sel.ids, sel.layer) ?? (sel.ids.length === 1 ? doc.nodes[sel.ids[0]] : null) ?? null)
    : sel.frame
      ? doc.root
      : null;
  const exportName = exportNode && exportNode === doc.root ? name : (exportNode && nameOf(exportNode)) || (sel.ids.length > 1 ? 'selection' : 'layer');
  const exportRows = exportRowsOf(exportNode ? attr(exportNode, EXPORT_ATTR) : undefined);
  const runExport = async (rows: ExportRow[], label: string) => {
    try {
      const out = await exportAssets([{ name: label, source: croppedSvg('keep').svg }], rows, DEFAULT_LOOK, slugName(label));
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
      if (mod && e.altKey && e.code === 'KeyF') {
        // Find and replace text (⌘F finds a layer).
        e.preventDefault();
        return setFinding(true);
      }
      if (mod && k === 'z') {
        // The source box shares one undo history with the canvas.
        if (typing && target?.tagName === 'INPUT') return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (typing) return;
      if (mod && k === 'y') {
        e.preventDefault();
        // ⌘Y is Outline view, like Illustrator; Ctrl+Y (Windows) stays Redo.
        if (e.metaKey) setOutlineView((v) => !v);
        else redo();
        return;
      }
      // A text is picked: Figma's text keys (⌘B, ⌘I, ⌘U, ⇧⌘< and >, ⌥⌘L/T/R…) change it.
      // (Several texts picked: the key changes each of them.)
      const texts = sel.ids.filter((id) => doc.nodes[id] && textOf(doc.nodes[id]));
      const forText = texts.length && texts.length === sel.ids.length ? textKey(e) : null;
      if (forText) {
        e.preventDefault();
        for (const id of texts) textKeyRun(id, forText);
        return;
      }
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
      if (mod && e.shiftKey && e.code === 'Quote') {
        e.preventDefault();
        return togglePixelSnap();
      }
      if (mod && e.shiftKey && !e.altKey && k === 'r' && sel.ids.length) {
        e.preventDefault();
        void pasteReplaceRef.current();
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && k === 'f') {
        // Figma's Find: straight to the box over the layers, its words picked.
        e.preventDefault();
        findLayer();
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && k === 'b' && kind === 'logo') {
        e.preventDefault();
        void pasteBeside('back');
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
        // Editing points: the picked points line up with each other, like Figma's.
        if (vectorOn && (sel.points?.length ?? 0) > 1) return commit(alignPoints(sourceRef.current, sel.points!, ALIGN_KEYS[e.code]));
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
      if ((vectorOn || penInVector) && !mod && !e.altKey && !(penInVector && (e.key === 'Escape' || e.key === 'Enter'))) {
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
          return pickVector(next);
        }
        // P: the pen adds to the shape being edited, like Figma's.
        if (!e.shiftKey && e.code === 'KeyP') {
          e.preventDefault();
          return pickVector('pen');
        }
      }
      if (e.altKey && e.ctrlKey && !e.metaKey && (e.code === 'KeyH' || e.code === 'KeyV') && sel.ids.length) {
        // ⌃⌥H / ⌃⌥V: distribute the picked shapes' spacing, like Figma's.
        e.preventDefault();
        return commit(distributeNodes(sourceRef.current, sel.ids, e.code === 'KeyH' ? 'h' : 'v'));
      }
      if (e.altKey && e.ctrlKey && !e.metaKey && e.code === 'KeyT' && sel.ids.length) {
        // ⌃⌥T: tidy up the picked layers, like Figma's.
        e.preventDefault();
        return commit(tidyNodes(sourceRef.current, sel.ids, snapStep(doc)));
      }
      if (!mod && e.code === 'Slash' && e.altKey !== e.shiftKey && sel.ids.length) {
        // Figma's ⌥/ takes the fill away, ⇧/ the stroke.
        e.preventDefault();
        return dropPaint(e.altKey ? 'fill' : 'stroke');
      }
      if (!mod && e.shiftKey && !e.altKey && e.code === 'Quote') {
        e.preventDefault();
        return setShowGrid((v) => !v);
      }
      if (mod && e.altKey && e.shiftKey && e.code === 'KeyR') {
        // ⌥⇧⌘R: resize to fit, like Figma's.
        e.preventDefault();
        return fitFrame();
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
        joinPicked(e.shiftKey);
      } else if (!mod && e.altKey && !e.shiftKey && e.code === 'KeyL') {
        // ⌥L folds every group in the Layers panel, like Figma's Collapse layers.
        e.preventDefault();
        setCollapseSignal((v) => v + 1);
      } else if (mod && e.altKey && !e.shiftKey && e.code === 'KeyA') {
        e.preventDefault();
        selectMatchingRef.current();
      } else if (mod && e.shiftKey && !e.altKey && k === 'a') {
        e.preventDefault();
        selectInverse();
      } else if (mod && k === 'a') {
        e.preventDefault();
        selectAll();
      } else if (mod && e.altKey && !e.shiftKey && e.code === 'KeyS') {
        // ⌥⌘S: save a named version, like Figma's Save to version history.
        e.preventDefault();
        if (!e.repeat) setVersionsOpen(true);
      } else if (mod && e.altKey && e.shiftKey && e.code === 'KeyS') {
        // ⌥⇧⌘S: save the file to this computer.
        e.preventDefault();
        if (!e.repeat) void saveLocalCopy();
      } else if (!mod && e.altKey && e.shiftKey && ['KeyU', 'KeyS', 'KeyI', 'KeyE'].includes(e.code)) {
        // Figma's boolean keys: ⌥⇧U union, ⌥⇧S subtract, ⌥⇧I intersect, ⌥⇧E exclude.
        e.preventDefault();
        void combine(({ KeyU: 'union', KeyS: 'subtract', KeyI: 'intersect', KeyE: 'exclude' } as const)[e.code as 'KeyU']);
      } else if (mod && (e.altKey || e.shiftKey) && !(e.altKey && e.shiftKey) && e.code === 'KeyO') {
        // ⌥⌘O, and Figma's ⇧⌘O: outline the stroke; picked texts become outlines (Create outlines).
        e.preventDefault();
        const texts = sel.ids.filter((id) => doc.nodes[id] && textOf(doc.nodes[id]));
        if (texts.length && e.shiftKey) logoToolsRef.current?.onOutlineText(texts);
        else void outline();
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
        const layer = selectedLayer(doc, sel.ids, sel.layer);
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
      } else if (e.altKey && e.code === 'KeyK' && ((e.metaKey && e.ctrlKey) || (e.ctrlKey && e.shiftKey))) {
        // ⌃⌥⌘K: go to the main component, like Figma's.
        e.preventDefault();
        if (sel.ids.length) goToMain();
      } else if (mod && e.shiftKey && !e.altKey && e.code === 'KeyS') {
        // ⇧⌘S: convert to slot, like Figma's.
        e.preventDefault();
        slotKeyRef.current?.();
      } else if (!mod && !e.altKey && e.shiftKey && e.code === 'KeyI') {
        // ⇧I: insert a component by name.
        e.preventDefault();
        setInsertOpen(true);
      } else if (!mod && e.altKey && !e.shiftKey && e.code === 'Digit2') {
        // ⌥2: the file's components, in the panel.
        e.preventDefault();
        setPicked([]);
        setSelection(EMPTY_SELECTION);
        setAssetsAsk((n) => n + 1);
      } else if (!mod && !e.altKey && !e.shiftKey && e.code === 'KeyQ') {
        // Q: multi-edit variants on or off.
        e.preventDefault();
        multiKeyRef.current?.();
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
        } else if (e.shiftKey) healPoints();
        // Editing points with none picked: Delete takes nothing (the layer is deleted outside the edit), like Figma.
        else if (vectorOn && !sel.point && !sel.points?.length) return;
        else remove();
      } else if (e.key === 'Escape') {
        if (tool === 'pen' || tool === 'curve') return finishPen();
        // Like Figma: inside a group, Esc goes up to that group; at the top it clears the selection.
        const up = parentLayer(doc, sel.ids, sel.layer);
        setSelection(up ? { ids: shapesWithin(doc, up), layer: up.id, point: null } : EMPTY_SELECTION);
      } else if (e.key === 'Enter' || e.key === '\\') {
        if (tool === 'pen' || tool === 'curve') return finishPen(true);
        e.preventDefault();
        // Enter goes into the icon (its shapes); ⇧Enter or \ goes back up to the icon, like Figma's child/parent keys.
        if (e.shiftKey || e.key === '\\') {
          const up = parentLayer(doc, sel.ids, sel.layer);
          if (up) setSelection({ ids: shapesWithin(doc, up), layer: up.id, point: null });
          else if (sel.ids.length) setSelection(FRAME_SELECTION);
        } else if (sel.frame && doc.shapes.length) setSelection({ ids: doc.shapes.map((n) => n.id), point: null });
        else if (sel.ids.length) enterVector(true);
      } else if (e.key === 'Tab') {
        // Tab / ⇧Tab: the next or previous layer at the same level (a group is one step), like Figma.
        const next = siblingLayer(doc, sel.ids, e.shiftKey, sel.layer);
        if (!next) return;
        e.preventDefault();
        select({ ids: shapesWithin(doc, next), layer: next.id, point: null });
      } else if (e.key.startsWith('Arrow')) {
        if (!sel.ids.length) return;
        e.preventDefault();
        // Like Figma: arrows move one pixel, Shift+arrows ten.
        // (How far is the user's own choice, in Settings: Figma's Nudge amount.)
        const by = readSettings();
        const step = snapStep(doc) * (e.shiftKey ? by.bigNudge : by.nudge);
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        if (mod && !e.altKey) growBy(dx, dy);
        else nudge(dx, dy);
      } else if (!mod && !e.altKey && !e.shiftKey && /^Digit\d$/.test(e.code)) opacityKey(e.code.slice(5));
      else if (!mod && !e.altKey && !e.shiftKey && (e.code === 'BracketRight' || e.code === 'BracketLeft'))
        arrange(e.code === 'BracketRight' ? 'front' : 'back');
      else if (!mod && e.shiftKey && k === 'x') swapPaint();
      else if (!mod && e.shiftKey && k === 'p' && kind === 'logo') chooseTool('pencil');
      else if (!mod && !e.shiftKey && k === 'v') chooseTool('select');
      else if (!mod && !e.altKey && !e.shiftKey && k === 'k') chooseScale();
      else if (!mod && !e.altKey && !e.shiftKey && k === 's') chooseTool('slice');
      else if (!mod && !e.shiftKey && k === 'c') copyMain();
      else if (!mod && k === 'p') chooseTool('pen');
      else if (!mod && !e.shiftKey && k === 'i') pickColour();
      else if (!mod && !e.shiftKey && k === 't' && kind === 'logo') chooseTool('text');
      // Figma's: N is the next artboard, ⇧N the previous one.
      else if (!mod && !e.altKey && k === 'n') stepBoard(e.shiftKey);
      else if (!mod && !e.altKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
        e.preventDefault();
        stepPages(e.key === 'PageUp');
      } else if (!mod && k === 'b' && kind === 'logo') chooseTool(e.shiftKey ? 'blob' : 'brush');
      else if (!mod && e.key === '~' && kind === 'logo') chooseTool('curve');
      else if (!mod && e.altKey && !e.shiftKey && e.code === 'KeyK' && kind === 'logo') chooseTool('knife');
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
    goToMain,
    healPoints,
    joinPicked,
    stepBoard,
    stepPages,
    findLayer,
    kind,
    textKeyRun,
    chooseArrow,
    chooseScale,
    togglePixelSnap,
    opacityKey,
    swapPaint,
    dropPaint,
    growBy,
    fitFrame,
    penInVector,
    pickVector,
    file,
    saveNamedVersion,
    saveLocalCopy,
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
  const mainUnseen = isInstance && !!compKey && !fileComponents.some((c) => c.key === compKey);
  // (Its main may be on a page that's only in Drive so far: those come down when one is looked for.)
  const mainMissing = mainUnseen && !unfinished;
  const lookingFor = unfinished && (mainUnseen || insertOpen);
  useEffect(() => {
    if (!lookingFor) return;
    const id = window.setTimeout(() => void bring(null, true), 0);
    return () => window.clearTimeout(id);
  }, [lookingFor, bring]);
  /** The file's components, each set once (it stands for its variants), for the list and Swap instance. */
  // (A set stands for its top left variant, its default, like Figma's.)
  const setFirst = new Map(
    setSpots.map((s) => [s.key, [...s.mains].sort((a, b) => a.page[0] + a.page[1] - b.page[0] - b.page[1] || a.page[1] - b.page[1])[0].key] as const),
  );
  const componentChoices = fileComponents.filter((c, i) =>
    !c.set ? true : setFirst.has(c.set) ? setFirst.get(c.set) === c.key : fileComponents.findIndex((x) => x.set === c.set) === i,
  );
  // Components that draw this one inside them: putting one of those in it would go round for ever, so they aren't offered.
  const loops = new Set<string>();
  if (selComp && !isInstance && compKey) {
    for (let more = true; more;) {
      more = false;
      for (const c of fileComponents) {
        if (loops.has(c.key) || !c.main) continue;
        const inside = [...c.main.inner.matchAll(/data-mvs-instance="([^"]*)"/g)].map((m) => m[1]);
        if (inside.some((k) => k === compKey || loops.has(k))) more = !!loops.add(c.key);
      }
    }
  }
  const compSets = selComp ? setsOf(allFrames.map((f) => (f.id === activeId ? source : f.source))) : null;
  const compSet = [...(compSets?.values() ?? [])].find((s) => s.variants.some((v) => v.key === compKey)) ?? null;
  /** The component set picked as one. */
  const wholeSet = (() => {
    if (!setPick) return null;
    const s = setSpots.find((x) => x.key === setPick.key && x.home === setPick.home);
    if (!s) return null;
    const frames0 = new Set(s.mains.map((m) => m.frame));
    const on =
      picked.length > 1
        ? picked.length === frames0.size && picked.every((id) => frames0.has(id))
        : frames0.size === 1 && frames0.has(activeId) && sel.ids.length === s.mains.reduce((k, m) => k + m.ids.length, 0);
    return on ? s : null;
  })();
  useEffect(() => {
    setPickRef.current = wholeSet ? setPick : null;
  });
  // The picked set's box goes along when its variants moved as one (a drag, the arrow keys, the panel).
  useEffect(() => {
    if (!wholeSet || !setPick) return;
    const now = boxOffset(wholeSet);
    if (Math.abs(now.size[0] - setPick.size[0]) > 0.01 || Math.abs(now.size[1] - setPick.size[1]) > 0.01) return;
    const [dx, dy] = [setPick.off[0] - now.off[0], setPick.off[1] - now.off[1]];
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
    const put = () => {
      if (pressing.current) return;
      const [a, b, c, d] = wholeSet.rect;
      putFrames(setSetBox(syncedFrames(), setPick.key, setPick.home, [a + dx, b + dy, c + dx, d + dy]));
    };
    // (Mid-drag it waits for the pointer to come up: the canvas shows it moving meanwhile.)
    const t = setInterval(put, 30);
    return () => clearInterval(t);
  });
  /** Moves the picked set, box and all. */
  const moveSetBy = (dx: number, dy: number) => {
    if (!wholeSet) return;
    fixBoxes();
    if (wholeSet.home) return commit(translateNodes(sourceRef.current, sel.ids, dx, dy), 'nudge');
    const ids = [...new Set(wholeSet.mains.map((m) => m.frame))];
    layoutRef.current?.(allFrames.filter((f) => ids.includes(f.id)).map((f) => ({ id: f.id, x: f.x + dx, y: f.y + dy })));
    settleFree(ids);
  };
  /** Add variant from the set itself: after its last one. */
  const addVariantTo = (frame: string, ids: number[]) => {
    const list = syncedFrames();
    const f = list.find((x) => x.id === frame);
    if (!f) return;
    if (frame !== activeRef.current) loadFrame(f, list);
    select({ ids, point: null });
    setTimeout(() => addVariantRef.current?.(), 0);
  };
  const addToSet = () => {
    const m = wholeSet?.mains[wholeSet.mains.length - 1];
    if (m) addVariantTo(m.frame, m.ids);
  };
  /** Its variants marked by their rings: deleted or copied, the others close up. */
  const markedSet = (s: NonNullable<typeof wholeSet>, kind: 'delete' | 'copy', keys: string[], spacing: Spacing) => {
    if (kind === 'delete' && keys.length === s.mains.length) return removeWholeSet();
    fixBoxes();
    const list = syncedFrames();
    const next = reflowSet(list, s, spacing, kind, keys, newFrameId);
    const open = next.find((f) => f.id === activeRef.current) ?? next.find((f) => f.id === s.mains.find((m) => !keys.includes(m.key))?.frame);
    if (!open) return;
    record();
    loadFrame(open, next);
    pickSet(s.key, s.home);
  };
  const setGaps = wholeSet
    ? spacingOf(
        wholeSet.mains.map((m, i) => ({ ids: [i], box: m.flat })),
        1,
      )
    : null;
  const wholeInfo = wholeSet ? setsOf(allFrames.map((f) => (f.id === activeId ? source : f.source))).get(wholeSet.key) : undefined;
  const removeWholeSet = () => {
    if (picked.length) deleteFrames(picked);
    else remove();
    flash('Component set deleted');
  };
  /** Its box as the panel has it: X and Y are where its own top left corner is, turned or not, like Figma's. */
  const shownRect: Rect = (() => {
    if (!wholeSet) return [0, 0, 0, 0];
    const [a, b, c, d] = wholeSet.rect;
    const [x, y] = turnPoint([a, b], wholeSet.angle, middle(wholeSet.rect));
    return [x, y, x + c - a, y + d - b];
  })();
  const setExports = exportRowsOf(wholeSet?.look?.exports?.replace(/\|/g, ';'));
  useEffect(() => {
    // ⇧⌘E on a set: its own settings (none: a 1x PNG).
    if (wholeSet) exportShortcut.current = () => void runExport(setExports.length ? setExports : [{ format: 'png', size: '1x' }], wholeSet.name);
  });
  const setPanel: SetTools | null =
    wholeSet && wholeInfo
      ? {
          ...wholeInfo,
          clash: clashes(wholeInfo),
          rect: shownRect,
          description: fileComponents.find((c) => c.key === wholeInfo.variants[0]?.key)?.desc ?? '',
          onDescribe: (text) =>
            editSets((src) =>
              describe(
                src,
                wholeInfo.variants.map((v) => v.key),
                text,
              ),
            ),
          onRename: (v) => editSets((src) => renameSet(src, wholeInfo.key, v)),
          onRect: (r) => {
            const [dx, dy] = [r[0] - shownRect[0], r[1] - shownRect[1]];
            if (dx || dy) return moveSetBy(dx, dy);
            const [a, b] = wholeSet.rect;
            const next: Rect = [a, b, a + r[2] - r[0], b + r[3] - r[1]];
            sizeSet(wholeSet.key, wholeSet.home, wholeSet.angle ? keepTurn(wholeSet, wholeSet.toPage(next)) : next);
          },
          spacing: setGaps && { x: setGaps.gapX, y: setGaps.gapY },
          onSpacing: (way, gap) => {
            if (setGaps)
              spaceSet(wholeSet.key, wholeSet.home, new Map(respaceShifts(setGaps, gap, way).map((d, i) => [wholeSet.mains[setGaps.items[i].ids[0]].key, d])));
          },
          onAlign: (how) => {
            // To its artboard; out on the canvas there's nothing to line up with, like Figma's.
            const [vx, vy, vw, vh] = viewBoxOf(doc);
            const [a, b, c, d] = turnedBounds(wholeSet.rect, wholeSet.angle);
            moveSetBy(
              how === 'left' ? vx - a : how === 'right' ? vx + vw - c : how === 'hcenter' ? vx + vw / 2 - (a + c) / 2 : 0,
              how === 'top' ? vy - b : how === 'bottom' ? vy + vh - d : how === 'vcenter' ? vy + vh / 2 - (b + d) / 2 : 0,
            );
          },
          onAddVariant: addToSet,
          onAddProp: () =>
            editSets((src) =>
              addProperty(
                src,
                wholeInfo.key,
                freeName(
                  'Property',
                  wholeInfo.props.map((p) => p.name),
                ),
              ),
            ),
          onRenameProp: (prop, v) => {
            // The last property gone, the set is too, like Figma's.
            if (v === null && wholeInfo.props.length < 2) return removeWholeSet();
            editSets((src) => (v === null ? removeProperty(src, wholeInfo.key, prop) : renameProperty(src, wholeInfo.key, prop, v)));
          },
          onOrderProps: (list) => editSets((src) => orderProperties(src, wholeInfo.key, list)),
          onOrderValues: (prop, list) => editSets((src) => orderValues(src, wholeInfo.key, prop, list)),
          onLook: (look, key) => editSets((src) => lookSet(src, wholeInfo.key, look), key && `look:${wholeInfo.key}:${key}`),
          angle: Number(wholeSet.angle.toFixed(2)),
          onTurn: (v) => turnWhole(wholeSet.key, wholeSet.home, v - wholeSet.angle),
          px: wholeSet.home ? effectPx(doc) : 1,
          loose: !wholeSet.home,
          exports: (
            <LayerExport
              name={wholeSet.name}
              rows={setExports}
              setRows={(rows) =>
                editSets(
                  (src) => lookSet(src, wholeInfo.key, { ...wholeInfo.look, exports: exportRowsValue(rows)?.replace(/;/g, '|') }),
                  `look:${wholeInfo.key}:export`,
                )
              }
              preview={() => croppedSvg().svg}
              onExport={(rows) => runExport(rows, wholeSet.name)}
            />
          ),
          multi: { on: false, run: () => multiKeyRef.current?.() },
          link: fileComponents.find((c) => c.key === wholeInfo.variants[0]?.key)?.link ?? '',
          onLink: (v) =>
            editSets((src) =>
              noteMain(
                src,
                wholeInfo.variants.map((x) => x.key),
                LINK_ATTR,
                escapeAttr(v) || null,
              ),
            ),
          onRenameValue: (prop, from, to) => editSets((src) => renameValue(src, wholeInfo.key, prop, from, to)),
          more: [
            { label: 'Duplicate', shortcut: `${mod}D`, onSelect: () => (picked.length ? duplicateFrames(picked) : duplicate()) },
            { label: 'Delete', shortcut: '⌫', onSelect: () => (picked.length ? deleteFrames(picked) : remove()) },
          ],
        }
      : null;
  const combineItem: MenuItem[] = canCombine ? [{ label: 'Combine as variants', onSelect: combineSel }] : [];
  /** What the instance (or the layer picked in it) has of its own, each put back by itself, like Figma's Reset. */
  const changes = isInstance ? changesOn(source, sel.ids) : [];
  const resetOne = (k: string) => commit(resetChanges(sourceRef.current, sel.ids, k === 'all' ? null : (k as (typeof changes)[number]), externalMasters()));
  const resetItems: MenuItem[] = changes.length
    ? [
        { label: 'Reset all changes', value: 'all', onSelect: () => {} },
        { kind: 'separator' },
        ...changes.map((k): MenuItem => ({ label: RESET_LABEL[k], value: k, onSelect: () => {} })),
      ]
    : [];
  /** Figma's related components: the ones beside its main, and those that share the first part of its name. */
  const related: MenuItem[] = (() => {
    if (!isInstance) return [];
    const mine = fileComponents.find((c) => c.key === compKey);
    const group = (n: string) => (n.includes('/') ? n.split('/')[0].trim() : null);
    const near = componentChoices.filter(
      (c) =>
        c.key !== compKey &&
        (!compSet || c.set !== compSet.key) &&
        (!mine ||
          c.frameId === mine.frameId ||
          (group(c.name) !== null && group(c.name) === group(mine.name)) ||
          !!frames.find((f) => f.id === c.frameId)?.free),
    );
    return near.slice(0, 30).map((c) => ({ label: c.name, title: c.desc, value: c.key, onSelect: () => {} }));
  })();
  const canBeSlot = !isInstance && !vectorOn && canSlot(doc, sel.ids);
  const convertToSlot = () => {
    const out = canSlot(parseSvg(sourceRef.current), sel.ids) ? makeSlot(sourceRef.current, sel.ids) : null;
    if (!out || out.source === sourceRef.current) return flash('Pick layers inside a component first');
    applyResult(out);
    flash('Slot made: instances can put their own layers there');
  };
  /** Figma's Multi-edit variants (Q): the same layers in the set's other variants are picked too, and edited together. */
  const inVariant = !!compSet && !isInstance && !!compKey;
  const pickAcross = (mainKey: string, ids: number[]) => {
    const list = syncedFrames();
    const home = list.find((f) => f.id === activeRef.current)!;
    const d = parseSvg(home.source);
    const main = d.nodes.find((n) => attr(n, 'data-mvs-symbol') === mainKey);
    const set = main && attr(main, SET_ATTR);
    if (!main || !set) return false;
    const own = shapesWithin(d, main);
    const at = ids.map((id) => own.indexOf(id)).filter((i) => i >= 0);
    const whole = at.length === own.length;
    const all = [...at.map((i) => own[i])];
    const others: Match[] = [];
    for (const f of list) {
      const fd = f === home ? d : parseSvg(f.source);
      const hits = fd.nodes.flatMap((n) => {
        if (attr(n, SET_ATTR) !== set || (f === home && n.id === main.id)) return [];
        const theirs = shapesWithin(fd, n);
        if (whole) return theirs;
        // The layer with the same name, else the one in the same place of the same kind.
        return at.flatMap((i) => {
          const name = nameOf(d.nodes[own[i]]);
          const same = theirs.find((id) => name && nameOf(fd.nodes[id]) === name);
          const there = theirs[i] !== undefined && fd.nodes[theirs[i]].tag === d.nodes[own[i]].tag ? theirs[i] : undefined;
          return same ?? there ?? [];
        });
      });
      if (!hits.length) continue;
      if (f === home) all.push(...hits);
      else others.push({ frame: f.id, ids: [...new Set(hits)] });
    }
    const pick = [...new Set(all)];
    setSelection({ ids: pick, point: null });
    setAlso({ frame: activeRef.current, key: JSON.stringify(pick), list: others });
    return pick.length > at.length || others.length > 0;
  };
  const toggleMulti = () => {
    if (multi) {
      setMulti(null);
      setAlso(null);
      return setSelection((s) => ({ ...s, ids: s.ids.filter((id) => multi.ids.includes(id)) }));
    }
    if (wholeSet) {
      const m = wholeSet.mains[0];
      if (m.frame !== activeRef.current || picked.length) {
        const f = syncedFrames().find((x) => x.id === m.frame)!;
        loadFrame(f, syncedFrames(), { ids: m.ids, point: null });
      }
      setMulti({ key: m.key, set: wholeSet.key, ids: m.ids });
      return void pickAcross(m.key, m.ids);
    }
    if (!inVariant) return;
    if (!pickAcross(compKey!, sel.ids)) return flash('The other variants have no matching layer');
    setMulti({ key: compKey!, set: compSet!.key, ids: sel.ids });
  };
  /** Puts a component on the canvas at a point (dragged from the list), or in the slot there; with ⌥ in place of the instance there. */
  /** A component dragged from the list: the slot under it lights up. */
  const overFromList = (x: number, y: number, on: boolean) => {
    const to = on && document.elementFromPoint(x, y)?.closest('.mvs-viewport') ? toCanvasRef.current?.(x, y) : null;
    setOverSlot(to ? (instanceAt(syncedFrames(), [to[0], to[1]])?.page ?? null) : null);
  };
  const dropComponent = (key: string, x: number, y: number, swap: boolean) => {
    const over = document.elementFromPoint(x, y);
    const to = over?.closest('.mvs-viewport') && toCanvasRef.current?.(x, y);
    const at: Point | null = to ? [Math.round(to[0]), Math.round(to[1])] : null;
    const main = externalMasters().get(key) ?? mastersOf(sourceRef.current).get(key);
    if (!at || !main) return;
    const list = syncedFrames();
    const spot = instanceAt(list, at);
    const host = spot && list.find((f) => f.id === spot.frame)!;
    const markup = `<g data-mvs-instance="${key}" data-name="${escapeAttr(main.name)}"><g data-mvs-made="symbol"></g></g>`;
    const masters: Masters = new Map(list.flatMap((f) => [...mastersIn(f)]));
    for (const [k, v] of externalMasters()) if (!masters.has(k)) masters.set(k, v);
    const open = (f: StudioFrame, all: StudioFrame[], ids: number[]) => {
      record();
      loadFrame(f, all, { ids, point: null });
    };
    if (spot && host && swap) {
      const source = swapInstance(host.source, shapesWithin(parseSvg(host.source), parseSvg(host.source).nodes[spot.id]), key, main.name, masters);
      const next = { ...host, source };
      return open(
        next,
        list.map((f) => (f.id === host.id ? next : f)),
        shapesWithin(parseSvg(source), parseSvg(source).nodes[spot.id]),
      );
    }
    if (spot?.slot && host) {
      const out = addToSlot(host.source, spot.id, spot.slot, markup, masters);
      const next = { ...host, source: out.source };
      return open(
        next,
        list.map((f) => (f.id === host.id ? next : f)),
        out.select ?? [],
      );
    }
    const board = [...list].reverse().find((f) => {
      const s = iconSize(f.source);
      return !f.free && at[0] >= f.x && at[0] <= f.x + s.w && at[1] >= f.y && at[1] <= f.y + s.h;
    });
    const base: StudioFrame = board ?? {
      id: newFrameId(),
      name: 'Layer',
      source: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="${at[0]} ${at[1]} 24 24" overflow="visible"></svg>`,
      x: at[0],
      y: at[1],
      free: true,
    };
    const d = parseSvg(base.source);
    const edit = appendToRootEdit(d, markup);
    if (!edit) return;
    const drawn = refreshSymbols(applyEdits(base.source, [edit]), masters);
    const g = parseSvg(drawn)
      .nodes.filter((n) => attr(n, 'data-mvs-instance') !== undefined && n.parent === parseSvg(drawn).root?.id)
      .pop();
    const ids = g ? shapesWithin(parseSvg(drawn), g) : [];
    const b = selectionBounds(parseSvg(drawn), ids);
    if (!b) return;
    const [vx, vy, vw] = viewBoxOf(d);
    const u = iconSize(base.source).w / vw;
    const source = translateNodes(drawn, ids, vx + (at[0] - base.x) / u - (b[0] + b[2]) / 2, vy + (at[1] - base.y) / u - (b[1] + b[3]) / 2);
    const next = { ...base, source };
    open(next, board ? list.map((f) => (f.id === next.id ? next : f)) : [...list, next], ids);
  };
  const componentItems: MenuItem[] = selComp
    ? [
        ...(mainMissing ? [{ label: 'Restore main component', onSelect: restoreMainSel }] : [{ label: 'Create instance', onSelect: createInstance }]),
        ...(isInstance && !mainMissing ? [{ label: 'Go to main component', onSelect: goToMain }] : []),
        ...(!isInstance && cameFrom?.key === compKey ? [{ label: 'Return to instance', onSelect: returnToInstance }] : []),
        ...(isInstance && related.length ? [{ label: 'Swap instance', onSelect: () => {}, items: related, onPick: swapInstanceSel }] : []),
        ...(isInstance ? [{ label: 'Reset instance', onSelect: () => {}, items: resetItems, onPick: resetOne, disabled: !resetItems.length }] : []),
        ...(isInstance && !mainMissing ? [{ label: 'Push changes to main component', onSelect: pushToMainSel }] : []),
        ...(!isInstance ? [{ label: 'Add variant', onSelect: addVariantSel }] : []),
        ...combineItem,
        ...(canBeSlot ? [{ label: 'Convert to slot', shortcut: `⇧${mod}S`, onSelect: convertToSlot }] : []),
        { label: isInstance ? 'Detach instance' : 'Detach component', shortcut: `⌥${mod}B`, onSelect: detachInstance },
      ]
    : [
        { label: 'Create component', shortcut: `⌥${mod}K`, onSelect: createComponent, disabled: !sel.ids.length },
        { label: 'Create multiple components', onSelect: createComponents, disabled: pickedLayers(doc, sel.ids).length < 2 },
      ];
  const pasteOver = () => {
    pasteOverAt.current = clock();
    void pasteSvg();
  };
  const hasSel = sel.ids.length > 0;
  const componentRows = componentChoices.map((c) => {
    return { key: c.key, name: c.name, desc: c.desc, where: c.frameName, thumb: c.main && thumbOf(c.main) };
  });
  /** A component in place of what's picked: an instance is swapped, any other layer goes and it comes in its middle. */
  const replaceWith = (key: string) => {
    if (isInstance) return swapInstanceSel(key);
    const main = externalMasters().get(key) ?? mastersOf(sourceRef.current).get(key);
    const b = selectionBounds(doc, sel.ids);
    if (!main || !b || selComp) return insertInstance(key);
    const d = parseSvg(sourceRef.current);
    const edit = appendToRootEdit(d, `<g data-mvs-instance="${key}" data-name="${escapeAttr(main.name)}"><g data-mvs-made="symbol"></g></g>`);
    if (!edit) return;
    const drawn = deleteNodes(refreshSymbols(applyEdits(sourceRef.current, [edit]), externalMasters()), sel.ids);
    const d2 = parseSvg(drawn);
    const g = d2.nodes.filter((n) => attr(n, 'data-mvs-instance') !== undefined && n.parent === d2.root?.id).pop();
    const ids = g ? shapesWithin(d2, g) : [];
    const now = selectionBounds(d2, ids);
    if (!now) return;
    applyResult({ source: translateNodes(drawn, ids, (b[0] + b[2] - now[0] - now[2]) / 2, (b[1] + b[3] - now[1] - now[3]) / 2), select: ids });
  };
  /** An instance's slot changed: the instance stays picked, whatever is in it now. */
  const slotEdit = (next: string) => {
    if (!selComp || next === sourceRef.current) return;
    const d = parseSvg(next);
    applyResult({ source: next, select: shapesWithin(d, d.nodes[selComp.id]) });
  };
  /** Several free layers picked together: they can be grouped, masked or combined. */
  const loosePicked = picked.length > 1 && picked.every((id) => frames.find((f) => f.id === id)?.free);
  /** Figma's Select matching: every layer here with the same paint, effect, font or component. */
  const sameRow = (label: string, by: SameBy, off = false): MenuItem => ({
    label,
    onSelect: () => {
      const ids = selectSame(doc.source, sel.ids, by);
      // On the open canvas, the other top layers that match are picked with it (all of this one, or none of them can be).
      const loose = frames.find((f) => f.id === activeId)?.free && ids.length === doc.shapes.length;
      const more = loose ? allFrames.filter((f) => f.free && f.id !== activeId && allSame(doc.source, sel.ids, by, f.source)).map((f) => f.id) : [];
      const list = allFrames
        .filter((f) => f.id !== activeId)
        .map((f): Match => ({ frame: f.id, ids: [...new Set(sel.ids.slice(0, 1).flatMap((id) => sameIn(doc.source, id, by, f.source)))] }))
        .filter((m) => m.ids.length);
      // (Whole loose layers only: they're picked as such, so they can be grouped, moved and combined.)
      if (more.length && more.length === list.length) return pickRange([activeId, ...more]);
      setSelection({ ids, point: null });
      if (!list.length) return;
      setAlso({ frame: activeId, key: JSON.stringify(ids), list });
      const all = ids.length + list.reduce((n, m) => n + m.ids.length, 0);
      flash(`${all} layers picked in ${list.length + 1} places`);
    },
    disabled: !hasSel || off,
  });
  /** Figma's Select matching layers (⌥⌘A): the layers with this one's name in the other artboards, edited together. */
  const selectMatching = () => {
    if (!sel.ids.length) return;
    const list = allFrames
      .filter((f) => f.id !== activeId)
      .map((f): Match => ({ frame: f.id, ids: [...new Set(sel.ids.flatMap((id) => sameIn(doc.source, id, 'layer', f.source)))] }))
      .filter((m) => m.ids.length);
    if (!list.length) return flash('No matching layers in other artboards');
    setAlso({ frame: activeId, key: JSON.stringify(sel.ids), list });
    flash(`${sel.ids.length + list.reduce((n, m) => n + m.ids.length, 0)} layers picked in ${list.length + 1} places`);
  };
  useEffect(() => {
    selectMatchingRef.current = selectMatching;
  });
  const matched = useMemo(
    () => (also && also.frame === activeId && also.key === JSON.stringify(sel.ids) ? new Map(also.list.map((m) => [m.frame, m.ids])) : null),
    [also, activeId, sel],
  );
  const alsoOver = !!also && !matched;
  useEffect(() => {
    if (!alsoOver) return;
    const t = setTimeout(() => setAlso(null));
    return () => clearTimeout(t);
  }, [alsoOver]);
  // While it's on, another layer picked in the set brings its own matches; anything outside the set ends it.
  const followMulti = useEffectEvent(() => {
    if (!multi || matched) return;
    if (inVariant && compSet!.key === multi.set) {
      setMulti({ key: compKey!, set: multi.set, ids: sel.ids });
      pickAcross(compKey!, sel.ids);
    } else setMulti(null);
  });
  useEffect(() => {
    const t = setTimeout(followMulti, 0);
    return () => clearTimeout(t);
  }, [sel, activeId, picked]);
  // Whether other artboards have layers that match this one (Figma shows its Select matching layers button only then).
  const [hasMatch, setHasMatch] = useState<string | null>(null);
  const matchKey = !vectorOn && sel.ids.length && allFrames.length > 1 ? `${activeId}:${sel.ids.join()}` : null;
  const findMatch = useEffectEvent((key: string) => {
    const at = sel.ids[0];
    setHasMatch(allFrames.some((f) => f.id !== activeId && !f.free && sameIn(doc.source, at, 'layer', f.source).length) ? key : null);
  });
  useEffect(() => {
    if (!matchKey) return;
    // Not while layers are being picked quickly: it reads every artboard.
    const t = setTimeout(() => findMatch(matchKey), 150);
    return () => clearTimeout(t);
  }, [matchKey]);
  // The buttons beside the picked layer's name, like Figma's: they change with what's picked.
  const quickLayer = hasSel ? selectedLayer(doc, sel.ids, sel.layer) : null;
  const quickText = !!quickLayer && !!textOf(quickLayer);
  const quickBool = boolGroupOf(doc, sel.ids);
  const wholeBool = quickBool && shapesWithin(doc, quickBool).every((id) => sel.ids.includes(id)) ? quickBool : null;
  const many = loosePicked || pickedLayers(doc, sel.ids).length > 1;
  /** The picked variant's set's corner: its X and Y count from there, like Figma's. */
  const variantSet = isInstance || many || !compKey ? undefined : setSpots.find((x) => x.mains.some((m) => m.key === compKey));
  const variantSpot: [number, number] | undefined = variantSet && [variantSet.rect[0], variantSet.rect[1]];
  const variantTurn = ((): { at: [number, number]; angle: number } | undefined => {
    const m = variantSet?.angle ? variantSet.mains.find((x) => x.key === compKey) : undefined;
    // (Only the whole variant, not a layer in it.)
    if (!variantSet || !m || m.ids.length !== sel.ids.length || !m.ids.every((id) => sel.ids.includes(id))) return undefined;
    const r = variantSet.fromPage(m.flat);
    return { at: [r[0] - variantSet.rect[0], r[1] - variantSet.rect[1]], angle: variantSet.angle };
  })();
  const quick: QuickTools | null =
    (!hasSel && !loosePicked) || (hasSel && sel.ids.every((id) => isSlice(doc.nodes[id])))
      ? null
      : {
          component:
            selComp && !many
              ? null
              : {
                  create: createComponent,
                  many: many ? createComponents : undefined,
                  set: many && !pickedMains.some((m) => m.set) ? createComponentSet : undefined,
                },
          mask: { on: onMask, run: maskSelection },
          bool: { now: wholeBool ? boolOf(wholeBool) : null, run: (op) => void combine(op), flatten: () => (many || wholeBool ? join() : toPath()) },
          edit:
            hasSel && !quickText && !selComp && (quickLayer ? quickLayer.tag !== 'g' : pickedLayers(doc, sel.ids).every((n) => n.tag !== 'g' && !textOf(n)))
              ? () => (penInVector ? chooseTool('select') : vectorOn ? setVector(null) : enterVector(true))
              : undefined,
          matching: hasMatch !== null && hasMatch === matchKey ? selectMatching : undefined,
          text: quickText
            ? {
                bound: boundVariable(doc, [quickLayer.id], 'text-content'),
                words: textOf(quickLayer)!.text,
                onBind: (v) => varTools.onBindProp('text-content', v, [quickLayer.id]),
              }
            : undefined,
          multi: multi || (inVariant && compSet.variants.length > 1) ? { on: !!multi, run: toggleMulti } : undefined,
          variant: selComp && !isInstance && !many ? addVariantSel : undefined,
          more: selComp && !many ? componentItems : undefined,
          mod,
        };
  useEffect(() => {
    slotKeyRef.current = convertToSlot;
    multiKeyRef.current = toggleMulti;
  });
  const noText = !sel.ids.some((id) => textOf(doc.nodes[id]));
  const selectSameItem: MenuItem = {
    label: 'Select same',
    onSelect: () => {},
    disabled: !hasSel,
    items: [
      sameRow('Fill', 'fill'),
      sameRow('Stroke', 'stroke'),
      sameRow('Fill and stroke', 'look'),
      sameRow('Effect', 'effect'),
      ...(noText ? [] : [sameRow('Font', 'font'), sameRow('Text properties', 'text')]),
      sameRow('Instance', 'instance', !selComp),
    ],
  };
  const matchItem: MenuItem = { label: 'Select matching layers', shortcut: `⌥${mod}A`, onSelect: selectMatching, disabled: !hasSel || allFrames.length < 2 };
  /** Figma's Select layer: everything under the right-click, the top layer first, groups included. */
  const openLayer = useCallback(
    (id: string, ids: number[]) => {
      activateFrame(id);
      setSelection({ ids, point: null });
    },
    [activateFrame],
  );
  const layersHere = (): MenuItem[] => {
    if (!contextAt) return [];
    const names = layerNames(doc);
    const seen = new Set<number>();
    const rows: MenuItem[] = [];
    for (const id of canvasShapesAt(contextAt.x, contextAt.y)) {
      const n = doc.nodes[id];
      if (!n) continue;
      const groups = [];
      for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (doc.nodes[p].tag === 'g' && names.has(p)) groups.push(p);
      for (const g of [id, ...groups]) {
        if (seen.has(g)) continue;
        seen.add(g);
        const ids = g === id ? [id] : shapesWithin(doc, doc.nodes[g]);
        rows.push({
          label: names.get(g) ?? 'Layer',
          checked: selectedLayer(doc, sel.ids, sel.layer)?.id === g,
          onSelect: () => setSelection({ ids, layer: g, point: null }),
        });
      }
    }
    return rows;
  };
  const quickItems: MenuItem[] = [
    {
      label: 'Go to My files',
      icon: <MenuGlyph d="M3.5 7.5a2 2 0 012-2h3.6c.5 0 1 .2 1.4.6l1.4 1.4h6.6a2 2 0 012 2V17a2 2 0 01-2 2h-13a2 2 0 01-2-2z" />,
      onSelect: () => fadeTo(() => router.push('/studio')),
    },
    {
      label: 'Settings',
      icon: (
        <MenuGlyph d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z">
          <circle cx="12" cy="12" r="3" />
        </MenuGlyph>
      ),
      onSelect: () => router.push('/studio/settings'),
    },
    {
      label: 'New artboard',
      icon: (
        <MenuGlyph d="M12 9v6M9 12h6">
          <rect x="4" y="4" width="16" height="16" rx="5" />
        </MenuGlyph>
      ),
      onSelect: () => addFrame(false),
    },
  ];

  /** Figma's Move to page: the file's other pages. */
  const moveItem: MenuItem = {
    label: 'Move to page',
    onSelect: () => {},
    disabled: pages.length < 2 || (!hasSel && !sel.frame && !picked.length),
    items: pages.filter((p) => p.id !== pageId && !isDivider(p)).map((p) => ({ label: p.name, onSelect: () => void moveToPage(p.id) })),
  };
  const rotateItems: MenuItem[] = [
    { label: 'Rotate 180°', onSelect: () => turn(180), disabled: !hasSel },
    { label: 'Rotate 90° left', onSelect: () => turn(-90), disabled: !hasSel },
    { label: 'Rotate 90° right', onSelect: () => turn(90), disabled: !hasSel },
  ];
  /** What works on picked points, like Figma's vector menu. */
  const pointItems: MenuItem[] = sel.point
    ? [
        { kind: 'separator' },
        { label: 'Join selection', shortcut: `${mod}J`, onSelect: () => joinPicked(false), disabled: sel.points?.length !== 2 },
        { label: 'Smooth join selection', shortcut: `⇧${mod}J`, onSelect: () => joinPicked(true), disabled: sel.points?.length !== 2 },
        { label: 'Delete and heal selection', shortcut: '⇧⌫', onSelect: healPoints },
      ]
    : [];
  const alignTo = (how: (typeof ALIGN_KEYS)[string]) => {
    const [x, y, w, h] = viewBoxOf(doc);
    commit(alignNodes(sourceRef.current, sel.ids, how, [x, y, x + w, y + h]));
  };
  const menus: Menu[] = [
    {
      label: 'File',
      items: [
        { label: 'New artboard', onSelect: () => addFrame(false) },
        { label: 'New file', onSelect: newFile },
        { label: 'Import SVG…', onSelect: () => fileRef.current?.click() },
        { label: 'Place image…', shortcut: `⇧${mod}K`, onSelect: () => layerImageRef.current?.click() },
        { label: 'Libraries…', onSelect: openLibs },
        { label: 'Place picture…', shortcut: `⇧${mod}P`, onSelect: () => imageRef.current?.click() },
        { label: 'Paste SVG', onSelect: pasteSvg },
        { kind: 'separator' },
        { label: 'Export…', shortcut: `⇧${mod}E`, onSelect: () => exportShortcut.current() },
        { label: 'Download SVG', onSelect: downloadSvg },
        { label: 'Download PNG (512)', onSelect: downloadPng },
        { kind: 'separator' },
        ...(file
          ? [
              { label: 'Save local copy', shortcut: `⌥⇧${mod}S`, onSelect: () => void saveLocalCopy() },
              { label: 'Save to version history…', shortcut: `⌥${mod}S`, onSelect: () => setVersionsOpen(true) },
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
              { label: 'Paste in front', onSelect: () => void pasteBeside('front') },
              {
                label: 'Paste over selection',
                shortcut: `⇧${mod}V`,
                onSelect: pasteOver,
              },
              { label: 'Paste in back', shortcut: `${mod}B`, onSelect: () => void pasteBeside('back') },
            ]
          : []),
        { kind: 'separator' },
        {
          label: 'Find a layer',
          shortcut: `${mod}F`,
          onSelect: findLayer,
        },
        { label: 'Find and replace text', shortcut: `⌥${mod}F`, onSelect: () => setFinding(true) },
        { label: 'Tidy SVG', onSelect: tidy },
        { label: 'Select all', shortcut: `${mod}A`, onSelect: selectAll },
        { label: 'Select inverse', shortcut: `⇧${mod}A`, onSelect: selectInverse, disabled: !hasSel },
        selectSameItem,
        matchItem,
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
        { label: 'Scale', shortcut: 'K', checked: scaleOn, onSelect: chooseScale },
        { label: 'Hand', shortcut: 'H', checked: tool === 'hand', onSelect: () => chooseTool('hand') },
        { label: 'Artboard', shortcut: 'F', checked: tool === 'artboard', onSelect: () => chooseTool('artboard') },
        { label: 'Slice', shortcut: 'S', checked: tool === 'slice', onSelect: () => chooseTool('slice') },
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
              { label: 'Pencil', shortcut: '⇧P', checked: tool === 'pencil', onSelect: () => chooseTool('pencil') },
              { label: 'Brush', shortcut: 'B', checked: tool === 'brush', onSelect: () => chooseTool('brush') },
              { label: 'Blob brush', shortcut: '⇧B', checked: tool === 'blob', onSelect: () => chooseTool('blob') },
              { label: 'Curvature', shortcut: '⇧~', checked: tool === 'curve', onSelect: () => chooseTool('curve') },
              { label: 'Knife', shortcut: '⌥K', checked: tool === 'knife', onSelect: () => chooseTool('knife') },
              { label: 'Text', shortcut: 'T', checked: tool === 'text', onSelect: () => chooseTool('text') },
            ] as const)
          : []),
      ],
    },
    {
      label: 'Object',
      items: [
        { label: 'Group selection', shortcut: `${mod}G`, onSelect: group, disabled: !hasSel && !loosePicked },
        { label: 'Frame selection', shortcut: `⌥${mod}G`, onSelect: frameSelection, disabled: !hasSel },
        ...componentItems,
        {
          label: onMask ? 'Remove mask' : 'Use as mask',
          shortcut: mod === '⌘' ? '⌃⌘M' : 'Ctrl+Alt+M',
          onSelect: maskSelection,
          disabled: !hasSel && !loosePicked,
        },
        { label: 'Ungroup', shortcut: `⇧${mod}G`, onSelect: ungroup, disabled: !inGroup },
        { kind: 'separator' },
        { label: 'Bring to front', shortcut: `⌥${mod}]`, onSelect: () => arrange('front'), disabled: !hasSel && !loosePicked },
        { label: 'Bring forward', shortcut: `${mod}]`, onSelect: () => arrange('forward'), disabled: !hasSel && !loosePicked },
        { label: 'Send backward', shortcut: `${mod}[`, onSelect: () => arrange('backward'), disabled: !hasSel && !loosePicked },
        { label: 'Send to back', shortcut: `⌥${mod}[`, onSelect: () => arrange('back'), disabled: !hasSel && !loosePicked },
        { kind: 'separator' },
        { label: 'Union selection', shortcut: '⌥⇧U', onSelect: () => void combine('union'), disabled: !hasSel && !loosePicked },
        { label: 'Subtract selection', shortcut: '⌥⇧S', onSelect: () => void combine('subtract'), disabled: !hasSel && !loosePicked },
        { label: 'Intersect selection', shortcut: '⌥⇧I', onSelect: () => void combine('intersect'), disabled: !hasSel && !loosePicked },
        { label: 'Exclude selection', shortcut: '⌥⇧E', onSelect: () => void combine('exclude'), disabled: !hasSel && !loosePicked },
        { kind: 'separator' },
        { label: 'Flatten', shortcut: `${mod}E`, onSelect: () => (sel.ids.length > 1 ? join() : toPath()), disabled: !hasSel },
        { label: 'Outline stroke', shortcut: `⇧${mod}O`, onSelect: () => void outline(), disabled: !hasSel },
        { label: 'Convert to stroke', onSelect: () => void toStroke(), disabled: !canStroke },
        {
          label: 'Create brush',
          disabled: !hasSel,
          onSelect: () => {},
          items: [
            { label: 'Stretch brush', onSelect: () => void createBrush('stretch'), disabled: !hasSel },
            { label: 'Scatter brush', onSelect: () => void createBrush('scatter'), disabled: !hasSel },
          ],
        },
        { label: 'Rasterize selection', onSelect: () => void rasterize(), disabled: !hasSel },
        { label: 'Remove fill', shortcut: '⌥/', onSelect: () => dropPaint('fill'), disabled: !hasSel },
        { label: 'Remove stroke', shortcut: '⇧/', onSelect: () => dropPaint('stroke'), disabled: !hasSel },
        { label: 'Tidy up', shortcut: '⌃⌥T', onSelect: () => commit(tidyNodes(sourceRef.current, sel.ids, snapStep(doc))), disabled: sel.ids.length < 2 },
        { label: 'Resize to fit', shortcut: `⌥⇧${mod}R`, onSelect: fitFrame, disabled: !doc.shapes.length },
        { label: 'Edit vector', shortcut: '↵', onSelect: enterVector, disabled: !hasSel },
        { label: 'Pixel fit', onSelect: fitPixels, disabled: !doc.shapes.length },
        { label: 'Simplify path', onSelect: () => void simplify(), disabled: !doc.shapes.length },
        { kind: 'separator' },
        { label: allHidden ? 'Show' : 'Hide', shortcut: `⇧${mod}H`, onSelect: toggleHidden, disabled: !hasSel },
        { label: allLocked ? 'Unlock' : 'Lock', shortcut: `⇧${mod}L`, onSelect: toggleLock, disabled: !hasSel },
        { label: 'Unlock all', onSelect: () => commit(unlockAll(sourceRef.current)), disabled: !doc.source.includes(' data-locked=') },
        moveItem,
      ],
    },
    {
      label: 'Arrange',
      items: [
        { label: 'Round to pixels', onSelect: roundToPixels, disabled: !hasSel },
        { kind: 'separator' },
        { label: 'Align left', shortcut: '⌥A', onSelect: () => alignTo(ALIGN_KEYS.KeyA), disabled: !hasSel },
        { label: 'Align horizontal centres', shortcut: '⌥H', onSelect: () => alignTo(ALIGN_KEYS.KeyH), disabled: !hasSel },
        { label: 'Align right', shortcut: '⌥D', onSelect: () => alignTo(ALIGN_KEYS.KeyD), disabled: !hasSel },
        { label: 'Align top', shortcut: '⌥W', onSelect: () => alignTo(ALIGN_KEYS.KeyW), disabled: !hasSel },
        { label: 'Align vertical centres', shortcut: '⌥V', onSelect: () => alignTo(ALIGN_KEYS.KeyV), disabled: !hasSel },
        { label: 'Align bottom', shortcut: '⌥S', onSelect: () => alignTo(ALIGN_KEYS.KeyS), disabled: !hasSel },
        { kind: 'separator' },
        {
          label: 'Distribute horizontal spacing',
          shortcut: '⌃⌥H',
          onSelect: () => commit(distributeNodes(sourceRef.current, sel.ids, 'h')),
          disabled: sel.ids.length < 3,
        },
        {
          label: 'Distribute vertical spacing',
          shortcut: '⌃⌥V',
          onSelect: () => commit(distributeNodes(sourceRef.current, sel.ids, 'v')),
          disabled: sel.ids.length < 3,
        },
        { label: 'Pack horizontal', onSelect: () => commit(packNodes(sourceRef.current, sel.ids, 'h')), disabled: sel.ids.length < 2 },
        { label: 'Pack vertical', onSelect: () => commit(packNodes(sourceRef.current, sel.ids, 'v')), disabled: sel.ids.length < 2 },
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
        ...rotateItems,
        ...pointItems,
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
              { label: 'Background blur', onSelect: () => runEffect('live-backdrop', {}), disabled: !hasSel },
              { label: 'Drop shadow', onSelect: () => runEffect('live-soft', {}), disabled: !hasSel },
              { label: 'Inner shadow', onSelect: () => runEffect('live-inner', {}), disabled: !hasSel },
              { label: 'Noise', onSelect: () => runEffect('live-grain', {}), disabled: !hasSel },
              { label: 'Texture', onSelect: () => runEffect('live-texture', {}), disabled: !hasSel },
              { label: 'Glass', onSelect: () => runEffect('live-glass', {}), disabled: !hasSel },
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
        { label: 'Snap to pixel grid', shortcut: `⇧${mod}'`, onSelect: togglePixelSnap, checked: pixelSnap },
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
        { label: 'Zoom to fit', shortcut: '⇧1', onSelect: () => setFitSignal((n) => n + 1) },
        { label: 'Zoom to selection', shortcut: '⇧2', onSelect: () => setZoomSignal((n) => n + 1) },
        { kind: 'separator' },
        { label: 'Next artboard', shortcut: 'N', onSelect: () => stepBoard(false) },
        { label: 'Previous artboard', shortcut: '⇧N', onSelect: () => stepBoard(true) },
        { label: 'Next page', shortcut: 'Page down', onSelect: () => stepPages(false), disabled: pages.length < 2 },
        { label: 'Previous page', shortcut: 'Page up', onSelect: () => stepPages(true), disabled: pages.length < 2 },
      ],
    },
    {
      label: 'Share',
      items: [
        { label: 'Copy link', onSelect: () => void shareFile() },
        { label: 'Copy SVG', onSelect: () => copy(svgOut, 'SVG copied') },
        { label: 'Copy React component', onSelect: () => copy(codeFor(svgOut, 'react', name), 'React copied') },
      ],
    },
    {
      label: 'Preferences',
      items: [
        { label: 'Keep tool selected after use', checked: prefs.keepTool, onSelect: () => togglePref('keepTool') },
        { label: 'Highlight layers on hover', checked: prefs.hoverOutline, onSelect: () => togglePref('hoverOutline') },
        { label: 'Show size under selection', checked: prefs.showSizes, onSelect: () => togglePref('showSizes') },
        { label: 'Use smart quotes', checked: prefs.smartQuotes, onSelect: () => togglePref('smartQuotes') },
        { label: 'Invert zoom direction', checked: prefs.invertZoom, onSelect: () => togglePref('invertZoom') },
        { label: 'Snap to pixel grid', checked: pixelSnap, onSelect: togglePixelSnap },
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
      { label: 'Copy link', onSelect: () => void shareFile() },
      {
        label: 'Copy as code',
        onSelect: () => {},
        items: CODE_FORMATS.filter((f) => f.value !== 'svg').map((f) => ({
          label: f.label,
          onSelect: () => copy(codeOf(pickedDoc(), f.value), `${f.label} copied`),
        })),
      },
      { label: 'Copy as SVG', onSelect: () => copy(sel.ids.length ? croppedSvg().svg : pickedSvg(), 'SVG copied') },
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
        { label: 'Duplicate', onSelect: () => void duplicatePage(pageMenu.id) },
        { kind: 'separator' },
        { label: 'Delete', onSelect: () => void deletePage(pageMenu.id), disabled: pages.length < 2 },
        { kind: 'separator' },
        { label: 'Add page divider', onSelect: () => addDivider(pageMenu.id) },
      ]
    : [];
  const under = contextAt && hasSel ? layersHere() : [];
  const below: MenuItem[] = (contextAt?.below ?? []).map((b) => ({ label: b.label, onSelect: () => openLayer(b.id, b.ids) }));
  const contextItems: MenuItem[] = hasSel
    ? [
        ...(under.length + below.length
          ? [{ label: 'Select layer', onSelect: () => {}, items: [...under, ...below] } satisfies MenuItem, { kind: 'separator' } as const]
          : []),
        { label: 'Copy', shortcut: `${mod}C`, onSelect: () => void copyToClipboard() },
        { label: 'Cut', shortcut: `${mod}X`, onSelect: () => void copyToClipboard().then(cutSelection) },
        { label: 'Paste', shortcut: `${mod}V`, onSelect: () => void pasteSvg() },
        { label: 'Paste to replace', shortcut: `⇧${mod}R`, onSelect: () => void pasteReplace() },
        copyPasteAs,
        { kind: 'separator' },
        { label: 'Duplicate', shortcut: `${mod}D`, onSelect: duplicate },
        {
          label: 'Rename',
          shortcut: `${mod}R`,
          disabled: !hasSel,
          onSelect: () => {
            const layer = selectedLayer(doc, sel.ids, sel.layer);
            if (layer) setRenaming(layer.id);
          },
        },
        { label: 'Delete', shortcut: '⌫', onSelect: remove },
        { kind: 'separator' },
        { label: 'Group selection', shortcut: `${mod}G`, onSelect: group, disabled: !hasSel && !loosePicked },
        { label: 'Frame selection', shortcut: `⌥${mod}G`, onSelect: frameSelection, disabled: !hasSel },
        ...componentItems,
        {
          label: onMask ? 'Remove mask' : 'Use as mask',
          shortcut: mod === '⌘' ? '⌃⌘M' : 'Ctrl+Alt+M',
          onSelect: maskSelection,
          disabled: !hasSel && !loosePicked,
        },
        { label: 'Ungroup', shortcut: `⇧${mod}G`, onSelect: ungroup, disabled: !inGroup },
        { kind: 'separator' },
        { label: 'Bring to front', shortcut: `⌥${mod}]`, onSelect: () => arrange('front'), disabled: !hasSel && !loosePicked },
        { label: 'Bring forward', shortcut: `${mod}]`, onSelect: () => arrange('forward'), disabled: !hasSel && !loosePicked },
        { label: 'Send backward', shortcut: `${mod}[`, onSelect: () => arrange('backward'), disabled: !hasSel && !loosePicked },
        { label: 'Send to back', shortcut: `⌥${mod}[`, onSelect: () => arrange('back'), disabled: !hasSel && !loosePicked },
        { kind: 'separator' },
        { label: 'Union selection', shortcut: '⌥⇧U', onSelect: () => void combine('union'), disabled: !hasSel && !loosePicked },
        { label: 'Subtract selection', shortcut: '⌥⇧S', onSelect: () => void combine('subtract'), disabled: !hasSel && !loosePicked },
        { label: 'Intersect selection', shortcut: '⌥⇧I', onSelect: () => void combine('intersect'), disabled: !hasSel && !loosePicked },
        { label: 'Exclude selection', shortcut: '⌥⇧E', onSelect: () => void combine('exclude'), disabled: !hasSel && !loosePicked },
        { kind: 'separator' },
        { label: 'Flatten', shortcut: `${mod}E`, onSelect: () => (sel.ids.length > 1 ? join() : toPath()), disabled: !hasSel },
        { label: 'Outline stroke', shortcut: `⇧${mod}O`, onSelect: () => void outline(), disabled: !hasSel },
        { label: 'Convert to stroke', onSelect: () => void toStroke(), disabled: !canStroke },
        {
          label: 'Create brush',
          disabled: !hasSel,
          onSelect: () => {},
          items: [
            { label: 'Stretch brush', onSelect: () => void createBrush('stretch'), disabled: !hasSel },
            { label: 'Scatter brush', onSelect: () => void createBrush('scatter'), disabled: !hasSel },
          ],
        },
        { label: 'Rasterize selection', onSelect: () => void rasterize(), disabled: !hasSel },
        { label: 'Remove fill', shortcut: '⌥/', onSelect: () => dropPaint('fill'), disabled: !hasSel },
        { label: 'Remove stroke', shortcut: '⇧/', onSelect: () => dropPaint('stroke'), disabled: !hasSel },
        { label: 'Tidy up', shortcut: '⌃⌥T', onSelect: () => commit(tidyNodes(sourceRef.current, sel.ids, snapStep(doc))), disabled: sel.ids.length < 2 },
        { label: 'Resize to fit', shortcut: `⌥⇧${mod}R`, onSelect: fitFrame, disabled: !doc.shapes.length },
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
        ...rotateItems,
        ...pointItems,
        moveItem,
        { label: 'Round to pixels', onSelect: roundToPixels },
        { kind: 'separator' },
        { label: 'Select all', shortcut: `${mod}A`, onSelect: selectAll },
        { label: 'Select inverse', shortcut: `⇧${mod}A`, onSelect: selectInverse },
        selectSameItem,
        matchItem,
      ]
    : picked.length
      ? [
          { label: 'Copy', shortcut: `${mod}C`, onSelect: () => void copyToClipboard() },
          { label: 'Cut', shortcut: `${mod}X`, onSelect: () => void copyToClipboard().then(cutSelection) },
          { label: 'Paste', shortcut: `${mod}V`, onSelect: () => void pasteSvg() },
          { kind: 'separator' },
          ...(loosePicked
            ? [
                { label: 'Group selection', shortcut: `${mod}G`, onSelect: group },
                { label: 'Create component', shortcut: `⌥${mod}K`, onSelect: createComponent },
                { label: 'Create multiple components', onSelect: createComponents },
                ...combineItem,
                { label: 'Use as mask', shortcut: mod === '⌘' ? '⌃⌘M' : 'Ctrl+Alt+M', onSelect: maskSelection },
                { label: 'Flatten', shortcut: `${mod}E`, onSelect: join },
                { kind: 'separator' as const },
              ]
            : []),
          { label: `Duplicate ${picked.length} ${loosePicked ? 'layers' : 'icons'}`, shortcut: `${mod}D`, onSelect: () => duplicateFrames(picked) },
          moveItem,
          { label: `Delete ${picked.length} ${loosePicked ? 'layers' : 'icons'}`, shortcut: '⌫', onSelect: () => deleteFrames(picked) },
        ]
      : [
          { label: 'New artboard', onSelect: () => addFrame(false) },
          ...(sel.frame
            ? [
                { label: 'Duplicate icon', shortcut: `${mod}D`, onSelect: () => addFrame(true) },
                { label: 'Resize to fit', shortcut: `⌥⇧${mod}R`, onSelect: fitFrame, disabled: !doc.shapes.length },
                { label: 'Delete icon', onSelect: deleteFrame },
                moveItem,
                thumbId === activeId
                  ? { label: 'Restore default thumbnail', onSelect: () => setThumb(null) }
                  : { label: 'Set as thumbnail', onSelect: () => setThumb(activeId) },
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
          { label: 'Zoom to fit', shortcut: '⇧1', onSelect: () => setFitSignal((n) => n + 1) },
          { label: uiHidden ? 'Show UI' : 'Hide UI', shortcut: `${mod}\\`, onSelect: () => setUiHidden((v) => !v) },
          { label: panelsCollapsed ? 'Expand panels' : 'Collapse panels', shortcut: `⇧${mod}\\`, onSelect: () => setPanelsCollapsed((v) => !v) },
        ];

  /** The top bar's Insert and Shapes menus (built when opened). */
  const tools: ToolItem[] = [
    {
      id: 'move',
      label: tool === 'hand' ? 'Hand (H)' : scaleOn ? 'Scale (K)' : 'Move (V)',
      icon: tool === 'hand' ? ToolIcon.hand : scaleOn ? ToolIcon.scale : ToolIcon.select,
      active: tool === 'select' || tool === 'hand',
      onClick: () => (scaleOn ? chooseScale() : chooseTool(tool === 'hand' ? 'hand' : 'select')),
      group: [
        { id: 'select', label: 'Move', shortcut: 'V', icon: ToolIcon.select, active: tool === 'select', onClick: () => chooseTool('select') },
        { id: 'hand', label: 'Hand tool', shortcut: 'H', icon: ToolIcon.hand, active: tool === 'hand', onClick: () => chooseTool('hand') },
        { id: 'scale', label: 'Scale', shortcut: 'K', icon: ToolIcon.scale, active: scaleOn, onClick: chooseScale },
      ],
    },
    {
      id: 'artboard',
      label: tool === 'slice' ? 'Slice (S)' : 'Artboard (F)',
      icon: tool === 'slice' ? ToolIcon.slice : ToolIcon.artboard,
      active: tool === 'artboard' || tool === 'slice',
      onClick: () => chooseTool(tool === 'slice' ? 'slice' : 'artboard'),
      group: [
        { id: 'artboard', label: 'Artboard', shortcut: 'F', icon: ToolIcon.artboard, active: tool === 'artboard', onClick: () => chooseTool('artboard') },
        { id: 'slice', label: 'Slice', shortcut: 'S', icon: ToolIcon.slice, active: tool === 'slice', onClick: () => chooseTool('slice') },
      ],
    },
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
        slice: 'Slice',
      }[lastShape],
      icon: ToolIcon[lastShape],
      active: tool !== 'slice' && (DRAW_TOOLS as readonly string[]).includes(tool),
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
            label: { pencil: 'Pencil (⇧P)', brush: 'Brush (B)', blob: 'Blob brush (⇧B)', curve: 'Curvature (⇧~)', knife: 'Knife (⌥K)' }[lastFree],
            icon: ToolIcon[lastFree],
            active: tool === 'pencil' || tool === 'brush' || tool === 'blob' || tool === 'curve' || tool === 'knife',
            current: lastFree,
            onClick: () => chooseTool(lastFree),
            group: [
              { id: 'pencil', label: 'Pencil', shortcut: '⇧P', icon: ToolIcon.pencil, active: tool === 'pencil', onClick: () => chooseTool('pencil') },
              { id: 'brush', label: 'Brush', shortcut: 'B', icon: ToolIcon.brush, active: tool === 'brush', onClick: () => chooseTool('brush') },
              { id: 'blob', label: 'Blob brush', shortcut: '⇧B', icon: ToolIcon.blob, active: tool === 'blob', onClick: () => chooseTool('blob') },
              { id: 'curve', label: 'Curvature', shortcut: '⇧~', icon: ToolIcon.curve, active: tool === 'curve', onClick: () => chooseTool('curve') },
              { id: 'knife', label: 'Knife', shortcut: '⌥K', icon: ToolIcon.knife, active: tool === 'knife', onClick: () => chooseTool('knife') },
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
        { id: 'union', label: 'Union', shortcut: '⌥⇧U', icon: ToolIcon.union, disabled: !hasSel && !loosePicked, onClick: () => void combine('union') },
        {
          id: 'subtract',
          label: 'Subtract',
          shortcut: '⌥⇧S',
          icon: ToolIcon.subtract,
          disabled: !hasSel && !loosePicked,
          onClick: () => void combine('subtract'),
        },
        {
          id: 'intersect',
          label: 'Intersect',
          shortcut: '⌥⇧I',
          icon: ToolIcon.intersect,
          disabled: !hasSel && !loosePicked,
          onClick: () => void combine('intersect'),
        },
        { id: 'exclude', label: 'Exclude', shortcut: '⌥⇧E', icon: ToolIcon.exclude, disabled: !hasSel && !loosePicked, onClick: () => void combine('exclude') },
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
  // The size in the title: the open artboard's, or with a free layer open, the artboard it goes back to.
  const titleFrame = activeFrame.free ? frames.findLast((f) => !f.free) : undefined;
  const iconW = doc.root ? (attr(doc.root, 'width') ?? String(vbW)) : String(vbW);
  const iconH = doc.root ? (attr(doc.root, 'height') ?? String(vbH)) : String(vbH);
  const titleSize = !activeFrame.free ? { w: iconW, h: iconH } : titleFrame ? iconSize(titleFrame.source) : null;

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
    <PageColours.Provider value={pageColours}>
      <ContrastBack.Provider value={contrastBack}>
        <OtherTiles.Provider value={otherTiles}>
          <div
            className={`mvs-app${uiHidden ? ' is-ui-hidden' : ''}${panelsCollapsed ? ' is-panels-collapsed' : ''}${prefs.showSizes ? '' : ' is-no-sizes'}${prefs.hoverOutline ? '' : ' is-no-hover'}`}
            onContextMenu={(e) => {
              // Like Figma and Framer: the browser's own menu never shows in the editor (top bar, panels,
              // empty spots), only in text boxes, where copy and paste are useful.
              if (!(e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) e.preventDefault();
            }}
          >
            {finding && (
              <FindText
                frames={allFrames}
                onShow={(t) => {
                  if (t.frame !== activeRef.current) activateFrame(t.frame);
                  setSelection({ ids: [t.id], point: null });
                  setZoomSignal((n) => n + 1);
                }}
                onReplace={(found, rules) => void replaceTexts(found, rules)}
                onClose={() => setFinding(false)}
              />
            )}
            {versionsOpen && (
              <VersionHistory fileId={file.id} onSave={saveNamedVersion} onRestore={(v) => void restoreVersion(v)} onClose={() => setVersionsOpen(false)} />
            )}
            <MemoryWarning onSave={() => saveNowRef.current()} onTips={() => setPerfAt(document.querySelector('.mvs-perf-btn')?.getBoundingClientRect() ?? null)} />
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
            {libsOpen && (
              <LibrariesPanel
                owner={file.owner}
                fileId={file.id}
                make={makeFileLibrary}
                used={libs}
                fresh={freshLibs}
                onUse={(list) => void applyLibraries(list)}
                onUpdate={updateLibraries}
                onDone={flash}
                onClose={() => setLibsOpen(false)}
              />
            )}
            {keysOpen && <ShortcutsPanel mod={mod} logo={kind === 'logo'} onClose={() => setKeysOpen(false)} />}
            {insertOpen && (
              <ComponentPicker
                list={componentRows}
                canSwap={sel.ids.length > 0}
                onPick={(key, swap) => (swap ? replaceWith(key) : insertInstance(key))}
                onClose={() => setInsertOpen(false)}
              />
            )}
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
                <strong>{fileName || name}</strong>
                <p>Editing works on a computer or tablet. Open this link on a bigger screen to keep designing.</p>
                <div className="mvs-phone-actions">
                  <button type="button" className="mvs-phone-btn is-primary" onClick={() => copy(svgOut, 'SVG copied')}>
                    Copy SVG
                  </button>
                  <button type="button" className="mvs-phone-btn" onClick={downloadSvg}>
                    Download SVG
                  </button>
                  <button type="button" className="mvs-phone-btn is-ghost" onClick={() => fadeTo(() => router.push('/studio'))}>
                    Go to My files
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
                <span className="mvs-collapsed-name">{fileName}</span>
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
                <TitlePopover
                  title={fileName}
                  onRename={setFileName}
                  folders={folders ?? []}
                  folderId={projectId}
                  onFolder={moveToFolder}
                  onCreateFolder={newFolder}
                />
                {/* The artboard's size. It stays while a free layer is picked, so picking one doesn't shift the title. */}
                {!emptyBoard && titleSize && (
                  <span className="mvs-title-chip">
                    {titleSize.w} × {titleSize.h}
                  </span>
                )}
                <span className={`mvs-save mvs-save--${saveState}`} role="status" title={full?.message}>
                  {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? (full?.short ?? 'Not saved') : online ? 'Saved' : 'Saved · Offline'}
                </span>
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
                  <svg
                    style={{ width: 16, height: 16, flex: 'none' }}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 12h3.5l2.5-6.5 4.5 13 3-8.5 1.5 2H21" />
                  </svg>
                </button>
                <button type="button" className="mvs-soft-btn" data-tip="Copy a link to a copy of this file" onClick={() => void shareFile()}>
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
                multiple
                hidden
                onChange={async (e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = '';
                  if (files.length) await placeSvgs(await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() }))));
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
                        const old = stylesRef.current.colour.find((c) => c.id === styleId);
                        if (!old?.picture) return;
                        // A new picture, the style's adjustments and fit kept.
                        const style = { ...old, picture: { ...old.picture, href, w: width, h: height } };
                        setStyles(
                          'colour',
                          stylesRef.current.colour.map((c) => (c.id === styleId ? style : c)),
                          (src) => restylePicture(src, style),
                        );
                      })
                      .catch((err: Error) => flash(err.message));
                    return;
                  }
                  // From the Fill card (Replace, or a solid fill turned into a picture), else a new layer.
                  const targets = imagePickFor.current;
                  imagePickFor.current = null;
                  if (!targets?.ids.length) return startPlacing(all);
                  if (targets.letters !== undefined) return fillLettersWith(picture, targets.ids[0], targets.letters, targets.layer);
                  fillShapesWith(picture, targets.ids, targets.prop);
                }}
              />
              <input
                ref={videoRef}
                type="file"
                accept="video/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  const targets = imagePickFor.current;
                  imagePickFor.current = null;
                  if (file && targets) setVideoFor({ file, ...targets });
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
                if (svgFile) {
                  // Like Figma: every SVG dropped comes in as layers where it lands; nothing on the canvas is replaced.
                  const at = toCanvasRef.current?.(e.clientX, e.clientY);
                  const files = dropped.filter((f) => f.type === 'image/svg+xml' || f.name.endsWith('.svg'));
                  void Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() }))).then((list) => placeSvgs(list, at));
                }
                if (picture) {
                  // Over a shape of the open artboard or layer: that shape takes the picture as its fill.
                  const hit = document
                    .elementsFromPoint(e.clientX, e.clientY)
                    .map((el) => el.getAttribute('data-shape-id'))
                    .find((v) => v !== null);
                  placeImageLayer(pictures, toCanvasRef.current?.(e.clientX, e.clientY), hit ? Number(hit) : canvasShapeAt(e.clientX, e.clientY));
                }
              }}
              onContextMenu={(e) => {
                const target = e.target as HTMLElement;
                // Text fields keep the browser's own menu (copy, paste…); the edit panel shows none.
                if (target.closest('input, textarea, [contenteditable="true"], .mvs-side')) return;
                e.preventDefault();
                // Right-clicking a shape that isn't selected selects it first, like Figma.
                const hit = target.closest<SVGElement>('[data-shape-id]');
                const id = hit ? Number(hit.dataset.shapeId) : target.closest('svg.mvs-canvas') ? (canvasShapeAt(e.clientX, e.clientY) ?? NaN) : NaN;
                // Several layers picked, this one among them: they all stay picked.
                if (Number.isFinite(id) && !sel.ids.includes(id) && !picked.includes(activeId)) {
                  // Its top group, like a click's; only once inside that group, the layer itself.
                  let top = doc.nodes[id];
                  while (top && top.parent !== null && doc.nodes[top.parent].parent !== null) top = doc.nodes[top.parent];
                  const all = top && top.id !== id ? shapesWithin(doc, top) : [id];
                  setSelection({ ids: all.some((x) => sel.ids.includes(x)) ? [id] : all, point: null });
                }
                openMenuAt(e.clientX, e.clientY);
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
                onSelect={pickLayer}
                picked={picked}
                matched={matched}
                onPickToggle={togglePick}
                onPickRange={pickRange}
                onToggleVisible={toggleVisible}
                onToggleLock={toggleLayerLock}
                onRenameLayer={renameLayer}
                renaming={renaming}
                onRenamingStarted={doneRenaming}
                onMoveLayers={moveLayers}
                onMoveAcross={moveAcross}
                onMoveFrame={orderFrame}
                onSetChange={changeSet}
                setPick={wholeSet ? setPick : null}
                onPickSet={pickSet}
                onRenameNext={setRenaming}
                onZoomTo={zoomToPick}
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

              {videoFor && (
                <VideoFrame
                  file={videoFor.file}
                  onClose={closeVideo}
                  onUse={(picture) => {
                    closeVideo();
                    if (videoFor.letters !== undefined) fillLettersWith(picture, videoFor.ids[0], videoFor.letters, videoFor.layer);
                    else fillShapesWith(picture, videoFor.ids, videoFor.prop);
                  }}
                />
              )}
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
                waiting={pageComing !== null}
                onMenu={openMenuSoon}
                doc={typingDoc}
                name={name}
                onRename={renameIcon}
                frameAt={{ id: activeFrame.id, x: activeFrame.x, y: activeFrame.y }}
                others={otherFrames}
                activeFree={!!activeFrame.free}
                onDrawFree={drawFree}
                onFreehandFree={freehandFree}
                onStartFree={startFree}
                toCanvasRef={toCanvasRef}
                canvasBg={pageBg}
                matched={matched}
                cropGhost={cropGhost}
                onCropScale={cropScale}
                gradHandles={gradHandles}
                fxHandles={fxHandles}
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
                onFramesMoved={framesDropped}
                onDragOver={dragOver}
                overSet={overSet}
                setPick={wholeSet ? setPick : null}
                onPickSet={pickSet}
                onSizeSet={sizeSet}
                onTurnSet={turnWhole}
                onRenameComponent={renameComponent}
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
                onCancelEdit={cancelEdit}
                onLive={live}
                onPenClick={penClick}
                onPenBend={penBendAt}
                onTextClick={textClick}
                onEditText={editText}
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
                zoomSignal={zoomSignal}
                invertZoom={prefs.invertZoom}
                onGuides={(g) => commit(setRootAttr(sourceRef.current, GUIDES_ATTR, guidesValue(g)), 'guides')}
                modes={<ModeSwitch kind={kind} mode={mode} onKind={changeKind} onMode={setMode} />}
                pixelSnap={pixelSnap}
                vectorFile={kind === 'logo'}
                onCopied={onCopied}
                vectorTool={vectorOn ? vector : null}
                onEnterVector={enterVector}
                onMakeComponent={createComponent}
                variantPicked={selComp && !isInstance && !vectorOn && attr(selComp, SET_ATTR) !== undefined && !wholeSet ? compKey : undefined}
                onAddVariant={addVariantSel}
                onAddToSet={wholeSet ? addToSet : undefined}
                onSpaceSet={spaceSet}
                onMarkedSet={markedSet}
                overSlot={overSlot}
                showKeylines={keylines}
                splitGuide={splitGuide}
                vectorBar={
                  (vectorOn && vector) || (penInVector && tool === 'pen') ? (
                    <VectorBar
                      tool={penInVector ? 'pen' : vector!}
                      onTool={pickVector}
                      onPixelFit={fitPixels}
                      onSimplify={() => void simplify()}
                      keylines={keylines}
                      onKeylines={() => setKeylines((v) => !v)}
                      onDone={() => (penInVector ? chooseTool('select') : setVector(null))}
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
                  if (!readSettings().keepTool) chooseTool('select');
                }}
                zoomSlot={zoomSlot}
              />

              <EditPanel
                onFit={fitFrame}
                gridStyles={gridStyleTools}
                onGridPicked={() => setShowLayout(true)}
                kind={kind}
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
                onReleaseMask={maskSelection}
                editing={vectorOn}
                logo={logoTools}
                picture={pictureTools}
                images={imageTools}
                sourceView={sourceView}
                codeView={codeView}
                assetsView={assetsView}
                layerExport={layerExport}
                scaleBy={scaleOn ? scaleSelection : null}
                styles={styleTools}
                brushes={brushTools}
                libraries={<LibrariesSection used={libs} fresh={freshLibs} onOpen={openLibs} onUpdate={updateLibraries} />}
                variables={varTools}
                component={
                  selComp
                    ? {
                        kind: isInstance ? 'instance' : 'main',
                        name: compSet?.name ?? nameOf(selComp) ?? 'Component',
                        mainMissing,
                        description: fileComponents.find((c) => c.key === compKey)?.desc ?? '',
                        onDescribe: (text) => compKey && editSets((src) => describe(src, compSet?.variants.map((v) => v.key) ?? [compKey], text)),
                        components: componentChoices
                          .filter((c) => isInstance || !loops.has(c.key))
                          .map((c) => ({
                            key: c.key,
                            name: c.name,
                            desc: c.desc,
                            where: c.frameName,
                            has: c.set ? fileComponents.filter((x) => x.set === c.set).map((x) => x.key) : [c.key],
                            current: c.key === compKey || (!!c.set && c.set === compSet?.key),
                          })),
                        set: compSet && compKey ? { ...compSet, current: compKey, clash: clashes(compSet) } : null,
                        props: inOrder(layerProps(doc, selComp), fileComponents.find((c) => c.key === compKey)?.order),
                        canBe: propKindsFor(doc, sel.ids),
                        link: fileComponents.find((c) => c.key === compKey)?.link ?? '',
                        onLink: (v) =>
                          compKey && editSets((src) => noteMain(src, compSet?.variants.map((x) => x.key) ?? [compKey], LINK_ATTR, escapeAttr(v) || null)),
                        onOrderProps: (keys) =>
                          compKey && editSets((src) => noteMain(src, compSet?.variants.map((x) => x.key) ?? [compKey], ORDER_ATTR, keys.join(';'))),
                        onHover: (ids) =>
                          setLayerHover(
                            ids
                              ? {
                                  frame: activeId,
                                  ids: ids.flatMap((id) => (doc.nodes[id]?.tag === 'g' ? shapesWithin(doc, doc.nodes[id]) : [id])),
                                  open: true,
                                }
                              : null,
                          ),
                        onPrefer: (at, keys) => commit(setAttrsOn(sourceRef.current, at, { [PREFER_ATTR]: keys.join(',') || null })),
                        onSwapDefault: (at, key) => {
                          const m = externalMasters().get(key) ?? mastersOf(sourceRef.current).get(key);
                          if (m) commit(swapInstance(sourceRef.current, shapesWithin(doc, doc.nodes[at]), key, m.name, externalMasters()));
                        },
                        exposed: isInstance ? [] : exposable(doc, selComp).filter((n) => compSets?.size || layerProps(doc, doc.nodes[n.id]).length),
                        onExpose: (id, on) => commit(setAttrsOn(sourceRef.current, [id], { [EXPOSE_ATTR]: on ? null : 'off' })),
                        slots: slotsOf(doc, selComp),
                        canSlot: canBeSlot,
                        onMakeSlot: convertToSlot,
                        onRenameSlot: (from, to) => compKey && editSets((src) => renameSlot(src, compSet?.variants.map((x) => x.key) ?? [compKey], from, to)),
                        onSlotAdd: (slot, key) => {
                          const m = externalMasters().get(key) ?? mastersOf(sourceRef.current).get(key);
                          if (m)
                            applyResult(
                              addToSlot(
                                sourceRef.current,
                                selComp.id,
                                slot,
                                `<g data-mvs-instance="${key}" data-name="${escapeAttr(m.name)}"><g data-mvs-made="symbol"></g></g>`,
                                externalMasters(),
                              ),
                            );
                        },
                        onSlotReset: (slot) => slotEdit(resetSlot(sourceRef.current, selComp.id, slot, externalMasters())),
                        onSlotEmpty: (slot) => slotEdit(emptySlot(sourceRef.current, selComp.id, slot, externalMasters())),
                        resets: resetItems,
                        onResetOne: resetOne,
                        onReturn: !isInstance && cameFrom?.key === compKey ? returnToInstance : undefined,
                        onAddVariant: addVariantSel,
                        onCombine: canCombine ? combineSel : undefined,
                        onRename: (v) =>
                          compSet
                            ? editSets((src) => renameSet(src, compSet.key, v))
                            : compKey && !isInstance
                              ? renameComponent('main', compKey, v)
                              : commit(setAttrsOn(sourceRef.current, [selComp.id], { 'data-name': v })),
                        onValue: (prop, v) => {
                          if (!compSet || !compKey) return;
                          if (!isInstance) return editSets((src) => setVariantValue(src, compSet.key, compKey, prop, v));
                          const to = variantFor(compSet, compKey, prop, v);
                          if (to) swapInstanceSel(to);
                        },
                        onMakeProp: (k) => commit(makeProp(sourceRef.current, sel.ids, k)),
                        onRenameLayerProp: (k, from, to) => compKey && editSets((src) => renameProp(src, compKey, compSet?.key ?? null, k, from, to)),
                        onShow: (at, on) => commit(setShown(sourceRef.current, at, on)),
                        nested: nestedOf(doc, selComp).map((n) => ({
                          ...n,
                          set: [...(compSets?.values() ?? [])].find((s) => s.variants.some((v) => v.key === n.key)) ?? null,
                        })),
                        onNestedValue: (n, prop, v) => {
                          const to = n.set && variantFor(n.set, n.key, prop, v);
                          if (to) commit(setSwap(sourceRef.current, sel.ids, n.index, to));
                        },
                        onWords: (id, text) => restyleText(id, { text }),
                        onSwapInside: (prop, key) => commit(setSwap(sourceRef.current, sel.ids, prop, key)),
                        onGoToMain: goToMain,
                        onReset: resetInstanceSel,
                        onSwap: swapInstanceSel,
                        onDetach: detachInstance,
                        onCreateInstance: createInstance,
                        onRestore: restoreMainSel,
                      }
                    : null
                }
                componentList={componentRows}
                onDropComponent={dropComponent}
                onOverComponent={overFromList}
                assetsAsk={assetsAsk}
                quick={quick}
                setTitle={selComp && !many ? compSet?.name : undefined}
                setPanel={setPanel}
                posFrom={variantSpot}
                posTurn={variantTurn}
                onInsertComponent={insertInstance}
                alsoPicked={matched ? [...matched.values()].reduce((n, ids) => n + ids.length, 0) : 0}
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
                  ) : emptyBoard || canvasOnly || (tool === 'select' && !picked.length && !sel.ids.length && !sel.point && !sel.frame) ? (
                    <CanvasPanel
                      components={
                        componentRows.length > 0 && (
                          <Section title="Components">
                            <ComponentsList list={componentRows} onInsert={insertInstance} onDrop={dropComponent} onOver={overFromList} focus={assetsAsk} />
                          </Section>
                        )
                      }
                      bg={pageBg}
                      onBg={setPageBg}
                      styles={styleTools}
                      variables={varTools}
                      libraries={<LibrariesSection used={libs} fresh={freshLibs} onOpen={openLibs} onUpdate={updateLibraries} />}
                    />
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
                        layers: loosePicked,
                        quick: loosePicked ? quick : null,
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
            <MissingFonts
              missing={missing}
              asked={fontAsked}
              used={() => [
                ...new Set(
                  pagesWithOpen()
                    .flatMap((p) => p.frames)
                    .filter((f) => f.source.includes(TEXT_ATTR))
                    .flatMap((f) => parseSvg(f.source).nodes.flatMap((n) => textOf(n)?.font ?? [])),
                ),
              ]}
              onReplace={swapFonts}
              onDone={flash}
            />
            {toast && (
              <div className="mvs-toast" role="status">
                {toast}
              </div>
            )}
          </div>
        </OtherTiles.Provider>
      </ContrastBack.Provider>
    </PageColours.Provider>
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
