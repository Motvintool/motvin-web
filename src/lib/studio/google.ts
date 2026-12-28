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
import { forgetDrive, forgetToken, markBackedUp, readLink, readToken, saveToken, writeLink } from './driveSync';
import { exportBackup, fileIds, importBackup, type StudioBackup, type StudioFile } from './files';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'Motvin Studio';
const BACKUP_NAME = 'motvin-studio-backup.json';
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
      : { owner, email, server: true, auto: true, last: undefined, known: undefined, changedAt: Date.now() },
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
    writeLink(link?.owner === who && link.email === email ? {} : { owner: who, email, auto: true, last: undefined, changedAt: Date.now() });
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

async function drive(key: string, path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`https://www.googleapis.com${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${key}` },
  });
  if (res.ok) return res;
  if (res.status === 401) {
    forgetToken();
    throw new Error('Google Drive access ran out. Try again.');
  }
  throw new Error(await driveError(res));
}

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
  if (/rateLimit|userRateLimit|quota/i.test(reason)) return 'Google Drive is busy. Try again in a minute.';
  if (/storageQuotaExceeded/i.test(reason)) return 'Your Google Drive is full.';
  return message ? `Google Drive said no: ${message}` : `Google Drive said no (${res.status}).`;
}

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function findOne(key: string, query: string): Promise<{ id: string; name: string; webViewLink?: string } | null> {
  const res = await drive(key, `/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,webViewLink)&pageSize=1&spaces=drive`);
  const { files } = (await res.json()) as { files: { id: string; name: string; webViewLink?: string }[] };
  return files[0] ?? null;
}

async function studioFolder(key: string): Promise<string> {
  const found = await findOne(key, `name = '${q(FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  if (found) return found.id;
  const res = await drive(key, '/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
  });
  return ((await res.json()) as { id: string }).id;
}

/** Creates a file in the Motvin Studio folder, or replaces the one with `replaceId`. */
async function upload(key: string, name: string, mime: string, content: string, replaceId?: string): Promise<{ id: string; webViewLink?: string }> {
  const boundary = `mvs${Math.random().toString(36).slice(2)}`;
  const meta = replaceId ? { name } : { name, parents: [await studioFolder(key)] };
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n${content}\r\n--${boundary}--`;
  const res = await drive(key, `/upload/drive/v3/files${replaceId ? `/${replaceId}` : ''}?uploadType=multipart&fields=id,webViewLink`, {
    method: replaceId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return (await res.json()) as { id: string; webViewLink?: string };
}

/** Saves one icon to Drive as an SVG file. Returns its Drive link. */
export async function saveFileToDrive(file: StudioFile, svg: string): Promise<string | undefined> {
  const { webViewLink } = await upload(await access(undefined), `${file.name}.svg`, 'image/svg+xml', svg);
  return webViewLink;
}

/**
 * Syncs with the backup in Drive: first brings in what's newer there (files from your other computers), leaving out
 * files deleted here since the last sync, then writes everything here back up. `pulled` counts files brought in.
 */
export async function backupToDrive(owner: string, { silent = false } = {}): Promise<{ files: number; pulled: number; link?: string }> {
  const key = await access(owner, silent);
  const folder = await studioFolder(key);
  const existing = await findOne(key, `name = '${q(BACKUP_NAME)}' and '${folder}' in parents and trashed = false`);
  let pulled = 0;
  if (existing) {
    const remote = (await (await drive(key, `/drive/v3/files/${existing.id}?alt=media`)).json()) as StudioBackup;
    const here = await fileIds(owner);
    const link = readLink();
    // Gone here but sent last time: deleted here. With nothing here at all, bring everything back instead of emptying Drive.
    const known = new Set(here.size && link?.owner === owner ? (link.known ?? []) : []);
    const files = Array.isArray(remote?.files) ? remote.files.filter((f) => here.has(f.id) || !known.has(f.id)) : [];
    pulled = (await importBackup(owner, { ...remote, files })).files;
  }
  const startedAt = Date.now();
  const backup = await exportBackup(owner);
  const { webViewLink } = await upload(key, BACKUP_NAME, 'application/json', JSON.stringify(backup), existing?.id);
  markBackedUp(
    owner,
    startedAt,
    backup.files.map((f) => f.id),
  );
  return { files: backup.files.length, pulled, link: webViewLink };
}

/** Brings files back from the Drive backup; newer copies here are kept. */
export async function restoreFromDrive(owner: string): Promise<{ files: number; projects: number }> {
  const key = await access(owner);
  const found = await findOne(key, `name = '${q(BACKUP_NAME)}' and trashed = false`);
  if (!found) throw new Error('No Motvin Studio backup in this Google Drive yet.');
  const res = await drive(key, `/drive/v3/files/${found.id}?alt=media`);
  return importBackup(owner, await res.json());
}
