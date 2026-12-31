'use client';

import Link from 'next/link';
import { watchHistory } from '@/lib/studio/pageFade';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useAuth } from '@/components/shared/AuthProvider';
import { FileTooBigError, isOld, onOld, StorageFullError } from '@/lib/studio/browserStore';
import { driveKnown, driveMet, driveState, driveStateOnServer, startAutoBackup, subscribeDrive, type DriveState } from '@/lib/studio/driveSync';
import { KIND_ICONS } from '@/components/studio/kindIcons';
import { readSettings } from '@/lib/studio/files';
import { exportSvg } from '@/lib/studio/share';
import { MOST_CARDS, MOST_PROJECTS, showPlace, SHOWN_CSS } from '@/lib/studio/shown';
import { parseSvg } from '@/lib/studio/svgDoc';

/* Shared pieces of Motvin Studio's home, settings and gate. */

/** The signed-in Motvin account's id, or null (signed out, guest, or not known yet). */
export function useOwner(): { owner: string | null; ready: boolean } {
  const { user, ready } = useAuth();
  return { owner: user && !user.isAnonymous ? user.uid : null, ready };
}

export const LOGIN_PATH = '/studio/login';

/** The Google Drive mark, for "connect Google Drive". Ids are per use, so two on one page don't clash. */
export function DriveLogo({ size = 18, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={className} viewBox="0 0 800 741.37" width={size} height={size} fill="none" aria-hidden="true">
      <mask id={`${id}a`} width="168" height="154" x="12" y="18" maskUnits="userSpaceOnUse">
        <path
          fill="#fff"
          d="M63.09 37c14.626-25.333 51.193-25.334 65.819 0l45.033 78c14.626 25.334-3.657 57.001-32.91 57.001H50.967c-29.253 0-47.536-31.667-32.91-57.001Z"
        />
      </mask>
      <g mask={`url(#${id}a)`} transform="matrix(4.8140532,0,0,4.8140532,-62.146701,-86.652356)">
        <path fill={`url(#${id}b)`} d="M206.905 172.02h-91.888l-19.015-32.934 45.944-79.578Z" />
        <path fill={`url(#${id}c)`} d="M-14.919 172.006 50.04 59.494v.002L31.032 92.422h38.02L115 172.004l-129.918.001Z" />
        <path fill={`url(#${id}d)`} d="M96.007-20.085 141.954 59.5l-19.011 32.928H31.048Z" />
      </g>
      <defs>
        <linearGradient id={`${id}b`} x1="193.6" x2="103.09" y1="165.6" y2="111.21" gradientUnits="userSpaceOnUse">
          <stop offset=".09" stopColor="#ffe921" />
          <stop offset="1" stopColor="#fec700" />
        </linearGradient>
        <linearGradient id={`${id}c`} x1="114.4" x2="15.53" y1="181.61" y2="121.8" gradientUnits="userSpaceOnUse">
          <stop offset=".15" stopColor="#a9a8ff" />
          <stop offset=".33" stopColor="#6d97ff" />
          <stop offset=".48" stopColor="#3186ff" />
        </linearGradient>
        <linearGradient id={`${id}d`} x1="128.88" x2="28.7" y1="37.88" y2="84.64" gradientUnits="userSpaceOnUse">
          <stop offset=".55" stopColor="#0ebc5f" />
          <stop offset=".85" stopColor="#78c9ff" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** Whether Studio knows yet if this account's Drive is connected (asked Motvin's server since the page loaded). */
export function useDriveKnown(owner: string): boolean {
  return useSyncExternalStore(
    subscribeDrive,
    () => driveKnown(owner),
    () => false,
  );
}

/** The Google Drive connection and its automatic backup, as it is right now. */
export function useDriveState(owner: string): DriveState {
  const subscribe = useCallback((f: () => void) => subscribeDrive(f), []);
  return useSyncExternalStore(subscribe, () => driveState(owner), driveStateOnServer);
}

/** The time now, ticking every `every` ms, for "2 min ago" labels. */
export function useNow(every = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function timeAgo(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/** Where to go after signing in: only a Studio page (or an icon's Studio link), so the link can't send people off-site. */
export function safeNext(next: string | null | undefined): string {
  return next && /^\/(?:studio|icons\/studio)(?:[/?#]|$)/.test(next) && !next.startsWith(LOGIN_PATH) ? next : '/studio';
}

/**
 * Shows `children` to signed-in people; everyone else is sent to /studio/login and back here after. `loading` shows
 * meanwhile, like Figma: grey cards on the files pages, the logo page for a file (else a small spinner).
 */
export function StudioGate({ children, loading }: { children: ReactNode; loading?: ReactNode }) {
  const { owner, ready } = useOwner();
  const router = useRouter();
  // Back files up to Google Drive by themselves after changes, on every Studio page, when Drive is connected.
  useEffect(() => (owner ? startAutoBackup(owner) : undefined), [owner]);
  useEffect(() => {
    if (!ready || owner) return;
    const here = window.location.pathname + window.location.search + window.location.hash;
    router.replace(`${LOGIN_PATH}?next=${encodeURIComponent(here)}`);
  }, [ready, owner, router]);
  useEffect(watchHistory, []);
  const met = useSyncExternalStore(
    subscribeDrive,
    () => driveMet(owner ?? ''),
    () => false,
  );
  const drive = useDriveState(owner ?? '');
  // (Motvin's server not answering whether Drive is connected: the page goes on without.)
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setWaited(true), 4000);
    return () => window.clearTimeout(t);
  }, []);
  // A browser that never synced (a new computer): Drive's list comes down first, then the page. One used before
  // opens right away, and asks the server in the background.
  const asking = !met && !waited;
  // (Once the list is down the page shows the files, those still on their way as arriving.)
  const arriving = drive.account !== null && drive.last === null && !drive.listed && drive.auto && drive.phase !== 'paused' && drive.phase !== 'error';
  // Once open it stays open: Drive connected meanwhile on another computer mustn't take the page (or a drawing) away.
  const [shownFor, setShownFor] = useState<string | null>(null);
  const show = owner !== null && (shownFor === owner || !(asking || arriving));
  if (show && shownFor !== owner) setShownFor(owner);
  if (show)
    return (
      <>
        {children}
        <OldStudio />
        <NotSaved />
      </>
    );
  if (loading && (owner || !ready)) return loading;
  return <div className="sth-gate" aria-busy="true" />;
}

/** The files page while it loads, like Figma's: its own layout with grey rows and cards. */
export function StudioSkeleton() {
  const row = (width: number, key?: number) => (
    <div key={key} className="sth-nav-item">
      <i className="sth-bone" style={{ width: 16, height: 16 }} />
      <i className="sth-bone" style={{ width }} />
    </div>
  );
  return (
    <div className="sth-app" role="status" aria-label="Loading your files">
      <div className="sth-mobilebar">
        <span className="sth-mobilebar-title">Motvin Studio</span>
      </div>
      <aside className="sth-side" aria-hidden="true">
        <div className="sth-account">
          <div className="sth-account-btn sth-account-btn--bone">
            <i className="sth-bone" style={{ width: 24, height: 24, borderRadius: '50%' }} />
            <i className="sth-bone" style={{ width: 88 }} />
          </div>
        </div>
        <div className="sth-side-search">
          <i className="sth-bone sth-bone--box" style={{ height: 32 }} />
        </div>
        <div className="sth-nav">{[56, 72, 68, 40].map(row)}</div>
        <div className="sth-side-head">
          <i className="sth-bone" style={{ width: 52 }} />
        </div>
        <div className="sth-projects sth-bones-projects">{Array.from({ length: MOST_PROJECTS }, (_, i) => row(76, i))}</div>
        <div className="sth-side-foot">
          <i className="sth-bone sth-bone--box" style={{ height: 67 }} />
          {row(52)}
        </div>
      </aside>
      <main className="sth-main" aria-hidden="true">
        <header className="sth-head">
          <i className="sth-bone" style={{ width: 96, height: 16 }} />
          <div className="sth-head-right">
            <i className="sth-bone sth-bone--box" style={{ width: 220, height: 32 }} />
          </div>
        </header>
        <section className="sth-body">
          <SkeletonFiles />
        </section>
      </main>
    </div>
  );
}

/** Grey cards (or rows, in list view) where the files will be: as many as there were last time (see shown.ts). */
export function SkeletonFiles() {
  useLayoutEffect(() => showPlace(readSettings().view === 'list'), []);
  const cells = Array.from({ length: MOST_CARDS }, (_, i) => i);
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: SHOWN_CSS }} />
      <div className="sth-table sth-bones--list" aria-hidden="true">
        <div className="sth-row sth-row--head" />
        <div className="sth-bones">
          {cells.map((i) => (
            <div key={i} className="sth-row">
              <span className="sth-row-name">
                <i className="sth-bone sth-bone--box" style={{ width: 40, height: 32 }} />
                <i className="sth-bone" style={{ width: 120 }} />
              </span>
              <i className="sth-bone" style={{ width: 56 }} />
              <i className="sth-bone" style={{ width: 72 }} />
              <i className="sth-bone" style={{ width: 72 }} />
            </div>
          ))}
        </div>
      </div>
      <div className="sth-grid sth-bones sth-bones--grid" aria-hidden="true">
        {cells.map((i) => (
          <div key={i} className="sth-card is-arriving is-bone">
            <div className="sth-thumb">
              <span className="sth-thumb-wait" />
            </div>
            <div className="sth-card-meta">
              <i className="sth-bone" style={{ width: 28, height: 28, borderRadius: 7 }} />
              <div className="sth-card-text">
                <i className="sth-bone" style={{ width: '55%' }} />
                <i className="sth-bone" style={{ width: '40%', height: 8, marginTop: 9 }} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/** The loading page on screen, if any: the next one in its place carries on from it (no blink between two waits). */
let loadingSince: number | null = null;

/** Figma-style, while a file opens (or still comes down from Google Drive): logo and a moving bar. */
export function StudioLoading({ now = false }: { now?: boolean }) {
  const [behind] = useState(() => (loadingSince === null ? 0 : Date.now() - loadingSince));
  useEffect(() => {
    const at = Date.now() - behind;
    loadingSince = at;
    return () => {
      if (loadingSince === at) loadingSince = null;
    };
  }, [behind]);
  return (
    <div
      className="sth-gate sth-loading"
      role="status"
      aria-label="Loading your file"
      style={{ '--sth-behind': `${-behind - (now ? 300 : 0)}ms` } as CSSProperties}
    >
      <div className="sth-loading-box">
        {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
        <img src="/ASSET/Icons/studio-loading-logo.svg" alt="" width={60} height={60} />
        <div className="sth-loading-bar">
          <span />
        </div>
      </div>
      <div className="sth-loading-foot">
        <p>
          By proceeding you acknowledge that you have read, understood and agree to our <Link href="/terms">Terms of Service</Link>.
        </p>
        <p>
          <span>© {new Date().getFullYear()} Motvin</span>
          <Link href="/privacy">Privacy Policy</Link>
        </p>
      </div>
    </div>
  );
}

/** Anything that couldn't be kept (the computer is full, the file too big) says so, wherever it was asked for. */
function NotSaved() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    let timer = 0;
    const failed = (e: PromiseRejectionEvent) => {
      if (!(e.reason instanceof StorageFullError || e.reason instanceof FileTooBigError)) return;
      e.preventDefault();
      setMessage(e.reason instanceof StorageFullError ? 'Not saved: this computer is full. Free up some space and try again.' : e.reason.message);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMessage(null), 6000);
    };
    window.addEventListener('unhandledrejection', failed);
    return () => {
      window.removeEventListener('unhandledrejection', failed);
      window.clearTimeout(timer);
    };
  }, []);
  return message ? (
    <div className="sth-old sth-old--note" role="alert">
      {message}
    </div>
  ) : null;
}

/** A tab from before an update can't save any more: it says so, and reloads when asked. */
function OldStudio() {
  const old = useSyncExternalStore(onOld, isOld, () => false);
  if (!old) return null;
  return (
    <div className="sth-old" role="alert">
      <span>Studio was updated. Reload to keep working.</span>
      <button type="button" className="sth-btn sth-btn--primary" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  );
}

/**
 * Sign out, asking first whether this account's files should leave the computer too (for a shared one). They only go
 * once they're all in Google Drive, or the person says so.
 */
export function useSignOut(owner: string, ask: (request: ConfirmRequest) => void): () => void {
  const { signOut } = useAuth();
  const drive = useDriveState(owner);
  const wait = (body: string) => ask({ title: 'Signing out…', body, action: '', wait: true, onConfirm: () => {} });
  const remove = async () => {
    wait('Removing your files from this computer.');
    await (await import('@/lib/studio/leave')).removeFromComputer(owner);
    await signOut();
  };
  const lose = (body: string) =>
    ask({ title: 'Remove files that aren’t in Google Drive?', body, action: 'Remove and sign out', danger: true, onConfirm: () => void remove() });
  return () =>
    ask({
      title: 'Sign out?',
      body: 'Your files stay in this browser for next time. On a shared computer, remove them.',
      option: 'Also remove my files from this computer',
      action: 'Sign out',
      onConfirm: (ticked) => {
        if (!ticked) return void signOut();
        if (!drive.account) return lose('Your files are only on this computer. Removing them deletes them for good.');
        wait('Saving your latest changes to Google Drive first. Keep this tab open.');
        void (async () => {
          try {
            const { backupToDrive } = await import('@/lib/studio/google');
            await backupToDrive(owner, { silent: true, leaving: true });
          } catch {
            return lose('Your latest changes could not be saved to Google Drive just now. Removing the files loses those changes.');
          }
          await remove();
        })();
      },
    });
}

/** /studio/login: the sign-in screen; once signed in, on to `next` (or My files). */
export function StudioLogin({ next }: { next: string | null }) {
  const { owner, ready } = useOwner();
  const router = useRouter();
  const target = safeNext(next);
  useEffect(() => {
    if (owner) router.replace(target);
  }, [owner, target, router]);
  if (!ready || owner) return <div className="sth-gate" aria-busy="true" />;
  return <SignIn />;
}

/**
 * Studio's sign-in, one screen like a design tool's: Google, or email then
 * password. Same Motvin account as the library and plugins.
 */
function SignIn() {
  const { signInWithGoogle, signInWithEmail, signUpWithEmail, sendPasswordReset } = useAuth();
  const [step, setStep] = useState<'email' | 'password'>('email');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const attempt = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await job();
    } catch (e) {
      setError((e as Error).message || 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  return (
    <div className="sth-gate sth-signin">
      <div className="sth-signin-box">
        <span className="sth-signin-logo">
          {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
          <img src="/ASSET/Icons/nav-icon-motvin-logo.svg" alt="" width={48} height={48} />
        </span>
        <h1>
          Welcome to Motvin
          <span>Design tools in one place</span>
        </h1>
        {step === 'password' && <p>{mode === 'login' ? 'Enter your password to log in.' : 'Choose a password for your new account.'}</p>}

        <button type="button" className="sth-signin-google" disabled={busy} onClick={() => void attempt(signInWithGoogle)}>
          <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 01-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3zM12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0012 22zM6.4 14a6 6 0 010-3.9V7.5H3.1a10 10 0 000 9zM12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 003.1 7.5L6.4 10C7.2 7.8 9.4 6 12 6z"
            />
          </svg>
          Continue with Google
        </button>

        <div className="sth-signin-rule">OR</div>

        <form
          className="sth-signin-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (step === 'email') {
              if (emailOk) {
                setStep('password');
                setError(null);
              } else setError('Enter a valid email address.');
              return;
            }
            void attempt(() => (mode === 'login' ? signInWithEmail(email.trim(), password) : signUpWithEmail(email.trim(), password)));
          }}
        >
          <input
            className="sth-signin-input"
            type="email"
            autoComplete="email"
            placeholder="Enter your email…"
            aria-label="Email"
            value={email}
            readOnly={step === 'password'}
            onChange={(e) => setEmail(e.target.value)}
            onClick={() => step === 'password' && setStep('email')}
          />
          {step === 'password' && (
            <input
              className="sth-signin-input"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder="Enter your password…"
              aria-label="Password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          <button type="submit" className={`sth-signin-continue${(step === 'email' ? emailOk : password.length >= 6) ? ' is-ready' : ''}`} disabled={busy}>
            {busy ? 'Please wait…' : step === 'email' ? 'Continue' : mode === 'login' ? 'Log in' : 'Create account'}
          </button>
        </form>

        {error && (
          <p className="sth-signin-error" role="alert">
            {error}
          </p>
        )}
        {note && (
          <p className="sth-signin-note" role="status">
            {note}
          </p>
        )}

        {step === 'password' && (
          <div className="sth-signin-links">
            <button
              type="button"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError(null);
              }}
            >
              {mode === 'login' ? 'New to Motvin? Create an account' : 'Have an account? Log in'}
            </button>
            {mode === 'login' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void attempt(async () => {
                    await sendPasswordReset(email.trim());
                    setNote(`We sent a reset link to ${email.trim()}.`);
                  })
                }
              >
                Forgot password?
              </button>
            )}
          </div>
        )}
      </div>

      <p className="sth-signin-fine">
        By continuing you agree to Motvin&rsquo;s <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy</Link>.
      </p>
    </div>
  );
}

/** "Edited 3 hours ago" style text. */
export function relTime(at: number, now = Date.now()): string {
  const diff = (at - now) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, secs] of units) if (Math.abs(diff) >= secs) return rtf.format(Math.round(diff / secs), unit);
  return 'just now';
}

/** The icon as a safe image (only allow-listed SVG parts, so nothing runs). */
export function thumbUrl(source: string, ink = '#0b0c0e'): string | null {
  const svg = exportSvg(parseSvg(source));
  if (!svg) return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/currentColor/g, ink))}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/* ------------------------------------------------------------------ toast */

export function useToast(): [string | null, (message: string) => void] {
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const show = useCallback((message: string) => {
    setToast(message);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);
  return [toast, show];
}

export function Toast({ message }: { message: string | null }) {
  return message ? (
    <div className="sth-toast" role="status">
      {message}
    </div>
  ) : null;
}

/* ------------------------------------------------------------------- menu */

/** `checked` marks the chosen option in a pick-one menu (sort, filter, move). */
export type MenuItem = {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
  checked?: boolean;
  /** A side menu that opens on hover (like Spline's Theme ›); onSelect is not used then. */
  items?: MenuItem[];
} | null;

/** A small floating menu; closes on outside click, Escape or after a choice. */
export function Popover({
  open,
  onClose,
  items,
  align = 'right',
  className = '',
}: {
  open: boolean;
  onClose: () => void;
  items: MenuItem[];
  align?: 'left' | 'right';
  className?: string;
}) {
  const picks = items.some((item) => item && item.checked !== undefined);
  return (
    <PopoverPanel open={open} onClose={onClose} align={align} className={className}>
      {items.map((item, i) =>
        item === null ? (
          <div key={`sep${i}`} className="sth-pop-sep" />
        ) : item.items ? (
          <SubMenu key={item.label} item={item} onClose={onClose} />
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            className={`sth-pop-item${item.danger ? ' is-danger' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              item.onSelect();
            }}
          >
            {picks && <span className="sth-pop-check">{item.checked && <I.check />}</span>}
            <span className="sth-pop-label">{item.label}</span>
            {item.hint && <kbd>{item.hint}</kbd>}
          </button>
        ),
      )}
    </PopoverPanel>
  );
}

/** A row that opens a side menu on hover, focus or click (pick-one items show a tick). */
function SubMenu({ item, onClose }: { item: NonNullable<MenuItem>; onClose: () => void }) {
  // Where the side menu sits on screen: fixed, so a scrolling sidebar never cuts it off.
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const open = at !== null;
  const setOpen = (next: boolean | ((v: boolean) => boolean), row?: HTMLElement | null) => {
    const want = typeof next === 'function' ? next(open) : next;
    const r = (row ?? rowRef.current)?.getBoundingClientRect();
    setAt(want && r ? { top: r.top - 6, left: r.right + 10 } : null);
  };
  const rowRef = useRef<HTMLButtonElement | null>(null);
  const sub = item.items ?? [];
  const picks = sub.some((s) => s && s.checked !== undefined);
  return (
    <div className="sth-pop-subwrap" onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)}>
      <button
        ref={rowRef}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`sth-pop-item${open ? ' is-open' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          // A click on the row keeps the submenu that hovering opened (a toggle closed it again).
          setOpen(true);
        }}
        onKeyDown={(e) => e.key === 'ArrowRight' && setOpen(true)}
      >
        <span className="sth-pop-label">{item.label}</span>
        <span className="sth-pop-more">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10 7l5 5-5 5" />
          </svg>
        </span>
      </button>
      {open && (
        <div className="sth-pop sth-pop-sub" role="menu" style={at} onKeyDown={(e) => e.key === 'ArrowLeft' && setOpen(false)}>
          {sub.map((s, i) =>
            s === null ? (
              <div key={`sep${i}`} className="sth-pop-sep" />
            ) : (
              <button
                key={s.label}
                type="button"
                role={picks ? 'menuitemradio' : 'menuitem'}
                aria-checked={picks ? !!s.checked : undefined}
                disabled={s.disabled}
                className="sth-pop-item"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                  s.onSelect();
                }}
              >
                {picks && <span className="sth-pop-check">{s.checked && <I.check />}</span>}
                <span className="sth-pop-label">{s.label}</span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** The floating panel behind every menu: closes on an outside click or Escape. */
export function PopoverPanel({
  open,
  onClose,
  align = 'right',
  className = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  align?: 'left' | 'right';
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    // ↑ ↓ walk the items, Home / End jump, like a native menu.
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !ref.current) return;
      const items = [...ref.current.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];
      if (!items.length) return;
      const at = items.indexOf(document.activeElement as HTMLElement);
      const to =
        e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
      e.preventDefault();
      items[to].focus();
    };
    const id = window.setTimeout(() => window.addEventListener('pointerdown', down), 0);
    window.addEventListener('keydown', key);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', key);
    };
  }, [open, onClose]);
  // Like Figma and Framer, a menu opens toward the side with room: if the asked-for side would run
  // off the screen, it opens the other way.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const r = el.getBoundingClientRect();
    if (align === 'right' && r.left < 8) el.classList.replace('sth-pop--right', 'sth-pop--left');
    else if (align === 'left' && r.right > window.innerWidth - 8) el.classList.replace('sth-pop--left', 'sth-pop--right');
  }, [open, align]);
  if (!open) return null;
  return (
    <div ref={ref} className={`sth-pop sth-pop--${align} ${className}`} role="menu">
      {children}
    </div>
  );
}

/** A tool's coloured tile with its glyph, as in the Create menu. */
export function ToolTile({ tool, size = 32 }: { tool: 'icon' | 'logo' | 'import'; size?: number }) {
  return (
    <span className={`sth-tool-tile sth-tool-tile--${tool}`} style={{ width: size, height: size }} aria-hidden="true">
      {tool !== 'import' ? (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={size < 32 ? 1.9 : 1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {KIND_ICONS[tool]}
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 4.5V15M7.5 10.5L12 15l4.5-4.5" />
          <path d="M5.5 19.5h13" />
        </svg>
      )}
    </span>
  );
}

/* ----------------------------------------------------------------- dialog */

export type ConfirmRequest = {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
  /** A box to tick along with it. */
  option?: string;
  /** Nothing to press: something is being done. */
  wait?: boolean;
  onConfirm: (ticked: boolean) => void;
};

export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  const actionRef = useRef<HTMLButtonElement | null>(null);
  const optionRef = useRef<HTMLInputElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!request) return;
    // A destructive dialog starts on Cancel, so Enter can't delete by habit; focus goes back where it was after.
    const before = document.activeElement as HTMLElement | null;
    (request.danger ? cancelRef : actionRef).current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !request.wait) return onClose();
      if (e.key !== 'Tab' || !boxRef.current) return;
      // Tab stays inside the dialog.
      const items = [...boxRef.current.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')].filter(
        (el) => !el.hidden && el.offsetParent !== null,
      );
      if (!items.length) return;
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? items[items.length - 1] : items[at - 1]) : at < 0 || at === items.length - 1 ? items[0] : items[at + 1];
      e.preventDefault();
      next.focus();
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      before?.focus?.();
    };
  }, [request, onClose]);
  if (!request) return null;
  return (
    <div className="sth-scrim" onPointerDown={request.wait ? undefined : onClose}>
      <div
        ref={boxRef}
        className="sth-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="sth-dialog-title"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <h2 id="sth-dialog-title">{request.title}</h2>
        <p>{request.body}</p>
        {request.option && (
          <label className="sth-dialog-option">
            <input ref={optionRef} type="checkbox" />
            {request.option}
          </label>
        )}
        <div className="sth-dialog-actions" hidden={request.wait}>
          <button ref={cancelRef} type="button" className="sth-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            ref={actionRef}
            type="button"
            className={`sth-btn ${request.danger ? 'sth-btn--danger' : 'sth-btn--primary'}`}
            onClick={() => {
              const ticked = Boolean(optionRef.current?.checked);
              onClose();
              request.onConfirm(ticked);
            }}
          >
            {request.action}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ icons */

/* Soft, rounded glyphs: round caps and joins, curved corners, nothing sharp. */
function G({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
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
}

export const I = {
  files: () => (
    <G>
      <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h3.2c.7 0 1.3.3 1.8.8l1 1.2c.5.5 1.1.8 1.8.8H18a2.5 2.5 0 0 1 2.5 2.5v6.2A2.5 2.5 0 0 1 18 19H6a2.5 2.5 0 0 1-2.5-2.5z" />
    </G>
  ),
  template: () => (
    <G>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
      <path d="M3.5 10h17M10 10v10.5" />
    </G>
  ),
  star: () => (
    <G>
      <path d="M12 4.2l2.3 4.7 5.2.8-3.8 3.6.9 5.1-4.6-2.4-4.6 2.4.9-5.1-3.8-3.6 5.2-.8z" />
    </G>
  ),
  trash: () => (
    <G>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5.8c0-.7.6-1.3 1.3-1.3h2.4c.7 0 1.3.6 1.3 1.3V7" />
      <path d="M6.5 7l.8 11a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9l.8-11" />
      <path d="M10.2 11v5M13.8 11v5" />
    </G>
  ),
  folder: () => (
    <G>
      <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h3.2c.7 0 1.3.3 1.8.8l1 1.2c.5.5 1.1.8 1.8.8H18a2.5 2.5 0 0 1 2.5 2.5v6.2A2.5 2.5 0 0 1 18 19H6a2.5 2.5 0 0 1-2.5-2.5z" />
      <path d="M3.5 10.5h17" />
    </G>
  ),
  plus: () => (
    <G>
      <path d="M12 5.5v13M5.5 12h13" />
    </G>
  ),
  search: () => (
    <G>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l3.5 3.5" />
    </G>
  ),
  grid: () => (
    <G>
      <rect x="4" y="4" width="7" height="7" rx="2.2" />
      <rect x="13" y="4" width="7" height="7" rx="2.2" />
      <rect x="4" y="13" width="7" height="7" rx="2.2" />
      <rect x="13" y="13" width="7" height="7" rx="2.2" />
    </G>
  ),
  list: () => (
    <G>
      <path d="M9 6.5h11M9 12h11M9 17.5h11" />
      <path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" strokeWidth="2.6" />
    </G>
  ),
  more: () => (
    <G>
      <path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth="3" />
    </G>
  ),
  check: () => (
    <G size={16}>
      <path d="M6.5 12.5l3.6 3.4c.3.3.8.3 1.1 0l6.3-7.4" strokeWidth="2" />
    </G>
  ),
  chevron: () => (
    <G size={16}>
      <path d="M8 10.2c1.4 1.5 2.6 2.6 3.3 3.2.4.4 1 .4 1.4 0 .7-.6 1.9-1.7 3.3-3.2" strokeWidth="2" />
    </G>
  ),
  settings: () => (
    <G>
      <path d="M10.3 3.9a1.8 1.8 0 0 1 3.4 0l.3.8a1.8 1.8 0 0 0 2.3 1l.8-.3a1.8 1.8 0 0 1 2.4 2.4l-.3.8a1.8 1.8 0 0 0 1 2.3l.8.3a1.8 1.8 0 0 1 0 3.4l-.8.3a1.8 1.8 0 0 0-1 2.3l.3.8a1.8 1.8 0 0 1-2.4 2.4l-.8-.3a1.8 1.8 0 0 0-2.3 1l-.3.8a1.8 1.8 0 0 1-3.4 0l-.3-.8a1.8 1.8 0 0 0-2.3-1l-.8.3a1.8 1.8 0 0 1-2.4-2.4l.3-.8a1.8 1.8 0 0 0-1-2.3l-.8-.3a1.8 1.8 0 0 1 0-3.4l.8-.3a1.8 1.8 0 0 0 1-2.3l-.3-.8a1.8 1.8 0 0 1 2.4-2.4l.8.3a1.8 1.8 0 0 0 2.3-1z" />
      <circle cx="12" cy="12" r="2.8" />
    </G>
  ),
  cloud: () => (
    <G>
      <path d="M7.5 18.5h9.5a4 4 0 0 0 .6-7.95A5.8 5.8 0 0 0 6.4 11.2 3.7 3.7 0 0 0 7.5 18.5z" />
    </G>
  ),
  cloudOff: () => (
    <G>
      <path d="M8.6 7.6a5.8 5.8 0 0 1 9 2.95 4 4 0 0 1 2.3 6.2M17 18.5H7.5a3.7 3.7 0 0 1-1.1-7.3M4.5 4.5l15 15" />
    </G>
  ),
  upload: () => (
    <G>
      <path d="M12 15.5V5M7.5 9.5L12 5l4.5 4.5" />
      <path d="M4.5 15v1.5A2.5 2.5 0 0 0 7 19h10a2.5 2.5 0 0 0 2.5-2.5V15" />
    </G>
  ),
  /** The Studio Pen tool's nib (toolbar), point at the top-left, scaled in to sit with the other glyphs. */
  pen: () => (
    <G>
      <g transform="translate(12 12) scale(0.86) translate(-12 -12)" strokeWidth="1.9">
        <path d="M12.1369 11.6987L3.38802 2.94986M21.4382 14.3395L18.615 6.3613C18.5134 6.0734 18.339 5.8167 18.1088 5.61612C17.8786 5.41555 17.6004 5.27792 17.3013 5.21661L4.59926 2.58782C4.38341 2.54341 4.15992 2.55329 3.94883 2.61656C3.73775 2.67984 3.54567 2.79454 3.38985 2.95036C3.23403 3.10618 3.11933 3.29826 3.05605 3.50934C2.99278 3.72043 2.9829 3.94392 3.02731 4.15977L5.6561 16.8618C5.78121 17.4701 6.21646 17.9666 6.80079 18.1755L14.779 21L21.4382 14.3395Z" />
        <circle cx="12.137" cy="11.699" r="1.331" fill="currentColor" stroke="none" />
      </g>
    </G>
  ),
  folderPlus: () => (
    <G>
      <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h3.2c.7 0 1.3.3 1.8.8l1 1.2c.5.5 1.1.8 1.8.8H18a2.5 2.5 0 0 1 2.5 2.5v6.2A2.5 2.5 0 0 1 18 19H6a2.5 2.5 0 0 1-2.5-2.5z" />
      <path d="M12 10.5v5M9.5 13h5" />
    </G>
  ),
  icon: () => (
    <G>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5.5" />
      <path d="M12 8.5v7M8.5 12h7" />
    </G>
  ),
};
