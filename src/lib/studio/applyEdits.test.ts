import { describe, expect, it } from 'vitest';
import { applyEdits, type TextEdit } from './svgDoc';

/** The old way: apply from the end, one whole-string copy per edit. The one-pass version must match it exactly. */
function oldApply(source: string, edits: TextEdit[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = source;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

describe('applyEdits', () => {
  it('matches applying edits one by one from the end', () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let round = 0; round < 400; round++) {
      const source = Array.from({ length: 40 + rnd(60) }, (_, i) => String.fromCharCode(97 + (i % 26))).join('');
      // Non-overlapping edits: walk the string, sometimes inserting (several at one spot), sometimes replacing.
      const edits: TextEdit[] = [];
      let at = 0;
      while (at < source.length) {
        at += rnd(6);
        if (at > source.length) break;
        const kind = rnd(3);
        if (kind === 0) {
          const n = 1 + rnd(3);
          for (let k = 0; k < n; k++) edits.push({ start: at, end: at, text: `<i${round}.${k}>` });
        } else {
          const end = Math.min(source.length, at + 1 + rnd(4));
          if (kind === 2) edits.push({ start: at, end: at, text: `<pre${round}>` });
          edits.push({ start: at, end, text: `[r${round}]` });
          at = end;
        }
      }
      // Given in a shuffled order, as callers do.
      const shuffled = edits
        .map((e) => ({ e, k: rnd(1000) }))
        .sort((a, b) => a.k - b.k)
        .map((x) => x.e);
      expect(applyEdits(source, shuffled)).toBe(oldApply(source, shuffled));
    }
  });

  it('leaves the text alone with no edits', () => {
    expect(applyEdits('abc', [])).toBe('abc');
  });
});
