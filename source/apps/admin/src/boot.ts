export interface TrackingConfig {
  tracking_domain: string;
  script_path: string;
  receive_path: string;
  js_function: string;
  data_attribute: string;
  script_url: string | null;
  receive_url: string | null;
  ready: boolean;
}

export interface Boot {
  version: string;
  restUrl: string;
  nonce: string;
  adminUrl: string;
  siteUrl: string;
  connectorUrl?: string;
  siteName: string;
  /** A WordPress administrator: sees prices and sets which ways to install are allowed. */
  isAdmin?: boolean;
  /** Saved dashboard layouts by site (sites without one are left out). */
  layouts?: Record<string, { order: string[]; hidden: string[] }>;
  /** A read token for the platform: stats are asked there directly (direct.ts), WordPress as the fallback. */
  read?: { url: string; token: string; exp: number } | null;
  /** White label: the name and logo shown instead of Nahnu Analytics. */
  brand?: { name: string; logo: string; custom: boolean; hideVersion: boolean };
  user: { name: string; initials: string; email: string; avatar?: string; pinned?: string[]; perPage?: number; sitesPeriod?: string; sitePeriod?: string; refresh?: number; siteIcons?: boolean };
  tracking: TrackingConfig;
  setup: { status: 'idle' | 'running' | 'failed' | 'done'; updateNeeded?: boolean; autoUpdate?: boolean };
}

declare global {
  interface Window {
    NahnuAnalyticsBoot?: Boot;
  }
}

const fallback: Boot = {
  version: 'dev',
  restUrl: '/wp-json/nahnu-analytics/v1/',
  nonce: '',
  adminUrl: '/wp-admin/',
  siteUrl: '/',
  siteName: 'Development',
  user: { name: 'Developer', initials: 'D', email: '' },
  tracking: {
    tracking_domain: '',
    script_path: '/k/x7b2m9.js',
    receive_path: '/q/4hd8s',
    js_function: 'nq',
    data_attribute: 'data-k',
    script_url: null,
    receive_url: null,
    ready: false,
  },
  setup: { status: 'idle' },
};

export const boot: Boot = window.NahnuAnalyticsBoot ?? fallback;

/** The product name: the agency's own when white-labelled. */
export const BRAND = boot.brand?.name || 'Nahnu Analytics';
