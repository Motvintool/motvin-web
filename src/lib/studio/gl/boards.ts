import { parseSvg, viewBoxOf, type SvgDoc } from '../svgDoc';
import { ArtLayer } from './artLayer';
import { cssColor } from './cssColor';
import { Papers, type Paper } from './papers';
import { cutLayers, planLayers, type Area, type SceneOptions } from './scene';

/**
 * The artboards that aren't open, drawn by the graphics card like Figma's canvas: one picture the size of the screen,
 * with every artboard that shows drawn into it again each time the view moves. So it's sharp at every step of a zoom, and
 * takes the same memory at any. Each drawing's triangles are cut once, a few milliseconds a frame, and stay on the card.
 */

/** A box in CSS pixels: left, top, right, bottom. */
export type Part = [number, number, number, number];
export type Board = {
  id: string;
  source: string;
  ink: string;
  /** Where it is on the canvas (page units). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Background colours over the board's own, the bottom one first. */
  under: string[];
  /** Page units between its grid's lines; 0 for no grid. */
  grid: number;
};
/** The theme's colours for what's under the drawings. */
export type Look = { board: string; grid: string; strong: string };
/** Page units → CSS pixels of the viewport: `x`, `y` is where the page's zero is. */
export type View = { k: number; x: number; y: number; w: number; h: number; dpr: number };

type Cut = {
  source: string;
  /** What's on the card now; null till it's cut the first time. */
  layer: ArtLayer | null;
  /** Cut, and waiting for its pictures to load. */
  next: ArtLayer | null;
  /** Its viewBox: x, y, width, height. */
  box: Part;
  tol: number;
  /** The size its pictures (text, patterns) were made for, as a `tolFor`. */
  size: number;
  /** Only the shapes in this part of it (its own units) are that fine; null for all of it. */
  near: Area | null;
  /** Any finer is too much for the card. */
  best: boolean;
  triangles: number;
  used: number;
};
type Want = { b: Board; tol: number; size: number; near: Area | null };
type Work = Omit<Want, 'b'> & { cut: Cut; opts: SceneOptions; doc: SvgDoc; steps: Generator<number>; triangles: number };

/** Milliseconds a frame spent on cutting shapes: while nothing moves, and while the view does. */
const SLICE = 7;
const SLICE_MOVING = 5;
/** The few that were just put there (an artboard that was closed) are cut before the frame shows, within this. */
const SLICE_NEW = 40;
/** From this many triangles on screen, they're kept to what the zoom needs. */
const HEAVY = 1_500_000;
/** Away from what shows, a big drawing's shapes are cut this much rougher. */
const FAR = 16;
/** The view is still once it hasn't moved for this long: then what's on screen is cut finer. */
const STILL = 120;
/** An artboard of more triangles than this stays the browser's. */
const MOST = 1_500_000;
/** Triangles kept on the card in all; the ones longest off screen go first. */
const KEEP = 8_000_000;

/** What the page draws differently from the card, or the card not at all. */
const PAGES = /<(?:foreignObject|use|style)\b|data-mvs-fill=/;
const never = new Set<string>();
const pages = new Map<string, boolean>();
export function cardCanDraw(source: string): boolean {
  if (never.has(source)) return false;
  let page = pages.get(source);
  if (page === undefined) {
    if (pages.size > 5000) pages.clear();
    pages.set(source, (page = PAGES.test(source)));
  }
  return !page;
}
/** Goes up when an artboard turns out to be the page's to draw. */
export const givenUp = () => never.size;

/** How finely curves are cut: within a quarter of a screen pixel, in steps of two so a small zoom changes nothing. */
export const tolFor = (unit: number) => 2 ** Math.floor(Math.log2(Math.max(1e-9, unit * 0.25)));

/**
 * How much finer than it has to be a drawing is cut, so its curves are still smooth further into a zoom: a lot for the
 * small ones (that costs next to nothing), less for the big ones.
 */
export const aheadFor = (letters: number) => (letters < 8_000 ? 16 : letters < 60_000 ? 8 : 2);
/** A big drawing of which less than this shows is cut finely only there. */
const NEAR_BELOW = 0.2;
const BIG = 60_000;

/** The part of a drawing that shows (its own units), and as much again all round. */
export function nearOf(b: Pick<Board, 'x' | 'y' | 'w' | 'h'>, box: Part, v: View, room = 1): Area {
  const [ux, uy] = [box[2] / b.w, box[3] / b.h];
  const x0 = box[0] + (-v.x / v.k - b.x) * ux;
  const y0 = box[1] + (-v.y / v.k - b.y) * uy;
  const [w, h] = [(v.w / v.k) * ux, (v.h / v.k) * uy];
  return [x0 - w * room, y0 - h * room, x0 + w * (1 + room), y0 + h * (1 + room)];
}
/** Which boards lie over an earlier one (what's under them is wiped before they're drawn). */
export function boardsOver(boards: Pick<Board, 'x' | 'y' | 'w' | 'h'>[], counts: (low: number) => boolean = () => true): Set<number> {
  const over = new Set<number>();
  const byX = boards.map((_, i) => i).sort((a, b) => boards[a].x - boards[b].x);
  let open: number[] = [];
  for (const i of byX) {
    const b = boards[i];
    open = open.filter((j) => boards[j].x + boards[j].w > b.x);
    for (const j of open) {
      const o = boards[j];
      if (o.y >= b.y + b.h || o.y + o.h <= b.y) continue;
      const [low, high] = i < j ? [i, j] : [j, i];
      if (counts(low)) over.add(high);
    }
    open.push(i);
  }
  return over;
}

/** Where a board is on screen (CSS pixels), or null when none of it is. */
export function onScreen(b: Pick<Board, 'x' | 'y' | 'w' | 'h'>, v: View): Part | null {
  const x = v.x + b.x * v.k;
  const y = v.y + b.y * v.k;
  const [r, t] = [x + b.w * v.k, y + b.h * v.k];
  return r <= 0 || t <= 0 || x >= v.w || y >= v.h ? null : [x, y, r, t];
}

/* -------------------------------------------------- which ones the card has drawn */

const drawn = new Set<string>();
const listeners = new Set<() => void>();
/** The card shows this artboard (so its picture in the page can go). */
export const isDrawn = (id: string) => drawn.has(id);
export function onDrawn(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/* ---------------------------------------------------------------------- drawing */

export class BoardPainter {
  private boards: Board[] = [];
  private over = new Set<number>();
  private cuts = new Map<string, Cut>();
  private work: Work | null = null;
  private ink = '';
  private old: Cut[] = [];
  private fresh = new Set<string>();
  private moved = 0;
  private last = '';
  private dirty = true;
  private clock = 0;
  /** Triangles on screen. */
  private load = 0;
  private lost = false;
  private constructor(
    private base: ArtLayer,
    private canvas: HTMLCanvasElement,
    private papers: Papers,
  ) {}

  static create(canvas: HTMLCanvasElement): BoardPainter | null {
    const base = ArtLayer.create(canvas);
    const papers = base && Papers.create(base.context);
    return papers && new BoardPainter(base, canvas, papers);
  }

  setLook(look: Look) {
    if (look.board === this.look.board && look.grid === this.look.grid && look.strong === this.look.strong) return;
    this.look = look;
    this.colors.clear();
    this.dirty = true;
  }
  private look: Look = { board: '#fff', grid: '#0000', strong: '#0000' };
  /** A board's background as one colour. */
  private colors = new Map<string, [number, number, number]>();
  private paperOf(b: Board): [number, number, number] {
    const key = b.under.join();
    let c = this.colors.get(key);
    if (!c) {
      c = [1, 1, 1];
      for (const css of [this.look.board, ...b.under]) {
        const over = cssColor(css);
        if (over) c = c.map((v, i) => v + (over[i] - v) * over[3]) as [number, number, number];
      }
      this.colors.set(key, c);
    }
    return c;
  }

  setBoards(boards: Board[]) {
    const had = new Set(this.boards.map((b) => b.id));
    this.fresh = new Set(boards.filter((b) => had.size && !had.has(b.id)).map((b) => b.id));
    if (this.fresh.size > 3) this.fresh.clear();
    // (Another theme's ink: all of it is cut again, each shown as it was till then.)
    if (boards.length && boards[0].ink !== this.ink) {
      this.ink = boards[0].ink;
      this.work = null;
      this.old = [...this.old, ...this.cuts.values()];
      this.cuts.clear();
    }
    this.boards = boards;
    this.over = boardsOver(boards);
    this.dirty = true;
  }

  private cutOf(b: Board): Cut {
    let c = this.cuts.get(b.source);
    if (!c) {
      const vb = /^[^>]*?\sviewBox="([^"]*)"/
        .exec(b.source.slice(b.source.indexOf('<svg')))?.[1]
        .split(/[\s,]+/)
        .map(Number);
      const box: Part = vb?.length === 4 && vb[2] > 0 && vb[3] > 0 ? (vb as Part) : [0, 0, b.w, b.h];
      this.cuts.set(
        b.source,
        (c = { source: b.source, layer: null, next: null, box, tol: 0, size: 0, near: null, best: false, triangles: 0, used: this.clock }),
      );
    }
    return c;
  }
  /** What to show of a board: its drawing, or the one it had till the new one is cut. */
  private shown = new Map<string, Cut>();

  /** Draws the view if anything changed, and cuts what's to be cut. */
  tick(view: View) {
    if (this.lost) return;
    const now = performance.now();
    const still = now - this.moved > STILL;
    const seen = this.boards.filter((b) => onScreen(b, view));
    this.clock++;
    this.load = seen.reduce((n, b) => n + this.cutOf(b).triangles, 0);
    this.cutSome(view, seen, still);
    this.show(view);
  }

  /** Draws the view if anything changed. */
  show(view: View) {
    if (this.lost || !view.w || !view.h) return;
    const key = `${view.k} ${view.x} ${view.y} ${view.w} ${view.h} ${view.dpr}`;
    if (key === this.last && !this.dirty) return;
    if (key !== this.last) this.moved = performance.now();
    this.last = key;
    this.dirty = false;
    this.draw(view);
  }

  /** How it should be cut for this view. */
  private wanted(b: Board, view: View): Want {
    const c = this.cutOf(b);
    const size = tolFor(c.box[2] / (b.w * view.k));
    const at = onScreen(b, view);
    const part = at
      ? ((Math.min(at[2], view.w) - Math.max(at[0], 0)) * (Math.min(at[3], view.h) - Math.max(at[1], 0))) / ((at[2] - at[0]) * (at[3] - at[1]))
      : 1;
    const near = b.source.length > BIG && part < NEAR_BELOW ? nearOf(b, c.box, view) : null;
    return { b, size, near, tol: size / (near ? 2 : aheadFor(b.source.length)) };
  }
  /** How far what's on the card is from what this view needs: 1 and up needs cutting again. */
  private lack(b: Board, view: View): number {
    const c = this.cutOf(b);
    if (!c.layer || c.next || never.has(b.source)) return 0;
    const { size, tol, near } = this.wanted(b, view);
    // (What shows has left the part that's fine.)
    const out = (() => {
      if (!c.near) return false;
      const n = nearOf(b, c.box, view, 0);
      const [x0, y0, x1, y1] = [Math.max(n[0], c.box[0]), Math.max(n[1], c.box[1]), Math.min(n[2], c.box[0] + c.box[2]), Math.min(n[3], c.box[1] + c.box[3])];
      return x0 < c.near[0] || y0 < c.near[1] || x1 > c.near[2] || y1 > c.near[3];
    })();
    if (out) return 2 + (c.tol * FAR) / size;
    if (c.layer.pictured && c.size > size) return c.size / size;
    if (c.tol > size && !(c.best && !near)) return c.tol / size;
    // Much finer than it need be, with a lot on screen: what doesn't show is let go of.
    return c.tol < tol / (this.load > HEAVY ? 4 : 256) ? 1 : 0;
  }

  private cutSome(view: View, seen: Board[], still: boolean) {
    const start = performance.now();
    const quick = seen.filter((b) => this.fresh.has(b.id) && !this.cutOf(b).layer);
    const end = start + (quick.length ? SLICE_NEW : still ? SLICE : SLICE_MOVING);
    for (const b of seen) this.cutOf(b).used = this.clock;
    while (performance.now() < end) {
      if (!this.work) {
        const next = this.pick(view, seen, quick, still);
        if (!next) break;
        this.begin(next);
        if (!this.work) continue;
      }
      const w: Work = this.work!;
      const r = w.steps.next();
      if (!r.done) {
        w.triangles += r.value;
        if (w.triangles > MOST) {
          // Too much this fine: what's there stays; not there at all yet: as fine as it goes.
          if (w.cut.layer) {
            w.cut.best = true;
            this.work = null;
          } else if (w.tol < w.size) this.begin({ b: { ...seen[0], source: w.cut.source }, tol: w.size, size: w.size, near: null });
          else this.giveUp(w.cut);
        }
        continue;
      }
      this.finish(w);
    }
    this.fresh.clear();
  }

  /** What to cut next: what's on screen and not there yet, then finer what's on screen, then the rest. */
  private pick(view: View, seen: Board[], quick: Board[], still: boolean): Want | null {
    const todo = (b: Board) => !never.has(b.source) && !this.cutOf(b).layer && !this.cutOf(b).next;
    const b = quick.find(todo) ?? seen.find(todo);
    if (b) return this.wanted(b, view);
    let worst: Board | null = null;
    let most = 0;
    for (const s of seen) {
      const lack = this.lack(s, view);
      if (lack > most && (still || lack > 1)) [worst, most] = [s, lack];
    }
    if (worst) return this.wanted(worst, view);
    if (!still || this.total() > KEEP / 2) return null;
    const rest = this.boards.find(todo);
    return rest ? this.wanted(rest, view) : null;
  }

  private begin({ b, tol, size, near }: Want) {
    const cut = this.cutOf(b);
    const doc = parseSvg(cut.source);
    cut.box = [...viewBoxOf(doc)] as Part;
    const opts: SceneOptions = {
      tol,
      color: cssColor,
      currentColor: this.ink,
      sharp: devicePixelRatio / (2 * size),
      flat: true,
      ...(near ? { near, farTol: tol * FAR } : {}),
    };
    this.work = { cut, tol, size, near, opts, doc, steps: cutLayers(doc, opts, doc.root?.children ?? []), triangles: 0 };
  }

  private giveUp(cut: Cut) {
    if (never.size > 2000) never.clear();
    never.add(cut.source);
    this.work = null;
    this.dirty = true;
    this.forget(cut);
    listeners.forEach((l) => l());
  }

  private finish({ cut, doc, opts, tol, size, near, triangles }: Work) {
    this.work = null;
    const plan = planLayers(doc, opts, doc.root?.children ?? []);
    if ('reason' in plan || plan.layers.some((l) => 'svg' in l)) return this.giveUp(cut);
    const paints = plan.layers.flatMap((l) => ('gpu' in l ? l.gpu.paints : []));
    // (Its pictures are read before it takes the old one's place, so nothing blinks.)
    const next = ArtLayer.beside(this.base);
    cut.next?.dispose();
    cut.next = next;
    Object.assign(cut, { tol, size, near });
    const take = () => {
      if (cut.next !== next || !next.picturesReady) return;
      cut.layer?.dispose();
      Object.assign(cut, { layer: next, next: null, triangles });
      this.dirty = true;
    };
    next.onReady = take;
    next.setScene(paints, paints.length);
    take();
    this.letGo();
  }

  private total() {
    let n = 0;
    for (const c of this.cuts.values()) n += c.triangles;
    return n;
  }
  private forget(c: Cut) {
    c.layer?.dispose();
    c.next?.dispose();
    c.next = c.layer = null;
    if (this.cuts.get(c.source) === c) this.cuts.delete(c.source);
    for (const [id, x] of this.shown) if (x === c) this.shown.delete(id);
  }
  /** Lets go of what's been off screen longest, when there's a lot on the card. */
  private letGo() {
    let sum = this.total();
    if (sum <= KEEP) return;
    for (const c of [...this.cuts.values()].sort((a, b) => a.used - b.used)) {
      if (sum <= KEEP || c.used >= this.clock) return;
      sum -= c.triangles;
      this.forget(c);
    }
  }

  private draw(v: View) {
    this.base.begin(v.w, v.h, v.dpr);
    const now = new Set<string>();
    const papers: Paper[] = [];
    this.boards.forEach((b, i) => {
      const at = onScreen(b, v);
      if (never.has(b.source)) return;
      const cut = this.cutOf(b);
      if (cut.layer) this.shown.set(b.id, cut);
      const show = this.shown.get(b.id);
      if (show?.layer) now.add(b.id);
      if (!at) return;
      const box = at.map((n) => Math.round(n * v.dpr)) as Part;
      papers.push({ box, color: this.paperOf(b), step: b.grid * v.k * v.dpr });
      if (this.over.has(i)) this.base.wipe(at, v.w, v.h, v.dpr);
      if (!show?.layer) return;
      const [x, y, w, h] = show.box;
      const a = (b.w * v.k) / w;
      const d = (b.h * v.k) / h;
      show.layer.over({ a, b: 0, c: 0, d, e: at[0] - x * a, f: at[1] - y * d }, v.w, v.h, v.dpr, show.box);
    });
    const none: [number, number, number, number] = [0, 0, 0, 0];
    this.papers.draw(papers, cssColor(this.look.grid) ?? none, cssColor(this.look.strong) ?? none, v.dpr, this.canvas.width, this.canvas.height);
    // (Told in the same frame: the picture in the page goes as this one comes.)
    if (now.size !== drawn.size || [...now].some((id) => !drawn.has(id))) {
      drawn.clear();
      now.forEach((id) => drawn.add(id));
      const ids = new Set(this.boards.map((b) => b.id));
      for (const id of this.shown.keys()) if (!ids.has(id)) this.shown.delete(id);
      listeners.forEach((l) => l());
    }
    // Another ink's drawings go once nothing shows them.
    if (this.old.length) {
      const used = new Set(this.shown.values());
      this.old = this.old.filter((c) => used.has(c) || void this.forget(c));
    }
    this.canvas.dataset.boards = String(now.size);
  }

  /** What's on the card (for tests). */
  get stats() {
    return {
      cuts: [...this.cuts.values()].filter((c) => c.layer).length,
      triangles: this.total(),
      runs: [...this.cuts.values()].reduce((n, c) => n + (c.layer?.calls ?? 0), 0),
      busy: !!this.work,
    };
  }

  dispose(lost = false) {
    this.lost = true;
    if (!lost) {
      for (const c of [...this.cuts.values(), ...this.old]) {
        c.layer?.dispose();
        c.next?.dispose();
      }
      this.papers.dispose();
      this.base.dispose();
    }
    this.cuts.clear();
    this.shown.clear();
    drawn.clear();
    listeners.forEach((l) => l());
  }
}
