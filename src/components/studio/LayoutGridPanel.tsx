'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { StudioTool } from '@/lib/studio/files';
import {
  BADGE_SPOTS,
  bestPreset,
  defaultLayout,
  evenSizes,
  GRID_KINDS,
  gridArea,
  gridFits,
  gridItems,
  ICON_GUIDES,
  layoutPresets,
  RATIOS,
  TRIANGLE_TURNS,
  type GridItem,
  type GridKind,
  type GridPreset,
  type LayoutGrid,
  type PresetGroup,
  type PresetId,
} from '@/lib/studio/layoutGrid';
import type { GridStyle } from '@/lib/studio/files';
import { CheckRow, clamp, ColorField, HEX, NumberField, PickMenu, Row, Section, Segmented, toHex6, TypedField } from './EditPanel';
import { GridPicture } from './GridPictures';
import { setGridPreview } from './gridPreview';
import { Eye } from './LayersPanel';
import { ContextMenu, type MenuItem } from './MenuBar';
import { dragByHead } from './popDrag';
import { besidePanel, useDismiss, type PopAt } from './popover';
import { DETACH, IconBtn, VAR_ICON } from './VariablesUI';

/**
 * Layout grids on an artboard. One picker, with a small picture of each ready-made grid, adds one or swaps the one
 * whose name was clicked; the panel then shows that same name, the few settings that matter for it, and the rest under
 * More settings. "Custom grid" starts from a plain grid of any type instead, with all its settings showing.
 */

/** Layout guide styles (Figma's): sets of grids kept with the file, and the one this artboard uses. */
export type GridStyleTools = {
  list: GridStyle[];
  linked: GridStyle | null;
  onCreate: () => void;
  onApply: (id: string) => void;
  /** This artboard's grids become the style's, in every artboard that uses it. */
  onUpdate: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDetach: () => void;
  onDelete: (id: string) => void;
};

const TABS: { group: PresetGroup; label: string }[] = [
  { group: 'icon', label: 'Icon' },
  { group: 'logo', label: 'Logo' },
  { group: 'shape', label: 'Shapes' },
];
/** Plain grids to start your own from (keylines and icon guides are ready-made ones already), and what each draws. */
const OWN: { kind: GridKind; about: string }[] = [
  { kind: 'grid', about: 'Squares of any size.' },
  { kind: 'divide', about: 'Splits the artboard into columns and rows.' },
  { kind: 'golden', about: 'Golden ratio lines, circles and spiral.' },
  { kind: 'radial', about: 'Rings and spokes round the middle.' },
  { kind: 'angled', about: 'Slanted lines at 30°, 45° or 60°.' },
  { kind: 'type', about: 'Lines for letters to sit on.' },
];
const kindLabel = (kind: GridKind) => GRID_KINDS.find((k) => k.kind === kind)!.label;
const PLUS = 'M12 6v12M6 12h12';
const CLOSE = 'M6 6l12 12M18 6L6 18';

/** A ready-made grid's settings that show straight away, as `which grid of it.setting`; the others are under More settings. */
const MAIN: Record<PresetId, string[]> = {
  normal: ['0.size', '1.inset'],
  small: ['0.size', '1.inset'],
  keylines: ['0.circle', '0.square'],
  app: [],
  badge: ['0.spot', '0.badge', '0.gap'],
  triangle: ['0.turn'],
  lanes: ['0.stroke'],
  thin: [],
  golden: ['0.circles', '0.spiral'],
  circles: ['0.rings', '0.spokes'],
  wordmark: ['0.baseline', '0.capHeight', '0.xHeight'],
  isometric: ['0.size'],
  triangles: ['0.size'],
  hexagon: ['0.rings', '0.rotate'],
  diagonals: [],
};

/** What the panel calls a grid: its ready-made name, else its type. */
function nameOf(item: GridItem, presets: GridPreset[]): string {
  const g = item.grids[0];
  const made = item.set && (presets.find((p) => p.id === item.set)?.label ?? (item.set === 'thin' ? 'Thin lines' : undefined));
  if (made) return made;
  if (g.kind === 'icon') return ICON_GUIDES.find((x) => x.guide === g.guide)!.label;
  return kindLabel(g.kind);
}

/**
 * The picker, laid out like the Fill card: the tabs in its header (the open tool's first), then a picture and a name
 * for each ready-made grid, what it's for in its tooltip. "Custom grid" opens a second card beside it, with the plain types. The grid
 * under the pointer (or the keyboard) shows on the artboard until it leaves.
 */
function GridPicker({
  at,
  title,
  kind,
  current,
  size,
  presets,
  best,
  own,
  onTry,
  onPick,
  onClose,
}: {
  at: PopAt;
  title: string;
  kind: StudioTool;
  current?: PresetId;
  /** The artboard's, as people say it: 24 × 24. */
  size: string;
  presets: GridPreset[];
  best: PresetId | null;
  /** A plain grid of a type, sized to the artboard. */
  own: (k: GridKind) => LayoutGrid;
  onTry: (grids: LayoutGrid[] | null) => void;
  onPick: (grids: LayoutGrid[]) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const now = presets.find((p) => p.id === current);
  const [tab, setTab] = useState<PresetGroup>(now?.group ?? (kind === 'logo' ? 'logo' : 'icon'));
  const [plain, setPlain] = useState<PopAt | null>(null);
  const card = useRef<HTMLDivElement | null>(null);
  useDismiss(ref, onClose);
  // Closed any way at all, the artboard shows its own grids again.
  useEffect(() => () => setGridPreview(null), []);
  /** What a grid is for, its picture's tooltip; the best one for this artboard says that instead. */
  const about = (p: GridPreset) => (p.id === best ? `Best for ${size}` : p.about);
  /** One picture with its name. Over it (or tabbed to), its grid shows on the artboard. */
  const tile = (id: string, label: string, text: string, picture: ReactNode, grids: () => LayoutGrid[], on = false) => (
    <button
      key={id}
      type="button"
      className={on ? 'is-on' : ''}
      aria-pressed={on}
      aria-label={`${label}. ${text}`}
      data-tip={text}
      onPointerEnter={() => onTry(grids())}
      onFocus={() => onTry(grids())}
      onBlur={() => onTry(null)}
      onClick={() => onPick(grids())}
    >
      {picture}
      <span>{label}</span>
    </button>
  );
  /** The second card stands beside this one, their tops in line (this one can have been dragged). */
  const beside = (): PopAt => {
    const r = card.current!.getBoundingClientRect();
    return r.left > 290 ? { top: r.top, right: window.innerWidth - r.left + 8 } : { top: r.top, left: r.right + 8 };
  };
  return createPortal(
    <div ref={ref} className="mvs-app-portal">
      <div className="mvs-fx-pop mvs-var-pop mvs-grid-pop" ref={card} role="dialog" aria-label={title} style={at}>
        <div className="mvs-fx-pop-head" onPointerDown={dragByHead}>
          <Segmented value={tab} options={TABS.map((t) => t.group)} labels={TABS.map((t) => t.label)} onChange={(v) => setTab(v as PresetGroup)} />
          <IconBtn label="Close" d={CLOSE} onClick={onClose} />
        </div>
        <div className="mvs-fx-pop-body">
          <div className="mvs-grid-tiles" onPointerLeave={() => onTry(null)}>
            {presets.filter((p) => p.group === tab).map((p) => tile(p.id, p.label, about(p), <GridPicture preset={p.id} />, () => p.grids, p.id === current))}
          </div>
          <button
            type="button"
            className={`mvs-side-btn mvs-side-btn--wide mvs-grid-make${plain ? ' is-on' : ''}`}
            aria-haspopup="dialog"
            aria-expanded={!!plain}
            onClick={() => setPlain(plain ? null : beside())}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d={PLUS} />
            </svg>
            Custom grid
          </button>
        </div>
      </div>
      {plain && (
        <div className="mvs-fx-pop mvs-var-pop mvs-grid-pop mvs-grid-pop--own" role="dialog" aria-label="Custom grid" style={plain}>
          <div className="mvs-fx-pop-head" onPointerDown={dragByHead}>
            <span className="mvs-paint-pop-title">Custom grid</span>
            <IconBtn label="Close custom grid" d={CLOSE} onClick={() => setPlain(null)} />
          </div>
          <div className="mvs-fx-pop-body">
            <div className="mvs-grid-tiles mvs-grid-tiles--own" onPointerLeave={() => onTry(null)}>
              {OWN.map((k) => tile(k.kind, kindLabel(k.kind), k.about, <GridPicture kind={k.kind} />, () => [own(k.kind)]))}
            </div>
          </div>
        </div>
      )}
    </div>,
    document.querySelector('.mvs-app') ?? document.body,
  );
}

/**
 * Under a square grid whose size doesn't split the area evenly: says what's left at the edge and offers the nearest
 * sizes that fit, one click each.
 */
function GridFitHint({ g, width, height, onPick }: { g: LayoutGrid; width: number; height: number; onPick: (size: number) => void }) {
  if (g.kind !== 'grid') return null;
  const area = gridArea(g, [0, 0, width, height]);
  if (gridFits(g.size, area)) return null;
  const sizes = evenSizes(Math.round(area[2] * 1000) / 1000, Math.round(area[3] * 1000) / 1000, g.size);
  const left = Math.round((area[2] % g.size) * 100) / 100;
  return (
    <Row label="">
      <div className="mvs-grid-fit">
        <span>
          {left ? `${left} px left over.` : 'Strip left over.'}
          {sizes.length > 0 && ' Fits:'}
        </span>
        {sizes.map((n) => (
          <button key={n} type="button" className="mvs-var-lib-open" onClick={() => onPick(n)}>
            {n}
          </button>
        ))}
      </div>
    </Row>
  );
}

/** One grid's own settings, each with its name, so a ready-made grid can show some and keep the rest under More settings. */
function gridRows(g: LayoutGrid, width: number, height: number, put: (next: LayoutGrid, field?: string) => void): { id: string; row: ReactNode }[] {
  const number = (id: string, label: string, value: number, lo: number, hi = Infinity, suffix?: string, whole = false) => ({
    id,
    row: (
      <Row label={label}>
        <NumberField
          value={value}
          min={lo}
          max={hi === Infinity ? undefined : hi}
          suffix={suffix}
          onChange={(v) => put({ ...g, [id]: whole ? Math.round(clamp(v, lo, hi)) : clamp(v, lo, hi) } as LayoutGrid, id)}
        />
      </Row>
    ),
  });
  const check = (id: string, label: string, checked: boolean) => ({
    id,
    row: <CheckRow label={label} checked={checked} onChange={(v) => put({ ...g, [id]: v } as LayoutGrid)} />,
  });
  const pick = <T extends string>(id: string, label: string, value: T, items: { value: T; label: string }[]) => ({
    id,
    row: (
      <Row label={label}>
        <PickMenu label={label} value={value} items={items} onPick={(v) => put({ ...g, [id]: v } as LayoutGrid)} />
      </Row>
    ),
  });
  const own = () => {
    switch (g.kind) {
      case 'grid': {
        const size = number('size', 'Square size', g.size, 0.1);
        return [
          {
            id: 'size',
            row: (
              <>
                {size.row}
                <GridFitHint g={g} width={width} height={height} onPick={(v) => put({ ...g, size: v })} />
              </>
            ),
          },
          check('centred', 'From centre', g.centred),
          number('major', 'Bold every', g.major, 0, 100, undefined, true),
        ];
      }
      case 'keyline':
        return [
          number('circle', 'Circle', g.circle, 0, 24, '/24'),
          number('square', 'Square', g.square, 0, 24, '/24'),
          number('corner', 'Corners', g.corner, 0),
          check('rects', 'Tall and wide', g.rects),
        ];
      case 'divide':
        return [
          number('cols', 'Columns', g.cols, 1, 64, undefined, true),
          number('rows', 'Rows', g.rows, 1, 64, undefined, true),
          check('center', 'Centre lines', g.center),
          check('diagonals', 'Diagonals', g.diagonals),
        ];
      case 'golden':
        return [
          pick(
            'ratio',
            'Ratio',
            g.ratio,
            RATIOS.map((r) => ({ value: r.ratio, label: r.label })),
          ),
          number('circles', 'Circles', g.circles, 0, 12, undefined, true),
          check('lines', 'Ratio lines', g.lines),
          {
            id: 'spiral',
            row: (
              <>
                {check('spiral', 'Spiral and squares', g.spiral).row}
                {g.spiral && (
                  <Row label="Flip">
                    <div className="mvs-seg" role="group" aria-label="Flip spiral">
                      <button type="button" aria-pressed={g.flipX} className={g.flipX ? 'is-on' : ''} onClick={() => put({ ...g, flipX: !g.flipX })}>
                        Across
                      </button>
                      <button type="button" aria-pressed={g.flipY} className={g.flipY ? 'is-on' : ''} onClick={() => put({ ...g, flipY: !g.flipY })}>
                        Up–down
                      </button>
                    </div>
                  </Row>
                )}
              </>
            ),
          },
        ];
      case 'radial':
        return [
          number('rings', 'Rings', g.rings, 0, 32, undefined, true),
          number('spokes', 'Spokes', g.spokes, 0, 72, undefined, true),
          number('rotate', 'Rotate', g.rotate, -360, 360, '°'),
          ...(g.spokes >= 3 ? [check('polygon', 'Polygon rings', g.polygon)] : []),
        ];
      case 'angled':
        return [
          {
            id: 'angle',
            row: (
              <Row label="Angle">
                <Segmented
                  value={String(g.angle)}
                  options={['30', '45', '60']}
                  labels={['30°', '45°', '60°']}
                  onChange={(v) => put({ ...g, angle: Number(v) })}
                />
              </Row>
            ),
          },
          number('size', 'Spacing', g.size, 0.1),
          pick('cross', 'Cross', g.cross, [
            { value: 'none', label: 'None' },
            { value: 'horizontal', label: 'Horizontal (triangles)' },
            { value: 'vertical', label: 'Vertical (isometric)' },
          ]),
        ];
      case 'type':
        return [
          number('baseline', 'Baseline', g.baseline, 0),
          number('ascender', 'Ascender', g.ascender, 0),
          number('capHeight', 'Cap height', g.capHeight, 0),
          number('xHeight', 'x-height', g.xHeight, 0),
          number('descender', 'Descender', g.descender, 0),
          number('overshoot', 'Overshoot', g.overshoot, 0),
        ];
      case 'icon':
        if (g.guide === 'badge')
          return [
            pick(
              'spot',
              'Corner',
              g.spot,
              BADGE_SPOTS.map((x) => ({ value: x.spot, label: x.label })),
            ),
            number('badge', 'Size', g.badge, 1, 20, '/24'),
            number('gap', 'Gap', g.gap, 0, 12, '/24'),
          ];
        if (g.guide === 'triangle')
          return [
            pick(
              'turn',
              'Points',
              g.turn,
              TRIANGLE_TURNS.map((x) => ({ value: x.turn, label: x.label })),
            ),
          ];
        return g.guide === 'lanes' ? [number('stroke', 'Line width', g.stroke, 0.1)] : [];
    }
  };
  return [...own(), number('inset', 'Edge space', g.inset, 0)];
}

/** One item in the panel: its name (click it for another grid), eye and −, its main settings, and More settings. */
function GridItemRows({
  item,
  name,
  last,
  width,
  height,
  picking,
  onSwap,
  onPut,
  onRemove,
}: {
  item: GridItem;
  name: string;
  last: boolean;
  width: number;
  height: number;
  picking: boolean;
  onSwap: (el: HTMLElement) => void;
  onPut: (grids: LayoutGrid[], key: string | null) => void;
  onRemove: () => void;
}) {
  const [more, setMore] = useState(false);
  const { grids, set, from } = item;
  // What a ready-made grid of two shares (colour, line, eye) follows its last one, the clearest drawn.
  const g = grids[grids.length - 1];
  const all = (patch: Partial<LayoutGrid>, field?: string) =>
    onPut(
      grids.map((x) => ({ ...x, ...patch }) as LayoutGrid),
      field ? `layout:${from}:${field}` : null,
    );
  const rows = grids.map((x, k) =>
    gridRows(x, width, height, (next, field) =>
      onPut(
        grids.map((o, j) => (j === k ? next : o)),
        field ? `layout:${from + k}:${field}` : null,
      ),
    ).map((r) => ({ ...r, key: `${k}.${r.id}`, main: set ? MAIN[set].includes(`${k}.${r.id}`) : r.id !== 'inset' })),
  );
  return (
    <div className={`mvs-layout-item${g.off ? ' is-off' : ''}${last ? ' is-last' : ''}`}>
      <div className="mvs-layout-head">
        <button
          type="button"
          className="mvs-field mvs-field--wide mvs-font-pick"
          aria-haspopup="dialog"
          aria-expanded={picking}
          aria-label={`${name}, change grid`}
          onClick={(e) => onSwap(e.currentTarget)}
        >
          <span>{name}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="m7 10 5 5 5-5" />
          </svg>
        </button>
        <button
          type="button"
          className="mvs-icon-btn"
          aria-label={g.off ? 'Show layout grid' : 'Hide layout grid'}
          aria-pressed={!g.off}
          onClick={() => all({ off: !g.off })}
        >
          <Eye off={!!g.off} />
        </button>
        <IconBtn label="Remove layout grid" d="M6 12h12" onClick={onRemove} />
      </div>
      {rows.flat().map((r) => r.main && <div key={r.key}>{r.row}</div>)}
      <Row label="Colour">
        {/* Colour and opacity side by side, laid out like a shadow's (the hex keeps its room). */}
        <div className="mvs-shadow-colour">
          <ColorField bare value={g.color} auto={false} onChange={(v) => HEX.test(v) && all({ color: toHex6(v) }, 'color')} />
          <NumberField
            value={Math.round(g.opacity * 100)}
            suffix="%"
            min={0}
            max={100}
            onChange={(v) => {
              // The fainter squares keep their share of it.
              const to = clamp(v, 0, 100) / 100;
              onPut(
                grids.map((x) => ({ ...x, opacity: x === g || !g.opacity ? to : clamp((x.opacity / g.opacity) * to, 0, 1) })),
                `layout:${from}:opacity`,
              );
            }}
          />
        </div>
      </Row>
      <button type="button" className={`mvs-grid-more${more ? ' is-open' : ''}`} aria-expanded={more} onClick={() => setMore(!more)}>
        More settings
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m10 7 5 5-5 5" />
        </svg>
      </button>
      {more && (
        <>
          {rows.map((list, k) => (
            <div key={k}>
              {rows.length > 1 && <p className="mvs-grid-part">{k ? 'Box' : 'Squares'}</p>}
              {list.map((r) => !r.main && <div key={r.key}>{r.row}</div>)}
            </div>
          ))}
          {rows.length > 1 && <p className="mvs-grid-part">Line</p>}
          <Row label="Weight">
            <NumberField value={g.weight} suffix="px" min={0.5} max={8} step={0.5} onChange={(v) => all({ weight: clamp(v, 0.5, 8) }, 'weight')} />
          </Row>
          <Row label="Line">
            <Segmented
              value={g.dashed ? 'dashed' : 'solid'}
              options={['solid', 'dashed']}
              labels={['Solid', 'Dashed']}
              onChange={(v) => all({ dashed: v === 'dashed' })}
            />
          </Row>
          <CheckRow label="Snap to grid" checked={g.snap} onChange={(snap) => all({ snap })} />
        </>
      )}
    </div>
  );
}

export function LayoutGridSection({
  list,
  width,
  height,
  px,
  kind,
  onApplyAll,
  onChange,
  onPicked,
  styles,
}: {
  styles?: GridStyleTools;
  list: LayoutGrid[];
  width: number;
  height: number;
  /** One exported pixel, in the artboard's units. */
  px: number;
  /** Icon or Logo: whose ready-made grids show first. */
  kind: StudioTool;
  onApplyAll?: (list: LayoutGrid[]) => void;
  onChange: (list: LayoutGrid[], key: string | null) => void;
  /** A grid was picked: layout grids show, if they were hidden. */
  onPicked?: () => void;
}) {
  const items = gridItems(list);
  const presets = useMemo(() => layoutPresets(width, height, px), [width, height, px]);
  // The open picker: which item it swaps (null: it adds one).
  const [picker, setPicker] = useState<{ at: PopAt; swap: number | null } | null>(null);
  const [styleMenu, setStyleMenu] = useState<{ x: number; y: number } | null>(null);
  const styleItems: MenuItem[] = styles
    ? [
        ...styles.list.map((s) => ({ label: s.name, checked: styles.linked?.id === s.id, onSelect: () => styles.onApply(s.id) })),
        { kind: 'separator' as const },
        { label: 'Create style', onSelect: styles.onCreate, disabled: !list.length || !!styles.linked },
        ...(styles.list.length
          ? [
              {
                label: 'Update style',
                onSelect: () => {},
                disabled: !list.length || !!styles.linked,
                items: styles.list.map((s) => ({ label: s.name, onSelect: () => styles.onUpdate(s.id) })),
              },
              { label: 'Delete style', onSelect: () => {}, items: styles.list.map((s) => ({ label: s.name, onSelect: () => styles.onDelete(s.id) })) },
            ]
          : []),
      ]
    : [];
  /** The artboard's grids with item `at`'s own put to `grids`. */
  const withItem = (at: number, grids: LayoutGrid[]) => items.flatMap((it, i) => (i === at ? grids : it.grids));
  /** …with a grid picked: in place of the swapped one, keeping its colour and line, or after the others. */
  const withPick = (grids: LayoutGrid[]) => {
    const old = picker?.swap !== null && picker?.swap !== undefined ? items[picker.swap] : undefined;
    if (!old) return [...list, ...grids];
    const { color, dashed, weight } = old.grids[old.grids.length - 1];
    return withItem(
      picker!.swap!,
      grids.map((g) => ({ ...g, color, dashed, weight }) as LayoutGrid),
    );
  };
  const open = (el: HTMLElement, swap: number | null) => setPicker(picker ? null : { at: besidePanel(el, 380), swap });
  return (
    <Section
      title="Layout grid"
      action={
        <span className="mvs-side-acts">
          {styles && (list.length > 0 || styles.list.length > 0) && (
            <IconBtn
              label="Layout grid styles"
              d={VAR_ICON}
              on={!!styleMenu}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setStyleMenu(styleMenu ? null : { x: r.right - 200, y: r.bottom + 4 });
              }}
            />
          )}
          <ContextMenu at={styleMenu} items={styleItems} onClose={() => setStyleMenu(null)} />
          {/* With a grid there already, "Add another" under it says what this would do. */}
          {!styles?.linked && !list.length && <IconBtn label="Add layout grid" d={PLUS} on={!!picker} onClick={(e) => open(e.currentTarget, null)} />}
        </span>
      }
    >
      {styles?.linked && (
        <div className="mvs-layout-style">
          <TypedField key={styles.linked.id} label="Layout grid style name" value={styles.linked.name} onKeep={(v) => styles.onRename(styles.linked!.id, v)} />
          <IconBtn label="Detach style" d={DETACH} onClick={styles.onDetach} />
        </div>
      )}
      {!styles?.linked &&
        items.map((item, i) => (
          <GridItemRows
            key={i}
            item={item}
            name={nameOf(item, presets)}
            last={i === items.length - 1}
            width={width}
            height={height}
            picking={picker?.swap === i}
            onSwap={(el) => open(el, i)}
            onPut={(grids, key) => onChange(withItem(i, grids), key)}
            onRemove={() => onChange(withItem(i, []), null)}
          />
        ))}
      {list.length > 0 && (!styles?.linked || onApplyAll) && (
        <div className="mvs-side-actions mvs-layout-all">
          {!styles?.linked && (
            <button type="button" className="mvs-side-btn" aria-haspopup="dialog" onClick={(e) => open(e.currentTarget, null)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                <path d={PLUS} />
              </svg>
              Add another
            </button>
          )}
          {onApplyAll && (
            // An icon set shares one grid: copy these grids to every other artboard on the page.
            <button type="button" className="mvs-side-btn" onClick={() => onApplyAll(list)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="8" height="8" rx="1.5" />
                <rect x="13" y="3" width="8" height="8" rx="1.5" />
                <rect x="3" y="13" width="8" height="8" rx="1.5" />
                <rect x="13" y="13" width="8" height="8" rx="1.5" />
              </svg>
              Use on all artboards
            </button>
          )}
        </div>
      )}
      {picker && !styles?.linked && (
        <GridPicker
          at={picker.at}
          title={picker.swap === null ? 'Add a grid' : 'Change grid'}
          kind={kind}
          current={picker.swap === null ? undefined : items[picker.swap]?.set}
          size={`${Math.round((width / px) * 100) / 100} × ${Math.round((height / px) * 100) / 100}`}
          presets={presets}
          best={bestPreset(width, height, px)}
          own={(k) => defaultLayout(k, width, undefined, px)}
          onTry={(grids) => setGridPreview(grids && withPick(grids))}
          onPick={(grids) => {
            onChange(withPick(grids), null);
            onPicked?.();
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </Section>
  );
}
