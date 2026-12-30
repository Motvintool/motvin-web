'use client';

import { localOnly } from '@/lib/studio/libraries';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GradientEditor } from './FillCard';
import { AppliedEffects, paintChip, paintText, Section, TypeRows, type LogoTools } from './EditPanel';
import { Eye } from './LayersPanel';
import { ContextMenu, type MenuItem } from './MenuBar';
import { SLIDERS, TypePreview, TypeSettings, type FamilyWeights } from './TypeSettings';
import { besidePanel, useDismiss, type PopAt } from './popover';
import { DETACH, HEX, HexAlpha, IconBtn, VAR_ICON, VarLibrary, type VarTools } from './VariablesUI';
import { dragByHead } from './popDrag';
import { parseSvg } from '@/lib/studio/svgDoc';
import { exportSvg } from '@/lib/studio/share';
import { DEFAULT_GRADIENT } from '@/lib/studio/logo';
import { applyEffectStyle, topFill, type ColourStyle, type EffectStyle, type Paint, type StyleFill, type TextStyle } from '@/lib/studio/styles';
import { DEFAULT_TEXT, type LogoText } from '@/lib/studio/text';
import type { LiveEffect } from '@/lib/studio/warp';
import { groupOf, leafOf } from '@/lib/studio/variables';

/**
 * Styles, like Figma's: text, colour and effect styles kept with the file. The four dots in Typography, Fill, Stroke
 * and Effects open their list beside the panel (click one to use it, + makes one from what's picked, the sliders edit
 * it); with nothing picked the panel lists them all. A style's name with "/" puts it in a folder. Changing a style
 * changes every layer that uses it; changing a layer by hand unlinks it.
 */

export type StyleKind = 'text' | 'colour' | 'effect';
export type AnyStyle = TextStyle | ColourStyle | EffectStyle;
export type StyleTools = {
  colours: ColourStyle[];
  texts: TextStyle[];
  effects: EffectStyle[];
  /** The style the picked layers' fill, stroke, text and effects follow. */
  fillStyle: string | null;
  strokeStyle: string | null;
  textStyle: string | null;
  effectStyle: string | null;
  hasSel: boolean;
  textPicked: boolean;
  /** What a new style starts from: the picked layer's own look, else a plain one. */
  draft: (kind: StyleKind, paint?: Paint) => AnyStyle;
  /** Keeps a new style; the picked layer uses it from now on (`use`). */
  onCreate: (kind: StyleKind, style: AnyStyle, use?: Paint | true) => void;
  /** A changed style: every layer that uses it follows. */
  onSave: (kind: StyleKind, style: AnyStyle) => void;
  onRemove: (kind: StyleKind, ids: string[]) => void;
  onApply: (kind: StyleKind, id: string, paint?: Paint) => void;
  onDetach: (kind: StyleKind, paint?: Paint) => void;
  /** The list in a new order (and with new names, when moved between folders). */
  onArrange: (kind: StyleKind, list: AnyStyle[]) => void;
  /** Picks the layers that use a style. */
  onSelectUses: (kind: StyleKind, id: string) => void;
  /** A picture style: choose its new picture. */
  onReplacePicture: (id: string) => void;
};

const listOf = (tools: StyleTools, kind: StyleKind): AnyStyle[] => (kind === 'text' ? tools.texts : kind === 'colour' ? tools.colours : tools.effects);
const TITLES: Record<StyleKind, string> = { text: 'Text styles', colour: 'Colour styles', effect: 'Effect styles' };
const ONE: Record<StyleKind, string> = { text: 'text style', colour: 'colour style', effect: 'effect style' };
const linkedId = (tools: StyleTools, kind: StyleKind, paint?: Paint) =>
  kind === 'text' ? tools.textStyle : kind === 'effect' ? tools.effectStyle : paint === 'stroke' ? tools.strokeStyle : tools.fillStyle;

const PLUS = 'M12 5v14M5 12h14';
const CLOSE = 'M6 6l12 12M18 6L6 18';
const SEARCH = 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4';

const portalTo = () => document.querySelector('.mvs-app') ?? document.body;
/** A style's settings as a text, to draw and to edit it. */
const asText = (s: TextStyle): LogoText => ({ ...DEFAULT_TEXT, ...s, text: 'Rag 123', slant: s.slant ?? 0 });
const num = (n: number) => String(Math.round(n * 100) / 100);
/** "92/Auto", like Figma's: size and line height. */
const sizeOf = (s: TextStyle) => `${num(s.size)}/${s.autoLead ? 'Auto' : num((s.size * s.leading) / 100)}`;

/** A colour style as one swatch: each fill laid over the ones under it, its gradient or its picture. */
export function styleSwatch(s: ColourStyle): string {
  if (s.picture) return `center / cover no-repeat url("${s.picture.href}")`;
  if (s.gradient) return paintChip('', s.gradient);
  if (!s.fills) return s.color === 'currentColor' ? 'var(--mvs-ink)' : s.color;
  const tint = (l: StyleFill) => `color-mix(in srgb, ${l.fill} ${+(l.opacity * 100).toFixed(1)}%, transparent)`;
  const shown = [...s.fills].reverse().filter((l) => !l.hidden);
  return [...shown.map((l) => `linear-gradient(${tint(l)}, ${tint(l)})`), 'var(--mvs-checker)'].join(', ');
}

/** A style's effects on a white circle, drawn as the canvas and exports draw them. */
function effectPicture(effects: LiveEffect[], w: number, h: number, r: number, zoom = 1): string {
  const src = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w / zoom} ${h / zoom}" width="${w}" height="${h}"><circle cx="${w / zoom / 2}" cy="${h / zoom / 2}" r="${r / zoom}" fill="#ffffff" /></svg>`;
  const made = effects.length ? applyEffectStyle(src, [1], { id: 'x', name: '', effects }) : src;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(exportSvg(parseSvg(made)))}")`;
}

/** A style's mark in a list: "Ag" in its font, its swatch, or its effects on a dot. */
function StyleMark({ kind, style }: { kind: StyleKind; style: AnyStyle }) {
  const effects = kind === 'effect' ? (style as EffectStyle).effects : null;
  const pic = useMemo(() => (effects ? effectPicture(effects, 24, 24, 7, 0.4) : ''), [effects]);
  if (kind === 'text')
    return (
      <span className="mvs-style-ag">
        <TypePreview t={asText(style as TextStyle)} look={{ patch: { decoration: 'none' }, sample: 'Ag' }} height={20} />
      </span>
    );
  if (kind === 'effect') return <i className="mvs-style-fx" style={{ background: pic }} aria-hidden="true" />;
  return <i className="mvs-paint-chip" style={{ background: styleSwatch(style as ColourStyle) }} aria-hidden="true" />;
}

/** What a list row says after the name. */
function styleNote(kind: StyleKind, s: AnyStyle): string {
  if (kind === 'text') return sizeOf(s as TextStyle);
  if (kind === 'effect') return '';
  const c = s as ColourStyle;
  return c.picture
    ? `${c.picture.w} × ${c.picture.h}`
    : c.gradient
      ? paintText('', c.gradient)
      : c.fills && c.fills.length > 1
        ? `${c.fills.length} fills`
        : '';
}

/* ------------------------------------------------------------------ list */

/** The styles in their folders. Drag one to reorder it (or into another folder); right-click for the rest. */
function StyleList({
  kind,
  tools,
  current,
  onPick,
  onEdit,
  editing,
  query = '',
}: {
  kind: StyleKind;
  tools: StyleTools;
  current: string | null;
  onPick: (id: string) => void;
  onEdit: (style: AnyStyle, el: HTMLElement) => void;
  editing?: string | null;
  query?: string;
}) {
  const [shut, setShut] = useState<Set<string>>(() => new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [naming, setNaming] = useState<string | null>(null);
  const [drag, setDrag] = useState<string[] | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);
  const every = listOf(tools, kind);
  // The file's own can be named, moved and changed here; a library's are only picked.
  const all = localOnly(every);
  const shared = every.filter((s) => s.lib && s.name.toLowerCase().includes(query.trim().toLowerCase()));
  const q = query.trim().toLowerCase();
  const shown = all.filter((s) => s.name.toLowerCase().includes(q));
  const folders = [...new Set(shown.map((s) => groupOf(s.name)))].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : 0));
  const rename = (ids: string[], name: (s: AnyStyle) => string) =>
    tools.onArrange(
      kind,
      all.map((s) => (ids.includes(s.id) ? { ...s, name: name(s) } : s)),
    );
  const inFolder = (g: string) => all.filter((s) => groupOf(s.name) === g || groupOf(s.name).startsWith(`${g}/`)).map((s) => s.id);
  const open = (s: AnyStyle, e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    const row = e.currentTarget;
    const ids = picked.includes(s.id) ? picked : [s.id];
    setPicked(ids);
    const many = ids.length > 1;
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        ...(many
          ? []
          : [
              { label: 'Edit style', onSelect: () => onEdit(s, row) },
              { label: 'Rename', onSelect: () => setNaming(s.id) },
              { label: 'Select layers with this style', onSelect: () => tools.onSelectUses(kind, s.id) },
            ]),
        {
          label: many ? `Duplicate ${ids.length} styles` : 'Duplicate style',
          onSelect: () =>
            tools.onArrange(
              kind,
              all.flatMap((x) => (ids.includes(x.id) ? [x, { ...x, id: Math.random().toString(36).slice(2, 10), name: `${x.name} copy` }] : [x])),
            ),
        },
        {
          label: 'Add new folder',
          onSelect: () => {
            const taken = new Set(all.map((x) => groupOf(x.name)));
            let name = 'New folder';
            for (let k = 2; taken.has(name); k++) name = `New folder ${k}`;
            rename(ids, (x) => `${name}/${leafOf(x.name)}`);
            setNaming(`/${name}`);
          },
        },
        { kind: 'separator' },
        { label: many ? `Delete ${ids.length} styles` : 'Delete style', onSelect: () => tools.onRemove(kind, ids) },
      ],
    });
  };
  const folderMenu = (g: string, e: React.MouseEvent) => {
    e.preventDefault();
    const ids = inFolder(g);
    const up = groupOf(g);
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: 'Rename folder', onSelect: () => setNaming(`/${g}`) },
        { label: 'Ungroup folder', onSelect: () => rename(ids, (s) => (up ? `${up}/` : '') + s.name.slice(g.length + 1)) },
        { kind: 'separator' },
        { label: 'Delete folder', onSelect: () => tools.onRemove(kind, ids) },
      ],
    });
  };
  const dropOn = (target: AnyStyle, after: boolean) => {
    if (!drag || drag.includes(target.id)) return;
    const folder = groupOf(target.name);
    const moving = all.filter((s) => drag.includes(s.id)).map((s) => ({ ...s, name: (folder ? `${folder}/` : '') + leafOf(s.name) }));
    const rest = all.filter((s) => !drag.includes(s.id));
    const i = rest.findIndex((s) => s.id === target.id) + (after ? 1 : 0);
    tools.onArrange(kind, [...rest.slice(0, i), ...moving, ...rest.slice(i)]);
  };
  const nameBox = (value: string, done: (v: string) => void) => (
    <input
      autoFocus
      className="mvs-field mvs-var-rename"
      defaultValue={value}
      spellCheck={false}
      aria-label="Name"
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') e.currentTarget.value = value;
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
      onBlur={(e) => {
        const v = e.target.value.trim();
        setNaming(null);
        if (v && v !== value) done(v);
      }}
    />
  );
  return (
    <div className="mvs-style-list" role="list">
      {[...new Map(shared.map((s) => [s.lib!.id, s.lib!.name]))].map(([id, lib]) => (
        <div key={`lib-${id}`} style={{ order: 1 }}>
          <div className="mvs-var-lib-head">{lib}</div>
          {shared
            .filter((s) => s.lib!.id === id)
            .map((s) => (
              <button
                key={s.id}
                type="button"
                className={`mvs-style-row${s.id === current ? ' is-on' : ''}`}
                title={s.description || undefined}
                onClick={() => onPick(s.id)}
              >
                <StyleMark kind={kind} style={s} />
                <span className="mvs-style-name">{s.name.split('/').join(' / ')}</span>
              </button>
            ))}
        </div>
      ))}
      {folders.map((g) => (
        <div key={g || '-'}>
          {g && (
            <div className="mvs-style-folder" onContextMenu={(e) => folderMenu(g, e)}>
              {naming === `/${g}` ? (
                nameBox(leafOf(g), (v) => {
                  const up = groupOf(g);
                  const to = (up ? `${up}/` : '') + v.replace(/\//g, ' ').trim();
                  rename(inFolder(g), (s) => to + s.name.slice(g.length));
                })
              ) : (
                <button
                  type="button"
                  aria-expanded={!shut.has(g)}
                  onDoubleClick={() => setNaming(`/${g}`)}
                  onClick={() =>
                    setShut((now) => {
                      const next = new Set(now);
                      if (!next.delete(g)) next.add(g);
                      return next;
                    })
                  }
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d={shut.has(g) && !q ? 'm9 7 5 5-5 5' : 'm7 10 5 5 5-5'} />
                  </svg>
                  {g.split('/').join(' / ')}
                </button>
              )}
            </div>
          )}
          {(!shut.has(g) || !!q) &&
            shown
              .filter((s) => groupOf(s.name) === g)
              .map((s) => (
                <div
                  key={s.id}
                  role="listitem"
                  data-style={s.id}
                  className={`mvs-style-row${s.id === current ? ' is-on' : ''}${editing === s.id ? ' is-editing' : ''}${picked.includes(s.id) && picked.length > 1 ? ' is-picked' : ''}${drop?.id === s.id ? (drop.after ? ' is-drop-after' : ' is-drop-before') : ''}`}
                  title={s.description || undefined}
                  draggable={naming !== s.id}
                  onContextMenu={(e) => open(s, e)}
                  onDragStart={(e) => {
                    const ids = picked.includes(s.id) ? picked : [s.id];
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', s.name);
                    setDrag(ids);
                  }}
                  onDragEnd={() => {
                    setDrag(null);
                    setDrop(null);
                  }}
                  onDragOver={(e) => {
                    if (!drag) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    setDrop({ id: s.id, after: e.clientY > r.top + r.height / 2 });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (drop) dropOn(s, drop.after);
                    setDrag(null);
                    setDrop(null);
                  }}
                >
                  {naming === s.id ? (
                    nameBox(s.name, (v) => rename([s.id], () => v))
                  ) : (
                    <button
                      type="button"
                      className="mvs-style-use"
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey) return setPicked((p) => (p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id]));
                        if (e.shiftKey && picked.length) {
                          const order = shown.map((x) => x.id);
                          const [a, b] = [order.indexOf(picked[picked.length - 1]), order.indexOf(s.id)];
                          return setPicked(order.slice(Math.min(a, b), Math.max(a, b) + 1));
                        }
                        setPicked([s.id]);
                        onPick(s.id);
                      }}
                    >
                      <StyleMark kind={kind} style={s} />
                      <span className="mvs-style-label">{leafOf(s.name)}</span>
                      {styleNote(kind, s) && <em>{kind === 'text' ? ` · ${styleNote(kind, s)}` : styleNote(kind, s)}</em>}
                    </button>
                  )}
                  <span className="mvs-style-edit">
                    <IconBtn label={`Edit ${leafOf(s.name)}`} d={SLIDERS} on={editing === s.id} onClick={(e) => onEdit(s, e.currentTarget)} />
                  </span>
                </div>
              ))}
        </div>
      ))}
      <ContextMenu at={menu} items={menu?.items ?? []} onClose={() => setMenu(null)} />
    </div>
  );
}

/* ---------------------------------------------------------------- editor */

/** The style as a picture: "Rag 123" in its type, its colours, or its effects on a white circle. */
function StylePreview({ kind, style }: { kind: StyleKind; style: AnyStyle }) {
  const effects = kind === 'effect' ? (style as EffectStyle).effects : null;
  const pic = useMemo(() => (effects ? effectPicture(effects, 256, 136, 36) : ''), [effects]);
  if (kind === 'text')
    return (
      <div className="mvs-style-preview">
        <TypePreview t={asText(style as TextStyle)} height={136} />
      </div>
    );
  return (
    <div
      className="mvs-style-preview"
      style={{ background: kind === 'colour' ? styleSwatch(style as ColourStyle) : `${pic}, var(--mvs-checker)` }}
      aria-hidden="true"
    />
  );
}

/** A text style's own settings. */
function TextProps({ style, onChange }: { style: TextStyle; onChange: (s: TextStyle) => void }) {
  const [at, setAt] = useState<PopAt | null>(null);
  const [weights, setWeights] = useState<FamilyWeights>([]);
  const [problem, setProblem] = useState('');
  const t = asText(style);
  const put = (patch: Partial<LogoText>) => onChange({ ...style, ...patch } as TextStyle);
  return (
    <Section
      title="Properties"
      action={<IconBtn label="Type settings" d={SLIDERS} on={!!at} onClick={(e) => setAt(at ? null : besidePanel(e.currentTarget, 620))} />}
    >
      <TypeRows t={t} mixed={() => false} used={[]} put={put} onError={setProblem} onWeights={setWeights} />
      {problem && <p className="mvs-side-hint">{problem}</p>}
      {at && <TypeSettings t={t} at={at} weights={weights} inStyle onChange={put} onClose={() => setAt(null)} />}
    </Section>
  );
}

/** A colour style's paints, top one first, like Figma's: a colour, how see-through it is, an eye and a minus. */
function ColourProps({ style, onChange, tools }: { style: ColourStyle; onChange: (s: ColourStyle) => void; tools: StyleTools }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  if (style.picture)
    return (
      <Section title="Properties">
        <button type="button" className="mvs-side-btn mvs-side-btn--wide" onClick={() => tools.onReplacePicture(style.id)}>
          Replace picture
        </button>
      </Section>
    );
  const fills: StyleFill[] = style.fills ?? [{ fill: style.color === 'currentColor' ? '#000000' : style.color, opacity: 1 }];
  const put = (next: StyleFill[]) => {
    const plain = next.length === 1 && next[0].opacity >= 1 && !next[0].hidden;
    const { fills: _f, gradient: _g, ...rest } = style; // eslint-disable-line @typescript-eslint/no-unused-vars
    onChange({ ...rest, color: topFill(next), ...(plain ? {} : { fills: next }) });
  };
  const add = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(menu ? null : { x: r.right - 160, y: r.bottom + 4 });
  };
  return (
    <Section title="Properties" action={<IconBtn label="Add a paint" d={PLUS} on={!!menu} onClick={add} />}>
      <ContextMenu
        at={menu}
        items={[
          {
            label: style.gradient ? 'Use a colour' : 'Colour',
            onSelect: () => (style.gradient ? put([{ fill: style.gradient.stops[0].color, opacity: 1 }]) : put([...fills, { fill: '#000000', opacity: 0.2 }])),
          },
          {
            label: 'Use a gradient',
            disabled: !!style.gradient,
            onSelect: () => {
              const { fills: _f, ...rest } = style; // eslint-disable-line @typescript-eslint/no-unused-vars
              onChange({ ...rest, gradient: { ...DEFAULT_GRADIENT, stops: [{ offset: 0, color: topFill(fills) }, DEFAULT_GRADIENT.stops[1]] } });
            },
          },
        ]}
        onClose={() => setMenu(null)}
      />
      {style.gradient ? (
        <GradientEditor
          grad={style.gradient}
          onChange={(g) => onChange({ ...style, gradient: g, color: g.stops[0].color })}
          onSolid={() => put([{ fill: style.gradient!.stops[0].color, opacity: 1 }])}
        />
      ) : (
        [...fills].reverse().map((l, k) => {
          const i = fills.length - 1 - k;
          const set = (patch: Partial<StyleFill>) => put(fills.map((x, n) => (n === i ? { ...x, ...patch } : x)));
          return (
            <div key={i} className={`mvs-style-paint${l.hidden ? ' is-off' : ''}`}>
              <HexAlpha hex={l.fill.slice(0, 7)} alpha={l.opacity} onChange={(fill, opacity) => set({ fill, opacity })} />
              <button
                type="button"
                className="mvs-icon-btn"
                aria-label={l.hidden ? 'Show paint' : 'Hide paint'}
                onClick={() => set({ hidden: !l.hidden || undefined })}
              >
                <Eye off={!!l.hidden} />
              </button>
              <button
                type="button"
                className="mvs-icon-btn"
                aria-label="Remove paint"
                disabled={fills.length < 2}
                onClick={() => put(fills.filter((_, n) => n !== i))}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 12h12" />
                </svg>
              </button>
            </div>
          );
        })
      )}
    </Section>
  );
}

/** An effect style's effects: the panel's own Effects list, on the style instead of a layer. */
function EffectProps({ style, onChange }: { style: EffectStyle; onChange: (s: EffectStyle) => void }) {
  const run: LogoTools['run'] = (action, o = {}) => {
    const list = style.effects;
    if (action === 'live-soft')
      onChange({
        ...style,
        effects: [...list, { kind: 'soft', dx: o.x ?? 0, dy: o.y ?? 4, r: o.amount ?? 2, color: o.color ?? '#000000', opacity: 0.25 } as LiveEffect],
      });
    else if (action === 'live-remove') onChange({ ...style, effects: list.filter((_, i) => i !== o.count) });
    else if (action === 'live-set' && o.effect) onChange({ ...style, effects: list.map((e, i) => (i === o.count ? o.effect! : e)) });
  };
  return <AppliedEffects tools={{ run }} applied={style.effects} title="Properties" px={1} all styleOnly />;
}

/**
 * A style's own form, like Figma's: its preview, name and description, and its settings (under Show more options while
 * making one). A new style is kept by Create style; an existing one changes as you go.
 */
export function StyleForm({
  kind,
  start,
  isNew,
  tools,
  onCreate,
}: {
  kind: StyleKind;
  start: AnyStyle;
  isNew?: boolean;
  tools: StyleTools;
  onCreate?: (style: AnyStyle) => void;
}) {
  const [style, setStyle] = useState(start);
  const [more, setMore] = useState(!isNew);
  const name = useRef<HTMLInputElement | null>(null);
  // An existing style can change under the form (its picture replaced, a rename in the list).
  const now = isNew ? style : (listOf(tools, kind).find((s) => s.id === start.id) ?? style);
  useEffect(() => {
    if (isNew) name.current?.focus();
  }, [isNew]);
  const put = (next: AnyStyle) => {
    setStyle(next);
    if (!isNew) tools.onSave(kind, next);
  };
  // No name, no style, like Figma: the field asks for one instead.
  const create = () => {
    const typed = name.current?.value.trim() ?? '';
    if (!typed) return name.current?.focus();
    onCreate?.({ ...style, name: typed });
  };
  return (
    <div className="mvs-style-form">
      <StylePreview kind={kind} style={now} />
      <div className="mvs-row">
        <span className="mvs-row-label">Name</span>
        <input
          ref={name}
          key={isNew ? 'new' : now.name}
          className="mvs-field"
          defaultValue={isNew ? '' : now.name}
          placeholder={`New ${ONE[kind]}`}
          aria-label="Name"
          spellCheck={false}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            if (isNew) create();
            else e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (!isNew && v && v !== now.name) put({ ...now, name: v });
            else if (!isNew) e.target.value = now.name;
          }}
        />
      </div>
      <div className="mvs-row">
        <span className="mvs-row-label">Description</span>
        <input
          className="mvs-field"
          defaultValue={now.description ?? ''}
          placeholder="What’s it for?"
          aria-label="Description"
          onKeyDown={(e) => e.key === 'Enter' && !isNew && e.currentTarget.blur()}
          onChange={(e) => isNew && setStyle({ ...style, description: e.target.value.trim() || undefined })}
          onBlur={(e) => !isNew && e.target.value.trim() !== (now.description ?? '') && put({ ...now, description: e.target.value.trim() || undefined })}
        />
      </div>
      {more &&
        (kind === 'text' ? (
          <TextProps style={now as TextStyle} onChange={put} />
        ) : kind === 'colour' ? (
          <ColourProps style={now as ColourStyle} onChange={put} tools={tools} />
        ) : (
          <EffectProps style={now as EffectStyle} onChange={put} />
        ))}
      {isNew && (
        <div className="mvs-style-go">
          <button type="button" className="mvs-style-more" onClick={() => setMore((m) => !m)}>
            {more ? 'Show fewer options' : 'Show more options'}
          </button>
          <button type="button" className="mvs-side-btn is-primary" onClick={create}>
            Create style
          </button>
        </div>
      )}
    </div>
  );
}

export type Editing = { kind: StyleKind; style: AnyStyle; isNew: boolean; at: PopAt };

/** The form in its own card, beside the list or the panel. */
export function StyleCard({ editing, tools, use, onClose }: { editing: Editing; tools: StyleTools; use?: Paint | true; onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const card = useRef<HTMLDivElement | null>(null);
  useDismiss(ref, onClose);
  const { kind, style, isNew, at } = editing;
  // Its settings make it taller: it moves up to stay on screen.
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const fit = () => {
      const low = window.innerHeight - 8 - el.offsetHeight;
      if (el.offsetTop > low) el.style.top = `${Math.max(8, low)}px`;
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return createPortal(
    <div ref={ref} className="mvs-app-portal">
      <div
        ref={card}
        className="mvs-fx-pop mvs-var-pop mvs-style-pop"
        role="dialog"
        aria-label={isNew ? `Create new ${ONE[kind]}` : `Edit ${ONE[kind]}`}
        style={at}
      >
        <div className="mvs-fx-pop-head" onPointerDown={dragByHead}>
          <span className="mvs-paint-pop-title">{isNew ? `Create new ${ONE[kind]}` : `Edit ${ONE[kind]}`}</span>
          <IconBtn label="Close" d={CLOSE} onClick={onClose} />
        </div>
        <div className="mvs-fx-pop-body">
          <StyleForm
            key={style.id}
            kind={kind}
            start={style}
            isNew={isNew}
            tools={tools}
            onCreate={(s) => {
              tools.onCreate(kind, s, use);
              onClose();
            }}
          />
        </div>
      </div>
    </div>,
    portalTo(),
  );
}

/** The styles' card, like Figma's: search, the list, + for a new one. Click a style to use it. */
function StylesPop({ kind, tools, at, onClose }: { kind: StyleKind; tools: StyleTools; at: PopAt; onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Editing | null>(null);
  useDismiss(ref, onClose);
  const list = listOf(tools, kind);
  const found = list.some((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()));
  return createPortal(
    <div ref={ref} className="mvs-app-portal">
      <div className="mvs-fx-pop mvs-var-pop mvs-styles-pop" role="dialog" aria-label={TITLES[kind]} style={at}>
        <div className="mvs-fx-pop-head" onPointerDown={dragByHead}>
          <span className="mvs-paint-pop-title">{TITLES[kind]}</span>
          <IconBtn
            label={`Create ${ONE[kind]}`}
            d={PLUS}
            on={!!editing?.isNew}
            onClick={(e) => setEditing(editing?.isNew ? null : { kind, style: tools.draft(kind), isNew: true, at: besidePanel(e.currentTarget, 330) })}
          />
          <IconBtn label="Close" d={CLOSE} onClick={onClose} />
        </div>
        <div className="mvs-fx-pop-body">
          <label className="mvs-search mvs-var-search">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d={SEARCH} />
            </svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search styles" spellCheck={false} />
          </label>
          <div className="mvs-styles-scroll">
            {!found && <p className="mvs-styles-none">{list.length ? 'No styles match.' : `No ${ONE[kind]}s.`}</p>}
            <StyleList
              kind={kind}
              tools={tools}
              query={q}
              current={linkedId(tools, kind)}
              editing={editing && !editing.isNew ? editing.style.id : null}
              onPick={(id) => tools.onApply(kind, id)}
              onEdit={(style, el) => setEditing(editing?.style.id === style.id ? null : { kind, style, isNew: false, at: besidePanel(el, 420) })}
            />
          </div>
        </div>
      </div>
      {editing && <StyleCard key={`${editing.style.id}${editing.isNew}`} editing={editing} tools={tools} use onClose={() => setEditing(null)} />}
    </div>,
    portalTo(),
  );
}

/** The four dots in a section's header: opens its styles. */
export function StylesButton({ kind, tools }: { kind: 'text' | 'effect'; tools: StyleTools }) {
  const [at, setAt] = useState<PopAt | null>(null);
  return (
    <>
      <IconBtn label={TITLES[kind]} d={VAR_ICON} on={!!at} onClick={(e) => setAt(at ? null : besidePanel(e.currentTarget, 420))} />
      {at && <StylesPop kind={kind} tools={tools} at={at} onClose={() => setAt(null)} />}
    </>
  );
}

/** The style a layer uses, in place of the settings it gives, like Figma's: click for the list, or detach. */
export function LinkedStyle({
  kind,
  style,
  tools,
  paint,
  onOpen,
}: {
  kind: StyleKind;
  style: AnyStyle;
  tools: StyleTools;
  paint?: Paint;
  onOpen?: (el: HTMLElement) => void;
}) {
  const [at, setAt] = useState<PopAt | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  return (
    <div className="mvs-fx-row mvs-style-linked">
      <button
        type="button"
        className={`mvs-fx-field${at ? ' is-open' : ''}`}
        aria-haspopup="dialog"
        title={style.description || undefined}
        onClick={(e) => (onOpen ? onOpen(e.currentTarget) : setAt(at ? null : besidePanel(e.currentTarget, 420)))}
      >
        <StyleMark kind={kind} style={style} />
        <span>{leafOf(style.name)}</span>
        {kind === 'text' && <em>{sizeOf(style as TextStyle)}</em>}
      </button>
      {!style.lib && (
        <IconBtn
          label="Edit style"
          d={SLIDERS}
          on={!!editing}
          onClick={(e) => setEditing(editing ? null : { kind, style, isNew: false, at: besidePanel(e.currentTarget, 420) })}
        />
      )}
      <IconBtn label="Detach style" d={DETACH} onClick={() => tools.onDetach(kind, paint)} />
      {at && kind !== 'colour' && <StylesPop kind={kind} tools={tools} at={at} onClose={() => setAt(null)} />}
      {editing && <StyleCard editing={editing} tools={tools} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Every style in the file, shown when nothing is picked, like Figma's Styles: + makes any kind, click one to edit it. */
export function StylesSection({ tools }: { tools: StyleTools }) {
  const [menu, setMenu] = useState<{ x: number; y: number; el: HTMLElement } | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const local: StyleTools = { ...tools, colours: localOnly(tools.colours), texts: localOnly(tools.texts), effects: localOnly(tools.effects) };
  const kinds = (['text', 'colour', 'effect'] as const).filter((k) => listOf(local, k).length);
  const edit = (kind: StyleKind, style: AnyStyle, el: HTMLElement) =>
    setEditing(editing?.style.id === style.id ? null : { kind, style, isNew: false, at: besidePanel(el, 420) });
  return (
    <Section
      title="Styles"
      action={
        <IconBtn
          label="Create style"
          d={PLUS}
          on={!!menu || !!editing?.isNew}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu(menu ? null : { x: r.right - 160, y: r.bottom + 4, el: e.currentTarget });
          }}
        />
      }
    >
      <ContextMenu
        at={menu}
        items={(['text', 'colour', 'effect'] as const).map((kind) => ({
          label: { text: 'Text', colour: 'Colour', effect: 'Effect' }[kind],
          onSelect: () => menu && setEditing({ kind, style: tools.draft(kind), isNew: true, at: besidePanel(menu.el, 330) }),
        }))}
        onClose={() => setMenu(null)}
      />
      {kinds.map((kind) => (
        <div key={kind}>
          <h4 className="mvs-type-head">{TITLES[kind]}</h4>
          <StyleList
            kind={kind}
            tools={local}
            current={null}
            editing={editing && !editing.isNew ? editing.style.id : null}
            onPick={(id) => {
              const s = listOf(tools, kind).find((x) => x.id === id);
              const row = document.querySelector<HTMLElement>(`aside [data-style="${id}"]`);
              if (s && row) edit(kind, s, row);
            }}
            onEdit={(s, el) => edit(kind, s, el)}
          />
        </div>
      ))}
      {editing && <StyleCard key={`${editing.style.id}${editing.isNew}`} editing={editing} tools={tools} onClose={() => setEditing(null)} />}
    </Section>
  );
}

/* ------------------------------------------------------------- variables */

const FONT_PROPS = [
  { prop: 'font-family', scope: 'family', label: 'Font family' },
  { prop: 'font-style', scope: 'style', label: 'Font style' },
  { prop: 'font-weight', scope: 'weight', label: 'Font weight' },
] as const;

/** The font following variables, like Figma's: its family and style by name (strings), its weight by number. */
export function FontVarButton({
  variables,
}: {
  variables: { tools: VarTools; bound: (prop: string) => string | null; onBind: (prop: string, id: string | null) => void };
}) {
  const [menu, setMenu] = useState<{ x: number; y: number; at: PopAt } | null>(null);
  const [open, setOpen] = useState<{ p: (typeof FONT_PROPS)[number]; at: PopAt } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  useDismiss(ref, () => setOpen(null), !!open);
  return (
    <>
      <IconBtn
        label="Apply variable to font"
        d={HEX}
        on={!!menu || !!open}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.right - 160, y: r.bottom + 4, at: besidePanel(e.currentTarget) });
        }}
      />
      <ContextMenu
        at={menu}
        items={FONT_PROPS.map((p) => ({ label: p.label, checked: !!variables.bound(p.prop), onSelect: () => menu && setOpen({ p, at: menu.at }) }))}
        onClose={() => setMenu(null)}
      />
      {open &&
        createPortal(
          <div ref={ref} className="mvs-app-portal">
            <div className="mvs-fx-pop mvs-var-pop" role="dialog" aria-label={open.p.label} style={open.at}>
              <div className="mvs-fx-pop-head">
                <span className="mvs-paint-pop-title">{open.p.label}</span>
                <IconBtn label="Close" d={CLOSE} onClick={() => setOpen(null)} />
              </div>
              <div className="mvs-fx-pop-body">
                <VarLibrary
                  model={variables.tools.model}
                  paint={open.p.scope}
                  modes={variables.tools.modes}
                  current={variables.bound(open.p.prop)}
                  onPick={(id) => {
                    variables.onBind(open.p.prop, id);
                    setOpen(null);
                  }}
                  onEdit={() => {
                    setOpen(null);
                    variables.tools.onOpen();
                  }}
                />
              </div>
            </div>
          </div>,
          portalTo(),
        )}
    </>
  );
}
