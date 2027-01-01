'use client';

import { localOnly, localVariables } from '@/lib/studio/libraries';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ColourSwatch } from './ColourPicker';
import { besidePanel, useDismiss } from './popover';
import { ContextMenu, type MenuItem } from './MenuBar';
import { SLIDERS } from './TypeSettings';
import { StyleCard, styleSwatch, type Editing, type StyleTools } from './StylesUI';
import type { ColourStyle } from '@/lib/studio/styles';
import {
  addCollection,
  addMode,
  addVariable,
  BLANK,
  blankValue,
  cssName,
  duplicateCollection,
  duplicateVariable,
  moveGroup,
  moveVariables,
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
  resolveValue,
  resolveVariable,
  SCOPES_OF,
  splitColour,
  typeOf,
  VAR_TYPES,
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

/** Each type's mark, like Figma's: a palette, a boxed # and T, a switch. */
export function TypeMark({ type, size = 16 }: { type: VarType; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mvs-var-mark"
      aria-hidden="true"
    >
      {type === 'color' ? (
        <path d={PALETTE} />
      ) : type === 'boolean' ? (
        <>
          <rect x="3" y="6.5" width="18" height="11" rx="5.5" />
          <circle cx="8.5" cy="12" r="2.6" />
        </>
      ) : (
        <>
          <rect x="4" y="4" width="16" height="16" rx="3.5" />
          <path d={type === 'number' ? 'M10.5 8 9.5 16M14.5 8l-1 8M8 10.5h8.5M7.5 13.5H16' : 'M8.5 10V8.5h7V10M12 8.5v7M10.5 15.5h3'} />
        </>
      )}
    </svg>
  );
}

/** A variable's value as a short text beside its name (a colour shows as its chip instead). */
export function valueText(v: string | number | boolean | null): string {
  return v === null ? '–' : typeof v === 'number' ? fmtNum(v) : typeof v === 'boolean' ? (v ? 'True' : 'False') : v || 'Empty';
}
/** A variable's chip: its colour, or its type's mark. */
const VarMark = ({ model, v, modes, size = 16 }: { model: Variables; v: ColourVariable; modes?: Record<string, string>; size?: number }) =>
  typeOf(v) === 'color' ? <VarChip colour={resolveVariable(model, v.id, modes)} size={size} /> : <TypeMark type={typeOf(v)} size={size} />;

/** Figma's variable mark: a hexagon with a dot. */
export const HEX = 'M12 3.5l7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5zM12 10.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z';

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

/* ------------------------------------------------------------- libraries */

export type LibraryStyles = { list: ColourStyle[]; current: string | null; onPick: (id: string) => void; tools: StyleTools };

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
  styles,
}: {
  model: Variables;
  /** The file's colour styles, listed first (a paint takes a style or a variable). */
  styles?: LibraryStyles;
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
  const [editing, setEditing] = useState<Editing | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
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
  const styled = col === 'all' || col === 'styles' ? (styles?.list.filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase())) ?? []) : [];
  /** A style's folder; a library's sit under its name. */
  const folderOf = (s: ColourStyle) => [s.lib?.name.replace(/\//g, ' '), groupOf(s.name)].filter(Boolean).join('/');
  const colTitle = (c: { name: string; lib?: { name: string } }) => (c.lib ? `${c.lib.name} / ${c.name}` : c.name);
  const folders = [...new Set(styled.map(folderOf))].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : 0));
  const colours = !!styles;
  const colName = col === 'styles' ? 'Colour styles' : col === 'all' ? 'All libraries' : (model.collections.find((c) => c.id === col)?.name ?? 'All libraries');
  return (
    <div className="mvs-var-lib">
      <ContextMenu at={menu} items={menu?.items ?? []} onClose={() => setMenu(null)} />
      {editing && styles && <StyleCard key={editing.style.id} editing={editing} tools={styles.tools} onClose={() => setEditing(null)} />}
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
            ...(styles?.list.length ? [{ label: 'Colour styles', checked: col === 'styles', onSelect: () => setCol('styles') }] : []),
            ...(model.collections.length ? [{ kind: 'separator' as const }] : []),
            ...model.collections.map((c) => ({ label: colTitle(c), checked: col === c.id, onSelect: () => setCol(c.id) })),
          ]}
        />
        <IconBtn label={grid ? 'Show as list' : 'Show as grid'} d={grid ? LIST : GRID} onClick={() => setGrid((g) => !g)} />
      </div>
      <div className="mvs-var-lib-list">
        {!sections.length && !styled.length && (
          <p className="mvs-styles-none">{q ? 'Nothing matches.' : colours ? 'No colours available' : 'No variables available'}</p>
        )}
        {styled.length > 0 && <div className="mvs-var-lib-head">Colour styles</div>}
        {folders.map((g) => (
          <div key={`s:${g}`}>
            {g && <div className="mvs-var-lib-group">{g.split('/').join(' / ')}</div>}
            <div className={grid ? 'mvs-var-lib-grid' : ''}>
              {styled
                .filter((s) => folderOf(s) === g)
                .map((s) => (
                  <div key={s.id} className={`mvs-var-lib-style${editing?.style.id === s.id ? ' is-editing' : ''}`}>
                    <button
                      type="button"
                      className={`mvs-var-lib-item${s.id === styles!.current ? ' is-on' : ''}`}
                      title={grid ? leafOf(s.name) : s.description || undefined}
                      aria-label={s.name}
                      disabled={paint === 'stroke' && !!s.picture}
                      onClick={() => styles!.onPick(s.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        const at = besidePanel(e.currentTarget, 420);
                        setMenu({
                          x: e.clientX,
                          y: e.clientY,
                          items: [
                            ...(s.lib ? [] : [{ label: 'Edit style', onSelect: () => setEditing({ kind: 'colour' as const, style: s, isNew: false, at }) }]),
                            { label: 'Select layers with this style', onSelect: () => styles!.tools.onSelectUses('colour', s.id) },
                            ...(s.lib
                              ? []
                              : [{ kind: 'separator' as const }, { label: 'Delete style', onSelect: () => styles!.tools.onRemove('colour', [s.id]) }]),
                          ],
                        });
                      }}
                    >
                      <i className="mvs-var-lib-dot" style={{ background: styleSwatch(s), width: grid ? 24 : 16, height: grid ? 24 : 16 }} aria-hidden="true" />
                      {!grid && <span>{leafOf(s.name)}</span>}
                    </button>
                    {!grid && !s.lib && (
                      <span className="mvs-style-edit">
                        <IconBtn
                          label={`Edit ${leafOf(s.name)}`}
                          d={SLIDERS}
                          on={editing?.style.id === s.id}
                          onClick={(e) =>
                            setEditing(editing?.style.id === s.id ? null : { kind: 'colour', style: s, isNew: false, at: besidePanel(e.currentTarget, 420) })
                          }
                        />
                      </span>
                    )}
                  </div>
                ))}
            </div>
          </div>
        ))}
        {sections.map(({ c, groups }) => (
          <div key={c.id}>
            {(model.collections.length > 1 || styled.length > 0) && col === 'all' && <div className="mvs-var-lib-head">{colTitle(c)}</div>}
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
                      <VarMark model={model} v={v} modes={modes} size={grid ? 24 : 16} />
                      {!grid && <span>{leafOf(v.name)}</span>}
                      {!grid && typeOf(v) !== 'color' && <em className="mvs-var-lib-num">{valueText(resolveValue(model, v.id, modes))}</em>}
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
  styleForm,
  onClose,
}: {
  model: Variables;
  colour: string;
  at: { top: number; left?: number; right?: number };
  onVariable: (collection: string | undefined, name: string) => void;
  /** The Style tab's form (Figma's Create new colour style). */
  styleForm?: ReactNode;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'style' | 'variable'>(styleForm ? 'style' : 'variable');
  // (A library's collections take nothing new here.)
  const own = localOnly(model.collections);
  const [col, setCol] = useState<string | undefined>(own[0]?.id);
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
    onVariable(col, name.trim() || nextName);
    onClose();
  };
  return (
    <div ref={ref} className="mvs-fx-pop mvs-var-pop mvs-var-create" role="dialog" aria-label="Create" style={at}>
      <div className="mvs-fx-pop-head">
        <div className="mvs-seg" role="tablist" aria-label="Create">
          {!!styleForm && (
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
      <div className="mvs-fx-pop-body" hidden={tab !== 'style'}>
        {tab === 'style' && styleForm}
      </div>
      <div className="mvs-fx-pop-body" hidden={tab === 'style'}>
        {tab === 'variable' && (
          <div className="mvs-row">
            <span className="mvs-row-label">Collection</span>
            <Pick
              wide
              label="Collection"
              value={model.collections.find((c) => c.id === col)?.name ?? 'Variable collection'}
              items={
                own.length
                  ? own.map((c) => ({ label: c.name, checked: c.id === col, onSelect: () => setCol(c.id) }))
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
            Create variable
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
  alias,
  at,
  type,
  onValue,
  onAlias,
  onClose,
}: {
  model: Variables;
  value: VarValue;
  self: string;
  /** Opens on Libraries, to point it at another variable. */
  alias?: boolean;
  at: { top: number; left: number };
  type: VarType;
  onValue: (v: string | number | boolean) => void;
  onAlias: (id: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'custom' | 'libraries'>('alias' in value || alias ? 'libraries' : 'custom');
  const ref = useRef<HTMLDivElement | null>(null);
  useDismiss(ref, onClose);
  const colour = 'alias' in value ? (resolveVariable(model, value.alias) ?? '#000000') : 'color' in value ? value.color : '#000000';
  const plain = 'alias' in value ? resolveValue(model, value.alias) : 'number' in value ? value.number : 'string' in value ? value.string : 'boolean' in value ? value.boolean : 0; // prettier-ignore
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
              <NumInput value={typeof plain === 'number' ? plain : 0} onChange={onValue} />
            </div>
          ) : type === 'string' ? (
            <div className="mvs-var-hexalpha is-big is-num">
              <TextInput value={typeof plain === 'string' ? plain : ''} onChange={onValue} />
            </div>
          ) : type === 'boolean' ? (
            <div className="mvs-var-hexalpha is-big is-num">
              <BoolInput value={plain === true} onChange={onValue} />
            </div>
          ) : (
            <HexAlpha hex={hex} alpha={alpha} onChange={(h, a) => onValue(joinColour(h, a))} big />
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

/** A string value, typed (Enter keeps it, Shift-Enter starts a new line, Esc goes back). */
export function TextInput({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  return (
    <textarea
      key={value}
      rows={Math.min(4, value.split('\n').length)}
      className="mvs-field mvs-var-text"
      defaultValue={value}
      placeholder="Empty"
      aria-label="Text"
      spellCheck={false}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.currentTarget.value = value;
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => e.target.value !== value && onChange(e.target.value)}
    />
  );
}

/** A boolean value: a switch that says True or False. */
export function BoolInput({ value, onChange }: { value: boolean; onChange: (b: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={value} className={`mvs-var-bool${value ? ' is-on' : ''}`} onClick={() => onChange(!value)}>
      <i aria-hidden="true" />
      <span>{value ? 'True' : 'False'}</span>
    </button>
  );
}

/** Hex and opacity fields with a colour picker, like Figma's value row. */
export function HexAlpha({ hex, alpha, onChange, big }: { hex: string; alpha: number; onChange: (hex: string, alpha: number) => void; big?: boolean }) {
  return (
    <div className={`mvs-var-hexalpha${big ? ' is-big' : ''}`}>
      <ColourSwatch value={hex} alpha={alpha} label="Pick colour" onChange={(n) => onChange(n.hex ?? hex, n.alpha ?? alpha)} />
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
  // (A library's collections can be pointed at, but they change in the library.)
  const own = useMemo(() => localOnly(model.collections), [model]);
  const [colId, setColId] = useState<string | null>(own[0]?.id ?? null);
  const col = own.find((c) => c.id === colId) ?? own[0] ?? null;
  const [group, setGroup] = useState<string | null>(null);
  const [q, setQ] = useState('');
  // The types shown (none picked shows all), like Figma's filter beside the search.
  const [only, setOnly] = useState<VarType[]>([]);
  // It fills the Studio, like Figma's; it can shrink to a window over the canvas.
  const [full, setFull] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [valuePop, setValuePop] = useState<{ v: string; mode: string; top: number; left: number; alias?: boolean } | null>(null);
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
    (v) =>
      (group === null || groupOf(v.name) === group || groupOf(v.name).startsWith(`${group}/`)) &&
      v.name.toLowerCase().includes(q.trim().toLowerCase()) &&
      (!only.length || only.includes(typeOf(v))),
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
    const blank = BLANK[type];
    const base = VAR_TYPES.find((x) => x.type === type)!.label;
    if (!col) {
      const made = addCollection(model);
      const added = addVariable(made.model, blank, { type, collection: made.id, name: group ? `${group}/${base}` : undefined });
      onChange(added.model);
      setColId(made.id);
      setRenaming(added.id);
      return;
    }
    const added = addVariable(model, blank, { type, collection: col.id, name: group ? `${group}/${base}` : undefined });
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
        ...(col.modes[0].id === mode
          ? []
          : [
              {
                label: 'Set as default mode',
                onSelect: () =>
                  onChange({
                    ...model,
                    collections: model.collections.map((c) =>
                      c.id === col.id ? { ...c, modes: [...c.modes.filter((md) => md.id === mode), ...c.modes.filter((md) => md.id !== mode)] } : c,
                    ),
                  }),
              },
            ]),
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
            if (colId === id) setColId(own.find((c) => c.id !== id)?.id ?? null);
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
    <div className={`mvs-vars-scrim${full ? ' is-full' : ''}`} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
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
          {own.map((c) => (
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
              label="Filter by type"
              d="M4 7h16M7 12h10M10 17h4"
              on={only.length > 0}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMenu({
                  x: r.left,
                  y: r.bottom + 4,
                  items: [
                    { label: 'All types', checked: !only.length, onSelect: () => setOnly([]) },
                    { kind: 'separator' },
                    ...VAR_TYPES.map(({ type, label }) => ({
                      label,
                      icon: <TypeMark type={type} />,
                      checked: only.includes(type),
                      onSelect: () => setOnly(only.includes(type) ? only.filter((x) => x !== type) : [...only, type]),
                    })),
                  ],
                });
              }}
            />
            <IconBtn
              label="Export variables"
              d={EXPORT}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                exportMenu(r.left, r.bottom + 4);
              }}
            />
            <IconBtn
              label={full ? 'Shrink to a window' : 'Fill the screen'}
              d={full ? 'M14 10l6-6M14 5v5h5M10 14l-6 6M10 19v-5H5' : 'M14 4h6v6M20 4l-6 6M10 20H4v-6M4 20l6-6'}
              onClick={() => setFull((f) => !f)}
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
                        <TypeMark type={typeOf(v)} />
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
                        const openValue = (e: React.MouseEvent<HTMLElement>, alias = false) => {
                          const r = e.currentTarget.getBoundingClientRect();
                          setValuePop({ v: v.id, mode: md.id, top: r.bottom + 6, left: r.left, alias });
                        };
                        return (
                          <span key={md.id} className="mvs-vars-cell" onClick={(e) => e.stopPropagation()}>
                            {'alias' in val ? (
                              <>
                                <button type="button" className="mvs-var-value-pill is-alias" onClick={(e) => openValue(e)}>
                                  {target ? <VarMark model={model} v={target} modes={{ [col.id]: md.id }} /> : <TypeMark type={typeOf(v)} />}
                                  <span>{target ? leafOf(target.name) : 'Missing'}</span>
                                </button>
                                <span className="mvs-vars-link">
                                  <IconBtn
                                    label="Detach variable"
                                    d={DETACH}
                                    onClick={() => {
                                      const was = resolveValue(model, val.alias, { [col.id]: md.id });
                                      setValue(v, md.id, asValue(typeOf(v), was ?? BLANK[typeOf(v)]));
                                    }}
                                  />
                                </span>
                              </>
                            ) : (
                              <>
                                {'number' in val ? (
                                  <NumInput value={val.number} onChange={(n) => setValue(v, md.id, { number: n })} />
                                ) : 'string' in val ? (
                                  <TextInput value={val.string} onChange={(t) => setValue(v, md.id, { string: t })} />
                                ) : 'boolean' in val ? (
                                  <BoolInput value={val.boolean} onChange={(b) => setValue(v, md.id, { boolean: b })} />
                                ) : (
                                  <>
                                    <button type="button" className="mvs-var-chip-btn" aria-label="Edit value" onClick={(e) => openValue(e)}>
                                      <VarChip colour={val.color} />
                                    </button>
                                    <HexAlpha
                                      hex={splitColour(val.color).hex}
                                      alpha={splitColour(val.color).alpha}
                                      onChange={(h, a) => setValue(v, md.id, { color: joinColour(h, a) }, `var:${v.id}:${md.id}`)}
                                    />
                                  </>
                                )}
                                <span className="mvs-vars-link">
                                  <IconBtn label="Use another variable" d={HEX} onClick={(e) => openValue(e, true)} />
                                </span>
                              </>
                            )}
                          </span>
                        );
                      })}
                      <span className="mvs-vars-link" onClick={(e) => e.stopPropagation()}>
                        <IconBtn
                          label="Edit variable"
                          d={SLIDERS}
                          on={editing?.v === v.id}
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            setEditing({ v: v.id, top: r.bottom + 6, left: r.right - 280 });
                          }}
                        />
                      </span>
                    </div>
                  ))}
                </div>
              ))}
              {!shown.length && <p className="mvs-side-hint mvs-vars-empty">{vars.length ? 'No variables match.' : 'No variables in this collection yet.'}</p>}
            </div>
          ) : (
            <div className="mvs-vars-empty">
              <p className="mvs-side-hint">Variables keep your colours, sizes and words in one place, with a value per mode (like Light and Dark).</p>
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
                  y: r.top - 8,
                  items: VAR_TYPES.map(({ type, label }) => ({ label, icon: <TypeMark type={type} />, onSelect: () => newVariable(type) })),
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
              alias={valuePop.alias}
              onValue={(x) => setValue(v, valuePop.mode, asValue(typeOf(v), x), typeOf(v) === 'color' ? `var:${v.id}:${valuePop.mode}` : undefined)}
              at={{ top: Math.min(valuePop.top, window.innerHeight - 420), left: Math.min(valuePop.left, window.innerWidth - 300) }}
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

/** A typed value kept as its type. */
const asValue = (type: VarType, x: string | number | boolean): VarValue =>
  type === 'number'
    ? { number: Number(x) || 0 }
    : type === 'string'
      ? { string: String(x) }
      : type === 'boolean'
        ? { boolean: x === true }
        : { color: String(x) };

const SCOPE_LABELS: Record<VarScope, string> = {
  fill: 'Shape fill',
  text: 'Text fill',
  stroke: 'Stroke',
  effect: 'Effects',
  radius: 'Corner radius',
  width: 'Stroke width',
  opacity: 'Layer opacity',
  size: 'Width and height',
  content: 'Text content',
  family: 'Font family',
  style: 'Font style',
  weight: 'Font weight',
  'font-size': 'Font size',
  'line-height': 'Line height',
  'letter-spacing': 'Letter spacing',
  paragraph: 'Paragraph spacing',
  indent: 'Paragraph indent',
  visible: 'Layer visibility',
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
  const SCOPES = SCOPES_OF[typeOf(v)].map((id) => ({ id, label: SCOPE_LABELS[id] }));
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
        <div className="mvs-var-scopes" hidden={!SCOPES.length}>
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
  /** A new colour variable, used by the picked shapes (or `ids`: none of them); gives its id. */
  onCreate: (paint: Paint, collection: string | undefined, name: string, colour: string, ids?: number[]) => string;
  /** A new variable of any type from a field's own value; gives its id. */
  onCreateValue: (value: string | number | boolean, type: VarType, name: string) => string;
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
  const count = localVariables(tools.model).vars.length;
  return (
    <>
      <Section title="Local variables" action={<IconBtn label="Open variables" d={VAR_ICON} onClick={tools.onOpen} />}>
        <button type="button" className="mvs-side-btn mvs-side-btn--wide" onClick={tools.onOpen}>
          {count ? `Open variables (${count})` : 'Open variables'}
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
  value,
  styles,
  icon = HEX,
  openerRef,
}: {
  /** The field's value now: + makes a variable of it. */
  value?: string | number | boolean;
  styles?: LibraryStyles;
  icon?: string;
  /** Set by the field to open it (typing = there, like Figma). */
  openerRef?: React.RefObject<(() => void) | null>;
  tools: VarTools;
  scope: Paint | VarScope;
  current: string | null;
  onPick: (id: string) => void;
  label: string;
}) {
  const [at, setAt] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const btn = useRef<HTMLSpanElement | null>(null);
  useDismiss(ref, () => setAt(null), !!at);
  useEffect(() => {
    if (!openerRef) return;
    openerRef.current = () => btn.current && setAt(besidePanel(btn.current));
    return () => {
      openerRef.current = null;
    };
  }, [openerRef]);
  const type: VarType = scope === 'visible' ? 'boolean' : typeof value === 'string' ? 'string' : 'number';
  return (
    <>
      <span ref={btn} className={`mvs-var-pick${at ? ' is-open' : ''}`}>
        <IconBtn label={label} d={icon} on={!!at} onClick={(e) => setAt(at ? null : besidePanel(e.currentTarget))} />
      </span>
      {at &&
        createPortal(
          <div ref={ref} className="mvs-app-portal">
            <div className="mvs-fx-pop mvs-var-pop" role="dialog" aria-label="Variables" style={at}>
              <div className="mvs-fx-pop-head">
                <span className="mvs-paint-pop-title">{styles ? 'Styles and variables' : 'Variables'}</span>
                {value !== undefined && value !== '' && (
                  <IconBtn
                    label="Create variable from this value"
                    d={PLUS}
                    onClick={() => {
                      onPick(tools.onCreateValue(value, type, SCOPE_LABELS[scope as VarScope] ?? 'Variable'));
                      setAt(null);
                    }}
                  />
                )}
                <IconBtn label="Close" d={CLOSE} onClick={() => setAt(null)} />
              </div>
              <div className="mvs-fx-pop-body">
                <VarLibrary
                  model={tools.model}
                  paint={scope === 'fill' && tools.text ? 'text' : scope}
                  modes={tools.modes}
                  current={current}
                  styles={
                    styles && {
                      ...styles,
                      onPick: (id) => {
                        styles.onPick(id);
                        setAt(null);
                      },
                    }
                  }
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

/**
 * The four dots beside a Fill or Stroke, like Figma's: its card opens on Libraries (styles and variables). With no
 * paint yet, the list opens on its own, and picking from it gives one.
 */
export function ApplyVarButton({ tools, paint, styles }: { tools: VarTools; paint: Paint; styles?: StyleTools }) {
  const [bare, setBare] = useState(false);
  const wrap = useRef<HTMLSpanElement | null>(null);
  const field = () => wrap.current?.closest('.mvs-side-section')?.querySelector('[data-libraries]');
  return (
    <span
      ref={wrap}
      onClickCapture={(e) => {
        const el = field();
        if (!el || bare) return;
        e.stopPropagation();
        el.dispatchEvent(new CustomEvent('mvs-libraries'));
      }}
      onPointerDownCapture={() => setBare(!field())}
    >
      <VarPickButton
        tools={tools}
        scope={paint}
        icon={VAR_ICON}
        label={`Styles and variables for ${paint}`}
        current={paint === 'fill' ? tools.fillVar : tools.strokeVar}
        styles={
          styles && {
            list: styles.colours,
            current: paint === 'fill' ? styles.fillStyle : styles.strokeStyle,
            onPick: (id) => styles.onApply('colour', id, paint),
            tools: styles,
          }
        }
        onPick={(id) => tools.onBind(id, paint)}
      />
    </span>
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
  value,
}: {
  value?: string | number | boolean;
  tools: VarTools;
  scope: Paint | VarScope;
  bound: string | null;
  onBind: (id: string) => void;
  onDetach: () => void;
  label: string;
  children: ReactNode;
}) {
  const v = bound ? tools.model.vars.find((x) => x.id === bound) : undefined;
  const openerRef = useRef<(() => void) | null>(null);
  if (v)
    return (
      <span className="mvs-var-slot is-bound">
        <span className="mvs-var-value-pill is-bound">
          <VarMark model={tools.model} v={v} modes={tools.modes} />
          <span className="mvs-var-slot-name">{leafOf(v.name)}</span>
          {typeOf(v) === 'number' && <em>{fmtNum(resolveNumber(tools.model, v.id, tools.modes))}</em>}
        </span>
        <IconBtn label="Detach variable" d={DETACH} onClick={onDetach} />
      </span>
    );
  return (
    <span
      className="mvs-var-slot"
      onKeyDownCapture={(e) => {
        // Typing = in a field opens its variables, like Figma's.
        if (e.key !== '=' || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        e.stopPropagation();
        openerRef.current?.();
      }}
    >
      {children}
      <VarPickButton tools={tools} scope={scope} current={null} onPick={onBind} label={label} value={value} openerRef={openerRef} />
    </span>
  );
}
