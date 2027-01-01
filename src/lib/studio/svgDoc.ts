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
  /** What's round this drawing on the canvas, for a background blur to see (set only while drawing). */
  behind?: { tag: string; attrs: [string, string][]; kids: never[] }[];
  source: string;
  nodes: SvgNode[];
  root: SvgNode | null;
  /** Drawable elements, in document order. */
  shapes: SvgNode[];
  error: string | null;
};

// `image`: a placed picture layer (Figma's image), its pixels embedded as a data URL (see keepAttr).
export const SHAPE_TAGS = new Set(['path', 'line', 'polyline', 'polygon', 'circle', 'ellipse', 'rect', 'image']);
/** The only pictures an image layer may show: embedded PNG, JPEG, WebP or GIF data, never an outside address. */
export const SAFE_IMAGE_HREF = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;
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

/** A layer's name as people read it: `attr` gives the file's own text, where a quote is `&quot;`. */
export function nameOf(node: SvgNode, name: string = 'data-name'): string | undefined {
  return attr(node, name)
    ?.replace(/&quot;/g, '"')
    .replace(/&(?:apos|#39);/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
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

const LAYER_TAGS = /<(path|line|polyline|polygon|circle|ellipse|rect|image|g)[\s/>]/g;
const NAMES = /\sdata-name="([^"]*)"/g;
const AUTO_NAME = /^(Path|Line|Polyline|Polygon|Star|Circle|Ellipse|Rect|Rectangle|Image|Group) \d+$/;
/** A layer's kind as Figma names it: Rectangle, Ellipse (a circle too), Line, Path… */
const TAG_KIND: Record<string, string> = { rect: 'Rectangle', circle: 'Ellipse', ellipse: 'Ellipse' };
export const kindLabel = (tag: string) => TAG_KIND[tag] ?? tag.charAt(0).toUpperCase() + tag.slice(1);

/** The names of a file's own layers; an instance and its layers go by its main's names, so those are left out. */
export function ownNames(source: string): string[] {
  if (!source.includes('data-mvs-instance="')) return [...source.matchAll(/ data-name="([^"]*)"/g)].map((m) => m[1]);
  const doc = parseSvg(source);
  const drawn = new Set<number>();
  // (A parent comes before what's in it.)
  for (const n of doc.nodes) if (attr(n, 'data-mvs-instance') !== undefined || (n.parent !== null && drawn.has(n.parent))) drawn.add(n.id);
  return doc.nodes.flatMap((n) => (drawn.has(n.id) ? [] : (attr(n, NAME_ATTR) ?? [])));
}

/**
 * Gives every shape and group a lasting name: ones without a name (new, pasted, or from an older file) get the
 * next free number for their kind ("Path 8"), and a copy of a numbered name already in use gets a new one. Layers that
 * already have a name keep it. Returns the source unchanged when nothing needs a name.
 */
const SHAPE_KIND: Record<string, string> = { star: 'Star', arrow: 'Arrow', arc: 'Arc', spiral: 'Spiral', grid: 'Grid', polar: 'Polar grid', slice: 'Slice' };

export function nameLayers(source: string, taken: string[] = []): string {
  // Quick check first (this runs on every edit): one distinct name per layer means nothing to do.
  const layers = source.match(LAYER_TAGS)?.length ?? 0;
  const auto = [...source.matchAll(NAMES)].map((m) => m[1]);
  const numbered = auto.filter((n) => AUTO_NAME.test(n));
  if (!taken.length && auto.length === layers && new Set(numbered).size === numbered.length) return source;
  const doc = parseSvg(source);
  // A star drawn with the Star tool is named so (it's a polygon underneath); arrows, arcs, spirals and grids too.
  const BOOL_KIND: Record<string, string> = { union: 'Union', subtract: 'Subtract', intersect: 'Intersect', exclude: 'Exclude' };
  const kindOf = (n: SvgNode) =>
    n.tag === 'g'
      ? (BOOL_KIND[attr(n, 'data-mvs-bool') ?? ''] ?? 'Group')
      : SHAPE_KIND[attr(n, 'data-mvs-shape') ?? '']
        ? SHAPE_KIND[attr(n, 'data-mvs-shape')!]
        : // Live text is a path underneath (data-mvs-text, see text.ts), named Text like Figma's.
          attr(n, 'data-mvs-text') !== undefined
          ? 'Text'
          : n.tag === 'rect' && /^url\(#mvs-img-/.test(attr(n, 'fill') ?? '')
            ? 'Image'
            : kindLabel(n.tag);
  // Layers only: a pattern's own drawing (an image fill's picture, fill-layer swatches) isn't one.
  const inDefs = (n: SvgNode) => {
    for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (GRADIENT_TAGS.has(doc.nodes[p].tag)) return true;
    return false;
  };
  const layerNodes = doc.nodes.filter((n) => (SHAPE_TAGS.has(n.tag) || n.tag === 'g') && !inDefs(n));
  const top = new Map<string, number>();
  // `taken`: names already on the canvas elsewhere (other free layers), so numbering goes on from them, like Figma's.
  for (const name of [...layerNodes.map((n) => attr(n, NAME_ATTR) ?? ''), ...taken]) {
    const m = /^(.*) (\d+)$/.exec(name);
    if (m) top.set(m[1], Math.max(top.get(m[1]) ?? 0, Number(m[2])));
  }
  const used = new Set<string>(taken);
  const edits: TextEdit[] = [];
  // An instance's layers carry its main's names, like Figma's: they repeat on purpose and stay as they are.
  const inInstance = (n: SvgNode) => {
    if (attr(n, 'data-mvs-instance') !== undefined) return true;
    for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (attr(doc.nodes[p], 'data-mvs-made') === 'symbol') return true;
    return false;
  };
  /** The main component a layer is in. */
  const mainAround = (n: SvgNode) => {
    for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (attr(doc.nodes[p], 'data-mvs-symbol') !== undefined) return p;
    return null;
  };
  const inMain = new Map<number, Set<string>>();
  for (const n of layerNodes) {
    const current = attr(n, NAME_ATTR);
    if (current && inInstance(n)) continue;
    // Names you typed may repeat (like Figma); a repeated "Path 3" is a copy, so it gets the next number. In a component
    // it only has to differ from the component's own layers: a new variant keeps the names, so changes carry over by name.
    const main = mainAround(n);
    if (main !== null && !inMain.has(main)) inMain.set(main, new Set());
    const seen = main === null ? used : inMain.get(main)!;
    if (current && (!AUTO_NAME.test(current) || !seen.has(current))) {
      used.add(current);
      seen.add(current);
      continue;
    }
    // A copy keeps its kind ("Ellipse 1" → "Ellipse 3"), like Figma.
    const kind = (current && /^(.*) \d+$/.exec(current)?.[1]) || kindOf(n);
    const next = (top.get(kind) ?? 0) + 1;
    top.set(kind, next);
    used.add(`${kind} ${next}`);
    edits.push(setAttrEdit(n, NAME_ATTR, `${kind} ${next}`));
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** Artboard notes for the editor only (never exported): a background to judge the logo on, an app icon mask preview. */
export const PREVIEW_BG = 'data-mvs-bg';
export const PREVIEW_MASK = 'data-mvs-mask';
/**
 * The artboard's own Fill, like a Figma frame's: a colour or a picture (url(#mvs-img-…)), drawn behind the art and
 * exported as a rectangle the size of the artboard.
 */
export const FRAME_FILL = 'data-mvs-fill';
/** Where a node keeps its fill: the artboard (root) in its note, every shape in `fill`. */
export const paintAttrOf = (node: SvgNode) => (node.parent === null && node.tag === 'svg' ? FRAME_FILL : 'fill');
/** A frame fill worth drawing: a colour, or a picture that's in the file. */
export function frameFillOf(doc: SvgDoc): string | null {
  const root = doc.root;
  const v = root ? attr(root, FRAME_FILL)?.trim() : undefined;
  if (!v) return null;
  if (/^#[0-9a-f]{3,8}$/i.test(v)) return v;
  const ref = /^url\(#([\w-]+)\)$/.exec(v)?.[1];
  return ref && doc.nodes.some((n) => n.tag === 'pattern' && attr(n, 'id') === ref) ? v : null;
}
/** The artboard's Lock aspect ratio (W and H change together). */
export const RATIO_LOCK = 'data-mvs-ratio';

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
export const GRADIENT_TAGS = new Set([
  'defs',
  'linearGradient',
  'radialGradient',
  'stop',
  // Several fills on one shape (logos): a one-tile pattern of stacked colour layers.
  'pattern',
  // Logo effects: clipping and opacity masks, and filters made only of these drawing steps (none reads a file or a
  // link: feImage may only hold our own plain ramp, see RAMP_HREF).
  'clipPath',
  'mask',
  'filter',
  'feGaussianBlur',
  'feOffset',
  'feFlood',
  'feComposite',
  'feMerge',
  'feMergeNode',
  'feColorMatrix',
  'feTurbulence',
  'feBlend',
  'feMorphology',
  'feDropShadow',
  // Figma's Texture effect: edges pushed about by noise.
  'feDisplacementMap',
  // Image adjustments (see imageFill.ts): a tone curve per channel.
  'feComponentTransfer',
  'feFuncR',
  'feFuncG',
  'feFuncB',
  'feFuncA',
  // A slanted progressive blur's ramp (see backdrop.ts).
  'feImage',
]);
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
  'patternUnits',
  'patternContentUnits',
  'offset',
  'stop-color',
  'stop-opacity',
  'clipPathUnits',
  'maskUnits',
  'mask-type',
  'maskContentUnits',
  'filterUnits',
  'primitiveUnits',
  'x',
  'y',
  'width',
  'height',
  'in',
  'in2',
  'result',
  'stdDeviation',
  'dx',
  'dy',
  'flood-color',
  'flood-opacity',
  'operator',
  'k1',
  'k2',
  'k3',
  'k4',
  'values',
  'type',
  'baseFrequency',
  'numOctaves',
  'seed',
  'mode',
  'radius',
  'color-interpolation-filters',
  'scale',
  'xChannelSelector',
  'yChannelSelector',
  // An image fill's pattern: how the picture sits in its shape; an adjustment curve's values.
  'viewBox',
  'preserveAspectRatio',
  'tableValues',
  'patternTransform',
  'slope',
  'intercept',
]);
/** The one picture an feImage may hold: a see-through ramp with these numbers, exactly as backdrop.ts writes it. */
const RAMP_HREF =
  /^data:image\/svg\+xml,%3Csvg xmlns='http:\/\/www\.w3\.org\/2000\/svg' width='[\d.]+' height='[\d.]+' viewBox='0 0 [\d.]+ [\d.]+'%3E%3ClinearGradient id='g' gradientUnits='userSpaceOnUse' x1='-?[\d.]+' y1='-?[\d.]+' x2='-?[\d.]+' y2='-?[\d.]+'%3E%3Cstop stop-opacity='0'\/%3E%3Cstop offset='1'\/%3E%3C\/linearGradient%3E%3Crect width='[\d.]+' height='[\d.]+' fill='url\(%23g\)'\/%3E%3C\/svg%3E$/;
const LOCAL_REF = /^url\(#[A-Za-z][\w-]{0,63}\)$/;
const BLEND_STYLE =
  /^mix-blend-mode:\s*(multiply|screen|overlay|darken|lighten|color-dodge|color-burn|hard-light|soft-light|difference|exclusion|hue|saturation|color|luminosity);?$/;

/**
 * Whether a picture's data is safe to keep. A photo's data is megabytes and this runs on every redraw (a drag), so
 * the answer for each big picture is remembered: checking it each time made dragging anything in that file lag.
 */
const checkedHrefs = new Map<string, boolean>();
function safeImageHref(value: string): boolean {
  if (value.length < 20000) return SAFE_IMAGE_HREF.test(value.trim());
  const known = checkedHrefs.get(value);
  if (known !== undefined) return known;
  const ok = SAFE_IMAGE_HREF.test(value.trim());
  if (checkedHrefs.size >= 16) checkedHrefs.delete(checkedHrefs.keys().next().value!);
  checkedHrefs.set(value, ok);
  return ok;
}

/** Whether an attribute may be kept: allowed for its tag, with a safe value (a fill or stroke may name a gradient here). */
export function keepAttr(tag: string, name: string, value: string): boolean {
  if (tag === 'feImage' && name === 'href') return RAMP_HREF.test(value);
  if (GRADIENT_TAGS.has(tag)) return GRADIENT_ATTRS.has(name) && safeValue(value) && (name !== 'id' || /^[A-Za-z][\w-]{0,63}$/.test(value));
  // A blend mode (logos) is the one style kept, and only as exactly that.
  if (name === 'style') return BLEND_STYLE.test(value.trim());
  // A clip, mask or filter may only point at one in the same file.
  if (name === 'clip-path' || name === 'mask' || name === 'filter') return LOCAL_REF.test(value.trim());
  // An image layer's picture: embedded data only; how it fills its box (Figma's Fill / Fit / Stretch).
  if (tag === 'image' && name === 'href') return safeImageHref(value);
  if (tag === 'image' && name === 'preserveAspectRatio') return /^(none|xMidYMid (meet|slice))$/.test(value.trim());
  if (!ALLOWED_ATTRS.has(name)) return false;
  if ((name === 'fill' || name === 'stroke') && LOCAL_REF.test(value.trim())) return true;
  return safeValue(value);
}

/** The gradient id a fill or stroke value points at, if any. */
export function gradientRef(value: string | undefined): string | null {
  const m = value?.trim().match(/^url\(#([A-Za-z][\w-]{0,63})\)$/);
  return m ? m[1] : null;
}

/** Ids of the gradients (and fill-layer patterns) a file holds. */
export function gradientIds(doc: SvgDoc): Set<string> {
  return new Set(
    doc.nodes
      .filter((n) => n.tag === 'linearGradient' || n.tag === 'radialGradient' || n.tag === 'pattern')
      .map((n) => n.attrs.find((a) => a.name === 'id')?.value)
      .filter((v): v is string => !!v),
  );
}

/**
 * The ids a file's paint and clip references can point at, worked out once per parsed file: `cleanAttrs` runs for
 * every element on export, and looking them up again for each one made exporting a big file slow (1,500 × 1,500).
 */
const refIdsCache = new WeakMap<SvgDoc, { paints: Set<string>; clips: Set<string> }>();
function refIds(doc: SvgDoc): { paints: Set<string>; clips: Set<string> } {
  let hit = refIdsCache.get(doc);
  if (!hit) {
    const clips = new Set<string>();
    for (const n of doc.nodes) {
      if (n.tag !== 'clipPath' && n.tag !== 'mask' && n.tag !== 'filter') continue;
      const id = attr(n, 'id');
      if (id !== undefined) clips.add(id);
    }
    hit = { paints: gradientIds(doc), clips };
    refIdsCache.set(doc, hit);
  }
  return hit;
}

/** Allowed attributes of a node, as plain name/value pairs. With `doc`, a fill or stroke naming a gradient the file doesn't hold is dropped. */
export function cleanAttrs(node: SvgNode, doc?: SvgDoc): [string, string][] {
  const known = doc ? refIds(doc) : null;
  const ids = known?.paints ?? null;
  return node.attrs
    .filter((a) => keepAttr(node.tag, a.name, a.value))
    .filter((a) => {
      if (!doc) return true;
      if (a.name === 'clip-path' || a.name === 'mask' || a.name === 'filter') {
        const ref = gradientRef(a.value);
        return !!ref && known!.clips.has(ref);
      }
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

/**
 * Applies non-overlapping edits to a string, in one pass: the file is copied once, not once per edit (duplicating or
 * moving thousands of shapes made thousands of whole-file copies). Same result as applying them from the end: at one
 * spot, an insertion comes before a replacement starting there, and insertions given later come first.
 */
export function applyEdits(source: string, edits: TextEdit[]): string {
  if (!edits.length) return source;
  const order = edits.map((e, i) => ({ e, i }));
  order.sort((a, b) => a.e.start - b.e.start || a.e.end - b.e.end || b.i - a.i);
  const parts: string[] = [];
  let at = 0;
  for (const { e } of order) {
    if (e.start > at) parts.push(source.slice(at, e.start));
    parts.push(e.text);
    if (e.end > at) at = e.end;
  }
  parts.push(source.slice(at));
  return parts.join('');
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

const UNUSED_DEF = /(\n[ \t]*)?<(linearGradient|radialGradient|pattern|clipPath|mask|filter)\b[^>]*?\bid="([^"]+)"[^>]*?(?:\/>|>[\s\S]*?<\/\2>)/g;

/**
 * The source without gradients and patterns nothing points at (left behind when their shape is deleted), and without
 * a `<defs>` left empty. Runs until nothing changes, as one gradient can point at another.
 */
export function pruneDefs(source: string): string {
  let out = source;
  for (let pass = 0; pass < 6; pass++) {
    const doc = out;
    const used = (id: string) => {
      const e = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`url\\(\\s*['"]?#${e}['"]?\\s*\\)|href="#${e}"`).test(doc);
    };
    const next = doc.replace(UNUSED_DEF, (all, _pad: string, _tag: string, id: string) => (used(id) ? all : ''));
    if (next === out) break;
    out = next;
  }
  return out.replace(/(\n[ \t]*)?<defs\b[^>]*>\s*<\/defs>/g, '').replace(/(\n[ \t]*)?<defs\s*\/>/g, '');
}
