import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspirationsDataDir } from './reviews';
import { rebuildLibrary } from './siteImport';

/**
 * The site inspector's record (written by tools/site-review/inspect-site.mjs): what Claude fixed in a site's upload
 * after its review, each with its reason, what it only noted, and the backup of the site from before the first fix.
 */
export type InspectionFix = { do: 'restore' | 'remove' | 'move' | 'retype'; key: string; page: number; what: string; why: string };
export type InspectionLog = { fixes: InspectionFix[]; notes: { note: string }[]; backup: string | null; done: boolean; undone?: boolean };

export const inspectionDir = (app: string, version: string) => join(inspirationsDataDir(), '..', 'inspections', `${app}-site-${version}`);

export function readInspection(app: string, version: string): InspectionLog | null {
  try {
    return JSON.parse(readFileSync(join(inspectionDir(app, version), 'inspection.json'), 'utf-8')) as InspectionLog;
  } catch {
    return null;
  }
}

/** A new inspection starts with nothing from an earlier one (its log and backup). */
export function clearInspection(app: string, version: string): void {
  rmSync(inspectionDir(app, version), { recursive: true, force: true });
}

/**
 * Puts the site back as it was before the inspector's first fix (Agent Upload's Undo) and rebuilds the library.
 * False when there is nothing to undo.
 */
export async function undoInspection(app: string, version: string): Promise<boolean> {
  const log = readInspection(app, version);
  const backup = join(inspectionDir(app, version), 'backup');
  if (!log || log.undone || !existsSync(backup)) return false;
  const versionDir = join(inspirationsDataDir(), 'screens', 'site', app, 'versions', version);
  rmSync(versionDir, { recursive: true, force: true });
  cpSync(backup, versionDir, { recursive: true });
  await rebuildLibrary();
  writeFileSync(join(inspectionDir(app, version), 'inspection.json'), `${JSON.stringify({ ...log, undone: true, undoneAt: new Date().toISOString() }, null, 2)}\n`);
  return true;
}
