// Session recordings (Extra feature p): visits played back as they happened, with every page,
// click, rage click and error marked on the timeline. Form fields are always masked.

import { useEffect, useRef, useState } from 'react';
import { duration, full } from '../../ui/format';
import type { DashboardSource } from '../dashboard/source';
import { ToolFrame, when, type ToolProps } from './Frame';

export interface ReplaySettings {
  share: number;
  maskText: boolean;
  keepDays: number;
}
export interface ReplayItem {
  id: string;
  session: string;
  started: number;
  seconds: number;
  pages: number;
  entry: string;
  paths: string[];
  width: number;
  clicks: number;
  rage: number;
  errors: number;
  bytes: number;
  device: string;
  browser: string;
  os: string;
  country: string;
  source: string;
  user: string;
}
interface ListData {
  total: number;
  items: ReplayItem[];
}
interface Ev {
  type: number;
  timestamp: number;
  data?: { source?: number; type?: number; href?: string; width?: number; height?: number; tag?: string };
}

let regionNames: Intl.DisplayNames | null = null;
const countryName = (code: string) => {
  try {
    regionNames ??= new Intl.DisplayNames(undefined, { type: 'region' });
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
};

export function Recordings({ id, source }: ToolProps) {
  const [device, setDevice] = useState('');
  const [page, setPage] = useState('');
  const [typed, setTyped] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [rage, setRage] = useState(false);
  const [errors, setErrors] = useState(false);
  const [open, setOpen] = useState<ReplayItem | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setPage(typed.trim()), 400);
    return () => clearTimeout(t);
  }, [typed]);
  const params = { device, page, seconds, rage: rage ? 1 : 0, errors: errors ? 1 : 0 };
  return (
    <ToolFrame<ListData>
      id={id}
      source={source}
      tool="recordings"
      needs="p"
      intro="Visits played back as they happened: every page, scroll, click and rage click. Form fields are always hidden; nothing typed into them is recorded."
      load={(period) => source.tools!.extra<ListData>(id, 'replays', period, undefined, params)}
      deps={[device, page, seconds, rage, errors]}
    >
      {(d, { period }) => (
        <>
          <section className="na-card na-panel" aria-labelledby="na-rec-h">
            <h2 id="na-rec-h">Recordings</h2>
            <div className="na-heat-filters na-rec-filters">
              <label className="na-field na-heat-filter">
                <span>Device</span>
                <select id="na-rec-device" value={device} onChange={(e) => setDevice(e.target.value)}>
                  <option value="">Any device</option>
                  <option>Desktop</option>
                  <option>Tablet</option>
                  <option>Mobile</option>
                </select>
              </label>
              <label className="na-field na-heat-filter">
                <span>Visited a page</span>
                <input id="na-rec-page" type="search" placeholder="/pricing" value={typed} onChange={(e) => setTyped(e.target.value)} />
              </label>
              <label className="na-field na-heat-filter">
                <span>At least</span>
                <select id="na-rec-seconds" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
                  <option value={0}>Any length</option>
                  <option value={10}>10 seconds</option>
                  <option value={30}>30 seconds</option>
                  <option value={60}>1 minute</option>
                  <option value={180}>3 minutes</option>
                </select>
              </label>
              <label className="na-check-row">
                <input id="na-rec-rage" type="checkbox" checked={rage} onChange={(e) => setRage(e.target.checked)} />
                <span>With rage clicks</span>
              </label>
              <label className="na-check-row">
                <input id="na-rec-errors" type="checkbox" checked={errors} onChange={(e) => setErrors(e.target.checked)} />
                <span>With errors</span>
              </label>
            </div>
            <p className="na-small na-muted">
              {full(d.items.length)} shown of {full(d.total)} recorded in this period.
            </p>
            {d.items.length === 0 ? (
              <p className="na-muted">No recordings match. Recordings start with the next visits once the feature is on.</p>
            ) : (
              <div className="na-table-wrap" tabIndex={0}>
                <table className="na-table na-rec-table">
                  <thead>
                    <tr>
                      <th scope="col">Visit</th>
                      <th scope="col">Pages</th>
                      <th scope="col" className="na-num">
                        Length
                      </th>
                      <th scope="col" className="na-num">
                        Clicks
                      </th>
                      <th scope="col">
                        <span className="na-sr-only">Play</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.items.map((r) => (
                      <tr key={r.id} data-replay={r.id}>
                        <td>
                          <div>{when(r.started)}</div>
                          <div className="na-small na-muted">
                            {[r.device, r.browser, r.os, r.country ? countryName(r.country) : '', r.source].filter(Boolean).join(' · ')}
                            {r.user ? ' · ' + r.user : ''}
                          </div>
                        </td>
                        <td>
                          <span className="na-mono na-small">{r.entry || r.paths[0] || '/'}</span>
                          {r.pages > 1 && <span className="na-muted na-small"> and {r.pages - 1} more</span>}
                        </td>
                        <td className="na-num">{duration(r.seconds)}</td>
                        <td className="na-num">
                          {full(r.clicks)}
                          {r.rage > 0 && <span className="na-pill is-bad na-rec-badge">{r.rage} rage</span>}
                          {r.errors > 0 && <span className="na-pill is-bad na-rec-badge">{r.errors} error{r.errors > 1 ? 's' : ''}</span>}
                        </td>
                        <td>
                          <button type="button" className="na-btn na-rec-play" onClick={() => setOpen(r)} aria-label={`Play the visit of ${when(r.started)}`}>
                            ▶ Play
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {open && <ReplayDialog id={id} source={source} period={period} item={open} onClose={() => setOpen(null)} />}
          {source.replay?.save && <ReplayEditor id={id} source={source} />}
        </>
      )}
    </ToolFrame>
  );
}

/** A recording in a dialog: from the Recordings page, or a visit on the Sessions page. */
export function ReplayDialog({ id, source, period, item, replayId, onClose }: ToolProps & { period: string; item?: ReplayItem; replayId?: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} className="na-dialog na-dialog-wide na-rec-dialog" aria-labelledby="na-recd-h" onClose={onClose}>
      <div className="na-dialog-head">
        <h2 id="na-recd-h">{item ? 'Visit of ' + when(item.started) : 'Recording'}</h2>
        <button type="button" className="na-btn na-btn-icon" aria-label="Close" onClick={() => ref.current?.close()}>
          ×
        </button>
      </div>
      <Player id={id} source={source} period={period} replay={item?.id ?? replayId ?? ''} />
    </dialog>
  );
}

const SPEEDS = [1, 2, 4, 8];
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

type Marker = { at: number; kind: 'click' | 'rage' | 'error' | 'page'; label: string };

function Player({ id, source, period, replay }: ToolProps & { period: string; replay: string }) {
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<import('@rrweb/replay').Replayer | null>(null);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState<{ total: number; start: number; markers: Marker[]; pages: { at: number; href: string }[]; size: { w: number; h: number } } | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [skip, setSkip] = useState(true);

  useEffect(() => {
    let alive = true;
    let raf = 0;
    (async () => {
      try {
        const [{ Replayer }, r] = await Promise.all([import('@rrweb/replay'), source.tools!.extra<{ events: Ev[] } | null>(id, 'replay', period, undefined, { id: replay })]);
        await import('@rrweb/replay/dist/style.css');
        const events = r.data?.events ?? [];
        if (!alive) return;
        if (events.length < 2) throw new Error('This recording is still too short to play. Try again in a few seconds.');
        const start = events[0].timestamp;
        // Marks on the timeline: pages, clicks, rage clicks (three fast clicks) and errors.
        const markers: Marker[] = [];
        const pages: { at: number; href: string }[] = [];
        let recent: number[] = [];
        for (const e of events) {
          if (e.type === 4 && e.data?.href) {
            pages.push({ at: e.timestamp - start, href: e.data.href });
            markers.push({ at: e.timestamp - start, kind: 'page', label: e.data.href });
          } else if (e.type === 3 && e.data?.source === 2 && e.data.type === 2) {
            recent = recent.filter((t) => e.timestamp - t < 800);
            recent.push(e.timestamp);
            markers.push({ at: e.timestamp - start, kind: recent.length >= 3 ? 'rage' : 'click', label: recent.length >= 3 ? 'Rage click' : 'Click' });
          } else if (e.type === 5 && e.data?.tag === 'error') markers.push({ at: e.timestamp - start, kind: 'error', label: 'JavaScript error' });
        }
        const p = new Replayer(events as never, { root: stage.current!, skipInactive: true, showWarning: false, showDebug: false, mouseTail: { strokeStyle: 'rgba(15,118,110,.7)', lineWidth: 2, duration: 500, lineCap: 'round' }, insertStyleRules: [] });
        player.current = p;
        p.iframe.title = 'The visit, played back';
        const fit = (w: number, h: number) => {
          const avail = box.current?.clientWidth ?? w;
          const scale = Math.min(1, avail / w);
          const wrap = stage.current?.querySelector('.replayer-wrapper') as HTMLElement | null;
          if (wrap) wrap.style.transform = `scale(${scale})`;
          if (stage.current) stage.current.style.height = `${h * scale}px`;
          setMeta((m) => (m ? { ...m, size: { w, h } } : m));
        };
        const first = events.find((e) => e.type === 4 && e.data?.width);
        const size = { w: first?.data?.width ?? 1280, h: first?.data?.height ?? 800 };
        p.on('resize', (d: unknown) => {
          const v = d as { width: number; height: number };
          fit(v.width, v.height);
        });
        p.on('finish', () => setPlaying(false));
        setMeta({ total: p.getMetaData().totalTime, start, markers, pages, size });
        fit(size.w, size.h);
        p.pause(0);
        const tick = () => {
          if (player.current) setTime(player.current.getCurrentTime());
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    })();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      player.current?.destroy();
      player.current = null;
    };
  }, [id, replay]);

  const play = () => {
    const p = player.current;
    if (!p || !meta) return;
    if (playing) {
      p.pause();
      setPlaying(false);
    } else {
      p.play(time >= meta.total ? 0 : time);
      setPlaying(true);
    }
  };
  const seek = (ms: number) => {
    const p = player.current;
    if (!p) return;
    if (playing) p.play(ms);
    else p.pause(ms);
    setTime(ms);
  };
  const page = meta ? [...meta.pages].reverse().find((x) => x.at <= time + 50) : null;

  if (error) return <div className="na-notice is-error">{error}</div>;
  return (
    <div className="na-rec-player">
      <div className="na-rec-url na-small na-mono" aria-live="polite">
        {page ? page.href : meta ? '' : 'Loading the recording…'}
      </div>
      <div className="na-rec-box" ref={box}>
        <div className="na-rec-stage" ref={stage} />
      </div>
      {meta && (
        <>
          <div className="na-rec-bar">
            <div className="na-rec-marks" aria-hidden="true">
              {meta.markers.map((m, i) => (
                <span key={i} className={'na-rec-mark is-' + m.kind} style={{ left: `${(m.at / (meta.total || 1)) * 100}%` }} title={m.label + ' · ' + clock(m.at)} />
              ))}
            </div>
            <input
              id="na-rec-seek"
              type="range"
              min={0}
              max={meta.total}
              step={100}
              value={Math.min(time, meta.total)}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Position in the recording"
              aria-valuetext={`${clock(time)} of ${clock(meta.total)}`}
            />
          </div>
          <div className="na-rec-controls">
            <button type="button" className="na-btn na-btn-primary" id="na-rec-toggle" onClick={play}>
              {playing ? '❚❚ Pause' : '▶ Play'}
            </button>
            <span className="na-rec-time na-small">
              {clock(time)} / {clock(meta.total)}
            </span>
            <label className="na-small">
              <span className="na-sr-only">Speed</span>
              <select
                id="na-rec-speed"
                value={speed}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSpeed(v);
                  player.current?.setConfig({ speed: v });
                }}
              >
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s}× speed
                  </option>
                ))}
              </select>
            </label>
            <label className="na-check-row na-small">
              <input
                type="checkbox"
                checked={skip}
                onChange={(e) => {
                  setSkip(e.target.checked);
                  player.current?.setConfig({ skipInactive: e.target.checked });
                }}
              />
              <span>Skip quiet moments</span>
            </label>
            <span className="na-rec-legend na-small na-muted">
              <span className="na-rec-mark is-page" /> Page <span className="na-rec-mark is-click" /> Click <span className="na-rec-mark is-rage" /> Rage click <span className="na-rec-mark is-error" /> Error
            </span>
          </div>
          {meta.pages.length > 1 && (
            <ol className="na-rec-pages">
              {meta.pages.map((pg, i) => (
                <li key={i}>
                  <button type="button" className="na-link-btn" onClick={() => seek(pg.at)}>
                    <span className="na-muted">{clock(pg.at)}</span> <span className="na-mono">{new URL(pg.href, 'https://x.invalid').pathname}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}

function ReplayEditor({ id, source }: { id: string; source: DashboardSource }) {
  const [v, setV] = useState<ReplaySettings | null>(null);
  const [saved, setSaved] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    source.replay!.get(id)
      .then((x) => {
        setV(x);
        setSaved(JSON.stringify(x));
      })
      .catch((e: Error) => setMsg({ ok: false, text: e.message }));
  }, [id]);
  if (!v) return null;
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const next = await source.replay!.save!(id, v);
      setV(next);
      setSaved(JSON.stringify(next));
      setMsg({ ok: true, text: 'Saved. New visits are recorded this way within a few minutes.' });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="na-card na-panel" aria-labelledby="na-recs-h" id="na-rec-settings">
      <h2 id="na-recs-h">Recording settings</h2>
      <div className="na-form-grid na-ask-grid">
        <label>
          <span>Share of visits recorded (%)</span>
          <input id="na-rec-share" type="number" min={0} max={100} value={v.share} onChange={(e) => setV({ ...v, share: Number(e.target.value) })} />
        </label>
        <label>
          <span>Keep recordings for</span>
          <select id="na-rec-keep" value={v.keepDays} onChange={(e) => setV({ ...v, keepDays: Number(e.target.value) })}>
            {[7, 14, 30, 60, 90].map((n) => (
              <option key={n} value={n}>
                {n} days
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="na-check-row">
        <input id="na-rec-mask" type="checkbox" checked={v.maskText} onChange={(e) => setV({ ...v, maskText: e.target.checked })} />
        <span>
          Hide all text on the page too <span className="na-muted na-small na-block">Form fields are always hidden. To hide one part of a page, give it the attribute data-k-mask (hidden) or data-k-block (left out).</span>
        </span>
      </label>
      {msg && (
        <div className={'na-notice ' + (msg.ok ? 'is-ok' : 'is-error')} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </div>
      )}
      <div className="na-actions na-actions-start">
        <button type="button" className="na-btn na-btn-primary" id="na-rec-save" onClick={() => void save()} disabled={busy || JSON.stringify(v) === saved}>
          {busy ? 'Saving…' : 'Save recording settings'}
        </button>
      </div>
    </section>
  );
}
