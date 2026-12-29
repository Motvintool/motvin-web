'use client';

import { ColourSwatch } from './ColourPicker';
import { iconInk, useStudioTheme } from '@/lib/studio/theme';
import { useState } from 'react';
import {
  ASSET_FORMATS,
  ASSET_SIZES,
  EXPORT_SETS,
  DEFAULT_LOOK,
  defaultSuffix,
  exportAssets,
  isCode,
  isImage,
  lookSvg,
  nextSize,
  sizeLabel,
  typedSize,
  type AssetFormat,
  type BackgroundShape,
  type ExportLook,
  type ExportRow,
  type IconAsset,
} from '@/lib/studio/assets';
import { iconSize } from '@/lib/studio/edit';
import { iconFont } from '@/lib/studio/iconFont';
import { slugName } from '@/lib/studio/share';
import { NumberField, Row, Section, Segmented } from './EditPanel';
import { ContextMenu, type MenuItem } from './MenuBar';

type Props = {
  icon: IconAsset;
  all: IconAsset[];
  fileName: string;
  save: (blob: Blob, filename: string) => void;
  flash: (message: string) => void;
};

const hasSize = (f: AssetFormat) => f === 'svg' || isImage(f);

/**
 * The Assets tab, Figma's export panel for icons: any number of format × size rows, one look for all of them
 * (colour, padding, background), a preview, and one Download. Plus every icon at once.
 */
export function AssetsPanel({ icon, all, fileName, save, flash }: Props) {
  const { resolved: shade } = useStudioTheme();
  const [rows, setRows] = useState<ExportRow[]>([{ format: 'svg', size: '1x' }]);
  const [look, setLook] = useState<ExportLook>(DEFAULT_LOOK);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; items: MenuItem[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const setRow = (i: number, next: Partial<ExportRow>) =>
    setRows((rs) =>
      rs.map((r, j) => {
        if (j !== i) return r;
        const row = { ...r, ...next };
        if (!hasSize(row.format)) row.size = '1x';
        return row;
      }),
    );
  const addRow = () =>
    setRows((rs) => {
      // Figma adds the next scale up: 1x → 2x → 3x…
      const last = rs[rs.length - 1] ?? { format: 'png', size: '1x' };
      const format = last.format === 'svg' || !hasSize(last.format) ? 'png' : last.format;
      const used = new Set(rs.filter((r) => r.format === format).map((r) => r.size));
      return [...rs, { format, size: nextSize(used) }];
    });

  const open = (e: React.MouseEvent<HTMLButtonElement>, items: MenuItem[]) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ at: { x: r.left, y: r.bottom + 4 }, items });
  };
  const formatMenu = (i: number): MenuItem[] => {
    const item = (f: (typeof ASSET_FORMATS)[number]): MenuItem => ({
      label: f.label,
      checked: rows[i].format === f.value,
      onSelect: () => setRow(i, { format: f.value }),
    });
    return [
      ...ASSET_FORMATS.filter((f) => !isCode(f.value)).map(item),
      { kind: 'separator' },
      ...ASSET_FORMATS.filter((f) => isCode(f.value)).map((f) => ({ ...item(f), label: `${f.label} code` })),
      ...(rows[i].format === 'svg'
        ? [{ kind: 'separator' as const }, { label: 'Include layer names', checked: !!rows[i].ids, onSelect: () => setRow(i, { ids: !rows[i].ids }) }]
        : []),
    ];
  };
  const sizeMenu = (i: number): MenuItem[] => {
    const item = (s: string): MenuItem => ({ label: sizeLabel(s), checked: rows[i].size === s, onSelect: () => setRow(i, { size: s }) });
    return [...ASSET_SIZES.filter((s) => s.endsWith('x')).map(item), { kind: 'separator' }, ...ASSET_SIZES.filter((s) => !s.endsWith('x')).map(item)];
  };

  const run = async (what: string, make: () => Promise<{ filename: string; blob: Blob }>) => {
    setBusy(what);
    try {
      const { filename, blob } = await make();
      save(blob, filename);
    } catch {
      flash('Download failed');
    } finally {
      setBusy(null);
    }
  };

  const svg = lookSvg(icon.source, look);
  const zipName = slugName(fileName || icon.name);

  return (
    <>
      <Section
        title="Export"
        action={
          <button type="button" className="mvs-icon-btn mvs-edge-btn" onClick={addRow} aria-label="Add export">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        }
      >
        <div className="mvs-export-preview">
          {/* What the files will look like: currentColor shows in ink, as in a PNG. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/currentColor/g, iconInk(shade)))}`} alt="Download preview" />
          <span className="mvs-export-preview-size">{`${Math.round(iconSize(svg).w)} × ${Math.round(iconSize(svg).h)}`}</span>
        </div>
        <div className="mvs-export-rows">
          {rows.map((r, i) => {
            const label = ASSET_FORMATS.find((f) => f.value === r.format)?.label ?? r.format;
            return (
              <div className="mvs-export-row" key={i}>
                <SizeField row={r} onSize={(size) => setRow(i, { size })} onMenu={(e) => open(e, sizeMenu(i))} />
                <button type="button" className="mvs-export-pick" aria-label="Format" onClick={(e) => open(e, formatMenu(i))}>
                  <span>{label}</span>
                  <Chevron />
                </button>
                <button
                  type="button"
                  className="mvs-icon-btn mvs-edge-btn"
                  aria-label="Remove export"
                  disabled={rows.length === 1}
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                    <path d="M5 12h14" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
        <div className="mvs-side-actions mvs-side-actions--three">
          {EXPORT_SETS.map((set) => (
            <button key={set.label} type="button" className="mvs-side-btn" onClick={() => setRows(set.rows)}>
              {set.label.replace(' set', '')}
            </button>
          ))}
        </div>
        <div className="mvs-side-actions">
          <button
            type="button"
            className="mvs-side-btn mvs-side-btn--dark"
            disabled={busy !== null}
            onClick={() => void run('one', () => exportAssets([icon], rows, look, `${slugName(icon.name)}-export`))}
          >
            {busy === 'one' ? 'Preparing…' : rows.length > 1 ? `Download ${rows.length} files` : 'Download'}
          </button>
        </div>
      </Section>

      <Section title="Look">
        <Row label="Colour">
          <LookColour value={look.color} empty="Auto" onChange={(color) => setLook((l) => ({ ...l, color }))} />
        </Row>
        <Row label="Padding">
          <NumberField
            value={look.padding}
            suffix="px"
            min={0}
            max={24}
            step={0.5}
            onChange={(v) => setLook((l) => ({ ...l, padding: Math.max(0, Math.min(24, Math.round(v * 2) / 2)) }))}
          />
          <input
            type="range"
            className="mvs-range"
            min={0}
            max={8}
            step={0.5}
            value={Math.min(look.padding, 8)}
            aria-label="Padding"
            onChange={(e) => setLook((l) => ({ ...l, padding: Number(e.target.value) }))}
          />
        </Row>
        <Row label="Background">
          <LookColour value={look.background} empty="None" onChange={(background) => setLook((l) => ({ ...l, background }))} />
        </Row>
        {look.background && (
          <Row label="Shape">
            <Segmented
              value={look.shape}
              options={['square', 'rounded', 'circle']}
              labels={['Square', 'Rounded', 'Circle']}
              onChange={(v) => setLook((l) => ({ ...l, shape: v as BackgroundShape }))}
            />
          </Row>
        )}
      </Section>

      {all.length > 1 && (
        <Section title={`All icons (${all.length})`}>
          <p className="mvs-assets-note">Every icon in this file, with the exports above, in one ZIP.</p>
          <div className="mvs-side-actions">
            <button
              type="button"
              className="mvs-side-btn"
              disabled={busy !== null}
              onClick={() => void run('all', () => exportAssets(all, rows, look, `${zipName}-icons`))}
            >
              {busy === 'all' ? 'Making ZIP…' : 'Download all (ZIP)'}
            </button>
          </div>
        </Section>
      )}

      {/* An icon set as one font: a glyph per icon, with its CSS classes. */}
      <Section title="Icon font">
        <p className="mvs-assets-note">
          {all.length > 1 ? `All ${all.length} icons` : 'This icon'} as one font (.otf), with CSS classes. Strokes are outlined; hidden layers and guides stay
          out.
        </p>
        <div className="mvs-side-actions">
          <button
            type="button"
            className="mvs-side-btn"
            disabled={busy !== null}
            onClick={() =>
              void run('font', async () => {
                const out = await iconFont(all.length ? all : [icon], fileName || icon.name);
                if (!out) throw new Error('empty');
                flash(`Icon font with ${out.glyphs.length} icon${out.glyphs.length === 1 ? '' : 's'}`);
                return out;
              })
            }
          >
            {busy === 'font' ? 'Making font…' : 'Download icon font'}
          </button>
        </div>
      </Section>

      <ContextMenu at={menu?.at ?? null} items={menu?.items ?? []} onClose={() => setMenu(null)} />
    </>
  );
}

function Chevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M8 10.2c1.4 1.5 2.6 2.6 3.3 3.2.4.4 1 .4 1.4 0 .7-.6 1.9-1.7 3.3-3.2" />
    </svg>
  );
}

/** The Edit tab's colour box: a swatch that opens the picker, the value to type into, and a button back to Auto / None. */
function LookColour({ value, empty, onChange }: { value: string | null; empty: string; onChange: (value: string | null) => void }) {
  return (
    <div className="mvs-colorfield">
      <ColourSwatch
        value={value || null}
        label="Pick colour"
        className={`mvs-swatch mvs-swatch--small${value ? '' : ' is-empty'}`}
        onChange={(n) => n.hex && onChange(n.hex)}
      />
      <input
        key={value ?? ''}
        className="mvs-field mvs-field--color"
        defaultValue={value ?? ''}
        placeholder={empty}
        spellCheck={false}
        aria-label={`${empty === 'Auto' ? 'Colour' : 'Background'} value`}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if ((v || null) !== value) onChange(v || null);
        }}
      />
      {value && (
        <button type="button" className="mvs-mini" onClick={() => onChange(null)}>
          {empty}
        </button>
      )}
    </div>
  );
}

/**
 * Figma's Export section on a picked layer: + adds a size × format row (1x PNG, then the next size up), and one
 * button exports the picked layers alone, cropped to them. Nothing is exported until a row is added.
 */
export function LayerExport({
  name,
  rows,
  setRows: saveRows,
  onExport,
  preview,
}: {
  name: string;
  /** Kept on the layer itself, like Figma's (they stay when it's picked again, and go out with the file). */
  rows: ExportRow[];
  setRows: (rows: ExportRow[]) => void;
  onExport: (rows: ExportRow[]) => Promise<void>;
  preview: () => string;
}) {
  const [showPreview, setShowPreview] = useState(false);
  const { resolved: shade } = useStudioTheme();
  const setRows = (fn: (rs: ExportRow[]) => ExportRow[]) => saveRows(fn(rows));
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; items: MenuItem[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const formats = ASSET_FORMATS.filter((f) => !isCode(f.value));
  const setRow = (i: number, next: Partial<ExportRow>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...next, ...(next.format && !hasSize(next.format) ? { size: '1x' } : {}) } : r)));
  const addRow = () =>
    setRows((rs) => {
      const last = rs[rs.length - 1];
      const format = last && hasSize(last.format) ? last.format : 'png';
      const used = new Set(rs.filter((r) => r.format === format).map((r) => r.size));
      return [...rs, { format, size: nextSize(used) }];
    });
  const open = (e: React.MouseEvent<HTMLButtonElement>, items: MenuItem[]) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ at: { x: r.left, y: r.bottom + 4 }, items });
  };
  return (
    <Section
      title="Export"
      action={
        <button type="button" className="mvs-icon-btn mvs-edge-btn" onClick={addRow} aria-label="Add export setting">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      }
    >
      {rows.length > 0 && (
        <>
          <div className="mvs-export-rows">
            {rows.map((r, i) => (
              <div key={i} className="mvs-export-row mvs-export-row--suffix">
                <SizeField
                  row={r}
                  onSize={(size) => setRow(i, { size })}
                  onMenu={(e) =>
                    open(
                      e,
                      ASSET_SIZES.filter((x) => x.endsWith('x')).map((x) => ({
                        label: sizeLabel(x),
                        checked: r.size === x,
                        onSelect: () => setRow(i, { size: x }),
                      })),
                    )
                  }
                />
                <input
                  className="mvs-field mvs-export-suffix"
                  aria-label="Suffix"
                  value={r.suffix ?? ''}
                  placeholder={defaultSuffix(r) || 'Suffix'}
                  onChange={(e) => setRow(i, { suffix: e.target.value })}
                />
                <button
                  type="button"
                  className="mvs-export-pick"
                  aria-label="Format"
                  onClick={(e) =>
                    open(e, [
                      ...formats.map((f) => ({ label: f.label, checked: r.format === f.value, onSelect: () => setRow(i, { format: f.value }) })),
                      ...(r.format === 'svg'
                        ? [{ kind: 'separator' as const }, { label: 'Include layer names', checked: !!r.ids, onSelect: () => setRow(i, { ids: !r.ids }) }]
                        : []),
                      ...(r.format === 'jpg' || r.format === 'webp'
                        ? [
                            { kind: 'separator' as const },
                            ...([undefined, 'medium', 'low'] as const).map((q) => ({
                              label: q === 'medium' ? 'Medium quality' : q === 'low' ? 'Low quality' : 'High quality',
                              checked: r.quality === q,
                              onSelect: () => setRow(i, { quality: q }),
                            })),
                          ]
                        : []),
                    ])
                  }
                >
                  <span>{formats.find((f) => f.value === r.format)?.label ?? r.format}</span>
                  <Chevron />
                </button>
                <button
                  type="button"
                  className="mvs-icon-btn mvs-edge-btn"
                  aria-label="Remove export setting"
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                    <path d="M5 12h14" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
          <div className="mvs-side-actions">
            <button
              type="button"
              className="mvs-side-btn"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void onExport(rows).finally(() => setBusy(false));
              }}
            >
              {busy ? 'Exporting…' : `Export ${name}`}
            </button>
          </div>
          {/* Figma's Preview: what the export holds, cropped to the picked layers. */}
          <button type="button" className="mvs-export-preview-toggle" aria-expanded={showPreview} onClick={() => setShowPreview((v) => !v)}>
            <Chevron />
            <span>Preview</span>
          </button>
          {showPreview && (
            <div className="mvs-export-preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview().replace(/currentColor/g, iconInk(shade)))}`} alt="Export preview" />
            </div>
          )}
        </>
      )}
      <ContextMenu at={menu?.at ?? null} items={menu?.items ?? []} onClose={() => setMenu(null)} />
    </Section>
  );
}

/** An export row's size, like Figma's: type 2x, 512w or 64h, or pick from the list. */
function SizeField({ row, onSize, onMenu }: { row: ExportRow; onSize: (size: string) => void; onMenu: (e: React.MouseEvent<HTMLButtonElement>) => void }) {
  const [text, setText] = useState<string | null>(null);
  if (!hasSize(row.format))
    return (
      <button type="button" className="mvs-export-pick" aria-label="Size" disabled>
        <span>—</span>
        <Chevron />
      </button>
    );
  const keep = () => {
    const size = text === null ? null : typedSize(text);
    if (size && size !== row.size) onSize(size);
    setText(null);
  };
  return (
    <span className="mvs-export-pick mvs-export-custom">
      <input
        value={text ?? (/[xh]$/.test(row.size) ? row.size : `${row.size}w`)}
        aria-label="Size"
        spellCheck={false}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={keep}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setText(null);
        }}
      />
      <button type="button" aria-label="Sizes" onClick={onMenu}>
        <Chevron />
      </button>
    </span>
  );
}
