'use client';

import type { ReactNode } from 'react';
import { COMMUNITY_URL } from './LibraryTopHeader';
import { PLUGIN_HREF, PLUGIN_IS_EXTERNAL } from './ProductBanner';

/**
 * The right panel's Plugins tab: the Figma plugin (same link as the top
 * banner's "Get Plugin"), what else works on the site, and where news lands.
 */

// Small line icons, 24-unit grid, drawn like the rest of the panel's icons.
const ICONS: Record<string, ReactNode> = {
  code: <path d="M16 18l6-6-6-6M8 6l-6 6 6 6" />,
  download: <path d="M12 3v12m0 0l-5-5m5 5l5-5M4 21h16" />,
  stack: <path d="M12 3l9 5-9 5-9-5 9-5zm-9 9l9 5 9-5m-18 4l9 5 9-5" />,
  people: (
    <path d="M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm13 9v-1a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
  ),
  news: <path d="M4 4h12v16H6a2 2 0 0 1-2-2V4zm12 4h4v10a2 2 0 0 1-2 2h-2M8 8h4M8 12h4M8 16h4" />,
};

function Icon({ name }: { name: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

function Row({
  icon,
  title,
  text,
  href,
}: {
  icon: string;
  title: string;
  text: string;
  /** Rows with an href are links; the arrow only shows on those. */
  href?: string;
}) {
  const body = (
    <>
      <span className="mi-rp-guide-icon">
        <Icon name={icon} />
      </span>
      <span className="mi-rp-guide-copy">
        <span className="mi-rp-guide-name">{title}</span>
        <span className="mi-rp-guide-text">{text}</span>
      </span>
    </>
  );
  if (!href) return <div className="mi-rp-guide-row">{body}</div>;
  const external = /^(https?:|mailto:)/.test(href);
  return (
    <a
      className="mi-rp-guide-row is-link"
      href={href}
      {...(external && !href.startsWith('mailto:') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {body}
      {/* One mark for every link row, whether it stays on the site or not. */}
      <span className="mi-rp-guide-go" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 6l6 6-6 6" />
        </svg>
      </span>
    </a>
  );
}

const RELEASE_NOTES = { icon: 'news', title: 'Release notes', href: '/updates/' };

export function PluginsGuide() {
  return (
    <div className="mi-rp-guide">
      <div className="mi-rp-guide-hero">
        <span className="mi-rp-guide-hero-icon">
          <img src="/ASSET/Icons/sidebar-plugins.svg" alt="" />
        </span>
        <span className="mi-rp-guide-badge">Now in Figma</span>
        <h3 className="mi-rp-guide-hero-title">Motvin for Figma</h3>
        <p className="mi-rp-guide-hero-text">Every Motvin icon, logo and illustration, right inside Figma.</p>
        <a
          className="mi-rp-guide-cta"
          href={PLUGIN_HREF}
          {...(PLUGIN_IS_EXTERNAL ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        >
          Get Plugin
        </a>
      </div>

      <section className="mi-rp-guide-section">
        <span className="mi-rp-title">Also on the web</span>
        <Row icon="code" title="Copy as code" text="SVG, JSX, Vue or HTML." />
        <Row icon="download" title="Download" text="SVG, or PNG up to 512px." />
        <Row icon="stack" title="Export in bulk" text="Copy or download many at once." />
      </section>

      <section className="mi-rp-guide-section">
        <span className="mi-rp-title">Stay in the loop</span>
        <Row icon="people" title="Community" text="Tips, news and new plugins." href={COMMUNITY_URL} />
        <Row {...RELEASE_NOTES} text="Everything new in Motvin." />
      </section>
    </div>
  );
}
