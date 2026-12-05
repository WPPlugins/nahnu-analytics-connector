import type { ReactNode, RefObject } from 'react';

/**
 * The same settings either in a dialog (opened from a button on the dashboard) or inline as a card
 * on the site's settings page.
 */
export function DialogShell(props: {
  inline?: boolean;
  dialog: RefObject<HTMLDialogElement | null>;
  id: string;
  title: ReactNode;
  inlineTitle?: ReactNode;
  wide?: boolean;
  trigger: ReactNode;
  children: ReactNode;
}) {
  if (props.inline) {
    return (
      <section className="na-card na-panel" aria-labelledby={props.id}>
        <h2 id={props.id}>{props.inlineTitle ?? props.title}</h2>
        {props.children}
      </section>
    );
  }
  return (
    <>
      {props.trigger}
      <dialog ref={props.dialog} className={'na-dialog' + (props.wide ? ' na-dialog-wide' : '')} aria-labelledby={props.id}>
        <div className="na-dialog-head">
          <h2 id={props.id}>{props.title}</h2>
          <button className="na-btn na-btn-icon" type="button" onClick={() => props.dialog.current?.close()} aria-label="Close">
            ×
          </button>
        </div>
        {props.children}
      </dialog>
    </>
  );
}
