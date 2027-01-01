'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { VectorTool } from './VectorLayer';

/**
 * Vector edit mode's bar, over the toolbar like Figma's: Move and Lasso pick points; Paint, Bend, Cut and Erase
 * change the lines; Shape builder and Variable width share a button; then the icon tools (Pixel fit, Simplify,
 * Keylines) and Done.
 */

function G({ children }: { children: ReactNode }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const VectorIcon = {
  move: () => (
    <G>
      {/* The toolbar's soft cursor (Move), so both bars use the same icon. */}
      <g transform="translate(3.6 3.6) scale(1.2)">
        <path
          d="M13.246 4.973c0-1.126-10.832-5.333-12.222-3.945C-.362 2.413 3.902 13.25 5.02 13.25c1.303 0 2.068-4.965 2.377-5.854c.886-.313 5.849-1.115 5.849-2.423"
          strokeWidth="1.42"
        />
      </g>
    </G>
  ),
  lasso: () => (
    <G>
      <ellipse cx="12" cy="10" rx="8" ry="5.5" strokeDasharray="2.6 2.6" />
      <path d="M8.5 15c-.8 1.2-.4 3 1.2 3.5 1.2.4 2.3-.3 2.3-1.5" />
    </G>
  ),
  paint: () => (
    <G>
      <path d="M5.2 11.8l6.4-6.4c.5-.5 1.3-.5 1.8 0l4.4 4.4c.5.5.5 1.3 0 1.8l-6.4 6.4c-.5.5-1.3.5-1.8 0L5.2 13.6c-.5-.5-.5-1.3 0-1.8z" />
      <path d="M5 12.5h13.2" />
      <path d="M19.5 15.5s1.5 1.8 1.5 2.8a1.5 1.5 0 01-3 0c0-1 1.5-2.8 1.5-2.8z" />
    </G>
  ),
  bend: () => (
    <G>
      <path d="M5 18.5C6 10 12 5.5 19 5.5" />
      <circle cx="5" cy="18.5" r="1.6" />
      <circle cx="19" cy="5.5" r="1.6" />
    </G>
  ),
  cut: () => (
    <G>
      <circle cx="6.5" cy="7" r="2.5" />
      <circle cx="6.5" cy="17" r="2.5" />
      <path d="M8.6 8.4L19 16M8.6 15.6L19 8" />
    </G>
  ),
  erase: () => (
    <G>
      <path d="M8.4 19.5h11M4.9 13.6l7.6-7.6c.6-.6 1.5-.6 2.1 0l3.4 3.4c.6.6.6 1.5 0 2.1l-7.6 7.6c-.4.4-.9.6-1.4.6H8.6c-.5 0-1-.2-1.4-.6l-2.3-2.3c-.6-.6-.6-1.5 0-2.1z" />
      <path d="M8.5 10l5.6 5.6" />
    </G>
  ),
  builder: () => (
    <G>
      <circle cx="9.5" cy="12" r="5.5" />
      <circle cx="14.5" cy="12" r="5.5" />
      <path d="M12 7.1a5.5 5.5 0 010 9.8 5.5 5.5 0 010-9.8z" fill="currentColor" fillOpacity="0.3" stroke="none" />
    </G>
  ),
  width: () => (
    <G>
      <path d="M4 15.5c3.5 0 4.5-7 8-7s4.5 7 8 7" />
      <path d="M4 15.5c3.5 0 4.5-3 8-3s4.5 3 8 3" opacity="0.5" />
      <path d="M12 5.5v3M12 12.5v6" strokeDasharray="1.5 1.8" />
    </G>
  ),
  pixel: () => (
    <G>
      <path d="M4 9h16M4 15h16M9 4v16M15 4v16" opacity="0.45" />
      <path d="M6.5 17.5L17.5 6.5" />
      <circle cx="9" cy="15" r="1.4" fill="currentColor" />
      <circle cx="15" cy="9" r="1.4" fill="currentColor" />
    </G>
  ),
  simplify: () => (
    <G>
      <path d="M4 17c2-6 4-9 8-9s6 3 8 9" />
      <circle cx="4" cy="17" r="1.5" />
      <circle cx="20" cy="17" r="1.5" />
      <path d="M9 4.5l1 1.5M15 4.5l-1 1.5" opacity="0.55" />
    </G>
  ),
  pen: () => (
    <G>
      <path d="M5 5l3.2 10.6 5.3 2.9 5-5-2.9-5.3L5 5zM5 5l6.6 6.6M15.5 21l5.5-5.5" />
      <circle cx="12.6" cy="12.6" r="1.4" />
    </G>
  ),
  keylines: () => (
    <G>
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
      <circle cx="12" cy="12" r="6.5" />
      <path d="M4 4l16 16M20 4L4 20" opacity="0.5" />
    </G>
  ),
  done: () => (
    <G>
      <path d="M7 7l10 10M17 7L7 17" />
    </G>
  ),
};

type Props = {
  tool: VectorTool | 'pen';
  onTool: (tool: VectorTool | 'pen') => void;
  onPixelFit: () => void;
  onSimplify: () => void;
  keylines: boolean;
  onKeylines: () => void;
  onDone: () => void;
};

const MAIN: { id: VectorTool | 'pen'; label: string; key?: string }[][] = [
  [
    { id: 'move', label: 'Move', key: 'V' },
    { id: 'lasso', label: 'Lasso', key: 'Q' },
  ],
  [
    { id: 'pen', label: 'Pen', key: 'P' },
    { id: 'paint', label: 'Paint', key: 'B' },
    { id: 'bend', label: 'Bend', key: 'N' },
    { id: 'cut', label: 'Cut', key: 'K' },
    { id: 'erase', label: 'Erase', key: 'E' },
  ],
];

const BUILD: { id: VectorTool; label: string; key: string }[] = [
  { id: 'builder', label: 'Shape builder', key: 'M' },
  { id: 'width', label: 'Variable width', key: '⇧W' },
];

export function VectorBar({ tool, onTool, onPixelFit, onSimplify, keylines, onKeylines, onDone }: Props) {
  const [open, setOpen] = useState(false);
  // The grouped button shows the last of its two tools used, like Figma's.
  const [lastBuild, setLastBuild] = useState<VectorTool>('builder');
  const shown = tool === 'builder' || tool === 'width' ? tool : lastBuild;
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  const pick = (id: VectorTool | 'pen') => {
    if (id === 'builder' || id === 'width') setLastBuild(id);
    onTool(id);
    setOpen(false);
  };
  const Shown = VectorIcon[shown as 'builder'];

  return (
    <div className="mvs-vectorbar" role="toolbar" aria-label="Vector edit" onPointerDown={(e) => e.stopPropagation()}>
      {MAIN.map((group, gi) => (
        <div key={gi} className="mvs-vb-group">
          {group.map((t) => {
            const Icon = VectorIcon[t.id as 'move'];
            return (
              <button
                key={t.id}
                type="button"
                className={`mvs-vb-btn${tool === t.id ? ' is-on' : ''}`}
                aria-pressed={tool === t.id}
                data-tip={t.key ? `${t.label} (${t.key})` : t.label}
                onClick={() => pick(t.id)}
              >
                <Icon />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      ))}
      <div className="mvs-vb-group mvs-vb-split" ref={ref}>
        <button
          type="button"
          className={`mvs-vb-btn is-icon${tool === shown ? ' is-on' : ''}`}
          aria-pressed={tool === shown}
          data-tip={shown === 'width' ? 'Variable width (⇧W)' : 'Shape builder (M)'}
          aria-label={shown === 'width' ? 'Variable width' : 'Shape builder'}
          onClick={() => pick(shown)}
        >
          <Shown />
        </button>
        <button
          type="button"
          className={`mvs-vb-more${open ? ' is-open' : ''}`}
          aria-label="More tools"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M8 10.2c1.4 1.5 2.6 2.6 3.3 3.2.4.4 1 .4 1.4 0 .7-.6 1.9-1.7 3.3-3.2" />
          </svg>
        </button>
        {open && (
          <div className="mvs-menu-pop mvs-vb-pop" role="menu">
            {BUILD.map((t) => {
              const Icon = VectorIcon[t.id as 'builder'];
              return (
                <button key={t.id} type="button" role="menuitemradio" aria-checked={tool === t.id} className="mvs-menu-item" onClick={() => pick(t.id)}>
                  <span className="mvs-vb-check">{tool === t.id ? '✓' : ''}</span>
                  <Icon />
                  <span className="mvs-menu-label">{t.label}</span>
                  <kbd className="mvs-menu-kbd">{t.key}</kbd>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {/* Icon tools: crisp pixels, fewer points, balance guides. */}
      <div className="mvs-vb-group">
        <button type="button" className="mvs-vb-btn is-icon" data-tip="Pixel fit: points onto the pixel grid" aria-label="Pixel fit" onClick={onPixelFit}>
          <VectorIcon.pixel />
        </button>
        <button type="button" className="mvs-vb-btn is-icon" data-tip="Simplify: fewer points, same shape" aria-label="Simplify" onClick={onSimplify}>
          <VectorIcon.simplify />
        </button>
        <button
          type="button"
          className={`mvs-vb-btn is-icon${keylines ? ' is-on' : ''}`}
          aria-pressed={keylines}
          data-tip="Keylines (⇧K)"
          aria-label="Keylines"
          onClick={onKeylines}
        >
          <VectorIcon.keylines />
        </button>
      </div>
      <div className="mvs-vb-group">
        <button type="button" className="mvs-vb-btn is-icon" data-tip="Done (Esc)" aria-label="Done" onClick={onDone}>
          <VectorIcon.done />
        </button>
      </div>
    </div>
  );
}
