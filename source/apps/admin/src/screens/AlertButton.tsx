import { useEffect, useRef, useState, type FormEvent } from 'react';
import { DialogShell } from '../ui/DialogShell';
import { api } from '../api';
import type { Site } from '../types';

/** A button and dialog for the site's traffic spike alert. */
export function AlertButton({ site, inline }: { site: Site; inline?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [alert, setAlert] = useState<{ threshold: number; client: boolean; drop?: number } | null>(null);
  const [threshold, setThreshold] = useState('');
  const [drop, setDrop] = useState('');
  const [client, setClient] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api<{ alert: { threshold: number; client: boolean; drop?: number } }>(`sites/${site.id}/alert`)
      .then((r) => {
        setAlert(r.alert);
        setThreshold(r.alert.threshold ? String(r.alert.threshold) : '');
        setDrop(r.alert.drop ? String(r.alert.drop) : '');
        setClient(r.alert.client);
      })
      .catch(() => setAlert(null));
  }, [site.id]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const n = threshold.trim() === '' ? 0 : Number(threshold);
    const dn = drop.trim() === '' ? 0 : Number(drop);
    if (!Number.isInteger(n) || n < 0 || !Number.isInteger(dn) || dn < 0) return setNotice({ kind: 'error', text: 'Enter a whole number of people, or leave it blank for no alert.' });
    try {
      const r = await api<{ alert: { threshold: number; client: boolean; drop?: number } }>(`sites/${site.id}/alert`, { method: 'POST', body: { threshold: n, client, drop: dn } });
      setAlert(r.alert);
      const parts = [n ? `when ${n} or more people are on the site at once` : '', dn ? `when fewer than ${dn} visitors come in 12 hours` : ''].filter(Boolean);
      setNotice({ kind: 'ok', text: parts.length ? `You will get an email ${parts.join(', and ')}.` : 'Alerts turned off.' });
    } catch (err) {
      setNotice({ kind: 'error', text: (err as Error).message });
    }
  };

  return (
    <DialogShell inline={inline} dialog={dialog} id="na-alert-title" title="Traffic alerts" trigger={(
        <>
          <button className="na-btn" type="button" onClick={() => dialog.current?.showModal()}>
          {alert?.threshold || alert?.drop ? 'Alerts on' : 'Alerts'}
        </button>
        </>
      )}>
        <p className="na-muted">Get an email when {site.name} suddenly gets busy, or when visits drop off (often a sign the site is down or the snippet was removed).</p>
        {notice && (
          <div className={'na-notice ' + (notice.kind === 'ok' ? 'is-ok' : 'is-error')} role="status">
            {notice.text}
          </div>
        )}
        <form className="na-stack" onSubmit={save}>
          <div className="na-field">
            <label htmlFor="na-alert-threshold">Spike: email me when this many people are on the site at once</label>
            <input id="na-alert-threshold" inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder="No alert" aria-describedby="na-alert-threshold-hint" />
            <div id="na-alert-threshold-hint" className="na-field-hint">
              At most one email every 6 hours.
            </div>
          </div>
          <div className="na-field">
            <label htmlFor="na-alert-drop">Drop: email me when fewer than this many visitors come in 12 hours</label>
            <input id="na-alert-drop" inputMode="numeric" value={drop} onChange={(e) => setDrop(e.target.value)} placeholder="No alert" aria-describedby="na-alert-drop-hint" />
            <div id="na-alert-drop-hint" className="na-field-hint">
              Checked every 10 minutes; at most one email a day.
            </div>
          </div>
          <label className="na-check-row">
            <input type="checkbox" checked={client && !!site.client_id} disabled={!site.client_id} onChange={(e) => setClient(e.target.checked)} />
            <span>Also email the client's account admins{site.client_id ? '' : ' (link the site to a client first)'}</span>
          </label>
          <div>
            <button className="na-btn na-btn-primary" type="submit">
              Save alerts
            </button>
          </div>
        </form>
    </DialogShell>
  );
}
