import { NextResponse } from 'next/server';
import { askGuide } from '@/lib/server/guide';

/**
 * POST /api/buddy { text, context } — Motvin Buddy's answer, worked out by the backend beside the library
 * (/api/guide/buddy): neither the browser nor this server ever loads the whole library to chat.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { text?: unknown; context?: unknown } | null;
  const text = typeof body?.text === 'string' ? body.text.slice(0, 500) : '';
  if (!text.trim()) return NextResponse.json({ error: 'text required' }, { status: 400 });
  const { status, body: reply } = await askGuide('buddy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, context: body?.context ?? { app: null } }) });
  return NextResponse.json(reply, { status });
}
