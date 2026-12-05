import { useEffect, useRef, useState } from 'react';

/**
 * A lost connection is not an error to show: the screens keep what they have, say they are
 * waiting, and load again by themselves once the server answers. While the connection is lost, a
 * light request (HEAD on this same page) is tried every few seconds and whenever the browser says
 * it is online again; the first answer of any kind means the server is reachable.
 */
export const OFFLINE = 'na_offline';
export const OFFLINE_MESSAGE = 'Can’t reach the server right now. Check your connection and try again.';

let lost = false;
let timer = 0;
const listeners = new Set<(offline: boolean) => void>();

/** Whether an error means the server could not be reached (not that it answered with a problem). */
export function isConnectionError(e: unknown): boolean {
  if (e instanceof TypeError) return true; // fetch() could not connect at all.
  if ((e as { code?: string } | null)?.code === OFFLINE) return true;
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function isOffline(): boolean {
  return lost;
}

const notify = () => listeners.forEach((f) => f(lost));

function probe(): void {
  window.clearTimeout(timer);
  if (!lost) return;
  fetch(window.location.href.split('#')[0], { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' })
    .then(() => {
      if (!lost) return;
      lost = false;
      notify();
    })
    .catch(() => {
      timer = window.setTimeout(probe, 4000);
    });
}

/** Marks the connection as lost (once) and starts waiting for it to come back. */
export function connectionLost(): void {
  if (lost) return;
  lost = true;
  notify();
  timer = window.setTimeout(probe, 3000);
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => lost && probe());
  window.addEventListener('offline', () => connectionLost());
}

/**
 * Whether the connection is lost now; `onBack` runs when it comes back (to load the screen again).
 */
export function useConnection(onBack: () => void): boolean {
  const [offline, setOffline] = useState(lost);
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    const f = (now: boolean) => {
      setOffline(now);
      if (!now) back.current();
    };
    listeners.add(f);
    setOffline(lost);
    return () => {
      listeners.delete(f);
    };
  }, []);
  return offline;
}
