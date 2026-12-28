import { getIdToken } from '@/lib/firebase/auth';

/**
 * Motvin's backend side of Studio's Google Drive ("connect once"): the server keeps Google's refresh token, so
 * Studio gets a fresh Drive key whenever it needs one, on any computer, without opening Google's window again.
 * Calls `/api/studio/drive` with the person's Firebase ID token. When the server has no Google client set up,
 * `status().configured` is false and Studio connects in the browser instead (asking again every hour).
 */

export type DriveServerStatus = { configured: boolean; connected: boolean; email: string | null; connected_at: number | null };
export type DriveServerKey = { access_token: string; expires_in: number; email: string };

/** A refusal from the server; `status` 410/404 mean Drive isn't connected (any more), 503 that connect-once is off. */
export class DriveServerError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The API's origin: where the Google window's answer comes from. */
export function apiOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (configured) return new URL(configured).origin;
  if (typeof window !== 'undefined') {
    const { hostname } = window.location;
    if (hostname === 'localhost' || hostname === '127.0.0.1') return 'http://localhost:3000';
  }
  return 'https://api.motvin.com';
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getIdToken();
  if (!token) throw new DriveServerError('Sign in again to use Google Drive.', 401);
  let res: Response;
  try {
    res = await fetch(`${apiOrigin()}/api/studio/drive${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
    });
  } catch {
    throw new DriveServerError('Motvin couldn’t be reached. Check your connection.', 0);
  }
  let payload: { success?: boolean; data?: T; message?: string | string[] } = {};
  try {
    payload = await res.json();
  } catch {
    // Non-JSON: the status below still explains it.
  }
  if (!res.ok || payload.success === false) {
    const message = Array.isArray(payload.message) ? payload.message.join(' ') : payload.message;
    throw new DriveServerError(message || `Request failed (${res.status})`, res.status);
  }
  return payload.data as T;
}

export const driveServerStatus = () => call<DriveServerStatus>('');
export const driveServerKey = () => call<DriveServerKey>('/token', { method: 'POST' });
export const driveServerDisconnect = () => call<{ disconnected: boolean }>('', { method: 'DELETE' });
export const driveServerStart = (hint?: string) =>
  call<{ url: string }>('/start', { method: 'POST', body: JSON.stringify({ origin: window.location.origin, ...(hint ? { hint } : {}) }) });
