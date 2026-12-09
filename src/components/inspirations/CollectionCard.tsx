'use client';

import { countOf } from '@/lib/inspirations/listing';
import { inSection, isWebsiteItem, itemPlatforms, readSavedAppId } from '@/lib/inspirations/savedApps';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { browsedPlatforms } from '@/lib/inspirations/filters';
import { useState } from 'react';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { isDesktopPlatform, type App, type Collection, type SavedItemType } from '@/lib/inspirations/types';
import { AppLogo } from './AppLogo';
import { useToast } from './Toast';
import { inspirationsApi } from '@/lib/inspirations/api';
import { useAsync } from './useAsync';
import { useAskDeleteCollection } from './useDeleteCollection';
import { useLibrary } from './useLibrary';

/** How many kinds the count line names before "+N more". */
const SHOWN_KINDS = 2;

/**
 * Collection board tile: up to four cover screens, name, item count, and
 * inline rename/delete. Opens the saved view filtered to the collection.
 */
export function CollectionCard({ collection, apps }: { collection: Collection; apps: Map<string, App> }) {
  const { renameCollection } = useLibrary();
  const askDelete = useAskDeleteCollection();
  const { show } = useToast();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(collection.name);
  // The section's items only (Apps: iOS; Webs: the web), as the collection itself shows them.
  const section = browsedPlatforms(useSearchParams());
  const appPlatforms = new Map([...apps.values()].map((app) => [app.id, app.platforms]));
  const items = collection.items.filter((item) => inSection(item, section, appPlatforms));
  // Opening it keeps the section (Webs opens the collection's web side).
  const openHref = `${INSPIRATIONS_ROUTES.collections}?collection=${collection.id}${section.every(isDesktopPlatform) ? '&platform=web' : ''}`;
  const coverApps = items
    .filter((item) => item.type === 'app')
    // "claude@webapp": the app it names (saved on one of its platforms).
    .map((item) => apps.get(readSavedAppId(item.id).appId))
    .filter((app): app is App => Boolean(app))
    .slice(-3);
  const coverPositions = ['back', 'middle', 'front'].slice(-coverApps.length);
  const coverAppsByPosition = new Map(coverPositions.map((position, index) => [position, coverApps[index]]));
  // A site's saved full pages and sections are counted apart from app screens, each by its own name; which is
  // which comes from the site sections list (the Sites page's own request, so it is read once).
  const siteItems = items.filter((item) => isWebsiteItem(item, appPlatforms));
  // Which of its site items are sections: those items alone are asked for (never every site's sections).
  const siteIds = siteItems.map((item) => item.id);
  const { data: siteSections } = useAsync(
    () => (siteIds.length ? inspirationsApi.getScreens(siteIds).then((list) => list.filter((s) => s.site?.kind === 'section')) : Promise.resolve([])),
    `collection-site-items:${siteIds.join(',')}`,
  );
  const sectionIds = new Set((siteSections ?? []).map((s) => s.id));
  const sectionCount = siteItems.filter((item) => sectionIds.has(item.id)).length;
  const pageCount = siteSections ? siteItems.length - sectionCount : 0;
  // Under Webs, a saved site (Ramp) is counted as a Site, apart from the web apps ("1 Web App · 1 Site").
  const webSection = section.every(isDesktopPlatform);
  const isSite = (item: { type: string; id: string }) => {
    if (item.type !== 'app') return false;
    const of = itemPlatforms(item, appPlatforms);
    return of !== 'any' && of.length > 0 && of.every((platform) => platform === 'site');
  };
  const siteCount = items.filter(isSite).length;
  const counts = items.reduce<Record<SavedItemType, number>>(
    (total, item) => (isWebsiteItem(item, appPlatforms) || isSite(item) ? total : { ...total, [item.type]: total[item.type] + 1 }),
    { screen: 0, app: 0, flow: 0, pattern: 0, component: 0, icon: 0, storeShots: 0 },
  );
  // Every kind saved, by count. An empty collection says so ("0 Apps · 0 Screens · 0 Flows"); otherwise the line
  // keeps only what is there, and past two kinds ends in "+N more" so it fits one line (the full list on hover):
  // Webs' names are long ("1 Web App · 1 Site · 1 Full Page"), and a third kind cut the line short.
  const parts = [
    webSection ? `${countOf(counts.app, 'Web App', 'Web Apps')}` : `${countOf(counts.app, 'App', 'Apps')}`,
    ...(siteCount ? [`${countOf(siteCount, 'Site', 'Sites')}`] : []),
    `${countOf(counts.screen, 'Screen', 'Screens')}`,
    ...(pageCount ? [`${countOf(pageCount, 'Full Page', 'Full Pages')}`] : []),
    ...(sectionCount ? [`${countOf(sectionCount, 'Section', 'Sections')}`] : []),
    ...(counts.storeShots ? [`${countOf(counts.storeShots, 'Screenshot set', 'Screenshot sets')}`] : []),
    `${countOf(counts.flow, 'Flow', 'Flows')}`,
    ...(counts.component ? [`${countOf(counts.component, 'UI element', 'UI elements')}`] : []),
    ...(counts.pattern ? [`${countOf(counts.pattern, 'Pattern', 'Patterns')}`] : []),
  ];
  const saved = parts.filter((part) => !part.startsWith('0 '));
  const rest = saved.slice(SHOWN_KINDS).reduce((sum, part) => sum + parseInt(part, 10), 0);
  const details = !saved.length ? parts.filter((part) => /Apps|Screens|Flows/.test(part)) : rest ? [...saved.slice(0, SHOWN_KINDS), `+${rest} more`] : saved;

  const commit = () => {
    if (!editing) return;
    const next = name.trim();
    if (next && next !== collection.name) {
      const final = renameCollection(collection.id, next);
      show(final && final !== next ? `Renamed to “${final}” — that name was taken` : 'Collection renamed');
      if (final) setName(final);
    } else setName(collection.name);
    setEditing(false);
  };

  return (
    <div className="ins-collection-card">
      <Link href={openHref} className="ins-collection-covers" aria-label={`Open ${collection.name}`}>
        {['back', 'middle', 'front'].map((position) => {
          const app = coverAppsByPosition.get(position);
          return (
            <span key={position} className={`ins-collection-cover-layer ins-collection-cover-layer--${position}`}>
              {app && <AppLogo app={app} size={200} />}
            </span>
          );
        })}
        <span className="ins-collection-cover-fade" />
      </Link>
      <div className="ins-collection-meta">
        {/* Renaming edits the name where it stands, in its own type: no box or
            ring, the counts line kept under it. Enter or leaving it saves;
            Escape puts the old name back. */}
        <div className="ins-collection-text">
          {editing ? (
            <form
              className="ins-collection-rename"
              onSubmit={(e) => {
                e.preventDefault();
                commit();
              }}
            >
              <input
                className="ins-collection-name ins-collection-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onFocus={(e) => {
                  // A blinking cursor after the name, nothing selected.
                  const end = e.currentTarget.value.length;
                  e.currentTarget.setSelectionRange(end, end);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setName(collection.name);
                    setEditing(false);
                  }
                }}
                autoFocus
                aria-label="Collection name"
                maxLength={48}
                onBlur={commit}
              />
            </form>
          ) : (
            <p className="ins-collection-name" title={collection.name}>
              {/* Opens it too, as the covers do; one tab stop is enough. */}
              <Link href={openHref} className="ins-collection-name-link" tabIndex={-1}>
                {collection.name}
              </Link>
            </p>
          )}
          <p className="ins-collection-sub" title={saved.length > SHOWN_KINDS ? saved.join(' · ') : undefined}>
            {details.join(' · ')}
          </p>
        </div>
        <div className="ins-collection-actions">
          <button type="button" className="ins-iconbtn ins-iconbtn--plain" aria-label="Rename collection" onClick={() => setEditing(true)}>
            <img src="/ASSET/Icons/Motvin/edit.svg" alt="" width={16} height={16} />
          </button>
          <button
            type="button"
            className="ins-iconbtn ins-iconbtn--plain"
            aria-label="Delete collection"
            onClick={() => {
              // From the side it's seen on: Apps takes only its Apps items, Webs only its Webs ones.
              void askDelete(collection, {
                label: section.every(isDesktopPlatform) ? 'Webs' : 'Apps',
                holds: (item) => inSection(item, section, appPlatforms),
              });
            }}
          >
            <img src="/ASSET/Icons/Motvin/delete.svg" alt="" width={16} height={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
