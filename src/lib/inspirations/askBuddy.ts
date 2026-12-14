import type { NavContext, NavReply } from './guide-chatbot/navShared';

/**
 * Motvin Buddy's answer from the site's server (/api/buddy), which asks the backend: one small answer, never the
 * library. Used by the library's Buddy panel and the landing page's chat.
 */
export async function askBuddy(text: string, context: NavContext): Promise<NavReply> {
  const res = await fetch('/api/buddy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, context }),
  }).catch(() => null);
  if (!res?.ok) return { text: 'Sorry — I couldn’t reach the library just now. Try again in a moment.', targets: [], error: true };
  return (await res.json()) as NavReply;
}
