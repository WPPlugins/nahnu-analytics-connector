// Amounts travel as whole minor units (cents). These helpers turn them into text and back.

const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);

export function decimals(currency: string): number {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? 0 : 2;
}

/** 290050 USD → "$2,900.50". Whole amounts drop the decimals when `compact` is set. */
export function cents(minor: number | null | undefined, currency: string, compact = false): string {
  if (minor === null || minor === undefined) return '—';
  const d = decimals(currency);
  const value = minor / 10 ** d;
  const whole = compact && Number.isInteger(value);
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: whole ? 0 : d, maximumFractionDigits: whole ? 0 : d }).format(value);
  } catch {
    return currency + ' ' + value.toFixed(d);
  }
}

/** Minor units → the text to put in an input: 2900 → "29.00", null → "". */
export function toInput(minor: number | null | undefined, currency: string): string {
  if (minor === null || minor === undefined) return '';
  return (minor / 10 ** decimals(currency)).toFixed(decimals(currency));
}

/**
 * Input text → minor units. Accepts "29", "29.5", "1,299.00". Returns undefined when the text is
 * not a number, and null when it is empty.
 */
export function fromInput(text: string, currency: string, allowNegative = false): number | null | undefined {
  const t = text.trim().replace(/[\s,]/g, '');
  if (t === '') return null;
  const re = allowNegative ? /^-?\d+(\.\d+)?$/ : /^\d+(\.\d+)?$/;
  if (!re.test(t)) return undefined;
  return Math.round(Number(t) * 10 ** decimals(currency));
}

export function symbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat(undefined, { style: 'currency', currency }).formatToParts(0);
    return parts.find((p) => p.type === 'currency')?.value ?? currency;
  } catch {
    return currency;
  }
}

/** "2026-11-01" → "1 Nov 2026", read as a calendar date (no time zone shifts). */
export function day(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '—';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
