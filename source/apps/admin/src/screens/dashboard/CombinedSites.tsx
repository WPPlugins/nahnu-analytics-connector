import type { CombinedSiteRow } from '../../types';
import { full, money } from '../../ui/format';

// A combined view's own card: each website in the view with its share of the visitors, linked to
// its own dashboard.

export function CombinedSitesCard({ sites, currency, link }: { sites: CombinedSiteRow[]; currency?: string; link?: (id: string) => string }) {
  const total = sites.reduce((t, s) => t + s.visitors, 0);
  const sales = sites.some((s) => s.revenue > 0);
  return (
    <section className="na-card" aria-labelledby="na-combined-sites">
      <div className="na-card-head">
        <h2 id="na-combined-sites">Websites in this view</h2>
        <span className="na-muted na-small">{sites.length} websites</span>
      </div>
      <div className="na-table-wrap">
        <table className="na-table na-combined-table">
          <thead>
            <tr>
              <th scope="col">Website</th>
              <th scope="col" className="na-num">Visitors</th>
              <th scope="col" className="na-num">Share</th>
              <th scope="col" className="na-num">Visits</th>
              <th scope="col" className="na-num">Pageviews</th>
              {sales && <th scope="col" className="na-num">Revenue</th>}
            </tr>
          </thead>
          <tbody>
            {sites.map((s) => {
              const share = total ? Math.round((s.visitors / total) * 1000) / 10 : 0;
              return (
                <tr key={s.id}>
                  <th scope="row">
                    {link ? <a href={link(s.id)}>{s.name}</a> : s.name}
                    {s.domain && <span className="na-muted na-small"> {s.domain}</span>}
                  </th>
                  <td className="na-num">{full(s.visitors)}</td>
                  <td className="na-num">
                    <span className="na-share-cell">
                      <span className="na-share-bar" style={{ width: `${Math.max(2, share)}%` }} aria-hidden="true" />
                      {share}%
                    </span>
                  </td>
                  <td className="na-num">{full(s.visits)}</td>
                  <td className="na-num">{full(s.pageviews)}</td>
                  {sales && <td className="na-num">{s.revenue ? money(s.revenue, s.currency || currency || 'USD') : '—'}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="na-muted na-small">Someone who visits two of these websites counts as a visitor on each, so the total can be a little more than the number of people.</p>
    </section>
  );
}
