import { country } from './format';

/** The flag emoji for a country code, or '' for unknown. */
let flagBase = '';
/** Where the flag images are (the plugin's assets/flags/), set once by each app at start. */
export function setFlagBase(url: string | undefined): void {
  flagBase = url ?? '';
}

const US_STATES: Record<string, string> = {
  Alabama: 'al', Alaska: 'ak', Arizona: 'az', Arkansas: 'ar', California: 'ca', Colorado: 'co', Connecticut: 'ct', Delaware: 'de', Florida: 'fl', Georgia: 'ga',
  Hawaii: 'hi', Idaho: 'id', Illinois: 'il', Indiana: 'in', Iowa: 'ia', Kansas: 'ks', Kentucky: 'ky', Louisiana: 'la', Maine: 'me', Maryland: 'md',
  Massachusetts: 'ma', Michigan: 'mi', Minnesota: 'mn', Mississippi: 'ms', Missouri: 'mo', Montana: 'mt', Nebraska: 'ne', Nevada: 'nv', 'New Hampshire': 'nh', 'New Jersey': 'nj',
  'New Mexico': 'nm', 'New York': 'ny', 'North Carolina': 'nc', 'North Dakota': 'nd', Ohio: 'oh', Oklahoma: 'ok', Oregon: 'or', Pennsylvania: 'pa', 'Rhode Island': 'ri', 'South Carolina': 'sc',
  'South Dakota': 'sd', Tennessee: 'tn', Texas: 'tx', Utah: 'ut', Vermont: 'vt', Virginia: 'va', Washington: 'wa', 'West Virginia': 'wv', Wisconsin: 'wi', Wyoming: 'wy',
};

/** The flag image for a country (and for a US state, the state's flag), or '' when there is none. */
export function flag(cc: string, region = ''): string {
  if (!flagBase || !/^[A-Z]{2}$/.test(cc) || cc === 'XX' || cc === 'T1') return '';
  const state = cc === 'US' ? US_STATES[region] : undefined;
  return flagBase + (state ? `us-${state}` : cc.toLowerCase()) + '.png';
}

/** Regions are stored as "US|California" and cities as "US|California|San Jose". */
export function placeLabel(dim: 'country' | 'region' | 'city', value: string): { name: string; title: string; cc: string; region?: string } {
  if (dim === 'country') return { name: country(value), title: country(value), cc: value };
  const [cc, region, city] = value.split('|');
  const where = country(cc);
  if (dim === 'region') return { name: region || value, title: `${region}, ${where}`, cc, region };
  return { name: city || value, title: `${city}, ${region}, ${where}`, cc, region };
}
