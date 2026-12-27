'use client';

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { dragByHead } from './popDrag';
import {
  alignNodes,
  distributeNodes,
  listColors,
  moveHandleIn,
  replaceColor,
  localBox,
  rotateNodes,
  rotOf,
  setLocalSize,
  selectedLayer,
  selectionBounds,
  setAttrsOn,
  setSize,
  resizeArtboardPx,
  fitArtboard,
  setSelectionBox,
  type Align,
} from '@/lib/studio/edit';
import { fmt } from '@/lib/studio/pathData';
import { exportSvg } from '@/lib/studio/share';
import { ARC_ATTR, arcOf, shapeHandles } from '@/lib/studio/shapes';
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
import { Eye, layerNames } from './LayersPanel';
import { alignPoints, canRound, roundedCorner, roundPoints } from '@/lib/studio/points';
import {
  ADJUST_KEYS,
  IMAGE_MODES,
  imageFillOf,
  NO_ADJUST,
  updateImageFill,
  type AdjustKey,
  type ImageChange,
  type ImageAdjust,
  type ImageFill,
  type ImageMode,
} from '@/lib/studio/imageFill';
import { addFillLayer, fillLayers, moveFillLayer, removeFillLayer, setFillLayer, type FillLayer } from '@/lib/studio/fills';
import { DEFAULT_GRADIENT, GRADIENT_KINDS, gradientOf, setGradient, setSpiky, spikyOf, stopColourAt, stopOpacityAt, type Gradient } from '@/lib/studio/logo';
import { FontPicker, localFamilies } from './FontPicker';
import { ARTBOARD_GROUPS } from './ArtboardPresets';
import { familyGuess, fontsByIds, knownFont, parseWebFont, styleName, webFontId, type WebFont } from '@/lib/studio/fonts';
import {
  addFontFile,
  listFonts,
  LOGO_FONTS,
  removeFont,
  textFrame,
  textOf,
  type LogoFont,
  type LogoText,
  type TextAlign,
  type TextCase,
  type TextDecoration,
  type TextVAlign,
} from '@/lib/studio/text';
import type { Reference } from '@/lib/studio/reference';
import type { TraceDetail, TraceOptions } from '@/lib/studio/trace';
import type { Distort, Pathfinder } from '@/lib/studio/pathfx';
import { BOOL_OFF_ATTR, boolGroupOf, paintTargetsOf } from '@/lib/studio/boolLive';
import { LIVE_ATTR, liveGroupOf, parseLive, WARP_STYLES, type LiveEffect, type WarpStyle } from '@/lib/studio/warp';
import { exportFromSource } from '@/lib/studio/share';
import { symbolOf } from '@/lib/studio/symbols';
import { unlinkChangedPicture, type ColourStyle, type EffectStyle, type Paint, type StyleFill, type TextStyle } from '@/lib/studio/styles';
import { RenameLabel } from './RenameLabel';
import { addArrowheads, BLEND_MODES, logoColors, type ArrowStyle, type BlendMode, type BrushMode, type Harmony, type PatternKind } from '@/lib/studio/paint';
import { setPaintOpen } from './paintEditing';
import { ContextMenu, type MenuItem } from './MenuBar';
import { ApplyVarButton, CreateVarPop, DETACH, IconBtn, LayerModesSection, VarChip, VariablesSection, VarLibrary, VarSlot, type VarTools } from './VariablesUI';
import {
  boundVariable,
  cssName,
  joinColour,
  leafOf,
  NUMBER_SCOPE,
  resolveVariable,
  selectionColours,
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
  onChoose: (ids: number | number[]) => void;
  /** Back to the picture's own pixel size and shape. */
  onResetSize: (id: number) => void;
  /** Crop on the canvas (Figma's crop mode); null ends it. `layer`: a picture in the shape's fill stack, by place. */
  onCrop: (id: number | null, layer?: number | null) => void;
  cropping: number | null;
  croppingLayer: number | null;
  /** Saves the picture itself as a PNG. */
  onExport: (id: number) => void;
  /** Image Trace: the picture layer becomes vector shapes on top of it (the picture is hidden). */
  onTrace: (id: number, opts: TraceOptions) => void;
  tracing: boolean;
};

type Props = {
  /** Gives every other artboard on the page this artboard's layout grids (one undo step); absent with one artboard. */
  onLayoutToAll?: (grids: LayoutGrid[], width: number) => void;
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
  componentList?: { key: string; name: string; where: string }[];
  onInsertComponent?: (key: string) => void;
  /** Colour and text styles, like Figma's. */
  styles?: StyleTools;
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
  onText: (id: number, text: LogoText) => void;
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
        props.artboards ? (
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
 * `onKind` is left out when the kind can't change (no saved file): then only Icon and Code show.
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
  place,
  logo,
  picture,
  variants,
  styles,
  variables,
  component,
  componentList,
  onInsertComponent,
  images,
  layerExport,
  scaleBy,
  onLayoutToAll,
}: Props) {
  const root = doc.root;
  const hasSel = selection.ids.length > 0;
  // Selection colours shows a few, like Figma's "See all": hundreds of colour rows (a traced or pasted drawing)
  // redrew on every frame of a drag.
  const [allColours, setAllColours] = useState(false);
  // Pictures have no paint of their own: no Fill or Stroke for them (Figma's image layers show the picture instead).
  const allImages = hasSel && selection.ids.every((id) => doc.nodes[id]?.tag === 'image');
  // A boolean group picked whole paints as one, like Figma's: its Fill, Stroke and effects are the shape its result
  // takes its look from.
  // Picked with other shapes, the group and the others all take the change.
  const boolG = hasSel ? boolGroupOf(doc, selection.ids) : null;
  const paint = hasSel ? paintTargetsOf(doc, selection.ids) : { ids: [], groups: [], loose: [] };
  const boolWhole = paint.groups.length > 0;
  const paintIds = boolWhole ? paint.ids : selection.ids;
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
  const title = !hasSel ? 'Icon' : layerTitle(doc, selection.ids);

  // One turned shape: its own width, height and angle, like Figma's.
  const turned = selection.ids.length === 1 && !selection.point ? localBox(doc, selection.ids[0]) : null;
  // The angle shown: one shape's own (kept on it); several shapes count from when they were picked.
  const selKey = selection.ids.join(',');
  const ownAngle = selection.ids.length === 1 ? rotOf(doc.nodes[selection.ids[0]]) : null;
  const [rotation, setRotation] = useState({ key: selKey, deg: 0, base: '', out: '' });
  // The corner radius being typed or scrubbed for the picked points, and the file it rounds from.
  const [round, setRound] = useState<{ key: string; base: string; out: string; r: number; refs: { id: number; key: string }[] } | null>(null);
  // A drag on the canvas (or undo) since the last typed angle starts afresh from the file as it is now.
  const sameRun = rotation.key === selKey && rotation.out === doc.source && !!rotation.base;
  const deg = ownAngle !== null ? Math.round(ownAngle * 100) / 100 : sameRun ? rotation.deg : 0;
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
  const setBox = (field: 'x' | 'y' | 'w' | 'h', value: number) => {
    if (!box) return;
    // A turned shape: W and H are its own, like Figma's.
    if (turned && (field === 'w' || field === 'h')) {
      const id = selection.ids[0];
      apply((src) => setLocalSize(src, id, field === 'w' ? value : turned.w, field === 'h' ? value : turned.h), `box:${field}`);
      return;
    }
    const now = { x: box[0], y: box[1], w: box[2] - box[0], h: box[3] - box[1] };
    apply((src) => setSelectionBox(src, selection.ids, { ...now, [field]: field === 'w' || field === 'h' ? Math.max(0, value) : value }), `box:${field}`);
  };

  // Independent corners (a rectangle's own radius per corner), read from the first picked rectangle.
  const firstRect = targets.map((id) => doc.nodes[id]).find((n) => n?.tag === 'rect');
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
  const paintRows = (prop: 'fill' | 'stroke') => {
    // Logos: a solid colour or a gradient, like Illustrator's fill types.
    const grad = gradientOf(doc, doc.nodes[selection.ids[0]], prop);
    if (!logo && !grad) return null;
    const solid = grad ? null : prop === 'fill' ? fill : stroke;
    const base: Gradient = grad ?? {
      ...DEFAULT_GRADIENT,
      stops:
        solid && solid !== MIXED && solid !== 'currentColor' && solid !== 'black'
          ? [{ offset: 0, color: solid }, DEFAULT_GRADIENT.stops[1]]
          : DEFAULT_GRADIENT.stops,
    };
    const put = (g: Gradient | null, key: string | null = null) => apply((src) => setGradient(src, selection.ids, g, prop), key);
    // A colour typed into a stop unlinks it from its variable, like Figma.
    const stop = (i: number, color: string, key: string | null) =>
      put({ ...base, stops: base.stops.map((st, k) => (k === i ? { ...st, color, var: undefined } : st)) }, key ? `grad:${prop}:${i}` : null);
    const linkStop = (i: number, id: string | null) => put({ ...base, stops: base.stops.map((st, k) => (k === i ? { ...st, var: id ?? undefined } : st)) });
    const stopSlot = (i: number, field: ReactNode) =>
      variables && grad ? (
        <VarSlot
          tools={variables}
          scope="fill"
          bound={grad.stops[i]?.var ?? null}
          label="Apply variable to gradient stop"
          onBind={(id) => linkStop(i, id)}
          onDetach={() => linkStop(i, null)}
        >
          {field}
        </VarSlot>
      ) : (
        field
      );
    return (
      <>
        <Row label="Type">
          <PaintTypePick
            value={grad ? grad.kind : 'solid'}
            image={prop === 'fill' && !!images}
            onChange={(v) => (v === 'image' ? images?.onChoose(paintIds) : put(v === 'solid' ? null : { ...base, kind: v }))}
          />
        </Row>
        {grad && (
          <>
            {/* Figma's stop bar: drag a stop along it, click the bar to add one; the list below edits each. */}
            <GradientStops
              grad={grad}
              onChange={(stops, key) => put({ ...grad, stops }, key ? `grad:${prop}:${key}` : null)}
              onRotate={grad.kind === 'radial' ? undefined : () => put({ ...grad, angle: (grad.angle + 90) % 360 })}
              colour={(i) => stopSlot(i, <ColorField value={grad.stops[i]?.color ?? '#000000'} auto={false} onChange={(v, key) => stop(i, v, key)} />)}
            />
            {grad.kind !== 'radial' && (
              <Row label="Angle">
                <NumberField value={grad.angle} suffix="°" step={15} onChange={(v) => put({ ...grad, angle: Math.round(v) % 360 }, `grad:${prop}:angle`)} />
              </Row>
            )}
          </>
        )}
      </>
    );
  };

  // Width, ends and corners: the shape's, shared by all its strokes (like Figma's).
  const strokeShape = (
    <>
      <Row label="Width">
        {numSlot(
          'stroke-width',
          'Apply variable to stroke width',
          <>
            <NumberField
              value={numOr(shared('stroke-width', '1'), 1)}
              mixed={shared('stroke-width', '1') === MIXED}
              min={0}
              step={unit / 4}
              onChange={(v) => setStroke({ 'stroke-width': fmt(v, 2) }, 'stroke-width')}
            />
            <input
              type="range"
              className="mvs-range"
              min={0}
              max={unit * 4}
              step={unit / 4}
              value={numOr(shared('stroke-width', '1'), 1)}
              aria-label="Stroke width"
              onChange={(e) => setStroke({ 'stroke-width': e.target.value }, 'stroke-width')}
            />
          </>,
        )}
      </Row>
      <Row label="Ends">
        <Segmented
          value={shared('stroke-linecap', 'butt')}
          options={['butt', 'round', 'square']}
          labels={['Butt', 'Round', 'Square']}
          onChange={(v) => setStroke({ 'stroke-linecap': v })}
        />
      </Row>
      {/* Arrowheads on an open line, like Figma's stroke end points. */}
      {hasSel && selection.ids.some((id) => isOpenLine(doc.nodes[id])) && (
        <Row label="Arrow">
          <Segmented
            value=""
            options={['start', 'end', 'both']}
            labels={['Start', 'End', 'Both']}
            onChange={(v) => apply((src) => addArrowheads(src, selection.ids, v as 'start' | 'end' | 'both', 'triangle').source)}
          />
        </Row>
      )}
      {/* Dashes, like Figma's Dash / Gap (0 = a solid line). */}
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
      <Row label="Corners">
        <Segmented
          value={shared('stroke-linejoin', 'miter')}
          options={['miter', 'round', 'bevel']}
          labels={['Miter', 'Round', 'Bevel']}
          onChange={(v) => setStroke({ 'stroke-linejoin': v })}
        />
      </Row>
    </>
  );
  /** Rows for a shape's several fills (or strokes), top first, like Figma's list. */
  const layerRows = (prop: 'fill' | 'stroke', layers: FillLayer[], one: number) => {
    const title = prop === 'fill' ? 'Fill' : 'Stroke';
    return (
      <div className="mvs-fill-stack">
        {[...layers].reverse().map((l, i) => {
          const grad = gradientOf(doc, doc.nodes[l.id], 'fill');
          // A picture in the stack (Figma's image fill among several).
          const pic = prop === 'fill' ? imageFillOf(doc, doc.nodes[l.id]) : null;
          const top = i === 0;
          const bottom = i === layers.length - 1;
          return (
            <PaintLayer
              key={`${i}-${layers.length}`}
              title={pic ? 'Image' : title}
              chip={pic ? `center / cover no-repeat url("${pic.href}")` : paintChip(l.fill, grad)}
              text={pic ? 'Image' : paintText(l.fill, grad)}
              meta={`${Math.round(l.opacity * 100)}%`}
              hidden={l.hidden}
              onToggle={() => apply((src) => setFillLayer(src, l.id, { hidden: !l.hidden }))}
              onRemove={() => apply((src) => removeFillLayer(src, one, l.id, prop))}
              vars={grad || pic ? undefined : varFor('fill', [l.id], l.fill, String(l.opacity))}
            >
              {pic && (
                <ImageSettings
                  fill={pic}
                  onChange={(change, key) => apply((src) => updateImageFill(src, l.id, change), key)}
                  tools={images}
                  id={l.id}
                  inStack
                  frame={one === root?.id}
                  crop={{ id: one, layer: layers.length - 1 - i }}
                />
              )}
              {!grad && !pic && (
                <Row label="Colour">
                  <ColorField value={l.fill} onChange={(v, key) => apply((src) => setFillLayer(src, l.id, { fill: v }), key && `${prop}-layer-${i}-${key}`)} />
                </Row>
              )}
              {!pic && prop === 'fill' && images && (
                <Row label="Image">
                  <button type="button" className="mvs-side-btn" onClick={() => images.onChoose(l.id)}>
                    Choose picture
                  </button>
                </Row>
              )}
              <Row label="Opacity">
                <NumberField
                  value={Math.round(l.opacity * 100)}
                  suffix="%"
                  min={0}
                  max={100}
                  step={5}
                  onChange={(v) => apply((src) => setFillLayer(src, l.id, { opacity: clamp(v, 0, 100) / 100 }), `${prop}-layer-${i}-opacity`)}
                />
                <input
                  type="range"
                  className="mvs-range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(l.opacity * 100)}
                  aria-label={`${title} opacity`}
                  onChange={(e) => apply((src) => setFillLayer(src, l.id, { opacity: Number(e.target.value) / 100 }), `${prop}-layer-${i}-opacity`)}
                />
              </Row>
              <Row label="Order">
                <div className="mvs-side-actions mvs-side-actions--row">
                  <button type="button" className="mvs-side-btn" disabled={top} onClick={() => apply((src) => moveFillLayer(src, l.id, 1))}>
                    Move up
                  </button>
                  <button type="button" className="mvs-side-btn" disabled={bottom} onClick={() => apply((src) => moveFillLayer(src, l.id, -1))}>
                    Move down
                  </button>
                </div>
              </Row>
              {prop === 'stroke' && strokeShape}
            </PaintLayer>
          );
        })}
      </div>
    );
  };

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

  return (
    <div className="mvs-side-body">
      {/* A heading only for a selection; with just the icon, its sections speak for themselves. */}
      {hasSel && (
        <div className="mvs-side-title">
          <span>{title}</span>
          <span className="mvs-side-tag">{selection.point ? 'Point selected' : 'Element'}</span>
        </div>
      )}

      {/* Only with shapes selected: with nothing selected there is nothing to align (like Figma). */}
      {hasSel && (
        <AlignRow onAlign={align}>
          {/* Distribute spacing for shapes too, like Figma's (a group counts as one). */}
          <SpacingMenu count={layerCount} onDistribute={(axis) => apply((src) => distributeNodes(src, selection.ids, axis))} />
        </AlignRow>
      )}

      {hasSel && scaleBy && <ScaleSection onScale={scaleBy} />}

      <Section title="Position & size">
        {hasSel && box ? (
          <>
            <Row label="Position">
              <NumberField value={box[0]} suffix="X" onChange={(v) => setBox('x', v)} step={unit / 2} />
              <NumberField value={box[1]} suffix="Y" onChange={(v) => setBox('y', v)} step={unit / 2} />
            </Row>
            <Row label="Size">
              <NumberField value={turned ? turned.w : box[2] - box[0]} suffix="W" onChange={(v) => setBox('w', v)} step={unit / 2} />
              <NumberField value={turned ? turned.h : box[3] - box[1]} suffix="H" onChange={(v) => setBox('h', v)} step={unit / 2} />
            </Row>
            <Row label="Rotate">
              <NumberField value={deg} suffix="°" onChange={(v) => rotate(clamp(v, -360, 360))} step={1} />
              <input
                type="range"
                className="mvs-range"
                min={-180}
                max={180}
                step={1}
                value={deg}
                aria-label="Rotate"
                onChange={(e) => rotate(Number(e.target.value))}
              />
            </Row>
            {/* A rectangle's corner radius, like Figma's (it can follow a number variable). */}
            {targets.length > 0 && targets.every((id) => doc.nodes[id]?.tag === 'rect') && (
              <Row label="Radius">
                {numSlot(
                  'rx',
                  'Apply variable to corner radius',
                  <NumberField
                    value={numOr(shared('rx', '0'), 0)}
                    mixed={shared('rx', '0') === MIXED}
                    min={0}
                    step={unit / 4}
                    onChange={(v) => set({ rx: v > 0 ? fmt(v, 2) : null, ry: null, 'data-mvs-corners': null }, 'rx')}
                  />,
                )}
                {/* Figma's independent corners: a radius for each corner. */}
                <button
                  type="button"
                  className={`mvs-icon-btn mvs-edge-btn${cornerMode ? ' is-on' : ''}`}
                  aria-label="Independent corners"
                  aria-pressed={cornerMode}
                  onClick={() => {
                    const r = fmt(numOr(shared('rx', '0') === MIXED ? '0' : shared('rx', '0'), 0), 2);
                    set(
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
            {targets.length > 0 && targets.every((id) => doc.nodes[id]?.tag === 'rect') && cornerMode && (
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
                        set({ 'data-mvs-corners': next.map((c) => fmt(c, 2)).join(' '), rx: max > 0 ? fmt(max, 2) : null, ry: null }, `corner-${i}`);
                      }}
                    />
                    <span className="mvs-visually-hidden">{name}</span>
                  </label>
                ))}
              </div>
            )}
            {/* Corner smoothing, like Figma's (60% is iOS's): the corners ease in, the shape stays a rectangle. */}
            {targets.length > 0 && targets.every((id) => doc.nodes[id]?.tag === 'rect') && numOr(shared('rx', '0'), 0) > 0 && (
              <Row label="Smoothing">
                <NumberField
                  value={Math.round(numOr(shared('data-mvs-smooth', '0'), 0) * 100)}
                  mixed={shared('data-mvs-smooth', '0') === MIXED}
                  suffix="%"
                  min={0}
                  max={100}
                  step={10}
                  onChange={(v) => set({ 'data-mvs-smooth': v > 0 ? fmt(Math.min(100, v) / 100, 2) : null }, 'smooth')}
                />
                <input
                  type="range"
                  className="mvs-range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(numOr(shared('data-mvs-smooth', '0'), 0) * 100)}
                  aria-label="Corner smoothing"
                  onChange={(e) => set({ 'data-mvs-smooth': Number(e.target.value) > 0 ? fmt(Number(e.target.value) / 100, 2) : null }, 'smooth')}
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
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                  {ratioLock ? (
                    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
                  ) : (
                    <path d="M13 6.3l.7-.7a4 4 0 0 1 5.7 5.7l-1.7 1.7M11 17.7l-.7.7a4 4 0 0 1-5.7-5.7l1.7-1.7M9 4v2M4 9h2M15 20v-2M20 15h-2" />
                  )}
                </svg>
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
            {doc.shapes.length > 0 && (
              <Row label="">
                <button
                  type="button"
                  className="mvs-side-btn mvs-field--wide"
                  onClick={() => {
                    const fit = fitArtboard(doc.source);
                    if (!fit) return;
                    apply(() => fit.source, 'size:fit');
                    if (place && (fit.dx || fit.dy)) place.onPlace(place.x + fit.dx, place.y + fit.dy);
                  }}
                >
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
                    onType={(t) => t === 'solid' && apply((src) => setAttrsOn(src, [root.id], { [FRAME_FILL]: '#FFFFFF' }))}
                  />
                </PaintLayer>
              ) : ff ? (
                <PaintLayer title="Fill" chip={ff} text={ff} hidden={false} onToggle={clear} onRemove={clear}>
                  <Row label="Type">
                    <Segmented
                      value="solid"
                      options={images ? ['solid', 'image'] : ['solid']}
                      labels={images ? ['Solid', 'Image'] : ['Solid']}
                      onChange={(v) => v === 'image' && images?.onChoose(root.id)}
                    />
                  </Row>
                  <Row label="Colour">
                    <ColorField
                      value={ff}
                      auto={false}
                      onChange={(v, key) => apply((src) => setAttrsOn(src, [root.id], { [FRAME_FILL]: v }), key && `frame-fill-${key}`)}
                    />
                  </Row>
                </PaintLayer>
              ) : null}
            </Section>
          );
        })()}

      {!hasSel && variants && <VariantsSection {...variants} />}
      {hasSel && component && <ComponentSection tools={component} />}
      {!hasSel && componentList && componentList.length > 0 && onInsertComponent && <ComponentsList list={componentList} onInsert={onInsertComponent} />}

      {(() => {
        // Figma's arc for an ellipse: start, sweep and ratio make pie slices, rings and gauges.
        const id = selection.ids.length === 1 ? selection.ids[0] : null;
        const n = id !== null ? doc.nodes[id] : undefined;
        if (id === null || (n?.tag !== 'ellipse' && n?.tag !== 'circle')) return null;
        const arc = arcOf(n) ?? { start: 0, sweep: 1, ratio: 0 };
        const put = (next: Partial<typeof arc>, key: string) => {
          const a = { ...arc, ...next };
          const plain = a.sweep >= 1 && a.ratio <= 0 && a.start === 0;
          apply((src) => setAttrsOn(src, [id], { [ARC_ATTR]: plain ? null : `${fmt(a.start, 2)} ${fmt(a.sweep, 4)} ${fmt(a.ratio, 4)}` }), `arc:${key}:${id}`);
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
            onChange={(next) => logo.onText(id, next)}
            onOutline={() => logo.onOutlineText([id])}
            onCircle={() => logo.run('text-circle')}
            onError={logo.onError}
            used={doc.nodes.map((n) => textOf(n)?.font).filter((f): f is string => !!f)}
            box={textFrame(doc.nodes[id])}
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

      {selection.point &&
        (() => {
          const point = selection.point;
          const pts = selection.points?.length ? selection.points : [point];
          const handle = shapeHandles(doc.nodes[point.id]).find((h) => h.key === point.key);
          if (!handle) return null;
          const move = (axis: 0 | 1, v: number) =>
            apply((src) => moveHandleIn(src, point.id, point.key, axis === 0 ? [v, handle.at[1]] : [handle.at[0], v]), `point:${axis}`);
          // Corner radius of the picked corners, like Figma's: typed or scrubbed, each sharp corner rounds from where it started.
          const ptsKey = pts.map((p) => `${p.id}:${p.key}`).join(',');
          const live = round && round.key === ptsKey && round.out === doc.source ? round : null;
          // A corner rounded already (one point picked): its radius shows, and changes from the sharp corner, like Figma.
          const node = doc.nodes[point.id];
          const rounded =
            !live && pts.length === 1 && node?.tag === 'path' && point.key.endsWith(':end')
              ? roundedCorner(attr(node, 'd') ?? '', Number(point.key.split(':')[0]))
              : null;
          const showRadius = live !== null || rounded !== null || canRound(doc, pts);
          const refs = live?.refs ?? (rounded ? [{ id: point.id, key: `${rounded.corner}:end` }] : pts);
          const setRadius = (v: number) => {
            const base = live?.base ?? (rounded ? setAttrsOn(doc.source, [point.id], { d: rounded.sharp }) : doc.source);
            const out = v > 0 ? roundPoints(base, refs, v) : base;
            apply(() => out, `radius:${ptsKey}`);
            setRound({ key: ptsKey, base, out, r: Math.max(0, v), refs });
          };
          return (
            <Section title={pts.length > 1 ? `${pts.length} points` : 'Point'}>
              {pts.length === 1 && (
                <Row label="Position">
                  <NumberField value={handle.at[0]} suffix="X" step={unit / 2} onChange={(v) => move(0, v)} />
                  <NumberField value={handle.at[1]} suffix="Y" step={unit / 2} onChange={(v) => move(1, v)} />
                </Row>
              )}
              {pts.length === 1 &&
                node &&
                (() => {
                  // Figma's mirroring for a point with two handles.
                  const m = mirroringOf(node, point.key);
                  if (!m) return null;
                  return (
                    <Row label="Mirroring">
                      <Segmented
                        value={m}
                        options={['none', 'angle', 'length']}
                        labels={['None', 'Angle', 'Length']}
                        onChange={(v) => apply((src) => setMirroring(src, point.id, point.key, v as Mirroring), null)}
                      />
                    </Row>
                  );
                })()}
              {showRadius && (
                <Row label="Radius">
                  <NumberField value={live?.r ?? (rounded ? Number(rounded.r.toFixed(2)) : 0)} suffix="R" min={0} step={unit / 2} onChange={setRadius} />
                </Row>
              )}
            </Section>
          );
        })()}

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
      {!allImages && (
        <Section
          title="Stroke"
          action={
            variables && hasSel && hasStroke ? (
              <span className="mvs-side-acts">
                <ApplyVarButton tools={variables} paint="stroke" modes={variables.modes} />
                {strokeAction()}
              </span>
            ) : (
              strokeAction()
            )
          }
        >
          {strokeLayers && one !== null && layerRows('stroke', strokeLayers, one)}
          {hasStroke && !strokeLayers && (
            <PaintLayer
              title="Stroke"
              chip={paintChip(stroke || 'currentColor', strokeGrad)}
              text={paintText(stroke || 'currentColor', strokeGrad)}
              meta={shared('stroke-width', '1') === MIXED ? 'Mixed' : `${round2(numOr(shared('stroke-width', '1'), 1))} px`}
              hidden={shared('stroke-opacity', '1') === '0'}
              onToggle={() => setStroke({ 'stroke-opacity': shared('stroke-opacity', '1') === '0' ? null : '0' })}
              onRemove={() => setStroke({ stroke: 'none', 'stroke-opacity': null, [VAR_ATTR.stroke]: null })}
              vars={varFor('stroke', targets, stroke, shared('stroke-opacity', '1'))}
            >
              {hasSel && paintRows('stroke')}
              {hasSel && !gradientOf(doc, doc.nodes[paintIds[0]], 'stroke') && (
                <Row label="Colour">
                  <ColorField value={stroke} onChange={(v, key) => set({ stroke: v }, key)} />
                </Row>
              )}
              {strokeShape}
            </PaintLayer>
          )}
        </Section>
      )}

      {hasSel && !allImages && (
        <Section
          title="Fill"
          action={
            variables && hasFill ? (
              <span className="mvs-side-acts">
                <ApplyVarButton tools={variables} paint="fill" modes={variables.modes} />
                {fillAction()}
              </span>
            ) : (
              fillAction()
            )
          }
        >
          {layers && one !== null && layerRows('fill', layers, one)}
          {imgFill && one !== null && (
            <PaintLayer
              title="Image"
              chip={`center / cover no-repeat url("${imgFill.href}")`}
              text="Image"
              meta={IMAGE_MODE_LABEL[imgFill.mode]}
              hidden={shared('fill-opacity', '1') === '0'}
              onToggle={() => set({ 'fill-opacity': shared('fill-opacity', '1') === '0' ? null : '0' })}
              onRemove={() => set({ fill: 'none', 'fill-opacity': null })}
            >
              <ImageSettings
                fill={imgFill}
                onChange={(change, key) => apply((src) => unlinkChangedPicture(updateImageFill(src, one, change), [one], change), key)}
                tools={images}
                id={one}
                // Figma's default grey for a fill switched off a picture.
                onType={(t) =>
                  apply((src) =>
                    t === 'solid'
                      ? setAttrsOn(src, [one], { fill: '#D9D9D9' })
                      : setGradient(setAttrsOn(src, [one], { fill: '#D9D9D9' }), [one], { ...DEFAULT_GRADIENT, kind: t }, 'fill'),
                  )
                }
              />
            </PaintLayer>
          )}
          {manyPics && (
            <PaintLayer
              title="Image"
              chip={`center / cover no-repeat url("${manyPics[0].href}")`}
              text={manyPics.every((f) => f.href === manyPics[0].href) ? 'Image' : 'Mixed images'}
              meta={manyPics.every((f) => f.mode === manyPics[0].mode) ? IMAGE_MODE_LABEL[manyPics[0].mode] : 'Mixed'}
              hidden={shared('fill-opacity', '1') === '0'}
              onToggle={() => set({ 'fill-opacity': shared('fill-opacity', '1') === '0' ? null : '0' })}
              onRemove={() => set({ fill: 'none', 'fill-opacity': null })}
            >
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
                onType={(t) =>
                  apply((src) =>
                    t === 'solid'
                      ? setAttrsOn(src, paintIds, { fill: '#D9D9D9' })
                      : setGradient(setAttrsOn(src, paintIds, { fill: '#D9D9D9' }), paintIds, { ...DEFAULT_GRADIENT, kind: t }, 'fill'),
                  )
                }
              />
            </PaintLayer>
          )}
          {hasFill && !layers && !imgFill && !manyPics && (
            <PaintLayer
              title="Fill"
              chip={paintChip(fill, fillGrad)}
              text={paintText(fill, fillGrad)}
              hidden={shared('fill-opacity', '1') === '0'}
              onToggle={() => set({ 'fill-opacity': shared('fill-opacity', '1') === '0' ? null : '0' })}
              onRemove={() => set({ fill: 'none', 'fill-opacity': null, [VAR_ATTR.fill]: null })}
              vars={varFor('fill', targets, fill, shared('fill-opacity', '1'))}
            >
              {paintRows('fill')}
              {!gradientOf(doc, doc.nodes[paintIds[0]], 'fill') && (
                <Row label="Colour">
                  <ColorField value={fill} onChange={(v, key) => set({ fill: v }, key)} />
                </Row>
              )}
              {images && !logo && (
                // Figma's fill types: a picture instead of the colour (for every selected shape). Logos pick it in Type.
                <Row label="Image">
                  <button type="button" className="mvs-side-btn" onClick={() => images.onChoose(paintIds)}>
                    Choose picture
                  </button>
                </Row>
              )}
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

      {/* Figma's Selection colours: every colour in the picked layers, changed or bound to a variable together. */}
      {hasSel &&
        !allImages &&
        (() => {
          const rows = selectionColours(doc, selection.ids);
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

      {logo && <AppliedEffects tools={logo} applied={applied} title="Effects" px={unit} all={!hasSel} vars={variables} />}

      {styles && styles.textPicked && <TextStylesSection tools={styles} />}
      {styles && hasSel && (styles.effectsPicked || styles.effects.length > 0) && <EffectStylesSection tools={styles} />}
      {styles && <ColourStylesSection tools={styles} />}
      {!hasSel && root && (
        <LayoutGridSection
          list={parseLayout(attr(root, LAYOUT_ATTR))}
          width={viewBoxOf(doc)[2]}
          height={viewBoxOf(doc)[3]}
          onApplyAll={onLayoutToAll && ((list) => onLayoutToAll(list, viewBoxOf(doc)[2]))}
          onChange={(list, key) => apply((src) => setAttrsOn(src, [root.id], { [LAYOUT_ATTR]: list.length ? layoutValue(list) : null }), key)}
        />
      )}
      {!hasSel && variables && <VariablesSection tools={variables} Section={Section} Row={Row} />}

      {!hasSel && picture && <PictureSection tools={picture} />}

      <Section title="Styles">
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
        <Row label="Visible">
          <Segmented value={visible ? 'yes' : 'no'} options={['yes', 'no']} labels={['Yes', 'No']} onChange={(v) => setVisible(v === 'yes')} />
        </Row>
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

      {(hasSel || selection.frame) && layerExport}
      {hasSel && (
        <Section title="Element">
          <div className="mvs-side-actions">
            <button type="button" className="mvs-side-btn" onClick={onConvert} disabled={selection.ids.every((id) => doc.nodes[id]?.tag === 'path')}>
              Convert to path
            </button>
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
        <span>{hasSel ? layerTitle(doc, selection.ids) : 'Icon'}</span>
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
        <span>{group.count} icons</span>
        <span className="mvs-side-tag">Artboards</span>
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
        <Row label="">
          <Segmented
            value={!group.size.mixedW && !group.size.mixedH && group.size.w === group.size.h ? String(group.size.w) : ''}
            options={['16', '20', '24', '32', '48']}
            labels={['16', '20', '24', '32', '48']}
            onChange={(v) => group.onResize(Number(v), Number(v))}
          />
        </Row>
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
}: {
  bg: string | undefined;
  onBg: (bg: string | null, key: string | null) => void;
  styles: StyleTools | null;
  variables: VarTools | null;
}) {
  const toAssets = useContext(AssetsTab);
  return (
    <>
      <Section title="Page">
        <Row label="Background">
          <ColorField value={bg ?? '#1E1E21'} auto={false} onChange={(v, key) => onBg(v, key)} />
          {bg && <AddRemove kind="remove" label="Reset background" onClick={() => onBg(null, null)} />}
        </Row>
      </Section>
      {variables && <VariablesSection tools={variables} Section={Section} Row={Row} />}
      {styles && <ColourStylesSection tools={styles} />}
      {styles && styles.texts.length > 0 && <TextStylesSection tools={styles} />}
      {styles && styles.effects.length > 0 && <EffectStylesSection tools={styles} />}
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
export function NumberField({
  value,
  suffix,
  onChange,
  step = 1,
  min,
  max,
  mixed,
}: {
  value: number;
  suffix?: string;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  mixed?: boolean;
}) {
  const shown = mixed ? MIXED : fmt(value, 2);
  const scrub = useRef<{ x: number; start: number } | null>(null);
  const limit = (v: number) => clamp(v, min ?? -Infinity, max ?? Infinity);
  const commit = (raw: string) => {
    const n = parseFloat(raw);
    if (Number.isFinite(n) && fmt(n, 2) !== shown) onChange(limit(n));
  };
  return (
    <label className="mvs-num">
      <input
        key={shown}
        className="mvs-field"
        defaultValue={shown}
        inputMode="decimal"
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const n = parseFloat(e.currentTarget.value) || 0;
            onChange(limit(n + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)));
          }
        }}
        onBlur={(e) => commit(e.target.value)}
      />
      {suffix && (
        <span
          className="mvs-num-suffix"
          onPointerDown={(e) => {
            e.preventDefault();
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
    </label>
  );
}

type Dropper = new () => { open: () => Promise<{ sRGBHex: string }> };
const dropper = () => (typeof window === 'undefined' ? undefined : (window as unknown as { EyeDropper?: Dropper }).EyeDropper);
const noSubscribe = () => () => {};

/** `auto`: offer Auto (back to currentColor); off where only a hex works (effects, gradient stops). */
function ColorField({ value, onChange, auto = true }: { value: string; onChange: (value: string, key: string | null) => void; auto?: boolean }) {
  // The eyedropper (Chrome, Edge) picks any colour on screen: a placed picture, another shape.
  const canPick = useSyncExternalStore(
    noSubscribe,
    () => !!dropper(),
    () => false,
  );
  const mixed = value === MIXED;
  const swatch = value === 'currentColor' || mixed ? 'var(--st-icon-ink)' : value === 'black' ? '#000' : value;
  return (
    <div className="mvs-colorfield">
      <label className="mvs-swatch mvs-swatch--small" style={{ background: swatch }}>
        <input
          type="color"
          value={HEX.test(value) ? toHex6(value) : '#0b0c0e'}
          onChange={(e) => onChange(e.target.value, 'color-pick')}
          aria-label="Pick colour"
        />
      </label>
      {/* Auto (back to currentColor) sits inside the value field, so every colour row lines up. */}
      <span className={`mvs-colorvalue${auto && value !== 'currentColor' ? ' has-auto' : ''}`}>
        <input
          key={value}
          className="mvs-field mvs-field--color"
          defaultValue={value}
          spellCheck={false}
          aria-label="Colour value"
          // Like Figma: the whole value is picked on focus, so typing replaces it.
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.currentTarget.value = value;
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
              e.target.value = value;
              return;
            }
            if (v && v !== value && v !== MIXED) onChange(v, null);
          }}
        />
        {auto && value !== 'currentColor' && (
          <button type="button" className="mvs-colorvalue-auto" onClick={() => onChange('currentColor', null)}>
            Auto
          </button>
        )}
      </span>
      {canPick && (
        <button
          type="button"
          className="mvs-mini mvs-dropper"
          aria-label="Pick a colour from the screen"
          onClick={() => {
            const Pick = dropper();
            if (Pick)
              void new Pick()
                .open()
                .then((r) => onChange(r.sRGBHex, null))
                .catch(() => {});
          }}
        >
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
            <path d="m13.435 7l-6.276 6.276m0 0l-2.332 2.332c-.901.901-1.352 1.352-1.59 1.925C3 18.107 3 18.744 3 20.02V21h.98c1.276 0 1.913 0 2.487-.237c.573-.238 1.024-.689 1.925-1.59l5.897-5.897m-7.13 0h7.13m0 0L17 10.565m2.209-2.176L20.82 10m-1.611-1.611l.861-.862c.293-.293.44-.439.541-.582a2.1 2.1 0 0 0 0-2.434c-.102-.143-.248-.289-.54-.582c-.293-.292-.44-.438-.582-.54a2.1 2.1 0 0 0-2.434 0c-.143.102-.29.248-.582.54l-.862.862M19.21 8.39l-3.6-3.6M14 3.18l1.611 1.611" />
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
  components: { key: string; name: string; where: string; current: boolean }[];
  onGoToMain: () => void;
  onReset: () => void;
  onSwap: (key: string) => void;
  onDetach: () => void;
  onCreateInstance: () => void;
  onRestore: () => void;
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
  const items: MenuItem[] = tools.components.map((c) => ({ label: c.name, shortcut: c.where, checked: c.current, onSelect: () => tools.onSwap(c.key) }));
  const main = tools.kind === 'main';
  return (
    <Section title={main ? 'Component' : 'Instance'}>
      {main ? (
        <div className="mvs-field mvs-field--wide mvs-comp-head">
          <ComponentMark main />
          <span>{tools.name}</span>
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
      <div className="mvs-side-actions mvs-side-actions--row mvs-comp-actions">
        {main && (
          <button type="button" className="mvs-side-btn" onClick={tools.onCreateInstance}>
            Create instance
          </button>
        )}
        {!main && tools.mainMissing && (
          <button type="button" className="mvs-side-btn" onClick={tools.onRestore}>
            Restore main
          </button>
        )}
        {!main && !tools.mainMissing && (
          <button type="button" className="mvs-side-btn" onClick={tools.onGoToMain}>
            Go to main
          </button>
        )}
        {!main && (
          <button type="button" className="mvs-side-btn" onClick={tools.onReset}>
            Reset
          </button>
        )}
        <button type="button" className="mvs-side-btn" onClick={tools.onDetach}>
          Detach
        </button>
      </div>
    </Section>
  );
}

/** The file's components, like Figma's Assets: click one to place an instance in the open artboard. */
function ComponentsList({ list, onInsert }: { list: { key: string; name: string; where: string }[]; onInsert: (key: string) => void }) {
  return (
    <Section title="Components">
      <div className="mvs-style-list">
        {list.map((c) => (
          <button key={c.key} type="button" className="mvs-style-row mvs-comp-item" onClick={() => onInsert(c.key)} aria-label={`Place ${c.name}`}>
            <span className="mvs-comp-tile">
              <ComponentMark main />
            </span>
            <span className="mvs-style-name">{c.name}</span>
            <span className="mvs-comp-where">{c.where}</span>
            <svg
              className="mvs-comp-add"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M12 6v12M6 12h12" />
            </svg>
          </button>
        ))}
      </div>
    </Section>
  );
}

export type StyleTools = {
  colours: ColourStyle[];
  texts: TextStyle[];
  /** The style the picked shapes' fill / stroke / text is linked to. */
  fillStyle: string | null;
  strokeStyle: string | null;
  textStyle: string | null;
  hasSel: boolean;
  textPicked: boolean;
  onAddColour: () => void;
  onRenameColour: (id: string, name: string) => void;
  onEditColour: (id: string, color: string) => void;
  /** A picture style: choose its new picture. */
  onReplacePicture: (id: string) => void;
  /** One shape with a picture fill is picked (a picture style can be updated from it). */
  pictureSelected: boolean;
  /** One shape with several plain fills is picked (a style with several fills can be updated from it). */
  fillsSelected: boolean;
  /** Update a picture style, or a style with several fills, from the picked shape. */
  onUpdatePicture: (id: string) => void;
  onRemoveColour: (id: string) => void;
  onApplyColour: (id: string, paint: Paint) => void;
  onDetachColour: (paint: Paint) => void;
  onAddText: () => void;
  onRenameText: (id: string, name: string) => void;
  onRemoveText: (id: string) => void;
  onApplyText: (id: string) => void;
  onDetachText: () => void;
  onUpdateText: (id: string) => void;
  /** Effect styles, like Figma's: the list, the picked layer's linked one, and whether it has effects to save. */
  effects: EffectStyle[];
  effectStyle: string | null;
  effectsPicked: boolean;
  onAddEffect: () => void;
  onRenameEffect: (id: string, name: string) => void;
  onRemoveEffect: (id: string) => void;
  onApplyEffect: (id: string) => void;
  onDetachEffect: () => void;
  onUpdateEffect: (id: string) => void;
};

const DetachGlyph = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <path d="M9 15l-1.5 1.5a3 3 0 01-4.2-4.2L6 9.6M15 9l1.5-1.5a3 3 0 014.2 4.2L18 14.4M9 4v2M4 9h2M15 20v-2M20 15h-2" />
  </svg>
);

const PlusGlyph = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/** A style with several fills as one swatch: each fill laid over the ones under it. */
function fillsSwatch(fills: StyleFill[]): string {
  const tint = (l: StyleFill) => `color-mix(in srgb, ${l.fill} ${+(l.opacity * 100).toFixed(1)}%, transparent)`;
  return [...fills]
    .reverse()
    .filter((l) => !l.hidden)
    .map((l) => `linear-gradient(${tint(l)}, ${tint(l)})`)
    .join(', ');
}

/**
 * Colour styles, like Figma's: named brand colours kept with the file. Click one to fill the picked shapes (⇧-click:
 * stroke); they stay linked, so changing the colour changes them in every artboard.
 */
function ColourStylesSection({ tools }: { tools: StyleTools }) {
  const linked = tools.fillStyle ?? tools.strokeStyle;
  return (
    <Section
      title="Colour styles"
      action={
        <span className="mvs-style-actions">
          {linked && (
            <button
              type="button"
              className="mvs-icon-btn mvs-edge-btn"
              aria-label="Detach style"
              onClick={() => tools.onDetachColour(tools.fillStyle ? 'fill' : 'stroke')}
            >
              <DetachGlyph />
            </button>
          )}
          <button type="button" className="mvs-icon-btn mvs-edge-btn" aria-label="Create colour style" onClick={tools.onAddColour}>
            <PlusGlyph />
          </button>
        </span>
      }
    >
      {tools.colours.length ? (
        <div className="mvs-style-list">
          {tools.colours.map((c) => (
            <div key={c.id} className={`mvs-style-row mvs-colstyle-item${c.id === tools.fillStyle || c.id === tools.strokeStyle ? ' is-on' : ''}`}>
              {c.picture ? (
                <button
                  type="button"
                  className="mvs-swatch mvs-swatch--small"
                  style={{ background: `center / cover no-repeat url("${c.picture.href}")` }}
                  aria-label={`Replace ${c.name} picture`}
                  onClick={() => tools.onReplacePicture(c.id)}
                />
              ) : (
                <label className="mvs-swatch mvs-swatch--small" style={{ background: c.fills ? fillsSwatch(c.fills) : c.color }} aria-label={`Edit ${c.name}`}>
                  <input type="color" value={c.color.length === 7 ? c.color : '#000000'} onChange={(e) => tools.onEditColour(c.id, e.target.value)} />
                </label>
              )}
              {/* Click to use it (⇧: stroke), double-click to rename. Not a <button>: the rename box goes inside. */}
              <span
                className={`mvs-style-name${tools.hasSel ? '' : ' is-off'}`}
                onClick={(e) =>
                  tools.hasSel && !(e.target as HTMLElement).closest('input') && tools.onApplyColour(c.id, e.shiftKey && !c.picture ? 'stroke' : 'fill')
                }
              >
                <RenameLabel value={c.name} onRename={(n) => tools.onRenameColour(c.id, n)} />
              </span>
              <span className="mvs-comp-where">
                {c.picture ? `${c.picture.w} × ${c.picture.h}` : c.fills ? `${c.fills.length} fills` : c.color.toUpperCase()}
              </span>
              {((c.picture && tools.pictureSelected) || (c.fills && tools.fillsSelected)) && (
                <button type="button" className="mvs-style-x" aria-label={`Update ${c.name} from this shape`} onClick={() => tools.onUpdatePicture(c.id)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                    <path d="M20 11a8 8 0 00-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0014.3 4.9L20 16M20 20v-4h-4" />
                  </svg>
                </button>
              )}
              <button type="button" className="mvs-style-x" aria-label={`Delete ${c.name}`} onClick={() => tools.onRemoveColour(c.id)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M5 12h14" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </Section>
  );
}

/** Text styles, like Figma's: font, size, spacing and line height saved by name; linked texts follow the style. */
function TextStylesSection({ tools }: { tools: StyleTools }) {
  return (
    <Section
      title="Text styles"
      action={
        <span className="mvs-style-actions">
          {tools.textStyle && (
            <button type="button" className="mvs-icon-btn mvs-edge-btn" aria-label="Detach style" onClick={tools.onDetachText}>
              <DetachGlyph />
            </button>
          )}
          <button type="button" className="mvs-icon-btn mvs-edge-btn" aria-label="Create text style" onClick={tools.onAddText}>
            <PlusGlyph />
          </button>
        </span>
      }
    >
      {tools.texts.length ? (
        <div className="mvs-style-list">
          {tools.texts.map((t) => (
            <div key={t.id} className={`mvs-style-row${t.id === tools.textStyle ? ' is-on' : ''}`}>
              <span className="mvs-style-aa" aria-hidden="true">
                Ag
              </span>
              <span className="mvs-style-name" onClick={(e) => !(e.target as HTMLElement).closest('input') && tools.onApplyText(t.id)}>
                <RenameLabel value={t.name} onRename={(n) => tools.onRenameText(t.id, n)} />
              </span>
              <span className="mvs-style-hex">{Math.round(t.size)}</span>
              {t.id === tools.textStyle && (
                <button type="button" className="mvs-style-x" aria-label={`Update ${t.name} from this text`} onClick={() => tools.onUpdateText(t.id)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                    <path d="M20 11a8 8 0 00-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0014.3 4.9L20 16M20 20v-4h-4" />
                  </svg>
                </button>
              )}
              <button type="button" className="mvs-style-x" aria-label={`Delete ${t.name}`} onClick={() => tools.onRemoveText(t.id)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M5 12h14" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </Section>
  );
}

/** Effect styles, like Figma's: a layer's shadows, blurs, glows and grain saved by name; linked layers follow. */
function EffectStylesSection({ tools }: { tools: StyleTools }) {
  return (
    <Section
      title="Effect styles"
      action={
        <span className="mvs-style-actions">
          {tools.effectStyle && (
            <button type="button" className="mvs-icon-btn mvs-edge-btn" aria-label="Detach effect style" onClick={tools.onDetachEffect}>
              <DetachGlyph />
            </button>
          )}
          {tools.effectsPicked && (
            <button type="button" className="mvs-icon-btn mvs-edge-btn" aria-label="Create effect style" onClick={tools.onAddEffect}>
              <PlusGlyph />
            </button>
          )}
        </span>
      }
    >
      {tools.effects.length ? (
        <div className="mvs-style-list">
          {tools.effects.map((s) => (
            <div key={s.id} className={`mvs-style-row${s.id === tools.effectStyle ? ' is-on' : ''}`}>
              <span className="mvs-style-aa" aria-hidden="true">
                <FxIcon name={s.effects[0] ? (FX_ICON[s.effects[0].kind] ?? 'soft') : 'soft'} />
              </span>
              <span className="mvs-style-name" onClick={(e) => !(e.target as HTMLElement).closest('input') && tools.hasSel && tools.onApplyEffect(s.id)}>
                <RenameLabel value={s.name} onRename={(n) => tools.onRenameEffect(s.id, n)} />
              </span>
              <span className="mvs-style-hex">{s.effects.length}</span>
              {s.id === tools.effectStyle && (
                <button type="button" className="mvs-style-x" aria-label={`Update ${s.name} from this layer`} onClick={() => tools.onUpdateEffect(s.id)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                    <path d="M20 11a8 8 0 00-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0014.3 4.9L20 16M20 20v-4h-4" />
                  </svg>
                </button>
              )}
              <button type="button" className="mvs-style-x" aria-label={`Delete ${s.name}`} onClick={() => tools.onRemoveEffect(s.id)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M5 12h14" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </Section>
  );
}

/** A line with two ends (not a closed shape): arrowheads can go on it. */
function isOpenLine(n: SvgNode | undefined): boolean {
  if (!n) return false;
  if (n.tag === 'line' || n.tag === 'polyline') return true;
  return n.tag === 'path' && !/z\s*$/i.test(attr(n, 'd') ?? '') && !attr(n, 'data-mvs-text');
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

const ALIGN_GLYPHS: Record<TextAlign, ReactNode> = {
  left: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  center: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  right: <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
};

/**
 * Logo type settings, like Illustrator's Character panel: font (ours, or your own font files), size, letter spacing,
 * line height, alignment and slant. The words are typed on the canvas (double-click the text) or here.
 */
function TextSection({
  t,
  onChange,
  onOutline,
  onCircle,
  onError,
  used,
  box,
}: {
  t: LogoText;
  onChange: (t: LogoText) => void;
  onOutline: () => void;
  onCircle: () => void;
  onError: (message: string) => void;
  /** Font ids the file's texts use. */
  used: string[];
  /** The text box's size now (Auto height and Fixed size start from it). */
  box: { width: number; height: number };
}) {
  const [fonts, setFonts] = useState<LogoFont[]>(LOGO_FONTS);
  const [picker, setPicker] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const [styleMenu, setStyleMenu] = useState<{ x: number; y: number } | null>(null);
  const [webMeta, setWebMeta] = useState<WebFont | null>(null);
  const [draft, setDraft] = useState(t.text);
  const [seen, setSeen] = useState(t.text);
  const upload = useRef<HTMLInputElement | null>(null);
  // Typed on the canvas (or undone): show the new words, unless this box is the one being typed in.
  if (t.text !== seen) {
    setSeen(t.text);
    if (typeof document === 'undefined' || !document.activeElement?.classList.contains('mvs-text-draft')) setDraft(t.text);
  }
  useEffect(() => {
    let live = true;
    void listFonts().then((list) => live && setFonts(list));
    return () => {
      live = false;
    };
  }, []);
  const put = (patch: Partial<LogoText>) => onChange({ ...t, ...patch });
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
  return (
    <Section title="Text">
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
          <span>{family}</span>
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
          className="mvs-field mvs-field--wide mvs-font-pick"
          aria-haspopup="menu"
          aria-expanded={!!styleMenu}
          aria-label="Font style"
          disabled={styles.length < 2 && !removable}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setStyleMenu(styleMenu ? null : { x: r.left, y: r.bottom + 4 });
          }}
        >
          <span>{styleLabel}</span>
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
      </Row>
      <Row label="Text">
        <textarea
          className="mvs-field mvs-field--wide mvs-text-draft"
          rows={Math.min(4, draft.split('\n').length)}
          value={draft}
          aria-label="Text"
          onChange={(e) => {
            setDraft(e.target.value);
            if (e.target.value.trim()) put({ text: e.target.value });
          }}
        />
      </Row>
      <Row label="Size">
        <NumberField value={t.size} min={4} max={2000} step={1} onChange={(v) => put({ size: Math.max(4, Math.round(v)) })} />
        <NumberField value={t.slant} suffix="°" min={-30} max={30} step={1} onChange={(v) => put({ slant: Math.max(-30, Math.min(30, Math.round(v))) })} />
      </Row>
      <Row label="Spacing">
        <NumberField value={t.spacing} suffix="%" min={-50} max={200} step={1} onChange={(v) => put({ spacing: Math.round(v) })} />
        <NumberField value={t.leading} suffix="%" min={50} max={300} step={5} onChange={(v) => put({ leading: Math.max(50, Math.round(v)) })} />
      </Row>
      <Row label="Align">
        <div className="mvs-seg" role="radiogroup" aria-label="Text align">
          {(['left', 'center', 'right'] as TextAlign[]).map((a) => (
            <button
              key={a}
              type="button"
              role="radio"
              aria-checked={t.align === a}
              aria-label={`Align ${a}`}
              className={t.align === a ? 'is-on' : ''}
              onClick={() => put({ align: a })}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                {ALIGN_GLYPHS[a]}
              </svg>
            </button>
          ))}
        </div>
      </Row>
      <Row label="Case">
        <Segmented
          value={t.textCase ?? 'none'}
          options={['none', 'upper', 'lower', 'title', 'small']}
          labels={['Aa', 'AB', 'ab', 'Ab', 'Sᴄ']}
          onChange={(v) => put({ textCase: v as TextCase })}
        />
      </Row>
      {/* Figma's decoration: underline or strikethrough (not on type on a path). */}
      {!t.onPath && (
        <Row label="Decoration">
          <Segmented
            value={t.decoration ?? 'none'}
            options={['none', 'underline', 'strike']}
            labels={['None', 'U̲', 'S̶']}
            onChange={(v) => put({ decoration: v as TextDecoration })}
          />
        </Row>
      )}
      {/* Figma's paragraph spacing: room after each typed new line (more than one paragraph only). */}
      {!t.onPath && t.text.includes('\n') && (
        <Row label="Paragraph">
          <NumberField value={t.paragraph ?? 0} min={0} onChange={(v) => put({ paragraph: Math.max(0, v) })} />
        </Row>
      )}
      {/* Vertical alignment in a fixed-size box, like Figma's. */}
      {!t.onPath && !!t.wrap && !!t.boxH && (
        <Row label="Vertical">
          <Segmented
            value={t.valign ?? 'top'}
            options={['top', 'middle', 'bottom']}
            labels={['Top', 'Middle', 'Bottom']}
            onChange={(v) => put({ valign: v as TextVAlign })}
          />
        </Row>
      )}
      <Row label="Ligatures">
        <Segmented value={t.liga === false ? 'off' : 'on'} options={['on', 'off']} labels={['On', 'Off']} onChange={(v) => put({ liga: v === 'on' })} />
      </Row>
      <Row label="Kerning">
        <Segmented value={t.kern === false ? 'off' : 'on'} options={['on', 'off']} labels={['Auto', 'Off']} onChange={(v) => put({ kern: v === 'on' })} />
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
      { label: 'Blur', icon: 'blur', action: 'live-blur', opts: (o) => ({ amount: o.size / 2 }) },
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
  blur: 'Blur',
  glow: 'Glow',
  soft: 'Drop shadow',
  inner: 'Inner shadow',
  grain: 'Noise',
  texture: 'Texture',
};

type FxSettings = { size: number; color: string; count: number };

const fxName = (e: LiveEffect) => (e.kind === 'mirror' ? `Mirror ${e.axis === 'h' ? '↔' : '↕'}` : FX_NAMES[e.kind]);

/** An applied effect's own fields, like Figma's effect settings (a drop shadow's X, Y, Blur, Spread…), or null when it has none. */
function effectRows(effect: LiveEffect, onChange: (e: LiveEffect) => void, slot: (field: ReactNode) => ReactNode = (f) => f): ReactNode {
  const set = (next: Record<string, number | string>) => onChange({ ...effect, ...next } as LiveEffect);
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
          <Row label="Colour">
            {slot(
              <div className="mvs-shadow-colour">
                <ColorField value={effect.color} auto={false} onChange={(v) => HEX.test(v) && set({ color: toHex6(v) })} />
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
      return (
        <Row label="Blur">
          <NumberField value={n(effect.r * 2)} min={0} max={400} step={0.5} onChange={(v) => set({ r: Math.max(0, v) / 2 })} />
        </Row>
      );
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
      return { kind, r: px };
    case 'grain':
      return { kind, amount: 0.35 };
    case 'texture':
      return { kind, size: px * 4, radius: px * 2, clip: true };
    default:
      return null;
  }
}

/** The effect-type dropdown on an effect row, in the app's menu style. */
function FxTypeMenu({ effect, onPick }: { effect: LiveEffect; onPick: (kind: LiveEffect['kind']) => void }) {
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
          {FX_TYPES.map((t) => (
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
  crop?: { id: number; layer: number | null };
  /** Several shapes' pictures edited together (the values shown are the first's): no crop, size reset or export. */
  ids?: number[];
  /** The artboard's Fill: no size reset (the artboard is sized in its own panel), Solid / Image only. */
  frame?: boolean;
  /** Figma's fill type: back to a colour or a gradient. */
  onType?: (type: 'solid' | Gradient['kind']) => void;
}) {
  const changed = ADJUST_KEYS.some((k) => fill.adjust[k] !== 0);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const many = !!ids && ids.length > 1;
  // (The artboard crops too, from its own Fill.)
  const cropAt = many ? null : (crop ?? { id, layer: null });
  const croppingNow = !!tools && !!cropAt && tools.cropping === cropAt.id && tools.croppingLayer === cropAt.layer;
  return (
    <>
      {onType && (
        <Row label="Type">
          {frame ? (
            <Segmented value="image" options={['solid', 'image']} labels={['Solid', 'Image']} onChange={(v) => v !== 'image' && onType('solid')} />
          ) : (
            <PaintTypePick value="image" image onChange={(v) => v !== 'image' && onType(v)} />
          )}
        </Row>
      )}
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
              if (cropAt) tools?.onCrop(m === 'crop' ? cropAt.id : null, cropAt.layer);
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
        {tools && (
          <button type="button" className="mvs-side-btn" onClick={() => tools.onChoose(ids ?? id)}>
            Replace
          </button>
        )}
        {tools && cropAt && (
          <button
            type="button"
            className={`mvs-side-btn${croppingNow ? ' is-on' : ''}`}
            onClick={() => tools.onCrop(croppingNow ? null : cropAt.id, cropAt.layer)}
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

function paintChip(value: string, grad: Gradient | null): string {
  if (grad) {
    const list = grad.stops.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ');
    if (grad.kind === 'angular') return `conic-gradient(from ${grad.angle}deg, ${list})`;
    if (grad.kind === 'radial' || grad.kind === 'diamond') return `radial-gradient(${list})`;
    return `linear-gradient(90deg, ${list})`;
  }
  return value === MIXED ? 'repeating-linear-gradient(45deg, #777 0 3px, #555 3px 6px)' : value;
}
function paintText(value: string, grad: Gradient | null): string {
  if (grad) return PAINT_TYPE_LABEL[grad.kind];
  return value === MIXED ? 'Mixed' : value;
}

type PaintType = 'solid' | Gradient['kind'] | 'image';
const PAINT_TYPE_LABEL: Record<PaintType, string> = {
  solid: 'Solid',
  linear: 'Linear',
  radial: 'Radial',
  angular: 'Angular',
  diamond: 'Diamond',
  image: 'Image',
};

/** Figma's fill type menu: Solid, the four gradients, and (for fills) Image. */
/** Where the stops sit, as a CSS gradient for the bar (left to right, whatever the kind). */
const stopsCss = (stops: Gradient['stops']) =>
  `linear-gradient(90deg, ${[...stops]
    .sort((a, b) => a.offset - b.offset)
    .map(
      (s) => `${(s.opacity ?? 1) < 1 ? `color-mix(in srgb, ${s.color} ${fmt((s.opacity ?? 1) * 100, 1)}%, transparent)` : s.color} ${fmt(s.offset * 100, 2)}%`,
    )
    .join(', ')})`;

/**
 * Figma's gradient stops: a bar with a handle per stop (drag it along; click the bar to add one there, in the colour
 * the gradient has at that point; a picked stop goes with Delete and moves with the arrow keys), a flip button, and a
 * list of stops (position, colour, opacity, remove), at least two.
 */
function GradientStops({
  grad,
  onChange,
  colour,
  onRotate,
}: {
  grad: Gradient;
  onChange: (stops: Gradient['stops'], key: string | null) => void;
  colour: (index: number) => ReactNode;
  /** Figma's Rotate 90° (not on a radial gradient, which has no direction). */
  onRotate?: () => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  // Its popup widens for the stop list. (Not a :has() rule: with the site-wide html:has() rule in theme.css, every
  // input added under it restyled the whole page.)
  useLayoutEffect(() => {
    const pop = bar.current?.closest('.mvs-paint-pop');
    pop?.classList.add('mvs-paint-pop-wide');
    return () => pop?.classList.remove('mvs-paint-pop-wide');
  }, []);
  const drag = useRef<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const on = picked !== null && picked < grad.stops.length ? picked : null;
  const at = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
  };
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const move = (i: number, offset: number, key: string | null) =>
    onChange(
      grad.stops.map((s, k) => (k === i ? { ...s, offset: round(offset) } : s)),
      key,
    );
  const remove = (i: number) => {
    if (grad.stops.length <= 2) return;
    onChange(
      grad.stops.filter((_, k) => k !== i),
      null,
    );
    setPicked(null);
  };
  const add = (offset: number) => {
    const t = round(offset);
    const op = stopOpacityAt(grad.stops, t);
    const fresh = { offset: t, color: stopColourAt(grad.stops, t), ...(op < 1 ? { opacity: round(op) } : {}) };
    const next = [...grad.stops, fresh].sort((a, b) => a.offset - b.offset);
    onChange(next, null);
    setPicked(next.indexOf(fresh));
  };
  // + adds one in the middle of the widest gap.
  const addInGap = () => {
    const o = [...grad.stops.map((s) => s.offset)].sort((a, b) => a - b);
    let best = [0, 1];
    for (let i = 1; i < o.length; i++) if (o[i] - o[i - 1] > best[1] - best[0]) best = [o[i - 1], o[i]];
    add((best[0] + best[1]) / 2);
  };
  const order = grad.stops.map((s, i) => ({ s, i })).sort((a, b) => a.s.offset - b.s.offset);
  return (
    <>
      <div className="mvs-row">
        <span className="mvs-row-label">Stops</span>
        <div className="mvs-row-controls">
          <div
            ref={bar}
            className="mvs-grad-bar"
            tabIndex={0}
            aria-label="Gradient stops"
            style={{ background: `${stopsCss(grad.stops)}, var(--mvs-checker)` }}
            onPointerDown={(e) => {
              if (e.target !== e.currentTarget) return;
              add(at(e.clientX));
            }}
            onKeyDown={(e) => {
              if (on === null) return;
              // The picked stop, not the picked shape: the app never sees these keys.
              if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault();
                e.stopPropagation();
                remove(on);
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                e.stopPropagation();
                const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.1 : 0.01);
                move(on, clamp(grad.stops[on].offset + d, 0, 1), `stop-${on}`);
              }
            }}
          >
            {grad.stops.map((s, i) => (
              <span
                key={i}
                className={`mvs-grad-stop${on === i ? ' is-on' : ''}`}
                style={{ left: `${s.offset * 100}%`, background: s.color }}
                aria-label={`Stop at ${Math.round(s.offset * 100)}%`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  bar.current?.focus();
                  setPicked(i);
                  drag.current = i;
                }}
                onPointerMove={(e) => drag.current === i && move(i, at(e.clientX), `stop-${i}`)}
                onPointerUp={() => {
                  drag.current = null;
                }}
              />
            ))}
          </div>
          <button
            type="button"
            className="mvs-icon-btn mvs-edge-btn"
            aria-label="Flip gradient"
            onClick={() =>
              onChange(
                grad.stops.map((s) => ({ ...s, offset: round(1 - s.offset) })),
                null,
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
              <path d="M7 7h11l-3-3M17 17H6l3 3" />
            </svg>
          </button>
          {onRotate && (
            <button type="button" className="mvs-icon-btn mvs-edge-btn" aria-label="Rotate gradient 90°" onClick={onRotate}>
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
                <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" />
              </svg>
            </button>
          )}
          <button type="button" className="mvs-icon-btn mvs-edge-btn" aria-label="Add gradient stop" onClick={addInGap}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>
      </div>
      {order.map(({ s, i }) => (
        <div className={`mvs-grad-stop-row${on === i ? ' is-on' : ''}`} key={i} onPointerDown={() => setPicked(i)}>
          <span className="mvs-grad-pos">
            <NumberField value={Math.round(s.offset * 100)} suffix="%" min={0} max={100} onChange={(v) => move(i, clamp(v, 0, 100) / 100, null)} />
          </span>
          <div className="mvs-grad-stop-colour">
            {colour(i)}
            <span className="mvs-grad-op">
              <NumberField
                value={Math.round((s.opacity ?? 1) * 100)}
                suffix="%"
                min={0}
                max={100}
                onChange={(v) => {
                  const op = clamp(v, 0, 100) / 100;
                  onChange(
                    grad.stops.map((x, k) => (k === i ? { ...x, opacity: op < 1 ? op : undefined } : x)),
                    null,
                  );
                }}
              />
            </span>
            <button
              type="button"
              className="mvs-icon-btn mvs-edge-btn"
              aria-label="Remove gradient stop"
              disabled={grad.stops.length <= 2}
              onClick={() => remove(i)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <path d="M5 12h14" />
              </svg>
            </button>
          </div>
        </div>
      ))}
    </>
  );
}

function PaintTypePick({ value, image, onChange }: { value: PaintType; image: boolean; onChange: (v: PaintType) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const types: PaintType[] = ['solid', ...GRADIENT_KINDS, ...(image ? (['image'] as const) : [])];
  return (
    <>
      <button
        type="button"
        className="mvs-field mvs-field--wide mvs-font-pick"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label="Paint type"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        <span>{PAINT_TYPE_LABEL[value]}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>
      <ContextMenu
        at={menu}
        items={types.map((t) => ({ label: PAINT_TYPE_LABEL[t], checked: t === value, onSelect: () => t !== value && onChange(t) }))}
        onClose={() => setMenu(null)}
      />
    </>
  );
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
    setPaintOpen(prop);
    return () => setPaintOpen(null);
  }, [isOpen, title]);
  // A tall card (an image's) moves up to fit on screen, like Figma's; taller than the screen, its body scrolls.
  const popRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = popRef.current;
    if (!open || !el) return;
    const over = el.getBoundingClientRect().bottom - (window.innerHeight - 8);
    if (over > 1) setOpen({ ...open, top: Math.max(8, open.top - over) });
  }, [open]);
  useEffect(() => {
    if (!isOpen) return;
    const close = (e: Event) => {
      if (e.type === 'resize') return setOpen(null);
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      // A variable list or create popover open on top takes the Esc first.
      if (e.type === 'keydown' && document.querySelector('.mvs-var-pop')) return;
      if (e.type === 'pointerdown') {
        const t = e.target as Element | null;
        // Menus the card opens (a colour list, a dropdown, a variable list) float outside it but belong to it.
        // (So do the gradient's handles on the canvas.)
        if (ref.current?.contains(t) || t?.closest?.('.mvs-menu-pop, .mvs-ctx, .mvs-var-pop, .mvs-grad-handle')) return;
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
  return (
    <div ref={ref}>
      <div className={`mvs-fx-row${hidden ? ' is-off' : ''}`}>
        <button
          type="button"
          className={`mvs-fx-field mvs-paint-field${isOpen ? ' is-open' : ''}`}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-label={`${title} settings`}
          onClick={(e) => toggleOpen(e.currentTarget)}
        >
          {boundVar ? (
            <VarChip colour={resolveVariable(vars!.tools.model, boundVar.id, vars!.tools.modes)} />
          ) : (
            <i className="mvs-paint-chip" style={{ background: chip }} aria-hidden="true" />
          )}
          <span className={boundVar ? 'mvs-paint-var' : undefined}>{boundVar ? leafOf(boundVar.name) : text}</span>
          {meta && !boundVar && <em>{meta}</em>}
        </button>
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
                onPick={(id) => vars.tools.onBind(id, vars.paint, vars.ids)}
                onEdit={() => {
                  setOpen(null);
                  vars.tools.onOpen();
                }}
              />
            ) : (
              children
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
          onStyle={vars.tools.onCreateStyle ? (name) => vars.tools.onCreateStyle!(vars.paint, name, vars.colour) : undefined}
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
function AppliedEffects({
  tools,
  applied,
  title,
  px,
  all,
  vars,
}: {
  tools: LogoTools;
  applied: LiveEffect[];
  title: string;
  px: number;
  all?: boolean;
  vars?: VarTools;
}) {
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
      if (e.type === 'keydown' && document.querySelector('.mvs-var-pop')) return;
      if (e.type === 'pointerdown' && (e.target as Element | null)?.closest?.('.mvs-var-pop, .mvs-ctx, .mvs-menu-pop')) return;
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
  }, [at]);
  const add = () => {
    const e = fxDefault('soft', px);
    if (e?.kind === 'soft') tools.run('live-soft', { all, x: e.dx, y: e.dy, amount: e.r, color: e.color });
  };
  /** Opens a row's settings beside the panel it's in: left of the right panel, right of a panel on the left. */
  const openAt = (i: number, el: HTMLElement) => {
    if (at === i) return setOpen(null);
    const row = el.getBoundingClientRect();
    const box = (el.closest('aside, .mvs-logo-pop') ?? el).getBoundingClientRect();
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
  const rows = picked ? effectRows(picked, (effect) => tools.run('live-set', { all, count: at, effect }), slot) : null;
  return (
    <Section
      title={title}
      action={
        <button type="button" className="mvs-icon-btn" aria-label="Add effect" onClick={add}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M12 6v12M6 12h12" />
          </svg>
        </button>
      }
    >
      <div ref={ref}>
        {applied.length > 0 && (
          <div className="mvs-fx-list">
            {applied.map((e, i) => (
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
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 12h12" />
                  </svg>
                </button>
              </div>
            ))}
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
                <label className={`mvs-swatch mvs-swatch--small${color === null ? ' is-auto' : ''}`} style={color ? { background: color } : undefined}>
                  <input type="color" value={color ?? '#ffffff'} aria-label="Pick pattern colour" onChange={(e) => setColor(toHex6(e.target.value))} />
                </label>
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

/** A colour square that opens the system picker: for rows of colours where a full field won't fit. */
function SwatchPick({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="mvs-pop-swatch" style={{ background: value }} aria-label={label}>
      <input type="color" value={HEX.test(value) ? toHex6(value) : '#000000'} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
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
function layerTitle(doc: SvgDoc, ids: number[]): string {
  const layer = selectedLayer(doc, ids);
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
function PickMenu<T extends string>({
  label,
  value,
  items,
  onPick,
}: {
  label: string;
  value: T;
  items: { value: T; label: string }[];
  onPick: (v: T) => void;
}) {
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
        <span>{items.find((it) => it.value === value)?.label}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>
      <ContextMenu
        at={menu}
        items={items.map((it) => ({ label: it.label, checked: it.value === value, onSelect: () => onPick(it.value) }))}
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
function LayoutGridSection({
  list,
  width,
  height,
  onApplyAll,
  onChange,
}: {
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
        <>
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
          <ContextMenu at={addMenu} items={addItems} onClose={() => setAddMenu(null)} />
        </>
      }
    >
      {list.map((g, i) => (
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
              <ColorField value={g.color} auto={false} onChange={(v) => HEX.test(v) && put(i, { ...g, color: toHex6(v) }, `layout:${i}:color`)} />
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
