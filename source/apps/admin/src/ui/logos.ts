// Logos for browsers, operating systems, sources, channels and devices (the plugin's assets/logos/,
// SVG), by the names the edge records.

let logoBase = '';
export function setLogoBase(url: string | undefined): void {
  logoBase = url ?? '';
}

const BROWSERS: Record<string, string> = {
  Chrome: 'google-chrome',
  Chromium: 'chromium',
  Safari: 'apple-safari',
  Firefox: 'mozilla-firefox',
  Edge: 'microsoft-edge',
  Opera: 'opera',
  'Samsung Internet': 'samsung-internet',
  Vivaldi: 'vivaldi',
  Brave: 'brave',
  DuckDuckGo: 'duckduckgo',
  'UC Browser': 'uc',
  LibreWolf: 'librewolf',
  Floorp: 'floorp',
  'Internet Explorer': 'internet-explorer',
  Arc: 'arc',
  'Tor Browser': 'tor-browser',
};

const SYSTEMS: Record<string, string> = {
  Windows: 'windows',
  macOS: 'macos',
  iOS: 'ios',
  Android: 'android',
  ChromeOS: 'chrome-os',
  Linux: 'linux',
  Ubuntu: 'ubuntu',
  Fedora: 'fedora',
  Debian: 'debian',
  'Linux Mint': 'linux-mint',
  Manjaro: 'manjaro',
  'Arch Linux': 'arch-linux',
  FreeBSD: 'freebsd',
  HarmonyOS: 'harmonyos',
  KaiOS: 'kaios',
  'Raspberry Pi OS': 'raspberry-pi-os',
};

/** The logo for a browser or system name (also "Chrome 131"), or '' when there is none. */
export function logo(kind: 'browser' | 'os', name: string): string {
  if (!logoBase) return '';
  const base = name.replace(/\s+[\d.]+$/, ''); // "Chrome 131" → "Chrome"
  const file = kind === 'browser' ? BROWSERS[base] : SYSTEMS[base];
  return file ? `${logoBase}${kind === 'browser' ? 'browsers' : 'operating-systems'}/${file}.svg` : '';
}

/** Sources the edge names (AI assistants, search engines, social and community sites). */
const SOURCES: Record<string, string> = {
  ChatGPT: 'chatgpt',
  Perplexity: 'perplexity',
  Claude: 'claude',
  Gemini: 'google-gemini',
  Copilot: 'microsoft-copilot',
  DeepSeek: 'deepseek',
  'Meta AI': 'meta-ai',
  Grok: 'grok',
  Poe: 'poe',
  Mistral: 'mistral-le-chat',
  Qwen: 'qwen',
  Google: 'google-search',
  'Google News': 'google-search',
  'Google Images': 'google-search',
  'Yahoo Mail': 'yahoo',
  Bing: 'bing',
  DuckDuckGo: 'duckduckgo',
  Yahoo: 'yahoo',
  Yandex: 'yandex',
  Baidu: 'baidu',
  Ecosia: 'ecosia',
  'Brave Search': 'brave-search',
  Naver: 'naver',
  Startpage: 'startpage',
  Qwant: 'qwant',
  Facebook: 'facebook',
  Instagram: 'instagram',
  X: 'x-twitter',
  LinkedIn: 'linkedin',
  Reddit: 'reddit',
  YouTube: 'youtube',
  Pinterest: 'pinterest',
  TikTok: 'tiktok',
  Threads: 'threads',
  Bluesky: 'bluesky',
  Snapchat: 'snapchat',
  WhatsApp: 'whatsapp',
  Telegram: 'telegram',
  Discord: 'discord',
  Slack: 'slack',
  Quora: 'quora',
  Medium: 'medium',
  Mastodon: 'mastodon',
  Twitch: 'twitch',
  Vimeo: 'vimeo',
  Tumblr: 'tumblr',
  WeChat: 'wechat',
  Substack: 'substack',
  'Hacker News': 'hacker-news',
  'Product Hunt': 'product-hunt',
  GitHub: 'github',
  GitLab: 'gitlab',
  'Stack Overflow': 'stack-overflow',
  'WordPress.com': 'wordpress',
};

const CHANNELS: Record<string, string> = {
  Direct: 'direct',
  'Organic Search': 'organic-search',
  'Paid Search': 'paid-search',
  'AI assistants': 'ai-referral',
  'Organic Social': 'organic-social',
  'Paid Social': 'paid-social',
  Email: 'email',
  Referral: 'referral',
  Display: 'display-ads',
};

const DEVICES: Record<string, string> = { Desktop: 'desktop', Mobile: 'mobile', Tablet: 'tablet', Unknown: 'unknown-device' };

/** The logo for a source, channel or device name, or '' when there is none. */
export function listLogo(kind: 'source' | 'channel' | 'device', name: string): string {
  if (!logoBase) return '';
  if (kind === 'source' && name === 'Direct / None') return `${logoBase}channels/direct.svg`;
  const table = kind === 'source' ? SOURCES : kind === 'channel' ? CHANNELS : DEVICES;
  const file = table[name];
  return file ? `${logoBase}${kind === 'source' ? 'sources' : kind === 'channel' ? 'channels' : 'devices'}/${file}.svg` : '';
}

/** Logos drawn only in black or dark grey: lightened in dark mode so they stay visible. */
const DARK_ONLY = new Set([
  'sources/chatgpt', 'sources/github', 'sources/grok', 'sources/instagram', 'sources/medium', 'sources/openai', 'sources/qwant',
  'sources/snapchat', 'sources/threads', 'sources/tumblr', 'sources/wordpress', 'sources/x-twitter',
  'operating-systems/elementary-os', 'operating-systems/harmonyos', 'operating-systems/ios', 'operating-systems/macos', 'operating-systems/puppy-linux',
]);

/** The class for a list icon: flag (picture), logo, or a one-colour icon tinted for dark mode. */
export function iconClass(src: string): string {
  if (!src.endsWith('.svg')) return 'na-flag';
  if (/\/(channels|devices)\//.test(src)) return 'na-logo is-mono';
  const m = /\/(sources|browsers|operating-systems)\/([a-z0-9-]+)\.svg$/.exec(src);
  return m && DARK_ONLY.has(m[1] + '/' + m[2]) ? 'na-logo is-mono' : 'na-logo';
}
