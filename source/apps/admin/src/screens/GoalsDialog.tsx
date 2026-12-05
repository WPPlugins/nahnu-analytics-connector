import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { DialogShell } from '../ui/DialogShell';
import { api } from '../api';
import type { Funnel, Goal, PropRule, Site, StepDef } from '../types';

const blankStep = (): StepDef => ({ kind: 'page', match: '', label: '' });
const OPS: { v: PropRule['op']; label: string }[] = [
  { v: 'is', label: 'is' },
  { v: 'not', label: 'is not' },
  { v: 'has', label: 'contains' },
];
const DEPTHS = [25, 50, 75, 90, 100];

/** "event Signup where plan is pro", "scrolls 75% of /blog/*" */
export function describeStep(g: StepDef): string {
  const base = g.kind === 'scroll' ? `scrolls ${g.scroll ?? 75}% of ${g.match}` : `${g.kind === 'page' ? 'visits' : 'event'} ${g.match}`;
  const when = (g.props ?? []).map((p) => `${p.key} ${OPS.find((o) => o.v === p.op)?.label ?? 'is'} ${p.value}`).join(', ');
  return when ? `${base} where ${when}` : base;
}

/** Define a site's goals and funnels. Opens from the dashboard. */
export function GoalsButton({ site, onChanged = () => undefined, label = 'Goals & funnels', inline }: { site: Site; onChanged?: () => void; label?: string; inline?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId().replace(/:/g, '');
  const [goals, setGoals] = useState<Goal[]>([]);
  const [funnels, setFunnels] = useState<Funnel[]>([]);
  const [goal, setGoal] = useState<StepDef>(blankStep());
  const [funnel, setFunnel] = useState<{ id?: string; name: string; steps: StepDef[]; strict: boolean } | null>(null);
  const [error, setError] = useState('');

  const load = () =>
    Promise.all([api<{ goals: Goal[] }>(`sites/${site.id}/goals`), api<{ funnels: Funnel[] }>(`sites/${site.id}/funnels`)])
      .then(([g, f]) => {
        setGoals(g.goals);
        setFunnels(f.funnels);
      })
      .catch((e: Error) => setError(e.message));

  const open = () => {
    setError('');
    load();
    dialog.current?.showModal();
  };

  // On the settings page the panel is always open.
  useEffect(() => {
    if (inline) void open();
  }, [inline, site.id]);

  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      await load();
      onChanged();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  const addGoal = async (e: FormEvent) => {
    e.preventDefault();
    if (await act(() => api(`sites/${site.id}/goals`, { method: 'POST', body: clean(goal) }))) setGoal(blankStep());
  };

  const saveFunnel = async (e: FormEvent) => {
    e.preventDefault();
    if (!funnel) return;
    const body = { name: funnel.name, steps: funnel.steps.map(clean), strict: funnel.strict };
    const ok = await act(() => (funnel.id ? api(`funnels/${funnel.id}`, { method: 'PATCH', body }) : api(`sites/${site.id}/funnels`, { method: 'POST', body })));
    if (ok) setFunnel(null);
  };

  // Empty conditions are left out; scrolling has no conditions.
  const clean = (st: StepDef): StepDef => {
    const props = st.kind === 'scroll' ? [] : (st.props ?? []).filter((p) => p.key.trim() || p.value.trim());
    return { ...st, props: props.length ? props : undefined, scroll: st.kind === 'scroll' ? (st.scroll ?? 75) : undefined };
  };

  const conditions = (st: StepDef, set: (s: StepDef) => void, id: string) =>
    st.kind === 'scroll' ? null : (
      <div className="na-step-props">
        {(st.props ?? []).map((p, i) => {
          const put = (q: PropRule) => set({ ...st, props: (st.props ?? []).map((x, j) => (j === i ? q : x)) });
          return (
            <div className="na-step-prop" key={i}>
              <span className="na-muted na-small">{i === 0 ? 'Only when' : 'and'}</span>
              <label className="na-sr" htmlFor={`${id}-pk-${i}`}>
                Property
              </label>
              <input id={`${id}-pk-${i}`} className="na-input-sm is-mono" value={p.key} onChange={(e) => put({ ...p, key: e.target.value })} placeholder="plan" maxLength={64} />
              <label className="na-sr" htmlFor={`${id}-po-${i}`}>
                Condition
              </label>
              <select id={`${id}-po-${i}`} className="na-select-sm" value={p.op} onChange={(e) => put({ ...p, op: e.target.value as PropRule['op'] })}>
                {OPS.map((o) => (
                  <option key={o.v} value={o.v}>
                    {o.label}
                  </option>
                ))}
              </select>
              <label className="na-sr" htmlFor={`${id}-pv-${i}`}>
                Value
              </label>
              <input id={`${id}-pv-${i}`} className="na-input-sm" value={p.value} onChange={(e) => put({ ...p, value: e.target.value })} placeholder="pro" maxLength={200} />
              <button type="button" className="na-btn na-btn-icon na-btn-sm" aria-label={`Remove condition ${i + 1}`} onClick={() => set({ ...st, props: (st.props ?? []).filter((_, j) => j !== i) })}>
                ×
              </button>
            </div>
          );
        })}
        {(st.props ?? []).length < 3 && (
          <button type="button" className="na-link-btn na-small" onClick={() => set({ ...st, props: [...(st.props ?? []), { key: '', op: 'is', value: '' }] })}>
            + Only when a property…
          </button>
        )}
      </div>
    );

  const stepFields = (st: StepDef, set: (s: StepDef) => void, id: string, n?: number) => (
    <>
    <div className="na-step-row">
      {n !== undefined && (
        <span className="na-funnel-n" aria-hidden="true">
          {n}
        </span>
      )}
      <label className="na-sr" htmlFor={id + '-kind'}>
        Type
      </label>
      <select id={id + '-kind'} className="na-select-sm" value={st.kind} onChange={(e) => set({ ...st, kind: e.target.value as StepDef['kind'] })}>
        <option value="page">Visits page</option>
        <option value="event">Event</option>
        <option value="scroll">Scrolls page</option>
      </select>
      {st.kind === 'scroll' && (
        <>
          <label className="na-sr" htmlFor={id + '-depth'}>
            How far down
          </label>
          <select id={id + '-depth'} className="na-select-sm" value={st.scroll ?? 75} onChange={(e) => set({ ...st, scroll: Number(e.target.value) })}>
            {DEPTHS.map((d) => (
              <option key={d} value={d}>
                {d}% of
              </option>
            ))}
          </select>
        </>
      )}
      <label className="na-sr" htmlFor={id + '-match'}>
        {st.kind === 'event' ? 'Event name' : 'Page path'}
      </label>
      <input id={id + '-match'} className="na-input-sm is-mono" value={st.match} onChange={(e) => set({ ...st, match: e.target.value })} placeholder={st.kind === 'event' ? 'Signup' : '/pricing or /blog/*'} />
      <label className="na-sr" htmlFor={id + '-label'}>
        Name (optional)
      </label>
      <input id={id + '-label'} className="na-input-sm" value={st.label} onChange={(e) => set({ ...st, label: e.target.value })} placeholder="Name (optional)" maxLength={60} />
    </div>
    {conditions(st, set, id)}
    </>
  );

  return (
    <DialogShell inline={inline} dialog={dialog} id={uid + '-title'} wide title={<>Goals &amp; funnels for {site.name}</>} inlineTitle="Goals & funnels" trigger={(
        <>
          <button className="na-btn na-btn-sm" type="button" onClick={open}>
          {label}
        </button>
        </>
      )}>
        {error && (
          <div className="na-notice is-error" role="alert">
            {error}
          </div>
        )}

        <h3>Goals</h3>
        <p className="na-muted na-small">
          A goal counts the visitors who reached a page, did something, or scrolled a page far enough. Use * as a wildcard: /blog/* matches every post. Events come from outbound links, downloads, forms, or your own calls. A page or event goal can
          also need properties, such as Signup only when plan is pro.
        </p>
        {goals.length > 0 && (
          <ul className="na-share-list">
            {goals.map((g) => (
              <li key={g.id}>
                <div className="na-grow">
                  <strong>{g.label}</strong>
                  <span className="na-muted na-small">
                    {' '}
                    · <code>{describeStep(g)}</code>
                  </span>
                </div>
                <button className="na-btn na-btn-sm na-btn-danger" type="button" onClick={() => window.confirm(`Delete the goal "${g.label}"?`) && act(() => api('goals/' + g.id, { method: 'DELETE' }))}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="na-stack" onSubmit={addGoal}>
          {stepFields(goal, setGoal, uid + '-goal')}
          <div>
            <button className="na-btn" type="submit" disabled={!goal.match.trim()}>
              Add goal
            </button>
          </div>
        </form>

        <h3>Funnels</h3>
        {funnels.length > 0 && (
          <ul className="na-share-list">
            {funnels.map((f) => (
              <li key={f.id}>
                <div className="na-grow">
                  <strong>{f.name}</strong>
                  <div className="na-muted na-small">
                    {f.steps.map((s) => (s.label || s.match) + (s.site && s.site !== site.id ? ' on ' + (site.links?.find((l) => l.id === s.site)?.domains[0] ?? 'another website') : '') + (s.optional ? ' (optional)' : '')).join(' → ')}
                    {f.strict ? ' · strict order' : ''}
                  </div>
                </div>
                <div className="na-actions">
                  <button className="na-btn na-btn-sm" type="button" onClick={() => setFunnel({ id: f.id, name: f.name, strict: !!f.strict, steps: f.steps.map((s) => ({ ...s })) })}>
                    Edit
                  </button>
                  <button className="na-btn na-btn-sm na-btn-danger" type="button" onClick={() => window.confirm(`Delete the funnel "${f.name}"?`) && act(() => api('funnels/' + f.id, { method: 'DELETE' }))}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {funnel ? (
          <form className="na-stack na-funnel-form" onSubmit={saveFunnel}>
            <div className="na-field">
              <label htmlFor={uid + '-funnel-name'}>Funnel name</label>
              <input id={uid + '-funnel-name'} value={funnel.name} onChange={(e) => setFunnel({ ...funnel, name: e.target.value })} maxLength={60} placeholder="Online order" />
            </div>
            <fieldset className="na-group">
              <legend>Steps, in order (2 to 8)</legend>
              {!!site.links?.length && <p className="na-muted na-small">A step can be on a linked website: the funnel then shows on the Linked websites tab of Funnels.</p>}
              {funnel.steps.map((st, i) => (
                <div key={i} className="na-step-line">
                  <div className="na-grow">
                  {stepFields(st, (s) => setFunnel({ ...funnel, steps: funnel.steps.map((x, j) => (j === i ? s : x)) }), uid + '-fs-' + i, i + 1)}
                  {!!site.links?.length && (
                    <div className="na-step-site">
                      <label htmlFor={`${uid}-fsite-${i}`}>On</label>
                      <select
                        id={`${uid}-fsite-${i}`}
                        className="na-select-sm"
                        value={st.site && st.site !== site.id ? st.site : ''}
                        onChange={(e) => setFunnel({ ...funnel, steps: funnel.steps.map((x, j) => (j === i ? { ...x, site: e.target.value || undefined } : x)) })}
                      >
                        <option value="">{site.domains[0] ?? site.name} (this website)</option>
                        {site.links.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.domains[0] ?? l.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {i > 0 && i < funnel.steps.length - 1 && (
                    <label className="na-check-row na-small">
                      <input type="checkbox" checked={!!st.optional} onChange={(e) => setFunnel({ ...funnel, steps: funnel.steps.map((x, j) => (j === i ? { ...x, optional: e.target.checked } : x)) })} />
                      <span>Optional: visits that skip this step still count for the steps after</span>
                    </label>
                  )}
                  </div>
                  <button
                    className="na-btn na-btn-icon na-btn-sm"
                    type="button"
                    aria-label={`Remove step ${i + 1}`}
                    disabled={funnel.steps.length <= 2}
                    onClick={() => setFunnel({ ...funnel, steps: funnel.steps.filter((_, j) => j !== i) })}
                  >
                    ×
                  </button>
                </div>
              ))}
              <div>
                <button className="na-btn na-btn-sm" type="button" disabled={funnel.steps.length >= 8} onClick={() => setFunnel({ ...funnel, steps: [...funnel.steps, blankStep()] })}>
                  Add step
                </button>
              </div>
            </fieldset>
            <label className="na-check-row">
              <input type="checkbox" checked={funnel.strict} onChange={(e) => setFunnel({ ...funnel, strict: e.target.checked })} />
              <span>
                <strong>Strict order</strong>
                <span className="na-muted na-small"> Each step must come right after the one before: any other page or event in between ends the visit’s way through (reloading a page is fine).</span>
              </span>
            </label>
            <div className="na-actions">
              <button className="na-btn na-btn-primary" type="submit">
                Save funnel
              </button>
              <button className="na-btn" type="button" onClick={() => setFunnel(null)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div>
            <button className="na-btn" type="button" onClick={() => setFunnel({ name: '', strict: false, steps: [blankStep(), blankStep()] })}>
              New funnel
            </button>
          </div>
        )}
    </DialogShell>
  );
}
