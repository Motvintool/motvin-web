'use client';

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ContextMenu } from './MenuBar';
import { ColourPicker, ColourSwatch, HexField, PercentField, shownHex, type PaintChange } from './ColourPicker';
import { NumberField, Row, Segmented } from './EditPanel';
import { IconBtn } from './VariablesUI';
import { layerPicking, paintStop, setLayerPicking, setPaintStop, subscribePaintOpen } from './paintEditing';
import {
  DEFAULT_GRADIENT,
  GRADIENT_KINDS,
  gradientOf,
  setGradient,
  stopColourAt,
  stopOpacityAt,
  turnGradient,
  withKind,
  type Gradient,
} from '@/lib/studio/logo';
import { imageFillOf } from '@/lib/studio/imageFill';
import {
  DEFAULT_SHADER,
  madeFillAt,
  setMadeFill,
  SHADERS,
  shaderPreview,
  tileSource,
  type PatternFill,
  type ShaderFill,
  type ShaderName,
  type TileCopy,
} from '@/lib/studio/madeFill';
import { BLEND_MODES } from '@/lib/studio/paint';
import { fmt } from '@/lib/studio/pathData';
import { nameOf, attr, type SvgDoc, type SvgNode } from '@/lib/studio/svgDoc';

/** Other artboards and free layers a pattern can repeat too. */
export const OtherTiles = createContext<{ id: string; name: string; tile: () => TileCopy | null }[]>([]);

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const round3 = (v: number) => Math.round(v * 1000) / 1000;

export type PaintType = 'solid' | 'gradient' | 'pattern' | 'image' | 'video' | 'shader';
export const PAINT_TYPE_LABEL: Record<Gradient['kind'], string> = { linear: 'Linear', radial: 'Radial', angular: 'Angular', diamond: 'Diamond' };
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ');

/** What a fill (or stroke) shows and says in its row, for the kinds that aren't one colour or a gradient. */
export function madeText(doc: SvgDoc, node: SvgNode | undefined, prop: 'fill' | 'stroke'): string | null {
  const made = node && madeFillAt(doc, attr(node, prop));
  return made ? (made.kind === 'pattern' ? 'Pattern' : SHADER_LABEL[made.name]) : null;
}

const ICONS: Record<PaintType, ReactNode> = {
  solid: <rect x="8" y="8" width="8" height="8" rx="1.5" fill="currentColor" stroke="none" />,
  gradient: (
    <g fill="currentColor" stroke="none">
      {[8, 12, 16].flatMap((y, i) => [8, 12, 16].map((x, k) => <circle key={`${x}${y}`} cx={x} cy={y} r={1.5 - (i + k) * 0.25} />))}
    </g>
  ),
  pattern: (
    <g fill="currentColor" stroke="none">
      {[
        [9, 9],
        [15, 9],
        [9, 15],
        [15, 15],
      ].map(([x, y]) => (
        <path key={`${x}${y}`} d={`M${x} ${y - 2.2}l2.2 2.2-2.2 2.2-2.2-2.2z`} />
      ))}
    </g>
  ),
  image: <path d="m5 16 4-4 3 3 3-3 4 4M15.5 8.5h.01" />,
  video: <path d="M10.2 9v6l5-3z" fill="currentColor" />,
  shader: <path d="M5 14c2.5-4 4.5-4 7 0s4.5 4 7 0M5 9.500c2.5-3 4.5-3 7 0s4.5 3 7 0" />,
};
const LABELS: Record<PaintType, string> = { solid: 'Solid', gradient: 'Gradient', pattern: 'Pattern', image: 'Image', video: 'Video', shader: 'Shader' };

/** What a paint is made of, as Figma's row of icons, with its blend mode (and contrast check) at the end. */
export function PaintTypes({
  value,
  kinds,
  onChange,
  blend,
  onBlend,
  extra,
}: {
  value: PaintType;
  kinds: PaintType[];
  onChange: (v: PaintType) => void;
  blend?: string;
  onBlend?: (mode: string) => void;
  extra?: ReactNode;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const mode = blend || 'normal';
  return (
    <div className="mvs-paint-types">
      <div role="radiogroup" aria-label="Paint type">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={k === value}
            aria-label={LABELS[k]}
            title={LABELS[k]}
            className={`mvs-icon-btn${k === value ? ' is-on' : ''}`}
            // (A video leaves a picture: it can be chosen again.)
            onClick={() => (k !== value || k === 'video') && onChange(k)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="4" width="16" height="16" rx="3.5" />
              {ICONS[k]}
            </svg>
          </button>
        ))}
      </div>
      {extra}
      {onBlend && (
        <button
          type="button"
          className={`mvs-icon-btn${mode !== 'normal' ? ' is-on' : ''}`}
          aria-label={`Blend mode: ${title(mode)}`}
          title={`Blend mode: ${title(mode)}`}
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 4.500c3 3.5 5 6 5 8.800a5 5 0 0 1-10 0c0-2.8 2-5.3 5-8.800z" />
            {mode !== 'normal' && <path d="M7.2 13h9.600a4.8 4.8 0 0 1-9.6 0z" fill="currentColor" stroke="none" />}
          </svg>
        </button>
      )}
      <ContextMenu
        at={menu}
        items={BLEND_MODES.map((m) => ({ label: title(m), checked: m === mode, onSelect: () => onBlend?.(m) }))}
        onClose={() => setMenu(null)}
      />
    </div>
  );
}

/** A dropdown field. */
function Pick({ label, value, items, onPick }: { label: string; value: string; items: { v: string; label: string }[]; onPick: (v: string) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        type="button"
        className="mvs-field mvs-font-pick mvs-fill-pick"
        aria-haspopup="menu"
        aria-expanded={!!menu}
        aria-label={label}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        <span>{items.find((i) => i.v === value)?.label ?? value}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>
      <ContextMenu
        at={menu}
        items={items.map((i) => ({ label: i.label, checked: i.v === value, onSelect: () => onPick(i.v) }))}
        onClose={() => setMenu(null)}
      />
    </>
  );
}

/** Where the stops sit, as a CSS gradient for the bar (left to right, whatever the kind). */
const stopsCss = (stops: Gradient['stops']) =>
  `linear-gradient(90deg, ${[...stops]
    .sort((a, b) => a.offset - b.offset)
    .map(
      (s) => `${(s.opacity ?? 1) < 1 ? `color-mix(in srgb, ${s.color} ${fmt((s.opacity ?? 1) * 100, 1)}%, transparent)` : s.color} ${fmt(s.offset * 100, 2)}%`,
    )
    .join(', ')})`;

/**
 * A gradient's settings, laid out like Figma's: its kind, flip and rotate; a tall bar with a marker per stop (drag it
 * along, click the bar to add one in the colour there, Delete removes the picked one, arrow keys move it); and the
 * stops as rows (position, colour, opacity, remove), at least two.
 */
export function GradientSettings({
  grad,
  onChange,
  slot = (_i, field) => field,
}: {
  grad: Gradient;
  onChange: (g: Gradient, key: string | null) => void;
  /** Wraps a stop's colour (to link it to a variable). */
  slot?: (index: number, field: ReactNode) => ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const picked = useSyncExternalStore(subscribePaintOpen, paintStop, () => 0);
  const on = Math.min(picked, grad.stops.length - 1);
  const put = (stops: Gradient['stops'], key: string | null) => onChange({ ...grad, stops }, key);
  const edit = (i: number, change: Partial<Gradient['stops'][number]>, key: string | null) =>
    put(
      grad.stops.map((s, k) => (k === i ? { ...s, ...change } : s)),
      key,
    );
  const at = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
  };
  const remove = (i: number) => {
    if (grad.stops.length <= 2) return;
    put(
      grad.stops.filter((_, k) => k !== i),
      null,
    );
    setPaintStop(Math.max(0, i - 1));
  };
  const add = (offset: number) => {
    const t = round3(offset);
    const op = stopOpacityAt(grad.stops, t);
    const fresh = { offset: t, color: stopColourAt(grad.stops, t), ...(op < 1 ? { opacity: round3(op) } : {}) };
    const next = [...grad.stops, fresh].sort((a, b) => a.offset - b.offset);
    put(next, null);
    setPaintStop(next.indexOf(fresh));
  };
  // + adds one in the middle of the widest gap.
  const addInGap = () => {
    const o = grad.stops.map((s) => s.offset).sort((a, b) => a - b);
    let best = [0, 1];
    for (let i = 1; i < o.length; i++) if (i === 1 || o[i] - o[i - 1] > best[1] - best[0]) best = [o[i - 1], o[i]];
    add((best[0] + best[1]) / 2);
  };
  const order = grad.stops.map((s, i) => ({ s, i })).sort((a, b) => a.s.offset - b.s.offset);
  return (
    <div className="mvs-grad">
      <div className="mvs-grad-head">
        <Pick
          label="Gradient type"
          value={grad.kind}
          items={GRADIENT_KINDS.map((k) => ({ v: k, label: PAINT_TYPE_LABEL[k] }))}
          onPick={(k) => k !== grad.kind && onChange(withKind(grad, k as Gradient['kind']), null)}
        />
        <i />
        <IconBtn
          label="Flip gradient"
          d="M7 7h11l-3-3M17 17H6l3 3"
          onClick={() =>
            put(
              grad.stops.map((s) => ({ ...s, offset: round3(1 - s.offset) })),
              null,
            )
          }
        />
        <IconBtn label="Rotate gradient 90°" d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" onClick={() => onChange(turnGradient(grad), null)} />
      </div>
      <div
        ref={bar}
        className="mvs-grad-bar"
        tabIndex={0}
        role="group"
        aria-label="Gradient stops"
        style={{ background: `${stopsCss(grad.stops)}, var(--mvs-checker)` }}
        onPointerDown={(e) => {
          if (e.button !== 0 || e.target !== e.currentTarget) return;
          // (Letters being typed keep their caret.)
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
          add(at(e.clientX));
        }}
        onKeyDown={(e) => {
          // The picked stop, not the picked shape: the app never sees these keys.
          if (e.key === 'Delete' || e.key === 'Backspace') remove(on);
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
            edit(on, { offset: round3(clamp(grad.stops[on].offset + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.1 : 0.01), 0, 1)) }, `stop-${on}`);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {grad.stops.map((s, i) => (
          <span
            key={i}
            className={`mvs-grad-stop${on === i ? ' is-on' : ''}`}
            style={{ left: `${s.offset * 100}%` }}
            aria-label={`Stop at ${Math.round(s.offset * 100)}%`}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              bar.current?.focus({ preventScroll: true });
              setPaintStop(i);
              drag.current = i;
            }}
            onPointerMove={(e) => drag.current === i && edit(i, { offset: round3(at(e.clientX)) }, `stop-${i}`)}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
          >
            <i style={{ background: s.color }} />
          </span>
        ))}
      </div>
      <div className="mvs-grad-title">
        <span>Stops</span>
        <IconBtn label="Add gradient stop" d="M12 5v14M5 12h14" onClick={addInGap} />
      </div>
      {order.map(({ s, i }) => (
        <div className={`mvs-grad-row${on === i ? ' is-on' : ''}`} key={i} onPointerDown={() => setPaintStop(i)} onFocus={() => setPaintStop(i)}>
          <span className="mvs-grad-pos">
            <PercentField alpha={s.offset} label="Position" onChange={(v, key) => edit(i, { offset: v }, key && `stop-${i}`)} />
          </span>
          {slot(
            i,
            <span className="mvs-grad-colour">
              <ColourSwatch
                value={s.color}
                alpha={s.opacity ?? 1}
                label="Pick colour"
                onChange={(n, key) =>
                  edit(
                    i,
                    { ...(n.hex ? { color: n.hex, var: undefined } : {}), ...(n.alpha !== undefined ? { opacity: n.alpha < 1 ? n.alpha : undefined } : {}) },
                    key && `stop-colour-${i}`,
                  )
                }
              />
              <HexField
                hex={shownHex(s.color)}
                onChange={(hex, a) => edit(i, { color: hex, var: undefined, ...(a !== undefined ? { opacity: a < 1 ? a : undefined } : {}) }, null)}
              />
              <PercentField alpha={s.opacity ?? 1} onChange={(v, key) => edit(i, { opacity: v < 1 ? v : undefined }, key && `stop-op-${i}`)} />
            </span>,
          )}
          <button
            type="button"
            className="mvs-icon-btn mvs-edge-btn"
            aria-label="Remove gradient stop"
            disabled={grad.stops.length <= 2}
            onClick={() => remove(i)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M5 12h14" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
}

/** A whole gradient to edit (a colour style's). */
export function GradientEditor({ grad, onChange, onSolid }: { grad: Gradient; onChange: (g: Gradient) => void; onSolid: () => void }) {
  return (
    <>
      <PaintTypes value="gradient" kinds={['solid', 'gradient']} onChange={(v) => v === 'solid' && onSolid()} />
      <GradientSettings grad={grad} onChange={(g) => onChange(g)} />
    </>
  );
}

const SHADER_LABEL: Record<ShaderName, string> = {
  mesh: 'Mesh gradient',
  grain: 'Grain gradient',
  clouds: 'Clouds',
  marble: 'Marble',
  waves: 'Waves',
  halftone: 'Halftone',
};

function Range({ label, value, onChange }: { label: string; value: number; onChange: (v: number, key: string) => void }) {
  return (
    <Row label={label}>
      <NumberField value={Math.round(value)} min={0} max={100} onChange={(v) => onChange(v, `shader-${label}`)} />
      <input
        type="range"
        className="mvs-range"
        min={0}
        max={100}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value), `shader-${label}`)}
      />
    </Row>
  );
}

function ShaderSettings({ fill, onChange }: { fill: ShaderFill; onChange: (f: ShaderFill, key: string | null) => void }) {
  const colour = (i: number, hex: string, key: string | null) =>
    onChange({ ...fill, colors: fill.colors.map((c, k) => (k === i ? hex.slice(0, 7) : c)) }, key && `shader-colour-${i}`);
  // (A halftone is dots of one colour on another.)
  const most = fill.name === 'halftone' ? 2 : 6;
  return (
    <>
      <div className="mvs-shader-list" role="radiogroup" aria-label="Shader">
        {SHADERS.map((name) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={name === fill.name}
            title={SHADER_LABEL[name]}
            className={name === fill.name ? 'is-on' : ''}
            onClick={() => name !== fill.name && onChange({ ...fill, name }, null)}
          >
            <i style={{ background: shaderPreview({ ...fill, name }) }} />
            <span>{SHADER_LABEL[name].split(' ')[0]}</span>
          </button>
        ))}
      </div>
      <Range label="Scale" value={fill.scale} onChange={(scale, key) => onChange({ ...fill, scale }, key)} />
      <Range
        label={
          fill.name === 'halftone'
            ? 'Dot size'
            : fill.name === 'waves'
              ? 'Height'
              : fill.name === 'mesh'
                ? 'Blur'
                : fill.name === 'grain'
                  ? 'Grain'
                  : 'Contrast'
        }
        value={fill.amount}
        onChange={(amount, key) => onChange({ ...fill, amount }, key)}
      />
      <div className="mvs-grad-title">
        <span>Colours</span>
        <span className="mvs-side-acts">
          <IconBtn
            label="Another look"
            d="M4 7h3l10 10h3M4 17h3l3-3M14 10l3-3h3M18 5l2 2-2 2M18 15l2 2-2 2"
            onClick={() => onChange({ ...fill, seed: (fill.seed % 9999) + 1 }, null)}
          />
          {fill.colors.length < most && (
            <IconBtn label="Add colour" d="M12 5v14M5 12h14" onClick={() => onChange({ ...fill, colors: [...fill.colors, '#ffffff'] }, null)} />
          )}
        </span>
      </div>
      {fill.colors.slice(0, most).map((c, i) => (
        <div className="mvs-grad-row" key={i}>
          <span className="mvs-grad-colour">
            <ColourSwatch value={c} label="Pick colour" onChange={(n, key) => n.hex && colour(i, n.hex, key)} />
            <HexField hex={c} onChange={(hex) => colour(i, hex, null)} />
          </span>
          <button
            type="button"
            className="mvs-icon-btn mvs-edge-btn"
            aria-label="Remove colour"
            disabled={fill.colors.length <= 2}
            onClick={() => onChange({ ...fill, colors: fill.colors.filter((_, k) => k !== i) }, null)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M5 12h14" />
            </svg>
          </button>
        </div>
      ))}
    </>
  );
}

const NEW_PATTERN: PatternFill = { kind: 'pattern', key: '', tile: 'grid', scale: 1, gap: [0, 0], align: [0, 0] };

function PatternSettings({
  doc,
  fill,
  sources,
  onSource,
  onChange,
}: {
  doc: SvgDoc;
  fill: PatternFill | null;
  /** The layers it can repeat. */
  sources: { id: number | string; name: string }[];
  onSource: (id: number | string) => void;
  onChange: (f: PatternFill, key: string | null) => void;
}) {
  const picking = useSyncExternalStore(subscribePaintOpen, layerPicking, (): ReturnType<typeof layerPicking> => null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const layer = fill && tileSource(doc, fill.key);
  const ref = useRef(onSource);
  useEffect(() => {
    ref.current = onSource;
  });
  useEffect(() => () => setLayerPicking(null), []);
  const start = () => setLayerPicking((id) => ref.current(id));
  // A new pattern starts by asking for its layer, like Figma's.
  useEffect(() => {
    if (!fill) setLayerPicking((id) => ref.current(id));
  }, [fill]);
  return (
    <>
      <div className="mvs-pattern-source">
        <button type="button" className={`mvs-side-btn${picking ? ' is-on' : ''}`} onClick={() => (picking ? setLayerPicking(null) : start())}>
          {picking
            ? 'Click a layer on the canvas'
            : layer
              ? (nameOf(layer) ?? 'Layer')
              : fill
                ? fill.key
                  ? 'Layer deleted: choose another'
                  : 'Choose another layer'
                : 'Choose on canvas'}
        </button>
        <button
          type="button"
          className="mvs-side-btn"
          disabled={!sources.length}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
          }}
        >
          From list
        </button>
        <ContextMenu
          at={menu}
          items={sources.map((s) => ({ label: s.name, checked: layer?.id === s.id, onSelect: () => onSource(s.id) }))}
          onClose={() => setMenu(null)}
        />
      </div>
      {!fill && <p className="mvs-side-hint">{sources.length ? 'Choose the layer to repeat.' : 'Draw another layer first: a pattern repeats it.'}</p>}
      {fill && (
        <>
          <Row label="Tile">
            <Segmented
              value={fill.tile}
              options={['grid', 'rows', 'columns']}
              labels={['Grid', 'Brick', 'Drop']}
              onChange={(v) => onChange({ ...fill, tile: v as PatternFill['tile'] }, null)}
            />
          </Row>
          <Row label="Scale">
            <NumberField
              value={Math.round(fill.scale * 100)}
              suffix="%"
              min={1}
              max={1000}
              step={5}
              onChange={(v) => onChange({ ...fill, scale: clamp(v, 1, 1000) / 100 }, 'pattern-scale')}
            />
          </Row>
          <Row label="Spacing">
            {[0, 1].map((i) => (
              <NumberField
                key={i}
                value={Math.round(fill.gap[i] * 100)}
                suffix={i ? 'Y %' : 'X %'}
                min={-90}
                max={1000}
                step={5}
                onChange={(v) => onChange({ ...fill, gap: (i ? [fill.gap[0], v / 100] : [v / 100, fill.gap[1]]) as [number, number] }, `pattern-gap-${i}`)}
              />
            ))}
          </Row>
          <Row label="Align">
            <div className="mvs-align-dots" role="radiogroup" aria-label="Alignment">
              {[0, 0.5, 1].flatMap((y) =>
                [0, 0.5, 1].map((x) => {
                  const on = fill.align[0] === x && fill.align[1] === y;
                  return (
                    <button
                      key={`${x}${y}`}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={`${['Left', 'Centre', 'Right'][x * 2]}, ${['top', 'middle', 'bottom'][y * 2]}`}
                      className={on ? 'is-on' : ''}
                      onClick={() => onChange({ ...fill, align: [x, y] }, null)}
                    />
                  );
                }),
              )}
            </div>
          </Row>
        </>
      )}
    </>
  );
}

/**
 * Everything in a fill's (or stroke's) card for each of its kinds. What it's on (a shape, a fill of a stack, some
 * letters) reads as `node` and is changed through `edit`.
 */
export function FillBody({
  doc,
  node,
  prop = 'fill',
  value,
  alpha,
  onColour,
  auto,
  edit,
  blend,
  onBlend,
  onPicture,
  onVideo,
  picture,
  slot,
  self,
}: {
  doc: SvgDoc;
  node: SvgNode | undefined;
  prop?: 'fill' | 'stroke';
  /** Its colour; null when the picked things differ. */
  value: string | null;
  alpha: number;
  onColour: PaintChange;
  auto?: () => void;
  edit: (fn: (source: string, ids: number[]) => string, key: string | null) => void;
  blend?: string;
  onBlend?: (mode: string) => void;
  onPicture?: () => void;
  onVideo?: () => void;
  /** A picture's settings, when it is one. */
  picture?: ReactNode;
  slot?: (grad: Gradient, index: number, field: ReactNode) => ReactNode;
  /** The shapes it paints (a pattern can't repeat them). */
  self: number[];
}) {
  const grad = gradientOf(doc, node, prop);
  const made = node ? madeFillAt(doc, attr(node, prop)) : null;
  const pic = !!picture && !!imageFillOf(doc, node);
  // Pattern was picked, but not yet the layer it repeats.
  const [asking, setAsking] = useState(false);
  const [contrast, setContrast] = useState(false);
  const type: PaintType = asking ? 'pattern' : grad ? 'gradient' : made ? made.kind : pic ? 'image' : 'solid';
  const colour = grad ? grad.stops[0].color : made?.kind === 'shader' ? made.colors[0] : value && value[0] === '#' ? value.slice(0, 7) : null;
  const kinds: PaintType[] = ['solid', 'gradient', 'pattern', ...(onPicture ? (['image'] as const) : []), ...(onVideo ? (['video'] as const) : []), 'shader'];
  const others = useContext(OtherTiles);
  const sources: { id: number | string; name: string }[] = doc.nodes
    .filter((n) => n.parent === doc.root?.id && n.tag !== 'defs' && !self.some((s) => within(doc, s, n.id)) && (doc.shapes.includes(n) || n.tag === 'g'))
    .reverse()
    .map((n) => ({ id: n.id, name: nameOf(n) ?? title(n.tag) }));
  sources.push(...others.map((o) => ({ id: o.id, name: o.name })));
  const pick = (t: PaintType) => {
    setAsking(t === 'pattern');
    if (t === 'pattern') return;
    if (t === 'image') return onPicture?.();
    if (t === 'video') return onVideo?.();
    const first = colour ?? '#8b7bff';
    if (t === 'solid') onColour({ hex: made?.kind === 'pattern' || pic ? '#d9d9d9' : (colour ?? '#d9d9d9') }, null);
    if (t === 'gradient')
      edit((src, ids) => setGradient(src, ids, { ...DEFAULT_GRADIENT, stops: [{ offset: 0, color: first }, DEFAULT_GRADIENT.stops[1]] }, prop), null);
    if (t === 'shader')
      edit(
        (src, ids) =>
          setMadeFill(
            src,
            ids,
            { ...DEFAULT_SHADER, colors: colour ? [colour, ...DEFAULT_SHADER.colors.filter((c) => c !== colour)].slice(0, 4) : DEFAULT_SHADER.colors },
            prop,
          ),
        null,
      );
  };
  return (
    <div className="mvs-fill-body">
      <PaintTypes
        value={type}
        kinds={kinds}
        onChange={pick}
        blend={blend}
        onBlend={onBlend}
        extra={
          type === 'solid' && (
            <button
              type="button"
              className={`mvs-icon-btn mvs-contrast-btn${contrast ? ' is-on' : ''}`}
              aria-label="Check contrast"
              title="Check contrast"
              aria-pressed={contrast}
              onClick={() => setContrast(!contrast)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <circle cx="12" cy="12" r="7.5" />
                <path d="M12 4.500a7.5 7.5 0 0 1 0 15z" fill="currentColor" stroke="none" />
              </svg>
            </button>
          )
        }
      />
      {type === 'gradient' && grad && (
        <GradientSettings
          grad={grad}
          onChange={(g, key) => edit((src, ids) => setGradient(src, ids, g, prop), key && `grad:${prop}:${key}`)}
          slot={slot && ((i, field) => slot(grad, i, field))}
        />
      )}
      {type === 'shader' && made?.kind === 'shader' && (
        <ShaderSettings fill={made} onChange={(f, key) => edit((src, ids) => setMadeFill(src, ids, f, prop), key && `${prop}:${key}`)} />
      )}
      {type === 'pattern' && (
        <PatternSettings
          doc={doc}
          fill={made?.kind === 'pattern' ? made : null}
          sources={sources}
          onSource={(id) => {
            // The whole layer it sits in, and never the shape itself.
            const top = typeof id === 'string' ? (others.find((o) => o.id === id)?.tile() ?? null) : topLayer(doc, id);
            if (top === null || (typeof top === 'number' && self.some((s) => within(doc, s, top)))) return;
            setLayerPicking(null);
            setAsking(false);
            edit((src, ids) => setMadeFill(src, ids, made?.kind === 'pattern' ? made : NEW_PATTERN, prop, top), null);
          }}
          onChange={(f, key) => edit((src, ids) => setMadeFill(src, ids, f, prop), key && `${prop}:${key}`)}
        />
      )}
      {type === 'image' && picture}
      {type === 'solid' && <ColourPicker value={value} alpha={alpha} auto={auto} onChange={onColour} contrast={contrast} />}
      {type !== 'solid' && type !== 'image' && !asking && (
        <Row label="Opacity">
          <NumberField
            value={Math.round(alpha * 100)}
            suffix="%"
            min={0}
            max={100}
            step={1}
            onChange={(v) => onColour({ alpha: clamp(v, 0, 100) / 100 }, 'alpha')}
          />
          <input
            type="range"
            className="mvs-range"
            min={0}
            max={100}
            value={Math.round(alpha * 100)}
            aria-label="Opacity"
            onChange={(e) => onColour({ alpha: Number(e.target.value) / 100 }, 'alpha')}
          />
        </Row>
      )}
    </div>
  );
}

const within = (doc: SvgDoc, id: number, group: number): boolean => {
  for (let n: number | null = id; n !== null && doc.nodes[n]; n = doc.nodes[n].parent) if (n === group) return true;
  return false;
};
function topLayer(doc: SvgDoc, id: number): number | null {
  let n = doc.nodes[id];
  while (n && n.parent !== null && n.parent !== doc.root?.id) n = doc.nodes[n.parent];
  return n && n.parent !== null ? n.id : null;
}

/** A video for a fill: its frame is chosen here and becomes a picture (a drawing can't play one). */
export function VideoFrame({ file, onUse, onClose }: { file: File; onUse: (picture: Blob) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState('');
  const [time, setTime] = useState({ at: 0, all: 0 });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const u = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address exists only here, and goes with the card
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  return (
    <div className="mvs-video-frame" role="dialog" aria-label="Choose a frame">
      <div>
        <h3>Choose a frame</h3>
        {failed ? (
          <p className="mvs-side-hint">This video can’t be played here. Try an MP4 or WebM file.</p>
        ) : (
          url && (
            <video
              ref={video}
              src={url}
              muted
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (Number.isFinite(v.duration)) return setTime({ at: 0, all: v.duration });
                // A screen recording often doesn't say how long it is: going past its end finds out.
                v.ondurationchange = () => {
                  if (!Number.isFinite(v.duration)) return;
                  v.ondurationchange = null;
                  setTime({ at: 0, all: v.duration });
                  v.currentTime = 0;
                };
                v.currentTime = 1e7;
              }}
              onError={() => setFailed(true)}
            />
          )
        )}
        <input
          type="range"
          className="mvs-range"
          min={0}
          max={time.all || 1}
          step={0.01}
          value={time.at}
          disabled={failed || !time.all}
          aria-label="Time"
          onChange={(e) => {
            const at = Number(e.target.value);
            setTime({ ...time, at });
            if (video.current) video.current.currentTime = at;
          }}
        />
        <p className="mvs-side-hint">The frame becomes a picture: a drawing can’t play a video.</p>
        <div className="mvs-side-actions mvs-side-actions--row">
          <button type="button" className="mvs-side-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="mvs-side-btn is-on"
            disabled={failed || !time.all}
            onClick={() => {
              const v = video.current;
              if (!v?.videoWidth) return;
              const c = document.createElement('canvas');
              const k = Math.min(1, 2048 / Math.max(v.videoWidth, v.videoHeight));
              c.width = Math.round(v.videoWidth * k);
              c.height = Math.round(v.videoHeight * k);
              c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
              c.toBlob((b) => b && onUse(b), 'image/jpeg', 0.92);
            }}
          >
            Use this frame
          </button>
        </div>
      </div>
    </div>
  );
}

/** The solid colour behind a shape's middle: the nearest filled shape under it, else the artboard's fill, else the page. */
export function behind(doc: SvgDoc, id: number, boundsOf: (id: number) => readonly number[] | null, page: string): string {
  const b = boundsOf(id);
  const me = doc.shapes.findIndex((n) => n.id === id);
  if (b)
    for (const n of doc.shapes.slice(0, Math.max(0, me)).reverse()) {
      const fill = attr(n, 'fill');
      const under = fill && /^#[0-9a-f]{6}/i.test(fill) && attr(n, 'fill-opacity') !== '0' && attr(n, 'visibility') !== 'hidden' ? boundsOf(n.id) : null;
      const [x, y] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
      if (under && under[0] <= x && x <= under[2] && under[1] <= y && y <= under[3]) return fill!.slice(0, 7);
    }
  const own = doc.root ? attr(doc.root, 'data-mvs-fill') : undefined;
  return own && /^#[0-9a-f]{6}/i.test(own) ? own.slice(0, 7) : page;
}
