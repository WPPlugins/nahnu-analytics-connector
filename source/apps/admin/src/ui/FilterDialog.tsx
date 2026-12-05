import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FILTER_LABELS } from '../types';
import { flag, placeLabel } from './places';
import { iconClass } from './logos';

export const OPS: [string, string][] = [
  ['', 'is'],
  ['!=', 'is not'],
  ['~=', 'contains'],
  ['!~', 'does not contain'],
];

/** "!=Google" → { op: '!=', value: 'Google' }. */
export function splitFilter(raw: string): { op: string; value: string } {
  const op = OPS.find(([p]) => p && raw.startsWith(p))?.[0] ?? '';
  return { op, value: raw.slice(op.length) };
}
export const opWord = (raw: string) => OPS.find(([p]) => p === splitFilter(raw).op)?.[1] ?? 'is';
export const filterLabel = (key: string) => (key.startsWith('prop:') ? `Property ${key.slice(5)}` : FILTER_LABELS[key] ?? key);

/** The filter keys, grouped the way the dashboard shows them. */
const GROUPS: [string, (k: string) => boolean][] = [
  ['Pages', (k) => ['page', 'entry', 'exit', 'hostname'].includes(k)],
  ['Sources', (k) => ['channel', 'source', 'campaign', 'utm_source', 'utm_medium', 'term', 'content'].includes(k)],
  ['Location', (k) => ['country', 'region', 'city'].includes(k)],
  ['Technology', (k) => ['device', 'browser', 'browser_version', 'os', 'os_version'].includes(k)],
  ['Goals & properties', (k) => k === 'event' || k.startsWith('prop:')],
];

export interface Suggestion {
  name: string;
  visitors?: number;
  icon?: string;
}

/** Add or change a filter: what (grouped list), how (is, is not, contains) and the value, picked from what was seen or typed. */
export function FilterDialog({ initialKey, initialValue, keys, suggest, onApply, onClose }: {
  initialKey?: string;
  initialValue?: string;
  keys: string[];
  /** Values seen in the period: names, or names with their visitors and an icon. */
  suggest: (key: string) => (string | Suggestion)[];
  onApply: (key: string, value: string, name: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const start = splitFilter(initialValue ?? '');
  const [key, setKey] = useState(initialKey ?? keys[0]);
  const [op, setOp] = useState(start.op);
  const [value, setValue] = useState(start.value);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    input.current?.focus();
  }, []);
  // On a phone the fields are one scrolling row: keep the chosen one in view.
  useEffect(() => {
    ref.current?.querySelector('.na-filter-key.is-on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [key]);
  const place = key === 'country' || key === 'region' || key === 'city';
  const nice = (v: string) => (place ? placeLabel(key, v).title : v);
  const options = useMemo(() => {
    const all = suggest(key).map((o) => (typeof o === 'string' ? { name: o } : o));
    const q = value.trim().toLowerCase();
    return (q ? all.filter((o) => o.name.toLowerCase().includes(q) || nice(o.name).toLowerCase().includes(q)) : all).slice(0, 60);
  }, [key, value]);
  const iconFor = (o: Suggestion): string | undefined => o.icon ?? (key === 'country' ? flag(o.name) : undefined);
  const groups = GROUPS.map(([name, test]) => [name, keys.filter(test)] as const).filter(([, ks]) => ks.length);
  const other = keys.filter((k) => !GROUPS.some(([, test]) => test(k)));

  const apply = (raw: string) => {
    const v = raw.trim();
    if (!v) return;
    onApply(key, op + v, nice(v));
    ref.current?.close();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    apply(value);
  };
  const pickKey = (k: string) => {
    setKey(k);
    setValue('');
    input.current?.focus();
  };

  return (
    <dialog ref={ref} className="na-dialog na-filter" aria-labelledby="na-filter-title" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="na-dialog-head">
        <h2 id="na-filter-title">{initialKey ? 'Change filter' : 'Add a filter'}</h2>
        <button className="na-btn na-btn-icon" type="button" onClick={() => ref.current?.close()} aria-label="Close">
          ×
        </button>
      </div>
      <div className="na-filter-body">
        {!initialKey && (
          <nav className="na-filter-keys" aria-label="Filter by">
            {[...groups, ...(other.length ? ([['Other', other]] as const) : [])].map(([name, ks]) => (
              <div key={name} className="na-filter-group">
                <div className="na-filter-group-name">{name}</div>
                {ks.map((k) => (
                  <button key={k} type="button" className={'na-filter-key' + (k === key ? ' is-on' : '')} aria-pressed={k === key} onClick={() => pickKey(k)}>
                    {filterLabel(k)}
                  </button>
                ))}
              </div>
            ))}
          </nav>
        )}
        <form className="na-filter-form" onSubmit={submit}>
          <div className="na-filter-what">
            <span className="na-muted na-small">Show visits where</span>
            <strong>{filterLabel(key)}</strong>
          </div>
          <div className="na-segmented" role="radiogroup" aria-label="Match">
            {OPS.map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={op === k} className={op === k ? 'is-on' : ''} onClick={() => setOp(k)}>
                {l}
              </button>
            ))}
          </div>
          <div className="na-field">
            <label htmlFor="na-f-value" className="na-sr">
              Value
            </label>
            <input
              ref={input}
              id="na-f-value"
              className="na-filter-input"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder={op.includes('~') ? 'Text to look for' : `Search or type a ${filterLabel(key).toLowerCase()}`}
            />
          </div>
          {options.some((o) => o.visitors !== undefined) && (
            <div className="na-filter-values-head" aria-hidden="true">
              <span>Seen in this period</span>
              <span>Visitors</span>
            </div>
          )}
          <ul className="na-filter-values" aria-label="Values seen in this period">
            {options.length === 0 && <li className="na-muted na-small na-filter-empty">{value.trim() ? 'Nothing seen like that: press Apply to use what you typed.' : 'No values seen in this period.'}</li>}
            {options.map((o) => {
              const icon = iconFor(o);
              return (
                <li key={o.name}>
                  <button type="button" className={o.name === value ? 'is-on' : ''} onClick={() => setValue(o.name)} onDoubleClick={() => apply(o.name)} title="Click to choose, double-click to apply">
                    <span className="na-filter-icon" aria-hidden="true">
                      {icon && <img className={iconClass(icon)} src={icon} alt="" width={18} height={icon.endsWith('.svg') ? 18 : 13} loading="lazy" />}
                    </span>
                    <span className="na-filter-value">{nice(o.name) || '(none)'}</span>
                    {o.visitors !== undefined && <span className="na-filter-visitors">{o.visitors.toLocaleString()}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="na-actions">
            <button className="na-btn" type="button" onClick={() => ref.current?.close()}>
              Cancel
            </button>
            <button className="na-btn na-btn-primary" type="submit" disabled={!value.trim()}>
              Apply filter
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
