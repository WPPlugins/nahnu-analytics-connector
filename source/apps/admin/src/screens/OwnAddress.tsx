import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { boot } from '../boot';
import { blockedWord } from './ways';
import type { Site } from '../types';

interface AddressState {
  mode: string;
  hostname?: string;
  fallback?: string;
  live?: boolean;
  step?: 'dns' | 'certificate' | 'live' | 'unknown';
  problem?: string;
  snippet?: string;
}

/**
 * A tracking address on the client's own domain (stats.clientsite.com), with Cloudflare for SaaS:
 * the client adds one CNAME, Cloudflare issues the certificate, and visits come straight from the
 * browser, with Cloudflare's own location and on an address ad blockers rarely list.
 */
export function OwnAddress({ site }: { site: Site }) {
  const [s, setS] = useState<AddressState | null>(null);
  const [host, setHost] = useState('go.' + (site.domains[0] ?? 'example.com').replace(/^www\./, ''));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const base = `sites/${site.id}/first-party/hostname`;

  const load = () =>
    api<AddressState>(base)
      .then(setS)
      .catch((e: Error) => setError(e.message));
  useEffect(() => {
    void load();
  }, [site.id]);

  const run = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const start = (e: FormEvent) => {
    e.preventDefault();
    void run('start', () => api(base, { method: 'POST', body: { hostname: host.trim() } }));
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      /* select by hand */
    }
  };

  const on = s?.mode === 'hostname';
  const root = (site.domains[0] ?? 'example.com').replace(/^www\./, '');
  const sub = host.trim().toLowerCase().endsWith('.' + root) ? host.trim().toLowerCase().slice(0, -(root.length + 1)) : host.split('.')[0];
  const bad = blockedWord(sub);
  const name = on ? (s!.hostname ?? '').split('.')[0] : '';
  return (
    <section className="na-card na-panel na-stack" aria-labelledby="na-own-title">
      <div className="na-row-between">
        <h2 id="na-own-title">Tracking address on the client’s domain</h2>
        {on && <span className={'na-status' + (s!.live ? ' is-good' : '')}>{s!.live ? 'Live' : s!.step === 'certificate' ? 'Issuing certificate' : 'Waiting for DNS'}</span>}
      </div>
      <p className="na-muted">
        The script and visits use a subdomain of the client’s own domain that you choose, such as <code>go.{root}</code>. Visits come straight from the browser to Cloudflare, so locations are
        Cloudflare’s own. The client adds one DNS record and Cloudflare issues the certificate.
        {boot.isAdmin && (
          <>
            {' '}
            Uses Cloudflare for SaaS, a paid Cloudflare add-on: Cloudflare asks for a payment method to turn it on, includes the first 100 custom hostnames, then charges $0.10 a month for each one.{' '}
            <a href="https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/" target="_blank" rel="noreferrer">
              See Cloudflare’s pricing
            </a>{' '}
            and{' '}
            <a href="https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/enable/" target="_blank" rel="noreferrer">
              how to turn it on
            </a>
            . Your token needs Zone › SSL and Certificates › Edit.
          </>
        )}
      </p>
      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      {s && !on && (
        <form className="na-inline-form" onSubmit={start}>
          <div className="na-field">
            <label htmlFor="na-own-host">Address</label>
            <input id="na-own-host" value={host} onChange={(e) => setHost(e.target.value)} autoComplete="off" spellCheck={false} aria-invalid={!!bad} aria-describedby="na-own-host-hint" />
            <div className="na-field-hint" id="na-own-host-hint">
              {bad ? (
                <span className="na-text-bad">
                  Ad blockers block addresses with “{bad}” in them. Try {['go', 'hello', 'link'].map((w) => `${w}.${root}`).join(', ')}.
                </span>
              ) : (
                'Any neutral name works. Avoid words like stats, analytics or track.'
              )}
            </div>
          </div>
          <button className="na-btn na-btn-primary" type="submit" disabled={!!busy || !host.trim() || !!bad}>
            {busy === 'start' ? 'Setting up…' : 'Set up'}
          </button>
        </form>
      )}
      {on && (
        <>
          {!s!.live && (
            <div className="na-stack">
              <p>
                <strong>Ask the client to add this DNS record</strong> at their domain registrar or DNS host:
              </p>
              <table className="na-table na-dns">
                <thead>
                  <tr>
                    <th scope="col">Type</th>
                    <th scope="col">Name</th>
                    <th scope="col">Target</th>
                    <th scope="col">
                      <span className="na-sr">Copy</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>CNAME</td>
                    <td>
                      <code>{name}</code>
                    </td>
                    <td>
                      <code>{s!.fallback}</code>
                    </td>
                    <td>
                      <button className="na-btn na-btn-sm" type="button" onClick={() => copy(s!.fallback ?? '', 'target')}>
                        {copied === 'target' ? 'Copied' : 'Copy target'}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="na-muted na-small">
                If their DNS is on Cloudflare too, the record must be “DNS only” (grey cloud). Then Cloudflare checks it and issues the certificate, usually within minutes.
                {s!.problem ? ` Cloudflare says: ${s!.problem}` : ''}
              </p>
            </div>
          )}
          {s!.snippet && (
            <div className="na-stack">
              <p>
                <strong>{s!.live ? 'Use this snippet' : 'Once it is live, use this snippet'}</strong> on the website instead of the usual one:
              </p>
              <pre className="na-code">
                <code>{s!.snippet}</code>
              </pre>
            </div>
          )}
          <div className="na-actions na-actions-start">
            {s!.snippet && (
              <button className="na-btn na-btn-sm" type="button" onClick={() => copy(s!.snippet ?? '', 'snippet')}>
                {copied === 'snippet' ? 'Copied' : 'Copy snippet'}
              </button>
            )}
            {!s!.live && (
              <button className="na-btn na-btn-sm" type="button" disabled={!!busy} onClick={() => run('check', async () => undefined)}>
                {busy === 'check' ? 'Checking…' : 'Check again'}
              </button>
            )}
            <button
              className="na-btn na-btn-sm na-btn-danger"
              type="button"
              disabled={!!busy}
              onClick={() => window.confirm(`Stop using ${s!.hostname}? Websites with its snippet stop counting until they use the usual one again.`) && run('stop', () => api(base, { method: 'DELETE' }))}
            >
              Stop using this address
            </button>
          </div>
        </>
      )}
    </section>
  );
}
