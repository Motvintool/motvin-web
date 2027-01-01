'use client';

import { useEffect, useRef, useState } from 'react';
import { batchNames, type BatchRename as Rules } from '@/lib/studio/rename';

/**
 * Figma's Rename layers dialog (⌘R with several layers picked): Rename to, Match / Replace with and a live preview of
 * the first names. Enter applies, Esc closes.
 */
export function BatchRename({ names, onApply, onClose }: { names: string[]; onApply: (next: string[]) => void; onClose: () => void }) {
  const [r, setR] = useState<Rules>({ to: '$&', match: '', replace: '', start: 1 });
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.select();
  }, []);
  const next = batchNames(names, r);
  const apply = () => {
    onApply(next);
    onClose();
  };
  const field = (label: string, key: 'to' | 'match' | 'replace', ref?: React.Ref<HTMLInputElement>) => (
    <label className="mvs-rename-field">
      <span>{label}</span>
      <input ref={ref} className="mvs-field" value={r[key]} onChange={(e) => setR({ ...r, [key]: e.target.value })} spellCheck={false} />
    </label>
  );
  return (
    <div className="mvs-rename-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="mvs-menu-pop mvs-rename-pop"
        role="dialog"
        aria-label={`Rename ${names.length} layers`}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          else if (e.key === 'Enter') apply();
        }}
      >
        <div className="mvs-rename-title">Rename {names.length} layers</div>
        {field('Rename to', 'to', first)}
        <div className="mvs-rename-chips">
          {[
            ['$&', 'Current name'],
            ['$n', 'Number up'],
            ['$nn', '01, 02…'],
            ['$N', 'Number down'],
          ].map(([code, label]) => (
            <button key={code} type="button" className="mvs-rename-chip" onClick={() => setR({ ...r, to: r.to + code })}>
              {label}
            </button>
          ))}
          <label className="mvs-rename-start">
            <span>Start</span>
            <input
              className="mvs-field"
              type="number"
              value={r.start}
              onChange={(e) => setR({ ...r, start: Math.round(Number(e.target.value) || 0) })}
              aria-label="Start number"
            />
          </label>
        </div>
        {field('Match', 'match')}
        {field('Replace with', 'replace')}
        <label className="mvs-check">
          <input type="checkbox" checked={!!r.regex} onChange={(e) => setR({ ...r, regex: e.target.checked })} />
          <span>Match is a pattern (regex)</span>
        </label>
        <ul className="mvs-rename-preview" aria-label="Preview">
          {next.slice(0, 4).map((n, i) => (
            <li key={i}>
              <span>{names[i]}</span>
              <span aria-hidden="true">→</span>
              <span>{n || names[i]}</span>
            </li>
          ))}
          {next.length > 4 && <li className="mvs-rename-more">+{next.length - 4} more</li>}
        </ul>
        <div className="mvs-rename-actions">
          <button type="button" className="mvs-side-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="mvs-side-btn mvs-side-btn--primary" onClick={apply}>
            Rename
          </button>
        </div>
      </div>
    </div>
  );
}
