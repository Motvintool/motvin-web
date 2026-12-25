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
import { DEFAULT_GRADIENT, gradientOf, setGradient, setSpiky, spikyOf, type Gradient } from '@/lib/studio/logo';
import { addFontFile, listFonts, LOGO_FONTS, removeFont, textOf, type LogoFont, type LogoText, type TextAlign } from '@/lib/studio/text';
import { ContextMenu, type MenuItem } from './MenuBar';
import type { StudioTool } from '@/lib/studio/files';
import { STUDIO_TOOLS } from '@/lib/studio/tools';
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
  /** Logo files only: Illustrator-like tools for the picked shapes. */
  logo?: LogoTools | null;
};

export type LogoTools = {
  /** Copies spread evenly around the logo's centre (the count includes the picked shapes). */
  onRepeat: (count: number) => void;
  /** A flipped copy across the logo's centre line. */
  onMirror: (axis: 'h' | 'v') => void;
  /** A new shape grown (or shrunk, when negative) evenly all round. */
  onOffset: (by: number, corners: 'round' | 'miter') => void;
  /** The logo's saved colours. */
  swatches: string[];
  onSwatches: (list: string[]) => void;
  /** Redraws editable text with new settings (typing joins one undo step). */
  onText: (id: number, text: LogoText) => void;
  /** Create outlines: the picked text becomes plain paths. */
  onOutlineText: (ids: number[]) => void;
  /** A short message for something that couldn't be done (a font file that isn't a font). */
  onError: (message: string) => void;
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

/** The same glyphs as the home page's Create menu: a pen nib for icons, a ring and square for logos. */
const KIND_ICONS: Record<StudioTool, ReactNode> = {
  icon: (
    <>
      <path d="M12 3.5l5.6 6.2c.5.6.6 1.4.2 2.1L14 18.5h-4l-3.8-6.7c-.4-.7-.3-1.5.2-2.1z" />
      <path d="M12 3.5v7.2" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <path d="M9.5 21h5" />
    </>
  ),
  logo: (
    <>
      <circle cx="9.5" cy="9.5" r="5.5" />
      <rect x="10.5" y="10.5" width="9" height="9" rx="2" />
    </>
  ),
};

/**
 * Icon / Logo / Code, like Figma's Design / Dev buttons, in the bottom tool bar. Icon and Logo show the design panel
 * and say what the open file is (a logo is a free canvas, no pixel snapping); Code shows the code panel.
 * `onKind` is left out when the kind can't change (no saved file): then only Icon and Code show.
 */
export function ModeSwitch({
  kind,
  mode,
  onKind,
  onMode,
}: {
  kind: StudioTool;
  mode: PanelMode;
  onKind?: (kind: StudioTool) => void;
  onMode: (mode: PanelMode) => void;
}) {
  const kinds = onKind ? STUDIO_TOOLS : STUDIO_TOOLS.filter((t) => t.id === kind);
  const items: { id: string; label: string; on: boolean; icon: ReactNode; pick: () => void }[] = [
    ...kinds.map((t) => ({
      id: t.id,
      label: t.label,
      on: mode === 'edit' && kind === t.id,
      icon: KIND_ICONS[t.id],
      pick: () => {
        onMode('edit');
        onKind?.(t.id);
      },
    })),
    {
      id: 'code',
      label: 'Code',
      on: mode === 'code',
      icon: (
        <path d="M8.5 7.5c-1.7 1.4-3 2.7-3.8 3.6-.4.5-.4 1.3 0 1.8.8.9 2.1 2.2 3.8 3.6M15.5 7.5c1.7 1.4 3 2.7 3.8 3.6.4.5.4 1.3 0 1.8-.8.9-2.1 2.2-3.8 3.6M13.2 5.5l-2.4 13" />
      ),
      pick: () => onMode('code'),
    },
  ];
  return (
    <div className="mvs-mode" role="tablist" aria-label="Panel mode">
      {items.map((m) => (
        <button
          key={m.id}
          type="button"
          role="tab"
          aria-label={m.label}
          data-tip={m.label}
          aria-selected={m.on}
          className={m.on ? 'is-on' : ''}
          onClick={m.pick}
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

function EditTab({ doc, selection, apply, onDuplicate, onDelete, onConvert, place, logo }: Props) {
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

      {(() => {
        // A star or polygon keeps its point count and inner radius editable, like Illustrator's and Figma's.
        const id = selection.ids.length === 1 ? selection.ids[0] : null;
        const spec = id !== null ? spikyOf(doc.nodes[id]) : null;
        if (id === null || !spec) return null;
        return (
          <Section title={spec.kind === 'star' ? 'Star' : 'Polygon'}>
            <Row label="Points">
              <NumberField
                value={spec.count}
                min={3}
                max={60}
                step={1}
                onChange={(v) => apply((src) => setSpiky(src, id, { count: v }), `spiky:count:${id}`)}
              />
            </Row>
            {spec.kind === 'star' && (
              <Row label="Inner">
                <NumberField
                  value={Math.round(spec.ratio * 100)}
                  suffix="%"
                  min={5}
                  max={99}
                  step={1}
                  onChange={(v) => apply((src) => setSpiky(src, id, { ratio: v / 100 }), `spiky:ratio:${id}`)}
                />
              </Row>
            )}
          </Section>
        );
      })()}

      {(() => {
        // Logo text, kept editable until Create outlines, like Illustrator's type.
        const id = selection.ids.length === 1 ? selection.ids[0] : null;
        const t = id !== null ? textOf(doc.nodes[id]) : null;
        if (!logo || id === null || !t) return null;
        return <TextSection key={id} t={t} onChange={(next) => logo.onText(id, next)} onOutline={() => logo.onOutlineText([id])} onError={logo.onError} />;
      })()}

      {hasSel && logo && <LogoSection tools={logo} unit={unit} />}

      {logo && (
        <Swatches
          list={logo.swatches}
          used={colors.map((c) => c.value).filter((v) => HEX.test(v))}
          onChange={logo.onSwatches}
          onPick={hasSel ? (c, stroke) => (stroke ? set({ stroke: c }) : set({ fill: c })) : undefined}
        />
      )}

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
              {(() => {
                // Logos: a solid colour or a gradient, like Illustrator's fill types.
                const grad = gradientOf(doc, doc.nodes[selection.ids[0]], 'fill');
                if (!logo && !grad) return null;
                const solid = grad ? null : fill;
                const base: Gradient = grad ?? {
                  ...DEFAULT_GRADIENT,
                  stops:
                    solid && solid !== MIXED && solid !== 'currentColor' && solid !== 'black'
                      ? [{ offset: 0, color: solid }, DEFAULT_GRADIENT.stops[1]]
                      : DEFAULT_GRADIENT.stops,
                };
                const put = (g: Gradient | null, key: string | null = null) => apply((src) => setGradient(src, selection.ids, g, 'fill'), key);
                const stop = (i: number, color: string, key: string | null) =>
                  put({ ...base, stops: base.stops.map((st, k) => (k === i ? { ...st, color } : st)) }, key ? `grad:${i}` : null);
                return (
                  <>
                    <Row label="Type">
                      <Segmented
                        value={grad ? grad.kind : 'solid'}
                        options={['solid', 'linear', 'radial']}
                        labels={['Solid', 'Linear', 'Radial']}
                        onChange={(v) => put(v === 'solid' ? null : { ...base, kind: v as Gradient['kind'] })}
                      />
                    </Row>
                    {grad && (
                      <>
                        <Row label="From">
                          <ColorField value={grad.stops[0]?.color ?? '#000000'} onChange={(v, key) => stop(0, v, key)} />
                        </Row>
                        <Row label="To">
                          <ColorField
                            value={grad.stops[grad.stops.length - 1]?.color ?? '#ffffff'}
                            onChange={(v, key) => stop(grad.stops.length - 1, v, key)}
                          />
                        </Row>
                        {grad.kind === 'linear' && (
                          <Row label="Angle">
                            <NumberField value={grad.angle} suffix="°" step={15} onChange={(v) => put({ ...grad, angle: Math.round(v) % 360 }, 'grad:angle')} />
                          </Row>
                        )}
                      </>
                    )}
                  </>
                );
              })()}
              {!gradientOf(doc, doc.nodes[selection.ids[0]], 'fill') && (
                <Row label="Colour">
                  <ColorField value={fill} onChange={(v, key) => set({ fill: v }, key)} />
                </Row>
              )}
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

/**
 * A logo's saved colours, like Illustrator's swatches: click one to fill the picked shapes (⇧-click: stroke). Add
 * any colour, or every colour the logo already uses.
 */
function Swatches({
  list,
  used,
  onChange,
  onPick,
}: {
  list: string[];
  used: string[];
  onChange: (list: string[]) => void;
  onPick?: (color: string, stroke: boolean) => void;
}) {
  // The picker reports every move while open: one open adds one swatch, which follows the picker until it closes.
  const picking = useRef<string | null>(null);
  const add = (c: string) => {
    const color = c.toLowerCase();
    const rest = list.filter((x) => x !== picking.current && x !== color);
    picking.current = color;
    onChange([...rest, color]);
  };
  const missing = [...new Set(used.map((c) => c.toLowerCase()))].filter((c) => !list.includes(c));
  return (
    <Section
      title="Swatches"
      action={
        <label className="mvs-swatch-add" aria-label="Add swatch">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <input
            type="color"
            defaultValue="#6555dc"
            onChange={(e) => add(e.target.value)}
            onBlur={() => {
              picking.current = null;
            }}
          />
        </label>
      }
    >
      {list.length > 0 && (
        <div className="mvs-swatches">
          {list.map((c) => (
            <span key={c} className="mvs-swatch-chip">
              <button
                type="button"
                className="mvs-swatch-dot"
                style={{ background: c }}
                aria-label={`Use ${c}`}
                disabled={!onPick}
                onClick={(e) => onPick?.(c, e.shiftKey)}
              />
              <button type="button" className="mvs-swatch-x" aria-label={`Remove ${c}`} onClick={() => onChange(list.filter((x) => x !== c))}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      {missing.length > 0 && (
        <button type="button" className="mvs-side-btn" onClick={() => onChange([...list, ...missing])}>
          Add colours from logo
        </button>
      )}
      {!list.length && !missing.length && <p className="mvs-side-hint">Save your brand colours here.</p>}
    </Section>
  );
}

const ALIGN_GLYPHS: Record<TextAlign, ReactNode> = {
  left: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  center: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  right: <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
};

/**
 * Logo type settings, like Illustrator's Character panel: font (ours, or your own font files), size, letter spacing,
 * line height, alignment and slant. The words are typed on the canvas (double-click the text) or here.
 */
function TextSection({
  t,
  onChange,
  onOutline,
  onError,
}: {
  t: LogoText;
  onChange: (t: LogoText) => void;
  onOutline: () => void;
  onError: (message: string) => void;
}) {
  const [fonts, setFonts] = useState<LogoFont[]>(LOGO_FONTS);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState(t.text);
  const [seen, setSeen] = useState(t.text);
  const upload = useRef<HTMLInputElement | null>(null);
  // Typed on the canvas (or undone): show the new words, unless this box is the one being typed in.
  if (t.text !== seen) {
    setSeen(t.text);
    if (typeof document === 'undefined' || !document.activeElement?.classList.contains('mvs-text-draft')) setDraft(t.text);
  }
  useEffect(() => {
    let live = true;
    void listFonts().then((list) => live && setFonts(list));
    return () => {
      live = false;
    };
  }, []);
  const put = (patch: Partial<LogoText>) => onChange({ ...t, ...patch });
  const current = fonts.find((f) => f.id === t.font);
  const items: MenuItem[] = [
    ...fonts.map((f) => ({ label: f.label, checked: f.id === t.font, onSelect: () => put({ font: f.id }) })),
    { kind: 'separator' as const },
    { label: 'Add your own font…', onSelect: () => upload.current?.click() },
    ...(current?.own
      ? [
          {
            label: `Remove ${current.label}`,
            onSelect: () =>
              void removeFont(current.id).then(() => {
                setFonts((list) => list.filter((f) => f.id !== current.id));
                put({ font: LOGO_FONTS[1].id });
              }),
          },
        ]
      : []),
  ];
  return (
    <Section title="Text">
      <Row label="Font">
        <button
          type="button"
          className="mvs-field mvs-field--wide mvs-font-pick"
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
          }}
        >
          <span>{current?.label ?? 'Font not in this browser'}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="m7 10 5 5 5-5" />
          </svg>
        </button>
        <input
          ref={upload}
          type="file"
          accept=".otf,.ttf,.woff"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            void addFontFile(file)
              .then((f) => {
                setFonts((list) => [...list, f]);
                put({ font: f.id });
              })
              .catch((err: Error) => onError(err.message));
          }}
        />
        <ContextMenu at={menu} items={items} onClose={() => setMenu(null)} />
      </Row>
      <Row label="Text">
        <textarea
          className="mvs-field mvs-field--wide mvs-text-draft"
          rows={Math.min(4, draft.split('\n').length)}
          value={draft}
          aria-label="Text"
          onChange={(e) => {
            setDraft(e.target.value);
            if (e.target.value.trim()) put({ text: e.target.value });
          }}
        />
      </Row>
      <Row label="Size">
        <NumberField value={t.size} min={4} max={2000} step={1} onChange={(v) => put({ size: Math.max(4, Math.round(v)) })} />
        <NumberField value={t.slant} suffix="°" min={-30} max={30} step={1} onChange={(v) => put({ slant: Math.max(-30, Math.min(30, Math.round(v))) })} />
      </Row>
      <Row label="Spacing">
        <NumberField value={t.spacing} suffix="%" min={-50} max={200} step={1} onChange={(v) => put({ spacing: Math.round(v) })} />
        <NumberField value={t.leading} suffix="%" min={50} max={300} step={5} onChange={(v) => put({ leading: Math.max(50, Math.round(v)) })} />
      </Row>
      <Row label="Align">
        <div className="mvs-seg" role="radiogroup" aria-label="Text align">
          {(['left', 'center', 'right'] as TextAlign[]).map((a) => (
            <button
              key={a}
              type="button"
              role="radio"
              aria-checked={t.align === a}
              aria-label={`Align ${a}`}
              className={t.align === a ? 'is-on' : ''}
              onClick={() => put({ align: a })}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                {ALIGN_GLYPHS[a]}
              </svg>
            </button>
          ))}
        </div>
      </Row>
      <button type="button" className="mvs-side-btn" onClick={onOutline}>
        Create outlines
      </button>
      <p className="mvs-side-hint">Double-click the text to type on the canvas. Size row: size and slant. Spacing row: letters and lines.</p>
    </Section>
  );
}

/** Logo tools for the picked shapes, like Illustrator's rotate-copy, reflect-copy and Offset Path. */
function LogoSection({ tools, unit }: { tools: LogoTools; unit: number }) {
  const [count, setCount] = useState(6);
  const [by, setBy] = useState(() => Math.max(1, Math.round(unit)));
  const [corners, setCorners] = useState<'round' | 'miter'>('round');
  return (
    <Section title="Logo tools">
      <Row label="Repeat">
        <NumberField value={count} min={2} max={72} step={1} suffix="×" onChange={(v) => setCount(Math.round(v))} />
        <button type="button" className="mvs-side-btn" onClick={() => tools.onRepeat(count)}>
          Repeat
        </button>
      </Row>
      <Row label="Mirror">
        <div className="mvs-side-actions mvs-side-actions--two">
          <button type="button" className="mvs-side-btn" onClick={() => tools.onMirror('h')}>
            Left ↔ right
          </button>
          <button type="button" className="mvs-side-btn" onClick={() => tools.onMirror('v')}>
            Top ↕ bottom
          </button>
        </div>
      </Row>
      <Row label="Offset">
        <NumberField value={by} step={1} onChange={setBy} />
        <button type="button" className="mvs-side-btn" onClick={() => tools.onOffset(by, corners)} disabled={!by}>
          Offset
        </button>
      </Row>
      <Row label="Corners">
        <Segmented value={corners} options={['round', 'miter']} labels={['Round', 'Sharp']} onChange={(v) => setCorners(v as 'round' | 'miter')} />
      </Row>
      <p className="mvs-side-hint">Repeat and Mirror copy around the logo’s centre. A minus offset shrinks the shape.</p>
    </Section>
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
