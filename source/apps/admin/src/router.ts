import { startTransition, useEffect, useState } from 'react';

/** Tiny hash router: the app lives on one wp-admin URL, so screens are #/paths. */
export function useRoute(): string {
  const read = () => window.location.hash.replace(/^#/, '') || '/';
  const [route, setRoute] = useState(read);
  useEffect(() => {
    // A transition keeps the current screen up until the next one is ready (no loading flash).
    const onChange = () => startTransition(() => setRoute(read()));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export function href(path: string): string {
  return '#' + path;
}
