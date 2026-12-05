import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';

export interface PendingItem {
  id: string;
  name: string;
  at: string;
  why: string;
  /** The version waiting: a newer one is a new notification. */
  v?: string;
}

/** Read marks, kept per WordPress user (so they follow the person to any device). */
export interface ReadStore {
  load(): Promise<string[]>;
  mark(keys: string[], read: boolean): Promise<string[]>;
}

/** Tells every bell on the page to look again (after an approval, say). */
export const pendingChanged = () => window.dispatchEvent(new Event('na:pending-changed'));

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

/** A notification's name for its read mark: what it is about, and its version. */
export const noteKey = (p: PendingItem) => `llms:${p.id}:${(p.v || p.at).replace(/[^A-Za-z0-9_-]/g, '-')}`.slice(0, 120);

/**
 * The notification bell, top right in wp-admin and the client portal: new llms.txt versions that
 * wait for approval. It opens a window with all of them (unread first, or all), each a link to look
 * at it and approve, and marked read one by one or all at once; the badge counts the unread ones.
 * Checks when the page opens, every five minutes, and right after something was approved or discarded.
 */
export function Bell({
  load,
  href,
  go,
  read,
  every = 300_000,
}: {
  load: () => Promise<PendingItem[]>;
  href: (p: PendingItem) => string;
  go?: (p: PendingItem) => (e: MouseEvent<HTMLAnchorElement>) => void;
  read?: ReadStore;
  every?: number;
}) {
  const [items, setItems] = useState<PendingItem[] | null>(null);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [show, setShow] = useState<'unread' | 'all'>('unread');
  const [error, setError] = useState('');
  const btn = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  // Marks being saved: only the latest answer counts, and a check meanwhile does not undo them.
  const saving = useRef(0);
  const latest = useRef(0);
  // One save at a time, in order: two at once could each overwrite the other's marks on the server.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const check = useCallback(() => {
    load()
      .then(setItems)
      .catch(() => setItems((x) => x ?? []));
    const at = latest.current;
    read
      ?.load()
      .then((r) => {
        if (!saving.current && at === latest.current) setSeen(new Set(r));
      })
      .catch(() => undefined);
  }, [load, read]);

  useEffect(() => {
    check();
    const t = window.setInterval(check, every);
    window.addEventListener('na:pending-changed', check);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('na:pending-changed', check);
    };
  }, [check, every]);

  const close = () => {
    setOpen(false);
    btn.current?.focus();
  };

  // A modal window: Escape closes it, Tab stays inside, focus goes in and comes back to the bell.
  useEffect(() => {
    if (!open) return;
    const el = dialog.current;
    el?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
      if (e.key === 'Tab' && el) {
        const f = [...el.querySelectorAll<HTMLElement>('a[href],button:not([disabled])')];
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = was;
    };
  }, [open]);

  const all = items ?? [];
  const unread = all.filter((p) => !seen.has(noteKey(p)));
  const n = read ? unread.length : all.length;
  const list = show === 'unread' && read ? unread : all;

  const mark = async (keys: string[], isRead: boolean) => {
    if (!read || !keys.length) return;
    setError('');
    const flip = (s: Set<string>, on: boolean) => {
      const next = new Set(s);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    };
    setSeen((s) => flip(s, isRead));
    const mine = ++latest.current;
    saving.current++;
    try {
      const job = queue.current.catch(() => undefined).then(() => read.mark(keys, isRead));
      queue.current = job;
      const after = await job;
      if (mine === latest.current) setSeen(new Set(after));
    } catch (e) {
      if (mine === latest.current) setSeen((s) => flip(s, !isRead));
      setError((e as Error).message || 'That could not be saved. Try again.');
    } finally {
      saving.current--;
    }
  };

  return (
    <div className="na-bell">
      <button
        ref={btn}
        type="button"
        className={'na-bell-btn' + (n ? ' has-new' : '')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={n ? `Notifications: ${n} unread` : 'Notifications'}
        onClick={() => {
          if (!open) check();
          setOpen(!open);
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {n > 0 && (
          <span className="na-bell-count" aria-hidden="true">
            {n > 99 ? '99+' : n}
          </span>
        )}
      </button>
      {open && (
        <div className="na-modal-back na-bell-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
          <div ref={dialog} id="na-bell-panel" className="na-bell-dialog" role="dialog" aria-modal="true" aria-labelledby="na-bell-title">
            <div className="na-bell-top">
              <h2 id="na-bell-title">
                Notifications
                {read && unread.length > 0 && <span className="na-bell-new">{unread.length} unread</span>}
              </h2>
              <button type="button" className="na-bell-close" aria-label="Close" onClick={close} data-autofocus>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            {read && all.length > 0 && (
              <div className="na-bell-bar">
                <div className="na-segmented" role="radiogroup" aria-label="Show">
                  {(
                    [
                      ['unread', `Unread (${unread.length})`],
                      ['all', `All (${all.length})`],
                    ] as const
                  ).map(([k, l]) => (
                    <button key={k} type="button" role="radio" aria-checked={show === k} className={show === k ? 'is-on' : ''} onClick={() => setShow(k)}>
                      {l}
                    </button>
                  ))}
                </div>
                <button type="button" className="na-btn na-btn-sm" disabled={!unread.length} onClick={() => void mark(unread.map(noteKey), true)}>
                  Mark all as read
                </button>
              </div>
            )}
            {error && (
              <p className="na-notice is-error na-small" role="alert">
                {error}
              </p>
            )}
            <div className="na-bell-body">
              {!items ? (
                <p className="na-muted na-small">Loading…</p>
              ) : all.length === 0 ? (
                <p className="na-muted na-bell-empty">Nothing waiting. New llms.txt versions that need your approval show up here.</p>
              ) : list.length === 0 ? (
                <p className="na-muted na-bell-empty">
                  All read.{' '}
                  <button type="button" className="na-link-btn" onClick={() => setShow('all')}>
                    Show all {all.length}
                  </button>
                </p>
              ) : (
                <ul className="na-bell-list">
                  {list.map((p) => {
                    const k = noteKey(p);
                    const isRead = seen.has(k);
                    return (
                      <li key={k} className={isRead ? 'is-read' : 'is-unread'}>
                        <span className="na-bell-dot" aria-hidden="true" />
                        <a
                          href={href(p)}
                          className="na-bell-link"
                          onClick={(e) => {
                            void mark([k], true);
                            setOpen(false);
                            go?.(p)(e);
                          }}
                        >
                          <strong>{p.name}</strong>
                          <span>A new llms.txt waits for your approval</span>
                          <small>{when(p.at)}</small>
                        </a>
                        {read && (
                          <button type="button" className="na-btn na-btn-sm na-bell-mark" aria-label={`${isRead ? 'Mark as unread' : 'Mark as read'}: ${p.name}`} onClick={() => void mark([k], !isRead)}>
                            {isRead ? 'Mark as unread' : 'Mark as read'}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
