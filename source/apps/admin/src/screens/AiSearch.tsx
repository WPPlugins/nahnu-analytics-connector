import { useEffect, useState } from 'react';
import type { Overview, StatsOptions } from '../types';
import { BarList, Tabs } from '../ui/BarList';
import { change, duration, full, money } from '../ui/format';
import { listLogo } from '../ui/logos';
import type { DashboardSource } from './dashboard/source';
import { Delta } from './Sites';

const AI = 'AI assistants';

/**
 * AI search (half size): visits that came from AI assistants (ChatGPT, Perplexity, Gemini,
 * Copilot, Claude…), against the period before; their share of all visits; which assistants sent
 * them; and the pages they landed on. It reads the site's own stats with the AI channel as filter,
 * so it works the same in wp-admin, the client portal and share links.
 */
export function AiSearchCard({
  siteId,
  period,
  options,
  source,
  allVisits,
  onFilter,
}: {
  siteId: string;
  period: string;
  options: StatsOptions;
  source: DashboardSource;
  /** All visits in the period (the dashboard's own number), for the share. */
  allVisits: number;
  /** Filters the whole dashboard to visits from AI assistants. */
  onFilter?: () => void;
}) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'source' | 'entry'>('source');
  const key = JSON.stringify(options);
  useEffect(() => {
    let alive = true;
    source
      // Only what the card shows: the totals, the period before, assistants, landing pages and goals.
      .stats(siteId, period, { ...options, filters: { ...(options.filters ?? {}), channel: AI }, only: ['aggregate', 'previous', 'breakdowns.source', 'breakdowns.entry', 'goals'] })
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError('');
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [siteId, period, key]);

  const a = data?.aggregate;
  const p = data?.previous;
  const share = a && allVisits ? (a.visits / allVisits) * 100 : 0;
  const filtered = options.filters?.channel === AI;
  const tiles = a
    ? [
        { label: 'Visitors', value: full(a.visitors), delta: p ? change(a.visitors, p.visitors) : null },
        { label: 'Share of visits', value: share ? (share < 1 ? share.toFixed(1) : Math.round(share)) + '%' : '0%', delta: null },
        a.revenue > 0
          ? { label: 'Revenue', value: money(a.revenue, data?.currency || 'USD'), delta: p ? change(a.revenue, p.revenue) : null }
          : { label: 'Visit time', value: duration(a.visitDuration), delta: p ? change(a.visitDuration, p.visitDuration) : null },
      ]
    : [];
  return (
    <section className="na-card na-half-card" aria-labelledby="na-ai-title">
      <div className="na-card-head">
        <h2 id="na-ai-title">AI search</h2>
        {a && a.visits > 0 && (
          <Tabs
            label="AI search view"
            value={tab}
            onChange={setTab}
            options={[
              ['source', 'Assistants'],
              ['entry', 'Pages'],
            ]}
          />
        )}
      </div>
      <p className="na-muted na-small">Visits from ChatGPT, Perplexity, Gemini, Copilot, Claude and other AI assistants that link to the site.</p>
      {error && <p className="na-field-error">{error}</p>}
      {!data && !error && <p className="na-muted">Loading…</p>}
      {a && (
        <div className="na-mini-kpis">
          {tiles.map((t) => (
            <div key={t.label} className="na-mini-kpi">
              <span className="na-kpi-label">{t.label}</span>
              <span className="na-kpi-value">
                {t.value} <Delta value={t.delta} />
              </span>
            </div>
          ))}
        </div>
      )}
      {a && a.visits === 0 && (
        <p className="na-muted">
          No visits from AI assistants in this period. When an assistant cites the site with a link and someone follows it, the visit shows here. Clear headings, plain answers to common questions and an
          up-to-date sitemap make a site easier for them to cite.
        </p>
      )}
      {data && a && a.visits > 0 && (
        <>
          {tab === 'source' ? (
            <BarList
              nameLabel="AI assistant"
              valueLabel="Visitors"
              rows={(data.breakdowns.source ?? []).slice(0, 6).map((r) => ({ name: r.name, value: r.visitors, icon: listLogo('source', r.name) || undefined }))}
            />
          ) : (
            <BarList nameLabel="Landing page" valueLabel="Visitors" mono rows={(data.breakdowns.entry ?? []).slice(0, 6).map((r) => ({ name: r.name, value: r.visitors }))} />
          )}
          {(data.goals?.length ?? 0) > 0 && (
            <p className="na-small">
              {data.goals!.filter((g) => g.visitors > 0).length === 0
                ? 'No goals reached by visitors from AI assistants yet.'
                : data
                    .goals!.filter((g) => g.visitors > 0)
                    .slice(0, 2)
                    .map((g) => `${g.label}: ${g.rate}% of them`)
                    .join(' · ')}
            </p>
          )}
          {onFilter && !filtered && (
            <div>
              <button type="button" className="na-btn na-btn-sm" onClick={onFilter}>
                Show only AI visits on the dashboard
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
