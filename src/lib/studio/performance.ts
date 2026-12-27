import { BOOL_ATTR } from './boolLive';
import { deleteNodes } from './edit';
import { parsePath } from './pathData';
import { isGuide } from './share';
import { INSTANCE_ATTR } from './symbols';
import { TEXT_ATTR } from './text';
import { MADE_ATTR } from './warp';
import {
  applyEdits,
  attr,
  kindLabel,
  NAME_ATTR,
  parseSvg,
  pruneDefs,
  removeNodeEdit,
  SHAPE_TAGS,
  viewBoxOf,
  type SvgDoc,
  type SvgNode,
  type TextEdit,
} from './svgDoc';

/**
 * The Performance panel's numbers (like Spline's): what the open icon holds, how heavy it is to export and draw, and
 * what can be cleaned up. Everything is read from the source; nothing here changes it, except the fixes it returns.
 */

export type Level = 'ok' | 'warn' | 'bad';

export type Metric = { key: string; label: string; value: number; shown: string; level: Level; tip: string };

export type OpportunityItem = { id: number; label: string; note?: string };

export type Opportunity = {
  key: 'unused' | 'hidden' | 'empty' | 'decimals' | 'heavy' | 'pictures';
  title: string;
  detail: string;
  items: OpportunityItem[];
  /** One button that fixes all of it (absent when only a person can decide, as for a big picture). */
  fixLabel?: string;
  /** Items can be picked on the canvas (not for definitions, which aren't drawn). */
  selectable: boolean;
  /** Items can be deleted one by one. */
  deletable: boolean;
};

export type PerformanceReport = {
  bytes: number;
  score: number;
  level: Level;
  metrics: Metric[];
  opportunities: Opportunity[];
  /** The file's own text, and the pictures in it, in bytes (for the memory estimate). */
  sourceBytes: number;
  pictureBytes: number;
};

/** Tags that are never drawn themselves (they're used by the drawn ones). */
const NOT_DRAWN = new Set([
  'defs',
  'clipPath',
  'mask',
  'pattern',
  'filter',
  'symbol',
  'marker',
  'style',
  'title',
  'desc',
  'metadata',
  'linearGradient',
  'radialGradient',
  'meshgradient',
]);
/** Attributes holding drawing numbers, which rounding may touch (editor notes keep their own). */
const NUMBER_ATTRS = new Set(['d', 'points', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'transform', 'stroke-width']);
const NUMBER = /-?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?/g;

const HEAVY_POINTS = 1000;
const BIG_PICTURE = 150 * 1024;

const levelOf = (v: number, warn: number, bad: number): Level => (v > bad ? 'bad' : v > warn ? 'warn' : 'ok');
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** Bytes as people read them: 812 B, 5.3 kB, 1.2 MB. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1000 * 1000) return `${(bytes / 1000).toFixed(bytes < 10 * 1000 ? 1 : 0)} kB`;
  return `${(bytes / 1000 / 1000).toFixed(1)} MB`;
}

/** How many decimals drawing numbers need at this size (a 24-unit icon needs more than a 1000-unit poster). */
export function precisionFor(doc: SvgDoc): number {
  const [, , w, h] = viewBoxOf(doc);
  const size = Math.max(w, h);
  return size <= 48 ? 3 : size <= 512 ? 2 : 1;
}

function pointsOf(n: SvgNode): number {
  if (n.tag === 'path') {
    const d = attr(n, 'd');
    return d ? parsePath(d).length : 0;
  }
  if (n.tag === 'polygon' || n.tag === 'polyline') return Math.floor((attr(n, 'points')?.match(NUMBER)?.length ?? 0) / 2);
  if (n.tag === 'line') return 2;
  if (n.tag === 'rect' || n.tag === 'circle' || n.tag === 'ellipse') return 4;
  return 0;
}

const labelOf = (n: SvgNode) => attr(n, NAME_ATTR) || kindLabel(n.tag);

/** Ids pointed at from anywhere (`url(#id)`, `href="#id"`). */
function usedIds(doc: SvgDoc): Set<string> {
  const used = new Set<string>();
  for (const n of doc.nodes)
    for (const a of n.attrs) {
      if (!a.value.includes('#')) continue;
      for (const m of a.value.matchAll(/url\(\s*['"]?#([^)'"\s]+)/g)) used.add(m[1]);
      if ((a.name === 'href' || a.name === 'xlink:href') && a.value.startsWith('#')) used.add(a.value.slice(1));
    }
  return used;
}

/** Rounds one number token to `p` decimals, keeping it apart from its neighbours in compact path data. */
function roundToken(tok: string, p: number, prev: string, next: string): string {
  const dot = tok.indexOf('.');
  const exp = /[eE]/.test(tok);
  const decimals = dot < 0 ? 0 : (tok.slice(dot + 1).split(/[eE]/)[0] ?? '').length;
  if (!exp && decimals <= p) return tok;
  const v = Number(tok);
  if (!Number.isFinite(v)) return tok;
  let s = String(Number(v.toFixed(p)));
  if (s === '-0') s = '0';
  // "1.5.25" is two numbers: a short ".25" stays short, and one that loses its point gets a space.
  if (/^-?\./.test(tok)) s = s.replace(/^(-?)0\./, '$1.');
  if (!s.startsWith('.') && !s.startsWith('-') && /[\d.]/.test(prev)) s = ` ${s}`;
  if (next === '.' && !s.includes('.')) s = `${s} `;
  return s;
}

/** Rounds drawing numbers to `p` decimals (path data, points, positions, sizes, transforms). Editor notes are kept. */
export function roundNumbers(source: string, p: number): string {
  const doc = parseSvg(source);
  const edits: TextEdit[] = [];
  for (const n of doc.nodes) {
    if (n === doc.root) continue;
    for (const a of n.attrs) {
      if (!NUMBER_ATTRS.has(a.name)) continue;
      const v = a.value;
      const next = v.replace(NUMBER, (tok, at: number) => roundToken(tok, p, v[at - 1] ?? '', v[at + tok.length] ?? ''));
      if (next !== v) edits.push({ start: a.valueStart, end: a.valueEnd, text: next });
    }
  }
  return edits.length ? applyEdits(source, edits) : source;
}

/** How many drawing numbers carry more decimals than `p`. */
function longNumbers(doc: SvgDoc, p: number): number {
  let count = 0;
  const long = new RegExp(`\\.\\d{${p + 1},}|[eE][-+]?\\d`, 'g');
  for (const n of doc.nodes) {
    if (n === doc.root) continue;
    for (const a of n.attrs) if (NUMBER_ATTRS.has(a.name)) count += a.value.match(long)?.length ?? 0;
  }
  return count;
}

/** Removes the given definitions (gradients, patterns, filters…) and any they alone used. */
export function removeDefinitions(source: string, ids: number[]): string {
  const doc = parseSvg(source);
  const nodes = ids.map((id) => doc.nodes[id]).filter((n): n is SvgNode => !!n && n !== doc.root);
  const out = nodes.length
    ? applyEdits(
        source,
        nodes.map((n) => removeNodeEdit(source, n)),
      )
    : source;
  return pruneDefs(out);
}

type Scan = {
  doc: SvgDoc;
  layers: SvgNode[];
  shapes: SvgNode[];
  groups: SvgNode[];
  points: number;
  pointsBy: Map<number, number>;
  hidden: SvgNode[];
  empty: SvgNode[];
  unused: SvgNode[];
  pictures: { node: SvgNode; bytes: number }[];
};

function scan(source: string): Scan {
  const doc = parseSvg(source);
  const used = usedIds(doc);
  const layers: SvgNode[] = [];
  const shapes: SvgNode[] = [];
  const groups: SvgNode[] = [];
  const hidden: SvgNode[] = [];
  const empty: SvgNode[] = [];
  const pointsBy = new Map<number, number>();
  let points = 0;
  const pointedAt = (n: SvgNode): boolean => used.has(attr(n, 'id') ?? '') || n.children.some((c) => pointedAt(doc.nodes[c]));
  const walk = (n: SvgNode, hiddenAbove: boolean) => {
    for (const id of n.children) {
      const c = doc.nodes[id];
      if (NOT_DRAWN.has(c.tag) || isGuide(c)) continue;
      if (c.tag !== 'g' && !SHAPE_TAGS.has(c.tag) && c.tag !== 'text') continue;
      layers.push(c);
      const off = attr(c, 'display') === 'none' || attr(c, 'visibility') === 'hidden';
      // A hidden layer something points at (a clip, a symbol's master) still does a job.
      if (off && !hiddenAbove && !pointedAt(c) && attr(c, MADE_ATTR) === undefined) hidden.push(c);
      if (c.tag === 'g') {
        groups.push(c);
        if (!c.children.length && attr(c, MADE_ATTR) === undefined && attr(c, INSTANCE_ATTR) === undefined) empty.push(c);
        walk(c, hiddenAbove || off);
      } else {
        shapes.push(c);
        const p = pointsOf(c);
        points += p;
        pointsBy.set(c.id, p);
      }
    }
  };
  if (doc.root) walk(doc.root, false);
  // Gradients, patterns, filters, clips and masks nothing points at.
  const DEFINABLE = new Set(['linearGradient', 'radialGradient', 'pattern', 'filter', 'clipPath', 'mask', 'marker']);
  const unused = doc.nodes.filter((n) => DEFINABLE.has(n.tag) && (!attr(n, 'id') || !used.has(attr(n, 'id')!)) && !inside(doc, n, DEFINABLE));
  const pictures = doc.nodes
    .filter((n) => n.tag === 'image')
    .map((node) => {
      const href = attr(node, 'href') ?? attr(node, 'xlink:href') ?? '';
      const comma = href.indexOf(',');
      return { node, bytes: href.startsWith('data:') ? Math.round(((href.length - comma - 1) * 3) / 4) : 0 };
    });
  return { doc, layers, shapes, groups, points, pointsBy, hidden, empty, unused, pictures };
}

/** Whether `n` sits inside another definition of these tags (it goes with that one). */
function inside(doc: SvgDoc, n: SvgNode, tags: Set<string>): boolean {
  for (let p = n.parent; p !== null; p = doc.nodes[p].parent) if (tags.has(doc.nodes[p].tag)) return true;
  return false;
}

/**
 * The report for one icon: `exported` is what Export writes (its size is the file people download), `source` the
 * editor's file (what's drawn and what can be cleaned).
 */
export function analyze(source: string, exported: string): PerformanceReport {
  const s = scan(source);
  const { doc } = s;
  const bytes = new TextEncoder().encode(exported).length;
  const count = (test: (n: SvgNode) => boolean) => s.layers.filter(test).length;
  const booleans = count((n) => attr(n, BOOL_ATTR) !== undefined);
  const instances = count((n) => attr(n, INSTANCE_ATTR) !== undefined);
  const effects = count((n) => attr(n, 'filter') !== undefined);
  const masks = count((n) => attr(n, 'mask') !== undefined || attr(n, 'clip-path') !== undefined);
  const live = count((n) => attr(n, MADE_ATTR) !== undefined);
  const texts = count((n) => n.tag === 'text' || attr(n, TEXT_ATTR) !== undefined);
  const gradients = doc.nodes.filter((n) => n.tag === 'linearGradient' || n.tag === 'radialGradient').length;
  const pictureBytes = s.pictures.reduce((a, p) => a + p.bytes, 0);
  const biggest = Math.max(0, ...s.pointsBy.values());
  const p = precisionFor(doc);
  const long = longNumbers(doc, p);

  const metrics: Metric[] = [
    { key: 'layers', label: 'Layers', value: s.layers.length, level: levelOf(s.layers.length, 500, 3000), tip: 'Every shape and group drawn' },
    { key: 'shapes', label: 'Shapes', value: s.shapes.length, level: levelOf(s.shapes.length, 400, 2500), tip: 'Paths, rectangles, ellipses, pictures…' },
    { key: 'groups', label: 'Groups', value: s.groups.length, level: 'ok', tip: 'Groups and boolean groups' },
    { key: 'points', label: 'Points', value: s.points, level: levelOf(s.points, 8000, 60000), tip: 'Every point of every path' },
    { key: 'biggest', label: 'Biggest shape', value: biggest, level: levelOf(biggest, HEAVY_POINTS, 6000), tip: 'Points in the heaviest single shape' },
    { key: 'booleans', label: 'Booleans', value: booleans, level: levelOf(booleans, 12, 40), tip: 'Live booleans redraw on every change' },
    { key: 'instances', label: 'Component copies', value: instances, level: 'ok', tip: 'Copies follow their main component' },
    { key: 'live', label: 'Live copies', value: live, level: levelOf(live, 60, 400), tip: 'Shapes made by repeats, mirrors and warps' },
    { key: 'effects', label: 'Effects', value: effects, level: levelOf(effects, 6, 24), tip: 'Shadows and blurs are the slowest to draw' },
    { key: 'masks', label: 'Masks & clips', value: masks, level: levelOf(masks, 12, 60), tip: 'Each one draws its layers twice' },
    { key: 'gradients', label: 'Gradients', value: gradients, level: levelOf(gradients, 40, 200), tip: 'Linear and radial fills' },
    { key: 'text', label: 'Text', value: texts, level: 'ok', tip: 'Text layers' },
    {
      key: 'pictures',
      label: 'Pictures',
      value: s.pictures.length,
      level: levelOf(pictureBytes, 400 * 1024, 2 * 1024 * 1024),
      tip: 'Photos and images in the file',
    },
  ].map((m) => ({
    ...m,
    level: m.level as Level,
    shown: m.key === 'pictures' && pictureBytes ? `${m.value} · ${formatBytes(pictureBytes)}` : m.value.toLocaleString('en'),
  }));

  const opportunities: Opportunity[] = [];
  if (s.unused.length)
    opportunities.push({
      key: 'unused',
      title: `Remove ${plural(s.unused.length, 'unused definition')}`,
      detail: 'Gradients, patterns, filters or clips no layer uses. They add to the file but draw nothing.',
      items: s.unused.map((n) => ({ id: n.id, label: attr(n, 'id') ? `#${attr(n, 'id')}` : kindLabel(n.tag), note: kindLabel(n.tag) })),
      fixLabel: 'Remove unused',
      selectable: false,
      deletable: true,
    });
  if (s.hidden.length)
    opportunities.push({
      key: 'hidden',
      title: `Delete ${plural(s.hidden.length, 'hidden layer')}`,
      detail: 'Hidden layers are left out of exports, but they still load and slow down editing.',
      items: s.hidden.map((n) => ({ id: n.id, label: labelOf(n) })),
      fixLabel: 'Delete hidden layers',
      selectable: true,
      deletable: true,
    });
  if (s.empty.length)
    opportunities.push({
      key: 'empty',
      title: `Delete ${plural(s.empty.length, 'empty group')}`,
      detail: 'Groups with nothing inside.',
      items: s.empty.map((n) => ({ id: n.id, label: labelOf(n) })),
      fixLabel: 'Delete empty groups',
      selectable: true,
      deletable: true,
    });
  const heavy = s.shapes.filter((n) => (s.pointsBy.get(n.id) ?? 0) > HEAVY_POINTS).sort((a, b) => s.pointsBy.get(b.id)! - s.pointsBy.get(a.id)!);
  if (heavy.length)
    opportunities.push({
      key: 'heavy',
      title: `Simplify ${plural(heavy.length, 'heavy shape')}`,
      detail: `Shapes with over ${HEAVY_POINTS.toLocaleString('en')} points (often from Trace). Simplify keeps the look with far fewer points.`,
      items: heavy.map((n) => ({ id: n.id, label: labelOf(n), note: plural(s.pointsBy.get(n.id)!, 'point') })),
      fixLabel: 'Simplify all',
      selectable: true,
      deletable: false,
    });
  if (long >= 20) {
    const saved = source.length - roundNumbers(source, p).length;
    if (saved >= 200)
      opportunities.push({
        key: 'decimals',
        title: `Round ${plural(long, 'long number')}`,
        detail: `Numbers with more than ${plural(p, 'decimal')} add bytes nobody can see. Rounding saves about ${formatBytes(saved)}.`,
        items: [],
        fixLabel: `Round to ${plural(p, 'decimal')}`,
        selectable: false,
        deletable: false,
      });
  }
  const big = s.pictures.filter((x) => x.bytes > BIG_PICTURE).sort((a, b) => b.bytes - a.bytes);
  if (big.length)
    opportunities.push({
      key: 'pictures',
      title: `${plural(big.length, 'big picture')} in the file`,
      detail: 'Large photos make the file slow to open and export. Use a smaller picture where you can.',
      items: big.map((x) => ({ id: pictureLayer(doc, x.node), label: labelOf(doc.nodes[pictureLayer(doc, x.node)]), note: formatBytes(x.bytes) })),
      selectable: true,
      deletable: false,
    });

  const score = scoreOf({
    bytes,
    layers: s.layers.length,
    points: s.points,
    effects,
    masks,
    booleans,
    live,
    pictureBytes,
    clutter: s.unused.length + s.hidden.length + s.empty.length,
  });
  return { bytes, score, level: score >= 90 ? 'ok' : score >= 60 ? 'warn' : 'bad', metrics, opportunities, sourceBytes: source.length, pictureBytes };
}

/** A picture inside a pattern (a picture fill) is picked as the shape it fills. */
function pictureLayer(doc: SvgDoc, image: SvgNode): number {
  let pattern: SvgNode | null = null;
  for (let p = image.parent; p !== null; p = doc.nodes[p].parent) if (doc.nodes[p].tag === 'pattern') pattern = doc.nodes[p];
  const id = pattern && attr(pattern, 'id');
  if (!id) return image.id;
  const user = doc.nodes.find((n) => n.attrs.some((a) => a.value.includes(`url(#${id})`)));
  return user?.id ?? image.id;
}

/** 100 is instant to open and smooth to edit; each heavy part takes some off. */
export function scoreOf(f: {
  bytes: number;
  layers: number;
  points: number;
  effects: number;
  masks: number;
  booleans: number;
  live: number;
  pictureBytes: number;
  clutter: number;
}): number {
  const over = (v: number, from: number, per: number, cap: number) => (v <= from ? 0 : Math.min(cap, per * Math.log2(v / from)));
  const loss =
    over(f.bytes, 30 * 1024, 10, 30) +
    over(f.layers, 400, 8, 20) +
    over(f.points, 8000, 7, 20) +
    over(f.pictureBytes, 300 * 1024, 8, 20) +
    Math.min(15, Math.max(0, f.effects - 2) * 1.5) +
    Math.min(10, Math.max(0, f.masks - 4) * 0.5) +
    Math.min(10, Math.max(0, f.booleans - 4) * 0.75) +
    Math.min(8, Math.max(0, f.live - 30) * 0.05) +
    Math.min(5, f.clutter * 0.5);
  return Math.max(0, Math.min(100, Math.round(100 - loss)));
}

/** Applies an opportunity's one-button fix. `simplify` is the editor's own (it needs paper.js, loaded on demand). */
export function fixOpportunity(source: string, o: Opportunity): string {
  if (o.key === 'unused')
    return removeDefinitions(
      source,
      o.items.map((i) => i.id),
    );
  if (o.key === 'hidden' || o.key === 'empty')
    return deleteNodes(
      source,
      o.items.map((i) => i.id),
    );
  if (o.key === 'decimals') return roundNumbers(source, precisionFor(parseSvg(source)));
  return source;
}

/** Deletes one item of an opportunity. */
export function deleteItem(source: string, o: Opportunity, id: number): string {
  return o.key === 'unused' ? removeDefinitions(source, [id]) : deleteNodes(source, [id]);
}

export type Improvement = { key: string; text: string; level: Level; /** The cleanup that fixes it, when there is one. */ fix?: Opportunity };

const ADVICE: Record<string, string> = {
  layers: 'Lots of layers. Merge or flatten the shapes you are done editing.',
  shapes: 'Lots of shapes. Merge the ones that share a colour.',
  points: 'Lots of points. Simplify the shapes with the most points.',
  biggest: 'One shape has very many points. Simplify it.',
  booleans: 'Many live booleans. Flatten the ones you are done with.',
  live: 'Many live copies (repeats, mirrors, warps). Flatten the ones you are done with.',
  effects: 'Shadows and blurs are the slowest to draw. Use fewer, or a smaller blur.',
  masks: 'Many masks and clips. Flatten where you can.',
  gradients: 'Many gradients. Reuse one gradient instead of copies.',
  pictures: 'Pictures make the file big. Use smaller pictures.',
};

/**
 * What to do to make the icon faster, most useful first: each cleanup (with its one-click fix), then each heavy
 * metric a cleanup doesn't already cover, then the test's own times when they are slow.
 */
export function improvements(report: PerformanceReport, test?: { open: number; draw: number } | null): Improvement[] {
  const out: Improvement[] = report.opportunities.map((o) => ({
    key: `opp:${o.key}`,
    text: o.title,
    level: o.key === 'heavy' || o.key === 'pictures' ? ('warn' as Level) : ('ok' as Level),
    fix: o.fixLabel ? o : undefined,
  }));
  const covered = new Set(report.opportunities.some((o) => o.key === 'heavy') ? ['points', 'biggest'] : []);
  if (report.opportunities.some((o) => o.key === 'pictures')) covered.add('pictures');
  const rank: Record<Level, number> = { bad: 0, warn: 1, ok: 2 };
  for (const m of [...report.metrics].sort((a, b) => rank[a.level] - rank[b.level]))
    if (m.level !== 'ok' && ADVICE[m.key] && !covered.has(m.key)) out.push({ key: `metric:${m.key}`, text: ADVICE[m.key], level: m.level });
  if (test && test.open > 80) out.push({ key: 'test:open', text: 'Slow to open. A smaller file opens faster: try the cleanups above.', level: 'bad' });
  if (test && test.draw > 40) out.push({ key: 'test:draw', text: 'Slow to draw. Effects, masks and many points cost the most.', level: 'bad' });
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** What the editor comfortably holds for one file: past this a tab slows down, and well past it the browser may stop it. */
export const MEMORY_BUDGET = 400 * 1000 * 1000;

export type MemoryPart = { key: 'layers' | 'paths' | 'history' | 'pictures'; label: string; bytes: number };

export type MemoryReport = { layers: number; total: number; share: number; level: Level; parts: MemoryPart[] };

/**
 * About how much memory the open file takes in the editor, like Figma's Manage memory. Each layer is drawn twice (the
 * picture and its invisible click area) with React's bookkeeping; points are parsed into objects; the text is kept for
 * undo; pictures are held decoded. Rough per-item sizes, measured in Chrome on large test files.
 */
export function memoryOf(report: PerformanceReport): MemoryReport {
  const value = (key: string) => report.metrics.find((m) => m.key === key)?.value ?? 0;
  const layers = value('layers');
  const parts: MemoryPart[] = [
    { key: 'layers', label: 'Layers on the canvas', bytes: layers * 6000 },
    { key: 'paths', label: 'Path points', bytes: value('points') * 120 },
    { key: 'history', label: 'File text and undo', bytes: report.sourceBytes * 2 * 4 },
    { key: 'pictures', label: 'Pictures', bytes: report.pictureBytes * 6 },
  ];
  const total = parts.reduce((a, p) => a + p.bytes, 0);
  const share = total / MEMORY_BUDGET;
  return { layers, total, share, level: share > 0.75 ? 'bad' : share > 0.35 ? 'warn' : 'ok', parts };
}

/** Ways to use less memory, the ones that fit this file first. */
export function memoryTips(memory: MemoryReport, report: PerformanceReport): { title: string; detail: string }[] {
  const has = (key: Opportunity['key']) => report.opportunities.some((o) => o.key === key);
  const tips = [
    { weight: memory.layers > 3000 ? 3 : 0, title: 'Split big files.', detail: 'Move some layers to another page or a new file.' },
    { weight: has('hidden') || has('empty') ? 2 : 0, title: 'Clean up layers.', detail: 'Delete hidden layers and empty groups you don’t need.' },
    { weight: has('heavy') ? 2 : 1, title: 'Merge and simplify shapes.', detail: 'Join shapes that never move apart, and simplify heavy paths.' },
    { weight: report.pictureBytes > 1e6 ? 2 : 0, title: 'Shrink pictures.', detail: 'Use smaller pictures, or trace them into shapes.' },
  ];
  return tips.sort((a, b) => b.weight - a.weight).map(({ title, detail }) => ({ title, detail }));
}
