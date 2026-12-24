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
import { exportBackup, importBackup, type StudioFile } from './files';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'Motvin Studio';
const BACKUP_NAME = 'motvin-studio-backup.json';
const APP_NAME = 'motvin-studio-google';

let driveAuth: Auth | null = null;
let token: { value: string; email: string; expires: number } | null = null;

export const driveAvailable = isFirebaseConfigured;

/** The Google account Drive is connected to this session, if any. */
export function driveAccount(): string | null {
  return token && token.expires > Date.now() ? token.email : null;
}

/** Asks Google for Drive access (a popup) unless this session already has it. */
export async function connectDrive(): Promise<string> {
  if (token && token.expires > Date.now()) return token.value;
  if (!isFirebaseConfigured) throw new Error('Google sign-in is not set up for this site.');
  await ensureReady(); // the site's main Firebase app comes first
  if (!driveAuth) {
    const app = getApps().some((a) => a.name === APP_NAME) ? getApp(APP_NAME) : initializeApp(firebaseConfig, APP_NAME);
    driveAuth = initializeAuth(app, { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  }
  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_SCOPE);
  provider.setCustomParameters({ prompt: 'select_account' });
  let result;
  try {
    result = await signInWithPopup(driveAuth, provider);
  } catch (error) {
    const code = String((error as { code?: string })?.code ?? '');
    if (code.includes('popup-closed') || code.includes('cancelled')) throw new Error('Google Drive was not connected.');
    if (code.includes('popup-blocked')) throw new Error('Your browser blocked the Google window. Allow pop-ups for this site and try again.');
    throw new Error('Google Drive could not be connected. Try again.');
  }
  const accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if (!accessToken) throw new Error('Google did not give Drive access. Try again.');
  token = { value: accessToken, email: result.user.email ?? 'Google account', expires: Date.now() + 50 * 60_000 };
  return accessToken;
}

export function disconnectDrive() {
  token = null;
  void driveAuth?.signOut();
}

async function drive(path: string, init: RequestInit = {}): Promise<Response> {
  const access = await connectDrive();
  const res = await fetch(`https://www.googleapis.com${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${access}` },
  });
  if (res.status === 401) token = null;
  if (!res.ok) throw new Error(res.status === 401 ? 'Google Drive access ran out. Connect again.' : `Google Drive said no (${res.status}).`);
  return res;
}

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function findOne(query: string): Promise<{ id: string; name: string; webViewLink?: string } | null> {
  const res = await drive(`/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,webViewLink)&pageSize=1&spaces=drive`);
  const { files } = (await res.json()) as { files: { id: string; name: string; webViewLink?: string }[] };
  return files[0] ?? null;
}

async function studioFolder(): Promise<string> {
  const found = await findOne(`name = '${q(FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  if (found) return found.id;
  const res = await drive('/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
  });
  return ((await res.json()) as { id: string }).id;
}

/** Creates a file in the Motvin Studio folder, or replaces the one with `replaceId`. */
async function upload(name: string, mime: string, content: string, replaceId?: string): Promise<{ id: string; webViewLink?: string }> {
  const boundary = `mvs${Math.random().toString(36).slice(2)}`;
  const meta = replaceId ? { name } : { name, parents: [await studioFolder()] };
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n${content}\r\n--${boundary}--`;
  const res = await drive(`/upload/drive/v3/files${replaceId ? `/${replaceId}` : ''}?uploadType=multipart&fields=id,webViewLink`, {
    method: replaceId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return (await res.json()) as { id: string; webViewLink?: string };
}

/** Saves one icon to Drive as an SVG file. Returns its Drive link. */
export async function saveFileToDrive(file: StudioFile, svg: string): Promise<string | undefined> {
  const { webViewLink } = await upload(`${file.name}.svg`, 'image/svg+xml', svg);
  return webViewLink;
}

/** Writes (or updates) the backup of all your files in Drive. */
export async function backupToDrive(owner: string): Promise<{ files: number; link?: string }> {
  const backup = await exportBackup(owner);
  const folder = await studioFolder();
  const existing = await findOne(`name = '${q(BACKUP_NAME)}' and '${folder}' in parents and trashed = false`);
  const { webViewLink } = await upload(BACKUP_NAME, 'application/json', JSON.stringify(backup), existing?.id);
  return { files: backup.files.length, link: webViewLink };
}

/** Brings files back from the Drive backup; newer copies here are kept. */
export async function restoreFromDrive(owner: string): Promise<{ files: number; projects: number }> {
  const found = await findOne(`name = '${q(BACKUP_NAME)}' and trashed = false`);
  if (!found) throw new Error('No Motvin Studio backup in this Google Drive yet.');
  const res = await drive(`/drive/v3/files/${found.id}?alt=media`);
  return importBackup(owner, await res.json());
}
