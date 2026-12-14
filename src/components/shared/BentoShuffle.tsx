'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Makes a bento grid's tiles trade places in a loop, as on the landing page's plugin and MCP grids. Wrap the grid's
 * `<ul>`; each `<li>` it should move carries `data-tile` (its name). Each step in `steps` names pairs of places (by
 * the tile that started there) whose tiles trade them; a pair only swaps when both tiles are the same size right
 * now, so the layout never breaks (a tile that is wide on a desktop but small on a phone sits that one out).
 *
 * A swap happens in place, never across: the leaving tiles rise and soften away, then the arriving ones come up
 * from just below, blurred, and settle sharp, a soft violet-blue light sweeping over them (mcp.css .is-morphing).
 * `place` says how a tile's spot is set: `area` (the grid names its areas; the spot is a grid-area) or `order` (the
 * grid flows; the spot is a position in it). Only while on screen; reduced motion keeps it still.
 */

const EVERY = 4000;
const OUT_MS = 600;
const IN_MS = 1000;

export function BentoShuffle({
  steps,
  place,
  children,
}: {
  steps: [string, string][][];
  place: 'area' | 'order';
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  // The loop restarts only when the steps really change, not each time the parent renders a new array of them.
  const stepsKey = JSON.stringify(steps);

  useEffect(() => {
    const steps = JSON.parse(stepsKey) as [string, string][][];
    const list = rootRef.current?.querySelector('ul');
    if (!list || !steps.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const tileOf = (name: string) => list.querySelector<HTMLElement>(`:scope > [data-tile="${name}"]`);
    // The places, in the order the tiles started in; which place each tile sits in now.
    const places = Array.from(list.querySelectorAll<HTMLElement>(':scope > [data-tile]')).map((li) => li.dataset.tile!);
    const at = new Map(places.map((name) => [name, name]));
    const put = (name: string, spot: string) => {
      const li = tileOf(name);
      if (!li) return;
      if (place === 'area') li.style.gridArea = spot;
      else li.style.order = String(places.indexOf(spot));
    };
    if (place === 'order') places.forEach((name) => put(name, name));

    let visible = false;
    let step = 0;
    let busy = false;
    const observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    observer.observe(list);

    const timer = window.setInterval(async () => {
      if (!visible || document.hidden || busy) return;
      busy = true;
      const swaps = steps[step % steps.length];
      step += 1;
      const moves: [string, string][] = [];
      for (const [a, b] of swaps) {
        const inA = places.find((name) => at.get(name) === a);
        const inB = places.find((name) => at.get(name) === b);
        const tileA = inA && tileOf(inA);
        const tileB = inB && tileOf(inB);
        if (!tileA || !tileB) continue;
        const ra = tileA.getBoundingClientRect();
        const rb = tileB.getBoundingClientRect();
        if (Math.abs(ra.width - rb.width) > 1 || Math.abs(ra.height - rb.height) > 1) continue;
        moves.push([inA, b], [inB, a]);
      }
      const tiles = moves.map(([name]) => tileOf(name)!);
      if (!tiles.length) {
        busy = false;
        return;
      }
      // Out: up a little, softening away.
      await Promise.all(
        tiles.map(
          (tile) =>
            tile.animate(
              [
                { transform: 'none', filter: 'blur(0px)', opacity: 1 },
                { transform: 'translateY(-18px) scale(0.98)', filter: 'blur(6px)', opacity: 0 },
              ],
              { duration: OUT_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
            ).finished,
        ),
      ).catch(() => undefined);
      for (const [name, spot] of moves) {
        at.set(name, spot);
        put(name, spot);
      }
      // In: up from just below the new place, blurred and faint, settling sharp.
      for (const tile of tiles) {
        tile.getAnimations().forEach((animation) => animation.cancel());
        tile.classList.add('is-morphing');
        const motion = tile.animate(
          [
            { transform: 'translateY(18px) scale(0.98)', filter: 'blur(6px)', opacity: 0 },
            { transform: 'none', filter: 'blur(0px)', opacity: 1 },
          ],
          { duration: IN_MS, easing: 'cubic-bezier(0, 0, 0.2, 1)' },
        );
        motion.onfinish = motion.oncancel = () => tile.classList.remove('is-morphing');
      }
      busy = false;
    }, EVERY);

    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [stepsKey, place]);

  return (
    <div ref={rootRef} style={{ display: 'contents' }}>
      {children}
    </div>
  );
}
