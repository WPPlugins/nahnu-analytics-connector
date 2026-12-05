import { useEffect, useRef, useState } from 'react';
import { DialogShell } from '../ui/DialogShell';
import { api } from '../api';
import type { Site } from '../types';

interface Config {
  id: string;
  title: string;
  where: string;
  steps: string[];
  code: string;
  extra?: { where: string; code: string };
}

interface State {
  mode?: string;
  at?: string;
  routes?: { zone: string; id: string; pattern: string }[];
  skipped?: string[];
  worker?: string;
}

interface Info {
  site: { id: string; name: string; domains: string[] };
  paths: { dir: string; script: string; send: string };
  snippet: string;
  hosts: string[];
  state: State;
  cloudflare: { token: boolean; zones: Record<string, { id: string; name: string }>; error: string };
  patterns: string[];
  worker: { name: string; code: string };
  configs: Config[];
}

interface Check {
  script: { ok: boolean; status: number; note: string };
  visit: { ok: boolean; status: number; mode: string; country: string; note: string };
}

/** Hosting choices, in the order shown. */
export const FIRST_PARTY_METHODS = ['cf-route', 'cf-worker', 'nginx', 'apache', 'caddy', 'netlify', 'vercel', 'nextjs', 'express', 'wordpress'];

const LABELS: Record<string, string> = {
  'cf-route': 'Cloudflare, in your account',
  'cf-worker': 'Cloudflare, in the client’s own account',
  wordpress: 'WordPress',
  nginx: 'Nginx',
  apache: 'Apache',
  caddy: 'Caddy',
  netlify: 'Netlify',
  vercel: 'Vercel',
  nextjs: 'Next.js',
  express: 'Node.js / Express',
};

const MODE_TEXT: Record<string, string> = {
  route: 'Cloudflare route in your account',
  worker: 'proxy Worker in the client’s Cloudflare account',
  'cloudflare-worker': 'proxy Worker in the client’s Cloudflare account (pasted)',
};

function Copy({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="na-btn na-btn-sm"
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        } catch {
          // Clipboard blocked (http, or permission): leave the text on screen to select by hand.
        }
      }}
    >
      {done ? 'Copied' : label}
    </button>
  );
}

function CodeBlock({ title, code }: { title: string; code: string }) {
  return (
    <div className="na-fp-code">
      <div className="na-fp-code-head">
        <code>{title}</code>
        <Copy text={code} />
      </div>
      <pre className="na-code" tabIndex={0}>
        {code}
      </pre>
    </div>
  );
}

/** Serve a site's script and visits from the client's own domain, past ad blockers. */
export function FirstPartyButton({ site, label = 'Own domain', inline, only, exclude = [] }: { site: Site; label?: string; inline?: boolean; only?: string; exclude?: string[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [method, setMethod] = useState('');
  const [token, setToken] = useState('');
  const [clientToken, setClientToken] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [host, setHost] = useState('');
  const [check, setCheck] = useState<Check | null>(null);

  const load = async () => {
    const r = await api<Info>(`sites/${site.id}/first-party`);
    setInfo(r);
    setHost((h) => h || r.hosts.find((x) => x.startsWith('www.')) || r.hosts[0] || '');
    return r;
  };

  const open = async () => {
    setError('');
    setCheck(null);
    dialog.current?.showModal();
    try {
      const r = await load();
      const st = r.state.mode;
      const guess =
        st === 'route' ? 'cf-route' : st === 'worker' || st === 'cloudflare-worker' ? 'cf-worker' : st && FIRST_PARTY_METHODS.includes(st) ? st : Object.keys(r.cloudflare.zones).length ? 'cf-route' : '';
      // Never override a choice made while the details were loading.
      setMethod((m) => m || only || (exclude.includes(guess) ? '' : guess));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // On the settings page the panel is always open.
  useEffect(() => {
    if (inline) void open();
  }, [inline, site.id]);

  const act = async (name: string, fn: () => Promise<unknown>) => {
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

  const runCheck = async () => {
    setBusy('check');
    setError('');
    setCheck(null);
    try {
      setCheck(await api<Check>(`sites/${site.id}/first-party/check`, { method: 'POST', body: { host } }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const state = info?.state ?? {};
  const detected = info ? Object.keys(info.cloudflare.zones) : [];
  const config = info?.configs.find((c) => c.id === method);
  const on = Boolean(state.mode);

  const visitText = (c: Check['visit']) => {
    if (c.mode === 'signed') return `Visits arrive signed${c.country ? `, country ${c.country}` : ''}. Unique visitors and countries will be right.`;
    if (c.mode === 'direct') return `Visits reach the edge directly${c.country ? `, country ${c.country}` : ''}.`;
    if (c.mode === 'forwarded') return `Visits arrive through the website’s own Cloudflare Worker${c.country ? `, country ${c.country}` : ''}, with Cloudflare’s region and city.`;
    if (c.mode === 'unsigned') return 'Visits arrive, but without this site’s secret: check the whole config was pasted. They are counted, but every visitor looks like the proxy server.';
    if (c.mode === 'domain-not-listed') return 'Visits arrive, but this domain is not one of the site’s domains. Add it to the site first.';
    if (c.mode === 'unknown-site') return 'Visits arrive with an unknown site key.';
    return c.note || (c.status ? `Visits did not get through (HTTP ${c.status}).` : 'Visits did not get through.');
  };

  return (
    <DialogShell inline={inline} dialog={dialog} id={`na-fp-title-${site.id}`} wide title={<>Serve {site.name} from its own domain</>} inlineTitle={only === 'cf-route' ? 'Set up: domain in your Cloudflare account' : 'Other ways to serve from the website’s own domain'} trigger={(
        <>
          <button className="na-btn" type="button" onClick={open}>
          {label}
        </button>
        </>
      )}>
        <p className="na-muted">
          The script and the visits go through the client’s own domain instead of your tracking domain, so browsers and ad blockers see only the site itself and far fewer visits are missed.
        </p>
        {error && (
          <div className="na-notice is-error" role="alert">
            {error}
          </div>
        )}
        {!info && !error && <p className="na-muted">Loading…</p>}
        {info && (
          <div className="na-stack">
            {on && (
              <div className="na-notice is-ok" role="status">
                On: {MODE_TEXT[state.mode ?? ''] ?? `set up by hand (${LABELS[state.mode ?? ''] ?? state.mode})`}
                {state.at ? `, since ${new Date(state.at).toLocaleDateString()}` : ''}.
              </div>
            )}

            {!only && <div className="na-field">
              <label htmlFor={`na-fp-method-${site.id}`}>Where is {info.site.domains[0] ?? 'the site'} hosted?</label>
              <select id={`na-fp-method-${site.id}`} value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="">Choose…</option>
                {FIRST_PARTY_METHODS.filter((m) => !exclude.includes(m)).map((m) => (
                  <option key={m} value={m}>
                    {LABELS[m]}
                    {m === 'cf-route' && detected.length ? ' (found)' : ''}
                  </option>
                ))}
              </select>
              <div className="na-field-hint">No server or hosting control (Squarespace, Wix, Webflow, Shopify)? Keep the normal snippet, or move the domain’s DNS to Cloudflare and use a Cloudflare option.</div>
            </div>}

            {method === 'cf-route' && (
              <section className="na-card na-stack" aria-label="Cloudflare in your account">
                {state.mode === 'route' ? (
                  <p>
                    Your edge Worker answers <code>{info.paths.dir}/*</code> on the site’s domain; the rest of the site is untouched. Visitor addresses and countries come straight from Cloudflare.
                  </p>
                ) : detected.length > 0 ? (
                  <p>
                    Found in your Cloudflare account: {detected.join(', ')}. A route sends only{' '}
                    <code>{info.paths.dir}/*</code> on {detected.length === 1 ? 'that domain' : 'those domains'} to your edge Worker; the rest of the site is untouched. Visitor addresses and countries
                    come straight from Cloudflare.
                  </p>
                ) : (
                  <p className="na-muted">
                    None of this site’s domains were found in your Cloudflare account{info.cloudflare.token ? '' : ' (no Cloudflare token is stored, so they could not be looked up)'}. If the domain is
                    in the client’s own account, choose that option instead.
                  </p>
                )}
                <p className="na-muted na-small">The domain’s DNS records must be proxied (orange cloud) for the route to run.</p>
                {!info.cloudflare.token && (
                  <div className="na-field">
                    <label htmlFor={`na-fp-token-${site.id}`}>Your Cloudflare token</label>
                    <input id={`na-fp-token-${site.id}`} type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
                    <div className="na-field-hint">The one from setup. It is used for this change only and not stored.</div>
                  </div>
                )}
                {state.mode === 'route' ? (
                  <>
                    <ul className="na-plain-list">
                      {(state.routes ?? []).map((r) => (
                        <li key={r.id}>
                          Route <code>{r.pattern}</code>
                        </li>
                      ))}
                    </ul>
                    {(state.skipped ?? []).length > 0 && <p className="na-muted na-small">Not in your account, so not routed: {state.skipped!.join(', ')}.</p>}
                    <div className="na-actions">
                      <button className="na-btn" type="button" disabled={!!busy} onClick={() => act('off', () => api(`sites/${site.id}/first-party/route`, { method: 'DELETE', body: { token } }))}>
                        {busy === 'off' ? 'Turning off…' : 'Turn off'}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="na-actions">
                    <button
                      className="na-btn na-btn-primary"
                      type="button"
                      disabled={!!busy || (!info.cloudflare.token && !token) || (on && state.mode !== 'route')}
                      onClick={() => act('on', () => api(`sites/${site.id}/first-party/route`, { method: 'POST', body: { token } }))}
                    >
                      {busy === 'on' ? 'Adding the route…' : 'Turn on'}
                    </button>
                  </div>
                )}
              </section>
            )}

            {method === 'cf-worker' && (
              <section className="na-card na-stack" aria-label="Cloudflare in the client’s account">
                <p>
                  A small Worker on the client’s Cloudflare domain answers {info.paths.dir}/* and passes visits on with the visitor’s address and Cloudflare’s own country, region and city. The
                  code is the same for every website (no secret): paste it once in each Cloudflare account and add a route per website.
                </p>
                {state.mode === 'worker' ? (
                  <>
                    <p>
                      Deployed as <code>{state.worker}</code>
                      {(state.routes ?? []).length ? (
                        <>
                          {' '}
                          on <code>{(state.routes ?? []).map((r) => r.pattern).join(', ')}</code>
                        </>
                      ) : null}
                      .
                    </p>
                    <div className="na-field">
                      <label htmlFor={`na-fp-ctoken-${site.id}`}>Client’s Cloudflare token (to remove it)</label>
                      <input id={`na-fp-ctoken-${site.id}`} type="password" value={clientToken} onChange={(e) => setClientToken(e.target.value)} autoComplete="off" />
                    </div>
                    <div className="na-actions">
                      <button className="na-btn" type="button" disabled={!!busy || !clientToken} onClick={() => act('off', () => api(`sites/${site.id}/first-party/worker`, { method: 'DELETE', body: { token: clientToken } }))}>
                        {busy === 'off' ? 'Removing…' : 'Remove the Worker and route'}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <h3>Deploy it for them</h3>
                    <div className="na-field">
                      <label htmlFor={`na-fp-ctoken-${site.id}`}>A Cloudflare API token from the client’s account</label>
                      <input id={`na-fp-ctoken-${site.id}`} type="password" value={clientToken} onChange={(e) => setClientToken(e.target.value)} autoComplete="off" />
                      <div className="na-field-hint">
                        Permissions: Account › Workers Scripts › Edit, Zone › Workers Routes › Edit and Zone › Zone › Read, for their domain. Used once, never stored; they can delete it afterwards.
                      </div>
                    </div>
                    <div className="na-actions">
                      <button className="na-btn na-btn-primary" type="button" disabled={!!busy || !clientToken} onClick={() => act('deploy', () => api(`sites/${site.id}/first-party/worker`, { method: 'POST', body: { token: clientToken } }))}>
                        {busy === 'deploy' ? 'Deploying…' : 'Deploy Worker and route'}
                      </button>
                    </div>
                    <h3>Or paste it yourself</h3>
                    <ol className="na-howto">
                      <li>In their Cloudflare dashboard: Workers & Pages › Create › Worker. Name it {info.worker.name}, deploy, then Edit code and replace everything with the code below.</li>
                      <li>
                        In the Worker’s Settings › Domains & Routes, add the route{info.patterns.length > 1 ? 's' : ''} <code>{info.patterns.join(', ')}</code> on their zone.
                      </li>
                      <li>Use the snippet below on the site, then check.</li>
                    </ol>
                    <CodeBlock title="Worker code" code={info.worker.code} />
                    <div className="na-actions">
                      <button className="na-btn" type="button" disabled={!!busy} onClick={() => act('mark', () => api(`sites/${site.id}/first-party/mark`, { method: 'POST', body: { mode: 'cloudflare-worker' } }))}>
                        I’ve added it
                      </button>
                    </div>
                  </>
                )}
              </section>
            )}

            {method === 'wordpress' && (
              <section className="na-card" aria-label="WordPress">
                <p>
                  On WordPress, the connector plugin does this by itself: paste this site’s connection code under Settings › Site stats on the site and tick <strong>Serve from this site</strong>. No
                  snippet to change.
                </p>
              </section>
            )}

            {config && (
              <section className="na-card na-stack" aria-label={config.title}>
                <ol className="na-howto">
                  {config.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                  <li>Use the snippet below on the site, then check.</li>
                </ol>
                <CodeBlock title={config.where} code={config.code} />
                {config.extra && <CodeBlock title={config.extra.where} code={config.extra.code} />}
                <div className="na-actions">
                  <button className="na-btn" type="button" disabled={!!busy} onClick={() => act('mark', () => api(`sites/${site.id}/first-party/mark`, { method: 'POST', body: { mode: config.id } }))}>
                    I’ve added it
                  </button>
                </div>
              </section>
            )}

            {method && method !== 'wordpress' && (
              <>
                <section className="na-stack" aria-label="Snippet">
                  <h3>Snippet for the site</h3>
                  <p className="na-muted na-small">Replace the old snippet with this one once the domain answers. Both paths are relative, so it works on every address of the site.</p>
                  <div className="na-inline-form">
                    <code className="na-share-url na-grow">{info.snippet}</code>
                    <Copy text={info.snippet} label="Copy snippet" />
                  </div>
                </section>

                <section className="na-stack" aria-label="Check">
                  <h3>Check</h3>
                  <div className="na-inline-form">
                    <label className="na-sr" htmlFor={`na-fp-host-${site.id}`}>
                      Domain to check
                    </label>
                    <select id={`na-fp-host-${site.id}`} className="na-select-sm" value={host} onChange={(e) => setHost(e.target.value)}>
                      {info.hosts.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                    <button className="na-btn" type="button" disabled={!!busy || !host} onClick={runCheck}>
                      {busy === 'check' ? 'Checking…' : 'Check'}
                    </button>
                  </div>
                  {check && (
                    <ul className="na-fp-results" role="status">
                      <li className={check.script.ok ? 'is-ok' : 'is-bad'}>
                        <span aria-hidden="true">{check.script.ok ? '✓' : '✗'}</span>{' '}
                        {check.script.ok
                          ? 'The script loads from the site’s domain.'
                          : check.script.note || (check.script.status ? `The script did not load (HTTP ${check.script.status}).` : 'The script did not load.')}
                      </li>
                      <li className={check.visit.ok ? 'is-ok' : 'is-bad'}>
                        <span aria-hidden="true">{check.visit.ok ? '✓' : '✗'}</span> {visitText(check.visit)}
                      </li>
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        )}
    </DialogShell>
  );
}
