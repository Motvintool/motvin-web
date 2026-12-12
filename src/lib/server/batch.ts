import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { activeJob, dismissJob, getJob, killTree, resumeJob, startJob, stopJob } from '@/lib/server/ingestJobs';
import { clearReviewFolder, inspirationsDataDir, reviewFolder, reviewState } from '@/lib/server/reviews';
import { tagUntaggedFlows } from '@/lib/server/flowKinds';
import { fillScreenGaps } from '@/lib/server/screenGaps';
import { readSiteText } from '@/lib/server/siteText';
import { checkSiteResult } from '@/lib/server/siteResultCheck';
import { clearInspection, readInspection, undoInspection, type InspectionFix } from '@/lib/server/siteInspection';
import { buildSiteReviewPack, importSiteCapture, isSiteCapture } from '@/lib/server/siteImport';

/**
 * Adding many apps at once, with nobody watching.
 *
 * A batch is a queue of recordings and the admin's settings for all of them.
 * The server works through it on its own: each recording is uploaded the way
 * the Motvin agent uploads one, cleaned up, reviewed by the Claude Code
 * command-line tool following motvin-web/docs/review-motvin.md, checked, and cleaned up —
 * one upload at a time, with the next upload running while the last one is
 * reviewed. The queue is kept on disk, so it carries on after a restart.
 *
 * What needs the admin's sign-in (making an app, its logo, removing an app
 * being replaced) is done by the browser when the batch is created; this only
 * runs the crawler and the review, which need none.
 */

export type BatchSettings = {
  /** What to do at the upload's pause: clean up as the crawler would, or wait for the admin's choice. */
  cleanup: 'automatic' | 'manual';
  /** Review each upload by itself (Claude Code) or leave the "Ask agent to review" button. */
  review: 'auto' | 'manual';
  /** Once a review is clean: remove its working files, or keep them for the admin to look at. */
  afterReview: 'cleanup' | 'keep';
  platform: 'ios' | 'webapp' | 'site';
  /** The version every upload goes into (YYYY-MM-DD); null for each upload's own day. */
  version: string | null;
  /** A system notification for each app and the summary, the summary only, or none. */
  notify: 'each' | 'summary' | 'off';
  /** Which AI tool runs the auto reviews: Claude Code (the default) or Google's Gemini CLI. */
  reviewer?: 'claude' | 'gemini';
  /** The Claude model for the whole review — the lead, its agents and the second check. */
  reviewModel?: 'opus' | 'sonnet';
  /** How many apps go through their whole process (upload to final check) side by side, each on its own. */
  appsAtOnce?: 1 | 2 | 3 | 4;
  /** Older batches: reviews side by side, uploads one at a time. */
  reviewsAtOnce?: 1 | 2 | 3;
};

export type BatchStage =
  | 'queued'
  | 'uploading'
  | 'choose' // waiting for the admin's clean-up choice in the Motvin agent
  | 'review-queued'
  | 'reviewing'
  | 'checking' // a site's result checked against what its review kept (siteResultCheck)
  | 'inspecting' // Claude looks the site over freely, as a person would, and fixes what is wrong (inspect-site.mjs)
  | 'review-ready' // manual review: the "Ask agent to review" button
  | 'done'
  | 'skipped'
  | 'needs-you';

export type BatchItem = {
  id: string;
  title: string;
  /** The recording on this machine: in the records folder, or uploaded into the batch's own folder. */
  video: string;
  /** Uploaded for this batch, so it is deleted once the app is in. */
  ownsVideo: boolean;
  /** The app the upload adds to — made by the browser for a new one — or null to have the screens name it. */
  appId: string | null;
  detectIndustry: boolean;
  /** "Replace it" for an app on other platforms too: this platform's screens go before the upload, the rest stay. */
  replacePlatform?: boolean;
  stage: BatchStage;
  note: string | null;
  jobId: string | null;
  version: string | null;
  uploadTries: number;
  reviewTries: number;
  /** Not before this time — waiting for disk space or for AI usage to come back. */
  waitUntil: string | null;
  startedAt: string | null;
  uploadedAt: string | null;
  reviewStartedAt: string | null;
  finishedAt: string | null;
  /** A site's `screens` are its whole pages, with its `sections` beside them; it has no flows. */
  result: { appName: string; screens: number; flows: number; problems: number; sections?: number } | null;
  /** AI usage of this app's reviews (all tries added up), from Claude Code's own figures. */
  usage?: { tokens: number; outputTokens: number; cachedTokens: number; turns: number; costUsd: number; reviews: number };
  /** The model its last review ran on. */
  model?: string;
  /** Time spent working on this app — uploading or reviewing — leaving out waits for its turn, for AI usage or for the admin. */
  workMs?: number;
  /** When workMs was last brought up to date while the app was working. */
  countedAt?: number | null;
  /** An app already in the library, reviewed again (the AI review button): no upload, straight to the review. */
  again?: boolean;
  /** A site's result checks so far: one that finds problems sends it back to the review once, then to the admin. */
  resultTries?: number;
  /** Set once a site's result has been checked and found right (or left for the admin). */
  resultChecked?: boolean;
  /** What the result check found wrong, for the review that fixes it and for the admin. */
  resultProblems?: string[];
  /** Where Claude thought a rule did not fit this site: shown in Agent Upload, never acted on by itself. */
  doubts?: { about: string; doubt: string }[];
  /** The site inspector's work: what it fixed (each with its reason) and noted. Undo puts the site back. */
  inspection?: { fixes: InspectionFix[]; notes: string[]; undone?: boolean; skipped?: string };
  /** Set once the inspector has looked at the site (or was left out). */
  inspected?: boolean;
};

export type Batch = {
  id: string;
  createdAt: string;
  createdBy: string;
  settings: BatchSettings;
  items: BatchItem[];
  state: 'running' | 'paused' | 'done';
  finishedAt: string | null;
  /** Taken off the board by the admin once finished (kept on disk). */
  cleared?: boolean;
};

/** Tries per upload and per review before it is left for the admin. */
const TRIES = 2;
/** Space a review needs on the way (early frames, strips, sheets). */
const MIN_FREE_BYTES = 15 * 1024 ** 3;
/** A review that writes nothing for this long is taken as stuck. */
const STUCK_MS = 30 * 60_000;
/** The longest a review may run at all. */
const MAX_REVIEW_MS = 3 * 60 * 60_000;
/** Out of AI usage: try again after this long. */
const USAGE_WAIT_MS = 30 * 60_000;
const KEEP_BATCHES = 10;
/** The model auto reviews run on (MOTVIN_REVIEW_MODEL to change it). */
const REVIEW_MODEL = process.env.MOTVIN_REVIEW_MODEL || 'claude-opus-5-5';
/** The lighter Claude model, chosen per batch ("Review model: Sonnet 5.5"). */
const SONNET_MODEL = process.env.MOTVIN_SONNET_MODEL || 'claude-sonnet-5-5';
/** The Gemini model auto reviews run on with the Gemini CLI (MOTVIN_GEMINI_MODEL to change it). */
const GEMINI_MODEL = process.env.MOTVIN_GEMINI_MODEL || 'gemini-3.1-pro';

const batchesDir = () => join(inspirationsDataDir(), '..', 'batches');
export const batchFilesDir = () => join(batchesDir(), 'files');
const storeFile = () => join(batchesDir(), 'batches.json');
/** The plugin folder, holding motvin-web and motvin-backend — the review runs from there. */
const pluginRoot = () => resolve(process.cwd(), '..');
/** The review steps, kept in git in this repo's docs folder. */
const reviewSteps = () => join(process.cwd(), 'docs', 'review-motvin.md');
/** Websites (Web) have their own steps: pages and sections to name, no flows or frames. */
const siteReviewSteps = () => join(process.cwd(), 'docs', 'review-motvin-site.md');
/** A Web upload from the Motvin Web Recorder: its review package is site-review.json. */
const isSiteReview = (appId: string, platform: string, version: string) => platform === 'site' && existsSync(join(reviewFolder(appId, platform, version), 'site-review.json'));
/** Recordings and logos the admin keeps on this machine. */
const settingsFile = () => join(batchesDir(), 'settings.json');

/** Recordings and logos the admin keeps on this machine: the folder they chose, else ../../records. */
export function recordsDir(): string {
  try {
    const chosen = (JSON.parse(readFileSync(settingsFile(), 'utf-8')) as { recordsDir?: string }).recordsDir;
    if (chosen && existsSync(chosen)) return resolve(chosen);
  } catch {
    // Not chosen yet.
  }
  return process.env.MOTVIN_RECORDS_DIR ? resolve(process.env.MOTVIN_RECORDS_DIR) : resolve(process.cwd(), '..', '..', 'records');
}

/** Remembers the records folder the admin picked. Only a folder in their home folder. */
export function setRecordsDir(path: string): string {
  const full = resolve(path);
  if (!full.startsWith(`${homedir()}/`) || !existsSync(full) || !statSync(full).isDirectory()) throw new Error('Choose a folder inside your home folder.');
  mkdirSync(batchesDir(), { recursive: true });
  writeFileSync(settingsFile(), `${JSON.stringify({ recordsDir: full }, null, 2)}\n`);
  return full;
}

/** Opens the Mac's own folder picker (the server runs on this Mac) and returns the folder chosen, or null if cancelled. Never blocks the server while it is open. */
export function pickFolder(): Promise<string | null> {
  if (process.platform !== 'darwin') return Promise.resolve(null);
  return new Promise((done) => {
    execFile('osascript', ['-e', 'activate', '-e', 'POSIX path of (choose folder with prompt "Choose the folder with your recordings")'], { encoding: 'utf-8', timeout: 5 * 60_000 }, (error, stdout) => {
      const picked = error ? '' : String(stdout).trim();
      done(picked ? picked.replace(/\/$/, '') : null);
    });
  });
}

/** This copy of the module, so a timer started by an older copy is replaced (see startBatchRunner). */
const MODULE = Math.random().toString(36).slice(2);

type Runner = { module?: string; batches: Batch[]; loaded: boolean; timer: ReturnType<typeof setInterval> | null; reviews: Map<string, { child: ChildProcess; output: string; stdout: string; startedAt: number; cleanAt?: number }>; awake: ChildProcess | null; ticking: boolean };
const runner: Runner = ((globalThis as unknown as { __motvinBatches?: Runner }).__motvinBatches ??= { batches: [], loaded: false, timer: null, reviews: new Map(), awake: null, ticking: false });

function save() {
  mkdirSync(batchesDir(), { recursive: true });
  writeFileSync(storeFile(), `${JSON.stringify(runner.batches.slice(-KEEP_BATCHES), null, 2)}\n`);
}

function load() {
  if (runner.loaded) return;
  runner.loaded = true;
  try {
    runner.batches = JSON.parse(readFileSync(storeFile(), 'utf-8')) as Batch[];
  } catch {
    runner.batches = [];
  }
  // After a restart: an upload or review that was under way starts again (it does not count as a try).
  for (const batch of runner.batches) {
    for (const item of batch.items) {
      if (item.stage === 'uploading') {
        const job = item.jobId ? getJob(item.jobId) : null;
        if (!job || job.status === 'failed') {
          item.stage = 'queued';
          item.jobId = null;
          item.note = 'Started again after a restart';
        }
      }
      if (item.stage === 'reviewing') {
        item.stage = 'review-queued';
        item.note = 'Review started again after a restart';
      }
    }
  }
}

/** Starts working through the queue; called at server start and whenever the batch API is used. */
export function startBatchRunner() {
  load();
  // One timer, always running this module's code: after an update the next call swaps it in.
  if (runner.timer && runner.module === MODULE) return;
  if (runner.timer) clearInterval(runner.timer);
  runner.module = MODULE;
  runner.timer = setInterval(() => void tick().catch((error: Error) => logLine(`tick failed: ${error.message}`)), 5000);
  void tick();
}

export function listBatches(): Batch[] {
  load();
  return runner.batches;
}

export function createBatch(input: { createdBy: string; settings: BatchSettings; items: Array<Pick<BatchItem, 'title' | 'video' | 'ownsVideo' | 'appId' | 'detectIndustry' | 'replacePlatform'> & { skip?: string }> }): Batch {
  load();
  const now = new Date().toISOString();
  const batch: Batch = {
    id: `batch-${Date.now().toString(36)}`,
    createdAt: now,
    createdBy: input.createdBy,
    settings: input.settings,
    state: 'running',
    finishedAt: null,
    items: input.items.map((entry, i) => ({
      id: `${i + 1}`,
      title: entry.title,
      video: entry.video,
      ownsVideo: entry.ownsVideo,
      appId: entry.appId,
      detectIndustry: entry.detectIndustry,
      replacePlatform: entry.replacePlatform === true,
      stage: entry.skip ? 'skipped' : 'queued',
      note: entry.skip ?? null,
      jobId: null,
      version: null,
      uploadTries: 0,
      reviewTries: 0,
      waitUntil: null,
      startedAt: null,
      uploadedAt: null,
      reviewStartedAt: null,
      finishedAt: entry.skip ? now : null,
      result: null,
    })),
  };
  runner.batches.push(batch);
  save();
  startBatchRunner();
  return batch;
}

/**
 * The AI review button: apps already in the library reviewed again, as one batch that starts at their reviews
 * (no upload). Each app's newest version on that platform is reviewed; its "reviewed" marks are cleared so the
 * review runs rather than counting as done. Settings follow the last batch on that platform (reviewer, notices,
 * how many at once). An app already uploading or reviewing is left out and named in `skipped`.
 */
export async function createReviewBatch(input: { createdBy: string; platform: 'ios' | 'webapp' | 'site'; apps: Array<{ appId: string; title: string }> }): Promise<{ batch: Batch | null; skipped: string[] }> {
  load();
  const { platform } = input;
  const label = platform === 'site' ? 'Sites' : platform === 'webapp' ? 'Web Apps' : 'iOS';
  const now = new Date().toISOString();
  const skipped: string[] = [];
  const items: BatchItem[] = [];
  for (const { appId, title } of input.apps) {
    const versionsDir = join(inspirationsDataDir(), 'screens', platform, appId, 'versions');
    const version = existsSync(versionsDir) ? readdirSync(versionsDir).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop() : undefined;
    if (!version) { skipped.push(`${title} (nothing on ${label} yet)`); continue; }
    const busy = runner.batches.some((b) => b.settings.platform === platform && b.items.some((it) => it.appId === appId && ACTIVE.includes(it.stage)));
    if (busy) { skipped.push(`${title} (already uploading or reviewing)`); continue; }
    // A website's review package is built here from the library; an app's is built by the review itself (step 1).
    if (platform === 'site') await buildSiteReviewPack(appId, version);
    rmSync(join(reviewFolder(appId, platform, version), 'reviewed.json'), { force: true });
    const marksFile = join(inspirationsDataDir(), 'reviewed.json');
    try {
      const marks = JSON.parse(readFileSync(marksFile, 'utf-8')) as Record<string, unknown>;
      if (marks[`${appId}-${platform}-${version}`]) {
        delete marks[`${appId}-${platform}-${version}`];
        writeFileSync(marksFile, `${JSON.stringify(marks, null, 2)}\n`);
      }
    } catch {
      // No list yet.
    }
    items.push({
      id: `${items.length + 1}`,
      title,
      video: '',
      ownsVideo: false,
      appId,
      detectIndustry: false,
      stage: 'review-queued',
      note: 'AI review: waiting for its turn',
      jobId: null,
      version,
      uploadTries: 0,
      reviewTries: 0,
      waitUntil: null,
      startedAt: now,
      uploadedAt: now,
      reviewStartedAt: null,
      finishedAt: null,
      result: { appName: title, screens: 0, flows: 0, problems: 0 },
      again: true,
    });
  }
  if (!items.length) return { batch: null, skipped };
  const last = [...runner.batches].reverse().find((b) => b.settings.platform === platform)?.settings;
  const batch: Batch = {
    id: `batch-${Date.now().toString(36)}`,
    createdAt: now,
    createdBy: input.createdBy,
    settings: {
      cleanup: 'automatic',
      review: 'auto',
      afterReview: last?.afterReview ?? 'cleanup',
      platform,
      version: null,
      notify: last?.notify ?? 'each',
      appsAtOnce: last?.appsAtOnce ?? 3,
      reviewer: last?.reviewer ?? 'claude',
      reviewModel: 'sonnet',
    },
    state: 'running',
    finishedAt: null,
    items,
  };
  runner.batches.push(batch);
  save();
  logLine(`AI review started for ${items.length} ${label} app${items.length === 1 ? '' : 's'}: ${items.map((it) => it.title).join(', ')}`);
  startBatchRunner();
  return { batch, skipped };
}

/** Pause, resume, retry an item, skip an item, stop the batch after the apps under way, or stop it now. */
export function controlBatch(id: string, action: 'pause' | 'resume' | 'retry' | 'skip' | 'stop' | 'stop-now' | 'clear', itemId?: string): Batch | null {
  load();
  const batch = runner.batches.find((entry) => entry.id === id);
  if (!batch) return null;
  const item = itemId ? batch.items.find((entry) => entry.id === itemId) : undefined;
  if (action === 'clear' && batch.state === 'done') batch.cleared = true;
  if (action === 'pause' && batch.state === 'running') batch.state = 'paused';
  if (action === 'resume' && batch.state === 'paused') batch.state = 'running';
  if (action === 'retry' && item && ['needs-you', 'skipped'].includes(item.stage)) {
    // Back to the step it stopped at: the upload, or the review once the app is in.
    item.stage = item.version ? 'review-queued' : 'queued';
    item.uploadTries = 0;
    item.reviewTries = 0;
    item.waitUntil = null;
    item.note = null;
    item.finishedAt = null;
    if (batch.state === 'done') batch.state = 'running';
  }
  if (action === 'skip' && item && ['queued', 'review-queued', 'needs-you', 'review-ready'].includes(item.stage)) {
    item.stage = 'skipped';
    item.note = 'Skipped by you';
    item.finishedAt = new Date().toISOString();
  }
  if (action === 'stop-now') {
    // Everything under way ends at once, and what those apps put in the library comes out again.
    for (const entry of batch.items) {
      // One app (its own Stop), or every app under way.
      if (item && entry !== item) continue;
      if (!['uploading', 'choose', 'review-queued', 'reviewing'].includes(entry.stage)) continue;
      const review = runner.reviews.get(`${batch.id}/${entry.id}`);
      if (review) {
        killTree(review.child.pid);
        runner.reviews.delete(`${batch.id}/${entry.id}`);
      }
      if (entry.jobId && entry.stage === 'uploading') stopJob(entry.jobId);
      if (entry.jobId && entry.stage === 'choose') dismissJob(entry.jobId);
      const touched = entry.stage !== 'choose';
      entry.stage = 'skipped';
      entry.finishedAt = new Date().toISOString();
      entry.note = 'Stopped by you';
      if (entry.ownsVideo) rmSync(entry.video, { force: true });
      if (!touched || !entry.appId) continue;
      // An app this batch made goes whole; for an app already there, only the version it was adding.
      const version = entry.version ?? batch.settings.version;
      try {
        if (entry.detectIndustry) removeUpload(entry.appId, null, batch.settings.platform);
        else if (version) removeUpload(entry.appId, version, batch.settings.platform);
        entry.note = 'Stopped by you — its screens were taken out again';
        entry.result = null;
        // Gone from the library: a retry uploads it again from the start.
        entry.version = null;
        entry.jobId = null;
      } catch (error) {
        entry.note = `Stopped by you, but its screens could not be taken out: ${(error as Error).message.slice(0, 200)}`;
      }
      logLine(`${entry.title}: stopped now — ${entry.note}`);
    }
  }
  if (action === 'stop' || (action === 'stop-now' && !item)) {
    for (const entry of batch.items) {
      if (['queued', 'review-queued'].includes(entry.stage)) {
        entry.stage = 'skipped';
        entry.note = 'Batch stopped';
        entry.finishedAt = new Date().toISOString();
      }
    }
  }
  save();
  void tick();
  return batch;
}

/** Takes an upload back out of the library: one version of an app, or (version null) the whole app. */
/** Takes an upload back out: one platform's part only, so an app's other platforms keep their screens. */
function removeUpload(appId: string, version: string | null, platform: string) {
  const script = join(process.cwd(), 'tools', 'ios-crawler', 'crawl.js');
  execFileSync(process.execPath, [script, 'remove-upload', '--app-id', appId, '--platform', platform, ...(version ? ['--version', version] : ['--whole-app'])], { cwd: dirname(script), encoding: 'utf-8', timeout: 180_000, env: { ...process.env, NO_COLOR: '1' } });
}

/** A command-line tool on this machine: from its env setting, next to this server's node (npm installs), or the usual places. */
function findCli(name: string, envVar: string): string | null {
  const candidates = [process.env[envVar], join(dirname(process.execPath), name), join(homedir(), '.claude', 'local', name), join(homedir(), '.local', 'bin', name), `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`].filter(Boolean) as string[];
  for (const path of candidates) if (existsSync(path)) return path;
  try {
    const found = execFileSync('/bin/sh', ['-lc', `command -v ${name}`], { encoding: 'utf-8', timeout: 5000 }).trim();
    return found || null;
  } catch {
    return null;
  }
}

/** Claude Code, for auto review. */
export const claudeCli = () => findCli('claude', 'CLAUDE_BIN');
/** Google's Gemini CLI, for auto review with Gemini (the models Antigravity uses). */
export const geminiCli = () => findCli('gemini', 'GEMINI_BIN');

const later = (item: BatchItem) => item.waitUntil !== null && Date.parse(item.waitUntil) > Date.now();
const finished = (item: BatchItem) => ['done', 'skipped', 'needs-you', 'review-ready'].includes(item.stage);

async function tick() {
  if (runner.ticking) return;
  runner.ticking = true;
  try {
    let changed = false;
    for (const batch of runner.batches) {
      if (batch.state === 'done') continue;
      // Working time: counted only while an app is uploading or being reviewed.
      const now = Date.now();
      for (const item of batch.items) {
        const working = (item.stage === 'uploading' || item.stage === 'reviewing' || item.stage === 'inspecting') && batch.state === 'running';
        if (working && item.countedAt) item.workMs = (item.workMs ?? 0) + (now - item.countedAt);
        const next = working ? now : null;
        if (next !== item.countedAt) changed = true;
        item.countedAt = next;
      }
      for (const item of batch.items) changed = followUpload(batch, item) || changed;
      for (const item of batch.items) changed = followReview(batch, item) || changed;
      for (const item of batch.items) changed = (await followCheck(batch, item)) || changed;
      for (const item of batch.items) changed = (await followInspection(batch, item)) || changed;
      if (batch.state === 'running') {
        for (let started = 0; started < 4 && startNextUpload(batch); started++) changed = true;
        // Up to the setting's number of reviews side by side.
        for (let started = 0; started < 3 && startNextReview(batch); started++) changed = true;
      }
      if (batch.items.every(finished) && ![...runner.reviews.keys()].some((key) => key.startsWith(`${batch.id}/`))) {
        batch.state = 'done';
        batch.finishedAt = new Date().toISOString();
        changed = true;
        if (batch.settings.notify !== 'off') notify('Batch finished', summaryLine(batch));
      }
    }
    keepAwake(runner.batches.some((batch) => batch.state !== 'done'));
    if (changed) save();
  } finally {
    runner.ticking = false;
  }
}

function summaryLine(batch: Batch): string {
  const count = (stage: BatchStage) => batch.items.filter((item) => item.stage === stage).length;
  const parts = [`${count('done')} done`];
  if (count('review-ready')) parts.push(`${count('review-ready')} ready for review`);
  if (count('needs-you')) parts.push(`${count('needs-you')} need you`);
  if (count('skipped')) parts.push(`${count('skipped')} skipped`);
  return parts.join(', ');
}

/** One upload at a time — and never while the admin's own upload is running. */
/** Apps under way, from their upload to the end of their review. */
const ACTIVE: BatchStage[] = ['uploading', 'choose', 'review-queued', 'reviewing', 'checking', 'inspecting'];
const appsAtOnce = (batch: Batch) => batch.settings.appsAtOnce ?? 1;

function startNextUpload(batch: Batch): boolean {
  // Each app runs on its own, up to the limit; an older batch keeps one upload at a time.
  if (batch.settings.appsAtOnce === undefined && batch.items.some((item) => item.stage === 'uploading' || item.stage === 'choose')) return false;
  if (batch.items.filter((item) => ACTIVE.includes(item.stage)).length >= appsAtOnce(batch)) return false;
  // The admin's own upload in the Motvin agent goes first.
  const busy = activeJob();
  const ours = new Set(runner.batches.flatMap((entry) => entry.items.map((item) => item.jobId)).filter(Boolean));
  if (busy && !ours.has(busy.id)) return false;
  const item = batch.items.find((entry) => entry.stage === 'queued' && !later(entry));
  if (!item) return false;
  if (!existsSync(item.video)) {
    item.stage = 'needs-you';
    item.note = 'The recording is no longer there';
    item.finishedAt = new Date().toISOString();
    return true;
  }
  const free = freeBytes();
  if (free !== null && free < MIN_FREE_BYTES) {
    item.waitUntil = new Date(Date.now() + 2 * 60_000).toISOString();
    item.note = `Waiting for disk space — ${(free / 1024 ** 3).toFixed(1)} GB free, needs ${MIN_FREE_BYTES / 1024 ** 3} GB`;
    return true;
  }
  const { settings } = batch;
  // Replacing an app that is on other platforms too: all of this platform's screens go first, once.
  if (item.appId && item.replacePlatform) {
    try {
      removeUpload(item.appId, null, settings.platform);
      logLine(`${item.title}: its ${settings.platform} screens taken out to be replaced; its other platforms are kept`);
    } catch (error) {
      logLine(`${item.title}: could not take out its ${settings.platform} screens — ${(error as Error).message.split('\n')[0]}`);
    }
    item.replacePlatform = false;
  }
  // A website captured by the Motvin Web Recorder: its pages are copied in as they are (see siteImport).
  if (settings.platform === 'site' && isSiteCapture(item.video)) return startSiteImport(batch, item);
  // An upload adds to its day's folder: a version of that day already there (an earlier upload,
  // or this one's own failed try) is taken out first, so the new one replaces it, never mixes in.
  if (item.appId && !item.detectIndustry && settings.version && existsSync(join(inspirationsDataDir(), 'screens', settings.platform, item.appId, 'versions', settings.version))) {
    try {
      removeUpload(item.appId, settings.version, settings.platform);
      logLine(`${item.title}: replaced its version of ${settings.version}`);
    } catch (error) {
      item.stage = 'needs-you';
      item.note = `Its version of ${settings.version} could not be replaced: ${(error as Error).message.slice(0, 200)}`;
      item.finishedAt = new Date().toISOString();
      return true;
    }
  }
  const args = [
    'ingest',
    '--from', item.video,
    '--authorized',
    '--authorized-by', batch.createdBy,
    '--json',
    '--fps', String(10 / 3),
    '--min-hold', '0.5',
    '--platform', settings.platform,
    ...(settings.version ? ['--version', settings.version] : []),
    ...(item.appId ? ['--app-id', item.appId] : []),
    ...(item.detectIndustry ? ['--detect-industry'] : []),
    '--keep-loading',
    '--backend', 'local',
    '--keep-source',
    '--review',
  ];
  const job = startJob({
    title: basename(item.video),
    sizeBytes: statSync(item.video).size,
    startedBy: batch.createdBy,
    workDir: null,
    args,
    source: 'batch',
    resumeConfig: { appId: item.appId, detectIndustry: item.detectIndustry, authorizedBy: batch.createdBy, platform: settings.platform, version: settings.version, keepLoading: true, dryRun: false, full: false },
  });
  item.jobId = job.id;
  item.stage = 'uploading';
  item.note = 'Reading the recording';
  item.waitUntil = null;
  item.uploadTries += 1;
  item.startedAt = item.startedAt ?? new Date().toISOString();
  return true;
}

/** Web (sites) imports under way, by item id: they run in this server, not as a crawler job. */
const siteImports = new Map<string, { status: 'running' | 'done' | 'failed'; result?: { pages: number; sections: number }; error?: string }>();
const SITE_JOB = 'site:';
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function startSiteImport(batch: Batch, item: BatchItem): boolean {
  if (!item.appId) {
    item.stage = 'needs-you';
    item.note = 'A website needs its app named before it is added';
    item.finishedAt = new Date().toISOString();
    return true;
  }
  const version = batch.settings.version ?? today();
  const entry: { status: 'running' | 'done' | 'failed'; result?: { pages: number; sections: number }; error?: string } = { status: 'running' };
  siteImports.set(item.id, entry);
  importSiteCapture(item.video, item.appId, version).then(
    (result) => Object.assign(entry, { status: 'done', result }),
    (error: Error) => Object.assign(entry, { status: 'failed', error: error.message }),
  );
  item.jobId = `${SITE_JOB}${item.id}`;
  item.version = version;
  item.stage = 'uploading';
  item.note = 'Adding the website’s pages';
  item.waitUntil = null;
  item.uploadTries += 1;
  item.startedAt = item.startedAt ?? new Date().toISOString();
  return true;
}

/** A website import's end: done straight away — its pages need no clean-up and no review. */
function followSiteImport(batch: Batch, item: BatchItem): boolean {
  const entry = siteImports.get(item.id);
  if (!entry) {
    // The server restarted mid-import: add it again.
    item.stage = 'queued';
    item.jobId = null;
    item.note = 'Adding it again after a restart';
    return true;
  }
  if (entry.status === 'running') return false;
  siteImports.delete(item.id);
  item.jobId = null;
  if (entry.status === 'done' && entry.result) {
    item.result = { appName: item.title, screens: entry.result.pages, sections: entry.result.sections, flows: 0, problems: 0 };
    item.uploadedAt = new Date().toISOString();
    logLine(`${item.title}: website added — ${entry.result.pages} pages and ${entry.result.sections} sections`);
    // Reviewed like every upload, with the Web steps (review-motvin-site.md): each page's and section's name.
    if (batch.settings.review === 'auto') {
      item.stage = 'review-queued';
      item.note = 'Waiting for its review';
    } else {
      item.stage = 'review-ready';
      item.note = 'Added — ask the agent to review it';
      item.finishedAt = new Date().toISOString();
    }
    return true;
  }
  if (item.uploadTries < TRIES) {
    item.stage = 'queued';
    item.note = `Adding failed (${entry.error ?? 'unknown'}) — trying again`;
  } else {
    item.stage = 'needs-you';
    item.note = `Adding failed: ${entry.error ?? 'unknown'}`;
    item.finishedAt = new Date().toISOString();
  }
  return true;
}

function followUpload(batch: Batch, item: BatchItem): boolean {
  if (item.stage !== 'uploading' && item.stage !== 'choose') return false;
  if (item.jobId?.startsWith(SITE_JOB)) return followSiteImport(batch, item);
  const job = item.jobId ? getJob(item.jobId) : null;
  if (!job) return false;
  if (job.status === 'awaiting-review') {
    if (batch.settings.cleanup === 'automatic') {
      resumeJob(job.id, { mode: 'automatic' });
      item.note = 'Cleaning up automatically';
      return true;
    }
    if (item.stage !== 'choose') {
      item.stage = 'choose';
      item.note = 'Choose how to clean up — open the Motvin agent';
      if (batch.settings.notify === 'each') notify(item.title, 'Waiting for your clean-up choice');
      return true;
    }
    return false;
  }
  if (job.status === 'running') {
    const note = job.message || 'Uploading';
    if (item.stage === 'choose' || item.note !== note) {
      item.stage = 'uploading';
      item.note = note;
      return true;
    }
    return false;
  }
  if (job.status === 'done' && job.result) {
    item.version = job.result.version ?? null;
    item.appId = job.result.app.id;
    item.result = { appName: job.result.app.name, screens: job.result.ingested, flows: job.result.flows.length, problems: 0 };
    item.uploadedAt = new Date().toISOString();
    // A site's recording stays until it is done: the inspector compares the library with it.
    if (item.ownsVideo && batch.settings.platform !== 'site') rmSync(item.video, { force: true });
    if (!item.version) {
      item.stage = 'needs-you';
      item.note = 'Uploaded, but its version is unknown — review it from the Motvin agent';
    } else if (batch.settings.review === 'auto') {
      item.stage = 'review-queued';
      item.note = 'Waiting for its review';
    } else {
      item.stage = 'review-ready';
      item.note = 'Uploaded — ask the agent to review it';
      item.finishedAt = new Date().toISOString();
    }
    return true;
  }
  if (job.status === 'failed' || job.status === 'done') {
    if (item.uploadTries < TRIES) {
      item.stage = 'queued';
      item.note = `Upload failed (${job.error ?? 'no result'}) — trying again`;
    } else {
      item.stage = 'needs-you';
      item.note = `Upload failed: ${job.error ?? 'no result'}`;
      item.finishedAt = new Date().toISOString();
      if (batch.settings.notify === 'each') notify(item.title, 'Upload failed — needs you');
    }
    item.jobId = null;
    return true;
  }
  return false;
}

/** One review at a time, while the next upload runs. */
function startNextReview(batch: Batch): boolean {
  const running = batch.items.filter((item) => item.stage === 'reviewing').length;
  // An app's review starts as soon as its upload is in; the apps limit already bounds how many run.
  if (running >= (batch.settings.appsAtOnce ?? batch.settings.reviewsAtOnce ?? 1)) return false;
  const item = batch.items.find((entry) => entry.stage === 'review-queued' && !later(entry));
  if (!item || !item.appId || !item.version) return false;
  // Each review keeps frames and sheets on disk while it runs: room for one more first.
  const free = freeBytes();
  if (running > 0 && free !== null && free < MIN_FREE_BYTES) {
    item.waitUntil = new Date(Date.now() + 2 * 60_000).toISOString();
    item.note = `Waiting for disk space to review alongside the others — ${(free / 1024 ** 3).toFixed(1)} GB free`;
    return true;
  }
  const reviewer = batch.settings.reviewer ?? 'claude';
  const cli = reviewer === 'gemini' ? geminiCli() : claudeCli();
  if (!cli) {
    item.stage = 'review-ready';
    item.note = reviewer === 'gemini' ? 'Auto review with Gemini needs the Gemini CLI on this computer — copy the review request instead' : 'Auto review needs the Claude Code command-line tool — ask the agent to review it';
    item.finishedAt = new Date().toISOString();
    return true;
  }
  const site = isSiteReview(item.appId, batch.settings.platform, item.version);
  const steps = site ? siteReviewSteps() : reviewSteps();
  // Without the review steps every run only stops and asks for them: say so instead of spending the tries.
  if (!existsSync(steps)) {
    item.stage = 'needs-you';
    item.note = `The review steps are missing: get ${steps} back from git, then click Retry`;
    item.finishedAt = new Date().toISOString();
    return true;
  }
  const { platform } = batch.settings;
  // Already reviewed (the admin did it meanwhile): straight to the end.
  // (Not for the AI review button: it is reviewed again on purpose.)
  if (!item.again && reviewState(item.appId, platform, item.version).reviewed && !reviewState(item.appId, platform, item.version).problems.length) return finishReview(batch, item);
  const prompt = site ? [
    `Follow motvin-web/docs/review-motvin-site.md to review ${item.appId} site ${item.version}.`,
    'You are running unattended, started by the Motvin batch queue: nobody will answer questions, so make every decision the steps describe yourself.',
    'Open every page and section picture in the review package before deciding it. If you start agents, start them all in one single message and wait until every one has returned; never end your reply while any agent is still working.',
    'When the check lists "look again" items, start one fresh agent for them (step 6b): it opens each listed picture, decides keep or fixed with a reason, and writes "lookAgain" in corrections.json.',
    `Write any helper script or scratch file in the review folder ${reviewFolder(item.appId, platform, item.version)}, never in motvin-web or motvin-backend themselves.`,
    ...(item.resultProblems?.length
      ? [`This is a second review: after the first, the result check found these problems in the library — fix each one in corrections.json (keep a lost menu or top bar, remove a blank piece, say why if it really is no use), then run apply-site-review again: ${item.resultProblems.map((p, i) => `(${i + 1}) ${p}`).join(' ')}.`]
      : []),
    'If a rule of the check seems wrong for this site, do as the check says and write it in "doubts" (see the review steps): the admin will see it.',
    'Finish only when apply-site-review says "review check: no problems left".',
  ].join(' ') : [
    `Follow motvin-web/docs/review-motvin.md to review ${item.appId} ${platform} ${item.version}.`,
    'You are running unattended, started by the Motvin batch queue: nobody will answer questions, so make every decision the steps describe yourself.',
    // Unattended, the run ends when this reply ends — agents still working would be lost.
    reviewer === 'gemini'
      ? 'If you cannot start separate agents, do the four parts yourself one after another; never stop before every part is done.'
      : 'Start all four agents of a pass together, in one single message (four agent calls at once, never two and then two), and wait until every one of them has returned before going on; never end your reply while any agent is still working.',
    ...(batch.settings.reviewModel === 'sonnet' && reviewer === 'claude'
      ? ['This review runs strict: give every screen its own verdict ("checked" with what it shows) — verdicts per sheet are not counted; open the frame strip frames/<n>.png of every finding and missed moment before deciding it; group task flows under the app\'s areas, the way Mobbin does: the areas are the app\'s own tabs and menu sections (Home, Projects, Artifacts, Code, Settings…), every section the recording opens is an area of its own even with one to three screens, and no task walks through several sections. After the second check, do the look-again pass (motvin-web/docs/review-motvin.md step 7b): one fresh agent opens the pictures of every item in look-again.json and decides it, keep or fixed, with a reason.']
      : []),
    `Write any helper script or scratch file in the review folder ${reviewFolder(item.appId, platform, item.version)}, never in motvin-web or motvin-backend themselves.`,
    'Finish only when apply-review says "review check: no problems left".',
  ].join(' ');
  const tools = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Agent', 'Task', 'Bash(cd:*)', 'Bash(node:*)', 'Bash(npm run build:inspirations)', 'Bash(npm run --silent build:inspirations)', 'Bash(cp:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(mkdir:*)', 'Bash(python3:*)', 'Bash(echo:*)', 'Bash(grep:*)', 'Bash(head:*)', 'Bash(tail:*)', 'Bash(wc:*)', 'Bash(sort:*)', 'Bash(uniq:*)', 'Bash(find:*)', 'Bash(sed:*)', 'Bash(awk:*)', 'Bash(date:*)', 'Bash(pwd)', 'Bash(jq:*)'];
  // The review's model is fixed here, not left to whatever the terminal last picked.
  const claudeModel = batch.settings.reviewModel === 'sonnet' ? SONNET_MODEL : REVIEW_MODEL;
  // A Sonnet review runs strict: the crawler adds its extra checks and wants a verdict per screen.
  // (The Web steps have their own check in apply-site-review, so the crawler's strict mode is not for them.)
  const strict = !site && reviewer === 'claude' && batch.settings.reviewModel === 'sonnet';
  const strictFile = join(reviewFolder(item.appId, platform, item.version), 'strict.json');
  if (strict) {
    mkdirSync(dirname(strictFile), { recursive: true });
    writeFileSync(strictFile, `${JSON.stringify({ model: claudeModel, since: new Date().toISOString() })}\n`);
  } else rmSync(strictFile, { force: true });
  // Claude Code runs with the tools listed above only. The Gemini CLI has no such list here: it
  // runs with its own approvals switched off (--yolo), so it is for a trusted machine only.
  const args = reviewer === 'gemini'
    ? ['-p', prompt, '-m', GEMINI_MODEL, '--yolo']
    : ['-p', prompt, '--model', claudeModel, '--allowedTools', tools.join(','), '--permission-mode', 'acceptEdits', '--output-format', 'json'];
  // The agents it starts run on the same model, whichever was chosen.
  const env = reviewer === 'gemini' ? process.env : { ...process.env, CLAUDE_CODE_SUBAGENT_MODEL: claudeModel };
  const child = spawn(cli, args, { cwd: pluginRoot(), env, stdio: ['ignore', 'pipe', 'pipe'] });
  item.model = reviewer === 'gemini' ? GEMINI_MODEL : claudeModel;
  const key = `${batch.id}/${item.id}`;
  const entry = { child, output: '', stdout: '', startedAt: Date.now() };
  const keep = (chunk: Buffer) => {
    entry.output = (entry.output + chunk.toString()).slice(-8000);
  };
  child.stdout?.on('data', (chunk: Buffer) => {
    keep(chunk);
    // The whole result, read for its usage figures when the review ends.
    if (entry.stdout.length < 4_000_000) entry.stdout += chunk.toString();
  });
  child.stderr?.on('data', keep);
  child.on('error', (error) => {
    entry.output += `\n${error.message}`;
  });
  runner.reviews.set(key, entry);
  item.stage = 'reviewing';
  item.note = 'The agent is reviewing';
  item.reviewTries += 1;
  item.reviewStartedAt = new Date().toISOString();
  return true;
}

function followReview(batch: Batch, item: BatchItem): boolean {
  if (item.stage !== 'reviewing' || !item.appId || !item.version) return false;
  const key = `${batch.id}/${item.id}`;
  const entry = runner.reviews.get(key);
  const { platform } = batch.settings;
  // Done when the review says so — the final check clean — whatever the process is doing.
  const now = reviewState(item.appId, platform, item.version);
  const running = entry && entry.child.exitCode === null && entry.child.signalCode === null && alive(entry.child.pid);
  if (now.reviewed && !now.reviewing && !now.problems.length) {
    // Clean: give Claude a moment to end by itself and report its usage, then stop it if it has not.
    if (running && entry) {
      entry.cleanAt ??= Date.now();
      if (Date.now() - entry.cleanAt < 2 * 60_000) return false;
      entry.child.kill('SIGTERM');
    } else recordUsage(item, entry?.stdout ?? '');
    runner.reviews.delete(key);
    logLine(`${item.title}: review finished clean`);
    return finishReview(batch, item);
  }
  if (running) {
    // Still going: stuck when it has written nothing for a long while, or has run far too long.
    const quiet = Date.now() - newestWrite(reviewFolder(item.appId, platform, item.version), entry.startedAt);
    if (quiet > STUCK_MS || Date.now() - entry.startedAt > MAX_REVIEW_MS) {
      entry.child.kill('SIGTERM');
      entry.output += '\n(stopped: the review was stuck)';
    }
    return false;
  }
  runner.reviews.delete(key);
  recordUsage(item, entry?.stdout ?? '');
  const state = reviewState(item.appId, platform, item.version);
  logLine(`${item.title}: review ended — ${state.reviewed ? `${state.problems.length} problem(s) left` : 'not reviewed'}; output: ${(entry?.output ?? '').slice(-400).replace(/\s+/g, ' ')}`);
  if (state.reviewed && !state.problems.length && !state.reviewing) return finishReview(batch, item);
  const output = entry?.output ?? '';
  // Signed out of Claude Code: nothing will work until the admin signs in again.
  if (/not logged in|please run \/login|invalid api key|authentication|unauthori[sz]ed|oauth token|set an auth method|gemini_api_key|login required/i.test(output)) {
    item.stage = 'needs-you';
    item.reviewTries = Math.max(0, item.reviewTries - 1);
    item.note = (batch.settings.reviewer ?? 'claude') === 'gemini' ? 'Sign in to Gemini: run "gemini" in a terminal and sign in, then click Retry' : 'Sign in to Claude again: run "claude" in a terminal and type /login, then click Retry';
    item.finishedAt = new Date().toISOString();
    if (batch.settings.notify !== 'off') notify('Claude needs you', 'Sign in to Claude again to continue the reviews');
    return true;
  }
  // Out of AI usage: wait and go again, without counting it as a try.
  // Any wording Claude uses ("session limit", "usage limit", "weekly limit"… "resets 3:50am").
  if (/\b(usage|session|rate|weekly|daily|hourly|5-hour|plan)\s+limit|limit (reached|hit)|hit your limit|\bresets\b|quota|overloaded|resource_exhausted|\b429\b/i.test(output)) {
    const resetsAt = resetTime(output);
    item.stage = 'review-queued';
    item.reviewTries = Math.max(0, item.reviewTries - 1);
    item.waitUntil = new Date(resetsAt ?? Date.now() + USAGE_WAIT_MS).toISOString();
    item.note = resetsAt ? `Out of AI usage — continues by itself at ${new Date(resetsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Out of AI usage for now — trying again in 30 minutes';
    logLine(`${item.title}: out of AI usage, waiting until ${item.waitUntil}`);
    return true;
  }
  if (item.reviewTries < TRIES) {
    item.stage = 'review-queued';
    item.note = `The review did not finish${state.problems.length ? ` (${state.problems.length} problem(s) left)` : ''} — trying once more`;
    return true;
  }
  item.stage = 'needs-you';
  item.note = `The review did not finish${state.problems.length ? ` — ${state.problems.length} problem(s) left` : ''}: ask the agent to review it again`;
  item.finishedAt = new Date().toISOString();
  if (batch.settings.notify === 'each') notify(item.result?.appName ?? item.title, 'Review did not finish — needs you');
  return true;
}

function finishReview(batch: Batch, item: BatchItem): boolean {
  const { platform } = batch.settings;
  // A site is checked as a person would check it before it counts as done (followCheck).
  if (platform === 'site' && item.appId && item.version && !item.resultChecked) {
    item.stage = 'checking';
    item.note = 'Checking the result';
    return true;
  }
  return completeReview(batch, item);
}

/**
 * A reviewed site, checked against what its review kept: no blank piece, every kept menu and top bar in the library and
 * on its own page. Problems send it back to the review once, with them listed for Claude; still wrong after that, it is
 * left for the admin with them written out — never counted done with a fault in it. Claude's doubts are kept on the
 * item for the admin either way.
 */
async function followCheck(batch: Batch, item: BatchItem): Promise<boolean> {
  if (item.stage !== 'checking' || !item.appId || !item.version) return false;
  const { platform } = batch.settings;
  const { problems, doubts } = await checkSiteResult(item.appId, item.version).catch(() => ({ problems: [] as string[], doubts: [] }));
  if (doubts.length) item.doubts = doubts;
  if (!problems.length) {
    item.resultChecked = true;
    item.resultProblems = [];
    logLine(`${item.title}: result check clean`);
    return startInspection(batch, item);
  }
  item.resultProblems = problems;
  logLine(`${item.title}: result check found ${problems.length} problem(s): ${problems.join('; ')}`);
  // The inspector fixes them (and looks the rest over), handed the list; a second review only when it cannot run.
  if (!item.inspected && inspectorCanRun(batch, item)) {
    item.resultChecked = true;
    return startInspection(batch, item);
  }
  if ((item.resultTries ?? 0) < 1) {
    item.resultTries = (item.resultTries ?? 0) + 1;
    // Reviewed again: its last review is set aside (and marked under way, so the library's own "reviewed" mark is not
    // taken for this review being done before it starts).
    const folder = reviewFolder(item.appId, platform, item.version);
    try {
      if (existsSync(join(folder, 'reviewed.json'))) writeFileSync(join(folder, 'reviewed-before.json'), readFileSync(join(folder, 'reviewed.json')));
      rmSync(join(folder, 'reviewed.json'), { force: true });
      writeFileSync(join(folder, 'reviewing.json'), `${JSON.stringify({ since: new Date().toISOString(), why: 'result check' })}\n`);
    } catch {
      // The folder is gone: the review starts it again.
    }
    item.again = true;
    item.stage = 'review-queued';
    item.note = `The result check found ${problems.length} problem${problems.length === 1 ? '' : 's'} — reviewing again to fix ${problems.length === 1 ? 'it' : 'them'}`;
    return true;
  }
  item.resultChecked = true;
  item.stage = 'needs-you';
  item.note = `Result check: ${problems[0]}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''}`;
  item.finishedAt = new Date().toISOString();
  if (batch.settings.notify !== 'off') notify(item.result?.appName ?? item.title, `Needs you — the result check found ${problems.length} problem${problems.length === 1 ? '' : 's'}`);
  return true;
}

/** How long the inspector may look a site over. */
const INSPECT_MS = 30 * 60_000;
const inspectKey = (batch: Batch, item: BatchItem) => `${batch.id}/${item.id}#inspect`;

/**
 * The site inspector: after the review and the result check, Claude looks the upload over freely — no checklist — as a
 * person checking it would (the recording next to the library, every picture), and fixes what is wrong. It can change
 * the library only through inspect-site.mjs, which refuses unsafe changes, logs each fix with its reason and backs the
 * site up first (Agent Upload's Undo). Without the Claude CLI, or the recording, the site is done without it.
 */
/** Whether the inspector can look this site over: Claude's command-line tool and the recording on this computer. */
function inspectorCanRun(batch: Batch, item: BatchItem): boolean {
  return (batch.settings.reviewer ?? 'claude') === 'claude' && Boolean(claudeCli()) && Boolean(item.video) && existsSync(join(item.video, 'site.json'));
}

function startInspection(batch: Batch, item: BatchItem): boolean {
  if (!item.appId || !item.version || item.inspected) return completeReview(batch, item);
  const cli = (batch.settings.reviewer ?? 'claude') === 'claude' ? claudeCli() : null;
  const recording = item.video;
  const skip = (why: string) => {
    item.inspected = true;
    item.inspection = { fixes: [], notes: [], skipped: why };
    // Problems the result check found are never left for "done": without the inspector, they are the admin's.
    if (item.resultProblems?.length) {
      item.stage = 'needs-you';
      item.note = `Result check: ${item.resultProblems[0]} (the inspector could not run: ${why})`;
      item.finishedAt = new Date().toISOString();
      return true;
    }
    return completeReview(batch, item);
  };
  if (!cli) return skip('the inspector needs the Claude Code command-line tool');
  if (!recording || !existsSync(join(recording, 'site.json'))) return skip('the recording is no longer on this computer');
  clearInspection(item.appId, item.version);
  const tool = `node motvin-web/tools/site-review/inspect-site.mjs ${item.appId} ${item.version} ${JSON.stringify(recording)}`;
  const prompt = [
    `Inspect the upload of the website ${item.appId} (version ${item.version}) as a careful person would, after its review: does the library show the site as it is?`,
    'You are running unattended, started by the Motvin batch queue: nobody will answer questions, so decide everything yourself.',
    'First read motvin-web/tools/site-review/inspector-lessons.md: mistakes made before on real sites. Never repeat them.',
    ...(item.resultProblems?.length ? [`The result check already found these in the library — look at each and fix it first: ${item.resultProblems.map((p, i) => `(${i + 1}) ${p}`).join(' ')}.`] : []),
    'Run every inspect-site command exactly as written here, from the folder you start in — never with cd, another path or anything joined to it (only that command is allowed).',
    `Start with \`${tool} list\`: the library's pages and pieces next to the recording's, with every picture's path. Open the pictures (Read) — the recording's whole pages and pieces and the library's — and compare them.`,
    'A site keeps its top bar, its menus and its footer once, on the first page of each top bar: a later page with the same bar is right without them (the list says "kept once"). A part of the site with a different bar (other menus) keeps its own.',
    'A footer is its page\'s own when it has other links or another layout, or the same links in another colour: keep it. Every line the list marks LOOK, open both pictures and decide (restore it, or leave it with the reason in a note).',
    'Look for anything wrong, with no checklist: a top bar or menu lost or on another top bar\'s page (a part of the site such as a blog can have its own bar and menus), a piece that is blank, broken or cut wrong, a repeat, a wrong type, a page that does not look like its recording — whatever a person would notice.',
    `Prove a problem before fixing it, as a careful person would: \`${tool} measure <piece>\` (its size, how much is drawn — "BLANK" when nothing is — and the pieces most like it) and \`${tool} compare <piece> <piece>\` (how alike two look; for top bars and menus it also tells whether they are the same top bar). A piece is a library key (2-3) or a recording key (rec:2-3).`,
    `Fix what you are sure of, one command each, with the reason: \`${tool} restore <recording key> <page> <why>\` (put a lost piece back), \`${tool} remove <key> <why>\`, \`${tool} move <key> <page> <why>\`, \`${tool} retype <key> <type> <why>\`. It refuses what is unsafe; read why and decide again.`,
    `What you find but should not fix yourself, write with \`${tool} note <what you found>\`. Do not change any file in another way.`,
    `Look at every page: for each one, write what it shows and how it compares with its recording, \`${tool} page <n> <what you saw>\` — done is refused until every page is described.`,
    `When you have looked at everything, finish with \`${tool} done\`.`,
  ].join(' ');
  // The fix tool only (also by its full path), never a file edit: what the inspector changes goes through its checks.
  const tools = ['Read', 'Glob', 'Grep', 'Bash(node motvin-web/tools/site-review/inspect-site.mjs:*)', `Bash(node ${join(pluginRoot(), 'motvin-web', 'tools', 'site-review', 'inspect-site.mjs')}:*)`, 'Bash(ls:*)'];
  const model = batch.settings.reviewModel === 'sonnet' ? SONNET_MODEL : REVIEW_MODEL;
  const child = spawn(cli, ['-p', prompt, '--model', model, '--allowedTools', tools.join(','), '--permission-mode', 'default', '--output-format', 'json'], {
    cwd: pluginRoot(),
    env: { ...process.env, CLAUDE_CODE_SUBAGENT_MODEL: model },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const entry = { child, output: '', stdout: '', startedAt: Date.now() };
  child.stdout?.on('data', (chunk: Buffer) => {
    entry.output = (entry.output + chunk.toString()).slice(-8000);
    if (entry.stdout.length < 4_000_000) entry.stdout += chunk.toString();
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    entry.output = (entry.output + chunk.toString()).slice(-8000);
  });
  child.on('error', (error) => {
    entry.output += `\n${error.message}`;
  });
  runner.reviews.set(inspectKey(batch, item), entry);
  item.stage = 'inspecting';
  item.note = 'The inspector is looking the site over';
  logLine(`${item.title}: inspector started`);
  return true;
}

async function followInspection(batch: Batch, item: BatchItem): Promise<boolean> {
  if (item.stage !== 'inspecting' || !item.appId || !item.version) return false;
  const key = inspectKey(batch, item);
  const entry = runner.reviews.get(key);
  const running = entry && entry.child.exitCode === null && entry.child.signalCode === null && alive(entry.child.pid);
  const log = readInspection(item.appId, item.version);
  if (running && entry && !log?.done) {
    if (Date.now() - entry.startedAt > INSPECT_MS) {
      entry.child.kill('SIGTERM');
      entry.output += '\n(stopped: the inspection took too long)';
    }
    return false;
  }
  // Done: a moment for Claude to end by itself and report its usage (counted with the review's), then stopped.
  if (running && entry) {
    entry.cleanAt ??= Date.now();
    if (Date.now() - entry.cleanAt < 2 * 60_000) return false;
    entry.child.kill('SIGTERM');
  }
  runner.reviews.delete(key);
  recordUsage(item, entry?.stdout ?? '');
  item.inspected = true;
  item.inspection = {
    fixes: log?.fixes ?? [],
    notes: (log?.notes ?? []).map((n) => n.note),
    ...(log?.done ? {} : { skipped: 'the inspector did not finish — what it fixed is kept, and Undo takes it back' }),
  };
  logLine(`${item.title}: inspector ${log?.done ? 'done' : 'ended'} — ${item.inspection.fixes.length} fix(es), ${item.inspection.notes.length} note(s)`);
  // Its fixes are checked as the review's were: a site left with a fault in it is never counted done.
  if (item.inspection.fixes.length) {
    const { problems } = await checkSiteResult(item.appId, item.version).catch(() => ({ problems: [] as string[] }));
    const blank = problems.filter((p) => /is blank/.test(p));
    if (blank.length) {
      item.resultProblems = blank;
      item.stage = 'needs-you';
      item.note = `After the inspector: ${blank[0]}`;
      item.finishedAt = new Date().toISOString();
      return true;
    }
  }
  return completeReview(batch, item);
}

/** Agent Upload's Undo: the site as it was before the inspector's first fix. */
export async function undoBatchInspection(id: string, itemId: string): Promise<Batch | null> {
  load();
  const batch = runner.batches.find((entry) => entry.id === id);
  const item = batch?.items.find((entry) => entry.id === itemId);
  if (!batch || !item?.appId || !item.version || !item.inspection) return batch ?? null;
  if (await undoInspection(item.appId, item.version)) {
    // A lesson for every inspection after it: these fixes were wrong.
    const lessons = join(pluginRoot(), 'motvin-web', 'tools', 'site-review', 'inspector-lessons.md');
    const what = item.inspection.fixes.map((f) => `${f.do} ${f.what} on page ${f.page} ("${f.why}")`).join('; ');
    try {
      appendFileSync(lessons, `\n- **Undone by the admin (${item.result?.appName ?? item.appId}, ${new Date().toISOString().slice(0, 10)}):** the inspector's fixes were wrong — ${what}. Do not make fixes like these on a site like it; when unsure, write a note instead.\n`);
    } catch {
      // The lessons file is the admin's to fix by hand.
    }
    item.inspection = { ...item.inspection, undone: true };
    logLine(`${item.title}: inspector's fixes undone`);
    save();
  }
  return batch;
}

function completeReview(batch: Batch, item: BatchItem): boolean {
  const { platform } = batch.settings;
  // A site's recording, kept for the inspector, goes now that it is done.
  if (item.ownsVideo && platform === 'site') rmSync(item.video, { recursive: true, force: true });
  if (batch.settings.afterReview === 'cleanup' && item.appId && item.version) clearReviewFolder(item.appId, platform, item.version);
  item.stage = 'done';
  item.note = batch.settings.afterReview === 'cleanup' ? 'Reviewed and cleaned up' : 'Reviewed — files kept for you to check';
  item.finishedAt = new Date().toISOString();
  if (item.result && item.appId) item.result = { ...item.result, ...countScreens(item.appId, platform, item.version) };
  if (batch.settings.notify === 'each') notify(item.result?.appName ?? item.title, platform === 'site' ? `Reviewed — ${item.result?.screens ?? '?'} pages and ${item.result?.sections ?? '?'} sections` : `Reviewed — ${item.result?.screens ?? '?'} screens in ${item.result?.flows ?? '?'} flows`);
  // Its new flows join the search's Flows groups (each gets its standard kind), and any screen left with no UI
  // elements or no type gets them, in the background, so it shows in the Screens and UI Elements tabs too.
  void tagUntaggedFlows().then(fillScreenGaps);
  // A site's sections have their text read now, as an app's screens do during upload, so Text in Screenshot on
  // Sites finds it at once rather than the first search waiting for it.
  if (platform === 'site' && item.appId) void readSiteText(item.appId);
  return true;
}

/** The reviewed version's screens and flows, as the library now holds them. */
function countScreens(appId: string, platform: string, version: string | null): { screens: number; flows: number; sections?: number } | Record<string, never> {
  if (!version) return {};
  try {
    const dir = join(inspirationsDataDir(), 'screens', platform, appId, 'versions', version);
    // A long page's extra parts ("7.part2.webp") are the same page, not more pages.
    const walk = (path: string): number => readdirSync(path, { withFileTypes: true }).reduce((n, entry) => n + (entry.isDirectory() ? walk(join(path, entry.name)) : /\.(webp|png|jpe?g)$/i.test(entry.name) && !/\.part\d+\.[a-z]+$/i.test(entry.name) ? 1 : 0), 0);
    // A website counts its pages; its sections are parts of them.
    if (platform === 'site' && existsSync(join(dir, 'pages'))) return { screens: walk(join(dir, 'pages')), sections: existsSync(join(dir, 'sections')) ? walk(join(dir, 'sections')) : 0, flows: 0 };
    const flows = (JSON.parse(readFileSync(join(inspirationsDataDir(), 'flows.json'), 'utf-8')) as { flows: Array<{ appId: string; screenIds?: string[] }> }).flows.filter((flow) => flow.appId === appId && (flow.screenIds ?? []).some((sid) => sid.includes(`-versions-${version}-`))).length;
    return { screens: walk(dir), flows };
  } catch {
    return {};
  }
}

/** The latest time anything in a folder was written, or `since` when nothing was. */
function newestWrite(dir: string, since: number): number {
  let newest = since;
  try {
    for (const entry of readdirSync(dir)) newest = Math.max(newest, statSync(join(dir, entry)).mtimeMs);
  } catch {
    // No folder yet.
  }
  return newest;
}

function freeBytes(): number | null {
  try {
    const stats = statfsSync(inspirationsDataDir());
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}

/** Keeps the Mac awake while a batch runs (caffeinate), and lets it sleep again after. */
function keepAwake(on: boolean) {
  if (process.platform !== 'darwin') return;
  if (on && !runner.awake) {
    try {
      runner.awake = spawn('caffeinate', ['-i', '-m', '-s'], { stdio: 'ignore' });
      runner.awake.on('exit', () => {
        runner.awake = null;
      });
    } catch {
      runner.awake = null;
    }
  }
  if (!on && runner.awake) {
    runner.awake.kill();
    runner.awake = null;
  }
}

/** Adds a finished review's usage (Claude Code's JSON result) to the app's total, and logs it. */
function recordUsage(item: BatchItem, stdout: string) {
  let result: { usage?: Record<string, number>; modelUsage?: Record<string, Record<string, number>>; num_turns?: number; total_cost_usd?: number } | null = null;
  try {
    result = JSON.parse(stdout.trim().split('\n').filter(Boolean).at(-1) ?? '');
  } catch {
    return;
  }
  // modelUsage counts the whole run, the agents it started too; usage is the main agent's alone.
  const models = Object.values(result?.modelUsage ?? {});
  const sum = (key: string) => models.reduce((n, entry) => n + (entry[key] ?? 0), 0);
  const usage = result?.usage ?? {};
  const input = models.length ? sum('inputTokens') : usage.input_tokens ?? 0;
  const cached = models.length ? sum('cacheReadInputTokens') + sum('cacheCreationInputTokens') : (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
  const output = models.length ? sum('outputTokens') : usage.output_tokens ?? 0;
  const before = item.usage ?? { tokens: 0, outputTokens: 0, cachedTokens: 0, turns: 0, costUsd: 0, reviews: 0 };
  item.usage = {
    tokens: before.tokens + input + cached + output,
    outputTokens: before.outputTokens + output,
    cachedTokens: before.cachedTokens + cached,
    turns: before.turns + (result?.num_turns ?? 0),
    costUsd: Math.round((before.costUsd + (result?.total_cost_usd ?? 0)) * 100) / 100,
    reviews: before.reviews + 1,
  };
  logLine(`${item.title}: review usage — ${Math.round((input + cached + output) / 1000)}k tokens (${Math.round(cached / 1000)}k cached, ${Math.round(output / 1000)}k written), ${result?.num_turns ?? '?'} turns, about $${(result?.total_cost_usd ?? 0).toFixed(2)} at API prices`);
}

/** When the limit message says usage comes back ("resets 3:50am"), a minute after that; else null. */
function resetTime(output: string): number | null {
  const match = output.match(/resets\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) return null;
  let hour = Number(match[1]) % 12;
  if ((match[3] ?? '').toLowerCase() === 'pm' || (!match[3] && Number(match[1]) > 12)) hour += 12;
  if (!match[3] && Number(match[1]) === 12) hour = 12;
  const at = new Date();
  at.setHours(hour, Number(match[2] ?? 0) + 1, 0, 0);
  if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
  return at.getTime();
}

function alive(pid: number | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** A line in batches/batch.log, to see afterwards what the queue did. */
function logLine(text: string) {
  try {
    mkdirSync(batchesDir(), { recursive: true });
    appendFileSync(join(batchesDir(), 'batch.log'), `${new Date().toISOString()} ${text}\n`);
  } catch {
    // The log is a nicety.
  }
}

/** A system notification on this Mac. */
function notify(title: string, message: string) {
  if (process.platform !== 'darwin') return;
  const quote = (text: string) => `"${text.replace(/["\\]/g, '').slice(0, 180)}"`;
  try {
    spawn('osascript', ['-e', `display notification ${quote(message)} with title ${quote(`Motvin — ${title}`)}`], { stdio: 'ignore' }).unref();
  } catch {
    // Notifications are a nicety.
  }
}
