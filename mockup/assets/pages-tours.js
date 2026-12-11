/* Tour editor: content, availability (bulk scheduling), pricing, add-ons, checkout questions, booking rules,
   disclaimers & policies, pages & SEO, resale. Every button opens the dialog it would open in the product. */
{
  const MK = window.MK; const D = MK.data;
  const { icon, esc, money, pill, btn, card } = MK;
  const R = MK.routes;
  const statusTone = { Active: 'ok', Draft: 'mute', Archived: 'mute' };
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const cur = () => D.tour((location.hash.match(/^#tour-(.+)$/) || [])[1]) || D.tours[0];
  const tb = (t, path) => `${t.id}:${path}`;
  const val = (id) => (document.getElementById(id) || {}).value || '';
  const on = (id) => !!(document.getElementById(id) || {}).checked;
  const rte = (html, path, t, o = {}) => MK.rte(html, o).replace('class="rte-body"', `class="rte-body" data-tb="${tb(t, path)}"`);
  const xbtn = (act, data) => `<button type="button" class="x-btn" data-act="${act}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')} aria-label="Remove">${icon('x', 'sm')}</button>`;
  const guides = ['Ikaika N.', 'Malia K.', 'Keoni P.', 'Captain Ana L.'];
  const boats = ['Catamaran Nalu', 'Catamaran Kai', 'Zodiac Honu', 'Van 1 · 14 seats', 'Van 2 · 14 seats', 'Kayak fleet · 12'];

  /* text typed into data-tb fields is written straight into the sample data, so re-renders keep it */
  const setPath = (obj, path, v) => { const ks = path.split('.'); const last = ks.pop(); const o = ks.reduce((a, k) => a[k], obj); o[last] = v; };
  document.addEventListener('input', (e) => {
    const el = e.target.closest && e.target.closest('[data-tb]'); if (!el) return;
    const [id, path] = el.dataset.tb.split(':'); const t = D.tour(id); if (!t) return;
    try { setPath(D.tx(t), path, el.isContentEditable ? el.innerHTML : el.value); } catch (err) { /* path not in sample data */ }
  });
  /* small segmented control inside dialogs (doesn't re-render the page) */
  MK.mseg = (name, items, v) => `<div class="seg" role="radiogroup" data-name="${name}">${items.map(([k, l]) => `<button type="button" class="${k === v ? 'on' : ''}" data-act="mseg" data-v="${k}">${l}</button>`).join('')}</div>`;
  MK.A.mseg = (el) => { const g = el.closest('.seg'); g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); g.dataset.v = el.dataset.v; g.dispatchEvent(new Event('change', { bubbles: true })); };
  const msegVal = (name) => { const g = document.querySelector(`.seg[data-name="${name}"]`); return g ? (g.querySelector('.on') || {}).dataset?.v : ''; };

  /* ---------------- Tour editor shell ---------------- */
  const TABS = (t) => [['content', 'Content'], ['availability', 'Availability'], ['pricing', 'Pricing'], ['addons', 'Add-ons', D.tx(t).addons.length], ['questions', 'Checkout questions', D.tx(t).questions.length], ['rules', 'Booking rules'], ['policies', 'Disclaimers & policies'], ['channels', 'Pages & SEO'], ['resale', t.source === 'resale' ? 'Supplier' : 'Resale']];
  R.tour = {
    param: true, nav: 'tours',
    title: (id) => (D.tour(id) || {}).name || 'Tour',
    crumbs: (id) => [['#tours', 'Tours'], [null, (D.tour(id) || {}).name || 'Tour']],
    render(id) {
      const t = D.tour(id) || D.tours[0];
      const tabs = TABS(t);
      const tab = tabs.some((x) => x[0] === MK.ui.tt) ? MK.ui.tt : 'availability';
      const site = D.sites[0]; const x = D.tx(t);
      return `
      <div class="th-hero"><span class="thumb">${MK.scene(t.scene)}</span><div style="flex:1 1 300px"><div class="row tight" style="margin-bottom:6px">${pill(t.status, statusTone[t.status])}${t.source === 'resale' ? pill(`Resold from ${t.supplier}`, 'info') : ''}${t.season ? pill(`Season ${t.season}`, 'mute', true) : ''}</div><h1>${esc(t.name)}</h1>
        ${x.subtitle ? `<p style="margin-top:4px;color:var(--ink-2)">${esc(x.subtitle)}</p>` : ''}<p class="muted" style="margin-top:4px;font-size:13px"><a href="#site-main" class="nowrap" style="text-decoration:underline">${site.domain}/tours/${t.slug}</a></p></div>
        <div class="row">${btn('Preview', { icon: 'eye', act: 'tour-preview' })}${btn('', { icon: 'copy', title: 'Duplicate tour', act: 'tour-dup' })}${btn('', { icon: 'more', title: 'More', act: 'tour-more' })}${t.status === 'Draft' ? btn('Publish', { icon: 'rocket', kind: 'primary', act: 'publish-tour' }) : btn('Save changes', { kind: 'primary', act: 'toast', data: { msg: 'Saved · live on 2 websites within a minute' } })}</div></div>
      <div style="overflow-x:auto;margin:0 -4px;padding:0 4px">${MK.tabs('tt', tabs, tab)}</div>
      ${({ content, availability, pricing, addons, questions, rules, policies, channels, resale })[tab](t)}`;
    },
    mount(el, id) {
      const t = D.tour(id) || D.tours[0];
      if ((MK.ui.tt || 'availability') !== 'availability' || t.status !== 'Active') return;
      let n = 0;
      MK.onTick = () => {
        const slots = [...document.querySelectorAll('.slot[data-live="1"]')]; if (!slots.length) return;
        const s = slots[n++ % slots.length];
        const b = s.querySelector('[data-b]'); const cap = +s.dataset.cap; let v = +b.dataset.b;
        if (v >= cap) return; v = Math.min(cap, v + 1 + (n % 2)); b.dataset.b = v; b.textContent = `${v}/${cap}`;
        s.querySelector('.meter i').style.width = `${(v / cap) * 100}%`;
        s.classList.remove('flash'); void s.offsetWidth; s.classList.add('flash');
        const lu = document.getElementById('lu'); if (lu) lu.textContent = `Last booking just now · ${['kaioceanhawaii.com', 'Aloha Concierge', 'phone · Tina Alvarez', 'Halekai Hotel embed'][n % 4]}`;
      };
    }
  };

  /* ---------------- Content ---------------- */
  function content(t) {
    const x = D.tx(t);
    const missingAlt = x.images.filter((i) => !i.alt).length;
    return `<div class="grid g-main-wide"><div class="stack">
      ${card('Basics', `<div class="fgrid">${MK.field('Tour name', MK.input('t-name', t.name), '', 'full')}
        ${MK.field('Subtitle', MK.input('t-sub', x.subtitle, { tb: tb(t, 'subtitle'), ph: 'One line under the tour name' }), 'Shows under the title on the tour page and on tour cards', 'full')}
        ${MK.field('Category', MK.select('t-cat', D.cats.map((c) => c.name), D.catOf(t.cat).name))}${MK.field('Duration', MK.input('t-dur', t.dur))}
        ${MK.field('Short description', MK.ta('t-short', t.id === 'turtle' ? 'Snorkel with green sea turtles at a reef just off Waikiki. Gear, instruction and snacks included.' : 'Two hours on the water at golden hour, with live music, mai tais and Diamond Head at sunset.', { h: 70 }), 'Shows on category pages and in search results · 120 of 160 characters', 'full')}</div>`)}
      <section class="card"><div class="card-h"><h2>Description</h2>${btn('Write with AI', { size: 'sm', icon: 'sparkle', cls: 'ai-btn', act: 'ai' })}</div><div class="card-b">${MK.rte('<p>Board our 49-passenger catamaran at Kewalo Basin and sail east along Waikiki as the sun drops behind the Waiʻanae range. Our crew pours island cocktails, local beer and juice while a live ukulele player sets the mood.</p><p>Look for honu (green sea turtles), spinner dolphins and, from December to April, humpback whales. The trip returns to the harbor about 30 minutes after sunset.</p>', { label: 'Description' })}</div></section>
      <div class="grid g2">${card('Highlights', `<div class="ed-list">${['Golden-hour views of Diamond Head', 'Two drinks included, more for purchase', 'Live Hawaiian music', 'Shaded seating and restrooms on board'].map((h) => `<div class="ed-row">${icon('grip', 'sm')}<input class="in" value="${esc(h)}"></div>`).join('')}${btn('Add highlight', { size: 'sm', kind: 'ghost', icon: 'plus', act: 'toast', data: { msg: 'New highlight row added' } })}</div>`)}
        ${card('Included and not', `<div class="stack sm"><div class="lbl">Included</div><div class="chips-x">${['Drinks (2)', 'Pupus', 'Live music', 'Harbor parking validation'].map((v) => `<span class="chip">${icon('check', 'sm')}${v}<button type="button" aria-label="Remove">${icon('x', 'sm')}</button></span>`).join('')}</div><div class="lbl" style="margin-top:6px">Not included</div><div class="chips-x">${['Hotel pickup (add-on)', 'Gratuity'].map((v) => `<span class="chip">${icon('x', 'sm')}${v}<button type="button" aria-label="Remove">${icon('x', 'sm')}</button></span>`).join('')}</div></div>`)}</div>
      <section class="card"><div class="card-h"><h2>Know before you book</h2><span class="muted" style="font-size:13px">Bulleted list on the tour page, above the booking button</span></div><div class="card-b"><div class="ed-list">
        ${x.kbb.map((v, i) => `<div class="ed-row">${icon('grip', 'sm')}<input class="in" value="${esc(v)}" data-tb="${tb(t, `kbb.${i}`)}" aria-label="Item ${i + 1}">${xbtn('tx-del', { path: 'kbb', i })}</div>`).join('')}
        <div class="row tight">${btn('Add item', { size: 'sm', kind: 'ghost', icon: 'plus', act: 'tx-add', data: { path: 'kbb' } })}<span class="notice">Suggestions:</span>${['Not wheelchair accessible', 'Minimum age 8', 'Hotel pickup included'].filter((s) => !x.kbb.includes(s)).map((s) => `<button type="button" class="chip" data-act="tx-add" data-path="kbb" data-v="${esc(s)}">${icon('plus', 'sm')}${s}</button>`).join('')}</div></div></div></section>
      <section class="card"><div class="card-h"><h2>Frequently asked questions</h2><span class="muted" style="font-size:13px">${x.faq.length} questions · added as FAQ markup for search</span></div><div class="card-b"><div class="ed-list">
        ${x.faq.map((f, i) => `<div class="faq-item"><div class="ed-row">${icon('grip', 'sm')}<input class="in" value="${esc(f.q)}" data-tb="${tb(t, `faq.${i}.q`)}" placeholder="Question" style="font-weight:600">${xbtn('tx-del', { path: 'faq', i })}</div><textarea class="ta" data-tb="${tb(t, `faq.${i}.a`)}" placeholder="Answer">${esc(f.a)}</textarea></div>`).join('')}
        <div class="row tight">${btn('Add question', { size: 'sm', kind: 'ghost', icon: 'plus', act: 'tx-add', data: { path: 'faq' } })}${btn('Suggest with AI', { size: 'sm', kind: 'ghost', icon: 'sparkle', cls: 'ai-btn', act: 'toast', data: { msg: 'AI suggestions come from real guest questions in your inbox (planned)' } })}</div></div></div></section>
      ${card('Meeting point', `<div class="fgrid">${MK.field('Address', MK.input('t-loc', t.loc), '', 'full')}${MK.field('Check-in time', MK.select('t-ci', ['15 min before', '30 min before', '45 min before'], '30 min before'))}${MK.field('Map pin', MK.input('t-ll', '21.2931, −157.8577'))}
        ${MK.field('Directions for guests', MK.ta('', 'Park in the Kewalo Basin lot (validated). Walk to Pier 2 and look for the coral flag at the blue check-in tent.', { h: 70 }), '', 'full')}
        ${MK.field('Special notes', MK.ta('t-special', x.special, { tb: tb(t, 'special'), h: 70, ph: 'Late arrivals, what to look for, accessibility…' }), 'Highlighted on the tour page, in the confirmation email and on tickets', 'full')}</div>
        <div style="margin-top:16px;border-top:1px solid var(--line);padding-top:14px">${MK.toggleRow('t-pk', 'Offer pickup locations', 'Guests choose a stop at checkout instead of meeting you', x.offerPickup).replace('class="sw"', `class="sw" data-act="tx-toggle" data-path="offerPickup"`)}
        ${x.offerPickup ? `<div class="lbl" style="margin:10px 0 8px">Pickup locations · ${x.pickups.length}</div><div class="card">${x.pickups.map((p, i) => `<div class="item-row">${icon('grip', 'sm')}<span class="ico-tile">${icon('bus')}</span><span class="grow"><b>${esc(p.name)}</b><span class="sub">${esc(p.addr)} · ${esc(p.time)} before departure${p.fee ? ` · +${money(+p.fee)}` : ''}</span></span>${btn('Edit', { size: 'sm', act: 'pickup-edit', data: { i } })}${xbtn('tx-del', { path: 'pickups', i })}</div>`).join('') || '<p class="muted" style="padding:14px 16px">No stops yet.</p>'}</div>
          <div class="row tight" style="margin-top:10px">${btn('Add pickup location', { size: 'sm', icon: 'plus', act: 'pickup-edit', data: { i: -1 } })}${btn('Import from another tour', { size: 'sm', kind: 'ghost', act: 'toast', data: { msg: 'Copy pickup stops from Circle Island Day Trip, Diamond Head Sunrise Hike…' } })}</div>` : ''}</div>`)}
    </div><div class="stack">
      <section class="card"><div class="card-h"><h2>Photos</h2>${missingAlt ? pill(`${missingAlt} missing alt text`, 'warn') : pill('All have alt text', 'ok')}</div><div class="card-b">
        <div class="gallery">${x.images.map((im, i) => `<button type="button" class="tile" data-act="img-edit" data-i="${i}" aria-label="Edit photo ${i + 1}">${MK.scene(im.scene)}${im.cover ? '<span class="pill t-ok badge">Cover</span>' : ''}${im.alt ? '' : '<span class="pill t-warn alt">No alt</span>'}</button>`).join('')}<button class="add" type="button" data-act="img-upload">${icon('upload')}Upload</button></div>
        <p class="muted" style="font-size:12.5px;margin-top:10px">Click a photo to set its title, alt text and cover. Images are resized to WebP and served from Makana’s CDN. Drag to reorder.</p></div></section>
      <section class="card"><div class="card-h"><h2>Custom fields</h2>${btn('Add field', { size: 'sm', icon: 'plus', act: 'cf-add' })}</div><div class="card-b stack sm">
        ${D.cfields.map((f) => MK.field(`${esc(f.label)} ${f.show ? '' : '<span class="tag" style="margin-left:4px">Internal</span>'}`, f.type === 'Dropdown' ? MK.select('', f.opts, x.custom[f.key]).replace('<select', `<select data-tb="${tb(t, `custom.${f.key}`)}"`) : f.type === 'Yes / no' ? MK.select('', ['Yes', 'No'], x.custom[f.key]).replace('<select', `<select data-tb="${tb(t, `custom.${f.key}`)}"`) : MK.input('', x.custom[f.key] || '', { tb: tb(t, `custom.${f.key}`), type: f.type === 'Number' ? 'number' : '' }))).join('')}
        <p class="notice">Fields are shared by all tours. Use them in website templates as <code>{{tour.custom.difficulty}}</code>, or for filtering and reports.</p></div></section>
      ${card('Languages', `<div class="row tight"><span class="chip">${icon('check', 'sm')}English</span><span class="chip">${icon('check', 'sm')}日本語</span><button type="button" class="chip" style="color:var(--muted)" data-act="toast" data-msg="Pick a language, then translate with AI or by hand">${icon('plus', 'sm')}Add language</button></div><p class="muted" style="font-size:12.5px;margin-top:10px">Each language gets its own page, like /ja/tours/${esc(t.slug)}.</p>`)}
      ${card('What to bring', MK.ta('', 'Light jacket for the ride back, sunglasses, camera. Closed-toe shoes not required.', { h: 80 }))}
    </div></div>`;
  }
  const blank = { kbb: () => '', faq: () => ({ q: '', a: '' }) };
  MK.A['tx-add'] = (el) => { const x = D.tx(cur()); x[el.dataset.path].push(el.dataset.v || blank[el.dataset.path]()); MK.render(); if (!el.dataset.v) { const ins = document.querySelectorAll(`[data-tb^="${cur().id}:${el.dataset.path}."]`); const last = [...ins].filter((n) => n.tagName === 'INPUT').pop(); last && last.focus(); } };
  MK.A['tx-del'] = (el) => { D.tx(cur())[el.dataset.path].splice(+el.dataset.i, 1); MK.render(); };
  MK.A['tx-toggle'] = (el) => { D.tx(cur())[el.dataset.path] = el.checked; MK.render(); };
  MK.A['pickup-edit'] = (el) => {
    const x = D.tx(cur()); const i = +el.dataset.i; const p = x.pickups[i] || { name: '', addr: '', time: '−30 min', fee: '' };
    MK.modal(i < 0 ? 'Add pickup location' : `Edit ${esc(p.name)}`, `<div class="fgrid">${MK.field('Name', MK.input('pk-n', p.name, { ph: 'e.g. Hilton Hawaiian Village' }), '', 'full')}${MK.field('Where exactly', MK.input('pk-a', p.addr, { ph: 'Street address, entrance or landmark' }), 'Shown to the guest on their ticket', 'full')}
      ${MK.field('Pickup time', MK.select('pk-t', ['−60 min', '−50 min', '−45 min', '−40 min', '−35 min', '−30 min', '−20 min'], p.time), 'Before departure')}${MK.field('Extra fee', `<div class="affix"><span>$</span>${MK.input('pk-f', p.fee, { ph: '0' })}</div>`, 'Per guest, on top of the ticket')}${MK.field('Map pin', MK.input('pk-ll', '21.2840, −157.8370'), '', 'full')}</div>
      <div class="thumb" style="width:100%;aspect-ratio:3/1;display:grid;place-items:center;background:repeating-linear-gradient(45deg,var(--panel-2),var(--panel-2) 10px,var(--panel) 10px,var(--panel) 20px)"><span class="chip">${icon('pin', 'sm')}Map preview</span></div>
      ${MK.toggleRow('pk-all', 'Also use for other tours with pickup', 'Diamond Head Sunrise Hike, Circle Island Day Trip', false)}`,
      `${btn('Cancel', { act: 'close' })}${btn(i < 0 ? 'Add location' : 'Save', { kind: 'primary', act: 'pickup-save', data: { i } })}`);
  };
  MK.A['pickup-save'] = (el) => { const x = D.tx(cur()); const v = { name: val('pk-n') || 'New stop', addr: val('pk-a') || '—', time: val('pk-t'), fee: val('pk-f') }; const i = +el.dataset.i; if (i < 0) x.pickups.push(v); else x.pickups[i] = v; MK.closeLayer(); MK.render(); MK.toast(i < 0 ? 'Pickup location added' : 'Pickup location saved'); };
  MK.A['img-edit'] = (el) => {
    const t = cur(); const x = D.tx(t); const i = +el.dataset.i; const im = x.images[i];
    MK.modal(`Photo ${i + 1} of ${x.images.length}`, `<div class="split2"><div class="thumb" style="width:100%;aspect-ratio:4/3">${MK.scene(im.scene)}</div>
      <div class="stack sm">${MK.field('Title', MK.input('im-t', im.title), 'Shown as the caption in the gallery')}
        ${MK.field('Alt text', MK.ta('im-a', im.alt, { h: 80, ph: 'Describe what’s in the photo for screen readers and search' }), `<span id="im-ac">${im.alt.length}</span> of 125 characters · ${im.alt ? 'Good' : 'Required for accessibility'}`)}
        ${btn('Write alt text with AI', { size: 'sm', icon: 'sparkle', cls: 'ai-btn', act: 'im-ai' })}</div></div>
      <dl class="dl"><dt>File</dt><dd>${esc(t.slug)}-${i + 1}.webp · 2400 × 1600 · 312 KB</dd><dt>Focal point</dt><dd>Center · used when cropping for cards and social</dd></dl>`,
      `${btn('Delete', { kind: 'ghost danger', icon: 'trash', act: 'im-del', data: { i } })}<span class="spacer"></span>${im.cover ? '' : btn('Make cover', { act: 'im-cover', data: { i } })}${btn('Save', { kind: 'primary', act: 'im-save', data: { i } })}`, { wide: true });
    const a = document.getElementById('im-a'); a.addEventListener('input', () => (document.getElementById('im-ac').textContent = a.value.length));
  };
  MK.A['im-ai'] = () => { const a = document.getElementById('im-a'); a.value = 'Guests snorkeling beside a green sea turtle over a shallow reef'; a.dispatchEvent(new Event('input')); };
  MK.A['im-save'] = (el) => { const im = D.tx(cur()).images[+el.dataset.i]; im.title = val('im-t'); im.alt = val('im-a'); MK.closeLayer(); MK.render(); MK.toast('Photo details saved'); };
  MK.A['im-cover'] = (el) => { const x = D.tx(cur()); x.images.forEach((im, i) => (im.cover = i === +el.dataset.i)); MK.closeLayer(); MK.render(); MK.toast('Cover photo changed'); };
  MK.A['im-del'] = (el) => MK.confirm('Delete this photo?', '<p>It’s removed from the tour page and gallery on every website.</p>', 'Delete photo', () => { const x = D.tx(cur()); const [im] = x.images.splice(+el.dataset.i, 1); if (im.cover && x.images[0]) x.images[0].cover = true; MK.render(); MK.toast('Photo deleted'); }, { danger: true });
  MK.A['img-upload'] = () => MK.modal('Upload photos', `<div class="drop" id="up-drop">${icon('upload', 'lg')}<b>Drop photos here</b><span>or ${btn('choose files', { size: 'sm', act: 'up-pick' })}</span><span>JPG, PNG, HEIC or WebP · up to 25 MB each</span></div><div id="up-list" class="stack sm"></div>`, `${btn('Cancel', { act: 'close' })}${btn('Add to tour', { kind: 'primary', act: 'up-go', disabled: true })}`);
  MK.A['up-pick'] = () => {
    document.getElementById('up-drop').hidden = true;
    const files = [['reef', 'IMG_4821.HEIC'], ['island', 'IMG_4822.HEIC']];
    document.getElementById('up-list').innerHTML = files.map(([s, f], i) => `<div class="row" style="flex-wrap:nowrap;align-items:flex-start"><span class="thumb s64">${MK.scene(s)}</span><div class="grow stack sm"><div class="row between"><b style="font-weight:600">${f}</b><span class="notice" id="up-s${i}">Uploading…</span></div><div class="prog"><i id="up-p${i}"></i></div>${MK.input('', '', { ph: 'Alt text (describe the photo)' })}</div></div>`).join('');
    let v = 0; const iv = setInterval(() => { v += 20; files.forEach((_, i) => { const p = document.getElementById('up-p' + i); if (!p) return; p.style.width = Math.min(100, v - i * 15) + '%'; if (v - i * 15 >= 100) document.getElementById('up-s' + i).textContent = 'Converted to WebP · 284 KB'; }); if (v >= 120) { clearInterval(iv); const b = document.querySelector('[data-act="up-go"]'); if (b) b.disabled = false; } }, 180);
  };
  MK.A['up-go'] = () => { const x = D.tx(cur()); const alts = [...document.querySelectorAll('#up-list .in')].map((i) => i.value); x.images.push({ scene: 'reef', title: 'Snorkel stop', alt: alts[0] || '' }, { scene: 'island', title: 'Coastline', alt: alts[1] || '' }); MK.closeLayer(); MK.render(); MK.toast('2 photos added'); };
  MK.A['cf-add'] = () => MK.modal('Add custom field', `<div class="fgrid">${MK.field('Label', MK.input('cf-l', '', { ph: 'e.g. Fitness level' }), '', 'full')}${MK.field('Key', `<div class="affix"><span>tour.custom.</span>${MK.input('cf-k', '', { ph: 'fitness_level' })}</div>`, 'Used in website templates and the API', 'full')}
    ${MK.field('Type', MK.select('cf-t', ['Text', 'Paragraph', 'Number', 'Dropdown', 'Yes / no', 'Date', 'Link', 'File'], 'Dropdown'))}${MK.field('Default value', MK.input('cf-d', ''))}${MK.field('Options', MK.input('cf-o', 'Easy, Moderate, Challenging'), 'For dropdowns, separated by commas', 'full')}</div>
    ${MK.toggleRow('cf-s', 'Show on the website', 'Off keeps it internal, like an accounting code', true)}${MK.toggleRow('cf-f', 'Let guests filter tours by it', 'Adds a filter on category pages', false)}`,
    `${btn('Cancel', { act: 'close' })}${btn('Add field', { kind: 'primary', act: 'cf-go' })}`);
  document.addEventListener('input', (e) => { if (e.target.id === 'cf-l') { const k = document.getElementById('cf-k'); if (k) k.value = e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); } });
  MK.A['cf-go'] = () => { const label = val('cf-l') || 'New field'; const key = val('cf-k') || 'field_' + D.cfields.length; const type = val('cf-t'); D.cfields.push({ key, label, type, opts: val('cf-o').split(',').map((s) => s.trim()).filter(Boolean), show: on('cf-s') }); D.tours.forEach((t) => (D.tx(t).custom[key] = val('cf-d'))); MK.closeLayer(); MK.render(); MK.toast(`“${esc(label)}” added to all tours`); };

  /* ---------------- Availability ---------------- */
  function availability(t) {
    const resale = t.source === 'resale'; const x = D.tx(t);
    const mo = +(MK.ui.calM || 0);
    const base = new Date(MK.today.getFullYear(), MK.today.getMonth() + mo, 1);
    const start = MK.addDays(base, -base.getDay());
    const sel = MK.ui.calSel || MK.dayKey(MK.today);
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = MK.addDays(start, i); const k = MK.dayKey(d);
      if (i >= 35 && d.getMonth() !== base.getMonth()) break;
      const deps = t.status === 'Active' ? D.departures(d).filter((y) => y.t.id === t.id) : [];
      const cap = deps.reduce((s, y) => s + y.cap, 0), bk = deps.reduce((s, y) => s + y.booked, 0);
      const out = d.getMonth() !== base.getMonth(), past = d < MK.today && !MK.sameDay(d, MK.today), closed = !deps.length;
      const holiday = /-12-(2[0-9]|3[01])$|-01-0[1-3]$/.test(k);
      cells += `<button type="button" class="day ${out ? 'out' : ''} ${past ? 'past' : ''} ${closed ? 'closed' : ''} ${cap && bk >= cap ? 'sold' : ''} ${k === sel ? 'sel' : ''} ${k === MK.dayKey(MK.today) ? 'today' : ''}" data-act="cal-day" data-k="${k}" aria-label="${MK.fmtDay(d)}">
        <span class="dn"><span>${d.getDate()}</span>${holiday && !closed ? '<em>+15%</em>' : ''}</span>
        ${closed ? `<span class="ss">${t.status === 'Active' ? 'Closed' : ''}</span>` : `<span class="ss">${deps.length} session${deps.length > 1 ? 's' : ''}</span>${MK.meter(cap ? bk / cap : 0)}<span class="ct">${t.unit ? (bk ? 'Booked' : 'Open') : bk >= cap ? 'Sold out' : `${cap - bk} left`}</span>`}</button>`;
    }
    const sd = new Date(sel + 'T00:00'); const sdeps = t.status === 'Active' ? D.departures(sd).filter((y) => y.t.id === t.id) : [];
    const isToday = sel === MK.dayKey(MK.today);
    return `${resale ? '' : `<div class="row" style="margin-bottom:14px">${btn('Add availability', { icon: 'calplus', kind: 'primary', act: 'avail-bulk' })}${btn('Add one-off session', { icon: 'plus', act: 'sess-add', data: { k: sel } })}${btn('Bulk edit sessions', { icon: 'sliders', act: 'bulk-edit' })}${btn('Close dates', { icon: 'ban', act: 'closure-add' })}</div>`}
      <div class="grid g-main-wide">
      <section class="card"><div class="card-h"><div class="row tight">${btn('', { size: 'sm', icon: 'chevl', act: 'cal-m', data: { d: -1 }, title: 'Previous month' })}${btn('', { size: 'sm', icon: 'chevr', act: 'cal-m', data: { d: 1 }, title: 'Next month' })}</div><h2>${base.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2>${t.status === 'Active' ? '<span class="live">Live</span>' : ''}</div>
        <div class="card-b">${resale ? MK.callout(`<b>Availability comes from ${esc(t.supplier)}.</b> It syncs in real time through the Makana network, so you can’t oversell their seats. You can close dates for your own channels.`, 'info', 'refresh') + '<div style="height:12px"></div>' : ''}
          <div class="cal">${DOW.map((d) => `<div class="dow">${d}</div>`).join('')}${cells}</div>
          <div class="legend muted" style="margin-top:12px"><span><i style="background:color-mix(in oklab,var(--accent) 16%,var(--panel-2))"></i>Open seats</span><span><i style="background:var(--accent)"></i>Booked</span><span><i style="background:var(--ink)"></i>Sold out</span><span><i style="background:repeating-linear-gradient(135deg,var(--panel),var(--panel) 2px,var(--line-2) 2px,var(--line-2) 4px)"></i>Closed</span><span><em style="font-style:normal;font-size:10.5px;font-weight:600;color:var(--accent-text);background:var(--accent-soft);border-radius:99px;padding:0 6px">+15%</em>Price rule</span></div>
        </div></section>
      <div class="stack">
        <section class="card"><div class="card-h"><h2>${MK.fmtDate(sd, { weekday: 'long', month: 'short', day: 'numeric' })}</h2>${resale ? '' : btn('Add session', { size: 'sm', icon: 'plus', act: 'sess-add', data: { k: sel } })}</div>
          <div class="card-b flush">${sdeps.length ? sdeps.map((d) => `<div class="slot" data-cap="${d.cap}" data-live="${isToday && !resale ? 1 : 0}"><span class="tt">${MK.time12(d.tm)}</span><div><div style="display:grid;grid-template-columns:1fr max-content;gap:10px;align-items:center">${MK.meter(d.booked / d.cap)}<b class="num" data-b="${d.booked}">${d.booked}/${d.cap}</b></div><div class="meta">${esc(d.t.resource)} · ${esc(d.guide)}${d.held ? ` · ${d.held} seats held in carts` : ''}</div></div>
              <span class="row tight">${resale ? '' : `<span class="stepper" title="Capacity"><button type="button" aria-label="Lower capacity" data-act="toast" data-msg="Capacity lowered to ${d.cap - 1} for this session">${icon('minus', 'sm')}</button><b>${d.cap}</b><button type="button" aria-label="Raise capacity" data-act="toast" data-msg="Capacity can’t exceed the boat’s ${d.cap} seats">${icon('plus', 'sm')}</button></span>`}${btn('', { size: 'sm', icon: 'more', title: 'Session options', act: 'slot-menu', data: { k: sel, tm: d.tm, key: d.key } })}</span></div>`).join('') : `<p class="muted" style="padding:16px">${t.status === 'Active' ? 'No sessions. This date is closed.' : 'Publish the tour to open sessions.'}</p>`}</div>
          ${isToday && sdeps.length ? `<div class="card-f"><span class="muted" id="lu" style="font-size:12.5px">Updates as bookings arrive from every channel</span></div>` : ''}</section>
        ${resale ? '' : `<section class="card"><div class="card-h"><h2>Schedules</h2>${btn('Add', { size: 'sm', icon: 'plus', act: 'avail-bulk' })}</div><div class="card-b flush">
          ${x.schedules.map((s) => `<div class="item-row"><span class="ico-tile">${icon('repeat')}</span><span class="grow"><b>${esc(s.name)}</b><span class="sub">${s.dows.length === 7 ? 'Every day' : s.dows.map((d) => DOW[d]).join(', ')} · ${s.times.map(MK.time12).join(', ')}</span><span class="sub">${fmtRange(s.from, s.to)} · ${s.cap === 1 ? 'one booking per slot' : `${s.cap} seats`} · ${esc(s.resource)}</span></span>${btn('Edit', { size: 'sm', act: 'avail-bulk', data: { id: s.id } })}</div>`).join('')}
          ${t.resource === 'Catamaran Nalu' ? `<div style="padding:0 16px 14px">${MK.callout('<b>Shared boat.</b> Catamaran Nalu also runs Whale Watch Cruise, so a booking on either tour blocks the boat for both at overlapping times.', 'warn', 'boat')}</div>` : ''}</div></section>
        <section class="card"><div class="card-h"><h2>Closed dates</h2>${btn('Add', { size: 'sm', icon: 'plus', act: 'closure-add' })}</div><div class="card-b flush">${x.closures.map(([n, d], i) => `<div class="item-row"><span class="ico-tile">${icon('ban')}</span><span class="grow"><b>${esc(n)}</b><span class="sub">${esc(d)} · every year</span></span>${xbtn('closure-del', { i })}</div>`).join('')}</div></section>
        ${card('Booking cutoffs', `<dl class="dl"><dt>Book until</dt><dd>2 hours before departure</dd><dt>Book up to</dt><dd>180 days ahead</dd><dt>Resource</dt><dd>${esc(t.resource)} · ${t.cap} seats</dd></dl>`, { actions: btn('Change', { size: 'sm', kind: 'ghost', act: 'go-tab', data: { h: `#tour-${t.id}`, tab: 'rules' } }) })}`}
      </div></div>`;
  }
  const fmtD = (s) => (s ? new Date(s + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
  const fmtRange = (a, b) => (b ? `${fmtD(a)} – ${fmtD(b)}` : `From ${fmtD(a)}, no end date`);
  MK.A['cal-day'] = (el) => { MK.ui.calSel = el.dataset.k; MK.render(); };
  MK.A['cal-m'] = (el) => { MK.ui.calM = (+(MK.ui.calM || 0)) + +el.dataset.d; MK.render(); };

  /* Add availability: one dialog creates sessions across days, months or years */
  MK.A['avail-bulk'] = (el) => {
    const t = cur(); const x = D.tx(t);
    const s = x.schedules.find((y) => y.id === (el && el.dataset && el.dataset.id));
    const today = MK.dayKey(MK.today);
    const st = s ? { ...s, times: [...s.times], dows: [...s.dows] } : { name: '', from: today, to: MK.dayKey(MK.addDays(MK.today, 364)), dows: [1, 2, 3, 4, 5, 6, 0], times: [...t.times], cap: t.cap, resource: t.resource };
    MK._av = st;
    const presets = [['3m', 'Next 3 months'], ['eoy', 'Rest of this year'], ['12m', 'Next 12 months'], ['2y', 'Next 2 years'], ['open', 'No end date']];
    MK.modal(s ? `Edit schedule · ${esc(s.name)}` : `Add availability · ${esc(t.name)}`, `
      <div class="split2"><div class="stack">
        ${MK.field('Schedule name', MK.input('av-name', st.name, { ph: 'e.g. Winter weekdays' }), 'Only your team sees this')}
        <div class="field"><label>Dates</label><div class="row tight" id="av-pre">${presets.map(([k, l]) => `<button type="button" class="chip" data-p="${k}">${l}</button>`).join('')}</div>
          <div class="fgrid" style="margin-top:8px">${MK.input('av-from', st.from, { type: 'date' })}${MK.input('av-to', st.to, { type: 'date' })}</div><span class="hint" id="av-span"></span></div>
        <div class="field"><label>Days of the week</label><div class="dow-pick" id="av-dow">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" data-d="${d}" class="${st.dows.includes(d) ? 'on' : ''}" aria-pressed="${st.dows.includes(d)}">${DOW[d].slice(0, 2)}</button>`).join('')}</div>
          <div class="row tight" style="margin-top:6px"><button type="button" class="chip" data-dows="1,2,3,4,5,6,0">Every day</button><button type="button" class="chip" data-dows="1,2,3,4,5">Weekdays</button><button type="button" class="chip" data-dows="6,0">Weekends</button></div></div>
        <div class="field"><label>Start times</label><div class="chips-x" id="av-times"></div>
          <div class="row tight" style="margin-top:8px;flex-wrap:nowrap">${MK.input('av-tm', '14:00', { type: 'time', style: 'width:140px' })}${btn('Add time', { size: 'sm', icon: 'plus', act: 'av-time-add' })}</div>
          <details style="margin-top:8px"><summary class="notice" style="cursor:pointer">Repeat every few minutes or hours…</summary><div class="row tight" style="margin-top:8px;flex-wrap:nowrap">From ${MK.input('av-r1', '08:00', { type: 'time', style: 'width:120px' })} to ${MK.input('av-r2', '16:00', { type: 'time', style: 'width:120px' })} every ${MK.select('av-r3', ['30 min', '1 hour', '90 min', '2 hours'], '1 hour').replace('class="sel"', 'class="sel" style="width:auto"')}${btn('Fill', { size: 'sm', act: 'av-time-fill' })}</div></details></div>
        <div class="fgrid">${MK.field('Seats per session', MK.input('av-cap', st.cap, { type: 'number' }), t.unit ? 'Private: one booking per session' : '')}${MK.field('Boat or vehicle', MK.select('av-res', [...new Set([t.resource, ...boats])], st.resource))}${MK.field('Guide', MK.select('av-g', ['Assign later', ...guides], 'Assign later'))}${MK.field('Price', MK.select('av-pr', ['Tour prices', 'Custom prices for these sessions'], 'Tour prices'))}</div>
        <div class="field"><label>Skip</label><div class="stack sm">${MK.check('US federal and Hawaii state holidays', false, { attrs: ' id="av-hol"' })}${MK.check('Closed dates already set on this tour (Dec 25, Jan 1)', true, { attrs: ' id="av-cl"' })}</div>
          <div class="chips-x" id="av-skip" style="margin-top:6px"></div><div class="row tight" style="margin-top:6px;flex-wrap:nowrap">${MK.input('av-sk', '', { type: 'date', style: 'width:170px' })}${btn('Skip date', { size: 'sm', act: 'av-skip-add' })}</div></div>
      </div>
      <div class="stack" style="position:sticky;top:0">
        <div class="sumbox"><span class="notice">This creates</span><span class="big num" id="av-n">—</span><span class="notice" id="av-seats"></span></div>
        <div><div class="lbl" style="margin-bottom:8px">Sessions per month</div><div class="mgrid" id="av-months"></div></div>
        <div id="av-warn"></div>
        <p class="notice">Existing bookings are never moved. Sessions that already exist at the same time are kept, not duplicated. You can close or change single sessions later from the calendar.</p>
      </div></div>`,
      `${s ? btn('Delete schedule', { kind: 'ghost danger', act: 'av-del', data: { id: s.id } }) : ''}<span class="spacer"></span>${btn('Cancel', { act: 'close' })}${btn(s ? 'Save schedule' : 'Create sessions', { kind: 'primary', act: 'av-go', data: { id: s ? s.id : '' } })}`, { wide: true });
    MK._avSkip = [];
    const m = document.querySelector('.layer .modal');
    m.addEventListener('click', (e) => {
      const d = e.target.closest('#av-dow button'); if (d) { const n = +d.dataset.d; st.dows = st.dows.includes(n) ? st.dows.filter((y) => y !== n) : [...st.dows, n]; d.classList.toggle('on'); d.setAttribute('aria-pressed', d.classList.contains('on')); avDraw(); return; }
      const q = e.target.closest('[data-dows]'); if (q) { st.dows = q.dataset.dows.split(',').map(Number); document.querySelectorAll('#av-dow button').forEach((b) => { b.classList.toggle('on', st.dows.includes(+b.dataset.d)); }); avDraw(); return; }
      const p = e.target.closest('#av-pre [data-p]'); if (p) {
        const f = MK.today; const k = p.dataset.p; const to = document.getElementById('av-to'); document.getElementById('av-from').value = MK.dayKey(f);
        to.value = k === 'open' ? '' : MK.dayKey(k === '3m' ? MK.addDays(f, 91) : k === 'eoy' ? new Date(f.getFullYear(), 11, 31) : k === '12m' ? MK.addDays(f, 364) : MK.addDays(f, 729));
        document.querySelectorAll('#av-pre .chip').forEach((c) => (c.style.cssText = c === p ? 'background:var(--primary);color:var(--primary-ink);border-color:var(--primary)' : '')); avDraw(); return;
      }
      const tx = e.target.closest('#av-times [data-tm]'); if (tx) { st.times = st.times.filter((y) => y !== tx.dataset.tm); avDraw(); return; }
      const sk = e.target.closest('#av-skip [data-k]'); if (sk) { MK._avSkip = MK._avSkip.filter((y) => y !== sk.dataset.k); avDraw(); }
    });
    m.addEventListener('input', avDraw); m.addEventListener('change', avDraw);
    avDraw();
  };
  const HOL = ['01-01', '01-19', '02-16', '03-26', '05-25', '06-11', '06-19', '07-04', '08-21', '09-07', '11-11', '11-26', '12-25'];
  function avCount() {
    const st = MK._av; const from = val('av-from') || MK.dayKey(MK.today); const toV = val('av-to');
    const a = new Date(from + 'T00:00'); const b = toV ? new Date(toV + 'T00:00') : MK.addDays(a, 364);
    const hol = on('av-hol'), cl = on('av-cl'); const months = []; let n = 0, days = 0;
    for (let d = new Date(a); d <= b && days < 1100; d = MK.addDays(d, 1)) {
      days++; const k = MK.dayKey(d); const md = k.slice(5);
      const mk = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
      let mo = months[months.length - 1]; if (!mo || mo.k !== mk) months.push((mo = { k: mk, n: 0 }));
      if (!st.dows.includes(d.getDay())) continue;
      if (cl && (md === '12-25' || md === '01-01')) continue;
      if (hol && HOL.includes(md)) continue;
      if (MK._avSkip.includes(k)) continue;
      mo.n += st.times.length; n += st.times.length;
    }
    return { n, days, months, open: !toV };
  }
  function avDraw() {
    const st = MK._av; if (!document.getElementById('av-n')) return;
    st.cap = +val('av-cap') || 0;
    document.getElementById('av-times').innerHTML = st.times.sort().map((tm) => `<span class="chip">${MK.time12(tm)}<button type="button" data-tm="${tm}" aria-label="Remove ${MK.time12(tm)}">${icon('x', 'sm')}</button></span>`).join('') || '<span class="notice">Add at least one start time</span>';
    document.getElementById('av-skip').innerHTML = MK._avSkip.map((k) => `<span class="chip">${fmtD(k)}<button type="button" data-k="${k}" aria-label="Don’t skip">${icon('x', 'sm')}</button></span>`).join('');
    const c = avCount();
    document.getElementById('av-n').textContent = `${MK.n(c.n)} session${c.n === 1 ? '' : 's'}`;
    document.getElementById('av-seats').textContent = c.open ? `Over the first 12 months, then it keeps going · ${MK.n(c.n * st.cap)} seats a year` : `Across ${MK.n(c.days)} days · ${MK.n(c.n * st.cap)} seats in total`;
    document.getElementById('av-span').textContent = c.open ? 'No end date: sessions roll forward automatically, 180 days ahead at a time' : `${MK.n(c.days)} days`;
    document.getElementById('av-months').innerHTML = c.months.slice(0, 24).map((m) => `<div class="${m.n ? '' : 'zero'}"><b>${m.n}</b>${m.k}</div>`).join('') + (c.months.length > 24 ? `<div><b>+${c.months.length - 24}</b>more months</div>` : '');
    const res = val('av-res'); const shared = res === 'Catamaran Nalu';
    const clash = shared ? st.times.filter((tm) => ['16:30', '17:15', '13:30', '10:00'].includes(tm)).length : 0;
    document.getElementById('av-warn').innerHTML = !st.times.length || !st.dows.length ? MK.callout('Pick at least one day and one start time.', 'warn', 'alert') : shared ? MK.callout(clash ? `<b>Catamaran Nalu is shared.</b> ${clash} of these start times overlap Whale Watch Cruise departures in whale season (Dec 15 – Apr 15). Whichever tour sells first blocks the boat for the other.` : '<b>Catamaran Nalu is shared</b> with Whale Watch Cruise. No overlapping start times.', clash ? 'warn' : 'ok', 'boat') : '';
    const go = document.querySelector('[data-act="av-go"]'); if (go) { go.disabled = !c.n; if (!go.dataset.id) go.querySelector('span').textContent = `Create ${MK.n(c.n)} sessions`; }
  }
  MK.A['av-time-add'] = () => { const v = val('av-tm'); if (v && !MK._av.times.includes(v)) MK._av.times.push(v); avDraw(); };
  MK.A['av-time-fill'] = () => { const [a, b] = [val('av-r1'), val('av-r2')]; const step = { '30 min': 30, '1 hour': 60, '90 min': 90, '2 hours': 120 }[val('av-r3')]; const toM = (s) => +s.slice(0, 2) * 60 + +s.slice(3); const out = []; for (let m = toM(a); m <= toM(b); m += step) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); MK._av.times = out; avDraw(); };
  MK.A['av-skip-add'] = () => { const v = val('av-sk'); if (v && !MK._avSkip.includes(v)) MK._avSkip.push(v); avDraw(); };
  MK.A['av-go'] = (el) => {
    const t = cur(); const x = D.tx(t); const st = MK._av; const c = avCount();
    const sched = { id: el.dataset.id || 's' + Date.now(), name: val('av-name') || (st.dows.length === 7 ? 'Daily' : st.dows.length === 5 && !st.dows.includes(0) && !st.dows.includes(6) ? 'Weekdays' : 'Custom schedule'), from: val('av-from'), to: val('av-to'), dows: [...st.dows].sort(), times: [...st.times], cap: st.cap, resource: val('av-res') };
    const body = document.querySelector('.layer .modal-b'); const foot = document.querySelector('.layer .modal-f');
    body.innerHTML = `<div class="stack" style="padding:20px 0;text-align:center;justify-items:center;display:grid"><b style="font:700 18px var(--display)" id="av-st">Creating ${MK.n(c.n)} sessions…</b><div class="prog" style="width:100%;max-width:420px"><i id="av-pg"></i></div><span class="notice" id="av-sub">Checking boat conflicts and existing bookings</span></div>`; if (foot) foot.innerHTML = '';
    let v = 0; const steps = ['Checking boat conflicts and existing bookings', 'Writing sessions to the calendar', 'Opening seats on your websites, point of sale and to resellers'];
    const iv = setInterval(() => { v += 12; const p = document.getElementById('av-pg'); if (!p) return clearInterval(iv); p.style.width = Math.min(100, v) + '%'; document.getElementById('av-sub').textContent = steps[Math.min(2, Math.floor(v / 35))]; if (v >= 100) { clearInterval(iv); const i = x.schedules.findIndex((y) => y.id === sched.id); if (i >= 0) x.schedules[i] = sched; else x.schedules.push(sched); MK.closeLayer(); MK.render(); MK.toast(el.dataset.id ? `Schedule saved · ${MK.n(c.n)} sessions updated` : `${MK.n(c.n)} sessions created · on sale everywhere`, 'calplus'); } }, 140);
  };
  MK.A['av-del'] = (el) => { const t = cur(); MK.confirm('Delete this schedule?', '<p>Future sessions from this schedule that have <b>no bookings</b> are removed. Sessions with bookings stay, so no guest is affected.</p>', 'Delete schedule', () => { const x = D.tx(t); x.schedules = x.schedules.filter((y) => y.id !== el.dataset.id); MK.render(); MK.toast('Schedule deleted · 12 sessions with bookings kept'); }, { danger: true }); };

  MK.A['bulk-edit'] = () => {
    const t = cur();
    MK.modal(`Bulk edit sessions · ${esc(t.name)}`, `<p class="muted">Change many existing sessions at once, like lowering capacity for a boat in dry dock or assigning a guide for a season.</p>
      <div class="fgrid">${MK.field('From', MK.input('be-f', MK.dayKey(MK.today), { type: 'date' }))}${MK.field('To', MK.input('be-t', MK.dayKey(MK.addDays(MK.today, 30)), { type: 'date' }))}</div>
      <div class="field"><label>Days</label><div class="dow-pick">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" class="on" data-act="tog-on">${DOW[d].slice(0, 2)}</button>`).join('')}</div></div>
      <div class="field"><label>Start times</label><div class="row">${t.times.map((tm) => MK.check(MK.time12(tm), true)).join('')}</div></div>
      <div class="fgrid">${MK.field('Change', MK.select('be-w', ['Capacity', 'Guide', 'Boat or vehicle', 'Price', 'Start time', 'Close sessions', 'Reopen closed sessions'], 'Capacity'))}${MK.field('New value', MK.input('be-v', '40'))}</div>
      <div class="sumbox"><span class="notice">Affects</span><span class="big num">${t.times.length * 31} sessions</span><span class="notice">${MK.n(Math.round(t.times.length * 31 * t.cap * 0.55))} guests already booked · nobody is bumped: if a session has more guests than the new capacity, it’s skipped and listed for you.</span></div>
      ${MK.toggleRow('be-n', 'Notify booked guests about time changes', 'Only used when you change start time', true)}`,
      `${btn('Cancel', { act: 'close' })}${btn('Apply changes', { kind: 'primary', act: 'done', data: { msg: `${t.times.length * 31} sessions updated · 3 skipped (already over capacity)` } })}`, { wide: true });
  };
  MK.A['tog-on'] = (el) => el.classList.toggle('on');
  MK.A['sess-add'] = (el) => {
    const t = cur(); const k = (el && el.dataset.k) || MK.dayKey(MK.today);
    MK.modal('Add one-off session', `<p class="muted">An extra departure on a single date, outside the regular schedule.</p>
      <div class="fgrid">${MK.field('Date', MK.input('sa-d', k, { type: 'date' }))}${MK.field('Start time', MK.input('sa-t', '19:30', { type: 'time' }))}${MK.field('Seats', MK.input('sa-c', t.cap, { type: 'number' }))}${MK.field('Boat or vehicle', MK.select('sa-r', [...new Set([t.resource, ...boats])], t.resource))}${MK.field('Guide', MK.select('sa-g', ['Assign later', ...guides], 'Assign later'))}${MK.field('Price', MK.select('sa-p', ['Tour prices', '+10%', '+20%', 'Custom…'], 'Tour prices'))}</div>
      <div class="field"><label>Sell on</label><div class="row">${MK.check('Websites and embeds', true)}${MK.check('Point of sale', true)}${MK.check('Resellers', true)}</div></div>
      ${MK.field('Note for crew', MK.input('sa-n', '', { ph: 'e.g. Private group of 30 booked by phone' }))}`,
      `${btn('Cancel', { act: 'close' })}${btn('Add session', { kind: 'primary', act: 'sess-add-go' })}`);
  };
  MK.A['sess-add-go'] = () => { const t = cur(); const k = val('sa-d'); const tm = val('sa-t'); (D.extraSess[t.id + '|' + k] ||= []).push({ tm, cap: +val('sa-c') || t.cap }); MK.ui.calSel = k; MK.closeLayer(); MK.render(); MK.toast(`${MK.time12(tm)} session added on ${fmtD(k)} · on sale now`, 'calplus'); };
  MK.A['closure-add'] = () => MK.modal('Close dates', `<div class="fgrid">${MK.field('Name', MK.input('cl-n', '', { ph: 'e.g. Boat maintenance' }), '', 'full')}${MK.field('From', MK.input('cl-f', MK.dayKey(MK.addDays(MK.today, 14)), { type: 'date' }))}${MK.field('To', MK.input('cl-t', MK.dayKey(MK.addDays(MK.today, 16)), { type: 'date' }))}</div>
    ${MK.toggleRow('cl-y', 'Repeat every year', 'For holidays', false)}${MK.toggleRow('cl-a', 'Close all tours on this boat', 'Also closes Whale Watch Cruise on Catamaran Nalu', false)}
    ${MK.callout('<b>9 guests are booked</b> on these dates. After closing, you’ll pick: move them to another date, or cancel with a full refund.', 'warn', 'users')}`,
    `${btn('Cancel', { act: 'close' })}${btn('Close dates', { kind: 'primary', act: 'closure-go' })}`);
  MK.A['closure-go'] = () => { D.tx(cur()).closures.push([val('cl-n') || 'Closed', `${fmtD(val('cl-f'))} – ${fmtD(val('cl-t'))}`]); MK.closeLayer(); MK.render(); MK.toast('Dates closed · 9 guests to rebook'); };
  MK.A['closure-del'] = (el) => { D.tx(cur()).closures.splice(+el.dataset.i, 1); MK.render(); MK.toast('Dates reopened'); };

  /* session menu (the ⋯ on each session) */
  MK.A['slot-menu'] = (el) => {
    const d = el.dataset;
    const it = (ic, l, act, danger) => `<button type="button" class="pop-i ${danger ? 'danger' : ''}" data-act="${act}" data-k="${d.k}" data-tm="${d.tm}" data-key="${d.key}">${icon(ic, 'sm')}<span>${l}</span></button>`;
    MK.pop(el, `${it('users', 'Open manifest', 'slot-manifest')}${it('edit', 'Edit session', 'sess-edit')}${it('user', 'Change guide', 'sess-guide')}${it('dollar', 'Override price', 'sess-price')}${it('sms', 'Message booked guests', 'sess-msg')}<div class="pop-sep"></div>${it('ban', 'Close session…', 'sess-close', 1)}${it('cloud', 'Cancel for weather…', 'weather', 1)}`);
  };
  const depOf = (k, tm) => D.departures(new Date(k + 'T00:00')).find((y) => y.t.id === cur().id && y.tm === tm) || { booked: 0, cap: cur().cap, guide: guides[0], key: '' };
  MK.A['slot-manifest'] = (el) => { const off = Math.round((new Date(el.dataset.k + 'T00:00') - MK.today) / 864e5); MK.ui.bview = 'manifest'; MK.ui.bday = off; MK.ui.openDep = el.dataset.key; MK.go('#bookings', () => MK.render()); };
  MK.A['sess-edit'] = (el) => {
    const t = cur(); const dep = depOf(el.dataset.k, el.dataset.tm);
    MK.modal(`Session · ${fmtD(el.dataset.k)}, ${MK.time12(el.dataset.tm)}`, `<div class="fgrid">${MK.field('Start time', MK.input('se-t', el.dataset.tm, { type: 'time' }), dep.booked ? `${dep.booked} booked guests are told about a time change` : '')}${MK.field('Seats', MK.input('se-c', dep.cap, { type: 'number' }), `${dep.booked} booked`)}${MK.field('Boat or vehicle', MK.select('se-r', [...new Set([t.resource, ...boats])], t.resource))}${MK.field('Guide', MK.select('se-g', guides, dep.guide))}${MK.field('Stop selling', MK.select('se-s', ['Tour default (2 h before)', '1 h before', '30 min before', 'Now'], 'Tour default (2 h before)'))}${MK.field('Price', MK.select('se-p', ['Tour prices', 'Override for this session…'], 'Tour prices'))}</div>
      <div class="field"><label>Sell on</label><div class="row">${MK.check('Websites and embeds', true)}${MK.check('Point of sale', true)}${MK.check('Resellers', true)}</div></div>
      ${MK.field('Note for crew', MK.input('se-n', '', { ph: 'Shows on the manifest' }))}`,
      `${btn('Cancel', { act: 'close' })}${btn('Save session', { kind: 'primary', act: 'done', data: { msg: 'Session updated · changes live on every channel' } })}`);
  };
  MK.A['sess-guide'] = (el) => { const dep = depOf(el.dataset.k, el.dataset.tm); MK.modal('Change guide', `<p class="muted">${esc(cur().name)} · ${fmtD(el.dataset.k)}, ${MK.time12(el.dataset.tm)}</p><div class="stack sm">${guides.map((g, i) => `<label class="opt ${g === dep.guide ? 'on' : ''}"><input type="radio" name="gd"${g === dep.guide ? ' checked' : ''}><span><b>${g}</b><span>${['Free all day', 'On Turtle Canyon at 8:00 AM, back by 10:30', 'Day off · would be overtime', 'Free after 2:00 PM'][i]}</span></span></label>`).join('')}</div>${MK.toggleRow('gd-n', 'Text the guide', 'They get the manifest link', true)}`, `${btn('Cancel', { act: 'close' })}${btn('Assign', { kind: 'primary', act: 'done', data: { msg: 'Guide assigned and notified' } })}`); };
  MK.A['sess-price'] = (el) => { const t = cur(); MK.modal('Override price for this session', `<p class="muted">${fmtD(el.dataset.k)}, ${MK.time12(el.dataset.tm)} only. Rules like holiday pricing are ignored for this session.</p><div class="card">${D.tx(t).tickets.filter((k) => k.on).map((k) => `<div class="item-row"><span class="grow"><b>${esc(k.name)}</b><span class="sub">Normally ${money(k.price)}</span></span><div class="affix" style="width:120px"><span>$</span><input class="in" value="${k.price}" aria-label="${esc(k.name)} price"></div></div>`).join('') || `<div class="item-row"><span class="grow"><b>Private boat</b></span><div class="affix" style="width:120px"><span>$</span><input class="in" value="${t.price}"></div></div>`}</div><p class="notice">Guests who already booked keep the price they paid.</p>`, `${btn('Cancel', { act: 'close' })}${btn('Set prices', { kind: 'primary', act: 'done', data: { msg: 'Price override set for this session' } })}`); };
  MK.A['sess-msg'] = (el) => { const dep = depOf(el.dataset.k, el.dataset.tm); MK.modal('Message booked guests', `<p class="muted">${esc(cur().name)} · ${fmtD(el.dataset.k)}, ${MK.time12(el.dataset.tm)} · ${dep.booked} guests</p>${MK.field('Send as', MK.mseg('sm', [['sms', 'Text'], ['email', 'Email'], ['both', 'Both']], 'both'))}${MK.field('Message', MK.ta('sm-b', 'Aloha {{customer.first_name}}! Quick note about today’s trip: ', { h: 110 }), 'Variables fill in for each guest')}${MK.check('Also notify resellers who sold seats on this session', true)}`, `${btn('Cancel', { act: 'close' })}${btn(`Send to ${dep.booked} guests`, { kind: 'primary', icon: 'send', act: 'done', data: { msg: 'Message sent' } })}`); };
  MK.A['sess-close'] = (el) => {
    const dep = depOf(el.dataset.k, el.dataset.tm); const t = cur();
    MK.modal('Close this session?', `<p>${esc(t.name)} · ${fmtD(el.dataset.k)}, ${MK.time12(el.dataset.tm)}</p>${dep.booked ? `${MK.callout(`<b>${dep.booked} guests are booked.</b> Choose what happens to them.`, 'warn', 'users')}<div class="stack sm">${['Move them to another session (they pick from a link)', 'Cancel with a full refund', 'Keep their bookings and only stop new sales'].map((l, i) => `<label class="opt ${i === 0 ? 'on' : ''}"><input type="radio" name="sc"${i === 0 ? ' checked' : ''}><span><b>${l}</b></span></label>`).join('')}</div>` : '<p class="muted">No one is booked. The session disappears from every channel right away.</p>'}`,
      `${btn('Keep open', { act: 'close' })}${btn('Close session', { kind: 'primary danger-solid', act: 'sess-close-go', data: { k: el.dataset.k, tm: el.dataset.tm } })}`);
  };
  MK.A['sess-close-go'] = (el) => { D.closedSess.add(`${cur().id}|${el.dataset.k}|${el.dataset.tm}`); MK.closeLayer(); MK.render(); MK.toast(`${MK.time12(el.dataset.tm)} session closed`); };
  MK.A.weather = (el) => { const dep = el && el.dataset && el.dataset.k ? depOf(el.dataset.k, el.dataset.tm) : { booked: 34 }; MK.modal('Cancel session for weather', `${MK.callout(`<b>${dep.booked} guests</b> will get the “Weather reschedule” message with a link to pick a new date or take a full refund.`, 'warn', 'cloud')}${MK.field('Offer', MK.select('wx', ['Reschedule or full refund (guest chooses)', 'Full refund to everyone', 'Move everyone to the next session'], 'Reschedule or full refund (guest chooses)'))}${MK.toggleRow('wx2', 'Also notify resellers', 'Aloha Concierge and Waikiki Beach Desk have guests on this session', true)}`, `${btn('Keep session', { act: 'close' })}${btn('Cancel session and notify', { kind: 'primary danger-solid', act: 'wx-go', data: { n: dep.booked } })}`); };
  MK.A['wx-go'] = (el) => { MK.closeLayer(); MK.toast(`Session cancelled · ${el.dataset.n || 34} guests notified`); };

  /* ---------------- Pricing ---------------- */
  function pricing(t) {
    const x = D.tx(t);
    if (t.unit) return `<div class="grid g-main-wide">${card('Charter price', `<div class="fgrid">${MK.field('Price per boat', `<div class="affix"><span>$</span>${MK.input('cp', t.price)}</div>`)}${MK.field('Included guests', MK.input('cg', '6'))}${MK.field('Extra guest', `<div class="affix"><span>$</span>${MK.input('cx', '95')}</div>`, 'Up to 12 guests')}${MK.field('Deposit', MK.select('cd', ['25% at booking, rest 7 days before', 'Full payment at booking'], '25% at booking, rest 7 days before'))}</div>`)}${feesCard(t)}</div>`;
    const comm = 0.2;
    return `<div class="grid g-main-wide"><div class="stack">
      <section class="card"><div class="card-h"><h2>Ticket types</h2>${btn('Add ticket type', { size: 'sm', icon: 'plus', act: 'ticket-edit', data: { i: -1 } })}</div><div class="card-b flush">${MK.table([
        { l: 'Ticket', f: (r) => `<b>${esc(r.name)}</b><span class="sub">${esc(r.desc)}${r.id ? ' · ID checked' : ''}</span>`, s: (r) => r.name },
        { l: 'Price', r: 1, f: (r) => `<b>${r.price ? money(r.price) : 'Free'}</b>`, s: (r) => r.price },
        { l: 'Reseller net', r: 1, f: (r) => (r.price ? money(r.price * (1 - comm), true) : '—'), s: (r) => r.price },
        { l: 'On sale', r: 1, ns: 1, f: (r) => pill(r.on ? 'On sale' : 'Off', r.on ? 'ok' : 'mute') },
        { l: '', ns: 1, r: 1, f: (r, i) => btn('Edit', { size: 'sm', act: 'ticket-edit', data: { i: x.tickets.indexOf(r) } }) }
      ], x.tickets, { sortable: false })}</div></section>
      <section class="card"><div class="card-h"><h2>Price rules</h2>${btn('Add rule', { size: 'sm', icon: 'plus', act: 'rule-edit', data: { i: -1 } })}</div><div class="card-b flush">
        ${x.rules.map((r, i) => `<div class="item-row"><span class="ico-tile">${icon(r.ic)}</span><span class="grow"><b>${esc(r.name)}</b><span class="sub">${esc(r.when)}</span></span><b class="num">${r.adj}</b>${MK.sw('pr' + i, r.on, r.name).replace('class="sw"', `class="sw" data-act="rule-tog" data-i="${i}"`)}${btn('Edit', { size: 'sm', act: 'rule-edit', data: { i } })}</div>`).join('')}</div>
        <div class="card-f"><span class="notice">Rules stack in this order. Promotions and automatic discounts apply after rules.</span></div></section>
    </div><div class="stack">
      ${feesCard(t)}
      ${card('Payment at booking', `<div class="stack sm">${['Full payment', 'Deposit of 25%', 'Reserve now, pay on arrival'].map((v, i) => `<label class="opt ${i === 0 ? 'on' : ''}"><input type="radio" name="dep"${i === 0 ? ' checked' : ''}><span><b>${v}</b></span></label>`).join('')}</div>`)}
      <section class="card tint"><div class="card-b"><div class="row" style="flex-wrap:nowrap;align-items:flex-start"><span class="ico-tile t-accent">${icon('sparkle')}</span><div><b>Demand pricing ${pill('Planned', 'accent', true)}</b><p class="muted" style="margin-top:4px;font-size:13.5px">This tour sold out 9 of the last 10 Saturdays. A future AI assistant will suggest prices like “+$10 on Saturdays” and show the expected change in revenue before you apply it.</p></div></div></div></section>
    </div></div>`;
  }
  const feesCard = (t) => card('Fees and tax', `<div class="toggle-row"><div class="tx"><b>Harbor fee</b><span>$3.00 per guest · shown as a separate line</span></div>${MK.sw('f1', !!t.harbor, 'Harbor fee')}</div><div class="toggle-row"><div class="tx"><b>Hawaii GET 4.712%</b><span>Tax category: Tours & activities</span></div>${MK.sw('f2', true, 'GET')}</div><a href="#taxes" class="muted" style="font-size:13px;text-decoration:underline">Manage tax rates</a>`);
  MK.A['ticket-edit'] = (el) => {
    const t = cur(); const x = D.tx(t); const i = +el.dataset.i; const k = x.tickets[i] || { name: '', desc: '', price: '', on: true, id: false };
    MK.modal(i < 0 ? 'Add ticket type' : `Edit ${esc(k.name)} ticket`, `<div class="fgrid">${MK.field('Name', MK.input('tk-n', k.name, { ph: 'e.g. Senior' }))}${MK.field('Price', `<div class="affix"><span>$</span>${MK.input('tk-p', k.price, { ph: '0' })}</div>`, `Reseller net at 20%: <b id="tk-net">${money((+k.price || 0) * 0.8, true)}</b>`)}${MK.field('Description', MK.input('tk-d', k.desc, { ph: 'e.g. Age 65+' }), 'Shown under the name at checkout', 'full')}
      ${MK.field('Age from', MK.input('tk-a1', k.name === 'Child' ? '3' : k.name === 'Infant' ? '0' : '13', { type: 'number' }))}${MK.field('Age to', MK.input('tk-a2', k.name === 'Child' ? '12' : k.name === 'Infant' ? '2' : '', { type: 'number', ph: 'No limit' }))}${MK.field('Min per booking', MK.input('tk-mn', '', { ph: 'None' }))}${MK.field('Max per booking', MK.input('tk-mx', '', { ph: 'None' }))}</div>
      ${MK.toggleRow('tk-c', 'Uses a seat', 'Off for lap infants', k.cap !== false)}${MK.toggleRow('tk-id', 'Check ID at check-in', 'Adds a reminder on the manifest', !!k.id)}${MK.toggleRow('tk-r', 'Needs an adult in the same booking', '', k.name === 'Child' || k.name === 'Infant')}
      <div class="field"><label>Sell on</label><div class="row">${MK.check('Websites and embeds', true)}${MK.check('Point of sale', true)}${MK.check('Resellers', k.name !== 'Kamaʻāina adult')}</div></div>`,
      `${i >= 0 ? btn('Delete', { kind: 'ghost danger', act: 'ticket-del', data: { i } }) : ''}<span class="spacer"></span>${btn('Cancel', { act: 'close' })}${btn(i < 0 ? 'Add ticket type' : 'Save', { kind: 'primary', act: 'ticket-save', data: { i } })}`);
    const p = document.getElementById('tk-p'); p.addEventListener('input', () => (document.getElementById('tk-net').textContent = money((+p.value || 0) * 0.8, true)));
  };
  MK.A['ticket-save'] = (el) => { const x = D.tx(cur()); const i = +el.dataset.i; const v = { name: val('tk-n') || 'New ticket', desc: val('tk-d'), price: +val('tk-p') || 0, on: true, id: on('tk-id'), cap: on('tk-c') }; if (i < 0) x.tickets.push(v); else Object.assign(x.tickets[i], v); MK.closeLayer(); MK.render(); MK.toast(i < 0 ? 'Ticket type added' : 'Ticket type saved'); };
  MK.A['ticket-del'] = (el) => MK.confirm('Delete this ticket type?', '<p>Existing bookings keep it. It stops being sold on every channel.</p>', 'Delete', () => { D.tx(cur()).tickets.splice(+el.dataset.i, 1); MK.render(); MK.toast('Ticket type deleted'); }, { danger: true });
  MK.A['rule-tog'] = (el) => { const r = D.tx(cur()).rules[+el.dataset.i]; r.on = el.checked; MK.toast(`${r.name} ${r.on ? 'on' : 'off'}`); };
  MK.A['rule-edit'] = (el) => {
    const x = D.tx(cur()); const i = +el.dataset.i; const r = x.rules[i] || { name: '', when: '', adj: '+10%', on: true, ic: 'calendar' };
    const kinds = [['calendar', 'Date range'], ['clock', 'Booked ahead'], ['zap', 'Last minute / how full'], ['users', 'Group size'], ['repeat', 'Day of week or time']];
    MK.modal(i < 0 ? 'Add price rule' : `Edit ${esc(r.name)}`, `${MK.field('Name', MK.input('pr-n', r.name, { ph: 'e.g. Weekend premium' }))}
      <div class="field"><label>When it applies</label><div class="types" id="pr-k">${kinds.map(([ic, l]) => `<button type="button" class="${ic === r.ic ? 'on' : ''}" data-act="pick-on" data-v="${ic}">${icon(ic, 'sm')}${l}</button>`).join('')}</div></div>
      <div class="fgrid">${MK.field('From', MK.input('pr-f', `${MK.today.getFullYear()}-12-20`, { type: 'date' }))}${MK.field('To', MK.input('pr-t', `${MK.today.getFullYear() + 1}-01-03`, { type: 'date' }))}
        ${MK.field('Adjustment', `<div class="row tight" style="flex-wrap:nowrap">${MK.select('pr-dir', ['Increase', 'Decrease'], r.adj.startsWith('+') ? 'Increase' : 'Decrease').replace('class="sel"', 'class="sel" style="width:auto"')}${MK.input('pr-v', r.adj.replace(/[^\d]/g, ''), { style: 'width:80px' })}${MK.select('pr-u', ['%', '$ per ticket'], '%').replace('class="sel"', 'class="sel" style="width:auto"')}</div>`, '', 'full')}</div>
      <div class="field"><label>Ticket types</label><div class="row">${D.tx(cur()).tickets.filter((k) => k.on).map((k) => MK.check(esc(k.name), k.price > 0)).join('')}</div></div>
      <div class="sumbox"><span class="notice">Adult ticket becomes</span><span class="big num">${money(Math.round(cur().price * (1 + (r.adj.startsWith('+') ? 1 : -1) * (parseInt(r.adj.replace(/[^\d]/g, ''), 10) || 0) / 100)))}</span><span class="notice">Shown to guests as the regular price, not as a surcharge</span></div>`,
      `${i >= 0 ? btn('Delete', { kind: 'ghost danger', act: 'rule-del', data: { i } }) : ''}<span class="spacer"></span>${btn('Cancel', { act: 'close' })}${btn('Save rule', { kind: 'primary', act: 'rule-save', data: { i } })}`, { wide: true });
  };
  MK.A['pick-on'] = (el) => { el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); el.parentElement.dataset.v = el.dataset.v; };
  MK.A['rule-save'] = (el) => { const x = D.tx(cur()); const i = +el.dataset.i; const ic = (document.querySelector('#pr-k .on') || {}).dataset?.v || 'calendar'; const adj = `${val('pr-dir') === 'Increase' ? '+' : '−'}${val('pr-v') || 0}${val('pr-u') === '%' ? '%' : ' $'}`; const when = ic === 'calendar' ? `${fmtD(val('pr-f'))} – ${fmtD(val('pr-t'))}` : { clock: 'Booked 30+ days ahead', zap: 'Under 50% full, 24 h before', users: '8+ guests in a booking', repeat: 'Saturdays and Sundays' }[ic]; const v = { name: val('pr-n') || 'New rule', when, adj, on: true, ic }; if (i < 0) x.rules.push(v); else Object.assign(x.rules[i], v); MK.closeLayer(); MK.render(); MK.toast('Price rule saved'); };
  MK.A['rule-del'] = (el) => { D.tx(cur()).rules.splice(+el.dataset.i, 1); MK.closeLayer(); MK.render(); MK.toast('Rule deleted'); };

  /* ---------------- Add-ons ---------------- */
  function addons(t) {
    const x = D.tx(t); const rows = x.addons.map((a) => ({ ...D.addon(a.id), on: a.on }));
    return `<div class="grid g-main-wide"><section class="card"><div class="card-h"><h2>Add-ons for this tour</h2>${btn('Add from library', { size: 'sm', icon: 'layers', act: 'addon-lib' })}${btn('Create add-on', { size: 'sm', icon: 'plus', kind: 'primary', act: 'addon-edit' })}</div><div class="card-b flush">
      ${rows.map((a) => `<div class="item-row">${icon('grip', 'sm')}<span class="thumb s48">${MK.scene(a.scene)}</span><span class="grow"><b>${esc(a.name)}</b><span class="sub">${money(a.price)} ${D.perLabel[a.per]}${a.max ? ` · max ${a.max}` : ''}${a.stock ? ` · ${a.stock} in stock per session` : ''}${a.q ? ` · asks “${esc(a.q)}”` : ''}</span><span class="sub">${['Websites', 'Point of sale', 'Resellers'].filter((_, i) => a.ch[i]).join(' · ')}</span></span>${MK.sw('ao-' + a.id, a.on, a.name).replace('class="sw"', `class="sw" data-act="addon-tog" data-id="${a.id}"`)}${btn('Edit', { size: 'sm', act: 'addon-edit', data: { id: a.id } })}${xbtn('addon-rm', { id: a.id })}</div>`).join('') || MK.empty('cart', 'No add-ons yet', 'Sell extras like hotel pickup, photos or rentals at checkout.', btn('Create add-on', { kind: 'primary', icon: 'plus', act: 'addon-edit' }))}</div></section>
      <div class="stack">${MK.callout('<b>Add-ons are shared.</b> Editing one changes it on every tour that offers it. Turn it off here to hide it from this tour only.', 'info', 'layers')}
        ${card('At checkout', `<div class="co-prev">${rows.filter((a) => a.on).slice(0, 3).map((a) => `<div class="g"><div class="row" style="flex-wrap:nowrap"><span class="thumb s40">${MK.scene(a.scene)}</span><span class="grow"><b style="font-size:13.5px">${esc(a.name)}</b><span class="sub muted" style="display:block;font-size:12px">${money(a.price)} ${D.perLabel[a.per]}</span></span>${a.per === 'booking' ? '<input type="checkbox" class="cb" aria-label="Add">' : `<span class="stepper"><button type="button" aria-label="Fewer">${icon('minus', 'sm')}</button><b>0</b><button type="button" aria-label="More">${icon('plus', 'sm')}</button></span>`}</div></div>`).join('') || '<span class="notice">Nothing to offer</span>'}</div>`)}</div></div>`;
  }
  MK.A['addon-tog'] = (el) => { const a = D.tx(cur()).addons.find((y) => y.id === el.dataset.id); a.on = el.checked; MK.render(); };
  MK.A['addon-rm'] = (el) => { const x = D.tx(cur()); x.addons = x.addons.filter((y) => y.id !== el.dataset.id); MK.render(); MK.toast('Removed from this tour · still in your library'); };
  MK.A['addon-lib'] = () => {
    const x = D.tx(cur()); const have = new Set(x.addons.map((a) => a.id));
    MK.modal('Add-on library', `<p class="muted">Add-ons you’ve created for any tour.</p><div class="card">${D.addons.map((a) => `<div class="item-row"><span class="thumb s48">${MK.scene(a.scene)}</span><span class="grow"><b>${esc(a.name)}</b><span class="sub">${money(a.price)} ${D.perLabel[a.per]} · used on ${D.tours.filter((t) => D.tx(t).addons.some((y) => y.id === a.id)).length} tours</span></span>${have.has(a.id) ? pill('Added', 'ok') : btn('Add', { size: 'sm', icon: 'plus', act: 'addon-lib-add', data: { id: a.id } })}</div>`).join('')}</div>`, `${btn('Done', { kind: 'primary', act: 'close' })}`, { wide: true });
  };
  MK.A['addon-lib-add'] = (el) => { D.tx(cur()).addons.push({ id: el.dataset.id, on: true }); MK.render(); el.outerHTML = pill('Added', 'ok'); MK.toast(`${esc(D.addon(el.dataset.id).name)} added`); };
  MK.A['addon-edit'] = (el) => {
    const a = D.addon(el && el.dataset && el.dataset.id) || { id: '', name: '', desc: '', price: '', per: 'guest', max: '', stock: '', scene: 'island', ch: [1, 1, 0], q: '' };
    const used = a.id ? D.tours.filter((t) => D.tx(t).addons.some((y) => y.id === a.id)) : [];
    MK.modal(a.id ? `Edit add-on · ${esc(a.name)}` : 'Create add-on', `<div class="split2"><div class="stack">
      <div class="row" style="flex-wrap:nowrap"><span class="thumb s64">${MK.scene(a.scene)}</span>${btn('Change photo', { size: 'sm', icon: 'image', act: 'toast', data: { msg: 'Pick a photo from your library or upload one' } })}</div>
      <div class="fgrid">${MK.field('Name', MK.input('ad-n', a.name, { ph: 'e.g. GoPro rental' }), '', 'full')}${MK.field('Description', MK.ta('ad-d', a.desc, { h: 64, ph: 'What the guest gets' }), '', 'full')}
        ${MK.field('Price', `<div class="affix"><span>$</span>${MK.input('ad-p', a.price, { ph: '0' })}</div>`)}${MK.field('Charged', `<select class="sel" id="ad-per">${Object.entries(D.perLabel).map(([k, l]) => `<option value="${k}"${k === a.per ? ' selected' : ''}>${l[0].toUpperCase() + l.slice(1)}</option>`).join('')}</select>`)}
        ${MK.field('Max per booking', MK.input('ad-mx', a.max, { ph: 'No limit' }))}${MK.field('Inventory per session', MK.input('ad-st', a.stock, { ph: 'Unlimited' }), 'Sells out when gone')}
        ${MK.field('Ask the guest', MK.input('ad-q', a.q, { ph: 'Optional, e.g. Wetsuit size' }), 'Shown when they add it', 'full')}${MK.field('Tax', MK.select('ad-tx', ['Same as tour (GET 4.712%)', 'Rental goods', 'No tax'], 'Same as tour (GET 4.712%)'), '', 'full')}</div>
      <div class="field"><label>Sell on</label><div class="row">${MK.check('Websites and embeds', !!a.ch[0], { attrs: ' id="ad-c0"' })}${MK.check('Point of sale', !!a.ch[1], { attrs: ' id="ad-c1"' })}${MK.check('Resellers', !!a.ch[2], { attrs: ' id="ad-c2"' })}</div></div>
      ${MK.toggleRow('ad-req', 'Required on every booking', 'Use for mandatory items like a park fee', false)}</div>
      <div class="stack"><div class="lbl">Preview at checkout</div><div class="co-prev"><div class="g"><div class="row" style="flex-wrap:nowrap"><span class="thumb s48">${MK.scene(a.scene)}</span><span class="grow"><b style="font-size:14px" id="adp-n">${esc(a.name || 'Add-on name')}</b><span class="sub muted" style="display:block;font-size:12.5px" id="adp-p">${money(+a.price || 0)} ${D.perLabel[a.per]}</span></span><span class="stepper"><button type="button" aria-label="Fewer">${icon('minus', 'sm')}</button><b>1</b><button type="button" aria-label="More">${icon('plus', 'sm')}</button></span></div><span class="notice" id="adp-d">${esc(a.desc)}</span></div></div>
        ${used.length ? `<p class="notice">Used on ${used.map((t) => esc(t.name)).join(', ')}.</p>` : ''}</div></div>`,
      `${a.id ? btn('Delete', { kind: 'ghost danger', act: 'addon-del', data: { id: a.id } }) : ''}<span class="spacer"></span>${btn('Cancel', { act: 'close' })}${btn(a.id ? 'Save add-on' : 'Create and add to tour', { kind: 'primary', act: 'addon-save', data: { id: a.id } })}`, { wide: true });
    const upd = () => { document.getElementById('adp-n').textContent = val('ad-n') || 'Add-on name'; document.getElementById('adp-p').textContent = `${money(+val('ad-p') || 0)} ${D.perLabel[val('ad-per')]}`; document.getElementById('adp-d').textContent = val('ad-d'); };
    document.querySelector('.layer .modal').addEventListener('input', upd); document.querySelector('.layer .modal').addEventListener('change', upd);
  };
  MK.A['addon-save'] = (el) => {
    const v = { name: val('ad-n') || 'New add-on', desc: val('ad-d'), price: +val('ad-p') || 0, per: val('ad-per'), max: val('ad-mx'), stock: val('ad-st'), q: val('ad-q'), ch: [on('ad-c0') ? 1 : 0, on('ad-c1') ? 1 : 0, on('ad-c2') ? 1 : 0] };
    const a = D.addon(el.dataset.id);
    if (a) Object.assign(a, v); else { const id = 'ad' + Date.now(); D.addons.push({ id, scene: 'island', ...v }); D.tx(cur()).addons.push({ id, on: true }); }
    MK.closeLayer(); MK.render(); MK.toast(a ? 'Add-on saved on every tour that uses it' : 'Add-on created and added to this tour');
  };
  MK.A['addon-del'] = (el) => MK.confirm('Delete this add-on everywhere?', '<p>It’s removed from every tour. Bookings that already include it keep it.</p>', 'Delete add-on', () => { D.addons.splice(D.addons.findIndex((a) => a.id === el.dataset.id), 1); D.tours.forEach((t) => { const x = D.tx(t); x.addons = x.addons.filter((y) => y.id !== el.dataset.id); }); MK.render(); MK.toast('Add-on deleted'); }, { danger: true });

  /* ---------------- Checkout questions ---------------- */
  const perLbl = { booking: 'Once per booking', guest: 'For each guest' };
  const qSub = (q) => [q.per === 'guest' ? (q.tickets && q.tickets !== 'all' ? `Each ${q.tickets.toLowerCase()} guest` : 'Each guest') : 'Once per booking', q.req ? 'Required' : 'Optional', q.type === 'weight' || q.type === 'number' ? [q.min && `min ${q.min}`, q.max && `max ${q.max}`, q.unit].filter(Boolean).join(' ') : '', q.options.length ? `${q.options.length} options` : '', q.manifest ? 'On manifest' : ''].filter(Boolean).join(' · ');
  const guestsPrev = [['Guest 1', 'Adult'], ['Guest 2', 'Adult'], ['Guest 3', 'Child']];
  const qInput = (q, g) => {
    const o = q.options || [];
    switch (q.type) {
      case 'long': return '<textarea class="ta" style="min-height:56px" disabled></textarea>';
      case 'select': return `<select class="sel" disabled><option>Choose…</option>${o.map((v) => `<option>${esc(v)}</option>`).join('')}</select>`;
      case 'radio': return `<div class="opts">${o.map((v, i) => `<label><input type="radio" disabled${i === 0 ? ' checked' : ''}>${esc(v)}</label>`).join('')}</div>`;
      case 'checks': return `<div class="opts">${o.map((v) => `<label><input type="checkbox" class="cb" disabled>${esc(v)}</label>`).join('')}</div>`;
      case 'yesno': return '<div class="opts"><label><input type="radio" disabled checked>Yes</label><label><input type="radio" disabled>No</label></div>';
      case 'weight': case 'height': case 'number': return `<div class="wt"><input class="in" disabled placeholder="${q.min && q.max ? `${q.min}–${q.max}` : ''}">${q.type === 'height' ? '<span class="notice">ft / in</span>' : `<span class="notice">${esc(q.unit || '')}</span>`}</div>`;
      case 'date': return '<input class="in" type="date" disabled>';
      case 'file': return `<button type="button" class="btn sm" disabled>${icon('paperclip', 'sm')}Attach file</button>`;
      case 'consent': return `<label class="row tight" style="font-weight:500;flex-wrap:nowrap"><input type="checkbox" class="cb" disabled>I agree</label>`;
      default: return `<input class="in" disabled placeholder="${esc(q.help || '')}">`;
    }
  };
  const qPrevHtml = (qs) => {
    const bq = qs.filter((q) => q.per === 'booking'); const gq = qs.filter((q) => q.per === 'guest');
    const qh = (q, g) => `<div class="q"><label>${esc(q.label)}${q.type === 'weight' && q.unit ? ` (${esc(q.unit)})` : ''}${q.req ? ' <span class="req">*</span>' : ''}</label>${qInput(q, g)}${q.help && q.type !== 'short' ? `<span class="notice">${esc(q.help)}</span>` : ''}</div>`;
    return `<div class="co-prev">${gq.length ? guestsPrev.map(([n, k]) => { const mine = gq.filter((q) => !q.tickets || q.tickets === 'all' || q.tickets === k); return mine.length ? `<div class="g"><b>${n} · ${k}</b>${mine.map((q) => qh(q, k)).join('')}</div>` : ''; }).join('') : ''}${bq.length ? `<div class="g"><b>About your booking</b>${bq.map((q) => qh(q)).join('')}</div>` : ''}${qs.length ? '' : '<span class="notice">No questions yet</span>'}</div>`;
  };
  function questions(t) {
    const x = D.tx(t); const qs = x.questions;
    return `<div class="grid g-main-wide"><section class="card"><div class="card-h"><h2>Questions at checkout</h2>${btn('Add question', { size: 'sm', icon: 'plus', kind: 'primary', act: 'q-edit' })}</div>
      <div class="card-b" style="padding-bottom:6px"><div class="row tight"><span class="notice">Quick add:</span>${[['weight', 'Weight per guest'], ['height', 'Height per guest'], ['diet', 'Dietary needs'], ['emerg', 'Emergency contact'], ['shoe', 'Shoe size'], ['consent', 'Agreement']].map(([k, l]) => `<button type="button" class="chip" data-act="q-preset" data-p="${k}">${icon('plus', 'sm')}${l}</button>`).join('')}</div></div>
      <div class="card-b flush">${qs.map((q, i) => { const [, tl, ic] = D.qtype(q.type); return `<div class="q-row">${icon('grip', 'sm')}<span class="ico-tile">${icon(ic)}</span><span class="grow"><b>${esc(q.label)}</b><span class="sub">${tl} · ${esc(qSub(q))}</span></span>${btn('Edit', { size: 'sm', act: 'q-edit', data: { i } })}${xbtn('q-del', { i })}</div>`; }).join('') || MK.empty('help', 'No questions', 'Ask guests for what you need to run the trip safely.')}</div>
      <div class="card-f"><span class="notice">Questions are asked on your websites, embeds and reseller checkouts. At point of sale, reps can fill them in or send them to the guest with the payment link.</span></div></section>
      <div class="stack"><div class="card pad stack sm"><div class="row between"><b>Checkout preview</b><span class="notice">2 adults, 1 child</span></div>${qPrevHtml(qs)}</div></div></div>`;
  }
  const PRESETS = {
    weight: { label: 'Weight', type: 'weight', per: 'guest', req: true, unit: 'lb', min: '40', max: '275', help: 'Needed to balance the zipline and harness sizes. Kept private.' },
    height: { label: 'Height', type: 'height', per: 'guest', req: true, help: 'Riders must be at least 4 ft 6 in' },
    diet: { label: 'Dietary needs', type: 'checks', per: 'guest', req: false, options: ['Vegetarian', 'Vegan', 'Gluten-free', 'Nut allergy', 'Shellfish allergy'] },
    emerg: { label: 'Emergency contact (name and phone)', type: 'short', per: 'booking', req: true, help: 'Someone not on the trip' },
    shoe: { label: 'Shoe size (US)', type: 'select', per: 'guest', req: false, options: ['Kids 1–3', '5–6', '7–8', '9–10', '11–12', '13+'] },
    consent: { label: 'I confirm every guest is in good health and can swim', type: 'consent', per: 'booking', req: true, manifest: false }
  };
  MK.A['q-preset'] = (el) => { const x = D.tx(cur()); x.questions.push({ id: 'q' + Date.now(), help: '', options: [], unit: '', min: '', max: '', manifest: true, tickets: 'all', ...PRESETS[el.dataset.p] }); MK.render(); MK.toast(`“${PRESETS[el.dataset.p].label}” added`); };
  MK.A['q-del'] = (el) => { D.tx(cur()).questions.splice(+el.dataset.i, 1); MK.render(); MK.toast('Question removed'); };
  MK.A['q-edit'] = (el) => {
    const x = D.tx(cur()); const i = el && el.dataset && el.dataset.i != null ? +el.dataset.i : -1;
    const q = JSON.parse(JSON.stringify(x.questions[i] || { id: 'q' + Date.now(), label: '', type: 'short', per: 'booking', req: false, help: '', options: [], unit: '', min: '', max: '', manifest: true, tickets: 'all' }));
    MK._q = q; MK._qi = i;
    MK.modal(i < 0 ? 'Add checkout question' : 'Edit question', `<div class="split2"><div class="stack">
      <div class="field"><label>Type</label><div class="types" id="q-types">${D.qtypes.map(([k, l, ic]) => `<button type="button" data-t="${k}" class="${k === q.type ? 'on' : ''}">${icon(ic, 'sm')}${l}</button>`).join('')}</div></div>
      ${MK.field('Question', MK.input('q-l', q.label, { ph: 'e.g. Weight' }))}
      ${MK.field('Help text', MK.input('q-h', q.help, { ph: 'Optional, shown under the question' }))}
      <div class="field"><label>Ask</label>${MK.mseg('q-per', [['booking', 'Once per booking'], ['guest', 'For each guest']], q.per)}
        <div id="q-tk" style="margin-top:8px"${q.per === 'guest' ? '' : ' hidden'}><select class="sel" id="q-tix"><option value="all">All ticket types</option>${D.tx(cur()).tickets.map((k) => `<option${q.tickets === k.name ? ' selected' : ''}>${esc(k.name)}</option>`).join('')}</select><span class="hint">e.g. ask “21 or older?” only for adults</span></div></div>
      <div id="q-dyn"></div>
      ${MK.toggleRow('q-req', 'Required', 'Guests can’t pay until it’s answered', q.req)}${MK.toggleRow('q-man', 'Show on the manifest', 'Crew see the answers at check-in', q.manifest)}${MK.toggleRow('q-lib', 'Save to question library', 'Reuse it on other tours', false)}
    </div><div class="stack" style="position:sticky;top:0"><div class="lbl">Preview · 2 adults, 1 child</div><div id="q-prev"></div><p class="notice">Answers are attached to each guest on the booking, exported with reports and available through the API.</p></div></div>`,
      `${i >= 0 ? btn('Delete', { kind: 'ghost danger', act: 'q-del-m', data: { i } }) : ''}<span class="spacer"></span>${btn('Cancel', { act: 'close' })}${btn(i < 0 ? 'Add question' : 'Save question', { kind: 'primary', act: 'q-save' })}`, { wide: true });
    const m = document.querySelector('.layer .modal');
    m.addEventListener('click', (e) => {
      const b = e.target.closest('#q-types [data-t]'); if (b) { qRead(); q.type = b.dataset.t; if (['select', 'radio', 'checks'].includes(q.type) && !q.options.length) q.options = ['Option 1', 'Option 2']; if (q.type === 'weight' && !q.unit) Object.assign(q, { unit: 'lb', min: '40', max: '275' }); document.querySelectorAll('#q-types button').forEach((y) => y.classList.toggle('on', y === b)); qDyn(); return; }
      const ad = e.target.closest('[data-qopt-add]'); if (ad) { qRead(); q.options.push(''); qDyn(); const ins = document.querySelectorAll('#q-dyn .ed-row .in'); ins[ins.length - 1].focus(); return; }
      const rm = e.target.closest('[data-qopt-rm]'); if (rm) { qRead(); q.options.splice(+rm.dataset.qoptRm, 1); qDyn(); }
    });
    m.addEventListener('input', () => { qRead(); qPrev(); }); m.addEventListener('change', () => { qRead(); document.getElementById('q-tk').hidden = q.per !== 'guest'; qPrev(); });
    qDyn();
  };
  function qRead() {
    const q = MK._q; if (!document.getElementById('q-l')) return;
    q.label = val('q-l'); q.help = val('q-h'); q.per = msegVal('q-per') || q.per; q.req = on('q-req'); q.manifest = on('q-man'); q.tickets = q.per === 'guest' ? val('q-tix') : 'all';
    const opts = document.querySelectorAll('#q-dyn [data-opt]'); if (opts.length) q.options = [...opts].map((o) => o.value);
    if (document.getElementById('q-u')) q.unit = val('q-u'); if (document.getElementById('q-mn')) { q.min = val('q-mn'); q.max = val('q-mx'); }
  }
  function qDyn() {
    const q = MK._q; const d = document.getElementById('q-dyn');
    d.innerHTML = ['select', 'radio', 'checks'].includes(q.type) ? `<div class="field"><label>Options</label><div class="ed-list">${q.options.map((o, i) => `<div class="ed-row">${icon('grip', 'sm')}<input class="in" data-opt value="${esc(o)}" placeholder="Option ${i + 1}"><button type="button" class="x-btn" data-qopt-rm="${i}" aria-label="Remove">${icon('x', 'sm')}</button></div>`).join('')}<button type="button" class="btn sm ghost" data-qopt-add>${icon('plus', 'sm')}<span>Add option</span></button></div></div>`
      : q.type === 'weight' ? `<div class="fgrid">${MK.field('Unit', MK.select('q-u', ['lb', 'kg'], q.unit || 'lb'))}<div></div>${MK.field('Minimum', MK.input('q-mn', q.min, { type: 'number' }))}${MK.field('Maximum', MK.input('q-mx', q.max, { type: 'number' }))}</div><p class="notice" style="margin-top:6px">Guests outside the range can’t check out. They see your help text and can call you instead.</p>`
      : q.type === 'number' ? `<div class="fgrid">${MK.field('Minimum', MK.input('q-mn', q.min, { type: 'number' }))}${MK.field('Maximum', MK.input('q-mx', q.max, { type: 'number' }))}</div>`
      : q.type === 'consent' ? MK.field('Agreement text', MK.ta('', 'I confirm every guest in my booking is in good health and can take part safely.', { h: 64 }), 'Guests tick a box to agree. Stored with a timestamp.')
      : q.type === 'file' ? MK.field('Allowed files', MK.select('', ['Images and PDF', 'Images only', 'PDF only'], 'Images and PDF'), 'Up to 10 MB, e.g. a dive certification card') : '';
    qPrev();
  }
  const qPrev = () => { const q = MK._q; const p = document.getElementById('q-prev'); if (p) p.innerHTML = qPrevHtml([{ ...q, label: q.label || 'Your question' }]); };
  MK.A['q-save'] = () => { qRead(); const x = D.tx(cur()); const q = { ...MK._q, label: MK._q.label || 'Untitled question' }; if (MK._qi < 0) x.questions.push(q); else x.questions[MK._qi] = q; MK.closeLayer(); MK.render(); MK.toast(MK._qi < 0 ? 'Question added' : 'Question saved'); };
  MK.A['q-del-m'] = (el) => { D.tx(cur()).questions.splice(+el.dataset.i, 1); MK.closeLayer(); MK.render(); MK.toast('Question removed'); };

  /* ---------------- Booking rules ---------------- */
  function rules(t) {
    return `<div class="grid g2">
      ${card('Booking window', `<div class="fgrid">${MK.field('Book up to', MK.select('r1', ['90 days ahead', '180 days ahead', '365 days ahead', '2 years ahead'], '180 days ahead'))}${MK.field('Stop selling', MK.select('r2', ['1 hour before', '2 hours before', '12 hours before', 'Day before at 5 PM'], '2 hours before'))}${MK.field('Minimum per booking', MK.input('r3', '1'))}${MK.field('Maximum per booking', MK.input('r4', '15'), 'Larger groups go to a request form')}</div>
        ${MK.toggleRow('r5', 'Waitlist when sold out', 'Guests get a text if seats open up', true)}${MK.toggleRow('r6', 'Hold seats during checkout', '10 minutes, released if unpaid', true)}`)}
      ${card('Minimum to run', `${MK.toggleRow('mr1', 'Cancel if too few guests', 'Checked automatically before each departure', t.id === 'manta')}<div class="fgrid" style="margin-top:10px">${MK.field('At least', MK.input('mr2', '4'), 'guests')}${MK.field('Decide', MK.select('mr3', ['24 hours before', '48 hours before', '12 hours before'], '24 hours before'))}</div><p class="notice" style="margin-top:8px">Guests are offered another date or a full refund.</p>`)}
      ${card('Cancellation and changes', `${MK.field('Refund rules', MK.select('cp', ['Standard: full refund 24 h+, 50% 12–24 h, none after', 'Flexible: full refund until 2 h before', 'Strict: non-refundable', 'Custom…'], 'Standard: full refund 24 h+, 50% 12–24 h, none after'), 'The wording guests see is on the Disclaimers & policies tab')}
        ${MK.toggleRow('cp2', 'Weather guarantee', 'Full refund or free reschedule when you cancel for weather', true)}${MK.toggleRow('cp3', 'Let guests reschedule online', 'Free up to 24 h before, from the confirmation email', true)}`)}
      ${card('Waivers and restrictions', `${MK.toggleRow('w1', 'Require a signed waiver', 'Each adult signs online before check-in; minors are signed by a guardian', true)}
        <div class="fgrid" style="margin-top:10px">${MK.field('Minimum age', MK.input('w2', t.id === 'diamond' ? '8' : '3'))}${MK.field('Children under 13', MK.select('w3', ['Must be with an adult', 'Not allowed'], 'Must be with an adult'))}</div>
        <p class="muted" style="font-size:12.5px;margin-top:10px">Waiver document: “Ocean activities release, v3” · <a href="#policies" style="text-decoration:underline">manage waivers</a> · Checkout questions are on their <a href="#tour-${t.id}" data-act="go-tab" data-h="#tour-${t.id}" data-tab="questions" style="text-decoration:underline">own tab</a></p>`)}
    </div>`;
  }

  /* ---------------- Disclaimers & policies ---------------- */
  function policies(t) {
    const P = D.tx(t).policies;
    const block = (k, label, desc, opts) => { const p = P[k]; return `<section class="card"><div class="card-h"><h2>${label}</h2>${p.def ? pill('Account default', 'mute', true) : pill('Custom for this tour', 'info', true)}</div><div class="card-b stack">
      <p class="muted" style="font-size:13.5px">${desc}</p>
      ${MK.toggleRow('pol-' + k, 'Use the account default', 'Set in Settings → Policies & waivers', p.def).replace('class="sw"', `class="sw" data-act="pol-def" data-k="${k}"`)}
      ${MK.field('Title', MK.input('', p.title, { tb: tb(t, `policies.${k}.title`) }))}
      <div class="field"><label>Content</label>${p.def ? `<div class="rte" style="opacity:.75"><div class="rte-body">${p.html}</div></div><span class="hint">Turn off “Use the account default” to write a version for this tour.</span>` : rte(p.html, `policies.${k}.html`, t, { label, h: 120 })}</div>
      <div class="field"><label>Show it</label><div class="grid g2" style="gap:8px">${opts.map(([l, v]) => MK.check(l, v)).join('')}</div></div></div></section>`; };
    return `<div class="stack">
      ${block('disclaimer', 'Disclaimer', 'Risks guests should know about. Shown on the tour page and at checkout.', [['On the tour page', true], ['At checkout, guest must tick to agree', true], ['In the confirmation email', false], ['On the printed ticket', false]])}
      ${block('cancel', 'Cancellation policy', 'In plain words, matching the refund rules on the Booking rules tab.', [['On the tour page', true], ['At checkout, next to the price', true], ['In the confirmation email', true], ['On reseller vouchers', true]])}
      ${block('privacy', 'Privacy policy', 'How you use guests’ details for this tour. Links to your full privacy policy page.', [['Linked at checkout', true], ['In the confirmation email footer', true], ['On the tour page', false], ['Ask marketing consent separately', true]])}
      ${btn('Add another policy', { icon: 'plus', act: 'toast', data: { msg: 'Custom policies (e.g. alcohol, drone use) can be added with a title and content' } })}
    </div>`;
  }
  MK.A['pol-def'] = (el) => { const p = D.tx(cur()).policies[el.dataset.k]; p.def = el.checked; MK.render(); MK.toast(p.def ? 'Using the account default' : 'Write this tour’s own version below'); };

  /* ---------------- Pages & SEO ---------------- */
  function channels(t) {
    const site = D.sites[0];
    return `<div class="grid g-main-wide"><div class="stack">
      ${card('Page address', `${MK.field('URL slug', `<div class="affix"><span>${site.domain}/tours/</span>${MK.input('slug', t.slug)}</div>`, 'Changing it adds a permanent 301 redirect from the old address, so links and search rankings keep working.')}
        <div class="row tight" style="margin-top:10px"><span class="muted" style="font-size:13px">Redirects:</span><span class="kbd-chip">/tours/sunset-cruise</span>${icon('chevr', 'sm')}<span class="kbd-chip">/tours/${esc(t.slug)}</span></div>`)}
      <section class="card"><div class="card-h"><h2>Search and social</h2>${btn('Suggest with AI', { size: 'sm', icon: 'sparkle', cls: 'ai-btn', act: 'ai' })}</div><div class="card-b stack">
        ${MK.field('Page title', MK.input('seo-t', `${t.name} | Honolulu | Kai Ocean Adventures`), '58 of 60 characters')}
        ${MK.field('Meta description', MK.ta('seo-d', 'Sail Waikiki at sunset on a 49-passenger catamaran with live music and two drinks included. Book online, free cancellation up to 24 hours.', { h: 70 }), '142 of 155 characters')}
        <div class="serp"><div class="u">${site.domain} › tours › ${esc(t.slug)}</div><div class="t2">${esc(t.name)} | Honolulu | Kai Ocean Adventures</div><div class="d">Sail Waikiki at sunset on a 49-passenger catamaran with live music and two drinks included. Book online, free cancellation up to 24 hours.</div></div>
        ${MK.toggleRow('sd', 'Structured data', 'Adds Product, Event and FAQ markup so price, dates and questions can show in search results', true)}
      </div></section>
    </div><div class="stack">
      ${card('Show on websites', D.sites.map((s) => `<div class="toggle-row"><div class="tx"><b>${esc(s.domain)}</b><span>${s.status === 'Live' ? 'Tour page + category pages' : 'Site not live yet'}</span></div>${MK.sw('site-' + s.id, s.id !== 'kona', s.domain)}</div>`).join(''))}
      ${card('Booking button for other sites', `<p class="muted" style="font-size:13.5px;margin-bottom:10px">Paste on any site, like a hotel’s or a WordPress blog. Opens the calendar in place.</p>${MK.code(`&lt;<span class="k">script</span> src=<span class="s">"https://embed.makanamarketing.com/v1.js"</span> async&gt;&lt;/<span class="k">script</span>&gt;\n&lt;<span class="k">makana-book</span> tour=<span class="s">"${esc(t.slug)}"</span> account=<span class="s">"kai-ocean"</span>&gt;&lt;/<span class="k">makana-book</span>&gt;`)}`)}
    </div></div>`;
  }

  /* ---------------- Resale ---------------- */
  function resale(t) {
    if (t.source === 'resale') {
      const net = Math.round(t.price * (1 - t.commission) * 100) / 100;
      return `<div class="grid g-main-wide"><div class="stack">
        ${card('Supplier', `<div class="row" style="flex-wrap:nowrap"><span class="ico-tile t-info">${icon('building')}</span><div class="grow"><b style="font-weight:600">${esc(t.supplier)}</b><div class="muted" style="font-size:13px">On Makana since February 2026 · runs from ${esc(t.loc)}</div></div>${pill('Live sync', 'ok')}</div>
          <dl class="dl" style="margin-top:14px"><dt>Retail price</dt><dd>${money(t.price)} adult · ${money(t.child)} child</dd><dt>Your commission</dt><dd>${Math.round(t.commission * 100)}% · you keep ${money(t.price - net, true)} per adult</dd><dt>Paid to supplier</dt><dd>${money(net, true)} per adult, settled weekly by Makana</dd><dt>Cancellation</dt><dd>Supplier’s policy: full refund 48 h+</dd><dt>Confirmation</dt><dd>Instant</dd></dl>`)}
        ${card('Your listing', `${MK.toggleRow('rs1', 'Use the supplier’s content', 'Photos and description update when they change theirs', true)}${MK.toggleRow('rs2', 'Show on kaioceanhawaii.com', 'Listed under Snorkel & dive', true)}${MK.toggleRow('rs3', 'Sell at point of sale', '', true)}`)}
      </div>${MK.callout('<b>How resale works.</b> The guest pays you. Makana’s Stripe Connect transfer sends the supplier their net amount automatically when the booking is confirmed, and reverses it if the booking is refunded.', 'info', 'share')}</div>`;
    }
    return `<div class="grid g-main-wide"><div class="stack">
      ${card('Offer to resellers', `${MK.toggleRow('or1', 'List this tour on the Makana network', 'Approved resellers can sell it with live availability', t.status === 'Active')}
        <div class="fgrid" style="margin-top:10px">${MK.field('Default commission', `<div class="affix">${MK.input('oc', '20')}<span class="after">%</span></div>`)}${MK.field('Minimum advertised price', MK.select('oc2', ['Must sell at retail', 'Up to 10% below retail', 'Reseller sets price'], 'Must sell at retail'))}</div>`)}
      <section class="card"><div class="card-h"><h2>Resellers selling this tour</h2>${btn('Invite reseller', { size: 'sm', icon: 'userplus', act: 'invite-reseller' })}</div><div class="card-b flush">${MK.table([{ l: 'Reseller', f: (r) => `<b>${esc(r.name)}</b><span class="sub">${esc(r.kind)}</span>`, s: (r) => r.name }, { l: 'Commission', r: 1, k: 'comm' }, { l: 'Sales, 30 d', r: 1, f: (r) => money(Math.round(r.sales30 / 3)), s: (r) => r.sales30 }, { l: 'Allowed', r: 1, ns: 1, f: (r) => MK.sw('rr-' + r.name.length, r.sales30 > 0, r.name) }], D.partners.resellers, { id: 'tour-resellers' })}</div></section>
    </div>${card('Allotments', `<p class="muted" style="font-size:13.5px">Optionally cap how many seats each reseller can sell per departure, so your own channels always keep inventory.</p><div class="fgrid" style="margin-top:12px">${MK.field('Aloha Concierge', MK.input('al1', '10'), 'seats per departure')}${MK.field('Waikiki Beach Desk', MK.input('al2', '6'), 'seats per departure')}</div>`)}</div>`;
  }

  /* ---------------- header actions ---------------- */
  MK.A['tour-preview'] = () => {
    const t = cur(); const x = D.tx(t);
    MK.modal(`Preview · ${esc(t.name)}`, `<div class="row tight" style="justify-content:center">${MK.mseg('pv', [['d', `${icon('desktop', 'sm')}Desktop`], ['m', `${icon('mobile', 'sm')}Phone`]], 'd')}</div>
      <div id="pv-frame" style="border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#fff;color:#18181b;margin:0 auto;width:100%;transition:max-width .2s">
        <div class="thumb" style="width:100%;aspect-ratio:3/1;border-radius:0">${MK.scene(t.scene)}</div>
        <div style="padding:18px;display:grid;gap:12px"><div><b style="font:800 24px/1.15 var(--display)">${esc(t.name)}</b><p style="color:#52525b;margin-top:4px">${esc(x.subtitle)}</p></div>
          <div class="row tight"><span class="tag">${icon('clock', 'sm')}${t.dur}</span><span class="tag">${icon('pin', 'sm')}${esc(t.loc)}</span><span class="tag">From ${money(t.price)}</span></div>
          <div style="background:#f4f4f5;border-radius:10px;padding:12px"><b>Know before you book</b><ul style="margin:6px 0 0 18px;display:grid;gap:3px;font-size:13.5px">${x.kbb.map((k) => `<li>${esc(k)}</li>`).join('')}</ul></div>
          ${x.special ? `<div style="border-left:3px solid #f59e0b;padding:6px 10px;font-size:13.5px"><b>Special notes.</b> ${esc(x.special)}</div>` : ''}
          ${x.offerPickup && x.pickups.length ? `<div><b>Pickup locations</b><div style="font-size:13.5px;color:#52525b;margin-top:4px">${x.pickups.map((p) => esc(p.name)).join(' · ')}</div></div>` : ''}
          <div><b>FAQ</b>${x.faq.map((f) => `<details style="border-bottom:1px solid #e4e4e7;padding:8px 0"><summary style="cursor:pointer;font-weight:600">${esc(f.q)}</summary><p style="color:#52525b;margin-top:4px">${esc(f.a)}</p></details>`).join('')}</div>
          <div style="font-size:12.5px;color:#71717a"><b>${esc(x.policies.cancel.title)}.</b> ${x.policies.cancel.html.replace(/<[^>]+>/g, ' ').trim()}</div>
          <button class="btn primary lg" type="button" style="justify-self:start">Check availability</button></div></div>`,
      `${btn('Close', { act: 'close' })}${btn('Open in new tab', { icon: 'out', act: 'toast', data: { msg: `Opens the draft preview of ${D.sites[0].domain}/tours/${t.slug}` } })}`, { wide: true });
    document.querySelector('.seg[data-name="pv"]').addEventListener('change', (e) => (document.getElementById('pv-frame').style.maxWidth = e.currentTarget.dataset.v === 'm' ? '390px' : '100%'));
  };
  MK.A['tour-dup'] = () => {
    const t = cur();
    MK.modal('Duplicate tour', `${MK.field('New tour name', MK.input('dp-n', `${t.name} (copy)`))}<div class="field"><label>Copy</label><div class="grid g2" style="gap:8px">${[['Content and photos', true], ['Ticket types and prices', true], ['Price rules', true], ['Add-ons', true], ['Checkout questions', true], ['Disclaimers & policies', true], ['Schedules (as drafts)', false], ['Reseller settings', false]].map(([l, v]) => MK.check(l, v)).join('')}</div></div>${MK.callout('The copy starts as a <b>draft</b>, so nothing goes on sale until you publish it.', 'info')}`,
      `${btn('Cancel', { act: 'close' })}${btn('Duplicate', { kind: 'primary', icon: 'copy', act: 'done', data: { msg: 'Draft created · “' + esc(t.name) + ' (copy)”' } })}`);
  };
  MK.A['tour-more'] = (el) => { const t = cur(); MK.pop(el, `<button type="button" class="pop-i" data-act="toast" data-msg="Opens ${D.sites[0].domain}/tours/${t.slug}">${icon('out', 'sm')}<span>View on website</span></button><button type="button" class="pop-i" data-act="go-tab" data-h="#tour-${t.id}" data-tab="channels">${icon('code', 'sm')}<span>Get embed code</span></button><button type="button" class="pop-i" data-act="go-tab" data-h="#tour-${t.id}" data-tab="questions">${icon('help', 'sm')}<span>Checkout questions</span></button><button type="button" class="pop-i" data-act="toast" data-msg="Opens Reports filtered to ${esc(t.name)}">${icon('bars', 'sm')}<span>Tour report</span></button><div class="pop-sep"></div><button type="button" class="pop-i" data-act="tour-archive">${icon('archive', 'sm')}<span>Archive tour</span></button>`); };
  MK.A['tour-archive'] = () => { const t = cur(); MK.confirm(`Archive ${esc(t.name)}?`, '<p>It stops selling on every channel and its page redirects to the category page. Existing bookings are kept and still run. You can restore it any time.</p>', 'Archive tour', () => MK.toast('Tour archived · page redirects to its category', 'archive')); };
  MK.A['publish-tour'] = () => MK.modal('Publish Mokulua Islands Kayak Tour', `<div class="steps">${[['Content', 'Name, subtitle, description, 5 photos'], ['Availability', 'Daily at 8:30 AM · 12 seats'], ['Pricing', 'Adult $149 · Child $109'], ['Checkout questions', 'Weight per guest, paddling experience, emergency contact'], ['Booking rules', 'Waiver required'], ['Pages', 'kaioceanhawaii.com/tours/mokulua-islands-kayak-tour + “Paddle & kayak” category page']].map(([a, b]) => `<div class="step done"><span class="b">${icon('check', 'sm')}</span><span class="x"><b>${a}</b><span>${b}</span></span></div>`).join('')}</div>${MK.callout('The <b>Paddle & kayak</b> category is hidden. Publishing will also show it in your site navigation.', 'info')}`, `${btn('Not yet', { act: 'close' })}${btn('Publish now', { kind: 'primary', act: 'pub-go' })}`);
  MK.A['pub-go'] = () => { D.tour('kayak').status = 'Active'; MK.closeLayer(); MK.render(); MK.toast('Published · building 2 pages on kaioceanhawaii.com'); };
}
