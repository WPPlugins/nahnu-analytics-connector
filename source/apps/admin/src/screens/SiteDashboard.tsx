import { listLogo, logo } from '../ui/logos';
import { ExploreCard } from './dashboard/Explore';
import { CombinedSitesCard } from './dashboard/CombinedSites';
import { PropsDialog } from './dashboard/PropsDialog';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CORE_PARTS, customPeriod, FILTER_LABELS, isLive, PERIOD_KEYS, type CompareMode, type Filters, type Overview, type Site } from '../types';
import { BarList, Tabs } from '../ui/BarList';
import { LineChart } from '../ui/charts';
import { downloadCsv, slug } from '../ui/csv';
import { change, duration, full, money, num } from '../ui/format';
import { day } from '../ui/money';
import { flag, placeLabel } from '../ui/places';
import { warmWorldMap, WorldMap } from '../ui/WorldMap';
import { WhenVisible } from '../ui/WhenVisible';
import { convert, ratesWhen, siteRevenue, useRates } from '../ui/fx';
import { PeriodPicker, shiftPeriod } from '../ui/PeriodPicker';
import { FilterDialog, filterLabel, opWord, splitFilter } from '../ui/FilterDialog';
import { SetupNeeded } from './SetupNeeded';
import { connectionLost, isConnectionError, isOffline, useConnection } from '../connection';
import type { DashboardSource, Segment } from './dashboard/source';
import { RefreshPicker, refreshMs, useRefreshEvery } from '../refresh';
import { dimExport, EXPORTS } from './dashboard/exports';
import { Details } from './dashboard/Details';
import { CARD_ROWS, EVENT_KINDS, GoalsEventsDialog, ShowMore, type GoalsTab } from './dashboard/GoalsEventsDialog';
import { NoteButton } from './dashboard/NoteButton';
import { SiteTabs } from './tools/Frame';

export { dimExport, EXPORTS, type DashboardSource, type Segment };
import { GoalsButton } from './GoalsDialog';
import { siteSettingsHref } from './SiteSettings';
import { FunnelCard, JourneyCard, KeywordsCard } from './Insights';
import { IndexingCard, SearchCard, TermsCard } from './Search';
import { SuggestionsCard } from './Suggestions';
import { AiSearchCard } from './AiSearch';
import { ConversionPathsCard } from './ConversionPaths';
import { NotFoundCard } from './NotFound';
import { LinkedCard } from './LinkedSites';
import { ShortLinksCard } from './ShortLinks';
import { LayoutDialog, resolveLayout, WIDGETS, type WidgetId } from './dashboard/Layout';
import type { DashLayout } from '../types';
import { Delta } from './Sites';

type Metric = 'visitors' | 'visits' | 'pageviews';

type UtmDim = 'campaign' | 'utm_source' | 'utm_medium' | 'term' | 'content';
const UTM_DIMS: [UtmDim, string][] = [
  ['campaign', 'UTM campaigns'],
  ['utm_source', 'UTM sources'],
  ['utm_medium', 'UTM mediums'],
  ['term', 'UTM terms'],
  ['content', 'UTM contents'],
];

/**
 * The dashboard loads in three parts, so a busy site shows its numbers at once: the totals and
 * chart first, then the lists of sources and pages, then places, devices and events. Each part
 * asks the edge for just those (overview `only`); widgets still waiting show a skeleton.
 */
const PARTS = {
  core: CORE_PARTS,
  lists: ['breakdowns.channel', 'breakdowns.source', 'breakdowns.ai', 'breakdowns.campaign', 'breakdowns.utm_source', 'breakdowns.utm_medium', 'breakdowns.term', 'breakdowns.content', 'breakdowns.entry', 'breakdowns.exit', 'breakdowns.hostname', 'pages'],
  more: ['breakdowns.country', 'breakdowns.region', 'breakdowns.city', 'breakdowns.device', 'breakdowns.browser', 'breakdowns.os', 'breakdowns.browser_version', 'breakdowns.os_version', 'events', 'propKeys'],
} as const;
type Part = keyof typeof PARTS;
const ALL_PARTS: Part[] = ['core', 'lists', 'more'];
/** What each widget needs before it can show. Widgets not listed load their own data. */
const NEEDS: Partial<Record<WidgetId, Part[]>> = { kpis: ['core'], sources: ['lists'], pages: ['lists'], locations: ['more'], devices: ['more'], goals: ['core', 'more'] };

/** Puts a part's answer into what is shown. */
function mergePart(base: Overview, part: Part, d: Overview): Overview {
  if (part === 'core') return { ...d, breakdowns: base.breakdowns, pages: base.pages, events: base.events, propKeys: base.propKeys };
  const b = { ...base.breakdowns } as Record<string, unknown>;
  for (const k of PARTS[part]) if (k.startsWith('breakdowns.')) b[k.slice(11)] = (d.breakdowns as Record<string, unknown>)[k.slice(11)] ?? [];
  return { ...base, breakdowns: b as Overview['breakdowns'], ...(part === 'lists' ? { pages: d.pages } : { events: d.events, propKeys: d.propKeys }) };
}

/** A card's shape while its numbers are on their way. */
export function SkeletonCard({ label, chart }: { label: string; chart?: boolean }) {
  return (
    <section className={'na-card na-skeleton' + (chart ? ' is-chart' : '')} aria-busy="true" aria-label={`${label}: loading`}>
      {chart ? (
        <div className="na-skel-kpis">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className="na-skel-block" />
          ))}
        </div>
      ) : (
        <span className="na-skel-line is-title" />
      )}
      {chart ? (
        <span className="na-skel-chart" />
      ) : (
        [92, 74, 61, 48, 37, 26].map((w) => <span key={w} className="na-skel-line" style={{ width: w + '%' }} />)
      )}
    </section>
  );
}

/** A card whose numbers could not be loaded (after asking again): says so, with a way to try again. */
function PartFailed({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <section className="na-card na-part-failed" aria-label={`${label}: could not load`}>
      <h2 className="na-small">{label}</h2>
      <p className="na-muted na-small">These numbers did not load this time.</p>
      <button type="button" className="na-btn na-btn-sm" onClick={onRetry}>
        Try again
      </button>
    </section>
  );
}

/** Where the dashboard gets its data. wp-admin, the client portal and share links pass different sources. */

/** Periods that run up to and including today (their last day is today, so far). */
const ENDS_TODAY = new Set(['today', '7d', '28d', '30d', '91d', 'month', '6mo', '12m', 'year', 'all', '24h']);
/** The last day of a period: "today" when it runs up to now. */
const throughDay = (p: { key?: string; to: string }) => (p.key && ENDS_TODAY.has(p.key) ? 'today' : day(p.to));
/** The dates a period covers, as shown over the chart: "Today", or "Oct 30 – today". */
const rangeText = (p: { key?: string; from: string; to: string }) =>
  p.key === '24h' ? 'The last 24 hours, up to now' : p.from === p.to ? (p.key && ENDS_TODAY.has(p.key) ? 'Today' : day(p.from)) : `${day(p.from)} – ${throughDay(p)}`;

export function SiteDashboard({ id, source }: { id: string; source: DashboardSource }) {
  const every = useRefreshEvery(source.refresh?.every);
  const [site, setSite] = useState<Site | null>(() => source.siteHint?.(id) ?? null);
  // The site id the server last answered for (a remembered site is shown meanwhile, then replaced).
  const siteFresh = useRef('');
  const [data, setData] = useState<Overview | null>(null);
  // The parts of the overview on screen for the current period and filters (see PARTS).
  const [parts, setParts] = useState<Set<Part>>(new Set());
  // This person's choice (Settings › Appearance › Website dashboards), else the last 30 days.
  const [period, setPeriod] = useState(() => source.defaultPeriod?.() || '30d');
  const [error, setError] = useState('');
  const [metric, setMetric] = useState<Metric>('visitors');
  const [sourceTab, setSourceTab] = useState<'channel' | 'source' | 'ai' | 'campaign'>('channel');
  const [utmTab, setUtmTab] = useState<UtmDim>('campaign');
  const [pageTab, setPageTab] = useState<'pages' | 'entry' | 'exit' | 'hostname'>('pages');
  const [placeTab, setPlaceTab] = useState<'map' | 'country' | 'region' | 'city'>('map');
  const [deviceTab, setDeviceTab] = useState<'device' | 'browser' | 'os'>('device');
  const [customOpen, setCustomOpen] = useState(false);
  const [filterEdit, setFilterEdit] = useState<{ key?: string } | null>(null);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [propKey, setPropKey] = useState('');
  const [propRows, setPropRows] = useState<{ name: string; visitors: number; total?: number }[] | null>(null);
  const [interval, setInterval_] = useState<'' | 'hour' | 'day' | 'week' | 'month'>('');
  const [more, setMore] = useState<GoalsTab | null>(null);
  const [propsOpen, setPropsOpen] = useState(false);
  const [details, setDetails] = useState<{ report: string; title: string; label: string; filter: string } | null>(null);
  const [filters, setFilters] = useState<Filters>({});
  const [filterNames, setFilterNames] = useState<Record<string, string>>({});
  const [compare, setCompare] = useState<CompareMode>('previous');
  const [exporting, setExporting] = useState('');
  const [version, setVersion] = useState(0);
  // Top pages with their hostname (a website on several addresses): read when turned on.
  const [fullAddr, setFullAddr] = useState(false);
  const [fullRows, setFullRows] = useState<{ name: string; host: string; path: string; visitors: number; views: number }[] | null>(null);
  const [fullError, setFullError] = useState('');
  useEffect(() => {
    if (!fullAddr || pageTab !== 'pages') return;
    let alive = true;
    setFullError('');
    source
      .report(id, 'fullpages', period, { filters, compare })
      .then((r) => alive && setFullRows(r.rows as unknown as NonNullable<typeof fullRows>))
      .catch((e: Error) => alive && (setFullRows(null), setFullError(e.message)));
    return () => {
      alive = false;
    };
  }, [fullAddr, pageTab, id, period, JSON.stringify(filters), compare, version]);
  // The site's widget order and hidden widgets (null: the default).
  const [saved, setSaved] = useState<DashLayout | null>(null);
  const [layoutReady, setLayoutReady] = useState(!source.layout);
  const [customizing, setCustomizing] = useState(false);
  const layout = resolveLayout(saved);
  const fx = useRates(source.rates);
  // A lost connection shows no error: what is on screen stays, and it all loads again when it is back.
  const offline = useConnection(() => setVersion((v) => v + 1));
  // `quiet`: numbers are on screen already (an update, or a part after the totals): they stay, and
  // the next update tries again, instead of an error replacing a working dashboard.
  const failed = (e: Error, quiet = false) => {
    if (isConnectionError(e)) connectionLost();
    else if (!quiet) setError(e.message);
  };
  // Parts that could not be loaded even after asking again: their cards offer to try once more.
  const [stuck, setStuck] = useState<Set<Part>>(new Set());

  const addFilter = (key: string) => (value: string, name: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setFilterNames((n) => ({ ...n, [key]: name }));
  };
  const dropFilter = (key: string) =>
    setFilters((f) => {
      const next = { ...f };
      delete next[key];
      return next;
    });

  // Without a combined first load, the site comes on its own.
  useEffect(() => {
    if (source.first || (site?.id === id && siteFresh.current === id)) return;
    source
      .site(id)
      .then((s) => {
        siteFresh.current = id;
        setSite(s);
      })
      .catch(failed);
  }, [id, version]);

  useEffect(() => {
    if (!source.layout) return;
    let alive = true;
    source.layout
      .get(id)
      .then((l) => alive && setSaved(l))
      .catch(() => alive && setSaved(null))
      .finally(() => alive && setLayoutReady(true));
    return () => {
      alive = false;
    };
  }, [id]);

  const filterKey = JSON.stringify(filters);
  const loadedFor = useRef('');
  // What the parts on screen are for: a new period or filter starts over with skeletons.
  const shownFor = useRef('');
  useEffect(() => {
    let alive = true;
    const forKey = JSON.stringify([id, period, filterKey, compare, interval]);
    if (shownFor.current !== forKey) setParts(new Set());
    setStuck(new Set());
    // One load at a time: a timer that fires while a slow answer is still on its way waits for it.
    let inFlight = 0;
    const load = () => {
      if (inFlight > 0) return;
      // In parts only while the cards are empty; updates come in one request.
      const staged = shownFor.current !== forKey;
      // A tab in the background does not poll; it catches up when shown again.
      if ((document.hidden || isOffline()) && loadedFor.current === id) return;
      const ask = (part: Part | null) => {
        const o = { filters, compare, interval, ...(part ? { only: [...PARTS[part]] } : {}) };
        const firstLoad = source.first && loadedFor.current !== id && part !== 'lists' && part !== 'more';
        return firstLoad
          ? source.first!(id, period, o).then((d) => {
              if (alive) {
                setSite(d.site);
                if (d.segments) setSegments(d.segments);
              }
              return d as Overview;
            })
          : source.stats(id, period, o);
      };
      const shown = (part: Part | null, d: Overview) => {
        if (!alive) return;
        loadedFor.current = id;
        shownFor.current = forKey;
        setData((prev) => (part === null || !prev ? (part === null || part === 'core' ? d : prev) : mergePart(prev, part, d)));
        setParts((p) => new Set([...p, ...(part === null ? ALL_PARTS : [part])]));
        setStuck((x) => (x.size ? new Set() : x));
        setError('');
      };
      const track = <T,>(p: Promise<T>): Promise<T> => {
        inFlight++;
        return p.finally(() => inFlight--);
      };
      // Something on screen for these dates and filters already: a failed update keeps it.
      const onScreen = () => shownFor.current === forKey;
      if (!staged) {
        void track(ask(null))
          .then((d) => shown(null, d))
          .catch((e: Error) => alive && failed(e, onScreen()));
        return;
      }
      // A part that fails is asked once more, then with the whole overview; only then does its
      // card say it could not load (with a button to try again). The totals stay either way.
      const askPart = (part: 'lists' | 'more', again: number, early?: Promise<Overview>): Promise<void> =>
        (early ?? ask(part))
          .then((x) => shown(part, x))
          .catch(async (e: Error) => {
            if (!alive) return;
            if (isConnectionError(e)) return failed(e);
            if (again > 0) {
              await new Promise((r) => window.setTimeout(r, 1500));
              if (alive) return askPart(part, again - 1);
              return;
            }
            try {
              const all = await ask(null);
              shown(null, all);
            } catch (e2) {
              if (!alive) return;
              if (isConnectionError(e2)) return failed(e2 as Error);
              setStuck((x) => new Set([...x, part]));
            }
          });
      warmWorldMap();
      // Every part is asked at once; the totals and chart show first, and the lists fill in as
      // they arrive (never before the totals, and never holding them up).
      const early = (['lists', 'more'] as const).map((part) => {
        const p = ask(part);
        p.catch(() => undefined); // Dealt with below, once the totals are shown.
        return [part, p] as const;
      });
      void track(
        ask('core')
          .then((d) => {
            shown('core', d);
            return Promise.all(early.map(([part, p]) => askPart(part, 1, p)));
          })
          .catch((e: Error) => alive && failed(e, onScreen())),
      );
    };
    load();
    // Updates as often as this person chose (every 30 seconds unless they chose); the right-now
    // views at least every 10 seconds.
    const ms = refreshMs(every, isLive(period) ? 'live' : 'site');
    const timer = ms ? window.setInterval(load, ms) : 0;
    const onShow = () => !document.hidden && load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      alive = false;
      if (timer) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [id, period, filterKey, compare, version, interval, every]);

  useEffect(() => {
    if (source.first) return; // Came with the first load.
    source.segments
      ?.list(id)
      .then(setSegments)
      .catch(() => setSegments([]));
  }, [id, version]);
  const sameFilters = (a: Filters, b: Filters) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const activeSegment = segments.find((g) => Object.keys(filters).length > 0 && sameFilters(g.filters, filters));
  const saveSegment = async () => {
    const name = window.prompt('Name this segment (for example "Paid traffic, US"):');
    if (!name?.trim() || !source.segments) return;
    try {
      setSegments(await source.segments.save(id, { name: name.trim(), filters, names: filterNames }));
    } catch (e) {
      failed(e as Error);
    }
  };

  // Values of the chosen custom property: the one set to show first (when seen in this period), or the most used.
  const shownFirst = saved?.prop ?? '';
  const firstProp = data?.propKeys?.some((p) => p.name === shownFirst) ? shownFirst : (data?.propKeys?.[0]?.name ?? '');
  const showFirst = async (name: string) => {
    if (!source.layout?.save) return;
    const next = { order: layout.order, hidden: [...layout.hidden], ...(name ? { prop: name } : {}) };
    setSaved(await source.layout.save(id, next));
  };
  useEffect(() => {
    const key = propKey || firstProp;
    if (!key) return setPropRows(null);
    let alive = true;
    source
      .report(id, 'prop:' + key, period, { filters, compare, interval })
      .then((r) => alive && setPropRows(r.rows as { name: string; visitors: number; total?: number }[]))
      .catch(() => alive && setPropRows([]));
    return () => {
      alive = false;
    };
  }, [id, propKey, firstProp, period, filterKey, data?.aggregate.pageviews]);

  // Keyboard shortcuts (press ? for the list): a letter picks a period, arrows step, C opens a
  // custom range, X toggles comparison, I changes the chart interval, Esc clears filters.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.shiftKey && /^[a-z]$/i.test(e.key)) return; // Shift+letter is typing, not a shortcut.
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, select, [contenteditable="true"], form, [role="dialog"]') || t.closest('dialog'))) return;
      const k = e.key.toLowerCase();
      const pad = (n: number) => String(n).padStart(2, '0');
      const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      if (PERIOD_KEYS[k]) {
        setPeriod(PERIOD_KEYS[k]);
        setCustomOpen(false);
      } else if (k === 'c') setCustomOpen(true);
      else if (k === 'p') {
        // The previous calendar month.
        const now = new Date();
        setPeriod(customPeriod(ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), ymd(new Date(now.getFullYear(), now.getMonth(), 0))));
      } else if (k === 'h') {
        // The last 24 hours: yesterday and today, by the hour.
        const now = new Date();
        setPeriod(customPeriod(ymd(new Date(now.getTime() - 86_400_000)), ymd(now)));
        setInterval_('hour');
      } else if (k === 'x' && !isLive(period)) setCompare((c) => (c === 'none' ? 'previous' : 'none'));
      else if (k === 'i' && data && !isLive(period)) {
        const span = Math.round((Date.parse(data.period.to) - Date.parse(data.period.from)) / 86_400_000) + 1;
        const list: ('hour' | 'day' | 'week' | 'month')[] = span <= 1 ? ['hour'] : span <= 31 ? ['hour', 'day', 'week'] : ['day', 'week', 'month'];
        const now = (interval || data.timeseries.interval) as (typeof list)[number];
        setInterval_(list[(list.indexOf(now) + 1) % list.length]);
      } else if (e.key === 'Escape' && Object.keys(filters).length) setFilters({});
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && data?.period) {
        const p = shiftPeriod(period, data.period, e.key === 'ArrowLeft' ? -1 : 1);
        if (p) setPeriod(p);
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [period, data?.period, data?.timeseries.interval, interval, filters]);

  // An interval that does not fit the new range falls back to the default.
  const days = data ? Math.round((Date.parse(data.period.to) - Date.parse(data.period.from)) / 86_400_000) + 1 : 0;
  const intervals: ['hour' | 'day' | 'week' | 'month', string][] =
    isLive(period) ? [] : days <= 1 ? [['hour', 'Hours']] : days <= 31 ? [['hour', 'Hours'], ['day', 'Days'], ['week', 'Weeks']] : [['day', 'Days'], ['week', 'Weeks'], ['month', 'Months']];
  useEffect(() => {
    if (interval && data && !intervals.some(([k]) => k === interval)) setInterval_('');
  }, [days, period]);

  useEffect(() => {
    if (site) document.title = site.name + (source.brand ? ' · ' + source.brand : '');
  }, [site]);

  const exportCsv = async (report: string) => {
    if (!site) return;
    setExporting(report);
    try {
      const { rows } = await source.report(id, report, period, { filters, compare, interval });
      const spec = EXPORTS[report] ?? dimExport(report);
      const range = data ? `${data.period.from}-to-${data.period.to}` : period;
      downloadCsv(`${slug(site.name)}-${spec.file}-${range}.csv`, spec.header, rows.map(spec.row));
    } catch (e) {
      failed(e as Error);
    } finally {
      setExporting('');
    }
  };

  const csv = (report: string, label: string) => (
    <button type="button" className="na-btn na-btn-sm na-csv" onClick={() => exportCsv(report)} disabled={!!exporting} aria-label={`Download ${label} as CSV`}>
      {exporting === report ? '…' : 'CSV'}
    </button>
  );

  const live = isLive(period);
  const liveWindow = period === 'now' ? 'last 5 min' : 'last 30 min';
  const a = data?.aggregate;
  // Sales in other currencies are added at today's rates (an estimate); All sites' currency is shown too.
  const rev = siteRevenue(a?.revenue ?? 0, data?.currency ?? '', data?.otherRevenue, fx);
  const inDisplay = fx?.display && fx.display !== rev.currency && rev.amount > 0 ? convert(rev.amount, rev.currency, fx.display, fx) : null;
  const p = data?.previous;
  const withDelta = data?.compare !== null;
  const kpis: { key: Metric | 'bounce' | 'duration' | 'vpv' | 'now'; label: string; value: string; delta: number | null; invert?: boolean }[] =
    a && p && live && data
      ? [
          { key: 'now', label: 'Current visitors', value: num(data.realtime.visitors), delta: null },
          { key: 'visitors', label: `Unique visitors (${liveWindow})`, value: num(a.visitors), delta: null },
          { key: 'pageviews', label: `Pageviews (${liveWindow})`, value: num(a.pageviews), delta: null },
        ]
      : a && p
      ? [
          { key: 'visitors', label: 'Unique visitors', value: num(a.visitors), delta: withDelta ? change(a.visitors, p.visitors) : null },
          { key: 'visits', label: 'Total visits', value: num(a.visits), delta: withDelta ? change(a.visits, p.visits) : null },
          { key: 'pageviews', label: 'Pageviews', value: num(a.pageviews), delta: withDelta ? change(a.pageviews, p.pageviews) : null },
          { key: 'vpv', label: 'Views per visit', value: String(a.viewsPerVisit), delta: withDelta ? change(a.viewsPerVisit, p.viewsPerVisit) : null },
          { key: 'bounce', label: 'Bounce rate', value: a.bounceRate + '%', delta: withDelta ? change(a.bounceRate, p.bounceRate) : null, invert: true },
          { key: 'duration', label: 'Visit duration', value: duration(a.visitDuration), delta: withDelta ? change(a.visitDuration, p.visitDuration) : null },
        ]
      : [];

  // With a goal, page or property filter, lists show each row's conversion rate.
  const goalFiltered = Object.keys(filters).some((k) => k === 'event' || k === 'page' || k.startsWith('prop:'));
  const crLabel = goalFiltered ? 'CR' : undefined;
  const rowOf = (r: { name: string; visitors: number; cr?: number }) => ({ name: r.name, value: r.visitors, extra: goalFiltered && r.cr !== undefined ? `${r.cr}%` : undefined });

  /** Under each list: Details (every row, searchable) and CSV. */
  const cardFoot = (report: string, title: string, filter: string) => (
    <div className="na-card-foot">
      <button type="button" className="na-link-btn" onClick={() => setDetails({ report, title, label: FILTER_LABELS[filter] ?? title, filter })}>
        Details
      </button>
      {csv(report, title.toLowerCase())}
    </div>
  );

  const metricLabel = { visitors: 'Visitors', visits: 'Visits', pageviews: 'Pageviews' }[metric];

  // The widgets, in the site's chosen order (Customize): each one, or null when it has nothing to show here.
  const ins = source.insights;
  const widgets: Partial<Record<WidgetId, ReactNode>> =
    data && a
      ? {
          kpis: (
            <section className="na-card na-card-flush" aria-label="Key numbers and chart">
              <div className="na-kpi-strip">
                {kpis.map((k) => {
                  const selectable = k.key === 'visitors' || k.key === 'visits' || k.key === 'pageviews';
                  const body = (
                    <>
                      <span className="na-kpi-label">{k.label}</span>
                      <span className="na-kpi-value">
                        {k.value} <Delta value={k.delta} invert={k.invert} />
                      </span>
                    </>
                  );
                  return selectable ? (
                    <button key={k.key} type="button" className={'na-kpi-tile' + (metric === k.key ? ' is-on' : '')} aria-pressed={metric === k.key} onClick={() => setMetric(k.key as Metric)}>
                      {body}
                    </button>
                  ) : (
                    <div key={k.key} className="na-kpi-tile">
                      {body}
                    </div>
                  );
                })}
              </div>
              <div className="na-chart-wrap">
                <div className="na-chart-head">
                  {data.compare ? (
                    <span className="na-muted na-small na-legend">
                      <span className="na-legend-now" aria-hidden="true" />
                      <span id="na-dash-range">{rangeText(data.period)}</span>
                      <span className="na-legend-cmp" aria-hidden="true" />
                      {data.period.key === '24h' ? (data.compare.mode === 'year' ? 'The same 24 hours a year earlier' : 'The 24 hours before') : data.compare.from === data.compare.to ? day(data.compare.from) : `${day(data.compare.from)} – ${day(data.compare.to)}`}
                    </span>
                  ) : (
                    <span className="na-muted na-small na-legend" id="na-dash-range">
                      {rangeText(data.period)}
                    </span>
                  )}
                  <div className="na-actions">
                    {intervals.length > 1 && (
                      <>
                        <label className="na-sr" htmlFor="na-interval">
                          Chart interval
                        </label>
                        <select id="na-interval" className="na-select-sm" value={interval || data.timeseries.interval} onChange={(e) => setInterval_(e.target.value as typeof interval)}>
                          {intervals.map(([k, l]) => (
                            <option key={k} value={k}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                    {source.notes && <NoteButton onAdd={async (d, t) => (await source.notes!.add(id, d, t), setVersion((v) => v + 1))} />}
                    {csv('timeseries', 'visitors over time')}
                  </div>
                </div>
                <LineChart
                  label={metricLabel}
                  hourly={data.timeseries.interval === 'minute' ? 'minute' : data.timeseries.interval === 'hour'}
                  interval={data.timeseries.interval}
                  points={data.timeseries.points.map((pt) => ({ t: pt.t, value: pt[metric] }))}
                  compare={data.compare?.timeseries.points.map((pt) => ({ t: pt.t, value: pt[metric] }))}
                  compareLabel={data.compare?.mode === 'year' ? 'a year earlier' : 'previous period'}
                  notes={data.notes}
                />
                {source.notes && data.notes && data.notes.length > 0 && (
                  <ul className="na-notes">
                    {data.notes.map((n) => (
                      <li key={n.id}>
                        <span className="na-muted">{day(n.day)}</span> {n.text}
                        <button
                          type="button"
                          className="na-link-btn"
                          aria-label={`Delete the note "${n.text}"`}
                          onClick={async () => window.confirm(`Delete the note "${n.text}"?`) && (await source.notes!.remove(id, n.id), setVersion((v) => v + 1))}
                        >
                          Delete
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          ),
          sources: (
            <section className="na-card" aria-label="Top sources">
              <div className="na-card-head">
                <h2>Top sources</h2>
                <div className="na-actions">
                  <Tabs
                    label="Source view"
                    value={sourceTab}
                    onChange={setSourceTab}
                    options={[
                      ['channel', 'Channels'],
                      ['source', 'Sources'],
                      ['ai', 'AI'],
                      ['campaign', 'Campaigns'],
                    ]}
                  />
                </div>
              </div>
              {sourceTab === 'campaign' && (
                <div className="na-subtabs">
                  <label className="na-sr" htmlFor="na-utm">
                    UTM tag
                  </label>
                  <select id="na-utm" className="na-select-sm" value={utmTab} onChange={(e) => setUtmTab(e.target.value as UtmDim)}>
                    {UTM_DIMS.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {(() => {
                const dim = sourceTab === 'campaign' ? utmTab : sourceTab;
                const label = sourceTab === 'campaign' ? UTM_DIMS.find(([k]) => k === utmTab)![1] : { channel: 'Channel', source: 'Source', ai: 'AI assistant' }[sourceTab];
                const filter = sourceTab === 'ai' ? 'source' : dim;
                return (
                  <>
                    <BarList extraLabel={crLabel}
                      nameLabel={label}
                      valueLabel="Visitors" total={a.visitors}
                      onPick={addFilter(filter)}
                      rows={(data.breakdowns[dim as keyof typeof data.breakdowns] ?? []).map((r) => {
                        const kind = dim === 'channel' ? 'channel' : dim === 'source' || dim === 'ai' ? 'source' : null;
                        return { ...rowOf(r), icon: (kind && listLogo(kind, r.name)) || undefined };
                      })}
                      empty={sourceTab === 'ai' ? 'No visits from AI assistants in this period.' : sourceTab === 'campaign' ? `No ${label.toLowerCase()} tags in this period.` : undefined}
                    />
                    {cardFoot(dim, label, filter)}
                  </>
                );
              })()}
            </section>
          ),
          pages: (
            <section className="na-card" aria-label="Top pages">
              <div className="na-card-head">
                <h2>Top pages</h2>
                <div className="na-actions">
                  <Tabs
                    label="Page view"
                    value={pageTab}
                    onChange={setPageTab}
                    options={[
                      ['pages', 'Pages'],
                      ['entry', 'Entry'],
                      ['exit', 'Exit'],
                      ...((data.breakdowns.hostname?.length ?? 0) > 1 || pageTab === 'hostname' ? ([['hostname', 'Hosts']] as ['hostname', string][]) : []),
                    ]}
                  />
                </div>
              </div>
              {pageTab === 'pages' && ((data.breakdowns.hostname?.length ?? 0) > 1 || fullAddr) && (
                <label className="na-check-row na-small na-full-addr">
                  <input type="checkbox" checked={fullAddr} onChange={(e) => setFullAddr(e.target.checked)} />
                  <span>Show the full address (with the hostname)</span>
                </label>
              )}
              {pageTab === 'pages' && fullAddr ? (
                fullError ? (
                  <p className="na-muted na-small">{fullError}</p>
                ) : !fullRows ? (
                  <p className="na-muted">Loading…</p>
                ) : (
                  <BarList
                    nameLabel="Address"
                    valueLabel="Visitors"
                    total={a.visitors}
                    extraLabel="Views"
                    mono
                    onPick={(key) => {
                      const r = fullRows.find((x) => x.name === key);
                      if (!r) return;
                      if (r.host) addFilter('hostname')(r.host, r.host);
                      addFilter('page')(r.path, r.path);
                    }}
                    rows={fullRows.slice(0, 10).map((r) => ({ name: r.name, value: r.visitors, extra: num(r.views) }))}
                  />
                )
              ) : pageTab === 'pages' ? (
                <BarList
                  nameLabel="Page"
                  valueLabel="Visitors" total={a.visitors}
                  extraLabel="Scroll"
                  mono
                  onPick={addFilter('page')}
                  rows={data.pages.map((r) => ({ name: r.name, value: r.visitors, extra: r.scroll === null ? undefined : r.scroll + '%' }))}
                />
              ) : (
                <BarList extraLabel={crLabel}
                  nameLabel={{ entry: 'Entry page', exit: 'Exit page', hostname: 'Hostname' }[pageTab]}
                  valueLabel="Visitors" total={a.visitors}
                  mono={pageTab !== 'hostname'}
                  onPick={addFilter(pageTab)}
                  rows={(data.breakdowns[pageTab] ?? []).map(rowOf)}
                />
              )}
              {cardFoot(pageTab, { pages: 'Pages', entry: 'Entry pages', exit: 'Exit pages', hostname: 'Hostnames' }[pageTab], pageTab === 'pages' ? 'page' : pageTab)}
            </section>
          ),
          locations: (
            <section className="na-card" aria-label="Locations">
              <div className="na-card-head">
                <h2>Locations</h2>
                <div className="na-actions">
                  <Tabs
                    label="Location view"
                    value={placeTab}
                    onChange={setPlaceTab}
                    options={[
                      ['map', 'Map'],
                      ['country', 'Countries'],
                      ['region', 'Regions'],
                      ['city', 'Cities'],
                    ]}
                  />
                </div>
              </div>
              {placeTab === 'map' ? (
                <WorldMap rows={data.breakdowns.country.filter((r) => r.name && r.name !== '(not set)')} onPick={addFilter('country')} />
              ) : (
                <BarList extraLabel={crLabel}
                  nameLabel={{ country: 'Country', region: 'Region', city: 'City' }[placeTab]}
                  valueLabel="Visitors" total={a.visitors}
                  onPick={addFilter(placeTab)}
                  rows={(data.breakdowns[placeTab] ?? []).slice(0, 10).map((r) => {
                    const p = placeLabel(placeTab, r.name);
                    return { ...rowOf(r), name: p.name, title: p.title, icon: flag(p.cc, p.region), key: r.name };
                  })}
                  empty={placeTab === 'country' ? undefined : `No ${placeTab === 'region' ? 'regions' : 'cities'} for this period yet.`}
                />
              )}
              {(placeTab === 'region' || placeTab === 'city') && source.canManageGoals && site && (data.breakdowns[placeTab]?.length ?? 0) < 3 && (
                <p className="na-muted na-small">
                  Missing regions or cities? <a href={siteSettingsHref(site.id, 'installation') + '?focus=locations'}>Check location data</a>.
                </p>
              )}
              {cardFoot(placeTab === 'map' ? 'country' : placeTab, { map: 'Countries', country: 'Countries', region: 'Regions', city: 'Cities' }[placeTab], placeTab === 'map' ? 'country' : placeTab)}
            </section>
          ),
          devices: (
            <section className="na-card" aria-label="Devices">
              <div className="na-card-head">
                <h2>Devices</h2>
                <div className="na-actions">
                  <Tabs
                    label="Device view"
                    value={deviceTab}
                    onChange={setDeviceTab}
                    options={[
                      ['device', 'Size'],
                      ['browser', 'Browser'],
                      ['os', 'OS'],
                    ]}
                  />
                </div>
              </div>
              {(() => {
                // Filtered to one browser or system: show its versions.
                const versions = deviceTab !== 'device' && filters[deviceTab];
                const dim = versions ? (`${deviceTab}_version` as const) : deviceTab;
                const label = versions ? (deviceTab === 'browser' ? 'Browser version' : 'OS version') : { device: 'Screen size', browser: 'Browser', os: 'Operating system' }[deviceTab];
                return (
                  <>
                    <BarList
                      extraLabel={crLabel}
                      nameLabel={label}
                      valueLabel="Visitors" total={a.visitors}
                      onPick={addFilter(dim)}
                      rows={(data.breakdowns[dim] ?? []).map((r) => ({ ...rowOf(r), icon: (deviceTab === 'device' ? listLogo('device', r.name) : logo(deviceTab, r.name)) || undefined }))}
                    />
                    {cardFoot(dim, label, dim)}
                  </>
                );
              })()}
            </section>
          ),
          goals: (
            <section className="na-card" aria-label="Goals and events">
              <div className="na-card-head">
                <h2>Goals &amp; events</h2>
                <div className="na-actions">
                  {rev.amount > 0 && (
                    <span
                      className="na-pill"
                      title={rev.converted.length ? `Includes ${rev.converted.map((o) => `${money(o.revenue, o.currency)} (≈ ${money(o.as, rev.currency)})`).join(', ')} converted at ${ratesWhen(fx)}${fx?.source ? ' from ' + fx.source : ''}.` : undefined}
                    >
                      Revenue {rev.converted.length ? '≈ ' : ''}
                      {money(rev.amount, rev.currency)}
                      {inDisplay !== null && ` · ≈ ${money(inDisplay, fx!.display)}`}
                      {rev.converted.length > 0 && <span className="na-muted"> · estimate</span>}
                    </span>
                  )}
                  {rev.left.length > 0 && (
                    <span className="na-pill" title="No exchange rate for these currencies, so they are not added to revenue. Choose another rate service under Settings › Data & API, or change the site's currency under Settings › General.">
                      Not in total: {rev.left.map((o) => money(o.revenue, o.currency)).join(', ')}
                    </span>
                  )}
                  {site && source.canManageGoals && <GoalsButton site={site} onChanged={() => setVersion((v) => v + 1)} />}
                  {data.events.length > 0 && csv('events', 'goals')}
                </div>
              </div>
              {(data.goals?.length ?? 0) > 0 && (
                <div className="na-table-wrap" tabIndex={0}>
                  <table className="na-table">
                    <caption className="na-caption">Your goals</caption>
                    <thead>
                      <tr>
                        <th scope="col">Goal</th>
                        <th scope="col">Reached by</th>
                        <th scope="col" className="na-num">
                          Visitors
                        </th>
                        <th scope="col" className="na-num">
                          Conv. rate
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.goals?.slice(0, CARD_ROWS).map((g) => (
                        <tr key={g.id}>
                          <td>
                            {g.kind === 'page' ? (
                              g.label
                            ) : (
                              <button type="button" className="na-bar-pick" onClick={() => addFilter('event')(g.match, g.match)} title={`Filter by ${g.match}`}>
                                {g.label}
                              </button>
                            )}
                          </td>
                          <td className="na-muted">
                            {g.kind === 'page' ? 'Visiting ' : 'Event '}
                            <code>{g.match}</code>
                          </td>
                          <td className="na-num">{full(g.visitors)}</td>
                          <td className="na-num">{g.rate}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <ShowMore total={data.goals!.length} exact onClick={() => setMore('goals')} />
                </div>
              )}
              {data.events.length === 0 ? (
                <p className="na-muted">
                  {(data.goals?.length ?? 0) > 0 ? 'No events in this period. ' : 'No events yet. '}
                  Outbound links, file downloads and form sends are recorded automatically, and with the connector WooCommerce and SureCart orders and form plugins set up their own goals; record anything else with{' '}
                  <code>{`${source.fn}('Signup')`}</code>.
                </p>
              ) : (
                <div className="na-table-wrap" tabIndex={0}>
                  <table className="na-table">
                    <thead>
                      <tr>
                        <th scope="col">Event</th>
                        <th scope="col">Type</th>
                        <th scope="col" className="na-num">
                          Visitors
                        </th>
                        <th scope="col" className="na-num">
                          Total
                        </th>
                        <th scope="col" className="na-num">
                          Conv. rate
                        </th>
                        <th scope="col" className="na-num">
                          Revenue
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.events.slice(0, CARD_ROWS).map((ev) => (
                        <tr key={ev.kind + ev.name}>
                          <td className="na-ellipsis" title={ev.name}>
                            <button type="button" className="na-bar-pick" onClick={() => addFilter('event')(ev.name, ev.name)} title={`Filter by ${ev.name}`}>
                              {ev.name || '(no name)'}
                            </button>
                          </td>
                          <td className="na-muted">{EVENT_KINDS[ev.kind] ?? ev.kind}</td>
                          <td className="na-num">{full(ev.visitors)}</td>
                          <td className="na-num">{full(ev.total)}</td>
                          <td className="na-num">{a.visitors ? ((ev.visitors / a.visitors) * 100).toFixed(1) + '%' : '—'}</td>
                          <td className="na-num">{ev.revenue ? money(ev.revenue, data.currency || 'USD') : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <ShowMore total={data.events.length} exact={data.events.length < 20} onClick={() => setMore('events')} />
                </div>
              )}
              {(data.propKeys?.length ?? 0) > 0 && (
                <div className="na-props">
                  <div className="na-card-head">
                    <h3>Properties</h3>
                    <div className="na-actions">
                      <label className="na-sr" htmlFor="na-prop-key">
                        Property
                      </label>
                      <select id="na-prop-key" className="na-select-sm" value={propKey || firstProp} onChange={(e) => setPropKey(e.target.value)}>
                        {[...data.propKeys!].sort((a, b) => Number(b.name === shownFirst) - Number(a.name === shownFirst)).map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name === shownFirst ? '★ ' : ''}
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <button type="button" className="na-btn na-btn-sm" onClick={() => setPropsOpen(true)} title="What sends each property, its values, and an AI review">
                        Where they come from
                      </button>
                    </div>
                  </div>
                  {propRows ? (
                    <BarList
                      nameLabel={propKey || firstProp}
                      valueLabel="Visitors" total={a.visitors}
                      extraLabel="Events"
                      onPick={addFilter('prop:' + (propKey || firstProp))}
                      rows={propRows.slice(0, CARD_ROWS).map((r) => ({ name: r.name, value: r.visitors, extra: r.total === undefined ? undefined : num(r.total) }))}
                    />
                  ) : (
                    <p className="na-muted">Loading…</p>
                  )}
                  <div className="na-card-foot">
                    {propRows && <ShowMore total={propRows.length} exact onClick={() => setMore('props')} />}
                    {csv('prop:' + (propKey || firstProp), ('Property ' + (propKey || firstProp)).toLowerCase())}
                  </div>
                </div>
              )}
            </section>
          ),
          suggestions: site && ins?.suggestions && (
            <WhenVisible key={'s' + version}>
              <SuggestionsCard siteId={site.id} period={period} options={{ filters, compare }} source={ins} onAdded={() => window.setTimeout(() => setVersion((v) => v + 1), 1200)} />
            </WhenVisible>
          ),
          conversions: site && source.tools && !live && (
            <WhenVisible key={'c' + version}>
              <ConversionPathsCard siteId={site.id} period={period} options={{ filters, compare }} source={source} currency={data.currency} />
            </WhenVisible>
          ),
          funnels: site && ins && ins.journeys !== false && !ins.exploreOnly && (
            <WhenVisible key={'f' + version}>
              <FunnelCard
                siteId={site.id}
                period={period}
                options={{ filters, compare }}
                source={ins}
                linked={!!site.links?.length}
                manage={source.canManageGoals ? <GoalsButton site={site} label="Edit" onChanged={() => setVersion((v) => v + 1)} /> : undefined}
              />
            </WhenVisible>
          ),
          journeys: site && ins && ins.journeys !== false && !ins.exploreOnly && (
            <WhenVisible key={'j' + version}>
              <JourneyCard siteId={site.id} period={period} options={{ filters, compare }} source={ins} linked={!!site.links?.length} />
            </WhenVisible>
          ),
          explore: site && ins && ins.journeys !== false && ins.explore && !live && (
            <WhenVisible key={'e' + version}>
              <ExploreCard siteId={site.id} period={period} options={{ filters, compare }} source={ins} linked={!!site.links?.length} />
            </WhenVisible>
          ),
          search:
            site && ins && (ins.search || ins.keywords) ? (
              <WhenVisible key={'q' + version}>
                {ins.search ? <SearchCard siteId={site.id} period={period} options={{ filters, compare }} source={ins} /> : <KeywordsCard siteId={site.id} period={period} options={{ filters, compare }} source={ins} />}
              </WhenVisible>
            ) : null,
          ai: site && (
            <WhenVisible key={'a' + version}>
              <AiSearchCard siteId={site.id} period={period} options={{ filters, compare }} source={source} allVisits={a.visits} onFilter={() => addFilter('channel')('AI assistants', 'AI assistants')} />
            </WhenVisible>
          ),
          terms: site && ins?.search && (
            <WhenVisible key={'t' + version}>
              <TermsCard siteId={site.id} period={period} options={{ filters, compare }} source={ins} />
            </WhenVisible>
          ),
          notfound: site && source.tools && !live && (
            <WhenVisible key={'n' + version}>
              <NotFoundCard siteId={site.id} period={period} options={{ filters, compare }} source={source} domain={site.domains[0]} />
            </WhenVisible>
          ),
          linked: site && !!site.links?.length && source.tools && !live && (
            <WhenVisible key={'l' + version}>
              <LinkedCard siteId={site.id} period={period} options={{ filters, compare }} source={source} />
            </WhenVisible>
          ),
          combined: data.sites && data.sites.length > 0 && <CombinedSitesCard sites={data.sites} currency={data.currency} link={source.siteLink} />,
          shortlinks: site && !live && !data.sites && (
            <WhenVisible key={'s' + version}>
              <ShortLinksCard siteId={site.id} period={period} options={{ filters, compare }} source={source} onFilter={(name) => addFilter('link')(name, name)} />
            </WhenVisible>
          ),
          indexing: site && ins?.search && ins.indexing && (
            <WhenVisible key={'i' + version}>
              <IndexingCard siteId={site.id} source={ins} />
            </WhenVisible>
          ),
        }
      : {};

  return (
    <div className="na-screen">
      {source.crumb && (
        <nav className="na-crumbs na-no-print" aria-label="Breadcrumb">
          <a href={source.crumb.href}>{source.crumb.label}</a> / <span>{site?.name ?? '…'}</span>
        </nav>
      )}
      <div className="na-page-head na-dash-head">
        <div className="na-title-row">
          <h1>{site?.name ?? 'Site'}</h1>
          {site && <span className="na-pill">{site.domains.join(', ')}</span>}
          {data && !live && (
            <button type="button" className="na-live na-live-btn" onClick={() => setPeriod('now')} title="See who is on the site right now">
              <span className="na-live-dot" aria-hidden="true" />
              {full(data.realtime.visitors)} current {data.realtime.visitors === 1 ? 'visitor' : 'visitors'}
            </button>
          )}
        </div>
        {(source.refresh?.picker || (site && source.actions)) && (
          <div className="na-head-actions na-no-print">
            {source.refresh?.picker && <RefreshPicker id="na-refresh-site" />}
            {site && source.actions?.(site)}
          </div>
        )}
      </div>
      <SiteTabs site={site} id={id} source={source} current="" />

      <div className="na-dash-tools na-no-print">
      <div className="na-filterbar" role="region" aria-label="Filters">
        <button type="button" className="na-btn na-filter-btn" onClick={() => setFilterEdit({})} aria-keyshortcuts="Escape" title="Add a filter">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 5h18l-7 8.5V19l-4 2v-7.5z" />
            </svg>
            Filter
            {Object.keys(filters).length > 0 && <span className="na-count">{Object.keys(filters).length}</span>}
          </button>

        {source.lockedFilters &&
          Object.entries(source.lockedFilters.filters).map(([k, v]) => {
            const shown = source.lockedFilters!.names[k] ?? splitFilter(v).value;
            return (
              <span key={'locked-' + k} className="na-filter-chip is-locked" title={(source.lockedFilters!.name ? source.lockedFilters!.name + ': ' : '') + 'this link only shows these visits'}>
                <span className="na-chip-edit">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="5" y="11" width="14" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>{' '}
                  <span className="na-sr">Always on: </span>
                  {filterLabel(k)} {opWord(v)} <strong>{shown}</strong>
                </span>
              </span>
            );
          })}
        {Object.keys(filters).length > 0 && !source.lockedFilters && <span className="na-muted na-small">Showing visits where</span>}
        {Object.entries(filters).map(([k, v]) => {
          const text = `${filterLabel(k)} ${opWord(v)} ${filterNames[k] ?? splitFilter(v).value}`;
          return (
            <span key={k} className="na-filter-chip">
              <button type="button" className="na-chip-edit" onClick={() => setFilterEdit({ key: k })} aria-label={`Change filter: ${text}`}>
                {filterLabel(k)} {opWord(v)} <strong>{filterNames[k] ?? splitFilter(v).value}</strong>
              </button>
              <button type="button" onClick={() => dropFilter(k)} aria-label={`Remove filter: ${text}`}>
                ×
              </button>
            </span>
          );
        })}
        {source.segments && segments.length > 0 && (
          <>
            <label className="na-sr" htmlFor="na-segment">
              Saved segment
            </label>
            <select
              id="na-segment"
              className="na-select-sm"
              value={activeSegment?.id ?? ''}
              onChange={(e) => {
                const g = segments.find((x) => x.id === e.target.value);
                if (g) {
                  setFilters(g.filters);
                  setFilterNames(g.names);
                }
              }}
            >
              <option value="">Segments…</option>
              {segments.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </>
        )}
        {source.segments && Object.keys(filters).length > 0 && !activeSegment && (
          <button type="button" className="na-link-btn" onClick={saveSegment}>
            Save as segment
          </button>
        )}
        {source.segments && activeSegment && (
          <button
            type="button"
            className="na-link-btn"
            onClick={async () => window.confirm(`Delete the segment "${activeSegment.name}"?`) && setSegments(await source.segments!.remove(id, activeSegment.id))}
          >
            Delete segment
          </button>
        )}
        {Object.keys(filters).length > 0 && (
          <button type="button" className="na-link-btn" onClick={() => setFilters({})}>
            Clear all
          </button>
        )}
      </div>
      <div className="na-head-controls">
          {!live && (
            <div className="na-field na-period na-compare-field">
              <label htmlFor="na-compare" className="na-sr">
                Compare with
              </label>
              <select id="na-compare" value={compare} onChange={(e) => setCompare(e.target.value as CompareMode)}>
                <option value="previous">vs previous period</option>
                <option value="year">vs a year earlier</option>
                <option value="none">No comparison</option>
              </select>
            </div>
          )}
          <PeriodPicker period={period} range={data?.period} onChange={setPeriod} customOpen={customOpen} setCustomOpen={setCustomOpen} />
          {source.layout?.save && (
            <button type="button" className="na-btn na-btn-icon-text na-customize-btn" onClick={() => setCustomizing(true)} title="Reorder or hide this site’s widgets" aria-label="Customize this dashboard">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
                <rect x="14" y="14" width="7" height="7" rx="1" />
              </svg>
              <span className="na-hide-sm">Customize</span>
            </button>
          )}
          {source.pdf && !live && (
            <a className="na-btn na-btn-icon-text na-pdf-btn" href={source.pdf(id, period, { filters, compare })} download title="This report as a PDF, to print or send">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                <path d="M14 3v5h5M12 12v6M9 15l3 3 3-3" />
              </svg>
              PDF
            </a>
          )}
      </div>
      </div>

      {offline && (
        <p className="na-offline" role="status">
          <span className="na-offline-dot" aria-hidden="true" />
          {data ? 'Connection lost. The numbers will update when it is back.' : 'Waiting for the connection…'}
        </p>
      )}
      {error && !offline && <SetupNeeded message={error} />}
      {!data && !error && !offline && (
        <div className="na-dash-grid" aria-label="Loading stats">
          <div className="na-widget is-full">
            <SkeletonCard label="Key numbers and chart" chart />
          </div>
          {['Top sources', 'Top pages', 'Locations', 'Devices'].map((l) => (
            <div key={l} className="na-widget is-half">
              <SkeletonCard label={l} />
            </div>
          ))}
        </div>
      )}

      {data && a && (
        <>
          {data.approx && <p className="na-muted na-small">For long date ranges, unique visitors are added up day by day, so someone who visits on two days counts twice.</p>}

          {a.visits === 0 && Object.keys(filters).length === 0 && data.ever && (
            <p className="na-muted na-empty-period" role="status">
              {period === 'today' || period === 'month' || period === 'year' ? 'No visits yet ' + (period === 'today' ? 'today' : period === 'month' ? 'this month' : 'this year') + '.' : 'No visits in this period.'}
            </p>
          )}
          {a.visits === 0 && Object.keys(filters).length === 0 && !data.ever && (
            <section className="na-card na-empty">
              <h2>Waiting for the first visit</h2>
              <p className="na-muted">
                {source.showSnippet
                  ? "Add this snippet to the site's <head>, then open the site in a browser. Visits appear here within seconds."
                  : 'No visits were recorded in this period. Try a longer date range, or ask your agency to check the site is connected.'}
              </p>
              {source.showSnippet && site?.snippet && (
                <pre className="na-code">
                  <code>{site.snippet}</code>
                </pre>
              )}
              {source.showSnippet && site && (
                <p className="na-small">
                  WordPress site, or want visits to go through the site’s own domain? See <a href={siteSettingsHref(site.id, 'installation')}>Settings › Installation</a>.
                </p>
              )}
            </section>
          )}

          {layoutReady && (
            <div className="na-dash-grid">
              {layout.order
                .filter((w) => !layout.hidden.has(w))
                .map((w) => {
                  const waiting = (NEEDS[w] ?? []).some((p) => !parts.has(p));
                  const label = WIDGETS.find((x) => x.id === w)!.label;
                  const node = waiting ? (NEEDS[w] ?? []).some((p) => stuck.has(p)) ? <PartFailed label={label} onRetry={() => setVersion((v) => v + 1)} /> : <SkeletonCard label={label} chart={w === 'kpis'} /> : widgets[w];
                  return node ? (
                    <div key={w} className={'na-widget is-' + WIDGETS.find((x) => x.id === w)!.size} data-widget={w}>
                      {node}
                    </div>
                  ) : null;
                })}
            </div>
          )}
        </>
      )}
      {filterEdit && data && (
        <FilterDialog
          initialKey={filterEdit.key}
          initialValue={filterEdit.key ? filters[filterEdit.key] : undefined}
          keys={[...Object.keys(FILTER_LABELS).filter((k) => !(k in filters) || k === filterEdit.key), ...(data.propKeys ?? []).map((p) => 'prop:' + p.name).filter((k) => !(k in filters))].filter((k) => !source.lockedFilters?.filters[k])}
          suggest={(k) => {
            const kind = k === 'channel' ? 'channel' : k === 'source' ? 'source' : k === 'device' ? 'device' : null;
            const rows: { name: string; visitors?: number }[] =
              k === 'page' ? data.pages : k === 'event' ? data.events : ((data.breakdowns as Record<string, { name: string; visitors?: number }[] | undefined>)[k] ?? []);
            return rows.map((r) => ({
              name: r.name,
              visitors: r.visitors,
              icon: (kind ? listLogo(kind, r.name) : k === 'browser' || k === 'os' ? logo(k, r.name) : '') || undefined,
            }));
          }}
          onApply={(k, v, name) => addFilter(k)(v, name)}
          onClose={() => setFilterEdit(null)}
        />
      )}
      {propsOpen && data && (
        <PropsDialog
          siteId={id}
          period={period}
          options={{ filters, compare }}
          source={source}
          current={propKey || firstProp}
          shownFirst={shownFirst}
          onPick={(name) => {
            setPropKey(name);
            setPropsOpen(false);
          }}
          onShowFirst={source.layout?.save ? showFirst : undefined}
          onClose={() => setPropsOpen(false)}
        />
      )}
      {customizing && source.layout?.save && (
        <LayoutDialog
          layout={saved}
          siteName={site?.name}
          showing={new Set(Object.entries(widgets).filter(([, n]) => !!n).map(([k]) => k as WidgetId))}
          onSave={async (l) => {
            // The property shown first stays when the cards are rearranged or reset.
            const prop = saved?.prop;
            setSaved(await source.layout!.save!(id, l ? { ...l, ...(prop ? { prop } : {}) } : prop ? { order: resolveLayout(null).order, hidden: [], prop } : null));
          }}
          onClose={() => setCustomizing(false)}
        />
      )}
      {more && site && data && (
        <GoalsEventsDialog
          tab={more}
          goals={data.goals ?? []}
          propKeys={(data.propKeys ?? []).map((p) => p.name)}
          propKey={propKey || firstProp}
          visitors={data.aggregate.visitors}
          currency={data.currency || 'USD'}
          filters={filters}
          filterNames={filterNames}
          loadEvents={() => source.report(id, 'events', period, { filters, compare })}
          loadProp={(key) => source.report(id, 'prop:' + key, period, { filters, compare })}
          onFilter={(key, value, name) => addFilter(key)(value, name)}
          onDropFilter={dropFilter}
          onClose={() => setMore(null)}
        />
      )}
      {details && site && (
        <Details
          key={details.report}
          title={details.title}
          label={details.label}
          load={() => source.report(id, details.report, period, { filters, compare })}
          dim={details.report}
          total={details.report === 'events' ? undefined : data?.aggregate?.visitors}
          onPick={(v, name) => {
            addFilter(details.filter)(v, name);
            setDetails(null);
          }}
          onClose={() => setDetails(null)}
        />
      )}
    </div>
  );
}
