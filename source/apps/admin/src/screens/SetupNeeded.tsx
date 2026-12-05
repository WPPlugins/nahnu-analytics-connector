import { href } from '../router';

/** Shown in place of data screens until the Cloudflare side is ready. */
export function SetupNeeded({ message }: { message: string }) {
  const needsSetup = /setup/i.test(message);
  const update = /database update/i.test(message);
  return (
    <section className="na-card na-empty">
      <h2>{update ? 'One more step after the update' : needsSetup ? 'Finish Cloudflare setup first' : 'Could not load this page'}</h2>
      <p className="na-muted">{message}</p>
      {needsSetup && (
        <a className="na-btn na-btn-primary" href={href('/setup')}>
          {update ? 'Open Cloudflare and run setup' : 'Open Cloudflare setup'}
        </a>
      )}
    </section>
  );
}
