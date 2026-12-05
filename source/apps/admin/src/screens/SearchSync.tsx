// When Google Search Console and Bing data is fetched again: the default (Settings › Google & Bing),
// each website's own choice (Site settings › Integrations), and the line on the Search card.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { SearchEngineResult, SearchSyncInfo } from '../types';

type Mode = SearchSyncInfo['mode'];
type DefaultMode = SearchSyncInfo['default'];

export const SYNC_MODES: [DefaultMode, string][] = [
  ['daily', 'Every day'],
  ['weekly', 'Every week'],
  ['manual', 'Only when asked (Refresh)'],
];
/** A website's own choices: the same, and Never (sync off). */
const SITE_MODES: [Mode, string][] = [...SYNC_MODES, ['off', 'Never (sync off)']];
const MODE_WORD: Record<Mode, string> = { daily: 'every day', weekly: 'every week', manual: 'only when asked', off: 'never' };

const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const when = (iso: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');

/** What one engine brought, in words. */
export function engineWord(name: string, r: SearchEngineResult | undefined): string {
  if (!r || r.state === 'none') return `${name}: not linked`;
  if (r.state === 'error') return `${name}: failed${r.error ? ` (${r.error})` : ''}`;
  return `${name}: ${(r.clicks ?? 0).toLocaleString()} clicks, ${(r.impressions ?? 0).toLocaleString()} impressions`;
}

/** One line: what the last fetch brought from each engine, and when it is next. */
export function syncLine(s: SearchSyncInfo): string {
  if (s.mode === 'off') return 'Sync is off: nothing is fetched from Google or Bing for this website.';
  const r = s.result;
  const next = s.mode === 'manual' ? 'Fetched again only when you refresh' : s.next ? `Next fetch ${when(s.next)}` : `Fetched ${MODE_WORD[s.mode]}`;
  if (!r) return `Not fetched yet. ${next}.`;
  if (r.waiting) return `A fresh fetch has started and has not brought data yet. ${next}.`;
  const empty = r.outcome === 'empty' ? ' Google and Bing have no searches for these dates yet: a new or wrong property, or a site too new to show up.' : '';
  const failed = r.outcome === 'error' ? ' It is tried again within 15 minutes, or press Refresh.' : '';
  return `Last fetch ${when(r.at)}: ${engineWord('Google', r.google)}; ${engineWord('Bing', r.bing)}.${empty}${failed} ${next}.`;
}

/** A website's last fetch as a short status, for the list: ok, attention, or waiting. */
function status(s: SiteSync): { tone: 'good' | 'bad' | 'warn' | 'info'; text: string } {
  if (!s.linked.google && !s.linked.bing) return { tone: 'info', text: 'Not linked to Google or Bing' };
  if (s.mode === 'off') return { tone: 'info', text: 'Sync off' };
  const r = s.result;
  if (!r) return { tone: 'warn', text: 'Not fetched yet' };
  if (r.google.state === 'error' || r.bing.state === 'error') return { tone: 'bad', text: 'Failed' };
  if (r.waiting) return { tone: 'warn', text: 'Waiting for its fetch' };
  if (r.outcome === 'empty') return { tone: 'warn', text: 'Fetched, but no search data' };
  return { tone: 'good', text: 'Fetched' };
}

function Engine({ on, r }: { on: boolean; r: SearchEngineResult | undefined }) {
  if (!on) return <span className="na-muted">Not linked</span>;
  if (!r) return <span className="na-muted">Not fetched yet</span>;
  if (r.state === 'error') return <span className="na-bad-text" title={r.error}>Failed: {r.error}</span>;
  if (r.state === 'none') return <span className="na-muted">Not linked then</span>;
  return (
    <span>
      {(r.clicks ?? 0).toLocaleString()} clicks
      <span className="na-muted na-small na-block">{(r.impressions ?? 0).toLocaleString()} impressions</span>
    </span>
  );
}

interface SiteSync extends SearchSyncInfo {
  id: string;
  name: string;
  domains: string[];
  linked: { google: boolean; bing: boolean };
}
interface SyncOverview {
  run: { at: string; fetched: number; failed: number; due: number } | null;
  sites: SiteSync[];
}

interface Progress {
  total: number;
  done: number;
  ok: number;
  fresh: number;
  failed: number;
  /** The website being fetched now (the last one once done). */
  current: string;
  started: number;
}

/** The progress bar of a fetch: how far, which website now, how each went, and about how long is left. */
export function SyncProgress({ p, stopping }: { p: Progress; stopping?: boolean }) {
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const finished = p.done >= p.total;
  const per = p.done ? (Date.now() - p.started) / p.done : 0;
  const left = !finished && p.done >= 2 ? Math.round((per * (p.total - p.done)) / 1000) : 0;
  const leftText = left > 90 ? `about ${Math.round(left / 60)} minutes left` : left > 0 ? `about ${Math.max(5, Math.round(left / 5) * 5)} seconds left` : '';
  const parts = [p.ok ? `${p.ok} with data` : '', p.fresh ? `${p.fresh} up to date` : '', p.failed ? `${p.failed} without data` : ''].filter(Boolean);
  return (
    <div className="na-sync-progress">
      <div className="na-sync-progress-head">
        <span>
          <strong>{finished ? 'Done' : stopping ? 'Stopping after this website…' : `Fetching ${p.current}`}</strong>
          <span className="na-muted"> · {p.done} of {p.total}</span>
        </span>
        <span className="na-muted">{pct}%</span>
      </div>
      <div className="na-progress" role="progressbar" aria-label="Search data fetch" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${p.done} of ${p.total} websites fetched`}>
        <div style={{ width: (finished ? 100 : Math.max(pct, 3)) + '%' }} />
      </div>
      <p className="na-muted na-small" role="status" aria-live="polite">
        {[...parts, leftText].filter(Boolean).join(' · ') || 'Asking Google and Bing…'}
      </p>
    </div>
  );
}

/** Settings › Google & Bing: every website and what its last fetch brought. */
export function SearchSyncList() {
  const [data, setData] = useState<SyncOverview | null>(null);
  const [error, setError] = useState('');
  const [only, setOnly] = useState(true);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Several websites at once: the ones ticked, fetched one after another.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  /** A fetch of one or more websites while it runs (the progress bar). */
  const [bulk, setBulk] = useState<Progress | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const stop = useRef(false);
  const load = () =>
    api<SyncOverview>('search/sync/sites')
      .then(setData)
      .catch((e: Error) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);
  /** Fetches one website: 'ok' when it brought its data, 'fresh' when it was fetched minutes ago, else 'no'. */
  const fetchOne = async (s: SiteSync): Promise<'ok' | 'fresh' | 'no'> => {
    try {
      const info = await api<SearchSyncInfo>(`stats/${s.id}/search/refresh`, { method: 'POST' });
      setData((d) => (d ? { ...d, sites: d.sites.map((x) => (x.id === s.id ? { ...x, ...info } : x)) } : d));
      setRowError((r) => {
        const { [s.id]: _gone, ...rest } = r;
        return rest;
      });
      return info.result?.outcome === 'ok' ? 'ok' : 'no';
    } catch (e) {
      const text = (e as Error).message;
      // Fetched with data minutes ago: nothing to do, and not a problem.
      if (/up to date/.test(text)) return 'fresh';
      setRowError((r) => ({ ...r, [s.id]: text }));
      return 'no';
    }
  };
  /** Fetches websites one after another, with the progress bar; one website from its Refresh, several from Fetch selected. */
  const run = async (list: SiteSync[]) => {
    stop.current = false;
    setMsg(null);
    const p: Progress = { total: list.length, done: 0, ok: 0, fresh: 0, failed: 0, current: '', started: Date.now() };
    setBulk({ ...p });
    for (const s of list) {
      if (stop.current) break;
      p.current = s.name || s.domains[0];
      setBusy(s.id);
      setBulk({ ...p });
      const got = await fetchOne(s);
      p[got === 'ok' ? 'ok' : got === 'fresh' ? 'fresh' : 'failed']++;
      p.done++;
      setBulk({ ...p });
    }
    setBusy('');
    setPicked(new Set());
    const one = list.length === 1;
    setMsg({
      ok: p.failed === 0,
      text: one
        ? p.ok
          ? `${p.current}: fetched with data.`
          : p.fresh
            ? `${p.current} was fetched minutes ago and is up to date.`
            : `${p.current}: no data came back (see its row).`
        : `${stop.current ? 'Stopped. ' : ''}Fetched ${p.ok} of ${list.length} websites with data${p.fresh ? `; ${p.fresh} already up to date (fetched minutes ago)` : ''}${p.failed ? `; ${p.failed} brought none or could not be fetched (see their rows)` : ''}.`,
    });
    // The finished bar stays a moment so the end is seen, then gives way to the summary.
    setTimeout(() => setBulk(null), 1500);
  };
  const refresh = (s: SiteSync) => run([s]);
  const fetchPicked = () => (data ? run(data.sites.filter((s) => picked.has(s.id) && s.mode !== 'off')) : Promise.resolve());
  /** Sync on (back to the default) or off (never fetched), for one website or every ticked one. */
  const setSync = async (list: SiteSync[], on: boolean) => {
    setMsg(null);
    let failed = 0;
    for (const s of list) {
      try {
        const info = await api<SearchSyncInfo>(`stats/${s.id}/search/sync`, { method: 'POST', body: { mode: on ? '' : 'off' } });
        setData((d) => (d ? { ...d, sites: d.sites.map((x) => (x.id === s.id ? { ...x, ...info } : x)) } : d));
      } catch (e) {
        failed++;
        setRowError((r) => ({ ...r, [s.id]: (e as Error).message }));
      }
    }
    if (list.length > 1 || failed) {
      setPicked(new Set());
      setMsg({ ok: !failed, text: `Sync turned ${on ? 'on' : 'off'} for ${list.length - failed} ${list.length - failed === 1 ? 'website' : 'websites'}${on ? ' (they follow the schedule for every website)' : ': nothing is fetched for them from Google or Bing'}.` });
    }
  };
  const toggle = (id: string, on: boolean) =>
    setPicked((p) => {
      const n = new Set(p);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  if (!data) return error ? <p className="na-field-error">{error}</p> : <p className="na-muted">Loading…</p>;
  const order = { bad: 0, warn: 1, good: 2, info: 3 };
  // Websites the sync looks after: linked, with sync on.
  const linked = data.sites.filter((s) => (s.linked.google || s.linked.bing) && s.mode !== 'off');
  const shown = (only ? data.sites.filter((s) => status(s).tone !== 'good' && s.mode !== 'off') : data.sites).slice().sort((a, b) => order[status(a).tone] - order[status(b).tone] || (a.name || '').localeCompare(b.name || ''));
  const counts = { ok: linked.filter((s) => status(s).tone === 'good').length, bad: linked.filter((s) => status(s).tone === 'bad').length, none: data.sites.filter((s) => !s.linked.google && !s.linked.bing).length };
  const pickable = shown.filter((s) => s.linked.google || s.linked.bing);
  const pickedSites = data.sites.filter((s) => picked.has(s.id));
  const toFetch = pickedSites.filter((s) => s.mode !== 'off').length;
  const off = data.sites.filter((s) => (s.linked.google || s.linked.bing) && s.mode === 'off').length;
  const allPicked = pickable.length > 0 && pickable.every((s) => picked.has(s.id));
  const running = !!bulk && bulk.done < bulk.total;
  return (
    <section className="na-card na-panel" aria-labelledby="na-sync-list">
      <h2 id="na-sync-list">What the last fetch brought</h2>
      <p className="na-muted">
        {counts.ok} of {linked.length} linked websites fetched without a problem{counts.bad ? `, ${counts.bad} failed` : ''}.{' '}
        {counts.none ? `${counts.none} ${counts.none === 1 ? 'website is' : 'websites are'} not linked to Google or Bing, so there is nothing to fetch for ${counts.none === 1 ? 'it' : 'them'}. ` : ''}
        {off ? `${off} ${off === 1 ? 'website has its' : 'websites have their'} sync off and ${off === 1 ? 'is' : 'are'} never fetched. ` : ''}
        {data.run
          ? `The background job last ran ${when(data.run.at)} and fetched ${data.run.fetched} ${data.run.fetched === 1 ? 'website' : 'websites'}${data.run.failed ? ` (${data.run.failed} failed)` : ''}${data.run.due ? `; ${data.run.due} more wait for its next run (it fetches 10 an hour)` : ''}.`
          : 'The background job has not run yet; it runs every hour.'}
      </p>
      <label className="na-check-row">
        <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />
        <span>Only websites that need attention</span>
      </label>
      <div className="na-sync-bulk" role="group" aria-label="Fetch several websites">
        <button type="button" className="na-btn na-btn-primary" disabled={running || toFetch === 0 || !!busy} onClick={() => void fetchPicked()}>
          {toFetch ? `Fetch selected (${toFetch})` : 'Fetch selected'}
        </button>
        <button type="button" className="na-btn" disabled={running || picked.size === 0 || !!busy} onClick={() => void setSync(pickedSites, false)}>
          Turn sync off
        </button>
        <button type="button" className="na-btn" disabled={running || picked.size === 0 || !!busy} onClick={() => void setSync(pickedSites, true)}>
          Turn sync on
        </button>
        {running ? (
          <button
            type="button"
            className="na-btn"
            onClick={() => {
              stop.current = true;
              setBulk((b) => (b ? { ...b } : b));
            }}
          >
            Stop
          </button>
        ) : (
          <span className="na-muted na-small">Tick websites below, or tick the box in the header for every website shown. They are fetched one after another.</span>
        )}
      </div>
      {bulk && <SyncProgress p={bulk} stopping={stop.current && bulk.done < bulk.total} />}
      {shown.length === 0 ? (
        <p className="na-muted">{only ? 'Every linked website fetched without a problem.' : 'No websites yet.'}</p>
      ) : (
        <div className="na-table-wrap" tabIndex={0}>
          <table className="na-table">
            <thead>
              <tr>
                <th scope="col" className="na-col-pick">
                  <input
                    type="checkbox"
                    aria-label={allPicked ? 'Untick every website shown' : 'Tick every website shown'}
                    checked={allPicked}
                    disabled={running || pickable.length === 0}
                    onChange={(e) => setPicked(e.target.checked ? new Set([...picked, ...pickable.map((x) => x.id)]) : new Set([...picked].filter((id) => !pickable.some((x) => x.id === id))))}
                  />
                </th>
                <th scope="col">Website</th>
                <th scope="col">Status</th>
                <th scope="col">Google</th>
                <th scope="col">Bing</th>
                <th scope="col">Last fetch</th>
                <th scope="col">Sync</th>
                <th scope="col">
                  <span className="na-sr">Refresh</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => {
                const st = status(s);
                const can = s.linked.google || s.linked.bing;
                return (
                  <tr key={s.id} className={busy === s.id ? 'is-busy' : undefined}>
                    <td className="na-col-pick">
                      {can && (
                        <input
                          type="checkbox"
                          aria-label={`Fetch ${s.name || s.domains[0]}`}
                          checked={picked.has(s.id)}
                          disabled={running}
                          onChange={(e) => toggle(s.id, e.target.checked)}
                        />
                      )}
                    </td>
                    <td>
                      <a href={`#/site/${s.id}/settings/integrations`}>{s.name || s.domains[0]}</a>
                      <span className="na-muted na-small na-block">{s.domains[0]}</span>
                    </td>
                    <td>
                      <span className={'na-status is-' + st.tone}>{busy === s.id ? 'Fetching…' : st.text}</span>
                      {rowError[s.id] && <span className="na-bad-text na-small na-block">{rowError[s.id]}</span>}
                    </td>
                    <td>
                      <Engine on={s.linked.google} r={s.result?.google} />
                    </td>
                    <td>
                      <Engine on={s.linked.bing} r={s.result?.bing} />
                    </td>
                    <td>
                      {s.result ? when(s.result.at) : '—'}
                      {s.result?.from && <span className="na-muted na-small na-block">{`Covered ${day(s.result.from)} to ${day(s.result.to)}`}</span>}
                    </td>
                    <td>
                      {can ? (
                        <label className="na-switch-row">
                          <input
                            type="checkbox"
                            role="switch"
                            aria-label={`Sync ${s.name || s.domains[0]}`}
                            checked={s.mode !== 'off'}
                            disabled={running || !!busy}
                            onChange={(e) => void setSync([s], e.target.checked)}
                          />
                          <span>{s.mode === 'off' ? 'Never' : SYNC_MODES.find(([v]) => v === s.mode)?.[1] ?? s.mode}</span>
                        </label>
                      ) : (
                        <span className="na-muted">—</span>
                      )}
                    </td>
                    <td>
                      {can && s.mode !== 'off' && (
                        <button type="button" className="na-btn na-btn-sm" disabled={!!busy || running} onClick={() => void refresh(s)}>
                          {busy === s.id ? 'Fetching…' : 'Refresh'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {msg && (
        <div className={'na-notice ' + (msg.ok ? 'is-ok' : 'is-error')} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </div>
      )}
    </section>
  );
}

/** Settings › Google & Bing: the default for every website. */
export function SearchSyncDefault() {
  const [mode, setMode] = useState<DefaultMode | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    api<{ default: DefaultMode }>('search/sync')
      .then((r) => setMode(r.default))
      .catch((e: Error) => setMsg({ ok: false, text: e.message }));
  }, []);
  const save = async (m: DefaultMode) => {
    setMode(m);
    setMsg(null);
    try {
      const r = await api<{ default: DefaultMode }>('search/sync', { method: 'POST', body: { default: m } });
      setMode(r.default);
      setMsg({ ok: true, text: 'Saved. Websites with their own choice keep it.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <section className="na-card na-panel" aria-labelledby="na-sync-title">
      <h2 id="na-sync-title">When search data is fetched</h2>
      <p className="na-muted">
        How often each website's Search Console and Bing numbers are fetched again. In between, dashboards, reports and the SEO page read what was fetched last, so opening them asks Google
        and Bing nothing. On weekly and refresh-only websites, periods end on the day of the last fetch. Each website can have its own choice (Site settings › Integrations), and the
        Search card has a Refresh button.
      </p>
      <div className="na-field">
        <label htmlFor="na-sync-default">Fetch search data</label>
        <select id="na-sync-default" value={mode ?? 'daily'} disabled={!mode} onChange={(e) => void save(e.target.value as DefaultMode)}>
          {SYNC_MODES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {msg && (
        <div className={'na-notice ' + (msg.ok ? 'is-ok' : 'is-error')} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </div>
      )}
    </section>
  );
}

/** Site settings › Integrations: this website's own choice, and Refresh. */
export function SearchSyncSite({ siteId }: { siteId: string }) {
  const [info, setInfo] = useState<SearchSyncInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    api<SearchSyncInfo>(`stats/${siteId}/search/sync`)
      .then(setInfo)
      .catch((e: Error) => setMsg({ ok: false, text: e.message }));
  }, [siteId]);
  const run = async (fn: () => Promise<SearchSyncInfo>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      setInfo(await fn());
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  if (!info) return msg ? <p className="na-field-error">{msg.text}</p> : null;
  const def = SYNC_MODES.find(([v]) => v === info.default)?.[1] ?? '';
  const linked = !info.linked || info.linked.google || info.linked.bing;
  return (
    <section className="na-card na-panel" aria-labelledby="na-sync-site">
      <h2 id="na-sync-site">When search data is fetched</h2>
      <div className="na-field">
        <label htmlFor="na-sync-mode">Fetch Google and Bing data for this website</label>
        <select
          id="na-sync-mode"
          value={info.choice}
          disabled={busy}
          onChange={(e) => void run(() => api<SearchSyncInfo>(`stats/${siteId}/search/sync`, { method: 'POST', body: { mode: e.target.value } }), 'Saved.')}
        >
          <option value="">As in Settings › Google &amp; Bing ({def.toLowerCase()})</option>
          {SITE_MODES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <p className="na-muted na-small">{linked ? syncLine(info) : 'This website is not linked to Google Search Console or Bing yet (above), so there is nothing to fetch.'}</p>
      {linked && info.mode !== 'off' && <div>
        <button
          type="button"
          className="na-btn"
          disabled={busy}
          onClick={() => void run(() => api<SearchSyncInfo>(`stats/${siteId}/search/refresh`, { method: 'POST' }), 'Fetched. ' + 'See the line above for what came back.')}
        >
          {busy ? 'Refreshing…' : 'Refresh now'}
        </button>
      </div>}
      {msg && (
        <div className={'na-notice ' + (msg.ok ? 'is-ok' : 'is-error')} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </div>
      )}
    </section>
  );
}
