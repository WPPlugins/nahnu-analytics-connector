import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { boot } from '../boot';
import { href } from '../router';
import { refreshEvery } from '../refresh';
import { statsQuery, type Overview, type Site } from '../types';
import type { DashboardSource } from './dashboard/source';

// Combined views: one dashboard for a group of websites (a client's sites, every language of a
// brand). The platform reads each website as for its own dashboard and adds them up (totals, the
// chart, each list); the dashboard then shows each website's own row too.

export interface CombinedView {
  id: string;
  name: string;
  sites: string[];
}

interface ViewDetail {
  view: CombinedView;
  sites: { id: string; name: string; domains: string[]; timezone: string; currency: string }[];
}

/** The dashboard's source for a combined view: the view stands for a site. */
export const combinedSource: DashboardSource = {
  site: (id) =>
    api<ViewDetail>(`views/${id}`).then(
      (d): Site => ({
        id,
        client_id: null,
        name: d.view.name,
        domains: d.sites.flatMap((s) => s.domains),
        site_key: '',
        timezone: d.sites[0]?.timezone ?? 'UTC',
        created_at: '',
        snippet: null,
      }),
    ),
  stats: (id, period, o) => api<Overview>(`views/${id}/stats?${statsQuery(period, o)}`),
  report: (id, report, period, o) => api<{ rows: Record<string, unknown>[] }>(`views/${id}/report?${statsQuery(period, o)}&report=${encodeURIComponent(report)}&limit=5000`),
  crumb: { href: href('/sites'), label: 'All sites' },
  siteLink: (sid) => href('/site/' + sid),
  fn: boot.tracking.js_function,
  showSnippet: false,
  refresh: { every: refreshEvery, picker: true },
  defaultPeriod: () => boot.user.sitePeriod || '30d',
};

/** All sites: the combined views, and making or changing one. */
export function CombinedViews({ sites }: { sites: { id: string; name: string; domains: string[] }[] }) {
  const [views, setViews] = useState<CombinedView[] | null>(null);
  const [editing, setEditing] = useState<{ id?: string; name: string; sites: string[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId().replace(/:/g, '');

  const load = () =>
    api<{ views: CombinedView[] }>('views')
      .then((r) => setViews(r.views))
      .catch(() => setViews([]));
  useEffect(() => void load(), []);
  useEffect(() => {
    if (editing) dialog.current?.showModal();
  }, [!!editing]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? sites.filter((x) => (x.name + ' ' + x.domains.join(' ')).toLowerCase().includes(s)) : sites;
  }, [sites, q]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError('');
    try {
      const body = { name: editing.name, sites: editing.sites };
      const r = editing.id ? await api<{ view: CombinedView }>(`views/${editing.id}`, { method: 'PUT', body }) : await api<{ view: CombinedView }>('views', { method: 'POST', body });
      dialog.current?.close();
      setEditing(null);
      await load();
      if (!editing.id) window.location.hash = '/view/' + r.view.id;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (v: CombinedView) => {
    if (!window.confirm(`Delete the combined view "${v.name}"? The websites and their stats stay.`)) return;
    await api(`views/${v.id}`, { method: 'DELETE' });
    await load();
  };

  if (!views || sites.length < 2) return null;
  const nameOf = (id: string) => sites.find((s) => s.id === id)?.name ?? '';

  return (
    <section className="na-combined" aria-labelledby="na-combined-h">
      <div className="na-combined-head">
        <h2 id="na-combined-h">Combined views</h2>
        <button type="button" className="na-btn na-btn-sm" onClick={() => setEditing({ name: '', sites: [] })}>
          New combined view
        </button>
      </div>
      {views.length === 0 ? (
        <p className="na-muted na-small">One dashboard for a group of websites, such as all of a client’s sites or every language of a brand: their visits, sales and lists added up.</p>
      ) : (
        <ul className="na-combined-list">
          {views.map((v) => (
            <li key={v.id}>
              <a className="na-combined-link" href={href('/view/' + v.id)}>
                <strong>{v.name}</strong>
                <span className="na-muted na-small">
                  {v.sites.length} websites: {v.sites.map(nameOf).filter(Boolean).slice(0, 3).join(', ')}
                  {v.sites.length > 3 ? '…' : ''}
                </span>
              </a>
              <div className="na-actions">
                <button type="button" className="na-btn na-btn-sm" onClick={() => setEditing({ id: v.id, name: v.name, sites: [...v.sites] })}>
                  Edit
                </button>
                <button type="button" className="na-btn na-btn-sm na-btn-danger" onClick={() => void remove(v)}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <dialog ref={dialog} className="na-dialog" aria-labelledby={uid + '-t'} onClose={() => setEditing(null)}>
          <div className="na-dialog-head">
            <h2 id={uid + '-t'}>{editing.id ? 'Edit combined view' : 'New combined view'}</h2>
            <button type="button" className="na-btn na-btn-square" aria-label="Close" onClick={() => dialog.current?.close()}>
              ×
            </button>
          </div>
          <form className="na-stack" onSubmit={save}>
            <div className="na-field">
              <label htmlFor={uid + '-n'}>Name</label>
              <input id={uid + '-n'} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="All shops" maxLength={80} required />
            </div>
            <fieldset className="na-group">
              <legend>
                Websites ({editing.sites.length} picked, 2 to 30)
              </legend>
              {sites.length > 8 && (
                <input type="search" className="na-combined-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search websites" aria-label="Search websites" />
              )}
              <div className="na-combined-pick">
                {shown.map((s) => (
                  <label key={s.id} className="na-check-row">
                    <input
                      type="checkbox"
                      checked={editing.sites.includes(s.id)}
                      onChange={(e) => setEditing({ ...editing, sites: e.target.checked ? [...editing.sites, s.id] : editing.sites.filter((x) => x !== s.id) })}
                    />
                    <span>
                      {s.name} <span className="na-muted na-small">{s.domains[0] ?? ''}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="na-muted na-small">Each website keeps its own stats and time zone; the view adds them up. Someone who visits two of the websites counts as a visitor on each.</p>
            {error && (
              <div className="na-notice is-error" role="alert">
                {error}
              </div>
            )}
            <div className="na-actions">
              <button type="submit" className="na-btn na-btn-primary" disabled={busy || editing.sites.length < 2 || !editing.name.trim()}>
                {busy ? 'Saving…' : editing.id ? 'Save' : 'Make view'}
              </button>
              <button type="button" className="na-btn" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
            </div>
          </form>
        </dialog>
      )}
    </section>
  );
}
