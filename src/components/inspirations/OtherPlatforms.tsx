'use client';

import { countOf } from '@/lib/inspirations/listing';
import Link from 'next/link';
import { inspirationsApi } from '@/lib/inspirations/api';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { searchResultsOn } from '@/lib/inspirations/searchResults';
import { siteTypeHint } from '@/lib/inspirations/siteMatch';
import type { SearchBoxWords } from '@/lib/inspirations/searchBoxTypes';
import { fetchBox } from '@/lib/inspirations/searchBoxClient';
import { AppleIcon, WebAppIcon, WebIcon } from './Icons';
import { useAsync } from './useAsync';

type Kind = 'ios' | 'webapp' | 'site';
const ICON = { ios: AppleIcon, webapp: WebAppIcon, site: WebIcon } as const;
const NAME = { ios: 'iOS', webapp: 'Web Apps', site: 'Sites' } as const;

/**
 * A search that found nothing on its own platform: where the same words do find something, one link each ("Footer
 * on Web Apps", "Footer on Sites · 15 sections mention it"), so an empty page is never a dead end. Only platforms
 * that have matches are listed, and none is mixed into the results — the same rows as the search box offers.
 */
export function OtherPlatforms({ query, on, text = false }: { query: string; on: Kind; text?: boolean }) {
  const q = query.trim();
  const others = (['ios', 'webapp', 'site'] as const).filter((kind) => kind !== on);
  const { data } = useAsync(async () => {
    if (!q) return [];
    const rows = await Promise.all(
      others.map(async (kind): Promise<{ kind: Kind; hint: string; href: string } | null> => {
        if (kind === 'site') {
          if (text) {
            const found = await inspirationsApi.search(q, 'text', undefined, { limit: 1 }, { platform: 'site' }).catch(() => null);
            return found?.total ? { kind, hint: `${countOf(found.total, 'section shows', 'sections show')} it`, href: `${INSPIRATIONS_ROUTES.sites}?platform=web&tab=sections&text=${encodeURIComponent(q)}` } : null;
          }
          // What the words find on Sites, from the server (the search box's own answer, searchBox.ts).
          const found = (await fetchBox<SearchBoxWords>(on, q))?.site;
          if (!found) return null;
          const one = found.sites.length === 1 ? found.sites[0] : null;
          if (one) return { kind, hint: `${one.app.name}’s site · ${countOf(one.pages, 'page', 'pages')}`, href: INSPIRATIONS_ROUTES.app(one.app, 'site') };
          if (found.sites.length > 1) return { kind, hint: `${found.sites.length} sites`, href: `${INSPIRATIONS_ROUTES.sites}?platform=web&q=${encodeURIComponent(q)}` };
          if (found.typed) return { kind, ...siteTypeHint(found.typed, INSPIRATIONS_ROUTES.sites) };
          if (!found.pages && !found.sections) return null;
          const hint = `${[found.pages && `${countOf(found.pages, 'page', 'pages')}`, found.sections && `${countOf(found.sections, 'section', 'sections')}`].filter(Boolean).join(', ')} mention it`;
          return { kind, hint, href: `${INSPIRATIONS_ROUTES.sites}?platform=web${found.pages ? '' : '&tab=sections'}&q=${encodeURIComponent(q)}` };
        }
        const unit = (n: number) => `${n} ${kind === 'ios' ? 'iOS' : 'Web App'} ${n === 1 ? 'screen' : 'screens'}`;
        if (text) {
          const found = await inspirationsApi.search(q, 'text', undefined, { limit: 1 }, { platform: kind }).catch(() => null);
          return found?.total ? { kind, hint: unit(found.total), href: `${INSPIRATIONS_ROUTES.searchFor(q, 'text')}&platform=${kind === 'ios' ? 'ios' : 'web'}` } : null;
        }
        // Where the search lands there, and the number that page shows (searchResults.ts, as the search box counts).
        const there = await searchResultsOn(q, kind).catch(() => null);
        return there?.screens ? { kind, hint: unit(there.screens), href: there.href } : null;
      }),
    );
    return rows.filter((row): row is NonNullable<typeof row> => Boolean(row));
  }, `other-platforms:${on}:${text ? 'text' : 'all'}:${q}`);

  if (!data?.length) return null;
  const named = `${q.charAt(0).toUpperCase()}${q.slice(1)}`;
  return (
    <div className="ins-other-platforms" aria-label="Found on other platforms">
      <p className="ins-other-platforms-title">Found on other platforms</p>
      <div className="ins-other-platforms-list">
        {data.map(({ kind, hint, href }) => {
          const Icon = ICON[kind];
          return (
            <Link key={kind} href={href} className="ins-other-platforms-item">
              <span className="ins-other-platforms-mark" aria-hidden>
                <Icon size={18} {...(kind === 'ios' && { viewBox: '1.5 3.92 21 21', style: { overflow: 'visible' } })} />
              </span>
              <span>
                <strong>{named} on {NAME[kind]}</strong>
                <small>{hint}</small>
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
