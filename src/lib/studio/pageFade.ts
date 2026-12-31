/**
 * Opening a file (and going back to My files) fades from one page to the other, like Figma: the page you leave stays
 * on screen until the next one is ready, so there is no blank moment between them.
 *
 * `fadeTo` starts it around the navigation; the page that opens calls `pageReady` once it is drawn.
 */

/** The page you leave stays at most this long; a slower file fades to the loading page instead. */
const LONGEST_HOLD = 600;
const FADE = 180;

/** Ends the hold, while a page is being opened. */
let release: (() => void) | null = null;
/** The next page to be ready fades in by itself: the hold ran out, or the browser's Back / Forward was used. */
let fadeIn = false;

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function fadeTo(go: () => void) {
  // A double click opens the file once.
  if (release) return;
  if (calm()) return go();
  if (!('startViewTransition' in document)) {
    fadeIn = true;
    return go();
  }
  const root = document.documentElement;
  let end = () => {};
  const held = new Promise<void>((resolve) => (end = resolve));
  const finish = () => {
    window.clearTimeout(timer);
    if (release === finish) release = null;
    end();
  };
  release = finish;
  fadeIn = false;
  const timer = window.setTimeout(() => {
    fadeIn = true;
    finish();
  }, LONGEST_HOLD);
  root.dataset.studioFade = '';
  const fade = document.startViewTransition(() => {
    go();
    return held;
  });
  // (A hidden tab skips the animation: the page still changes.)
  fade.ready.catch(() => {});
  void fade.finished
    .catch(() => {})
    .then(() => {
      finish();
      delete root.dataset.studioFade;
    });
}

/** The page is on screen: fade to it. Nothing happens when it wasn't opened from another Studio page. */
export function pageReady() {
  if (release) release();
  else pageStarted();
}

/** The page is up but still reading its files: with nothing held, it fades in now, grey cards and all. */
export function pageStarted() {
  if (release || !fadeIn) return;
  fadeIn = false;
  if (!calm()) document.body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE, easing: 'ease-out' });
}

/** The browser's Back and Forward change the page on their own; the page they show fades in. */
export function watchHistory() {
  const moved = () => {
    fadeIn = true;
  };
  // `navigate` comes while the old page is still up; by `popstate` the router may have changed it already.
  const nav = (window as unknown as { navigation?: EventTarget }).navigation;
  if (!nav) {
    window.addEventListener('popstate', moved, true);
    return () => window.removeEventListener('popstate', moved, true);
  }
  const heard = (e: Event) => {
    if ((e as Event & { navigationType?: string }).navigationType === 'traverse') moved();
  };
  nav.addEventListener('navigate', heard);
  return () => nav.removeEventListener('navigate', heard);
}
