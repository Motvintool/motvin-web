import { fmt, type Point } from './pathData';
import { shapeToPathData } from './shapes';
import { attr, inherited, parseSvg, SHAPE_TAGS, viewBoxOf, type SvgDoc, type SvgNode } from './svgDoc';
import { multiply, parseTransform, transformPathData, type Matrix } from './transform';
import { normalizePath, type VSeg } from './vector';

/**
 * Vector PDF and EPS, for print shops and Illustrator, written here (no converter library, so nothing to license).
 * Solid fills and strokes, opacity (PDF), clipping masks and every shape's transform carry over exactly. Gradients
 * print as their middle colour. Pictures, masks and effects (blur, glow, drop shadow) go in as images, drawn as they
 * show, like Figma's PDF export.
 */

type Rgb = [number, number, number];
type Op =
  | { kind: 'shape'; segs: VSeg[]; fill: Rgb | null; evenodd: boolean; stroke: Rgb | null; width: number; cap: number; join: number; alpha: number }
  | { kind: 'clip'; segs: VSeg[]; evenodd: boolean }
  /** A shape filled with a picture: `svg` draws just it over `box` (viewBox units); `page` is that box in points. */
  /** `clip`: a picture shape's outline (page units), which EPS clips it to (EPS has no see-through pixels). */
  | { kind: 'picture'; svg: string; page: [number, number, number, number]; px: [number, number]; alpha: number; clip?: VSeg[] }
  | { kind: 'end' };

const INK: Rgb = [0x0b / 255, 0x0c / 255, 0x0e / 255];

const NAMED: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  gray: '#808080',
  grey: '#808080',
};

function rgb(value: string | undefined, doc: SvgDoc): Rgb | null {
  const v = value?.trim().toLowerCase();
  if (!v || v === 'none' || v === 'transparent') return null;
  if (v === 'currentcolor') return INK;
  const ref = /^url\(#([^)]+)\)$/.exec(v);
  if (ref) {
    // A gradient prints as the average of its stops.
    const grad = doc.nodes.find((n) => (n.tag === 'linearGradient' || n.tag === 'radialGradient') && attr(n, 'id') === ref[1]);
    const stops = (grad?.children ?? []).map((id) => rgb(attr(doc.nodes[id], 'stop-color'), doc)).filter((c): c is Rgb => !!c);
    return stops.length ? ([0, 1, 2].map((i) => stops.reduce((a, c) => a + c[i], 0) / stops.length) as Rgb) : null;
  }
  const hex = NAMED[v] ?? v;
  let m = /^#([0-9a-f]{3})$/.exec(hex);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16) / 255) as Rgb;
  m = /^#([0-9a-f]{6})/.exec(hex);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16) / 255) as Rgb;
  const f = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(hex);
  if (f) return [f[1], f[2], f[3]].map((n) => Number(n) / 255) as Rgb;
  return INK;
}

const segsOf = (node: SvgNode, m: Matrix): VSeg[] => {
  const d = shapeToPathData(node);
  return d ? normalizePath(transformPathData(d, m)) : [];
};

/** Walks the art: every visible shape in drawing order, in page units, with its paint. */
function ops(doc: SvgDoc, source = ''): { ops: Op[]; w: number; h: number } {
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const root = doc.root!;
  const w = parseFloat(attr(root, 'width') ?? '') || vw;
  const h = parseFloat(attr(root, 'height') ?? '') || vh;
  // viewBox → page points, with y flipped up (PDF and PostScript count from the bottom).
  const page: Matrix = [w / vw, 0, 0, -h / vh, (-vx * w) / vw, h + (vy * h) / vh];
  const out: Op[] = [];
  // Everything a picture can point at (its pattern, its adjustments), for drawing it alone.
  const defs = source
    ? doc.nodes
        .filter(
          (n) =>
            n.tag === 'defs' ||
            ((n.tag === 'pattern' || n.tag === 'filter') && !doc.nodes.some((d) => d.tag === 'defs' && d.start < n.start && n.end <= d.end)),
        )
        .map((n) => source.slice(n.start, n.end))
        .join('')
    : '';
  const unpage: Matrix = [vw / w, 0, 0, -vh / h, vx, vy + vh];
  const INHERIT = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'fill-rule', 'color'];
  /** Every visible shape in a node, with the matrix to viewBox units. */
  const leaves = (n: SvgNode, vm: Matrix, out: VSeg[][]) => {
    if (attr(n, 'visibility') === 'hidden' || attr(n, 'display') === 'none' || n.tag === 'mask' || n.tag === 'clipPath' || n.tag === 'defs') return out;
    const own = multiply(vm, parseTransform(attr(n, 'transform')));
    if (SHAPE_TAGS.has(n.tag)) out.push(segsOf(n, own));
    else n.children.forEach((c) => leaves(doc.nodes[c], own, out));
    return out;
  };
  /**
   * A node drawn to pixels for the PDF (a picture, a masked group, a blur or glow): its markup alone over its box,
   * with what it inherits from its groups. `pad`: room around the box, as a share of it (a glow spreads).
   */
  const raster = (n: SvgNode, m: Matrix, alpha: number, markup: string, pad: number, clip?: VSeg[]) => {
    const vm = multiply(unpage, m);
    const pts = leaves(n, vm, [])
      .flat()
      .flatMap((g) => [g.end, g.c1, g.c2].filter((q): q is Point => !!q));
    if (!pts.length) return;
    let [x0, x1, y0, y1] = [
      Math.min(...pts.map((q) => q[0])),
      Math.max(...pts.map((q) => q[0])),
      Math.min(...pts.map((q) => q[1])),
      Math.max(...pts.map((q) => q[1])),
    ];
    const [dx, dy] = [(x1 - x0) * pad, (y1 - y0) * pad];
    [x0, x1, y0, y1] = [x0 - dx, x1 + dx, y0 - dy, y1 + dy];
    if (x1 - x0 <= 0 || y1 - y0 <= 0) return;
    const parent = n.parent !== null ? doc.nodes[n.parent] : null;
    const carry = parent
      ? INHERIT.map((k) => [k, inherited(doc, parent, k)] as const)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => ` ${k}="${String(v).replace(/"/g, '&quot;')}"`)
          .join('')
      : '';
    const [px, py] = [(x1 - x0) * (w / vw), (y1 - y0) * (h / vh)];
    const k = Math.min(4, 2048 / Math.max(px, py, 1));
    const size: [number, number] = [Math.max(1, Math.round(px * k)), Math.max(1, Math.round(py * k))];
    out.push({
      kind: 'picture',
      svg:
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fmt(x0, 4)} ${fmt(y0, 4)} ${fmt(x1 - x0, 4)} ${fmt(y1 - y0, 4)}" ` +
        `width="${size[0]}" height="${size[1]}" preserveAspectRatio="none">${defs}<g transform="matrix(${vm.map((v) => fmt(v, 6)).join(' ')})"${carry}>${markup}</g></svg>`,
      page: [(x0 - vx) * (w / vw), h - (y1 - vy) * (h / vh), px, py],
      px: size,
      // (Its own opacity is in its markup.)
      alpha,
      clip,
    });
  };
  const localRef = (n: SvgNode, name: string, tag: string) => {
    const ref = /^url\(#([^)]+)\)$/.exec(attr(n, name)?.trim() ?? '')?.[1];
    return !!ref && doc.nodes.some((d) => d.tag === tag && attr(d, 'id') === ref);
  };
  const walk = (node: SvgNode, m: Matrix, alpha: number) => {
    for (const id of node.children) {
      const n = doc.nodes[id];
      if (['defs', 'clipPath', 'mask', 'filter', 'title', 'desc', 'linearGradient', 'radialGradient'].includes(n.tag)) continue;
      if (attr(n, 'visibility') === 'hidden' || attr(n, 'display') === 'none') continue;
      // A mask or an effect (blur, glow, drop shadow): only pixels show it, so it goes in as a picture (PDF only).
      if (source && (localRef(n, 'mask', 'mask') || localRef(n, 'filter', 'filter'))) {
        raster(n, m, alpha, source.slice(n.start, n.end), localRef(n, 'filter', 'filter') ? 0.5 : 0);
        continue;
      }
      const mm = multiply(m, parseTransform(attr(n, 'transform')));
      const a = alpha * Math.max(0, Math.min(1, parseFloat(attr(n, 'opacity') ?? '1')));
      if (SHAPE_TAGS.has(n.tag)) {
        const segs = segsOf(n, mm);
        if (!segs.length) continue;
        const paint = inherited(doc, n, 'fill');
        const patternId = /^url\(#([^)]+)\)$/.exec(paint?.trim() ?? '')?.[1];
        const isPicture = !!source && !!patternId && doc.nodes.some((d) => d.tag === 'pattern' && attr(d, 'id') === patternId);
        if (isPicture) {
          // Drawn without its outline (that stays a vector line, below).
          const markup = source
            .slice(n.start, n.end)
            .replace(/ stroke="[^"]*"/, '')
            .replace(/^<(\w+)/, '<$1 stroke="none"');
          raster(n, m, alpha, markup, 0, segs);
        }
        const fill = n.tag === 'line' || n.tag === 'polyline' || isPicture ? null : rgb(paint ?? '#000000', doc);
        const stroke = rgb(inherited(doc, n, 'stroke'), doc);
        const scale = Math.sqrt(Math.abs(mm[0] * mm[3] - mm[1] * mm[2]));
        const cap = { butt: 0, round: 1, square: 2 }[inherited(doc, n, 'stroke-linecap') ?? 'butt'] ?? 0;
        const join = { miter: 0, round: 1, bevel: 2 }[inherited(doc, n, 'stroke-linejoin') ?? 'miter'] ?? 0;
        const fo = parseFloat(inherited(doc, n, 'fill-opacity') ?? '1');
        out.push({
          kind: 'shape',
          segs,
          fill,
          evenodd: inherited(doc, n, 'fill-rule') === 'evenodd',
          stroke,
          width: parseFloat(inherited(doc, n, 'stroke-width') ?? '1') * scale,
          cap,
          join,
          alpha: a * (Number.isFinite(fo) ? fo : 1),
        });
        continue;
      }
      if (n.tag !== 'g' && n.tag !== 'svg' && n.tag !== 'a') continue;
      // A clipping mask: the clip's shapes (in the group's space) limit what the group draws.
      const clipRef = /^url\(#([^)]+)\)$/.exec(attr(n, 'clip-path') ?? '');
      const clip = clipRef && doc.nodes.find((c) => c.tag === 'clipPath' && attr(c, 'id') === clipRef[1]);
      if (clip) {
        const segs = clip.children.flatMap((c) =>
          SHAPE_TAGS.has(doc.nodes[c].tag) ? segsOf(doc.nodes[c], multiply(mm, parseTransform(attr(doc.nodes[c], 'transform')))) : [],
        );
        out.push({ kind: 'clip', segs, evenodd: false });
        walk(n, mm, a);
        out.push({ kind: 'end' });
      } else walk(n, mm, a);
    }
  };
  walk(root, page, 1);
  return { ops: out, w, h };
}

const pathOps = (segs: VSeg[], move: string, line: string, curve: string, close: string) =>
  segs
    .map((s) => {
      const p = (q: Point) => `${fmt(q[0], 3)} ${fmt(q[1], 3)}`;
      if (s.cmd === 'M') return `${p(s.end!)} ${move}`;
      if (s.cmd === 'L') return `${p(s.end!)} ${line}`;
      if (s.cmd === 'C') return `${p(s.c1!)} ${p(s.c2!)} ${p(s.end!)} ${curve}`;
      return close;
    })
    .join('\n');

const col = (c: Rgb) => c.map((v) => fmt(v, 4)).join(' ');

/** A picture drawn to pixels for the PDF: its colours and its see-through mask, each deflated (zlib). */
export type PdfPicture = { w: number; h: number; rgb: Uint8Array; alpha: Uint8Array };
/** Draws one picture op's SVG at its pixel size (in the browser). */
export type PictureRaster = (svg: string, w: number, h: number) => Promise<PdfPicture>;

/** The art as a one-page vector PDF (1 icon pixel = 1 point). Pictures are left out: see toPdfWithPictures. */
export function toPdf(svg: string): Uint8Array {
  const doc = parseSvg(svg);
  if (!doc.root) throw new Error('No SVG');
  const { ops: list, w, h } = ops(doc);
  return buildPdf(list, w, h, []);
}

/** The PDF with its pictures in it, each drawn by `raster`. */
export async function toPdfWithPictures(svg: string, raster: PictureRaster): Promise<Uint8Array> {
  const doc = parseSvg(svg);
  if (!doc.root) throw new Error('No SVG');
  const { ops: list, w, h } = ops(doc, svg);
  const pictures: PdfPicture[] = [];
  for (const o of list) if (o.kind === 'picture') pictures.push(await raster(o.svg, o.px[0], o.px[1]));
  return buildPdf(list, w, h, pictures);
}

function buildPdf(list: Op[], w: number, h: number, pictures: PdfPicture[]): Uint8Array {
  const alphas = [...new Set(list.flatMap((o) => ((o.kind === 'shape' || (o.kind === 'picture' && pictures.length)) && o.alpha < 1 ? [fmt(o.alpha, 3)] : [])))];
  const body: string[] = [];
  let pic = 0;
  for (const o of list) {
    if (o.kind === 'clip') body.push('q', pathOps(o.segs, 'm', 'l', 'c', 'h'), o.evenodd ? 'W* n' : 'W n');
    else if (o.kind === 'end') body.push('Q');
    else if (o.kind === 'picture') {
      if (pic >= pictures.length) continue;
      const [x, y, pw, ph] = o.page;
      body.push('q');
      if (o.alpha < 1) body.push(`/A${alphas.indexOf(fmt(o.alpha, 3))} gs`);
      body.push(`${fmt(pw, 3)} 0 0 ${fmt(ph, 3)} ${fmt(x, 3)} ${fmt(y, 3)} cm /Im${pic} Do`, 'Q');
      pic++;
    } else {
      if (!o.fill && !o.stroke) continue;
      body.push('q');
      if (o.alpha < 1) body.push(`/A${alphas.indexOf(fmt(o.alpha, 3))} gs`);
      if (o.fill) body.push(`${col(o.fill)} rg`);
      if (o.stroke) body.push(`${col(o.stroke)} RG ${fmt(o.width, 3)} w ${o.cap} J ${o.join} j`);
      body.push(pathOps(o.segs, 'm', 'l', 'c', 'h'));
      body.push(o.fill && o.stroke ? (o.evenodd ? 'B*' : 'B') : o.fill ? (o.evenodd ? 'f*' : 'f') : 'S', 'Q');
    }
  }
  const content = body.join('\n');
  // Pictures: each an image (object 6 + 2i) with its see-through mask (object 7 + 2i).
  const xobjects = pictures.map((_, i) => `/Im${i} ${6 + 2 * i} 0 R`).join(' ');
  const objects: (string | Uint8Array)[][] = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(w, 3)} ${fmt(h, 3)}] /Contents 4 0 R /Resources << /ExtGState << ${alphas.map((a, i) => `/A${i} << /ca ${a} /CA ${a} >>`).join(' ')} >>${xobjects ? ` /XObject << ${xobjects} >>` : ''} >> >>`,
    ],
    [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
    ['<< /Producer (Motvin Vector Studio) >>'],
  ];
  pictures.forEach((p, i) => {
    objects.push([
      `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask ${7 + 2 * i} 0 R /Length ${p.rgb.length} >>\nstream\n`,
      p.rgb,
      '\nendstream',
    ]);
    objects.push([
      `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${p.alpha.length} >>\nstream\n`,
      p.alpha,
      '\nendstream',
    ]);
  });
  // Written as bytes: the text parts are plain ASCII, the pictures binary.
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  let size = 0;
  const put = (x: string | Uint8Array) => {
    const b = typeof x === 'string' ? enc.encode(x) : x;
    parts.push(b);
    size += b.length;
  };
  put('%PDF-1.4\n');
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(size);
    put(`${i + 1} 0 obj\n`);
    o.forEach(put);
    put('\nendobj\n');
  });
  const xref = size;
  put(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let at = 0;
  for (const b of parts) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}

/** A picture for EPS: its pixels on white, raw RGB. */
export type EpsPicture = { w: number; h: number; rgb: Uint8Array };

/** The art as vector EPS (PostScript 3), for older print workflows. Opacity is not part of EPS. */
export function toEps(svg: string): string {
  const doc = parseSvg(svg);
  if (!doc.root) throw new Error('No SVG');
  const { ops: list, w, h } = ops(doc);
  return buildEps(list, w, h, []);
}

/**
 * EPS with its pictures, each clipped to its shape's outline and drawn on white (EPS has no see-through pixels).
 * Masks and effects stay out of EPS: they need the PDF, PNG or SVG.
 */
export async function toEpsWithPictures(svg: string, raster: (svg: string, w: number, h: number) => Promise<EpsPicture>): Promise<string> {
  const doc = parseSvg(svg);
  if (!doc.root) throw new Error('No SVG');
  const { ops: list, w, h } = ops(doc, svg);
  const pictures: (EpsPicture | null)[] = [];
  for (const o of list) {
    if (o.kind !== 'picture') continue;
    if (!o.clip) {
      pictures.push(null);
      continue;
    }
    // Smaller than the PDF's: EPS writes pixels as text.
    const k = Math.min(1, 640 / Math.max(o.px[0], o.px[1]));
    pictures.push(await raster(o.svg, Math.max(1, Math.round(o.px[0] * k)), Math.max(1, Math.round(o.px[1] * k))));
  }
  return buildEps(list, w, h, pictures);
}

/**
 * Bytes as ASCII85 (PostScript level 2), in lines of 75, ending with the ~> mark: a quarter bigger than the bytes,
 * where hex is twice as big.
 */
export function ascii85Lines(bytes: Uint8Array): string[] {
  let out = '';
  for (let i = 0; i < bytes.length; i += 4) {
    const n = Math.min(4, bytes.length - i);
    let v = 0;
    for (let k = 0; k < 4; k++) v = v * 256 + (k < n ? bytes[i + k] : 0);
    if (n === 4 && v === 0) {
      out += 'z';
      continue;
    }
    const c = [0, 0, 0, 0, 0];
    for (let k = 4; k >= 0; k--) {
      c[k] = v % 85;
      v = Math.floor(v / 85);
    }
    out += String.fromCharCode(...c.slice(0, n + 1).map((d) => d + 33));
  }
  const lines: string[] = [];
  for (let i = 0; i < out.length; i += 75) lines.push(out.slice(i, i + 75));
  lines.push('~>');
  return lines;
}

function buildEps(list: Op[], w: number, h: number, pictures: (EpsPicture | null)[]): string {
  const body: string[] = [];
  let pic = 0;
  for (const o of list) {
    if (o.kind === 'picture') {
      const p = pictures[pic++];
      if (!p || !o.clip) continue;
      const [x, y, pw, ph] = o.page;
      body.push(
        'gsave newpath',
        pathOps(o.clip, 'moveto', 'lineto', 'curveto', 'closepath'),
        'clip newpath',
        `${fmt(x, 3)} ${fmt(y, 3)} translate ${fmt(pw, 3)} ${fmt(ph, 3)} scale`,
        `${p.w} ${p.h} 8 [${p.w} 0 0 -${p.h} 0 ${p.h}] currentfile /ASCII85Decode filter false 3 colorimage`,
        ...ascii85Lines(p.rgb),
        'grestore',
      );
      continue;
    }
    if (o.kind === 'clip')
      body.push('gsave newpath', pathOps(o.segs, 'moveto', 'lineto', 'curveto', 'closepath'), o.evenodd ? 'eoclip newpath' : 'clip newpath');
    else if (o.kind === 'end') body.push('grestore');
    else {
      if (!o.fill && !o.stroke) continue;
      const path = pathOps(o.segs, 'moveto', 'lineto', 'curveto', 'closepath');
      if (o.fill) body.push('newpath', path, `${col(o.fill)} setrgbcolor`, o.evenodd ? 'eofill' : 'fill');
      if (o.stroke) body.push('newpath', path, `${col(o.stroke)} setrgbcolor ${fmt(o.width, 3)} setlinewidth ${o.cap} setlinecap ${o.join} setlinejoin stroke`);
    }
  }
  return [
    '%!PS-Adobe-3.0 EPSF-3.0',
    `%%BoundingBox: 0 0 ${Math.ceil(w)} ${Math.ceil(h)}`,
    `%%HiResBoundingBox: 0 0 ${fmt(w, 3)} ${fmt(h, 3)}`,
    '%%Creator: Motvin Vector Studio',
    '%%EndComments',
    'gsave',
    ...body,
    'grestore',
    'showpage',
    '%%EOF',
    '',
  ].join('\n');
}
