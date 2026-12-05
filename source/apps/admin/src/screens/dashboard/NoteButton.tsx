import { useState } from 'react';

/** "Add note": a day and a short line, shown on the chart. */
export function NoteButton({ onAdd }: { onAdd: (day: string, text: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState(() => new Date().toISOString().slice(0, 10));
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="na-note-add">
      <button type="button" className="na-btn na-btn-sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        + Note
      </button>
      {open && (
        <form
          className="na-popover"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            try {
              await onAdd(d, text.trim());
              setText('');
              setOpen(false);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="na-field">
            <label htmlFor="na-note-day">Day</label>
            <input id="na-note-day" type="date" value={d} onChange={(e) => setD(e.target.value)} required />
          </div>
          <div className="na-field">
            <label htmlFor="na-note-text">Note</label>
            <input id="na-note-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={140} placeholder="Launched the new menu" required autoFocus />
          </div>
          {error && <div className="na-field-error">{error}</div>}
          <div className="na-actions">
            <button className="na-btn na-btn-sm" type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className="na-btn na-btn-sm na-btn-primary" type="submit" disabled={busy || !text.trim()}>
              {busy ? 'Adding…' : 'Add note'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
