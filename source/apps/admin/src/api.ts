import { boot } from './boot';
import { connectionLost, OFFLINE, OFFLINE_MESSAGE } from './connection';
import { CORE_PARTS, statsQuery } from './types';
import { direct, directOn, setDirect, type ReadAccess } from './direct';

// The agency's dashboards read their stats straight from the platform (direct.ts); a fresh token comes from WordPress.
setDirect(boot.read, () => loadOnce<{ read: ReadAccess | null }>('read-token', {}).then((r) => r.read), ['overview', 'report', 'x', 'summary']);

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public fields: Record<string, string> = {},
    public code = '',
  ) {
    super(message);
  }
}

/** Calls the plugin's REST routes under /wp-json/nahnu-analytics/v1 with the WordPress nonce. */
/** Requests the page started before this script loaded (see Admin/Takeover.php), keyed by path. */
type Prefetched = Record<string, Promise<{ ok: boolean; status: number; text: string }> | undefined>;

/**
 * Recent answers to reads, kept for a short while so moving between screens and tabs does not ask
 * again for the same site, clients or settings. Live numbers (stats) are never kept, and any change
 * (POST, PATCH, PUT, DELETE) clears everything, so nothing stale shows after an edit.
 */
const CACHE_MS = 30_000;
const recent = new Map<string, { at: number; data: Promise<unknown> }>();
const cacheable = (path: string) => !/^(stats|stats-summary|setup\/status|settings\/(geo|usage|backups|alerts)|sites\/[^/]+\/(first-party|transfer|locations))/.test(path.replace(/^\//, ''));

export function forgetCached(): void {
  recent.clear();
  warmed.clear();
}

/**
 * Answers fetched just before they are needed: when the pointer rests on a link or presses it, the
 * next screen's first request starts then, so it is often there by the time the click lands. Live
 * numbers taken this way are used once and only for a few seconds, so nothing old is shown.
 */
const WARM_MS = 10_000;
const warmed = new Map<string, { at: number; data: Promise<unknown> }>();

/** The All sites request for this person's chosen time span (Settings › Appearance). */
export function sitesSummary(): string {
  return 'stats-summary?period=' + (boot.user.sitesPeriod || '30d');
}

/** The first requests each screen makes (with its default period), for the links that lead there. */
export function firstRequests(route: string): string[] {
  const r = route.replace(/^#/, '').split('?')[0];
  let m = r.match(/^\/site\/([A-Za-z0-9-]{8,64})$/);
  // The same address the dashboard asks first (its totals and chart), so a click uses it.
  if (m) {
    const core = 'stats/' + m[1] + '?' + statsQuery(boot.user.sitePeriod || '30d', { only: [...CORE_PARTS] });
    return directOn() ? [core, 'sites/' + m[1]] : [core + '&include=site,segments'];
  }
  m = r.match(/^\/site\/([A-Za-z0-9-]{8,64})\/settings/);
  if (m) return ['sites/' + m[1], 'clients'];
  const fixed: Record<string, string[]> = {
    '/': [sitesSummary()],
    '/sites': [sitesSummary()],
    '/clients': ['clients'],
    '/billing': ['billing/overview'],
    '/settings/tracking': ['settings/tracking'],
    '/settings/appearance': ['settings/appearance'],
  };
  return fixed[r] ?? [];
}

/** Starts a screen's first requests now. Safe to call often: each path is asked once at a time. */
export function warmRoute(route: string): void {
  if (sessionEnded) return;
  for (const path of firstRequests(route)) {
    if (cacheable(path)) {
      void api(path).catch(() => undefined); // Kept like any other read.
      continue;
    }
    const had = warmed.get(path);
    if (had && Date.now() - had.at < WARM_MS) continue;
    if (warmed.size > 30) warmed.clear();
    const data = load(path, {});
    data.catch(() => warmed.delete(path));
    warmed.set(path, { at: Date.now(), data });
  }
}

const SESSION_MESSAGE = 'Your WordPress session has ended. Reload the page to sign in again.';
let sessionEnded = false;

export function hasSessionEnded(): boolean {
  return sessionEnded;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const read = !init.method || init.method === 'GET';
  if (!read) {
    recent.clear();
    warmed.clear();
  }
  const early = read ? warmed.get(path) : undefined;
  if (early) {
    warmed.delete(path); // Used once.
    // A warm-up that failed is not the answer: ask again.
    if (Date.now() - early.at < WARM_MS) return (early.data as Promise<T>).catch(() => load<T>(path, init));
  }
  if (read && cacheable(path)) {
    const hit = recent.get(path);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.data as Promise<T>;
    // Also shares one request between screens asking for the same thing at the same moment.
    const data = load<T>(path, init);
    recent.set(path, { at: Date.now(), data });
    data.catch(() => recent.delete(path));
    return data;
  }
  return load<T>(path, init);
}

/** A site busy with an import answers "busy" for a moment: reads quietly ask again before giving up. */
export const isBusy = (e: unknown) => e instanceof ApiError && e.status === 503 && /busy/i.test(e.message);
const BUSY_WAIT_MS = 3000;

/**
 * A read that failed for a passing reason is asked again before anyone sees an error: once after a
 * moment when the connection blinked or the server or edge had a hiccup (500, 502, 503, 504), and
 * twice with a pause while a site is busy with an import. Changes (POST and the like) are never
 * repeated. Only a connection that stays gone shows as offline.
 */
const isTransient = (e: unknown) => e instanceof ApiError && (e.code === OFFLINE || (e.status >= 500 && e.status <= 504 && e.code !== 'session_ended' && e.code !== 'timeout'));
const RETRY_WAIT_MS = 800;

async function load<T>(path: string, init: { method?: string; body?: unknown }, tries = 2, blips = 1): Promise<T> {
  try {
    return await loadOnce<T>(path, init);
  } catch (e) {
    const read = !init.method || init.method === 'GET';
    if (read && tries > 0 && isBusy(e)) {
      await new Promise((r) => setTimeout(r, BUSY_WAIT_MS));
      return load<T>(path, init, tries - 1, blips);
    }
    if (read && blips > 0 && isTransient(e)) {
      await new Promise((r) => setTimeout(r, RETRY_WAIT_MS));
      return load<T>(path, init, tries, blips - 1);
    }
    if (e instanceof ApiError && e.code === OFFLINE) connectionLost();
    throw e;
  }
}

/** A read that takes longer than this is given up (the person can try again, or a shorter range). */
const READ_TIMEOUT_MS = 120_000;

let renewing: Promise<boolean> | null = null;

/**
 * A fresh REST nonce from WordPress (admin-ajax "rest-nonce"), for a page left open past the
 * nonce's day: the person is still signed in, only the page's nonce is old. False when they are
 * really signed out.
 */
export function renewNonce(): Promise<boolean> {
  renewing ??= fetch(boot.adminUrl.replace(/\/?$/, '/') + 'admin-ajax.php?action=rest-nonce', { credentials: 'same-origin' })
    .then(async (r) => {
      const text = (await r.text()).trim();
      if (!r.ok || !/^[a-f0-9]{10}$/.test(text)) return false;
      boot.nonce = text;
      return true;
    })
    .catch(() => false)
    .finally(() => window.setTimeout(() => (renewing = null), 5000));
  return renewing;
}

// Pages left open for hours: the nonce is renewed every few hours, before it runs out.
if (typeof window !== 'undefined') window.setInterval(() => void renewNonce(), 4 * 3600_000);

async function loadOnce<T>(path: string, init: { method?: string; body?: unknown }, renewed = false): Promise<T> {
  const early = (window as unknown as { NahnuPrefetch?: Prefetched }).NahnuPrefetch;
  const head = early?.[path];
  if (head && !init.method) {
    delete early![path]; // Used once; later refreshes fetch fresh data.
    // Only for the screen the page opened on: later, the numbers are asked for again.
    const got = Date.now() - ((window as unknown as { NahnuPrefetchAt?: number }).NahnuPrefetchAt ?? 0) < 20_000 ? await head.catch(() => null) : null;
    if (got?.ok) return JSON.parse(got.text) as T;
  }
  if (sessionEnded) throw new ApiError(SESSION_MESSAGE, 401, {}, 'session_ended');
  if (!init.method) {
    // Totals and reports: straight from the platform when this page can (direct.ts).
    const fast = await direct<T>(path);
    if (fast !== undefined) return fast;
  }
  let res: Response;
  let text: string;
  const read = !init.method || init.method === 'GET';
  try {
    res = await fetch(boot.restUrl + path.replace(/^\//, ''), {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: {
        'X-WP-Nonce': boot.nonce,
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      ...(read && typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? { signal: AbortSignal.timeout(READ_TIMEOUT_MS) } : {}),
    });
    text = await res.text();
  } catch (e) {
    if ((e as Error)?.name === 'TimeoutError') throw new ApiError('These numbers are taking too long to load. Try again, or a shorter date range.', 504, {}, 'timeout');
    // No answer at all: the connection (or the server) is gone for now. load() asks once more,
    // then screens wait and load again when it is back.
    throw new ApiError(OFFLINE_MESSAGE, 0, {}, OFFLINE);
  }
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      // A proxy or host page instead of WordPress: the server is unreachable for now, not broken.
      throw new ApiError(OFFLINE_MESSAGE, res.status, {}, OFFLINE);
    }
    throw new ApiError('The server sent an unexpected reply. Check the PHP error log.', res.status);
  }

  if (!res.ok) {
    const err = (data ?? {}) as { message?: string; code?: string; data?: { fields?: Record<string, string> } };
    // An old nonce on a page left open: get a new one and ask again, once.
    if (!renewed && (err.code === 'rest_cookie_invalid_nonce' || (res.status === 401 && (err.code === 'rest_forbidden' || err.code === 'rest_not_logged_in'))) && (await renewNonce())) {
      return loadOnce<T>(path, init, true);
    }
    if (err.code === 'rest_cookie_invalid_nonce' || err.code === 'rest_not_logged_in' || (res.status === 401 && err.code === 'rest_forbidden')) {
      // The WordPress session ended (or the page is a day old): stop every timer from retrying and say so once.
      sessionEnded = true;
      window.dispatchEvent(new Event('na:session-ended'));
      throw new ApiError(SESSION_MESSAGE, res.status, {}, 'session_ended');
    }
    throw new ApiError(err.message ?? `Request failed (${res.status}).`, res.status, err.data?.fields ?? {}, err.code ?? '');
  }
  return data as T;
}
