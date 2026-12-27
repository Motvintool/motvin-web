'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/shared/AuthProvider';
import {
  countFiles,
  deleteAllLocal,
  exportBackup,
  importBackup,
  onFilesChange,
  readSettings,
  storageUsage,
  writeSettings,
  type StudioSettings as Settings,
} from '@/lib/studio/files';
import { backupToDrive, connectDrive, disconnectDrive, driveAccount, driveAvailable, restoreFromDrive } from '@/lib/studio/google';
import { ConfirmDialog, formatBytes, Toast, useToast, type ConfirmRequest } from './common';
import { StudioShell } from './StudioShell';

/** /studio/settings: account, editor defaults, storage and Google Drive. */

const SIZES = [16, 20, 24, 32, 48];
const SECTIONS = [
  { id: 'account', label: 'Account' },
  { id: 'editor', label: 'Editor' },
  { id: 'storage', label: 'Storage' },
  { id: 'transfer', label: 'Google Drive' },
];
export function StudioSettings({ owner }: { owner: string }) {
  const { user, signOut } = useAuth();
  const [settings, setSettings] = useState<Settings>(() => readSettings());
  const [counts, setCounts] = useState({ all: 0, trash: 0 });
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const [drive, setDrive] = useState<string | null>(() => driveAccount());
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [toast, showToast] = useToast();
  const importRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    const [c, u] = await Promise.all([countFiles(owner), storageUsage()]);
    setCounts({ all: c.all, trash: c.trash });
    setUsage(u);
  }, [owner]);

  useEffect(() => {
    const run = () => void load();
    run();
    return onFilesChange(run);
  }, [load]);

  const save = (patch: Partial<Settings>) => setSettings(writeSettings(patch));

  const run = async (label: string, job: () => Promise<string | void>) => {
    setBusy(label);
    try {
      const message = await job();
      if (message) showToast(message);
    } catch (e) {
      showToast((e as Error).message || 'Something went wrong. Try again.');
    } finally {
      setBusy(null);
      setDrive(driveAccount());
    }
  };

  const downloadBackup = async () => {
    const backup = await exportBackup(owner);
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `motvin-studio-backup-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    URL.revokeObjectURL(url);
    return backup.files.length;
  };

  const name = user?.displayName || user?.email?.split('@')[0] || 'You';

  return (
    <StudioShell owner={owner} active="settings">
      <header className="sth-head">
        <h1 className="sth-title">Settings</h1>
      </header>
      <div className="sth-settings">
        <nav className="sth-settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`}>
              {s.label}
            </a>
          ))}
        </nav>

        <div className="sth-settings-body">
          <section id="account" className="sth-card-box">
            <h2>Account</h2>
            <div className="sth-account-row">
              {user?.photoURL ? (
                // eslint-disable-next-line @next/next/no-img-element -- account photo from Google
                <img src={user.photoURL} alt="" width={48} height={48} referrerPolicy="no-referrer" className="sth-avatar-lg" />
              ) : (
                <span className="sth-avatar sth-avatar-lg">{name.charAt(0).toUpperCase()}</span>
              )}
              <div>
                <strong>{name}</strong>
                <small>{user?.email}</small>
              </div>
              <button type="button" className="sth-btn sth-btn--soft" onClick={() => void signOut()}>
                Sign out
              </button>
            </div>
            <p className="sth-help">Your Motvin account is the same one you use for the icon library and plugins.</p>
          </section>

          <section id="editor" className="sth-card-box">
            <h2>Editor</h2>
            <div className="sth-field">
              <div>
                <strong>New icon size</strong>
                <small>The canvas and grid new icons start with.</small>
              </div>
              <div className="sth-seg sth-seg--text" role="radiogroup" aria-label="New icon size">
                {SIZES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={settings.defaultSize === s}
                    className={settings.defaultSize === s ? 'is-on' : ''}
                    onClick={() => save({ defaultSize: s })}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <div className="sth-field">
              <div>
                <strong>New icon stroke</strong>
                <small>Line width for new icons, in grid units.</small>
              </div>
              <input
                className="sth-input sth-input--num"
                type="number"
                min={0.25}
                max={8}
                step={0.25}
                value={settings.defaultStroke}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (v > 0 && v <= 8) save({ defaultStroke: v });
                }}
              />
            </div>
            <Toggle
              label="Show the pixel grid"
              help="When a file opens. View → Grid switches it any time."
              on={settings.showGrid}
              onChange={(v) => save({ showGrid: v })}
            />
            <Toggle
              label="Show points"
              help="Path points on every element, not just the selected one."
              on={settings.showPoints}
              onChange={(v) => save({ showPoints: v })}
            />
          </section>

          <section id="storage" className="sth-card-box">
            <h2>Storage</h2>
            <div className="sth-storage-box">
              <div>
                <strong>Saved in this browser</strong>
                <small>
                  {counts.all} file{counts.all === 1 ? '' : 's'}
                  {counts.trash ? ` · ${counts.trash} in Trash` : ''}
                  {usage ? ` · ${formatBytes(usage.used)} used of ${formatBytes(usage.quota)} this browser allows` : ''}
                </small>
              </div>
              <span className="sth-badge">Coming soon</span>
            </div>
            <p className="sth-help">
              Files stay on this computer, in this browser. They don&rsquo;t sync to your other devices yet, and clearing this site&rsquo;s data removes them.
              Keep a backup in Google Drive or as a file.
            </p>
            <div className="sth-actions">
              <button
                type="button"
                className="sth-btn sth-btn--soft"
                disabled={busy !== null}
                onClick={() => void run('export', async () => `Downloaded a backup of ${await downloadBackup()} files`)}
              >
                Download backup
              </button>
              <button type="button" className="sth-btn sth-btn--soft" disabled={busy !== null} onClick={() => importRef.current?.click()}>
                Restore backup
              </button>
              <input
                ref={importRef}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  void run('import', async () => {
                    const r = await importBackup(owner, JSON.parse(await f.text()));
                    return `Restored ${r.files} file${r.files === 1 ? '' : 's'}${r.projects ? ` and ${r.projects} project${r.projects === 1 ? '' : 's'}` : ''}`;
                  });
                }}
              />
            </div>
            <div className="sth-danger">
              <div>
                <strong>Delete all files in this browser</strong>
                <small>Removes every file and project this account keeps here, Trash included.</small>
              </div>
              <button
                type="button"
                className="sth-btn sth-btn--danger-soft"
                disabled={!counts.all && !counts.trash}
                onClick={() =>
                  setConfirm({
                    title: 'Delete all files in this browser?',
                    body: `${counts.all + counts.trash} file${counts.all + counts.trash === 1 ? '' : 's'} and your projects are removed for good. Download a backup first if you might want them.`,
                    action: 'Delete everything',
                    danger: true,
                    onConfirm: () =>
                      void run('delete', async () => {
                        await deleteAllLocal(owner);
                        return 'All files deleted from this browser';
                      }),
                  })
                }
              >
                Delete all…
              </button>
            </div>
          </section>

          <section id="transfer" className="sth-card-box">
            <h2>Google Drive</h2>
            <div className="sth-service">
              <span className="sth-service-logo" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22">
                  <path fill="#0f9d58" d="M8 3h8l6 10h-8z" />
                  <path fill="#4285f4" d="M22 13l-4 7H6l4-7z" />
                  <path fill="#f4b400" d="M8 3l6 10-4 7-8-7z" opacity=".9" />
                </svg>
              </span>
              <div className="sth-service-text">
                <strong>Google Drive</strong>
                <small>
                  {drive
                    ? `Connected as ${drive} for this visit`
                    : 'Back up all your files to a “Motvin Studio” folder in your Drive, and bring them back on any computer. Studio can only see files it made.'}
                </small>
              </div>
              {driveAvailable ? (
                drive ? (
                  <button
                    type="button"
                    className="sth-btn sth-btn--soft"
                    onClick={() => {
                      disconnectDrive();
                      setDrive(null);
                    }}
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    className="sth-btn sth-btn--primary"
                    disabled={busy !== null}
                    onClick={() =>
                      void run('connect', async () => {
                        await connectDrive();
                        return 'Google Drive connected';
                      })
                    }
                  >
                    Connect
                  </button>
                )
              ) : (
                <span className="sth-badge">Not set up on this site</span>
              )}
            </div>
            {driveAvailable && (
              <div className="sth-actions sth-actions--indent">
                <button
                  type="button"
                  className="sth-btn sth-btn--soft"
                  disabled={busy !== null || !counts.all}
                  onClick={() =>
                    void run('backup', async () => {
                      const r = await backupToDrive(owner);
                      return `Backed up ${r.files} file${r.files === 1 ? '' : 's'} to Google Drive`;
                    })
                  }
                >
                  {busy === 'backup' ? 'Backing up…' : 'Back up to Drive now'}
                </button>
                <button
                  type="button"
                  className="sth-btn sth-btn--soft"
                  disabled={busy !== null}
                  onClick={() =>
                    void run('restore', async () => {
                      const r = await restoreFromDrive(owner);
                      return `Brought back ${r.files} file${r.files === 1 ? '' : 's'} from Google Drive`;
                    })
                  }
                >
                  {busy === 'restore' ? 'Restoring…' : 'Restore from Drive'}
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
      <Toast message={toast} />
    </StudioShell>
  );
}

function Toggle({ label, help, on, onChange }: { label: string; help: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="sth-field">
      <div>
        <strong>{label}</strong>
        <small>{help}</small>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={`sth-switch${on ? ' is-on' : ''}`} onClick={() => onChange(!on)}>
        <span />
      </button>
    </div>
  );
}
