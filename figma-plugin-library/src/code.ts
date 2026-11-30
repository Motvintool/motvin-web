import { DEFAULT_PREFS, PANEL, type DropData, type PlacedItem, type Placement, type ResizeEdge, type ToMain, type ToUi } from './shared';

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
/** Items added one after another go in a row, this many to a row, then the next row starts. */
const PER_ROW = 10;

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
      await run(() => placeItems(message.items, message.placement));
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

/** Containers an item can go inside: the frame selected on the canvas, or a drop target. */
type Container = FrameNode | ComponentNode | SectionNode | GroupNode;
const isContainer = (node: BaseNode | null | undefined): node is Container =>
  Boolean(node && (node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'SECTION' || node.type === 'GROUP'));

/**
 * Where the last add left off, so adds clicked one after another line up in a row (and the next row under it)
 * instead of piling up in one spot. A new spot is started when the last one is gone or out of view.
 */
let row: { parentId: string; x: number; y: number; startX: number; count: number; height: number; lastId: string } | null = null;

async function placeItems(items: PlacedItem[], placement: Placement): Promise<SceneNode[]> {
  if (!items.length) return [];
  const selected = figma.currentPage.selection[0];
  const into = placement === 'selection' && isContainer(selected) && selected.type !== 'GROUP' ? selected : null;
  const nodes = items.map(build);
  const width = Math.max(...nodes.map((node) => node.width));
  const height = Math.max(...nodes.map((node) => node.height));
  const gap = Math.max(8, Math.round(Math.min(width, height) * 0.5));

  const parent: BaseNode & ChildrenMixin = into ?? figma.currentPage;
  const last = row?.lastId ? await figma.getNodeByIdAsync(row.lastId) : null;
  const inView = (x: number, y: number) => {
    if (into) return true;
    const view = figma.viewport.bounds;
    return x >= view.x && y >= view.y && x <= view.x + view.width - width && y <= view.y + view.height - height;
  };
  // Carry on the row from the last add while it is still there, in the same place, and in view.
  if (!row || !last || row.parentId !== parent.id || !inView(row.x, row.y)) {
    let x: number;
    let y: number;
    if (into) {
      x = Math.round(into.width / 2 - Math.min(items.length, PER_ROW) * (width + gap) / 2 + gap / 2);
      y = Math.round(into.height / 2 - height / 2);
    } else {
      const center = figma.viewport.center;
      x = Math.round(center.x - Math.min(items.length, PER_ROW) * (width + gap) / 2 + gap / 2);
      y = Math.round(center.y - height / 2);
    }
    row = { parentId: parent.id, x, y, startX: x, count: 0, height, lastId: '' };
  }
  for (const node of nodes) {
    if (row.count && row.count % PER_ROW === 0) {
      row.x = row.startX;
      row.y += Math.max(row.height, height) + gap;
    }
    parent.appendChild(node);
    node.x = row.x;
    node.y = row.y;
    row.x += node.width + gap;
    row.count += 1;
    row.height = Math.max(row.height, node.height);
    row.lastId = node.id;
  }
  figma.currentPage.selection = nodes;
  // Only when they landed out of sight (inside a frame far away, say) does the view move to them.
  const view = figma.viewport.bounds;
  const first = nodes[0].absoluteBoundingBox;
  if (first && (first.x > view.x + view.width || first.y > view.y + view.height || first.x + first.width < view.x || first.y + first.height < view.y)) {
    figma.viewport.scrollAndZoomIntoView(nodes);
  }
  return nodes;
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
    const target = event.node;
    if (isContainer(target) && target.type !== 'GROUP') {
      target.appendChild(node);
      node.x = Math.round(event.x - node.width / 2);
      node.y = Math.round(event.y - node.height / 2);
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
  post({ type: 'selection', count: selection.length, frame: isContainer(figma.currentPage.selection[0]) && figma.currentPage.selection[0].type !== 'GROUP' });
}
figma.on('selectionchange', sendSelection);
figma.on('currentpagechange', sendSelection);
