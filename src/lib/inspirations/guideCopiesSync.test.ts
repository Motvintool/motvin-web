import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The search box and Motvin Buddy run in the backend (motvin-backend src/modules/guide), beside the library. The few
 * site files they share with the pages (names, routes, filters, the site-words rule, the answers' shapes…) are kept
 * there as exact copies under guide/site/. If one is changed here and not there, the box or Buddy would read words,
 * links or counts differently from the pages — this fails first. Fix: copy the file over.
 */
const SHARED = [
  'appCounts.ts',
  'filters.ts',
  'flowKinds.ts',
  'fuzzy.ts',
  'journeys.ts',
  'listing.ts',
  'routes.ts',
  'siteMatch.ts',
  'taxonomy.ts',
  'types.ts',
  'searchBoxTypes.ts',
  'boxTypeCards.ts',
  'guide-chatbot/navShared.ts',
  'guide-chatbot/platformAsk.ts',
  'guide-chatbot/fuzzy.ts',
  'guide-chatbot/synonyms.ts',
];
const backendDir = join(__dirname, '..', '..', '..', '..', 'motvin-backend', 'src', 'modules', 'guide', 'site');

// Where the backend isn't beside the site (a build of the site alone), there is nothing to compare with.
describe.skipIf(!existsSync(backendDir))('the backend guide’s copies of site files', () => {
  it.each(SHARED)('%s is the same in the backend', (file) => {
    expect(readFileSync(join(backendDir, file), 'utf8')).toBe(readFileSync(join(__dirname, file), 'utf8'));
  });
});
