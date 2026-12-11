/* Sample data for the mockup. Every business, person, domain and number here is invented. */
{
  const MK = window.MK;
  const D = (MK.data = {});

  D.account = { name: 'Kai Ocean Adventures', slug: 'kai-ocean', kind: 'Operator + reseller', plan: 'Growth', tz: 'Pacific/Honolulu', currency: 'USD', domain: 'kaioceanhawaii.com' };
  D.me = { name: 'Leilani Kahale', email: 'leilani@kaiocean.example', role: 'Owner', phone: '(808) 555-0110' };
  D.staff = { name: 'Jordan Reyes', email: 'jordan@makana.example', role: 'Platform admin' };

  D.cats = [
    { id: 'sailing', name: 'Sailing & sunset', slug: 'sailing-tours', vis: 'Published', sort: 'Manual' },
    { id: 'snorkel', name: 'Snorkel & dive', slug: 'snorkel-tours', vis: 'Published', sort: 'Best selling' },
    { id: 'land', name: 'Land & hiking', slug: 'hiking-and-island-tours', vis: 'Published', sort: 'Manual' },
    { id: 'seasonal', name: 'Whale season', slug: 'whale-watching', vis: 'Published', sort: 'Manual' },
    { id: 'private', name: 'Private charters', slug: 'private-charters', vis: 'Published', sort: 'Price, high to low' },
    { id: 'culture', name: 'Luau & culture', slug: 'luau-and-culture', vis: 'Published', sort: 'Best selling' },
    { id: 'paddle', name: 'Paddle & kayak', slug: 'kayak-tours', vis: 'Hidden', sort: 'Manual' }
  ];

  D.tours = [
    { id: 'sunset', name: 'Sunset Sail & Mai Tai Cruise', slug: 'sunset-sail-mai-tai-cruise', cat: 'sailing', scene: 'sunset', status: 'Active', source: 'own', dur: '2 hr', price: 129, child: 89, times: ['17:15'], cap: 49, resource: 'Catamaran Nalu', loc: 'Kewalo Basin Harbor, Pier 2', b30: 1184, rev30: 142380, harbor: true },
    { id: 'turtle', name: 'Turtle Canyon Snorkel', slug: 'turtle-canyon-snorkel', cat: 'snorkel', scene: 'reef', status: 'Active', source: 'own', dur: '2.5 hr', price: 89, child: 69, times: ['08:00', '11:00', '14:00'], cap: 40, resource: 'Catamaran Honu', loc: 'Kewalo Basin Harbor, Pier 4', b30: 2216, rev30: 171940, harbor: true },
    { id: 'diamond', name: 'Diamond Head Sunrise Hike', slug: 'diamond-head-sunrise-hike', cat: 'land', scene: 'ridge', status: 'Active', source: 'own', dur: '3 hr', price: 65, child: 45, times: ['05:30'], cap: 14, resource: 'Van 2 + guide', loc: 'Waikiki hotel pickup', b30: 356, rev30: 21140 },
    { id: 'whale', name: 'Whale Watch Cruise', slug: 'whale-watch-cruise', cat: 'seasonal', scene: 'whale', status: 'Active', source: 'own', dur: '2 hr', price: 79, child: 59, times: ['09:00', '13:00'], cap: 49, resource: 'Catamaran Nalu', loc: 'Kewalo Basin Harbor, Pier 2', season: 'Dec 15 – Apr 15', b30: 640, rev30: 46210, harbor: true },
    { id: 'circle', name: 'North Shore Circle Island Tour', slug: 'north-shore-circle-island-tour', cat: 'land', scene: 'island', status: 'Active', source: 'own', dur: '8 hr', price: 159, child: 119, times: ['07:30'], cap: 24, resource: 'Coach 1', loc: 'Waikiki hotel pickup', b30: 402, rev30: 58630 },
    { id: 'charter', name: 'Private Catamaran Charter', slug: 'private-catamaran-charter', cat: 'private', scene: 'sunset', status: 'Active', source: 'own', dur: '3 hr', price: 1450, unit: 'per boat', times: ['10:00', '14:30'], cap: 1, resource: 'Catamaran Honu', loc: 'Kewalo Basin Harbor, Pier 4', b30: 9, rev30: 13050 },
    { id: 'manta', name: 'Manta Ray Night Snorkel', slug: 'manta-ray-night-snorkel-kona', cat: 'snorkel', scene: 'night', status: 'Active', source: 'resale', supplier: 'Kona Reef Co.', commission: 0.2, dur: '2.5 hr', price: 139, child: 119, times: ['18:30'], cap: 30, resource: 'Supplier inventory', loc: 'Honokōhau Harbor, Kona', b30: 88, rev30: 12232 },
    { id: 'luau', name: 'Oceanfront Luau & Fire Show', slug: 'oceanfront-luau-fire-show', cat: 'culture', scene: 'fire', status: 'Active', source: 'resale', supplier: 'Ohana Luau Partners', commission: 0.15, dur: '3.5 hr', price: 175, child: 95, times: ['17:00'], cap: 300, resource: 'Supplier inventory', loc: 'Ko Olina, Oʻahu', b30: 212, rev30: 33340 },
    { id: 'kayak', name: 'Mokulua Islands Kayak Tour', slug: 'mokulua-islands-kayak-tour', cat: 'paddle', scene: 'kayak', status: 'Draft', source: 'own', dur: '4 hr', price: 149, child: 109, times: ['08:30'], cap: 12, resource: 'Kayak fleet (12)', loc: 'Kailua Beach Park', b30: 0, rev30: 0 }
  ];
  D.tour = (id) => D.tours.find((t) => t.id === id);
  D.catOf = (id) => D.cats.find((c) => c.id === id);
  D.cats.forEach((c) => (c.n = D.tours.filter((t) => t.cat === c.id).length));

  D.sites = [
    { id: 'main', name: 'Kai Ocean Adventures', domain: 'kaioceanhawaii.com', status: 'Live', ssl: 'Active', pages: 42, visits: 18420, conv: 0.038, deploy: 'v128 · 5 hr ago', theme: ['#0f3b4c', '#ff7a59'], scene: 'sunset', pending: 3 },
    { id: 'whales', name: 'Whale Season 2026–27', domain: 'whales.kaioceanhawaii.com', status: 'Live', ssl: 'Active', pages: 6, visits: 3105, conv: 0.051, deploy: 'v14 · 3 d ago', theme: ['#173f5c', '#f2b632'], scene: 'whale', pending: 0 },
    { id: 'kona', name: 'Kona Night Dives', domain: 'konanightdives.com', status: 'Setting up', ssl: 'Waiting on DNS', pages: 8, visits: 0, conv: 0, deploy: 'v2 · preview only', theme: ['#0b1d3a', '#7fd3ff'], scene: 'night', pending: 0 }
  ];
  D.site = (id) => D.sites.find((s) => s.id === id);

  const first = ['Maya', 'Daniel', 'Sofia', 'Kenji', 'Emily', 'Lucas', 'Aisha', 'Noah', 'Hana', 'Olivia', 'Mateo', 'Grace', 'Ethan', 'Chloe', 'Ravi', 'Isla', 'Marcus', 'Zoe', 'Tomás', 'Leah', 'Kai', 'Nora', 'Owen', 'Priya', 'Jonah', 'Ava', 'Felix', 'Mei', 'Liam', 'Sara'];
  const last = ['Thompson', 'Okafor', 'Reyes', 'Watanabe', 'Carter', 'Martin', 'Rahman', 'Fischer', 'Kim', 'Brooks', 'Silva', 'Lee', 'Novak', 'Dubois', 'Patel', 'Kealoha', 'Bennett', 'Moreau', 'García', 'Cohen', 'Lindqvist', 'Akana', 'Murphy', 'Shah', 'Fujita', 'Lopez'];
  D.nameAt = (r) => `${first[Math.floor(r() * first.length)]} ${last[Math.floor(r() * last.length)]}`;

  D.customers = [
    { id: 'c1', name: 'Maya Thompson', email: 'maya.t@example.com', phone: '(808) 555-0142', orders: 4, ltv: 1286, last: 0, tags: ['Repeat', 'Kamaʻāina'], src: 'kaioceanhawaii.com' },
    { id: 'c2', name: 'Daniel Okafor', email: 'd.okafor@example.com', phone: '(415) 555-0188', orders: 1, ltv: 412.5, last: 0, tags: [], src: 'Phone (POS)' },
    { id: 'c3', name: 'Sofia Reyes', email: 'sofia.reyes@example.com', phone: '(213) 555-0119', orders: 2, ltv: 734, last: 1, tags: ['Repeat'], src: 'whales.kaioceanhawaii.com' },
    { id: 'c4', name: 'Kenji Watanabe', email: 'kenji.w@example.jp', phone: '+81 3-5550-0123', orders: 1, ltv: 2890, last: 1, tags: ['VIP', 'Charter'], src: 'Phone (POS)' },
    { id: 'c5', name: 'Emily Carter', email: 'emily.carter@example.com', phone: '(206) 555-0173', orders: 1, ltv: 356, last: 2, tags: [], src: 'Aloha Concierge (reseller)' },
    { id: 'c6', name: 'Lucas Martin', email: 'lucas.m@example.ca', phone: '(604) 555-0160', orders: 3, ltv: 918, last: 3, tags: ['Repeat'], src: 'kaioceanhawaii.com' },
    { id: 'c7', name: 'Aisha Rahman', email: 'aisha.r@example.com', phone: '(312) 555-0105', orders: 1, ltv: 489, last: 3, tags: ['Gift card'], src: 'kaioceanhawaii.com' },
    { id: 'c8', name: 'Noah Fischer', email: 'noah.fischer@example.de', phone: '+49 30 5550 1847', orders: 1, ltv: 258, last: 4, tags: [], src: 'Halekai Hotel (embed)' },
    { id: 'c9', name: 'Hana Kim', email: 'hana.kim@example.com', phone: '(808) 555-0131', orders: 6, ltv: 1642, last: 5, tags: ['Kamaʻāina', 'Repeat', 'VIP'], src: 'Phone (POS)' },
    { id: 'c10', name: 'Olivia Brooks', email: 'obrooks@example.com', phone: '(503) 555-0194', orders: 1, ltv: 0, last: 6, tags: ['Refunded'], src: 'kaioceanhawaii.com' },
    { id: 'c11', name: 'Mateo Silva', email: 'mateo.silva@example.com', phone: '(646) 555-0177', orders: 2, ltv: 642, last: 8, tags: [], src: 'Waikiki Beach Desk (reseller)' },
    { id: 'c12', name: 'Grace Lee', email: 'grace.lee@example.com', phone: '(808) 555-0156', orders: 1, ltv: 178, last: 12, tags: [], src: 'kaioceanhawaii.com' }
  ];
  D.xcust = {};
  D.cust = (id) => D.customers.find((c) => c.id === id) || D.xcust[id];

  /* orders: d = days from today for the trip, ago = minutes since created.
     Order numbers count up from 1001 like Shopify; this sample account is on its 3,604th order.
     ch is the channel type; site / rep / partner says exactly where it came from. */
  const O = (id, c, ago, ch, status, method, lines, extra = {}) => ({ id, c, ago, ch, status, method, lines, ...extra });
  D.orders = [
    O('4604', 'c1', 4, 'Website', 'Paid', 'Apple Pay', [{ t: 'sunset', d: 0, tm: '17:15', a: 2, k: 1, add: [['Mai Tai upgrade', 18, 2]] }], { site: 'main', utm: 'google / cpc', landing: '/tours/sunset-sail-mai-tai-cruise' }),
    O('4603', 'c2', 18, 'Phone', 'Awaiting payment', 'Payment link', [{ t: 'turtle', d: 1, tm: '11:00', a: 2, k: 2 }, { t: 'diamond', d: 2, tm: '05:30', a: 2, k: 0 }], { rep: 'Tina Alvarez' }),
    O('4602', 'c3', 52, 'Website', 'Paid', 'Card', [{ t: 'whale', d: 0, tm: '13:00', a: 2, k: 0 }], { site: 'whales', utm: 'instagram / social', landing: '/' }),
    O('4601', 'c4', 96, 'Phone', 'Deposit paid', 'Card (MOTO)', [{ t: 'charter', d: 3, tm: '14:30', a: 1, k: 0, add: [['Catering platter', 240, 1], ['Photographer', 300, 1]] }], { rep: 'Tina Alvarez', deposit: 0.25 }),
    O('4600', 'c5', 140, 'Reseller', 'Paid', 'Reseller invoice', [{ t: 'turtle', d: 0, tm: '08:00', a: 4, k: 0 }], { partner: 'Aloha Concierge' }),
    O('4599', 'c6', 220, 'Website', 'Paid', 'Card', [{ t: 'circle', d: 1, tm: '07:30', a: 2, k: 1 }], { site: 'main', utm: 'tripadvisor / referral', landing: '/tours/north-shore-circle-island-tour' }),
    O('4598', 'c7', 300, 'Website', 'Paid', 'Gift card + card', [{ t: 'luau', d: 2, tm: '17:00', a: 2, k: 0 }], { site: 'main', utm: 'direct', landing: '/activities/luau-and-culture' }),
    O('4597', 'c8', 410, 'Embed', 'Paid', 'Google Pay', [{ t: 'turtle', d: 0, tm: '14:00', a: 2, k: 0 }], { partner: 'Halekai Hotel' }),
    O('4596', 'c9', 600, 'Phone', 'Paid', 'Cash', [{ t: 'diamond', d: 0, tm: '05:30', a: 3, k: 0, kam: true }], { rep: 'Marcus Bell' }),
    O('4595', 'c10', 1300, 'Website', 'Refunded', 'Card', [{ t: 'sunset', d: -1, tm: '17:15', a: 2, k: 0 }], { site: 'main', reason: 'Weather cancellation', utm: 'google / organic', landing: '/' }),
    O('4594', 'c11', 1500, 'Reseller', 'Paid', 'Reseller invoice', [{ t: 'manta', d: 4, tm: '18:30', a: 2, k: 0 }], { partner: 'Waikiki Beach Desk' }),
    O('4593', 'c12', 2100, 'Website', 'Partially refunded', 'Card', [{ t: 'turtle', d: -1, tm: '11:00', a: 1, k: 1 }], { site: 'main', reason: 'Child did not attend', utm: 'google / cpc', landing: '/tours/turtle-canyon-snorkel' }),
    O('4592', 'c1', 2900, 'Website', 'Paid', 'Card', [{ t: 'whale', d: 5, tm: '09:00', a: 2, k: 1 }], { site: 'whales', utm: 'email / newsletter', landing: '/' }),
    O('4591', 'c9', 4300, 'Phone', 'Paid', 'Card (MOTO)', [{ t: 'sunset', d: 6, tm: '17:15', a: 4, k: 2, kam: true }], { rep: 'Tina Alvarez' }),
    O('4590', 'c6', 5200, 'Website', 'Cancelled', 'Card', [{ t: 'circle', d: 2, tm: '07:30', a: 2, k: 0 }], { site: 'main', reason: 'Customer request, more than 24 h ahead', utm: 'direct', landing: '/' })
  ];
  D.orderCount = 3604;
  D.nextOrder = 4605;
  /* channel helpers: always say which website, rep or partner */
  D.chType = (o) => ({ Website: 'Website', Phone: 'Phone (POS)', Reseller: 'Reseller', Embed: 'Partner embed' })[o.ch] || o.ch;
  D.chSrc = (o) => (o.ch === 'Website' ? (D.site(o.site) || D.sites[0]).domain : o.ch === 'Phone' ? o.rep : o.partner);
  D.chLabel = (o) => `${D.chType(o)} · ${D.chSrc(o)}`;
  D.chCell = (o) => `${MK.esc(D.chType(o))}<span class="sub">${MK.esc(D.chSrc(o))}</span>`;
  D.order = (id) => D.orders.find((o) => o.id === id) || synthOrder(id);
  const GET = 0.04712;
  D.totals = (o) => {
    let sub = 0, add = 0, fees = 0, guests = 0;
    for (const l of o.lines) {
      const t = D.tour(l.t);
      const kq = l.kam === true ? l.a : l.kq || 0; // kamaʻāina adults
      sub += t.unit ? t.price : t.price * (l.a - kq) + Math.round(t.price * 0.85) * kq + (t.child || 0) * l.k;
      const g = t.unit ? 6 : l.a + l.k + (l.i || 0);
      guests += g;
      for (const [, p, q] of l.add || []) add += p * q;
      if (t.harbor && !t.unit) fees += 3 * g;
    }
    const tax = Math.round((sub + add + fees) * GET * 100) / 100;
    const total = sub + add + fees + tax;
    const paid = o.status === 'Paid' ? total : o.status === 'Deposit paid' ? Math.round(total * (o.deposit || 0.25) * 100) / 100 : o.status === 'Partially refunded' ? total - (D.tour(o.lines[0].t).child || 0) : o.status === 'Refunded' ? 0 : 0;
    return { sub, add, fees, tax, total, paid, guests };
  };
  D.statusTone = { Paid: 'ok', 'Awaiting payment': 'warn', 'Deposit paid': 'info', Refunded: 'mute', 'Partially refunded': 'mute', Cancelled: 'danger' };
  D.bookTone = { Confirmed: 'info', 'Checked in': 'ok', Completed: 'mute', 'No-show': 'warn', Cancelled: 'danger', 'Pending payment': 'warn' };

  /* sessions added or closed in the mockup (availability tab) */
  D.extraSess = {}; // 'tourId|YYYY-MM-DD' -> [{ tm, cap }]
  D.closedSess = new Set(); // 'tourId|YYYY-MM-DD|HH:MM'
  const realAt = (tid, k, tm) => D.orders.some((o) => o.lines.some((l) => l.t === tid && l.tm === tm && MK.dayKey(MK.addDays(MK.today, l.d)) === k));

  /* departures for any date, stable per tour/date/time */
  D.departures = (date) => {
    const out = []; const k = MK.dayKey(date);
    for (const t of D.tours) {
      if (t.status !== 'Active') continue;
      const extra = D.extraSess[t.id + '|' + k] || [];
      const times = [...new Set([...t.times, ...extra.map((x) => x.tm)])];
      for (const tm of times) {
        if (D.closedSess.has(`${t.id}|${k}|${tm}`)) continue;
        const ex = extra.find((x) => x.tm === tm && !t.times.includes(tm));
        const r = MK.rng(MK.hash(t.id + k + tm));
        const dow = date.getDay();
        const forced = realAt(t.id, k, tm) || ex;
        if (!forced) {
          if (t.id === 'charter' && r() > 0.35) continue;
          if (t.id === 'manta' && dow === 2) continue;
          if (k.endsWith('12-25')) continue;
        }
        const cap = ex ? ex.cap : t.cap;
        const base = t.id === 'sunset' ? 0.9 : t.id === 'luau' ? 0.12 : t.id === 'manta' ? 0.25 : t.id === 'charter' ? 1 : 0.72;
        const ahead = Math.max(0, (date - MK.today) / 864e5);
        const fill = ex ? 0 : Math.min(1, base * (dow === 0 || dow === 6 ? 1.08 : 1) * Math.max(0.35, 1 - ahead * 0.035) * (0.82 + r() * 0.3));
        const booked = t.id === 'charter' ? 1 : Math.round(cap * fill);
        out.push({ key: `${t.id}-${tm}`, t, tm, cap, booked, held: r() > 0.7 ? Math.ceil(r() * 3) : 0, guide: ['Ikaika N.', 'Malia K.', 'Keoni P.', 'Captain Ana L.'][Math.floor(r() * 4)] });
      }
    }
    return out.sort((a, b) => a.tm.localeCompare(b.tm));
  };

  /* ---------- bookings: one per order line, plus the parties on every manifest ---------- */
  const NOTES = ['', '', '', '', 'Vegetarian', 'Weak swimmer', 'Celebrating anniversary', 'Needs hotel pickup', 'Shellfish allergy', ''];
  const CH = [['Website', 'main'], ['Website', 'main'], ['Website', 'main'], ['Website', 'whales'], ['Phone', 'Tina Alvarez'], ['Phone', 'Marcus Bell'], ['Reseller', 'Aloha Concierge'], ['Reseller', 'Waikiki Beach Desk'], ['Embed', 'Halekai Hotel']];
  const started = (date, tm) => { const [h, m] = tm.split(':').map(Number); const at = new Date(date); at.setHours(h, m); return at - Date.now() < 36e5; };
  const checked = (date, tm, r) => (date < MK.today ? r > 0.05 : MK.sameDay(date, MK.today) && started(date, tm) ? r > 0.25 : false);
  const chFields = (ch, v) => (ch === 'Website' ? { site: v } : ch === 'Phone' ? { rep: v } : { partner: v });
  const rawManifest = (dep, date, off) => {
    const r = MK.rng(MK.hash('m' + dep.key + MK.dayKey(date)));
    const rows = []; let left = dep.t.id === 'charter' ? 6 : dep.booked; let n = 0;
    while (left > 0 && n < 40) {
      const party = dep.t.id === 'charter' ? 6 : Math.min(left, 1 + Math.floor(r() * 4));
      let [ch, v] = CH[Math.floor(r() * CH.length)];
      if (v === 'whales' && dep.t.id !== 'whale') v = 'main';
      const kids = dep.t.id === 'charter' ? 0 : party >= 3 ? Math.floor(r() * 2) : 0;
      rows.push({ name: D.nameAt(r), party, a: dep.t.id === 'charter' ? 1 : party - kids, k: kids, ch, ...chFields(ch, v), note: NOTES[Math.floor(r() * NOTES.length)], phone: `(808) 555-01${String(Math.floor(r() * 90) + 10)}`, inn: checked(date, dep.tm, r()), rnd: r(), off });
      left -= party; n++;
    }
    return rows;
  };
  const statusOf = (b, o) => {
    if (o && /Cancel|^Refunded/.test(o.status)) return 'Cancelled';
    if (o && o.status === 'Awaiting payment') return 'Pending payment';
    if (b.off < 0) return b.inn ? 'Completed' : 'No-show';
    if (b.off === 0 && b.inn) return 'Checked in';
    return 'Confirmed';
  };
  D.reg = {}; D.bookings = [];
  const syn = [];
  const realRows = [];
  D.orders.forEach((o) => o.lines.forEach((l, li) => {
    const t = D.tour(l.t); const c = D.cust(o.c); const date = MK.addDays(MK.today, l.d);
    const b = { real: true, id: `${o.id}-${li + 1}`, order: o.id, c: o.c, name: c.name, party: t.unit ? 6 : l.a + l.k, a: l.a, k: l.k, ch: o.ch, site: o.site, rep: o.rep, partner: o.partner, note: '', phone: c.phone, inn: checked(date, l.tm, (MK.hash(o.id) % 100) / 100), off: l.d, ago: o.ago, t, tm: l.tm, date };
    b.status = statusOf(b, o); realRows.push(b);
  }));
  for (let off = -3; off <= 10; off++) {
    const date = MK.addDays(MK.today, off); const k = MK.dayKey(date);
    for (const dep of D.departures(date)) {
      let rows = rawManifest(dep, date, off);
      const real = realRows.filter((b) => b.t.id === dep.t.id && b.tm === dep.tm && b.off === off && b.status !== 'Cancelled');
      if (real.length) { let need = real.reduce((s2, b) => s2 + b.party, 0); while (need > 0 && rows.length) need -= rows.pop().party; rows = [...real, ...rows]; }
      rows.forEach((x) => { x.t = dep.t; x.tm = dep.tm; x.date = date; x.dep = dep; if (!x.real) syn.push(x); });
      D.reg[k + '|' + dep.key] = rows;
    }
  }
  syn.forEach((x) => (x.ago = 5300 + Math.max(0, -x.off) * 1440 + Math.floor(x.rnd * 38 * 1440)));
  syn.sort((a, b) => a.ago - b.ago).forEach((x, i) => {
    x.order = String(D.nextOrder - 16 - i); x.id = x.order + '-1'; x.c = 'x' + x.order; x.status = statusOf(x);
    const parts = x.name.split(' ');
    const slug = (w) => w.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
    D.xcust[x.c] = { id: x.c, name: x.name, email: `${slug(parts[0])}.${slug(parts[1] || 'guest')}@example.com`, phone: x.phone, orders: 1, ltv: Math.round(x.party * x.t.price * 1.05), last: Math.max(0, -x.off), tags: x.note === 'Celebrating anniversary' ? ['Anniversary'] : [], src: D.chLabel(x) };
  });
  D.bookings = [...realRows, ...syn];
  D.booking = (id) => D.bookings.find((b) => b.id === id);
  D.bookingsOf = (orderId) => D.bookings.filter((b) => b.order === orderId);
  D.manifest = (dep, date) => D.reg[MK.dayKey(date) + '|' + dep.key] || rawManifest(dep, date, Math.round((date - MK.today) / 864e5)).map((x, i) => ({ ...x, t: dep.t, tm: dep.tm, date, order: String(2400 + i), id: `${2400 + i}-1`, status: 'Confirmed' }));
  const synCache = {};
  function synthOrder(id) {
    if (synCache[id]) return synCache[id];
    const b = D.bookings.find((x) => x.order === id && !x.real); if (!b) return null;
    return (synCache[id] = { id, c: b.c, ago: b.ago, ch: b.ch, site: b.site, rep: b.rep, partner: b.partner, status: b.status === 'Cancelled' ? 'Cancelled' : 'Paid', method: b.ch === 'Reseller' ? 'Reseller invoice' : b.ch === 'Phone' ? 'Card (MOTO)' : ['Card', 'Apple Pay', 'Google Pay', 'Card'][+id % 4], lines: [{ t: b.t.id, d: b.off, tm: b.tm, a: b.a, k: b.k }], landing: b.ch === 'Website' ? `/tours/${b.t.slug}` : '', utm: b.ch === 'Website' ? ['google / organic', 'direct', 'google / cpc', 'facebook / social'][+id % 4] : '', synth: true });
  }

  D.notifs = [
    { ic: 'ticket', tone: 'ok', kind: 'Bookings', t: 'New booking · Sunset Sail, today 5:15 PM', b: 'Maya Thompson booked 2 adults + 1 child via kaioceanhawaii.com · $430.89', m: 4, unread: true, href: '#order-4604' },
    { ic: 'alert', tone: 'warn', kind: 'Bookings', t: 'Sunset Sail is 96% full today', b: 'Only 2 seats left on the 5:15 PM departure. Consider opening a waitlist.', m: 9, unread: true, href: '#tour-sunset' },
    { ic: 'link', tone: 'info', kind: 'Payments', t: 'Payment link opened by Daniel Okafor', b: 'Order #4603 · $412.50 · seats held until 3:40 PM', m: 14, unread: true, href: '#order-4603' },
    { ic: 'shield', tone: 'warn', kind: 'Websites', t: 'konanightdives.com is waiting on DNS', b: 'We can’t see the A record yet. Most registrars update within an hour.', m: 45, unread: true, href: '#site-kona' },
    { ic: 'dollar', tone: 'ok', kind: 'Payments', t: 'Payout of $18,442.16 is on the way', b: 'Expected in your bank account ending 4021 tomorrow.', m: 180, unread: false, href: '#payments' },
    { ic: 'refresh', tone: 'info', kind: 'Bookings', t: 'Kona Reef Co. updated availability', b: 'Manta Ray Night Snorkel: Tuesdays are now closed through January.', m: 260, unread: false, href: '#tour-manta' },
    { ic: 'rocket', tone: 'ok', kind: 'Websites', t: 'kaioceanhawaii.com published (v128)', b: '3 pages changed by Leilani Kahale · deployed in 38 s', m: 300, unread: false, href: '#site-main' },
    { ic: 'xc', tone: 'danger', kind: 'Payments', t: 'Refund issued · #4595', b: 'Weather cancellation, full refund of $283.31 to Olivia Brooks.', m: 1300, unread: false, href: '#order-4595' },
    { ic: 'userplus', tone: 'info', kind: 'System', t: 'Priya Shah accepted your invite', b: 'Role: Accountant', m: 1500, unread: false, href: '#team' },
    { ic: 'mail', tone: 'mute', kind: 'System', t: 'Reminder emails sent', b: '86 guests received their 24-hour reminder for tomorrow’s departures.', m: 1560, unread: false, href: '#emails' },
    { ic: 'star', tone: 'ok', kind: 'Bookings', t: 'Aloha Concierge sold 14 tickets this week', b: 'Commission owed: $206.40 at 15%.', m: 2900, unread: false, href: '#network' }
  ];



  D.team = [
    { name: 'Leilani Kahale', email: 'leilani@kaiocean.example', role: 'Owner', last: 'Now', status: 'Active' },
    { name: 'Marcus Bell', email: 'marcus@kaiocean.example', role: 'Admin', last: '2 hr ago', status: 'Active' },
    { name: 'Tina Alvarez', email: 'tina@kaiocean.example', role: 'Sales rep', last: '6 min ago', status: 'Active' },
    { name: 'Ikaika Nakamura', email: 'ikaika@kaiocean.example', role: 'Captain / check-in', last: 'Today, 6:12 AM', status: 'Active' },
    { name: 'Priya Shah', email: 'priya@ledgerworks.example', role: 'Accountant', last: 'Yesterday', status: 'Active' },
    { name: 'Malia Kekona', email: 'malia@kaiocean.example', role: 'Guide', last: '—', status: 'Invited' }
  ];
  D.roles = ['Owner', 'Admin', 'Sales rep', 'Captain / check-in', 'Guide', 'Accountant'];
  D.perms = [
    ['Orders & payments', ['full', 'full', 'full', 'view', 'none', 'view']],
    ['Refunds', ['full', 'full', 'none', 'none', 'none', 'view']],
    ['Bookings & manifests', ['full', 'full', 'full', 'full', 'view', 'view']],
    ['Check-in guests', ['full', 'full', 'full', 'full', 'full', 'none']],
    ['Point of sale', ['full', 'full', 'full', 'none', 'none', 'none']],
    ['Customers', ['full', 'full', 'full', 'view', 'none', 'view']],
    ['Tours & pricing', ['full', 'full', 'view', 'view', 'view', 'view']],
    ['Availability', ['full', 'full', 'view', 'full', 'view', 'none']],
    ['Websites & domains', ['full', 'full', 'none', 'none', 'none', 'none']],
    ['Reports', ['full', 'full', 'view', 'none', 'none', 'full']],
    ['Payment setup & payouts', ['full', 'view', 'none', 'none', 'none', 'view']],
    ['Team & roles', ['full', 'full', 'none', 'none', 'none', 'none']]
  ];

  D.templates = [
    { id: 'confirm', name: 'Booking confirmation', when: 'Right after payment', ch: 'Email', subj: 'You’re booked: {{tour.name}} on {{booking.date}}', on: true },
    { id: 'paylink', name: 'Payment link', when: 'Sent from point of sale', ch: 'Email + SMS', subj: 'Complete your booking with {{account.name}}', on: true },
    { id: 'remind24', name: 'Reminder, 24 hours before', when: '24 h before departure', ch: 'Email', subj: 'Tomorrow: {{tour.name}} at {{booking.time}}', on: true },
    { id: 'remind2', name: 'Reminder, 2 hours before', when: '2 h before departure', ch: 'SMS', subj: 'See you at {{tour.meeting_point}} at {{booking.checkin_time}}', on: true },
    { id: 'weather', name: 'Weather reschedule', when: 'Sent when you cancel a session', ch: 'Email + SMS', subj: 'Change to your {{tour.name}} booking', on: true },
    { id: 'cancel', name: 'Cancellation', when: 'Booking cancelled', ch: 'Email', subj: 'Your booking {{order.number}} was cancelled', on: true },
    { id: 'refund', name: 'Refund issued', when: 'Refund processed', ch: 'Email', subj: 'Your refund of {{refund.amount}} is on the way', on: true },
    { id: 'thanks', name: 'Thank you + review request', when: '3 h after the tour ends', ch: 'Email', subj: 'Mahalo for sailing with us, {{customer.first_name}}', on: false },
    { id: 'voucher', name: 'Reseller voucher', when: 'Reseller sale confirmed', ch: 'Email', subj: 'Voucher {{order.number}} · {{tour.name}}', on: true },
    { id: 'login', name: 'Dashboard sign-in code', when: 'System · cannot be turned off', ch: 'Email', subj: 'Your Makana sign-in code is {{code}}', on: true, sys: true }
  ];

  D.partners = {
    suppliers: [
      { name: 'Kona Reef Co.', island: 'Hawaiʻi Island', tours: 3, sell: 2, comm: '20%', sync: 'Live', sales30: 12232 },
      { name: 'Ohana Luau Partners', island: 'Oʻahu', tours: 2, sell: 1, comm: '15%', sync: 'Live', sales30: 33340 },
      { name: 'Maui Sky Zipline', island: 'Maui', tours: 4, sell: 0, comm: '18%', sync: 'Request sent', sales30: 0 }
    ],
    resellers: [
      { name: 'Aloha Concierge', kind: 'Activity desk', tours: 6, comm: '15%', sales30: 21480, owed: 3222, terms: 'Net 15' },
      { name: 'Waikiki Beach Desk', kind: 'Beach kiosk', tours: 4, comm: '12%', sales30: 9640, owed: 1156.8, terms: 'Weekly' },
      { name: 'Halekai Hotel', kind: 'Hotel (embed)', tours: 5, comm: '10%', sales30: 7310, owed: 731, terms: 'Monthly' },
      { name: 'Island Hopper Travel', kind: 'Online agency', tours: 3, comm: '20%', sales30: 0, owed: 0, terms: 'Pending approval' }
    ]
  };

  D.promos = [
    { code: 'MAHALO10', off: '10% off', uses: 214, limit: '—', valid: 'Always', applies: 'All tours', status: 'Active' },
    { code: 'WHALES26', off: '$15 off per order', uses: 61, limit: '500', valid: 'Dec 15 – Apr 15', applies: 'Whale Watch Cruise', status: 'Scheduled' },
    { code: 'KAMAAINA', off: '15% off', uses: 388, limit: '—', valid: 'Always', applies: 'Own tours · ID at check-in', status: 'Active' },
    { code: 'BLACKFRI', off: '25% off', uses: 492, limit: '500', valid: 'Nov 27 – Dec 1', applies: 'All tours', status: 'Expired' }
  ];
  D.autos = [
    { id: 'a1', name: 'Book 30+ days ahead', val: 10, kind: '% off', cond: 'lead', n: 30, applies: 'Own tours', combine: false, on: true, used: 612 },
    { id: 'a2', name: 'Groups of 8 or more', val: 12, kind: '% off', cond: 'group', n: 8, applies: 'All tours', combine: true, on: true, used: 88 },
    { id: 'a3', name: 'Last-minute seats', val: 15, kind: '% off', cond: 'fill', n: 50, applies: 'Own tours', combine: false, on: false, used: 0 },
    { id: 'a4', name: 'Second tour in the same order', val: 20, kind: '$ off', cond: 'multi', n: 2, applies: 'All tours', combine: true, on: true, used: 143 }
  ];
  D.autoCond = { lead: (n) => `Booked ${n}+ days before departure`, group: (n) => `${n} or more guests in one booking`, fill: (n) => `Departure under ${n}% full, 24 hours before`, multi: (n) => `${n} or more tours in one order`, dow: () => 'Departures on Mon–Thu', first: () => 'Customer’s first booking' };
  D.giftcards = [
    { id: 'g1', code: '7KQ2-M4XD', bal: 150, orig: 200, buyer: 'Aisha Rahman', to: 'Lena Rahman', email: 'lena.r@example.com', issued: 'Nov 18', exp: 'Nov 18, 2031', status: 'Active', hist: [['Purchased on kaioceanhawaii.com', 200, 'Nov 18'], ['Used on order #4598', -50, 'Today']] },
    { id: 'g2', code: 'P9ZD-2RWA', bal: 250, orig: 250, buyer: 'Lucas Martin', to: 'Jen Martin', email: 'jen.m@example.ca', issued: 'Dec 2', exp: 'Dec 2, 2031', status: 'Active', hist: [['Purchased on kaioceanhawaii.com', 250, 'Dec 2']] },
    { id: 'g3', code: '4HWX-Q8LT', bal: 0, orig: 100, buyer: 'Grace Lee', to: 'Grace Lee', email: 'grace.lee@example.com', issued: 'Oct 7', exp: 'Oct 7, 2031', status: 'Used', hist: [['Issued by Leilani Kahale · service recovery', 100, 'Oct 7'], ['Used on order #3712', -100, 'Oct 30']] },
    { id: 'g4', code: 'ZT3M-9CVE', bal: 75, orig: 75, buyer: 'Kai Ocean Adventures', to: 'Halekai Hotel concierge', email: 'concierge@halekaihotel.example', issued: 'Nov 30', exp: 'Nov 30, 2027', status: 'Active', hist: [['Issued by Marcus Bell · partner thank-you', 75, 'Nov 30']] }
  ];

  /* ---------- catalog extras: add-on library, question types, custom fields, per-tour content ---------- */
  D.addons = [
    { id: 'pickup', name: 'Waikiki hotel pickup', desc: 'Air-conditioned van from 6 Waikiki stops. Pickup 45 minutes before departure.', price: 20, per: 'guest', max: '', stock: '', scene: 'island', ch: [1, 1, 0], q: 'Which pickup stop?' },
    { id: 'photo', name: 'Photo package', desc: 'Every photo our crew takes, delivered by email the next morning.', price: 35, per: 'booking', max: '1', stock: '', scene: 'sunset', ch: [1, 1, 1], q: '' },
    { id: 'maitai', name: 'Mai Tai upgrade', desc: 'Two extra premium cocktails. Guests must be 21 or older.', price: 18, per: 'guest', max: '', stock: '', scene: 'fire', ch: [1, 1, 0], q: '' },
    { id: 'gopro', name: 'GoPro rental', desc: 'Waterproof camera with a 64 GB card you keep.', price: 29, per: 'item', max: '4', stock: '8', scene: 'reef', ch: [1, 1, 0], q: '' },
    { id: 'wetsuit', name: 'Wetsuit top', desc: 'Warmer in the water. Sizes XS to XXL.', price: 10, per: 'item', max: '', stock: '30', scene: 'reef', ch: [1, 1, 1], q: 'Size for each wetsuit' },
    { id: 'catering', name: 'Catering platter', desc: 'Poke, sushi rolls and fruit for up to 12 guests.', price: 240, per: 'booking', max: '2', stock: '', scene: 'island', ch: [1, 1, 0], q: '' },
    { id: 'photographer', name: 'Photographer', desc: 'A pro photographer on board for the whole charter.', price: 300, per: 'booking', max: '1', stock: '1', scene: 'sunset', ch: [0, 1, 0], q: '' }
  ];
  D.addon = (id) => D.addons.find((a) => a.id === id);
  D.perLabel = { guest: 'per guest', booking: 'per booking', item: 'each' };
  D.qtypes = [['short', 'Short answer', 'text'], ['long', 'Paragraph', 'para'], ['number', 'Number', 'hash'], ['weight', 'Weight', 'weight'], ['height', 'Height', 'ruler'], ['select', 'Dropdown', 'chevd'], ['radio', 'Multiple choice', 'radio'], ['checks', 'Checkboxes', 'listcheck'], ['yesno', 'Yes / no', 'toggle'], ['date', 'Date', 'calendar'], ['email', 'Email', 'at'], ['phone', 'Phone', 'phone'], ['file', 'File upload', 'paperclip'], ['consent', 'Agreement', 'shield']];
  D.qtype = (k) => D.qtypes.find((q) => q[0] === k) || D.qtypes[0];
  D.cfields = [
    { key: 'difficulty', label: 'Difficulty', type: 'Dropdown', opts: ['Easy', 'Moderate', 'Challenging'], show: true },
    { key: 'vessel', label: 'Vessel or vehicle', type: 'Text', show: true },
    { key: 'min_age', label: 'Minimum age', type: 'Number', show: true },
    { key: 'wheelchair', label: 'Wheelchair accessible', type: 'Yes / no', show: true },
    { key: 'internal_code', label: 'Accounting code', type: 'Text', show: false }
  ];
  const TX = {};
  const water = (t) => ['sunset', 'turtle', 'whale', 'charter', 'manta', 'kayak'].includes(t.id);
  const Q = (label, type, per, req, extra = {}) => ({ id: 'q' + MK.hash(label + type + per), label, type, per, req, help: '', options: [], unit: '', min: '', max: '', manifest: true, tickets: 'all', ...extra });
  const subtitles = { sunset: 'Two hours under sail off Waikiki with live music and two drinks', turtle: 'Swim with green sea turtles a mile off Waikiki', diamond: 'Watch the sun come up from the summit of Lēʻahi', whale: 'Humpback season on a 49-passenger catamaran', circle: 'A full day on the North Shore, with lunch and a turtle beach stop', charter: 'Your own catamaran and crew for up to 12 guests', manta: 'Float above manta rays feeding at night off Kona', luau: 'A beachfront feast, Polynesian dance and a fire knife show', kayak: 'Paddle to the twin Mokulua islands from Kailua Beach' };
  const mkTx = (t) => {
    const w = water(t);
    const questions = [Q('Hotel or vacation rental', 'short', 'booking', true, { help: 'So we can reach you if plans change' })];
    if (['turtle', 'manta', 'charter'].includes(t.id)) questions.push(Q('Swimming ability', 'select', 'guest', true, { options: ['Strong swimmer', 'Comfortable with a flotation vest', 'Non-swimmer'] }));
    if (t.id === 'turtle') questions.push(Q('Fin size', 'select', 'guest', false, { options: ['Kids XS', 'S', 'M', 'L', 'XL'] }));
    if (t.id === 'kayak') questions.push(Q('Weight', 'weight', 'guest', true, { unit: 'lb', min: '40', max: '275', help: 'Tandem kayaks hold up to 450 lb. We use this to pair paddlers safely.', manifest: true }), Q('Paddling experience', 'radio', 'guest', true, { options: ['First time', 'A few times', 'Confident'] }), Q('Emergency contact phone', 'phone', 'booking', true));
    if (t.id === 'sunset' || t.id === 'luau') questions.push(Q('Is this guest 21 or older?', 'yesno', 'guest', true, { tickets: 'Adult', help: 'Needed to serve alcohol' }));
    if (['sunset', 'luau', 'circle'].includes(t.id)) questions.push(Q('Dietary needs', 'checks', 'guest', false, { options: ['Vegetarian', 'Vegan', 'Gluten-free', 'Shellfish allergy', 'Nut allergy'] }));
    if (t.id === 'diamond') questions.push(Q('I understand the hike includes 175 stairs and a steep trail', 'consent', 'booking', true, { manifest: false }));
    questions.push(Q('Celebrating anything?', 'short', 'booking', false, { manifest: true }));
    const land = !w && t.id !== 'luau';
    return {
      subtitle: subtitles[t.id] || '',
      kbb: w ? ['Not wheelchair accessible', 'Not recommended for pregnant travelers or guests with back problems', 'Children under 13 must be with an adult', 'We sail rain or shine and cancel only for unsafe ocean conditions, with a full refund', 'Bring a towel, sunscreen and a light jacket for the ride back']
        : ['Moderate fitness needed; the trail climbs 560 ft', 'Wear closed-toe shoes with grip', 'Hotel pickup is included from the listed Waikiki stops', 'Bring water; we provide snacks'],
      faq: w ? [{ q: 'Is parking available?', a: 'Yes. Park in the Kewalo Basin lot and bring your ticket to check-in for validation.' }, { q: 'What if I get seasick?', a: 'The catamaran is very stable, but if you are prone to seasickness take medication an hour before boarding.' }, { q: 'Can I bring my own food and drinks?', a: 'Snacks and water are fine. Outside alcohol is not allowed on board.' }]
        : [{ q: 'How hard is the hike?', a: 'It is short but steep, with stairs near the top. Most guests aged 8 to 70 finish comfortably.' }, { q: 'What happens if it rains?', a: 'We go in light rain. If the park closes the trail we offer a new date or a full refund.' }],
      special: w ? 'Check-in closes 10 minutes before departure. Late arrivals can’t be refunded. Look for the coral flag at the blue tent.' : 'Be at your pickup stop 5 minutes early. The van waits 3 minutes, then moves on.',
      offerPickup: land || t.id === 'sunset' || t.id === 'luau',
      pickups: land || t.id === 'sunset' || t.id === 'luau' ? [{ name: 'Hilton Hawaiian Village', addr: 'Rainbow Tower bus stop, 2005 Kālia Rd', time: '−45 min', fee: '' }, { name: 'Waikiki Beach Marriott', addr: 'Kalākaua Ave entrance', time: '−40 min', fee: '' }, { name: 'Hyatt Regency Waikiki', addr: 'Uluniu Ave side, by the taxi stand', time: '−35 min', fee: '' }, { name: 'Royal Hawaiian Center', addr: 'Bus stop on Kalākaua Ave, Building B', time: '−30 min', fee: '' }] : [],
      custom: { difficulty: w ? 'Easy' : 'Moderate', vessel: t.resource, min_age: t.id === 'diamond' ? '8' : t.id === 'luau' ? '0' : '3', wheelchair: t.id === 'luau' ? 'Yes' : 'No', internal_code: 'REV-' + t.id.toUpperCase() },
      images: [{ scene: t.scene, title: `${t.name}`, alt: t.id === 'sunset' ? 'Catamaran under sail at sunset with Diamond Head behind' : `${t.name} with guests on board`, cover: true }, { scene: w ? 'reef' : 'island', title: w ? 'Snorkel stop' : 'Lookout', alt: '' }, { scene: w ? 'whale' : 'ridge', title: w ? 'Humpback breach' : 'Trail at dawn', alt: w ? 'Humpback whale tail above the water' : 'Hiking trail at sunrise' }, { scene: 'island', title: 'Coastline', alt: 'Green island coastline from the water' }, { scene: 'sunset', title: 'Golden hour', alt: 'Sun low over the ocean' }],
      addons: ({ sunset: ['pickup', 'photo', 'maitai'], turtle: ['pickup', 'photo', 'gopro', 'wetsuit'], diamond: ['photo'], whale: ['pickup', 'photo'], circle: ['photo'], charter: ['catering', 'photographer'], manta: ['wetsuit'], luau: ['pickup'], kayak: ['gopro', 'photo'] }[t.id] || []).map((id) => ({ id, on: true })),
      questions,
      policies: {
        disclaimer: { def: false, title: w ? 'Ocean safety disclaimer' : 'Hiking disclaimer', html: w ? '<p>Ocean activities carry risks, including changing conditions, marine life and slippery decks. Guests take part at their own risk and must follow crew instructions at all times.</p><p>Guests with heart conditions, recent surgery or who are pregnant should check with a doctor before booking.</p>' : '<p>Hiking on uneven ground carries a risk of falls and heat illness. Guests take part at their own risk and should bring water and wear proper shoes.</p>' },
        cancel: { def: true, title: 'Cancellation policy', html: '<p>Cancel 24 hours or more before departure for a full refund. Between 12 and 24 hours we refund 50%. Within 12 hours, and for no-shows, there is no refund.</p><p>If we cancel for weather or safety you choose a new date or a full refund.</p>' },
        privacy: { def: true, title: 'Privacy policy', html: '<p>We use your details only to run your tour, send your tickets and reminders, and contact you about changes. We never sell your information.</p>' }
      },
      schedules: t.source === 'resale' ? [] : [t.id === 'whale' ? { id: 's1', name: 'Whale season', from: `${MK.today.getFullYear()}-12-15`, to: `${MK.today.getFullYear() + 1}-04-15`, dows: [0, 1, 2, 3, 4, 5, 6], times: t.times, cap: t.cap, resource: t.resource } : t.id === 'charter' ? { id: 's1', name: 'Charter slots', from: `${MK.today.getFullYear()}-01-01`, to: '', dows: [0, 1, 2, 3, 4, 5, 6], times: t.times, cap: 1, resource: t.resource } : { id: 's1', name: t.id === 'turtle' ? 'Daily snorkel trips' : 'Daily departures', from: `${MK.today.getFullYear()}-01-01`, to: '', dows: [0, 1, 2, 3, 4, 5, 6], times: t.times, cap: t.cap, resource: t.resource }],
      closures: [['Christmas Day', 'Dec 25'], ['New Year’s Day', 'Jan 1']],
      tickets: t.unit ? [] : [{ name: 'Adult', desc: 'Age 13+', price: t.price, on: true, min: '', max: '', id: false }, { name: 'Kamaʻāina adult', desc: 'Hawaii ID at check-in', price: Math.round(t.price * 0.85), on: true, id: true }, { name: 'Child', desc: 'Age 3–12', price: t.child, on: true }, { name: 'Infant', desc: 'Under 3, on a lap', price: 0, on: true, cap: false }, { name: 'Military', desc: 'ID at check-in', price: Math.round(t.price * 0.9), on: false, id: true }],
      rules: [{ name: 'Holiday peak', when: 'Dec 20 – Jan 3 · all tickets', adj: '+15%', on: true, ic: 'calendar' }, { name: 'Early bird', when: 'Booked 30+ days ahead', adj: '−10%', on: true, ic: 'clock' }, { name: 'Groups of 8+', when: 'Per booking', adj: '−12%', on: true, ic: 'users' }, { name: 'Last-minute fill', when: 'Under 50% full, 24 h before', adj: '−15%', on: false, ic: 'zap' }]
    };
  };
  D.tx = (t) => (TX[t.id] ||= mkTx(t));
  D.cats.forEach((c) => { c.img = { snorkel: 'reef', sailing: 'sunset', land: 'ridge', seasonal: 'whale', culture: 'fire', private: 'sunset' }[c.id] || ''; c.gallery = c.id === 'snorkel' ? ['reef', 'night', 'island'] : c.id === 'sailing' ? ['sunset', 'whale'] : []; });

  /* ---------- Makana HQ (platform) ---------- */
  D.requests = [
    { id: 'r1', biz: 'Hanalei Bay Paddle Co.', name: 'Kanoa Medeiros', email: 'kanoa@hanaleipaddle.example', phone: '(808) 555-0108', type: 'Operator', loc: 'Kauaʻi, HI', web: 'hanaleipaddle.example', volume: '400–800 bookings / month', cur: 'Spreadsheets and phone', sells: 'Kayak tours, SUP rentals', ago: 35, status: 'New', checks: [1, 1, 1, 0] },
    { id: 'r2', biz: 'Big Island Lava Treks', name: 'Renee Castillo', email: 'renee@lavatreks.example', phone: '(808) 555-0167', type: 'Operator', loc: 'Hilo, HI', web: 'lavatreks.example', volume: '1,000+ bookings / month', cur: 'Another booking platform', sells: 'Guided hikes, helicopter add-ons', ago: 190, status: 'In review', checks: [1, 1, 1, 1] },
    { id: 'r3', biz: 'Waikiki Activity Hub', name: 'Sam Pereira', email: 'sam@waikikihub.example', phone: '(808) 555-0122', type: 'Reseller', loc: 'Honolulu, HI', web: 'waikikihub.example', volume: '1,000+ bookings / month', cur: 'Custom WordPress plugin', sells: 'Resells 60+ local tours', ago: 600, status: 'New', checks: [1, 0, 1, 1] },
    { id: 'r4', biz: 'Maui Sunrise Cycles', name: 'Ellie Tran', email: 'ellie@example.com', phone: '(808) 555-0181', type: 'Operator + reseller', loc: 'Kula, HI', web: '—', volume: 'Under 100 bookings / month', cur: 'None yet', sells: 'Haleakalā bike descents', ago: 1500, status: 'Needs info', checks: [0, 0, 1, 0] },
    { id: 'r5', biz: 'Kauai Sea Caves Charters', name: 'Leo Fontaine', email: 'leo@seacaves.example', phone: '(808) 555-0144', type: 'Operator', loc: 'Port Allen, HI', web: 'seacaves.example', volume: '100–400 bookings / month', cur: 'Another booking platform', sells: 'Nā Pali boat tours', ago: 4100, status: 'Approved', checks: [1, 1, 1, 1] }
  ];
  D.accounts = [
    { name: 'Kai Ocean Adventures', type: 'Operator + reseller', plan: 'Growth', gmv: 498922, status: 'Active', stripe: 'Enabled', sites: 3, owner: 'Leilani Kahale', since: 'Mar 2026' },
    { name: 'Aloha Concierge', type: 'Reseller', plan: 'Growth', gmv: 214400, status: 'Active', stripe: 'Enabled', sites: 1, owner: 'Ben Akamu', since: 'Apr 2026' },
    { name: 'Kona Reef Co.', type: 'Operator', plan: 'Pro', gmv: 386120, status: 'Active', stripe: 'Enabled', sites: 2, owner: 'Tess Hartley', since: 'Feb 2026' },
    { name: 'Ohana Luau Partners', type: 'Operator', plan: 'Pro', gmv: 612300, status: 'Active', stripe: 'Enabled', sites: 1, owner: 'Manu Fonoti', since: 'Jan 2026' },
    { name: 'Maui Sky Zipline', type: 'Operator', plan: 'Growth', gmv: 142880, status: 'Attention', stripe: 'Restricted', sites: 1, owner: 'Dana Whitfield', since: 'Jun 2026' },
    { name: 'Kauai Sea Caves Charters', type: 'Operator', plan: 'Starter', gmv: 0, status: 'Onboarding', stripe: 'Pending', sites: 0, owner: 'Leo Fontaine', since: 'Dec 2026' },
    { name: 'Halekai Hotel Activities', type: 'Reseller', plan: 'Starter', gmv: 31240, status: 'Active', stripe: 'Enabled', sites: 0, owner: 'Grace Ito', since: 'Aug 2026' }
  ];
  D.services = [
    { n: 'api-gateway', k: 'API Gateway', p95: 42, err: 0.02, inst: '—', ok: true },
    { n: 'booking-api', k: 'Cloud Run', p95: 118, err: 0.04, inst: '6 / 40', ok: true },
    { n: 'availability', k: 'Cloud Run', p95: 64, err: 0.01, inst: '4 / 40', ok: true },
    { n: 'checkout', k: 'Cloud Run', p95: 210, err: 0.09, inst: '3 / 20', ok: true },
    { n: 'stripe-webhooks', k: 'Cloud Functions', p95: 88, err: 0, inst: '2', ok: true },
    { n: 'site-builder', k: 'Cloud Run job', p95: 38200, err: 0, inst: 'queue 2', ok: true },
    { n: 'email-sms', k: 'Cloud Run', p95: 940, err: 1.8, inst: '2 / 10', ok: false },
    { n: 'domain-certs', k: 'Certificate Manager', p95: 0, err: 0, inst: '214 certs', ok: true }
  ];
  D.certs = [
    { d: 'kaioceanhawaii.com', acct: 'Kai Ocean Adventures', st: 'Active', exp: 'Feb 26, 2027' },
    { d: 'konanightdives.com', acct: 'Kai Ocean Adventures', st: 'Waiting on DNS', exp: '—' },
    { d: 'book.konareef.example', acct: 'Kona Reef Co.', st: 'Active', exp: 'Jan 30, 2027' },
    { d: 'mauiskyzip.example', acct: 'Maui Sky Zipline', st: 'Failed: CAA record blocks issuance', exp: '—' },
    { d: 'ohanaluau.example', acct: 'Ohana Luau Partners', st: 'Provisioning', exp: '—' }
  ];
  D.tickets = [
    { id: 'S-2291', sub: 'Stripe says “restricted”, payouts paused', acct: 'Maui Sky Zipline', pri: 'High', st: 'Open', who: 'Jordan Reyes', age: '2 hr' },
    { id: 'S-2290', sub: 'Custom domain stuck on provisioning', acct: 'Ohana Luau Partners', pri: 'Normal', st: 'Waiting on customer', who: 'Jordan Reyes', age: '5 hr' },
    { id: 'S-2287', sub: 'How do I add a kamaʻāina price?', acct: 'Kona Reef Co.', pri: 'Low', st: 'Solved', who: 'Alana Cruz', age: '1 d' },
    { id: 'S-2284', sub: 'Reseller commissions export to QuickBooks', acct: 'Aloha Concierge', pri: 'Normal', st: 'Open', who: 'Unassigned', age: '2 d' }
  ];
  D.audit = [
    { who: 'Leilani Kahale', what: 'Changed price · Sunset Sail adult $119 → $129', ip: '72.253.14.8', m: 60 },
    { who: 'Tina Alvarez', what: 'Sent payment link · #4603', ip: '72.253.14.20', m: 18 },
    { who: 'Marcus Bell', what: 'Closed session · Turtle Canyon Dec 25, all times', ip: '72.253.14.11', m: 240 },
    { who: 'Jordan Reyes (Makana support)', what: 'Viewed account in support mode · 12 min', ip: '34.82.10.4', m: 1440 },
    { who: 'Leilani Kahale', what: 'Invited malia@kaiocean.example as Guide', ip: '72.253.14.8', m: 2000 },
    { who: 'System', what: 'Rotated webhook signing secret', ip: '—', m: 4300 }
  ];
}
