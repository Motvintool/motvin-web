'use client';


import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { splitScreenItemId } from '@/lib/inspirations/savedItems';
import { isDesktopPlatform, type App, type CollectionItem, type Platform, type Screen } from '@/lib/inspirations/types';
import { inSection, isWebsiteItem, itemPlatforms, readSavedAppId, savedAppCandidates } from '@/lib/inspirations/savedApps';
import { browsedPlatforms } from '@/lib/inspirations/filters';
import { AppCard } from '../AppCard';
import { CollectionCard } from '../CollectionCard';
import { EmptyState } from '../EmptyState';
import { PlatformSwitch } from '../FilterToolbar';
import { WebCard } from '../WebCard';
import { FlowList } from '../FlowList';
import { FlowListSkeleton } from '../Skeletons';
import { askConfirm } from '../ConfirmDialog';
import { BookmarkIcon, CloseIcon } from '../Icons';
import { PageHeading } from '../PageHeading';
import { PatternCard } from '../PatternCard';
import { ScreenGrid } from '../ScreenGrid';
import { isSitePage, isSiteSection, SiteGrid } from '../SitePages';
import { StoreShotsCard } from '../StoreShotsCard';
import { useAppsByIds } from '../useAppsByIds';
import { useAsync } from '../useAsync';
import { useToast } from '../Toast';
import { useAskDeleteCollection } from '../useDeleteCollection';
import { useLibrary } from '../useLibrary';
import { sameItem, useRemoveWithUndo } from '../useRemoveWithUndo';
import { useScreensByIds } from '../useScreensByIds';

const noSubscribe = () => () => {};

type SavedTab = 'apps' | 'screens' | 'pages' | 'sections' | 'storeShots' | 'flows' | 'patterns' | 'components';

/** iOS, and Web Apps: an app's saved things. */
const COLLECTION_TABS: { id: SavedTab; label: string }[] = [
  { id: 'apps', label: 'Apps' },
  { id: 'screens', label: 'Screens' },
  { id: 'storeShots', label: 'Screenshots' },
  { id: 'components', label: 'UI Elements' },
  { id: 'flows', label: 'Flows' },
  { id: 'patterns', label: 'Patterns' },
];
/** Webs' Web Apps side: the same, its first tab named for what it holds, as the Sites side names its own. */
const WEB_APP_TABS: { id: SavedTab; label: string }[] = COLLECTION_TABS.map((t) => (t.id === 'apps' ? { ...t, label: 'Web Apps' } : t));
/** Sites: the sites saved, and their whole pages and sections — as a site's own page has them. */
const SITE_TABS: { id: SavedTab; label: string }[] = [
  { id: 'apps', label: 'Sites' },
  { id: 'pages', label: 'Full Pages' },
  { id: 'sections', label: 'Sections' },
];

/** Webs holds two kinds of thing, never mixed in a collection: Web Apps' and Sites'. */
type WebsShow = 'webapps' | 'sites';
const WEBS_SHOW: { id: WebsShow; label: string }[] = [
  { id: 'webapps', label: 'Web Apps' },
  { id: 'sites', label: 'Sites' },
];

/**
 * /inspirations/collections — the visitor's boards. Bare, it's the boards
 * grid; `?collection=<id>` opens one board's contents behind its own
 * Apps/Screens/UI Elements/Flows/Patterns tabs — every dimension a
 * "browse everything by type" view would have offered, a real board already
 * has, so there's no separate flat-list destination duplicating it.
 * `/inspirations/saved` used to be that second, overlapping entry point; it
 * now redirects here (next.config.ts).
 */
export function SavedView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { collections, createCollection, renameCollection } = useLibrary();
  const askDelete = useAskDeleteCollection();
  // Only the apps the saved things are of (every collection's, for the cards) — never the whole app list.
  const apps = useAppsByIds(savedAppCandidates(collections.flatMap((c) => c.items)));
  const { show } = useToast();
  // Takes one thing out, and says so.
  const removeWithUndo = useRemoveWithUndo();
  // Takes one thing out, and says so, with an Undo.
  const removeItem = (collectionId: string, item: { type: CollectionItem['type']; id: string }) =>
    removeWithUndo([{ collectionId, match: sameItem(item.type, item.id) }]);
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [newBoardName, setNewBoardName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  // Collections live in this browser, so the server can't know them: until
  // the page is up, show nothing rather than flash "Save what inspires you"
  // (or the list, on a link to one collection).
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);

  const collectionId = params.get('collection');
  const collection = collections.find((c) => c.id === collectionId);

  const rawTab = params.get('type');

  const onCreateBoard = (e: FormEvent) => {
    e.preventDefault();
    if (!newBoardName.trim()) return;
    const created = createCollection(newBoardName);
    show(`Created “${created.name}”`);
    setNewBoardName('');
    setCreatingBoard(false);
  };

  const setParam = (key: string, value: string | null) => {
    const sp = new URLSearchParams(params.toString());
    if (value) sp.set(key, value);
    else sp.delete(key);
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  // The section being browsed (Apps: iOS; Webs: the web): a collection shows that section's saved items
  // only — its iOS screens, flows and apps under Apps, its web ones under Webs — never the two mixed.
  const section = browsedPlatforms(params);
  // Webs (web apps and websites) are landscape: its saved screens and apps get the web grid and cards.
  const webSection = section.every(isDesktopPlatform);
  // Where the header's Apps / Webs tabs are hidden (below 1140px), the same switch as the browse pages' filter row.
  const platformSwitch = <PlatformSwitch platform={webSection ? 'web' : 'ios'} onPick={(value) => setParam('platform', value)} />;
  const inSectionHref = (href: string) => (webSection ? `${href}${href.includes('?') ? '&' : '?'}platform=web` : href);
  const appPlatforms = new Map([...apps.values()].map((app) => [app.id, app.platforms]));
  const sectionItems: CollectionItem[] = collection
    ? collection.items.filter((item) => inSection(item, section, appPlatforms)).sort((a, b) => b.addedAt.localeCompare(a.addedAt))
    : [];
  // Webs: Web Apps' things or Sites', picked by the switch (`?show=`, as on the apps page) — never the two together.
  // Untold, the side that has something, Web Apps first. Anything not a site's (a pattern saved from its page) is Web Apps'.
  const isSiteItem = (item: CollectionItem) => {
    const of = itemPlatforms(item, appPlatforms);
    return of !== 'any' && of.includes('site');
  };
  // `type=sites` (and its older `websites`) was the Sites tab before the switch: it opens the Sites side.
  const askedShow = params.get('show') ?? (rawTab === 'sites' || rawTab === 'websites' ? 'sites' : null);
  const websShow: WebsShow | null = !webSection
    ? null
    : askedShow === 'webapps' || askedShow === 'sites'
      ? askedShow
      : sectionItems.some(isSiteItem) && sectionItems.every(isSiteItem)
        ? 'sites'
        : 'webapps';
  const items = websShow ? sectionItems.filter((item) => isSiteItem(item) === (websShow === 'sites')) : sectionItems;
  const tabs = websShow === 'sites' ? SITE_TABS : websShow === 'webapps' ? WEB_APP_TABS : COLLECTION_TABS;

  // App screens, and a website's pages and sections apart from them (their own tab, never "screens").
  const screenIds = items.filter((i) => i.type === 'screen' && !isWebsiteItem(i, appPlatforms)).map((i) => i.id);
  const websiteIds = items.filter((i) => isWebsiteItem(i, appPlatforms)).map((i) => i.id);
  // UI elements, and patterns saved from the Patterns page, are screens too
  // (`<screenId>:<tag>`): shown as screen cards, each screen once.
  const screensOf = (type: 'component' | 'pattern') => [
    ...new Set(items.filter((i) => i.type === type).map((i) => splitScreenItemId(i.id)?.screenId).filter((id): id is string => Boolean(id))),
  ];
  const componentScreenIds = screensOf('component');
  const patternScreenIds = screensOf('pattern');
  const { screens: screenMap, loading: screensLoading } = useScreensByIds([...new Set([...screenIds, ...websiteIds, ...componentScreenIds, ...patternScreenIds])]);
  const toScreens = (ids: string[]) => ids.map((id) => screenMap.get(id)).filter((s): s is Screen => Boolean(s));
  const screens = toScreens(screenIds);
  const websiteScreens = toScreens(websiteIds);
  const sitePages = websiteScreens.filter(isSitePage);
  const siteSections = websiteScreens.filter(isSiteSection);
  const componentScreens = toScreens(componentScreenIds);
  const patternScreens = toScreens(patternScreenIds);
  // Takes out every item of that type saved from this screen.
  const removeScreenItems = (type: 'component' | 'pattern', screenId: string, what: string) => {
    if (!collection) return;
    void askConfirm({ title: `Remove this ${what}?`, description: `It will be removed from “${collection.name}”.` }).then((ok) => {
      if (!ok) return;
      removeWithUndo([
        { collectionId: collection.id, match: (item) => item.type === type && splitScreenItemId(item.id)?.screenId === screenId },
      ]);
    });
  };

  const flowIds = items.filter((i) => i.type === 'flow').map((i) => i.id);
  const { data: flows, loading: flowsLoading } = useAsync(
    // The saved flows with their screens, in one request (never one per flow).
    () => (flowIds.length ? inspirationsApi.flowsByIds(flowIds) : Promise.resolve([])),
    `saved-flows:${flowIds.join(',')}`,
  );

  const patternIds = items.filter((i) => i.type === 'pattern').map((i) => i.id);
  // Patterns saved from their own page, by the pattern's plain id — only those asked for.
  const { data: savedPatterns } = useAsync(() => inspirationsApi.patternsByIds(patternIds), `saved-patterns:${patternIds.join(',')}`);
  const patterns = savedPatterns ?? [];

  const savedAppIds = items.filter((i) => i.type === 'app').map((i) => i.id);
  // Each saved app on the platform it was saved on ("claude@webapp" is Claude as a web app); one saved
  // before platforms were kept apart shows as the section's (Claude under Webs is its web app) — never mixed.
  const savedApps = savedAppIds
    .map((savedId) => {
      const { appId, platform } = readSavedAppId(savedId);
      const app = apps.get(appId);
      return app ? { savedId, app, platform: platform ?? (app.platforms.length > 1 ? (app.platforms.find((p) => section.includes(p)) ?? app.platforms[0]) : null) } : null;
    })
    .filter((entry): entry is { savedId: string; app: App; platform: Platform | null } => Boolean(entry));
  const { data: appPreviews, loading: appPreviewsLoading } = useAsync(async () => {
    // Each saved app's card screens on the platform it was saved on (all of its own when none was kept).
    const platformsSaved = [...new Set(savedApps.map(({ platform }) => platform ?? ''))];
    const answers = await Promise.all(
      platformsSaved.map(async (p) => {
        const ids = [...new Set(savedApps.filter(({ platform }) => (platform ?? '') === p).map(({ app }) => app.id))];
        return [p, ids.length ? await inspirationsApi.appCards(ids, p ? [p] : undefined) : new Map<string, Screen[]>()] as const;
      }),
    );
    const byPlatform = new Map(answers);
    return new Map(savedApps.map(({ savedId, app, platform }) => [savedId, byPlatform.get(platform ?? '')?.get(app.id) ?? []]));
    // Keyed by the apps resolved, not the ids saved: the app list arrives after the collection, and the
    // previews must load again once it does.
  }, `saved-app-previews:${savedApps.map((entry) => entry.savedId).join(',')}`);

  // Store screenshot sets, each on the platform it was saved on ("udemy@ios"). One whose set has since left the
  // library keeps a plain card with its ×, so it can still be taken out (and is still counted until it is).
  const savedShotIds = items.filter((i) => i.type === 'storeShots').map((i) => i.id);
  const savedShots = savedShotIds.map((savedId) => {
    const { appId, platform } = readSavedAppId(savedId);
    const app = apps.get(appId);
    const set = app && platform ? app.storeShots?.[platform] : undefined;
    return { savedId, appId, app, platform, set };
  });

  const count = (t: SavedTab) =>
    t === 'apps'
      ? savedAppIds.length
      : t === 'storeShots'
        ? savedShotIds.length
      : t === 'screens'
        ? screenIds.length
      : t === 'pages'
        ? sitePages.length
      : t === 'sections'
        ? siteSections.length
        : t === 'flows'
          ? flowIds.length
          : t === 'patterns'
            ? patterns.length + patternScreenIds.length
            : componentScreenIds.length;

  const total = items.length;
  // No tab in the URL: the first one with something in it.
  const tab: SavedTab = tabs.some((t) => t.id === rawTab)
    ? (rawTab as SavedTab)
    : (tabs.find((t) => count(t.id) > 0)?.id ?? 'apps');
  // Switching between Web Apps and Sites starts on the new side's first tab with something in it.
  const pickShow = (show: WebsShow) => {
    const sp = new URLSearchParams(params.toString());
    sp.set('show', show);
    sp.delete('type');
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  };

  // Renaming in place: Enter or leaving saves a real change; a blank name
  // keeps the old one.
  const startRename = () => {
    if (!collection) return;
    setDraftName(collection.name);
    setRenaming(true);
  };
  const commitRename = () => {
    if (!renaming || !collection) return;
    const next = draftName.trim();
    if (next && next !== collection.name) {
      const final = renameCollection(collection.id, next);
      show(final && final !== next ? `Renamed to “${final}” — that name was taken` : 'Collection renamed');
    }
    setRenaming(false);
  };

  // --- Boards grid (no ?collection=): boards + create-board panel only. No
  // tab strip here — type-browsing lives inside a board, not duplicated at
  // this level too.
  if (!hydrated) {
    return <section aria-busy="true">{!collectionId && <PageHeading keep title="Collections" />}</section>;
  }

  if (!collection) {
    return (
      <section>
        <PageHeading
          keep
          title="Collections"
          actions={
            creatingBoard ? (
              <form className="ins-collections-create" onSubmit={onCreateBoard}>
                <input
                  className="ins-collections-create-input"
                  placeholder="Collection name"
                  value={newBoardName}
                  onChange={(e) => setNewBoardName(e.target.value)}
                  autoFocus
                  aria-label="New collection name"
                  maxLength={48}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setNewBoardName('');
                      setCreatingBoard(false);
                    }
                  }}
                />
                <button
                  type="button"
                  className="ins-collections-cancel"
                  onClick={() => {
                    setNewBoardName('');
                    setCreatingBoard(false);
                  }}
                >
                  Cancel
                </button>
                {/* Enter works too; this makes the way to finish plain. */}
                <button type="submit" className="ins-collections-new ins-collections-create-ok" disabled={!newBoardName.trim()}>
                  Create
                </button>
              </form>
            ) : (
              <>
                {platformSwitch}
                <button type="button" className="ins-collections-new ins-collections-start" aria-label="New collection" onClick={() => setCreatingBoard(true)}>
                <img src="/ASSET/Icons/Motvin/colletion-new.svg" alt="" width={16} height={16} />
                <span className="ins-collections-start-label">New collection</span>
                </button>
              </>
            )
          }
        />

        {collections.length === 0 ? (
          <div className="ins-collempty">
            <div className="ins-collempty-stack" aria-hidden>
              <span className="ins-collempty-tile ins-collempty-tile--a" />
              <span className="ins-collempty-tile ins-collempty-tile--b" />
              <span className="ins-collempty-tile ins-collempty-tile--c">
                <BookmarkIcon size={26} />
              </span>
            </div>
            <h2>Save what inspires you</h2>
            <p>Group screens, apps, flows and patterns into boards you can come back to.</p>
            <div className="ins-collempty-actions">
              <Link href={INSPIRATIONS_ROUTES.explore} className="ins-collempty-primary">
                Start exploring
              </Link>
            </div>
          </div>
        ) : (
          <div className="ins-collection-grid">
            {collections.map((c) => (
              <CollectionCard key={c.id} collection={c} apps={apps} />
            ))}
          </div>
        )}
      </section>
    );
  }

  // --- One board's contents — Apps/Screens/UI Elements/Flows/Patterns tabs.
  return (
    <section className="ins-collection-detail">
      <header className="ins-collection-detail-head">
        <div className="ins-collection-detail-title">
          <Link href={INSPIRATIONS_ROUTES.collections} className="ins-collections-back" aria-label="Back to collections">
            <img src="/ASSET/Icons/Motvin/colletion-back.svg" alt="" width={58} height={58} />
          </Link>
          {renaming ? (
            <form
              className="ins-collection-title-form"
              onSubmit={(e) => {
                e.preventDefault();
                commitRename();
              }}
            >
              <input
                className="ins-title ins-collection-title-input"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onFocus={(e) => {
                  const end = e.currentTarget.value.length;
                  e.currentTarget.setSelectionRange(end, end);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setRenaming(false);
                  }
                }}
                onBlur={commitRename}
                autoFocus
                maxLength={48}
                aria-label="Collection name"
              />
            </form>
          ) : (
            <h1
              className="ins-title ins-collection-title-edit"
              title="Click to rename"
              tabIndex={0}
              role="button"
              aria-label={`${collection.name}, click to rename`}
              onClick={startRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  startRename();
                }
              }}
            >
              {collection.name}
            </h1>
          )}
        </div>
        {/* Clicking the title renames it in place; the round bin removes the
            collection, after asking. */}
        <div className="ins-masthead-actions">
          {platformSwitch}
          {/* Webs: Web Apps' things or Sites', beside the bin — the tabs under the title are that side's own. */}
          {websShow && (
            <div className="ins-segmented ins-segmented--toolbar ins-collection-webs-switch" role="radiogroup" aria-label="Web Apps or Sites">
              {WEBS_SHOW.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={websShow === option.id}
                  className={`ins-segmented-item ${websShow === option.id ? 'is-active' : ''}`}
                  onClick={() => websShow !== option.id && pickShow(option.id)}
                >
                  <span className="ins-segmented-label">{option.label}</span>
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="ins-iconbtn ins-collection-remove"
            aria-label="Delete collection"
            title="Delete collection"
            onClick={() => {
              // From the side being looked at (Apps, Web Apps or Sites): the other sides' items stay.
              void askDelete(collection, {
                label: websShow === 'sites' ? 'Sites' : websShow === 'webapps' ? 'Web Apps' : 'Apps',
                holds: (item) => inSection(item, section, appPlatforms) && (!websShow || isSiteItem(item) === (websShow === 'sites')),
              }).then((ok) => {
                if (ok) router.push(`${INSPIRATIONS_ROUTES.collections}${webSection ? '?platform=web' : ''}`);
              });
            }}
          >
            {/* delete.svg, inline so it takes the text colour (red on hover). */}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M4.25 14.75C3.8375 14.75 3.4845 14.6032 3.191 14.3097C2.8975 14.0162 2.7505 13.663 2.75 13.25V3.5H2V2H5.75V1.25H10.25V2H14V3.5H13.25V13.25C13.25 13.6625 13.1032 14.0157 12.8097 14.3097C12.5162 14.6037 12.163 14.7505 11.75 14.75H4.25ZM11.75 3.5H4.25V13.25H11.75V3.5ZM5.75 11.75H7.25V5H5.75V11.75ZM8.75 11.75H10.25V5H8.75V11.75Z"
                fill="currentColor"
              />
            </svg>
          </button>
        </div>
      </header>

      <div className="ins-tabbar ins-collection-detail-tabs" role="tablist" aria-label="Item type">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`ins-tab ${tab === t.id ? 'is-active' : ''}`}
            onClick={() => setParam('type', t.id)}
          >
            {t.label}
            {count(t.id) > 0 && <span className="ins-tab-count">{count(t.id)}</span>}
          </button>
        ))}
      </div>

      {total === 0 ? (
        <EmptyState
          play
          icon={<BookmarkIcon size={22} />}
          title="This collection is empty"
          description="Hover any screen and press Save, or add it to a collection."
          action={{ label: 'Explore screens', href: INSPIRATIONS_ROUTES.explore }}
        />
      ) : (
        <div className="ins-results">
          {tab === 'screens' && (
            <section className="ins-result-section ins-shot-panel">
              <ScreenGrid
                webGrid={webSection}
                screens={screens}
                apps={apps}
                loading={screensLoading}
                showApp={false}
                showMeta={false}
                onRemoveItem={(id) => {
                  void askConfirm({ title: 'Remove this screen?', description: `It will be removed from “${collection.name}”.` }).then((ok) => {
                    if (ok) removeItem(collection.id, { type: 'screen', id });
                  });
                }}
                empty={<EmptyState
                    play
                    title="No saved screens"
                    description="Hover any screen and press Save to keep it here."
                    action={{ label: 'Explore screens', href: inSectionHref(INSPIRATIONS_ROUTES.screens) }}
                  />}
              />
            </section>
          )}

          {(tab === 'pages' || tab === 'sections') && (
            // A site's own cards, as on its pages: its whole pages, or its sections.
            <section className="ins-result-section">
              {screensLoading && !websiteScreens.length ? null : <SiteGrid
                screens={tab === 'pages' ? sitePages : siteSections}
                tab={tab === 'pages' ? 'full-page' : 'sections'}
                apps={apps}
                onRemoveItem={(id) => {
                  void askConfirm({ title: tab === 'pages' ? 'Remove this page?' : 'Remove this section?', description: `It will be removed from “${collection.name}”.` }).then((ok) => {
                    if (ok) removeItem(collection.id, { type: 'screen', id });
                  });
                }}
                empty={<EmptyState
                    play
                    title={tab === 'pages' ? 'No saved full pages' : 'No saved sections'}
                    description={`Open a site's ${tab === 'pages' ? 'page' : 'section'} and press Save to keep it here.`}
                    action={{ label: tab === 'pages' ? 'Explore full pages' : 'Explore sections', href: inSectionHref(`${INSPIRATIONS_ROUTES.sites}${tab === 'sections' ? '?tab=sections' : ''}`) }}
                  />}
              />}
            </section>
          )}

          {tab === 'storeShots' && (
            <section className="ins-result-section ins-shot-panel">
              {savedShots.length === 0 ? (
                <EmptyState
                  play
                  title="No saved screenshots"
                  description="Open an app's Screenshots card and press Save to keep its App Store screenshots here."
                  action={{ label: 'Explore apps', href: inSectionHref(INSPIRATIONS_ROUTES.apps) }}
                />
              ) : (
                // The app page's own Screenshots card, opening the same preview; its link names the set, as a
                // collection holds several.
                <div className={`ins-grid ${webSection ? 'ins-web-grid' : ''}`} role="list">
                  {savedShots.map(({ savedId, appId, app, platform, set }) => {
                    const name = app?.name ?? appId;
                    const remove = () => {
                      void askConfirm({ title: `Remove ${name}'s screenshots?`, description: `They will be removed from “${collection.name}”.` }).then((ok) => {
                        if (ok) removeItem(collection.id, { type: 'storeShots', id: savedId });
                      });
                    };
                    return app && platform && set ? (
                      <StoreShotsCard key={savedId} set={set} app={app} platform={platform} keyed onRemove={remove} />
                    ) : (
                      <article key={savedId} className="ins-card ins-store-card" role="listitem">
                        <div className="ins-card-shot ins-store-card-shot is-missing">
                          <span className="ins-store-card-cap">
                            {name}
                            <span className="ins-store-card-sub">No longer in the library</span>
                          </span>
                        </div>
                        <button type="button" className="ins-card-remove-btn" aria-label={`Remove ${name}'s screenshots`} onClick={remove}>
                          <CloseIcon size={14} />
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {tab === 'flows' && (
            <section className="ins-result-section">
              {flowIds.length > 0 && flowsLoading ? (
                <FlowListSkeleton />
              ) : (flows ?? []).length === 0 ? (
                <EmptyState
                  play
                  title="No saved flows"
                  description="Select flows and save them to keep them here."
                  action={{ label: 'Explore flows', href: inSectionHref(INSPIRATIONS_ROUTES.flows) }}
                />
              ) : (
                <FlowList
                  entries={flows ?? []}
                  apps={apps}
                  stepped
                  onRemove={(flow) => {
                    void askConfirm({ title: `Remove “${flow.name}”?`, description: `It will be removed from “${collection.name}”.` }).then((ok) => {
                      if (ok) removeItem(collection.id, { type: 'flow', id: flow.id });
                    });
                  }}
                />
              )}
            </section>
          )}

          {tab === 'patterns' && (
            <section className="ins-result-section">
              {patternScreenIds.length > 0 && screensLoading ? (
                <div className="ins-shot-panel">
                  <ScreenGrid screens={[]} loading showMeta={false} webGrid={webSection} />
                </div>
              ) : patterns.length === 0 && patternScreens.length === 0 ? (
                <EmptyState
                  play
                  title="No saved patterns"
                  description="Select pattern screens and save them to keep them here."
                  action={{ label: 'Explore patterns', href: inSectionHref(INSPIRATIONS_ROUTES.patterns) }}
                />
              ) : (
                <>
                  {patterns.length > 0 && (
                    <div className="ins-pattern-grid-wrap">
                      {patterns.map((p) => (
                        <div key={p.id} style={{ position: 'relative' }}>
                          <PatternCard pattern={p} />
                          <button
                            type="button"
                            className="ins-card-remove-btn"
                            aria-label={`Remove ${p.name}`}
                            style={{ top: 12, right: 12, zIndex: 10 }}
                            onClick={(e) => {
                              e.preventDefault();
                              void askConfirm({ title: `Remove “${p.name}”?`, description: `It will be removed from “${collection.name}”.` }).then((ok) => {
                                if (ok) removeItem(collection.id, { type: 'pattern', id: p.id });
                              });
                            }}
                          >
                            <CloseIcon size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {patternScreens.length > 0 && (
                    <div className="ins-shot-panel">
                      <ScreenGrid
                webGrid={webSection}
                        screens={patternScreens}
                        apps={apps}
                        showApp={false}
                        showMeta={false}
                        onRemoveItem={(id) => removeScreenItems('pattern', id, 'pattern')}
                      />
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {tab === 'components' && (
            <section className="ins-result-section ins-shot-panel">
              <ScreenGrid
                webGrid={webSection}
                screens={componentScreens}
                apps={apps}
                loading={screensLoading}
                showApp={false}
                showMeta={false}
                onRemoveItem={(id) => removeScreenItems('component', id, 'UI element')}
                empty={<EmptyState
                    play
                    title="No saved UI elements"
                    description="Select screens on UI Elements and save them to keep them here."
                    action={{ label: 'Explore UI elements', href: inSectionHref(INSPIRATIONS_ROUTES.uiElements) }}
                  />}
              />
            </section>
          )}

          {tab === 'apps' && (
            <section className="ins-result-section">
              {savedApps.length === 0 ? (
                websShow === 'sites' ? (
                  <EmptyState
                    play
                    title="No saved sites"
                    description="Hover any site and press Save to keep it here."
                    action={{ label: 'Explore sites', href: `${INSPIRATIONS_ROUTES.apps}?show=sites&platform=web` }}
                  />
                ) : (
                  <EmptyState
                    play
                    title={webSection ? 'No saved web apps' : 'No saved apps'}
                    description={webSection ? 'Hover any web app and press Save to keep it here.' : 'Hover any app and press Save to keep it here.'}
                    action={{ label: webSection ? 'Explore web apps' : 'Explore apps', href: inSectionHref(webSection ? `${INSPIRATIONS_ROUTES.apps}?show=webapps` : INSPIRATIONS_ROUTES.apps) }}
                  />
                )
              ) : appPreviewsLoading ? (
                <div className="ins-grid" aria-busy="true" />
              ) : (
                <>
                  {/* Explore's app grid inside Explore's own scope (.ins-explore-view:
                      no dim on hover, its offsets), so a saved app is the very
                      card Explore shows, with the × in its select circle's spot. */}
                  <div className="ins-explore-view">
                    <div className={`ins-grid ins-app-grid ${webSection ? 'ins-web-grid' : ''}`} role="list">
                      {savedApps.map(({ savedId, app }) => webSection ? (
                        <WebCard
                          key={savedId}
                          app={app}
                          previewScreens={appPreviews?.get(savedId)}
                          onRemove={() => {
                            void askConfirm({ title: `Remove “${app.name}”?`, description: `It will be removed from “${collection.name}”.` }).then((ok) => {
                              if (ok) removeItem(collection.id, { type: 'app', id: savedId });
                            });
                          }}
                        />
                      ) : (
                        <AppCard
                          key={savedId}
                          app={app}
                          previewScreens={appPreviews?.get(savedId)}
                          onRemove={() => {
                            void askConfirm({ title: `Remove “${app.name}”?`, description: `It will be removed from “${collection.name}”.` }).then((ok) => {
                              if (ok) removeItem(collection.id, { type: 'app', id: savedId });
                            });
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      )}
    </section>
  );
}
