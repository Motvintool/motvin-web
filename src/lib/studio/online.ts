import { useSyncExternalStore } from 'react';

function subscribe(f: () => void): () => void {
  window.addEventListener('online', f);
  window.addEventListener('offline', f);
  return () => {
    window.removeEventListener('online', f);
    window.removeEventListener('offline', f);
  };
}

/** Whether this computer has internet, as far as the browser knows. */
export const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

/** The same, kept up to date on screen. */
export const useOnline = () => useSyncExternalStore(subscribe, isOnline, () => true);
