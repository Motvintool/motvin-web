import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { inspirationsDataDir, reviewFolder } from '@/lib/server/reviews';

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
  cssHeight: number;
  /** A section with top null is an overlay (an open navigation menu): it has no place in the page's height. */
  sections: Array<{ k: number; file: string; sectionType: string; top: number | null; height: number | null; heading?: string }>;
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
      for (const ext of ['.webp', '.json']) if (existsSync(join(versionDir, `${rel}${ext}`))) renameSync(join(versionDir, `${rel}${ext}`), join(root, folder, `${key}${ext}`));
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
  site.pages.forEach((page, i) => {
    const n = i + 1;
    copyFileSync(join(dir, page.file), join(versionDir, 'pages', `${n}.webp`));
    const custom = ownName(page.customName);
    writeJson(join(versionDir, 'pages', `${n}.json`), {
      name: custom ?? pageName(page.pageType),
      // A page named by hand keeps that name; its sections carry it as their page's name.
      ...(custom ? { customName: custom } : {}),
      screenType: SCREEN_TYPE_OF[page.pageType] ?? 'other',
      fineType: page.pageType,
      kind: 'page',
      pageType: page.pageType,
      pageUrl: page.url,
      title: page.title ?? '',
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
        top: s.top === null ? null : Math.round((s.top / page.cssHeight) * 10000) / 10000,
        height: s.height === null ? null : Math.round((s.height / page.cssHeight) * 10000) / 10000,
        heading: s.heading ?? '',
        capturedAt: version,
        order: 1000 + n * 100 + s.k,
      });
    }
  });
  arrangePageFolders(versionDir);
  await rebuildLibrary();
  await buildSiteReviewPack(appId, version);
  return { pages: site.pages.length, sections };
}

/** The backend's own manifest build; the running backend picks the new manifest up by itself. */
function rebuildLibrary(): Promise<void> {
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
type PackPage = { n: number; url: string; title: string; pageType: string; customName: string | null; width: number; height: number; look: { top: string; overview: string }; sections: PackSection[] };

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
    await sharp(image).resize({ width: 360 }).jpeg({ quality: 72 }).toFile(join(dir, 'look', `page-${n}-overview.jpg`));
    const sections: PackSection[] = [];
    for (const key of [...where.keys()].filter((k) => k.startsWith(`${n}-`)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
      const smeta = read(join(versionDir, `${where.get(key)}.json`));
      await sharp(join(versionDir, `${where.get(key)}.webp`)).resize({ width: 1000, height: 1400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toFile(join(dir, 'look', `section-${key}.jpg`));
      sections.push({ key, sectionType: String(smeta.sectionType ?? 'content'), heading: String(smeta.heading ?? ''), look: `look/section-${key}.jpg` });
    }
    pages.push({ n, url: String(meta.pageUrl ?? ''), title: String(meta.title ?? ''), pageType: String(meta.pageType ?? 'other'), customName: ownName(meta.customName), width, height, look: { top: `look/page-${n}-top.jpg`, overview: `look/page-${n}-overview.jpg` }, sections });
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
