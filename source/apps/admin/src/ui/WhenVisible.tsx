import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Renders its children once they are about to scroll into view, so parts of a page lower down
 * (and the requests they make) wait until someone gets there. Printing and old browsers show
 * everything straight away.
 */
export function WhenVisible({ children, minHeight = 320 }: { children: ReactNode; minHeight?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (shown || !ref.current) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setShown(true), { rootMargin: '400px 0px' });
    io.observe(ref.current);
    const print = () => setShown(true);
    window.addEventListener('beforeprint', print);
    return () => {
      io.disconnect();
      window.removeEventListener('beforeprint', print);
    };
  }, [shown]);
  return shown ? <>{children}</> : <div ref={ref} style={{ minHeight }} aria-hidden="true" />;
}
