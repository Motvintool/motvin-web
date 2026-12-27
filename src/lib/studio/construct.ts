import { GUIDE_ATTR } from './share';
import { loadPaper } from './boolean';
import { appendShapes } from './draw';
import type { EditResult } from './edit';
import { fmt } from './pathData';
import { shapeToPathData } from './shapes';
import { parseSvg, viewBoxOf, type SvgDoc, type SvgNode } from './svgDoc';

/**
 * Construction circles for building logos: the smallest circle round the picked shapes, or the biggest circle that
 * fits inside them. The circle is added as an outline above the art, named, so it reads as a construction line and can
 * be hidden or deleted like any layer.
 */

type Pt = [number, number];
export type Circle = { cx: number; cy: number; r: number };

/** The picked shapes, and the shapes inside picked groups. */
function pickedShapes(doc: SvgDoc, ids: number[]): SvgNode[] {
  const set = new Set(ids);
  const within = (n: SvgNode): boolean => {
    for (let p: SvgNode | undefined = n; p; p = p.parent === null || p.parent === undefined || p.parent < 0 ? undefined : doc.nodes[p.parent])
      if (set.has(p.id)) return true;
    return false;
  };
  return doc.shapes.filter(within);
}

/** The smallest circle holding every point (Welzl's method, iterative, on shuffled points). */
export function enclosingCircle(points: Pt[]): Circle | null {
  if (!points.length) return null;
  const pts = points.slice();
  // A fixed shuffle (no Math.random), so the same shapes always give the same circle.
  for (let i = pts.length - 1, s = 7; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }
  const inside = (c: Circle, p: Pt) => Math.hypot(p[0] - c.cx, p[1] - c.cy) <= c.r + 1e-7;
  const two = (a: Pt, b: Pt): Circle => ({ cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, r: Math.hypot(a[0] - b[0], a[1] - b[1]) / 2 });
  const three = (a: Pt, b: Pt, c: Pt): Circle => {
    const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
    if (Math.abs(d) < 1e-12) {
      // In a line: the circle on the two points furthest apart.
      const all = [two(a, b), two(a, c), two(b, c)];
      return all.reduce((m, x) => (x.r > m.r ? x : m));
    }
    const sq = (p: Pt) => p[0] * p[0] + p[1] * p[1];
    const cx = (sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d;
    const cy = (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d;
    return { cx, cy, r: Math.hypot(a[0] - cx, a[1] - cy) };
  };
  let c: Circle = { cx: pts[0][0], cy: pts[0][1], r: 0 };
  for (let i = 1; i < pts.length; i++) {
    if (inside(c, pts[i])) continue;
    c = { cx: pts[i][0], cy: pts[i][1], r: 0 };
    for (let j = 0; j < i; j++) {
      if (inside(c, pts[j])) continue;
      c = two(pts[i], pts[j]);
      for (let k = 0; k < j; k++) if (!inside(c, pts[k])) c = three(pts[i], pts[j], pts[k]);
    }
  }
  return c;
}

/**
 * The biggest circle inside a shape: the inside point furthest from every edge. A coarse search over the shape's box,
 * then finer searches round the best spots. `contains` says whether a point is inside; `edge` how far it is from the
 * outline.
 */
export function inscribedCircle(box: [number, number, number, number], contains: (p: Pt) => boolean, edge: (p: Pt) => number): Circle | null {
  const [x, y, w, h] = box;
  if (!(w > 0 && h > 0)) return null;
  let best: Circle | null = null;
  // Where several spots fit the same circle (a wide box), the one nearest the middle wins.
  const eps = Math.max(w, h) * 1e-4;
  const mid = (c: { cx: number; cy: number }) => Math.hypot(c.cx - (x + w / 2), c.cy - (y + h / 2));
  const tryAt = (p: Pt) => {
    if (!contains(p)) return;
    const r = edge(p);
    const next = { cx: p[0], cy: p[1], r };
    if (!best || r > best.r + eps || (r > best.r - eps && mid(next) < mid(best))) best = next;
  };
  const n = 32;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) tryAt([x + (w * i) / n, y + (h * j) / n]);
  // Narrow in: each pass looks round the best point in a box half the size.
  let span = Math.max(w, h) / n;
  for (let pass = 0; pass < 14 && best; pass++) {
    const c: Circle = best;
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) tryAt([c.cx + (span * i) / 4, c.cy + (span * j) / 4]);
    span /= 2;
  }
  return best;
}

/** A construction circle's markup: an outline only, thin, named so it's clear in Layers. */
function circleMarkup(c: Circle, vw: number, name: string): string {
  const f = (v: number) => fmt(v, 3);
  return `<circle data-name="${name}" ${GUIDE_ATTR}="1" cx="${f(c.cx)}" cy="${f(c.cy)}" r="${f(c.r)}" fill="none" stroke="#ff4d4d" stroke-width="${f(Math.max(vw / 256, 0.05))}"/>`;
}

/** Adds the smallest circle round the picked shapes (`around`) or the biggest circle inside them (`inside`). */
export async function constructionCircle(source: string, ids: number[], mode: 'around' | 'inside'): Promise<EditResult> {
  const doc = parseSvg(source);
  const shapes = pickedShapes(doc, ids);
  const data = shapes.map((n) => shapeToPathData(n)).filter((d): d is string => !!d);
  if (!data.length) return { source, select: ids };
  const paper = await loadPaper();
  const item = new paper.CompoundPath(data.join(' '));
  try {
    let circle: Circle | null = null;
    if (mode === 'around') {
      // Points along every outline, close enough that the circle sits on the curves, not between samples.
      const pts: Pt[] = [];
      for (const child of item.children as paper.Path[]) {
        const step = Math.max(child.length / 400, 0.01);
        for (let o = 0; o <= child.length; o += step) {
          const p = child.getPointAt(Math.min(o, child.length));
          if (p) pts.push([p.x, p.y]);
        }
        for (const s of child.segments) pts.push([s.point.x, s.point.y]);
      }
      circle = enclosingCircle(pts);
    } else {
      // Several shapes count as one: their union is the area the circle must fit in.
      const area = shapes.length > 1 ? item.unite(new paper.Path(), { insert: false }) : item;
      const b = area.bounds;
      circle = inscribedCircle(
        [b.x, b.y, b.width, b.height],
        (p) => area.contains(new paper.Point(p[0], p[1])),
        (p) => {
          const q = new paper.Point(p[0], p[1]);
          const near = area.getNearestPoint(q);
          return near ? near.getDistance(q) : 0;
        },
      );
      if (area !== item) area.remove();
    }
    if (!circle || !(circle.r > 0)) return { source, select: ids };
    const out = appendShapes(source, [circleMarkup(circle, viewBoxOf(doc)[2], mode === 'around' ? 'Circle around' : 'Circle inside')]);
    return { source: out.source, select: out.select };
  } finally {
    item.remove();
  }
}

/**
 * A curvature comb, like Illustrator's: teeth across each picked outline, as long as the curve is tight there, joined
 * at their tips. Even, flowing tips mean smooth curves; jumps show where a curve kinks. Lengths are scaled so the
 * tightest ordinary bend (sharp corners left out) reaches `reach`.
 */
export function curvatureComb(paper: typeof import('paper/dist/paper-core'), data: string[], reach: number): { teeth: string; tips: string } {
  const f = (v: number) => fmt(v, 2);
  const item = new paper.CompoundPath(data.join(' '));
  try {
    const runs: { p: paper.Point; n: paper.Point; k: number }[][] = [];
    for (const child of item.children as paper.Path[]) {
      if (!(child.length > 0)) continue;
      const count = Math.min(240, Math.max(24, Math.round(child.length / 2)));
      const run: { p: paper.Point; n: paper.Point; k: number }[] = [];
      for (let i = 0; i <= count; i++) {
        const o = (child.length * i) / count;
        const p = child.getPointAt(o);
        const n = child.getNormalAt(o);
        const k = child.getCurvatureAt(o);
        if (p && n && Number.isFinite(k)) run.push({ p, n, k });
      }
      runs.push(run);
    }
    const ks = runs
      .flat()
      .map((t) => Math.abs(t.k))
      .filter((k) => k > 1e-9)
      .sort((a, b) => a - b);
    if (!ks.length) return { teeth: '', tips: '' };
    // The 90th percentile, so one sharp corner doesn't shrink every other tooth to nothing.
    const top = ks[Math.min(ks.length - 1, Math.floor(ks.length * 0.9))];
    const s = reach / top;
    let teeth = '';
    let tips = '';
    for (const run of runs) {
      run.forEach((t, i) => {
        const len = Math.max(-reach * 1.5, Math.min(reach * 1.5, t.k * s));
        // Away from the bend's centre, so the comb sits outside the curve, clear of the art.
        const q = t.p.add(t.n.multiply(len));
        teeth += `M${f(t.p.x)} ${f(t.p.y)}L${f(q.x)} ${f(q.y)}`;
        tips += `${i ? 'L' : 'M'}${f(q.x)} ${f(q.y)}`;
      });
    }
    return { teeth, tips };
  } finally {
    item.remove();
  }
}
