import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { zoneCountry } from './zoneCountries';

export interface SearchOption {
  value: string;
  label: string;
  /** Shown to the right, muted (an offset, a code). */
  hint?: string;
  /** Extra words that find this option (other names, abbreviations). */
  keywords?: string;
  /** Options with a group are listed under it while nothing is typed. */
  group?: string;
  /** Names (separated by |) that put this option first when what is typed starts one (a time zone's country). */
  lead?: string;
  /** Among options found the same way, higher comes first (a country's main time zones). */
  weight?: number;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_/]+/g, ' ')
    .replace(/[−–]/g, '-');

/**
 * A long list as a search box (ARIA combobox): type any part of a name, an abbreviation or other
 * keyword to narrow it, arrows and Enter to pick, Escape to keep the current choice.
 */
export function SearchSelect({
  id,
  value,
  options,
  onChange,
  describedBy,
  placeholder = 'Type to search',
  limit = 200,
}: {
  id: string;
  value: string;
  options: SearchOption[];
  onChange: (value: string) => void;
  describedBy?: string;
  placeholder?: string;
  limit?: number;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  // Where the list opens: below the field, or above it when there is no room below (in a dialog
  // near its bottom edge, or near the bottom of the window), never cut off.
  const [place, setPlace] = useState<{ up: boolean; max: number }>({ up: false, max: 320 });
  useLayoutEffect(() => {
    if (!open || !input.current) return;
    const place = () => {
      const r = input.current!.getBoundingClientRect();
      const box = input.current!.closest('dialog')?.getBoundingClientRect();
      const top = Math.max(box?.top ?? 0, 0);
      const bottom = Math.min(box?.bottom ?? window.innerHeight, window.innerHeight);
      const below = bottom - r.bottom - 14;
      const above = r.top - top - 14;
      const up = below < 220 && above > below;
      setPlace({ up, max: Math.max(140, Math.min(320, up ? above : below)) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);
  const current = options.find((o) => o.value === value);

  const index = useMemo(() => options.map((o) => fold([o.label, o.value, o.hint ?? '', o.keywords ?? ''].join(' '))), [options]);
  const shown = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (!words.length) return options.slice(0, limit);
    const out: SearchOption[] = [];
    // A lead name (a country) that starts with what was typed comes first, then names that do.
    const first = fold(query.trim());
    const top: { o: SearchOption; exact: boolean }[] = [];
    const rest: SearchOption[] = [];
    options.forEach((o, i) => {
      if (!words.every((w) => index[i].includes(w))) return;
      const leads = o.lead && first.length > 1 ? o.lead.split('|').map(fold) : [];
      if (leads.some((name) => name.startsWith(first))) top.push({ o, exact: leads.includes(first) });
      else (fold(o.label).split(' ').some((part) => part.startsWith(first)) || fold(o.label).startsWith(first) ? out : rest).push(o);
    });
    // "uk" is the United Kingdom before Ukraine; then a country's main zones.
    top.sort((a, b) => Number(b.exact) - Number(a.exact) || (b.o.weight ?? 0) - (a.o.weight ?? 0));
    return [...top.map((t) => t.o), ...out, ...rest].slice(0, limit);
  }, [query, options, index, limit]);

  useEffect(() => {
    if (!open) return;
    const at = query ? 0 : Math.max(0, shown.findIndex((o) => o.value === value));
    setActive(at);
  }, [open, query]);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const choose = (o: SearchOption | undefined) => {
    if (o) onChange(o.value);
    close();
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return setOpen(true);
      const n = shown.length;
      if (n) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      if (open) {
        e.preventDefault();
        choose(shown[active]);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    } else if (e.key === 'Tab') {
      close();
    }
  };

  // Group headings only while browsing the whole list.
  let lastGroup: string | undefined;
  return (
    <div className="na-ss">
      <input
        ref={input}
        id={id}
        className="na-ss-input"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        spellCheck={false}
        value={open ? query : current?.label ?? value}
        placeholder={open ? current?.label ?? placeholder : placeholder}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={onKey}
        onBlur={() => window.setTimeout(close, 120)}
      />
      {current?.hint && !open && <span className="na-ss-hint" aria-hidden="true">{current.hint}</span>}
      <svg className="na-ss-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
      {open && (
        <ul ref={list} id={listId} role="listbox" className={'na-ss-list' + (place.up ? ' is-up' : '')} style={{ maxHeight: place.max }} aria-label="Choices">
          {shown.length === 0 && (
            <li className="na-ss-empty" role="presentation">
              Nothing matches “{query}”.
            </li>
          )}
          {shown.map((o, i) => {
            const head = !query && o.group && o.group !== lastGroup ? o.group : '';
            if (!query) lastGroup = o.group;
            return (
              <li key={o.value} role="presentation">
                {head && (
                  <div className="na-ss-group" role="presentation">
                    {head}
                  </div>
                )}
                <div
                  id={`${listId}-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={o.value === value}
                  className={'na-ss-option' + (i === active ? ' is-active' : '') + (o.value === value ? ' is-on' : '')}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(o)}
                >
                  <span className="na-ss-label">{o.label}</span>
                  {o.hint && <span className="na-ss-opt-hint">{o.hint}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A new website's time zone until another is chosen. */
export const DEFAULT_ZONE = 'America/Los_Angeles';

/**
 * Large cities that are not a time zone's own name, so "where the website is based" finds its zone
 * (San Diego → America/Los_Angeles). States and provinces too.
 */
const MORE_PLACES: Record<string, string> = {
  'America/Los_Angeles': 'San Francisco San Diego San Jose Sacramento Oakland Seattle Portland Las Vegas Reno Spokane Tacoma Long Beach Fresno Anaheim California Washington Oregon Nevada Pacific',
  'America/Denver': 'Salt Lake City Albuquerque Colorado Springs Boulder Cheyenne Billings El Paso Santa Fe Colorado Utah New Mexico Wyoming Montana Mountain',
  'America/Phoenix': 'Tucson Scottsdale Mesa Tempe Arizona',
  'America/Chicago': 'Dallas Houston Austin San Antonio Fort Worth Minneapolis Saint Paul St Louis Kansas City New Orleans Nashville Memphis Milwaukee Oklahoma City Omaha Madison Des Moines Little Rock Birmingham Texas Illinois Minnesota Missouri Wisconsin Tennessee Louisiana Alabama Oklahoma Iowa Kansas Arkansas Mississippi Central',
  'America/New_York': 'Boston Philadelphia Washington DC Miami Atlanta Orlando Tampa Jacksonville Charlotte Raleigh Baltimore Pittsburgh Cleveland Columbus Cincinnati Buffalo Newark Richmond Virginia Beach Brooklyn Manhattan Florida Georgia Massachusetts Pennsylvania Ohio New Jersey Virginia North Carolina South Carolina Maryland Connecticut Maine Vermont Eastern',
  'America/Detroit': 'Ann Arbor Grand Rapids Lansing Michigan',
  'America/Indiana/Indianapolis': 'Fort Wayne Indiana',
  'America/Anchorage': 'Fairbanks Alaska',
  'Pacific/Honolulu': 'Hawaii Maui Hilo Waikiki',
  'America/Toronto': 'Ottawa Montreal Quebec City Mississauga Hamilton Ontario Quebec',
  'America/Vancouver': 'Victoria Surrey Burnaby Kelowna British Columbia',
  'America/Edmonton': 'Calgary Red Deer Alberta',
  'America/Winnipeg': 'Manitoba',
  'America/Regina': 'Saskatoon Saskatchewan',
  'America/Halifax': 'Nova Scotia',
  'America/Mexico_City': 'Guadalajara Puebla Queretaro Leon CDMX',
  'America/Sao_Paulo': 'Rio de Janeiro Brasilia Belo Horizonte Curitiba Porto Alegre Salvador',
  'America/Argentina/Buenos_Aires': 'Rosario La Plata Mar del Plata',
  'America/Bogota': 'Medellin Cali Barranquilla Cartagena Colombia',
  'America/Lima': 'Arequipa Cusco Peru',
  'America/Santiago': 'Valparaiso Chile',
  'Europe/London': 'Manchester Birmingham Liverpool Leeds Glasgow Edinburgh Bristol Cardiff Belfast Sheffield Newcastle Nottingham Oxford Cambridge England Scotland Wales UK United Kingdom Britain',
  'Europe/Dublin': 'Cork Galway Limerick Ireland',
  'Europe/Paris': 'Lyon Marseille Toulouse Nice Nantes Bordeaux Lille Strasbourg France',
  'Europe/Berlin': 'Munich Hamburg Frankfurt Cologne Stuttgart Dusseldorf Leipzig Dresden Nuremberg Hanover Bremen Germany',
  'Europe/Madrid': 'Barcelona Valencia Seville Malaga Bilbao Zaragoza Spain',
  'Europe/Rome': 'Milan Naples Turin Florence Venice Bologna Genoa Palermo Italy',
  'Europe/Amsterdam': 'Rotterdam The Hague Utrecht Eindhoven Netherlands Holland',
  'Europe/Brussels': 'Antwerp Ghent Bruges Belgium',
  'Europe/Zurich': 'Geneva Basel Bern Lausanne Switzerland',
  'Europe/Vienna': 'Salzburg Graz Innsbruck Austria',
  'Europe/Stockholm': 'Gothenburg Malmo Sweden',
  'Europe/Oslo': 'Bergen Trondheim Norway',
  'Europe/Copenhagen': 'Aarhus Denmark',
  'Europe/Helsinki': 'Tampere Turku Finland',
  'Europe/Warsaw': 'Krakow Wroclaw Gdansk Poznan Poland',
  'Europe/Lisbon': 'Porto Faro Portugal',
  'Europe/Athens': 'Thessaloniki Greece',
  'Europe/Istanbul': 'Ankara Izmir Antalya Turkey',
  'Europe/Prague': 'Brno Czechia Czech Republic',
  'Europe/Bucharest': 'Cluj Timisoara Romania',
  'Europe/Kyiv': 'Kiev Kharkiv Odesa Lviv Ukraine',
  'Asia/Dubai': 'Abu Dhabi Sharjah UAE Emirates',
  'Asia/Riyadh': 'Jeddah Mecca Medina Dammam Saudi Arabia',
  'Asia/Qatar': 'Doha',
  'Asia/Jerusalem': 'Tel Aviv Haifa Israel',
  'Africa/Cairo': 'Alexandria Giza Egypt',
  'Africa/Johannesburg': 'Cape Town Durban Pretoria South Africa',
  'Africa/Lagos': 'Abuja Kano Ibadan Nigeria',
  'Africa/Nairobi': 'Mombasa Kenya',
  'Africa/Casablanca': 'Rabat Marrakesh Tangier Morocco',
  'Asia/Kolkata': 'Mumbai Delhi New Delhi Bangalore Bengaluru Hyderabad Chennai Pune Ahmedabad Jaipur Calcutta India IST',
  'Asia/Karachi': 'Lahore Islamabad Faisalabad Pakistan',
  'Asia/Dhaka': 'Chittagong Bangladesh',
  'Asia/Shanghai': 'Beijing Shenzhen Guangzhou Chengdu Hangzhou Wuhan Nanjing China',
  'Asia/Tokyo': 'Osaka Kyoto Yokohama Nagoya Sapporo Fukuoka Japan',
  'Asia/Seoul': 'Busan Incheon South Korea',
  'Asia/Singapore': 'Singapore',
  'Asia/Bangkok': 'Chiang Mai Phuket Thailand',
  'Asia/Ho_Chi_Minh': 'Saigon Hanoi Da Nang Vietnam',
  'Asia/Jakarta': 'Surabaya Bandung Indonesia',
  'Asia/Manila': 'Cebu Davao Quezon City Philippines',
  'Asia/Kuala_Lumpur': 'Penang Johor Bahru Malaysia',
  'Australia/Sydney': 'Canberra Newcastle Wollongong New South Wales',
  'Australia/Melbourne': 'Geelong Victoria',
  'Australia/Brisbane': 'Gold Coast Cairns Queensland',
  'Australia/Perth': 'Fremantle Western Australia',
  'Australia/Adelaide': 'South Australia',
  'Pacific/Auckland': 'Wellington Christchurch New Zealand',
};

/** Browsers still list some zones under their older names; the picker offers today's. */
const NEWER_NAME: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Europe/Kiev': 'Europe/Kyiv',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Coral_Harbour': 'America/Atikokan',
  'America/Godthab': 'America/Nuuk',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Africa/Asmera': 'Africa/Asmara',
};

/** Other names people type for a country, separated by |. */
const COUNTRY_ALIASES: Record<string, string> = {
  US: 'USA|America|United States of America',
  GB: 'UK|Britain|Great Britain|England|Scotland|Wales',
  AE: 'UAE|Emirates',
  KR: 'Korea',
  RU: 'Russian Federation',
  CZ: 'Czech Republic',
  NL: 'Holland',
  TR: 'Turkey',
  CD: 'DRC|Democratic Republic of the Congo',
  CI: 'Ivory Coast',
  MM: 'Burma',
  SA: 'KSA',
  HK: 'Hong Kong',
  TW: 'Taiwan',
};

/** Every time zone, findable by country, city, region, its name (Pacific Time), abbreviation (PST) or offset (UTC-8). */
export function timeZoneOptions(current: string): SearchOption[] {
  let list: string[];
  try {
    list = (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone');
  } catch {
    list = ['UTC'];
  }
  // Under today's names (Asia/Kolkata, not Asia/Calcutta): every server knows those.
  list = [...new Set(list.map((z) => NEWER_NAME[z] ?? z))];
  if (!list.includes('UTC')) list = ['UTC', ...list];
  if (current && !list.includes(current)) list = [current, ...list];
  const now = new Date();
  const part = (zone: string, opt: Intl.DateTimeFormatOptions, type = 'timeZoneName') => {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: zone, ...opt }).formatToParts(now).find((p) => p.type === type)?.value ?? '';
    } catch {
      return '';
    }
  };
  let mine = '';
  try {
    mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    mine = '';
  }
  let names: { of(code: string): string | undefined } | null = null;
  try {
    names = new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    names = null;
  }
  const countryName = (code: string): string => {
    try {
      return (code && names?.of(code)) || '';
    } catch {
      return '';
    }
  };
  const opts = list.map((z): SearchOption & { minutes: number } => {
    const code = zoneCountry(z);
    const country = countryName(code);
    const offset = part(z, { timeZoneName: 'longOffset' }).replace('GMT', 'UTC') || 'UTC';
    const m = /UTC([+-])(\d{2}):?(\d{2})?/.exec(offset);
    const minutes = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
    const short = part(z, { timeZoneName: 'short' });
    const long = part(z, { timeZoneName: 'long' });
    const generic = part(z, { timeZoneName: 'longGeneric' });
    const hours = m ? `UTC${m[1]}${Number(m[2])}${m[3] && m[3] !== '00' ? ':' + m[3] : ''} GMT${m[1]}${Number(m[2])}` : 'UTC GMT UTC+0';
    const time = part(z, { hour: 'numeric', minute: '2-digit' }, 'hour') ? new Intl.DateTimeFormat('en-US', { timeZone: z, hour: 'numeric', minute: '2-digit' }).format(now) : '';
    return {
      value: z,
      label: z.replace(/_/g, ' ').replace(/\//g, ' / '),
      hint: `${country ? country + ' · ' : ''}${offset === 'UTC' ? 'UTC±0' : offset.replace('-', '−')}${time ? ' · ' + time : ''}`,
      keywords: [short, long, generic, hours, offset, MORE_PLACES[z] ?? '', (COUNTRY_ALIASES[code] ?? '').replace(/\|/g, ' ')].join(' '),
      lead: [country, ...(COUNTRY_ALIASES[code] ? [COUNTRY_ALIASES[code]] : [])].filter(Boolean).join('|') || undefined,
      // Zones with more places listed are the ones most people are in.
      weight: MORE_PLACES[z] ? MORE_PLACES[z].split(' ').length : 0,
      minutes,
    };
  });
  const top = [current, mine, DEFAULT_ZONE, 'UTC'].filter((z, i, a) => z && a.indexOf(z) === i && opts.some((o) => o.value === z));
  return [
    ...top.map((z) => ({ ...opts.find((o) => o.value === z)!, group: 'Suggested' })).filter((o) => o.value),
    ...opts.filter((o) => !top.includes(o.value)).map((o) => ({ ...o, group: 'All time zones' })),
  ].map(({ minutes: _m, ...o }) => o);
}
