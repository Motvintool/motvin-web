/**
 * Path data (`d`) for the Icons Studio: parse into absolute segments, edit
 * points, and write it back out.
 *
 * Every segment keeps absolute coordinates, so moving one point never drags the
 * rest of a relative path along with it; the original letter case is kept so a
 * plain re-save looks like what the author wrote. Pure string work, no DOM.
 */

export type Point = [number, number];

export type SegCmd = 'M' | 'L' | 'C' | 'S' | 'Q' | 'T' | 'A' | 'Z';

export type Segment = {
  cmd: SegCmd;
  /** Written relative (lower case) in the source. */
  rel: boolean;
  /** For L segments that were written as H or V. */
  hv?: 'H' | 'V';
  /** End point (absolute). Absent for Z. */
  end?: Point;
  /** First control point: C and Q. */
  c1?: Point;
  /** Second control point: C and S. */
  c2?: Point;
  /** Arc parameters: rx, ry, x-axis rotation, large-arc flag, sweep flag. */
  arc?: [number, number, number, number, number];
  /** Where this segment sits in the original `d` text. */
  srcStart?: number;
  srcEnd?: number;
};

export type PointRole = 'end' | 'c1' | 'c2';

export type Handle = {
  seg: number;
  role: PointRole;
  at: Point;
  /** Point a control handle hangs from (drawn as a line). */
  anchor?: Point;
};

// Sticky (`y`): read at `lastIndex`, without slicing the rest of the text for each number.
const NUMBER = /[+-]?(?:\d*\.\d+|\d+\.?)(?:[eE][+-]?\d+)?/y;
const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

// The last few long paths read, and what they read as. One drag frame of a traced shape's points reads the same
// 100k-character path a dozen times over (points, handles, corners, the panel), so a long path is read once and each
// caller gets its own copy, to change as it likes.
const LONG = 4000;
const READ = new Map<string, Segment[]>();

const copySeg = (s: Segment): Segment => {
  const o: Segment = { ...s };
  if (s.end) o.end = [s.end[0], s.end[1]];
  if (s.c1) o.c1 = [s.c1[0], s.c1[1]];
  if (s.c2) o.c2 = [s.c2[0], s.c2[1]];
  if (s.arc) o.arc = [...s.arc];
  return o;
};

/** Parses path data. Stops quietly at the first thing it can't read. */
export function parsePath(d: string): Segment[] {
  if (d.length < LONG) return readPath(d);
  let segs = READ.get(d);
  if (segs) READ.delete(d);
  else {
    segs = readPath(d);
    if (READ.size >= 8) READ.delete(READ.keys().next().value!);
  }
  READ.set(d, segs);
  return segs.map(copySeg);
}

function readPath(d: string): Segment[] {
  const segs: Segment[] = [];
  let i = 0;
  let cur: Point = [0, 0];
  let start: Point = [0, 0];
  let letter = '';

  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++;
  };
  const num = (): number | null => {
    skip();
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(d);
    if (!m) return null;
    i += m[0].length;
    return parseFloat(m[0]);
  };
  const flag = (): number | null => {
    skip();
    const c = d[i];
    if (c === '0' || c === '1') {
      i++;
      return c === '1' ? 1 : 0;
    }
    return null;
  };

  for (;;) {
    skip();
    if (i >= d.length) break;
    const segStart = i;
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(d[i])) {
      letter = d[i];
      i++;
    } else if (!letter || letter === 'Z' || letter === 'z') {
      break; // a number with no command to repeat
    } else if (letter === 'M') {
      letter = 'L';
    } else if (letter === 'm') {
      letter = 'l';
    }
    const upper = letter.toUpperCase();
    const rel = letter !== upper;
    if (upper === 'Z') {
      segs.push({ cmd: 'Z', rel, srcStart: segStart, srcEnd: i });
      cur = [start[0], start[1]];
      continue;
    }
    const args: number[] = [];
    for (let k = 0; k < ARGS[upper]; k++) {
      const v = upper === 'A' && (k === 3 || k === 4) ? flag() : num();
      if (v === null) return segs;
      args.push(v);
    }
    const ox = rel ? cur[0] : 0;
    const oy = rel ? cur[1] : 0;
    const seg: Segment = { cmd: 'L', rel, srcStart: segStart, srcEnd: i };
    switch (upper) {
      case 'M':
        seg.cmd = 'M';
        seg.end = [args[0] + ox, args[1] + oy];
        start = seg.end;
        break;
      case 'L':
        seg.end = [args[0] + ox, args[1] + oy];
        break;
      case 'H':
        seg.hv = 'H';
        seg.end = [args[0] + ox, cur[1]];
        break;
      case 'V':
        seg.hv = 'V';
        seg.end = [cur[0], args[0] + oy];
        break;
      case 'C':
        seg.cmd = 'C';
        seg.c1 = [args[0] + ox, args[1] + oy];
        seg.c2 = [args[2] + ox, args[3] + oy];
        seg.end = [args[4] + ox, args[5] + oy];
        break;
      case 'S':
        seg.cmd = 'S';
        seg.c2 = [args[0] + ox, args[1] + oy];
        seg.end = [args[2] + ox, args[3] + oy];
        break;
      case 'Q':
        seg.cmd = 'Q';
        seg.c1 = [args[0] + ox, args[1] + oy];
        seg.end = [args[2] + ox, args[3] + oy];
        break;
      case 'T':
        seg.cmd = 'T';
        seg.end = [args[0] + ox, args[1] + oy];
        break;
      case 'A':
        seg.cmd = 'A';
        seg.arc = [args[0], args[1], args[2], args[3], args[4]];
        seg.end = [args[5] + ox, args[6] + oy];
        break;
    }
    cur = seg.end as Point;
    segs.push(seg);
  }
  return segs;
}

/** A number written short: rounded, no trailing zeros, never "-0". */
const TENS = [1, 10, 100, 1000, 10000, 100000, 1000000];
export function fmt(n: number, precision = 3): string {
  // Already short (a whole number, or no more decimals than kept): written as is, without toFixed (the slow part of
  // rewriting a big file). The same text toFixed gives: n is that decimal to well within half its last place.
  const ten = TENS[precision];
  if (ten !== undefined && Number.isFinite(n)) {
    const k = n * ten;
    if (Number.isInteger(k) && Math.abs(k) < 1e15) {
      const r = k / ten;
      return String(Object.is(r, -0) ? 0 : r);
    }
  }
  const r = Number(n.toFixed(precision));
  return String(Object.is(r, -0) ? 0 : r);
}

/** Joins numbers the compact way: a minus sign needs no space before it. */
function joinNums(values: string[]): string {
  let out = '';
  for (const v of values) {
    if (!out) out = v;
    else out += v.startsWith('-') ? v : ` ${v}`;
  }
  return out;
}

export type SerializeOptions = {
  precision?: number;
  /** keep = each segment's own letter case; shortest = whichever writes shorter. */
  mode?: 'keep' | 'shortest';
};

/** Writes segments back out as path data. */
export function serializePath(segs: Segment[], options: SerializeOptions = {}): string {
  const precision = options.precision ?? 3;
  const mode = options.mode ?? 'keep';
  const f = (n: number) => fmt(n, precision);
  let cur: Point = [0, 0];
  let start: Point = [0, 0];
  let prevLetter = '';
  let out = '';

  const emit = (letter: string, nums: string[]) => {
    // A letter can be left out when it repeats, or when a line follows a move.
    const implicit =
      nums.length > 0 &&
      ((letter === prevLetter && letter !== 'M' && letter !== 'm') || (prevLetter === 'M' && letter === 'L') || (prevLetter === 'm' && letter === 'l'));
    const body = joinNums(nums);
    out += implicit ? (body.startsWith('-') ? body : ` ${body}`) : letter + body;
    prevLetter = letter;
  };

  for (const seg of segs) {
    if (seg.cmd === 'Z') {
      emit(seg.rel && mode === 'keep' ? 'z' : 'Z', []);
      cur = [start[0], start[1]];
      continue;
    }
    const end = seg.end as Point;
    const options2: { letter: string; nums: string[]; rel: boolean }[] = [];
    // A line's H / V form, worked out once (only when it may be used: it was half the time of rewriting a big file).
    let same: [boolean, boolean] | null = null;
    // Only the form that can be picked is written: both when the shorter one wins, else the segment's own.
    for (const rel of mode === 'shortest' ? [false, true] : [!!seg.rel]) {
      const ox = rel ? cur[0] : 0;
      const oy = rel ? cur[1] : 0;
      const p = (pt: Point) => [f(pt[0] - ox), f(pt[1] - oy)];
      let letter: string = seg.cmd;
      let nums: string[];
      switch (seg.cmd) {
        case 'M':
        case 'T':
          nums = p(end);
          break;
        case 'L': {
          if (!same && (mode === 'shortest' || seg.hv))
            same = [fmt(end[1], precision) === fmt(cur[1], precision), fmt(end[0], precision) === fmt(cur[0], precision)];
          const [sameY, sameX] = same ?? [false, false];
          const allowH = mode === 'shortest' ? sameY : seg.hv === 'H' && sameY;
          const allowV = mode === 'shortest' ? sameX : seg.hv === 'V' && sameX;
          if (allowH && !(allowV && seg.hv === 'V')) {
            letter = 'H';
            nums = [f(end[0] - ox)];
          } else if (allowV) {
            letter = 'V';
            nums = [f(end[1] - oy)];
          } else {
            nums = p(end);
          }
          break;
        }
        case 'C':
          nums = [...p(seg.c1 as Point), ...p(seg.c2 as Point), ...p(end)];
          break;
        case 'S':
          nums = [...p(seg.c2 as Point), ...p(end)];
          break;
        case 'Q':
          nums = [...p(seg.c1 as Point), ...p(end)];
          break;
        case 'A': {
          const a = seg.arc as number[];
          nums = [f(a[0]), f(a[1]), f(a[2]), String(a[3] ? 1 : 0), String(a[4] ? 1 : 0), ...p(end)];
          break;
        }
        default:
          nums = [];
      }
      options2.push({ letter: rel ? letter.toLowerCase() : letter, nums, rel });
    }
    let pick = options2[0];
    if (mode === 'shortest') {
      const len = (o: { nums: string[] }) => joinNums(o.nums).length;
      pick = len(options2[1]) <= len(options2[0]) ? options2[1] : options2[0];
      // The very first move reads the same either way; lower case is the house style.
      if (!out && seg.cmd === 'M') pick = options2[1];
    }
    emit(pick.letter, pick.nums);
    cur = end;
    if (seg.cmd === 'M') start = end;
  }
  return out;
}

/** Start point of each segment (the current point before it runs). */
function startPoints(segs: Segment[]): Point[] {
  const starts: Point[] = [];
  let cur: Point = [0, 0];
  let start: Point = [0, 0];
  for (const seg of segs) {
    starts.push(cur);
    if (seg.cmd === 'Z') cur = start;
    else {
      cur = seg.end as Point;
      if (seg.cmd === 'M') start = cur;
    }
  }
  return starts;
}

/** Every draggable point of a path, control points included. */
export function pathHandles(segs: Segment[]): Handle[] {
  const starts = startPoints(segs);
  const handles: Handle[] = [];
  segs.forEach((seg, index) => {
    if (seg.cmd === 'Z' || !seg.end) return;
    if (seg.c1) handles.push({ seg: index, role: 'c1', at: seg.c1, anchor: starts[index] });
    if (seg.c2) handles.push({ seg: index, role: 'c2', at: seg.c2, anchor: seg.end });
    handles.push({ seg: index, role: 'end', at: seg.end });
  });
  return handles;
}

const clone = (segs: Segment[]): Segment[] =>
  segs.map((s) => ({
    ...s,
    end: s.end ? [s.end[0], s.end[1]] : undefined,
    c1: s.c1 ? [s.c1[0], s.c1[1]] : undefined,
    c2: s.c2 ? [s.c2[0], s.c2[1]] : undefined,
    arc: s.arc ? ([...s.arc] as Segment['arc']) : undefined,
  }));

/** Moves one point of one segment. */
export function setPathPoint(segs: Segment[], index: number, role: PointRole, at: Point): Segment[] {
  const next = clone(segs);
  const seg = next[index];
  if (!seg || seg.cmd === 'Z') return next;
  if (role === 'end' && seg.end) {
    // Bezier handles ride along with their end point, like in any vector tool.
    const dx = at[0] - seg.end[0];
    const dy = at[1] - seg.end[1];
    if (seg.c2) seg.c2 = [seg.c2[0] + dx, seg.c2[1] + dy];
    const after = next[index + 1];
    if (after && after.cmd === 'C' && after.c1) after.c1 = [after.c1[0] + dx, after.c1[1] + dy];
    seg.end = at;
  } else if (role === 'c1' && seg.c1) seg.c1 = at;
  else if (role === 'c2' && seg.c2) seg.c2 = at;
  return next;
}

/** Applies a point mapping to every coordinate of a path. */
export function mapPath(
  segs: Segment[],
  map: (p: Point) => Point,
  mirrored = false,
  arcMap?: (arc: NonNullable<Segment['arc']>) => NonNullable<Segment['arc']>,
): Segment[] {
  return clone(segs).map((s) => {
    if (s.end) s.end = map(s.end);
    if (s.c1) s.c1 = map(s.c1);
    if (s.c2) s.c2 = map(s.c2);
    if (s.arc && mirrored) {
      s.arc = [s.arc[0], s.arc[1], -s.arc[2], s.arc[3], s.arc[4] ? 0 : 1];
    }
    if (s.arc && arcMap) s.arc = arcMap(s.arc);
    return s;
  });
}

/** Removes one point. A removed move hands its start to the next segment. */
export function deletePathPoint(segs: Segment[], index: number): Segment[] {
  const next = clone(segs);
  const seg = next[index];
  if (!seg) return next;
  next.splice(index, 1);
  if (seg.cmd === 'M') {
    const after = next[index];
    if (after && after.cmd !== 'M' && after.cmd !== 'Z') {
      next[index] = { cmd: 'M', rel: after.rel, end: after.end };
    }
  }
  // Drop moves left with nothing to draw.
  return next.filter((s, k) => {
    if (s.cmd !== 'M') return !(s.cmd === 'Z' && (k === 0 || next[k - 1].cmd === 'M' || next[k - 1].cmd === 'Z'));
    const following = next[k + 1];
    return Boolean(following && following.cmd !== 'M' && following.cmd !== 'Z');
  });
}

/** Cuts a path in two at the end point of segment `index`. */
export function splitPathAt(segs: Segment[], index: number): [Segment[], Segment[]] | null {
  const seg = segs[index];
  if (!seg || !seg.end || seg.cmd === 'M' || index >= segs.length - 1) return null;
  const first = clone(segs.slice(0, index + 1));
  const rest = clone(segs.slice(index + 1));
  if (!rest.some((s) => s.cmd !== 'Z' && s.cmd !== 'M')) return null;
  // A close later in the same subpath would now snap to the cut; draw it as a line to the old start instead.
  let subStart: Point = [0, 0];
  for (let k = index; k >= 0; k--) {
    if (segs[k].cmd === 'M') {
      subStart = segs[k].end as Point;
      break;
    }
  }
  for (let k = 0; k < rest.length; k++) {
    if (rest[k].cmd === 'M') break;
    if (rest[k].cmd === 'Z') {
      rest[k] = { cmd: 'L', rel: rest[k].rel, end: [subStart[0], subStart[1]] };
      break;
    }
  }
  const second: Segment[] = [{ cmd: 'M', rel: false, end: [seg.end[0], seg.end[1]] }, ...rest];
  return [first, second];
}

/** One path per subpath (each move starts a new one). */
export function splitSubpaths(segs: Segment[]): Segment[][] {
  const parts: Segment[][] = [];
  for (const seg of clone(segs)) {
    if (seg.cmd === 'M' || !parts.length) parts.push([]);
    parts[parts.length - 1].push(seg);
  }
  return parts.filter((p) => p.length > 1);
}

/** Bounding box over every point, control points included. */
export function pathBounds(segs: Segment[]): [number, number, number, number] | null {
  const pts = pathHandles(segs).map((h) => h.at);
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
