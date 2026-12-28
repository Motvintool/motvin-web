import { fmt } from './pathData';
import { applyEdits, attr, parseSvg, removeAttrEdit, setAttrEdit, viewBoxOf, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { multiply, parseTransform, transformPathData, type Matrix } from './transform';

/** What a drawing may hold for its points to be redrawn exactly: paths in groups. Anything else gets one wrapper. */
const PLAIN = new Set(['g', 'path', 'title', 'desc']);

/**
 * A drawing made at one size and shown at another (a 24-unit icon at 80 px, a 1024 × 768 illustration at 55 px, as
 * the library exports a resized one) redrawn in pixels: its viewBox becomes its pixel size and the drawing is scaled to
 * fit it, centred as the browser shows it (xMidYMid meet). Paths get their points and stroke widths in pixels, so
 * Studio shows the size and stroke as they were picked (80 × 80, stroke 3) rather than in the drawing's own units
 * (stroke 0.9). A drawing with more than paths (text, pictures, gradients) is scaled as a whole instead.
 */
export function inPixelUnits(source: string): string {
  const doc = parseSvg(source);
  const root = doc.root;
  if (!root) return source;
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const pxW = parseFloat(attr(root, 'width') ?? '');
  const pxH = parseFloat(attr(root, 'height') ?? '');
  if (!(pxW > 0) || !(pxH > 0) || !(vw > 0) || !(vh > 0)) return source;
  // Only the browser's usual fit (centred, whole drawing shown); a stretched or cropped one stays as it is.
  const fit = (attr(root, 'preserveAspectRatio') ?? 'xMidYMid meet').trim();
  if (fit !== 'xMidYMid meet' && fit !== 'xMidYMid') return source;
  const k = Math.min(pxW / vw, pxH / vh);
  const fitM: Matrix = [k, 0, 0, k, (pxW - vw * k) / 2 - vx * k, (pxH - vh * k) / 2 - vy * k];
  // Already in pixels.
  if (fitM.every((v, i) => Math.abs(v - [1, 0, 0, 1, 0, 0][i]) < 1e-6)) return source;

  const inside = doc.nodes.filter((n) => n.id !== root.id);
  const plain = inside.every((n) => PLAIN.has(n.tag)) && !/url\(/.test(source);
  const edits: TextEdit[] = [setAttrEdit(root, 'viewBox', `0 0 ${fmt(pxW, 3)} ${fmt(pxH, 3)}`)];
  if (plain) {
    for (const n of inside) {
      const m = multiply(fitM, placed(doc, n));
      const s = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
      if (n.tag === 'path') {
        const d = attr(n, 'd');
        if (d) edits.push(setAttrEdit(n, 'd', transformPathData(d, m)));
      }
      const t = removeAttrEdit(source, n, 'transform');
      if (t) edits.push(t);
      // Its own stroke width (and dashes) at the size it is now drawn.
      const sw = parseFloat(attr(n, 'stroke-width') ?? '');
      if (sw > 0) edits.push(setAttrEdit(n, 'stroke-width', fmt(sw * s, 3)));
      const dash = attr(n, 'stroke-dasharray');
      if (dash && dash !== 'none')
        edits.push(
          setAttrEdit(
            n,
            'stroke-dasharray',
            dash
              .split(/[\s,]+/)
              .filter(Boolean)
              .map((v) => fmt(Number(v) * s, 3))
              .join(' '),
          ),
        );
    }
    const rootSw = parseFloat(attr(root, 'stroke-width') ?? '');
    if (rootSw > 0) edits.push(setAttrEdit(root, 'stroke-width', fmt(rootSw * k, 3)));
    return applyEdits(source, edits);
  }
  // Scaled as a whole: each top-level layer takes the fit first.
  const fitText = `matrix(${fitM.map((v) => fmt(v, 6)).join(' ')})`;
  for (const id of root.children) {
    const n = doc.nodes[id];
    if (['defs', 'title', 'desc', 'style', 'metadata'].includes(n.tag)) continue;
    const own = attr(n, 'transform');
    edits.push(setAttrEdit(n, 'transform', own ? `${fitText} ${own}` : fitText));
  }
  return applyEdits(source, edits);
}

/** The transforms on a node and every group around it (below the root), as one matrix. */
function placed(doc: SvgDoc, n: SvgNode): Matrix {
  let m = parseTransform(attr(n, 'transform'));
  for (let p = n.parent; p !== null && doc.nodes[p].parent !== null; p = doc.nodes[p].parent) m = multiply(parseTransform(attr(doc.nodes[p], 'transform')), m);
  return m;
}

/** CSS properties SVG also takes as attributes (the ones drawings use). */
const PRESENTATION = new Set([
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'stop-color',
  'stop-opacity',
  'clip-rule',
  'color',
  'display',
  'visibility',
  'paint-order',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'letter-spacing',
  'dominant-baseline',
]);

/**
 * Colours and lines written as `style="fill:url(#g);stroke:#333"` (Inkscape drawings such as Bioicons) moved onto the
 * elements as attributes, which is what Studio reads, so they don't open black or without their lines. A style wins
 * over the attribute it repeats, as in the browser; anything else in it (a blend mode) stays in the style.
 */
export function stylesAsAttributes(source: string): string {
  if (!/\sstyle="/.test(source)) return source;
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const n of doc.nodes) {
    const style = attr(n, 'style');
    if (style === undefined) continue;
    const rest: string[] = [];
    for (const decl of style.split(';')) {
      const i = decl.indexOf(':');
      if (i < 0) continue;
      const name = decl.slice(0, i).trim().toLowerCase();
      const value = decl
        .slice(i + 1)
        .trim()
        .replace(/\s*!important$/, '');
      if (!name || !value) continue;
      if (PRESENTATION.has(name)) edits.push(setAttrEdit(n, name, value));
      else rest.push(`${name}:${value}`);
    }
    if (rest.length) edits.push(setAttrEdit(n, 'style', rest.join(';')));
    else {
      const r = removeAttrEdit(source, n, 'style');
      if (r) edits.push(r);
    }
  }
  return edits.length ? applyEdits(source, edits) : source;
}

const GRADIENTS = new Set(['linearGradient', 'radialGradient']);

/**
 * Gradients that borrow their colours (and settings) from another by `href` (Inkscape writes one set of stops and
 * links the rest to it) given their own copy, since Studio reads a gradient's own stops only: without this they
 * draw empty, and the shine on a drawing is lost.
 */
export function linkedGradientsFilled(source: string): string {
  if (!/Gradient\b[^>]*\bhref="#/.test(source)) return source;
  const doc = parseSvg(source);
  const byId = new Map(doc.nodes.filter((n) => GRADIENTS.has(n.tag) && attr(n, 'id')).map((n) => [attr(n, 'id')!, n]));
  const link = (n: SvgNode) => (attr(n, 'href') ?? attr(n, 'xlink:href'))?.replace(/^#/, '');
  const ownStops = (n: SvgNode) => n.children.map((c) => doc.nodes[c]).filter((c) => c.tag === 'stop');
  const edits: TextEdit[] = [];
  for (const n of byId.values()) {
    if (!link(n) || ownStops(n).length) continue;
    // Follow the links (at most a few, never round in a circle), gathering the settings it doesn't set itself.
    const attrs = new Map(n.attrs.filter((a) => a.name !== 'href' && a.name !== 'xlink:href').map((a) => [a.name, a.value]));
    let stops: SvgNode[] = [];
    const seen = new Set([n.id]);
    for (let from = byId.get(link(n) ?? ''); from && !seen.has(from.id); from = byId.get(link(from) ?? '')) {
      seen.add(from.id);
      // Only the settings both kinds share pass from one kind to the other.
      for (const a of from.attrs)
        if (!attrs.has(a.name) && a.name !== 'id' && a.name !== 'href' && a.name !== 'xlink:href')
          if (from.tag === n.tag || ['gradientUnits', 'gradientTransform', 'spreadMethod'].includes(a.name)) attrs.set(a.name, a.value);
      stops = ownStops(from);
      if (stops.length) break;
    }
    if (!stops.length) continue;
    const open = `<${n.tag}${[...attrs].map(([k, v]) => ` ${k}="${v}"`).join('')}>`;
    const inner = stops.map((s) => source.slice(s.start, s.end).replace(/\sid="[^"]*"/, '')).join('');
    edits.push({ start: n.start, end: n.end, text: `${open}${inner}</${n.tag}>` });
  }
  return edits.length ? applyEdits(source, edits) : source;
}
