/* Hosted websites: list, overview, pages & URLs, design editor, domains & SSL, embeds, deploys. */
{
  const MK = window.MK; const D = MK.data;
  const { icon, esc, money, pill, btn, card, ph } = MK;
  const R = MK.routes;
  const sslTone = (s) => (s === 'Active' ? 'ok' : /Fail/.test(s) ? 'danger' : 'warn');
  const mini = (s) => `<div class="browser"><div class="bar"><i></i><i></i><i></i><span>${esc(s.domain)}</span></div><div class="mini-site" style="--sb:${s.theme[0]};--sa:${s.theme[1]}"><div class="mn"><i></i><i></i><i></i><i></i><b></b></div><div class="hero">${MK.scene(s.scene)}<div class="cap"><i></i><i></i><b></b></div></div></div></div>`;

  R.websites = {
    title: 'Websites',
    render() {
      return `${ph('Websites', 'Fast static sites hosted by Makana, built from your tours and categories. Connect your own domain and we handle DNS checks, SSL and the CDN.', btn('Add website', { icon: 'plus', kind: 'primary', act: 'site-new' }))}
      <div class="site-grid">${D.sites.map((s) => `<a class="card" href="#site-${s.id}" style="display:grid;overflow:hidden">
        <div style="padding:14px 14px 0">${mini(s)}</div>
        <div class="card-b stack sm"><div class="row between"><h3>${esc(s.name)}</h3>${pill(s.status, s.status === 'Live' ? 'ok' : 'warn')}</div>
          <div class="row tight" style="font-size:13px"><span class="nowrap">${icon(s.ssl === 'Active' ? 'lock' : 'alert', 'sm')} ${esc(s.domain)}</span>${s.ssl !== 'Active' ? pill(s.ssl, 'warn') : ''}</div>
          <div class="row" style="font-size:12.5px;color:var(--muted);gap:6px 14px"><span>${s.pages} pages</span><span>${s.visits ? `${MK.n(s.visits)} visits · 30 d` : 'No traffic yet'}</span>${s.conv ? `<span>${MK.pct(s.conv)} book</span>` : ''}<span>${esc(s.deploy)}</span></div></div></a>`).join('')}
        <button type="button" class="card" data-act="site-new" style="display:grid;place-content:center;justify-items:center;gap:8px;min-height:300px;border-style:dashed;color:var(--muted);background:transparent">${icon('plus', 'lg')}<b style="color:var(--ink)">Add a website</b><span style="font-size:13px;max-width:30ch">Launch a landing page for one tour, a brand, or another island</span></button>
      </div>`;
    }
  };
  MK.A['site-new'] = () => MK.modal('Add a website', `
    <div><div class="lbl" style="margin-bottom:8px">Start from a template</div><div class="grid g3">${[['Harbor', '#0f3b4c', '#ff7a59', 'sunset'], ['Reef', '#0b5876', '#f2b632', 'reef'], ['Summit', '#3b4a36', '#e2553f', 'ridge']].map(([n, a, b, s], i) => `<label class="opt ${i === 0 ? 'on' : ''}" style="display:grid;gap:8px;padding:8px"><div class="mini-site" style="--sb:${a};--sa:${b};border-radius:6px"><div class="mn"><i></i><i></i><i></i><b></b></div><div class="hero">${MK.scene(s)}<div class="cap"><i></i><b></b></div></div></div><span class="row tight"><input type="radio" name="tpl"${i === 0 ? ' checked' : ''}><b>${n}</b></span></label>`).join('')}</div></div>
    <div class="fgrid">${MK.field('Site name', MK.input('sn', 'Kailua Kayak Days'), '', 'full')}${MK.field('Free address', `<div class="affix">${MK.input('ss', 'kailua-kayak')}<span class="after">.makana.marketing</span></div>`, 'You can connect your own domain next.', 'full')}${MK.field('Show tours from', MK.select('sc', ['All categories', 'Paddle & kayak', 'Snorkel & dive'], 'Paddle & kayak'), '', 'full')}</div>`,
    `${btn('Cancel', { act: 'close' })}${btn('Create site', { kind: 'primary', act: 'site-create' })}`, { wide: true });
  MK.A['site-create'] = () => { MK.closeLayer(); MK.toast('Building kailua-kayak.makana.marketing · about 30 seconds'); };

  R.site = {
    param: true, nav: 'websites',
    title: (id) => (D.site(id) || D.sites[0]).name,
    crumbs: (id) => [['#websites', 'Websites'], [null, (D.site(id) || D.sites[0]).domain]],
    render(id) {
      const s = D.site(id) || D.sites[0];
      const tab = MK.ui['st_' + s.id] || (s.id === 'kona' ? 'domains' : 'overview');
      const tabs = [['overview', 'Overview'], ['pages', 'Pages & URLs'], ['design', 'Design'], ['domains', 'Domains & SSL'], ['embeds', 'Embeds'], ['deploys', 'Deploys']];
      return `<div class="ph"><div class="t"><div class="row tight" style="margin-bottom:6px">${pill(s.status, s.status === 'Live' ? 'ok' : 'warn')}${pill(s.ssl === 'Active' ? 'SSL active' : s.ssl, sslTone(s.ssl))}</div><h1>${esc(s.name)}</h1><p><a class="nowrap" style="text-decoration:underline" href="#site-${s.id}">${esc(s.domain)}</a> · ${esc(s.deploy)}</p></div>
        <div class="row">${btn('Visit site', { icon: 'out', act: 'toast', data: { msg: `Opens https://${s.domain}` } })}${btn(s.pending ? `Publish ${s.pending} changes` : 'Publish', { icon: 'rocket', kind: 'primary', act: 'deploy', disabled: s.id === 'kona' })}</div></div>
      ${MK.tabs('st_' + s.id, tabs, tab)}
      ${({ overview, pages: MK.sitePages, design: MK.themeLib, domains, embeds, deploys })[tab](s)}`;
    },
    mount() {}
  };

  function overview(s) {
    if (s.id === 'kona') return MK.callout('This site isn’t live yet. Finish connecting the domain in <b>Domains & SSL</b>; the preview stays available at kona-night-dives.makana.marketing.', 'warn', 'alert');
    const days = MK.series(30, 11, 610).map((d) => ({ ...d, partial: false }));
    MK._visits = days;
    return `<div class="grid g-main"><div class="stack">
      <div class="kpis">${MK.kpi('Visits, 30 d', MK.n(s.visits), '+14%', true)}${MK.kpi('Booking rate', MK.pct(s.conv), '+0.4 pts', true)}${MK.kpi('Revenue from site', money(Math.round(s.visits * s.conv * 318)), '+19%', true)}${MK.kpi('Largest paint', '1.1 s', 'Good · mobile p75', true)}</div>
      <section class="card"><div class="card-h"><h2>Visits per day</h2></div><div class="card-b"><div class="chart" id="v-chart" style="height:200px"></div></div></section>
      <section class="card"><div class="card-h"><h2>Top pages</h2></div><div class="card-b flush">${MK.table([{ l: 'Page', f: (r) => `<code>${r[0]}</code>` }, { l: 'Visits', r: 1, f: (r) => MK.n(r[1]) }, { l: 'Booked', r: 1, f: (r) => r[2] }], [['/', 6120, '2.1%'], ['/tours/sunset-sail-mai-tai-cruise', 4210, '6.8%'], ['/tours/turtle-canyon-snorkel', 3380, '5.2%'], ['/activities/snorkel-tours', 1460, '3.0%'], ['/tours/whale-watch-cruise', 1105, '4.4%']])}</div></section>
    </div><div class="stack">
      ${card('Health', [['okc', 'SSL certificate', 'Google-managed · renews automatically'], ['okc', 'DNS', 'A and AAAA records point to Makana'], ['okc', 'CDN', '97% of requests served from cache'], ['okc', 'Booking widget', 'Availability API responding in 64 ms'], ['okc', 'Search indexing', 'Sitemap submitted · 42 pages']].map(([ic, a, b]) => `<div class="check">${icon(ic, 'up')}<span><b style="font-weight:600">${a}</b><span class="muted" style="display:block;font-size:12.5px">${b}</span></span></div>`).join(''))}
      ${card('Analytics', `${MK.field('Google Analytics 4', MK.input('ga', 'G-8K2XQ7R1PD'))}<div style="height:10px"></div>${MK.field('Meta pixel', MK.input('mp', '', { ph: 'Not connected' }))}<p class="muted" style="font-size:12.5px;margin-top:10px">Purchase events fire with order value from the Makana checkout.</p>`)}
    </div></div>`;
  }

  function domains(s) {
    if (s.id === 'kona') {
      return `<div class="grid g-main"><div class="stack">
        <section class="card"><div class="card-h"><h2>Connect konanightdives.com</h2><span class="muted" style="font-size:12.5px" id="dns-checked">Checked 3 min ago</span></div><div class="card-b"><div class="steps" id="dns-steps">
          ${[['Add the domain', 'konanightdives.com and www.konanightdives.com', 'done'], ['Add these records at your registrar', 'We look for them every few minutes. Most registrars update within an hour.', 'doing'], ['Verify ownership', 'Automatic once the TXT record is found', ''], ['Issue SSL certificate', 'Google-managed certificate, renews automatically', ''], ['Live', 'Site served from Makana’s CDN on your domain', '']].map(([a, b, st], i) => `<div class="step ${st}"><span class="b">${st === 'done' ? icon('check', 'sm') : i + 1}</span><span class="x"><b>${a}</b><span>${b}</span>${i === 1 ? `<div class="tw" style="margin-top:10px;border:1px solid var(--line);border-radius:10px"><table class="dns"><thead><tr><th>Type</th><th>Name</th><th>Value</th><th>Status</th></tr></thead><tbody>
            ${[['A', '@', '203.0.113.24', 'Not found'], ['AAAA', '@', '2001:db8::24', 'Not found'], ['CNAME', 'www', 'sites.makanamarketing.com', 'Found'], ['TXT', '_makana', 'mk-verify=9f2c1ab77e', 'Not found']].map(([a, b, c, d]) => `<tr><td>${a}</td><td>${b}</td><td><span class="copy-box" data-copy="${c}">${c} <button class="btn ghost sm" type="button" data-act="copy" style="height:24px;padding:0 6px" aria-label="Copy ${c}">${icon('copy', 'sm')}</button></span></td><td style="font-family:var(--font)">${pill(d, d === 'Found' ? 'ok' : 'warn')}</td></tr>`).join('')}</tbody></table></div>
            <div class="row" style="margin-top:10px">${btn('Check again', { size: 'sm', icon: 'refresh', act: 'dns-check' })}${btn('Email these to my web person', { size: 'sm', kind: 'ghost', icon: 'mail', act: 'dns-email' })}</div>` : ''}</span></div>`).join('')}
        </div></div></section></div>
        <div class="stack">${card('Easier option', `<p style="font-size:13.5px">Point the domain’s nameservers to Makana and we’ll create every record for you, including email records you already use.</p><div class="code" style="margin-top:10px;white-space:pre">${MK.btnCopy()}ns1.makanadns.com\nns2.makanadns.com</div>`)}
          ${MK.callout('<b>Why the A record?</b> Your domain points at Makana’s global load balancer. We add the domain to our certificate map, so the SSL certificate is issued and renewed without anything else from you.', 'info')}</div></div>`;
    }
    return `<div class="grid g-main"><section class="card"><div class="card-h"><h2>Domains</h2>${btn('Connect a domain', { size: 'sm', icon: 'plus', act: 'dom-new' })}</div><div class="card-b flush">${MK.table([
      { l: 'Domain', f: (r) => `<b>${r[0]}</b>` }, { l: 'Role', k: 1 }, { l: 'SSL', f: (r) => pill(r[2], 'ok') }, { l: 'DNS', f: (r) => pill(r[3], 'ok') }],
      [[s.domain, 'Primary', 'Active · renews Feb 26', 'Verified'], [`www.${s.domain.replace(/^whales\./, '')}`, s.id === 'main' ? 'Redirects to primary' : 'Redirects to primary', 'Active', 'Verified'], [`${s.id === 'main' ? 'kai-ocean' : 'kai-whales'}.makana.marketing`, 'Free Makana address', 'Active', 'Managed']])}</div></section>
      <div class="stack">${card('Security', `${MK.toggleRow('hsts', 'Force HTTPS', 'Redirect every http:// request', true)}${MK.toggleRow('hs2', 'HSTS', 'Tell browsers to always use HTTPS', true)}`)}</div></div>`;
  }
  MK.A['dns-check'] = (el) => {
    el.disabled = true; el.querySelector('span').textContent = 'Checking…';
    setTimeout(() => {
      const steps = document.querySelectorAll('#dns-steps .step'); if (!steps.length) return;
      document.querySelectorAll('#dns-steps .dns .pill').forEach((p) => { p.className = 'pill t-ok'; p.textContent = 'Found'; });
      steps[1].className = 'step done'; steps[1].querySelector('.b').innerHTML = icon('check', 'sm');
      steps[2].className = 'step done'; steps[2].querySelector('.b').innerHTML = icon('check', 'sm');
      steps[3].className = 'step doing'; steps[3].querySelector('.x span').textContent = 'Issuing certificate · usually 10 to 30 minutes';
      document.getElementById('dns-checked').textContent = 'Checked just now';
      MK.toast('All records found · domain verified');
    }, 1400);
  };
  MK.A['dom-new'] = () => MK.modal('Connect a domain', `${MK.field('Domain you own', MK.input('dn', '', { ph: 'example.com' }), 'Don’t have one yet? You can buy one from any registrar and come back.')}${MK.toggleRow('dn2', 'Also connect www', 'www.example.com redirects to example.com', true)}`, `${btn('Cancel', { act: 'close' })}${btn('Continue', { kind: 'primary', href: '#site-kona' })}`);

  function embeds(s) {
    const items = [['Booking calendar', 'Live availability and prices for one tour', `&lt;<span class="k">makana-calendar</span> tour=<span class="s">"turtle-canyon-snorkel"</span>&gt;&lt;/<span class="k">makana-calendar</span>&gt;`], ['Book button', 'Opens the booking flow in an overlay', `&lt;<span class="k">makana-book</span> tour=<span class="s">"sunset-sail-mai-tai-cruise"</span>&gt;Book now&lt;/<span class="k">makana-book</span>&gt;`], ['Tour grid', 'Cards for a category or hand-picked tours', `&lt;<span class="k">makana-tours</span> category=<span class="s">"snorkel-tours"</span> limit=<span class="s">"6"</span>&gt;&lt;/<span class="k">makana-tours</span>&gt;`], ['Cart', 'Mini cart that follows the guest across pages', `&lt;<span class="k">makana-cart</span>&gt;&lt;/<span class="k">makana-cart</span>&gt;`]];
    return `<div class="grid g-main"><div class="stack">
      ${card('1. Add the script once', `<p class="muted" style="font-size:13.5px;margin-bottom:10px">Works on any site: WordPress, Squarespace, a hotel’s site or plain HTML. Your Makana-hosted sites include it already.</p>${MK.code(`&lt;<span class="k">script</span> src=<span class="s">"https://embed.makanamarketing.com/v1.js"</span> data-account=<span class="s">"kai-ocean"</span> async&gt;&lt;/<span class="k">script</span>&gt;`)}`)}
      <section class="card"><div class="card-h"><h2>2. Place components</h2></div><div class="card-b stack">${items.map(([a, b, c]) => `<div><b style="font-weight:600">${a}</b><p class="muted" style="font-size:13px;margin:2px 0 8px">${b}</p>${MK.code(c)}</div>`).join('')}</div></section>
    </div><div class="stack">
      ${card('Preview: booking calendar', `<div class="pv" style="box-shadow:none;border:1px solid var(--line);--pb:${s.theme[0]};--pa:${s.theme[1]}"><div class="bw" style="border:0"><div class="pr">$89 <span style="font-size:13px;font-weight:500;color:#6a6f6e">per adult</span></div><div class="mcal">${Array.from({ length: 14 }, (_, i) => `<i class="${i === 2 ? 's' : ''}">${MK.addDays(MK.today, i).getDate()}</i>`).join('')}</div><div style="display:flex;gap:6px;font-size:12px">${['8:00', '11:00', '2:00'].map((x, i) => `<span style="flex:1;border:1px solid #dfe3e2;border-radius:8px;padding:6px;text-align:center;${i === 1 ? 'border-color:var(--pb);font-weight:700' : ''}">${x}</span>`).join('')}</div><div class="go">Book · 2 adults · $178</div></div></div>`)}
      ${card('Allowed sites', `<p class="muted" style="font-size:13px;margin-bottom:10px">Components only load on these domains.</p>${['kaioceanhawaii.com', 'halekaihotel.example', 'alohaconcierge.example'].map((d) => `<div class="row" style="padding:6px 0;flex-wrap:nowrap"><code style="flex:1">${d}</code>${btn('', { size: 'sm', kind: 'ghost', icon: 'x', title: 'Remove', act: 'allow-rm', data: { d } })}</div>`).join('')}${btn('Add domain', { size: 'sm', kind: 'ghost', icon: 'plus', act: 'allow-add' })}`)}
    </div></div>`;
  }

  function deploys(s) {
    const rows = [['v128', 'Live', 'Leilani Kahale', 'Updated Sunset Sail price, About page', '38 s', '5 hr ago'], ['v127', '', 'Auto · tour change', 'Whale Watch Cruise photos', '31 s', 'Yesterday'], ['v126', '', 'Marcus Bell', 'New FAQ section on tour pages', '44 s', '3 d ago'], ['v125', 'Failed', 'Auto · tour change', 'Image too large (24 MB), skipped and retried', '12 s', '3 d ago'], ['v124', '', 'Leilani Kahale', 'Holiday banner', '36 s', '6 d ago']];
    return `<section class="card"><div class="card-h"><h2>Deploy history</h2>${MK.toggleRow('autodep', 'Publish catalog changes automatically', '', true).replace('toggle-row', 'toggle-row" style="padding:0;border:0')}</div><div class="card-b flush">${MK.table([
      { l: 'Version', f: (r) => `<b>${r[0]}</b>${r[1] ? ' ' + pill(r[1], r[1] === 'Live' ? 'ok' : 'danger') : ''}` }, { l: 'Changes', f: (r) => `${esc(r[3])}<span class="sub">${esc(r[2])}</span>` }, { l: 'Build', r: 1, k: 4 }, { l: 'When', r: 1, k: 5 },
      { l: '', r: 1, f: (r) => r[1] === 'Live' || r[1] === 'Failed' ? '' : btn('Roll back', { size: 'sm', icon: 'undo', act: 'rollback', data: { v: r[0], w: r[3] } }) }], rows)}</div>
      <div class="card-f"><span class="muted" style="font-size:12.5px">Each deploy renders static HTML, uploads it to Cloud Storage and purges the CDN. Old versions are kept for 90 days.</span></div></section>`;
  }

  MK.A.deploy = () => {
    MK.modal('Publish kaioceanhawaii.com', `<div class="steps" id="dep-steps">${[['Render 42 pages', ''], ['Optimize 118 images', ''], ['Upload to Cloud Storage', ''], ['Purge CDN cache', ''], ['Live as v129', '']].map(([a], i) => `<div class="step ${i === 0 ? 'doing' : ''}"><span class="b">${i + 1}</span><span class="x"><b>${a}</b></span></div>`).join('')}</div>`, btn('Close', { act: 'close' }));
    let i = 0;
    const iv = setInterval(() => {
      const st = document.querySelectorAll('#dep-steps .step'); if (!st.length) { clearInterval(iv); return; }
      st[i].className = 'step done'; st[i].querySelector('.b').innerHTML = icon('check', 'sm'); i++;
      if (i < st.length) st[i].className = 'step doing'; else { clearInterval(iv); D.sites[0].pending = 0; D.sites[0].deploy = 'v129 · just now'; MK.toast('kaioceanhawaii.com is live · v129'); }
    }, 650);
    MK.cleanup.push(() => clearInterval(iv));
  };

  const _r = R.site.mount;
  R.site.mount = (el, id) => { _r(el, id); const c = document.getElementById('v-chart'); if (c) MK.columns(c, MK._visits, { label: 'Visits per day', money: false, fmt: (v) => MK.n(v) }); };
  /* ---------- website dialogs ---------- */
  document.addEventListener('input', (e) => { if (e.target.id === 'pg-t') { const u = document.getElementById('pg-u'); if (u) u.value = e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); } });
  MK.A['dns-email'] = () => MK.modal('Email DNS instructions', `${MK.field('Send to', MK.input('de', '', { type: 'email', ph: 'webperson@example.com' }))}${MK.field('Note', MK.ta('dn2', 'Hi! Could you add these records for konanightdives.com? Mahalo!', { h: 70 }))}<p class="notice">They get the exact records, a link to check progress, and nothing else from your account.</p>`, `${btn('Cancel', { act: 'close' })}${btn('Send', { kind: 'primary', icon: 'send', act: 'done', data: { msg: 'DNS instructions emailed' } })}`);
  MK.A['allow-add'] = () => MK.modal('Allow another site', `${MK.field('Domain', MK.input('ad1', '', { ph: 'partner-site.com' }), 'Subdomains are included, e.g. www.')}${MK.field('Partner', MK.select('ad2', ['None (my own site)', ...D.partners.resellers.map((r) => r.name)], 'Halekai Hotel'), 'Sales from this site are credited to the partner')}`, `${btn('Cancel', { act: 'close' })}${btn('Allow', { kind: 'primary', act: 'done', data: { msg: 'Domain allowed · components load there now' } })}`);
  MK.A['allow-rm'] = (el) => MK.confirm(`Stop allowing ${esc(el.dataset.d)}?`, '<p>Booking components on that site stop loading right away. Existing bookings aren’t affected.</p>', 'Remove', () => MK.toast(`${esc(el.dataset.d)} removed`), { danger: true });
  MK.A.rollback = (el) => MK.confirm(`Roll back to ${esc(el.dataset.v)}?`, `<p>The site goes back to how it was at ${esc(el.dataset.v)} (“${esc(el.dataset.w)}”). Live prices and availability still come from Makana, so they stay current.</p><p class="notice">You can roll forward again from this list.</p>`, 'Roll back', () => MK.toast(`Rolled back to ${esc(el.dataset.v)} · live in seconds`, 'undo'));
}
