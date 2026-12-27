'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  analyze,
  deleteItem,
  fixOpportunity,
  formatBytes,
  improvements,
  MEMORY_BUDGET,
  memoryOf,
  memoryTips,
  type Level,
  type Opportunity,
  type PerformanceReport,
} from '@/lib/studio/performance';

type TestResult = { source: string; open: number; draw: number; gzip: number | null };

/** Export size bands: what the ring's colour says. */
const sizeLevel = (bytes: number): Level => (bytes > 400 * 1000 ? 'bad' : bytes > 60 * 1000 ? 'warn' : 'ok');

const STATUS: Record<Level, string> = { ok: 'Your icon is light', warn: 'Your icon could be lighter', bad: 'Your icon is heavy' };

/** Bytes after gzip, as a web server sends it (where the browser can compress). */
async function gzipSize(text: string): Promise<number | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

/**
 * Times what people who use the export wait for: the browser reading the SVG (open) and drawing it at its own size
 * (draw, the middle of five draws). Nothing in the file changes.
 */
async function runTest(svg: string): Promise<Omit<TestResult, 'source'>> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    const t0 = performance.now();
    img.src = url;
    await img.decode();
    const open = performance.now() - t0;
    const scale = Math.min(1, 1024 / Math.max(1, img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 512) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 512) * scale));
    const ctx = canvas.getContext('2d');
    const draws: number[] = [];
    for (let i = 0; i < 5 && ctx; i++) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const t = performance.now();
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      // Reading a pixel makes the browser finish the draw before the clock stops.
      ctx.getImageData(0, 0, 1, 1);
      draws.push(performance.now() - t);
    }
    draws.sort((a, b) => a - b);
    return { open, draw: draws[draws.length >> 1] ?? 0, gzip: await gzipSize(svg) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const ms = (v: number) => (v < 10 ? `${v.toFixed(1)} ms` : `${Math.round(v)} ms`);

/** The whole tab's memory right now, where the browser tells it (Chrome). */
function tabMemory(): { used: number; limit: number } | null {
  const m = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  return m && m.jsHeapSizeLimit ? { used: m.usedJSHeapSize, limit: m.jsHeapSizeLimit } : null;
}

const pct = (share: number) => `${share < 0.1 ? (share * 100).toFixed(1) : Math.round(share * 100)}%`;

/** Memory, like Figma's Manage memory: how much of what the editor holds comfortably this file takes, and what to do. */
function MemorySection({ report }: { report: PerformanceReport }) {
  const memory = memoryOf(report);
  const tips = memoryTips(memory, report);
  const [tab] = useState(tabMemory);
  return (
    <section className="mvs-side-section">
      <div className="mvs-side-head">
        <h3>Memory</h3>
      </div>
      <div
        className={`mvs-perf-meter is-${memory.level}`}
        role="meter"
        aria-label="Memory used"
        aria-valuenow={Math.round(memory.share * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span style={{ width: `${Math.max(1.5, Math.min(100, memory.share * 100))}%` }} />
        <i aria-hidden="true" />
      </div>
      <dl className="mvs-perf-metrics">
        <div title="Of what the editor holds comfortably for one file">
          <dt>Memory used</dt>
          <dd>
            <span>
              {pct(memory.share)} · {formatBytes(memory.total)}
            </span>
            <LevelMark level={memory.level} />
          </dd>
        </div>
        <div>
          <dt>Total layers</dt>
          <dd>
            <span>{memory.layers.toLocaleString('en')}</span>
          </dd>
        </div>
        {memory.parts
          .filter((p) => p.bytes > 0)
          .map((p) => (
            <div key={p.key}>
              <dt>
                <i className={`mvs-perf-swatch is-${p.key}`} aria-hidden="true" />
                {p.label}
              </dt>
              <dd>
                <span>{pct(p.bytes / MEMORY_BUDGET)}</span>
              </dd>
            </div>
          ))}
        {tab && (
          <div title="Everything this tab holds now, measured by the browser">
            <dt>Whole tab now</dt>
            <dd>
              <span>
                {formatBytes(tab.used)} of {formatBytes(tab.limit)}
              </span>
            </dd>
          </div>
        )}
      </dl>
      <p className="mvs-perf-note">Tips to use less memory</p>
      <ul className="mvs-perf-tips">
        {tips.map((t) => (
          <li key={t.title}>
            <strong>{t.title}</strong> {t.detail}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Ring({ level, fill, children, label }: { level: Level; fill: number; children: string; label: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="mvs-perf-card">
      <div className={`mvs-perf-ring is-${level}`}>
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="mvs-perf-ring-track" cx="60" cy="60" r={r} />
          <circle
            className="mvs-perf-ring-fill"
            cx="60"
            cy="60"
            r={r}
            strokeDasharray={`${c * Math.max(0, Math.min(1, fill))} ${c}`}
            transform="rotate(-90 60 60)"
          />
        </svg>
        <span>{children}</span>
      </div>
      <div className="mvs-perf-card-label">{label}</div>
    </div>
  );
}

function LevelMark({ level }: { level: Level }) {
  if (level === 'ok')
    return (
      <span className="mvs-perf-mark is-ok" aria-label="Fine">
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </span>
    );
  return (
    <span className={`mvs-perf-mark is-${level}`} aria-label={level === 'bad' ? 'Heavy' : 'Could be lighter'}>
      !
    </span>
  );
}

/** After a test: what would make the icon faster, each with its fix when one click can do it. */
function Improvements({ list, busy, onFix }: { list: ReturnType<typeof improvements>; busy: boolean; onFix: (o: Opportunity) => void }) {
  if (!list.length)
    return (
      <div className="mvs-perf-improve is-done">
        <LevelMark level="ok" />
        <span>No improvement needed.</span>
      </div>
    );
  return (
    <div className="mvs-perf-improve">
      <h4>To make it faster</h4>
      <ul>
        {list.map((it) => (
          <li key={it.key}>
            <LevelMark level={it.level === 'ok' ? 'warn' : it.level} />
            <span>{it.text}</span>
            {it.fix && (
              <button type="button" className="mvs-perf-fix" disabled={busy} onClick={() => onFix(it.fix!)}>
                Fix
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function OpportunityCard({
  o,
  open,
  onToggle,
  onFix,
  onSelect,
  onDelete,
  busy,
}: {
  o: Opportunity;
  open: boolean;
  onToggle: () => void;
  onFix: () => void;
  onSelect: (id: number) => void;
  onDelete: (id: number) => void;
  busy: boolean;
}) {
  const shown = o.items.slice(0, 50);
  return (
    <div className={`mvs-perf-opp${open ? ' is-open' : ''}`}>
      <button type="button" className="mvs-perf-opp-head" aria-expanded={open} onClick={onToggle}>
        <span className="mvs-perf-mark is-warn" aria-hidden="true">
          !
        </span>
        <span className="mvs-perf-opp-title">{o.title}</span>
        <svg
          className="mvs-perf-caret"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>
      {open && (
        <div className="mvs-perf-opp-body">
          <p className="mvs-perf-opp-detail">{o.detail}</p>
          {shown.length > 0 && (
            <ul className="mvs-perf-items">
              {shown.map((it) => (
                <li key={it.id}>
                  <span className="mvs-perf-item-name">{it.label}</span>
                  {it.note && <span className="mvs-perf-item-note">{it.note}</span>}
                  {o.selectable && (
                    <button type="button" className="mvs-icon-btn" aria-label={`Select ${it.label}`} title="Select on canvas" onClick={() => onSelect(it.id)}>
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M4 15v4a1 1 0 0 0 1 1h4" />
                        <path d="m13 13 7 2.5-3 1.5-1.5 3z" />
                      </svg>
                    </button>
                  )}
                  {o.deletable && (
                    <button type="button" className="mvs-icon-btn" aria-label={`Delete ${it.label}`} title="Delete" onClick={() => onDelete(it.id)}>
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                      </svg>
                    </button>
                  )}
                </li>
              ))}
              {o.items.length > shown.length && <li className="mvs-perf-more">and {(o.items.length - shown.length).toLocaleString('en')} more</li>}
            </ul>
          )}
          {o.fixLabel && (
            <button type="button" className="mvs-perf-fix" onClick={onFix} disabled={busy}>
              {busy ? 'Working…' : o.fixLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Spline-style Performance panel for the open icon: export size, a speed score, what the file holds (with a mark on
 * anything heavy), cleanups that fix it in one click, and a real test of opening and drawing the export.
 */
export function PerformancePanel({
  source,
  exported,
  anchor,
  onClose,
  onSelect,
  onCommit,
  onSimplify,
}: {
  source: string;
  exported: string;
  /** Its button: the panel drops down under it, like the top bar's Effects menu. */
  anchor: DOMRect | null;
  onClose: () => void;
  onSelect: (ids: number[]) => void;
  onCommit: (next: string) => void;
  onSimplify: (ids: number[]) => Promise<void>;
}) {
  // Numbers follow edits without slowing them: they catch up when the editor is idle.
  const src = useDeferredValue(source);
  const out = useDeferredValue(exported);
  const report = useMemo(() => analyze(src, out), [src, out]);
  const [openOpp, setOpenOpp] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);

  const opp = openOpp ?? report.opportunities[0]?.key ?? null;
  // Under its button, its right edge on the button's, like the top bar's other menus.
  const width = Math.min(360, window.innerWidth - 16);
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, (anchor?.right ?? window.innerWidth - 8) - width));
  const top = (anchor?.bottom ?? 48) + 6;
  // Clicking anywhere else closes it, as a menu does (its own button toggles it).
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (box.current?.contains(t) || t?.closest?.('.mvs-perf-btn, .mvs-context')) return;
      onClose();
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [onClose]);

  const run = async () => {
    setTesting(true);
    setError(null);
    try {
      setTest({ source: out, ...(await runTest(out)) });
    } catch {
      setError('The browser could not draw this export.');
    } finally {
      setTesting(false);
    }
  };
  // The list is a moment behind while edits land: its ids are only acted on once it has caught up.
  const fresh = src === source;
  const fix = async (o: Opportunity) => {
    if (!fresh) return;
    if (o.key === 'heavy') {
      setBusy(true);
      try {
        await onSimplify(o.items.map((i) => i.id));
      } finally {
        setBusy(false);
      }
      return;
    }
    onCommit(fixOpportunity(source, o));
  };
  const testLevel: Level | null = test ? (test.open + test.draw > 120 ? 'bad' : test.open + test.draw > 40 ? 'warn' : 'ok') : null;

  return (
    <div
      ref={box}
      tabIndex={-1}
      className="mvs-menu-pop mvs-logo-pop mvs-perf-pop"
      role="dialog"
      aria-label="Performance"
      style={{ left, top, width }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="mvs-perf-head">
        <span className="mvs-perf-title">Performance</span>
        <span className="mvs-perf-status">
          <span className={`mvs-perf-dot is-${report.level}`} aria-hidden="true" />
          {STATUS[report.level]}
        </span>
      </div>
      <div className="mvs-perf-body">
        <section className="mvs-side-section mvs-perf-summary">
          <div className="mvs-perf-cards">
            <Ring level={sizeLevel(report.bytes)} fill={1 - Math.min(1, report.bytes / (500 * 1000))} label="Export size">
              {formatBytes(report.bytes)}
            </Ring>
            <Ring level={report.level} fill={report.score / 100} label="Speed score">
              {`${report.score}`}
            </Ring>
          </div>
          <p className="mvs-perf-sub">Estimated values; they may vary.</p>
        </section>

        {report.opportunities.length > 0 && (
          <section className="mvs-side-section">
            <div className="mvs-side-head">
              <h3>Opportunities</h3>
            </div>
            <div className="mvs-perf-opps">
              {report.opportunities.map((o) => (
                <OpportunityCard
                  key={o.key}
                  o={o}
                  open={opp === o.key}
                  busy={busy || !fresh}
                  onToggle={() => setOpenOpp(opp === o.key ? '' : o.key)}
                  onFix={() => void fix(o)}
                  onSelect={(id) => onSelect([id])}
                  onDelete={(id) => fresh && onCommit(deleteItem(source, o, id))}
                />
              ))}
            </div>
          </section>
        )}

        <section className="mvs-side-section">
          <div className="mvs-side-head">
            <h3>Metrics</h3>
          </div>
          <dl className="mvs-perf-metrics">
            {report.metrics.map((m) => (
              <div key={m.key} title={m.tip}>
                <dt>{m.label}</dt>
                <dd>
                  <span>{m.shown}</span>
                  <LevelMark level={m.level} />
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <MemorySection report={report} />

        <section className="mvs-side-section">
          <div className="mvs-side-head">
            <h3>Speed test</h3>
          </div>
          {error && <p className="mvs-perf-note is-bad">{error}</p>}
          {test && (
            <>
              <div className="mvs-perf-tests">
                <div className="mvs-perf-test">
                  <LevelMark level={test.open > 80 ? 'bad' : test.open > 25 ? 'warn' : 'ok'} />
                  <strong>{ms(test.open)}</strong>
                  <span>Opens</span>
                </div>
                <div className="mvs-perf-test">
                  <LevelMark level={test.draw > 40 ? 'bad' : test.draw > 16 ? 'warn' : 'ok'} />
                  <strong>{ms(test.draw)}</strong>
                  <span>Draws</span>
                </div>
                {test.gzip !== null && (
                  <div className="mvs-perf-test" title="What a web server sends when it compresses the file">
                    <LevelMark level={sizeLevel(test.gzip * 3)} />
                    <strong>{formatBytes(test.gzip)}</strong>
                    <span>Compressed</span>
                  </div>
                )}
              </div>
              <p className={`mvs-perf-note is-${testLevel}`}>
                {test.source !== out
                  ? 'The icon changed since this test. Run it again for new times.'
                  : testLevel === 'ok'
                    ? 'Opens and draws in well under a frame. Smooth anywhere.'
                    : testLevel === 'warn'
                      ? 'Fine on a computer; slower phones may take a moment.'
                      : 'Slow to open and draw.'}
              </p>
              {test.source === out && <Improvements list={improvements(report, test)} busy={busy || !fresh} onFix={(o) => void fix(o)} />}
            </>
          )}
          {!test && !error && <p className="mvs-perf-note">How fast the exported icon opens and draws in this browser.</p>}
        </section>
      </div>
      <div className="mvs-perf-foot">
        <button type="button" className="mvs-perf-run" onClick={() => void run()} disabled={testing}>
          {testing ? 'Testing…' : test ? 'Run test again' : 'Run test'}
        </button>
      </div>
    </div>
  );
}
