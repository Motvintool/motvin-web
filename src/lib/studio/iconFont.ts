import { loadPaper, outlineStroke } from './boolean';
import { isGuide, slugName } from './share';
import { shapeToPathData } from './shapes';
import { inherited, parseSvg, viewBoxOf, type SvgDoc, type SvgNode } from './svgDoc';
import type { IconAsset } from './assets';

/**
 * An icon font from a file's icons: each artboard becomes one glyph in the Private Use Area (U+E000 on), so a set of
 * icons ships as one font with a CSS class per icon, the way icon fonts work. Strokes are outlined first and every
 * filled shape is merged into one outline, since a font glyph is a single filled shape. Hidden layers stay out.
 */

export const ICON_FONT_START = 0xe000;
const EM = 1000;
const ASCENT = 875;
const DESCENT = -125;

const hidden = (doc: SvgDoc, n: SvgNode) => isGuide(n) || inherited(doc, n, 'display') === 'none' || inherited(doc, n, 'visibility') === 'hidden';

/** One icon's outline as path data in its own artboard units (strokes outlined, hidden layers left out). */
async function iconOutline(source: string): Promise<{ d: string; box: [number, number, number, number] } | null> {
  let doc = parseSvg(source);
  if (!doc.root) return null;
  const box = viewBoxOf(doc);
  const stroked = doc.shapes.filter((n) => !hidden(doc, n) && (inherited(doc, n, 'stroke') ?? 'none') !== 'none').map((n) => n.id);
  if (stroked.length) doc = parseSvg((await outlineStroke(source, stroked, true)).source);
  const data = doc.shapes
    .filter((n) => !hidden(doc, n) && (inherited(doc, n, 'fill') ?? '#000') !== 'none')
    .map((n) => shapeToPathData(n))
    .filter((d): d is string => !!d);
  return { d: data.join(' '), box };
}

export type IconFontOut = { filename: string; blob: Blob; glyphs: { name: string; code: number }[] };

/** The icon font (.otf), its CSS and a list of codes, in one ZIP named after `family`. */
export async function iconFont(icons: IconAsset[], family: string): Promise<IconFontOut | null> {
  const [ot, paper, { default: JSZip }] = await Promise.all([import('opentype.js'), loadPaper(), import('jszip')]);
  const glyphs = [new ot.Glyph({ name: '.notdef', unicode: 0, advanceWidth: EM, path: new ot.Path() })];
  const used = new Set<string>();
  const list: { name: string; code: number }[] = [];
  for (const icon of icons) {
    const out = await iconOutline(icon.source);
    if (!out || !out.d.trim()) continue;
    const [vx, vy, vw, vh] = out.box;
    const k = EM / Math.max(vw, vh);
    // Into font units: the artboard fills the em square, y up, sitting on the descender like other icon fonts.
    const fx = (x: number) => Math.round((x - vx) * k * 100) / 100;
    const fy = (y: number) => Math.round(((vy + vh - y) * k + DESCENT) * 100) / 100;
    const merged = new paper.CompoundPath(out.d).unite(new paper.Path(), { insert: false });
    const path = new ot.Path();
    const loops = (merged instanceof paper.CompoundPath ? merged.children : [merged]) as paper.Path[];
    for (const loop of loops) {
      const segs = loop.segments;
      if (segs.length < 2) continue;
      path.moveTo(fx(segs[0].point.x), fy(segs[0].point.y));
      const stepTo = (a: paper.Segment, b: paper.Segment) => {
        if (a.handleOut.isZero() && b.handleIn.isZero()) return path.lineTo(fx(b.point.x), fy(b.point.y));
        const c1 = a.point.add(a.handleOut);
        const c2 = b.point.add(b.handleIn);
        path.curveTo(fx(c1.x), fy(c1.y), fx(c2.x), fy(c2.y), fx(b.point.x), fy(b.point.y));
      };
      for (let i = 1; i < segs.length; i++) stepTo(segs[i - 1], segs[i]);
      if (loop.closed) stepTo(segs[segs.length - 1], segs[0]);
      path.close();
    }
    merged.remove();
    // A unique, CSS-safe name per icon: icon-name, icon-name-2…
    const base = slugName(icon.name) || 'icon';
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}-${n}`;
    used.add(name);
    const code = ICON_FONT_START + list.length;
    glyphs.push(new ot.Glyph({ name, unicode: code, advanceWidth: Math.round(vw * k), path }));
    list.push({ name, code });
  }
  if (!list.length) return null;
  const slug = slugName(family) || 'icons';
  const font = new ot.Font({ familyName: family || 'Icons', styleName: 'Regular', unitsPerEm: EM, ascender: ASCENT, descender: DESCENT, glyphs });
  const css = [
    `@font-face {`,
    `  font-family: '${slug}';`,
    `  src: url('${slug}.otf') format('opentype');`,
    `  font-weight: normal;`,
    `  font-style: normal;`,
    `  font-display: block;`,
    `}`,
    ``,
    `[class^='${slug}-'], [class*=' ${slug}-'] {`,
    `  font-family: '${slug}';`,
    `  font-style: normal;`,
    `  font-weight: normal;`,
    `  line-height: 1;`,
    `  -webkit-font-smoothing: antialiased;`,
    `}`,
    ``,
    ...list.map((g) => `.${slug}-${g.name}::before { content: '\\${g.code.toString(16)}'; }`),
    ``,
  ].join('\n');
  const zip = new JSZip();
  zip.file(`${slug}.otf`, font.toArrayBuffer());
  zip.file(`${slug}.css`, css);
  zip.file(`${slug}.json`, JSON.stringify(Object.fromEntries(list.map((g) => [g.name, `U+${g.code.toString(16).toUpperCase()}`])), null, 2));
  return { filename: `${slug}-font.zip`, blob: await zip.generateAsync({ type: 'blob' }), glyphs: list };
}
