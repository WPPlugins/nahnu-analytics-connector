// Site settings › Extra features: what the add-on script records on this site. Nothing changes in
// the snippet: the main script loads the add-on (about 3 KB) when any feature is on.

import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Site } from '../types';
import { href } from '../router';
import { boot } from '../boot';

export const FEATURES: { key: string; label: string; what: string; page: string }[] = [
  { key: 'e', label: 'JavaScript errors', what: 'Errors visitors run into, with the page, browser and the first lines of the stack.', page: 'errors' },
  { key: 'v', label: 'Site speed (Web Vitals)', what: 'How fast pages load and react for real visitors (LCP, INP, CLS, FCP, TTFB).', page: 'speed' },
  { key: 'b', label: 'Button clicks', what: 'Which buttons are clicked, by their text.', page: 'clicks' },
  { key: 'y', label: 'Copied text', what: 'Text visitors copy (up to 100 characters; e-mail addresses and long numbers are hidden, form fields are never read).', page: 'clicks' },
  { key: 'r', label: 'Rage and dead clicks', what: 'Fast repeated clicks on one spot, and clicks on controls that do nothing.', page: 'clicks' },
  { key: 'm', label: 'Click heatmaps', what: 'Where on each page visitors click, and how far down they scroll, drawn over the page by device. Only positions are kept: no text, no field values.', page: 'heatmaps' },
  { key: 'o', label: 'Move and attention maps', what: 'Where the mouse goes on each page, and how long each part of the page stays on screen, drawn over the page by device. Only positions and seconds are kept.', page: 'heatmaps' },
  { key: 'f', label: 'Feedback button', what: 'A small Feedback tab at the side of every page: visitors pick a face, can add a comment, and can point at the part of the page they mean. Only what they choose to send is kept.', page: 'feedback' },
  { key: 's', label: 'Surveys', what: 'Short questions (how likely to recommend, a rating, a choice or a written answer) shown to some visitors on the pages you choose. Each visitor sees a survey once.', page: 'feedback' },
  { key: 'p', label: 'Session recordings', what: 'Visits played back as they happened: pages, scrolls, mouse moves and clicks. Form fields are always hidden, and you can hide all text. Recordings are kept for 30 days by default. A recorder of about 24 KB loads after the page has loaded.', page: 'recordings' },
  { key: 'g', label: 'Feature flags and A/B tests', what: 'Turn parts of the site on for some visitors and compare versions on a goal. Keeps a random id in the browser’s local storage so a visitor keeps their version.', page: 'experiments' },
];

export function ExtraFeatures({ site, onSaved, extra = [] }: { site: Site; onSaved?: (s: Site) => void; extra?: typeof FEATURES }) {
  const [on, setOn] = useState(site.addons ?? '');
  const [saved, setSaved] = useState(site.addons ?? '');
  const [returning, setReturning] = useState(!!site.returning);
  const [savedReturning, setSavedReturning] = useState(!!site.returning);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    setOn(site.addons ?? '');
    setSaved(site.addons ?? '');
    setReturning(!!site.returning);
    setSavedReturning(!!site.returning);
  }, [site.id]);

  const all = [...FEATURES, ...extra];
  const toggle = (k: string) => setOn((v) => (v.includes(k) ? v.replace(k, '') : v + k));
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ addons: string; returning: boolean }>(`sites/${site.id}/addons`, { method: 'PUT', body: { addons: on, returning } });
      setOn(r.addons);
      setSaved(r.addons);
      setReturning(r.returning);
      setSavedReturning(r.returning);
      onSaved?.({ ...site, addons: r.addons, returning: r.returning });
      setMsg({ ok: true, text: 'Saved. It applies from the next page view (sites may cache the setting for up to a minute).' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="na-card na-panel" aria-labelledby="na-xf-h">
      <h2 id="na-xf-h">Extra features</h2>
      <p className="na-muted">
        Turn on more detail for this site. The snippet stays the same: the site’s script loads a small add-on (about 3 KB, under 1 KB more for Heatmaps and about 3 KB more for Feedback and Surveys) only while something here is on. No cookies, and nothing is
        stored about a visitor beyond what the dashboard already keeps.
      </p>
      <p className="na-small na-muted">
        To turn one on or off for every website at once, or for each new website, use <a href={href('/settings/features')}>Settings › Extra features</a>.
      </p>
      <ul className="na-check-list">
        {all.map((f) => (
          <li key={f.key}>
            <label className="na-check-row">
              <input type="checkbox" checked={on.includes(f.key)} onChange={() => toggle(f.key)} />
              <span>
                <strong>{f.label}</strong>
                <span className="na-muted na-small na-block">
                  {f.what}{' '}
                  {saved.includes(f.key) && (
                    <a href={href(`/site/${site.id}/${f.page}`)} className="na-small">
                      See the report
                    </a>
                  )}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <h3 className="na-h3">Visitors and people</h3>
      <ul className="na-check-list">
        <li>
          <label className="na-check-row">
            <input type="checkbox" checked={returning} onChange={(e) => setReturning(e.target.checked)} />
            <span>
              <strong>Recognise returning visitors</strong>
              <span className="na-muted na-small na-block">
                Keeps a visitor’s anonymous id from one day to the next (still no cookies: it comes from the address and browser), so Retention and visitor counts over several days
                follow the same people. Off, ids change every day, which is the most private choice. Applies to new visits.
              </span>
            </span>
          </label>
        </li>
      </ul>
      <details className="na-details">
        <summary>Name signed-in people (identify)</summary>
        <p className="na-small">
          When someone signs in to the website, the site can say who they are. Their visits then show under People on the Sessions page, joined across devices and days. Send
          only what you are allowed to: an account id is enough; a name or e-mail address is optional.
        </p>
        <pre className="na-pre">{`${boot.tracking.js_function}('identify', { p: { id: '42', name: 'Jane Doe' } });`}</pre>
        <p className="na-small na-muted">
          On WordPress with the connector: <code>window.NahnuAnalytics.identify('42', {'{'} name: 'Jane Doe' {'}'})</code>.
        </p>
      </details>
      {msg && (
        <div className={'na-notice ' + (msg.ok ? 'is-ok' : 'is-error')} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </div>
      )}
      <div className="na-actions na-actions-start">
        <button type="button" className="na-btn na-btn-primary" onClick={() => void save()} disabled={busy || (on === saved && returning === savedReturning)}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </section>
  );
}
