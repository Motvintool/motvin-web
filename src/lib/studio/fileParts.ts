/**
 * A big file is kept in pieces: each artboard's drawing on its own, beside the file with everything else. So an edit
 * writes the artboard it's in, not all of a 100 MB file, and a file can hold more than a browser keeps as one.
 *
 * A piece is named after its drawing's fingerprint and never changes: a new drawing is a new piece, and the old one goes
 * in the same step. So a file and its pieces always fit together, whichever tab wrote them. A small file stays whole.
 */
import { roughSize } from './mot';
import { notePrint, printOf, printOfFrame } from './saveKey';
import type { StudioFile, StudioFrame } from './files';

/** Files of more letters than this are kept in pieces. */
export const IN_PIECES = 1_000_000;
/** A drawing of fewer letters than this stays with the file. */
const SMALL = 1_000;

export type Piece = { id: string; file: string; source: string };
/** What a file in pieces keeps of that; `rev`: which writing of it this is. */
export type Split = { rev: string; source?: string; len?: number };
/** An artboard whose drawing is a piece (`source` is empty then). */
type Bare = StudioFrame & { part?: string; len?: number };

export class PieceGone extends Error {
  constructor() {
    super('Part of this file can’t be read in this browser.');
  }
}

const boards = (f: Pick<StudioFile, 'frames' | 'pages'>): Bare[] => [...(f.frames ?? []), ...(f.pages ?? []).flatMap((p) => p.frames)];
const hasPieces = (f: StudioFile) => boards(f).some((x) => x.part) || (!f.source && !!f.split?.source);

/** What to write for a file: `have` are the pieces of it that are there now. */
export function intoPieces(f: StudioFile, have: Set<string>): { file: StudioFile; add: Piece[]; drop: string[] } {
  if (!hasPieces(f) && roughSize({ ...f, split: undefined }) <= IN_PIECES) {
    const { split: _split, ...file } = f;
    void _split;
    return { file, add: [], drop: [...have] };
  }
  const add = new Map<string, Piece>();
  const used = new Set<string>();
  const keep = (id: string) => {
    if (!have.has(id)) throw new PieceGone();
    used.add(id);
    return id;
  };
  const piece = (source: string, print: string): string => {
    const id = `${f.id}~${print}`;
    if (!have.has(id)) add.set(id, { id, file: f.id, source });
    used.add(id);
    return id;
  };
  const bare = (list: StudioFrame[]): StudioFrame[] =>
    list.map((x: Bare) => {
      if (x.part) return (keep(x.part), x);
      if (x.source.length < SMALL) return x;
      return { ...x, source: '', part: piece(x.source, printOfFrame(x)), len: x.source.length } as StudioFrame;
    });
  const split: Split = { rev: crypto.randomUUID() };
  let source = f.source;
  if (!source && f.split?.source) Object.assign(split, { source: keep(f.split.source), len: f.split.len });
  else if (source.length >= SMALL) {
    // (Mostly it's one of its artboards.)
    const same = boards(f).find((x) => x.source === source);
    Object.assign(split, { source: piece(source, same ? printOfFrame(same) : printOf(source)), len: source.length });
    source = '';
  }
  const file: StudioFile = {
    ...f,
    source,
    ...(f.frames ? { frames: bare(f.frames) } : {}),
    ...(f.pages ? { pages: f.pages.map((p) => (p.frames.length ? { ...p, frames: bare(p.frames) } : p)) } : {}),
    split,
  };
  return { file, add: [...add.values()], drop: [...have].filter((id) => !used.has(id)) };
}

/** A piece's drawing's fingerprint. */
export const printOfPiece = (id: string): string => id.slice(id.lastIndexOf('~') + 1);

/** The pieces a file as it's kept needs. */
export const piecesOf = (f: StudioFile): string[] => [
  ...new Set([...boards(f).flatMap((x) => (x.part ? [x.part] : [])), ...(!f.source && f.split?.source ? [f.split.source] : [])]),
];

/** The file with every drawing in it again. Throws when one is missing: a file is never opened with a hole in it. */
export function fromPieces(f: StudioFile, pieces: Map<string, string>): StudioFile {
  if (!f.split) return f;
  const read = (id: string) => {
    const s = pieces.get(id);
    if (s === undefined) throw new PieceGone();
    return s;
  };
  const whole = (list: StudioFrame[]): StudioFrame[] =>
    list.map((x: Bare) => {
      if (!x.part) return x;
      const { part, len: _len, ...rest } = x;
      void _len;
      return notePrint({ ...rest, source: read(part) }, printOfPiece(part));
    });
  return {
    ...f,
    source: !f.source && f.split.source ? read(f.split.source) : f.source,
    ...(f.frames ? { frames: whole(f.frames) } : {}),
    ...(f.pages ? { pages: f.pages.map((p) => (p.frames.length ? { ...p, frames: whole(p.frames) } : p)) } : {}),
  };
}

/** Whether a file as it's kept now is still the one that was read. */
export const sameKept = (kept: StudioFile | undefined, was: StudioFile | undefined): boolean =>
  kept?.split || was?.split ? kept?.split?.rev === was?.split?.rev : JSON.stringify(kept) === JSON.stringify(was);
