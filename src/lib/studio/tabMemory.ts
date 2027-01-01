/** The whole tab's memory right now, where the browser tells it (Chrome and Edge). */
export function tabMemory(): { used: number; limit: number } | null {
  const m = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  return m && m.jsHeapSizeLimit ? { used: m.usedJSHeapSize, limit: m.jsHeapSizeLimit } : null;
}

/** Figma warns at this much, and so do we; it goes once there's clearly room again. */
const FULL = 0.9;
const ROOM = 0.85;

/**
 * Whether to warn, from one look to the next. Two looks in a row have to be high: the number counts what the browser
 * is about to clear away too. `share`: 0 to 1.
 */
export function memoryWatch(): (share: number) => boolean {
  let high = 0;
  let warned = false;
  return (share) => {
    high = share >= FULL ? high + 1 : 0;
    if (high >= 2) warned = true;
    else if (share < ROOM) warned = false;
    return warned;
  };
}
