import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { Client } from '../types';

interface Settings {
  frequency: 'off' | 'weekly' | 'monthly';
  people: boolean;
  extra: string[];
  /** Attach the same report as a PDF. */
  pdf?: boolean;
}

/** Scheduled email reports for one client. Shown on the Clients screen. */
export function ClientReports({ client }: { client: Client }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [recipients, setRecipients] = useState<string[]>([]);
  const [extra, setExtra] = useState('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);

  const apply = (r: { reports: Settings; recipients: string[] }) => {
    setSettings(r.reports);
    setRecipients(r.recipients);
    setExtra(r.reports.extra.join(', '));
  };

  useEffect(() => {
    api<{ reports: Settings; recipients: string[] }>(`clients/${client.id}/reports`)
      .then(apply)
      .catch((e: Error) => setNotice({ kind: 'error', text: e.message }));
  }, [client.id]);

  const save = async (e?: FormEvent, next?: Partial<Settings>) => {
    e?.preventDefault();
    if (!settings) return;
    setBusy('save');
    setNotice(null);
    try {
      apply(await api(`clients/${client.id}/reports`, { method: 'POST', body: { ...settings, ...next, extra } }));
      setNotice({ kind: 'ok', text: 'Saved.' });
    } catch (err) {
      setNotice({ kind: 'error', text: (err as ApiError).message });
    } finally {
      setBusy('');
    }
  };

  const showPreview = async () => {
    setBusy('preview');
    setNotice(null);
    try {
      const r = await api<{ html: string; subject: string }>(`clients/${client.id}/reports/preview?frequency=${settings?.frequency === 'weekly' ? 'weekly' : 'monthly'}`);
      setPreview(r.html);
      dialog.current?.showModal();
    } catch (err) {
      setNotice({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy('');
    }
  };

  const send = async (to: 'me' | 'recipients') => {
    if (to === 'recipients' && !window.confirm(`Send the last report now to ${recipients.join(', ')}?`)) return;
    setBusy('send-' + to);
    setNotice(null);
    try {
      const r = await api<{ sentTo: string[] }>(`clients/${client.id}/reports/send`, { method: 'POST', body: { to } });
      setNotice({ kind: 'ok', text: 'Sent to ' + r.sentTo.join(', ') + '.' });
    } catch (err) {
      setNotice({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="na-card" aria-labelledby={'na-rep-' + client.id}>
      <div className="na-card-head">
        <h2 id={'na-rep-' + client.id}>Email reports</h2>
        {settings && settings.frequency !== 'off' && (
          <div className="na-actions">
            <button className="na-btn" type="button" onClick={showPreview} disabled={!!busy}>
              {busy === 'preview' ? 'Loading…' : 'Preview'}
            </button>
            <button className="na-btn" type="button" onClick={() => send('me')} disabled={!!busy}>
              Send me a test
            </button>
          </div>
        )}
      </div>
      {notice && (
        <div className={'na-notice ' + (notice.kind === 'ok' ? 'is-ok' : 'is-error')} role="status">
          {notice.text}
        </div>
      )}
      {settings && (
        <form className="na-stack" onSubmit={save}>
          <div className="na-grid">
            <div className="na-field">
              <label htmlFor={'na-rep-freq-' + client.id}>How often</label>
              <select id={'na-rep-freq-' + client.id} value={settings.frequency} onChange={(e) => setSettings({ ...settings, frequency: e.target.value as Settings['frequency'] })}>
                <option value="monthly">Monthly, on the 1st</option>
                <option value="weekly">Weekly, on Monday</option>
                <option value="off">Off</option>
              </select>
            </div>
            <div className="na-field">
              <label htmlFor={'na-rep-extra-' + client.id}>Also send to (optional)</label>
              <input id={'na-rep-extra-' + client.id} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="owner@client.com, manager@client.com" aria-describedby={'na-rep-extra-hint-' + client.id} />
              <div id={'na-rep-extra-hint-' + client.id} className="na-field-hint">
                Separate addresses with commas.
              </div>
            </div>
          </div>
          <label className="na-check-row">
            <input type="checkbox" checked={settings.people} onChange={(e) => setSettings({ ...settings, people: e.target.checked })} />
            <span>Send to everyone with portal access (each person can turn it off)</span>
          </label>
          <label className="na-check-row">
            <input type="checkbox" checked={!!settings.pdf} onChange={(e) => setSettings({ ...settings, pdf: e.target.checked })} />
            <span>Attach the PDF report (on by default), to print or forward</span>
          </label>
          <p className="na-muted na-small">{settings.frequency === 'off' ? 'No reports are sent.' : recipients.length ? 'Goes to: ' + recipients.join(', ') : 'Nobody to send to yet. Invite someone or add an address.'}</p>
          <div className="na-actions">
            <button className="na-btn na-btn-primary" type="submit" disabled={!!busy}>
              {busy === 'save' ? 'Saving…' : 'Save reports'}
            </button>
            {settings.frequency !== 'off' && recipients.length > 0 && (
              <button className="na-btn" type="button" onClick={() => send('recipients')} disabled={!!busy}>
                Send the last report now
              </button>
            )}
          </div>
        </form>
      )}
      <dialog ref={dialog} className="na-dialog na-dialog-wide" aria-label="Report preview">
        <div className="na-dialog-head">
          <h2>Report preview</h2>
          <button className="na-btn na-btn-icon" type="button" onClick={() => dialog.current?.close()} aria-label="Close">
            ×
          </button>
        </div>
        <iframe className="na-report-frame" title="Report preview" sandbox="" srcDoc={preview} />
      </dialog>
    </section>
  );
}
