import { useEffect, useState } from 'react';
import { api } from '../api';
import { boot } from '../boot';
import type { Site } from '../types';
import { WAYS, WayCards, WayDetails, type Way } from './ways';
import { WAY_COSTS } from './wayCosts';

/**
 * How a site's script and visits reach the platform: the ways an administrator allows for this
 * kind of website (own or client, Settings › Ways to install), with prices for administrators only.
 */
export type Delivery = Way;

export interface FirstPartyInfo {
  state: { mode?: string };
  cloudflare: { token: boolean; zones: Record<string, unknown> };
  allowed?: string[];
  showCosts?: boolean;
  isClient?: boolean;
}

const IN_USE: Record<string, Delivery> = { route: 'account', hostname: 'saas', wordpress: 'connector' };

function stored(siteId: string): Delivery | null {
  try {
    const v = localStorage.getItem('na-delivery-' + siteId);
    return WAYS.some((o) => o.id === v) ? (v as Delivery) : null;
  } catch {
    return null;
  }
}

export function DeliveryChooser({
  site,
  value,
  onChange,
  onInfo,
}: {
  site: Site;
  value: Delivery | null;
  onChange: (d: Delivery) => void;
  onInfo?: (info: FirstPartyInfo) => void;
}) {
  const [info, setInfo] = useState<FirstPartyInfo | null>(null);
  const allowed = info?.allowed ?? ['standard', 'connector', 'account', 'saas', 'other'];
  const ways = WAYS.filter((w) => allowed.includes(w.id));
  const showCosts = info?.showCosts ?? !!boot.isAdmin;

  useEffect(() => {
    api<FirstPartyInfo>(`sites/${site.id}/first-party`)
      .then((r) => {
        setInfo(r);
        onInfo?.(r);
        const ok = (d: Delivery | null | undefined): Delivery | null => (d && (r.allowed ?? [d]).includes(d) ? d : null);
        if (!value) onChange(ok(IN_USE[r.state.mode ?? '']) ?? ok(stored(site.id)) ?? (Object.keys(r.cloudflare.zones).length ? ok('account') : null) ?? 'standard');
      })
      .catch(() => {
        if (!value) onChange(stored(site.id) ?? 'standard');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site.id]);

  const inUse = IN_USE[info?.state.mode ?? ''];
  const inAccount = info ? Object.keys(info.cloudflare.zones).length > 0 : false;
  const pick = (d: Delivery) => {
    try {
      localStorage.setItem('na-delivery-' + site.id, d);
    } catch {
      /* remembered for this visit only */
    }
    onChange(d);
  };
  const badges: Partial<Record<Way, { text: string; good?: boolean }>> = {};
  if (inUse) badges[inUse] = { text: 'In use', good: true };
  if (inAccount && inUse !== 'account') badges.account = { text: 'Domain found' };
  const current = WAYS.find((w) => w.id === value);

  return (
    <section className="na-card na-panel na-stack" aria-labelledby="na-delivery-title">
      <div>
        <h2 id="na-delivery-title">How visits reach you</h2>
        <p className="na-muted">
          Pick a way for {site.domains[0] ?? 'this site'}. You can change it any time; setting up a new way does not lose any statistics.
          {info?.isClient && ' This is a client website, so only the ways allowed for client websites are offered.'}
          {boot.isAdmin && (
            <>
              {' '}
              <a href="#/settings/install">Choose which ways are offered</a>.
            </>
          )}
        </p>
      </div>
      <WayCards ways={ways} value={value} onPick={pick} costs={showCosts ? WAY_COSTS : undefined} label="na-delivery-title" badges={badges} />
      {current && <WayDetails way={current} cost={showCosts ? WAY_COSTS[current.id] : undefined} />}
      {showCosts && (
        <details className="na-details">
          <summary>What every way costs on Cloudflare</summary>
          <p className="na-small">
            Every way uses your Cloudflare account the same way per visit: one Worker request and one small database write. The Workers Free plan allows 100,000 requests a day across all your
            sites; Workers Paid is $5 a month and includes 10 million requests a month, then $0.30 per extra million. The Cloudflare screen shows how close you are. The only way with an added
            cost is the subdomain on the client’s domain: Cloudflare for SaaS is a paid add-on that needs a payment method to turn on, includes 100 hostnames, then charges for each one.{' '}
            <a href="https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/" target="_blank" rel="noreferrer">
              Cloudflare’s pricing for SaaS
            </a>
          </p>
        </details>
      )}
    </section>
  );
}
