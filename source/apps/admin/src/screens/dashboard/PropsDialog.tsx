import { useEffect, useRef, useState } from 'react';
import { num } from '../../ui/format';
import type { DashboardSource } from './source';
import type { StatsOptions } from '../../types';

// The Properties card's "Where they come from": every custom property with the page views and events
// that send it, how many different values it has and a few examples, the property the card shows
// first, and (in wp-admin, with an AI chosen) the AI's review of what each one is and whether to keep it.

export interface PropOrigin {
  name: string;
  visitors: number;
  total: number;
  values: number;
  samples: { value: string; total: number }[];
  from: { kind: string; event: string; total: number; pages: number }[];
  first: string;
  last: string;
}

export interface PropReview {
  at: string;
  from: string;
  to: string;
  headline: string;
  properties: { name: string; origin: string; meaning: string; verdict: 'keep' | 'review' | 'noise'; note: string }[];
  actions: string[];
  writer: string;
}

export interface PropsAi {
  ready: boolean;
  writer: string;
  review: PropReview | null;
  next: string;
  error?: string;
}

/** Properties the platform's own integrations send (the rest come from the website). */
const KNOWN: Record<string, string> = {
  form: 'Form plugins (connector)',
  grid: 'Grid and facet plugins (connector)',
  filters: 'Grid and facet plugins (connector)',
  store: 'Store plugins (connector)',
  items: 'Store plugins (connector)',
  title: 'Video and audio tracking (connector), with Video and Audio events',
  source: 'Video and audio tracking (connector), with Video and Audio events',
  page: 'Video and audio tracking (connector), with Video and Audio events',
  variant: 'Feature flags and A/B tests',
};

const KINDS: Record<string, string> = { pageview: 'Page views', custom: 'Event', outbound: 'Outbound link', download: 'Download', form: 'Form sent' };
const VERDICT: Record<string, string> = { keep: 'Keep', review: 'Check', noise: 'Noise' };
const date = (iso: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');

/** "Page views on 12 pages · Event Video play × 40" */
export const originText = (p: PropOrigin) =>
  p.from.map((f) => (f.kind === 'pageview' ? `Page views on ${num(f.pages)} ${f.pages === 1 ? 'page' : 'pages'}` : `${KINDS[f.kind] ?? f.kind} “${f.event}” × ${num(f.total)}`)).join(' · ');

export function PropsDialog({
  siteId,
  period,
  options,
  source,
  current,
  shownFirst,
  onPick,
  onShowFirst,
  onClose,
}: {
  siteId: string;
  period: string;
  options: StatsOptions;
  source: DashboardSource;
  current: string;
  shownFirst: string;
  onPick: (name: string) => void;
  onShowFirst?: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<PropOrigin[] | null>(null);
  const [error, setError] = useState('');
  const [ai, setAi] = useState<PropsAi | null>(null);
  const [asking, setAsking] = useState(false);
  const [aiError, setAiError] = useState('');
  const [saving, setSaving] = useState('');

  useEffect(() => {
    ref.current?.showModal();
    let alive = true;
    source
      .report(siteId, 'propsinfo', period, options)
      .then((r) => alive && setRows(r.rows as unknown as PropOrigin[]))
      .catch((e: Error) => alive && setError(e.message));
    source.propsAi
      ?.get(siteId)
      .then((v) => alive && setAi(v))
      .catch(() => alive && setAi(null));
    return () => {
      alive = false;
    };
  }, [siteId, period, JSON.stringify(options)]);

  const ask = async () => {
    if (!source.propsAi) return;
    setAsking(true);
    setAiError('');
    try {
      const v = await source.propsAi.ask(siteId);
      setAi(v);
      if (v.error) setAiError(v.error);
    } catch (e) {
      setAiError((e as Error).message);
    } finally {
      setAsking(false);
    }
  };

  const reviewOf = (name: string) => ai?.review?.properties.find((p) => p.name === name);

  return (
    <dialog ref={ref} className="na-dialog na-dialog-wide na-props-dialog" aria-labelledby="na-props-title" onClose={onClose} onCancel={onClose}>
      <div className="na-dialog-head">
        <h2 id="na-props-title">Properties: where they come from</h2>
        <button type="button" className="na-btn na-btn-square" aria-label="Close" onClick={() => ref.current?.close()}>
          ×
        </button>
      </div>
      <p className="na-muted">
        Properties are details sent with page views and events: by the website’s own code, its theme, a plugin, or the connector’s integrations. Each row says what sends it, in the period shown on the dashboard.
        {onShowFirst ? ' Star one to show it first in the Properties list, for everyone who sees this dashboard.' : ''}
      </p>

      {source.propsAi && (
        <section className="na-props-ai" aria-labelledby="na-props-ai-h" aria-busy={asking}>
          <div className="na-card-head">
            <h3 id="na-props-ai-h">AI review</h3>
            <button type="button" className="na-btn na-btn-sm" onClick={() => void ask()} disabled={asking || !ai?.ready || !!ai?.next}>
              {asking ? 'Reviewing…' : ai?.review ? 'Review again' : 'Review with AI'}
            </button>
          </div>
          {!ai?.ready && ai && <p className="na-muted na-small">Pick the AI that writes it under Settings › AI agents › Written by, then the AI can explain each property and say which to keep.</p>}
          {ai?.next && <p className="na-muted na-small">It can be reviewed again after {new Date(ai.next).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.</p>}
          {aiError && (
            <div className="na-notice is-error" role="alert">
              {aiError}
            </div>
          )}
          {ai?.review ? (
            <>
              <p className="na-props-headline">{ai.review.headline}</p>
              {ai.review.actions.length > 0 && (
                <ul className="na-props-actions">
                  {ai.review.actions.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              )}
              <p className="na-muted na-small">
                By {ai.review.writer}, from {date(ai.review.from)} to {date(ai.review.to)}, {new Date(ai.review.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. Example values are masked before the AI reads them; it can be wrong, so check before removing anything.
              </p>
            </>
          ) : (
            ai?.ready && !asking && <p className="na-muted na-small">The AI reads each property’s name, what sends it and a few example values from the last 30 days (email addresses, long numbers and tokens are masked), then says what each one is and whether to keep it.</p>
          )}
        </section>
      )}

      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      {!rows && !error && <p className="na-muted">Loading…</p>}
      {rows && rows.length === 0 && <p className="na-muted">No custom properties in this period.</p>}
      {rows && rows.length > 0 && (
        <div className="na-table-wrap" tabIndex={0}>
          <table className="na-table na-props-table">
            <thead>
              <tr>
                <th scope="col">Property</th>
                <th scope="col">Sent with</th>
                <th scope="col" className="is-num">
                  Visitors
                </th>
                <th scope="col">Values</th>
                {ai?.review && <th scope="col">AI</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const r = reviewOf(p.name);
                return (
                  <tr key={p.name} className={p.name === current ? 'is-current' : undefined}>
                    <td>
                      <div className="na-props-name">
                        {onShowFirst && (
                          <button
                            type="button"
                            className={'na-star' + (p.name === shownFirst ? ' is-on' : '')}
                            aria-pressed={p.name === shownFirst}
                            aria-label={p.name === shownFirst ? `${p.name} is shown first` : `Show ${p.name} first`}
                            title={p.name === shownFirst ? 'Shown first in the Properties list' : 'Show first in the Properties list'}
                            disabled={!!saving}
                            onClick={async () => {
                              setSaving(p.name);
                              try {
                                await onShowFirst(p.name === shownFirst ? '' : p.name);
                              } finally {
                                setSaving('');
                              }
                            }}
                          >
                            {p.name === shownFirst ? '★' : '☆'}
                          </button>
                        )}
                        <button type="button" className="na-link-btn is-mono" onClick={() => onPick(p.name)} title="Show its values in the Properties list">
                          {p.name}
                        </button>
                      </div>
                      {KNOWN[p.name] && <div className="na-muted na-small">{KNOWN[p.name]}</div>}
                    </td>
                    <td className="na-small">
                      {originText(p)}
                      {p.first && (
                        <div className="na-muted">
                          Seen {date(p.first)}
                          {date(p.last) !== date(p.first) ? ` – ${date(p.last)}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="is-num">{num(p.visitors)}</td>
                    <td className="na-small">
                      <span className="na-muted">{num(p.values)} different:</span> {p.samples.slice(0, 3).map((v) => v.value || '(empty)').join(', ')}
                    </td>
                    {ai?.review && (
                      <td className="na-small">
                        {r ? (
                          <>
                            <span className={'na-verdict is-' + r.verdict}>{VERDICT[r.verdict]}</span> {r.meaning}
                            {r.origin && <div className="na-muted">{r.origin}</div>}
                            {r.note && <div className="na-muted">{r.note}</div>}
                          </>
                        ) : (
                          <span className="na-muted">Not reviewed</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </dialog>
  );
}
