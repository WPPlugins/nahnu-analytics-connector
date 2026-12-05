// CSV exports of dashboard reports: file names, headers and how each row is written.

import { FILTER_LABELS } from '../../types';
import { placeLabel } from '../../ui/places';

const isPlace = (d: string): d is 'country' | 'region' | 'city' => d === 'country' || d === 'region' || d === 'city';
const placeText = (dim: string, v: string) => (isPlace(dim) ? placeLabel(dim, v).title : v);

type Row = Record<string, unknown>;
export const EXPORTS: Record<string, { file: string; header: string[]; row: (r: Row) => (string | number | null)[] }> = {
  timeseries: {
    file: 'visitors-over-time',
    header: ['Time', 'Visitors', 'Visits', 'Pageviews'],
    row: (r) => [String(r.t).replace('T', ' ').slice(0, 16), r.visitors as number, r.visits as number, r.pageviews as number],
  },
  pages: {
    file: 'pages',
    header: ['Page', 'Visitors', 'Pageviews', 'Scroll depth %', 'Time on page (s)'],
    row: (r) => [r.name as string, r.visitors as number, r.views as number, r.scroll as number | null, r.timeOnPage as number | null],
  },
  events: {
    file: 'goals',
    header: ['Goal', 'Type', 'Visitors', 'Total', 'Revenue'],
    row: (r) => [r.name as string, r.kind as string, r.visitors as number, r.total as number, r.revenue as number],
  },
};
export const dimExport = (dim: string) => ({
  file: dim,
  header: [FILTER_LABELS[dim] ?? (dim === 'ai' ? 'AI assistant' : dim), 'Visitors', 'Visits'],
  row: (r: Row) => [placeText(dim, r.name as string), r.visitors as number, r.visits as number],
});
