import { CORNERS_ATTR, RADIUS_ATTR } from './shapes';
import { fmt, type Point } from './pathData';
import { applyEdits, attr, inherited, parseSvg, setAttrEdit, SHAPE_TAGS, type SvgDoc, type SvgNode, type TextEdit } from './svgDoc';
import { transformPathData } from './transform';
import { LIVE_ATTR, parseLive, setLiveAt, type LiveEffect } from './warp';
import { scaleMore, scaleRuns } from './text';

/**
 * Figma's Scale tool (K): after the selection's box is resized by `k` (the same both ways), everything that makes up
 * its look grows with it: stroke widths and dashes, corner radii, text size and box, and effects (shadow offsets,
 * blur, glow, outline, extrude). `from` is where the box's top-left was, `to` where it is now, so text boxes and type
 * paths move with the drawing.
 */
export function scaleLooks(source: string, ids: number[], k: number, from: Point, to: Point): string {
  if (!(k > 0) || Math.abs(k - 1) < 1e-9) return source;
  const doc = parseSvg(source);
  const map = (p: Point): Point => [to[0] + (p[0] - from[0]) * k, to[1] + (p[1] - from[1]) * k];
  const nodes = layersAndInside(doc, ids);
  const edits: TextEdit[] = [];
  const n3 = (v: number) => fmt(v, 3);
  for (const n of nodes) {
    const set = (name: string, value: string) => edits.push(setAttrEdit(n, name, value));
    // Strokes: its own width, or the one it gets from above (written on it, so the parent's stays as it is).
    if (SHAPE_TAGS.has(n.tag)) {
      const stroke = inherited(doc, n, 'stroke');
      if (stroke && stroke !== 'none') {
        const sw = parseFloat(attr(n, 'stroke-width') ?? inherited(doc, n, 'stroke-width') ?? '1');
        if (Number.isFinite(sw)) set('stroke-width', n3(sw * k));
        const dash = attr(n, 'stroke-dasharray');
        if (dash && dash !== 'none')
          set(
            'stroke-dasharray',
            dash
              .split(/[\s,]+/)
              .filter(Boolean)
              .map((v) => n3(Number(v) * k))
              .join(' '),
          );
      }
    } else if (attr(n, 'stroke-width') !== undefined) {
      const sw = parseFloat(attr(n, 'stroke-width')!);
      if (Number.isFinite(sw)) set('stroke-width', n3(sw * k));
    }
    // Corners (the shape's rx already scales with its size).
    const corners = attr(n, CORNERS_ATTR);
    if (corners)
      set(
        CORNERS_ATTR,
        corners
          .trim()
          .split(/\s+/)
          .map((v) => n3(Number(v) * k))
          .join(' '),
      );
    const radius = Number(attr(n, RADIUS_ATTR));
    if (attr(n, RADIUS_ATTR) !== undefined && Number.isFinite(radius)) set(RADIUS_ATTR, n3(radius * k));
    // Text: its size and box grow too, so editing it again keeps the new size.
    if (attr(n, 'data-mvs-text') !== undefined) {
      const size = Number(attr(n, 'data-mvs-size'));
      if (Number.isFinite(size)) set('data-mvs-size', fmt(size * k, 2));
      const runs = attr(n, 'data-mvs-runs');
      if (runs) set('data-mvs-runs', scaleRuns(runs, k));
      const more = attr(n, 'data-mvs-more');
      if (more) set('data-mvs-more', scaleMore(more, k));
      for (const name of ['data-mvs-wrap', 'data-mvs-boxh', 'data-mvs-para']) {
        const v = Number(attr(n, name));
        if (attr(n, name) !== undefined && Number.isFinite(v)) set(name, fmt(v * k, 2));
      }
      const frame = (attr(n, 'data-mvs-frame') ?? '').split(/\s+/).map(Number);
      if (frame.length >= 3 && frame.every(Number.isFinite)) {
        const [x, y] = map([frame[0], frame[1]]);
        set('data-mvs-frame', [x, y, frame[2] * k, (frame[3] ?? 0) * k].map(n3).join(' '));
      }
      const ink = (attr(n, 'data-mvs-ink') ?? '').split(/\s+/).map(Number);
      if (ink.length === 2 && ink.every(Number.isFinite)) set('data-mvs-ink', map([ink[0], ink[1]]).map(n3).join(' '));
      const onPath = attr(n, 'data-mvs-onpath');
      if (onPath) set('data-mvs-onpath', transformPathData(onPath, [k, 0, 0, k, to[0] - from[0] * k, to[1] - from[1] * k]));
    }
  }
  let out = applyEdits(source, edits);
  // Effects last: each is rebuilt (its filter too) with its distances scaled.
  const owners = layersAndInside(parseSvg(out), ids)
    .filter((n) => attr(n, LIVE_ATTR) !== undefined)
    .map((n) => n.id);
  for (const id of owners) {
    const now = parseSvg(out);
    const owner = now.nodes[id];
    if (!owner) continue;
    const pick = SHAPE_TAGS.has(owner.tag) ? [id] : shapesIn(now, owner);
    parseLive(attr(owner, LIVE_ATTR)).forEach((fx, i) => {
      out = setLiveAt(out, pick, i, scaledEffect(fx, k)).source;
    });
  }
  return out;
}

function scaledEffect(fx: LiveEffect, k: number): LiveEffect {
  switch (fx.kind) {
    case 'shadow':
      return { ...fx, dx: fx.dx * k, dy: fx.dy * k };
    case 'soft':
    case 'inner':
      return { ...fx, dx: fx.dx * k, dy: fx.dy * k, r: fx.r * k, ...(fx.spread !== undefined ? { spread: fx.spread * k } : {}) };
    case 'blur':
    case 'backdrop':
      return { ...fx, r: fx.r * k, ...(fx.to !== undefined ? { to: fx.to * k } : {}) };
    case 'glow':
    case 'glass':
      return { ...fx, r: fx.r * k };
    case 'outline':
      return { ...fx, width: fx.width * k };
    case 'extrude':
      return { ...fx, depth: fx.depth * k };
    case 'texture':
      return { ...fx, size: fx.size * k, radius: fx.radius * k };
    case 'grain':
      return { ...fx, size: (fx.size ?? 1) * k };
    default:
      return fx;
  }
}

/** The picked layers and everything inside them (each once). */
function layersAndInside(doc: SvgDoc, ids: number[]): SvgNode[] {
  const seen = new Set<number>();
  const out: SvgNode[] = [];
  const walk = (n: SvgNode | undefined) => {
    if (!n || seen.has(n.id) || n.tag === 'defs') return;
    seen.add(n.id);
    out.push(n);
    for (const c of n.children) walk(doc.nodes[c]);
  };
  for (const id of ids) walk(doc.nodes[id]);
  return out;
}

function shapesIn(doc: SvgDoc, node: SvgNode): number[] {
  return layersAndInside(doc, [node.id])
    .filter((n) => SHAPE_TAGS.has(n.tag))
    .map((n) => n.id);
}
