'use client';

import { useEffect, useRef, useState } from 'react';
import { fontFamily, textFrame, textOf } from '@/lib/studio/text';
import type { SvgNode } from '@/lib/studio/svgDoc';

/** Which text is being typed, and what to do with each change. */
export type TypingState = { id: number; fresh: boolean; onChange: (text: string) => void; onDone: (text: string) => void };

export type TextTypingProps = {
  node: SvgNode;
  /** Just placed: its words start selected, so typing replaces them (like Illustrator's placeholder). */
  fresh: boolean;
  onChange: (text: string) => void;
  onDone: (text: string) => void;
};

/**
 * Typing on the canvas, like Illustrator's type tool: a see-through text box in the same font sits over the drawing,
 * so the caret and selection line up with the letters while the drawing itself redraws as you type. It lives in the
 * canvas's own units, so it zooms and pans with the art. Esc or a click outside ends typing.
 */
export function TextTyping({ node, fresh, onChange, onDone }: TextTypingProps) {
  const t = textOf(node);
  const [text, setText] = useState(() => t?.text ?? '');
  const [family, setFamily] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const done = useRef(false);
  const fontId = t?.font ?? '';

  useEffect(() => {
    let live = true;
    fontFamily(fontId)
      .then((f) => live && setFamily(f))
      .catch(() => live && setFamily('sans-serif'));
    return () => {
      live = false;
    };
  }, [fontId]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !family) return;
    el.focus({ preventScroll: true });
    if (fresh) el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
  }, [family, fresh]);

  if (!t) return null;
  const frame = textFrame(node);
  const lines = text.split('\n');
  const lh = (t.size * t.leading) / 100;
  // Room to grow on the side(s) the text grows to, so the box never clips what's typed before the drawing catches up.
  const longest = Math.max(...lines.map((l) => l.length), 1);
  const room = Math.max(t.size * 2, longest * t.size * 0.8 - frame.width);
  const width = frame.width + room;
  const x = t.align === 'center' ? frame.x - room / 2 : t.align === 'right' ? frame.x - room : frame.x;
  const height = lh * lines.length + t.size * 0.5;
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone(text);
  };

  return (
    <foreignObject x={x} y={frame.y} width={width} height={height} className="mvs-typing" overflow="visible">
      <textarea
        ref={ref}
        value={text}
        spellCheck={false}
        aria-label="Text"
        wrap="off"
        style={{
          fontFamily: family ? `"${family}"` : 'sans-serif',
          fontSize: t.size,
          lineHeight: `${lh}px`,
          letterSpacing: `${t.spacing / 100}em`,
          textAlign: t.align,
          transform: t.slant ? `skewX(${-t.slant}deg)` : undefined,
          height: lh * lines.length,
          visibility: family ? 'visible' : 'hidden',
        }}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            finish();
          }
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onBlur={finish}
      />
    </foreignObject>
  );
}
