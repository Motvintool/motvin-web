'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { inspirationsApi } from '@/lib/inspirations/api';
import type { App } from '@/lib/inspirations/types';

/**
 * The apps a page shows, by id (or slug) — never the whole app list. Every part of the page asks for the ids it
 * needs; the ids asked for within a moment go to the server together, as one request, and each app is kept once
 * known, so cards, names and logos all share it. An app a list already brought (`rememberApps`) is never asked
 * for again.
 */
const known = new Map<string, App | null>();
const wanted = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function notify() {
  version += 1;
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function flush() {
  timer = null;
  const ids = [...wanted].filter((id) => !known.has(id));
  wanted.clear();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    chunk.forEach((id) => known.set(id, null));
    void inspirationsApi
      .appsByIds(chunk)
      .then((apps) => {
        for (const id of chunk) known.set(id, apps.find((a) => a.id === id || a.slug === id) ?? null);
        notify();
      })
      .catch(() => chunk.forEach((id) => known.delete(id)));
  }
}

function ask(ids: string[]) {
  for (const id of ids) if (id && !known.has(id)) wanted.add(id);
  if (wanted.size && !timer) timer = setTimeout(flush, 0);
}

/** Apps a list already brought, kept so nothing asks for them again. */
export function rememberApps(apps: readonly App[]) {
  let changed = false;
  for (const app of apps) {
    if (known.get(app.id) !== app) {
      known.set(app.id, app);
      if (app.slug !== app.id) known.set(app.slug, app);
      changed = true;
    }
  }
  if (changed) notify();
}

/** These apps, by id (or slug), as they come in: a map of the ones known so far. */
export function useAppsByIds(ids: readonly (string | null | undefined)[]): Map<string, App> {
  const key = [...new Set(ids.filter((id): id is string => Boolean(id)))].sort().join(',');
  useEffect(() => {
    if (key) ask(key.split(','));
  }, [key]);
  const stamp = useSyncExternalStore(subscribe, () => version, () => 0);
  return useMemo(() => {
    void stamp;
    const out = new Map<string, App>();
    for (const id of key ? key.split(',') : []) {
      const app = known.get(id);
      if (app) out.set(id, app);
    }
    return out;
  }, [key, stamp]);
}
