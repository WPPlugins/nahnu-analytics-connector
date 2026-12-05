// Turns raw event exports from other analytics tools into the imported_*.csv tables this app
// imports (the open "imported_*" format of open-source web analytics). Runs in the browser and reads
// a line at a time; each visitor's hits are kept until the file ends (to put them in order), so a
// very large export needs memory in proportion.
//
// Understood: Umami's data export (CSV with session_id, created_at, url_path, event_type…) and
// Simple Analytics' raw data export (CSV with added_iso, session_id, path, datapoint…).

export type SourceTool = 'umami' | 'simple';

export const TOOL_NAMES: Record<SourceTool, string> = { umami: 'Umami', simple: 'Simple Analytics' };

/** Which tool wrote a CSV, from its header row. */
export function detectTool(header: string[]): SourceTool | null {
  const h = new Set(header.map((x) => x.trim().toLowerCase()));
  if (h.has('session_id') && h.has('created_at') && h.has('url_path') && (h.has('event_type') || h.has('event_name'))) return 'umami';
  if (h.has('added_iso') && h.has('path') && (h.has('datapoint') || h.has('session_id'))) return 'simple';
  return null;
}

/** Reads a CSV file row by row (quotes, commas and line breaks inside quotes are handled). */
export async function* csvRows(file: Blob): AsyncGenerator<string[]> {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let afterQuote = false;
  // A quote at the very end of a chunk: closing, or the first half of "" — the next chunk tells.
  let pending = false;
  for (;;) {
    const { done, value } = await reader.read();
    const text = done ? '\n' : value;
    const out: string[][] = [];
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (pending) {
        pending = false;
        if (c === '"') {
          field += '"';
          continue;
        }
        quoted = false;
        afterQuote = true;
      }
      if (quoted) {
        if (c === '"') {
          if (i + 1 === text.length && !done) {
            pending = true;
          } else if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            quoted = false;
            afterQuote = true;
          }
        } else field += c;
        continue;
      }
      if (c === '"' && field === '' && !afterQuote) quoted = true;
      else if (c === ',') {
        row.push(field);
        field = '';
        afterQuote = false;
      } else if (c === '\n') {
        row.push(field.replace(/\r$/, ''));
        if (row.length > 1 || row[0] !== '') out.push(row);
        row = [];
        field = '';
        afterQuote = false;
      } else field += c;
    }
    for (const r of out) yield r;
    if (done) return;
  }
}

interface Hit {
  ts: number;
  page: boolean;
  path: string;
  name: string;
  ref: string;
  utm: [string, string, string, string, string];
  host: string;
  country: string;
  region: string;
  device: string;
  browser: string;
  os: string;
}

const SEARCH: Record<string, string> = {
  google: 'Google',
  bing: 'Bing',
  duckduckgo: 'DuckDuckGo',
  yahoo: 'Yahoo!',
  yandex: 'Yandex',
  baidu: 'Baidu',
  ecosia: 'Ecosia',
  facebook: 'Facebook',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  't.co': 'Twitter',
  twitter: 'Twitter',
  'x.com': 'Twitter',
  reddit: 'Reddit',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  github: 'GitHub',
  'news.ycombinator': 'Hacker News',
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
};

/** The name a referrer's site goes by in reports (google.com → Google), else its domain. */
export function sourceName(domain: string): string {
  const d = domain.replace(/^www\./, '').toLowerCase();
  if (!d) return '';
  for (const [k, v] of Object.entries(SEARCH)) if (d === k || d.startsWith(k + '.') || d.includes('.' + k + '.') || (k.includes('.') && d.endsWith(k))) return v;
  return d;
}

export function browserOf(ua: string): string {
  if (/edg(?:a|ios|e)?\//i.test(ua)) return 'Edge';
  if (/opr\/|opera/i.test(ua)) return 'Opera';
  if (/samsungbrowser/i.test(ua)) return 'Samsung Internet';
  if (/firefox|fxios/i.test(ua)) return 'Firefox';
  if (/chrome|crios|chromium/i.test(ua)) return 'Chrome';
  if (/safari/i.test(ua)) return 'Safari';
  return ua ? 'Other' : '';
}
export function osOf(ua: string): string {
  if (/windows/i.test(ua)) return 'Windows';
  if (/iphone|ipad|ipod/i.test(ua)) return 'iOS';
  if (/android/i.test(ua)) return 'Android';
  if (/mac os x|macintosh/i.test(ua)) return 'macOS';
  if (/cros/i.test(ua)) return 'Chrome OS';
  if (/linux/i.test(ua)) return 'GNU/Linux';
  return ua ? 'Other' : '';
}

const UMAMI_BROWSERS: Record<string, string> = { chrome: 'Chrome', crios: 'Chrome', firefox: 'Firefox', fxios: 'Firefox', safari: 'Safari', ios: 'Safari', 'ios-webview': 'Safari', 'edge-chromium': 'Edge', edge: 'Edge', 'edge-ios': 'Edge', opera: 'Opera', samsung: 'Samsung Internet', 'chromium-webview': 'Chrome' };
const UMAMI_OS: Record<string, string> = { 'mac os': 'macOS', ios: 'iOS', 'android os': 'Android', linux: 'GNU/Linux', 'chrome os': 'Chrome OS' };
const deviceName = (d: string, width = 0) => {
  const x = d.toLowerCase();
  if (x === 'mobile') return 'Mobile';
  if (x === 'tablet') return 'Tablet';
  if (x === 'desktop' || x === 'laptop') return 'Desktop';
  if (width) return width < 576 ? 'Mobile' : width < 992 ? 'Tablet' : 'Desktop';
  return '';
};

function utmOf(query: string): Hit['utm'] {
  const q = new URLSearchParams(query.replace(/^\?/, ''));
  return [q.get('utm_source') ?? q.get('ref') ?? '', q.get('utm_medium') ?? '', q.get('utm_campaign') ?? '', q.get('utm_content') ?? '', q.get('utm_term') ?? ''];
}

/** One row of a known export as a hit (null for rows to skip). */
function toHit(tool: SourceTool, r: Record<string, string>): { visitor: string; hit: Hit } | null {
  if (tool === 'umami') {
    const ts = Date.parse(r.created_at.includes('T') ? r.created_at : r.created_at.replace(' ', 'T') + 'Z');
    if (!Number.isFinite(ts) || !r.session_id) return null;
    const page = r.event_type ? r.event_type === '1' : !r.event_name;
    const os = (r.os ?? '').toLowerCase();
    return {
      visitor: r.distinct_id || r.session_id,
      hit: {
        ts,
        page,
        path: (r.url_path || '/').slice(0, 300),
        name: page ? '' : (r.event_name ?? '').slice(0, 120),
        ref: (r.referrer_domain ?? '').toLowerCase(),
        utm: utmOf(r.url_query ?? ''),
        host: r.hostname ?? '',
        country: (r.country ?? '').toUpperCase(),
        region: /^[A-Z]{2}-[A-Z0-9]{1,3}$/i.test(r.region ?? '') ? r.region.toUpperCase() : r.region && r.country ? `${r.country.toUpperCase()}-${r.region.toUpperCase()}` : '',
        device: deviceName(r.device ?? ''),
        browser: UMAMI_BROWSERS[(r.browser ?? '').toLowerCase()] ?? r.browser ?? '',
        os: UMAMI_OS[os] ?? (os.startsWith('windows') ? 'Windows' : r.os ?? ''),
      },
    };
  }
  const ts = Date.parse(r.added_iso);
  if (!Number.isFinite(ts)) return null;
  const page = !r.datapoint || r.datapoint === 'pageview';
  let ref = '';
  try {
    ref = r.document_referrer ? new URL(r.document_referrer).hostname.toLowerCase() : '';
  } catch {
    ref = '';
  }
  return {
    visitor: r.session_id || r.uuid || String(ts),
    hit: {
      ts,
      page,
      path: (r.path || '/').slice(0, 300),
      name: page ? '' : r.datapoint.slice(0, 120),
      ref,
      utm: utmOf(r.query ?? ''),
      host: r.hostname ?? '',
      country: (r.country_code ?? '').toUpperCase(),
      region: '',
      device: deviceName('', Number(r.screen_width) || 0),
      browser: browserOf(r.user_agent ?? ''),
      os: osOf(r.user_agent ?? ''),
    },
  };
}

type Num = { visitors: Set<string>; visits: number; pageviews: number; bounces: number; duration: number };
const blank = (): Num => ({ visitors: new Set(), visits: 0, pageviews: 0, bounces: 0, duration: 0 });

/**
 * Converts one export into imported_*.csv files (one per table), with each visit's day on the
 * site's own calendar. `onProgress` gets the share of the file read (0–1).
 */
export async function convertExport(file: File, timeZone: string, onProgress?: (share: number) => void, stopped?: () => boolean): Promise<{ tool: SourceTool; files: File[]; days: number; visits: number }> {
  const rows = csvRows(file);
  const first = await rows.next();
  if (first.done) throw new Error(`${file.name} is empty.`);
  const header = first.value.map((x) => x.trim().toLowerCase());
  const tool = detectTool(header);
  if (!tool) throw new Error(`${file.name} is not an export this app knows. Use an export in the imported_*.csv format, Umami's data export or Simple Analytics' raw data export.`);
  const byVisitor = new Map<string, Hit[]>();
  let read = 0;
  const approx = file.size / 200;
  for await (const cells of rows) {
    if (stopped?.()) throw new Error('Stopped.');
    const r: Record<string, string> = {};
    header.forEach((h, i) => (r[h] = cells[i] ?? ''));
    const x = toHit(tool, r);
    if (!x) continue;
    let list = byVisitor.get(x.visitor);
    if (!list) byVisitor.set(x.visitor, (list = []));
    list.push(x.hit);
    if (++read % 5000 === 0) onProgress?.(Math.min(0.99, read / approx));
  }
  const day = dayFormatter(timeZone);
  const tables = new Map<string, Map<string, Num>>();
  const bump = (table: string, key: string[], visitor: string, v: { pageviews: number; bounce: boolean; duration: number; visit: boolean }) => {
    let t = tables.get(table);
    if (!t) tables.set(table, (t = new Map()));
    const k = JSON.stringify(key);
    let x = t.get(k);
    if (!x) t.set(k, (x = blank()));
    x.visitors.add(visitor);
    if (v.visit) x.visits++;
    x.pageviews += v.pageviews;
    if (v.bounce) x.bounces++;
    x.duration += v.duration;
  };
  const events = new Map<string, { visitors: Set<string>; events: number }>();
  let visitCount = 0;
  const days = new Set<string>();
  for (const [visitor, hits] of byVisitor) {
    hits.sort((a, b) => a.ts - b.ts);
    // Visits: a gap of 30 minutes starts a new one.
    let start = 0;
    for (let i = 1; i <= hits.length; i++) {
      if (i < hits.length && hits[i].ts - hits[i - 1].ts < 30 * 60_000) continue;
      const visit = hits.slice(start, i);
      start = i;
      const pages = visit.filter((h) => h.page);
      const d = day(visit[0].ts);
      days.add(d);
      visitCount++;
      const v = { pageviews: pages.length, bounce: pages.length <= 1, duration: Math.round((visit[visit.length - 1].ts - visit[0].ts) / 1000), visit: true };
      const h0 = visit[0];
      const source = h0.ref ? sourceName(h0.ref) : '';
      bump('visitors', [d], visitor, v);
      bump('sources', [d, source, h0.ref, ...h0.utm], visitor, v);
      bump('locations', [d, h0.country, h0.region, ''], visitor, v);
      bump('devices', [d, h0.device], visitor, v);
      bump('browsers', [d, h0.browser, ''], visitor, v);
      bump('operating_systems', [d, h0.os, ''], visitor, v);
      if (pages.length) {
        bump('entry_pages', [d, pages[0].path], visitor, v);
        bump('exit_pages', [d, pages[pages.length - 1].path], visitor, v);
      }
      const seen = new Set<string>();
      for (const p of pages) {
        bump('pages', [d, p.host, p.path], visitor, { pageviews: 1, bounce: false, duration: 0, visit: !seen.has(p.path) });
        seen.add(p.path);
      }
      for (const e of visit) {
        if (e.page || !e.name) continue;
        const k = JSON.stringify([day(e.ts), e.name, e.path]);
        const x = events.get(k) ?? { visitors: new Set<string>(), events: 0 };
        x.visitors.add(visitor);
        x.events++;
        events.set(k, x);
      }
    }
  }
  onProgress?.(1);
  const sorted = [...days].sort();
  const span = sorted.length ? `${sorted[0].replace(/-/g, '')}_${sorted[sorted.length - 1].replace(/-/g, '')}` : '00000000_00000000';
  const files: File[] = [];
  const write = (table: string, head: string[], lines: (string | number)[][]) => {
    if (!lines.length) return;
    const esc = (v: string | number) => {
      const t = String(v);
      return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    const body = [head.join(','), ...lines.map((l) => l.map(esc).join(','))].join('\n') + '\n';
    files.push(new File([body], `imported_${table}_${span}.csv`, { type: 'text/csv' }));
  };
  const rowsOf = (table: string) => [...(tables.get(table) ?? new Map()).entries()].map(([k, x]) => ({ key: JSON.parse(k) as string[], x }));
  const m = (x: Num) => [x.visitors.size, x.visits, x.duration, x.bounces, x.pageviews] as const;
  write('visitors', ['date', 'visitors', 'pageviews', 'bounces', 'visits', 'visit_duration'], rowsOf('visitors').map(({ key, x }) => [key[0], x.visitors.size, x.pageviews, x.bounces, x.visits, x.duration]));
  write('sources', ['date', 'source', 'referrer', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'pageviews', 'visitors', 'visits', 'visit_duration', 'bounces'], rowsOf('sources').map(({ key, x }) => [...key, x.pageviews, x.visitors.size, x.visits, x.duration, x.bounces]));
  write('pages', ['date', 'hostname', 'page', 'visits', 'visitors', 'pageviews', 'total_scroll_depth', 'total_scroll_depth_visits', 'total_time_on_page', 'total_time_on_page_visits'], rowsOf('pages').map(({ key, x }) => [...key, x.visits, x.visitors.size, x.pageviews, 0, 0, 0, 0]));
  write('entry_pages', ['date', 'entry_page', 'visitors', 'entrances', 'visit_duration', 'bounces', 'pageviews'], rowsOf('entry_pages').map(({ key, x }) => [...key, x.visitors.size, x.visits, x.duration, x.bounces, x.pageviews]));
  write('exit_pages', ['date', 'exit_page', 'visitors', 'visit_duration', 'exits', 'bounces', 'pageviews'], rowsOf('exit_pages').map(({ key, x }) => [...key, x.visitors.size, x.duration, x.visits, x.bounces, x.pageviews]));
  write('locations', ['date', 'country', 'region', 'city', 'visitors', 'visits', 'visit_duration', 'bounces', 'pageviews'], rowsOf('locations').filter(({ key }) => /^[A-Z]{2}$/.test(key[1])).map(({ key, x }) => [...key, ...m(x)]));
  write('devices', ['date', 'device', 'visitors', 'visits', 'visit_duration', 'bounces', 'pageviews'], rowsOf('devices').map(({ key, x }) => [...key, ...m(x)]));
  write('browsers', ['date', 'browser', 'browser_version', 'visitors', 'visits', 'visit_duration', 'bounces', 'pageviews'], rowsOf('browsers').map(({ key, x }) => [...key, ...m(x)]));
  write('operating_systems', ['date', 'operating_system', 'operating_system_version', 'visitors', 'visits', 'visit_duration', 'bounces', 'pageviews'], rowsOf('operating_systems').map(({ key, x }) => [...key, ...m(x)]));
  write('custom_events', ['date', 'name', 'link_url', 'path', 'visitors', 'events'], [...events.entries()].map(([k, x]) => {
    const [d, name, path] = JSON.parse(k) as string[];
    return [d, name, '', path, x.visitors.size, x.events];
  }));
  return { tool, files, days: days.size, visits: visitCount };
}

/** YYYY-MM-DD of a moment on the site's calendar. */
function dayFormatter(timeZone: string): (ts: number) => string {
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
  }
  return (ts) => f.format(ts);
}
