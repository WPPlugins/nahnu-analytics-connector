// The "Details" dialog: every row of one report, searchable, with filtering by a row.

import { useEffect, useMemo, useRef, useState } from 'react';
import { num } from '../../ui/format';
import { pct } from '../../ui/BarList';
import { flag, placeLabel } from '../../ui/places';

const isPlace = (d: string): d is 'country' | 'region' | 'city' => d === 'country' || d === 'region' || d === 'city';

export /** Every row of one report, with search. */
function Details({ title, label, dim, load, onPick, onClose, total }: { total?: number; title: string; label: string; dim: string; load: () => Promise<{ rows: Record<string, unknown>[] }>; onPick: (v: string, name: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    ref.current?.showModal();
    load()
      .then((r) => setRows(r.rows))
      .catch((e: Error) => setError(e.message));
  }, []);
  const shown = useMemo(() => {
    const all = (rows ?? []).map((r) => {
      const raw = String(r.name ?? '');
      const p = isPlace(dim) ? placeLabel(dim, raw) : null;
      return { raw, name: p ? p.title : raw || '(not set)', icon: p ? flag(p.cc, p.region) : '', visitors: Number(r.visitors ?? 0), second: Number(r.views ?? r.visits ?? r.total ?? 0) };
    });
    const needle = q.trim().toLowerCase();
    return needle ? all.filter((r) => r.name.toLowerCase().includes(needle)) : all;
  }, [rows, q, dim]);
  const secondLabel = dim === 'pages' ? 'Pageviews' : dim === 'events' ? 'Total' : 'Visits';
  const pickable = dim !== 'events';
  return (
    <dialog ref={ref} className="na-dialog na-dialog-wide" aria-labelledby="na-details-title" onClose={onClose}>
      <div className="na-dialog-head">
        <h2 id="na-details-title">{title}</h2>
        <button className="na-btn na-btn-icon" type="button" onClick={() => ref.current?.close()} aria-label="Close">
          ×
        </button>
      </div>
      <div className="na-field">
        <label htmlFor="na-details-q" className="na-sr">
          Search {title.toLowerCase()}
        </label>
        <input id="na-details-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${title.toLowerCase()}`} autoFocus />
      </div>
      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      {!rows && !error && <p className="na-muted">Loading…</p>}
      {rows && (
        <div className="na-table-wrap na-details-table">
          <table className="na-table">
            <thead>
              <tr>
                <th scope="col">{label}</th>
                <th scope="col" className="na-num">
                  Visitors
                </th>
                {!!total && (
                  <th scope="col" className="na-num" title="Share of all visitors">
                    %
                  </th>
                )}
                <th scope="col" className="na-num">
                  {secondLabel}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, 500).map((r) => (
                <tr key={r.raw + '|' + r.name}>
                  <td>
                    {r.icon && <img className="na-flag" src={r.icon} alt="" width={20} height={15} loading="lazy" />}
                    {pickable ? (
                      <button type="button" className="na-link-btn" onClick={() => onPick(r.raw, r.name)}>
                        {r.name}
                      </button>
                    ) : (
                      r.name
                    )}
                  </td>
                  <td className="na-num">{num(r.visitors)}</td>
                  {!!total && <td className="na-num na-muted">{pct(r.visitors, total)}</td>}
                  <td className="na-num">{num(r.second)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p className="na-muted">Nothing matches.</p>}
          {shown.length > 500 && <p className="na-muted na-small">Showing the first 500. Search to narrow it down, or download the CSV.</p>}
        </div>
      )}
    </dialog>
  );
}
