'use client';

import { useEffect } from 'react';

/**
 * Liquid glow on the primary CTAs — port of the button effect in JS/index.js.
 * Renders nothing; it attaches to `.btn-primary-large` and
 * `.howitwork-redesign-button` wherever they appear on the page.
 *
 * The glow follows the cursor through --x/--y custom properties the CSS reads.
 * Only the how-it-works button also bounces on hover (retriggered on every
 * enter, forced by a reflow so the animation restarts); the primary CTAs stay
 * still.
 */

const SELECTOR = '.btn-primary-large, .howitwork-redesign-button';

export function ButtonEffects() {
  useEffect(() => {
    const buttons = Array.from(document.querySelectorAll<HTMLElement>(SELECTOR));
    const cleanups: (() => void)[] = [];

    for (const button of buttons) {
      const onMouseMove = (e: MouseEvent) => {
        const rect = button.getBoundingClientRect();
        button.style.setProperty('--x', `${e.clientX - rect.left}px`);
        button.style.setProperty('--y', `${e.clientY - rect.top}px`);
      };

      const onMouseEnter = () => {
        if (!button.classList.contains('howitwork-redesign-button')) return;
        button.classList.remove('jelly-active');
        void button.offsetWidth; // Force reflow so the animation restarts.
        button.classList.add('jelly-active');
      };

      const onAnimationEnd = (e: AnimationEvent) => {
        if (e.animationName === 'howitwork-jelly') button.classList.remove('jelly-active');
      };

      button.addEventListener('mousemove', onMouseMove);
      button.addEventListener('mouseenter', onMouseEnter);
      button.addEventListener('animationend', onAnimationEnd);

      cleanups.push(() => {
        button.removeEventListener('mousemove', onMouseMove);
        button.removeEventListener('mouseenter', onMouseEnter);
        button.removeEventListener('animationend', onAnimationEnd);
      });
    }

    return () => cleanups.forEach((fn) => fn());
  }, []);

  return null;
}
