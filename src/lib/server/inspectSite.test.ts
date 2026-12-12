import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// The site inspector's fix tool on a made-up site: a recording of two pages (Home, Blog with its own top bar and
// menu) and a library that lost the Blog's bar and put its menu on Home.
const TOOL = resolve(__dirname, '../../../tools/site-review/inspect-site.mjs');
const APP = 'acme';
const VERSION = '2026-12-05';
let root: string;
let data: string;
let rec: string;
let lib: string;

const run = (...args: string[]) => {
  const out = spawnSync('node', [TOOL, APP, VERSION, rec, ...args], { env: { ...process.env, INSPIRATIONS_DATA_DIR: data, MOTVIN_INSPECT_NO_BUILD: '1' }, encoding: 'utf-8' });
  return `${out.stdout}${out.stderr}`;
};
const libPiece = (folder: string, key: string, meta: Record<string, unknown>) => {
  mkdirSync(join(lib, 'sections', folder), { recursive: true });
  writeFileSync(join(lib, 'sections', folder, `${key}.json`), JSON.stringify({ kind: 'section', ...meta }));
  writeFileSync(join(lib, 'sections', folder, `${key}.webp`), 'x');
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'inspect-'));
  data = join(root, 'data', 'inspirations');
  rec = join(root, 'rec');
  lib = join(data, 'screens', 'site', APP, 'versions', VERSION);
  mkdirSync(join(rec, 'sections'), { recursive: true });
  for (const f of ['home-nav', 'home-menu', 'blog-nav', 'blog-menu']) writeFileSync(join(rec, 'sections', `${f}.webp`), f);
  writeFileSync(join(rec, 'site.json'), JSON.stringify({ url: 'https://acme.com/', pages: [
    { url: 'https://acme.com/', pageType: 'landing', file: 'pages/1.webp', sections: [{ k: 1, sectionType: 'navigation', heading: '', file: 'sections/home-nav.webp' }, { k: 2, sectionType: 'nav-menu', heading: 'Products menu', file: 'sections/home-menu.webp' }] },
    { url: 'https://acme.com/blog', pageType: 'blog', file: 'pages/2.webp', sections: [{ k: 1, sectionType: 'navigation', heading: '', file: 'sections/blog-nav.webp' }, { k: 2, sectionType: 'nav-menu', heading: 'Stories menu', file: 'sections/blog-menu.webp' }] },
  ] }));
  for (const [n, name] of [[1, 'Home'], [2, 'Blog']] as const) {
    mkdirSync(join(lib, 'pages', name), { recursive: true });
    writeFileSync(join(lib, 'pages', name, `${n}.json`), JSON.stringify({ name, kind: 'page', pageType: n === 1 ? 'landing' : 'blog' }));
  }
  libPiece('Home', '1-1', { sectionType: 'navigation', parentPage: 'pages/1', order: 1101 });
  libPiece('Home', '1-2', { sectionType: 'nav-menu', heading: 'Products menu', parentPage: 'pages/1', order: 1102 });
  libPiece('Home', '1-5', { sectionType: 'nav-menu', heading: 'Stories menu', parentPage: 'pages/1', order: 1103 });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('the site inspector\'s fix tool', () => {
  it('lists what the library lacks', () => {
    expect(run('list')).toContain('2-1  navigation');
    expect(run('list')).toContain('<- not in the library under this key');
  });

  it('puts back a lost top bar and moves a menu to its own page, backing the site up first', () => {
    expect(run('restore', '2-1', '2', 'the blog has its own top bar')).toContain('restored 2-1 as 2-1 on page 2');
    expect(run('move', '1-5', '2', 'it is the blog bar menu')).toContain('moved 1-5 to page 2');
    // A page sharing Home's bar would not get Home's bar again: that is a repeat.
    expect(existsSync(join(lib, 'sections', 'Blog', '2-1.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(lib, 'sections', 'Blog', '2-2.json'), 'utf-8'))).toMatchObject({ heading: 'Stories menu', parentPage: 'pages/2' });
    const inspection = join(data, '..', 'inspections', `${APP}-site-${VERSION}`);
    expect(existsSync(join(inspection, 'backup', 'sections', 'Home', '1-5.json'))).toBe(true);
    const log = JSON.parse(readFileSync(join(inspection, 'inspection.json'), 'utf-8'));
    expect(log.fixes.map((f: { do: string }) => f.do)).toEqual(['restore', 'move']);
    // Never done with a page not looked at.
    expect(run('done')).toContain('refused: describe every page first');
    expect(run('page', '1', 'short')).toContain('refused');
    expect(run('page', '1', 'Home has its top bar, its Products menu and nothing missing')).toContain('page 1 described');
    expect(run('page', '2', 'Blog now has its own top bar and Stories menu like the recording')).toContain('page 2 described');
    expect(run('done')).toContain('inspection done: 2 fix(es)');
  });

  it('refuses a second copy of a shared top bar, menu or footer', () => {
    // Page 3 shares Home's bar (its menus are Home's): its top bar and Products menu are kept once, on Home.
    const recorded = JSON.parse(readFileSync(join(rec, 'site.json'), 'utf-8'));
    recorded.pages.push({ url: 'https://acme.com/about', pageType: 'about', file: 'pages/3.webp', sections: [{ k: 1, sectionType: 'navigation', heading: '', file: 'sections/home-nav.webp' }, { k: 2, sectionType: 'nav-menu', heading: 'Products menu', file: 'sections/home-menu.webp' }] });
    writeFileSync(join(rec, 'site.json'), JSON.stringify(recorded));
    mkdirSync(join(lib, 'pages', 'About'), { recursive: true });
    writeFileSync(join(lib, 'pages', 'About', '3.json'), JSON.stringify({ name: 'About', kind: 'page', pageType: 'about' }));
    expect(run('list')).toContain('3-1  navigation');
    expect(run('list')).toContain('(kept once, as 1-1 on page 1');
    expect(run('restore', '3-1', '3', 'the about page lost its top bar')).toContain('refused: 3-1 is the same navigation the library keeps as 1-1 on page 1');
    expect(run('restore', '3-2', '3', 'the about page lost its menu')).toContain('refused: 3-2 is the same nav-menu "Products menu"');
    // The Blog's own bar (other menus) is not a repeat.
    expect(run('restore', '2-1', '2', 'the blog has its own top bar')).toContain('restored 2-1');
  });

  it('restores the top bar of a page whose bar has no menus, unless the recorder missed its menus', () => {
    // Stripe: Careers' bar has plain links (no menus) and Contact Sales' only a Sign up button; the main bar has menus.
    const recorded = JSON.parse(readFileSync(join(rec, 'site.json'), 'utf-8'));
    recorded.pages.push({ url: 'https://acme.com/careers', pageType: 'careers', file: 'pages/3.webp', sections: [{ k: 1, sectionType: 'navigation', heading: '', file: 'sections/home-nav.webp' }] });
    recorded.pages.push({ url: 'https://acme.com/about', pageType: 'about', file: 'pages/4.webp', check: { problems: [{ code: 'menus-missing' }] }, sections: [{ k: 1, sectionType: 'navigation', heading: '', file: 'sections/home-nav.webp' }] });
    writeFileSync(join(rec, 'site.json'), JSON.stringify(recorded));
    for (const [n, name] of [[3, 'Careers'], [4, 'About']] as const) {
      mkdirSync(join(lib, 'pages', name), { recursive: true });
      writeFileSync(join(lib, 'pages', name, `${n}.json`), JSON.stringify({ name, kind: 'page', pageType: name.toLowerCase() }));
    }
    expect(run('restore', '3-1', '3', 'careers has its own bar of plain links')).toContain('restored 3-1');
    // The recorder saw menus on About it could not open: its bar may be Home's, so it stays a repeat.
    expect(run('restore', '4-1', '4', 'the about page lost its top bar')).toContain('refused: 4-1 is the same navigation');
  });

  it('marks a footer much smaller than the one kept for it, for the inspector to look at', async () => {
    // Cosmos: Sequence's one-line footer, kept once as Home's big sign-up footer.
    const sharp = (await import('sharp')).default;
    libPiece('Home', '1-9', { sectionType: 'footer', parentPage: 'pages/1' });
    await sharp({ create: { width: 600, height: 300, channels: 3, background: '#ffffff' } }).webp().toFile(join(lib, 'sections', 'Home', '1-9.webp'));
    await sharp({ create: { width: 600, height: 30, channels: 3, background: '#ffffff' } }).webp().toFile(join(rec, 'sections', 'seq-foot.webp'));
    const recorded = JSON.parse(readFileSync(join(rec, 'site.json'), 'utf-8'));
    recorded.pages[1].sections.push({ k: 9, sectionType: 'footer', heading: '', file: 'sections/seq-foot.webp' });
    writeFileSync(join(rec, 'site.json'), JSON.stringify(recorded));
    expect(run('list')).toContain('LOOK: this footer is much smaller than 1-9');
  });

  it('restores a top bar much taller than the kept one, as it holds a row of its own', async () => {
    // Swap's Blog: Home's bar and menus plus a row of blog categories under it.
    const sharp = (await import('sharp')).default;
    await sharp({ create: { width: 600, height: 40, channels: 3, background: '#ffffff' } }).webp().toFile(join(lib, 'sections', 'Home', '1-1.webp'));
    await sharp({ create: { width: 600, height: 90, channels: 3, background: '#ffffff' } }).webp().toFile(join(rec, 'sections', 'blog-tall-nav.webp'));
    const recorded = JSON.parse(readFileSync(join(rec, 'site.json'), 'utf-8'));
    recorded.pages.push({ url: 'https://acme.com/news', pageType: 'blog', file: 'pages/3.webp', sections: [{ k: 1, sectionType: 'navigation', heading: '', file: 'sections/blog-tall-nav.webp' }, { k: 2, sectionType: 'nav-menu', heading: 'Products menu', file: 'sections/home-menu.webp' }] });
    writeFileSync(join(rec, 'site.json'), JSON.stringify(recorded));
    mkdirSync(join(lib, 'pages', 'News'), { recursive: true });
    writeFileSync(join(lib, 'pages', 'News', '3.json'), JSON.stringify({ name: 'News', kind: 'page', pageType: 'blog' }));
    expect(run('list')).toContain('LOOK: this top bar is much taller than 1-1');
    expect(run('restore', '3-1', '3', 'the news page bar has its own row of categories')).toContain('restored 3-1');
  });

  it('will not remove a footer in another colour than every other footer kept', async () => {
    // Antimetal: Home's footer dark, Blog's the same links on light — Blog's own.
    const sharp = (await import('sharp')).default;
    const foot = (bg: string) => sharp({ create: { width: 600, height: 200, channels: 3, background: bg } }).webp();
    libPiece('Home', '1-9', { sectionType: 'footer', parentPage: 'pages/1' });
    libPiece('Blog', '2-9', { sectionType: 'footer', parentPage: 'pages/2' });
    await foot('#1a1615').toFile(join(lib, 'sections', 'Home', '1-9.webp'));
    await foot('#f6f7f2').toFile(join(lib, 'sections', 'Blog', '2-9.webp'));
    expect(run('remove', '2-9', 'it repeats the home footer with the same links')).toContain('refused: 2-9 is a footer in another colour');
    await foot('#1a1615').toFile(join(lib, 'sections', 'Blog', '2-9.webp'));
    expect(run('remove', '2-9', 'it repeats the home footer with the same links')).toContain('removed 2-9');
  });

  it('restores a footer that looks different, and refuses the same footer with a strip above it', async () => {
    // Klarna: Careers has its own footer (other columns); Contact's is Home's without the legal strip on top.
    const sharp = (await import('sharp')).default;
    const bars = (rows: number[], top = 0) => sharp({ create: { width: 600, height: 300 + top, channels: 3, background: '#ffffff' } })
      .composite(rows.map((y) => ({ input: { create: { width: 400, height: 16, channels: 3, background: '#111111' } }, left: (y * 37) % 160, top: top + y })))
      .webp();
    const home = [20, 60, 100, 140, 180, 220, 260];
    libPiece('Home', '1-9', { sectionType: 'footer', heading: '', parentPage: 'pages/1' });
    await bars(home, 120).toFile(join(lib, 'sections', 'Home', '1-9.webp'));
    await bars([30, 90, 150, 240]).toFile(join(rec, 'sections', 'other-foot.webp'));
    await bars(home).toFile(join(rec, 'sections', 'same-foot.webp'));
    const recorded = JSON.parse(readFileSync(join(rec, 'site.json'), 'utf-8'));
    recorded.pages.push({ url: 'https://acme.com/careers', pageType: 'careers', file: 'pages/3.webp', sections: [{ k: 1, sectionType: 'footer', heading: '', file: 'sections/other-foot.webp' }] });
    recorded.pages.push({ url: 'https://acme.com/contact', pageType: 'contact', file: 'pages/4.webp', sections: [{ k: 1, sectionType: 'footer', heading: '', file: 'sections/same-foot.webp' }] });
    writeFileSync(join(rec, 'site.json'), JSON.stringify(recorded));
    for (const [n, name] of [[3, 'Careers'], [4, 'Contact']] as const) {
      mkdirSync(join(lib, 'pages', name), { recursive: true });
      writeFileSync(join(lib, 'pages', name, `${n}.json`), JSON.stringify({ name, kind: 'page', pageType: name.toLowerCase() }));
    }
    expect(run('restore', '4-1', '4', 'the contact page lost its footer')).toContain('refused: 4-1 is the same footer');
    expect(run('restore', '3-1', '3', 'careers has its own footer columns')).toContain('restored 3-1');
  });

  it('measures and compares pieces, so a problem is proved before it is fixed', async () => {
    const sharp = (await import('sharp')).default;
    const white = () => sharp({ create: { width: 600, height: 60, channels: 3, background: '#ffffff' } });
    await white().webp().toFile(join(lib, 'sections', 'Home', '1-1.webp'));
    await white().composite([{ input: { create: { width: 200, height: 20, channels: 3, background: '#111111' } }, left: 40, top: 20 }]).webp().toFile(join(lib, 'sections', 'Home', '1-2.webp'));
    await white().composite([{ input: { create: { width: 200, height: 20, channels: 3, background: '#111111' } }, left: 40, top: 20 }]).webp().toFile(join(lib, 'sections', 'Home', '1-5.webp'));
    expect(run('measure', '1-1')).toContain('BLANK (nothing drawn on it)');
    expect(run('measure', '1-2')).not.toContain('BLANK');
    expect(run('compare', '1-2', '1-5')).toContain('100% alike — look the same');
  });

  it('refuses what is unsafe', () => {
    expect(run('restore', '2-2', '1', 'putting the menu back here')).toContain('refused: page 1 already has a nav-menu "Stories menu"');
    expect(run('remove', '1-1', 'we do not want it')).toContain('refused: that is the site\'s main top bar');
    expect(run('remove', '1-5', 'gone')).toContain('refused: give the reason in 4 words or more');
    expect(run('retype', '1-5', 'banner', 'it is really a banner')).toContain('refused: "banner" is not a section type');
    expect(run('restore', '9-9', '1', 'a piece that is not there')).toContain('refused: the recording has no piece 9-9');
  });
});
