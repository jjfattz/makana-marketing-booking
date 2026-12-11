/** Overview, reports, notifications, promotions, gift cards, partners, add-ons and custom fields. */
import { Hono } from 'hono';
import {
  AlertPrefs,
  Addon,
  AutoDiscount,
  CustomField,
  GiftCard,
  Partner,
  Promo,
  addDays,
  channelLabel,
  fmtDate,
  MONTHS,
  MONTHS_LONG,
  newId,
  nowIso,
  patchOf,
  taxRateOf,
  z,
  type DayKey,
  type Notification,
  type Order,
  type Site,
  type Tour,
  type Member,
  type Customer,
  can
} from '@makana/core';
import type { Platform } from '@makana/platform';
import { P, body, badRequest, conflict, need, notFound, withAccount, type Env } from '../lib.ts';
import { audit, departures, issueGiftCard, primaryDomain, settingsOf, todayFor } from '../booking.ts';
import { localDay } from './sell.ts';

const net = (o: Order) => Math.max(0, o.paid - o.refunded);
const sold = (o: Order) => o.status !== 'cancelled' || o.paid > 0;

/** Notifications this teammate wants on their dashboard: events they turned off in Notification rules are hidden. */
function shown(m: Member & { prefs?: unknown }, list: Notification[]) {
  if (!m.prefs) return list;
  const prefs = AlertPrefs.parse(m.prefs);
  return list.filter((n) => !n.events?.length || n.events.some((e) => prefs.events[e]?.[0] ?? true));
}

export function growRoutes(p: Platform) {
  const r = new Hono<Env>();
  r.use('*', withAccount(p));
  const who = (c: { get: (k: 'member') => Member }) => ({ name: c.get('member').name || c.get('member').email, uid: c.get('member').uid });

  async function ordersBetween(a: string, tz: string, from: DayKey, to: DayKey) {
    const all = await p.db.list<Order>(P.orders(a));
    return all.filter((o) => {
      const d = localDay(o.createdAt, tz);
      return d >= from && d <= to;
    });
  }
  const pctChange = (cur: number, prev: number) => (prev ? (cur - prev) / prev : null);

  /** Per-tour numbers for the tours list: guests and revenue over 30 days, how full the next 7 days are. */
  r.get('/tour-stats', need('catalog'), async (c) => {
    const acct = c.get('account');
    const a = acct.id;
    const today = todayFor(acct);
    const money = can(c.get('role'), 'orders');
    const [orders, deps] = await Promise.all([ordersBetween(a, acct.timezone, addDays(today, -29), today), departures(p, a, today, addDays(today, 6))]);
    const out: Record<string, { guests30: number; revenue30: number | null; full7: number; sessions7: number }> = {};
    const row = (id: string) => (out[id] ??= { guests30: 0, revenue30: money ? 0 : null, full7: 0, sessions7: 0 });
    for (const o of orders) {
      if (!sold(o)) continue;
      const share = o.totals.total ? net(o) / o.totals.total : 0;
      for (const l of o.lines) {
        const s = row(l.tourId);
        s.guests30 += l.guests;
        if (s.revenue30 != null) s.revenue30 += Math.round(l.total * share);
      }
    }
    const caps: Record<string, [number, number]> = {};
    for (const d of deps) {
      const x = (caps[d.tourId] ??= [0, 0]);
      x[0] += d.booked;
      x[1] += d.cap;
      row(d.tourId).sessions7++;
    }
    for (const [id, [b, cap]] of Object.entries(caps)) row(id).full7 = cap ? b / cap : 0;
    return c.json(out);
  });

  /* ---------- overview ---------- */

  r.get('/overview', async (c) => {
    const acct = c.get('account');
    const a = acct.id;
    const tz = acct.timezone;
    const today = todayFor(acct);
    const range = c.req.query('range') === '90' ? 90 : 30;
    const [deps, week, lastWeek, orders, sites, tours, settings, notes] = await Promise.all([
      departures(p, a, today),
      departures(p, a, today, addDays(today, 6)),
      departures(p, a, addDays(today, -7), addDays(today, -1)),
      p.db.list<Order>(P.orders(a)),
      p.db.list<Site>(P.sites(a)),
      p.db.list<Tour>(P.tours(a)),
      settingsOf(p, a),
      p.db.list<Notification>(P.notifications(a), { orderBy: ['at', 'desc'], limit: 30 })
    ]);
    const now = Date.now();
    const in24 = orders.filter((o) => now - Date.parse(o.createdAt) < 864e5 && sold(o));
    const prev24 = orders.filter((o) => { const age = now - Date.parse(o.createdAt); return age >= 7 * 864e5 && age < 8 * 864e5 && sold(o); });
    const soldNow = in24.reduce((s, o) => s + o.totals.total, 0);
    const soldPrev = prev24.reduce((s, o) => s + o.totals.total, 0);
    // Daily paid revenue for the chart and sparklines.
    const byDay = new Map<string, number>();
    for (const o of orders) if (sold(o)) byDay.set(localDay(o.createdAt, tz), (byDay.get(localDay(o.createdAt, tz)) ?? 0) + o.paid);
    const series = Array.from({ length: range }, (_, i) => {
      const d = addDays(today, i - range + 1);
      return { date: d, v: byDay.get(d) ?? 0, partial: d === today };
    });
    const prior = Array.from({ length: range }, (_, i) => byDay.get(addDays(today, i - 2 * range + 1)) ?? 0).reduce((s, v) => s + v, 0);
    const total = series.reduce((s, d) => s + d.v, 0);
    const own = (d: (typeof week)[number]) => d.tour.source === 'own' && d.cap > 1;
    const fill = (list: typeof week) => {
      const cap = list.filter(own).reduce((s, d) => s + d.cap, 0);
      return cap ? list.filter(own).reduce((s, d) => s + d.booked, 0) / cap : 0;
    };
    const fillSpark = await (async () => {
      const span = await departures(p, a, addDays(today, -11), today);
      return Array.from({ length: 12 }, (_, i) => {
        const d = addDays(today, i - 11);
        return Math.round(fill(span.filter((x) => x.date === d)) * 100);
      });
    })();
    const awaiting = orders.filter((o) => o.status === 'awaiting' && !o.archived);
    const guestsToday = deps.reduce((s, d) => s + d.guests, 0);
    const tight = deps.filter((d) => !d.tour.unit && d.cap > 0 && d.cap - d.booked - d.held <= Math.max(3, d.cap * 0.1) && d.time >= '00:00').sort((x, y) => x.cap - x.booked - (y.cap - y.booked))[0];
    // Setup checklist.
    const acctFull = c.get('account');
    const domains = sites.flatMap((s) => s.domains.map((d) => ({ site: s, d })));
    const pendingDomains = domains.filter((x) => !x.d.managed && x.d.status !== 'active');
    const setup = [
      { label: 'Business profile', done: !!(settings.address || acctFull.phone), href: '/settings/account' },
      { label: 'Stripe payouts connected', done: settings.payments.status === 'enabled', href: '/settings/payments' },
      { label: 'First tour published', done: tours.some((t) => t.status === 'active'), href: '/tours' },
      { label: 'Tax rates set', done: taxRateOf(settings) > 0, href: '/settings/taxes' },
      { label: 'Website live', done: sites.some((s) => s.status === 'live'), href: '/websites' },
      ...pendingDomains.map((x) => ({ label: `Point ${x.d.host} at Makana`, done: false, href: `/websites/${x.site.id}?tab=domain` }))
    ];
    // Needs attention.
    const attention: { ic: string; tone: string; title: string; sub: string; href: string; amount?: number }[] = [];
    for (const o of awaiting.slice(0, 3)) {
      const opened = o.payLink?.openedAt;
      attention.push({ ic: 'link', tone: 'warn', title: o.approval?.status === 'waiting' ? 'Reservation waiting for approval' : 'Payment link not paid yet', sub: `#${o.id} · ${o.customer.name}${opened ? ` · opened ${Math.max(1, Math.round((now - Date.parse(opened)) / 6e4))} min ago` : o.payLink ? ' · not opened yet' : ''}`, href: `/orders/${o.id}`, amount: o.totals.total });
    }
    for (const d of week.filter((x) => !x.tour.unit && x.cap && x.booked / x.cap >= 0.9 && x.date <= addDays(today, 2)).slice(0, 2)) {
      attention.push({ ic: 'alert', tone: 'accent', title: `${d.tour.name} almost full`, sub: `${d.date === today ? 'Today' : fmtDate(d.date)} ${d.time} · ${Math.max(0, d.cap - d.booked)} seats left · turn on the waitlist or add a session`, href: `/tours/${d.tourId}?tab=availability` });
    }
    for (const x of pendingDomains.slice(0, 2)) attention.push({ ic: 'globe', tone: 'info', title: 'DNS not detected yet', sub: `${x.d.host} · ${x.d.status === 'issuing-certificate' ? 'issuing the certificate' : 'waiting on DNS'}`, href: `/websites/${x.site.id}?tab=domain` });
    const supplier = notes.find((n) => n.ic === 'refresh' && now - Date.parse(n.at) < 3 * 864e5);
    if (supplier) attention.push({ ic: 'refresh', tone: 'mute', title: 'Supplier changed availability', sub: supplier.body, href: supplier.href });
    // Sales by channel, 30 days.
    const last30 = orders.filter((o) => sold(o) && localDay(o.createdAt, tz) >= addDays(today, -29));
    const mixTotal = last30.reduce((s, o) => s + net(o), 0) || 1;
    const siteRev = new Map<string, number>();
    for (const o of last30) if (o.channel === 'website') siteRev.set(o.siteDomain || 'Website', (siteRev.get(o.siteDomain || 'Website') ?? 0) + net(o));
    const ch = (k: Order['channel']) => last30.filter((o) => o.channel === k).reduce((s, o) => s + net(o), 0);
    const mix = [
      { label: 'Websites', v: ch('website'), subs: [...siteRev.entries()].sort((x, y) => y[1] - x[1]).map(([d, v]) => ({ label: d, v, siteId: sites.find((s) => primaryDomain(s) === d)?.id ?? '' })) },
      { label: 'Phone (POS)', v: ch('phone') },
      { label: 'Resellers', v: ch('reseller') },
      { label: 'Partner embeds', v: ch('embed') }
    ].map((m) => ({ ...m, share: m.v / mixTotal }));
    const daySpark = Array.from({ length: 12 }, (_, i) => byDay.get(addDays(today, i - 11)) ?? 0);
    // Roles that can't see orders get the schedule without any money.
    const money = can(c.get('role'), 'orders');
    return c.json({
      today,
      departures: deps,
      guests: guestsToday,
      tight: tight ? { name: tight.tour.name, left: Math.max(0, tight.cap - tight.booked - tight.held), time: tight.time } : null,
      kpis: {
        sold24: money ? soldNow : 0,
        sold24Change: money ? pctChange(soldNow, soldPrev) : null,
        sold24Spark: money ? daySpark : [],
        fill7: fill(week),
        fill7Change: fill(week) - fill(lastWeek),
        fillSpark,
        openLinks: money ? awaiting.length : 0,
        openLinksAmount: money ? awaiting.reduce((s, o) => s + o.totals.total, 0) : 0
      },
      revenue: money ? { range, series, total, change: pctChange(total, prior) } : null,
      setup,
      setupDismissed: settings.setupDismissed,
      attention: money ? attention : attention.filter((x) => x.ic !== 'link'),
      activity: !money ? [] : orders.sort((x, y) => y.createdAt.localeCompare(x.createdAt)).slice(0, 5).map((o) => ({ id: o.id, name: o.customer.name, tour: o.lines[0]?.tourName ?? '', channel: channelLabel(o), total: o.totals.total, at: o.createdAt, status: o.status })),
      mix: money ? mix : []
    });
  });

  /* ---------- reports ---------- */

  r.get('/reports', need('reports'), async (c) => {
    const acct = c.get('account');
    const a = acct.id;
    const tz = acct.timezone;
    const today = todayFor(acct);
    const days = [7, 30, 90, 365].includes(Number(c.req.query('days'))) ? Number(c.req.query('days')) : 30;
    const from = addDays(today, -(days - 1));
    const prevFrom = addDays(from, -days);
    const tid = c.req.query('tourId') || '';
    const all = (await p.db.list<Order>(P.orders(a))).filter((o) => sold(o) && (!tid || o.lines.some((l) => l.tourId === tid)));
    // With ?tourId=, each order counts only for its share on that tour.
    const share = (o: Order) => {
      if (!tid) return 1;
      const gross = o.lines.reduce((s, l) => s + l.total, 0) || 1;
      return o.lines.filter((l) => l.tourId === tid).reduce((s, l) => s + l.total, 0) / gross;
    };
    const nv = (o: Order): number => Math.round(net(o) * share(o));
    const gv = (o: Order) => (tid ? o.lines.filter((l) => l.tourId === tid).reduce((s, l) => s + l.guests, 0) : o.totals.guests);
    const inRange = all.filter((o) => { const d = localDay(o.createdAt, tz); return d >= from && d <= today; });
    const prev = all.filter((o) => { const d = localDay(o.createdAt, tz); return d >= prevFrom && d < from; });
    const sum = (list: Order[]) => {
      const revenue = list.reduce((s, o) => s + nv(o), 0);
      const paid = list.reduce((s, o) => s + Math.round(o.paid * share(o)), 0);
      const refunded = list.reduce((s, o) => s + Math.round(o.refunded * share(o)), 0);
      const guests = list.reduce((s, o) => s + gv(o), 0);
      return { revenue, orders: list.length, guests, avg: list.length ? Math.round(revenue / list.length) : 0, refundRate: paid ? refunded / paid : 0 };
    };
    const cur = sum(inRange);
    const old = sum(prev);
    // Series by day, week or month.
    let series: { label: string; short: string; v: number; partial?: boolean }[];
    if (days <= 30) {
      series = Array.from({ length: days }, (_, i) => {
        const d = addDays(from, i);
        return { label: fmtDate(d), short: String(Number(d.slice(8))), v: 0, partial: d === today, key: d };
      }) as any;
      const idx = new Map((series as any[]).map((x) => [x.key, x]));
      for (const o of inRange) { const s = idx.get(localDay(o.createdAt, tz)); if (s) s.v += nv(o); }
    } else if (days === 90) {
      series = Array.from({ length: 13 }, (_, i) => {
        const start = addDays(from, i * 7);
        return { label: `Week of ${fmtDate(start)}`, short: fmtDate(start), v: 0, key: start, partial: i === 12 } as any;
      });
      for (const o of inRange) { const d = localDay(o.createdAt, tz); const idx = Math.min(12, Math.floor((Date.parse(d) - Date.parse(from)) / (7 * 864e5))); series[idx].v += nv(o); }
    } else {
      const y = Number(today.slice(0, 4));
      const m = Number(today.slice(5, 7));
      series = Array.from({ length: 12 }, (_, i) => {
        const mm = ((m - 12 + i) % 12 + 12) % 12;
        const yy = y + Math.floor((m - 12 + i) / 12);
        return { label: `${MONTHS_LONG[mm]} ${yy}`, short: MONTHS[mm], v: 0, key: `${yy}-${String(mm + 1).padStart(2, '0')}`, partial: i === 11 } as any;
      });
      const idx = new Map((series as any[]).map((x) => [x.key, x]));
      for (const o of inRange) { const s = idx.get(localDay(o.createdAt, tz).slice(0, 7)); if (s) s.v += nv(o); }
    }
    series = series.map(({ label, short, v, partial }) => ({ label, short, v, partial }));
    // By website, with visits counted by the sites.
    const sites = await p.db.list<Site>(P.sites(a));
    const bySite = await Promise.all(
      sites.map(async (s) => {
        const list = inRange.filter((o) => o.channel === 'website' && o.siteId === s.id);
        const stats = await p.db.list<{ day: string; visits: number }>(`${P.site(a, s.id)}/stats`, { where: [['day', '>=', from]] });
        const visits = stats.reduce((n, x) => n + x.visits, 0);
        const rev = list.reduce((n, o) => n + nv(o), 0);
        return { id: s.id, name: s.name, domain: primaryDomain(s), live: s.status === 'live', visits, orders: list.length, rate: visits ? list.length / visits : 0, revenue: rev, share: cur.revenue ? rev / cur.revenue : 0 };
      })
    );
    // By tour.
    const tours = await p.db.list<Tour>(P.tours(a));
    const tourRev = new Map<string, number>();
    const tickets = new Map<string, number>();
    for (const o of inRange) {
      const gross = o.lines.reduce((s, l) => s + l.total, 0) || 1;
      for (const l of o.lines) {
        if (tid && l.tourId !== tid) continue;
        tourRev.set(l.tourId, (tourRev.get(l.tourId) ?? 0) + Math.round((net(o) * l.total) / gross));
        for (const t of l.tickets) tickets.set(t.name, (tickets.get(t.name) ?? 0) + (t.id === 'unit' ? t.qty * (l.guests - (l.tickets.find((x) => x.id === 'extra')?.qty ?? 0)) : t.qty));
      }
    }
    const byTour = tours.map((t) => ({ id: t.id, name: t.name, source: t.source, v: tourRev.get(t.id) ?? 0 })).filter((t) => t.v > 0).sort((x, y) => y.v - x.v);
    // By channel.
    const group = (f: (o: Order) => boolean) => { const l = inRange.filter(f); return { orders: l.length, revenue: l.reduce((s, o) => s + nv(o), 0) }; };
    const reps = new Set(inRange.filter((o) => o.channel === 'phone').map((o) => o.rep));
    const resellers = new Set(inRange.filter((o) => o.channel === 'reseller').map((o) => o.partner));
    const embeds = new Set(inRange.filter((o) => o.channel === 'embed').map((o) => o.partner));
    const byChannel = [
      ...bySite.filter((s) => s.orders).map((s) => ({ channel: 'Website', detail: s.domain, ...group((o) => o.channel === 'website' && o.siteId === s.id) })),
      { channel: 'Phone (POS)', detail: `${reps.size} rep${reps.size === 1 ? '' : 's'}`, ...group((o) => o.channel === 'phone') },
      { channel: 'Resellers', detail: `${resellers.size} partner${resellers.size === 1 ? '' : 's'}`, ...group((o) => o.channel === 'reseller') },
      { channel: 'Partner embeds', detail: [...embeds].join(', ') || '—', ...group((o) => o.channel === 'embed') }
    ].map((x) => ({ ...x, share: cur.revenue ? x.revenue / cur.revenue : 0 }));
    // Commissions: what you pay resellers, and what you earn reselling suppliers' tours.
    const partners = await p.db.list<Partner>(P.partners(a));
    const commissions = [
      ...partners.filter((x) => x.kind === 'reseller').map((x) => {
        const l = inRange.filter((o) => o.partnerId === x.id);
        return { name: x.name, kind: 'You pay · reseller', sales: l.reduce((s, o) => s + nv(o), 0), rate: x.commission, amount: l.reduce((s, o) => s + o.commission, 0) };
      }),
      ...partners.filter((x) => x.kind === 'supplier').map((x) => {
        const ts = tours.filter((t) => t.source === 'resale' && t.resale.supplier === x.name);
        const s = ts.reduce((n, t) => n + (tourRev.get(t.id) ?? 0), 0);
        return { name: x.name, kind: 'You earn · supplier', sales: s, rate: x.commission, amount: Math.round((s * x.commission) / 100) };
      })
    ].filter((x) => x.sales > 0);
    const allGuests = [...tickets.values()].reduce((s, n) => s + n, 0) || 1;
    const byTicket = [...tickets.entries()].map(([name, n]) => ({ name, share: n / allGuests })).sort((x, y) => y.share - x.share);
    return c.json({ days, from, to: today, tourId: tid || null, kpis: cur, prev: old, series, bySite, byTour, byChannel, commissions, byTicket });
  });

  /* ---------- notifications ---------- */

  r.get('/notifications', async (c) => {
    const uid = c.get('member').uid;
    const list = shown(c.get('member'), await p.db.list<Notification>(P.notifications(c.get('account').id), { orderBy: ['at', 'desc'], limit: Number(c.req.query('limit') ?? 100) }));
    return c.json({ rows: list.map((n) => ({ ...n, unread: !n.readBy.includes(uid) })), unread: list.filter((n) => !n.readBy.includes(uid)).length });
  });
  r.post('/notifications/read', async (c) => {
    const a = c.get('account').id;
    const uid = c.get('member').uid;
    const b = await body(c, z.object({ ids: z.array(z.string()).optional() }));
    const list = await p.db.list<Notification>(P.notifications(a));
    for (const n of list) if ((!b.ids || b.ids.includes(n.id)) && !n.readBy.includes(uid)) await p.db.update(P.notification(a, n.id), { readBy: [...n.readBy, uid] });
    return c.json({ ok: true });
  });

  /* ---------- shell: sidebar counts and the command palette ---------- */

  r.get('/nav', async (c) => {
    const a = c.get('account').id;
    const role = c.get('role');
    const uid = c.get('member').uid;
    const [orders, notes, tours] = await Promise.all([can(role, 'orders') ? p.db.list<Order>(P.orders(a)) : Promise.resolve([] as Order[]), p.db.list<Notification>(P.notifications(a), { orderBy: ['at', 'desc'], limit: 100 }), p.db.list<Tour>(P.tours(a))]);
    const first = tours.filter((t) => t.status === 'active' && t.images.length).sort((x, y) => x.createdAt.localeCompare(y.createdAt))[0];
    return c.json({
      image: first?.images[0]?.src ?? null,
      attention: orders.filter((o) => !o.archived && (o.status === 'awaiting' || o.status === 'deposit')).length,
      unread: shown(c.get('member'), notes).filter((n) => !n.readBy.includes(uid)).length
    });
  });
  r.get('/search', async (c) => {
    const a = c.get('account').id;
    const role = c.get('role');
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const has = (...xs: (string | undefined)[]) => !q || xs.some((x) => (x ?? '').toLowerCase().includes(q));
    const num = q.replace(/^#/, '');
    const [tours, orders, customers] = await Promise.all([
      can(role, 'catalog') ? p.db.list<Tour>(P.tours(a)) : Promise.resolve([] as Tour[]),
      can(role, 'orders') ? p.db.list<Order>(P.orders(a)) : Promise.resolve([] as Order[]),
      can(role, 'customers') ? p.db.list<Customer>(P.customers(a)) : Promise.resolve([] as Customer[])
    ]);
    const ord = orders
      .filter((o) => (/^\d+$/.test(num) ? o.id.startsWith(num) : has(o.customer.name, o.customer.email)))
      .sort((x, y) => y.number - x.number)
      .slice(0, q ? 8 : 5);
    return c.json({
      tours: tours.filter((t) => has(t.name, t.slug)).slice(0, 8).map((t) => ({ id: t.id, name: t.name, status: t.status })),
      orders: ord.map((o) => ({ id: o.id, name: o.customer.name, status: o.status, source: channelLabel(o) })),
      customers: customers
        .filter((x) => has(x.name, x.email, x.phone))
        .sort((x, y) => (y.lastBooking ?? '').localeCompare(x.lastBooking ?? ''))
        .slice(0, q ? 8 : 5)
        .map((x) => ({ id: x.id, name: x.name, email: x.email }))
    });
  });

  /* ---------- promotions ---------- */

  const promoStatus = (x: Promo, today: DayKey) => (x.paused ? 'Paused' : x.to && x.to < today ? 'Expired' : x.limit && x.uses >= x.limit ? 'Expired' : x.from && x.from > today ? 'Scheduled' : 'Active');
  const PromoIn = Promo.omit({ id: true, uses: true, createdAt: true, updatedAt: true });
  r.get('/promos', need('orders'), async (c) => {
    const today = todayFor(c.get('account'));
    const list = await p.db.list<Promo>(P.promos(c.get('account').id));
    return c.json(list.map((x) => ({ ...x, status: promoStatus(x, today) })));
  });
  r.post('/promos', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, PromoIn);
    if ((await p.db.list<Promo>(P.promos(a), { where: [['code', '==', b.code]] })).length) throw conflict(`There’s already a code ${b.code}`);
    const now = nowIso();
    const x: Promo = { ...b, id: newId(10), uses: 0, createdAt: now, updatedAt: now };
    await p.db.set(P.promo(a, x.id), x);
    await audit(p, a, who(c), `Created promo code ${x.code}`);
    return c.json(x, 201);
  });
  r.patch('/promos/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, patchOf(PromoIn));
    const cur = await p.db.get<Promo>(P.promo(a, c.req.param('id')));
    if (!cur) throw notFound('Promo code not found');
    if (b.code && b.code !== cur.code && (await p.db.list<Promo>(P.promos(a), { where: [['code', '==', b.code]] })).length) throw conflict(`There’s already a code ${b.code}`);
    const next = { ...cur, ...b, updatedAt: nowIso() };
    await p.db.set(P.promo(a, cur.id), next);
    return c.json(next);
  });
  r.delete('/promos/:id', need('catalog', 'full'), async (c) => {
    await p.db.delete(P.promo(c.get('account').id, c.req.param('id')));
    return c.json({ ok: true });
  });
  const AutoIn = AutoDiscount.omit({ id: true, used: true, createdAt: true, updatedAt: true });
  r.get('/auto-discounts', need('orders'), async (c) => c.json(await p.db.list<AutoDiscount>(P.autos(c.get('account').id))));
  r.post('/auto-discounts', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, AutoIn);
    const now = nowIso();
    const x: AutoDiscount = { ...b, id: newId(10), used: 0, createdAt: now, updatedAt: now };
    await p.db.set(P.auto(a, x.id), x);
    return c.json(x, 201);
  });
  r.patch('/auto-discounts/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, patchOf(AutoIn));
    const cur = await p.db.get<AutoDiscount>(P.auto(a, c.req.param('id')));
    if (!cur) throw notFound('Discount not found');
    const next = { ...cur, ...b, updatedAt: nowIso() };
    await p.db.set(P.auto(a, cur.id), next);
    return c.json(next);
  });
  r.delete('/auto-discounts/:id', need('catalog', 'full'), async (c) => {
    await p.db.delete(P.auto(c.get('account').id, c.req.param('id')));
    return c.json({ ok: true });
  });

  /* ---------- gift cards ---------- */

  r.get('/gift-cards', need('orders'), async (c) => {
    const a = c.get('account').id;
    const today = todayFor(c.get('account'));
    const list = (await p.db.list<GiftCard>(P.giftcards(a))).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
    const status = (g: GiftCard) => (g.disabled ? 'Disabled' : g.expiresAt && g.expiresAt < today ? 'Expired' : g.balance <= 0 ? 'Used' : 'Active');
    return c.json({ rows: list.map((g) => ({ ...g, status: status(g) })), outstanding: list.filter((g) => status(g) === 'Active').reduce((s, g) => s + g.balance, 0), sold: list.reduce((s, g) => s + g.original, 0) });
  });
  r.post('/gift-cards', need('orders', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ amount: z.number().int().min(100).max(1_000_000), recipient: z.string().trim().min(1).max(120), email: z.string().email().or(z.literal('')).default(''), message: z.string().max(1000).default(''), reason: z.string().max(200).default('Issued by hand'), send: z.boolean().default(true) }));
    const g = await issueGiftCard(p, a, { amount: b.amount, buyer: c.get('account').name, recipient: b.recipient, email: b.email, message: b.message, note: `Issued by ${who(c).name} · ${b.reason}`, by: who(c).name });
    if (b.send && b.email) await p.mailer.send({ to: b.email, subject: `A gift card from ${c.get('account').name}`, text: `${b.message ? `${b.message}\n\n` : ''}Your gift card code is ${g.code} for $${(g.original / 100).toFixed(2)}. Use it at checkout.`, category: 'gift-card' }).catch(() => undefined);
    await audit(p, a, who(c), `Issued gift card ${g.code} · $${(g.original / 100).toFixed(2)}`);
    return c.json(g, 201);
  });
  r.patch('/gift-cards/:id', need('orders', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ adjust: z.number().int().min(-1_000_000).max(1_000_000).optional(), reason: z.string().max(200).default(''), disabled: z.boolean().optional(), recipient: z.string().max(120).optional(), email: z.string().max(200).optional(), expiresAt: z.string().max(10).optional() }));
    const g = await p.db.get<GiftCard>(P.giftcard(a, c.req.param('id')));
    if (!g) throw notFound('Gift card not found');
    const at = nowIso();
    const next: GiftCard = { ...g, updatedAt: at };
    if (b.adjust) {
      if (g.balance + b.adjust < 0) throw badRequest('The balance can’t go below zero');
      next.balance = g.balance + b.adjust;
      next.history = [...g.history, { text: `Adjusted by ${who(c).name}${b.reason ? ` · ${b.reason}` : ''}`, amount: b.adjust, at }];
    }
    if (b.disabled != null) {
      next.disabled = b.disabled;
      next.history = [...next.history, { text: `${b.disabled ? 'Disabled' : 'Re-enabled'} by ${who(c).name}`, amount: 0, at }];
    }
    for (const k of ['recipient', 'email', 'expiresAt'] as const) if (b[k] != null) (next as any)[k] = b[k];
    await p.db.set(P.giftcard(a, g.id), next);
    return c.json(next);
  });
  r.post('/gift-cards/:id/resend', need('orders', 'full'), async (c) => {
    const a = c.get('account').id;
    const g = await p.db.get<GiftCard>(P.giftcard(a, c.req.param('id')));
    if (!g) throw notFound('Gift card not found');
    if (!g.email) throw badRequest('This gift card has no email address');
    await p.mailer.send({ to: g.email, subject: `Your gift card from ${c.get('account').name}`, text: `Your gift card code is ${g.code}. Balance: $${(g.balance / 100).toFixed(2)}.`, category: 'gift-card' });
    return c.json({ ok: true });
  });

  /* ---------- partners ---------- */

  // Which Makana account a partner is (and so where Stripe transfers go) is set by Makana, never by the account.
  const PartnerIn = Partner.omit({ id: true, createdAt: true, updatedAt: true, selling: true, accountId: true });
  r.get('/partners', need('catalog'), async (c) => {
    const acct = c.get('account');
    const today = todayFor(acct);
    const [list, orders, tours] = await Promise.all([p.db.list<Partner>(P.partners(acct.id)), p.db.list<Order>(P.orders(acct.id)), p.db.list<Tour>(P.tours(acct.id))]);
    const from = addDays(today, -29);
    const recent = orders.filter((o) => sold(o) && localDay(o.createdAt, acct.timezone) >= from);
    const before = orders.filter((o) => sold(o) && localDay(o.createdAt, acct.timezone) >= addDays(from, -30) && localDay(o.createdAt, acct.timezone) < from);
    return c.json(
      await Promise.all(list.map(async (x) => {
        if (x.kind === 'reseller') {
          const mine = recent.filter((o) => o.partnerId === x.id);
          const unpaid = orders.filter((o) => o.partnerId === x.id && sold(o) && !o.tags.includes('Commission paid'));
          const tid = c.req.query('tourId');
          const tourSales30 = tid ? mine.reduce((s, o) => s + o.lines.filter((l) => l.tourId === tid).reduce((n, l) => n + l.total, 0), 0) : undefined;
          const prev30 = before.filter((o) => o.partnerId === x.id).reduce((s, o) => s + net(o), 0);
          return { ...x, sales30: mine.reduce((s, o) => s + net(o), 0), prev30, orders30: mine.length, owed: unpaid.reduce((s, o) => s + o.commission, 0), tourSales30 };
        }
        const ts = tours.filter((t) => t.source === 'resale' && t.resale.supplier === x.name);
        let s30 = 0;
        let prev30 = 0;
        for (const o of recent) for (const l of o.lines) if (ts.some((t) => t.id === l.tourId)) s30 += l.total;
        for (const o of before) for (const l of o.lines) if (ts.some((t) => t.id === l.tourId)) prev30 += l.total;
        // Paid automatically through Stripe when they're on Makana with payments on.
        const stripe = x.accountId ? (await settingsOf(p, x.accountId)).payments.status === 'enabled' : false;
        return { ...x, selling: ts.filter((t) => t.status === 'active').length, sales30: s30, prev30, orders30: 0, owed: 0, tourNames: ts.map((t) => t.name), stripe };
      }))
    );
  });
  r.post('/partners', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, PartnerIn);
    const now = nowIso();
    const x: Partner = { ...b, id: newId(10), selling: 0, accountId: '', createdAt: now, updatedAt: now };
    await p.db.set(P.partner(a, x.id), x);
    if (x.email) await p.mailer.send({ to: x.email, subject: `${c.get('account').name} invited you to sell their tours on Makana`, text: `Accept the invite to start selling: ${p.config.dashboardUrl}`, category: 'partner-invite' }).catch(() => undefined);
    await audit(p, a, who(c), `Invited ${x.kind} ${x.name}`);
    return c.json(x, 201);
  });
  r.patch('/partners/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, patchOf(PartnerIn));
    const cur = await p.db.get<Partner>(P.partner(a, c.req.param('id')));
    if (!cur) throw notFound('Partner not found');
    const next = { ...cur, ...b, updatedAt: nowIso() };
    await p.db.set(P.partner(a, cur.id), next);
    return c.json(next);
  });
  /** Marks a reseller's commission as paid. */
  r.post('/partners/:id/settle', need('payments', 'full'), async (c) => {
    const a = c.get('account').id;
    const x = await p.db.get<Partner>(P.partner(a, c.req.param('id')));
    if (!x) throw notFound('Partner not found');
    const orders = (await p.db.list<Order>(P.orders(a), { where: [['partnerId', '==', x.id]] })).filter((o) => !o.tags.includes('Commission paid'));
    let amount = 0;
    for (const o of orders) {
      amount += o.commission;
      await p.db.update(P.order(a, o.id), { tags: [...o.tags, 'Commission paid'] });
    }
    await audit(p, a, who(c), `Recorded commission payout to ${x.name} · $${(amount / 100).toFixed(2)}`);
    return c.json({ amount, orders: orders.length });
  });

  /* ---------- add-ons and custom fields ---------- */

  const AddonIn = Addon.omit({ id: true, createdAt: true, updatedAt: true });
  r.get('/addons', need('catalog'), async (c) => {
    const a = c.get('account').id;
    const [list, tours] = await Promise.all([p.db.list<Addon>(P.addons(a)), p.db.list<Tour>(P.tours(a))]);
    return c.json(list.map((x) => ({ ...x, tours: tours.filter((t) => t.addons.some((y) => y.id === x.id && y.on)).map((t) => ({ id: t.id, name: t.name })) })));
  });
  r.post('/addons', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, AddonIn);
    const now = nowIso();
    const x: Addon = { ...b, id: newId(10), createdAt: now, updatedAt: now };
    await p.db.set(P.addon(a, x.id), x);
    return c.json(x, 201);
  });
  r.patch('/addons/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, patchOf(AddonIn));
    const cur = await p.db.get<Addon>(P.addon(a, c.req.param('id')));
    if (!cur) throw notFound('Add-on not found');
    const next = { ...cur, ...b, updatedAt: nowIso() };
    await p.db.set(P.addon(a, cur.id), next);
    return c.json(next);
  });
  r.delete('/addons/:id', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const id = c.req.param('id');
    for (const t of await p.db.list<Tour>(P.tours(a))) if (t.addons.some((x) => x.id === id)) await p.db.update(P.tour(a, t.id), { addons: t.addons.filter((x) => x.id !== id) });
    await p.db.delete(P.addon(a, id));
    return c.json({ ok: true });
  });
  r.get('/custom-fields', need('catalog'), async (c) => c.json(await p.db.list<CustomField>(P.fields(c.get('account').id))));
  r.put('/custom-fields', need('catalog', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.array(CustomField).max(40));
    const keys = new Set<string>();
    for (const f of b) {
      if (keys.has(f.key)) throw badRequest(`Two fields use the key ${f.key}`);
      keys.add(f.key);
    }
    for (const f of await p.db.list<CustomField>(P.fields(a))) if (!keys.has(f.key)) await p.db.delete(P.field(a, f.key));
    for (const [i, f] of b.entries()) await p.db.set(P.field(a, f.key), { ...f, createdAt: String(i).padStart(3, '0') });
    return c.json(b);
  });

  return r;
}
