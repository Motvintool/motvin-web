'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useAppsByIds } from './useAppsByIds';

/**
 * App names by app id, for screenshot labels (screenLabel). An app page adds its own app's name, which it already
 * has, so its screenshots are labelled in the server's HTML too; any other name is asked for by id (useAppsByIds —
 * all the cards on screen together, in one request), never by loading the whole app list.
 */
const AppNamesContext = createContext<ReadonlyMap<string, string>>(new Map());

/** The library shell's root of the names (empty: names come by id, as each card asks). */
export function AllAppNames({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/** These apps' names on top of the list above: an app page's own app, known before the list loads. */
export function KnownAppNames({ apps, children }: { apps: { id: string; name: string }[]; children: ReactNode }) {
  const parent = useContext(AppNamesContext);
  const names = useMemo(() => new Map([...parent, ...apps.map((app): [string, string] => [app.id, app.name])]), [parent, apps]);
  return <AppNamesContext value={names}>{children}</AppNamesContext>;
}

/** The name of the app this id is, or undefined while unknown. */
export function useAppName(appId: string | null | undefined): string | undefined {
  const given = useContext(AppNamesContext).get(appId ?? '');
  const fetched = useAppsByIds(given ? [] : [appId]);
  return given ?? (appId ? fetched.get(appId)?.name : undefined);
}
