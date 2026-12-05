export interface Client {
  id: string;
  name: string;
  sites: number;
  /** Their websites' domains (for search). */
  domains?: string[];
  created_at: string;
  plan_id?: string | null;
  billing?: Partial<ClientBilling>;
  payment?: ClientPayment;
  /** 'client': you added them; 'subscriber': signed up and pays (Stripe); 'api': added by your system (platform API). */
  kind?: 'client' | 'subscriber' | 'api';
  /** Billing in the portal for this one: the portal setting, or on or off. */
  portal_billing?: 'default' | 'on' | 'off';
}

export interface Site {
  id: string;
  /** null when the site is not linked to a client. */
  client_id: string | null;
  name: string;
  domains: string[];
  site_key: string;
  timezone: string;
  /** Revenue currency: a 3-letter code, or '' for the one most of the site's sales are made in. */
  currency?: string;
  /** Extra features turned on (letters: e errors, v speed, b buttons, y copied text, r rage and dead clicks, g feature flags). */
  addons?: string;
  /** Visitors keep their anonymous id from day to day (Recognise returning visitors). */
  returning?: boolean;
  /** Linked websites (each its own stats; visitors are followed across them). */
  links?: { id: string; name: string; domains: string[]; client_id: string | null }[];
  created_at: string;
  snippet: string | null;
  connection?: string | null;
  /** How the dashboard is laid out (share links get it with the site). */
  layout?: DashLayout | null;
}

/** The order of a site's dashboard widgets and which are hidden (set by the agency). */
export interface DashLayout {
  order: string[];
  hidden: string[];
  /** The custom property the Properties list shows first. */
  prop?: string;
}

export interface Period {
  key: string;
  from: string;
  to: string;
  label: string;
}

export interface Aggregate {
  visitors: number;
  visits: number;
  pageviews: number;
  viewsPerVisit: number;
  bounceRate: number;
  visitDuration: number;
  revenue: number;
}

export interface Row {
  /** Conversion rate, when a goal filter is on. */
  cr?: number;
  name: string;
  visitors: number;
  visits?: number;
}

export interface ChartNote {
  id: string;
  day: string;
  text: string;
}

/** A website in a combined view, with its own totals. */
export interface CombinedSiteRow {
  id: string;
  name: string;
  domain: string;
  visitors: number;
  visits: number;
  pageviews: number;
  revenue: number;
  currency: string;
}

export interface Overview {
  /** A combined view: each website in it, with its own totals. */
  sites?: CombinedSiteRow[];
  /** Notes on days of the chart. */
  notes?: ChartNote[];
  period: Period;
  /** The currency revenue is in (the site's setting, or the one most of its sales are in). */
  currency?: string;
  /** Sales in other currencies, left out of revenue. */
  otherRevenue?: { currency: string; revenue: number }[];
  aggregate: Aggregate;
  previous: Aggregate;
  compare: { mode: 'previous' | 'year'; from: string; to: string; timeseries: Overview['timeseries'] } | null;
  filters: Record<string, string>;
  /** Long ranges read daily totals: unique visitors are added up day by day. */
  approx?: boolean;
  /** Sent when the period has no visits: whether the site has ever had one (none yet → waiting for the first). */
  ever?: boolean;
  timeseries: { interval: 'minute' | 'hour' | 'day' | 'week' | 'month'; points: { t: string; visitors: number; visits: number; pageviews: number }[] };
  breakdowns: Record<'channel' | 'source' | 'ai' | 'campaign' | 'entry' | 'country' | 'device' | 'browser' | 'os', Row[]> &
    Partial<Record<'utm_source' | 'utm_medium' | 'term' | 'content' | 'exit' | 'region' | 'city' | 'browser_version' | 'os_version' | 'hostname', Row[]>>;
  pages: { name: string; visitors: number; views: number; scroll: number | null; timeOnPage: number | null }[];
  events: { kind: string; name: string; visitors: number; total: number; revenue: number }[];
  goals?: GoalStat[];
  realtime: { visitors: number; pages: Row[] };
  /** Custom property names seen in the period. */
  propKeys?: { name: string; visitors: number; total: number }[];
}

export interface SiteSummary {
  visitors: number;
  pageviews: number;
  revenue: number;
  currency?: string;
  /** Sales in other currencies, not in revenue (converted for an estimate when rates are set). */
  otherRevenue?: { currency: string; revenue: number }[];
  previousVisitors: number;
  series: number[];
  live: number;
}

export const PERIODS: [string, string][] = [
  ['now', 'Right now'],
  ['realtime', 'Last 30 minutes'],
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['24h', 'Last 24 hours'],
  ['7d', 'Last 7 days'],
  ['28d', 'Last 28 days'],
  ['30d', 'Last 30 days'],
  ['91d', 'Last 91 days'],
  ['month', 'This month'],
  ['6mo', 'Last 6 months'],
  ['12m', 'Last 12 months'],
  ['year', 'This year'],
  ['all', 'All time'],
];

/** Keyboard shortcuts for periods. */
export const PERIOD_KEYS: Record<string, string> = {
  d: 'today',
  e: 'yesterday',
  h: '24h',
  r: 'realtime',
  o: 'now',
  w: '7d',
  f: '28d',
  t: '30d',
  n: '91d',
  m: 'month',
  s: '6mo',
  l: '12m',
  y: 'year',
  a: 'all',
};

/** A custom range is kept as "custom:YYYY-MM-DD:YYYY-MM-DD". */
export const customPeriod = (from: string, to: string) => `custom:${from}:${to}`;
export function parseCustom(period: string): { from: string; to: string } | null {
  const m = /^custom:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(period);
  return m ? { from: m[1], to: m[2] } : null;
}

/** What a plan can include beyond the basics (one switch each). */
export const PLAN_FEATURES = ['seo', 'ai', 'reports', 'share', 'funnels', 'api', 'errors', 'clicks', 'flags', 'heatmaps', 'feedback', 'recordings'] as const;
export type PlanFeature = (typeof PLAN_FEATURES)[number];

export interface PlanLimits {
  sites: number | null;
  pageviews: number | null;
  members: number | null;
  /** How far back clients can look, in days; null for all history. */
  retention_days: number | null;
  /** Days free before paying when someone signs up; 0 for none. */
  trial_days: number;
  /** The features the plan includes; null for all of them. */
  allow: PlanFeature[] | null;
  /** Clients on the plan add their own websites in the portal, up to `sites`. */
  self_sites?: boolean;
}

export interface Plan {
  id: string;
  name: string;
  description: string;
  price_month: number | null;
  price_year: number | null;
  limits: PlanLimits;
  features: string[];
  visibility: 'public' | 'hidden' | 'archived';
  badge: string;
  sort: number;
  clients?: number;
}

export type BillingStatus = 'trial' | 'active' | 'past_due' | 'paused' | 'cancelled';

export interface ClientBilling {
  interval: 'month' | 'year';
  status: BillingStatus;
  renews_on: string;
  trial_ends: string;
  price: number | null;
  email: string;
  notes: string;
  since: string;
  /** Ends on the renewal date (or the trial's end), with no new invoice. */
  cancel_at_end?: boolean;
}

export interface Meter {
  used: number;
  limit: number | null;
  state: 'ok' | 'near' | 'full' | 'over';
}

export type Usage = Record<'sites' | 'pageviews' | 'members', Meter>;

export interface InvoiceLine {
  description: string;
  quantity: number;
  unit_amount: number;
  amount?: number;
}

export type InvoiceStatus = 'draft' | 'open' | 'paid' | 'void';

export interface Invoice {
  id: string;
  client_id: string;
  client_name?: string;
  number: string;
  status: InvoiceStatus;
  currency: string;
  issued_on: string;
  due_on: string;
  period_from: string;
  period_to: string;
  lines: InvoiceLine[];
  subtotal: number;
  tax_label: string;
  tax_rate: number;
  tax: number;
  total: number;
  note: string;
  sent_on: string;
  paid_on: string;
  overdue: boolean;
  paid_via?: string;
  external_id?: string;
  amount_refunded?: number;
  attempts?: number;
  next_attempt_on?: string;
  last_error?: string;
}

export interface ClientPayment {
  customer?: string;
  method?: string;
  brand?: string;
  last4?: string;
  exp_month?: number;
  exp_year?: number;
  autopay?: boolean;
}

export interface PaymentRecord {
  id: string;
  kind: 'charge' | 'refund';
  amount: number;
  currency: string;
  status: 'succeeded' | 'failed' | 'requires_action' | 'processing';
  method: string;
  reference: string;
  message: string;
  created_at: string;
}

export interface BusinessDetails {
  currency: string;
  business_name: string;
  business_details: string;
  payment_instructions: string;
}

export interface InvoicePayload {
  invoice: Invoice;
  from: BusinessDetails;
  billTo: { name: string; email: string };
  recipients?: string[];
  card?: string;
}

export const BILLING_STATUS_LABEL: Record<BillingStatus | 'none', string> = {
  trial: 'Trial',
  active: 'Active',
  past_due: 'Past due',
  paused: 'Paused',
  cancelled: 'Cancelled',
  none: 'No plan',
};

export type Filters = Record<string, string>;
export type CompareMode = 'previous' | 'year' | 'none';

export interface StatsOptions {
  filters: Filters;
  compare: CompareMode;
  /** Chart buckets; empty means the default for the range. */
  interval?: '' | 'hour' | 'day' | 'week' | 'month';
  /** Only these parts of the overview (a widget that shows a few numbers): aggregate, previous, breakdowns.source… */
  only?: string[];
}

export const FILTER_LABELS: Record<string, string> = {
  channel: 'Channel',
  source: 'Source',
  campaign: 'Campaign',
  utm_source: 'UTM source',
  utm_medium: 'UTM medium',
  term: 'UTM term',
  content: 'UTM content',
  entry: 'Entry page',
  exit: 'Exit page',
  country: 'Country',
  region: 'Region',
  city: 'City',
  device: 'Screen size',
  browser: 'Browser',
  browser_version: 'Browser version',
  os: 'OS',
  os_version: 'OS version',
  hostname: 'Hostname',
  page: 'Page',
  event: 'Goal',
  link: 'Short link',
};

/** Query string for stats requests. */
/** The first part of a site dashboard: totals and the chart (the lists follow in their own requests). */
export const CORE_PARTS = ['aggregate', 'previous', 'timeseries', 'realtime', 'goals'] as const;

export function statsQuery(period: string, o?: Partial<StatsOptions>): string {
  const custom = parseCustom(period);
  const q = new URLSearchParams(custom ? { period: 'custom', from: custom.from, to: custom.to } : { period });
  if (o?.interval) q.set('interval', o.interval);
  if (o?.filters && Object.keys(o.filters).length) q.set('filters', JSON.stringify(o.filters));
  if (o?.compare && o.compare !== 'previous') q.set('compare', o.compare);
  if (o?.only?.length) q.set('only', o.only.join(','));
  return q.toString();
}

/** A condition on a property sent with the page view or event. */
export interface PropRule {
  key: string;
  op: 'is' | 'not' | 'has';
  value: string;
}

/** A goal or funnel step: a page, an event, or scrolling a page at least this far (in %). */
export interface StepDef {
  kind: 'page' | 'event' | 'scroll';
  match: string;
  label: string;
  props?: PropRule[];
  scroll?: number;
  /** In a funnel: visits that skip it still count for the steps after. */
  optional?: boolean;
  /** In a funnel across linked websites: the website the step happens on (none: the funnel's own). */
  site?: string;
}

export interface Goal extends StepDef {
  id: string;
}

export interface GoalStat extends Goal {
  visitors: number;
  total: number;
  rate: number;
}

export interface Funnel {
  id: string;
  name: string;
  steps: StepDef[];
  /** Nothing else may happen between two steps. */
  strict?: boolean;
}

export interface FunnelResult {
  name: string;
  visitors: number;
  conversion: number;
  strict?: boolean;
  currency?: string;
  revenue?: number;
  steps: (StepDef & { visitors: number; ofStart: number; dropoff: number; revenue?: number; previous?: number; host?: string; siteName?: string })[];
  compare?: { mode: string; from: string; to: string; visitors: number; conversion: number };
}

export interface ExploreStep {
  t: 'page' | 'group' | 'event';
  v: string;
}

export interface ExploreResult {
  steps: ExploreStep[];
  visits: number;
  columns: { visits: number; stopped: number; rows: { step: ExploreStep; visits: number; share: number; pages?: number }[] }[];
  completed: number;
  rate: number;
  sampled: boolean;
}

export interface JourneyResult {
  path: string[];
  total: number;
  rows: { name: string; visits: number; share: number }[];
}

/** Flows across linked websites: who was counted, and the websites (pages are named "host/path"). */
export interface CrossInfo {
  /** People who visited this website (with the filters), each day counted apart. */
  people: number;
  /** Of them, those who were on two linked websites or more. */
  crossed: number;
  crossedShare: number;
  sites: { id: string; name: string; host: string }[];
}

/** Where funnels and journeys come from: wp-admin or the portal. */
export interface KeywordsResult {
  linked: boolean;
  rows: { query: string; clicks: number; impressions: number; ctr: number; position: number }[];
  totals?: { clicks: number; impressions: number };
  note?: string;
  error?: string;
}

export interface GoalIdea {
  kind: 'page' | 'event';
  match: string;
  label: string;
  visitors: number;
  why: string;
}
export interface FunnelIdea {
  name: string;
  steps: { kind: 'page' | 'event'; match: string; label: string }[];
  visits: number;
  why: string;
}
export interface Suggestions {
  goals: GoalIdea[];
  funnels: FunnelIdea[];
  visits: number;
  converted: number;
}

export interface SearchNumbers {
  clicks: number;
  impressions: number;
  /** Click rate in %. */
  ctr: number;
  /** Average position (1 is the top). 0 when unknown. */
  position: number;
}
export type SearchEngine = 'all' | 'google' | 'bing';

/** Search for one website, from Google Search Console and Bing Webmaster Tools (stats/{id}/search). */
/** When a website's Google and Bing data was fetched, and when it is fetched next (Settings › Google & Bing). */
export interface SearchSyncInfo {
  /** off: never fetched (the website's own choice only). */
  mode: 'daily' | 'weekly' | 'manual' | 'off';
  /** The website's own choice; '' follows the default. */
  choice: '' | 'daily' | 'weekly' | 'manual' | 'off';
  default: 'daily' | 'weekly' | 'manual';
  /** ISO time of the last fetch ('' never). */
  at: string;
  /** ISO time of the next scheduled fetch ('' only when asked). */
  next: string;
  /** The day the data ends on (YYYY-MM-DD). */
  asof: string;
  /** What the last fetch brought from each engine; null before any. waiting: synced, not fetched since. */
  result: SearchSyncResult | null;
  /** Which engines the website is linked to (the sync and refresh routes). */
  linked?: { google: boolean; bing: boolean };
}

export interface SearchEngineResult {
  state: 'ok' | 'none' | 'error';
  clicks?: number;
  impressions?: number;
  error?: string;
}
export interface SearchSyncResult {
  at: string;
  from: string;
  to: string;
  waiting: boolean;
  /** ok: data from every linked engine; empty: fetched, but no clicks or impressions; error: one failed; none: nothing linked. */
  outcome: 'ok' | 'empty' | 'error' | 'none';
  google: SearchEngineResult;
  bing: SearchEngineResult;
}

export interface SearchReport {
  sync?: SearchSyncInfo & { from: string; to: string };
  linked: boolean;
  engines: { google: boolean; bing: boolean };
  engine: SearchEngine;
  totals: SearchNumbers;
  previous: SearchNumbers;
  interval: 'day' | 'week';
  series: { date: string; clicks: number; impressions: number }[];
  queries: (SearchNumbers & { query: string; previous_position: number | null; page: string; engine: string; brand: boolean })[];
  pages: (SearchNumbers & { page: string; url: string; engine?: string })[];
  /** Search terms that brought clicks in the period before and none (or too few to list) now. */
  lost?: { query: string; previous_clicks: number; previous_impressions: number; previous_position: number; engine: string; brand: boolean }[];
  countries: (SearchNumbers & { name: string })[];
  devices: (SearchNumbers & { name: string })[];
  brand: { terms: string[]; brand: { clicks: number; impressions: number }; other: { clicks: number; impressions: number } };
  wins: (SearchNumbers & { kind: 'near' | 'ctr'; engine: string; query: string; page: string; expected_ctr: number })[];
  by_engine: Record<string, { totals: SearchNumbers; previous: SearchNumbers }>;
  sales: {
    currency: string;
    pages: { page: string; clicks: number; impressions: number; position: number; visits: number; converted: number; rate: number; revenue: number }[];
    queries: { query: string; page: string; clicks: number; visits: number; rate: number; conversions: number; revenue: number }[];
    error: string;
  };
  errors: Record<string, string>;
  notes: string[];
  error?: string;
}

export interface SitemapRow {
  url: string;
  submitted: string;
  read: string;
  pending: boolean;
  errors: number;
  warnings: number;
  pages: number;
  status?: string;
}
/** Sitemaps (Google and Bing) and Bing's crawl problems (stats/{id}/search/indexing). */
export interface IndexingResult {
  engines: { google: boolean; bing: boolean };
  google: { sitemaps: SitemapRow[] } | null;
  bing: { sitemaps: SitemapRow[]; issues: { url: string; code: number; issues: string }[]; issue_count: number } | null;
  errors: Record<string, string>;
  linked?: boolean;
  error?: string;
}
/** One page in Google (URL inspection) and Bing (stats/{id}/search/inspect). */
export interface InspectResult {
  path: string;
  google: { url: string; verdict: string; coverage: string; crawled: string; fetch: string; robots: string; canonical: string; indexed: boolean } | null;
  bing: { url: string; status: number; crawled: string; discovered: string; indexed: boolean } | null;
  errors: Record<string, string>;
  error?: string;
}

export interface InsightsSource {
  /** Goal and funnel ideas from what visitors did (wp-admin only). */
  suggestions?(siteId: string, period: string, o?: Partial<StatsOptions>): Promise<Suggestions>;
  keywords?(siteId: string, period: string, o?: Partial<StatsOptions>): Promise<KeywordsResult>;
  /** Search performance from Google and Bing (replaces keywords when given). */
  search?(siteId: string, period: string, o: Partial<StatsOptions> | undefined, engine: SearchEngine): Promise<SearchReport>;
  indexing?(siteId: string): Promise<IndexingResult>;
  /** Fetch the website's Google and Bing data again now (agency only). */
  searchRefresh?(siteId: string): Promise<SearchSyncInfo>;
  inspect?(siteId: string, path: string): Promise<InspectResult>;
  /** Where the site's search links and brand words are set (wp-admin: Integrations). */
  searchSettings?(siteId: string): string;
  funnels(siteId: string): Promise<Funnel[]>;
  funnel(siteId: string, funnelId: string, period: string, o?: Partial<StatsOptions>): Promise<FunnelResult>;
  journey(siteId: string, path: string[], period: string, o?: Partial<StatsOptions>): Promise<JourneyResult>;
  /** Explore: step-by-step journeys over pages, groups of pages and events. */
  explore?(siteId: string, steps: ExploreStep[], period: string, o?: Partial<StatsOptions>): Promise<ExploreResult>;
  /** Linked websites: Explore, Journeys and funnels over this website and those linked to it (wp-admin and the client's WordPress). */
  cross?: {
    explore(siteId: string, steps: ExploreStep[], period: string, o?: Partial<StatsOptions>): Promise<ExploreResult & CrossInfo>;
    journey(siteId: string, path: string[], period: string, o?: Partial<StatsOptions>): Promise<JourneyResult & CrossInfo>;
    funnel(siteId: string, funnelId: string, period: string, o?: Partial<StatsOptions>): Promise<FunnelResult & CrossInfo>;
  };
  /** False when the viewer's plan leaves funnels and journeys out (the portal). */
  journeys?: boolean;
  /** Share links: Explore only, without the funnels and journeys cards. */
  exploreOnly?: boolean;
}

/** The two live periods: right now (the last 5 minutes) and the last 30 minutes. */
export const isLive = (period: string) => period === 'realtime' || period === 'now';
