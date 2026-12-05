import { useEffect, useRef, useState, type FormEvent } from 'react';
import { DialogShell } from '../ui/DialogShell';
import { api } from '../api';
import type { Site } from '../types';
import type { Segment } from './dashboard/source';
import { filterLabel, opWord, splitFilter } from '../ui/FilterDialog';

interface Share {
  token: string;
  label: string;
  password: boolean;
  embed: boolean;
  created: string;
  url: string;
  /** Limited to these visits (a saved segment), or every visit. */
  only?: { name: string; filters: Record<string, string>; names: Record<string, string> } | [];
}

const onlyText = (o: Share['only']) =>
  o && !Array.isArray(o) && Object.keys(o.filters).length
    ? (o.name ? o.name + ': ' : '') + Object.entries(o.filters).map(([k, v]) => `${filterLabel(k)} ${opWord(v)} ${o.names[k] ?? splitFilter(v).value}`).join(', ')
    : '';

/** A button that opens a dialog for the site's public share links. */
export function ShareButton({ site, inline }: { site: Site; inline?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [shares, setShares] = useState<Share[] | null>(null);
  const [form, setForm] = useState({ label: '', password: '', embed: false, segment: '' });
  const [segments, setSegments] = useState<Segment[]>([]);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    Promise.all([
      api<{ shares: Share[] }>(`sites/${site.id}/shares`).then((r) => setShares(r.shares)),
      api<{ segments: Segment[] }>(`sites/${site.id}/segments`)
        .then((r) => setSegments(r.segments))
        .catch(() => setSegments([])),
    ]).catch((e: Error) => setError(e.message));

  // On the dashboard the links load when the dialog opens, so the page makes one call fewer.
  useEffect(() => {
    if (inline) load();
  }, [site.id]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const seg = segments.find((g) => g.id === form.segment);
      const { segment: _s, ...rest } = form;
      await api(`sites/${site.id}/shares`, { method: 'POST', body: { ...rest, ...(seg ? { only: { name: seg.name, filters: seg.filters, names: seg.names } } : {}) } });
      setForm({ label: '', password: '', embed: false, segment: '' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: Share) => {
    if (!window.confirm(`Turn off "${s.label}"? Anyone using this link loses access.`)) return;
    await api('shares/' + s.token, { method: 'DELETE' }).catch((e: Error) => setError(e.message));
    load();
  };

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setCopied('');
    }
    window.setTimeout(() => setCopied(''), 1500);
  };

  return (
    <DialogShell inline={inline} dialog={dialog} id="na-share-title" title={<>Share {site.name}</>} inlineTitle="Share links" trigger={(
        <>
          <button className="na-btn" type="button" onClick={() => {
              void load();
              dialog.current?.showModal();
            }}>
          Share{shares && shares.length > 0 ? ` (${shares.length})` : ''}
        </button>
        </>
      )}>
        <p className="na-muted">Anyone with a link sees this site's stats, read only. No account needed. Turn a link off any time.</p>
        {error && (
          <div className="na-notice is-error" role="alert">
            {error}
          </div>
        )}
        {shares && shares.length > 0 && (
          <ul className="na-share-list">
            {shares.map((s) => (
              <li key={s.token}>
                <div className="na-grow">
                  <strong>{s.label}</strong>
                  <span className="na-muted na-small">
                    {s.password ? ' · password' : ' · open'}
                    {s.embed ? ' · can be embedded' : ''}
                  </span>
                  {onlyText(s.only) && <span className="na-small na-share-only">Only visits where {onlyText(s.only)}</span>}
                  <code className="na-share-url">{s.url}</code>
                </div>
                <div className="na-actions">
                  <button className="na-btn na-btn-sm" type="button" onClick={() => copy(s.url, s.token)}>
                    {copied === s.token ? 'Copied' : 'Copy link'}
                  </button>
                  {s.embed && (
                    <button
                      className="na-btn na-btn-sm"
                      type="button"
                      onClick={() => copy(`<iframe src="${s.url}" title="${attr(site.name)} stats" style="width:100%;height:1600px;border:0" loading="lazy"></iframe>`, s.token + '-embed')}
                    >
                      {copied === s.token + '-embed' ? 'Copied' : 'Copy embed code'}
                    </button>
                  )}
                  {s.embed && !s.password && (
                    <button
                      className="na-btn na-btn-sm"
                      type="button"
                      title="A small card with people online now and visitors this week, for any website"
                      onClick={() => copy(`<iframe src="${s.url.replace(/\/$/, '')}/widget?period=7d" title="${attr(site.name)} stats" style="width:340px;height:170px;border:0;border-radius:12px" loading="lazy"></iframe>`, s.token + '-widget')}
                    >
                      {copied === s.token + '-widget' ? 'Copied' : 'Copy widget code'}
                    </button>
                  )}
                  <button className="na-btn na-btn-sm na-btn-danger" type="button" onClick={() => remove(s)}>
                    Turn off
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form className="na-stack" onSubmit={create}>
          <h3>New link</h3>
          <div className="na-grid">
            <div className="na-field">
              <label htmlFor="na-share-label">Name (only you see it)</label>
              <input id="na-share-label" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} maxLength={60} placeholder="For the board meeting" />
            </div>
            <div className="na-field">
              <label htmlFor="na-share-pw">Password (optional)</label>
              <input id="na-share-pw" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
            </div>
          </div>
          <div className="na-field">
            <label htmlFor="na-share-only">Show</label>
            <select id="na-share-only" value={form.segment} onChange={(e) => setForm({ ...form, segment: e.target.value })}>
              <option value="">Every visit</option>
              {segments.map((g) => (
                <option key={g.id} value={g.id}>
                  Only the segment “{g.name}”
                </option>
              ))}
            </select>
            <p className="na-muted na-small">
              {segments.length
                ? 'With a segment, the link always shows just those visits (for example, one country or one campaign). People with the link cannot remove it.'
                : 'To share only some visits (one country, one campaign), add filters on the dashboard and save them as a segment first.'}
            </p>
          </div>
          <label className="na-check-row">
            <input type="checkbox" checked={form.embed} onChange={(e) => setForm({ ...form, embed: e.target.checked })} />
            <span>Allow embedding on other websites</span>
          </label>
          <div>
            <button className="na-btn na-btn-primary" type="submit" disabled={busy}>
              {busy ? 'Creating…' : 'Create link'}
            </button>
          </div>
        </form>
    </DialogShell>
  );
}

/** Text for an HTML attribute in copied embed code. */
const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
