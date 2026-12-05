import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { Site, StatsOptions } from '../types';
import { full, money } from '../ui/format';
import type { DashboardSource } from './dashboard/source';

// Nahnu Links: short links (go.example.com/spring) joined to the visits they brought, by click ID.
// Site settings › Short links shows the connection (sent by the website's connector, or typed here
// for websites without the Nahnu Links client plugin); the dashboard's Short links card shows,
// per link, the clicks, the visits that arrived, and their conversions and revenue.

export interface LinksStatus {
  connected: boolean;
  from: 'client' | 'agency' | '';
  base: string;
  key: string;
  label: string;
  sites: string[];
  version: string;
  lastSync: number;
  error: string;
  links: number;
  clicks: number;
  visits: number;
}

export interface ShortLinkRow {
  id: number;
  name: string;
  title: string;
  destination: string;
  active: boolean;
  clicks: number;
  clicksAll: number;
  visits: number;
  visitors: number;
  landing: number | null;
  converted: number;
  rate: number;
  revenue: number;
  currency: string;
}

const when = (ms: number) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'not yet');

export function ShortLinksSettings({ site }: { site: Site }) {
  const [status, setStatus] = useState<LinksStatus | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [base, setBase] = useState('');
  const [key, setKey] = useState('');
  const [wipe, setWipe] = useState(false);
  const path = `sites/${site.id}/shortlinks`;

  useEffect(() => {
    let alive = true;
    api<LinksStatus>(path)
      .then((s) => alive && setStatus(s))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [site.id]);

  const run = async (what: string, fn: () => Promise<LinksStatus>, ok: string) => {
    setBusy(what);
    setNotice(null);
    try {
      const s = await fn();
      setStatus(s);
      setNotice({ kind: s.error ? 'error' : 'ok', text: s.error || ok });
      return true;
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof ApiError || e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      setBusy('');
    }
  };

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    if (await run('save', () => api<LinksStatus>(path, { method: 'PUT', body: { base: base.trim(), key: key.trim() } }), 'Connected. The links and clicks come in within a minute, then every hour.')) setKey('');
  };

  return (
    <section className="na-card na-panel na-stack" aria-labelledby="na-ss-shortlinks">
      <div>
        <h2 id="na-ss-shortlinks">Short links (Nahnu Links)</h2>
        <p className="na-muted">
          Visits that came from a Nahnu Links short link are joined to the click that sent them, without cookies. The dashboard’s <strong>Short links</strong> card shows, for each link, its clicks, the visits that arrived, and the goals and
          sales of those visits; click a link there to see the whole dashboard for its visitors.
        </p>
      </div>

      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      {!status && !error && <p className="na-muted">Loading…</p>}

      {status?.connected && (
        <>
          <dl className="na-facts" id="na-nl-status">
            <div>
              <dt>Connected</dt>
              <dd>{status.from === 'client' ? 'By the Nahnu Links plugin on the website' : 'By you (agency connection)'}</dd>
            </div>
            <div>
              <dt>Short link service</dt>
              <dd className="is-mono">
                {status.base} <span className="na-muted">key {status.key}</span>
              </dd>
            </div>
            {status.sites.length > 0 && (
              <div>
                <dt>Websites it covers</dt>
                <dd>{status.sites.join(', ')}</dd>
              </div>
            )}
            <div>
              <dt>Short links</dt>
              <dd>{full(status.links)}</dd>
            </div>
            <div>
              <dt>Clicks by people</dt>
              <dd>{full(status.clicks)}</dd>
            </div>
            <div>
              <dt>Visits from short links</dt>
              <dd>{full(status.visits)}</dd>
            </div>
            <div>
              <dt>Last read</dt>
              <dd>{when(status.lastSync)}</dd>
            </div>
          </dl>
          {status.error && (
            <div className="na-notice is-error" role="alert">
              {status.error}
            </div>
          )}
          <div className="na-btn-row na-sl-actions">
            <button type="button" className="na-btn" disabled={!!busy} aria-busy={busy === 'sync'} onClick={() => void run('sync', () => api<{ status: LinksStatus }>(path + '/sync', { method: 'POST' }).then((r) => r.status), 'Read again just now.')}>
              Sync now
            </button>
            <label className="na-check-row">
              <input type="checkbox" checked={wipe} onChange={(e) => setWipe(e.target.checked)} />
              <span>Also delete its links and clicks</span>
            </label>
            <button type="button" className="na-btn na-btn-danger" disabled={!!busy} onClick={() => void run('remove', () => api<LinksStatus>(path + (wipe ? '?data=1' : ''), { method: 'DELETE' }), 'Disconnected.')}>
              Disconnect
            </button>
          </div>
          {status.from === 'client' && <p className="na-muted na-small">The website’s connector keeps this up to date: a new key in Nahnu Links reaches here by itself.</p>}
        </>
      )}

      {status && !status.connected && (
        <>
          <p className="na-muted">
            <strong>WordPress websites with the Nahnu Links client plugin connect by themselves</strong> through the connector plugin: nothing to do here. For other websites, make an analytics connection in Nahnu Links (Settings › Analytics
            connections) and paste its address and key.
          </p>
          <form className="na-stack" onSubmit={connect}>
            <div className="na-field">
              <label htmlFor="na-nl-base">Short link service address</label>
              <input id="na-nl-base" type="url" inputMode="url" value={base} onChange={(e) => setBase(e.target.value)} placeholder="https://go.example.com" required autoComplete="off" spellCheck={false} />
            </div>
            <div className="na-field">
              <label htmlFor="na-nl-key">Site key</label>
              <input id="na-nl-key" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="nlsk_…" required autoComplete="off" spellCheck={false} aria-describedby="na-nl-key-hint" />
              <div id="na-nl-key-hint" className="na-field-hint">
                Kept by the stats service only, never shown again. It can read this website’s short links and their clicks, nothing else.
              </div>
            </div>
            <div>
              <button type="submit" className="na-btn na-btn-primary" disabled={!!busy} aria-busy={busy === 'save'}>
                Test and connect
              </button>
            </div>
          </form>
          <details className="na-details">
            <summary>On a website without WordPress</summary>
            <p className="na-muted na-small">
              Add Nahnu Links’ bridge snippet to the page’s &lt;head&gt; before the stats snippet, and this line right after the stats snippet, so a visit carries the click that sent it:
            </p>
            <pre className="na-code">
              <code>{CLICK_LINE}</code>
            </pre>
          </details>
        </>
      )}

      {notice && (
        <div className={'na-notice ' + (notice.kind === 'ok' ? 'is-ok' : 'is-error')} role={notice.kind === 'ok' ? 'status' : 'alert'}>
          {notice.text}
        </div>
      )}
    </section>
  );
}

/** The line that hands the bridge's click ID to the stats script (the connector prints the same). */
export const CLICK_LINE =
  '<script>(function(s,c){try{c=window.NahnuLinks&&NahnuLinks.click&&NahnuLinks.click()||sessionStorage.getItem("nl_click")||sessionStorage.getItem("nl_click_new")}catch(e){}s=document.querySelector("script[data-k][src]");if(s&&c&&/^[0-9A-Za-z]{16}$/.test(c))s.setAttribute("data-p-nlc",c)})()</script>';

/** The dashboard's Short links card: hidden until the site has short link clicks or visits. */
export function ShortLinksCard({ siteId, period, options, source, onFilter }: { siteId: string; period: string; options: StatsOptions; source: DashboardSource; onFilter?: (name: string) => void }) {
  const [rows, setRows] = useState<ShortLinkRow[] | null>(null);
  const [all, setAll] = useState(false);
  const key = JSON.stringify(options);
  useEffect(() => {
    let alive = true;
    source
      .report(siteId, 'shortlinks', period, options)
      .then((r) => alive && setRows(r.rows as unknown as ShortLinkRow[]))
      // An older Worker without this report, or a long range: nothing to show.
      .catch(() => alive && setRows(null));
    return () => {
      alive = false;
    };
  }, [siteId, period, key]);
  if (!rows || !rows.length) return null;

  const shown = all ? rows : rows.slice(0, 8);
  const anyMoney = rows.some((r) => r.revenue > 0);
  const totals = rows.reduce((t, r) => ({ clicks: t.clicks + r.clicks, visits: t.visits + r.visits, converted: t.converted + r.converted }), { clicks: 0, visits: 0, converted: 0 });
  return (
    <section className="na-card" aria-labelledby="na-sl-title" id="na-shortlinks">
      <div className="na-card-head">
        <h2 id="na-sl-title">Short links</h2>
        <span className="na-muted na-small">
          {full(totals.clicks)} {totals.clicks === 1 ? 'click' : 'clicks'} · {full(totals.visits)} {totals.visits === 1 ? 'visit' : 'visits'} · {full(totals.converted)} converted
        </span>
      </div>
      <div className="na-table-wrap" tabIndex={0}>
        <table className="na-table na-sl-table">
          <thead>
            <tr>
              <th scope="col">Short link</th>
              <th scope="col" className="is-num" title="Clicks by people, counted by Nahnu Links">
                Clicks
              </th>
              <th scope="col" className="is-num">
                Visits
              </th>
              <th scope="col" className="is-num" title="Clicks that arrived on the website as a visit">
                Arrived
              </th>
              <th scope="col" className="is-num" title="Visits that reached a goal">
                Converted
              </th>
              {anyMoney && (
                <th scope="col" className="is-num">
                  Revenue
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td>
                  {onFilter && r.id && r.visits ? (
                    <button type="button" className="na-link-btn is-mono" onClick={() => onFilter(r.name)} title="Show the dashboard for this link’s visits">
                      {r.name}
                    </button>
                  ) : (
                    <span className="is-mono">{r.name}</span>
                  )}
                  {r.title && <div className="na-muted na-small">{r.title}</div>}
                  {!r.active && <span className="na-badge">Off</span>}
                </td>
                <td className="is-num">{full(r.clicks)}</td>
                <td className="is-num">{full(r.visits)}</td>
                <td className="is-num">{r.landing === null ? '—' : r.landing + '%'}</td>
                <td className="is-num">
                  {full(r.converted)}
                  {r.visits > 0 && <span className="na-muted na-small"> {r.rate}%</span>}
                </td>
                {anyMoney && <td className="is-num">{r.revenue ? money(r.revenue, r.currency || 'USD') : '—'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 8 && (
        <button type="button" className="na-btn na-btn-sm" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
      <p className="na-muted na-small">Clicks are Nahnu Links’ count for the period; filters apply to the visits.</p>
    </section>
  );
}
