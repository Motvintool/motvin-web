'use client';

import { useEffect, useRef } from 'react';
import { useAuth } from '@/components/shared/AuthProvider';
import { FIGMA_PLUGINS } from '@/lib/figma/plugin';

/**
 * Announcement bar above the app shell: the library's Figma plugin (it was
 * the beta announcement — port of motvin-ui/COMPONENT/Banner.js).
 *
 * The markup is `display:none` in the stylesheet until `body` carries
 * `.mi-has-product-banner`, and the shell's offset comes from the
 * `--mi-product-banner-height` custom property. Both are set here.
 *
 * Visible only to signed-out visitors. It sits at the top of the page and
 * scrolls away with it (the library scrolls as one page).
 */

export const BANNER_COPY =
  'Use 390K+ icons, 10K+ logos and 600+ illustrations right inside Figma.';
/** The phone version: one line next to the link instead of three. */
export const BANNER_COPY_SHORT = 'Motvin is now in Figma.';

/** The library's own plugin. Until Figma approves it, its Community page only opens for its author,
 *  so the banner links to "Get the plugins" on /plugins instead. */
const ICONS_PLUGIN = FIGMA_PLUGINS.find((plugin) => plugin.slug === 'icons');
export const PLUGIN_HREF =
  ICONS_PLUGIN?.status === 'live' ? ICONS_PLUGIN.url : '/plugins#plg-get';
export const PLUGIN_IS_EXTERNAL = PLUGIN_HREF.startsWith('http');

export function ProductBanner() {
  const { user } = useAuth();
  const bannerRef = useRef<HTMLElement>(null);

  const isAuthenticated = Boolean(user && !user.isAnonymous);
  const hidden = isAuthenticated;

  // Reveal the banner and publish its height for the shell's offset.
  useEffect(() => {
    const banner = bannerRef.current;
    if (!banner) return;

    document.body.classList.add('mi-has-product-banner');
    const updateHeight = () =>
      document.body.style.setProperty(
        '--mi-product-banner-height',
        `${banner.offsetHeight}px`,
      );
    updateHeight();

    const observer = new ResizeObserver(updateHeight);
    observer.observe(banner);
    return () => {
      observer.disconnect();
      document.body.classList.remove('mi-has-product-banner');
      document.body.style.removeProperty('--mi-product-banner-height');
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle('mi-product-banner-hidden', hidden);
  }, [hidden]);

  return (
    <section
      id="mi-product-banner"
      className={`mi-product-banner${hidden ? ' is-hidden' : ''}`}
      aria-label="Motvin Figma plugin"
      ref={bannerRef}
    >
      {/* The party popper from the "Motvin Icons" note on /inspirations. */}
      <img className="mi-banner-icon" src="/ASSET/Icons/Motvin/bouquet.svg" alt="" width={18} height={18} />
      <p>
        <span className="mi-banner-long">{BANNER_COPY}</span>
        <span className="mi-banner-short">{BANNER_COPY_SHORT}</span>
      </p>
      <a
        className="mi-banner-cta"
        href={PLUGIN_HREF}
        {...(PLUGIN_IS_EXTERNAL ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      >
        {/* Figma mark: says where the plugin runs, and keeps this button apart from Ask Buddy. */}
        <svg className="mi-banner-cta-figma" width="8" height="12" viewBox="0 0 38 57" aria-hidden>
          <path d="M19 28.5a9.5 9.5 0 1 1 19 0 9.5 9.5 0 0 1-19 0z" fill="#1abcfe" />
          <path d="M0 47.5A9.5 9.5 0 0 1 9.5 38H19v9.5a9.5 9.5 0 1 1-19 0z" fill="#0acf83" />
          <path d="M19 0v19h9.5a9.5 9.5 0 1 0 0-19H19z" fill="#ff7262" />
          <path d="M0 9.5A9.5 9.5 0 0 0 9.5 19H19V0H9.5A9.5 9.5 0 0 0 0 9.5z" fill="#f24e1e" />
          <path d="M0 28.5A9.5 9.5 0 0 0 9.5 38H19V19H9.5A9.5 9.5 0 0 0 0 28.5z" fill="#a259ff" />
        </svg>
        {/* Tiny sparkles drifting up through the button, like Ask Buddy's. */}
        <span className="mi-promo-cta-sparkles" aria-hidden>
          {Array.from({ length: 9 }, (_, i) => (
            <i key={i} />
          ))}
        </span>
        Get Plugin
      </a>
    </section>
  );
}

/**
 * Runs before first paint, from the document head.
 *
 * The banner mounts after hydration and shifts the app shell down by its
 * height. Deciding here whether that space is needed means the header renders
 * in its final position instead of jumping once the banner appears. Reads the
 * auth snapshot rather than waiting for Firebase, which resolves too late.
 */
export const BANNER_RESERVE_SCRIPT = `
(function(){
  try {
    var raw = localStorage.getItem('motvin-auth-snapshot-v1');
    var snapshot = raw ? JSON.parse(raw) : null;
    var signedIn = Boolean(snapshot && snapshot.uid && !snapshot.isAnonymous);
    if (!signedIn) document.documentElement.classList.add('mi-banner-reserved');
  } catch (e) {
    document.documentElement.classList.add('mi-banner-reserved');
  }
})();
`.trim();
