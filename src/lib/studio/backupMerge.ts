/**
 * How this browser's files and the ones in Google Drive become one: what each file holds comes from the side where it
 * was drawn on last, and its star, name, project and Trash from the side where those were changed last. Pure, so two
 * computers can be tried out in a test.
 */
import type { StudioFile, StudioProject } from './files';

/** Files and projects deleted for good (id: when), so another computer's copy goes too instead of coming back. */
export type Gone = Record<string, number>;
export type Side = { files: StudioFile[]; projects: StudioProject[]; gone: Gone };
export type Merge = {
  putFiles: StudioFile[];
  dropFiles: string[];
  putProjects: StudioProject[];
  dropProjects: string[];
  gone: Gone;
  /** Files that weren't here, or had newer drawing there. */
  pulled: number;
  /** Files whose drawing here was replaced by a newer one. */
  redrawn: string[];
  /** The older drawing of each file drawn on both sides since the last sync (kept in its version history). */
  outdone: StudioFile[];
};

/** What a file is filed under, apart from what's in it. */
export const NOTES = ['name', 'projectId', 'trashedAt', 'favourite', 'tool', 'thumbId'] as const;

type Times = Pick<StudioFile, 'updatedAt' | 'savedAt' | 'notedAt'>;
export const drawnAt = (f: Times) => Math.max(f.updatedAt, f.savedAt ?? 0);
export const lastAt = (f: Times) => Math.max(drawnAt(f), f.notedAt ?? 0);
export const projectAt = (p: StudioProject) => Math.max(p.createdAt, p.notedAt ?? 0);

/** What something holds, whatever order it's in and however "nothing" is written; two that hold the same read the same. */
const textOf = (o: object): string =>
  JSON.stringify(
    Object.entries(o)
      .filter(([, v]) => v !== undefined && v !== null && v !== false && !(Array.isArray(v) && !v.length))
      .sort(([x], [y]) => (x < y ? -1 : 1)),
  );
const same = (a: object, b: object) => textOf(a) === textOf(b);
const pick = (f: StudioFile, notes: boolean) =>
  textOf(Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'notedAt' && (NOTES as readonly string[]).includes(k) === notes)));

function mergeFile(here: StudioFile, there: StudioFile): StudioFile {
  // (At the very same moment: every computer picks the same one, so they settle.)
  const later = (a: number, b: number, notes: boolean) => (b > a || (a === b && pick(there, notes) > pick(here, notes)) ? there : here);
  // (One still coming down from Drive holds no drawing: the other side's is the one.)
  const drawn = here.arriving && !there.arriving ? there : there.arriving && !here.arriving ? here : later(drawnAt(here), drawnAt(there), false);
  const noted = later(here.notedAt ?? 0, there.notedAt ?? 0, true);
  const next: StudioFile = { ...drawn };
  for (const k of NOTES) {
    if (noted[k] === undefined) delete next[k];
    else Object.assign(next, { [k]: noted[k] });
  }
  // (Where the rest of it is: as Drive's list says now. Its picture stays until a new one comes.)
  if (next.from && there.from && drawnAt(here) === drawnAt(there)) next.from = there.from;
  if (next.from && !next.cover && here.cover) next.cover = here.cover;
  if (noted.notedAt) next.notedAt = noted.notedAt;
  else delete next.notedAt;
  // Drawn on after it went to Trash on another computer: it's still in use.
  if (next.trashedAt !== null && drawnAt(next) > next.trashedAt) {
    next.trashedAt = null;
    next.notedAt = drawnAt(next);
  }
  return next;
}

const sameDrawing = (a: StudioFile, b: StudioFile) =>
  JSON.stringify([a.source, a.frames ?? null, a.pages ?? null]) === JSON.stringify([b.source, b.frames ?? null, b.pages ?? null]);

/**
 * What has to change here so this side holds both. `before`: Trash from earlier than this is over. `base`: when each
 * file was last drawn on as of the last sync.
 */
export function mergeSides(here: Side, there: Side, before = 0, base: Record<string, number> = {}): Merge {
  const gone: Gone = { ...there.gone };
  for (const [id, at] of Object.entries(here.gone)) gone[id] = Math.max(at, gone[id] ?? 0);
  const out: Merge = { putFiles: [], dropFiles: [], putProjects: [], dropProjects: [], gone, pulled: 0, redrawn: [], outdone: [] };

  const projects = new Map(here.projects.map((p) => [p.id, p]));
  const kept = new Set<string>();
  for (const p of [...here.projects, ...there.projects]) {
    const mine = projects.get(p.id);
    const theirs = p === mine ? there.projects.find((x) => x.id === p.id) : p;
    if (kept.has(p.id)) continue;
    const next = !mine ? p : theirs && projectAt(theirs) > projectAt(mine) ? theirs : mine;
    if (gone[p.id] !== undefined) {
      if (projectAt(next) <= gone[p.id]) {
        if (mine && !out.dropProjects.includes(p.id)) out.dropProjects.push(p.id);
        continue;
      }
      delete gone[p.id];
    }
    kept.add(p.id);
    if (next !== mine) out.putProjects.push(next);
  }

  const theirs = new Map(there.files.map((f) => [f.id, f]));
  const mine = new Map(here.files.map((f) => [f.id, f]));
  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const [a, b] = [mine.get(id), theirs.get(id)];
    let next = a && b ? mergeFile(a, b) : (a ?? b)!;
    const over = next.trashedAt !== null && next.trashedAt < before;
    if (over || (gone[id] !== undefined && (next.trashedAt !== null || lastAt(next) <= gone[id]))) {
      gone[id] = Math.max(gone[id] ?? 0, next.trashedAt ?? 0);
      if (a) out.dropFiles.push(id);
      continue;
    }
    delete gone[id]; // used again since, on another computer
    if (next.projectId && !kept.has(next.projectId)) next = { ...next, projectId: null };
    if (a && b && !a.arriving && !b.arriving && drawnAt(a) !== drawnAt(b)) {
      const newer = drawnAt(b) > drawnAt(a);
      if (newer) out.redrawn.push(id);
      if (drawnAt(a) !== base[id] && drawnAt(b) !== base[id] && !sameDrawing(a, b)) out.outdone.push(newer ? a : b);
    }
    if (a && same(a, next)) continue;
    out.putFiles.push(next);
    if (!a || (b && !b.arriving && drawnAt(b) > drawnAt(a))) out.pulled++;
  }
  return out;
}
