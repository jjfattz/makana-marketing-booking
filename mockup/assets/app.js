/* App shell: navigation, router, overlays, command palette, AI panel, shared charts. */
{
  const MK = window.MK;
  const { icon, esc } = MK;
  const D = MK.data;
  MK.routes = MK.routes || {};
  MK.A = MK.A || {}; // click actions: data-act="name"
  MK.ui = { mode: 'tenant', support: false, sort: {} };
  MK.cleanup = [];

  const NAV = {
    tenant: [
      { items: [['home', 'Overview', 'home']] },
      { label: 'Sell', items: [['pos', 'Point of sale', 'headset'], ['orders', 'Orders', 'receipt', 1], ['bookings', 'Bookings', 'calcheck'], ['customers', 'Customers', 'users']] },
      { label: 'Catalog', items: [['tours', 'Tours', 'compass'], ['categories', 'Categories', 'layers'], ['network', 'Partners & resale', 'share']] },
      { label: 'Grow', items: [['websites', 'Websites', 'globe'], ['promotions', 'Promotions', 'gift'], ['reports', 'Reports', 'bars']] },
      { label: 'Account', items: [['notifications', 'Notifications', 'bell', 4], ['account', 'Settings', 'sliders']] }
    ],
    hq: [
      { label: 'Makana HQ', items: [['hq', 'Platform overview', 'activity'], ['hq-requests', 'Access requests', 'inbox', 3], ['hq-accounts', 'Accounts', 'building'], ['hq-infra', 'Domains & services', 'server'], ['hq-support', 'Support', 'buoy', 2], ['hq-plans', 'Plans & fees', 'wallet'], ['hq-audit', 'Audit log', 'history']] },
      { label: 'Jump to an account', items: [['home', 'Kai Ocean Adventures', 'swap']] }
    ]
  };

  /* ---------- routing ---------- */
  const resolve = () => {
    const h = decodeURIComponent(location.hash.slice(1)) || 'home';
    if (MK.routes[h]) return { name: h, route: MK.routes[h] };
    const i = h.indexOf('-');
    const key = i > 0 ? h.slice(0, i) : h;
    if (MK.routes[key] && MK.routes[key].param) return { name: key, param: h.slice(i + 1), route: MK.routes[key] };
    return { name: 'home', route: MK.routes.home };
  };
  let lastHash = null;
  MK.render = () => {
    MK.cleanup.splice(0).forEach((f) => { try { f(); } catch (e) { /* ignore */ } });
    MK.onTick = null;
    const { name, param, route } = resolve();
    const body = document.body;
    const changed = lastHash !== location.hash;
    const keep = changed ? [] : [...document.querySelectorAll('#view .search input[id]')].filter((i) => i.value).map((i) => [i.id, i.value]);
    lastHash = location.hash;
    body.classList.remove('nav-open');
    if (route.bare) {
      body.classList.add('bare');
      const el = document.getElementById('bare');
      el.innerHTML = route.render(param);
      route.mount && route.mount(el, param);
      document.title = `${route.title} · Makana`;
      return;
    }
    body.classList.remove('bare');
    document.getElementById('bare').innerHTML = '';
    MK.ui.mode = route.hq ? 'hq' : 'tenant';
    body.classList.toggle('hq-mode', MK.ui.mode === 'hq');
    renderSide(route.nav || name);
    renderTop(route, param);
    const view = document.getElementById('view');
    view.innerHTML = route.render(param);
    route.mount && route.mount(view, param);
    keep.forEach(([id, v]) => { const el = document.getElementById(id); if (el && !el.value) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } });
    document.title = `${typeof route.title === 'function' ? route.title(param) : route.title} · Makana`;
    if (changed) window.scrollTo(0, 0);
  };
  window.addEventListener('hashchange', () => { MK.closeLayer(); MK.closePop(); MK.render(); const f = MK._after; MK._after = null; f && f(); });
  /* go to a page, then run something there (open a drawer, a modal…) */
  MK.go = (hash, fn) => { if (location.hash === hash) { fn && fn(); return; } MK._after = fn || null; location.hash = hash; };

  /* ---------- shell ---------- */
  const renderSide = (active) => {
    const hq = MK.ui.mode === 'hq';
    const who = hq ? D.staff : D.me;
    const rail = document.body.classList.contains('rail');
    document.getElementById('side').innerHTML = `
      <div class="side-head">
        <a class="brand" href="${hq ? '#hq' : '#home'}">${MK.logo()}<span class="brand-name fade">Makana<small>${hq ? 'Platform admin' : 'Booking & sites'}</small></span></a>
        <button class="pin-btn fade hide-touch" type="button" data-act="rail-toggle" title="${rail ? 'Keep sidebar open' : 'Collapse sidebar'} ( [ )" aria-label="${rail ? 'Keep sidebar open' : 'Collapse sidebar'}">${icon(rail ? 'pin' : 'collapse')}</button>
      </div>
      <nav class="nav" aria-label="Main">
        ${NAV[hq ? 'hq' : 'tenant'].map((g) => `<div class="nav-group">${g.label ? `<div class="nav-label">${g.label}</div>` : ''}
          ${g.items.map(([k, l, ic, extra]) => `<a href="#${k}" class="${k === active ? 'on' : ''}"${k === active ? ' aria-current="page"' : ''}>${icon(ic)}<span class="lbl fade">${l}</span>${extra ? `<span class="count" aria-label="${extra} new">${extra}</span>` : ''}</a>`).join('')}
        </div>`).join('')}
      </nav>
      <div class="side-foot"><button class="me-btn" type="button" data-act="me" aria-haspopup="menu">${MK.av(who.name, 'sm')}<span class="who fade"><b>${esc(who.name)}</b><span>${esc(who.role)}</span></span>${icon('updown', 'sm fade')}</button></div>`;
  };

  const renderTop = (route, param) => {
    const crumbs = route.crumbs ? route.crumbs(param) : [[null, typeof route.title === 'function' ? route.title(param) : route.title]];
    const hq = MK.ui.mode === 'hq';
    document.getElementById('banner').innerHTML = !hq && MK.ui.support
      ? `<div class="banner">${icon('eye', 'sm')}<span>Support mode: you are viewing <b>${esc(D.account.name)}</b> as Makana staff. Every action is recorded in the audit log.</span><button type="button" data-act="exit-support">Exit</button></div>` : '';
    document.getElementById('top').innerHTML = `
      <button class="icon-btn menu-btn" type="button" data-act="nav-open" aria-label="Open menu">${icon('menu')}</button>
      <div class="crumbs">${crumbs.map(([h, l], i) => i < crumbs.length - 1 ? `<a href="${h}">${esc(l)}</a>${icon('chevr', 'sm')}` : `<b>${esc(l)}</b>`).join('')}</div>
      <button class="search-btn" type="button" data-act="cmd">${icon('search', 'sm')}<span class="lbl-t">Search or jump to…</span><kbd>⌘K</kbd></button>
      <button class="icon-btn ai-btn" type="button" data-act="ai" title="Ask Makana AI" aria-label="Ask Makana AI">${icon('sparkle')}</button>
      <a class="icon-btn hide-sm" href="${hq ? '#hq-support' : '#notifications'}" title="Notifications" aria-label="Notifications">${icon('bell')}<span class="dot"></span></a>
      <button class="btn primary sm" type="button" data-act="new">${icon('plus', 'sm')}<span class="hide-sm">New</span></button>
      <button class="ws-top" type="button" data-act="ws" aria-haspopup="menu" aria-label="Switch workspace: ${hq ? 'Makana HQ' : esc(D.account.name)}" title="Switch workspace">
        ${hq ? MK.logo() : `<span class="thumb">${MK.scene('sunset')}</span>`}<span class="ws-name">${hq ? 'Makana HQ' : esc(D.account.name)}</span>${icon('updown', 'sm')}
      </button>`;
    document.getElementById('tabbar').innerHTML = hq
      ? [['hq', 'Overview', 'activity'], ['hq-requests', 'Requests', 'inbox'], ['hq-accounts', 'Accounts', 'building', 'mid'], ['hq-support', 'Support', 'buoy']].map(tab).join('') + `<button type="button" data-act="nav-open">${icon('menu')}<span>Menu</span></button>`
      : [['home', 'Home', 'home'], ['bookings', 'Bookings', 'calcheck'], ['pos', 'Sell', 'plus', 'mid'], ['orders', 'Orders', 'receipt']].map(tab).join('') + `<button type="button" data-act="nav-open">${icon('menu')}<span>Menu</span></button>`;
    function tab([k, l, ic, cls]) { const on = (route.nav || resolve().name) === k; return `<a href="#${k}" class="${cls || ''} ${on ? 'on' : ''}">${icon(ic)}<span>${l}</span></a>`; }
  };

  /* ---------- overlays ---------- */
  const layer = () => document.getElementById('layer');
  MK.closeLayer = () => { layer().innerHTML = ''; document.body.style.overflow = ''; };
  const open = (html) => {
    layer().innerHTML = `<div class="layer" role="dialog" aria-modal="true"><div class="bd" data-act="close"></div>${html}</div>`;
    document.body.style.overflow = 'hidden';
    /* focus the first text field in the dialog body; otherwise the dialog itself, so the close button isn't ringed */
    const box = layer().querySelector('.modal, .drawer'); if (box) box.tabIndex = -1;
    const f = (matchMedia('(hover: hover)').matches && layer().querySelector('[autofocus], .modal-b input.in:not([readonly]), .drawer-b input.in:not([readonly]), .modal-b textarea, .drawer-b textarea')) || box; // no keyboard pop-up on phones
    f && setTimeout(() => f.focus({ preventScroll: true }), 30);
    return layer().firstElementChild;
  };
  MK.drawer = (title, body, foot = '', o = {}) => open(`<aside class="drawer ${o.wide ? 'wide' : ''}"><div class="drawer-h">${o.lead || ''}<h2>${title}</h2>${o.head || ''}<button class="icon-btn" type="button" data-act="close" aria-label="Close">${icon('x')}</button></div><div class="drawer-b">${body}</div>${foot ? `<div class="drawer-f">${foot}</div>` : ''}</aside>`);
  MK.modal = (title, body, foot = '', o = {}) => open(`<div class="modal ${o.wide ? 'wide' : ''}"><div class="modal-h"><h2>${title}</h2><button class="icon-btn" type="button" data-act="close" aria-label="Close">${icon('x')}</button></div><div class="modal-b">${body}</div>${foot ? `<div class="modal-f">${foot}</div>` : ''}</div>`);
  MK.toast = (msg, ic = 'okc') => {
    const t = document.createElement('div');
    t.className = 'toast'; t.innerHTML = `${icon(ic)}<span>${msg}</span>`;
    document.getElementById('toasts').appendChild(t);
    setTimeout(() => t.remove(), 3600);
  };
  /* popover menus. One permanent listener closes them; the button that opened a menu toggles it */
  let popAnchor = null;
  MK.pop = (anchor, html) => {
    const again = popAnchor === anchor && document.querySelector('.pop');
    MK.closePop();
    if (again) return;
    popAnchor = anchor; anchor.setAttribute('aria-expanded', 'true');
    const r = anchor.getBoundingClientRect();
    const p = document.createElement('div');
    p.className = 'pop'; p.innerHTML = html; p.setAttribute('role', 'menu');
    document.body.appendChild(p);
    const w = p.offsetWidth, h = p.offsetHeight;
    let top = r.bottom + 6;
    if (top + h > innerHeight - 8 && r.top - 6 - h > 8) top = r.top - 6 - h;
    p.style.top = `${Math.max(8, Math.min(top, innerHeight - h - 8))}px`;
    p.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  };
  MK.closePop = () => {
    document.querySelectorAll('.pop').forEach((p) => p.remove());
    if (popAnchor) popAnchor.removeAttribute('aria-expanded');
    popAnchor = null;
  };
  /* capture phase, so it runs before the click's own action: a click outside the open menu (and not on its button) closes it.
     Picking an item inside the menu closes it once the item's action has run, unless that action opened another menu */
  document.addEventListener('click', (e) => {
    const open = document.querySelector('.pop');
    if (!open) return;
    if (open.contains(e.target)) {
      if (e.target.closest('input, select, textarea, label') || !e.target.closest('a, button')) return;
      setTimeout(() => { if (open.isConnected) MK.closePop(); }, 0);
      return;
    }
    if (popAnchor && popAnchor.isConnected && popAnchor.contains(e.target)) return;
    MK.closePop();
  }, true);

  /* ---------- command palette ---------- */
  const cmdItems = () => {
    const pages = [...NAV.tenant, ...NAV.hq.slice(0, 1)].flatMap((g) => g.items).map(([k, l, ic]) => ({ l, ic, href: `#${k}`, sec: 'Pages', s: k.startsWith('hq') ? 'Makana HQ' : '' }));
    const more = [['profile', 'Your profile', 'user'], ['team', 'Team & roles', 'users'], ['emails', 'Email templates', 'mail'], ['payments', 'Payments & payouts', 'card'], ['taxes', 'Taxes & fees', 'percent'], ['developers', 'Developers & embeds', 'code'], ['login', 'Sign-in screen', 'lock'], ['request-access', 'Request access form', 'inbox'], ['welcome', 'New account setup', 'rocket']].map(([k, l, ic]) => ({ l, ic, href: `#${k}`, sec: 'Pages' }));
    const tours = D.tours.map((t) => ({ l: t.name, ic: 'compass', href: `#tour-${t.id}`, sec: 'Tours', s: t.status }));
    const cust = D.customers.map((c) => ({ l: c.name, ic: 'user', act: ['customer', c.id], sec: 'Customers', s: c.email }));
    const ord = D.orders.map((o) => ({ l: `#${o.id} · ${D.cust(o.c).name}`, ic: 'receipt', href: `#order-${o.id}`, sec: 'Orders', s: `${o.status} · ${D.chSrc(o)}` }));
    const acts = [{ l: 'Take a phone booking', ic: 'headset', href: '#pos', sec: 'Actions' }, { l: 'Create a tour', ic: 'plus', href: '#tour-kayak', sec: 'Actions' }, { l: 'Connect a domain', ic: 'globe', href: '#site-kona', sec: 'Actions' }, { l: 'Invite a teammate', ic: 'userplus', href: '#team', sec: 'Actions' }];
    return [...acts, ...pages, ...more, ...tours, ...ord, ...cust];
  };
  MK.A.cmd = () => {
    const el = layer();
    el.innerHTML = `<div class="layer"><div class="bd" data-act="close"></div><div class="cmd" role="dialog" aria-label="Search"><div class="cmd-in">${icon('search')}<input id="cmd-q" placeholder="Search tours, orders, customers, pages…" autocomplete="off"><button class="btn sm ghost" type="button" data-act="close">Esc</button></div><div class="cmd-list" id="cmd-list"></div></div></div>`;
    const all = cmdItems(); let sel = 0, shown = [];
    const draw = (q) => {
      const ql = q.toLowerCase().trim();
      shown = all.filter((i) => !ql || (i.l + ' ' + (i.s || '')).toLowerCase().includes(ql)).slice(0, 40);
      sel = Math.min(sel, Math.max(0, shown.length - 1));
      let sec = '';
      document.getElementById('cmd-list').innerHTML = shown.length ? shown.map((it, i) => {
        const h = it.sec !== sec ? `<div class="cmd-sec">${(sec = it.sec)}</div>` : '';
        return `${h}<button type="button" class="cmd-item ${i === sel ? 'on' : ''}" data-i="${i}">${icon(it.ic, 'sm')}<b style="font-weight:500">${esc(it.l)}</b><span>${esc(it.s || '')}</span></button>`;
      }).join('') : `<p class="muted" style="padding:20px">Nothing matches “${esc(q)}”.</p>`;
    };
    const go = (it) => { MK.closeLayer(); if (!it) return; if (it.href) location.hash = it.href; else MK.A[it.act[0]](null, null, it.act[1]); };
    const q = document.getElementById('cmd-q');
    q.addEventListener('input', () => { sel = 0; draw(q.value); });
    q.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, shown.length - 1); draw(q.value); e.preventDefault(); }
      if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(q.value); e.preventDefault(); }
      if (e.key === 'Enter') go(shown[sel]);
    });
    document.getElementById('cmd-list').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) go(shown[+b.dataset.i]); });
    draw(''); setTimeout(() => q.focus(), 20);
  };

  /* ---------- AI panel (preview of a future feature) ---------- */
  const aiAnswers = {
    seats: () => {
      const rows = [];
      for (let i = 1; i <= 7; i++) { const d = MK.addDays(MK.today, i); for (const dep of D.departures(d)) if (dep.t.source === 'own' && dep.cap > 1) rows.push({ d, dep, free: dep.cap - dep.booked }); }
      rows.sort((a, b) => b.free - a.free);
      return `These own departures in the next 7 days have the most open seats:<ul>${rows.slice(0, 4).map((r) => `<li><b>${esc(r.dep.t.name)}</b>, ${MK.fmtDay(r.d)} ${MK.time12(r.dep.tm)}: ${r.free} of ${r.dep.cap} open</li>`).join('')}</ul><p style="margin-top:8px">Want me to draft a 10% “last seats” code limited to these sessions?</p>`;
    },
    draft: () => `Here’s a first draft for <b>Mokulua Islands Kayak Tour</b>:<p style="margin-top:8px">Paddle from Kailua Beach across turquoise water to the twin Mokulua islands. Your guide covers paddling basics on the sand, then leads a relaxed crossing with time to explore Moku Nui’s beach and watch seabirds nesting on the slopes. Snacks, dry bags and reef-safe sunscreen are included.</p><div class="row" style="margin-top:10px"><a class="btn sm" href="#tour-kayak">Open the tour</a></div>`,
    sales: () => { const paid = D.orders.filter((o) => o.ago < 1440 && o.status !== 'Cancelled'); const tot = paid.reduce((s, o) => s + MK.data.totals(o).total, 0); return `In the last 24 hours you took <b>${paid.length} orders</b> worth <b>${MK.money(tot, true)}</b>. Phone sales were ${paid.filter((o) => o.ch === 'Phone').length} of them, and one payment link (#4603) is still open.`; },
    hq: () => `Maui Sky Zipline’s connected Stripe account is <b>restricted</b> because a verification document expired. Payouts resume once the owner uploads a new one. I can draft the support reply with the Stripe onboarding link.`
  };
  MK.A.ai = () => {
    const hq = MK.ui.mode === 'hq';
    const sugg = hq ? [['hq', 'Why are Maui Sky Zipline’s payouts paused?']] : [['seats', 'Which departures this week have the most empty seats?'], ['draft', 'Draft a description for the Mokulua kayak tour'], ['sales', 'Summarize the last 24 hours of sales']];
    MK.drawer(`Makana AI ${MK.pill('Preview', 'accent', true)}`, `
      <p class="muted">AI is planned for a later version. This panel shows where it lives: one assistant that reads your live tours, availability and orders, and drafts content in your voice. Answers below use this mockup’s sample data.</p>
      <div id="ai-log" class="stack sm"></div>
      <div class="ai-sugg">${sugg.map(([k, q]) => `<button type="button" data-act="ai-ask" data-k="${k}">${icon('sparkle', 'sm')}${esc(q)}</button>`).join('')}</div>`,
      `<form id="ai-form" class="row" style="width:100%"><input class="in" id="ai-q" placeholder="Ask about your bookings, tours or sales…" style="flex:1"><button class="btn primary" type="submit">${icon('send', 'sm')}</button></form>`, { lead: `<span class="ico-tile t-accent">${icon('sparkle')}</span>` });
    document.getElementById('ai-form').addEventListener('submit', (e) => { e.preventDefault(); const q = document.getElementById('ai-q'); if (q.value.trim()) { aiSay(q.value.trim(), 'In the full version I’ll answer this from your live data. For now, try one of the suggested questions.'); q.value = ''; } });
  };
  const aiSay = (q, a) => {
    const log = document.getElementById('ai-log'); if (!log) return;
    log.insertAdjacentHTML('beforeend', `<div class="ai-msg me">${esc(q)}</div>`);
    const typing = document.createElement('div'); typing.className = 'ai-msg bot muted'; typing.textContent = 'Thinking…'; log.appendChild(typing);
    setTimeout(() => { typing.className = 'ai-msg bot'; typing.innerHTML = a; typing.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 650);
  };
  MK.A['ai-ask'] = (el) => aiSay(el.textContent.trim(), aiAnswers[el.dataset.k]());

  /* ---------- shared actions ---------- */
  Object.assign(MK.A, {
    close: () => MK.closeLayer(),
    'nav-open': () => document.body.classList.add('nav-open'),
    'nav-close': () => document.body.classList.remove('nav-open'),
    seg: (el) => { MK.ui[el.dataset.group] = el.dataset.v; MK.render(); },
    copy: (el) => {
      const box = el.closest('.code, .copy-box');
      const txt = box ? (box.dataset.copy || box.textContent.replace(/^Copy/, '').trim()) : '';
      try { navigator.clipboard.writeText(txt).then(() => MK.toast('Copied to clipboard'), () => MK.toast('Select the text to copy it', 'info')); } catch (e) { MK.toast('Select the text to copy it', 'info'); }
    },
    toast: (el) => MK.toast(el.dataset.msg || 'Saved'),
    'exit-support': () => { MK.ui.support = false; location.hash = '#hq-accounts'; MK.toast('Support session ended and logged'); },
    ws: (el) => MK.pop(el, `
      <div class="pop-sec">Workspaces</div>
      <a href="#home" class="pop-i">${MK.scene ? `<span class="thumb s40" style="width:28px;height:28px;border-radius:7px">${MK.scene('sunset')}</span>` : ''}<span><b>${esc(D.account.name)}</b><small>Operator + reseller</small></span>${MK.ui.mode === 'tenant' ? icon('check', 'sm') : ''}</a>
      <a href="#home" class="pop-i" data-act="toast" data-msg="Aloha Concierge is a sample reseller workspace"><span class="ico-tile" style="width:28px;height:28px">${icon('building', 'sm')}</span><span><b>Aloha Concierge</b><small>Reseller · you’re a member</small></span></a>
      <div class="pop-sep"></div>
      <a href="#hq" class="pop-i hq-i">${MK.logo()}<span><b>Makana HQ</b><small>Platform admin · staff only</small></span>${MK.ui.mode === 'hq' ? icon('check', 'sm') : ''}</a>
      <div class="pop-sep"></div>
      <a href="#request-access" class="pop-i">${icon('plus', 'sm')}<span>Request a new business account</span></a>
      <a href="#login" class="pop-i">${icon('logout', 'sm')}<span>Sign out</span></a>`),
    new: (el) => MK.pop(el, MK.ui.mode === 'hq' ? `
      <a class="pop-i" href="#hq-requests">${icon('inbox', 'sm')}<span>Review access requests</span></a>
      <button class="pop-i" type="button" data-act="hq-new-account">${icon('building', 'sm')}<span>Create account manually</span></button>
      <button class="pop-i" type="button" data-act="ticket-new">${icon('buoy', 'sm')}<span>Open a support ticket</span></button>` : `
      <a class="pop-i" href="#pos">${icon('headset', 'sm')}<span>Phone booking</span><kbd>N</kbd></a>
      <a class="pop-i" href="#tour-kayak">${icon('compass', 'sm')}<span>Tour</span></a>
      <button class="pop-i" type="button" data-act="go-act" data-h="#tour-turtle" data-a="avail-bulk">${icon('calplus', 'sm')}<span>Availability for a tour</span></button>
      <button class="pop-i" type="button" data-act="go-act" data-h="#categories" data-a="cat" data-id="new">${icon('layers', 'sm')}<span>Category</span></button>
      <button class="pop-i" type="button" data-act="customer" data-id="new">${icon('user', 'sm')}<span>Customer</span></button>
      <button class="pop-i" type="button" data-act="go-act" data-h="#promotions" data-a="promo-edit">${icon('tag', 'sm')}<span>Promo code</span></button>
      <button class="pop-i" type="button" data-act="go-act" data-h="#promotions" data-a="gc-issue">${icon('gift', 'sm')}<span>Gift card</span></button>
      <button class="pop-i" type="button" data-act="go-act" data-h="#websites" data-a="site-new">${icon('globe', 'sm')}<span>Website</span></button>
      <button class="pop-i" type="button" data-act="go-act" data-h="#team" data-a="invite">${icon('userplus', 'sm')}<span>Invite teammate</span></button>`),
    'go-act': (el) => { const d = { ...el.dataset }; MK.go(d.h, () => MK.A[d.a]({ dataset: d, closest: () => null })); },
    sort: (el) => {
      const th = el.closest('th'); const cur = th && th.getAttribute('aria-sort');
      const tid = el.dataset.tid, i = +el.dataset.i;
      MK.ui.sort[tid] = [i, cur ? (cur === 'ascending' ? 'desc' : 'asc') : el.dataset.d];
      MK.render();
      const b = document.querySelector(`[data-act="sort"][data-tid="${tid}"][data-i="${i}"]`); b && b.focus({ preventScroll: true });
    },
    'rail-toggle': () => {
      const on = !document.body.classList.contains('rail');
      document.body.classList.toggle('rail', on);
      try { localStorage.setItem('makana.sidebar', on ? 'rail' : 'open'); } catch (e) { /* storage blocked */ }
      if (document.activeElement) document.activeElement.blur();
      MK.closePop(); MK.render();
      MK.toast(on ? 'Sidebar collapsed · hover the icons to open it' : 'Sidebar kept open', 'sidebar');
    },
    me: (el) => {
      const hq = MK.ui.mode === 'hq'; const who = hq ? D.staff : D.me;
      const rail = document.body.classList.contains('rail');
      MK.pop(el, `<div class="me-h">${MK.av(who.name)}<span><b>${esc(who.name)}</b><span>${esc(who.email)}</span></span></div>
        <div class="pop-sep"></div>
        <a class="pop-i" href="#profile">${icon('user', 'sm')}<span>Your profile</span></a>
        <a class="pop-i" href="#alerts">${icon('bell', 'sm')}<span>Your notification settings</span></a>
        ${hq ? '' : `<a class="pop-i" href="#team">${icon('users', 'sm')}<span>Team & roles</span></a>`}
        <div class="pop-sep"></div>
        <button class="pop-i hide-touch" type="button" data-act="rail-toggle">${icon('sidebar', 'sm')}<span>${rail ? 'Keep sidebar open' : 'Collapse sidebar'}</span><kbd>[</kbd></button>
        <button class="pop-i" type="button" data-act="shortcuts">${icon('keyboard', 'sm')}<span>Keyboard shortcuts</span><kbd>?</kbd></button>
        <button class="pop-i" type="button" data-act="help">${icon('help', 'sm')}<span>Help & support</span></button>
        <a class="pop-i" href="#request-access">${icon('plus', 'sm')}<span>Add another business</span></a>
        <div class="pop-sep"></div>
        <a class="pop-i" href="#login">${icon('logout', 'sm')}<span>Sign out</span></a>`);
    },
    shortcuts: () => MK.modal('Keyboard shortcuts', `<div class="keys">${[['Search and jump anywhere', '⌘ K'], ['Search (when not typing)', '/'], ['New phone booking', 'N'], ['Collapse or open the sidebar', '['], ['Show this list', '?'], ['Close a panel or dialog', 'Esc']].map(([a, k]) => `<span>${a}</span><span>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join(' ')}</span>`).join('')}</div>`, btn('Close', { act: 'close' })),
    help: () => MK.modal('Help & support', `<div class="grid g2">${[['doc', 'Help center', 'Guides for tours, availability, websites and payments'], ['sms', 'Chat with Makana', 'Weekdays 6 AM – 6 PM Hawaii time'], ['calendar', 'Book a setup call', '30 minutes with an onboarding specialist'], ['activity', 'System status', 'All systems working']].map(([ic, a, b]) => `<button type="button" class="opt" data-act="toast" data-msg="${a} opens here" style="text-align:left;background:var(--panel)"><span class="ico-tile">${icon(ic)}</span><span><b>${a}</b><span>${b}</span></span></button>`).join('')}</div>
      <div class="stack sm"><div class="lbl">Or send us a message</div>${MK.input('hp-s', '', { ph: 'Subject' })}${MK.ta('hp-m', '', { ph: 'What can we help with? Screenshots help.', h: 90 })}</div>`, `${btn('Cancel', { act: 'close' })}${btn('Send message', { kind: 'primary', act: 'done', data: { msg: 'Message sent · we usually reply within an hour' } })}`),
    done: (el) => { MK.closeLayer(); MK.toast(el.dataset.msg || 'Saved'); },
  });

  /* customer drawer is reachable from many pages */
  MK.A.customer = (el, e, idArg) => {
    const id = idArg || el.dataset.id;
    if (id === 'new') {
      MK.drawer('New customer', `<div class="fgrid">${MK.field('First name', MK.input('nc-f', '', { ph: 'Maya' }))}${MK.field('Last name', MK.input('nc-l', '', { ph: 'Thompson' }))}${MK.field('Email', MK.input('nc-e', '', { type: 'email', ph: 'name@example.com' }), '', 'full')}${MK.field('Mobile', MK.input('nc-p', '', { type: 'tel', ph: '(808) 555-0100' }), 'Used for payment links and day-of texts', 'full')}${MK.field('Tags', MK.input('nc-t', '', { ph: 'Kamaʻāina, VIP' }), '', 'full')}</div>${MK.toggleRow('nc-m', 'Email marketing consent', 'Customer agreed to receive offers', false)}`, `${MK.btn('Cancel', { act: 'close' })}${MK.btn('Save customer', { kind: 'primary', act: 'done', data: { msg: 'Customer saved' } })}`);
      return;
    }
    const c = D.cust(id); if (!c) return;
    const ords = D.orders.filter((o) => o.c === id);
    if (id.startsWith('x') && D.order(id.slice(1))) ords.push(D.order(id.slice(1)));
    MK.drawer(esc(c.name), `
      <div class="row">${MK.av(c.name, 'lg')}<div class="grow"><div class="row tight">${c.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('') || '<span class="muted">No tags</span>'}</div><p class="muted" style="margin-top:6px">Customer since ${MK.fmtDate(MK.addDays(MK.today, -40 - c.orders * 30), { month: 'long', year: 'numeric' })} · first came from ${esc(c.src)}</p></div></div>
      <div class="kpis">${MK.kpi('Lifetime value', MK.money(c.ltv))}${MK.kpi('Orders', c.orders)}${MK.kpi('Avg party', '3.2')}</div>
      <dl class="dl"><dt>Email</dt><dd>${esc(c.email)}</dd><dt>Mobile</dt><dd class="nowrap">${esc(c.phone)}</dd><dt>Marketing</dt><dd>${c.orders > 2 ? 'Subscribed' : 'Not subscribed'}</dd><dt>Waiver</dt><dd>Signed ${MK.fmtDate(MK.addDays(MK.today, -c.last - 1))}</dd></dl>
      <div><h3 style="margin-bottom:8px">Orders</h3><div class="card">${ords.map((o) => { const t = D.totals(o); return `<a class="list-row" href="#order-${o.id}"><span class="thumb s40">${MK.scene(D.tour(o.lines[0].t).scene)}</span><span class="grow"><b>#${o.id}</b><span class="sub" style="display:block">${esc(D.tour(o.lines[0].t).name)}${o.lines.length > 1 ? ` + ${o.lines.length - 1} more` : ''} · ${esc(D.chSrc(o))}</span></span><span class="num">${MK.money(t.total, true)}</span>${MK.pill(o.status, D.statusTone[o.status])}</a>`; }).join('') || '<p class="muted" style="padding:14px 16px">Older orders were imported from the previous system.</p>'}</div></div>
      ${MK.field('Internal note', `<textarea class="ta" id="cn-note" placeholder="Only your team sees this">${c.tags.includes('VIP') ? 'Prefers front seats on the catamaran. Always books for family of 5.' : ''}</textarea>`)}`,
      `${MK.btn('Message', { icon: 'sms', act: 'message', data: { name: c.name, phone: c.phone, email: c.email } })}${MK.btn('New order for customer', { icon: 'headset', kind: 'primary', act: 'pos-for', data: { id: c.id } })}`);
  };
  MK.A['pos-for'] = (el) => { if (MK.posState) MK.posState.cust = el.dataset.id; MK.closeLayer(); MK.go('#pos', () => MK.render()); };

  /* ---------- shared dialogs ---------- */
  const btn = MK.btn;
  /* confirm: pass a callback; the dialog's main button runs it */
  MK.confirm = (title, body, label, fn, o = {}) => {
    MK._confirm = fn;
    MK.modal(title, body, `${btn('Cancel', { act: 'close' })}${btn(label, { kind: o.danger ? 'primary danger-solid' : 'primary', act: 'confirm-go' })}`, o);
  };
  MK.A['confirm-go'] = () => { const f = MK._confirm; MK._confirm = null; MK.closeLayer(); f && f(); };

  /* message a guest or a group, by text and/or email */
  MK.A.message = (el) => {
    const d = el.dataset || {};
    const who = d.name || 'this guest';
    const first = who.split(' ')[0];
    MK.modal(`Message ${esc(who)}`, `
      <div class="row tight">${d.phone ? `<span class="chip">${icon('sms', 'sm')}${esc(d.phone)}</span>` : ''}${d.email ? `<span class="chip">${icon('mail', 'sm')}${esc(d.email)}</span>` : ''}</div>
      ${MK.field('Send as', `<div class="seg" id="msg-ch">${[['sms', 'Text'], ['email', 'Email'], ['both', 'Both']].map(([k, l]) => `<button type="button" class="${k === 'sms' ? 'on' : ''}" data-v="${k}">${l}</button>`).join('')}</div>`)}
      ${MK.field('Start from', MK.select('msg-tpl', ['Write your own', 'Pickup time change', 'Meeting point change', 'Weather update', 'Running late? We can wait 10 minutes'], 'Write your own'))}
      ${MK.field('Message', MK.ta('msg-body', `Aloha ${first}! `, { h: 110 }), '<span id="msg-cnt">0</span> characters · texts over 160 characters send as 2 messages')}
      ${btn('Rewrite with AI', { size: 'sm', icon: 'sparkle', cls: 'ai-btn', act: 'toast', data: { msg: 'AI rewriting is planned for a later version' } })}`,
      `${btn('Cancel', { act: 'close' })}${btn('Send', { kind: 'primary', icon: 'send', act: 'done', data: { msg: `Message sent to ${first}` } })}`);
    const body = document.getElementById('msg-body'), cnt = document.getElementById('msg-cnt');
    const upd = () => (cnt.textContent = body.value.length); body.addEventListener('input', upd); upd();
    document.getElementById('msg-ch').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; document.querySelectorAll('#msg-ch button').forEach((x) => x.classList.toggle('on', x === b)); });
    const tpls = { 'Pickup time change': `Aloha ${first}! Your pickup moves to 6:50 AM at the same stop. See you soon! – Kai Ocean`, 'Meeting point change': `Aloha ${first}! Today we board at Pier 4 instead of Pier 2, same time. Look for the coral flag. – Kai Ocean`, 'Weather update': `Aloha ${first}, ocean conditions look good for today. Bring a light jacket for the ride back. – Kai Ocean`, 'Running late? We can wait 10 minutes': `Aloha ${first}, we noticed you haven’t checked in yet. We can hold the boat for 10 minutes. Call (808) 555-0110. – Kai Ocean` };
    document.getElementById('msg-tpl').addEventListener('change', (e) => { if (tpls[e.target.value]) { body.value = tpls[e.target.value]; upd(); } });
  };

  /* export anything: pick range, format and columns */
  const EXP = { orders: ['Order number', 'Created', 'Customer', 'Email', 'Channel', 'Website or source', 'Status', 'Subtotal', 'Tax', 'Fees', 'Total', 'Paid'], bookings: ['Booking number', 'Order number', 'Tour', 'Booking date', 'Time', 'Created', 'Guests', 'Lead guest', 'Channel', 'Status', 'Checkout answers'], customers: ['Name', 'Email', 'Phone', 'Tags', 'Orders', 'Lifetime value', 'Marketing consent'], reports: ['Date', 'Revenue', 'Orders', 'Guests', 'Website', 'Channel', 'Tour'], audit: ['When', 'Who', 'Action', 'IP address'] };
  MK.A.export = (el) => {
    const what = (el.dataset && el.dataset.what) || 'orders';
    const cols = EXP[what] || EXP.orders;
    MK.modal(`Export ${what}`, `<div class="fgrid">${MK.field('Date range', MK.select('ex-r', ['Last 7 days', 'Last 30 days', 'This month', 'Last month', 'This year', 'All time', 'Custom…'], 'Last 30 days'))}${MK.field('Format', MK.select('ex-f', ['CSV', 'Excel (.xlsx)', 'PDF'], 'CSV'))}</div>
      <div><div class="lbl" style="margin-bottom:8px">Columns</div><div class="grid g2" style="gap:8px">${cols.map((c) => MK.check(c, true)).join('')}</div></div>
      ${MK.toggleRow('ex-mail', 'Email it to me when it’s ready', 'Large exports can take a few minutes', false)}
      <div class="prog" id="ex-prog" hidden><i></i></div>`,
      `${btn('Cancel', { act: 'close' })}${btn('Export', { kind: 'primary', icon: 'download', act: 'export-go', data: { what } })}`);
  };
  MK.A['export-go'] = (el) => {
    const p = document.getElementById('ex-prog'); if (!p) return; p.hidden = false; el.disabled = true;
    let v = 0; const iv = setInterval(() => { v += 25; p.firstElementChild.style.width = v + '%'; if (v >= 100) { clearInterval(iv); MK.closeLayer(); MK.toast(`${el.dataset.what}-${MK.dayKey(MK.today)}.csv is ready`, 'download'); } }, 220);
  };

  /* date range chips */
  MK.A.range = (el) => {
    const key = el.dataset.key || 'range';
    MK.pop(el, ['Today', 'Last 7 days', 'Last 30 days', 'This month', 'Last month', 'This year'].map((x) => `<button type="button" class="pop-i" data-act="range-set" data-key="${key}" data-v="${x}">${icon('calendar', 'sm')}<span>${x}</span>${(MK.ui[key] || 'Last 30 days') === x ? icon('check', 'sm') : ''}</button>`).join('') + `<div class="pop-sep"></div><button type="button" class="pop-i" data-act="range-custom" data-key="${key}">${icon('edit', 'sm')}<span>Custom range…</span></button>`);
  };
  MK.A['range-set'] = (el) => { MK.ui[el.dataset.key] = el.dataset.v; MK.render(); };
  MK.A['range-custom'] = (el) => { const key = el.dataset.key; MK.modal('Custom date range', `<div class="fgrid">${MK.field('From', MK.input('rg-a', MK.dayKey(MK.addDays(MK.today, -14)), { type: 'date' }))}${MK.field('To', MK.input('rg-b', MK.dayKey(MK.today), { type: 'date' }))}</div>${MK.field('Dates are', MK.select('rg-k', ['Created date', 'Booking (trip) date'], 'Created date'))}`, `${btn('Cancel', { act: 'close' })}${btn('Apply', { kind: 'primary', act: 'range-apply', data: { key } })}`); };
  MK.A['range-apply'] = (el) => { const a = document.getElementById('rg-a').value, b = document.getElementById('rg-b').value; MK.ui[el.dataset.key] = `${MK.fmtDate(new Date(a + 'T00:00'))} – ${MK.fmtDate(new Date(b + 'T00:00'))}`; MK.closeLayer(); MK.render(); };

  /* ---------- charts ---------- */
  const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)); const f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
  MK.columns = (el, data, o = {}) => {
    const fmt = o.fmt || ((v) => MK.compact(v));
    const draw = () => {
      const W = el.clientWidth, H = el.clientHeight; if (!W) return;
      const m = { l: 48, r: 6, t: 12, b: 26 };
      const iw = W - m.l - m.r, ih = H - m.t - m.b;
      const step = nice(Math.max(...data.map((d) => d.v)) / 4), max = step * 4;
      const bw = iw / data.length, w = Math.max(3, Math.min(24, bw * 0.64)), y0 = m.t + ih;
      let s = '';
      for (let i = 0; i <= 4; i++) { const y = y0 - (ih * i) / 4; s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" stroke="${i ? 'var(--grid)' : 'var(--line-2)'}" stroke-width="1"/><text x="${m.l - 8}" y="${y + 4}" text-anchor="end">${fmt(step * i)}</text>`; }
      const every = Math.ceil(56 / bw);
      data.forEach((d, i) => {
        const x = m.l + bw * i + (bw - w) / 2, h = (ih * d.v) / max, r = Math.min(4, h, w / 2), y = y0 - h;
        s += h > 0 ? `<path d="M${x},${y0}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y0}Z" fill="var(--chart)" opacity="${d.partial ? 0.45 : 1}"/>` : '';
        if ((data.length - 1 - i) % every === 0) s += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${esc(d.short || d.label)}</text>`;
        s += `<rect x="${m.l + bw * i}" y="${m.t}" width="${bw}" height="${ih}" fill="transparent" data-i="${i}"/>`;
      });
      el.innerHTML = `<svg role="img" aria-label="${esc(o.label || 'Chart')}">${s}</svg><div class="tip" hidden></div>`;
      const tip = el.querySelector('.tip');
      el.querySelector('svg').onpointermove = (e) => {
        const i = e.target.dataset && e.target.dataset.i; if (i == null) { tip.hidden = true; return; }
        const d = data[+i]; tip.hidden = false;
        tip.innerHTML = `<b>${o.money === false ? MK.n(d.v) : MK.money(d.v)}</b>${esc(d.label)}${d.partial ? ' · so far' : ''}`;
        tip.style.left = `${Math.min(W - 60, Math.max(60, m.l + bw * i + bw / 2))}px`; tip.style.top = `${y0 - (ih * d.v) / max}px`;
      };
      el.querySelector('svg').onpointerleave = () => { tip.hidden = true; };
    };
    const ro = new ResizeObserver(draw); ro.observe(el); MK.cleanup.push(() => ro.disconnect());
  };
  MK.series = (days, seed, base) => {
    const r = MK.rng(seed); const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = MK.addDays(MK.today, -i); const wk = d.getDay() === 0 || d.getDay() === 6 ? 1.25 : 1;
      out.push({ label: MK.fmtDay(d), short: days > 31 ? MK.fmtDate(d) : String(d.getDate()), v: Math.round(base * wk * (0.75 + r() * 0.5) * (1 + (days - i) / days * 0.18) * (i === 0 ? 0.55 : 1)), partial: i === 0 });
    }
    return out;
  };

  /* ---------- global events ---------- */
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (a && MK.A[a.dataset.act]) {
      if (a.tagName === 'A' && a.getAttribute('href') && a.dataset.act === 'toast') { /* allow nav + toast */ }
      else if (a.tagName === 'A') e.preventDefault();
      MK.A[a.dataset.act](a, e);
      return;
    }
    const row = e.target.closest('[data-href]');
    if (row && !e.target.closest('a, button, input, label, select')) location.hash = row.dataset.href;
    if (e.target.closest('.scrim')) document.body.classList.remove('nav-open');
  });
  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
    const bare = document.body.classList.contains('bare');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); MK.A.cmd(); }
    else if (e.key === 'Escape') { MK.closeLayer(); MK.closePop(); document.body.classList.remove('nav-open'); }
    else if (typing || e.metaKey || e.ctrlKey || e.altKey || bare || document.getElementById('layer').firstElementChild) return;
    else if (e.key === '/') { e.preventDefault(); MK.A.cmd(); }
    else if (e.key === '[') { e.preventDefault(); MK.A['rail-toggle'](); }
    else if (e.key === '?') { e.preventDefault(); MK.A.shortcuts(); }
    else if (e.key.toLowerCase() === 'n' && MK.ui.mode === 'tenant') { e.preventDefault(); location.hash = '#pos'; }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.sortTid != null) { const [i, d] = t.value.split(':'); if (t.value) MK.ui.sort[t.dataset.sortTid] = [+i, d]; else delete MK.ui.sort[t.dataset.sortTid]; MK.render(); }
    else if (t.dataset.ui) { MK.ui[t.dataset.ui] = t.type === 'checkbox' ? t.checked : t.value; MK.render(); }
  });
  setInterval(() => { if (MK.onTick && !document.hidden) MK.onTick(); }, 6500);

  MK.boot = () => {
    let pref = null;
    try { pref = localStorage.getItem('makana.sidebar'); } catch (e) { /* storage blocked */ }
    /* collapsed to icons by default; touch-only screens default to open because they can't hover */
    document.body.classList.toggle('rail', pref ? pref === 'rail' : !matchMedia('(hover: none)').matches);
    MK.injectIcons(); MK.render();
  };
}
