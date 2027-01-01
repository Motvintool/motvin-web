/**
 * Speed limits for the work the editor does on every frame of an edit, on a file like a High-detail trace: one
 * shape of about 100k characters and hundreds of loops, plus 160 small ones. `npm run build` runs this first
 * (`check:speed`), so a change that makes a drag slow again fails the build instead of shipping.
 *
 * Each limit is several times what it takes today, so a busy machine doesn't fail it, but work that grows with the
 * square of the shape (each corner reading the whole path again, say) is far over it.
 */
import { describe, expect, it } from 'vitest';
import { listColors, moveHandleIn, selectionBounds, setSelectionBox } from './edit';
import { sceneOf } from './gl/scene';
import { parsePath } from './pathData';
import { roundedCorners } from './points';
import { shapeHandles } from './shapes';
import { attr, parseSvg } from './svgDoc';

// A blob loop like a tracer draws: curves with short straight bits between them (each curve could be a rounded corner).
function blob(cx: number, cy: number, r: number, n: number, seed: number): string {
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (0.8 + 0.2 * Math.sin(i * 1.7 + seed));
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
  });
  const f = (v: number) => v.toFixed(2);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i <= n; i++) {
    const p = pts[(i - 1) % n];
    const q = pts[i % n];
    if (i % 2 === 0) d += `L${f(q[0])} ${f(q[1])}`;
    else
      d += `C${f(p[0] + (q[0] - p[0]) / 3 + 1)} ${f(p[1] + (q[1] - p[1]) / 3)} ${f(q[0] - (q[0] - p[0]) / 3)} ${f(q[1] - (q[1] - p[1]) / 3 - 1)} ${f(q[0])} ${f(q[1])}`;
  }
  return d + 'Z';
}

// The big shape: an outer loop with 400 holes, about 100k characters.
const holes = Array.from({ length: 400 }, (_, i) => blob(40 + (i % 20) * 22, 40 + Math.floor(i / 20) * 22, 8, 10, i)).join('');
const bigD = blob(250, 250, 260, 60, 0) + holes;
const small = Array.from({ length: 160 }, (_, i) => `<path d="${blob(20 + (i % 16) * 30, 600 + Math.floor(i / 16) * 30, 10, 12, i)}" fill="#000"/>`).join('');
const SOURCE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 900"><g data-mvs-name="Trace"><path d="${bigD}" fill="#000" fill-rule="evenodd"/>${small}</g></svg>`;

// The big shape changed a little each time, as a drag does, so nothing remembered from the last run helps.
let runNo = 0;
const changed = () => SOURCE.replace(bigD, bigD.slice(0, -1) + ' '.repeat(++runNo) + 'Z');

/** The middle of a few runs, in ms (the first run warms up). */
function ms(f: () => unknown, runs = 5): number {
  f();
  const t: number[] = [];
  for (let i = 0; i < runs; i++) {
    const a = performance.now();
    f();
    t.push(performance.now() - a);
  }
  return t.sort((a, b) => a - b)[runs >> 1];
}

describe('speed of one edit frame on a High-detail trace', () => {
  const doc = parseSvg(SOURCE);
  const big = doc.shapes.find((n) => n.tag === 'path' && (attr(n, 'd')?.length ?? 0) > 50_000)!;
  const handles = shapeHandles(big);
  const mid = handles[handles.length >> 1];

  it('the test file is as big as a real trace', () => {
    expect(bigD.length).toBeGreaterThan(90_000);
    expect(doc.shapes.length).toBeGreaterThan(160);
    expect(handles.length).toBeGreaterThan(3000);
  });

  // Reading and writing the file and the big shape.
  it('reads the file', () => expect(ms(() => parseSvg(SOURCE))).toBeLessThan(150));
  it('reads the big shape', () => expect(ms(() => parsePath(bigD + ' '.repeat(++runNo)))).toBeLessThan(60));
  it('lists the big shape’s points', () => expect(ms(() => shapeHandles(big))).toBeLessThan(60));
  it('moves one point', () => expect(ms(() => moveHandleIn(SOURCE, big.id, mid.key, [mid.at[0] + 1, mid.at[1] + 1]))).toBeLessThan(80));

  // What draws around the edit.
  it('finds rounded corners (the corner dots)', () => expect(ms(() => roundedCorners(bigD))).toBeLessThan(80));
  it('cuts the drawing into triangles for the graphics card', () =>
    expect(ms(() => sceneOf(parseSvg(changed()), { tol: 0.25, color: () => [0, 0, 0, 1], currentColor: '#000' }), 3)).toBeLessThan(400));
  it('resizes every shape (rewrites them all, each move of a resize)', () => {
    const all = doc.shapes.map((n) => n.id);
    let k = 0;
    expect(ms(() => setSelectionBox(SOURCE, all, { x: 10, y: 10, w: 400 + ++k, h: 380 }), 3)).toBeLessThan(250);
  });
  it('lists colours and the selection box', () => {
    expect(ms(() => listColors(parseSvg(changed())), 3)).toBeLessThan(300);
    expect(ms(() => selectionBounds(doc, [big.id]))).toBeLessThan(80);
  });
});
