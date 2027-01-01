/**
 * Moving Studio files out of this browser: Google Drive.
 *
 * Drive: asks Google for the narrow `drive.file` permission (the app can only
 * see files it made itself) through a separate, in-memory Firebase sign-in, so
 * it works the same whether you signed in to Motvin with Google or email, and
 * never changes your Motvin session. Files go into a "Motvin Studio" folder.
 */

import { getApp, getApps, initializeApp } from 'firebase/app';
import { browserPopupRedirectResolver, GoogleAuthProvider, inMemoryPersistence, initializeAuth, signInWithPopup, type Auth } from 'firebase/auth';
import { ensureReady } from '@/lib/firebase/auth';
import { firebaseConfig, isFirebaseConfigured } from '@/lib/firebase/config';
import { apiOrigin, driveServerDisconnect, DriveServerError, driveServerKey, driveServerStart, driveServerStatus } from './driveServer';
import { driveDue, forgetDrive, forgetToken, markBackedUp, readLink, readToken, saveToken, writeLink } from './driveSync';
import { forgetPlaces, PlaceGone, syncDrive, type DriveApi, type DriveItem } from './driveFiles';
import type { StudioFile } from './files';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'Motvin Studio';
const APP_NAME = 'motvin-studio-google';

let driveAuth: Auth | null = null;
/** Google gave a key without Drive in it (its box was left unticked): the next window asks for it again. */
let askAgain = false;

export const driveAvailable = isFirebaseConfigured;

/** The Google account this Motvin account connected Drive to in this browser, if any (stays after a refresh). */
export function driveAccount(owner: string): string | null {
  const link = readLink();
  return link?.owner === owner ? link.email : null;
}

/** A fresh key from Motvin's server (connect-once), kept for this browser's tabs. */
async function serverKey(owner: string): Promise<string> {
  const key = await driveServerKey();
  saveToken({ value: key.access_token, email: key.email, owner, expires: Date.now() + Math.max(60, key.expires_in - 300) * 1000 });
  return key.access_token;
}

/** Drive isn't connected on the server any more (disconnected elsewhere, or taken back at Google). */
const gone = (e: unknown) => e instanceof DriveServerError && (e.status === 404 || e.status === 410);

/**
 * Connect once: Google's window, run by Motvin's server, which keeps Drive connected from then on (every computer
 * you sign in on). Returns the key, or null when the server can't do it (not set up), so the browser connects instead.
 */
async function connectViaServer(owner: string, hint: string | null): Promise<string | null> {
  let url: string;
  try {
    ({ url } = await driveServerStart(hint ?? undefined));
  } catch (e) {
    if (e instanceof DriveServerError && (e.status === 503 || e.status === 0 || e.status === 404)) return null;
    throw e;
  }
  const opened = Date.now();
  const win = window.open(url, 'motvin-drive', 'popup,width=520,height=680');
  if (!win) throw new Error('Your browser blocked the Google window. Allow pop-ups for this site and try again.');
  const answer = await new Promise<{ ok: boolean; email?: string; error?: string }>((resolve) => {
    let settled = false;
    const done = (value: { ok: boolean; email?: string; error?: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      clearInterval(poll);
      clearTimeout(limit);
      resolve(value);
    };
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string; ok?: boolean; email?: string; error?: string } | null;
      if (e.origin === apiOrigin() && data?.type === 'motvin-drive') done({ ok: Boolean(data.ok), email: data.email, error: data.error });
    };
    // The server is the truth: if the window can't send its answer back, asking the server still finds it.
    let checks = 0;
    const poll = setInterval(() => {
      checks++;
      const closed = win.closed;
      if (!closed && checks % 2) return; // every 3 s while open; right away once it closes
      void driveServerStatus()
        .then((s) => {
          if (s.connected && (s.connected_at ?? 0) >= opened - 5_000) done({ ok: true, email: s.email ?? undefined });
          else if (closed) done({ ok: false, error: 'Google Drive was not connected.' });
        })
        .catch(() => closed && done({ ok: false, error: 'Google Drive was not connected.' }));
    }, 1500);
    const limit = setTimeout(() => done({ ok: false, error: 'Google Drive was not connected. Try again.' }), 10 * 60_000);
    window.addEventListener('message', onMessage);
  });
  if (!answer.ok) throw new Error(answer.error || 'Google Drive was not connected.');
  const key = await serverKey(owner);
  const email = answer.email ?? readToken(owner)?.email ?? 'Google account';
  const link = readLink();
  writeLink(
    link?.owner === owner && link.email === email
      ? { server: true }
      : { owner, email, server: true, auto: true, last: undefined, sent: 0, seen: undefined, later: undefined, changedAt: Date.now() },
  );
  return key;
}

/**
 * Drive access: the key this browser already has, a fresh one from Motvin's server (connected once), or Google's
 * window (Connect). Without the server, Google's window comes back about every hour; it goes straight to the same
 * Google account and closes itself.
 */
export async function connectDrive(owner?: string): Promise<string> {
  const link = readLink();
  const who = owner ?? link?.owner;
  const live = readToken(who);
  if (live) return live.value;
  if (who && link?.server && link.owner === who) {
    try {
      return await serverKey(who);
    } catch (e) {
      if (!gone(e)) throw e;
      forgetDrive(); // disconnected elsewhere: connect again below
    }
  }
  if (who) {
    const key = await connectViaServer(who, link?.owner === who ? link.email : null);
    if (key) return key;
  }
  if (!isFirebaseConfigured) throw new Error('Google sign-in is not set up for this site.');
  await ensureReady(); // the site's main Firebase app comes first
  if (!driveAuth) {
    const app = getApps().some((a) => a.name === APP_NAME) ? getApp(APP_NAME) : initializeApp(firebaseConfig, APP_NAME);
    driveAuth = initializeAuth(app, { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  }
  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_SCOPE);
  const hint = link && link.owner === who ? link.email : null;
  provider.setCustomParameters(
    askAgain ? { prompt: 'consent', ...(hint ? { login_hint: hint } : {}) } : hint ? { login_hint: hint } : { prompt: 'select_account' },
  );
  let result;
  try {
    result = await signInWithPopup(driveAuth, provider);
  } catch (error) {
    const code = String((error as { code?: string })?.code ?? '');
    if (code.includes('popup-closed') || code.includes('cancelled')) throw new Error('Google Drive was not connected.');
    if (code.includes('popup-blocked')) throw new Error('Your browser blocked the Google window. Allow pop-ups for this site and try again.');
    throw new Error('Google Drive could not be connected. Try again.');
  }
  askAgain = false;
  const accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if (!accessToken) throw new Error('Google did not give Drive access. Try again.');
  const email = result.user.email ?? 'Google account';
  if (who) {
    saveToken({ value: accessToken, email, owner: who, expires: Date.now() + 50 * 60_000 });
    // A new or different Google account starts fresh; the same one keeps its backup times and choice.
    writeLink(
      link?.owner === who && link.email === email
        ? {}
        : { owner: who, email, auto: true, last: undefined, sent: 0, seen: undefined, later: undefined, changedAt: Date.now() },
    );
  }
  return accessToken;
}

/** Disconnects Drive here and, when connected once through Motvin, on every computer (Google cancels the access). */
export async function disconnectDrive(owner: string) {
  const link = readLink();
  if (link?.server && link.owner === owner) {
    try {
      await driveServerDisconnect();
    } catch (e) {
      if (!gone(e)) throw new Error('Google Drive couldn’t be disconnected. Try again.');
    }
  }
  forgetDrive();
  forgetPlaces(owner);
  void driveAuth?.signOut();
}

/**
 * The key for one sync: `silent` never opens Google's window (it can't without a click), but a connection kept by
 * Motvin's server renews by itself.
 */
async function access(owner: string | undefined, silent = false): Promise<string> {
  if (!silent) return connectDrive(owner);
  const live = readToken(owner);
  if (live) return live.value;
  const link = readLink();
  if (owner && link?.server && link.owner === owner) {
    try {
      return await serverKey(owner);
    } catch (e) {
      if (gone(e)) {
        forgetDrive();
        throw new Error('Google Drive was disconnected. Connect it again.');
      }
      throw e;
    }
  }
  throw new Error('Google Drive needs you to sign in again.');
}

/** Drive access for one sync: a key that runs out halfway is renewed when Motvin's server can. */
type Key = { value: string; renew?: () => Promise<string> };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Google is busy, or the internet hiccuped: again after 1, 2, 4… seconds (with a bit of chance, as Google asks). */
const TRIES = 5;

async function drive(key: Key, address: string, init: RequestInit = {}): Promise<Response> {
  const url = address.startsWith('https:') ? address : `https://www.googleapis.com${address}`;
  let renewed = false;
  for (let n = 0; ; n++) {
    let res: Response | null = null;
    try {
      res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${key.value}` } });
    } catch {
      if (n >= TRIES || navigator.onLine === false) throw new Error('Google Drive couldn’t be reached. Your work is saved here and syncs when you’re online.');
    }
    if (res?.ok) return res;
    if (res?.status === 401) {
      forgetToken();
      if (!key.renew || renewed) throw new Error('Google Drive access ran out. Try again.');
      renewed = true;
      key.value = await key.renew();
      continue;
    }
    if (res && (n >= TRIES || !(await busy(res)))) {
      if (res.status === 404) throw new NotFound();
      throw new Error(await driveError(res));
    }
    await wait(Math.min(32_000, 1000 * 2 ** n) + Math.random() * 1000);
  }
}
class NotFound extends Error {}
async function busy(res: Response): Promise<boolean> {
  if (res.status === 429 || res.status >= 500) return true;
  return res.status === 403 && /rateLimitExceeded|userRateLimitExceeded/i.test(await res.clone().text());
}

/** A company's Google account whose admin allows no other apps. */
const BLOCKED = 'Your company blocks Google Drive for other apps. Ask its admin, or connect a personal Google account.';

/** Google's reason for a refusal, in plain words. */
async function driveError(res: Response): Promise<string> {
  let reason = '';
  let message = '';
  try {
    const body = (await res.json()) as { error?: { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } };
    reason = [...(body.error?.errors ?? []), ...(body.error?.details ?? [])].map((e) => e.reason ?? '').join(' ');
    message = body.error?.message ?? '';
  } catch {
    /* no body */
  }
  if (/insufficientPermissions|SCOPE_INSUFFICIENT/i.test(reason + message)) {
    // The Drive box was left unticked: forget this key so the next try shows Google's screen with it again.
    forgetToken();
    askAgain = true;
    return 'Google didn’t give access to Drive. Try again, and tick the Google Drive box on Google’s screen.';
  }
  if (/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(reason + message))
    return 'Google Drive isn’t turned on for Motvin yet. The site owner needs to enable the Google Drive API in Google Cloud.';
  if (/storageQuotaExceeded/i.test(reason)) return 'Your Google Drive is full. Your work is still saved in this browser.';
  if (/domainPolicy|admin_policy/i.test(reason + message)) return BLOCKED;
  if (/rateLimit|quota/i.test(reason)) return 'Google Drive is busy. Try again in a minute.';
  return message ? `Google Drive said no: ${message}` : `Google Drive said no (${res.status}).`;
}

const FILE_FIELDS = 'id,name,md5Checksum,createdTime,webViewLink,appProperties';
/** Google takes up to 5 MB in one go; anything near that is sent its other way, for files of any size. */
const ONE_GO = 4_000_000;

/** Makes a file in Drive, or puts new contents in the one with `replaceId`. */
async function upload(key: Key, meta: object, data: Blob, replaceId?: string): Promise<DriveItem> {
  const method = replaceId ? 'PATCH' : 'POST';
  const path = (type: string) => `/upload/drive/v3/files${replaceId ? `/${replaceId}` : ''}?uploadType=${type}&fields=${FILE_FIELDS}`;
  const mime = data.type || 'application/octet-stream';
  if (data.size > ONE_GO) {
    // First Google gives an address for it, then the file goes there.
    const start = await drive(key, path('resumable'), {
      method,
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(data.size) },
      body: JSON.stringify(meta),
    });
    const to = start.headers.get('Location');
    if (to && new URL(to).origin === 'https://www.googleapis.com')
      return (await (await drive(key, to, { method: 'PUT', headers: { 'Content-Type': mime }, body: data })).json()) as DriveItem;
    // (No address to be read: try it in one go after all.)
  }
  const boundary = `mvs${Math.random().toString(36).slice(2)}`;
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`;
  const res = await drive(key, path('multipart'), {
    method,
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: new Blob([head, data, `\r\n--${boundary}--`]),
  });
  return (await res.json()) as DriveItem;
}

/** Google Drive, as the sync asks for it. */
function driveApi(key: Key): DriveApi {
  const orNull = <T>(e: unknown): T | null => {
    if (e instanceof NotFound) return null;
    throw e;
  };
  return {
    async find(query) {
      const found: DriveItem[] = [];
      let page = '';
      do {
        const res = await drive(
          key,
          `/drive/v3/files?q=${encodeURIComponent(query)}&fields=nextPageToken,files(${FILE_FIELDS})&orderBy=createdTime&pageSize=1000&spaces=drive${page && `&pageToken=${encodeURIComponent(page)}`}`,
        );
        const body = (await res.json()) as { files: DriveItem[]; nextPageToken?: string };
        found.push(...body.files);
        page = body.nextPageToken ?? '';
      } while (page);
      return found;
    },
    async about(id) {
      const res = await drive(key, `/drive/v3/files/${id}?fields=${FILE_FIELDS},trashed`).catch((e) => orNull<Response>(e));
      const item = res && ((await res.json()) as DriveItem & { trashed?: boolean });
      return item && !item.trashed ? item : null;
    },
    async read(id, part) {
      const headers = part ? { Range: `bytes=${part[0]}-${part[1] - 1}` } : undefined;
      const res = await drive(key, `/drive/v3/files/${id}?alt=media`, { headers }).catch((e) => orNull<Response>(e));
      const blob = res && (await res.blob());
      // (Answered with all of it: the part is cut out here.)
      return blob && part && res.status !== 206 ? blob.slice(part[0], part[1]) : blob;
    },
    async create(meta, data) {
      try {
        if (data) return await upload(key, meta, data);
        const res = await drive(key, `/drive/v3/files?fields=${FILE_FIELDS}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(meta),
        });
        return (await res.json()) as DriveItem;
      } catch (e) {
        throw e instanceof NotFound ? new PlaceGone() : e;
      }
    },
    replace: (id, data) =>
      upload(key, {}, data, id).catch((e) => {
        throw e instanceof NotFound ? new PlaceGone() : e;
      }),
    async change(id, meta, move) {
      const to = move ? `&addParents=${move.to}&removeParents=${move.from}` : '';
      await drive(key, `/drive/v3/files/${id}?fields=id${to}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(meta),
      }).catch((e) => orNull(e));
    },
    async remove(id) {
      // (keepalive: the old .mot still goes when the tab is closed right after a save)
      await drive(key, `/drive/v3/files/${id}`, { method: 'DELETE', keepalive: true }).catch((e) => orNull(e));
    },
  };
}

/** This account's Drive, to fetch one file someone opened: never opens Google's window. */
export async function openDrive(owner: string): Promise<DriveApi> {
  const key: Key = { value: await access(owner, true) };
  if (readLink()?.server) key.renew = () => serverKey(owner);
  return driveApi(key);
}

/** Saves one icon to Drive as an SVG file. Returns its Drive link. */
export async function saveFileToDrive(file: StudioFile, svg: string): Promise<string | undefined> {
  const api = driveApi({ value: await access(undefined) });
  const query = `name = '${FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const folder = (await api.find(query))[0] ?? (await api.create({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }));
  return (await api.create({ name: `${file.name}.svg`, parents: [folder.id] }, new Blob([svg], { type: 'image/svg+xml' }))).webViewLink;
}

/**
 * Syncs this account's files with its Google Drive, both ways (see driveFiles.ts). By itself (`silent`) it never opens
 * Google's window; asked for, it also looks every file up in Drive and puts back what went missing.
 */
export async function backupToDrive(
  owner: string,
  { silent = false, leaving = false, onListed }: { silent?: boolean; leaving?: boolean; onListed?: () => void } = {},
): Promise<{ files: number; pulled: number }> {
  const key: Key = { value: await access(owner, silent) };
  if (readLink()?.server) key.renew = () => serverKey(owner);
  const run = async () => {
    const everything = !silent || leaving;
    const r = await syncDrive(owner, driveApi(key), {
      seen: readLink()?.seen,
      pending: driveDue(owner, everything),
      stamp: () => readLink()?.changedAt ?? 0,
      everything,
      check: !silent,
      onListed,
    });
    markBackedUp(owner, r);
    await r.tidy; // (said to be synced already; the next one waits for it)
    return { files: r.files, pulled: r.pulled };
  };
  // (One at a time in this browser: "Sync now" waits for the one that's running.)
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('mvs-drive-sync', run) : run();
}
