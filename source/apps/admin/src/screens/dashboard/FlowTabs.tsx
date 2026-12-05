import type { CrossInfo } from '../../types';
import { full } from '../../ui/format';

// The "This website / Linked websites" switch on Explore, Journeys and Funnels. Linked websites
// follow each person across the websites linked to this one, on the same day (no cookies).

export type Flow = 'site' | 'linked';

export function FlowTabs({ id, value, onChange }: { id: string; value: Flow; onChange: (f: Flow) => void }) {
  const tabs: [Flow, string][] = [
    ['site', 'This website'],
    ['linked', 'Linked websites'],
  ];
  return (
    <div className="na-segmented na-flow-tabs" role="group" aria-label="Which websites">
      {tabs.map(([k, label]) => (
        <button key={k} type="button" id={`${id}-tab-${k}`} aria-pressed={value === k} className={value === k ? 'is-on' : ''} onClick={() => onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Who the linked view counts, in one line. */
export function FlowNote({ info }: { info: CrossInfo | null }) {
  if (!info) return null;
  const others = info.sites.slice(1).map((s) => s.host || s.name);
  return (
    <p className="na-muted na-small na-flow-note">
      {info.sites.length < 2
        ? 'No linked websites to follow visitors to.'
        : `${full(info.people)} people visited this website; ${info.crossedShare}% (${full(info.crossed)}) also went to ${others.join(', ')} the same day. Pages show their website.`}
    </p>
  );
}

/** A page across linked websites ("shop.example.com/cart"): the website quieter than the page. */
export function HostedPage({ v }: { v: string }) {
  if (v.startsWith('/') || v.startsWith('(')) return <>{v}</>;
  const i = v.indexOf('/');
  if (i < 0) return <>{v}</>;
  return (
    <>
      <span className="na-flow-host">{v.slice(0, i)}</span>
      {v.slice(i)}
    </>
  );
}
