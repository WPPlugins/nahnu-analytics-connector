import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { DEFAULT_ZONE, SearchSelect, timeZoneOptions } from '../ui/SearchSelect';
import { api, ApiError, sitesSummary } from '../api';
import { boot } from '../boot';
import { connectionLost, isConnectionError, isOffline, useConnection } from '../connection';
import { RefreshPicker, refreshEvery, refreshMs, useRefreshEvery } from '../refresh';
import { href } from '../router';
import type { Client, Period, Site, SiteSummary } from '../types';
import { Sparkline } from '../ui/charts';
import { ClientFilter } from '../ui/ClientFilter';
import { change, changeLabel, num } from '../ui/format';
import { ratesWhen, revenueTotal, useRates, type Rates } from '../ui/fx';
import { SetupNeeded } from './SetupNeeded';
import { siteSettingsHref } from './SiteSettings';
import { CombinedViews } from './CombinedViews';

const loadRates = () => api<Rates>('currency/rates');

interface Payload {
  period: Period;
  sites: Site[];
  clients: Client[];
  stats: Record<string, SiteSummary>;
}

/** The last All sites answer, kept in this browser so the screen shows at once and then updates. */
const LAST_KEY = 'na-sites-last';
const PAGE_KEY = 'na-sites-page';
const LIVE_KEY = 'na-sites-live-only';
function lastPayload(): Payload | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(LAST_KEY) ?? 'null') as (Payload & { user?: string }) | null;
    // Only this person's (the browser may be shared), and only the shape this version knows.
    // …and only for the time span chosen now.
    return v && v.user === boot.user.email && Array.isArray(v.sites) && v.stats && (v.period?.key ?? '30d') === (boot.user.sitesPeriod || '30d') ? v : null;
  } catch {
    return null;
  }
}
function keepPayload(d: Payload): void {
  try {
    window.localStorage.setItem(LAST_KEY, JSON.stringify({ ...d, user: boot.user.email }));
  } catch {
    /* Storage full or blocked: the screen just loads normally next time. */
  }
}

export function Sites() {
  const [data, setData] = useState<Payload | null>(() => lastPayload());
  const [fresh, setFresh] = useState(false);
  const perPage = boot.user.perPage ?? 12;
  const every = useRefreshEvery(refreshEvery);
  const [page, setPage] = useState(() => {
    try {
      return Math.max(1, Number(window.sessionStorage.getItem(PAGE_KEY)) || 1);
    } catch {
      return 1;
    }
  });
  const [error, setError] = useState('');
  const [client, setClient] = useState('all');
  const [query, setQuery] = useState('');
  // Only websites with someone on them right now (kept for this browser).
  const [liveOnly, setLiveOnly] = useState(() => {
    try {
      return window.localStorage.getItem(LIVE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleLive = (on: boolean) => {
    setLiveOnly(on);
    try {
      window.localStorage.setItem(LIVE_KEY, on ? '1' : '0');
    } catch {
      /* not kept */
    }
  };
  const [pinned, setPinned] = useState<string[]>(boot.user.pinned ?? []);
  const togglePin = (id: string) => {
    const next = pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id];
    setPinned(next);
    boot.user.pinned = next;
    void api<{ pinned: string[] }>('me/pinned-sites', { method: 'POST', body: { sites: next } }).catch(() => setPinned(pinned));
  };

  // A lost connection shows no error: the last numbers stay, and it loads again when it is back.
  const [retry, setRetry] = useState(0);
  const offline = useConnection(() => setRetry((n) => n + 1));

  useEffect(() => {
    let alive = true;
    const load = (force = false) => {
      if (!force && (document.hidden || isOffline())) return; // No polling in a background tab or offline.
      api<Payload>(sitesSummary())
        .then((d) => {
          if (!alive) return;
          setData(d);
          setFresh(true);
          setError('');
          keepPayload(d);
        })
        .catch((e: Error) => {
          if (!alive) return;
          if (isConnectionError(e)) connectionLost();
          else setError(e.message);
        });
    };
    load(true);
    // As often as this person chose (Settings › Appearance or the picker here), at most every 10 seconds.
    const ms = refreshMs(every, 'sites');
    const timer = ms ? window.setInterval(load, ms) : 0;
    const onShow = () => !document.hidden && load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      alive = false;
      if (timer) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [retry, every]);

  const clientName = useMemo(() => new Map((data?.clients ?? []).map((c) => [c.id, c.name])), [data]);
  const sites = (data?.sites ?? [])
    .filter((s) => client === 'all' || (client === 'none' ? !s.client_id : s.client_id === client))
    .filter((s) => !query.trim() || (s.name + ' ' + s.domains.join(' ')).toLowerCase().includes(query.trim().toLowerCase()))
    .filter((s) => !liveOnly || (data?.stats[s.id]?.live ?? 0) > 0)
    // Pinned first (in the order they were pinned), then by visitors (live only: by people on it now).
    .sort((a, b) => {
      const pa = pinned.indexOf(a.id);
      const pb = pinned.indexOf(b.id);
      if (pa !== pb && (pa < 0 || pb < 0)) return pa < 0 ? 1 : -1;
      if (pa >= 0 && pb >= 0) return pa - pb;
      if (liveOnly) {
        const byLive = (data?.stats[b.id]?.live ?? 0) - (data?.stats[a.id]?.live ?? 0);
        if (byLive) return byLive;
      }
      return (data?.stats[b.id]?.visitors ?? 0) - (data?.stats[a.id]?.visitors ?? 0);
    });
  const pages = Math.max(1, Math.ceil(sites.length / perPage));
  const at = Math.min(page, pages);
  const shown = sites.slice((at - 1) * perPage, at * perPage);
  const keepPage = (n: number) => {
    setPage(n);
    try {
      window.sessionStorage.setItem(PAGE_KEY, String(n));
    } catch {
      /* not kept */
    }
  };
  const goTo = (n: number) => {
    keepPage(n);
    document.getElementById('na-sites-top')?.scrollIntoView({ block: 'start' });
  };
  // A new search or client filter starts again on the first page.
  const filterKey = client + '|' + query + '|' + liveOnly;
  const lastFilter = useRef(filterKey);
  useEffect(() => {
    if (lastFilter.current !== filterKey) {
      lastFilter.current = filterKey;
      keepPage(1);
    }
  }, [filterKey]);
  const unlinked = (data?.sites ?? []).filter((s) => !s.client_id).length;
  const totals = (data?.sites ?? []).reduce(
    (t, s) => {
      const st = data?.stats[s.id];
      return st ? { visitors: t.visitors + st.visitors, live: t.live + st.live, revenue: t.revenue + st.revenue, before: t.before + st.previousVisitors } : t;
    },
    { visitors: 0, live: 0, revenue: 0, before: 0 },
  );
  // Each site's revenue in its currency (sales in other currencies added at today's rates), then
  // all of it in the currency chosen under Data & API › Currency conversion: an estimate.
  const fx = useRates(loadRates);
  const revenue = revenueTotal((data?.sites ?? []).map((s) => data?.stats[s.id]).filter((st): st is NonNullable<typeof st> => !!st), fx);

  return (
    <div className="na-screen">
      <div className="na-page-head" id="na-sites-top">
        <div>
          <h1>All sites</h1>
          <p className="na-muted">
            {data ? `${data.sites.length} ${data.sites.length === 1 ? 'site' : 'sites'} across ${data.clients.length} ${data.clients.length === 1 ? 'client' : 'clients'}${unlinked ? ` · ${unlinked} not linked` : ''} · ${data.period.label.toLowerCase()}${fresh || offline ? '' : ' · updating…'}` : offline ? '' : 'Loading…'}
          </p>
        </div>
        <div className="na-head-actions">
          {data && data.sites.length > 0 && (
            <label className="na-toggle" title="Show only websites with someone on them right now">
              <input id="na-live-only" type="checkbox" role="switch" checked={liveOnly} onChange={(e) => toggleLive(e.target.checked)} />
              <span className="na-toggle-track" aria-hidden="true" />
              <span className="na-muted na-small">Live only</span>
            </label>
          )}
          <RefreshPicker id="na-refresh-sites" />
          <AddSite clients={data?.clients ?? []} preset={client !== 'all' && client !== 'none' ? client : ''} />
        </div>
      </div>

      {offline && (
        <p className="na-offline" role="status">
          <span className="na-offline-dot" aria-hidden="true" />
          {data ? 'Connection lost. The numbers will update when it is back.' : 'Waiting for the connection…'}
        </p>
      )}
      {error && !offline && <SetupNeeded message={error} />}

      {data && data.sites.length > 0 && (
        <div className="na-kpis">
          <div className="na-kpi">
            <div className="na-kpi-label">Unique visitors</div>
            <div className="na-kpi-value">
              {num(totals.visitors)} <Delta value={change(totals.visitors, totals.before)} />
            </div>
          </div>
          <div className="na-kpi">
            <div className="na-kpi-label">Live right now</div>
            <div className="na-kpi-value">
              <span className="na-live-dot" aria-hidden="true" />
              {num(totals.live)}
            </div>
          </div>
          <div className="na-kpi">
            <div className="na-kpi-label">Revenue tracked</div>
            <div className="na-kpi-value">
              {revenue.estimated && revenue.single ? '≈ ' : ''}
              {revenue.text}
            </div>
            {revenue.estimated && (
              <div className="na-kpi-note" title={fx?.source ? `Rates from ${fx.source}` : undefined}>
                Estimate{fx?.display && revenue.single ? ` in ${fx.display}` : ''} at {ratesWhen(fx)}
              </div>
            )}
          </div>
        </div>
      )}

      {data && data.sites.length > 0 && (data.sites.length > 3 || data.clients.length > 1 || (unlinked > 0 && data.clients.length > 0)) && (
        <div className="na-toolbar">
          <div className="na-searchbox">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="M20 20l-4.2-4.2" />
            </svg>
            <label className="na-sr" htmlFor="na-sites-q">
              Search websites
            </label>
            <input id="na-sites-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search websites" autoComplete="off" />
            {!query && (
              <kbd className="na-searchbox-key" aria-hidden="true">
                /
              </kbd>
            )}
          </div>
          {(data.clients.length > 1 || (unlinked > 0 && data.clients.length > 0)) && (
            <ClientFilter
              clients={data.clients.map((c) => ({ id: c.id, name: c.name, sites: data.sites.filter((s) => s.client_id === c.id).length }))}
              value={client}
              unlinked={unlinked}
              total={data.sites.length}
              onChange={setClient}
            />
          )}
        </div>
      )}

      {data && data.sites.length === 0 && (
        <section className="na-card na-empty">
          <h2>No sites yet</h2>
          <p className="na-muted">Add a website to get its snippet or WordPress connection code. Link it to a client now or later. Visits show up here within seconds.</p>
          <div>
            <AddSite clients={data.clients} preset="" label="Add your first website" />
          </div>
        </section>
      )}

      <div className="na-site-grid">
        {shown.map((s) => {
          const st = data?.stats[s.id];
          return (
            <div key={s.id} className="na-site-card">
              <a className="na-site-card-link" href={href('/site/' + s.id)} aria-label={`${s.name} stats`} />
              <div className="na-site-card-head">
                {boot.user.siteIcons && <SiteIcon domain={s.domains[0] ?? ''} name={s.name} />}
                <div className="na-grow">
                  <div className="na-site-name">{s.name}</div>
                  <div className="na-muted na-small">
                    {s.domains[0]}
                    {s.domains.length > 1 ? ` +${s.domains.length - 1}` : ''} ·{' '}
                    {s.client_id ? clientName.get(s.client_id) ?? '' : <span className="na-tag">Not linked</span>}
                  </div>
                </div>
                <button
                  type="button"
                  className={'na-icon-link na-pin' + (pinned.includes(s.id) ? ' is-on' : '')}
                  aria-pressed={pinned.includes(s.id)}
                  aria-label={pinned.includes(s.id) ? `Unpin ${s.name}` : `Pin ${s.name} to the top`}
                  title={pinned.includes(s.id) ? 'Pinned to the top' : 'Pin to the top'}
                  onClick={() => togglePin(s.id)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill={pinned.includes(s.id) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
                  </svg>
                </button>
                <a className="na-icon-link" href={siteSettingsHref(s.id)} aria-label={`${s.name} settings`} title="Settings">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 004.6 15a1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.6a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" />
        </svg>
                </a>
                {st && st.live > 0 && (
                  <span className="na-live">
                    <span className="na-live-dot" aria-hidden="true" />
                    {st.live} live
                  </span>
                )}
              </div>
              <div className="na-site-num">
                <strong>{st ? num(st.visitors) : '—'}</strong>
                <span className="na-muted na-small">visitors</span>
                {st && <Delta value={change(st.visitors, st.previousVisitors)} />}
              </div>
              <Sparkline values={st?.series ?? []} />
            </div>
          );
        })}
      </div>
      {data && data.sites.length > 0 && liveOnly && sites.length === 0 && !query.trim() && (
        <section className="na-card na-empty na-live-empty">
          <h2>Nobody is on {client === 'all' ? 'any of your websites' : 'these websites'} right now</h2>
          <p className="na-muted">Websites show up here as soon as someone visits, and go once nobody has been on them for 5 minutes. This list updates by itself.</p>
          <div>
            <button type="button" className="na-btn" onClick={() => toggleLive(false)}>
              Show all websites
            </button>
          </div>
        </section>
      )}
      {data && query.trim() !== '' && sites.length === 0 && <p className="na-muted">No websites match “{query.trim()}”{liveOnly ? ' with someone on them right now' : ''}.</p>}
      {pages > 1 && (
        <nav className="na-pager" aria-label="Pages of websites">
          <button className="na-btn na-btn-sm" type="button" onClick={() => goTo(at - 1)} disabled={at <= 1}>
            Previous
          </button>
          <span className="na-muted na-small" aria-live="polite">
            {(at - 1) * perPage + 1}–{Math.min(at * perPage, sites.length)} of {sites.length} · page {at} of {pages}
          </span>
          <button className="na-btn na-btn-sm" type="button" onClick={() => goTo(at + 1)} disabled={at >= pages}>
            Next
          </button>
        </nav>
      )}
      {data && data.sites.length > 1 && <CombinedViews sites={data.sites} />}
    </div>
  );
}

/** Add a website, linked to a client or not. Opens its installation instructions when done. */
export function AddSite({ clients, preset, label = 'Add website' }: { clients: Client[]; preset: string; label?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId().replace(/:/g, '');
  const [form, setForm] = useState({ domains: '', name: '', client: preset, timezone: DEFAULT_ZONE });
  const zones = useMemo(() => timeZoneOptions(DEFAULT_ZONE), []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const open = () => {
    setForm({ domains: '', name: '', client: preset, timezone: DEFAULT_ZONE });
    setError('');
    dialog.current?.showModal();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = { client_id: form.client || null, name: form.name.trim() || form.domains.split(/[\s,]+/)[0], domains: form.domains, timezone: form.timezone };
    try {
      let r: { site: Site };
      try {
        r = await api<{ site: Site }>('sites', { method: 'POST', body });
      } catch (err) {
        if (!(err instanceof ApiError && err.code === 'nahnu_analytics_limit' && window.confirm(err.message))) throw err;
        r = await api<{ site: Site }>('sites', { method: 'POST', body: { ...body, force: true } });
      }
      dialog.current?.close();
      window.location.hash = `/site/${r.site.id}/settings/installation`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="na-btn na-btn-primary" type="button" onClick={open}>
        {label}
      </button>
      <dialog ref={dialog} className="na-dialog" aria-labelledby={uid + '-t'}>
        <div className="na-dialog-head">
          <h2 id={uid + '-t'}>Add a website</h2>
          <button className="na-btn na-btn-icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
            ×
          </button>
        </div>
        <form className="na-stack" onSubmit={submit}>
          <div className="na-field">
            <label htmlFor={uid + '-d'}>Domain</label>
            <input
              id={uid + '-d'}
              value={form.domains}
              onChange={(e) => setForm({ ...form, domains: e.target.value })}
              placeholder="example.com"
              autoComplete="off"
              spellCheck={false}
              required
              aria-describedby={uid + '-dh'}
            />
            <div id={uid + '-dh'} className="na-field-hint">
              Subdomains count too. Separate extra domains with commas.
            </div>
          </div>
          <div className="na-field">
            <label htmlFor={uid + '-n'}>Site name (optional)</label>
            <input id={uid + '-n'} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Main website" maxLength={120} />
          </div>
          <div className="na-field">
            <label htmlFor={uid + '-z'}>Where the website is based</label>
            <SearchSelect id={uid + '-z'} value={form.timezone} options={zones} onChange={(timezone) => setForm({ ...form, timezone })} describedBy={uid + '-zh'} placeholder="Search a country, city, state, PST, UTC-8…" />
            <div id={uid + '-zh'} className="na-field-hint">
              Its time zone: days and hours in this website’s stats start there. You can change it later in the site’s settings.
            </div>
          </div>
          <div className="na-field">
            <label htmlFor={uid + '-c'}>Client (optional)</label>
            <select id={uid + '-c'} value={form.client} onChange={(e) => setForm({ ...form, client: e.target.value })} aria-describedby={uid + '-ch'}>
              <option value="">Not linked to a client</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div id={uid + '-ch'} className="na-field-hint">
              You can link or change this later in the site’s settings.
            </div>
          </div>
          {error && (
            <div className="na-notice is-error" role="alert">
              {error}
            </div>
          )}
          <div className="na-actions">
            <button className="na-btn na-btn-primary" type="submit" disabled={busy || !form.domains.trim()}>
              {busy ? 'Adding…' : 'Add website'}
            </button>
            <button className="na-btn" type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function Delta({ value, invert = false }: { value: number | null; invert?: boolean }) {
  if (value === null) return null;
  const good = invert ? value < 0 : value > 0;
  const bad = invert ? value > 0 : value < 0;
  return <span className={'na-delta' + (good ? ' is-up' : bad ? ' is-down' : '')}>{changeLabel(value)}</span>;
}

/** A website's own icon (its favicon, kept by WordPress). Its first letter shows while it loads, and when it has none. */
function SiteIcon({ domain, name }: { domain: string; name: string }) {
  const [state, setState] = useState<'loading' | 'ok' | 'none'>(domain ? 'loading' : 'none');
  const src = boot.restUrl + 'site-icon' + (boot.restUrl.includes('?') ? '&' : '?') + 'd=' + encodeURIComponent(domain) + '&_wpnonce=' + encodeURIComponent(boot.nonce);
  return (
    <span className={'na-site-icon' + (state === 'ok' ? '' : ' is-letter')} aria-hidden="true">
      {state !== 'ok' && (name.trim()[0] ?? domain[0] ?? '?').toUpperCase()}
      {state !== 'none' && <img src={src} alt="" width={20} height={20} loading="lazy" decoding="async" onLoad={() => setState('ok')} onError={() => setState('none')} />}
    </span>
  );
}
