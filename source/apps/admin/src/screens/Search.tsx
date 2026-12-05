import { useEffect, useState, type FormEvent } from 'react';
import type { IndexingResult, InsightsSource, InspectResult, SearchEngine, SearchReport, StatsOptions } from '../types';
import { BarList, Tabs } from '../ui/BarList';
import { LineChart } from '../ui/charts';
import { change, full, money } from '../ui/format';
import { Delta } from './Sites';
import { syncLine } from './SearchSync';

const ENGINE: Record<string, string> = { google: 'Google', bing: 'Bing', all: 'Google and Bing' };
const dec = (n: number, d = 1) => n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });

/** A position and how it moved since the period before (lower is better). */
function Position({ now, before }: { now: number; before: number | null | undefined }) {
  if (!now) return <span className="na-muted">—</span>;
  const moved = before ? Math.round((before - now) * 10) / 10 : 0;
  return (
    <span className="na-pos">
      {dec(now)}
      {moved !== 0 && Math.abs(moved) >= 0.5 && (
        <span className={'na-pos-move ' + (moved > 0 ? 'is-up' : 'is-down')} title={`Was ${dec(before ?? 0)}`}>
          {moved > 0 ? '▲' : '▼'}
          {dec(Math.abs(moved))}
        </span>
      )}
    </span>
  );
}

function EngineTag({ engine }: { engine: string }) {
  return <span className={'na-engine is-' + engine}>{engine === 'all' ? 'Both' : ENGINE[engine] ?? engine}</span>;
}

type Tab = 'terms' | 'pages' | 'wins' | 'sales' | 'places';

// The Search card and the New and lost terms card read the same report: one request for both.
const reports = new Map<string, { at: number; p: Promise<SearchReport> }>();
function loadSearch(source: InsightsSource, siteId: string, period: string, options: StatsOptions, engine: SearchEngine): Promise<SearchReport> {
  const key = [siteId, period, JSON.stringify(options), engine].join('|');
  const hit = reports.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = source.search!(siteId, period, options, engine);
  p.catch(() => reports.delete(key));
  reports.set(key, { at: Date.now(), p });
  return p;
}

/**
 * Search on the site dashboard: clicks, impressions, click rate and position against the period
 * before; a chart; search terms; pages with what search visitors did there; quick wins; search to
 * sales; countries and devices (Google). Google, Bing, or both added up.
 */
export function SearchCard({ siteId, period, options, source }: { siteId: string; period: string; options: StatsOptions; source: InsightsSource }) {
  const [engine, setEngine] = useState<SearchEngine>('all');
  const [data, setData] = useState<SearchReport | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('terms');
  const [more, setMore] = useState(false);
  const [round, setRound] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const key = JSON.stringify(options);
  // Refresh: fetch this website's Google and Bing data again now, then show it.
  const refresh = async () => {
    if (!source.searchRefresh) return;
    setRefreshing(true);
    setError('');
    try {
      await source.searchRefresh(siteId);
      for (const k of [...reports.keys()]) if (k.startsWith(siteId + '|')) reports.delete(k);
      setRound((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  };
  useEffect(() => {
    let alive = true;
    setError('');
    if (!source.search) return;
    loadSearch(source, siteId, period, options, engine)
      .then((r) => {
        if (!alive) return;
        setData(r);
        setError(r.error ?? '');
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [siteId, period, key, engine, round]);

  if (!data?.linked && !error) return null;
  if (!data) return error ? <section className="na-card na-search-card"><h2>Search</h2><p className="na-field-error">{error}</p></section> : null;

  const both = data.engines.google && data.engines.bing;
  const t = data.totals;
  const p = data.previous;
  const brandTotal = data.brand.brand.clicks + data.brand.other.clicks;
  const brandShare = brandTotal ? Math.round((data.brand.brand.clicks / brandTotal) * 100) : 0;
  const salesByPage = new Map(data.sales.pages.map((x) => [x.page, x]));
  const cur = data.sales.currency;
  const cash = (n: number) => (cur ? money(n, cur) : full(Math.round(n)));
  const rows = more ? 100 : 12;
  const kpis: { label: string; value: string; delta: number | null; invert?: boolean; pos?: boolean }[] = [
    { label: 'Clicks', value: full(t.clicks), delta: change(t.clicks, p.clicks) },
    { label: 'Impressions', value: full(t.impressions), delta: change(t.impressions, p.impressions) },
    { label: 'Click rate', value: dec(t.ctr) + '%', delta: change(t.ctr, p.ctr) },
    { label: 'Average position', value: t.position ? dec(t.position) : '—', delta: null, pos: true },
  ];
  const tabs: [Tab, string][] = [
    ['terms', 'Search terms'],
    ['pages', 'Pages'],
    ['wins', `Quick wins${data.wins.length ? ` (${data.wins.length})` : ''}`],
    ['sales', 'Search to sales'],
  ];
  if (data.countries.length || data.devices.length) tabs.push(['places', 'Countries and devices']);

  return (
    <section className="na-card na-search-card" aria-labelledby="na-search-title">
      <div className="na-card-head">
        <h2 id="na-search-title">Search</h2>
        {both ? (
          <Tabs
            label="Search engine"
            value={engine}
            onChange={setEngine}
            options={[
              ['all', 'All'],
              ['google', 'Google'],
              ['bing', 'Bing'],
            ]}
          />
        ) : (
          <span className="na-muted na-small">{data.engines.google ? 'Google Search Console' : 'Bing Webmaster Tools'}</span>
        )}
      </div>
      {error && <p className="na-field-error">{error}</p>}
      {Object.entries(data.errors).map(([e, m]) => (
        <p key={e} className="na-notice is-warn" role="status">
          {ENGINE[e]}: {m}
        </p>
      ))}

      <div className="na-kpi-strip na-search-kpis">
        {kpis.map((k) => (
          <div key={k.label} className="na-kpi-tile">
            <span className="na-kpi-label">{k.label}</span>
            <span className="na-kpi-value">
              {k.pos ? <Position now={t.position} before={p.position} /> : k.value} {!k.pos && <Delta value={k.delta} invert={k.invert} />}
            </span>
          </div>
        ))}
      </div>

      {data.series.length > 1 && (
        <div className="na-chart-wrap">
          <LineChart points={data.series.map((s) => ({ t: s.date + 'T00:00:00Z', value: s.clicks }))} hourly={false} label="Clicks from search" interval={data.interval === 'week' ? 'week' : 'day'} />
        </div>
      )}

      {brandTotal > 0 && (
        <div className="na-brand-split" aria-label="Searches for the business itself and other searches">
          <div className="na-brand-bar" aria-hidden="true">
            <span style={{ width: `${brandShare}%` }} />
          </div>
          <p className="na-small">
            <strong>{brandShare}%</strong> of clicks came from searches for the business itself ({full(data.brand.brand.clicks)})
            {data.brand.terms.length > 0 && <span className="na-muted"> · {data.brand.terms.join(', ')}</span>}. <strong>{100 - brandShare}%</strong> from other searches ({full(data.brand.other.clicks)}): people finding
            it without knowing the name.
            {source.searchSettings && (
              <>
                {' '}
                <a href={source.searchSettings(siteId)}>Change the brand words</a>
              </>
            )}
          </p>
        </div>
      )}

      <Tabs label="Search details" value={tab} onChange={(v) => setTab(v)} options={tabs} />

      {tab === 'terms' && (
        <div className="na-table-wrap" tabIndex={0}>
          <table className="na-table na-search-table">
            <thead>
              <tr>
                <th scope="col">Search term</th>
                <th scope="col" className="is-num">Clicks</th>
                <th scope="col" className="is-num">Impressions</th>
                <th scope="col" className="is-num">Click rate</th>
                <th scope="col" className="is-num">Position</th>
              </tr>
            </thead>
            <tbody>
              {data.queries.slice(0, rows).map((q) => (
                <tr key={q.query + q.engine}>
                  <td>
                    {q.query}
                    {q.brand && <span className="na-tag">Brand</span>}
                    {data.engine === 'all' && <EngineTag engine={q.engine} />}
                  </td>
                  <td className="is-num">{full(q.clicks)}</td>
                  <td className="is-num">{full(q.impressions)}</td>
                  <td className="is-num">{dec(q.ctr)}%</td>
                  <td className="is-num">
                    <Position now={q.position} before={q.previous_position} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.queries.length === 0 && <p className="na-muted">No search terms for this period yet.</p>}
        </div>
      )}

      {tab === 'pages' && (
        <div className="na-table-wrap" tabIndex={0}>
          <table className="na-table na-search-table">
            <thead>
              <tr>
                <th scope="col">Page</th>
                <th scope="col" className="is-num">Clicks</th>
                <th scope="col" className="is-num">Position</th>
                <th scope="col" className="is-num" title="Visits from search counted on the site">
                  Visits
                </th>
                <th scope="col" className="is-num">Converted</th>
                <th scope="col" className="is-num">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {data.pages.slice(0, rows).map((pg) => {
                const s = salesByPage.get(pg.page);
                return (
                  <tr key={pg.page}>
                    <td className="is-mono">{pg.page}</td>
                    <td className="is-num">{full(pg.clicks)}</td>
                    <td className="is-num">{pg.position ? dec(pg.position) : '—'}</td>
                    <td className="is-num">{s ? full(s.visits) : '—'}</td>
                    <td className="is-num">{s && s.visits ? `${dec(s.rate)}%` : '—'}</td>
                    <td className="is-num">{s && s.revenue ? cash(s.revenue) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="na-muted na-small">
            Clicks and position from {ENGINE[data.engine]}; visits, conversions and revenue are the site’s own visits that arrived from search on that page.
          </p>
        </div>
      )}

      {tab === 'wins' && (
        <div className="na-stack">
          {data.wins.length === 0 && <p className="na-muted">Nothing stands out for this period: no search terms just off page one, and click rates look usual for their positions.</p>}
          <ul className="na-wins">
            {data.wins.slice(0, rows).map((w) => (
              <li key={w.kind + w.query + w.engine} className={'na-win is-' + w.kind}>
                <span className="na-win-kind">{w.kind === 'near' ? 'Almost on page one' : 'Rarely clicked'}</span>
                <strong>“{w.query}”</strong>
                {w.page && <span className="na-muted is-mono"> {w.page}</span>}
                {data.engine === 'all' && <EngineTag engine={w.engine} />}
                <p className="na-small">
                  {w.kind === 'near'
                    ? `At position ${dec(w.position)} with ${full(w.impressions)} impressions. A little more on this topic (a better heading, a few paragraphs answering the search, links from other pages) could bring it to page one, where most clicks happen.`
                    : `At position ${dec(w.position)}, but only ${dec(w.ctr)}% of the ${full(w.impressions)} people who see it click (usually about ${dec(w.expected_ctr, 0)}% there). A title and description that match this search more closely would likely bring more clicks.`}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'sales' && (
        <div className="na-stack">
          {data.sales.error && <p className="na-field-error">{data.sales.error}</p>}
          {data.sales.queries.length > 0 ? (
            <div className="na-table-wrap" tabIndex={0}>
              <table className="na-table na-search-table">
                <thead>
                  <tr>
                    <th scope="col">Search term → landing page</th>
                    <th scope="col" className="is-num">Clicks</th>
                    <th scope="col" className="is-num">Page converts</th>
                    <th scope="col" className="is-num">About</th>
                    <th scope="col" className="is-num">Revenue, about</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sales.queries.slice(0, rows).map((q) => (
                    <tr key={q.query + q.page}>
                      <td>
                        {q.query} <span className="na-muted is-mono">→ {q.page}</span>
                        {q.visits < 20 && <span className="na-tag" title={`Only ${q.visits} search visits to this page so far`}>Rough</span>}
                      </td>
                      <td className="is-num">{full(q.clicks)}</td>
                      <td className="is-num">{dec(q.rate)}%</td>
                      <td className="is-num">{dec(q.conversions)} conversions</td>
                      <td className="is-num">{q.revenue ? cash(q.revenue) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            !data.sales.error && <p className="na-muted">Not enough visits from search have landed on the pages behind these search terms yet.</p>
          )}
          <p className="na-muted na-small">
            Search engines do not say which visitor searched what, so each search term gets the results of the page it leads to: its clicks times how that page’s visits from search converted. Goals
            count as conversions (or any event, without goals); revenue is from sales recorded on the site.
          </p>
        </div>
      )}

      {tab === 'places' && (
        <div className="na-dash-grid">
          <BarList nameLabel="Country" valueLabel="Clicks" rows={data.countries.map((c) => ({ name: c.name, value: c.clicks, extra: dec(c.position) }))} extraLabel="Position" />
          <BarList nameLabel="Device" valueLabel="Clicks" rows={data.devices.map((c) => ({ name: c.name, value: c.clicks, extra: dec(c.position) }))} extraLabel="Position" />
        </div>
      )}

      {(tab === 'terms' || tab === 'pages' || tab === 'wins' || tab === 'sales') &&
        ((tab === 'terms' && data.queries.length > 12) || (tab === 'pages' && data.pages.length > 12) || (tab === 'wins' && data.wins.length > 12) || (tab === 'sales' && data.sales.queries.length > 12)) && (
          <div>
            <button className="na-btn na-btn-sm" type="button" onClick={() => setMore(!more)}>
              {more ? 'Show fewer' : 'Show more'}
            </button>
          </div>
        )}
      {data.notes.length > 0 && <p className="na-muted na-small">{data.notes.join(' ')}</p>}
      {data.sync && (
        <div className="na-search-sync">
          <p className="na-muted na-small">
            {syncLine(data.sync)}
            {data.sync.mode !== 'daily' && data.sync.to && ` These numbers run to ${when(data.sync.to)}.`}
          </p>
          {source.searchRefresh && (
            <button type="button" className="na-btn na-btn-sm" onClick={() => void refresh()} disabled={refreshing}>
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

const when = (d: string) => (d ? new Date(d.length === 10 ? d + 'T12:00:00Z' : d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');

/** Sitemaps and crawl problems, and checking one page in Google and Bing. */
export function IndexingCard({ siteId, source }: { siteId: string; source: InsightsSource }) {
  const [data, setData] = useState<IndexingResult | null>(null);
  const [error, setError] = useState('');
  const [path, setPath] = useState('');
  const [check, setCheck] = useState<InspectResult | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    source.indexing?.(siteId).then(
      (r) => {
        setData(r);
        setError(r.error ?? '');
      },
      (e: Error) => setError(e.message),
    );
  }, [siteId]);
  if (!data || (!data.engines?.google && !data.engines?.bing)) return error && data ? <p className="na-field-error">{error}</p> : null;

  const inspect = async (e: FormEvent) => {
    e.preventDefault();
    if (!source.inspect || !path.trim()) return;
    setBusy(true);
    setCheck(null);
    try {
      setCheck(await source.inspect(siteId, path.trim()));
    } catch (err) {
      setCheck({ path, google: null, bing: null, errors: { all: (err as Error).message } });
    } finally {
      setBusy(false);
    }
  };
  const sitemaps = [...(data.google?.sitemaps ?? []).map((m) => ({ ...m, engine: 'google' })), ...(data.bing?.sitemaps ?? []).map((m) => ({ ...m, engine: 'bing' }))];
  return (
    <section className="na-card na-half-card" aria-labelledby="na-index-title">
      <div className="na-card-head">
        <h2 id="na-index-title">Indexing</h2>
      </div>
      <p className="na-muted na-small">Is the site in search, and can the engines read it?</p>
      {Object.entries(data.errors).map(([k, m]) => (
        <p key={k} className="na-notice is-warn" role="status">
          {ENGINE[k]}: {m}
        </p>
      ))}
      <form className="na-inline-form" onSubmit={inspect}>
        <div className="na-field">
          <label htmlFor="na-inspect">Check a page</label>
          <input id="na-inspect" className="is-mono" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/menu" autoComplete="off" spellCheck={false} />
        </div>
        <button className="na-btn" type="submit" disabled={busy || !path.trim()}>
          {busy ? 'Checking…' : 'Check'}
        </button>
      </form>
      {check && (
        <div role="status">
        <ul className="na-inspect">
          {Object.entries(check.errors).map(([k, m]) => (
            <li key={k} className="na-field-error">
              {ENGINE[k] ?? ''} {m}
            </li>
          ))}
          {check.google && (
            <li className={check.google.indexed ? 'is-good' : 'is-warn'}>
              <strong>Google:</strong> {check.google.indexed ? 'In Google’s index' : 'Not in Google’s index'} · {check.google.coverage || check.google.verdict}
              {check.google.crawled && <span className="na-muted"> · crawled {when(check.google.crawled)}</span>}
              {check.google.robots === 'DISALLOWED' && <span> · blocked by robots.txt</span>}
            </li>
          )}
          {check.bing && (
            <li className={check.bing.indexed ? 'is-good' : 'is-warn'}>
              <strong>Bing:</strong> {check.bing.crawled ? `Crawled ${when(check.bing.crawled)}` : 'Not crawled yet'}
              {check.bing.status ? ` · answered ${check.bing.status}` : ''}
              {check.bing.discovered && <span className="na-muted"> · found {when(check.bing.discovered)}</span>}
            </li>
          )}
        </ul>
        </div>
      )}
      {sitemaps.length > 0 && (
        <div className="na-table-wrap" tabIndex={0}>
          <table className="na-table na-search-table">
            <thead>
              <tr>
                <th scope="col">Sitemap</th>
                <th scope="col">Last read</th>
                <th scope="col" className="is-num">Pages</th>
                <th scope="col">Problems</th>
              </tr>
            </thead>
            <tbody>
              {sitemaps.map((m) => (
                <tr key={m.engine + m.url}>
                  <td>
                    <span className="is-mono">{m.url.replace(/^https?:\/\/[^/]+/, '')}</span> <EngineTag engine={m.engine} />
                  </td>
                  <td>{m.pending ? 'Waiting' : when(m.read)}</td>
                  <td className="is-num">{full(m.pages)}</td>
                  <td>{m.errors ? <span className="na-warn-text">{m.errors} errors</span> : m.warnings ? `${m.warnings} warnings` : m.status && m.status !== 'Success' ? m.status : 'None'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sitemaps.length === 0 && <p className="na-muted">No sitemaps sent to the search engines yet. Most SEO plugins make one at /sitemap_index.xml or /sitemap.xml; add it in Search Console and Bing Webmaster Tools.</p>}
      {data.bing && data.bing.issue_count > 0 && (
        <div className="na-stack">
          <h3 className="na-h3">
            Bing found {data.bing.issue_count} {data.bing.issue_count === 1 ? 'page' : 'pages'} it could not crawl
          </h3>
          <ul className="na-plain-list">
            {data.bing.issues.slice(0, 6).map((i) => (
              <li key={i.url}>
                <span className="is-mono">{i.url.replace(/^https?:\/\/[^/]+/, '')}</span> <span className="na-muted">· {i.issues}{i.code ? ` (${i.code})` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/**
 * New and lost search terms (half size): searches that brought clicks this period and not the
 * period before, and searches that brought clicks before and none now.
 */
export function TermsCard({ siteId, period, options, source }: { siteId: string; period: string; options: StatsOptions; source: InsightsSource }) {
  const [data, setData] = useState<SearchReport | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'new' | 'lost'>('new');
  const key = JSON.stringify(options);
  useEffect(() => {
    let alive = true;
    if (!source.search) return;
    loadSearch(source, siteId, period, options, 'all')
      .then((r) => {
        if (!alive) return;
        setData(r);
        setError(r.error ?? '');
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [siteId, period, key]);

  if (!data?.linked) return null;
  // Nothing to compare with (no search data for the period before): nothing is new or lost.
  const before = data.previous.clicks > 0 || data.previous.impressions > 0;
  const fresh = before ? data.queries.filter((q) => q.clicks > 0 && (q.previous_position === null || q.previous_position === undefined)) : [];
  const lost = before ? (data.lost ?? []) : [];
  const both = data.engine === 'all';
  const show = 8;
  return (
    <section className="na-card na-half-card" aria-labelledby="na-terms-title">
      <div className="na-card-head">
        <h2 id="na-terms-title">New and lost search terms</h2>
        <Tabs
          label="Search terms that are new or lost"
          value={tab}
          onChange={setTab}
          options={[
            ['new', `New (${fresh.length})`],
            ['lost', `Lost (${lost.length})`],
          ]}
        />
      </div>
      {error && <p className="na-field-error">{error}</p>}
      {!before ? (
        <p className="na-muted">No search numbers for the period before yet, so there is nothing to compare with.</p>
      ) : tab === 'new' ? (
        fresh.length ? (
          <ul className="na-term-list">
            {fresh.slice(0, show).map((q) => (
              <li key={q.query + q.engine}>
                <span className="na-term">
                  {q.query}
                  {q.brand && <span className="na-tag">Brand</span>}
                  {both && <EngineTag engine={q.engine} />}
                </span>
                <span className="na-term-num">
                  <strong>{full(q.clicks)}</strong> {q.clicks === 1 ? 'click' : 'clicks'} <span className="na-muted">· position {dec(q.position)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="na-muted">No new search terms brought clicks this period.</p>
        )
      ) : lost.length ? (
        <ul className="na-term-list">
          {lost.slice(0, show).map((q) => (
            <li key={q.query + q.engine}>
              <span className="na-term">
                {q.query}
                {q.brand && <span className="na-tag">Brand</span>}
                {both && <EngineTag engine={q.engine} />}
              </span>
              <span className="na-term-num">
                <span className="na-warn-text">−{full(q.previous_clicks)}</span> {q.previous_clicks === 1 ? 'click' : 'clicks'} <span className="na-muted">· was position {dec(q.previous_position)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="na-muted">No search terms were lost: every search that brought clicks before still does.</p>
      )}
      <p className="na-muted na-small">
        {tab === 'new'
          ? 'Searches that brought clicks this period and did not appear in the period before.'
          : 'Searches that brought clicks in the period before and none now (or too few for the search engine to list). Check the page they led to still exists and still answers the search.'}
      </p>
    </section>
  );
}
