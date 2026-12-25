/**
 * SVG source model for the Icons Studio.
 *
 * The source text is the one truth: this reads it into a small tree that knows
 * where every tag and attribute sits in the text, and every edit (dragging a
 * point, changing a colour, deleting a path) is a splice back into that text.
 * So the Source tab, the canvas and undo can never drift apart.
 *
 * Nothing here touches the DOM, and nothing from the source is ever rendered
 * as raw markup: the canvas draws from `ALLOWED_ATTRS` only, so a shared link
 * can't carry a script.
 */

export type SvgAttr = {
  name: string;
  value: string;
  /** Whole `name="value"` span. */
  start: number;
  end: number;
  /** The value's span inside the quotes. */
  valueStart: number;
  valueEnd: number;
};

export type SvgNode = {
  id: number;
  tag: string;
  attrs: SvgAttr[];
  /** `<` of the opening tag. */
  start: number;
  /** Just past the opening tag's `>`. */
  openEnd: number;
  /** Just past the closing tag (or the self-closing opening tag). */
  end: number;
  /** `<` of the closing tag; equals openEnd for a self-closing tag. */
  closeStart: number;
  /** Just past the tag name, where a new attribute can go. */
  nameEnd: number;
  selfClosing: boolean;
  parent: number | null;
  children: number[];
};

export type SvgDoc = {
  source: string;
  nodes: SvgNode[];
  root: SvgNode | null;
  /** Drawable elements, in document order. */
  shapes: SvgNode[];
  error: string | null;
};

export const SHAPE_TAGS = new Set(['path', 'line', 'polyline', 'polygon', 'circle', 'ellipse', 'rect']);
export const CONTAINER_TAGS = new Set(['svg', 'g']);

/** Attributes the canvas and the code output keep. */
export const ALLOWED_ATTRS = new Set([
  'd',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'points',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-opacity',
  'fill-opacity',
  'fill-rule',
  'clip-rule',
  'opacity',
  'transform',
  'viewBox',
  'vector-effect',
  'xmlns',
  'visibility',
  'role',
  'aria-label',
  'aria-hidden',
]);

const TOKEN =
  /<!--[\s\S]*?(?:-->|$)|<\?[\s\S]*?(?:\?>|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*(\/?)>/g;
const ATTR = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;

/** Reads SVG source into a tree with text positions. */
export function parseSvg(source: string): SvgDoc {
  const nodes: SvgNode[] = [];
  const stack: SvgNode[] = [];
  let error: string | null = null;
  TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN.exec(source))) {
    if (m[1]) {
      const tag = m[1];
      const open = stack.pop();
      if (!open || open.tag !== tag) {
        error ??= `Closing </${tag}> has no matching opening tag`;
        if (open) stack.push(open);
        continue;
      }
      open.closeStart = m.index;
      open.end = m.index + m[0].length;
      continue;
    }
    if (!m[2]) continue; // comment, doctype, declaration
    const tag = m[2];
    const attrText = m[3] ?? '';
    const attrOffset = m.index + 1 + tag.length;
    const attrs: SvgAttr[] = [];
    ATTR.lastIndex = 0;
    let a: RegExpExecArray | null;
    while ((a = ATTR.exec(attrText))) {
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      const start = attrOffset + a.index;
      const end = start + a[0].length;
      const quoted = a[2] !== undefined || a[3] !== undefined;
      const valueEnd = quoted ? end - 1 : end;
      attrs.push({ name: a[1], value, start, end, valueStart: valueEnd - value.length, valueEnd });
    }
    const selfClosing = m[4] === '/';
    const openEnd = m.index + m[0].length;
    const node: SvgNode = {
      id: nodes.length,
      tag,
      attrs,
      start: m.index,
      openEnd,
      end: openEnd,
      closeStart: openEnd,
      nameEnd: attrOffset,
      selfClosing,
      parent: stack.length ? stack[stack.length - 1].id : null,
      children: [],
    };
    if (node.parent !== null) nodes[node.parent].children.push(node.id);
    nodes.push(node);
    if (!selfClosing) stack.push(node);
  }
  if (stack.length) error ??= `<${stack[stack.length - 1].tag}> is never closed`;
  const root = nodes.find((n) => n.tag === 'svg' && n.parent === null) ?? null;
  if (!root) error ??= 'No <svg> element found';
  const shapes = root ? collectShapes(nodes, root) : [];
  return { source, nodes, root, shapes, error };
}

function collectShapes(nodes: SvgNode[], node: SvgNode): SvgNode[] {
  const out: SvgNode[] = [];
  for (const id of node.children) {
    const child = nodes[id];
    if (SHAPE_TAGS.has(child.tag)) out.push(child);
    else if (CONTAINER_TAGS.has(child.tag)) out.push(...collectShapes(nodes, child));
  }
  return out;
}

export function attr(node: SvgNode, name: string): string | undefined {
  return node.attrs.find((a) => a.name === name)?.value;
}

export function num(node: SvgNode, name: string, fallback = 0): number {
  const value = parseFloat(attr(node, name) ?? '');
  return Number.isFinite(value) ? value : fallback;
}

/** The viewBox as numbers, falling back to width/height, then 24. */
export function viewBoxOf(doc: SvgDoc): [number, number, number, number] {
  const root = doc.root;
  const vb = root && attr(root, 'viewBox');
  if (vb) {
    const parts = vb
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return parts as [number, number, number, number];
    }
  }
  const w = root ? num(root, 'width', 24) : 24;
  const h = root ? num(root, 'height', 24) : 24;
  return [0, 0, w || 24, h || 24];
}

/** Marks a layer locked in the editor (Figma's lock): it can't be picked or moved on the canvas. Never exported. */
export const LOCK_ATTR = 'data-locked';

/** A layer's name ("Path 3"), kept on the element so it stays the same when layers are added or moved, like Figma. Never exported. */
export const NAME_ATTR = 'data-name';

const LAYER_TAGS = /<(path|line|polyline|polygon|circle|ellipse|rect|g)[\s/>]/g;
const NAMES = /\sdata-name="([^"]*)"/g;
const AUTO_NAME = /^(Path|Line|Polyline|Polygon|Star|Circle|Ellipse|Rect|Group) \d+$/;

/**
 * Gives every shape and group a lasting name: ones without a name (new, pasted, or from an older file) get the
 * next free number for their kind ("Path 8"), and a copy of a numbered name already in use gets a new one. Layers that
 * already have a name keep it. Returns the source unchanged when nothing needs a name.
 */
export function nameLayers(source: string): string {
  // Quick check first (this runs on every edit): one distinct name per layer means nothing to do.
  const layers = source.match(LAYER_TAGS)?.length ?? 0;
  const auto = [...source.matchAll(NAMES)].map((m) => m[1]);
  const numbered = auto.filter((n) => AUTO_NAME.test(n));
  if (auto.length === layers && new Set(numbered).size === numbered.length) return source;
  const doc = parseSvg(source);
  // A star drawn with the Star tool is named so (it's a polygon underneath).
  const kindOf = (n: SvgNode) => (n.tag === 'g' ? 'Group' : attr(n, 'data-mvs-shape') === 'star' ? 'Star' : n.tag.charAt(0).toUpperCase() + n.tag.slice(1));
  const layerNodes = doc.nodes.filter((n) => SHAPE_TAGS.has(n.tag) || n.tag === 'g');
  const top = new Map<string, number>();
  for (const n of layerNodes) {
    const m = /^(.*) (\d+)$/.exec(attr(n, NAME_ATTR) ?? '');
    if (m) top.set(m[1], Math.max(top.get(m[1]) ?? 0, Number(m[2])));
  }
  const used = new Set<string>();
  const edits: TextEdit[] = [];
  for (const n of layerNodes) {
    const current = attr(n, NAME_ATTR);
    // Names you typed may repeat (like Figma); a repeated "Path 3" is a copy, so it gets the next number.
    if (current && (!AUTO_NAME.test(current) || !used.has(current))) {
      used.add(current);
      continue;
    }
    const kind = kindOf(n);
    const next = (top.get(kind) ?? 0) + 1;
    top.set(kind, next);
    used.add(`${kind} ${next}`);
    edits.push(setAttrEdit(n, NAME_ATTR, `${kind} ${next}`));
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** The editor's own notes on an element (lock, a painted fill, a variable-width line): kept while editing, never exported. */
export function isEditorAttr(name: string): boolean {
  return name === LOCK_ATTR || name === NAME_ATTR || name === 'data-paint' || name.startsWith('data-vw-') || name.startsWith('data-mvs-');
}

/** Whether a node, or a group it sits in, is locked. */
export function isLocked(doc: SvgDoc, node: SvgNode): boolean {
  for (let cur: SvgNode | null = node; cur; cur = cur.parent === null ? null : doc.nodes[cur.parent]) {
    if (cur.attrs.some((a) => a.name === LOCK_ATTR && a.value === 'true')) return true;
  }
  return false;
}

/** A value safe to hand to the renderer (no external references or script). */
export function safeValue(value: string): boolean {
  return !/url\s*\(|javascript:|expression\s*\(|[<>]/i.test(value);
}

/**
 * Gradients (logos): <defs> holding linear or radial gradients and their stops. Only these tags and the attributes
 * below are kept, and a fill or stroke may point at one only as `url(#id)` (a gradient in the same file), so a shared
 * link still can't reach anything outside the icon.
 */
export const GRADIENT_TAGS = new Set(['defs', 'linearGradient', 'radialGradient', 'stop']);
const GRADIENT_ATTRS = new Set([
  'id',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'fx',
  'fy',
  'gradientUnits',
  'gradientTransform',
  'spreadMethod',
  'offset',
  'stop-color',
  'stop-opacity',
]);
const LOCAL_REF = /^url\(#[A-Za-z][\w-]{0,63}\)$/;

/** Whether an attribute may be kept: allowed for its tag, with a safe value (a fill or stroke may name a gradient here). */
export function keepAttr(tag: string, name: string, value: string): boolean {
  if (GRADIENT_TAGS.has(tag)) return GRADIENT_ATTRS.has(name) && safeValue(value) && (name !== 'id' || /^[A-Za-z][\w-]{0,63}$/.test(value));
  if (!ALLOWED_ATTRS.has(name)) return false;
  if ((name === 'fill' || name === 'stroke') && LOCAL_REF.test(value.trim())) return true;
  return safeValue(value);
}

/** The gradient id a fill or stroke value points at, if any. */
export function gradientRef(value: string | undefined): string | null {
  const m = value?.trim().match(/^url\(#([A-Za-z][\w-]{0,63})\)$/);
  return m ? m[1] : null;
}

/** Ids of the gradients a file holds. */
export function gradientIds(doc: SvgDoc): Set<string> {
  return new Set(
    doc.nodes
      .filter((n) => n.tag === 'linearGradient' || n.tag === 'radialGradient')
      .map((n) => n.attrs.find((a) => a.name === 'id')?.value)
      .filter((v): v is string => !!v),
  );
}

/** Allowed attributes of a node, as plain name/value pairs. With `doc`, a fill or stroke naming a gradient the file doesn't hold is dropped. */
export function cleanAttrs(node: SvgNode, doc?: SvgDoc): [string, string][] {
  const ids = doc ? gradientIds(doc) : null;
  return node.attrs
    .filter((a) => keepAttr(node.tag, a.name, a.value))
    .filter((a) => {
      const ref = ids && (a.name === 'fill' || a.name === 'stroke') ? gradientRef(a.value) : null;
      return !ref || ids!.has(ref);
    })
    .map((a) => [a.name, a.value]);
}

/** Effective (inherited) value of a presentation attribute on a node. */
export function inherited(doc: SvgDoc, node: SvgNode, name: string): string | undefined {
  let cur: SvgNode | null = node;
  while (cur) {
    const value = attr(cur, name);
    if (value !== undefined) return value;
    cur = cur.parent === null ? null : doc.nodes[cur.parent];
  }
  return undefined;
}

/* ------------------------------------------------------------------ edits */

export type TextEdit = { start: number; end: number; text: string };

/** Applies non-overlapping edits to a string. */
export function applyEdits(source: string, edits: TextEdit[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = source;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

export function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** Edit that sets (or adds) one attribute. */
export function setAttrEdit(node: SvgNode, name: string, value: string): TextEdit {
  const existing = node.attrs.find((a) => a.name === name);
  if (existing) return { start: existing.start, end: existing.end, text: `${name}="${escapeAttr(value)}"` };
  // New attributes go after the existing ones, so geometry (d, x, y…) stays first.
  const at = node.attrs.length ? node.attrs[node.attrs.length - 1].end : node.nameEnd;
  return { start: at, end: at, text: ` ${name}="${escapeAttr(value)}"` };
}

/** Edit that removes one attribute (with the space before it). */
export function removeAttrEdit(source: string, node: SvgNode, name: string): TextEdit | null {
  const existing = node.attrs.find((a) => a.name === name);
  if (!existing) return null;
  let start = existing.start;
  while (start > node.nameEnd && /\s/.test(source[start - 1])) start--;
  return { start, end: existing.end, text: '' };
}

/** Edit that removes a whole element, along with its line if it sits alone on one. */
export function removeNodeEdit(source: string, node: SvgNode): TextEdit {
  let start = node.start;
  let end = node.end;
  while (start > 0 && (source[start - 1] === ' ' || source[start - 1] === '\t')) start--;
  if (start === 0 || source[start - 1] === '\n') {
    if (source[end] === '\r') end++;
    if (source[end] === '\n') end++;
    else if (start > 0) start--;
  } else {
    start = node.start;
  }
  return { start, end, text: '' };
}

/** Indentation of the line a node starts on. */
export function indentOf(source: string, node: SvgNode): string {
  const lineStart = source.lastIndexOf('\n', node.start - 1) + 1;
  const lead = source.slice(lineStart, node.start);
  return /^\s*$/.test(lead) ? lead : '  ';
}

/** Edit that inserts markup right after a node, on its own line. */
export function insertAfterEdit(source: string, node: SvgNode, markup: string): TextEdit {
  return { start: node.end, end: node.end, text: `\n${indentOf(source, node)}${markup}` };
}

/** Edit that adds markup as the last child of the root. */
export function appendToRootEdit(doc: SvgDoc, markup: string): TextEdit | null {
  const root = doc.root;
  if (!root) return null;
  if (root.selfClosing) {
    // `<svg ... />` → `<svg ...>` + child + `</svg>`
    const slash = doc.source.lastIndexOf('/', root.openEnd - 1);
    return { start: slash, end: root.openEnd, text: `>\n  ${markup}\n</svg>` };
  }
  const lastChild = root.children.length ? doc.nodes[root.children[root.children.length - 1]] : null;
  if (lastChild) return insertAfterEdit(doc.source, lastChild, markup);
  return { start: root.closeStart, end: root.closeStart, text: `  ${markup}\n` };
}

/** One element written as its own markup, allowed attributes only. */
export function nodeMarkup(node: SvgNode, overrides: Record<string, string | null> = {}): string {
  const pairs = new Map(cleanAttrs(node));
  for (const [k, v] of Object.entries(overrides)) {
    if (v === null) pairs.delete(k);
    else pairs.set(k, v);
  }
  const attrs = [...pairs].map(([k, v]) => `${k}="${escapeAttr(v)}"`).join(' ');
  return `<${node.tag}${attrs ? ` ${attrs}` : ''} />`;
}
