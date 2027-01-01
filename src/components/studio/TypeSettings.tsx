'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Font } from 'opentype.js';
import { ContextMenu } from './MenuBar';
import { ColorField, NumberField } from './EditPanel';
import { asLetterColour, splitTints } from '@/lib/studio/letterColours';
import { useDismiss, type PopAt } from './popover';
import { IconBtn } from './VariablesUI';
import { dragByHead } from './popDrag';
import { useShownValue } from './fieldSync';
import { leadingNow } from '@/lib/studio/textKeys';
import {
  fontNow,
  layoutText,
  loadFont,
  type DecorationStyle,
  type LogoText,
  type TextAlign,
  type TextCase,
  type TextList,
  type TextWrapStyle,
} from '@/lib/studio/text';
import { featureNames, fontAxes, readAxes, writeAxes, AXIS_NAMES } from '@/lib/studio/fontTables';
import { featureOn, fontFeatures, withFeatures } from '@/lib/studio/shaping';

/**
 * Type settings, like Figma's: a card beside the panel with a live preview on top and three tabs. Basics is how the
 * paragraph is set, Details the font's own OpenType features (what this font doesn't have is dimmed), Variable its
 * axes. Pointing at a choice shows it in the preview; clicking sets it.
 */

type Patch = Partial<LogoText>;
type Look = { patch: Patch; sample?: string; wide?: boolean };

/** A font, loaded (null until it is). */
export function useFont(id: string): Font | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (fontNow(id)) return;
    let on = true;
    void loadFont(id)
      .then(() => on && tick((n) => n + 1))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [id]);
  return fontNow(id);
}

/** A text's own settings on a sample, drawn as the canvas draws them. `wide`: a paragraph, at a small size. */
export function TypePreview({ t, look, height = 96 }: { t: LogoText; look?: Look | null; height?: number }) {
  const all = { ...t, ...look?.patch };
  const font = useFont(all.font);
  const wide = !!look?.wide;
  const size = wide ? 13 : 32;
  const k = size / Math.max(1, t.size);
  const lay = useMemo(() => {
    if (!font) return null;
    const len = (v: number | undefined) => (v ? v * k : v);
    const s: LogoText = {
      ...all,
      text: look?.sample ?? 'Rag 123',
      size,
      runs: undefined,
      onPath: undefined,
      rise: 0,
      valign: 'top',
      wrap: wide ? 216 : 0,
      boxH: 0,
      items: undefined,
      indent: len(all.indent),
      paragraph: len(all.paragraph),
      decoThick: len(all.decoThick),
      decoOffset: len(all.decoOffset),
      ...(all.truncate ? { truncate: true, maxLines: 2 } : { truncate: undefined, maxLines: undefined }),
      ...(wide ? {} : { list: undefined, indent: undefined, trim: undefined, align: 'center' as const }),
    };
    return layoutText(font, s, [0, 0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `all` is made of these two
  }, [font, t, look, size, wide, k]);
  const inks = lay?.tints ? splitTints(lay.d, lay.tints) : null;
  const pad = height < 40 ? 1 : 10;
  const [w, h] = lay ? [Math.max(1, lay.width) + pad * 2, Math.max(1, lay.height) + pad * 2] : [1, 1];
  return (
    <div className="mvs-type-preview" style={{ height }} aria-hidden="true">
      {lay && (
        <svg viewBox={`${-pad} ${-pad} ${w} ${h}`} style={{ width: w, height: h, maxWidth: '100%', maxHeight: '100%' }}>
          {(look?.patch.trim !== undefined || (look && all.trim)) && wide && (
            <rect x={0} y={0} width={lay.width} height={lay.height} className="mvs-type-preview-box" />
          )}
          <path d={inks ? inks.rest : lay.d} fill="currentColor" />
          {inks?.tints.map((x, i) => (
            <path key={i} d={x.d} fill={x.hex} fillOpacity={x.alpha} />
          ))}
        </svg>
      )}
    </div>
  );
}

const G = ({ children }: { children: ReactNode }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);
export const ALIGN_GLYPHS: Record<TextAlign, ReactNode> = {
  left: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  center: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  right: <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
  justify: <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />,
};
export const SLIDERS = 'M8 4v7M8 17v3M16 4v3M16 13v7M8 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM16 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z';

export type Choice = { v: string; label: string; show: ReactNode; look?: Look; off?: boolean };

/** A row of choices as icons or letters. */
export function Choices({
  value,
  items,
  onPick,
  onLook,
  label,
}: {
  value: string;
  items: Choice[];
  onPick: (v: string) => void;
  onLook?: (l: Look | null) => void;
  label: string;
}) {
  return (
    <div className="mvs-seg" role="radiogroup" aria-label={label}>
      {items.map((x) => (
        <button
          key={x.v}
          type="button"
          role="radio"
          aria-checked={value === x.v}
          aria-label={x.label}
          title={x.label}
          disabled={x.off}
          className={value === x.v ? 'is-on' : ''}
          onPointerEnter={() => x.look && onLook?.(x.look)}
          onFocus={() => x.look && onLook?.(x.look)}
          onPointerLeave={() => onLook?.(null)}
          onBlur={() => onLook?.(null)}
          onClick={() => value !== x.v && onPick(x.v)}
        >
          {x.show}
        </button>
      ))}
    </div>
  );
}

function SetRow({ label, off, children, title }: { label: string; off?: boolean; children: ReactNode; title?: string }) {
  return (
    <div className={`mvs-row mvs-type-row${off ? ' is-off' : ''}`} title={off ? (title ?? 'Not in this font') : title}>
      <span className="mvs-row-label">{label}</span>
      <div className="mvs-row-controls">{children}</div>
    </div>
  );
}
const Head = ({ children }: { children: ReactNode }) => <h4 className="mvs-type-head">{children}</h4>;

const PARA = 'The quick brown fox jumps over the lazy dog, then runs away home';
const PARAS = 'The quick brown fox jumps over it\nThen the lazy dog runs away home';

/** The features with a row of their own; everything else a font has goes under More features. */
const KNOWN = new Set('liga clig calt dlig hlig ordn salt case cpsp lnum onum pnum tnum subs sups frac afrc zero smcp c2sc kern dnom numr sinf'.split(' '));
/** Features that are the font's own machinery, never a choice. */
const INNER = new Set('aalt ccmp locl rlig rvrn mark mkmk init medi fina isol med2 fin2 fin3 curs vert vrt2 rclt size'.split(' '));
const MORE_NAMES: Record<string, string> = {
  dnom: 'Fraction denominators',
  numr: 'Fraction numerators',
  sinf: 'Scientific inferiors',
  afrc: 'Stacked fractions',
  c2sc: 'Capitals to small caps',
  pcap: 'Petite capitals',
  c2pc: 'Capitals to petite caps',
  unic: 'Unicase',
  titl: 'Titling',
  swsh: 'Swash',
  cswh: 'Contextual swash',
  hist: 'Historical forms',
  ornm: 'Ornaments',
  nalt: 'Annotation forms',
  mgrk: 'Mathematical Greek',
  hwid: 'Half widths',
  pwid: 'Proportional widths',
  rand: 'Randomise',
};

const DECO_STYLES: { v: '' | DecorationStyle; label: string; d: string }[] = [
  { v: '', label: 'Solid', d: 'M4 12h16' },
  { v: 'dotted', label: 'Dotted', d: 'M5 12h.01M10 12h.01M15 12h.01M20 12h.01' },
  { v: 'dashed', label: 'Dashed', d: 'M4 12h3M10.5 12h3M17 12h3' },
  { v: 'wavy', label: 'Wavy', d: 'M3 12c1.5-4 3-4 4.5 0s3 4 4.5 0 3-4 4.5 0 3 4 4.5 0' },
  { v: 'double', label: 'Double', d: 'M4 9.5h16M4 14.5h16' },
];

const dash = <G><path d="M7 12h10" /></G>; // prettier-ignore
const tick = <G><path d="M6 12.5 10 16.5 18 8" /></G>; // prettier-ignore

/** A static family's weights, for the Variable tab when the font has no axes of its own. */
export type FamilyWeights = { weight: number; id: string }[];

export function TypeSettings({
  t,
  at,
  onChange,
  onClose,
  weights,
  inStyle,
  list = t.list ?? 'none',
}: {
  t: LogoText;
  at: PopAt;
  onChange: (patch: Patch) => void;
  onClose: () => void;
  weights: FamilyWeights;
  /** The kind of list the picked paragraphs are. */
  list?: TextList | 'none' | 'mixed';
  /** Editing a text style: only what a style keeps. */
  inStyle?: boolean;
}) {
  const [tab, setTab] = useState<'basics' | 'details' | 'variable'>('basics');
  const [look, setLook] = useState<Look | null>(null);
  const [decoOpen, setDecoOpen] = useState(!!(t.decoStyle || t.decoThick || t.decoOffset || t.decoColor || t.decoSkip === false));
  const [wrapMenu, setWrapMenu] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  useDismiss(ref, onClose);
  const font = useFont(t.font);
  const has = useMemo(() => (font ? fontFeatures(font) : new Set<string>()), [font]);
  const names = useMemo(() => (font ? featureNames(font) : new Map<string, string>()), [font]);
  const axes = useMemo(() => (font ? fontAxes(font) : []), [font]);
  useLayoutEffect(() => {
    // (Offset sizes leave out the pop-in's scaling.)
    const el = ref.current?.firstElementChild as HTMLElement | null | undefined;
    if (el) el.style.top = `${Math.max(8, Math.min(el.offsetTop, window.innerHeight - 8 - el.offsetHeight))}px`;
  }, []);

  /** A fixed box cuts where it's full; other text needs its Max lines (one without any, from an older file, isn't cut). */
  const fixed = !!(t.wrap && t.boxH);
  const cuts = !!t.truncate && (fixed || !!t.maxLines);
  const f = t.features;
  const set = (change: Record<string, boolean | null>) => onChange({ features: withFeatures(f, change) ?? '' });
  const withF = (change: Record<string, boolean | null>): Patch => ({ features: withFeatures(f, change) ?? '' });
  /** One feature, off or on. */
  const feature = (tag: string, label: string, sample: string) => {
    const off = !has.has(tag);
    return (
      <SetRow key={tag} label={label} off={off} title={off ? undefined : tag}>
        <Choices
          label={label}
          value={featureOn(f, tag) && !off ? 'on' : 'off'}
          items={[
            { v: 'off', label: 'Off', show: dash, off, look: { patch: withF({ [tag]: false }), sample } },
            { v: 'on', label: 'On', show: tick, off, look: { patch: withF({ [tag]: true }), sample } },
          ]}
          onLook={setLook}
          onPick={(v) => set({ [tag]: v === 'on' })}
        />
      </SetRow>
    );
  };
  /** Features where only one can be on (lining or old-style numbers). */
  const oneOf = (tags: string[]) => tags.find((x) => has.has(x) && featureOn(f, x)) ?? 'none';
  const only = (tags: string[], v: string) => Object.fromEntries(tags.map((x) => [x, x === v ? true : null]));
  const oneRow = (label: string, sample: string, tags: { v: string; label: string; show: ReactNode }[], made = false) => {
    const ids = tags.map((x) => x.v).filter((v) => v !== 'none');
    return (
      <SetRow label={label} off={!made && !ids.some((x) => has.has(x))}>
        <Choices
          label={label}
          value={made ? (ids.find((x) => featureOn(f, x)) ?? 'none') : oneOf(ids)}
          items={tags.map((x) => ({ ...x, off: !made && x.v !== 'none' && !has.has(x.v), look: { patch: withF(only(ids, x.v)), sample } }))}
          onLook={setLook}
          onPick={(v) => set(only(ids, v))}
        />
      </SetRow>
    );
  };
  const sets = [...has].filter((x) => /^ss\d\d$/.test(x)).sort();
  const variants = [...has].filter((x) => /^cv\d\d$/.test(x)).sort();
  const more = [...has].filter((x) => !KNOWN.has(x) && !INNER.has(x) && !/^(ss|cv)\d\d$/.test(x)).sort();

  const caseRow = (
    <SetRow label="Case">
      <Choices
        label="Case"
        value={t.textCase ?? 'none'}
        items={[
          { v: 'none', label: 'As typed', show: dash },
          { v: 'upper', label: 'Uppercase', show: 'AG' },
          { v: 'lower', label: 'Lowercase', show: 'ag' },
          { v: 'title', label: 'Title case', show: 'Ag' },
          { v: 'small', label: 'Small caps', show: <span className="mvs-type-sc">AG</span> },
        ].map((x) => ({ ...x, look: { patch: { textCase: x.v as TextCase }, sample: 'Rag time' } }))}
        onLook={setLook}
        onPick={(v) => onChange({ textCase: v as TextCase })}
      />
    </SetRow>
  );
  const wraps: { v: '' | TextWrapStyle; label: string }[] = [
    { v: '', label: 'Auto' },
    { v: 'balance', label: 'Balance' },
    { v: 'pretty', label: 'Pretty' },
  ];

  const basics = (
    <>
      {!inStyle && (
        <SetRow label="Alignment">
          <Choices
            label="Alignment"
            value={t.align}
            items={(['left', 'center', 'right', 'justify'] as const).map((a) => ({
              v: a,
              label: `Align ${a}`,
              show: <G>{ALIGN_GLYPHS[a]}</G>,
              look: { patch: { align: a }, sample: PARA, wide: true },
            }))}
            onLook={setLook}
            onPick={(v) => onChange({ align: v as TextAlign })}
          />
        </SetRow>
      )}
      <SetRow label="Decoration" off={!!t.onPath} title={t.onPath ? 'Not on a path' : undefined}>
        <Choices
          label="Decoration"
          value={t.decoration ?? 'none'}
          items={[
            { v: 'none', label: 'None', show: dash, look: { patch: { decoration: 'none' }, sample: 'Raggy' } },
            {
              v: 'underline',
              label: 'Underline',
              show: <G><path d="M7 4v7a5 5 0 0 0 10 0V4M6 20h12" /></G>, // prettier-ignore
              look: { patch: { decoration: 'underline' }, sample: 'Raggy' },
            },
            {
              v: 'strike',
              label: 'Strikethrough',
              show: <G><path d="M4 12h16M16.5 7.5C16 5.5 14.3 4.5 12 4.5c-2.6 0-4.5 1.3-4.5 3.5 0 1.6 1 2.7 3 4M7 16c.5 2.3 2.4 3.5 5 3.5 2.9 0 5-1.4 5-3.8 0-.7-.2-1.3-.5-1.7" /></G>, // prettier-ignore
              look: { patch: { decoration: 'strike' }, sample: 'Raggy' },
            },
          ]}
          onLook={setLook}
          onPick={(v) => onChange({ decoration: v as LogoText['decoration'] })}
        />
        <IconBtn label="More decoration settings" d={decoOpen ? 'm7 10 5 5 5-5' : 'm10 7 5 5-5 5'} on={decoOpen} onClick={() => setDecoOpen((o) => !o)} />
      </SetRow>
      {decoOpen && (
        <div className="mvs-type-sub">
          <SetRow label="Style" off={(t.decoration ?? 'none') === 'none'} title="Pick underline or strikethrough first">
            <Choices
              label="Decoration style"
              value={t.decoStyle ?? ''}
              items={DECO_STYLES.map((x) => ({
                v: x.v,
                label: x.label,
                show: <G><path d={x.d} /></G>, // prettier-ignore
                look: { patch: { decoStyle: x.v || undefined, ...(t.decoration === 'strike' ? {} : { decoration: 'underline' as const }) }, sample: 'Raggy' },
              }))}
              onLook={setLook}
              onPick={(v) => onChange({ decoStyle: (v || undefined) as DecorationStyle | undefined })}
            />
          </SetRow>
          <SetRow label="Thickness" off={(t.decoration ?? 'none') === 'none'} title="0 follows the font">
            <AutoNumber value={t.decoThick ?? 0} onChange={(v) => onChange({ decoThick: v })} />
          </SetRow>
          <SetRow label="Distance" off={t.decoration !== 'underline'} title="0 follows the font">
            <AutoNumber value={t.decoOffset ?? 0} onChange={(v) => onChange({ decoOffset: v })} />
          </SetRow>
          <SetRow label="Colour" off={(t.decoration ?? 'none') === 'none'} title="Auto is the letters’ own colour">
            <ColorField value={t.decoColor ?? 'currentColor'} onChange={(v) => onChange({ decoColor: asLetterColour(v) ?? undefined })} />
          </SetRow>
          <SetRow label="Skip letters" off={t.decoration !== 'underline'} title="The line breaks where letters cross it">
            <Choices
              label="Skip letters"
              value={t.decoSkip === false ? 'off' : 'on'}
              items={[
                { v: 'off', label: 'Off', show: dash, look: { patch: { decoSkip: false }, sample: 'Raggy' } },
                { v: 'on', label: 'On', show: tick, look: { patch: { decoSkip: true }, sample: 'Raggy' } },
              ]}
              onLook={setLook}
              onPick={(v) => onChange({ decoSkip: v === 'on' })}
            />
          </SetRow>
        </div>
      )}
      {caseRow}
      <hr className="mvs-type-rule" />
      <SetRow label="Vertical trim" off={!!t.onPath} title={t.onPath ? 'Not on a path' : undefined}>
        <Choices
          label="Vertical trim"
          value={t.trim ? 'cap' : 'none'}
          items={[
            { v: 'none', label: 'Standard', show: <G><path d="M4 4h16M4 20h16M8.5 16 12 8l3.5 8M9.6 13.5h4.8" /></G>, look: { patch: { trim: false }, sample: 'Rag time', wide: true } }, // prettier-ignore
            { v: 'cap', label: 'Cap height to baseline', show: <G><path d="M4 6.5h16M4 17.5h16M8 17.5l4-11 4 11M9.5 14h5" /></G>, look: { patch: { trim: true }, sample: 'Rag time', wide: true } }, // prettier-ignore
          ]}
          onLook={setLook}
          onPick={(v) => onChange({ trim: v === 'cap' })}
        />
      </SetRow>
      {!inStyle && (
        <SetRow label="List style" off={!!t.onPath} title={t.onPath ? 'Not on a path' : undefined}>
          <Choices
            label="List style"
            value={list}
            items={[
              { v: 'none', label: 'No list', show: dash, look: { patch: { list: undefined }, sample: 'One\nTwo\nThree', wide: true } },
              { v: 'bullet', label: 'Bulleted list', show: <G><path d="M10 6h10M10 12h10M10 18h10M5 6h.01M5 12h.01M5 18h.01" /></G>, look: { patch: { list: 'bullet' }, sample: 'One\nTwo\nThree', wide: true } }, // prettier-ignore
              { v: 'number', label: 'Numbered list', show: <G><path d="M11 6h9M11 12h9M11 18h9M4.5 5 6 4v5M4.3 14.7c.3-1.5 2.7-1.3 2.5.2-.1.9-1.6 1.8-2.5 3.1h2.7" /></G>, look: { patch: { list: 'number' }, sample: 'One\nTwo\nThree', wide: true } }, // prettier-ignore
            ]}
            onLook={setLook}
            onPick={(v) => onChange({ list: v === 'none' ? undefined : (v as 'bullet') })}
          />
        </SetRow>
      )}
      {!inStyle && !t.onPath && t.list && (
        <SetRow label="List spacing" title="Space between list items">
          <span className="mvs-type-num">
            <NumberField value={t.listGap ?? 0} min={0} onChange={(v) => onChange({ listGap: Math.max(0, v) })} />
          </span>
        </SetRow>
      )}
      <SetRow label="Paragraph spacing" off={!!t.onPath} title={t.onPath ? 'Not on a path' : 'Space after each paragraph (a new line)'}>
        <span
          className="mvs-type-num"
          onPointerEnter={() => setLook({ patch: { paragraph: t.paragraph || t.size / 2 }, sample: PARAS, wide: true })}
          onPointerLeave={() => setLook(null)}
        >
          <NumberField value={t.paragraph ?? 0} min={0} onChange={(v) => onChange({ paragraph: Math.max(0, v) })} />
        </span>
      </SetRow>
      {!inStyle && (
        <>
          <SetRow label="Truncate text" off={!!t.onPath} title={t.onPath ? 'Not on a path' : undefined}>
            <Choices
              label="Truncate text"
              value={cuts ? 'on' : 'off'}
              items={[
                { v: 'off', label: 'Show all the text', show: dash, look: { patch: { truncate: false }, sample: PARA, wide: true } },
                { v: 'on', label: 'End in … when it doesn’t fit', show: 'A…', look: { patch: { truncate: true }, sample: PARA, wide: true } },
              ]}
              onLook={setLook}
              onPick={(v) => onChange({ truncate: v === 'on', maxLines: 0 })}
            />
          </SetRow>
          {cuts && !fixed && (
            <SetRow label="Max lines" title="Lines to show before the …">
              <span className="mvs-type-num">
                <NumberField value={t.maxLines ?? 1} min={1} onChange={(v) => onChange({ maxLines: Math.max(1, Math.round(v)) })} />
              </span>
            </SetRow>
          )}
          <SetRow label="Wrap style" off={!!t.onPath} title={t.onPath ? 'Not on a path' : 'How lines break in a box'}>
            <button
              type="button"
              className="mvs-field mvs-font-pick"
              aria-haspopup="menu"
              aria-expanded={!!wrapMenu}
              aria-label="Wrap style"
              onPointerEnter={() => setLook({ patch: {}, sample: PARA, wide: true })}
              onPointerLeave={() => setLook(null)}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setWrapMenu(wrapMenu ? null : { x: r.left, y: r.bottom + 4 });
              }}
            >
              <span>{wraps.find((x) => x.v === (t.wrapStyle ?? ''))?.label}</span>
              <G>
                <path d="m7 10 5 5 5-5" />
              </G>
            </button>
            <ContextMenu
              at={wrapMenu}
              items={wraps.map((x) => ({ label: x.label, checked: x.v === (t.wrapStyle ?? ''), onSelect: () => onChange({ wrapStyle: x.v || undefined }) }))}
              onClose={() => setWrapMenu(null)}
            />
          </SetRow>
        </>
      )}
    </>
  );

  const flag = (label: string, key: 'hangPunct' | 'hangList', sample: string, off = false, title?: string) => (
    <SetRow label={label} off={off} title={title}>
      <Choices
        label={label}
        value={t[key] ? 'on' : 'off'}
        items={[
          { v: 'off', label: 'Off', show: dash, look: { patch: { [key]: false }, sample, wide: true } },
          { v: 'on', label: 'On', show: tick, look: { patch: { [key]: true }, sample, wide: true } },
        ]}
        onLook={setLook}
        onPick={(v) => onChange({ [key]: v === 'on' })}
      />
    </SetRow>
  );

  const details = (
    <>
      <Head>Indentation</Head>
      {flag('Hanging punctuation', 'hangPunct', '“The quick brown fox jumps over the lazy dog”', !!t.onPath, 'Quote marks sit outside the box')}
      {flag('Hanging lists', 'hangList', 'One\nTwo', !inStyle && !t.list, t.list || inStyle ? 'List marks sit outside the box' : 'Turn on a list first')}
      <SetRow
        label="Paragraph indent"
        off={!inStyle && (!!t.onPath || t.align !== 'left')}
        title={inStyle ? undefined : t.onPath ? 'Not on a path' : t.align !== 'left' ? 'Only for text aligned left' : 'How far in each paragraph starts'}
      >
        <span
          className="mvs-type-num"
          onPointerEnter={() => setLook({ patch: { indent: t.indent || t.size }, sample: PARAS, wide: true })}
          onPointerLeave={() => setLook(null)}
        >
          <NumberField value={t.indent ?? 0} min={0} onChange={(v) => onChange({ indent: Math.max(0, v) })} />
        </span>
      </SetRow>
      <Head>Letter case</Head>
      {caseRow}
      {feature('case', 'Case-sensitive forms', '(H-H) «A»')}
      {feature('cpsp', 'Capital spacing', 'RAGTIME')}
      <Head>Numbers</Head>
      {oneRow('Style', '0123456', [
        { v: 'none', label: 'The font’s own', show: dash },
        { v: 'lnum', label: 'Lining figures', show: '123' },
        { v: 'onum', label: 'Old-style figures', show: <span className="mvs-type-onum">123</span> },
      ])}
      {oneRow('Width', '1171 8008', [
        { v: 'none', label: 'The font’s own', show: dash },
        { v: 'pnum', label: 'Proportional', show: '11' },
        { v: 'tnum', label: 'Monospaced', show: <span className="mvs-type-tnum">11</span> },
      ])}
      {oneRow(
        'Position',
        'H2O 123',
        [
          { v: 'subs', label: 'Subscript', show: <span>x<sub>2</sub></span> }, // prettier-ignore
          { v: 'none', label: 'Normal', show: dash },
          { v: 'sups', label: 'Superscript', show: <span>x<sup>2</sup></span> }, // prettier-ignore
        ],
        true,
      )}
      {feature('frac', 'Fractions', '1/2 3/4 5/8')}
      {feature('zero', 'Slashed zero', '1000')}
      <Head>Letterforms</Head>
      <SetRow label="Ligatures" off={!has.has('liga')}>
        <Choices
          label="Ligatures"
          value={t.liga === false || !has.has('liga') ? 'off' : 'on'}
          items={[
            { v: 'off', label: 'Off', show: dash, off: !has.has('liga'), look: { patch: { liga: false }, sample: 'fi fl ffi' } },
            { v: 'on', label: 'On', show: tick, off: !has.has('liga'), look: { patch: { liga: true }, sample: 'fi fl ffi' } },
          ]}
          onLook={setLook}
          onPick={(v) => onChange({ liga: v === 'on' })}
        />
      </SetRow>
      {feature('dlig', 'Rare ligatures', 'ct st fact')}
      {feature('hlig', 'Historical ligatures', 'ct st fast')}
      {feature('calt', 'Contextual alternates', '-> 3x4 (A)')}
      {feature('ordn', 'Ordinals', '1st 2nd 3a')}
      <Head>Stylistic sets</Head>
      {feature('salt', 'Stylistic alternates', 'Rag 1234')}
      {sets.map((x) => feature(x, names.get(x) ?? `Stylistic set ${Number(x.slice(2))}`, 'Ragtime 146'))}
      {variants.length > 0 && <Head>Character variants</Head>}
      {variants.map((x) => feature(x, names.get(x) ?? `Character variant ${Number(x.slice(2))}`, 'Ragtime 146'))}
      <Head>Horizontal spacing</Head>
      <SetRow label="Kerning pairs">
        <Choices
          label="Kerning pairs"
          value={t.kern === false ? 'off' : 'on'}
          items={[
            { v: 'off', label: 'Off', show: dash, look: { patch: { kern: false }, sample: 'AVATo' } },
            { v: 'on', label: 'On', show: tick, look: { patch: { kern: true }, sample: 'AVATo' } },
          ]}
          onLook={setLook}
          onPick={(v) => onChange({ kern: v === 'on' })}
        />
      </SetRow>
      <Head>More features</Head>
      {feature('dnom', MORE_NAMES.dnom, 'Rag 123')}
      {feature('numr', MORE_NAMES.numr, 'Rag 123')}
      {feature('sinf', MORE_NAMES.sinf, 'H2O CO2')}
      {feature('c2sc', MORE_NAMES.c2sc, 'RAG time')}
      {more.map((x) => feature(x, MORE_NAMES[x] ?? x, 'Rag 123'))}
    </>
  );

  const place = readAxes(t.axes);
  const byWeight = [...weights].sort((a, b) => a.weight - b.weight);
  const at0 = Math.max(
    0,
    byWeight.findIndex((w) => w.id === t.font),
  );
  const variable = axes.length ? (
    <>
      {axes.map((a) => {
        const v = place[a.tag] ?? a.def;
        const put = (n: number) => {
          const next = Math.min(a.max, Math.max(a.min, n));
          const { [a.tag]: _own, ...rest } = place; // eslint-disable-line @typescript-eslint/no-unused-vars
          onChange({ axes: writeAxes(next === a.def ? rest : { ...place, [a.tag]: next }) ?? '' });
        };
        const step = a.max - a.min <= 2 ? 0.01 : a.max - a.min <= 40 ? 0.1 : 1;
        return (
          <div key={a.tag} className="mvs-type-axis" title={a.tag}>
            <span className="mvs-row-label">{AXIS_NAMES[a.tag] ?? a.name}</span>
            <NumberField value={v} min={a.min} max={a.max} step={step} onChange={put} />
            <input
              type="range"
              className="mvs-range"
              min={a.min}
              max={a.max}
              step={step}
              value={v}
              aria-label={AXIS_NAMES[a.tag] ?? a.name}
              onChange={(e) => put(Number(e.target.value))}
            />
          </div>
        );
      })}
      {t.axes && (
        <button type="button" className="mvs-var-lib-open" onClick={() => onChange({ axes: '' })}>
          Reset
        </button>
      )}
    </>
  ) : byWeight.length > 1 ? (
    <>
      <div className="mvs-type-axis">
        <span className="mvs-row-label">Weight</span>
        <NumberField
          value={byWeight[at0].weight}
          min={byWeight[0].weight}
          max={byWeight[byWeight.length - 1].weight}
          step={100}
          onChange={(v) => onChange({ font: [...byWeight].sort((a, b) => Math.abs(a.weight - v) - Math.abs(b.weight - v))[0].id })}
        />
        <input
          type="range"
          className="mvs-range"
          min={0}
          max={byWeight.length - 1}
          step={1}
          value={at0}
          aria-label="Weight"
          onChange={(e) => onChange({ font: byWeight[Number(e.target.value)].id })}
        />
      </div>
      <p className="mvs-side-hint">This font has {byWeight.length} fixed weights. Add a variable font file to get every step in between.</p>
    </>
  ) : (
    <p className="mvs-side-hint">This font has one weight and no variable settings. Add a variable font file to use them.</p>
  );

  return createPortal(
    <div ref={ref} className="mvs-app-portal">
      <div className="mvs-fx-pop mvs-var-pop mvs-type-pop" role="dialog" aria-label="Type settings" style={at}>
        <div className="mvs-fx-pop-head" onPointerDown={dragByHead}>
          <div className="mvs-type-tabs" role="tablist" aria-label="Type settings">
            {(['basics', 'details', 'variable'] as const).map((x) => (
              <button
                key={x}
                type="button"
                role="tab"
                aria-selected={tab === x}
                className={tab === x ? 'is-on' : ''}
                onClick={() => {
                  setTab(x);
                  setLook(null);
                }}
              >
                {x[0].toUpperCase() + x.slice(1)}
              </button>
            ))}
          </div>
          <IconBtn label="Close" d="M6 6l12 12M18 6L6 18" onClick={onClose} />
        </div>
        <div className="mvs-type-fixed">
          <TypePreview t={t} look={look} />
        </div>
        <div className="mvs-fx-pop-body mvs-type-body">{tab === 'basics' ? basics : tab === 'details' ? details : variable}</div>
      </div>
    </div>,
    document.querySelector('.mvs-app') ?? document.body,
  );
}

/** A number that reads Auto at 0 (type 0, "auto" or nothing to go back to it). */
export function AutoNumber({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const shown = value ? String(Math.round(value * 100) / 100) : 'Auto';
  const { el, steppedRef } = useShownValue(shown);
  const put = (raw: string) => {
    const n = parseFloat(raw);
    const v = Number.isFinite(n) && n > 0 ? n : 0;
    if (v !== value) onChange(v);
    return v;
  };
  return (
    <input
      ref={el}
      className="mvs-field mvs-type-num"
      defaultValue={shown}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          steppedRef.current = true;
          put(String(Math.max(0, (parseFloat(e.currentTarget.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1))));
        }
      }}
      onBlur={(e) => {
        if (!put(e.target.value)) e.target.value = 'Auto';
      }}
    />
  );
}

/** Line height, like Figma's: "Auto", a percentage ("120%"), or pixels ("24" or "24px", kept as a share of the size). */
export function LineHeight({ t, onChange }: { t: LogoText; onChange: (p: Patch) => void }) {
  const shown = t.autoLead ? 'Auto' : `${Math.round(t.leading * 100) / 100}%`;
  const { el, steppedRef } = useShownValue(shown);
  const put = (raw: string) => {
    const s = raw.trim().toLowerCase();
    if (s === shown.toLowerCase()) return true;
    if (!s || s === 'auto') {
      onChange({ autoLead: true });
      return true;
    }
    const n = parseFloat(s);
    if (!Number.isFinite(n) || n <= 0) return false;
    const pct = /%$/.test(s) ? n : (n / t.size) * 100;
    onChange({ leading: Math.round(pct * 100) / 100, autoLead: false });
    return true;
  };
  return (
    <label className="mvs-num" title="Line height: Auto, 120% or 24px">
      <input
        ref={el}
        className="mvs-field mvs-type-lead"
        defaultValue={shown}
        aria-label="Line height"
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            steppedRef.current = true;
            // From Auto, the steps start at what Auto comes to.
            onChange({ leading: Math.max(1, leadingNow(t) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)), autoLead: false });
          }
        }}
        onBlur={(e) => {
          if (!put(e.target.value)) e.target.value = shown;
        }}
      />
      <span className="mvs-num-suffix" aria-hidden="true">
        <G>
          <path d="M5 4h14M5 20h14M9 16l3-8 3 8M10 13.5h4" />
        </G>
      </span>
    </label>
  );
}
