import { useState } from 'react';
import { full, shortDate } from './format';

export function Sparkline({ values, height = 40 }: { values: number[]; height?: number }) {
  if (values.length < 2) return <svg className="na-spark" height={height} aria-hidden="true" />;
  const max = Math.max(1, ...values);
  const w = 200;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(height - 4 - (v / max) * (height - 8)).toFixed(1)}`);
  return (
    <svg className="na-spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" height={height} aria-hidden="true">
      <path d={`M${pts.join(' L')} L${w},${height} L0,${height} Z`} className="na-spark-area" />
      <path d={`M${pts.join(' L')}`} className="na-spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

interface Point {
  t: string;
  value: number;
}

function niceMax(v: number): number {
  if (v <= 5) return 5;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * mag >= v / 4) ?? 10;
  return Math.ceil(v / (step * mag)) * step * mag;
}

/** Visitors over time: line with soft fill, a y-axis with three ticks, and a hover readout. */
export function LineChart({ points, hourly, label, compare, compareLabel, interval, notes = [] }: { points: Point[]; hourly: boolean | 'minute'; label: string; compare?: Point[]; compareLabel?: string; interval?: string; notes?: { id: string; day: string; text: string }[] }) {
  const when = (t: string) => (interval === 'month' ? new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' }) : interval === 'week' ? 'Week of ' + shortDate(t, false) : shortDate(t, hourly));
  const [hover, setHover] = useState<number | null>(null);
  const W = 1000;
  const H = 240;
  const top = 12;
  const bottom = 24;
  const max = niceMax(Math.max(0, ...points.map((p) => p.value), ...(compare ?? []).map((p) => p.value)));
  const x = (i: number) => (points.length <= 1 ? W / 2 : (i / (points.length - 1)) * W);
  const y = (v: number) => top + (1 - v / max) * (H - top - bottom);
  const coords = points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`);
  const cmp = (compare ?? []).slice(0, points.length);
  const cmpCoords = cmp.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`);
  const ticks = [max, max / 2, 0];
  const labelEvery = Math.max(1, Math.ceil(points.length / 7));
  const total = points.reduce((s, p) => s + p.value, 0);
  // Each note sits on the point whose bucket holds its day (the last point starting on or before it).
  const noteAt = new Map<number, { id: string; day: string; text: string }[]>();
  if (hourly !== 'minute') {
    for (const n of notes) {
      let at = -1;
      points.forEach((p, i) => {
        if (p.t.slice(0, 10) <= n.day) at = i;
      });
      if (at >= 0 && (at < points.length - 1 || n.day >= points[points.length - 1].t.slice(0, 10))) noteAt.set(at, [...(noteAt.get(at) ?? []), n]);
    }
  }

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - box.left) / box.width;
    setHover(Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1)))));
  };

  return (
    <figure className="na-chart">
      <div className="na-chart-axis" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} style={{ top: `${(y(t) / H) * 100}%` }}>
            {full(Math.round(t))}
          </span>
        ))}
      </div>
      <div className="na-chart-plot">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${label}: ${full(total)} in total over ${points.length} ${interval === 'month' ? 'months' : interval === 'week' ? 'weeks' : hourly === 'minute' ? 'minutes' : hourly ? 'hours' : 'days'}`}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <line key={t} x1={0} x2={W} y1={y(t)} y2={y(t)} className={t === 0 ? 'na-chart-base' : 'na-chart-grid'} vectorEffect="non-scaling-stroke" />
          ))}
          {points.length > 1 && <path d={`M${coords.join(' L')} L${W},${y(0)} L0,${y(0)} Z`} className="na-chart-area" />}
          {cmpCoords.length > 1 && <path d={`M${cmpCoords.join(' L')}`} className="na-chart-compare" vectorEffect="non-scaling-stroke" />}
          {points.length > 1 && <path d={`M${coords.join(' L')}`} className="na-chart-line" vectorEffect="non-scaling-stroke" />}
          {[...noteAt.keys()].map((i) => (
            <line key={'nl' + i} x1={x(i)} x2={x(i)} y1={top} y2={y(0)} className="na-chart-note-line" vectorEffect="non-scaling-stroke" />
          ))}
          {hover !== null && (
            <line x1={x(hover)} x2={x(hover)} y1={top} y2={y(0)} className="na-chart-cursor" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        {[...noteAt.entries()].map(([i, list]) => (
          <button
            key={'n' + i}
            type="button"
            className="na-chart-note"
            style={{ left: `${(x(i) / W) * 100}%` }}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            aria-label={`Note on ${list[0].day}: ${list.map((n) => n.text).join('; ')}`}
          >
            <span aria-hidden="true">{list.length > 1 ? list.length : ''}</span>
          </button>
        ))}
        {hover !== null && points[hover] && (
          <div className="na-chart-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
            <strong>{full(points[hover].value)}</strong> {label.toLowerCase()}
            <span>{when(points[hover].t)}</span>
            {cmp[hover] && (
              <span className="na-chart-tip-cmp">
                {full(cmp[hover].value)} on {when(cmp[hover].t)}
                {compareLabel ? ` (${compareLabel})` : ''}
              </span>
            )}
            {(noteAt.get(hover) ?? []).map((n) => (
              <span key={n.id} className="na-chart-tip-note">
                {n.text}
              </span>
            ))}
          </div>
        )}
        <div className="na-chart-x" aria-hidden="true">
          {points.map((p, i) =>
            i % labelEvery === 0 ? (
              <span key={p.t} style={{ left: `${(x(i) / W) * 100}%` }}>
                {interval === 'week' ? shortDate(p.t, false) : when(p.t)}
              </span>
            ) : null,
          )}
        </div>
      </div>
    </figure>
  );
}
