import { fail, verifyAdmin } from '@/lib/server/adminAuth';
import { claudeCli, createReviewBatch, geminiCli } from '@/lib/server/batch';

/**
 * POST /api/crawler/batch/review — the AI review button, for one app or many: { platform, apps: [{ appId, title }] }
 * (or { platform, appId, title } for one). Reviews apps already in the library again, as one batch that starts at
 * their reviews; it shows in Agent Upload like any other. Apps already uploading or reviewing come back in `skipped`.
 */
export async function POST(request: Request) {
  const admin = await verifyAdmin(request);
  if (!admin) return fail('This account may not administer the library.', 403);
  const body = (await request.json().catch(() => null)) as { platform?: string; appId?: string; title?: string; apps?: Array<{ appId?: unknown; title?: unknown }> } | null;
  const platform = body?.platform === 'site' || body?.platform === 'webapp' || body?.platform === 'ios' ? body.platform : null;
  const raw = Array.isArray(body?.apps) ? body.apps : body?.appId ? [{ appId: body.appId, title: body.title }] : [];
  const apps = raw
    .filter((a): a is { appId: string; title?: unknown } => typeof a?.appId === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(a.appId))
    .map((a) => ({ appId: a.appId, title: String(a.title || a.appId).slice(0, 120) }))
    .filter((a, i, all) => all.findIndex((b) => b.appId === a.appId) === i)
    .slice(0, 200);
  if (!platform || !apps.length) return fail('An AI review needs the platform and at least one app.', 400);
  if (!claudeCli() && !geminiCli()) return fail('The AI review needs Claude Code on this computer.', 400);
  try {
    const { batch, skipped } = await createReviewBatch({ createdBy: admin.email, platform, apps });
    if (!batch) return fail(`Nothing to review: ${skipped.join('; ')}.`, 409);
    return Response.json({ success: true, batch, skipped }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return fail((error as Error).message, 409);
  }
}
