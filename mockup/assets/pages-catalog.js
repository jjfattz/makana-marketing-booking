/* Tours list, categories, partners & resale. The tour editor lives in pages-tours.js. */
{
  const MK = window.MK; const D = MK.data;
  const { icon, esc, money, pill, btn, card, ph } = MK;
  const R = MK.routes;
  const statusTone = { Active: 'ok', Draft: 'mute', Archived: 'mute' };

  /* ---------------- Tours list ---------------- */
  R.tours = {
    title: 'Tours',
    render() {
      const f = MK.ui.tf || 'all', v = MK.ui.tv || 'grid';
      const list = D.tours.filter((t) => f === 'all' || (f === 'own' ? t.source === 'own' : f === 'resale' ? t.source === 'resale' : t.status === 'Draft'));
      const next7 = (t) => { let c = 0, b = 0; for (let i = 0; i < 7; i++) for (const d of D.departures(MK.addDays(MK.today, i))) if (d.t.id === t.id) { c += d.cap; b += d.booked; } return c ? b / c : 0; };
      return `${ph('Tours', 'Your own tours and the ones you resell from partners. Publishing a tour builds its page on every website you choose.', `${btn('Find tours to resell', { icon: 'share', href: '#network' })}${btn('New tour', { icon: 'plus', kind: 'primary', act: 'tour-new' })}`)}
      <div class="row" style="margin-bottom:16px">${MK.seg('tf', [['all', `All · ${D.tours.length}`], ['own', 'Own'], ['resale', 'Resold'], ['draft', 'Drafts']], f)}<div class="search">${icon('search', 'sm')}<input class="in" id="t-q" placeholder="Search tours"></div><span class="spacer"></span>${MK.seg('tv', [['grid', icon('grid', 'sm')], ['list', icon('list', 'sm')]], v)}</div>
      ${v === 'grid' ? `<div class="tour-grid" id="t-list">${list.map((t) => { const u = next7(t); return `<a class="tcard" href="#tour-${t.id}" data-n="${esc(t.name.toLowerCase())}"><div class="img">${MK.scene(t.scene)}${pill(t.status, statusTone[t.status])}${t.source === 'resale' ? `<span class="src pill t-info" style="background:var(--panel)">Resold</span>` : ''}</div>
        <div class="bd3"><h3>${esc(t.name)}</h3><div class="meta"><span>${icon('clock', 'sm')}${t.dur}</span><span>${icon('layers', 'sm')}${esc(D.catOf(t.cat).name)}</span>${t.source === 'resale' ? `<span>${icon('share', 'sm')}${esc(t.supplier)}</span>` : `<span>${icon('calendar', 'sm')}${t.times.length}× daily</span>`}</div>
        ${t.status === 'Active' ? `<div style="display:grid;grid-template-columns:1fr max-content;gap:10px;align-items:center;font-size:12.5px"><span>${MK.meter(u)}</span><span class="muted num">${Math.round(u * 100)}% full next 7 days</span></div>` : `<p class="muted" style="font-size:12.5px">Not on sale · 3 of 6 sections complete</p>`}
        <div class="ft"><span class="price">${money(t.price)}<small> ${t.unit || 'from'}</small></span><span class="spacer"></span><span class="muted" style="font-size:12.5px">${t.b30 ? `${MK.n(t.b30)} guests · 30 d` : '—'}</span></div></div></a>`; }).join('')}
        <a class="tcard" href="#tours" data-act="tour-new" style="border-style:dashed;display:grid;place-content:center;justify-items:center;gap:8px;min-height:280px;color:var(--muted)">${icon('plus', 'lg')}<b style="color:var(--ink)">Create a tour</b><span style="font-size:13px">Or duplicate an existing one</span></a></div>`
        : `<section class="card">${MK.table([
          { l: 'Tour', f: (t) => `<span class="who-cell"><span class="thumb s40">${MK.scene(t.scene)}</span><span><b>${esc(t.name)}</b><span>${esc(D.catOf(t.cat).name)} · ${t.dur}</span></span></span>`, s: (t) => t.name },
          { l: 'Status', f: (t) => pill(t.status, statusTone[t.status]), s: (t) => t.status },
          { l: 'Source', f: (t) => t.source === 'resale' ? `Resold · ${esc(t.supplier)}` : 'Own', s: (t) => t.source },
          { l: 'Price from', r: 1, f: (t) => money(t.price), s: (t) => t.price },
          { l: 'Guests, 30 d', r: 1, f: (t) => MK.n(t.b30), s: (t) => t.b30 },
          { l: 'Revenue, 30 d', r: 1, f: (t) => `<b>${money(t.rev30)}</b>`, s: (t) => t.rev30 }
        ], list, { id: 'tours', href: (t) => `#tour-${t.id}`, sort: [5, 'desc'] })}</section>`}`;
    },
    mount() {
      const q = document.getElementById('t-q');
      q.addEventListener('input', () => { const v = q.value.toLowerCase(); document.querySelectorAll('#t-list .tcard[data-n], .tbl tbody tr').forEach((c) => (c.style.display = (c.dataset.n || c.textContent.toLowerCase()).includes(v) ? '' : 'none')); });
    }
  };

  /* ---------------- Categories ---------------- */
  R.categories = {
    title: 'Categories',
    render() {
      return `${ph('Categories', 'Group tours into pages like “Snorkel & dive”. Each category gets its own page and URL on your websites.', btn('New category', { icon: 'plus', kind: 'primary', act: 'cat', data: { id: 'new' } }))}
      <div class="grid g-main"><section class="card">${MK.table([
        { l: '', ns: 1, f: () => `<span class="muted" style="cursor:grab">${icon('grip', 'sm')}</span>` },
        { l: 'Category', f: (c) => `<span class="who-cell">${c.img ? `<span class="thumb s40">${MK.scene(c.img)}</span>` : `<span class="ico-tile">${icon('image')}</span>`}<span><b>${esc(c.name)}</b><span>${c.n} tour${c.n === 1 ? '' : 's'} · ${c.gallery.length ? `${c.gallery.length} gallery photos` : 'no gallery'}</span></span></span>`, s: (c) => c.name },
        { l: 'Page address', f: (c) => `<code>/activities/${c.slug}</code>`, s: (c) => c.slug },
        { l: 'Status', f: (c) => pill(c.vis, c.vis === 'Published' ? 'ok' : 'mute'), s: (c) => c.vis }
      ], D.cats, { id: 'cats', act: (c) => ['cat', c.id], stack: false })}</section>
      <div class="stack">${card('URL pattern', `${MK.field('Category pages', `<div class="affix"><span>/</span>${MK.input('cp-pat', 'activities')}<span class="after">/{slug}</span></div>`, 'Set per website in Pages. Old addresses redirect automatically.')}`)}
        ${MK.callout('Drag rows to set the order categories appear in site navigation. The main image and gallery are optional; without one, the page uses the first tour’s cover photo.', 'info', 'grip')}</div></div>`;
    }
  };
  const catDraft = {};
  MK.A.cat = (el) => {
    const id = el.dataset.id;
    const c = D.cats.find((x) => x.id === id) || (catDraft.new ||= { id: 'new', name: '', slug: '', vis: 'Hidden', img: '', gallery: [], sort: 'Manual', n: 0 });
    const tours = D.tours.filter((t) => t.cat === c.id);
    MK.drawer(c.id === 'new' ? 'New category' : esc(c.name), `
      <div class="field"><label>Main image <span class="muted" style="font-weight:400">· optional</span></label>
        ${c.img ? `<div class="cat-img">${MK.scene(c.img)}<div class="row tight">${btn('Replace', { size: 'sm', icon: 'image', act: 'cat-img', data: { id: c.id } })}${btn('Remove', { size: 'sm', icon: 'trash', act: 'cat-img-rm', data: { id: c.id } })}</div></div><span class="hint">Shown as the banner on the category page and on category cards</span>`
          : `<button type="button" class="drop" data-act="cat-img" data-id="${c.id}" style="width:100%">${icon('image', 'lg')}<b>Add a main image</b><span>Without one, the page uses ${tours[0] ? `the cover of ${esc(tours[0].name)}` : 'a plain header'}</span></button>`}</div>
      <div class="field"><label>Gallery <span class="muted" style="font-weight:400">· optional · ${c.gallery.length} photos</span></label>
        <div class="gallery">${c.gallery.map((s, i) => `<div class="tile">${MK.scene(s)}<button type="button" class="x-btn" data-act="cat-gal-rm" data-id="${c.id}" data-i="${i}" aria-label="Remove photo" style="position:absolute;right:4px;top:4px;background:var(--panel);width:26px;height:26px">${icon('x', 'sm')}</button></div>`).join('')}<button class="add" type="button" data-act="cat-gal-add" data-id="${c.id}">${icon('plus')}Add photos</button></div>
        <span class="hint">A strip of photos on the category page. Each needs alt text, like tour photos.</span></div>
      <div class="fgrid">${MK.field('Name', MK.input('cn', c.name), '', 'full')}${MK.field('Page address', `<div class="affix"><span>/activities/</span>${MK.input('cs', c.slug)}</div>`, '', 'full')}${MK.field('Intro text', `<textarea class="ta">Get in the water with Oʻahu’s best snorkel trips, from turtle reefs off Waikiki to night dives with manta rays.</textarea>`, '', 'full')}${MK.field('Sort tours by', MK.select('csort', ['Manual', 'Best selling', 'Price, low to high', 'Price, high to low'], c.sort || 'Manual'))}${MK.field('Visibility', MK.select('cvis', ['Published', 'Hidden'], c.vis))}</div>
      <div><div class="lbl" style="margin-bottom:8px">Tours in this category</div><div class="card">${tours.map((t) => `<div class="list-row">${icon('grip', 'sm')}<span class="thumb s40">${MK.scene(t.scene)}</span><span class="grow"><b>${esc(t.name)}</b></span>${pill(t.status, statusTone[t.status])}</div>`).join('') || '<p class="muted" style="padding:14px 16px">No tours yet.</p>'}</div></div>
      ${MK.field('SEO title', MK.input('cseo', `${c.name || 'Category'} on Oʻahu | Kai Ocean Adventures`))}`,
      `${c.id !== 'new' ? btn('Delete', { kind: 'ghost danger', act: 'toast', data: { msg: 'Categories with tours can’t be deleted' } }) : ''}<span class="spacer"></span>${btn('Cancel', { act: 'close' })}${btn('Save', { kind: 'primary', act: 'cat-save', data: { id: c.id } })}`);
  };
  const catOf = (id) => D.cats.find((x) => x.id === id) || catDraft.new;
  const reopen = (id) => MK.A.cat({ dataset: { id } });
  MK.A['cat-img'] = (el) => MK.modal('Choose main image', `<div class="gallery">${['reef', 'sunset', 'whale', 'island', 'ridge', 'night', 'fire'].map((s) => `<button type="button" class="tile" data-act="cat-img-pick" data-id="${el.dataset.id}" data-s="${s}" aria-label="Use ${s}">${MK.scene(s)}</button>`).join('')}</div><div class="drop">${icon('upload')}<b>Or upload a new image</b><span>At least 1600 px wide · cropped to 3:1 on the page</span></div>${MK.field('Alt text', MK.input('ci-alt', '', { ph: 'Describe the photo' }))}`, btn('Cancel', { act: 'cat-back', data: { id: el.dataset.id } }), { wide: true });
  MK.A['cat-img-pick'] = (el) => { catOf(el.dataset.id).img = el.dataset.s; reopen(el.dataset.id); MK.toast('Main image set'); };
  MK.A['cat-img-rm'] = (el) => { catOf(el.dataset.id).img = ''; reopen(el.dataset.id); };
  MK.A['cat-gal-add'] = (el) => { const c = catOf(el.dataset.id); c.gallery.push(['island', 'reef', 'sunset', 'ridge'][c.gallery.length % 4]); reopen(el.dataset.id); MK.toast('Photo added to the gallery'); };
  MK.A['cat-gal-rm'] = (el) => { catOf(el.dataset.id).gallery.splice(+el.dataset.i, 1); reopen(el.dataset.id); };
  MK.A['cat-back'] = (el) => reopen(el.dataset.id);
  MK.A['cat-save'] = (el) => {
    const c = catOf(el.dataset.id); const name = document.getElementById('cn').value || 'New category';
    Object.assign(c, { name, slug: document.getElementById('cs').value || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), vis: document.getElementById('cvis').value, sort: document.getElementById('csort').value });
    if (c.id === 'new') { c.id = 'c' + Date.now(); D.cats.push(c); delete catDraft.new; }
    MK.closeLayer(); MK.render(); MK.toast('Category saved · page rebuilt');
  };
  MK.A['tour-new'] = (el, e) => {
    e && e.preventDefault && e.preventDefault();
    MK.modal('Create a tour', `${MK.field('Tour name', MK.input('tn-n', '', { ph: 'e.g. Mokulua Islands Kayak Tour' }))}
      <div class="field"><label>How it’s sold</label><div class="stack sm">${[['Shared seats', 'Guests buy tickets on a departure with a set number of seats', 'users'], ['Private', 'One booking takes the whole boat, van or guide', 'lock'], ['Resell a partner’s tour', 'Live availability from another operator on Makana', 'share']].map(([a, b, ic], i) => `<label class="opt ${i === 0 ? 'on' : ''}"><input type="radio" name="tn"${i === 0 ? ' checked' : ''}><span><b>${a}</b><span>${b}</span></span></label>`).join('')}</div></div>
      <div class="fgrid">${MK.field('Category', MK.select('tn-c', D.cats.map((c) => c.name), 'Snorkel & dive'))}${MK.field('Start from', MK.select('tn-f', ['Blank tour', ...D.tours.filter((t) => t.source === 'own').map((t) => `Copy of ${t.name}`)], 'Blank tour'))}</div>`,
      `${btn('Cancel', { act: 'close' })}${btn('Create draft', { kind: 'primary', act: 'tour-new-go' })}`);
  };
  MK.A['tour-new-go'] = () => { MK.ui.tt = 'content'; MK.go('#tour-kayak', () => { MK.render(); MK.toast('Draft created · fill in each tab, then publish'); }); };

  /* ---------------- Partners & resale ---------------- */
  R.network = {
    title: 'Partners & resale',
    render() {
      const P = D.partners;
      return `${ph('Partners & resale', 'Resell other operators’ tours with live availability, and let resellers sell yours. Makana splits every payment automatically.', `${btn('Invite a reseller', { icon: 'userplus', act: 'invite-reseller' })}${btn('Find tours to resell', { icon: 'search', kind: 'primary', act: 'market' })}`)}
      <div class="kpis" style="margin-bottom:16px">${MK.kpi('Resold revenue, 30 d', money(45572), '+22%', true)}${MK.kpi('Commission earned', money(7447), '', true)}${MK.kpi('Sold by your resellers', money(38430), '+9%', true)}${MK.kpi('Commission you owe', money(5109.8, true), 'Next settlement Monday', false)}</div>
      <div class="stack">
        <section class="card"><div class="card-h"><h2>Tours you resell</h2><span class="muted" style="font-size:13px">You are the reseller</span></div><div class="card-b flush">${MK.table([
          { l: 'Supplier', f: (r) => `<b>${esc(r.name)}</b><span class="sub">${esc(r.island)}</span>`, s: (r) => r.name },
          { l: 'Tours', r: 1, f: (r) => `${r.sell} of ${r.tours}`, s: (r) => r.sell },
          { l: 'Your commission', r: 1, k: 'comm', s: (r) => parseFloat(r.comm) },
          { l: 'Availability', f: (r) => pill(r.sync, r.sync === 'Live' ? 'ok' : 'warn'), s: (r) => r.sync },
          { l: 'Sales, 30 d', r: 1, f: (r) => `<b>${money(r.sales30)}</b>`, s: (r) => r.sales30 }], P.suppliers, { id: 'suppliers' })}</div></section>
        <section class="card"><div class="card-h"><h2>Who resells your tours</h2><span class="muted" style="font-size:13px">You are the supplier</span></div><div class="card-b flush">${MK.table([
          { l: 'Reseller', f: (r) => `<b>${esc(r.name)}</b><span class="sub">${esc(r.kind)}</span>`, s: (r) => r.name },
          { l: 'Tours', r: 1, k: 'tours', s: (r) => r.tours },
          { l: 'Commission', r: 1, k: 'comm', s: (r) => parseFloat(r.comm) },
          { l: 'Settlement', f: (r) => r.terms === 'Pending approval' ? `${pill('Pending approval', 'warn')} ${btn('Review', { size: 'sm', act: 'reseller-review', data: { n: r.name } })}` : esc(r.terms), s: (r) => r.terms },
          { l: 'Sales, 30 d', r: 1, f: (r) => money(r.sales30), s: (r) => r.sales30 },
          { l: 'Owed', r: 1, f: (r) => `<b>${money(r.owed, true)}</b>`, s: (r) => r.owed }], P.resellers, { id: 'resellers' })}</div></section>
      </div>`;
    }
  };
  MK.A.market = () => MK.drawer('Tours on the Makana network', `
    <div class="search" style="max-width:none">${MK.icon('search', 'sm')}<input class="in" placeholder="Island, activity or operator"></div>
    ${[['night', 'Manta Ray Night Snorkel', 'Kona Reef Co. · Hawaiʻi Island', 139, '20%', 'Selling'], ['ridge', 'Volcano Rim Sunset Hike', 'Big Island Lava Treks · Hawaiʻi Island', 189, '18%', ''], ['island', 'Haleakalā Sunrise Ride', 'Maui Sky Zipline · Maui', 229, '15%', ''], ['fire', 'Oceanfront Luau & Fire Show', 'Ohana Luau Partners · Oʻahu', 175, '15%', 'Selling'], ['reef', 'Molokini Crater Snorkel', 'Kona Reef Co. · Maui', 159, '20%', '']].map(([s, n, o, p, c, st]) => `<div class="row" style="flex-wrap:nowrap;align-items:flex-start;padding-bottom:14px;border-bottom:1px solid var(--line)"><span class="thumb s64">${MK.scene(s)}</span><div class="grow"><b style="font-weight:600">${n}</b><div class="muted" style="font-size:13px">${o}</div><div class="row tight" style="margin-top:6px"><span class="tag">${money(p)} retail</span><span class="tag">${c} commission</span><span class="tag">Instant confirm</span></div></div>${st ? pill('Selling', 'ok') : btn('Request', { size: 'sm', act: 'resale-req', data: { n, o: o.split(' · ')[0], c } })}</div>`).join('')}`, '', { wide: true });
  MK.A['invite-reseller'] = () => MK.modal('Invite a reseller', `<p class="muted">Hotels, activity desks and travel agents can sell your tours with live availability. They join free as a reseller account.</p>
    <div class="fgrid">${MK.field('Business name', MK.input('ir-n', '', { ph: 'e.g. Halekai Hotel concierge' }))}${MK.field('Contact email', MK.input('ir-e', '', { type: 'email', ph: 'name@business.com' }))}${MK.field('Commission', `<div class="affix">${MK.input('ir-c', '15')}<span class="after">%</span></div>`)}${MK.field('Settlement', MK.select('ir-s', ['Weekly', 'Net 15', 'Monthly'], 'Weekly'), 'When Makana pays you their sales, minus commission')}</div>
    <div class="field"><label>Tours they can sell</label><div class="grid g2" style="gap:8px">${D.tours.filter((t) => t.source === 'own' && t.status === 'Active').map((t) => MK.check(esc(t.name), t.id !== 'charter')).join('')}</div></div>
    ${MK.toggleRow('ir-a', 'Approve their bookings automatically', 'Off: you confirm each booking', true)}${MK.field('Message', MK.ta('ir-m', 'Aloha! We’d love to have you sell our tours. You’ll see live availability and get paid automatically.', { h: 70 }))}`,
    `${btn('Cancel', { act: 'close' })}${btn('Send invite', { kind: 'primary', icon: 'send', act: 'done', data: { msg: 'Invite sent · they’ll appear here once they join' } })}`, { wide: true });
  MK.A['reseller-review'] = (el) => MK.modal(`Review ${esc(el.dataset.n)}`, `<dl class="dl"><dt>Business</dt><dd>${esc(el.dataset.n)} · online agency</dd><dt>Website</dt><dd>islandhoppertravel.example</dd><dt>Wants to sell</dt><dd>Sunset Sail, Turtle Canyon Snorkel, Whale Watch Cruise</dd><dt>Asked for</dt><dd>20% commission, monthly settlement</dd><dt>Verified</dt><dd>Business identity checked by Stripe</dd></dl><div class="fgrid">${MK.field('Offer commission', `<div class="affix">${MK.input('', '18')}<span class="after">%</span></div>`)}${MK.field('Settlement', MK.select('', ['Weekly', 'Net 15', 'Monthly'], 'Net 15'))}</div>`, `${btn('Decline', { kind: 'ghost danger', act: 'done', data: { msg: 'Request declined' } })}<span class="spacer"></span>${btn('Counter-offer', { act: 'done', data: { msg: 'Counter-offer sent: 18%, Net 15' } })}${btn('Approve', { kind: 'primary', act: 'done', data: { msg: 'Approved · they can start selling now' } })}`);
  MK.A['resale-req'] = (el) => MK.modal(`Resell ${esc(el.dataset.n)}`, `<p class="muted">Sold by ${esc(el.dataset.o)}. Live availability comes from their calendar.</p><dl class="dl"><dt>Commission offered</dt><dd>${esc(el.dataset.c)}</dd><dt>You’d sell at</dt><dd>Their retail price</dd><dt>Payment</dt><dd>Guest pays you; Makana sends the supplier their net amount automatically</dd></dl>${MK.field('Show on', `<div class="row">${MK.check('kaioceanhawaii.com', true)}${MK.check('Point of sale', true)}</div>`)}${MK.field('Message to supplier', MK.ta('', 'Aloha! We’d like to offer your tour to our guests.', { h: 64 }))}`, `${btn('Cancel', { act: 'close' })}${btn('Send request', { kind: 'primary', act: 'done', data: { msg: `Request sent to ${esc(el.dataset.o)}` } })}`);
}
