'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getImageProps } from 'next/image';
import { useEffect, useState } from 'react';

import { inspirationsApi } from '@/lib/inspirations/api';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import type { App } from '@/lib/inspirations/types';
import { AppLogo } from './AppLogo';
import { useApps } from './useApps';

/** How many of the other library's apps the card shows: two, so the pictures get the room (both cards alike). */
const LIST = 2;
/** How long each picture holds the middle before the next slides in. */
const LOOP_MS = 2600;
/** A slot's place, from two left of the middle to two right. */
const SLOT_CLASS: Record<number, string> = { [-2]: 'is-gone-left', [-1]: 'is-left', 0: 'is-center', 1: 'is-right', 2: 'is-gone-right' };

type Entry = { app: App; picture: string | null; href: string };

/** An app's newest upload on a platform (its dated versions are YYYY-MM-DD), or '' when it has none dated. */
function newestOn(app: App, platform: 'site' | 'webapp'): string {
  return (app.versions ?? [])
    .filter((v) => /^\d{4}-\d{2}-\d{2}$/.test(v.id) && (!v.platforms?.length || v.platforms.includes(platform)))
    .reduce((top, v) => (v.id > top ? v.id : top), '');
}

/** Latest added first: by newest upload on the platform, then by name. */
function latestFirst(apps: App[], platform: 'site' | 'webapp'): App[] {
  return [...apps].sort((a, b) => newestOn(b, platform).localeCompare(newestOn(a, platform)) || a.name.localeCompare(b.name));
}

/**
 * Explore on Webs: the gallery's first card is a door to the other library — on Web Apps, the websites; on Sites,
 * the web apps — so people who never touch the Explore pill's switch still find it. Like a flow card: that
 * library's pictures across the top (the one in focus whole, its neighbours peeking from the edges), its apps
 * listed under them (pointing at one brings its picture to the middle; a click opens it), and "See all" to switch
 * the gallery over, as the switch does.
 */
export function LibraryDoorCard({ to, onOpen }: { to: 'sites' | 'webapps'; onOpen: () => void }) {
  const appsById = useApps();
  const sites = to === 'sites';
  const platform = sites ? 'site' : 'webapp';
  // Latest added first, in the list and in the loop of pictures.
  const inLibrary = latestFirst([...appsById.values()].filter((a) => a.platforms.includes(platform)), platform);
  const firstIds = inLibrary.slice(0, LIST).map((a) => a.id).join(',');

  // Each app with its picture: a website's page top (from its pages), or a web app's own first card screen.
  const [entries, setEntries] = useState<Entry[]>([]);
  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<Entry[]> => {
      if (sites) {
        const pages = await inspirationsApi.listSiteScreens('page', '', 80);
        const oneEach = pages.filter((p, i) => pages.findIndex((q) => q.appId === p.appId) === i);
        // In the sites' order: latest added first.
        const order = new Map(latestFirst(oneEach.map((p) => appsById.get(p.appId)).filter((a): a is App => Boolean(a)), 'site').map((a, i) => [a.id, i]));
        oneEach.sort((a, b) => (order.get(a.appId) ?? 1e9) - (order.get(b.appId) ?? 1e9));
        return oneEach.slice(0, LIST).flatMap((p) => {
          const app = appsById.get(p.appId);
          if (!app) return [];
          const url = `${p.url}${p.url.includes('?') ? '&' : '?'}cover=1`;
          return [{ app, picture: inspirationsApi.mediaUrl(url) ?? url, href: INSPIRATIONS_ROUTES.app(app, 'site') }];
        });
      }
      const ids = firstIds ? firstIds.split(',') : [];
      if (!ids.length) return [];
      const cards = await inspirationsApi.appCards(ids, ['webapp']);
      return ids.flatMap((id) => {
        const app = appsById.get(id);
        if (!app) return [];
        const url = cards.get(id)?.[0]?.url ?? null;
        return [{ app, picture: url ? inspirationsApi.mediaUrl(url) ?? url : null, href: INSPIRATIONS_ROUTES.app(app, 'webapp') }];
      });
    };
    load().then((list) => { if (!cancelled) setEntries(list); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [sites, firstIds, appsById]);

  // The pictures scroll sideways in an endless loop: `step` only ever counts on, and the app in focus is step mod
  // the number of apps, so the next picture always comes in from the right (and one peeks on each side). It moves
  // on by itself, and waits while the card is pointed at; pointing at a name brings its picture to the middle.
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const n = entries.length;
  const at = n ? ((step % n) + n) % n : 0;
  useEffect(() => {
    if (n < 2 || paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setStep((k) => k + 1), LOOP_MS);
    return () => window.clearInterval(timer);
  }, [n, paused]);
  // To a name: the nearest way round to its picture.
  const focus = (i: number) => {
    if (!n) return;
    const ahead = (((i - at) % n) + n) % n;
    setStep((k) => k + (ahead <= n / 2 ? ahead : ahead - n));
  };
  // The pictures on show: the one in focus, and two either side (the outer ones hidden, ready to slide in).
  const slots = n ? [-2, -1, 0, 1, 2].map((d) => ({ k: step + d, d, entry: entries[(((step + d) % n) + n) % n] })) : [];
  const name = sites ? 'sites' : 'web apps';
  // A click anywhere on the card (not on a name or "See all", which do their own) opens the app in the middle,
  // as an app card opens its app.
  const router = useRouter();
  const openFocused = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('a, button')) return;
    const entry = entries[at];
    if (entry) router.push(entry.href, { scroll: true });
  };

  return (
    <article
      className="ins-web-card ins-door-card"
      role="listitem"
      aria-label={sites ? 'Sites' : 'Web Apps'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onClick={openFocused}
    >
      <div className="ins-door-card-box">
        {/* An invitation to the other library, tagged as the app cards tag theirs ("Latest"), in the same corner. */}
        <span className="ins-card-fresh-badge ins-door-card-new">Try it</span>
        <div className="ins-door-card-strip" aria-hidden>
          {/* One app alone shows once, in the middle; with more, each slot is keyed by its place in the loop, so a
              picture slides from slot to slot rather than jumping. */}
          {(n === 1 ? slots.filter((x) => x.d === 0) : slots).map(({ k, d, entry }) => (
            <div key={k} className={`ins-door-card-frame ${SLOT_CLASS[d]}`}>
              {entry.picture ? (
                <DoorPicture src={entry.picture} />
              ) : null}
            </div>
          ))}
        </div>
        {/* The names on the left, "See all" on the right of the last one: one footer, no empty row under it. */}
        <div className="ins-door-card-foot">
          <ul className="ins-door-card-list">
            {entries.map((entry, i) => (
              <li key={entry.app.id}>
                <Link
                  href={entry.href}
                  className={`ins-door-card-item ${i === at ? 'is-active' : ''}`}
                  onMouseEnter={() => focus(i)}
                  onFocus={() => focus(i)}
                >
                  <AppLogo app={entry.app} size={30} className="ins-door-card-logo" />
                  <span className="ins-door-card-name">{entry.app.name}</span>
                </Link>
              </li>
            ))}
          </ul>
          <button type="button" className="ins-door-card-all" onClick={onOpen}>
            See all {name}
          </button>
        </div>
      </div>
    </article>
  );
}

/** How wide a door card's picture is shown (two-thirds of its card), so it loads at that size and stays sharp. */
const DOOR_SIZES = '(min-width: 1100px) 31vw, (min-width: 641px) 45vw, 80vw';

/**
 * One of the door card's pictures, through Next's image optimizer at about the size it's shown: the files are
 * 2880px wide and the card shows them a few hundred pixels across. If the resized copy fails, the original file.
 */
function DoorPicture({ src }: { src: string }) {
  const [direct, setDirect] = useState(false);
  const { props } = getImageProps({ src, alt: '', width: 2880, height: 1800, sizes: DOOR_SIZES, quality: 75 });
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={direct ? src : props.src}
      srcSet={direct ? undefined : props.srcSet}
      sizes={direct ? undefined : DOOR_SIZES}
      alt=""
      decoding="async"
      onError={() => setDirect(true)}
    />
  );
}
