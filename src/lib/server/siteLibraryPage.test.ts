import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { writeLibraryPage } from './siteImport';

let dir: string;
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A 100 px wide page: a dark block, `blank` px of plain white, a dark block. */
async function page(blank: number) {
  dir = mkdtempSync(join(tmpdir(), 'site-page-'));
  mkdirSync(join(dir, 'pages'));
  mkdirSync(join(dir, 'out'));
  const height = 200 + blank + 200;
  await sharp({ create: { width: 100, height, channels: 3, background: '#ffffff' } })
    .composite([
      { input: { create: { width: 100, height: 200, channels: 3, background: '#203040' } }, left: 0, top: 0 },
      { input: { create: { width: 100, height: 200, channels: 3, background: '#203040' } }, left: 0, top: 200 + blank },
    ])
    .webp({ lossless: true })
    .toFile(join(dir, 'pages', '1.webp'));
  return { n: 1, url: 'https://x.test/', pageType: 'landing', file: 'pages/1.webp', cssHeight: height, sections: [] };
}

describe('a website page as the library keeps it', () => {
  it('shortens a long empty stretch and keeps sections lined up with it', async () => {
    const p = await page(1000);
    const { parts, place } = await writeLibraryPage(dir, p, join(dir, 'out'), 1);
    expect(parts).toEqual([]);
    const meta = await sharp(join(dir, 'out', '1.webp')).metadata();
    // 1,000 px of white cut to 120 px.
    expect(meta.height).toBe(520);
    // The second block starts after the shortened stretch, not 1,000 px down.
    expect(place(1200, 200)).toEqual({ top: Math.round((320 / 520) * 10000) / 10000, height: Math.round((200 / 520) * 10000) / 10000 });
  });

  it('leaves design spacing alone', async () => {
    const p = await page(200);
    await writeLibraryPage(dir, p, join(dir, 'out'), 1);
    expect((await sharp(join(dir, 'out', '1.webp')).metadata()).height).toBe(600);
  });
});
