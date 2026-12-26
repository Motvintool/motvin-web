import { fmt, parsePath, serializePath } from './pathData';
import {
  attr,
  FRAME_FILL,
  isEditorAttr,
  keepAttr,
  gradientRef,
  GRADIENT_TAGS,
  CONTAINER_TAGS,
  SHAPE_TAGS,
  applyEdits,
  escapeAttr,
  parseSvg,
  safeValue,
  viewBoxOf,
  type SvgDoc,
  type SvgNode,
  type TextEdit,
} from './svgDoc';

/**
 * Tidy: rewrites an icon the clean way — junk out (comments, titles, defs,
 * clip paths, ids, classes, editor metadata), styles turned into attributes,
 * bare groups unwrapped, numbers rounded, shared strokes moved up to the
 * <svg>, attributes in one order, one element per line.
 */

type TNode = { tag: string; attrs: Map<string, string>; children: TNode[] };

const PRESENTATION = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'];
const INHERITED = new Set([
  ...PRESENTATION,
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-opacity',
  'fill-opacity',
  'fill-rule',
  'clip-rule',
]);
const NUMERIC = new Set(['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'stroke-width', 'opacity', 'stroke-miterlimit']);
const ROOT_ORDER = ['xmlns', 'width', 'height', 'viewBox', ...PRESENTATION];
const GEOMETRY_ORDER: Record<string, string[]> = {
  path: ['d'],
  line: ['x1', 'y1', 'x2', 'y2'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  polyline: ['points'],
  polygon: ['points'],
};

function styleToAttrs(style: string): [string, string][] {
  return style
    .split(';')
    .map((rule) => rule.split(':').map((s) => s.trim()))
    .filter((pair): pair is [string, string] => pair.length === 2 && Boolean(pair[0]) && Boolean(pair[1]));
}

function build(doc: SvgDoc, node: SvgNode, isRoot: boolean): TNode {
  const attrs = new Map<string, string>();
  for (const a of node.attrs) {
    if (a.name === 'style') {
      for (const [k, v] of styleToAttrs(a.value)) if (keepAttr(node.tag, k, v)) attrs.set(k, v);
      continue;
    }
    // The editor's own notes (lock, variable width…) stay while editing; exports drop them: they aren't SVG settings.
    // (The artboard's Fill note may point at a picture in the file.)
    const editorOk = isEditorAttr(a.name) && (safeValue(a.value) || (a.name === FRAME_FILL && /^url\(#[\w-]+\)$/.test(a.value.trim())));
    if (!keepAttr(node.tag, a.name, a.value) && !editorOk) continue;
    if (a.name === 'xmlns' && !isRoot) continue;
    // A style rule wins over the attribute it repeats, so don't let the attribute overwrite it.
    if (!attrs.has(a.name)) attrs.set(a.name, a.value.trim());
  }
  const children = node.children
    .map((id) => doc.nodes[id])
    .filter((c) => SHAPE_TAGS.has(c.tag) || GRADIENT_TAGS.has(c.tag) || (CONTAINER_TAGS.has(c.tag) && c.tag !== 'svg'))
    .map((c) => build(doc, c, false));
  return { tag: node.tag, attrs, children };
}

/** Unwraps groups with nothing a child couldn't carry itself. */
/** Clips that cut nothing away: one rectangle over the whole frame (design tools add these to every export). */
function junkClips(doc: SvgDoc, vbW: number, vbH: number): Set<string> {
  const out = new Set<string>();
  for (const n of doc.nodes) {
    if (n.tag !== 'clipPath') continue;
    const kids = n.children.map((c) => doc.nodes[c]);
    const r = kids.length === 1 && kids[0].tag === 'rect' ? kids[0] : null;
    const id = attr(n, 'id');
    if (!r || !id) continue;
    const v = (k: string) => parseFloat(attr(r, k) ?? '0') || 0;
    if (v('x') <= 0 && v('y') <= 0 && v('width') >= vbW && v('height') >= vbH && !attr(r, 'transform')) out.add(id);
  }
  return out;
}

function unwrapGroups(node: TNode, junk: Set<string> = new Set()): TNode[] {
  const clip = gradientRef(node.attrs.get('clip-path'));
  if (clip && junk.has(clip)) node.attrs.delete('clip-path');
  const children = node.children.flatMap((c) => unwrapGroups(c, junk));
  if (node.tag !== 'g') return [{ ...node, children }];
  if (!children.length) return [];
  // A group that clips, masks, blurs or blends keeps its children together.
  const keep = ['transform', 'opacity', 'clip-path', 'mask', 'filter', 'style'].some((k) => node.attrs.has(k));
  if (keep) return [{ ...node, children }];
  for (const child of children) {
    for (const [k, v] of node.attrs) if (INHERITED.has(k) && !child.attrs.has(k)) child.attrs.set(k, v);
  }
  return children;
}

function roundNumbers(node: TNode, precision: number) {
  for (const [k, v] of node.attrs) {
    if (NUMERIC.has(k) && /^-?[\d.]+(e-?\d+)?$/i.test(v)) node.attrs.set(k, fmt(parseFloat(v), precision));
    else if (k === 'd') node.attrs.set(k, serializePath(parsePath(v), { precision, mode: 'shortest' }));
    else if (k === 'points') {
      const nums = v
        .trim()
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((n) => fmt(parseFloat(n), precision));
      const pairs: string[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) pairs.push(`${nums[i]} ${nums[i + 1]}`);
      node.attrs.set(k, pairs.join(' '));
    } else if ((k === 'fill' || k === 'stroke') && /^#[0-9a-f]{3,8}$/i.test(v)) node.attrs.set(k, v.toLowerCase());
  }
  node.children.forEach((c) => roundNumbers(c, precision));
}

function isEmpty(node: TNode): boolean {
  if (node.tag === 'path') return !(node.attrs.get('d') ?? '').trim() || parsePath(node.attrs.get('d') ?? '').length < 2;
  if (node.tag === 'polyline' || node.tag === 'polygon') return !(node.attrs.get('points') ?? '').trim();
  if (node.tag === 'g') return node.children.length === 0;
  return false;
}

function prune(node: TNode): TNode {
  return { ...node, children: node.children.map(prune).filter((c) => !isEmpty(c)) };
}

/** Gradients: links to missing ones go, unused ones go, then empty <defs> go. */
function pruneGradients(root: TNode) {
  const all: TNode[] = [];
  const walk = (n: TNode) => {
    all.push(n);
    n.children.forEach(walk);
  };
  walk(root);
  // (Patterns: a picture fill or a fill stack.)
  const DEF = new Set(['linearGradient', 'radialGradient', 'clipPath', 'mask', 'filter', 'pattern']);
  const held = new Set(all.filter((n) => DEF.has(n.tag)).map((n) => n.attrs.get('id')));
  const used = new Set<string>();
  for (const n of all) {
    for (const name of ['fill', 'stroke', 'clip-path', 'mask', 'filter', FRAME_FILL]) {
      const ref = gradientRef(n.attrs.get(name));
      if (!ref) continue;
      if (held.has(ref)) used.add(ref);
      else n.attrs.delete(name);
    }
  }
  const drop = (n: TNode): TNode => ({
    ...n,
    children: n.children
      .filter((c) => !(DEF.has(c.tag) && !used.has(c.attrs.get('id') ?? '')))
      .map(drop)
      .filter((c) => !(c.tag === 'defs' && !c.children.length)),
  });
  root.children = drop(root).children;
}

/** Moves a stroke or fill every top-level element shares up to the root, then drops repeats. */
function hoist(root: TNode) {
  const kids = root.children.filter((k) => k.tag !== 'defs');
  if (kids.length) {
    for (const name of PRESENTATION) {
      const first = kids[0].attrs.get(name);
      // A picture or gradient stays on its own shapes (the editor reads each shape's paint).
      if (first !== undefined && !first.startsWith('url(') && kids.every((k) => k.attrs.get(name) === first)) root.attrs.set(name, first);
    }
  }
  const strip = (node: TNode, inheritedFrom: Map<string, string>) => {
    for (const name of INHERITED) {
      const own = node.attrs.get(name);
      if (own !== undefined && !own.startsWith('url(') && inheritedFrom.get(name) === own) node.attrs.delete(name);
    }
    const next = new Map(inheritedFrom);
    for (const name of INHERITED) {
      const own = node.attrs.get(name);
      if (own !== undefined) next.set(name, own);
    }
    node.children.forEach((c) => strip(c, next));
  };
  const rootValues = new Map([...root.attrs].filter(([k]) => INHERITED.has(k)));
  root.children.forEach((c) => strip(c, rootValues));
}

function ordered(node: TNode, isRoot: boolean): [string, string][] {
  const order = isRoot ? ROOT_ORDER : [...(GEOMETRY_ORDER[node.tag] ?? []), 'transform', ...PRESENTATION];
  const entries = [...node.attrs];
  const rank = (k: string) => {
    const i = order.indexOf(k);
    return i === -1 ? order.length : i;
  };
  return entries
    .map((e, i) => [e, i] as const)
    .sort((a, b) => rank(a[0][0]) - rank(b[0][0]) || a[1] - b[1])
    .map(([e]) => e);
}

function write(node: TNode, depth: number): string {
  const pad = '  '.repeat(depth);
  const attrs = ordered(node, false)
    .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
    .join('');
  if (!node.children.length) return `${pad}<${node.tag}${attrs} />`;
  return `${pad}<${node.tag}${attrs}>\n${node.children.map((c) => write(c, depth + 1)).join('\n')}\n${pad}</${node.tag}>`;
}

export type TidyResult = { source: string; error: string | null };

export function tidySvg(source: string): TidyResult {
  const doc = parseSvg(source);
  if (doc.error || !doc.root) return { source, error: doc.error ?? 'No <svg> element found' };
  const [, , vbW, vbH] = viewBoxOf(doc);
  const precision = vbW <= 64 ? 2 : 1;

  const built = build(doc, doc.root, true);
  const junk = junkClips(doc, vbW, vbH);
  const root: TNode = { ...built, children: built.children.flatMap((c) => unwrapGroups(c, junk)) };
  roundNumbers(root, precision);
  const clean = prune(root);
  pruneGradients(clean);
  hoist(clean);

  clean.attrs.set('xmlns', 'http://www.w3.org/2000/svg');
  if (!clean.attrs.has('viewBox')) clean.attrs.set('viewBox', `0 0 ${fmt(vbW)} ${fmt(vbH)}`);
  if (!clean.attrs.has('width')) clean.attrs.set('width', fmt(vbW));
  if (!clean.attrs.has('height')) clean.attrs.set('height', fmt(vbH));

  const rootAttrs = ordered(clean, true)
    .map(([k, v]) => `  ${k}="${escapeAttr(v)}"`)
    .join('\n');
  const body = clean.children.map((c) => write(c, 1)).join('\n');
  return { source: `<svg\n${rootAttrs}\n>\n${body}${body ? '\n' : ''}</svg>`, error: null };
}

/**
 * Layout only, nothing removed: the root's attributes one per line and each
 * element on its own line. Used when an icon first opens, so the source reads
 * well but Tidy still has its own work to show.
 */
export function prettifySvg(source: string): string {
  const doc = parseSvg(source.trim());
  if (doc.error || !doc.root) return source;
  const src = doc.source;
  const root = doc.root;
  const depth = (n: SvgNode) => {
    let d = 0;
    for (let p = n.parent; p !== null; p = doc.nodes[p].parent) d++;
    return d;
  };
  const edits: TextEdit[] = [];
  const rootAttrs = root.attrs.map((a) => `  ${src.slice(a.start, a.end)}`).join('\n');
  edits.push({ start: root.start, end: root.openEnd, text: `<svg\n${rootAttrs}\n${root.selfClosing ? '/>' : '>'}` });
  const breakBefore = (pos: number, indent: string) => {
    let k = pos - 1;
    while (k >= 0 && /[ \t]/.test(src[k])) k--;
    if (k >= 0 && src[k] === '>') edits.push({ start: k + 1, end: pos, text: `\n${indent}` });
  };
  for (const node of doc.nodes) {
    if (node === root) continue;
    if (node.start < root.openEnd || node.end > root.end) continue;
    breakBefore(node.start, '  '.repeat(depth(node)));
    if (!node.selfClosing) breakBefore(node.closeStart, '  '.repeat(depth(node)));
  }
  if (!root.selfClosing) breakBefore(root.closeStart, '');
  return applyEdits(src, edits);
}
