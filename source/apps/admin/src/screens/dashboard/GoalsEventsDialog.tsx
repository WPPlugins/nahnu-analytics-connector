// "Show more" for the Goals & events card: every goal, event and property value, searchable,
// with the dashboard's filters shown and changeable inside the dialog.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Filters, GoalStat } from '../../types';
import { full, money } from '../../ui/format';
import { filterLabel, opWord, splitFilter } from '../../ui/FilterDialog';

export type GoalsTab = 'goals' | 'events' | 'props';

/** The rows shown on the card before "Show more". */
export const CARD_ROWS = 10;

export const EVENT_KINDS: Record<string, string> = { custom: 'Custom', outbound: 'Outbound link', download: 'File download', form: 'Form sent' };

type EventRow = { kind: string; name: string; visitors: number; total: number; revenue: number };
type PropRow = { name: string; visitors: number; total?: number };

const MAX_SHOWN = 500;

export function GoalsEventsDialog({
  tab: firstTab,
  goals,
  propKeys,
  propKey: firstKey,
  visitors,
  currency,
  filters,
  filterNames,
  loadEvents,
  loadProp,
  onFilter,
  onDropFilter,
  onClose,
}: {
  tab: GoalsTab;
  goals: GoalStat[];
  propKeys: string[];
  propKey: string;
  /** Visitors in the period, for the events' conversion rate. */
  visitors: number;
  currency: string;
  filters: Filters;
  filterNames: Record<string, string>;
  loadEvents: () => Promise<{ rows: Record<string, unknown>[] }>;
  loadProp: (key: string) => Promise<{ rows: Record<string, unknown>[] }>;
  onFilter: (key: string, value: string, name: string) => void;
  onDropFilter: (key: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<GoalsTab>(firstTab);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [propKey, setPropKey] = useState(firstKey || propKeys[0] || '');
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [props, setProps] = useState<PropRow[] | null>(null);
  const [error, setError] = useState('');
  const filterKey = JSON.stringify(filters);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  // Loaded again whenever a filter changes, here or on the dashboard.
  useEffect(() => {
    if (tab !== 'events') return;
    let alive = true;
    setEvents(null);
    setError('');
    loadEvents()
      .then((r) => alive && setEvents(r.rows as unknown as EventRow[]))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [tab, filterKey]);
  useEffect(() => {
    if (tab !== 'props' || !propKey) return;
    let alive = true;
    setProps(null);
    setError('');
    loadProp(propKey)
      .then((r) => alive && setProps(r.rows as unknown as PropRow[]))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [tab, propKey, filterKey]);

  const needle = q.trim().toLowerCase();
  const has = (s: string) => !needle || s.toLowerCase().includes(needle);
  const shownGoals = useMemo(() => goals.filter((g) => has(g.label) || has(g.match)), [goals, needle]);
  const kinds = useMemo(() => [...new Set((events ?? []).map((e) => e.kind))], [events]);
  const shownEvents = useMemo(() => (events ?? []).filter((e) => (!kind || e.kind === kind) && has(e.name || '(no name)')), [events, kind, needle]);
  const shownProps = useMemo(() => (props ?? []).filter((p) => has(p.name || '(not set)')), [props, needle]);

  const tabs: [GoalsTab, string][] = [...(goals.length ? [['goals', 'Goals'] as [GoalsTab, string]] : []), ['events', 'Events'], ...(propKeys.length ? [['props', 'Properties'] as [GoalsTab, string]] : [])];
  const count = tab === 'goals' ? shownGoals.length : tab === 'events' ? (events ? shownEvents.length : null) : props ? shownProps.length : null;
  const pick = (key: string, value: string, name: string) => onFilter(key, value, name);

  return (
    <dialog ref={ref} className="na-dialog na-dialog-wide na-more-dialog" aria-labelledby="na-more-title" onClose={onClose}>
      <div className="na-dialog-head">
        <h2 id="na-more-title">Goals &amp; events</h2>
        <button className="na-btn na-btn-icon" type="button" onClick={() => ref.current?.close()} aria-label="Close">
          ×
        </button>
      </div>
      {tabs.length > 1 && (
        <div className="na-tabs" role="group" aria-label="List">
          {tabs.map(([k, text]) => (
            <button
              key={k}
              type="button"
              className={'na-tab' + (k === tab ? ' is-on' : '')}
              aria-pressed={k === tab}
              onClick={() => {
                setTab(k);
                setQ('');
              }}
            >
              {text}
            </button>
          ))}
        </div>
      )}
      <div className="na-more-filters" aria-live="polite">
        {Object.keys(filters).length === 0 ? (
          <span className="na-muted na-small">All visits in this period. Click a row to filter the dashboard by it.</span>
        ) : (
          <>
            <span className="na-muted na-small">Showing visits where</span>
            {Object.entries(filters).map(([k, v]) => {
              const value = filterNames[k] ?? splitFilter(v).value;
              const text = `${filterLabel(k)} ${opWord(v)} ${value}`;
              return (
                <span key={k} className="na-filter-chip">
                  <span className="na-chip-edit">
                    {filterLabel(k)} {opWord(v)} <strong>{value}</strong>
                  </span>
                  <button type="button" onClick={() => onDropFilter(k)} aria-label={`Remove filter: ${text}`}>
                    ×
                  </button>
                </span>
              );
            })}
          </>
        )}
      </div>
      <div className="na-more-tools">
        <label htmlFor="na-more-q" className="na-sr">
          Search
        </label>
        <input id="na-more-q" className="na-input-sm" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === 'goals' ? 'Search goals' : tab === 'events' ? 'Search events' : 'Search values'} autoFocus />
        {tab === 'events' && kinds.length > 1 && (
          <>
            <label className="na-sr" htmlFor="na-more-kind">
              Type
            </label>
            <select id="na-more-kind" className="na-select-sm" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">All types</option>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {EVENT_KINDS[k] ?? k}
                </option>
              ))}
            </select>
          </>
        )}
        {tab === 'props' && (
          <>
            <label className="na-sr" htmlFor="na-more-prop">
              Property
            </label>
            <select id="na-more-prop" className="na-select-sm" value={propKey} onChange={(e) => setPropKey(e.target.value)}>
              {propKeys.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </>
        )}
        {count !== null && <span className="na-muted na-small na-more-count">{full(count)} shown</span>}
      </div>
      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      <div className="na-table-wrap na-details-table" tabIndex={0}>
        {tab === 'goals' && (
          <table className="na-table">
            <thead>
              <tr>
                <th scope="col">Goal</th>
                <th scope="col">Reached by</th>
                <th scope="col" className="na-num">
                  Visitors
                </th>
                <th scope="col" className="na-num">
                  Conv. rate
                </th>
              </tr>
            </thead>
            <tbody>
              {shownGoals.slice(0, MAX_SHOWN).map((g) => (
                <tr key={g.id}>
                  <td>
                    {g.kind === 'page' ? (
                      g.label
                    ) : (
                      <button type="button" className="na-bar-pick" onClick={() => pick('event', g.match, g.match)} title={`Filter by ${g.match}`}>
                        {g.label}
                      </button>
                    )}
                  </td>
                  <td className="na-muted">
                    {g.kind === 'page' ? 'Visiting ' : 'Event '}
                    <code>{g.match}</code>
                  </td>
                  <td className="na-num">{full(g.visitors)}</td>
                  <td className="na-num">{g.rate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === 'events' && events && (
          <table className="na-table">
            <thead>
              <tr>
                <th scope="col">Event</th>
                <th scope="col">Type</th>
                <th scope="col" className="na-num">
                  Visitors
                </th>
                <th scope="col" className="na-num">
                  Total
                </th>
                <th scope="col" className="na-num">
                  Conv. rate
                </th>
                <th scope="col" className="na-num">
                  Revenue
                </th>
              </tr>
            </thead>
            <tbody>
              {shownEvents.slice(0, MAX_SHOWN).map((ev) => (
                <tr key={ev.kind + ev.name}>
                  <td className="na-ellipsis" title={ev.name}>
                    <button type="button" className="na-bar-pick" onClick={() => pick('event', ev.name, ev.name)} title={`Filter by ${ev.name}`}>
                      {ev.name || '(no name)'}
                    </button>
                  </td>
                  <td className="na-muted">{EVENT_KINDS[ev.kind] ?? ev.kind}</td>
                  <td className="na-num">{full(ev.visitors)}</td>
                  <td className="na-num">{full(ev.total)}</td>
                  <td className="na-num">{visitors ? ((ev.visitors / visitors) * 100).toFixed(1) + '%' : '—'}</td>
                  <td className="na-num">{ev.revenue ? money(ev.revenue, currency) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === 'props' && props && (
          <table className="na-table">
            <thead>
              <tr>
                <th scope="col">{propKey}</th>
                <th scope="col" className="na-num">
                  Events
                </th>
                <th scope="col" className="na-num">
                  Visitors
                </th>
              </tr>
            </thead>
            <tbody>
              {shownProps.slice(0, MAX_SHOWN).map((p) => (
                <tr key={p.name}>
                  <td className="na-ellipsis" title={p.name}>
                    <button type="button" className="na-bar-pick" onClick={() => pick('prop:' + propKey, p.name, p.name)} title={`Filter by ${p.name}`}>
                      {p.name || '(not set)'}
                    </button>
                  </td>
                  <td className="na-num">{p.total === undefined ? '—' : full(p.total)}</td>
                  <td className="na-num">{full(p.visitors)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {((tab === 'events' && !events) || (tab === 'props' && !props)) && !error && <p className="na-muted">Loading…</p>}
        {count === 0 && <p className="na-muted">{needle || kind ? 'Nothing matches.' : 'Nothing in this period.'}</p>}
        {count !== null && count > MAX_SHOWN && <p className="na-muted na-small">Showing the first {MAX_SHOWN}. Search to narrow it down, or download the CSV.</p>}
      </div>
    </dialog>
  );
}

/** The "Show more" button under a list on the card. */
export function ShowMore({ total, exact, onClick }: { total: number; exact: boolean; onClick: () => void }) {
  if (total <= CARD_ROWS) return null;
  return (
    <button type="button" className="na-link-btn na-show-more" onClick={onClick}>
      {exact ? `Show all ${full(total)}` : 'Show more'}
    </button>
  );
}
