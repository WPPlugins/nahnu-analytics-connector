import { useEffect, useRef, useState } from 'react';
import { DialogShell } from '../ui/DialogShell';
import { api as adminApi } from '../api';
import { href } from '../router';
import type { Site } from '../types';

interface Link {
  gsc: string;
  ga4: string;
  /** The connected Google account each is read with ('agency' in the portal: linked by the agency). */
  gsc_account: string;
  ga4_account: string;
  import: { status?: string; from?: string; to?: string; cursor?: string; days?: number; error?: string };
  /** Bing Webmaster Tools: the site's address there and the key that reads it ('agency' in the portal). */
  bing: string;
  bing_key: string;
  /** Words for searches of the business itself ('' = guessed from its name and domain). */
  brand: string;
}
interface BingKey {
  id: string;
  label: string;
  client: string;
}
interface BingSite {
  siteUrl: string;
  key: string;
  label: string;
}
interface Account {
  id: string;
  email: string;
  client: string;
}
interface GscSite {
  siteUrl: string;
  account: string;
  email: string;
}
interface Ga4Property {
  id: string;
  name: string;
  account: string;
  googleAccount: string;
  email: string;
}

/** Where the dialog reads and writes: wp-admin (every account) or the portal (the client's own). */
export interface GoogleApi {
  site: (id: string) => string;
  gsc: string;
  ga4: string;
  /** Portal only: connect and disconnect the client's own Google accounts. */
  connect?: string;
  disconnect?: string;
  /** The REST caller (the portal has its own). */
  call?: typeof adminApi;
  /** Bing sites the keys see; portal only: adding the client's own key. */
  bingSites?: string;
  bingKeys?: string;
}

export const ADMIN_GOOGLE: GoogleApi = { site: (id) => `sites/${id}/google`, gsc: 'google/search-console', ga4: 'google/analytics', bingSites: 'bing/sites' };

/** Link a site to Search Console and GA4 (through any connected Google account), and import GA4 history. */
/** hideWhenLinked: no button once the site is linked to Google (Search Console or Analytics) and to Bing (when Bing is offered). */
export function GoogleButton({ site, inline, paths = ADMIN_GOOGLE, hideWhenLinked }: { site: Site; inline?: boolean; paths?: GoogleApi; hideWhenLinked?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [link, setLink] = useState<Link | null>(null);
  const [gscSites, setGscSites] = useState<GscSite[]>([]);
  const [props, setProps] = useState<Ga4Property[]>([]);
  /** Connected accounts not yet allowed to read Google Analytics (asked for only to import GA4 history). */
  const [needsAccess, setNeedsAccess] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [from, setFrom] = useState(() => new Date(Date.now() - 730 * 864e5).toISOString().slice(0, 10));
  const [error, setError] = useState('');
  const [bingOn, setBingOn] = useState(false);
  const [bingPortal, setBingPortal] = useState(false);
  const [bingKeys, setBingKeys] = useState<BingKey[]>([]);
  const [bingSites, setBingSites] = useState<BingSite[]>([]);
  const [bingForm, setBingForm] = useState({ label: '', key: '' });
  const [brand, setBrand] = useState('');
  const portal = !!paths.connect;
  const api = paths.call ?? adminApi;

  const loadBing = () => {
    if (!paths.bingSites) return;
    api<{ sites: BingSite[]; errors?: string[] }>(paths.bingSites)
      .then((x) => {
        setBingSites(x.sites);
        if (x.errors?.length) setWarnings((w) => [...w, ...x.errors!]);
      })
      .catch(() => undefined);
  };
  const load = () =>
    api<{ connected: boolean; accounts?: Account[]; link: Link; bing_connected?: boolean; bing_keys?: BingKey[]; bing_portal?: boolean }>(paths.site(site.id))
      .then((r) => {
        setConnected(r.connected);
        setAccounts(r.accounts ?? []);
        setLink(r.link);
        setBrand(r.link.brand ?? '');
        setBingOn(!!r.bing_connected);
        setBingKeys(r.bing_keys ?? []);
        setBingPortal(!!r.bing_portal);
        if (r.bing_connected) loadBing();
        return r;
      })
      .catch((e: Error) => {
        setError(e.message);
        return null;
      });

  const lists = () => {
    setWarnings([]);
    api<{ sites: GscSite[]; errors?: string[] }>(paths.gsc)
      .then((x) => {
        setGscSites(x.sites);
        if (x.errors?.length) setWarnings((w) => [...w, ...x.errors!]);
      })
      .catch((e: Error) => setError(e.message));
    api<{ properties: Ga4Property[]; errors?: string[]; needsAccess?: string[] }>(paths.ga4)
      .then((x) => {
        setProps(x.properties);
        setNeedsAccess(x.needsAccess ?? []);
      })
      .catch((e: Error) => setError(e.message));
  };

  const open = async () => {
    setError('');
    dialog.current?.showModal();
    const r = await load();
    if (r?.connected) lists();
  };

  // Whether everything is linked already (then the button is not shown).
  const [checked, setChecked] = useState(!hideWhenLinked);
  useEffect(() => {
    if (!hideWhenLinked || inline) return;
    void load().then(() => setChecked(true));
  }, [hideWhenLinked, inline, site.id]);
  const allLinked = !!link && (!!link.gsc || !!link.ga4) && (!!link.bing || !paths.bingSites || (portal && !bingPortal));

  // On the settings page the panel is always open.
  useEffect(() => {
    if (inline) void open();
  }, [inline, site.id]);

  // Back from Google sign-in in wp-admin (allowing Google Analytics): say so, or why not.
  useEffect(() => {
    if (portal) return;
    const [path, query] = window.location.hash.split('?');
    const q = new URLSearchParams(query ?? '');
    if (!q.has('connected') && !q.has('error')) return;
    if (q.get('error')) setError(q.get('error') ?? '');
    window.history.replaceState(null, '', window.location.pathname + window.location.search + path);
  }, []);

  // Back from Google sign-in (portal): open the dialog again.
  useEffect(() => {
    if (!portal) return;
    const q = new URLSearchParams(window.location.search);
    const failed = q.get('error');
    if (!q.has('connected') && !failed) return;
    q.delete('connected');
    q.delete('error');
    window.history.replaceState(null, '', window.location.pathname + (q.toString() ? '?' + q : '') + window.location.hash);
    void open().then(() => failed && setError(failed));
  }, []);

  // Follow a running import.
  useEffect(() => {
    if (link?.import.status !== 'running') return;
    const t = window.setInterval(load, 3000);
    return () => window.clearInterval(t);
  }, [link?.import.status]);

  const save = async (changes: Partial<Link>) => {
    setError('');
    try {
      const r = await api<{ link: Link }>(paths.site(site.id), { method: 'POST', body: changes });
      setLink(r.link);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const startImport = async () => {
    setError('');
    try {
      await api(paths.site(site.id) + '/import', { method: 'POST', body: { from } });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const clearImport = async () => {
    if (!window.confirm('Remove all history imported from Google Analytics for this site?')) return;
    const r = await api<{ link: Link }>(paths.site(site.id) + '/import', { method: 'DELETE' }).catch((e: Error) => {
      setError(e.message);
      return null;
    });
    if (r) setLink(r.link);
  };

  const addBingKey = async () => {
    if (!paths.bingKeys) return;
    setError('');
    try {
      await api(paths.bingKeys, { method: 'POST', body: bingForm });
      setBingForm({ label: '', key: '' });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const connectGoogle = async () => {
    if (!paths.connect) return;
    try {
      window.location.href = (await api<{ url: string }>(paths.connect, { method: 'POST', body: { site: site.id } })).url;
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // Google Analytics is asked for only here, when someone wants GA4 history: Google adds it to the
  // access the account already gave, and sends the browser back to this website.
  const allowAnalytics = async () => {
    setError('');
    try {
      window.location.href = (await api<{ url: string }>(paths.connect ?? 'google/connect', { method: 'POST', body: { site: site.id, analytics: true } })).url;
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const disconnectGoogle = async (a: Account) => {
    if (!paths.disconnect || !window.confirm(`Disconnect ${a.email}?`)) return;
    try {
      await api(paths.disconnect, { method: 'POST', body: { account: a.id } });
      const r = await load();
      if (r?.connected) lists();
      else {
        setGscSites([]);
        setProps([]);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // Group the choices by Google account when there is more than one.
  const emails = [...new Set([...gscSites.map((s) => s.email), ...props.map((p) => p.email)])];
  const grouped = emails.length > 1;
  const gscValue = (s: GscSite) => s.account + '|' + s.siteUrl;
  const ga4Value = (p: Ga4Property) => p.googleAccount + '|' + p.id;
  const pick = (v: string) => {
    const i = v.indexOf('|');
    return i < 0 ? { account: '', value: '' } : { account: v.slice(0, i), value: v.slice(i + 1) };
  };
  const currentGsc = link?.gsc ? (gscSites.find((s) => s.siteUrl === link.gsc && (s.account === link.gsc_account || !link.gsc_account)) ?? null) : null;
  const currentGa4 = link?.ga4 ? (props.find((p) => p.id === link.ga4 && (p.googleAccount === link.ga4_account || !link.ga4_account)) ?? null) : null;

  const imp = link?.import ?? {};
  const agencyLinked = (k: 'gsc' | 'ga4') => portal && link && link[k] && link[`${k}_account`] === 'agency';
  const hideTrigger = !!hideWhenLinked && !inline && (!checked || allLinked);
  return (
    <DialogShell
      inline={inline}
      dialog={dialog}
      id="na-google-title"
      title={<>Google &amp; Bing for {site.name}</>}
      inlineTitle="Google & Bing"
      trigger={
        hideTrigger ? null : (
          <button className={'na-btn' + (portal ? ' na-btn-sm' : '')} type="button" onClick={open}>
            Google &amp; Bing
          </button>
        )
      }
    >
      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      {warnings.length > 0 && (
        <div className="na-notice is-warn" role="status">
          Some accounts could not be read: {warnings.join('; ')}
        </div>
      )}
      {portal && (
        <section className="na-g-accounts" aria-label="Your Google accounts">
          {accounts.length > 0 ? (
            <ul className="na-site-list">
              {accounts.map((a) => (
                <li key={a.id}>
                  <div className="na-grow">
                    <strong>{a.email}</strong>
                    <div className="na-muted na-small">Your Google account</div>
                  </div>
                  <button type="button" className="na-btn na-btn-sm" onClick={() => void disconnectGoogle(a)}>
                    Disconnect
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="na-muted">Connect the Google account that has this website in Search Console or Google Analytics.</p>
          )}
          <div className="na-actions na-actions-start">
            <button type="button" className={'na-btn' + (accounts.length ? '' : ' na-btn-primary')} onClick={() => void connectGoogle()}>
              {accounts.length ? 'Add another Google account' : 'Connect Google'}
            </button>
          </div>
        </section>
      )}
      {!portal && connected === false && (
        <p className="na-muted">
          Connect a Google account first, in <a href={href('/settings/google')}>Settings › Google</a>.
        </p>
      )}
      {connected && link && (
        <>
          <div className="na-field">
            <label htmlFor="na-gsc">Search Console property (for search terms)</label>
            <select
                id="na-gsc"
                value={currentGsc ? gscValue(currentGsc) : link.gsc ? 'saved' : ''}
                onChange={(e) => {
                  const { account, value } = pick(e.target.value);
                  void save({ gsc: value, gsc_account: account });
                }}
              >
                {!agencyLinked('gsc') && <option value="">None</option>}
                {link.gsc && !currentGsc && <option value="saved">{agencyLinked('gsc') ? `${link.gsc} (linked by your agency)` : link.gsc}</option>}
                {grouped
                  ? emails.map((em) => (
                      <optgroup key={em} label={em}>
                        {gscSites
                          .filter((s) => s.email === em)
                          .map((s) => (
                            <option key={gscValue(s)} value={gscValue(s)}>
                              {s.siteUrl}
                            </option>
                          ))}
                      </optgroup>
                    ))
                  : gscSites.map((s) => (
                      <option key={gscValue(s)} value={gscValue(s)}>
                        {s.siteUrl}
                      </option>
                    ))}
              </select>
            {currentGsc && grouped && <span className="na-field-hint">Read with {currentGsc.email}</span>}
          </div>
          {props.length === 0 && needsAccess.length > 0 && !link.ga4 ? (
            <section className="na-paybox" aria-labelledby="na-ga4-access-h">
              <div className="na-grow">
                <strong id="na-ga4-access-h">Google Analytics 4 history</strong>
                <div className="na-muted na-small">
                  To import history from Google Analytics 4, allow read access to Google Analytics with the Google account that has the property. Google asks for it only for this.
                </div>
              </div>
              <div className="na-actions">
                <button className="na-btn" type="button" onClick={() => void allowAnalytics()}>
                  Allow Google Analytics access
                </button>
              </div>
            </section>
          ) : (
            <div className="na-field">
              <label htmlFor="na-ga4">Google Analytics 4 property (to import history)</label>
              <select
                  id="na-ga4"
                  value={currentGa4 ? ga4Value(currentGa4) : link.ga4 ? 'saved' : ''}
                  onChange={(e) => {
                    const { account, value } = pick(e.target.value);
                    void save({ ga4: value, ga4_account: account });
                  }}
                >
                  {!agencyLinked('ga4') && <option value="">None</option>}
                  {link.ga4 && !currentGa4 && <option value="saved">{agencyLinked('ga4') ? 'Linked by your agency' : link.ga4}</option>}
                  {grouped
                    ? emails.map((em) => (
                        <optgroup key={em} label={em}>
                          {props
                            .filter((p) => p.email === em)
                            .map((p) => (
                              <option key={ga4Value(p)} value={ga4Value(p)}>
                                {p.name} ({p.account})
                              </option>
                            ))}
                        </optgroup>
                      ))
                    : props.map((p) => (
                        <option key={ga4Value(p)} value={ga4Value(p)}>
                          {p.name} ({p.account})
                        </option>
                      ))}
                </select>
              {currentGa4 && grouped && <span className="na-field-hint">Read with {currentGa4.email}</span>}
            </div>
          )}
          {props.length > 0 && needsAccess.length > 0 && (
            <p className="na-muted na-small">
              Not listed: properties of {needsAccess.join(', ')}.{' '}
              <button type="button" className="na-link-btn" onClick={() => void allowAnalytics()}>
                Allow Google Analytics access
              </button>
            </p>
          )}
          {link.ga4 && (
            <section className="na-paybox" aria-label="Import history">
              <div className="na-grow">
                <strong>Import history</strong>
                <div className="na-muted na-small">
                  Brings in daily totals (visitors, sources, pages, countries, devices) for the days before this site was counted here. Your own data always wins where both exist.
                </div>
                {imp.status === 'running' && (
                  <div className="na-small" role="status">
                    Importing… now at {imp.cursor} ({imp.days ?? 0} days done, up to {imp.to})
                  </div>
                )}
                {imp.status === 'done' && (
                  <div className="na-small" role="status">
                    Imported {imp.days} days, {imp.from} to {imp.to}.
                  </div>
                )}
                {imp.status === 'failed' && <div className="na-field-error">Import stopped: {imp.error}</div>}
              </div>
              {imp.status !== 'running' && (
                <div className="na-actions">
                  <label className="na-sr" htmlFor="na-import-from">
                    Import from
                  </label>
                  <input id="na-import-from" className="na-input-sm" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                  <button className="na-btn na-btn-primary" type="button" onClick={startImport}>
                    {imp.status === 'done' ? 'Import again' : 'Start import'}
                  </button>
                  {imp.status === 'done' && (
                    <button className="na-btn na-btn-danger" type="button" onClick={clearImport}>
                      Remove imported data
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}
      {link && (
        <section className="na-stack na-bing-box" aria-labelledby="na-bing-h">
          <h3 id="na-bing-h" className="na-h3">
            Bing Webmaster Tools
          </h3>
          {portal && bingPortal && (
            <>
              {bingKeys.length > 0 && <p className="na-muted na-small">Your Bing keys: {bingKeys.map((k) => k.label).join(', ')}</p>}
              <div className="na-inline-form">
                <div className="na-field">
                  <label htmlFor="na-bing-add">{bingKeys.length ? 'Add another Bing API key' : 'Your Bing API key'}</label>
                  <input
                    id="na-bing-add"
                    type="password"
                    className="is-mono"
                    value={bingForm.key}
                    onChange={(e) => setBingForm({ ...bingForm, key: e.target.value })}
                    placeholder="From Bing Webmaster Tools › Settings › API access"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <button className="na-btn" type="button" disabled={!bingForm.key.trim()} onClick={() => void addBingKey()}>
                  Add key
                </button>
              </div>
            </>
          )}
          {!portal && !bingOn && (
            <p className="na-muted">
              Add a Bing Webmaster API key in <a href={href('/settings/google')}>Settings › Google &amp; Bing</a> to see Bing’s numbers here.
            </p>
          )}
          {(bingOn || (link.bing && link.bing_key === 'agency')) && (
            <div className="na-field">
              <label htmlFor="na-bing">Bing site</label>
              <select
                id="na-bing"
                value={link.bing ? (bingSites.find((b) => b.siteUrl === link.bing && (b.key === link.bing_key || !link.bing_key)) ? `${link.bing_key || bingSites.find((b) => b.siteUrl === link.bing)?.key}|${link.bing}` : 'saved') : ''}
                onChange={(e) => {
                  const { account, value } = pick(e.target.value);
                  void save({ bing: value, bing_key: account });
                }}
              >
                {!(portal && link.bing_key === 'agency') && <option value="">None</option>}
                {link.bing && !bingSites.some((b) => b.siteUrl === link.bing) && <option value="saved">{link.bing_key === 'agency' ? `${link.bing} (linked by your agency)` : link.bing}</option>}
                {bingSites.map((b) => (
                  <option key={b.key + b.siteUrl} value={b.key + '|' + b.siteUrl}>
                    {b.siteUrl}
                    {new Set(bingSites.map((x) => x.key)).size > 1 ? ` (${b.label})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="na-field">
            <label htmlFor="na-brand">Brand words</label>
            <div className="na-inline-form">
              <input id="na-brand" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Guessed from the name and domain" maxLength={200} aria-describedby="na-brand-hint" />
              <button className="na-btn" type="button" disabled={brand === (link.brand ?? '')} onClick={() => void save({ brand })}>
                Save
              </button>
            </div>
            <span id="na-brand-hint" className="na-field-hint">
              Searches with these words are counted as searches for the business itself. Separate words with commas, such as “acme, acme bakery”.
            </span>
          </div>
        </section>
      )}
    </DialogShell>
  );
}
