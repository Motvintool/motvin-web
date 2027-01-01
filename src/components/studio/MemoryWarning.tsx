'use client';

import { useEffect, useEffectEvent, useState } from 'react';
import { memoryWatch, tabMemory } from '@/lib/studio/tabMemory';

const LOOK_EVERY = 5000;

/**
 * Figma's red memory alert: this tab is nearly full, and the browser closes one that runs out. The file is saved right
 * away; the alert can't be closed and goes by itself once there's room.
 */
export function MemoryWarning({ onSave, onTips }: { onSave: () => Promise<boolean>; onTips: () => void }) {
  const [used, setUsed] = useState<number | null>(null);
  const [saved, setSaved] = useState<boolean | null>(null);
  const save = useEffectEvent(() => {
    setSaved(null);
    void onSave().then(setSaved);
  });
  useEffect(() => {
    if (!tabMemory()) return;
    const watch = memoryWatch();
    let was = false;
    const id = window.setInterval(() => {
      const m = tabMemory()!;
      const full = watch(m.used / m.limit);
      if (full && !was) save();
      was = full;
      setUsed(full ? Math.min(100, Math.round((m.used / m.limit) * 100)) : null);
    }, LOOK_EVERY);
    return () => window.clearInterval(id);
  }, []);
  if (used === null) return null;
  return (
    <div className="mvs-memory" role="alert">
      <strong>Memory almost full ({used}%)</strong>
      <p>
        {saved === false ? 'Your last change isn’t saved yet. ' : saved ? 'Your work is saved. ' : ''}
        Reload to free some. If it comes back, move pages to another file or use smaller images.
      </p>
      <div>
        <button type="button" onClick={() => void onSave().then((ok) => (ok ? window.location.reload() : setSaved(false)))}>
          Save and reload
        </button>
        <button type="button" onClick={onTips}>
          See tips
        </button>
      </div>
    </div>
  );
}
