import { NextResponse } from 'next/server';
import { askGuide } from '@/lib/server/guide';

/**
 * GET /api/search-box?scope=ios — what the search box shows on opening; &q=pricing — what the words find. Answered
 * by the backend beside the library (/api/guide/search-box); the browser only ever receives these small answers.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q');
  if (q !== null && q.length > 120) return NextResponse.json({ error: 'query too long' }, { status: 400 });
  const params = new URLSearchParams();
  const scope = searchParams.get('scope');
  if (scope) params.set('scope', scope);
  if (q !== null) params.set('q', q);
  const { status, body } = await askGuide(`search-box?${params}`);
  return NextResponse.json(body, { status, headers: status === 200 ? { 'Cache-Control': 'private, max-age=30' } : undefined });
}
