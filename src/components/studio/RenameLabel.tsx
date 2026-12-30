'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * A name you can rename in place, like a Figma frame: double-click to type, Enter or click away
 * to keep, Esc to cancel.
 */
export function RenameLabel({
  value,
  onRename,
  className,
  autoEdit,
  onAutoEdit,
  onTab,
  allowEmpty,
}: {
  value: string;
  onRename: (next: string) => void;
  /** An emptied name is passed on (the owner then gives the default name back). */
  allowEmpty?: boolean;
  className?: string;
  /** Start editing right away (e.g. after double-clicking another icon's name, which opens it). */
  autoEdit?: boolean;
  onAutoEdit?: () => void;
  /** Tab: keep this name and go on to the next one (⇧Tab: the one before), like Figma. */
  onTab?: (back: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement | null>(null);

  // Focused before it paints, so its box (widened while focused) never shows cut off.
  useLayoutEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);

  // Asked to start editing (adjusted during render, React's pattern for reacting to a prop). Starts from false so a
  // label that first appears already asked (a long layer list builds a row only once it scrolls into view) opens too.
  const [lastAuto, setLastAuto] = useState<boolean | undefined>(false);
  if (autoEdit !== lastAuto) {
    setLastAuto(autoEdit);
    if (autoEdit) {
      setDraft(value);
      setEditing(true);
    }
  }
  useEffect(() => {
    if (autoEdit) onAutoEdit?.();
  }, [autoEdit, onAutoEdit]);

  if (!editing) {
    return (
      <span
        className={className}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setDraft(value);
          setEditing(true);
        }}
      >
        {value}
      </span>
    );
  }

  const done = (keep: boolean) => {
    setEditing(false);
    const next = draft.trim();
    // An empty name is allowed where the owner gives a default back (a layer's numbered name), like Figma.
    if (keep && (next || allowEmpty) && next !== value) onRename(next);
  };

  return (
    <input
      ref={ref}
      className={`mvs-rename${className ? ` ${className}` : ''}`}
      value={draft}
      spellCheck={false}
      aria-label="Icon name"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => done(true)}
      onKeyDown={(e) => {
        e.stopPropagation(); // typing never triggers editor shortcuts
        if (e.key === 'Enter') done(true);
        else if (e.key === 'Escape') done(false);
        else if (e.key === 'Tab' && onTab) {
          e.preventDefault();
          done(true);
          onTab(e.shiftKey);
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    />
  );
}
