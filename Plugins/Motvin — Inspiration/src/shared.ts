/**
 * What the panel (src/ui) and the main code (src/code.ts) say to each other,
 * and the shapes the Motvin API answers with (motvin-backend
 * src/modules/figma/figma.controller.ts).
 */

/** iOS, Web Apps and Webs: separate libraries that never mix. */
export type Platform = 'ios' | 'webapp' | 'site';

export const PLATFORM_LABEL: Record<Platform, string> = { ios: 'iOS', webapp: 'Web Apps', site: 'Webs' };

export interface Rendition {
  width: number;
  height: number;
  parts: number;
  full: boolean;
  frame: { width: number; height: number };
}

export interface AppRef {
  id: string;
  name: string;
  slug: string;
  /** The app's logo: a public image path on the Motvin API. */
  logo: string | null;
}

export interface Screen {
  id: string;
  name: string;
  app: AppRef;
  platform: Platform;
  screen_type: string;
  states: string[];
  description: string | null;
  page_url: string;
  attribution: string | null;
  image: Rendition;
}

export interface Step extends Screen {
  position: number;
  action: { kind: string; label: string | null } | null;
}

export interface Flow {
  id: string;
  name: string;
  app: AppRef;
  platform: Platform;
  category: string;
  summary: string | null;
  steps: number;
  cover_id: string | null;
  page_url: string;
}

/** A screen with its image parts downloaded, top to bottom, ready for the canvas. */
export interface PlacedScreen {
  screen: Screen;
  parts: Uint8Array[];
}

export interface Session {
  access_token: string;
  refresh_token: string;
  /** When the access token runs out, ms since the epoch. */
  expires_at: number;
  email: string;
  client_id: string;
}

/** The person's panel settings, kept on their computer with the sign-in. */
export type Layout = 'group' | 'free';

export interface Prefs {
  /** "auto" follows Figma's own theme. */
  theme: 'auto' | 'light' | 'dark';
  /** Put the app name, screen type and a Motvin link under each screen. */
  captions: boolean;
  /** How big the results grid draws each screen. */
  size: 's' | 'm' | 'l';
  /** What the person searched for lately, newest first. */
  recent: string[];
  /** Where added screens land: centred in view, or beside what is selected on the canvas. */
  placement: Placement;
  /** The first-run tour has been seen (finished or skipped). */
  welcomed: boolean;
  /**
   * How added screens are laid out: "group" puts each platform's screens, and each platform's flows, in a section
   * of their own; "free" leaves them loose on the canvas, one after another, 6 to a row.
   */
  layout: Layout;
}

export type Placement = 'view' | 'selection';

/** A note's type (Notes): its colour and the small label on it. */
export type NoteKind = 'note' | 'good' | 'issue' | 'question';
export const NOTE_KINDS: { kind: NoteKind; label: string }[] = [
  { kind: 'note', label: 'Note' },
  { kind: 'good', label: 'Good' },
  { kind: 'issue', label: 'Issue' },
  { kind: 'question', label: 'Question' },
];

/** One annotation already on the selected layer: its words, its note type (when its category is one of ours), its category colour. */
export interface AnnotationItem {
  text: string;
  kind: NoteKind | null;
  color: string | null;
}

/** The panel's size limits, and where it opens the first time. */
export const PANEL = { width: 520, height: 720, minWidth: 520, minHeight: 480, maxWidth: 1200, maxHeight: 1400 };

export const DEFAULT_PREFS: Prefs = { theme: 'auto', captions: true, size: 'm', recent: [], placement: 'view', welcomed: false, layout: 'group' };

// ───────────────────────────────────────────── panel → main

export type ToMain =
  | { type: 'load-session' }
  | { type: 'save-session'; session: Session | null }
  | { type: 'save-prefs'; prefs: Prefs }
  | { type: 'open-url'; url: string }
  /** Brings what is selected on the canvas into view (the layer name in the note box). */
  | { type: 'show-selection' }
  | { type: 'place-screens'; screens: PlacedScreen[]; captions: boolean; placement: Placement; layout: Layout }
  | { type: 'place-flow'; flow: Flow; steps: { step: Step; parts: Uint8Array[] }[]; captions: boolean; placement: Placement; layout: Layout }
  /** Compare ("Arattai vs Netflix · Login"): one board, a row of screens for each app, under the title. */
  | { type: 'place-compare'; title: string; rows: PlacedScreen[][]; placement: Placement; layout: Layout }
  | { type: 'notify'; message: string; error?: boolean }
  /** A numbered note beside what is selected on the canvas (Notes); nothing leaves Figma. */
  | { type: 'add-note'; text: string; kind: NoteKind }
  /** An annotation, by its place in a layer's list (the selected layer, or the one named): new words or type, or gone. */
  | { type: 'update-annotation'; index: number; text: string; kind: NoteKind; id?: string }
  | { type: 'delete-annotation'; index: number; id?: string }
  /** Colours: a screen's main colours as a small labelled palette on the canvas. */
  | { type: 'place-swatches'; title: string; colors: string[]; platform: Platform; placement: Placement; layout: Layout }
  /** Moodboard: the Motvin screens in the selection, copied onto one titled board beside it. */
  | { type: 'make-board'; layout: Layout }
  /** Saved tab: every annotated layer on the page; and selecting one of them on the canvas. */
  | { type: 'list-saved' }
  | { type: 'show-layer'; id: string }
  /** "Reset plugin": the panel back to its first size (the saved size is forgotten). */
  | { type: 'reset-size' }
  /**
   * Dragging a resize edge or corner: `dx`/`dy` is how far the pointer has moved since `resize-start`. Left and top
   * edges move the window too, so its far side stays put. `save` on release keeps the size for next time.
   */
  | { type: 'resize-start' }
  | { type: 'resize'; edge: ResizeEdge; dx: number; dy: number; save?: boolean };

/** Which side or corner of the panel is dragged: n, s, e, w, or a corner like se. */
export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

// ───────────────────────────────────────────── main → panel

export type ToUi =
  | { type: 'session'; session: Session | null; prefs: Prefs }
  | { type: 'placed'; count: number }
  | { type: 'place-failed'; message: string }
  /** What is selected on the canvas, for the Note button: how many things, and the name of the one a note would go beside. */
  | { type: 'selection'; count: number; target: string | null; targetId: string | null; annotations: AnnotationItem[]; screens: number }
  | { type: 'saved'; layers: { id: string; name: string; annotations: AnnotationItem[] }[] }
  /** An annotation changed somewhere on the page (here or in Figma): the Saved tab asks again. */
  | { type: 'annotations-changed' }
  | { type: 'note-added' }
  | { type: 'note-updated' }
  | { type: 'note-deleted' }
  | { type: 'note-failed'; message: string };

/** Screens arrive in parts of at most this many pixels tall (Figma's image size limit). */
export const PART_HEIGHT = 4096;

/**
 * The watermark bar's height in image pixels, as motvin.com's downloads size it: measured from the screenshot as if
 * it were a phone, so a wide web screen gets the same slim strip as a phone does.
 */
export function barPixels(width: number, height: number): number {
  const PHONE_RATIO = 1170 / 2532;
  const S = (Math.min(width, height * PHONE_RATIO) / 245.91) * 0.85;
  return Math.round(28 * S);
}
