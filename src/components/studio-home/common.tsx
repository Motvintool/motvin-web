'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '@/components/shared/AuthProvider';
import { exportSvg } from '@/lib/studio/share';
import { parseSvg } from '@/lib/studio/svgDoc';

/* Shared pieces of Motvin Studio's home, settings and gate. */

/** The signed-in Motvin account's id, or null (signed out, guest, or not known yet). */
export function useOwner(): { owner: string | null; ready: boolean } {
  const { user, ready } = useAuth();
  return { owner: user && !user.isAnonymous ? user.uid : null, ready };
}

export const LOGIN_PATH = '/studio/login';

/** Where to go after signing in: only a Studio page, so the link can't send people off-site. */
export function safeNext(next: string | null | undefined): string {
  return next && /^\/studio(?:[/?#]|$)/.test(next) && !next.startsWith(LOGIN_PATH) ? next : '/studio';
}

/** Shows `children` to signed-in people; everyone else is sent to /studio/login and back here after. */
export function StudioGate({ children }: { children: ReactNode }) {
  const { owner, ready } = useOwner();
  const router = useRouter();
  useEffect(() => {
    if (!ready || owner) return;
    const here = window.location.pathname + window.location.search + window.location.hash;
    router.replace(`${LOGIN_PATH}?next=${encodeURIComponent(here)}`);
  }, [ready, owner, router]);
  if (owner) return <>{children}</>;
  return <div className="sth-gate" aria-busy="true" />;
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
            <path fill="currentColor" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 01-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3zM12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0012 22zM6.4 14a6 6 0 010-3.9V7.5H3.1a10 10 0 000 9zM12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 003.1 7.5L6.4 10C7.2 7.8 9.4 6 12 6z" />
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

        {error && <p className="sth-signin-error" role="alert">{error}</p>}
        {note && <p className="sth-signin-note" role="status">{note}</p>}

        {step === 'password' && (
          <div className="sth-signin-links">
            <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null); }}>
              {mode === 'login' ? 'New to Motvin? Create an account' : 'Have an account? Log in'}
            </button>
            {mode === 'login' && (
              <button type="button" disabled={busy} onClick={() => void attempt(async () => { await sendPasswordReset(email.trim()); setNote(`We sent a reset link to ${email.trim()}.`); })}>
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
export function thumbUrl(source: string): string | null {
  const svg = exportSvg(parseSvg(source));
  if (!svg) return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/currentColor/g, '#0b0c0e'))}`;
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
export type MenuItem = { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean; hint?: string; checked?: boolean } | null;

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
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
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
export function ToolTile({ tool, size = 32 }: { tool: 'icon' | 'import'; size?: number }) {
  return (
    <span className={`sth-tool-tile sth-tool-tile--${tool}`} style={{ width: size, height: size }} aria-hidden="true">
      {tool === 'icon' ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3.5l5.6 6.2c.5.6.6 1.4.2 2.1L14 18.5h-4l-3.8-6.7c-.4-.7-.3-1.5.2-2.1z" />
          <path d="M12 3.5v7.2" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <path d="M9.5 21h5" />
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

export type ConfirmRequest = { title: string; body: string; action: string; danger?: boolean; onConfirm: () => void };

export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  const actionRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!request) return;
    actionRef.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [request, onClose]);
  if (!request) return null;
  return (
    <div className="sth-scrim" onPointerDown={onClose}>
      <div className="sth-dialog" role="alertdialog" aria-modal="true" aria-labelledby="sth-dialog-title" onPointerDown={(e) => e.stopPropagation()}>
        <h2 id="sth-dialog-title">{request.title}</h2>
        <p>{request.body}</p>
        <div className="sth-dialog-actions">
          <button type="button" className="sth-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            ref={actionRef}
            type="button"
            className={`sth-btn ${request.danger ? 'sth-btn--danger' : 'sth-btn--primary'}`}
            onClick={() => {
              onClose();
              request.onConfirm();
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
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
  upload: () => (
    <G>
      <path d="M12 15.5V5M7.5 9.5L12 5l4.5 4.5" />
      <path d="M4.5 15v1.5A2.5 2.5 0 0 0 7 19h10a2.5 2.5 0 0 0 2.5-2.5V15" />
    </G>
  ),
  icon: () => (
    <G>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5.5" />
      <path d="M12 8.5v7M8.5 12h7" />
    </G>
  ),
};
