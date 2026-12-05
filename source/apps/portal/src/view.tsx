// The site's dashboard as shown inside its own WordPress (the connector's Stats page): the connector
// ships this and starts it with what the Worker gave its server (the site, a short-lived read token
// for that site only), and every number comes straight from Cloudflare. New tokens come through
// WordPress, so only someone signed in there sees the stats.
import { StrictMode, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@admin/styles.css';
import './portal.css';
import { SiteDashboard, type DashboardSource } from '@admin/screens/SiteDashboard';
import { statsQuery, type CrossInfo, type DashLayout, type ExploreResult, type Funnel, type FunnelResult, type JourneyResult, type Overview, type Site } from '@admin/types';
import { setFlagBase } from '@admin/ui/places';
import { setLogoBase } from '@admin/ui/logos';

interface ViewBoot {
  site: { id: string; name: string; domains: string[]; timezone: string; currency?: string; addons?: string; links?: Site['links'] };
  funnels?: Funnel[];
  token: string;
  exp: number;
  read: string;
  renew: string;
  logos?: string;
  flags?: string;
  brand?: string;
  layout?: DashLayout | null;
  /** The same page full screen (in WordPress), and the way back from it. */
  open?: string;
  back?: string;
}

const boot = (window as unknown as { NahnuView: ViewBoot }).NahnuView;
setFlagBase(boot.flags);
setLogoBase(boot.logos);

let token = boot.token;
let exp = boot.exp;
let renewing: Promise<void> | null = null;

/** A new token a minute before this one ends (or when the Worker says it ended). */
function renew(): Promise<void> {
  // On the Worker's page: its own address. In the connector: WordPress's admin-ajax (it asks the Worker).
  renewing ??= fetch(boot.renew, { credentials: 'same-origin', cache: 'no-store' })
    .then(async (r) => {
      if (!r.ok) throw new Error('These stats are no longer shown here.');
      const d = (await r.json()) as { token: string; exp: number };
      token = d.token;
      exp = d.exp;
    })
    .finally(() => (renewing = null));
  return renewing;
}

async function read<T>(op: string, body: Record<string, unknown>, again = true): Promise<T> {
  if (exp * 1000 - Date.now() < 60_000) await renew();
  // text/plain: a simple request, so no preflight, from the Worker's page or the client's WordPress.
  const res = await fetch(boot.read, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ t: token, op, site: boot.site.id, ...body }) });
  if (res.status === 401 && again) {
    await renew();
    return read<T>(op, body, false);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Stats are not available right now.');
  return data;
}

/** The dashboard's question as the stats routes take it. */
function asBody(period: string, o?: Parameters<typeof statsQuery>[1]): Record<string, unknown> {
  const q = new URLSearchParams(statsQuery(period, o));
  const out: Record<string, unknown> = {};
  for (const [k, v] of q) out[k] = k === 'filters' ? JSON.parse(v) : v;
  return out;
}

const site = { ...boot.site, client_id: '', site_key: '', created_at: '', snippet: null } as unknown as Site;
const source: DashboardSource = {
  site: async () => site,
  stats: (_id, period, o) => read<Overview>('overview', asBody(period, o)),
  report: (_id, report, period, o) => read('report', { ...asBody(period, o), report, limit: 5000 }),
  crumb: null,
  brand: boot.brand,
  fn: 'nq',
  showSnippet: false,
  layout: { get: async () => boot.layout ?? null },
  // Explore, Journeys and Funnels; on the Linked websites tab, across this client's linked websites.
  insights: {
    funnels: async () => boot.funnels ?? [],
    funnel: (_id, funnel, period, o) => read<FunnelResult>('funnel', { ...asBody(period, o), funnel }),
    journey: (_id, path, period, o) => read<JourneyResult>('journey', { ...asBody(period, o), path }),
    explore: (_id, steps, period, o) => read<ExploreResult>('explore', { ...asBody(period, o), steps }),
    cross: {
      explore: (_id, steps, period, o) => read<{ data: ExploreResult & CrossInfo }>('x', { ...asBody(period, o), name: 'cross-explore', params: { steps } }).then((r) => r.data),
      journey: (_id, path, period, o) => read<{ data: JourneyResult & CrossInfo }>('x', { ...asBody(period, o), name: 'cross-journey', params: { path } }).then((r) => r.data),
      funnel: (_id, funnel, period, o) => read<{ data: FunnelResult & CrossInfo }>('x', { ...asBody(period, o), name: 'cross-funnel', params: { funnel } }).then((r) => r.data),
    },
  },
};

type Theme = 'system' | 'light' | 'dark';
const THEME_KEY = 'na-theme';
function readTheme(): Theme {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

/** Light, dark or the computer's setting; kept in this browser (the connector applies it before drawing). */
function ThemeSwitch() {
  const [choice, setChoice] = useState<Theme>(readTheme);
  const pick = (c: Theme) => {
    setChoice(c);
    if (c === 'system') document.documentElement.removeAttribute('data-na-theme');
    else document.documentElement.setAttribute('data-na-theme', c);
    try {
      if (c === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, c);
    } catch {
      /* private window: for this page only */
    }
  };
  const options: [Theme, string, ReactNode][] = [
    ['light', 'Light', <path key="l" d="M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66 1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14-1.41-1.41M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z" />],
    ['system', 'System', <path key="s" d="M4 5h16v11H4zM9 20h6m-3-4v4" />],
    ['dark', 'Dark', <path key="d" d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />],
  ];
  return (
    <div className="na-theme" role="radiogroup" aria-label="Theme">
      {options.map(([key, label, icon]) => (
        <button key={key} type="button" role="radio" aria-checked={choice === key} className={choice === key ? 'is-on' : ''} onClick={() => pick(key)} title={label + ' theme'}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {icon}
          </svg>
          <span className="na-sr">{label}</span>
        </button>
      ))}
    </div>
  );
}

document.title = boot.site.name + (boot.brand ? ' · ' + boot.brand : '');
// In WordPress (the connector) the page wraps it already; on the Worker's page this is the whole page.
const el = document.getElementById('nahnu-analytics-app');
if (el) {
  createRoot(el).render(
    <StrictMode>
      <main className="np-main np-share-wp">
        <div className="np-container">
          <div className="np-view-bar">
            {boot.back && (
              <a className="na-btn na-btn-sm" href={boot.back}>
                ← Back to WordPress
              </a>
            )}
            <span className="np-view-gap" />
            {boot.open && (
              <a className="na-link-btn np-view-open" href={boot.open} target="_blank" rel="noopener">
                Open in a new tab
              </a>
            )}
            <ThemeSwitch />
          </div>
          <SiteDashboard id={boot.site.id} source={source} />
        </div>
      </main>
    </StrictMode>,
  );
}
