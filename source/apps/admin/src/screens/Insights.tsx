import { useEffect, useState, type ReactNode } from 'react';

// The site dashboard's cards from other places than its own stats: funnels, journeys and (without
// Google or Bing linked) Google search terms.
import type { CrossInfo, Funnel, FunnelResult, InsightsSource, JourneyResult, KeywordsResult, StatsOptions } from '../types';
import { FlowNote, FlowTabs, HostedPage, type Flow } from './dashboard/FlowTabs';
import { full, money } from '../ui/format';

/** "+12%" against the period compared with; '' without one. */
const change = (now: number, before: number | undefined) => {
  if (before === undefined) return '';
  if (!before) return now ? 'new' : '';
  const d = Math.round(((now - before) / before) * 100);
  return (d > 0 ? '+' : d < 0 ? '−' : '±') + Math.abs(d) + '%';
};

export function KeywordsCard({ siteId, period, options, source }: { siteId: string; period: string; options: StatsOptions; source: InsightsSource }) {
  const [data, setData] = useState<KeywordsResult | null>(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(options);
  useEffect(() => {
    let alive = true; // A slower, older answer never replaces a newer one.
    source.keywords?.(siteId, period, options)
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

  if (!data?.linked && !error) return null;
  const max = Math.max(1, ...(data?.rows ?? []).map((r) => r.clicks));
  return (
    <section className="na-card" aria-labelledby="na-kw-title">
      <div className="na-card-head">
        <h2 id="na-kw-title">Search terms</h2>
        {data?.totals && (
          <span className="na-muted na-small">
            {full(data.totals.clicks)} clicks · {full(data.totals.impressions)} impressions
          </span>
        )}
      </div>
      {error && <p className="na-field-error">{error}</p>}
      {data && data.rows.length === 0 && !error && <p className="na-muted">No search terms for this period yet.</p>}
      {data && data.rows.length > 0 && (
        <div className="na-bars">
          <div className="na-bars-head">
            <span>Google search</span>
            <span className="na-bars-vals">
              <span>Position</span>
              <span>Clicks</span>
            </span>
          </div>
          <ul>
            {data.rows.slice(0, 10).map((r) => (
              <li key={r.query} title={`${r.impressions} impressions, ${r.ctr}% click rate`}>
                <span className="na-bar" style={{ width: `${Math.max(2, (r.clicks / max) * 100)}%` }} aria-hidden="true" />
                <span className="na-bar-name">{r.query}</span>
                <span className="na-bars-vals">
                  <span className="na-muted">{r.position}</span>
                  <span>{full(r.clicks)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data?.note && <p className="na-muted na-small">{data.note}</p>}
    </section>
  );
}

/** A funnel with a step on another website: only on the Linked websites tab. */
const elsewhere = (f: Funnel, siteId: string) => f.steps.some((st) => !!st.site && st.site !== siteId);

export function FunnelCard({ siteId, period, options, source, manage, linked = false }: { siteId: string; period: string; options: StatsOptions; source: InsightsSource; manage?: ReactNode; linked?: boolean }) {
  const [all, setAll] = useState<Funnel[] | null>(null);
  const [flow, setFlow] = useState<Flow>('site');
  const across = linked && flow === 'linked' && !!source.cross;
  const funnels = all && (across ? all : all.filter((f) => !elsewhere(f, siteId)));
  const [chosen, setChosen] = useState('');
  const [result, setResult] = useState<(FunnelResult & Partial<CrossInfo>) | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    source
      .funnels(siteId)
      .then((f) => setAll(f))
      .catch((e: Error) => setError(e.message));
  }, [siteId, source]);

  // The funnel picked stays when it is on this tab too; else the first one.
  useEffect(() => {
    if (funnels) setChosen((c) => (funnels.some((x) => x.id === c) ? c : (funnels[0]?.id ?? '')));
  }, [all, across]);

  const key = JSON.stringify(options);
  useEffect(() => {
    if (!chosen) return setResult(null);
    let alive = true;
    (across && source.cross ? source.cross.funnel(siteId, chosen, period, options) : source.funnel(siteId, chosen, period, options))
      .then((r) => {
        if (!alive) return;
        setResult(r);
        setError('');
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [siteId, chosen, period, key, across]);

  return (
    <section className="na-card" aria-labelledby="na-funnel-title">
      <div className="na-card-head">
        <h2 id="na-funnel-title">Funnels</h2>
        <div className="na-actions">
          {linked && source.cross && <FlowTabs id="na-funnel" value={flow} onChange={setFlow} />}
          {funnels && funnels.length > 0 && (
            <div className="na-field">
              <label htmlFor="na-funnel-pick" className="na-sr">
                Funnel
              </label>
              <select id="na-funnel-pick" className="na-select-sm" value={chosen} onChange={(e) => setChosen(e.target.value)}>
                {funnels.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {manage}
        </div>
      </div>
      {error && <p className="na-field-error">{error}</p>}
      {across && <FlowNote info={result?.sites ? (result as CrossInfo) : null} />}
      {funnels && funnels.length === 0 && <p className="na-muted">No funnels yet. A funnel shows how many visitors go through steps in order, such as Home → Menu → Purchase, and where they drop off.</p>}
      {result && chosen && (
        <>
          <p className="na-muted na-small">
            {result.conversion}% of all {across ? 'people' : 'visitors'} finished the funnel ({full(result.steps[result.steps.length - 1].visitors)} of {full(result.visitors)})
            {result.compare ? `, against ${result.compare.conversion}% ${result.compare.mode === 'year' ? 'a year earlier' : 'in the period before'}` : ''}.
            {result.strict ? ' Strict order: each step right after the one before.' : ''}
            {result.revenue ? ` Visits that finished spent ${money(result.revenue, result.currency || 'USD')}.` : ''}
          </p>
          <ol className="na-funnel">
            {result.steps.map((st, i) => (
              <li key={i}>
                <div className="na-funnel-head">
                  <span>
                    <span className="na-funnel-n" aria-hidden="true">
                      {i + 1}
                    </span>
                    {st.label}
                    {across && st.host && <span className="na-badge" title={st.siteName}>{st.host}</span>}
                    {st.optional && <span className="na-badge">Optional</span>}
                  </span>
                  <span className="na-funnel-nums">
                    {st.previous !== undefined && (
                      <span className={'na-small ' + (st.visitors >= (st.previous ?? 0) ? 'na-good-text' : 'na-bad-text')} title={`${full(st.previous ?? 0)} ${result.compare?.mode === 'year' ? 'a year earlier' : 'in the period before'}`}>
                        {change(st.visitors, st.previous)}
                      </span>
                    )}
                    <strong>{full(st.visitors)}</strong>
                  </span>
                </div>
                <div className="na-funnel-bar" aria-hidden="true">
                  <div style={{ width: Math.max(1, st.ofStart) + '%' }} />
                </div>
                <div className="na-muted na-small">
                  {i === 0 ? 'Started' : `${st.ofStart}% of starters`}
                  {i > 0 && st.dropoff > 0 ? ` · ${full(st.dropoff)} dropped off` : ''}
                  {st.revenue ? ` · ${money(st.revenue, result.currency || 'USD')} revenue` : ''}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

export function JourneyCard({ siteId, period, options, source, linked = false }: { siteId: string; period: string; options: StatsOptions; source: InsightsSource; linked?: boolean }) {
  const [flow, setFlow] = useState<Flow>('site');
  const across = linked && flow === 'linked' && !!source.cross;
  const [path, setPath] = useState<string[]>([]);
  const [result, setResult] = useState<(JourneyResult & Partial<CrossInfo>) | null>(null);
  const [error, setError] = useState('');

  const key = JSON.stringify(options);
  useEffect(() => {
    let alive = true;
    (across && source.cross ? source.cross.journey(siteId, path, period, options) : source.journey(siteId, path, period, options))
      .then((r) => {
        if (!alive) return;
        setResult(r);
        setError('');
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [siteId, path.join('\u0000'), period, key, across]);

  return (
    <section className="na-card" aria-labelledby="na-journey-title">
      <div className="na-card-head">
        <h2 id="na-journey-title">Journeys</h2>
        <div className="na-actions">
          {linked && source.cross && (
            <FlowTabs
              id="na-journey"
              value={flow}
              onChange={(f) => {
                setFlow(f);
                setPath([]);
                setResult(null);
              }}
            />
          )}
          {path.length > 0 && (
            <button type="button" className="na-link-btn" onClick={() => setPath([])}>
              Start over
            </button>
          )}
        </div>
      </div>
      {across && <FlowNote info={result?.sites ? (result as CrossInfo) : null} />}
      <nav className="na-journey-path" aria-label="Journey so far">
        <button type="button" className="na-link-btn" onClick={() => setPath([])} aria-current={path.length === 0 ? 'step' : undefined}>
          Visit starts
        </button>
        {path.map((p, i) => (
          <span key={i}>
            <span aria-hidden="true"> → </span>
            <button type="button" className="na-link-btn is-mono" onClick={() => setPath(path.slice(0, i + 1))} aria-current={i === path.length - 1 ? 'step' : undefined}>
              <HostedPage v={p} />
            </button>
          </span>
        ))}
      </nav>
      <p className="na-muted na-small">
        {path.length === 0
          ? across
            ? 'Where each person’s day began, on this website or a linked one. Pick a page to see where they went next.'
            : 'Where visits began. Pick a page to see where people went next.'
          : `After ${path[path.length - 1]}, ${across ? 'people' : 'visitors'} went to:`}
      </p>
      {error && <p className="na-field-error">{error}</p>}
      {result && result.rows.length === 0 && <p className="na-muted">No visits took this path in this period.</p>}
      {result && result.rows.length > 0 && (
        <div className="na-bars">
        <ul>
          {result.rows.map((r) => {
            const end = r.name === '(left the site)' || r.name === '(left)';
            return (
              <li key={r.name}>
                <span className="na-bar" style={{ width: `${Math.max(2, r.share)}%` }} aria-hidden="true" />
                {end || path.length >= 6 ? (
                  <span className={'na-bar-name' + (end ? ' na-muted' : ' is-mono')}>{r.name === '(left)' ? '(left every linked website)' : <HostedPage v={r.name} />}</span>
                ) : (
                  <button type="button" className="na-bar-name na-bar-pick is-mono" onClick={() => setPath([...path, r.name])} title={`See where visitors went after ${r.name}`}>
                    <HostedPage v={r.name} />
                  </button>
                )}
                <span className="na-bars-vals">
                  <span className="na-muted">{r.share}%</span>
                  <span>{full(r.visits)}</span>
                </span>
              </li>
            );
          })}
        </ul>
        </div>
      )}
    </section>
  );
}
