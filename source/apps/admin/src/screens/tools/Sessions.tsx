// Sessions: visits one by one, each as a timeline of what happened; People: the visitors a site
// named with identify(), with everything they did.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { duration, full, money } from '../../ui/format';
import { iconClass, listLogo, logo } from '../../ui/logos';
import { flag, placeLabel } from '../../ui/places';
import { ToolFrame, when, type ToolProps } from './Frame';
import type { DashboardSource } from '../dashboard/source';
import { ReplayDialog } from './Recordings';

export interface Visit {
  id: string;
  visitor: string;
  user: string;
  /** The name or e-mail the site gave with identify(). */
  name?: string;
  started: number;
  duration: number;
  views: number;
  entry: string;
  exit: string;
  source: string;
  channel: string;
  referrer: string;
  campaign: string;
  country: string;
  region: string;
  city: string;
  device: string;
  browser: string;
  os: string;
  events: number;
  revenue: number;
}
interface Hit {
  ts: number;
  kind: string;
  path: string;
  name: string;
  props: Record<string, string> | null;
  revenue: { amount: number; currency: string } | null;
  scroll: number;
  seconds: number;
}
interface Person {
  user: string;
  traits: Record<string, string>;
  firstSeen: number;
  lastSeen: number;
  visits: number;
  pageviews: number;
  events: number;
  revenue: number;
  sessions: Visit[];
}
interface SessionsData {
  total: number;
  page: number;
  size: number;
  sessions: Visit[];
}
interface PeopleData {
  total: number;
  visitors: number;
  people: { user: string; traits: Record<string, string>; visits: number; pageviews: number; lastSeen: number }[];
}

const place = (v: Visit) => (v.city ? placeLabel('city', v.city).title : v.region ? placeLabel('region', v.region).title : v.country ? placeLabel('country', v.country).title : 'Unknown place');
const who = (v: { user: string; visitor?: string; name?: string }, traits?: Record<string, string>) => traits?.name || traits?.email || v.name || v.user || 'Visitor ' + (v.visitor ?? '').slice(0, 6);

function Icon({ src, alt }: { src: string; alt: string }) {
  return src ? <img className={iconClass(src)} src={src} alt={alt} title={alt} width={16} height={src.endsWith('.svg') ? 16 : 12} loading="lazy" /> : null;
}

export function Sessions({ id, source }: ToolProps) {
  const [tab, setTab] = useState<'visits' | 'people'>('visits');
  const [onlyPeople, setOnlyPeople] = useState(false);
  const [more, setMore] = useState<Visit[]>([]);
  const [page, setPage] = useState(0);
  const [open, setOpenState] = useState<{ visit?: string; person?: string } | null>(null);
  // Focus goes back to what opened the first dialog when the last one closes (one can lead to the other).
  const opener = useRef<HTMLElement | null>(null);
  const setOpen = (next: { visit?: string; person?: string } | null) => {
    if (next && !open) opener.current = document.activeElement as HTMLElement | null;
    setOpenState(next);
    if (!next) window.setTimeout(() => opener.current?.focus(), 0);
  };
  // "Show more" answers that arrive after the list changed are dropped.
  const generation = useRef(0);
  const [moreError, setMoreError] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState('');
  const t = source.tools!;

  useEffect(() => {
    generation.current++;
    setMore([]);
    setMoreError('');
    setPage(0);
  }, [onlyPeople, tab, period]);

  return (
    <ToolFrame<SessionsData | PeopleData>
      id={id}
      source={source}
      tool="sessions"
      intro={
        tab === 'visits'
          ? 'Every visit in the period, newest first. Open one to see what happened, step by step.'
          : 'People your site named with identify() (a signed-in user id), with all their visits.'
      }
      deps={[tab, onlyPeople, query]}
      load={(p) => {
        setPeriod(p);
        return tab === 'visits' ? t.extra<SessionsData>(id, 'sessions', p, undefined, { page: 0, people: onlyPeople || undefined }) : t.extra<PeopleData>(id, 'people', p, undefined, { search: query });
      }}
    >
      {(d, { period: p }) => (
        <>
          <div className="na-panel-head na-tool-bar">
            <div className="na-segmented" role="radiogroup" aria-label="Show">
              <button type="button" role="radio" aria-checked={tab === 'visits'} className={tab === 'visits' ? 'is-on' : ''} onClick={() => setTab('visits')}>
                Visits
              </button>
              <button type="button" role="radio" aria-checked={tab === 'people'} className={tab === 'people' ? 'is-on' : ''} onClick={() => setTab('people')}>
                People
              </button>
            </div>
            {tab === 'visits' ? (
              <label className="na-check-row">
                <input type="checkbox" checked={onlyPeople} onChange={(e) => setOnlyPeople(e.target.checked)} /> Only named people
              </label>
            ) : (
              <form
                className="na-inline-search"
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  setQuery(search);
                }}
              >
                <label className="na-sr" htmlFor="na-people-q">
                  Find a person
                </label>
                <input id="na-people-q" type="search" placeholder="Id, name or e-mail" value={search} onChange={(e) => setSearch(e.target.value)} />
                <button type="submit" className="na-btn">
                  Find
                </button>
              </form>
            )}
          </div>
          {tab === 'visits' && 'sessions' in d && (
            <VisitList
              visits={[...d.sessions, ...more]}
              total={d.total}
              onOpen={(v) => setOpen({ visit: v })}
              onMore={async () => {
                const next = page + 1;
                const asked = generation.current;
                setMoreError('');
                try {
                  const r = await t.extra<SessionsData>(id, 'sessions', p, undefined, { page: next, people: onlyPeople || undefined });
                  if (asked !== generation.current) return;
                  setMore((m) => [...m, ...r.data.sessions]);
                  setPage(next);
                } catch (e) {
                  if (asked === generation.current) setMoreError((e as Error).message);
                }
              }}
            />
          )}
          {tab === 'people' && 'people' in d && (
            <section className="na-card na-panel" aria-label="People">
              <p className="na-muted na-small">
                {full(d.total)} named {d.total === 1 ? 'person' : 'people'} among {full(d.visitors)} visitors in this period.
                {d.total === 0 && ' Call identify when someone signs in to see them here (Site settings › Extra features shows how).'}
              </p>
              {d.people.length > 0 && (
                <div className="na-table-wrap" tabIndex={0}>
                  <table className="na-table">
                    <thead>
                      <tr>
                        <th scope="col">Person</th>
                        <th scope="col" className="na-num">
                          Visits
                        </th>
                        <th scope="col" className="na-num">
                          Pageviews
                        </th>
                        <th scope="col">Last seen</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.people.map((x) => (
                        <tr key={x.user}>
                          <td>
                            <button type="button" className="na-link-btn" onClick={() => setOpen({ person: x.user })}>
                              {who(x, x.traits)}
                            </button>
                            {(x.traits.name || x.traits.email) && <div className="na-muted na-small na-mono">{x.user}</div>}
                          </td>
                          <td className="na-num">{full(x.visits)}</td>
                          <td className="na-num">{full(x.pageviews)}</td>
                          <td className="na-small">{when(x.lastSeen)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
          {moreError && (
            <div className="na-notice is-error" role="alert">
              {moreError}
            </div>
          )}
          {open?.visit && <VisitDialog id={id} source={source} period={p} visit={open.visit} onClose={() => setOpen(null)} onPerson={(u) => setOpen({ person: u })} />}
          {open?.person && <PersonDialog id={id} source={source} period={p} user={open.person} onClose={() => setOpen(null)} onVisit={(v) => setOpen({ visit: v })} />}
        </>
      )}
    </ToolFrame>
  );
}

export function VisitList({ visits, total, onOpen, onMore }: { visits: Visit[]; total?: number; onOpen: (id: string) => void; onMore?: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  if (!visits.length) return <p className="na-muted">No visits in this period.</p>;
  return (
    <section className="na-card na-card-flush" aria-label="Visits">
      <ul className="na-visits">
        {visits.map((v) => (
          <li key={v.id}>
            <button type="button" className="na-visit" onClick={() => onOpen(v.id)} aria-label={`Visit by ${who(v)} on ${when(v.started)}, ${v.views} pages`}>
              <span className="na-visit-who">
                <strong>{who(v)}</strong>
                <span className="na-muted na-small">{when(v.started)}</span>
              </span>
              <span className="na-visit-where na-small">
                <Icon src={flag(v.country, v.region ? placeLabel('region', v.region).region : '')} alt="" /> {place(v)}
              </span>
              <span className="na-visit-path na-small">
                <span className="na-mono">{v.entry}</span>
                {v.exit && v.exit !== v.entry && (
                  <>
                    {' '}
                    → <span className="na-mono">{v.exit}</span>
                  </>
                )}
              </span>
              <span className="na-visit-tech">
                <Icon src={listLogo('source', v.source)} alt={v.source} />
                <span className="na-small">{v.source || v.channel}</span>
                <Icon src={listLogo('device', v.device)} alt={v.device} />
                <Icon src={logo('browser', v.browser)} alt={v.browser} />
                <Icon src={logo('os', v.os)} alt={v.os} />
              </span>
              <span className="na-visit-nums na-small">
                <span>{v.views} {v.views === 1 ? 'page' : 'pages'}</span>
                <span>{duration(v.duration)}</span>
                {v.events > 0 && <span className="na-pill">{v.events} {v.events === 1 ? 'event' : 'events'}</span>}
                {v.revenue > 0 && <span className="na-pill is-good">{full(v.revenue)}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {onMore && total !== undefined && visits.length < total && (
        <div className="na-actions na-visit-more">
          <span className="na-muted na-small">
            {full(visits.length)} of {full(total)}
          </span>
          <button
            type="button"
            className="na-btn"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await onMore().finally(() => setBusy(false));
            }}
          >
            {busy ? 'Loading…' : 'Show more'}
          </button>
        </div>
      )}
    </section>
  );
}

/** A modal that loads its contents when it opens. */
function useDialog<T>(load: () => Promise<T>, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
    setData(null);
    load()
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [load]);
  return { ref, data, error, close: () => ref.current?.close(), onClose };
}

const KIND_LABEL: Record<string, string> = {
  view: 'Viewed',
  leave: 'Left',
  event: 'Event',
  outbound: 'Outbound link',
  download: 'Download',
  form: 'Form sent',
  error: 'Error',
  speed: 'Speed',
  button: 'Clicked',
  copy: 'Copied',
  rage: 'Rage click',
  dead: 'Dead click',
  identify: 'Named as',
  flag: 'Saw variant',
};

function HitLine({ h, start, currency }: { h: Hit; start: number; currency?: string }) {
  const at = Math.max(0, Math.round((h.ts - start) / 1000));
  const mm = `${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}`;
  let what: ReactNode = h.name || h.path;
  if (h.kind === 'view') what = <span className="na-mono">{h.path}</span>;
  if (h.kind === 'leave')
    what = (
      <>
        <span className="na-mono">{h.path}</span>{' '}
        <span className="na-muted">
          after {duration(h.seconds)}, scrolled {h.scroll}%
        </span>
      </>
    );
  if (h.kind === 'speed' && h.props) what = Object.entries(h.props).map(([k, v]) => `${k.toUpperCase()} ${k === 'cls' ? Number(v).toFixed(2) : v + ' ms'}`).join(' · ');
  if (h.kind === 'flag' && h.props) what = `${h.name}: ${h.props.variant ?? ''}`;
  const props = h.kind !== 'speed' && h.kind !== 'flag' && h.kind !== 'error' && h.props ? Object.entries(h.props) : [];
  return (
    <li className={'na-tl-item is-' + h.kind}>
      <span className="na-tl-time na-small na-muted">{mm}</span>
      <span className="na-tl-dot" aria-hidden="true" />
      <div className="na-tl-body">
        <span className="na-tl-kind">{KIND_LABEL[h.kind] ?? h.kind}</span> {what}
        {h.revenue && <span className="na-pill is-good">{money(h.revenue.amount, h.revenue.currency || currency || 'USD')}</span>}
        {h.kind === 'error' && h.props?.src && <div className="na-small na-muted na-mono">{h.props.src}</div>}
        {props.length > 0 && (
          <div className="na-small na-muted">
            {props.map(([k, v]) => (
              <span key={k} className="na-tl-prop">
                {k}: {v}
              </span>
            ))}
          </div>
        )}
      </div>
    </li>
  );
}

function Facts({ v }: { v: Visit }) {
  const rows: [string, ReactNode][] = [
    ['Started', when(v.started)],
    ['Length', duration(v.duration)],
    ['Place', place(v)],
    ['Source', v.source || v.channel || 'Direct'],
    ...(v.referrer ? ([['Referrer', v.referrer]] as [string, string][]) : []),
    ...(v.campaign ? ([['Campaign', v.campaign]] as [string, string][]) : []),
    ['Device', `${v.device} · ${v.browser} · ${v.os}`],
  ];
  return (
    <dl className="na-facts">
      {rows.map(([k, val]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{val}</dd>
        </div>
      ))}
    </dl>
  );
}

export function VisitDialog({ id, source, period, visit, onClose, onPerson }: { id: string; source: DashboardSource; period: string; visit: string; onClose: () => void; onPerson: (u: string) => void }) {
  const [load] = useState(() => () => source.tools!.extra<{ session: Visit; hits: Hit[]; person: Person | null; replays?: string[] }>(id, 'session', period, undefined, { id: visit }).then((r) => r.data));
  const d = useDialog(load, onClose);
  const [watch, setWatch] = useState('');
  return (
    <dialog ref={d.ref} className="na-dialog na-dialog-wide" aria-labelledby="na-visit-h" onClose={onClose}>
      <div className="na-dialog-head">
        <h2 id="na-visit-h">Visit{d.data ? ' by ' + who(d.data.session, d.data.person?.traits) : ''}</h2>
        <button type="button" className="na-btn na-btn-icon" aria-label="Close" onClick={d.close}>
          ×
        </button>
      </div>
      {d.error && <div className="na-notice is-error">{d.error}</div>}
      {!d.data && !d.error && <p className="na-muted">Loading…</p>}
      {d.data && (
        <>
          <Facts v={d.data.session} />
          {!!d.data.replays?.length && (
            <p className="na-actions na-actions-start">
              {d.data.replays.map((r, i) => (
                <button key={r} type="button" className="na-btn na-visit-watch" onClick={() => setWatch(r)}>
                  ▶ Watch the recording{d.data!.replays!.length > 1 ? ` (tab ${i + 1})` : ''}
                </button>
              ))}
            </p>
          )}
          {watch && <ReplayDialog id={id} source={source} period={period} replayId={watch} onClose={() => setWatch('')} />}
          {d.data.person && (
            <p className="na-small">
              Named as <strong>{d.data.person.user}</strong> ({full(d.data.person.visits)} visits in all).{' '}
              <button type="button" className="na-link-btn" onClick={() => onPerson(d.data!.person!.user)}>
                See this person
              </button>
            </p>
          )}
          <h3 className="na-h3">What happened</h3>
          <ol className="na-timeline">
            {d.data.hits.map((h, i) => (
              <HitLine key={i} h={h} start={d.data!.session.started} />
            ))}
          </ol>
        </>
      )}
    </dialog>
  );
}

function PersonDialog({ id, source, period, user, onClose, onVisit }: { id: string; source: DashboardSource; period: string; user: string; onClose: () => void; onVisit: (v: string) => void }) {
  const [load] = useState(() => () => source.tools!.extra<Person>(id, 'person', period, undefined, { user }).then((r) => r.data));
  const d = useDialog(load, onClose);
  return (
    <dialog ref={d.ref} className="na-dialog na-dialog-wide" aria-labelledby="na-person-h" onClose={onClose}>
      <div className="na-dialog-head">
        <h2 id="na-person-h">{d.data ? who(d.data, d.data.traits) : 'Person'}</h2>
        <button type="button" className="na-btn na-btn-icon" aria-label="Close" onClick={d.close}>
          ×
        </button>
      </div>
      {d.error && <div className="na-notice is-error">{d.error}</div>}
      {!d.data && !d.error && <p className="na-muted">Loading…</p>}
      {d.data && (
        <>
          <dl className="na-facts">
            <div>
              <dt>Id</dt>
              <dd className="na-mono">{d.data.user}</dd>
            </div>
            {Object.entries(d.data.traits).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
            <div>
              <dt>First seen</dt>
              <dd>{when(d.data.firstSeen)}</dd>
            </div>
            <div>
              <dt>Last seen</dt>
              <dd>{when(d.data.lastSeen)}</dd>
            </div>
            <div>
              <dt>Visits</dt>
              <dd>{full(d.data.visits)}</dd>
            </div>
            <div>
              <dt>Pageviews</dt>
              <dd>{full(d.data.pageviews)}</dd>
            </div>
            <div>
              <dt>Events</dt>
              <dd>{full(d.data.events)}</dd>
            </div>
          </dl>
          <h3 className="na-h3">Visits</h3>
          <VisitList visits={d.data.sessions} onOpen={onVisit} />
        </>
      )}
    </dialog>
  );
}

// ---- Retention -------------------------------------------------------------------------

interface RetentionData {
  unit: 'day' | 'week' | 'month';
  people: number;
  identified: number;
  cohorts: { start: string; size: number; back: number[] }[];
}

export function Retention({ id, source }: ToolProps) {
  const [unit, setUnit] = useState<'day' | 'week' | 'month'>('week');
  const UNITS: [typeof unit, string][] = [
    ['day', 'Daily'],
    ['week', 'Weekly'],
    ['month', 'Monthly'],
  ];
  const label = { day: 'Day', week: 'Week', month: 'Month' }[unit];
  return (
    <ToolFrame<RetentionData>
      id={id}
      source={source}
      tool="retention"
      defaultPeriod="91d"
      deps={[unit]}
      intro="Visitors grouped by when they first came in the period, and the share that came back in each later one."
      load={(p) => source.tools!.extra<RetentionData>(id, 'retention', p, undefined, { unit })}
    >
      {(d, { site }) => {
        const max = Math.max(1, d.cohorts.length ? d.cohorts[0].back.length : 1);
        return (
          <>
            {!site.returning && (
              <div className="na-notice is-warn" role="status">
                Without returning visitors, a visitor gets a new anonymous id every day, so only people your site names with identify() can be followed from one {unit} to the next
                {d.people ? ` (${full(d.identified)} of ${full(d.people)} here)` : ''}.
                {source.tools?.settings ? (
                  <>
                    {' '}
                    Turn on <a href={source.tools.settings(id)}>Recognise returning visitors</a> to count everyone.
                  </>
                ) : (
                  ' Your agency can turn on recognising returning visitors.'
                )}
              </div>
            )}
            <section className="na-card na-panel" aria-labelledby="na-ret-h">
              <div className="na-panel-head">
                <h2 id="na-ret-h">Cohorts</h2>
                <div className="na-segmented" role="radiogroup" aria-label="Group by">
                  {UNITS.map(([k, l]) => (
                    <button key={k} type="button" role="radio" aria-checked={unit === k} className={unit === k ? 'is-on' : ''} onClick={() => setUnit(k)}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              {d.people === 0 ? (
                <p className="na-muted">No visits in this period.</p>
              ) : (
                <div className="na-table-wrap" tabIndex={0} role="region" aria-label="Cohorts, scrolls sideways">
                  <table className="na-table na-cohorts">
                    <thead>
                      <tr>
                        <th scope="col">First seen</th>
                        <th scope="col" className="na-num">
                          People
                        </th>
                        {Array.from({ length: Math.min(max, 26) }, (_, i) => (
                          <th key={i} scope="col" className="na-num">
                            {label} {i}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {d.cohorts.map((c) => (
                        <tr key={c.start}>
                          <th scope="row" className="na-small">
                            {new Date(c.start + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC', ...(unit === 'month' ? { year: 'numeric', day: undefined } : {}) })}
                          </th>
                          <td className="na-num">{full(c.size)}</td>
                          {Array.from({ length: Math.min(max, 26) }, (_, i) => {
                            if (i >= c.back.length) return <td key={i} />;
                            const pct = c.size ? Math.round((c.back[i] / c.size) * 100) : 0;
                            return (
                              <td key={i} className="na-num na-cohort-cell" style={{ ['--na-heat' as string]: String(c.size ? pct / 100 : 0) }} title={`${full(c.back[i])} of ${full(c.size)}`}>
                                {c.size ? pct + '%' : '–'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        );
      }}
    </ToolFrame>
  );
}
