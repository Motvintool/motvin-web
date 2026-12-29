'use client';

import { effectsText, SET_EFFECTS, setEffects, setOpacity } from '@/lib/studio/setLook';
import type { OwnBrush } from '@/lib/studio/libraries';
import { useStudioTheme } from '@/lib/studio/theme';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { dragByHead } from './popDrag';
import {
  alignNodes,
  distributeNodes,
  tidyNodes,
  pickedLayers,
  listColors,
  moveHandleIn,
  replaceColor,
  localBox,
  inFrame,
  rotateNodes,
  rotOf,
  setLocalSize,
  selectedLayer,
  selectionBounds,
  setAttrsOn,
  setSize,
  resizeArtboardPx,
  setSelectionBox,
  type Align,
} from '@/lib/studio/edit';
import { fmt } from '@/lib/studio/pathData';
import { exportSvg, isSlice } from '@/lib/studio/share';
import { ARC_ATTR, arcOf, shapeHandles } from '@/lib/studio/shapes';
import { FillBody, madeText, PAINT_TYPE_LABEL, PaintTypes } from './FillCard';
import { dragShift, noDragShift, subscribeDragShift } from './dragShift';
import { layerPicking, setLayerPicking, type PaintTarget } from './paintEditing';
import { asFill, paintPicture } from '@/lib/studio/letterPaint';
import { typedNumber } from '@/lib/studio/typedNumber';
import { mirroringOf, setMirroring, type Mirroring } from '@/lib/studio/mirroring';
import {
  defaultLayout,
  evenSizes,
  gridArea,
  gridFits,
  GRID_KINDS,
  LAYOUT_ATTR,
  layoutPresets,
  layoutValue,
  parseLayout,
  RATIOS,
  type LayoutGrid,
} from '@/lib/studio/layoutGrid';
import {
  attr,
  inherited,
  nodeMarkup,
  parseSvg,
  FRAME_FILL,
  PREVIEW_BG,
  PREVIEW_MASK,
  RATIO_LOCK,
  viewBoxOf,
  type SvgDoc,
  type SvgNode,
} from '@/lib/studio/svgDoc';
import {
  ColourPicker,
  ColourSwatch,
  DROPPER_ICON,
  HexField,
  PercentField,
  PickerShelves,
  inkHex,
  shownHex,
  useDropper,
  type PaintChange,
  type PickerShelf,
} from './ColourPicker';
import { besidePanel, type PopAt } from './popover';
import { joinColour as withAlpha, letterBlend, linkOf, splitColour as partsOf, withBlend } from '@/lib/studio/letterColours';
import { canSide, SIDE_ATTR } from '@/lib/studio/strokeSide';
import { Eye, layerNames } from './LayersPanel';
import { snapStep } from './StudioCanvas';
import { SIDE_WIDTHS_ATTR } from '@/lib/studio/sideWidths';
import { dashPattern, miterAngle, miterLimit, SIDES, SIDES_ATTR, setSides, setSideWidths, setWholeWidth, sidesOf, widthsOf } from '@/lib/studio/sides';
import { respace, smartSpacing } from '@/lib/studio/spacing';
import { KEEP_ATTR, keepRatio, ratioLocked } from '@/lib/studio/ratio';
import { endsOf, LINE_ENDS, setLineEnds, type LineEnd } from '@/lib/studio/ends';
import { alignPoints, canRound, roundedCorner, roundPoints } from '@/lib/studio/points';
import {
  ADJUST_KEYS,
  IMAGE_MODES,
  imageFillOf,
  NO_ADJUST,
  fillBox,
  updateImageFill,
  type AdjustKey,
  type ImageChange,
  type ImageAdjust,
  type ImageFill,
  type ImageMode,
} from '@/lib/studio/imageFill';
import { addFillLayer, BLEND_ATTR, fillLayers, moveFillLayer, moveFillTo, removeFillLayer, setFillLayer, type FillLayer } from '@/lib/studio/fills';
import { gradientOf, setGradient, setSpiky, spikyOf, type Gradient } from '@/lib/studio/logo';
import { FontPicker, localFamilies } from './FontPicker';
import { ALIGN_GLYPHS, Choices, LineHeight, SLIDERS, TypeSettings, type FamilyWeights } from './TypeSettings';
import { FontVarButton, LinkedStyle, StyleForm, StylesButton, StylesSection, styleSwatch, type StyleTools } from './StylesUI';
import { readStyle } from '@/lib/studio/fontNames';
import { ARTBOARD_GROUPS } from './ArtboardPresets';
import { familyGuess, fontsByIds, knownFont, parseWebFont, styleName, webFontId, type WebFont } from '@/lib/studio/fonts';
import {
  addFontFile,
  FONTS_CAME,
  listFonts,
  listAt,
  LOGO_FONTS,
  removeFont,
  textFrame,
  textOf,
  lettersStyle,
  oneColour,
  type RunKey,
  type RunStyle,
  type LogoFont,
  type LogoText,
  type TextAlign,
  type TextVAlign,
} from '@/lib/studio/text';
import type { Reference } from '@/lib/studio/reference';
import type { TraceDetail, TraceOptions } from '@/lib/studio/trace';
import type { Distort, Pathfinder } from '@/lib/studio/pathfx';
import { BOOL_OFF_ATTR, boolGroupOf, paintTargetsOf } from '@/lib/studio/boolLive';
import {
  LIVE_ATTR,
  liveGroupOf,
  parseLive,
  WARP_STYLES,
  withoutMasks,
  maskLayersIn,
  isMasking,
  maskOf,
  setMask,
  type LiveEffect,
  type MaskKind,
  type WarpStyle,
  effectPx,
} from '@/lib/studio/warp';
import { exportFromSource } from '@/lib/studio/share';
import { symbolOf } from '@/lib/studio/symbols';
import type { PropKind } from '@/lib/studio/variantNotes';
import type { ComponentSet, LayerProp, Nested } from '@/lib/studio/variants';
import { lineAngle, lineAt, lineOf, type BlurDir } from '@/lib/studio/backdrop';
import {
  BRUSH_ATTR,
  brushStyle,
  ownBrushStyle,
  DEFAULT_DYNAMIC,
  parseStrokeStyle,
  SCATTER_BRUSHES,
  STRETCH_BRUSHES,
  strokeStyleValue,
  type StrokeStyle,
} from '@/lib/studio/strokeStyle';
import { STYLE_EFFECT_KINDS, unlinkChangedPicture, type ColourStyle } from '@/lib/studio/styles';
import { BLEND_MODES, logoColors, type ArrowStyle, type BlendMode, type BrushMode, type Harmony, type PatternKind, setStrokeSide } from '@/lib/studio/paint';
import { setFxOpen, setPaintOpen } from './paintEditing';
import { ContextMenu, type MenuItem } from './MenuBar';
import { pickRows } from './MenuBar';
import { ComponentsList, SortList, type ComponentRow } from './ComponentPicker';
import type { Slot } from '@/lib/studio/instanceEdits';
import { turnPoint } from '@/lib/studio/setBox';
import type { SetLook } from '@/lib/studio/variants';
import { QuickActions, type QuickTools } from './QuickActions';
import type { GridStyle } from '@/lib/studio/files';
import {
  ApplyVarButton,
  CreateVarPop,
  DETACH,
  IconBtn,
  LayerModesSection,
  VAR_ICON,
  VarChip,
  VariablesSection,
  VarLibrary,
  VarSlot,
  type VarTools,
} from './VariablesUI';
import {
  boundVariable,
  cssName,
  joinColour,
  leafOf,
  NUMBER_SCOPE,
  pickable,
  resolveVariable,
  selectionColours,
  TEXT_PROPS,
  type TextProp,
  splitColour,
  VAR_ATTR,
  varAttr,
  type NumberProp,
  type Paint as VarPaint,
} from '@/lib/studio/variables';
import type { StudioTool } from '@/lib/studio/files';
import { STUDIO_TOOLS } from '@/lib/studio/tools';
import type { Selection } from './StudioCanvas';

/**
 * The Studio's edit panel, docked on the right: Edit changes whatever is
 * selected (or the whole icon when nothing is), Code shows it as code, Assets downloads it.
 * Every control writes through `apply`, so it all lands in undo.
 */

type Apply = (fn: (source: string) => string, key?: string | null) => void;

/** The placed picture's controls (logos): show, fade, size, trace. */
export type PictureTools = {
  picture: Reference | null;
  tracing: boolean;
  onPlace: () => void;
  onChange: (next: Reference) => void;
  onRemove: () => void;
  onTrace: (opts: TraceOptions) => void;
};

/** Picture layers (image fills, like Figma's): the actions that need a file picker, the canvas or a download. */
export type ImageTools = {
  /** Picks a picture: replaces the shapes' pictures (or gives solid-filled shapes one). */
  onChoose: (ids: number | number[], letters?: string | null, layer?: number, prop?: 'fill' | 'stroke') => void;
  /** The same with a frame of a video. (`letters`: for the picked letters of a text instead, and the paint they have.) */
  onVideo: (ids: number | number[], letters?: string | null, layer?: number, prop?: 'fill' | 'stroke') => void;
  /** Back to the picture's own pixel size and shape. */
  onResetSize: (id: number) => void;
  /** Crop on the canvas (Figma's crop mode); null ends it. `layer`: a picture in the shape's fill stack, by place. */
  onCrop: (id: number | null, layer?: number | null, prop?: 'fill' | 'stroke') => void;
  cropping: number | null;
  croppingLayer: number | null;
  croppingProp: 'fill' | 'stroke';
  /** Saves the picture itself as a PNG. */
  onExport: (id: number) => void;
  /** Image Trace: the picture layer becomes vector shapes on top of it (the picture is hidden). */
  onTrace: (id: number, opts: TraceOptions) => void;
  tracing: boolean;
};

type Props = {
  /** Gives every other artboard on the page this artboard's layout grids (one undo step); absent with one artboard. */
  onLayoutToAll?: (grids: LayoutGrid[], width: number) => void;
  gridStyles?: GridStyleTools;
  /** Resize to fit: the artboard wraps its drawing (one undo step). */
  onFit?: () => void;
  /** Picture layers. */
  images?: ImageTools;
  /** The placed picture (logos). */
  picture?: PictureTools | null;
  doc: SvgDoc;
  selection: Selection;
  apply: Apply;
  onCopy: (text: string, message: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onConvert: () => void;
  /** Takes the mask off the picked mask group (or mask layer). */
  onReleaseMask: () => void;
  /** Point editing is on: the panel shows only the points' settings and the paint, like Figma's. */
  editing?: boolean;
  /** The editable SVG source (Inspect → Source). */
  sourceView: ReactNode;
  /** Export code (Code → Code). */
  codeView: ReactNode;
  /** Downloads (the Assets tab in Edit mode). */
  assetsView: ReactNode;
  /** Figma's Export section for the picked layers (shown while something is picked). */
  layerExport?: ReactNode;
  /** Figma's Scale tool is on: scale the picked layers by a percentage (strokes, radii, text and effects too). */
  scaleBy?: ((k: number) => void) | null;
  /** The Artboard tool (or an empty canvas): its size list takes the Edit tab, like Figma's frame presets. */
  artboards?: ReactNode;
  /** The picked main component or instance, like Figma's component section. */
  component?: ComponentTools | null;
  /** Every component in the file (Figma's Assets): click one to place an instance. */
  componentList?: ComponentRow[];
  /** One dragged onto the canvas (`swap`: ⌥, in place of the instance there). */
  onDropComponent?: (key: string, x: number, y: number, swap: boolean) => void;
  onOverComponent?: (x: number, y: number, on: boolean) => void;
  /** Goes up each time the list is asked for (⌥2). */
  assetsAsk?: number;
  onInsertComponent?: (key: string) => void;
  /** A set or one of its variants picked: it goes by the set's name, like Figma's. */
  setTitle?: string;
  /** Where X and Y count from: a variant's set, like Figma's. */
  posFrom?: [number, number];
  /** In a turned set, X, Y and Rotate are along the set's own sides: where the variant is there, and the set's angle. */
  posTurn?: { at: [number, number]; angle: number };
  /** A component set picked as one: its own panel. */
  setPanel?: SetTools | null;
  /** The buttons beside the picked layer's name. */
  quick?: QuickTools | null;
  /** How many matching layers elsewhere are picked along with these. */
  alsoPicked?: number;
  /** Colour and text styles, like Figma's. */
  styles?: StyleTools;
  /** The brushes made in this file (and its libraries'). */
  brushes?: BrushTools;
  /** The Libraries section, shown with nothing picked. */
  libraries?: ReactNode;
  /** Colour variables, like Figma's (bind a fill or stroke, create, open the table, artboard modes). */
  variables?: VarTools;
  /** Size variants of the open artboard (a Figma-like variant set for icons): its sizes, add one, open one. */
  variants?: { base: string; items: { id: string; size: number; active: boolean }[]; onAdd: (size: number) => void; onOpen: (id: string) => void } | null;
  mode: PanelMode;
  /** Several icons (artboards) picked: the panel lays them out instead, like Figma's frame selection. */
  icons?: IconsGroup | null;
  /** The open icon's spot on the canvas (X, Y), shown when nothing inside it is selected. */
  place?: { x: number; y: number; onPlace: (x: number, y: number) => void } | null;
  /** Logo files only: Illustrator-like tools for the picked shapes. */
  logo?: LogoTools | null;
};

export type LogoTools = {
  /** Copies spread evenly around the logo's centre (the count includes the picked shapes). */
  onRepeat: (count: number) => void;
  /** A flipped copy across the logo's centre line. */
  onMirror: (axis: 'h' | 'v') => void;
  /** A new shape grown (or shrunk, when negative) evenly all round. */
  onOffset: (by: number, corners: 'round' | 'miter', replace?: boolean) => void;
  /** The logo's saved colours. */
  swatches: string[];
  onSwatches: (list: string[]) => void;
  /** Redraws editable text with new settings (typing joins one undo step). */
  onText: (id: number, change: Partial<LogoText>) => void;
  /** The letters picked while typing (or the caret, with the style the next letters get). */
  textRange: { from: number; to: number; next?: RunStyle; made?: string } | null;
  /** A variable just made, on the letters picked (in the step that made it). */
  onLetterVariable: (id: number, color: string) => void;
  /** A gradient, pattern… on the letters picked while typing: `edit` gives it to them as to a shape (`was`: the paint they have). */
  onLetterPaint: (id: number, was: string | null, edit: (source: string, id: number) => string, key?: string | null) => void;
  /** A colour style on them (itself, when it's just being made). */
  onLetterStyle: (id: number, style: string | ColourStyle) => void;
  /** Create outlines: the picked text becomes plain paths. */
  onOutlineText: (ids: number[]) => void;
  /** A short message for something that couldn't be done (a font file that isn't a font). */
  onError: (message: string) => void;
  /** How many shapes are picked. */
  picked: number;
  /** Runs one of the logo actions on the picked shapes (Pathfinder, distort…), with its amount. */
  run: (action: LogoAction, opts?: LogoOpts) => void;
};

export type LogoAction =
  | Pathfinder
  | Distort
  | 'compound'
  | 'skew'
  | 'each'
  | 'grid'
  | 'warp'
  | 'live-set'
  | 'live-mirror-h'
  | 'live-mirror-v'
  | 'live-radial'
  | 'live-shadow'
  | 'live-extrude'
  | 'expand'
  | 'text-circle'
  | 'text-path'
  | 'align-inside'
  | 'align-outside'
  | 'arrows'
  | 'mesh'
  | 'pattern'
  | 'brush'
  | 'blend'
  | 'live-outline'
  | 'recolour'
  | 'live-clip'
  | 'live-mask'
  | 'live-alpha'
  | 'live-blur'
  | 'live-backdrop'
  | 'live-glass'
  | 'live-glow'
  | 'live-soft'
  | 'live-inner'
  | 'live-grain'
  | 'live-texture'
  | 'blend-steps'
  | 'rings'
  | 'sunburst'
  | 'halftone'
  | 'style'
  | 'symbol'
  | 'symbol-copy'
  | 'symbol-detach'
  | 'live-remove';
export type LogoOpts = {
  /** With nothing picked: act on the whole icon. */
  all?: boolean;
  amount?: number;
  x?: number;
  y?: number;
  scale?: number;
  rotate?: number;
  cols?: number;
  rows?: number;
  gap?: number;
  /** Grid: scale the repeated copies into the picked shapes' own box. */
  fit?: boolean;
  count?: number;
  color?: string;
  style?: WarpStyle;
  ends?: 'start' | 'end' | 'both';
  arrow?: ArrowStyle;
  colors?: string[];
  pattern?: PatternKind;
  brush?: BrushMode;
  blend?: BlendMode;
  harmony?: Harmony;
  map?: Record<string, string>;
  look?: 'sticker' | 'retro' | 'neon' | 'badge';
  /** For live-set: the applied effect's new settings. */
  effect?: LiveEffect;
};

export type IconsGroup = {
  count: number;
  /** They're free layers (on no artboard), not icons. */
  layers?: boolean;
  title?: string;
  quick?: QuickTools | null;
  /** The box around them all, in icon pixels. */
  box: { x: number; y: number; w: number; h: number };
  onAlign: (how: Align) => void;
  onDistribute: (axis: 'h' | 'v') => void;
  onTidy: () => void;
  onPlace: (x: number, y: number) => void;
  /** Each icon's own size (the first one's, with Mixed when they differ); setting it resizes them all. */
  size: { w: number; h: number; mixedW: boolean; mixedH: boolean };
  onResize: (w: number | null, h: number | null) => void;
};

const MIXED = 'Mixed';
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const toHex6 = (v: string) => (v.length === 4 ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : v);

export type PanelMode = 'edit' | 'code';

export function EditPanel(props: Props) {
  // Edit mode keeps its tabs: Edit (the controls) and Assets (downloads). Code mode shows the code views.
  const [tab, setTab] = useState<'edit' | 'assets'>('edit');
  // ⌥2 asks for the components: they're in the Edit tab.
  const [asked, setAsked] = useState(props.assetsAsk);
  if (asked !== props.assetsAsk) {
    setAsked(props.assetsAsk);
    setTab('edit');
  }
  if (props.mode === 'code') {
    return (
      <aside className="mvs-side" aria-label="Code panel">
        <InspectTab {...props} />
      </aside>
    );
  }
  return (
    <aside className="mvs-side" aria-label="Edit panel">
      <div className="mvs-side-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'edit'} className={tab === 'edit' ? 'is-on' : ''} onClick={() => setTab('edit')}>
          Edit
        </button>
        <button type="button" role="tab" aria-selected={tab === 'assets'} className={tab === 'assets' ? 'is-on' : ''} onClick={() => setTab('assets')}>
          Assets
        </button>
      </div>
      {tab === 'edit' ? (
        props.setPanel ? (
          <SetTab key={props.setPanel.key} set={props.setPanel} />
        ) : props.artboards ? (
          <AssetsTab.Provider value={() => setTab('assets')}>
            <div className="mvs-side-body">{props.artboards}</div>
          </AssetsTab.Provider>
        ) : props.icons ? (
          <IconsTab group={props.icons} />
        ) : (
          <EditTab {...props} />
        )
      ) : (
        <div className="mvs-side-body">{props.assetsView}</div>
      )}
    </aside>
  );
}

/** The same glyphs as the home page's Create menu: a pen nib for icons, a ring and square for logos. */
const KIND_ICONS: Record<StudioTool, ReactNode> = {
  icon: (
    <>
      <path d="M12 3.5l5.6 6.2c.5.6.6 1.4.2 2.1L14 18.5h-4l-3.8-6.7c-.4-.7-.3-1.5.2-2.1z" />
      <path d="M12 3.5v7.2" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <path d="M9.5 21h5" />
    </>
  ),
  logo: (
    <>
      <circle cx="9.5" cy="9.5" r="5.5" />
      <rect x="10.5" y="10.5" width="9" height="9" rx="2" />
    </>
  ),
};

/**
 * Icon / Logo / Code, like Figma's Design / Dev buttons, in the bottom tool bar. Icon and Logo show the design panel
 * and say what the open file is (a logo is a free canvas, no pixel snapping); Code shows the code panel.
 * `onKind` is left out when the kind can't change: then only the open kind and Code show.
 */
export function ModeSwitch({
  kind,
  mode,
  onKind,
  onMode,
}: {
  kind: StudioTool;
  mode: PanelMode;
  onKind?: (kind: StudioTool) => void;
  onMode: (mode: PanelMode) => void;
}) {
  const kinds = onKind ? STUDIO_TOOLS : STUDIO_TOOLS.filter((t) => t.id === kind);
  const items: { id: string; label: string; on: boolean; icon: ReactNode; pick: () => void }[] = [
    ...kinds.map((t) => ({
      id: t.id,
      label: t.label,
      on: mode === 'edit' && kind === t.id,
      icon: KIND_ICONS[t.id],
      pick: () => {
        onMode('edit');
        onKind?.(t.id);
      },
    })),
    {
      id: 'code',
      label: 'Code',
      on: mode === 'code',
      icon: (
        <path d="M8.5 7.5c-1.7 1.4-3 2.7-3.8 3.6-.4.5-.4 1.3 0 1.8.8.9 2.1 2.2 3.8 3.6M15.5 7.5c1.7 1.4 3 2.7 3.8 3.6.4.5.4 1.3 0 1.8-.8.9-2.1 2.2-3.8 3.6M13.2 5.5l-2.4 13" />
      ),
      pick: () => onMode('code'),
    },
  ];
  return (
    <div className="mvs-mode" role="tablist" aria-label="Panel mode">
      {items.map((m) => (
        <button
          key={m.id}
          type="button"
          role="tab"
          aria-label={m.label}
          data-tip={m.label}
          aria-selected={m.on}
          className={m.on ? 'is-on' : ''}
          onClick={m.pick}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {m.icon}
          </svg>
        </button>
      ))}
    </div>
  );
}

/* ================================================================= Edit */

/** Selection colours listed before "See all". */
const SEL_COLOURS_SHOWN = 8;

function EditTab({
  doc,
  selection,
  apply,
  onDuplicate,
  onDelete,
  onConvert,
  onReleaseMask,
  editing = false,
  place,
  logo,
  picture,
  variants,
  styles,
  variables,
  component,
  componentList,
  quick,
  setTitle,
  posFrom = [0, 0],
  posTurn,
  brushes,
  libraries,
  onInsertComponent,
  onDropComponent,
  onOverComponent,
  assetsAsk,
  alsoPicked = 0,
  images,
  layerExport,
  scaleBy,
  onLayoutToAll,
  gridStyles,
  onFit,
}: Props) {
  const root = doc.root;
  const hasSel = selection.ids.length > 0;
  // Selection colours shows a few, like Figma's "See all": hundreds of colour rows (a traced or pasted drawing)
  // redrew on every frame of a drag.
  const [allColours, setAllColours] = useState(false);
  // Pictures have no paint of their own: no Fill or Stroke for them (Figma's image layers show the picture instead).
  // A slice, like Figma's: only where it is, how big, and its export.
  const slices = hasSel && selection.ids.every((id) => isSlice(doc.nodes[id]));
  const allImages = hasSel && selection.ids.every((id) => doc.nodes[id]?.tag === 'image');
  // A boolean group picked whole paints as one, like Figma's: its Fill, Stroke and effects are the shape its result
  // takes its look from.
  // Picked with other shapes, the group and the others all take the change.
  const boolG = hasSel ? boolGroupOf(doc, selection.ids) : null;
  // A mask layer keeps its own paint when its whole group is picked.
  const looks = useMemo(() => withoutMasks(doc, selection.ids), [doc, selection.ids]);
  const onlyMask = hasSel && maskLayersIn(doc, selection.ids).length === selection.ids.length;
  const mask = hasSel ? maskOf(doc, selection.ids) : null;
  const paint = hasSel ? paintTargetsOf(doc, looks) : { ids: [], groups: [], loose: [] };
  const boolWhole = paint.groups.length > 0;
  const hiddenAt = useRef(1);
  const paintIds = boolWhole ? paint.ids : looks;
  const targets = hasSel ? paintIds : root ? [root.id] : [];
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const unit = vw <= 64 ? 1 : vw / 24;

  /** The value every target shares (inherited), or Mixed. */
  const shared = (name: string, fallback = ''): string => {
    const values = new Set(targets.map((id) => inherited(doc, doc.nodes[id], name) ?? fallback));
    return values.size === 1 ? [...values][0] : MIXED;
  };
  const set = (updates: Record<string, string | null>, key: string | null = null) => apply((src) => setAttrsOn(src, targets, updates), key);
  /** A number field that can follow a variable (radius, stroke width, opacity), like Figma's: field or bound pill. */
  const numSlot = (prop: NumberProp, label: string, field: ReactNode) =>
    variables && hasSel ? (
      <VarSlot
        tools={variables}
        scope={NUMBER_SCOPE[prop]}
        value={prop === 'opacity' ? Math.round(numOr(shared('opacity', '1'), 1) * 100) : numOr(shared(prop, prop === 'rx' ? '0' : '1'), 0)}
        bound={boundVariable(doc, targets, prop)}
        label={label}
        onBind={(id) => variables.onBindProp(prop, id, targets)}
        onDetach={() => variables.onBindProp(prop, null, targets)}
      >
        {field}
      </VarSlot>
    ) : (
      field
    );
  /** One shape's width or height following a number variable, like Figma's (a group's follows its layers). */
  const sizeSlot = (prop: 'width' | 'height', value: number, field: ReactNode) => {
    const id = selection.ids.length === 1 ? selection.ids[0] : null;
    if (!variables || id === null || doc.nodes[id]?.tag === 'g') return field;
    return (
      <VarSlot
        tools={variables}
        scope="size"
        value={Math.round(value * 100) / 100}
        bound={boundVariable(doc, [id], prop)}
        label={`Apply variable to ${prop}`}
        onBind={(v) => variables.onBindProp(prop, v, [id])}
        onDetach={() => variables.onBindProp(prop, null, [id])}
      >
        {field}
      </VarSlot>
    );
  };
  /** A paint's variable hookup for its row and card: what it's bound to and the colour a new variable would take. */
  const varFor = (paint: VarPaint, ids: number[], colour: string, opacity: string) => {
    if (!variables || !hasSel) return undefined;
    const keys = new Set(ids.map((id) => (doc.nodes[id] ? (attr(doc.nodes[id], VAR_ATTR[paint]) ?? '') : '')));
    const bound = keys.size === 1 ? [...keys][0] || null : null;
    const hex = /^#[0-9a-f]{3,8}$/i.test(colour) ? colour : '#000000';
    const op = Number(opacity);
    return { tools: variables, paint, ids, bound, colour: joinColour(hex, Number.isFinite(op) ? op : 1) };
  };
  /** Icon-wide: set on the <svg> and clear the same attribute from every element, so it applies everywhere. */
  const setEverywhere = (updates: Record<string, string | null>, key: string | null = null) =>
    apply((src) => {
      const cleared = Object.fromEntries(Object.keys(updates).map((k) => [k, null]));
      return setAttrsOn(
        setAttrsOn(
          src,
          doc.shapes.map((n) => n.id),
          cleared,
        ),
        root ? [root.id] : [],
        updates,
      );
    }, key);
  const setStroke = hasSel ? set : setEverywhere;
  const colors = listColors(doc);

  // The live effects on the picked art (Figma's Effects section).
  // With nothing picked, the whole icon's: a live group holding all its layers.
  const liveGroup = liveGroupOf(doc, hasSel ? selection.ids : (root?.children ?? []));
  const applied = liveGroup ? parseLive(attr(liveGroup, LIVE_ATTR)) : [];
  const box = hasSel ? selectionBounds(doc, selection.ids) : null;
  const title = !hasSel
    ? 'Icon'
    : setTitle && !editing
      ? setTitle
      : alsoPicked
        ? `${selection.ids.length + alsoPicked} elements`
        : layerTitle(doc, selection.ids, selection.layer);

  // One turned shape: its own width, height and angle, like Figma's.
  const turned = selection.ids.length === 1 && !selection.point ? localBox(doc, selection.ids[0]) : null;
  // The angle shown: one shape's own (kept on it); several shapes count from when they were picked.
  const selKey = selection.ids.join(',');
  const ownAngle = selection.ids.length === 1 ? rotOf(doc.nodes[selection.ids[0]]) : null;
  const [widthsOpen, setWidthsOpen] = useState(false);
  const [rotation, setRotation] = useState({ key: selKey, deg: 0, base: '', out: '' });
  // The corner radius being typed or scrubbed for the picked points, and the file it rounds from.
  const [round, setRound] = useState<{ key: string; base: string; out: string; r: number; refs: { id: number; key: string }[] } | null>(null);
  // A drag on the canvas (or undo) since the last typed angle starts afresh from the file as it is now.
  const sameRun = rotation.key === selKey && rotation.out === doc.source && !!rotation.base;
  const deg = ownAngle !== null ? Math.round(ownAngle * 100) / 100 : sameRun ? rotation.deg : 0;
  // (A turned set's variant: how far it's turned within its set.)
  const level = ownAngle !== null ? (posTurn?.angle ?? 0) : 0;
  const ownDeg = level ? Math.round(((((deg - level + 180) % 360) + 360) % 360) * 100) / 100 - 180 : deg;
  const rotate = (next: number) => {
    const base = sameRun ? rotation.base : doc.source;
    const from = ownAngle !== null ? (sameRun ? rotOf(parseSvg(base).nodes[selection.ids[0]]) : ownAngle) : 0;
    const out = rotateNodes(base, selection.ids, next - from);
    setRotation({ key: selKey, deg: next, base, out });
    apply(() => out, `rotate:${selKey}`);
  };

  const stroke = shared('stroke');
  const fill = shared('fill', 'black');
  const strokes = (v: string) => v !== '' && v !== 'none';
  const hasStroke = hasSel ? strokes(stroke) : doc.shapes.some((n) => strokes(inherited(doc, n, 'stroke') ?? ''));
  const hasFill = fill !== 'none';
  // Several fills or strokes (one shape picked): their layers, bottom first; null for a single one.
  const one = paintIds.length === 1 ? paintIds[0] : null;
  const layers = one !== null ? fillLayers(doc, doc.nodes[one]) : null;
  const strokeLayers = one !== null ? fillLayers(doc, doc.nodes[one], 'stroke') : null;
  // A picture filling the shape (Figma's image fill).
  const imgFill = one !== null ? imageFillOf(doc, doc.nodes[one]) : null;
  // One picture layer picked (a shape filled with a picture, or an <image>): it can be traced.
  const traceable =
    selection.ids.length === 1 && doc.nodes[selection.ids[0]] && (doc.nodes[selection.ids[0]].tag === 'image' || imageFillOf(doc, doc.nodes[selection.ids[0]]))
      ? selection.ids[0]
      : null;
  // Several shapes, each filled with a picture: one card edits them all, like Figma's.
  const manyPics = (() => {
    if (paintIds.length < 2) return null;
    const fills = paintIds.map((id) => imageFillOf(doc, doc.nodes[id]));
    return fills.every((f) => f) ? (fills as ImageFill[]) : null;
  })();
  const fillGrad = hasSel ? gradientOf(doc, doc.nodes[paintIds[0]], 'fill') : null;
  const strokeGrad = hasSel ? gradientOf(doc, doc.nodes[paintIds[0]], 'stroke') : null;
  // A pattern or a shader: what its row says.
  const fillMade = hasSel && fill !== MIXED ? madeText(doc, doc.nodes[paintIds[0]], 'fill') : null;
  const strokeMade = hasSel && stroke !== MIXED ? madeText(doc, doc.nodes[paintIds[0]], 'stroke') : null;
  const opacity = shared('opacity', '1');
  // Boolean groups, like Figma: the group picked whole hides as one (on the group); its own shapes are never drawn,
  // so for them Visible means "used in the result" (the layer eye does the same).
  const boolParts = !!boolG && !boolWhole;
  const visible = boolWhole
    ? paint.groups.every((g) => attr(doc.nodes[g], 'visibility') !== 'hidden') &&
      paint.loose.every((i) => inherited(doc, doc.nodes[i], 'visibility') !== 'hidden')
    : boolParts
      ? selection.ids.every((i) => attr(doc.nodes[i], BOOL_OFF_ATTR) !== 'true')
      : shared('visibility', 'visible') !== 'hidden';
  const setVisible = (on: boolean) =>
    boolWhole
      ? apply((src) => setAttrsOn(src, [...paint.groups, ...paint.loose], { visibility: on ? null : 'hidden' }))
      : boolParts
        ? apply((src) => setAttrsOn(src, selection.ids, { [BOOL_OFF_ATTR]: on ? null : 'true' }))
        : set({ visibility: on ? null : 'hidden' });

  const label = root ? (attr(root, 'aria-label') ?? '') : '';

  // Lock aspect ratio is kept on the artboard (editor-only note), so it stays on after a reload, like Figma's.
  const ratioLock = !!root && attr(root, RATIO_LOCK) === '1';
  const setRatioLock = (on: boolean) => root && apply((src) => setAttrsOn(src, [root.id], { [RATIO_LOCK]: on ? '1' : null }));
  const sizeW = root ? parseFloat(attr(root, 'width') ?? String(vw)) || vw : vw;
  const sizeH = root ? parseFloat(attr(root, 'height') ?? String(vh)) || vh : vh;
  // Two or more points picked (vector edit mode): the points line up, like Figma's; else the layers do.
  const align = (how: Align) =>
    (selection.points?.length ?? 0) > 1
      ? apply((src) => alignPoints(src, selection.points ?? [], how))
      : apply((src) => alignNodes(src, selection.ids, how, [vx, vy, vx + vw, vy + vh]));
  // Layers picked, a group counting once (its own shapes are picked along with it).
  const layerCount = selection.ids.filter((id) => !selection.ids.includes(doc.nodes[id]?.parent ?? -1)).length;
  const spacing = layerCount > 1 && layerCount <= 200 && !selection.point ? smartSpacing(doc, selection.ids, snapStep(doc) / 100) : null;
  const keepsRatio = ratioLocked(doc, selection.ids);
  const textPicked = selection.ids.length === 1 && !!textOf(doc.nodes[selection.ids[0]]);
  const setBox = (field: 'x' | 'y' | 'w' | 'h', value: number) => {
    if (!box) return;
    // Text's W and H are its box's, like Figma's: the words wrap in it instead of stretching.
    const words = logo && selection.ids.length === 1 ? textOf(doc.nodes[selection.ids[0]]) : null;
    if (words && !words.onPath && (field === 'w' || field === 'h')) {
      const wide = words.wrap || Math.max(1, turned?.w ?? box[2] - box[0]);
      return logo!.onText(selection.ids[0], field === 'w' ? { wrap: Math.max(1, value) } : { wrap: wide, boxH: Math.max(1, value) });
    }
    // A turned shape: W and H are its own, like Figma's.
    if (turned && (field === 'w' || field === 'h')) {
      const id = selection.ids[0];
      const [w, h] = keepRatio(doc, selection.ids, turned.w, turned.h, field === 'w' ? value : turned.w, field === 'h' ? value : turned.h, field);
      apply((src) => setLocalSize(src, id, w, h), `box:${field}`);
      return;
    }
    const now = { x: box[0], y: box[1], w: box[2] - box[0], h: box[3] - box[1] };
    if (field === 'w' || field === 'h') {
      const [w, h] = keepRatio(doc, selection.ids, now.w, now.h, field === 'w' ? Math.max(0, value) : now.w, field === 'h' ? Math.max(0, value) : now.h, field);
      return apply((src) => setSelectionBox(src, selection.ids, { ...now, w, h }), `box:${field}`);
    }
    apply((src) => setSelectionBox(src, selection.ids, { ...now, [field]: value }), `box:${field}`);
  };

  // Independent corners (a rectangle's own radius per corner), read from the first picked rectangle.
  // One turned shape is read and changed turned back level, so a turned rectangle or arc keeps its own settings.
  const flat = turned ? parseSvg(rotateNodes(doc.source, selection.ids, -turned.deg, turned.center)) : null;
  const rectsPicked = !slices && targets.length > 0 && targets.every((id) => (flat ?? doc).nodes[id]?.tag === 'rect');
  const sharedFlat = (name: string, fallback: string) => (flat ? (inherited(flat, flat.nodes[selection.ids[0]], name) ?? fallback) : shared(name, fallback));
  const applyFlat = (fn: (src: string) => string, key: string | null = null) =>
    turned ? apply((src) => inFrame(src, selection.ids, turned.deg, turned.center, fn), key) : apply(fn, key);
  const setFlat = (updates: Record<string, string | null>, key: string | null = null) => applyFlat((src) => setAttrsOn(src, targets, updates), key);
  const firstRect = targets.map((id) => (flat ?? doc).nodes[id]).find((n) => n?.tag === 'rect');
  const cornerAttr = firstRect ? attr(firstRect, 'data-mvs-corners') : undefined;
  const cornerMode = cornerAttr !== undefined;
  const cornerVals = (() => {
    const v = (cornerAttr ?? '')
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const r = firstRect ? parseFloat(attr(firstRect, 'rx') ?? '0') || 0 : 0;
    return v.length === 4 && v.every(Number.isFinite) ? v : [r, r, r, r];
  })();
  /** Logos: a solid colour or a gradient, for the fill or the stroke, like Illustrator's paint types. */
  const alphaOf = (prop: 'fill' | 'stroke') => numOr(shared(`${prop}-opacity`, '1'), 1);
  const paintChange =
    (prop: 'fill' | 'stroke'): PaintChange =>
    (n, key) =>
      (prop === 'stroke' ? setStroke : set)(
        {
          ...(n.hex ? { [prop]: n.hex } : {}),
          ...(n.alpha !== undefined ? { [`${prop}-opacity`]: n.alpha < 1 ? String(Number(n.alpha.toFixed(3))) : null } : {}),
        },
        key && `${prop}-${key}`,
      );
  /** A colour's place in a gradient, linked to a variable. */
  const stopSlot = (put: (g: Gradient) => void) => {
    const wrap = (grad: Gradient, i: number, field: ReactNode) => {
      const link = (id: string | null) => put({ ...grad, stops: grad.stops.map((st, k) => (k === i ? { ...st, var: id ?? undefined } : st)) });
      return variables ? (
        <VarSlot
          tools={variables}
          scope="fill"
          bound={grad.stops[i]?.var ?? null}
          label="Apply variable to gradient stop"
          onBind={(id) => link(id)}
          onDetach={() => link(null)}
        >
          {field}
        </VarSlot>
      ) : (
        field
      );
    };
    return wrap;
  };
  /** A shape's own fill or stroke: every kind Figma has, with its blend mode. */
  const paintBody = (prop: 'fill' | 'stroke', picture?: ReactNode) => {
    const colour = prop === 'fill' ? fill : stroke || 'currentColor';
    const note = BLEND_ATTR[prop];
    const change = paintChange(prop);
    return (
      <FillBody
        // (Asked for a pattern's layer, then another shape was picked: that's over.)
        key={paintIds.join()}
        doc={doc}
        node={doc.nodes[looks[0]]}
        prop={prop}
        value={colour === MIXED ? null : colour}
        alpha={alphaOf(prop)}
        auto={() => set({ [prop]: 'currentColor' })}
        onColour={(n, key) => {
          // A colour in place of a picture brings its opacity back.
          if (picture && n.hex) return apply((src) => setAttrsOn(src, paintIds, { [prop]: n.hex!, 'fill-opacity': null }));
          change(n, key);
        }}
        edit={(fn, key) => apply((src) => fn(src, prop === 'fill' && picture ? paintIds : looks), key)}
        blend={attr(doc.nodes[looks[0]], note)}
        onBlend={(m) => apply((src) => setAttrsOn(src, looks, { [note]: m === 'normal' ? null : m }))}
        onPicture={images && (() => (prop === 'stroke' ? images.onChoose(targets, undefined, undefined, prop) : images.onChoose(paintIds)))}
        onVideo={images && (() => (prop === 'stroke' ? images.onVideo(targets, undefined, undefined, prop) : images.onVideo(paintIds)))}
        picture={picture}
        slot={stopSlot((g) => apply((src) => setGradient(src, looks, g, prop)))}
        self={paintIds}
      />
    );
  };

  const sideTargets = (hasSel ? targets : doc.shapes.map((n) => n.id)).filter((id) => canSide(doc.nodes[id]));
  /** Picked rectangles whose stroke can be drawn on some sides only, and whether any is. */
  const sided = hasSel && targets.length && targets.every((id) => sidesOf(doc.nodes[id])) ? targets : [];
  const sideCut = sided.some((id) => attr(doc.nodes[id], SIDES_ATTR) !== undefined || attr(doc.nodes[id], SIDE_WIDTHS_ATTR) !== undefined);
  /** Each side's width (top, right, bottom, left); null where the picked rectangles differ. */
  const eachWidth = [0, 1, 2, 3].map((i) => {
    const all = new Set(sided.map((id) => fmt(widthsOf(doc, doc.nodes[id])![i], 2)));
    return all.size === 1 ? Number([...all][0]) : null;
  });
  const ownWidths = sided.some((id) => attr(doc.nodes[id], SIDE_WIDTHS_ATTR) !== undefined);
  /** No one width to show, like Figma's Mixed: the shapes differ, or their sides do. */
  const mixedWidth = shared('stroke-width', '1') === MIXED || (ownWidths && new Set(eachWidth).size > 1);
  /** The stroke's width: every side's, when they had their own. */
  const setWidth = (v: number) =>
    ownWidths ? apply((src) => setWholeWidth(src, sided, v), 'stroke-width') : setStroke({ 'stroke-width': fmt(v, 2) }, 'stroke-width');
  const sides = new Set(sideTargets.map((id) => attr(doc.nodes[id], SIDE_ATTR) ?? 'center'));
  const sideShown = sides.size === 1 ? [...sides][0] : MIXED;
  // Width, ends and corners: the shape's, shared by all its strokes (like Figma's).
  /** Figma's Basic / Dynamic / Brush stroke. */
  const brushed = hasSel ? shared(BRUSH_ATTR, 'none') : 'none';
  const strokeStyle = brushed === MIXED ? null : parseStrokeStyle(brushed);
  const setStyle = (s: StrokeStyle | null, key: string | null = null) => setStroke({ [BRUSH_ATTR]: s && strokeStyleValue(s) }, key);
  const strokeShape = (
    <>
      {hasSel && <StrokeStyleRows style={strokeStyle} onChange={setStyle} brushes={brushes} />}
      <Row label="Width">
        {numSlot(
          'stroke-width',
          'Apply variable to stroke width',
          <>
            <NumberField value={numOr(shared('stroke-width', '1'), 1)} mixed={mixedWidth} min={0} step={unit / 4} onChange={setWidth} />
            <input
              type="range"
              className="mvs-range"
              min={0}
              max={unit * 4}
              step={unit / 4}
              value={numOr(shared('stroke-width', '1'), 1)}
              aria-label="Stroke width"
              onChange={(e) => setWidth(Number(e.target.value))}
            />
          </>,
        )}
      </Row>
      {/* Where the stroke sits, like Figma's. An open line has no inside, so its stroke stays centred. */}
      {!strokeStyle && (
        <Row label="Position">
          <Segmented
            value={sideTargets.length ? sideShown : 'center'}
            options={sideTargets.length ? ['inside', 'center', 'outside'] : ['center']}
            labels={sideTargets.length ? ['Inside', 'Centre', 'Outside'] : ['Centre']}
            onChange={(v) => apply((src) => setStrokeSide(src, sideTargets, v as 'inside' | 'center' | 'outside').source)}
          />
        </Row>
      )}
      {/* (A brush is a filled shape: it has no ends, dashes or corners of its own.) */}
      {(!strokeStyle || strokeStyle.kind === 'dynamic') && (
        <>
          <Row label="Ends">
            <Segmented
              value={shared('stroke-linecap', 'butt')}
              options={['butt', 'round', 'square']}
              labels={['Butt', 'Round', 'Square']}
              onChange={(v) => setStroke({ 'stroke-linecap': v })}
            />
          </Row>
          {/* Arrowheads on an open line, like Figma's stroke end points. */}
          {hasSel && selection.ids.some((id) => isOpenLine(doc.nodes[id])) && <LineEndsRow doc={doc} ids={selection.ids} apply={apply} />}
          {sided.length > 0 && !strokeStyle && (
            <Row label="Sides">
              <div className="mvs-sides">
                {SIDES.map((s, i) => {
                  const on = sided.every((id) => sidesOf(doc.nodes[id])!.includes(s));
                  return (
                    <button
                      key={s}
                      type="button"
                      className={`mvs-icon-btn mvs-edge-btn${on ? ' is-on' : ''}`}
                      aria-label={`${s[0].toUpperCase()}${s.slice(1)} stroke`}
                      aria-pressed={on}
                      onClick={() => apply((src) => setSides(src, sided, s, !on))}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
                        <rect x="5" y="5" width="14" height="14" strokeWidth="1.2" strokeDasharray="0.1 3.4" />
                        <path d="M5 5h14" strokeWidth="2.4" transform={`rotate(${i * 90} 12 12)`} />
                      </svg>
                    </button>
                  );
                })}
                <button
                  type="button"
                  className={`mvs-icon-btn mvs-edge-btn${widthsOpen || ownWidths ? ' is-on' : ''}`}
                  aria-label="Width of each side"
                  aria-expanded={widthsOpen || ownWidths}
                  disabled={ownWidths}
                  onClick={() => setWidthsOpen((v) => !v)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
                    <path d="M5 6.5h14" strokeWidth="4" />
                    <path d="M18.5 8v10.5h-13V8" strokeWidth="1.4" />
                  </svg>
                </button>
              </div>
            </Row>
          )}
          {/* A width of its own for each side, like Figma's. */}
          {sided.length > 0 &&
            !strokeStyle &&
            (widthsOpen || ownWidths) &&
            [
              [0, 1],
              [2, 3],
            ].map((pair) => (
              <Row key={pair[0]} label={pair[0] ? '' : 'Each side'}>
                {pair.map((i) => (
                  <NumberField
                    key={i}
                    value={eachWidth[i] ?? 0}
                    mixed={eachWidth[i] === null}
                    suffix={SIDES[i][0].toUpperCase()}
                    name={`${SIDES[i]} side width`}
                    min={0}
                    step={unit / 4}
                    onChange={(v) => apply((src) => setSideWidths(src, sided, { [i]: v }), `side-${i}`)}
                  />
                ))}
              </Row>
            ))}
          {/* Dashes, like Figma's Dash / Gap (0 = a solid line). */}
          {!sideCut && (
            <Row label="Dashes">
              <NumberField
                value={numOr(shared('stroke-dasharray', '0').split(/[\s,]+/)[0], 0)}
                suffix="Dash"
                min={0}
                step={unit / 2}
                onChange={(v) => {
                  const gap = numOr(shared('stroke-dasharray', '0').split(/[\s,]+/)[1] ?? '', v);
                  setStroke({ 'stroke-dasharray': v > 0 ? `${fmt(v, 2)} ${fmt(gap || v, 2)}` : null }, 'dash');
                }}
              />
              <NumberField
                value={numOr(shared('stroke-dasharray', '0').split(/[\s,]+/)[1] ?? '', 0)}
                suffix="Gap"
                min={0}
                step={unit / 2}
                onChange={(v) => {
                  const dash = numOr(shared('stroke-dasharray', '0').split(/[\s,]+/)[0], 0) || v;
                  setStroke({ 'stroke-dasharray': dash > 0 ? `${fmt(dash, 2)} ${fmt(v, 2)}` : null }, 'gap');
                }}
              />
            </Row>
          )}
          {!sideCut && (
            <Row label="Custom">
              <DashField value={shared('stroke-dasharray', 'none')} onDash={(v) => setStroke({ 'stroke-dasharray': v })} />
            </Row>
          )}
          <Row label="Corners">
            <Segmented
              value={shared('stroke-linejoin', 'miter')}
              options={['miter', 'round', 'bevel']}
              labels={['Miter', 'Round', 'Bevel']}
              onChange={(v) => setStroke({ 'stroke-linejoin': v })}
            />
          </Row>
          {/* Figma's miter angle: corners sharper than this are cut flat. */}
          {shared('stroke-linejoin', 'miter') === 'miter' && (
            <Row label="Miter">
              <NumberField
                value={Math.round(miterAngle(numOr(shared('stroke-miterlimit', '4'), 4)) * 100) / 100}
                suffix="°"
                min={1}
                max={180}
                step={5}
                onChange={(v) => setStroke({ 'stroke-miterlimit': fmt(miterLimit(v), 3) }, 'miter')}
              />
            </Row>
          )}
        </>
      )}
    </>
  );
  /**
   * Rows for a shape's several fills (or strokes), top first, like Figma's list. `run`: changes one of them, by its place
   * (some letters' fills aren't the shape's own).
   */
  const layerRows = (
    prop: 'fill' | 'stroke',
    layers: FillLayer[],
    one: number,
    letters?: {
      doc: SvgDoc;
      paint: string;
      run: (at: number, fn: (src: string, layer: number, shape: number) => string, key: string | null) => void;
      drop: (at: number) => void;
    },
  ) => {
    const title = prop === 'fill' ? 'Fill' : 'Stroke';
    const from = letters?.doc ?? doc;
    return (
      <div className="mvs-fill-stack">
        {[...layers].reverse().map((l, i) => {
          const at = layers.length - 1 - i;
          const node = from.nodes[l.id];
          const run = (fn: (src: string, layer: number) => string, key: string | null = null) =>
            letters ? letters.run(at, fn, key) : apply((src) => fn(src, l.id), key);
          const grad = gradientOf(from, node, 'fill');
          // A picture in the stack (Figma's image fill among several).
          const pic = imageFillOf(from, node);
          const made = madeText(from, node, 'fill');
          const text = pic ? 'Image' : (made ?? paintText(l.fill, grad));
          const layerChange: PaintChange = (n, key) =>
            run(
              (src, id) => setFillLayer(src, id, { ...(n.hex ? { fill: n.hex } : {}), ...(n.alpha !== undefined ? { opacity: n.alpha } : {}) }),
              key && `${prop}-layer-${i}-${key}`,
            );
          return (
            <PaintLayer
              key={`${i}-${layers.length}`}
              title={pic ? 'Image' : title}
              target={{ prop, layer: at, letters: !!letters }}
              chip={pic ? `center / cover no-repeat url("${pic.href}")` : made ? paintPicture(from, l.fill, boxOf(one)) : paintChip(l.fill, grad)}
              text={text}
              edit={{ value: pic || grad || made ? null : l.fill, text, alpha: l.opacity, onChange: layerChange }}
              hidden={l.hidden}
              onToggle={() => run((src, id) => setFillLayer(src, id, { hidden: !l.hidden }))}
              onRemove={() => (letters ? letters.drop(at) : apply((src) => removeFillLayer(src, one, l.id, prop)))}
              vars={grad || pic || made || letters ? undefined : varFor('fill', [l.id], l.fill, String(l.opacity))}
              order={{
                up: i > 0 ? () => run((src, id) => moveFillLayer(src, id, 1)) : null,
                down: at > 0 ? () => run((src, id) => moveFillLayer(src, id, -1)) : null,
                // (Down the list is under the others, so towards the start of the stack.)
                move: (by) => {
                  const to = clamp(at - by, 0, layers.length - 1);
                  if (to !== at) run((src, id) => moveFillTo(src, id, to));
                },
              }}
            >
              <FillBody
                doc={from}
                node={node}
                value={l.fill}
                alpha={l.opacity}
                auto={() => layerChange({ hex: 'currentColor' }, null)}
                onColour={layerChange}
                edit={(fn, key) => run((src, id) => fn(src, [id]), key && `${i}:${key}`)}
                blend={l.blend}
                onBlend={(m) => run((src, id) => setFillLayer(src, id, { blend: m }))}
                onPicture={images && (() => (letters ? images.onChoose(one, letters.paint, at) : images.onChoose(l.id)))}
                onVideo={images && (() => (letters ? images.onVideo(one, letters.paint, at) : images.onVideo(l.id)))}
                picture={
                  pic && (
                    <ImageSettings
                      fill={pic}
                      onChange={(change, key) => run((src, id) => updateImageFill(src, id, change), key ?? null)}
                      tools={letters ? undefined : images}
                      onReplace={letters && images ? () => images.onChoose(one, letters.paint, at) : undefined}
                      id={l.id}
                      inStack
                      frame={one === root?.id}
                      crop={{ id: one, layer: at, prop }}
                    />
                  )
                }
                slot={stopSlot((g) => run((src, id) => setGradient(src, [id], g)))}
                self={[one]}
              />
              {prop === 'stroke' && strokeShape}
            </PaintLayer>
          );
        })}
      </div>
    );
  };
  const boxOf = (id: number) => (doc.nodes[id] && fillBox(doc.nodes[id])) ?? ([0, 0, 1, 1] as const);
  const fxBox = hasSel ? selectionBounds(doc, selection.ids) : null;
  const fxSize: [number, number] = fxBox ? [fxBox[2] - fxBox[0] || 1, fxBox[3] - fxBox[1] || 1] : [1, 1];

  // Like Figma: + adds a stroke (or fill) on top; each row has its own minus.
  const strokeAction = () =>
    hasStroke && one !== null ? (
      <AddRemove kind="add" label="Add stroke" onClick={() => apply((src) => addFillLayer(src, one, 'stroke'))} />
    ) : hasStroke ? (
      <AddRemove kind="remove" label="Remove stroke" onClick={() => setStroke({ stroke: 'none' })} />
    ) : (
      <AddRemove
        kind="add"
        label="Add stroke"
        onClick={() => setStroke({ stroke: 'currentColor', 'stroke-width': shared('stroke-width', '') === '' ? fmt(unit * 2) : null })}
      />
    );
  const fillAction = () =>
    one !== null ? (
      <AddRemove kind="add" label="Add fill" onClick={() => (hasFill ? apply((src) => addFillLayer(src, one)) : set({ fill: 'currentColor' }))} />
    ) : hasFill ? (
      <AddRemove kind="remove" label="Remove fill" onClick={() => set({ fill: 'none' })} />
    ) : (
      <AddRemove kind="add" label="Add fill" onClick={() => set({ fill: 'currentColor' })} />
    );

  // Letters in colours of their own, like Figma's: while typing, Fill is the picked letters' (at a caret, the next one's);
  // with the whole text picked it only says they're mixed, and + makes them one colour.
  const typedText = logo?.textRange && one !== null ? textOf(doc.nodes[one]) : null;
  const mixedText = !typedText && paintIds.some((id) => /[;]color=/.test(attr(doc.nodes[id], 'data-mvs-runs') ?? ''));
  const ownLetters = !!typedText || mixedText;
  /** The picked letters' own paint now, or undefined for the text's. */
  const letterPaint = () => {
    const range = logo?.textRange;
    if (!typedText || !range) return null;
    const { style, mixed } = lettersStyle(typedText, range.from, range.to);
    return { own: (range.next?.color ?? style.color) || undefined, many: mixed.has('color') && range.next?.color === undefined };
  };
  const letters = letterPaint();
  const noLetterFill = !!letters && !letters.many && (letters.own ? partsOf(letters.own).hex : fill) === 'none';
  // What the letters' paint points at: at a caret it isn't in the drawing yet.
  const letterDoc = logo?.textRange?.made ? parseSvg(logo.textRange.made) : doc;
  const letterStack = letters?.own && !letters.many ? fillLayers(letterDoc, asFill(partsOf(letters.own).hex)) : null;
  /** + on some letters: another fill on top of theirs. */
  const addLetterFill = () => {
    if (!logo || one === null || !letters) return;
    if (noLetterFill) return logo.onText(one, { color: fill === 'none' ? inkHex() : '' });
    const now = letters.own ?? withAlpha(fill.startsWith('url(') ? fill : shownHex(fill === MIXED ? '#000000' : fill), alphaOf('fill'));
    logo.onLetterPaint(one, letters.many ? inkHex() : now.split('@')[0], (src, id) => addFillLayer(src, id));
  };
  const letterFill = () => {
    if (!letters || !logo || one === null || noLetterFill) return null;
    const { own, many } = letters;
    const link = many ? null : linkOf(own);
    if (letterStack && !link)
      return layerRows('fill', letterStack, one, {
        doc: letterDoc,
        paint: own!,
        run: (at, fn, key) =>
          logo.onLetterPaint(
            one,
            own!,
            (src, id) => {
              const d = parseSvg(src);
              const l = fillLayers(d, d.nodes[id])?.[at];
              return l ? fn(src, l.id, id) : src;
            },
            key,
          ),
        drop: (at) =>
          logo.onLetterPaint(one, own!, (src, id) => {
            const d = parseSvg(src);
            const l = fillLayers(d, d.nodes[id])?.[at];
            return l ? removeFillLayer(src, id, l.id) : src;
          }),
      });
    const { hex, alpha } = own ? partsOf(own) : { hex: fill, alpha: alphaOf('fill') };
    // The text's own fill is these letters' too, until they get theirs.
    const node = many ? undefined : own ? asFill(hex) : doc.nodes[one];
    const grad = gradientOf(letterDoc, node);
    const pic = imageFillOf(letterDoc, node);
    const made = madeText(letterDoc, node, 'fill');
    const blend = own ? letterBlend(own) : (attr(doc.nodes[one], BLEND_ATTR.fill) ?? '');
    const put = (color: string) => logo.onText(one, { color });
    const plain = !grad && !many && !pic && !made;
    const shown = withAlpha(plain ? shownHex(hex) : many ? inkHex() : hex, alpha);
    // (A picture or gradient of the text's own can't be shared with only some letters: they get a colour first.)
    const change: PaintChange = (n) =>
      put(withBlend(withAlpha(n.hex ? shownHex(n.hex) : own ? partsOf(own).hex : shownHex(hex), n.alpha ?? (alpha || 1)), blend));
    const edit = (fn: (src: string, ids: number[]) => string, key: string | null) =>
      logo.onLetterPaint(one, many ? null : own ? own : withAlpha(plain ? shownHex(hex) : hex, alpha), (src, id) => fn(src, [id]), key);
    const colour = shownHex(grad ? grad.stops[0].color : plain ? hex : '#000000');
    // What it can follow, and make: the same lists as a shape's, for these letters only.
    const tools: VarTools | undefined = variables && {
      ...variables,
      onBind: (id) => {
        const c = resolveVariable(variables.model, id, variables.modes);
        if (c) put(`${withAlpha(splitColour(c).hex, splitColour(c).alpha)}@v:${id}`);
      },
      onDetach: () => own && put(own.split('@')[0]),
      onCreate: (paint, collection, name, colour) => {
        const id = variables.onCreate(paint, collection, name, colour, []);
        logo.onLetterVariable(one, `${withAlpha(splitColour(colour).hex, splitColour(colour).alpha)}@v:${id}`);
        return id;
      },
    };
    const mine: StyleTools | undefined = styles && {
      ...styles,
      onApply: (_kind, id) => logo.onLetterStyle(one, id),
      onDetach: () => own && put(own.split('@')[0]),
      onCreate: (kind, style) => {
        styles.onCreate(kind, style);
        logo.onLetterStyle(one, style as ColourStyle);
      },
      draft: (kind, paint) => ({
        ...styles.draft(kind, paint),
        ...(kind === 'colour' ? { color: colour, gradient: grad ?? undefined, picture: undefined, fills: undefined } : {}),
      }),
    };
    const style = link?.kind === 's' ? styles?.colours.find((c) => c.id === link.id) : undefined;
    const text = pic ? 'Image' : (made ?? paintText(many ? MIXED : hex, grad));
    return (
      <PaintLayer
        title="Fill"
        target={{ prop: 'fill', layer: null, letters: true }}
        chip={
          style
            ? styleSwatch(style)
            : pic
              ? `center / cover no-repeat url("${pic.href}")`
              : made
                ? paintPicture(letterDoc, hex, boxOf(one))
                : plain && hex === 'currentColor'
                  ? 'var(--st-icon-ink)'
                  : paintChip(many ? MIXED : hex, grad)
        }
        text={style ? leafOf(style.name) : text}
        edit={{ value: plain ? hex : null, text, alpha, onChange: many ? (n) => n.alpha !== undefined && put(withAlpha(inkHex(), n.alpha)) : change }}
        hidden={!many && alpha === 0}
        onToggle={() => {
          // Shown again, a paint gets back the opacity it was hidden with.
          if (alpha > 0) hiddenAt.current = alpha;
          const keep = own?.includes('@') ? own.slice(own.indexOf('@')) : '';
          put(withBlend(withAlpha(partsOf(shown).hex, alpha > 0 ? 0 : hiddenAt.current), blend) + keep);
        }}
        onRemove={() => put('none')}
        vars={
          tools && {
            tools,
            paint: 'fill',
            ids: [],
            bound: link?.kind === 'v' ? link.id : null,
            colour: joinColour(colour, alpha),
          }
        }
        styles={mine}
        linked={style?.id}
      >
        <FillBody
          doc={letterDoc}
          node={node}
          value={many ? null : plain ? hex : colour}
          alpha={alpha}
          auto={own && fill === 'currentColor' ? () => put('') : undefined}
          onColour={many ? (n) => put(withAlpha(shownHex(n.hex ?? '#000000'), n.alpha ?? 1)) : change}
          edit={edit}
          blend={blend}
          onBlend={(m) => put(withBlend(shown, m))}
          onPicture={images && (() => images.onChoose(one, many ? null : (own ?? null)))}
          onVideo={images && (() => images.onVideo(one, many ? null : (own ?? null)))}
          picture={
            pic && (
              <ImageSettings
                fill={pic}
                onChange={(c, key) => edit((src, [id]) => updateImageFill(src, id, c), key ?? null)}
                id={one}
                onReplace={images && (() => images.onChoose(one, own ?? null))}
              />
            )
          }
          slot={stopSlot((g) => edit((src, ids) => setGradient(src, ids, g), null))}
          self={[one]}
        />
      </PaintLayer>
    );
  };

  // The picked points (Figma's point panel): place, mirroring and corner radius. In point editing with none picked,
  // the place is blank and the radius is for every corner, like Figma's.
  const pointSection = (() => {
    // Only while editing points, or with one picked: working out every point of a long text or a detailed drawing isn't free.
    if (!editing && !selection.point) return null;
    const all = selection.ids.flatMap((id) =>
      shapeHandles(doc.nodes[id])
        .filter((h) => h.kind === 'point')
        .map((h) => ({ id, key: h.key })),
    );
    const point = selection.point;
    const pts = selection.points?.length ? selection.points : point ? [point] : all;
    const places = new Map<number, Map<string, [number, number]>>();
    const spots = pts.flatMap((p) => {
      let own = places.get(p.id);
      if (!own) places.set(p.id, (own = new Map(shapeHandles(doc.nodes[p.id]).map((h) => [h.key, h.at]))));
      const at = own.get(p.key);
      return at ? [at] : [];
    });
    if (!hasSel || (point && !spots.length)) return null;
    const same = (axis: 0 | 1) => spots.every((p) => Math.abs(p[axis] - spots[0][axis]) < 0.005);
    const move = (axis: 0 | 1, v: number) =>
      apply(
        (src) =>
          pts.reduce((out, p) => {
            const h = shapeHandles(parseSvg(out).nodes[p.id]).find((x) => x.key === p.key);
            return h ? moveHandleIn(out, p.id, p.key, axis === 0 ? [v, h.at[1]] : [h.at[0], v]) : out;
          }, src),
        `point:${axis}`,
      );
    // Corner radius, like Figma's: typed or scrubbed, each sharp corner rounds from where it started.
    const ptsKey = point ? pts.map((p) => `${p.id}:${p.key}`).join(',') : `all:${selection.ids.join(',')}`;
    const live = round && round.key === ptsKey && round.out === doc.source ? round : null;
    // A corner rounded already (one point picked): its radius shows, and changes from the sharp corner, like Figma.
    const node = point ? doc.nodes[point.id] : undefined;
    const rounded =
      !live && point && pts.length === 1 && node?.tag === 'path' && point.key.endsWith(':end')
        ? roundedCorner(attr(node, 'd') ?? '', Number(point.key.split(':')[0]))
        : null;
    const showRadius = live !== null || rounded !== null || canRound(doc, pts);
    const refs = live?.refs ?? (rounded && point ? [{ id: point.id, key: `${rounded.corner}:end` }] : pts);
    const setRadius = (v: number) => {
      const base = live?.base ?? (rounded && point ? setAttrsOn(doc.source, [point.id], { d: rounded.sharp }) : doc.source);
      const out = v > 0 ? roundPoints(base, refs, v) : base;
      apply(() => out, `radius:${ptsKey}`);
      setRound({ key: ptsKey, base, out, r: Math.max(0, v), refs });
    };
    const mirror = point && node && pts.length === 1 ? mirroringOf(node, point.key) : null;
    return (
      <Section title={point && pts.length > 1 ? `${pts.length} points` : 'Point'}>
        <Row label="Position">
          <NumberField value={spots[0]?.[0] ?? 0} suffix="X" step={unit / 2} blank={!point} mixed={!same(0)} onChange={(v) => move(0, v)} />
          <NumberField value={spots[0]?.[1] ?? 0} suffix="Y" step={unit / 2} blank={!point} mixed={!same(1)} onChange={(v) => move(1, v)} />
        </Row>
        {(editing || mirror) && (
          <Row label="Mirroring">
            <MirrorPicker value={mirror} onChange={(v) => point && apply((src) => setMirroring(src, point.id, point.key, v), null)} />
          </Row>
        )}
        {showRadius && (
          <Row label="Radius">
            <NumberField value={live?.r ?? (rounded ? Number(rounded.r.toFixed(2)) : 0)} suffix="R" min={0} step={unit / 2} onChange={setRadius} />
          </Row>
        )}
      </Section>
    );
  })();

  // A paint that follows a colour style shows the style in its place, like Figma's (its card opens on Libraries).
  const styleOn = (id: string | null | undefined) => (hasSel && id ? styles?.colours.find((c) => c.id === id) : undefined);
  const fillLinked = styleOn(styles?.fillStyle);
  const strokeLinked = styleOn(styles?.strokeStyle);
  const linkedRow = (paint: 'fill' | 'stroke') => {
    const style = paint === 'fill' ? fillLinked : strokeLinked;
    if (!style || !styles) return null;
    const op = `${paint}-opacity`;
    return (
      <PaintLayer
        title={paint === 'fill' ? 'Fill' : 'Stroke'}
        chip={styleSwatch(style)}
        text={leafOf(style.name)}
        meta={paint === 'stroke' ? (mixedWidth ? 'Mixed' : `${round2(numOr(shared('stroke-width', '1'), 1))} px`) : undefined}
        hidden={shared(op, '1') === '0'}
        onToggle={() => set({ [op]: shared(op, '1') === '0' ? null : '0' })}
        onRemove={() => set({ [paint]: 'none', [op]: null, [`data-mvs-${paint}-style`]: null })}
        vars={varFor(paint, targets, style.color, '1')}
        styles={styles}
        linked={style.id}
      >
        {paint === 'stroke' ? (
          strokeShape
        ) : (
          <p className="mvs-side-hint">This colour comes from a style. Edit the style, or detach it to change the colour here.</p>
        )}
      </PaintLayer>
    );
  };
  const paintSections = (
    <>
      {!allImages && (
        <Section
          title="Stroke"
          action={
            variables && hasSel ? (
              <span className="mvs-side-acts">
                <ApplyVarButton tools={variables} paint="stroke" styles={styles} />
                {strokeAction()}
              </span>
            ) : (
              strokeAction()
            )
          }
        >
          {linkedRow('stroke')}
          {!strokeLinked && strokeLayers && one !== null && layerRows('stroke', strokeLayers, one)}
          {!strokeLinked && hasStroke && !strokeLayers && (
            <PaintLayer
              title="Stroke"
              chip={strokeMade ? paintPicture(doc, stroke, boxOf(paintIds[0])) : paintChip(stroke || 'currentColor', strokeGrad)}
              text={strokeMade ?? paintText(stroke || 'currentColor', strokeGrad)}
              edit={{
                value: strokeGrad || strokeMade || stroke === MIXED ? null : stroke || 'currentColor',
                text: strokeMade ?? paintText(stroke || 'currentColor', strokeGrad),
                alpha: alphaOf('stroke'),
                onChange: paintChange('stroke'),
              }}
              meta={mixedWidth ? 'Mixed' : `${round2(numOr(shared('stroke-width', '1'), 1))} px`}
              hidden={shared('stroke-opacity', '1') === '0'}
              onToggle={() => setStroke({ 'stroke-opacity': shared('stroke-opacity', '1') === '0' ? null : '0' })}
              onRemove={() => setStroke({ stroke: 'none', 'stroke-opacity': null, [VAR_ATTR.stroke]: null })}
              vars={varFor('stroke', targets, stroke, shared('stroke-opacity', '1'))}
              styles={hasSel ? styles : undefined}
            >
              {hasSel && paintBody('stroke')}
              {strokeShape}
            </PaintLayer>
          )}
        </Section>
      )}

      {hasSel && !allImages && (
        <Section
          title="Fill"
          action={
            typedText ? (
              <span className="mvs-side-acts">
                {variables && !noLetterFill && <ApplyVarButton tools={variables} paint="fill" styles={styles} />}
                <AddRemove kind="add" label="Add fill" onClick={addLetterFill} />
              </span>
            ) : mixedText ? (
              <AddRemove kind="add" label="Make one colour" onClick={() => apply((src) => oneColour(src, paintIds, true))} />
            ) : variables ? (
              <span className="mvs-side-acts">
                <ApplyVarButton tools={variables} paint="fill" styles={styles} />
                {fillAction()}
              </span>
            ) : (
              fillAction()
            )
          }
        >
          {letterFill()}
          {mixedText && <p className="mvs-side-hint">Click + to replace mixed colours with one.</p>}
          {!ownLetters && linkedRow('fill')}
          {!ownLetters && !fillLinked && layers && one !== null && layerRows('fill', layers, one)}
          {!ownLetters && !fillLinked && imgFill && one !== null && (
            <PaintLayer
              title="Image"
              chip={`center / cover no-repeat url("${imgFill.href}")`}
              text="Image"
              meta={IMAGE_MODE_LABEL[imgFill.mode]}
              hidden={shared('fill-opacity', '1') === '0'}
              onToggle={() => set({ 'fill-opacity': shared('fill-opacity', '1') === '0' ? null : '0' })}
              onRemove={() => set({ fill: 'none', 'fill-opacity': null })}
            >
              {paintBody(
                'fill',
                <ImageSettings
                  fill={imgFill}
                  onChange={(change, key) => apply((src) => unlinkChangedPicture(updateImageFill(src, one, change), [one], change), key)}
                  tools={images}
                  id={one}
                />,
              )}
            </PaintLayer>
          )}
          {!ownLetters && !fillLinked && manyPics && (
            <PaintLayer
              title="Image"
              chip={`center / cover no-repeat url("${manyPics[0].href}")`}
              text={manyPics.every((f) => f.href === manyPics[0].href) ? 'Image' : 'Mixed images'}
              meta={manyPics.every((f) => f.mode === manyPics[0].mode) ? IMAGE_MODE_LABEL[manyPics[0].mode] : 'Mixed'}
              hidden={shared('fill-opacity', '1') === '0'}
              onToggle={() => set({ 'fill-opacity': shared('fill-opacity', '1') === '0' ? null : '0' })}
              onRemove={() => set({ fill: 'none', 'fill-opacity': null })}
            >
              {paintBody(
                'fill',
                <ImageSettings
                  fill={manyPics[0]}
                  // Only what was changed goes to every picture (each keeps its own other settings).
                  onChange={(change, key) =>
                    apply((src) => {
                      let out = src;
                      for (const id of paintIds) {
                        const d = parseSvg(out);
                        const f = imageFillOf(d, d.nodes[id]);
                        if (!f) continue;
                        const c = change.adjust ? { ...change, adjust: { ...f.adjust, ...diffAdjust(manyPics[0].adjust, change.adjust) } } : change;
                        out = updateImageFill(out, id, change.turn !== undefined ? { ...c, turn: f.turn + 1 } : c);
                      }
                      return unlinkChangedPicture(out, paintIds, change);
                    }, key)
                  }
                  tools={images}
                  id={paintIds[0]}
                  ids={paintIds}
                />,
              )}
            </PaintLayer>
          )}
          {!ownLetters && !fillLinked && hasFill && !layers && !imgFill && !manyPics && (
            <PaintLayer
              title="Fill"
              chip={fillMade ? paintPicture(doc, fill, boxOf(paintIds[0])) : paintChip(fill, fillGrad)}
              text={fillMade ?? paintText(fill, fillGrad)}
              edit={{
                value: fillGrad || fillMade || fill === MIXED ? null : fill,
                text: fillMade ?? paintText(fill, fillGrad),
                alpha: alphaOf('fill'),
                onChange: paintChange('fill'),
              }}
              hidden={shared('fill-opacity', '1') === '0'}
              onToggle={() => set({ 'fill-opacity': shared('fill-opacity', '1') === '0' ? null : '0' })}
              onRemove={() => set({ fill: 'none', 'fill-opacity': null, [VAR_ATTR.fill]: null })}
              vars={varFor('fill', targets, fill, shared('fill-opacity', '1'))}
              styles={styles}
            >
              {paintBody('fill')}
              <Row label="Rule">
                <Segmented
                  value={shared('fill-rule', 'nonzero')}
                  options={['nonzero', 'evenodd']}
                  labels={['Non-zero', 'Even-odd']}
                  onChange={(v) => set({ 'fill-rule': v })}
                />
              </Row>
            </PaintLayer>
          )}
        </Section>
      )}
    </>
  );

  // Point editing, like Figma's: only what's about the points and their paint; the rest is back when it's left.
  if (editing && hasSel)
    return (
      <div className="mvs-side-body">
        <div className="mvs-side-title">
          <span>{title}</span>
          {quick ? <QuickActions tools={quick} editing /> : <span className="mvs-side-tag">{selection.point ? 'Point selected' : 'Editing points'}</span>}
        </div>
        <AlignRow onAlign={align}>
          <SpacingMenu
            count={layerCount}
            onDistribute={(axis) => apply((src) => distributeNodes(src, selection.ids, axis))}
            onTidy={layerCount > 1 ? () => apply((src) => tidyNodes(src, selection.ids, snapStep(parseSvg(src)))) : undefined}
          />
        </AlignRow>
        {pointSection}
        {paintSections}
      </div>
    );

  return (
    <div className="mvs-side-body">
      {/* A heading only for a selection; with just the icon, its sections speak for themselves. */}
      {hasSel && (
        <div className="mvs-side-title">
          <span>{title}</span>
          {quick ? (
            <QuickActions tools={quick} variables={variables} />
          ) : (
            <span className="mvs-side-tag">{selection.point ? 'Point selected' : 'Element'}</span>
          )}
        </div>
      )}

      {/* What it is comes first, like Figma's: the current variant, an instance's properties. */}
      {hasSel && component && <ComponentSection tools={component} />}

      {/* Only with shapes selected: with nothing selected there is nothing to align (like Figma). */}
      {hasSel && (
        <AlignRow onAlign={align}>
          {/* Distribute spacing for shapes too, like Figma's (a group counts as one). */}
          <SpacingMenu
            count={layerCount}
            onDistribute={(axis) => apply((src) => distributeNodes(src, selection.ids, axis))}
            onTidy={layerCount > 1 ? () => apply((src) => tidyNodes(src, selection.ids, snapStep(parseSvg(src)))) : undefined}
          />
        </AlignRow>
      )}

      {hasSel && scaleBy && <ScaleSection onScale={scaleBy} />}

      <Section title="Position & size">
        {hasSel && box ? (
          <>
            <Row label="Position">
              {([0, 1] as const).map((axis) => (
                <MovingField
                  key={axis}
                  axis={axis}
                  turn={posTurn?.angle}
                  value={posTurn ? posTurn.at[axis] : box[axis] - posFrom[axis]}
                  suffix={axis ? 'Y' : 'X'}
                  onChange={(v) => {
                    if (!posTurn) return setBox(axis ? 'y' : 'x', v + posFrom[axis]);
                    const by = v - posTurn.at[axis];
                    const [dx, dy] = turnPoint(axis ? [0, by] : [by, 0], posTurn.angle, [0, 0]);
                    apply(
                      (src) => setSelectionBox(src, selection.ids, { x: box[0] + dx, y: box[1] + dy, w: box[2] - box[0], h: box[3] - box[1] }),
                      `box:${axis ? 'y' : 'x'}`,
                    );
                  }}
                  step={unit / 2}
                />
              ))}
            </Row>
            <Row label="Size">
              {sizeSlot(
                'width',
                turned ? turned.w : box[2] - box[0],
                <NumberField value={turned ? turned.w : box[2] - box[0]} suffix="W" onChange={(v) => setBox('w', v)} step={unit / 2} />,
              )}
              {/* Lock aspect ratio, like Figma's: W and H change together, here and on the canvas. */}
              {!textPicked && (
                <button
                  type="button"
                  className={`mvs-icon-btn mvs-ratio-lock${keepsRatio ? ' is-on' : ''}`}
                  aria-label={keepsRatio ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                  aria-pressed={keepsRatio}
                  onClick={() =>
                    apply((src) =>
                      setAttrsOn(
                        src,
                        pickedLayers(parseSvg(src), selection.ids).map((n) => n.id),
                        { [KEEP_ATTR]: keepsRatio ? null : '1' },
                      ),
                    )
                  }
                >
                  <RatioIcon on={keepsRatio} />
                </button>
              )}
              {sizeSlot(
                'height',
                turned ? turned.h : box[3] - box[1],
                <NumberField value={turned ? turned.h : box[3] - box[1]} suffix="H" onChange={(v) => setBox('h', v)} step={unit / 2} />,
              )}
            </Row>
            {/* Evenly spaced layers: the gap between them, typed (Figma's smart selection fields). */}
            {spacing && (
              <Row label="Spacing">
                {spacing.gapX !== null && (
                  <NumberField
                    value={spacing.gapX}
                    suffix="↔"
                    min={0}
                    step={unit / 2}
                    onChange={(v) => apply((src) => respace(src, spacing, Math.max(0, v), 'x'), 'gap:x')}
                  />
                )}
                {spacing.gapY !== null && (
                  <NumberField
                    value={spacing.gapY}
                    suffix="↕"
                    min={0}
                    step={unit / 2}
                    onChange={(v) => apply((src) => respace(src, spacing, Math.max(0, v), 'y'), 'gap:y')}
                  />
                )}
              </Row>
            )}
            <Row label="Rotate">
              <NumberField value={ownDeg} suffix="°" onChange={(v) => rotate(clamp(v, -360, 360) + level)} step={1} />
              <input
                type="range"
                className="mvs-range"
                min={-180}
                max={180}
                step={1}
                value={ownDeg}
                aria-label="Rotate"
                onChange={(e) => rotate(Number(e.target.value) + level)}
              />
            </Row>
            {/* A rectangle's corner radius, like Figma's (it can follow a number variable). */}
            {targets.length > 0 && rectsPicked && (
              <Row label="Radius">
                {(flat ? (_p: 'rx', _l: string, field: ReactNode) => field : numSlot)(
                  'rx',
                  'Apply variable to corner radius',
                  <NumberField
                    value={numOr(sharedFlat('rx', '0'), 0)}
                    mixed={sharedFlat('rx', '0') === MIXED}
                    min={0}
                    step={unit / 4}
                    onChange={(v) => setFlat({ rx: v > 0 ? fmt(v, 2) : null, ry: null, 'data-mvs-corners': null }, 'rx')}
                  />,
                )}
                {/* Figma's independent corners: a radius for each corner. */}
                <button
                  type="button"
                  className={`mvs-icon-btn mvs-edge-btn${cornerMode ? ' is-on' : ''}`}
                  aria-label="Independent corners"
                  aria-pressed={cornerMode}
                  onClick={() => {
                    const r = fmt(numOr(sharedFlat('rx', '0') === MIXED ? '0' : sharedFlat('rx', '0'), 0), 2);
                    setFlat(
                      cornerMode
                        ? { 'data-mvs-corners': null, rx: cornerVals[0] > 0 ? fmt(cornerVals[0], 2) : null }
                        : { 'data-mvs-corners': `${r} ${r} ${r} ${r}` },
                    );
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                    <path d="M4 9V7a3 3 0 0 1 3-3h2M15 4h2a3 3 0 0 1 3 3v2M20 15v2a3 3 0 0 1-3 3h-2M9 20H7a3 3 0 0 1-3-3v-2" />
                  </svg>
                </button>
              </Row>
            )}
            {targets.length > 0 && rectsPicked && cornerMode && (
              <div className="mvs-corner-grid">
                {/* Laid out as the corners sit: top left, top right / bottom left, bottom right (stored clockwise). */}
                {(
                  [
                    ['Top left', 0],
                    ['Top right', 1],
                    ['Bottom left', 3],
                    ['Bottom right', 2],
                  ] as const
                ).map(([name, i]) => (
                  <label key={name} className="mvs-corner-field">
                    <i className={`mvs-corner-icon mvs-corner-icon--${i}`} aria-hidden="true" />
                    <NumberField
                      value={cornerVals[i]}
                      min={0}
                      step={unit / 4}
                      onChange={(v) => {
                        const next = cornerVals.map((c, k) => (k === i ? Math.max(0, v) : c));
                        const max = Math.max(...next);
                        setFlat({ 'data-mvs-corners': next.map((c) => fmt(c, 2)).join(' '), rx: max > 0 ? fmt(max, 2) : null, ry: null }, `corner-${i}`);
                      }}
                    />
                    <span className="mvs-visually-hidden">{name}</span>
                  </label>
                ))}
              </div>
            )}
            {/* Corner smoothing, like Figma's (60% is iOS's): the corners ease in, the shape stays a rectangle. */}
            {targets.length > 0 && rectsPicked && numOr(sharedFlat('rx', '0'), 0) > 0 && (
              <Row label="Smoothing">
                <NumberField
                  value={Math.round(numOr(sharedFlat('data-mvs-smooth', '0'), 0) * 100)}
                  mixed={sharedFlat('data-mvs-smooth', '0') === MIXED}
                  suffix="%"
                  min={0}
                  max={100}
                  step={10}
                  onChange={(v) => setFlat({ 'data-mvs-smooth': v > 0 ? fmt(Math.min(100, v) / 100, 2) : null }, 'smooth')}
                />
                <input
                  type="range"
                  className="mvs-range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(numOr(sharedFlat('data-mvs-smooth', '0'), 0) * 100)}
                  aria-label="Corner smoothing"
                  onChange={(e) => setFlat({ 'data-mvs-smooth': Number(e.target.value) > 0 ? fmt(Number(e.target.value) / 100, 2) : null }, 'smooth')}
                />
              </Row>
            )}
          </>
        ) : (
          <>
            {/* Where the icon sits on the canvas, like a Figma frame's X and Y. */}
            {place && (
              <Row label="Position">
                <NumberField value={place.x} suffix="X" onChange={(v) => place.onPlace(v, place.y)} step={1} />
                <NumberField value={place.y} suffix="Y" onChange={(v) => place.onPlace(place.x, v)} step={1} />
              </Row>
            )}
            {/* Like a Figma frame's preset list: icon, app icon, logo, social and print sizes. */}
            <ArtboardSizeMenu
              w={sizeW}
              h={sizeH}
              onPick={(w, h) => apply((src) => resizeArtboardPx(src, w, h), 'size:preset')}
              onSwap={() => apply((src) => resizeArtboardPx(src, sizeH, sizeW), 'size:swap')}
            />
            {/* One size: the grid follows it (one square = one pixel), and the drawing scales to fit. */}
            <Row label="Size">
              <NumberField
                value={sizeW}
                suffix="W"
                min={1}
                max={6000}
                onChange={(v) => apply((src) => setSize(src, v, ratioLock ? Math.max(1, Math.round((v * sizeH) / sizeW)) : sizeH), 'size:w')}
              />
              {/* Lock aspect ratio, like Figma's: W and H change together. */}
              <button
                type="button"
                className={`mvs-icon-btn mvs-ratio-lock${ratioLock ? ' is-on' : ''}`}
                aria-label={ratioLock ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                aria-pressed={ratioLock}
                onClick={() => setRatioLock(!ratioLock)}
              >
                <RatioIcon on={ratioLock} />
              </button>
              <NumberField
                value={sizeH}
                suffix="H"
                min={1}
                max={6000}
                onChange={(v) => apply((src) => setSize(src, ratioLock ? Math.max(1, Math.round((v * sizeW) / sizeH)) : sizeW, v), 'size:h')}
              />
            </Row>
            <Row label="">
              <Segmented
                value={sizeW === sizeH ? String(sizeW) : ''}
                options={['16', '20', '24', '32', '48']}
                labels={['16', '20', '24', '32', '48']}
                onChange={(v) => apply((src) => setSize(src, Number(v), Number(v)))}
              />
            </Row>
            {/* Resize to fit, like Figma's (⌥⇧⌘R): the artboard wraps the drawing, which stays where it is. */}
            {onFit && doc.shapes.length > 0 && (
              <Row label="">
                <button type="button" className="mvs-side-btn mvs-field--wide" onClick={onFit}>
                  Resize to fit
                </button>
              </Row>
            )}
            {/* Editor-only previews: a background to judge the logo on, and the app icon mask. Never exported. */}
            {root && (
              <Row label="Preview">
                {attr(root, PREVIEW_BG) ? (
                  <>
                    <ColorField
                      value={attr(root, PREVIEW_BG)!}
                      auto={false}
                      onChange={(v) => apply((src) => setAttrsOn(src, [root.id], { [PREVIEW_BG]: v }), 'preview:bg')}
                    />
                    <AddRemove kind="remove" label="Remove background" onClick={() => apply((src) => setAttrsOn(src, [root.id], { [PREVIEW_BG]: null }))} />
                  </>
                ) : (
                  <button
                    type="button"
                    className="mvs-side-btn mvs-field--wide"
                    onClick={() => apply((src) => setAttrsOn(src, [root.id], { [PREVIEW_BG]: '#FFFFFF' }))}
                  >
                    Add background
                  </button>
                )}
              </Row>
            )}
            {root && (
              <MaskMenu
                value={attr(root, PREVIEW_MASK) ?? 'none'}
                onPick={(v) => apply((src) => setAttrsOn(src, [root.id], { [PREVIEW_MASK]: v === 'none' ? null : v }))}
              />
            )}
            {/* Like a Figma frame's Clip content: off lets the art show (and export) outside the frame. */}
            {root && (
              <label className="mvs-check">
                <input
                  type="checkbox"
                  checked={attr(root, 'overflow') !== 'visible'}
                  onChange={(e) => apply((src) => setAttrsOn(src, [root.id], { overflow: e.target.checked ? null : 'visible' }))}
                />
                <span>Clip content</span>
              </label>
            )}
          </>
        )}
      </Section>

      {!hasSel &&
        root &&
        (() => {
          // The artboard's own Fill, like a Figma frame's: a colour or a picture behind the art, exported with it.
          const ff = attr(root, FRAME_FILL);
          const pic = imageFillOf(doc, root);
          // Several fills, like a Figma frame's: a stack, bottom first.
          const stack = fillLayers(doc, root);
          const clear = () => apply((src) => setAttrsOn(src, [root.id], { [FRAME_FILL]: null }));
          return (
            <Section
              title="Fill"
              action={
                <AddRemove
                  kind="add"
                  label="Add fill"
                  onClick={() => apply((src) => (ff ? addFillLayer(src, root.id) : setAttrsOn(src, [root.id], { [FRAME_FILL]: '#FFFFFF' })))}
                />
              }
            >
              {stack ? (
                layerRows('fill', stack, root.id)
              ) : pic ? (
                <PaintLayer
                  title="Image"
                  chip={`center / cover no-repeat url("${pic.href}")`}
                  text="Image"
                  meta={IMAGE_MODE_LABEL[pic.mode]}
                  hidden={false}
                  onToggle={clear}
                  onRemove={clear}
                >
                  <ImageSettings
                    fill={pic}
                    onChange={(change, key) => apply((src) => updateImageFill(src, root.id, change), key)}
                    tools={images}
                    id={root.id}
                    frame
                    onType={() => apply((src) => setAttrsOn(src, [root.id], { [FRAME_FILL]: '#FFFFFF' }))}
                  />
                </PaintLayer>
              ) : ff ? (
                <PaintLayer title="Fill" chip={ff} text={ff} hidden={false} onToggle={clear} onRemove={clear}>
                  <PaintTypes
                    value="solid"
                    kinds={images ? ['solid', 'image', 'video'] : ['solid']}
                    onChange={(v) => (v === 'image' ? images?.onChoose(root.id) : v === 'video' && images?.onVideo(root.id))}
                  />
                  <ColourPicker
                    value={ff}
                    onChange={(n, key) => n.hex && apply((src) => setAttrsOn(src, [root.id], { [FRAME_FILL]: n.hex! }), key && `frame-fill-${key}`)}
                  />
                </PaintLayer>
              ) : null}
            </Section>
          );
        })()}

      {!hasSel && variants && <VariantsSection {...variants} />}
      {!hasSel && componentList && componentList.length > 0 && onInsertComponent && (
        <Section title="Components">
          <ComponentsList list={componentList} onInsert={onInsertComponent} onDrop={onDropComponent} onOver={onOverComponent} focus={assetsAsk} />
        </Section>
      )}

      {(() => {
        // Figma's arc for an ellipse: start, sweep and ratio make pie slices, rings and gauges.
        const id = selection.ids.length === 1 ? selection.ids[0] : null;
        const n = id !== null ? (flat ?? doc).nodes[id] : undefined;
        if (id === null || (n?.tag !== 'ellipse' && n?.tag !== 'circle')) return null;
        const arc = arcOf(n) ?? { start: 0, sweep: 1, ratio: 0 };
        const put = (next: Partial<typeof arc>, key: string) => {
          const a = { ...arc, ...next };
          const plain = a.sweep >= 1 && a.ratio <= 0 && a.start === 0;
          applyFlat(
            (src) => setAttrsOn(src, [id], { [ARC_ATTR]: plain ? null : `${fmt(a.start, 2)} ${fmt(a.sweep, 4)} ${fmt(a.ratio, 4)}` }),
            `arc:${key}:${id}`,
          );
        };
        return (
          <Section title="Arc">
            <Row label="Start">
              <NumberField value={Math.round(arc.start * 10) / 10} suffix="°" step={15} onChange={(v) => put({ start: ((v % 360) + 360) % 360 }, 'start')} />
            </Row>
            <Row label="Sweep">
              <NumberField
                value={Math.round(arc.sweep * 1000) / 10}
                suffix="%"
                min={0}
                max={100}
                onChange={(v) => put({ sweep: clamp(v, 0, 100) / 100 }, 'sweep')}
              />
              <input
                type="range"
                className="mvs-range"
                min={0}
                max={100}
                step={0.5}
                value={arc.sweep * 100}
                aria-label="Arc sweep"
                onChange={(e) => put({ sweep: Number(e.target.value) / 100 }, 'sweep')}
              />
            </Row>
            <Row label="Ratio">
              <NumberField
                value={Math.round(arc.ratio * 1000) / 10}
                suffix="%"
                min={0}
                max={99}
                onChange={(v) => put({ ratio: clamp(v, 0, 99.9) / 100 }, 'ratio')}
              />
              <input
                type="range"
                className="mvs-range"
                min={0}
                max={99}
                step={0.5}
                value={arc.ratio * 100}
                aria-label="Arc ratio"
                onChange={(e) => put({ ratio: Number(e.target.value) / 100 }, 'ratio')}
              />
            </Row>
          </Section>
        );
      })()}

      {(() => {
        // A star or polygon keeps its point count and inner radius editable, like Illustrator's and Figma's.
        const id = selection.ids.length === 1 ? selection.ids[0] : null;
        const spec = id !== null ? spikyOf(doc.nodes[id]) : null;
        if (id === null || !spec) return null;
        return (
          <Section title={spec.kind === 'star' ? 'Star' : 'Polygon'}>
            <Row label="Points">
              <NumberField
                value={spec.count}
                min={3}
                max={60}
                step={1}
                onChange={(v) => apply((src) => setSpiky(src, id, { count: v }), `spiky:count:${id}`)}
              />
            </Row>
            {spec.kind === 'star' && (
              <Row label="Inner">
                <NumberField
                  value={Math.round(spec.ratio * 100)}
                  suffix="%"
                  min={5}
                  max={99}
                  step={1}
                  onChange={(v) => apply((src) => setSpiky(src, id, { ratio: v / 100 }), `spiky:ratio:${id}`)}
                />
              </Row>
            )}
            {/* Figma's corner radius and smoothing for stars and polygons (the points stay; the corners round). */}
            <Row label="Radius">
              <NumberField
                value={numOr(attr(doc.nodes[id], 'data-mvs-radius') ?? '0', 0)}
                min={0}
                step={unit}
                onChange={(v) => apply((src) => setAttrsOn(src, [id], { 'data-mvs-radius': v > 0 ? fmt(v, 2) : null }), `spiky:radius:${id}`)}
              />
            </Row>
            {numOr(attr(doc.nodes[id], 'data-mvs-radius') ?? '0', 0) > 0 && (
              <Row label="Smoothing">
                <NumberField
                  value={Math.round(numOr(attr(doc.nodes[id], 'data-mvs-smooth') ?? '0', 0) * 100)}
                  suffix="%"
                  min={0}
                  max={100}
                  step={10}
                  onChange={(v) =>
                    apply((src) => setAttrsOn(src, [id], { 'data-mvs-smooth': v > 0 ? fmt(Math.min(100, v) / 100, 2) : null }), `spiky:smooth:${id}`)
                  }
                />
                <input
                  type="range"
                  className="mvs-range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(numOr(attr(doc.nodes[id], 'data-mvs-smooth') ?? '0', 0) * 100)}
                  aria-label="Corner smoothing"
                  onChange={(e) =>
                    apply(
                      (src) => setAttrsOn(src, [id], { 'data-mvs-smooth': Number(e.target.value) > 0 ? fmt(Number(e.target.value) / 100, 2) : null }),
                      `spiky:smooth:${id}`,
                    )
                  }
                />
              </Row>
            )}
          </Section>
        );
      })()}

      {(() => {
        // Logo text, kept editable until Create outlines, like Illustrator's type.
        const id = selection.ids.length === 1 ? selection.ids[0] : null;
        const t = id !== null ? textOf(doc.nodes[id]) : null;
        if (!logo || id === null || !t) return null;
        return (
          <TextSection
            key={id}
            t={t}
            range={logo.textRange}
            onChange={(patch) => logo.onText(id, patch)}
            onOutline={() => logo.onOutlineText([id])}
            onCircle={() => logo.run('text-circle')}
            onError={logo.onError}
            used={doc.nodes.map((n) => textOf(n)?.font).filter((f): f is string => !!f)}
            box={textFrame(doc.nodes[id])}
            styles={styles}
            variables={
              variables && {
                tools: variables,
                bound: (prop) => boundVariable(doc, [id], prop),
                onBind: (prop, v) => variables.onBindProp(prop, v, [id]),
              }
            }
          />
        );
      })()}

      {hasSel && variables && <LayerModesSection tools={variables} Section={Section} Row={Row} />}

      {/* The icon's colours: hidden on an empty icon, where nothing uses the default colour yet. */}
      {!hasSel && doc.shapes.length > 0 && (
        <Section title="Colours">
          {colors.length === 0 && <p className="mvs-side-hint">No colours set.</p>}
          {colors.map((c) => (
            <Row key={`${c.attr}${c.value}`} label={cap(c.attr)}>
              <ColorField value={c.count === 0 ? 'black' : c.value} onChange={(v, key) => apply((src) => replaceColor(src, c, v), key)} />
            </Row>
          ))}
        </Section>
      )}

      {selection.point && pointSection}

      {allImages && (
        // Figma's image fill modes: Fill crops to the box, Fit shows it whole, Stretch fills the box exactly.
        <Section title="Image">
          <Row label="Scale">
            <Segmented
              value={{ 'xMidYMid meet': 'fit', none: 'stretch' }[shared('preserveAspectRatio', 'xMidYMid slice')] ?? 'fill'}
              options={['fill', 'fit', 'stretch']}
              labels={['Fill', 'Fit', 'Stretch']}
              onChange={(v) => set({ preserveAspectRatio: v === 'fit' ? 'xMidYMid meet' : v === 'stretch' ? 'none' : 'xMidYMid slice' })}
            />
          </Row>
        </Section>
      )}
      {!slices && paintSections}

      {/* Figma's Selection colours: every colour in the picked layers, changed or bound to a variable together. */}
      {hasSel &&
        !allImages &&
        (() => {
          const rows = selectionColours(doc, looks);
          if (rows.length < 2 && !rows.some((r) => r.targets.length > 1)) return null;
          return (
            <Section title="Selection colours">
              {(allColours ? rows : rows.slice(0, SEL_COLOURS_SHOWN)).map((r) => {
                const byProp = (prop: 'fill' | 'stroke') => r.targets.filter((t) => t.prop === prop).map((t) => t.id);
                const recolour = (v: string, key: string | null) =>
                  apply(
                    (src) => {
                      let out = src;
                      for (const prop of ['fill', 'stroke'] as const)
                        if (byProp(prop).length) out = setAttrsOn(out, byProp(prop), { [prop]: v, [`${prop}-opacity`]: null });
                      return out;
                    },
                    key && `selcol:${r.key}:${key}`,
                  );
                const field = <ColorField value={splitColour(r.colour).hex} auto={false} onChange={recolour} />;
                return (
                  <div key={r.key} className="mvs-selcol-row">
                    {variables ? (
                      <VarSlot
                        tools={variables}
                        scope={r.targets.every((t) => t.prop === 'stroke') ? 'stroke' : 'fill'}
                        bound={r.variable}
                        label="Apply variable to colour"
                        onBind={(id) => variables.onBindTargets(r.targets, id)}
                        onDetach={() => variables.onBindTargets(r.targets, null)}
                      >
                        {field}
                      </VarSlot>
                    ) : (
                      field
                    )}
                  </div>
                );
              })}
              {rows.length > SEL_COLOURS_SHOWN && (
                <button type="button" className="mvs-side-btn mvs-selcol-more" onClick={() => setAllColours((v) => !v)}>
                  {allColours ? 'Show fewer' : `See all ${rows.length} colours`}
                </button>
              )}
            </Section>
          );
        })()}

      {images && traceable !== null && <ImageTraceSection tools={images} id={traceable} />}

      {mask && (
        <MaskSection
          kind={mask.kind}
          off={mask.off}
          onKind={(kind) => apply((src) => setMask(src, mask.group, { kind }))}
          onOff={(off) => apply((src) => setMask(src, mask.group, { off }))}
          onRemove={onReleaseMask}
        />
      )}

      {logo && !slices && (
        <AppliedEffects
          tools={logo}
          applied={applied}
          title="Effects"
          px={effectPx(doc)}
          all={!hasSel}
          vars={variables}
          styles={hasSel ? styles : undefined}
          size={fxSize}
        />
      )}

      {!hasSel && styles && <StylesSection tools={styles} />}
      {!hasSel && libraries}
      {!hasSel && root && (
        <LayoutGridSection
          list={parseLayout(attr(root, LAYOUT_ATTR))}
          width={viewBoxOf(doc)[2]}
          height={viewBoxOf(doc)[3]}
          onApplyAll={onLayoutToAll && ((list) => onLayoutToAll(list, viewBoxOf(doc)[2]))}
          onChange={(list, key) => apply((src) => setAttrsOn(src, [root.id], { [LAYOUT_ATTR]: list.length ? layoutValue(list) : null }), key)}
          styles={gridStyles}
        />
      )}
      {!hasSel && variables && <VariablesSection tools={variables} Section={Section} Row={Row} />}

      {!hasSel && picture && <PictureSection tools={picture} />}

      {!slices && (
        <>
          <Section title="Appearance">
            <Row label="Opacity">
              {numSlot(
                'opacity',
                'Apply variable to opacity',
                <>
                  <NumberField
                    value={numOr(opacity, 1)}
                    mixed={opacity === MIXED}
                    min={0}
                    max={1}
                    step={0.05}
                    onChange={(v) => set({ opacity: v >= 1 ? null : fmt(clamp(v, 0, 1), 2) }, 'opacity')}
                  />
                  <input
                    type="range"
                    className="mvs-range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={numOr(opacity, 1)}
                    aria-label="Opacity"
                    onChange={(e) => set({ opacity: Number(e.target.value) >= 1 ? null : e.target.value }, 'opacity')}
                  />
                </>,
              )}
            </Row>
            {/* (A mask layer is used, not drawn: it has nothing to show or hide.) */}
            {!onlyMask && (
              <Row label="Visible">
                {variables && hasSel && !boolWhole && !boolParts ? (
                  <VarSlot
                    tools={variables}
                    scope="visible"
                    value={visible}
                    bound={boundVariable(doc, targets, 'visible')}
                    label="Apply variable to visibility"
                    onBind={(id) => variables.onBindProp('visible', id, targets)}
                    onDetach={() => variables.onBindProp('visible', null, targets)}
                  >
                    <Segmented value={visible ? 'yes' : 'no'} options={['yes', 'no']} labels={['Yes', 'No']} onChange={(v) => setVisible(v === 'yes')} />
                  </VarSlot>
                ) : (
                  <Segmented value={visible ? 'yes' : 'no'} options={['yes', 'no']} labels={['Yes', 'No']} onChange={(v) => setVisible(v === 'yes')} />
                )}
              </Row>
            )}
          </Section>

          <Section title="Accessibility">
            <Row label="Label">
              <input
                key={label}
                className="mvs-field mvs-field--wide"
                defaultValue={label}
                placeholder="Decorative (hidden)"
                aria-label="Accessible label"
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v === label || !root) return;
                  apply((src) =>
                    setAttrsOn(
                      src,
                      [root.id],
                      v ? { role: 'img', 'aria-label': v, 'aria-hidden': null } : { role: null, 'aria-label': null, 'aria-hidden': 'true' },
                    ),
                  );
                }}
              />
            </Row>
            <p className="mvs-side-hint">A label lets screen readers name the icon. Leave it empty for decorative icons.</p>
          </Section>
        </>
      )}

      {(hasSel || selection.frame) && layerExport}
      {hasSel && (
        <Section title="Element">
          <div className="mvs-side-actions">
            {!slices && (
              <button type="button" className="mvs-side-btn" onClick={onConvert} disabled={selection.ids.every((id) => doc.nodes[id]?.tag === 'path')}>
                Convert to path
              </button>
            )}
            <button type="button" className="mvs-side-btn" onClick={onDuplicate}>
              Duplicate
            </button>
            <button type="button" className="mvs-side-btn mvs-side-btn--danger" onClick={onDelete}>
              Delete
            </button>
          </div>
        </Section>
      )}
    </div>
  );
}

/* ============================================================== Inspect */

function InspectTab(props: Props) {
  const [view, setView] = useState<'element' | 'source' | 'code'>('element');
  return (
    <>
      <div className="mvs-inspect-switch">
        <div className="mvs-seg" role="tablist" aria-label="Inspect view">
          {(['element', 'source', 'code'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'is-on' : ''} onClick={() => setView(v)}>
              {cap(v)}
            </button>
          ))}
        </div>
      </div>
      {view === 'element' && <InspectElement {...props} />}
      {view === 'source' && <div className="mvs-inspect-view">{props.sourceView}</div>}
      {view === 'code' && <div className="mvs-inspect-view">{props.codeView}</div>}
    </>
  );
}

function InspectElement({ doc, selection, onCopy, variables }: Props) {
  const root = doc.root;
  const hasSel = selection.ids.length > 0;
  const [, , vw, vh] = viewBoxOf(doc);
  const box = hasSel ? selectionBounds(doc, selection.ids) : null;
  const first = hasSel ? doc.nodes[selection.ids[0]] : root;
  const look = (name: string) => (first ? inherited(doc, first, name) : undefined);

  const layout = box
    ? [`x: ${fmt(box[0], 2)};`, `y: ${fmt(box[1], 2)};`, `width: ${fmt(box[2] - box[0], 2)};`, `height: ${fmt(box[3] - box[1], 2)};`]
    : [
        `width: ${root ? (attr(root, 'width') ?? fmt(vw)) : fmt(vw)}px;`,
        `height: ${root ? (attr(root, 'height') ?? fmt(vh)) : fmt(vh)}px;`,
        `viewBox: 0 0 ${fmt(vw)} ${fmt(vh)};`,
      ];
  // A value bound to a variable shows its code name, like Figma's Dev Mode: var(--brand-primary, #6555dc).
  const named = (name: string, v: string) => {
    const link = first ? attr(first, varAttr(name)) : undefined;
    const to = link ? variables?.model.vars.find((x) => x.id === link) : undefined;
    return to ? `var(${cssName(to)}, ${v})` : v;
  };
  const style = ['stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'fill', 'fill-rule', 'opacity', 'rx']
    .map((name) => [name, look(name)] as const)
    .filter(([name, v]) => v !== undefined && (name !== 'rx' || first?.tag === 'rect'))
    .map(([name, v]) => `${name === 'rx' ? 'border-radius' : name}: ${named(name, name === 'rx' && /^[\d.]+$/.test(v!) ? `${v}px` : v!)};`);
  const markup = hasSel ? selection.ids.map((id) => nodeMarkup(doc.nodes[id])).join('\n') : exportSvg(doc);
  const colors = listColors(doc);

  return (
    <div className="mvs-side-body">
      <div className="mvs-side-title">
        <span>{hasSel ? layerTitle(doc, selection.ids, selection.layer) : 'Icon'}</span>
      </div>
      <Section title="Layout" action={<CopyBtn onClick={() => onCopy(layout.join('\n'), 'Layout copied')} />}>
        <CodeLines lines={layout} />
      </Section>
      <Section title="Style" action={<CopyBtn onClick={() => onCopy(style.join('\n'), 'Style copied')} />}>
        {style.length ? <CodeLines lines={style} /> : <p className="mvs-side-hint">No style set.</p>}
      </Section>
      <Section title={hasSel ? 'Markup' : 'SVG'} action={<CopyBtn onClick={() => onCopy(markup, 'Markup copied')} />}>
        <CodeLines lines={markup.split('\n')} wrap />
      </Section>
      <Section title="Colours">
        {colors.length === 0 && <p className="mvs-side-hint">No colours set.</p>}
        <div className="mvs-swatch-list">
          {colors.map((c) => (
            <button key={`${c.attr}${c.value}`} type="button" className="mvs-swatch-item" onClick={() => onCopy(c.value, `${c.value} copied`)}>
              <span className="mvs-swatch-dot" style={{ background: c.value === 'currentColor' ? 'var(--st-icon-ink)' : c.count === 0 ? '#000' : c.value }} />
              <span className="mvs-swatch-name">{c.value}</span>
              <span className="mvs-swatch-attr">{c.attr}</span>
            </button>
          ))}
        </div>
      </Section>
    </div>
  );
}

/* ============================================================ controls */

/** Several icons picked: align them, space them evenly or tidy them into a grid, and move them together. */
function IconsTab({ group }: { group: IconsGroup }) {
  const { box } = group;
  return (
    <div className="mvs-side-body">
      <div className="mvs-side-title">
        <span>{`${group.count} ${group.layers ? 'layers' : 'icons'}`}</span>
        {group.quick ? <QuickActions tools={group.quick} /> : <span className="mvs-side-tag">{group.layers ? 'Selected' : 'Artboards'}</span>}
      </div>
      <AlignRow onAlign={group.onAlign}>
        <SpacingMenu count={group.count} onDistribute={group.onDistribute} onTidy={group.onTidy} />
      </AlignRow>
      <Section title="Position &amp; size">
        <Row label="Position">
          <NumberField value={box.x} suffix="X" onChange={(v) => group.onPlace(Math.round(v), box.y)} />
          <NumberField value={box.y} suffix="Y" onChange={(v) => group.onPlace(box.x, Math.round(v))} />
        </Row>
        {/* Like Figma's W and H for several frames: each icon gets this size. */}
        <Row label="Size">
          <NumberField value={group.size.w} mixed={group.size.mixedW} suffix="W" min={1} max={1024} onChange={(v) => group.onResize(Math.round(v), null)} />
          <NumberField value={group.size.h} mixed={group.size.mixedH} suffix="H" min={1} max={1024} onChange={(v) => group.onResize(null, Math.round(v))} />
        </Row>
        {!group.layers && (
          <Row label="">
            <Segmented
              value={!group.size.mixedW && !group.size.mixedH && group.size.w === group.size.h ? String(group.size.w) : ''}
              options={['16', '20', '24', '32', '48']}
              labels={['16', '20', '24', '32', '48']}
              onChange={(v) => group.onResize(Number(v), Number(v))}
            />
          </Row>
        )}
      </Section>
    </div>
  );
}

/** Figma's align row: two grouped pills of three (across, then down), with room for a spacing menu after them. */
function AlignRow({ onAlign, disabled, children }: { onAlign: (how: Align) => void; disabled?: boolean; children?: ReactNode }) {
  return (
    <div className="mvs-align2" role="group" aria-label="Align">
      {[ALIGNS.slice(0, 3), ALIGNS.slice(3)].map((part, i) => (
        <div key={i} className="mvs-align2-seg">
          {part.map((a) => (
            <button key={a.how} type="button" disabled={disabled} onClick={() => onAlign(a.how)} aria-label={a.label}>
              {a.icon}
            </button>
          ))}
        </div>
      ))}
      {children}
    </div>
  );
}

/** The button after the align pills: a menu with Tidy up and the two Distribute spacings, like Figma's. */
function SpacingMenu({ count, onDistribute, onTidy }: { count: number; onDistribute: (axis: 'h' | 'v') => void; onTidy?: () => void }) {
  // Where the menu opens: under the button, right edges lined up. It floats over the page (fixed), so the
  // panel's edge never cuts it off.
  const [open, setOpen] = useState<{ top: number; right: number } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === 'scroll' || e.type === 'resize') return setOpen(null);
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (e.type === 'pointerdown' && ref.current?.contains(e.target as Node)) return;
      // Esc only closes the menu; the icons stay selected.
      if (e.type === 'keydown') e.stopPropagation();
      setOpen(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  const items = [
    ...(onTidy ? [{ label: 'Tidy up', key: '⌃⌥T', icon: SPACING_ICONS.tidy, run: onTidy, off: false }] : []),
    { label: 'Distribute vertical spacing', key: '⌃⌥V', icon: SPACING_ICONS.v, run: () => onDistribute('v'), off: count < 3 },
    { label: 'Distribute horizontal spacing', key: '⌃⌥H', icon: SPACING_ICONS.h, run: () => onDistribute('h'), off: count < 3 },
  ];
  return (
    <div className="mvs-align2-more" ref={ref}>
      <button
        type="button"
        className={open ? 'is-open' : ''}
        aria-label="Spacing and tidy up"
        aria-haspopup="menu"
        aria-expanded={!!open}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setOpen((v) => (v ? null : { top: r.bottom + 6, right: window.innerWidth - r.right }));
        }}
      >
        {SPACING_ICONS.v}
      </button>
      {open && (
        <div className="mvs-menu-pop mvs-align2-pop" role="menu" style={{ top: open.top, right: open.right }}>
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className="mvs-menu-item"
              disabled={it.off}
              onClick={() => {
                setOpen(null);
                it.run();
              }}
            >
              <span className="mvs-menu-icon">{it.icon}</span>
              <span className="mvs-menu-label">{it.label}</span>
              <kbd className="mvs-menu-kbd">{it.key}</kbd>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const SPACING_ICONS = {
  tidy: <AlignIcon d="M6.5 5h11A1.5 1.5 0 0119 6.5v11a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 17.5v-11A1.5 1.5 0 016.5 5zM8.5 9h7M8.5 12h7M8.5 15h7" />,
  v: <AlignIcon d="M5 5h14M5 19h14M9.5 11h5a1 1 0 010 2h-5a1 1 0 010-2z" />,
  h: <AlignIcon d="M5 5v14M19 5v14M11 9.5a1 1 0 012 0v5a1 1 0 01-2 0z" />,
};

/**
 * Figma's page panel, shown when nothing is picked on a canvas with no artboard open: the page's background colour,
 * then the file's colour styles and variables (artboard sizes come with the Artboard tool, F).
 */
export function CanvasPanel({
  bg,
  onBg,
  styles,
  variables,
  libraries,
  components,
}: {
  /** The file's components, when it has some. */
  components?: ReactNode;
  bg: string | undefined;
  onBg: (bg: string | null, key: string | null) => void;
  styles: StyleTools | null;
  variables: VarTools | null;
  libraries?: ReactNode;
}) {
  const toAssets = useContext(AssetsTab);
  // The canvas's own grey (--st-stage), until the page has a colour.
  const stage = useStudioTheme().resolved === 'dark' ? '#2B2C30' : '#F0F0F1';
  return (
    <>
      <Section title="Page">
        <Row label="Background">
          <ColorField value={bg ?? stage} auto={false} onChange={(v, key) => onBg(v, key)} />
          {bg && <AddRemove kind="remove" label="Reset background" onClick={() => onBg(null, null)} />}
        </Row>
      </Section>
      {components}
      {variables && <VariablesSection tools={variables} Section={Section} Row={Row} />}
      {styles && <StylesSection tools={styles} />}
      {libraries}
      {/* Like Figma's Export with nothing picked: the page's artboards and layers, from the Assets tab. */}
      {toAssets && (
        <Section title="Export">
          <div className="mvs-side-actions">
            <button type="button" className="mvs-side-btn" onClick={toAssets}>
              Export page
            </button>
          </div>
        </Section>
      )}
    </>
  );
}

/** Opens the panel's Assets tab (downloads), for panels shown inside it. */
const AssetsTab = createContext<(() => void) | null>(null);

export function Section({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <section className="mvs-side-section">
      <div className="mvs-side-head">
        <h3>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mvs-row">
      <span className="mvs-row-label">{label}</span>
      <div className="mvs-row-controls">{children}</div>
    </div>
  );
}

/**
 * A number box. Drag sideways on its letter to scrub the value (Shift for
 * bigger steps); type and press Enter to set it.
 */
/** X or Y of the picked layers, following them while they're dragged (the file changes on release). */
function MovingField({ axis, value, turn = 0, ...rest }: Parameters<typeof NumberField>[0] & { axis: 0 | 1; turn?: number }) {
  const shift = useSyncExternalStore(subscribeDragShift, dragShift, noDragShift);
  return <NumberField {...rest} value={value + (shift ? turnPoint([shift[0], shift[1]], -turn, [0, 0])[axis] : 0)} />;
}

export function NumberField({
  value,
  suffix,
  name,
  onChange,
  step = 1,
  min,
  max,
  mixed,
  blank,
  read,
  presets,
}: {
  value: number;
  suffix?: string;
  /** What it's called, where the suffix is only a letter. */
  name?: string;
  /** Reads what was typed another way first ("2px" where it's a share); null leaves it to the number. */
  read?: (raw: string) => number | null;
  /** Usual values, in a menu. */
  presets?: number[];
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  mixed?: boolean;
  /** Nothing to show or change yet (no point picked). */
  blank?: boolean;
}) {
  const shown = blank ? '' : mixed ? MIXED : fmt(value, 2);
  const scrub = useRef<{ x: number; start: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const limit = (v: number) => clamp(v, min ?? -Infinity, max ?? Infinity);
  const commit = (el: HTMLInputElement) => {
    if (el.value === shown) return;
    // Sums work, like Figma's: 24*2, 100/3, +10. A typo goes back to what it was.
    const n = read?.(el.value) ?? typedNumber(el.value, mixed ? undefined : value);
    if (n !== null && Number.isFinite(n) && fmt(limit(n), 2) !== shown) onChange(limit(n));
    else el.value = shown;
  };
  return (
    <label className="mvs-num" title={name} aria-disabled={blank}>
      <input
        aria-label={name}
        disabled={blank}
        key={shown}
        className="mvs-field"
        defaultValue={shown}
        inputMode="decimal"
        // The whole number is picked, so typing replaces it.
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.stopPropagation();
            e.currentTarget.value = shown;
            e.currentTarget.blur();
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const n = typedNumber(e.currentTarget.value, mixed ? undefined : value) ?? (mixed ? 0 : value);
            onChange(limit(n + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)));
          }
        }}
        onBlur={(e) => commit(e.currentTarget)}
      />
      {suffix && (
        <span
          className="mvs-num-suffix"
          onPointerDown={(e) => {
            e.preventDefault();
            if (blank) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            scrub.current = { x: e.clientX, start: mixed ? 0 : value };
          }}
          onPointerMove={(e) => {
            if (!scrub.current) return;
            const delta = Math.round((e.clientX - scrub.current.x) / 4) * step * (e.shiftKey ? 10 : 1);
            const next = limit(Number((scrub.current.start + delta).toFixed(4)));
            if (fmt(next, 2) !== shown) onChange(next);
          }}
          onPointerUp={() => {
            scrub.current = null;
          }}
        >
          {suffix}
        </span>
      )}
      {presets && (
        <button
          type="button"
          className="mvs-num-suffix mvs-num-menu"
          aria-label="Usual sizes"
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onClick={(e) => {
            e.preventDefault();
            const r = e.currentTarget.closest('label')!.getBoundingClientRect();
            setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="m7 10 5 5 5-5" />
          </svg>
        </button>
      )}
      {presets && (
        <ContextMenu
          at={menu}
          items={presets.map((v) => ({ label: String(v), checked: !mixed && v === value, onSelect: () => onChange(v) }))}
          onClose={() => setMenu(null)}
        />
      )}
    </label>
  );
}

/** `auto`: offer Auto (back to currentColor); off where only a hex works (effects, gradient stops). */
export function ColorField({
  value,
  onChange,
  auto = true,
  bare = false,
}: {
  value: string;
  onChange: (value: string, key: string | null) => void;
  auto?: boolean;
  /** The code without its #, as in the Fill rows: where the field is narrow. */
  bare?: boolean;
}) {
  const shown = bare && value.startsWith('#') ? value.slice(1).toUpperCase() : value;
  const pick = useDropper();
  const mixed = value === MIXED;
  const swatch = value === 'currentColor' || mixed ? 'var(--st-icon-ink)' : value === 'black' ? '#000' : value;
  return (
    <div className="mvs-colorfield">
      <ColourSwatch
        value={mixed ? null : value}
        background={swatch}
        label="Pick colour"
        auto={auto ? () => onChange('currentColor', null) : undefined}
        onChange={(n, key) => n.hex && onChange(n.hex, key)}
      />
      {/* Auto (back to currentColor) sits inside the value field, so every colour row lines up. */}
      <span className={`mvs-colorvalue${auto && value !== 'currentColor' ? ' has-auto' : ''}`}>
        <input
          key={value}
          className="mvs-field mvs-field--color"
          defaultValue={shown}
          spellCheck={false}
          aria-label="Colour value"
          // Like Figma: the whole value is picked on focus, so typing replaces it.
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.currentTarget.value = shown;
              e.currentTarget.blur();
            }
          }}
          onBlur={(e) => {
            // "ff8a1f" works as well as "#ff8a1f".
            const typed = e.target.value.trim();
            const v = /^([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(typed) ? `#${typed}` : typed;
            // Not a colour (a typo): it goes back to what it was, like Figma.
            const ok = v === 'currentColor' || v === 'none' || (typeof CSS !== 'undefined' && CSS.supports('color', v));
            if (!ok) {
              e.target.value = shown;
              return;
            }
            if (v && v.toLowerCase() !== value.toLowerCase() && v !== MIXED) onChange(v, null);
          }}
        />
        {auto && value !== 'currentColor' && (
          <button type="button" className="mvs-colorvalue-auto" onClick={() => onChange('currentColor', null)}>
            Auto
          </button>
        )}
      </span>
      {pick && (
        <button type="button" className="mvs-mini mvs-dropper" aria-label="Pick a colour from the screen" onClick={() => pick((c) => onChange(c, null))}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={DROPPER_ICON} />
          </svg>
        </button>
      )}
    </div>
  );
}

/**
 * The picked artboard's size presets, like Figma's frame panel: a dropdown naming the size it matches (or Custom),
 * with the icon, app icon, logo, social and print sizes in side menus. Picking one resizes the artboard.
 */
export type ComponentTools = {
  kind: 'main' | 'instance';
  name: string;
  mainMissing: boolean;
  /** `has`: every main it stands for (a set's variants). */
  components: { key: string; name: string; where: string; desc?: string; current: boolean; has: string[] }[];
  /** What the component is for, in words (Figma's description): written on a main, read on an instance. */
  description: string;
  onDescribe: (text: string) => void;
  onGoToMain: () => void;
  onReset: () => void;
  onSwap: (key: string) => void;
  onDetach: () => void;
  onCreateInstance: () => void;
  onRestore: () => void;
  /** Its set of variants, with the one picked. */
  set: (ComponentSet & { current: string; clash: boolean }) | null;
  /** Its layers' properties, and what the picked layers can become one of. */
  props: LayerProp[];
  canBe: PropKind[];
  onAddVariant: () => void;
  onCombine?: () => void;
  onRename: (name: string) => void;
  onValue: (prop: string, value: string) => void;
  onMakeProp: (kind: PropKind) => void;
  onRenameLayerProp: (kind: PropKind, from: string, to: string | null) => void;
  onShow: (at: number[], on: boolean) => void;
  /** The components inside it, each with its own variants and properties. */
  nested: NestedTools[];
  onNestedValue: (n: NestedTools, prop: string, value: string) => void;
  onWords: (id: number, text: string) => void;
  onSwapInside: (prop: string, key: string) => void;
  /** Where to read more about it (a web address). */
  link: string;
  onLink: (v: string) => void;
  /** Its layers' properties in another order ("kind:name"). */
  onOrderProps: (keys: string[]) => void;
  /** Lights up the layers a property changes while the pointer is on its row. */
  onHover: (ids: number[] | null) => void;
  /** The components a swap property (or a slot) offers first. */
  onPrefer: (at: number[], keys: string[]) => void;
  onSwapDefault: (at: number, key: string) => void;
  /** The components inside a main, and whether instances show their properties. */
  exposed: { id: number; name: string; on: boolean }[];
  onExpose: (id: number, on: boolean) => void;
  slots: Slot[];
  canSlot: boolean;
  onMakeSlot: () => void;
  onRenameSlot: (from: string, to: string | null) => void;
  onSlotAdd: (slot: string, key: string) => void;
  onSlotReset: (slot: string) => void;
  onSlotEmpty: (slot: string) => void;
  /** What can be put back like the main's, one by one. */
  resets: MenuItem[];
  onResetOne: (kind: string) => void;
  onReturn?: () => void;
};

const ComponentMark = ({ main }: { main: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
    {main ? (
      <path d="M12 3.5l2.6 2.6L12 8.7 9.4 6.1zM17.9 9.4l2.6 2.6-2.6 2.6-2.6-2.6zM6.1 9.4L8.7 12l-2.6 2.6L3.5 12zM12 15.3l2.6 2.6-2.6 2.6-2.6-2.6z" />
    ) : (
      <path d="M12 4.5l7.5 7.5-7.5 7.5L4.5 12z" />
    )}
  </svg>
);

/** Figma's component section: a main component or an instance, with swap, go to main, reset and detach. */
function ComponentSection({ tools }: { tools: ComponentTools }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [resets, setResets] = useState<{ x: number; y: number } | null>(null);
  const items: MenuItem[] = tools.components.map((c) => ({
    label: c.name,
    title: c.desc,
    shortcut: c.where,
    checked: c.current,
    onSelect: () => tools.onSwap(c.key),
  }));
  const main = tools.kind === 'main';
  return (
    <Section title={main ? (tools.set ? 'Current variant' : 'Component') : 'Instance'}>
      {main && tools.set ? null : main ? (
        <div className="mvs-comp-head">
          <ComponentMark main />
          <TypedField label="Component name" value={tools.name} onKeep={tools.onRename} />
        </div>
      ) : (
        <Row label="Swap">
          <button
            type="button"
            className="mvs-field mvs-field--wide mvs-font-pick mvs-comp-swap"
            aria-haspopup="menu"
            aria-expanded={!!menu}
            aria-label="Swap instance"
            disabled={tools.components.length < 2}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
            }}
          >
            <ComponentMark main={false} />
            <span>{tools.name}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="m7 10 5 5 5-5" />
            </svg>
          </button>
          <ContextMenu at={menu} items={items} onClose={() => setMenu(null)} />
        </Row>
      )}
      {main && tools.set ? null : main ? (
        <>
          <DescriptionField value={tools.description} onKeep={tools.onDescribe} />
          <TypedField label="Documentation link" placeholder="Add a link" empty value={tools.link} onKeep={tools.onLink} />
        </>
      ) : (
        <>
          {tools.description && <p className="mvs-side-hint mvs-comp-desc">{tools.description}</p>}
          {webLink(tools.link) && (
            <a className="mvs-comp-link" href={webLink(tools.link)!} target="_blank" rel="noopener noreferrer">
              {tools.link}
            </a>
          )}
        </>
      )}
      <ComponentProps tools={tools} />
      <div className="mvs-side-actions mvs-side-actions--row mvs-comp-actions">
        {main && (
          <button type="button" className="mvs-side-btn" onClick={tools.onAddVariant}>
            Add variant
          </button>
        )}
        {main && (
          <button type="button" className="mvs-side-btn" aria-label="Create instance" onClick={tools.onCreateInstance}>
            Instance
          </button>
        )}
        {!main && tools.mainMissing && (
          <button type="button" className="mvs-side-btn" title="Restore main component" onClick={tools.onRestore}>
            Restore
          </button>
        )}
        {!main && !tools.mainMissing && (
          <button type="button" className="mvs-side-btn" onClick={tools.onGoToMain}>
            Go to main
          </button>
        )}
        {!main && (
          <button
            type="button"
            className="mvs-side-btn"
            aria-haspopup="menu"
            aria-expanded={!!resets}
            disabled={!tools.resets.length}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setResets(resets ? null : { x: r.left, y: r.bottom + 4 });
            }}
          >
            Reset
          </button>
        )}
        <button type="button" className="mvs-side-btn" onClick={tools.onDetach}>
          Detach
        </button>
      </div>
      <ContextMenu at={resets} items={pickRows(tools.resets, tools.onResetOne)} onClose={() => setResets(null)} />
      {tools.onReturn && (
        <div className="mvs-side-actions mvs-side-actions--row mvs-comp-actions">
          <button type="button" className="mvs-side-btn" onClick={tools.onReturn}>
            Return to instance
          </button>
        </div>
      )}
    </Section>
  );
}

/** A component's description: a small box that grows with its lines; kept when it's left (Esc puts it back). */
function DescriptionField({ value, onKeep }: { value: string; onKeep: (v: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const dropped = useRef(false);
  const shown = text ?? value;
  return (
    <textarea
      className="mvs-field mvs-field--wide mvs-text-draft mvs-comp-note"
      aria-label="Component description"
      placeholder="Add a description"
      rows={Math.min(6, Math.max(2, shown.split('\n').length))}
      value={shown}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (!dropped.current && text !== null && text.trim() !== value) onKeep(text.trim());
        dropped.current = false;
        setText(null);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') dropped.current = true;
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) e.currentTarget.blur();
      }}
    />
  );
}

/** A text field that keeps what's typed on Enter or when it's left (Esc puts it back). */
/** Only a real web address is made a link. */
const webLink = (v: string) => (/^https?:\/\/\S+$/i.test(v) ? v : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(v) ? `https://${v}` : null);

function TypedField({
  label,
  value,
  onKeep,
  placeholder,
  empty,
}: {
  label: string;
  value: string;
  onKeep: (v: string) => void;
  placeholder?: string;
  /** It can be left empty. */
  empty?: boolean;
}) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      className="mvs-field mvs-field--wide"
      aria-label={label}
      placeholder={placeholder}
      spellCheck={false}
      value={text ?? value}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text !== null && (empty || text.trim()) && text !== value) onKeep(text.trim());
        setText(null);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setText(null);
      }}
    />
  );
}

/** A variant's value, like Figma's: one of the set's from a list, or a new one typed. */
function ValueField({ label, value, values, onKeep }: { label: string; value: string; values: string[]; onKeep: (v: string) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div className="mvs-value-pick">
      <TypedField label={label} value={value} onKeep={onKeep} />
      <button
        type="button"
        aria-label={`Pick ${label}`}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        onClick={(e) => {
          const r = e.currentTarget.parentElement!.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>
      <ContextMenu
        at={menu}
        items={values.map((v) => ({ label: v, checked: v === value, onSelect: () => v !== value && onKeep(v) }))}
        onClose={() => setMenu(null)}
      />
    </div>
  );
}

/** A component set picked as one, like Figma's: its name, its properties with all their values, and its own box. */
export type SetTools = ComponentSet & {
  clash: boolean;
  /** Its box: left, top, right, bottom. */
  rect: [number, number, number, number];
  quick?: IconsGroup['quick'];
  description: string;
  onDescribe: (text: string) => void;
  onRename: (name: string) => void;
  onRect: (rect: [number, number, number, number]) => void;
  onAddVariant: () => void;
  onAddProp: () => void;
  onRenameProp: (prop: string, name: string | null) => void;
  onRenameValue: (prop: string, from: string, to: string) => void;
  onOrderProps: (props: string[]) => void;
  onOrderValues: (prop: string, values: string[]) => void;
  /** On the open canvas: nothing to line up with there. */
  loose: boolean;
  /** The even gaps between its variants (null: they aren't even that way). */
  spacing: { x: number | null; y: number | null } | null;
  onSpacing: (way: 'x' | 'y', gap: number) => void;
  onAlign: (how: Align) => void;
  onLook: (look: SetLook, key?: string) => void;
  /** Its Export section. */
  exports: ReactNode;
  angle: number;
  onTurn: (degrees: number) => void;
  /** One of Figma's pixels in its own units, for an effect's first size. */
  px: number;
  multi: { on: boolean; run: () => void };
  link: string;
  onLink: (v: string) => void;
  more: MenuItem[];
};

function SetTab({ set }: { set: SetTools }) {
  const [x, y, x2, y2] = set.rect;
  const [w, h] = [x2 - x, y2 - y];
  const effects = setEffects(set.look);
  const opacity = setOpacity(set.look);
  const fade = (v: number) => set.onLook({ ...set.look, opacity: v >= 1 ? undefined : fmt(clamp(v, 0, 1), 2) }, 'opacity');
  const box = (nx: number, ny: number, nw: number, nh: number) => set.onRect([nx, ny, nx + Math.max(1, nw), ny + Math.max(1, nh)]);
  return (
    <div className="mvs-side-body">
      <div className="mvs-side-title">
        <span>{set.name}</span>
        {set.quick ? <QuickActions tools={set.quick} /> : <span className="mvs-side-tag">Component set</span>}
      </div>
      <Section title="Position &amp; size">
        <AlignRow onAlign={set.onAlign} disabled={set.loose} />
        <Row label="Position">
          <NumberField value={x} suffix="X" onChange={(v) => box(v, y, w, h)} />
          <NumberField value={y} suffix="Y" onChange={(v) => box(x, v, w, h)} />
        </Row>
        <Row label="Size">
          <NumberField value={w} suffix="W" min={1} onChange={(v) => box(x, y, v, h)} />
          <NumberField value={h} suffix="H" min={1} onChange={(v) => box(x, y, w, v)} />
        </Row>
        {set.spacing && (
          <Row label="Spacing">
            {set.spacing.x !== null && (
              <NumberField value={set.spacing.x} suffix="↔" name="Horizontal spacing" min={0} onChange={(v) => set.onSpacing('x', Math.max(0, v))} />
            )}
            {set.spacing.y !== null && (
              <NumberField value={set.spacing.y} suffix="↕" name="Vertical spacing" min={0} onChange={(v) => set.onSpacing('y', Math.max(0, v))} />
            )}
          </Row>
        )}
        <Row label="Radius">
          <NumberField
            value={Number(set.look?.radius ?? 5)}
            suffix="R"
            name="Corner radius"
            min={0}
            onChange={(v) => set.onLook({ ...set.look, radius: String(Math.max(0, v)) }, 'radius')}
          />
        </Row>
        <Row label="Rotate">
          <NumberField value={set.angle} suffix="°" name="Rotation" onChange={set.onTurn} />
        </Row>
      </Section>
      <Section title="Component set">
        <div className="mvs-comp-head">
          <ComponentMark main />
          <TypedField label="Component set name" value={set.name} onKeep={set.onRename} />
        </div>
        <DescriptionField value={set.description} onKeep={set.onDescribe} />
        <TypedField label="Documentation link" placeholder="Add a link" empty value={set.link} onKeep={set.onLink} />
        <div className="mvs-side-actions mvs-side-actions--row mvs-comp-actions">
          <button type="button" className="mvs-side-btn" onClick={set.onAddVariant}>
            Add variant
          </button>
          <button type="button" className="mvs-side-btn" onClick={set.onAddProp}>
            Add property
          </button>
        </div>
        <div className="mvs-side-actions mvs-side-actions--row mvs-comp-actions">
          <button type="button" className="mvs-side-btn" title="Edit every variant at once (Q)" onClick={set.multi.run}>
            Multi-edit variants
          </button>
        </div>
      </Section>
      <Section title="Properties">
        <SortList
          onOrder={set.onOrderProps}
          items={set.props.map((p) => ({
            key: p.name,
            node: (
              <div className="mvs-set-prop">
                <div className="mvs-prop-row">
                  <TypedField label="Property name" value={p.name} onKeep={(v) => set.onRenameProp(p.name, v)} />
                  <MinusButton
                    label={set.props.length > 1 ? `Delete ${p.name}` : `Delete ${p.name} and the component set`}
                    onClick={() => set.onRenameProp(p.name, null)}
                  />
                </div>
                <SortList
                  onOrder={(list) => set.onOrderValues(p.name, list)}
                  items={p.values.map((v) => ({
                    key: v,
                    node: <TypedField label={`${p.name} value`} value={v} onKeep={(to) => set.onRenameValue(p.name, v, to)} />,
                  }))}
                />
              </div>
            ),
          }))}
        />
        {set.clash && <p className="mvs-side-hint">Two variants have the same values. Change one so an instance can pick it.</p>}
      </Section>
      {(['fill', 'stroke'] as const).map((k) => (
        <Section
          key={k}
          title={k === 'fill' ? 'Fill' : 'Stroke'}
          action={
            set.look?.[k] ? (
              <AddRemove
                kind="remove"
                label={`Remove set ${k}`}
                onClick={() => set.onLook({ ...set.look, [k]: undefined, ...(k === 'stroke' ? { width: undefined } : {}) })}
              />
            ) : (
              <AddRemove kind="add" label={`Add set ${k}`} onClick={() => set.onLook({ ...set.look, [k]: '#ffffff' })} />
            )
          }
        >
          {set.look?.[k] && <ColorField value={set.look[k]} auto={false} bare onChange={(v) => set.onLook({ ...set.look, [k]: v })} />}
          {k === 'stroke' && set.look?.stroke && (
            <Row label="Weight">
              <NumberField
                value={Number(set.look.width ?? 1)}
                suffix="W"
                name="Stroke weight"
                min={0}
                step={0.5}
                onChange={(v) => set.onLook({ ...set.look, width: String(Math.max(0, v)) }, 'width')}
              />
            </Row>
          )}
        </Section>
      ))}
      <AppliedEffects
        tools={{
          run: (action, o = {}) => {
            const put = (next: LiveEffect[], key?: string) => set.onLook({ ...set.look, effects: effectsText(next) }, key);
            if (action === 'live-soft')
              put([...effects, { kind: 'soft', dx: o.x ?? 0, dy: o.y ?? 4, r: o.amount ?? 2, color: o.color ?? '#000000', opacity: 0.25 }]);
            else if (action === 'live-remove') put(effects.filter((_, i) => i !== o.count));
            else if (action === 'live-set' && o.effect)
              put(
                effects.map((e, i) => (i === o.count ? o.effect! : e)),
                'effects',
              );
          },
        }}
        applied={effects}
        title="Effects"
        px={set.px}
        only={SET_EFFECTS}
        all
      />
      <Section title="Appearance">
        <Row label="Opacity">
          <NumberField value={opacity} min={0} max={1} step={0.05} name="Opacity" onChange={fade} />
          <input
            type="range"
            className="mvs-range"
            min={0}
            max={1}
            step={0.05}
            value={opacity}
            aria-label="Opacity"
            onChange={(e) => fade(Number(e.target.value))}
          />
        </Row>
      </Section>
      {set.exports}
    </div>
  );
}

const PROP_LABEL: Record<PropKind, string> = { show: 'Show / hide', text: 'Text', swap: 'Swap' };
const ON_OFF = [/^(true|on|yes)$/i, /^(false|off|no)$/i];

function MinusButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="mvs-icon-btn" aria-label={label} onClick={onClick}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <path d="M6 12h12" />
      </svg>
    </button>
  );
}

type NestedTools = Nested & { set: ComponentSet | null };

/** An instance's variant properties: a list to pick from, or a switch for On / Off. */
function VariantRows({ set, current, onValue }: { set: ComponentSet; current: string; onValue: (prop: string, value: string) => void }) {
  const own = set.variants.find((v) => v.key === current)?.values ?? {};
  return set.props.map((p) => {
    const [on, off] = ON_OFF.map((re) => p.values.find((v) => re.test(v)));
    return (
      <Row key={p.name} label={p.name}>
        {p.values.length === 2 && on && off ? (
          <Segmented value={own[p.name] ?? ''} options={[on, off]} labels={[on, off]} onChange={(v) => onValue(p.name, v)} />
        ) : (
          <PickMenu label={p.name} value={own[p.name] ?? ''} items={p.values.map((v) => ({ value: v, label: v }))} onPick={(v) => onValue(p.name, v)} />
        )}
      </Row>
    );
  });
}

/** The preferred components first, then a line, then the rest. */
function preferred(list: ComponentTools['components'], keys: string[] | undefined): PickItem<string>[] {
  const item = (c: ComponentTools['components'][number]) => ({ value: c.key, label: c.name });
  const first = (keys ?? []).flatMap((k) => list.find((c) => c.has.includes(k)) ?? []);
  return first.length ? [...first.map(item), { sep: true }, ...list.filter((c) => !first.includes(c)).map(item)] : list.map(item);
}

/** Which components a swap property or a slot offers first: ticked in a menu. */
function PreferRow({ tools, at, keys }: { tools: ComponentTools; at: number[]; keys: string[] }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const list = tools.components.filter((c) => !c.current);
  if (!list.length) return null;
  const on = list.filter((c) => c.has.some((k) => keys.includes(k)));
  return (
    <Row label="Preferred">
      <button
        type="button"
        className="mvs-field mvs-field--wide mvs-font-pick"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label="Preferred components"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        <span>{on.length ? on.map((c) => c.name).join(', ') : 'Any'}</span>
      </button>
      <ContextMenu
        at={menu}
        items={list.map((c) => ({
          label: c.name,
          checked: on.includes(c),
          onSelect: () => tools.onPrefer(at, on.includes(c) ? on.filter((x) => x !== c).map((x) => x.key) : [...on.map((x) => x.key), c.key]),
        }))}
        onClose={() => setMenu(null)}
      />
    </Row>
  );
}

/** An instance's slot, like Figma's: put a component in it, empty it, or have the main's layers back. */
function SlotRow({ slot, tools }: { slot: Slot; tools: ComponentTools }) {
  const [menu, setMenu] = useState<{ x: number; y: number; more: boolean } | null>(null);
  const open = (more: boolean) => (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(menu ? null : { x: r.left, y: r.bottom + 4, more });
  };
  const adds = preferred(
    tools.components.filter((c) => !c.current),
    slot.prefer,
  ).map((it): MenuItem => ('sep' in it ? { kind: 'separator' } : { label: it.label, onSelect: () => tools.onSlotAdd(slot.name, it.value) }));
  return (
    <Row label={slot.name}>
      <button type="button" className="mvs-side-btn mvs-slot-add" aria-haspopup="menu" disabled={!adds.length} onClick={open(false)}>
        Add component
      </button>
      <button type="button" className="mvs-icon-btn" aria-label={`${slot.name} actions`} aria-haspopup="menu" onClick={open(true)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <path d="M6 12h.01M12 12h.01M18 12h.01" />
        </svg>
      </button>
      <ContextMenu
        at={menu}
        items={
          menu?.more
            ? [
                { label: 'Reset slot', disabled: !slot.own, onSelect: () => tools.onSlotReset(slot.name) },
                { label: 'Delete contents', disabled: slot.empty, onSelect: () => tools.onSlotEmpty(slot.name) },
              ]
            : adds
        }
        onClose={() => setMenu(null)}
      />
    </Row>
  );
}

/** Figma's component properties: named and set up on a main component, picked on an instance. */
function ComponentProps({ tools }: { tools: ComponentTools }) {
  const { set, props } = tools;
  const own = set?.variants.find((v) => v.key === set.current)?.values ?? {};
  if (tools.kind === 'instance') {
    const layerRows = (list: LayerProp[]) =>
      list.map((p) => (
        <div key={`${p.kind}:${p.name}`} onPointerEnter={() => tools.onHover(p.at)} onPointerLeave={() => tools.onHover(null)}>
          <Row label={p.name}>
            {p.kind === 'show' ? (
              <Segmented value={p.on ? 'on' : 'off'} options={['on', 'off']} labels={['On', 'Off']} onChange={(v) => tools.onShow(p.at, v === 'on')} />
            ) : p.kind === 'text' ? (
              <TypedField label={p.name} value={p.text ?? ''} onKeep={(v) => tools.onWords(p.at[0], v)} />
            ) : (
              <PickMenu
                label={p.name}
                value={tools.components.find((c) => c.has.includes(p.component ?? ''))?.key ?? ''}
                items={preferred(
                  tools.components.filter((c) => !c.current),
                  p.prefer,
                )}
                onPick={(key) => tools.onSwapInside(p.name, key)}
              />
            )}
          </Row>
        </div>
      ));
    return (
      <>
        {set && <VariantRows set={set} current={set.current} onValue={tools.onValue} />}
        {layerRows(props)}
        {tools.slots.map((x) => (
          <div key={x.id} onPointerEnter={() => tools.onHover([x.id])} onPointerLeave={() => tools.onHover(null)}>
            <SlotRow slot={x} tools={tools} />
          </div>
        ))}
        {tools.nested
          .filter((n) => n.set || n.props.length)
          .map((n) => (
            <div key={n.index} className="mvs-comp-nested">
              <p>
                <ComponentMark main={false} />
                {n.set?.name ?? n.name}
              </p>
              {n.set && <VariantRows set={n.set} current={n.key} onValue={(prop, v) => tools.onNestedValue(n, prop, v)} />}
              {layerRows(n.props)}
            </div>
          ))}
        {tools.canBe.includes('swap') && (
          <div className="mvs-side-actions mvs-side-actions--row mvs-comp-actions">
            <button type="button" className="mvs-side-btn" onClick={() => tools.onMakeProp('swap')}>
              Swap property
            </button>
          </div>
        )}
      </>
    );
  }
  return (
    <>
      {set?.props.map((p) => (
        // (The property's name and the set's belong to the set: they're changed with the set picked, like Figma's.)
        <Row key={p.name} label={p.name}>
          <ValueField label={`${p.name} value`} value={own[p.name] ?? ''} values={p.values} onKeep={(v) => tools.onValue(p.name, v)} />
        </Row>
      ))}
      {set?.clash && <p className="mvs-side-hint">Two variants have the same values. Change one so an instance can pick it.</p>}
      <SortList
        onOrder={tools.onOrderProps}
        items={props.map((p) => ({
          key: `${p.kind}:${p.name}`,
          node: (
            <div onPointerEnter={() => tools.onHover(p.at)} onPointerLeave={() => tools.onHover(null)}>
              <div className="mvs-prop-row">
                <TypedField label="Property name" value={p.name} onKeep={(v) => tools.onRenameLayerProp(p.kind, p.name, v)} />
                <span className="mvs-prop-kind">{PROP_LABEL[p.kind]}</span>
                <MinusButton label={`Remove ${p.name}`} onClick={() => tools.onRenameLayerProp(p.kind, p.name, null)} />
              </div>
              {/* What a new instance starts with. */}
              <div className="mvs-prop-default">
                <Row label="Default">
                  {p.kind === 'show' ? (
                    <Segmented value={p.on ? 'on' : 'off'} options={['on', 'off']} labels={['On', 'Off']} onChange={(v) => tools.onShow(p.at, v === 'on')} />
                  ) : p.kind === 'text' ? (
                    <TypedField label={`${p.name} default`} value={p.text ?? ''} onKeep={(v) => tools.onWords(p.at[0], v)} />
                  ) : (
                    <PickMenu
                      label={`${p.name} default`}
                      value={tools.components.find((c) => c.has.includes(p.component ?? ''))?.key ?? ''}
                      items={preferred(
                        tools.components.filter((c) => !c.current),
                        p.prefer,
                      )}
                      onPick={(key) => tools.onSwapDefault(p.at[0], key)}
                    />
                  )}
                </Row>
                {p.kind === 'swap' && <PreferRow tools={tools} at={p.at} keys={p.prefer ?? []} />}
              </div>
            </div>
          ),
        }))}
      />
      {tools.slots.map((x) => (
        <div key={x.id} onPointerEnter={() => tools.onHover([x.id])} onPointerLeave={() => tools.onHover(null)}>
          <div className="mvs-prop-row">
            <TypedField label="Slot name" value={x.name} onKeep={(v) => tools.onRenameSlot(x.name, v)} />
            <span className="mvs-prop-kind">Slot</span>
            <MinusButton label={`Remove ${x.name}`} onClick={() => tools.onRenameSlot(x.name, null)} />
          </div>
          <div className="mvs-prop-default">
            <PreferRow tools={tools} at={[x.id]} keys={x.prefer} />
          </div>
        </div>
      ))}
      {tools.exposed.length > 0 && (
        <div className="mvs-comp-nested">
          <p>Nested instances</p>
          {tools.exposed.map((n) => (
            <Row key={n.id} label={n.name}>
              <Segmented
                value={n.on ? 'show' : 'hide'}
                options={['show', 'hide']}
                labels={['Show', 'Hide']}
                onChange={(v) => tools.onExpose(n.id, v === 'show')}
              />
            </Row>
          ))}
        </div>
      )}
      {tools.onCombine && (
        <div className="mvs-side-actions mvs-side-actions--row mvs-comp-actions">
          <button type="button" className="mvs-side-btn" onClick={tools.onCombine}>
            Combine as variants
          </button>
        </div>
      )}
      {(tools.canBe.length > 0 || tools.canSlot) && (
        <Row label="Property">
          <div className="mvs-side-actions mvs-side-actions--row mvs-prop-adds">
            {tools.canBe.map((k) => (
              <button key={k} type="button" className="mvs-side-btn" title={PROP_HELP[k]} onClick={() => tools.onMakeProp(k)}>
                {{ show: 'Show / hide', text: 'Text', swap: 'Swap' }[k]}
              </button>
            ))}
            {tools.canSlot && (
              <button type="button" className="mvs-side-btn" title="Instances can put their own layers here" onClick={tools.onMakeSlot}>
                Slot
              </button>
            )}
          </div>
        </Row>
      )}
    </>
  );
}

/** What each kind of property lets an instance do. */
const PROP_HELP: Record<PropKind, string> = {
  show: 'Instances can show or hide this layer',
  text: 'Instances can change these words',
  swap: 'Instances can swap this component',
};

const BRUSH_NAMES: Record<string, string> = {
  ink: 'Ink',
  taper: 'Taper',
  marker: 'Marker',
  dry: 'Dry brush',
  chalk: 'Chalk',
  dots: 'Dots',
  splatter: 'Splatter',
  stars: 'Stars',
  confetti: 'Confetti',
  grass: 'Grass',
};

/** The file's own stroke brushes, made from layers. */
export type BrushTools = { list: OwnBrush[]; onRename: (id: string, name: string) => void; onRemove: (id: string) => void };

/** The stroke's style, like Figma's Basic, Dynamic and Brush, with each one's settings. Null: mixed or basic. */
function StrokeStyleRows({
  style,
  onChange,
  brushes,
}: {
  style: StrokeStyle | null;
  onChange: (s: StrokeStyle | null, key?: string | null) => void;
  brushes?: BrushTools;
}) {
  const own = style && style.kind !== 'dynamic' && style.brush === 'own' ? style.art : undefined;
  const mine = own ? brushes?.list.find((b) => b.art === own) : undefined;
  const kind = !style ? 'basic' : style.kind === 'dynamic' ? 'dynamic' : 'brush';
  const field = (label: string, value: number, put: (v: number) => StrokeStyle) => (
    <Row label={label}>
      <NumberField value={value} suffix="%" min={0} max={100} step={5} onChange={(v) => onChange(put(Math.round(clamp(v, 0, 100))), `brush:${label}`)} />
      <input
        type="range"
        className="mvs-range"
        min={0}
        max={100}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(put(Number(e.target.value)), `brush:${label}`)}
      />
    </Row>
  );
  return (
    <>
      <Row label="Style">
        <Segmented
          value={kind}
          options={['basic', 'dynamic', 'brush']}
          labels={['Basic', 'Dynamic', 'Brush']}
          onChange={(v) => v !== kind && onChange(v === 'basic' ? null : v === 'dynamic' ? DEFAULT_DYNAMIC : brushStyle('ink'))}
        />
      </Row>
      {style?.kind === 'dynamic' && (
        <>
          {field('Frequency', style.frequency, (v) => ({ ...style, frequency: v }))}
          {field('Wiggle', style.wiggle, (v) => ({ ...style, wiggle: v }))}
          {field('Smoothen', style.smooth, (v) => ({ ...style, smooth: v }))}
        </>
      )}
      {(style?.kind === 'stretch' || style?.kind === 'scatter') && (
        <Row label="Brush">
          <PickMenu<string>
            label="Brush"
            value={own ? (mine?.id ?? 'own') : style.brush}
            items={[
              ...[...STRETCH_BRUSHES, ...SCATTER_BRUSHES].map((b) => ({ value: b as string, label: BRUSH_NAMES[b] })),
              ...(brushes?.list ?? []).map((b) => ({ value: b.id, label: b.lib ? `${b.name} (${b.lib.name})` : b.name })),
              // (Its brush was deleted, or came with a pasted layer: the stroke keeps it.)
              ...(own && !mine ? [{ value: 'own', label: 'Own brush' }] : []),
            ]}
            onPick={(b) => {
              const made = brushes?.list.find((x) => x.id === b);
              if (b !== 'own') onChange(made ? ownBrushStyle(made.kind, made.art) : brushStyle(b));
            }}
          />
        </Row>
      )}
      {mine && !mine.lib && brushes && (
        <Row label="Name">
          <input
            key={mine.id}
            className="mvs-field mvs-field--wide"
            aria-label="Brush name"
            defaultValue={mine.name}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') e.currentTarget.value = mine.name;
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
            onBlur={(e) => {
              const to = e.target.value.trim();
              if (to && to !== mine.name) brushes.onRename(mine.id, to);
            }}
          />
          <AddRemove kind="remove" label="Delete brush" onClick={() => brushes.onRemove(mine.id)} />
        </Row>
      )}
      {style?.kind === 'stretch' && (
        <Row label="Direction">
          <Segmented
            value={style.flip ? 'back' : 'forward'}
            options={['forward', 'back']}
            labels={['Forward', 'Backward']}
            onChange={(v) => onChange({ ...style, flip: v === 'back' })}
          />
        </Row>
      )}
      {style?.kind === 'scatter' && (
        <>
          {field('Gap', style.gap, (v) => ({ ...style, gap: v }))}
          {field('Wiggle', style.wiggle, (v) => ({ ...style, wiggle: v }))}
          {field('Size jitter', style.size, (v) => ({ ...style, size: v }))}
          {field('Angle jitter', style.angle, (v) => ({ ...style, angle: v }))}
        </>
      )}
    </>
  );
}

/** A dash pattern typed whole, like Figma's: "4, 2, 1, 2". Empty: a solid line. */
function DashField({ value, onDash }: { value: string; onDash: (v: string | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const shown = value === 'none' || value === '0' || value === MIXED ? '' : value.split(/[\s,]+/).join(', ');
  const keep = () => {
    if (text !== null && text !== shown) {
      const next = dashPattern(text);
      if (next || !text.trim()) onDash(next);
    }
    setText(null);
  };
  return (
    <input
      className="mvs-field mvs-field--wide"
      aria-label="Dash pattern"
      placeholder={value === MIXED ? 'Mixed' : '4, 2, 1, 2'}
      spellCheck={false}
      value={text ?? shown}
      onChange={(e) => setText(e.target.value)}
      onBlur={keep}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setText(null);
      }}
    />
  );
}

function RatioIcon({ on }: { on: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      {on ? (
        <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
      ) : (
        <path d="M13 6.3l.7-.7a4 4 0 0 1 5.7 5.7l-1.7 1.7M11 17.7l-.7.7a4 4 0 0 1-5.7-5.7l1.7-1.7M9 4v2M4 9h2M15 20v-2M20 15h-2" />
      )}
    </svg>
  );
}

/** Figma's Start point and End point of a line: each its own, and a button that swaps them. */
function LineEndsRow({ doc, ids, apply }: { doc: SvgDoc; ids: number[]; apply: Props['apply'] }) {
  const all = ids.map((id) => endsOf(doc.nodes[id])).filter((e) => e !== null);
  if (!all.length) return null;
  const one = (k: 'start' | 'end') => (all.every((e) => e[k] === all[0][k]) ? all[0][k] : ('mixed' as LineEnd));
  const pick = (k: 'start' | 'end') => (
    <PickMenu
      label={k === 'start' ? 'Start point' : 'End point'}
      value={one(k)}
      items={LINE_ENDS}
      onPick={(v) => apply((src) => setLineEnds(src, ids, { [k]: v }))}
    />
  );
  return (
    <>
      <Row label="Start">{pick('start')}</Row>
      <Row label="End">
        {pick('end')}
        <button
          type="button"
          className="mvs-icon-btn mvs-edge-btn"
          aria-label="Swap start and end"
          onClick={() =>
            apply((src) =>
              ids.reduce((s, id) => {
                const e = endsOf(parseSvg(s).nodes[id]);
                return e ? setLineEnds(s, [id], { start: e.end, end: e.start }) : s;
              }, src),
            )
          }
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 9h15l-3.5-3.5M20 15H5l3.5 3.5" />
          </svg>
        </button>
      </Row>
    </>
  );
}

/** A line with two ends (not a closed shape): arrowheads can go on it. */
function isOpenLine(n: SvgNode | undefined): boolean {
  if (!n) return false;
  if (n.tag === 'line' || n.tag === 'polyline') return true;
  return endsOf(n) !== null;
}

const VARIANT_SIZES = [16, 20, 24, 32, 48, 64];

/** Variants, like a Figma variant set for icons: the sizes this icon comes in, and a + to add another size. */
function VariantsSection({ items, onAdd, onOpen }: NonNullable<Props['variants']>) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const have = new Set(items.map((v) => v.size));
  const sizes: MenuItem[] = VARIANT_SIZES.map((n) => ({ label: `${n} × ${n}`, disabled: have.has(n), onSelect: () => onAdd(n) }));
  return (
    <Section
      title="Variants"
      action={
        <button
          type="button"
          className="mvs-icon-btn mvs-edge-btn"
          aria-label="Add size variant"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu(menu ? null : { x: r.right - 160, y: r.bottom + 4 });
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      }
    >
      {items.length > 1 ? (
        <Row label="Size">
          <Segmented
            value={String(items.find((v) => v.active)?.size ?? '')}
            options={items.map((v) => String(v.size))}
            labels={items.map((v) => String(v.size))}
            onChange={(v) => {
              const hit = items.find((x) => String(x.size) === v);
              if (hit) onOpen(hit.id);
            }}
          />
        </Row>
      ) : null}
      <ContextMenu at={menu} items={sizes} onClose={() => setMenu(null)} />
    </Section>
  );
}

const MASKS = [
  { value: 'none', label: 'None' },
  { value: 'ios', label: 'iOS' },
  { value: 'macos', label: 'macOS' },
  { value: 'android', label: 'Android' },
  { value: 'circle', label: 'Circle' },
];

/** The kinds of mask, named as in Figma. */
const MASK_KINDS: { value: MaskKind; label: string }[] = [
  { value: 'alpha', label: 'Alpha' },
  { value: 'clip', label: 'Vector' },
  { value: 'mask', label: 'Luminance' },
];
/** The mask on the picked mask group or mask layer, like Figma's Mask section: its kind, an eye, and a − that takes it off. */
function MaskSection({
  kind,
  off,
  onKind,
  onOff,
  onRemove,
}: {
  kind: MaskKind | null;
  off: boolean;
  onKind: (k: MaskKind) => void;
  onOff: (off: boolean) => void;
  onRemove: () => void;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <Section title="Mask">
      <div className="mvs-fx-list">
        <div className={`mvs-fx-row${off ? ' is-off' : ''}`}>
          <button
            type="button"
            className={`mvs-fx-field${menu ? ' is-open' : ''}`}
            aria-haspopup="menu"
            aria-expanded={!!menu}
            aria-label="Mask type"
            disabled={!kind}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
            }}
          >
            <FxIcon name="mask" />
            <span>{MASK_KINDS.find((m) => m.value === kind)?.label ?? 'Imported clip'}</span>
          </button>
          {kind && (
            <button type="button" className="mvs-icon-btn" aria-label={off ? 'Turn mask on' : 'Turn mask off'} aria-pressed={!off} onClick={() => onOff(!off)}>
              <Eye off={off} />
            </button>
          )}
          <button type="button" className="mvs-icon-btn" aria-label="Remove mask" onClick={onRemove}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M6 12h12" />
            </svg>
          </button>
        </div>
      </div>
      <ContextMenu
        at={menu}
        items={MASK_KINDS.map((m) => ({ label: m.label, checked: m.value === kind, onSelect: () => onKind(m.value) }))}
        onClose={() => setMenu(null)}
      />
    </Section>
  );
}

/** The app icon mask preview (editor only), in our menu style. */
function MaskMenu({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const items: MenuItem[] = MASKS.map((m) => ({ label: m.label, checked: m.value === value, onSelect: () => onPick(m.value) }));
  return (
    <Row label="Mask">
      <button
        type="button"
        className="mvs-field mvs-field--wide mvs-font-pick"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label="App icon mask"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        <span>{MASKS.find((m) => m.value === value)?.label ?? 'None'}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>
      <ContextMenu at={menu} items={items} onClose={() => setMenu(null)} />
    </Row>
  );
}

function ArtboardSizeMenu({ w, h, onPick, onSwap }: { w: number; h: number; onPick: (w: number, h: number) => void; onSwap: () => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // Several presets share a size (Icon 32, Favicon 32): the one picked is the one named, like Figma.
  const [chosen, setChosen] = useState<string | null>(null);
  const all = ARTBOARD_GROUPS.flatMap((g) => g.presets);
  const match = all.find((p) => p.name === chosen && p.w === w && p.h === h) ?? all.find((p) => p.w === w && p.h === h);
  const items: MenuItem[] = ARTBOARD_GROUPS.map((g) => ({
    label: g.title,
    onSelect: () => {},
    items: g.presets.map((p) => ({
      label: p.name,
      shortcut: `${p.w}×${p.h}`,
      checked: p === match,
      onSelect: () => {
        setChosen(p.name);
        onPick(p.w, p.h);
      },
    })),
  }));
  return (
    <Row label="Preset">
      <button
        type="button"
        className="mvs-field mvs-field--wide mvs-font-pick"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label="Artboard size preset"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        <span>{match?.name ?? 'Custom'}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>
      {/* Portrait / landscape, like Figma's: swaps the width and height. */}
      <div className="mvs-seg mvs-orient" role="radiogroup" aria-label="Orientation">
        {(['portrait', 'landscape'] as const).map((o) => {
          const on = o === 'portrait' ? h > w : w > h;
          return (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={o === 'portrait' ? 'Portrait' : 'Landscape'}
              className={on ? 'is-on' : ''}
              disabled={w === h}
              onClick={() => !on && onSwap()}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                {o === 'portrait' ? <rect x="7" y="4" width="10" height="16" rx="2" /> : <rect x="4" y="7" width="16" height="10" rx="2" />}
              </svg>
            </button>
          );
        })}
      </div>
      <ContextMenu at={menu} items={items} onClose={() => setMenu(null)} />
    </Row>
  );
}

/** A text's font, style, size, line height and letter spacing, like Figma's Typography rows (a text's, or a text style's). */
export function TypeRows({
  t,
  mixed,
  used,
  put,
  onError,
  slot = (_prop, _label, field) => field,
  onWeights,
}: {
  t: LogoText;
  mixed: (k: RunKey) => boolean;
  used: string[];
  put: (patch: Partial<LogoText>) => void;
  onError: (message: string) => void;
  /** Lets a setting follow a variable. */
  slot?: (prop: TextProp, label: string, field: ReactNode) => ReactNode;
  /** The family's weights, for Type settings' Variable tab. */
  onWeights?: (list: FamilyWeights) => void;
}) {
  const [fonts, setFonts] = useState<LogoFont[]>(LOGO_FONTS);
  const [picker, setPicker] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const [styleMenu, setStyleMenu] = useState<{ x: number; y: number } | null>(null);
  const [webMeta, setWebMeta] = useState<WebFont | null>(null);
  const upload = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => void listFonts().then((list) => live && setFonts(list));
    read();
    window.addEventListener(FONTS_CAME, read); // (one added on another computer)
    return () => {
      live = false;
      window.removeEventListener(FONTS_CAME, read);
    };
  }, []);
  const current = fonts.find((f) => f.id === t.font);
  // A web font: its family's weights and styles (asked for by id once; the picker has usually seen it already).
  const web = parseWebFont(t.font);
  const meta = web ? (knownFont(web.id) ?? (webMeta?.id === web.id ? webMeta : null)) : null;
  useEffect(() => {
    if (!web || knownFont(web.id)) return;
    let live = true;
    void fontsByIds([web.id]).then(([f]) => live && f && setWebMeta(f));
    return () => {
      live = false;
    };
  }, [web?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- only the family matters
  // The family and its styles, like Figma's font field and the weight dropdown under it.
  const local = localFamilies().find((g) => g.fonts.some((f) => f.id === t.font));
  const family = web ? (meta?.family ?? familyGuess(web.id)) : (local?.family ?? current?.label ?? 'Font not in this browser');
  const styles: { label: string; id: string }[] = web
    ? (meta ?? { weights: [web.weight], styles: [web.style], subset: web.subset, id: web.id }).weights.flatMap((w) =>
        (meta?.styles ?? [web.style]).map((st) => ({ label: styleName(w, st), id: webFontId(meta ?? { id: web.id, subset: web.subset }, w, st) })),
      )
    : local
      ? local.fonts.map((f) => ({ label: f.label.slice(local.family.length).trim() || 'Regular', id: f.id }))
      : [{ label: 'Regular', id: t.font }];
  const styleLabel = styles.find((x) => x.id === t.font)?.label ?? (web ? styleName(web.weight, web.style) : 'Regular');
  const styleItems: MenuItem[] = styles.map((x) => ({ label: x.label, checked: x.id === t.font, onSelect: () => put({ font: x.id }) }));
  const removable = current?.own ? current : null;
  const weightKey = styles.map((x) => x.id).join();
  useEffect(() => {
    if (!onWeights) return;
    const lean = / ?Italic$/.test(styleLabel);
    const list = styles.filter((x) => / ?Italic$/.test(x.label) === lean).map((x) => ({ id: x.id, weight: readStyle(x.label).weight ?? 400 }));
    onWeights(list);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the styles are the key
  }, [weightKey, styleLabel, onWeights]);
  return (
    <>
      <Row label="Font">
        <button
          type="button"
          className={`mvs-field mvs-field--wide mvs-font-pick${picker ? ' is-open' : ''}`}
          aria-haspopup="dialog"
          aria-expanded={!!picker}
          onClick={(e) => {
            if (picker) return setPicker(null);
            // Beside the panel, like Figma's font card.
            const row = e.currentTarget.getBoundingClientRect();
            const box = (e.currentTarget.closest('aside') ?? e.currentTarget).getBoundingClientRect();
            const top = Math.max(8, Math.min(row.top - 8, window.innerHeight - 560));
            setPicker(box.left > window.innerWidth / 2 ? { top, right: window.innerWidth - box.left + 8 } : { top, left: box.right + 8 });
          }}
        >
          <span>{mixed('font') ? MIXED : family}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="m7 10 5 5 5-5" />
          </svg>
        </button>
        <input
          ref={upload}
          type="file"
          accept=".otf,.ttf,.woff"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            void addFontFile(file)
              .then((f) => {
                setFonts((list) => [...list, f]);
                put({ font: f.id });
              })
              .catch((err: Error) => onError(err.message));
          }}
        />
        {picker && (
          <FontPicker
            at={picker}
            current={t.font}
            currentFamily={family}
            own={fonts.filter((f) => f.own)}
            used={used}
            onPick={(id) => put({ font: id })}
            onAddOwn={() => upload.current?.click()}
            onClose={() => setPicker(null)}
          />
        )}
      </Row>
      <Row label="Style">
        <button
          type="button"
          className="mvs-field mvs-font-pick mvs-type-style"
          aria-haspopup="menu"
          aria-expanded={!!styleMenu}
          aria-label="Font style"
          disabled={styles.length < 2 && !removable}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setStyleMenu(styleMenu ? null : { x: r.left, y: r.bottom + 4 });
          }}
        >
          <span>{mixed('font') ? MIXED : styleLabel}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="m7 10 5 5 5-5" />
          </svg>
        </button>
        <ContextMenu
          at={styleMenu}
          items={[
            ...styleItems,
            ...(removable
              ? [
                  { kind: 'separator' as const },
                  {
                    label: `Remove ${removable.label}`,
                    onSelect: () =>
                      void removeFont(removable.id).then(() => {
                        setFonts((list) => list.filter((f) => f.id !== removable.id));
                        put({ font: LOGO_FONTS[1].id });
                      }),
                  },
                ]
              : []),
          ]}
          onClose={() => setStyleMenu(null)}
        />
        {slot(
          'font-size',
          'font size',
          <NumberField
            value={t.size}
            mixed={mixed('size')}
            min={1}
            max={2000}
            step={1}
            presets={SIZES}
            onChange={(v) => put({ size: Math.max(1, round2(v)) })}
          />,
        )}
      </Row>
      <Row label="Spacing">
        {slot('line-height', 'line height', <LineHeight t={t} onChange={put} />)}
        {slot(
          'letter-spacing',
          'letter spacing',
          <NumberField
            value={t.spacing}
            mixed={mixed('spacing')}
            suffix="%"
            min={-100}
            max={1000}
            step={1}
            read={(raw) => (/px\s*$/i.test(raw) ? (parseFloat(raw) / t.size) * 100 : null)}
            onChange={(v) => put({ spacing: round2(v) })}
          />,
        )}
      </Row>
    </>
  );
}

/** Figma's size menu. */
const SIZES = [10, 11, 12, 13, 14, 15, 16, 20, 24, 32, 36, 40, 48, 64, 96, 128];

const TypeGlyph = ({ children }: { children: ReactNode }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);
const VALIGN_GLYPHS: Record<TextVAlign, ReactNode> = {
  top: <path d="M4 4.5h16M12 20V9M8.5 12.5 12 9l3.5 3.5" />,
  middle: <path d="M4 12h16M12 3v5.5M12 21v-5.5M9.5 6 12 8.5 14.5 6M9.5 18l2.5-2.5 2.5 2.5" />,
  bottom: <path d="M4 19.5h16M12 4v11M8.5 11.5 12 15l3.5-3.5" />,
};

/**
 * Typography, like Figma's: the font, style, size, line height and letter spacing, or the text style in their place,
 * the alignments, and Type settings for everything else. The words are typed on the canvas (double-click the text) or
 * here.
 */
function TextSection({
  t: text,
  range,
  onChange,
  onOutline,
  onCircle,
  onError,
  used,
  box,
  styles,
  variables,
}: {
  t: LogoText;
  range: LogoTools['textRange'];
  onChange: (patch: Partial<LogoText>) => void;
  onOutline: () => void;
  onCircle: () => void;
  onError: (message: string) => void;
  /** Font ids the file's texts use. */
  used: string[];
  /** The text box's size now (Auto height and Fixed size start from it). */
  box: { width: number; height: number };
  styles?: StyleTools;
  /** What each setting follows, and hooking one up. */
  variables?: { tools: VarTools; bound: (prop: string) => string | null; onBind: (prop: string, id: string | null) => void };
}) {
  // While typing, the panel shows (and changes) the letters picked; what differs between them reads Mixed, like Figma.
  const { style: own, mixed: differs } = lettersStyle(text, range?.from ?? 0, range?.to ?? text.text.length);
  const t: LogoText = { ...text, ...own, ...range?.next };
  const mixed = (k: RunKey) => differs.has(k) && range?.next?.[k] === undefined;
  const [settings, setSettings] = useState<PopAt | null>(null);
  const [weights, setWeights] = useState<FamilyWeights>([]);
  const [draft, setDraft] = useState(t.text);
  const [seen, setSeen] = useState(t.text);
  // Typed on the canvas (or undone): show the new words, unless this box is the one being typed in.
  if (t.text !== seen) {
    setSeen(t.text);
    if (typeof document === 'undefined' || !document.activeElement?.classList.contains('mvs-text-draft')) setDraft(t.text);
  }
  const put = onChange;
  const slot = (prop: TextProp, label: string, field: ReactNode) =>
    variables ? (
      <VarSlot
        tools={variables.tools}
        scope={TEXT_PROPS[prop]}
        value={
          {
            'text-content': t.text,
            'font-size': t.size,
            'line-height': round2((t.size * t.leading) / 100),
            'letter-spacing': round2((t.size * t.spacing) / 100),
          }[prop as 'font-size']
        }
        bound={variables.bound(prop)}
        label={`Apply variable to ${label}`}
        onBind={(id) => variables.onBind(prop, id)}
        onDetach={() => variables.onBind(prop, null)}
      >
        {field}
      </VarSlot>
    ) : (
      field
    );
  const linked = styles?.texts.find((s) => s.id === styles.textStyle);
  const fontLinks = variables ? (['font-family', 'font-style', 'font-weight'] as const).filter((p) => variables.bound(p)) : [];
  return (
    <Section
      title="Typography"
      action={
        <span className="mvs-side-acts">
          {variables && !linked && <FontVarButton variables={variables} />}
          {styles && <StylesButton kind="text" tools={styles} />}
        </span>
      }
    >
      {linked && styles ? (
        <LinkedStyle kind="text" style={linked} tools={styles} />
      ) : (
        <TypeRows t={t} mixed={mixed} used={used} put={put} onError={onError} slot={slot} onWeights={setWeights} />
      )}
      {!linked &&
        fontLinks.map((prop) => (
          <Row key={prop} label={{ 'font-family': 'Family', 'font-style': 'Style', 'font-weight': 'Weight' }[prop]}>
            {slot(prop, prop, null)}
          </Row>
        ))}
      <div className="mvs-type-align">
        <Choices
          label="Text align"
          value={t.align}
          items={(['left', 'center', 'right'] as const).map((a) => ({ v: a, label: `Align ${a}`, show: <TypeGlyph>{ALIGN_GLYPHS[a]}</TypeGlyph> }))}
          onPick={(v) => put({ align: v as TextAlign })}
        />
        {/* Up and down only shows in a fixed-size box, so picking one gives the text its box, like Figma. */}
        <Choices
          label="Vertical align"
          value={t.valign ?? 'top'}
          items={(['top', 'middle', 'bottom'] as const).map((a) => ({
            v: a,
            label: `Align ${a}`,
            show: <TypeGlyph>{VALIGN_GLYPHS[a]}</TypeGlyph>,
            off: !!t.onPath,
          }))}
          onPick={(v) => put({ valign: v as TextVAlign })}
        />
        <IconBtn label="Type settings" d={SLIDERS} on={!!settings} onClick={(e) => setSettings(settings ? null : besidePanel(e.currentTarget, 620))} />
      </div>
      {settings && (
        <TypeSettings
          t={t}
          at={settings}
          weights={weights}
          list={listAt(text, range?.from ?? 0, range?.to ?? text.text.length)}
          onChange={put}
          onClose={() => setSettings(null)}
        />
      )}
      <Row label="Text">
        {slot(
          'text-content',
          'text',
          <textarea
            className="mvs-field mvs-field--wide mvs-text-draft"
            rows={Math.min(4, draft.split('\n').length)}
            value={draft}
            aria-label="Text"
            onChange={(e) => {
              setDraft(e.target.value);
              if (e.target.value.trim()) put({ text: e.target.value });
            }}
          />,
        )}
      </Row>
      {!t.onPath && (
        <>
          <Row label="Resize">
            <div className="mvs-seg" role="radiogroup" aria-label="Text resizing">
              {(
                [
                  ['auto', 'Auto width', <path key="a" d="M4 6v12M8 12h12M16 8l4 4-4 4" />],
                  ['wrap', 'Auto height', <path key="h" d="M4 6v12M20 6v12M9 9h6M9 12h6M9 15h4" />],
                  ['fixed', 'Fixed size', <path key="f" d="M5 5h14v14H5zM8.5 9h7M8.5 12h7M8.5 15h4" />],
                ] as const
              ).map(([mode, label, glyph]) => {
                const now = !t.wrap ? 'auto' : t.boxH ? 'fixed' : 'wrap';
                const on = mode === now;
                const w0 = Math.max(1, Math.round(box.width * 100) / 100);
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={label}
                    className={on ? 'is-on' : ''}
                    onClick={() =>
                      !on &&
                      put(
                        mode === 'auto'
                          ? { wrap: 0, boxH: 0 }
                          : mode === 'wrap'
                            ? { wrap: t.wrap || w0, boxH: 0 }
                            : { wrap: t.wrap || w0, boxH: Math.max(1, Math.round(box.height * 100) / 100) },
                      )
                    }
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      {glyph}
                    </svg>
                  </button>
                );
              })}
            </div>
          </Row>
          <Row label="Box">
            <NumberField
              value={Math.round((t.wrap || box.width) * 100) / 100}
              suffix="W"
              min={1}
              step={1}
              onChange={(wrap) => put({ wrap: Math.max(1, wrap) })}
            />
            <NumberField
              value={Math.round((t.wrap && t.boxH ? t.boxH : box.height) * 100) / 100}
              suffix="H"
              min={1}
              step={1}
              onChange={(boxH) => {
                put({ wrap: t.wrap || Math.max(1, box.width), boxH: Math.max(1, boxH) });
              }}
            />
          </Row>
        </>
      )}
      <Row label="Slant">
        <NumberField
          value={t.slant}
          mixed={mixed('slant')}
          suffix="°"
          min={-30}
          max={30}
          step={1}
          onChange={(v) => put({ slant: Math.max(-30, Math.min(30, Math.round(v))) })}
        />
      </Row>
      <Row label="Shift">
        <NumberField value={t.rise ?? 0} suffix="%" min={-200} max={200} step={5} onChange={(rise) => put({ rise })} />
        {t.onPath && <NumberField value={t.pathStart ?? 0} suffix="%" min={-100} max={100} step={2} onChange={(pathStart) => put({ pathStart })} />}
      </Row>
      <div className="mvs-side-actions mvs-side-actions--two">
        {t.onPath ? (
          <button type="button" className="mvs-side-btn" onClick={() => put({ onPath: undefined, rise: 0, pathStart: 0 })}>
            Off the path
          </button>
        ) : (
          <button type="button" className="mvs-side-btn" onClick={onCircle}>
            Round a circle
          </button>
        )}
        <button type="button" className="mvs-side-btn" onClick={onOutline}>
          Create outlines
        </button>
      </div>
    </Section>
  );
}

/**
 * The placed picture, like Illustrator's template layer and Image Trace in one: fade it to draw over it, or trace it
 * into shapes. With no picture, one button places one (or paste or drop a picture on the canvas).
 */
/** The placed picture: where it sits, and Trace. In the artboard's panel, and on its own when its layer row is picked. */
export function PictureSection({ tools }: { tools: PictureTools }) {
  const p = tools.picture;
  // No picture placed: nothing to show (pasted or dropped pictures are image layers, traced from their own panel).
  if (!p) return null;
  // Size: scaled around its centre, as a share of how big it is now.
  const scaleTo = (pct: number) => {
    const k = Math.max(0.05, pct / 100);
    const [cx, cy] = [p.x + p.width / 2, p.y + p.height / 2];
    tools.onChange({ ...p, width: p.width * k, height: p.height * k, x: cx - (p.width * k) / 2, y: cy - (p.height * k) / 2 });
  };
  return (
    <Section title="Picture" action={<AddRemove kind="remove" label="Remove picture" onClick={tools.onRemove} />}>
      <Row label="Visible">
        <Segmented
          value={p.visible ? 'yes' : 'no'}
          options={['yes', 'no']}
          labels={['Yes', 'No']}
          onChange={(v) => tools.onChange({ ...p, visible: v === 'yes' })}
        />
      </Row>
      <Row label="Opacity">
        <NumberField
          value={Math.round(p.opacity * 100)}
          suffix="%"
          min={5}
          max={100}
          step={5}
          onChange={(v) => tools.onChange({ ...p, opacity: clamp(v, 5, 100) / 100 })}
        />
        <NumberField value={100} suffix="%" min={5} max={1000} step={5} onChange={(v) => v !== 100 && scaleTo(v)} />
      </Row>
      <Row label="Position">
        <NumberField value={round2(p.x)} suffix="X" step={1} onChange={(v) => tools.onChange({ ...p, x: v })} />
        <NumberField value={round2(p.y)} suffix="Y" step={1} onChange={(v) => tools.onChange({ ...p, y: v })} />
      </Row>
      <TraceControls tracing={tools.tracing} label="Trace picture" onTrace={tools.onTrace} />
    </Section>
  );
}

/** Image Trace's options and button: for the placed picture and for picture layers. */
function TraceControls({ tracing, label, onTrace }: { tracing: boolean; label: string; onTrace: (opts: TraceOptions) => void }) {
  const [colors, setColors] = useState(4);
  const [detail, setDetail] = useState<TraceDetail>('medium');
  const [ignoreWhite, setIgnoreWhite] = useState(true);
  return (
    <>
      <Row label="Colours">
        <NumberField value={colors} min={1} max={16} step={1} onChange={(v) => setColors(clamp(Math.round(v), 1, 16))} />
      </Row>
      <Row label="White">
        <Segmented
          value={ignoreWhite ? 'skip' : 'keep'}
          options={['skip', 'keep']}
          labels={['Remove', 'Keep']}
          onChange={(v) => setIgnoreWhite(v === 'skip')}
        />
      </Row>
      <Row label="Detail">
        <Segmented value={detail} options={['low', 'medium', 'high']} labels={['Low', 'Medium', 'High']} onChange={(v) => setDetail(v as TraceDetail)} />
      </Row>
      <div className="mvs-side-actions">
        <button type="button" className="mvs-side-btn mvs-side-btn--dark" disabled={tracing} onClick={() => onTrace({ colors, detail, ignoreWhite })}>
          {tracing ? 'Tracing…' : label}
        </button>
      </div>
    </>
  );
}

/** A picture layer picked: trace it into vector shapes, like Illustrator's Image Trace. */
function ImageTraceSection({ tools, id }: { tools: ImageTools; id: number }) {
  return (
    <Section title="Trace">
      <TraceControls tracing={tools.tracing} label="Trace image" onTrace={(opts) => tools.onTrace(id, opts)} />
    </Section>
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Illustrator's Pathfinder for two or more picked shapes, and Make compound path. */
function CombineSection({ tools }: { tools: LogoTools }) {
  const ops: [LogoAction, string][] = [
    ['divide', 'Divide'],
    ['trim', 'Trim'],
    ['merge', 'Merge'],
    ['crop', 'Crop'],
    ['minusback', 'Minus back'],
    ['compound', 'Compound'],
  ];
  return (
    <Section title="Pathfinder">
      <div className="mvs-side-actions mvs-side-actions--three">
        {ops.map(([id, label]) => (
          <button key={id} type="button" className="mvs-side-btn" onClick={() => tools.run(id)}>
            {label}
          </button>
        ))}
      </div>
    </Section>
  );
}

/**
 * Checks (logos): the logo tiny (favicon, app bar, social avatar) and in one colour, as Illustrator users test a mark
 * before they ship it. Pictures only: nothing here changes the logo.
 */
function ChecksSection({ source }: { source: string }) {
  const svg = exportFromSource(source).replace(/currentColor/g, '#0b0c0e');
  const url = (s: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
  // One colour: every paint becomes ink (gradients too), so weak shapes show up.
  const solid = (ink: string) => svg.replace(/ (fill|stroke|stop-color)="(?!none")[^"]*"/g, ` $1="${ink}"`).replace(/ (?:filter|mask)="[^"]*"/g, '');
  return (
    <Section title="Checks">
      <div className="mvs-checks">
        {[16, 32, 64].map((px) => (
          <figure key={px}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a picture of the logo */}
            <img src={url(svg)} width={px} height={px} alt="" />
            <figcaption>{px}</figcaption>
          </figure>
        ))}
      </div>
      <div className="mvs-checks">
        <figure className="is-light">
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture of the logo */}
          <img src={url(solid('#000000'))} width={48} height={48} alt="" />
          <figcaption>Black</figcaption>
        </figure>
        <figure className="is-dark">
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture of the logo */}
          <img src={url(solid('#ffffff'))} width={48} height={48} alt="" />
          <figcaption>White</figcaption>
        </figure>
        <figure className="is-light">
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture of the logo */}
          <img src={url(svg)} width={48} height={48} alt="" style={{ filter: 'grayscale(1)' }} />
          <figcaption>Grey</figcaption>
        </figure>
      </div>
    </Section>
  );
}

/** The logo tools that live in the top bar (like Spline's), each opening its own panel instead of filling the side. */
export const LOGO_GROUPS = [
  { id: 'looks', label: 'Looks' },
  { id: 'effects', label: 'Effects' },
  { id: 'shape', label: 'Shape' },
  { id: 'colour', label: 'Colour' },
] as const;
/** The tabs, plus Checks (opened from the View menu). */
export type LogoGroup = (typeof LOGO_GROUPS)[number]['id'] | 'checks';

type FxTile = { label: string; icon: string; action: LogoAction; opts?: (o: { size: number; color: string; count: number }) => LogoOpts };

/** Effect icons (24 × 24, drawn with a 1.5 line). */
const FX_ICONS: Record<string, string> = {
  mirrorH: 'M12 4v16M9 7L4 12l5 5zM15 7l5 5-5 5z',
  mirrorV: 'M4 12h16M7 9l5-5 5 5zM7 15l5 5 5-5z',
  repeat: 'M12 3.5a3 3 0 0 1 0 6 3 3 0 0 1 0-6zM12 14.5a3 3 0 0 1 0 6 3 3 0 0 1 0-6zM3.5 12a3 3 0 0 1 6 0 3 3 0 0 1-6 0zM14.5 12a3 3 0 0 1 6 0 3 3 0 0 1-6 0z',
  shadow: 'M5 5h10v10H5zM15 9l4 4v6H13l-4-4',
  extrude: 'M5 5h10v10H5zM15 5l4 4v10H9l-4-4M15 15l4 4',
  outline: 'M8 8h8v8H8zM4.5 4.5h15v15h-15z',
  soft: 'M6 6h10v10H6zM18 9v9H9',
  inner: 'M5 5h14v14H5zM8 16V8h8',
  glow: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4',
  blur: 'M12 4.5c3 3.6 5.2 6.2 5.2 8.8a5.2 5.2 0 0 1-10.4 0c0-2.6 2.2-5.2 5.2-8.8zM9.5 14.5h5M10.5 17h3',
  glass: 'M8 4h8a4 4 0 014 4v8a4 4 0 01-4 4H8a4 4 0 01-4-4V8a4 4 0 014-4zM7.5 12A4.5 4.5 0 0112 7.5M16.5 13.5a3.6 3.6 0 01-3 3',
  backdrop: 'M4 4h11v11H4zM9 18.5h.6M12.5 18.5h.6M16 18.5h.6M19 9h.6M19 12.5h.6M19 16h.6M7 11.5L11.5 7M7 7.8L7.8 7M11.2 12l.8-.8',
  grain: 'M5.5 6h.6M10 7.5h.6M15 5.5h.6M18.5 9h.6M6.5 11h.6M11.5 11.5h.6M16 13h.6M5.5 16h.6M10 15.5h.6M14 18h.6M18.5 17h.6M8.5 19.5h.6',
  texture: 'M5 7.5 7 5l2.5 1.5L12 5l2.5 1.5L17 5l2 2.5-1.5 2.5L19 12l-1.5 2.5L19 17l-2 2-2.5-1.5L12 19l-2.5-1.5L7 19l-2-2 1.5-2.5L5 12l1.5-2.5z',
  rings: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM12 5.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19z',
  halftone: 'M6 6h.4M12 6h.9M18 6h1.4M6 12h.9M12 12h1.6M18 12h2.2M6 18h1.4M12 18h2.2M18 18h2.8',
  sunburst: 'M12 12L4 3.5M12 12L20 3.5M12 12L4 20.5M12 12L20 20.5M12 12H2.5M12 12h9.5M12 12V2.5M12 12v9.5',
  clip: 'M4 4h11v11H4zM9 9h11v11H9z',
  mask: 'M4 4h11v11H4zM12 12a5 5 0 1 0 8 0 5 5 0 1 0-8 0',
  blend: 'M5 12a2.5 2.5 0 1 1 0 .1M10 12a2 2 0 1 1 0 .1M14.5 12a1.6 1.6 0 1 1 0 .1M18.5 12a1.2 1.2 0 1 1 0 .1',
};

function FxIcon({ name }: { name: string }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={FX_ICONS[name]} />
    </svg>
  );
}

const FX_GROUPS: { title: string; tiles: FxTile[]; when?: (picked: number) => boolean }[] = [
  {
    title: 'Repeat',
    tiles: [
      { label: 'Mirror ↔', icon: 'mirrorH', action: 'live-mirror-h' },
      { label: 'Mirror ↕', icon: 'mirrorV', action: 'live-mirror-v' },
      { label: 'Around', icon: 'repeat', action: 'live-radial', opts: (o) => ({ count: o.count }) },
    ],
  },
  {
    title: 'Depth',
    tiles: [
      { label: 'Long shadow', icon: 'shadow', action: 'live-shadow', opts: (o) => ({ x: o.size, y: o.size, color: o.color }) },
      { label: '3D', icon: 'extrude', action: 'live-extrude', opts: (o) => ({ amount: o.size * 3, color: o.color }) },
      { label: 'Outline', icon: 'outline', action: 'live-outline', opts: (o) => ({ amount: o.size, color: o.color }) },
      { label: 'Drop shadow', icon: 'soft', action: 'live-soft' },
      { label: 'Inner shadow', icon: 'inner', action: 'live-inner' },
      { label: 'Glow', icon: 'glow', action: 'live-glow', opts: (o) => ({ amount: o.size, color: o.color }) },
      { label: 'Layer blur', icon: 'blur', action: 'live-blur', opts: (o) => ({ amount: o.size / 2 }) },
      { label: 'Background blur', icon: 'backdrop', action: 'live-backdrop', opts: (o) => ({ amount: o.size / 2 }) },
      { label: 'Glass', icon: 'glass', action: 'live-glass' },
    ],
  },
  {
    title: 'Texture',
    tiles: [
      { label: 'Noise', icon: 'grain', action: 'live-grain', opts: () => ({ amount: 35 }) },
      { label: 'Texture', icon: 'texture', action: 'live-texture' },
      { label: 'Halftone', icon: 'halftone', action: 'halftone', opts: (o) => ({ amount: o.size, color: o.color }) },
      { label: 'Rings', icon: 'rings', action: 'rings', opts: (o) => ({ count: 2, amount: o.size, color: '#ffffff', colors: [o.color] }) },
      { label: 'Sunburst', icon: 'sunburst', action: 'sunburst', opts: (o) => ({ count: o.count * 2, color: o.color }) },
    ],
  },
  {
    title: 'Two shapes',
    when: (picked) => picked > 1,
    tiles: [
      { label: 'Clip', icon: 'clip', action: 'live-clip' },
      { label: 'Opacity mask', icon: 'mask', action: 'live-mask' },
      { label: 'Alpha mask', icon: 'mask', action: 'live-alpha' },
      { label: 'Blend', icon: 'blend', action: 'blend-steps', opts: (o) => ({ count: o.count }) },
    ],
  },
];

const FX_NAMES: Record<string, string> = {
  mirror: 'Mirror',
  radial: 'Around',
  shadow: 'Long shadow',
  extrude: '3D',
  outline: 'Outline',
  clip: 'Clip',
  mask: 'Opacity mask',
  alpha: 'Alpha mask',
  blur: 'Layer blur',
  backdrop: 'Background blur',
  glass: 'Glass',
  glow: 'Glow',
  soft: 'Drop shadow',
  inner: 'Inner shadow',
  grain: 'Noise',
  texture: 'Texture',
};

type FxSettings = { size: number; color: string; count: number };

const fxName = (e: LiveEffect) => (e.kind === 'mirror' ? `Mirror ${e.axis === 'h' ? '↔' : '↕'}` : FX_NAMES[e.kind]);

/** An applied effect's own fields, like Figma's effect settings (a drop shadow's X, Y, Blur, Spread…), or null when it has none. */
function effectRows(
  effect: LiveEffect,
  onChange: (e: LiveEffect) => void,
  slot: (field: ReactNode) => ReactNode = (f) => f,
  size: [number, number] = [1, 1],
): ReactNode {
  const set = (next: Record<string, number | string | number[] | undefined>) => onChange({ ...effect, ...next } as LiveEffect);
  const n = (v: number) => Number(v.toFixed(2));
  const colour =
    'color' in effect ? (
      <Row label="Colour">{slot(<ColorField value={effect.color ?? '#000000'} auto={false} onChange={(v) => HEX.test(v) && set({ color: toHex6(v) })} />)}</Row>
    ) : null;
  switch (effect.kind) {
    case 'soft':
    case 'inner':
      return (
        <>
          <Row label="Position">
            <NumberField value={n(effect.dx)} suffix="X" step={0.5} onChange={(v) => set({ dx: v })} />
          </Row>
          <Row label="">
            <NumberField value={n(effect.dy)} suffix="Y" step={0.5} onChange={(v) => set({ dy: v })} />
          </Row>
          <Row label="Blur">
            <NumberField value={n(effect.r * 2)} min={0} max={400} step={0.5} onChange={(v) => set({ r: Math.max(0, v) / 2 })} />
          </Row>
          <Row label="Spread">
            <NumberField value={n(effect.spread ?? 0)} step={0.5} onChange={(v) => set({ spread: v })} />
          </Row>
          {effect.kind === 'soft' && (
            <Row label="">
              <label className="mvs-check">
                <input
                  type="checkbox"
                  checked={effect.under !== false}
                  onChange={(e) => {
                    const next = { ...effect };
                    if (e.target.checked) delete next.under;
                    else next.under = false;
                    onChange(next);
                  }}
                />
                <span>Show behind layer</span>
              </label>
            </Row>
          )}
          <Row label="Colour">
            {slot(
              <div className="mvs-shadow-colour">
                <ColorField bare value={effect.color} auto={false} onChange={(v) => HEX.test(v) && set({ color: toHex6(v) })} />
                <NumberField
                  value={Math.round(effect.opacity * 100)}
                  suffix="%"
                  min={0}
                  max={100}
                  step={5}
                  onChange={(v) => set({ opacity: Math.min(1, Math.max(0, v / 100)) })}
                />
              </div>,
            )}
          </Row>
        </>
      );
    case 'shadow':
      return (
        <>
          <Row label="Position">
            <NumberField value={n(effect.dx)} suffix="X" step={0.5} onChange={(v) => set({ dx: v })} />
          </Row>
          <Row label="">
            <NumberField value={n(effect.dy)} suffix="Y" step={0.5} onChange={(v) => set({ dy: v })} />
          </Row>
          {colour}
        </>
      );
    case 'extrude':
      return (
        <>
          <Row label="Depth">
            <NumberField value={n(effect.depth)} min={1} max={200} step={0.5} onChange={(v) => set({ depth: Math.max(1, Math.min(200, v)) })} />
          </Row>
          {colour}
        </>
      );
    case 'outline':
      return (
        <>
          <Row label="Width">
            <NumberField value={n(effect.width)} min={0.1} max={400} step={0.5} onChange={(v) => set({ width: Math.max(0.1, v) })} />
          </Row>
          {colour}
        </>
      );
    case 'glow':
      return (
        <>
          <Row label="Blur">
            <NumberField value={n(effect.r * 2)} min={0} max={400} step={0.5} onChange={(v) => set({ r: Math.max(0, v) / 2 })} />
          </Row>
          {colour}
        </>
      );
    case 'blur':
    case 'backdrop': {
      // Figma's Uniform / Progressive: one strength, or one growing to another across the layer.
      const grows = effect.to !== undefined;
      return (
        <>
          <Row label="Type">
            <Segmented
              value={grows ? 'progressive' : 'uniform'}
              options={['uniform', 'progressive']}
              labels={['Uniform', 'Progressive']}
              onChange={(v) =>
                onChange(
                  v === 'uniform'
                    ? { kind: effect.kind, r: Math.max(effect.r, effect.to ?? 0), ...(effect.off ? { off: true } : {}) }
                    : { ...effect, r: 0, to: effect.r, dir: 'down' },
                )
              }
            />
          </Row>
          <Row label={grows ? 'Start' : 'Blur'}>
            <NumberField value={n(effect.r * 2)} min={0} max={400} step={0.5} onChange={(v) => set({ r: Math.max(0, v) / 2 })} />
          </Row>
          {grows && (
            <>
              <Row label="End">
                <NumberField value={n(effect.to! * 2)} min={0} max={400} step={0.5} onChange={(v) => set({ to: Math.max(0, v) / 2 })} />
              </Row>
              <Row label="Angle">
                <NumberField
                  value={lineAngle(lineOf(effect), size[0], size[1])}
                  suffix="°"
                  min={-360}
                  max={360}
                  step={15}
                  onChange={(v) => {
                    const a = ((Math.round(v) % 360) + 360) % 360;
                    const dir = ({ 0: 'down', 90: 'left', 180: 'up', 270: 'right' } as Record<number, BlurDir>)[a];
                    set(dir ? { dir, line: undefined } : { dir: undefined, line: lineAt(a, size[0], size[1]) });
                  }}
                />
                <button type="button" className="mvs-side-btn" onClick={() => set({ r: effect.to!, to: effect.r })}>
                  Swap ends
                </button>
              </Row>
            </>
          )}
          {effect.kind === 'backdrop' && <p className="mvs-side-hint">Lower the fill&apos;s opacity to see it.</p>}
        </>
      );
    }
    case 'glass': {
      const part = (label: string, key: 'light' | 'refraction' | 'depth' | 'dispersion') => (
        <Row label={label}>
          <NumberField value={effect[key]} suffix="%" min={0} max={100} step={5} onChange={(v) => set({ [key]: Math.round(clamp(v, 0, 100)) })} />
          <input
            type="range"
            className="mvs-range"
            min={0}
            max={100}
            value={effect[key]}
            aria-label={label}
            onChange={(e) => set({ [key]: Number(e.target.value) })}
          />
        </Row>
      );
      return (
        <>
          <Row label="Light angle">
            <NumberField
              value={((effect.angle % 360) + 360) % 360}
              suffix="°"
              min={-360}
              max={360}
              step={15}
              onChange={(v) => set({ angle: ((Math.round(v) % 360) + 360) % 360 })}
            />
          </Row>
          {part('Light', 'light')}
          {part('Refraction', 'refraction')}
          {part('Depth', 'depth')}
          {part('Dispersion', 'dispersion')}
          <Row label="Frost">
            <NumberField value={n(effect.r * 2)} min={0} max={400} step={0.5} onChange={(v) => set({ r: Math.max(0, v) / 2 })} />
          </Row>
          <p className="mvs-side-hint">Lower the fill&apos;s opacity to see through it.</p>
        </>
      );
    }
    case 'radial':
      return (
        <Row label="Copies">
          <NumberField value={effect.count} min={2} max={72} step={1} onChange={(v) => set({ count: Math.max(2, Math.min(72, Math.round(v))) })} />
        </Row>
      );
    case 'grain':
      // Figma's Noise: size, density and colour.
      return (
        <>
          <Row label="Size">
            <NumberField value={n(effect.size ?? 1)} min={0.1} max={100} step={0.5} onChange={(v) => set({ size: Math.min(100, Math.max(0.1, v)) })} />
          </Row>
          <Row label="Density">
            <NumberField
              value={Math.round(effect.amount * 100)}
              suffix="%"
              min={0}
              max={100}
              step={5}
              onChange={(v) => set({ amount: Math.min(1, Math.max(0, v / 100)) })}
            />
          </Row>
          {'color' in effect ? (
            colour
          ) : (
            <Row label="Colour">{slot(<ColorField value="#000000" auto={false} onChange={(v) => HEX.test(v) && set({ color: toHex6(v) })} />)}</Row>
          )}
        </>
      );
    case 'texture':
      // Figma's Texture: noise size, how far the edges move, and whether it stays inside the shape.
      return (
        <>
          <Row label="Size">
            <NumberField value={n(effect.size)} min={0.1} max={400} step={0.5} onChange={(v) => set({ size: Math.min(400, Math.max(0.1, v)) })} />
          </Row>
          <Row label="Radius">
            <NumberField value={n(effect.radius)} min={0} max={400} step={0.5} onChange={(v) => set({ radius: Math.min(400, Math.max(0, v)) })} />
          </Row>
          <Row label="">
            <label className="mvs-check">
              <input type="checkbox" checked={effect.clip} onChange={(e) => onChange({ ...effect, clip: e.target.checked })} />
              <span>Clip to shape</span>
            </label>
          </Row>
        </>
      );
    default:
      return null;
  }
}

/** The types an effect row can switch to (Figma's effect-type dropdown). */
const FX_TYPES: { kind: LiveEffect['kind']; icon: string }[] = [
  { kind: 'soft', icon: 'soft' },
  { kind: 'inner', icon: 'inner' },
  { kind: 'shadow', icon: 'shadow' },
  { kind: 'extrude', icon: 'extrude' },
  { kind: 'outline', icon: 'outline' },
  { kind: 'glow', icon: 'glow' },
  { kind: 'blur', icon: 'blur' },
  { kind: 'backdrop', icon: 'backdrop' },
  { kind: 'glass', icon: 'glass' },
  { kind: 'grain', icon: 'grain' },
  { kind: 'texture', icon: 'texture' },
];
const FX_ICON: Record<string, string> = {
  soft: 'soft',
  inner: 'inner',
  shadow: 'shadow',
  extrude: 'extrude',
  outline: 'outline',
  glow: 'glow',
  blur: 'blur',
  backdrop: 'backdrop',
  glass: 'glass',
  grain: 'grain',
  texture: 'texture',
  radial: 'repeat',
  clip: 'clip',
  mask: 'mask',
  alpha: 'mask',
};
const fxIconOf = (e: LiveEffect) => (e.kind === 'mirror' ? (e.axis === 'h' ? 'mirrorH' : 'mirrorV') : FX_ICON[e.kind]);

/** A new effect of `kind` with Figma-like defaults (`px` is one icon pixel), keeping the old one's colour where it can. */
function fxDefault(kind: LiveEffect['kind'], px: number, from?: LiveEffect): LiveEffect | null {
  const color = from && 'color' in from ? from.color : undefined;
  switch (kind) {
    case 'soft':
    case 'inner':
      return { kind, dx: 0, dy: px * 4, r: px * 2, color: color ?? '#000000', opacity: 0.25 };
    case 'shadow':
      return { kind, dx: px * 2, dy: px * 2, color: color ?? '#1d1442' };
    case 'extrude':
      return { kind, depth: px * 2, color: color ?? '#1d1442' };
    case 'outline':
      return { kind, width: px, color: color ?? '#1d1442' };
    case 'glow':
      return { kind, r: px * 2, color: color ?? '#a78bfa' };
    case 'blur':
    case 'backdrop':
      return { kind, r: px * 2 };
    case 'glass':
      // Figma's glass: light from the top left, a little frost.
      return { kind, r: px * 2, angle: 315, light: 80, refraction: 80, depth: 20, dispersion: 50 };
    case 'grain':
      return { kind, amount: 0.35 };
    case 'texture':
      return { kind, size: px * 4, radius: px * 2, clip: true };
    default:
      return null;
  }
}

/** The effect-type dropdown on an effect row, in the app's menu style. */
function FxTypeMenu({ effect, onPick, only }: { effect: LiveEffect; onPick: (kind: LiveEffect['kind']) => void; only?: Set<string> }) {
  const [open, setOpen] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === 'scroll' || e.type === 'resize') return setOpen(null);
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (e.type === 'pointerdown' && ref.current?.contains(e.target as Node)) return;
      if (e.type === 'keydown') e.stopPropagation();
      setOpen(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  const canSwitch = FX_TYPES.some((t) => t.kind === effect.kind);
  return (
    <div className="mvs-fx-type" ref={ref}>
      <button
        type="button"
        className={`mvs-fx-type-btn${open ? ' is-open' : ''}`}
        aria-label={`${fxName(effect)}: change type`}
        aria-haspopup="menu"
        aria-expanded={!!open}
        disabled={!canSwitch}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setOpen((v) => (v ? null : { top: r.bottom + 6, left: r.left }));
        }}
      >
        <span>{fxName(effect)}</span>
        {canSwitch && (
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        )}
      </button>
      {open && (
        <div className="mvs-menu-pop" role="menu" style={{ top: open.top, left: open.left }}>
          {FX_TYPES.filter((t) => !only || only.has(t.kind)).map((t) => (
            <button
              key={t.kind}
              type="button"
              role="menuitemradio"
              aria-checked={t.kind === effect.kind}
              className={`mvs-menu-item${t.kind === effect.kind ? ' is-on' : ''}`}
              onClick={() => {
                setOpen(null);
                if (t.kind !== effect.kind) onPick(t.kind);
              }}
            >
              <span className="mvs-menu-icon">
                <FxIcon name={t.icon} />
              </span>
              <span className="mvs-menu-label">{FX_NAMES[t.kind]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A paint's colour as a small chip: its colour, or its gradient. */
const IMAGE_MODE_LABEL: Record<ImageMode, string> = { fill: 'Fill', fit: 'Fit', crop: 'Crop', tile: 'Tile', stretch: 'Stretch' };
const ADJUST_LABEL: Record<AdjustKey, string> = {
  exposure: 'Exposure',
  contrast: 'Contrast',
  saturation: 'Saturation',
  temperature: 'Temperature',
  tint: 'Tint',
  highlights: 'Highlights',
  shadows: 'Shadows',
};

/**
 * An image fill's card, like Figma's: how the picture sits (Fill, Fit, Crop, Tile, Stretch), tile size, the
 * adjustments, and Replace, Crop, Reset size and Export.
 */
function ImageSettings({
  fill,
  onChange,
  tools,
  id,
  inStack = false,
  onType,
  onReplace,
  crop,
  ids,
  frame = false,
}: {
  fill: ImageFill;
  onChange: (change: ImageChange, key?: string) => void;
  tools?: ImageTools;
  id: number;
  /** One of several fills: no size reset (the shape's box belongs to the whole stack). */
  inStack?: boolean;
  /** What Crop works on: the shape, and the picture's place in its fill stack (null: its own fill). */
  crop?: { id: number; layer: number | null; prop?: 'fill' | 'stroke' };
  /** Several shapes' pictures edited together (the values shown are the first's): no crop, size reset or export. */
  ids?: number[];
  /** The artboard's Fill: no size reset (the artboard is sized in its own panel), Solid / Image only. */
  frame?: boolean;
  /** The artboard's: back to a colour. */
  onType?: () => void;
  /** Some letters' picture: another in its place. */
  onReplace?: () => void;
}) {
  const changed = ADJUST_KEYS.some((k) => fill.adjust[k] !== 0);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const many = !!ids && ids.length > 1;
  // (The artboard crops too, from its own Fill.)
  const cropAt = many ? null : { prop: 'fill' as const, ...(crop ?? { id, layer: null }) };
  const croppingNow = !!tools && !!cropAt && tools.cropping === cropAt.id && tools.croppingLayer === cropAt.layer && tools.croppingProp === cropAt.prop;
  return (
    <>
      {onType && <PaintTypes value="image" kinds={['solid', 'image']} onChange={(v) => v === 'solid' && onType()} />}
      <Row label="Mode">
        <button
          type="button"
          className="mvs-field mvs-field--wide mvs-font-pick"
          aria-haspopup="menu"
          aria-expanded={!!menu}
          aria-label="Image mode"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
          }}
        >
          <span>{IMAGE_MODE_LABEL[fill.mode]}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="m7 10 5 5 5-5" />
          </svg>
        </button>
        <ContextMenu
          at={menu}
          items={IMAGE_MODES.map((m) => ({
            label: IMAGE_MODE_LABEL[m],
            checked: m === fill.mode,
            onSelect: () => {
              onChange({ mode: m });
              if (cropAt) tools?.onCrop(m === 'crop' ? cropAt.id : null, cropAt.layer, cropAt.prop);
            },
          }))}
          onClose={() => setMenu(null)}
        />
      </Row>
      <Row label="Opacity">
        <NumberField
          value={Math.round(fill.opacity * 100)}
          suffix="%"
          min={0}
          max={100}
          step={5}
          onChange={(v) => onChange({ opacity: clamp(v, 0, 100) / 100 }, 'img-opacity')}
        />
        <input
          type="range"
          className="mvs-range"
          min={0}
          max={100}
          step={1}
          value={Math.round(fill.opacity * 100)}
          aria-label="Image opacity"
          onChange={(e) => onChange({ opacity: Number(e.target.value) / 100 }, 'img-opacity')}
        />
      </Row>
      {fill.mode === 'tile' && (
        <Row label="Size">
          <NumberField
            value={Math.round(fill.scale * 100)}
            suffix="%"
            min={1}
            max={1000}
            step={5}
            onChange={(v) => onChange({ scale: clamp(v, 1, 1000) / 100 }, 'img-scale')}
          />
        </Row>
      )}
      {ADJUST_KEYS.map((k) => (
        <Row key={k} label={ADJUST_LABEL[k]}>
          <input
            type="range"
            className="mvs-range"
            min={-100}
            max={100}
            step={1}
            value={fill.adjust[k]}
            aria-label={ADJUST_LABEL[k]}
            onChange={(e) => onChange({ adjust: { ...fill.adjust, [k]: Number(e.target.value) } }, `img-${k}`)}
            onDoubleClick={() => onChange({ adjust: { ...fill.adjust, [k]: 0 } })}
          />
        </Row>
      ))}
      <div className="mvs-side-actions mvs-img-acts">
        {(tools || onReplace) && (
          <button type="button" className="mvs-side-btn" onClick={() => (onReplace ? onReplace() : tools?.onChoose(ids ?? id))}>
            Replace
          </button>
        )}
        {tools && cropAt && (
          <button
            type="button"
            className={`mvs-side-btn${croppingNow ? ' is-on' : ''}`}
            onClick={() => tools.onCrop(croppingNow ? null : cropAt.id, cropAt.layer, cropAt.prop)}
          >
            {croppingNow ? 'Done' : 'Crop'}
          </button>
        )}
        <button type="button" className="mvs-side-btn" onClick={() => onChange({ turn: fill.turn + 1 })}>
          Rotate 90°
        </button>
        {tools && !inStack && !many && !frame && (
          <button type="button" className="mvs-side-btn" onClick={() => tools.onResetSize(id)}>
            Reset size
          </button>
        )}
        {changed && (
          <button type="button" className="mvs-side-btn" onClick={() => onChange({ adjust: { ...NO_ADJUST } })}>
            Reset adjustments
          </button>
        )}
        {tools && !many && (
          <button type="button" className="mvs-side-btn" onClick={() => tools.onExport(id)}>
            Export picture
          </button>
        )}
      </div>
    </>
  );
}

export function paintChip(value: string, grad: Gradient | null): string {
  if (grad) {
    const list = grad.stops.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ');
    if (grad.kind === 'angular') return `conic-gradient(from ${grad.angle}deg, ${list})`;
    if (grad.kind === 'radial' || grad.kind === 'diamond') return `radial-gradient(${list})`;
    return `linear-gradient(90deg, ${list})`;
  }
  return value === MIXED ? 'repeating-linear-gradient(45deg, #777 0 3px, #555 3px 6px)' : value;
}
export function paintText(value: string, grad: Gradient | null): string {
  if (grad) return PAINT_TYPE_LABEL[grad.kind];
  return value === MIXED ? 'Mixed' : value;
}

/**
 * A Fill or Stroke as one row, like Figma: its colour and value, an eye and a minus. The row opens the settings in a
 * card floating beside the panel (the same card as an effect's).
 */
function PaintLayer({
  title,
  chip,
  text,
  meta,
  hidden,
  onToggle,
  onRemove,
  children,
  vars,
  styles,
  linked,
  edit,
  target,
  order,
}: {
  title: string;
  chip: string;
  text: string;
  meta?: string;
  hidden: boolean;
  onToggle: () => void;
  onRemove: () => void;
  children: React.ReactNode;
  /** Its colour variable, like Figma's: the card gets Custom and Libraries tabs and +, the row shows the variable. */
  vars?: { tools: VarTools; paint: VarPaint; ids: number[]; bound: string | null; colour: string };
  /** The file's colour styles, in Libraries and to make one from this paint. */
  styles?: StyleTools;
  /** The colour style it follows. */
  linked?: string;
  /** Its colour and opacity typed right in the row, like Figma's (`value` null: `text` instead, a gradient or Mixed). */
  edit?: { value: string | null; text: string; alpha: number; onChange: PaintChange };
  /** Whose paint it is, when not the shape's own: the canvas shows that one's gradient handles. */
  target?: PaintTarget;
  /** Several: moves it up or down the list (null at the ends). Its row is dragged there, or ⌥↑ and ⌥↓. */
  order?: { up: (() => void) | null; down: (() => void) | null; move: (by: number) => void };
}) {
  const [tab, setTab] = useState<'custom' | 'libraries'>('custom');
  const [creating, setCreating] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const boundVar = vars?.bound ? vars.tools.model.vars.find((v) => v.id === vars.bound) : undefined;
  const [open, setOpen] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const isOpen = open !== null;
  // The canvas shows this paint's gradient handles while its card is open.
  useEffect(() => {
    const prop = title === 'Fill' ? 'fill' : title === 'Stroke' ? 'stroke' : null;
    if (!isOpen || !prop) return;
    setPaintOpen(target ?? { prop, layer: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- (the target's parts, not a new object each time)
  }, [isOpen, title, target?.prop, target?.layer, target?.letters]);
  useEffect(() => (isOpen ? () => setPaintOpen(null) : undefined), [isOpen]);
  // A tall card (an image's) moves up to fit on screen, like Figma's; taller than the screen, its body scrolls.
  const popRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = popRef.current;
    if (!open || !el) return;
    const over = el.getBoundingClientRect().bottom - (window.innerHeight - 8);
    if (over > 1) setOpen({ ...open, top: Math.max(8, open.top - over) });
    // It grows with its kind of paint too.
    const seen = new ResizeObserver(() => {
      const more = el.getBoundingClientRect().bottom - (window.innerHeight - 8);
      if (more > 1) setOpen((o) => o && { ...o, top: Math.max(8, o.top - more) });
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [open]);
  useEffect(() => {
    if (!isOpen) return;
    const close = (e: Event) => {
      if (e.type === 'resize') return setOpen(null);
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      // A variable list or create popover open on top takes the Esc first.
      if (e.type === 'keydown' && document.querySelector('.mvs-var-pop, .mvs-video-frame')) return;
      if (e.type === 'keydown' && layerPicking()) {
        e.stopPropagation();
        return setLayerPicking(null);
      }
      if (e.type === 'pointerdown') {
        const t = e.target as Element | null;
        // Menus the card opens (a colour list, a dropdown, a variable list) float outside it but belong to it.
        // (So do the gradient's handles on the canvas.)
        if (ref.current?.contains(t) || t?.closest?.('.mvs-menu-pop, .mvs-ctx, .mvs-var-pop, .mvs-grad-handles, .mvs-video-frame')) return;
        // A pattern's layer is being chosen: that click is the card's too.
        if (layerPicking()) return;
      }
      // Esc only closes the card; the shapes stay picked.
      if (e.type === 'keydown') e.stopPropagation();
      setOpen(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('resize', close);
    };
  }, [isOpen]);
  const toggleOpen = (el: HTMLElement) => {
    if (isOpen) return setOpen(null);
    const row = el.getBoundingClientRect();
    const box = (el.closest('aside') ?? el).getBoundingClientRect();
    const top = Math.max(8, Math.min(row.top - 8, window.innerHeight - 380));
    setOpen(box.left > window.innerWidth / 2 ? { top, right: window.innerWidth - box.left + 8 } : { top, left: box.right + 8 });
  };
  // The four dots in the section's header open this card on Libraries, like Figma's.
  const field = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const el = field.current;
    if (!el || !vars) return;
    const show = () => {
      setTab('libraries');
      if (!isOpen) toggleOpen(el);
    };
    el.addEventListener('mvs-libraries', show);
    return () => el.removeEventListener('mvs-libraries', show);
  });
  const typed = edit && !boundVar && !linked;
  const chipButton = (
    <button
      ref={field}
      type="button"
      data-libraries={vars ? '' : undefined}
      className="mvs-paint-open"
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label={`${title} settings`}
      onClick={(e) => {
        if (!isOpen) setTab('custom');
        toggleOpen(e.currentTarget);
      }}
    >
      <i className="mvs-paint-chip" style={{ background: chip }} aria-hidden="true" />
    </button>
  );
  // The libraries' colours, under the picker's sliders.
  const shelves: PickerShelf[] = vars
    ? [
        ...(styles?.colours.some((s) => !s.picture)
          ? [
              {
                id: 'styles',
                label: 'Colour styles',
                items: styles.colours.filter((s) => !s.picture).map((s) => ({ id: s.id, name: s.name, colour: styleSwatch(s) })),
                onPick: (id: string) => styles.onApply('colour', id, vars.paint),
              },
            ]
          : []),
        ...vars.tools.model.collections.flatMap((c) => {
          const items = pickable(vars.tools.model, vars.paint)
            .filter((v) => v.collection === c.id)
            .map((v) => ({ id: v.id, name: v.name, colour: resolveVariable(vars.tools.model, v.id, vars.tools.modes) ?? '#000000' }));
          return items.length ? [{ id: c.id, label: c.name, items, onPick: (id: string) => vars.tools.onBind(id, vars.paint, vars.ids) }] : [];
        }),
      ]
    : [];
  return (
    <div ref={ref}>
      <div
        className={`mvs-fx-row${hidden ? ' is-off' : ''}`}
        onKeyDown={
          order &&
          ((e) => {
            const go = e.altKey && (e.key === 'ArrowUp' ? order.up : e.key === 'ArrowDown' ? order.down : null);
            if (!go) return;
            e.preventDefault();
            e.stopPropagation();
            go();
          })
        }
      >
        {order && (
          <span
            className="mvs-paint-grip"
            title="Drag to reorder"
            aria-hidden="true"
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              const from = e.clientY;
              const el = e.currentTarget;
              el.setPointerCapture(e.pointerId);
              const row = el.parentElement!;
              const high = row.offsetHeight + 4;
              const slide = (ev: PointerEvent) => {
                row.style.transform = `translateY(${ev.clientY - from}px)`;
              };
              const drop = (ev: PointerEvent) => {
                el.removeEventListener('pointermove', slide);
                el.removeEventListener('pointerup', drop);
                el.removeEventListener('pointercancel', drop);
                row.style.transform = '';
                const by = ev.type === 'pointerup' ? Math.round((ev.clientY - from) / high) : 0;
                if (by) order.move(by);
              };
              el.addEventListener('pointermove', slide);
              el.addEventListener('pointerup', drop);
              el.addEventListener('pointercancel', drop);
            }}
          />
        )}
        {typed && (
          <div className={`mvs-paint-edit${isOpen ? ' is-open' : ''}`}>
            {chipButton}
            {edit.value === null ? (
              <button type="button" className="mvs-paint-name" onClick={() => field.current?.click()}>
                {edit.text}
              </button>
            ) : (
              <HexField
                hex={shownHex(edit.value)}
                value={edit.value === 'currentColor' ? 'Auto' : undefined}
                onChange={(hex, alpha) => edit.onChange({ hex, ...(alpha !== undefined ? { alpha } : {}) }, null)}
              />
            )}
            {/* A stroke shows its width there (its opacity is in the card). */}
            {meta ? (
              <button type="button" className="mvs-paint-meta" tabIndex={-1} onClick={() => field.current?.click()}>
                {meta}
              </button>
            ) : (
              <PercentField alpha={edit.alpha} onChange={(alpha, key) => edit.onChange({ alpha }, key)} />
            )}
          </div>
        )}
        {!typed && (
          <button
            ref={field}
            type="button"
            data-libraries={vars ? '' : undefined}
            className={`mvs-fx-field mvs-paint-field${isOpen ? ' is-open' : ''}`}
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            aria-label={`${title} settings`}
            onClick={(e) => {
              if (!isOpen) setTab(linked || boundVar ? 'libraries' : 'custom');
              toggleOpen(e.currentTarget);
            }}
          >
            {boundVar ? (
              <VarChip colour={resolveVariable(vars!.tools.model, boundVar.id, vars!.tools.modes)} />
            ) : (
              <i className="mvs-paint-chip" style={{ background: chip }} aria-hidden="true" />
            )}
            <span className={boundVar ? 'mvs-paint-var' : undefined}>{boundVar ? leafOf(boundVar.name) : text}</span>
            {meta && !boundVar && <em>{meta}</em>}
          </button>
        )}
        {linked && styles && <IconBtn label="Detach style" d={DETACH} onClick={() => styles.onDetach('colour', title === 'Stroke' ? 'stroke' : 'fill')} />}
        {boundVar && <IconBtn label="Detach variable" d={DETACH} onClick={() => vars!.tools.onDetach(vars!.paint, vars!.ids)} />}
        <button
          type="button"
          className="mvs-icon-btn"
          aria-label={hidden ? `Show ${title.toLowerCase()}` : `Hide ${title.toLowerCase()}`}
          aria-pressed={!hidden}
          onClick={onToggle}
        >
          <Eye off={hidden} />
        </button>
        <button
          type="button"
          className="mvs-icon-btn"
          aria-label={`Remove ${title.toLowerCase()}`}
          onClick={() => {
            setOpen(null);
            onRemove();
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M6 12h12" />
          </svg>
        </button>
      </div>
      {open && (
        <div
          ref={popRef}
          className="mvs-fx-pop mvs-paint-pop"
          role="dialog"
          aria-label={`${title} settings`}
          style={{ top: open.top, left: open.left, right: open.right }}
        >
          <div className="mvs-fx-pop-head" onPointerDown={dragByHead}>
            {vars ? (
              // Like Figma's colour picker: Custom (the settings) or Libraries (the file's variables), + makes one.
              <div className="mvs-seg" role="tablist" aria-label={`${title} source`} onPointerDown={(e) => e.stopPropagation()}>
                <button type="button" role="tab" aria-selected={tab === 'custom'} className={tab === 'custom' ? 'is-on' : ''} onClick={() => setTab('custom')}>
                  Custom
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'libraries'}
                  className={tab === 'libraries' ? 'is-on' : ''}
                  onClick={() => setTab('libraries')}
                >
                  Libraries
                </button>
              </div>
            ) : (
              <span className="mvs-paint-pop-title">{title}</span>
            )}
            {vars && (
              <span onPointerDown={(e) => e.stopPropagation()}>
                <IconBtn
                  label="Create style or variable"
                  d="M12 5v14M5 12h14"
                  on={!!creating}
                  onClick={(e) => {
                    if (creating) return setCreating(null);
                    const card = e.currentTarget.closest('.mvs-paint-pop')!.getBoundingClientRect();
                    const top = Math.max(8, Math.min(card.top, window.innerHeight - 300));
                    setCreating(card.left > 340 ? { top, right: window.innerWidth - card.left + 8 } : { top, left: card.right + 8 });
                  }}
                />
              </span>
            )}
            <button type="button" className="mvs-icon-btn" aria-label="Close" onClick={() => setOpen(null)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <div className="mvs-fx-pop-body">
            {vars && tab === 'libraries' ? (
              <VarLibrary
                model={vars.tools.model}
                paint={vars.paint}
                modes={vars.tools.modes}
                current={vars.bound}
                styles={styles && { list: styles.colours, current: linked ?? null, onPick: (id) => styles.onApply('colour', id, vars.paint), tools: styles }}
                onPick={(id) => vars.tools.onBind(id, vars.paint, vars.ids)}
                onEdit={() => {
                  setOpen(null);
                  vars.tools.onOpen();
                }}
              />
            ) : (
              <PickerShelves.Provider value={shelves}>{children}</PickerShelves.Provider>
            )}
          </div>
        </div>
      )}
      {open && vars && creating && (
        <CreateVarPop
          model={vars.tools.model}
          colour={vars.colour}
          at={creating}
          onVariable={(collection, name) => vars.tools.onCreate(vars.paint, collection, name, vars.colour, vars.ids)}
          styleForm={
            styles && (
              <StyleForm
                kind="colour"
                isNew
                start={styles.draft('colour', vars.paint)}
                tools={styles}
                onCreate={(s) => {
                  styles.onCreate('colour', s, vars.paint);
                  setCreating(null);
                }}
              />
            )
          }
          onClose={() => setCreating(null)}
        />
      )}
    </div>
  );
}

/**
 * The effects on the picked art, like Figma's Effects: + adds a drop shadow (they stack), each row is a field with
 * an eye and a −, and clicking a row opens its settings (type dropdown and fields) floating beside the panel.
 */
export function AppliedEffects({
  tools,
  applied,
  title,
  px,
  all,
  vars,
  styles,
  styleOnly,
  only,
  size = [1, 1],
}: {
  tools: Pick<LogoTools, 'run'>;
  applied: LiveEffect[];
  title: string;
  px: number;
  all?: boolean;
  vars?: VarTools;
  /** Effect styles: the four dots, and the linked style in place of the effects it gives. */
  styles?: StyleTools;
  /** The effects are a style's own (only the kinds a style can keep). */
  styleOnly?: boolean;
  /** Only these kinds. */
  only?: Set<string>;
  /** The layer's size, for a blur's angle. */
  size?: [number, number];
}) {
  const linked = styles?.effects.find((s) => s.id === styles.effectStyle);
  /** An effect the linked style gives: the style's row stands for it. */
  const given = (e: LiveEffect) => !!linked && STYLE_EFFECT_KINDS.has(e.kind);
  // The effect whose settings float beside the panel, like Figma's effect popover, and where it sits.
  const [open, setOpen] = useState<{ i: number; n: number; top: number; left?: number; right?: number } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const at = open && open.n === applied.length && open.i < applied.length ? open.i : -1;
  useEffect(() => {
    if (at < 0) return;
    const close = (e: Event) => {
      if (e.type === 'resize') return setOpen(null);
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      // A variable list it opens floats outside it but belongs to it (and takes the Esc first).
      if (e.type === 'keydown' && !styleOnly && document.querySelector('.mvs-var-pop')) return;
      if (e.type === 'pointerdown' && (e.target as Element | null)?.closest?.(styleOnly ? '.mvs-menu-pop' : '.mvs-var-pop, .mvs-menu-pop, .mvs-grad-handles'))
        return;
      if (e.type === 'pointerdown' && ref.current?.contains(e.target as Node)) return;
      // Esc only closes the settings; the shapes stay picked.
      if (e.type === 'keydown') e.stopPropagation();
      setOpen(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('resize', close);
    };
  }, [at, styleOnly]);
  const add = () => {
    const e = fxDefault('soft', px);
    if (e?.kind === 'soft') tools.run('live-soft', { all, x: e.dx, y: e.dy, amount: e.r, color: e.color });
  };
  /** Opens a row's settings beside the panel it's in: left of the right panel, right of a panel on the left. */
  const openAt = (i: number, el: HTMLElement) => {
    if (at === i) return setOpen(null);
    const row = el.getBoundingClientRect();
    const box = (el.closest('.mvs-fx-pop, aside, .mvs-logo-pop') ?? el).getBoundingClientRect();
    const top = Math.max(8, Math.min(row.top - 8, window.innerHeight - 340));
    setOpen(
      box.left > window.innerWidth / 2
        ? { i, n: applied.length, top, right: window.innerWidth - box.left + 8 }
        : { i, n: applied.length, top, left: box.right + 8 },
    );
  };
  const picked = at >= 0 ? applied[at] : null;
  // An effect's colour can follow a colour variable, like Figma's effect colour.
  const slot = (field: ReactNode) =>
    vars && !all ? (
      <VarSlot
        tools={vars}
        scope="effect"
        bound={vars.effectVars[at] ?? null}
        label="Apply variable to effect colour"
        onBind={(id) => vars.onBindEffect(at, id)}
        onDetach={() => vars.onBindEffect(at, null)}
      >
        {field}
      </VarSlot>
    ) : (
      field
    );
  const rows = picked ? effectRows(picked, (effect) => tools.run('live-set', { all, count: at, effect }), slot, size) : null;
  // A progressive blur shows its two ends on the canvas while its settings are open, like Figma's.
  const ends = !styleOnly && !all && !!picked && (picked.kind === 'blur' || picked.kind === 'backdrop') && picked.to !== undefined;
  useEffect(() => {
    if (!ends) return;
    setFxOpen(at);
    return () => void setFxOpen(null);
  }, [ends, at]);
  return (
    <Section
      title={title}
      action={
        <span className="mvs-side-acts">
          {styles && <StylesButton kind="effect" tools={styles} />}
          <button type="button" className="mvs-icon-btn" aria-label="Add effect" onClick={add}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M12 6v12M6 12h12" />
            </svg>
          </button>
        </span>
      }
    >
      <div ref={ref}>
        {linked && styles && <LinkedStyle kind="effect" style={linked} tools={styles} />}
        {applied.some((e) => !isMasking(e) && !given(e)) && (
          <div className="mvs-fx-list">
            {applied.map((e, i) =>
              isMasking(e) || given(e) ? null : (
                <div key={i} className={`mvs-fx-row${e.off ? ' is-off' : ''}`}>
                  <button
                    type="button"
                    className={`mvs-fx-field${i === at ? ' is-open' : ''}`}
                    aria-haspopup="dialog"
                    aria-expanded={i === at}
                    onClick={(ev) => openAt(i, ev.currentTarget)}
                  >
                    <FxIcon name={fxIconOf(e)} />
                    <span>{fxName(e)}</span>
                  </button>
                  <button
                    type="button"
                    className="mvs-icon-btn"
                    aria-label={e.off ? `Show ${fxName(e)}` : `Hide ${fxName(e)}`}
                    aria-pressed={!e.off}
                    onClick={() => tools.run('live-set', { all, count: i, effect: { ...e, off: !e.off } })}
                  >
                    <Eye off={!!e.off} />
                  </button>
                  <button
                    type="button"
                    className="mvs-icon-btn"
                    aria-label={`Remove ${fxName(e)}`}
                    onClick={() => {
                      setOpen(null);
                      tools.run('live-remove', { all, count: i });
                    }}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M6 12h12" />
                    </svg>
                  </button>
                </div>
              ),
            )}
          </div>
        )}
        {picked && open && (
          <div className="mvs-fx-pop" role="dialog" aria-label={`${fxName(picked)} settings`} style={{ top: open.top, left: open.left, right: open.right }}>
            <div className="mvs-fx-pop-head" onPointerDown={dragByHead}>
              <span className="mvs-fx-pop-icon">
                <FxIcon name={fxIconOf(picked)} />
              </span>
              <FxTypeMenu
                effect={picked}
                only={only ?? (styleOnly ? STYLE_EFFECT_KINDS : undefined)}
                onPick={(kind) => {
                  const next = fxDefault(kind, px, picked);
                  if (next) tools.run('live-set', { all, count: at, effect: picked.off ? { ...next, off: true } : next });
                }}
              />
              <button type="button" className="mvs-icon-btn" aria-label="Close" onClick={() => setOpen(null)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            {rows ? <div className="mvs-fx-pop-body">{rows}</div> : <p className="mvs-side-hint mvs-fx-pop-body">No settings for this one.</p>}
          </div>
        )}
      </div>
    </Section>
  );
}

/** Effects (logos): every effect as a tile, grouped; its settings are changed in the right panel's Effects. */
function EffectsPanel({ tools }: { tools: LogoTools }) {
  // New effects start from these; each one's own settings are then changed in the right panel's Effects.
  const settings: FxSettings = { size: 8, color: '#1d1442', count: 6 };
  return (
    <>
      {FX_GROUPS.filter((g) => !g.when || g.when(tools.picked)).map((g) => (
        <Section key={g.title} title={g.title}>
          <div className={`mvs-fx-grid${g.tiles.length === 4 ? ' is-two' : ''}`}>
            {g.tiles.map((t) => (
              <button key={t.label} type="button" className="mvs-fx-tile" onClick={() => tools.run(t.action, t.opts?.(settings))}>
                <FxIcon name={t.icon} />
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </Section>
      ))}
    </>
  );
}

/** A small picture of each one-click look, drawn on the same star. */
const LOOK_STAR = 'M24 6l5.3 11.2 12.2 1.5-9 8.4 2.3 12.1L24 33.3 13.2 39.2l2.3-12.1-9-8.4 12.2-1.5z';
function LookPreview({ look }: { look: 'retro' | 'sticker' | 'badge' | 'neon' }) {
  return (
    <svg width="56" height="56" viewBox="0 0 48 48" aria-hidden="true">
      {look === 'neon' && (
        <defs>
          <filter id="mvs-look-neon" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.4" />
          </filter>
        </defs>
      )}
      {look === 'retro' && (
        <>
          <path d={LOOK_STAR} transform="translate(3 3)" fill="#1d1442" stroke="#1d1442" strokeWidth="3" strokeLinejoin="round" />
          <path d={LOOK_STAR} fill="#f59e0b" stroke="#1d1442" strokeWidth="2.4" strokeLinejoin="round" />
        </>
      )}
      {look === 'sticker' && (
        <>
          <path d={LOOK_STAR} transform="translate(0 1.5)" fill="#000" opacity="0.35" stroke="#000" strokeWidth="6" strokeLinejoin="round" />
          <path d={LOOK_STAR} fill="#ec4899" stroke="#fff" strokeWidth="5" strokeLinejoin="round" />
        </>
      )}
      {look === 'badge' && (
        <>
          <path d={LOOK_STAR} fill="#1d1442" stroke="#1d1442" strokeWidth="9" strokeLinejoin="round" />
          <path d={LOOK_STAR} fill="#fff" stroke="#fff" strokeWidth="4.5" strokeLinejoin="round" />
          <path d={LOOK_STAR} fill="#8b7bff" />
        </>
      )}
      {look === 'neon' && (
        <>
          <path d={LOOK_STAR} fill="#22d3ee" filter="url(#mvs-look-neon)" />
          <path d={LOOK_STAR} fill="#22d3ee" />
        </>
      )}
    </svg>
  );
}

/** One-click looks (logos): each is a few live effects at once, so every part stays editable. */
function LooksPanel({ tools }: { tools: LogoTools }) {
  const looks: { id: 'retro' | 'sticker' | 'badge' | 'neon'; label: string }[] = [
    { id: 'retro', label: 'Retro 3D' },
    { id: 'sticker', label: 'Sticker' },
    { id: 'badge', label: 'Badge' },
    { id: 'neon', label: 'Neon' },
  ];
  return (
    <Section title="Looks">
      <div className="mvs-look-grid">
        {looks.map((l) => (
          <button key={l.id} type="button" className="mvs-look-tile" onClick={() => tools.run('style', { look: l.id })}>
            <LookPreview look={l.id} />
            <span>{l.label}</span>
          </button>
        ))}
      </div>
    </Section>
  );
}

/** Icons for the Shape menu's tiles (same 24px grid and line as the Effects tiles). */
const SHAPE_ICONS: Record<string, string> = {
  arc: 'M4 14c2.5-5 13.5-5 16 0M4 19c2.5-5 13.5-5 16 0M4 14v5M20 14v5',
  arch: 'M4 9c3-4 13-4 16 0v10c-3-4-13-4-16 0z',
  bulge: 'M4 7c3-3 13-3 16 0v10c-3 3-13 3-16 0z',
  flag: 'M4 8c3-3 5 3 8 0s5 3 8 0v9c-3 3-5-3-8 0s-5-3-8 0z',
  wave: 'M3 9.5c3-4 6 4 9 0s6 4 9 0M3 15c3-4 6 4 9 0s6 4 9 0',
  fish: 'M3 12c4-6 11-6 15 0-4 6-11 6-15 0zM18 12l3-3v6z',
  rise: 'M4 10c5 0 11-3 16-6v11c-5 3-11 5-16 5z',
  squeeze: 'M4 5h16M4 19h16M5 5c3 4 3 10 0 14M19 5c-3 4-3 10 0 14',
  inflate: 'M5 5c4-2 10-2 14 0 2 4 2 10 0 14-4 2-10 2-14 0-2-4-2-10 0-14z',
  perspective: 'M7 6h10l3 12H4z',
  skew: 'M8 6h12l-4 12H4z',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  grow: 'M9 9h6v6H9zM4 4h16v16H4z',
  shrink: 'M4 4h16v16H4zM9 9h6v6H9zM4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5',
  each: 'M4 7.5 7.5 4 11 7.5 7.5 11zM13 16.5l3.5-3.5 3.5 3.5-3.5 3.5z',
  spiky: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z',
  round: 'M12 4c3 0 4 2 5 3s3 2 3 5-2 4-3 5-2 3-5 3-4-2-5-3-3-2-3-5 2-4 3-5 2-3 5-3z',
  twist: 'M12 12a2 2 0 1 1 2 2 4 4 0 1 1-4-4 6 6 0 1 1 6 6',
  roughen: 'M3 12l2-3 2 4 2-5 2 6 2-4 2 3 2-3 2 4 2-2',
  symbol: 'M12 3l9 9-9 9-9-9zM12 8l4 4-4 4-4-4z',
  copy: 'M12 3l9 9-9 9-9-9zM12 9v6M9 12h6',
  detach: 'M12 3l9 9-9 9-9-9zM6 6l12 12',
  hue: 'M12 3a9 9 0 1 1-9 9M12 3v4M3 12h4M12 12l5-5',
  opposite: 'M12 3a9 9 0 0 1 0 18zM12 3a9 9 0 0 0 0 18',
  neighbours: 'M8 9a4 4 0 1 1 0 .1M16 9a4 4 0 1 1 0 .1M12 16a4 4 0 1 1 0 .1',
  thirds: 'M12 3v9l7.8 4.5M12 12l-7.8 4.5M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z',
  mono: 'M4 6h16M4 12h12M4 18h8',
  invert: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 3v18M12 8h4M12 12h6M12 16h4',
  grey: 'M4 5h16v14H4zM4 12h16M12 5v14',
  mesh: 'M4 4c5 3 11-3 16 0v16c-5-3-11 3-16 0zM4 12c5 3 11-3 16 0M12 4.5c-2 5 2 10 0 15',
  dots: 'M6 6h.5M12 6h.5M18 6h.5M6 12h.5M12 12h.5M18 12h.5M6 18h.5M12 18h.5M18 18h.5',
  stripes: 'M4 10 10 4M4 16 16 4M4 20 20 4M8 20 20 8M14 20l6-6',
  checks: 'M4 4h16v16H4zM4 4h8v8H4zM12 12h8v8h-8z',
  waves: 'M3 7c3-3 6 3 9 0s6 3 9 0M3 12c3-3 6 3 9 0s6 3 9 0M3 17c3-3 6 3 9 0s6 3 9 0',
  inside: 'M3 3h18v18H3zM7 7l3 3M17 7l-3 3M7 17l3-3M17 17l-3-3',
  outside: 'M9 9h6v6H9zM8 8 4 4M16 8l4-4M8 16l-4 4M16 16l4 4M4 4h3M4 4v3M20 4h-3M20 4v3M4 20h3M4 20v-3M20 20h-3M20 20v-3',
  arrow: 'M4 12h15M14 7l5 5-5 5',
  arrows: 'M5 12h14M9 8l-4 4 4 4M15 8l4 4-4 4',
  dotEnd: 'M4 12h12M19 12a2.5 2.5 0 1 1 0 .1',
  barEnd: 'M4 12h15M19 7v10',
};

function ShapeIcon({ name }: { name: string }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={SHAPE_ICONS[name]} />
    </svg>
  );
}

type ShapeTile = { label: string; icon: string; run: () => void };
function TileGrid({ tiles, two }: { tiles: ShapeTile[]; two?: boolean }) {
  return (
    <div className={`mvs-fx-grid${two ? ' is-two' : ''}`}>
      {tiles.map((t) => (
        <button key={t.label} type="button" className="mvs-fx-tile" onClick={t.run}>
          <ShapeIcon name={t.icon} />
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The Shape menu, like the Effects menu: every action a tile that applies with good defaults (undo to try another).
 * Warp's bend is the one amount kept, above its styles.
 */
function ShapeTiles({ tools, unit, inSymbol }: { tools: LogoTools; unit: number; inSymbol: boolean }) {
  const [bend, setBend] = useState(40);
  const step = Math.max(1, Math.round(unit));
  const transform: ShapeTile[] = [
    { label: 'Skew', icon: 'skew', run: () => tools.run('skew', { x: 15, y: 0 }) },
    { label: 'Grid', icon: 'grid', run: () => tools.run('grid', { cols: 3, rows: 3, gap: Math.round(unit * 4), fit: true }) },
    ...(tools.picked > 1 ? [{ label: 'Turn each', icon: 'each', run: () => tools.run('each', { scale: 100, rotate: 15 }) }] : []),
    { label: 'Grow', icon: 'grow', run: () => tools.onOffset(step, 'miter', true) },
    { label: 'Shrink', icon: 'shrink', run: () => tools.onOffset(-step, 'miter', true) },
  ];
  return (
    <>
      <Section title="Warp">
        <Row label="Bend">
          <NumberField value={bend} suffix="%" min={-100} max={100} step={5} onChange={setBend} />
        </Row>
        <TileGrid tiles={WARP_STYLES.map(([style, name]) => ({ label: name, icon: style, run: () => bend && tools.run('warp', { style, amount: bend }) }))} />
      </Section>
      <Section title="Transform">
        <TileGrid tiles={transform} />
      </Section>
      <Section title="Distort">
        <TileGrid
          tiles={[
            { label: 'Spiky', icon: 'spiky', run: () => tools.run('pucker', { amount: -40 }) },
            { label: 'Round', icon: 'round', run: () => tools.run('pucker', { amount: 40 }) },
            { label: 'Twist', icon: 'twist', run: () => tools.run('twist', { amount: 90 }) },
            { label: 'Roughen', icon: 'roughen', run: () => tools.run('roughen', { amount: 20 }) },
          ]}
          two
        />
      </Section>
      <Section title="Symbol">
        <TileGrid
          tiles={
            inSymbol
              ? [
                  { label: 'Place copy', icon: 'copy', run: () => tools.run('symbol-copy') },
                  { label: 'Detach', icon: 'detach', run: () => tools.run('symbol-detach') },
                ]
              : [{ label: 'Make symbol', icon: 'symbol', run: () => tools.run('symbol') }]
          }
          two
        />
      </Section>
    </>
  );
}

/** The Colour menu, like the Effects and Shape menus: tiles that apply at once (undo to try another). */
function ColourTiles({ tools, colors, hasSel }: { tools: LogoTools; colors: string[]; hasSel: boolean }) {
  // Pattern colour: null is Auto (one that shows on each shape).
  const [color, setColor] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [blend, setBlend] = useState<BlendMode>('normal');
  const pattern = (p: PatternKind) => () => tools.run('pattern', { pattern: p, amount: 0, color: color ?? '' });
  const harmony = (h: Harmony) => () => tools.run('recolour', { harmony: h });
  return (
    <>
      {colors.length > 0 && (
        <Section title="Recolour">
          <div className="mvs-pop-swatches mvs-colour-inuse">
            {colors.slice(0, 12).map((c) => (
              <SwatchPick key={c} value={c} label={`Change ${c}`} onChange={(v) => HEX.test(v) && tools.run('recolour', { map: { [c]: toHex6(v) } })} />
            ))}
          </div>
          <TileGrid
            tiles={[
              { label: 'Shift hue', icon: 'hue', run: () => tools.run('recolour', { harmony: 'shift', amount: 30 }) },
              { label: 'Opposite', icon: 'opposite', run: harmony('complement') },
              { label: 'Neighbours', icon: 'neighbours', run: harmony('analogous') },
              { label: 'Thirds', icon: 'thirds', run: harmony('triad') },
              // One hue needs two colours or more: with one, it's already one hue.
              ...(colors.length > 1 ? [{ label: 'One hue', icon: 'mono', run: harmony('mono') }] : []),
              { label: 'Invert', icon: 'invert', run: harmony('invert') },
              { label: 'Grey', icon: 'grey', run: harmony('gray') },
            ]}
          />
        </Section>
      )}
      {hasSel && (
        <>
          <Section title="Fill">
            <Row label="Pattern">
              {/* Like the panel's colour fields: Auto (dark or white, whichever shows on the shape) or a set colour. */}
              <div className="mvs-colorfield mvs-pattern-colour">
                <ColourSwatch
                  value={color}
                  label="Pick pattern colour"
                  className={`mvs-swatch mvs-swatch--small${color === null ? ' is-auto' : ''}`}
                  onChange={(n) => n.hex && setColor(n.hex)}
                />
                <input
                  key={color ?? 'auto'}
                  className="mvs-field mvs-field--color"
                  defaultValue={color ?? ''}
                  placeholder="Auto"
                  spellCheck={false}
                  aria-label="Pattern colour"
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  onBlur={(e) => {
                    const typed = e.target.value.trim();
                    const v = /^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(typed) ? `#${typed}` : typed;
                    // Empty (or "auto") goes back to Auto; anything else must be a colour.
                    if (!v || v.toLowerCase() === 'auto') setColor(null);
                    else if (HEX.test(v)) setColor(toHex6(v));
                    else e.target.value = color ?? '';
                  }}
                />
              </div>
            </Row>
            <TileGrid
              tiles={[
                { label: 'Mesh', icon: 'mesh', run: () => tools.run('mesh', { colors: ['#8b7bff', '#ff7ab6', '#38bdf8', '#fde047'], amount: 80 }) },
                { label: 'Dots', icon: 'dots', run: pattern('dots') },
                { label: 'Lines', icon: 'stripes', run: pattern('stripes') },
                { label: 'Checks', icon: 'checks', run: pattern('checks') },
                { label: 'Waves', icon: 'waves', run: pattern('waves') },
              ]}
            />
          </Section>
          <Section title="Stroke">
            <TileGrid
              tiles={[
                { label: 'Inside', icon: 'inside', run: () => tools.run('align-inside') },
                { label: 'Outside', icon: 'outside', run: () => tools.run('align-outside') },
                { label: 'Arrow', icon: 'arrow', run: () => tools.run('arrows', { ends: 'end', arrow: 'triangle' }) },
                { label: 'Both ends', icon: 'arrows', run: () => tools.run('arrows', { ends: 'both', arrow: 'triangle' }) },
                { label: 'Dot end', icon: 'dotEnd', run: () => tools.run('arrows', { ends: 'end', arrow: 'circle' }) },
                { label: 'Bar end', icon: 'barEnd', run: () => tools.run('arrows', { ends: 'end', arrow: 'bar' }) },
              ]}
            />
          </Section>
          <Section title="Blend">
            <Row label="Mode">
              <button
                type="button"
                className="mvs-pop-select"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({ x: r.left, y: r.bottom + 4 });
                }}
              >
                <span>{titleCase(blend)}</span>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </Row>
            <ContextMenu
              at={menu}
              onClose={() => setMenu(null)}
              items={BLEND_MODES.map((m) => ({
                label: titleCase(m),
                checked: m === blend,
                onSelect: () => {
                  setBlend(m);
                  tools.run('blend', { blend: m });
                },
              }))}
            />
          </Section>
        </>
      )}
    </>
  );
}

/** One top-bar group's panel: the sections for it that fit what's picked. */
export function LogoGroupPanel({ group, tools, doc, ids }: { group: LogoGroup; tools: LogoTools | null; doc: SvgDoc; ids: number[] }) {
  if (!tools) return null;
  const hasSel = ids.length > 0;
  const [, , vw] = viewBoxOf(doc);
  const unit = vw <= 64 ? 1 : vw / 24;
  const pick = <p className="mvs-side-hint mvs-logo-pop-empty">Pick a shape first.</p>;
  switch (group) {
    case 'looks':
      return hasSel ? <LooksPanel tools={tools} /> : pick;
    case 'effects':
      return hasSel ? <EffectsPanel tools={tools} /> : pick;
    case 'shape':
      return hasSel ? (
        <>
          {tools.picked > 1 && <CombineSection tools={tools} />}
          {ids.length === 2 && ids.some((id) => textOf(doc.nodes[id])) && (
            <Section title="Type on a path">
              <button type="button" className="mvs-side-btn" onClick={() => tools.run('text-path')}>
                Put text on the path
              </button>
            </Section>
          )}
          <ShapeTiles tools={tools} unit={unit} inSymbol={!!symbolOf(doc, ids)} />
          {tools.picked > 1 && <BrushSection tools={tools} />}
        </>
      ) : (
        pick
      );
    case 'colour':
      return (
        <>
          <ColourTiles tools={tools} colors={logoColors(doc.source)} hasSel={hasSel} />
        </>
      );
    case 'checks':
      return <ChecksSection source={doc.source} />;
  }
}

/** A colour square that opens the picker: for rows of colours where a full field won't fit. */
function SwatchPick({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <ColourSwatch value={value} className="mvs-pop-swatch" label={label} onChange={(n) => n.hex && onChange(n.hex)} />;
}

const titleCase = (m: string) => m.replace('-', ' ').replace(/^./, (c) => c.toUpperCase());

/** Brushes along a path: the picked open line is the path, the other picked shapes the brush. */
function BrushSection({ tools }: { tools: LogoTools }) {
  const [count, setCount] = useState(8);
  return (
    <Section title="Along a path">
      <Row label="Copies">
        <NumberField value={count} min={1} max={200} step={1} onChange={(v) => setCount(Math.round(v))} />
        <button type="button" className="mvs-side-btn" onClick={() => tools.run('brush', { brush: 'scatter', count })}>
          Scatter
        </button>
      </Row>
      <div className="mvs-side-actions mvs-side-actions--two">
        <button type="button" className="mvs-side-btn" onClick={() => tools.run('brush', { brush: 'pattern' })}>
          Pattern brush
        </button>
        <button type="button" className="mvs-side-btn" onClick={() => tools.run('brush', { brush: 'art' })}>
          Art brush
        </button>
      </div>
    </Section>
  );
}

/** Figma's mirroring for a point's two curve handles, as three pictures; greyed for a point without two handles. */
function MirrorPicker({ value, onChange }: { value: Mirroring | null; onChange: (value: Mirroring) => void }) {
  const options: { key: Mirroring; label: string; lines: string; dots: [number, number][] }[] = [
    {
      key: 'none',
      label: 'No mirroring',
      lines: 'M12 8L5 12M12 8l6-3',
      dots: [
        [4, 12.5],
        [19, 4.5],
      ],
    },
    {
      key: 'angle',
      label: 'Mirror angle',
      lines: 'M7 8h12',
      dots: [
        [6, 8],
        [20, 8],
      ],
    },
    {
      key: 'length',
      label: 'Mirror angle and length',
      lines: 'M5 8h14',
      dots: [
        [4, 8],
        [20, 8],
      ],
    },
  ];
  return (
    <div className="mvs-seg mvs-seg--mirror" role="radiogroup" aria-label="Mirroring">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          aria-label={o.label}
          title={o.label}
          disabled={value === null}
          className={value === o.key ? 'is-on' : ''}
          onClick={() => value !== o.key && onChange(o.key)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d={o.lines} />
            <path d="M4 20c1-7 4-10.5 8-10.5S19 13 20 20" opacity="0.55" />
            <circle cx="12" cy="8" r="2" fill="currentColor" stroke="none" />
            {o.dots.map(([cx, cy]) => (
              <circle key={cx} cx={cx} cy={cy} r="1.4" fill="currentColor" stroke="none" />
            ))}
          </svg>
        </button>
      ))}
    </div>
  );
}

export function Segmented({ value, options, labels, onChange }: { value: string; options: string[]; labels: string[]; onChange: (value: string) => void }) {
  return (
    <div className="mvs-seg" role="radiogroup">
      {options.map((o, i) => (
        <button key={o} type="button" role="radio" aria-checked={value === o} className={value === o ? 'is-on' : ''} onClick={() => value !== o && onChange(o)}>
          {labels[i]}
        </button>
      ))}
    </div>
  );
}

function AddRemove({ kind, label, onClick }: { kind: 'add' | 'remove'; label: string; onClick: () => void }) {
  return (
    <button type="button" className="mvs-icon-btn" onClick={onClick} aria-label={label}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        {kind === 'add' ? <path d="M12 5v14M5 12h14" /> : <path d="M5 12h14" />}
      </svg>
    </button>
  );
}

function CopyBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="mvs-icon-btn" onClick={onClick} aria-label="Copy">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <rect x="8" y="8" width="12" height="12" rx="2.5" />
        <path d="M16 4H6.5A2.5 2.5 0 004 6.5V16" />
      </svg>
    </button>
  );
}

function CodeLines({ lines, wrap }: { lines: string[]; wrap?: boolean }) {
  return (
    <ol className={`mvs-lines mvs-mono${wrap ? ' is-wrap' : ''}`}>
      {lines.map((line, i) => {
        // "name: value;" lines get a soft colour for the name, like a code editor.
        const m = /^([\w-]+)(:\s)(.*?)(;?)$/.exec(line);
        return (
          <li key={i}>
            {m ? (
              <span>
                <span className="mvs-tok-prop">{m[1]}</span>
                <span className="mvs-tok-punct">{m[2]}</span>
                <span className="mvs-tok-value">{m[3]}</span>
                <span className="mvs-tok-punct">{m[4]}</span>
              </span>
            ) : (
              line
            )}
          </li>
        );
      })}
    </ol>
  );
}

/* --------------------------------------------------------------- helpers */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const numOr = (v: string, fallback: number) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
};

function AlignIcon({ d }: { d: string }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

const ALIGNS: { how: Align; label: string; icon: ReactNode }[] = [
  { how: 'left', label: 'Align left', icon: <AlignIcon d="M5 5v14M10.5 9.5h7a2 2 0 012 2v1a2 2 0 01-2 2h-7a2 2 0 01-2-2v-1a2 2 0 012-2z" /> },
  { how: 'hcenter', label: 'Align centre', icon: <AlignIcon d="M12 5v4.5M12 14.5V19M8.5 9.5h7a2 2 0 012 2v1a2 2 0 01-2 2h-7a2 2 0 01-2-2v-1a2 2 0 012-2z" /> },
  { how: 'right', label: 'Align right', icon: <AlignIcon d="M19 5v14M6.5 9.5h7a2 2 0 012 2v1a2 2 0 01-2 2h-7a2 2 0 01-2-2v-1a2 2 0 012-2z" /> },
  { how: 'top', label: 'Align top', icon: <AlignIcon d="M5 5h14M11.5 8.5h1a2 2 0 012 2v7a2 2 0 01-2 2h-1a2 2 0 01-2-2v-7a2 2 0 012-2z" /> },
  { how: 'vcenter', label: 'Align middle', icon: <AlignIcon d="M5 12h4.5M14.5 12H19M11.5 6.5h1a2 2 0 012 2v7a2 2 0 01-2 2h-1a2 2 0 01-2-2v-7a2 2 0 012-2z" /> },
  { how: 'bottom', label: 'Align bottom', icon: <AlignIcon d="M5 19h14M11.5 4.5h1a2 2 0 012 2v7a2 2 0 01-2 2h-1a2 2 0 01-2-2v-7a2 2 0 012-2z" /> },
];

/** Named like the Layers panel: one shape or a whole group shows its layer name ("House"), a mix shows a count. */
function layerTitle(doc: SvgDoc, ids: number[], picked?: number): string {
  const layer = selectedLayer(doc, ids, picked);
  return layer ? (layerNames(doc).get(layer.id) ?? cap(layer.tag)) : `${ids.length} elements`;
}

/** The adjustments a change actually moved (against what the card showed). */
function diffAdjust(shown: ImageAdjust, next: ImageAdjust): Partial<ImageAdjust> {
  return Object.fromEntries(ADJUST_KEYS.filter((k) => shown[k] !== next[k]).map((k) => [k, next[k]]));
}

/** Figma's Scale tool panel: type a percentage and the picked layers grow or shrink, their whole look with them. */
function ScaleSection({ onScale }: { onScale: (k: number) => void }) {
  const [pct, setPct] = useState(100);
  return (
    <Section title="Scale">
      <Row label="Scale">
        <NumberField value={pct} suffix="%" min={1} max={10000} onChange={(v) => setPct(Math.max(1, v))} />
        <button
          type="button"
          className="mvs-side-btn"
          disabled={pct === 100}
          onClick={() => {
            onScale(pct / 100);
            setPct(100);
          }}
        >
          Apply
        </button>
      </Row>
    </Section>
  );
}

/** A pick from a short list, in the app's menu style (like the Mask menu). */
type PickItem<T extends string> = { value: T; label: string } | { sep: true };
function PickMenu<T extends string>({ label, value, items, onPick }: { label: string; value: T; items: PickItem<T>[]; onPick: (v: T) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        type="button"
        className="mvs-field mvs-field--wide mvs-font-pick"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label={label}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        <span>{items.find((it): it is { value: T; label: string } => 'value' in it && it.value === value)?.label}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>
      <ContextMenu
        at={menu}
        items={items.map((it): MenuItem =>
          'sep' in it ? { kind: 'separator' } : { label: it.label, checked: it.value === value, onSelect: () => onPick(it.value) },
        )}
        onClose={() => setMenu(null)}
      />
    </>
  );
}

/**
 * Under a square grid whose size doesn't split the area evenly: says what's left at the edge and offers the nearest
 * sizes that fit, one click each.
 */
function GridFitHint({ g, width, height, onPick }: { g: LayoutGrid; width: number; height: number; onPick: (size: number) => void }) {
  if (g.kind !== 'grid') return null;
  const area = gridArea(g, [0, 0, width, height]);
  if (gridFits(g.size, area)) return null;
  const sizes = evenSizes(Math.round(area[2] * 1000) / 1000, Math.round(area[3] * 1000) / 1000, g.size);
  const left = Math.round((area[2] % g.size) * 100) / 100;
  return (
    <Row label="">
      <div className="mvs-grid-fit">
        <span>
          {left ? `${left} px left over.` : 'Strip left over.'}
          {sizes.length > 0 && ' Fits:'}
        </span>
        {sizes.map((n) => (
          <button key={n} type="button" className="mvs-var-lib-open" onClick={() => onPick(n)}>
            {n}
          </button>
        ))}
      </div>
    </Row>
  );
}

/** A labelled checkbox row. */
function CheckRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label="">
      <label className="mvs-check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
    </Row>
  );
}

/**
 * Layout grids on an artboard, for building icons and logos: Grid (modules, every Nth line bold), Divide (columns,
 * rows, diagonals), Golden (ratio lines, circles, spiral), Radial (rings or polygons, spokes), Angled (a 30°, 45° or
 * 60° lattice, with cross lines for triangle and isometric grids) or Type lines (for a wordmark). Each has an inset
 * (live area), colour, weight, solid or dashed line and snapping; + adds one, or a preset.
 */
/** Layout guide styles (Figma's): sets of grids kept with the file, and the one this artboard uses. */
export type GridStyleTools = {
  list: GridStyle[];
  linked: GridStyle | null;
  onCreate: () => void;
  onApply: (id: string) => void;
  /** This artboard's grids become the style's, in every artboard that uses it. */
  onUpdate: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDetach: () => void;
  onDelete: (id: string) => void;
};

function LayoutGridSection({
  list,
  width,
  height,
  onApplyAll,
  onChange,
  styles,
}: {
  styles?: GridStyleTools;
  list: LayoutGrid[];
  width: number;
  height: number;
  onApplyAll?: (list: LayoutGrid[]) => void;
  onChange: (list: LayoutGrid[], key: string | null) => void;
}) {
  const put = (i: number, next: LayoutGrid, key: string | null = null) =>
    onChange(
      list.map((g, k) => (k === i ? next : g)),
      key,
    );
  const num = (i: number, g: LayoutGrid, field: string, v: number) => put(i, { ...g, [field]: Math.max(0, v) } as LayoutGrid, `layout:${i}:${field}`);
  // + opens a menu: a grid of any type, or a ready-made set (presets add on top of what's there).
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  const [styleMenu, setStyleMenu] = useState<{ x: number; y: number } | null>(null);
  const styleItems: MenuItem[] = styles
    ? [
        ...styles.list.map((s) => ({ label: s.name, checked: styles.linked?.id === s.id, onSelect: () => styles.onApply(s.id) })),
        { kind: 'separator' as const },
        { label: 'Create style', onSelect: styles.onCreate, disabled: !list.length || !!styles.linked },
        ...(styles.list.length
          ? [
              {
                label: 'Update style',
                onSelect: () => {},
                disabled: !list.length || !!styles.linked,
                items: styles.list.map((s) => ({ label: s.name, onSelect: () => styles.onUpdate(s.id) })),
              },
              { label: 'Delete style', onSelect: () => {}, items: styles.list.map((s) => ({ label: s.name, onSelect: () => styles.onDelete(s.id) })) },
            ]
          : []),
      ]
    : [];
  const addItems: MenuItem[] = [
    ...GRID_KINDS.map((k) => ({ label: k.label, onSelect: () => onChange([...list, defaultLayout(k.kind, width)], null) })),
    { kind: 'separator' as const },
    {
      label: 'Presets',
      onSelect: () => {},
      items: layoutPresets(width, height).map((p) => ({ label: p.label, onSelect: () => onChange([...list, ...p.grids], null) })),
    },
  ];
  const count = (i: number, g: LayoutGrid, field: string, v: number, lo: number, hi: number) =>
    put(i, { ...g, [field]: Math.round(clamp(v, lo, hi)) } as LayoutGrid, `layout:${i}:${field}`);
  return (
    <Section
      title="Layout grid"
      action={
        <span className="mvs-side-acts">
          {styles && (list.length > 0 || styles.list.length > 0) && (
            <IconBtn
              label="Layout grid styles"
              d={VAR_ICON}
              on={!!styleMenu}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setStyleMenu(styleMenu ? null : { x: r.right - 200, y: r.bottom + 4 });
              }}
            />
          )}
          <ContextMenu at={styleMenu} items={styleItems} onClose={() => setStyleMenu(null)} />
          {!styles?.linked && (
            <button
              type="button"
              className="mvs-icon-btn"
              aria-label="Add layout grid"
              aria-haspopup="menu"
              aria-expanded={!!addMenu}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setAddMenu(addMenu ? null : { x: r.right - 200, y: r.bottom + 4 });
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                <path d="M12 6v12M6 12h12" />
              </svg>
            </button>
          )}
          <ContextMenu at={addMenu} items={addItems} onClose={() => setAddMenu(null)} />
        </span>
      }
    >
      {styles?.linked && (
        <div className="mvs-layout-style">
          <TypedField key={styles.linked.id} label="Layout grid style name" value={styles.linked.name} onKeep={(v) => styles.onRename(styles.linked!.id, v)} />
          <IconBtn label="Detach style" d={DETACH} onClick={styles.onDetach} />
        </div>
      )}
      {(styles?.linked ? [] : list).map((g, i) => (
        <div key={i} className={`mvs-layout-item${g.off ? ' is-off' : ''}${i === list.length - 1 ? ' is-last' : ''}`}>
          <div className="mvs-layout-head">
            <PickMenu
              label="Layout grid type"
              value={g.kind}
              items={GRID_KINDS.map((k) => ({ value: k.kind, label: k.label }))}
              onPick={(kind) => put(i, defaultLayout(kind, width, g))}
            />
            <button
              type="button"
              className="mvs-icon-btn"
              aria-label={g.off ? 'Show layout grid' : 'Hide layout grid'}
              aria-pressed={!g.off}
              onClick={() => put(i, { ...g, off: !g.off })}
            >
              <Eye off={!!g.off} />
            </button>
            <button
              type="button"
              className="mvs-icon-btn"
              aria-label="Remove layout grid"
              onClick={() =>
                onChange(
                  list.filter((_, k) => k !== i),
                  null,
                )
              }
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                <path d="M6 12h12" />
              </svg>
            </button>
          </div>
          {g.kind === 'grid' && (
            <>
              <Row label="Size">
                <NumberField value={g.size} min={0.1} onChange={(v) => put(i, { ...g, size: Math.max(0.1, v) }, `layout:${i}:size`)} />
              </Row>
              <GridFitHint g={g} width={width} height={height} onPick={(size) => put(i, { ...g, size })} />
              <CheckRow label="From centre" checked={g.centred} onChange={(centred) => put(i, { ...g, centred })} />
              <Row label="Bold every">
                <NumberField value={g.major} min={0} max={100} onChange={(v) => count(i, g, 'major', v, 0, 100)} />
              </Row>
            </>
          )}
          {g.kind === 'keyline' && (
            <>
              <Row label="Circle">
                <NumberField value={g.circle} suffix="/24" min={0} max={24} onChange={(v) => put(i, { ...g, circle: clamp(v, 0, 24) }, `layout:${i}:circle`)} />
              </Row>
              <Row label="Square">
                <NumberField value={g.square} suffix="/24" min={0} max={24} onChange={(v) => put(i, { ...g, square: clamp(v, 0, 24) }, `layout:${i}:square`)} />
              </Row>
              <Row label="Corners">
                <NumberField value={g.corner} min={0} onChange={(v) => num(i, g, 'corner', v)} />
              </Row>
              <CheckRow label="Upright and wide" checked={g.rects} onChange={(rects) => put(i, { ...g, rects })} />
            </>
          )}
          {g.kind === 'divide' && (
            <>
              <Row label="Columns">
                <NumberField value={g.cols} min={1} max={64} onChange={(v) => count(i, g, 'cols', v, 1, 64)} />
              </Row>
              <Row label="Rows">
                <NumberField value={g.rows} min={1} max={64} onChange={(v) => count(i, g, 'rows', v, 1, 64)} />
              </Row>
              <CheckRow label="Centre lines" checked={g.center} onChange={(center) => put(i, { ...g, center })} />
              <CheckRow label="Diagonals" checked={g.diagonals} onChange={(diagonals) => put(i, { ...g, diagonals })} />
            </>
          )}
          {g.kind === 'golden' && (
            <>
              <Row label="Ratio">
                <PickMenu
                  label="Ratio"
                  value={g.ratio}
                  items={RATIOS.map((r) => ({ value: r.ratio, label: r.label }))}
                  onPick={(ratio) => put(i, { ...g, ratio })}
                />
              </Row>
              <Row label="Circles">
                <NumberField value={g.circles} min={0} max={12} onChange={(v) => count(i, g, 'circles', v, 0, 12)} />
              </Row>
              <CheckRow label="Ratio lines" checked={g.lines} onChange={(lines) => put(i, { ...g, lines })} />
              <CheckRow label="Spiral and squares" checked={g.spiral} onChange={(spiral) => put(i, { ...g, spiral })} />
              {g.spiral && (
                <Row label="Flip">
                  <div className="mvs-seg" role="group" aria-label="Flip spiral">
                    <button type="button" aria-pressed={g.flipX} className={g.flipX ? 'is-on' : ''} onClick={() => put(i, { ...g, flipX: !g.flipX })}>
                      Across
                    </button>
                    <button type="button" aria-pressed={g.flipY} className={g.flipY ? 'is-on' : ''} onClick={() => put(i, { ...g, flipY: !g.flipY })}>
                      Up–down
                    </button>
                  </div>
                </Row>
              )}
            </>
          )}
          {g.kind === 'radial' && (
            <>
              <Row label="Rings">
                <NumberField value={g.rings} min={0} max={32} onChange={(v) => count(i, g, 'rings', v, 0, 32)} />
              </Row>
              <Row label="Spokes">
                <NumberField value={g.spokes} min={0} max={72} onChange={(v) => count(i, g, 'spokes', v, 0, 72)} />
              </Row>
              <Row label="Rotate">
                <NumberField
                  value={g.rotate}
                  suffix="°"
                  min={-360}
                  max={360}
                  onChange={(v) => put(i, { ...g, rotate: clamp(v, -360, 360) }, `layout:${i}:rotate`)}
                />
              </Row>
              {g.spokes >= 3 && <CheckRow label="Polygon rings" checked={g.polygon} onChange={(polygon) => put(i, { ...g, polygon })} />}
            </>
          )}
          {g.kind === 'angled' && (
            <>
              <Row label="Angle">
                <Segmented
                  value={String(g.angle)}
                  options={['30', '45', '60']}
                  labels={['30°', '45°', '60°']}
                  onChange={(v) => put(i, { ...g, angle: Number(v) })}
                />
              </Row>
              <Row label="Spacing">
                <NumberField value={g.size} min={0.1} onChange={(v) => put(i, { ...g, size: Math.max(0.1, v) }, `layout:${i}:size`)} />
              </Row>
              <Row label="Cross">
                <PickMenu
                  label="Cross lines"
                  value={g.cross}
                  items={[
                    { value: 'none', label: 'None' },
                    { value: 'horizontal', label: 'Horizontal (triangles)' },
                    { value: 'vertical', label: 'Vertical (isometric)' },
                  ]}
                  onPick={(cross) => put(i, { ...g, cross })}
                />
              </Row>
            </>
          )}
          {g.kind === 'type' && (
            <>
              <Row label="Baseline">
                <NumberField value={g.baseline} min={0} onChange={(v) => num(i, g, 'baseline', v)} />
              </Row>
              <Row label="Ascender">
                <NumberField value={g.ascender} min={0} onChange={(v) => num(i, g, 'ascender', v)} />
              </Row>
              <Row label="Cap height">
                <NumberField value={g.capHeight} min={0} onChange={(v) => num(i, g, 'capHeight', v)} />
              </Row>
              <Row label="x-height">
                <NumberField value={g.xHeight} min={0} onChange={(v) => num(i, g, 'xHeight', v)} />
              </Row>
              <Row label="Descender">
                <NumberField value={g.descender} min={0} onChange={(v) => num(i, g, 'descender', v)} />
              </Row>
              <Row label="Overshoot">
                <NumberField value={g.overshoot} min={0} onChange={(v) => num(i, g, 'overshoot', v)} />
              </Row>
            </>
          )}
          <Row label="Inset">
            <NumberField value={g.inset} min={0} onChange={(v) => put(i, { ...g, inset: Math.max(0, v) }, `layout:${i}:inset`)} />
          </Row>
          <Row label="Colour">
            {/* Colour and opacity side by side, laid out like a shadow's (the hex keeps its room). */}
            <div className="mvs-shadow-colour">
              <ColorField bare value={g.color} auto={false} onChange={(v) => HEX.test(v) && put(i, { ...g, color: toHex6(v) }, `layout:${i}:color`)} />
              <NumberField
                value={Math.round(g.opacity * 100)}
                suffix="%"
                min={0}
                max={100}
                onChange={(v) => put(i, { ...g, opacity: clamp(v, 0, 100) / 100 }, `layout:${i}:opacity`)}
              />
            </div>
          </Row>
          <Row label="Weight">
            <NumberField
              value={g.weight}
              suffix="px"
              min={0.5}
              max={8}
              step={0.5}
              onChange={(v) => put(i, { ...g, weight: clamp(v, 0.5, 8) }, `layout:${i}:weight`)}
            />
          </Row>
          <Row label="Line">
            <Segmented
              value={g.dashed ? 'dashed' : 'solid'}
              options={['solid', 'dashed']}
              labels={['Solid', 'Dashed']}
              onChange={(v) => put(i, { ...g, dashed: v === 'dashed' })}
            />
          </Row>
          <CheckRow label="Snap to grid" checked={g.snap} onChange={(snap) => put(i, { ...g, snap })} />
        </div>
      ))}
      {onApplyAll && list.length > 0 && (
        // An icon set shares one grid: copy these grids to every other artboard on the page.
        <div className="mvs-side-actions mvs-layout-all">
          <button type="button" className="mvs-side-btn" onClick={() => onApplyAll(list)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="8" height="8" rx="1.5" />
              <rect x="13" y="3" width="8" height="8" rx="1.5" />
              <rect x="3" y="13" width="8" height="8" rx="1.5" />
              <rect x="13" y="13" width="8" height="8" rx="1.5" />
            </svg>
            Use on all artboards
          </button>
        </div>
      )}
    </Section>
  );
}
