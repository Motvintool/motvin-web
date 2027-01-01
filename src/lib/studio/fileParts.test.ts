import { describe, expect, it } from 'vitest';
import { fromPieces, IN_PIECES, intoPieces, PieceGone, piecesOf, sameKept, type Piece } from './fileParts';
import type { StudioFile, StudioFrame } from './files';
import { roughSize } from './mot';

const draw = (n: number, size = 400_000) => `<svg id="${n}">${String(n % 10).repeat(size)}</svg>`;
const board = (n: number, size?: number): StudioFrame => ({ id: `b${n}`, name: `B${n}`, x: n, y: 0, source: draw(n, size) });
const big = (): StudioFile => ({
  id: 'f1',
  owner: 'me',
  tool: 'logo',
  name: 'Big',
  source: draw(1),
  frames: [board(1), board(2), board(9, 10)],
  pages: [
    { id: 'p1', name: 'One', frames: [] },
    { id: 'p2', name: 'Two', frames: [board(3), { ...board(3), id: 'twin' }] },
  ],
  pageId: 'p1',
  projectId: null,
  createdAt: 1,
  updatedAt: 1,
  trashedAt: null,
});
/** A pretend store for the pieces. */
function shelf() {
  const kept = new Map<string, Piece>();
  return {
    kept,
    write(f: StudioFile) {
      const r = intoPieces(f, new Set(kept.keys()));
      r.add.forEach((p) => kept.set(p.id, p));
      r.drop.forEach((id) => kept.delete(id));
      return r;
    },
    read: (f: StudioFile) => structuredClone(fromPieces(f, new Map(piecesOf(f).flatMap((id) => (kept.has(id) ? [[id, kept.get(id)!.source]] : []))))),
  };
}
const bare = ({ split: _split, ...f }: StudioFile) => (void _split, f);

describe('a big file in pieces', () => {
  it('comes back exactly as it was, each drawing kept once', () => {
    const s = shelf();
    const { file } = s.write(big());
    expect(JSON.stringify(file).length).toBeLessThan(2_000);
    expect(s.kept.size).toBe(3); // (the first artboard is the file's own drawing too; the twins are one)
    expect(bare(s.read(file))).toEqual(big());
    expect(roughSize(file)).toBe(roughSize(big()));
  });

  it('an edit writes only its own artboard, and the old drawing goes', () => {
    const s = shelf();
    const was = s.write(big()).file;
    const open = s.read(was);
    const next = { ...open, frames: open.frames!.map((x) => (x.id === 'b2' ? { ...x, source: draw(5) } : x)) };
    const r = s.write(next);
    expect(r.add.map((p) => p.source)).toEqual([draw(5)]);
    expect(r.drop).toHaveLength(1);
    expect(bare(s.read(r.file))).toEqual(bare(next));
  });

  it('a rename, or a patch over the file as it is kept, writes no drawing', () => {
    const s = shelf();
    const kept = s.write(big()).file;
    const r = s.write({ ...kept, name: 'New' });
    expect([r.add, r.drop]).toEqual([[], []]);
    expect(bare(s.read(r.file))).toEqual({ ...big(), name: 'New' });
    // The editor sends the page it has; the other page stays as it is kept.
    const p = s.write({ ...kept, source: draw(7), frames: [board(7)] });
    expect(p.add).toHaveLength(1);
    expect(bare(s.read(p.file))).toEqual({ ...big(), source: draw(7), frames: [board(7)] });
  });

  it('a small file stays whole, and one that got small is whole again', () => {
    const s = shelf();
    const small = { ...big(), source: draw(1, 5_000), frames: [board(1, 5_000)], pages: undefined };
    expect(s.write(small)).toEqual({ file: small, add: [], drop: [] });
    s.write(big());
    expect(s.write(small).file.split).toBeUndefined();
    expect(s.kept.size).toBe(0);
    expect(roughSize(big())).toBeGreaterThan(IN_PIECES);
  });

  it('never opens or saves with a hole in it', () => {
    const s = shelf();
    const { file } = s.write(big());
    s.kept.delete(piecesOf(file)[1]);
    expect(() => s.read(file)).toThrow(PieceGone);
    expect(() => s.write({ ...file, name: 'New' })).toThrow(PieceGone);
  });

  it('knows whether it was written again since it was read', () => {
    const s = shelf();
    const a = s.write(big()).file;
    expect(sameKept(a, s.read(a))).toBe(true);
    expect(sameKept(s.write({ ...a, name: 'New' }).file, s.read(a))).toBe(false);
    expect(sameKept(undefined, undefined)).toBe(true);
    expect(sameKept(undefined, a)).toBe(false);
  });
});
