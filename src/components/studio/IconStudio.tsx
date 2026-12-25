'use client';

import { THEME_OPTIONS, iconInk, useStudioTheme } from '@/lib/studio/theme';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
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
  type StudioProject,
  type StudioTool,
} from '@/lib/studio/files';
import { toDataUrl, toPngDataUrl } from '@/lib/render/editor';
import {
  addPath,
  appendPoint,
  convertToPath,
  deleteNodes,
  deletePoint,
  deletePoints,
  closePath,
  penBend,
  movePointsIn,
  duplicateNodes,
  flipNodes,
  joinNodes,
  setAttrsOn,
  moveHandleIn,
  splitNode,
  translateNodes,
  iconSize,
  setSize,
} from '@/lib/studio/edit';
import { parsePath, type Point } from '@/lib/studio/pathData';
import { shapeHandles } from '@/lib/studio/shapes';
import { continueFrom, joinEnds, openEnds } from '@/lib/studio/points';
import { CODE_FORMATS, codeFor, componentName, decodeValue, exportSvg, slugName, studioHref, type CodeFormat } from '@/lib/studio/share';
import { applyEdits, attr, inherited, isLocked, NAME_ATTR, nameLayers, parseSvg, viewBoxOf } from '@/lib/studio/svgDoc';
import { convertToStroke, strokeTargets } from '@/lib/studio/centerline';
import { prettifySvg, tidySvg } from '@/lib/studio/tidy';
import { EditPanel, ModeSwitch, type LogoTools, type PanelMode } from './EditPanel';
import { mirrorCopy, repeatAround } from '@/lib/studio/logo';
import { addText, DEFAULT_TEXT, loadFont, outlineText, setText, textOf } from '@/lib/studio/text';
import type { TypingState } from './TextTyping';
import { AssetsPanel } from './AssetsPanel';
import { isPastableSvg, pasteShapes, shapesToSvg } from '@/lib/studio/clipboard';
import { booleanShapes, loadPaper, offsetPath, outlineStroke, type BooleanOp } from '@/lib/studio/boolean';
import { simplifyPaths } from '@/lib/studio/regions';
import { pixelFit } from '@/lib/studio/vector';
import { VectorBar } from './VectorBar';
import { alignFrames, distributeFrames, framesBounds, placeFrames, tidyFrames, type FrameBox, type FrameMove } from '@/lib/studio/frames';
import type { VectorTool } from './VectorLayer';
import {
  alignNodes,
  groupNodes,
  moveNodesTo,
  reorderNodes,
  markCutSpot,
  parentPick,
  selectedLayer,
  siblingPick,
  setLocked,
  splitPreview,
  ungroupNodes,
  type LayerOrder,
} from '@/lib/studio/edit';
import { AppMenu, ContextMenu, ToolIcon, type Menu, type MenuItem } from './MenuBar';
import { CopyButton } from './CopyButton';
import { LayersPanel } from './LayersPanel';
import { PanelResizer, useSavedPanelWidths } from './PanelResizer';
import { highlight, SourceEditor, type Mark } from './SourceEditor';
import { EMPTY_SELECTION, FRAME_SELECTION, snapStep, type Selection, type Tool } from './StudioCanvas';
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

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
const noSubscribe = () => () => {};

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
};

/** One undo step: the whole file as it was (every icon, its name and place) and which icon was open. Like Figma, one
 * history covers the file: drawing, adding, deleting, moving and renaming icons all undo in order. */
/** One undo step: the file, the open icon, and what was picked then (undo brings the picking back too, like Figma). */
type Snapshot = { frames: StudioFrame[]; activeId: string; selection?: Selection };
const freshHistory = () => ({ past: [] as Snapshot[], future: [] as Snapshot[], lastKey: null as string | null, lastAt: 0 });
const newFrameId = () => `icon-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** What the file store keeps, as one string, to tell whether anything changed since the last save. */
const saveKey = (fileName: string, frames: StudioFrame[]) => JSON.stringify([fileName, frames]);

type SaveState = 'saved' | 'saving' | 'error';

export function IconStudio({ initialValue, initialName, file }: { initialValue: string | null; initialName: string | null; file?: StudioFileRef }) {
  const { theme, resolved: shade, setTheme } = useStudioTheme();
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
  const [frames, setFrames] = useState<StudioFrame[]>(() => (file?.frames?.length ? file.frames : [{ id: newFrameId(), name, source, x: 0, y: 0 }]));
  const [activeId, setActiveId] = useState(() => frames[0].id);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const { owner: signedInOwner } = useOwner();
  const { open: openAuth } = useAuthModal();
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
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
  // The shape button keeps showing the last shape used, like Figma's.
  const [lastShape, setLastShape] = useState<'rect' | 'ellipse' | 'line' | 'polygon' | 'star'>('rect');
  // Vector edit mode (Enter or double-click a shape), with Figma's bar of tools over the toolbar.
  const [vector, setVector] = useState<VectorTool | null>(null);
  const [keylines, setKeylines] = useState(false);
  const [rulers, setRulers] = useState(false);
  // Pointing at Split: the canvas shows the pieces it will make.
  const [splitHover, setSplitHover] = useState(false);
  const [penPath, setPenPath] = useState<number | null>(null);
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
  const closeContext = useCallback(() => setContextAt(null), []);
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
  const frameNames = allFrames.map((f) => `${f.id}\u0000${f.name}`).join('\u0001');
  const layerFrames = useMemo(() => frameNames.split('\u0001').map((x) => ({ id: x.split('\u0000')[0], name: x.split('\u0000')[1] })), [frameNames]);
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
  // The pen's last point, so the canvas can draw a line from it to the pointer, like Figma.
  const penFrom = useMemo(() => {
    const node = tool === 'pen' && penPath !== null ? doc.nodes[penPath] : undefined;
    if (node?.tag !== 'path') return null;
    const segs = parsePath(attr(node, 'd') ?? '');
    const last = segs[segs.length - 1];
    return last && last.cmd !== 'Z' ? last.end : null;
  }, [doc, penPath, tool]);
  const viewBox = viewBoxOf(doc);
  const svgOut = useMemo(() => exportSvg(doc), [doc]);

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
      frames: framesRef.current.map((f) => (f.id === activeRef.current ? { ...f, name: nameRef.current, source: sourceRef.current } : f)),
      activeId: activeRef.current,
      selection: selectionRef.current,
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

  /** Makes `next` the source as a new undo step. A repeated `key` within a moment joins the last step. */
  const commit = useCallback(
    (raw: string, key: string | null = null) => {
      // Typing in the code view is left as typed (names appearing under the caret would get in the way).
      const next = key === 'type' ? raw : nameLayers(raw);
      if (next === sourceRef.current) return;
      pushPast(snapshot(), key);
      sourceRef.current = next;
      setSource(next);
    },
    [pushPast, snapshot],
  );

  const beginEdit = useCallback(() => {
    pushPast(snapshot(), null);
    return sourceRef.current;
  }, [pushPast, snapshot]);

  // Live drag results: the ref is current at once, the screen updates at most once per frame.
  const liveFrame = useRef(0);
  const live = useCallback((next: string) => {
    sourceRef.current = nameLayers(next);
    if (liveFrame.current) return;
    liveFrame.current = requestAnimationFrame(() => {
      liveFrame.current = 0;
      setSource(sourceRef.current);
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(liveFrame.current), []);

  /** Puts the file back as `snap` had it, opening the icon that changed (like Figma jumping to the undone change). */
  const restore = useCallback((snap: Snapshot) => {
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
    if (switched) setSelection(FRAME_SELECTION);
    else if (snap.selection) setSelection(snap.selection);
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
  const [savedKey] = useState(() => saveKey(fileName, allFrames));
  const savedRef = useRef(savedKey);
  useEffect(() => {
    if (!file) return;
    const key = saveKey(fileName, allFrames);
    if (key === savedRef.current) return;
    const id = window.setTimeout(() => {
      setSaveState('saving');
      // The first icon is also the file's own source (its thumbnail in My files).
      updateFile(file.owner, file.id, { name: fileName, source: allFrames[0].source, frames: allFrames })
        .then((saved) => {
          savedRef.current = key;
          setSaveState(saved ? 'saved' : 'error');
        })
        .catch(() => setSaveState('error'));
    }, 500);
    return () => window.clearTimeout(id);
  }, [allFrames, fileName, file]);

  // Don't lose the last half second of work when the tab closes.
  useEffect(() => {
    if (!file) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (saveKey(fileName, allFrames) !== savedRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [allFrames, fileName, file]);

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
  const newFolder = async (folderName: string) => {
    if (!file) return;
    const made = await createProject(file.owner, folderName);
    setFolders((list) => [...(list ?? []), made].sort((a, b) => a.name.localeCompare(b.name)));
    moveToFolder(made.id);
    flash(`Moved to ${made.name}`);
  };
  const changeKind = (k: StudioTool) => {
    if (!file || k === kind) return;
    setKind(k);
    void updateFile(file.owner, file.id, { tool: k }, { touch: false });
    flash(k === 'logo' ? 'Logo: free canvas, no pixel snapping' : 'Icon: snaps to the pixel grid');
  };
  const moveToFolder = (id: string | null) => {
    if (!file) return;
    setProjectId(id);
    void updateFile(file.owner, file.id, { projectId: id }, { touch: false });
  };

  /* ----------------------------------------------------------- frames */

  /** Every icon with the one being edited written back into the list. */
  const syncedFrames = useCallback(
    () => framesRef.current.map((f) => (f.id === activeRef.current ? { ...f, name: nameRef.current, source: sourceRef.current } : f)),
    [],
  );

  /** Makes `target` the icon being edited. */
  const loadFrame = useCallback((target: StudioFrame, list: StudioFrame[]) => {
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
    setSelection(FRAME_SELECTION);
    setPicked([]);
    setPenPath(null);
  }, []);

  const activateFrame = useCallback(
    (id: string) => {
      if (id === activeRef.current) return setSelection(FRAME_SELECTION);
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
        rest = [{ id: newFrameId(), name: 'Icon 1', source: newBlank(), x: first?.x ?? 0, y: first?.y ?? 0 }];
        setFitSignal((n) => n + 1);
        return loadFrame(rest[0], rest);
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
      const copies = chosen.map((f) => {
        const name = isAutoName(f.name) ? nextIconName(names) : f.name;
        names.push(name);
        return { ...f, id: newFrameId(), name, x: f.x - left + right + gap };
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
  /** ⌥-drag, like Figma: copies of `ids` on the same spot, which the drag then moves (the originals stay). One undo step with the move. */
  const copyFramesInPlace = useCallback(
    (ids: string[]) => {
      const list = syncedFrames();
      const names = list.map((f) => f.name);
      const copies = list
        .filter((f) => ids.includes(f.id))
        .map((f) => {
          const name = isAutoName(f.name) ? nextIconName(names) : f.name;
          names.push(name);
          return { ...f, id: newFrameId(), name };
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
      const frame: StudioFrame = { id: newFrameId(), name: nextName, source: copy ? current.source : newBlank(), x: right + gap, y: current.y };
      record();
      loadFrame(frame, [...list, frame]);
      setFitSignal((n) => n + 1);
    },
    [syncedFrames, loadFrame, record],
  );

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
  const pickedSvg = useCallback(() => (sel.ids.length && shapesToSvg(sourceRef.current, sel.ids)) || exportSvg(parseSvg(sourceRef.current)), [sel]);
  /** ⇧⌘C: a PNG of the picked shapes (or the icon), 512px, to paste into chats, docs or design apps. */
  const copyPng = useCallback(() => {
    const ink = pickedSvg().replace(/currentColor/g, '#0b0c0e');
    // The image is made inside the clipboard write, so the browser still counts it as part of the click.
    const png = toPngDataUrl(ink, 512).then((url) => fetch(url).then((r) => r.blob()));
    navigator.clipboard
      .write([new ClipboardItem({ 'image/png': png })])
      .then(() => flash('PNG copied'))
      .catch(() => flash('Copy failed — your browser blocked the clipboard'));
  }, [pickedSvg, flash]);
  /** Copy properties (⌥⌘C) / Paste properties (⌥⌘V): the colours, line and opacity of one shape onto others. */
  const copiedLook = useRef<Record<string, string | null> | null>(null);
  const [hasLook, setHasLook] = useState(false);
  const copyLook = useCallback(() => {
    const n = doc.nodes[sel.ids[0]];
    if (!n) return;
    copiedLook.current = {
      ...Object.fromEntries(LOOK_ATTRS.map((k) => [k, inherited(doc, n, k) ?? null])),
      opacity: attr(n, 'opacity') ?? null,
    };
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
    commit(setAttrsOn(sourceRef.current, [...ids], look));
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
      commit(deleteNodes(sourceRef.current, sel.ids));
      setSelection(EMPTY_SELECTION);
    } else if (sel.frame) {
      // The artboard itself is selected: Delete removes the icon, like deleting a Figma frame.
      deleteFrame();
    }
  }, [sel, commit, deleteFrame]);

  const canSplit = sel.ids.length === 1 && doc.nodes[sel.ids[0]]?.tag === 'path' && splitNode(source, sel.ids[0], sel.point?.key).source !== source;

  const split = useCallback(() => {
    if (sel.ids.length !== 1) return;
    const cut = splitPreview(sourceRef.current, sel.ids[0], sel.point?.key)?.cut;
    const result = splitNode(sourceRef.current, sel.ids[0], sel.point?.key);
    if (result.source === sourceRef.current) return;
    if (cut) markCutSpot(cut);
    commit(result.source);
    setSelection({ ids: result.select ?? [], point: null });
  }, [sel, commit]);

  const join = useCallback(() => {
    const result = joinNodes(sourceRef.current, sel.ids);
    commit(result.source);
    setSelection({ ids: result.select ?? [], point: null });
  }, [sel, commit]);

  const duplicate = useCallback(() => {
    // With the icon itself selected (its frame), ⌘D copies the whole icon, like duplicating a Figma frame.
    if (!sel.ids.length && sel.frame) return addFrame(true);
    if (!sel.ids.length) return;
    const result = duplicateNodes(sourceRef.current, sel.ids);
    commit(result.source);
    setSelection({ ids: result.select ?? [], point: null });
  }, [sel, commit, addFrame]);

  const toPath = useCallback(() => commit(convertToPath(sourceRef.current, sel.ids)), [sel, commit]);
  const flip = useCallback((axis: 'h' | 'v') => commit(flipNodes(sourceRef.current, sel.ids, axis)), [sel, commit]);

  /** Layer order, group and ungroup, like Figma's Object menu. */
  const applyResult = useCallback(
    (result: { source: string; select?: number[] }) => {
      if (result.source === sourceRef.current) return;
      commit(result.source);
      setSelection({ ids: result.select ?? [], point: null });
    },
    [commit],
  );

  // The layer list's handlers and icons stay the same object between edits, so it only redraws when it changes.
  const addLayerFrame = useCallback(() => addFrame(false), [addFrame]);
  const toggleVisible = useCallback(
    (id: number, visible: boolean) => commit(setAttrsOn(sourceRef.current, [id], { visibility: visible ? null : 'hidden' })),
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
  const toggleLayerLock = useCallback((id: number, locked: boolean) => commit(setLocked(sourceRef.current, [id], locked)), [commit]);
  const moveLayers = useCallback(
    (ids: number[], target: number, place: Parameters<typeof moveNodesTo>[3]) => applyResult(moveNodesTo(sourceRef.current, ids, target, place)),
    [applyResult],
  );
  const arrange = useCallback((order: LayerOrder) => sel.ids.length && applyResult(reorderNodes(sourceRef.current, sel.ids, order)), [sel, applyResult]);
  const group = useCallback(() => sel.ids.length && applyResult(groupNodes(sourceRef.current, sel.ids)), [sel, applyResult]);
  const ungroup = useCallback(() => sel.ids.length && applyResult(ungroupNodes(sourceRef.current, sel.ids)), [sel, applyResult]);
  /** Union / Subtract / Intersect / Exclude, like Figma's boolean operations (two or more shapes). */
  const combine = useCallback(
    async (op: BooleanOp) => {
      if (sel.ids.length < 2) return flash('Select two or more shapes');
      try {
        applyResult(await booleanShapes(sourceRef.current, sel.ids, op));
      } catch {
        flash('Could not combine those shapes');
      }
    },
    [sel, applyResult, flash],
  );
  /** Outline stroke: the stroke becomes a filled shape. */
  const outline = useCallback(async () => {
    if (!sel.ids.length) return;
    try {
      const result = await outlineStroke(sourceRef.current, sel.ids);
      if (result.source === sourceRef.current) return flash('Nothing with a stroke selected');
      applyResult(result);
    } catch {
      flash('Could not outline that stroke');
    }
  }, [sel, applyResult, flash]);
  /** Logo files: Illustrator-like repeat, mirror and offset for the picked shapes, around the logo's centre. */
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
      onOffset: (by, corners) =>
        void offsetPath(sourceRef.current, sel.ids, by, corners)
          .then((result) => (result.source === sourceRef.current ? flash('Nothing to offset') : applyResult(result)))
          .catch(() => flash('Could not offset that shape')),
    };
  }, [kind, doc, sel, applyResult, flash, swatches, file, commit]);

  /** Convert to stroke: the reverse of Outline stroke; a filled outline becomes lines down its middle, with a stroke. */
  const toStroke = useCallback(async () => {
    if (!sel.ids.length) return;
    try {
      const result = await convertToStroke(sourceRef.current, sel.ids);
      if (result.source === sourceRef.current) return flash('Pick a filled shape to turn into strokes');
      applyResult(result);
    } catch {
      flash('Could not turn that shape into strokes');
    }
  }, [sel, applyResult, flash]);
  // Something picked is filled and has no stroke of its own: Convert to stroke can work on it.
  const canStroke = strokeTargets(doc, sel.ids).length > 0;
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
    commit(setLocked(sourceRef.current, targets, !lockedNow));
    if (!lockedNow) select(EMPTY_SELECTION);
  }, [sel, commit, select]);
  const toggleHidden = useCallback(() => {
    if (!sel.ids.length) return;
    const d = parseSvg(sourceRef.current);
    const hiddenNow = sel.ids.every((id) => d.nodes[id] && attr(d.nodes[id], 'visibility') === 'hidden');
    commit(setAttrsOn(sourceRef.current, sel.ids, { visibility: hiddenNow ? null : 'hidden' }));
  }, [sel, commit]);
  /** Text being typed on the canvas: placed with the Text tool, or opened with a double-click or Enter. */
  const [typingText, setTypingText] = useState<{ id: number; fresh: boolean } | null>(null);
  /** Vector edit mode is on while something is selected; deselecting leaves it, like Figma. */
  const vectorOn = vector !== null && sel.ids.length > 0 && tool === 'select';
  const enterVector = useCallback(() => {
    if (!sel.ids.length) return;
    const d = parseSvg(sourceRef.current);
    // Editable text opens for typing instead (its points come with Create outlines).
    if (sel.ids.length === 1 && textOf(d.nodes[sel.ids[0]])) return setTypingText({ id: sel.ids[0], fresh: false });
    // Point tools work on paths, so rectangles, circles and lines become paths (Figma does the same).
    if (sel.ids.some((id) => d.nodes[id] && d.nodes[id].tag !== 'path')) commit(convertToPath(sourceRef.current, sel.ids));
    void loadPaper();
    setTool('select');
    setVector('move');
  }, [sel, commit]);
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
        commit(translateNodes(src, sel.ids, dx, dy), 'nudge');
      }
    },
    [sel, doc, commit],
  );

  const chooseTool = useCallback((next: Tool) => {
    penOut.current = null;
    if (next === 'rect' || next === 'ellipse' || next === 'line' || next === 'polygon' || next === 'star') setLastShape(next);
    setTool(next);
    setPenPath(null);
    setVector(null);
  }, []);

  /** Logos: the Text tool's click places text there and starts typing (its placeholder picked), like Illustrator. */
  const textClick = useCallback(
    (at: Point) => {
      const [, , vw] = viewBoxOf(doc);
      const t = { ...DEFAULT_TEXT, text: 'Text', size: Math.max(8, Math.round(vw * 0.15)) };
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
      setPenPath(id);
      if (id !== null) setSelection({ ids: [id], point: { id, key: '0:end' } });
    },
    [penPath, commit],
  );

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

  /** Pastes like Figma: copied icons come back as icons; shapes go into the open icon; an SVG from elsewhere goes into
   * the open icon when it (or a shape in it) is selected, otherwise it becomes a new icon. */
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
      if (intoIcon) {
        const result = pasteShapes(sourceRef.current, text.slice(text.search(/<svg[\s>]/i)));
        if (!result) return flash('Nothing to paste');
        commit(result.source);
        setSelection({ ids: result.select ?? [], point: null });
        return;
      }
      const start = text.search(/<svg[\s>]/i);
      placeCopies([{ id: '', name: 'pasted', source: prettifySvg(text.slice(start)), x: 0, y: 0 }]);
    },
    [placeCopies, flash, sel, doc, commit],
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
  }, [copySelection, cutSelection, pasteText]);

  const pasteSvg = async () => {
    try {
      pasteText(await navigator.clipboard.readText());
    } catch {
      flash('Paste blocked — use ⌘V instead');
    }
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

  /* -------------------------------------------------------- keyboard */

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
        redo();
        return;
      }
      if (typing) return;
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
      if (!mod && !e.altKey && e.shiftKey && e.code === 'KeyR') {
        e.preventDefault();
        return setRulers((v) => !v);
      }
      if (!mod && !e.altKey && e.shiftKey && e.code === 'KeyK') {
        e.preventDefault();
        return setKeylines((v) => !v);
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
      } else if (mod && k === 'a') {
        e.preventDefault();
        selectAll();
      } else if (!mod && e.altKey && e.shiftKey && ['KeyU', 'KeyS', 'KeyI', 'KeyE'].includes(e.code)) {
        // Figma's boolean keys: ⌥⇧U union, ⌥⇧S subtract, ⌥⇧I intersect, ⌥⇧E exclude.
        e.preventDefault();
        void combine(({ KeyU: 'union', KeyS: 'subtract', KeyI: 'intersect', KeyE: 'exclude' } as const)[e.code as 'KeyU']);
      } else if (mod && e.altKey && e.code === 'KeyO') {
        e.preventDefault();
        void outline();
      } else if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyE') {
        // ⌘E flattens the selection into one path.
        e.preventDefault();
        if (sel.ids.length > 1) join();
        else if (sel.ids.length === 1) toPath();
      } else if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyR') {
        // ⌘R renames the picked layer in the Layers panel, like Figma.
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
      } else if (mod && (e.code === 'KeyC' || e.code === 'KeyV') && (e.altKey || (e.shiftKey && e.code === 'KeyC'))) {
        // ⇧⌘C copies a PNG; ⌥⌘C / ⌥⌘V copy and paste a shape's look (stopping here keeps the plain copy or paste out).
        e.preventDefault();
        if (!e.altKey) copyPng();
        else if (e.code === 'KeyC') copyLook();
        else pasteLook();
      } else if (mod && e.code === 'KeyG') {
        // ⌘G groups, ⇧⌘G ungroups.
        e.preventDefault();
        if (e.shiftKey) ungroup();
        else group();
      } else if (mod && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
        // ⌘] forward, ⌘[ backward; with ⌥ all the way to the front or back.
        e.preventDefault();
        const up = e.code === 'BracketRight';
        arrange(e.altKey ? (up ? 'front' : 'back') : up ? 'forward' : 'backward');
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        remove();
      } else if (e.key === 'Escape') {
        if (tool === 'pen') return finishPen();
        // Like Figma: inside a group, Esc goes up to that group; at the top it clears the selection.
        const up = parentPick(doc, sel.ids);
        setSelection(up ? { ids: up, point: null } : EMPTY_SELECTION);
      } else if (e.key === 'Enter' || e.key === '\\') {
        if (tool === 'pen') return finishPen();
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
      else if (!mod && !e.shiftKey && k === 'c') copyMain();
      else if (!mod && k === 'p') chooseTool('pen');
      else if (!mod && !e.shiftKey && k === 't' && kind === 'logo') chooseTool('text');
      else if (!mod && !e.shiftKey && k === 'r') chooseTool('rect');
      else if (!mod && !e.shiftKey && k === 'o') chooseTool('ellipse');
      else if (!mod && !e.shiftKey && k === 'l') chooseTool('line');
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
        { label: 'Paste SVG', onSelect: pasteSvg },
        { kind: 'separator' },
        { label: 'Download SVG', onSelect: downloadSvg },
        { label: 'Download PNG (512)', onSelect: downloadPng },
        { kind: 'separator' },
        ...(file ? [] : [{ label: 'Save to my files', onSelect: () => void saveToFiles() }]),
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
        { kind: 'separator' },
        { label: 'Tidy SVG', onSelect: tidy },
        { label: 'Select all', shortcut: `${mod}A`, onSelect: selectAll },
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
        { label: 'Move', shortcut: 'V', checked: tool === 'select', onSelect: () => chooseTool('select') },
        { label: 'Hand', shortcut: 'H', checked: tool === 'hand', onSelect: () => chooseTool('hand') },
        { label: 'Pen', shortcut: 'P', checked: tool === 'pen', onSelect: () => chooseTool('pen') },
        { kind: 'separator' },
        { label: 'Rectangle', shortcut: 'R', checked: tool === 'rect', onSelect: () => chooseTool('rect') },
        { label: 'Ellipse', shortcut: 'O', checked: tool === 'ellipse', onSelect: () => chooseTool('ellipse') },
        { label: 'Line', shortcut: 'L', checked: tool === 'line', onSelect: () => chooseTool('line') },
        { label: 'Polygon', checked: tool === 'polygon', onSelect: () => chooseTool('polygon') },
        { label: 'Star', checked: tool === 'star', onSelect: () => chooseTool('star') },
      ],
    },
    {
      label: 'Object',
      items: [
        { label: 'Group selection', shortcut: `${mod}G`, onSelect: group, disabled: !hasSel },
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
      ],
    },
    {
      label: 'View',
      items: [
        { label: 'Grid', onSelect: () => setShowGrid((v) => !v), checked: showGrid },
        { label: 'Points', onSelect: () => setShowPoints((v) => !v), checked: showPoints },
        { label: kind === 'logo' ? 'Logo grid' : 'Keylines', shortcut: '⇧K', onSelect: () => setKeylines((v) => !v), checked: keylines },
        { label: 'Rulers', shortcut: '⇧R', onSelect: () => setRulers((v) => !v), checked: rulers },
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
  const contextItems: MenuItem[] = hasSel
    ? [
        { label: 'Copy', shortcut: `${mod}C`, onSelect: () => void copyToClipboard() },
        { label: 'Cut', shortcut: `${mod}X`, onSelect: () => void copyToClipboard().then(cutSelection) },
        { label: 'Paste', shortcut: `${mod}V`, onSelect: () => void pasteSvg() },
        copyPasteAs,
        { kind: 'separator' },
        { label: 'Duplicate', shortcut: `${mod}D`, onSelect: duplicate },
        { label: 'Delete', shortcut: '⌫', onSelect: remove },
        { kind: 'separator' },
        { label: 'Group selection', shortcut: `${mod}G`, onSelect: group, disabled: !hasSel },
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
        { kind: 'separator' },
        { label: 'Select all', shortcut: `${mod}A`, onSelect: selectAll },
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
        ];

  const tools: ToolItem[] = [
    {
      id: 'move',
      label: tool === 'hand' ? 'Hand (H)' : 'Move (V)',
      icon: tool === 'hand' ? ToolIcon.hand : ToolIcon.select,
      active: tool === 'select' || tool === 'hand',
      onClick: () => chooseTool(tool === 'hand' ? 'hand' : 'select'),
      group: [
        { id: 'select', label: 'Move', shortcut: 'V', icon: ToolIcon.select, active: tool === 'select', onClick: () => chooseTool('select') },
        { id: 'hand', label: 'Hand tool', shortcut: 'H', icon: ToolIcon.hand, active: tool === 'hand', onClick: () => chooseTool('hand') },
      ],
    },
    {
      // Shape tools, grouped like Figma's: the button shows the one last picked.
      id: 'shape',
      label: { rect: 'Rectangle (R)', ellipse: 'Ellipse (O)', line: 'Line (L)', polygon: 'Polygon', star: 'Star' }[lastShape],
      icon: ToolIcon[lastShape],
      active: tool === 'rect' || tool === 'ellipse' || tool === 'line' || tool === 'polygon' || tool === 'star',
      current: lastShape,
      onClick: () => chooseTool(lastShape),
      group: [
        { id: 'rect', label: 'Rectangle', shortcut: 'R', icon: ToolIcon.rect, active: tool === 'rect', onClick: () => chooseTool('rect') },
        { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: ToolIcon.ellipse, active: tool === 'ellipse', onClick: () => chooseTool('ellipse') },
        { id: 'line', label: 'Line', shortcut: 'L', icon: ToolIcon.line, active: tool === 'line', onClick: () => chooseTool('line') },
        // Polygon and star, like Figma's and Illustrator's: point count and inner radius stay editable in the panel.
        { id: 'polygon', label: 'Polygon', icon: ToolIcon.polygon, active: tool === 'polygon', onClick: () => chooseTool('polygon') },
        { id: 'star', label: 'Star', icon: ToolIcon.star, active: tool === 'star', onClick: () => chooseTool('star') },
      ],
    },
    { id: 'pen', label: 'Pen (P)', icon: ToolIcon.pen, active: tool === 'pen', onClick: () => chooseTool('pen') },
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
      className="mvs-app"
      onContextMenu={(e) => {
        // Like Figma and Framer: the browser's own menu never shows in the editor (top bar, panels,
        // empty spots), only in text boxes, where copy and paste are useful.
        if (!(e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) e.preventDefault();
      }}
    >
      {/* Phones: like Framer, editing waits for a bigger screen; the icon can still be copied or downloaded. */}
      <div className="mvs-phone" role="dialog" aria-label="Open on a bigger screen">
        <div className="mvs-phone-card">
          <div className="mvs-phone-preview">
            {/* eslint-disable-next-line @next/next/no-img-element -- the icon itself, as an SVG data URI */}
            <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgOut.replace(/currentColor/g, iconInk(shade)))}`} alt="" />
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
          <span className="mvs-title-chip">
            {iconW} × {iconH}
          </span>
          {file && (
            <span className={`mvs-save mvs-save--${saveState}`} role="status">
              {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Not saved' : 'Saved'}
            </span>
          )}
        </div>

        <div className="mvs-top-right">
          <span ref={setZoomSlot} className="mvs-zoom-slot" />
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
      </header>

      <div
        className="mvs-shell"
        ref={shellRef}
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
          doc={doc}
          name={name}
          frames={layerFrames}
          activeId={activeId}
          onActivate={activateFrame}
          onAddFrame={addLayerFrame}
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
        />

        <Viewport
          doc={doc}
          name={name}
          onRename={renameIcon}
          home={file ? null : { href: '/icons', label: 'Icons' }}
          frameAt={{ id: activeFrame.id, x: activeFrame.x, y: activeFrame.y }}
          others={otherFrames}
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
          onSelect={select}
          onBeginEdit={beginEdit}
          onLive={live}
          onPenClick={penClick}
          onPenBend={penBendAt}
          onTextClick={textClick}
          typing={typing}
          penFrom={penFrom}
          fitSignal={fitSignal}
          modes={<ModeSwitch kind={kind} mode={mode} onKind={file ? changeKind : undefined} onMode={setMode} />}
          pixelSnap={kind === 'icon'}
          vectorTool={vectorOn ? vector : null}
          onEnterVector={enterVector}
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
            select({ ids, point: null });
            chooseTool('select');
          }}
          zoomSlot={zoomSlot}
        />

        <EditPanel
          doc={doc}
          selection={sel}
          apply={(fn, key) => commit(fn(sourceRef.current), key ?? null)}
          onCopy={copy}
          onDuplicate={duplicate}
          onDelete={remove}
          onConvert={toPath}
          logo={logoTools}
          sourceView={sourceView}
          codeView={codeView}
          assetsView={assetsView}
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
