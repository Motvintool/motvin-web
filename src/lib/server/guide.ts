import { inspirationsApi } from '@/lib/inspirations/api';
import { backendBase } from './adminAuth';

/**
 * The search box's and Motvin Buddy's answers come from the backend (/api/guide/*), which works them out beside the
 * library. This only forwards the ask and makes the pictures' paths full addresses for the browser.
 */
function withMediaUrls<T>(value: T): T {
  if (typeof value === 'string') return (value.startsWith('/api/inspirations/') ? inspirationsApi.mediaUrl(value) : value) as T;
  if (Array.isArray(value)) return value.map(withMediaUrls) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, withMediaUrls(v)])) as T;
  return value;
}

export async function askGuide(path: string, init?: RequestInit): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${backendBase()}/api/guide/${path}`, { cache: 'no-store', ...init }).catch(() => null);
  if (!res) return { status: 502, body: { error: 'library unreachable' } };
  const envelope = (await res.json().catch(() => null)) as { data?: unknown; message?: unknown } | null;
  if (!res.ok) return { status: res.status, body: { error: envelope?.message ?? 'failed' } };
  return { status: 200, body: withMediaUrls(envelope?.data ?? null) };
}
