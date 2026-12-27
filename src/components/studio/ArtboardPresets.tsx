'use client';

import { useState } from 'react';
import type { StudioTool } from '@/lib/studio/files';

/** One artboard size, like Figma's frame presets but for icons and logos. */
export type ArtboardPreset = { name: string; w: number; h: number };

/** Sizes people make icons and logos at: icon grids, app stores, brand marks, social and print. */
export const ARTBOARD_GROUPS: { title: string; presets: ArtboardPreset[] }[] = [
  {
    title: 'Icon',
    presets: [16, 20, 24, 32, 48, 64, 128].map((n) => ({ name: `Icon ${n}`, w: n, h: n })),
  },
  {
    title: 'App icon',
    presets: [
      { name: 'iOS app icon', w: 1024, h: 1024 },
      { name: 'macOS app icon', w: 1024, h: 1024 },
      { name: 'Android adaptive icon', w: 432, h: 432 },
      { name: 'Google Play icon', w: 512, h: 512 },
      { name: 'Apple touch icon', w: 180, h: 180 },
      { name: 'Web app icon', w: 512, h: 512 },
      { name: 'Favicon', w: 32, h: 32 },
      { name: 'Favicon large', w: 48, h: 48 },
    ],
  },
  {
    title: 'Logo',
    presets: [
      { name: 'Square logo', w: 512, h: 512 },
      { name: 'Horizontal logo', w: 1200, h: 400 },
      { name: 'Wordmark', w: 1000, h: 300 },
      { name: 'Stacked logo', w: 800, h: 600 },
      { name: 'Monogram', w: 500, h: 500 },
      { name: 'Emblem', w: 600, h: 600 },
    ],
  },
  {
    title: 'Social media',
    presets: [
      { name: 'Profile picture', w: 400, h: 400 },
      { name: 'Instagram post', w: 1080, h: 1080 },
      { name: 'Link preview', w: 1200, h: 630 },
      { name: 'X header', w: 1500, h: 500 },
      { name: 'LinkedIn banner', w: 1584, h: 396 },
      { name: 'YouTube banner', w: 2560, h: 1440 },
    ],
  },
  {
    title: 'Print',
    presets: [
      { name: 'Business card', w: 1050, h: 600 },
      { name: 'Sticker', w: 1200, h: 1200 },
      { name: 'Letterhead (A4)', w: 2480, h: 3508 },
      { name: 'T-shirt print', w: 4500, h: 5400 },
    ],
  },
];

/**
 * The Artboard tool's panel, like Figma's frame presets: sizes grouped by use (Icon, App icon, Logo, Social media,
 * Print). Click one to add an artboard that size; or drag a box on the canvas.
 */
export function ArtboardPresets({ kind, onPick }: { kind: StudioTool; onPick: (p: ArtboardPreset) => void }) {
  const [open, setOpen] = useState<string[]>([kind === 'logo' ? 'Logo' : 'Icon']);
  return (
    <section className="mvs-side-section mvs-boards" aria-label="Artboard sizes">
      <div className="mvs-side-head">
        <h3>Artboard</h3>
      </div>
      {ARTBOARD_GROUPS.map((g) => {
        const on = open.includes(g.title);
        return (
          <div key={g.title} className="mvs-boards-group">
            <button
              type="button"
              className={`mvs-boards-head${on ? ' is-open' : ''}`}
              aria-expanded={on}
              onClick={() => setOpen((list) => (on ? list.filter((t) => t !== g.title) : [...list, g.title]))}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10.2 8c1.5 1.4 2.6 2.6 3.2 3.3.4.4.4 1 0 1.4-.6.7-1.7 1.9-3.2 3.3" />
              </svg>
              {g.title}
            </button>
            {on &&
              g.presets.map((p) => (
                <button key={p.name} type="button" className="mvs-boards-row" onClick={() => onPick(p)}>
                  <span>{p.name}</span>
                  <em>
                    {p.w}×{p.h}
                  </em>
                </button>
              ))}
          </div>
        );
      })}
    </section>
  );
}
