'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { askForFonts, fontAccess, fontsChanged } from '@/lib/studio/computerFonts';
import { addFontFile, FONTS_CAME, fontsCame, missingFonts, ownFontsIn } from '@/lib/studio/text';
import type { FontSwaps } from '@/lib/studio/replaceFonts';
import { ReplaceFonts } from './ReplaceFonts';

export type MissingFont = { id: string; name: string | null };

/** The fonts these artboards use that this computer doesn't have (looked up again when either changes). */
export function useMissingFonts(frames: { id: string; source: string }[]): MissingFont[] {
  const [missing, setMissing] = useState<MissingFont[]>([]);
  const [came, setCame] = useState(0);
  // Only a changed artboard is read again.
  const seen = useRef(new Map<string, { source: string; fonts: string[] }>());
  useEffect(() => {
    const on = () => setCame((n) => n + 1);
    window.addEventListener(FONTS_CAME, on);
    return () => window.removeEventListener(FONTS_CAME, on);
  }, []);
  const [ids, setIds] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = new Map<string, { source: string; fonts: string[] }>();
      for (const f of frames) {
        const was = seen.current.get(f.id);
        next.set(f.id, was?.source === f.source ? was : { source: f.source, fonts: ownFontsIn(f.source) });
      }
      seen.current = next;
      setIds([...new Set([...next.values()].flatMap((f) => f.fonts))].sort().join('\n'));
    }, 300);
    return () => clearTimeout(timer);
  }, [frames]);
  useEffect(() => {
    let live = true;
    void missingFonts(ids ? ids.split('\n') : []).then((list) => live && setMissing((was) => (JSON.stringify(was) === JSON.stringify(list) ? was : list)));
    return () => {
      live = false;
    };
  }, [ids, came]);
  return missing;
}

/** Like Figma's missing fonts: says which, and adds or replaces them. The words keep their look until then, as they're saved as shapes. */
export function MissingFonts({
  missing,
  asked,
  used,
  onReplace,
  onDone,
}: {
  missing: MissingFont[];
  /** Goes up when someone tries to edit such a text: a closed note comes back. */ asked: number;
  /** The fonts the file's texts use. */
  used: () => string[];
  /** Puts other fonts in their place, in the whole file: true when done. */
  onReplace: (swaps: FontSwaps) => Promise<boolean>;
  onDone: (message: string) => void;
}) {
  const [closed, setClosed] = useState('');
  /** This computer's fonts were looked through, and it isn't there: a file is what's left. */
  const [looked, setLooked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const file = useRef<HTMLInputElement | null>(null);
  const ids = missing.map((m) => m.id);
  // Installed while away: found on coming back (where the browser may read this computer's fonts).
  const idsKey = ids.join('\n');
  const say = useRef(onDone);
  useEffect(() => {
    say.current = onDone;
  });
  useEffect(() => {
    if (!idsKey) return;
    const list = idsKey.split('\n');
    let looking = false;
    const back = async () => {
      if (looking || document.visibilityState === 'hidden') return;
      looking = true;
      try {
        if (!(await fontsChanged())) return;
        await fontsCame(list);
        const found = list.length - (await missingFonts(list)).length;
        if (found) say.current(`Font${found === 1 ? '' : 's'} found. You can edit the text now.`);
      } finally {
        looking = false;
      }
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [idsKey]);
  const key = `${ids.join('\n')}|${asked}`;
  const closeBox = useCallback(() => setReplacing(false), []);
  if (!missing.length) return null;
  if (replacing) return <ReplaceFonts missing={missing} used={used()} onReplace={onReplace} onError={onDone} onClose={closeBox} />;
  if (closed === key) return null;

  const names = missing.map((m) => m.name ?? 'one from another computer');
  const one = missing.length === 1;
  const list = names.length > 2 ? `${names[0]}, ${names[1]} and ${names.length - 2} more` : names.join(' and ');
  const settled = async () => {
    const left = await missingFonts(ids);
    if (!left.length) onDone(one ? 'Font added. You can edit the text now.' : 'Fonts added. You can edit the text now.');
    return left;
  };
  const add = async () => {
    if (looked || ['none', 'blocked'].includes(await fontAccess())) return file.current?.click();
    setBusy(true);
    // (Read again even when it was allowed before: the font may have just been installed.)
    await askForFonts();
    await fontsCame(ids);
    const left = await settled();
    setBusy(false);
    if (left.length) setLooked(true);
  };
  const take = async (files: File[]) => {
    try {
      const added: string[] = [];
      for (const f of files) added.push((await addFontFile(f, ids)).label);
      const left = await settled();
      if (left.length === missing.length) onDone(`That file is ${added.join(', ')}. This needs ${left.map((m) => m.name).join(', ')}.`);
    } catch (e) {
      onDone((e as Error).message);
    }
  };
  return (
    <div className="mvs-missing" role="status">
      <span>
        <strong>
          Missing font{one ? '' : 's'}: {list}.
        </strong>{' '}
        {looked ? `Not on this computer. Add the font file to edit the text.` : `The text looks the same, but needs the font to be edited.`}
      </span>
      <button type="button" className="mvs-missing-add" disabled={busy} onClick={() => void add()}>
        {looked ? 'Add font file' : one ? 'Add font' : 'Add fonts'}
      </button>
      <button type="button" className="mvs-missing-add mvs-missing-swap" disabled={busy} onClick={() => setReplacing(true)}>
        Replace font{one ? '' : 's'}
      </button>
      <button type="button" className="mvs-icon-btn" aria-label="Close" onClick={() => setClosed(key)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      <input
        ref={file}
        type="file"
        accept=".otf,.ttf,.woff"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) void take(files);
        }}
      />
    </div>
  );
}
