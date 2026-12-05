import { MoveData } from './MoveData';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../api';
import { boot } from '../boot';
import { href } from '../router';
import { PERIODS, type Site } from '../types';
import { downloadCsv, slug } from '../ui/csv';
import { country } from '../ui/format';
import { dimExport, EXPORTS } from './SiteDashboard';
import { geoOn, ONLINE, type GeoStatus, type OnlineName } from './GeoCard';

interface ShieldSet {
  ips: string[];
  paths: string[];
  countries: string[];
  datacenters?: boolean;
}

const COUNTRY_CODES = 'AD AE AF AG AI AL AM AO AR AT AU AW AZ BA BB BD BE BF BG BH BI BJ BM BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FO FR GA GB GD GE GH GI GL GM GN GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NZ OM PA PE PF PG PH PK PL PR PS PT PY QA RE RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WS XK YE ZA ZM ZW'.split(
  ' ',
);

/** Visits this site does not count: IP addresses, pages and countries. */
export function Shields({ site }: { site: Site }) {
  const [shields, setShields] = useState<ShieldSet | null>(null);
  const [yourIp, setYourIp] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    api<{ shields: ShieldSet; yourIp: string }>(`sites/${site.id}/shields`)
      .then((r) => {
        setShields(r.shields);
        setYourIp(r.yourIp);
      })
      .catch((e: Error) => setError(e.message));
  }, [site.id]);

  const save = async (next: ShieldSet, what: string) => {
    setError('');
    setSaved('');
    try {
      const r = await api<{ shields: ShieldSet }>(`sites/${site.id}/shields`, { method: 'PUT', body: next });
      setShields(r.shields);
      setSaved(what);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  if (!shields) {
    return (
      <section className="na-card na-panel">
        <h2>Shields</h2>
        {error ? (
          <div className="na-notice is-error" role="alert">
            {error}
          </div>
        ) : (
          <p className="na-muted">Loading…</p>
        )}
      </section>
    );
  }

  const countryNames = new Map(COUNTRY_CODES.map((c) => [c, country(c)]));
  return (
    <>
      <p className="na-muted">Visits that match a shield are dropped at the edge and never stored. Changes apply within a minute and do not change stats already recorded.</p>
      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      {saved && (
        <div className="na-notice is-ok" role="status">
          {saved}
        </div>
      )}
      <ShieldList
        id="ips"
        title="IP addresses"
        addLabel="Add an IP address"
        text="Leave out your office, your team or your own visits. One address per entry; an IPv4 range like 203.0.113.0/24 also works."
        placeholder="203.0.113.7"
        items={shields.ips}
        mono
        extra={
          yourIp && !shields.ips.includes(yourIp) ? (
            <button className="na-btn na-btn-sm" type="button" onClick={() => save({ ...shields, ips: [...shields.ips, yourIp] }, `Your address ${yourIp} is now left out.`)}>
              Add my address ({yourIp})
            </button>
          ) : null
        }
        onChange={(ips, what) => save({ ...shields, ips }, what)}
      />
      <ShieldList
        id="paths"
        title="Pages"
        addLabel="Add a page"
        text="Leave out pages by path. Use * as a wildcard: /admin* leaves out every page under /admin."
        placeholder="/thank-you or /staff/*"
        items={shields.paths}
        mono
        onChange={(paths, what) => save({ ...shields, paths }, what)}
      />
      <ShieldList
        id="countries"
        title="Countries"
        addLabel="Add a country"
        text="Leave out every visit from a country."
        items={shields.countries}
        label={(c) => `${countryNames.get(c) ?? c} (${c})`}
        choices={COUNTRY_CODES.filter((c) => !shields.countries.includes(c))
          .map((c) => [c, countryNames.get(c) ?? c] as [string, string])
          .sort((a, b) => a[1].localeCompare(b[1]))}
        onChange={(countries, what) => save({ ...shields, countries }, what)}
      />
      <section className="na-card na-panel" aria-labelledby="na-shield-dc">
        <div className="na-row-between">
          <h2 id="na-shield-dc">Cloud and server networks</h2>
          <label className="na-check">
            <input
              type="checkbox"
              checked={shields.datacenters !== false}
              onChange={(e) =>
                save({ ...shields, datacenters: e.target.checked }, e.target.checked ? 'Visits from cloud servers are left out again.' : 'Visits from cloud servers are counted now.')
              }
            />{' '}
            Leave out
          </label>
        </div>
        <p className="na-muted">
          Visits from Amazon, Google Cloud, Azure, DigitalOcean, Hetzner, OVH and other hosting networks are scripts, crawlers and headless browsers, not people. VPN networks and
          Cloudflare WARP are still counted, because people use them. Visits that come through a website’s own server are checked with MaxMind’s free ASN database, which downloads
          with the city database.
        </p>
      </section>
    </>
  );
}

function ShieldList(props: {
  id: string;
  title: string;
  text: string;
  placeholder?: string;
  addLabel: string;
  items: string[];
  mono?: boolean;
  extra?: ReactNode;
  label?: (v: string) => string;
  choices?: [string, string][];
  onChange: (items: string[], what: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState('');
  const show = props.label ?? ((v: string) => v);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (!v) return;
    if (await props.onChange([...props.items, v], `${show(v)} added.`)) setValue('');
  };
  return (
    <section className="na-card na-panel" aria-labelledby={'na-shield-' + props.id}>
      <div className="na-card-head">
        <h2 id={'na-shield-' + props.id}>{props.title}</h2>
        <span className="na-pill">{props.items.length ? `${props.items.length} left out` : 'Nothing left out'}</span>
      </div>
      <p className="na-muted">{props.text}</p>
      {props.items.length > 0 && (
        <ul className="na-site-list">
          {props.items.map((it) => (
            <li key={it}>
              <span className={'na-grow' + (props.mono ? ' is-mono' : '')}>{show(it)}</span>
              <button className="na-btn na-btn-sm na-btn-danger" type="button" onClick={() => props.onChange(props.items.filter((x) => x !== it), `${show(it)} removed.`)} aria-label={`Remove ${show(it)}`}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="na-inline-form" onSubmit={add}>
        <div className="na-field na-grow">
          <label htmlFor={'na-shield-add-' + props.id}>{props.addLabel}</label>
          {props.choices ? (
            <select id={'na-shield-add-' + props.id} value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">Choose…</option>
              {props.choices.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          ) : (
            <input id={'na-shield-add-' + props.id} className={props.mono ? 'is-mono' : ''} value={value} onChange={(e) => setValue(e.target.value)} placeholder={props.placeholder} spellCheck={false} autoComplete="off" />
          )}
        </div>
        <button className="na-btn" type="submit" disabled={!value.trim()}>
          Add
        </button>
      </form>
      {props.extra && <div className="na-actions">{props.extra}</div>}
    </section>
  );
}

const REPORTS: [string, string][] = [
  ['timeseries', 'Visitors over time'],
  ['pages', 'Pages'],
  ['entry', 'Entry pages'],
  ['exit', 'Exit pages'],
  ['channel', 'Channels'],
  ['source', 'Sources'],
  ['ai', 'AI assistants'],
  ['campaign', 'Campaigns'],
  ['country', 'Countries'],
  ['device', 'Devices'],
  ['browser', 'Browsers'],
  ['os', 'Operating systems'],
  ['events', 'Goals and events'],
];

/** Stats out as CSV, the raw archive, and where imports live. */
export function Exports({ site }: { site: Site }) {
  const [period, setPeriod] = useState('30d');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [months, setMonths] = useState<{ month: string; size: number }[] | null>(null);
  const [archive, setArchive] = useState<boolean | null>(null);
  const periods = useMemo(() => PERIODS.filter(([k]) => k !== 'realtime' && k !== 'now'), []);

  useEffect(() => {
    api<{ enabled?: boolean; months: { month: string; size: number }[] }>(`sites/${site.id}/archive`)
      .then((r) => {
        setArchive(r.enabled !== false);
        setMonths(r.months);
      })
      .catch(() => setArchive(false));
  }, [site.id]);

  const one = async (report: string) => {
    const r = await api<{ rows: Record<string, unknown>[]; period?: { from: string; to: string } }>(`stats/${site.id}/report?period=${period}&report=${encodeURIComponent(report)}&limit=5000`);
    const spec = EXPORTS[report] ?? dimExport(report);
    const range = r.period ? `${r.period.from}-to-${r.period.to}` : period;
    downloadCsv(`${slug(site.name)}-${spec.file}-${range}.csv`, spec.header, r.rows.map(spec.row));
  };

  const run = async (reports: string[]) => {
    setBusy(reports.length > 1 ? 'all' : reports[0]);
    setMsg(null);
    try {
      for (const r of reports) await one(r);
      setMsg({ kind: 'ok', text: reports.length > 1 ? `${reports.length} CSV files downloaded.` : 'CSV downloaded.' });
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <section className="na-card na-panel" aria-labelledby="na-export-title">
        <div className="na-card-head">
          <h2 id="na-export-title">Export stats as CSV</h2>
          <div className="na-actions">
            <label className="na-sr" htmlFor="na-export-period">
              Date range
            </label>
            <select id="na-export-period" className="na-select-sm" value={period} onChange={(e) => setPeriod(e.target.value)}>
              {periods.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <button className="na-btn na-btn-sm na-btn-primary" type="button" disabled={!!busy} onClick={() => run(REPORTS.map(([k]) => k))}>
              {busy === 'all' ? 'Downloading…' : 'Download all'}
            </button>
          </div>
        </div>
        <p className="na-muted">Every row of each report, ready for a spreadsheet. Your browser may ask once to allow several downloads.</p>
        {msg && (
          <div className={'na-notice ' + (msg.kind === 'ok' ? 'is-ok' : 'is-error')} role={msg.kind === 'ok' ? 'status' : 'alert'}>
            {msg.text}
          </div>
        )}
        <ul className="na-export-grid">
          {REPORTS.map(([k, l]) => (
            <li key={k}>
              <span>{l}</span>
              <button className="na-btn na-btn-sm" type="button" disabled={!!busy} onClick={() => run([k])} aria-label={`Download ${l} as CSV`}>
                {busy === k ? '…' : 'CSV'}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <MoveData site={site} />

      <section className="na-card na-panel" aria-labelledby="na-import-title">
        <h2 id="na-import-title">Import from Google Analytics</h2>
        <p className="na-muted">Bring in daily totals from Google Analytics 4 for the time before this site was counted here. Your own data always wins where both exist.</p>
        <div>
          <a className="na-btn" href={href(`/site/${site.id}/settings/integrations`)}>
            Import from Google Analytics
          </a>
        </div>
      </section>

      <section className="na-card na-panel" aria-labelledby="na-archive-title2">
        <h2 id="na-archive-title2">Raw archive</h2>
        {archive === false && (
          <p className="na-muted">
            The archive is off. Turn it on in <a href={href('/settings/data')}>Settings › Data &amp; API</a> to keep every visit, month by month, in your own Cloudflare R2 storage.
          </p>
        )}
        {archive && months && months.length === 0 && <p className="na-muted">Nothing archived yet. Months move here once they are older than the history setting.</p>}
        {archive && months && months.length > 0 && (
          <ul className="na-share-list">
            {months.map((m) => (
              <li key={m.month}>
                <div className="na-grow">
                  <strong>{m.month}</strong> <span className="na-muted na-small">· {(m.size / 1024).toFixed(0)} KB, gzipped JSON lines</span>
                </div>
                <a className="na-btn na-btn-sm" href={`${boot.restUrl}sites/${site.id}/archive/${m.month}?_wpnonce=${boot.nonce}`}>
                  Download
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

interface LocationInfo {
  coverage: { days: number; visits: number; country: number; region: number; city: number };
  mode: string;
  cloudflare: { token: boolean; error: string; zones: { domain: string; zone: string; zone_id: string; state: 'on' | 'off' | 'conflict' | 'unreadable' | 'elsewhere' | 'unknown'; note: string }[] };
}

const pct = (part: number, all: number) => (all ? Math.round((part / all) * 100) : 0);

/** Region and city: how much recent traffic has them, and one click to turn on Cloudflare's location headers. */
export function LocationData({ site }: { site: Site }) {
  const [info, setInfo] = useState<LocationInfo | null>(null);
  const [geo, setGeo] = useState<GeoStatus | null>(null);
  useEffect(() => {
    api<GeoStatus>('settings/geo')
      .then(setGeo)
      .catch(() => setGeo(null));
  }, []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState('');
  const [done, setDone] = useState('');

  const load = () =>
    api<LocationInfo>(`sites/${site.id}/locations`)
      .then(setInfo)
      .catch((e: Error) => setError(e.message));
  useEffect(() => {
    void load();
  }, [site.id]);
  // Opened from the dashboard's "Check location data" link: bring this card into view.
  useEffect(() => {
    if (info && window.location.hash.includes('focus=locations')) document.getElementById('locations')?.scrollIntoView({ block: 'start' });
  }, [!!info]);

  const turnOn = async () => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      const r = await api<LocationInfo>(`sites/${site.id}/locations`, { method: 'POST', body: token ? { token } : {} });
      setInfo(r);
      setToken('');
      setDone('Turned on. New visits forwarded by this site will include region and city within a minute.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const c = info?.coverage;
  const zones = info?.cloudflare.zones ?? [];
  const inAccount = zones.filter((z) => z.zone_id);
  const off = inAccount.filter((z) => z.state === 'off');
  const elsewhere = zones.filter((z) => !z.zone_id);
  const label: Record<string, string> = { on: 'On', off: 'Off', conflict: 'Blocked by another setting', unreadable: 'Cannot check', elsewhere: 'Not in your Cloudflare account', unknown: 'Unknown' };

  return (
    <section className="na-card na-panel" id="locations" aria-labelledby="na-loc-title">
      <h2 id="na-loc-title">Regions and cities</h2>
      <p className="na-muted">
        Visits that reach your tracking domain directly always come with country, region and city from Cloudflare. Visits forwarded by the website’s own server (the connector’s “Serve from this site”, or a proxy config) carry them through
        Cloudflare’s <strong>Add visitor location headers</strong>, which the plugin turns on for websites in your Cloudflare account.
      </p>
      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}
      {done && (
        <div className="na-notice is-ok" role="status">
          {done}
        </div>
      )}
      {!info && !error && <p className="na-muted">Checking…</p>}
      {c && (
        <dl className="na-deflist">
          <div>
            <dt>Visits, last {c.days} days</dt>
            <dd>{c.visits}</dd>
          </div>
          <div>
            <dt>With country</dt>
            <dd>{pct(c.country, c.visits)}%</dd>
          </div>
          <div>
            <dt>With region</dt>
            <dd>{pct(c.region, c.visits)}%</dd>
          </div>
          <div>
            <dt>With city</dt>
            <dd>{pct(c.city, c.visits)}%</dd>
          </div>
        </dl>
      )}
      <div className="na-notice is-ok" role="status">
        {geoOn(geo) ? (
          <span>
            Visits are placed by Cloudflare first (also through the connector, with the browser’s place ticket)
            {geo?.edge?.online?.service && geo.edge.online.service !== 'maxmind' ? `, then by ${ONLINE[geo.edge.online.service as OnlineName]?.name ?? geo.edge.online.service}` : ''}
            {geo?.edge?.meta && geo.maxmind?.build ? ', then by the MaxMind database' : ''}.
          </span>
        ) : (
          <span>
            Visits are placed by Cloudflare, also through the connector (the browser’s place ticket). Visits whose browser cannot reach the tracking domain are counted without a region;{' '}
            <a href={href('/settings/data') + '?focus=city-lookup'}>an online lookup or database in Data &amp; API</a> covers those too (once, for all websites).
          </span>
        )}
      </div>
      {info && info.mode === 'route' && <p className="na-muted na-small">This site is routed to your Worker on Cloudflare, so region and city arrive without any extra setting.</p>}
      {info && zones.length > 0 && (
        <ul className="na-site-list">
          {zones.map((z) => (
            <li key={z.domain + z.zone}>
              <div className="na-grow">
                <strong>{z.zone || z.domain}</strong>
                <div className="na-muted na-small">{z.zone ? 'Region and city data' : 'Domain'}</div>
                {z.note && <div className="na-field-error">{z.note}</div>}
              </div>
              <span className={'na-status' + (z.state === 'on' ? ' is-good' : '')}>{label[z.state]}</span>
            </li>
          ))}
        </ul>
      )}
      {info && off.length > 0 && (
        <div className="na-stack">
          {!info.cloudflare.token && (
            <div className="na-field">
              <label htmlFor="na-loc-token">Cloudflare token (used for this change only)</label>
              <input id="na-loc-token" type="password" className="is-mono" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
            </div>
          )}
          <div>
            <button className="na-btn na-btn-primary" type="button" onClick={turnOn} disabled={busy || (!info.cloudflare.token && !token.trim())}>
              {busy ? 'Turning on…' : `Turn on in Cloudflare${off.length > 1 ? ` (${off.length} zones)` : ''}`}
            </button>
          </div>
          <p className="na-muted na-small">Normally done for you when the site is added and on every Update platform. It changes nothing else on the zone.</p>
        </div>
      )}
      {info && elsewhere.length > 0 && !geoOn(geo) && (
        <details className="na-details">
          <summary>Website on Cloudflare in someone else’s account?</summary>
          <ol className="na-howto">
            <li>In that Cloudflare account, open the website’s domain.</li>
            <li>Go to Rules › Settings › Managed Transforms.</li>
            <li>Turn on “Add visitor location headers”.</li>
          </ol>
          <p className="na-muted na-small">Not on Cloudflare at all? Visits forwarded by its server keep country only. Remove the proxy (visits then go to your tracking domain) to get region and city.</p>
        </details>
      )}
    </section>
  );
}
