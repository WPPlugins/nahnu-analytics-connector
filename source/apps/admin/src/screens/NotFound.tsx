import { useEffect, useState } from 'react';
import type { StatsOptions } from '../types';
import { full } from '../ui/format';
import type { DashboardSource } from './dashboard/source';

// Pages not found (half size): the missing addresses visitors asked for, how often, and the pages
// that link to them, to fix the link or redirect the address. Hidden when there are none.

interface Row {
  path: string;
  hits: number;
  visitors: number;
  last: number;
  urls: { url: string; hits: number }[];
  from: { name: string; hits: number }[];
}

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 60) return m < 1 ? 'just now' : `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
};

export function NotFoundCard({ siteId, period, options, source, domain }: { siteId: string; period: string; options: StatsOptions; source: DashboardSource; domain?: string }) {
  const [data, setData] = useState<{ total: number; rows: Row[] } | null>(null);
  const [more, setMore] = useState(false);
  const key = JSON.stringify(options);
  useEffect(() => {
    let alive = true;
    source.tools
      ?.extra<{ total: number; rows: Row[] }>(siteId, 'notfound', period, options)
      .then((r) => alive && setData(r.data))
      // An older Worker without this report, or a long range: nothing to show.
      .catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, [siteId, period, key]);
  if (!data || !data.rows.length) return null;

  const site = domain ? 'https://' + domain : '';
  const linkOf = (name: string) => (name.startsWith('/') ? site + name : name ? 'https://' + name : '');
  const rows = more ? data.rows : data.rows.slice(0, 6);
  return (
    <section className="na-card na-half-card" aria-labelledby="na-nf-title">
      <div className="na-card-head">
        <h2 id="na-nf-title">Pages not found</h2>
        <span className="na-muted na-small">
          {full(data.total)} {data.total === 1 ? 'view' : 'views'} of {full(data.rows.length)} missing {data.rows.length === 1 ? 'address' : 'addresses'}
        </span>
      </div>
      <p className="na-muted na-small">Fix the link on the page it came from, or redirect the old address to the page that replaced it.</p>
      <ul className="na-nf-list">
        {rows.map((r) => (
          <li key={r.path}>
            <div className="na-nf-head">
              {site ? (
                <a className="is-mono na-nf-path" href={site + (r.urls[0]?.url || r.path)} target="_blank" rel="noreferrer" title="Open it on the site">
                  {r.path}
                </a>
              ) : (
                <span className="is-mono na-nf-path">{r.path}</span>
              )}
              <span className="na-nf-num">
                <strong>{full(r.hits)}</strong> <span className="na-muted">· {ago(r.last)}</span>
              </span>
            </div>
            {r.urls.some((u) => u.url !== r.path) && (
              <div className="na-small na-muted">
                Asked for as{' '}
                {r.urls
                  .filter((u) => u.url !== r.path)
                  .slice(0, 2)
                  .map((u) => (
                    <code key={u.url}>{u.url}</code>
                  ))}
              </div>
            )}
            <div className="na-small na-nf-from">
              <span className="na-muted">Linked from:</span>{' '}
              {r.from.map((f, i) => (
                <span key={f.name || '-' + i}>
                  {f.name ? (
                    <a className="is-mono" href={linkOf(f.name)} target="_blank" rel="noreferrer">
                      {f.name}
                      {f.name === '/' && <span className="na-muted"> (home page)</span>}
                    </a>
                  ) : (
                    <span className="na-muted">typed in or a bookmark</span>
                  )}
                  {r.from.length > 1 && <span className="na-muted"> ({full(f.hits)})</span>}
                  {i < r.from.length - 1 && ', '}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {data.rows.length > 6 && (
        <div>
          <button className="na-btn na-btn-sm" type="button" onClick={() => setMore(!more)}>
            {more ? 'Show fewer' : `Show all (${data.rows.length})`}
          </button>
        </div>
      )}
    </section>
  );
}
