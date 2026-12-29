'use client';

import { layerPicking } from './paintEditing';
import { smartQuote } from '@/lib/studio/commands';
import { readSettings } from '@/lib/studio/files';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  caretLines,
  fontFamily,
  listKey,
  loadTextFonts,
  retext,
  textArea,
  textFrame,
  textOf,
  textTurn,
  type CaretLine,
  type ListKey,
  type LogoText,
} from '@/lib/studio/text';
import { textKey, type TextKey } from '@/lib/studio/textKeys';
import { attr, type SvgNode } from '@/lib/studio/svgDoc';

/** Which text is being typed, and what to do with each change. */
export type TypingState = {
  id: number;
  /** Its words start picked (Enter, or text just placed), like Figma. */
  fresh: boolean;
  /** Where it was clicked to start typing, on the screen: the caret goes there. */
  at?: [number, number];
  /** What was typed between the click and the caret showing (its font loads first), and whether Esc ended it already. */
  early?: () => { text: string; done: boolean };
  onChange: (text: string) => void;
  /** The letters picked now, or the caret's place (`from` and `to` the same). */
  onRange: (from: number, to: number) => void;
  onKey: (key: TextKey) => void;
  /** A list key at these letters (with the words just typed, when they start a list). */
  onList: (key: ListKey, from: number, to: number, typed?: string) => void;
  onUndo: (redo: boolean) => void;
  onDone: (text: string) => void;
};

/** A text's lines, once its fonts are here. */
function useLines(node: SvgNode, sig: string): CaretLine[] | null {
  const t = useMemo(() => textOf(node), [sig]); // eslint-disable-line react-hooks/exhaustive-deps -- the text's own markup says it all
  const [fonts, setFonts] = useState<{ key: string; font: Awaited<ReturnType<typeof loadTextFonts>> } | null>(null);
  const key = t ? [t.font, ...(t.runs ?? []).map((r) => r.font ?? '')].join('|') : '';
  useEffect(() => {
    if (!t) return;
    let live = true;
    loadTextFonts(t)
      .then((font) => live && setFonts({ key, font }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- only its fonts matter
  return useMemo(() => {
    if (!t || !fonts || fonts.key !== key) return null;
    const f = textFrame(node);
    return caretLines(fonts.font, t, [f.x, f.y]);
  }, [sig, fonts, key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A line under each row of a hovered or picked text, like Figma's (the letters themselves get no outline). */
export const TextLines = memo(
  function TextLines({
    node,
    sig,
    placed,
    width,
    className,
    other,
  }: {
    node: SvgNode;
    sig: string;
    placed: string;
    width: number;
    className: string;
    other: ReactNode;
  }) {
    const lines = useLines(node, sig);
    if (!lines?.length) return other;
    return (
      <g transform={[placed, attr(node, 'transform'), textTurn(node)?.transform].filter(Boolean).join(' ') || undefined} pointerEvents="none">
        {lines
          .filter((l) => l.width > 0)
          .map((l) => (
            <line
              key={l.from}
              x1={l.x}
              y1={l.base}
              x2={l.x + l.width}
              y2={l.base}
              className={className}
              strokeWidth={width}
              vectorEffect="non-scaling-stroke"
            />
          ))}
      </g>
    );
  },
  (a, b) => a.sig === b.sig && a.placed === b.placed && a.width === b.width && a.className === b.className,
);

/** Panels that work on the text being typed: a press there doesn't end typing. */
const KEEPS = '.mvs-side, .mvs-menu-pop, .mvs-ctx, .mvs-font-pick, [role="dialog"], [role="menu"], [role="listbox"], .mvs-grad-handles, .mvs-video-frame';
const FIELD = 'input, textarea, select, [contenteditable="true"]';

/**
 * Typing on the canvas, like Figma's text tool: a thin box, the caret and the picked letters drawn from the text's own
 * layout, so they sit exactly on the letters whatever their sizes. The typing itself goes to an unseen text box over it
 * (the keyboard, other languages' input and spelling marks work as anywhere). Esc, ⌘Enter or a press outside ends it.
 */
export function TextTyping({ node, sig, placed, ...typing }: { node: SvgNode; sig: string; placed: string } & Omit<TypingState, 'id'>) {
  const t = textOf(node) as LogoText;
  const lines = useLines(node, sig);
  const [text, setText] = useState(t.text);
  const [seen, setSeen] = useState(t.text);
  const [pick, setPick] = useState({ a: typing.fresh ? 0 : t.text.length, b: t.text.length });
  const [family, setFamily] = useState<string>('sans-serif');
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const group = useRef<SVGGElement | null>(null);
  const done = useRef(false);
  const drag = useRef<{ from: number; to: number } | null>(null);
  const taps = useRef({ n: 0, at: 0, x: 0, y: 0 });
  /** Where ↑ and ↓ aim, kept while they repeat. */
  const goal = useRef<number | null>(null);
  // Undone (or changed in the panel): show the words as they are now.
  if (t.text !== seen) {
    setSeen(t.text);
    setText(t.text);
  }

  useEffect(() => {
    let live = true;
    fontFamily(t.font)
      .then((f) => live && setFamily(f))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [t.font]);

  /** What's picked in the box now, drawn at once (the browser's own event for it comes late). */
  const last = useRef(pick);
  const sync = () => {
    const el = ref.current;
    if (!el || (el.selectionStart === last.current.a && el.selectionEnd === last.current.b)) return;
    last.current = { a: el.selectionStart, b: el.selectionEnd };
    setPick(last.current);
    typing.onRange(last.current.a, last.current.b);
  };
  const lineOf = (i: number) => (lines ? (lines.findLast((l) => l.from <= i) ?? lines[0]) : null);
  const xOf = (l: CaretLine, i: number) => l.xs[Math.max(0, Math.min(l.xs.length - 1, i - l.from))];
  /** The place between letters nearest to `x` on a line. */
  const nearest = (l: CaretLine, x: number) => {
    let best = 0;
    // (A wrapped line's last place is the next line's first.)
    const end = l.stop - l.from - (lines!.some((o) => o.from === l.stop && o !== l) ? 1 : 0);
    for (let k = 1; k <= Math.max(0, end); k++) if (Math.abs(l.xs[k] - x) < Math.abs(l.xs[best] - x)) best = k;
    return l.from + best;
  };
  const indexAt = (cx: number, cy: number) => {
    const m = group.current?.getScreenCTM()?.inverse();
    if (!m || !lines?.length) return text.length;
    const p = new DOMPoint(cx, cy).matrixTransform(m);
    const l = lines.find((q) => p.y < q.top + q.height) ?? lines[lines.length - 1];
    return nearest(l, p.x);
  };
  /** Picks from `anchor` to `head` (where the caret goes on from). */
  const put = (anchor: number, head: number) => {
    ref.current?.setSelectionRange(Math.min(anchor, head), Math.max(anchor, head), head < anchor ? 'backward' : 'forward');
    sync();
  };

  /** New words: shown at once, and drawn as the file has them. */
  const change = (next: string) => {
    // "- ", "* " or "1. " at the start of a paragraph turns it into a list, like Figma.
    const el = ref.current;
    const at = el?.selectionStart ?? 0;
    const from = next.lastIndexOf('\n', at - 1) + 1;
    const mark = next.length === text.length + 1 ? /^(?:([-*•])|1[.)]) $/.exec(next.slice(from, at)) : null;
    if (el && mark) {
      const key: ListKey = { start: mark[1] ? 'bullet' : 'number', cut: at - from };
      const after = listKey(retext(t, next), at, at, key);
      if (after) {
        el.value = after.text;
        el.setSelectionRange(from, from);
        setText(after.text);
        typing.onList(key, at, at, next);
        return sync();
      }
    }
    setText(next);
    typing.onChange(next);
    sync();
  };

  // As typing starts: every word picked, or the caret where it was clicked.
  const started = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || started.current || !lines) return;
    started.current = true;
    el.focus({ preventScroll: true });
    const i = typing.at ? indexAt(typing.at[0], typing.at[1]) : text.length;
    if (typing.fresh) put(0, el.value.length);
    else put(i, i);
    // Letters typed before the caret was here go in now, so quick typing loses none.
    const early = typing.early?.();
    if (early?.text) {
      const next = text.slice(0, el.selectionStart) + early.text + text.slice(el.selectionEnd);
      const caret = el.selectionStart + early.text.length;
      el.value = next;
      el.setSelectionRange(caret, caret);
      change(next);
    }
    if (early?.done) {
      done.current = true;
      typing.onDone(el.value);
    }
  });

  const latest = useRef({ finish: () => {}, sync: () => {} });
  const finish = () => {
    if (done.current) return;
    done.current = true;
    typing.onDone(text);
  };
  useEffect(() => {
    latest.current = { finish, sync };
  });
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const on = e.target as Element | null;
      // (Choosing a pattern's layer for some letters: that press is the card's.)
      if (group.current?.contains(on) || on?.closest?.(KEEPS) || layerPicking()) return;
      latest.current.finish();
    };
    // A button in the panel was pressed: the next letters go on into the text.
    const back = (e: MouseEvent) => {
      const on = e.target as Element | null;
      // (A gradient's stop was pressed: Delete and the arrows are its.)
      if (!on?.closest?.(KEEPS) || on.closest('.mvs-grad-handles, .mvs-grad-bar')) return;
      setTimeout(() => {
        if (!done.current && !document.activeElement?.matches(FIELD) && !document.querySelector('.mvs-ctx, .mvs-menu-pop'))
          ref.current?.focus({ preventScroll: true });
      });
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('click', back);
    const moved = () => latest.current.sync();
    document.addEventListener('selectionchange', moved);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('click', back);
      document.removeEventListener('selectionchange', moved);
    };
  }, []);

  const word = (i: number): { from: number; to: number } => {
    const kind = (c: string | undefined) => (c === undefined || c === '\n' ? 0 : /\s/.test(c) ? 1 : /[\p{L}\p{N}_'’]/u.test(c) ? 2 : 3);
    const k = kind(text[i]) || kind(text[i - 1]);
    let [from, to] = [i, i];
    while (from > 0 && kind(text[from - 1]) === k) from--;
    while (to < text.length && kind(text[to]) === k) to++;
    return { from, to };
  };
  const line = (i: number) => ({ from: text.lastIndexOf('\n', i - 1) + 1, to: text.indexOf('\n', i) < 0 ? text.length : text.indexOf('\n', i) });

  const onDown = (e: ReactPointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    goal.current = null;
    const i = indexAt(e.clientX, e.clientY);
    const tapped = taps.current;
    const again = e.timeStamp - tapped.at < 450 && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 5;
    const n = again ? tapped.n + 1 : 1;
    taps.current = { n, at: e.timeStamp, x: e.clientX, y: e.clientY };
    // Twice picks the word, three times its line, four times everything, like Figma.
    const part = n === 1 ? { from: i, to: i } : n === 2 ? word(i) : n === 3 ? line(i) : { from: 0, to: text.length };
    if (e.shiftKey && n === 1) {
      const anchor = el.selectionDirection === 'backward' ? el.selectionEnd : el.selectionStart;
      drag.current = { from: anchor, to: anchor };
      put(anchor, i);
    } else {
      drag.current = part;
      put(part.from, part.to);
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // No live pointer (a synthetic event): dragging still works over the text.
    }
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    const i = indexAt(e.clientX, e.clientY);
    const by = taps.current.n === 2 ? word(i) : taps.current.n === 3 ? line(i) : { from: i, to: i };
    if (by.from < d.from) put(d.to, by.from);
    else put(d.from, Math.max(by.to, d.to));
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation();
    const el = e.currentTarget;
    const mod = e.metaKey || e.ctrlKey;
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape' || (e.key === 'Enter' && mod)) {
      e.preventDefault();
      return finish();
    }
    /** A list key: true when it did something here. */
    const list = (key: ListKey) => {
      if (!listKey(retext(t, text), el.selectionStart, el.selectionEnd, key)) return false;
      e.preventDefault();
      typing.onList(key, el.selectionStart, el.selectionEnd);
      return true;
    };
    if (e.key === 'Tab') {
      e.preventDefault();
      list({ nest: e.shiftKey ? -1 : 1 });
      return;
    }
    if (mod && !e.altKey && !e.shiftKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
      e.preventDefault();
      list({ nest: e.code === 'BracketRight' ? 1 : -1 });
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && list({ end: true })) return;
    if (e.key === 'Backspace' && !mod && list({ unmark: true })) return;
    if (mod && (e.code === 'KeyZ' || (e.code === 'KeyY' && !e.metaKey))) {
      e.preventDefault();
      return typing.onUndo(e.shiftKey || e.code === 'KeyY');
    }
    if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyA') {
      e.preventDefault();
      return put(0, el.value.length);
    }
    const key = textKey(e.nativeEvent);
    if (key) {
      e.preventDefault();
      return typing.onKey(key);
    }
    const back = el.selectionDirection === 'backward';
    const head = back ? el.selectionStart : el.selectionEnd;
    const anchor = e.shiftKey ? (back ? el.selectionEnd : el.selectionStart) : null;
    const now = lineOf(head);
    const go = (i: number) => {
      e.preventDefault();
      put(anchor ?? i, i);
    };
    // Up, down and a line's ends follow the lines as they're drawn.
    if (now && lines && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
      if (mod) return go(e.key === 'ArrowUp' ? 0 : text.length);
      const next = lines[lines.indexOf(now) + (e.key === 'ArrowUp' ? -1 : 1)];
      if (!next) return go(e.key === 'ArrowUp' ? 0 : text.length);
      goal.current ??= xOf(now, head);
      return go(nearest(next, goal.current));
    }
    goal.current = null;
    if (now && lines && (e.key === 'Home' || (e.metaKey && e.key === 'ArrowLeft'))) return go(now.from);
    if (now && lines && (e.key === 'End' || (e.metaKey && e.key === 'ArrowRight'))) return go(nearest(now, 1e6));
  };

  const area = textArea(node) ?? [0, 0, 0, 0];
  const w = Math.max(0, area[2] - area[0]);
  const h = Math.max(0, area[3] - area[1]);
  // Words past a fixed box can be clicked too.
  const low = Math.max(h, ...(lines ?? []).map((l) => l.top + l.height - area[1]));
  const [a, b] = [Math.min(pick.a, t.text.length), Math.min(pick.b, t.text.length)];
  const caret = a === b ? lineOf(a) : null;
  const fill = attr(node, 'fill');
  const ink = !fill || fill === 'currentColor' || fill === 'none' || fill.startsWith('url') || fill.startsWith('var') ? 'var(--mvs-ink)' : fill;
  const lh = (t.size * t.leading) / 100;
  const room = t.size * 2;
  const onPath = Boolean(t.onPath);
  const lead = t.align === 'center' ? room / 2 : t.align === 'right' ? room : 0;
  return (
    <g ref={group} className="mvs-typing" transform={[placed, attr(node, 'transform'), textTurn(node)?.transform].filter(Boolean).join(' ') || undefined}>
      {!onPath && <rect x={area[0]} y={area[1]} width={w} height={h} className="mvs-tbox-line" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
      {a !== b &&
        lines?.map((l) => {
          const [from, to] = [Math.max(a, l.from), Math.min(b, l.stop)];
          if (from > to || b <= l.from || a > l.stop) return null;
          // A picked line break shows as a sliver past the line's end.
          const nl = b > l.stop && text[l.stop] === '\n' ? t.size * 0.2 : 0;
          return (
            <rect
              key={l.from}
              className="mvs-typing-pick"
              x={xOf(l, from)}
              y={l.top}
              width={xOf(l, to) - xOf(l, from) + nl}
              height={l.height}
              pointerEvents="none"
            />
          );
        })}
      <foreignObject
        x={area[0] - lead}
        y={area[1]}
        width={(t.wrap || w) + (t.wrap ? 0 : room)}
        height={Math.max(h, lh)}
        overflow="visible"
        pointerEvents="none"
      >
        <textarea
          ref={ref}
          value={text}
          spellCheck={!t.runs && !onPath}
          aria-label="Text"
          wrap={t.wrap ? 'soft' : 'off'}
          className={onPath ? 'is-shown' : undefined}
          style={{
            fontFamily: `"${family}"`,
            fontSize: t.size,
            lineHeight: `${lh}px`,
            letterSpacing: `${t.spacing / 100}em`,
            textAlign: t.align,
            height: Math.max(h, lh),
            whiteSpace: t.wrap ? 'pre-wrap' : undefined,
          }}
          onChange={(e) => {
            goal.current = null;
            // The words come back from the file as they're drawn; until then these are the ones to show.
            // Smart quotes, like Figma's: the quote just typed curls the way it should.
            const el = e.target;
            const at = el.selectionStart;
            const next = (e.nativeEvent as InputEvent).inputType === 'insertText' && readSettings().smartQuotes ? smartQuote(text, el.value, at) : el.value;
            if (next !== el.value) {
              el.value = next;
              el.setSelectionRange(at, at);
            }
            change(next);
          }}
          onSelect={sync}
          onKeyDown={onKeyDown}
          onKeyUp={(e) => e.stopPropagation()}
        />
      </foreignObject>
      <rect
        x={area[0] - t.size * 0.15}
        y={area[1]}
        width={Math.max(w, 1) + t.size * 0.3}
        height={Math.max(low, 1)}
        fill="transparent"
        className="mvs-typing-hit"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={(e) => e.stopPropagation()}
      />
      {caret && !onPath && (
        <line
          key={`${a}:${text.length}`}
          className="mvs-caret"
          x1={xOf(caret, a)}
          y1={caret.top}
          x2={xOf(caret, a)}
          y2={caret.top + caret.height}
          stroke={ink}
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
        />
      )}
    </g>
  );
}
