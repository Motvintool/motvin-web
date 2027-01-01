'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { setAutoBackup } from '@/lib/studio/driveSync';
import { useOnline } from '@/lib/studio/online';
import { useAuth } from '@/components/shared/AuthProvider';
import {
  countFiles,
  deleteAllLocal,
  DEFAULT_SETTINGS,
  exportBackup,
  importBackup,
  onFilesChange,
  readSettings,
  storageUsage,
  writeSettings,
  type StudioSettings as Settings,
} from '@/lib/studio/files';
import { bringEverything } from '@/lib/studio/fileDown';
import { backupToDrive, connectDrive, disconnectDrive, driveAvailable } from '@/lib/studio/google';
import { ConfirmDialog, DriveLogo, formatBytes, timeAgo, Toast, useDriveState, useNow, useSignOut, useToast, type ConfirmRequest } from './common';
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
  const { user } = useAuth();
  // The server knows no settings: they're read once in the browser, so the page hydrates clean and shows the saved ones.
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage exists only after mount
    setSettings(readSettings());
  }, []);
  const [counts, setCounts] = useState({ all: 0, trash: 0 });
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const driveSync = useDriveState(owner);
  const drive = driveSync.account;
  const online = useOnline();
  const now = useNow();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [toast, showToast] = useToast();
  const signOut = useSignOut(owner, setConfirm);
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
  const [strokeText, setStrokeText] = useState<string | null>(null);
  const [vectorText, setVectorText] = useState<string | null>(null);

  const run = async (label: string, job: () => Promise<string | void>) => {
    setBusy(label);
    try {
      const message = await job();
      if (message) showToast(message);
    } catch (e) {
      showToast((e as Error).message || 'Something went wrong. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const downloadBackup = async () => {
    // (Files never opened on this computer are in the backup too.)
    await bringEverything(owner);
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
              <button type="button" className="sth-btn sth-btn--soft" onClick={signOut}>
                Sign out
              </button>
            </div>
            <p className="sth-help">Your Motvin account is the same one you use for the icon library and plugins.</p>
          </section>

          <section id="editor" className="sth-card-box">
            <h2>Editor</h2>
            <div className="sth-field">
              <div>
                <strong>New artboard size</strong>
                <small>For artboards you add to an icon (Icon mode).</small>
              </div>
              <div className="sth-seg sth-seg--text" role="radiogroup" aria-label="New artboard size">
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
                <strong>Blank icon line width</strong>
                <small>How thick lines start in a blank icon from Templates.</small>
              </div>
              <input
                className="sth-input sth-input--num"
                type="number"
                min={0.25}
                max={8}
                step={0.25}
                value={strokeText ?? settings.defaultStroke}
                onChange={(e) => {
                  // Free typing (the box may be empty for a moment); a valid number is saved as you type.
                  setStrokeText(e.target.value);
                  const v = parseFloat(e.target.value);
                  if (v > 0 && v <= 8) save({ defaultStroke: v });
                }}
                onBlur={() => setStrokeText(null)}
              />
            </div>
            <div className="sth-field">
              <div>
                <strong>Vector line width</strong>
                <small>How thick lines start when you create a new vector.</small>
              </div>
              <input
                className="sth-input sth-input--num"
                type="number"
                aria-label="Vector line width"
                min={0.5}
                max={64}
                step={0.5}
                value={vectorText ?? settings.vectorStroke}
                onChange={(e) => {
                  setVectorText(e.target.value);
                  const v = parseFloat(e.target.value);
                  if (v > 0 && v <= 64) save({ vectorStroke: v });
                }}
                onBlur={() => setVectorText(null)}
              />
            </div>
            <NudgeField label="Small nudge" help="How far the arrow keys move a layer, in pixels." value={settings.nudge} onSave={(nudge) => save({ nudge })} />
            <NudgeField
              label="Big nudge"
              help="How far Shift and the arrow keys move a layer, in pixels."
              value={settings.bigNudge}
              onSave={(bigNudge) => save({ bigNudge })}
            />
            <Toggle
              label="Show the pixel grid"
              help="Shown when a file opens. You can turn it on or off in the View menu."
              on={settings.showGrid}
              onChange={(v) => save({ showGrid: v })}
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
            </div>
            <p className="sth-help">
              {drive
                ? 'Files are saved in this browser first, then synced with Google Drive, so they show up on every computer you sign in on.'
                : 'Files are saved in this browser only: clearing this site’s data removes them. Connect Google Drive below to keep them safe and on every computer, or download a backup.'}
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
                    body: drive
                      ? 'Your files in Google Drive stay, and come back here at the next sync. Disconnect Google Drive first to keep them off this browser.'
                      : `${counts.all + counts.trash} file${counts.all + counts.trash === 1 ? '' : 's'} and your projects are removed for good. Download a backup first if you might want them.`,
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
                <DriveLogo size={22} />
              </span>
              <div className="sth-service-text">
                <strong>Google Drive</strong>
                <small>
                  {drive
                    ? `Connected as ${drive}${
                        !online
                          ? ' · You’re offline'
                          : driveSync.phase === 'saving'
                            ? ' · Syncing…'
                            : driveSync.phase === 'paused'
                              ? ' · Sync paused: press Sync now to sign in again'
                              : driveSync.phase === 'error'
                                ? ` · ${driveSync.error ?? 'Sync failed'}`
                                : driveSync.last
                                  ? ` · Synced ${timeAgo(driveSync.last, now)}`
                                  : ''
                      }`
                    : 'Keep your files in sync with a “Motvin Studio” folder in your Drive, on every computer you use. Studio can only see files it made. Your settings and your own fonts stay on each computer.'}
                </small>
              </div>
              {driveAvailable ? (
                drive ? (
                  <button
                    type="button"
                    className="sth-btn sth-btn--soft"
                    disabled={busy !== null}
                    onClick={() =>
                      void run('disconnect', async () => {
                        const everywhere = driveSync.server;
                        await disconnectDrive(owner);
                        return everywhere ? 'Google Drive disconnected on all your computers' : 'Google Drive disconnected';
                      })
                    }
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
                        await connectDrive(owner);
                        // Connecting syncs straight away: your Drive files show up here, and these go up.
                        const r = await backupToDrive(owner);
                        return r.pulled ? `Google Drive connected · brought in ${r.pulled} file${r.pulled === 1 ? '' : 's'}` : 'Google Drive connected';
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
            {driveAvailable && drive && (
              <>
                <div className="sth-actions sth-actions--indent">
                  <button
                    type="button"
                    className="sth-btn sth-btn--soft"
                    disabled={busy !== null || driveSync.phase === 'saving'}
                    onClick={() =>
                      void run('backup', async () => {
                        const r = await backupToDrive(owner);
                        return r.pulled
                          ? `Synced · brought in ${r.pulled} file${r.pulled === 1 ? '' : 's'} from Google Drive`
                          : `Synced ${r.files} file${r.files === 1 ? '' : 's'} with Google Drive`;
                      })
                    }
                  >
                    {busy === 'backup' || driveSync.phase === 'saving' ? 'Syncing…' : 'Sync now'}
                  </button>
                </div>
                <Toggle
                  label="Sync automatically"
                  help="While Studio is open: your changes go to Drive a few seconds later, and files from your other computers come in."
                  on={driveSync.auto}
                  onChange={(v) => setAutoBackup(owner, v)}
                />
              </>
            )}
          </section>
        </div>
      </div>
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
      <Toast message={toast} />
    </StudioShell>
  );
}

function NudgeField({ label, help, value, onSave }: { label: string; help: string; value: number; onSave: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <div className="sth-field">
      <div>
        <strong>{label}</strong>
        <small>{help}</small>
      </div>
      <input
        className="sth-input sth-input--num"
        type="number"
        aria-label={label}
        min={0.1}
        max={500}
        step={1}
        value={text ?? value}
        onChange={(e) => {
          setText(e.target.value);
          const v = parseFloat(e.target.value);
          if (v > 0 && v <= 500) onSave(v);
        }}
        onBlur={() => setText(null)}
      />
    </div>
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
