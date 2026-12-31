import { describe, expect, it } from 'vitest';
import type { StudioFile } from './files';
import { firstPageOf, onPage } from './firstPage';
import { packParts, readHead, readMot } from './mot';
import { pagePicture } from './pagePicture';
import { thumbBg } from './commands';

const svg = (inside: string, w = 100) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="100" viewBox="0 0 ${w} 100">${inside}</svg>`;
const at = (id: string, x: number, inside = `<rect width="50" height="50" fill="#${id}"/>`, free = false) => ({
  id,
  name: id,
  source: svg(inside),
  x,
  y: 0,
  ...(free ? { free } : {}),
});
const viewOf = (source: string) => /viewBox="([^"]+)"/.exec(source)![1].split(' ').map(Number);
/** Three pages, left on the last one. */
const file = {
  id: 'f',
  owner: 'me',
  name: 'Moon',
  source: at('aa0000', 0).source,
  frames: [at('cc0000', 0)],
  pages: [
    { id: 'p1', name: 'One', bg: '#ebebeb', frames: [at('aa0000', 0), at('aa1111', 300), at('aa2222', -200, undefined, true)] },
    { id: 'line', name: '---', frames: [] },
    { id: 'p2', name: 'Two', frames: [at('bb0000', 0)] },
    { id: 'p3', name: 'Three', bg: '#101010', frames: [] },
  ],
  pageId: 'p3',
} as unknown as StudioFile;

describe('a file’s picture in My files', () => {
  it('is its whole first page, wherever the file was left', () => {
    const { source, fill } = pagePicture(file);
    expect(fill).toBe(true);
    for (const c of ['#aa0000', '#aa1111', '#aa2222']) expect(source).toContain(c);
    expect(source).not.toContain('#cc0000');
    // 16:9, from the loose layer on the left to the artboard on the right, with the same room as Figma's at both sides.
    const [x, y, w, h] = viewOf(source);
    expect(w / h).toBeCloseTo(14 / 9);
    expect([-200 - x, x + w - 400].map((v) => v / w)).toEqual([expect.closeTo(12 / 381), expect.closeTo(12 / 381)]);
    expect(y + h / 2).toBeCloseTo(50);
    expect(thumbBg(file)).toBe('#ebebeb');
  });

  it('is the artboard set as its thumbnail, on any page, edge to edge, with that page’s colour', () => {
    const chosen = pagePicture({ ...file, thumbId: 'cc0000' });
    expect(chosen.source).toContain('#cc0000');
    expect(chosen.source).not.toContain('#aa0000');
    expect(chosen.fill).toBe(true);
    // A square one fills the width; what is over at the top and bottom is cut.
    expect(viewOf(chosen.source)).toEqual([0, expect.closeTo(17.857), 100, expect.closeTo(64.286)]);
    expect(thumbBg({ ...file, thumbId: 'cc0000' })).toBe('#101010');
    expect(pagePicture({ ...file, thumbId: 'bb0000' }).source).toContain('#bb0000');
    expect(pagePicture({ ...file, thumbId: 'gone' }).source).toContain('#aa1111');
  });

  it('shows one artboard zoomed to fit too, and an old file without a list of them', () => {
    const one = at('dd0000', 40);
    const { source, fill } = pagePicture({ source: one.source, frames: [one] });
    const [x, y, w, h] = viewOf(source);
    expect(fill).toBe(true);
    expect([-y / w, x + w / 2, h - 100 + y]).toEqual([expect.closeTo(12 / 381), expect.closeTo(90), expect.closeTo(-y)]);
    expect(viewOf(pagePicture({ source: one.source }).source)[2]).toBeCloseTo(w);
    expect(pagePicture({ source: 'one' })).toEqual({ source: 'one' });
  });
});

describe('the page a file opens on', () => {
  it('is the first one that is no divider', () => {
    expect(firstPageOf(file)!.id).toBe('p1');
    expect(firstPageOf({ ...file, pages: file.pages!.slice(1) })!.id).toBe('p2');
    expect(firstPageOf({})).toBeNull();
  });

  it('changing it moves every artboard to its own page, none lost', () => {
    const f = onPage(file, 'p1');
    expect([f.pageId, f.frames!.length, f.pages![0].frames.length, f.pages![3].frames[0].id]).toEqual(['p1', 3, 0, 'cc0000']);
    expect(onPage(f, 'p3')).toEqual(file);
    expect(onPage(file, 'line')).toBe(file);
    expect(onPage(file, undefined)).toBe(file);
    const away = { ...file, pages: file.pages!.map((p) => (p.id === 'p1' ? { ...p, frames: [], away: [0, 1] as [number, number] } : p)) };
    expect(onPage(away, 'p1')).toBe(away);
  });

  it('comes down first from Drive', async () => {
    const { blob, head } = await packParts(file);
    const first = await readHead(blob.slice(0, head));
    expect([first.pageId, first.frames!.length]).toEqual(['p1', 3]);
    expect(first.pages!.filter((p) => p.away).map((p) => p.id)).toEqual(['p2', 'p3']);
    const all = await readMot(blob);
    expect(onPage(all, 'p3')).toEqual((({ owner: _o, ...rest }) => (void _o, rest))(file));
  });
});
