'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { FigmaMark } from './FigmaMark';
import { PIcon, SITE_FILTER, SITE_MENU, SITE_SEARCH, UiIcon } from './PluginDemo';

/**
 * The /plugins hero for Motvin — Icons, Illustrations & Logos: the same Figma window as Inspiration's demo
 * (PluginDemo), with this plugin open and playing what it does. The plugin is drawn after its real UI
 * (Plugins/Motvin — Icons, Illustrations & Logos/src/ui) at its real 480px width and scaled to fit; its artwork
 * is real, from the Motvin library (public/ASSET/plugins/icons-demo.json). A pointer runs six scenes: search
 * and add icons, pick a colour, select several, swap a layer, add logos, add illustrations. Everything lands
 * in a section per library on the canvas, as the plugin places it. It starts when the window comes into view.
 * Under reduced motion it stays still.
 */

const FIGMA_MARK = <FigmaMark />;

export type Art = { name: string; viewBox: string; svg: string };
type Library = 'icons' | 'logos' | 'illustrations';
type Data = { home: Art[]; defaults: Art[]; logos: Art[]; illustrations: Art[] };

const PURPLE_TRY = (
  <svg className="pd-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" opacity="0.45" d="M12 21s-8.5-5.2-8.5-11.2A4.8 4.8 0 0 1 12 6.6Z" />
    <path fill="currentColor" d="M12 21s8.5-5.2 8.5-11.2A4.8 4.8 0 0 0 12 6.6Z" />
  </svg>
);
const SWAP = <svg className="pd-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square"><path d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5" /></svg>;
const CLOCK = <svg className="pd-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>;

const SWATCHES = ['#F5F5F7', '#0F1116', '#E5484D', '#F76B15', '#F5C518', '#30A46C', '#12A594', '#0090FF', '#874FFF', '#E93D82'];
const BLUE = 7;
const INK_ON_DARK = '#F2F2F4';
const LABEL: Record<Library, string> = { icons: 'Icons', logos: 'Logos', illustrations: 'Illustrations' };

/** What the plugin shows at a moment of the script. */
type Ui = {
  lib: Library;
  typed: string;
  /** Index into SWATCHES, or null for the default ink. */
  color: number | null;
  menu: null | 'color' | 'lib';
  hover: number;
  selecting: boolean;
  picked: number[];
  swapping: boolean;
  toast: string | null;
};
const START: Ui = { lib: 'icons', typed: '', color: null, menu: null, hover: -1, selecting: false, picked: [], swapping: false, toast: null };

/** An item on the canvas: which library, which artwork, in what colour (icons only). */
type Item = { key: number; lib: Library; art: Art; color: string | null };

type Beat = {
  scene: number;
  at?: string;
  press?: boolean;
  ms: number;
  ui?: (ui: Ui) => Partial<Ui>;
  /** Items to add to their library's section. */
  place?: () => Omit<Item, 'key'>[];
  /** Replaces the selected canvas item with this artwork (Swap). */
  swap?: () => Art;
  /** Selects this canvas item (by its place in the Icons section). */
  select?: number | null;
  reset?: boolean;
};

/** Section layout on the canvas, in its own units: item size and gap per library, and how many fit a row. */
const SECTION = { icons: { size: 40, gap: 20, per: 8 }, logos: { size: 52, gap: 22, per: 6 }, illustrations: { size: 150, gap: 20, per: 2 } } as const;
const PAD = { x: 28, top: 46, bottom: 28 };
const SECTION_W = 2 * PAD.x + 8 * 40 + 7 * 20;
const SECTION_GAP = 28;

function svgOf(art: Art) {
  return `<svg viewBox="${art.viewBox}" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">${art.svg}</svg>`;
}

export function Vector({ art, color, className }: { art: Art; color?: string | null; className?: string }) {
  return <span className={className} style={color ? { color } : undefined} dangerouslySetInnerHTML={{ __html: svgOf(art) }} />;
}

/** The demo's real artwork (icons, logos, illustrations), loaded once for the page. */
export function useDemoArt() {
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/ASSET/plugins/icons-demo.json')
      .then((r) => r.json())
      .then((d: Data) => !cancelled && setData(d))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return data;
}

export function IconsDemo() {
  const data = useDemoArt();
  const [ui, setUi] = useState<Ui>(START);
  const [beat, setBeat] = useState(0);
  const [running, setRunning] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [landed, setLanded] = useState<number[]>([]);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLSpanElement>(null);
  // The pointer's first spot is set without its glide, so a freshly shown window (a tab switch) does not
  // slide the pointer in from the corner.
  const cursorPlaced = useRef(false);
  const viewRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState({ k: 0.708, h: 670 });
  const [canvasSize, setCanvasSize] = useState({ w: 970, h: 720 });

  const home = data?.home ?? [];
  const beats = useMemo<Beat[]>(() => {
    if (!data) return [];
    const list: Beat[] = [];
    const add = (scene: number, parts: Omit<Beat, 'scene'>[]) => parts.forEach((b) => list.push({ scene, ...b }));
    const click = (at: string, ui?: Beat['ui'], ms = 700, extra: Partial<Beat> = {}): Omit<Beat, 'scene'>[] => [
      { at, ms: 680 },
      { at, press: true, ms: 240 },
      { at, ms, ui, ...extra },
    ];
    const icon = (i: number, color: string | null = null) => ({ lib: 'icons' as const, art: data.home[i], color });
    const word = 'home';

    // 1 · Search "home" and add three icons, one click each.
    add(0, [
      { ms: 500, ui: () => ({ ...START }), reset: true },
      { at: 'search', ms: 650 },
      ...word.split('').map((_, i) => ({ at: 'search', ms: 110, ui: () => ({ typed: word.slice(0, i + 1) }) })),
      { at: 'search', ms: 600 },
      ...[0, 1, 2].flatMap((i) => click(`tile-${i}`, () => ({ hover: i, toast: `Added ${data.home[i].name}` }), 520, { place: () => [icon(i)] })),
    ]);

    // 2 · Pick a colour: the grid takes it, and so does what is added next.
    add(1, [
      { ms: 400, ui: (u) => ({ ...START, typed: u.typed || word }) },
      ...click('color', () => ({ menu: 'color' }), 500),
      ...click(`sw-${BLUE}`, () => ({ color: BLUE }), 600),
      { at: `sw-${BLUE}`, ms: 300, ui: () => ({ menu: null }) },
      ...[5, 6].flatMap((i) => click(`tile-${i}`, () => ({ hover: i, toast: `Added ${data.home[i].name}` }), 520, { place: () => [icon(i, SWATCHES[BLUE])] })),
    ]);

    // 3 · Select several, then add them together.
    add(2, [
      { ms: 400, ui: (u) => ({ ...START, typed: u.typed || word, color: BLUE }) },
      ...click('q-select', () => ({ selecting: true }), 500),
      ...click('tile-9', () => ({ picked: [9] }), 320),
      ...click('tile-10', () => ({ picked: [9, 10] }), 320),
      ...click('tile-12', () => ({ picked: [9, 10, 12] }), 380),
      ...click('add-picked', () => ({ selecting: false, picked: [], toast: 'Added 3 icons' }), 1300, { place: () => [9, 10, 12].map((i) => icon(i, SWATCHES[BLUE])) }),
    ]);

    // 4 · Swap: select an icon on the canvas, press Swap, click another; it takes the first one's place.
    add(3, [
      { ms: 400, ui: (u) => ({ ...START, typed: u.typed || word, color: BLUE }) },
      { at: 'item-0', ms: 700 },
      { at: 'item-0', press: true, ms: 240, select: 0 },
      ...click('q-swap', () => ({ swapping: true }), 500),
      ...click('tile-29', () => ({ hover: 29 }), 1200, { swap: () => data.home[29] }),
      { at: 'tile-29', ms: 600, ui: () => ({ swapping: false, hover: -1, toast: 'Swapped 1 layer' }) },
    ]);

    // 5 · Logos: switch the library, add three in colour.
    add(4, [
      { ms: 400, ui: (u) => ({ ...START, typed: u.typed || word, color: BLUE }) },
      ...click('lib', () => ({ menu: 'lib' }), 450),
      ...click('lib-logos', () => ({ menu: null, lib: 'logos', typed: '', hover: -1 }), 700),
      ...[0, 1, 2].flatMap((i) => click(`tile-${i}`, () => ({ hover: i, toast: `Added ${data.logos[i].name.replace(/ icon$/, '')}` }), 480, { place: () => [{ lib: 'logos', art: data.logos[i], color: null }] })),
    ]);

    // 6 · Illustrations: switch again, add two.
    add(5, [
      { ms: 400, ui: (u) => ({ ...START, color: u.color, lib: 'logos' }) },
      ...click('lib', () => ({ menu: 'lib' }), 450),
      ...click('lib-illustrations', () => ({ menu: null, lib: 'illustrations', hover: -1 }), 700),
      ...[0, 3].flatMap((i) => click(`tile-${i}`, () => ({ hover: i, toast: `Added ${data.illustrations[i].name}` }), 700, { place: () => [{ lib: 'illustrations', art: data.illustrations[i], color: null }] })),
      { ms: 1600, ui: () => ({ hover: -1 }) },
    ]);
    return list;
  }, [data]);

  // The canvas, in a ref too so a beat can read it when it starts.
  const itemsRef = useRef<Item[]>([]);
  const keyRef = useRef(0);
  const apply = useCallback(
    (index: number) => {
      const step = beats[index];
      if (!step) return;
      if (step.ui) setUi((prev) => ({ ...prev, ...step.ui!(prev) }));
      if (step.reset) {
        itemsRef.current = [];
        setItems([]);
        setSelected([]);
      }
      if (step.place) {
        const placed = step.place().map((item) => ({ ...item, key: (keyRef.current += 1) }));
        itemsRef.current = [...itemsRef.current, ...placed];
        setItems(itemsRef.current);
        setSelected(placed.map((item) => item.key));
        setLanded(placed.map((item) => item.key));
      }
      if (step.select !== undefined) {
        const icons = itemsRef.current.filter((item) => item.lib === 'icons');
        setSelected(step.select === null || !icons[step.select] ? [] : [icons[step.select].key]);
      }
      if (step.swap) {
        const icons = itemsRef.current.filter((item) => item.lib === 'icons');
        const target = icons[0];
        if (target) {
          const art = step.swap();
          const next = { ...target, art, key: (keyRef.current += 1) };
          itemsRef.current = itemsRef.current.map((item) => (item.key === target.key ? next : item));
          setItems(itemsRef.current);
          setSelected([next.key]);
          setLanded([next.key]);
        }
      }
      setBeat(index);
    },
    [beats],
  );

  // Start once the window is on screen.
  useEffect(() => {
    const stage = stageRef.current;
    if (!beats.length || !stage || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        observer.disconnect();
        setRunning(true);
        apply(0);
      },
      { threshold: 0.35 },
    );
    observer.observe(stage);
    return () => observer.disconnect();
  }, [beats.length, apply]);

  // The clock: each beat waits its time, then the next begins (the last loops to the first).
  useEffect(() => {
    if (!running || !beats.length) return;
    const timer = window.setTimeout(() => apply((beat + 1) % beats.length), beats[beat]?.ms ?? 600);
    return () => window.clearTimeout(timer);
  }, [running, beat, beats, apply]);

  useEffect(() => {
    if (!ui.toast) return;
    const timer = window.setTimeout(() => setUi((prev) => ({ ...prev, toast: null })), 1600);
    return () => window.clearTimeout(timer);
  }, [ui.toast]);

  // The plugin at its real 480px width, scaled to the window it floats in.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const fit = () => {
      const k = view.clientWidth / 480;
      if (k > 0) setScale({ k, h: view.clientHeight / k });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(view);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvasEl = canvasRef.current;
    if (!canvasEl) return;
    const measure = () => setCanvasSize({ w: canvasEl.clientWidth, h: canvasEl.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvasEl);
    return () => observer.disconnect();
  }, []);

  // The canvas: a section per library that has something in it, stacked, each in rows.
  const libs = (['icons', 'logos', 'illustrations'] as Library[]).filter((lib) => items.some((item) => item.lib === lib));
  const sections = (() => {
    let y = 0;
    return libs.map((lib) => {
      const its = items.filter((item) => item.lib === lib);
      const { size, gap, per } = SECTION[lib];
      const rows = Math.ceil(its.length / per);
      const h = PAD.top + rows * size + (rows - 1) * gap + PAD.bottom;
      const out = { lib, y, h, its: its.map((item, i) => ({ ...item, x: PAD.x + (i % per) * (size + gap), y: PAD.top + Math.floor(i / per) * (size + gap), size })) };
      y += h + SECTION_GAP;
      return out;
    });
  })();
  const boardH = sections.length ? sections.at(-1)!.y + sections.at(-1)!.h : 200;
  const roomW = Math.max(120, canvasSize.w - 340 - 14 - 72);
  const roomH = Math.max(120, canvasSize.h - 48 - 72);
  const zoom = Math.min(1, roomW / SECTION_W, roomH / Math.max(boardH, 320));
  const camera = { x: 24 + (roomW - SECTION_W * zoom) / 2, y: 40 + Math.max(0, (roomH - boardH * zoom) / 2) * 0.5, z: zoom };

  // The pointer goes to the element the beat names (data-pd), or rests on the canvas.
  const current = beats[beat];
  useEffect(() => {
    const canvasEl = canvasRef.current;
    const cursor = cursorRef.current;
    if (!canvasEl || !cursor) return;
    const place = () => {
      const base = canvasEl.getBoundingClientRect();
      const k = canvasEl.offsetWidth ? base.width / canvasEl.offsetWidth : 1;
      let point: { x: number; y: number } | null = null;
      const target = current?.at;
      if (target) {
        const el = canvasEl.querySelector(`[data-pd="${target}"]`);
        const r = el?.getBoundingClientRect();
        if (r && r.width) point = { x: (r.left - base.left + r.width * (target === 'search' ? 0.3 : 0.55)) / k, y: (r.top - base.top + r.height * 0.6) / k };
      }
      point ??= { x: canvasEl.offsetWidth * 0.5, y: canvasEl.offsetHeight * 0.5 };
      const to = `translate(${Math.round(point.x)}px, ${Math.round(point.y)}px)`;
      if (cursorPlaced.current) {
        cursor.style.transform = to;
      } else {
        cursor.style.transition = 'none';
        cursor.style.transform = to;
        void cursor.offsetWidth;
        cursor.style.transition = '';
        cursor.style.visibility = 'visible';
        cursorPlaced.current = true;
      }
    };
    // After the camera and grid have moved.
    const timer = window.setTimeout(place, 60);
    window.addEventListener('resize', place);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', place);
    };
  }, [current, items, ui.lib, ui.menu, ui.selecting, camera.x, camera.y, camera.z, scale]);


  // The plugin's grid for the library on show: icons start on everyday ones, then the "home" results.
  const grid: Art[] = !data ? [] : ui.lib === 'icons' ? (ui.typed ? home : data.defaults) : ui.lib === 'logos' ? data.logos : data.illustrations;
  const ink = ui.color === null ? INK_ON_DARK : SWATCHES[ui.color];
  const counts: Record<Library, string> = { icons: '390,508 icons', logos: '10,582 logos', illustrations: '638 illustrations' };
  const sizeLabel: Record<Library, string> = { icons: '24 px', logos: '64 px', illustrations: '240 px' };

  return (
    <div className="plg-stage" ref={stageRef}>
      <div className="plg-window" aria-hidden="true">
        <div className="plg-topbar">
          <span className="plg-lights"><i /><i /><i /></span>
          <span className="plg-tool is-figma">{FIGMA_MARK}</span>
          <span className="plg-tool"><UiIcon name="menu" /></span>
          <span className="plg-file"><span>Drafts</span> / <b>App icons</b></span>
          <span className="plg-topbar-right">
            <span className="plg-avatars"><i>S</i><i>A</i></span>
            <span className="plg-tool"><UiIcon name="play" /></span>
            <span className="plg-share">Share</span>
          </span>
        </div>

        <div className="plg-body">
          <aside className="plg-layers">
            <div className="plg-side-tabs"><b>File</b><span>Assets</span></div>
            <p className="plg-side-label">Pages</p>
            <p className="plg-page is-on">Page 1</p>
            <p className="plg-side-label">Layers</p>
            {sections.map((section) => (
              <div key={section.lib}>
                <div className="plg-layer"><UiIcon name="frame" />{LABEL[section.lib]}</div>
                {[...section.its].reverse().slice(0, 4).map((item) => (
                  <div key={item.key} className={`plg-layer is-child${selected.includes(item.key) ? ' is-on' : ''}`}><UiIcon name="pen" />{item.art.name.replace(/ icon$/, '')}</div>
                ))}
              </div>
            ))}
          </aside>

          <div className="plg-canvas pi-canvas" ref={canvasRef}>
            <div className="plg-world" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.z})`, '--z': camera.z } as CSSProperties}>
              {sections.map((section) => (
                <div key={section.lib} className="pi-section" style={{ top: section.y, width: SECTION_W, height: section.h }}>
                  <span className="pi-section-label">{LABEL[section.lib]}</span>
                  {section.its.map((item, i) => {
                    const on = selected.includes(item.key);
                    return (
                      <span
                        key={item.key}
                        data-pd={section.lib === 'icons' ? `item-${i}` : undefined}
                        className={`pi-item is-${item.lib}${on ? ' is-sel' : ''}${landed.includes(item.key) ? ' is-landing' : ''}`}
                        style={{ left: item.x, top: item.y, width: item.size, height: item.size }}
                      >
                        <Vector art={item.art} color={item.lib === 'icons' ? item.color ?? '#141414' : null} className="pi-art" />
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="plg-panel">
              <div className="plg-panel-head">
                <img className="plg-panel-icon" src="/ASSET/Icons/motvin-logo.svg" alt="" />
                Motvin — Icons, Illustrations &amp; Logos
                <span className="plg-panel-x">×</span>
              </div>
              <div className="pd-view" ref={viewRef}>
                <div className="pd" style={{ '--k': scale.k, height: scale.h } as CSSProperties}>
                  <div className="pd-chrome">
                    <header className="pd-top">
                      <img className="pd-logo" src="/ASSET/Icons/motvin-logo.svg" alt="" />
                      <span className="pd-spacer" />
                      <span className="pd-try">{PURPLE_TRY}Try Inspirations</span>
                      <span className="pd-icon-button pd-theme"><PIcon name="moon" size={24} /></span>
                      <span className="pd-icon-button">{SITE_MENU}</span>
                    </header>
                    <div className="pd-controls">
                      <div className="pd-searchbar" data-pd="search">
                        {SITE_SEARCH}
                        {ui.typed ? (
                          <span className="pd-input is-typed">
                            {ui.typed}
                            {current?.at === 'search' ? <i className="pd-caret" /> : null}
                          </span>
                        ) : (
                          <span className="pd-input">Search {counts[ui.lib]}…</span>
                        )}
                        <span className="pd-divider" />
                        <span className="pd-platform" data-pd="lib">{LABEL[ui.lib]}<PIcon name="chevron" size={18} /></span>
                      </div>
                      <div className="pd-row">
                        <span className="pd-pill pi-pill"><span>Style</span><PIcon name="chevron" size={18} /></span>
                        <span className="pd-pill pi-pill"><span>{sizeLabel[ui.lib]}</span><PIcon name="chevron" size={18} /></span>
                        {ui.lib === 'icons' ? <span className="pd-pill pi-pill"><span>1.75 px</span><PIcon name="chevron" size={18} /></span> : null}
                        <span className="pd-spacer" />
                        <span className="pd-pill pd-round" data-pd="color"><i className="pd-color-dot" style={ui.color === null ? undefined : { background: SWATCHES[ui.color] }} /></span>
                        <span className="pd-pill pd-round">{SITE_FILTER}</span>
                      </div>
                    </div>
                  </div>

                  <div className="pd-results">
                    <div key={`${ui.lib}-${ui.typed ? 'q' : 'all'}`} className={`pi-grid is-${ui.lib}`}>
                      {grid.slice(0, ui.lib === 'icons' ? 64 : ui.lib === 'logos' ? 15 : 6).map((art, i) => {
                        const picked = ui.picked.includes(i);
                        return (
                          <span key={`${art.name}-${i}`} data-pd={`tile-${i}`} className={`pi-tile${ui.hover === i ? ' is-hover' : ''}${picked ? ' picked' : ''}`}>
                            <Vector art={art} color={ui.lib === 'icons' ? ink : null} className="pi-art" />
                            {ui.selecting ? <span className={picked ? 'pd-tick on' : 'pd-tick'}>{picked ? <PIcon name="check" size={11} /> : null}</span> : null}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {ui.menu === 'color' ? (
                    <div className="pi-menu pi-color">
                      <div className="pi-hex"><i style={ui.color === null ? undefined : { background: SWATCHES[ui.color] }} />{ui.color === null ? '#000000' : SWATCHES[ui.color]}</div>
                      <div className="pi-swatches">
                        {SWATCHES.map((c, i) => (
                          <span key={c} data-pd={`sw-${i}`} className={ui.color === i ? 'on' : ''} style={{ background: c }}>{ui.color === i ? <PIcon name="check" size={14} /> : null}</span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {ui.menu === 'lib' ? (
                    <div className="pi-menu pi-libs">
                      {(['icons', 'logos', 'illustrations'] as Library[]).map((lib) => (
                        <span key={lib} data-pd={`lib-${lib}`} className={ui.lib === lib ? 'on' : ''}>{LABEL[lib]}{ui.lib === lib ? <PIcon name="check" size={16} /> : null}</span>
                      ))}
                    </div>
                  ) : null}

                  {ui.selecting ? (
                    <footer className="pd-bottom selecting">
                      <span className="pd-icon-button pd-round-button"><PIcon name="close" size={18} /></span>
                      <span className="pd-picked-count">{ui.picked.length ? `${ui.picked.length} selected` : 'Tap icons to select'}</span>
                      <span className="pd-spacer" />
                      {ui.picked.length ? <span className="pd-link">Clear</span> : null}
                      <span className={`pd-add-picked${ui.picked.length ? '' : ' is-off'}`} data-pd="add-picked">
                        <PIcon name="plus" size={16} />
                        {ui.picked.length ? `Add ${ui.picked.length} to canvas` : 'Add to canvas'}
                      </span>
                    </footer>
                  ) : ui.swapping ? (
                    <footer className="pd-bottom selecting">
                      <span className="pd-icon-button pd-round-button"><PIcon name="close" size={18} /></span>
                      <span className="pd-picked-count pi-swap-note">{SWAP}Click an icon to swap 1 layer</span>
                      <span className="pd-spacer" />
                      <span className="pd-add-picked">Done</span>
                    </footer>
                  ) : (
                    <footer className="pd-bottom">
                      <span className="pd-paste pi-recent">{CLOCK}Recent</span>
                      <span className="pd-quick">
                        <span className="pd-quick-button" data-pd="q-select"><PIcon name="select" size={20} /></span>
                        <span className="pd-quick-button" data-pd="q-swap">{SWAP}</span>
                        <span className="pd-quick-button"><PIcon name="match" size={20} /></span>
                      </span>
                      <span className="pd-spacer" />
                      <span className="pd-sizes">
                        {(['s', 'm', 'l'] as const).map((size) => (
                          <span key={size} className={size === 'm' ? 'pd-size on' : 'pd-size'}><i className={`pd-dot pd-dot-${size}`} /></span>
                        ))}
                      </span>
                      <span className="pd-icon-button pd-round-button"><PIcon name="settings" size={20} /></span>
                    </footer>
                  )}

                  {ui.toast ? (
                    <div key={ui.toast} className="pd-toast">
                      <span className="pd-toast-mark"><PIcon name="check" size={13} /></span>
                      <span>{ui.toast}</span>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <span ref={cursorRef} className={`plg-cursor${current?.press ? ' is-press' : ''}${running ? '' : ' is-off'}`}>
              <svg viewBox="0 0 24 24"><path d="M5 3v16.5l4.6-4.4 2.9 6.4 2.8-1.2-2.9-6.3H19Z" /></svg>
            </span>

            <div className="plg-toolbar">
              <span className="plg-tool is-on"><UiIcon name="move" /></span>
              <span className="plg-tool"><UiIcon name="frame" /></span>
              <span className="plg-tool"><UiIcon name="rect" /></span>
              <span className="plg-tool"><UiIcon name="pen" /></span>
              <span className="plg-tool"><UiIcon name="text" /></span>
              <span className="plg-tool"><UiIcon name="comment" /></span>
              <span className="plg-tool"><UiIcon name="hand" /></span>
            </div>
          </div>

          <aside className="plg-design">
            <div className="plg-side-tabs"><b>Design</b><span>Prototype</span><em>{Math.round(camera.z * 100)}%</em></div>
            <p className="plg-side-label">Section</p>
            <div className="plg-fields"><span><i>X</i>0</span><span><i>Y</i>0</span></div>
            <div className="plg-fields"><span><i>W</i>{SECTION_W}</span><span><i>H</i>{Math.round(boardH)}</span></div>
            <p className="plg-side-label">Fill</p>
            <div className="plg-fields is-one"><span><i className="plg-swatch" />FFFFFF<em>100%</em></span></div>
            <p className="plg-side-label">Export</p>
            <div className="plg-fields is-one"><span>SVG<em>1x</em></span></div>
          </aside>
        </div>
      </div>

    </div>
  );
}
