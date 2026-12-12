#!/usr/bin/env node
// The site inspector's only way to change the library: after the review, Claude looks at a site's upload freely, as a
// person would, and fixes what is wrong with these commands. Each one is checked here and logged with its reason, and
// the site is backed up before the first change, so Agent Upload can undo the lot.
//
//   node motvin-web/tools/site-review/inspect-site.mjs <app> <version> <recording folder> <command> …
//
//   list                          the recording and the library side by side, with every picture's path
//   restore <rec key> <page> why  puts a recording piece the library lacks (a lost menu, a top bar) on library page <page>
//   remove <key> why              takes a library piece out (blank, broken, a true repeat)
//   move <key> <page> why         puts a library piece on another page (a menu on the wrong page)
//   retype <key> <type> why       gives a library piece another section type
//   measure <piece>               a piece's size, how much of it is drawn (blank: ~0%), and the pieces most like it
//   compare <piece> <piece>       how alike two pieces look (a repeat: about 90% and up)
//   page <n> what you saw         what page <n> shows and how it compares with its recording — every page, before done
//   note what                     something found that is not fixed here, for the admin
//   done                          rebuilds the library and ends the inspection (once every page is described)
//
// A <piece> is a library key ("2-3") or a recording key ("rec:2-3"). The site is backed up when the inspection starts,
// so Agent Upload's Undo always has the site as it was.
//
// A reason ("why") is 4 words or more. Refused: a piece that does not exist, a copy of one already on that page, a type
// not in the list, the last top bar of the first page.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const plugin = resolve(here, '..', '..', '..');
const data = process.env.INSPIRATIONS_DATA_DIR ? resolve(process.env.INSPIRATIONS_DATA_DIR) : join(plugin, 'motvin-backend', 'data', 'inspirations');
const types = JSON.parse(readFileSync(join(here, 'site-types.json'), 'utf-8'));
const SECTION = new Map(types.sections.map((t) => [t.id, t.label]));

const [app, version, recording, command, ...args] = process.argv.slice(2);
const fail = (message) => { console.log(`refused: ${message}`); process.exit(1); };
if (!app || !/^\d{4}-\d{2}-\d{2}$/.test(version ?? '') || !recording || !command) {
  console.error('Usage: node motvin-web/tools/site-review/inspect-site.mjs <app> <version> <recording folder> <list|restore|remove|move|retype|note|done> …');
  process.exit(2);
}
const versionDir = join(data, 'screens', 'site', app, 'versions', version);
const inspectDir = join(data, '..', 'inspections', `${app}-site-${version}`);
const logFile = join(inspectDir, 'inspection.json');
const backupDir = join(inspectDir, 'backup');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf-8'));
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
if (!existsSync(versionDir)) fail(`${app} site ${version} is not in the library`);
const site = existsSync(join(recording, 'site.json')) ? readJson(join(recording, 'site.json')) : null;
if (!site) fail(`no site.json in ${recording}`);

mkdirSync(inspectDir, { recursive: true });
const log = existsSync(logFile) ? readJson(logFile) : { app, version, recording, startedAt: new Date().toISOString(), fixes: [], notes: [], pages: {}, backup: null, done: false };
log.pages ??= {};
const save = () => writeJson(logFile, log);
const reason = (why) => {
  const text = String(why ?? '').trim();
  if (text.split(/\s+/).length < 4) fail('give the reason in 4 words or more');
  return text;
};

// The library's pieces: key ("2-3"), where its files are, and its facts.
function libraryPieces() {
  const out = new Map();
  const root = join(versionDir, 'sections');
  if (!existsSync(root)) return out;
  const visit = (dir, folder) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) visit(join(dir, entry.name), entry.name);
      else if (entry.name.endsWith('.json')) {
        const key = entry.name.slice(0, -5);
        out.set(key, { key, folder, json: join(dir, entry.name), webp: join(dir, `${key}.webp`), meta: readJson(join(dir, entry.name)) });
      }
    }
  };
  visit(root, '');
  return out;
}
// The library's pages: number → its folder name (where its sections sit) and facts.
function libraryPages() {
  const out = new Map();
  const root = join(versionDir, 'pages');
  const visit = (dir, folder) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) visit(join(dir, entry.name), entry.name);
      else if (/^\d+\.json$/.test(entry.name)) out.set(Number(entry.name.slice(0, -5)), { folder, meta: readJson(join(dir, entry.name)) });
    }
  };
  if (existsSync(root)) visit(root, '');
  return out;
}
const pageOf = (meta) => Number(String(meta.parentPage ?? '').match(/(\d+)$/)?.[1] ?? NaN);
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const recordingPiece = (key) => {
  const [n, k] = String(key).split('-').map(Number);
  const page = site.pages[n - 1];
  const s = page?.sections?.find((x) => x.k === k);
  return s ? { n, k, page, s } : null;
};
// A site's top bar, its menus and its footer are kept once: on the first page of each top bar. Pages share a top bar
// when their recorded menus are mostly the same (as the review groups them) — Uxcel's Blog and Teams have their own.
const SHARED = new Set(['navigation', 'nav-menu', 'footer']);
const menusOfPage = (n) => new Set((site.pages[n - 1]?.sections ?? []).filter((x) => x.sectionType === 'nav-menu').map((x) => String(x.heading ?? '').toLowerCase().replace(/\bmenu\b/g, '').trim()).filter(Boolean));
// A page whose top bar has no menus, where the other's has some, has its own bar (Stripe's Careers: plain links; its
// Contact Sales: only a Sign up button) — unless it has no top bar piece or the recorder noted menus it could not open.
const ownWithoutMenus = (n) => {
  const page = site.pages[n - 1];
  return Boolean(page?.sections?.some((x) => x.sectionType === 'navigation')) && !(page?.check?.problems ?? []).some((x) => x.code === 'menus-missing');
};
const sameBar = (a, b) => {
  const x = menusOfPage(a); const y = menusOfPage(b);
  if (!x.size && !y.size) return true;
  if (!x.size) return !ownWithoutMenus(a);
  if (!y.size) return !ownWithoutMenus(b);
  return [...x].filter((m) => y.has(m)).length / new Set([...x, ...y]).size >= 0.5;
};
// Two top bars or footers under this share (alike, below) are different ones; a true repeat scores about 90% and up.
const DIFFERENT_BELOW = 60;
// The copy of a shared piece the library already keeps for page n's top bar (or, a footer, anywhere), else null.
function keptCopies(type, heading, n) {
  if (!SHARED.has(type)) return [];
  return [...libraryPieces().values()].filter((p) => p.meta.sectionType === type && same(p.meta.heading, heading) && (type === 'footer' || sameBar(pageOf(p.meta), n)));
}
const keptCopy = (type, heading, n) => keptCopies(type, heading, n)[0] ?? null;

// The site as it was before the first change: Agent Upload's Undo puts it back.
function backUp() {
  if (log.backup) return;
  rmSync(backupDir, { recursive: true, force: true });
  cpSync(versionDir, backupDir, { recursive: true });
  log.backup = backupDir;
  save();
}
// The next free piece number on a page, and the folder its sections go in.
function placeOn(n) {
  const pages = libraryPages();
  if (!pages.has(n)) fail(`there is no page ${n} in the library`);
  const used = [...libraryPieces().keys()].filter((key) => key.startsWith(`${n}-`)).map((key) => Number(key.split('-')[1]));
  const folder = pages.get(n).folder;
  const dir = folder ? join(versionDir, 'sections', folder) : join(versionDir, 'sections');
  mkdirSync(dir, { recursive: true });
  return { key: `${n}-${Math.max(0, ...used, 0) + 1}`, dir, page: pages.get(n) };
}
// A recording piece's place on library page n, as the library stores it: top and height as shares of the page's
// height. Null when it goes on another page or has no place (a menu).
function placeOnPage(from, n) {
  const H = Number(from.page.cssHeight) || (Number(from.page.height) / (Number(from.page.scale) || 2));
  if (from.n !== n || !H || !Number.isFinite(from.s.top) || !Number.isFinite(from.s.height)) return { top: null, height: null };
  const share = (v) => Math.round((v / H) * 10000) / 10000;
  return { top: share(from.s.top), height: share(from.s.height) };
}
// After the page's own menus (a menu goes with the bar's menus), else in its own place.
function orderOn(n, type, wanted) {
  if (type !== 'nav-menu') return wanted;
  const menus = [...libraryPieces().values()].filter((p) => pageOf(p.meta) === n && p.meta.sectionType === 'nav-menu').map((p) => Number(p.meta.order) || 0);
  return menus.length ? Math.max(...menus) + 0.01 : 1000 + n * 100 + 1.5;
}

// The site as it was when the inspection started, before anything could change it.
backUp();

// A piece's picture: a library key ("2-3") or a recording key ("rec:2-3").
function pictureOf(ref) {
  if (String(ref).startsWith('rec:')) {
    const from = recordingPiece(String(ref).slice(4));
    if (!from) fail(`the recording has no piece ${String(ref).slice(4)}`);
    return { file: join(recording, from.s.file), label: `recording ${String(ref).slice(4)} (${from.s.sectionType}${from.s.heading ? ` "${from.s.heading}"` : ''})` };
  }
  const piece = libraryPieces().get(String(ref));
  if (!piece) fail(`the library has no piece ${ref} (see list)`);
  return { file: piece.webp, label: `library ${ref} (${piece.meta.sectionType}${piece.meta.heading ? ` "${piece.meta.heading}"` : ''}, page ${pageOf(piece.meta)})` };
}
// How much of a picture is drawn: pixels standing out from its background. Blank: under 0.02%; a plain footer 0.3%.
async function drawnShare(file) {
  const { data } = await sharp(file).resize({ width: 960 }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const count = new Uint32Array(256);
  for (const v of data) count[v] += 1;
  let bg = 0;
  for (let v = 1; v < 256; v++) if (count[v] > count[bg]) bg = v;
  let ink = 0;
  for (const v of data) if (Math.abs(v - bg) > 40) ink += 1;
  return data.length ? ink / data.length : 0;
}
// How alike two pictures look, 0–100%, by what is drawn on them (text, logos, buttons), not their background: two top
// bars with the same logo but other links are only partly alike. A drawn pixel of one counts as matched when the
// other has one at the same place or next to it; scored over the shorter picture's height.
// fromBottom: the two lined up by their bottom edges (a footer with a legal strip above it on one page only).
/** A picture's main colour (its background): the commonest colour, as [r, g, b]. */
async function mainColour(file) {
  const { data, info } = await sharp(file).resize({ width: 80 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const count = new Map(); let best = null; let n = 0;
  for (let i = 0; i < info.width * info.height * 3; i += 3) {
    const k = `${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`; const c = (count.get(k) || 0) + 1; count.set(k, c);
    if (c > n) { n = c; best = [data[i], data[i + 1], data[i + 2]]; }
  }
  return best;
}

async function alike(a, b, fromBottom = false) {
  const W = 480;
  const mask = async (file) => {
    const { data, info } = await sharp(file).resize({ width: W }).greyscale().raw().toBuffer({ resolveWithObject: true });
    const count = new Uint32Array(256);
    for (const v of data) count[v] += 1;
    let bg = 0;
    for (let v = 1; v < 256; v++) if (count[v] > count[bg]) bg = v;
    const m = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i += 1) m[i] = Math.abs(data[i] - bg) > 40 ? 1 : 0;
    return { m, h: info.height };
  };
  const [x, y] = await Promise.all([mask(a), mask(b)]);
  const h = Math.min(x.h, y.h);
  const ox = fromBottom ? (x.h - h) * W : 0; const oy = fromBottom ? (y.h - h) * W : 0;
  const near = (m, o, i) => {
    const r = Math.floor(i / W); const c = i % W;
    for (let dr = -1; dr <= 1; dr += 1) for (let dc = -1; dc <= 1; dc += 1) {
      const rr = r + dr; const cc = c + dc;
      if (rr >= 0 && rr < h && cc >= 0 && cc < W && m[o + rr * W + cc]) return true;
    }
    return false;
  };
  let inkX = 0; let inkY = 0; let matched = 0;
  for (let i = 0; i < h * W; i += 1) {
    if (x.m[ox + i]) { inkX += 1; if (near(y.m, oy, i)) matched += 1; }
    if (y.m[oy + i]) { inkY += 1; if (near(x.m, ox, i)) matched += 1; }
  }
  if (!inkX && !inkY) return 100;
  const heightShare = h / Math.max(x.h, y.h);
  return Math.round((matched / (inkX + inkY)) * 100 * heightShare);
}

if (command === 'measure') {
  const [ref] = args;
  const pic = pictureOf(ref);
  const { width, height } = await sharp(pic.file).metadata();
  const drawn = await drawnShare(pic.file);
  console.log(`${pic.label}: ${width} × ${height} px, ${(drawn * 100).toFixed(2)}% drawn${drawn < 0.0002 ? ' — BLANK (nothing drawn on it)' : ''}`);
  const others = [];
  for (const p of libraryPieces().values()) if (p.webp !== pic.file && existsSync(p.webp)) others.push({ key: p.key, type: p.meta.sectionType, score: await alike(pic.file, p.webp) });
  others.sort((m, n) => n.score - m.score);
  console.log(`most like it in the library: ${others.slice(0, 3).map((o) => `${o.key} ${o.type} ${o.score}%`).join(', ') || 'none'}`);
  process.exit(0);
}

if (command === 'compare') {
  const [a, b] = args;
  const x = pictureOf(a); const y = pictureOf(b);
  // Lined up by the top and by the bottom: the better of the two (a footer with a legal strip above it on one page).
  const score = Math.max(await alike(x.file, y.file), await alike(x.file, y.file, true));
  console.log(`${x.label} and ${y.label}: ${score}% alike${score >= 90 ? ' — look the same' : score >= 70 ? ' — similar' : ' — different'}`);
  // Two top bars can look alike yet be different bars (other links between the same logo and button): their menus tell.
  const pageOfRef = (ref) => (String(ref).startsWith('rec:') ? Number(String(ref).slice(4).split('-')[0]) : pageOf(libraryPieces().get(String(ref))?.meta ?? {}));
  if (/navigation|nav-menu/.test(x.label + y.label)) {
    const [pa, pb] = [pageOfRef(a), pageOfRef(b)];
    const names = (n) => [...menusOfPage(n)].join(', ') || 'none recorded';
    console.log(`their pages' recorded menus — page ${pa}: ${names(pa)}; page ${pb}: ${names(pb)} → ${sameBar(pa, pb) ? 'the same top bar' : 'different top bars'}`);
  }
  process.exit(0);
}

if (command === 'page') {
  const [n, ...saw] = args;
  if (!libraryPages().has(Number(n))) fail(`there is no page ${n} in the library`);
  const text = String(saw.join(' ')).trim();
  if (text.split(/\s+/).length < 8) fail('say what the page shows and how it compares with its recording, in 8 words or more');
  log.pages[String(n)] = text;
  save();
  console.log(`page ${n} described`);
  process.exit(0);
}

if (command === 'list') {
  const lib = libraryPieces();
  const pages = libraryPages();
  console.log(`LIBRARY ${app} site ${version}: ${pages.size} pages, ${lib.size} pieces (pictures in ${versionDir})`);
  for (const [n, p] of [...pages].sort((a, b) => a[0] - b[0])) {
    console.log(`\npage ${n} "${p.meta.customName || p.meta.name}" (${p.meta.pageUrl ?? ''})`);
    for (const piece of [...lib.values()].filter((x) => pageOf(x.meta) === n).sort((a, b) => (a.meta.order ?? 0) - (b.meta.order ?? 0))) {
      console.log(`  ${piece.key}  ${piece.meta.sectionType}${piece.meta.heading ? ` "${piece.meta.heading}"` : ''}  ${piece.webp}`);
    }
  }
  console.log(`\nRECORDING ${site.url} (pictures in ${recording})`);
  for (const [i, page] of site.pages.entries()) {
    console.log(`\npage ${i + 1} "${page.customName || page.pageType}" (${page.url})  whole page: ${join(recording, page.file)}`);
    for (const s of page.sections ?? []) {
      const kept = lib.has(`${i + 1}-${s.k}`) ? null : keptCopy(s.sectionType, s.heading, i + 1);
      let inLib = lib.has(`${i + 1}-${s.k}`) ? '' : kept ? `   (kept once, as ${kept.key} on page ${pageOf(kept.meta)} — a site's shared top bar, menus and footer are kept once per top bar)` : '   <- not in the library under this key';
      // A footer of a clearly other size than the one kept for it may be its page's own (Cosmos's Sequence: one line
      // of links, Home's a big sign-up block) — or the kept one holds more than the footer (Luma's Home: a
      // call-to-action above it). The code can't tell; the inspector looks.
      // A top bar much taller than the one kept for it may hold a row of its own (Swap's Blog: blog categories under
      // the bar; MasterClass's Articles) — or only a slice of the page under it.
      if (kept && s.sectionType === 'navigation' && existsSync(kept.webp)) {
        const shape = async (f) => { try { const { width = 1, height = 1 } = await sharp(f).metadata(); return height / width; } catch { return null; } };
        const [a, b] = [await shape(join(recording, s.file)), await shape(kept.webp)];
        if (a && b && a > b * 1.4) inLib += `\n      LOOK: this top bar is much taller than ${kept.key} — open both: a row of links of its own under the bar (categories, a page menu) makes it this page's own (restore it); only a slice of the page under the bar makes it a repeat`;
      }
      if (kept && s.sectionType === 'footer' && existsSync(kept.webp)) {
        const shape = async (f) => { try { const { width = 1, height = 1 } = await sharp(f).metadata(); return height / width; } catch { return null; } };
        const [a, b] = [await shape(join(recording, s.file)), await shape(kept.webp)];
        if (a && b && Math.min(a, b) / Math.max(a, b) < 0.6) inLib += `\n      LOOK: this footer is much ${a < b ? 'smaller' : 'bigger'} than ${kept.key} — open both: other links or another layout make it this page's own (restore it); a strip of the same footer, or ${kept.key} holding a section above its footer, make it a repeat`;
      }
      console.log(`  ${i + 1}-${s.k}  ${s.sectionType}${s.heading ? ` "${s.heading}"` : ''}  ${join(recording, s.file)}${inLib}`);
    }
  }
  if (log.fixes.length || log.notes.length) console.log(`\nDONE SO FAR: ${log.fixes.length} fix(es), ${log.notes.length} note(s)`);
  process.exit(0);
}

if (command === 'restore') {
  const [recKey, onPage, ...why] = args;
  const from = recordingPiece(recKey);
  if (!from) fail(`the recording has no piece ${recKey} (see list)`);
  const n = Number(onPage);
  let kept = keptCopy(from.s.sectionType, from.s.heading, from.n);
  // A top bar or footer that looks different from every kept one is this part of the site's own (Klarna's Careers
  // footer: 54% alike at best) — not a repeat, even when the menu names say "same bar". Menus stay kept once.
  // A top bar whose page has the same menus as the kept one's is that bar, whatever its picture (Stripe's About bar over
  // another page top): only a bar without menus to go by, or a footer, is told apart by its picture.
  // …unless this bar's piece is much taller than the kept one: it holds a row of its own under the bar (Swap's Blog:
  // blog categories and a search box under the main bar), which a copy of the bar would lose.
  const tall = async () => { try { const [a, b] = await Promise.all([sharp(join(recording, from.s.file)).metadata(), sharp(kept.webp).metadata()]); return a.height / a.width > (b.height / b.width) * 1.4; } catch { return false; } };
  const tallBar = from.s.sectionType === 'navigation' && kept && (await tall());
  if (tallBar) kept = null;
  const byMenus = from.s.sectionType === 'navigation' && kept && menusOfPage(from.n).size > 0 && menusOfPage(pageOf(kept.meta)).size > 0;
  if (kept && from.s.sectionType !== 'nav-menu' && !byMenus) {
    const file = join(recording, from.s.file);
    kept = null;
    // A picture that can't be read can't be told apart: it counts as a repeat.
    const score = async (b) => { try { return Math.max(await alike(file, b), await alike(file, b, true)); } catch { return 100; } };
    // A footer in another colour (the same links, white on one part of the site, dark on another) is its own too.
    const otherColour = async (b) => { try { const [x, y] = await Promise.all([mainColour(file), mainColour(b)]); return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) > 60; } catch { return false; } };
    for (const p of keptCopies(from.s.sectionType, from.s.heading, from.n)) {
      if (!existsSync(p.webp)) { kept = p; break; }
      if ((await score(p.webp)) >= DIFFERENT_BELOW && !(from.s.sectionType === 'footer' && (await otherColour(p.webp)))) { kept = p; break; }
    }
  }
  if (kept) fail(`${recKey} is the same ${from.s.sectionType}${from.s.heading ? ` "${from.s.heading}"` : ''} the library keeps as ${kept.key} on page ${pageOf(kept.meta)} — a site's top bar, menus and footer are kept once per top bar, so another copy would be a repeat`);
  const lib = [...libraryPieces().values()];
  // A copy: the same top bar, menu or footer, or a piece with the same heading, on that page. Two logo strips or two
  // feature blocks without headings are not copies of each other.
  const isCopy = (p) => pageOf(p.meta) === n && p.meta.sectionType === from.s.sectionType && same(p.meta.heading, from.s.heading) && (SHARED.has(from.s.sectionType) || String(from.s.heading ?? '').trim() !== '');
  if (lib.some(isCopy)) {
    fail(`page ${n} already has a ${from.s.sectionType}${from.s.heading ? ` "${from.s.heading}"` : ''} — that would be a copy`);
  }
  const text = reason(why.join(' '));
  backUp();
  const place = placeOn(n);
  cpSync(join(recording, from.s.file), join(place.dir, `${place.key}.webp`));
  writeJson(join(place.dir, `${place.key}.json`), {
    name: SECTION.get(from.s.sectionType) ?? from.s.sectionType,
    screenType: 'other',
    fineType: from.s.sectionType,
    kind: 'section',
    sectionType: from.s.sectionType,
    pageType: place.page.meta.pageType,
    ...(place.page.meta.customName ? { customName: place.page.meta.customName } : {}),
    parentPage: `pages/${n}`,
    // Where it sits on its page (a share of the page's height), so clicking it in Full Page scrolls there — known
    // only on its own page; a menu has none.
    ...placeOnPage(from, n),
    heading: from.s.heading ?? '',
    capturedAt: version,
    order: orderOn(n, from.s.sectionType, 1000 + n * 100 + from.k),
    reviewNote: `Put back by the inspector: ${text}`,
  });
  log.fixes.push({ do: 'restore', from: recKey, key: place.key, page: n, what: `${SECTION.get(from.s.sectionType) ?? from.s.sectionType}${from.s.heading ? ` "${from.s.heading}"` : ''}`, why: text, at: new Date().toISOString() });
  save();
  console.log(`restored ${recKey} as ${place.key} on page ${n}`);
  process.exit(0);
}

if (command === 'remove') {
  const [key, ...why] = args;
  const lib = libraryPieces();
  const piece = lib.get(key);
  if (!piece) fail(`the library has no piece ${key} (see list)`);
  const n = pageOf(piece.meta);
  const firstPage = Math.min(...libraryPages().keys());
  if (piece.meta.sectionType === 'navigation' && n === firstPage && ![...lib.values()].some((p) => p !== piece && p.meta.sectionType === 'navigation' && pageOf(p.meta) === n)) {
    const text = String(why.join(' '));
    if (!/blank|empty|broken|nothing/i.test(text)) fail('that is the site\'s main top bar — remove it only if its picture is blank or broken, and say so');
  }
  // A footer in another colour than every other footer kept (Antimetal's Blog: the same links on a light page, Home's
  // dark) is its page's own: it stays, unless its picture is blank or broken.
  if (piece.meta.sectionType === 'footer' && !/blank|empty|broken|nothing/i.test(why.join(' '))) {
    const others = [...lib.values()].filter((p) => p !== piece && p.meta.sectionType === 'footer' && existsSync(p.webp));
    const colourOf = async (f) => { try { return await mainColour(f); } catch { return null; } };
    const mine = await colourOf(piece.webp);
    let sameColour = !mine || !others.length;
    for (const o of others) { const c = await colourOf(o.webp); if (!c || Math.abs(c[0] - mine[0]) + Math.abs(c[1] - mine[1]) + Math.abs(c[2] - mine[2]) <= 60) { sameColour = true; break; } }
    if (!sameColour) fail(`${key} is a footer in another colour than every other footer kept — that makes it its page's own, so it stays (remove it only if its picture is blank or broken, and say so)`);
  }
  const text = reason(why.join(' '));
  backUp();
  rmSync(piece.json, { force: true });
  rmSync(piece.webp, { force: true });
  log.fixes.push({ do: 'remove', key, page: n, what: `${SECTION.get(piece.meta.sectionType) ?? piece.meta.sectionType}${piece.meta.heading ? ` "${piece.meta.heading}"` : ''}`, why: text, at: new Date().toISOString() });
  save();
  console.log(`removed ${key}`);
  process.exit(0);
}

if (command === 'move') {
  const [key, onPage, ...why] = args;
  const piece = libraryPieces().get(key);
  if (!piece) fail(`the library has no piece ${key} (see list)`);
  const n = Number(onPage);
  if (pageOf(piece.meta) === n) fail(`${key} is already on page ${n}`);
  if ([...libraryPieces().values()].some((p) => p !== piece && pageOf(p.meta) === n && p.meta.sectionType === piece.meta.sectionType && same(p.meta.heading, piece.meta.heading) && (SHARED.has(piece.meta.sectionType) || String(piece.meta.heading ?? '').trim() !== ''))) {
    fail(`page ${n} already has that ${piece.meta.sectionType} — that would be a copy`);
  }
  const text = reason(why.join(' '));
  backUp();
  const place = placeOn(n);
  const meta = { ...piece.meta, parentPage: `pages/${n}`, pageType: place.page.meta.pageType, top: null, height: null, order: orderOn(n, piece.meta.sectionType, 1000 + n * 100 + 50) };
  if (place.page.meta.customName) meta.customName = place.page.meta.customName; else delete meta.customName;
  writeJson(join(place.dir, `${place.key}.json`), meta);
  renameSync(piece.webp, join(place.dir, `${place.key}.webp`));
  rmSync(piece.json, { force: true });
  log.fixes.push({ do: 'move', key, to: place.key, page: n, what: `${SECTION.get(piece.meta.sectionType) ?? piece.meta.sectionType}${piece.meta.heading ? ` "${piece.meta.heading}"` : ''}`, why: text, at: new Date().toISOString() });
  save();
  console.log(`moved ${key} to page ${n} as ${place.key}`);
  process.exit(0);
}

if (command === 'retype') {
  const [key, type, ...why] = args;
  const piece = libraryPieces().get(key);
  if (!piece) fail(`the library has no piece ${key} (see list)`);
  if (!SECTION.has(type)) fail(`"${type}" is not a section type: ${[...SECTION.keys()].join(', ')}`);
  if (piece.meta.sectionType === type) fail(`${key} is already ${type}`);
  const text = reason(why.join(' '));
  backUp();
  const was = piece.meta.sectionType;
  writeJson(piece.json, { ...piece.meta, sectionType: type, fineType: type, name: SECTION.get(type) });
  log.fixes.push({ do: 'retype', key, page: pageOf(piece.meta), what: `${SECTION.get(was) ?? was} → ${SECTION.get(type)}`, why: text, at: new Date().toISOString() });
  save();
  console.log(`${key} is now ${type}`);
  process.exit(0);
}

if (command === 'note') {
  const text = String(args.join(' ')).trim();
  if (text.split(/\s+/).length < 6) fail('say what you found in 6 words or more');
  log.notes.push({ note: text, at: new Date().toISOString() });
  save();
  console.log('noted');
  process.exit(0);
}

if (command === 'done') {
  // Every page looked at, as a person checking the site would — never "done" with pages skipped.
  const missing = [...libraryPages().keys()].filter((n) => !log.pages[String(n)]).sort((a, b) => a - b);
  if (missing.length) fail(`describe every page first (page <n> what you saw): ${missing.map((n) => `page ${n}`).join(', ')} not yet`);
  // MOTVIN_INSPECT_NO_BUILD: a test on a copy of the library, which has no library index to rebuild.
  if (log.fixes.length && !process.env.MOTVIN_INSPECT_NO_BUILD) {
    const build = spawnSync('npm', ['run', '--silent', 'build:inspirations'], { cwd: join(data, '..', '..'), encoding: 'utf-8' });
    if (build.status !== 0) {
      console.log(`rebuilding the library failed: ${(build.stdout + build.stderr).trim().split('\n').slice(-3).join(' ')}`);
      process.exit(1);
    }
  }
  log.done = true;
  log.finishedAt = new Date().toISOString();
  save();
  console.log(`inspection done: ${log.fixes.length} fix(es), ${log.notes.length} note(s)`);
  process.exit(0);
}

fail(`unknown command "${command}" — list, restore, remove, move, retype, note or done`);
