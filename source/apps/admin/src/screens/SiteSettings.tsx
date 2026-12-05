import { SearchSyncSite } from './SearchSync';
import { currencies } from '../ui/currencies';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError } from '../api';
import { boot, BRAND } from '../boot';
import { href } from '../router';
import type { Client, Site } from '../types';
import { AlertButton } from './AlertButton';
import { ClientReports } from './ClientReports';
import { People } from './People';
import { Exports, LocationData, Shields } from './SiteSettingsMore';
import { FirstPartyButton } from './FirstPartyDialog';
import { GoalsButton } from './GoalsDialog';
import { GoogleButton } from './GoogleDialog';
import { SearchSelect, timeZoneOptions, type SearchOption } from '../ui/SearchSelect';
import { SetupNeeded } from './SetupNeeded';
import { OwnAddress } from './OwnAddress';
import { DeliveryChooser, type Delivery, type FirstPartyInfo } from './Delivery';
import { ShareButton } from './ShareLinks';
import { ExtraFeatures } from './ExtraFeatures';
import { SiteLlms } from './AiAgents';
import { LinkedSites } from './LinkedSites';
import { ShortLinksSettings } from './ShortLinks';

/** One page per website for everything about it. */
export const SITE_SECTIONS = [
  ['general', 'General'],
  ['installation', 'Installation'],
  ['linked', 'Linked websites'],
  ['shortlinks', 'Short links'],
  ['features', 'Extra features'],
  ['people', 'People'],
  ['sharing', 'Visibility & sharing'],
  ['llms', 'AI agents (llms.txt)'],
  ['goals', 'Goals & funnels'],
  ['shields', 'Shields'],
  ['integrations', 'Integrations'],
  ['reports', 'Email reports'],
  ['alerts', 'Alerts'],
  ['data', 'Imports & exports'],
  ['danger', 'Danger zone'],
] as const;
export type SiteSection = (typeof SITE_SECTIONS)[number][0];

export const siteSettingsHref = (id: string, section: SiteSection = 'general') => href(`/site/${id}/settings/${section}`);

export function SiteSettings({ id, section }: { id: string; section: string }) {
  const [site, setSite] = useState<Site | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [error, setError] = useState('');

  const load = () =>
    api<{ site: Site }>('sites/' + id)
      .then((r) => {
        setSite(r.site);
        setError('');
      })
      .catch((e: Error) => setError(e.message));

  useEffect(() => {
    void load();
    api<{ clients: Client[] }>('clients')
      .then((r) => setClients(r.clients))
      .catch(() => setClients([]));
  }, [id]);

  const current = (SITE_SECTIONS.find(([key]) => key === section) ?? SITE_SECTIONS[0])[0];
  const label = SITE_SECTIONS.find(([key]) => key === current)![1];

  useEffect(() => {
    if (site) document.title = `${label} · ${site.name} · ${BRAND}`;
  }, [site, label]);

  return (
    <div className="na-screen">
      <nav className="na-crumbs" aria-label="Breadcrumb">
        <a href={href('/sites')}>All sites</a> / {site ? <a href={href('/site/' + id)}>{site.name}</a> : <span>…</span>} / <span>Settings</span>
      </nav>
      <div className="na-page-head">
        <div>
          <h1>Site settings</h1>
          <p className="na-muted">{site ? `${site.name} · ${site.domains.join(', ')}` : 'Loading…'}</p>
        </div>
        <a className="na-btn" href={href('/site/' + id)}>
          Back to stats
        </a>
      </div>

      {error && <SetupNeeded message={error} />}

      {site && (
        <div className="na-settings">
          <nav className="na-settings-nav" aria-label="Site settings">
            {SITE_SECTIONS.map(([key, text]) => (
              <a key={key} href={siteSettingsHref(id, key)} className={'na-settings-link' + (key === current ? ' is-active' : '') + (key === 'danger' ? ' is-danger' : '')} aria-current={key === current ? 'page' : undefined}>
                {text}
              </a>
            ))}
          </nav>
          <div className="na-settings-body na-stack-lg">
            {current === 'general' && <General key={site.id} site={site} clients={clients} onSaved={setSite} />}
            {current === 'installation' && <Installation site={site} />}
            {current === 'linked' && <LinkedSites site={site} onSaved={(links) => setSite({ ...site, links })} />}
            {current === 'shortlinks' && <ShortLinksSettings site={site} />}
            {current === 'features' && <ExtraFeatures site={site} onSaved={setSite} />}
            {current === 'goals' && <GoalsButton site={site} inline />}
            {current === 'sharing' && (
              <>
                <ShareButton site={site} inline />
                <WpView site={site} />
              </>
            )}
            {current === 'llms' && <SiteLlms site={site} />}
            {current === 'alerts' && <AlertButton site={site} inline />}
            {current === 'integrations' && (
              <>
                <GoogleButton site={site} inline />
                <SearchSyncSite siteId={site.id} />
              </>
            )}
            {current === 'shields' && <Shields site={site} />}
            {current === 'data' && <Exports site={site} />}
            {(current === 'people' || current === 'reports') && (
              <ClientPart site={site} client={clients.find((c) => c.id === site.client_id)} what={current}>
                {(c) => (current === 'people' ? <People client={c} /> : <ClientReports client={c} />)}
              </ClientPart>
            )}
            {current === 'danger' && <Danger site={site} clients={clients} onSaved={setSite} />}
          </div>
        </div>
      )}
    </div>
  );
}

/** People and email reports belong to the client, so they show for a linked site. */
function ClientPart({ site, client, what, children }: { site: Site; client?: Client; what: 'people' | 'reports'; children: (c: Client) => ReactNode }) {
  if (!site.client_id) {
    return (
      <section className="na-card na-panel">
        <h2>{what === 'people' ? 'People' : 'Email reports'}</h2>
        <p className="na-muted">
          {what === 'people'
            ? 'People get access through a client: invite them to the client portal and they see that client’s websites.'
            : 'Email reports go to a client’s people and cover all of that client’s websites.'}{' '}
          This site is not linked to a client yet.
        </p>
        <div>
          <a className="na-btn" href={siteSettingsHref(site.id, 'general')}>
            Link to a client
          </a>
        </div>
        {what === 'people' && <p className="na-muted na-small">To show the stats to someone without an account, use a share link in Visibility &amp; sharing.</p>}
      </section>
    );
  }
  if (!client) return <p className="na-muted">Loading…</p>;
  return (
    <>
      <p className="na-muted na-small">
        {what === 'people' ? 'Portal access' : 'Email reports'} for <a href={href('/clients/' + client.id)}>{client.name}</a> cover all of their {client.sites} {Number(client.sites) === 1 ? 'website' : 'websites'}.
      </p>
      {children(client)}
    </>
  );
}

/** PATCH the site; a plan limit comes back as a question the agency answers. */
async function patchSite(id: string, body: Record<string, unknown>): Promise<Site> {
  try {
    return (await api<{ site: Site }>('sites/' + id, { method: 'PATCH', body })).site;
  } catch (err) {
    if (!(err instanceof ApiError && err.code === 'nahnu_analytics_limit' && window.confirm(err.message))) throw err;
    return (await api<{ site: Site }>('sites/' + id, { method: 'PATCH', body: { ...body, force: true } })).site;
  }
}

export { currencies };

function General({ site, clients, onSaved }: { site: Site; clients: Client[]; onSaved: (s: Site) => void }) {
  const [form, setForm] = useState({ name: site.name, domains: site.domains.join(', '), timezone: site.timezone || 'UTC', currency: site.currency ?? '', client: site.client_id ?? '' });
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const zoneOptions = useMemo(() => timeZoneOptions(site.timezone || 'UTC'), [site.timezone]);
  const currencyOptions = useMemo<SearchOption[]>(
    () => [{ value: '', label: 'Automatic: the currency of the site’s sales' }, ...currencies(site.currency ?? '').map(([code, name]) => ({ value: code, label: `${code} · ${name}`, keywords: name }))],
    [site.currency],
  );

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const body: Record<string, unknown> = { name: form.name.trim(), domains: form.domains, timezone: form.timezone, currency: form.currency };
      if ((site.client_id ?? '') !== form.client) body.client_id = form.client || null;
      onSaved(await patchSite(site.id, body));
      setNotice({ kind: 'ok', text: 'Saved.' });
    } catch (err) {
      setNotice({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="na-card na-panel" aria-labelledby="na-ss-general">
      <h2 id="na-ss-general">General</h2>
      <form className="na-stack" onSubmit={save}>
        <div className="na-field">
          <label htmlFor="na-ss-name">Site name</label>
          <input id="na-ss-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} required />
        </div>
        <div className="na-field">
          <label htmlFor="na-ss-domains">Domains</label>
          <input id="na-ss-domains" value={form.domains} onChange={(e) => setForm({ ...form, domains: e.target.value })} spellCheck={false} aria-describedby="na-ss-domains-hint" required />
          <div id="na-ss-domains-hint" className="na-field-hint">
            Visits are counted only on these domains and their subdomains. Separate extra domains with commas. Domains listed here share one set of stats. To keep another domain or subdomain (your app, shop or docs) as its own website with its own stats and still follow visitors across, add it as a website and link the two under Linked websites.
          </div>
        </div>
        <div className="na-field">
          <label htmlFor="na-ss-tz">Where the website is based (time zone)</label>
          <SearchSelect id="na-ss-tz" value={form.timezone} options={zoneOptions} onChange={(timezone) => setForm({ ...form, timezone })} describedBy="na-ss-tz-hint" placeholder="Search a country, city, state, PST, UTC-8…" />
          <div id="na-ss-tz-hint" className="na-field-hint">
            Days and hours in this website’s stats start in this time zone, whatever time zone WordPress or the viewer is in.
          </div>
        </div>
        <div className="na-field">
          <label htmlFor="na-ss-currency">Revenue currency</label>
          <SearchSelect id="na-ss-currency" value={form.currency} options={currencyOptions} onChange={(currency) => setForm({ ...form, currency })} describedBy="na-ss-currency-hint" placeholder="Search a currency or code…" />
          <div id="na-ss-currency-hint" className="na-field-hint">
            WooCommerce and SureCart orders send their currency, and automatic uses the one most sales are in. Revenue counts sales in this currency (and sales that name none); sales in other currencies are
            listed apart, never added in.
          </div>
        </div>
        <div className="na-field">
          <label htmlFor="na-ss-client">Client</label>
          <select id="na-ss-client" value={form.client} onChange={(e) => setForm({ ...form, client: e.target.value })} aria-describedby="na-ss-client-hint">
            <option value="">Not linked to a client</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <div id="na-ss-client-hint" className="na-field-hint">
            A linked site shows in that client’s portal, counts toward their plan and appears on their invoices. Leave it unlinked for your own sites or while you set up.
          </div>
        </div>
        {notice && (
          <div className={'na-notice ' + (notice.kind === 'ok' ? 'is-ok' : 'is-error')} role={notice.kind === 'ok' ? 'status' : 'alert'}>
            {notice.text}
          </div>
        )}
        <div>
          <button className="na-btn na-btn-primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </section>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState('');
  return (
    <button
      className="na-btn na-btn-sm"
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone('Copied');
        } catch {
          setDone('Copy failed');
        }
        window.setTimeout(() => setDone(''), 1500);
      }}
    >
      {done || label}
    </button>
  );
}

function Installation({ site }: { site: Site }) {
  const [local, setLocal] = useState(false);
  const [way, setWay] = useState<Delivery | null>(null);
  const [fpInfo, setFpInfo] = useState<FirstPartyInfo | null>(null);
  if (!site.snippet) {
    return (
      <section className="na-card na-panel">
        <h2>Installation</h2>
        <p className="na-muted">
          Set your tracking domain in <a href={href('/settings/tracking')}>Settings › Tracking</a> to get the snippet.
        </p>
      </section>
    );
  }
  const snippet = local ? site.snippet.replace('<script ', '<script data-l="1" ') : site.snippet;
  const connector = (
      <section className="na-card na-panel" aria-labelledby="na-ss-wp">
        <div className="na-card-head">
          <h2 id="na-ss-wp">WordPress site: use the connector plugin</h2>
          <span className="na-pill">Recommended for WordPress</span>
        </div>
        <ol className="na-howto">
          <li>
            {boot.connectorUrl ? (
              <a href={boot.connectorUrl} download>
                Download the connector plugin
              </a>
            ) : (
              'Get the connector plugin zip'
            )}{' '}
            and install it on {site.domains[0]} (Plugins › Add New › Upload Plugin).
          </li>
          <li>On that site, open Settings › Site stats.</li>
          <li>Paste this connection code and press Connect.</li>
        </ol>
        {site.connection ? (
          <div className="na-codebox">
            <code className="na-share-url na-grow">{site.connection}</code>
            <CopyButton text={site.connection} label="Copy code" />
          </div>
        ) : (
          <p className="na-muted">The connection code appears once setup has finished.</p>
        )}
        <p className="na-muted na-small">
          The plugin adds the script for you, lets the site owner choose which signed-in roles are counted, and records WooCommerce and SureCart orders (with revenue), add to cart, checkout, form sends and 404 pages. Its “Serve
          from this site” switch sends visits through the site’s own address so far fewer are lost to ad blockers. Keep the code private: it belongs to this site.
        </p>
      </section>
  );
  return (
    <>
      <DeliveryChooser site={site} value={way} onChange={setWay} onInfo={setFpInfo} />
      {way === 'connector' && (
        <div className="na-notice" role="note">
          After connecting, open Settings › Site stats on {site.domains[0]} and turn on <strong>Serve from this site</strong>. The connector checks the route and shows where visits come from.
        </div>
      )}
      {(way === 'standard' || way === 'connector') && connector}
      {way === 'standard' && (
        <section className="na-card na-panel" aria-labelledby="na-ss-shopify">
          <div className="na-card-head">
            <h2 id="na-ss-shopify">Shopify store: use the Shopify app</h2>
          </div>
          <ol className="na-howto">
            <li>
              In the store’s Shopify admin, install <strong>Nahnu Analytics Connector</strong> from the Shopify App Store.
            </li>
            <li>Open the app, paste the connection code above and press Connect.</li>
            <li>Click <strong>Open the theme editor</strong> in the app and save, to turn the tracker on for the store’s pages.</li>
          </ol>
          <p className="na-muted na-small">
            Add the store’s addresses to this website first (Settings › General): its own domain and its <code>.myshopify.com</code> address. Checkout events (add to cart, checkout started, purchase with its total)
            come from Shopify’s customer events and follow the store’s customer privacy settings. Visits and sales go straight to this platform; nothing passes through anyone else.
          </p>
        </section>
      )}

      {way === 'standard' && <section className="na-card na-panel" aria-labelledby="na-ss-snippet">
        <div className="na-card-head">
          <h2 id="na-ss-snippet">Any other website: add the snippet</h2>
          <CopyButton text={snippet} label="Copy snippet" />
        </div>
        <p className="na-muted">Paste this into the &lt;head&gt; of every page, then open the site in a browser. Visits show on the dashboard within seconds.</p>
        <pre className="na-code">
          <code>{snippet}</code>
        </pre>
        <label className="na-check-row">
          <input type="checkbox" checked={local} onChange={(e) => setLocal(e.target.checked)} />
          <span>Also count visits on localhost (for testing on your own computer)</span>
        </label>
        <p className="na-muted na-small">
          Counted automatically: pageviews, sources and campaigns (utm_ tags), outbound links, file downloads, form sends, scroll depth and time on page. Visitors who run{' '}
          <code>localStorage._k_off = 1</code> in their browser are never counted. For custom events and revenue, call <code>{boot.tracking.js_function}('Signup')</code> or{' '}
          <code>{boot.tracking.js_function}('Purchase', {'{'} m: {'{'} a: 30, c: 'USD' {'}'} {'}'})</code>.
        </p>
        <details className="na-details">
          <summary>More options for the snippet</summary>
          <ul className="na-howto">
            <li>
              <code>data-h="1"</code> counts #hash routes as separate pages (for sites that route with #/…).
            </li>
            <li>
              <code>data-x="/admin*,/preview/*"</code> never counts views of these pages (* is a wildcard).
            </li>
            <li>
              <code>data-p-author="Ann"</code> adds a property to every pageview; it shows under Goals &amp; events › Properties.
            </li>
            <li>
              <code>data-m="1"</code> turns off automatic pageviews; send them yourself with <code>{boot.tracking.js_function}('view')</code> or{' '}
              <code>{boot.tracking.js_function}('view', {'{'} u: 'https://example.com/virtual' {'}'})</code>.
            </li>
            <li>
              Count clicks and form sends without code: give the element <code>data-k-event="Signup"</code> (and <code>data-k-p-plan="pro"</code> for properties), or the CSS classes{' '}
              <code>k-event-name=Signup k-event-plan=pro</code> where only classes can be set.
            </li>
            <li>
              Properties on custom events: <code>{boot.tracking.js_function}('Signup', {'{'} p: {'{'} plan: 'pro' {'}'} {'}'})</code>.
            </li>
          </ul>
        </details>
      </section>}

      {way === 'account' && <FirstPartyButton key="account" site={site} inline only="cf-route" />}
      {way === 'saas' && <OwnAddress site={site} />}
      {way && way !== 'account' && (fpInfo?.allowed ?? ['other']).includes('other') && (
        <details className="na-details na-card na-panel">
          <summary>Other ways: the client’s own Cloudflare account, or their server (Nginx, Apache, Netlify, Vercel…)</summary>
          <FirstPartyButton key="other" site={site} inline exclude={['cf-route', 'wordpress']} />
        </details>
      )}

      <LocationData site={site} />
    </>
  );
}

function Danger({ site, clients, onSaved }: { site: Site; clients: Client[]; onSaved: (s: Site) => void }) {
  const [error, setError] = useState('');
  const clientName = clients.find((c) => c.id === site.client_id)?.name;

  const unlink = async () => {
    if (!window.confirm(`Unlink ${site.name} from ${clientName ?? 'its client'}?\n\nThe site keeps counting and keeps all its stats. It leaves the client’s portal and plan.`)) return;
    try {
      onSaved(await patchSite(site.id, { client_id: null }));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async () => {
    const typed = window.prompt(`Delete ${site.name} and all of its stats? The snippet stops working. This cannot be undone.\n\nType the site's domain (${site.domains[0]}) to confirm.`);
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== site.domains[0]) return setError('The domain did not match, so nothing was deleted.');
    try {
      await api('sites/' + site.id, { method: 'DELETE' });
      window.location.hash = '/sites';
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section className="na-card na-panel na-danger-zone" aria-labelledby="na-ss-danger">
      <h2 id="na-ss-danger">Danger zone</h2>
      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      {site.client_id && (
        <div className="na-danger-row">
          <div className="na-grow">
            <strong>Unlink from {clientName ?? 'client'}</strong>
            <div className="na-muted na-small">The site keeps counting and keeps its stats. You can link it again any time in General.</div>
          </div>
          <button className="na-btn" type="button" onClick={unlink}>
            Unlink
          </button>
        </div>
      )}
      <div className="na-danger-row">
        <div className="na-grow">
          <strong>Delete this site</strong>
          <div className="na-muted na-small">Removes the site and every stat recorded for it. Share links and the connection code stop working.</div>
        </div>
        <button className="na-btn na-btn-danger" type="button" onClick={remove}>
          Delete site
        </button>
      </div>
    </section>
  );
}

/** The site's stats inside its own WordPress: the connector's Stats page, under Dashboard. One switch for every website, or this site's own. */
function WpView({ site }: { site: Site }) {
  const [state, setState] = useState<{ on: boolean; url: string; all?: boolean } | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const load = () =>
    api<{ on: boolean; url: string; all?: boolean }>(`sites/${site.id}/wp-view`)
      .then(setState)
      .catch((e: Error) => setError(e.message));
  useEffect(() => {
    void load();
  }, [site.id]);
  const set = async (on: boolean) => {
    const before = state;
    setState({ on, url: state?.url ?? '', all: state?.all });
    setBusy('site');
    setError('');
    setNote('');
    try {
      const r = await api<{ on: boolean; url: string; all?: boolean }>(`sites/${site.id}/wp-view`, { method: 'POST', body: { on } });
      setState({ ...r, all: before?.all });
    } catch (e) {
      setState(before);
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const setAll = async (all: boolean) => {
    if (!all && !window.confirm('Turn off the stats inside WordPress for every website? Each site can be turned on again here, one by one.')) return;
    const before = state;
    setState(state ? { ...state, all, on: all || state.on } : state);
    setBusy('all');
    setError('');
    setNote('');
    try {
      const r = await api<{ all: boolean; sites: number; failed: number }>('settings/wp-view', { method: 'POST', body: { on: all } });
      setNote(`${all ? 'On' : 'Off'} for ${r.sites} ${r.sites === 1 ? 'website' : 'websites'}${r.failed ? `; ${r.failed} could not be changed, try again` : ''}.${all ? ' New websites get it too.' : ''}`);
      await load();
    } catch (e) {
      setState(before);
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  return (
    <section className="na-card na-panel na-stack" aria-labelledby="na-ss-wpview">
      <h2 id="na-ss-wpview">Stats inside the client’s WordPress</h2>
      <p className="na-muted">
        With the connector, the site gets <strong>Dashboard › Stats</strong>, which shows this site’s dashboard to its administrators. The connector draws it inside
        WordPress and reads the numbers straight from Cloudflare, so nothing on either website can stop it showing. Only someone signed in to that WordPress can see it. They can
        hide it in the connector’s settings.
      </p>
      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      <label className="na-check-row">
        <input type="checkbox" role="switch" checked={!!state?.all} disabled={!state || !!busy} aria-busy={busy === 'all'} onChange={(e) => void setAll(e.target.checked)} />
        <span>
          <strong>On for every website</strong>, and each new one
        </span>
      </label>
      <label className="na-check-row">
        <input type="checkbox" checked={!!state?.on} disabled={!state || !!busy || !!state?.all} aria-busy={busy === 'site'} onChange={(e) => void set(e.target.checked)} />
        <span>{state?.all ? `On for ${site.name} (with every website)` : `Show the stats in ${site.name}’s WordPress`}</span>
      </label>
      {note && (
        <p className="na-small na-muted" role="status">
          {note}
        </p>
      )}
      {state?.on && !busy && <p className="na-small na-muted">The connector picks it up within a few minutes (or straight away when someone opens its Stats page).</p>}
    </section>
  );
}
