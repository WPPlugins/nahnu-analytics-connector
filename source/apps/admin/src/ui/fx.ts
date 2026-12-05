import { useEffect, useState } from 'react';
import { money } from './format';

/** Exchange rates from Settings › Data & API › Currency conversion (units per 1 USD). */
export interface Rates {
  /** The currency All sites shows revenue in; '' = each site's own. */
  display: string;
  base: string;
  rates: Record<string, number>;
  at: string;
  source: string;
}

export interface Other {
  currency: string;
  revenue: number;
}

/** Loads the rates once per screen; null while loading or when there are none. */
export function useRates(load?: () => Promise<Rates>): Rates | null {
  const [fx, setFx] = useState<Rates | null>(null);
  useEffect(() => {
    if (!load) return;
    let alive = true;
    load()
      .then((r) => alive && setFx(r && r.rates && Object.keys(r.rates).length ? r : null))
      .catch(() => alive && setFx(null));
    return () => {
      alive = false;
    };
  }, [load]);
  return fx;
}

/** An amount in another currency, or null when a rate is missing. */
export function convert(amount: number, from: string, to: string, fx: Rates | null): number | null {
  const f = (from || 'USD').toUpperCase();
  const t = (to || 'USD').toUpperCase();
  if (f === t) return amount;
  const a = fx?.rates[f];
  const b = fx?.rates[t];
  return a && b ? (amount / a) * b : null;
}

/**
 * A site's revenue in its own currency, with sales in other currencies added at today's rates.
 * `converted`: what was added (an estimate); `left`: what could not be converted (no rate).
 */
export function siteRevenue(revenue: number, currency: string, others: Other[] | undefined, fx: Rates | null) {
  const cur = currency || 'USD';
  let amount = revenue;
  const converted: (Other & { as: number })[] = [];
  const left: Other[] = [];
  for (const o of others ?? []) {
    if (!o.revenue) continue;
    const v = convert(o.revenue, o.currency, cur, fx);
    if (v === null) left.push(o);
    else {
      amount += v;
      converted.push({ ...o, as: v });
    }
  }
  return { amount, currency: cur, converted, left };
}

/**
 * Many sites' revenue added up: in `target` when set (an estimate when any sale was in another
 * currency), else one total per currency.
 */
export function revenueTotal(items: { revenue: number; currency?: string; otherRevenue?: Other[] }[], fx: Rates | null, target = fx?.display ?? '') {
  const by = new Map<string, number>();
  let estimated = false;
  const left: Other[] = [];
  for (const it of items) {
    const site = siteRevenue(it.revenue, it.currency ?? '', it.otherRevenue, fx);
    if (site.converted.length) estimated = true;
    left.push(...site.left);
    if (!site.amount) continue;
    const t = target ? convert(site.amount, site.currency, target, fx) : null;
    if (t !== null) {
      if (site.currency !== target) estimated = true;
      by.set(target, (by.get(target) ?? 0) + t);
    } else by.set(site.currency, (by.get(site.currency) ?? 0) + site.amount);
  }
  for (const o of left) by.set(o.currency, (by.get(o.currency) ?? 0) + o.revenue);
  const text = by.size
    ? [...by.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([c, v]) => money(v, c))
        .join(' · ')
    : money(0, target || 'USD');
  return { text, estimated: estimated && by.size > 0, single: by.size <= 1 };
}

/** "today’s rates", or "Oct 30 rates" when the last rates are older. */
export function ratesWhen(fx: Rates | null): string {
  const d = fx?.at ? new Date(fx.at) : null;
  return !d || Date.now() - d.getTime() < 36 * 3600_000 ? 'today’s rates' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' rates';
}
