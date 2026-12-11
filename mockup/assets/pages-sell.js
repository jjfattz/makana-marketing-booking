/* Point of sale, orders, order detail, bookings (manifests + all bookings), booking detail, customers. */
{
  const MK = window.MK; const D = MK.data;
  const { icon, esc, money, pill, btn, card, ph } = MK;
  const R = MK.routes;
  const clock = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  MK.stamp = (ago) => { const d = new Date(Date.now() - ago * 6e4); return `${MK.fmtDate(d)}, ${clock(d)}`; };
  const tripTs = (off, tm) => { const d = MK.addDays(MK.today, off); const [h, m] = tm.split(':'); d.setHours(+h, +m); return d.getTime(); };
  const pop = (items) => items.map((x) => (x === '-' ? '<div class="pop-sep"></div>' : `<button type="button" class="pop-i ${x.danger ? 'danger' : ''}" data-act="${x.act}"${Object.entries(x.data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}>${icon(x.ic, 'sm')}<span>${x.l}</span></button>`)).join('');

  /* ---------------- Point of sale ---------------- */
  const pos = (MK.posState = { tour: 'turtle', day: 1, tm: '11:00', q: { a: 2, k: 2, i: 0, kam: 0 }, add: { photo: 0, pickup: 1 }, cust: 'c2', pay: 'link', q2: '', cat: 'All' });
  const posCalc = () => {
    const t = D.tour(pos.tour);
    const kamP = Math.round(t.price * 0.85);
    const lines = t.unit ? [['Private boat (up to 6)', t.price, 1]] : [['Adult', t.price, pos.q.a], ['Kamaʻāina adult', kamP, pos.q.kam], ['Child (3–12)', t.child, pos.q.k], ['Infant (0–2)', 0, pos.q.i]].filter((l) => l[2] > 0);
    const guests = t.unit ? 6 : pos.q.a + pos.q.k + pos.q.i + pos.q.kam;
    const sub = lines.reduce((s, l) => s + l[1] * l[2], 0);
    const adds = (pos.add.photo ? 35 : 0) + (pos.add.pickup ? 20 * (guests - pos.q.i) : 0);
    const fees = t.harbor && !t.unit ? 3 * guests : 0;
    const tax = Math.round((sub + adds + fees) * 0.04712 * 100) / 100;
    return { t, kamP, lines, guests, sub, adds, fees, tax, total: sub + adds + fees + tax };
  };
  R.pos = {
    title: 'Point of sale',
    render() {
      const { t, kamP, lines, guests, fees, tax, total } = posCalc();
      const cats = ['All', ...D.cats.filter((c) => D.tours.some((x) => x.cat === c.id && x.status === 'Active')).map((c) => c.name)];
      const list = D.tours.filter((x) => x.status === 'Active' && (pos.cat === 'All' || D.catOf(x.cat).name === pos.cat));
      const date = MK.addDays(MK.today, pos.day);
      const deps = D.departures(date).filter((d) => d.t.id === t.id);
      if (!deps.find((d) => d.tm === pos.tm)) pos.tm = (deps.find((d) => d.booked < d.cap) || {}).tm;
      const c = D.cust(pos.cust);
      const strip = Array.from({ length: 14 }, (_, i) => { const d = MK.addDays(MK.today, i); const ds = D.departures(d).filter((x) => x.t.id === t.id); const free = ds.reduce((s, x) => s + Math.max(0, x.cap - x.booked), 0); return `<button type="button" class="${i === pos.day ? 'on' : ''}" data-act="pos-day" data-v="${i}"><small>${i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' })}</small><b>${d.getDate()}</b><i>${ds.length ? (t.unit ? (free ? 'Open' : 'Booked') : `${free} left`) : 'Closed'}</i></button>`; }).join('');
      const open = D.orders.filter((o) => o.status === 'Awaiting payment').length;
      return `${ph('Point of sale', 'Take bookings over the phone or at the desk. Hold seats while the guest pays by link, or charge a card on file.', `<span class="chip">${icon('headset', 'sm')}Tina Alvarez · line 2</span>${btn(`Open payment links · ${open}`, { icon: 'link', act: 'paylinks' })}`)}
      <div class="pos">
        <section class="card"><div class="card-h"><h2>Choose a tour</h2></div>
          <div class="card-b" style="padding-bottom:8px"><div class="search">${icon('search', 'sm')}<input class="in" id="pos-q" placeholder="Search tours" value="${esc(pos.q2)}"></div>
          <div class="row tight" style="margin-top:10px">${cats.map((x) => `<button type="button" class="chip" data-act="pos-cat" data-v="${esc(x)}" style="${x === pos.cat ? 'background:var(--primary);color:var(--primary-ink);border-color:var(--primary)' : ''}">${esc(x)}</button>`).join('')}</div></div>
          <div class="pos-list" id="pos-list" style="padding:0 6px 8px">${list.map((x) => `<button type="button" class="pos-tour ${x.id === t.id ? 'on' : ''}" data-act="pos-tour" data-v="${x.id}" data-n="${esc(x.name.toLowerCase())}"><span class="thumb s48">${MK.scene(x.scene)}</span><span><b>${esc(x.name)}</b><span>${x.unit ? `${money(x.price)} per boat` : `from ${money(x.price)}`} · ${x.dur}${x.source === 'resale' ? ' · resold' : ''}</span></span></button>`).join('')}</div>
        </section>
        <section class="card"><div class="card-h"><span class="thumb s48">${MK.scene(t.scene)}</span><h2>${esc(t.name)}<span class="sub muted" style="display:block;font:500 13px var(--font);margin-top:2px">${esc(t.loc)} · ${t.dur}</span></h2>${t.source === 'resale' ? pill(`Live from ${t.supplier}`, 'info') : ''}</div>
          <div class="card-b stack">
            <div><div class="lbl" style="margin-bottom:8px">Date</div><div class="datestrip">${strip}</div></div>
            <div><div class="lbl" style="margin-bottom:8px">Departure · ${MK.fmtDay(date)}</div>
              ${deps.length ? `<div class="timechips">${deps.map((d) => { const free = d.cap - d.booked; return `<button type="button" class="${d.tm === pos.tm ? 'on' : ''} ${free <= 5 && free > 0 ? 'low' : ''}" data-act="pos-tm" data-v="${d.tm}"${free <= 0 ? ' disabled' : ''}><b>${MK.time12(d.tm)}</b><span>${t.unit ? (free > 0 ? 'Available' : 'Booked') : free <= 0 ? 'Sold out' : `${free} of ${d.cap} left`}</span></button>`; }).join('')}</div>` : `<p class="muted">No departures this day. ${t.source === 'resale' ? `${esc(t.supplier)} doesn’t run on ${date.toLocaleDateString('en-US', { weekday: 'long' })}s.` : 'The session is closed.'}</p>`}
            </div>
            ${t.unit ? '' : `<div><div class="lbl" style="margin-bottom:8px">Tickets</div><div class="tix">
              ${[['a', 'Adult (13+)', t.price], ['kam', 'Kamaʻāina adult · ID at check-in', kamP], ['k', 'Child (3–12)', t.child], ['i', 'Infant (0–2) · lap', 0]].map(([k, l, p]) => `<span>${l}</span><span class="p">${p ? money(p) : 'Free'}</span><span class="stepper"><button type="button" data-act="pos-q" data-k="${k}" data-d="-1" aria-label="Fewer">${icon('minus', 'sm')}</button><b>${pos.q[k]}</b><button type="button" data-act="pos-q" data-k="${k}" data-d="1" aria-label="More">${icon('plus', 'sm')}</button></span>`).join('')}
            </div></div>`}
            <div><div class="lbl" style="margin-bottom:6px">Add-ons</div>
              <label class="toggle-row"><span class="tx"><b>Waikiki hotel pickup</b><span>$20 per guest · pickup 45 min before departure</span></span><input type="checkbox" class="cb" data-act="pos-add" data-k="pickup"${pos.add.pickup ? ' checked' : ''}></label>
              <label class="toggle-row"><span class="tx"><b>Photo package</b><span>$35 per booking · all photos from the trip</span></span><input type="checkbox" class="cb" data-act="pos-add" data-k="photo"${pos.add.photo ? ' checked' : ''}></label>
            </div>
            ${MK.field('Checkout questions for this tour', `<div class="fgrid">${D.tx(t).questions.filter((q) => q.per === 'booking').slice(0, 2).map((q) => `<div class="field"><label style="font-weight:500;font-size:12.5px">${esc(q.label)}${q.req ? ' *' : ''}</label>${q.type === 'consent' ? MK.check('Guest agreed', true) : MK.input('', q.label.startsWith('Hotel') ? 'Halekai Waikiki' : '', { ph: q.help || '' })}</div>`).join('')}</div><p class="notice" style="margin-top:6px">Per-guest questions (like ${esc((D.tx(t).questions.find((q) => q.per === 'guest') || { label: 'names' }).label.toLowerCase())}) are sent to the guest with the payment link.</p>`)}
          </div>
        </section>
        <section class="card" style="position:sticky;top:calc(var(--top-h) + 16px)"><div class="card-h"><h2>Order</h2>${pos.tm ? pill(`Seats held 15:00`, 'warn') : ''}</div>
          <div class="card-b stack">
            <div class="field"><label>Customer</label>
              ${c ? `<div class="row" style="flex-wrap:nowrap;padding:10px;border:1px solid var(--line);border-radius:10px">${MK.av(c.name, 'sm')}<span class="grow" style="line-height:1.3"><b style="font-weight:600">${esc(c.name)}</b><span class="sub muted" style="display:block;font-size:12.5px">${esc(c.email)} · ${esc(c.phone)}</span></span>${btn('', { size: 'sm', kind: 'ghost', icon: 'x', act: 'pos-cust-clear', title: 'Change customer' })}</div>`
                : `<div class="search" style="max-width:none">${icon('search', 'sm')}<input class="in" placeholder="Name, email or phone"></div><div class="row tight">${D.customers.slice(0, 3).map((x) => `<button type="button" class="chip" data-act="pos-cust" data-v="${x.id}">${esc(x.name)}</button>`).join('')}${btn('New', { size: 'sm', icon: 'plus', act: 'customer', data: { id: 'new' } })}</div>`}
            </div>
            <div class="sum">
              <div><span><b style="font-weight:600">${esc(t.name)}</b><br><span class="muted">${MK.fmtDay(date)} · ${pos.tm ? MK.time12(pos.tm) : 'no time picked'}</span></span></div>
              ${lines.map(([l, p, q]) => `<div><span>${q} × ${l}</span><span>${money(p * q)}</span></div>`).join('')}
              ${pos.add.pickup ? `<div><span>Hotel pickup × ${guests - pos.q.i}</span><span>${money(20 * (guests - pos.q.i))}</span></div>` : ''}
              ${pos.add.photo ? `<div><span>Photo package</span><span>${money(35)}</span></div>` : ''}
              ${fees ? `<div class="muted"><span>Harbor fee</span><span>${money(fees, true)}</span></div>` : ''}
              <div class="muted"><span>Hawaii GET 4.712%</span><span>${money(tax, true)}</span></div>
              <div class="tot"><span>Total</span><span>${money(total, true)}</span></div>
            </div>
            <div class="stack sm">
              ${[['link', 'Send payment link', 'Text + email · seats held for 15 min, then released'], ['card', 'Charge card now', 'Card read back by phone through Stripe (MOTO)'], ['cash', 'Cash or check at the desk', 'Marks the order paid'], ['later', 'Reserve, pay on arrival', 'Needs manager approval']].map(([k, l, s]) => `<label class="opt ${pos.pay === k ? 'on' : ''}"><input type="radio" name="pay" data-act="pos-pay" data-v="${k}"${pos.pay === k ? ' checked' : ''}><span><b>${l}</b><span>${s}</span></span></label>`).join('')}
            </div>
            ${btn(pos.pay === 'link' ? `Send link · ${money(total, true)}` : pos.pay === 'card' ? `Charge ${money(total, true)}` : pos.pay === 'cash' ? `Take cash · ${money(total, true)}` : 'Reserve seats', { kind: 'primary', size: 'lg', cls: 'block', act: 'pos-go', disabled: !pos.tm || !c || guests === 0 })}
          </div></section>
      </div>`;
    },
    mount() {
      const q = document.getElementById('pos-q');
      q && q.addEventListener('input', () => { pos.q2 = q.value; document.querySelectorAll('#pos-list .pos-tour').forEach((b) => (b.style.display = b.dataset.n.includes(q.value.toLowerCase()) ? '' : 'none')); });
      if (pos.q2) q.dispatchEvent(new Event('input'));
    }
  };
  /* turn the POS cart into a real order in the sample data */
  const posOrder = (status, method) => {
    const { t, guests } = posCalc(); const c = D.cust(pos.cust);
    const id = String(D.nextOrder++); D.orderCount++;
    const add = [...(pos.add.pickup ? [['Waikiki hotel pickup', 20, guests - pos.q.i]] : []), ...(pos.add.photo ? [['Photo package', 35, 1]] : [])];
    const line = t.unit ? { t: t.id, d: pos.day, tm: pos.tm, a: 1, k: 0, add } : { t: t.id, d: pos.day, tm: pos.tm, a: pos.q.a + pos.q.kam, kq: pos.q.kam, k: pos.q.k, i: pos.q.i, add };
    const o = { id, c: c.id, ago: 0, ch: 'Phone', rep: 'Tina Alvarez', status, method, lines: [line] };
    D.orders.unshift(o);
    D.bookings.unshift({ real: true, id: `${id}-1`, order: id, c: c.id, name: c.name, party: guests, a: line.a, k: line.k, kq: line.kq, ch: 'Phone', rep: 'Tina Alvarez', note: '', phone: c.phone, inn: false, off: pos.day, ago: 0, t, tm: pos.tm, date: MK.addDays(MK.today, pos.day), status: status === 'Awaiting payment' ? 'Pending payment' : 'Confirmed' });
    return o;
  };
  Object.assign(MK.A, {
    'pos-tour': (el) => { pos.tour = el.dataset.v; pos.tm = null; MK.render(); },
    'pos-cat': (el) => { pos.cat = el.dataset.v; MK.render(); },
    'pos-day': (el) => { pos.day = +el.dataset.v; MK.render(); },
    'pos-tm': (el) => { pos.tm = el.dataset.v; MK.render(); },
    'pos-q': (el) => { const k = el.dataset.k; pos.q[k] = Math.max(0, Math.min(20, pos.q[k] + +el.dataset.d)); MK.render(); },
    'pos-add': (el) => { pos.add[el.dataset.k] = el.checked ? 1 : 0; MK.render(); },
    'pos-pay': (el) => { pos.pay = el.dataset.v; MK.render(); },
    'pos-cust': (el) => { pos.cust = el.dataset.v; MK.render(); },
    'pos-cust-clear': () => { pos.cust = null; MK.render(); },
    paylinks: () => {
      const open = D.orders.filter((o) => o.status === 'Awaiting payment');
      MK.modal('Payment links', `<p class="muted">Links sent from point of sale. Seats stay held for 15 minutes, then go back on sale; the link itself works for 24 hours if seats are still free.</p>
        <div class="card">${open.map((o) => { const c = D.cust(o.c); return `<div class="item-row">${MK.av(c.name, 'sm')}<span class="grow"><b>#${o.id} · ${esc(c.name)}</b><span class="sub">${esc(D.tour(o.lines[0].t).name)} · sent ${MK.rel(o.ago)} by ${esc(o.rep)} · ${o.ago < 15 ? 'seats held' : 'opened, seats released'}</span></span><b class="num">${money(D.totals(o).total, true)}</b>${btn('Resend', { size: 'sm', act: 'toast', data: { msg: `Link resent to ${c.phone}` } })}</div>`; }).join('')}
          <div class="item-row" style="opacity:.6"><span class="av sm" style="--avc:#55606e">MS</span><span class="grow"><b>#4561 · Mateo Silva</b><span class="sub">Expired yesterday · never opened</span></span><b class="num">${money(298.12, true)}</b>${pill('Expired', 'mute')}</div></div>`,
        `${btn('Close', { act: 'close' })}`, { wide: true });
    },
    'pos-go': () => {
      const c = D.cust(pos.cust); const { t, total } = posCalc();
      if (pos.pay === 'card') {
        MK.modal('Charge card', `<div class="row between"><span>${MK.av(c.name, 'sm')} <b style="font-weight:600;margin-left:6px">${esc(c.name)}</b></span><b class="num" style="font:700 22px var(--display)">${money(total, true)}</b></div>
          <div class="stack sm" style="border:1px solid var(--line-2);border-radius:12px;padding:14px"><div class="row between"><span class="lbl">Card details</span><span class="muted" style="font-size:12px">${icon('lock', 'sm')} Secured by Stripe</span></div>
            ${MK.input('cc-n', '', { ph: '1234 1234 1234 1234', attrs: ' inputmode="numeric" autocomplete="off"' })}<div class="fgrid">${MK.input('cc-e', '', { ph: 'MM / YY' })}${MK.input('cc-c', '', { ph: 'CVC' })}</div>${MK.input('cc-z', '96815', { ph: 'Billing ZIP' })}</div>
          ${MK.toggleRow('cc-save', 'Save card for this customer', 'For balances, add-ons and no-show fees. The guest agreed verbally.', false)}
          <p class="notice">Mockup: this is where Stripe’s secure card field loads. Card numbers never touch Makana’s servers.</p><div class="prog" id="cc-prog" hidden><i></i></div>`,
          `${btn('Cancel', { act: 'close' })}${btn(`Charge ${money(total, true)}`, { kind: 'primary', icon: 'card', act: 'pos-charge' })}`);
        return;
      }
      if (pos.pay === 'cash') {
        MK.modal('Take cash or check', `<div class="sumbox"><span class="notice">Amount due</span><span class="big num">${money(total, true)}</span></div>
          <div class="fgrid">${MK.field('Cash received', `<div class="affix"><span>$</span>${MK.input('cash-in', Math.ceil(total / 20) * 20)}</div>`)}${MK.field('Change due', `<div class="in" id="cash-ch" style="display:flex;align-items:center;font-weight:700">${money(Math.ceil(total / 20) * 20 - total, true)}</div>`)}${MK.field('Paid with', MK.select('cash-k', ['Cash', 'Check', 'Traveler’s check'], 'Cash'), '', 'full')}</div>
          ${MK.toggleRow('cash-r', 'Print a receipt', 'Uses the desk printer', true)}`,
          `${btn('Cancel', { act: 'close' })}${btn('Mark paid', { kind: 'primary', icon: 'check', act: 'pos-cash' })}`);
        const i = document.getElementById('cash-in'); i.addEventListener('input', () => (document.getElementById('cash-ch').textContent = money(Math.max(0, (+i.value || 0) - total), true)));
        return;
      }
      if (pos.pay === 'later') {
        MK.modal('Reserve without payment', `${MK.callout('Seats are held until a manager approves. Unpaid reservations are released 24 hours before departure.', 'warn', 'clock')}
          ${MK.field('Ask', MK.select('rv-m', ['Marcus Bell (Admin)', 'Leilani Kahale (Owner)'], 'Marcus Bell (Admin)'))}${MK.field('Reason', MK.ta('rv-r', 'Repeat guest, paying at the dock in cash.', { h: 70 }))}`,
          `${btn('Cancel', { act: 'close' })}${btn('Request approval', { kind: 'primary', act: 'pos-reserve' })}`);
        return;
      }
      const o = posOrder('Awaiting payment', 'Payment link');
      MK.modal('Payment link sent', `
        <div class="row" style="flex-wrap:nowrap">${MK.av(c.name)}<div class="grow"><b style="font-weight:600">${esc(c.name)}</b><div class="muted" style="font-size:13px">${esc(c.phone)} · ${esc(c.email)}</div></div><b class="num" style="font:700 20px var(--display)">${money(total, true)}</b></div>
        <div class="copy-box row" style="flex-wrap:nowrap;border:1px solid var(--line);border-radius:10px;padding:8px 8px 8px 12px" data-copy="https://pay.kaioceanhawaii.com/l/7Hq2Xk"><code style="flex:1">pay.kaioceanhawaii.com/l/7Hq2Xk</code>${btn('Copy', { size: 'sm', act: 'copy', icon: 'copy' })}</div>
        <div class="steps" id="pl-steps">${[['Link created', `Order #${o.id} · ${esc(t.name)}`], ['Sent by text and email', 'Delivered to both'], ['Opened by guest', 'Waiting…'], ['Paid', 'Booking confirmed and tickets emailed']].map(([a, b], i) => `<div class="step ${i < 2 ? 'done' : i === 2 ? 'doing' : ''}"><span class="b">${i < 2 ? icon('check', 'sm') : i + 1}</span><span class="x"><b>${a}</b><span>${b}</span></span></div>`).join('')}</div>
        <p class="muted" style="font-size:13px">Seats stay held for 15 minutes. If the guest doesn’t pay, they’re released and the link expires after 24 hours.</p>`,
        `${btn('Resend', { icon: 'refresh', act: 'toast', data: { msg: 'Link resent by text and email' } })}${btn('View order', { href: `#order-${o.id}` })}${btn('Done', { kind: 'primary', act: 'close' })}`);
      const steps = () => document.querySelectorAll('#pl-steps .step');
      const t1 = setTimeout(() => { const s = steps(); if (!s.length) return; s[2].className = 'step done'; s[2].querySelector('.b').innerHTML = icon('check', 'sm'); s[2].querySelector('.x span').textContent = 'Opened on iPhone · just now'; s[3].className = 'step doing'; }, 2200);
      const t2 = setTimeout(() => { const s = steps(); o.status = 'Paid'; o.method = 'Card via payment link'; D.booking(`${o.id}-1`).status = 'Confirmed'; if (!s.length) return; s[3].className = 'step done'; s[3].querySelector('.b').innerHTML = icon('check', 'sm'); MK.toast(`${esc(c.name)} paid ${money(total, true)}`); }, 4800);
      MK.cleanup.push(() => { clearTimeout(t1); clearTimeout(t2); });
    },
    'pos-charge': (el) => {
      const p = document.getElementById('cc-prog'); p.hidden = false; el.disabled = true; let v = 0;
      const iv = setInterval(() => { v += 34; p.firstElementChild.style.width = Math.min(100, v) + '%'; if (v >= 100) { clearInterval(iv); const o = posOrder('Paid', 'Card (MOTO)'); MK.closeLayer(); posDone(o); } }, 260);
    },
    'pos-cash': () => { const o = posOrder('Paid', document.getElementById('cash-k').value); MK.closeLayer(); posDone(o); },
    'pos-reserve': () => { const o = posOrder('Awaiting payment', 'Pay on arrival'); MK.closeLayer(); MK.toast(`Seats reserved on #${o.id} · approval request sent to Marcus`); }
  });
  const posDone = (o) => MK.modal('Booking confirmed', `<div style="display:grid;justify-items:center;gap:8px;text-align:center"><span class="ico-tile t-ok" style="width:52px;height:52px">${icon('okc', 'lg')}</span><h3>Order #${o.id} is paid</h3><p class="muted">${esc(D.cust(o.c).name)} · ${esc(D.tour(o.lines[0].t).name)} · ${MK.fmtDay(MK.addDays(MK.today, o.lines[0].d))} ${MK.time12(o.lines[0].tm)}</p><p class="muted">Tickets and the receipt were emailed and texted.</p></div>`, `${btn('New booking', { act: 'pos-reset' })}${btn('View order', { kind: 'primary', href: `#order-${o.id}` })}`);
  MK.A['pos-reset'] = () => { MK.closeLayer(); pos.cust = null; pos.q = { a: 2, k: 0, i: 0, kam: 0 }; MK.render(); };

  /* ---------------- Orders ---------------- */
  const CHF = [['all', 'All channels', () => true], ['web', 'All websites', (o) => o.ch === 'Website'], ...D.sites.map((x) => [x.id, `Website · ${x.domain}`, (o) => o.ch === 'Website' && o.site === x.id]), ['phone', 'Phone (POS)', (o) => o.ch === 'Phone'], ['res', 'Resellers', (o) => o.ch === 'Reseller'], ['embed', 'Partner embeds', (o) => o.ch === 'Embed']];
  const chSelect = (key) => `<select class="sel" data-ui="${key}" aria-label="Channel" style="width:auto;height:36px">${CHF.map(([k, l]) => `<option value="${k}"${(MK.ui[key] || 'all') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  R.orders = {
    title: 'Orders',
    render() {
      const f = MK.ui.of || 'all';
      const by = { all: () => true, attn: (o) => ['Awaiting payment', 'Deposit paid'].includes(o.status), paid: (o) => o.status === 'Paid', ref: (o) => /efund|Cancel/.test(o.status) };
      const chf = (CHF.find((x) => x[0] === (MK.ui.och || 'all')) || CHF[0])[2];
      const rows = D.orders.filter(by[f]).filter(chf);
      const cnt = (k) => D.orders.filter(by[k]).length;
      return `${ph('Orders', 'Every sale from your websites, embeds, resellers and phone. An order holds one or more bookings plus the payment.', `${btn('Export', { icon: 'download', act: 'export', data: { what: 'orders' } })}${btn('New order', { icon: 'plus', kind: 'primary', href: '#pos' })}`)}
      <section class="card">
        ${MK.tabs('of', [['all', 'All', cnt('all')], ['attn', 'Needs attention', cnt('attn')], ['paid', 'Paid', cnt('paid')], ['ref', 'Refunded or cancelled', cnt('ref')]], f).replace('class="tabs"', 'class="tabs" style="padding:0 8px;margin:0"')}
        <div class="toolbar"><div class="search">${icon('search', 'sm')}<input class="in" id="o-q" placeholder="Order number, customer, tour or website"></div>${chSelect('och')}<button class="chip" type="button" data-act="range" data-key="orange">${icon('calendar', 'sm')}${esc(MK.ui.orange || 'Last 30 days')}${icon('chevd', 'sm')}</button></div>
        ${MK.table([
          { l: 'Order', f: (o) => `<b>#${o.id}</b><span class="sub">${o.lines.length} booking${o.lines.length > 1 ? 's' : ''}</span>`, s: (o) => +o.id, d: 1 },
          { l: 'Created', dt: 1, f: (o) => `<span class="nowrap">${MK.stamp(o.ago)}</span><span class="sub">${MK.rel(o.ago)}</span>`, s: (o) => -o.ago },
          { l: 'Customer', f: (o) => `<span class="who-cell">${MK.av(D.cust(o.c).name, 'sm')}<span><b>${esc(D.cust(o.c).name)}</b></span></span>`, s: (o) => D.cust(o.c).name },
          { l: 'Booking date', dt: 1, f: (o) => { const l = o.lines[0]; return `${esc(D.tour(l.t).name)}${o.lines.length > 1 ? ` <span class="muted">+${o.lines.length - 1}</span>` : ''}<span class="sub">${MK.fmtDay(MK.addDays(MK.today, l.d))} · ${MK.time12(l.tm)}</span>`; }, s: (o) => Math.min(...o.lines.map((l) => tripTs(l.d, l.tm))) },
          { l: 'Channel', f: (o) => D.chCell(o), s: (o) => D.chLabel(o) },
          { l: 'Payment', f: (o) => `${pill(o.status, D.statusTone[o.status])}<span class="sub">${esc(o.method)}</span>`, s: (o) => o.status },
          { l: 'Total', r: 1, f: (o) => `<b>${money(D.totals(o).total, true)}</b>`, s: (o) => D.totals(o).total }
        ], rows, { id: 'orders', href: (o) => `#order-${o.id}`, sort: [1, 'desc'] })}
        ${rows.length ? '' : MK.empty('receipt', 'No orders match', 'Try another channel or tab.')}
        <div class="card-f"><span class="muted" style="font-size:13px">Showing ${rows.length} of ${MK.n(D.orderCount)} orders · numbers count up from #1001</span><span class="spacer"></span>${btn('', { size: 'sm', icon: 'chevl', title: 'Previous page', disabled: true })}${btn('', { size: 'sm', icon: 'chevr', title: 'Next page', act: 'toast', data: { msg: 'Page 2 loads the next 50 orders' } })}</div>
      </section>`;
    },
    mount() {
      const q = document.getElementById('o-q');
      q.addEventListener('input', () => { const v = q.value.toLowerCase(); document.querySelectorAll('.tbl tbody tr').forEach((tr) => (tr.style.display = tr.textContent.toLowerCase().includes(v) ? '' : 'none')); });
    }
  };

  /* ---------------- Order detail ---------------- */
  R.order = {
    param: true, nav: 'orders',
    title: (id) => `Order #${id}`,
    crumbs: (id) => [['#orders', 'Orders'], [null, `#${id}`]],
    render(id) {
      const o = D.order(id) || D.orders[0]; const c = D.cust(o.c); const t = D.totals(o);
      const created = new Date(Date.now() - o.ago * 6e4);
      const at = (mins) => clock(new Date(created.getTime() + mins * 6e4));
      const timeline = [
        ['plus', `Order placed · ${esc(D.chLabel(o))}`, at(0)],
        ...(o.status === 'Awaiting payment' ? [['link', 'Payment link sent by text and email', at(1)], ['eye', 'Link opened on iPhone', at(4)]] : [['card', `Payment of ${money(o.status === 'Deposit paid' ? t.paid : t.total, true)} succeeded · ${esc(o.method)}`, at(1)], ['mail', 'Booking confirmation emailed', at(1)]]),
        ...(o.status === 'Refunded' ? [['xc', `Session cancelled for weather · full refund ${money(t.total, true)}`, 'Yesterday']] : []),
        ...(o.status === 'Partially refunded' ? [['undo', `Refunded 1 child ticket · ${money(t.total - t.paid, true)}`, 'Yesterday']] : []),
        ...(o.status === 'Paid' && o.lines[0].d >= 0 ? [['clock', 'Reminder scheduled 24 h before departure', 'Scheduled']] : []),
        ...(o.notes || []).map((n) => ['edit', `${esc(D.me.name)}: ${esc(n)}`, 'Just now'])
      ];
      const bks = D.bookingsOf(o.id);
      const src = o.ch === 'Website' ? D.site(o.site) : null;
      return `
      <div class="ph"><div class="t"><div class="row tight" style="margin-bottom:6px">${pill(o.status, D.statusTone[o.status])}${pill(D.chLabel(o), 'mute', true)}</div><h1>Order #${o.id}</h1><p>${MK.fmtDate(created, { weekday: 'long', month: 'long', day: 'numeric' })} at ${at(0)} · ${t.guests} guests · ${esc(o.method)}</p></div>
        <div class="row">${btn('Resend tickets', { icon: 'send', act: 'resend', data: { id: o.id } })}${o.status === 'Awaiting payment' ? btn('Resend payment link', { icon: 'link', kind: 'primary', act: 'toast', data: { msg: `Payment link resent to ${c.phone}` } }) : btn('Refund', { icon: 'undo', act: 'refund', data: { id: o.id } })}${btn('', { icon: 'more', act: 'order-more', data: { id: o.id }, title: 'More actions' })}</div></div>
      <div class="grid g-main">
        <div class="stack">
          ${o.lines.map((l, li) => { const tour = D.tour(l.t); const d = MK.addDays(MK.today, l.d); const b = bks[li] || {}; const bid = `${o.id}-${li + 1}`; return `<section class="card"><div class="card-b"><div class="row" style="flex-wrap:nowrap;align-items:flex-start"><span class="thumb s64">${MK.scene(tour.scene)}</span><div class="grow"><div class="row between"><a href="#booking-${bid}"><h3>${esc(tour.name)}</h3></a>${pill(b.status || 'Confirmed', D.bookTone[b.status] || 'info')}</div>
            <p class="muted" style="margin-top:2px"><a href="#booking-${bid}" style="text-decoration:underline">Booking #${bid}</a> · ${MK.fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' })} · ${MK.time12(l.tm)} · ${esc(tour.loc)}</p>
            <div class="row tight" style="margin-top:10px">${tour.unit ? '<span class="tag">Private boat, up to 6</span>' : ''}${l.a - (l.kq || 0) && !l.kam ? `<span class="tag">${l.a - (l.kq || 0)} × Adult</span>` : ''}${l.kam ? `<span class="tag">${l.a} × Kamaʻāina adult</span>` : ''}${l.kq ? `<span class="tag">${l.kq} × Kamaʻāina adult</span>` : ''}${l.k ? `<span class="tag">${l.k} × Child</span>` : ''}${l.i ? `<span class="tag">${l.i} × Infant</span>` : ''}${(l.add || []).map(([n, , q]) => `<span class="tag">${q} × ${esc(n)}</span>`).join('')}${tour.source === 'resale' ? `<span class="tag">Supplier ref KRC-88213 · confirmed</span>` : ''}</div>
          </div></div></div>
          <div class="card-f">${btn('View booking', { size: 'sm', icon: 'ticket', href: `#booking-${bid}` })}${btn('Reschedule', { size: 'sm', icon: 'calendar', act: 'reschedule', data: { id: bid } })}${btn('Edit guests', { size: 'sm', icon: 'users', act: 'edit-guests', data: { id: bid } })}${btn('Tickets', { size: 'sm', icon: 'qr', act: 'tickets', data: { id: bid } })}<span class="spacer"></span>${b.status === 'Cancelled' ? '' : btn('Cancel booking', { size: 'sm', kind: 'ghost danger', act: 'cancel-booking', data: { id: bid } })}</div></section>`; }).join('')}
          ${card('Payment', `<div class="sum">
            <div><span>Tickets</span><span>${money(t.sub, true)}</span></div>${t.add ? `<div><span>Add-ons</span><span>${money(t.add, true)}</span></div>` : ''}${t.fees ? `<div><span>Harbor fee</span><span>${money(t.fees, true)}</span></div>` : ''}
            <div><span>Hawaii GET 4.712%</span><span>${money(t.tax, true)}</span></div>
            <div class="tot"><span>Total</span><span>${money(t.total, true)}</span></div>
            <div><span>Paid</span><span>${money(t.paid, true)}</span></div>
            <div style="font-weight:600"><span>${t.total - t.paid > 0.005 && !/efund|Cancel/.test(o.status) ? 'Balance due' : o.status === 'Paid' ? 'Balance' : 'Refunded'}</span><span>${money(/efund/.test(o.status) ? t.total - t.paid : Math.max(0, t.total - t.paid), true)}</span></div></div>
            ${o.status === 'Deposit paid' ? MK.callout(`<b>25% deposit taken.</b> The balance of ${money(t.total - t.paid, true)} is charged automatically 7 days before the charter.`, 'info') : ''}
            <p class="muted" style="font-size:12.5px;margin-top:12px">Stripe payment ${o.status === 'Awaiting payment' ? 'pending' : 'pi_3QfK2a' + o.id} · Makana fee and Stripe processing are shown in payouts.</p>`)}
          ${card('Timeline', `<div class="steps">${timeline.map(([ic, l, w]) => `<div class="step done"><span class="b" style="background:var(--panel-2);border-color:var(--line-2);color:var(--ink-2)">${icon(ic, 'sm')}</span><span class="x"><b style="font-weight:500">${l}</b><span>${w}</span></span></div>`).join('')}</div>
            <form class="row" style="margin-top:14px;flex-wrap:nowrap" data-note="${o.id}"><input class="in" id="o-note" placeholder="Add a note for your team"><button class="btn" type="submit">Add</button></form>`)}
        </div>
        <div class="stack">
          ${card('Customer', `<button type="button" class="who-cell" data-act="customer" data-id="${c.id}" style="border:0;background:none;padding:0;text-align:left">${MK.av(c.name)}<span><b>${esc(c.name)}</b><span>${c.orders} order${c.orders > 1 ? 's' : ''} · ${money(c.ltv)} lifetime</span></span></button>
            <dl class="dl" style="margin-top:14px"><dt>Email</dt><dd>${esc(c.email)}</dd><dt>Mobile</dt><dd class="nowrap">${esc(c.phone)}</dd></dl>`, { actions: btn('', { size: 'sm', kind: 'ghost', icon: 'sms', title: 'Message customer', act: 'message', data: { name: c.name, phone: c.phone, email: c.email } }) })}
          ${card('Channel', `<dl class="dl"><dt>Channel</dt><dd>${esc(D.chType(o))}</dd>
            ${src ? `<dt>Website</dt><dd><a href="#site-${src.id}" style="text-decoration:underline">${esc(src.domain)}</a></dd><dt>Landing page</dt><dd><code>${esc(o.landing || '/')}</code></dd><dt>Source</dt><dd>${esc(o.utm || 'Direct')}</dd><dt>Device</dt><dd>iPhone · Safari</dd>` : ''}
            ${o.ch === 'Phone' ? `<dt>Sold by</dt><dd>${esc(o.rep)}</dd><dt>Line</dt><dd>Main line · (808) 555-0110</dd>` : ''}
            ${o.ch === 'Reseller' ? `<dt>Reseller</dt><dd>${esc(o.partner)}</dd><dt>Commission</dt><dd>15% · settled weekly</dd><dt>Voucher</dt><dd><code>AC-${o.id}</code></dd>` : ''}
            ${o.ch === 'Embed' ? `<dt>Partner</dt><dd>${esc(o.partner)}</dd><dt>Page</dt><dd><code>halekaihotel.example/activities</code></dd><dt>Commission</dt><dd>10%</dd>` : ''}</dl>`)}
          ${o.reason ? MK.callout(`<b>Reason:</b> ${esc(o.reason)}`, 'warn', 'info') : ''}
        </div>
      </div>`;
    },
    mount(el, id) {
      const f = document.querySelector('form[data-note]');
      f && f.addEventListener('submit', (e) => { e.preventDefault(); const v = document.getElementById('o-note').value.trim(); if (!v) return; const o = D.order(f.dataset.note); (o.notes ||= []).push(v); MK.render(); MK.toast('Note added'); });
    }
  };
  MK.A['order-more'] = (el) => {
    const id = el.dataset.id; const o = D.order(id);
    MK.pop(el, pop([
      { ic: 'printer', l: 'Print receipt', act: 'receipt', data: { id } },
      { ic: 'mail', l: 'Email receipt', act: 'email-receipt', data: { id } },
      { ic: 'download', l: 'Download invoice (PDF)', act: 'toast', data: { msg: `invoice-${id}.pdf downloaded` } },
      '-',
      { ic: 'plus', l: 'Add a booking to this order', act: 'order-add', data: { id } },
      { ic: 'copy', l: 'Duplicate as a new phone order', act: 'order-dup', data: { id } },
      { ic: 'tag', l: 'Edit tags', act: 'order-tags', data: { id } },
      { ic: 'out', l: 'View payment in Stripe', act: 'toast', data: { msg: 'Opens the payment in your Stripe dashboard' } },
      { ic: 'link', l: 'Copy link to this order', act: 'copy-link', data: { v: `https://app.makanamarketing.com/orders/${id}` } },
      '-',
      { ic: 'archive', l: 'Archive order', act: 'order-archive', data: { id } },
      ...(/Cancel|Refunded/.test(o.status) ? [] : [{ ic: 'ban', l: 'Cancel order…', act: 'order-cancel', data: { id }, danger: true }])
    ]));
  };
  MK.A['copy-link'] = (el) => { try { navigator.clipboard.writeText(el.dataset.v).then(() => MK.toast('Link copied'), () => MK.toast(el.dataset.v, 'link')); } catch (e) { MK.toast(el.dataset.v, 'link'); } };
  MK.A.receipt = (el) => {
    const o = D.order(el.dataset.id); const t = D.totals(o); const c = D.cust(o.c);
    MK.modal(`Receipt #${o.id}`, `<div class="receipt"><div style="text-align:center;margin-bottom:10px"><b style="font:800 16px var(--display)">${esc(D.account.name)}</b><div style="color:#6b6b74">1125 Ala Moana Blvd, Honolulu · GET GE-012-345-6789-01</div></div>
      <div class="r-row"><span>Order #${o.id}</span><span>${MK.stamp(o.ago)}</span></div><div class="r-row"><span>${esc(c.name)}</span><span>${esc(o.method)}</span></div><hr>
      ${o.lines.map((l) => `<div class="r-row"><b>${esc(D.tour(l.t).name)}</b></div><div class="r-row" style="color:#6b6b74"><span>${MK.fmtDay(MK.addDays(MK.today, l.d))} · ${MK.time12(l.tm)}</span><span>${l.a + l.k + (l.i || 0)} guests</span></div>`).join('')}<hr>
      <div class="r-row"><span>Tickets</span><span>${money(t.sub, true)}</span></div>${t.add ? `<div class="r-row"><span>Add-ons</span><span>${money(t.add, true)}</span></div>` : ''}${t.fees ? `<div class="r-row"><span>Harbor fee</span><span>${money(t.fees, true)}</span></div>` : ''}<div class="r-row"><span>Hawaii GET 4.712%</span><span>${money(t.tax, true)}</span></div><hr>
      <div class="r-row" style="font-weight:700;font-size:15px"><span>Total</span><span>${money(t.total, true)}</span></div><div class="r-row"><span>Paid</span><span>${money(t.paid, true)}</span></div>
      <p style="text-align:center;color:#6b6b74;margin-top:14px">Mahalo! Manage your booking at kaioceanhawaii.com/b/${o.id}</p></div>`,
      `${btn('Close', { act: 'close' })}${btn('Download PDF', { icon: 'download', act: 'toast', data: { msg: `receipt-${o.id}.pdf downloaded` } })}${btn('Print', { kind: 'primary', icon: 'printer', act: 'done', data: { msg: 'Sent to the printer' } })}`);
  };
  MK.A['email-receipt'] = (el) => { const o = D.order(el.dataset.id); const c = D.cust(o.c); MK.modal(`Email receipt #${o.id}`, `${MK.field('To', MK.input('er-to', c.email))}${MK.field('Copy to', MK.input('er-cc', '', { ph: 'Optional, e.g. an assistant or accountant' }))}${MK.field('Note', MK.ta('er-n', '', { ph: 'Added above the receipt', h: 70 }))}`, `${btn('Cancel', { act: 'close' })}${btn('Send receipt', { kind: 'primary', icon: 'send', act: 'done', data: { msg: `Receipt emailed to ${c.email}` } })}`); };
  MK.A['order-add'] = (el) => { const o = D.order(el.dataset.id); pos.cust = o.c; MK.go('#pos', () => { MK.render(); MK.toast(`New bookings will be added to order #${o.id}`, 'plus'); }); };
  MK.A['order-dup'] = (el) => { const o = D.order(el.dataset.id); const l = o.lines[0]; Object.assign(pos, { cust: o.c, tour: l.t, tm: null, day: Math.max(1, l.d), q: { a: l.kam ? 0 : l.a - (l.kq || 0), kam: l.kam ? l.a : l.kq || 0, k: l.k, i: l.i || 0 } }); MK.go('#pos', () => { MK.render(); MK.toast(`Copied #${o.id} into point of sale · pick a new date`, 'copy'); }); };
  MK.A['order-tags'] = (el) => MK.modal(`Tags on #${el.dataset.id}`, `<div class="chips-x">${['VIP', 'Anniversary'].map((x) => `<span class="chip">${x}<button type="button" aria-label="Remove">${icon('x', 'sm')}</button></span>`).join('')}</div>${MK.field('Add tag', MK.input('ot', '', { ph: 'Type and press Enter' }))}<div class="row tight"><span class="notice">Suggestions:</span>${['Repeat', 'Kamaʻāina', 'Group', 'Media', 'Needs follow-up'].map((x) => `<button type="button" class="chip">${x}</button>`).join('')}</div>`, `${btn('Cancel', { act: 'close' })}${btn('Save tags', { kind: 'primary', act: 'done', data: { msg: 'Tags saved' } })}`);
  MK.A['order-archive'] = (el) => MK.confirm(`Archive order #${el.dataset.id}?`, '<p>Archived orders leave the main list but stay in reports and search. You can unarchive any time.</p>', 'Archive', () => MK.toast(`Order #${el.dataset.id} archived`, 'archive'));
  MK.A['order-cancel'] = (el) => {
    const o = D.order(el.dataset.id); const t = D.totals(o);
    MK.modal(`Cancel order #${o.id}`, `${MK.callout(`All ${o.lines.length} booking${o.lines.length > 1 ? 's' : ''} in this order will be cancelled and the seats go back on sale on every channel.`, 'warn', 'alert')}
      <div class="stack sm">${[['policy', `Refund per policy · ${money(t.paid, true)}`, 'More than 24 hours before departure: full refund'], ['full', `Full refund · ${money(t.paid, true)}`, 'Overrides the policy'], ['credit', `Gift card credit · ${money(t.paid, true)}`, 'Guest keeps the value to use later'], ['none', 'No refund', 'Keeps the payment']].map(([k, l, s], i) => `<label class="opt ${i === 0 ? 'on' : ''}"><input type="radio" name="oc"${i === 0 ? ' checked' : ''}><span><b>${l}</b><span>${s}</span></span></label>`).join('')}</div>
      ${MK.field('Reason', MK.select('oc-r', ['Customer request', 'Weather', 'Operational issue', 'Duplicate order', 'Fraud', 'Other'], 'Customer request'))}${MK.toggleRow('oc-n', 'Email the customer', 'Uses the Cancellation template', true)}`,
      `${btn('Keep order', { act: 'close' })}${btn('Cancel order', { kind: 'primary danger-solid', act: 'order-cancel-go', data: { id: o.id } })}`);
  };
  MK.A['order-cancel-go'] = (el) => { const o = D.order(el.dataset.id); o.status = 'Cancelled'; D.bookingsOf(o.id).forEach((b) => (b.status = 'Cancelled')); MK.closeLayer(); MK.render(); MK.toast(`Order #${o.id} cancelled · refund sent to Stripe`); };
  MK.A.resend = (el) => { const o = D.order(el.dataset.id); const c = D.cust(o.c); MK.modal('Resend tickets', `<p class="muted">Sends the confirmation with QR tickets for every booking in #${o.id}.</p>${MK.check(`Email to ${esc(c.email)}`, true)}${MK.check(`Text a link to ${esc(c.phone)}`, true)}${MK.check('Also send each guest their own ticket (where we have their email)', false)}`, `${btn('Cancel', { act: 'close' })}${btn('Send', { kind: 'primary', icon: 'send', act: 'done', data: { msg: 'Tickets resent' } })}`); };
  MK.A.refund = (el) => {
    const o = D.order(el.dataset.id); const t = D.totals(o);
    MK.modal(`Refund #${o.id}`, `${MK.callout('Policy: full refund 24 h or more before departure; 50% between 12 and 24 h; none within 12 h. Weather cancellations are always refunded in full.', 'info')}
      <div class="stack sm">${o.lines.map((l) => `<label class="toggle-row"><span class="tx"><b>${esc(D.tour(l.t).name)}</b><span>${l.a + l.k} guests · ${MK.fmtDay(MK.addDays(MK.today, l.d))}</span></span><input type="checkbox" class="cb" checked></label>`).join('')}</div>
      <div class="fgrid">${MK.field('Amount', `<div class="affix"><span>$</span>${MK.input('rf-amt', t.paid.toFixed(2))}</div>`, `Up to ${money(t.paid, true)}`)}${MK.field('Reason', MK.select('rf-r', ['Weather', 'Customer request', 'Duplicate', 'Operational issue', 'Other'], 'Customer request'))}</div>
      ${MK.toggleRow('rf-seat', 'Release the seats', 'Puts them back on sale on every channel', true)}${MK.toggleRow('rf-mail', 'Email the customer', 'Uses the “Refund issued” template', true)}`,
      `${btn('Cancel', { act: 'close' })}${btn(`Refund ${money(t.paid, true)}`, { kind: 'primary', act: 'refund-go' })}`);
  };
  MK.A['refund-go'] = () => { MK.closeLayer(); MK.toast('Refund sent to Stripe · seats released'); };

  /* booking-level dialogs (used by order detail and booking detail) */
  const guestsOf = (b) => {
    const r = MK.rng(MK.hash('g' + b.id)); const last = b.name.split(' ').slice(-1)[0]; const n = b.t.unit ? 6 : b.party;
    return Array.from({ length: n }, (_, i) => { const kid = !b.t.unit && i >= b.a && i < b.a + b.k; const inf = !b.t.unit && i >= b.a + b.k; const nm = i === 0 ? b.name : kid || inf || r() > 0.4 ? `${D.nameAt(r).split(' ')[0]} ${last}` : D.nameAt(r); return { name: nm, type: inf ? 'Infant' : kid ? 'Child' : i < (b.kq || 0) ? 'Kamaʻāina adult' : 'Adult', kid: kid || inf, waiver: b.off < 0 || r() > 0.18, inn: (b.status === 'Checked in' || b.status === 'Completed') && r() > 0.04, r: r() }; });
  };
  const answer = (q, g, b, r) => {
    const o = q.options || [];
    switch (q.type) {
      case 'select': case 'radio': return o[Math.floor(r * o.length)] || '';
      case 'checks': return r > 0.6 ? o[Math.floor(r * 10) % o.length] : 'None';
      case 'yesno': return g && g.kid ? 'No' : 'Yes';
      case 'weight': return `${g && g.kid ? 55 + Math.round(r * 40) : 120 + Math.round(r * 110)} ${q.unit || 'lb'}`;
      case 'height': return g && g.kid ? `4 ft ${Math.round(r * 11)} in` : `5 ft ${Math.round(r * 11)} in`;
      case 'consent': return 'Agreed';
      case 'phone': return `(808) 555-01${String(10 + Math.floor(r * 89))}`;
      default: return q.label.startsWith('Hotel') ? ['Halekai Waikiki', 'Hilton Hawaiian Village', 'Moana Surfrider', 'Airbnb in Kaimukī'][Math.floor(r * 4)] : q.label.startsWith('Celebrating') ? (b.note === 'Celebrating anniversary' ? 'Our 10th anniversary' : '') : '';
    }
  };
  MK.A['edit-guests'] = (el) => {
    const b = D.booking(el.dataset.id) || D.bookings[0]; const gs = guestsOf(b); const qs = D.tx(b.t).questions;
    MK.modal(`Guests on #${b.id}`, `<div class="stack">${gs.map((g, i) => `<div class="card pad stack sm"><div class="row between"><b>Guest ${i + 1}${i === 0 ? ' · lead' : ''}</b>${MK.select('', ['Adult', 'Kamaʻāina adult', 'Child', 'Infant'], g.type).replace('class="sel"', 'class="sel" style="width:auto;height:34px"')}</div>
      <div class="fgrid">${MK.field('Name', MK.input('', g.name))}${qs.filter((q) => q.per === 'guest').map((q) => MK.field(esc(q.label), q.type === 'select' || q.type === 'radio' ? MK.select('', q.options, answer(q, g, b, g.r)) : MK.input('', answer(q, g, b, g.r)))).join('')}</div></div>`).join('')}
      ${qs.some((q) => q.per === 'booking') ? `<div class="card pad stack sm"><b>For the whole booking</b><div class="fgrid">${qs.filter((q) => q.per === 'booking').map((q) => MK.field(esc(q.label), MK.input('', answer(q, null, b, gs[0].r)))).join('')}</div></div>` : ''}</div>`,
      `${btn('Cancel', { act: 'close' })}${btn('Save guests', { kind: 'primary', act: 'done', data: { msg: 'Guest details saved · manifest updated' } })}`, { wide: true });
  };
  MK.A.reschedule = (el) => {
    const b = D.booking(el.dataset.id) || D.bookings[0];
    const days = Array.from({ length: 10 }, (_, i) => MK.addDays(MK.today, i + 1));
    MK.modal(`Reschedule #${b.id}`, `<p class="muted">${esc(b.t.name)} · now ${MK.fmtDay(b.date)} at ${MK.time12(b.tm)} · ${b.party} guests</p>
      <div><div class="lbl" style="margin-bottom:8px">New date</div><div class="datestrip" id="rs-days">${days.map((d, i) => { const free = D.departures(d).filter((x) => x.t.id === b.t.id).reduce((s, x) => s + x.cap - x.booked, 0); return `<button type="button" class="${i === 1 ? 'on' : ''}" data-i="${i}"${free < b.party ? ' disabled style="opacity:.4"' : ''}><small>${d.toLocaleDateString('en-US', { weekday: 'short' })}</small><b>${d.getDate()}</b><i>${free} left</i></button>`; }).join('')}</div></div>
      <div><div class="lbl" style="margin-bottom:8px">Time</div><div class="timechips">${b.t.times.map((tm, i) => `<button type="button" class="${i === 0 ? 'on' : ''}"><b>${MK.time12(tm)}</b><span>Available</span></button>`).join('')}</div></div>
      ${MK.callout('<b>No price difference.</b> If the new date has a different price, the guest pays or gets back the difference automatically.', 'ok', 'okc')}
      ${MK.toggleRow('rs-n', 'Email new tickets', 'Old tickets stop working', true)}${MK.toggleRow('rs-f', 'Waive the change fee', 'Policy allows one free change', true)}`,
      `${btn('Cancel', { act: 'close' })}${btn('Move booking', { kind: 'primary', act: 'resched-go', data: { id: b.id } })}`);
    document.getElementById('rs-days').addEventListener('click', (e) => { const x = e.target.closest('button'); if (!x || x.disabled) return; document.querySelectorAll('#rs-days button').forEach((y) => y.classList.toggle('on', y === x)); });
  };
  MK.A['resched-go'] = (el) => { const sel = document.querySelector('#rs-days .on'); const d = MK.addDays(MK.today, +sel.dataset.i + 1); MK.closeLayer(); MK.toast(`#${el.dataset.id} moved to ${MK.fmtDay(d)} · new tickets sent`); };
  MK.A.tickets = (el) => {
    const b = D.booking(el.dataset.id) || D.bookings[0]; const gs = guestsOf(b);
    MK.modal(`Tickets · #${b.id}`, `<div class="row" style="align-items:flex-start;gap:20px"><div class="qr">${MK.qr(b.id)}</div><div class="stack sm grow"><b style="font:700 18px var(--display)">${esc(b.t.name)}</b><span class="muted">${MK.fmtDay(b.date)} · ${MK.time12(b.tm)} · check in 30 min early</span><code>KAI-${b.id}</code><span class="notice">One code for the whole party. Crew scan it at check-in, or check guests in by name.</span></div></div>
      <div class="card">${gs.map((g, i) => `<div class="list-row"><span class="grow">${esc(g.name)}<span class="sub" style="display:block">${g.type}</span></span><code class="muted">KAI-${b.id}-${i + 1}</code></div>`).join('')}</div>`,
      `${btn('Close', { act: 'close' })}${btn('Print', { icon: 'printer', act: 'done', data: { msg: 'Tickets sent to the printer' } })}${btn('Send to guest', { kind: 'primary', icon: 'send', act: 'done', data: { msg: 'Tickets sent by email and text' } })}`);
  };
  MK.A['cancel-booking'] = (el) => {
    const b = D.booking(el.dataset.id) || D.bookings[0]; const o = D.order(b.order); const t = D.totals(o);
    const hrs = Math.round((tripTs(b.off, b.tm) - Date.now()) / 36e5);
    const pct = hrs >= 24 ? 1 : hrs >= 12 ? 0.5 : 0;
    const amt = Math.round((t.paid / o.lines.length) * pct * 100) / 100;
    MK.modal(`Cancel booking #${b.id}`, `${MK.callout(`<b>${hrs > 0 ? `${hrs} hours before departure.` : 'This departure has already left.'}</b> Policy refund: ${Math.round(pct * 100)}% · ${money(amt, true)}.`, pct === 1 ? 'ok' : 'warn', 'clock')}
      <div class="stack sm">${[[`Refund per policy · ${money(amt, true)}`, 'Follows the tour’s refund rules'], [`Full refund · ${money(t.paid / o.lines.length, true)}`, 'Overrides the policy and is noted in the audit log'], ['Gift card credit', 'Guest keeps the full value to use later'], ['No refund', '']].map(([l, s], i) => `<label class="opt ${i === 0 ? 'on' : ''}"><input type="radio" name="cb"${i === 0 ? ' checked' : ''}><span><b>${l}</b><span>${s}</span></span></label>`).join('')}</div>
      ${MK.field('Reason', MK.select('cb-r', ['Customer request', 'Weather', 'Illness', 'Operational issue', 'Other'], 'Customer request'))}${MK.toggleRow('cb-s', 'Release the seats', 'Back on sale on every channel right away', true)}${MK.toggleRow('cb-n', 'Notify the guest', 'Email and text', true)}`,
      `${btn('Keep booking', { act: 'close' })}${btn('Cancel booking', { kind: 'primary danger-solid', act: 'cancel-go', data: { id: b.id } })}`);
  };
  MK.A['cancel-go'] = (el) => { const b = D.booking(el.dataset.id); if (b) b.status = 'Cancelled'; MK.closeLayer(); MK.render(); MK.toast(`Booking #${el.dataset.id} cancelled · seats released`); };

  /* ---------------- Booking detail ---------------- */
  R.booking = {
    param: true, nav: 'bookings',
    title: (id) => `Booking #${id}`,
    crumbs: (id) => [['#bookings', 'Bookings'], [null, `#${id}`]],
    render(id) {
      const b = D.booking(id) || D.bookings[0]; const t = b.t; const o = D.order(b.order); const c = D.cust(b.c); const tot = D.totals(o);
      const tx = D.tx(t); const gs = guestsOf(b); const perGuest = tx.questions.filter((q) => q.per === 'guest'); const perBook = tx.questions.filter((q) => q.per === 'booking');
      const dep = D.departures(b.date).find((d) => d.t.id === t.id && d.tm === b.tm);
      const line = o.lines.find((l) => l.t === t.id && l.tm === b.tm) || o.lines[0];
      const pickup = (line.add || []).find((a) => /pickup/i.test(a[0])) || (b.note === 'Needs hotel pickup' ? ['Waikiki hotel pickup', 20, b.party] : null);
      const stop = tx.pickups[MK.hash(b.id) % Math.max(1, tx.pickups.length)];
      const [h, m] = b.tm.split(':').map(Number); const ci = new Date(b.date); ci.setHours(h, m - 30);
      const signed = gs.filter((g) => g.waiver).length; const inn = gs.filter((g) => g.inn).length;
      const site = b.ch === 'Website' ? D.site(b.site) : null;
      const canCheck = b.off === 0 && !['Cancelled', 'Pending payment'].includes(b.status);
      const act = [
        ['plus', `Booked · ${esc(D.chLabel(b))}`, MK.stamp(b.ago)],
        ['mail', 'Confirmation and tickets emailed', MK.stamp(Math.max(0, b.ago - 1))],
        ['doc', `Waiver signed by ${signed} of ${gs.length} guests`, signed ? MK.stamp(Math.max(0, b.ago - 30)) : 'Waiting'],
        ...(b.off > 1 ? [['clock', 'Reminder scheduled', `24 h before · ${MK.fmtDay(MK.addDays(b.date, -1))}`]] : b.off >= 0 ? [['sms', 'Reminder sent by text', 'Yesterday, 5:15 PM']] : []),
        ...(b.status === 'Checked in' || b.status === 'Completed' ? [['usercheck', `Checked in ${inn} of ${gs.length} guests`, `${MK.fmtDate(b.date)}, ${clock(ci)}`]] : []),
        ...(b.status === 'Cancelled' ? [['xc', 'Booking cancelled', o.reason || 'Customer request']] : [])
      ];
      return `<div class="th-hero"><span class="thumb">${MK.scene(t.scene)}</span><div style="flex:1 1 300px"><div class="row tight" style="margin-bottom:6px">${pill(b.status, D.bookTone[b.status])}${pill(D.chLabel(b), 'mute', true)}</div><h1>${esc(t.name)}</h1>
          <p class="muted" style="margin-top:4px">Booking #${b.id} · ${MK.fmtDate(b.date, { weekday: 'long', month: 'long', day: 'numeric' })} · ${MK.time12(b.tm)} · ${b.party} guest${b.party > 1 ? 's' : ''}</p></div>
        <div class="row">${canCheck ? btn(b.status === 'Checked in' ? 'Undo check-in' : 'Check in all', { icon: 'usercheck', kind: b.status === 'Checked in' ? '' : 'primary', act: 'b-checkin', data: { id: b.id } }) : ''}${btn('Message', { icon: 'sms', act: 'message', data: { name: c.name, phone: c.phone, email: c.email } })}${b.status === 'Cancelled' ? '' : btn('Reschedule', { icon: 'calendar', act: 'reschedule', data: { id: b.id } })}${btn('', { icon: 'more', title: 'More actions', act: 'b-more', data: { id: b.id } })}</div></div>
      <div class="grid g-main" style="margin-top:18px">
        <div class="stack">
          ${card('Trip', `<dl class="dl"><dt>Tour</dt><dd><a href="#tour-${t.id}" style="text-decoration:underline">${esc(t.name)}</a></dd><dt>Date</dt><dd>${MK.fmtDate(b.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</dd><dt>Departs</dt><dd>${MK.time12(b.tm)} · check in by ${clock(ci)}</dd>
            ${pickup && stop ? `<dt>Pickup</dt><dd>${esc(stop.name)} · ${esc(stop.addr)} (${esc(stop.time)})</dd>` : `<dt>Meeting point</dt><dd>${esc(t.loc)}</dd>`}
            <dt>${t.source === 'resale' ? 'Supplier' : 'Boat or vehicle'}</dt><dd>${t.source === 'resale' ? `${esc(t.supplier)} · ref KRC-${b.order}` : esc(t.resource)}</dd>${dep && t.source !== 'resale' ? `<dt>Guide</dt><dd>${esc(dep.guide)}</dd><dt>Session</dt><dd>${t.unit ? 'Private charter' : `${dep.booked} of ${dep.cap} seats booked`} · <a href="#bookings" data-act="open-manifest" data-off="${b.off}" data-key="${dep.key}" style="text-decoration:underline">open manifest</a></dd>` : ''}</dl>`)}
          <section class="card"><div class="card-h"><h2>Guests</h2><span class="muted" style="font-size:13px">${signed}/${gs.length} waivers · ${inn}/${gs.length} checked in</span>${btn('Edit guests', { size: 'sm', icon: 'edit', act: 'edit-guests', data: { id: b.id } })}</div><div class="card-b flush">
            ${gs.map((g, i) => `<div class="guest">${MK.av(g.name, 'sm')}<span><b style="font-weight:600">${esc(g.name)}</b>${i === 0 ? ' <span class="tag">Lead</span>' : ''}<span class="sub muted" style="display:block;font-size:12.5px">${g.type}${i === 0 ? ` · ${esc(c.phone)}` : ''}</span></span><span class="row tight">${pill(g.waiver ? 'Waiver signed' : 'No waiver yet', g.waiver ? 'ok' : 'warn')}${canCheck || b.off < 0 ? `<input type="checkbox" class="sw" aria-label="Checked in"${g.inn ? ' checked' : ''} data-act="checkin-guest">` : ''}</span>
              ${perGuest.length ? `<div class="ans">${perGuest.map((q) => { const a = answer(q, g, b, (g.r + q.label.length / 10) % 1); return a ? `<span class="tag" title="${esc(q.label)}">${esc(q.label.replace(/\?$/, ''))}: <b style="font-weight:600;margin-left:3px">${esc(a)}</b></span>` : ''; }).join('')}</div>` : ''}</div>`).join('')}</div>
            ${signed < gs.length ? `<div class="card-f"><span class="muted" style="font-size:12.5px">${gs.length - signed} guest${gs.length - signed > 1 ? 's haven’t' : ' hasn’t'} signed the waiver.</span><span class="spacer"></span>${btn('Send waiver link', { size: 'sm', icon: 'send', act: 'toast', data: { msg: 'Waiver link texted to the lead guest' } })}</div>` : ''}</section>
          ${card('Checkout answers', perBook.length ? `<dl class="dl">${perBook.map((q) => `<dt>${esc(q.label)}</dt><dd>${esc(answer(q, null, b, gs[0].r)) || '<span class="muted">No answer</span>'}</dd>`).join('')}${b.note ? `<dt>Guest note</dt><dd>${esc(b.note)}</dd>` : ''}</dl>` : '<p class="muted">This tour has no booking-level questions.</p>', { actions: btn('Edit questions', { size: 'sm', kind: 'ghost', act: 'go-tab', data: { h: `#tour-${t.id}`, tab: 'questions' } }) })}
          ${card('Tickets and add-ons', `<div class="sum">${t.unit ? `<div><span>Private charter</span><span>${money(t.price)}</span></div>` : `${b.a - (b.kq || 0) ? `<div><span>${b.a - (b.kq || 0)} × Adult</span><span>${money((b.a - (b.kq || 0)) * t.price)}</span></div>` : ''}${b.kq ? `<div><span>${b.kq} × Kamaʻāina adult</span><span>${money(b.kq * Math.round(t.price * 0.85))}</span></div>` : ''}${b.k ? `<div><span>${b.k} × Child</span><span>${money(b.k * t.child)}</span></div>` : ''}`}${(line.add || []).map(([n, p, q]) => `<div><span>${q} × ${esc(n)}</span><span>${money(p * q)}</span></div>`).join('')}</div>`)}
          ${card('Activity', `<div class="steps">${act.map(([ic, l, w]) => `<div class="step done"><span class="b" style="background:var(--panel-2);border-color:var(--line-2);color:var(--ink-2)">${icon(ic, 'sm')}</span><span class="x"><b style="font-weight:500">${l}</b><span>${w}</span></span></div>`).join('')}</div>
            ${MK.field('Internal note', MK.ta('b-note', b.note === 'Weak swimmer' ? 'Seat near the ladder; give a vest before the snorkel stop.' : '', { ph: 'Only your team sees this. Shows on the manifest.', h: 70 }))}`)}
        </div>
        <div class="stack">
          ${card('Ticket', `<div style="display:grid;justify-items:center;gap:10px;text-align:center"><div class="qr">${MK.qr(b.id)}</div><code>KAI-${b.id}</code><span class="notice">Crew scan this at check-in</span></div>`, { foot: `${btn('Show all tickets', { size: 'sm', act: 'tickets', data: { id: b.id } })}${btn('Resend', { size: 'sm', icon: 'send', act: 'toast', data: { msg: `Tickets resent to ${c.email}` } })}` })}
          ${card('Customer', `<button type="button" class="who-cell" data-act="customer" data-id="${c.id}" style="border:0;background:none;padding:0;text-align:left">${MK.av(c.name)}<span><b>${esc(c.name)}</b><span>${esc(c.email)}</span></span></button><dl class="dl" style="margin-top:12px"><dt>Mobile</dt><dd class="nowrap">${esc(c.phone)}</dd><dt>Orders</dt><dd>${c.orders}</dd></dl>`)}
          ${card(`Order #${o.id}`, `<dl class="dl"><dt>Status</dt><dd>${pill(o.status, D.statusTone[o.status])}</dd><dt>Total</dt><dd>${money(tot.total, true)}</dd><dt>Paid</dt><dd>${money(tot.paid, true)} · ${esc(o.method)}</dd><dt>Bookings</dt><dd>${o.lines.length === 1 ? 'Just this one' : `${o.lines.length} in this order`}</dd></dl>`, { actions: btn('Open order', { size: 'sm', href: `#order-${o.id}` }) })}
          ${card('Channel', `<dl class="dl"><dt>Channel</dt><dd>${esc(D.chType(b))}</dd><dt>${site ? 'Website' : b.ch === 'Phone' ? 'Sold by' : 'Partner'}</dt><dd>${site ? `<a href="#site-${site.id}" style="text-decoration:underline">${esc(site.domain)}</a>` : esc(D.chSrc(b))}</dd>${site ? `<dt>Page</dt><dd><code>/tours/${esc(t.slug)}</code></dd>` : ''}<dt>Created</dt><dd>${MK.stamp(b.ago)}</dd></dl>`)}
        </div>
      </div>`;
    }
  };
  MK.A['b-more'] = (el) => { const id = el.dataset.id; const b = D.booking(id); MK.pop(el, pop([
    { ic: 'qr', l: 'Show tickets', act: 'tickets', data: { id } }, { ic: 'printer', l: 'Print tickets', act: 'toast', data: { msg: 'Tickets sent to the printer' } }, { ic: 'users', l: 'Edit guests and answers', act: 'edit-guests', data: { id } }, { ic: 'doc', l: 'Send waiver link', act: 'toast', data: { msg: 'Waiver link texted to the lead guest' } }, { ic: 'link', l: 'Copy link to this booking', act: 'copy-link', data: { v: `https://app.makanamarketing.com/bookings/${id}` } },
    '-', ...(b && b.status !== 'Cancelled' ? [{ ic: 'ban', l: 'Cancel booking…', act: 'cancel-booking', data: { id }, danger: true }] : [])])); };
  MK.A['b-checkin'] = (el) => { const b = D.booking(el.dataset.id); b.status = b.status === 'Checked in' ? 'Confirmed' : 'Checked in'; b.inn = b.status === 'Checked in'; MK.render(); MK.toast(b.inn ? `${b.party} guests checked in` : 'Check-in undone'); };
  MK.A['checkin-guest'] = (el) => MK.toast(el.checked ? 'Guest checked in' : 'Check-in undone');
  MK.A['open-manifest'] = (el) => { MK.ui.bview = 'manifest'; MK.ui.bday = +el.dataset.off; MK.ui.openDep = el.dataset.key; MK.go('#bookings', () => MK.render()); };
  MK.A['go-tab'] = (el) => { MK.ui.tt = el.dataset.tab; MK.go(el.dataset.h, () => MK.render()); };

  /* ---------------- Bookings: manifests by day, and every booking ---------------- */
  R.bookings = {
    title: 'Bookings',
    render() {
      const view = MK.ui.bview || 'manifest';
      return view === 'manifest' ? manifestView() : allView();
    },
    mount() {
      if ((MK.ui.bview || 'manifest') === 'manifest' && (MK.ui.bday == null || +MK.ui.bday === 0)) MK.onTick = () => {
        const rows = document.querySelectorAll('.dep:not(.past)'); if (!rows.length) return;
        const row = rows[Math.floor(Math.random() * rows.length)]; row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash');
      };
      const q = document.getElementById('b-q');
      if (q) {
        let tm; q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { MK.ui.bq = q.value; MK.ui.blimit = 50; MK._bfocus = true; MK.render(); }, 260); });
        if (MK._bfocus) { MK._bfocus = false; q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
      }
    }
  };
  const viewSeg = (v) => MK.seg('bview', [['manifest', `${icon('list', 'sm')}Manifests`], ['all', `${icon('grid', 'sm')}All bookings`]], v);
  function manifestView() {
    const off = MK.ui.bday != null ? +MK.ui.bday : 0;
    const date = MK.addDays(MK.today, off);
    const deps = D.departures(date);
    const guests = deps.reduce((s, d) => s + (d.t.id === 'charter' ? 6 : d.booked), 0);
    const strip = Array.from({ length: 10 }, (_, i) => { const d = MK.addDays(MK.today, i - 1); const g = D.departures(d).reduce((s, x) => s + (x.t.id === 'charter' ? 6 : x.booked), 0); return `<button type="button" class="${i - 1 === off ? 'on' : ''}" data-act="seg" data-group="bday" data-v="${i - 1}"><small>${i === 1 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' })}</small><b>${d.getDate()}</b><i>${g} guests</i></button>`; }).join('');
    const open = MK.ui.openDep;
    return `${ph('Bookings', `${MK.fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}: ${guests} guests on ${deps.length} departures. Check guests in from here or from a phone on the dock.`, `${viewSeg('manifest')}${btn('Print manifests', { icon: 'printer', act: 'print-manifests', data: { off } })}`)}
      <div class="datestrip" style="margin-bottom:16px">${strip}</div>
      <section class="card"><div class="card-h" style="padding-bottom:12px;border-bottom:1px solid var(--line)"><h2>Departures</h2>${off === 0 ? '<span class="live">Live</span>' : ''}${btn('Message all guests', { size: 'sm', icon: 'sms', act: 'msg-all' })}</div>
        <div class="sched">${deps.map((d) => MK.depRow(d, date, { expand: true, open: open === d.key ? manifestTable(d, date) : '' })).join('') || MK.empty('calendar', 'No departures', 'Nothing is scheduled on this day.')}</div></section>`;
  }
  function allView() {
    const when = MK.ui.bwhen || 'upcoming';
    const q = (MK.ui.bq || '').toLowerCase().trim();
    const chf = (CHF.find((x) => x[0] === (MK.ui.bch || 'all')) || CHF[0])[2];
    let rows = D.bookings.filter((b) => (when === 'upcoming' ? b.off >= 0 : when === 'today' ? b.off === 0 : when === 'past' ? b.off < 0 : true));
    if (MK.ui.btour && MK.ui.btour !== 'all') rows = rows.filter((b) => b.t.id === MK.ui.btour);
    if (MK.ui.bst && MK.ui.bst !== 'all') rows = rows.filter((b) => b.status === MK.ui.bst);
    rows = rows.filter(chf);
    if (q) rows = rows.filter((b) => `#${b.id} ${b.name} ${b.t.name} ${D.chLabel(b)} ${b.status}`.toLowerCase().includes(q.replace(/^#/, '')) || b.id.startsWith(q.replace(/^#/, '')));
    const lim = MK.ui.blimit || 50;
    const guests = rows.reduce((s, b) => s + b.party, 0);
    const sel = (key, opts, label) => `<select class="sel" data-ui="${key}" aria-label="${label}" style="width:auto;height:36px">${opts.map(([k, l]) => `<option value="${k}"${(MK.ui[key] || 'all') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    return `${ph('Bookings', 'Every booking on every date. Sort by any column, or filter by tour, channel and status.', `${viewSeg('all')}${btn('Export', { icon: 'download', act: 'export', data: { what: 'bookings' } })}`)}
      <section class="card">
        <div class="toolbar">${MK.seg('bwhen', [['upcoming', 'Upcoming'], ['today', 'Today'], ['past', 'Past'], ['all', 'All']], when)}<div class="search">${icon('search', 'sm')}<input class="in" id="b-q" placeholder="Booking #, guest, tour or website" value="${esc(MK.ui.bq || '')}"></div>
          ${sel('btour', [['all', 'All tours'], ...D.tours.filter((t) => t.status === 'Active').map((t) => [t.id, t.name])], 'Tour')}${chSelect('bch')}${sel('bst', [['all', 'Any status'], ...Object.keys(D.bookTone).map((k) => [k, k])], 'Status')}</div>
        ${MK.table([
          { l: 'Booking', f: (b) => `<b>#${b.id}</b><span class="sub">${b.party} guest${b.party > 1 ? 's' : ''}</span>`, s: (b) => +b.order, d: 1 },
          { l: 'Guest', f: (b) => `<span class="who-cell">${MK.av(b.name, 'sm')}<span><b>${esc(b.name)}</b></span></span>`, s: (b) => b.name },
          { l: 'Tour', f: (b) => `${esc(b.t.name)}`, s: (b) => b.t.name },
          { l: 'Booking date', dt: 1, f: (b) => `<span class="nowrap">${MK.fmtDay(b.date)}</span><span class="sub">${MK.time12(b.tm)}</span>`, s: (b) => tripTs(b.off, b.tm) },
          { l: 'Created', dt: 1, f: (b) => `<span class="nowrap">${MK.stamp(b.ago)}</span><span class="sub">${MK.rel(b.ago)}</span>`, s: (b) => -b.ago },
          { l: 'Channel', f: (b) => D.chCell(b), s: (b) => D.chLabel(b) },
          { l: 'Status', f: (b) => pill(b.status, D.bookTone[b.status]), s: (b) => b.status }
        ], rows, { id: 'all-bookings', href: (b) => `#booking-${b.id}`, sort: when === 'past' ? [3, 'desc'] : [3, 'asc'], limit: lim })}
        ${rows.length ? '' : MK.empty('calcheck', 'No bookings match', 'Try a different date range or filter.')}
        <div class="card-f"><span class="muted" style="font-size:13px">Showing ${Math.min(lim, rows.length)} of ${MK.n(rows.length)} bookings · ${MK.n(guests)} guests</span><span class="spacer"></span>${rows.length > lim ? btn(`Show ${Math.min(50, rows.length - lim)} more`, { size: 'sm', act: 'b-more-rows' }) : ''}</div>
      </section>`;
  }
  MK.A['b-more-rows'] = () => { MK.ui.blimit = (MK.ui.blimit || 50) + 50; MK.render(); };
  function manifestTable(dep, date) {
    const rows = D.manifest(dep, date);
    return `<div class="manifest">${MK.table([
      { l: 'Guest', f: (r) => `<b>${esc(r.name)}</b><span class="sub">${esc(r.phone)}</span>`, s: (r) => r.name },
      { l: 'Party', r: 1, f: (r) => r.party },
      { l: 'Booking', f: (r) => `<a href="#booking-${r.id}" style="text-decoration:underline">#${r.id}</a><span class="sub">${esc(D.chSrc(r))}</span>`, s: (r) => +r.order },
      { l: 'Notes', f: (r) => r.note ? `<span class="tag">${esc(r.note)}</span>` : '' },
      { l: 'Check in', r: 1, ns: 1, f: (r) => `<input type="checkbox" class="sw" aria-label="Checked in"${r.inn ? ' checked' : ''} data-act="checkin" data-id="${r.id}">` }
    ], rows, { id: 'man-' + dep.key, href: (r) => `#booking-${r.id}` })}</div>`;
  }
  MK.A.manifest = (el) => { MK.ui.openDep = MK.ui.openDep === el.dataset.key ? null : el.dataset.key; MK.render(); };
  MK.A.checkin = (el) => { const b = D.booking(el.dataset.id); if (b) { b.inn = el.checked; if (b.off === 0) b.status = el.checked ? 'Checked in' : 'Confirmed'; } MK.toast(el.checked ? `${b ? esc(b.name) : 'Guest'} checked in` : 'Check-in undone'); };
  MK.A['msg-all'] = () => MK.modal('Message guests', `${MK.field('Who', MK.select('ma-who', ['All guests today (all departures)', 'Turtle Canyon Snorkel · 11:00 AM', 'Sunset Sail & Mai Tai Cruise · 5:15 PM'], 'All guests today (all departures)'))}${MK.field('Send as', MK.seg('x', [['sms', 'Text'], ['email', 'Email'], ['both', 'Both']], 'both'))}${MK.field('Message', `<textarea class="ta" id="ma-msg">Aloha {{customer.first_name}}! Small change for today: check-in moves to Pier 4 because of harbor work. Same time. Mahalo, Kai Ocean Adventures</textarea>`, 'Variables fill in for each guest')}${MK.btn('Rewrite with AI', { size: 'sm', icon: 'sparkle', cls: 'ai-btn', act: 'toast', data: { msg: 'AI rewriting is planned for a later version' } })}`, `${btn('Cancel', { act: 'close' })}${btn('Send to 214 guests', { kind: 'primary', act: 'done', data: { msg: 'Message queued for 214 guests' } })}`);
  MK.A['print-manifests'] = (el) => {
    const off = +(el.dataset.off || 0); const date = MK.addDays(MK.today, off); const deps = D.departures(date);
    MK.modal('Print manifests', `<p class="muted">${MK.fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      <div><div class="lbl" style="margin-bottom:8px">Departures</div><div class="stack sm">${deps.map((d) => MK.check(`${MK.time12(d.tm)} · ${esc(d.t.name)} <span class="muted">(${d.t.id === 'charter' ? 6 : d.booked} guests)</span>`, true)).join('')}</div></div>
      <div><div class="lbl" style="margin-bottom:8px">Include</div><div class="grid g2" style="gap:8px">${['Guest names', 'Phone numbers', 'Checkout answers', 'Notes and allergies', 'Waiver status', 'Check-in boxes', 'Pickup stops', 'Balance due'].map((x, i) => MK.check(x, i !== 7)).join('')}</div></div>
      ${MK.field('Layout', MK.select('pm-l', ['One page per departure', 'Everything on one list', 'Captain’s copy (names and safety notes only)'], 'One page per departure'))}`,
      `${btn('Cancel', { act: 'close' })}${btn('Download PDF', { icon: 'download', act: 'done', data: { msg: `manifests-${MK.dayKey(date)}.pdf downloaded` } })}${btn('Print', { kind: 'primary', icon: 'printer', act: 'done', data: { msg: 'Sent to the printer' } })}`);
  };

  /* ---------------- Customers ---------------- */
  R.customers = {
    title: 'Customers',
    render() {
      return `${ph('Customers', 'Everyone who has booked through any channel. Profiles merge automatically by email and phone.', `${btn('Export', { icon: 'download', act: 'export', data: { what: 'customers' } })}${btn('Import', { icon: 'upload', act: 'cust-import' })}${btn('Add customer', { icon: 'plus', kind: 'primary', act: 'customer', data: { id: 'new' } })}`)}
      <div class="kpis" style="margin-bottom:16px">${MK.kpi('Customers', '8,412', '+326 this month', true)}${MK.kpi('Repeat rate', '14.8%', '+1.2 pts', true)}${MK.kpi('Kamaʻāina', '1,206', '14% of customers', true)}${MK.kpi('Email subscribers', '5,930', '70% opt-in', true)}</div>
      <section class="card"><div class="toolbar"><div class="search">${icon('search', 'sm')}<input class="in" id="c-q" placeholder="Name, email, phone or tag"></div><button class="chip" type="button" data-act="toast" data-msg="Tag filter: Repeat, VIP, Kamaʻāina…">${icon('tag', 'sm')}Any tag</button><span class="spacer"></span><span class="muted" style="font-size:13px">Showing 12 of 8,412</span></div>
        ${MK.table([
          { l: 'Customer', f: (c) => `<span class="who-cell">${MK.av(c.name, 'sm')}<span><b>${esc(c.name)}</b><span>${esc(c.email)}</span></span></span>`, s: (c) => c.name },
          { l: 'Phone', f: (c) => `<span class="nowrap">${esc(c.phone)}</span>`, s: (c) => c.phone },
          { l: 'Tags', f: (c) => `<span class="row tight">${c.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</span>`, s: (c) => c.tags.join(' ') || 'zzz' },
          { l: 'First came from', k: 'src' },
          { l: 'Orders', r: 1, f: (c) => c.orders, s: (c) => c.orders },
          { l: 'Lifetime value', r: 1, f: (c) => `<b>${money(c.ltv, true)}</b>`, s: (c) => c.ltv },
          { l: 'Last booking', r: 1, dt: 1, f: (c) => c.last === 0 ? 'Today' : `${c.last} d ago`, s: (c) => -c.last }
        ], D.customers, { id: 'customers', act: (c) => ['customer', c.id] })}</section>`;
    },
    mount() {
      const q = document.getElementById('c-q');
      q.addEventListener('input', () => { const v = q.value.toLowerCase(); document.querySelectorAll('.tbl tbody tr').forEach((tr) => (tr.style.display = tr.textContent.toLowerCase().includes(v) ? '' : 'none')); });
    }
  };
  MK.A['cust-import'] = () => MK.modal('Import customers', `<div class="drop">${icon('upload', 'lg')}<b>Drop a CSV file here</b><span>or ${btn('choose a file', { size: 'sm', act: 'imp-pick' })}</span><span>From another booking system, Shopify, Mailchimp or a spreadsheet</span></div>
    <div id="imp-map" hidden><div class="lbl" style="margin:4px 0 8px">customers-export.csv · 1,248 rows</div><div class="card">${[['Full Name', 'Name'], ['E-mail', 'Email'], ['Mobile', 'Phone'], ['Tags', 'Tags'], ['Accepts Marketing', 'Marketing consent'], ['Notes', 'Internal note']].map(([a, b]) => `<div class="item-row"><code class="grow">${a}</code>${icon('chevr', 'sm')}${MK.select('', ['Name', 'Email', 'Phone', 'Tags', 'Marketing consent', 'Internal note', 'Don’t import'], b).replace('class="sel"', 'class="sel" style="width:190px;height:34px"')}</div>`).join('')}</div>
    ${MK.callout('<b>38 rows match existing customers</b> by email or phone. They’ll be merged; nothing is overwritten unless the existing field is empty.', 'info', 'users')}</div>`,
    `${btn('Cancel', { act: 'close' })}${btn('Import 1,248 customers', { kind: 'primary', act: 'done', data: { msg: 'Import started · we’ll email you when it’s done' } })}`, { wide: true });
  MK.A['imp-pick'] = (el) => { el.closest('.drop').hidden = true; document.getElementById('imp-map').hidden = false; };
}
