// The pages beside a site's dashboard (Sessions, Errors, Speed, Clicks…): one tab bar, a period
// picker, and a loader for the extra reports. Used by wp-admin and the client portal alike.

import { useEffect, useState, type ReactNode } from 'react';
import type { Filters, Period, Site } from '../../types';
import { PeriodPicker } from '../../ui/PeriodPicker';
import { SetupNeeded } from '../SetupNeeded';
import type { DashboardSource } from '../dashboard/source';

export type ToolKey = '' | 'summary' | 'sessions' | 'retention' | 'clicks' | 'heatmaps' | 'feedback' | 'recordings' | 'errors' | 'speed' | 'dashboards' | 'experiments' | 'query' | 'seo';

/** Every page a site can have, with the extra feature (Site settings › Extra features) each needs. */
export const TOOLS: { key: ToolKey; label: string; needs?: string; agencyOnly?: boolean }[] = [
  { key: '', label: 'Dashboard' },
  { key: 'summary', label: 'Summary' },
  { key: 'seo', label: 'SEO' },
  { key: 'sessions', label: 'Sessions' },
  { key: 'retention', label: 'Retention' },
  { key: 'dashboards', label: 'Dashboards' },
  { key: 'clicks', label: 'Clicks', needs: 'byr' },
  { key: 'heatmaps', label: 'Heatmaps', needs: 'mo' },
  { key: 'feedback', label: 'Feedback', needs: 'fs' },
  { key: 'recordings', label: 'Recordings', needs: 'p' },
  { key: 'errors', label: 'Errors', needs: 'e' },
  { key: 'speed', label: 'Speed', needs: 'v' },
  { key: 'experiments', label: 'Experiments', needs: 'g' },
  { key: 'query', label: 'Query', agencyOnly: true },
];

/** Whether a site has any of the features a page needs. */
export const hasFeature = (site: Site | null, needs?: string) => !needs || [...needs].some((c) => (site?.addons ?? '').includes(c));

/** The site's pages as tabs. Pages that need a feature the site lacks show only to the agency. */
export function SiteTabs({ site, source, current, id }: { site: Site | null; source: DashboardSource; current: ToolKey; /** The site's id, for the links while the site itself is still loading. */ id?: string }) {
  const sid = site?.id ?? id ?? '';
  if (!source.tools) return null;
  const tools = source.tools;
  const shown = TOOLS.filter((t) => tools.keys.includes(t.key) && (tools.manage || (!t.agencyOnly && hasFeature(site, t.needs))));
  return (
    <nav className="na-site-tabs na-no-print" aria-label="Site pages">
      {shown.map((t) => (
        <a key={t.key} href={tools.href(sid, t.key)} onClick={tools.go?.(sid, t.key)} className={'na-site-tab' + (t.key === current ? ' is-on' : '') + (!hasFeature(site, t.needs) ? ' is-off' : '')} aria-current={t.key === current ? 'page' : undefined} title={!hasFeature(site, t.needs) ? 'Turned off for this site' : undefined}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}

export interface ToolProps {
  id: string;
  source: DashboardSource;
}

/**
 * A page with the site's header, tabs and a period picker. `load` fetches the page's data for a
 * period; `children` draws it.
 */
export function ToolFrame<T>({
  id,
  source,
  tool,
  intro,
  load,
  needs,
  children,
  noPeriod,
  deps = [],
  filters,
  defaultPeriod = '30d',
}: {
  id: string;
  source: DashboardSource;
  tool: ToolKey;
  intro: ReactNode;
  load: (period: string) => Promise<{ data: T; period?: Period }>;
  /** An extra feature the page reads; without it a note says how to turn it on. */
  needs?: string;
  children: (data: T, ctx: { period: string; site: Site; reload: () => void }) => ReactNode;
  noPeriod?: boolean;
  deps?: unknown[];
  filters?: Filters;
  defaultPeriod?: string;
}) {
  const [site, setSite] = useState<Site | null>(null);
  const [period, setPeriod] = useState(defaultPeriod);
  const [customOpen, setCustomOpen] = useState(false);
  const [data, setData] = useState<T | null>(null);
  const [range, setRange] = useState<Period | undefined>();
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const label = TOOLS.find((t) => t.key === tool)?.label ?? '';

  useEffect(() => {
    source
      .site(id)
      .then(setSite)
      .catch((e: Error) => setError(e.message));
  }, [id]);
  useEffect(() => {
    if (site) document.title = `${label} · ${site.name}${source.brand ? ' · ' + source.brand : ''}`;
  }, [site, label]);
  // A new site starts empty; anything else keeps what is shown (and the controls in it) while the
  // new data loads, so focus and typing are not lost. Only the latest request's answer is used.
  const [busy, setBusy] = useState(false);
  useEffect(() => setData(null), [id]);
  useEffect(() => {
    let alive = true;
    setError('');
    setBusy(true);
    load(period)
      .then((r) => {
        if (!alive) return;
        setData(r.data);
        setRange(r.period);
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [id, period, version, JSON.stringify(filters ?? {}), ...deps]);

  const off = needs && site && !hasFeature(site, needs);
  return (
    <div className="na-screen">
      {source.crumb && (
        <nav className="na-crumbs na-no-print" aria-label="Breadcrumb">
          <a href={source.crumb.href}>{source.crumb.label}</a> / {site ? <a href={source.tools?.href(id, '') ?? '#'} onClick={source.tools?.go?.(id, '')}>{site.name}</a> : <span>…</span>} / <span>{label}</span>
        </nav>
      )}
      <div className="na-page-head na-dash-head">
        <div className="na-title-row">
          <h1>{site?.name ?? 'Site'}</h1>
          {site && <span className="na-pill">{site.domains.join(', ')}</span>}
        </div>
        {site && source.actions && <div className="na-head-actions na-no-print">{source.actions(site)}</div>}
      </div>
      <SiteTabs site={site} id={id} source={source} current={tool} />
      <div className="na-tool-head">
        <div className="na-muted na-tool-intro">{intro}</div>
        {!noPeriod && <PeriodPicker period={period} range={range} onChange={setPeriod} customOpen={customOpen} setCustomOpen={setCustomOpen} />}
      </div>
      {off && (
        <div className="na-notice is-warn" role="status">
          This feature is off for {site.name}.{' '}
          {source.tools?.settings ? (
            <>
              Turn it on in <a href={source.tools.settings(id)}>Site settings › Extra features</a>; it starts counting from the next visit.
            </>
          ) : (
            'Ask your agency to turn it on.'
          )}
        </div>
      )}
      {error && <SetupNeeded message={error} />}
      {!data && !error && <p className="na-muted">Loading…</p>}
      {data && site && (
        <div className={'na-tool-body' + (busy ? ' is-busy' : '')} aria-busy={busy}>
          {children(data, { period, site, reload: () => setVersion((v) => v + 1) })}
        </div>
      )}
    </div>
  );
}

/** A small "x of y" bar for shares (good / needs improvement / poor and the like). */
export function Stacked({ parts, label }: { parts: { value: number; tone: 'good' | 'ni' | 'poor' }[]; label: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div className="na-stacked" role="img" aria-label={label}>
      {parts.map((p, i) => (p.value > 0 ? <span key={i} className={'is-' + p.tone} style={{ width: `${(p.value / total) * 100}%` }} /> : null))}
    </div>
  );
}

export const when = (ms: number) => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
