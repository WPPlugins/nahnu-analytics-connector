import { useEffect, useRef, useState } from 'react';
import { api, forgetCached, isBusy } from '../api';
import { boot } from '../boot';
import { href } from '../router';
import type { Site } from '../types';
import { convertExport, TOOL_NAMES } from './importers';

interface Info {
  imported: { from: string; to: string; days: number };
  firstOwnDay: string;
  export: { first: string; last: string };
  places: boolean;
  zip: boolean;
}

interface Step {
  done: boolean;
  progress: number;
  file: string;
  files: string[];
  rows: number;
  places: boolean;
  skipped: string[];
  /** Rows imported before for the same days, replaced by this import. */
  replaced?: number;
  /** When this site's own stats begin (imported days from then on are not used). */
  firstOwnDay?: string;
}

const PART = 1024 * 1024; // Under every host's upload limit.

async function sendPart(siteId: string, upload: string, file: File, offset: number): Promise<string> {
  const form = new FormData();
  form.append('part', file.slice(offset, offset + PART), file.name);
  form.append('name', file.name);
  form.append('offset', String(offset));
  form.append('upload', upload);
  const res = await fetch(`${boot.restUrl}sites/${siteId}/transfer/upload`, { method: 'POST', credentials: 'same-origin', headers: { 'X-WP-Nonce': boot.nonce }, body: form });
  const data = (await res.json().catch(() => ({}))) as { upload?: string; message?: string };
  if (!res.ok || !data.upload) throw new Error(data.message ?? `Upload failed (${res.status}).`);
  return data.upload;
}

/** Move a site's history in and out as imported_*.csv files (a .zip of them, or the files). */
export function MoveData({ site }: { site: Site }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [replace, setReplace] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'convert' | 'upload' | 'import' | 'done'>('idle');
  const [converted, setConverted] = useState('');
  const [progress, setProgress] = useState(0);
  const [current, setCurrent] = useState('');
  const [result, setResult] = useState<Step | null>(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const stop = useRef(false);

  const load = () => api<Info>(`sites/${site.id}/transfer`).then(setInfo).catch((e: Error) => setError(e.message));
  useEffect(() => {
    void load();
    return () => {
      stop.current = true;
    };
  }, [site.id]);

  const start = async () => {
    setError('');
    setResult(null);
    stop.current = false;
    let upload = '';
    setConverted('');
    try {
      // Raw exports from Umami or Simple Analytics are turned into imported_*.csv files first.
      let send: File[] = [];
      const notes: string[] = [];
      for (const f of files) {
        if (/\.zip$/i.test(f.name) || /^imported_/i.test(f.name)) {
          send.push(f);
          continue;
        }
        setPhase('convert');
        setCurrent(f.name);
        setProgress(0);
        const out = await convertExport(f, site.timezone || 'UTC', (share) => setProgress(Math.round(share * 100)), () => stop.current);
        notes.push(`${f.name}: ${TOOL_NAMES[out.tool]} export, ${out.visits.toLocaleString()} visits over ${out.days} days`);
        send = [...send, ...out.files];
      }
      if (notes.length) setConverted(notes.join('; '));
      setPhase('upload');
      const total = send.reduce((t, f) => t + f.size, 0) || 1;
      let sent = 0;
      for (const f of send) {
        for (let offset = 0; offset < f.size || (offset === 0 && f.size === 0); offset += PART) {
          if (stop.current) return;
          setCurrent(f.name);
          upload = await sendPart(site.id, upload, f, offset);
          sent += Math.min(PART, f.size - offset);
          setProgress(Math.round((100 * sent) / total));
          if (f.size === 0) break;
        }
      }
      setPhase('import');
      setProgress(0);
      let step: Step;
      do {
        if (stop.current) return;
        // A busy site turned the step away before doing it (the step is not saved), so it is sent again.
        for (let tries = 0; ; tries++) {
          try {
            step = await api<Step>(`sites/${site.id}/transfer/run`, { method: 'POST', body: { upload, replace } });
            break;
          } catch (e) {
            if (!isBusy(e) || tries >= 4 || stop.current) throw e;
            await new Promise((r) => setTimeout(r, 3000));
          }
        }
        setProgress(step.progress);
        setCurrent(step.file);
      } while (!step.done);
      setResult(step);
      setPhase('done');
      setFiles([]);
      if (input.current) input.current.value = '';
      forgetCached();
      void load();
    } catch (e) {
      setError((e as Error).message);
      setPhase('idle');
      if (upload) void api(`sites/${site.id}/transfer/upload`, { method: 'DELETE', body: { upload } }).catch(() => null);
    }
  };

  const clear = async () => {
    if (!window.confirm('Remove all imported history from this website? Its own data stays.')) return;
    setError('');
    try {
      setInfo(await api<Info>(`sites/${site.id}/transfer/imported`, { method: 'DELETE' }));
      forgetCached();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const download = async () => {
    setExporting(true);
    setError('');
    try {
      const res = await fetch(`${boot.restUrl}sites/${site.id}/transfer/export`, { credentials: 'same-origin', headers: { 'X-WP-Nonce': boot.nonce } });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(data.message ?? `Export failed (${res.status}).`);
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'export.zip';
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const busy = phase === 'convert' || phase === 'upload' || phase === 'import';
  const imp = info?.imported;

  return (
    <section className="na-card na-panel" aria-labelledby="na-move-title">
      <h2 id="na-move-title">Move data in or out</h2>
      <p className="na-muted">
        Uses the standard <code>imported_*.csv</code> format of open-source web analytics: a .zip with one CSV per report (visitors, sources, pages, entry and exit pages, events, locations,
        devices, browsers, operating systems). Bring history in from another tool's export in this format (its .zip as it is), Umami (the CSV from Settings › Data › Export) or Simple
        Analytics (the raw data CSV export), or take it back out the same way.
      </p>
      <p className="na-muted" id="na-move-plugins">
        Stats from a WordPress stats plugin on the website itself (WP Statistics and Koko Analytics: their free versions for now; Burst Statistics and Independent Analytics, free and Pro, with
        Pro's sales; AnalyticsWP; Jetpack Stats) come in from there: in the website’s WordPress, open the connector’s settings and use <strong>Stats from before</strong> (connector 0.59.1 or newer).
      </p>

      {error && (
        <div className="na-notice is-error" role="alert">
          {error}
        </div>
      )}

      <div className="na-move-grid">
        <div className="na-move-box">
          <h3>Export</h3>
          <p className="na-muted na-small">
            {info?.export.first ? `All data from ${info.export.first} to ${info.export.last}, as daily totals, in one .zip.` : info ? 'No data to export yet.' : 'Checking…'}
          </p>
          <button className="na-btn na-btn-primary" type="button" disabled={exporting || !info?.export.first || info?.zip === false} onClick={download}>
            {exporting ? 'Preparing the .zip…' : 'Download export (.zip)'}
          </button>
          {info?.zip === false && <p className="na-small na-muted">This server's PHP has no zip support, so exports cannot be made here.</p>}
        </div>

        <div className="na-move-box">
          <h3>Import</h3>
          <label className="na-drop">
            <input
              ref={input}
              type="file"
              accept=".zip,.csv"
              multiple
              disabled={busy}
              onChange={(e) => {
                setFiles([...(e.target.files ?? [])]);
                setPhase('idle');
                setResult(null);
              }}
            />
            <span>{files.length ? files.map((f) => f.name).join(', ') : 'Choose an export .zip (imported_*.csv files) or its CSV files, or an Umami or Simple Analytics CSV'}</span>
          </label>
          <label className="na-check">
            <input type="checkbox" checked={replace} disabled={busy} onChange={(e) => setReplace(e.target.checked)} /> Also remove all history imported before, not only the days this export
            covers
          </label>
          <p className="na-small na-muted" id="na-import-rules">
            Nothing is counted twice. The days an export covers replace what was imported for them before, so importing the same export again changes nothing.{' '}
            {info?.firstOwnDay
              ? `Imported days count only before ${info.firstOwnDay}, when this site's own stats begin; from then on its own stats are used.`
              : 'Once this site has stats of its own, imported days count only before the day they begin.'}
          </p>
          <div className="na-actions">
            <button className="na-btn na-btn-primary" type="button" disabled={busy || !files.length} onClick={start}>
              {phase === 'convert' ? 'Reading…' : phase === 'upload' ? 'Uploading…' : phase === 'import' ? 'Importing…' : 'Import'}
            </button>
            {busy && (
              <button className="na-btn" type="button" onClick={() => (stop.current = true)}>
                Stop
              </button>
            )}
          </div>
          {busy && (
            <div className="na-move-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={phase === 'convert' ? 'Reading' : phase === 'upload' ? 'Upload' : 'Import'}>
              <div className="na-progress">
                <div style={{ width: progress + '%' }} />
              </div>
              <small>
                {phase === 'convert' ? 'Reading' : phase === 'upload' ? 'Uploading' : 'Importing'} {current} · {progress}%
              </small>
            </div>
          )}
          {!info?.places && (
            <p className="na-small na-muted">
              Regions and cities in imported files are codes; turning on <a href={href('/settings/data') + '#city-lookup'}>city lookups</a> lets them be named. Without it, countries still
              import.
            </p>
          )}
        </div>
      </div>

      {result && (
        <div className="na-notice is-ok" role="status">
          Imported {result.rows.toLocaleString()} rows from {result.files.length} {result.files.length === 1 ? 'file' : 'files'}.
          {converted && ` (${converted}.)`}
          {(result.replaced ?? 0) > 0 && ` They replaced ${result.replaced!.toLocaleString()} rows imported before for the same days.`}
          {result.firstOwnDay && imp && imp.to >= result.firstOwnDay && ` Days from ${result.firstOwnDay} on already have this site's own stats, so those imported days are kept but not counted.`}
          {!result.places && ' Regions and cities were left out: turn on city lookups and import again to include them.'}
          {result.skipped.length > 0 && ` Skipped: ${result.skipped.join(', ')}.`}
        </div>
      )}

      {imp && imp.days > 0 && (
        <div className="na-move-imported">
          <div>
            <strong>Imported history:</strong> {imp.from} to {imp.to} ({imp.days} days).{' '}
            <span className="na-muted">{info?.firstOwnDay ? `Counted for the days before ${info.firstOwnDay}, when this site's own stats begin.` : 'Counted until this site has stats of its own.'}</span>
          </div>
          <button className="na-btn na-btn-sm na-btn-danger" type="button" onClick={clear} disabled={busy}>
            Remove imported history
          </button>
        </div>
      )}
      <ExportSchedule site={site} />
    </section>
  );
}

interface Schedule {
  every: 'off' | 'daily' | 'weekly' | 'monthly';
  to: string[];
  last: string;
  error: string;
  next: string;
  zip: boolean;
}

/** Scheduled exports: the same .zip, with only the days of the period, emailed on a schedule. */
function ExportSchedule({ site }: { site: Site }) {
  const [v, setV] = useState<Schedule | null>(null);
  const [every, setEvery] = useState<Schedule['every']>('off');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const show = (s: Schedule) => {
    setV(s);
    setEvery(s.every);
    setTo(s.to.join(', '));
  };
  useEffect(() => {
    api<Schedule>(`sites/${site.id}/export-schedule`)
      .then(show)
      .catch(() => setV(null));
  }, [site.id]);

  const save = async () => {
    setBusy('save');
    setNote(null);
    try {
      show(await api<Schedule>(`sites/${site.id}/export-schedule`, { method: 'PUT', body: { every, to } }));
      setNote({ ok: true, text: every === 'off' ? 'Scheduled export turned off.' : 'Saved.' });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setBusy('');
    }
  };
  const test = async () => {
    setBusy('send');
    setNote(null);
    try {
      const r = await api<{ message: string }>(`sites/${site.id}/export-schedule/send`, { method: 'POST' });
      setNote({ ok: true, text: r.message });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setBusy('');
    }
  };

  if (!v) return null;
  const changed = every !== v.every || to.split(/[\s,;]+/).filter(Boolean).join(',') !== v.to.join(',');
  const when = { off: '', daily: 'every morning, with the day before', weekly: 'every Monday, with the week before', monthly: 'on the 1st, with the month before' }[every];
  return (
    <div className="na-move-schedule">
      <h3>Send the export automatically</h3>
      <p className="na-muted na-small">The same CSV files as the export above, with only the days of the period, emailed as a .zip: for a spreadsheet, a data warehouse or an archive.</p>
      <div className="na-grid">
        <div className="na-field">
          <label htmlFor="na-exp-every">How often</label>
          <select id="na-exp-every" value={every} onChange={(e) => setEvery(e.target.value as Schedule['every'])} disabled={!v.zip}>
            <option value="off">Off</option>
            <option value="daily">Every day</option>
            <option value="weekly">Every week</option>
            <option value="monthly">Every month</option>
          </select>
        </div>
        <div className="na-field">
          <label htmlFor="na-exp-to">Send to</label>
          <input id="na-exp-to" type="text" inputMode="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com, another@example.com" disabled={!v.zip} />
        </div>
      </div>
      {every !== 'off' && <p className="na-small na-muted">Sent {when}, on the website’s own calendar (up to 10 addresses).</p>}
      {!v.zip && <p className="na-small na-muted">This server's PHP has no zip support, so exports cannot be made here.</p>}
      {v.every !== 'off' && !changed && (
        <p className="na-small na-muted">
          {v.next && `Next: ${v.next}. `}
          {v.last && `Last sent ${new Date(v.last).toLocaleString()}${v.error ? '' : '.'}`}
          {v.error && <span className="na-bad-text"> · could not send: {v.error}</span>}
        </p>
      )}
      {note && (
        <div className={'na-notice ' + (note.ok ? 'is-ok' : 'is-error')} role={note.ok ? 'status' : 'alert'}>
          {note.text}
        </div>
      )}
      <div className="na-actions">
        <button className="na-btn na-btn-primary" type="button" onClick={save} disabled={!!busy || !changed}>
          {busy === 'save' ? 'Saving…' : 'Save'}
        </button>
        {v.to.length > 0 && !changed && (
          <button className="na-btn" type="button" onClick={test} disabled={!!busy || !v.zip} title="Sends the last complete period now, to the addresses saved">
            {busy === 'send' ? 'Sending…' : 'Send one now'}
          </button>
        )}
      </div>
    </div>
  );
}
