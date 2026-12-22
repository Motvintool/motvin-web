import { useEffect, useState } from 'preact/hooks';
import type { Screen } from '../shared';
import { thumbnail } from './api';
import { Icon } from './icons';
import { copyText, mainColors } from './palette';

/**
 * Colours: a screen's main colours, from its card. A swatch click copies the hex code; "Add swatches" puts them on
 * the canvas as a small labelled palette.
 */
export function ColorsSheet({ screen, onAdd, onCopied, onClose }: { screen: Screen; onAdd: (colors: string[]) => void; onCopied: (hex: string) => void; onClose: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [colors, setColors] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    thumbnail(screen.id)
      .then(async (url) => {
        if (!live) return;
        setSrc(url);
        const found = await mainColors(url);
        if (live) setColors(found);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [screen.id]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);

  return (
    <div class="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div class="sheet colors-sheet" role="dialog" aria-modal="true" aria-label={`Colours of ${screen.app.name} — ${screen.name}`}>
        <div class="paste-head">
          <strong>Colours</strong>
          <button class="icon-button paste-close" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div class="colors-body">
          <div class="colors-shot">{src ? <img src={src} alt={screen.name} /> : null}</div>
          <div class="colors-side">
            <p class="colors-from">
              <strong>{screen.app.name}</strong> · {screen.name}
            </p>
            {failed ? (
              <p class="colors-note">Could not read this screen's colours.</p>
            ) : colors ? (
              <ul class="colors-list">
                {colors.map((hex) => (
                  <li key={hex}>
                    <button class="colors-swatch" title="Copy" onClick={() => copyText(hex).then(() => onCopied(hex))}>
                      <span class="colors-chip" style={{ background: hex }} />
                      <span class="colors-hex">{hex}</span>
                      <Icon name="clipboard" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p class="colors-note">Reading colours…</p>
            )}
          </div>
        </div>
        <button class="primary sheet-cta wide colors-add" disabled={!colors?.length} onClick={() => colors && onAdd(colors)}>
          <Icon name="plus" size={14} /> Add swatches to canvas
        </button>
      </div>
    </div>
  );
}
