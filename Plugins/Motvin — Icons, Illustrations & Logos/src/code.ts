import { DEFAULT_PREFS, LIBRARY_LABEL, PANEL, type DropData, type Layout, type Library, type PlacedItem, type Placement, type ResizeEdge, type ToMain, type ToUi } from './shared';

/**
 * The plugin's main code: runs in Figma's sandbox, where it can touch the document but not the network. The panel
 * (src/ui) searches Motvin and renders each item's SVG with the chosen colour, size and stroke; this side keeps the
 * sign-in on the person's computer and turns that SVG into editable vectors on the canvas: added in view or into the
 * selected frame, dropped where the person lets go, or swapped in for the selected layers.
 */

const SESSION_KEY = 'motvin.session';
const PREFS_KEY = 'motvin.prefs';
const SIZE_KEY = 'motvin.size';
/** Kept on every layer this plugin adds: what it is, so later swaps and the layer itself can tell. */
const ITEM_KEY = 'motvin-item';

figma.showUI(__html__, { width: PANEL.width, height: PANEL.height, themeColors: true, title: 'Motvin — Icons, Illustrations & Logos' });

const clamp = (value: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, value)));
let size = { width: PANEL.width, height: PANEL.height };
const resize = (width: number, height: number) => {
  size = { width: clamp(width, PANEL.minWidth, PANEL.maxWidth), height: clamp(height, PANEL.minHeight, PANEL.maxHeight) };
  figma.ui.resize(size.width, size.height);
};

// The size the person last dragged the panel to, kept on their computer.
figma.clientStorage.getAsync(SIZE_KEY).then((saved: { width: number; height: number } | undefined) => {
  if (saved) resize(saved.width, saved.height);
});

/** Where a resize drag began: the panel's size and its position on the canvas. */
let dragFrom: { width: number; height: number; x: number; y: number } | null = null;

/** Resizes from any edge or corner; from the left or top the window also moves, keeping its far side put. */
function resizeFrom(edge: ResizeEdge, dx: number, dy: number) {
  if (!dragFrom) return;
  const width = edge.includes('e') ? dragFrom.width + dx : edge.includes('w') ? dragFrom.width - dx : dragFrom.width;
  const height = edge.includes('s') ? dragFrom.height + dy : edge.includes('n') ? dragFrom.height - dy : dragFrom.height;
  resize(width, height);
  if (edge.includes('w') || edge.includes('n')) {
    const zoom = figma.viewport.zoom || 1;
    const x = edge.includes('w') ? dragFrom.x + (dragFrom.width - size.width) / zoom : dragFrom.x;
    const y = edge.includes('n') ? dragFrom.y + (dragFrom.height - size.height) / zoom : dragFrom.y;
    figma.ui.reposition(x, y);
  }
}

const post = (message: ToUi) => figma.ui.postMessage(message);

figma.ui.onmessage = async (message: ToMain) => {
  switch (message.type) {
    case 'load-session':
      post({
        type: 'session',
        session: (await figma.clientStorage.getAsync(SESSION_KEY)) ?? null,
        prefs: { ...DEFAULT_PREFS, ...((await figma.clientStorage.getAsync(PREFS_KEY)) ?? {}) },
      });
      sendSelection();
      return;
    case 'save-prefs':
      await figma.clientStorage.setAsync(PREFS_KEY, message.prefs);
      return;
    case 'save-session':
      if (message.session) await figma.clientStorage.setAsync(SESSION_KEY, message.session);
      else await figma.clientStorage.deleteAsync(SESSION_KEY);
      return;
    case 'open-url':
      figma.openExternal(message.url);
      return;
    case 'notify':
      figma.notify(message.message, { error: message.error });
      return;
    case 'place-items':
      await run(() => placeItems(message.items, message.placement, message.layout === 'free' ? 'free' : 'group'));
      return;
    case 'swap-items':
      await run(() => swapItems(message.item));
      return;
    case 'read-selection':
      post(readSelection());
      return;
    case 'resize-start': {
      const { canvasSpace } = figma.ui.getPosition();
      dragFrom = { ...size, x: canvasSpace.x, y: canvasSpace.y };
      return;
    }
    case 'resize':
      resizeFrom(message.edge, message.dx, message.dy);
      if (message.save) {
        dragFrom = null;
        await figma.clientStorage.setAsync(SIZE_KEY, size);
      }
      return;
    case 'reset-size':
      resize(PANEL.width, PANEL.height);
      await figma.clientStorage.deleteAsync(SIZE_KEY);
      return;
  }
};

/** Runs one canvas change, telling the panel how many layers it made, or why it could not. */
async function run(change: () => SceneNode[] | Promise<SceneNode[]>) {
  try {
    const nodes = await change();
    post({ type: 'placed', count: nodes.length });
  } catch (error) {
    post({ type: 'place-failed', message: (error as Error).message || 'Could not add it to the canvas.' });
  }
}

/** The item's SVG as an editable layer: a frame of vectors, named after the item, with what it is kept on it. */
function build(item: PlacedItem): FrameNode {
  const node = figma.createNodeFromSvg(item.svg);
  node.name = item.name;
  // No fill or clipping of its own: just the artwork, as a designer would draw an icon frame.
  node.fills = [];
  node.clipsContent = false;
  node.setPluginData(ITEM_KEY, JSON.stringify({ id: item.id, library: item.library, source: item.source, style: item.style }));
  return node;
}

/** Containers a dropped item can go inside: a frame, component or section, but never an item this plugin added. */
type Container = FrameNode | ComponentNode | SectionNode;
const isMotvinItem = (node: BaseNode | null | undefined) => Boolean(node && 'getPluginData' in node && node.getPluginData(ITEM_KEY));
const isContainer = (node: BaseNode | null | undefined): node is Container =>
  Boolean(node && (node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'SECTION') && !isMotvinItem(node));

// ──────────────────────────────────────────────────────────────── placing (as the Inspiration plugin)

/**
 * One placement at a time: adds clicked in quick succession each read the row only after the one before has
 * written it, so they line up instead of landing on the same spot.
 */
let queue: Promise<void> = Promise.resolve();
function placeItems(items: PlacedItem[], placement: Placement, layout: Layout): Promise<SceneNode[]> {
  const next = queue.then(() => placeNow(items, placement, layout));
  queue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/** Where the items of each library go: a section of their own ("Motvin · Icons"…), or 'free' (loose, no sections). */
type Group = Library | 'free';
const GROUPS: Library[] = ['icons', 'logos', 'illustrations'];
const groupName = (library: Library) => `Motvin · ${LIBRARY_LABEL[library]}`;
/** How many items go in a row before the next add starts a row under it. */
const PER_ROW: Record<Library, number> = { icons: 10, logos: 8, illustrations: 4 };
/** Room between items, and inside a section around them (more on top, where Figma draws the section's title). */
const GAP: Record<Library, number> = { icons: 24, logos: 32, illustrations: 64 };
const PAD: Record<Library, { top: number; side: number }> = { icons: { top: 64, side: 40 }, logos: { top: 80, side: 48 }, illustrations: { top: 120, side: 80 } };

/** Where a group's row is, saved on the page so it carries on after the plugin is reopened. */
const ROW_KEY = 'motvin-row';
interface Row {
  /** The last item placed: the next one goes to its right. */
  last: string;
  left: number;
  top: number;
  bottom: number;
  count: number;
  /** Every item in the row, so its real left edge and bottom are measured from the canvas. */
  ids: string[];
}
function readRow(group: Group): Row | null {
  try {
    return JSON.parse(figma.currentPage.getPluginData(`${ROW_KEY}:${group}`)) as Row;
  } catch {
    return null;
  }
}
async function findSection(library: Library): Promise<SectionNode | null> {
  const id = figma.currentPage.getPluginData(`motvin-section:${library}`);
  const node = id ? await figma.getNodeByIdAsync(id) : null;
  return node && node.type === 'SECTION' && !node.removed && node.parent?.id === figma.currentPage.id ? node : null;
}

async function placeNow(items: PlacedItem[], placement: Placement, layout: Layout): Promise<SceneNode[]> {
  if (!items.length) return [];
  // Read before the new items take over the selection.
  const beside = placement === 'selection' ? selectionBounds() : null;
  const library = items[0].library;
  const group: Group = layout === 'free' ? 'free' : library;
  const nodes = items.map(build);
  if (beside) await place(nodes, beside, group, library);
  else {
    // A batch bigger than what is left in the row fills the row, then carries on in new rows.
    for (let index = 0; index < nodes.length; ) {
      const saved = readRow(group);
      const row = saved && (await figma.getNodeByIdAsync(saved.last)) ? saved : null;
      const room = row ? PER_ROW[library] - row.count : PER_ROW[library];
      const take = room > 0 ? room : PER_ROW[library];
      await place(nodes.slice(index, index + take), null, group, library);
      index += take;
    }
  }
  figma.currentPage.selection = nodes;
  showIfHidden(nodes);
  return nodes;
}

/** The canvas area the selection covers, or null when nothing is selected. */
function selectionBounds(): Rect | null {
  const boxes = figma.currentPage.selection.map((node) => node.absoluteBoundingBox).filter((box): box is Rect => Boolean(box));
  if (!boxes.length) return null;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  return { x: left, y: top, width: Math.max(...boxes.map((box) => box.x + box.width)) - left, height: Math.max(...boxes.map((box) => box.y + box.height)) - top };
}

/**
 * Side by side, on the page (never inside another layer): to the right of the selection when given; else carrying on
 * this library's row (to the right of its last item, or under the row once it is full); else a new row, under the
 * other libraries' sections or centred in view. Never on top of anything already there.
 */
async function place(nodes: SceneNode[], beside: Rect | null, group: Group, library: Library) {
  const gap = GAP[library];
  const pad = PAD[library];
  const width = nodes.reduce((sum, node) => sum + node.width, 0) + gap * (nodes.length - 1);
  const height = Math.max(...nodes.map((node) => node.height));
  const sections = new Map<Library, SectionNode | null>();
  if (group !== 'free') for (const each of GROUPS) sections.set(each, await findSection(each));
  const section = group === 'free' ? null : sections.get(group) ?? null;
  const toPage = (row: Row) => (section ? { ...row, left: row.left + section.x, top: row.top + section.y, bottom: row.bottom + section.y } : row);

  const saved = beside ? null : readRow(group);
  const row = saved ? toPage(saved) : null;
  const last = row ? await figma.getNodeByIdAsync(row.last) : null;
  const onPage = last && !last.removed && (last.parent?.id === figma.currentPage.id || (section !== null && last.parent?.id === section.id));
  const lastBox = onPage ? (last as SceneNode).absoluteBoundingBox : null;

  let next: Row;
  let start: { x: number; y: number };
  if (row && lastBox && row.count + nodes.length <= PER_ROW[library]) {
    start = { x: Math.ceil(lastBox.x + lastBox.width + gap), y: Math.round(lastBox.y) };
    next = { ...row, top: start.y, count: row.count + nodes.length };
  } else if (row && lastBox) {
    const boxes = (await Promise.all(row.ids.map((id) => figma.getNodeByIdAsync(id))))
      .filter((node): node is SceneNode => Boolean(node) && !node!.removed && 'absoluteBoundingBox' in node!)
      .map((node) => node.absoluteBoundingBox)
      .filter((box): box is Rect => Boolean(box));
    const left = boxes.length ? Math.min(...boxes.map((box) => box.x)) : row.left;
    const bottom = boxes.length ? Math.max(...boxes.map((box) => box.y + box.height)) : row.bottom;
    start = { x: Math.round(left), y: Math.ceil(bottom + gap) };
    next = { last: '', left: start.x, top: start.y, bottom: start.y, count: nodes.length, ids: [] };
  } else {
    // A library's first row goes under the other libraries' sections, with a clear gap, not in among them.
    const others = beside || group === 'free' ? [] : GROUPS.filter((each) => each !== group).map((each) => sections.get(each)?.absoluteBoundingBox).filter((box): box is Rect => Boolean(box));
    const center = figma.viewport.center;
    start = beside
      ? { x: Math.round(beside.x + beside.width + gap), y: Math.round(beside.y) }
      : others.length
        ? { x: Math.round(Math.min(...others.map((box) => box.x)) + pad.side), y: Math.round(Math.max(...others.map((box) => box.y + box.height)) + pad.top + pad.side) }
        : { x: Math.round(center.x - width / 2), y: Math.round(center.y - height / 2) };
    next = { last: '', left: start.x, top: start.y, bottom: start.y, count: nodes.length, ids: [] };
  }

  const sectionList = [...sections.values()].filter((each): each is SectionNode => Boolean(each));
  let x = freeX(start.x, start.y, width, height, gap, section, sectionList, nodes);
  if (next.count === nodes.length) next.left = x;
  const spots = nodes.map((node) => {
    const spot = { x, y: start.y };
    x += node.width + gap;
    return spot;
  });
  next.last = nodes[nodes.length - 1].id;
  next.ids = [...(next.count === nodes.length ? [] : next.ids), ...nodes.map((node) => node.id)];
  next.bottom = Math.max(next.bottom, start.y + height);

  if (beside || group === 'free') {
    nodes.forEach((node, index) => {
      figma.currentPage.appendChild(node);
      node.x = spots[index].x;
      node.y = spots[index].y;
    });
    if (group === 'free' && !beside) figma.currentPage.setPluginData(`${ROW_KEY}:${group}`, JSON.stringify(next));
  } else {
    const home = gather(section, group, nodes, spots);
    // Saved relative to the section, so the row survives the section being dragged somewhere else.
    figma.currentPage.setPluginData(`${ROW_KEY}:${group}`, JSON.stringify({ ...next, left: next.left - home.x, top: next.top - home.y, bottom: next.bottom - home.y }));
  }
}

/** Puts the new items into the library's section (made if needed), grown to hold everything with room around. */
function gather(existing: SectionNode | null, library: Library, nodes: SceneNode[], spots: { x: number; y: number }[]): SectionNode {
  const pad = PAD[library];
  const section = existing ?? figma.createSection();
  if (!existing) {
    section.name = groupName(library);
    figma.currentPage.appendChild(section);
    figma.currentPage.setPluginData(`motvin-section:${library}`, section.id);
  }
  const kept = existing ? section.children.map((child) => ({ child, x: section.x + child.x, y: section.y + child.y, w: child.width, h: child.height })) : [];
  const boxes = [...kept, ...nodes.map((node, index) => ({ x: spots[index].x, y: spots[index].y, w: node.width, h: node.height }))];
  const left = Math.min(...boxes.map((box) => box.x)) - pad.side;
  const top = Math.min(...boxes.map((box) => box.y)) - pad.top;
  const right = Math.max(...boxes.map((box) => box.x + box.w)) + pad.side;
  const bottom = Math.max(...boxes.map((box) => box.y + box.h)) + pad.side;
  section.x = left;
  section.y = top;
  section.resizeWithoutConstraints(right - left, bottom - top);
  for (const { child, x, y } of kept) {
    child.x = x - left;
    child.y = y - top;
  }
  nodes.forEach((node, index) => {
    section.appendChild(node);
    node.x = spots[index].x - left;
    node.y = spots[index].y - top;
  });
  return section;
}

/** Brings what was just placed into view without jumping: nothing moves when it is on screen already. */
function showIfHidden(nodes: SceneNode[]) {
  const boxes = nodes.map((node) => node.absoluteBoundingBox).filter((box): box is Rect => Boolean(box));
  if (!boxes.length) return;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const view = figma.viewport.bounds;
  if (left >= view.x && top >= view.y && right <= view.x + view.width && bottom <= view.y + view.height) return;
  if (right - left <= view.width * 0.9 && bottom - top <= view.height * 0.9) figma.viewport.center = { x: (left + right) / 2, y: (top + bottom) / 2 };
  else figma.viewport.scrollAndZoomIntoView(nodes);
}

/** The first x from `x` rightwards where a width × height box at `y` overlaps nothing on the page, `gap` clear. */
function freeX(x: number, y: number, width: number, height: number, gap: number, own: SectionNode | null, skip: SectionNode[], placing: SceneNode[]): number {
  const skipIds = new Set([...skip, ...placing].map((each) => each.id));
  const nodes = figma.currentPage.children.flatMap((node) => (own && node.id === own.id ? own.children.filter((child) => !skipIds.has(child.id)) : skipIds.has(node.id) ? [] : [node]));
  const boxes = nodes.map((node) => node.absoluteBoundingBox).filter((box): box is Rect => Boolean(box));
  for (let tries = 0; tries < 400; tries++) {
    const near = 1;
    const hit = boxes.find((box) => x < box.x + box.width + gap - near && x + width + gap - near > box.x && y < box.y + box.height + gap - near && y + height + gap - near > box.y);
    if (!hit) return x;
    x = Math.round(hit.x + hit.width + gap);
  }
  return x;
}

/**
 * Swap: each selected layer gives way to the new item, which takes its parent, its place among the layers, its
 * position and its size (fitted inside, keeping the item's own shape, centred). Works on any layer, so a hand-drawn
 * placeholder can be swapped for a Motvin icon too.
 */
function swapItems(item: PlacedItem): SceneNode[] {
  const selected = figma.currentPage.selection.filter((node) => node.type !== 'SECTION' && 'width' in node);
  if (!selected.length) throw new Error('Select the layers to swap on the canvas first.');
  const made: SceneNode[] = [];
  for (const old of selected) {
    const parent = old.parent;
    if (!parent || !('insertChild' in parent)) continue;
    const node = build(item);
    const box = { x: old.x, y: old.y, width: old.width, height: old.height };
    const scale = Math.min(box.width / node.width, box.height / node.height) || 1;
    node.rescale(scale);
    parent.insertChild(parent.children.indexOf(old), node);
    node.x = box.x + (box.width - node.width) / 2;
    node.y = box.y + (box.height - node.height) / 2;
    if ('constraints' in old) node.constraints = old.constraints;
    old.remove();
    made.push(node);
  }
  figma.currentPage.selection = made;
  return made;
}

function itemOf(node: BaseNode): { library: string; style: string } | null {
  try {
    return JSON.parse(node.getPluginData(ITEM_KEY) || 'null');
  } catch {
    return null;
  }
}

/** For Find similar: the first selected layer's name, and the Motvin item it is when this plugin added it. */
function readSelection(): ToUi {
  const node = figma.currentPage.selection[0];
  if (!node) return { type: 'selected-item', name: null, item: null };
  const item = itemOf(node);
  const library = item && (item.library === 'icons' || item.library === 'logos' || item.library === 'illustrations') ? item.library : null;
  return { type: 'selected-item', name: node.name, item: library ? { library, name: node.name } : null };
}

/** A drag from the panel, let go on the canvas: the item lands under the pointer (inside the frame it fell on). */
figma.on('drop', (event: DropEvent) => {
  let data: DropData | null = null;
  try {
    data = JSON.parse(String(event.dropMetadata ?? ''));
  } catch {
    data = null;
  }
  if (!data || data.motvin !== 1) return true; // not ours: Figma handles it
  try {
    const node = build(data.item);
    // Let go over an item this plugin added: it goes beside it, in the same frame, never inside the item.
    let target: BaseNode | null = event.node;
    while (target && isMotvinItem(target)) target = target.parent;
    if (isContainer(target)) {
      // Measured from the page: event.x/y are relative to the layer let go on, which may be an item inside this frame.
      const box = target.absoluteBoundingBox;
      target.appendChild(node);
      node.x = Math.round(event.absoluteX - (box?.x ?? 0) - node.width / 2);
      node.y = Math.round(event.absoluteY - (box?.y ?? 0) - node.height / 2);
    } else {
      figma.currentPage.appendChild(node);
      node.x = Math.round(event.absoluteX - node.width / 2);
      node.y = Math.round(event.absoluteY - node.height / 2);
    }
    figma.currentPage.selection = [node];
    post({ type: 'placed', count: 1 });
  } catch (error) {
    figma.notify((error as Error).message || 'Could not add it to the canvas.', { error: true });
  }
  return false;
});

/** What is selected, for the panel's Swap: how many layers, and whether the first is a frame to add into. */
function sendSelection() {
  const selection = figma.currentPage.selection.filter((node) => node.type !== 'SECTION');
  post({ type: 'selection', count: selection.length, frame: isContainer(figma.currentPage.selection[0]) });
}
figma.on('selectionchange', sendSelection);
figma.on('currentpagechange', sendSelection);
