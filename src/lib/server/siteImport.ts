import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import { inspirationsDataDir, reviewFolder } from './reviews';

/**
 * Web (sites) in Agent Upload. A website is not a video: the Motvin Web Recorder saves each site as a folder
 * in the records folder's Sites/ — site.json, pages/<n>.webp (each page whole, top to bottom) and
 * sections/<n>-<k>.webp (the parts cut out of it). Adding one copies those pictures into the library under
 * screens/site/<app>/versions/<day>/ with what each one is, then rebuilds the library. There is nothing to cut
 * from a recording, so no crawler: the review is the Sites one (docs/review-motvin-site.md), which checks each
 * page's and section's name from the pictures in the review pack built here. Web Apps and iOS never come here.
 */

type SitePage = {
  n: number;
  url: string;
  title?: string;
  pageType: string;
  /** Its own name, typed in the recorder when no type fits ("Integrations Hub"). */
  customName?: string;
  file: string;
  /** A page taller than WebP holds: its other parts, top to bottom, after `file` (the top). */
  parts?: string[];
  cssHeight: number;
  /** A section with top null is an overlay (an open navigation menu): it has no place in the page's height. */
  sections: Array<{ k: number; file: string; sectionType: string; top: number | null; height: number | null; heading?: string }>;
  /** The recorder's own check: "menus-missing" when it saw menus in the top bar it could not open. */
  check?: { problems?: Array<{ code?: string }> };
};
type SiteFile = { url: string; pages: SitePage[] };

const SITE_FILE = 'site.json';
/** Motvin's own screen types a page maps onto; the page type itself is kept as well. */
const SCREEN_TYPE_OF: Record<string, string> = { landing: 'landing', pricing: 'pricing', login: 'login', signup: 'signup', product: 'product', 'not-found': 'error' };
const titleCase = (id: string) => id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
// A landing page is the site's home page, so it is called Home; its type stays landing.
const pageName = (type: string) => (type === 'landing' ? 'Home' : type === 'not-found' ? '404 Page' : type === 'blog-post' ? 'Blog Post' : `${titleCase(type)} Page`);
/** A page's own name, one short line, or null. */
const ownName = (value: unknown) => (typeof value === 'string' && value.replace(/\s+/g, ' ').trim().slice(0, 40)) || null;
const sectionName = (type: string) => ({ faq: 'FAQ', cta: 'Call to Action', 'how-it-works': 'How It Works', 'nav-menu': 'Navigation Menu' })[type] ?? titleCase(type);

/** A Web capture: a folder holding site.json. */
export function isSiteCapture(path: string): boolean {
  try {
    return statSync(path).isDirectory() && existsSync(join(path, SITE_FILE));
  } catch {
    return false;
  }
}

function readSite(dir: string): SiteFile {
  const site = JSON.parse(readFileSync(join(dir, SITE_FILE), 'utf-8')) as SiteFile;
  if (!Array.isArray(site.pages) || !site.pages.length) throw new Error('This capture has no pages');
  return site;
}

/** For the records list: its pages, and the size of its pictures on disk. */
export function siteCaptureFacts(dir: string): { pages: number; sizeBytes: number } {
  let sizeBytes = 0;
  for (const sub of ['pages', 'sections']) {
    const folder = join(dir, sub);
    if (!existsSync(folder)) continue;
    for (const f of readdirSync(folder)) sizeBytes += statSync(join(folder, f)).size;
  }
  let pages = 0;
  try {
    pages = readSite(dir).pages.length;
  } catch {
    // Unreadable: listed with no pages, and refused when added.
  }
  return { pages, sizeBytes };
}

const writeJson = (file: string, data: unknown) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);

/**
 * Where each page or section of a library capture is, by key ("1" → "pages/Home/1", "1-3" → "sections/Home/1-3").
 * Both sit in a folder per page, named after the page; an older capture keeps them loose, read the same way.
 * Mirrored in tools/site-review/apply-site-review.mjs.
 */
export function sitePaths(versionDir: string, group: 'pages' | 'sections'): Map<string, string> {
  const root = join(versionDir, group);
  const out = new Map<string, string>();
  if (!existsSync(root)) return out;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.json')) out.set(entry.name.slice(0, -5), `${group}/${entry.name.slice(0, -5)}`);
    else if (entry.isDirectory()) {
      for (const f of readdirSync(join(root, entry.name))) if (f.endsWith('.json')) out.set(f.slice(0, -5), `${group}/${entry.name}/${f.slice(0, -5)}`);
    }
  }
  return out;
}

/** Each page's folder name: its name as the library shows it, safe for a folder, and never two alike. */
function pageFolders(versionDir: string): Map<number, string> {
  const out = new Map<number, string>();
  const used = new Set<string>();
  const pages = [...sitePaths(versionDir, 'pages')].filter(([key]) => /^\d+$/.test(key)).sort((x, y) => Number(x[0]) - Number(y[0]));
  for (const [key, rel] of pages) {
    const n = Number(key);
    const meta = JSON.parse(readFileSync(join(versionDir, `${rel}.json`), 'utf-8')) as { name?: string; customName?: string };
    const base = (meta.customName || meta.name || `Page ${n}`).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '') || `Page ${n}`;
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k += 1) name = `${base} ${k}`;
    used.add(name.toLowerCase());
    out.set(n, name);
  }
  return out;
}

/**
 * Puts every page and section in its page's folder (pages/Home/1.webp, sections/Home/1-1.webp), named after the
 * page as it is now: run after an upload and again after the review, which can rename a page. Folders left empty
 * are removed. The library keeps every id whatever folder a file is in.
 */
export function arrangePageFolders(versionDir: string): void {
  const folders = pageFolders(versionDir);
  for (const group of ['pages', 'sections'] as const) {
    const root = join(versionDir, group);
    if (!existsSync(root)) continue;
    for (const [key, rel] of sitePaths(versionDir, group)) {
      const folder = folders.get(Number(key.split('-')[0]));
      if (!folder || rel === `${group}/${folder}/${key}`) continue;
      mkdirSync(join(root, folder), { recursive: true });
      // Its picture, sidecar and any parts ("7.part2.webp") move together.
      const from = join(versionDir, dirname(rel));
      for (const f of readdirSync(from)) if (f.startsWith(`${key}.`)) renameSync(join(from, f), join(root, folder, f));
    }
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (entry.isDirectory() && readdirSync(join(root, entry.name)).length === 0) rmSync(join(root, entry.name), { recursive: true });
    }
  }
}

/** Copies a capture into the library for an app (already listed by the browser) and rebuilds it. */
export async function importSiteCapture(dir: string, appId: string, version: string): Promise<{ pages: number; sections: number }> {
  const site = readSite(dir);
  const data = inspirationsDataDir();
  // Published like every other capture: the app's provenance entry is approved if it has none yet.
  const sourcesFile = join(data, 'sources.json');
  const sources = existsSync(sourcesFile) ? JSON.parse(readFileSync(sourcesFile, 'utf-8')) : { version: 1, sources: {} };
  if (!sources.sources[appId]) {
    let origin = '';
    try {
      origin = new URL(site.url).origin;
    } catch {
      // No address recorded.
    }
    sources.sources[appId] = {
      sourceUrl: origin, capturedAt: version, capturedBy: 'motvin-web-recorder', permission: '', license: '', licenseUrl: '',
      attribution: '', redistribution: 'allowed', notes: `Captured ${version} with the Motvin Web Recorder.`, status: 'approved',
    };
    writeJson(sourcesFile, sources);
  }

  // That day's capture of the site is replaced whole, never mixed into.
  const versionDir = join(data, 'screens', 'site', appId, 'versions', version);
  rmSync(versionDir, { recursive: true, force: true });
  mkdirSync(join(versionDir, 'pages'), { recursive: true });
  mkdirSync(join(versionDir, 'sections'), { recursive: true });
  let sections = 0;
  for (const [i, page] of site.pages.entries()) {
    const n = i + 1;
    // The page's picture, with long empty stretches shortened; a page taller than WebP holds is written in parts
    // ("7.webp" its top, then "7.part2.webp"…). `place` gives a section's share of the page as written.
    const { parts, place } = await writeLibraryPage(dir, page, join(versionDir, 'pages'), n);
    const custom = ownName(page.customName);
    writeJson(join(versionDir, 'pages', `${n}.json`), {
      name: custom ?? pageName(page.pageType),
      ...(parts.length ? { parts } : {}),
      // A page named by hand keeps that name; its sections carry it as their page's name.
      ...(custom ? { customName: custom } : {}),
      screenType: SCREEN_TYPE_OF[page.pageType] ?? 'other',
      fineType: page.pageType,
      kind: 'page',
      pageType: page.pageType,
      pageUrl: page.url,
      title: page.title ?? '',
      // The recorder saw menus in this page's top bar it could not open: a bar with no menu pieces here is not
      // therefore another bar (the review's top-bar rule).
      ...((page.check?.problems ?? []).some((x) => x.code === 'menus-missing') ? { menusMissed: true } : {}),
      capturedAt: version,
      order: n,
    });
    for (const s of page.sections ?? []) {
      sections += 1;
      const base = `${n}-${s.k}`;
      copyFileSync(join(dir, s.file), join(versionDir, 'sections', `${base}.webp`));
      writeJson(join(versionDir, 'sections', `${base}.json`), {
        name: sectionName(s.sectionType),
        screenType: 'other',
        fineType: s.sectionType,
        kind: 'section',
        sectionType: s.sectionType,
        pageType: page.pageType,
        ...(custom ? { customName: custom } : {}),
        parentPage: `pages/${n}`,
        // Where it sits in its page, as a share of the page's height: the full-page view scrolls to it.
        ...(s.top === null || s.height === null ? { top: null, height: null } : place(s.top, s.height)),
        heading: s.heading ?? '',
        capturedAt: version,
        order: 1000 + n * 100 + s.k,
      });
    }
  }
  arrangePageFolders(versionDir);
  await rebuildLibrary();
  await buildSiteReviewPack(appId, version);
  return { pages: site.pages.length, sections };
}

/** WebP holds at most this many pixels of height: a taller page is written in parts. */
const WEBP_MAX = 16383;
/** An empty stretch taller than this (CSS px) is a scroll scene's room; it is cut down to BLANK_KEEP. */
const BLANK_GAP = 240;
const BLANK_KEEP = 120;

/**
 * Writes a page's picture into the library: its parts joined, any empty stretch of one flat colour taller than
 * BLANK_GAP (a scroll scene's room, which a still picture shows as a blank band) cut down to BLANK_KEEP, half
 * kept at each end, and written again in parts no taller than WebP holds. The same rule the recorder uses on
 * sections, so a page and its sections look alike. `place` turns a section's CSS position into its share of the
 * page as written, so the page view still scrolls to the right spot. The recording itself is never changed.
 */
export async function writeLibraryPage(dir: string, page: SitePage, pagesDir: string, n: number): Promise<{ parts: string[]; place: (top: number, height: number) => { top: number; height: number } }> {
  const files = [page.file, ...(page.parts ?? [])].map((f) => join(dir, f));
  const metas = await Promise.all(files.map((f) => sharp(f, { limitInputPixels: false }).metadata()));
  const width = metas[0].width ?? 0;
  const height = metas.reduce((sum, m) => sum + (m.height ?? 0), 0);
  let y0 = 0;
  const composite = files.map((f, i) => { const c = { input: f, left: 0, top: y0 }; y0 += metas[i].height ?? 0; return c; });
  const { data, info } = await sharp({ create: { width, height, channels: 3, background: '#ffffff' }, limitInputPixels: false })
    .composite(composite).raw().toBuffer({ resolveWithObject: true });
  const scale = page.cssHeight ? height / page.cssHeight : 1;
  const keep = keptRows(data, info.width, info.channels, height, scale);
  const newHeight = keep.reduce((sum, [a, b]) => sum + b - a, 0);
  const rows = newHeight < height ? Buffer.concat(keep.map(([a, b]) => data.subarray(a * info.width * info.channels, b * info.width * info.channels))) : data;
  const parts: string[] = [];
  for (let top = 0, k = 1; top < newHeight; top += WEBP_MAX, k += 1) {
    const name = k === 1 ? `${n}.webp` : `${n}.part${k}.webp`;
    await sharp(rows, { raw: { width: info.width, height: newHeight, channels: info.channels }, limitInputPixels: false })
      .extract({ left: 0, top, width: info.width, height: Math.min(WEBP_MAX, newHeight - top) })
      .webp({ quality: 88 })
      .toFile(join(pagesDir, name));
    if (k > 1) parts.push(name);
  }
  // A page pixel's place once the empty stretches are cut: rows inside a cut land on the cut.
  const at = (px: number) => {
    let out = 0;
    for (const [a, b] of keep) {
      if (px <= a) break;
      out += Math.min(px, b) - a;
    }
    return out;
  };
  const share = (v: number) => Math.round((v / newHeight) * 10000) / 10000;
  const place = (top: number, h: number) => {
    const from = at(top * scale);
    return { top: share(from), height: share(at((top + h) * scale) - from) };
  };
  return { parts, place };
}

/** The row ranges of a page picture to keep: every row, except the middle of a long stretch of one flat colour. */
function keptRows(data: Buffer, width: number, channels: number, height: number, scale: number): Array<[number, number]> {
  const stride = width * channels;
  const gap = Math.round(BLANK_GAP * scale);
  const half = Math.round((BLANK_KEEP * scale) / 2);
  const step = Math.max(1, Math.floor(width / 480));
  const flat = (y: number) => {
    const o = y * stride;
    for (let x = step; x < width; x += step) {
      const p = o + x * channels;
      if (Math.abs(data[p] - data[o]) > 6 || Math.abs(data[p + 1] - data[o + 1]) > 6 || Math.abs(data[p + 2] - data[o + 2]) > 6) return false;
    }
    return true;
  };
  const same = (a: number, b: number) => Math.abs(data[a * stride] - data[b * stride]) <= 6 && Math.abs(data[a * stride + 1] - data[b * stride + 1]) <= 6 && Math.abs(data[a * stride + 2] - data[b * stride + 2]) <= 6;
  const keep: Array<[number, number]> = [];
  for (let y = 0; y < height;) {
    const start = y;
    if (!flat(y)) {
      while (y < height && !flat(y)) y++;
      keep.push([start, y]);
      continue;
    }
    while (y < height && flat(y) && same(y, start)) y++;
    if (y - start > gap) keep.push([start, start + half], [y - half, y]);
    else keep.push([start, y]);
  }
  return keep;
}

/** The backend's own manifest build; the running backend picks the new manifest up by itself. */
export function rebuildLibrary(): Promise<void> {
  const backend = resolve(inspirationsDataDir(), '..', '..');
  return new Promise((done, fail) => {
    const child = spawn('npm', ['run', '--silent', 'build:inspirations'], { cwd: backend, env: process.env });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? done() : fail(new Error(`Rebuilding the library failed: ${out.trim().split('\n').slice(-2).join(' ')}`))));
  });
}

/** The categories an app can have (the backend's PICKABLE_INDUSTRIES). */
const SITE_INDUSTRIES = ['saas', 'fintech', 'healthcare', 'ecommerce', 'education', 'travel', 'productivity', 'ai', 'social', 'finance', 'food', 'entertainment', 'lifestyle'];

type PackSection = { key: string; sectionType: string; heading: string; look: string };
type PackPage = { n: number; url: string; title: string; pageType: string; customName: string | null; menusMissed: boolean; width: number; height: number; look: { top: string; overview: string }; sections: PackSection[] };

/**
 * The Web review's package, in the review folder: site-review.json (every page and section as the library holds
 * it now) and look/ — pictures small enough to look at: each page's top and a whole-page overview, and each
 * section. Built from the library's own files, so it shows exactly what the review is deciding on.
 */
export async function buildSiteReviewPack(appId: string, version: string): Promise<{ pages: number; sections: number }> {
  const versionDir = join(inspirationsDataDir(), 'screens', 'site', appId, 'versions', version);
  const dir = reviewFolder(appId, 'site', version);
  rmSync(join(dir, 'look'), { recursive: true, force: true });
  mkdirSync(join(dir, 'look'), { recursive: true });
  const read = (file: string) => JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>;
  const pages: PackPage[] = [];
  const pagePaths = sitePaths(versionDir, 'pages');
  const where = sitePaths(versionDir, 'sections');
  for (const base of [...pagePaths.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const n = Number(base);
    const meta = read(join(versionDir, `${pagePaths.get(base)}.json`));
    const image = join(versionDir, `${pagePaths.get(base)}.webp`);
    const { width = 0, height = 0 } = await sharp(image).metadata();
    // The first screen and a bit, as a visitor first sees it; then the whole page, small.
    const topHeight = Math.min(height, Math.round(width * 0.9));
    await sharp(image).extract({ left: 0, top: 0, width, height: topHeight }).resize({ width: 1200 }).jpeg({ quality: 80 }).toFile(join(dir, 'look', `page-${n}-top.jpg`));
    // The whole page, small: a page in parts is put back together first.
    const partFiles = (Array.isArray(meta.parts) ? (meta.parts as string[]) : []).map((f) => join(versionDir, dirname(pagePaths.get(base)!), f));
    if (!partFiles.length) await sharp(image).resize({ width: 360 }).jpeg({ quality: 72 }).toFile(join(dir, 'look', `page-${n}-overview.jpg`));
    else {
      const strips = await Promise.all([image, ...partFiles].map((f) => sharp(f, { limitInputPixels: false }).resize({ width: 360 }).png().toBuffer({ resolveWithObject: true })));
      let y = 0;
      const composite = strips.map(({ data, info }) => { const c = { input: data, left: 0, top: y }; y += info.height; return c; });
      await sharp({ create: { width: 360, height: y, channels: 3, background: '#ffffff' } }).composite(composite).jpeg({ quality: 72 }).toFile(join(dir, 'look', `page-${n}-overview.jpg`));
    }
    const sections: PackSection[] = [];
    for (const key of [...where.keys()].filter((k) => k.startsWith(`${n}-`)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
      const smeta = read(join(versionDir, `${where.get(key)}.json`));
      await sharp(join(versionDir, `${where.get(key)}.webp`)).resize({ width: 1000, height: 1400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toFile(join(dir, 'look', `section-${key}.jpg`));
      sections.push({ key, sectionType: String(smeta.sectionType ?? 'content'), heading: String(smeta.heading ?? ''), look: `look/section-${key}.jpg` });
    }
    pages.push({ n, url: String(meta.pageUrl ?? ''), title: String(meta.title ?? ''), pageType: String(meta.pageType ?? 'other'), customName: ownName(meta.customName), menusMissed: meta.menusMissed === true, width, height, look: { top: `look/page-${n}-top.jpg`, overview: `look/page-${n}-overview.jpg` }, sections });
  }
  // The app's own facts, for the review to set from the landing page (a new site comes in as "saas" with no tagline).
  const apps = (JSON.parse(readFileSync(join(inspirationsDataDir(), 'apps.json'), 'utf-8')) as { apps: Array<Record<string, unknown>> }).apps;
  const record = apps.find((a) => a.id === appId) ?? {};
  const appInfo = { name: String(record.name ?? appId), industry: String(record.industry ?? 'saas'), tagline: String(record.tagline ?? ''), website: String(record.website ?? '') };
  writeJson(join(dir, 'site-review.json'), { app: appId, platform: 'site', version, steps: 'motvin-web/docs/review-motvin-site.md', appInfo, industries: SITE_INDUSTRIES, pages });
  // A pack built again starts a new review: the last verdicts (and look-again list) were about pictures that may
  // have changed.
  rmSync(join(dir, 'reviewed.json'), { force: true });
  rmSync(join(dir, 'look-again.json'), { force: true });
  return { pages: pages.length, sections: pages.reduce((n, p) => n + p.sections.length, 0) };
}
