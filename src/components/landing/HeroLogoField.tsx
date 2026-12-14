'use client';

import { useEffect, useRef } from 'react';

/**
 * The hero's field of app logos, like cosmos.so's: a sky of tiles spread across the whole first screen, all slowly
 * coming towards you. Each tile sits at a point in 3D (x and y across the screen, z its distance); every frame it
 * comes a little closer, so it drifts outward from the middle, grows and sharpens, and once it has passed by (or
 * gone off the screen) it starts over far away at a new spot, showing the next logo. Far tiles are small,
 * near ones large and crisp, each tilted its own way, and all solid (never see-through). Tiles are only born
 * clear of the words in the middle and move outward, so none ever pass behind the headline; one fades out just
 * before it touches the edge of the hero, so none are cut off.
 *
 * Runs only while the hero is on screen and the tab is visible; under reduced motion the tiles stay where they
 * start.
 */

// Few, with room between them, like cosmos.so's.
const COUNT = 28;
// Distances: tiles start at FAR and are let go at NEAR; 1 is "full size".
const FAR = 1.9;
const NEAR = 0.72;
// How fast they come closer, in distance per second.
const SPEED = 0.06;
// The tile's size at distance 1, in px.
const BASE = 62;
// The least room between two tiles' middles, in px, so they never bunch up.
const GAP = 130;

// `off`: no clear spot was found for it yet, so it stays hidden and tries again on the next frame.
type Tile = { x: number; y: number; z: number; tilt: number; logo: number; off: boolean };

const random = (min: number, max: number) => min + Math.random() * (max - min);

export function HeroLogoField({ logos }: { logos: string[] }) {
  const fieldRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const field = fieldRef.current;
    if (!field || !logos.length) return;
    const els = Array.from(field.querySelectorAll<HTMLElement>('.hero-field-tile'));
    const imgs = els.map((el) => el.querySelector('img')!);
    let nextLogo = 0;
    const take = () => (nextLogo = (nextLogo + 1) % logos.length);

    // The box round the headline, subtitle and buttons, in the field's own px (measured, so it fits any screen).
    // Tiles fly outward from its middle, so one born clear of it stays clear while it grows.
    const words = { left: 0, top: 0, right: 0, bottom: 0, cx: 0, cy: 0 };
    // Measured against the field's parent (never moved) and with each block's own transform taken off (the words
    // rise on load and drift up as the page scrolls), so the middle the logos fly out from never shifts while
    // scrolling and nothing jumps.
    const measure = () => {
      const at = (field.parentElement ?? field).getBoundingClientRect();
      const boxes = ['.hero-title-rows', '.hero-subtitle', '.hero-cta']
        .map((q) => document.querySelector<HTMLElement>(q))
        .filter((el): el is HTMLElement => !!el && el.offsetWidth > 0)
        .map((el) => {
          const box = el.getBoundingClientRect();
          // The title rows sit inside .hero-title-interactive, which is the block that moves.
          const moved = el.matches('.hero-title-rows') ? (el.parentElement ?? el) : el;
          const m = new DOMMatrixReadOnly(getComputedStyle(moved).transform);
          return { left: box.left - m.m41, right: box.right - m.m41, top: box.top - m.m42, bottom: box.bottom - m.m42 };
        });
      if (!boxes.length) return;
      words.left = Math.min(...boxes.map((b) => b.left)) - at.left;
      words.right = Math.max(...boxes.map((b) => b.right)) - at.left;
      words.top = Math.min(...boxes.map((b) => b.top)) - at.top;
      words.bottom = Math.max(...boxes.map((b) => b.bottom)) - at.top;
      words.cx = (words.left + words.right) / 2;
      words.cy = (words.top + words.bottom) / 2;
    };
    measure();
    // Where a tile is drawn: seen in perspective from the words' middle, the nearer the further out and larger.
    const project = (tile: { x: number; y: number; z: number }) => ({
      px: words.cx + (tile.x * field.clientWidth) / 2 / tile.z,
      py: words.cy + (tile.y * field.clientHeight) / 2 / tile.z,
      half: BASE / tile.z / 1.3,
    });
    // Whether a tile would touch the words box, with a little room round it.
    const overWords = (x: number, y: number, z: number) => {
      const { px, py, half } = project({ x, y, z });
      const pad = half + 24;
      return px + pad > words.left && px - pad < words.right && py + pad > words.top && py - pad < words.bottom;
    };
    // A new tile anywhere across the screen (x and y from -1 to 1, a little past the edges), but never over the words.
    let measuredAt = -Infinity;
    // Whether a spot is too close to a tile already showing.
    const crowded = (x: number, y: number, z: number) => {
      const at = project({ x, y, z });
      return tiles.some((other) => {
        if (other.off) return false;
        const o = project(other);
        return Math.hypot(o.px - at.px, o.py - at.py) < GAP;
      });
    };
    const spawn = (z: number): Tile => {
      // Measured afresh (at most twice a second), so a resize or the words' own entrance never leaves a stale box.
      const now = performance.now();
      if (now - measuredAt > 500) {
        measuredAt = now;
        measure();
      }
      // Picked where it shows on the screen (a little past the edges), then pushed back to its distance.
      for (let tries = 0; tries < 30; tries++) {
        const x = random(-1.1, 1.1) * z;
        const y = random(-1.1, 1.1) * z;
        if (overWords(x, y, z) || crowded(x, y, z)) continue;
        return { x, y, z, tilt: random(-24, 24), logo: take(), off: false };
      }
      return { x: 0, y: 0, z, tilt: 0, logo: nextLogo, off: true };
    };
    // Start spread through every distance, so the field is full from the first frame.
    const tiles: Tile[] = [];
    els.forEach((_, i) => tiles.push(spawn(NEAR + ((i + 0.5) / els.length) * (FAR - NEAR))));
    tiles.forEach((tile, i) => {
      if (!tile.off) imgs[i].src = logos[tile.logo];
    });

    const draw = () => {
      const w = field.clientWidth / 2;
      tiles.forEach((tile, i) => {
        const el = els[i];
        if (tile.off) {
          el.style.opacity = '0';
          return;
        }
        const { px, py } = project(tile);
        const scale = 1 / tile.z;
        // Never cut by the field's edges and never see-through: a tile shrinks away just before any part of it
        // reaches an edge, and grows in from nothing when born far away. Always fully solid.
        const half = (BASE * scale) / 1.3;
        const room = Math.min(py - half, px - half, w * 2 - px - half, field.clientHeight - py - half);
        const t = Math.min(1, Math.max(0, room / 50));
        const grow = Math.min(1, (FAR - tile.z) / 0.15) * t * t * (3 - 2 * t);
        el.style.transform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -50%) scale(${scale * grow}) rotate(${tile.tilt}deg)`;
        el.style.opacity = grow > 0.02 ? '1' : '0';
        el.style.zIndex = String(Math.round(100 - tile.z * 20));
      });
    };

    draw();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    window.addEventListener('resize', measure);

    let onScreen = true;
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      if (!onScreen || document.hidden) return;
      tiles.forEach((tile, i) => {
        tile.z -= SPEED * dt;
        const w = 1 / tile.z;
        // Passed by, or off the screen: start over far away with the next logo.
        if (tile.off || tile.z < NEAR || Math.abs(tile.x * w) > 1.3 || Math.abs(tile.y * w) > 1.3) {
          tiles[i] = spawn(FAR);
          if (!tiles[i].off) imgs[i].src = logos[tiles[i].logo];
        }
      });
      draw();
    };
    frame = requestAnimationFrame(tick);
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      last = 0;
    });
    observer.observe(field);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [logos]);

  return (
    <div className="hero-logo-field" ref={fieldRef} aria-hidden="true">
      {logos.length
        ? Array.from({ length: COUNT }, (_, i) => (
            <span className="hero-field-tile" key={i} style={{ width: BASE, height: BASE }}>
              <img alt="" width={BASE} height={BASE} />
            </span>
          ))
        : null}
    </div>
  );
}
