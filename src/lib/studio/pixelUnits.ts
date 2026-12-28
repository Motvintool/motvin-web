import { flattenTransforms } from './flatten';
import { fmt } from './pathData';
import { applyEdits, attr, inherited, parseSvg, removeAttrEdit, setAttrEdit, viewBoxOf, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { multiply, parseTransform, transformPathData, type Matrix } from './transform';

/** What a drawing may hold for its points to be redrawn exactly: paths in groups. Anything else gets one wrapper. */
const PLAIN = new Set(['g', 'path', 'title', 'desc']);

/**
 * A drawing made at one size and shown at another (a 24-unit icon at 80 px, a 1024 × 768 illustration at 55 px, as
 * the library exports a resized one) redrawn in pixels: its viewBox becomes its pixel size and the drawing is scaled to
 * fit it, centred as the browser shows it (xMidYMid meet). Paths get their points and stroke widths in pixels, so
 * Studio shows the size and stroke as they were picked (80 × 80, stroke 3) rather than in the drawing's own units
 * (stroke 0.9). A drawing with more than paths (circles, gradients, filters, text) goes through `flattenTransforms`; one
 * that can't is scaled as a whole instead.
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
  const plain = inside.every((n) => PLAIN.has(n.tag)) && !/url\(|\sdata-mvs-text=/.test(source);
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
      // A line with no width set anywhere is 1 unit wide: that scales too.
      else if (n.tag === 'path' && inherited(doc, n, 'stroke-width') === undefined && (inherited(doc, n, 'stroke') ?? 'none') !== 'none')
        edits.push(setAttrEdit(n, 'stroke-width', fmt(s, 3)));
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
  const flat = flattenTransforms(source, fitM, `0 0 ${fmt(pxW, 3)} ${fmt(pxH, 3)}`);
  if (flat !== null) return flat;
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
  'filter',
  'clip-path',
  'mask',
  'flood-color',
  'flood-opacity',
  'color-interpolation-filters',
]);

/** The simple rules in a drawing's `<style>` (`.a`, `path`, `#id`, `path.a`, and lists of them), weakest first, as CSS ranks them. */
function styleRules(doc: SvgDoc): { tag?: string; id?: string; classes: string[]; decls: string }[] {
  const out: { tag?: string; id?: string; classes: string[]; decls: string; rank: number }[] = [];
  for (const n of doc.nodes) {
    if (n.tag !== 'style') continue;
    const css = doc.source
      .slice(n.openEnd, n.closeStart)
      .replace(/<!\[CDATA\[|\]\]>/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      for (const sel of m[1].split(',')) {
        const q = /^([a-zA-Z][\w-]*)?(#[\w-]+)?((?:\.[\w-]+)*)$/.exec(sel.trim());
        if (!q || !q[0]) continue;
        const classes = q[3].split('.').filter(Boolean);
        out.push({ tag: q[1], id: q[2]?.slice(1), classes, decls: m[2], rank: (q[2] ? 100 : 0) + classes.length * 10 + (q[1] ? 1 : 0) });
      }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

/**
 * Colours and lines written as `style="fill:url(#g);stroke:#333"` (Inkscape drawings such as Bioicons), or as classes
 * in a `<style>` (Illustrator's), moved onto the elements as attributes, which is what Studio reads, so they don't open black or without their lines. A style wins
 * over the attribute it repeats, as in the browser; anything else in it (a blend mode) stays in the style.
 */
export function stylesAsAttributes(source: string): string {
  if (!/\sstyle="|<style\b/.test(source)) return source;
  const doc = parseSvg(source);
  const rules = styleRules(doc);
  const edits: TextEdit[] = [];
  for (const n of doc.nodes) {
    if (n.tag === 'style') continue;
    const style = attr(n, 'style');
    const classes = (attr(n, 'class') ?? '').split(/\s+/).filter(Boolean);
    const id = attr(n, 'id');
    const hits = rules.filter((r) => (!r.tag || r.tag === n.tag) && (!r.id || r.id === id) && r.classes.every((c) => classes.includes(c)));
    if (style === undefined && !hits.length) continue;
    // Each over the last: the rules, then the element's own style.
    const looks = new Map<string, string>();
    const rest = new Map<string, string>();
    for (const decl of [...hits.map((r) => r.decls), style ?? ''].join(';').split(';')) {
      const i = decl.indexOf(':');
      if (i < 0) continue;
      const name = decl.slice(0, i).trim().toLowerCase();
      const value = decl
        .slice(i + 1)
        .trim()
        .replace(/\s*!important$/, '');
      if (!name || !value) continue;
      if (PRESENTATION.has(name)) looks.set(name, value.replace(/^url\(\s*(['"]|&quot;)(.*?)\1\s*\)/, 'url($2)'));
      // (From a class, only a blend mode matters here.)
      else if (name === 'mix-blend-mode' || (style ?? '').includes(name)) rest.set(name, value);
    }
    for (const [name, value] of looks) edits.push(setAttrEdit(n, name, value));
    if (rest.size) edits.push(setAttrEdit(n, 'style', [...rest].map(([k, v]) => `${k}:${v}`).join(';')));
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
