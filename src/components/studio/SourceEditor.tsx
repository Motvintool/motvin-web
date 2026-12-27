'use client';

import { useEffect, useMemo, useRef, type ReactNode } from 'react';

/**
 * Editable SVG source with highlights. A transparent textarea sits exactly on
 * top of a coloured copy of the same text, so typing feels native while the
 * copy underneath shows syntax colours and what is selected on the canvas.
 */

export type Mark = { start: number; end: number; kind: 'sel' | 'pt' };

type Props = {
  value: string;
  marks: Mark[];
  onChange: (value: string) => void;
  /** Caret moved (click, arrows, typing). */
  onCaret: (position: number) => void;
};

const TOKEN = /<!--[\s\S]*?(?:-->|$)|(<\/?)([\w:.-]+)|\s([\w:.-]+)(=)("[^"]*"|'[^']*')/g;

type Span = { start: number; end: number; cls: string };

function tokens(text: string): Span[] {
  const out: Span[] = [];
  TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN.exec(text))) {
    if (m[0].startsWith('<!--')) out.push({ start: m.index, end: m.index + m[0].length, cls: 'cmt' });
    else if (m[2]) {
      const s = m.index + m[1].length;
      out.push({ start: s, end: s + m[2].length, cls: 'tag' });
    } else if (m[3]) {
      const s = m.index + 1;
      out.push({ start: s, end: s + m[3].length, cls: 'attr' });
      const v = s + m[3].length + 1;
      out.push({ start: v, end: v + m[5].length, cls: 'val' });
    }
  }
  return out;
}

/** Coloured pieces of SVG/markup text; also used by the read-only Code view. */
export function highlight(text: string, marks: Mark[] = []): ReactNode[] {
  const toks = tokens(text);
  const cuts = new Set<number>([0, text.length]);
  for (const s of [...toks, ...marks]) {
    cuts.add(Math.max(0, Math.min(text.length, s.start)));
    cuts.add(Math.max(0, Math.min(text.length, s.end)));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const nodes: ReactNode[] = [];
  let ti = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    while (ti < toks.length && toks[ti].end <= a) ti++;
    const tok = toks[ti] && toks[ti].start <= a && toks[ti].end >= b ? toks[ti].cls : '';
    const inPt = marks.some((m) => m.kind === 'pt' && m.start <= a && m.end >= b);
    const inSel = marks.some((m) => m.kind === 'sel' && m.start <= a && m.end >= b);
    const cls = [tok && `mvs-t-${tok}`, inSel && 'mvs-mark', inPt && 'mvs-mark-pt'].filter(Boolean).join(' ');
    const piece = text.slice(a, b);
    nodes.push(
      cls ? (
        <span key={a} className={cls} data-first={inSel && marks.some((m) => m.start === a) ? '' : undefined}>
          {piece}
        </span>
      ) : (
        piece
      ),
    );
  }
  return nodes;
}

export function SourceEditor({ value, marks, onChange, onCaret }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const layer = useMemo(() => highlight(value, marks), [value, marks]);
  const firstMark = marks.length ? Math.min(...marks.map((m) => m.start)) : -1;

  // Keep the highlighted text in view when the canvas selection changes.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || firstMark < 0) return;
    const el = wrap.querySelector<HTMLElement>('[data-first]');
    if (!el) return;
    const top = el.offsetTop;
    if (top < wrap.scrollTop + 8 || top > wrap.scrollTop + wrap.clientHeight - 40) {
      wrap.scrollTo({ top: Math.max(0, top - wrap.clientHeight / 3), behavior: 'smooth' });
    }
  }, [firstMark]);

  const caret = (el: HTMLTextAreaElement) => onCaret(el.selectionStart);

  return (
    <div className="mvs-source" ref={wrapRef}>
      <div className="mvs-source-inner">
        <pre className="mvs-source-layer mvs-mono" aria-hidden="true">
          {layer}
          {'\n'}
        </pre>
        <textarea
          className="mvs-source-input mvs-mono"
          value={value}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          aria-label="SVG source"
          onChange={(e) => onChange(e.target.value)}
          onSelect={(e) => caret(e.currentTarget)}
          onClick={(e) => caret(e.currentTarget)}
          onKeyUp={(e) => caret(e.currentTarget)}
        />
      </div>
    </div>
  );
}
