import { strokeReach } from './strokeSide';
import { selectionBounds, shapesWithin } from './edit';
import { drawsAsPath, shapeBounds, shapeToPathData } from './shapes';
import type { Piece } from './strokeSide';
import { attr, frameFillOf, SHAPE_TAGS, viewBoxOf, type SvgDoc, type SvgNode } from './svgDoc';
import { multiply, parseTransform, type Matrix } from './transform';

/**
 * Blurs, like Figma's: one strength all over (Uniform), or growing from one side to the other (Progressive), on the
 * layer itself or on what's behind it (Background blur).
 *
 * SVG has neither a blur that changes nor one of the background. A progressive blur is a few blurs, each a
 * little softer than the last, faded one into the next along the way. A background blur is worked out while drawing: what's under the layer, drawn again
 * blurred, and cut to the layer's shape. Nothing extra is kept in the file, and every export carries it.
 */
export type BlurDir = 'down' | 'up' | 'right' | 'left';
export const BLUR_DIRS: BlurDir[] = ['down', 'up', 'right', 'left'];
export type Bounds = [number, number, number, number];
/**
 * `line`: where a progressive blur runs, at any angle, as shares of the layer's box (x1, y1, x2, y2), like the two
 * points Figma draws on the canvas; without it, all the way across in `dir`.
 */
export type BlurLine = [number, number, number, number];
export type BlurLook = { r: number; to?: number; dir?: BlurDir; line?: BlurLine; glass?: GlassLook };
/** Figma's Glass: light from an angle (0 from above, clockwise), its strength, and how the glass bends what's behind it. */
export type GlassLook = { angle: number; light: number; refraction: number; depth: number; dispersion: number };

export const DIR_LINE: Record<BlurDir, BlurLine> = { down: [0.5, 0, 0.5, 1], up: [0.5, 1, 0.5, 0], right: [0, 0.5, 1, 0.5], left: [1, 0.5, 0, 0.5] };
export const lineOf = (look: { dir?: BlurDir; line?: BlurLine }): BlurLine => look.line ?? DIR_LINE[look.dir ?? 'down'];
/** The way a blur's line points, in degrees (0 down the layer, clockwise on screen: 90 to the left), on a box this big. */
export function lineAngle(l: BlurLine, w: number, h: number): number {
  const a = (Math.atan2(-(l[2] - l[0]) * w, (l[3] - l[1]) * h) * 180) / Math.PI;
  return Math.round(((a % 360) + 360) % 360);
}
/** A line right across a box at an angle. */
export function lineAt(angle: number, w: number, h: number): BlurLine {
  const r = (angle * Math.PI) / 180;
  const [dx, dy] = [-Math.sin(r), Math.cos(r)];
  const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
  const n = (v: number) => Math.round(v * 1000) / 1000;
  return [n(0.5 - (dx * half) / (w || 1)), n(0.5 - (dy * half) / (h || 1)), n(0.5 + (dx * half) / (w || 1)), n(0.5 + (dy * half) / (h || 1))];
}

const n3 = (v: number) => String(Math.round(v * 1e3) / 1e3 || 0);
const LEVELS = 14;

/** The filter steps of a progressive blur of `input`, over a box, as `result`. */
export function progressiveBlur(look: BlurLook, box: Bounds, input: string, result: string): Piece[] {
  const [from, to] = [look.r, look.to ?? look.r];
  if (look.line) return slantedBlur(look, look.line, box, input, result);
  const dir = look.dir ?? 'down';
  const flat = dir === 'left' || dir === 'right';
  const back = dir === 'up' || dir === 'left';
  const [lo, hi] = flat ? [box[0], box[2]] : [box[1], box[3]];
  const far = Math.max(from, to) * 3 + Math.max(box[2] - box[0], box[3] - box[1]);
  const span = Math.max(1e-6, hi - lo);
  // From the top or left on, whichever way it grows. Closer together where it's sharp: that's where a step would show.
  const [start, end] = back ? [to, from] : [from, to];
  const levels = Array.from({ length: LEVELS }, (_, i) => {
    const v = i / (LEVELS - 1);
    const t = start <= end ? v ** 1.6 : 1 - (1 - v) ** 1.6;
    return { at: lo + t * span, r: start + (end - start) * t };
  });
  /** The box from `a` to `b` along the way, all the way across. */
  const area = (a: number, b: number): [string, string][] =>
    flat
      ? [
          ['x', n3(a)],
          ['y', n3(box[1] - far)],
          ['width', n3(b - a)],
          ['height', n3(box[3] - box[1] + 2 * far)],
        ]
      : [
          ['x', n3(box[0] - far)],
          ['y', n3(a)],
          ['width', n3(box[2] - box[0] + 2 * far)],
          ['height', n3(b - a)],
        ];
  const one = (tag: string, attrs: [string, string][]): Piece => ({ tag, attrs, kids: [] });
  const out: Piece[] = [];
  const id = (k: string, i: number) => `${result}${k}${i}`;
  let last = '';
  levels.forEach(({ at, r }, i) => {
    const step = i ? at - levels[i - 1].at : 0;
    const after = i < LEVELS - 1 ? levels[i + 1].at - at : 0;
    // Each is worked out only where it shows, and a little past that.
    const mine = area(i ? at - 2.5 * step - r : lo - far, i < LEVELS - 1 ? at + 2.5 * after + r : hi + far);
    out.push(
      r < 0.01
        ? one('feOffset', [['in', input], ['dx', '0'], ['dy', '0'], ...mine, ['result', id('b', i)]])
        : one('feGaussianBlur', [['in', input], ['stdDeviation', n3(r)], ...mine, ['result', id('b', i)]]),
    );
    if (!i) {
      last = id('b', i);
      return;
    }
    const soft = n3(step * 0.6);
    const next = i === LEVELS - 1 ? result : id('m', i);
    out.push(
      one('feFlood', [['flood-color', '#fff'], ...area(at - step / 2, hi + far), ['result', id('f', i)]]),
      one('feGaussianBlur', [
        ['in', id('f', i)],
        ['stdDeviation', flat ? `${soft} 0` : `0 ${soft}`],
        ['result', id('g', i)],
      ]),
      one('feComposite', [
        ['in', last],
        ['in2', id('g', i)],
        ['operator', 'out'],
        ['result', id('o', i)],
      ]),
      one('feComposite', [
        ['in', id('b', i)],
        ['in2', id('g', i)],
        ['operator', 'in'],
        ['result', id('n', i)],
      ]),
      one('feComposite', [
        ['in', id('o', i)],
        ['in2', id('n', i)],
        ['operator', 'arithmetic'],
        ['k1', '0'],
        ['k2', '1'],
        ['k3', '1'],
        ['k4', '0'],
        ['result', next],
      ]),
    );
    last = next;
  });
  return out;
}

/** A see-through ramp from one point to another over an area, as a picture: how far along a slanted blur each spot is. */
function rampHref(area: Bounds, a: [number, number], b: [number, number]): string {
  const [w, h] = [area[2] - area[0], area[3] - area[1]].map(n3);
  const [x1, y1, x2, y2] = [a[0] - area[0], a[1] - area[1], b[0] - area[0], b[1] - area[1]].map(n3);
  return (
    `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'%3E` +
    `%3ClinearGradient id='g' gradientUnits='userSpaceOnUse' x1='${x1}' y1='${y1}' x2='${x2}' y2='${y2}'%3E%3Cstop stop-opacity='0'/%3E%3Cstop offset='1'/%3E%3C/linearGradient%3E` +
    `%3Crect width='${w}' height='${h}' fill='url(%23g)'/%3E%3C/svg%3E`
  );
}

/** A progressive blur along any line: each softness faded into the next by where it is on the ramp. */
function slantedBlur(look: BlurLook, line: BlurLine, box: Bounds, input: string, result: string): Piece[] {
  const [from, to] = [look.r, look.to ?? look.r];
  const [w, h] = [box[2] - box[0], box[3] - box[1]];
  const room = Math.max(from, to) * 3 + 1;
  const area: Bounds = [box[0] - room, box[1] - room, box[2] + room, box[3] + room];
  const at = (i: 0 | 2): [number, number] => [box[0] + line[i] * w, box[1] + line[i + 1] * h];
  const [a, b] = [at(0), at(2)];
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) b[1] += 1e-3;
  const one = (tag: string, attrs: [string, string][], kids: Piece[] = []): Piece => ({ tag, attrs, kids });
  const id = (k: string, i: number | string) => `${result}${k}${i}`;
  const out: Piece[] = [
    one('feImage', [
      ['href', rampHref(area, a, b)],
      ['x', n3(area[0])],
      ['y', n3(area[1])],
      ['width', n3(area[2] - area[0])],
      ['height', n3(area[3] - area[1])],
      ['preserveAspectRatio', 'none'],
      ['result', id('w', 'r')],
    ]),
  ];
  const levels = Array.from({ length: LEVELS }, (_, i) => {
    const v = i / (LEVELS - 1);
    return from <= to ? v ** 1.6 : 1 - (1 - v) ** 1.6;
  });
  let last = '';
  levels.forEach((t, i) => {
    const r = from + (to - from) * t;
    out.push(
      r < 0.01
        ? one('feOffset', [
            ['in', input],
            ['dx', '0'],
            ['dy', '0'],
            ['result', id('b', i)],
          ])
        : one('feGaussianBlur', [
            ['in', input],
            ['stdDeviation', n3(r)],
            ['result', id('b', i)],
          ]),
    );
    if (!i) {
      last = id('b', 0);
      return;
    }
    // This softness comes in between the last one's place on the way and its own.
    const step = t - levels[i - 1];
    const slope = 1 / Math.max(1e-3, step);
    out.push(
      one(
        'feComponentTransfer',
        [
          ['in', id('w', 'r')],
          ['result', id('g', i)],
        ],
        [
          one('feFuncA', [
            ['type', 'linear'],
            ['slope', n3(slope)],
            ['intercept', n3(-levels[i - 1] * slope)],
          ]),
        ],
      ),
      one('feComposite', [
        ['in', last],
        ['in2', id('g', i)],
        ['operator', 'out'],
        ['result', id('o', i)],
      ]),
      one('feComposite', [
        ['in', id('b', i)],
        ['in2', id('g', i)],
        ['operator', 'in'],
        ['result', id('n', i)],
      ]),
      one('feComposite', [
        ['in', id('o', i)],
        ['in2', id('n', i)],
        ['operator', 'arithmetic'],
        ['k1', '0'],
        ['k2', '1'],
        ['k3', '1'],
        ['k4', '0'],
        ['result', i === LEVELS - 1 ? result : id('m', i)],
      ]),
    );
    last = id('m', i);
  });
  return out;
}

export const pieceText = (p: Piece): string =>
  `<${p.tag}${p.attrs.map(([k, v]) => ` ${k}="${v}"`).join('')}${p.kids.length ? `>${p.kids.map(pieceText).join('')}</${p.tag}>` : '/>'}`;

const inverse = (m: Matrix): Matrix | null => {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-12) return null;
  const [a, b, c, d] = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det];
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
};
const place = (doc: SvgDoc, n: SvgNode): Matrix => {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  for (let p: SvgNode | null = n; p && p.parent !== null; p = doc.nodes[p.parent]) m = multiply(parseTransform(attr(p, 'transform')), m);
  return m;
};
const matrix = (m: Matrix) => `matrix(${m.map((v) => String(Math.round(v * 1e5) / 1e5 || 0)).join(' ')})`;

/** The box a layer's own filter works in: its shapes, in its own units. */
export function filterBox(doc: SvgDoc, n: SvgNode): Bounds | null {
  if (SHAPE_TAGS.has(n.tag)) return shapeBounds(n);
  const b = selectionBounds(doc, shapesWithin(doc, n));
  const back = b && inverse(place(doc, n));
  if (!b || !back) return b;
  const pts = [
    [b[0], b[1]],
    [b[2], b[1]],
    [b[0], b[3]],
    [b[2], b[3]],
  ].map(([x, y]) => [back[0] * x + back[2] * y + back[4], back[1] * x + back[3] * y + back[5]]);
  const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** How far a drawn SVG's effects (blurs, shadows, brush strokes) reach past its box, in its own units. */
export function effectReach(drawn: string, brush = false): number {
  // (A background blur, or the one inside a mesh fill, stays inside its shape.)
  const svg = drawn.replace(/<filter\b[^>]*\bid="[^"]*-f"[\s\S]*?<\/filter>/g, '');
  if (!brush && !svg.includes('<fe')) return 0;
  const most = (name: string) => {
    let m = 0;
    for (const x of svg.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))) m = Math.max(m, Math.abs(parseFloat(x[1])) || 0);
    return m;
  };
  return Math.ceil(3 * most('stdDeviation') + Math.max(most('dx'), most('dy')) + most('radius') + (brush ? 2 * most('stroke-width') : 0));
}

/**
 * Where a layer's effects may draw: half its size past every side, more for a big blur or shadow on a small layer (it
 * was cut off there), and in plain units round a flat line (a share of no height is nothing at all).
 */
export function filterArea(doc: SvgDoc, n: SvgNode, chain: string): string {
  const usual = 'x="-50%" y="-50%" width="200%" height="200%"';
  const box = filterBox(doc, n);
  if (!box) return usual;
  const reach = effectReach(chain) + Math.max(0, ...shapesWithin(doc, n).map((id) => strokeReach(doc, doc.nodes[id])));
  const [w, h] = [box[2] - box[0], box[3] - box[1]];
  if (w < 1e-3 || h < 1e-3)
    return `filterUnits="userSpaceOnUse" x="${n3(box[0] - reach)}" y="${n3(box[1] - reach)}" width="${n3(w + 2 * reach)}" height="${n3(h + 2 * reach)}"`;
  const [px, py] = [w, h].map((side) => Math.max(50, Math.ceil((reach / side) * 100)));
  return px === 50 && py === 50 ? usual : `x="-${px}%" y="-${py}%" width="${100 + 2 * px}%" height="${100 + 2 * py}%"`;
}

/** How a layer's background blur is drawn, or null when it has none (or nothing is behind it). */
export type Backdrop = {
  /** The clip (the layer's shape) and the blur, as elements to draw first. */
  defs: Piece[];
  clip: string;
  filter: string;
  /** Takes what's drawn inside back to the drawing's own units. */
  transform: string;
  /** What's round the drawing on the canvas, under everything (only on the canvas: an export is the drawing alone). */
  canvas: Piece[];
  /** Glass: its rim, where what's behind shows bent: once, or once for each colour (drawn over each other). */
  rim: { mask: string; copies: { transform: string; filter: string; blend: boolean }[] } | null;
  /** Glass: its light, drawn over the layer. */
  over: Piece[];
  /** The artboard's own fill, under everything. */
  back: Piece | null;
  /** What's under the layer, from the bottom: some of a node's children, placed by `transform`. */
  under: { node: SvgNode; ids: Set<number>; transform: string }[];
};

/** `look`: the layer's background blur, read from its effects. */
export function backdropOf(doc: SvgDoc, n: SvgNode, look: BlurLook): Backdrop | null {
  if (!doc.root || n.parent === null) return null;
  const chain: SvgNode[] = [];
  for (let p: number | null = n.id; p !== null; p = doc.nodes[p].parent) chain.unshift(doc.nodes[p]);
  const under: Backdrop['under'] = [];
  for (let i = 0; i < chain.length - 1; i++) {
    const [parent, child] = [chain[i], chain[i + 1]];
    const ids = new Set(
      parent.children
        .slice(0, parent.children.indexOf(child.id))
        .filter((id) => (SHAPE_TAGS.has(doc.nodes[id].tag) && attr(doc.nodes[id], 'data-mvs-shape') !== 'slice') || doc.nodes[id].tag === 'g'),
    );
    if (ids.size) under.push({ node: parent, ids, transform: matrix(place(doc, parent)) });
  }
  const fill = frameFillOf(doc);
  const canvas = doc.behind ?? [];
  if (!under.length && !fill && !canvas.length && !look.glass) return null;
  const shapes = SHAPE_TAGS.has(n.tag) ? [n.id] : shapesWithin(doc, n);
  const box = selectionBounds(doc, shapes);
  const outer = place(doc, doc.nodes[n.parent]);
  const back = inverse(outer);
  if (!box || !back) return null;
  const max = Math.max(look.r, look.to ?? 0);
  const pad = max * 3 + 1e-3;
  const id = `mvs-bd-${n.id}-${[...box, look.r, look.to ?? '', look.dir ?? '', ...(look.line ?? []), ...(look.glass ? Object.values(look.glass) : [])]
    .map((v) => (typeof v === 'number' ? n3(v) : v))
    .join('-')
    .replace(/[^\w-]/g, '_')}`.slice(0, 58);
  const kids: Piece[] = [];
  for (const sid of shapes) {
    const s = doc.nodes[sid];
    if (attr(s, 'visibility') === 'hidden' || attr(s, 'display') === 'none') continue;
    const d = shapeToPathData(s);
    if (!d) continue;
    // A clip's shapes can't sit in groups: each carries its whole place.
    const m = multiply(back, place(doc, s));
    // (A turned picture's path already has its angle in its points.)
    const own = drawsAsPath(s) || s.tag !== 'image' ? m : multiply(back, place(doc, doc.nodes[s.parent!]));
    const rule = attr(s, 'fill-rule');
    kids.push({ tag: 'path', attrs: [['d', d], ['transform', matrix(own)], ...(rule ? ([['clip-rule', rule]] as [string, string][]) : [])], kids: [] });
  }
  if (!kids.length) return null;
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const glass = look.glass ? glassOf(look.glass, id, kids, box, look.r, matrix(back)) : null;
  return {
    canvas,
    rim: glass?.rim ?? null,
    over: glass?.over ?? [],
    defs: [
      ...(glass?.defs ?? []),
      { tag: 'clipPath', attrs: [['id', `${id}-c`]], kids },
      {
        tag: 'filter',
        attrs: [
          ['id', `${id}-f`],
          ['filterUnits', 'userSpaceOnUse'],
          ['x', n3(box[0] - pad)],
          ['y', n3(box[1] - pad)],
          ['width', n3(box[2] - box[0] + 2 * pad)],
          ['height', n3(box[3] - box[1] + 2 * pad)],
          ['color-interpolation-filters', 'sRGB'],
        ],
        kids: [
          ...(look.to === undefined
            ? [{ tag: 'feGaussianBlur', attrs: [['stdDeviation', n3(look.r)]] as [string, string][], kids: [] }]
            : progressiveBlur(look, box, 'SourceGraphic', 'p')),
          // Blurring thins what's near the edge of the drawing: made solid again, so the sharp original stays covered.
          {
            tag: 'feComponentTransfer',
            attrs: [],
            kids: [
              {
                tag: 'feFuncA',
                attrs: [
                  ['type', 'linear'],
                  ['slope', '2'],
                ],
                kids: [],
              },
            ],
          },
        ],
      },
    ],
    clip: `url(#${id}-c)`,
    filter: `url(#${id}-f)`,
    transform: matrix(back),
    back: fill
      ? {
          tag: 'rect',
          attrs: [
            ['x', n3(vx)],
            ['y', n3(vy)],
            ['width', n3(vw)],
            ['height', n3(vh)],
            ['fill', fill],
            ['stroke', 'none'],
          ],
          kids: [],
        }
      : null,
    under,
  };
}

/**
 * Glass, like Figma's: the rim shows what's behind squeezed towards the middle (Refraction), as wide as the glass is
 * deep (Depth), split into its colours (Dispersion), with light along the edge that faces it and a little opposite.
 */
function glassOf(g: GlassLook, id: string, kids: Piece[], box: Bounds, blur: number, back: string) {
  const [w, h] = [box[2] - box[0], box[3] - box[1]];
  const [cx, cy] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const deep = (Math.min(w, h) / 2) * Math.max(0.02, (g.depth / 100) * 0.8);
  const paint = (list: Piece[], more: [string, string][]): Piece[] =>
    list.map((k) => ({ ...k, attrs: [...k.attrs.map(([a, v]): [string, string] => [a === 'clip-rule' ? 'fill-rule' : a, v]), ...more] }));
  const area = (room: number): [string, string][] => [
    ['x', n3(box[0] - room)],
    ['y', n3(box[1] - room)],
    ['width', n3(w + 2 * room)],
    ['height', n3(h + 2 * room)],
  ];
  const one = (tag: string, attrs: [string, string][], inner: Piece[] = []): Piece => ({ tag, attrs, kids: inner });
  const defs: Piece[] = [
    one(
      'filter',
      [['id', `${id}-e-f`], ['filterUnits', 'userSpaceOnUse'], ...area(deep), ['color-interpolation-filters', 'sRGB']],
      [
        one('feMorphology', [
          ['operator', 'erode'],
          ['radius', n3(deep * 0.35)],
        ]),
        one('feGaussianBlur', [['stdDeviation', n3(deep * 0.3)]]),
      ],
    ),
    one(
      'mask',
      [['id', `${id}-m`], ['maskUnits', 'userSpaceOnUse'], ...area(1)],
      [
        ...paint(kids, [
          ['fill', '#fff'],
          ['stroke', 'none'],
        ]),
        one(
          'g',
          [['filter', `url(#${id}-e-f)`]],
          paint(kids, [
            ['fill', '#000'],
            ['stroke', 'none'],
          ]),
        ),
      ],
    ),
  ];
  const bend = (g.refraction / 100) * 0.45;
  const split = (g.dispersion / 100) * 0.06;
  const scaled = (k: number) => `translate(${n3(cx * (1 - k))} ${n3(cy * (1 - k))}) scale(${n3(k)}) ${back}`;
  const colour = (i: number): Piece =>
    one(
      'filter',
      [['id', `${id}-${i}-f`], ['filterUnits', 'userSpaceOnUse'], ...area(Math.max(w, h) + blur * 3), ['color-interpolation-filters', 'sRGB']],
      [
        ...(blur > 0.01 ? [one('feGaussianBlur', [['stdDeviation', n3(blur * 0.6)]])] : []),
        one('feColorMatrix', [
          ['type', 'matrix'],
          ['values', [0, 1, 2].map((r) => (i > 2 || r === i ? [0, 1, 2].map((c) => (c === r ? 1 : 0)).join(' ') : '0 0 0') + ' 0 0').join(' ') + ' 0 0 0 1 0'],
        ]),
      ],
    );
  let rim: Backdrop['rim'] = null;
  if (bend > 0 || split > 0) {
    const parts = split > 0 ? [0, 1, 2] : [3];
    defs.push(...parts.map(colour));
    rim = {
      mask: `url(#${id}-m)`,
      copies: parts.map((i) => ({
        transform: scaled(1 / (1 - Math.min(0.6, bend + (i < 3 ? (i - 1) * split : 0)) * 0.6)),
        filter: `url(#${id}-${i}-f)`,
        blend: i === 1 || i === 2,
      })),
    };
  }
  const over: Piece[] = [];
  if (g.light > 0) {
    const r = (g.angle * Math.PI) / 180;
    const [dx, dy] = [Math.sin(r), -Math.cos(r)];
    const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
    const s = g.light / 100;
    defs.push(
      one(
        'linearGradient',
        [
          ['id', `${id}-l`],
          ['gradientUnits', 'userSpaceOnUse'],
          ['x1', n3(cx + dx * half)],
          ['y1', n3(cy + dy * half)],
          ['x2', n3(cx - dx * half)],
          ['y2', n3(cy - dy * half)],
        ],
        [
          [0, s],
          [0.35, s * 0.25],
          [0.65, s * 0.1],
          [1, s * 0.7],
        ].map(([o, a]) =>
          one('stop', [
            ['offset', n3(o)],
            ['stop-color', '#fff'],
            ['stop-opacity', n3(a)],
          ]),
        ),
      ),
      one(
        'filter',
        [['id', `${id}-g-f`], ['filterUnits', 'userSpaceOnUse'], ...area(deep), ['color-interpolation-filters', 'sRGB']],
        [one('feGaussianBlur', [['stdDeviation', n3(deep * 0.18)]])],
      ),
    );
    // (The paths sit in the clip's own places; a line on each, half of it outside and cut away.)
    const line = (width: number): Piece[] =>
      paint(kids, [
        ['fill', 'none'],
        ['stroke', `url(#${id}-l)`],
        ['stroke-width', n3(width)],
        ['stroke-dasharray', 'none'],
        ['stroke-opacity', '1'],
      ]);
    over.push(
      one(
        'g',
        [['clip-path', `url(#${id}-c)`]],
        [
          one(
            'g',
            [
              ['filter', `url(#${id}-g-f)`],
              ['opacity', '0.6'],
            ],
            line(deep * 0.45),
          ),
          ...line(Math.max(deep * 0.09, Math.min(w, h) * 0.012)),
        ],
      ),
    );
  }
  return { defs, rim, over };
}
