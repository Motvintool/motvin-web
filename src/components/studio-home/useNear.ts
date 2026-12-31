import { useEffect, useState, type RefObject } from 'react';

/** Which of the cards in `box` (each with `data-file`) are on screen, or about to be; `more` runs near the end. */
export function useNear(box: RefObject<HTMLElement | null>, list: unknown, more: (() => void) | null): ReadonlySet<string> {
  const [near, setNear] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!box.current) return;
    const root = box.current.closest('.sth-main');
    const see = new IntersectionObserver(
      (seen) => {
        setNear((was) => {
          const next = new Set(was);
          for (const e of seen) next[e.isIntersecting ? 'add' : 'delete']((e.target as HTMLElement).dataset.file!);
          return next.size === was.size && [...next].every((id) => was.has(id)) ? was : next;
        });
      },
      { root, rootMargin: '300px 0px' },
    );
    box.current.querySelectorAll('[data-file]').forEach((el) => see.observe(el));
    const end = box.current.querySelector('[data-more]');
    const reach = more && end ? new IntersectionObserver((seen) => seen.some((e) => e.isIntersecting) && more(), { root, rootMargin: '900px 0px' }) : null;
    if (end) reach?.observe(end);
    return () => {
      see.disconnect();
      reach?.disconnect();
    };
  }, [box, list, more]);
  return near;
}
