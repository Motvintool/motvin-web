import { NextResponse } from 'next/server';
import { pageWebFonts, webFontsByIds, type FontFilter } from '@/lib/studio/fontCatalog';

const FILTERS: FontFilter[] = ['all', 'popular', 'google', 'variable'];
const CACHE = { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800' };

/** GET /api/fonts?q=&filter=&offset=&limit= — a page of the Logo studio's web fonts; ?ids=a,b asks for given ones. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  try {
    const ids = p.get('ids');
    if (ids !== null) {
      const list = ids
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^[a-z0-9-]{1,80}$/.test(s))
        .slice(0, 50);
      return NextResponse.json({ items: await webFontsByIds(list) }, { headers: CACHE });
    }
    const q = (p.get('q') ?? '').slice(0, 60);
    const filter = (FILTERS.includes(p.get('filter') as FontFilter) ? p.get('filter') : 'all') as FontFilter;
    const offset = Math.max(0, Math.min(10_000, Number(p.get('offset')) || 0));
    const limit = Math.max(1, Math.min(100, Number(p.get('limit')) || 60));
    return NextResponse.json(await pageWebFonts(q, filter, offset, limit), { headers: CACHE });
  } catch {
    return NextResponse.json({ error: 'Fonts are not available right now' }, { status: 502 });
  }
}
