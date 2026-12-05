import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkSiteResult } from './siteResultCheck';

// A reviewed site in a made-up library: what the review kept (reviewed.json "expected") against the files saved.
const APP = 'acme';
const VERSION = '2026-12-05';
let root: string;
let version: string;
let review: string;

const piece = async (folder: string, key: string, meta: Record<string, unknown>, blank = false) => {
  mkdirSync(join(version, 'sections', folder), { recursive: true });
  writeFileSync(join(version, 'sections', folder, `${key}.json`), JSON.stringify({ kind: 'section', ...meta }));
  const base = sharp({ create: { width: 400, height: 60, channels: 3, background: '#ffffff' } });
  await (blank ? base : base.composite([{ input: { create: { width: 120, height: 20, channels: 3, background: '#111111' } }, left: 20, top: 20 }])).webp().toFile(join(version, 'sections', folder, `${key}.webp`));
};
const reviewed = (expected: unknown, doubts: unknown[] = []) => writeFileSync(join(review, 'reviewed.json'), JSON.stringify({ expected, doubts }));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'site-result-'));
  process.env.INSPIRATIONS_DATA_DIR = join(root, 'data', 'inspirations');
  version = join(root, 'data', 'inspirations', 'screens', 'site', APP, 'versions', VERSION);
  review = join(root, 'data', 'reviews', `${APP}-site-${VERSION}`);
  mkdirSync(review, { recursive: true });
});
afterEach(() => {
  delete process.env.INSPIRATIONS_DATA_DIR;
  rmSync(root, { recursive: true, force: true });
});

describe('the site result check', () => {
  it('passes a site whose menus and top bars are where the review kept them', async () => {
    await piece('Home', '1-1', { sectionType: 'navigation', parentPage: 'pages/1' });
    await piece('Home', '1-2', { sectionType: 'nav-menu', heading: 'Products menu', parentPage: 'pages/1' });
    await piece('Blog', '2-1', { sectionType: 'navigation', parentPage: 'pages/2' });
    await piece('Blog', '2-2', { sectionType: 'nav-menu', heading: 'Stories menu', parentPage: 'pages/2' });
    reviewed({ navigations: [1, 2], menus: [{ heading: 'Products menu', page: 1 }, { heading: 'Stories menu', page: 2 }] }, [{ about: 'section 2-2', doubt: 'A different menu from the Home one' }]);
    const out = await checkSiteResult(APP, VERSION);
    expect(out.problems).toEqual([]);
    expect(out.doubts).toEqual([{ about: 'section 2-2', doubt: 'A different menu from the Home one' }]);
  });

  it('finds a blank piece, a lost menu, a menu on the wrong page and a lost top bar', async () => {
    await piece('Home', '1-1', { sectionType: 'navigation', parentPage: 'pages/1' }, true);
    await piece('Home', '1-3', { sectionType: 'nav-menu', heading: 'Stories menu', parentPage: 'pages/1' });
    reviewed({ navigations: [1, 2], menus: [{ heading: 'Products menu', page: 1 }, { heading: 'Stories menu', page: 2 }] });
    const { problems } = await checkSiteResult(APP, VERSION);
    expect(problems).toContain('the navigation piece on Home is blank (nothing drawn on it) — remove it');
    expect(problems).toContain('the "Products menu" the review kept is missing from the library');
    expect(problems).toContain('the "Stories menu" is on page 1, but belongs on page 2 (the first page with its top bar)');
    expect(problems).toContain('the top bar (Navigation) of page 2 the review kept is missing from the library');
  });
});
