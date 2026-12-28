/**
 * Automatic Google Drive backup, and what the connection looks like right now.
 *
 * Kept apart from `google.ts` (which loads Firebase) so every Studio page can watch for changes cheaply: Firebase
 * only loads when a backup actually runs. A backup starts a short quiet spell after files change (or a couple of
 * minutes into non-stop editing), and only while Google's access key is still good: a browser can't open Google's
 * window without a click, so when the key runs out the backup pauses until "Back up to Drive now" is pressed.
 */

import { onFilesChange } from './files';

/** Which Google account a Motvin account connected Drive to, and the backup's times. No key in it. */
export type DriveLink = {
  owner: string;
  email: string;
  /** Back up by itself after changes; on unless turned off. */
  auto?: boolean;
  /** When the last good backup started. */
  last?: number;
  /** When a file last changed. */
  changedAt?: number;
  /** Connected once through Motvin's server, which renews Drive access by itself (no hourly Google window). */
  server?: boolean;
  /** The files the last sync sent from here: one of them gone here now was deleted here, so Drive's copy isn't brought back. */
  known?: string[];
};
/** Google's access key, good for about an hour; shared by this browser's tabs. */
export type DriveToken = { value: string; email: string; owner: string; expires: number };

export type DriveState = {
  account: string | null;
  /** Kept connected by Motvin's server, on every computer. */
  server: boolean;
  auto: boolean;
  last: number | null;
  /** Files changed since the last backup. */
  pending: boolean;
  phase: 'idle' | 'saving' | 'paused' | 'error';
  error: string | null;
};

const LINK_KEY = 'mvs-drive-account';
const TOKEN_KEY = 'mvs-drive-token';
/** Wait this long after the last change, so a burst of edits makes one backup. */
const QUIET = 15_000;
/** But never wait longer than this while editing goes on. */
const MAX_WAIT = 120_000;

/* ------------------------------------------------------------ stored values */

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export function readLink(): DriveLink | null {
  const v = read<DriveLink>(LINK_KEY);
  return v && typeof v.owner === 'string' && typeof v.email === 'string' ? v : null;
}

/** Saves the link (a new one when `link` is whole), then tells every view. */
export function writeLink(patch: Partial<DriveLink>) {
  const next = { ...readLink(), ...patch };
  if (typeof next.owner !== 'string' || typeof next.email !== 'string') return;
  try {
    localStorage.setItem(LINK_KEY, JSON.stringify(next));
  } catch {
    /* no storage: nothing kept */
  }
  emit();
}

export function readToken(owner?: string): DriveToken | null {
  const v = read<DriveToken>(TOKEN_KEY);
  if (!v || typeof v.value !== 'string' || !(v.expires > Date.now())) return null;
  return !owner || v.owner === owner ? v : null;
}

export function saveToken(token: DriveToken) {
  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
  } catch {
    /* no storage: this backup only */
  }
}

export function forgetToken() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY); // where earlier versions kept it
  } catch {
    /* nothing kept */
  }
}

/** Disconnect: the key, the link and any waiting backup go. */
export function forgetDrive() {
  forgetToken();
  try {
    localStorage.removeItem(LINK_KEY);
  } catch {
    /* nothing kept */
  }
  clearTimeout(timer);
  timer = undefined;
  setPhase('idle');
}

/** A sync that sent `sent` (file ids), started at `startedAt`, went through. */
export function markBackedUp(owner: string, startedAt: number, sent: string[]) {
  const link = readLink();
  if (link?.owner === owner) writeLink({ last: startedAt, known: sent });
  setPhase('idle');
}

/* ------------------------------------------------------------ live state */

let phase: DriveState['phase'] = 'idle';
let error: string | null = null;
const subs = new Set<() => void>();
let snap: { key: string; value: DriveState } | null = null;

function emit() {
  snap = null;
  subs.forEach((f) => f());
}

function setPhase(next: DriveState['phase'], message: string | null = null) {
  phase = next;
  error = message;
  emit();
}

const onStorage = (e: StorageEvent) => {
  if (e.key === LINK_KEY || e.key === TOKEN_KEY) emit();
};

/** For `useSyncExternalStore`: changes here and in this browser's other tabs. */
export function subscribeDrive(listener: () => void): () => void {
  subs.add(listener);
  if (subs.size === 1) window.addEventListener('storage', onStorage);
  return () => {
    subs.delete(listener);
    if (!subs.size) window.removeEventListener('storage', onStorage);
  };
}

const NONE: DriveState = { account: null, server: false, auto: false, last: null, pending: false, phase: 'idle', error: null };
export const driveStateOnServer = (): DriveState => NONE;

export function driveState(owner: string): DriveState {
  const link = readLink();
  const mine = link?.owner === owner ? link : null;
  if (!mine) return NONE;
  const key = JSON.stringify([owner, mine, phase, error]);
  if (snap?.key === key) return snap.value;
  const value: DriveState = {
    account: mine.email,
    server: Boolean(mine.server),
    auto: mine.auto !== false,
    last: mine.last ?? null,
    pending: (mine.changedAt ?? 0) > (mine.last ?? 0),
    phase,
    error,
  };
  snap = { key, value };
  return value;
}

/** Turns automatic backup on or off; on backs up what's waiting. */
export function setAutoBackup(owner: string, on: boolean) {
  if (readLink()?.owner !== owner) return;
  writeLink({ auto: on });
  if (on) schedule(owner, 1000);
  else {
    clearTimeout(timer);
    timer = undefined;
    if (phase === 'paused') setPhase('idle');
  }
}

/* ------------------------------------------------------------ the backup */

let engine: { owner: string; users: number; off: () => void } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let waitingSince = 0;

/** Watches this Motvin account's files and backs them up to Drive when connected. Returns the stop. */
export function startAutoBackup(owner: string): () => void {
  if (engine && engine.owner !== owner) {
    engine.off();
    engine = null;
  }
  if (!engine) {
    const offFiles = onFilesChange(() => {
      if (readLink()?.owner !== owner) return;
      writeLink({ changedAt: Date.now() });
      schedule(owner, QUIET);
    });
    engine = {
      owner,
      users: 0,
      off: () => {
        offFiles();
        clearTimeout(timer);
        timer = undefined;
        waitingSince = 0;
      },
    };
    // Opening Studio syncs: changes left from last time go up, and other computers' changes come down
    // (not on every page change: only when the last sync was a while ago).
    const s = driveState(owner);
    if (s.pending || Date.now() - (s.last ?? 0) > 120_000) schedule(owner, 3000, true);
    void checkServer(owner);
  }
  const mine = engine;
  mine.users++;
  return () => {
    if (engine !== mine || --mine.users > 0) return;
    mine.off();
    engine = null;
  };
}

/** Accounts whose connect-once state was asked of Motvin's server since this page loaded. */
const checked = new Set<string>();
/** …and answered (or not set up), so "not connected" is really not connected. */
const answered = new Set<string>();

/** Whether this page already knows if the account's Drive is connected (the server was asked). */
export function driveKnown(owner: string): boolean {
  return answered.has(owner);
}

/**
 * Connect once, every computer: Drive connected through Motvin's server shows up here by itself (and syncs your
 * files in), and one disconnected on another computer goes here too. Asked once per page load.
 */
async function checkServer(owner: string) {
  if (checked.has(owner)) return;
  checked.add(owner);
  try {
    const { driveServerStatus } = await import('./driveServer');
    const asked = Date.now();
    const status = await driveServerStatus();
    if (!status.configured) {
      answered.add(owner);
      emit();
      return;
    }
    const link = readLink();
    const mine = link?.owner === owner ? link : null;
    if (status.connected && status.email && !mine) {
      writeLink({ owner, email: status.email, server: true, auto: true, changedAt: Date.now() });
      schedule(owner, 500, true);
    } else if (status.connected && status.email && mine && (!mine.server || mine.email !== status.email)) {
      writeLink(
        mine.email === status.email ? { server: true } : { email: status.email, server: true, last: undefined, known: undefined, changedAt: Date.now() },
      );
    } else if (!status.connected && mine?.server && (mine.changedAt ?? 0) < asked) {
      // (A link made while asking, by signing in with Drive, is newer than this answer.)
      forgetDrive();
    }
    answered.add(owner);
    emit();
  } catch {
    checked.delete(owner); // offline or signed out: ask again next time
  }
}

let forced = false;

function schedule(owner: string, delay: number, force = false) {
  if (force) forced = true;
  const now = Date.now();
  if (!waitingSince) waitingSince = now;
  clearTimeout(timer);
  timer = setTimeout(
    () => {
      timer = undefined;
      waitingSince = 0;
      const force = forced;
      forced = false;
      void autoBackup(owner, force);
    },
    Math.max(1000, Math.min(delay, waitingSince + MAX_WAIT - now)),
  );
}

async function autoBackup(owner: string, force = false) {
  const ready = () => {
    const s = driveState(owner);
    return s.account && s.auto && (s.pending || force);
  };
  if (!ready()) return;
  if (!readToken(owner) && !driveState(owner).server) {
    if (driveState(owner).pending) setPhase('paused'); // a sync on opening needs no sign-in prompt
    return;
  }
  const run = async () => {
    if (!ready() || phase === 'saving') return; // another tab just did it
    force = false;
    setPhase('saving');
    try {
      const { backupToDrive } = await import('./google');
      await backupToDrive(owner, { silent: true });
    } catch (e) {
      // Disconnected (here or on another computer):
      if (!readLink()) setPhase('idle');
      else if (!readToken(owner) && !driveState(owner).server) setPhase('paused');
      else setPhase('error', (e as Error).message || 'Google Drive backup failed.');
      return;
    }
    if (ready()) schedule(owner, QUIET); // changed again while it ran
  };
  // One tab at a time; the others see the new backup time and skip.
  if (typeof navigator !== 'undefined' && navigator.locks)
    await navigator.locks.request('mvs-drive-backup', { ifAvailable: true }, (lock) => (lock ? run() : undefined));
  else await run();
}
