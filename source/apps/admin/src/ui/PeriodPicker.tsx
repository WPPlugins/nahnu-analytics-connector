import { useEffect, useState, type FormEvent } from 'react';
import { customPeriod, isLive, parseCustom, PERIODS } from '../types';

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const at = (d: string) => Date.parse(d + 'T00:00:00Z');
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The range before or after the one shown: whole months and years step by calendar, the rest by length. */
export function shiftPeriod(period: string, range: { from: string; to: string }, dir: -1 | 1): string | null {
  const today = localToday();
  const f = new Date(at(range.from));
  if (period === 'month' || period === 'year') {
    const months = period === 'month' ? 1 : 12;
    const start = Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + dir * months, 1);
    const end = Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + dir * months + months, 1) - DAY;
    if (dir === 1 && iso(start) > today) return null;
    return customPeriod(iso(start), iso(Math.min(end, at(today))));
  }
  const len = Math.round((at(range.to) - at(range.from)) / DAY) + 1;
  const from = at(range.from) + dir * len * DAY;
  const to = at(range.to) + dir * len * DAY;
  if (dir === 1 && iso(from) > today) return null;
  return customPeriod(iso(from), iso(Math.min(to, at(today))));
}

const label = (d: string) => new Date(at(d)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** How far back the viewer may look, in days (a client's plan); null for all history. Set by the portal. */
export const periodLimit = { days: null as number | null };
/** Roughly how many days back each period reaches, to grey out the ones a plan does not cover. */
const REACH: Record<string, number> = { '7d': 7, '28d': 28, '30d': 30, '91d': 91, month: 31, '6mo': 183, '12m': 366, year: 366, all: 36_500 };
const covered = (key: string): boolean => periodLimit.days === null || (REACH[key] ?? 0) <= periodLimit.days;
const earliest = (): string => (periodLimit.days === null ? '' : iso(at(localToday()) - (periodLimit.days - 1) * DAY));

/** Date range menu with previous/next arrows and a custom range. */
export function PeriodPicker({ period, range, onChange, customOpen, setCustomOpen }: {
  period: string;
  range?: { from: string; to: string };
  onChange: (p: string) => void;
  customOpen: boolean;
  setCustomOpen: (v: boolean) => void;
}) {
  const custom = parseCustom(period);
  const [from, setFrom] = useState(custom?.from ?? range?.from ?? localToday());
  const [to, setTo] = useState(custom?.to ?? range?.to ?? localToday());
  useEffect(() => {
    if (customOpen) {
      setFrom(custom?.from ?? range?.from ?? localToday());
      setTo(custom?.to ?? range?.to ?? localToday());
    }
  }, [customOpen]);
  const live = isLive(period);
  let prev = range && !live ? shiftPeriod(period, range, -1) : null;
  // Not before the first day the plan allows.
  if (prev && earliest() && (parseCustom(prev)?.from ?? '') < earliest()) prev = null;
  const next = range && !live ? shiftPeriod(period, range, 1) : null;
  const apply = (e: FormEvent) => {
    e.preventDefault();
    if (!from || !to) return;
    onChange(from <= to ? customPeriod(from, to) : customPeriod(to, from));
    setCustomOpen(false);
  };

  return (
    <div className="na-period-picker">
      <button className="na-btn na-btn-square" type="button" disabled={!prev} onClick={() => prev && onChange(prev)} aria-label="Previous period" title="Previous period (←)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
      </button>
      <div className="na-field na-period">
        <label htmlFor="na-period" className="na-sr">
          Date range
        </label>
        <select
          id="na-period"
          value={custom ? 'custom' : period}
          onChange={(e) => {
            if (e.target.value === 'pick') setCustomOpen(true);
            else if (e.target.value !== 'custom') onChange(e.target.value);
          }}
        >
          {PERIODS.map(([k, l]) => (
            <option key={k} value={k} disabled={!covered(k)}>
              {l}
              {covered(k) ? '' : ' (not in your plan)'}
            </option>
          ))}
          {custom && <option value="custom">{custom.from === custom.to ? label(custom.from) : `${label(custom.from)} – ${label(custom.to)}`}</option>}
          <option value="pick">Custom range…</option>
        </select>
      </div>
      <button className="na-btn na-btn-square" type="button" disabled={!next} onClick={() => next && onChange(next)} aria-label="Next period" title="Next period (→)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6" /></svg>
      </button>
      {customOpen && (
        <form className="na-custom-range" onSubmit={apply} aria-label="Custom date range">
          <div className="na-field">
            <label htmlFor="na-range-from">From</label>
            <input id="na-range-from" type="date" value={from} min={earliest() || undefined} max={localToday()} onChange={(e) => setFrom(e.target.value)} required />
          </div>
          <div className="na-field">
            <label htmlFor="na-range-to">To</label>
            <input id="na-range-to" type="date" value={to} min={earliest() || undefined} max={localToday()} onChange={(e) => setTo(e.target.value)} required />
          </div>
          <div className="na-actions">
            <button className="na-btn na-btn-primary" type="submit">
              Apply
            </button>
            <button className="na-btn" type="button" onClick={() => setCustomOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
