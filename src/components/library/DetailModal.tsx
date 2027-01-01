'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LibraryItem } from '@/lib/api/normalize';
import { categoryHref, type CategoryConfig } from '@/lib/config/categories';
import { renderForCategory } from '@/lib/render';
import {
  COPY_FORMATS,
  COPY_FORMAT_LABELS,
  COPY_FORMAT_SHORT,
  DEFAULT_EDITOR,
  PNG_SIZES,
  currentSvgString,
  editorFromGlobals,
  formatCode,
  renderEditorSvg,
  resolveInlineSvg,
  toDataUrl,
  toPngDataUrl,
  type CopyFormat,
  type EditorState,
} from '@/lib/render/editor';
import { isColorStyle } from '@/lib/render/svg';
import { studioHref, studioOpenHref } from '@/lib/studio/share';
import { ModalPortal } from './ModalPortal';
import { useRequireLogin } from './useRequireLogin';
import { DETAIL_SHORTCUTS } from './shortcuts';
import { ColorControl, EditorSlider, QuickControl } from './DetailControls';

/**
 * Item detail view: pick, set, copy. Quick controls (size, stroke,
 * colour) and the exports; every deeper edit happens in Studio.
 *
 * Opens with the grid's current global size, stroke and colour so the preview
 * matches the card that was clicked. Every export path (copy, download, code
 * view) goes through the flattening step so design tools get one `<svg>`
 * rather than the renderer's nested wrapper chain.
 */

const SIZE_PRESETS = [16, 20, 24, 32];
const STROKE_PRESETS = [1, 1.25, 1.5, 2];
/** The one menu that can be open at a time. */
type Menu = 'size' | 'stroke' | 'color' | 'format' | 'png' | null;

/** What a visitor set by hand, kept for the next item they open. */
type Picks = Partial<Pick<EditorState, 'size' | 'stroke' | 'color'>>;

type Props = {
  item: LibraryItem | null;
  config: CategoryConfig;
  globals: { size: number; stroke: number; color: string };
  saved: boolean;
  /**
   * The item pool the Similar rail scores against. The parent
   * passes its current results; nothing further is fetched, matching legacy.
   */
  items: readonly LibraryItem[];
  onClose: () => void;
  onToggleSave: (item: LibraryItem) => void;
  onNavigate: (offset: number) => void;
  onToast: (message: string) => void;
  /**
   * Open a different item in this same modal — used by the Similar
   * rail. The parent decides how to move detail state.
   */
  onOpen?: (item: LibraryItem) => void;
  /**
   * Both accept a category or a tag string. Clicking a breadcrumb category
   * closes the modal and applies the filter; clicking a tag chip closes the
   * modal and drops the tag into the toolbar's search field. Both are optional
   * because the modal can render without these behaviours wired.
   */
  onCategoryClick?: (category: string) => void;
  onTagClick?: (tag: string) => void;
};

/**
 * Single-pass syntax highlighter — port of highlightXml/highlightXmlKw/
 * highlightCss/highlightDataUrl at motvin-icons.js:2461-2513, with the same
 * Figma-design colour tokens.
 */
const CODE_COLORS = {
  tag: '#22863a',
  attr: '#6f42c1',
  str: '#032f62',
  kw: '#d73a49',
};

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function span(color: string, text: string): string {
  return `<span style="color:${color}">${text}</span>`;
}

function highlightXml(raw: string): string {
  const escaped = escapeHtml(raw);
  return escaped.replace(
    /(&lt;\/?)([a-zA-Z0-9:_-]+)|([a-zA-Z_:][a-zA-Z0-9:_.-]*)(?==)|("(?:[^"\\]|\\.)*")/g,
    (match, tagPre, tagName, attrName, strVal) => {
      if (tagName) return (tagPre || '') + span(CODE_COLORS.tag, tagName);
      if (attrName) return span(CODE_COLORS.attr, attrName);
      if (strVal) return span(CODE_COLORS.str, strVal);
      return match;
    },
  );
}

function highlightXmlKw(raw: string, keywords: readonly string[]): string {
  let out = highlightXml(raw);
  for (const kw of keywords) {
    out = out.replace(
      new RegExp(`(?<![>"])\\b(${kw})\\b(?![^<]*>)`, 'g'),
      (_m, word: string) => span(CODE_COLORS.kw, word),
    );
  }
  return out;
}

function highlightCss(raw: string): string {
  const escaped = raw.replace(/&/g, '&amp;');
  return escaped.replace(
    /(\.[\w-]+(?=\s*\{))|([\w-]+)(?=\s*:)|(url\([^)]*\)|"[^"]*"|'[^']*'|\d[\d.]*(?:px|%|em|rem|s)?)/g,
    (match, sel, prop, val) => {
      if (sel) return span(CODE_COLORS.attr, sel);
      if (prop) return span(CODE_COLORS.attr, prop);
      if (val) return span(CODE_COLORS.str, val);
      return match;
    },
  );
}

function highlightDataUrl(raw: string): string {
  if (!raw.startsWith('data:')) return raw.replace(/&/g, '&amp;');
  const semi = raw.indexOf(';');
  const prefix = raw.slice(0, 5);
  const mime = raw.slice(5, semi);
  const rest = raw.slice(semi);
  return span(CODE_COLORS.kw, prefix) + span(CODE_COLORS.tag, mime) + rest.replace(/&/g, '&amp;');
}

const JSX_KEYWORDS = ['import', 'export', 'from', 'default', 'const', 'let', 'var', 'return'];
const VUE_KEYWORDS = [...JSX_KEYWORDS, 'setup', 'defineComponent'];

function highlightCode(raw: string, format: CopyFormat): string {
  switch (format) {
    case 'svg':
    case 'html':
      return highlightXml(raw);
    case 'jsx':
      return highlightXmlKw(raw, JSX_KEYWORDS);
    case 'vue':
      return highlightXmlKw(raw, VUE_KEYWORDS);
    case 'css':
      return highlightCss(raw);
    case 'dataurl':
      return highlightDataUrl(raw);
    case 'base64':
      return raw.replace(/&/g, '&amp;');
    default:
      return highlightXml(raw);
  }
}

/** Licence terms the attribution block spells out, as the original did. */
function licenceTerms(license: string) {
  const l = license.toLowerCase();
  let attribution = 'Required';
  let commercial = 'Allowed';

  if (l.includes('cc0') || l === 'free' || l === 'wtfpl') {
    attribution = 'Not required';
  } else if (
    l.includes('mit') ||
    l.includes('isc') ||
    l.includes('apache') ||
    l.includes('ofl') ||
    l.includes('zlib')
  ) {
    attribution = 'Required (in source)';
  }
  if (l.includes('nc') || l.includes('non-commercial') || l.includes('noncommercial')) {
    commercial = 'Not allowed';
  }
  return { attribution, commercial };
}

export function DetailModal({
  item,
  config,
  globals,
  saved,
  items,
  onClose,
  onToggleSave,
  onNavigate,
  onToast,
  onOpen,
  onCategoryClick,
  onTagClick,
}: Props) {
  const requireLogin = useRequireLogin();
  const [editor, setEditor] = useState<EditorState>(DEFAULT_EDITOR);
  // Grid overlay starts hidden (clean canvas); G still toggles it on.
  const [showGrid, setShowGrid] = useState(false);
  const [copyFormat, setCopyFormat] = useState<CopyFormat>('svg');
  const [pngSize, setPngSize] = useState<number>(512);
  const [menu, setMenu] = useState<Menu>(null);
  const toggleMenu = (name: Menu) => setMenu((open) => (open === name ? null : name));
  // Stays as the visitor left it from one item to the next.
  const [codeOpen, setCodeOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  // Size, stroke and colour set by hand carry over to the next item. Changing
  // the page's own Size, Stroke or Recolor starts over from those.
  const [picks, setPicks] = useState<Picks>({});
  const globalsKey = `${globals.size}|${globals.stroke}|${globals.color}`;
  const [lastGlobalsKey, setLastGlobalsKey] = useState(globalsKey);
  if (globalsKey !== lastGlobalsKey) {
    setLastGlobalsKey(globalsKey);
    setPicks({});
  }

  // The stroke is in real pixels, so it follows the size to keep the weight the
  // icon has on the page (2 at 32px is 1 at 16px), until the visitor sets one.
  const strokeFor = useCallback(
    (size: number): number => {
      const base = { size: globals.size || DEFAULT_EDITOR.size, stroke: globals.stroke || DEFAULT_EDITOR.stroke };
      if (size === base.size) return base.stroke;
      return Math.max(0.25, Math.round(((base.stroke * size) / base.size) * 4) / 4);
    },
    [globals],
  );

  // Icons open at 16px in the modal, whatever the page's Size is, until the
  // visitor picks another.
  const freshEditor = useCallback(
    (it: LibraryItem): EditorState => {
      const base = editorFromGlobals(it, globals);
      return config.slug === 'icons' ? { ...base, size: 16, stroke: strokeFor(16) } : base;
    },
    [globals, config.slug, strokeFor],
  );

  // Reset the editor whenever a different item opens.
  const itemId = item?.id ?? null;
  const [lastItemId, setLastItemId] = useState<string | null>(null);
  if (itemId !== lastItemId) {
    setLastItemId(itemId);
    setEditor(item ? { ...freshEditor(item), ...(picks.size ? { stroke: strokeFor(picks.size) } : {}), ...picks } : DEFAULT_EDITOR);
    setMenu(null);
  }

  const pick = useCallback((changes: Picks) => {
    setEditor((prev) => ({ ...prev, ...changes }));
    setPicks((prev) => ({ ...prev, ...changes }));
  }, []);
  const reset = useCallback(() => {
    if (!item) return;
    setPicks({});
    setEditor(freshEditor(item));
    setMenu(null);
    onToast('Reset');
  }, [item, freshEditor, onToast]);

  const showSimilar = useCallback(() => {
    document.getElementById('similar-row')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  // A press anywhere else closes the open menu.
  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest('[data-quick-menu]')) setMenu(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [menu]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // Modifier keys carry other meanings (undo, save-page, etc.) — pass.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        // A dialog over this one (Save to collection, folder, compare) takes the Esc itself.
        if (document.querySelector('#collection-modal, #local-folder-modal, #compare-modal')) return;
        if (menu) setMenu(null);
        else if (helpOpen) setHelpOpen(false);
        else if (codeOpen) setCodeOpen(false);
        else onClose();
        return;
      }
      // Tab stays inside the dialog, like a native one.
      if (e.key === 'Tab') {
        const box = document.getElementById('detail-modal');
        const items = box
          ? [
              ...box.querySelectorAll<HTMLElement>(
                'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
              ),
            ].filter((el) => el.offsetParent !== null)
          : [];
        if (!items.length) return;
        const at = items.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey
          ? at <= 0
            ? items[items.length - 1]
            : items[at - 1]
          : at < 0 || at === items.length - 1
            ? items[0]
            : items[at + 1];
        e.preventDefault();
        next.focus();
        return;
      }
      // In a slider or a text field the arrows belong to that field.
      if (e.key.startsWith('Arrow') && (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowLeft') {
        onNavigate(-1);
        return;
      }
      if (e.key === 'ArrowRight') {
        onNavigate(1);
        return;
      }
      // Single-key shortcuts fire only when nothing text-like has focus.
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const editableTags = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (editableTags || target?.isContentEditable) return;

      const key = e.key.toLowerCase();
      switch (key) {
        case 'c':
          document.getElementById('btn-copy-svg')?.click();
          break;
        case 'd':
          document.getElementById('btn-download-svg')?.click();
          break;
        case 'p':
          document.getElementById('btn-download-png')?.click();
          break;
        case 's':
          onToggleSave(item);
          break;
        case 'f':
          showSimilar();
          break;
        case 'e':
          setExpanded((on) => !on);
          break;
        case 'g':
          setShowGrid((on) => !on);
          break;
        case 'r':
          reset();
          break;
        default:
          if (e.key === '?') setHelpOpen((on) => !on);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [item, menu, helpOpen, codeOpen, onClose, onNavigate, onToggleSave, reset, showSimilar]);

  // The dialog takes focus when it opens (so Esc and Tab are its own) and gives it back where it was on close.
  useEffect(() => {
    if (!item) return;
    const before = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => document.getElementById('detail-modal')?.focus(), 0);
    return () => {
      window.clearTimeout(t);
      before?.focus?.();
    };
  }, [item]);

  // Lock page scroll behind the modal.
  useEffect(() => {
    if (!item) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [item]);

  // Expand toggles body.mi-full and writes ?icon=<id> into the URL so the
  // page-view is shareable. Both must be undone on collapse or unmount.
  useEffect(() => {
    if (!item) return;
    if (expanded) {
      document.body.classList.add('mi-full');
      const url = new URL(window.location.href);
      url.searchParams.set('icon', item.id);
      window.history.replaceState(null, '', url.toString());
    } else {
      document.body.classList.remove('mi-full');
      const url = new URL(window.location.href);
      if (url.searchParams.has('icon')) {
        url.searchParams.delete('icon');
        window.history.replaceState(null, '', url.toString());
      }
    }
    return () => {
      document.body.classList.remove('mi-full');
    };
  }, [expanded, item]);

  // Different item opens as a fresh page — collapse if it was expanded, and
  // update the URL to the new id if it wasn't.
  useEffect(() => {
    if (!item) {
      setExpanded(false);
      return;
    }
    if (expanded) {
      const url = new URL(window.location.href);
      url.searchParams.set('icon', item.id);
      window.history.replaceState(null, '', url.toString());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only respond to item change
  }, [item?.id]);

  // Illustrations from remote-URL-only collections ship without inline SVG.
  // Fetch and cache the markup on the item so the preview, code block, copy,
  // and download paths all get real SVG instead of the <img> fallback.
  // Port of illustrations.js:2038 (exportSvgFor).
  const [inlineReady, setInlineReady] = useState(0);
  useEffect(() => {
    if (!item || item.svg || !item.imageUrl) return;
    let cancelled = false;
    resolveInlineSvg(item).then(() => {
      if (!cancelled && item.svg) setInlineReady((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [item]);

  const svgSource = useMemo(
    () => (item ? currentSvgString(item, editor, config.slug) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- inlineReady bumps after fetch
    [item, editor, config.slug, inlineReady],
  );
  // In Studio, the library's default ink becomes the editor's own (currentColor), so the
  // icon reads on a dark board too.
  const studioSvg = useMemo(
    () =>
      editor.color.toLowerCase() === DEFAULT_EDITOR.color.toLowerCase()
        ? svgSource.replace(new RegExp(DEFAULT_EDITOR.color, 'gi'), 'currentColor')
        : svgSource,
    [svgSource, editor.color],
  );


  /**
   * Similar rail — port of renderSimilar() in motvin-icons.js. Scored against
   * the current page's items, not the full library (matches legacy).
   *
   * Scoring: exact name match 100, same category 40, same style 20, +4 per
   * shared tag. Percentage shown per legacy: min(99, 70 + s/3).
   */
  const similar = useMemo(() => {
    if (!item) return [];
    return items
      .filter((candidate) => candidate.id !== item.id)
      .map((candidate) => {
        let score = 0;
        if (candidate.name === item.name) score += 100;
        if (candidate.category === item.category) score += 40;
        if (candidate.style === item.style) score += 20;
        for (const tag of candidate.tags) if (item.tags.includes(tag)) score += 4;
        return { candidate, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 18)
      .map(({ candidate, score }) => ({
        candidate,
        percent: Math.min(99, 70 + Math.round(score / 3)),
      }));
  }, [item, items]);

  /** Small-preview SVG for a card in the Similar rail. */
  const previewSvg = useCallback(
    (candidate: LibraryItem, size: number): string =>
      renderForCategory(
        config.slug,
        candidate,
        { size, stroke: 1.75, color: '#0F1116' },
      ),
    [config.slug],
  );

  // The code preview text follows the selected format. Base64 rasterises
  // through canvas, so this is asynchronous; a token guards against a stale
  // async result overwriting a newer one.
  const [codeText, setCodeText] = useState('');
  useEffect(() => {
    if (!item || !svgSource) {
      setCodeText('');
      return;
    }
    let cancelled = false;
    formatCode(svgSource, copyFormat, item.name, pngSize)
      .then((text) => {
        if (!cancelled) setCodeText(text);
      })
      .catch(() => {
        if (!cancelled) setCodeText('');
      });
    return () => {
      cancelled = true;
    };
  }, [svgSource, copyFormat, pngSize, item]);

  const copy = useCallback(
    async (text: string, what: string) => {
      // Mirrors motvin-icons.js:1677 / :3268 — SVG/code copy requires sign-in.
      if (!requireLogin()) return;
      try {
        await navigator.clipboard.writeText(text);
        onToast(`${what} copied`);
      } catch {
        onToast('Copy failed — clipboard unavailable');
      }
    },
    [onToast, requireLogin],
  );

  /**
   * PNG image copy — write an `image/png` ClipboardItem, not text. Falls back
   * to a toast rather than surprising the user with SVG text on the clipboard.
   */
  const copyPng = useCallback(async () => {
    // Mirrors motvin-icons.js:2653 — PNG copy requires sign-in.
    if (!requireLogin()) return;
    if (!svgSource) return;
    try {
      const dataUrl = await toPngDataUrl(svgSource, pngSize);
      const blob = await (await fetch(dataUrl)).blob();
      // ClipboardItem is Chromium-only for image/png; guard for other engines.
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard.write) {
        throw new Error('image clipboard unavailable');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      onToast('PNG copied');
    } catch {
      onToast('Copy PNG failed — try Download PNG');
    }
  }, [svgSource, pngSize, onToast, requireLogin]);

  /** Web Share where available, clipboard-link fallback everywhere else. */
  const share = useCallback(async () => {
    if (!item) return;
    const url = new URL(window.location.href);
    url.searchParams.set('icon', item.id);
    const shareUrl = url.toString();
    const shareData = { title: item.name, url: shareUrl };
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share(shareData);
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      onToast('Share link copied');
    } catch (err) {
      // The share sheet's cancel throws AbortError — silence that, only
      // surface real failures.
      if ((err as { name?: string }).name === 'AbortError') return;
      onToast('Share failed');
    }
  }, [item, onToast]);

  const download = useCallback(
    (href: string, filename: string) => {
      // Mirrors motvin-icons.js:2612/2653 — download requires sign-in.
      if (!requireLogin()) return;
      const link = document.createElement('a');
      link.href = href;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Reference (motvin-icons.js:2619/2660) fires a stack toast on success.
      // Defer a beat so the browser's own download indicator paints before
      // the toast animates in — otherwise the toast appears to fire before
      // the download starts.
      const isPng = /\.png$/i.test(filename);
      const message = isPng ? 'PNG downloaded' : 'SVG downloaded';
      window.setTimeout(() => onToast(message), 150);
    },
    [requireLogin, onToast],
  );

  if (!item) return null;

  const terms = licenceTerms(item.license);
  // Reference gating (motvin-icons.js:2090-2113):
  //   - Stroke slider + Fill mode + STROKE advanced section only show for
  //     Outline artwork — that's the one style with a stroke to adjust.
  //   - Colour swatch hides only for isColorStyle (`3d` / `color` /
  //     `multi-color`) which keep their native palette.
  const strokeEditable = item.style === 'outline';
  const recolourable = !isColorStyle(item.style);
  // Reset shows only when there is something to reset.
  const fresh = freshEditor(item);
  const changed = (Object.keys(fresh) as Array<keyof EditorState>).some((key) => fresh[key] !== editor[key]);
  const studioTool = config.slug === 'icons' ? undefined : ('logo' as const);

  return (
    <ModalPortal>
    <div
      className="mi-modal is-open"
      id="detail-modal"
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      tabIndex={-1}
    >
      <div
        className="mi-modal-backdrop"
        onClick={onClose}
        // Legacy forwards wheel events on the backdrop into the modal's
        // scroll area so the user can scroll the modal even when the pointer
        // is over the dim area beside it.
        onWheel={(e) => {
          const scrollArea = e.currentTarget.parentElement?.querySelector<HTMLElement>(
            '.mi-new-scroll-area',
          );
          if (scrollArea) {
            e.preventDefault();
            scrollArea.scrollBy({ top: e.deltaY });
          }
        }}
      />

      {/* Reference ships two distinct asset files rather than one rotated
          image; keep parity so the visual weight and cap of the arrows
          match exactly. */}
      <button
        className="mi-detail-nav-btn mi-detail-nav-btn--previous"
        id="btn-detail-previous"
        aria-label={`Previous ${config.noun}`}
        onClick={() => onNavigate(-1)}
      >
        <img src="/ASSET/Icons/previous-arrow.svg" alt="" />
      </button>
      <button
        className="mi-detail-nav-btn mi-detail-nav-btn--next"
        id="btn-detail-next"
        aria-label={`Next ${config.noun}`}
        onClick={() => onNavigate(1)}
      >
        <img src="/ASSET/Icons/next-arrow.svg" alt="" />
      </button>

      {helpOpen && (
        <div
          className="mi-help-popover"
          role="dialog"
          aria-label="Keyboard shortcuts"
          style={{
            position: 'fixed',
            top: 60,
            right: 24,
            zIndex: 1000,
            background: 'var(--surface-page, #fff)',
            color: 'var(--text-primary, #111)',
            border: '1px solid var(--surface-border, #e5e7eb)',
            borderRadius: 12,
            padding: '14px 16px',
            boxShadow: '0 12px 32px rgba(0,0,0,0.18)',
            minWidth: 220,
            font: '13px/1.6 var(--font-inter), sans-serif',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <strong>Shortcuts</strong>
            <button
              type="button"
              aria-label="Close"
              onClick={() => setHelpOpen(false)}
              style={{ background: 'transparent', border: 0, cursor: 'pointer', fontSize: 18, lineHeight: 1 }}
            >
              ×
            </button>
          </div>
          {DETAIL_SHORTCUTS.map(([keys, label]) => (
            <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span style={{ opacity: 0.75 }}>{label}</span>
              <kbd
                style={{
                  padding: '1px 6px',
                  border: '1px solid currentColor',
                  borderRadius: 4,
                  opacity: 0.6,
                  fontFamily: 'inherit',
                  fontSize: 12,
                }}
              >
                {keys.join('/')}
              </kbd>
            </div>
          ))}
        </div>
      )}

      <div className="mi-modal-card mi-new-modal mi-d-card">
        {/* Floating close beside the card, inside it so it follows the card's height — legacy adds `.float-close` and uses
            a slightly thinner stroke with round caps. */}
        <button
          className="mi-new-topbtn mi-new-close-btn float-close"
          data-close=""
          aria-label="Close"
          onClick={onClose}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {/* Centred on 12,12 — the old 6→20 run sat 1.25px low and right. */}
            <path d="M5 5L19 19M19 5L5 19" />
          </svg>
        </button>
        <div className="mi-new-topbar">
          <nav className="mi-new-crumbs" id="crumbs" aria-label="Breadcrumb">
            {/* Root crumb — closes modal and lands the user on the plain
                library route. Kept as a real link so cmd/ctrl-click opens
                the URL in a new tab. */}
            <a
              href={categoryHref(config.slug)}
              className="mi-new-crumb"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey) return;
                e.preventDefault();
                onClose();
              }}
            >
              {config.nounPlural[0].toUpperCase() + config.nounPlural.slice(1)}
            </a>
            <span className="mi-new-crumb-sep">
              <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                <path
                  d="M2.5 1.5L5.5 4L2.5 6.5"
                  stroke="#6B7280"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            {/* Category crumb — legacy filters results to this category and
                scrolls the grid into view; without a parent callback we render
                the source name as a plain crumb instead. */}
            {item.category && onCategoryClick ? (
              <a
                href={`${categoryHref(config.slug)}?categories=${encodeURIComponent(item.category)}`}
                className="mi-new-crumb"
                id="crumb-category"
                onClick={(e) => {
                  e.preventDefault();
                  onCategoryClick(item.category!);
                }}
              >
                {item.category}
              </a>
            ) : (
              <span className="mi-new-crumb" id="crumb-category">
                {item.sourceName}
              </span>
            )}
            <span className="mi-new-crumb-sep">
              <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                <path
                  d="M2.5 1.5L5.5 4L2.5 6.5"
                  stroke="#6B7280"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="mi-new-crumb mi-new-crumb--current" id="crumb-name">
              {item.name}
            </span>
          </nav>
          <div className="mi-new-topbar-actions">
            <button
              className="mi-new-topbtn"
              id="btn-share"
              aria-label="Share"
              onClick={share}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" strokeLinejoin="miter" vectorEffect="non-scaling-stroke">
                <circle cx="17.5" cy="5.5" r="2.5" vectorEffect="non-scaling-stroke" />
                <circle cx="6.5" cy="12" r="2.5" vectorEffect="non-scaling-stroke" />
                <circle cx="17.5" cy="18.5" r="2.5" vectorEffect="non-scaling-stroke" />
                <path d="M8.8 13.3l6.4 3.9M15.2 6.8l-6.4 3.9" vectorEffect="non-scaling-stroke" />
              </svg>
            </button>
            <button
              className="mi-new-topbtn"
              id="btn-help"
              aria-label="Keyboard shortcuts"
              onClick={() => setHelpOpen((on) => !on)}
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" strokeLinejoin="miter" vectorEffect="non-scaling-stroke">
                <path d="M10 14.4444V14.4533M10 11.3333C9.98363 11.0448 10.0615 10.7587 10.2218 10.5182C10.3821 10.2778 10.6162 10.0959 10.8889 10C11.223 9.87223 11.5229 9.66865 11.765 9.40529C12.007 9.14193 12.1846 8.82598 12.2838 8.4823C12.383 8.13863 12.4011 7.77662 12.3366 7.42477C12.2722 7.07292 12.1269 6.74084 11.9123 6.45468C11.6977 6.16852 11.4195 5.93608 11.0998 5.77566C10.7801 5.61525 10.4275 5.53124 10.0698 5.53024C9.7121 5.52925 9.35904 5.61131 9.03844 5.76994C8.71784 5.92858 8.43843 6.15948 8.22222 6.44445M2 10C2 11.0506 2.20693 12.0909 2.60896 13.0615C3.011 14.0321 3.60028 14.914 4.34315 15.6569C5.08601 16.3997 5.96793 16.989 6.93853 17.391C7.90914 17.7931 8.94943 18 10 18C11.0506 18 12.0909 17.7931 13.0615 17.391C14.0321 16.989 14.914 16.3997 15.6569 15.6569C16.3997 14.914 16.989 14.0321 17.391 13.0615C17.7931 12.0909 18 11.0506 18 10C18 8.94943 17.7931 7.90914 17.391 6.93853C16.989 5.96793 16.3997 5.08601 15.6569 4.34315C14.914 3.60028 14.0321 3.011 13.0615 2.60896C12.0909 2.20693 11.0506 2 10 2C8.94943 2 7.90914 2.20693 6.93853 2.60896C5.96793 3.011 5.08601 3.60028 4.34315 4.34315C3.60028 5.08601 3.011 5.96793 2.60896 6.93853C2.20693 7.90914 2 8.94943 2 10Z" vectorEffect="non-scaling-stroke" />
              </svg>
            </button>
            <button
              className="mi-new-topbtn"
              id="btn-expand"
              aria-label={expanded ? 'Collapse' : 'Open as page'}
              aria-pressed={expanded}
              onClick={() => setExpanded((on) => !on)}
            >
              {/* Two icons; only one is visible per state. Legacy toggles them
                  via body.mi-full CSS, but inline styles here are self-contained. */}
              <svg
                className="mi-icon-expand"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="square"
                strokeLinejoin="miter"
                vectorEffect="non-scaling-stroke"
                style={{ display: expanded ? 'none' : undefined }}
              >
                <path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6" vectorEffect="non-scaling-stroke" />
              </svg>
              <svg
                className="mi-icon-collapse"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="square"
                strokeLinejoin="miter"
                vectorEffect="non-scaling-stroke"
                style={{ display: expanded ? undefined : 'none' }}
              >
                <path d="M4 14h6v6M20 10h-6V4M14 10l6-6M4 20l6-6" vectorEffect="non-scaling-stroke" />
              </svg>
            </button>
            <button
              className="mi-new-topbtn topbar-close"
              data-close
              aria-label="Close"
              onClick={onClose}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" strokeLinejoin="miter" vectorEffect="non-scaling-stroke">
                <path d="M5 5L19 19M19 5L5 19" vectorEffect="non-scaling-stroke" />
              </svg>
            </button>
          </div>
        </div>

        <div className="mi-new-scroll-area">
          <div className="mi-new-body mi-d-body">
            <div className="mi-d-top">
              <div
                className={`mi-new-canvas-box mi-d-canvas${showGrid ? ' is-grid' : ''}`}
                id="canvas"
              >
                {(() => {
                  // Small sizes are shown 10× (160 to 240px) so they can be judged. The icon is
                  // drawn at its real size and enlarged as a whole, so its lines are as thick
                  // here as in the file that gets copied.
                  const visualSize = Math.max(160, Math.min(editor.size * 10, 240));
                  // Remote illustrations (Bioicons) are whole SVG documents with their own
                  // styles and gradients, so they show as an <img>, not inlined.
                  if (item.imageUrl) {
                    return (
                      <div className="mi-new-canvas-inner" id="canvas-inner">
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          style={{ width: visualSize, height: visualSize }}
                        />
                      </div>
                    );
                  }
                  return (
                    <div
                      className="mi-new-canvas-inner"
                      id="canvas-inner"
                      style={{ ['--mi-d-visual' as string]: `${visualSize}px` }}
                      dangerouslySetInnerHTML={{
                        __html: renderEditorSvg(item, editor, undefined, config.slug),
                      }}
                    />
                  );
                })()}
              </div>

              <div className="mi-d-side">
                <div className="mi-d-head">
                  <h2 id="detail-name" title={item.name}>
                    {item.name}
                  </h2>
                  {svgSource && (
                    // Opens this in Studio as the modal styles it: its size becomes the artboard, its stroke and colours
                    // stay. A logo or illustration opens on a free canvas (Logo mode).
                    <a
                      className="mi-new-btn mi-edit-in-studio"
                      href={studioHref(studioSvg, item.name, studioTool)}
                      // A big drawing goes through storage on click, so the address stays short.
                      onClick={(e) => {
                        e.currentTarget.href = studioOpenHref(studioSvg, item.name, studioTool);
                      }}
                      target="_blank"
                      rel="noopener"
                      title="Edit shapes, effects and more in Studio"
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
                        <path d="M10.5 2.5L13.5 5.5L5.5 13.5H2.5V10.5L10.5 2.5ZM8.5 4.5L11.5 7.5" stroke="currentColor" />
                      </svg>
                      {/* The drifting sparkles of the Ask Buddy button (LibraryPromo). */}
                      <span className="mi-promo-cta-sparkles" aria-hidden>
                        {Array.from({ length: 9 }, (_, i) => (
                          <i key={i} />
                        ))}
                      </span>
                      Edit in Studio
                    </a>
                  )}
                </div>
                <div className="mi-new-badges">
                  <span id="detail-source" className="mi-new-badge-primary">
                    {item.sourceName}
                  </span>
                  <span id="detail-license" className="mi-new-badge-secondary">
                    {item.license}
                  </span>
                </div>
                {item.tags.length > 0 && (
                <div className="mi-new-tags" id="tags-row">
                  {item.tags.slice(0, 12).map((tag) =>
                    onTagClick ? (
                      <button
                        key={tag}
                        className="mi-new-tag"
                        type="button"
                        onClick={() => onTagClick(tag)}
                      >
                        {tag}
                      </button>
                    ) : (
                      <span key={tag} className="mi-new-tag">
                        {tag}
                      </span>
                    ),
                  )}
                </div>
              )}

                <div className="mi-d-controls">
                  <QuickControl
                    label="Size"
                    text={`${editor.size}px`}
                    open={menu === 'size'}
                    onToggle={() => toggleMenu('size')}
                  >
                    <EditorSlider
                      id="size"
                      label="Size"
                      value={editor.size}
                      min={12}
                      max={128}
                      presets={SIZE_PRESETS}
                      onChange={(size) => {
                        pick({ size });
                        if (picks.stroke === undefined) setEditor((prev) => ({ ...prev, stroke: strokeFor(size) }));
                      }}
                    />
                  </QuickControl>
                  {strokeEditable && (
                    <QuickControl
                      label="Stroke"
                      text={String(editor.stroke)}
                      open={menu === 'stroke'}
                      onToggle={() => toggleMenu('stroke')}
                    >
                      <EditorSlider
                        id="stroke"
                        label="Stroke"
                        value={editor.stroke}
                        min={0}
                        max={Math.max(4, Math.ceil(strokeFor(editor.size) * 1.5))}
                        step={0.25}
                        presets={STROKE_PRESETS}
                        onChange={(stroke) => pick({ stroke })}
                      />
                    </QuickControl>
                  )}
                  {recolourable && (
                    <QuickControl
                      label="Color"
                      text={editor.color.toUpperCase()}
                      swatch={editor.color}
                      open={menu === 'color'}
                      onToggle={() => toggleMenu('color')}
                    >
                      <ColorControl
                        id="color"
                        label="Color"
                        value={editor.color}
                        onChange={(color) => pick({ color })}
                      />
                    </QuickControl>
                  )}
                  {changed && (
                    <button type="button" className="mi-d-reset" id="btn-reset" aria-label="Reset" title="Reset" onClick={reset}>
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
                        <path d="M13 8A5 5 0 1 1 11.2 4.2M11.5 1.5V4.5H8.5" stroke="currentColor" />
                      </svg>
                    </button>
                  )}
                </div>

                <div className="mi-d-export">
                  <div className="mi-new-split-btn mi-svg-group" data-quick-menu>
                        <button
                          className="mi-new-btn-green"
                          id="btn-copy-svg"
                          onClick={() => copy(codeText, COPY_FORMAT_SHORT[copyFormat])}
                        >
                          <span id="svg-fmt-label">Copy {COPY_FORMAT_SHORT[copyFormat]}</span>
                          <kbd className="mi-new-key" aria-hidden>C</kbd>
                        </button>
                        <button
                          id="btn-svg-format"
                          className="mi-new-btn-green-icon"
                          aria-expanded={menu === 'format'}
                          onClick={() => toggleMenu('format')}
                        >
                          <svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <path
                              d="M4 6L8 10L12 6"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                        <div
                          className={`mi-category-menu${menu === 'format' ? ' is-open' : ''}`}
                          id="svg-dropdown"
                        >
                          <div className="mi-category-menu-inner">
                            {COPY_FORMATS.map((format) => (
                              <button
                                key={format}
                                className={`mi-category-menu-item${copyFormat === format ? ' is-active' : ''}`}
                                data-fmt={format}
                                onClick={() => {
                                  setCopyFormat(format);
                                  setMenu(null);
                                }}
                              >
                                {COPY_FORMAT_LABELS[format]}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                  <button
                        className="mi-new-btn-gray"
                        id="btn-download-svg"
                        onClick={() => download(toDataUrl(svgSource), `${item.name}.svg`)}
                      >
                        <span>
                          <span className="mi-d-wide">Download </span>SVG
                        </span>
                        <kbd className="mi-new-key" aria-hidden>D</kbd>
                      </button>
                  <button type="button" className="mi-d-plain" id="btn-copy-fmt" onClick={copyPng}>
                    Copy PNG
                  </button>
                  <div className="mi-new-split-btn mi-d-png" data-quick-menu>
                        <button
                          className="mi-new-btn-white-border"
                          id="btn-download-png"
                          onClick={async () => {
                            try {
                              const href = await toPngDataUrl(svgSource, pngSize);
                              download(href, `${item.name}-${pngSize}.png`);
                            } catch {
                              onToast('PNG export failed');
                            }
                          }}
                        >
                          <span>
                            <span className="mi-d-wide">Download </span>PNG
                          </span>
                        </button>
                        <div className="mi-new-btn-white-icon mi-new-select-box mi-png-group">
                          <button
                            id="btn-png-size"
                            className="mi-new-btn-white-border-right"
                            aria-expanded={menu === 'png'}
                            onClick={() => toggleMenu('png')}
                          >
                            <span id="png-size-label">{pngSize}px</span>{' '}
                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                              <path
                                d="M3 4.5L6 7.5L9 4.5"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </button>
                          <div
                            className={`mi-category-menu${menu === 'png' ? ' is-open' : ''}`}
                            id="png-dropdown"
                          >
                            <div className="mi-category-menu-inner">
                              {PNG_SIZES.map((size) => (
                                <button
                                  key={size}
                                  className={`mi-category-menu-item${pngSize === size ? ' is-active' : ''}`}
                                  data-png={size}
                                  onClick={() => {
                                    setPngSize(size);
                                    setMenu(null);
                                  }}
                                >
                                  {size}px
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                </div>

                <div className="mi-d-more">
                  <button
                    type="button"
                    className="mi-d-quiet mi-d-save"
                    id="btn-save-collection"
                    onClick={() => onToggleSave(item)}
                  >
                    <img
                      src={saved ? '/ASSET/Icons/edit-modal-saved.svg' : '/ASSET/Icons/edit-modal-unsave.svg'}
                      alt=""
                    />
                    {saved ? 'Saved' : 'Save'}
                  </button>
                  <button
                    type="button"
                    className="mi-d-quiet"
                    id="btn-view-code"
                    aria-expanded={codeOpen}
                    aria-controls="code-panel"
                    onClick={() => setCodeOpen((open) => !open)}
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
                      <path d="M5 4.5L1.5 8L5 11.5M11 4.5L14.5 8L11 11.5" stroke="currentColor" />
                    </svg>
                    {codeOpen ? 'Hide code' : 'View code'}
                  </button>
                </div>
              </div>
            </div>

            {codeOpen && (
              <div className="mi-new-code" id="code-panel">
                  <div className="mi-new-code-header">
                    <span id="code-preview-title">
                      {copyFormat === 'svg' ? 'SVG code' : `${COPY_FORMAT_LABELS[copyFormat]} code`}
                    </span>
                    <button
                      id="btn-copy-code"
                      className="mi-new-copy-mini"
                      onClick={() => copy(codeText, COPY_FORMAT_SHORT[copyFormat])}
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path
                          d="M6 6V4C6 3.44772 6.44772 3 7 3H12C12.5523 3 13 3.44772 13 4V9C13 9.55228 12.5523 10 12 10H10M6 6H4C3.44772 6 3 6.44772 3 7V12C3 12.5523 3.44772 13 4 13H9C9.55228 13 10 12.5523 10 12V10M6 6H10V10"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>{' '}
                      Copy
                    </button>
                  </div>
                  {/* Input is escaped inside each highlight* helper before any spans go in,
                      so this is safe against arbitrary SVG content. */}
                  <pre
                    id="code-preview"
                    className="mi-new-code-pre"
                  >
                    <code
                      dangerouslySetInnerHTML={{
                        __html: codeText ? highlightCode(codeText, copyFormat) : '',
                      }}
                    />
                  </pre>
                </div>
            )}

            <div className="mi-d-foot">
              <div className="mi-new-similar-block">
                <h3>Similar {config.nounPlural}</h3>
                <div className="mi-new-similar" id="similar-row">
                  {similar.map(({ candidate, percent }) => (
                    <button
                      key={candidate.id}
                      className="mi-similar-item"
                      type="button"
                      data-id={candidate.id}
                      title={`${candidate.name} — ${candidate.sourceName}`}
                      onClick={() => onOpen?.(candidate)}
                      dangerouslySetInnerHTML={{
                        __html: `${previewSvg(candidate, 24)}<span class="mi-similar-match">${percent}%</span>`,
                      }}
                    />
                  ))}
                </div>
              </div>
              <div className="mi-new-attrib">
                  <h3>License &amp; Attribution</h3>
                  <div className="mi-new-attrib-content">
                    <div className="mi-new-attr-row">
                      <span>Source &amp; License</span>
                      <span className="mi-new-attr-license">
                        <span>
                          <span id="attr-source">{item.sourceName}</span>,
                        </span>{' '}
                        {/* Uses the per-source `licenseUrl` that comes with
                            every item from the API (normalize.ts:99 —
                            item.licenseUrl || collection.licenseUrl). Reference
                            does the same: motvin-icons.js:2011-2013 sets
                            `#attr-license-link.href = sourceObj.licenseUrl`
                            and removes the href entirely when that field is
                            empty. */}
                        <a
                          href={item.licenseUrl || undefined}
                          id="attr-license-link"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <span id="attr-license">{item.license}</span>
                          <img src="/ASSET/Icons/Motvin/license-arrow.svg" alt="" />
                        </a>
                      </span>
                    </div>
                    <div className="mi-new-attr-row">
                      <span>Attribution</span>
                      <span id="attr-attribution">{terms.attribution}</span>
                    </div>
                    <div className="mi-new-attr-row">
                      <span>Commercial Use</span>
                      <span id="attr-commercial">{terms.commercial}</span>
                    </div>
                  </div>
                  <div className="mi-new-attrib-note">
                    <img src="/ASSET/Icons/Motvin/license-note.svg" alt="" />
                    <p>
                      Third-party asset. Copyright and license remain with the original creator.
                      Motvin does not claim ownership of third-party artwork.
                    </p>
                  </div>
                </div>
            </div>
          </div>

        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
