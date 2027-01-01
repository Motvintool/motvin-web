'use client';

import { useEffect, useRef, useState } from 'react';
import { addFontFile } from '@/lib/studio/text';
import type { FontSwaps } from '@/lib/studio/replaceFonts';
import { FontPicker, useFamily, useFonts } from './FontPicker';
import { ContextMenu } from './MenuBar';
import type { MissingFont } from './MissingFonts';
import { dragByHead } from './popDrag';

const Chevron = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="m7 10 5 5 5-5" />
  </svg>
);

/** One missing font, with the family and style that take its place. */
function SwapRow({
  font,
  to,
  used,
  onPick,
  onOpen,
  onError,
}: {
  font: MissingFont;
  to?: string;
  used: string[];
  onPick: (id: string) => void;
  onOpen: (open: boolean) => void;
  onError: (message: string) => void;
}) {
  const listed = useFonts();
  const { family, styles, styleLabel } = useFamily(to ?? font.id, listed);
  const [picker, setPicker] = useState<{ top: number; left: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const file = useRef<HTMLInputElement | null>(null);
  const name = font.name ?? 'Font from another computer';
  const open = (at: { top: number; left: number } | null) => {
    setPicker(at);
    onOpen(!!at);
  };
  return (
    <div className="mvs-swap-row">
      <span className="mvs-swap-name" title={name}>
        {name}
      </span>
      <button
        type="button"
        className="mvs-field mvs-font-pick"
        aria-haspopup="dialog"
        aria-expanded={!!picker}
        aria-label={`Replace ${name} with`}
        onClick={(e) => {
          if (picker) return open(null);
          // Beside the box, where there's room.
          const box = e.currentTarget.closest('.mvs-swap-pop')!.getBoundingClientRect();
          const left = box.right + 308 < window.innerWidth ? box.right + 8 : box.left > 316 ? box.left - 308 : Math.max(8, window.innerWidth - 308);
          open({ top: Math.max(8, Math.min(box.top, window.innerHeight - 568)), left });
        }}
      >
        <span>{to ? family : 'Choose a font'}</span>
        <Chevron />
      </button>
      <button
        type="button"
        className="mvs-field mvs-font-pick"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label={`Style in place of ${name}`}
        disabled={!to || styles.length < 2}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        <span>{to ? styleLabel : 'Style'}</span>
        <Chevron />
      </button>
      <ContextMenu
        at={menu}
        items={styles.map((s) => ({ label: s.label, checked: s.id === to, onSelect: () => onPick(s.id) }))}
        onClose={() => setMenu(null)}
      />
      {picker && (
        <FontPicker
          at={picker}
          current={to ?? font.id}
          currentFamily={to ? family : ''}
          own={listed.fonts.filter((f) => f.own)}
          used={used}
          onPick={(id) => {
            onPick(id);
            open(null);
          }}
          onAddOwn={() => file.current?.click()}
          onClose={() => open(null)}
        />
      )}
      <input
        ref={file}
        type="file"
        accept=".otf,.ttf,.woff"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          void addFontFile(f)
            .then((added) => {
              onPick(added.id);
              open(null);
            })
            .catch((err: Error) => onError(err.message));
        }}
      />
    </div>
  );
}

/** Figma's Missing fonts box: a font and style to use for each missing one, changed in the whole file at once. */
export function ReplaceFonts({
  missing,
  used,
  onReplace,
  onError,
  onClose,
}: {
  missing: MissingFont[];
  /** The fonts the file's texts use (the picker's In this file). */
  used: string[];
  /** True when it's done: the box closes. */
  onReplace: (swaps: FontSwaps) => Promise<boolean>;
  onError: (message: string) => void;
  onClose: () => void;
}) {
  const [to, setTo] = useState<FontSwaps>({});
  const [busy, setBusy] = useState(false);
  const picking = useRef(false);
  const swaps: FontSwaps = Object.fromEntries(missing.flatMap((m) => (to[m.id] ? [[m.id, to[m.id]]] : [])));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // (Esc in the font list or a menu closes only that.)
      if (e.key !== 'Escape' || picking.current || document.querySelector('.mvs-ctx')) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  return (
    <div className="mvs-fx-pop mvs-swap-pop" role="dialog" aria-label="Missing fonts">
      <div className="mvs-fx-pop-head" onPointerDown={dragByHead}>
        <span className="mvs-paint-pop-title">Missing fonts</span>
        <button type="button" className="mvs-icon-btn" aria-label="Close" onClick={onClose}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div className="mvs-swap-list">
        <div className="mvs-swap-row mvs-swap-top" aria-hidden="true">
          <span>Missing</span>
          <span>Replacement</span>
        </div>
        {missing.map((m) => (
          <SwapRow
            key={m.id}
            font={m}
            to={to[m.id]}
            used={used}
            onPick={(id) => setTo((was) => ({ ...was, [m.id]: id }))}
            onOpen={(open) => (picking.current = open)}
            onError={onError}
          />
        ))}
      </div>
      <div className="mvs-swap-foot">
        <button
          type="button"
          className="mvs-side-btn mvs-side-btn--dark"
          disabled={busy || !Object.keys(swaps).length}
          onClick={() => {
            setBusy(true);
            void onReplace(swaps).then((done) => (done ? onClose() : setBusy(false)));
          }}
        >
          {busy ? 'Replacing…' : 'Replace'}
        </button>
      </div>
    </div>
  );
}
