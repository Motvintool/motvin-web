import { describe, expect, it } from 'vitest';
import { parsePath } from './pathData';
import { analyze, memoryOf, memoryTips, deleteItem, fixOpportunity, formatBytes, improvements, roundNumbers, scoreOf } from './performance';
import { parseSvg } from './svgDoc';

const svg = (body: string, vb = '0 0 24 24') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>`;

describe('performance report', () => {
  it('a small clean icon scores 100 with nothing to fix', () => {
    const src = svg('<path d="M2 2h20v20H2z" fill="#111"/><circle cx="12" cy="12" r="4"/>');
    const r = analyze(src, src);
    expect(r.score).toBe(100);
    expect(r.level).toBe('ok');
    expect(r.opportunities).toEqual([]);
    const m = Object.fromEntries(r.metrics.map((x) => [x.key, x.value]));
    expect(m.layers).toBe(2);
    expect(m.shapes).toBe(2);
    expect(m.points).toBe(parsePath('M2 2h20v20H2z').length + 4);
  });

  it('finds unused gradients, hidden layers and empty groups, and fixes each', () => {
    const src = svg(
      '<defs><linearGradient id="used"><stop offset="0"/></linearGradient><linearGradient id="lost"><stop offset="0"/></linearGradient></defs>' +
        '<rect x="1" y="1" width="4" height="4" fill="url(#used)"/>' +
        '<path d="M0 0h1" visibility="hidden" data-name="Old"/>' +
        '<g data-name="Empty"></g>',
    );
    const r = analyze(src, src);
    const keys = r.opportunities.map((o) => o.key);
    expect(keys).toEqual(['unused', 'hidden', 'empty']);
    const [unused, hidden, empty] = r.opportunities;
    expect(unused.items.map((i) => i.label)).toEqual(['#lost']);
    expect(hidden.items.map((i) => i.label)).toEqual(['Old']);
    expect(empty.items.map((i) => i.label)).toEqual(['Empty']);

    const noUnused = fixOpportunity(src, unused);
    expect(noUnused).not.toContain('id="lost"');
    expect(noUnused).toContain('id="used"');
    expect(fixOpportunity(src, hidden)).not.toContain('data-name="Old"');
    expect(fixOpportunity(src, empty)).not.toContain('data-name="Empty"');
    expect(deleteItem(src, unused, unused.items[0].id)).not.toContain('id="lost"');
    // Every fix leaves a file that still reads.
    for (const o of r.opportunities) expect(parseSvg(fixOpportunity(src, o)).error).toBeNull();
  });

  it('a hidden layer something points at is not offered for deleting', () => {
    const src = svg('<clipPath id="c"><rect width="5" height="5"/></clipPath><g id="m" visibility="hidden"><path d="M0 0h1"/></g><use href="#m"/>');
    expect(analyze(src, src).opportunities.find((o) => o.key === 'hidden')).toBeUndefined();
  });

  it('flags heavy shapes, biggest first', () => {
    const many = (n: number) => 'M0 0' + ' L1 1'.repeat(n);
    const src = svg(`<path d="${many(1200)}" data-name="A"/><path d="${many(3000)}" data-name="B"/><path d="M0 0h1"/>`, '0 0 100 100');
    const heavy = analyze(src, src).opportunities.find((o) => o.key === 'heavy')!;
    expect(heavy.items.map((i) => i.label)).toEqual(['B', 'A']);
    expect(heavy.deletable).toBe(false);
  });

  it('a big heavy file scores lower than a light one', () => {
    const light = scoreOf({ bytes: 4000, layers: 20, points: 300, effects: 0, masks: 0, booleans: 0, live: 0, pictureBytes: 0, clutter: 0 });
    const heavy = scoreOf({
      bytes: 900_000,
      layers: 6000,
      points: 200_000,
      effects: 30,
      masks: 40,
      booleans: 50,
      live: 0,
      pictureBytes: 3_000_000,
      clutter: 10,
    });
    expect(light).toBe(100);
    expect(heavy).toBeLessThan(40);
    expect(heavy).toBeGreaterThanOrEqual(0);
  });

  it('formats sizes like people read them', () => {
    expect(formatBytes(812)).toBe('812 B');
    expect(formatBytes(5300)).toBe('5.3 kB');
    expect(formatBytes(48_000)).toBe('48 kB');
    expect(formatBytes(1_200_000)).toBe('1.2 MB');
  });
});

describe('roundNumbers', () => {
  it('rounds drawing numbers and keeps compact path data apart', () => {
    const src = svg('<path d="M1.23456.5L-0.00001 2.999999e-1l.123456.987654" data-mvs-box="1.23456 2.34567"/>');
    const out = roundNumbers(src, 2);
    const d = /d="([^"]*)"/.exec(out)![1];
    const before = parsePath(/d="([^"]*)"/.exec(src)![1]);
    const after = parsePath(d);
    expect(after.length).toBe(before.length);
    after.forEach((s, i) => s.end?.forEach((v, k) => expect(v).toBeCloseTo(before[i].end![k], 2)));
    // Editor notes keep their exact numbers.
    expect(out).toContain('data-mvs-box="1.23456 2.34567"');
  });

  it('a number that loses its point stays apart from the next one', () => {
    const src = svg('<path d="M1.0001.5 2.9999.25"/>');
    const d = /d="([^"]*)"/.exec(roundNumbers(src, 2))![1];
    const segs = parsePath(d);
    expect(segs[0].end).toEqual([1, 0.5]);
    expect(segs.length).toBe(2);
  });

  it('leaves short numbers as they are', () => {
    const src = svg('<rect x="1.5" y="2" width="10.25" height="3"/>');
    expect(roundNumbers(src, 2)).toBe(src);
  });
});

describe('improvements', () => {
  it('a clean, fast icon needs nothing', () => {
    const src = svg('<path d="M2 2h20v20H2z"/>');
    expect(improvements(analyze(src, src), { open: 3, draw: 0.2 })).toEqual([]);
  });

  it('lists each cleanup with its fix, heavy metrics and slow times', () => {
    const fx = '<rect width="2" height="2" filter="url(#f)"/>'.repeat(30);
    const src = svg(`<filter id="f"><feGaussianBlur stdDeviation="2"/></filter><path d="M0 0h1" visibility="hidden"/>${fx}`);
    const list = improvements(analyze(src, src), { open: 200, draw: 90 });
    const keys = list.map((i) => i.key);
    expect(keys).toContain('opp:hidden');
    expect(keys).toContain('metric:effects');
    expect(keys).toContain('test:open');
    expect(keys).toContain('test:draw');
    expect(list.find((i) => i.key === 'opp:hidden')?.fix?.key).toBe('hidden');
    // Slowest first.
    expect(list[0].level).toBe('bad');
  });
});

describe('memoryOf', () => {
  it('grows with layers and puts fitting tips first', () => {
    const one = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0L10 10"/></svg>';
    const small = analyze(one, one);
    const many = Array.from({ length: 4000 }, (_, i) => `<path d="M${i % 24} 0L10 10"/>`).join('');
    const bigSource = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${many}</svg>`;
    const big = analyze(bigSource, bigSource);
    const a = memoryOf(small);
    const b = memoryOf(big);
    expect(a.layers).toBe(1);
    expect(b.layers).toBe(4000);
    expect(b.total).toBeGreaterThan(a.total * 100);
    expect(a.level).toBe('ok');
    expect(memoryTips(b, big)[0].title).toBe('Split big files.');
  });
});
