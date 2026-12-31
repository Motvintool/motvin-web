import { parseSvg, viewBoxOf, type SvgDoc } from '../svgDoc';
import { ArtLayer } from './artLayer';
import { cssColor } from './cssColor';
import { cutLayers, planLayers, type SceneOptions, type ScenePaint } from './scene';

/**
 * The big artboards that aren't open, drawn by the graphics card like the open one (Figma draws its whole canvas so).
 * One card layer draws them all, one after another, each into a small canvas of its own: a new zoom only draws the same
 * triangles again, where the browser had to read and draw a whole SVG. The triangles are cut a few milliseconds a frame.
 */

/** The part of an artboard to draw, in CSS pixels of it at the size it's shown: left, top, right, bottom. */
export type Part = [number, number, number, number];
export type BoardJob = {
  source: string;
  ink: string;
  canvas: HTMLCanvasElement;
  /** How big the whole artboard is on screen (CSS pixels). */
  w: number;
  h: number;
  part: Part;
  /** Called in the frame it's drawn in; false when the card can't show it just as the browser does. */
  done: (drawn: boolean) => void;
};

type Cut = { source: string; ink: string; tol: number; doc: SvgDoc; box: Part; paints: ScenePaint[]; triangles: number };

/** Milliseconds a frame spent on cutting shapes. */
const SLICE = 6;
/** The canvas is being moved: nothing is drawn till it's been still this long. */
const STILL = 120;
/** An artboard of more triangles than this stays the browser's. */
const MOST = 1_500_000;
/** Cut artboards kept, up to this many triangles in all. */
const KEEP = 4_000_000;

/** What the card would draw from a picture of its own, or not cut to the artboard as the browser does. */
const PICTURED = /<(?:image|text|foreignObject|pattern|use|style)\b|data-mvs-fill=/;
export const cardCanDraw = (source: string) => !PICTURED.test(source);

/** How finely curves are cut: within a quarter of a screen pixel, in steps of two so a small zoom changes nothing. */
export const tolFor = (unit: number) => 2 ** Math.floor(Math.log2(Math.max(1e-9, unit * 0.25)));

const jobs: BoardJob[] = [];
const kept: Cut[] = [];
const never = new Set<string>();
let layer: ArtLayer | null | undefined;
let work: { job: BoardJob; cut: Cut; steps: Generator<number> | null; opts: SceneOptions } | null = null;
let frame = 0;
let moved = 0;
let held = false;
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  const on = { capture: true, passive: true };
  window.addEventListener('wheel', () => (moved = performance.now()), on);
  window.addEventListener('pointerdown', () => (held = true), on);
  for (const up of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(up, () => (held = false), on);
}

function card(): ArtLayer | null {
  if (layer !== undefined) return layer;
  const canvas = document.createElement('canvas');
  layer = ArtLayer.create(canvas);
  canvas.addEventListener('webglcontextlost', () => {
    // The card was reset: the browser's pictures are there, and a new layer is made for the next one.
    layer = undefined;
    for (const j of jobs.splice(0)) j.done(false);
    work = null;
  });
  return layer;
}

/** Asks for an artboard's picture. Returns what takes the request back. */
export function drawBoard(job: BoardJob): () => void {
  listen();
  jobs.push(job);
  frame ||= requestAnimationFrame(step);
  return () => {
    const i = jobs.indexOf(job);
    if (i >= 0) jobs.splice(i, 1);
    if (work?.job === job) work = null;
  };
}

function finish(drawn: boolean) {
  const job = work!.job;
  work = null;
  const i = jobs.indexOf(job);
  if (i >= 0) jobs.splice(i, 1);
  job.done(drawn);
}

function begin(job: BoardJob) {
  if (never.has(job.source)) {
    work = { job, cut: null as never, steps: null, opts: null as never };
    return finish(false);
  }
  const old = kept.findIndex((c) => c.source === job.source && c.ink === job.ink);
  const doc = old >= 0 ? kept[old].doc : parseSvg(job.source);
  const [x, y, w, h] = viewBoxOf(doc);
  const tol = tolFor(w / job.w);
  const opts: SceneOptions = { tol, color: cssColor, currentColor: job.ink, sharp: devicePixelRatio / (2 * tol) };
  // Cut fine enough already, and not so fine that it's slow for nothing.
  if (old >= 0 && kept[old].tol <= tol && kept[old].tol >= tol / 8) {
    const [cut] = kept.splice(old, 1);
    kept.push(cut);
    work = { job, cut, steps: null, opts };
    return;
  }
  if (old >= 0) kept.splice(old, 1);
  const cut: Cut = { source: job.source, ink: job.ink, tol, doc, box: [x, y, w, h], paints: [], triangles: 0 };
  work = { job, cut, steps: cutLayers(doc, opts, doc.root?.children ?? []), opts };
}

const giveUp = (source: string) => {
  if (never.size > 500) never.clear();
  never.add(source);
  finish(false);
};

function step() {
  frame = 0;
  if (!work && !jobs.length) return;
  frame = requestAnimationFrame(step);
  if (held || performance.now() - moved < STILL) return;
  const on = card();
  if (!on) {
    for (const j of jobs.splice(0)) j.done(false);
    work = null;
    return;
  }
  if (!work) begin(jobs[0]);
  if (!work) return;
  const { cut, steps, opts } = work;
  if (steps) {
    const end = performance.now() + SLICE;
    for (;;) {
      const r = steps.next();
      if (r.done) break;
      cut.triangles += r.value;
      if (cut.triangles > MOST) return giveUp(cut.source);
      if (performance.now() > end) return;
    }
    const plan = planLayers(cut.doc, opts, cut.doc.root?.children ?? []);
    if ('reason' in plan || plan.layers.some((l) => 'svg' in l)) return giveUp(cut.source);
    cut.paints = plan.layers.flatMap((l) => ('gpu' in l ? l.gpu.paints : []));
    // (A layer the browser has to picture for the card: its own picture of the artboard is as good.)
    if (cut.paints.some((p) => p.fill?.kind === 'image')) return giveUp(cut.source);
    kept.push(cut);
    let sum = kept.reduce((n, c) => n + c.triangles, 0);
    while (sum > KEEP && kept.length > 1) sum -= kept.shift()!.triangles;
    work.steps = null;
    return;
  }
  paint(on, work.job, cut);
  finish(true);
}

function paint(on: ArtLayer, { canvas, w, h, part }: BoardJob, { box, paints }: Cut) {
  const [x0, y0, x1, y1] = part;
  const pw = x1 - x0;
  const ph = y1 - y0;
  const a = w / box[2];
  const d = h / box[3];
  on.setScene(paints, paints.length);
  on.draw({ a, b: 0, c: 0, d, e: -box[0] * a - x0, f: -box[1] * d - y0 }, pw, ph, devicePixelRatio, box);
  const from = on.canvas;
  canvas.width = from.width;
  canvas.height = from.height;
  canvas.getContext('2d')?.drawImage(from, 0, 0);
}

/** The biggest side (screen pixels) an artboard is drawn whole at. */
const WHOLE = 2048;
/**
 * The part of an artboard to draw: all of it, or zoomed in, what's on screen and half a screen round it, like Figma's
 * tiles. `view` is what's on screen, in CSS pixels of the artboard. Null when none of it is near.
 */
export function partFor(w: number, h: number, view: Part, dpr: number): Part | null {
  const mx = (view[2] - view[0]) / 2;
  const my = (view[3] - view[1]) / 2;
  const part: Part = [Math.max(0, view[0] - mx), Math.max(0, view[1] - my), Math.min(w, view[2] + mx), Math.min(h, view[3] + my)];
  if (part[0] >= part[2] || part[1] >= part[3]) return null;
  if (Math.max(w, h) * dpr <= WHOLE) return [0, 0, w, h];
  // On whole screen pixels, so it's as sharp as the open one.
  const snap = (v: number, to: number, up: boolean) => Math.min(to, (up ? Math.ceil(v * dpr) : Math.floor(v * dpr)) / dpr);
  return [snap(part[0], w, false), snap(part[1], h, false), snap(part[2], w, true), snap(part[3], h, true)];
}
/** Whether what's on screen is all in the part drawn. */
export const covers = (part: Part, w: number, h: number, view: Part): boolean =>
  part[0] <= Math.max(0, view[0]) + 0.5 &&
  part[1] <= Math.max(0, view[1]) + 0.5 &&
  part[2] >= Math.min(w, view[2]) - 0.5 &&
  part[3] >= Math.min(h, view[3]) - 0.5;
