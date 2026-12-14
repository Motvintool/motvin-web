'use client';

import { gsap } from 'gsap';
import { Fragment, useEffect, useRef } from 'react';
import { useAppLogoPicks } from './HeroAppLogos';
import { HeroLogoField } from './HeroLogoField';

/**
 * Hero — Figma "Design-Post-Site" node 1360:14057.
 *
 * A plain two-line headline whose letters turn into small design icons near
 * the pointer. The scroll timeline lives in LandingAnimations.
 */

// Letters near the pointer turn into small sharp-cornered design icons, then settle back as it moves on.
const icon = (body: string) =>
  `<svg class="hero-ch-icon" viewBox="1.5 1.5 21 21" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${body}</svg>`;
// Each drawn to fill the same 3–21 box (strokes included), so all read as one size; the circle and the spiky
// sparkle reach a touch further, since round and pointed shapes look smaller than square ones at the same size.
const SCRAMBLE_ICONS = [
  // Pen tool
  icon(
    '<path d="M12 3 4.5 12.6 8.8 21h6.4l4.3-8.4z" fill="currentColor" stroke="none"/><circle cx="12" cy="12.6" r="1.8" fill="#fff" stroke="none"/>',
  ),
  // Cursor
  icon('<path d="M4 3l17 7.6-7.4 2.6L10.6 21z" fill="currentColor" stroke="none"/>'),
  // Frame
  icon('<path d="M7.5 3.5v13h13M3.5 7.5h13v13"/>'),
  // Square
  icon('<rect x="4.4" y="4.4" width="15.2" height="15.2"/>'),
  // Circle
  icon('<circle cx="12" cy="12" r="9.2" fill="currentColor" stroke="none"/>'),
  // Triangle
  icon('<path d="M12 3 21.5 20.5h-19z" fill="currentColor" stroke="none"/>'),
  // Sparkle
  icon('<path d="M12 1.6l3.1 7.3 7.3 3.1-7.3 3.1-3.1 7.3-3.1-7.3L1.6 12l7.3-3.1z" fill="currentColor" stroke="none"/>'),
];
// Only the Motvin logo's own four colours (public/ASSET/Icons/motvin-logo.svg).
const SCRAMBLE_COLORS = ['#FF3737', '#874FFF', '#00B6FF', '#24CB71'];
// How close to the pointer a letter must be, in px, and how long it stays a symbol once the pointer leaves it.
const SCRAMBLE_RADIUS = 70;
const SCRAMBLE_HOLD_MS = 520;
// How often a symbol under the pointer swaps for another while it stays there.
const SCRAMBLE_FLICKER_MS = 240;
// Each change (letter to symbol, symbol to symbol, back to the letter) pops in softly instead of snapping.
const SCRAMBLE_POP = { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
const popIn = (ch: HTMLElement) =>
  ch.animate(
    [
      // Solid from the first frame (no fade or blur), so the symbols never look see-through: only a soft pop.
      { transform: 'translateY(0.12em) scale(0.6) rotate(-8deg)' },
      { transform: 'none' },
    ],
    SCRAMBLE_POP,
  );

const pick = <T,>(from: readonly T[]) => from[Math.floor(Math.random() * from.length)];

/** A run of headline text as one span per letter (spaces stay plain), so each letter can be scrambled. */
function Letters({ text }: { text: string }) {
  // Each word's letters sit in a span that never breaks, so a narrow screen wraps between words, not inside one.
  return (
    <>
      {text.split(' ').map((word, w) => (
        <Fragment key={w}>
          {/* The space sits between the word spans, so the line can break there. */}
          {w > 0 ? ' ' : null}
          <span className="hero-word">
            {Array.from(word).map((ch, i) => (
              <span className="hero-ch" data-ch={ch} key={i}>
                {ch}
              </span>
            ))}
          </span>
        </Fragment>
      ))}
    </>
  );
}

/**
 * The scramble: while a mouse moves over the headline, each letter within reach of the pointer shows a random
 * design icon in one of the Motvin logo's colours (swapping now and then while the pointer stays), and turns back into its letter
 * a moment after the pointer moves away. Mouse only; off under reduced motion.
 */
function useHeadlineScramble(title: React.RefObject<HTMLHeadingElement | null>) {
  useEffect(() => {
    const el = title.current;
    if (!el) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const restoreAt = new Map<HTMLElement, number>();
    const swappedAt = new Map<HTMLElement, number>();
    let frame = 0;

    const restore = (ch: HTMLElement) => {
      ch.textContent = ch.dataset.ch ?? '';
      delete ch.dataset.icon;
      delete ch.dataset.color;
      ch.style.color = '';
      ch.style.removeProperty('-webkit-text-fill-color');
      restoreAt.delete(ch);
      swappedAt.delete(ch);
      popIn(ch);
    };

    // Every letter of the headline, in reading order, so a letter can see what its neighbours show.
    const letters = Array.from(el.querySelectorAll<HTMLElement>('.hero-ch'));
    // A random choice that differs from what the letters within two places either side show (and from what this one
    // showed), so the same icon or colour never sits side by side.
    const pickApart = (ch: HTMLElement, count: number, key: 'icon' | 'color') => {
      const at = letters.indexOf(ch);
      const taken = new Set<string>();
      for (let i = Math.max(0, at - 2); i <= Math.min(letters.length - 1, at + 2); i++) {
        const v = letters[i].dataset[key];
        if (v !== undefined) taken.add(v);
      }
      const free = Array.from({ length: count }, (_, i) => i).filter((i) => !taken.has(String(i)));
      return pick(
        free.length ? free : Array.from({ length: count }, (_, i) => i).filter((i) => String(i) !== ch.dataset[key]),
      );
    };

    const scramble = (ch: HTMLElement, now: number) => {
      const iconAt = pickApart(ch, SCRAMBLE_ICONS.length, 'icon');
      const colorAt = pickApart(ch, SCRAMBLE_COLORS.length, 'color');
      const color = SCRAMBLE_COLORS[colorAt];
      ch.dataset.icon = String(iconAt);
      ch.dataset.color = String(colorAt);
      ch.innerHTML = SCRAMBLE_ICONS[iconAt];
      ch.style.color = color;
      ch.style.setProperty('-webkit-text-fill-color', color);
      swappedAt.set(ch, now);
      popIn(ch);
    };

    // Letters whose time is up turn back, until none are left.
    const tick = () => {
      frame = 0;
      const now = performance.now();
      for (const [ch, at] of restoreAt) if (now >= at) restore(ch);
      if (restoreAt.size) frame = requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const now = performance.now();
      for (const ch of el.querySelectorAll<HTMLElement>('.hero-ch')) {
        const box = ch.getBoundingClientRect();
        const near = Math.hypot(box.left + box.width / 2 - event.clientX, box.top + box.height / 2 - event.clientY);
        if (near > SCRAMBLE_RADIUS) continue;
        if (!swappedAt.has(ch) || now - (swappedAt.get(ch) ?? 0) > SCRAMBLE_FLICKER_MS) scramble(ch, now);
        restoreAt.set(ch, now + SCRAMBLE_HOLD_MS);
      }
      if (!frame && restoreAt.size) frame = requestAnimationFrame(tick);
    };

    el.addEventListener('pointermove', onMove);
    return () => {
      el.removeEventListener('pointermove', onMove);
      if (frame) cancelAnimationFrame(frame);
      for (const ch of [...restoreAt.keys()]) restore(ch);
    };
  }, [title]);
}

export function Hero() {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useHeadlineScramble(titleRef);
  const { logos } = useAppLogoPicks();

  return (
    <section className="hero-section">
      <div className="hero-bg">
        <div className="hero-gradient"></div>
        {/* The app logos coming towards you, like cosmos.so's field (HeroLogoField). */}
        <HeroLogoField logos={logos} />
      </div>

      <div className="hero-content">
        <div className="hero-title-interactive">
          <h1 className="hero-title-rows" ref={titleRef}>
            <span className="hero-title-row">
              <span className="hero-title-text-main">
                <Letters text="Start from real apps," />
              </span>
            </span>
            <span className="hero-title-row">
              <span className="hero-title-text-main">
                <Letters text="not a blank canvas" />
              </span>
            </span>
          </h1>
        </div>

        <p className="hero-subtitle">
          Screens, flows, icons and logos from real products,
          <br className="hero-subtitle-break" /> in your browser, Figma and AI tools.
        </p>

        <div className="hero-cta">
          <a
            href="https://chat.whatsapp.com/JxLUrQpNpaXJ4ido6muIW6?s=cl&p=i&ilr=4"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary-large"
          >
            <span>Join Community</span>
          </a>
          {/* The icons library, as an outlined pill beside Join Community. */}
          <a href="/icons" className="hero-outline-cta">
            Explore icons
            {/* The ↗ arrow from the tool cards (ClientGrid's), the same file. */}
            <img
              className="hero-outline-cta-arrow"
              src="/ASSET/Icons/Motvin/view-apps.svg"
              alt=""
              width={16}
              height={16}
              aria-hidden="true"
            />
          </a>
        </div>

        <div className="hero-demo">
          <div className="demo-window">
            <div className="demo-header">
              <div className="demo-dot" style={{ backgroundColor: '#ff5b59' }}></div>
              <div className="demo-dot" style={{ backgroundColor: '#f5b900' }}></div>
              <div className="demo-dot" style={{ backgroundColor: '#0fc27b' }}></div>
            </div>
            <div className="demo-body">
              <video
                src="/ASSET/Videos/typescale-demo.mp4"
                autoPlay
                loop
                muted
                playsInline
                poster="/ASSET/landing/hero-demo-typescale.webp"
              ></video>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
