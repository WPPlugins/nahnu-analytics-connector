/*
 * The script client websites load. It must stay small (< 2 KB gzipped) and must not contain
 * words ad blockers look for. The edge Worker swaps in three values when it serves the file:
 *   __R__  the receive path, e.g. /q/4hd8s
 *   __F__  the global function name for custom calls, e.g. nq
 *   __H__  the tracking domain, e.g. cdn.example.net
 *
 * Request body keys are single letters:
 *   k site key · n kind · u page URL · r referrer · w viewport width · z time zone
 *   b what an automated browser gives away (bits, sent only when there is one: see below)
 *   c name or link · p properties · m money {a, c} · d max scroll % · e seconds on screen since
 *   the last report (older scripts sent t, the running total)
 *   g place ticket (proxied only): the edge's own answer to "where is this browser", signed,
 *     fetched once per session from the tracking domain so forwarded visits get the same place
 *     a direct visit would
 * Script tag options: data-e send to this address instead (a first-party proxy on the site itself) ·
 * data-h="1" count #hash routes as pages · data-m="1" manual views only, via fn('view') ·
 * data-x="/admin*,/draft/*" pages never counted · data-p-<name>="value" a property on every pageview.
 * Tagged events: data-k-event="Signup" (with data-k-p-<name>="value") or the classes
 * k-event-name=Signup and k-event-<name>=value on a link, button or form.
 * Kinds: v view · x leave · o outbound link · f file download · s form sent · c custom
 */

type Payload = Record<string, unknown>;
type Money = { a?: number; c?: string; amount?: number; currency?: string };
type CallOptions = { p?: Record<string, string>; props?: Record<string, string>; m?: Money; revenue?: Money };

((w: Window & Record<string, unknown>, d: Document) => {
  const me = d.currentScript as HTMLScriptElement | null;
  const at = (n: string) => me?.getAttribute('data-' + n);
  const key = at('k');
  if (!me || !key) return;
  const L = w.location;

  const via = at('e');
  const target = via ? new URL(via, L.href).href : new URL(me.src).origin + '__R__';
  let zone = '';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    /* older browsers */
  }
  // What an automated browser shows even when it hides that it is one (Settings › Bot filtering),
  // weighed by the platform so one weak sign alone never counts: 1 a desktop-sized page with no
  // browser window around it, 2 no languages. The rest (its engine against its name, the headers every
  // browser sends) the platform reads from the request itself, at no cost here.
  const nv = w.navigator;
  const bits = (w.outerWidth || w.innerWidth < 992 ? 0 : 1) | (nv.languages?.length ? 0 : 2);
  // Through a proxy the edge never sees this browser: ask it once where it is, keep the answer
  // for the session, and send it with each visit. Blocked or slow? Visits still count.
  let ticket = '';
  let asking: Promise<void> | null = null;
  const home = '__H__';
  if (via) {
    try {
      ticket = w.sessionStorage.getItem('_k_g') || '';
    } catch {
      /* no storage */
    }
    if (!ticket && home && home.indexOf('_')) {
      asking = fetch('https://' + home + '__R__?where', { signal: AbortSignal.timeout?.(1500) })
        .then((r) => r.json())
        .then((j: { g?: string }) => {
          if (j && typeof j.g === 'string') {
            ticket = j.g;
            try {
              w.sessionStorage.setItem('_k_g', ticket);
            } catch {
              /* no storage */
            }
          }
        })
        .catch(() => undefined);
    }
  }
  const fnName = '__F__';
  const allowLocal = at('l') == '1';
  const hashMode = at('h') == '1';
  const manual = at('m') == '1';
  const skip = (at('x') || '')
    .trim()
    .split(/\s*,\s*/)
    .filter(Boolean)
    .map((x) => new RegExp('^' + x.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'));
  const pageProps: Record<string, string> = {};
  let hasPageProps = 0;
  for (const a of me.attributes as unknown as Iterable<Attr>) if (!a.name.indexOf('data-p-')) (pageProps[a.name.slice(7)] = a.value), (hasPageProps = 1);

  const sb = 'send' + w.atob('QmVhY29u');
  let lastUrl = '';
  let maxScroll = 0;
  let shownAt = 0;
  let engagedMs = 0;
  let leaveSent = 0;
  let addon = 0;

  const optedOut = (): boolean => {
    try {
      return w.localStorage.getItem('_k_off') == '1';
    } catch {
      return false;
    }
  };

  const send = (kind: string, extra?: Payload): void => {
    if (nv.webdriver || optedOut()) return;
    if (!allowLocal && /^(localhost|127\.|\[::1\]$)/.test(L.hostname)) return;
    const path = L.pathname + (hashMode ? L.hash : '');
    // Excluded pages: no views (or leave events) there; custom events still count, as in Plausible.
    // Excluded pages: nothing from them but custom events, outbound links, downloads and forms (as in Plausible).
    if ('cofs'.indexOf(kind) < 0) for (const re of skip) if (re.test(path)) return;
    const body: Payload = { k: key, n: kind, u: L.href, r: d.referrer || '', w: w.innerWidth };
    if (hashMode) body.h = 1;
    if (kind == 'v' && hasPageProps) body.p = pageProps;
    if (zone) body.z = zone;
    if (bits) body.b = bits;
    if (extra) for (const name in extra) if (extra[name] !== undefined) body[name] = extra[name];
    const post = (): void => {
      if (ticket) body.g = ticket;
      const json = JSON.stringify(body);
      // Leaving: through a proxy on the page's own site (data-e), the beacon, which browsers deliver
      // even as the page closes. To another site, the keepalive fetch below: blockers' privacy lists
      // drop every beacon to another site while the browser still reports it as sent.
      // (Its name is spelled at run time: the word is on ad blockers' lists.)
      if (kind == 'x' && via && (nv as unknown as Record<string, (u: string, b: string) => boolean>)[sb]?.(target, json)) return;
      try {
        fetch(target, {
          method: 'POST',
          body: json,
          // A string body goes as text/plain: a simple request, with no CORS preflight.
          keepalive: true,
        })
          // A site with extra features turned on answers a page view with the address of its add-on.
          .then((r) => r.text())
          .then((t) => {
            // Only a web address: never load whatever a proxy in between answers.
            if (!addon && !t.indexOf('http')) {
              addon = 1;
              const s = d.createElement('script');
              s.src = t;
              d.head.appendChild(s);
            }
          })
          .catch(() => undefined);
      } catch {
        /* never break the host page */
      }
    };
    // The first view waits (at most 1.5 s) for the place answer; leave events never wait.
    if (asking && kind != 'x') {
      const p = asking;
      asking = null;
      p.then(post, post);
    } else post();
  };

  const measureScroll = (): void => {
    const el = d.documentElement;
    const total = Math.max(el.scrollHeight, d.body?.scrollHeight | 0);
    const seen = w.scrollY + w.innerHeight;
    const pct = total > 0 ? Math.min(100, Math.round((seen / total) * 100)) : 100;
    if (pct > maxScroll) maxScroll = pct;
  };

  const sendLeave = (): void => {
    if (leaveSent || !lastUrl) return;
    // Time since the page was last shown. (When the tab is hidden the page already says hidden, so
    // that is no test: shownAt is 0 while it is hidden.)
    if (shownAt) engagedMs += Date.now() - shownAt;
    shownAt = 0;
    leaveSent = 1;
    // Report the page being left, which in a single-page app is no longer location.href, and only
    // the seconds since the last report: coming back to the tab and leaving again adds the rest.
    send('x', { u: lastUrl, d: maxScroll, e: Math.round(engagedMs / 1000) });
    engagedMs = 0;
  };

  // A new page: the last one is left, and its scroll and time start again.
  const start = (u: string): void => {
    if (lastUrl) sendLeave();
    lastUrl = u;
    maxScroll = engagedMs = 0;
    // A page opened in a background tab starts counting when it is shown.
    shownAt = d.hidden ? 0 : Date.now();
    leaveSent = 0;
  };

  const view = (): void => {
    if (L.href === lastUrl) return;
    // Without hash mode, a change of #fragment alone is the same page.
    if (!hashMode && lastUrl && lastUrl.split('#')[0] == L.href.split('#')[0]) return;
    start(L.href);
    measureScroll();
    send('v');
  };

  // Single-page apps: count each history change as a new view.
  if (!manual) {
    const push = w.history.pushState;
    w.history.pushState = function (this: History, ...args: Parameters<History['pushState']>) {
      push.apply(this, args);
      setTimeout(view);
    };
    w.addEventListener('popstate', view);
    if (hashMode) w.addEventListener('hashchange', view);
  }

  w.addEventListener('scroll', measureScroll, { passive: true });
  // Some browsers close a page without hiding it first: pagehide is the last chance.
  w.addEventListener('pagehide', sendLeave);
  d.addEventListener('visibilitychange', () => {
    if (d.hidden) {
      sendLeave();
    } else {
      shownAt = Date.now();
      leaveSent = 0;
    }
  });

  // Tagged elements: a name and properties from data-k-* attributes or k-event-* classes.
  const tagged = (el: Element | null): [string, Record<string, string>] | null => {
    const t = el?.closest?.('[data-k-event],[class*="k-event-name="]');
    if (!t) return null;
    const props: Record<string, string> = {};
    let name = t.getAttribute('data-k-event') || '';
    for (const a of t.attributes as unknown as Iterable<Attr>) if (!a.name.indexOf('data-k-p-')) props[a.name.slice(9)] = a.value;
    for (const c of t.classList as unknown as Iterable<string>) {
      const m = /^k-event-([^=]+)=(.+)$/.exec(c);
      if (!m) continue;
      const v = m[2].replace(/\+/g, ' ');
      if (m[1] == 'name') name = name || v;
      else props[m[1]] = v;
    }
    return name ? [name, props] : null;
  };

  d.addEventListener(
    'click',
    (e) => {
      const el = e.target as Element | null;
      const tag = tagged(el);
      if (tag && !el?.closest?.('form')) send('c', { c: tag[0].slice(0, 120), p: tag[1] });
      const a = el?.closest?.('a[href]') as HTMLAnchorElement | null | undefined;
      if (!a) return;
      let url: URL;
      try {
        url = new URL(a.href, L.href);
      } catch {
        return;
      }
      if (/^https?:$/.test(url.protocol) && url.host !== L.host) {
        send('o', { c: url.href });
      } else if (/\.(pdf|zip|docx?|xlsx?|pptx?|csv|txt|rtf|epub|mp[34]|mov|dmg|exe|msi|apk|rar|7z|gz)$/i.test(url.pathname)) {
        send('f', { c: url.href });
      }
    },
    true,
  );

  d.addEventListener(
    'submit',
    (e) => {
      const f = e.target as HTMLFormElement | null;
      if (!f || f.tagName != 'FORM' || f.hasAttribute('data-k-skip')) return;
      const tag = tagged(f);
      if (tag) send('c', { c: tag[0].slice(0, 120), p: tag[1] });
      send('s', { c: f.getAttribute('id') || f.getAttribute('name') || f.getAttribute('action') || '' });
    },
    true,
  );

  // Custom calls: nq('Signup', { p: { plan: 'pro' }, m: { a: 49, c: 'USD' } }).
  const before = w[fnName] as { q?: unknown[][] } | undefined;
  const queued = (before?.q || []) as [string, CallOptions?][];
  const call = (name: string, o: CallOptions & { u?: string } = {}): void => {
    // Manual views: fn('view') or fn('view', { u: 'https://…/virtual/page' }).
    if (name == 'view') {
      start(o.u || L.href);
      send('v', o.u ? { u: o.u } : undefined);
      return;
    }
    const money = o.m || o.revenue;
    send('c', {
      c: String(name).slice(0, 120),
      p: o.p || o.props,
      m: money ? { a: Number(money.a ?? money.amount), c: String(money.c || money.currency || '').toUpperCase() } : undefined,
    });
  };
  w[fnName] = call;
  // For the add-on: send any kind of hit the same way.
  (call as unknown as Record<string, unknown>).s = send;
  for (const args of queued) call(args[0], args[1]);

  if (!manual) view();
})(window as unknown as Window & Record<string, unknown>, document);
