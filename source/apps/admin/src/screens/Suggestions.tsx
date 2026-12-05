import { useEffect, useState } from 'react';
import { api } from '../api';
import type { InsightsSource, StatsOptions, Suggestions } from '../types';
import { full } from '../ui/format';

/**
 * Ideas from what visitors did: goals worth tracking and the paths visits take to a conversion,
 * each with the numbers behind it and one click to add. Nothing is added by itself.
 */
export function SuggestionsCard({ siteId, period, options, source, onAdded }: { siteId: string; period: string; options: StatsOptions; source: InsightsSource; onAdded?: () => void }) {
  const [data, setData] = useState<Suggestions | null>(null);
  const [error, setError] = useState('');
  const [added, setAdded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState('');
  const key = JSON.stringify(options) + period;
  const load = () => {
    setError('');
    source
      .suggestions?.(siteId, period, options)
      .then(setData)
      .catch((e: Error) => setError(e.message));
  };
  useEffect(load, [siteId, key]);

  if (!source.suggestions) return null;
  const add = async (id: string, path: string, body: unknown) => {
    setBusy(id);
    try {
      await api(path, { method: 'POST', body });
      setAdded((a) => ({ ...a, [id]: true }));
      onAdded?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const nothing = data && data.goals.length === 0 && data.funnels.length === 0;

  return (
    <section className="na-card na-ideas" aria-labelledby="na-ideas-title">
      <div className="na-card-head">
        <h2 id="na-ideas-title">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2V16h5v-.2c.1-.8.5-1.5 1.1-2A6 6 0 0 0 12 3Z" />
          </svg>
          Ideas from your visitors
        </h2>
        {data && <span className="na-muted na-small">From {full(data.visits)} visits</span>}
      </div>
      {error && <p className="na-field-error">{error}</p>}
      {!data && !error && <p className="na-muted">Looking at what visitors did…</p>}
      {nothing && (
        <p className="na-muted">
          No new ideas for this period. They appear when enough visitors do the same thing: reach a “thank you” page, send a form, buy, or take the same pages to get there.
        </p>
      )}
      {data && data.goals.length > 0 && (
        <>
          <h3 className="na-ideas-h">Goals to track</h3>
          <ul className="na-ideas-list">
            {data.goals.map((g) => {
              const id = 'g:' + g.kind + g.match;
              return (
                <li key={id}>
                  <div className="na-grow">
                    <strong>{g.label}</strong>
                    <div className="na-muted na-small">{g.why}</div>
                  </div>
                  {added[id] ? (
                    <span className="na-status is-good">Added</span>
                  ) : (
                    <button type="button" className="na-btn na-btn-sm" disabled={busy === id} onClick={() => void add(id, `sites/${siteId}/goals`, { kind: g.kind, match: g.match, label: g.label })}>
                      Add goal
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {data && data.funnels.length > 0 && (
        <>
          <h3 className="na-ideas-h">Funnels: the paths visitors take</h3>
          <ul className="na-ideas-list">
            {data.funnels.map((f) => {
              const id = 'f:' + f.steps.map((s) => s.kind + s.match).join('>');
              return (
                <li key={id}>
                  <div className="na-grow">
                    <ol className="na-ideas-steps" aria-label="Steps">
                      {f.steps.map((s, i) => (
                        <li key={i} className={s.kind === 'event' ? 'is-event' : ''}>
                          {s.kind === 'event' ? s.match : <code>{s.match}</code>}
                        </li>
                      ))}
                    </ol>
                    <div className="na-muted na-small">{f.visits.toLocaleString()} visits took this path all the way.</div>
                  </div>
                  {added[id] ? (
                    <span className="na-status is-good">Added</span>
                  ) : (
                    <button type="button" className="na-btn na-btn-sm" disabled={busy === id} onClick={() => void add(id, `sites/${siteId}/funnels`, { name: f.name, steps: f.steps })}>
                      Add funnel
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
