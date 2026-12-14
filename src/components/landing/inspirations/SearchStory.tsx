'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { INDUSTRY_LABEL } from '@/lib/inspirations/taxonomy';
import { AppGallery, type GalleryItem } from './AppGallery';
import type { LandingApp } from './useLandingLibrary';

/** Searches that return plenty of real screens in the library. `label` is what gets typed; `q` is what is searched. */
const QUERIES = [
  { label: 'Login screens', q: 'login' },
  { label: 'Checkout flows', q: 'checkout' },
  { label: 'Empty states', q: 'empty state' },
  { label: 'Onboarding', q: 'onboarding' },
  { label: 'Delivery address', q: 'delivery address' },
  { label: 'Permission prompts', q: 'permission' },
  { label: 'Settings pages', q: 'settings' },
];

const RESULTS = 8;
const TYPE_MS = 55;
const DELETE_MS = 24;
const HOLD_MS = 2800;
// The demo starts once the story's top has scrolled this far up the screen,
// so it begins when someone reaches it, not while it peeks in under the hero.
const START_MARGIN = '0px 0px -30% 0px';
// And a moment after that, so the section's fade-in has played first.
const START_DELAY = 600;

/** A found screen, with its app's name, page, logo and industry for the card. */
type Shot = { id: string; src: string; appId: string; app: { name: string; href: string; logo: string | null; industry: string } | null };

/**
 * Up to eight phone screens for each query, fetched once, each with its app. The search answer carries some apps; any
 * others the screens come from are asked for by id in one request, so every card gets its logo.
 */
function useQueryShots(): Record<string, Shot[]> {
  const [shots, setShots] = useState<Record<string, Shot[]>>({});

  useEffect(() => {
    let cancelled = false;
    QUERIES.forEach(({ q }) => {
      inspirationsApi
        .search(q, undefined, undefined, { limit: 24 }, { brief: '1' })
        .then(async (res) => {
          if (cancelled) return;
          const phones = res.screens.filter((s) => s.platform === 'ios');
          // One screen per app first, so the row shows variety.
          const seen = new Set<string>();
          const picked = [
            ...phones.filter((s) => (seen.has(s.appId) ? false : (seen.add(s.appId), true))),
            ...phones,
          ]
            .filter((s, i, all) => all.findIndex((t) => t.id === s.id) === i)
            .slice(0, RESULTS)
            .map((s) => ({ id: s.id, src: inspirationsApi.mediaUrl(s.url) ?? '', appId: s.appId }))
            .filter((s) => s.src);
          const known = new Map(res.apps.map((app) => [app.id, app]));
          const missing = [...new Set(picked.map((s) => s.appId))].filter((id) => !known.has(id));
          const more = await inspirationsApi.appsByIds(missing).catch(() => []);
          more.forEach((app) => known.set(app.id, app));
          if (cancelled) return;
          const withApps: Shot[] = picked.map((s) => {
            const app = known.get(s.appId);
            return {
              ...s,
              app: app
                ? {
                    name: app.name,
                    href: INSPIRATIONS_ROUTES.app(app),
                    logo: inspirationsApi.mediaUrl(app.logo),
                    industry: INDUSTRY_LABEL[app.industry] ?? app.industry,
                  }
                : null,
            };
          });
          setShots((prev) => ({ ...prev, [q]: withApps }));
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return shots;
}

/**
 * The library's app covers, shown in the gallery until the first search has results: phone apps only, like the
 * results (iOS screens), so phone and web covers never sit in one row.
 */
function coverItems(apps: LandingApp[]): GalleryItem[] {
  return apps.filter((app) => !app.wide).map((app) => ({
    key: app.id,
    src: app.cover,
    wide: app.wide,
    href: app.href,
    title: app.name,
    subtitle: app.industry,
    logo: app.logo,
  }));
}

/**
 * Motvin search demo: a search bar that types real queries by itself, and the
 * gallery below filled with what each one finds.
 * The gallery keeps the last results on show while the next query is typed.
 */
export function SearchStory({ apps }: { apps: LandingApp[] }) {
  const shots = useQueryShots();
  const rootRef = useRef<HTMLDivElement>(null);
  const storyRef = useRef<HTMLElement>(null);
  const indexRef = useRef(0);
  const typedOnce = useRef(false);
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState('');
  const [visible, setVisible] = useState(false);
  // Becomes true the first time someone scrolls to the story; the typing and
  // the underline both wait for it.
  const [seen, setSeen] = useState(false);
  // The query whose results the gallery is showing; null until the first one lands.
  const [shownQuery, setShownQuery] = useState<string | null>(null);

  // Only animate while the story or its gallery is on screen.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Starts the demo the first time the story itself is scrolled into view.
  useEffect(() => {
    const el = storyRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        setSeen(true);
      },
      { rootMargin: START_MARGIN },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Type a query, show what it finds, delete it, move on to the next one.
  useEffect(() => {
    if (!visible || !seen) return;
    let cancelled = false;
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Only the very first run waits for the fade-in; resuming after the
    // section was scrolled away carries straight on.
    const firstRun = indexRef.current === 0 && !typedOnce.current;
    typedOnce.current = true;

    void (async () => {
      await sleep(firstRun && !reduce ? START_DELAY : 0);
      if (reduce) {
        if (cancelled) return;
        setIndex(0);
        setTyped(QUERIES[0].label);
        setShownQuery(QUERIES[0].q);
        return;
      }
      while (!cancelled) {
        const i = indexRef.current;
        const label = QUERIES[i].label;
        setIndex(i);
        for (let n = 1; n <= label.length; n++) {
          if (cancelled) return;
          setTyped(label.slice(0, n));
          await sleep(TYPE_MS);
        }
        await sleep(120);
        if (cancelled) return;
        setShownQuery(QUERIES[i].q);
        await sleep(HOLD_MS);
        await sleep(400);
        for (let n = label.length - 1; n >= 0; n--) {
          if (cancelled) return;
          setTyped(label.slice(0, n));
          await sleep(DELETE_MS);
        }
        indexRef.current = (i + 1) % QUERIES.length;
        await sleep(200);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [visible, seen]);

  const query = QUERIES[index];
  const byId = new Map(apps.map((app) => [app.id, app]));
  const found = shownQuery ? (shots[shownQuery] ?? []) : [];
  const resultItems: GalleryItem[] = found.map((shot) => {
    const app = byId.get(shot.appId) ?? shot.app;
    return {
      key: shot.id,
      src: shot.src,
      wide: false,
      href: app?.href ?? INSPIRATIONS_ROUTES.searchFor(shownQuery ?? ''),
      title: app?.name ?? 'Motvin Inspirations',
      subtitle: app?.industry ?? '',
      logo: app?.logo ?? null,
    };
  });
  const items = resultItems.length ? resultItems : coverItems(apps);
  const shownLabel = QUERIES.find((entry) => entry.q === shownQuery)?.label;

  return (
    <div ref={rootRef}>
      {/* Right under the statement, as one section with it: no heading of its own. */}
      <section className={`lpi-story${seen ? ' is-seen' : ''}`} ref={storyRef} aria-label="Search real apps">
        <div className="lpi-story-inner">
          <Link
            href={INSPIRATIONS_ROUTES.searchFor(query.q)}
            className="lpi-searchbar"
            aria-label={`Search Motvin Inspirations for ${query.label}`}
          >
            <img className="lpi-searchbar-icon" src="/ASSET/Icons/Motvin/ai-search.svg" alt="" width={28} height={28} aria-hidden="true" />
            <span className="lpi-searchbar-text" aria-hidden="true">
              {typed ? typed : <span className="lpi-searchbar-placeholder">Search apps, flows &amp; screens</span>}
              <span className="lpi-searchbar-caret" />
            </span>
          </Link>
        </div>
      </section>

      <AppGallery
        items={items}
        label={shownLabel ? `Screens found for ${shownLabel}` : 'Apps in Motvin Inspirations'}
      />
    </div>
  );
}
