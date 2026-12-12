#!/usr/bin/env node
// Web (sites) review: checks the reviewer's corrections.json against the review pack and, only when every page
// and section has a verdict and a known type, applies it to the library and marks the review done.
//
//   node motvin-web/tools/site-review/apply-site-review.mjs <app> <version>
//
// Rules live here, not only in docs/review-motvin-site.md: a review cannot pass by skipping a section.
// Prints "review check: no problems left" when done; otherwise lists what is still open and exits 1.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const plugin = resolve(here, '..', '..', '..');
const data = process.env.INSPIRATIONS_DATA_DIR ? resolve(process.env.INSPIRATIONS_DATA_DIR) : join(plugin, 'motvin-backend', 'data', 'inspirations');
const types = JSON.parse(readFileSync(join(here, 'site-types.json'), 'utf-8'));
const PAGE = new Map(types.pages.map((t) => [t.id, t.label]));
const SECTION = new Map(types.sections.map((t) => [t.id, t.label]));

const [app, version] = process.argv.slice(2);
if (!app || !/^\d{4}-\d{2}-\d{2}$/.test(version ?? '')) {
  console.error('Usage: node motvin-web/tools/site-review/apply-site-review.mjs <app> <version>');
  process.exit(2);
}
const reviewDir = join(data, '..', 'reviews', `${app}-site-${version}`);
const versionDir = join(data, 'screens', 'site', app, 'versions', version);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf-8'));

/** A section picture in grey at 480 px wide, with plain strips at its top and bottom left out. */
async function grey(rel) {
  const file = join(reviewDir, rel);
  const { width = 1 } = await sharp(file).metadata();
  const big = await sharp(file).resize({ width: 480 }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const W = big.info.width; const H = big.info.height;
  const flat = (y) => { let lo = 255; let hi = 0; for (let x = 0; x < W; x++) { const v = big.data[y * W + x]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo < 6; };
  let top = 0; let bottom = H;
  while (top < bottom && flat(top)) top++;
  while (bottom > top && flat(bottom - 1)) bottom--;
  const k = width / W;
  const { data, info } = await sharp(file)
    .extract({ left: 0, top: Math.round(top * k), width, height: Math.max(1, Math.round(Math.max(1, bottom - top) * k)) })
    .resize({ width: 480 }).greyscale().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/** What is drawn, not its colours: each pixel that stands out from its row's background (text, icons, lines). */
function ink(g) {
  const m = new Uint8Array(g.w * g.h);
  for (let y = 0; y < g.h; y++) {
    const hist = new Uint32Array(256);
    for (let x = 0; x < g.w; x++) hist[g.data[y * g.w + x]]++;
    let bg = 0;
    for (let v = 1; v < 256; v++) if (hist[v] > hist[bg]) bg = v;
    for (let x = 0; x < g.w; x++) m[y * g.w + x] = Math.abs(g.data[y * g.w + x] - bg) > 30 ? 1 : 0;
  }
  return m;
}

/**
 * Whether a later copy of the site's header or footer (paths in the review pack) really looks different from the
 * first. What is drawn is compared, not colours, so the same bar on grey or on white, with or without a banner
 * over it, is the same. It differs when its drawing does not line up with the first's (over 65% of drawn pixels
 * apart at the best place), or when it adds drawing the first does not have (an extra row of icons). Checked on a
 * real site's 23 repeats: every same copy and every different one judged right.
 */
async function looksDifferent(firstRel, laterRel, unreadable = true) {
  try {
    const { best, added } = await drawingApart(firstRel, laterRel);
    return best > 0.65 || added > 0.15;
  } catch {
    // A picture that cannot be read is not held against the review (unreadable: what it counts as).
    return unreadable;
  }
}

/** A picture's main colour (its background): the commonest colour, as [r, g, b]. */
async function mainColour(rel) {
  const { data, info } = await sharp(join(reviewDir, rel)).resize({ width: 80 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const count = new Map(); let best = null; let n = 0;
  for (let i = 0; i < info.width * info.height * 3; i += 3) {
    const k = `${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`; const c = (count.get(k) || 0) + 1; count.set(k, c);
    if (c > n) { n = c; best = [data[i], data[i + 1], data[i + 2]]; }
  }
  return best;
}
/**
 * Whether two footers differ: other links (their drawing), or the same links in another colour (a white footer on one
 * part of the site, a dark one on another) — a footer of its own either way. Top bars go by their menus instead.
 */
async function footerDiffers(firstRel, laterRel, unreadable = true) {
  try {
    const [a, b] = await Promise.all([mainColour(firstRel), mainColour(laterRel)]);
    if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 60) return true;
  } catch {
    return unreadable;
  }
  return looksDifferent(firstRel, laterRel, unreadable);
}

/** How far apart two pictures' drawings are at their best place (0 the same, 1 nothing in common), and how much the taller adds. */
async function drawingApart(firstRel, laterRel) {
  const [first, later] = await Promise.all([grey(firstRel), grey(laterRel)]);
  const laterTaller = later.h > first.h;
  const [tall, short] = laterTaller ? [later, first] : [first, later];
  const mt = ink(tall); const ms = ink(short);
  let best = Infinity; let at = 0;
  for (let off = 0; off + short.h <= tall.h; off++) {
    let either = 0; let miss = 0;
    for (let r = 0; r < short.h; r++) for (let c = 0; c < tall.w; c++) {
      const x = mt[(off + r) * tall.w + c]; const y = ms[r * short.w + c];
      if (x || y) { either++; if (x !== y) miss++; }
    }
    const v = either ? miss / either : 1;
    if (v < best) { best = v; at = off; }
  }
  let added = 0;
  if (laterTaller) {
    let total = 0; let outside = 0;
    for (let r = 0; r < tall.h; r++) for (let c = 0; c < tall.w; c++) if (mt[r * tall.w + c]) { total++; if (r < at || r >= at + short.h) outside++; }
    added = total ? outside / total : 0;
  }
  return { best, added };
}
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

// Pages and sections sit in a folder per page, named after the page (pages/Home/1, sections/Home/1-1); an older
// capture keeps them loose. Mirrors sitePaths / arrangePageFolders in src/lib/server/siteImport.ts.
function sitePaths(group) {
  const root = join(versionDir, group);
  const out = new Map();
  if (!existsSync(root)) return out;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.json')) out.set(entry.name.slice(0, -5), `${group}/${entry.name.slice(0, -5)}`);
    else if (entry.isDirectory()) for (const f of readdirSync(join(root, entry.name))) if (f.endsWith('.json')) out.set(f.slice(0, -5), `${group}/${entry.name}/${f.slice(0, -5)}`);
  }
  return out;
}
function arrangePageFolders() {
  const folders = new Map();
  const used = new Set();
  const pages = [...sitePaths('pages')].filter(([key]) => /^\d+$/.test(key)).sort((x, y) => Number(x[0]) - Number(y[0]));
  for (const [key, rel] of pages) {
    const n = Number(key);
    const meta = readJson(join(versionDir, `${rel}.json`));
    const base = (meta.customName || meta.name || `Page ${n}`).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '') || `Page ${n}`;
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k += 1) name = `${base} ${k}`;
    used.add(name.toLowerCase());
    folders.set(n, name);
  }
  for (const group of ['pages', 'sections']) {
    const root = join(versionDir, group);
    if (!existsSync(root)) continue;
    for (const [key, rel] of sitePaths(group)) {
      const folder = folders.get(Number(key.split('-')[0]));
      if (!folder || rel === `${group}/${folder}/${key}`) continue;
      mkdirSync(join(root, folder), { recursive: true });
      // Its picture, sidecar and any parts ("7.part2.webp") move together.
      const from = join(versionDir, dirname(rel));
      for (const f of readdirSync(from)) if (f.startsWith(`${key}.`)) renameSync(join(from, f), join(root, folder, f));
    }
    for (const entry of readdirSync(root, { withFileTypes: true })) if (entry.isDirectory() && readdirSync(join(root, entry.name)).length === 0) rmSync(join(root, entry.name), { recursive: true });
  }
}


if (!existsSync(join(reviewDir, 'site-review.json'))) {
  console.error(`No review pack at ${reviewDir}/site-review.json — this is not a Web (site) upload, or it was cleared.`);
  process.exit(2);
}
const pack = readJson(join(reviewDir, 'site-review.json'));
const correctionsFile = join(reviewDir, 'corrections.json');
if (!existsSync(correctionsFile)) {
  console.log(`review check: corrections.json is missing — write ${correctionsFile} (see motvin-web/docs/review-motvin-site.md)`);
  process.exit(1);
}
let corrections;
try {
  corrections = readJson(correctionsFile);
} catch (error) {
  console.log(`review check: corrections.json is not valid JSON — ${error.message}`);
  process.exit(1);
}
const pagesIn = corrections.pages ?? {};
const sectionsIn = corrections.sections ?? {};

// A verdict says what the picture shows, in a few words of its own — not just its type's name.
const verdictOk = (v, label) => typeof v === 'string' && v.trim().split(/\s+/).length >= 4 && v.trim().toLowerCase() !== String(label).toLowerCase();
const problems = [];
const removedPages = new Set();
for (const page of pack.pages) {
  const c = pagesIn[page.n];
  if (!c) { problems.push(`page ${page.n}: no entry — look at ${page.look.top} and ${page.look.overview}`); continue; }
  if (c.remove === true) { removedPages.add(page.n); if (!verdictOk(c.verdict, '')) problems.push(`page ${page.n}: say why it is removed ("verdict")`); continue; }
  if (!PAGE.has(c.pageType)) problems.push(`page ${page.n}: pageType "${c.pageType}" is not one of ${[...PAGE.keys()].join(', ')}`);
  if (!verdictOk(c.verdict, PAGE.get(c.pageType))) problems.push(`page ${page.n}: needs a verdict saying what the page shows (4 words or more)`);
}
for (const page of pack.pages) {
  if (removedPages.has(page.n)) continue;
  for (const s of page.sections) {
    const c = sectionsIn[s.key];
    if (!c) { problems.push(`section ${s.key}: no entry — look at ${s.look}`); continue; }
    if (c.remove === true) { if (!verdictOk(c.verdict, '')) problems.push(`section ${s.key}: say why it is removed ("verdict")`); continue; }
    if (!SECTION.has(c.sectionType)) problems.push(`section ${s.key}: sectionType "${c.sectionType}" is not one of ${[...SECTION.keys()].join(', ')}`);
    if (!verdictOk(c.verdict, SECTION.get(c.sectionType))) problems.push(`section ${s.key}: needs a verdict saying what it shows (4 words or more)`);
  }
}
// The site's header, its menus and its footer are captured again on every page: kept once, on the FIRST page that
// has them, and each repeat on a later page is removed — unless it really looks different. "differs" alone is not
// trusted: the two pictures are compared, and a repeat that looks the same is refused whatever the reviewer says.
// A site can span several addresses (investors.duolingo.com, support.apple.com…). Another address's header or footer
// is its own when it looks different (Duolingo's investor site): it is kept, not removed as a repeat; one that looks
// the same (Apple's one bar on support.apple.com too) is a repeat as anywhere. www. is the same address.
const SHARED = new Set(['navigation', 'nav-menu', 'footer']);
const hostOf = (page) => {
  try {
    return new URL(page.url).host.replace(/^www\./, '');
  } catch {
    return '';
  }
};
// A removed section counts as what the recorder saw (its menu stays a menu), so removing the first copy under
// another type cannot move a menu, header or footer to a later page.
const typeOf = (s) => (sectionsIn[s.key]?.remove === true ? s.sectionType : sectionsIn[s.key]?.sectionType ?? s.sectionType);
// Which top bar each page has. Most sites have one bar on every page, but a part of the site can have its own
// (Uxcel's Blog and Teams pages: their own bar, with their own "Product" and "Resources" menus): those pages' top bar
// and menus are their own — never repeats of the first bar's, even with the same name. A page with no menus and no
// Navigation piece, or one whose picture can't be read, goes with the first bar: pages are only split when seen to differ.
const barOfPage = new Map();
// Two pages share a bar when their bars' menus are mostly the same (half or more of the names: a page that missed one
// of its menus still matches) and the bar pictures don't look different. The menus tell bars apart that look alike —
// Uxcel's have the same logo and button, only the links between them differ.
{
  const bars = [];
  const menusOf = (page) => new Set(page.sections.filter((x) => x.sectionType === 'nav-menu').map((x) => String(x.heading ?? '').toLowerCase().replace(/\bmenu\b/g, '').trim()).filter(Boolean));
  // A bar with menus and a bar without any are different bars (Stripe's Careers: plain links; its Contact Sales: only a
  // Sign up button, where the main bar has Products, Solutions… menus). Their pictures can't tell: Stripe's bars sit
  // over different page tops, so even its true repeats "look different". The same bar with its menus missed is the
  // main one: the recorder notes menus it saw and could not open (menusMissed), and a page with no top bar piece goes
  // with the first bar as before.
  const noMenusOwnBar = (page) => page.sections.some((x) => x.sectionType === 'navigation') && page.menusMissed !== true;
  const alike = (a, b) => {
    if (!a.menus.size && !b.menus.size) return true;
    if (!a.menus.size) return !a.ownWithout;
    if (!b.menus.size) return !b.ownWithout;
    const both = [...a.menus].filter((m) => b.menus.has(m)).length;
    return both / new Set([...a.menus, ...b.menus]).size >= 0.5;
  };
  for (const page of pack.pages) {
    if (removedPages.has(page.n)) continue;
    const nav = page.sections.find((x) => x.sectionType === 'navigation' && x.look);
    const menus = menusOf(page);
    const here = { menus, ownWithout: noMenusOwnBar(page) };
    let bar = -1;
    for (let i = 0; i < bars.length && bar < 0; i++) {
      if (!alike(bars[i], here)) continue;
      // Both bars have menus and they are the same menus: the same bar, whatever the pictures say (Stripe's About bar
      // sits over another page top, so its picture "looks different" from Home's). Pictures decide only where there
      // are no menus to go by.
      const byMenus = bars[i].menus.size > 0 && menus.size > 0;
      if (!byMenus && nav && bars[i].look && (await looksDifferent(bars[i].look, nav.look, false))) continue;
      bar = i;
    }
    if (bar < 0) { bars.push({ look: nav?.look ?? null, ...here }); bar = bars.length - 1; }
    barOfPage.set(page.n, bar);
  }
}
const menusOfPack = (page) => new Set(page.sections.filter((x) => x.sectionType === 'nav-menu').map((x) => String(x.heading ?? '').toLowerCase().replace(/\bmenu\b/g, '').trim()).filter(Boolean));
const pageOfKey = new Map(pack.pages.flatMap((page) => page.sections.map((x) => [x.key, page.n])));
// The top bar and its menus go by bar; a footer is the site's one footer (the same under every bar) unless its picture
// says otherwise — the repeat rule below.
const sameKey = (s) => `${typeOf(s)}|${(s.heading ?? '').trim().toLowerCase()}|${typeOf(s) === 'footer' ? 0 : barOfPage.get(pageOfKey.get(s.key)) ?? 0}`;
// A header menu the recorder opened and captured ("Watch menu") is a menu: kept, it stays a menu (so the menu rule
// below applies to it), or it is removed. Called something else, a copy of it would slip past that rule.
for (const page of pack.pages) {
  if (removedPages.has(page.n)) continue;
  for (const s of page.sections) {
    const c = sectionsIn[s.key];
    if (s.sectionType === 'nav-menu' && c && c.remove !== true && c.sectionType !== 'nav-menu') {
      problems.push(`section ${s.key}: "${s.heading || 'a header menu'}" is a header menu the recorder opened — keep it as "nav-menu" or remove it, never as "${c.sectionType}"`);
    }
  }
}
// The first copy of each, on the first kept page, whether the reviewer kept it or not.
const firstOf = new Map();
// A menu whose first copy is no use: the later copy kept in its place.
const menuStandIn = new Map();
for (const page of pack.pages) {
  if (removedPages.has(page.n)) continue;
  for (const s of page.sections) if (SHARED.has(typeOf(s)) && !firstOf.has(sameKey(s))) firstOf.set(sameKey(s), { key: s.key, page: page.n, look: s.look, host: hostOf(page) });
}
// The site's very first copy of each, whatever bar it is under: what another bar's own header or footer is told apart from.
const firstAnyOf = new Map();
const anyKey = (s) => `${typeOf(s)}|${(s.heading ?? '').trim().toLowerCase()}`;
for (const page of pack.pages) {
  if (removedPages.has(page.n)) continue;
  for (const s of page.sections) if (SHARED.has(typeOf(s)) && !firstAnyOf.has(anyKey(s))) firstAnyOf.set(anyKey(s), { key: s.key, page: page.n, look: s.look, host: hostOf(page), bar: barOfPage.get(page.n) ?? 0 });
}
// Another bar's own header or footer — another address (Duolingo's investor site) or another part of the site
// (Uxcel's Blog), looking different from the first copy — is not a repeat: removed, it goes only for a reason (a
// blank strip, a broken picture) given in "why".
{
  const hostSeen = new Set();
  for (const page of pack.pages) {
    if (removedPages.has(page.n)) continue;
    const host = hostOf(page);
    const bar = barOfPage.get(page.n) ?? 0;
    for (const s of page.sections) {
      const type = typeOf(s);
      if (type !== 'navigation' && type !== 'footer') continue;
      const first = firstAnyOf.get(anyKey(s));
      const c = sectionsIn[s.key];
      // Only each bar's first copy: its later pages repeat it, as on the main bar's pages.
      // A part of the site with its own top bar can have its own footer too (Whop's Network pages: a dark "Get the Whop
      // app" footer of their own, not Home's black one).
      if (!first || first.key === s.key || (first.host === host && first.bar === bar) || hostSeen.has(`${host}|${bar}|${type}`)) continue;
      hostSeen.add(`${host}|${bar}|${type}`);
      if (!c || c.remove !== true) continue;
      if (typeof c.why === 'string' && c.why.trim().split(/\s+/).length >= 4) continue;
      // A footer of a part of the same address is held to it only when the pictures are seen to differ.
      if (!(await looksDifferent(first.look, s.look, !(type === 'footer' && first.host === host)))) continue;
      problems.push(`section ${s.key}: the ${SECTION.get(type) ?? type} of ${first.host === host ? `page ${page.n} (this part of the site has its own top bar)` : host || 'another address'} looks different from ${first.key} on page ${first.page} — it is that address's own, so keep it (say how it differs in "differs"), or say why it is no use in "why" (4 words or more)`);
    }
  }
}
for (const page of pack.pages) {
  if (removedPages.has(page.n)) continue;
  for (const s of page.sections) {
    const c = sectionsIn[s.key];
    if (!c || c.remove === true || !SHARED.has(c.sectionType)) continue;
    const first = firstOf.get(sameKey(s));
    if (!first || first.key === s.key || first.page === page.n) continue;
    const label = `${SECTION.get(c.sectionType)}${s.heading ? ` "${s.heading}"` : ''}`;
    // A header menu ("Watch menu") is the site's own, the same on every page: it is kept on the first page that has
    // it and nowhere else — however its picture differs (each catches a slice of its page under it).
    if (c.sectionType === 'nav-menu') {
      // A first copy that is no use (the menu didn't open in its picture), removed with why: the first later copy
      // kept takes its place — it moves to the first page, below — and any copy after that is a repeat of it.
      const firstC = sectionsIn[first.key];
      const brokenFirst = firstC?.remove === true && typeof firstC.why === 'string' && firstC.why.trim().split(/\s+/).length >= 4;
      if (brokenFirst) {
        const stand = menuStandIn.get(sameKey(s));
        if (!stand) {
          menuStandIn.set(sameKey(s), s.key);
          continue;
        }
        if (stand === s.key) continue;
        problems.push(`section ${s.key}: the ${label} is already kept as ${stand} (in place of ${first.key}, which didn't show it) — remove this one`);
        continue;
      }
      problems.push(firstC?.remove === true
        ? `section ${s.key}: the ${label} belongs on page ${first.page}, the first page that has it — keep ${first.key} and remove this one (or, if ${first.key}'s picture shows no open menu, say so in its "why")`
        : `section ${s.key}: the ${label} is already kept as ${first.key} on page ${first.page} — remove this one`);
      continue;
    }
    const differs = (a, b, unreadable) => (c.sectionType === 'footer' ? footerDiffers(a, b, unreadable) : looksDifferent(a, b, unreadable));
    // The first copy goes, a later one stays: the header and footer belong on the first page (Home), not moved later.
    if (sectionsIn[first.key]?.remove === true && !(await differs(first.look, s.look))) {
      problems.push(`section ${s.key}: the same ${label} as ${first.key} on page ${first.page}, which is removed — keep ${first.key} (the first page that has it) and remove this one`);
      continue;
    }
    if (!(typeof c.differs === 'string' && c.differs.trim().split(/\s+/).length >= 4)) {
      problems.push(`section ${s.key}: repeats ${first.key} (the same ${label} on page ${first.page}) — remove it, or say how it differs ("differs", 4 words or more)`);
    } else if (!(await differs(first.look, s.look))) {
      problems.push(`section ${s.key}: says it differs from ${first.key}, but the two pictures look the same — remove it`);
    } else if (c.sectionType === 'navigation' && menusOfPack(pack.pages.find((x) => x.n === page.n) ?? { sections: [] }).size > 0 && menusOfPack(pack.pages.find((x) => x.n === first.page) ?? { sections: [] }).size > 0) {
      // Its page has the same menus as the first copy's: it is that bar, however its picture differs (Stripe's About
      // bar over another page top) — "differs" can't keep it.
      problems.push(`section ${s.key}: says it differs from ${first.key}, but both pages have the same menus, so it is the same top bar — remove it`);
    }
  }
}
const ownFooters = [];
// Footers, one of each look: a footer with other links, or the same links in another colour, is kept once (its first
// page); the same one again goes. A removed footer that matches no kept footer is lost from the library — kept, or
// removed with a reason ("why", 4 words or more). Pictures that cannot be read count as the same.
{
  const footers = [];
  for (const page of pack.pages) {
    if (removedPages.has(page.n)) continue;
    for (const s of page.sections) if (typeOf(s) === 'footer' && s.look) footers.push({ s, page: page.n, c: sectionsIn[s.key] });
  }
  const kept = footers.filter((f) => f.c && f.c.remove !== true);
  // Nearly nothing drawn: a blank strip, not a footer.
  const blankLook = async (rel) => { try { const m = ink(await grey(rel)); let n = 0; for (const v of m) n += v; return n / m.length < 0.005; } catch { return false; } };
  const said = (key) => problems.some((p) => p.startsWith(`section ${key}:`));
  for (const f of footers) {
    if (!f.c || said(f.s.key)) continue;
    if (f.c.remove === true) {
      let match = false;
      for (const k of kept) if (!(await footerDiffers(k.s.look, f.s.look, false))) { match = true; break; }
      if (match) continue;
      // Kept by the check itself, whatever reason the reviewer gave (Base's dark Vision footer and Phantom's cream
      // one went as "the same footer as Home" in Dec 2026) — only a blank or broken picture may go.
      if (await blankLook(f.s.look)) continue;
      sectionsIn[f.s.key] = { sectionType: 'footer', verdict: `Footer of page ${f.page}, its own: other links or another colour than every other footer kept`, differs: 'other links or another colour than the footers kept' };
      f.c = sectionsIn[f.s.key];
      kept.push(f);
      ownFooters.push(f.s.key);
    } else {
      for (const k of kept) {
        if (k === f) break;
        if (k.page === f.page) continue;
        if (!(await footerDiffers(k.s.look, f.s.look, true))) { problems.push(`section ${f.s.key}: the same footer as ${k.s.key} on page ${k.page}, already kept (same links, same colour) — remove it`); break; }
      }
    }
  }
}
// What a person checking the result would look for (the Uxcel upload's faults):
// - A top bar's own menu or the bar itself removed with no reason: a menu lost from the library. The first copy of each
//   (on its bar's first page) goes only for a reason given in "why" (4 words or more) — a menu that didn't open, a
//   blank strip — or for a later copy kept in its place.
for (const [k, first] of firstOf) {
  const type = k.split('|')[0];
  if (type !== 'nav-menu' && type !== 'navigation') continue;
  const c = sectionsIn[first.key];
  if (!c || c.remove !== true) continue;
  if (typeof c.why === 'string' && c.why.trim().split(/\s+/).length >= 4) continue;
  const laterKept = pack.pages.some((page) => !removedPages.has(page.n) && page.sections.some((x) => x.key !== first.key && sameKey(x) === k && sectionsIn[x.key] && sectionsIn[x.key].remove !== true));
  if (laterKept) continue;
  const heading = pack.pages.flatMap((page) => page.sections).find((x) => x.key === first.key)?.heading;
  problems.push(`section ${first.key}: the ${SECTION.get(type) ?? type}${heading ? ` "${heading}"` : ''} is removed and kept nowhere else — it would be lost from the library: keep it, or say why it is no use in "why" (4 words or more)`);
}
// - A kept piece that came out blank: nothing drawn on it (a Navigation cut below its bar). It is no use.
for (const page of pack.pages) {
  if (removedPages.has(page.n)) continue;
  for (const s of page.sections) {
    const c = sectionsIn[s.key];
    if (!c || c.remove === true || !s.look) continue;
    try {
      // Drawn: the share of pixels that stand out from the background. Blank: under 0.02% (Duolingo's plainest footer,
      // pale links under a lot of white, is 0.33%).
      const { data } = await sharp(join(reviewDir, s.look)).resize({ width: 960 }).greyscale().raw().toBuffer({ resolveWithObject: true });
      const count = new Uint32Array(256);
      for (const v of data) count[v] += 1;
      let bg = 0;
      for (let v = 1; v < 256; v++) if (count[v] > count[bg]) bg = v;
      let ink = 0;
      for (const v of data) if (Math.abs(v - bg) > 40) ink += 1;
      if (data.length && ink / data.length < 0.0002) problems.push(`section ${s.key}: its picture is blank (one plain colour, nothing in it) — remove it and say so in "why"`);
    } catch { /* a picture that can't be read is not called blank */ }
  }
}

// Claude's doubts: where a rule above seems wrong for this site ("these two Resources menus show different links"),
// it says so here — the rules still decide, and the doubts are shown to the admin in Agent Upload.
const doubts = Array.isArray(corrections.doubts) ? corrections.doubts : [];
for (const [i, d] of doubts.entries()) {
  if (!d || typeof d.about !== 'string' || !d.about.trim() || typeof d.doubt !== 'string' || d.doubt.trim().split(/\s+/).length < 6) {
    problems.push(`doubts ${i + 1}: needs "about" (what it is about: "section 5-3") and "doubt" (what seems wrong and why, 6 words or more)`);
  }
}

// Each kept section is described from its own picture: one sentence pasted onto many is not a review.
const verdictUses = new Map();
for (const [key, c] of Object.entries(sectionsIn)) {
  if (!c || c.remove === true || typeof c.verdict !== 'string') continue;
  const v = c.verdict.trim().toLowerCase();
  verdictUses.set(v, [...(verdictUses.get(v) ?? []), key]);
}
for (const [v, keys] of verdictUses) if (keys.length > 2) problems.push(`sections ${keys.join(', ')}: the same verdict "${v}" — describe what each one shows`);
const known = new Set(pack.pages.flatMap((p) => p.sections.map((s) => s.key)));
for (const key of Object.keys(sectionsIn)) if (!known.has(key)) problems.push(`section ${key}: not in this upload`);
for (const key of Object.keys(pagesIn)) if (!pack.pages.some((p) => String(p.n) === String(key))) problems.push(`page ${key}: not in this upload`);
if (!pack.pages.some((p) => !removedPages.has(p.n))) problems.push('every page is removed — a site needs at least one page');
// The app itself: its category and tagline, decided from the landing page, as the Web App review does.
const info = corrections.app;
const industries = pack.industries ?? [];
if (!info) problems.push('app: no entry — set "industry" and "tagline" from the landing page');
else {
  if (!industries.includes(info.industry)) problems.push(`app: industry "${info.industry}" is not one of ${industries.join(', ')}`);
  const words = typeof info.tagline === 'string' ? info.tagline.trim().split(/\s+/).length : 0;
  // 45 characters is what the library's taglines run to: it fits two lines under the app's name on its page.
  if (words < 3 || info.tagline.trim().length > 45) problems.push(`app: tagline must be 3 words or more and at most 45 characters (now ${info.tagline.trim().length}) — like "Online design and publishing with templates"`);
  else if (/[.!]$/.test(info.tagline.trim())) problems.push('app: tagline is a phrase, not a sentence — drop the final full stop');
  // "saas" is what every new site comes in as, so keeping it is easy to do without deciding. Keeping it, or not
  // picking "ecommerce" for a site that sells things, needs a reason: what software it sells, or why it is no shop.
  const why = typeof info.industryWhy === 'string' ? info.industryWhy.trim() : '';
  const reasoned = why.split(/\s+/).filter(Boolean).length >= 4;
  const shopPages = pack.pages
    .filter((p) => !removedPages.has(p.n))
    .filter((p) => {
      try {
        return /(^|\/)(store|shop|cart|bag|basket|checkout|buy)(\/|$)/i.test(new URL(p.url).pathname);
      } catch {
        return false;
      }
    });
  if (shopPages.length && info.industry !== 'ecommerce' && !reasoned) {
    problems.push(`app: industry "${info.industry}", but the site sells things — ${shopPages.map((p) => `page ${p.n} (${new URL(p.url).pathname})`).join(', ')} — pick "ecommerce", or say in "industryWhy" why it is not a shop`);
  } else if (info.industry === 'saas' && !reasoned) {
    problems.push('app: industry "saas" is what every new site comes in as — keep it only for a site that sells software to use (say which in "industryWhy", 4 words or more), else pick what it is for');
  }
}

// Look again: once the first pass is complete, the spots where a review tends to slip are listed in
// look-again.json, and a fresh look decides each one from its picture — kept with a reason, or fixed — as the iOS
// and Web App review does (docs/review-motvin.md 7b). The list is made once, so a fix cannot make an item vanish.
const lookFile = join(reviewDir, 'look-again.json');
// Headings that point at a type, to catch a section named something else ("Frequently asked questions" as content).
const HEADING_HINTS = [
  ['faq', /\b(?:faqs?|frequently asked|questions)\b/i],
  ['pricing', /\b(?:pricing|plans?|prices?|per month)\b/i],
  ['testimonials', /\b(?:testimonials?|what (?:our )?customers|reviews?|loved by|customer stories)\b/i],
  ['logos', /\b(?:trusted by|used by|customers include)\b/i],
  ['how-it-works', /\bhow it works\b/i],
  ['contact', /\b(?:contact|get in touch|talk to (?:us|sales))\b/i],
  ['blog', /\b(?:blog|articles?|latest news)\b/i],
  ['team', /\b(?:our team|leadership|meet the)\b/i],
];
if (!problems.length && !existsSync(lookFile)) {
  const items = [];
  for (const page of pack.pages) {
    const c = pagesIn[page.n];
    if (c.remove === true) items.push({ key: `page ${page.n}`, kind: 'removed', look: page.look.top, ask: `page ${page.n} (${page.url}) was removed — a real page of the site (keep it) or truly not one?`, was: 'removed' });
    else if (c.pageType !== page.pageType) items.push({ key: `page ${page.n}`, kind: 'changed', look: page.look.top, ask: `page ${page.n} was ${page.pageType}, now ${c.pageType} — which is it?`, was: c.pageType });
  }
  for (const page of pack.pages) {
    if (removedPages.has(page.n)) continue;
    for (const s of page.sections) {
      const c = sectionsIn[s.key];
      const repeat = c.remove === true && SHARED.has(s.sectionType);
      if (c.remove === true && !repeat) items.push({ key: s.key, kind: 'removed', look: s.look, ask: `section ${s.key} was removed ("${c.verdict}") — no use as an example, or a real section to keep?`, was: 'removed' });
      if (c.remove === true) continue;
      if (c.sectionType !== s.sectionType) items.push({ key: s.key, kind: 'changed', look: s.look, ask: `section ${s.key} was ${s.sectionType}, now ${c.sectionType}${s.heading ? ` (heading "${s.heading}")` : ''} — which is it?`, was: c.sectionType });
      else {
        const hint = SHARED.has(c.sectionType) ? null : HEADING_HINTS.find(([type, re]) => type !== c.sectionType && re.test(s.heading ?? ''));
        if (hint) items.push({ key: s.key, kind: 'heading', look: s.look, ask: `section ${s.key} is ${c.sectionType}, but its heading "${s.heading}" reads like ${hint[0]} — which is it?`, was: c.sectionType });
      }
    }
  }
  if (items.length) writeJson(lookFile, items);
}
const lookItems = existsSync(lookFile) ? readJson(lookFile) : [];
if (!problems.length && lookItems.length) {
  const decided = new Map((Array.isArray(corrections.lookAgain) ? corrections.lookAgain : []).map((e) => [String(e?.key), e]));
  const now = (item) => {
    if (item.key.startsWith('page ')) { const c = pagesIn[item.key.slice(5)]; return c?.remove === true ? 'removed' : c?.pageType; }
    const c = sectionsIn[item.key];
    return c?.remove === true ? 'removed' : c?.sectionType;
  };
  for (const item of lookItems) {
    const d = decided.get(item.key);
    if (!d) problems.push(`look again (${item.kind}): ${item.ask} — open ${item.look} and decide it ("lookAgain": [{ "key": "${item.key}", "decision": "keep" or "fixed", "why" }])`);
    else if (!['keep', 'fixed'].includes(d.decision) || typeof d.why !== 'string' || d.why.trim().split(/\s+/).length < 4) problems.push(`look again ${item.key}: needs "decision" keep or fixed, and a "why" of 4 words or more`);
    else if (d.decision === 'fixed' && now(item) === item.was) problems.push(`look again ${item.key}: said fixed, but it is unchanged in corrections.json — change it there, or decide "keep"`);
  }
  for (const key of decided.keys()) if (!lookItems.some((item) => item.key === key)) problems.push(`lookAgain: nothing on the look-again list is ${key}`);
}

if (problems.length) {
  console.log(`review check: ${problems.length} problem(s) left`);
  for (const p of problems) console.log(`  - ${p}`);
  process.exit(1);
}

if (ownFooters.length) console.log(`review check: kept ${ownFooters.join(', ')} — each footer differs from every other footer kept (other links or another colour), so it is its page's own`);

// Apply: types onto the sidecars, removals off the disk. A removed page takes its sections with it.
let fixes = 0;
const where = sitePaths('sections');
// Where each removed header menu sat in its page's bar (its order), by page and name.
const removedMenuAt = new Map();
const pageAt = sitePaths('pages');
const drop = (rel) => {
  // Its picture, sidecar and any parts ("7.part2.webp").
  const folder = join(versionDir, dirname(rel));
  const key = rel.split('/').pop();
  if (existsSync(folder)) for (const f of readdirSync(folder)) if (f.startsWith(`${key}.`)) rmSync(join(folder, f), { force: true });
  fixes += 1;
};
// Where a page whose top bar or footer went as a repeat shows them from: the page that keeps that bar (the first page
// of its bar — Whop's Network takes its Pricing's bar, not Home's) and the kept footer its own looks most like (Whop's
// Network: its Careers' footer, not Home's). Saved on the page ("pages/3"), so the site shows the right ones.
const keptSection = (key) => sectionsIn[key] && sectionsIn[key].remove !== true;
async function sharedFrom(page) {
  const out = {};
  for (const s of page.sections) {
    if (sectionsIn[s.key]?.remove !== true) continue;
    if (s.sectionType === 'navigation' && !out.navFrom) {
      const first = firstOf.get(sameKey(s));
      if (first && first.page !== page.n && keptSection(first.key) && !removedPages.has(first.page)) out.navFrom = `pages/${first.page}`;
    }
    if (s.sectionType === 'footer' && !out.footerFrom && s.look) {
      // The kept footer of a page with the same top bar first (its own part of the site), else the one it looks most like.
      let best = null;
      for (const other of pack.pages) {
        if (other.n === page.n || removedPages.has(other.n)) continue;
        for (const f of other.sections) {
          if (f.sectionType !== 'footer' || !f.look || !keptSection(f.key) || sectionsIn[f.key].sectionType !== 'footer') continue;
          // The same footer (same links, same colour) first, then one of its own part of the site.
          const part = (await footerDiffers(f.look, s.look, true)) ? (barOfPage.get(other.n) === barOfPage.get(page.n) ? 1 : 2) : 0;
          const apart = await drawingApart(f.look, s.look).then((d) => d.best + d.added).catch(() => Infinity);
          if (!best || part < best.part || (part === best.part && apart < best.apart)) best = { n: other.n, part, apart };
        }
      }
      if (best && Number.isFinite(best.apart)) out.footerFrom = `pages/${best.n}`;
    }
  }
  return out;
}
for (const page of pack.pages) {
  if (!pageAt.has(String(page.n))) continue;
  const side = join(versionDir, `${pageAt.get(String(page.n))}.json`);
  const c = pagesIn[page.n];
  if (c.remove === true) {
    drop(pageAt.get(String(page.n)));
    for (const s of page.sections) if (where.has(s.key)) drop(where.get(s.key));
    continue;
  }
  const { navFrom: _n, footerFrom: _f, ...meta } = readJson(side);
  if (meta.pageType !== c.pageType) fixes += 1;
  const from = await sharedFrom(page);
  // A page named by hand in the recorder keeps its name; its type is still the closest one in the list.
  writeJson(side, { ...meta, ...from, pageType: c.pageType, fineType: c.pageType, name: meta.customName || (c.pageType === 'landing' ? 'Home' : PAGE.get(c.pageType)), screenType: { landing: 'landing', pricing: 'pricing', login: 'login', signup: 'signup', product: 'product', 'not-found': 'error' }[c.pageType] ?? 'other', reviewNote: c.verdict.trim() });
  for (const s of page.sections) {
    if (!where.has(s.key)) continue;
    const sside = join(versionDir, `${where.get(s.key)}.json`);
    const sc = sectionsIn[s.key];
    if (sc.remove === true) {
      // A removed menu's place in its bar, for the copy that may stand in for it (moved to this page below).
      const gone = readJson(sside);
      if (gone.sectionType === 'nav-menu' && gone.heading && Number.isFinite(Number(gone.order))) removedMenuAt.set(`${page.n}|${String(gone.heading).trim().toLowerCase()}`, Number(gone.order));
      drop(where.get(s.key));
      continue;
    }
    const smeta = readJson(sside);
    if (smeta.sectionType !== sc.sectionType) fixes += 1;
    writeJson(sside, { ...smeta, sectionType: sc.sectionType, fineType: sc.sectionType, name: SECTION.get(sc.sectionType), pageType: c.pageType, reviewNote: sc.verdict.trim() });
  }
}

// The site's header menus belong on the first page of their address (Home, for the main address). One that page's
// capture missed, kept on a later page of the same address (the first that has it), moves to that first page: after
// its own menus, with that page's facts. Its picture is the same menu, so nothing is lost and the page shows the whole
// menu bar's menus together. A menu of another address (investors.…), or of another top bar (Uxcel's Blog has its
// own), stays with the first page of that address and bar.
{
  const now = sitePaths('sections');
  const firstOfHost = new Map();
  const placeOf = (p) => `${hostOf(p)}|${barOfPage.get(p.n) ?? 0}`;
  for (const p of pack.pages) if (!removedPages.has(p.n) && !firstOfHost.has(placeOf(p))) firstOfHost.set(placeOf(p), p);
  const targets = new Map();
  const targetFor = (firstPage) => {
    if (targets.has(firstPage.n)) return targets.get(firstPage.n);
    const firstMeta = pageAt.has(String(firstPage.n)) ? readJson(join(versionDir, `${pageAt.get(String(firstPage.n))}.json`)) : {};
    const usedK = new Set([...firstPage.sections.map((x) => Number(String(x.key).split('-')[1])), ...[...now.keys()].filter((k) => k.startsWith(`${firstPage.n}-`)).map((k) => Number(k.split('-')[1]))]);
    const menuOrders = [...now.entries()].filter(([k]) => k.startsWith(`${firstPage.n}-`)).map(([, rel]) => readJson(join(versionDir, `${rel}.json`))).filter((m) => m.sectionType === 'nav-menu').map((m) => Number(m.order) || 0);
    const t = { firstMeta, usedK, order: menuOrders.length ? Math.max(...menuOrders) : 1000 + firstPage.n * 100 + 1 };
    targets.set(firstPage.n, t);
    return t;
  };
  for (const page of pack.pages) {
    if (removedPages.has(page.n)) continue;
    const firstPage = firstOfHost.get(placeOf(page));
    if (!firstPage || page.n === firstPage.n) continue;
    for (const sec of page.sections) {
      const rel = now.get(sec.key);
      if (!rel) continue;
      const meta = readJson(join(versionDir, `${rel}.json`));
      if (meta.sectionType !== 'nav-menu') continue;
      const t = targetFor(firstPage);
      const k = Math.max(0, ...t.usedK) + 1;
      t.usedK.add(k);
      // In place of a copy that page had and lost (its picture showed no open menu): that copy's place in the bar.
      const standsFor = removedMenuAt.get(`${firstPage.n}|${String(meta.heading ?? '').trim().toLowerCase()}`);
      if (standsFor === undefined) t.order += 0.01;
      const key = `${firstPage.n}-${k}`;
      writeJson(join(versionDir, 'sections', `${key}.json`), {
        ...meta,
        pageType: t.firstMeta.pageType ?? meta.pageType,
        ...(t.firstMeta.customName ? { customName: t.firstMeta.customName } : {}),
        parentPage: `pages/${firstPage.n}`,
        order: standsFor ?? Math.round(t.order * 100) / 100,
      });
      if (!t.firstMeta.customName) {
        const moved = readJson(join(versionDir, 'sections', `${key}.json`));
        delete moved.customName;
        writeJson(join(versionDir, 'sections', `${key}.json`), moved);
      }
      renameSync(join(versionDir, `${rel}.webp`), join(versionDir, 'sections', `${key}.webp`));
      rmSync(join(versionDir, `${rel}.json`), { force: true });
      fixes += 1;
    }
  }
}

// The app's category and tagline go on its record in apps.json.
const appsFile = join(data, 'apps.json');
const appsData = readJson(appsFile);
const record = appsData.apps.find((a) => a.id === app);
if (record) {
  if (record.industry !== info.industry || (record.tagline ?? '') !== info.tagline.trim()) fixes += 1;
  record.industry = info.industry;
  record.industrySource = 'review';
  record.tagline = info.tagline.trim();
  // Its address, from the kept landing page (or the first kept page) when the record has none yet.
  const home = pack.pages.find((p) => !removedPages.has(p.n) && pagesIn[p.n]?.pageType === 'landing') ?? pack.pages.find((p) => !removedPages.has(p.n));
  if (!record.website && home?.url) {
    try {
      record.website = new URL(home.url).origin;
      fixes += 1;
    } catch {
      // Not a full address: left for the admin.
    }
  }
  writeJson(appsFile, appsData);
}

// Pages may have been renamed: each page and its sections move to the folder of its name now.
arrangePageFolders();

const build = spawnSync('npm', ['run', '--silent', 'build:inspirations'], { cwd: join(data, '..', '..'), encoding: 'utf-8' });
if (build.status !== 0) {
  console.log(`review check: 1 problem(s) left\n  - rebuilding the library failed: ${(build.stdout + build.stderr).trim().split('\n').slice(-3).join(' ')}`);
  process.exit(1);
}
rmSync(join(reviewDir, 'reviewing.json'), { force: true });
const reviewedAt = new Date().toISOString();
// What the library should now hold, for Agent Upload's result check: each kept top bar on its page, and each kept
// menu on its bar's first page (where the menus were gathered above).
const expected = { navigations: [], menus: [] };
{
  const placeOf = (p) => `${hostOf(p)}|${barOfPage.get(p.n) ?? 0}`;
  const firstOfPlace = new Map();
  for (const p of pack.pages) if (!removedPages.has(p.n) && !firstOfPlace.has(placeOf(p))) firstOfPlace.set(placeOf(p), p.n);
  for (const page of pack.pages) {
    if (removedPages.has(page.n)) continue;
    for (const sec of page.sections) {
      const c = sectionsIn[sec.key];
      if (!c || c.remove === true) continue;
      if (c.sectionType === 'navigation') expected.navigations.push(page.n);
      if (c.sectionType === 'nav-menu') expected.menus.push({ heading: String(sec.heading ?? '').trim(), page: firstOfPlace.get(placeOf(page)) ?? page.n });
    }
  }
}
writeJson(join(reviewDir, 'reviewed.json'), {
  reviewedAt, fixes, problems: [], kind: 'site', lookedAgain: lookItems.length, expected,
  doubts: doubts.map((d) => ({ about: d.about.trim(), doubt: d.doubt.trim() })),
});
// The mark also goes in the library's own list, as an app review's does: the "Not reviewed" label reads it, and it
// stays when the review's folder is deleted.
const marksFile = join(data, 'reviewed.json');
const marks = existsSync(marksFile) ? readJson(marksFile) : {};
marks[`${app}-site-${version}`] = { reviewedAt, by: 'Claude', fixes };
writeJson(marksFile, marks);
console.log(`Applied: ${fixes} change(s).`);
console.log('review check: no problems left');
