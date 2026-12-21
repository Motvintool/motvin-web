'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLandingLibrary, type LandingApp } from '@/components/landing/inspirations/useLandingLibrary';
import { HeroLogoSlot, useAppLogoPicks } from '@/components/landing/HeroAppLogos';
import { FIGMA_PLUGINS, type FigmaPlugin } from '@/lib/figma/plugin';
import { BentoShuffle } from '@/components/shared/BentoShuffle';
import { FigmaMark } from './FigmaMark';
import { IconsDemo, useDemoArt, Vector, type Art } from './IconsDemo';
import { PluginDemo } from './PluginDemo';

// The line under "Get the plugins", from each plugin's status (src/lib/figma/plugin.ts).
const LIVE_COUNT = FIGMA_PLUGINS.filter((p) => p.status === 'live').length;
const GET_LEAD =
  LIVE_COUNT === FIGMA_PLUGINS.length
    ? 'Both are on Figma now. Free, with one Motvin account.'
    : LIVE_COUNT > 0
      ? 'One is on Figma now, one is coming soon. Free, with one Motvin account.'
      : 'Both are coming to Figma soon. Free, with one Motvin account.';

/**
 * The /plugins page: every Motvin plugin for Figma. The hero, a card for each plugin (FIGMA_PLUGINS, so a new one
 * shows up by adding it there), then a section per plugin: Inspiration (its demo window, the three ways screens
 * get in, what it does, Copy to Figma step by step) and Icons, Illustrations & Logos (what is in it, what it
 * does), and one FAQ for all of them. Reuses the landing page's heading classes and /mcp's hero, steps and FAQ
 * styles; its own classes are prefixed plg-.
 */

const FIGMA_MARK = <FigmaMark />;

/**
 * The ways in, as small playful illustrations (plugins.css .plg-il-*): a command menu, keyboard keys, stacked screen
 * cards, a strip of real logos, named cursors, a busy button. Each one sits in the feature section's stage.
 */
const MAG = <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4" /></svg>;
const CURSOR = <svg className="plg-il-cursor" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3 20 10.5 13 12.5 10.5 20Z" /></svg>;

/**
 * 1 · Search screens: real apps from the library as staggered rows, the furthest fading out, each with its logo and
 * an Add button; the front one already added. Until the library loads, the logos are soft placeholders.
 */
const SEARCH_ROWS = ['is-ghost is-left', 'is-far is-right', 'is-mid is-left', 'is-front is-right'];

function WaySearch({ apps }: { apps: LandingApp[] }) {
  const picks = apps.filter((app) => app.logo && !app.wide).slice(0, SEARCH_ROWS.length);
  return (
    <div className="plg-way-art plg-il">
      <div className="plg-il-apps">
        {SEARCH_ROWS.map((row, i) => {
          const app = picks[i];
          const front = i === SEARCH_ROWS.length - 1;
          return (
            <span key={row} className={row}>
              {app?.logo ? <img src={app.logo} alt="" width={34} height={34} /> : <i />}
              <b>{app?.name ?? 'App'}<em>{app ? `${app.industry} · iOS` : 'iOS'}</em></b>
              <u className={front ? undefined : 'is-light'}>{front ? 'Added' : 'Add'}</u>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** 2 · Copy from motvin.com: what was copied, then ⌘ V as big keys, ⌘ held down. */
function WayCopy() {
  return (
    <div className="plg-way-art plg-il">
      <span className="plg-il-chip"><span className="plg-il-chip-mark is-figma">{FIGMA_MARK}</span>Copied on motvin.com<i className="plg-il-chip-ok"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></i></span>
      <div className="plg-il-keys">
        <kbd className="is-down">⌘</kbd>
        <kbd>V</kbd>
      </div>
    </div>
  );
}

/** 3 · A whole flow: the flow's name with its step count, over its screens stacked in order like cards. */
function WayFlow() {
  return (
    <div className="plg-way-art plg-il">
      <span className="plg-il-chip"><span className="plg-il-chip-mark is-match"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h6v12H3ZM15 6h6v12h-6Z" /><path d="M10.5 12h3" /></svg></span>Onboarding flow<em>4 steps</em></span>
      <div className="plg-il-stack">
        <span className="is-back-2" />
        <span className="is-back-1" />
        <span className="is-front"><i className="plg-il-avatar" /><i className="plg-il-bar is-long" /><i className="plg-il-bar" /><i className="plg-il-bar is-btn" /></span>
      </div>
    </div>
  );
}

/** 6 · Select several: three icons ticked in a row, and the bar ready to add them together. */
function IconWaySeveral({ icons }: { icons: Art[] }) {
  const row = [icons[1], icons[5], icons[6], icons[33], icons[36]].filter(Boolean);
  return (
    <div className="plg-way-art plg-il">
      <div className="plg-il-pop">
        <span className="plg-il-pop-head"><b>3 selected</b><em>up to 20</em></span>
        <span className="plg-il-pop-actions"><u className="is-light">Clear</u><u>Add 3 to canvas</u></span>
      </div>
      <div className="plg-il-logos">
        {row.map((art, i) => (
          <i key={`${art.name}-${i}`} className={i < 3 ? 'is-on' : ''}><Vector art={art} color="#141414" className="plg-wi-art" /></i>
        ))}
      </div>
    </div>
  );
}

/** 4 · Search icons and logos: a popover asking what to add, over a strip of real brand logos. */
function IconWaySearch({ logos }: { logos: Art[] }) {
  return (
    <div className="plg-way-art plg-il">
      <div className="plg-il-pop">
        <span className="plg-il-pop-head">{MAG}<b>Logos</b><em>10,000+ brands</em></span>
        <span className="plg-il-pop-actions"><u className="is-light">Icons</u><u>Add logo</u></span>
      </div>
      <div className="plg-il-logos">
        {logos.slice(0, 6).map((art, i) => (
          <i key={art.name} className={i === 0 ? 'is-on' : ''}><Vector art={art} className="plg-wi-art" /></i>
        ))}
      </div>
    </div>
  );
}

/** 5 · Swap a layer: the plugin's bar, and two named cursors trading one icon for another. */
function IconWaySwap({ icons }: { icons: Art[] }) {
  return (
    <div className="plg-way-art plg-il">
      <div className="plg-il-board">
        <span className="plg-il-board-bar"><em>1 layer selected</em><u className="is-light">Cancel</u><u>Swap</u></span>
        <span className="plg-il-board-lines"><i /><i /></span>
        <span className="plg-il-tag is-from">{icons[0] ? <Vector art={icons[0]} color="#8a5a00" className="plg-wi-art" /> : null}home</span>
        <span className="plg-il-arrow-c">{CURSOR}</span>
        <span className="plg-il-tag is-to">{icons[29] ? <Vector art={icons[29]} color="#fff" className="plg-wi-art" /> : null}home-star</span>
        <span className="plg-il-arrow-c is-to">{CURSOR}</span>
      </div>
    </div>
  );
}

/** What the plugin does, for the scrolling wall (as on /mcp): a small line icon in the site's sharp style, a title, one line. */
const FEATURES = [
  { title: 'Screens and whole flows', text: 'Add one screen, or every step of a flow in order.', icon: <><path d="M3 6h6v12H3ZM15 6h6v12h-6Z" /><path d="M10.5 12h3" /></> },
  { title: 'Platforms kept apart', text: 'iOS, Web Apps and Webs never mix in your results.', icon: <><path d="M3 5h12v9H3ZM7 18h4" /><path d="M17 9h4v10h-4Z" /></> },
  { title: 'Filters like the site', text: 'Type, app, industry, style, UI element and colour.', icon: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><path d="M13 5h4v4h-4ZM7 15h4v4H7Z" /></> },
  { title: 'Select several', text: 'Tick a few screens and add them side by side.', icon: <><path d="M3.5 3.5h16v7.5M3.5 3.5v16H11" /><path d="M14 14 21 16.4 18 17.6 16.6 20.8Z" /></> },
  { title: 'Shuffle for ideas', text: 'Not sure yet? Get a fresh mix of real screens.', icon: <><path d="M3 17h4.5l9-10H21M3 7h4.5l2.6 2.9M13.9 14.1l2.6 2.9H21" /><path d="m18 4 3 3-3 3M18 14l3 3-3 3" /></> },
  { title: 'Captions and links', text: 'Every screen keeps its app, type and source link.', icon: <><path d="M5 3h14v11H5Z" /><path d="M5 18h9M5 21h6" /></> },
  { title: 'Lands where you look', text: 'Centred in view, or right beside your selection.', icon: <><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /><path d="M10 10h4v4h-4Z" /></> },
  { title: 'Fits your setup', text: 'Light, dark or Figma’s theme, resizable from any side.', icon: <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" stroke="none" /></> },
];

/** What the Icons, Illustrations & Logos plugin does: the same card style as Inspiration's wall. */
const ICON_FEATURES = [
  { title: 'Search every set at once', text: 'One search across 243 icon sets, logos and illustrations.', icon: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></> },
  { title: 'Any colour, any stroke', text: 'Pick a swatch or any colour, a size and a stroke before you add.', icon: <><path d="M12 3a9 9 0 0 0 0 18c1.1 0 1.8-.8 1.8-1.8 0-1-.9-1.4-.9-2.4 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3Z" /></> },
  { title: 'Select several', text: 'Tick up to 20 and drop them onto the canvas together.', icon: <><path d="M4 4h16v16H4Z" /><path d="m8 12 3 3 5-6" /></> },
  { title: 'Swap in one click', text: 'Replace the layers you selected with another icon, logo or illustration.', icon: <path d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5" /> },
  { title: 'Logos in colour or mono', text: 'Full-colour brand marks, or single-colour versions for any mockup.', icon: <><path d="M4 4h7v7H4Z" /><circle cx="17.5" cy="7.5" r="3.5" /><path d="M4 20l3.5-6 3.5 6ZM14 14h7v7h-7Z" /></> },
  { title: 'Clean, editable vectors', text: 'Real paths, not images, each library in its own neat section.', icon: <><path d="M4 4h6M4 4v6M20 20h-6M20 20v-6" /><path d="m9 9 8 3.2-3.2 1.4L12.4 17Z" /></> },
];

/** Both plugins' features, for the one wall: Inspiration's, then Icons'. */
const ALL_FEATURES = [...FEATURES, ...ICON_FEATURES];

const FAQ = [
  { q: 'Are the plugins free?', a: 'Yes. Both are free to use. Browsing needs no account; adding to your canvas asks you to sign in once with your free Motvin account.' },
  { q: 'Do I need a separate account for each plugin?', a: 'No. One Motvin account signs you in to every Motvin plugin. Sign in once in each plugin and it stays signed in on your computer.' },
  { q: 'How do I sign in?', a: 'Click anything to add it, then Sign in with Motvin. A browser tab opens on motvin.com; check the code matches and click Allow. The plugin signs itself in and adds what you clicked.' },
  { q: 'How does Copy to Figma work?', a: 'In Motvin — Inspiration: on motvin.com, open a screen or flow (or select several) and choose Copy to Figma. Only a short code is copied. Open the plugin in Figma and press ⌘V: it looks the screens up and adds them.' },
  { q: 'Are screens and icons editable?', a: 'Icons, logos and illustrations arrive as real vector layers you can edit point by point. App screens arrive as full-resolution images sized to the real device, to use as references or a base to design over.' },
  { q: 'Do the plugins use AI or upload my file?', a: 'No. The plugins only search Motvin’s library for the words you type; nothing about your file leaves Figma. Your sign-in and settings stay on your computer.' },
  { q: 'Will there be more plugins?', a: 'Yes. Every new Motvin plugin will show up on this page, and works with the same Motvin account.' },
];

function formatCount(value: number): string {
  return value >= 1000 ? `${Math.floor(value / 1000)},${String(value % 1000).padStart(3, '0')}` : String(value);
}

/** Each plugin's mark in the hero's toggle (24×24, stroke = currentColor). */
const PICKER_ICON: Record<string, ReactNode> = {
  // Inspiration: sparkles.
  inspiration: <><path d="M10 4.5c.6 3.6 1.9 4.9 5.5 5.5-3.6.6-4.9 1.9-5.5 5.5-.6-3.6-1.9-4.9-5.5-5.5 3.6-.6 4.9-1.9 5.5-5.5Z" /><path d="M17.5 14.5c.3 1.8.9 2.4 2.7 2.7-1.8.3-2.4.9-2.7 2.7-.3-1.8-.9-2.4-2.7-2.7 1.8-.3 2.4-.9 2.7-2.7Z" /></>,
  // Icons: a heart.
  icons: <path d="M12 20s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.1a4.4 4.4 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20Z" />,
};

/**
 * What the hero says: the same for every plugin, so switching plugins changes only the window and the sections below.
 * No counts. The first line stays about as long as "Real app screens," so it clears the floating logos either side.
 */
const HERO_TITLE: [string, string] = ['Every app and icon,', 'right on your canvas'];
const HERO_LEAD: [string, string] = [
  'Search real app screens, icons, logos and illustrations without leaving Figma,',
  'then drop them in as clean, editable layers.',
];

/**
 * The hero, as before, for every plugin: a toggle docked on the Figma window picks one (FIGMA_PLUGINS; a new plugin
 * is one more tab), and the window changes to it, and so do the sections below; the headline, lead and button stay the
 * same for every plugin. Inspiration plays its live demo;
 * Icons shows its plugin and finished canvas.
 */
function Hero({ apps, slug, onPick }: { apps: LandingApp[]; slug: string; onPick: (slug: string) => void }) {
  const { logos, picks, next } = useAppLogoPicks();
  const plugin = FIGMA_PLUGINS.find((p) => p.slug === slug) ?? FIGMA_PLUGINS[0];
  const [l1, l2] = HERO_LEAD;
  const [t1, t2] = HERO_TITLE;
  return (
    <section className="mh plg-hero" aria-labelledby="plg-title">
      <div className="mh-card plg-hero-card">
        <div className="mh-glow" aria-hidden="true" />
        {/* The headline with the home page's floating app logos either side (landing.css .hero-floating-graphics):
            real logos from the library; clicking one swaps in another app. */}
        <div className="plg-title-wrap">
          <h1 className="mh-title" id="plg-title">
            {t1}
            {t2 ? <><br />{t2}</> : null}
          </h1>
          <div className="hero-floating-graphics plg-floats" aria-hidden="true">
            <div className="container-left">
              <img alt="" className="hero-float hf-l-sparkle" src="/ASSET/Icons/imgI2.svg" width={35} height={35} />
              <img alt="" className="hero-float hf-l-at" src="/ASSET/Icons/imgI4.svg" width={40} height={40} />
              <HeroLogoSlot className="hf-l-app1" fallback="/ASSET/landing/hero-app-icon-1.webp" slot={0} logos={logos} picks={picks} onNext={next} />
              <HeroLogoSlot className="hf-l-app2" fallback="/ASSET/landing/hero-app-icon-2.webp" slot={1} logos={logos} picks={picks} onNext={next} />
            </div>
            <div className="container-right">
              <img alt="" className="hero-float hf-r-gear" src="/ASSET/Icons/imgI7.svg" width={40} height={40} />
              <HeroLogoSlot className="hf-r-app3" fallback="/ASSET/landing/hero-app-icon-3.webp" slot={2} logos={logos} picks={picks} onNext={next} />
              <HeroLogoSlot className="hf-r-app4" fallback="/ASSET/landing/hero-app-icon-4.webp" slot={3} logos={logos} picks={picks} onNext={next} />
              <img alt="" className="hero-float hf-r-sparkle" src="/ASSET/landing/hero-sparkle-green.svg" width={35} height={35} />
            </div>
          </div>
        </div>
        <p className="mh-lead">
          {l1}
          {l2 ? <>{' '}<br className="mh-lead-break" />{l2}</> : null}
        </p>
        <div className="mh-actions">
          {/* Scrolls to every plugin, side by side (PluginBento), to pick one there. */}
          <a href="#plg-get" className="mh-cta" onClick={scrollToPlugins}>
            <span className="mh-cta-plus plg-cta-figma" aria-hidden="true">{FIGMA_MARK}</span>
            Get the Figma plugins
          </a>
        </div>
        {/* The plugins as a toggle, docked on the Figma window it switches (each plugin's own mark and name);
            a new plugin is one more option. */}
        <div className="plg-switch" role="tablist" aria-label="Motvin plugins for Figma">
          {FIGMA_PLUGINS.map((p) => (
            <button key={p.slug} type="button" role="tab" aria-selected={p.slug === plugin.slug} className={`is-${p.slug}${p.slug === plugin.slug ? ' is-on' : ''}`} onClick={() => onPick(p.slug)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{PICKER_ICON[p.slug] ?? PICKER_ICON.inspiration}</svg>
              {/* The full name, or on phones its first word ("Icons"), so both tabs fit the window. */}
              <span className="plg-switch-full">{p.name.replace(/^Motvin — /, '')}</span>
              <span className="plg-switch-short">{p.name.replace(/^Motvin — /, '').split(',')[0]}</span>
            </button>
          ))}
        </div>
        {/* Stays on the page across switches, so the scroll animation (PluginsAnimations) moves whichever window
            is in it and never has to be set up again (which would re-pin the hero and jolt the floating logos). */}
        <div className="plg-demo-slot">{plugin.slug === 'inspiration' ? <PluginDemo apps={apps} /> : <IconsDemo />}</div>
      </div>
    </section>
  );
}

/** The hero's and the closing section's button: a smooth scroll down to every plugin (#plg-get). */
export function scrollToPlugins(event: React.MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById('plg-get');
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  window.history.replaceState(null, '', '#plg-get');
}

/**
 * "Get the plugins": every plugin as a bento, in /mcp's "Connect your tool" tiles (mcp.css .mcl-bento): a large
 * card per plugin (FIGMA_PLUGINS: its cover, name, line and the way in), and small cards for what they share.
 * A new plugin is one more large card; the grid flows.
 */
const PANEL_TILES = Array.from({ length: 6 }, (_, i) => <b key={i} />);

/**
 * What the plugins share, as the bento's small cards, each with a small picture of it (`art`, plugins.css .plg-ba-*).
 * `area` places each in the staggered grid (plugins.css .plg-bento): the plugins sit in opposite corners (p0 top
 * left, p1 bottom right) and these fill around them; `wide` cards put their picture beside the text. A third
 * plugin needs a new row of areas there.
 */
const SHARED: { area: string; title: string; text: string; wide?: boolean; art: ReactNode }[] = [
  {
    area: 'free',
    title: 'Free',
    text: 'Both plugins, no credit card',
    art: <span className="plg-ba-price"><b>$0</b></span>,
  },
  {
    area: 'acct',
    title: 'One account',
    text: 'Sign in once with Motvin',
    // A signed-in account card: the person, then both plugins (the hero toggle's marks), each ticked.
    art: (
      <span className="plg-ba-acct">
        <span className="plg-ba-acct-who">
          <span><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg></span>
          <i /><i />
        </span>
        <span className="plg-ba-acct-app is-inspiration"><svg viewBox="0 0 24 24">{PICKER_ICON.inspiration}</svg>Inspiration<b><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></b></span>
        <span className="plg-ba-acct-app is-icons"><svg viewBox="0 0 24 24">{PICKER_ICON.icons}</svg>Icons<b><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></b></span>
      </span>
    ),
  },
  {
    area: 'theme',
    wide: true,
    title: 'Light or dark',
    text: 'Each plugin follows Figma’s theme, so it looks at home in your file.',
    // The same plugin panel, light and dark.
    art: (
      <span className="plg-ba-theme">
        <span className="plg-ba-panel is-light"><i /><span>{PANEL_TILES}</span></span>
        <span className="plg-ba-panel is-dark"><i /><span>{PANEL_TILES}</span></span>
      </span>
    ),
  },
  {
    area: 'find',
    wide: true,
    title: 'Search inside Figma',
    text: 'Find screens, icons and logos without leaving the file you are in.',
    art: (
      <span className="plg-ba-find">
        <span className="plg-ba-search">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4" /></svg>
          onboarding<i />
        </span>
        <span className="plg-ba-chips"><span className="is-on">Screens</span><span>Icons</span><span>Logos</span></span>
      </span>
    ),
  },
  {
    area: 'layers',
    title: 'Clean layers',
    text: 'Named and ready to edit',
    // A Layers panel: the frame, then the vectors in it, one selected.
    art: (
      <span className="plg-ba-layers">
        <span><svg viewBox="0 0 24 24"><path d="M8 3v18M16 3v18M3 8h18M3 16h18" /></svg>Frame</span>
        <span className="is-in"><svg viewBox="0 0 24 24"><path d="m12 3 8 9-8 9-8-9Z" /></svg>home</span>
        <span className="is-in is-on"><svg viewBox="0 0 24 24"><path d="m12 3 8 9-8 9-8-9Z" /></svg>heart</span>
      </span>
    ),
  },
];

type Way = { title: string; text: string; short: string; icon: ReactNode; art: ReactNode };

/**
 * "Every way to bring them in" as an interactive feature section: the ways as a numbered list beside one large
 * picture of the way that is picked (with its mark, name and line). The picked row fills a thin bar; when it is full
 * the next way comes up. Clicking a row picks it; pointing at the section pauses it. Under reduced motion nothing
 * moves on its own.
 */
function WaysFeature({ ways }: { ways: Way[] }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const next = () => setActive((i) => (i + 1) % ways.length);

  return (
    <div className={`plg-wf${paused ? ' is-paused' : ''}`} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="plg-wf-stage">
        {ways.map((way, i) => (
          <div key={way.title} className={`plg-wf-art is-tone-${i}${i === active ? ' is-on' : ''}`} aria-hidden={i !== active} inert={i !== active || undefined}>
            {way.art}
            {/* The way's mark, name and line under its illustration, as on a feature card. */}
            <div className="plg-wf-cap">
              <span className="plg-wf-cap-head"><svg viewBox="0 0 24 24" className={`is-${i}`}>{way.icon}</svg><b>{way.title}</b></span>
              <span>{way.text}</span>
            </div>
          </div>
        ))}
      </div>
      <ol className="plg-wf-list">
        {ways.map((way, i) => (
          <li key={way.title}>
            <button type="button" className={i === active ? 'is-on' : ''} aria-pressed={i === active} onClick={() => setActive(i)}>
              <span className="plg-wf-num">{String(i + 1).padStart(2, '0')}</span>
              <b>{way.title}</b>
              <span className="plg-wf-short">{way.short}</span>
              {/* Its fill (::after) running out brings the next way up; under reduced motion it is hidden and never runs. */}
              {i === active ? <i key={active} className="plg-wf-bar" onAnimationEnd={next} /> : null}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * A plugin's large card in the bento. Its cover plays the plugin's promo film (plugin.video), muted and looping while
 * the card is on screen, paused when it scrolls away, and never on its own under reduced motion. The sound button
 * sits beside the card's link, not in it (no button inside a link), over the cover's corner; it turns the sound on
 * (and plays) or off.
 */
function PluginCard({ plugin, area }: { plugin: FigmaPlugin; area: string }) {
  const live = plugin.status === 'live';
  const videoRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) video.pause();
        else if (!reduced || !video.muted) void video.play().catch(() => {});
      },
      { threshold: 0.4 },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  const toggleSound = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    if (!video.muted) void video.play().catch(() => {});
  };

  const body = (
    <>
      <span className="plg-bento-cover">
        {plugin.video ? (
          <video ref={videoRef} src={plugin.video} poster={plugin.cover} muted loop playsInline preload="metadata" aria-label={`${plugin.name} promo film`} />
        ) : (
          <img src={plugin.cover} alt="" width={1920} height={1080} loading="lazy" />
        )}
      </span>
      <span className="mcl-tile-text">
        <b>{plugin.name}</b>
        <span>{plugin.tagline}</span>
      </span>
      <span className={`plg-bento-get${live ? '' : ' is-soon'}`}>
        <span aria-hidden="true">{FIGMA_MARK}</span>
        {live ? 'Open in Figma' : 'Coming to Figma soon'}
      </span>
      {live ? <img className="mcl-tile-arrow" src="/ASSET/Icons/Motvin/view-apps.svg" alt="" width={18} height={18} aria-hidden="true" /> : null}
    </>
  );
  return (
    <li className="is-xl plg-bento-plugin" style={{ gridArea: area }}>
      {live ? (
        <a href={plugin.url} className="mcl-tile" target="_blank" rel="noopener noreferrer">{body}</a>
      ) : (
        <div className="mcl-tile is-soon">{body}</div>
      )}
      {plugin.video ? (
        <button type="button" className="plg-bento-sound" onClick={toggleSound} aria-pressed={!muted} aria-label={muted ? `Play ${plugin.name}'s film with sound` : 'Mute the film'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4Z" />
            {muted ? <path d="m16 9.5 5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />}
          </svg>
        </button>
      ) : null}
    </li>
  );
}

/** Also the landing page's plugins section (ToolsSections), which adds a link to /plugins under the lead (`action`). */
/**
 * The order the bento's tiles trade places in when `shuffle` is on, one step at a time, each a swap between tiles of
 * the same shape so the grid keeps its layout: the small squares in pairs, then the two wide ones. The two plugins'
 * video cards always stay where they are.
 */
const SHUFFLE_STEPS: [string, string][][] = [
  [
    ['free', 'acct'],
    ['layers', 'more'],
  ],
  [['theme', 'find']],
  [
    ['free', 'layers'],
    ['acct', 'more'],
  ],
];
export function PluginBento({ action, shuffle = false }: { action?: ReactNode; shuffle?: boolean }) {
  const grid = (
    <ul className="mcl-bento plg-bento">
      {FIGMA_PLUGINS.map((plugin, index) => (
        <PluginCard key={plugin.slug} plugin={plugin} area={`p${index}`} />
      ))}
      {SHARED.map((item) => (
        <li key={item.title} className={item.wide ? 'is-wide' : undefined} style={{ gridArea: item.area }} data-tile={item.area}>
          <div className="mcl-tile is-static">
            <span className="plg-ba" aria-hidden="true">{item.art}</span>
            <span className="mcl-tile-text">
              <b>{item.title}</b>
              <span>{item.text}</span>
            </span>
          </div>
        </li>
      ))}
      <li style={{ gridArea: 'more' }} data-tile="more">
        <div className="mcl-tile is-static is-more-soon">
          {/* An empty plugin slot waiting to be filled: a dashed tile with a plus. */}
          <span className="plg-more-slot" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M12 7v10M7 12h10" /></svg>
          </span>
          <span className="mcl-tile-text">
            <b>More on the way</b>
            <span>New plugins show up here</span>
          </span>
        </div>
      </li>
    </ul>
  );
  return (
    <section className="mcpp-setup plg-get" id="plg-get" aria-labelledby="plg-get-title">
      <div className="lpi-heading">
        <h2 className="lpi-title" id="plg-get-title">Get the plugins</h2>
        <p className="lpi-lead">{GET_LEAD}</p>
        {action}
      </div>
      {/* On the landing page the small and wide tiles trade places in a loop; on /plugins they stay put. */}
      {shuffle ? (
        <BentoShuffle steps={SHUFFLE_STEPS} place="area">
          {grid}
        </BentoShuffle>
      ) : (
        grid
      )}
    </section>
  );
}

export function PluginsLanding() {
  const { apps, counts } = useLandingLibrary();
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const faqId = useId();
  const [inspiration] = FIGMA_PLUGINS;
  // The plugin picked in the hero's toggle: only its window changes; the sections below cover every plugin.
  const [slug, setSlug] = useState(inspiration.slug);
  const art = useDemoArt();

  return (
    <>
      <Hero apps={apps} slug={slug} onPick={setSlug} />

      <PluginBento />

      {/* Below the hero, one page for every plugin: the hero's toggle changes only its window. */}
      <section className="plg-ways" aria-labelledby="plg-ways-title">
        <div className="lpi-heading">
          <h2 className="lpi-title" id="plg-ways-title">Every way to bring them in</h2>
          <p className="lpi-lead">Search, paste, add whole flows, swap or pick several. Every route ends on your Figma canvas.</p>
        </div>

        <WaysFeature
          ways={[
            { title: 'Search screens', short: 'Real app screens and flows, inside Figma.', text: 'Search the library in the plugin and click a screen to add it.', icon: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4" /></>, art: <WaySearch apps={apps} /> },
            { title: 'Copy from motvin.com', short: 'Copy on the site, paste with ⌘V.', text: 'Choose Copy to Figma on the site, then press ⌘V in the plugin.', icon: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>, art: <WayCopy /> },
            { title: 'Add a whole flow', short: 'Every step of a flow, in order.', text: 'Pick a flow and every screen lands on your canvas, step by step.', icon: <><path d="M3 6h6v12H3ZM15 6h6v12h-6Z" /><path d="M10.5 12h3" /></>, art: <WayFlow /> },
            { title: 'Search icons and logos', short: '243 icon sets and 10,000+ logos in one search.', text: 'Search every icon set, logo and illustration, and click one to add it.', icon: <><path d="M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4Z" /><circle cx="17" cy="17" r="3" /></>, art: <IconWaySearch logos={art?.logos ?? []} /> },
            { title: 'Swap a layer', short: 'Replace a selected icon in one click.', text: 'Select an icon on your canvas, press Swap, and click its replacement.', icon: <path d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5" />, art: <IconWaySwap icons={art?.home ?? []} /> },
            { title: 'Select several', short: 'Tick a few icons and add them together.', text: 'Tick up to 20 icons, logos or illustrations and add them in one go.', icon: <><path d="M4 4h16v16H4Z" /><path d="m8 12 3 3 5-6" /></>, art: <IconWaySeveral icons={art?.home ?? []} /> },
          ]}
        />
      </section>

      <section className="plg-features" aria-labelledby="plg-features-title">
        <div className="lpi-heading">
          <h2 className="lpi-title" id="plg-features-title">Made for how designers work</h2>
          <p className="lpi-lead">
            The whole Motvin library in Figma: {counts ? `${formatCount(counts.screens)} real app screens and ${formatCount(counts.flows)} flows` : 'real app screens and flows'}, 243 icon sets, 10,000+ logos and 600+ illustrations.
          </p>
        </div>
        {/* Both plugins' features on one wall, three columns scrolling in a zigzag (up, down, up), like /mcp's tools:
            each column holds every card in a different order, twice over to close the loop; the copies are hidden
            from screen readers. It keeps moving on hover (plugins.css). */}
        <div className="mcpp-wall">
          {[0, 1, 2].map((col) => {
            const offset = Math.round((ALL_FEATURES.length * col) / 3);
            const column = [...ALL_FEATURES.slice(offset), ...ALL_FEATURES.slice(0, offset)];
            return (
              <ul key={col} className={`mcpp-wall-col${col % 2 ? ' is-down' : ''}`} aria-hidden={col > 0 || undefined}>
                {[...column, ...column].map((feature, i) => (
                  <li key={`${feature.title}-${i}`} className="mcpp-tool plg-feature" aria-hidden={i >= column.length || undefined}>
                    <svg className="plg-feature-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
                      {feature.icon}
                    </svg>
                    <h3>{feature.title}</h3>
                    <p>{feature.text}</p>
                  </li>
                ))}
              </ul>
            );
          })}
        </div>
      </section>

      <section className="mcpp-steps plg-copy" id="plg-copy" aria-labelledby="plg-copy-title">
        <div className="lpi-heading">
          <h2 className="lpi-title" id="plg-copy-title">Copy to Figma</h2>
          <p className="lpi-lead">No downloads, no dragging files around. Copy screens on the website, paste them in Figma.</p>
        </div>
        <ol className="mcpp-steps-list plg-steps-list">
          <li><b>1</b><h3>Pick on motvin.com</h3><p>Open a screen or a flow, or select several screens in a row.</p></li>
          <li><b>2</b><h3>Copy to Figma</h3><p>From the button, the ··· menu or a right-click. Only a short code is copied.</p></li>
          <li><b>3</b><h3>Press ⌘V in the plugin</h3><p>Open {inspiration.name} in Figma and paste: the screens land in step order, with captions.</p></li>
        </ol>
      </section>

      <section className="mcpp-faq" aria-labelledby="plg-faq-title">
        <div className="lpi-heading">
          <h2 className="lpi-title" id="plg-faq-title">Questions</h2>
        </div>
        <div className="mcpp-faq-list">
          {FAQ.map((item, index) => {
            const open = index === openFaq;
            const answerId = `${faqId}-${index}`;
            return (
              <div key={item.q} className={`mcpp-faq-item${open ? ' is-open' : ''}`}>
                <button type="button" className="mcpp-faq-q" aria-expanded={open} aria-controls={answerId} onClick={() => setOpenFaq(open ? null : index)}>
                  {item.q}
                  <span className="mcpp-faq-icon" aria-hidden="true" />
                </button>
                <div className="mcpp-faq-a" id={answerId} role="region" hidden={!open}>
                  <p>{item.a}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
