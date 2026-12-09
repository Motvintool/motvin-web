import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIST_STEP } from './listing';

/**
 * The list rules, checked on the code itself (they fail the tests, so a new page can't quietly break them):
 *
 * 1. A list on a page comes through usePagedList with a definition from lists.ts — never "fetch everything, show some".
 * 2. The old whole-library calls are gone from browser code, and stay gone.
 * 3. Nothing on the site reads the whole library — not even its server: the search box and Buddy are answered by the
 *    backend (guide module), beside the data.
 * 4. No request asks for more than one batch (LIST_STEP.showcase at most), except the few named below, each with why.
 * 5. No list is fetched one request per item (a loop of requests); things asked for by id come in one request.
 */
const SRC = join(__dirname, '..', '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}
const all = files(SRC).map((path) => ({ path: relative(SRC, path), text: readFileSync(path, 'utf8') }));

/** The text of a call's arguments, from just after its "(" to the matching ")". */
function argsAt(text: string, open: number): string {
  let depth = 1;
  let i = open;
  while (depth && i < text.length) {
    const c = text[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    i++;
  }
  return text.slice(open, i - 1);
}

/** Every list definition lists.ts exports (a function returning a ListDef), read from the file itself. */
const DEFINITION_NAMES = [...readFileSync(join(__dirname, 'lists.ts'), 'utf8').matchAll(/export function (\w+)(?:<[^>]*>)?\([^)]*\)\s*:\s*ListDef</g)].map((m) => m[1]);
const DEFINITIONS = new RegExp(`\\b(${DEFINITION_NAMES.join('|')})\\(`);

describe('list rules', () => {
  it('every usePagedList list comes from a lists.ts definition', () => {
    const wrong: string[] = [];
    for (const { path, text } of all) {
      if (path.endsWith('usePagedList.ts')) continue;
      for (const m of text.matchAll(/usePagedList(?:<[^>]*(?:<[^>]*>[^>]*)?>)?\(/g)) {
        const args = argsAt(text, m.index! + m[0].length);
        if (!DEFINITIONS.test(args)) wrong.push(`${path}: usePagedList(${args.slice(0, 60)}…)`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the old whole-library calls are gone from browser code', () => {
    const OLD = /\b(listApps|listFlows|listPatterns|listSiteScreens|listAllSiteScreens|appFacets|useApps)\s*\(|inspirationsApi\s*\.getApp\(/;
    const wrong = all.filter(({ text }) => OLD.test(text)).map(({ path, text }) => `${path}: ${text.match(OLD)![0]}`);
    expect(wrong).toEqual([]);
  });

  it('nothing on the site reads the whole library', () => {
    // The old whole-library answers, by their address: never asked for (by id, a page's few, is fine).
    // Written as a plain address ('/apps') or after a base (`${apiBase()}/apps`) — both are caught.
    const WHOLE = /(?:['"`]|\})\/(site-screens|app-facets|apps|flows|patterns)(\?(?!ids=)[^'"`]*)?['"`]/;
    const wrong = all.filter(({ text }) => WHOLE.test(text)).map(({ path, text }) => `${path}: ${text.match(WHOLE)![0]}`);
    expect(wrong).toEqual([]);
  });

  it('no list is fetched one request per item', () => {
    // A loop of requests, one per id ("30 saved screens = 30 requests"), instead of one request for them all.
    // Allowed only where each request is itself a batch, each named with why.
    const BATCHED: Record<string, string> = {
      'components/inspirations/AppsGrid.tsx': 'one request per 100 apps (the backend’s most).',
      'lib/inspirations/api.ts': 'one request per 100 (or 50) ids.',
      'components/landing/inspirations/useLandingLibrary.ts': 'one request per platform group (at most 3).',
    };
    const LOOP = /\.map\(\s*\(?[\w, ]*\)?\s*=>\s*inspirationsApi\s*\.(?!mediaUrl)\w+\(/;
    const wrong = all.filter(({ path, text }) => !BATCHED[path] && LOOP.test(text)).map(({ path, text }) => `${path}: ${text.match(LOOP)![0]}`);
    expect(wrong).toEqual([]);
  });

  it('a search never sends every result: its tabs are only counted (brief)', () => {
    // /search lists the screens a batch at a time; its apps, flows and patterns come from /search-list. A call that
    // isn't a screenshot-text search must ask for counts only (`brief`), or it would get every result in full.
    const wrong: string[] = [];
    for (const { path, text } of all) {
      for (const m of text.matchAll(/inspirationsApi\s*\.search\(/g)) {
        const args = argsAt(text, m.index! + m[0].length);
        if (!/'text'/.test(args) && !/brief/.test(args) && !/pageFilters/.test(args)) wrong.push(`${path}: search(${args.slice(0, 60)}…)`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('no request asks for more than one batch', () => {
    // Each exception, with why it may ask for more.
    const EXCEPTIONS: Record<string, string> = {
      'lib/inspirations/screensOf.ts': '"Download all" of one app: the download needs every screen, fetched on click.',
      'components/inspirations/ScreenPreviewModal.tsx': 'the preview’s stepping window around the open screen (Nearby).',
      'lib/inspirations/storeStats.ts': 'Apple’s own chart feed (not ours).',
      'lib/inspirations/api.ts': 'the empty page’s placeholder, not a request.',
    };
    const wrong: string[] = [];
    for (const { path, text } of all) {
      if (EXCEPTIONS[path]) continue;
      for (const m of text.matchAll(/limit[:=]\s*(\d+)/g)) {
        if (Number(m[1]) > LIST_STEP.showcase) wrong.push(`${path}: ${m[0]}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
