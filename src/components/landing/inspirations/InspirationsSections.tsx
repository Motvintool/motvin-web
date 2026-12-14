'use client';

import type { ReactNode } from 'react';
import { BuddySection } from './BuddySection';
import { FeatureStack } from './FeatureStack';
import { ScrollStatement } from './ScrollStatement';
import { SearchStory } from './SearchStory';
import { useLandingLibrary } from './useLandingLibrary';

/**
 * The Motvin Inspirations sections under the landing hero, sharing one load of the library. They run in the order
 * someone takes Motvin up: what it is, how you find things (search, then Buddy), then `afterBuddy`
 * (the page puts the Figma plugins and MCP there, more ways to ask), then what you get (screens, flows, patterns,
 * UI). The rest of Motvin follows on the landing page.
 */
export function InspirationsSections({ afterBuddy }: { afterBuddy?: ReactNode }) {
  const { apps, counts } = useLandingLibrary();

  return (
    <div className="lpi">
      <ScrollStatement apps={apps} />
      <SearchStory apps={apps} />
      <BuddySection apps={apps} />
      {afterBuddy}
      <FeatureStack apps={apps} counts={counts} />
    </div>
  );
}
