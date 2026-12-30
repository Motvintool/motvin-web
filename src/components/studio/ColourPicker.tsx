'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react';
import { typedNumber } from '@/lib/studio/typedNumber';
import { ContextMenu, type MenuItem } from './MenuBar';
import { besidePanel, useDismiss, type PopAt } from './popover';
import {
  COLOUR_FORMATS,
  CONTRAST_NEEDS,
  contrastFix,
  contrastLines,
  contrastOf,
  cssOf,
  fromParts,
  hexOfHsv,
  hsvOf,
  partsIn,
  typedHex,
  type ColourFormat,
  type Hsv,
} from '@/lib/studio/colour';
import { asLetterColour, splitColour } from '@/lib/studio/letterColours';
import { useShownValue } from './fieldSync';

/** What the picker can offer under its sliders: the page's colours, and (in a paint's card) the libraries' to follow. */
export type PickerShelf = { id: string; label: string; items: { id: string; colour: string; name: string }[]; onPick: (id: string) => void };
export const PageColours = createContext<() => string[]>(() => []);
/** What's behind the colour (for the contrast check), and what it's on: `graphics`, or text by its size. */
export const ContrastBack = createContext<() => { hex: string; auto: keyof typeof CONTRAST_NEEDS }>(() => ({ hex: '#ffffff', auto: 'graphics' }));
export const PickerShelves = createContext<PickerShelf[]>([]);

type Dropper = new () => { open: () => Promise<{ sRGBHex: string }> };
const dropper = () => (typeof window === 'undefined' ? undefined : (window as unknown as { EyeDropper?: Dropper }).EyeDropper);
const never = () => () => {};
/** The browser's eyedropper (Chrome, Edge), or null where there's none. */
export function useDropper(): ((onPick: (hex: string) => void) => void) | null {
  const has = useSyncExternalStore(
    never,
    () => !!dropper(),
    () => false,
  );
  if (!has) return null;
  return (onPick) => {
    const Pick = dropper();
    if (Pick)
      void new Pick()
        .open()
        .then((r) => onPick(r.sRGBHex))
        .catch(() => {});
  };
}

export const DROPPER_ICON =
  'm13.435 7l-6.276 6.276m0 0l-2.332 2.332c-.901.901-1.352 1.352-1.59 1.925C3 18.107 3 18.744 3 20.02V21h.98c1.276 0 1.913 0 2.487-.237c.573-.238 1.024-.689 1.925-1.59l5.897-5.897m-7.13 0h7.13m0 0L17 10.565m2.209-2.176L20.82 10m-1.611-1.611l.861-.862c.293-.293.44-.439.541-.582a2.1 2.1 0 0 0 0-2.434c-.102-.143-.248-.289-.54-.582c-.293-.292-.44-.438-.582-.54a2.1 2.1 0 0 0-2.434 0c-.143.102-.29.248-.582.54l-.862.862M19.21 8.39l-3.6-3.6M14 3.18l1.611 1.611';

/** The icon's own ink (what Auto draws with now). */
export function inkHex(): string {
  if (typeof document === 'undefined') return '#000000';
  const app = document.querySelector('.mvs-app') ?? document.body;
  return asLetterColour(getComputedStyle(app).getPropertyValue('--st-icon-ink').trim())?.slice(0, 7) ?? '#000000';
}

/** A colour value as the picker's own hex: what it's drawn as. */
export const shownHex = (value: string): string =>
  value === 'currentColor' ? inkHex() : /^#[0-9a-f]{6}/i.test(value) ? value.slice(0, 7).toLowerCase() : (asLetterColour(value)?.slice(0, 7) ?? '#000000');

/** What's changed on a paint: its colour, its opacity, or both. `key`: changes that join one undo step. */
export type PaintChange = (next: { hex?: string; alpha?: number }, key: string | null) => void;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
let lastFormat: ColourFormat = 'Hex';
/** The contrast check's settings, kept while the app is open. */
let CHECK: { kind: 'auto' | keyof typeof CONTRAST_NEEDS; level: 'AA' | 'AAA' } = { kind: 'auto', level: 'AA' };
const KINDS = { large: 'Large text', normal: 'Normal text', graphics: 'Graphics' };

/** Follows the pointer from press to release: where it is in the element, 0–1 each way. */
function useDrag(move: (x: number, y: number) => void) {
  const on = useRef(false);
  const at = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    move(clamp((e.clientX - r.left) / Math.max(1, r.width)), clamp((e.clientY - r.top) / Math.max(1, r.height)));
  };
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      // The words being typed keep their caret.
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus({ preventScroll: true });
      on.current = true;
      at(e);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (on.current) at(e);
    },
    onPointerUp: () => {
      on.current = false;
    },
    onPointerCancel: () => {
      on.current = false;
    },
  };
}

function Slider({
  label,
  value,
  max,
  kind,
  colour,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  kind: 'hue' | 'alpha';
  colour: string;
  onChange: (v: number) => void;
}) {
  // prettier-ignore
  const drag = useDrag((x) => onChange(x * max));
  return (
    <div
      className={`mvs-pick-slider is-${kind}`}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={kind === 'alpha' ? 100 : max}
      aria-valuenow={Math.round(kind === 'alpha' ? value * 100 : value)}
      style={{ '--pick': colour } as React.CSSProperties}
      onKeyDown={(e) => {
        const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        onChange(clamp(value + (d * (e.shiftKey ? 10 : 1) * max) / (kind === 'alpha' ? 100 : 360), 0, max));
      }}
      {...drag}
    >
      <i style={{ left: `calc(7px + (100% - 14px) * ${value / max})` }} />
    </div>
  );
}

/** A value typed in a small field: kept on Enter or when it's left, put back on Esc or a typo (`onDone` gives false). */
function Typed({
  value,
  label,
  onDone,
  step,
  className,
}: {
  value: string;
  label: string;
  onDone: (v: string) => boolean;
  step?: (by: number) => void;
  className?: string;
}) {
  const { el, steppedRef } = useShownValue(value);
  // prettier-ignore
  return (
    <input
      ref={el}
      className={`mvs-field ${className ?? ''}`}
      defaultValue={value}
      spellCheck={false}
      aria-label={label}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.currentTarget.value = value;
          e.currentTarget.blur();
        }
        if (step && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault();
          steppedRef.current = true;
          step((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
        }
      }}
      onBlur={(e) => {
        const v = e.target.value.trim();
        if (v !== value && !onDone(v)) e.target.value = value;
      }}
    />
  );
}

/** A colour's opacity as a small % field. */
/**
 * A percentage field (opacity, a stop's position). Takes maths like the panel's number fields ("+10", "/2"). Over a
 * mixed selection it reads Mixed, and ↑/↓ or "+10" move each layer by that much (`onStep`), like Figma.
 */
export function PercentField({
  alpha,
  onChange,
  label = 'Opacity',
  mixed,
  onStep,
}: {
  alpha: number;
  onChange: (alpha: number, key: string | null) => void;
  label?: string;
  mixed?: boolean;
  onStep?: (by: number) => void;
}) {
  const pct = Math.round(alpha * 100);
  return (
    <span className="mvs-pick-pct">
      <Typed
        value={mixed ? 'Mixed' : String(pct)}
        label={label}
        step={(by) => (mixed && onStep ? onStep(by) : onChange(clamp(pct + by, 0, 100) / 100, 'alpha'))}
        onDone={(v) => {
          const text = v.trim();
          if (mixed && onStep && /^[+-]\d/.test(text)) {
            const by = typedNumber(text.slice(1));
            if (by === null) return false;
            onStep(text[0] === '-' ? -by : by);
            return true;
          }
          const n = typedNumber(text, mixed ? undefined : pct);
          if (n === null || !Number.isFinite(n)) return false;
          onChange(clamp(n, 0, 100) / 100, null);
          return mixed || Math.round(clamp(n, 0, 100)) !== pct;
        }}
      />
      <em>%</em>
    </span>
  );
}

/** A colour's hex as a small field, without its #. Colour names work too. `value` shows instead of a hex (Auto, Mixed). */
export function HexField({ hex, value, onChange }: { hex: string; value?: string; onChange: (hex: string, alpha: number | undefined) => void }) {
  return (
    <Typed
      value={value ?? hex.slice(1).toUpperCase()}
      label="Hex"
      className="mvs-pick-hex"
      onDone={(v) => {
        const t = typedHex(v);
        const named = t ? null : asLetterColour(v);
        const next = t ?? (named ? { hex: named.slice(0, 7), alpha: named.length > 7 ? splitColour(named).alpha : undefined } : null);
        if (!next) return false;
        onChange(next.hex, next.alpha);
        return next.hex !== hex.toLowerCase() || next.alpha !== undefined;
      }}
    />
  );
}

/**
 * The colour picker, laid out like Figma's: the colour square, eyedropper, hue and opacity, the value in Hex, RGB, CSS,
 * HSL or HSB, and the page's colours. `alpha` left out: a colour with no opacity of its own here.
 */
export function ColourPicker({
  value,
  alpha,
  auto,
  contrast = false,
  onChange,
}: {
  /** `#rrggbb`, `currentColor` or any CSS colour; null when the picked things differ. */
  value: string | null;
  alpha?: number;
  /** Offers Auto (the icon's own ink). */
  auto?: () => void;
  /** Shows how it reads against what's behind it, like Figma's contrast check. */
  contrast?: boolean;
  onChange: PaintChange;
}) {
  const clear = alpha !== undefined;
  const hex = shownHex(value ?? '#ffffff');
  // Kept here too: a grey or black has no hue of its own, and the square would jump back to red.
  const [own, setOwn] = useState<{ hex: string; hsv: Hsv }>(() => ({ hex, hsv: hsvOf(hex) }));
  let hsv = own.hsv;
  if (own.hex !== hex) {
    const next = hsvOf(hex);
    hsv = { h: next.s && next.v ? next.h : own.hsv.h, s: next.v ? next.s : own.hsv.s, v: next.v };
    setOwn({ hex, hsv });
  }
  const put = (next: Hsv, key: string | null = 'color-pick') => {
    const to = hexOfHsv(next);
    setOwn({ hex: to, hsv: next });
    if (to !== hex || value === null || value === 'currentColor') onChange({ hex: to }, key);
  };
  const [format, setFormatNow] = useState<ColourFormat>(lastFormat);
  const setFormat = (f: ColourFormat) => {
    lastFormat = f;
    setFormatNow(f);
  };
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const pick = useDropper();
  const square = useDrag((x, y) => put({ ...hsv, s: x, v: 1 - y }));
  const page = useContext(PageColours);
  const shelves = useContext(PickerShelves);
  const [mine] = useState(() => page());
  const [shelf, setShelf] = useState('page');
  const on = shelves.find((s) => s.id === shelf);
  const root = useRef<HTMLDivElement | null>(null);
  // Keys pressed in here are the picker's: they never move or delete the picked shapes.
  useEffect(() => {
    const el = root.current;
    const keep = (e: globalThis.KeyboardEvent) => {
      if (['Delete', 'Backspace'].includes(e.key)) e.stopPropagation();
    };
    el?.addEventListener('keydown', keep);
    return () => el?.removeEventListener('keydown', keep);
  }, []);
  const open = (el: HTMLElement, items: MenuItem[]) => {
    const r = el.getBoundingClientRect();
    setMenu(menu ? null : { x: r.left, y: r.bottom + 4, items });
  };
  const caret = (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="m7 10 5 5 5-5" />
    </svg>
  );
  const parts = partsIn(format, hsv);
  const names = format === 'RGB' ? ['Red', 'Green', 'Blue'] : ['Hue', 'Saturation', format === 'HSL' ? 'Lightness' : 'Brightness'];
  const back = useContext(ContrastBack);
  const behind = contrast ? back() : null;
  const kind = behind ? (CHECK.kind === 'auto' ? behind.auto : CHECK.kind) : 'normal';
  const need = CONTRAST_NEEDS[kind][CHECK.level];
  const ratio = behind ? contrastOf(hex, behind.hex, alpha ?? 1) : 0;
  const lines = behind ? contrastLines(hsv.h, behind.hex, alpha ?? 1, need) : [];
  const [, again] = useState(0);
  const setCheck = (next: Partial<typeof CHECK>) => {
    CHECK = { ...CHECK, ...next };
    again((n) => n + 1);
  };
  const pickSwatch = (c: string) => {
    const { hex: h, alpha: a } = splitColour(c);
    onChange({ hex: h, ...(clear ? { alpha: Math.round(a * 100) / 100 } : {}) }, null);
  };
  return (
    <div ref={root} className="mvs-pick">
      <ContextMenu at={menu} items={menu?.items ?? []} onClose={() => setMenu(null)} />
      {behind && (
        <div className="mvs-contrast">
          <i style={{ background: `linear-gradient(135deg, ${behind.hex} 50%, ${hex} 50%)` }} aria-hidden="true" />
          <b>{(Math.floor(ratio * 100) / 100).toFixed(2)} : 1</b>
          <button
            type="button"
            className={ratio >= need ? 'is-pass' : 'is-fail'}
            title={ratio >= need ? `Passes ${CHECK.level} (needs ${need} : 1)` : `Needs ${need} : 1. Click for the nearest colour that passes`}
            disabled={ratio >= need}
            onClick={() => {
              const fixed = contrastFix(hsv, behind.hex, alpha ?? 1, need);
              if (fixed) onChange({ hex: fixed }, null);
            }}
          >
            {CHECK.level} {ratio >= need ? '✓' : '✕'}
          </button>
          <button
            type="button"
            className="mvs-icon-btn"
            aria-label="Contrast settings"
            aria-haspopup="menu"
            onClick={(e) =>
              open(e.currentTarget, [
                ...(['auto', 'large', 'normal', 'graphics'] as const).map((k) => ({
                  label: k === 'auto' ? `Auto (${KINDS[behind.auto].toLowerCase()})` : KINDS[k],
                  checked: CHECK.kind === k,
                  onSelect: () => setCheck({ kind: k }),
                })),
                { kind: 'separator' as const },
                ...(['AA', 'AAA'] as const).map((l) => ({ label: l, checked: CHECK.level === l, onSelect: () => setCheck({ level: l }) })),
              ])
            }
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M4 8h9M19 8h1M4 16h1M11 16h9" />
              <circle cx="16" cy="8" r="2.5" />
              <circle cx="8" cy="16" r="2.5" />
            </svg>
          </button>
        </div>
      )}
      <div
        className="mvs-pick-square"
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        aria-valuenow={Math.round(hsv.s * 100)}
        style={{ '--pick': `hsl(${hsv.h} 100% 50%)` } as React.CSSProperties}
        onKeyDown={(e) => {
          const by = e.shiftKey ? 0.1 : 0.01;
          const d = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[e.key];
          if (!d) return;
          e.preventDefault();
          e.stopPropagation();
          put({ ...hsv, s: clamp(hsv.s + d[0]), v: clamp(hsv.v + d[1]) });
        }}
        {...square}
      >
        {lines.map((l, i) => (
          <svg key={i} viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={l.map(([x, y]) => `${x},${1 - y}`).join(' ')} />
          </svg>
        ))}
        <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
      </div>
      <div className={`mvs-pick-bars${pick ? '' : ' is-bare'}`}>
        {pick && (
          <button
            type="button"
            className="mvs-icon-btn"
            aria-label="Pick a colour from the screen"
            onClick={() => pick((c) => onChange({ hex: c.toLowerCase() }, null))}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={DROPPER_ICON} />
            </svg>
          </button>
        )}
        <div>
          <Slider label="Hue" kind="hue" value={hsv.h} max={360} colour={`hsl(${hsv.h} 100% 50%)`} onChange={(h) => put({ ...hsv, h: Math.min(359.9, h) })} />
          {clear && (
            <Slider label="Opacity" kind="alpha" value={alpha} max={1} colour={hex} onChange={(a) => onChange({ alpha: Math.round(a * 100) / 100 }, 'alpha')} />
          )}
        </div>
      </div>
      <div className="mvs-pick-value">
        <button
          type="button"
          className="mvs-field mvs-font-pick"
          aria-haspopup="menu"
          aria-label="Colour format"
          onClick={(e) =>
            open(
              e.currentTarget,
              COLOUR_FORMATS.map((f) => ({ label: f, checked: f === format, onSelect: () => setFormat(f) })),
            )
          }
        >
          <span>{format}</span>
          {caret}
        </button>
        <div className="mvs-pick-parts">
          {format === 'Hex' ? (
            <HexField
              hex={hex}
              value={value === null ? 'Mixed' : value === 'currentColor' ? 'Auto' : undefined}
              onChange={(h, a) => onChange({ hex: h, ...(clear && a !== undefined ? { alpha: Math.round(a * 100) / 100 } : {}) }, null)}
            />
          ) : format === 'CSS' ? (
            <Typed
              value={cssOf(hex, alpha ?? 1)}
              label="CSS colour"
              onDone={(v) => {
                const c = asLetterColour(v);
                if (!c) return false;
                pickSwatch(c);
                return true;
              }}
            />
          ) : (
            parts.map((n, i) => (
              <Typed
                key={`${format}${i}`}
                value={String(n)}
                label={names[i]}
                step={(by) => put(fromParts(format, parts.map((x, k) => (k === i ? x + by : x)) as [number, number, number]))}
                onDone={(v) => {
                  // Maths like the panel's fields: "+10" adds to this part, "/2" halves it.
                  const x = typedNumber(v, n);
                  if (x === null || !Number.isFinite(x)) return false;
                  put(fromParts(format, parts.map((o, k) => (k === i ? x : o)) as [number, number, number]), null);
                  return true;
                }}
              />
            ))
          )}
          {clear && format !== 'CSS' && <PercentField alpha={alpha} onChange={(a, key) => onChange({ alpha: a }, key)} />}
        </div>
      </div>
      {(mine.length > 0 || shelves.length > 0 || auto) && (
        <div className="mvs-pick-shelf">
          <button
            type="button"
            className="mvs-field mvs-field--wide mvs-font-pick"
            aria-haspopup="menu"
            aria-label="Colours from"
            onClick={(e) =>
              open(e.currentTarget, [
                { label: 'On this page', checked: !on, onSelect: () => setShelf('page') },
                ...(shelves.length ? [{ kind: 'separator' as const }] : []),
                ...shelves.map((s) => ({ label: s.label, checked: s.id === shelf, onSelect: () => setShelf(s.id) })),
              ])
            }
          >
            <span>{on?.label ?? 'On this page'}</span>
            {caret}
          </button>
          {auto && value !== 'currentColor' && (
            <button type="button" className="mvs-pick-auto" title="The icon’s own ink: dark on light, light on dark" onClick={auto}>
              Auto
            </button>
          )}
          <div className="mvs-pick-swatches">
            {on
              ? on.items.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    title={x.name}
                    aria-label={x.name}
                    style={{ '--pick': x.colour } as React.CSSProperties}
                    onClick={() => on.onPick(x.id)}
                  />
                ))
              : mine.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={c.slice(1, 7).toUpperCase()}
                    aria-label={c}
                    style={{ '--pick': c } as React.CSSProperties}
                    onClick={() => pickSwatch(c)}
                  />
                ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** A colour square that opens the picker beside it. */
export function ColourSwatch({
  value,
  alpha,
  auto,
  label,
  className = 'mvs-swatch mvs-swatch--small',
  background,
  onChange,
}: {
  value: string | null;
  alpha?: number;
  auto?: () => void;
  label: string;
  className?: string;
  /** What the square shows, when it isn't just the colour. */
  background?: string;
  onChange: PaintChange;
}) {
  const [at, setAt] = useState<PopAt | null>(null);
  const box = useRef<HTMLSpanElement | null>(null);
  useDismiss(box, () => setAt(null), !!at);
  return (
    <span ref={box} className="mvs-pick-swatch">
      <button
        type="button"
        className={className}
        style={{ background: background ?? value ?? undefined }}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={!!at}
        onClick={(e) => setAt(at ? null : besidePanel(e.currentTarget, 480))}
      />
      {at && (
        <div className="mvs-fx-pop mvs-var-pop mvs-pick-pop" role="dialog" aria-label="Colour" style={at}>
          {/* (What the card around it offers to follow isn't for this colour.) */}
          <PickerShelves.Provider value={NO_SHELVES}>
            <ColourPicker value={value} alpha={alpha} auto={auto} onChange={onChange} />
          </PickerShelves.Provider>
        </div>
      )}
    </span>
  );
}
const NO_SHELVES: PickerShelf[] = [];
