'use client';

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { COPY_TO_FIGMA_ICON, useCopyToFigma } from '@/components/figma/useCopyToFigma';
import { readSavedAppId } from '@/lib/inspirations/savedApps';
import { DEFAULT_COLLECTION_NAME } from '@/lib/inspirations/store';
import type { App, Flow, Screen, SavedItemType } from '@/lib/inspirations/types';
import { inspirationsApi } from '@/lib/inspirations/api';
import { AppLogo } from './AppLogo';
import { askConfirm } from './ConfirmDialog';
import { useToast } from './Toast';
import { useDeleteCollection } from './useDeleteCollection';
import { useLibrary } from './useLibrary';
import { useDownloadScreens } from './useDownloadAllScreens';

/**
 * Floating bar for saving a selection — apps or screens — into a collection.
 * One flow either way: name it (pre-filled with the shared default board so
 * leaving it untouched is a one-click save) and submit. Screens used to have
 * their own shortcut here that skipped straight into a separate flat "Saved"
 * pool with no naming step; that pool had nowhere left to be viewed once the
 * standalone Saved page was removed, so it's gone — every save, app or
 * screen, goes through the one collection-based path Collections shows.
 * Figma: node 1067:48859 ("float-collection"). On save the bar goes and
 * "Saved to collection" comes up as a toast, stacking with any others.
 *
 * `apps` is expected most-recent-first (AppsGrid reverses the selection
 * Set's insertion order) so the logo stack's frontmost face is whichever app
 * was just checked, not whichever happened to render first in the grid.
 */
/** Our solid chevron (it points right): turned left for Back, down / up for the collection picker. */
const CHEVRON = '/ASSET/Icons/Motvin/chevron-dark.svg';

export function FloatCollectionBar({
  apps,
  screens,
  screenApp,
  items,
  flows,
  actions = false,
  onClose,
  onSaved,
}: {
  apps?: App[];
  screens?: Screen[];
  screenApp?: App;
  items?: { type: SavedItemType; id: string }[];
  /** The flows picked (a flow grid), for Copy to Figma. */
  flows?: Flow[];
  /** A grid's selection (apps, sites or flows): its action bar first. Screens always have one; a single Save does not. */
  actions?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { collections, createCollection, getOrCreateCollectionByName, addToCollection, renameCollection } = useLibrary();
  const deleteWithUndo = useDeleteCollection();
  const { show } = useToast();
  const copyToFigma = useCopyToFigma();
  // The selection as one platform's screens, for Copy to Figma (a grid shows one platform; a stray other one is left out).
  const figmaScreens = (screens ?? []).filter((screen) => screen.platform === screens?.[0]?.platform);
  // A grid's selection of screens or flows gets an action bar first: how many, Download, Copy to Figma (screens, or
  // one flow), Save; Save opens this collection bar. Whole apps, web apps and sites, and a single Save (an app's
  // page, a screen's view), open it directly. The round × beside either clears the selection.
  const kind: 'screens' | 'flows' | 'apps' = screens?.length ? 'screens' : items?.[0]?.type === 'flow' ? 'flows' : 'apps';
  // Whole apps, web apps and sites have only Save, so they open the collection bar directly (no action bar first).
  const screenMode = Boolean(screens?.length) || (actions && Boolean(items?.length) && kind !== 'apps');
  // Screens start on their actions; Save there moves on to the collection bar (apps, sites and flows start there).
  const [step, setStep] = useState<'actions' | 'collect'>('actions');
  const { download, busy: downloading } = useDownloadScreens();
  const zipName = (() => {
    const appIds = new Set((screens ?? []).map((s) => s.appId));
    const slug = appIds.size === 1 ? (screenApp?.slug ?? [...appIds][0]) : 'motvin';
    return `${slug}-screens.zip`;
  })();
  // Copy to Figma takes screens, or one flow at a time.
  const figmaFlow = kind === 'flows' && flows?.length === 1 ? flows[0] : null;
  // Download: the screens picked, or the flows' screens (whole apps, web apps and sites have Save only).
  const downloadSelection = async () => {
    if (kind === 'screens') return download(screens ?? [], zipName);
    if (kind === 'flows') {
      const found = await inspirationsApi.flowsByIds((items ?? []).map((item) => item.id)).catch(() => []);
      const name = found.length === 1 ? `${found[0].flow.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-flow` : 'motvin-flows';
      return download(found.flatMap((entry) => entry.screens), `${name}.zip`);
    }
    return undefined;
  };
  // One short word beside the chip and Save, on every bar ("Select Collections" no longer fits beside the chip).
  const pickLabel = 'Collections';
  const [uiState, setUiState] = useState<'default' | 'expand' | 'add-new-collection'>('default');
  // Moving between the two bars is one bar changing shape: its width slides from the old bar's to the new one's
  // while the new contents fade in (and, for the collection bar, its list slides up). `morphFrom` is the old width.
  const [swapped, setSwapped] = useState(false);
  const barRef = useRef<HTMLElement | null>(null);
  const morphFrom = useRef<number | null>(null);
  const moveTo = (next: 'actions' | 'collect') => {
    morphFrom.current = barRef.current?.getBoundingClientRect().width ?? null;
    setSwapped(true);
    setUiState('default');
    setStep(next);
  };
  useLayoutEffect(() => {
    const el = barRef.current;
    const from = morphFrom.current;
    morphFrom.current = null;
    if (!el || from === null) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const open = requestAnimationFrame(() => {
        if (step === 'collect') setUiState('expand');
      });
      return () => cancelAnimationFrame(open);
    }
    // Its own width once settled, then start from the old one and slide to it.
    el.style.transition = 'none';
    el.style.width = '';
    const to = el.getBoundingClientRect().width;
    el.style.width = `${from}px`;
    el.style.overflow = 'hidden';
    void el.offsetWidth;
    el.style.transition = 'width 420ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 420ms ease';
    el.style.width = `${to}px`;
    const frame = requestAnimationFrame(() => {
      if (step === 'collect') setUiState('expand');
    });
    const done = window.setTimeout(() => {
      el.style.transition = '';
      el.style.width = '';
      el.style.overflow = '';
    }, 460);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(done);
    };
  }, [step]);
  const [name, setName] = useState(DEFAULT_COLLECTION_NAME);
  // Support multi-select, defaulting to no collections selected
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // Right-click on a collection: its Rename / Delete menu, where the pointer is.
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // The menu closes on any click, scroll or Escape elsewhere.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('scroll', close, { capture: true });
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('scroll', close, { capture: true });
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menu]);

  const startRename = (id: string) => {
    setMenu(null);
    setRenameValue(collections.find((c) => c.id === id)?.name ?? '');
    setRenamingId(id);
  };
  // Enter or leaving it saves a real change; a blank name keeps the old one.
  const commitRename = () => {
    if (!renamingId) return;
    const current = collections.find((c) => c.id === renamingId);
    const next = renameValue.trim();
    if (current && next && next !== current.name) {
      const final = renameCollection(current.id, next);
      show(final && final !== next ? `Renamed to “${final}” — that name was taken` : 'Collection renamed');
    }
    setRenamingId(null);
  };
  const removeCollection = (id: string) => {
    setMenu(null);
    const target = collections.find((c) => c.id === id);
    if (!target) return;
    void askConfirm({
      title: `Delete “${target.name}”?`,
      description: 'This will delete the collection and everything saved in it.',
      confirmLabel: 'Delete collection',
    }).then((ok) => {
      if (!ok) return;
      deleteWithUndo(id);
      setSelectedIds((ids) => ids.filter((x) => x !== id));
    });
  };

  // Escape, like the other popups: first back out of the collection list or
  // the new-collection form, then cancel the selection. Left alone while a
  // dialog is open over the page (a preview), which owns the key then.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      if (uiState !== 'default') setUiState('default');
      else onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [uiState, onClose]);

  const onSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    let targetCollectionIds: string[] = [];
    // The one collection it went into, to name in the toast.
    let targetName: string | undefined;

    if (uiState === 'add-new-collection') {
      const trimmed = name.trim();
      if (!trimmed) return;
      // Always a new one: a name already in use becomes "Name copy".
      const collection = createCollection(trimmed);
      targetCollectionIds = [collection.id];
      targetName = collection.name;
    } else {
      // 'default' or 'expand' -> save to selectedIds
      // If none selected, fallback to DEFAULT_COLLECTION_NAME
      if (selectedIds.length === 0) {
        const collection = getOrCreateCollectionByName(DEFAULT_COLLECTION_NAME);
        targetCollectionIds = [collection.id];
        targetName = collection.name;
      } else {
        targetCollectionIds = selectedIds;
        if (selectedIds.length === 1) targetName = collections.find((c) => c.id === selectedIds[0])?.name;
      }
    }

    const itemsToSave = items || (screens ? screens.map(s => ({ type: 'screen' as const, id: s.id })) : (apps || []).map(a => ({ type: 'app' as const, id: a.id })));
    
    for (const collectionId of targetCollectionIds) {
      for (const item of itemsToSave) {
        addToCollection(collectionId, item);
      }
    }
    show(
      targetName
        ? `Saved to “${targetName}”`
        : targetCollectionIds.length > 1
          ? `Saved to ${targetCollectionIds.length} collections`
          : 'Saved to collection',
    );
    onSaved();
  };

  const visualApps = apps ?? (screens && screenApp ? screens.map(() => screenApp) : []);

  const allSelected = collections.length > 0 && collections.every((c) => selectedIds.includes(c.id));

  let selectorText = pickLabel;
  if (selectedIds.length === 1) {
    selectorText = collections.find(c => c.id === selectedIds[0])?.name || pickLabel;
  } else if (selectedIds.length > 1) {
    selectorText = `${selectedIds.length} Selected`;
  }


  // Screens picked: their actions first, in Motvin's own shape — one chip (their apps' logos and how many), one
  // capsule (Download | Copy to Figma), Save with its bookmark. Save opens the collection bar.
  // The chip both bars lead with: the selection's app logos and how many there are ("2 screens", "3 apps").
  const chipLogos = visualApps.slice(0, 2);
  const picked = screens?.length ? screens.length : (items?.length ?? apps?.length ?? 0);
  const pickedType = screens?.length ? 'screen' : (items?.[0]?.type ?? (apps?.length ? 'app' : 'item'));
  // Named as what they are: a website's pages or sections, and web apps or sites — never all "screens" or "apps".
  const noun = (() => {
    if (pickedType === 'screen' && screens?.length) {
      const kinds = new Set((screens ?? []).map((sc) => sc.site?.kind ?? 'screen'));
      return kinds.size === 1 ? ({ page: 'page', section: 'section', screen: 'screen' } as Record<string, string>)[[...kinds][0]] ?? 'screen' : 'screen';
    }
    if (pickedType === 'app') {
      // Each saved app's platform: the one it was saved on ("ramp@site"), else the only one it has.
      const on = new Set(
        (items ?? apps?.map((a) => ({ type: 'app', id: a.id })) ?? []).map((item, i) => {
          const { appId, platform } = readSavedAppId(item.id);
          const app = apps?.find((a) => a.id === appId) ?? apps?.[i];
          return platform ?? (app && app.platforms.length === 1 ? app.platforms[0] : 'ios');
        }),
      );
      const only = on.size === 1 ? [...on][0] : null;
      return only === 'site' ? 'site' : only === 'webapp' ? 'web app' : 'app';
    }
    // A screen saved on its own (a preview's Save): a website's page or section reads from its id ("…-site-…-pages-2").
    if (pickedType === 'screen' && items?.length) {
      const kinds = new Set(items.map((item) => {
        const id = item.id.split(':')[0];
        return !id.includes('-site-') ? 'screen' : id.includes('-sections-') ? 'section' : 'page';
      }));
      return kinds.size === 1 ? [...kinds][0] : 'screen';
    }
    return ({ flow: 'flow', pattern: 'pattern', component: 'element', storeShots: 'screenshot set' } as Record<string, string>)[pickedType] ?? 'item';
  })();
  const chipEl = (
    <span className="ins-float-chip" aria-live="polite">
      {chipLogos.length > 0 && (
        <span className="ins-float-chip-logos" aria-hidden>
          {chipLogos.map((app, i) => (
            <span key={`${app.id}-${i}`} className="ins-float-chip-logo">
              <AppLogo app={app} size={30} />
            </span>
          ))}
        </span>
      )}
      <span className="ins-float-chip-count">
        {picked}
        <span className="ins-float-chip-word"> {picked === 1 ? noun : `${noun}s`}</span>
      </span>
    </span>
  );
  const actionsBar = (
    <div ref={(el) => { barRef.current = el; }} className={`ins-float-collection-bar ins-float-actions ${swapped ? 'ins-float-swapped' : ''}`} role="toolbar" aria-label={`Selected ${noun}s`}>
      <div className="ins-float-collection-main">
        {chipEl}
        {kind !== 'apps' && (
          <span className="ins-float-capsule">
            <button
              type="button"
              className="ins-float-capsule-btn"
              title={kind === 'screens' ? `Download ${screens?.length === 1 ? 'this screen' : `these ${screens?.length ?? 0} screens`}` : `Download their screens`}
              aria-label="Download"
              aria-busy={downloading}
              disabled={downloading}
              onClick={() => void downloadSelection()}
            >
              {/* 16px: the arrow fills its box, where the Figma mark and the bookmark fill ~¾ of theirs — so all three read the same size. */}
              <img src="/ASSET/Icons/Motvin/download-png.svg" alt="" width={16} height={16} />
            </button>
            {(figmaScreens.length > 0 || figmaFlow) && (
              <span className="ins-float-figma">
                <span className="ins-float-capsule-divider" aria-hidden />
                <button
                  type="button"
                  className="ins-float-capsule-btn"
                  title={figmaFlow ? 'Copy this flow to Figma' : `Copy ${figmaScreens.length === 1 ? 'this screen' : `these ${figmaScreens.length} screens`} to Figma`}
                  aria-label="Copy to Figma"
                  onClick={() =>
                    void copyToFigma(
                      figmaFlow
                        ? { platform: figmaFlow.platform, kind: 'flow', id: figmaFlow.id }
                        : { platform: figmaScreens[0].platform, kind: 'screens', ids: figmaScreens.map((screen) => screen.id) },
                    )
                  }
                >
                  <img src={COPY_TO_FIGMA_ICON} alt="" width={20} height={20} />
                </button>
              </span>
            )}
          </span>
        )}
        <button
          type="button"
          className="ins-float-collection-save ins-float-actions-save"
          aria-label="Save"
          onClick={() => moveTo('collect')}
        >
          <img src="/ASSET/Icons/Motvin/save.svg" alt="" width={18} height={18} className="ins-float-save-icon" />
          <span className="ins-float-save-word">Save</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="ins-float-collection" role="region" aria-label={screenMode && step === 'actions' ? 'Selected items' : 'Save selected items to a collection'}>
      {screenMode && step === 'actions' ? actionsBar : (
      <form ref={(el) => { barRef.current = el; }} className={`ins-float-collection-bar ${uiState !== 'default' ? 'is-expanded' : ''} ${swapped ? 'ins-float-swapped' : ''}`} onSubmit={onSubmit}>
        <div className="ins-float-collection-list-wrapper">
          <div className="ins-float-collection-list-inner">
            <div className="ins-float-collection-list-container">
              <div className="ins-float-collection-list-head">
                <div className="ins-float-collection-list-title">Add to Collection</div>
                {/* Once one is picked: every collection at once, or none again. */}
                {selectedIds.length > 0 && collections.length > 1 && uiState !== 'add-new-collection' && (
                  <button
                    type="button"
                    className="ins-float-collection-select-all"
                    onClick={() => setSelectedIds(allSelected ? [] : collections.map((c) => c.id))}
                  >
                    {allSelected ? 'Deselect all' : 'Select all'}
                  </button>
                )}
              </div>
              <div className="ins-float-collection-list">
                {/* Six rows show; more scroll, with "Add to new collection" kept in view below. */}
                <div className="ins-float-collection-scroll">
                  {collections.map(c => (
                    <div 
                      key={c.id} 
                      className={`ins-float-collection-item ${menu?.id === c.id ? 'is-menu-open' : ''}`}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMenu({ id: c.id, x: Math.min(e.clientX, window.innerWidth - 200), y: Math.min(e.clientY, window.innerHeight - 120) });
                      }}
                      onClick={() => {
                        if (renamingId === c.id) return;
                        if (selectedIds.includes(c.id)) {
                          setSelectedIds(selectedIds.filter(id => id !== c.id));
                        } else {
                          setSelectedIds([...selectedIds, c.id]);
                        }
                        setUiState('expand');
                      }}
                    >
                      <div className="ins-float-collection-item-label">
                        <img src="/ASSET/Icons/Motvin/collection-list.svg" alt="" width={22} height={22} style={{ opacity: 0.8 }} />
                        {renamingId === c.id ? (
                          // Renamed where it stands, in its own type: no box.
                          <input
                            className="ins-float-collection-item-rename"
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            onFocus={(e) => {
                              const end = e.currentTarget.value.length;
                              e.currentTarget.setSelectionRange(end, end);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitRename();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                e.stopPropagation();
                                setRenamingId(null);
                              }
                            }}
                            onBlur={commitRename}
                            maxLength={48}
                            aria-label="Collection name"
                            autoFocus
                          />
                        ) : (
                          c.name
                        )}
                      </div>
                      <div className={`ins-float-collection-item-select ${selectedIds.includes(c.id) && uiState !== 'add-new-collection' ? 'is-active' : ''}`} />
                    </div>
                  ))}
                </div>
                <div 
                  className={`ins-float-collection-new ${uiState === 'add-new-collection' ? 'is-hidden' : ''}`}
                  onClick={() => {
                    setUiState('add-new-collection');
                    setName('');
                  }}
                >
                  <div className="ins-float-collection-new-label">
                    <img src="/ASSET/Icons/Motvin/add-new-collection.svg" alt="" width={22} height={22} style={{ opacity: 0.6 }} />
                    Add to new collection
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="ins-float-collection-main">
          {/* Came from the screens' actions: back to them (Download, Copy to Figma) without losing the selection. */}
          {screenMode && (
            <button
              type="button"
              className="ins-float-capsule ins-float-back"
              aria-label="Back to actions"
              title="Back"
              onClick={() => moveTo('actions')}
            >
              <img src={CHEVRON} alt="" width={16} height={16} style={{ transform: 'rotate(180deg)' }} />
            </button>
          )}
          {chipEl}

          {uiState === 'add-new-collection' ? (
            <input
              type="text"
              className="ins-float-collection-input"
              placeholder="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={48}
              aria-label="Collection name"
              autoFocus
            />
          ) : (
            <div 
              className="ins-float-collection-selector"
              onClick={() => setUiState(uiState === 'default' ? 'expand' : 'default')}
            >
              <span className="truncate flex-1">
                {selectorText === pickLabel ? (
                  // On a phone, beside Back and Save, "Collections" has no room: "Select" there (the list says the rest).
                  <>
                    <span className="ins-float-pick-long">{pickLabel}</span>
                    <span className="ins-float-pick-short">Select</span>
                  </>
                ) : (
                  selectorText
                )}
              </span>
              <img src={CHEVRON} alt="" width={16} height={16} style={{ flex: 'none', transform: uiState === 'expand' ? 'rotate(-90deg)' : 'rotate(90deg)', transition: 'transform 0.2s ease' }} />
            </div>
          )}


          <button 
            type="submit" 
            className="ins-float-collection-save ins-float-actions-save"
            aria-label="Save"
            disabled={(uiState === 'add-new-collection' && !name.trim()) || (uiState !== 'add-new-collection' && selectedIds.length === 0)}
          >
            <img src="/ASSET/Icons/Motvin/save.svg" alt="" width={18} height={18} className="ins-float-save-icon" />
            <span className="ins-float-save-word">Save</span>
          </button>
        </div>
      </form>
      )}
      {menu &&
        createPortal(
          <div
            className="ins-context-menu"
            role="menu"
            aria-label="Collection actions"
            style={{ top: menu.y, left: menu.x, width: 180 }}
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <button type="button" role="menuitem" className="ins-context-menu-btn" onClick={() => startRename(menu.id)}>
              <div className="ins-context-menu-btn-content">
                <div className="ins-context-menu-icon">
                  <img alt="" src="/ASSET/Icons/Motvin/edit.svg" />
                </div>
                <p className="ins-context-menu-text">Rename</p>
              </div>
            </button>
            <button type="button" role="menuitem" className="ins-context-menu-btn ins-context-menu-btn--danger" onClick={() => removeCollection(menu.id)}>
              <div className="ins-context-menu-btn-content">
                <div className="ins-context-menu-icon">
                  {/* delete.svg, inline so it takes the item's red. */}
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
                    <path
                      fillRule="evenodd"
                      clipRule="evenodd"
                      d="M4.25 14.75C3.8375 14.75 3.4845 14.6032 3.191 14.3097C2.8975 14.0162 2.7505 13.663 2.75 13.25V3.5H2V2H5.75V1.25H10.25V2H14V3.5H13.25V13.25C13.25 13.6625 13.1032 14.0157 12.8097 14.3097C12.5162 14.6037 12.163 14.7505 11.75 14.75H4.25ZM11.75 3.5H4.25V13.25H11.75V3.5ZM5.75 11.75H7.25V5H5.75V11.75ZM8.75 11.75H10.25V5H8.75V11.75Z"
                      fill="currentColor"
                    />
                  </svg>
                </div>
                <p className="ins-context-menu-text">Delete</p>
              </div>
            </button>
          </div>,
          document.body,
        )}
      {/* Clears the selection (screens, apps or flows alike). */}
      <button type="button" className="ins-float-collection-close" aria-label="Clear selection" title="Clear selection" onClick={onClose}>
        <img src="/ASSET/Icons/Motvin/float-collection-close.svg" alt="" width={20} height={20} />
      </button>
    </div>
  );
}
