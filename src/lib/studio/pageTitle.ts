import { useEffect } from 'react';

/**
 * What the browser tab says while a Studio page is open. The page's own (server) title can still arrive after this one
 * and take its place, so it's put back.
 */
export function usePageTitle(title: string) {
  useEffect(() => {
    const keep = () => {
      if (document.title !== title) document.title = title;
    };
    keep();
    const watch = new MutationObserver(keep);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [title]);
}
