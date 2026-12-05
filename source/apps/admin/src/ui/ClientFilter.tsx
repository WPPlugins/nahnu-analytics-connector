import { useEffect, useId, useRef, useState } from 'react';

export interface ClientOption {
  id: string;
  name: string;
  sites: number;
}

/**
 * A button showing the chosen client; clicking it opens a small panel with every client, a search
 * box, "All clients" and "Not linked". 'all' and 'none' are the two special values.
 */
export function ClientFilter({ clients, value, unlinked, total, onChange }: { clients: ClientOption[]; value: string; unlinked: number; total: number; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const wrap = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    setQ('');
    window.setTimeout(() => search.current?.focus(), 0);
    const away = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        wrap.current?.querySelector<HTMLButtonElement>('.na-cfilter-btn')?.focus();
      }
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const chosen = value === 'all' ? 'All clients' : value === 'none' ? 'Not linked' : (clients.find((c) => c.id === value)?.name ?? 'All clients');
  const needle = q.trim().toLowerCase();
  const shown = clients.filter((c) => !needle || c.name.toLowerCase().includes(needle));
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
  };
  const option = (v: string, label: string, count: number) => (
    <li key={v}>
      <button type="button" className={'na-cfilter-option' + (value === v ? ' is-on' : '')} aria-pressed={value === v} onClick={() => pick(v)}>
        <span className="na-cfilter-name">{label}</span>
        <span className="na-cfilter-count">{count}</span>
        {value === v && (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        )}
      </button>
    </li>
  );

  return (
    <div className="na-cfilter" ref={wrap}>
      <button type="button" className={'na-cfilter-btn' + (value !== 'all' ? ' is-set' : '')} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm10 8v-1.5a3.5 3.5 0 0 0-2.5-3.35M15 4.15a3.5 3.5 0 0 1 0 6.7" />
        </svg>
        <span className="na-cfilter-label">{chosen}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {value !== 'all' && (
        <button type="button" className="na-cfilter-clear" onClick={() => onChange('all')} aria-label={`Show all clients (now: ${chosen})`}>
          ×
        </button>
      )}
      {open && (
        <div className="na-cfilter-panel" id={panelId} role="dialog" aria-label="Choose a client">
          <div className="na-searchbox is-small">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" />
                <path d="M20 20l-4.2-4.2" />
              </svg>
              <label className="na-sr" htmlFor={panelId + '-q'}>
                Search clients
              </label>
              <input id={panelId + '-q'} ref={search} type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" autoComplete="off" />
          </div>
          <ul className="na-cfilter-list">
            {!needle && option('all', 'All clients', total)}
            {shown.map((c) => option(c.id, c.name, c.sites))}
            {!needle && unlinked > 0 && option('none', 'Not linked', unlinked)}
            {needle && shown.length === 0 && <li className="na-cfilter-empty">No client matches “{q.trim()}”.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
