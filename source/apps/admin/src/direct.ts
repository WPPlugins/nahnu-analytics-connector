/**
 * Direct reads: a dashboard's totals and reports asked straight from the platform (the edge's fast
 * reads) with a short-lived read token the page was given, instead of through WordPress. One round
 * trip to Cloudflare, with no WordPress to start for every number, so stats show sooner and a
 * dashboard left open refreshing costs the WordPress server nothing.
 *
 * WordPress stays the fallback: whenever a direct read cannot be made or fails (no token, a browser
 * extension blocking the address, an older platform, an error), `direct()` answers undefined and
 * the caller asks WordPress as before, which also words any error. Used by the agency's screens
 * (api.ts) and the client portal (its api.ts).
 */
export interface ReadAccess {
  /** The platform's read address. */
  url: string;
  token: string;
  /** When the token ends (unix seconds). */
  exp: number;
}

let access: ReadAccess | null = null;
let gotAt = 0;
let renew: (() => Promise<ReadAccess | null>) | null = null;
let renewing: Promise<void> | null = null;
/** Given up for this page: the platform does not take these tokens. */
let off = false;
/** Not tried until then: the address could not be reached twice in a row (blocked, or the connection is gone). */
let restUntil = 0;
let misses = 0;
const REST_MS = 5 * 60_000;

/** What this page's token may ask (a client's: overview and report; the agency's: the extra reports too). */
let ops: readonly string[] = ['overview', 'report'];

/** Sets (or clears) the page's read token, how to get a fresh one, and the reads it allows. */
export function setDirect(a: ReadAccess | null | undefined, renewWith?: () => Promise<ReadAccess | null>, allow?: readonly string[]): void {
  if (allow) ops = allow;
  access = a && typeof a.url === 'string' && typeof a.token === 'string' && /^https?:\/\//.test(a.url) ? a : null;
  gotAt = Date.now();
  if (renewWith) renew = renewWith;
  renewing = null;
  off = false;
  restUntil = 0;
  misses = 0;
}

/** Whether stats are read directly right now (screens then ask for the site by itself). */
export function directOn(): boolean {
  return !!access && !off && Date.now() >= restUntil && access.exp * 1000 > Date.now();
}

function refresh(): void {
  if (!renew || renewing) return;
  renewing = renew()
    .then((a) => {
      if (a) {
        access = a;
        gotAt = Date.now();
      }
    })
    .catch(() => undefined)
    .finally(() => window.setTimeout(() => (renewing = null), 30_000));
}

const ID = '[A-Za-z0-9-]{8,64}';
const STATS = new RegExp(`^/?stats/(${ID})(/report|/x/[a-z-]{2,30})?\\?(.*)$`);
const TAKES = new Set(['period', 'from', 'to', 'filters', 'compare', 'interval', 'only', 'report', 'limit', 'params']);

/** Every site with its numbers: the agency's All sites (`stats-summary`) and the portal's home (`summary`). */
const SUMMARY = /^\/?(stats-summary|summary)\?period=([a-z0-9]{1,12})$/;

/** A stats path as the platform's read takes it, or null when it is not one the platform answers alone. */
export function directBody(path: string): Record<string, unknown> | null {
  const sum = SUMMARY.exec(path);
  if (sum) return { op: 'summary', list: true, period: sum[2] };
  const m = STATS.exec(path);
  if (!m) return null;
  const q = new URLSearchParams(m[3]);
  // Anything else on the address (the site along with its stats, say) is WordPress's to answer.
  for (const k of q.keys()) if (!TAKES.has(k)) return null;
  const op = !m[2] ? 'overview' : m[2] === '/report' ? 'report' : 'x';
  const body: Record<string, unknown> = { op, site: m[1] };
  const period = (q.get('period') ?? '').replace(/[^a-z0-9]/g, '') || '30d';
  body.period = period;
  if (period === 'custom') {
    body.from = q.get('from') ?? '';
    body.to = q.get('to') ?? '';
  }
  const filters = q.get('filters');
  if (filters) {
    try {
      const f = JSON.parse(filters) as Record<string, unknown>;
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(f ?? {})) if ((typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') && String(v) !== '') clean[k] = String(v).slice(0, 300);
      if (Object.keys(clean).length) body.filters = clean;
    } catch {
      return null;
    }
  }
  const compare = q.get('compare');
  if (compare === 'year' || compare === 'none') body.compare = compare;
  const interval = q.get('interval');
  if (interval && ['hour', 'day', 'week', 'month'].includes(interval)) body.interval = interval;
  const only = q.get('only');
  if (only && /^[a-zA-Z_.,]{1,300}$/.test(only)) body.only = only;
  if (op === 'x') {
    body.name = m[2]!.slice(3);
    if (body.name === 'cross') return null; // Linked websites: WordPress names the clients too.
    const clean: Record<string, unknown> = {};
    const params = q.get('params');
    if (params) {
      try {
        for (const [k, v] of Object.entries((JSON.parse(params) ?? {}) as Record<string, unknown>)) {
          if (/^[a-z_]{1,30}$/.test(k) && v !== null && (typeof v !== 'object' || Array.isArray(v))) clean[k] = typeof v === 'string' ? v.slice(0, 2000) : v;
        }
      } catch {
        return null;
      }
    }
    body.params = clean;
  }
  if (op === 'report') {
    body.report = (q.get('report') ?? '').replace(/[^A-Za-z0-9_:.-]/g, '').slice(0, 80);
    body.limit = Math.max(1, Math.min(5000, Math.trunc(Number(q.get('limit')) || 1000)));
  }
  return body;
}

/** The answer to a stats read, straight from the platform; undefined when WordPress should be asked. */
export async function direct<T>(path: string): Promise<T | undefined> {
  if (!access || off || Date.now() < restUntil) return undefined;
  const body = directBody(path);
  if (!body || !ops.includes(String(body.op))) return undefined;
  const left = access.exp * 1000 - Date.now();
  if (left < 600_000) refresh(); // Ends within ten minutes: a new one, in the background.
  if (left <= 5000) return undefined;
  const used = access;
  let res: Response;
  try {
    // text/plain with the token in the body: a simple request, so the browser does not ask first (no preflight).
    res = await fetch(used.url, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ t: used.token, ...body }),
      ...(typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? { signal: AbortSignal.timeout(30_000) } : {}),
    });
  } catch {
    // Blocked or unreachable: once may be a blink; twice in a row is this browser or network, and
    // WordPress is asked for a while (it also notices a connection that is gone).
    if (++misses >= 2) {
      misses = 0;
      restUntil = Date.now() + REST_MS;
    }
    return undefined;
  }
  if (res.status === 401 || res.status === 403) {
    // A token just made that the platform refuses: an older platform, or another address for this
    // website. A token that was good before: ended or rotated, so a new one is asked for.
    if (Date.now() - gotAt < 120_000 || !renew) off = true;
    else refresh();
    return undefined;
  }
  if (!res.ok) return undefined; // WordPress asks again and words what went wrong.
  try {
    let data = (await res.json()) as T;
    if (body.op === 'summary') {
      // As WordPress answers it: the sites (and clients) listed, and each site's numbers.
      const d = data as unknown as { period?: unknown; sites?: Record<string, unknown>; list?: { sites?: unknown[]; clients?: unknown[] } };
      if (!Array.isArray(d.list?.sites)) return undefined; // An older platform.
      data = { period: d.period ?? null, sites: d.list!.sites, ...(path.replace(/^\//, '').startsWith('stats-summary') ? { clients: d.list!.clients ?? [] } : {}), stats: d.sites ?? {} } as unknown as T;
    }
    misses = 0;
    return data;
  } catch {
    return undefined;
  }
}
