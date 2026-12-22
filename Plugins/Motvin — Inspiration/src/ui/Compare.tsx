import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { PLATFORM_LABEL, type Platform, type Screen } from '../shared';
import { asset, getJson, thumbnail } from './api';
import { Dropdown } from './Dropdown';
import { Icon } from './icons';

/**
 * Compare, as on motvin.com ("Arattai vs Netflix"): one screen type of two apps side by side. The panel opens with
 * the app and type of the screen it was started from; the other app is picked from the apps that have that type,
 * most screens first (the same list as motvin.com's /type-apps). ← → move both sides together, ⇄ swaps the apps,
 * and a thumbnail moves only its own side. "Add to canvas" places both apps' screens as two rows on one board.
 * Only search words go to Motvin (type, app, platform): nothing from the Figma file.
 */

export interface AppInfo {
  id: string;
  name: string;
  logo: string | null;
}

interface Props {
  start: Screen;
  platform: Platform;
  types: string[];
  apps: AppInfo[];
  busy: boolean;
  onClose: () => void;
  onAdd: (title: string, rows: Screen[][]) => void;
}

/** How many screens the strip shows on each side of the current one. */
const REACH = 5;
/** How far a wheel or trackpad scroll goes (in pixels) before the strip moves one screen. */
const WHEEL_STEP = 40;
let wheel = 0;
/** The placeholder shape before a side's screens are known: a phone, or a desktop window. */
const PLATFORM_SHAPE: Record<Platform, number> = { ios: 390 / 844, webapp: 1440 / 900, site: 1 };
/** A screen's shape, width ÷ height, as drawn on its device. */
const shapeOf = (screen: Screen) => screen.image.frame.width / screen.image.frame.height;
const words = (value: string) => value.replace(/-/g, ' ');
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/** One app's screens of a type, in Motvin's curated order. */
function typeScreens(app: string, type: string, platform: Platform): Promise<Screen[]> {
  return getJson<{ screens: Screen[] }>(`/api/figma/screens?platform=${platform}&app=${encodeURIComponent(app)}&type=${encodeURIComponent(type)}&limit=60`).then((data) => data.screens);
}

/** The apps that have this type (not `exclude`), most screens first. */
function typeApps(type: string, platform: Platform, exclude: string): Promise<{ appId: string; count: number }[]> {
  return getJson<{ items: { appId: string; count: number }[] }>(
    `/api/inspirations/type-apps?type=${encodeURIComponent(type)}&platform=${platform}&exclude=${encodeURIComponent(exclude)}&limit=60`,
  ).then((data) => data.items);
}

/**
 * A screen picture, loaded through the panel's thumbnail cache. Until it arrives, a shimmering placeholder of the
 * screen's own shape (`ratio`, width ÷ height) stands in, not a box the size of the whole space.
 */
function Shot({ id, ratio, class: className }: { id: string; ratio: number; class: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    setSrc(null);
    thumbnail(id)
      .then((url) => current && setSrc(url))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [id]);
  return (
    <span class={className}>
      {src ? <img src={src} alt="" draggable={false} /> : <span class="cmp-skel" style={{ '--ratio': String(ratio) }} />}
    </span>
  );
}

function Side({ screens, index, onPick, loading, shape, at }: { screens: Screen[]; index: number; onPick: (index: number) => void; loading: boolean; shape: number; at: 'left' | 'right' }) {
  const shown = screens[index];
  return (
    <div class={`cmp-side ${at}`}>
      {shown ? <Shot key={shown.id} id={shown.id} ratio={shapeOf(shown)} class="cmp-shot" /> : loading ? (
        <span class="cmp-shot">
          <span class="cmp-skel" style={{ '--ratio': String(shape) }} />
        </span>
      ) : (
        <span class="cmp-shot empty">No screens</span>
      )}
      {/* As on motvin.com: the current screen in the middle, bigger and ringed; earlier ones to the left and later
          ones to the right, each step out smaller and fainter. They slide when the side moves. */}
      <div
        class="cmp-strip"
        // Scrolling the strip (wheel or trackpad, either way) steps through this side's screens: one screen per notch, a trackpad swipe adding up until it is a notch.
        onWheel={(event) => {
          event.preventDefault();
          wheel += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
          if (Math.abs(wheel) < WHEEL_STEP) return;
          const by = wheel > 0 ? 1 : -1;
          wheel = 0;
          onPick(Math.max(0, Math.min(screens.length - 1, index + by)));
        }}
      >
        {screens.map((screen, at) => {
          const away = at - index;
          if (Math.abs(away) > REACH) return null;
          const far = Math.abs(away);
          return (
            <button
              key={screen.id}
              class={away === 0 ? 'cmp-thumb on' : 'cmp-thumb'}
              style={{ '--away': String(away), '--far': String(far), opacity: away === 0 ? 1 : Math.max(0.12, 1 - far * 0.17), zIndex: String(REACH - far) }}
              title={screen.name}
              onClick={() => onPick(at)}
            >
              <Shot id={screen.id} ratio={shapeOf(screen)} class="cmp-mini" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Compare({ start, platform, types, apps, busy, onClose, onAdd }: Props) {
  const [type, setType] = useState(start.screen_type);
  const [left, setLeft] = useState(start.app.id);
  const [right, setRight] = useState<string>('');
  const [others, setOthers] = useState<{ appId: string; count: number }[]>([]);
  const [leftScreens, setLeftScreens] = useState<Screen[]>([]);
  const [rightScreens, setRightScreens] = useState<Screen[]>([]);
  const [leftAt, setLeftAt] = useState(0);
  const [rightAt, setRightAt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The phones' size is worked out in CSS from the panel's size (styles.css .cmp-body, container units), not here:
  // it follows a resize in the same frame, so dragging the panel's edge stays smooth. Only the screen shape is given.
  const body = useRef<HTMLDivElement>(null);

  const byId = useMemo(() => new Map(apps.map((app) => [app.id, app] as const)), [apps]);
  const nameOf = (id: string) => byId.get(id)?.name ?? capital(id);
  const logoOf = (id: string) => byId.get(id)?.logo ?? null;

  // The other apps that have this type; the right side keeps its app when it still has the type, else the top one.
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(null);
    typeApps(type, platform, left)
      .then((items) => {
        if (!current) return;
        const known = items.filter((item) => byId.has(item.appId));
        setOthers(known);
        setRight((was) => (known.some((item) => item.appId === was) ? was : known[0]?.appId ?? ''));
      })
      .catch((reason) => current && setError((reason as Error).message))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [type, left, platform]);

  // Each app's screens of a type, kept once loaded: a swap, or going back to an app, shows them at once (no reload).
  const cache = useRef(new Map<string, Screen[]>());
  const load = (app: string) => {
    const key = `${platform}:${type}:${app}`;
    const known = cache.current.get(key);
    if (known) return Promise.resolve(known);
    return typeScreens(app, type, platform).then((screens) => {
      cache.current.set(key, screens);
      return screens;
    });
  };
  // Where each side should open: its first screen, except right after a swap, when each keeps the screen it showed.
  const keep = useRef<{ left: number; right: number } | null>(null);

  useEffect(() => {
    let current = true;
    setLeftAt(keep.current?.left ?? 0);
    load(left)
      .then((screens) => current && setLeftScreens(screens))
      .catch(() => current && setLeftScreens([]));
    return () => {
      current = false;
    };
  }, [left, type, platform]);

  useEffect(() => {
    let current = true;
    setRightAt(keep.current?.right ?? 0);
    keep.current = null;
    if (!right) return setRightScreens([]);
    const cached = cache.current.get(`${platform}:${type}:${right}`);
    setRightScreens(cached ?? []);
    load(right)
      .then((screens) => current && setRightScreens(screens))
      .catch(() => current && setRightScreens([]));
    return () => {
      current = false;
    };
  }, [right, type, platform]);

  // ⇄: the apps change sides, each keeping the screen it was on.
  const swap = () => {
    if (!right) return;
    keep.current = { left: rightAt, right: leftAt };
    const wasLeft = left;
    setLeft(right);
    setRight(wasLeft);
    setLeftScreens(rightScreens);
    setRightScreens(leftScreens);
  };
  const step = (by: number) => {
    setLeftAt((at) => Math.max(0, Math.min(leftScreens.length - 1, at + by)));
    setRightAt((at) => Math.max(0, Math.min(rightScreens.length - 1, at + by)));
  };
  const atStart = leftAt === 0 && rightAt === 0;
  const atEnd = leftAt >= leftScreens.length - 1 && rightAt >= rightScreens.length - 1;

  // ← → move both sides, Escape closes.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Keys meant for a text box or an open list (its Escape closes just the list) are left to them.
      if (event.defaultPrevented || (event.target as HTMLElement)?.closest?.('input, .dropdown.open')) return;
      if (event.key === 'ArrowRight') step(1);
      else if (event.key === 'ArrowLeft') step(-1);
      else if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const title = `${nameOf(left)} vs ${right ? nameOf(right) : '…'} · ${capital(words(type))}`;
  const canAdd = !busy && leftScreens.length > 0 && rightScreens.length > 0;

  return (
    <div class={`cmp ${platform}`} role="dialog" aria-label="Compare two apps">
      <header class="cmp-head">
        <span class="cmp-logos" aria-hidden="true">
          {logoOf(left) ? <img src={asset(logoOf(left)!)} alt="" crossOrigin="anonymous" /> : <span />}
          {right && logoOf(right) ? <img src={asset(logoOf(right)!)} alt="" crossOrigin="anonymous" /> : <span />}
        </span>
        <strong class="cmp-app">{nameOf(left)}</strong>
        <span class="cmp-vs">vs</span>
        <Dropdown
          class="pill cmp-pick"
          noTick
          label="App"
          value={right}
          options={others.map((item) => ({ value: item.appId, label: nameOf(item.appId), note: String(item.count), image: logoOf(item.appId) ? asset(logoOf(item.appId)!) : null }))}
          onChange={(value) => value && setRight(value)}
        />
        <span class="spacer" />
        {/* Layout D (as on motvin.com): the one action at the top right, beside close. */}
        <button
          class="primary cmp-add"
          disabled={!canAdd}
          title="The two screens shown, side by side on one board"
          onClick={() => onAdd(title, [[leftScreens[leftAt]], [rightScreens[rightAt]]])}
        >
          <Icon name="plus" size={14} />
          Add
        </button>
        <button class="icon-button cmp-close" aria-label="Close compare" title="Close" onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      </header>

      {error ? <p class="cmp-note">{error}</p> : !loading && !others.length ? <p class="cmp-note">No other app has this type yet</p> : null}

      {/* The two phones, with the swap button on a line between them and ← → floating on their outer edges. */}
      <div class="cmp-body" ref={body} style={{ '--ratio': String(PLATFORM_SHAPE[platform]) }}>
        {/* ← → float over the phones' outer edges (as on motvin.com), so the phones keep the full width. */}
        <button class="icon-button cmp-step" aria-label="Previous screens" title="Previous (←)" onClick={() => step(-1)} disabled={atStart}>
          <Icon name="previous" size={18} />
        </button>
        <button class="icon-button cmp-step next" aria-label="Next screens" title="Next (→)" onClick={() => step(1)} disabled={atEnd}>
          <Icon name="next" size={18} />
        </button>
        <Side at="left" screens={leftScreens} index={leftAt} onPick={setLeftAt} loading={loading || !leftScreens.length} shape={PLATFORM_SHAPE[platform]} />
        {/* A faint line between the two phones, with the swap button on it (as on motvin.com). */}
        <span class="cmp-divider" aria-hidden="true" />
        <button class="cmp-swap" aria-label="Swap the two apps" title="Swap" onClick={swap} disabled={!right}>
          <Icon name="swap" size={18} />
        </button>
        <Side at="right" screens={rightScreens} index={rightAt} onPick={setRightAt} loading={loading || (Boolean(right) && !rightScreens.length)} shape={PLATFORM_SHAPE[platform]} />
      </div>

      {/* Below, as on motvin.com: what is compared (type, platform) at the left, the type picker at the right. */}
      <footer class="cmp-foot">
        <span class="cmp-tags">
          <span class="cmp-tag">{capital(words(type))}</span>
          <span class="cmp-tag">{PLATFORM_LABEL[platform]}</span>
        </span>
        <Dropdown class="pill cmp-type-pick" label="Type" value={type} options={types.map((value) => ({ value, label: capital(words(value)) }))} onChange={(value) => value && setType(value)} />
      </footer>
    </div>
  );
}
