import { iconClass } from './logos';
import { num } from './format';

export interface BarRow {
  name: string;
  value: number;
  extra?: string;
  /** The raw value to filter by, when the shown name differs (a country code, say). */
  key?: string;
  /** A flag or similar shown before the name. */
  icon?: string;
  /** Full text on hover, when the name is short (a city without its country). */
  title?: string;
}

/** A row's share of the total: one decimal under 10%, whole numbers above. */
export function pct(value: number, total: number): string {
  if (!total || value <= 0) return '0%';
  const p = (value / total) * 100;
  if (p < 0.1) return '<0.1%';
  return (p < 10 ? Math.round(p * 10) / 10 : Math.round(p)) + '%';
}

export function BarList({ rows, valueLabel, extraLabel, nameLabel, mono, empty = 'No data for this period yet.', onPick, total }: {
  rows: BarRow[];
  /** The total the values are part of (all visitors): adds a column with each row's share. */
  total?: number;
  valueLabel: string;
  nameLabel: string;
  extraLabel?: string;
  mono?: boolean;
  empty?: string;
  /** Click a row to filter the dashboard by it. */
  onPick?: (key: string, name: string) => void;
}) {
  if (rows.length === 0) return <p className="na-muted na-empty-list">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="na-bars">
      <div className="na-bars-head">
        <span>{nameLabel}</span>
        <span className="na-bars-vals">
          {extraLabel && <span>{extraLabel}</span>}
          <span>{valueLabel}</span>
          {!!total && <span className="na-bars-pct" title={`Share of all ${valueLabel.toLowerCase()}`}>%</span>}
        </span>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.key ?? r.name}>
            <span className="na-bar" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} aria-hidden="true" />
            {onPick ? (
              <button type="button" className={'na-bar-name na-bar-pick' + (mono ? ' is-mono' : '')} title={`Filter by ${r.title ?? r.name}`} onClick={() => onPick(r.key ?? r.name, r.title ?? r.name)}>
                {r.icon && <img className={iconClass(r.icon)} src={r.icon} alt="" width={20} height={r.icon.endsWith('.svg') ? 20 : 15} loading="lazy" />}
                {r.name}
              </button>
            ) : (
              <span className={'na-bar-name' + (mono ? ' is-mono' : '')} title={r.title ?? r.name}>
                {r.icon && <img className={iconClass(r.icon)} src={r.icon} alt="" width={20} height={r.icon.endsWith('.svg') ? 20 : 15} loading="lazy" />}
                {r.name}
              </span>
            )}
            <span className="na-bars-vals">
              {extraLabel && <span className="na-muted">{r.extra ?? '—'}</span>}
              <span>{num(r.value)}</span>
              {!!total && <span className="na-bars-pct na-muted">{pct(r.value, total)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="na-tabs" role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button key={k} type="button" className={'na-tab' + (k === value ? ' is-on' : '')} aria-pressed={k === value} onClick={() => onChange(k)}>
          {text}
        </button>
      ))}
    </div>
  );
}

