'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { findTexts, type FindRules, type FoundText } from '@/lib/studio/findText';

/** Figma's Find and replace for the words in a file: pick a match to go to it, replace it, or replace them all. */
export function FindText({
  frames,
  onShow,
  onReplace,
  onClose,
}: {
  frames: { id: string; name: string; source: string }[];
  onShow: (t: FoundText) => void;
  onReplace: (list: FoundText[], rules: FindRules) => void;
  onClose: () => void;
}) {
  const [r, setR] = useState<FindRules>({ find: '', replace: '', matchCase: false, whole: false });
  const [at, setAt] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  // Escape closes it from anywhere: Replace turning off drops the focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const list = useMemo(() => findTexts(frames, r), [frames, r]);
  const now = list.length ? Math.min(at, list.length - 1) : -1;
  const go = (i: number) => {
    if (!list.length) return;
    const k = (i + list.length) % list.length;
    setAt(k);
    onShow(list[k]);
  };
  const check = (label: string, key: 'matchCase' | 'whole') => (
    <label className="mvs-check">
      <input type="checkbox" checked={r[key]} onChange={(e) => setR({ ...r, [key]: e.target.checked })} />
      <span>{label}</span>
    </label>
  );
  return (
    <div
      className="mvs-menu-pop mvs-find-pop"
      role="dialog"
      aria-label="Find and replace text"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type === 'text')
          go(e.shiftKey ? now - 1 : now + (box.current === e.target ? 1 : 0));
      }}
    >
      <div className="mvs-find-head">
        <span className="mvs-rename-title">Find and replace text</span>
        <button type="button" className="mvs-icon-btn mvs-edge-btn" aria-label="Close" onClick={onClose}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <input
        ref={box}
        type="text"
        className="mvs-field"
        placeholder="Find"
        aria-label="Find"
        spellCheck={false}
        value={r.find}
        onChange={(e) => {
          setR({ ...r, find: e.target.value });
          setAt(-1);
        }}
      />
      <input
        type="text"
        className="mvs-field"
        placeholder="Replace with"
        aria-label="Replace with"
        spellCheck={false}
        value={r.replace}
        onChange={(e) => setR({ ...r, replace: e.target.value })}
      />
      <div className="mvs-find-checks">
        {check('Match case', 'matchCase')}
        {check('Whole words', 'whole')}
      </div>
      {r.find && (
        <ul className="mvs-find-list" aria-label="Matches">
          {list.length === 0 && <li className="mvs-find-none">No text with these words.</li>}
          {list.map((t, i) => (
            <li key={`${t.frame}:${t.id}`}>
              <button type="button" className={i === now ? 'is-on' : ''} onClick={() => go(i)}>
                <span>{t.text}</span>
                <small>{t.frameName}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mvs-rename-actions">
        <button type="button" className="mvs-side-btn" disabled={!list.length} onClick={() => onReplace([list[Math.max(0, now)]], r)}>
          Replace
        </button>
        <button type="button" className="mvs-side-btn mvs-side-btn--primary" disabled={!list.length} onClick={() => onReplace(list, r)}>
          Replace all
        </button>
      </div>
    </div>
  );
}
