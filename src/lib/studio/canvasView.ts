import { selectionBounds, shapesWithin } from './edit';
import { effectReach } from './backdrop';
import { setPlaces, type Rect, type SetPlace } from './setBox';
import { drawSet, turnedBounds } from './setLook';
import { exportSvg, writePiece } from './share';
import type { Piece } from './strokeSide';
import { attr, escapeAttr, parseSvg, viewBoxOf } from './svgDoc';

/** A drawing placed on the canvas, in canvas pixels. */
export type Placed = { id: string; source: string; x: number; y: number; w: number; h: number; free?: boolean };

/** Layers that show what's behind them (a background blur, glass). */
export const seesBehind = (source: string) => /data-mvs-live="(?:[^"]*;)?(?:backdrop|glass):/.test(source);

/** Whether a drawing is only slices: nothing of its own to draw or export. */
export const onlySlices = (source: string) =>
  source.includes('data-mvs-shape="slice"') && !/<(?!svg|defs|\/)[\w]+(?![^>]*data-mvs-shape="slice")[^>]*>/.test(source);

/**
 * Everything drawn under a drawing on the canvas, in that drawing's own units, for its background blurs: the canvas's
 * colour, then each artboard and loose layer below it (`list` from the back) that reaches where it is.
 */
export function behindPieces(at: Placed, list: Placed[], bg: string, href: (source: string) => string): Piece[] {
  const [vx, vy, vw] = viewBoxOf(parseSvg(at.source));
  const u = vw / (at.w || 1);
  const room = 200;
  const near = list.filter((f) => f.x < at.x + at.w + room && f.x + f.w > at.x - room && f.y < at.y + at.h + room && f.y + f.h > at.y - room);
  const n = (v: number) => String(Math.round(v * 1e3) / 1e3);
  const place = (x: number, y: number, w: number, h: number): [string, string][] => [
    ['x', n(vx + (x - at.x) * u)],
    ['y', n(vy + (y - at.y) * u)],
    ['width', n(w * u)],
    ['height', n(h * u)],
  ];
  return [
    { tag: 'rect', attrs: [...place(at.x - at.w - 1000, at.y - at.h - 1000, at.w * 3 + 2000, at.h * 3 + 2000), ['fill', bg], ['stroke', 'none']], kids: [] },
    ...near.map((f): Piece => ({ tag: 'image', attrs: [['href', href(f.source)], ...place(f.x, f.y, f.w, f.h), ['preserveAspectRatio', 'none']], kids: [] })),
  ];
}

/** A drawing's ids made its own, so several can share one file. */
function ownIds(svg: string, k: number | string): string {
  const ids = new Set([...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  if (!ids.size) return svg;
  return svg
    .replace(/(\sid=")([^"]+)"/g, (_m, a: string, id: string) => `${a}s${k}-${id}"`)
    .replace(/url\(#([^)"]+)\)/g, (m, id: string) => (ids.has(id) ? `url(#s${k}-${id})` : m))
    .replace(/(\s(?:xlink:)?href=")#([^"]+)"/g, (m, a: string, id: string) => (ids.has(id) ? `${a}#s${k}-${id}"` : m));
}

/**
 * Part of the canvas as one SVG, for a slice (Figma's exports whatever is inside it): the artboards and loose layers
 * that reach into `box` (canvas pixels), from the back, artboards cut to their edges. `bg` is the canvas's colour, for the
 * background blurs. `sets`: the component sets on it, when they aren't just these drawings'. `hole`: a drawing in one that
 * is drawn somewhere else: its shape is cut out (its shadow stays).
 */
export function canvasSvg(list: Placed[], box: [number, number, number, number], names?: 'keep', bg = 'none', sets?: SetPlace[], hole?: string): string {
  const n = (v: number) => String(Math.round(v * 1e4) / 1e4);
  const [bx, by, bw, bh] = box;
  /** An exported drawing as a group, set in a place of its own. */
  const placed = (svg: string, x: number, y: number, w: number, h: number): string => {
    const open = /^<svg\b([^>]*)>/.exec(svg);
    const inner = open ? svg.slice(open[0].length, svg.lastIndexOf('</svg>')).trim() : '';
    if (!open || !inner) return '';
    const [vx, vy, vw, vh] = viewBoxOf(parseSvg(svg));
    const look = open[1].replace(/\s(?:xmlns|viewBox|width|height|overflow|preserveAspectRatio)="[^"]*"/g, '');
    return `<g transform="translate(${n(x)} ${n(y)}) scale(${n(w / vw)} ${n(h / vh)}) translate(${n(-vx)} ${n(-vy)})"${look}>\n${inner}\n</g>`;
  };
  // What a background blur sees goes in as shapes, in a stand-in picture's place (an export keeps no drawing in one).
  const seen: string[] = [];
  let made = 0;
  const standIn = (source: string) => `data:image/png;base64,mvsunder${seen.push(exportSvg(parseSvg(source))) - 1}x`;
  const drawUnder = (svg: string) =>
    svg.replace(/<image\b[^>]*mvsunder(\d+)x[^>]*\/>/g, (tag, i: string) => {
      const at = (k: string) => Number(new RegExp(`\\s${k}="([^"]*)"`).exec(tag)?.[1] ?? 0);
      return placed(ownIds(seen[+i], `u${++made}`), at('x'), at('y'), at('width'), at('height'));
    });
  // A loose component set with a look of its own: its box and its variants go in as one.
  const looks = (sets ?? setPlaces(list)).filter((s) => !s.home && s.look);
  const setOf = (id: string) => looks.find((s) => s.mains.some((m) => m.frame === id));
  const reaches = (a: number, b: number, c: number, d: number) => a < bx + bw && c > bx && b < by + bh && d > by;
  const drawn = list
    .map((f, i) => ({ f, below: list.slice(0, i) }))
    .filter(({ f }) => {
      const s = f.free ? setOf(f.id) : undefined;
      return reaches(f.x, f.y, f.x + f.w, f.y + f.h) || (!!s && reaches(...turnedBounds(s.page, s.angle)));
    })
    .map(({ f, below }, k) => {
      const plain = parseSvg(f.source);
      // (Over the canvas's colour: a see-through copy would let the sharp drawing under it show.)
      const d = seesBehind(f.source) ? { ...plain, behind: behindPieces(f, below, bg, standIn) as (typeof plain)['behind'] } : plain;
      const drawn = placed(drawUnder(ownIds(exportSvg(d, { names }), k)), f.x, f.y, f.w, f.h);
      if (f.free || !drawn) return { id: f.id, text: drawn };
      const cut = `s${k}-cut`;
      const text = `<clipPath id="${escapeAttr(cut)}"><rect x="${n(f.x)}" y="${n(f.y)}" width="${n(f.w)}" height="${n(f.h)}" /></clipPath>\n<g clip-path="url(#${cut})">\n${drawn}\n</g>`;
      return { id: f.id, text };
    })
    .filter((p) => p.text);
  const parts: string[] = [];
  const done = new Set<SetPlace>();
  for (const p of drawn) {
    const s = setOf(p.id);
    if (!s) parts.push(p.text);
    else if (!done.has(s)) {
      done.add(s);
      parts.push(
        looseSet(
          s,
          drawn.filter((x) => setOf(x.id) === s).map((x) => x.text),
          drawn.find((x) => x.id === hole)?.text,
          box,
        ),
      );
    }
  }
  // (Every variant drawn elsewhere: the box alone.)
  if (sets) for (const s of looks) if (!done.has(s)) parts.unshift(looseSet(s, []));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(n).join(' ')}" width="${n(bw)}" height="${n(bh)}">\n${parts.join('\n')}\n</svg>`;
}

function looseSet(s: SetPlace, inside: string[], hole?: string, box?: readonly number[]): string {
  const w = drawSet(
    s,
    s.page,
    1,
    s.mains.map((m) => m.page),
  );
  const all = [...w.under.map((p) => writePiece(p, 0)), ...inside, ...w.over.map((p) => writePiece(p, 0))].join('\n');
  if (hole && box) {
    const [x, y, width, height] = box;
    const at = `x="${x}" y="${y}" width="${width}" height="${height}"`;
    const own = w.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`);
    const [fade, filter] = [own.find((a) => a.startsWith(' opacity')) ?? '', own.find((a) => a.startsWith(' filter')) ?? ''];
    return `${w.defs.map((p) => writePiece(p, 0)).join('\n')}
<filter id="set-hole-ink" filterUnits="userSpaceOnUse" ${at}><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" /></filter>
<mask id="set-hole" maskUnits="userSpaceOnUse" ${at}><rect ${at} fill="#fff" stroke="none" /><g filter="url(#set-hole-ink)">${hole}</g></mask>
<g${fade} mask="url(#set-hole)">\n<g${filter}>\n${all}\n</g>\n</g>`;
  }
  if (!w.attrs.length) return all;
  return `${w.defs.map((p) => writePiece(p, 0)).join('\n')}\n<g${w.attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('')}>\n${all}\n</g>`;
}

/** The part of the canvas a set takes up, with what its effects and line reach past it. */
export function setArea(s: SetPlace): Rect {
  const all = [turnedBounds(s.page, s.angle), ...s.mains.map((m) => m.page)];
  const u = (s.page[2] - s.page[0]) / (s.rect[2] - s.rect[0]);
  const w = drawSet(s, s.rect, u, []);
  const line = s.look?.stroke ? (Number(s.look.width ?? 1) || 0) / 2 : 0;
  const r = effectReach(w.defs.map((p) => writePiece(p, 0)).join('')) * u + line;
  return [
    Math.min(...all.map((b) => b[0])) - r,
    Math.min(...all.map((b) => b[1])) - r,
    Math.max(...all.map((b) => b[2])) + r,
    Math.max(...all.map((b) => b[3])) + r,
  ];
}

/** The boxes of some of a drawing's layers, as shares of its own box (for outlines over it, whatever size it's shown). */
export function layerBoxes(source: string, ids: number[]): [number, number, number, number][] {
  const d = parseSvg(source);
  const [vx, vy, vw, vh] = viewBoxOf(d);
  return ids.flatMap((id) => {
    const n = d.nodes[id];
    const b = n && selectionBounds(d, n.tag === 'g' ? shapesWithin(d, n) : [id]);
    return b ? [[(b[0] - vx) / vw, (b[1] - vy) / vh, (b[2] - vx) / vw, (b[3] - vy) / vh]] : [];
  });
}

/** The name of a drawing's slice, for its file. */
export const sliceName = (source: string) => {
  const d = parseSvg(source);
  const n = d.shapes[0];
  return (n && attr(n, 'data-name')) || 'Slice';
};
