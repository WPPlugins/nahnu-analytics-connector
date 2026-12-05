import { useMemo } from 'react';

/** Lines that differ between two texts, for the approval view (small files: a plain LCS). */
export function lineDiff(a: string, b: string): { kind: ' ' | '+' | '-'; text: string }[] {
  const x = a.split('\n');
  const y = b.split('\n');
  if (x.length * y.length > 400_000) return [...x.map((text) => ({ kind: '-' as const, text })), ...y.map((text) => ({ kind: '+' as const, text }))];
  const m = x.length;
  const n = y.length;
  const t = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: { kind: ' ' | '+' | '-'; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (x[i] === y[j]) {
      out.push({ kind: ' ', text: x[i] });
      i++;
      j++;
    } else if (t[i + 1][j] >= t[i][j + 1]) out.push({ kind: '-', text: x[i++] });
    else out.push({ kind: '+', text: y[j++] });
  }
  while (i < m) out.push({ kind: '-', text: x[i++] });
  while (j < n) out.push({ kind: '+', text: y[j++] });
  return out;
}

export function Diff({ from, to }: { from: string; to: string }) {
  const lines = useMemo(() => lineDiff(from, to), [from, to]);
  const changed = lines.filter((l) => l.kind !== ' ').length;
  return (
    <>
      <p className="na-small na-muted">{changed ? `${lines.filter((l) => l.kind === '+').length} lines new or changed, ${lines.filter((l) => l.kind === '-').length} gone.` : 'No line differs.'}</p>
      <pre className="na-llms-pre na-llms-diff" tabIndex={0} aria-label="Changes against the live file">
        {lines.map((l, k) => (
          <span key={k} className={l.kind === '+' ? 'is-add' : l.kind === '-' ? 'is-del' : ''}>
            {(l.kind === ' ' ? '  ' : l.kind + ' ') + l.text + '\n'}
          </span>
        ))}
      </pre>
    </>
  );
}

