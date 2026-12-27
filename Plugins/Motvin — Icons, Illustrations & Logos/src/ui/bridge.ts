import type { ToMain, ToUi } from '../shared';

/** Messages between the panel and the plugin's main code (src/code.ts). */

export function toMain(message: ToMain) {
  parent.postMessage({ pluginMessage: message }, '*');
}

type Listener = (message: ToUi) => void;
const listeners = new Set<Listener>();

window.addEventListener('message', (event) => {
  const message = (event.data as { pluginMessage?: ToUi } | null)?.pluginMessage;
  if (!message) return;
  // Something just landed on the canvas (added, dropped or swapped) and is selected there: hand the keyboard back to
  // Figma, so Delete, arrow keys and shortcuts act on it without clicking it first.
  if (message.type === 'placed') focusCanvas();
  for (const listener of listeners) listener(message);
});

/** Gives keyboard focus back to Figma's canvas: the panel lets go of it and the window around it takes it. */
export function focusCanvas() {
  (document.activeElement as HTMLElement | null)?.blur?.();
  for (const frame of [parent, top]) {
    try {
      frame?.focus();
    } catch {
      // Not allowed from here; the next one may be.
    }
  }
}

export function onMain(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Sends items to the canvas (added or swapped in) and resolves with how many layers were made, or rejects with the reason. */
export function place(message: Extract<ToMain, { type: 'place-items' | 'swap-items' | 'make-board' }>): Promise<number> {
  return new Promise((resolve, reject) => {
    const stop = onMain((reply) => {
      if (reply.type === 'placed') {
        stop();
        resolve(reply.count);
      } else if (reply.type === 'place-failed') {
        stop();
        reject(new Error(reply.message));
      }
    });
    toMain(message);
  });
}
