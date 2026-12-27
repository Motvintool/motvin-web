'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenu, type MenuItem } from './MenuBar';
import {
  addCollection,
  addMode,
  addVariable,
  blankValue,
  COLOUR_SCOPES,
  cssName,
  duplicateCollection,
  duplicateVariable,
  moveGroup,
  moveVariables,
  NUMBER_SCOPES,
  variablesCss,
  variablesJson,
  groupOf,
  joinColour,
  leafOf,
  normColour,
  pickable,
  removeCollection,
  removeMode,
  removeVariables,
  resolveNumber,
  resolveVariable,
  splitColour,
  typeOf,
  wouldLoop,
  type ColourVariable,
  type Paint,
  type VarScope,
  type VarType,
  type VarValue,
  type Variables,
} from '@/lib/studio/variables';

/* ------------------------------------------------------------------ bits */

/** A colour as Figma shows it: solid on the left, the see-through half on a checkerboard. */
export function VarChip({ colour, size = 16 }: { colour: string | null; size?: number }) {
  const { hex, alpha } = splitColour(colour ?? '#000000');
  const see = `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${alpha})`;
  return (
    <i className="mvs-var-chip" style={{ width: size, height: size }} aria-hidden="true">
      <b style={{ background: hex }} />
      <b className="is-see" style={{ background: `linear-gradient(${see}, ${see}), var(--mvs-checker)` }} />
    </i>
  );
}

/** A number variable's mark, like Figma's "#" chip. */
export function NumChip({ size = 16 }: { size?: number }) {
  return (
    <i className="mvs-var-num" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 16 16" width={size * 0.75} height={size * 0.75} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
        <path d="M6 3 5 13M11 3l-1 10M3 6h10M2.5 10h10" />
      </svg>
    </i>
  );
}

export const fmtNum = (n: number | null) => (n === null ? '–' : String(Number(n.toFixed(2))));

const Glyph = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);
const PLUS = 'M12 5v14M5 12h14';
const CLOSE = 'M6 6l12 12M18 6L6 18';
const SEARCH = 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4';
const GRID =
  'M7.5 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM16.5 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM7.5 19a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM16.5 19a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z';
const LIST = 'M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01';
const CARET = 'm7 10 5 5 5-5';
const HASH = 'M10 4 8 20M16 4l-2 16M5 9h15M4 15h15';
const EXPORT = 'M12 15V4M8 8l4-4 4 4M5 14v4a2 2 0 002 2h10a2 2 0 002-2v-4';
export const DETACH = 'M9 15l-1.5 1.5a3 3 0 01-4.2-4.2L6 9.6M15 9l1.5-1.5a3 3 0 014.2 4.2L18 14.4M9 4v2M4 9h2M15 20v-2M20 15h-2';
export const VAR_ICON =
  'M7.5 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM16.5 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM7.5 19a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM16.5 19a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z';
const PALETTE =
  'M12 21a9 9 0 1 1 9-9c0 1.7-1.3 3-3 3h-1.8a1.7 1.7 0 0 0-1.2 2.9c.3.3.5.8.5 1.2A1.9 1.9 0 0 1 12 21zM7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01M17 11h.01';

export const IconBtn = ({ label, d, onClick, on }: { label: string; d: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; on?: boolean }) => (
  <button type="button" className={`mvs-icon-btn${on ? ' is-on' : ''}`} aria-label={label} aria-pressed={on} onClick={onClick}>
    <Glyph d={d} />
  </button>
);

/** A dropdown in our menu style. */
function Pick({ value, items, label, wide }: { value: string; items: MenuItem[]; label: string; wide?: boolean }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        type="button"
        className={`mvs-field mvs-font-pick${wide ? ' mvs-field--wide' : ''}`}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label={label}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        <span>{value}</span>
        <Glyph d={CARET} size={14} />
      </button>
      <ContextMenu at={menu} items={items} onClose={() => setMenu(null)} />
    </>
  );
}

/** Closes on a click outside `ref` (menus it opens count as inside) or Esc. */
function useDismiss(ref: React.RefObject<HTMLElement | null>, onClose: () => void, on = true) {
  useEffect(() => {
    if (!on) return;
    const close = (e: Event) => {
      if (e.type === 'keydown') {
        if ((e as KeyboardEvent).key !== 'Escape') return;
        e.stopPropagation();
        return onClose();
      }
      const t = e.target as Element | null;
      if (ref.current?.contains(t) || t?.closest?.('.mvs-menu-pop, .mvs-ctx, .mvs-var-pop')) return;
      onClose();
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
    };
  }, [ref, onClose, on]);
}

/* ------------------------------------------------------------- libraries */

/**
 * Figma's Libraries tab: search, a collection filter, list or grid, the variables grouped by their groups. Clicking
 * one binds it. `exclude` leaves out variables that can't be picked (the one being edited, ones that would loop).
 */
export function VarLibrary({
  model,
  paint,
  current,
  onPick,
  modes,
  exclude,
  onEdit,
  kind,
}: {
  model: Variables;
  /** Every variable of this type, scopes aside (an alias's target). */
  kind?: VarType;
  /** Where it goes: a paint, or a scope (radius, width, opacity, effect…); numbers list number variables. */
  paint: Paint | VarScope;
  current: string | null;
  onPick: (id: string) => void;
  modes?: Record<string, string>;
  exclude?: (id: string) => boolean;
  onEdit?: () => void;
}) {
  const [q, setQ] = useState('');
  const [col, setCol] = useState<string>('all');
  const [grid, setGrid] = useState(false);
  const list = (kind ? model.vars.filter((v) => !v.hidden && typeOf(v) === kind) : pickable(model, paint)).filter(
    (v) => (col === 'all' || v.collection === col) && !exclude?.(v.id) && v.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const sections = model.collections
    .filter((c) => col === 'all' || c.id === col)
    .map((c) => {
      const mine = list.filter((v) => v.collection === c.id);
      const groups = [...new Set(mine.map((v) => groupOf(v.name)))];
      return { c, groups: groups.map((g) => ({ g, vars: mine.filter((v) => groupOf(v.name) === g) })) };
    })
    .filter((s) => s.groups.length);
  const colName = col === 'all' ? 'All libraries' : (model.collections.find((c) => c.id === col)?.name ?? 'All libraries');
  return (
    <div className="mvs-var-lib">
      <label className="mvs-search mvs-var-search">
        <Glyph d={SEARCH} size={14} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search variables" spellCheck={false} />
      </label>
      <div className="mvs-var-lib-bar">
        <Pick
          value={colName}
          label="Collection"
          items={[
            { label: 'All libraries', checked: col === 'all', onSelect: () => setCol('all') },
            ...(model.collections.length ? [{ kind: 'separator' as const }] : []),
            ...model.collections.map((c) => ({ label: c.name, checked: col === c.id, onSelect: () => setCol(c.id) })),
          ]}
        />
        <IconBtn label={grid ? 'Show as list' : 'Show as grid'} d={grid ? LIST : GRID} onClick={() => setGrid((g) => !g)} />
      </div>
      <div className="mvs-var-lib-list">
        {!sections.length && <p className="mvs-side-hint">{model.vars.length ? 'No variables match.' : 'No variables yet.'}</p>}
        {sections.map(({ c, groups }) => (
          <div key={c.id}>
            {model.collections.length > 1 && col === 'all' && <div className="mvs-var-lib-head">{c.name}</div>}
            {groups.map(({ g, vars }) => (
              <div key={g || '-'}>
                {g && <div className="mvs-var-lib-group">{g.split('/').join(' / ')}</div>}
                <div className={grid ? 'mvs-var-lib-grid' : ''}>
                  {vars.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      className={`mvs-var-lib-item${v.id === current ? ' is-on' : ''}`}
                      title={grid ? leafOf(v.name) : v.description || undefined}
                      aria-label={v.name}
                      onClick={() => onPick(v.id)}
                    >
                      {typeOf(v) === 'number' ? (
                        <NumChip size={grid ? 24 : 16} />
                      ) : (
                        <VarChip colour={resolveVariable(model, v.id, modes)} size={grid ? 24 : 16} />
                      )}
                      {!grid && <span>{leafOf(v.name)}</span>}
                      {!grid && typeOf(v) === 'number' && <em className="mvs-var-lib-num">{fmtNum(resolveNumber(model, v.id, modes))}</em>}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      {onEdit && (
        <button type="button" className="mvs-var-lib-open" onClick={onEdit}>
          Open variables
        </button>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- create */

/** Figma's create popover: Style or Variable, its collection, name and value; Create makes it and binds it. */
export function CreateVarPop({
  model,
  colour,
  at,
  onVariable,
  onStyle,
  onClose,
}: {
  model: Variables;
  colour: string;
  at: { top: number; left?: number; right?: number };
  onVariable: (collection: string | undefined, name: string) => void;
  onStyle?: (name: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'style' | 'variable'>('variable');
  const [col, setCol] = useState<string | undefined>(model.collections[0]?.id);
  const nextName = useMemo(() => {
    const names = new Set(model.vars.filter((v) => v.collection === col).map((v) => v.name));
    if (!names.has('Color')) return 'Color';
    let k = 2;
    while (names.has(`Color ${k}`)) k++;
    return `Color ${k}`;
  }, [model, col]);
  const [name, setName] = useState(nextName);
  const ref = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  useDismiss(ref, onClose);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [tab]);
  const create = () => {
    if (tab === 'style') onStyle?.(name.trim() || 'Colour');
    else onVariable(col, name.trim() || nextName);
    onClose();
  };
  return (
    <div ref={ref} className="mvs-fx-pop mvs-var-pop mvs-var-create" role="dialog" aria-label="Create" style={at}>
      <div className="mvs-fx-pop-head">
        <div className="mvs-seg" role="tablist" aria-label="Create">
          {onStyle && (
            <button type="button" role="tab" aria-selected={tab === 'style'} className={tab === 'style' ? 'is-on' : ''} onClick={() => setTab('style')}>
              Style
            </button>
          )}
          <button type="button" role="tab" aria-selected={tab === 'variable'} className={tab === 'variable' ? 'is-on' : ''} onClick={() => setTab('variable')}>
            Variable
          </button>
        </div>
        <IconBtn label="Close" d={CLOSE} onClick={onClose} />
      </div>
      <div className="mvs-fx-pop-body">
        {tab === 'variable' && (
          <div className="mvs-row">
            <span className="mvs-row-label">Collection</span>
            <Pick
              wide
              label="Collection"
              value={model.collections.find((c) => c.id === col)?.name ?? 'Variable collection'}
              items={
                model.collections.length
                  ? model.collections.map((c) => ({ label: c.name, checked: c.id === col, onSelect: () => setCol(c.id) }))
                  : [{ label: 'Variable collection', checked: true, onSelect: () => {} }]
              }
            />
          </div>
        )}
        <div className="mvs-row">
          <span className="mvs-row-label">Name</span>
          <input
            ref={input}
            className="mvs-field mvs-field--wide"
            value={name}
            spellCheck={false}
            aria-label="Name"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
          />
        </div>
        <div className="mvs-row">
          <span className="mvs-row-label">Value</span>
          <span className="mvs-var-value-pill">
            <VarChip colour={colour} />
            <span>{splitColour(colour).hex.slice(1).toUpperCase()}</span>
            {splitColour(colour).alpha < 1 && <em>{Math.round(splitColour(colour).alpha * 100)}%</em>}
          </span>
        </div>
        <div className="mvs-var-create-go">
          <button type="button" className="mvs-side-btn is-primary" onClick={create}>
            {tab === 'style' ? 'Create style' : 'Create variable'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- value popover */

/** A colour value to edit: hex, opacity and a picker; Libraries points it at another variable instead (an alias). */
function ValuePop({
  model,
  value,
  self,
  at,
  type,
  onNumber,
  onColour,
  onAlias,
  onClose,
}: {
  model: Variables;
  value: VarValue;
  self: string;
  at: { top: number; left: number };
  type: VarType;
  onNumber: (n: number) => void;
  onColour: (c: string) => void;
  onAlias: (id: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'custom' | 'libraries'>('alias' in value ? 'libraries' : 'custom');
  const ref = useRef<HTMLDivElement | null>(null);
  useDismiss(ref, onClose);
  const colour = 'alias' in value ? (resolveVariable(model, value.alias) ?? '#000000') : 'color' in value ? value.color : '#000000';
  const number = 'alias' in value ? (resolveNumber(model, value.alias) ?? 0) : 'number' in value ? value.number : 0;
  const { hex, alpha } = splitColour(colour);
  return (
    <div ref={ref} className="mvs-fx-pop mvs-var-pop" role="dialog" aria-label="Value" style={{ top: at.top, left: at.left }}>
      <div className="mvs-fx-pop-head">
        <div className="mvs-seg" role="tablist" aria-label="Value">
          <button type="button" role="tab" aria-selected={tab === 'custom'} className={tab === 'custom' ? 'is-on' : ''} onClick={() => setTab('custom')}>
            Custom
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'libraries'}
            className={tab === 'libraries' ? 'is-on' : ''}
            onClick={() => setTab('libraries')}
          >
            Libraries
          </button>
        </div>
        <IconBtn label="Close" d={CLOSE} onClick={onClose} />
      </div>
      <div className="mvs-fx-pop-body">
        {tab === 'custom' ? (
          type === 'number' ? (
            <div className="mvs-var-hexalpha is-big is-num">
              <NumInput value={number} onChange={onNumber} />
            </div>
          ) : (
            <HexAlpha hex={hex} alpha={alpha} onChange={(h, a) => onColour(joinColour(h, a))} big />
          )
        ) : (
          <VarLibrary
            model={model}
            kind={type}
            paint="fill"
            current={'alias' in value ? value.alias : null}
            exclude={(id) => id === self || wouldLoop(model, self, id)}
            onPick={onAlias}
          />
        )}
      </div>
    </div>
  );
}

/** A number value, typed (Enter keeps it, Esc goes back). */
export function NumInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <input
      key={value}
      className="mvs-field mvs-var-numfield"
      defaultValue={fmtNum(value)}
      inputMode="decimal"
      aria-label="Number"
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.currentTarget.value = fmtNum(value);
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const n = Number(e.target.value.replace(/[^0-9.+-]/g, ''));
        if (Number.isFinite(n) && e.target.value.trim() !== '') {
          if (n !== value) onChange(n);
        } else e.target.value = fmtNum(value);
      }}
    />
  );
}

/** Hex and opacity fields with a colour picker, like Figma's value row. */
export function HexAlpha({ hex, alpha, onChange, big }: { hex: string; alpha: number; onChange: (hex: string, alpha: number) => void; big?: boolean }) {
  return (
    <div className={`mvs-var-hexalpha${big ? ' is-big' : ''}`}>
      <label className="mvs-swatch mvs-swatch--small" style={{ background: hex }}>
        <input type="color" value={hex} onChange={(e) => onChange(e.target.value, alpha)} aria-label="Pick colour" />
      </label>
      <input
        key={hex}
        className="mvs-field mvs-var-hex"
        defaultValue={hex.slice(1).toUpperCase()}
        spellCheck={false}
        aria-label="Hex"
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.currentTarget.value = hex.slice(1).toUpperCase();
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => {
          const t = e.target.value.trim().replace(/^#/, '');
          if (/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t)) onChange(normColour(`#${t}`), alpha);
          else e.target.value = hex.slice(1).toUpperCase();
        }}
      />
      <input
        key={`a${alpha}`}
        className="mvs-field mvs-var-alpha"
        defaultValue={Math.round(alpha * 100)}
        aria-label="Opacity"
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          const n = Number(e.target.value.replace('%', ''));
          if (Number.isFinite(n)) onChange(hex, Math.max(0, Math.min(100, n)) / 100);
          else e.target.value = String(Math.round(alpha * 100));
        }}
      />
      <span className="mvs-var-pct">%</span>
    </div>
  );
}

/* -------------------------------------------------------------- the table */

type Edit = (next: Variables, key?: string | null) => void;

/** One name cell: double-click (or Rename) to type a new one; Enter keeps it, Esc goes back. */
function NameCell({ value, editing, onDone, onStart }: { value: string; editing: boolean; onDone: (v: string | null) => void; onStart: () => void }) {
  return editing ? (
    <input
      autoFocus
      className="mvs-field mvs-var-rename"
      defaultValue={value}
      spellCheck={false}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.stopPropagation();
          onDone(null);
        }
      }}
      onBlur={(e) => onDone(e.target.value.trim() || null)}
      onClick={(e) => e.stopPropagation()}
    />
  ) : (
    <span className="mvs-var-name-text" onDoubleClick={onStart}>
      {value}
    </span>
  );
}

/**
 * The Variables window, like Figma's: collections on the left (add, rename, delete), the groups of the open one,
 * and its variables as a table with a column per mode (add, rename, delete modes). Rows rename on double-click,
 * values edit in place (hex and opacity) or point at another variable; right-click for Edit, Duplicate, Delete.
 */
export function VariablesManager({
  model,
  onChange,
  onClose,
  uses,
  onSelectUses,
  onCopy,
}: {
  model: Variables;
  onChange: Edit;
  onClose: () => void;
  /** How many layers use each variable (Select matching layers). */
  uses?: Map<string, number>;
  onSelectUses?: (id: string) => void;
  onCopy?: (text: string, message: string) => void;
}) {
  const [colId, setColId] = useState<string | null>(model.collections[0]?.id ?? null);
  const col = model.collections.find((c) => c.id === colId) ?? model.collections[0] ?? null;
  const [group, setGroup] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [valuePop, setValuePop] = useState<{ v: string; mode: string; top: number; left: number } | null>(null);
  const [editing, setEditing] = useState<{ v: string; top: number; left: number } | null>(null);
  // Drag to reorder (rows, or groups in the side list), like Figma's table.
  const [drag, setDrag] = useState<{ ids: string[] } | { group: string } | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | { group: string } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);

  // Esc closes the window (when no menu or popover is open on top), like Figma's.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (e.key === 'Escape' && !menu && !valuePop && !editing && !renaming) {
        e.stopPropagation();
        onClose();
      }
      if (!typing && (e.key === 'Delete' || e.key === 'Backspace') && picked.length && !renaming) {
        e.preventDefault();
        e.stopPropagation();
        onChange(removeVariables(model, picked));
        setPicked([]);
      }
      if (!typing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && picked.length) {
        e.preventDefault();
        e.stopPropagation();
        let m = model;
        for (const id of picked) m = duplicateVariable(m, id).model;
        onChange(m);
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [menu, valuePop, editing, renaming, picked, model, onChange, onClose]);

  const vars = useMemo(() => (col ? model.vars.filter((v) => v.collection === col.id) : []), [model, col]);
  const groups = useMemo(() => {
    const out: { g: string; n: number }[] = [];
    for (const v of vars) {
      const parts = groupOf(v.name).split('/').filter(Boolean);
      for (let i = 1; i <= parts.length; i++) {
        const g = parts.slice(0, i).join('/');
        const at = out.find((x) => x.g === g);
        if (at) {
          if (i === parts.length) at.n++;
        } else out.push({ g, n: i === parts.length ? 1 : 0 });
      }
    }
    return out;
  }, [vars]);
  const shown = vars.filter(
    (v) => (group === null || groupOf(v.name) === group || groupOf(v.name).startsWith(`${group}/`)) && v.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  // Ungrouped variables first, then each group in order, like Figma's table.
  const byGroup = [...new Set(shown.map((v) => groupOf(v.name)))]
    .sort((a, b) => (a === '' ? -1 : b === '' ? 1 : 0))
    .map((g) => ({ g, vars: shown.filter((v) => groupOf(v.name) === g) }));

  const setVar = (id: string, patch: Partial<ColourVariable>, key?: string) =>
    onChange({ ...model, vars: model.vars.map((v) => (v.id === id ? { ...v, ...patch } : v)) }, key ?? null);
  const setValue = (v: ColourVariable, mode: string, value: ColourVariable['values'][string], key?: string) =>
    setVar(v.id, { values: { ...v.values, [mode]: value } }, key);
  const newVariable = (type: VarType) => {
    const blank = type === 'number' ? 0 : '#000000';
    const base = type === 'number' ? 'Number' : 'Color';
    if (!col) {
      const made = addCollection(model);
      const added = addVariable(made.model, blank, { collection: made.id, name: group ? `${group}/${base}` : undefined });
      onChange(added.model);
      setColId(made.id);
      setRenaming(added.id);
      return;
    }
    const added = addVariable(model, blank, { collection: col.id, name: group ? `${group}/${base}` : undefined });
    onChange(added.model);
    setPicked([added.id]);
    setRenaming(added.id);
  };
  const rowMenu = (v: ColourVariable, x: number, y: number) => {
    const ids = picked.includes(v.id) ? picked : [v.id];
    setPicked(ids);
    setMenu({
      x,
      y,
      items: [
        ...(ids.length === 1 && onSelectUses
          ? [
              {
                label: `Select matching layers${uses?.get(v.id) ? ` (${uses.get(v.id)})` : ''}`,
                disabled: !uses?.get(v.id),
                onSelect: () => onSelectUses(v.id),
              },
              { kind: 'separator' as const },
            ]
          : []),
        ...(ids.length === 1
          ? [
              { label: 'Edit variable', onSelect: () => setEditing({ v: v.id, top: y, left: x }) },
              { label: 'Rename', onSelect: () => setRenaming(v.id) },
            ]
          : []),
        {
          label: ids.length > 1 ? `Duplicate ${ids.length} variables` : 'Duplicate variable',
          onSelect: () => {
            let m = model;
            for (const id of ids) m = duplicateVariable(m, id).model;
            onChange(m);
          },
        },
        {
          label: ids.length > 1 ? 'New group with selection' : 'New group with variable',
          onSelect: () => {
            const base = group ? `${group}/Group` : 'Group';
            const taken = new Set(groups.map((g) => g.g));
            let name = base;
            for (let k = 2; taken.has(name); k++) name = `${base} ${k}`;
            onChange({ ...model, vars: model.vars.map((x) => (ids.includes(x.id) ? { ...x, name: `${name}/${leafOf(x.name)}` } : x)) });
            setGroup(name);
          },
        },
        { kind: 'separator' },
        {
          label: ids.length > 1 ? `Delete ${ids.length} variables` : 'Delete variable',
          onSelect: () => {
            onChange(removeVariables(model, ids));
            setPicked([]);
          },
        },
      ],
    });
  };
  const modeMenu = (mode: string, x: number, y: number) => {
    if (!col) return;
    setMenu({
      x,
      y,
      items: [
        { label: 'Rename mode', onSelect: () => setRenaming(`mode:${mode}`) },
        {
          label: 'Duplicate mode',
          onSelect: () => {
            const made = addMode(model, col.id);
            const m = made.model;
            onChange({
              collections: m.collections.map((c) =>
                c.id === col.id
                  ? {
                      ...c,
                      modes: c.modes.map((md) => (md.id === made.id ? { ...md, name: `${col.modes.find((x) => x.id === mode)?.name ?? 'Mode'} copy` } : md)),
                    }
                  : c,
              ),
              vars: m.vars.map((v) => (v.collection === col.id ? { ...v, values: { ...v.values, [made.id]: v.values[mode] } } : v)),
            });
          },
        },
        { kind: 'separator' },
        { label: 'Delete mode', disabled: col.modes.length < 2, onSelect: () => onChange(removeMode(model, col.id, mode)) },
      ],
    });
  };
  const colMenu = (id: string, x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        { label: 'Rename', onSelect: () => setRenaming(`col:${id}`) },
        {
          label: 'Duplicate collection',
          onSelect: () => {
            const made = duplicateCollection(model, id);
            onChange(made.model);
            setColId(made.id);
            setGroup(null);
          },
        },
        { kind: 'separator' },
        {
          label: 'Delete collection',
          onSelect: () => {
            onChange(removeCollection(model, id));
            if (colId === id) setColId(model.collections.find((c) => c.id !== id)?.id ?? null);
          },
        },
      ],
    });
  const groupMenu = (g: string, x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        { label: 'Rename group', onSelect: () => setRenaming(`group:${g}`) },
        {
          label: 'Ungroup',
          onSelect: () => {
            const parent = groupOf(g);
            onChange({
              ...model,
              vars: model.vars.map((v) =>
                v.collection === col?.id && (groupOf(v.name) === g || groupOf(v.name).startsWith(`${g}/`))
                  ? { ...v, name: (parent ? `${parent}/` : '') + v.name.slice(g.length + 1) }
                  : v,
              ),
            });
            setGroup(null);
          },
        },
        { kind: 'separator' },
        {
          label: 'Delete group',
          onSelect: () => {
            onChange(
              removeVariables(
                model,
                vars.filter((v) => groupOf(v.name) === g || groupOf(v.name).startsWith(`${g}/`)).map((v) => v.id),
              ),
            );
            setGroup(null);
          },
        },
      ],
    });
  const renameGroup = (from: string, to: string) => {
    const parent = groupOf(from);
    const next = (parent ? `${parent}/` : '') + to.replace(/\//g, ' ').trim();
    onChange({
      ...model,
      vars: model.vars.map((v) =>
        v.collection === col?.id && (groupOf(v.name) === from || groupOf(v.name).startsWith(`${from}/`)) ? { ...v, name: next + v.name.slice(from.length) } : v,
      ),
    });
    if (group === from) setGroup(next);
  };

  /** Drops the dragged rows before or after a row (into its group), or a group before another. */
  const dropRows = (target: ColourVariable, after: boolean) => {
    if (!drag || !('ids' in drag) || drag.ids.includes(target.id)) return;
    let before: string | null = target.id;
    if (after) {
      const order = vars.filter((v) => !drag.ids.includes(v.id));
      before = order[order.findIndex((v) => v.id === target.id) + 1]?.id ?? null;
    }
    onChange(moveVariables(model, drag.ids, before, groupOf(target.name)));
  };
  const dropOnGroup = (g: string) => {
    if (!drag || !col) return;
    if ('ids' in drag) onChange(moveVariables(model, drag.ids, null, g));
    else if (drag.group !== g && !g.startsWith(`${drag.group}/`)) onChange(moveGroup(model, col.id, drag.group, g || null));
  };
  const endDrag = () => {
    setDrag(null);
    setDropAt(null);
  };
  const exportMenu = (x: number, y: number) =>
    setMenu({
      x,
      y,
      items: [
        { label: 'Copy as CSS', disabled: !model.vars.length || !onCopy, onSelect: () => onCopy?.(variablesCss(model), 'CSS variables copied') },
        { label: 'Copy as JSON tokens', disabled: !model.vars.length || !onCopy, onSelect: () => onCopy?.(variablesJson(model), 'Design tokens copied') },
      ],
    });

  const editVar = editing ? model.vars.find((v) => v.id === editing.v) : null;
  return (
    <div className="mvs-vars-scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="mvs-vars" role="dialog" aria-label="Variables">
        <aside className="mvs-vars-side">
          <div className="mvs-vars-side-head">
            <span>Collections</span>
            <IconBtn
              label="Create collection"
              d={PLUS}
              onClick={() => {
                const made = addCollection(model);
                onChange(made.model);
                setColId(made.id);
                setGroup(null);
                setRenaming(`col:${made.id}`);
              }}
            />
          </div>
          {model.collections.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`mvs-vars-item${c.id === col?.id ? ' is-on' : ''}`}
              onClick={() => {
                setColId(c.id);
                setGroup(null);
                setPicked([]);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                colMenu(c.id, e.clientX, e.clientY);
              }}
            >
              <NameCell
                value={c.name}
                editing={renaming === `col:${c.id}`}
                onStart={() => setRenaming(`col:${c.id}`)}
                onDone={(v) => {
                  setRenaming(null);
                  if (v) onChange({ ...model, collections: model.collections.map((x) => (x.id === c.id ? { ...x, name: v } : x)) });
                }}
              />
              <em>{model.vars.filter((v) => v.collection === c.id).length}</em>
            </button>
          ))}
          {col && (
            <>
              <div className="mvs-vars-side-head">
                <span>Groups</span>
              </div>
              <button
                type="button"
                className={`mvs-vars-item${group === null ? ' is-on' : ''}${dropAt && 'group' in dropAt && dropAt.group === '' ? ' is-drop' : ''}`}
                onClick={() => setGroup(null)}
                onDragOver={(e) => {
                  if (!drag || !('ids' in drag)) return;
                  e.preventDefault();
                  setDropAt({ group: '' });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  dropOnGroup('');
                  endDrag();
                }}
              >
                <span className="mvs-var-name-text">All</span>
                <em>{vars.length}</em>
              </button>
              {groups.map(({ g }) => (
                <button
                  key={g}
                  type="button"
                  className={`mvs-vars-item${group === g ? ' is-on' : ''}${dropAt && 'group' in dropAt && dropAt.group === g ? ' is-drop' : ''}`}
                  style={{ paddingLeft: 10 + (g.split('/').length - 1) * 12 }}
                  onClick={() => setGroup(g)}
                  draggable={renaming !== `group:${g}`}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', g);
                    setDrag({ group: g });
                  }}
                  onDragEnd={endDrag}
                  onDragOver={(e) => {
                    if (!drag) return;
                    e.preventDefault();
                    setDropAt({ group: g });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    dropOnGroup(g);
                    endDrag();
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    groupMenu(g, e.clientX, e.clientY);
                  }}
                >
                  <NameCell
                    value={leafOf(g)}
                    editing={renaming === `group:${g}`}
                    onStart={() => setRenaming(`group:${g}`)}
                    onDone={(v) => {
                      setRenaming(null);
                      if (v && v !== leafOf(g)) renameGroup(g, v);
                    }}
                  />
                  <em>{vars.filter((v) => groupOf(v.name) === g || groupOf(v.name).startsWith(`${g}/`)).length}</em>
                </button>
              ))}
            </>
          )}
        </aside>
        <section className="mvs-vars-main">
          <header className="mvs-vars-head">
            <span className="mvs-vars-title">{col ? col.name : 'Variables'}</span>
            <label className="mvs-search mvs-var-search">
              <Glyph d={SEARCH} size={14} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search variables" spellCheck={false} />
            </label>
            <IconBtn
              label="Export variables"
              d={EXPORT}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                exportMenu(r.left, r.bottom + 4);
              }}
            />
            <IconBtn label="Close" d={CLOSE} onClick={onClose} />
          </header>
          {col ? (
            <div className="mvs-vars-table" role="grid" aria-label={`${col.name} variables`}>
              <div
                className="mvs-vars-row is-head"
                style={{ gridTemplateColumns: `minmax(180px, 1.2fr) repeat(${col.modes.length}, minmax(200px, 1fr)) 40px` }}
              >
                <span>Name</span>
                {col.modes.map((md) => (
                  <span
                    key={md.id}
                    className="mvs-vars-mode"
                    onContextMenu={(e) => {
                      e.preventDefault();
                      modeMenu(md.id, e.clientX, e.clientY);
                    }}
                  >
                    {col.modes.length > 1 || renaming === `mode:${md.id}` ? (
                      <NameCell
                        value={md.name}
                        editing={renaming === `mode:${md.id}`}
                        onStart={() => setRenaming(`mode:${md.id}`)}
                        onDone={(v) => {
                          setRenaming(null);
                          if (v)
                            onChange({
                              ...model,
                              collections: model.collections.map((c) =>
                                c.id === col.id ? { ...c, modes: c.modes.map((x) => (x.id === md.id ? { ...x, name: v } : x)) } : c,
                              ),
                            });
                        }}
                      />
                    ) : (
                      <span className="mvs-var-name-text" onDoubleClick={() => setRenaming(`mode:${md.id}`)}>
                        Value
                      </span>
                    )}
                  </span>
                ))}
                <span>
                  <IconBtn label="Add mode" d={PLUS} onClick={() => onChange(addMode(model, col.id).model)} />
                </span>
              </div>
              {byGroup.map(({ g, vars: rows }) => (
                <div key={g || '-'}>
                  {g && group !== g && <div className="mvs-vars-group">{(group ? g.slice(group.length + 1) : g).split('/').join(' / ')}</div>}
                  {rows.map((v) => (
                    <div
                      key={v.id}
                      className={`mvs-vars-row${picked.includes(v.id) ? ' is-on' : ''}${dropAt && 'id' in dropAt && dropAt.id === v.id ? (dropAt.after ? ' is-drop-after' : ' is-drop-before') : ''}`}
                      draggable={renaming !== v.id}
                      onDragStart={(e) => {
                        if ((e.target as HTMLElement).closest('input')) return e.preventDefault();
                        const ids = picked.includes(v.id) ? picked : [v.id];
                        if (!picked.includes(v.id)) setPicked(ids);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', v.name);
                        setDrag({ ids });
                      }}
                      onDragEnd={endDrag}
                      onDragOver={(e) => {
                        if (!drag || !('ids' in drag)) return;
                        e.preventDefault();
                        const r = e.currentTarget.getBoundingClientRect();
                        setDropAt({ id: v.id, after: e.clientY > r.top + r.height / 2 });
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dropAt && 'id' in dropAt) dropRows(v, dropAt.after);
                        endDrag();
                      }}
                      style={{ gridTemplateColumns: `minmax(180px, 1.2fr) repeat(${col.modes.length}, minmax(200px, 1fr)) 40px` }}
                      onClick={(e) => {
                        if (e.shiftKey && picked.length) {
                          const order = shown.map((x) => x.id);
                          const a = order.indexOf(picked[picked.length - 1]);
                          const b = order.indexOf(v.id);
                          setPicked(order.slice(Math.min(a, b), Math.max(a, b) + 1));
                        } else if (e.metaKey || e.ctrlKey) setPicked((p) => (p.includes(v.id) ? p.filter((x) => x !== v.id) : [...p, v.id]));
                        else setPicked([v.id]);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        rowMenu(v, e.clientX, e.clientY);
                      }}
                    >
                      <span className="mvs-vars-name">
                        {typeOf(v) === 'number' ? <Glyph d={HASH} size={14} /> : <Glyph d={PALETTE} size={14} />}
                        <NameCell
                          value={leafOf(v.name)}
                          editing={renaming === v.id}
                          onStart={() => setRenaming(v.id)}
                          onDone={(name) => {
                            setRenaming(null);
                            if (!name) return;
                            // A "/" in the new name makes (or moves into) a group, like Figma.
                            const full = (groupOf(v.name) ? `${groupOf(v.name)}/` : '') + name;
                            if (full !== v.name) setVar(v.id, { name: full });
                          }}
                        />
                        {v.hidden && <em className="mvs-vars-flag">Hidden</em>}
                      </span>
                      {col.modes.map((md) => {
                        const val = v.values[md.id] ?? blankValue(v);
                        const target = 'alias' in val ? model.vars.find((x) => x.id === val.alias) : null;
                        return (
                          <span key={md.id} className="mvs-vars-cell" onClick={(e) => e.stopPropagation()}>
                            {'alias' in val ? (
                              <button
                                type="button"
                                className="mvs-var-value-pill is-alias"
                                onClick={(e) => {
                                  const r = e.currentTarget.getBoundingClientRect();
                                  setValuePop({ v: v.id, mode: md.id, top: r.bottom + 6, left: r.left });
                                }}
                              >
                                {typeOf(v) === 'number' ? <NumChip /> : <VarChip colour={resolveVariable(model, v.id, { [col.id]: md.id })} />}
                                <span>{target ? leafOf(target.name) : 'Missing'}</span>
                              </button>
                            ) : 'number' in val ? (
                              <>
                                <button
                                  type="button"
                                  className="mvs-var-chip-btn"
                                  aria-label="Edit value"
                                  onClick={(e) => {
                                    const r = e.currentTarget.getBoundingClientRect();
                                    setValuePop({ v: v.id, mode: md.id, top: r.bottom + 6, left: r.left });
                                  }}
                                >
                                  <NumChip />
                                </button>
                                <NumInput value={val.number} onChange={(n) => setValue(v, md.id, { number: n })} />
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="mvs-var-chip-btn"
                                  aria-label="Edit value"
                                  onClick={(e) => {
                                    const r = e.currentTarget.getBoundingClientRect();
                                    setValuePop({ v: v.id, mode: md.id, top: r.bottom + 6, left: r.left });
                                  }}
                                >
                                  <VarChip colour={val.color} />
                                </button>
                                <HexAlpha
                                  hex={splitColour(val.color).hex}
                                  alpha={splitColour(val.color).alpha}
                                  onChange={(h, a) => setValue(v, md.id, { color: joinColour(h, a) }, `var:${v.id}:${md.id}`)}
                                />
                              </>
                            )}
                          </span>
                        );
                      })}
                      <span />
                    </div>
                  ))}
                </div>
              ))}
              {!shown.length && <p className="mvs-side-hint mvs-vars-empty">{vars.length ? 'No variables match.' : 'No variables in this collection yet.'}</p>}
            </div>
          ) : (
            <div className="mvs-vars-empty">
              <p className="mvs-side-hint">Variables keep your brand colours in one place, with a value per mode (like Light and Dark).</p>
            </div>
          )}
          <footer className="mvs-vars-foot">
            <button
              type="button"
              className="mvs-vars-create"
              aria-haspopup="menu"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMenu({
                  x: r.left,
                  y: r.top - 8 - 2 * 32,
                  items: [
                    { label: 'Color', icon: <VarChip colour="#9b8cff" size={14} />, onSelect: () => newVariable('color') },
                    { label: 'Number', icon: <NumChip size={14} />, onSelect: () => newVariable('number') },
                  ],
                });
              }}
            >
              <Glyph d={PLUS} size={14} />
              Create variable
            </button>
          </footer>
        </section>
      </div>
      <ContextMenu at={menu} items={menu?.items ?? []} onClose={() => setMenu(null)} />
      {valuePop &&
        (() => {
          const v = model.vars.find((x) => x.id === valuePop.v);
          if (!v) return null;
          return (
            <ValuePop
              model={model}
              value={v.values[valuePop.mode] ?? blankValue(v)}
              self={v.id}
              type={typeOf(v)}
              onNumber={(n) => setValue(v, valuePop.mode, { number: n })}
              at={{ top: Math.min(valuePop.top, window.innerHeight - 420), left: Math.min(valuePop.left, window.innerWidth - 300) }}
              onColour={(c) => setValue(v, valuePop.mode, { color: c }, `var:${v.id}:${valuePop.mode}`)}
              onAlias={(id) => {
                setValue(v, valuePop.mode, { alias: id });
                setValuePop(null);
              }}
              onClose={() => setValuePop(null)}
            />
          );
        })()}
      {editVar && editing && <EditVarPop v={editVar} at={editing} onChange={(patch) => setVar(editVar.id, patch)} onClose={() => setEditing(null)} />}
    </div>
  );
}

const SCOPE_LABELS: Record<VarScope, string> = {
  fill: 'Shape fill',
  text: 'Text fill',
  stroke: 'Stroke',
  effect: 'Effects',
  radius: 'Corner radius',
  width: 'Stroke width',
  opacity: 'Layer opacity',
};

/** Edit variable, like Figma's: name, description, where it can be used, and hiding it from the picker. */
function EditVarPop({
  v,
  at,
  onChange,
  onClose,
}: {
  v: ColourVariable;
  at: { top: number; left: number };
  onChange: (p: Partial<ColourVariable>) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useDismiss(ref, onClose);
  const SCOPES = (typeOf(v) === 'number' ? NUMBER_SCOPES : COLOUR_SCOPES).map((id) => ({ id, label: SCOPE_LABELS[id] }));
  const scopes = v.scopes?.length ? v.scopes : SCOPES.map((s) => s.id);
  const all = scopes.length === SCOPES.length;
  return (
    <div
      ref={ref}
      className="mvs-fx-pop mvs-var-pop mvs-var-edit"
      role="dialog"
      aria-label="Edit variable"
      style={{ top: Math.min(at.top, window.innerHeight - 380), left: Math.min(at.left, window.innerWidth - 300) }}
    >
      <div className="mvs-fx-pop-head">
        <span className="mvs-paint-pop-title">Edit variable</span>
        <IconBtn label="Close" d={CLOSE} onClick={onClose} />
      </div>
      <div className="mvs-fx-pop-body">
        <div className="mvs-row">
          <span className="mvs-row-label">Name</span>
          <input
            className="mvs-field mvs-field--wide"
            defaultValue={v.name}
            spellCheck={false}
            aria-label="Name"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== v.name && onChange({ name: e.target.value.trim() })}
          />
        </div>
        <textarea
          className="mvs-field mvs-var-desc"
          defaultValue={v.description ?? ''}
          placeholder="Description"
          aria-label="Description"
          onBlur={(e) => e.target.value !== (v.description ?? '') && onChange({ description: e.target.value || undefined })}
        />
        <div className="mvs-var-scopes">
          <span className="mvs-row-label">Scoping</span>
          <label className="mvs-check">
            <input type="checkbox" checked={all} onChange={() => onChange({ scopes: all ? [SCOPES[0].id] : undefined })} />
            <span>All supported properties</span>
          </label>
          {SCOPES.map((s) => (
            <label key={s.id} className="mvs-check is-sub">
              <input
                type="checkbox"
                checked={scopes.includes(s.id)}
                onChange={() => {
                  const next = scopes.includes(s.id) ? scopes.filter((x) => x !== s.id) : [...scopes, s.id];
                  onChange({ scopes: next.length === SCOPES.length || !next.length ? undefined : next });
                }}
              />
              <span>{s.label}</span>
            </label>
          ))}
        </div>
        <div className="mvs-row mvs-var-code">
          <span className="mvs-row-label">Code syntax</span>
          <input
            className="mvs-field mvs-field--wide"
            defaultValue={v.code ?? ''}
            placeholder={cssName(v)}
            spellCheck={false}
            aria-label="Code syntax (Web)"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => e.target.value.trim() !== (v.code ?? '') && onChange({ code: e.target.value.trim() || undefined })}
          />
        </div>
        <label className="mvs-check">
          <input type="checkbox" checked={!!v.hidden} onChange={() => onChange({ hidden: !v.hidden || undefined })} />
          <span>Hide from publishing</span>
        </label>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- panel sections */

export type VarTools = {
  model: Variables;
  fillVar: string | null;
  strokeVar: string | null;
  /** The open artboard's mode per collection. */
  modes: Record<string, string>;
  /** The picked shapes are text (text fill scope). */
  text?: boolean;
  onBind: (id: string, paint: Paint, ids?: number[]) => void;
  onDetach: (paint: Paint, ids?: number[]) => void;
  /** Binds (or with null detaches) any property: rx, stroke-width, opacity, fill, stroke. */
  onBindProp: (prop: string, id: string | null, ids?: number[]) => void;
  /** Selection colours: one colour's shapes and paints, bound (or detached) together. */
  onBindTargets: (targets: { id: number; prop: Paint }[], id: string | null) => void;
  /** The picked effects' colour links (effect index → variable) and binding one. */
  effectVars: Record<number, string>;
  onBindEffect: (index: number, id: string | null) => void;
  onCreate: (paint: Paint, collection: string | undefined, name: string, colour: string, ids?: number[]) => void;
  onCreateStyle?: (paint: Paint, name: string, colour: string) => void;
  onOpen: () => void;
  /** A picked group or instance: its own modes (Figma lets frames, groups and instances pick a mode). */
  nodeModes: { id: number; modes: Record<string, string> } | null;
  onSetMode: (collection: string, mode: string | null, nodeId?: number) => void;
};

type SectionLike = (p: { title: string; action?: ReactNode; children?: ReactNode }) => ReactNode;
type RowLike = (p: { label: string; children: ReactNode }) => ReactNode;

/** A mode dropdown per collection with more than one mode: Auto follows what's above (the artboard, a group). */
function ModeRows({ tools, modes, nodeId, Row }: { tools: VarTools; modes: Record<string, string>; nodeId?: number; Row: RowLike }) {
  const multi = tools.model.collections.filter((c) => c.modes.length > 1);
  return (
    <>
      {multi.map((c) => {
        const cur = modes[c.id];
        const name = c.modes.find((m) => m.id === cur)?.name;
        const auto = nodeId === undefined ? `Auto (${c.modes[0].name})` : 'Auto (from parent)';
        return (
          <Row key={c.id} label={c.name}>
            <Pick
              wide
              label={`${c.name} mode`}
              value={name ?? auto}
              items={[
                { label: auto, checked: !name, onSelect: () => tools.onSetMode(c.id, null, nodeId) },
                { kind: 'separator' },
                ...c.modes.map((m) => ({ label: m.name, checked: m.id === cur, onSelect: () => tools.onSetMode(c.id, m.id, nodeId) })),
              ]}
            />
          </Row>
        );
      })}
    </>
  );
}

/** With nothing picked: the file's variables (open the table) and this artboard's modes, like Figma's right panel. */
export function VariablesSection({ tools, Section, Row }: { tools: VarTools; Section: SectionLike; Row: RowLike }) {
  const multi = tools.model.collections.some((c) => c.modes.length > 1);
  return (
    <>
      <Section title="Local variables" action={<IconBtn label="Open variables" d={VAR_ICON} onClick={tools.onOpen} />}>
        <button type="button" className="mvs-side-btn mvs-side-btn--wide" onClick={tools.onOpen}>
          {tools.model.vars.length ? `Open variables (${tools.model.vars.length})` : 'Open variables'}
        </button>
      </Section>
      {multi && (
        <Section title="Variable modes">
          <ModeRows tools={tools} modes={tools.modes} Row={Row} />
        </Section>
      )}
    </>
  );
}

/** A picked group or instance: its own variable modes, like Figma's layer mode (Auto follows the artboard). */
export function LayerModesSection({ tools, Section, Row }: { tools: VarTools; Section: SectionLike; Row: RowLike }) {
  if (!tools.nodeModes || !tools.model.collections.some((c) => c.modes.length > 1)) return null;
  return (
    <Section title="Variable modes">
      <ModeRows tools={tools} modes={tools.nodeModes.modes} nodeId={tools.nodeModes.id} Row={Row} />
    </Section>
  );
}

/** The variable button and its Libraries popover, for any field: picks a variable of the right type and scope. */
export function VarPickButton({
  tools,
  scope,
  current,
  onPick,
  label,
}: {
  tools: VarTools;
  scope: Paint | VarScope;
  current: string | null;
  onPick: (id: string) => void;
  label: string;
}) {
  const [at, setAt] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  useDismiss(ref, () => setAt(null), !!at);
  return (
    <>
      <IconBtn
        label={label}
        d={VAR_ICON}
        on={!!at}
        onClick={(e) => {
          if (at) return setAt(null);
          const r = e.currentTarget.getBoundingClientRect();
          const box = (e.currentTarget.closest('aside, .mvs-fx-pop') ?? e.currentTarget).getBoundingClientRect();
          const top = Math.max(8, Math.min(r.top - 8, window.innerHeight - 380));
          setAt(box.left > window.innerWidth / 2 ? { top, right: window.innerWidth - box.left + 8 } : { top, left: box.right + 8 });
        }}
      />
      {at &&
        createPortal(
          <div ref={ref} className="mvs-app-portal">
            <div className="mvs-fx-pop mvs-var-pop" role="dialog" aria-label="Variables" style={at}>
              <div className="mvs-fx-pop-head">
                <span className="mvs-paint-pop-title">Libraries</span>
                <IconBtn label="Close" d={CLOSE} onClick={() => setAt(null)} />
              </div>
              <div className="mvs-fx-pop-body">
                <VarLibrary
                  model={tools.model}
                  paint={scope === 'fill' && tools.text ? 'text' : scope}
                  modes={tools.modes}
                  current={current}
                  onPick={(id) => {
                    onPick(id);
                    setAt(null);
                  }}
                  onEdit={() => {
                    setAt(null);
                    tools.onOpen();
                  }}
                />
              </div>
            </div>
          </div>,
          document.querySelector('.mvs-app') ?? document.body,
        )}
    </>
  );
}

/** Figma's "Apply variable" button beside a Fill or Stroke. */
export function ApplyVarButton({ tools, paint }: { tools: VarTools; paint: Paint; modes?: Record<string, string> }) {
  return (
    <VarPickButton
      tools={tools}
      scope={paint}
      label={`Apply variable to ${paint}`}
      current={paint === 'fill' ? tools.fillVar : tools.strokeVar}
      onPick={(id) => tools.onBind(id, paint)}
    />
  );
}

/**
 * A field that can follow a variable, like Figma's: unbound, the field plus a variable button; bound, a pill with
 * the variable's chip and name, and Detach (the value stays).
 */
export function VarSlot({
  tools,
  scope,
  bound,
  onBind,
  onDetach,
  label,
  children,
}: {
  tools: VarTools;
  scope: Paint | VarScope;
  bound: string | null;
  onBind: (id: string) => void;
  onDetach: () => void;
  label: string;
  children: ReactNode;
}) {
  const v = bound ? tools.model.vars.find((x) => x.id === bound) : undefined;
  if (v)
    return (
      <span className="mvs-var-slot is-bound">
        <span className="mvs-var-value-pill is-bound">
          {typeOf(v) === 'number' ? <NumChip /> : <VarChip colour={resolveVariable(tools.model, v.id, tools.modes)} />}
          <span className="mvs-var-slot-name">{leafOf(v.name)}</span>
          {typeOf(v) === 'number' && <em>{fmtNum(resolveNumber(tools.model, v.id, tools.modes))}</em>}
        </span>
        <IconBtn label="Detach variable" d={DETACH} onClick={onDetach} />
      </span>
    );
  return (
    <span className="mvs-var-slot">
      {children}
      <VarPickButton tools={tools} scope={scope} current={null} onPick={onBind} label={label} />
    </span>
  );
}
