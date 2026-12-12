import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { inspirationsDataDir, reviewFolder } from './reviews';

/** A doubt Claude wrote in its review: a rule that seemed wrong for this site, and why. Shown to the admin. */
export type ReviewDoubt = { about: string; doubt: string };

/**
 * Below this share of drawn pixels (ones that stand out from the background), a piece is blank: 0.02%, a few stray
 * pixels at most. Duolingo's plainest footer (pale links under a lot of white) is 0.33%; a top bar about 5%.
 */
const BLANK_INK = 0.0002;

async function inkShare(file: string): Promise<number> {
  const { data } = await sharp(file).resize({ width: 960 }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const count = new Uint32Array(256);
  for (const v of data) count[v] += 1;
  let bg = 0;
  for (let v = 1; v < 256; v++) if (count[v] > count[bg]) bg = v;
  let ink = 0;
  for (const v of data) if (Math.abs(v - bg) > 40) ink += 1;
  return data.length ? ink / data.length : 0;
}

type Expected = { navigations: number[]; menus: { heading: string; page: number }[] };
type SectionMeta = { sectionType?: string; heading?: string; parentPage?: string };

/**
 * What a person checking a site's upload would look at once the review is applied — the faults found by hand in the
 * Uxcel upload: a piece that came out blank, a menu lost or put on another top bar's page, a part's own top bar gone.
 * Compares the library as it now is with what the review said it keeps (its reviewed.json "expected"). Run before the
 * review folder is cleared. Also hands back the review's doubts.
 */
export async function checkSiteResult(app: string, version: string): Promise<{ problems: string[]; doubts: ReviewDoubt[] }> {
  const problems: string[] = [];
  let expected: Expected | null = null;
  let doubts: ReviewDoubt[] = [];
  try {
    const reviewed = JSON.parse(readFileSync(join(reviewFolder(app, 'site', version), 'reviewed.json'), 'utf-8')) as { expected?: Expected; doubts?: ReviewDoubt[] };
    expected = reviewed.expected ?? null;
    doubts = Array.isArray(reviewed.doubts) ? reviewed.doubts : [];
  } catch {
    // No review record (reviewed elsewhere, or an older review): only the pictures are checked.
  }
  const dir = join(inspirationsDataDir(), 'screens', 'site', app, 'versions', version);
  const sectionsDir = join(dir, 'sections');
  if (!existsSync(sectionsDir)) return { problems, doubts };

  // Every section as saved: its facts, its picture, and the page folder it is in.
  const sections: (SectionMeta & { file: string; folder: string })[] = [];
  const walk = (path: string, folder: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(path, entry.name), entry.name);
      else if (entry.name.endsWith('.json')) {
        try {
          const meta = JSON.parse(readFileSync(join(path, entry.name), 'utf-8')) as SectionMeta;
          sections.push({ ...meta, file: join(path, entry.name.replace(/\.json$/, '.webp')), folder });
        } catch {
          // An unreadable record is the library build's problem, not this check's.
        }
      }
    }
  };
  walk(sectionsDir, '');
  const named = (s: SectionMeta & { folder: string }) => `the ${s.heading ? `"${s.heading}"` : s.sectionType ?? 'section'} piece${s.folder ? ` on ${s.folder}` : ''}`;

  // A piece that came out blank: nothing drawn on it.
  for (const s of sections) {
    if (!existsSync(s.file)) continue;
    try {
      if ((await inkShare(s.file)) < BLANK_INK) problems.push(`${named(s)} is blank (nothing drawn on it) — remove it`);
    } catch {
      // A picture that can't be read is not called blank.
    }
  }

  if (expected) {
    const pageOf = (s: SectionMeta) => Number(String(s.parentPage ?? '').match(/(\d+)$/)?.[1] ?? NaN);
    const same = (a: string | undefined, b: string) => String(a ?? '').trim().toLowerCase() === b.trim().toLowerCase();
    // Each menu the review kept: in the library, on its top bar's first page.
    const used = new Set<(typeof sections)[number]>();
    for (const m of expected.menus) {
      const here = sections.find((s) => !used.has(s) && s.sectionType === 'nav-menu' && same(s.heading, m.heading) && pageOf(s) === m.page);
      if (here) { used.add(here); continue; }
      const elsewhere = sections.find((s) => !used.has(s) && s.sectionType === 'nav-menu' && same(s.heading, m.heading));
      if (elsewhere) {
        used.add(elsewhere);
        problems.push(`the "${m.heading}" is on page ${pageOf(elsewhere)}, but belongs on page ${m.page} (the first page with its top bar)`);
      } else problems.push(`the "${m.heading}" the review kept is missing from the library`);
    }
    // Each top bar the review kept: on its page.
    for (const n of expected.navigations) {
      if (!sections.some((s) => s.sectionType === 'navigation' && pageOf(s) === n)) problems.push(`the top bar (Navigation) of page ${n} the review kept is missing from the library`);
    }
  }
  return { problems, doubts };
}
