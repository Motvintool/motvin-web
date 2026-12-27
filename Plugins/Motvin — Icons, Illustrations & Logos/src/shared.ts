/**
 * What the panel (src/ui) and the main code (src/code.ts) say to each other.
 *
 * "Motvin — Icons, Illustrations & Logos": Motvin's three vector libraries (motvin-backend src/modules/icons, logos,
 * illustrations; public, read-only, at /api/{library}/…), placed on the canvas as editable vectors. A sibling of the
 * "Motvin — Inspiration" plugin (../Motvin — Inspiration): the same panel, sign-in and settings, its own library.
 */

/** The three libraries: separate, each with its own styles, categories and sets. */
export type Library = 'icons' | 'logos' | 'illustrations';

export const LIBRARY_LABEL: Record<Library, string> = { icons: 'Icons', logos: 'Logos', illustrations: 'Illustrations' };

export interface Session {
  access_token: string;
  refresh_token: string;
  /** When the access token runs out, ms since the epoch. */
  expires_at: number;
  email: string;
  client_id: string;
}

/** Where added items land, as in the Inspiration plugin: in view (carrying on the last row), or next to the selection. */
export type Placement = 'view' | 'selection';
/**
 * How added items sit on the canvas: "group" keeps each library in a section of its own ("Motvin · Icons",
 * "Motvin · Logos", "Motvin · Illustrations"); "free" leaves them loose on the canvas, in rows.
 */
export type Layout = 'group' | 'free';

/** The person's panel settings, kept on their computer with the sign-in. */
export interface Prefs {
  /** "auto" follows Figma's own theme. */
  theme: 'auto' | 'light' | 'dark';
  /** How big the results grid draws each item. */
  size: 's' | 'm' | 'l';
  /** What the person searched for lately, newest first. */
  recent: string[];
  placement: Placement;
  layout: Layout;
  /** The first-run tour has been seen (finished or skipped). */
  welcomed: boolean;
  /** The library last open. */
  library: Library;
  /**
   * The look items are added in: colour (icons, solid logos and solid illustrations), size in px per library, stroke
   * for line icons. An empty colour is the default: items come in their own ink (DEFAULT_INK), shown light on a dark
   * panel.
   */
  color: string;
  sizes: Record<Library, number>;
  stroke: number;
  /**
   * What was added lately, per library, newest first (at most RECENT_ITEMS): the items as the API gave them
   * (normalised LibraryItems from the website's code), so Recent can draw and add them again without a search.
   */
  used: Record<Library, unknown[]>;
}

export const RECENT_ITEMS = 24;

/** The panel's size limits, and where it opens the first time (as the Inspiration plugin). */
export const PANEL = { width: 480, height: 720, minWidth: 480, minHeight: 480, maxWidth: 1200, maxHeight: 1400 };

/** The sizes each library is added at: icons small, logos medium, illustrations large. */
export const SIZES: Record<Library, readonly number[]> = { icons: [16, 20, 24, 32, 48, 64], logos: [24, 32, 48, 64, 96, 128], illustrations: [96, 160, 240, 320, 480] };
export const STROKES = [1, 1.25, 1.5, 1.75, 2, 2.5] as const;

/** The ink used when no colour is picked. */
export const DEFAULT_INK = '#0F1116';

/** The colour items are drawn in: the one picked, or the default ink. */
export const inkOf = (color: string) => color || DEFAULT_INK;

export const DEFAULT_PREFS: Prefs = {
  theme: 'auto',
  size: 'm',
  recent: [],
  placement: 'view',
  layout: 'group',
  welcomed: false,
  library: 'icons',
  color: '',
  sizes: { icons: 24, logos: 64, illustrations: 240 },
  stroke: 1.75,
  used: { icons: [], logos: [], illustrations: [] },
};

/** One item ready for the canvas: its finished SVG and what it is, for its layer name and swaps. */
export interface PlacedItem {
  svg: string;
  name: string;
  library: Library;
  /** The item's id, set and style, kept on the layer (pluginData) so it can be told apart later. */
  id: string;
  source: string;
  style: string;
}

// ───────────────────────────────────────────── panel → main

export type ToMain =
  | { type: 'load-session' }
  | { type: 'save-session'; session: Session | null }
  | { type: 'save-prefs'; prefs: Prefs }
  | { type: 'open-url'; url: string }
  | { type: 'notify'; message: string; error?: boolean }
  /** Add one or more items: in view or next to the selection, in rows, grouped per library or loose. */
  | { type: 'place-items'; items: PlacedItem[]; placement: Placement; layout: Layout }
  /** Swap: each selected layer is replaced by the item, in the same spot, parent and size. */
  | { type: 'swap-items'; item: PlacedItem }
  /** Recolour: every Motvin item in the selection (or inside selected frames) painted in this colour. */
  | { type: 'recolor-items'; color: string }
  /** Set board: the selected Motvin items copied onto a titled board, in a grid with their names. */
  | { type: 'make-board' }
  /** "Reset plugin": the panel back to its first size (the saved size is forgotten). */
  | { type: 'reset-size' }
  | { type: 'resize-start' }
  | { type: 'resize'; edge: ResizeEdge; dx: number; dy: number; save?: boolean };

/** Which side or corner of the panel is dragged: n, s, e, w, or a corner like se. */
export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

// ───────────────────────────────────────────── main → panel

export type ToUi =
  | { type: 'session'; session: Session | null; prefs: Prefs }
  | { type: 'placed'; count: number }
  | { type: 'place-failed'; message: string }
  /** What is selected on the canvas, sent as it changes: how many layers a swap would replace. */
  | { type: 'selection'; count: number; frame: boolean; items: number }
  /** A recolour finished: how many items changed, and how many kept their own colours (multi-colour logos, say). */
  | { type: 'recolored'; count: number; kept: number };

/** What a drag from the panel carries to the canvas (figma.on('drop') reads it as dropMetadata). */
export interface DropData {
  motvin: 1;
  item: PlacedItem;
}
