import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { DashLayout } from '../../types';

// The site dashboard's widgets: their default order, size and name. The agency reorders and hides
// them per site (Customize, in wp-admin); the client portal and share links show the same layout.

export type WidgetId = 'kpis' | 'sources' | 'pages' | 'locations' | 'devices' | 'goals' | 'suggestions' | 'conversions' | 'funnels' | 'journeys' | 'search' | 'ai' | 'terms' | 'indexing' | 'notfound' | 'linked' | 'shortlinks' | 'explore' | 'combined';

export interface WidgetInfo {
  id: WidgetId;
  label: string;
  size: 'full' | 'half';
  /** When it only shows with something set up (Google or Bing linked, goal ideas in wp-admin). */
  note?: string;
  /** What the card shows, in a few words (Customize). */
  about: string;
}

export const WIDGETS: WidgetInfo[] = [
  { id: 'kpis', label: 'Key numbers and chart', size: 'full', about: 'Visitors, visits, pageviews, bounce rate, visit duration and the chart' },
  { id: 'combined', label: 'Websites in this view', size: 'full', note: 'Combined views only', about: 'Each website in the view with its own numbers' },
  { id: 'sources', label: 'Top sources', size: 'half', about: 'Channels, sources, AI assistants and campaigns' },
  { id: 'pages', label: 'Top pages', size: 'half', about: 'Most visited pages, entry and exit pages, hostnames' },
  { id: 'locations', label: 'Locations', size: 'half', about: 'Map, countries, regions and cities' },
  { id: 'devices', label: 'Devices', size: 'half', about: 'Device size, browsers and operating systems' },
  { id: 'goals', label: 'Goals & events', size: 'full', about: 'Goals, events and their properties' },
  { id: 'explore', label: 'Explore', size: 'full', about: 'What visitors did, step by step' },
  { id: 'suggestions', label: 'Goal ideas', size: 'full', note: 'Only in wp-admin', about: 'Goals worth tracking, found from what visitors do' },
  { id: 'conversions', label: 'Paths to conversion', size: 'full', note: 'Not on share links', about: 'Where buyers came from and the pages they passed' },
  { id: 'linked', label: 'Linked websites', size: 'full', note: 'Needs linked websites; not on share links', about: 'Visitors who went on to your other websites' },
  { id: 'shortlinks', label: 'Short links', size: 'full', note: 'Needs Nahnu Links', about: 'Clicks and visits from Nahnu Links short links' },
  { id: 'funnels', label: 'Funnels', size: 'half', about: 'Steps to a goal and where visitors drop off' },
  { id: 'journeys', label: 'Journeys', size: 'half', about: 'Where visitors went after a page' },
  { id: 'search', label: 'Search', size: 'full', note: 'Needs Google or Bing', about: 'Clicks, impressions and positions on Google and Bing' },
  { id: 'ai', label: 'AI search', size: 'half', about: 'Visits from ChatGPT, Perplexity, Gemini and others' },
  { id: 'terms', label: 'New and lost search terms', size: 'half', note: 'Needs Google or Bing', about: 'Search terms that started or stopped bringing visits' },
  { id: 'indexing', label: 'Indexing', size: 'half', note: 'Needs Google or Bing', about: 'Pages Google and Bing have indexed, and problems' },
  { id: 'notfound', label: 'Pages not found', size: 'half', note: 'When there are any; not on share links', about: 'Missing pages visitors asked for' },
];
const IDS = WIDGETS.map((w) => w.id);

/** A saved layout, made whole: unknown widgets dropped, new ones in their default place. */
export function resolveLayout(l: DashLayout | null | undefined): { order: WidgetId[]; hidden: Set<WidgetId> } {
  const order = (l?.order ?? []).filter((x, i, a): x is WidgetId => IDS.includes(x as WidgetId) && a.indexOf(x) === i);
  IDS.forEach((w, i) => {
    if (order.includes(w)) return;
    const before = i > 0 ? order.indexOf(IDS[i - 1]) : -1;
    order.splice(before + 1, 0, w);
  });
  return { order, hidden: new Set((l?.hidden ?? []).filter((x): x is WidgetId => IDS.includes(x as WidgetId))) };
}

/** The default layout: every card, in its usual place. */
const DEFAULT = resolveLayout(null);

/**
 * The Customize dialog. Cards shown are listed in their order (drag them, use the arrows, or focus
 * the handle and press the arrow keys); a switch hides one, and hidden cards wait below to be shown
 * again. Beside the list, a small map of the dashboard shows how the cards will sit, half-width
 * cards side by side. Nothing changes until Save.
 */
export function LayoutDialog({
  layout,
  onSave,
  onClose,
  showing,
  siteName,
}: {
  layout: DashLayout | null;
  onSave: (l: DashLayout | null) => Promise<void>;
  onClose: () => void;
  /** Cards with something to show on this dashboard right now; the others take no space. */
  showing?: Set<WidgetId>;
  siteName?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const start = useMemo(() => resolveLayout(layout), []);
  const [order, setOrder] = useState<WidgetId[]>(start.order);
  const [hidden, setHidden] = useState<Set<WidgetId>>(start.hidden);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState<WidgetId | null>(null);
  const [lit, setLit] = useState<WidgetId | null>(null);
  const [said, setSaid] = useState('');
  const rows = useRef<Partial<Record<WidgetId, HTMLLIElement | null>>>({});

  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    const close = () => onClose();
    d?.addEventListener('close', close);
    return () => d?.removeEventListener('close', close);
  }, []);

  const info = (id: WidgetId) => WIDGETS.find((w) => w.id === id)!;
  // A card only for combined views is left out of a website's own list.
  const listed = (id: WidgetId) => id !== 'combined' || !!showing?.has('combined');
  const has = (id: WidgetId) => !showing || showing.has(id);
  const shown = order.filter((id) => listed(id) && !hidden.has(id));
  const off = order.filter((id) => listed(id) && hidden.has(id));

  const key = (o: WidgetId[], h: Set<WidgetId>) => o.join(',') + '|' + [...h].sort().join(',');
  const dirty = key(order, hidden) !== key(start.order, start.hidden);
  const isDefault = key(order, hidden) === key(DEFAULT.order, DEFAULT.hidden);

  /** Moves a shown card up or down among the shown cards. */
  const move = (id: WidgetId, by: number) => {
    const at = shown.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= shown.length) return;
    const target = shown[to];
    setOrder((o) => {
      const next = o.filter((x) => x !== id);
      const t = next.indexOf(target);
      next.splice(by > 0 ? t + 1 : t, 0, id);
      return next;
    });
    setSaid(`${info(id).label}: ${to + 1} of ${shown.length}`);
  };
  const setOff = (id: WidgetId, hide: boolean) => {
    setHidden((h) => {
      const next = new Set(h);
      if (hide) next.add(id);
      else next.delete(id);
      return next;
    });
    setSaid(`${info(id).label} ${hide ? 'hidden' : 'shown'}`);
  };

  const close = () => {
    if (dirty && !window.confirm('Close without saving your changes?')) return;
    ref.current?.close();
  };
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      // The default layout is saved as none, so later new cards land in their usual place.
      await onSave(isDefault ? null : { order, hidden: [...hidden] });
      ref.current?.close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const onDragOver = (e: DragEvent, id: WidgetId) => {
    if (!drag || drag === id) return;
    e.preventDefault();
    setOrder((o) => {
      const next = o.filter((x) => x !== drag);
      const at = next.indexOf(id);
      next.splice(o.indexOf(drag) < o.indexOf(id) ? at + 1 : at, 0, drag);
      return next;
    });
  };
  const onHandleKey = (e: KeyboardEvent, id: WidgetId) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    move(id, e.key === 'ArrowUp' ? -1 : 1);
    // The handle keeps focus as its row moves.
    requestAnimationFrame(() => rows.current[id]?.querySelector<HTMLButtonElement>('.na-lay-grip')?.focus());
  };

  // The map: cards that will show, in a two-column grid where a full-width card takes a whole row.
  const cells: { id?: WidgetId; full: boolean }[] = [];
  let col = 0;
  for (const id of shown.filter(has)) {
    const full = info(id).size === 'full';
    if (full && col === 1) cells.push({ full: false }), (col = 0);
    cells.push({ id, full });
    col = full ? 0 : (col + 1) % 2;
  }
  if (col === 1) cells.push({ full: false });
  const gaps = cells.filter((c) => !c.id).length;

  // A plain function, not a component: the rows keep their elements (and focus, and a drag) as
  // the list changes.
  const row = (id: WidgetId) => {
    const w = info(id);
    const i = shown.indexOf(id);
    const isOff = hidden.has(id);
    const nothing = !isOff && !has(id);
    return (
      <li
        key={id}
        ref={(el) => {
          rows.current[id] = el;
        }}
        className={'na-lay-row' + (isOff ? ' is-off' : '') + (drag === id ? ' is-drag' : '') + (lit === id ? ' is-lit' : '')}
        draggable={!isOff}
        onDragStart={(e) => {
          setDrag(id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', id);
        }}
        onDragOver={(e) => !isOff && onDragOver(e, id)}
        onDrop={(e) => e.preventDefault()}
        onDragEnd={() => setDrag(null)}
        onMouseEnter={() => setLit(id)}
        onMouseLeave={() => setLit((x) => (x === id ? null : x))}
        onFocus={() => setLit(id)}
      >
        {!isOff && (
          <button type="button" className="na-lay-grip" aria-label={`Move ${w.label}. Use the up and down arrow keys.`} title="Drag, or focus and use the arrow keys" onKeyDown={(e) => onHandleKey(e, id)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="9" cy="6" r="1.6" />
              <circle cx="15" cy="6" r="1.6" />
              <circle cx="9" cy="12" r="1.6" />
              <circle cx="15" cy="12" r="1.6" />
              <circle cx="9" cy="18" r="1.6" />
              <circle cx="15" cy="18" r="1.6" />
            </svg>
          </button>
        )}
        <div className="na-lay-text">
          <span className="na-lay-name">
            {!isOff && <span className="na-lay-pos">{i + 1}</span>}
            {w.label}
            <span className={'na-lay-size is-' + w.size} title={w.size === 'full' ? 'Takes the whole width' : 'Takes half the width: two sit side by side'}>
              {w.size === 'full' ? 'Full width' : 'Half width'}
            </span>
          </span>
          <span className="na-muted na-small">{w.about}</span>
          {(w.note || nothing) && (
            <span className={'na-small ' + (nothing ? 'na-lay-warn' : 'na-muted')}>
              {nothing ? 'Nothing to show here yet, so it takes no space' + (w.note ? ` · ${w.note}` : '') : w.note}
            </span>
          )}
        </div>
        {isOff ? (
          <button type="button" className="na-btn na-btn-sm" onClick={() => setOff(id, false)}>
            Show
          </button>
        ) : (
          <div className="na-lay-acts">
            <button type="button" className="na-btn na-btn-icon na-btn-sm" onClick={() => move(id, -1)} disabled={i === 0} aria-label={`Move ${w.label} up`} title="Move up">
              ↑
            </button>
            <button type="button" className="na-btn na-btn-icon na-btn-sm" onClick={() => move(id, 1)} disabled={i === shown.length - 1} aria-label={`Move ${w.label} down`} title="Move down">
              ↓
            </button>
            <button type="button" className="na-btn na-btn-sm na-lay-hide" onClick={() => setOff(id, true)} aria-label={`Hide ${w.label}`}>
              Hide
            </button>
          </div>
        )}
      </li>
    );
  };

  return (
    <dialog
      ref={ref}
      className="na-dialog na-lay-dialog"
      aria-labelledby="na-layout-title"
      aria-describedby="na-layout-desc"
      onCancel={(e) => {
        // Escape asks first when there are changes.
        e.preventDefault();
        close();
      }}
    >
      <div className="na-dialog-head">
        <div>
          <h2 id="na-layout-title">Customize this dashboard</h2>
          <p id="na-layout-desc" className="na-muted na-small">
            Choose which cards {siteName ? `${siteName}’s` : 'this'} dashboard shows, and in what order. It changes for everyone who sees it: your team, the client portal and share links.
          </p>
        </div>
        <button className="na-btn na-btn-icon" type="button" onClick={close} aria-label="Close">
          ×
        </button>
      </div>

      <div className="na-lay-body">
        <div className="na-lay-lists">
          <h3 className="na-lay-h">
            Shown <span className="na-muted">({shown.length})</span>
          </h3>
          <p className="na-muted na-small na-lay-hint">Drag a card by its handle, or use the arrows, to change the order. Top of the list is top of the dashboard.</p>
          <ol className="na-lay-list" aria-label="Cards shown, in order">
            {shown.map(row)}
            {shown.length === 0 && <li className="na-muted na-small na-lay-empty">No cards shown. Show one from the list below.</li>}
          </ol>
          {off.length > 0 && (
            <>
              <h3 className="na-lay-h">
                Hidden <span className="na-muted">({off.length})</span>
              </h3>
              <ul className="na-lay-list" aria-label="Hidden cards">
                {off.map(row)}
              </ul>
            </>
          )}
        </div>

        <aside className="na-lay-preview" aria-label="Preview of the dashboard">
          <h3 className="na-lay-h">Preview</h3>
          <div className="na-lay-map" aria-hidden="true">
            {cells.map((c, n) =>
              c.id ? (
                <button
                  type="button"
                  tabIndex={-1}
                  key={c.id}
                  className={'na-lay-cell' + (c.full ? ' is-full' : '') + (c.id === 'kpis' ? ' is-tall' : '') + (lit === c.id ? ' is-lit' : '')}
                  onMouseEnter={() => setLit(c.id!)}
                  onMouseLeave={() => setLit((x) => (x === c.id ? null : x))}
                  onClick={() => rows.current[c.id!]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}
                >
                  {info(c.id).label}
                </button>
              ) : (
                <span key={'gap' + n} className="na-lay-cell is-gap" />
              ),
            )}
          </div>
          {gaps > 0 ? (
            <p className="na-small na-lay-warn">
              {gaps === 1 ? 'A half-width card sits alone, leaving an empty space' : `${gaps} half-width cards sit alone, leaving empty spaces`} (dashed). Put half-width cards in pairs to fill each row.
            </p>
          ) : (
            <p className="na-muted na-small">Half-width cards sit side by side; on a phone every card takes the whole width.</p>
          )}
        </aside>
      </div>

      <p className="na-sr" role="status" aria-live="polite">
        {said}
      </p>
      {error && <p className="na-field-error">{error}</p>}
      <div className="na-actions na-dialog-actions na-lay-foot">
        <button
          type="button"
          className="na-link-btn"
          disabled={busy || isDefault}
          onClick={() => {
            setOrder(DEFAULT.order);
            setHidden(new Set(DEFAULT.hidden));
            setSaid('Back to the default layout. Save to keep it.');
          }}
          title="Every card, in its usual order. Nothing changes until you save."
        >
          Restore the default layout
        </button>
        <span className="na-grow" />
        {dirty && <span className="na-small na-lay-dirty">Unsaved changes</span>}
        <button type="button" className="na-btn" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button type="button" className="na-btn na-btn-primary" disabled={busy || !dirty} onClick={save}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </dialog>
  );
}
