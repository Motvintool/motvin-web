/**
 * Automatic Google Drive backup, and what the connection looks like right now.
 *
 * Kept apart from `google.ts` (which loads Firebase) so every Studio page can watch for changes cheaply: Firebase
 * only loads when a backup actually runs. A backup starts a short quiet spell after files change (or a couple of
 * minutes into non-stop editing), and only while Google's access key is still good: a browser can't open Google's
 * window without a click, so when the key runs out the backup pauses until "Sync now" is pressed (one connected
 * through Motvin's server gets a new key by itself).
 */

import { isOld, OldStudioError, tellOld } from './browserStore';
import { onFilesChange } from './files';
import { isOnline } from './online';

/** Which Google account a Motvin account connected Drive to, and the backup's times. No key in it. */
export type DriveLink = {
  owner: string;
  email: string;
  /** Back up by itself after changes; on unless turned off. */
  auto?: boolean;
  /** When the last good sync was. */
  last?: number;
  /** When something last changed here (always going up, even if the clock is set back), and how much of that is in Drive. */
  changedAt?: number;
  sent?: number;
  /** Connected once through Motvin's server, which renews Drive access by itself (no hourly Google window). */
  server?: boolean;
  /** Drive's fingerprint of the backup as the last sync left it. */
  seen?: string;
  /** A very big file changed and goes up after this. */
  later?: number;
  /** Drive's list came down to this browser once: the files it names are here (some may still be arriving). */
  listed?: boolean;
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
  /** Drive's list came down to this browser once (a new computer's files are on the page, some maybe still arriving). */
  listed: boolean;
};

const LINK_KEY = 'mvs-drive-account';
const TOKEN_KEY = 'mvs-drive-token';
/** Wait this long after the last change, so a burst of edits makes one backup: a little longer when one just went. */
const quiet = () => (Date.now() - (readLink()?.last ?? 0) < 60_000 ? 15_000 : 5_000);
/** One click (a star, a name, the Trash) goes up right away; a few in a row go together. */
const CLICK = 1000;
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

/** A sync went through; `seen`: Drive's fingerprint of the list now. */
export function markBackedUp(owner: string, r: { sent: number; seen?: string; later?: number }) {
  const link = readLink();
  if (link?.owner === owner) writeLink({ last: Date.now(), sent: r.sent, seen: r.seen, later: r.later });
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

const NONE: DriveState = { account: null, server: false, auto: false, last: null, pending: false, phase: 'idle', error: null, listed: false };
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
    pending: unsent(mine) || Boolean(mine.later),
    phase,
    error,
    listed: Boolean(mine.listed),
  };
  snap = { key, value };
  return value;
}

/** Something of this account changed here, and waits to go up. */
export function noteChange(owner: string): boolean {
  const link = readLink();
  if (link?.owner !== owner) return false;
  writeLink({ changedAt: Math.max(Date.now(), (link.changedAt ?? 0) + 1) });
  return true;
}
const unsent = (link: DriveLink) => (link.changedAt ?? 0) > (link.sent ?? link.last ?? 0);

/** Whether something here is to go up now; a very big file that can wait only counts with `all`. */
export function driveDue(owner: string, all = false): boolean {
  const link = readLink();
  if (link?.owner !== owner) return false;
  return unsent(link) || Boolean(link.later && (all || Date.now() >= link.later));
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

/** ⌘S: what waits goes up now, a very big file too (not when automatic backup is off, or Drive isn't connected). */
export function syncNow(owner: string) {
  const s = driveState(owner);
  if (!s.account || !s.auto || !driveDue(owner, true)) return;
  clearTimeout(timer);
  timer = undefined;
  waitingSince = 0;
  clicked = true; // (one that's running already: right after it)
  void autoBackup(owner, false, true);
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
    // (Another tab's change is noted by that tab, and what Drive brought in is there already.)
    const offFiles = onFilesChange((from) => {
      if ((from !== 'click' && from !== 'drawing') || !noteChange(owner)) return;
      if (from === 'click') clicked = true;
      schedule(owner, clicked ? CLICK : quiet());
    });
    // Back on this tab, and every minute while it's in view: other computers' changes come down.
    const back = () => {
      const s = driveState(owner);
      if (!s.account) return;
      if (document.visibilityState === 'visible') {
        if (Date.now() - (s.last ?? 0) > 50_000) schedule(owner, 1000, true);
      } else if (s.pending) {
        // Leaving the tab: what's waiting goes up right away.
        clearTimeout(timer);
        timer = undefined;
        waitingSince = 0;
        void autoBackup(owner, true, true);
      }
    };
    const every = setInterval(back, 60_000);
    document.addEventListener('visibilitychange', back);
    // The internet is back: what waited goes up right away (and a page opened without it asks about Drive now).
    const online = () => {
      if (driveState(owner).account) schedule(owner, 1000, true);
      void checkServer(owner);
    };
    window.addEventListener('online', online);
    engine = {
      owner,
      users: 0,
      off: () => {
        offFiles();
        document.removeEventListener('visibilitychange', back);
        window.removeEventListener('online', online);
        clearInterval(every);
        clearTimeout(timer);
        // On to another Motvin page with something waiting: it goes now (another Studio page does it by itself).
        if (timer)
          setTimeout(() => {
            if (!engine) void autoBackup(owner, false, true);
          }, 500);
        timer = undefined;
        waitingSince = 0;
      },
    };
    // Opening Studio syncs: changes left from last time go up, and other computers' changes come down
    // (not on every page change: only when the last sync was a while ago).
    const s = driveState(owner);
    // (A browser that never synced is waiting on the loading screen for its files: right away.)
    if (s.pending || Date.now() - (s.last ?? 0) > 120_000) schedule(owner, s.last ? 3000 : 300, true);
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

/** Accounts Motvin's server answered for in this browser, ever: a refresh needn't wait for it again. */
const ASKED_KEY = 'mvs-drive-asked';
const askedBefore = () => {
  const v = read<string[]>(ASKED_KEY);
  return Array.isArray(v) ? v : [];
};
function setAnswered(owner: string) {
  answered.add(owner);
  try {
    const before = askedBefore();
    if (!before.includes(owner)) localStorage.setItem(ASKED_KEY, JSON.stringify([...before, owner]));
  } catch {
    /* no storage: asked again next time */
  }
}

/** Whether this browser was used with the account before (its files are here), so pages open without asking the server first. */
export function driveMet(owner: string): boolean {
  if (answered.has(owner)) return true;
  const link = readLink();
  return (link?.owner === owner && Boolean(link.last || link.listed)) || askedBefore().includes(owner);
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
      setAnswered(owner);
      emit();
      return;
    }
    const link = readLink();
    const mine = link?.owner === owner ? link : null;
    if (status.connected && status.email && !mine) {
      writeLink({ owner, email: status.email, server: true, auto: true, last: undefined, sent: 0, seen: undefined, later: undefined, changedAt: Date.now() });
      schedule(owner, 500, true);
    } else if (status.connected && status.email && mine && (!mine.server || mine.email !== status.email)) {
      writeLink(
        mine.email === status.email
          ? { server: true }
          : { email: status.email, server: true, last: undefined, sent: 0, seen: undefined, later: undefined, changedAt: Date.now() },
      );
    } else if (!status.connected && mine?.server && (mine.changedAt ?? 0) < asked) {
      // (A link made while asking, by signing in with Drive, is newer than this answer.)
      forgetDrive();
    }
    setAnswered(owner);
    emit();
  } catch {
    checked.delete(owner); // offline or signed out: ask again next time
  }
}

let forced = false;
/** A click waits to go up (drawing on meanwhile doesn't hold it back). */
let clicked = false;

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

async function autoBackup(owner: string, force = false, leaving = false) {
  if (isOld() || !isOnline()) return; // (waits for a reload, or for the internet)
  const ready = () => {
    const s = driveState(owner);
    return s.account && s.auto && (driveDue(owner, leaving) || force);
  };
  if (!ready()) return;
  if (!readToken(owner) && !driveState(owner).server) {
    if (driveState(owner).pending) setPhase('paused'); // a sync on opening needs no sign-in prompt
    return;
  }
  const run = async () => {
    if (!ready() || phase === 'saving') return; // another tab just did it
    force = false;
    clicked = false;
    // (Only looking for news from other computers isn't worth saying.)
    const saving = driveDue(owner, leaving);
    if (saving) setPhase('saving');
    try {
      const { backupToDrive } = await import('./google');
      await backupToDrive(owner, { silent: true, leaving, onListed: () => writeLink({ listed: true }) });
    } catch (e) {
      if (e instanceof OldStudioError) tellOld();
      // Disconnected (here or on another computer):
      if (e instanceof OldStudioError || !readLink()) setPhase('idle');
      else if (!readToken(owner) && !driveState(owner).server) setPhase('paused');
      else if (saving || !readLink()?.last) setPhase('error', (e as Error).message || 'Google Drive backup failed.'); // (a first sync too: the page waits on it)
      return;
    }
    leaving = false;
    if (ready()) schedule(owner, clicked ? CLICK : quiet()); // changed again while it ran
  };
  // One tab at a time; the others see the new backup time and skip.
  if (typeof navigator !== 'undefined' && navigator.locks)
    await navigator.locks.request('mvs-drive-backup', { ifAvailable: true }, (lock) => {
      if (lock) return run();
      if (clicked) schedule(owner, 2 * CLICK); // (another tab is at it: right after)
    });
  else await run();
}
