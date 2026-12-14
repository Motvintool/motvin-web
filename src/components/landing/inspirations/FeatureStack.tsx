'use client';

import Link from 'next/link';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import type { LibraryCounts } from '@/lib/inspirations/types';
import { FounderQuote } from './FounderQuote';
import type { LandingApp } from './useLandingLibrary';

/** Soft empty tiles in each row (9 then 8) until the library loads. */
const PLACEHOLDER_ROWS = [9, 8];

/**
 * "From blank canvas to proven pattern", laid out like an integrations page: a line with the library's live size,
 * a link into it, then real apps' logos as two rows of joined tiles (each opens that app) drifting sideways in a
 * loop, the rows in opposite directions, and last a word from the founder, as part of the same section.
 */
export function FeatureStack({ apps, counts }: { apps: LandingApp[]; counts: LibraryCounts | null }) {
  const logos = apps.filter((app) => app.logo);

  return (
    <section className="lpi-stack-section">
      <div className="lpi-heading">
        <h2 className="lpi-title">From blank canvas to proven pattern in seconds</h2>
        <p className="lpi-lead">
          {counts
            ? `${counts.screens.toLocaleString('en-US')} screens and ${counts.flows.toLocaleString('en-US')} flows from apps people use every day, so you always start from something that already works.`
            : 'Real screens and flows from apps people use every day, so you always start from something that already works.'}
        </p>
        {/* The page's one main action, as in the hero and the closing section. */}
        <Link href={INSPIRATIONS_ROUTES.explore} className="lpi-main-cta">
          Go to Library
        </Link>
      </div>

      {logos.length ? (
        // The logos split between two rows, each listed twice so it can slide one set along and start again.
        <div className="lpi-kinds-logos is-looping">
          {[0, 1].map((row) => {
            const set = logos.filter((_, i) => i % 2 === row);
            return (
              <ul className="lpi-kinds-row" key={row}>
                {[...set, ...set].map((app, i) => {
                  const copy = i >= set.length;
                  return (
                    <li key={`${app.id}-${i}`} aria-hidden={copy || undefined}>
                      <Link
                        href={app.href}
                        className="lpi-kinds-tile"
                        title={app.name}
                        tabIndex={copy ? -1 : undefined}
                      >
                        <img src={app.logo!} alt={copy ? '' : app.name} width={72} height={72} loading="lazy" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            );
          })}
        </div>
      ) : (
        <div className="lpi-kinds-logos" aria-hidden="true">
          {PLACEHOLDER_ROWS.map((count, row) => (
            <ul className="lpi-kinds-row" key={row}>
              {Array.from({ length: count }, (_, i) => (
                <li key={i}>
                  <span className="lpi-kinds-tile is-empty" />
                </li>
              ))}
            </ul>
          ))}
        </div>
      )}

      <FounderQuote />
    </section>
  );
}
