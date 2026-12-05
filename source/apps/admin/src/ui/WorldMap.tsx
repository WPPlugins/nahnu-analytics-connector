import { useEffect, useMemo, useState } from 'react';
import { country, num } from './format';

type Shapes = typeof import('./worldmap');
let shapes: Shapes | null = null;
/** The country shapes (about 40 KB) are a separate file, fetched the first time a map is shown. */
const loadShapes = () => import('./worldmap').then((m) => (shapes = m));
/** Starts fetching the map's shapes (a dashboard does, while its numbers load, so the map never waits for them). */
export const warmWorldMap = (): void => void loadShapes().catch(() => undefined);

/** Visitors by country on a world map. Click a country to filter; the Countries tab lists the same. */
export function WorldMap({ rows, onPick }: { rows: { name: string; visitors: number }[]; onPick?: (cc: string, name: string) => void }) {
  const [hover, setHover] = useState<{ cc: string; x: number; y: number } | null>(null);
  const [map, setMap] = useState<Shapes | null>(shapes);
  useEffect(() => {
    if (!map) void loadShapes().then(setMap);
  }, []);
  const by = useMemo(() => new Map(rows.map((r) => [r.name, r.visitors])), [rows]);
  const max = Math.max(1, ...rows.map((r) => r.visitors));
  const top = rows
    .slice(0, 3)
    .map((r) => `${country(r.name)} ${num(r.visitors)}`)
    .join(', ');
  // Square-root scale so one big country does not wash out the rest.
  const shade = (v: number) => (v > 0 ? 0.18 + 0.82 * Math.sqrt(v / max) : 0);

  if (!map) return <div className="na-map na-map-loading" aria-hidden="true" />;
  const { COUNTRY_PATHS, MAP_H, MAP_W } = map;
  return (
    <figure className="na-map">
      <svg
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        role="img"
        aria-label={rows.length ? `Visitors by country. Most: ${top}.` : 'Visitors by country: none in this period.'}
        onMouseLeave={() => setHover(null)}
      >
        {Object.entries(COUNTRY_PATHS).map(([cc, d]) => {
          const v = by.get(cc) ?? 0;
          return (
            <path
              key={cc}
              d={d}
              className={'na-map-land' + (v ? ' has-visits' : '') + (hover?.cc === cc ? ' is-hover' : '')}
              style={v ? { fillOpacity: shade(v) } : undefined}
              onMouseMove={(e) => {
                const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setHover({ cc, x: ((e.clientX - box.left) / box.width) * 100, y: ((e.clientY - box.top) / box.height) * 100 });
              }}
              onClick={() => v && onPick?.(cc, country(cc))}
            />
          );
        })}
      </svg>
      {hover && (
        <div className="na-map-tip" style={{ left: `${hover.x}%`, top: `${hover.y}%` }} aria-hidden="true">
          <strong>{country(hover.cc)}</strong>
          <span>
            {num(by.get(hover.cc) ?? 0)} {(by.get(hover.cc) ?? 0) === 1 ? 'visitor' : 'visitors'}
          </span>
        </div>
      )}
    </figure>
  );
}
