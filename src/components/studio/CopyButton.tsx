'use client';

import { useEffect, useRef, useState } from 'react';
import { CODE_FORMATS, type CodeFormat } from '@/lib/studio/share';

/**
 * The library's purple split button, for the Studio top bar: the main half
 * copies the chosen format (shortcut C), the chevron picks the format or another action.
 */

type Extra = { label: string; onSelect: () => void } | null;

type Props = {
  format: CodeFormat;
  onFormat: (format: CodeFormat) => void;
  onCopy: (format?: CodeFormat) => void;
  extras: Extra[];
};

export function CopyButton({ format, onFormat, onCopy, extras }: Props) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const label = CODE_FORMATS.find((f) => f.value === format)?.label ?? 'SVG';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={boxRef} className="mvs-split">
      <button type="button" className="mvs-split-main" onClick={() => onCopy()} title={`Copy ${label} (C)`}>
        Copy {label}
      </button>
      <button
        type="button"
        className="mvs-split-caret"
        aria-label="More copy options"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M5.3 6.8c.9 1 1.7 1.7 2.2 2.1.3.3.7.3 1 0 .5-.4 1.3-1.1 2.2-2.1"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <div className="mvs-menu-pop mvs-split-pop" role="menu">
          {CODE_FORMATS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="menuitemradio"
              aria-checked={format === f.value}
              className="mvs-menu-item"
              onClick={() => {
                // Picking a format copies in it at once, like Figma's Copy as menu.
                onFormat(f.value);
                onCopy(f.value);
                setOpen(false);
              }}
            >
              <span className="mvs-menu-check">{format === f.value ? '✓' : ''}</span>
              <span className="mvs-menu-label">{f.label}</span>
            </button>
          ))}
          {extras.map((x, i) =>
            x === null ? (
              <div key={`sep${i}`} className="mvs-menu-sep" />
            ) : (
              <button
                key={x.label}
                type="button"
                role="menuitem"
                className="mvs-menu-item"
                onClick={() => {
                  x.onSelect();
                  setOpen(false);
                }}
              >
                <span className="mvs-menu-check" />
                <span className="mvs-menu-label">{x.label}</span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
