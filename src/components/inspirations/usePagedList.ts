'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LIST_AHEAD } from '@/lib/inspirations/listing';
import { pagedSeedKey, type Batch, type ListDef } from '@/lib/inspirations/lists';
import { useSeed } from './SeedProvider';

/**
 * The one way a list comes from the server: a batch at a time (LIST_STEP's 12 / 4 / 8), with the exact total.
 * Every list on the site uses this — never "fetch everything, show some" — so a page is as fast with a thousand
 * items as with a million, and its "Showing X of Y" is always the server's own count.
 *
 * - `key` names the list (its filters, sort, words…): a new key starts over at the first batch. `null` = nothing yet.
 * - `fetchPage(offset, limit)` asks the server for one batch.
 * - The next batch is asked for as soon as the current one is in, so scrolling never waits on it.
 * - `extra` carries what each batch brings beside its items (text highlights…), merged batch by batch.
 */
export type { Batch, ListDef } from '@/lib/inspirations/lists';

type State<T, X> = { key: string | null; items: T[]; total: number | null; next: number | null; extra: X | undefined };

export function usePagedList<T, X = undefined>(def: ListDef<T, X> | null) {
  const key = def?.key ?? null;
  const step = def?.step ?? 1;
  const fetchPage: ListDef<T, X>['fetch'] = def?.fetch ?? (() => Promise.resolve({ items: [] as T[], total: 0, nextOffset: null }));
  const mergeExtra = def?.mergeExtra;
  // A list the server already asked for (seeds.ts, with the same definition) starts from that first batch — in the
  // server's HTML too — instead of asking again.
  const seed = useSeed<Batch<T, X>>(pagedSeedKey(key ?? ''));
  const seeded = useRef(key !== null && seed ? key : null);
  const [state, setState] = useState<State<T, X>>(() =>
    key !== null && seed ? { key, items: seed.items, total: seed.total, next: seed.nextOffset, extra: seed.extra } : { key: null, items: [], total: null, next: null, extra: undefined },
  );
  // A further batch on its way (a new list's first batch is "not ready" instead).
  const [loading, setLoading] = useState(false);
  // The latest fetcher and merge, read when a batch is asked for (they are new functions every render).
  const fetchRef = useRef(fetchPage);
  const mergeRef = useRef(mergeExtra);
  useEffect(() => {
    fetchRef.current = fetchPage;
    mergeRef.current = mergeExtra;
  });
  // The next batch, asked for early: `offset` it starts at, and its answer once in.
  const ahead = useRef<{ key: string; offset: number; batch: Promise<Batch<T, X>> } | null>(null);

  const ask = useCallback(
    (forKey: string, offset: number) => {
      if (ahead.current && ahead.current.key === forKey && ahead.current.offset === offset) return ahead.current.batch;
      return fetchRef.current(offset, step);
    },
    [step],
  );
  const lookAhead = useCallback(
    (forKey: string, next: number | null) => {
      ahead.current = next === null ? null : { key: forKey, offset: next, batch: fetchRef.current(next, step).catch(() => ({ items: [], total: 0, nextOffset: null })) };
    },
    [step],
  );

  // A new list: its first batch (an earlier list's answers arriving late are dropped).
  useEffect(() => {
    if (key === null) return;
    if (seeded.current === key) {
      seeded.current = null;
      lookAhead(key, state.next);
      return;
    }
    let gone = false;
    ahead.current = null;
    fetchRef
      .current(0, step)
      .then((batch) => {
        if (gone) return;
        setState({ key, items: batch.items, total: batch.total, next: batch.nextOffset, extra: batch.extra });
        lookAhead(key, batch.nextOffset);
      })
      .catch(() => {
        if (!gone) setState({ key, items: [], total: 0, next: null, extra: undefined });
      });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- state.next is read once, for a seeded list's look-ahead
  }, [key, step, lookAhead]);

  const ready = key !== null && state.key === key;
  const loadMore = useCallback(() => {
    if (!ready || loading || state.next === null || key === null) return;
    const forKey = key;
    const offset = state.next;
    setLoading(true);
    ask(forKey, offset)
      .then((batch) => {
        setState((prev) =>
          prev.key !== forKey || prev.next !== offset
            ? prev
            : {
                key: forKey,
                items: [...prev.items, ...batch.items],
                total: batch.total,
                next: batch.nextOffset,
                extra: mergeRef.current ? mergeRef.current(prev.extra, batch.extra) : batch.extra,
              },
        );
        lookAhead(forKey, batch.nextOffset);
      })
      .finally(() => setLoading(false));
  }, [ready, loading, state.next, key, ask, lookAhead]);

  return {
    /** The items brought so far (empty while a new list's first batch loads). */
    items: ready ? state.items : [],
    /** The server's exact total, null until the first batch is in. */
    total: ready ? state.total : null,
    hasMore: ready && state.next !== null,
    loading: key !== null && (!ready || loading),
    ready,
    loadMore,
    extra: ready ? state.extra : undefined,
  };
}

/**
 * The end of a list: once it comes near the screen, the next batch is asked for (usePagedList's loadMore).
 * Returns the ref to put on an empty element after the last item.
 */
export function useNearEnd(loadMore: () => void, hasMore: boolean) {
  const [endEl, setEndEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!endEl || !hasMore) return;
    const near = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) loadMore();
    }, { rootMargin: LIST_AHEAD });
    near.observe(endEl);
    return () => near.disconnect();
  }, [endEl, hasMore, loadMore]);
  return setEndEl;
}
