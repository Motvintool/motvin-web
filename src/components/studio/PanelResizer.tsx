'use client';

import { useEffect, type RefObject } from 'react';

/** Drag handles that resize the editor's side panels. Widths live in CSS variables on the shell and are kept in localStorage. */

type Side = 'left' | 'right';

const KEY = 'mvs-panel-widths';
const LIMITS: Record<Side, [number, number]> = { left: [200, 420], right: [300, 480] };

const clamp = (side: Side, w: number) => Math.round(Math.min(LIMITS[side][1], Math.max(LIMITS[side][0], w)));

function readSaved(): Partial<Record<Side, number>> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<Side, unknown>>;
    const out: Partial<Record<Side, number>> = {};
    for (const side of ['left', 'right'] as const) {
      if (typeof raw[side] === 'number' && Number.isFinite(raw[side])) out[side] = clamp(side, raw[side] as number);
    }
    return out;
  } catch {
    return {};
  }
}

function save(side: Side, w: number | null) {
  try {
    const next = { ...readSaved() };
    if (w === null) delete next[side];
    else next[side] = w;
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked: the width just isn't remembered */
  }
}

const setWidth = (shell: HTMLElement, side: Side, w: number | null) => {
  if (w === null) shell.style.removeProperty(`--mvs-${side}-w`);
  else shell.style.setProperty(`--mvs-${side}-w`, `${w}px`);
};

/** Puts back the widths saved from the last visit. */
export function useSavedPanelWidths(shellRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const saved = readSaved();
    for (const side of ['left', 'right'] as const) if (saved[side] !== undefined) setWidth(shell, side, saved[side]);
  }, [shellRef]);
}

export function PanelResizer({ side, shellRef }: { side: Side; shellRef: RefObject<HTMLElement | null> }) {
  const panelOf = (shell: HTMLElement) => shell.querySelector<HTMLElement>(side === 'left' ? '.mvs-left' : '.mvs-side');

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const shell = shellRef.current;
    const panel = shell && panelOf(shell);
    if (!shell || !panel || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('is-dragging');
    const startX = e.clientX;
    const startW = panel.getBoundingClientRect().width;
    let w = startW;
    // One layout per screen frame, however fast the pointer moves.
    let frame = 0;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      w = clamp(side, side === 'left' ? startW + dx : startW - dx);
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          setWidth(shell, side, w);
        });
    };
    const up = () => {
      if (frame) cancelAnimationFrame(frame);
      setWidth(shell, side, w);
      handle.classList.remove('is-dragging');
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      save(side, w);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const shell = shellRef.current;
    const panel = shell && panelOf(shell);
    if (!shell || !panel || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const step = (e.shiftKey ? 40 : 10) * (e.key === 'ArrowRight' ? 1 : -1) * (side === 'left' ? 1 : -1);
    const w = clamp(side, panel.getBoundingClientRect().width + step);
    setWidth(shell, side, w);
    save(side, w);
  };

  const reset = () => {
    const shell = shellRef.current;
    if (!shell) return;
    setWidth(shell, side, null);
    save(side, null);
  };

  return (
    <div
      className={`mvs-resizer mvs-resizer--${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={side === 'left' ? 'Resize layers panel' : 'Resize edit panel'}
      aria-valuemin={LIMITS[side][0]}
      aria-valuemax={LIMITS[side][1]}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={reset}
    />
  );
}
