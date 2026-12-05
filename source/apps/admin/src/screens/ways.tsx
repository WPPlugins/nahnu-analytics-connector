/**
 * The ways a website's script and visits can reach the platform, as cards. Shared by the admin
 * (Installation, Ways to install) and the client portal, so it imports nothing app-specific.
 * Prices are not here: they live in wayCosts.ts, which only the admin app imports, so they never
 * reach the portal's code.
 */
export type Way = 'standard' | 'connector' | 'account' | 'saas';

export interface WayInfo {
  id: Way;
  name: string;
  /** What the client has to do (agency wording) and what you do (portal wording). */
  clientDoes: string;
  youDo: string;
  location: string;
  blockers: string;
  bestFor: string;
}

export interface WayCost {
  cost: string;
  costNote: string;
  /** Where the provider explains its prices. */
  costLink?: { href: string; label: string };
}

export const WAYS: WayInfo[] = [
  {
    id: 'standard',
    name: 'Standard snippet',
    clientDoes: 'Paste one line into the site’s <head>, or install the connector.',
    youDo: 'Paste one line into your site’s <head>, or install the plugin on a WordPress site.',
    location: 'Cloudflare’s own: the most accurate.',
    blockers: 'Some ad blockers block the stats address once their lists pick it up.',
    bestFor: 'Getting started, or sites where a few missed visits do not matter.',
  },
  {
    id: 'connector',
    name: 'WordPress connector plugin',
    clientDoes: 'Install the WordPress connector plugin on their site, paste the code, turn on “Serve from this site”. No DNS changes.',
    youDo: 'Install the WordPress connector plugin on your site, paste the code, and turn on “Serve from this site”. No DNS changes.',
    location: 'From the visitor address the site forwards: good, a little less exact than Cloudflare’s.',
    blockers: 'Hardly ever blocked: the script and visits use a random path on the site itself.',
    bestFor: 'WordPress sites.',
  },
  {
    id: 'account',
    name: 'Domain in the agency’s Cloudflare',
    clientDoes: 'Nothing, if their domain is already in your Cloudflare account with proxied (orange-cloud) records.',
    youDo: 'Nothing: works when your domain’s DNS is managed by your agency on Cloudflare.',
    location: 'Cloudflare’s own: the most accurate.',
    blockers: 'Hardly ever blocked: a random path on the site itself.',
    bestFor: 'Domains whose DNS the agency manages, on any platform.',
  },
  {
    id: 'saas',
    name: 'Own subdomain',
    clientDoes: 'Add one CNAME record (for example go.theirsite.com). Cloudflare issues the certificate.',
    youDo: 'Add one DNS record (a CNAME, for example go.yoursite.com). The certificate is issued for you.',
    location: 'Cloudflare’s own: the most accurate.',
    blockers: 'Hardly ever blocked, as long as the name is neutral (not stats or analytics).',
    bestFor: 'Any website, WordPress or not, whose DNS is elsewhere.',
  },
];

export function WayCards({
  ways,
  value,
  onPick,
  costs,
  label,
  badges = {},
}: {
  ways: WayInfo[];
  value: Way | null;
  onPick: (w: Way) => void;
  /** Prices, administrators only. */
  costs?: Record<Way, WayCost>;
  label: string;
  badges?: Partial<Record<Way, { text: string; good?: boolean }>>;
}) {
  return (
    <div className="na-way-grid" role="radiogroup" aria-labelledby={label}>
      {ways.map((o) => {
        const on = value === o.id;
        const badge = badges[o.id];
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} className={'na-way' + (on ? ' is-on' : '')} onClick={() => onPick(o.id)}>
            <span className="na-way-head">
              <strong>{o.name}</strong>
              {badge && <span className={'na-pill' + (badge.good ? ' is-good' : '')}>{badge.text}</span>}
            </span>
            {costs && <span className={'na-way-cost' + (costs[o.id].cost === 'Free' ? ' is-free' : '')}>{costs[o.id].cost}</span>}
            <span className="na-way-best">{o.bestFor}</span>
          </button>
        );
      })}
    </div>
  );
}

export function WayDetails({ way, cost, portal }: { way: WayInfo; cost?: WayCost; portal?: boolean }) {
  return (
    <dl className="na-way-details">
      {cost && (
        <div>
          <dt>Cost</dt>
          <dd>
            {cost.costNote}
            {cost.costLink && (
              <>
                {' '}
                <a href={cost.costLink.href} target="_blank" rel="noreferrer">
                  {cost.costLink.label}
                </a>
              </>
            )}
          </dd>
        </div>
      )}
      <div>
        <dt>{portal ? 'What you do' : 'What the client does'}</dt>
        <dd>{portal ? way.youDo : way.clientDoes}</dd>
      </div>
      <div>
        <dt>Visitor location</dt>
        <dd>{way.location}</dd>
      </div>
      <div>
        <dt>Ad blockers</dt>
        <dd>{way.blockers}</dd>
      </div>
    </dl>
  );
}

/** Words ad blockers block in an address; the plugin checks the same lists when saving. */
const BLOCKED_PART = /analytic|track|collect|pixel|beacon|metric|telemetr|insight|counter|pageview|statistic|gtag|matomo|piwik|umami|fathom|segment|hotjar|clarity|mixpanel|amplitude/;
const BLOCKED_WORD = new Set(['ga', 'ga4', 'gtm', 'utm', 'hit', 'hits', 'stat', 'stats', 'event', 'events', 'evt', 'ad', 'ads', 'log', 'logs', 'tag', 'tags', 'pv', 'px', 'spy', 'visit', 'visits']);

export function blockedWord(label: string): string {
  for (const token of label.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
    if (BLOCKED_WORD.has(token)) return token;
    const m = token.match(BLOCKED_PART);
    if (m) return m[0];
  }
  return '';
}
