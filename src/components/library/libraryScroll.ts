/**
 * The library scrolls as one page (not an inner column), so "back to the
 * results" means scrolling the window until the sort row is at the top —
 * and only if the visitor is already below it, so a short page never jumps.
 */
export function scrollResultsToTop(behavior: ScrollBehavior = 'auto') {
  const main = document.getElementById('discover');
  if (!main) return;
  const top = Math.max(0, main.getBoundingClientRect().top + window.scrollY);
  if (window.scrollY > top) window.scrollTo({ top, behavior });
}
