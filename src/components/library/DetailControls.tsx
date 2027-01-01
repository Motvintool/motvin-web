'use client';

import { useState, type ReactNode } from 'react';

/** The quick controls of the item detail view: a chip that opens a small panel. */

const COLOR_SWATCHES = ['#0F1116', '#FFFFFF', '#5C4AE4', '#2563EB', '#059669', '#DC2626', '#F59E0B', '#4F91EF'];

export function QuickControl({
  label,
  text,
  swatch,
  open,
  onToggle,
  children,
}: {
  label: string;
  text: string;
  /** The colour, when the value is one. */
  swatch?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="mi-d-control" data-quick-menu>
      <span className="mi-d-label" aria-hidden>
        {label}
      </span>
      <button type="button" className="mi-d-chip" aria-label={`${label}: ${text}`} aria-expanded={open} onClick={onToggle}>
        {swatch && <span className="mi-d-swatch" style={{ background: swatch }} />}
        <span>{text}</span>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" />
        </svg>
      </button>
      {open && (
        <div className="mi-d-panel" role="group" aria-label={label}>
          {children}
        </div>
      )}
    </div>
  );
}

export function EditorSlider({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  presets,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  presets: readonly number[];
  onChange: (value: number) => void;
}) {
  const percent = ((value - min) / (max - min)) * 100;
  return (
    <div className="mi-new-ctrl">
      <div className="mi-new-ctrl-top">
        <span>{label}</span>
        <span>{value}</span>
      </div>
      <div className="mi-rp-slider-wrapper">
        <input
          type="range"
          id={`ctrl-${id}`}
          className="mi-rp-slider-invisible"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <div className="mi-rp-slider-container">
          <div className="mi-rp-slider-track">
            <div className="mi-rp-slider-fill" style={{ width: `${percent}%` }} />
          </div>
          <div className="mi-rp-slider-thumb" style={{ left: `${percent}%` }} />
        </div>
      </div>
      <div className="mi-new-quick">
        {presets.map((preset) => (
          <button key={preset} type="button" className={value === preset ? 'is-active' : undefined} onClick={() => onChange(preset)}>
            {preset}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ColorControl({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  // What is being typed, until it is a whole hex; then the colour itself shows again.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="mi-new-ctrl">
      <div className="mi-new-color-input">
        <input type="color" id={`ctrl-${id}`} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
        <input
          type="text"
          id={`ctrl-${id}-hex`}
          className="mi-new-hex"
          aria-label={`${label} hex`}
          spellCheck={false}
          value={draft ?? value}
          onChange={(e) => {
            const next = e.target.value;
            const hex = next.startsWith('#') ? next : `#${next}`;
            if (/^#[0-9a-f]{6}$/i.test(hex)) {
              onChange(hex);
              setDraft(null);
            } else setDraft(next);
          }}
          onBlur={() => setDraft(null)}
        />
      </div>
      <div className="mi-new-swatches">
        {COLOR_SWATCHES.map((swatch) => (
          <button
            key={swatch}
            type="button"
            style={{ background: swatch, borderColor: swatch === '#FFFFFF' ? '#dcdde2' : undefined }}
            aria-label={swatch}
            onClick={() => onChange(swatch)}
          />
        ))}
      </div>
    </div>
  );
}
