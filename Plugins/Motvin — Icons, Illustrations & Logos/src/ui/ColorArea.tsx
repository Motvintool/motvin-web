import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * A colour picker drawn in the panel (Figma's plugin window can't be relied on for the system colour dialog): a
 * saturation/brightness square and a hue strip, dragged with the mouse or moved with the arrow keys.
 */

type Hsv = { h: number; s: number; v: number };

/** How often, while dragging, the grid's icons take the new colour. */
const GRID_MS = 90;

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: ((h * 60) + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return `#${[f(5), f(3), f(1)].map((c) => c.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function ColorArea({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  // Kept here while dragging, so the hue doesn't jump when the colour passes through grey, black or white.
  const [hsv, setHsv] = useState(() => hexToHsv(color));
  const last = useRef(color);
  // The colour last handed out: when it comes back as `color`, it's our own and the knob stays where it is. Only a
  // change from elsewhere (a swatch, the hex field) moves the knob.
  const given = useRef(color.toUpperCase());
  useEffect(() => {
    if (color.toUpperCase() !== given.current) {
      given.current = color.toUpperCase();
      last.current = color;
      setHsv(hexToHsv(color));
    }
  }, [color]);

  // The knob and the colour square follow the mouse at once. The grid's icons (each redrawn in the new colour) catch
  // up every GRID_MS, and once more on the last position, so dragging stays smooth however many icons are showing.
  const timer = useRef(0);
  const sent = useRef(0);
  const flush = () => {
    clearTimeout(timer.current);
    timer.current = 0;
    sent.current = performance.now();
    given.current = last.current.toUpperCase();
    onChange(last.current);
  };
  const send = (next: Hsv) => {
    setHsv(next);
    last.current = hsvToHex(next);
    if (timer.current) return;
    timer.current = window.setTimeout(flush, Math.max(0, GRID_MS - (performance.now() - sent.current)));
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const drag = (event: PointerEvent, move: (x: number, y: number) => void) => {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const at = (e: PointerEvent) => move(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)));
    at(event);
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const onMove = (e: PointerEvent) => at(e);
    const onUp = () => {
      if (timer.current) flush();
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
  };

  const step = (event: KeyboardEvent, keys: Record<string, () => Hsv>) => {
    const next = keys[event.key];
    if (!next) return;
    event.preventDefault();
    send(next());
  };
  const clamp = (n: number) => Math.min(1, Math.max(0, n));

  return (
    <div class="color-area">
      <div
        class="sv"
        style={{ background: `hsl(${hsv.h} 100% 50%)` }}
        tabIndex={0}
        role="slider"
        aria-label="Saturation and brightness"
        aria-valuetext={hsvToHex(hsv)}
        onPointerDown={(event) => drag(event as unknown as PointerEvent, (x, y) => send({ h: hsv.h, s: x, v: 1 - y }))}
        onKeyDown={(event) =>
          step(event as unknown as KeyboardEvent, {
            ArrowLeft: () => ({ ...hsv, s: clamp(hsv.s - 0.02) }),
            ArrowRight: () => ({ ...hsv, s: clamp(hsv.s + 0.02) }),
            ArrowUp: () => ({ ...hsv, v: clamp(hsv.v + 0.02) }),
            ArrowDown: () => ({ ...hsv, v: clamp(hsv.v - 0.02) }),
          })
        }
      >
        <span class="knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hsvToHex(hsv) }} />
      </div>
      <div
        class="hue"
        tabIndex={0}
        role="slider"
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        onPointerDown={(event) => drag(event as unknown as PointerEvent, (x) => send({ ...hsv, h: Math.min(359.9, x * 360) }))}
        onKeyDown={(event) =>
          step(event as unknown as KeyboardEvent, {
            ArrowLeft: () => ({ ...hsv, h: Math.max(0, hsv.h - 4) }),
            ArrowRight: () => ({ ...hsv, h: Math.min(359.9, hsv.h + 4) }),
          })
        }
      >
        <span class="knob" style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
    </div>
  );
}
