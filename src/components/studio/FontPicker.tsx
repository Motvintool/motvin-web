'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { dragByHead } from './popDrag';
import { ContextMenu, type MenuItem } from './MenuBar';
import {
  defaultStyle,
  familyGuess,
  fontsByIds,
  knownFont,
  pageFonts,
  parseWebFont,
  previewFamily,
  rememberFonts,
  styleName,
  webFontId,
  type FontFilter,
  type WebFont,
} from '@/lib/studio/fonts';
import { askForFonts, fontAccess, fontsChanged, type FontAccess } from '@/lib/studio/computerFonts';
import { readFontName, readStyle } from '@/lib/studio/fontNames';
import { FONTS_CAME, fontFamily, fontsCame, isOwnFont, listFonts, LOGO_FONTS, ownFont, ownFontName, type LogoFont } from '@/lib/studio/text';

/** The lists, like Figma's font menu. */
type Scope = FontFilter | 'file' | 'own';
const SCOPES: { value: Scope; label: string }[] = [
  { value: 'all', label: 'All fonts' },
  { value: 'file', label: 'In this file' },
  { value: 'popular', label: 'Popular fonts' },
  { value: 'google', label: 'Google fonts' },
  { value: 'variable', label: 'Variable fonts' },
  { value: 'own', label: 'On this computer' },
];

/** A row: a family to pick. Ours and your own fonts are drawn from their files already loaded by the canvas. */
type Row = { key: string; family: string; web?: WebFont; pick: () => string; local?: string };

/** Our built-in fonts as families: ZT Nature (four styles) and Geist. */
export function localFamilies(): { family: string; fonts: LogoFont[] }[] {
  const out: { family: string; fonts: LogoFont[] }[] = [];
  for (const f of LOGO_FONTS) {
    const family = f.label.replace(/ (Bold Italic|Bold|Italic)$/, '');
    const hit = out.find((x) => x.family === family);
    if (hit) hit.fonts.push(f);
    else out.push({ family, fonts: [f] });
  }
  return out;
}

const heavy = (f: LogoFont) => readStyle(f.style ?? '').weight ?? 400;
const leans = (f: LogoFont) => readStyle(f.style ?? '').italic;
/** The person's own fonts as families, each from its lightest style to its heaviest. */
export function ownFamilies(own: LogoFont[]): { family: string; fonts: LogoFont[] }[] {
  const out = new Map<string, LogoFont[]>();
  for (const f of own) out.set(f.family ?? f.label, [...(out.get(f.family ?? f.label) ?? []), f]);
  return [...out]
    .map(([family, fonts]) => ({ family, fonts: fonts.sort((a, b) => Number(leans(a)) - Number(leans(b)) || heavy(a) - heavy(b)) }))
    .sort((a, b) => a.family.localeCompare(b.family));
}

/** Every font to pick from, listed again when one is added or found, and whether they're listed yet. */
export function useFonts(): { fonts: LogoFont[]; listed: boolean } {
  const [state, setState] = useState({ fonts: LOGO_FONTS, listed: false });
  useEffect(() => {
    let live = true;
    const read = () => void listFonts().then((fonts) => live && setState({ fonts, listed: true }));
    read();
    window.addEventListener(FONTS_CAME, read);
    return () => {
      live = false;
      window.removeEventListener(FONTS_CAME, read);
    };
  }, []);
  return state;
}

/** A font as its family and that family's styles, like Figma's font field and the style dropdown under it. */
export function useFamily(id: string, { fonts, listed }: { fonts: LogoFont[]; listed: boolean }) {
  const [webMeta, setWebMeta] = useState<WebFont | null>(null);
  const current = fonts.find((f) => f.id === id) ?? (isOwnFont(id) ? ownFont(id) : undefined);
  // A web font: its family's weights and styles (asked for by id once; the picker has usually seen it already).
  const web = parseWebFont(id);
  const meta = web ? (knownFont(web.id) ?? (webMeta?.id === web.id ? webMeta : null)) : null;
  useEffect(() => {
    if (!web || knownFont(web.id)) return;
    let live = true;
    void fontsByIds([web.id]).then(([f]) => live && f && setWebMeta(f));
    return () => {
      live = false;
    };
  }, [web?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- only the family matters
  const local = localFamilies().find((g) => g.fonts.some((f) => f.id === id));
  const mine = current?.own ? ownFamilies(fonts.filter((f) => f.own)).find((g) => g.fonts.some((f) => f.id === current.id)) : undefined;
  const family = web
    ? (meta?.family ?? familyGuess(web.id))
    : (local?.family ?? mine?.family ?? current?.label ?? `${ownFontName(id) ?? 'Font'}${listed ? ' (missing)' : ''}`);
  const styles: { label: string; id: string }[] = web
    ? (meta ?? { weights: [web.weight], styles: [web.style], subset: web.subset, id: web.id }).weights.flatMap((w) =>
        (meta?.styles ?? [web.style]).map((st) => ({ label: styleName(w, st), id: webFontId(meta ?? { id: web.id, subset: web.subset }, w, st) })),
      )
    : local
      ? local.fonts.map((f) => ({ label: f.label.slice(local.family.length).trim() || 'Regular', id: f.id }))
      : mine
        ? mine.fonts.map((f) => ({ label: f.style ?? 'Regular', id: f.id }))
        : [{ label: 'Regular', id }];
  const styleLabel = styles.find((x) => x.id === (current?.id ?? id))?.label ?? (web ? styleName(web.weight, web.style) : 'Regular');
  return { current, family, styles, styleLabel };
}

const PAGE = 60;

/**
 * Figma's font picker: a card beside the panel with a search, a list dropdown (All fonts, In this file, Popular,
 * Google, Variable, On this computer) and every family shown in its own face. More load as the list scrolls.
 */
export function FontPicker({
  at,
  current,
  currentFamily,
  own,
  used,
  onPick,
  onAddOwn,
  onClose,
}: {
  at: { top: number; left?: number; right?: number };
  current: string;
  currentFamily: string;
  own: LogoFont[];
  /** Font ids the file's texts use (In this file). */
  used: string[];
  onPick: (id: string) => void;
  onAddOwn: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [web, setWeb] = useState<{ key: string; items: WebFont[]; total: number; error?: string }>({ key: '', items: [], total: 0 });
  const [faces, setFaces] = useState<Record<string, string>>({});
  const [fileFonts, setFileFonts] = useState<WebFont[]>([]);
  // This computer's fonts: whether the browser can list them, and may.
  const [access, setAccess] = useState<FontAccess | null>(null);
  useEffect(() => {
    void fontAccess().then(setAccess);
    // One installed since the page opened is listed too.
    void fontsChanged().then((yes) => (yes ? fontsCame() : undefined));
  }, []);
  const allowComputer = async () => {
    const now = await askForFonts();
    setAccess(now);
    if (now !== 'yes') return;
    await fontsCame();
    setScope('own');
  };
  const key = `${scope}|${q.trim().toLowerCase()}`;
  const webScope = scope === 'all' || scope === 'popular' || scope === 'google' || scope === 'variable';
  const loading = useRef(false);

  // Close on a click outside (menus it opens belong to it), Esc or resize, like the other cards.
  useEffect(() => {
    const close = (e: Event) => {
      if (e.type === 'resize') return onClose();
      if (e.type === 'keydown') {
        if ((e as KeyboardEvent).key !== 'Escape') return;
        e.stopPropagation();
        return onClose();
      }
      const t = e.target as Element | null;
      if (ref.current?.contains(t) || t?.closest?.('.mvs-menu-pop, .mvs-ctx, .mvs-font-pick')) return;
      onClose();
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('resize', close);
    };
  }, [onClose]);

  // The first page of a list (again when the search or list changes); a short wait while typing.
  useEffect(() => {
    if (!webScope) return;
    let live = true;
    const scopeNow = scope as FontFilter;
    const timer = setTimeout(
      () => {
        loading.current = true;
        pageFonts(q.trim(), scopeNow, 0, PAGE)
          .then((r) => {
            if (!live) return;
            rememberFonts(r.items);
            setWeb({ key, items: r.items, total: r.total });
            listRef.current?.scrollTo({ top: 0 });
          })
          .catch((err: Error) => live && setWeb({ key, items: [], total: 0, error: err.message }))
          .finally(() => (loading.current = false));
      },
      q ? 180 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, q, scope, webScope]);

  // In this file: the web families the texts use, asked for by id in one go.
  const usedWeb = [...new Set(used.map((id) => parseWebFont(id)?.id).filter((id): id is string => !!id))];
  const usedKey = usedWeb.join(',');
  useEffect(() => {
    if (scope !== 'file' || !usedKey) return;
    let live = true;
    void fontsByIds(usedKey.split(',')).then((list) => live && setFileFonts(list));
    return () => {
      live = false;
    };
  }, [scope, usedKey]);

  const more = () => {
    if (!webScope || loading.current || web.key !== key || web.items.length >= web.total) return;
    loading.current = true;
    pageFonts(q.trim(), scope as FontFilter, web.items.length, PAGE)
      .then((r) => {
        rememberFonts(r.items);
        setWeb((w) => (w.key === key ? { ...w, items: [...w.items, ...r.items], total: r.total } : w));
      })
      .catch(() => {})
      .finally(() => (loading.current = false));
  };

  // Faces load as rows come into view, so a long list stays light.
  const seen = useRef<IntersectionObserver | null>(null);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const el = e.target as HTMLElement;
          if (el.dataset.more) {
            more();
            continue;
          }
          // Ours and your own: drawn from the font file itself.
          const localId = el.dataset.local;
          if (localId && !faces[localId])
            void fontFamily(localId)
              .then((family) => setFaces((m) => ({ ...m, [localId]: family })))
              .catch(() => {});
          const id = el.dataset.font;
          const f = id ? (web.items.find((x) => x.id === id) ?? fileFonts.find((x) => x.id === id)) : undefined;
          if (f && !faces[f.id])
            void previewFamily(f)
              .then((family) => setFaces((m) => ({ ...m, [f.id]: family })))
              .catch(() => {});
          io.unobserve(el);
        }
      },
      { root: listRef.current, rootMargin: '200px 0px' },
    );
    seen.current = io;
    listRef.current?.querySelectorAll('[data-font], [data-local], [data-more]').forEach((el) => io.observe(el));
    return () => io.disconnect();
  });

  const needle = q.trim().toLowerCase();
  const match = (name: string) => !needle || name.toLowerCase().includes(needle);
  const localRows: Row[] =
    scope === 'all' || scope === 'file'
      ? localFamilies()
          .filter((g) => match(g.family) && (scope === 'all' || g.fonts.some((f) => used.includes(f.id))))
          .map((g) => ({
            key: `local-${g.family}`,
            family: g.family,
            local: g.fonts[0].id,
            pick: () => (g.fonts.some((f) => f.id === current) ? current : g.fonts[0].id),
          }))
      : [];
  // The weight and style now, also read from ours ("ZT Nature Bold Italic") and your own, so a new family keeps them.
  const label = LOGO_FONTS.find((f) => f.id === current)?.label ?? ownFontName(current) ?? '';
  const mine = own.find((f) => f.id === current);
  const cur =
    parseWebFont(current) ??
    (mine
      ? { weight: heavy(mine), style: leans(mine) ? 'italic' : 'normal' }
      : { weight: readFontName(label).weight, style: readFontName(label).italic ? 'italic' : 'normal' });
  const ownRows: Row[] =
    scope === 'all' || scope === 'own' || scope === 'file'
      ? ownFamilies(own)
          .filter((g) => (match(g.family) || g.fonts.some((f) => match(f.label))) && (scope !== 'file' || g.fonts.some((f) => used.includes(f.id))))
          .map((g) => ({
            key: `own-${g.family}`,
            family: g.family,
            pick: () => {
              // The weight and style in use, or the nearest it has.
              const lean = g.fonts.filter((f) => leans(f) === (cur.style === 'italic'));
              const near = [...(lean.length ? lean : g.fonts)].sort((a, b) => Math.abs(heavy(a) - cur.weight) - Math.abs(heavy(b) - cur.weight));
              return g.fonts.some((f) => f.id === current) ? current : near[0].id;
            },
            local: (g.fonts.find((f) => heavy(f) === 400 && !leans(f)) ?? g.fonts[0]).id,
          }))
      : [];
  const webList = scope === 'file' ? fileFonts.filter((f) => match(f.family)) : web.key === key ? web.items : [];
  const webRows: Row[] = webList.map((f) => ({
    key: f.id,
    family: f.family,
    web: f,
    pick: () => {
      // Keep the weight and style when the new family has them (or the nearest), like Figma.
      const s = defaultStyle(f, cur.weight, cur.style);
      return webFontId(f, s.weight, s.style);
    },
  }));
  const rows = [...localRows, ...ownRows, ...webRows];
  const empty = !rows.length && (!webScope || web.key === key);

  const scopeItems: MenuItem[] = SCOPES.flatMap((s, i) => [
    ...(i === 1 || i === 2 || i === 5 ? [{ kind: 'separator' as const }] : []),
    { label: s.label, checked: scope === s.value, onSelect: () => setScope(s.value) },
  ]);

  return (
    <div ref={ref} className="mvs-fx-pop mvs-font-pop" role="dialog" aria-label="Fonts" style={{ top: at.top, left: at.left, right: at.right }}>
      <div className="mvs-fx-pop-head" onPointerDown={dragByHead}>
        <span className="mvs-paint-pop-title">Fonts</span>
        <button type="button" className="mvs-icon-btn" aria-label="Close" onClick={onClose}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div className="mvs-font-tools">
        <label className="mvs-search">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4 4" />
          </svg>
          <input
            autoFocus
            type="search"
            value={q}
            placeholder="Search fonts"
            aria-label="Search fonts"
            spellCheck={false}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="mvs-field mvs-field--wide mvs-font-scope"
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
          }}
        >
          <span>{SCOPES.find((s) => s.value === scope)?.label}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="m7 10 5 5 5-5" />
          </svg>
        </button>
        <ContextMenu at={menu} items={scopeItems} onClose={() => setMenu(null)} />
      </div>
      <div ref={listRef} className="mvs-font-list" role="listbox" aria-label="Font families">
        {rows.map((r) => {
          const on = r.family === currentFamily;
          return (
            <button
              key={r.key}
              type="button"
              role="option"
              aria-selected={on}
              className={`mvs-font-row${on ? ' is-on' : ''}`}
              data-font={r.web?.id}
              data-local={r.local}
              onClick={() => onPick(r.pick())}
            >
              <span className="mvs-font-check" aria-hidden="true">
                {on && (
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </span>
              <span
                className="mvs-font-name"
                style={faces[r.web?.id ?? r.local ?? ''] ? ({ '--face': `"${faces[r.web?.id ?? r.local ?? '']}"` } as CSSProperties) : undefined}
              >
                {r.family}
              </span>
            </button>
          );
        })}
        {webScope && web.key === key && web.items.length < web.total && <div className="mvs-font-more" data-more="1" aria-hidden="true" />}
        {webScope && web.key !== key && <p className="mvs-font-note">Loading fonts…</p>}
        {web.error && webScope && <p className="mvs-font-note">{web.error}</p>}
        {empty && !web.error && <p className="mvs-font-note">{scope === 'own' && !needle ? 'No fonts added yet.' : 'No fonts found.'}</p>}
      </div>
      <div className="mvs-font-foot">
        {access === 'ask' && (
          <button type="button" className="mvs-side-btn mvs-side-btn--dark" onClick={() => void allowComputer()}>
            Use fonts on this computer
          </button>
        )}
        {access === 'blocked' && (
          <p className="mvs-font-note">Fonts on this computer are blocked. To allow them, click the icon next to the web address and turn on Fonts.</p>
        )}
        <button type="button" className="mvs-side-btn" onClick={onAddOwn}>
          Add font file…
        </button>
      </div>
    </div>
  );
}
