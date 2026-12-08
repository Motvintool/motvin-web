import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every source file under src/. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('site screens', () => {
  // A fixed "1000" once hid 218 of the library's 1218 sections from every grid and count:
  // a whole list is asked for with listAllSiteScreens, never with a big number of its own.
  it('asks for every page or section with listAllSiteScreens, not a fixed big limit', () => {
    const src = join(__dirname, '..', '..');
    const offenders = sources(src).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return [...text.matchAll(/listSiteScreens\([^)]*,\s*(\d{3,})\s*\)/g)].map((m) => `${file.slice(src.length + 1)}: ${m[0]}`);
    });
    expect(offenders).toEqual([]);
  });
});
