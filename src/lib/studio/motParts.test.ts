import { describe, expect, it } from 'vitest';
import type { StudioFile } from './files';
import { packParts, readHead, readMot } from './mot';

const frame = (id: string, source: string) => ({ id, name: id, source, x: 0, y: 0 });
const big = Array.from({ length: 40_000 }, (_, i) => String.fromCharCode(33 + ((i * 7919 + ((i * i) % 8191)) % 90))).join('');
const file = (source: string, first: string): StudioFile =>
  ({
    id: 'f',
    owner: 'me',
    name: 'Moon',
    source,
    frames: [frame('other', '<svg/>'), frame('a', first)],
    pages: [
      { id: 'p1', name: 'One', frames: [] },
      { id: 'p2', name: 'Two', frames: [frame('b', '<svg>b</svg>')] },
    ],
    pageId: 'p1',
  }) as unknown as StudioFile;

describe('a file in parts', () => {
  it('holds a drawing that is also its source once, and gives both back', async () => {
    const { blob, head } = await packParts(file(big, big));
    const twice = await packParts(file(big, `${big} `));
    expect(head!).toBeLessThan(twice.head! * 0.6);
    for (const back of [await readMot(blob), await readHead(blob.slice(0, head))]) {
      expect(back.source).toBe(big);
      expect(back.frames![1].source).toBe(big);
    }
  });

  it('keeps a source that is on another page', async () => {
    const { blob } = await packParts(file('<svg>elsewhere</svg>', big));
    expect((await readMot(blob)).source).toBe('<svg>elsewhere</svg>');
  });
});
