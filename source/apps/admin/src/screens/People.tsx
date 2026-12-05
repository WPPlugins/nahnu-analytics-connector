import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { Client } from '../types';

interface Person {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'viewer';
  invited: boolean;
  last_login: string;
}

/** Who at the client can sign in to the portal. Shown on the Clients screen. */
export function People({ client }: { client: Client }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [form, setForm] = useState({ email: '', name: '', role: 'admin' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  const apply = (r: { people: Person[]; previewUrl: string }) => {
    setPeople(r.people);
    setPreviewUrl(r.previewUrl);
  };
  const load = useCallback(() => {
    api<{ people: Person[]; previewUrl: string }>(`clients/${client.id}/users`)
      .then(apply)
      .catch((e: Error) => setError(e.message));
  }, [client.id]);
  useEffect(load, [load]);

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setOk('');
    try {
      try {
        await api(`clients/${client.id}/users`, { method: 'POST', body: form });
      } catch (err) {
        if (!(err instanceof ApiError && err.code === 'nahnu_analytics_limit' && window.confirm(err.message))) throw err;
        await api(`clients/${client.id}/users`, { method: 'POST', body: { ...form, force: true } });
      }
      setOk(`Invite sent to ${form.email}. They choose a password from the email.`);
      setForm({ email: '', name: '', role: 'admin' });
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn: () => Promise<unknown>, message = '') => {
    setError('');
    setOk('');
    try {
      const r = await fn();
      if (r && typeof r === 'object' && 'people' in r) apply(r as { people: Person[]; previewUrl: string });
      if (message) setOk(message);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section className="na-card">
      <div className="na-card-head">
        <h2>Portal access</h2>
        {previewUrl && (
          <a className="na-btn" href={previewUrl} target="_blank" rel="noreferrer">
            View portal as {client.name}
          </a>
        )}
      </div>
      <p className="na-muted">People you invite sign in at your client portal and see only {client.name}'s websites.</p>
      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      {ok && (
        <div className="na-notice is-ok" role="status">
          {ok}
        </div>
      )}
      <form className="na-grid" onSubmit={invite}>
        <div className="na-field">
          <label htmlFor="na-inv-email">Email</label>
          <input id="na-inv-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="off" />
        </div>
        <div className="na-field">
          <label htmlFor="na-inv-name">Name (optional)</label>
          <input id="na-inv-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="off" />
        </div>
        <div className="na-field">
          <label htmlFor="na-inv-role">Role</label>
          <select id="na-inv-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="admin">Admin: sees stats and manages their team</option>
            <option value="viewer">Viewer: sees stats only</option>
          </select>
        </div>
        <div className="na-actions">
          <button className="na-btn na-btn-primary" type="submit" disabled={busy || !form.email}>
            {busy ? 'Sending…' : 'Send invite'}
          </button>
        </div>
      </form>
      {people && people.length > 0 && (
        <div className="na-table-wrap" tabIndex={0}>
          <table className="na-table">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="na-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div>{p.name}</div>
                    <div className="na-muted na-small">{p.email}</div>
                  </td>
                  <td>
                    <label className="na-sr" htmlFor={'na-role-' + p.id}>
                      Role for {p.name}
                    </label>
                    <select
                      id={'na-role-' + p.id}
                      className="na-select-sm"
                      value={p.role}
                      onChange={(e) => act(() => api(`clients/${client.id}/users/${p.id}`, { method: 'PATCH', body: { role: e.target.value } }))}
                    >
                      <option value="admin">Admin</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  </td>
                  <td className="na-muted">{p.invited ? 'Invited' : 'Signed in ' + new Date(p.last_login).toLocaleDateString()}</td>
                  <td className="na-num">
                    <div className="na-actions">
                      {p.invited && (
                        <button className="na-btn" type="button" onClick={() => act(() => api(`clients/${client.id}/users/${p.id}/resend`, { method: 'POST' }), `Invite sent again to ${p.email}.`)}>
                          Resend
                        </button>
                      )}
                      <button
                        className="na-btn na-btn-danger"
                        type="button"
                        onClick={() => window.confirm(`Remove ${p.name}? They will no longer be able to sign in.`) && act(() => api(`clients/${client.id}/users/${p.id}`, { method: 'DELETE' }))}
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
