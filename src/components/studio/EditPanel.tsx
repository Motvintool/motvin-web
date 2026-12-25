'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  alignNodes,
  listColors,
  moveHandleIn,
  replaceColor,
  rotateNodes,
  selectedLayer,
  selectionBounds,
  setAttrsOn,
  setSize,
  setSelectionBox,
  type Align,
} from '@/lib/studio/edit';
import { fmt } from '@/lib/studio/pathData';
import { exportSvg } from '@/lib/studio/share';
import { shapeHandles } from '@/lib/studio/shapes';
import { attr, inherited, nodeMarkup, viewBoxOf, type SvgDoc } from '@/lib/studio/svgDoc';
import { layerNames } from './LayersPanel';
import { canRound, roundPoints } from '@/lib/studio/points';
import type { Selection } from './StudioCanvas';

/**
 * The Studio's edit panel, docked on the right: Edit changes whatever is
 * selected (or the whole icon when nothing is), Code shows it as code, Assets downloads it.
 * Every control writes through `apply`, so it all lands in undo.
 */

type Apply = (fn: (source: string) => string, key?: string | null) => void;

type Props = {
  doc: SvgDoc;
  selection: Selection;
  apply: Apply;
  onCopy: (text: string, message: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onConvert: () => void;
  /** The editable SVG source (Inspect → Source). */
  sourceView: ReactNode;
  /** Export code (Code → Code). */
  codeView: ReactNode;
  /** Downloads (the Assets tab in Edit mode). */
  assetsView: ReactNode;
  mode: PanelMode;
  /** Several icons (artboards) picked: the panel lays them out instead, like Figma's frame selection. */
  icons?: IconsGroup | null;
  /** The open icon's spot on the canvas (X, Y), shown when nothing inside it is selected. */
  place?: { x: number; y: number; onPlace: (x: number, y: number) => void } | null;
};

export type IconsGroup = {
  count: number;
  /** The box around them all, in icon pixels. */
  box: { x: number; y: number; w: number; h: number };
  onAlign: (how: Align) => void;
  onDistribute: (axis: 'h' | 'v') => void;
  onTidy: () => void;
  onPlace: (x: number, y: number) => void;
  /** Each icon's own size (the first one's, with Mixed when they differ); setting it resizes them all. */
  size: { w: number; h: number; mixedW: boolean; mixedH: boolean };
  onResize: (w: number | null, h: number | null) => void;
};

const MIXED = 'Mixed';
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const toHex6 = (v: string) => (v.length === 4 ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : v);

export type PanelMode = 'edit' | 'code';

export function EditPanel(props: Props) {
  // Edit mode keeps its tabs: Edit (the controls) and Assets (downloads). Code mode shows the code views.
  const [tab, setTab] = useState<'edit' | 'assets'>('edit');
  if (props.mode === 'code') {
    return (
      <aside className="mvs-side" aria-label="Code panel">
        <InspectTab {...props} />
      </aside>
    );
  }
  return (
    <aside className="mvs-side" aria-label="Edit panel">
      <div className="mvs-side-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'edit'} className={tab === 'edit' ? 'is-on' : ''} onClick={() => setTab('edit')}>
          Edit
        </button>
        <button type="button" role="tab" aria-selected={tab === 'assets'} className={tab === 'assets' ? 'is-on' : ''} onClick={() => setTab('assets')}>
          Assets
        </button>
      </div>
      {tab === 'edit' ? props.icons ? <IconsTab group={props.icons} /> : <EditTab {...props} /> : <div className="mvs-side-body">{props.assetsView}</div>}
    </aside>
  );
}

/** Edit / Code as icons on a grey track, like Figma's mode buttons; lives in the bottom tool bar. */
export function ModeSwitch({ mode, onMode }: { mode: PanelMode; onMode: (mode: PanelMode) => void }) {
  const modes: { id: PanelMode; label: string; icon: ReactNode }[] = [
    {
      id: 'edit',
      label: 'Edit',
      icon: (
        <>
          <path d="M8 3.5v13M3.5 8h13" />
          <path d="M12.9 12.2l7 2.6c.5.2.5.9 0 1.1l-2.7 1.1c-.2.1-.4.3-.5.5l-1.1 2.7c-.2.5-.9.5-1.1 0l-2.6-7c-.2-.6.4-1.2 1-1z" />
        </>
      ),
    },
    {
      id: 'code',
      label: 'Code',
      icon: (
        <path d="M8.5 7.5c-1.7 1.4-3 2.7-3.8 3.6-.4.5-.4 1.3 0 1.8.8.9 2.1 2.2 3.8 3.6M15.5 7.5c1.7 1.4 3 2.7 3.8 3.6.4.5.4 1.3 0 1.8-.8.9-2.1 2.2-3.8 3.6M13.2 5.5l-2.4 13" />
      ),
    },
  ];
  return (
    <div className="mvs-mode" role="tablist" aria-label="Panel mode">
      {modes.map((m) => (
        <button
          key={m.id}
          type="button"
          role="tab"
          aria-label={m.label}
          data-tip={m.label}
          aria-selected={mode === m.id}
          className={mode === m.id ? 'is-on' : ''}
          onClick={() => onMode(m.id)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {m.icon}
          </svg>
        </button>
      ))}
    </div>
  );
}

/* ================================================================= Edit */

function EditTab({ doc, selection, apply, onDuplicate, onDelete, onConvert, place }: Props) {
  const root = doc.root;
  const hasSel = selection.ids.length > 0;
  const targets = hasSel ? selection.ids : root ? [root.id] : [];
  const [vx, vy, vw, vh] = viewBoxOf(doc);
  const unit = vw <= 64 ? 1 : vw / 24;

  /** The value every target shares (inherited), or Mixed. */
  const shared = (name: string, fallback = ''): string => {
    const values = new Set(targets.map((id) => inherited(doc, doc.nodes[id], name) ?? fallback));
    return values.size === 1 ? [...values][0] : MIXED;
  };
  const set = (updates: Record<string, string | null>, key: string | null = null) => apply((src) => setAttrsOn(src, targets, updates), key);
  /** Icon-wide: set on the <svg> and clear the same attribute from every element, so it applies everywhere. */
  const setEverywhere = (updates: Record<string, string | null>, key: string | null = null) =>
    apply((src) => {
      const cleared = Object.fromEntries(Object.keys(updates).map((k) => [k, null]));
      return setAttrsOn(
        setAttrsOn(
          src,
          doc.shapes.map((n) => n.id),
          cleared,
        ),
        root ? [root.id] : [],
        updates,
      );
    }, key);
  const setStroke = hasSel ? set : setEverywhere;
  const colors = listColors(doc);

  const box = hasSel ? selectionBounds(doc, selection.ids) : null;
  const title = !hasSel ? 'Icon' : layerTitle(doc, selection.ids);

  // Rotation counts from the moment the selection was made, so the slider can go back to 0.
  const selKey = selection.ids.join(',');
  const [rotation, setRotation] = useState({ key: selKey, deg: 0, base: '' });
  // The corner radius being typed or scrubbed for the picked points, and the file it rounds from.
  const [round, setRound] = useState<{ key: string; base: string; out: string; r: number } | null>(null);
  const deg = rotation.key === selKey ? rotation.deg : 0;
  const rotate = (next: number) => {
    const base = rotation.key === selKey && rotation.base ? rotation.base : doc.source;
    setRotation({ key: selKey, deg: next, base });
    apply(() => rotateNodes(base, selection.ids, next), `rotate:${selKey}`);
  };

  const stroke = shared('stroke');
  const fill = shared('fill', 'black');
  const strokes = (v: string) => v !== '' && v !== 'none';
  const hasStroke = hasSel ? strokes(stroke) : doc.shapes.some((n) => strokes(inherited(doc, n, 'stroke') ?? ''));
  const hasFill = fill !== 'none';
  const opacity = shared('opacity', '1');
  const visible = shared('visibility', 'visible') !== 'hidden';

  const label = root ? (attr(root, 'aria-label') ?? '') : '';

  const sizeW = root ? parseFloat(attr(root, 'width') ?? String(vw)) || vw : vw;
  const sizeH = root ? parseFloat(attr(root, 'height') ?? String(vh)) || vh : vh;
  const align = (how: Align) => apply((src) => alignNodes(src, selection.ids, how, [vx, vy, vx + vw, vy + vh]));
  const setBox = (field: 'x' | 'y' | 'w' | 'h', value: number) => {
    if (!box) return;
    const now = { x: box[0], y: box[1], w: box[2] - box[0], h: box[3] - box[1] };
    apply((src) => setSelectionBox(src, selection.ids, { ...now, [field]: field === 'w' || field === 'h' ? Math.max(0, value) : value }), `box:${field}`);
  };

  return (
    <div className="mvs-side-body">
      {/* A heading only for a selection; with just the icon, its sections speak for themselves. */}
      {hasSel && (
        <div className="mvs-side-title">
          <span>{title}</span>
          <span className="mvs-side-tag">{selection.point ? 'Point selected' : 'Element'}</span>
        </div>
      )}

      {/* Only with shapes selected: with nothing selected there is nothing to align (like Figma). */}
      {hasSel && <AlignRow onAlign={align} />}

      <Section title="Position & size">
        {hasSel && box ? (
          <>
            <Row label="Position">
              <NumberField value={box[0]} suffix="X" onChange={(v) => setBox('x', v)} step={unit / 2} />
              <NumberField value={box[1]} suffix="Y" onChange={(v) => setBox('y', v)} step={unit / 2} />
            </Row>
            <Row label="Size">
              <NumberField value={box[2] - box[0]} suffix="W" onChange={(v) => setBox('w', v)} step={unit / 2} />
              <NumberField value={box[3] - box[1]} suffix="H" onChange={(v) => setBox('h', v)} step={unit / 2} />
            </Row>
            <Row label="Rotate">
              <NumberField value={deg} suffix="°" onChange={(v) => rotate(clamp(v, -360, 360))} step={1} />
              <input
                type="range"
                className="mvs-range"
                min={-180}
                max={180}
                step={1}
                value={deg}
                aria-label="Rotate"
                onChange={(e) => rotate(Number(e.target.value))}
              />
            </Row>
          </>
        ) : (
          <>
            {/* Where the icon sits on the canvas, like a Figma frame's X and Y. */}
            {place && (
              <Row label="Position">
                <NumberField value={place.x} suffix="X" onChange={(v) => place.onPlace(v, place.y)} step={1} />
                <NumberField value={place.y} suffix="Y" onChange={(v) => place.onPlace(place.x, v)} step={1} />
              </Row>
            )}
            {/* One size: the grid follows it (one square = one pixel), and the drawing scales to fit. */}
            <Row label="Size">
              <NumberField value={sizeW} suffix="W" min={1} max={1024} onChange={(v) => apply((src) => setSize(src, v, sizeH), 'size:w')} />
              <NumberField value={sizeH} suffix="H" min={1} max={1024} onChange={(v) => apply((src) => setSize(src, sizeW, v), 'size:h')} />
            </Row>
            <Row label="">
              <Segmented
                value={sizeW === sizeH ? String(sizeW) : ''}
                options={['16', '20', '24', '32', '48']}
                labels={['16', '20', '24', '32', '48']}
                onChange={(v) => apply((src) => setSize(src, Number(v), Number(v)))}
              />
            </Row>
          </>
        )}
      </Section>

      {!hasSel && (
        <Section title="Colours">
          {colors.length === 0 && <p className="mvs-side-hint">No colours set.</p>}
          {colors.map((c) => (
            <Row key={`${c.attr}${c.value}`} label={cap(c.attr)}>
              <ColorField value={c.count === 0 ? 'black' : c.value} onChange={(v, key) => apply((src) => replaceColor(src, c, v), key)} />
            </Row>
          ))}
        </Section>
      )}

      {selection.point &&
        (() => {
          const point = selection.point;
          const pts = selection.points?.length ? selection.points : [point];
          const handle = shapeHandles(doc.nodes[point.id]).find((h) => h.key === point.key);
          if (!handle) return null;
          const move = (axis: 0 | 1, v: number) =>
            apply((src) => moveHandleIn(src, point.id, point.key, axis === 0 ? [v, handle.at[1]] : [handle.at[0], v]), `point:${axis}`);
          // Corner radius of the picked corners, like Figma's: typed or scrubbed, each sharp corner rounds from where it started.
          const ptsKey = pts.map((p) => `${p.id}:${p.key}`).join(',');
          const live = round && round.key === ptsKey && round.out === doc.source ? round : null;
          const showRadius = live !== null || canRound(doc, pts);
          const setRadius = (v: number) => {
            const base = live?.base ?? doc.source;
            const out = v > 0 ? roundPoints(base, pts, v) : base;
            apply(() => out, `radius:${ptsKey}`);
            setRound({ key: ptsKey, base, out, r: Math.max(0, v) });
          };
          return (
            <Section title={pts.length > 1 ? `${pts.length} points` : 'Point'}>
              {pts.length === 1 && (
                <Row label="Position">
                  <NumberField value={handle.at[0]} suffix="X" step={unit / 2} onChange={(v) => move(0, v)} />
                  <NumberField value={handle.at[1]} suffix="Y" step={unit / 2} onChange={(v) => move(1, v)} />
                </Row>
              )}
              {showRadius && (
                <Row label="Radius">
                  <NumberField value={live?.r ?? 0} suffix="R" min={0} step={unit / 2} onChange={setRadius} />
                </Row>
              )}
            </Section>
          );
        })()}

      <Section
        title="Stroke"
        action={
          hasStroke ? (
            <AddRemove kind="remove" label="Remove stroke" onClick={() => setStroke({ stroke: 'none' })} />
          ) : (
            <AddRemove
              kind="add"
              label="Add stroke"
              onClick={() => setStroke({ stroke: 'currentColor', 'stroke-width': shared('stroke-width', '') === '' ? fmt(unit * 2) : null })}
            />
          )
        }
      >
        {hasStroke && (
          <>
            {hasSel && (
              <Row label="Colour">
                <ColorField value={stroke} onChange={(v, key) => set({ stroke: v }, key)} />
              </Row>
            )}
            <Row label="Width">
              <NumberField
                value={numOr(shared('stroke-width', '1'), 1)}
                mixed={shared('stroke-width', '1') === MIXED}
                min={0}
                step={unit / 4}
                onChange={(v) => setStroke({ 'stroke-width': fmt(v, 2) }, 'stroke-width')}
              />
              <input
                type="range"
                className="mvs-range"
                min={0}
                max={unit * 4}
                step={unit / 4}
                value={numOr(shared('stroke-width', '1'), 1)}
                aria-label="Stroke width"
                onChange={(e) => setStroke({ 'stroke-width': e.target.value }, 'stroke-width')}
              />
            </Row>
            <Row label="Ends">
              <Segmented
                value={shared('stroke-linecap', 'butt')}
                options={['butt', 'round', 'square']}
                labels={['Butt', 'Round', 'Square']}
                onChange={(v) => setStroke({ 'stroke-linecap': v })}
              />
            </Row>
            <Row label="Corners">
              <Segmented
                value={shared('stroke-linejoin', 'miter')}
                options={['miter', 'round', 'bevel']}
                labels={['Miter', 'Round', 'Bevel']}
                onChange={(v) => setStroke({ 'stroke-linejoin': v })}
              />
            </Row>
          </>
        )}
      </Section>

      {hasSel && (
        <Section
          title="Fill"
          action={
            hasFill ? (
              <AddRemove kind="remove" label="Remove fill" onClick={() => set({ fill: 'none' })} />
            ) : (
              <AddRemove kind="add" label="Add fill" onClick={() => set({ fill: 'currentColor' })} />
            )
          }
        >
          {hasFill && (
            <>
              <Row label="Colour">
                <ColorField value={fill} onChange={(v, key) => set({ fill: v }, key)} />
              </Row>
              <Row label="Rule">
                <Segmented
                  value={shared('fill-rule', 'nonzero')}
                  options={['nonzero', 'evenodd']}
                  labels={['Non-zero', 'Even-odd']}
                  onChange={(v) => set({ 'fill-rule': v })}
                />
              </Row>
            </>
          )}
        </Section>
      )}

      <Section title="Styles">
        <Row label="Opacity">
          <NumberField
            value={numOr(opacity, 1)}
            mixed={opacity === MIXED}
            min={0}
            max={1}
            step={0.05}
            onChange={(v) => set({ opacity: v >= 1 ? null : fmt(clamp(v, 0, 1), 2) }, 'opacity')}
          />
          <input
            type="range"
            className="mvs-range"
            min={0}
            max={1}
            step={0.05}
            value={numOr(opacity, 1)}
            aria-label="Opacity"
            onChange={(e) => set({ opacity: Number(e.target.value) >= 1 ? null : e.target.value }, 'opacity')}
          />
        </Row>
        <Row label="Visible">
          <Segmented
            value={visible ? 'yes' : 'no'}
            options={['yes', 'no']}
            labels={['Yes', 'No']}
            onChange={(v) => set({ visibility: v === 'no' ? 'hidden' : null })}
          />
        </Row>
      </Section>

      <Section title="Accessibility">
        <Row label="Label">
          <input
            key={label}
            className="mvs-field mvs-field--wide"
            defaultValue={label}
            placeholder="Decorative (hidden)"
            aria-label="Accessible label"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v === label || !root) return;
              apply((src) =>
                setAttrsOn(
                  src,
                  [root.id],
                  v ? { role: 'img', 'aria-label': v, 'aria-hidden': null } : { role: null, 'aria-label': null, 'aria-hidden': 'true' },
                ),
              );
            }}
          />
        </Row>
        <p className="mvs-side-hint">A label lets screen readers name the icon. Leave it empty for decorative icons.</p>
      </Section>

      {hasSel && (
        <Section title="Element">
          <div className="mvs-side-actions">
            <button type="button" className="mvs-side-btn" onClick={onConvert} disabled={selection.ids.every((id) => doc.nodes[id]?.tag === 'path')}>
              Convert to path
            </button>
            <button type="button" className="mvs-side-btn" onClick={onDuplicate}>
              Duplicate
            </button>
            <button type="button" className="mvs-side-btn mvs-side-btn--danger" onClick={onDelete}>
              Delete
            </button>
          </div>
        </Section>
      )}
    </div>
  );
}

/* ============================================================== Inspect */

function InspectTab(props: Props) {
  const [view, setView] = useState<'element' | 'source' | 'code'>('element');
  return (
    <>
      <div className="mvs-inspect-switch">
        <div className="mvs-seg" role="tablist" aria-label="Inspect view">
          {(['element', 'source', 'code'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'is-on' : ''} onClick={() => setView(v)}>
              {cap(v)}
            </button>
          ))}
        </div>
      </div>
      {view === 'element' && <InspectElement {...props} />}
      {view === 'source' && <div className="mvs-inspect-view">{props.sourceView}</div>}
      {view === 'code' && <div className="mvs-inspect-view">{props.codeView}</div>}
    </>
  );
}

function InspectElement({ doc, selection, onCopy }: Props) {
  const root = doc.root;
  const hasSel = selection.ids.length > 0;
  const [, , vw, vh] = viewBoxOf(doc);
  const box = hasSel ? selectionBounds(doc, selection.ids) : null;
  const first = hasSel ? doc.nodes[selection.ids[0]] : root;
  const look = (name: string) => (first ? inherited(doc, first, name) : undefined);

  const layout = box
    ? [`x: ${fmt(box[0], 2)};`, `y: ${fmt(box[1], 2)};`, `width: ${fmt(box[2] - box[0], 2)};`, `height: ${fmt(box[3] - box[1], 2)};`]
    : [
        `width: ${root ? (attr(root, 'width') ?? fmt(vw)) : fmt(vw)}px;`,
        `height: ${root ? (attr(root, 'height') ?? fmt(vh)) : fmt(vh)}px;`,
        `viewBox: 0 0 ${fmt(vw)} ${fmt(vh)};`,
      ];
  const style = ['stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'fill', 'fill-rule', 'opacity']
    .map((name) => [name, look(name)] as const)
    .filter(([, v]) => v !== undefined)
    .map(([name, v]) => `${name}: ${v};`);
  const markup = hasSel ? selection.ids.map((id) => nodeMarkup(doc.nodes[id])).join('\n') : exportSvg(doc);
  const colors = listColors(doc);

  return (
    <div className="mvs-side-body">
      <div className="mvs-side-title">
        <span>{hasSel ? layerTitle(doc, selection.ids) : 'Icon'}</span>
      </div>
      <Section title="Layout" action={<CopyBtn onClick={() => onCopy(layout.join('\n'), 'Layout copied')} />}>
        <CodeLines lines={layout} />
      </Section>
      <Section title="Style" action={<CopyBtn onClick={() => onCopy(style.join('\n'), 'Style copied')} />}>
        {style.length ? <CodeLines lines={style} /> : <p className="mvs-side-hint">No style set.</p>}
      </Section>
      <Section title={hasSel ? 'Markup' : 'SVG'} action={<CopyBtn onClick={() => onCopy(markup, 'Markup copied')} />}>
        <CodeLines lines={markup.split('\n')} wrap />
      </Section>
      <Section title="Colours">
        {colors.length === 0 && <p className="mvs-side-hint">No colours set.</p>}
        <div className="mvs-swatch-list">
          {colors.map((c) => (
            <button key={`${c.attr}${c.value}`} type="button" className="mvs-swatch-item" onClick={() => onCopy(c.value, `${c.value} copied`)}>
              <span className="mvs-swatch-dot" style={{ background: c.value === 'currentColor' ? 'var(--st-icon-ink)' : c.count === 0 ? '#000' : c.value }} />
              <span className="mvs-swatch-name">{c.value}</span>
              <span className="mvs-swatch-attr">{c.attr}</span>
            </button>
          ))}
        </div>
      </Section>
    </div>
  );
}

/* ============================================================ controls */

/** Several icons picked: align them, space them evenly or tidy them into a grid, and move them together. */
function IconsTab({ group }: { group: IconsGroup }) {
  const { box } = group;
  return (
    <div className="mvs-side-body">
      <div className="mvs-side-title">
        <span>{group.count} icons</span>
        <span className="mvs-side-tag">Artboards</span>
      </div>
      <AlignRow onAlign={group.onAlign}>
        <SpacingMenu count={group.count} onDistribute={group.onDistribute} onTidy={group.onTidy} />
      </AlignRow>
      <Section title="Position &amp; size">
        <Row label="Position">
          <NumberField value={box.x} suffix="X" onChange={(v) => group.onPlace(Math.round(v), box.y)} />
          <NumberField value={box.y} suffix="Y" onChange={(v) => group.onPlace(box.x, Math.round(v))} />
        </Row>
        {/* Like Figma's W and H for several frames: each icon gets this size. */}
        <Row label="Size">
          <NumberField value={group.size.w} mixed={group.size.mixedW} suffix="W" min={1} max={1024} onChange={(v) => group.onResize(Math.round(v), null)} />
          <NumberField value={group.size.h} mixed={group.size.mixedH} suffix="H" min={1} max={1024} onChange={(v) => group.onResize(null, Math.round(v))} />
        </Row>
        <Row label="">
          <Segmented
            value={!group.size.mixedW && !group.size.mixedH && group.size.w === group.size.h ? String(group.size.w) : ''}
            options={['16', '20', '24', '32', '48']}
            labels={['16', '20', '24', '32', '48']}
            onChange={(v) => group.onResize(Number(v), Number(v))}
          />
        </Row>
      </Section>
    </div>
  );
}

/** Figma's align row: two grouped pills of three (across, then down), with room for a spacing menu after them. */
function AlignRow({ onAlign, disabled, children }: { onAlign: (how: Align) => void; disabled?: boolean; children?: ReactNode }) {
  return (
    <div className="mvs-align2" role="group" aria-label="Align">
      {[ALIGNS.slice(0, 3), ALIGNS.slice(3)].map((part, i) => (
        <div key={i} className="mvs-align2-seg">
          {part.map((a) => (
            <button key={a.how} type="button" disabled={disabled} onClick={() => onAlign(a.how)} aria-label={a.label}>
              {a.icon}
            </button>
          ))}
        </div>
      ))}
      {children}
    </div>
  );
}

/** The button after the align pills: a menu with Tidy up and the two Distribute spacings, like Figma's. */
function SpacingMenu({ count, onDistribute, onTidy }: { count: number; onDistribute: (axis: 'h' | 'v') => void; onTidy: () => void }) {
  // Where the menu opens: under the button, right edges lined up. It floats over the page (fixed), so the
  // panel's edge never cuts it off.
  const [open, setOpen] = useState<{ top: number; right: number } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === 'scroll' || e.type === 'resize') return setOpen(null);
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
      if (e.type === 'pointerdown' && ref.current?.contains(e.target as Node)) return;
      // Esc only closes the menu; the icons stay selected.
      if (e.type === 'keydown') e.stopPropagation();
      setOpen(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  const items = [
    { label: 'Tidy up', key: '⌃⌥T', icon: SPACING_ICONS.tidy, run: onTidy, off: false },
    { label: 'Distribute vertical spacing', key: '⌃⌥V', icon: SPACING_ICONS.v, run: () => onDistribute('v'), off: count < 3 },
    { label: 'Distribute horizontal spacing', key: '⌃⌥H', icon: SPACING_ICONS.h, run: () => onDistribute('h'), off: count < 3 },
  ];
  return (
    <div className="mvs-align2-more" ref={ref}>
      <button
        type="button"
        className={open ? 'is-open' : ''}
        aria-label="Spacing and tidy up"
        aria-haspopup="menu"
        aria-expanded={!!open}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setOpen((v) => (v ? null : { top: r.bottom + 6, right: window.innerWidth - r.right }));
        }}
      >
        {SPACING_ICONS.v}
      </button>
      {open && (
        <div className="mvs-menu-pop mvs-align2-pop" role="menu" style={{ top: open.top, right: open.right }}>
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className="mvs-menu-item"
              disabled={it.off}
              onClick={() => {
                setOpen(null);
                it.run();
              }}
            >
              <span className="mvs-menu-icon">{it.icon}</span>
              <span className="mvs-menu-label">{it.label}</span>
              <kbd className="mvs-menu-kbd">{it.key}</kbd>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const SPACING_ICONS = {
  tidy: <AlignIcon d="M6.5 5h11A1.5 1.5 0 0119 6.5v11a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 17.5v-11A1.5 1.5 0 016.5 5zM8.5 9h7M8.5 12h7M8.5 15h7" />,
  v: <AlignIcon d="M5 5h14M5 19h14M9.5 11h5a1 1 0 010 2h-5a1 1 0 010-2z" />,
  h: <AlignIcon d="M5 5v14M19 5v14M11 9.5a1 1 0 012 0v5a1 1 0 01-2 0z" />,
};

export function Section({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <section className="mvs-side-section">
      <div className="mvs-side-head">
        <h3>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mvs-row">
      <span className="mvs-row-label">{label}</span>
      <div className="mvs-row-controls">{children}</div>
    </div>
  );
}

/**
 * A number box. Drag sideways on its letter to scrub the value (Shift for
 * bigger steps); type and press Enter to set it.
 */
export function NumberField({
  value,
  suffix,
  onChange,
  step = 1,
  min,
  max,
  mixed,
}: {
  value: number;
  suffix?: string;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
  mixed?: boolean;
}) {
  const shown = mixed ? MIXED : fmt(value, 2);
  const scrub = useRef<{ x: number; start: number } | null>(null);
  const limit = (v: number) => clamp(v, min ?? -Infinity, max ?? Infinity);
  const commit = (raw: string) => {
    const n = parseFloat(raw);
    if (Number.isFinite(n) && fmt(n, 2) !== shown) onChange(limit(n));
  };
  return (
    <label className="mvs-num">
      <input
        key={shown}
        className="mvs-field"
        defaultValue={shown}
        inputMode="decimal"
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const n = parseFloat(e.currentTarget.value) || 0;
            onChange(limit(n + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)));
          }
        }}
        onBlur={(e) => commit(e.target.value)}
      />
      {suffix && (
        <span
          className="mvs-num-suffix"
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            scrub.current = { x: e.clientX, start: mixed ? 0 : value };
          }}
          onPointerMove={(e) => {
            if (!scrub.current) return;
            const delta = Math.round((e.clientX - scrub.current.x) / 4) * step * (e.shiftKey ? 10 : 1);
            const next = limit(Number((scrub.current.start + delta).toFixed(4)));
            if (fmt(next, 2) !== shown) onChange(next);
          }}
          onPointerUp={() => {
            scrub.current = null;
          }}
        >
          {suffix}
        </span>
      )}
    </label>
  );
}

function ColorField({ value, onChange }: { value: string; onChange: (value: string, key: string | null) => void }) {
  const mixed = value === MIXED;
  const swatch = value === 'currentColor' || mixed ? 'var(--st-icon-ink)' : value === 'black' ? '#000' : value;
  return (
    <div className="mvs-colorfield">
      <label className="mvs-swatch mvs-swatch--small" style={{ background: swatch }}>
        <input
          type="color"
          value={HEX.test(value) ? toHex6(value) : '#0b0c0e'}
          onChange={(e) => onChange(e.target.value, 'color-pick')}
          aria-label="Pick colour"
        />
      </label>
      <input
        key={value}
        className="mvs-field mvs-field--color"
        defaultValue={value}
        spellCheck={false}
        aria-label="Colour value"
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v && v !== value && v !== MIXED) onChange(v, null);
        }}
      />
      {value !== 'currentColor' && (
        <button type="button" className="mvs-mini" onClick={() => onChange('currentColor', null)}>
          Auto
        </button>
      )}
    </div>
  );
}

export function Segmented({ value, options, labels, onChange }: { value: string; options: string[]; labels: string[]; onChange: (value: string) => void }) {
  return (
    <div className="mvs-seg" role="radiogroup">
      {options.map((o, i) => (
        <button key={o} type="button" role="radio" aria-checked={value === o} className={value === o ? 'is-on' : ''} onClick={() => value !== o && onChange(o)}>
          {labels[i]}
        </button>
      ))}
    </div>
  );
}

function AddRemove({ kind, label, onClick }: { kind: 'add' | 'remove'; label: string; onClick: () => void }) {
  return (
    <button type="button" className="mvs-icon-btn" onClick={onClick} aria-label={label}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        {kind === 'add' ? <path d="M12 5v14M5 12h14" /> : <path d="M5 12h14" />}
      </svg>
    </button>
  );
}

function CopyBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="mvs-icon-btn" onClick={onClick} aria-label="Copy">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <rect x="8" y="8" width="12" height="12" rx="2.5" />
        <path d="M16 4H6.5A2.5 2.5 0 004 6.5V16" />
      </svg>
    </button>
  );
}

function CodeLines({ lines, wrap }: { lines: string[]; wrap?: boolean }) {
  return (
    <ol className={`mvs-lines mvs-mono${wrap ? ' is-wrap' : ''}`}>
      {lines.map((line, i) => {
        // "name: value;" lines get a soft colour for the name, like a code editor.
        const m = /^([\w-]+)(:\s)(.*?)(;?)$/.exec(line);
        return (
          <li key={i}>
            {m ? (
              <span>
                <span className="mvs-tok-prop">{m[1]}</span>
                <span className="mvs-tok-punct">{m[2]}</span>
                <span className="mvs-tok-value">{m[3]}</span>
                <span className="mvs-tok-punct">{m[4]}</span>
              </span>
            ) : (
              line
            )}
          </li>
        );
      })}
    </ol>
  );
}

/* --------------------------------------------------------------- helpers */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const numOr = (v: string, fallback: number) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
};

function AlignIcon({ d }: { d: string }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

const ALIGNS: { how: Align; label: string; icon: ReactNode }[] = [
  { how: 'left', label: 'Align left', icon: <AlignIcon d="M5 5v14M10.5 9.5h7a2 2 0 012 2v1a2 2 0 01-2 2h-7a2 2 0 01-2-2v-1a2 2 0 012-2z" /> },
  { how: 'hcenter', label: 'Align centre', icon: <AlignIcon d="M12 5v4.5M12 14.5V19M8.5 9.5h7a2 2 0 012 2v1a2 2 0 01-2 2h-7a2 2 0 01-2-2v-1a2 2 0 012-2z" /> },
  { how: 'right', label: 'Align right', icon: <AlignIcon d="M19 5v14M6.5 9.5h7a2 2 0 012 2v1a2 2 0 01-2 2h-7a2 2 0 01-2-2v-1a2 2 0 012-2z" /> },
  { how: 'top', label: 'Align top', icon: <AlignIcon d="M5 5h14M11.5 8.5h1a2 2 0 012 2v7a2 2 0 01-2 2h-1a2 2 0 01-2-2v-7a2 2 0 012-2z" /> },
  { how: 'vcenter', label: 'Align middle', icon: <AlignIcon d="M5 12h4.5M14.5 12H19M11.5 6.5h1a2 2 0 012 2v7a2 2 0 01-2 2h-1a2 2 0 01-2-2v-7a2 2 0 012-2z" /> },
  { how: 'bottom', label: 'Align bottom', icon: <AlignIcon d="M5 19h14M11.5 4.5h1a2 2 0 012 2v7a2 2 0 01-2 2h-1a2 2 0 01-2-2v-7a2 2 0 012-2z" /> },
];

/** Named like the Layers panel: one shape or a whole group shows its layer name ("House"), a mix shows a count. */
function layerTitle(doc: SvgDoc, ids: number[]): string {
  const layer = selectedLayer(doc, ids);
  return layer ? (layerNames(doc).get(layer.id) ?? cap(layer.tag)) : `${ids.length} elements`;
}
