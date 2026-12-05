const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat();

export function num(n: number): string {
  return Math.abs(n) >= 10_000 ? compact.format(n) : whole.format(n);
}

export function full(n: number): string {
  return whole.format(n);
}

/** Amounts in several currencies, never added together: "€1,200 · $300". */
export function moneyMix(items: { revenue: number; currency?: string }[]): string {
  const by = new Map<string, number>();
  for (const it of items) if (it.revenue) by.set(it.currency || 'USD', (by.get(it.currency || 'USD') ?? 0) + it.revenue);
  if (!by.size) return money(0);
  return [...by.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([c, v]) => money(v, c))
    .join(' · ');
}

export function money(n: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: n >= 1000 ? 0 : 2 }).format(n);
  } catch {
    return whole.format(n);
  }
}

export function duration(seconds: number): string {
  if (!seconds) return '0s';
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m ? `${m}m ${s}s` : `${s}s`;
}

/** Percentage change, or null when there is nothing to compare against. */
export function change(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}

export function changeLabel(c: number | null): string {
  if (c === null) return '';
  return (c > 0 ? '+' : c < 0 ? '−' : '±') + Math.abs(c) + '%';
}

export function shortDate(iso: string, hourly: boolean | 'minute'): string {
  const d = new Date(iso);
  if (hourly === 'minute') return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  return hourly
    ? d.toLocaleTimeString(undefined, { hour: 'numeric', timeZone: 'UTC' })
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

const REGIONS = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(undefined, { type: 'region' }) : null;

export function country(code: string): string {
  if (!code || code === '(not set)') return 'Unknown';
  try {
    return REGIONS?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** White or near-black, whichever reads better on a #rrggbb fill (matches PortalSettings::on_color). */
export function onColor(hex: string): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return '#ffffff';
  const lum = [m[1], m[2], m[3]]
    .map((h) => parseInt(h, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.0589 ? '#ffffff' : '#0e1726';
}
