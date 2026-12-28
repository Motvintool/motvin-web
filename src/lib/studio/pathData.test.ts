import { describe, expect, it } from 'vitest';
import { parsePath } from './pathData';
describe('parsePath on long paths', () => {
  const long = Array.from({ length: 600 }, (_, i) => `M${i} 0l5 0c1 1 2 2 3 3a2 2 0 0 1 4 4z`).join(' ');
  it('reads a long path the same each time, and each caller gets its own copy', () => {
    const a = parsePath(long);
    a[1].end![0] = 999;
    a[2].c1![1] = 999;
    a[3].arc![0] = 999;
    const b = parsePath(long);
    expect(b[1].end![0]).toBe(5);
    expect(b[2].c1![1]).toBe(1);
    expect(b[3].arc![0]).toBe(2);
    expect(b).toEqual(parsePath(long + ' '));
  });
});
