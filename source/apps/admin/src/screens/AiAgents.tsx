import { useEffect, useState, type FormEvent } from 'react';
import { blockedCode, firewallFix } from './firewalls';
import { api } from '../api';
import { href } from '../router';
import type { Site } from '../types';
import { Diff } from '../ui/LineDiff';
import { pendingChanged } from '../ui/Bell';

type Provider = 'none' | 'workers-ai' | 'anthropic' | 'openai' | 'gemini';
type Mode = 'auto' | 'approve' | 'manual';

interface Settings {
  on: boolean;
  mode: 'auto' | 'approve';
  /** The default AI: it writes the files and the summaries. */
  provider: Provider;
  model: string;
  /** Each AI's own model ('' or missing: its default). */
  models: Partial<Record<Provider, string>>;
  every: number;
  instructions: string;
  summaryOn: boolean;
  /** Which websites get the AI summary: every one, only the ones picked, or none. */
  summaryFor: SummaryFor;
  /** Written by itself every this many days (0: only when asked). */
  summaryEvery: SummaryEvery;
  dailyCap: number;
  clientsApprove: boolean;
  clientsRefresh: boolean;
}

interface SettingsData {
  settings: Settings;
  /** Which providers the Worker can use right now (a key saved, Workers AI connected). */
  keys: Record<string, boolean>;
  models: Record<Provider, string>;
  hints: Record<string, string>;
  /** false: the account refused Workers AI at the last update; null: not deployed with it yet. */
  aiBinding: boolean | null;
  /** AI calls by day, newest first (30 days). */
  usage?: { day: string; calls: number; tokens: number; llms: number; summary: number; seo?: number; log?: [string, string, string, string][] }[];
}

interface Built {
  v: string;
  at: string;
  txt: string;
  head?: string;
  pages?: { u: string; t: string }[];
  type?: string;
  writer: string;
  why: string;
}

interface Seen {
  at: string;
  cv: string;
  other: '' | 'file' | 'plugin';
  serving: boolean;
  client: boolean;
  /** What answers /llms.txt instead of WordPress: a firewall's redirect ("302 /RUNCLOUD-8G-WAF-BLOCKED"), a 403. */
  blocked?: string;
}

interface SiteView {
  cfg: { on: 'default' | 'on' | 'off'; mode: '' | Mode; type: string; instructions: string; pinned: string; exclude: string[]; summary: 'default' | 'on' | 'off'; every: '' | Every };
  /** The AI summary: on for this website, and the choice for every website. */
  summaryOn?: boolean;
  summaryFor?: SummaryFor;
  /** Days between rebuilds for this website (0: only when asked), and the next one. */
  every: Every;
  next: string | null;
  on: boolean;
  mode: Mode;
  type: string;
  detected: string | null;
  live: Built | null;
  draft: Built | null;
  history: Built[];
  status: { at: string; ok: boolean; text: string } | null;
  seen: Seen | null;
  /** The first version waits for you to build it (an AI is set). */
  start?: boolean;
  pages: number;
  fetches: { agents: { name: string; n: number }[]; days: { day: string; n: number }[]; total: number };
}

interface SiteRow {
  id: string;
  name: string;
  domains: string[];
  on: boolean;
  mode: Mode;
  type: string;
  live: { v: string; at: string } | null;
  draft: { v: string; at: string } | null;
  status: { ok: boolean; text: string } | null;
  seen: Seen | null;
  start?: boolean;
  pages?: number;
  fetches: number;
  /** The AI summary: on for this website, and its own setting. */
  summary?: boolean;
  summaryCfg?: 'default' | 'on' | 'off';
}

export const PROVIDERS: { key: Provider; label: string; note: string; where?: string }[] = [
  { key: 'none', label: 'No AI', note: 'Each page’s line comes from its own excerpt. Free, and nothing leaves Cloudflare.' },
  { key: 'workers-ai', label: 'Cloudflare Workers AI', note: 'Runs in your Cloudflare account, with no key. Cloudflare’s free daily allowance covers a few sites; more is billed by Cloudflare.' },
  { key: 'anthropic', label: 'Claude (Anthropic)', note: 'Needs an Anthropic API key, billed by Anthropic.', where: 'From console.anthropic.com › API keys.' },
  { key: 'openai', label: 'OpenAI', note: 'Needs an OpenAI API key, billed by OpenAI.', where: 'From platform.openai.com › API keys.' },
  { key: 'gemini', label: 'Gemini (Google)', note: 'Needs a Gemini API key from Google AI Studio, billed by Google.', where: 'From aistudio.google.com › Get API key.' },
];
/** The AIs that need a key of their own. */
const KEYED: Provider[] = ['anthropic', 'openai', 'gemini'];

export const TYPES: [string, string][] = [
  ['store', 'Online store'],
  ['blog', 'Blog or publication'],
  ['business', 'Business or services'],
  ['portfolio', 'Portfolio'],
  ['courses', 'Courses'],
  ['docs', 'Documentation'],
  ['events', 'Events'],
];
const typeName = (t: string) => TYPES.find(([k]) => k === t)?.[1] ?? '—';
type Every = 0 | 1 | 7 | 30;
/** How often a file is rebuilt (days; 0: only when asked). */
export const SCHEDULE: [Every, string][] = [
  [1, 'Every day'],
  [7, 'Every week'],
  [30, 'Every month'],
  [0, 'Only when asked'],
];
type SummaryFor = 'all' | 'some' | 'off';
type SummaryEvery = 0 | 7 | 30;
const SUMMARY_FOR: [SummaryFor, string][] = [
  ['all', 'Every website'],
  ['some', 'Only the websites I pick'],
  ['off', 'Off'],
];
const SUMMARY_EVERY: [SummaryEvery, string][] = [
  [7, 'Every week'],
  [30, 'Every month'],
  [0, 'Only when asked'],
];
const scheduleName = (d: number) => SCHEDULE.find(([k]) => k === d)?.[1] ?? '';
const MODES: Record<Mode, string> = { auto: 'Publish by themselves', approve: 'Wait for my approval', manual: 'Manual' };
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');

/**
 * Settings › AI agents: llms.txt for client websites. One switch for every website, how new
 * versions go live, how often they are rebuilt, and which AI writes them (its key goes to
 * Cloudflare as a secret of the Worker). Below, every website with its file's state.
 */
export function AiAgents() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [form, setForm] = useState<Settings | null>(null);
  /** Keys pasted and not saved yet, by AI. */
  const [keys, setKeys] = useState<Partial<Record<Provider, string>>>({});
  const [sites, setSites] = useState<SiteRow[] | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const load = (d: SettingsData) => {
    setData(d);
    setForm({ ...d.settings, models: d.settings.models ?? (d.settings.provider !== 'none' && d.settings.model ? { [d.settings.provider]: d.settings.model } : {}) });
  };
  const loadSites = () =>
    api<{ sites: SiteRow[] }>('llms/sites')
      .then((r) => setSites(r.sites))
      .catch(() => setSites([]));
  useEffect(() => {
    api<SettingsData>('settings/llms')
      .then(load)
      .catch((e: Error) => setMsg({ kind: 'error', text: e.message }));
    void loadSites();
  }, []);

  const set = (patch: Partial<Settings>) => form && setForm({ ...form, ...patch });

  const save = async (e?: FormEvent, extra: Record<string, unknown> = {}) => {
    e?.preventDefault();
    if (!form) return;
    setBusy(extra.key === '' ? 'remove' : 'save');
    setMsg(null);
    const base: Record<string, unknown> = { ...form, models: form.models, ...extra };
    delete base.model;
    // Each pasted key goes to Cloudflare in its own request (one secret each); the settings go with the last.
    const pasted = extra.key === undefined ? (Object.entries(keys).filter(([, k]) => k && k.trim()) as [Provider, string][]) : [];
    const saved: Provider[] = [];
    try {
      let d: SettingsData | null = null;
      for (const [p, k] of pasted) {
        d = await api<SettingsData>('settings/llms', { method: 'POST', body: { ...base, key: k.trim(), key_for: p } });
        saved.push(p);
      }
      if (!pasted.length) d = await api<SettingsData>('settings/llms', { method: 'POST', body: base });
      if (d) load(d);
      setKeys({});
      const names = saved.map((p) => PROVIDERS.find((x) => x.key === p)?.label ?? p).join(', ');
      setMsg({
        kind: 'ok',
        text: extra.key === '' ? 'The key was removed from Cloudflare.' : saved.length ? `Saved. ${saved.length === 1 ? 'The key' : 'The keys'} (${names}) ${saved.length === 1 ? 'is' : 'are'} now ${saved.length === 1 ? 'a secret' : 'secrets'} of your Worker in Cloudflare, not kept in WordPress.` : 'Saved.',
      });
      void loadSites();
    } catch (err) {
      // Keys already saved are not asked for again.
      if (saved.length) setKeys((k) => Object.fromEntries(Object.entries(k).filter(([p]) => !saved.includes(p as Provider))));
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy('');
    }
  };

  // The first version of every website that waits for one, one website at a time (each is a few AI calls).
  const [startDone, setStartDone] = useState(0);
  const writeFirst = async () => {
    const todo = (sites ?? []).filter((s) => s.on && s.start && s.pages);
    setBusy('start');
    setStartDone(0);
    setMsg(null);
    let failed = 0;
    for (const s of todo) {
      try {
        await api(`sites/${s.id}/llms/build`, { method: 'POST' });
      } catch {
        failed++;
      }
      setStartDone((n) => n + 1);
    }
    setBusy('');
    await loadSites();
    pendingChanged();
    setMsg(failed ? { kind: 'error', text: `${todo.length - failed} of ${todo.length} written; the others could not be. Open a website to see why.` } : { kind: 'ok', text: `The first version of ${todo.length} ${todo.length === 1 ? 'website is' : 'websites are'} written.` });
  };

  const ready = (p: Provider) => p === 'none' || !!data?.keys[p] || (KEYED.includes(p) && !!data?.hints[p]);
  const chosen = PROVIDERS.find((p) => p.key === form?.provider);

  return (
    <div className="na-screen">
      <div className="na-page-head">
        <div>
          <h1>AI agents (llms.txt)</h1>
          <p className="na-muted">
            An <code>llms.txt</code> is a short map of a website written for AI assistants such as ChatGPT, Claude and Perplexity: what the site is, and its most important pages with a line each. The connector
            serves it from each client’s own domain (<code>/llms.txt</code>, and <code>/llms-full.txt</code> with the full text of the main pages). It is built from the site’s pages and ranked by its stats: visits
            from AI assistants, goals and sales, visitors and freshness.
          </p>
        </div>
      </div>
      {msg && (
        <div className={'na-notice ' + (msg.kind === 'ok' ? 'is-ok' : 'is-error')} role={msg.kind === 'ok' ? 'status' : 'alert'}>
          {msg.text}
        </div>
      )}

      {form && data && (
        <form className="na-card na-stack" onSubmit={(e) => void save(e)} aria-labelledby="na-llms-settings">
          <h2 id="na-llms-settings">Settings</h2>
          <label className="na-check-row">
            <input type="checkbox" role="switch" checked={form.on} onChange={(e) => set({ on: e.target.checked })} />
            <span>
              <strong>Make an llms.txt for every website</strong>, and each new one. A website can be turned on or off by itself in its settings, and its owner can turn it off in the connector.
            </span>
          </label>

          <div className="na-field">
            <span className="na-label" id="na-llms-mode">
              New versions
            </span>
            <div className="na-segmented" role="radiogroup" aria-labelledby="na-llms-mode">
              {(['auto', 'approve'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={form.mode === m} className={form.mode === m ? 'is-on' : ''} onClick={() => set({ mode: m })}>
                  {MODES[m]}
                </button>
              ))}
            </div>
            <p className="na-small na-muted">{form.mode === 'auto' ? 'A new version goes live straight away; the last ten stay, to go back to.' : 'A new version waits on the website’s page here until you approve it.'}</p>
          </div>

          <div className="na-field">
            <span className="na-label" id="na-llms-every">
              Rebuild
            </span>
            <div className="na-segmented" role="radiogroup" aria-labelledby="na-llms-every">
              {SCHEDULE.map(([d, label]) => (
                <button key={d} type="button" role="radio" aria-checked={form.every === d} className={form.every === d ? 'is-on' : ''} onClick={() => set({ every: d })}>
                  {label}
                </button>
              ))}
            </div>
            <p className="na-small na-muted">
              {form.every === 0
                ? 'Nothing is rebuilt by itself, not even a new website’s first file: use Build a new version now on the website’s page here, or Update now in its connector.'
                : 'At night, on that schedule only. Pages that changed in between (a page added, removed or edited; a title, price or category) are picked up at the next rebuild; a new website gets its first file straight away. Only pages that changed are written again, so the file changes on purpose.'}{' '}
              Each website can have its own, in its settings.
            </p>
          </div>

          <div className="na-field na-ai-field">
            <span className="na-label" id="na-llms-ais">
              AI providers
            </span>
            <p className="na-small na-muted">
              Add a key for each AI you use: SEO’s AI checks can ask all of them. The <strong>default</strong> writes every llms.txt and AI summary. Keys are saved in Cloudflare as secrets of your Worker;
              WordPress keeps only their last four characters.
            </p>
            <div className="na-ai-list" role="radiogroup" aria-labelledby="na-llms-ais">
              {PROVIDERS.filter((p) => p.key !== 'none').map((p) => {
                const on = form.provider === p.key;
                const hint = data.hints[p.key];
                const keyed = KEYED.includes(p.key);
                const status = p.key === 'workers-ai' ? (data.keys['workers-ai'] ? ['Connected', true] : ['Not connected yet', false]) : hint || data.keys[p.key] ? [hint ? `Key …${hint}` : 'Key saved', true] : keys[p.key]?.trim() ? ['Key not saved yet', false] : ['No key', false];
                return (
                  <div key={p.key} className={'na-ai' + (on ? ' is-default' : '')} id={'na-ai-' + p.key}>
                    <div className="na-ai-head">
                      <label className="na-ai-pick">
                        <input type="radio" name="na-llms-default" checked={on} onChange={() => set({ provider: p.key })} />
                        <span className="na-ai-name">{p.label}</span>
                      </label>
                      <span className="na-ai-badges">
                        {on && <span className="na-tag na-ai-default">Default</span>}
                        <span className={'na-pill' + (status[1] ? ' is-good' : '')}>{status[0]}</span>
                      </span>
                    </div>
                    <p className="na-small na-muted">{p.note}</p>
                    <div className="na-ai-fields">
                      <div className="na-field">
                        <label htmlFor={'na-llms-model-' + p.key}>Model</label>
                        <input
                          id={'na-llms-model-' + p.key}
                          className="is-mono"
                          value={form.models[p.key] ?? ''}
                          placeholder={data.models[p.key]}
                          aria-describedby={'na-llms-model-' + p.key + '-d'}
                          onChange={(e) => set({ models: { ...form.models, [p.key]: e.target.value } })}
                        />
                        <span className="na-field-hint" id={'na-llms-model-' + p.key + '-d'}>
                          Empty: {data.models[p.key]}
                        </span>
                      </div>
                      {keyed && (
                        <div className="na-field">
                          <label htmlFor={'na-llms-key-' + p.key}>API key</label>
                          <input
                            id={'na-llms-key-' + p.key}
                            type="password"
                            className="is-mono"
                            autoComplete="new-password"
                            value={keys[p.key] ?? ''}
                            placeholder={hint ? `Saved: ends in …${hint}` : 'Paste the key'}
                            onChange={(e) => setKeys({ ...keys, [p.key]: e.target.value })}
                          />
                          {hint ? (
                            <button
                              type="button"
                              className="na-link-btn na-small na-ai-remove"
                              disabled={!!busy}
                              onClick={() => window.confirm(`Remove the ${p.label} key from Cloudflare?${on ? ' The files keep their current text until a key is added again.' : ''}`) && void save(undefined, { key: '', key_for: p.key })}
                            >
                              Remove the key
                            </button>
                          ) : (
                            <span className="na-field-hint">{p.where}</span>
                          )}
                        </div>
                      )}
                    </div>
                    {p.key === 'workers-ai' && !data.keys['workers-ai'] && (
                      <p className="na-small na-warn-text">
                        {data.aiBinding === false
                          ? 'Your Cloudflare account did not accept Workers AI at the last update. Check that Workers AI is available on the account, then update the platform (Cloudflare).'
                          : 'Connects to your Worker at the next platform update (Cloudflare › Update).'}
                      </p>
                    )}
                  </div>
                );
              })}
              <label className={'na-ai na-ai-none' + (form.provider === 'none' ? ' is-default' : '')}>
                <span className="na-ai-pick">
                  <input type="radio" name="na-llms-default" checked={form.provider === 'none'} onChange={() => set({ provider: 'none' })} />
                  <span className="na-ai-name">No AI</span>
                </span>
                <span className="na-small na-muted">{PROVIDERS[0].note}</span>
                {form.provider === 'none' && <span className="na-tag na-ai-default">Default</span>}
              </label>
            </div>
            {chosen && !ready(chosen.key) && (
              <p className="na-small na-warn-text" role="status">
                {chosen.label} is the default but {chosen.key === 'workers-ai' ? 'is not connected yet' : 'has no key yet'}: until it {chosen.key === 'workers-ai' ? 'is' : 'has one'}, lines come from the pages’ own text.
              </p>
            )}
          </div>

          <div className="na-field">
            <label htmlFor="na-llms-notes">Notes for every website (optional)</label>
            <textarea id="na-llms-notes" rows={3} value={form.instructions} onChange={(e) => set({ instructions: e.target.value })} placeholder="Write in plain English. Never mention discounts." />
            <p className="na-small na-muted">Given to the AI on every site. A website can add its own.</p>
          </div>

          <h3 className="na-llms-h3">AI summary</h3>
          <p className="na-small na-muted">
            A short summary of each website’s week at the top of its Summary page, in wp-admin and the client portal: one AI call each, from the site’s numbers only (nothing about visitors). It can
            always be written again by hand, once a day per website.
          </p>
          <div className="na-field">
            <span className="na-label" id="na-llms-sum-for">
              For
            </span>
            <div className="na-segmented" role="radiogroup" aria-labelledby="na-llms-sum-for">
              {SUMMARY_FOR.map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={form.summaryFor === k} className={form.summaryFor === k ? 'is-on' : ''} onClick={() => set({ summaryFor: k, summaryOn: k === 'all' })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          {form.summaryFor !== 'off' && (
            <>
              <div className="na-field">
                <span className="na-label" id="na-llms-sum-every">
                  Written by itself
                </span>
                <div className="na-segmented" role="radiogroup" aria-labelledby="na-llms-sum-every">
                  {SUMMARY_EVERY.map(([d, label]) => (
                    <button key={d} type="button" role="radio" aria-checked={form.summaryEvery === d} className={form.summaryEvery === d ? 'is-on' : ''} onClick={() => set({ summaryEvery: d })}>
                      {label}
                    </button>
                  ))}
                </div>
                <p className="na-small na-muted">
                  {form.summaryEvery === 0
                    ? 'No AI call is made by itself: a summary is written only when someone presses Write it now on the website’s Summary page.'
                    : 'At night, for each website whose summary is that old.'}
                </p>
              </div>
              <SummarySites sites={sites} all={form.summaryFor === 'all'} onSaved={loadSites} />
            </>
          )}

          <h3 className="na-llms-h3">Clients</h3>
          <label className="na-check-row">
            <input type="checkbox" checked={form.clientsApprove} onChange={(e) => set({ clientsApprove: e.target.checked })} />
            <span>Clients can look at a new llms.txt and approve it in the portal (the bell, top right). You always can.</span>
          </label>
          <label className="na-check-row">
            <input type="checkbox" checked={form.clientsRefresh} onChange={(e) => set({ clientsRefresh: e.target.checked })} />
            <span>Clients can ask for a fresh AI summary (once a day per website, the same limit as yours).</span>
          </label>

          <h3 className="na-llms-h3">Budget</h3>
          <div className="na-field">
            <label htmlFor="na-llms-cap">AI calls a day, at most</label>
            <input id="na-llms-cap" type="number" min={1} max={2000} inputMode="numeric" value={form.dailyCap} onChange={(e) => set({ dailyCap: Math.max(1, Math.min(2000, Number(e.target.value) || 1)) })} />
            <p className="na-small na-muted">
              For llms.txt and summaries together, on every website. A summary is one call; an llms.txt version is one call for every 40 pages that changed (at most five). Past the limit nothing is
              sent to the AI until the next day (midnight UTC): files keep their current text, and summaries wait for the next night.
            </p>
          </div>
          {data.usage && <Usage rows={data.usage} cap={data.settings.dailyCap} sites={sites} />}

          <div className="na-actions na-actions-start">
            <button className="na-btn na-btn-primary" type="submit" disabled={!!busy}>
              {busy === 'save' ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      )}

      <section className="na-card" aria-labelledby="na-llms-sites">
        <div className="na-card-head">
          <h2 id="na-llms-sites">Websites</h2>
          {sites && <span className="na-status">{sites.filter((s) => s.on).length} on</span>}
        </div>
        {sites && sites.some((s) => s.on && s.start && s.pages) && (
          <div className="na-notice na-llms-start" role="status">
            <span>
              With an AI set, a website’s first llms.txt is written only when you ask for it, so no AI calls go to websites nobody looked at. After that, each one stays up to date by itself.{' '}
              {sites.filter((s) => s.on && s.start && s.pages).length} ready.
            </span>
            <button type="button" className="na-btn" disabled={!!busy} aria-busy={busy === 'start'} onClick={() => void writeFirst()}>
              {busy === 'start' ? `Writing… ${startDone} of ${sites.filter((s) => s.on && s.start && s.pages).length}` : 'Write the first versions'}
            </button>
          </div>
        )}
        {!sites ? (
          <p className="na-muted">Loading…</p>
        ) : sites.length === 0 ? (
          <p className="na-muted">No websites yet.</p>
        ) : (
          <div className="na-table-wrap" tabIndex={0}>
            <table className="na-table na-llms-table">
              <thead>
                <tr>
                  <th scope="col">Website</th>
                  <th scope="col">llms.txt</th>
                  <th scope="col">Kind</th>
                  <th scope="col">On the website</th>
                  <th scope="col" className="na-num">
                    Read by agents (30 days)
                  </th>
                </tr>
              </thead>
              <tbody>
                {sites.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <a href={href(`/site/${s.id}/settings/llms`)}>{s.name}</a>
                    </td>
                    <td>
                      {!s.on ? (
                        <span className="na-muted">Off</span>
                      ) : s.draft ? (
                        <a className="na-status is-warn" href={href(`/site/${s.id}/settings/llms`)}>
                          Waiting for approval
                        </a>
                      ) : s.live ? (
                        <span className="na-status is-good">Live · {when(s.live.at)}</span>
                      ) : s.start ? (
                        <a className="na-status" href={href(`/site/${s.id}/settings/llms`)}>
                          {s.pages ? 'Ready: write the first version' : 'Waiting for the connector'}
                        </a>
                      ) : s.status && !s.status.ok ? (
                        <span className="na-status is-bad">{s.status.text.split('.')[0]}</span>
                      ) : (
                        <span className="na-muted">Waiting for the connector</span>
                      )}
                    </td>
                    <td>{s.on && s.type ? typeName(s.type) : ''}</td>
                    <td>{s.on ? <ConnectorLine seen={s.seen} short /> : ''}</td>
                    <td className="na-num">{s.on ? s.fetches.toLocaleString() : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <LoadHelp open={!!sites?.some((s) => s.on && s.seen?.blocked)} />
    </div>
  );
}

const RUNCLOUD_LINE = 'rewrite ^/(llms|llms-full)\\.txt$ /$1.txt last;';
const NGINX_BLOCK = 'location ~ ^/llms(-full)?\\.txt$ {\n    try_files $uri /index.php?$args;\n}';

function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="na-llms-copy">
      <pre className="na-llms-pre" tabIndex={0} aria-label={label}>
        {text}
      </pre>
      <button
        type="button"
        className="na-btn na-btn-sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setDone(true);
            window.setTimeout(() => setDone(false), 2000);
          } catch {
            setDone(false);
          }
        }}
      >
        {done ? 'Copied' : 'Copy'}
      </button>
      <span className="na-sr" role="status">
        {done ? 'Copied' : ''}
      </span>
    </div>
  );
}

/**
 * If /llms.txt does not load: what usually stands in front of WordPress, and the fix for each.
 * Opens by itself when a website reports that something blocks it.
 */
export function LoadHelp({ open, domain }: { open?: boolean; domain?: string }) {
  const url = domain ? `https://${domain}/llms.txt` : 'https://<the website>/llms.txt';
  return (
    <section className="na-card na-panel na-stack" aria-labelledby="na-llms-help">
      <details className="na-details na-llms-help" open={open}>
        <summary>
          <h2 id="na-llms-help">If /llms.txt does not load</h2>
        </summary>
        <p className="na-muted">
          The connector serves both files from WordPress, so they have to reach it. When a firewall, a CDN or a server rule answers first, AI assistants get the home page, an error or a redirect instead. The
          connector checks this itself: {domain ? 'this page' : 'the website’s row above'} (and the connector’s settings page) then says <strong>Blocked before WordPress</strong>.
        </p>
        <ol className="na-llms-steps">
          <li>
            <strong>Check it.</strong> Open{' '}
            {domain ? (
              <a href={url} target="_blank" rel="noreferrer">
                {url}
              </a>
            ) : (
              <code>{url}</code>
            )}
            : it should be plain text starting with <code># </code>. Then, in the website’s WordPress, open the connector’s settings and click <strong>Check connection</strong>: it fetches the newest file and
            says what blocks it, if anything.
          </li>
          <li>
            <strong>RunCloud with the 8G or 7G firewall</strong> (the address redirects to <code>/RUNCLOUD-8G-WAF-BLOCKED</code>). In RunCloud: the server › the web application › <strong>NGINX Config</strong> ›{' '}
            <strong>Add a New Config</strong>. Type <code>location.main-before</code>, name <code>0-nahnu-llms-txt</code> (configs run in name order, so this one comes before the firewall’s), and this one line:
            <Copy text={RUNCLOUD_LINE} label="RunCloud NGINX config" />
            Save Config: RunCloud tests it before reloading NGINX. Only these two addresses skip the firewall. Still redirected? Open the firewall’s own config in the same list, search it for{' '}
            <code>llms</code> and remove it from that line.
          </li>
          <li>
            <strong>Another NGINX server</strong> that serves <code>.txt</code> files only from disk (a 404 page that is not WordPress’s). Add this before the rule for static files, then reload NGINX:
            <Copy text={NGINX_BLOCK} label="NGINX location" />
          </li>
          <li>
            <strong>A CDN in front</strong> (Bunny.net, Cloudflare, others) may keep an old answer, such as a firewall’s redirect, for days. With <strong>Nahnu Cache Connector for Bunny.net</strong> nothing
            is needed: Shield lets the files through, Bunny does not keep them, and Check connection purges them. With another CDN, purge <code>/llms.txt</code> and <code>/llms-full.txt</code>, and if its
            firewall or bot protection challenges AI crawlers, add an exception for these two paths.
          </li>
          <li>
            <strong>A security plugin</strong> that blocks the address (a 403): allow <code>/llms.txt</code> and <code>/llms-full.txt</code> in its firewall rules.
          </li>
          <li>
            <strong>A host’s firewall or bot protection</strong> (Cloudflare, Sucuri, Wordfence, SiteGround, Imunify360 on cPanel hosts, WP Engine, Kinsta): the connector names the one that answers, and the website’s row above says where to let the two files through. Managed hosts without
            server access allow them through their support.
          </li>
          <li>
            <strong>Another llms.txt</strong>: a real file named <code>llms.txt</code> in the site’s main folder is sent by the web server before WordPress runs, so rename or remove it. An SEO plugin that
            makes its own: the connector’s card offers <strong>Serve this one instead</strong>.
          </li>
          <li>
            <strong>Search engines asked not to index the site</strong> (Settings › Reading in its WordPress): the files are not served while that is on.
          </li>
        </ol>
      </details>
    </section>
  );
}

/**
 * The websites the AI summary is written for, ticked one by one. A website's own choice is saved
 * straight away (on or off), so it holds whichever way "For" is set.
 */
function SummarySites({ sites, all, onSaved }: { sites: SiteRow[] | null; all: boolean; onSaved: () => Promise<void> | void }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [over, setOver] = useState<Record<string, boolean>>({});
  if (!sites) return null;
  const isOn = (r: SiteRow) => over[r.id] ?? (r.summaryCfg === 'on' || (r.summaryCfg !== 'off' && all));
  const count = sites.filter(isOn).length;
  const toggle = async (r: SiteRow, on: boolean) => {
    setBusy(r.id);
    setError('');
    setOver((o) => ({ ...o, [r.id]: on }));
    try {
      await api(`sites/${r.id}/llms`, { method: 'POST', body: { summary: on ? 'on' : 'off' } });
      void onSaved();
    } catch (e) {
      setOver((o) => ({ ...o, [r.id]: !on }));
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  return (
    <fieldset className="na-field na-sum-sites">
      <legend className="na-label">
        Websites{' '}
        <span className="na-muted na-small">
          ({count} of {sites.length})
        </span>
      </legend>
      {error && (
        <p className="na-small na-error-text" role="alert">
          {error}
        </p>
      )}
      {sites.length === 0 ? (
        <p className="na-small na-muted">No websites yet.</p>
      ) : (
        <ul className="na-sum-list">
          {sites.map((r) => (
            <li key={r.id}>
              <label className="na-check-row">
                <input type="checkbox" checked={isOn(r)} disabled={busy === r.id} onChange={(e) => void toggle(r, e.target.checked)} />
                <span>
                  {r.name} <span className="na-muted na-small">{r.domains[0] ?? ''}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="na-small na-muted">Saved as you tick. {all ? 'Every website is on unless you untick it.' : 'Only the ticked websites get one.'} Each website’s settings have the same choice.</p>
    </fieldset>
  );
}

const KIND_NAMES: Record<string, string> = { llms: 'llms.txt', summary: 'AI summary', seo: 'SEO' };

function Usage({ rows, cap, sites }: { rows: NonNullable<SettingsData['usage']>; cap: number; sites: SiteRow[] | null }) {
  const today = rows[0] ?? { calls: 0, tokens: 0, llms: 0, summary: 0 };
  const log = [...(today.log ?? [])].reverse();
  const nameOf = (id: string) => (id ? (sites?.find((x) => x.id === id)?.name ?? 'A deleted website') : '—');
  const month = rows.reduce((a, r) => ({ calls: a.calls + r.calls, tokens: a.tokens + r.tokens }), { calls: 0, tokens: 0 });
  const pct = Math.min(100, Math.round((today.calls / Math.max(1, cap)) * 100));
  return (
    <div className="na-llms-usage" aria-label="AI use">
      <div className="na-llms-meter" role="meter" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={today.calls} aria-label="AI calls today">
        <span style={{ width: pct + '%' }} className={pct >= 90 ? 'is-high' : ''} />
      </div>
      <p className="na-small">
        <strong>Today:</strong> {today.calls.toLocaleString()} of {cap.toLocaleString()} calls ({today.llms} llms.txt, {today.summary} summaries) · {today.tokens.toLocaleString()} tokens.{' '}
        <strong>Last 30 days:</strong> {month.calls.toLocaleString()} calls · {month.tokens.toLocaleString()} tokens.
      </p>
      {log.length > 0 && (
        <details className="na-llms-log">
          <summary className="na-small">What used them today</summary>
          <div className="na-table-wrap">
          <table className="na-table na-small">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">For</th>
                <th scope="col">Website</th>
                <th scope="col">Why</th>
              </tr>
            </thead>
            <tbody>
              {log.map(([at, kind, site, why], i) => (
                <tr key={i}>
                  <td>{new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</td>
                  <td>{KIND_NAMES[kind] ?? kind}</td>
                  <td>{nameOf(site)}</td>
                  <td>{why || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </details>
      )}
      <p className="na-small na-muted">Tokens are what the AI reports; your provider’s own bill is the one to trust. Workers AI may report none.</p>
    </div>
  );
}

function ConnectorLine({ seen, short }: { seen: Seen | null; short?: boolean }) {
  if (!seen) return <span className="na-muted">{short ? 'Not seen yet' : 'The connector has not been in touch yet. It needs version 0.47 or newer, and checks in a few times a day.'}</span>;
  if (!seen.client) return <span className="na-status is-warn">Turned off by the website</span>;
  if (seen.blocked)
    return (
      <span className="na-status is-bad">
        {short
          ? 'Blocked before WordPress'
          : firewallFix(seen.blocked, '/llms.txt and /llms-full.txt')
            ? `AI agents get something else at /llms.txt (${blockedCode(seen.blocked)}). ${firewallFix(seen.blocked, '/llms.txt and /llms-full.txt')}`
            : `Something in front of WordPress answers /llms.txt instead (${blockedCode(seen.blocked)}): a firewall, a security plugin or a CDN rule. Allow /llms.txt and /llms-full.txt there.`}
      </span>
    );
  if (seen.other && !seen.serving)
    return (
      <span className="na-status is-warn">
        {seen.other === 'file' ? 'A real llms.txt file is in the way' : 'Another plugin serves llms.txt'}
        {short ? '' : ': the website’s admin can let the connector take over in its settings (or remove the other one).'}
      </span>
    );
  return <span className={seen.serving ? 'na-status is-good' : 'na-muted'}>{seen.serving ? 'Served' : 'Ready'}{short ? '' : ` · connector ${seen.cv} · last in touch ${when(seen.at)}`}</span>;
}

/** Site settings › AI agents: this website's llms.txt. */
export function SiteLlms({ site }: { site: Site }) {
  const [v, setV] = useState<SiteView | null>(null);
  const [form, setForm] = useState<SiteView['cfg'] | null>(null);
  const [exclude, setExclude] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const load = (d: SiteView) => {
    setV(d);
    setForm(d.cfg);
    setExclude(d.cfg.exclude.join('\n'));
  };
  useEffect(() => {
    api<SiteView>(`sites/${site.id}/llms`)
      .then(load)
      .catch((e: Error) => setMsg({ kind: 'error', text: e.message }));
  }, [site.id]);

  const run = async (what: string, path: string, body: Record<string, unknown> = {}, ok = '') => {
    setBusy(what);
    setMsg(null);
    try {
      const d = await api<SiteView>(path, { method: 'POST', body });
      load(d);
      if (what !== 'save') pendingChanged(); // The bell: something was approved, discarded or is new.
      setMsg({ kind: d.status && !d.status.ok && what === 'build' ? 'error' : 'ok', text: what === 'build' ? (d.status?.text ?? 'Done.') : ok });
      return true;
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
      return false;
    } finally {
      setBusy('');
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (form) void run('save', `sites/${site.id}/llms`, { ...form, exclude: exclude.split('\n') }, 'Saved. The next version uses it (or build one now).');
  };
  const set = (patch: Partial<SiteView['cfg']>) => form && setForm({ ...form, ...patch });
  const domain = site.domains[0] ?? '';

  return (
    <>
      <section className="na-card na-panel na-stack" aria-labelledby="na-ss-llms">
        <div className="na-card-head">
          <h2 id="na-ss-llms">llms.txt for AI agents</h2>
          {v && <span className={'na-status' + (v.on ? ' is-good' : '')}>{v.on ? 'On' : 'Off'}</span>}
        </div>
        <p className="na-muted">
          A map of {site.name} for AI assistants, served by the connector at{' '}
          {domain ? (
            <a href={`https://${domain}/llms.txt`} target="_blank" rel="noreferrer">
              {domain}/llms.txt
            </a>
          ) : (
            '/llms.txt'
          )}{' '}
          and <code>/llms-full.txt</code>. The AI, how often and the defaults are in <a href={href('/settings/llms')}>Settings › AI agents</a>.
        </p>
        {msg && (
          <div className={'na-notice ' + (msg.kind === 'ok' ? 'is-ok' : 'is-error')} role={msg.kind === 'ok' ? 'status' : 'alert'}>
            {msg.text}
          </div>
        )}
        {v && (
          <p className="na-small">
            <ConnectorLine seen={v.seen} />
          </p>
        )}
        {v?.start && !msg && (
          <div className="na-notice na-llms-start" role="status">
            <span>
              {v.pages
                ? 'Not written yet. With an AI set, the first version is written only when you ask for it, so no AI calls are spent before you look.' + (v.every === 0 ? '' : ' After that it stays up to date by itself.')
                : 'Not written yet: waiting for the connector to send the website’s pages. Then build the first version here.'}
            </span>
            {!!v.pages && (
              <button type="button" className="na-btn na-btn-primary" disabled={!!busy} aria-busy={busy === 'build'} onClick={() => void run('build', `sites/${site.id}/llms/build`)}>
                {busy === 'build' ? 'Writing… (the AI may take a minute)' : 'Write the first version'}
              </button>
            )}
          </div>
        )}
        {v?.status && !msg && (
          <p className={'na-small ' + (v.status.ok ? 'na-muted' : 'na-error-text')} role="status">
            {v.status.text} <span className="na-muted">({when(v.status.at)})</span>
          </p>
        )}

        {form && v && (
          <form className="na-stack" onSubmit={save}>
            <div className="na-grid-3">
              <div className="na-field">
                <label htmlFor="na-llms-on">For this website</label>
                <select id="na-llms-on" value={form.on} onChange={(e) => set({ on: e.target.value as SiteView['cfg']['on'] })}>
                  <option value="default">As for every website{v.summaryFor ? ` (${v.summaryFor === 'all' ? 'on' : 'off'})` : ''}</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
                {v.summaryFor === 'off' && <p className="na-small na-warn-text">Off for every website in Settings › AI agents, whatever is chosen here.</p>}
              </div>
              <div className="na-field">
                <label htmlFor="na-llms-site-mode">New versions</label>
                <select id="na-llms-site-mode" value={form.mode} onChange={(e) => set({ mode: e.target.value as SiteView['cfg']['mode'] })}>
                  <option value="">As for every website</option>
                  <option value="auto">{MODES.auto}</option>
                  <option value="approve">{MODES.approve}</option>
                  <option value="manual">Manual: only what I publish here</option>
                </select>
              </div>
              <div className="na-field">
                <label htmlFor="na-llms-type">Kind of website</label>
                <select id="na-llms-type" value={form.type} onChange={(e) => set({ type: e.target.value })}>
                  <option value="">{v.detected ? `Found: ${typeName(v.detected)}` : 'Find out from its pages'}</option>
                  {TYPES.map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="na-grid-3">
              <div className="na-field">
                <label htmlFor="na-llms-site-every">Rebuild</label>
                <select id="na-llms-site-every" value={String(form.every)} onChange={(e) => set({ every: e.target.value === '' ? '' : (Number(e.target.value) as Every) })} aria-describedby="na-llms-site-every-hint">
                  <option value="">As for every website{v.cfg.every === '' ? ` (${scheduleName(v.every).toLowerCase()})` : ''}</option>
                  {SCHEDULE.map(([d, label]) => (
                    <option key={d} value={String(d)}>
                      {label}
                    </option>
                  ))}
                </select>
                <p className="na-small na-muted" id="na-llms-site-every-hint">
                  {v.mode === 'manual' ? 'Written by hand: never rebuilt by itself.' : v.every === 0 ? 'Only when asked: Build a new version now, below, or Update now in its connector.' : v.next ? `Next: ${when(v.next)}, at night.` : 'At night, on that schedule.'}
                </p>
              </div>
              <div className="na-field">
                <label htmlFor="na-llms-sum">AI summary of the week</label>
                <select id="na-llms-sum" value={form.summary} onChange={(e) => set({ summary: e.target.value as SiteView['cfg']['summary'] })}>
                  <option value="default">As for every website{v.summaryFor ? ` (${v.summaryFor === 'all' ? 'on' : 'off'})` : ''}</option>
                  <option value="on">On</option>
                  <option value="off">Off</option>
                </select>
                {v.summaryFor === 'off' && <p className="na-small na-warn-text">Off for every website in Settings › AI agents, whatever is chosen here.</p>}
              </div>
            </div>
            <p className="na-small na-muted">
              The kind decides how the site is presented: a store by its categories, products and customer service; a blog by its best posts and topics; a business by its services and how to get in touch.
            </p>
            <div className="na-field">
              <label htmlFor="na-llms-site-notes">Notes for the AI about this website</label>
              <textarea id="na-llms-site-notes" rows={3} value={form.instructions} onChange={(e) => set({ instructions: e.target.value })} placeholder="We ship only within Canada. Our tea is organic-certified." />
            </div>
            <div className="na-field">
              <label htmlFor="na-llms-pinned">Always include, word for word</label>
              <textarea id="na-llms-pinned" className="is-mono" rows={4} value={form.pinned} onChange={(e) => set({ pinned: e.target.value })} placeholder={'## Good to know\n\n- Free shipping in Canada over $50.\n- [Wholesale](https://example.com/wholesale/): for cafés and shops.'} />
              <p className="na-small na-muted">Markdown, placed after the introduction. The AI never changes it.</p>
            </div>
            <div className="na-field">
              <label htmlFor="na-llms-exclude">Leave out these pages</label>
              <textarea id="na-llms-exclude" className="is-mono" rows={3} value={exclude} onChange={(e) => setExclude(e.target.value)} placeholder={'/thank-you\n/landing/*'} />
              <p className="na-small na-muted">One path per line; * matches anything. Cart, checkout, account, password-protected and noindex pages are always left out.</p>
            </div>
            <div className="na-actions na-actions-start">
              <button className="na-btn na-btn-primary" type="submit" disabled={!!busy}>
                {busy === 'save' ? 'Saving…' : 'Save'}
              </button>
              <button className="na-btn" type="button" disabled={!!busy || !v.on} onClick={() => void run('build', `sites/${site.id}/llms/build`)} aria-busy={busy === 'build'}>
                {busy === 'build' ? 'Building… (the AI may take a minute)' : 'Build a new version now'}
              </button>
            </div>
            <p className="na-small na-muted">{v.pages ? `${v.pages} pages, products and categories known from the website.` : ''}</p>
          </form>
        )}
      </section>

      {v?.draft && (
        <section className="na-card na-panel na-stack" aria-labelledby="na-ss-llms-draft">
          <div className="na-card-head">
            <h2 id="na-ss-llms-draft">Waiting for approval</h2>
            <span className="na-status is-warn">{when(v.draft.at)}</span>
          </div>
          <p className="na-small na-muted">
            {v.draft.why} · written by {v.draft.writer}
          </p>
          <Diff from={v.live?.txt ?? ''} to={v.draft.txt} />
          <div className="na-actions na-actions-start">
            <button className="na-btn na-btn-primary" type="button" disabled={!!busy} onClick={() => void run('approve', `sites/${site.id}/llms/approve`, {}, 'Approved: the website serves it within a few hours (straight away when its connector settings are opened).')}>
              Approve and publish
            </button>
            <button className="na-btn" type="button" disabled={!!busy} onClick={() => void run('discard', `sites/${site.id}/llms/discard`, {}, 'Discarded.')}>
              Discard
            </button>
          </div>
        </section>
      )}

      {v && (v.live || v.draft || v.mode === 'manual') && (
        <section className="na-card na-panel na-stack" aria-labelledby="na-ss-llms-live">
          <div className="na-card-head">
            <h2 id="na-ss-llms-live">Live file</h2>
            {v.live && <span className="na-status is-good">{when(v.live.at)}</span>}
          </div>
          {v.live && (
            <p className="na-small na-muted">
              {v.live.why} · written by {v.live.writer} · {typeName(v.live.type ?? '')} · llms-full.txt adds the full text of {v.live.pages?.length ?? 0} pages
            </p>
          )}
          {editing === null ? (
            <>
              {v.live ? (
                <pre className="na-llms-pre" tabIndex={0} aria-label="The live llms.txt">
                  {v.live.txt}
                </pre>
              ) : (
                <p className="na-muted">Nothing is live yet.</p>
              )}
              <div className="na-actions na-actions-start">
                <button className="na-btn" type="button" onClick={() => setEditing(v.live?.txt ?? v.draft?.txt ?? `# ${site.name}\n\n> \n`)}>
                  Edit by hand
                </button>
                {domain && v.live && (
                  <a className="na-btn" href={`https://${domain}/llms.txt`} target="_blank" rel="noreferrer">
                    Open on the website
                  </a>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="na-field">
                <label htmlFor="na-llms-edit">llms.txt</label>
                <textarea id="na-llms-edit" className="is-mono" rows={18} value={editing} onChange={(e) => setEditing(e.target.value)} />
                {v.mode !== 'manual' && <p className="na-small na-muted">The next automatic version replaces it. To keep your text, set New versions to Manual above.</p>}
              </div>
              <div className="na-actions na-actions-start">
                <button
                  className="na-btn na-btn-primary"
                  type="button"
                  disabled={!!busy}
                  onClick={async () => {
                    if (await run('publish', `sites/${site.id}/llms/publish`, { txt: editing }, 'Published.')) setEditing(null);
                  }}
                >
                  Publish this text
                </button>
                <button className="na-btn" type="button" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </div>
            </>
          )}
          {v.history.length > 0 && (
            <details className="na-details">
              <summary>Earlier versions ({v.history.length})</summary>
              <ul className="na-llms-history">
                {v.history.map((h) => (
                  <li key={h.v}>
                    <span>
                      {when(h.at)} · {h.why} · {h.writer}
                    </span>
                    <button className="na-link-btn" type="button" disabled={!!busy} onClick={() => void run('restore', `sites/${site.id}/llms/restore`, { v: h.v }, 'That version is live again.')}>
                      Make it live again
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {v?.on && (
        <section className="na-card na-panel na-stack" aria-labelledby="na-ss-llms-agents">
          <div className="na-card-head">
            <h2 id="na-ss-llms-agents">Who read it (30 days)</h2>
            <span className="na-status">{v.fetches.total.toLocaleString()}</span>
          </div>
          {v.fetches.agents.length === 0 ? (
            <p className="na-muted">Nobody yet. Few AI agents read llms.txt today; SEO tools and AI coding assistants do more often. Every fetch shows up here, by who asked.</p>
          ) : (
            <div className="na-table-wrap" tabIndex={0}>
              <table className="na-table">
                <thead>
                  <tr>
                    <th scope="col">Agent</th>
                    <th scope="col" className="na-num">
                      Fetches
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {v.fetches.agents.map((a) => (
                    <tr key={a.name}>
                      <td>{a.name}</td>
                      <td className="na-num">{a.n.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="na-small na-muted">
            Visits that AI assistants send to the website are in its dashboard, under AI search. <a href={href('/site/' + site.id)}>Open the dashboard</a>
          </p>
        </section>
      )}

      {v?.on && <LoadHelp open={!!v.seen?.blocked} domain={domain} />}
    </>
  );
}
