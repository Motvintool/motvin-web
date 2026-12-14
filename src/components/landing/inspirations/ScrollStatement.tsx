'use client';

import { useEffect, useRef, useState } from 'react';
import type { LandingApp } from './useLandingLibrary';

const LEAD = 'Motvin is a library of real app design.';
const REST =
  'Browse screens, flows, patterns and UI elements from shipped apps.';

/** Words that name a kind of content get a chip before them: a real app's logo, the nth one with a logo. */
const CHIP: Record<string, number> = { 'screens,': 0, 'flows,': 1, patterns: 2, UI: 3 };

/**
 * Jitter-style statement: the lead sentence is always dark, and the rest of the paragraph darkens
 * word by word as it scrolls up through the screen, its kinds of content lighting up their chips as they go.
 */
export function ScrollStatement({ apps }: { apps: LandingApp[] }) {
  // From the end of the library's list, so the chips differ from the logo strip just above (which starts at the top).
  const logos = apps.filter((app) => app.logo).slice(-4);
  const ref = useRef<HTMLParagraphElement>(null);
  const words = REST.split(' ');
  const [lit, setLit] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      frame = requestAnimationFrame(() => setLit(words.length));
      return () => cancelAnimationFrame(frame);
    }
    const update = () => {
      frame = 0;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      // 0 when the paragraph's top reaches 85% down the screen, 1 when its bottom passes 40%.
      const progress = (vh * 0.85 - rect.top) / (rect.height + vh * 0.45);
      setLit(Math.round(Math.min(1, Math.max(0, progress)) * words.length));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [words.length]);

  return (
    <section className="lpi-statement">
      <p className="lpi-statement-text" ref={ref}>
        <span className="is-lit">{LEAD}</span>{' '}
        {words.map((word, i) => {
          const chip = word in CHIP;
          const app = chip ? logos[CHIP[word]] : undefined;
          return (
            <span key={i} className={i < lit ? 'is-lit' : undefined}>
              {/* Until the library loads, a soft empty tile holds the logo's place. */}
              {chip ? (
                <span className="lpi-statement-chip" aria-hidden="true">
                  {app ? <img src={app.logo!} alt="" width={64} height={64} loading="lazy" /> : null}
                </span>
              ) : null}
              {word}{' '}
            </span>
          );
        })}
      </p>
    </section>
  );
}
