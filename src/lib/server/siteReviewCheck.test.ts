import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// The Web (sites) review check, run as the review runs it, on a made-up upload: two pages that both carry the
// site's header, its Products menu and its footer.
const SCRIPT = resolve(__dirname, '../../../tools/site-review/apply-site-review.mjs');
const APP = 'acme';
const VERSION = '2026-11-24';

let root: string;
let data: string;
let reviewDir: string;

const section = (key: string, sectionType: string, heading = '') => ({ key, sectionType, heading, look: `look/section-${key}.jpg` });
const pack = {
  app: APP,
  platform: 'site',
  version: VERSION,
  appInfo: { name: 'Acme', industry: 'saas', tagline: '', website: '' },
  industries: ['saas', 'fintech'],
  pages: [
    { n: 1, url: 'https://acme.com/', title: 'Acme', pageType: 'landing', look: { top: 'a', overview: 'b' }, sections: [section('1-1', 'navigation'), section('1-2', 'nav-menu', 'Products menu'), section('1-3', 'hero', 'Pay anyone'), section('1-4', 'footer')] },
    { n: 2, url: 'https://acme.com/pricing', title: 'Pricing', pageType: 'pricing', look: { top: 'c', overview: 'd' }, sections: [section('2-1', 'navigation'), section('2-2', 'nav-menu', 'Products menu'), section('2-3', 'pricing', 'Plans'), section('2-4', 'footer')] },
  ],
};
const say = (what: string) => `${what} shown in this section's picture`;
const base = () => ({
  app: { industry: 'saas', industryWhy: 'Sells payroll software to companies', tagline: 'Payroll for global teams' } as Record<string, unknown>,
  pages: { 1: { pageType: 'landing', verdict: 'Home page with hero and footer' }, 2: { pageType: 'pricing', verdict: 'Pricing page with three plans' } },
  sections: {
    '1-1': { sectionType: 'navigation', verdict: say('Top bar with logo') },
    '1-2': { sectionType: 'nav-menu', verdict: say('Products menu opened') },
    '1-3': { sectionType: 'hero', verdict: say('Headline and two buttons') },
    '1-4': { sectionType: 'footer', verdict: say('Footer link columns') },
    '2-1': { sectionType: 'navigation', verdict: say('The same top bar again') },
    '2-2': { sectionType: 'nav-menu', verdict: say('The same Products menu') },
    '2-3': { sectionType: 'pricing', verdict: say('Three plan cards') },
    '2-4': { sectionType: 'footer', verdict: say('The same footer again') },
  } as Record<string, Record<string, unknown>>,
});

function check(corrections: unknown) {
  writeFileSync(join(reviewDir, 'corrections.json'), JSON.stringify(corrections));
  const run = spawnSync('node', [SCRIPT, APP, VERSION], { env: { ...process.env, INSPIRATIONS_DATA_DIR: data }, encoding: 'utf-8' });
  return `${run.stdout}${run.stderr}`;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'site-review-'));
  data = join(root, 'data', 'inspirations');
  reviewDir = join(root, 'data', 'reviews', `${APP}-site-${VERSION}`);
  mkdirSync(join(data, 'screens', 'site', APP, 'versions', VERSION), { recursive: true });
  mkdirSync(reviewDir, { recursive: true });
  writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(pack));
  writeFileSync(join(data, 'apps.json'), JSON.stringify({ apps: [{ id: APP, name: 'Acme', industry: 'saas', tagline: '' }] }));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('the site review check', () => {
  it('asks for the header, menu and footer repeated on a later page to go', () => {
    const out = check(base());
    expect(out).toContain('review check: 3 problem(s) left');
    expect(out).toContain('section 2-1: repeats 1-1');
    expect(out).toContain('section 2-2: the Navigation Menu "Products menu" is already kept as 1-2 on page 1 — remove this one');
    expect(out).toContain('section 2-4: repeats 1-4');
  });

  it('passes them removed, or kept with how they differ', () => {
    const fixed = base();
    fixed.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    fixed.sections['2-2'] = { remove: true, verdict: 'The same Products menu as page 1' };
    fixed.sections['2-4'] = { sectionType: 'footer', verdict: say('A shorter footer'), differs: 'Only legal links, no product columns' };
    // Every check passes, so it goes on to apply and rebuild (which, outside the real backend, cannot run).
    const out = check(fixed);
    expect(out).not.toContain('repeats');
    expect(out).toContain('rebuilding the library failed');
  });

  it('refuses a repeat said to differ when its picture looks the same', async () => {
    // The same top bar on both pages.
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    for (const key of ['1-1', '2-1']) await sharp({ create: { width: 600, height: 60, channels: 3, background: '#f2f2f2' } }).composite([{ input: { create: { width: 400, height: 20, channels: 3, background: '#222222' } }, left: 100, top: 20 }]).jpeg().toFile(join(reviewDir, 'look', `section-${key}.jpg`));
    const c = base();
    c.sections['2-1'] = { sectionType: 'navigation', verdict: say('The top bar again'), differs: 'It has a different product strip' };
    c.sections['2-2'] = { remove: true, verdict: 'The same Products menu as page 1' };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    expect(check(c)).toContain('section 2-1: says it differs from 1-1, but the two pictures look the same');
  });

  // Uxcel's Blog has its own top bar (other links, its own menus: Categories, Stories…): that page's bar and menus are
  // its own. The same menus would make it the same bar, whatever its picture (Stripe's About).
  const ownBar = async () => {
    const own = structuredClone(pack);
    own.pages[1].sections[1] = section('2-2', 'nav-menu', 'Stories menu');
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(own));
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    // Page 1's bar: one long dark strip. Page 2's: three short blocks on the right — another bar.
    await sharp({ create: { width: 600, height: 60, channels: 3, background: '#f2f2f2' } }).composite([{ input: { create: { width: 400, height: 20, channels: 3, background: '#222222' } }, left: 100, top: 20 }]).jpeg().toFile(join(reviewDir, 'look', 'section-1-1.jpg'));
    await sharp({ create: { width: 600, height: 60, channels: 3, background: '#f2f2f2' } }).composite([0, 1, 2].map((i) => ({ input: { create: { width: 40, height: 30, channels: 3, background: '#222222' } }, left: 420 + i * 60, top: 15 }))).jpeg().toFile(join(reviewDir, 'look', 'section-2-1.jpg'));
  };

  it('keeps the top bar and same-named menu of a page with its own bar', async () => {
    await ownBar();
    const c = base();
    c.sections['2-1'] = { sectionType: 'navigation', verdict: say('The blog top bar') };
    c.sections['2-2'] = { sectionType: 'nav-menu', verdict: say('The blog Products menu opened') };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    const out = check(c);
    expect(out).not.toContain('section 2-1: repeats');
    expect(out).not.toContain('section 2-2: the Navigation Menu');
  });

  it('takes a bar with the same menus for the same bar, however its picture differs', async () => {
    // Stripe's About: Home's bar and menus over another page top, so its picture looks different.
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    await sharp({ create: { width: 600, height: 60, channels: 3, background: '#f2f2f2' } }).composite([{ input: { create: { width: 400, height: 20, channels: 3, background: '#222222' } }, left: 100, top: 20 }]).jpeg().toFile(join(reviewDir, 'look', 'section-1-1.jpg'));
    await sharp({ create: { width: 600, height: 60, channels: 3, background: '#f2f2f2' } }).composite([0, 1, 2].map((i) => ({ input: { create: { width: 40, height: 30, channels: 3, background: '#222222' } }, left: 420 + i * 60, top: 15 }))).jpeg().toFile(join(reviewDir, 'look', 'section-2-1.jpg'));
    const c = base();
    c.sections['2-1'] = { sectionType: 'navigation', verdict: say('The about top bar'), differs: 'It sits over a darker page top' };
    c.sections['2-2'] = { sectionType: 'nav-menu', verdict: say('The Products menu opened') };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    const out = check(c);
    expect(out).toContain('section 2-1: says it differs from 1-1, but both pages have the same menus, so it is the same top bar');
    expect(out).toContain('section 2-2: the Navigation Menu "Products menu" is already kept as 1-2 on page 1');
  });

  it('tells apart bars that look alike by their menus', async () => {
    // Uxcel: the same logo and button on every bar; the Blog's bar has other menus (Stories, not Products).
    const blog = structuredClone(pack);
    blog.pages[1].sections[1] = section('2-2', 'nav-menu', 'Stories menu');
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(blog));
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    for (const key of ['1-1', '2-1']) await sharp({ create: { width: 600, height: 60, channels: 3, background: '#f2f2f2' } }).composite([{ input: { create: { width: 400, height: 20, channels: 3, background: '#222222' } }, left: 100, top: 20 }]).jpeg().toFile(join(reviewDir, 'look', `section-${key}.jpg`));
    const c = base();
    c.sections['2-1'] = { sectionType: 'navigation', verdict: say('The blog top bar') };
    c.sections['2-2'] = { sectionType: 'nav-menu', verdict: say('The blog Stories menu opened') };
    c.sections['2-4'] = { sectionType: 'footer', verdict: say('The footer again') };
    const out = check(c);
    expect(out).not.toContain('section 2-1: repeats');
    // The footer is the site's one footer, whatever bar the page has: still a repeat.
    expect(out).toContain('section 2-4: repeats 1-4');
  });

  it('treats a top bar with no menus as its page\'s own, unless the recorder missed its menus', () => {
    // Stripe's Careers: plain links, no menus, where Home's bar has a Products menu.
    const plain = structuredClone(pack);
    plain.pages[1].sections = [section('2-1', 'navigation'), section('2-3', 'pricing', 'Plans'), section('2-4', 'footer')];
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(plain));
    const c = base();
    delete c.sections['2-2'];
    c.sections['2-1'] = { sectionType: 'navigation', verdict: say('The careers top bar of plain links') };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    expect(check(c)).not.toContain('section 2-1: repeats');
    // The recorder noted menus on page 2 it could not open: the bar may be Home's, so it is still a repeat.
    (plain.pages[1] as Record<string, unknown>).menusMissed = true;
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(plain));
    expect(check(c)).toContain('section 2-1: repeats 1-1');
  });

  it('will not drop a page\'s own top bar without a reason', async () => {
    await ownBar();
    const c = base();
    c.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    c.sections['2-2'] = { sectionType: 'nav-menu', verdict: say('The blog Products menu opened') };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    expect(check(c)).toContain('section 2-1: the Navigation of page 2 (this part of the site has its own top bar) looks different from 1-1');
  });

  it('will not keep a blank piece', async () => {
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    await sharp({ create: { width: 600, height: 60, channels: 3, background: '#ffffff' } }).jpeg().toFile(join(reviewDir, 'look', 'section-1-1.jpg'));
    const c = base();
    c.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    c.sections['2-2'] = { remove: true, verdict: 'The same Products menu as page 1' };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    expect(check(c)).toContain('section 1-1: its picture is blank (one plain colour, nothing in it)');
  });

  it('will not lose a menu kept nowhere else', () => {
    const c = base();
    c.sections['1-2'] = { remove: true, verdict: 'Not needed here at all' };
    c.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    c.sections['2-2'] = { remove: true, verdict: 'The same Products menu as page 1' };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    expect(check(c)).toContain('section 1-2: the Navigation Menu "Products menu" is removed and kept nowhere else');
    c.sections['1-2'] = { remove: true, verdict: 'The menu did not open', why: 'its picture shows no open menu' };
    expect(check(c)).not.toContain('kept nowhere else');
  });

  it('takes doubts only with what they are about and why', () => {
    const c = base() as Record<string, unknown>;
    (c as ReturnType<typeof base>).sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    (c as ReturnType<typeof base>).sections['2-2'] = { remove: true, verdict: 'The same Products menu as page 1' };
    (c as ReturnType<typeof base>).sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    c.doubts = [{ about: 'section 2-2', doubt: 'wrong' }];
    expect(check(c)).toContain('doubts 1: needs "about"');
    c.doubts = [{ about: 'section 2-2', doubt: 'This menu shows other links than the Home one' }];
    expect(check(c)).not.toContain('doubts 1');
  });

  it('keeps a menu on the first page that has it, not a later one', async () => {
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    for (const key of ['1-2', '2-2']) await sharp({ create: { width: 600, height: 300, channels: 3, background: '#ffffff' } }).composite([{ input: { create: { width: 300, height: 200, channels: 3, background: '#335577' } }, left: 50, top: 50 }]).jpeg().toFile(join(reviewDir, 'look', `section-${key}.jpg`));
    const c = base();
    c.sections['1-2'] = { remove: true, verdict: 'Moved to the later page instead' };
    c.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    expect(check(c)).toContain('belongs on page 1, the first page that has it — keep 1-2 and remove this one');
    // Removing the first copy under another type changes nothing: it is still the menu on page 1.
    c.sections['1-2'] = { remove: true, sectionType: 'content', verdict: 'Not a menu, just a panel' };
    expect(check(c)).toContain('belongs on page 1, the first page that has it — keep 1-2 and remove this one');
  });

  it('saves which page holds a removed top bar and footer', async () => {
    const version = join(data, 'screens', 'site', APP, 'versions', VERSION);
    mkdirSync(join(version, 'pages'), { recursive: true });
    mkdirSync(join(version, 'sections'), { recursive: true });
    writeFileSync(join(version, 'pages', '1.json'), JSON.stringify({ name: 'Home', kind: 'page', pageType: 'landing' }));
    writeFileSync(join(version, 'pages', '2.json'), JSON.stringify({ name: 'Pricing Page', kind: 'page', pageType: 'pricing' }));
    for (const key of ['1-1', '1-2', '1-3', '1-4', '2-1', '2-2', '2-3', '2-4']) {
      writeFileSync(join(version, 'sections', `${key}.json`), JSON.stringify({ kind: 'section', sectionType: 'content', parentPage: `pages/${key[0]}` }));
      writeFileSync(join(version, 'sections', `${key}.webp`), 'x');
    }
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    for (const key of ['1-4', '2-4']) await sharp({ create: { width: 600, height: 120, channels: 3, background: '#ffffff' } }).composite([{ input: { create: { width: 400, height: 20, channels: 3, background: '#222222' } }, left: 100, top: 50 }]).jpeg().toFile(join(reviewDir, 'look', `section-${key}.jpg`));
    const c = base();
    c.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    c.sections['2-2'] = { remove: true, verdict: 'The same Products menu as page 1' };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    check(c);
    // Pages move into a folder per page when applied (pages/Home/1.json).
    const pageJson = (n: number) => JSON.parse(readFileSync(join(version, 'pages', (readdirSync(join(version, 'pages'), { recursive: true }) as string[]).find((f) => f.endsWith(`/${n}.json`) || f === `${n}.json`)!), 'utf-8'));
    expect(pageJson(2)).toMatchObject({ navFrom: 'pages/1', footerFrom: 'pages/1' });
    expect(pageJson(1).navFrom).toBeUndefined();
  });

  it('moves a menu the first page missed to the first page', () => {
    // Page 1 has no Products menu of its own here; page 2 has one, kept.
    const version = join(data, 'screens', 'site', APP, 'versions', VERSION);
    mkdirSync(join(version, 'pages'), { recursive: true });
    mkdirSync(join(version, 'sections'), { recursive: true });
    writeFileSync(join(version, 'pages', '1.json'), JSON.stringify({ name: 'Home', kind: 'page', pageType: 'landing' }));
    writeFileSync(join(version, 'pages', '2.json'), JSON.stringify({ name: 'Pricing Page', kind: 'page', pageType: 'pricing' }));
    for (const key of ['1-1', '1-3', '1-4', '2-1', '2-2', '2-3', '2-4']) {
      writeFileSync(join(version, 'sections', `${key}.json`), JSON.stringify({ kind: 'section', sectionType: key.endsWith('-2') ? 'nav-menu' : 'content', heading: key === '2-2' ? 'Products menu' : '', parentPage: `pages/${key[0]}`, order: 1000 + Number(key[0]) * 100 + Number(key[2]) }));
      writeFileSync(join(version, 'sections', `${key}.webp`), 'x');
    }
    const p = JSON.parse(JSON.stringify(pack));
    p.pages[0].sections = p.pages[0].sections.filter((x: { key: string }) => x.key !== '1-2');
    // The recorder saw Home's Products menu and could not open it: Home's bar is still the main bar.
    p.pages[0].menusMissed = true;
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(p));
    const c = base();
    delete c.sections['1-2'];
    c.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    check(c);
    const moved = JSON.parse(readFileSync(join(version, 'sections', 'Home', '1-5.json'), 'utf-8'));
    expect(moved).toMatchObject({ sectionType: 'nav-menu', heading: 'Products menu', parentPage: 'pages/1', pageType: 'landing' });
    expect(existsSync(join(version, 'sections', 'Home', '1-5.webp'))).toBe(true);
    expect(existsSync(join(version, 'sections', 'Pricing Page', '2-2.json'))).toBe(false);
  });

  it('will not drop the own footer of a part of the site with its own top bar', async () => {
    // Whop's Network pages: their own bar (other menus) and their own footer, drawn differently from Home's.
    const p = structuredClone(pack);
    p.pages[1].sections[1] = section('2-2', 'nav-menu', 'Stories menu');
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(p));
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    await sharp({ create: { width: 600, height: 200, channels: 3, background: '#ffffff' } }).composite([{ input: { create: { width: 400, height: 20, channels: 3, background: '#222222' } }, left: 100, top: 20 }]).jpeg().toFile(join(reviewDir, 'look', 'section-1-4.jpg'));
    await sharp({ create: { width: 600, height: 200, channels: 3, background: '#ffffff' } }).composite([0, 1, 2, 3].map((i) => ({ input: { create: { width: 60, height: 60, channels: 3, background: '#222222' } }, left: 40 + i * 140, top: 120 }))).jpeg().toFile(join(reviewDir, 'look', 'section-2-4.jpg'));
    const c = base();
    c.sections['2-1'] = { sectionType: 'navigation', verdict: say('The network top bar') };
    c.sections['2-2'] = { sectionType: 'nav-menu', verdict: say('The network Stories menu') };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    expect(check(c)).toContain('section 2-4: the Footer of page 2 (this part of the site has its own top bar) looks different from 1-4');
  });

  it('keeps a footer with the same links in another colour as the page\'s own', async () => {
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    const footer = (bg: string, ink: string) => sharp({ create: { width: 600, height: 200, channels: 3, background: bg } }).composite([0, 1, 2].map((i) => ({ input: { create: { width: 120, height: 14, channels: 3, background: ink } }, left: 60 + i * 170, top: 60 }))).jpeg();
    await footer('#ffffff', '#222222').toFile(join(reviewDir, 'look', 'section-1-4.jpg'));
    const c = base();
    c.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    c.sections['2-2'] = { remove: true, verdict: 'The same Products menu as page 1' };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    // A dark footer with page 1's links: its own.
    await footer('#111111', '#eeeeee').toFile(join(reviewDir, 'look', 'section-2-4.jpg'));
    // Kept by the check itself, whatever the reviewer said.
    expect(check(c)).toContain('review check: kept 2-4');
    // The same white footer again: a repeat, rightly removed.
    await footer('#ffffff', '#222222').toFile(join(reviewDir, 'look', 'section-2-4.jpg'));
    const out = check(c);
    expect(out).not.toContain('section 2-4:');
    expect(out).not.toContain('kept 2-4');
  });

  it('leaves a menu of another top bar on its own page', () => {
    // Page 2 (Uxcel's Blog) has its own bar: a Stories menu, not page 1's Products menu. It stays on page 2.
    const version = join(data, 'screens', 'site', APP, 'versions', VERSION);
    mkdirSync(join(version, 'pages'), { recursive: true });
    mkdirSync(join(version, 'sections'), { recursive: true });
    writeFileSync(join(version, 'pages', '1.json'), JSON.stringify({ name: 'Home', kind: 'page', pageType: 'landing' }));
    writeFileSync(join(version, 'pages', '2.json'), JSON.stringify({ name: 'Pricing Page', kind: 'page', pageType: 'pricing' }));
    for (const key of ['1-1', '1-2', '1-3', '1-4', '2-1', '2-2', '2-3', '2-4']) {
      writeFileSync(join(version, 'sections', `${key}.json`), JSON.stringify({ kind: 'section', sectionType: key.endsWith('-2') ? 'nav-menu' : 'content', heading: key === '2-2' ? 'Stories menu' : key === '1-2' ? 'Products menu' : '', parentPage: `pages/${key[0]}`, order: 1000 + Number(key[0]) * 100 + Number(key[2]) }));
      writeFileSync(join(version, 'sections', `${key}.webp`), 'x');
    }
    const p = JSON.parse(JSON.stringify(pack));
    p.pages[1].sections[1] = section('2-2', 'nav-menu', 'Stories menu');
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(p));
    const c = base();
    c.sections['2-1'] = { sectionType: 'navigation', verdict: say('The blog top bar') };
    c.sections['2-2'] = { sectionType: 'nav-menu', verdict: say('The blog Stories menu') };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    const out = check(c);
    expect(out).toContain('rebuilding the library failed');
    expect(existsSync(join(version, 'sections', 'Pricing Page', '2-2.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(version, 'sections', 'Pricing Page', '2-2.json'), 'utf-8'))).toMatchObject({ heading: 'Stories menu', parentPage: 'pages/2' });
  });

  it('keeps another address\'s own header and footer when they look different', async () => {
    // Page 2 is on another address of the site (an investor site) with its own top bar and footer, drawn differently.
    const p = JSON.parse(JSON.stringify(pack));
    p.pages[1].url = 'https://investors.acme.com/';
    p.pages[1].sections[1] = section('2-2', 'nav-menu', 'Events menu');
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(p));
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    const bar = (left: number) => sharp({ create: { width: 600, height: 60, channels: 3, background: '#ffffff' } }).composite([{ input: { create: { width: 120, height: 20, channels: 3, background: '#222222' } }, left, top: 20 }]).jpeg();
    for (const key of ['1-1', '1-4']) await bar(20).toFile(join(reviewDir, 'look', `section-${key}.jpg`));
    for (const key of ['2-1', '2-4']) await bar(440).toFile(join(reviewDir, 'look', `section-${key}.jpg`));
    const removed = base();
    removed.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    removed.sections['2-2'] = { sectionType: 'nav-menu', verdict: say('Events menu opened') };
    removed.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    const refused = check(removed);
    expect(refused).toContain('section 2-1: the Navigation of investors.acme.com looks different from 1-1');
    expect(refused).toContain('section 2-4: the Footer of investors.acme.com looks different from 1-4');
    // Its own menu is not a repeat of anything: kept, no problem.
    expect(refused).not.toContain('section 2-2');
    // Kept, saying how it differs: passes.
    const kept = base();
    kept.sections['2-1'] = { sectionType: 'navigation', verdict: say('Investor site top bar'), differs: 'Investor links on the right side' };
    kept.sections['2-2'] = { sectionType: 'nav-menu', verdict: say('Events menu opened') };
    kept.sections['2-4'] = { sectionType: 'footer', verdict: say('Investor site footer'), differs: 'Investor contact links on the right' };
    const out = check(kept);
    expect(out).not.toContain('repeats');
    expect(out).not.toContain('looks different');
  });

  it('still removes another address\'s header and footer that look the same (one bar across the site)', async () => {
    const p = JSON.parse(JSON.stringify(pack));
    p.pages[1].url = 'https://support.acme.com/';
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(p));
    mkdirSync(join(reviewDir, 'look'), { recursive: true });
    for (const key of ['1-1', '1-4', '2-1', '2-4']) await sharp({ create: { width: 600, height: 60, channels: 3, background: '#ffffff' } }).composite([{ input: { create: { width: 120, height: 20, channels: 3, background: '#222222' } }, left: 20, top: 20 }]).jpeg().toFile(join(reviewDir, 'look', `section-${key}.jpg`));
    const c = base();
    c.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    c.sections['2-2'] = { remove: true, verdict: 'The same Products menu as page 1' };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    const out = check(c);
    expect(out).not.toContain('looks different');
    expect(out).not.toContain('repeats');
  });

  it('leaves another address\'s menu on its own page, not moved to Home', () => {
    const version = join(data, 'screens', 'site', APP, 'versions', VERSION);
    mkdirSync(join(version, 'pages'), { recursive: true });
    mkdirSync(join(version, 'sections'), { recursive: true });
    writeFileSync(join(version, 'pages', '1.json'), JSON.stringify({ name: 'Home', kind: 'page', pageType: 'landing' }));
    writeFileSync(join(version, 'pages', '2.json'), JSON.stringify({ name: 'Investors', kind: 'page', pageType: 'landing' }));
    for (const key of ['1-1', '1-3', '1-4', '2-1', '2-2', '2-3', '2-4']) {
      writeFileSync(join(version, 'sections', `${key}.json`), JSON.stringify({ kind: 'section', sectionType: key.endsWith('-2') ? 'nav-menu' : 'content', heading: key === '2-2' ? 'Events menu' : '', parentPage: `pages/${key[0]}`, order: 1000 + Number(key[0]) * 100 + Number(key[2]) }));
      writeFileSync(join(version, 'sections', `${key}.webp`), 'x');
    }
    const p = JSON.parse(JSON.stringify(pack));
    p.pages[1].url = 'https://investors.acme.com/';
    p.pages[1].sections[1] = section('2-2', 'nav-menu', 'Events menu');
    p.pages[0].sections = p.pages[0].sections.filter((x: { key: string }) => x.key !== '1-2');
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(p));
    const c = base();
    delete c.sections['1-2'];
    c.sections['2-1'] = { sectionType: 'navigation', verdict: say('Investor site top bar'), differs: 'Investor links on the right side' };
    c.sections['2-2'] = { sectionType: 'nav-menu', verdict: say('Events menu opened') };
    c.sections['2-4'] = { sectionType: 'footer', verdict: say('Investor site footer'), differs: 'Investor contact links on the right' };
    // Every check passes, so it applies (the rebuild after, outside the real backend, cannot run).
    expect(check(c)).toContain('rebuilding the library failed');
    expect(existsSync(join(version, 'sections', 'Home', '1-5.json'))).toBe(false);
    // It stays with its own page (filed under that page's reviewed name).
    expect(existsSync(join(version, 'sections', 'Pricing Page', '2-2.json'))).toBe(true);
  });

  it('lets a later copy of a menu stand in for a first copy that shows no open menu', () => {
    const version = join(data, 'screens', 'site', APP, 'versions', VERSION);
    mkdirSync(join(version, 'pages'), { recursive: true });
    mkdirSync(join(version, 'sections'), { recursive: true });
    writeFileSync(join(version, 'pages', '1.json'), JSON.stringify({ name: 'Home', kind: 'page', pageType: 'landing' }));
    writeFileSync(join(version, 'pages', '2.json'), JSON.stringify({ name: 'Pricing Page', kind: 'page', pageType: 'pricing' }));
    for (const key of ['1-1', '1-2', '1-3', '1-4', '2-1', '2-2', '2-3', '2-4']) {
      writeFileSync(join(version, 'sections', `${key}.json`), JSON.stringify({ kind: 'section', sectionType: key.endsWith('-2') ? 'nav-menu' : 'content', heading: key.endsWith('-2') ? 'Products menu' : '', parentPage: `pages/${key[0]}`, order: 1000 + Number(key[0]) * 100 + Number(key[2]) }));
      writeFileSync(join(version, 'sections', `${key}.webp`), key);
    }
    const c = base();
    c.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    // Without a reason, the first copy must stay.
    c.sections['1-2'] = { remove: true, verdict: 'Menu did not open here' };
    expect(check(c)).toContain('keep 1-2 and remove this one');
    // With one, the later copy takes its place, on page 1, where the first one sat in the bar.
    c.sections['1-2'] = { remove: true, verdict: 'Menu did not open here', why: 'the Products menu did not open' };
    expect(check(c)).toContain('rebuilding the library failed');
    const moved = JSON.parse(readFileSync(join(version, 'sections', 'Home', '1-5.json'), 'utf-8'));
    expect(moved).toMatchObject({ sectionType: 'nav-menu', heading: 'Products menu', parentPage: 'pages/1', order: 1102 });
    expect(readFileSync(join(version, 'sections', 'Home', '1-5.webp'), 'utf-8')).toBe('2-2');
  });

  it('will not let a header menu be kept under another type', () => {
    const c = base();
    c.sections['2-1'] = { remove: true, verdict: 'The same top bar as page 1' };
    c.sections['2-2'] = { sectionType: 'navigation', verdict: say('Products menu again, as a bar') };
    c.sections['2-4'] = { remove: true, verdict: 'The same footer as page 1' };
    expect(check(c)).toContain('section 2-2: "Products menu" is a header menu the recorder opened — keep it as "nav-menu" or remove it, never as "navigation"');
  });

  it('refuses one verdict pasted onto many sections', () => {
    const lazy = base();
    for (const key of ['1-1', '1-2', '1-3', '1-4']) lazy.sections[key].verdict = 'A section of the page';
    expect(check(lazy)).toContain('sections 1-1, 1-2, 1-3, 1-4: the same verdict');
  });

  it('saves the site address from its landing page', () => {
    const fixed = base();
    for (const key of ['2-1', '2-2', '2-4']) fixed.sections[key] = { remove: true, verdict: 'The same as on page 1' };
    check(fixed);
    // The library rebuild that follows needs the real backend; the address is written before it.
    const record = JSON.parse(readFileSync(join(data, 'apps.json'), 'utf-8')).apps[0];
    expect(record.website).toBe('https://acme.com');
  });

  it('calls the landing page Home', () => {
    const side = join(data, 'screens', 'site', APP, 'versions', VERSION, 'pages');
    mkdirSync(side, { recursive: true });
    writeFileSync(join(side, '1.json'), JSON.stringify({ name: 'Landing Page', kind: 'page', pageType: 'landing' }));
    const fixed = base();
    for (const key of ['2-1', '2-2', '2-4']) fixed.sections[key] = { remove: true, verdict: 'The same as on page 1' };
    check(fixed);
    expect(JSON.parse(readFileSync(join(side, 'Home', '1.json'), 'utf-8'))).toMatchObject({ name: 'Home', pageType: 'landing' });
  });

  it('puts each page and its sections in a folder named after the page, as it is named after the review', () => {
    const version = join(data, 'screens', 'site', APP, 'versions', VERSION);
    mkdirSync(join(version, 'pages'), { recursive: true });
    mkdirSync(join(version, 'sections', 'Landing Page'), { recursive: true });
    writeFileSync(join(version, 'pages', '1.json'), JSON.stringify({ name: 'Landing Page', kind: 'page', pageType: 'landing' }));
    writeFileSync(join(version, 'pages', '2.json'), JSON.stringify({ name: 'Other Page', customName: 'Apple Support', kind: 'page', pageType: 'other' }));
    // One loose (an older capture), one in the folder of the page's old name.
    writeFileSync(join(version, 'sections', 'Landing Page', '1-1.json'), JSON.stringify({ kind: 'section', sectionType: 'navigation' }));
    writeFileSync(join(version, 'sections', 'Landing Page', '1-1.webp'), 'x');
    writeFileSync(join(version, 'sections', '2-3.json'), JSON.stringify({ kind: 'section', sectionType: 'faq' }));
    const fixed = base();
    for (const key of ['2-1', '2-2', '2-4']) fixed.sections[key] = { remove: true, verdict: 'The same as on page 1' };
    check(fixed);
    expect(existsSync(join(version, 'sections', 'Home', '1-1.json'))).toBe(true);
    expect(existsSync(join(version, 'sections', 'Home', '1-1.webp'))).toBe(true);
    expect(existsSync(join(version, 'sections', 'Apple Support', '2-3.json'))).toBe(true);
    expect(existsSync(join(version, 'sections', 'Landing Page'))).toBe(false);
    expect(existsSync(join(version, 'pages', 'Home', '1.json'))).toBe(true);
    expect(existsSync(join(version, 'pages', 'Apple Support', '2.json'))).toBe(true);
    expect(existsSync(join(version, 'pages', '1.json'))).toBe(false);
    // The review's types still reached the sidecar in its folder.
    expect(JSON.parse(readFileSync(join(version, 'sections', 'Home', '1-1.json'), 'utf-8'))).toMatchObject({ pageType: 'landing' });
  });
});

describe('the site review picks the category with a reason', () => {
  it('will not keep "saas" without saying what software the site sells', () => {
    const c = base();
    for (const key of ['2-1', '2-2', '2-4']) c.sections[key] = { remove: true, verdict: 'The same as on page 1' };
    c.app = { industry: 'saas', tagline: 'Payroll for global teams' };
    expect(check(c)).toContain('app: industry "saas" is what every new site comes in as');
  });

  it('asks a site with a store page for ecommerce, or a reason it is no shop', () => {
    const shop = JSON.parse(JSON.stringify(pack));
    shop.pages[1].url = 'https://acme.com/store';
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(shop));
    const c = base();
    for (const key of ['2-1', '2-2', '2-4']) c.sections[key] = { remove: true, verdict: 'The same as on page 1' };
    c.app = { industry: 'fintech', tagline: 'Payroll for global teams' };
    expect(check(c)).toContain('but the site sells things — page 2 (/store)');
    c.app = { industry: 'fintech', industryWhy: 'A bank; the store sells its gift cards', tagline: 'Payroll for global teams' };
    expect(check(c)).not.toContain('sells things');
  });
});

describe('the site review looks again, with fresh eyes', () => {
  // The repeats on page 2 removed, so the first pass is complete.
  const complete = () => {
    const c = base();
    for (const key of ['2-1', '2-2', '2-4']) c.sections[key] = { remove: true, verdict: 'The same as on page 1' };
    return c;
  };
  const lookList = () => JSON.parse(readFileSync(join(reviewDir, 'look-again.json'), 'utf-8')) as { key: string; kind: string }[];

  it('lists a changed type, a heading that reads like another type, and a removal — and holds the review', () => {
    const c = complete();
    c.sections['1-3'] = { sectionType: 'content', verdict: say('Headline and two buttons') };
    c.sections['2-3'] = { remove: true, verdict: 'Looks like an empty strip' };
    const out = check(c);
    expect(lookList().map((item) => `${item.key}:${item.kind}`)).toEqual(['1-3:changed', '2-3:removed']);
    expect(out).toContain('look again (changed): section 1-3 was hero, now content');
    expect(out).toContain('look again (removed): section 2-3 was removed');
    expect(out).not.toContain('rebuilding the library failed');
  });

  it('catches a heading that names another type', () => {
    const asked = structuredClone(pack);
    asked.pages[0].sections[2].heading = 'Frequently asked questions';
    writeFileSync(join(reviewDir, 'site-review.json'), JSON.stringify(asked));
    expect(check(complete())).toContain('section 1-3 is hero, but its heading "Frequently asked questions" reads like faq');
  });

  it('passes once every item is decided, and refuses "fixed" with nothing changed', () => {
    const c = complete();
    c.sections['1-3'] = { sectionType: 'content', verdict: say('Headline and two buttons') };
    check(c);
    const saidFixed = { ...c, lookAgain: [{ key: '1-3', decision: 'fixed', why: 'It has a headline and buttons' }] };
    expect(check(saidFixed)).toContain('look again 1-3: said fixed, but it is unchanged');
    const fixed = { ...c, sections: { ...c.sections, '1-3': { sectionType: 'hero', verdict: say('Headline and two buttons') } }, lookAgain: saidFixed.lookAgain };
    const out = check(fixed);
    expect(out).not.toContain('look again');
    expect(out).toContain('rebuilding the library failed');
  });
});

describe('a page named by hand in the recorder', () => {
  it('keeps its name through the review, with the type the review picks', () => {
    const side = join(data, 'screens', 'site', APP, 'versions', VERSION, 'pages');
    mkdirSync(side, { recursive: true });
    writeFileSync(join(side, '2.json'), JSON.stringify({ name: 'Plans and partners', customName: 'Plans and partners', kind: 'page', pageType: 'other' }));
    const c = base();
    for (const key of ['2-1', '2-2', '2-4']) c.sections[key] = { remove: true, verdict: 'The same as on page 1' };
    check(c);
    // It moved into the folder of its name.
    const meta = JSON.parse(readFileSync(join(side, 'Plans and partners', '2.json'), 'utf-8'));
    expect(meta).toMatchObject({ name: 'Plans and partners', customName: 'Plans and partners', pageType: 'pricing' });
  });
});
