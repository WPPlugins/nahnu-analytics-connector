/* Settings › Site stats: shows which website a pasted connection code is for, before saving. */
(function () {
  var box = document.getElementById('nac-code');
  var out = document.getElementById('nac-code-check');
  var t = window.NahnuConnector || {};
  if (!box || !out) return;
  var initial = out.textContent;

  function read(code) {
    code = code.replace(/\s+/g, '');
    if (!code) return null;
    try {
      var json = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
      var data = JSON.parse(decodeURIComponent(escape(json)));
      if (data && data.v === 1 && data.s && data.k) return data;
    } catch (e) {
      /* not a code */
    }
    return false;
  }

  box.addEventListener('input', function () {
    var raw = box.value.trim();
    if (!raw) {
      out.textContent = initial;
      out.className = 'nac-hint';
      return;
    }
    if (/<script[^>]+data-k=/.test(raw)) {
      out.textContent = t.unnamed || 'Valid';
      out.className = 'nac-hint is-ok';
      return;
    }
    var data = read(raw);
    if (data) {
      var host = '';
      try {
        host = new URL(data.s).host;
      } catch (e) {
        /* ignore */
      }
      out.textContent = data.n ? (t.valid || 'Code for %s').replace('%s', data.n + (host ? ' (' + host + ')' : '')) : t.unnamed || 'Valid';
      out.className = 'nac-hint is-ok';
    } else {
      out.textContent = t.invalid || 'Not a connection code';
      out.className = 'nac-hint is-bad';
    }
  });
})();

/* Location check: what each source says about the person looking at this page. */
(function () {
  var btn = document.getElementById('nac-where-btn');
  var out = document.getElementById('nac-where-out');
  var t = window.NahnuConnector || {};
  if (!btn || !out || !t.where) return;

  function place(p) {
    if (!p) return '—';
    var parts = [];
    var city = (p.city || '').split('|').pop();
    var region = (p.region || '').split('|').pop();
    if (city) parts.push(city);
    if (region) parts.push(region);
    if (p.country) parts.push(p.country);
    return parts.length ? parts.join(', ') : '—';
  }
  function row(dl, label, value, strong) {
    var dt = document.createElement('dt');
    dt.textContent = label;
    var dd = document.createElement('dd');
    if (strong) {
      var b = document.createElement('strong');
      b.textContent = value;
      dd.appendChild(b);
    } else dd.textContent = value;
    dl.appendChild(dt);
    dl.appendChild(dd);
  }

  btn.addEventListener('click', function () {
    btn.disabled = true;
    out.textContent = '…';
    var tz = '';
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (e) {
      /* old browser */
    }
    // First the place ticket from the tracking domain, as the tracker script gets it: Cloudflare's
    // own place for this browser, which travels with the forwarded visit.
    var ticket = Promise.resolve('');
    var ticketWhy = t.ticket ? '' : 'this connection code is too old to know the tracking domain';
    if (t.ticket && window.fetch) {
      var ctl = window.AbortController ? new AbortController() : null;
      if (ctl) setTimeout(function () { ctl.abort(); }, 2500);
      ticket = fetch(t.ticket, { mode: 'cors', credentials: 'omit', signal: ctl ? ctl.signal : undefined })
        .then(function (r) {
          if (!r.ok) { ticketWhy = 'the tracking domain answered HTTP ' + r.status + ' (the platform may need its update)'; return ''; }
          return r.json().then(function (j) {
            if (j && typeof j.g === 'string') return j.g;
            ticketWhy = 'the tracking domain gave no place for this connection';
            return '';
          }, function () { ticketWhy = 'the tracking domain did not answer with a ticket (the platform may need its update)'; return ''; });
        })
        .catch(function (err) { ticketWhy = (err && err.name === 'AbortError') ? 'the tracking domain did not answer in time' : 'your browser could not reach the tracking domain (an ad blocker, or the domain is down)'; return ''; });
    }
    ticket
      .then(function (g) {
        // As the tracker sees this browser: its window width, and 1 (a desktop page with no window around it) or 2 (no languages).
        var bits = (window.outerWidth || window.innerWidth < 992 ? 0 : 1) | (navigator.languages && navigator.languages.length ? 0 : 2);
        return fetch(t.where, { method: 'POST', credentials: 'same-origin', headers: { 'X-WP-Nonce': t.nonce, 'Content-Type': 'application/json' }, body: JSON.stringify({ z: tz, g: g, w: window.innerWidth, b: bits }) });
      })
      .then(function (r) {
        return r.json();
      })
      .then(function (d) {
        out.textContent = '';
        var dl = document.createElement('dl');
        dl.className = 'nac-facts is-small nac-where-list';
        var e = d.edge || {};
        var site = d.site || {};
        var h = site.headers || {};
        var whyEl = null;
        // Is this browser counted at all? Signed-in roles first: for them the tracker is not even on the page.
        var rules = {
          'bot-name': 'its browser name looks like a bot',
          outdated: 'Outdated browsers: this browser is more than three years out of date',
          signals: 'Automated browser checks: this browser looks driven by a script',
          timezone: 'Time zone gives it away: the browser\u2019s time zone does not fit its address',
          datacenter: 'Data center addresses: this address belongs to a data center or hosting network',
          pattern: 'Scraper patterns',
          cloud: 'Cloud and server networks: this address is a hosting network',
          tor: 'Tor exit nodes'
        };
        var roles = site.skipRoles || [];
        if (roles.length) row(dl, 'Counted while signed in', 'No: you are signed in here as ' + roles.join(', ') + ', and Signed-in visitors on this page leaves those roles out. Signed out, or in a private window, the rules below apply.', true);
        if (e.leftOutBy) row(dl, 'Bot filtering', 'leaves this browser out. ' + (rules[e.leftOutBy] || e.leftOutBy) + '. The agency can change this in Settings \u203a Bot filtering.', true);
        else if (e.leftOutBy === '') row(dl, 'Bot filtering', 'no rule leaves this browser out' + (roles.length ? ' (once signed out)' : '') + '.', true);
        else if (e.version) row(dl, 'Bot filtering', 'unknown: the stats platform needs its update to tell (agency plugin \u203a Cloudflare \u203a Update platform)');
        if (e.recorded) row(dl, 'Recorded as', place(e.recorded), true);
        // Where the place came from. The stats service's Worker runs on Cloudflare, so Cloudflare's
        // place for the visitor's own connection reaches it through the browser (the place ticket)
        // whether or not this site is on Cloudflare.
        if (e.placeFrom) {
          var fromText = {
            ticket: 'the stats Worker on Cloudflare, through your browser (the place ticket). This works whether or not this site is on Cloudflare.',
            cloudflare: 'Cloudflare (the visit came straight from your browser)',
            proxy: 'this site, from the location headers in front of it',
            lookup: 'the address lookup (step 2 or 3 in the agency\u2019s Visitor location settings)',
            none: 'nowhere: this visit would be counted without a place'
          }[e.placeFrom] || e.placeFrom;
          row(dl, 'Place from', fromText);
          if (e.ticket === 'used-other-address') row(dl, 'Place ticket', 'used. Your browser reached the tracking domain from ' + (e.ticketIp || 'another address') + ' and this site from ' + (e.ip || '?') + ': normal on mobile networks, with IPv6, and behind privacy relays.');
          else if (e.ticket === 'rejected') row(dl, 'Place ticket', e.version ? 'your browser sent one, but it was not signed by this platform or is out of date: the lookup was used instead.' : 'your browser sent one, but the stats platform is older than 0.44 and refused it because this site forwarded a different address. Ask the agency to update the platform (agency plugin \u203a Cloudflare \u203a Update platform).');
          else if (e.ticket === 'none') row(dl, 'Place ticket', 'not sent: ' + (ticketWhy || 'your browser did not get one'));
        } else if (e.recorded) {
          row(dl, 'Place from', 'unknown: the stats platform needs its update (agency plugin \u203a Cloudflare \u203a Update platform)');
        }
        row(dl, 'Your address', (site.ip || '\u2014') + ' (' + (site.from || '') + ')');
        if (h['CF-IPCountry']) row(dl, 'Cloudflare in front of this site', place({ country: h['CF-IPCountry'], region: h['cf-region'] || '', city: h['cf-ipcity'] || '' }));
        if (e.database !== undefined) {
          var db = e.database;
          var src = db ? ({ maxmind: 'MaxMind database', freeipapi: 'freeipapi.com', ip2location: 'ip2location.io', cache: 'online service, cached' }[db.source] || 'lookup') : '';
          var extra = [];
          if (db && db.radius) extra.push('accurate to ' + db.radius + ' km');
          if (db && db.timeZone) extra.push('time zone ' + db.timeZone);
          var used = e.placeFrom === 'lookup' || !e.placeFrom;
          row(dl, 'Address lookup' + (src ? ' (' + src + ')' : '') + (used ? '' : ', for comparison'), db ? place(db) + (extra.length ? ' · ' + extra.join(', ') : '') : 'no answer (off, busy, or address unknown)');
          var rec = e.recorded || {};
          if (used && db && db.region && !rec.region) {
            var why = document.createElement('p');
            why.className = 'nac-hint';
            why.textContent = 'The lookup named a place, but the recorded visit has none: the stats service may need the platform update.';
            whyEl = why;
          }
        }
        if (e.online && e.online.last) {
          var o = e.online.last;
          var when = o.at ? new Date(o.at).toLocaleString() : '';
          row(dl, (o.host || 'Online lookup') + ', last answer', (o.result === 'answered' ? 'answered' : o.result === 'empty' ? 'no record for the address' : o.result === 'cached' ? 'answered (cached)' : o.result === 'rate-limited' ? 'over its free limit' : o.result) + (when ? ' · ' + when : ''));
        }
        if (e.network !== undefined) row(dl, 'Network', e.network ? 'AS' + e.network.asn + (e.network.hosting ? ' · a cloud or server network' + (e.network.filtered ? ': visits from here are not counted' : '') : ' · counted') : 'unknown (needs the ASN database, downloaded with the city database)');
        if (e.timeZone !== undefined) row(dl, 'Your browser\'s time zone', (e.timeZone || '—') + (e.timeZoneCountry ? ' (' + e.timeZoneCountry + ')' : ''));
        if (e.mode) row(dl, 'How the visit arrived', e.mode === 'signed' ? 'through this site (signed)' : e.mode);
        row(dl, 'Stats platform', e.version ? 'version ' + e.version : 'older than 0.45 (the agency should update it: agency plugin \u203a Cloudflare \u203a Update platform)');
        if (e.cloudflare && e.cloudflare.ip) row(dl, 'This server, as the tracking domain sees it', e.cloudflare.ip + ' · ' + place(e.cloudflare));
        out.appendChild(dl);
        if (whyEl) out.appendChild(whyEl);
        if (d.error) {
          var p = document.createElement('p');
          p.className = 'nac-hint is-error';
          p.textContent = d.error;
          out.appendChild(p);
        }
      })
      .catch(function (err) {
        out.textContent = String(err);
      })
      .finally(function () {
        btn.disabled = false;
      });
  });
})();

/* Stats from before: brings another plugin's stats in, one step at a time (each a short request). */
(function () {
  var box = document.getElementById('nac-history');
  if (!box) return;
  var run = box.querySelector('.nac-history-run');
  var bar = box.querySelector('.nac-history-bar');
  var text = document.getElementById('nac-history-text');
  var err = box.querySelector('.nac-history-error');
  var go = box.querySelector('.nac-history-go');
  var stop = box.querySelector('.nac-history-stop');
  var starts = box.querySelectorAll('.nac-history-start');
  var busy = false;
  var stopped = false;

  function ask(what, source) {
    var body = new URLSearchParams({ action: 'nahnu_analytics_connector_history', _ajax_nonce: box.getAttribute('data-nonce'), do: what });
    if (source) body.set('source', source);
    return fetch(box.getAttribute('data-url'), { method: 'POST', credentials: 'same-origin', body: body }).then(function (r) {
      return r.json().then(function (j) {
        if (!j || !j.success) throw new Error((j && j.data && j.data.message) || 'Error ' + r.status);
        return j.data;
      });
    });
  }

  function show(v) {
    run.hidden = v.state === 'none';
    bar.value = v.progress || 0;
    text.textContent = v.text || '';
    err.hidden = !v.error;
    err.textContent = v.error || '';
    go.hidden = !(v.state === 'error' || (v.state === 'running' && !busy));
    stop.hidden = v.state === 'done' || v.state === 'none';
    box.setAttribute('data-state', v.state);
    for (var i = 0; i < starts.length; i++) starts[i].disabled = busy;
  }

  function loop(first) {
    busy = true;
    stopped = false;
    show({ state: 'running', progress: bar.value, text: text.textContent });
    (first || ask('step'))
      .then(function (v) {
        if (stopped) return;
        busy = v.state === 'running';
        show(v);
        if (busy) loop();
      })
      .catch(function (e) {
        busy = false;
        show({ state: 'error', progress: bar.value, text: text.textContent, error: e.message });
      });
  }

  for (var i = 0; i < starts.length; i++) {
    starts[i].addEventListener('click', function (e) {
      if (busy) return;
      text.textContent = '';
      bar.value = 0;
      loop(ask('start', e.currentTarget.getAttribute('data-source')));
    });
  }
  go.addEventListener('click', function () {
    if (!busy) loop();
  });
  stop.addEventListener('click', function () {
    stopped = true;
    busy = false;
    ask('stop').then(show, function () {
      show({ state: 'none' });
    });
  });
})();
