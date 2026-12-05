import { lazy, Suspense, useEffect, useState } from 'react';
import type { StatsOptions } from '../types';
import { BarList, Tabs } from '../ui/BarList';
import { duration, full, money } from '../ui/format';
import { listLogo } from '../ui/logos';
import { flag } from '../ui/places';
import type { DashboardSource } from './dashboard/source';

// Paths to conversion: each purchase (or goal) traced back through the pages of the visit and the
// visits before it, to where the buyer came from; and what most of those paths have in common.

const VisitDialog = lazy(() => import('./tools/Sessions').then((m) => ({ default: m.VisitDialog })));

interface Step {
  path: string;
  at: number;
}
interface Conversion {
  session: string;
  started: number;
  at: number;
  source: string;
  channel: string;
  campaign: string;
  referrer: string;
  country: string;
  device: string;
  name: string;
  pages: Step[];
  goal: string;
  value: number;
  before: { session: string; started: number; source: string; channel: string; entry: string; views: number }[];
}
interface Group {
  name: string;
  conversions: number;
  revenue: number;
  share: number;
}
export interface ConversionPathsData {
  target: string;
  targets: { id: string; label: string }[];
  conversions: number;
  capped: boolean;
  revenue: number;
  pagesBefore: number;
  secondsToConvert: number;
  returning: number;
  channels: Group[];
  firstTouch: Group[];
  pages: Group[];
  paths: { source: string; pages: string[]; conversions: number; revenue: number }[];
  recent: Conversion[];
}

type Tab = 'recent' | 'paths' | 'channels' | 'pages';

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
};
const gap = (ms: number) => {
  const m = Math.round(ms / 60_000);
  if (m < 1) return 'under 1 min';
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} days`;
};

/** Pages in order, each repeat folded into "×2". */
function fold(pages: Step[]): { path: string; at: number; times: number }[] {
  const out: { path: string; at: number; times: number }[] = [];
  for (const p of pages) {
    const last = out[out.length - 1];
    if (last && last.path === p.path) last.times++;
    else out.push({ ...p, times: 1 });
  }
  return out;
}

function SourceChip({ name, channel }: { name: string; channel?: string }) {
  const icon = listLogo('source', name) || (channel ? listLogo('channel', channel) : '');
  return (
    <span className="na-cp-source" title={channel && channel !== name ? channel : undefined}>
      {icon && <img src={icon} alt="" width="14" height="14" />}
      {name}
    </span>
  );
}

export function ConversionPathsCard({ siteId, period, options, source, currency = '' }: { siteId: string; period: string; options: StatsOptions; source: DashboardSource; currency?: string }) {
  const [target, setTarget] = useState('');
  const [data, setData] = useState<ConversionPathsData | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('recent');
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState('');
  const key = JSON.stringify(options);
  useEffect(() => {
    let alive = true;
    source.tools
      ?.extra<ConversionPathsData>(siteId, 'conversions', period, options, target ? { target } : undefined)
      .then((r) => {
        if (!alive) return;
        setData(r.data);
        setError('');
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [siteId, period, key, target]);
  if (!source.tools) return null;

  const cash = (n: number) => money(n, currency || 'USD');
  const purchases = data?.target === 'revenue';
  const label = data?.targets.find((t) => t.id === data.target)?.label ?? 'Conversions';
  const rows = more ? 50 : 6;
  return (
    <section className="na-card na-cp" aria-labelledby="na-cp-title">
      <div className="na-card-head">
        <h2 id="na-cp-title">Paths to conversion</h2>
        {data && (
          <div className="na-field">
            <label htmlFor="na-cp-target" className="na-sr">
              What counts as a conversion
            </label>
            <select id="na-cp-target" className="na-select-sm" value={data.target} onChange={(e) => setTarget(e.target.value)}>
              {data.targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <p className="na-muted na-small">
        Each {purchases ? 'purchase' : 'conversion'}, traced back: where the visitor came from, earlier visits, and the pages they went through before {purchases ? 'buying' : 'converting'}.
      </p>
      {error && <p className="na-field-error">{error}</p>}
      {!data && !error && <p className="na-muted">Loading…</p>}
      {data && data.conversions === 0 && (
        <p className="na-muted">
          No {purchases ? 'purchases' : label.toLowerCase()} in this period.{' '}
          {purchases ? 'Sales recorded with a value (the connector sends WooCommerce and SureCart orders) show here.' : 'Set goals with the Goals button to choose what counts.'}
        </p>
      )}
      {data && data.conversions > 0 && (
        <>
          <div className="na-mini-kpis na-cp-kpis">
            <div className="na-mini-kpi">
              <span className="na-kpi-label">{purchases ? 'Purchases' : 'Conversions'}</span>
              <span className="na-kpi-value">{full(data.conversions)}</span>
            </div>
            {data.revenue > 0 && (
              <div className="na-mini-kpi">
                <span className="na-kpi-label">Revenue</span>
                <span className="na-kpi-value">{cash(data.revenue)}</span>
              </div>
            )}
            <div className="na-mini-kpi">
              <span className="na-kpi-label">Pages before</span>
              <span className="na-kpi-value">{data.pagesBefore}</span>
            </div>
            <div className="na-mini-kpi">
              <span className="na-kpi-label">Time to convert</span>
              <span className="na-kpi-value">{duration(data.secondsToConvert)}</span>
            </div>
            <div className="na-mini-kpi">
              <span className="na-kpi-label">Came back first</span>
              <span className="na-kpi-value">{data.returning}%</span>
            </div>
          </div>

          <Tabs
            label="Paths to conversion view"
            value={tab}
            onChange={(t) => {
              setTab(t);
              setMore(false);
            }}
            options={[
              ['recent', purchases ? 'Recent purchases' : 'Recent'],
              ['paths', 'Common paths'],
              ['channels', 'Where they came from'],
              ['pages', 'Pages on the way'],
            ]}
          />

          {tab === 'recent' && (
            <ol className="na-cp-list">
              {data.recent.slice(0, rows).map((c) => (
                <li key={c.session} className="na-cp-item">
                  <div className="na-cp-meta">
                    <SourceChip name={c.source} channel={c.channel} />
                    {c.campaign && <span className="na-tag">{c.campaign}</span>}
                    {c.name && <strong>{c.name}</strong>}
                    <span className="na-muted na-small">
                      {flag(c.country) && <img className="na-cp-flag" src={flag(c.country)} alt="" width="16" height="12" />}
                      {c.country} · {c.device} · {ago(c.at)}
                    </span>
                    <span className="na-cp-value">{c.value ? cash(c.value) : ''}</span>
                  </div>
                  {c.before.length > 0 && (
                    <p className="na-cp-before na-small">
                      <span className="na-muted">Visited before:</span>{' '}
                      {c.before
                        .slice()
                        .reverse()
                        .map((b) => (
                          <span key={b.session} className="na-cp-prior">
                            <SourceChip name={b.source} channel={b.channel} /> <span className="na-muted">{gap(c.started - b.started)} earlier · {b.views} {b.views === 1 ? 'page' : 'pages'}</span>
                          </span>
                        ))}
                    </p>
                  )}
                  <ol className="na-cp-rail" aria-label="Pages in this visit, in order">
                    {fold(c.pages).map((p, i) => (
                      <li key={i}>
                        <span className="is-mono">{p.path}</span>
                        {p.times > 1 && <span className="na-muted"> ×{p.times}</span>}
                        {i > 0 && <span className="na-cp-at">{gap(p.at)}</span>}
                      </li>
                    ))}
                    <li className="na-cp-goal">
                      <span>{c.goal || label}</span>
                      {c.pages.length > 0 && <span className="na-cp-at">{gap(c.at - c.started)}</span>}
                    </li>
                  </ol>
                  {c.pages.length === 0 && <p className="na-muted na-small na-cp-none">No pages were recorded in this visit before it {purchases ? 'bought' : 'converted'}: the {purchases ? 'sale' : 'event'} was probably sent by the site itself, not from a page view.</p>}
                  <button type="button" className="na-link-btn na-small" onClick={() => setOpen(c.session)}>
                    See the whole visit
                  </button>
                </li>
              ))}
            </ol>
          )}

          {tab === 'paths' && (
            <div className="na-table-wrap" tabIndex={0}>
              <table className="na-table">
                <caption className="na-sr">The most common paths to {label.toLowerCase()}</caption>
                <thead>
                  <tr>
                    <th scope="col">Came from → pages</th>
                    <th scope="col" className="na-num">
                      {purchases ? 'Purchases' : 'Conversions'}
                    </th>
                    {data.revenue > 0 && (
                      <th scope="col" className="na-num">
                        Revenue
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {data.paths.slice(0, rows * 2).map((p, i) => (
                    <tr key={i}>
                      <td>
                        <span className="na-cp-path">
                          <SourceChip name={p.source} />
                          {p.pages.map((pg, j) => (
                            <span key={j} className={pg === '…' ? 'na-muted' : 'is-mono'}>
                              <span aria-hidden="true" className="na-cp-arrow">
                                →
                              </span>{' '}
                              {pg}
                            </span>
                          ))}
                        </span>
                      </td>
                      <td className="na-num">{full(p.conversions)}</td>
                      {data.revenue > 0 && <td className="na-num">{p.revenue ? cash(p.revenue) : '—'}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="na-muted na-small">Repeated pages are counted once; long visits show their first two and last pages.</p>
            </div>
          )}

          {tab === 'channels' && (
            <div className="na-dash-grid">
              <div>
                <h3 className="na-h3">In the visit that {purchases ? 'bought' : 'converted'}</h3>
                <BarList nameLabel="Channel" valueLabel={purchases ? 'Purchases' : 'Conversions'} extraLabel="Share" rows={data.channels.map((g) => ({ name: g.name, value: g.conversions, extra: g.share + '%', icon: listLogo('channel', g.name) || undefined }))} />
              </div>
              <div>
                <h3 className="na-h3">First visit (first touch)</h3>
                <BarList nameLabel="Channel" valueLabel={purchases ? 'Purchases' : 'Conversions'} extraLabel="Share" rows={data.firstTouch.map((g) => ({ name: g.name, value: g.conversions, extra: g.share + '%', icon: listLogo('channel', g.name) || undefined }))} />
              </div>
              <p className="na-muted na-small na-span">
                First touch is where the visitor first came from, when they visited before the visit that {purchases ? 'bought' : 'converted'}. Visits are linked the same day, or across days with
                Recognise returning visitors (or identify) on.
              </p>
            </div>
          )}

          {tab === 'pages' && (
            <>
              <BarList nameLabel="Page" valueLabel={purchases ? 'Purchases' : 'Conversions'} extraLabel="Of all" mono rows={data.pages.map((g) => ({ name: g.name, value: g.conversions, extra: g.share + '%' }))} />
              <p className="na-muted na-small">Pages seen before {purchases ? 'buying' : 'converting'}, by how many converting visits passed through them.</p>
            </>
          )}

          {tab === 'recent' && data.recent.length > 6 && (
            <div>
              <button className="na-btn na-btn-sm" type="button" onClick={() => setMore(!more)}>
                {more ? 'Show fewer' : `Show more (${data.recent.length})`}
              </button>
            </div>
          )}
          {data.capped && <p className="na-muted na-small">Reading the newest 2,000 conversions in this period.</p>}
        </>
      )}
      {open && (
        <Suspense fallback={null}>
          <VisitDialog id={siteId} source={source} period={period} visit={open} onClose={() => setOpen('')} onPerson={() => setOpen('')} />
        </Suspense>
      )}
    </section>
  );
}
