// Linked websites: websites that stay their own (each its own stats, settings and client), linked
// so a visitor who goes from one to the other is followed: the visit there keeps the source it had
// here (the ad, the newsletter), and the "Linked websites" card shows who went on and what they did.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { Site, StatsOptions } from '../types';
import { full, money } from '../ui/format';
import type { DashboardSource } from './dashboard/source';

export interface LinkedSite {
  id: string;
  name: string;
  domains: string[];
  client_id: string | null;
}

/** Site settings → Linked websites. */
export function LinkedSites({ site, onSaved }: { site: Site; onSaved: (links: LinkedSite[]) => void }) {
  const [links, setLinks] = useState<LinkedSite[]>(site.links ?? []);
  const [all, setAll] = useState<Site[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [max, setMax] = useState(10);

  useEffect(() => {
    api<{ links: LinkedSite[]; max: number }>(`sites/${site.id}/links`)
      .then((r) => {
        setLinks(r.links);
        setMax(r.max);
      })
      .catch(() => undefined);
    api<{ sites: Site[] }>('sites')
      .then((r) => setAll(r.sites))
      .catch(() => setAll([]));
  }, [site.id]);

  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t || !all) return [];
    return all
      .filter((s) => s.id !== site.id && !links.some((l) => l.id === s.id))
      .filter((s) => s.name.toLowerCase().includes(t) || s.domains.some((d) => d.includes(t)))
      .slice(0, 8);
  }, [q, all, links, site.id]);

  const save = async (ids: string[], said: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await api<{ links: LinkedSite[] }>(`sites/${site.id}/links`, { method: 'PUT', body: { sites: ids } });
      setLinks(r.links);
      onSaved(r.links);
      setNotice({ kind: 'ok', text: said });
      setQ('');
    } catch (e) {
      setNotice({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const clientOf = (l: LinkedSite) => (l.client_id !== site.client_id ? (l.client_id ? 'Another client' : 'No client') : '');

  return (
    <section className="na-card na-panel na-stack" aria-labelledby="na-ss-linked">
      <div>
        <h2 id="na-ss-linked">Linked websites</h2>
        <p className="na-muted">
          Link this website with your other websites, such as your app, shop or help docs on their own domain or subdomain. Each keeps its own stats and settings. A visitor who goes from one to another is followed: the visit there keeps where they first
          came from (the ad, the search, the newsletter), and the dashboard’s <strong>Linked websites</strong> card shows how many went on, and the sign-ups and sales they made there.
        </p>
      </div>

      {links.length > 0 ? (
        <ul className="na-linked-list" id="na-linked-list">
          {links.map((l) => (
            <li key={l.id} data-site={l.id}>
              <div>
                <strong>{l.name}</strong>
                <div className="na-muted na-small is-mono">{l.domains.join(', ')}</div>
              </div>
              <div className="na-linked-actions">
                {clientOf(l) && <span className="na-badge">{clientOf(l)}</span>}
                <button
                  type="button"
                  className="na-btn na-btn-sm"
                  disabled={busy}
                  onClick={() => save(links.filter((x) => x.id !== l.id).map((x) => x.id), `${l.name} is no longer linked.`)}
                  aria-label={`Unlink ${l.name}`}
                >
                  Unlink
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="na-muted" id="na-linked-none">
          Not linked to any other website yet.
        </p>
      )}

      {links.length + 1 < max && (
        <div className="na-field">
          <label htmlFor="na-linked-q">Link another website</label>
          <input id="na-linked-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your websites by name or domain" autoComplete="off" spellCheck={false} aria-describedby="na-linked-hint" />
          <div id="na-linked-hint" className="na-field-hint">
            Websites already linked with others join this group. Up to {max} websites can be linked together.
          </div>
          {q.trim() && (
            <ul className="na-pick-list" id="na-linked-results" aria-label="Websites found">
              {all === null && <li className="na-muted na-small">Loading…</li>}
              {all !== null && !found.length && <li className="na-muted na-small">No website matches.</li>}
              {found.map((s) => (
                <li key={s.id}>
                  <span className="na-grow">
                    <strong>{s.name}</strong>
                    <span className="na-muted na-small"> {s.domains.join(', ')}</span>
                  </span>
                  <button type="button" className="na-btn na-btn-sm" disabled={busy} onClick={() => save([...links.map((l) => l.id), s.id], `${s.name} is linked.`)} aria-label={`Link ${s.name}`}>
                    Link
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {notice && (
        <div className={'na-notice ' + (notice.kind === 'ok' ? 'is-ok' : 'is-error')} role={notice.kind === 'ok' ? 'status' : 'alert'}>
          {notice.text}
        </div>
      )}
      <p className="na-muted na-small">Visitors are matched across linked websites without cookies, the same way as on one website, for the same day.</p>
    </section>
  );
}

interface CrossSite {
  id: string;
  name: string;
  host: string;
  wentOn: number;
  cameFrom: number;
  share: number;
  sources: { name: string; visitors: number }[];
  events: { name: string; visitors: number }[];
  revenue: { currency: string; amount: number }[];
}

/** The dashboard card: for each linked website, who went on to it, from where, and what they did. */
export function LinkedCard({ siteId, period, options, source }: { siteId: string; period: string; options: StatsOptions; source: DashboardSource }) {
  const [data, setData] = useState<{ visitors: number; sites: CrossSite[] } | null>(null);
  const key = JSON.stringify(options);
  useEffect(() => {
    let alive = true;
    source.tools
      ?.extra<{ visitors: number; sites: CrossSite[] }>(siteId, 'cross', period, options)
      .then((r) => alive && setData(r.data))
      .catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, [siteId, period, key]);
  if (!data || !data.sites.length) return null;

  return (
    <section className="na-card" aria-labelledby="na-cross-title" id="na-cross">
      <div className="na-card-head">
        <h2 id="na-cross-title">Linked websites</h2>
        <span className="na-muted na-small">Visitors who went on from this website, and what they did there</span>
      </div>
      <div className="na-cross-grid">
        {data.sites.map((s) => (
          <article key={s.id} className="na-cross-site" data-site={s.id}>
            <div className="na-cross-top">
              <div>
                <strong>{s.name}</strong>
                <div className="na-muted na-small is-mono">{s.host}</div>
              </div>
              <div className="na-cross-nums">
                <div>
                  <span className="na-kpi-label">Went on</span>
                  <strong className="na-cross-went">{full(s.wentOn)}</strong>
                  <span className="na-muted na-small"> {s.share}%</span>
                </div>
                <div>
                  <span className="na-kpi-label">Came from it</span>
                  <strong className="na-cross-came">{full(s.cameFrom)}</strong>
                </div>
                {s.revenue.length > 0 && (
                  <div>
                    <span className="na-kpi-label">Sales there</span>
                    <strong>{s.revenue.map((r) => money(r.amount, r.currency || 'USD')).join(' · ')}</strong>
                  </div>
                )}
              </div>
            </div>
            <div className="na-cross-cols">
              <div>
                <h3 className="na-kpi-label">Where they first came from</h3>
                {s.sources.length ? (
                  <ul className="na-cross-rows">
                    {s.sources.slice(0, 5).map((r) => (
                      <li key={r.name}>
                        <span>{r.name}</span> <span className="na-muted">{full(r.visitors)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="na-muted na-small">None in this period.</p>
                )}
              </div>
              <div>
                <h3 className="na-kpi-label">What they did there</h3>
                {s.events.length ? (
                  <ul className="na-cross-rows">
                    {s.events.slice(0, 5).map((r) => (
                      <li key={r.name}>
                        <span>{r.name}</span> <span className="na-muted">{full(r.visitors)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="na-muted na-small">No goals or events yet.</p>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
