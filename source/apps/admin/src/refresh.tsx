import { useEffect, useState } from 'react';
import { api } from './api';
import { boot } from './boot';

/**
 * How often All sites and the site dashboards update by themselves: one choice per person, saved in
 * WordPress (user meta, Settings › Appearance or the picker on those pages). Seconds; 0 = only when
 * the page is opened (or the tab shown again).
 */
export const REFRESH_CHOICES: [number, string][] = [
  [5, 'Every 5 seconds (live)'],
  [15, 'Every 15 seconds'],
  [30, 'Every 30 seconds'],
  [60, 'Every minute'],
  [300, 'Every 5 minutes'],
  [0, 'Only when opened'],
];

const listeners = new Set<(n: number) => void>();

export const refreshEvery = (): number => {
  const n = boot.user?.refresh;
  return typeof n === 'number' && REFRESH_CHOICES.some(([v]) => v === n) ? n : 30;
};

/**
 * The choice, kept up to date when it changes on this page. `get` reads it (wp-admin: this
 * person's choice); without one (client portal, share links) every 30 seconds.
 */
export function useRefreshEvery(get: (() => number) | undefined): number {
  const [n, setN] = useState(() => (get ? get() : 30));
  useEffect(() => {
    if (!get) return;
    listeners.add(setN);
    return () => {
      listeners.delete(setN);
    };
  }, []);
  return n;
}

/** Saves the choice (shown straight away, put back if saving fails). */
export async function chooseRefresh(n: number): Promise<void> {
  const before = refreshEvery();
  const tell = (v: number) => listeners.forEach((l) => l(v));
  boot.user.refresh = n;
  tell(n);
  try {
    const r = await api<{ every: number }>('me/refresh', { method: 'POST', body: { every: n } });
    boot.user.refresh = r.every;
    tell(r.every);
  } catch (e) {
    boot.user.refresh = before;
    tell(before);
    throw e;
  }
}

/**
 * Milliseconds between updates, or 0 for none. The "right now" views (last 30 minutes, current
 * visitors) update at least every 10 seconds unless updates are off; All sites, which asks every
 * website, at most every 10 seconds.
 */
export function refreshMs(every: number, kind: 'site' | 'live' | 'sites'): number {
  if (every <= 0) return 0;
  if (kind === 'live') return Math.min(every, 10) * 1000;
  if (kind === 'sites') return Math.max(every, 10) * 1000;
  return every * 1000;
}

/** A small "Updates" picker for the page head: changes the same saved choice. */
export function RefreshPicker({ id }: { id: string }) {
  const every = useRefreshEvery(refreshEvery);
  const [error, setError] = useState('');
  return (
    <span className={'na-refresh' + (error ? ' has-error' : '')}>
      <label htmlFor={id} className="na-muted na-small">
        Updates
      </label>
      <select
        id={id}
        className="na-select-sm"
        value={every}
        aria-describedby={error ? id + '-error' : undefined}
        onChange={(e) => {
          setError('');
          chooseRefresh(Number(e.target.value)).catch((err: Error) => setError(err.message));
        }}
      >
        {REFRESH_CHOICES.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
      {error && (
        <span id={id + '-error'} className="na-refresh-error na-small" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
