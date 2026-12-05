import { useEffect, useMemo, useRef, useState } from 'react';
import type { CrossInfo, ExploreResult, ExploreStep, InsightsSource, StatsOptions } from '../../types';
import { FlowNote, FlowTabs, HostedPage, type Flow } from './FlowTabs';
import { full } from '../../ui/format';

// Explore: step-by-step journeys. The first column lists everything visits did (pages, groups of
// pages and events); pick one and the next column shows what visits did right after it, and so on,
// up to six steps. A group (folder icon) is a folder of pages (/blog/*) or the same page under
// different addresses (/*/settings). The completion rate is the share of all visits that took every
// step picked, in that order.

const MAX = 6;
const key = (s: ExploreStep) => s.t + ':' + s.v;
const label = (s: ExploreStep) => s.v;

function Icon({ t }: { t: ExploreStep['t'] }) {
  if (t === 'page') return null;
  return t === 'group' ? (
    <svg className="na-ex-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  ) : (
    <svg className="na-ex-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 3l7 17 2.5-7.5L21 10z" />
    </svg>
  );
}

const what = (t: ExploreStep['t']) => (t === 'group' ? 'Group of pages' : t === 'event' ? 'Event' : 'Page');

export function ExploreCard({ siteId, period, options, source, linked = false }: { siteId: string; period: string; options: StatsOptions; source: InsightsSource; linked?: boolean }) {
  const [flow, setFlow] = useState<Flow>('site');
  const across = linked && flow === 'linked' && !!source.cross;
  const [steps, setSteps] = useState<ExploreStep[]>([]);
  const [data, setData] = useState<(ExploreResult & Partial<CrossInfo>) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const optKey = JSON.stringify(options);

  useEffect(() => {
    if (!source.explore) return;
    let alive = true;
    setBusy(true);
    (across && source.cross ? source.cross.explore(siteId, steps, period, options) : source.explore(siteId, steps, period, options))
      .then((r) => {
        if (!alive) return;
        setData(r);
        setError('');
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [siteId, period, optKey, JSON.stringify(steps), across]);

  // A new column: scroll it into view.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' });
  }, [data?.columns.length]);

  // A new last column starts without a search.
  useEffect(() => setQuery(''), [steps.length]);

  const pick = (col: number, step: ExploreStep) => {
    const next = [...steps.slice(0, col), step];
    // Picking the step already picked there takes it (and those after) back.
    setSteps(steps[col] && key(steps[col]) === key(step) ? steps.slice(0, col) : next.slice(0, MAX));
  };

  const columns = data?.columns ?? [];
  const last = columns.length - 1;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return columns.map((c, i) => (i === last && q ? c.rows.filter((r) => r.step.v.toLowerCase().includes(q)) : c.rows));
  }, [data, query]);

  if (!source.explore) return null;
  const total = data?.visits ?? 0;

  return (
    <section className="na-card na-explore" aria-labelledby="na-explore-title" aria-busy={busy}>
      <div className="na-card-head">
        <div>
          <h2 id="na-explore-title">Explore</h2>
          <p className="na-muted na-small">
            {steps.length === 0 ? 'Everything visits did. Pick a step to see what visitors did right after it.' : `${steps.length + 1}-step journey: pick a step in the last column to go one step further, or an earlier one to change the path.`}
          </p>
        </div>
        <div className="na-actions">
          {linked && source.cross && (
            <FlowTabs
              id="na-explore"
              value={flow}
              onChange={(f) => {
                setFlow(f);
                setSteps([]);
                setData(null);
              }}
            />
          )}
          {steps.length > 0 && data && (
            <span className="na-ex-rate" title="Visits that took every step picked, in this order, out of all visits">
              Completed <strong>{data.rate}%</strong> <span className="na-muted">({full(data.completed)})</span>
            </span>
          )}
          {steps.length > 0 && (
            <button type="button" className="na-btn na-btn-sm" onClick={() => setSteps([])}>
              Start over
            </button>
          )}
        </div>
      </div>

      {across && <FlowNote info={data?.sites ? (data as CrossInfo) : null} />}

      {steps.length > 0 && (
        <nav className="na-ex-path" aria-label="Journey picked">
          {steps.map((s, i) => (
            <span key={i}>
              {i > 0 && <span aria-hidden="true"> → </span>}
              <button type="button" className="na-link-btn is-mono" onClick={() => setSteps(steps.slice(0, i + 1))} title="Go back to this step">
                {s.t === 'event' ? '“' + s.v + '”' : <HostedPage v={s.v} />}
              </button>
            </span>
          ))}
        </nav>
      )}

      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      {!data && !error && <p className="na-muted">Loading…</p>}
      {data && total === 0 && <p className="na-muted">{across ? 'No visits to follow in this period.' : 'No visits in this period.'}</p>}
      {data && total > 0 && (
        <div className="na-ex-cols" ref={scroller} tabIndex={0} aria-label="Journey columns">
          {columns.map((c, i) => {
            const picked = steps[i];
            const rows = shown[i] ?? [];
            const stoppedShare = c.visits ? Math.round((c.stopped / c.visits) * 1000) / 10 : 0;
            const listed: { stop?: true; step?: ExploreStep; visits: number; share: number; pages?: number }[] = [...rows];
            if (i > 0 && c.stopped > 0 && !(i === last && query)) {
              const at = listed.findIndex((r) => r.visits < c.stopped);
              listed.splice(at < 0 ? listed.length : at, 0, { stop: true, visits: c.stopped, share: stoppedShare });
            }
            return (
              <div className={'na-ex-col' + (i === last ? ' is-last' : '')} key={i} role="group" aria-label={i === 0 ? 'All visits' : `${i} ${i === 1 ? 'step' : 'steps'} after`}>
                <div className="na-ex-col-head">
                  <span className="na-ex-col-title">{i === 0 ? 'All visits' : `${i} ${i === 1 ? 'step' : 'steps'} after`}</span>
                  <span className="na-ex-col-share" title={`${full(c.visits)} visits`}>
                    {total ? Math.round((c.visits / total) * 1000) / 10 : 0}%
                  </span>
                </div>
                {i === last && (
                  <label className="na-ex-search">
                    <span className="na-sr">Search this column</span>
                    <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" />
                  </label>
                )}
                <ul className="na-ex-list">
                  {listed.length === 0 && <li className="na-muted na-small na-ex-empty">{query ? 'Nothing matches.' : 'Nothing after this step.'}</li>}
                  {listed.map((r) =>
                    r.stop ? (
                      <li key="stop">
                        <div className="na-ex-row is-stop" title="Visits that did nothing more after the steps before">
                          <span className="na-ex-bar" style={{ width: `${Math.max(1, r.share)}%` }} aria-hidden="true" />
                          <span className="na-ex-name">No further action</span>
                          <span className="na-ex-n">{full(r.visits)}</span>
                        </div>
                      </li>
                    ) : (
                      <li key={key(r.step!)}>
                        <button
                          type="button"
                          className={'na-ex-row' + (picked && key(picked) === key(r.step!) ? ' is-picked' : '')}
                          aria-pressed={!!picked && key(picked) === key(r.step!)}
                          disabled={i >= MAX}
                          onClick={() => pick(i, r.step!)}
                          title={`${what(r.step!.t)}: ${label(r.step!)}${r.pages ? ` (${r.pages >= 6 ? '6 or more' : r.pages} pages)` : ''} · ${r.share}% of these visits`}
                        >
                          <span className="na-ex-bar" style={{ width: `${Math.max(1, r.share)}%` }} aria-hidden="true" />
                          <Icon t={r.step!.t} />
                          <span className="na-ex-name">
                            <span className="na-sr">{what(r.step!.t)}: </span>
                            {r.step!.t === 'event' ? label(r.step!) : <HostedPage v={label(r.step!)} />}
                          </span>
                          <span className="na-ex-n">{full(r.visits)}</span>
                        </button>
                      </li>
                    ),
                  )}
                </ul>
              </div>
            );
          })}
        </div>
      )}
      {data?.sampled && <p className="na-muted na-small">A very busy period: the first million steps were read. Shares are right; counts are a sample.</p>}
      <p className="na-muted na-small na-ex-legend">
        <span>
          <Icon t="group" /> Group of pages: a folder (/blog/*) or the same page under different addresses (/*/settings)
        </span>
        <span>
          <Icon t="event" /> Event
        </span>
      </p>
    </section>
  );
}
