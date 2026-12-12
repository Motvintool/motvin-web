import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PAGE_TYPE_LABEL, SECTION_TYPE_LABEL } from './taxonomy';

/**
 * The backend matches site words itself (the Sites lists come from it a batch at a time), with its own copy of the
 * page / section names and of the rule (motvin-backend src/modules/inspirations/site-words.ts). If the two ever
 * differ, the site and the backend would count a search differently — this fails first.
 */
const backendFile = join(__dirname, '..', '..', '..', '..', 'motvin-backend', 'src', 'modules', 'inspirations', 'site-words.ts');
const block = (text: string, name: string) => {
  const start = text.indexOf(`export const ${name}`);
  return text.slice(start, text.indexOf('};', start) + 2);
};
const labels = (text: string, name: string): Record<string, string> =>
  Object.fromEntries([...block(text, name).matchAll(/^\s*'?([\w-]+)'?:\s*'([^']*)'/gm)].map((m) => [m[1], m[2]]));
const ruleLine = (text: string) => text.match(/return words\.every\(.*\);/)?.[0];

// Where the backend isn't beside the site (a build of the site alone), there is nothing to compare with.
describe.skipIf(!existsSync(backendFile))('site words, site and backend alike', () => {
  // Read inside each check (not here): with the backend absent the checks are skipped, and nothing is read.
  const backend = () => readFileSync(backendFile, 'utf8');
  const site = () => readFileSync(join(__dirname, 'siteMatch.ts'), 'utf8');

  it('has the same page and section names', () => {
    expect(labels(backend(), 'PAGE_TYPE_LABEL')).toEqual(PAGE_TYPE_LABEL);
    expect(labels(backend(), 'SECTION_TYPE_LABEL')).toEqual(SECTION_TYPE_LABEL);
  });

  it('matches words by the same rule', () => {
    expect(ruleLine(backend())).toBeTruthy();
    expect(ruleLine(backend())).toEqual(ruleLine(site()));
  });
});
