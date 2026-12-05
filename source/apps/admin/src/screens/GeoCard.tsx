import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../api';

export type OnlineName = 'freeipapi' | 'ip2location' | 'ipapi';

export interface GeoStatus {
  maxmind: { account: string; key_hint: string; updated: string; bytes: number; build: string; error: string; released?: string } | null;
  online?: { service: 'maxmind' | OnlineName; server: string; key_hint: string } | null;
  edge: {
    meta: { build: string; updated: string; bytes: number } | null;
    service: { loaded?: boolean; type?: string; error?: string } | null;
    bound: boolean;
    online?: { service: string; server: string; paid: boolean; cached: number; last?: { at: number; host: string; result: string } | null; used?: { month: number; last: number } | null };
  } | null;
}

/** Whether any lookup (online service or database) is set up for visits Cloudflare cannot place. */
export const geoOn = (g: GeoStatus | null) => (!!g?.edge?.meta && !!g.maxmind?.build) || (!!g?.edge?.online?.service && g.edge.online.service !== 'maxmind');

export const ONLINE: Record<OnlineName, { name: string; url: string; free: string; paid: string; signup: string; keyName: string }> = {
  ip2location: {
    name: 'ip2location.io',
    url: 'https://www.ip2location.io',
    free: 'Free: 50,000 lookups a month with a free API key (1,000 a day without one).',
    paid: 'Paid from $49 a month for 150,000.',
    signup: 'https://www.ip2location.io/sign-up',
    keyName: 'ip2location.io API key',
  },
  ipapi: {
    name: 'ipapi.co',
    url: 'https://ipapi.co',
    free: 'Free: 1,000 lookups a day without an API key.',
    paid: 'Paid from $15 a month for 60,000.',
    signup: 'https://ipapi.co/pricing/',
    keyName: 'ipapi.co API key',
  },
  freeipapi: {
    name: 'freeipapi.com',
    url: 'https://freeipapi.com',
    free: 'Free: 60 lookups a minute on a shared server.',
    paid: 'Paid plans add an API key and a regional server.',
    signup: 'https://freeipapi.com',
    keyName: 'freeipapi.com API key',
  },
};

const OUTCOME: Record<string, string> = {
  answered: 'answered',
  cached: 'answered from the cache',
  empty: 'had no record for that address (the database answered instead)',
  'rate-limited': 'was over its free limit (the database answered instead)',
  paused: 'is paused after an error',
  timeout: 'did not answer in time',
};

/**
 * Visitor location: how visits get a region and city, in the order they are tried, with the setup for
 * each. 1. Cloudflare (always, free). 2. An online lookup. 3. MaxMind's database.
 */
export function GeoCard() {
  const [geo, setGeo] = useState<GeoStatus | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api<GeoStatus>('settings/geo')
      .then(setGeo)
      .catch((e: Error) => setMsg({ kind: 'error', text: e.message }));
  }, []);
  // Opened from a site's "Turn it on in Data & API" link.
  useEffect(() => {
    if (geo && window.location.hash.includes('focus=city-lookup')) document.getElementById('city-lookup')?.scrollIntoView({ block: 'start' });
  }, [!!geo]);

  const onlineOn = !!geo?.online?.service && geo.online.service !== 'maxmind';
  const dbOn = !!geo?.maxmind?.build;
  const saved = (g: GeoStatus, text: string) => {
    setGeo(g);
    setMsg({ kind: 'ok', text });
  };
  const failed = (text: string) => setMsg({ kind: 'error', text });

  return (
    <section className="na-card" aria-labelledby="na-geo-title" id="city-lookup">
      <div className="na-card-head">
        <h2 id="na-geo-title">Visitor location</h2>
        <span className="na-status is-good">On</span>
      </div>
      <p className="na-muted">
        Every visit gets a country, region and city. Cloudflare places most of them for free; the two optional steps below cover the rest. Each step is only asked when the one before it had no answer.
      </p>
      {msg && (
        <div className={'na-notice ' + (msg.kind === 'ok' ? 'is-ok' : 'is-error')} role={msg.kind === 'ok' ? 'status' : 'alert'}>
          {msg.text}
        </div>
      )}
      <ol className="na-geo-steps">
        <Step n={1} title="Cloudflare" state="on" note="Always on · free · private">
          <p className="na-muted na-small">
            Cloudflare knows where each connection comes from. Visits that reach the tracking domain directly are placed at once. Visits that go through a website’s own server (the connector, a proxy, a Worker on the
            client’s domain) are placed too: the tracker script asks the tracking domain once per session for a signed <em>place ticket</em> with Cloudflare’s place for that browser, and sends it with every visit. No
            address is looked up anywhere.
          </p>
          <p className="na-muted na-small">Only visits whose browser could not reach the tracking domain (an ad blocker) or that arrive from an unusual proxy go on to step 2.</p>
        </Step>
        <Step n={2} title="Online lookup" state={onlineOn ? 'on' : 'off'} note={onlineOn ? ONLINE[geo!.online!.service as OnlineName].name + (geo?.online?.key_hint ? ' · with API key' : ' · free') : 'Optional'}>
          <OnlineService geo={geo} onSaved={saved} onError={failed} />
        </Step>
        <Step n={3} title="MaxMind database" state={dbOn ? 'on' : 'off'} note={dbOn ? 'GeoLite2 City · in your Cloudflare account' : 'Optional'}>
          <Database geo={geo} onSaved={saved} onError={failed} />
        </Step>
      </ol>
    </section>
  );
}

function Step({ n, title, state, note, children }: { n: number; title: string; state: 'on' | 'off'; note: string; children: ReactNode }) {
  return (
    <li className={'na-geo-step' + (state === 'on' ? ' is-on' : '')}>
      <div className="na-geo-step-head">
        <span className="na-geo-step-n" aria-hidden="true">
          {n}
        </span>
        <h3>{title}</h3>
        <span className={'na-status' + (state === 'on' ? ' is-good' : '')}>{state === 'on' ? 'On' : 'Off'}</span>
        <span className="na-muted na-small na-geo-step-note">{note}</span>
      </div>
      <div className="na-geo-step-body">{children}</div>
    </li>
  );
}

/** Step 2: none, ip2location.io, ipapi.co or freeipapi.com, with an optional API key (kept per service). */
function OnlineService({ geo, onSaved, onError }: { geo: GeoStatus | null; onSaved: (g: GeoStatus, text: string) => void; onError: (text: string) => void }) {
  const o = geo?.online;
  const [service, setService] = useState<'maxmind' | OnlineName>(o?.service ?? 'maxmind');
  const [key, setKey] = useState('');
  const [server, setServer] = useState(o?.server || 'us');
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  // Follow the saved choice when it arrives or changes, unless the person already picked one.
  useEffect(() => {
    if (!o || touched) return;
    setService(o.service);
    setServer(o.server || 'us');
  }, [o?.service, o?.server]);
  const choose = (name: 'maxmind' | OnlineName) => {
    setTouched(true);
    setService(name);
  };

  // The saved key belongs to the saved service; a different choice starts without one.
  const savedHint = o && o.service === service ? o.key_hint : '';

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const g = await api<GeoStatus>('settings/geo/online', { method: 'POST', body: { service, key: service === 'maxmind' ? '' : key, server } });
      setKey('');
      setTouched(false);
      onSaved(g, service === 'maxmind' ? 'Online lookups are off. Visits Cloudflare cannot place use the database.' : `Visits Cloudflare cannot place are looked up at ${ONLINE[service].name}.`);
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const forgetKey = async () => {
    setBusy(true);
    try {
      onSaved(await api<GeoStatus>('settings/geo/online', { method: 'DELETE' }), 'The API key was forgotten; the free limit applies.');
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const live = geo?.edge?.online;
  const last = live?.last;
  return (
    <form className="na-stack" onSubmit={save} aria-label="Online lookup">
      <p className="na-muted na-small">
        A backup only: it is asked about a visitor’s address only when Cloudflare named neither a region nor a city for the visit (directly, through the connector or with the browser’s place ticket). Mention it in your
        privacy policy. Answers are cached for 30 days per address block, so most of those visits need no request either. When the service has no answer or is over its limit, step 3 answers.
      </p>
      <div className="na-choice-list" role="radiogroup" aria-label="Online lookup service">
        <label className={'na-choice' + (service === 'maxmind' ? ' is-on' : '')}>
          <input type="radio" name="na-geo-svc" checked={service === 'maxmind'} onChange={() => choose('maxmind')} />
          <span>
            <strong>Off</strong>
            <small>No address leaves your Cloudflare account. Visits Cloudflare cannot place use the database (step 3), or are counted without a region.</small>
          </span>
        </label>
        {(Object.keys(ONLINE) as OnlineName[]).map((name) => (
          <label key={name} className={'na-choice' + (service === name ? ' is-on' : '')}>
            <input type="radio" name="na-geo-svc" checked={service === name} onChange={() => choose(name)} />
            <span>
              <strong>{ONLINE[name].name}</strong>
              <small>
                {ONLINE[name].free} {ONLINE[name].paid}
              </small>
            </span>
          </label>
        ))}
      </div>
      {service !== 'maxmind' && (
        <div className="na-form-grid">
          <div className="na-field">
            <label htmlFor="na-online-key">{ONLINE[service].keyName}</label>
            <input
              id="na-online-key"
              type="password"
              className="is-mono"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={savedHint ? `Saved, ends in ${savedHint}` : service === 'ip2location' ? 'Optional, but lifts the limit to 50,000 a month' : service === 'ipapi' ? 'Optional: a paid plan’s key lifts the daily limit' : 'Only for a paid plan'}
              autoComplete="off"
            />
            <p className="na-muted na-small">
              <a href={ONLINE[service].signup} target="_blank" rel="noreferrer">
                Get a key at {ONLINE[service].name}
              </a>
              {savedHint && (
                <>
                  {' · '}
                  <button type="button" className="na-link-btn" disabled={busy} onClick={() => void forgetKey()}>
                    Forget the saved key
                  </button>
                </>
              )}
            </p>
          </div>
          {service === 'freeipapi' && (
            <div className="na-field">
              <label htmlFor="na-fip-server">Server (paid plan)</label>
              <select id="na-fip-server" value={server} onChange={(e) => setServer(e.target.value)}>
                <option value="us">United States</option>
                <option value="de">Germany</option>
                <option value="sgp">Singapore</option>
                <option value="au">Australia</option>
              </select>
            </div>
          )}
        </div>
      )}
      {live && live.service !== 'maxmind' && (
        <p className="na-small na-muted">
          {live.used ? `${live.used.month.toLocaleString()} requests to ${ONLINE[live.service as OnlineName]?.name ?? live.service} this month (${live.used.last.toLocaleString()} last month). ` : ''}
          {live.cached.toLocaleString()} address blocks cached.
          {last ? ` Last request (${new Date(last.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}): ${last.host} ${OUTCOME[last.result] ?? last.result}.` : ' No request yet since the platform started.'}
        </p>
      )}
      <div className="na-actions na-actions-start">
        <button className="na-btn na-btn-primary" type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}

/** Step 3: MaxMind GeoLite2 City, copied into the agency's own Cloudflare account. */
function Database({ geo, onSaved, onError }: { geo: GeoStatus | null; onSaved: (g: GeoStatus, text: string) => void; onError: (text: string) => void }) {
  const m = geo?.maxmind;
  const [account, setAccount] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => setAccount(m?.account ?? ''), [m?.account]);

  const act = async (name: string, fn: () => Promise<GeoStatus>, ok: string) => {
    setBusy(name);
    try {
      onSaved(await fn(), ok);
      setKey('');
      setOpen(false);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void act('save', () => api<GeoStatus>('settings/geo', { method: 'POST', body: { account, key } }), 'Saved and downloaded. The database answers within ten minutes.');
  };
  const mb = (n: number) => `${Math.round(n / 1048576)} MB`;
  const when = (d: string) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const showForm = open || !m?.account;

  return (
    <div className="na-stack">
      <p className="na-muted na-small">
        MaxMind’s free GeoLite2 City database is copied into your Cloudflare account and refreshed weekly; addresses are looked up there and never sent anywhere. Databases place home and mobile addresses less exactly than
        the steps above (often at the carrier’s hub), so this is the last resort. It also brings the network database used to leave out cloud-server traffic.
      </p>
      {m?.error && (
        <div className="na-notice is-error" role="alert">
          Last download failed: {m.error}
        </div>
      )}
      {m?.build && (
        <dl className="na-deflist">
          <div>
            <dt>Database</dt>
            <dd>GeoLite2 City · {mb(m.bytes)}</dd>
          </div>
          <div>
            <dt>MaxMind release</dt>
            <dd>{m.released ? new Date(m.released + 'T12:00:00Z').toLocaleDateString(undefined, { dateStyle: 'medium' }) : 'Shown after the next download'}</dd>
          </div>
          <div>
            <dt>Last downloaded</dt>
            <dd>{when(m.updated)} · checked weekly</dd>
          </div>
          <div>
            <dt>Lookups</dt>
            <dd>{geo?.edge?.service?.loaded ? 'Running' : geo?.edge?.bound ? 'Ready (starts with the next visit)' : 'Update the platform to start them'}</dd>
          </div>
        </dl>
      )}
      {!m?.account && (
        <ol className="na-howto">
          <li>
            Create a free account at{' '}
            <a href="https://www.maxmind.com/en/geolite2/signup" target="_blank" rel="noreferrer">
              maxmind.com/en/geolite2/signup
            </a>
            .
          </li>
          <li>In your MaxMind account, open Manage license keys and generate a key.</li>
          <li>Paste your account ID and the key here.</li>
        </ol>
      )}
      <form className="na-stack" onSubmit={save}>
        {showForm && (
          <div className="na-grid">
            <div className="na-field">
              <label htmlFor="na-mm-account">MaxMind account ID</label>
              <input id="na-mm-account" inputMode="numeric" value={account} onChange={(e) => setAccount(e.target.value)} autoComplete="off" />
            </div>
            <div className="na-field">
              <label htmlFor="na-mm-key">Licence key</label>
              <input id="na-mm-key" type="password" className="is-mono" value={key} onChange={(e) => setKey(e.target.value)} placeholder={m?.key_hint ? `Saved, ends in ${m.key_hint}` : ''} autoComplete="off" />
            </div>
          </div>
        )}
        <div className="na-actions na-actions-start">
          {showForm ? (
            <button className="na-btn na-btn-primary" type="submit" disabled={!!busy || !account.trim() || (!key.trim() && !m?.key_hint)}>
              {busy === 'save' ? 'Downloading… (up to a minute)' : m?.account ? 'Save and download' : 'Turn on'}
            </button>
          ) : (
            <button className="na-btn" type="button" onClick={() => setOpen(true)}>
              Change account or key
            </button>
          )}
          {m?.account && (
            <>
              <button className="na-btn" type="button" disabled={!!busy} onClick={() => act('refresh', () => api<GeoStatus>('settings/geo/refresh', { method: 'POST' }), 'Downloaded the latest database.')}>
                {busy === 'refresh' ? 'Downloading…' : 'Download now'}
              </button>
              <button
                className="na-btn na-btn-danger"
                type="button"
                disabled={!!busy}
                onClick={() => window.confirm('Turn off the database and remove it from Cloudflare?') && act('remove', () => api<GeoStatus>('settings/geo', { method: 'DELETE' }), 'The database was removed.')}
              >
                Turn off
              </button>
            </>
          )}
        </div>
      </form>
      {m?.build && (
        <p className="na-muted na-small">
          This product includes GeoLite2 data created by MaxMind, available from{' '}
          <a href="https://www.maxmind.com" target="_blank" rel="noreferrer">
            maxmind.com
          </a>
          .
        </p>
      )}
    </div>
  );
}
