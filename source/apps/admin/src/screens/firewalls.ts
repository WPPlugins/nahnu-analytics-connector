// What answered instead of WordPress, from the connector's note ("403 waf:cloudflare",
// "302 /RUNCLOUD-8G-WAF-BLOCKED"), and where to let AI assistants through, in plain words.

const WHERE: Record<string, (paths: string) => string> = {
  'runcloud-waf': (p) => `RunCloud’s 7G/8G firewall blocks it: in RunCloud, the web app › NGINX Config, allow ${p} (or remove the AI names from the firewall’s user-agent list).`,
  cloudflare: (p) => `Cloudflare blocks it: in Cloudflare, Security › WAF › Custom rules, add a Skip rule for ${p}, and check that Security › Bots does not block AI assistants everywhere.`,
  sucuri: (p) => `The Sucuri firewall blocks it: Settings › Access Control › Allowlist URL Paths, add ${p}.`,
  wordfence: (p) => `Wordfence blocks it: Wordfence › Tools › Live Traffic, add the blocked request to the firewall allowlist (${p}).`,
  siteground: (p) => `SiteGround’s bot protection answers instead: ask SiteGround support to let AI assistants read ${p}.`,
  imunify360: (p) => `Imunify360, the host’s firewall, blocks it: ask the host’s support to allow ${p}.`,
  modsecurity: (p) => `A ModSecurity rule on the server blocks it: turn it off for the domain (cPanel › Security › ModSecurity) or ask the host to allow ${p}.`,
  'aws-waf': (p) => `An AWS firewall blocks it: allow ${p} in its rules.`,
};

/** The firewall's key in a connector note, or ''. */
export function firewallIn(blocked: string | undefined): string {
  if (!blocked) return '';
  if (/RUNCLOUD-\dG/i.test(blocked)) return 'runcloud-waf';
  return /waf:([a-z0-9-]+)/.exec(blocked)?.[1] ?? '';
}

/** What to do, for the paths given (such as "/llms.txt and /llms-full.txt"); '' when unknown. */
export function firewallFix(blocked: string | undefined, paths: string): string {
  const fw = firewallIn(blocked);
  return fw && WHERE[fw] ? WHERE[fw](paths) : '';
}

/** The note without the firewall's key, for showing ("403", "302 /blocked"). */
export function blockedCode(blocked: string): string {
  return blocked.replace(/\s*waf:[a-z0-9-]+/, '').trim();
}
