// Prices of each way to install: WordPress administrators only. Imported by the admin app alone,
// so they never ship in the client portal's code.
import type { Way, WayCost } from './ways';

export const WAY_COSTS: Record<Way, WayCost> = {
  standard: {
    cost: 'Free',
    costNote: 'No extra cost.',
  },
  connector: {
    cost: 'Free',
    costNote: 'No Cloudflare fee. Each visit is one small request handled by the client’s WordPress host.',
  },
  account: {
    cost: 'Free',
    costNote: 'No fee: a Worker route on the client’s domain in your own account.',
  },
  saas: {
    cost: 'Paid Cloudflare add-on: 100 included, then $0.10 a month each',
    costNote:
      'Cloudflare for SaaS is not free to turn on: Cloudflare asks for a payment method on the zone first. The first 100 custom hostnames across your account are included, on any plan; each one beyond that is $0.10 a month (Enterprise: priced by Cloudflare).',
    costLink: { href: 'https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/', label: 'Cloudflare’s pricing for SaaS' },
  },
};
