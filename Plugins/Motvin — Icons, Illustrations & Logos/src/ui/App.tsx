import { useEffect, useRef, useState } from 'preact/hooks';
import { DEFAULT_INK, DEFAULT_PREFS, inkOf, LIBRARY_LABEL, RECENT_ITEMS, SIZES, STROKES, type DropData, type Library, type Prefs, type ResizeEdge, type Session } from '../shared';
import { attachSession, signOut, SignedOutError, SITE, startPairing, type Pairing } from './api';
import { onMain, place, toMain } from './bridge';
import { ColorArea } from './ColorArea';
import { Dropdown } from './Dropdown';
import { libraryMeta, PAGE_SIZE, placedItem, prettyName, recolorable, renderItem, searchLibrary, strokable, type LibraryItem, type LibraryMeta } from './library';
import { Settings } from './Settings';
import { Tour } from './Tour';
import { Icon } from './icons';
import logo from './logo.svg';

/**
 * The panel: search Motvin's icons, logos or illustrations and click one to put it on the canvas as editable
 * vectors, in the colour, size and stroke chosen here. Drag one onto the canvas to drop it where you let go; select
 * several and add them together; or select layers on the canvas and swap them for the one you click. Browsing needs
 * no account; the first add asks the person to sign in, then carries on with what they clicked.
 *
 * The same panel as "Motvin — Inspiration" (../Motvin — Inspiration): header, search, filters, grid, footer, settings, tour.
 */

/** Where the pointer last went down, so a theme switch can grow out of the button that was pressed. */
let pointer = { x: 0, y: 0 };
document.addEventListener('pointerdown', (event) => (pointer = { x: event.clientX, y: event.clientY }), true);
/** Set when the person picks a theme (not when saved settings load), so only their own switch animates. */
let themeChosen = false;

/**
 * A smooth theme switch: the new colours spread out in a circle from where the person clicked, over the old
 * ones (a view transition). Without view transitions, or with reduced motion, the colours just fade (styles.css
 * .theme-fading).
 */
function switchTheme(apply: () => void) {
  const root = document.documentElement;
  const quiet = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start = (document as Document & { startViewTransition?: (update: () => void) => { ready: Promise<void> } }).startViewTransition;
  if (!start || quiet) {
    root.classList.add('theme-fading');
    apply();
    window.setTimeout(() => root.classList.remove('theme-fading'), 620);
    return;
  }
  const { x, y } = pointer;
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  start
    .call(document, apply)
    .ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
        { duration: 680, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    })
    .catch(() => undefined);
}

export function App() {
  const [loaded, setLoaded] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);

  // "auto" leaves the colours to Figma's theme class; light or dark override it (styles.css).
  useEffect(() => {
    const apply = () => {
      if (prefs.theme === 'auto') delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = prefs.theme;
    };
    if (themeChosen) {
      themeChosen = false;
      switchTheme(apply);
    } else apply();
  }, [prefs.theme]);

  // Saved a moment after the last change, so dragging the colour picker doesn't write to Figma's storage on every move.
  const saveTimer = useRef(0);
  const changePrefs = (change: Partial<Prefs>) =>
    setPrefs((current) => {
      if (change.theme && change.theme !== current.theme) themeChosen = true;
      const next = { ...current, ...change };
      clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => toMain({ type: 'save-prefs', prefs: next }), 300);
      return next;
    });

  useEffect(() => {
    const stop = onMain((message) => {
      if (message.type !== 'session') return;
      attachSession(message.session, (next) => {
        // Every new token is kept on this computer (figma.clientStorage), so the next run starts signed in.
        toMain({ type: 'save-session', session: next });
        setSession(next);
      });
      setSession(message.session);
      setPrefs({ ...DEFAULT_PREFS, ...message.prefs, sizes: { ...DEFAULT_PREFS.sizes, ...(message.prefs.sizes ?? {}) }, used: { ...DEFAULT_PREFS.used, ...(message.prefs.used ?? {}) } });
      setLoaded(true);
    });
    toMain({ type: 'load-session' });
    return stop;
  }, []);

  if (!loaded) return <div class="center muted">Loading…</div>;
  return <LibraryPanel email={session ? session.email || 'Signed in' : null} prefs={prefs} changePrefs={changePrefs} />;
}

/**
 * What is selected on the canvas, as Figma last said. Kept here, from the very first message, because the first
 * one comes with the sign-in, before the library is on screen to hear it.
 */
let canvasSelection = { count: 0, frame: false, items: 0 };
onMain((message) => {
  if (message.type === 'selection') canvasSelection = { count: message.count, frame: message.frame, items: message.items };
});

/** The sibling plugin's page on Figma Community, opened by "Try Inspirations". */
const INSPIRATION_PLUGIN = 'https://www.figma.com/community/plugin/1708505572271876152/motvin-inspiration';

const RECENT_MAX = 10;
const MAX_PICKED = 20;
const SIZE_LABEL: Record<Prefs['size'], string> = { s: 'Small tiles', m: 'Medium tiles', l: 'Large tiles' };
/** How big each tile draws its item, per library and tile size. */
// Let go anywhere inside the panel counts as a drop here, so a drag that ends in the panel stops where it is instead of
// sliding back to its tile.
document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', (event) => event.preventDefault());

const PREVIEW: Record<Library, Record<Prefs['size'], number>> = {
  icons: { s: 20, m: 26, l: 34 },
  logos: { s: 36, m: 48, l: 64 },
  illustrations: { s: 72, m: 96, l: 128 },
};
/** Motvin's own colours first, then the everyday ones. */
const PALETTE = ['#0F1116', '#FFFFFF', '#874FFF', '#00B6FF', '#24CB71', '#FF3737', '#F5A623', '#6B6B76'];

/** The badge's heart, as on the Inspiration plugin's "Try Icons": two-tone like a Pro badge, one half tinted. */
function TryMark() {
  return (
    <svg class="icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" opacity="0.45" d="M12 21s-8.5-5.2-8.5-11.2A4.8 4.8 0 0 1 12 6.6Z" />
      <path fill="currentColor" d="M12 21s8.5-5.2 8.5-11.2A4.8 4.8 0 0 0 12 6.6Z" />
    </svg>
  );
}

function Logo() {
  return <span class="logo" aria-hidden="true" dangerouslySetInnerHTML={{ __html: logo }} />;
}

/** An item drawn as the website draws it, in the chosen colour and stroke. */
function Art({ svg, class: className }: { svg: string; class?: string }) {
  return <span class={className ?? 'art'} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
}

// ──────────────────────────────────────────────────────────────── sign-in

/** What the add that opened the sign-in was for, shown at the top of the sheet. */
interface Pending {
  svg: string | null;
  title: string;
}

/**
 * Signing in, over the library: shown when a signed-out person adds something (or picks Sign in). The plugin opens
 * motvin.com to approve and signs itself in; the library closes this once the sign-in lands, then adds what was
 * clicked. As in the Inspiration plugin.
 */
/**
 * True when every colour the drawing uses is light (a white icon, say, picked for a dark canvas): the sheet's white
 * card would hide it, so the card turns dark instead. Multi-colour logos with any dark part keep the white card.
 */
function lightInk(svg: string): boolean {
  const colours = [...svg.matchAll(/(?:fill|stroke|color|stop-color)\s*[=:]\s*["']?\s*(#[0-9a-f]{3,8}|white|black)\b/gi)].map((match) => match[1].toLowerCase());
  if (!colours.length) return false;
  return colours.every((colour) => {
    if (colour === 'white') return true;
    if (colour === 'black') return false;
    const hex = colour.slice(1);
    const full = hex.length <= 4 ? hex.slice(0, 3).replace(/./g, (c) => c + c) : hex.slice(0, 6);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6;
  });
}

function SignInSheet({ pending, direct, onClose }: { pending: Pending | null; direct?: boolean; onClose: () => void }) {
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => () => pairing?.cancel(), [pairing]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);

  const begin = () => {
    setFailure(null);
    const next = startPairing();
    setPairing(next);
    toMain({ type: 'open-url', url: next.url });
    next.done.catch((error: Error) => {
      setPairing(null);
      if (error.message !== 'Cancelled') setFailure(error.message);
    });
  };

  useEffect(() => {
    if (direct) begin();
  }, []);

  return (
    <div class="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="signin-title">
        <button class="icon-button sheet-close" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
        <div class="sheet-hero" aria-hidden="true">
          {pending?.svg ? (
            <span class={lightInk(pending.svg) ? 'hero-art on-dark' : 'hero-art'}>
              <Art svg={pending.svg} />
              <span class="hero-plus">
                <Icon name="plus" size={14} />
              </span>
            </span>
          ) : (
            <span class="hero-logo">
              <Logo />
            </span>
          )}
        </div>
        {pairing ? (
          <>
            <h1 id="signin-title">Finish in your browser</h1>
            <p class="sheet-sub">Approve on motvin.com — this panel signs in by itself{pending ? ' and adds it' : ''}.</p>
            <div class="sheet-code">
              <span class="muted small">Your code</span>
              <strong>{pairing.code}</strong>
              <span class="muted small">Allow only if the page shows the same code</span>
            </div>
            <p class="sheet-waiting">
              <span class="spinner" aria-hidden="true" /> Waiting for approval…
            </p>
            <div class="sheet-actions">
              <button class="secondary wide" onClick={() => toMain({ type: 'open-url', url: pairing.url })}>
                <Icon name="external" size={16} /> Open the page again
              </button>
              <button class="link-button" onClick={() => { pairing.cancel(); if (direct) onClose(); }}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            <h1 id="signin-title">{pending ? 'Sign in to add this' : 'Sign in to Motvin'}</h1>
            <p class={pending ? 'sheet-sub one-line' : 'sheet-sub'}>{pending ? pending.title : 'Add icons, logos and illustrations to your canvas with your Motvin account.'}</p>
            <div class="sheet-actions">
              <button class="primary wide sheet-cta" onClick={begin}>
                Sign in with Motvin
              </button>
              <button class="link-button" onClick={onClose}>
                Keep browsing
              </button>
            </div>
          </>
        )}
        {failure ? <p class="error">{failure}</p> : null}
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────── library

interface Filters {
  style?: string;
  category?: string;
  set?: string;
}

interface Page {
  library: Library;
  items: LibraryItem[];
  total: number;
  next: number | null;
}

/** What an add or swap that needs a sign-in was for, done once signed in. */
type Waiting = { add?: LibraryItem[]; swap?: LibraryItem; direct?: boolean };

const plural = (count: number, one: string, many: string) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
const noun = (library: Library, count: number) => (library === 'icons' ? (count === 1 ? 'icon' : 'icons') : library === 'logos' ? (count === 1 ? 'logo' : 'logos') : count === 1 ? 'illustration' : 'illustrations');

function LibraryPanel({ email, prefs, changePrefs }: { email: string | null; prefs: Prefs; changePrefs: (change: Partial<Prefs>) => void }) {
  const library = prefs.library;
  const [signIn, setSignIn] = useState<Waiting | null>(null);
  useEffect(() => {
    if (!email || !signIn) return;
    setSignIn(null);
    if (signIn.add) void addItems(signIn.add);
    else if (signIn.swap) void swapWith(signIn.swap);
  }, [email]);

  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const [meta, setMeta] = useState<LibraryMeta | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [menu, setMenu] = useState(false);
  const [compact, setCompact] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<LibraryItem[]>([]);
  // Swap: with layers selected on the canvas, a click replaces them instead of adding.
  const [swapping, setSwapping] = useState(false);
  const [canvas, setCanvas] = useState(() => canvasSelection);
  const [farDown, setFarDown] = useState(false);
  // Recent: the grid shows what was added lately in this library instead of the search results.
  const [showRecent, setShowRecent] = useState(false);
  const [touring, setTouring] = useState(!prefs.welcomed);
  const searchBox = useRef<HTMLInputElement>(null);
  const lastScroll = useRef(0);
  const request = useRef(0);
  const list = useRef<HTMLDivElement>(null);

  // The header and controls float over the list; the list is padded by their height (as in the Inspiration plugin).
  const chrome = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = chrome.current;
    if (!box) return;
    const measure = () => {
      const header = box.querySelector<HTMLElement>('.top');
      box.parentElement?.style.setProperty('--chrome-h', `${box.offsetHeight}px`);
      box.parentElement?.style.setProperty('--top-h', `${header?.offsetHeight ?? 0}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (compact) setMenu(false);
  }, [compact]);

  // The account menu closes on a click anywhere outside it (or Escape), like the other menus.
  const account = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const outside = (event: MouseEvent) => {
      if (!account.current?.contains(event.target as Node)) setMenu(false);
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setMenu(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);
  const openSite = (url: string) => {
    setMenu(false);
    toMain({ type: 'open-url', url });
  };

  // What is selected on the canvas, as it changes: Swap needs layers to replace.
  useEffect(() => {
    const stop = onMain((message) => {
      if (message.type !== 'selection') return;
      setCanvas({ count: message.count, frame: message.frame, items: message.items });
      if (!message.count) setSwapping(false);
    });
    // Anything Figma said between the first draw and now (the selection sent with the sign-in).
    setCanvas(canvasSelection);
    return stop;
  }, []);

  const startTour = () => {
    list.current?.scrollTo({ top: 0 });
    setCompact(false);
    setShowFilters(false);
    setSelecting(false);
    setTouring(true);
  };
  const endTour = () => {
    setTouring(false);
    if (!prefs.welcomed) changePrefs({ welcomed: true });
  };

  // A different library is a different set of styles, categories and sets: no filter is carried over.
  const chooseLibrary = (value: Library) => {
    if (value === library) return;
    changePrefs({ library: value });
    setFilters({});
    setPicked([]);
  };

  useEffect(() => {
    setMeta(null);
    let current = true;
    libraryMeta(library)
      .then((next) => current && setMeta(next))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [library]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 350);
    const settled = setTimeout(() => remember(typed), 2000);
    return () => {
      clearTimeout(timer);
      clearTimeout(settled);
    };
  }, [typed]);

  /** Newest first, no repeats (ignoring case), at most RECENT_MAX. */
  const remember = (value: string) => {
    const term = value.trim();
    if (term.length < 2) return;
    const lower = term.toLowerCase();
    if (prefs.recent[0]?.toLowerCase() === lower) return;
    const rest = prefs.recent.filter((item, index) => item.toLowerCase() !== lower && !(index === 0 && lower.startsWith(item.toLowerCase())));
    changePrefs({ recent: [term, ...rest].slice(0, RECENT_MAX) });
  };
  const forget = (term: string) => changePrefs({ recent: prefs.recent.filter((item) => item !== term) });

  const fetchPage = async (offset: number): Promise<Page> => {
    const { items, total } = await searchLibrary(library, { q: search, ...filters }, offset);
    return { library, items, total, next: offset + PAGE_SIZE < total ? offset + PAGE_SIZE : null };
  };

  const questionKey = JSON.stringify([library, search, filters]);
  // The first page whenever what is asked for changes; an answer to an older question is dropped.
  useEffect(() => {
    const mine = ++request.current;
    setLoading(true);
    setFailure(null);
    setPage(null);
    list.current?.scrollTo({ top: 0 });
    setCompact(false);
    fetchPage(0)
      .then((next) => mine === request.current && setPage(next))
      .catch((error) => mine === request.current && setFailure((error as Error).message))
      .finally(() => mine === request.current && setLoading(false));
  }, [questionKey]);

  const loadMore = () => {
    if (!page || page.next === null || loading) return;
    const mine = request.current;
    setLoading(true);
    fetchPage(page.next)
      .then((next) => mine === request.current && setPage({ ...next, items: [...page.items, ...next.items] }))
      .catch((error) => mine === request.current && setFailure((error as Error).message))
      .finally(() => mine === request.current && setLoading(false));
  };

  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!end.current) return;
    const observer = new IntersectionObserver((entries) => entries[0].isIntersecting && loadMore(), { root: list.current, rootMargin: '400px' });
    observer.observe(end.current);
    return () => observer.disconnect();
  });

  // "/" jumps to the search box.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === '/' && document.activeElement !== searchBox.current) {
        event.preventDefault();
        searchBox.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const flash = (text: string, error = false) => {
    setToast({ text, error });
    setTimeout(() => setToast((current) => (current?.text === text ? null : current)), 3500);
  };

  /** Keeps what was just added at the front of this library's Recent, without repeats. */
  const markUsed = (items: LibraryItem[]) => {
    const used = (prefs.used[library] ?? []) as LibraryItem[];
    const fresh = [...items].reverse();
    const next = [...fresh, ...used.filter((old) => !fresh.some((item) => item.id === old.id))].slice(0, RECENT_ITEMS);
    changePrefs({ used: { ...prefs.used, [library]: next } });
  };
  const recentItems = (prefs.used[library] ?? []) as LibraryItem[];

  /** One or several items onto the canvas: in view, in rows (per library section, or loose). */
  const addItems = async (items: LibraryItem[]) => {
    if (adding || !items.length) return;
    if (!email) return setSignIn({ add: items });
    remember(search);
    setAdding(true);
    try {
      await place({ type: 'place-items', items: items.map((item) => placedItem(library, item, prefs)), placement: 'view', layout: prefs.layout === 'free' ? 'free' : 'group' });
      markUsed(items);
      flash(items.length === 1 ? `Added ${prettyName(items[0].name)}` : `Added ${plural(items.length, noun(library, 1), noun(library, 2))}`);
    } catch (error) {
      if (error instanceof SignedOutError) setSignIn({ add: items });
      else flash((error as Error).message, true);
    } finally {
      setAdding(false);
    }
  };

  /** Swap: the selected layers give way to this item, in their place and size. */
  const swapWith = async (item: LibraryItem) => {
    if (adding) return;
    if (!email) return setSignIn({ swap: item });
    if (!canvas.count) {
      setSwapping(false);
      return flash('Select the layers to swap on the canvas first', true);
    }
    setAdding(true);
    try {
      const count = await place({ type: 'swap-items', item: placedItem(library, item, prefs) });
      markUsed([item]);
      flash(`Added ${prettyName(item.name)} in place of ${plural(count, 'layer', 'layers')}`);
    } catch (error) {
      flash((error as Error).message, true);
    } finally {
      setAdding(false);
    }
  };

  /** Recolour: the Motvin items selected on the canvas, painted in the colour picked here (or the default ink). */
  const [recoloring, setRecoloring] = useState(false);
  useEffect(() => {
    if (!canvas.items) setRecoloring(false);
  }, [canvas.items]);
  const recolor = (picked: string, keepOpen = false) => {
    if (!keepOpen) setRecoloring(false);
    if (!canvas.items) return flash('Select Motvin items on the canvas first', true);
    const color = picked.toUpperCase();
    const stop = onMain((reply) => {
      if (reply.type === 'recolored') {
        stop();
        if (!reply.count) flash(reply.kept === 1 ? 'This one keeps its own colours' : 'These keep their own colours', true);
        else flash(`Recoloured ${plural(reply.count, 'item', 'items')} to ${color}${reply.kept ? ` · ${reply.kept} kept their own colours` : ''}`);
      } else if (reply.type === 'place-failed') {
        stop();
        flash(reply.message, true);
      }
    });
    toMain({ type: 'recolor-items', color });
  };

  /** Set board: the Motvin items selected on the canvas, copied onto a titled board with their names. */
  const makeBoard = async () => {
    if (adding) return;
    if (canvas.items < 2) return flash('Select 2 or more Motvin items on the canvas', true);
    setAdding(true);
    try {
      await place({ type: 'make-board' });
      flash(`Added a set board of ${plural(canvas.items, 'item', 'items')}`);
    } catch (error) {
      flash((error as Error).message, true);
    } finally {
      setAdding(false);
    }
  };

  /** A tile, dragged out of the panel and let go over the canvas: Figma drops it there (code.ts on 'drop'). */
  const dropItem = (item: LibraryItem, event: DragEvent) => {
    // Let go inside the panel: nothing to drop.
    if (event.clientX >= 0 && event.clientY >= 0 && event.clientX <= window.innerWidth && event.clientY <= window.innerHeight) return;
    if (!email) return setSignIn({ add: [item] });
    const data: DropData = { motvin: 1, item: placedItem(library, item, prefs) };
    parent.postMessage({ pluginDrop: { clientX: event.clientX, clientY: event.clientY, items: [], dropMetadata: JSON.stringify(data) } }, '*');
    remember(search);
    markUsed([item]);
    flash(`Added ${prettyName(item.name)}`);
  };

  const isPicked = (id: string) => picked.some((item) => item.id === id);
  // From the latest list, so quick clicks one after another all count.
  const togglePicked = (item: LibraryItem) =>
    setPicked((current) => {
      if (current.some((one) => one.id === item.id)) return current.filter((one) => one.id !== item.id);
      if (current.length >= MAX_PICKED) {
        flash(`Up to ${MAX_PICKED} at a time`, true);
        return current;
      }
      return [...current, item];
    });
  const stopSelecting = () => {
    setSelecting(false);
    setPicked([]);
  };
  const addPicked = async () => {
    await addItems(picked);
    stopSelecting();
  };

  const onTile = (item: LibraryItem) => {
    if (selecting) return togglePicked(item);
    if (swapping) return void swapWith(item);
    void addItems([item]);
  };

  const setFilter = (key: keyof Filters, value: string) => setFilters((current) => ({ ...current, [key]: value || undefined }));
  const filtered = Object.values(filters).some(Boolean);
  const moreSet = [filters.category, filters.set].filter(Boolean).length;
  const clearSearch = () => {
    setTyped('');
    setSearch('');
  };
  const reset = () => {
    clearSearch();
    setFilters({});
  };
  const filterName = (key: keyof Filters, value: string) =>
    key === 'style' ? meta?.styles.find((style) => style.value === value)?.label ?? value : key === 'set' ? meta?.sets.find((set) => set.value === value)?.label ?? value : value;

  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && document.documentElement.classList.contains('figma-dark'));
  const preview = PREVIEW[library][prefs.size];
  // On dark tiles the default near-black ink would vanish, so tiles draw it light; what is added keeps the real colour.
  const ink = inkOf(prefs.color);
  const tileSvg = (item: LibraryItem) => renderItem(library, item, { color: dark && ink.toUpperCase() === DEFAULT_INK ? '#F2F2F4' : ink, stroke: prefs.stroke }, preview);
  // The sign-in sheet shows it on a white card: always the real colour.
  const cardSvg = (item: LibraryItem) => renderItem(library, item, { color: ink, stroke: prefs.stroke }, 48);
  const sizes = SIZES[library];

  return (
    <div class={`library lib-${library}${compact ? ' compact' : ''}`}>
      <div class="chrome" ref={chrome}>
        <header class="top">
          <Logo />
          <span class="spacer" />
          <button class="try-icons" onClick={() => toMain({ type: 'open-url', url: INSPIRATION_PLUGIN })} title="Motvin — Inspiration, on Figma Community">
            <TryMark />
            Try Inspirations
          </button>
          <button class="icon-button" title={dark ? 'Switch to light' : 'Switch to dark'} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} onClick={() => changePrefs({ theme: dark ? 'light' : 'dark' })}>
            <span class={dark ? 'theme-icon is-dark' : 'theme-icon'}>
              <Icon name="sun" size={24} />
              <Icon name="moon" size={24} />
            </span>
          </button>
          <div class="account" ref={account}>
            <button class="icon-button" onClick={() => setMenu(!menu)} aria-label="Menu" aria-expanded={menu}>
              <Icon name="menu" size={22} />
            </button>
            {menu ? (
              // As in the Inspiration plugin (and motvin.com's profile menu): who you are and one wide button, then a
              // grey panel of site links, Log out, and the legal links. The links only open motvin.com pages.
              <div class="menu">
                {email ? (
                  <div class="menu-id">
                    <div class="menu-idtext">
                      <p class="menu-name">{email.split('@')[0]}</p>
                      <p class="menu-email">{email}</p>
                    </div>
                    <span class="menu-avatar" aria-hidden="true">{email.charAt(0).toUpperCase()}</span>
                  </div>
                ) : null}
                {email ? (
                  <button class="menu-wide" onClick={() => openSite(`${SITE}/${library}`)}>Open Motvin {LIBRARY_LABEL[library]}</button>
                ) : (
                  <button class="menu-wide" onClick={() => { setMenu(false); setSignIn({ direct: true }); }}>Sign in</button>
                )}
                <div class="menu-panel">
                  <button class="menu-item" onClick={() => openSite(`${SITE}/inspirations/new`)}>
                    <span class="menu-lead"><Icon name="party" size={18} /> Week’s new apps</span>
                  </button>
                  <div class="menu-rule" />
                  <button class="menu-item" onClick={() => openSite(`${SITE}/inspirations`)}>
                    Inspiration library <Icon name="arrow" size={16} />
                  </button>
                  <button class="menu-item" onClick={() => openSite(`${SITE}/updates/`)}>
                    Release notes <Icon name="arrow" size={16} />
                  </button>
                  {email ? (
                    <button class="menu-item danger" onClick={() => { setMenu(false); signOut(); }}>Log out</button>
                  ) : null}
                </div>
                <div class="menu-foot">
                  <span class="menu-legal">
                    <button onClick={() => openSite(`${SITE}/privacy`)}>Privacy</button>
                    <button onClick={() => openSite(`${SITE}/terms`)}>Terms</button>
                    <button onClick={() => openSite(`${SITE}/copyrights`)}>Copyrights</button>
                  </span>
                  <button class="menu-insta" aria-label="Motvin on Instagram" onClick={() => openSite('https://www.instagram.com/motvintool/')}>
                    <Icon name="instagram" size={20} />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </header>

        <div class="controls">
          <div
            class="searchbar"
            onMouseDown={(event) => {
              if (!(event.target as HTMLElement).closest('.dropdown, .clear, input')) {
                event.preventDefault();
                searchBox.current?.focus();
              }
            }}
          >
            <Icon name="search" size={20} />
            <input
              ref={searchBox}
              type="search"
              placeholder={meta ? `Search ${meta.total.toLocaleString()} ${noun(library, 2)}…` : `Search ${noun(library, 2)}…`}
              value={typed}
              onInput={(event) => {
                setTyped((event.target as HTMLInputElement).value);
                setShowRecent(false);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  const value = (event.target as HTMLInputElement).value;
                  setSearch(value.trim());
                  remember(value);
                }
              }}
            />
            {typed ? (
              <button class="clear" aria-label="Clear search" onClick={(event) => { event.preventDefault(); clearSearch(); searchBox.current?.focus(); }}>
                <Icon name="close" size={14} />
              </button>
            ) : null}
            <span class="divider" />
            <Dropdown
              class="platform library-pick"
              label="Library"
              align="right"
              value={library}
              options={(['icons', 'logos', 'illustrations'] as Library[]).map((value) => ({ value, label: LIBRARY_LABEL[value] }))}
              onChange={(value) => chooseLibrary(value as Library)}
            />
          </div>

          <div class="row-controls">
            {/* Shown while the library's details load too (every library has styles and filters), so the row doesn't jump. */}
            {!meta || meta.styles.length > 1 ? (
              <Dropdown
                class="pill"
                label="Style"
                value={filters.style ?? ''}
                clearable
                options={(meta?.styles ?? []).map((style) => ({ value: style.value, label: style.label }))}
                onChange={(value) => setFilter('style', value)}
              />
            ) : null}
            <Dropdown
              class="pill look-size"
              label="Size"
              value={String(prefs.sizes[library])}
              options={sizes.map((value) => ({ value: String(value), label: `${value} px` }))}
              onChange={(value) => changePrefs({ sizes: { ...prefs.sizes, [library]: Number(value) } })}
            />
            {library === 'icons' ? (
              <Dropdown
                class="pill look-stroke"
                label="Stroke"
                value={String(prefs.stroke)}
                options={STROKES.map((value) => ({ value: String(value), label: `${value} px` }))}
                onChange={(value) => changePrefs({ stroke: Number(value) })}
              />
            ) : null}
            <ColorPick color={prefs.color} onChange={(color) => changePrefs({ color })} />
            {!meta || meta.categories.length || meta.sets.length > 1 ? (
              <button class={showFilters || moreSet ? 'pill on' : 'pill'} disabled={!meta} onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters} title="Category and set">
                <Icon name="filter" size={18} />
                {moreSet ? <span class="count-badge">{moreSet}</span> : null}
              </button>
            ) : null}
          </div>

          {showFilters && meta ? (
            <div class="more-filters">
              {meta.categories.length ? (
                <Dropdown class="pill" label="Category" value={filters.category ?? ''} clearable options={meta.categories.map((category) => ({ value: category.value, label: category.value }))} onChange={(value) => setFilter('category', value)} />
              ) : null}
              {meta.sets.length > 1 ? (
                <Dropdown class="pill" label="Set" value={filters.set ?? ''} clearable options={meta.sets.map((set) => ({ value: set.value, label: set.label }))} onChange={(value) => setFilter('set', value)} />
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div
        class={!showRecent && !page && loading ? 'results first-load' : 'results'}
        ref={list}
        onScroll={(event) => {
          const top = (event.currentTarget as HTMLDivElement).scrollTop;
          const moved = top - lastScroll.current;
          if (top < 8 || moved < -6) setCompact(false);
          else if (top > 48 && moved > 6) setCompact(true);
          if (Math.abs(moved) > 6 || top < 8) lastScroll.current = top;
          setFarDown(top > 900);
        }}
      >
        {prefs.recent.length || filtered ? (
          <div class="chips" aria-label="Recent searches">
            {(Object.entries(filters) as [keyof Filters, string | undefined][])
              .filter(([, value]) => value)
              .map(([key, value]) => (
                <Chip key={`${key}:${value}`} on label={filterName(key, value as string)} onClose={() => setFilter(key, '')} />
              ))}
            {prefs.recent.map((term) => (
              <Chip
                key={term}
                on={term.toLowerCase() === typed.trim().toLowerCase()}
                recent
                label={term}
                onClick={() => setTyped(term)}
                onClose={() => {
                  if (term.toLowerCase() === typed.trim().toLowerCase()) clearSearch();
                  forget(term);
                }}
              />
            ))}
          </div>
        ) : null}
        {showRecent ? (
          <>
            {recentItems.length ? (
            <div class="recent-head">
              <strong>Recently added</strong>
              <span class="muted">{recentItems.length ? plural(recentItems.length, noun(library, 1), noun(library, 2)) : ''}</span>
              <span class="spacer" />
              {recentItems.length ? (
                <button class="link-button" onClick={() => changePrefs({ used: { ...prefs.used, [library]: [] } })}>
                  Clear
                </button>
              ) : null}
            </div>
            ) : null}
            {recentItems.length ? (
              <div class={`tiles size-${prefs.size} ${library}`}>
                {recentItems.map((item) => (
                  <Tile key={item.id} item={item} svg={tileSvg(item)} note={swapping ? 'Swap' : 'Add'} busy={adding} selecting={selecting} picked={isPicked(item.id)} ownColors={!recolorable(item)} onClick={() => onTile(item)} onDrop={(event) => dropItem(item, event)} />
                ))}
              </div>
            ) : (
              <div class="empty centered">
                <span class="empty-icon"><Icon name="history" size={28} /></span>
                <strong>Nothing added yet</strong>
                <p class="muted">{LIBRARY_LABEL[library]} you add to your canvas show up here, ready to add again.</p>
                <button class="secondary" onClick={() => setShowRecent(false)}>
                  Browse {noun(library, 2)}
                </button>
              </div>
            )}
          </>
        ) : null}
        {showRecent ? null : failure ? <p class="error">{failure}</p> : null}
        {!showRecent && page && !page.items.length && !loading ? (
          <div class="empty">
            <span class="empty-icon"><Icon name="empty" size={28} /></span>
            <strong>No {noun(page.library, 2)} found</strong>
            <p class="muted">
              {search ? `Nothing matches “${search}”${filtered ? ' with these filters' : ''}.` : 'Nothing matches these filters.'} Try {filtered ? 'fewer filters or ' : ''}other words, or another library.
            </p>
            {filtered || typed ? (
              <button class="secondary" onClick={reset}>
                Clear search and filters
              </button>
            ) : null}
          </div>
        ) : null}
        {!showRecent && !page && loading ? (
          <div class={`tiles size-${prefs.size} ${library}`} aria-hidden="true">
            {/* More than fit, so the whole visible area is filled; .results.first-load hides the overflow. */}
            {Array.from({ length: 96 }, () => (
              <div class="tile skeleton">
                <span class="tile-art" />
              </div>
            ))}
          </div>
        ) : null}
        {!showRecent && page ? (
          <div class={`tiles size-${prefs.size} ${page.library}`}>
            {page.items.map((item) => (
              <Tile
                key={item.id}
                item={item}
                svg={tileSvg(item)}
                note={swapping ? 'Swap' : 'Add'}
                busy={adding}
                selecting={selecting}
                picked={isPicked(item.id)}
                ownColors={!recolorable(item)}
                onClick={() => onTile(item)}
               
                onDrop={(event) => dropItem(item, event)}
              />
            ))}
          </div>
        ) : null}
        {!showRecent && loading && page ? <p class="center muted small">Loading more…</p> : null}
        <div ref={end} class="end" />
      </div>

      {farDown ? (
        <button class="to-top" aria-label="Back to top" title="Back to top" onClick={() => list.current?.scrollTo({ top: 0, behavior: 'smooth' })}>
          <Icon name="up" size={18} />
        </button>
      ) : null}

      {selecting ? (
        <footer class="bottom selecting">
          <button class="icon-button" aria-label="Stop selecting" title="Stop selecting" onClick={stopSelecting}>
            <Icon name="close" size={18} />
          </button>
          <span class="picked-count">{picked.length ? `${picked.length} selected` : `Tap ${noun(library, 2)} to select`}</span>
          <span class="spacer" />
          {picked.length ? (
            <button class="link-button" onClick={() => setPicked([])}>
              Clear
            </button>
          ) : null}
          <button class="primary add-picked" disabled={!picked.length || adding} onClick={addPicked}>
            <Icon name="plus" size={16} />
            {picked.length ? `Add ${picked.length} to canvas` : 'Add to canvas'}
          </button>
        </footer>
      ) : swapping ? (
        <footer class="bottom selecting swapping">
          <button class="icon-button" aria-label="Stop swapping" title="Stop swapping" onClick={() => setSwapping(false)}>
            <Icon name="close" size={18} />
          </button>
          <span class="picked-count">
            <Icon name="swap" size={17} /> Click {library === 'icons' ? 'an icon' : library === 'logos' ? 'a logo' : 'an illustration'} to swap {plural(canvas.count, 'layer', 'layers')}
          </span>
          <span class="spacer" />
          <button class="primary" onClick={() => setSwapping(false)}>
            Done
          </button>
        </footer>
      ) : (
        <footer class="bottom">
          <button
            class={showRecent ? 'recent-button on' : 'recent-button'}
            aria-pressed={showRecent}
            title={showRecent ? 'Back to search' : `Recently added ${noun(library, 2)}`}
            onClick={() => {
              list.current?.scrollTo({ top: 0 });
              setShowRecent(!showRecent);
            }}
          >
            <Icon name="history" size={16} />
            Recent
            {recentItems.length ? <span class="recent-count">{recentItems.length}</span> : null}
          </button>
          <div class="quick" role="group" aria-label="Quick actions">
            <button class="quick-button" data-tip="Select several" aria-label="Select several, then add them together" onClick={() => setSelecting(true)} disabled={!page?.items.length}>
              <Icon name="select" size={20} />
            </button>
            <button
              class={canvas.count ? 'quick-button' : 'quick-button'}
              data-tip={canvas.count ? `Swap ${plural(canvas.count, 'selected layer', 'selected layers')}` : 'Swap: select layers on the canvas'}
              aria-label="Swap: replace the layers selected on the canvas with the next one you click"
              onClick={() => (canvas.count ? setSwapping(true) : flash('Select the layers to swap on the canvas first', true))}
            >
              <Icon name="swap" size={20} />
              {canvas.count ? <span class="quick-count">{canvas.count}</span> : null}
            </button>
            <div class="recolor-wrap">
              <button
                class={recoloring ? 'quick-button on' : 'quick-button'}
                data-tip={recoloring ? undefined : 'Recolour'}
                aria-label="Recolour the Motvin items selected on the canvas"
                aria-expanded={recoloring}
                onClick={() => (canvas.items ? setRecoloring(!recoloring) : flash('Select Motvin items on the canvas first', true))}
              >
                <Icon name="recolor" size={20} />
              </button>
              {recoloring ? <RecolorMenu count={canvas.items} current={inkOf(prefs.color)} onPick={recolor} onClose={() => setRecoloring(false)} /> : null}
            </div>
            <button class="quick-button" data-tip="Set board" aria-label="Put the Motvin items selected on the canvas on a set board" onClick={makeBoard}>
              <Icon name="board" size={20} />
              {canvas.items > 1 ? <span class="quick-count">{canvas.items}</span> : null}
            </button>
          </div>
          <span class="spacer" />
          <div class="sizes" role="radiogroup" aria-label="Tile size">
            {(['s', 'm', 'l'] as Prefs['size'][]).map((size) => (
              <button role="radio" aria-checked={prefs.size === size} class={prefs.size === size ? 'size on' : 'size'} onClick={() => changePrefs({ size })} title={SIZE_LABEL[size]}>
                <span class={`dot dot-${size}`} />
              </button>
            ))}
          </div>
          <Settings
            prefs={prefs}
            changePrefs={changePrefs}
            email={email}
            canReset={filtered || Boolean(typed)}
            onReset={reset}
            onOpenSite={() => toMain({ type: 'open-url', url: `${SITE}/${library}` })}
            onSignIn={() => setSignIn({ direct: true })}
            onSignOut={() => signOut()}
            onTour={startTour}
            onResetPlugin={() => {
              changePrefs({ ...DEFAULT_PREFS, welcomed: true });
              toMain({ type: 'reset-size' });
              reset();
              flash('Plugin reset to its default settings');
            }}
          />
        </footer>
      )}

      {signIn ? (
        <SignInSheet
          pending={
            signIn.add?.length
              ? { svg: cardSvg(signIn.add[0]), title: signIn.add.length === 1 ? prettyName(signIn.add[0].name) : plural(signIn.add.length, noun(library, 1), noun(library, 2)) }
              : signIn.swap
                ? { svg: cardSvg(signIn.swap), title: prettyName(signIn.swap.name) }
                : null
          }
          direct={signIn.direct}
          onClose={() => setSignIn(null)}
        />
      ) : null}
      {touring && page && !signIn ? <Tour onDone={endTour} /> : null}
      {toast ? <Toast text={toast.text} error={toast.error} onClose={() => setToast(null)} /> : null}
      <ResizeEdges />
    </div>
  );
}

/** One item: click to add (or swap, or tick); drag out onto the canvas to drop it there. */
function Tile({ item, svg, note, busy, selecting, picked, ownColors, onClick, onDrop }: { item: LibraryItem; svg: string; note: string; busy: boolean; selecting: boolean; picked: boolean; ownColors: boolean; onClick: () => void; onDrop: (event: DragEvent) => void }) {
  const name = prettyName(item.name);
  return (
    <button
      class={`tile${selecting ? ' selecting' : ''}${picked ? ' picked' : ''}`}
      onClick={onClick}
      disabled={busy}
      draggable={!selecting}
      onDragStart={(event) => {
        // Drag just the item, not the tile with its hover fill and name pill.
        const tile = event.currentTarget as HTMLElement;
        const art = tile.querySelector('.tile-art');
        if (!event.dataTransfer || !art) return;
        event.dataTransfer.effectAllowed = 'copy';
        const ghost = document.createElement('div');
        ghost.className = 'drag-ghost';
        ghost.style.width = `${(art as HTMLElement).offsetWidth}px`;
        ghost.appendChild(art.cloneNode(true));
        document.body.appendChild(ghost);
        event.dataTransfer.setDragImage(ghost, ghost.offsetWidth / 2, ghost.offsetHeight / 2);
        requestAnimationFrame(() => ghost.remove());
        tile.classList.add('dragging');
      }}
      onDragEnd={(event) => {
        (event.currentTarget as HTMLElement).classList.remove('dragging');
        onDrop(event as DragEvent);
      }}
      aria-pressed={selecting ? picked : undefined}
      aria-label={selecting ? `Select ${name}` : `${note} ${name}`}
      data-tip={note === 'Swap' && !selecting ? `Swap · ${item.name}` : item.name}
      onMouseEnter={(event) => {
        // Tiles near either side of the grid anchor their name pill to that side, so it stays inside the panel.
        const tile = event.currentTarget as HTMLElement;
        const grid = tile.parentElement?.getBoundingClientRect();
        const box = tile.getBoundingClientRect();
        if (!grid) return;
        tile.dataset.edge = box.left - grid.left < 64 ? 'start' : grid.right - box.right < 64 ? 'end' : '';
      }}
    >
      <span class="tile-art">
        <Art svg={svg} />
      </span>
      {selecting ? <Tick on={picked} /> : null}
    </button>

  );
}

/**
 * The colour items are added in, picked as in the Inspiration plugin's colour filter (and motvin.com's): a dot that
 * opens a hex field and round swatches, five to a row. Black and white lead, since icons need them most; the purple
 * is Motvin's own. Applies to every recolourable item; colour styles keep their own colours.
 */
const SWATCHES = [
  { label: 'Black', value: '#0F1116' },
  { label: 'White', value: '#FFFFFF' },
  { label: 'Red', value: '#E5484D' },
  { label: 'Orange', value: '#F76B15' },
  { label: 'Yellow', value: '#F5C518' },
  { label: 'Green', value: '#30A46C' },
  { label: 'Teal', value: '#12A594' },
  { label: 'Blue', value: '#0090FF' },
  { label: 'Purple', value: '#874FFF' },
  { label: 'Pink', value: '#E93D82' },
];

/** The colour dot before any colour is picked (the same as Inspirations'). */
const RAINBOW = 'conic-gradient(#e5484d, #f76b15, #f5c518, #30a46c, #12a594, #0090ff, #8e4ec6, #e93d82, #e5484d)';

function ColorPick({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  // The colour square beside the hex field opens a picker for any colour.
  const [picking, setPicking] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => !root.current?.contains(event.target as Node) && setOpen(false);
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const hex = (value: string) => {
    const bare = value.trim().replace(/^#/, '');
    return /^[0-9a-f]{6}$/i.test(bare) ? `#${bare.toUpperCase()}` : /^[0-9a-f]{3}$/i.test(bare) ? `#${bare.split('').map((c) => c + c).join('').toUpperCase()}` : null;
  };
  const current = color.toUpperCase();
  const named = SWATCHES.find((swatch) => swatch.value === current);
  return (
    <div class={`color-filter${open ? ' open' : ''}`} ref={root}>
      <button
        type="button"
        class="pill color-pill"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={color ? `Colour: ${named?.label ?? current}` : 'Colour: their own'}
        title={color ? `Colour · ${named?.label ?? current}` : 'Colour'}
        onClick={() => setOpen(!open)}
      >
        {/* A rainbow until a colour is picked, as in Inspirations. */}
        <span class={current === '#FFFFFF' ? 'color-dot light' : 'color-dot'} style={{ background: color || RAINBOW }} />
      </button>
      {open ? (
        <div class="color-menu">
          <div class="color-field">
            <button
              type="button"
              class={picking ? 'color-preview on' : 'color-preview'}
              style={{ background: hex(typed) ?? (color || undefined) }}
              aria-expanded={picking}
              aria-label={picking ? 'Hide colour picker' : 'Pick any colour'}
              title={picking ? 'Hide colour picker' : 'Pick any colour'}
              onClick={() => setPicking(!picking)}
            />
            <input
              value={typed}
              placeholder={current || '#000000'}
              aria-label="Hex colour"
              spellcheck={false}
              onInput={(event) => {
                const value = (event.target as HTMLInputElement).value;
                setTyped(value);
                const picked = hex(value);
                if (picked) onChange(picked);
              }}
            />
          </div>
          {picking ? (
            <ColorArea
              color={current || '#874FFF'}
              onChange={(next) => {
                setTyped('');
                onChange(next);
              }}
            />
          ) : null}
          <div class="swatches">
            {SWATCHES.map((swatch) => {
              const on = swatch.value === current;
              return (
                <button
                  type="button"
                  class={`swatch${on ? ' on' : ''}${swatch.value === '#0F1116' ? ' mono' : ''}${swatch.value === '#FFFFFF' ? ' white' : ''}`}
                  style={{ background: swatch.value }}
                  aria-pressed={on}
                  title={swatch.label}
                  aria-label={swatch.label}
                  onClick={() => {
                    setTyped('');
                    onChange(swatch.value);
                  }}
                />
              );
            })}
          </div>
          {color ? (
            <button
              type="button"
              class="color-clear"
              onClick={() => {
                setTyped('');
                onChange('');
              }}
            >
              Reset colour
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Recolour's menu, over the bottom bar: the same swatches and hex field as the colour pill. A click on a swatch (or
 * a full hex typed and Enter) paints the selected items at once; the menu closes.
 */
function RecolorMenu({ count, current, onPick, onClose }: { count: number; current: string; onPick: (color: string, keepOpen?: boolean) => void; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const [picking, setPicking] = useState(false);
  const [shown, setShown] = useState(current.toUpperCase());
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  useEffect(() => {
    const outside = (event: MouseEvent) => !root.current?.parentElement?.contains(event.target as Node) && onClose();
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  const bare = typed.trim().replace(/^#/, '');
  const hex = /^[0-9a-f]{6}$/i.test(bare) ? `#${bare.toUpperCase()}` : /^[0-9a-f]{3}$/i.test(bare) ? `#${bare.split('').map((c) => c + c).join('').toUpperCase()}` : null;
  return (
    <div class="color-menu recolor-menu" ref={root} role="dialog" aria-label={`Recolour ${plural(count, 'item', 'items')}`}>
      <div class="color-field">
        <button
          type="button"
          class={picking ? 'color-preview on' : 'color-preview'}
          style={{ background: hex ?? shown }}
          aria-expanded={picking}
          aria-label={picking ? 'Hide colour picker' : 'Pick any colour'}
          title={picking ? 'Hide colour picker' : 'Pick any colour'}
          onClick={() => setPicking(!picking)}
        />
        <input
          value={typed}
          placeholder={shown}
          aria-label="Hex colour, then Enter"
          spellcheck={false}
          onInput={(event) => setTyped((event.target as HTMLInputElement).value)}
          onKeyDown={(event) => event.key === 'Enter' && hex && onPick(hex)}
        />
      </div>
      {picking ? (
        <ColorArea
          color={shown}
          onChange={(next) => {
            // Dragging paints the items live, a moment after the pointer rests; the menu stays open.
            setTyped('');
            setShown(next.toUpperCase());
            clearTimeout(timer.current);
            timer.current = window.setTimeout(() => onPick(next, true), 250);
          }}
        />
      ) : null}
      <div class="swatches">
        {SWATCHES.map((swatch) => (
          <button
            type="button"
            class={`swatch${swatch.value === '#0F1116' ? ' mono' : ''}${swatch.value === '#FFFFFF' ? ' white' : ''}`}
            style={{ background: swatch.value }}
            title={swatch.label}
            aria-label={swatch.label}
            onClick={() => onPick(swatch.value)}
          />
        ))}
      </div>
    </div>
  );
}

/** A recent search (with × to forget it), or a filter in use. */
function Chip({ label, on, recent, onClick, onClose }: { label: string; on?: boolean; recent?: boolean; onClick?: () => void; onClose?: () => void }) {
  const closable = on || recent;
  return (
    <span class={`chip${on ? ' on' : ''}${closable ? ' closable' : ''}`}>
      <button class="chip-label" onClick={onClick} disabled={!onClick} title={recent ? `Search “${label}” again` : undefined}>
        {recent ? <Icon name="history" size={15} /> : null}
        <span>{label}</span>
      </button>
      {closable ? (
        <button class="chip-close" aria-label={recent ? `Remove “${label}” from recent searches` : `Remove ${label}`} onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      ) : null}
    </span>
  );
}

/** The tick in the corner of a tile while selecting. */
function Tick({ on }: { on: boolean }) {
  return <span class={on ? 'tick on' : 'tick'} aria-hidden="true">{on ? <Icon name="check" size={13} /> : null}</span>;
}

const EDGES: ResizeEdge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/** Resizing the panel from any edge or corner (as the Inspiration plugin: Figma has no resize for plugin windows). */
function ResizeEdges() {
  const start = (edge: ResizeEdge) => (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const grip = event.currentTarget as HTMLElement;
    const from = { x: event.screenX, y: event.screenY };
    let frame = 0;
    let done = false;
    let moved = { dx: 0, dy: 0 };
    toMain({ type: 'resize-start' });
    const move = (next: PointerEvent) => {
      if (next.buttons === 0) return end();
      moved = { dx: next.screenX - from.x, dy: next.screenY - from.y };
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        toMain({ type: 'resize', edge, ...moved });
      });
    };
    function end() {
      if (done) return;
      done = true;
      cancelAnimationFrame(frame);
      toMain({ type: 'resize', edge, ...moved, save: true });
      grip.removeEventListener('lostpointercapture', end);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      document.documentElement.classList.remove('resizing', `resizing-${edge}`);
    }
    document.documentElement.classList.add('resizing', `resizing-${edge}`);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    try {
      grip.setPointerCapture(event.pointerId);
      grip.addEventListener('lostpointercapture', end);
    } catch {
      // Capture is a nicety; the window listeners above carry the drag without it.
    }
  };
  return (
    <>
      {EDGES.map((edge) => (
        <div key={edge} class={`resize-edge edge-${edge}`} aria-hidden="true" onPointerDown={start(edge)}>
          {edge === 'se' ? (
            <svg width="8" height="8" viewBox="0 0 10 10">
              <path d="M9 1 1 9M9 5 5 9" />
            </svg>
          ) : null}
        </div>
      ))}
    </>
  );
}

/** The note at the bottom of the panel; "Added…" gets a green tick before it. */
function Toast({ text, error, onClose }: { text: string; error?: boolean; onClose: () => void }) {
  const done = !error && text.startsWith('Added');
  return (
    <div class={error ? 'toast is-error' : 'toast'} role={error ? 'alert' : 'status'}>
      {done ? (
        <span class="toast-mark" aria-hidden="true">
          <Icon name="check" size={13} />
        </span>
      ) : null}
      <span class="toast-text">{text}</span>
      <button class="toast-close" aria-label="Close" title="Close" onClick={onClose}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
