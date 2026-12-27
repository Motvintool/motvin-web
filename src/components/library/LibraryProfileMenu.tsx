'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/shared/AuthProvider';
import { useAuthModal } from '@/components/shared/AuthModal';
import { LibraryProfileBadge, badgeWrapClassName } from './LibraryProfileBadge';
import type { SidebarTab } from './LibrarySidebar';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { INSTAGRAM_URL } from '@/components/landing/MobileMenu';

const ICON = '/ASSET/Icons/Motvin';
const COMMUNITY_URL = 'https://chat.whatsapp.com/JxLUrQpNpaXJ4ido6muIW6?s=cl&p=i&ilr=4';

/**
 * Top-right profile chip + dropdown. The dropdown is the Inspirations profile
 * menu (its `ins-pmenu` markup; styles copied into library-layout.css) with
 * the library's own items: Saved Collections, Release notes, Community and
 * Log out.
 */

type Props = {
  onSelectSidebarTab?: (tab: SidebarTab) => void;
};

export function LibraryProfileMenu({ onSelectSidebarTab }: Props) {
  const { user, signOut } = useAuth();
  const { open: openAuth } = useAuthModal();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const signedIn = Boolean(user && !user.isAnonymous);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const handleSignOut = useCallback(async () => {
    setOpen(false);
    await signOut();
  }, [signOut]);

  return (
    <div
      className="mi-profile-menu-container"
      id="profile-menu-container"
      ref={rootRef}
    >
      <button
        type="button"
        className={badgeWrapClassName(user)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={signedIn ? user?.displayName || 'Account' : 'Sign in'}
        onClick={() => setOpen((prev) => !prev)}
      >
        <LibraryProfileBadge user={user} />
      </button>

      <div
        id="profile-dropdown"
        className={`ins-pmenu mi-lib-pmenu${open ? ' is-open' : ''}`}
        role="menu"
        aria-hidden={!open}
      >
        <div className="ins-pmenu-body">
          <div className="ins-pmenu-top">
            <div className="ins-pmenu-head">
              <div className="ins-pmenu-id">
                <div className="ins-pmenu-idtext">
                  <p className="ins-pmenu-name">{signedIn && user ? user.displayName || 'User' : 'Guest'}</p>
                  {signedIn && user ? (
                    <a className="ins-pmenu-email" href={`mailto:${user.email}`}>
                      {user.email}
                    </a>
                  ) : (
                    <span className="ins-pmenu-email">Not signed in</span>
                  )}
                </div>
                {signedIn && user?.photoURL ? (
                  <img className="ins-pmenu-avatar" src={user.photoURL} alt="" referrerPolicy="no-referrer" />
                ) : signedIn && user ? (
                  <span className="ins-pmenu-avatar ins-pmenu-avatar--initial" aria-hidden>
                    {(user.displayName || user.email || 'U')[0].toUpperCase()}
                  </span>
                ) : null}
              </div>
              {signedIn ? (
                <a
                  href={`${INSPIRATIONS_ROUTES.settings}#set-profile`}
                  className="ins-pmenu-edit"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                >
                  Manage profile
                </a>
              ) : (
                <button
                  type="button"
                  className="ins-pmenu-edit"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    openAuth('login');
                  }}
                >
                  Get Access
                </button>
              )}
            </div>

            <div className="ins-pmenu-panel">
              <div className="ins-pmenu-list">
                {/* Saved Collections flips the sidebar tab in-app. */}
                <a
                  href="#"
                  className="ins-pmenu-item"
                  role="menuitem"
                  onClick={(e) => {
                    e.preventDefault();
                    setOpen(false);
                    onSelectSidebarTab?.('saved');
                  }}
                >
                  <span className="ins-pmenu-lead">
                    <img src={`${ICON}/profile-collections.svg`} alt="" width={18} height={18} />
                    Saved Collections
                  </span>
                  <img src={`${ICON}/profile-arrow.svg`} alt="" width={12} height={12} />
                </a>
              </div>

              <div className="ins-pmenu-rule" />

              <div className="ins-pmenu-list">
                <a
                  href="/updates/"
                  className="ins-pmenu-item"
                  role="menuitem"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpen(false)}
                >
                  <span>Release notes</span>
                  <img src={`${ICON}/profile-redirect.svg`} alt="" width={14} height={14} />
                </a>
                <a
                  href={COMMUNITY_URL}
                  className="ins-pmenu-item"
                  role="menuitem"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpen(false)}
                >
                  <span>Community</span>
                  <img src={`${ICON}/profile-redirect.svg`} alt="" width={14} height={14} />
                </a>
                {signedIn && (
                  <button
                    type="button"
                    className="ins-pmenu-item ins-pmenu-item--danger"
                    role="menuitem"
                    onClick={handleSignOut}
                  >
                    <span>Log out</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="ins-pmenu-foot">
            <div className="ins-pmenu-legal">
              <a href="/privacy" onClick={() => setOpen(false)}>Privacy</a>
              <a href="/terms" onClick={() => setOpen(false)}>Terms</a>
              <a href="/copyrights" onClick={() => setOpen(false)}>Copyrights</a>
            </div>
            <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" aria-label="Motvin on Instagram">
              <img src={`${ICON}/profile-external.svg`} alt="" width={20} height={20} />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
