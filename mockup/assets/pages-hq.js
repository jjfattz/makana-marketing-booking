/* Makana HQ (platform staff) + sign-in, request access and first-run setup. */
{
  const MK = window.MK; const D = MK.data;
  const { icon, esc, money, pill, btn, card, ph } = MK;
  const R = MK.routes;
  const hq = (o) => ({ hq: true, ...o });
  const reqTone = { New: 'info', 'In review': 'warn', 'Needs info': 'mute', Approved: 'ok', Declined: 'danger' };

  /* ---------------- Platform overview ---------------- */
  R.hq = hq({
    title: 'Platform overview',
    render() {
      const weeks = Array.from({ length: 12 }, (_, i) => { const d = MK.addDays(MK.today, -7 * (11 - i)); return { label: `Week of ${MK.fmtDate(d)}`, short: MK.fmtDate(d), v: Math.round(880000 + i * 26000 + MK.rng(i + 5)() * 140000), partial: i === 11 }; });
      MK._gmv = weeks;
      const funnel = [['Requested', 24], ['Approved', 19], ['Stripe connected', 16], ['First tour live', 13], ['Site on own domain', 9]];
      return `${ph('128 active accounts booked $4.82M in the last 30 days', 'Across every operator and reseller on Makana. Platform fees are what Makana earns on top of plan subscriptions.', `${btn('Review requests · 3', { icon: 'inbox', kind: 'primary', href: '#hq-requests' })}`)}
      <div class="kpis" style="margin-bottom:16px">${MK.kpi('Gross bookings, 30 d', '$4.82M', '+21%', true)}${MK.kpi('Platform fees, 30 d', money(71480), '+19%', true)}${MK.kpi('Subscriptions (MRR)', money(19632), '+6 accounts', true)}${MK.kpi('Live websites', '211', '+14', true)}${MK.kpi('Certificate problems', '1', 'mauiskyzip.example', false)}</div>
      <div class="grid g-main"><div class="stack">
        <section class="card"><div class="card-h"><h2>Gross bookings by week</h2></div><div class="card-b"><div class="chart" id="gmv"></div></div></section>
        <section class="card"><div class="card-h"><h2>Onboarding, last 90 days</h2><span class="muted" style="font-size:13px">Accounts reaching each step</span></div><div class="card-b">${funnel.map(([l, v]) => `<div class="hbar"><span class="nm">${l}</span><div class="bar" style="width:${(v / 24) * 100}%;background:var(--hq)"></div><span class="num">${v}</span></div>`).join('')}<p class="muted" style="font-size:12.5px;margin-top:8px">Biggest drop: connecting a custom domain. 4 accounts have DNS pending more than 3 days.</p></div></section>
        <section class="card"><div class="card-h"><h2>Services</h2>${btn('Details', { size: 'sm', href: '#hq-infra' })}</div><div class="card-b"><div class="health">${D.services.map((s) => `<div class="svc"><b>${icon(s.ok ? 'okc' : 'alert', s.ok ? 'sm up' : 'sm')}${s.n}</b><span>${s.k}</span><span>${s.p95 > 5000 ? `${(s.p95 / 1000).toFixed(0)} s build` : s.p95 ? `p95 ${s.p95} ms` : '—'} · ${s.err}% errors</span></div>`).join('')}</div></div></section>
      </div><div class="stack">
        <section class="card"><div class="card-h"><h2>Needs attention</h2></div><div class="card-b flush">
          <a class="list-row" href="#hq-accounts"><span class="ico-tile t-danger">${icon('card')}</span><span class="grow"><b>Stripe restricted · Maui Sky Zipline</b><span class="sub" style="display:block">Payouts paused · document expired</span></span></a>
          <a class="list-row" href="#hq-infra"><span class="ico-tile t-danger">${icon('lock')}</span><span class="grow"><b>Certificate failed · mauiskyzip.example</b><span class="sub" style="display:block">CAA record doesn’t allow Google to issue</span></span></a>
          <a class="list-row" href="#hq-infra"><span class="ico-tile t-warn">${icon('mail')}</span><span class="grow"><b>email-sms error rate 1.8%</b><span class="sub" style="display:block">Carrier filtering on 2 numbers</span></span></a>
          <a class="list-row" href="#hq-requests"><span class="ico-tile t-info">${icon('inbox')}</span><span class="grow"><b>3 access requests waiting</b><span class="sub" style="display:block">Oldest: 10 hr</span></span></a>
        </div></section>
        ${card('Accounts by plan', [['Starter', 41], ['Growth', 63], ['Pro', 24]].map(([p, n]) => `<div class="hbar"><span class="nm">${p}</span><div class="bar" style="width:${(n / 63) * 100}%;background:var(--hq)"></div><span class="num">${n}</span></div>`).join(''))}
        ${card('Account types', `<div class="segbar"><i class="c1" style="width:58%"></i><i class="c2" style="width:24%"></i><i class="c3" style="width:18%"></i></div><div class="legend" style="margin-top:10px"><span><i class="c1"></i>Operators 74</span><span><i class="c2"></i>Resellers 31</span><span><i class="c3"></i>Both 23</span></div>`)}
      </div></div>`;
    },
    mount() { MK.columns(document.getElementById('gmv'), MK._gmv, { label: 'Gross bookings by week' }); }
  });

  /* ---------------- Access requests ---------------- */
  R['hq-requests'] = hq({
    title: 'Access requests',
    render() {
      const f = MK.ui.rqf || 'open';
      const rows = D.requests.filter((r) => f === 'all' || (f === 'open' ? ['New', 'In review', 'Needs info'].includes(r.status) : r.status === 'Approved'));
      return `${ph('Access requests', 'Businesses that asked to join. Approving one creates their workspace, Stripe account, free website address and emails the owner a sign-in code.', `${btn('Share request form', { icon: 'link', act: 'copy-link', data: { v: 'https://makanamarketing.com/request-access' } })}${btn('Create account manually', { icon: 'plus', kind: 'primary', act: 'hq-new-account' })}`)}
      <section class="card">${MK.tabs('rqf', [['open', 'Open', D.requests.filter((r) => ['New', 'In review', 'Needs info'].includes(r.status)).length], ['approved', 'Approved'], ['all', 'All']], f).replace('class="tabs"', 'class="tabs" style="padding:0 8px;margin:0"')}
        ${MK.table([
          { l: 'Business', f: (r) => `<b>${esc(r.biz)}</b><span class="sub">${esc(r.loc)} · ${esc(r.web)}</span>` },
          { l: 'Contact', f: (r) => `${esc(r.name)}<span class="sub">${esc(r.email)}</span>` },
          { l: 'Type', k: 'type' },
          { l: 'Volume', k: 'volume' },
          { l: 'Checks', f: (r) => `<span class="num">${r.checks.filter(Boolean).length}/4</span>` },
          { l: 'Status', f: (r) => pill(r.status, reqTone[r.status]) },
          { l: 'Received', r: 1, f: (r) => MK.rel(r.ago) }
        ], rows, { act: (r) => ['req', r.id] })}</section>`;
    }
  });
  MK.A.req = (el) => {
    const r = D.requests.find((x) => x.id === el.dataset.id);
    const checks = [['Website loads and mentions tours', 'Fetched ' + r.web], ['Email domain matches website', r.email.split('@')[1]], ['Phone number is valid', 'Mobile · Hawaii'], ['Business found in state registry', 'Hawaii DCCA business search']];
    const slug = r.biz.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 22);
    MK.drawer(esc(r.biz), `
      <div class="row tight">${pill(r.status, reqTone[r.status])}<span class="muted" style="font-size:13px">Received ${MK.rel(r.ago)} through the request form</span></div>
      <dl class="dl"><dt>Contact</dt><dd>${esc(r.name)} · ${esc(r.email)}</dd><dt>Phone</dt><dd class="nowrap">${esc(r.phone)}</dd><dt>Type</dt><dd>${esc(r.type)}</dd><dt>Location</dt><dd>${esc(r.loc)}</dd><dt>Sells</dt><dd>${esc(r.sells)}</dd><dt>Volume</dt><dd>${esc(r.volume)}</dd><dt>Uses today</dt><dd>${esc(r.cur)}</dd><dt>Website</dt><dd>${esc(r.web)}</dd></dl>
      <div><h3 style="margin-bottom:6px">Automatic checks</h3>${checks.map(([a, b], i) => `<div class="check">${icon(r.checks[i] ? 'okc' : 'alert', r.checks[i] ? 'up' : '')}<span><b style="font-weight:600">${a}</b><span class="muted" style="display:block;font-size:12.5px">${r.checks[i] ? esc(b) : 'Couldn’t confirm · review by hand'}</span></span></div>`).join('')}</div>
      <div class="fgrid">${MK.field('Plan', MK.select('rq-plan', ['Starter', 'Growth', 'Pro'], r.volume.startsWith('1,000') ? 'Pro' : 'Growth'))}${MK.field('Free address', `<div class="affix">${MK.input('rq-sub', slug)}<span class="after">.makana.marketing</span></div>`)}${MK.field('Internal note', `<textarea class="ta" style="min-height:70px" placeholder="Only Makana staff see this"></textarea>`, '', 'full')}</div>`,
      `${btn('Decline', { kind: 'ghost danger', act: 'req-set', data: { id: r.id, v: 'Declined' } })}${btn('Ask for info', { act: 'req-set', data: { id: r.id, v: 'Needs info' } })}${r.status === 'Approved' ? btn('Open account', { kind: 'primary', href: '#hq-accounts' }) : btn('Approve and create account', { kind: 'primary', icon: 'check', act: 'req-approve', data: { id: r.id } })}`);
  };
  MK.A['req-set'] = (el) => { const r = D.requests.find((x) => x.id === el.dataset.id); r.status = el.dataset.v; MK.closeLayer(); MK.render(); MK.toast(el.dataset.v === 'Declined' ? `${r.biz} declined · polite email sent` : `Asked ${r.name} for more information`); };
  MK.A['req-approve'] = (el) => {
    const r = D.requests.find((x) => x.id === el.dataset.id);
    const steps = [['Create workspace', 'Account record, default roles, owner seat'], ['Create Stripe connected account', 'Express account · onboarding link for the owner'], ['Create website storage', 'Bucket folder and free .makana.marketing address on the load balancer'], ['Load starter content', 'Templates, email & SMS messages, Hawaii GET tax rate'], [`Email ${esc(r.name)} a sign-in code`, esc(r.email)]];
    MK.modal(`Creating ${esc(r.biz)}`, `<div class="steps" id="prov">${steps.map(([a, b], i) => `<div class="step ${i === 0 ? 'doing' : ''}"><span class="b">${i + 1}</span><span class="x"><b>${a}</b><span>${b}</span></span></div>`).join('')}</div><p class="muted" style="font-size:12.5px">Runs as a provisioning job. Safe to close; it continues in the background and retries failed steps.</p>`, btn('Close', { act: 'close' }));
    let i = 0;
    const iv = setInterval(() => {
      const st = document.querySelectorAll('#prov .step'); if (!st.length) { clearInterval(iv); return; }
      st[i].className = 'step done'; st[i].querySelector('.b').innerHTML = icon('check', 'sm'); i++;
      if (i < st.length) st[i].className = 'step doing';
      else { clearInterval(iv); r.status = 'Approved'; D.accounts.push({ name: r.biz, type: r.type, plan: 'Growth', gmv: 0, status: 'Onboarding', stripe: 'Pending', sites: 0, owner: r.name, since: MK.fmtDate(MK.today, { month: 'short', year: 'numeric' }) }); MK.toast(`${r.biz} is ready · invite sent`); MK.render(); }
    }, 700);
    MK.cleanup.push(() => clearInterval(iv));
  };
  MK.A['hq-new-account'] = () => MK.drawer('Create account manually', `<p class="muted">For businesses you’ve talked to directly. Creates the same workspace as an approved request.</p>
    <div class="fgrid">${MK.field('Business name', MK.input('na-b', '', { ph: 'Hanalei Bay Paddle Co.' }), '', 'full')}${MK.field('Owner name', MK.input('na-n', ''))}${MK.field('Owner email', MK.input('na-e', '', { type: 'email' }))}${MK.field('Type', MK.select('na-t', ['Operator', 'Reseller', 'Operator + reseller'], 'Operator'))}${MK.field('Plan', MK.select('na-p', ['Starter', 'Growth', 'Pro'], 'Growth'))}${MK.field('Time zone', MK.select('na-z', ['Pacific/Honolulu', 'America/Los_Angeles'], 'Pacific/Honolulu'), '', 'full')}</div>
    ${MK.toggleRow('na-1', 'Send the owner an invite now', 'Otherwise you can send it later from Accounts', true)}${MK.toggleRow('na-2', 'Waive the first month', 'Applies a 100% coupon to the subscription', false)}`, `${btn('Cancel', { act: 'close' })}${btn('Create account', { kind: 'primary', act: 'hq-create-go' })}`);

  /* ---------------- Accounts ---------------- */
  R['hq-accounts'] = hq({
    title: 'Accounts',
    render() {
      return `${ph('Accounts', 'Every business on Makana. Open one in support mode to see exactly what they see; each session is logged.', btn('Create account', { icon: 'plus', kind: 'primary', act: 'hq-new-account' }))}
      <section class="card"><div class="toolbar"><div class="search">${icon('search', 'sm')}<input class="in" placeholder="Business, owner or domain"></div><button class="chip" type="button">${icon('filter', 'sm')}Any status</button><button class="chip" type="button">Any plan</button></div>
      ${MK.table([
        { l: 'Account', f: (a) => `<b>${esc(a.name)}</b><span class="sub">${esc(a.owner)} · since ${esc(a.since)}</span>` },
        { l: 'Type', k: 'type' }, { l: 'Plan', k: 'plan' },
        { l: 'Stripe', f: (a) => pill(a.stripe, a.stripe === 'Enabled' ? 'ok' : a.stripe === 'Restricted' ? 'danger' : 'warn') },
        { l: 'Status', f: (a) => pill(a.status, a.status === 'Active' ? 'ok' : a.status === 'Attention' ? 'danger' : 'info') },
        { l: 'Sites', r: 1, k: 'sites' },
        { l: 'Bookings, 30 d', r: 1, f: (a) => `<b>${money(a.gmv)}</b>` }
      ], D.accounts, { act: (a) => ['acct', a.name] })}</section>`;
    }
  });
  MK.A.acct = (el) => {
    const a = D.accounts.find((x) => x.name === el.dataset.id);
    MK.drawer(esc(a.name), `<div class="row tight">${pill(a.status, a.status === 'Active' ? 'ok' : a.status === 'Attention' ? 'danger' : 'info')}${pill(a.plan, 'hq')}${pill(a.type, 'mute', true)}</div>
      <div class="kpis">${MK.kpi('Bookings, 30 d', money(a.gmv))}${MK.kpi('Platform fees', money(Math.round(a.gmv * 0.015)))}${MK.kpi('Websites', a.sites)}</div>
      <dl class="dl"><dt>Owner</dt><dd>${esc(a.owner)}</dd><dt>Stripe</dt><dd>${esc(a.stripe)}${a.stripe === 'Restricted' ? ' · verification document expired' : ''}</dd><dt>Last sign-in</dt><dd>Today, 7:42 AM</dd><dt>Customer since</dt><dd>${esc(a.since)}</dd></dl>
      ${a.stripe === 'Restricted' ? MK.callout('Payouts are paused until the owner updates their ID in Stripe. Send them a fresh onboarding link.', 'danger', 'alert') : ''}
      <div class="stack sm">${btn('Open in support mode', { icon: 'eye', kind: 'primary', cls: 'block', act: 'support' })}${btn('Send Stripe onboarding link', { icon: 'card', cls: 'block', act: 'acct-stripe', data: { n: a.name, o: a.owner } })}${btn('Resend owner sign-in invite', { icon: 'mail', cls: 'block', act: 'confirm-toast', data: { t: 'Resend the sign-in invite?', b: `${esc(a.owner)} gets a new email with a 6-digit code, sent through SendGrid. Older codes stop working.`, l: 'Resend invite', msg: 'Invite resent' } })}${btn('Change plan', { icon: 'wallet', cls: 'block', act: 'acct-plan', data: { n: a.name, p: a.plan } })}${btn('Suspend account', { kind: 'danger', cls: 'block', act: 'acct-suspend', data: { n: a.name } })}</div>`);
  };
  MK.A.support = () => { MK.ui.support = true; MK.closeLayer(); location.hash = '#home'; MK.toast('Support session started · logged'); };

  /* ---------------- Domains & services ---------------- */
  R['hq-infra'] = hq({
    title: 'Domains & services',
    render() {
      const flow = (items) => `<div class="row tight" style="flex-wrap:wrap">${items.map((x, i) => `${i ? icon('chevr', 'sm') : ''}<span class="chip" style="height:30px">${x}</span>`).join('')}</div>`;
      return `${ph('Domains & services', 'Customer domains and certificates, plus the Google Cloud services behind every booking.', btn('Status page', { icon: 'out', act: 'toast', data: { msg: 'Opens status.makanamarketing.com in a new tab' } }))}
      <div class="stack">
        <section class="card"><div class="card-h"><h2>Custom domains</h2><span class="muted" style="font-size:13px">214 certificates · Certificate Manager map</span></div><div class="card-b flush">${MK.table([{ l: 'Domain', f: (c) => `<b>${esc(c.d)}</b>` }, { l: 'Account', k: 'acct' }, { l: 'Certificate', f: (c) => pill(c.st, c.st === 'Active' ? 'ok' : /Fail/.test(c.st) ? 'danger' : 'warn') }, { l: 'Expires', k: 'exp' }, { l: '', r: 1, f: (c) => c.st === 'Active' ? '' : btn('Retry', { size: 'sm', icon: 'refresh', act: 'toast', data: { msg: `Re-checking ${c.d}` } }) }], D.certs)}</div></section>
        <section class="card"><div class="card-h"><h2>Services</h2><span class="muted" style="font-size:13px">us-west1 · last 1 hour</span></div><div class="card-b flush">${MK.table([{ l: 'Service', f: (s) => `<b>${s.n}</b><span class="sub">${s.k}</span>` }, { l: 'Latency p95', r: 1, f: (s) => s.p95 > 5000 ? `${(s.p95 / 1000).toFixed(1)} s` : s.p95 ? `${s.p95} ms` : '—' }, { l: 'Errors', r: 1, f: (s) => `${s.err}%` }, { l: 'Instances', r: 1, k: 'inst' }, { l: 'Health', f: (s) => pill(s.ok ? 'Healthy' : 'Degraded', s.ok ? 'ok' : 'warn') }], D.services)}</div></section>
        ${card('How requests flow', `<div class="stack">
          <div><b style="font-weight:600">Guest opens a hosted site</b><div style="margin-top:6px">${flow(['Browser', 'Global HTTPS load balancer', 'Cloud CDN', 'Cloud Storage · static HTML'])}</div></div>
          <div><b style="font-weight:600">Guest checks dates and books</b><div style="margin-top:6px">${flow(['Makana web components', 'API Gateway', 'Cloud Run · availability, checkout', 'Firestore'])}</div></div>
          <div><b style="font-weight:600">Payment completes</b><div style="margin-top:6px">${flow(['Stripe', 'Cloud Functions · webhooks', 'Pub/Sub', 'Cloud Run · email-sms, site-builder'])}</div></div>
          <div><b style="font-weight:600">Staff use the dashboard</b><div style="margin-top:6px">${flow(['Dashboard · static, Cloud Storage', 'Cloud Run · auth', 'SendGrid · 6-digit email code', 'API Gateway', 'Cloud Run'])}</div></div></div>`)}
      </div>`;
    }
  });

  /* ---------------- Support ---------------- */
  R['hq-support'] = hq({
    title: 'Support',
    render() {
      return `${ph('Support', 'Tickets from customers, plus anyone on the team currently viewing an account in support mode.', btn('New ticket', { icon: 'plus', kind: 'primary', act: 'ticket-new' }))}
      <div class="grid g-main"><section class="card">${MK.table([{ l: 'Ticket', f: (t) => `<b>${esc(t.sub)}</b><span class="sub">${t.id} · ${esc(t.acct)}</span>` }, { l: 'Priority', f: (t) => pill(t.pri, t.pri === 'High' ? 'danger' : t.pri === 'Normal' ? 'info' : 'mute') }, { l: 'Status', f: (t) => pill(t.st, t.st === 'Solved' ? 'ok' : t.st === 'Open' ? 'warn' : 'mute') }, { l: 'Assignee', k: 'who' }, { l: 'Age', r: 1, k: 'age', ns: 1 }], D.tickets, { id: 'tickets', act: (t) => ['ticket', t.id] })}</section>
      <div class="stack">${card('Active support sessions', `<div class="list-row" style="padding:0">${MK.av('Alana Cruz', 'sm')}<span class="grow"><b>Alana Cruz</b><span class="sub" style="display:block">Viewing Kona Reef Co. · 8 min</span></span>${pill('Read-only', 'mute')}</div>`)}
        ${MK.callout('<b>Support mode is read-only by default.</b> Making changes inside a customer account asks for a reason, and the customer sees it in their audit log.', 'info', 'shield')}</div></div>`;
    }
  });

  /* ---------------- Plans & fees ---------------- */
  R['hq-plans'] = hq({
    title: 'Plans & fees',
    render() {
      return `${ph('Plans & fees', 'What each plan includes and the per-booking platform fee taken through Stripe Connect. Sample numbers.', btn('New plan', { icon: 'plus', kind: 'primary', act: 'plan-new' }))}
      <section class="card">${MK.table([{ l: 'Plan', f: (p) => `<b>${p[0]}</b>` }, { l: 'Monthly', r: 1, k: 1 }, { l: 'Platform fee', r: 1, k: 2 }, { l: 'Websites', r: 1, k: 3 }, { l: 'Seats', r: 1, k: 4 }, { l: 'Accounts', r: 1, k: 5 }, { l: 'MRR', r: 1, f: (p) => `<b>${p[6]}</b>` }], [['Starter', '$49', '2.0%', '1', '3', '41', '$2,009'], ['Growth', '$149', '1.5%', '5', '10', '63', '$9,387'], ['Pro', '$399', '1.0%', '∞', '∞', '24', '$9,576']], { stack: false })}</section>
      <div class="grid g2" style="margin-top:16px">${card('Fee rules', `${MK.toggleRow('fr1', 'Charge platform fee on reseller sales', 'Taken once, from the reseller’s side', true)}${MK.toggleRow('fr2', 'Refund platform fee with full refunds', 'Recommended for guest goodwill', true)}${MK.toggleRow('fr3', 'Minimum fee per booking', '$0.50', false)}`)}${card('Trials and coupons', `<dl class="dl"><dt>Free trial</dt><dd>30 days, no card</dd><dt>Active coupons</dt><dd>LAUNCH50 · 50% off 3 months</dd></dl>`)}</div>`;
    }
  });

  R['hq-audit'] = hq({
    title: 'Audit log',
    render() {
      const rows = [['Jordan Reyes', 'Approved Kauai Sea Caves Charters · plan Starter', 4100], ['Jordan Reyes', 'Support mode · Kai Ocean Adventures · 12 min · read-only', 1440], ['Alana Cruz', 'Support mode · Kona Reef Co. · started', 8], ['System', 'Certificate issued · book.konareef.example', 2900], ['Jordan Reyes', 'Changed plan · Ohana Luau Partners Growth → Pro', 9000], ['Alana Cruz', 'Declined request · duplicate of Aloha Concierge', 12000]];
      return `${ph('Audit log', 'Every staff action across accounts. Exported nightly to BigQuery and kept for 7 years.', btn('Export', { icon: 'download' }))}<section class="card">${MK.table([{ l: 'When', f: (r) => `<span class="nowrap">${MK.rel(r[2])}</span>` }, { l: 'Who', f: (r) => `<span class="who-cell">${MK.av(r[0], 'sm')}<b>${r[0]}</b></span>` }, { l: 'Action', k: 1 }], rows)}</section>`;
    }
  });

  /* ---------------- Sign in (email one-time code) ---------------- */
  const auth = { step: 'email', email: '' };
  const art = (title) => `<div class="auth-art">${MK.scene('sunset')}<a class="brand" href="#login" style="padding:0">${MK.logo()}<span class="brand-name" style="color:#fff">Makana<small>Booking & sites</small></span></a><p class="q">${title}</p></div>`;
  R.login = {
    bare: true, title: 'Sign in',
    render() {
      return `<div class="auth">${art('Tours, bookings and websites in one place.')}
        <div class="auth-form"><form class="auth-box" id="auth-form" novalidate>
          ${auth.step === 'email' ? `<div><h1>Sign in</h1><p class="muted" style="margin-top:6px">We’ll email you a 6-digit code. There’s no password to remember.</p></div>
            ${MK.field('Work email', `<input class="in" id="au-e" type="email" autocomplete="email" placeholder="you@business.com" value="${esc(auth.email || D.me.email)}" style="height:46px" autofocus>`)}
            <button class="btn primary lg block" type="submit">Email me a code</button>
            <p class="muted" style="font-size:13.5px;text-align:center">New to Makana? <a href="#request-access" style="color:var(--accent-text);font-weight:600">Request access</a></p>`
          : `<div><h1>Check your email</h1><p class="muted" style="margin-top:6px">Enter the code we sent to <b style="color:var(--ink)">${esc(auth.email)}</b>. It expires in 10 minutes.</p></div>
            <div class="otp" id="otp">${Array.from({ length: 6 }, (_, i) => `<input inputmode="numeric" maxlength="1" aria-label="Digit ${i + 1}" autocomplete="${i ? 'off' : 'one-time-code'}">`).join('')}</div>
            <button class="btn primary lg block" type="submit">Sign in</button>
            <div class="row between" style="font-size:13.5px"><a href="#login" data-act="au-back" class="muted">Use a different email</a><a href="#login" data-act="toast" data-msg="New code sent" style="color:var(--accent-text);font-weight:600">Resend code</a></div>
            <p class="sample-note">${icon('info', 'sm')}Mockup: any 6 digits work.</p>`}
        </form></div></div>`;
    },
    mount() {
      const form = document.getElementById('auth-form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (auth.step === 'email') { auth.email = document.getElementById('au-e').value.trim() || D.me.email; auth.step = 'code'; MK.render(); return; }
        const code = [...document.querySelectorAll('#otp input')].map((i) => i.value).join('');
        if (code.length < 6) { document.querySelector('#otp input:not([value]), #otp input').focus(); MK.toast('Enter all 6 digits', 'info'); return; }
        auth.step = 'email'; MK.ui.support = false; location.hash = auth.email.endsWith('@makana.example') ? '#hq' : '#home'; MK.toast('Signed in');
      });
      const boxes = [...document.querySelectorAll('#otp input')];
      boxes.forEach((b, i) => {
        b.addEventListener('input', () => { b.value = b.value.replace(/\D/g, '').slice(-1); if (b.value && boxes[i + 1]) boxes[i + 1].focus(); if (boxes.every((x) => x.value)) form.requestSubmit(); });
        b.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !b.value && boxes[i - 1]) boxes[i - 1].focus(); });
        b.addEventListener('paste', (e) => { const t = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6); if (!t) return; e.preventDefault(); t.split('').forEach((c, j) => boxes[j] && (boxes[j].value = c)); if (t.length === 6) form.requestSubmit(); });
      });
      boxes[0] && boxes[0].focus();
    }
  };
  MK.A['au-back'] = () => { auth.step = 'email'; MK.render(); };

  /* ---------------- Request access (public form) ---------------- */
  R['request-access'] = {
    bare: true, title: 'Request access',
    render() {
      if (MK.ui.reqSent) return `<div class="req-wrap"><a class="brand" href="#login" style="padding:0;margin-bottom:40px">${MK.logo()}<span class="brand-name">Makana</span></a>
        <div class="card pad stack" style="max-width:520px"><span class="ico-tile t-ok" style="width:48px;height:48px">${icon('okc', 'lg')}</span><h1>Thanks, we’ve got it</h1><p class="muted">Someone from Makana will review your request within one business day. When it’s approved you’ll get an email with a sign-in code, and your workspace will be ready with a free website address.</p><div class="row">${btn('Back to sign in', { href: '#login', icon: 'chevl' })}<a class="btn ghost" href="#hq-requests" data-act="req-peek">See it in Makana HQ</a></div></div></div>`;
      return `<div class="req-wrap"><a class="brand" href="#login" style="padding:0;margin-bottom:32px">${MK.logo()}<span class="brand-name">Makana<small>Booking & sites</small></span></a>
        <h1 style="font-size:clamp(28px,3.4vw,40px)">Request a Makana account</h1><p class="muted" style="margin:8px 0 24px;font-size:15.5px;max-width:60ch">Tell us about your business. We set up every account by hand so your tours, payments and website are right from day one.</p>
        <form class="card pad stack" id="req-form">
          <div><div class="lbl" style="margin-bottom:8px">You are</div><div class="choice">${[['Operator', 'I run my own tours'], ['Reseller', 'I sell others’ tours'], ['Operator + reseller', 'Both']].map(([a, b], i) => `<label class="opt ${i === 0 ? 'on' : ''}"><input type="radio" name="rtype" value="${a}"${i === 0 ? ' checked' : ''}><span><b>${a}</b><span>${b}</span></span></label>`).join('')}</div></div>
          <div class="fgrid">${MK.field('Business name', '<input class="in" id="rq-b" required placeholder="Hanalei Bay Paddle Co.">', '', 'full')}${MK.field('Your name', '<input class="in" id="rq-n" required autocomplete="name">')}${MK.field('Work email', '<input class="in" id="rq-e" type="email" required autocomplete="email">')}${MK.field('Phone', '<input class="in" id="rq-p" type="tel" autocomplete="tel">')}${MK.field('Website', '<input class="in" id="rq-w" placeholder="Optional">')}${MK.field('Where you operate', '<input class="in" id="rq-l" placeholder="Kauaʻi, HI">')}${MK.field('Bookings per month', MK.select('rq-v', ['Under 100', '100–400', '400–1,000', '1,000+'], '100–400'))}${MK.field('What do you sell?', '<textarea class="ta" id="rq-s" style="min-height:80px" placeholder="Kayak tours, SUP rentals, sunset sails…"></textarea>', '', 'full')}${MK.field('What do you use today?', MK.select('rq-c', ['Spreadsheets and phone', 'Another booking platform', 'Custom website plugin', 'Nothing yet'], 'Another booking platform'), '', 'full')}</div>
          <div class="row between"><span class="muted" style="font-size:12.5px">We’ll only use this to review your request.</span><button class="btn primary lg" type="submit">Send request</button></div>
        </form></div>`;
    },
    mount() {
      const f = document.getElementById('req-form'); if (!f) return;
      f.addEventListener('change', (e) => { if (e.target.name === 'rtype') f.querySelectorAll('.opt').forEach((o) => o.classList.toggle('on', o.contains(e.target))); });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = (id) => document.getElementById(id).value.trim();
        if (!v('rq-b') || !v('rq-n') || !v('rq-e')) { MK.toast('Add your business name, name and email', 'info'); return; }
        D.requests.unshift({ id: 'r' + Date.now(), biz: v('rq-b'), name: v('rq-n'), email: v('rq-e'), phone: v('rq-p') || '—', type: f.querySelector('[name=rtype]:checked').value, loc: v('rq-l') || '—', web: v('rq-w') || '—', volume: document.getElementById('rq-v').value + ' bookings / month', cur: document.getElementById('rq-c').value, sells: v('rq-s') || '—', ago: 0, status: 'New', checks: [v('rq-w') ? 1 : 0, 0, v('rq-p') ? 1 : 0, 0] });
        MK.ui.reqSent = true; MK.render();
      });
    }
  };
  MK.A['req-peek'] = () => { MK.ui.reqSent = false; location.hash = '#hq-requests'; };

  /* ---------------- First-run setup for a new account ---------------- */
  R.welcome = {
    bare: true, title: 'Set up your account',
    render() {
      const st = MK.ui.wz || { stripe: 0, tour: 0, site: 0 };
      MK.ui.wz = st;
      const items = [
        ['building', 'Confirm your business details', 'Name, time zone, currency and logo', 1, ''],
        ['card', 'Connect Stripe to get paid', 'Takes about 5 minutes. Guests pay you directly; payouts go to your bank.', st.stripe, btn('Connect with Stripe', { kind: 'primary', act: 'wz', data: { k: 'stripe' } })],
        ['compass', 'Add your first tour', 'Start from scratch, or import tours and availability from a spreadsheet.', st.tour, `${btn('Create tour', { act: 'wz', data: { k: 'tour' } })}${btn('Import', { kind: 'ghost', icon: 'upload', act: 'cust-import' })}`],
        ['percent', 'Check taxes and fees', 'Hawaii GET 4.712% is already set for you.', 1, ''],
        ['globe', 'Launch your website', 'Pick a template. It goes live on hanalei-bay-paddle.makana.marketing; connect your own domain any time.', st.site, btn('Choose template', { act: 'wz', data: { k: 'site' } })],
        ['userplus', 'Invite your team', 'Reps, guides and your accountant each get their own role.', 0, btn('Invite', { kind: 'ghost', href: '#team' })]
      ];
      const done = items.filter((x) => x[3]).length;
      return `<div class="req-wrap" style="max-width:820px"><div class="row between" style="margin-bottom:28px"><a class="brand" href="#home" style="padding:0">${MK.logo()}<span class="brand-name">Makana<small>Hanalei Bay Paddle Co.</small></span></a><a class="btn ghost" href="#home">Skip to dashboard</a></div>
        <h1 style="font-size:clamp(28px,3.4vw,40px)">Aloha, Kanoa. Let’s get you taking bookings.</h1><p class="muted" style="margin:8px 0 20px;font-size:15.5px">Your account was approved by Makana. Most operators finish these steps in under an hour.</p>
        <div class="row" style="margin-bottom:16px;flex-wrap:nowrap"><div style="flex:1">${MK.meter(done / items.length, 'ok tall')}</div><b class="num">${done} of ${items.length}</b></div>
        <div class="card">${items.map(([ic, a, b, d, act]) => `<div class="list-row" style="align-items:flex-start;padding:16px"><span class="ico-tile ${d ? 't-ok' : ''}">${icon(d ? 'check' : ic)}</span><span class="grow"><b style="${d ? 'color:var(--muted);text-decoration:line-through' : ''}">${a}</b><span class="sub" style="display:block;font-size:13.5px;margin-top:2px">${b}</span>${!d && act ? `<div class="row" style="margin-top:10px">${act}</div>` : ''}</span></div>`).join('')}</div>
        <p class="muted" style="margin-top:16px;font-size:13.5px">Stuck? Reply to your welcome email or book a setup call. A real person at Makana answers.</p></div>`;
    }
  };
  MK.A.wz = (el) => {
    const k = el.dataset.k;
    if (k === 'stripe') { el.disabled = true; el.querySelector('span').textContent = 'Opening Stripe…'; setTimeout(() => { MK.ui.wz.stripe = 1; MK.render(); MK.toast('Stripe connected · payouts on'); }, 1200); return; }
    MK.ui.wz[k] = 1; MK.render(); MK.toast(k === 'tour' ? 'Tour created as a draft' : 'Website live on hanalei-bay-paddle.makana.marketing');
  };
  /* ---------- HQ dialogs ---------- */
  MK.A['hq-create-go'] = () => {
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const r = { id: 'r' + Date.now(), biz: v('na-b') || 'Hanalei Bay Paddle Co.', name: v('na-n') || 'Kanoa Medeiros', email: v('na-e') || 'owner@example.com', phone: '', type: v('na-t') || 'Operator', loc: 'Hawaii', web: '', volume: '', cur: '', sells: '', status: 'In review', m: 0 };
    D.requests.unshift(r); MK.closeLayer(); MK.A['req-approve']({ dataset: { id: r.id } });
  };
  MK.A['confirm-toast'] = (el) => MK.confirm(el.dataset.t, `<p>${el.dataset.b}</p>`, el.dataset.l, () => MK.toast(el.dataset.msg));
  MK.A['acct-stripe'] = (el) => MK.modal('Send Stripe onboarding link', `<p>${esc(el.dataset.o)} gets a secure Stripe link to finish verifying ${esc(el.dataset.n)}. Links expire after 24 hours, so we send a fresh one each time.</p><div class="copy-box row" style="flex-wrap:nowrap;border:1px solid var(--line);border-radius:10px;padding:8px 8px 8px 12px" data-copy="https://connect.stripe.com/setup/e/acct_…"><code style="flex:1">connect.stripe.com/setup/e/acct_1Qx…</code>${btn('Copy', { size: 'sm', act: 'copy', icon: 'copy' })}</div>${MK.check('Also text the link to the owner', true)}`, `${btn('Cancel', { act: 'close' })}${btn('Email link', { kind: 'primary', icon: 'send', act: 'done', data: { msg: 'Stripe link emailed to the owner' } })}`);
  MK.A['acct-plan'] = (el) => MK.modal(`Change plan · ${esc(el.dataset.n)}`, `<div class="stack sm">${[['Starter', '$49 / month · 2% per booking'], ['Growth', '$149 / month · 1.5% per booking'], ['Pro', '$399 / month · 1% per booking'], ['Custom', 'Negotiated fee and limits']].map(([n, d]) => `<label class="opt ${n === el.dataset.p ? 'on' : ''}"><input type="radio" name="ap"${n === el.dataset.p ? ' checked' : ''}><span><b>${n}${n === el.dataset.p ? ' · current' : ''}</b><span>${d}</span></span></label>`).join('')}</div>${MK.field('When', MK.select('ap-w', ['Next billing date', 'Now, prorated'], 'Next billing date'))}${MK.field('Coupon', MK.select('ap-c', ['None', '1 month free', '20% off for 3 months'], 'None'))}${MK.field('Note for the audit log', MK.input('ap-n', '', { ph: 'Why the change' }))}`, `${btn('Cancel', { act: 'close' })}${btn('Change plan', { kind: 'primary', act: 'done', data: { msg: 'Plan change scheduled · synced to Stripe Billing' } })}`);
  MK.A['acct-suspend'] = (el) => MK.modal(`Suspend ${esc(el.dataset.n)}?`, `${MK.callout('<b>Websites stay up but stop taking bookings.</b> Staff can sign in read-only. Existing bookings still run, and payouts continue unless Stripe pauses them.', 'danger', 'alert')}${MK.field('Reason', MK.select('su-r', ['Unpaid subscription', 'Terms of service', 'Fraud review', 'Owner request'], 'Unpaid subscription'))}${MK.field('Message to the owner', MK.ta('su-m', '', { ph: 'Shown when they sign in', h: 70 }))}<p class="notice">Needs a second Makana admin to approve. They get a notification now.</p>`, `${btn('Cancel', { act: 'close' })}${btn('Request suspension', { kind: 'primary danger-solid', act: 'done', data: { msg: 'Suspension request sent to a second admin' } })}`);
  MK.A.ticket = (el) => {
    const t = D.tickets.find((x) => x.id === el.dataset.id);
    MK.drawer(`${esc(t.id)} · ${esc(t.sub)}`, `<div class="row tight">${pill(t.pri, t.pri === 'High' ? 'danger' : t.pri === 'Normal' ? 'info' : 'mute')}${pill(t.st, t.st === 'Solved' ? 'ok' : t.st === 'Open' ? 'warn' : 'mute')}<span class="tag">${esc(t.acct)}</span></div>
      <div class="fgrid">${MK.field('Assignee', MK.select('', ['Unassigned', 'Jordan Reyes', 'Alana Cruz'], t.who))}${MK.field('Status', MK.select('', ['Open', 'Waiting on customer', 'Solved'], t.st))}</div>
      <div class="stack sm">${[[t.acct.split(' ')[0] + ' (owner)', t.sub + '. Can you help? We have guests booked this weekend.', t.age + ' ago'], ['Jordan Reyes', 'Thanks for reaching out! Looking now. I’ve opened your account in read-only support mode.', 'Shortly after'], ['Internal note', 'Checked Stripe: verification document expired. Sent a new onboarding link.', 'Note · only Makana staff see this']].map(([w, m, when], i) => `<div class="card pad" style="${i === 2 ? 'background:var(--warn-soft, var(--panel-2))' : ''}"><div class="row between"><b>${esc(w)}</b><span class="notice">${esc(when)}</span></div><p style="margin-top:6px">${esc(m)}</p></div>`).join('')}</div>
      ${MK.field('Reply', MK.ta('tk-r', '', { ph: 'Reply to the customer, or start with /note for an internal note', h: 90 }))}`,
      `${btn('Open account in support mode', { icon: 'eye', act: 'support' })}<span class="spacer"></span>${btn('Send reply', { kind: 'primary', icon: 'send', act: 'done', data: { msg: 'Reply sent by email' } })}`, { wide: true });
  };
  MK.A['ticket-new'] = () => MK.modal('New support ticket', `<div class="fgrid">${MK.field('Account', MK.select('tn-a', D.accounts.map((a) => a.name), D.accounts[0].name), '', 'full')}${MK.field('Subject', MK.input('tn-s', '', { ph: 'What’s going on?' }), '', 'full')}${MK.field('Priority', MK.select('tn-p', ['Low', 'Normal', 'High', 'Urgent'], 'Normal'))}${MK.field('Assignee', MK.select('tn-w', ['Me', 'Jordan Reyes', 'Alana Cruz', 'Unassigned'], 'Me'))}${MK.field('Details', MK.ta('tn-d', '', { h: 110 }), '', 'full')}</div>${MK.check('Email the account owner a copy', true)}`, `${btn('Cancel', { act: 'close' })}${btn('Create ticket', { kind: 'primary', act: 'ticket-go' })}`);
  MK.A['ticket-go'] = () => { const v = (id) => document.getElementById(id).value; D.tickets.unshift({ id: 'S-' + (2292 + D.tickets.length), sub: v('tn-s') || 'New ticket', acct: v('tn-a'), pri: v('tn-p'), st: 'Open', who: v('tn-w') === 'Me' ? 'Jordan Reyes' : v('tn-w'), age: 'Just now' }); MK.closeLayer(); MK.render(); MK.toast('Ticket created'); };
  MK.A['plan-new'] = () => MK.modal('New plan', `<div class="fgrid">${MK.field('Name', MK.input('pl-n', '', { ph: 'e.g. Enterprise' }))}${MK.field('Monthly price', `<div class="affix"><span>$</span>${MK.input('pl-p', '799')}</div>`)}${MK.field('Platform fee per booking', `<div class="affix">${MK.input('pl-f', '0.8')}<span class="after">%</span></div>`)}${MK.field('Annual discount', `<div class="affix">${MK.input('pl-a', '15')}<span class="after">%</span></div>`)}${MK.field('Websites', MK.input('pl-w', 'Unlimited'))}${MK.field('Team seats', MK.input('pl-s', 'Unlimited'))}</div><div class="field"><label>Includes</label><div class="grid g2" style="gap:8px">${['Resale network', 'Text messages', 'API and webhooks', 'Custom domains', 'Priority support', 'AI features (when released)'].map((x) => MK.check(x, true)).join('')}</div></div>${MK.toggleRow('pl-v', 'Visible on the pricing page', 'Off: only Makana staff can assign it', false)}`, `${btn('Cancel', { act: 'close' })}${btn('Create plan', { kind: 'primary', act: 'done', data: { msg: 'Plan created · synced to Stripe Billing' } })}`, { wide: true });
}
