/*
 * Makana booking components, v1. One script for every site.
 *
 *   <script src="https://…/v1/embed.js" data-account="your-handle" async></script>
 *   <makana-calendar tour="sunset-sail"></makana-calendar>   live dates, times and prices, with a button into checkout
 *   <makana-book tour="sunset-sail">Book now</makana-book>    a button that opens the booking flow in an overlay
 *
 * Makana-hosted sites load it with ?account=…&site=… so bookings are credited to the site. On any other site the
 * components only load where the business allows them (Websites → Embeds → Allowed sites, #19); elsewhere they hide.
 * Attributes: tour (id or slug), account and site (override the script's), label, prices="false", seats="false".
 * Colours come from the page: --mk-accent, --mk-accent-text, --mk-text, --mk-muted, --mk-line, --mk-bg, --mk-radius,
 * falling back to a Makana theme's --button, --button-text, --text, --muted, --line, --bg and --radius.
 * A placed order sends a purchase event to the page's GA4 (gtag) and Meta pixel (fbq), if it has them (trackPurchase),
 * and dispatches makana:booked.
 */
(() => {
  'use strict';
  if (typeof customElements === 'undefined' || customElements.get('makana-calendar')) return;

  /* ---------- configuration from the script tag ---------- */

  const tag = document.currentScript || [...document.querySelectorAll('script[src]')].find((s) => /\/embed\.js(\?|$)|\/v1\.js(\?|$)/.test(s.src));
  const srcUrl = new URL(tag ? tag.src : location.href, location.href);
  const API = srcUrl.href.replace(/\/v1\/embed\.js.*$/, '').replace(/\/v1\.js.*$/, '') || srcUrl.origin;
  const CONFIG = {
    account: (tag && tag.dataset.account) || srcUrl.searchParams.get('account') || '',
    site: (tag && tag.dataset.site) || srcUrl.searchParams.get('site') || '',
    preview: srcUrl.searchParams.get('preview') === '1' || !!(tag && tag.dataset.preview)
  };

  /* ---------- helpers ---------- */

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pad = (n) => String(n).padStart(2, '0');
  const parseDay = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const keyOf = (dt) => `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  const addDays = (k, n) => { const d = parseDay(k); d.setUTCDate(d.getUTCDate() + n); return keyOf(d); };
  const dow = (k) => parseDay(k).getUTCDay();
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOWS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const fmtDay = (k) => { const d = parseDay(k); return `${DOWS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  const time12 = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`; };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const money = (cents, cur, loc) => {
    try {
      return new Intl.NumberFormat(loc || 'en-US', { style: 'currency', currency: cur || 'USD', minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(cents / 100);
    } catch (e) {
      return `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
    }
  };

  async function call(method, path, body) {
    const res = await fetch(`${API}${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'omit' });
    const json = res.status === 204 ? {} : await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error((json.error && json.error.message) || 'Something went wrong. Try again in a moment.');
      err.status = res.status;
      err.details = json.error && json.error.details;
      throw err;
    }
    return json;
  }

  /**
   * The purchase event for the page's own analytics (#17): GA4 through gtag() and Meta through fbq(), whichever the
   * page has. Makana-hosted sites load both from the IDs in the site's Overview tab; any other site that has its own
   * GA4 or pixel gets the same events. Value is the order total the guest agreed to (tax and fees included, tax also
   * given on its own for GA4), in the account's currency, even when only a deposit or nothing was charged now. The
   * order number goes in as GA4's transaction_id and in Meta's eventID, which they use to drop duplicates. Sent once,
   * when the order is placed; previews never get this far. Tag Manager users can listen for makana:booked instead.
   */
  function trackPurchase(order, tour, guests) {
    const currency = order.currency || 'USD';
    const value = order.total / 100;
    const net = (order.total - (order.tax || 0)) / 100;
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'purchase', {
          transaction_id: String(order.number), value, currency, tax: (order.tax || 0) / 100,
          items: [{ item_id: tour.slug || tour.id, item_name: tour.name, quantity: guests || 1, price: Math.round((net / (guests || 1)) * 100) / 100 }]
        });
      }
    } catch (e) { /* analytics must never break a booking */ }
    try {
      if (typeof window.fbq === 'function') {
        window.fbq('track', 'Purchase', { value, currency, content_ids: [tour.slug || tour.id], content_name: tour.name, content_type: 'product', num_items: guests || 1 }, { eventID: `makana-${order.number}` });
      }
    } catch (e) { /* analytics must never break a booking */ }
  }

  /**
   * The business hasn't allowed its components on this site (#19; Websites → Embeds → Allowed sites; the check is
   * embedAccess in routes/book.ts). The component hides itself, so guests see nothing broken, and the reason goes to
   * the console once for whoever is setting the site up.
   */
  let warned = false;
  function refused(el, e) {
    if (!(e && e.status === 403 && e.details && e.details.reason === 'not-allowed')) return false;
    el.hidden = true;
    el.style.display = 'none';
    if (!warned) {
      warned = true;
      console.warn(`Makana: ${e.message}`);
    }
    return true;
  }

  const cfgOf = (el) => ({ account: el.getAttribute('account') || CONFIG.account, site: el.getAttribute('site') || CONFIG.site, tour: el.getAttribute('tour') || '' });
  const qs = (o) => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

  const tours = new Map();
  /** Tour details, fetched once per page. */
  function loadTour(cfg) {
    const key = `${cfg.account}/${cfg.tour}/${cfg.site}`;
    if (!tours.has(key)) {
      const p = call('GET', `/v1/book/${encodeURIComponent(cfg.account)}/tours/${encodeURIComponent(cfg.tour)}?${qs({ site: cfg.site })}`);
      p.catch(() => tours.delete(key));
      tours.set(key, p);
    }
    return tours.get(key);
  }
  const loadSessions = (cfg, from, days) => call('GET', `/v1/book/${encodeURIComponent(cfg.account)}/tours/${encodeURIComponent(cfg.tour)}/sessions?${qs({ site: cfg.site, from, days })}`);

  /* ---------- styles ---------- */

  const BASE = `
    :host { --a: var(--mk-accent, var(--button, #27272a)); --at: var(--mk-accent-text, var(--button-text, #fff)); --tx: var(--mk-text, var(--text, #18181b));
      --mu: var(--mk-muted, var(--muted, #6b6b74)); --ln: var(--mk-line, var(--line, #e4e4e7)); --bg: var(--mk-bg, var(--bg, #fff)); --rad: var(--mk-radius, var(--radius, 10px));
      display: block; color: var(--tx); font: inherit; line-height: 1.45; text-align: left; }
    *, *::before, *::after { box-sizing: border-box; }
    button { font: inherit; color: inherit; cursor: pointer; }
    button:disabled { cursor: default; }
    :focus-visible { outline: 2px solid var(--a); outline-offset: 2px; }
    .go { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 46px; padding: 0 18px; border: 0; border-radius: var(--rad); background: var(--a); color: var(--at); font-weight: 700; font-size: 15px; text-decoration: none; transition: filter .15s; }
    .go:hover:not(:disabled) { filter: brightness(1.08); }
    .go:disabled { opacity: .55; }
    .ghost { border: 0; background: none; padding: 4px 6px; border-radius: 8px; color: var(--mu); font-weight: 600; font-size: 13.5px; }
    .ghost:hover { color: var(--tx); background: color-mix(in oklab, var(--tx) 6%, transparent); }
    .muted { color: var(--mu); }
    .err { color: #b91c1c; font-size: 13.5px; }
    .pr { font-size: 26px; font-weight: 800; line-height: 1.1; letter-spacing: -.01em; }
    .pr small { font-size: 14px; font-weight: 500; color: var(--mu); letter-spacing: 0; }
    .nav { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 14px; font-weight: 700; }
    .nav button { width: 32px; height: 32px; border-radius: 50%; border: 0; background: color-mix(in oklab, var(--tx) 6%, transparent); font-size: 18px; line-height: 1; }
    .nav button:disabled { opacity: .35; }
    .cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; text-align: center; font-size: 13px; }
    .cal .h { font-size: 11.5px; font-weight: 600; color: var(--mu); padding: 0; }
    .cal button { border: 0; padding: 6px 0 4px; border-radius: 8px; background: color-mix(in oklab, var(--tx) 5%, transparent); display: grid; line-height: 1.2; font-size: 13px; min-height: 40px; align-content: center; }
    .cal button:hover:not(:disabled):not(.on) { background: color-mix(in oklab, var(--tx) 10%, transparent); }
    .cal button small { font-size: 10.5px; opacity: .75; }
    .cal button.x { background: none; color: var(--mu); text-decoration: line-through; }
    .cal button.past { background: none; color: color-mix(in oklab, var(--mu) 55%, transparent); text-decoration: none; }
    .cal button.on { background: var(--a); color: var(--at); }
    .times { display: flex; flex-wrap: wrap; gap: 6px; }
    .times button { flex: 1 1 0; min-width: 84px; border: 1px solid var(--ln); background: none; border-radius: 9px; padding: 7px 6px; font-size: 13px; display: grid; line-height: 1.25; }
    .times button small { font-size: 11px; color: var(--mu); }
    .times button.on { border-color: var(--a); box-shadow: inset 0 0 0 1px var(--a); font-weight: 700; }
    .times button:disabled { opacity: .45; text-decoration: line-through; }
    .seats { display: flex; justify-content: space-between; gap: 8px; font-size: 14px; padding: 10px 12px; border-radius: var(--rad); box-shadow: inset 0 0 0 1px var(--ln); }
    .seats b { color: #b45309; }
    .seats b.ok { color: var(--mu); font-weight: 500; }
    .fine { text-align: center; color: var(--mu); font-size: 12.5px; }
    .skel { height: 14px; border-radius: 6px; background: color-mix(in oklab, var(--tx) 7%, transparent); }
    .empty { padding: 14px; text-align: center; border-radius: var(--rad); box-shadow: inset 0 0 0 1px var(--ln); color: var(--mu); font-size: 14px; }
  `;

  /* ---------- the two-week date strip shared by the calendar and the overlay ---------- */

  /**
   * Draws dates, times and seats into `box` and calls onPick(date, time). `state` keeps the page start,
   * the sessions loaded and the choice, so redraws are cheap.
   */
  function dateStrip(box, cfg, info, state, opts) {
    const cur = info.account.currency;
    const loc = info.account.locale;
    const today = info.today;
    if (!state.start) state.start = addDays(today, -dow(today));
    const draw = () => {
      const days = Array.from({ length: 14 }, (_, i) => addDays(state.start, i));
      const by = new Map();
      for (const s of state.sessions || []) {
        if (!by.has(s.date)) by.set(s.date, []);
        by.get(s.date).push(s);
      }
      const end = addDays(state.start, 13);
      const label = parseDay(state.start).getUTCMonth() === parseDay(end).getUTCMonth()
        ? `${MONTHS[parseDay(state.start).getUTCMonth()]} ${parseDay(state.start).getUTCDate()} – ${parseDay(end).getUTCDate()}`
        : `${MONTHS[parseDay(state.start).getUTCMonth()]} ${parseDay(state.start).getUTCDate()} – ${MONTHS[parseDay(end).getUTCMonth()]} ${parseDay(end).getUTCDate()}`;
      const canBack = state.start > addDays(today, -dow(today));
      const canNext = state.last ? addDays(state.start, 14) <= state.last : true;
      const cells = days.map((d) => {
        const list = by.get(d) || [];
        const open = list.filter((s) => s.left > 0);
        const past = d < today;
        const low = open.length ? Math.min(...open.map((s) => s.price)) : 0;
        const cls = [past ? 'x past' : !open.length ? 'x' : '', d === state.date ? 'on' : ''].filter(Boolean).join(' ');
        const why = past ? '' : !list.length ? 'no departures' : !open.length ? 'sold out' : `from ${money(low, cur, loc)}`;
        return `<button type="button" data-day="${d}" class="${cls}" ${past || !open.length ? 'disabled' : ''} aria-pressed="${d === state.date}" aria-label="${esc(fmtDay(d))}${why ? `, ${why}` : ''}">${parseDay(d).getUTCDate()}${opts.prices && open.length && !past ? `<small>${esc(money(low, cur, loc).replace(/\.00$/, ''))}</small>` : ''}</button>`;
      }).join('');
      const day = (by.get(state.date) || []);
      const sel = day.find((s) => s.time === state.time);
      box.innerHTML = `
        <div class="nav"><button type="button" data-nav="-1" aria-label="Earlier dates" ${canBack ? '' : 'disabled'}>‹</button><span>${esc(label)}</span><button type="button" data-nav="1" aria-label="Later dates" ${canNext ? '' : 'disabled'}>›</button></div>
        <div class="cal" role="group" aria-label="Dates">${['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x) => `<span class="h" aria-hidden="true">${x}</span>`).join('')}${state.loading ? days.map(() => '<span class="skel" style="height:40px"></span>').join('') : cells}</div>
        ${state.error ? `<p class="err" role="alert">${esc(state.error)}</p>` : ''}
        ${!state.loading && !state.error && !(state.sessions || []).some((s) => s.left > 0) ? `<div class="empty">No open dates in these two weeks.${canNext ? ' Try later dates.' : ''}</div>` : ''}
        ${day.length > 1 ? `<div class="times" role="group" aria-label="Times">${day.map((s) => `<button type="button" data-time="${s.time}" class="${s.time === state.time ? 'on' : ''}" ${s.left > 0 ? '' : 'disabled'} aria-pressed="${s.time === state.time}">${esc(time12(s.time))}${opts.prices ? `<small>${esc(money(s.price, cur, loc))}</small>` : ''}</button>`).join('')}</div>` : ''}
        ${sel && opts.seats ? `<div class="seats"><span>${esc(fmtDay(sel.date))} · ${esc(time12(sel.time))}</span>${sel.left <= 8 ? `<b>${plural(sel.left, 'seat')} left</b>` : '<b class="ok">Seats available</b>'}</div>` : ''}`;
    };
    const load = async () => {
      state.loading = !state.sessions;
      state.error = '';
      draw();
      try {
        const r = await loadSessions(cfg, state.start, 14);
        state.sessions = r.sessions;
        state.last = r.last;
        state.priceFor = r.priceFor;
        if (!state.date || !r.sessions.some((s) => s.date === state.date && s.left > 0)) {
          const first = r.sessions.find((s) => s.left > 0);
          if (first && (!state.date || state.autoPicked)) {
            state.date = first.date;
            state.time = first.time;
            state.autoPicked = true;
          }
        }
      } catch (e) {
        state.error = e.message;
      }
      state.loading = false;
      draw();
      opts.onChange && opts.onChange();
    };
    box.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.nav) {
        state.start = addDays(state.start, Number(b.dataset.nav) * 14);
        state.sessions = null;
        load();
      } else if (b.dataset.day) {
        state.date = b.dataset.day;
        state.autoPicked = false;
        const open = (state.sessions || []).filter((s) => s.date === state.date && s.left > 0);
        state.time = open.some((s) => s.time === state.time) ? state.time : open[0] ? open[0].time : '';
        draw();
        opts.onChange && opts.onChange();
      } else if (b.dataset.time) {
        state.time = b.dataset.time;
        draw();
        opts.onChange && opts.onChange();
      }
    };
    if (state.sessions) draw();
    else load();
    return { reload: load, draw };
  }

  /* ---------- <makana-calendar> ---------- */

  class MakanaCalendar extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${BASE}
        .card { display: grid; gap: 12px; }
      </style><div class="card" part="card"><div class="skel" style="width:50%;height:26px"></div><div class="skel" style="height:120px"></div><div class="skel" style="height:46px"></div></div>`;
      this.cfg = cfgOf(this);
      this.state = {};
      this.start();
    }
    async start() {
      const box = this.shadowRoot.querySelector('.card');
      if (!this.cfg.account || !this.cfg.tour) {
        box.innerHTML = '<p class="err">Booking calendar: add data-account to the Makana script tag and a tour to this element.</p>';
        return;
      }
      try {
        this.info = await loadTour(this.cfg);
      } catch (e) {
        if (refused(this, e)) return;
        box.innerHTML = `<p class="err" role="alert">${esc(e.message)}</p>`;
        return;
      }
      const info = this.info;
      const prices = this.getAttribute('prices') !== 'false';
      const seats = this.getAttribute('seats') !== 'false';
      const label = this.getAttribute('label') || 'Check availability';
      box.innerHTML = `<div class="pr" part="price"></div><div class="strip" style="display:grid;gap:12px"></div><button type="button" class="go" part="button">${esc(label)}</button>${info.policies.cancel && info.policies.cancel.short ? `<small class="fine">Reserve now · ${esc(info.policies.cancel.short.charAt(0).toLowerCase() + info.policies.cancel.short.slice(1))}</small>` : ''}`;
      const price = () => {
        const open = (this.state.sessions || []).filter((s) => s.left > 0);
        const from = open.length ? Math.min(...open.map((s) => s.price)) : info.tour.priceFrom;
        const per = info.tour.unit ? `private trip, up to ${info.tour.groupSize} guests` : this.state.priceFor ? `per ${this.state.priceFor.toLowerCase()}` : 'per person';
        box.querySelector('.pr').innerHTML = `${open.length && open.some((s) => s.price !== from) ? '<small>From </small>' : ''}${esc(money(from, info.account.currency, info.account.locale))} <small>${esc(per)}</small>`;
      };
      dateStrip(box.querySelector('.strip'), this.cfg, info, this.state, { prices, seats, onChange: price });
      price();
      box.querySelector('.go').onclick = () => openCheckout(this.cfg, { date: this.state.date, time: this.state.time, from: this.state.start });
    }
  }

  /* ---------- <makana-book> ---------- */

  class MakanaBook extends HTMLElement {
    connectedCallback() {
      if (this.ready) return;
      this.ready = true;
      const cfg = () => cfgOf(this);
      // Markup inside the element is the button; with only text (or nothing), draw one.
      if (!this.children.length) {
        const root = this.attachShadow({ mode: 'open' });
        root.innerHTML = `<style>${BASE} :host { display: inline-block; } .go { width: auto; }</style><button type="button" class="go" part="button"><slot>${esc(this.getAttribute('label') || 'Book now')}</slot></button>`;
      }
      this.addEventListener('click', (e) => {
        e.preventDefault();
        const c = cfg();
        if (c.account && c.tour) openCheckout(c, {});
      });
      // Asks once whether this site may book (the tour is fetched once per page and reused by the checkout).
      const c = cfg();
      if (c.account && c.tour) loadTour(c).catch((e) => refused(this, e));
    }
  }

  /* ---------- the booking overlay ---------- */

  const OVERLAY_CSS = `${BASE}
    :host { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: center; padding: 16px; background: rgb(15 15 20 / .5); font-family: var(--mk-font, var(--font-body, -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif)); font-size: 15px; }
    .dlg { position: relative; width: min(560px, 100%); max-height: min(92vh, 900px); display: grid; grid-template-rows: auto 1fr auto; background: var(--mk-bg, #fff); color: var(--tx); border-radius: calc(var(--rad) + 8px); box-shadow: 0 24px 60px -12px rgb(0 0 0 / .45); overflow: hidden; }
    @media (max-width: 600px) { :host { padding: 0; place-items: end stretch; } .dlg { width: 100%; max-height: 96vh; border-radius: 16px 16px 0 0; } }
    .hd { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; padding: 16px 18px 12px; border-bottom: 1px solid var(--ln); }
    .hd h2 { margin: 0; font-size: 18px; line-height: 1.25; letter-spacing: -.01em; }
    .hd .sub { grid-column: 1; font-size: 13.5px; color: var(--mu); }
    .x { grid-row: 1 / span 2; grid-column: 2; align-self: start; width: 36px; height: 36px; border-radius: 50%; border: 0; background: color-mix(in oklab, var(--tx) 6%, transparent); font-size: 20px; line-height: 1; }
    .steps { grid-column: 1 / -1; display: flex; gap: 14px; margin-top: 8px; font-size: 12.5px; font-weight: 600; color: var(--mu); }
    .steps span.on { color: var(--tx); }
    .steps span.done { color: var(--mu); }
    .bd { overflow: auto; padding: 16px 18px; display: grid; gap: 16px; align-content: start; overscroll-behavior: contain; }
    .ft { padding: 12px 18px 16px; border-top: 1px solid var(--ln); display: grid; gap: 8px; background: var(--mk-bg, #fff); }
    .ft .row { display: flex; align-items: center; gap: 10px; }
    .ft .row .go { flex: 1; }
    .tot { display: flex; justify-content: space-between; align-items: baseline; font-size: 14px; }
    .tot b { font-size: 17px; }
    h3 { margin: 0; font-size: 15px; letter-spacing: -.005em; }
    .sec { display: grid; gap: 10px; }
    .when { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 12px; border-radius: var(--rad); box-shadow: inset 0 0 0 1px var(--ln); font-size: 14.5px; }
    .tk { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--ln); }
    .tk:last-child { border-bottom: 0; }
    .tk .n { font-weight: 600; }
    .tk .d { grid-column: 1; font-size: 13px; color: var(--mu); }
    .step { grid-row: 1 / span 2; grid-column: 2; display: flex; align-items: center; gap: 4px; }
    .step button { width: 34px; height: 34px; border-radius: 50%; border: 1px solid var(--ln); background: var(--mk-bg, #fff); font-size: 18px; line-height: 1; }
    .step button:disabled { opacity: .35; }
    .step output { min-width: 26px; text-align: center; font-weight: 700; font-variant-numeric: tabular-nums; }
    .chk { display: flex; gap: 10px; align-items: flex-start; font-size: 14px; cursor: pointer; }
    .chk input { margin: 3px 0 0; width: 17px; height: 17px; accent-color: var(--a); flex: none; }
    label.f { display: grid; gap: 5px; font-size: 13px; font-weight: 600; }
    label.f .help, .help { font-weight: 400; color: var(--mu); font-size: 12.5px; }
    .req { color: #b91c1c; }
    input.in, select.in, textarea.in { width: 100%; min-height: 42px; border: 1px solid color-mix(in oklab, var(--tx) 20%, transparent); border-radius: 9px; padding: 8px 11px; font: inherit; font-size: 15px; font-weight: 400; color: var(--tx); background: var(--mk-bg, #fff); }
    textarea.in { min-height: 76px; resize: vertical; }
    input.in:focus, select.in:focus, textarea.in:focus { outline: 2px solid var(--a); outline-offset: -1px; }
    .bad { border-color: #b91c1c !important; }
    .g2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .g3 { display: grid; grid-template-columns: 2fr 1fr 1fr 1fr; gap: 8px; }
    @media (max-width: 460px) { .g2 { grid-template-columns: 1fr; } .g3 { grid-template-columns: 1fr 1fr; } }
    .unit { display: flex; align-items: center; gap: 8px; } .unit span { color: var(--mu); font-weight: 500; }
    .opts { display: grid; gap: 6px; font-weight: 400; font-size: 14px; }
    .guest { display: grid; gap: 10px; padding: 12px; border-radius: var(--rad); box-shadow: inset 0 0 0 1px var(--ln); }
    .guest > b { font-size: 13.5px; }
    .sum { display: grid; gap: 5px; font-size: 14px; }
    .sum .l { display: flex; justify-content: space-between; gap: 12px; }
    .sum .l.m { color: var(--mu); }
    .sum .l.t { border-top: 1px solid var(--ln); padding-top: 8px; margin-top: 3px; font-weight: 700; font-size: 16px; }
    .code { display: flex; gap: 8px; } .code .in { flex: 1; }
    .code button { border: 1px solid var(--ln); background: none; border-radius: 9px; padding: 0 14px; font-weight: 600; }
    .note { padding: 10px 12px; border-radius: var(--rad); background: color-mix(in oklab, var(--tx) 4%, transparent); font-size: 13.5px; }
    .hold { padding: 9px 12px; border-radius: var(--rad); background: #fffbeb; color: #78350f; box-shadow: inset 0 0 0 1px #fde68a; font-size: 13.5px; }
    .doc { max-height: 160px; overflow: auto; padding: 10px 12px; border-radius: 9px; box-shadow: inset 0 0 0 1px var(--ln); font-size: 13px; color: var(--mu); }
    .doc p { margin: 0 0 8px; }
    details summary { cursor: pointer; font-size: 13.5px; font-weight: 600; }
    details[open] summary { margin-bottom: 6px; }
    .card-el { padding: 12px 11px; border: 1px solid color-mix(in oklab, var(--tx) 20%, transparent); border-radius: 9px; background: #fff; min-height: 44px; }
    .ok { width: 56px; height: 56px; border-radius: 50%; background: #dcfce7; color: #15803d; display: grid; place-items: center; font-size: 28px; font-weight: 700; }
    .done { display: grid; gap: 12px; justify-items: start; }
    .done h3 { font-size: 22px; }
    .done p { margin: 0; }
    .link { color: var(--a); font-weight: 700; }
    .preview { padding: 9px 12px; border-radius: var(--rad); background: #eff6ff; color: #1e3a8a; font-size: 13.5px; box-shadow: inset 0 0 0 1px #bfdbfe; }
  `;

  let open = null;

  /** Opens the booking overlay for a tour, optionally at a chosen session. */
  async function openCheckout(cfg, pick) {
    if (open) open.close();
    const host = document.createElement('div');
    host.setAttribute('data-makana-checkout', '');
    // Stripe's card field must live in the page's own DOM; it's slotted into the overlay.
    const cardSlot = document.createElement('div');
    cardSlot.slot = 'card';
    host.appendChild(cardSlot);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${OVERLAY_CSS}</style><div class="dlg" role="dialog" aria-modal="true" aria-labelledby="mk-t"><div class="hd"><h2 id="mk-t">Loading…</h2><span class="sub"></span><button type="button" class="x" aria-label="Close">×</button><div class="steps"></div></div><div class="bd"><div class="skel" style="height:120px"></div></div><div class="ft"></div></div>`;
    document.body.appendChild(host);
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    const lastFocus = document.activeElement;
    const $ = (s) => root.querySelector(s);
    const $$ = (s) => [...root.querySelectorAll(s)];

    const S = {
      step: 1,
      date: pick.date || '',
      time: pick.time || '',
      strip: { date: pick.date || '', time: pick.time || '', start: pick.from || '' },
      changing: !pick.date,
      tickets: {},
      addons: {},
      quote: null,
      quoteErr: '',
      hold: null,
      contact: { name: '', email: '', phone: '', marketing: false },
      answers: {},
      guests: [],
      pickup: '',
      note: '',
      promo: '',
      gifts: [],
      agree: false,
      signature: '',
      error: '',
      busy: false,
      done: null
    };
    let info;
    let timer = 0;
    let quoteSeq = 0;
    let stripe = null;
    let cardEl = null;

    const release = () => {
      if (!S.hold || !S.hold.id || S.done) return;
      try {
        fetch(`${API}/v1/book/${encodeURIComponent(cfg.account)}/holds/${encodeURIComponent(S.hold.id)}`, { method: 'DELETE', keepalive: true, credentials: 'omit' });
      } catch (e) {
        /* the hold runs out on its own */
      }
      S.hold = null;
    };
    const close = () => {
      release();
      clearInterval(timer);
      window.removeEventListener('pagehide', release);
      document.removeEventListener('keydown', onKey, true);
      document.documentElement.style.overflow = prevOverflow;
      host.remove();
      if (lastFocus && lastFocus.focus) lastFocus.focus();
      open = null;
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && !S.busy) close();
    };
    open = { close };
    window.addEventListener('pagehide', release);
    document.addEventListener('keydown', onKey, true);
    $('.x').onclick = () => !S.busy && close();
    host.addEventListener('click', (e) => {
      if (e.composedPath()[0] === host && !S.busy) close();
    });

    try {
      info = await loadTour(cfg);
    } catch (e) {
      $('h2').textContent = 'Booking';
      $('.bd').innerHTML = `<p class="err" role="alert">${esc(e.message)}</p>`;
      return;
    }
    const cur = info.account.currency;
    const loc = info.account.locale;
    const m = (c) => money(c, cur, loc);
    $('h2').textContent = info.tour.name;

    // Tickets start at one adult (or the private trip), within the ticket's minimum.
    for (const t of info.tickets) S.tickets[t.id] = t.id === 'unit' ? 1 : t.min || 0;
    if (!info.tour.unit && !info.tickets.some((t) => S.tickets[t.id] > 0) && info.tickets[0]) S.tickets[info.tickets[0].id] = Math.max(1, info.rules.minGuests);

    const guestCount = () => (info.tour.unit ? info.tour.groupSize + (S.tickets.extra || 0) : info.tickets.reduce((n, t) => n + (S.tickets[t.id] || 0), 0));
    const seatCount = () => (info.tour.unit ? 1 : info.tickets.reduce((n, t) => n + (t.seat ? S.tickets[t.id] || 0 : 0), 0));
    const guestTypes = () => (info.tour.unit ? Array.from({ length: guestCount() }, () => 'Guest') : info.tickets.flatMap((t) => Array.from({ length: S.tickets[t.id] || 0 }, () => t.name)));
    const session = () => (S.strip.sessions || []).find((s) => s.date === S.date && s.time === S.time);
    const lineBody = () => ({ tour: info.tour.id, site: cfg.site, date: S.date, time: S.time, tickets: S.tickets, addons: S.addons });

    const header = () => {
      $('.sub').textContent = S.date && S.time ? `${fmtDay(S.date)} · ${time12(S.time)} · ${plural(guestCount(), 'guest')}` : 'Choose a date';
      const names = ['Tickets', 'Details', 'Payment'];
      $('.steps').innerHTML = S.done ? '' : names.map((n, i) => `<span class="${i + 1 === S.step ? 'on' : i + 1 < S.step ? 'done' : ''}">${i + 1}. ${n}</span>`).join('');
    };

    /* quote */
    const requote = async () => {
      if (!S.date || !S.time || !info.tickets.some((t) => S.tickets[t.id] > 0)) {
        S.quote = null;
        paintFooter();
        return;
      }
      const seq = ++quoteSeq;
      try {
        const q = await call('POST', `/v1/book/${encodeURIComponent(cfg.account)}/quote`, { ...lineBody(), hold: S.hold && S.hold.id ? S.hold.id : undefined, promo: S.promo, giftCards: S.gifts, email: S.contact.email });
        if (seq !== quoteSeq) return;
        S.quote = q;
        S.quoteErr = '';
      } catch (e) {
        if (seq !== quoteSeq) return;
        S.quote = null;
        S.quoteErr = e.message;
      }
      paintFooter();
      if (S.step === 3) paintSummary();
    };
    let quoteTimer = 0;
    const requoteSoon = () => {
      clearTimeout(quoteTimer);
      quoteTimer = setTimeout(requote, 250);
    };

    /* step 1: when and tickets */
    const paintStep1 = () => {
      const s = session();
      const left = s ? s.left : null;
      const seats = seatCount();
      const tk = info.tickets.map((t) => {
        const n = S.tickets[t.id] || 0;
        if (t.id === 'unit') return `<div class="tk"><span class="n">${esc(t.name)}</span><span class="d">${esc(m(t.price))}</span><span class="step"><output>1</output></span></div>`;
        const maxed = (t.max != null && n >= t.max) || (t.seat && left != null && seats >= left) || (!info.tour.unit && guestCount() >= info.rules.maxGuests);
        return `<div class="tk"><span class="n">${esc(t.name)}</span><span class="d">${esc(m(t.price))}${t.id === 'extra' ? ' each' : ''}${t.desc ? ` · ${esc(t.desc)}` : ''}</span><span class="step"><button type="button" data-t="${esc(t.id)}" data-d="-1" aria-label="Fewer ${esc(t.name)}" ${n <= (t.min || 0) ? 'disabled' : ''}>−</button><output aria-live="polite">${n}</output><button type="button" data-t="${esc(t.id)}" data-d="1" aria-label="More ${esc(t.name)}" ${maxed ? 'disabled' : ''}>+</button></span></div>`;
      }).join('');
      const adds = info.addons.map((a) => {
        const n = S.addons[a.id] || 0;
        const per = a.per === 'guest' ? ' per guest' : a.per === 'item' ? ' each' : '';
        if (a.per === 'item') return `<div class="tk"><span class="n">${esc(a.name)}</span><span class="d">${esc(m(a.price))}${per}${a.desc ? ` · ${esc(a.desc)}` : ''}</span><span class="step"><button type="button" data-a="${esc(a.id)}" data-d="-1" aria-label="Fewer" ${n <= 0 ? 'disabled' : ''}>−</button><output>${n}</output><button type="button" data-a="${esc(a.id)}" data-d="1" aria-label="More" ${a.max && n >= a.max ? 'disabled' : ''}>+</button></span></div>`;
        return `<label class="chk tk" style="display:flex"><input type="checkbox" data-a="${esc(a.id)}" ${n ? 'checked' : ''}><span style="flex:1"><span class="n">${esc(a.name)}</span><span class="d" style="display:block">${esc(m(a.price))}${per}${a.desc ? ` · ${esc(a.desc)}` : ''}</span></span></label>`;
      }).join('');
      $('.bd').innerHTML = `
        ${CONFIG.preview ? '<div class="preview">Preview: you can try dates and tickets, but checkout is off. Booking works on the live site.</div>' : ''}
        <div class="sec">
          ${S.changing ? '<h3>Date and time</h3><div class="strip" style="display:grid;gap:12px"></div>' : `<div class="when"><span><b>${esc(fmtDay(S.date))}</b> · ${esc(time12(S.time))}${left != null ? ` <span class="muted">· ${plural(left, 'seat')} left</span>` : ''}</span><button type="button" class="ghost" data-change>Change</button></div>`}
        </div>
        <div class="sec"><h3>${info.tour.unit ? 'Your private trip' : 'Tickets'}</h3><div>${tk}</div>${info.tour.unit ? `<p class="help">${plural(info.tour.groupSize, 'guest')} included${info.tickets.some((t) => t.id === 'extra') ? '; add extra guests above' : ''}.</p>` : ''}</div>
        ${adds ? `<div class="sec"><h3>Add-ons</h3><div>${adds}</div></div>` : ''}`;
      if (S.changing) {
        dateStrip($('.strip'), cfg, info, S.strip, {
          prices: true,
          seats: true,
          onChange: () => {
            if (S.strip.date !== S.date || S.strip.time !== S.time) {
              S.date = S.strip.date;
              S.time = S.strip.time;
              header();
              requoteSoon();
              paintFooter();
            }
          }
        });
      }
      const ch = $('[data-change]');
      if (ch) ch.onclick = () => { S.changing = true; paintStep1(); };
      $('.bd').onclick = (e) => {
        const b = e.target.closest('button[data-d]');
        if (!b || b.disabled) return;
        const d = Number(b.dataset.d);
        if (b.dataset.t) S.tickets[b.dataset.t] = Math.max(0, (S.tickets[b.dataset.t] || 0) + d);
        if (b.dataset.a) S.addons[b.dataset.a] = Math.max(0, (S.addons[b.dataset.a] || 0) + d);
        // Redraws from the date strip's cached sessions, so nothing reloads.
        paintStep1();
        header();
        requoteSoon();
      };
      $('.bd').onchange = (e) => {
        const i = e.target.closest('input[data-a]');
        if (!i) return;
        S.addons[i.dataset.a] = i.checked ? 1 : 0;
        requoteSoon();
      };
    };

    /* step 2: details */
    const field = (q, value, name) => {
      const id = `f-${name}`;
      const req = q.req ? ' <span class="req" aria-hidden="true">*</span>' : '';
      const help = q.help ? `<span class="help">${esc(q.help)}</span>` : '';
      const attrs = `id="${id}" data-q="${esc(name)}" ${q.req ? 'required aria-required="true"' : ''}`;
      const v = esc(value || '');
      switch (q.type) {
        case 'long':
          return `<label class="f"><span>${esc(q.label)}${req}</span><textarea class="in" ${attrs}>${v}</textarea>${help}</label>`;
        case 'select':
          return `<label class="f"><span>${esc(q.label)}${req}</span><select class="in" ${attrs}><option value="">Choose…</option>${q.options.map((o) => `<option ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>${help}</label>`;
        case 'yesno':
          return `<label class="f"><span>${esc(q.label)}${req}</span><select class="in" ${attrs}><option value="">Choose…</option>${['Yes', 'No'].map((o) => `<option ${o === value ? 'selected' : ''}>${o}</option>`).join('')}</select>${help}</label>`;
        case 'radio':
          return `<fieldset class="f" style="border:0;padding:0;margin:0" data-group="${esc(name)}"><legend style="font-size:13px;font-weight:600;padding:0;margin-bottom:5px">${esc(q.label)}${req}</legend><div class="opts">${q.options.map((o) => `<label class="chk"><input type="radio" name="${id}" value="${esc(o)}" data-q="${esc(name)}" ${o === value ? 'checked' : ''}>${esc(o)}</label>`).join('')}</div>${help}</fieldset>`;
        case 'checks': {
          const on = String(value || '').split(', ').filter(Boolean);
          return `<fieldset class="f" style="border:0;padding:0;margin:0" data-group="${esc(name)}"><legend style="font-size:13px;font-weight:600;padding:0;margin-bottom:5px">${esc(q.label)}${req}</legend><div class="opts">${q.options.map((o) => `<label class="chk"><input type="checkbox" value="${esc(o)}" data-multi="${esc(name)}" ${on.includes(o) ? 'checked' : ''}>${esc(o)}</label>`).join('')}</div>${help}</fieldset>`;
        }
        case 'consent':
          return `<label class="chk"><input type="checkbox" ${attrs} data-consent ${value === 'Yes' ? 'checked' : ''}><span>${esc(q.label)}${req}${q.help ? `<br><span class="help">${esc(q.help)}</span>` : ''}</span></label>`;
        case 'weight':
        case 'height':
        case 'number':
          return `<label class="f"><span>${esc(q.label)}${req}</span><span class="unit"><input class="in" type="number" inputmode="decimal" ${q.min ? `min="${esc(q.min)}"` : ''} ${q.max ? `max="${esc(q.max)}"` : ''} value="${v}" ${attrs}>${q.unit ? `<span>${esc(q.unit)}</span>` : ''}</span>${help}</label>`;
        case 'file':
          return `<div class="f"><b style="font-size:13px">${esc(q.label)}</b><span class="note">Uploading files at checkout is planned. ${esc(info.account.name)} will ask you for this after you book.</span></div>`;
        default: {
          const type = q.type === 'email' ? 'email' : q.type === 'phone' ? 'tel' : q.type === 'date' ? 'date' : 'text';
          return `<label class="f"><span>${esc(q.label)}${req}</span><input class="in" type="${type}" value="${v}" ${attrs}>${help}</label>`;
        }
      }
    };
    const perBooking = () => info.questions.filter((q) => q.per === 'booking');
    const perGuest = (type) => info.questions.filter((q) => q.per === 'guest' && (q.tickets === 'all' || q.tickets === type));
    const paintStep2 = () => {
      const types = guestTypes();
      while (S.guests.length < types.length) S.guests.push({ name: '', answers: {} });
      S.guests.length = types.length;
      const askNames = info.checkout.guestNames && types.length > 1;
      const guestBlocks = types.map((type, i) => {
        const qs2 = perGuest(type);
        if (!qs2.length && !(askNames && i > 0)) return '';
        return `<div class="guest"><b>Guest ${i + 1}${type !== 'Guest' ? ` · ${esc(type)}` : ''}${i === 0 ? ' (you)' : ''}</b>${askNames && i > 0 ? `<label class="f"><span>Name</span><input class="in" data-g="${i}" data-gname value="${esc(S.guests[i].name)}" autocomplete="off"></label>` : ''}${qs2.map((q) => field(q, S.guests[i].answers[q.id], `g${i}:${q.id}`)).join('')}</div>`;
      }).filter(Boolean).join('');
      const pick = info.pickups.length ? `<label class="f"><span>Pickup</span><select class="in" data-pickup><option value="">No pickup, I’ll meet you there</option>${info.pickups.map((x) => `<option value="${esc(x.name)}" ${x.name === S.pickup ? 'selected' : ''}>${esc(x.name)}${x.minutes ? ` · ${x.minutes} min before` : ''}</option>`).join('')}</select>${S.pickup ? `<span class="help">${esc((info.pickups.find((x) => x.name === S.pickup) || {}).addr || '')}</span>` : ''}</label>` : '';
      $('.bd').innerHTML = `
        <div class="sec"><h3>Your details</h3>
          <label class="f"><span>Full name <span class="req" aria-hidden="true">*</span></span><input class="in" data-c="name" autocomplete="name" required value="${esc(S.contact.name)}"></label>
          <div class="g2"><label class="f"><span>Email <span class="req" aria-hidden="true">*</span></span><input class="in" type="email" data-c="email" autocomplete="email" required value="${esc(S.contact.email)}"><span class="help">Your tickets go here</span></label>
          <label class="f"><span>Mobile${info.checkout.phone ? ' <span class="req" aria-hidden="true">*</span>' : ''}</span><input class="in" type="tel" data-c="phone" autocomplete="tel" ${info.checkout.phone ? 'required' : ''} value="${esc(S.contact.phone)}"><span class="help">For day-of updates</span></label></div>
        </div>
        ${perBooking().length ? `<div class="sec"><h3>A few questions</h3>${perBooking().map((q) => field(q, S.answers[q.id], `b:${q.id}`)).join('')}</div>` : ''}
        ${guestBlocks ? `<div class="sec"><h3>Guests</h3>${guestBlocks}</div>` : ''}
        ${pick ? `<div class="sec">${pick}</div>` : ''}
        <div class="sec"><label class="f"><span>Anything we should know? <span class="help">Optional</span></span><textarea class="in" data-note>${esc(S.note)}</textarea></label>
        ${info.checkout.marketing ? `<label class="chk"><input type="checkbox" data-mkt ${S.contact.marketing ? 'checked' : ''}><span>Send me news and offers from ${esc(info.account.name)}</span></label>` : ''}</div>`;
      $('.bd').oninput = $('.bd').onchange = (e) => {
        const t = e.target;
        if (t.dataset.c) S.contact[t.dataset.c] = t.value;
        else if (t.hasAttribute('data-note')) S.note = t.value;
        else if (t.hasAttribute('data-mkt')) S.contact.marketing = t.checked;
        else if (t.hasAttribute('data-pickup')) {
          S.pickup = t.value;
          if (e.type === 'change') paintStep2();
        } else if (t.hasAttribute('data-gname')) S.guests[Number(t.dataset.g)].name = t.value;
        else if (t.dataset.multi) {
          const name = t.dataset.multi;
          const vals = $$(`input[data-multi="${CSS.escape(name)}"]`).filter((x) => x.checked).map((x) => x.value);
          setAnswer(name, vals.join(', '));
        } else if (t.dataset.q) setAnswer(t.dataset.q, t.hasAttribute('data-consent') ? (t.checked ? 'Yes' : '') : t.value);
        t.classList && t.classList.remove('bad');
      };
    };
    const setAnswer = (name, v) => {
      if (name.startsWith('b:')) S.answers[name.slice(2)] = v;
      else {
        const [g, id] = name.slice(1).split(':');
        S.guests[Number(g)].answers[id] = v;
      }
    };
    const answerOf = (name) => (name.startsWith('b:') ? S.answers[name.slice(2)] : (S.guests[Number(name.slice(1).split(':')[0])] || { answers: {} }).answers[name.split(':')[1]]);
    /** Marks empty required fields and returns the first problem. */
    const checkStep2 = () => {
      const problems = [];
      const mark = (el, msg) => {
        if (el) el.classList.add('bad');
        problems.push({ el, msg });
      };
      if (!S.contact.name.trim()) mark($('[data-c="name"]'), 'Enter your name');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(S.contact.email.trim())) mark($('[data-c="email"]'), 'Enter a valid email address');
      if (info.checkout.phone && S.contact.phone.replace(/\D/g, '').length < 7) mark($('[data-c="phone"]'), 'Enter a mobile number');
      const check = (q, name) => {
        if (!q.req || q.type === 'file') return;
        const v = answerOf(name) || '';
        if (q.type === 'consent' ? v !== 'Yes' : !v.trim()) mark(root.querySelector(`[data-q="${CSS.escape(name)}"], [data-group="${CSS.escape(name)}"]`), `Answer “${q.label}”`);
      };
      perBooking().forEach((q) => check(q, `b:${q.id}`));
      guestTypes().forEach((type, i) => perGuest(type).forEach((q) => check(q, `g${i}:${q.id}`)));
      return problems;
    };

    /* step 3: pay */
    const paintSummary = () => {
      const box = $('.sum');
      if (!box) return;
      const q = S.quote;
      if (!q) {
        box.innerHTML = S.quoteErr ? `<p class="err" role="alert">${esc(S.quoteErr)}</p>` : '<div class="skel" style="height:80px"></div>';
        return;
      }
      const L = (a, b, cls = '') => `<div class="l ${cls}"><span>${a}</span><span>${b}</span></div>`;
      const t = q.totals;
      box.innerHTML = [
        ...q.line.tickets.map((x) => L(`${x.qty} × ${esc(x.name)}`, esc(m(x.qty * x.price)))),
        ...q.line.addons.map((x) => L(`${x.qty} × ${esc(x.name)}`, esc(m(x.qty * x.price)))),
        ...q.line.rules.map((x) => L(esc(x.name), esc(m(x.amount)), 'm')),
        ...q.line.fees.map((x) => L(esc(x.name), esc(m(x.amount)), 'm')),
        ...q.discounts.map((x) => L(esc(x.name), esc(m(-x.amount)), 'm')),
        t.tax ? L(esc(q.taxes.map((x) => x.name).join(' + ') || 'Taxes'), esc(m(t.tax)), 'm') : '',
        L('Total', esc(m(t.total)), 't'),
        ...q.giftcards.map((g) => L(`Gift card ${esc(g.masked)}`, esc(m(-g.amount)), 'm')),
        q.payLater > 0 ? L(info.rules.payment === 'arrival' ? 'Pay on arrival' : `Balance due later`, esc(m(q.payLater)), 'm') : '',
        q.giftcards.length || q.payLater > 0 ? L(info.rules.payment === 'deposit' ? `Deposit due today (${info.rules.deposit}%)` : 'Due today', esc(m(q.payNow)), 't') : ''
      ].join('');
      const pe = $('[data-promo-msg]');
      if (pe) pe.innerHTML = q.promoError ? `<span class="err">${esc(q.promoError)}</span>` : q.promo ? `<span class="muted">${esc(q.promo)} applied${q.promoNote ? ` · ${esc(q.promoNote)}` : ''}</span>` : q.promoNote ? `<span class="muted">${esc(q.promoNote)}</span>` : '';
      const ge = $('[data-gift-msg]');
      if (ge) ge.innerHTML = q.giftError ? `<span class="err">${esc(q.giftError)}</span>` : q.giftcards.length ? `<span class="muted">${q.giftcards.map((g) => `${esc(g.masked)}: ${esc(m(g.amount))} used, ${esc(m(g.balance - g.amount))} left`).join(' · ')}</span>` : '';
      paintFooter();
    };
    const paintStep3 = () => {
      const pol = info.policies;
      const pay = info.payments;
      const needsCard = () => !S.quote || S.quote.payNow > 0;
      $('.bd').innerHTML = `
        ${CONFIG.preview ? '<div class="preview">Preview: checkout is off here. Booking works on the live site.</div>' : ''}
        <div class="hold" data-hold ${S.hold && S.hold.until ? '' : 'hidden'}></div>
        <div class="sec"><h3>Summary</h3><div class="sum"></div></div>
        <div class="sec">
          <details ${S.promo ? 'open' : ''}><summary>Promo code</summary><div class="code"><input class="in" data-promo value="${esc(S.promo)}" autocomplete="off" aria-label="Promo code"><button type="button" data-apply-promo>Apply</button></div><div data-promo-msg style="font-size:13px;margin-top:4px"></div></details>
          ${pay.giftcards ? `<details ${S.gifts.length ? 'open' : ''}><summary>Gift card</summary><div class="code"><input class="in" data-gift value="${esc(S.gifts.join(', '))}" autocomplete="off" aria-label="Gift card code" placeholder="XXXX-XXXX"><button type="button" data-apply-gift>Apply</button></div><div data-gift-msg style="font-size:13px;margin-top:4px"></div></details>` : ''}
        </div>
        ${pol.waiver ? `<div class="sec"><h3>${esc(pol.waiver.name)}</h3><div class="doc">${pol.waiver.html || '<p>No waiver text yet.</p>'}</div><label class="f"><span>Sign by typing your full name <span class="req" aria-hidden="true">*</span></span><input class="in" data-sign value="${esc(S.signature)}" autocomplete="off" placeholder="${esc(S.contact.name)}"></label><span class="help">You sign for yourself. Other adults in your group sign before check-in.</span></div>` : ''}
        <div class="sec">
          ${pol.cancel ? `<div class="note"><b>${esc(pol.cancel.name)} cancellation</b><br>${esc(pol.cancel.text)}</div>` : ''}
          ${pol.disclaimer ? `<details><summary>${esc(pol.disclaimer.title)}</summary><div class="doc">${pol.disclaimer.html}</div></details>` : ''}
          ${pol.privacy ? `<details><summary>${esc(pol.privacy.title)}</summary><div class="doc">${pol.privacy.html}</div></details>` : ''}
          ${pol.agree ? `<label class="chk"><input type="checkbox" data-agree ${S.agree ? 'checked' : ''}><span>I agree to the ${[pol.cancel ? 'cancellation policy' : '', pol.disclaimer ? esc(pol.disclaimer.title.toLowerCase()) : '', 'booking terms'].filter(Boolean).slice(0, 2).join(' and ')}</span></label>` : ''}
        </div>
        <div class="sec" data-paybox>
          <h3>Payment</h3>
          ${!pay.ready ? `<p class="err">${esc(info.account.name)} isn’t taking card payments online yet. Contact them to book${info.account.phone ? ` at ${esc(info.account.phone)}` : ''}.</p>` : pay.kind === 'stripe' ? '<div class="card-el"><slot name="card"></slot></div>' : `
            <label class="f"><span>Card number</span><input class="in" data-card="number" inputmode="numeric" autocomplete="cc-number" placeholder="4242 4242 4242 4242"></label>
            <div class="g3"><label class="f"><span>Expiry</span><input class="in" data-card="exp" autocomplete="cc-exp" placeholder="MM/YY"></label><label class="f"><span>CVC</span><input class="in" data-card="cvc" inputmode="numeric" autocomplete="cc-csc" placeholder="123"></label><label class="f" style="grid-column:span 2"><span>ZIP</span><input class="in" data-card="zip" autocomplete="postal-code"></label></div>
            <p class="help">Test mode: use 4242 4242 4242 4242, any future date and any CVC.</p>`}
        </div>`;
      $('[data-paybox]').hidden = S.quote ? !needsCard() : false;
      paintSummary();
      tickHold();
      if (pay.ready && pay.kind === 'stripe') mountStripe();
      $('.bd').oninput = $('.bd').onchange = (e) => {
        const t = e.target;
        if (t.hasAttribute('data-agree')) S.agree = t.checked;
        else if (t.hasAttribute('data-sign')) S.signature = t.value;
      };
      $('.bd').onclick = (e) => {
        if (e.target.closest('[data-apply-promo]')) {
          S.promo = $('[data-promo]').value.trim();
          requote();
        } else if (e.target.closest('[data-apply-gift]')) {
          S.gifts = $('[data-gift]').value.split(/[,\s]+/).filter((x) => x.length >= 4);
          requote();
        }
      };
      root.querySelectorAll('[data-promo], [data-gift]').forEach((i) => i.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          (e.target.hasAttribute('data-promo') ? $('[data-apply-promo]') : $('[data-apply-gift]')).click();
        }
      }));
    };
    function mountStripe() {
      if (cardEl) return;
      const go = () => {
        try {
          // Cards are collected on Makana's platform account; the charge pays the business through Stripe Connect.
          stripe = window.Stripe(info.payments.publishableKey);
          cardEl = stripe.elements().create('card', { hidePostalCode: false, style: { base: { fontSize: '16px' } } });
          cardEl.mount(cardSlot);
        } catch (e) {
          S.error = 'The card form didn’t load. Refresh the page and try again.';
          paintFooter();
        }
      };
      if (window.Stripe) go();
      else {
        const s = document.createElement('script');
        s.src = 'https://js.stripe.com/v3/';
        s.onload = go;
        s.onerror = () => {
          S.error = 'The card form didn’t load. Check your connection and try again.';
          paintFooter();
        };
        document.head.appendChild(s);
      }
    }
    const tickHold = () => {
      const el = $('[data-hold]');
      if (!el || !S.hold || !S.hold.until) return;
      const left = Math.max(0, Math.round((Date.parse(S.hold.until) - Date.now()) / 1000));
      el.hidden = false;
      el.innerHTML = left > 0 ? `Your seats are held for <b>${Math.floor(left / 60)}:${pad(left % 60)}</b>. Pay before then to keep them.` : 'Your seat hold ended. You can still book if seats are available.';
    };

    /* footer: total and the main button */
    const paintFooter = () => {
      const ft = $('.ft');
      if (S.done) {
        ft.innerHTML = '<button type="button" class="go" data-close>Done</button>';
        ft.querySelector('[data-close]').onclick = close;
        return;
      }
      const q = S.quote;
      const total = q ? `<div class="tot"><span class="muted">${plural(guestCount(), 'guest')}${q.discounts.length ? ' · discount applied' : ''}</span><b>${esc(m(S.step === 3 ? q.payNow : q.totals.total))}</b></div>` : S.quoteErr && S.step === 1 ? `<p class="err" role="alert">${esc(S.quoteErr)}</p>` : '';
      let label = 'Continue';
      let disabled = !S.date || !S.time || !q;
      if (S.step === 3) {
        label = !q ? 'Pay' : q.payNow > 0 ? (info.rules.payment === 'deposit' ? `Pay ${m(q.payNow)} deposit` : `Pay ${m(q.payNow)}`) : 'Confirm booking';
        disabled = !q || S.busy || CONFIG.preview || (q.payNow > 0 && !info.payments.ready);
      }
      if (S.step === 2) disabled = false;
      ft.innerHTML = `${S.error ? `<p class="err" role="alert">${esc(S.error)}</p>` : ''}${total}<div class="row">${S.step > 1 ? '<button type="button" class="ghost" data-back>Back</button>' : ''}<button type="button" class="go" data-next ${disabled || S.busy ? 'disabled' : ''}>${S.busy ? 'Working…' : esc(label)}</button></div>${S.step === 3 ? `<small class="fine">Secure payment · powered by Makana${info.payments.kind === 'stripe' ? ' and Stripe' : ''}</small>` : ''}`;
      const back = ft.querySelector('[data-back]');
      if (back) back.onclick = () => go(S.step - 1);
      ft.querySelector('[data-next]').onclick = next;
      const pb = $('[data-paybox]');
      if (pb && q) pb.hidden = q.payNow <= 0;
    };

    const go = (step) => {
      S.step = step;
      S.error = '';
      header();
      if (step === 1) paintStep1();
      if (step === 2) paintStep2();
      if (step === 3) paintStep3();
      paintFooter();
      $('.bd').scrollTop = 0;
    };

    async function next() {
      S.error = '';
      if (S.step === 1) {
        if (CONFIG.preview) return go(2);
        S.busy = true;
        paintFooter();
        try {
          const h = await call('POST', `/v1/book/${encodeURIComponent(cfg.account)}/holds`, { ...lineBody(), replace: S.hold && S.hold.id ? S.hold.id : undefined });
          S.hold = h;
          S.busy = false;
          clearInterval(timer);
          if (h.until) timer = setInterval(tickHold, 1000);
          go(2);
        } catch (e) {
          S.busy = false;
          S.error = e.message;
          paintFooter();
          if (e.status === 409) {
            S.strip.sessions = null;
            S.changing = true;
            paintStep1();
          }
        }
        return;
      }
      if (S.step === 2) {
        const problems = checkStep2();
        if (problems.length) {
          S.error = problems[0].msg + (problems.length > 1 ? ` (and ${problems.length - 1} more)` : '');
          paintFooter();
          if (problems[0].el && problems[0].el.focus) problems[0].el.focus();
          return;
        }
        go(3);
        requote();
        return;
      }
      // Pay.
      if (info.policies.waiver && !S.signature.trim()) {
        S.error = `Sign the ${info.policies.waiver.name} by typing your name`;
        paintFooter();
        return;
      }
      if (info.policies.agree && !S.agree) {
        S.error = 'Tick the box to agree to the booking terms';
        paintFooter();
        return;
      }
      S.busy = true;
      paintFooter();
      try {
        const body = {
          ...lineBody(),
          hold: S.hold && S.hold.id ? S.hold.id : undefined,
          promo: S.quote && S.quote.promo ? S.promo : '',
          giftCards: S.quote && S.quote.giftcards.length ? S.gifts : [],
          email: S.contact.email,
          customer: { name: S.contact.name.trim(), email: S.contact.email.trim(), phone: S.contact.phone.trim(), marketing: !!S.contact.marketing },
          answers: S.answers,
          guests: S.guests.map((g, i) => ({ name: i === 0 ? g.name || S.contact.name.trim() : g.name, answers: g.answers })),
          pickup: S.pickup,
          note: S.note,
          agree: S.agree,
          waiver: info.policies.waiver ? { signature: S.signature.trim() } : undefined,
          landing: location.href.slice(0, 500),
          utm: [...new URLSearchParams(location.search)].filter(([k]) => k.startsWith('utm_')).map(([k, v]) => `${k.slice(4)}=${v}`).join(' · ').slice(0, 300)
        };
        if (S.quote && S.quote.payNow > 0) {
          if (info.payments.kind === 'stripe') {
            if (!stripe || !cardEl) throw new Error('The card form is still loading.');
            const pm = await stripe.createPaymentMethod({ type: 'card', card: cardEl, billing_details: { name: body.customer.name, email: body.customer.email } });
            if (pm.error) throw new Error(pm.error.message);
            body.paymentMethod = pm.paymentMethod.id;
          } else {
            const v = (k) => ($(`[data-card="${k}"]`) || { value: '' }).value;
            body.card = { number: v('number'), exp: v('exp'), cvc: v('cvc'), zip: v('zip') };
          }
        }
        const url = `/v1/book/${encodeURIComponent(cfg.account)}/checkout`;
        let r;
        try {
          r = await call('POST', url, body);
        } catch (e) {
          // The guest's bank wants 3D Secure: Stripe shows the challenge, then the same checkout confirms the payment.
          if (!(e.status === 402 && e.details && e.details.action === 'authenticate' && stripe)) throw e;
          const auth = await stripe.handleCardAction(e.details.clientSecret);
          if (auth.error) throw new Error(auth.error.message);
          delete body.paymentMethod;
          body.paymentIntent = auth.paymentIntent.id;
          r = await call('POST', url, body);
        }
        S.done = r;
        S.busy = false;
        clearInterval(timer);
        done();
        trackPurchase(r.order, info.tour, guestCount());
        host.dispatchEvent(new CustomEvent('makana:booked', { bubbles: true, composed: true, detail: { order: r.order.number, total: r.order.total, tax: r.order.tax, currency: r.order.currency, tour: info.tour.slug } }));
      } catch (e) {
        S.busy = false;
        S.error = e.message;
        paintFooter();
        if (e.status === 409 && /sold out|seats? left/i.test(e.message)) requote();
      }
    }

    const done = () => {
      const r = S.done;
      header();
      $('.bd').innerHTML = `<div class="done"><div class="ok" aria-hidden="true">✓</div><h3>You’re booked!</h3>
        <p>Order <b>#${esc(r.order.number)}</b> · ${esc(info.tour.name)}<br>${esc(fmtDay(S.date))} at ${esc(time12(S.time))} · ${plural(guestCount(), 'guest')}</p>
        <p class="muted">Your confirmation and tickets are on their way to <b>${esc(r.email)}</b>.${r.order.due > 0 ? ` ${esc(m(r.order.due))} is still to pay${info.rules.payment === 'arrival' ? ' when you arrive' : ''}.` : ''}</p>
        ${info.tour.location.name || info.tour.location.address ? `<div class="note"><b>Check in ${info.tour.checkinMinutes} minutes early</b><br>${esc(info.tour.location.name || info.tour.location.address)}</div>` : ''}
        <a class="link" href="${esc(r.manageUrl)}" target="_blank" rel="noopener">View your booking</a></div>`;
      paintFooter();
      $('.x').focus();
    };

    header();
    if (S.date && S.time) {
      // Seats left on the chosen session, for the ticket limits.
      S.strip.start = S.strip.start || addDays(S.date, -dow(S.date));
      loadSessions(cfg, S.strip.start, 14).then((r) => {
        S.strip.sessions = r.sessions;
        S.strip.last = r.last;
        if (S.step === 1) paintStep1();
      }).catch(() => undefined);
    }
    go(1);
    requote();
    $('.x').focus();
  }

  customElements.define('makana-calendar', MakanaCalendar);
  customElements.define('makana-book', MakanaBook);
  window.Makana = Object.assign(window.Makana || {}, { book: (tour, o) => openCheckout({ ...CONFIG, ...(o || {}), tour }, o || {}) });
})();
