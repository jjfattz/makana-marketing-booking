/* Overview, notifications, reports and promotions. */
{
  const MK = window.MK; const D = MK.data;
  const { icon, esc, money, pill, btn, card, ph } = MK;
  const R = MK.routes;

  /* shared: a departure row in the schedule list (used by Overview and Bookings) */
  MK.depRow = (dep, date, o = {}) => {
    const now = new Date();
    const [h, m] = dep.tm.split(':').map(Number);
    const at = new Date(date); at.setHours(h, m);
    const past = at < now && MK.sameDay(date, now) && (now - at) / 36e5 > 1;
    const nowish = MK.sameDay(date, now) && Math.abs(now - at) / 36e5 <= 1;
    const t = dep.t, full = dep.booked >= dep.cap;
    const guests = t.id === 'charter' ? 6 : dep.booked;
    const inn = past ? guests : nowish ? Math.round(guests * 0.6) : 0;
    const [time, ampm] = MK.time12(dep.tm).split(' ');
    return `<div class="dep ${past ? 'past' : ''} ${nowish ? 'now' : ''}" data-key="${dep.key}">
      <div class="tm">${time}<small>${ampm}${nowish ? ' · boarding' : ''}</small></div>
      <div class="bd2"><div class="hd">
        <span class="thumb s40">${MK.scene(t.scene)}</span>
        <span class="nm"><b>${esc(t.name)}</b><span>${t.source === 'resale' ? `Resold · ${esc(t.supplier)}` : `${esc(t.resource)} · ${esc(dep.guide)}`}</span></span>
        <span class="cap"><span>${t.id === 'charter' ? MK.meter(1) : MK.meter(dep.booked / dep.cap)}</span><span class="num"><b>${t.id === 'charter' ? 'Private' : `${dep.booked}/${dep.cap}`}</b>${t.id !== 'charter' && full ? ' · full' : ''}${dep.held ? ` · ${dep.held} held` : ''}</span></span>
        ${o.expand ? btn(o.open ? 'Hide guests' : `Guests · ${inn}/${guests} in`, { size: 'sm', act: 'manifest', data: { key: dep.key }, icon: 'usercheck' }) : `<span class="pill ${inn === guests ? 't-ok' : 't-mute'}">${inn}/${guests} checked in</span>`}
      </div>${o.open ? o.open : ''}</div></div>`;
  };

  /* ---------------- Overview ---------------- */
  R.home = {
    title: 'Overview',
    render() {
      const deps = D.departures(MK.today);
      const guests = deps.reduce((s, d) => s + (d.t.id === 'charter' ? 6 : d.booked), 0);
      const sunset = deps.find((d) => d.t.id === 'sunset');
      const today24 = D.orders.filter((o) => o.ago < 1440 && !['Cancelled', 'Refunded'].includes(o.status));
      const sold = today24.reduce((s, o) => s + D.totals(o).total, 0);
      let cap = 0, bk = 0;
      for (let i = 0; i < 7; i++) for (const d of D.departures(MK.addDays(MK.today, i))) if (d.t.source === 'own' && d.cap > 1) { cap += d.cap; bk += d.booked; }
      const range = MK.ui.homeRange || '30';
      const series = MK.series(+range, 42 + +range, range === '90' ? 15500 : 16200);
      const total = series.reduce((s, d) => s + d.v, 0);
      const mix = [['Websites', 0.58, 'c1', [['kaioceanhawaii.com', 0.51], ['whales.kaioceanhawaii.com', 0.07]]], ['Phone (POS)', 0.19, 'c2'], ['Resellers', 0.15, 'c3'], ['Partner embeds', 0.08, 'c4']];
      MK._series = series;
      return `
      <div class="hello"><div class="t"><h1>${guests} guests across ${deps.length} departures today</h1>
        <p class="muted" style="margin-top:6px;font-size:14.5px">${MK.fmtDate(MK.today, { weekday: 'long', month: 'long', day: 'numeric' })} · Sunset Sail has ${sunset ? sunset.cap - sunset.booked : 0} seats left · 1 payment link waiting</p></div>
        <div class="row">${btn('Open manifest', { icon: 'calcheck', href: '#bookings' })}${btn('Phone booking', { icon: 'headset', kind: 'primary', href: '#pos' })}</div></div>
      <div class="kpis" style="margin-bottom:16px">
        ${MK.kpi('Sold in the last 24 h', money(sold, true), '+12% vs last week', true, [3, 5, 4, 6, 5, 7, 6, 8, 7, 9, 8, 10])}
        ${MK.kpi('Guests today', guests, `${deps.length} departures`, true)}
        ${MK.kpi('Seats filled, next 7 days', MK.pct(bk / cap, 0), '+4 pts vs last week', true, [62, 64, 63, 66, 68, 67, 70, 72, 71, 74, 76, 78])}
        ${MK.kpi('Open payment links', '1', `${money(412.5, true)} waiting`, false)}
      </div>
      <div class="grid g-main">
        <div class="stack">
          <section class="card"><div class="card-h"><h2>Revenue, last ${range} days</h2>${MK.seg('homeRange', [['30', '30 days'], ['90', '90 days']], range)}</div>
            <div class="card-b"><div class="row" style="gap:8px 16px;margin-bottom:6px"><span style="font:700 26px var(--display);letter-spacing:-.02em">${money(total)}</span><span class="d up" style="font-weight:600;font-size:13px">+18% vs prior ${range} days</span><span class="spacer"></span><span class="muted" style="font-size:12.5px">Paid orders, before refunds · today is partial</span></div>
            <div class="chart" id="rev-chart"></div></div></section>
          <section class="card"><div class="card-h"><h2>Today’s departures</h2><span class="live">Live</span>${btn('Manifests', { size: 'sm', href: '#bookings', icon: 'chevr' })}</div>
            <div class="card-b flush"><div class="sched">${deps.slice(0, 7).map((d) => MK.depRow(d, MK.today)).join('')}</div></div></section>
        </div>
        <div class="stack">
          <section class="card"><div class="card-h"><h2>Finish setting up</h2><span class="muted num">5 of 6</span></div><div class="card-b">
            <div class="meter ok tall" style="margin-bottom:10px"><i style="width:83%"></i></div>
            ${[['Business profile', 1, '#account'], ['Stripe payouts connected', 1, '#payments'], ['First tour published', 1, '#tours'], ['Tax rates set', 1, '#taxes'], ['Website live on your domain', 1, '#site-main'], ['Point konanightdives.com at Makana', 0, '#site-kona']].map(([l, d, h]) => `<a class="check" href="${h}">${icon(d ? 'okc' : 'clock', d ? 'up' : '')}<span style="flex:1;${d ? 'color:var(--muted)' : 'font-weight:600'}">${l}</span>${d ? '' : icon('chevr', 'sm')}</a>`).join('')}
          </div></section>
          <section class="card"><div class="card-h"><h2>Needs attention</h2></div><div class="card-b flush">
            <a class="list-row" href="#order-4603"><span class="ico-tile t-warn">${icon('link')}</span><span class="grow"><b>Payment link not paid yet</b><span class="sub" style="display:block">#4603 · Daniel Okafor · opened 14 min ago</span></span><span class="num">${money(412.5, true)}</span></a>
            <a class="list-row" href="#tour-sunset"><span class="ico-tile t-accent">${icon('alert')}</span><span class="grow"><b>Sunset Sail almost full</b><span class="sub" style="display:block">Turn on the waitlist or add the 2nd boat</span></span></a>
            <a class="list-row" href="#site-kona"><span class="ico-tile t-info">${icon('globe')}</span><span class="grow"><b>DNS not detected yet</b><span class="sub" style="display:block">konanightdives.com · checked 3 min ago</span></span></a>
            <a class="list-row" href="#tour-manta"><span class="ico-tile t-mute">${icon('refresh')}</span><span class="grow"><b>Supplier changed availability</b><span class="sub" style="display:block">Kona Reef Co. closed Tuesdays · 0 bookings affected</span></span></a>
          </div></section>
          <section class="card"><div class="card-h"><h2>Live activity</h2><span class="live">Live</span></div><div class="card-b flush" id="feed">
            ${D.orders.slice(0, 4).map((o) => feedRow(o.ago, D.cust(o.c).name, D.tour(o.lines[0].t).name, D.chLabel(o), D.totals(o).total, false, `#order-${o.id}`)).join('')}
          </div></section>
          <section class="card"><div class="card-h"><h2>Sales by channel, 30 days</h2></div><div class="card-b stack sm">
            <div class="segbar" role="img" aria-label="${mix.map(([l, v]) => `${l} ${Math.round(v * 100)}%`).join(', ')}">${mix.map(([l, v, c]) => `<i class="${c}" style="width:${v * 100}%" title="${l} ${Math.round(v * 100)}%"></i>`).join('')}</div>
            <div style="display:grid;gap:6px">${mix.map(([l, v, c, subs]) => `<div class="row" style="font-size:13.5px;flex-wrap:nowrap"><span class="legend"><span><i class="${c}"></i>${l}</span></span><span class="spacer"></span><span class="num">${money(Math.round(total * v))}</span><span class="num muted" style="width:3em;text-align:right">${Math.round(v * 100)}%</span></div>${subs ? `<div class="subrows">${subs.map(([d, sv]) => `<div class="row" style="flex-wrap:nowrap"><a href="#site-${d.startsWith('whales') ? 'whales' : 'main'}" class="grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${d}</a><span class="num">${money(Math.round(total * sv))}</span><span class="num" style="width:3em;text-align:right">${Math.round(sv * 100)}%</span></div>`).join('')}</div>` : ''}`).join('')}</div>
          </div></section>
        </div>
      </div>`;
    },
    mount() {
      MK.columns(document.getElementById('rev-chart'), MK._series, { label: 'Daily revenue' });
      const pool = [['turtle', 'Website · kaioceanhawaii.com', 2], ['whale', 'Phone (POS) · Tina Alvarez', 4], ['sunset', 'Reseller · Aloha Concierge', 2], ['whale', 'Website · whales.kaioceanhawaii.com', 3], ['luau', 'Partner embed · Halekai Hotel', 2]];
      let k = 0;
      MK.onTick = () => {
        const feed = document.getElementById('feed'); if (!feed) return;
        const r = MK.rng(Date.now()); const [tid, ch, n] = pool[k++ % pool.length]; const t = D.tour(tid);
        feed.insertAdjacentHTML('afterbegin', feedRow(0, D.nameAt(r), t.name, ch, t.price * n * 1.047 + (t.harbor ? 3 * n : 0), true));
        while (feed.children.length > 5) feed.lastElementChild.remove();
      };
    }
  };
  function feedRow(ago, who, tour, ch, amt, fresh, href) {
    const tag = href ? 'a' : 'div';
    return `<${tag} class="list-row ${fresh ? 'flash' : ''}"${href ? ` href="${href}"` : ''}>${MK.av(who, 'sm')}<span class="grow" style="font-size:13.5px"><b>${esc(who)}</b> booked ${esc(tour)}<span class="sub" style="display:block">${esc(ch)} · ${MK.rel(ago)}</span></span><span class="num" style="font-weight:600">${money(amt, true)}</span></${tag}>`;
  }

  /* ---------------- Notifications ---------------- */
  R.notifications = {
    title: 'Notifications',
    render() {
      const f = MK.ui.nf || 'All';
      const list = D.notifs.filter((n) => f === 'All' || (f === 'Unread' ? n.unread : n.kind === f));
      const groups = [['Today', list.filter((n) => n.m < 720)], ['Earlier', list.filter((n) => n.m >= 720)]];
      return `${ph('Notifications', 'Everything that happened across bookings, payments, websites and your team. Choose what reaches your inbox or phone in notification rules.', `${btn('Mark all as read', { icon: 'check', act: 'notif-read' })}${btn('Notification rules', { icon: 'sliders', href: '#alerts' })}`)}
      <div class="grid g-main">
        <section class="card"><div class="toolbar">${MK.seg('nf', ['All', 'Unread', 'Bookings', 'Payments', 'Websites', 'System'].map((x) => [x, x]), f)}</div>
          ${groups.filter((g) => g[1].length).map(([g, items]) => `<div class="nav-label" style="padding:12px 16px 2px">${g}</div>${items.map((n) => `<a class="list-row" href="${n.href}" style="align-items:flex-start"><span class="ico-tile t-${n.tone}">${icon(n.ic)}</span><span class="grow"><b>${esc(n.t)}</b><span class="sub" style="display:block;font-size:13.5px;margin-top:2px">${esc(n.b)}</span></span><span class="muted nowrap" style="font-size:12.5px">${MK.rel(n.m)}</span>${n.unread ? '<span class="nav count" style="width:8px;height:8px;padding:0;border-radius:50%;background:var(--accent);margin-top:6px"></span>' : ''}</a>`).join('')}`).join('') || MK.empty('bell', 'You’re all caught up', 'Nothing in this filter right now.')}
        </section>
        <div class="stack">
          ${card('Where alerts go', `<div class="stack sm">${[['bell', 'In the dashboard', 'Everything'], ['mail', 'Email to leilani@…', 'New bookings, cancellations, refunds, payouts'], ['sms', 'Text to (808) 555-0110', 'Same-day changes and full departures'], ['zap', 'Slack #ops-bookings', 'New bookings over $500']].map(([ic, a, b]) => `<div class="row" style="align-items:flex-start;flex-wrap:nowrap"><span class="ico-tile">${icon(ic)}</span><span><b style="font-weight:600">${a}</b><span class="sub muted" style="display:block;font-size:13px">${b}</span></span></div>`).join('')}</div>`, { actions: btn('Edit', { size: 'sm', href: '#alerts' }) })}
          ${MK.callout('<b>Guest messages are separate.</b> Confirmations, reminders and weather notices to guests are set up in <a href="#emails" style="text-decoration:underline">email templates</a>.', 'info')}
        </div>
      </div>`;
    }
  };
  MK.A['notif-read'] = () => { D.notifs.forEach((n) => (n.unread = false)); MK.render(); MK.toast('All notifications marked as read'); };

  /* ---------------- Reports ---------------- */
  R.reports = {
    title: 'Reports',
    render() {
      const rg = MK.ui.rr || '30';
      const f = { 7: 7 / 30, 30: 1, 90: 3, 365: 11.4 }[rg];
      let series;
      if (rg === '90') series = Array.from({ length: 13 }, (_, i) => { const d = MK.addDays(MK.today, -7 * (12 - i)); return { label: `Week of ${MK.fmtDate(d)}`, short: MK.fmtDate(d), v: Math.round(98000 + MK.rng(i + 9)() * 30000 + i * 1800) }; });
      else if (rg === '365') series = Array.from({ length: 12 }, (_, i) => { const d = new Date(MK.today.getFullYear(), MK.today.getMonth() - 11 + i, 1); const peak = [0, 1, 2, 5, 6, 7, 11].includes(d.getMonth()) ? 1.25 : 1; return { label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }), short: d.toLocaleDateString('en-US', { month: 'short' }), v: Math.round(380000 * peak * (0.85 + MK.rng(i + 3)() * 0.3)), partial: i === 11 }; });
      else series = MK.series(+rg, 77 + +rg, 16200);
      MK._rseries = series;
      const tot = series.reduce((s, d) => s + d.v, 0);
      const tours = D.tours.filter((t) => t.rev30).map((t) => ({ ...t, v: Math.round(t.rev30 * f) })).sort((a, b) => b.v - a.v);
      const mx = tours[0].v;
      const ch = [['Website', 'kaioceanhawaii.com', 0.51], ['Website', 'whales.kaioceanhawaii.com', 0.07], ['Phone (POS)', '3 reps', 0.19], ['Resellers', '3 partners', 0.15], ['Partner embeds', 'Halekai Hotel', 0.08]];
      const sites = D.sites.map((x) => { const share = { main: 0.51, whales: 0.07 }[x.id] || 0; const visits = Math.round(x.visits * f); const rev = Math.round(tot * share); const orders = Math.round(rev / 312); return { ...x, share, visits, rev, orders, rate: visits ? orders / visits : 0 }; });
      const smx = Math.max(...sites.map((x) => x.share));
      return `${ph('Reports', 'Sales, guests and commissions across every channel. Figures are paid orders, net of refunds, in Hawaii time.', `${MK.seg('rr', [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '12 months']], rg)}${btn('Export', { icon: 'download', act: 'export', data: { what: 'reports' } })}`)}
      <div class="kpis" style="margin-bottom:16px">${MK.kpi('Revenue', money(tot), '+18.2%', true)}${MK.kpi('Orders', MK.n(Math.round(tot / 312)), '+9.4%', true)}${MK.kpi('Guests', MK.n(Math.round(tot / 94)), '+11.0%', true)}${MK.kpi('Average order', money(312), '+3.1%', true)}${MK.kpi('Refund rate', '2.4%', '+0.6 pts', false)}</div>
      <div class="grid g2">
        <section class="card span2"><div class="card-h"><h2>Revenue by ${rg === '365' ? 'month' : rg === '90' ? 'week' : 'day'}</h2></div><div class="card-b"><div class="chart" id="r-chart" style="height:260px"></div></div></section>
        <section class="card span2"><div class="card-h"><h2>Revenue by website</h2><a class="btn sm" href="#websites">Websites</a></div><div class="card-b flush">${MK.table([
          { l: 'Website', f: (x) => `<a href="#site-${x.id}"><b>${esc(x.domain)}</b></a><span class="sub">${esc(x.name)}${x.status !== 'Live' ? ' · not live yet' : ''}</span>`, s: (x) => x.domain },
          { l: 'Visits', r: 1, f: (x) => (x.visits ? MK.n(x.visits) : '—'), s: (x) => x.visits },
          { l: 'Orders', r: 1, f: (x) => (x.orders ? MK.n(x.orders) : '—'), s: (x) => x.orders },
          { l: 'Booking rate', r: 1, f: (x) => (x.rate ? MK.pct(x.rate) : '—'), s: (x) => x.rate },
          { l: 'Revenue', r: 1, f: (x) => `<b>${money(x.rev)}</b>`, s: (x) => x.rev },
          { l: 'Share of all sales', f: (x) => `<div style="display:grid;grid-template-columns:minmax(60px,1fr) 3em;gap:10px;align-items:center"><div class="hbar" style="padding:0;display:block"><div class="bar" style="width:${smx ? Math.max(1, (x.share / smx) * 100) : 0}%"></div></div><span class="num muted" style="text-align:right">${Math.round(x.share * 100)}%</span></div>`, s: (x) => x.share }
        ], sites, { id: 'rep-sites', sort: [4, 'desc'] })}<p class="muted" style="font-size:12.5px;padding:10px 16px 14px">Websites Makana hosts for you. Sales from booking buttons on other people’s sites are under Partner embeds.</p></div></section>
        <section class="card"><div class="card-h"><h2>Revenue by tour</h2><span class="legend"><span><i style="background:var(--accent)"></i>Own</span><span><i style="background:color-mix(in oklab,var(--ink) 30%,var(--panel-2))"></i>Resold</span></span></div><div class="card-b">
          ${tours.map((t) => `<div class="hbar"><a class="nm" href="#tour-${t.id}">${esc(t.name)}</a><div class="bar ${t.source === 'resale' ? 'q' : ''}" style="width:${Math.max(2, (t.v / mx) * 100)}%"></div><span class="num">${money(t.v)}</span></div>`).join('')}
        </div></section>
        <section class="card"><div class="card-h"><h2>Revenue by channel</h2></div><div class="card-b flush">${MK.table([{ l: 'Channel', f: (r) => `<b>${r[0]}</b><span class="sub">${r[1]}</span>`, s: (r) => r[0] + r[1] }, { l: 'Orders', r: 1, f: (r) => MK.n(Math.round((tot * r[2]) / 312)), s: (r) => r[2] }, { l: 'Revenue', r: 1, f: (r) => money(Math.round(tot * r[2])), s: (r) => r[2] }, { l: 'Share', r: 1, f: (r) => `${Math.round(r[2] * 100)}%`, s: (r) => r[2] }], ch, { id: 'rep-ch', sort: [2, 'desc'] })}</div></section>
        <section class="card"><div class="card-h"><h2>Commissions</h2>${btn('Partners', { size: 'sm', href: '#network' })}</div><div class="card-b flush">${MK.table([{ l: 'Partner', f: (r) => `<b>${esc(r.name)}</b><span class="sub">${r.k}</span>` }, { l: 'Sales', r: 1, f: (r) => money(r.s * f) }, { l: 'Rate', r: 1, f: (r) => r.c }, { l: 'Commission', r: 1, f: (r) => `<b>${money(r.s * f * r.p, true)}</b>` }], [
          { name: 'Aloha Concierge', k: 'You pay · reseller', s: 21480, c: '15%', p: 0.15 }, { name: 'Waikiki Beach Desk', k: 'You pay · reseller', s: 9640, c: '12%', p: 0.12 }, { name: 'Kona Reef Co.', k: 'You earn · supplier', s: 12232, c: '20%', p: 0.2 }, { name: 'Ohana Luau Partners', k: 'You earn · supplier', s: 33340, c: '15%', p: 0.15 }])}</div></section>
        <section class="card"><div class="card-h"><h2>Guests by ticket type</h2></div><div class="card-b">${[['Adult', 0.71], ['Child (3–12)', 0.17], ['Kamaʻāina adult', 0.09], ['Infant (0–2)', 0.03]].map(([l, v]) => `<div class="hbar"><span class="nm">${l}</span><div class="bar" style="width:${(v / 0.71) * 100}%"></div><span class="num">${Math.round(v * 100)}%</span></div>`).join('')}
          <p class="muted" style="font-size:12.5px;margin-top:8px">Share of guests, not revenue.</p></div></section>
      </div>`;
    },
    mount() { MK.columns(document.getElementById('r-chart'), MK._rseries, { label: 'Revenue' }); }
  };

  /* ---------------- Promotions ---------------- */
  const promoTone = { Active: 'ok', Scheduled: 'info', Expired: 'mute', Paused: 'mute' };
  R.promotions = {
    title: 'Promotions',
    render() {
      const out = D.giftcards.reduce((x, g) => x + g.bal, 0);
      return `${ph('Promotions', 'Promo codes, automatic discounts and gift cards. They work on your websites, embeds and point of sale.', `${btn('Gift card settings', { icon: 'sliders', act: 'gc-settings' })}${btn('Create promo code', { icon: 'plus', kind: 'primary', act: 'promo-edit' })}`)}
      <div class="stack">
        <section class="card"><div class="card-h"><h2>Promo codes</h2><span class="muted" style="font-size:13px">Customers type these at checkout</span>${btn('Create code', { size: 'sm', icon: 'plus', act: 'promo-edit' })}</div><div class="card-b flush">${MK.table([
          { l: 'Code', f: (r) => `<span class="kbd-chip">${r.code}</span>`, s: (r) => r.code }, { l: 'Discount', k: 'off' }, { l: 'Applies to', k: 'applies' }, { l: 'Valid', k: 'valid' },
          { l: 'Used', r: 1, f: (r) => `${MK.n(r.uses)}${r.limit !== '—' ? ` / ${r.limit}` : ''}`, s: (r) => r.uses },
          { l: 'Status', f: (r) => pill(r.status, promoTone[r.status]) }], D.promos, { id: 'promos', act: (r) => ['promo-edit', r.code] })}</div></section>
        <section class="card"><div class="card-h"><h2>Automatic discounts</h2><span class="muted" style="font-size:13px">Applied at checkout when the conditions match, no code needed</span>${btn('Create discount', { size: 'sm', icon: 'plus', act: 'auto-edit' })}</div><div class="card-b flush">
          ${D.autos.map((a) => `<div class="item-row"><span class="ico-tile ${a.on ? 't-ok' : ''}">${icon({ lead: 'clock', group: 'users', fill: 'zap', multi: 'cart', dow: 'calendar', first: 'star' }[a.cond] || 'percent')}</span><span class="grow"><b>${esc(a.name)} · ${a.kind === '% off' ? `${a.val}% off` : `${money(a.val)} off`}</b><span class="sub">${esc(D.autoCond[a.cond](a.n))} · ${esc(a.applies)}${a.combine ? ' · combines with codes' : ''} · used ${MK.n(a.used)} times</span></span>${MK.sw('au-' + a.id, a.on, a.name).replace('class="sw"', `class="sw" data-act="auto-toggle" data-id="${a.id}"`)}${btn('Edit', { size: 'sm', act: 'auto-edit', data: { id: a.id } })}</div>`).join('')}</div></section>
        <section class="card"><div class="card-h"><h2>Gift cards</h2><span class="muted num" style="font-size:13px">${money(out)} outstanding</span>${btn('Issue gift card', { size: 'sm', icon: 'gift', act: 'gc-issue' })}</div><div class="card-b flush">${MK.table([
          { l: 'Card', f: (r) => `<span class="kbd-chip">•••• ${r.code.slice(-4)}</span>`, s: (r) => r.code }, { l: 'Bought by', f: (r) => `${esc(r.buyer)}<span class="sub">For ${esc(r.to)}</span>`, s: (r) => r.buyer }, { l: 'Issued', k: 'issued' },
          { l: 'Status', f: (r) => pill(r.status, r.status === 'Active' ? 'ok' : r.status === 'Disabled' ? 'danger' : 'mute') },
          { l: 'Balance', r: 1, f: (r) => `<b>${money(r.bal)}</b> <span class="muted">of ${money(r.orig)}</span>`, s: (r) => r.bal }], D.giftcards, { id: 'gcs', act: (r) => ['gc-view', r.id] })}</div></section>
      </div>`;
    }
  };
  /* promo code: create and edit */
  MK.A['promo-edit'] = (el) => {
    const id = el && el.dataset && el.dataset.id;
    const p = D.promos.find((x) => x.code === id);
    const val = p ? parseFloat(p.off.replace(/[^\d.]/g, '')) : 15;
    const kind = p ? (p.off.includes('%') ? 'Percent off the order' : p.off.includes('per order') ? 'Fixed amount off the order' : 'Fixed amount off each guest') : 'Percent off the order';
    MK.modal(p ? `Edit ${p.code}` : 'Create promo code', `
      <div class="fgrid">
        ${MK.field('Code', `<div class="row" style="flex-wrap:nowrap">${MK.input('pc-code', p ? p.code : 'ALOHA15', { style: 'text-transform:uppercase;font-family:var(--mono)' })}${btn('Generate', { size: 'sm', act: 'pc-gen' })}</div>`, 'Customers type this at checkout. Not case-sensitive.', 'full')}
        ${MK.field('Discount type', MK.select('pc-k', ['Percent off the order', 'Fixed amount off the order', 'Fixed amount off each guest', 'Free add-on'], kind))}
        ${MK.field('Amount', MK.input('pc-v', val))}
        ${MK.field('Applies to', MK.select('pc-a', ['All tours', 'Own tours only', 'Selected tours', 'Selected categories'], p && p.applies !== 'All tours' && p.applies.startsWith('Own') ? 'Own tours only' : p && p.applies !== 'All tours' ? 'Selected tours' : 'All tours'), '', 'full')}
        <details class="full"><summary class="lbl" style="cursor:pointer">Choose tours</summary><div class="grid g2" style="gap:8px;margin-top:10px">${D.tours.map((t) => MK.check(esc(t.name), p && p.applies.includes(t.name))).join('')}</div></details>
        ${MK.field('Starts', MK.input('pc-s', MK.dayKey(MK.today), { type: 'date' }))}
        ${MK.field('Ends', MK.input('pc-e', '', { type: 'date' }), 'Leave empty to run until you turn it off')}
        ${MK.field('Total uses', MK.input('pc-l', p && p.limit !== '—' ? p.limit : '', { ph: 'No limit' }))}
        ${MK.field('Minimum order', `<div class="affix"><span>$</span>${MK.input('pc-min', '', { ph: 'None' })}</div>`)}
      </div>
      ${MK.toggleRow('pc-one', 'One use per customer', 'Matched by email and phone', true)}
      <div><div class="lbl" style="margin-bottom:8px">Where it works</div><div class="row">${MK.check('Websites and embeds', true)}${MK.check('Point of sale', true)}${MK.check('Reseller sales', false)}</div><p class="notice" style="margin-top:6px">Reseller sales are off by default to protect partners’ net rates.</p></div>
      ${p ? `<p class="notice">Used ${MK.n(p.uses)} times so far · ${p.status}</p>` : ''}`,
      `${p ? btn('Delete', { kind: 'ghost danger', act: 'promo-del', data: { id: p.code } }) : ''}<span class="spacer"></span>${btn('Cancel', { act: 'close' })}${btn(p ? 'Save changes' : 'Create code', { kind: 'primary', act: 'promo-save', data: { id: p ? p.code : '' } })}`);
  };
  MK.A['pc-gen'] = () => { const c = 'KAI' + Math.random().toString(36).slice(2, 7).toUpperCase(); document.getElementById('pc-code').value = c; };
  MK.A['promo-save'] = (el) => {
    const code = document.getElementById('pc-code').value.trim().toUpperCase() || 'ALOHA15';
    const v = document.getElementById('pc-v').value, k = document.getElementById('pc-k').value;
    const off = k.startsWith('Percent') ? `${v}% off` : k === 'Free add-on' ? 'Free add-on' : k.includes('order') ? `$${v} off per order` : `$${v} off per guest`;
    const lim = document.getElementById('pc-l').value.trim() || '—';
    const p = D.promos.find((x) => x.code === el.dataset.id);
    if (p) Object.assign(p, { code, off, limit: lim, applies: document.getElementById('pc-a').value });
    else D.promos.unshift({ code, off, uses: 0, limit: lim, valid: 'From today', applies: document.getElementById('pc-a').value, status: 'Active' });
    MK.closeLayer(); MK.render(); MK.toast(p ? `${code} saved` : `Promo code ${code} created`);
  };
  MK.A['promo-del'] = (el) => MK.confirm(`Delete ${el.dataset.id}?`, `<p>Customers can’t use the code after this. Orders that already used it keep their discount.</p>`, 'Delete code', () => { D.promos.splice(D.promos.findIndex((x) => x.code === el.dataset.id), 1); MK.render(); MK.toast('Promo code deleted'); }, { danger: true });

  /* automatic discounts */
  MK.A['auto-toggle'] = (el) => { const a = D.autos.find((x) => x.id === el.dataset.id); a.on = el.checked; MK.toast(`${a.name} ${a.on ? 'turned on' : 'turned off'}`); MK.render(); };
  MK.A['auto-edit'] = (el) => {
    const a = D.autos.find((x) => x.id === (el && el.dataset && el.dataset.id)) || { id: '', name: '', val: 10, kind: '% off', cond: 'lead', n: 30, applies: 'All tours', combine: false, on: true };
    const conds = [['lead', 'Booked ahead of time', 'Days before departure'], ['group', 'Group size', 'Guests in one booking'], ['fill', 'Departure not filling', 'Percent full, 24 hours before'], ['multi', 'More than one tour in an order', 'Tours in the order'], ['dow', 'Day of the week', 'Days'], ['first', 'Customer’s first booking', '']];
    const cur = conds.find((c) => c[0] === a.cond);
    MK.modal(a.id ? `Edit “${esc(a.name)}”` : 'Create automatic discount', `
      <div class="fgrid">
        ${MK.field('Name', MK.input('au-name', a.name || 'Book early and save', {}), 'Shown to guests at checkout', 'full')}
        ${MK.field('Discount', `<div class="row" style="flex-wrap:nowrap">${MK.input('au-val', a.val, { style: 'width:90px' })}${MK.select('au-kind', ['% off', '$ off', '$ off per guest'], a.kind)}</div>`)}
        ${MK.field('Applies to', MK.select('au-app', ['All tours', 'Own tours', 'Selected tours', 'Selected categories'], a.applies))}
        ${MK.field('When', `<select class="sel" id="au-cond">${conds.map(([k, l]) => `<option value="${k}"${k === a.cond ? ' selected' : ''}>${l}</option>`).join('')}</select>`, '', 'full')}
        ${MK.field(`<span id="au-nl">${cur[2] || 'Value'}</span>`, MK.input('au-n', a.n), '', 'full')}
        ${MK.field('Starts', MK.input('au-s', '', { type: 'date' }), 'Optional')}${MK.field('Ends', MK.input('au-e', '', { type: 'date' }), 'Optional')}
      </div>
      ${MK.toggleRow('au-comb', 'Combine with promo codes', 'Otherwise the bigger discount wins', a.combine)}
      ${MK.toggleRow('au-pos', 'Apply at point of sale', 'Reps see it on phone bookings', true)}
      <div class="sumbox"><span class="notice">Preview at checkout</span><div class="row between" style="font-size:13.5px"><span id="au-prev">${esc(a.name || 'Book early and save')}</span><b class="num" style="color:var(--ok)">−${a.kind === '% off' ? a.val + '%' : money(a.val)}</b></div></div>`,
      `${a.id ? btn('Delete', { kind: 'ghost danger', act: 'auto-del', data: { id: a.id } }) : ''}<span class="spacer"></span>${btn('Cancel', { act: 'close' })}${btn(a.id ? 'Save changes' : 'Create discount', { kind: 'primary', act: 'auto-save', data: { id: a.id } })}`);
    document.getElementById('au-cond').addEventListener('change', (e) => { const c = conds.find((x) => x[0] === e.target.value); document.getElementById('au-nl').textContent = c[2] || 'No value needed'; });
    document.getElementById('au-name').addEventListener('input', (e) => (document.getElementById('au-prev').textContent = e.target.value));
  };
  MK.A['auto-save'] = (el) => {
    const g = (id) => document.getElementById(id);
    const v = { name: g('au-name').value || 'Automatic discount', val: +g('au-val').value || 0, kind: g('au-kind').value, cond: g('au-cond').value, n: +g('au-n').value || 0, applies: g('au-app').value, combine: g('au-comb').checked };
    const a = D.autos.find((x) => x.id === el.dataset.id);
    if (a) Object.assign(a, v); else D.autos.push({ id: 'a' + Date.now(), on: true, used: 0, ...v });
    MK.closeLayer(); MK.render(); MK.toast(a ? 'Discount saved' : 'Automatic discount created');
  };
  MK.A['auto-del'] = (el) => MK.confirm('Delete this discount?', '<p>It stops applying right away. Past orders keep their discount.</p>', 'Delete', () => { D.autos.splice(D.autos.findIndex((x) => x.id === el.dataset.id), 1); MK.render(); MK.toast('Discount deleted'); }, { danger: true });

  /* gift cards */
  MK.A['gc-view'] = (el) => {
    const g = D.giftcards.find((x) => x.id === el.dataset.id);
    MK.modal(`Gift card •••• ${g.code.slice(-4)}`, `
      <div class="split2"><div class="gc-card"><span class="row between"><span>${esc(D.account.name)}</span>${icon('gift')}</span><b>${money(g.bal)}</b><span class="mono" style="opacity:.8">${g.code}</span></div>
        <dl class="dl"><dt>Status</dt><dd>${pill(g.status, g.status === 'Active' ? 'ok' : 'mute')}</dd><dt>Original</dt><dd>${money(g.orig)}</dd><dt>Bought by</dt><dd>${esc(g.buyer)}</dd><dt>For</dt><dd>${esc(g.to)}<br><span class="muted">${esc(g.email)}</span></dd><dt>Issued</dt><dd>${esc(g.issued)}</dd><dt>Expires</dt><dd>${esc(g.exp)}</dd></dl></div>
      <div><div class="lbl" style="margin-bottom:6px">History</div><div class="card">${g.hist.map(([a, v, w]) => `<div class="list-row"><span class="grow">${esc(a)}<span class="sub" style="display:block">${esc(w)}</span></span><b class="num ${v < 0 ? '' : 'up'}">${v < 0 ? '−' : '+'}${money(Math.abs(v))}</b></div>`).join('')}</div></div>
      <div class="fgrid">${MK.field('Adjust balance', `<div class="affix"><span>$</span>${MK.input('gc-adj', '', { ph: '+25 or −10' })}</div>`)}${MK.field('Reason', MK.input('gc-why', '', { ph: 'Shown in the history' }))}</div>`,
      `${btn(g.status === 'Disabled' ? 'Enable card' : 'Disable card', { kind: 'ghost danger', act: 'gc-dis', data: { id: g.id } })}<span class="spacer"></span>${btn('Resend to recipient', { icon: 'send', act: 'done', data: { msg: `Gift card emailed to ${g.email}` } })}${btn('Save', { kind: 'primary', act: 'gc-save', data: { id: g.id } })}`, { wide: true });
  };
  MK.A['gc-save'] = (el) => {
    const g = D.giftcards.find((x) => x.id === el.dataset.id); const v = parseFloat((document.getElementById('gc-adj').value || '').replace('−', '-'));
    if (v) { g.bal = Math.max(0, g.bal + v); g.hist.push([document.getElementById('gc-why').value || 'Balance adjusted by Leilani Kahale', v, 'Today']); }
    MK.closeLayer(); MK.render(); MK.toast(v ? `Balance is now ${money(g.bal)}` : 'Saved');
  };
  MK.A['gc-dis'] = (el) => { const g = D.giftcards.find((x) => x.id === el.dataset.id); MK.confirm(g.status === 'Disabled' ? 'Enable this gift card?' : 'Disable this gift card?', `<p>${g.status === 'Disabled' ? 'It can be used again at checkout.' : `The ${money(g.bal)} balance can’t be used until you enable it again.`}</p>`, g.status === 'Disabled' ? 'Enable' : 'Disable', () => { g.status = g.status === 'Disabled' ? 'Active' : 'Disabled'; MK.render(); MK.toast(`Gift card ${g.status === 'Disabled' ? 'disabled' : 'enabled'}`); }, { danger: g.status !== 'Disabled' }); };
  MK.A['gc-issue'] = () => MK.modal('Issue a gift card', `
    <div>${MK.field('Amount', `<div class="row tight" id="gc-amts">${[50, 100, 150, 200].map((v, i) => `<button type="button" class="chip" data-v="${v}" style="${i === 1 ? 'background:var(--primary);color:var(--primary-ink);border-color:var(--primary)' : ''}">${money(v)}</button>`).join('')}<div class="affix" style="width:120px"><span>$</span>${MK.input('gc-amt', '100')}</div></div>`)}</div>
    <div class="fgrid">${MK.field('Recipient name', MK.input('gc-to', '', { ph: 'Who it’s for' }))}${MK.field('Recipient email', MK.input('gc-em', '', { type: 'email', ph: 'name@example.com' }))}${MK.field('From', MK.input('gc-from', D.account.name))}${MK.field('Send', MK.select('gc-when', ['Now', 'On a date…', 'Don’t email, I’ll print it'], 'Now'))}${MK.field('Message', MK.ta('gc-msg', 'Mahalo for being part of our ‘ohana!', { h: 70 }), '', 'full')}${MK.field('Reason', MK.select('gc-why2', ['Sold at the desk (collect payment)', 'Complimentary', 'Service recovery', 'Partner gift'], 'Complimentary'))}${MK.field('Expires', MK.select('gc-exp', ['In 5 years', 'In 1 year', 'Never'], 'In 5 years'), 'Hawaii law limits gift card expiry. Sample setting.')}</div>`,
    `${btn('Cancel', { act: 'close' })}${btn('Issue gift card', { kind: 'primary', icon: 'gift', act: 'gc-issue-go' })}`);
  document.addEventListener('click', (e) => { const b = e.target.closest('#gc-amts [data-v]'); if (!b) return; document.getElementById('gc-amt').value = b.dataset.v; document.querySelectorAll('#gc-amts .chip').forEach((c) => (c.style.cssText = c === b ? 'background:var(--primary);color:var(--primary-ink);border-color:var(--primary)' : '')); });
  MK.A['gc-issue-go'] = () => {
    const amt = +document.getElementById('gc-amt').value || 100; const to = document.getElementById('gc-to').value || 'Guest';
    const code = Math.random().toString(36).slice(2, 6).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    D.giftcards.unshift({ id: 'g' + Date.now(), code, bal: amt, orig: amt, buyer: D.me.name, to, email: document.getElementById('gc-em').value || '—', issued: MK.fmtDate(MK.today), exp: MK.fmtDate(MK.addDays(MK.today, 365 * 5), { month: 'short', day: 'numeric', year: 'numeric' }), status: 'Active', hist: [[`Issued by ${D.me.name} · ${document.getElementById('gc-why2').value.toLowerCase()}`, amt, 'Today']] });
    MK.closeLayer(); MK.render(); MK.toast(`${money(amt)} gift card issued to ${to}`);
  };
  MK.A['gc-settings'] = () => MK.modal('Gift card settings', `
    ${MK.toggleRow('gs-1', 'Sell gift cards on your websites', 'Adds a /gift-cards page to kaioceanhawaii.com', true)}
    <div><div class="lbl" style="margin-bottom:8px">Amounts guests can pick</div><div class="chips-x">${[50, 100, 150, 200, 250].map((v) => `<span class="chip">${money(v)}<button type="button" aria-label="Remove">${icon('x', 'sm')}</button></span>`).join('')}<button type="button" class="chip" style="color:var(--muted)">${icon('plus', 'sm')}Add amount</button></div></div>
    <div class="fgrid">${MK.field('Custom amount from', `<div class="affix"><span>$</span>${MK.input('gs-min', '25')}</div>`)}${MK.field('Up to', `<div class="affix"><span>$</span>${MK.input('gs-max', '1000')}</div>`)}${MK.field('Expiry', MK.select('gs-exp', ['5 years after purchase', '2 years after purchase', 'Never'], '5 years after purchase'), '', 'full')}</div>
    <div><div class="lbl" style="margin-bottom:8px">Card design</div><div class="grid g3">${[['Island night', '#18181b', '#3f3f46'], ['Sunset', '#e2553f', '#f59a5a'], ['Reef', '#0b5876', '#36c2c9']].map(([n, a, b], i) => `<label class="opt ${i === 0 ? 'on' : ''}" style="display:grid;gap:8px;padding:8px"><span style="display:block;aspect-ratio:1.6;border-radius:8px;background:linear-gradient(135deg,${a},${b})"></span><span class="row tight"><input type="radio" name="gcd"${i === 0 ? ' checked' : ''}><b>${n}</b></span></label>`).join('')}</div></div>
    ${MK.toggleRow('gs-2', 'Allow gift cards at point of sale', 'Reps can sell and redeem them by phone', true)}`,
    `${btn('Cancel', { act: 'close' })}${btn('Save settings', { kind: 'primary', act: 'done', data: { msg: 'Gift card settings saved' } })}`, { wide: true });
}
