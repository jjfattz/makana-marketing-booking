/** Point of sale, orders, bookings, manifests, sessions, customers, messages and exports. */
import { Hono } from 'hono';
import {
  CHANNELS,
  dayOfIso,
  Customer as CustomerSchema,
  Guest,
  ORDER_STATUS,
  BOOKING_STATUS,
  addDays,
  bookingStatus,
  channelLabel,
  channelSource,
  fmtDay,
  newId,
  nowIso,
  sessionKey,
  time12,
  z,
  type Booking,
  type Customer,
  type DayKey,
  type Order,
  type Member,
  type SessionOverride,
  type Site,
  type Tour
} from '@makana/core';
import type { Platform } from '@makana/platform';
import { P, body, badRequest, forbidden, need, notFound, withAccount, type Env } from '../lib.ts';
import {
  accountOf,
  audit,
  cancelBookings,
  cancelPreview,
  chargeCard,
  scopeOf,
  checkIn,
  departures,
  findOrCreateCustomer,
  guestsIn,
  loadOrder,
  markPaid,
  maskCard,
  planGiftCards,
  placeOrder,
  primaryDomain,
  quote,
  refreshCustomer,
  refundOrder,
  reschedule,
  sendMessage,
  sendPayLink,
  sendTemplate,
  settingsOf,
  todayFor
} from '../booking.ts';
import { can } from '@makana/core';
import { emit } from '../webhooks.ts';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^\d{2}:\d{2}$/);
const Card = z.object({ number: z.string().max(30), exp: z.string().max(9), cvc: z.string().max(4), zip: z.string().max(12).optional() });
const LineIn = z.object({
  tourId: z.string(),
  date: day,
  time,
  tickets: z.record(z.string(), z.number().int().min(0).max(500)),
  addons: z.record(z.string(), z.number().int().min(0).max(500)).default({}),
  answers: z.record(z.string(), z.string().max(2000)).default({}),
  guests: z.array(Guest).max(500).optional(),
  pickup: z.string().max(200).default(''),
  note: z.string().max(2000).default('')
});
const NewCustomer = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().or(z.literal('')).default(''), phone: z.string().trim().max(40).default(''), marketing: z.boolean().default(false), tags: z.array(z.string().max(40)).max(30).default([]), note: z.string().max(4000).default('') });
const OrderIn = z.object({
  customerId: z.string().optional(),
  customer: NewCustomer.optional(),
  lines: z.array(LineIn).min(1).max(20),
  pay: z.enum(['link', 'card', 'cash', 'later']),
  card: Card.optional(),
  paymentMethod: z.string().optional(),
  cash: z.object({ kind: z.enum(['Cash', 'Check', 'Traveler’s check']).default('Cash'), received: z.number().int().min(0).optional() }).optional(),
  approval: z.object({ ask: z.string().max(120), reason: z.string().max(500) }).optional(),
  promo: z.string().trim().max(40).default(''),
  giftCards: z.array(z.string().trim().min(1).max(40)).max(5).default([]),
  intoOrder: z.string().optional()
});
const QuoteIn = z.object({
  lines: z.array(LineIn.partial({ answers: true, guests: true, pickup: true, note: true })).min(1).max(20),
  promo: z.string().trim().max(40).default(''),
  customerId: z.string().max(40).optional(),
  giftCards: z.array(z.string().trim().min(1).max(40)).max(5).default([])
});

const CSV = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(',')).join('\n') + '\n';
const dollars = (c: number) => (c / 100).toFixed(2);
/** A session as availability.changed webhooks describe it: what can be booked, not the guide or note. */
const sessionOut = (x: Pick<SessionOverride, 'date' | 'time' | 'closed' | 'extra' | 'cap' | 'prices' | 'channels'>) => ({ date: x.date, time: x.time, closed: x.closed, extra: x.extra, cap: x.cap, prices: x.prices ?? null, channels: x.channels ?? null });

function orderMatches(o: Order, tab: string, channel: string) {
  const byTab: Record<string, (o: Order) => boolean> = {
    all: () => true,
    attn: (x) => x.status === 'awaiting' || x.status === 'deposit',
    paid: (x) => x.status === 'paid',
    ref: (x) => x.status === 'refunded' || x.status === 'partial' || x.status === 'cancelled'
  };
  const byCh = (x: Order) =>
    channel === 'all' ? true : channel === 'web' ? x.channel === 'website' : channel === 'phone' ? x.channel === 'phone' : channel === 'res' ? x.channel === 'reseller' : channel === 'embed' ? x.channel === 'embed' : x.channel === 'website' && x.siteId === channel;
  return (byTab[tab] ?? byTab.all)(o) && byCh(o);
}
function rangeOf(range: string, today: DayKey): [string, string] | null {
  const m = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(range);
  if (m) return [m[1], m[2]];
  const ago = (n: number) => addDays(today, -n);
  switch (range) {
    case 'today': return [today, today];
    case '7': return [ago(6), today];
    case '30': return [ago(29), today];
    case '90': return [ago(89), today];
    case '365': return [ago(364), today];
    case 'month': return [`${today.slice(0, 8)}01`, today];
    case 'lastmonth': {
      const first = `${today.slice(0, 8)}01`;
      const end = addDays(first, -1);
      return [`${end.slice(0, 8)}01`, end];
    }
    case 'year': return [`${today.slice(0, 4)}-01-01`, today];
    default: return null;
  }
}
/** The local day an ISO timestamp falls on in a time zone. */
const localDay = (iso: string, tz: string) => dayOfIso(iso, tz);

export function sellRoutes(p: Platform) {
  const r = new Hono<Env>();
  r.use('*', withAccount(p));
  const who = (c: { get: (k: 'member') => { name: string; email: string; uid: string } }) => {
    const m = c.get('member');
    return { name: m.name || m.email, uid: m.uid };
  };

  /* ---------- sessions and availability ---------- */

  /** Departures on a day: the overview, the manifests page and point of sale. */
  r.get('/departures', need('bookings'), async (c) => {
    const acct = c.get('account');
    const date = c.req.query('date') || todayFor(acct);
    const to = c.req.query('to') || date;
    if (!day.safeParse(date).success || !day.safeParse(to).success) throw badRequest('Use dates like 2026-12-10');
    const deps = await departures(p, acct.id, date, to, { tourId: c.req.query('tourId') || undefined, includeClosed: c.req.query('closed') === '1' });
    return c.json({ today: todayFor(acct), departures: deps });
  });
  /** Free seats per session for a tour over a range of days (date strips, availability calendar). */
  r.get('/tours/:id/availability', need('bookings'), async (c) => {
    const acct = c.get('account');
    const from = c.req.query('from') || todayFor(acct);
    const days = Math.min(120, Math.max(1, Number(c.req.query('days') ?? 14)));
    const deps = await departures(p, acct.id, from, addDays(from, days - 1), { tourId: c.req.param('id'), includeClosed: true });
    return c.json({ today: todayFor(acct), from, days, sessions: deps });
  });
  const SessionIn = z.object({ tourId: z.string(), date: day, time, closed: z.boolean().optional(), extra: z.boolean().optional(), cap: z.number().int().min(0).max(10000).nullable().optional(), guide: z.string().max(120).optional(), note: z.string().max(400).optional(), prices: z.record(z.string(), z.number().int().min(0)).nullable().optional(), channels: z.object({ web: z.boolean(), pos: z.boolean(), resale: z.boolean() }).nullable().optional() });
  /** Close, reopen, resize, reprice or add one session. */
  r.put('/sessions', need('availability', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, SessionIn);
    const id = sessionKey(b.tourId, b.date, b.time);
    const cur = await p.db.get<SessionOverride>(P.session(a, id));
    const next: SessionOverride = { id, tourId: b.tourId, date: b.date, time: b.time, closed: b.closed ?? cur?.closed ?? false, extra: b.extra ?? cur?.extra ?? false, cap: b.cap !== undefined ? b.cap : cur?.cap ?? null, guide: b.guide ?? cur?.guide ?? '', note: b.note ?? cur?.note ?? '', updatedAt: nowIso(), updatedBy: who(c).name };
    const prices = b.prices === null ? undefined : b.prices ?? cur?.prices;
    const channels = b.channels === null ? undefined : b.channels ?? cur?.channels;
    if (prices && Object.keys(prices).length) next.prices = prices;
    if (channels) next.channels = channels;
    if (!next.closed && !next.extra && next.cap == null && !next.guide && !next.note && !next.prices && !next.channels) await p.db.delete(P.session(a, id));
    else await p.db.set(P.session(a, id), next);
    const tour = await p.db.get<Tour>(P.tour(a, b.tourId));
    const what = b.closed === true ? 'Closed session' : b.closed === false ? 'Reopened session' : b.extra ? 'Added session' : b.prices ? 'Set session prices' : 'Changed session';
    await audit(p, a, who(c), `${what} · ${tour?.name ?? b.tourId} ${fmtDay(b.date)} ${time12(b.time)}${b.cap != null ? ` · ${b.cap} seats` : ''}`);
    const was = sessionOut(cur ?? { date: b.date, time: b.time, closed: false, extra: false, cap: null });
    if (JSON.stringify(was) !== JSON.stringify(sessionOut(next))) await emit(p, a, 'availability.changed', { tourId: b.tourId, sessions: [sessionOut(next)], reason: what });
    return c.json(next);
  });
  /** Change many sessions at once: capacity, guide, close or reopen. Sessions with more guests than a new capacity are skipped. */
  r.post('/sessions/bulk', need('availability', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ tourId: z.string(), from: day, to: day, dows: z.array(z.number().int().min(0).max(6)).min(1), times: z.array(time).min(1), change: z.enum(['cap', 'guide', 'close', 'reopen']), value: z.string().max(120).default('') }));
    if (b.to < b.from || addDays(b.from, 400) < b.to) throw badRequest('Pick a range of up to 400 days');
    const tour = await p.db.get<Tour>(P.tour(a, b.tourId));
    if (!tour) throw notFound('Tour not found');
    const cap = Number(b.value);
    if (b.change === 'cap' && !(cap >= 0)) throw badRequest('Enter a number of seats');
    const deps = await departures(p, a, b.from, b.to, { tourId: tour.id, includeClosed: true });
    let changed = 0;
    const skipped: string[] = [];
    const sessions: ReturnType<typeof sessionOut>[] = [];
    for (const d of deps) {
      const [y, m, dd] = d.date.split('-').map(Number) as [number, number, number];
      if (!b.dows.includes(new Date(Date.UTC(y, m - 1, dd)).getUTCDay()) || !b.times.includes(d.time)) continue;
      if (b.change === 'close' && d.closed) continue;
      if (b.change === 'reopen' && !d.closed) continue;
      if (b.change === 'cap' && d.booked + d.held > cap) {
        skipped.push(`${fmtDay(d.date)} ${time12(d.time)}`);
        continue;
      }
      const id = sessionKey(tour.id, d.date, d.time);
      const cur = await p.db.get<SessionOverride>(P.session(a, id));
      const next: SessionOverride = { id, tourId: tour.id, date: d.date, time: d.time, closed: cur?.closed ?? false, extra: cur?.extra ?? d.extra, cap: cur?.cap ?? null, guide: cur?.guide ?? '', note: cur?.note ?? '', ...(cur?.prices ? { prices: cur.prices } : {}), updatedAt: nowIso(), updatedBy: who(c).name };
      if (b.change === 'cap') next.cap = cap;
      if (b.change === 'guide') next.guide = b.value;
      if (b.change === 'close') next.closed = true;
      if (b.change === 'reopen') next.closed = false;
      await p.db.set(P.session(a, id), next);
      sessions.push(sessionOut(next));
      changed++;
    }
    const what = { cap: `capacity ${cap}`, guide: `guide ${b.value}`, close: 'closed', reopen: 'reopened' }[b.change];
    await audit(p, a, who(c), `Bulk edited ${changed} sessions · ${tour.name} · ${what}`);
    // A guide change doesn't change what can be booked.
    if (sessions.length && b.change !== 'guide') await emit(p, a, 'availability.changed', { tourId: tour.id, sessions, reason: `Bulk edit · ${what}` });
    return c.json({ changed, skipped });
  });
  /** Cancel a session for weather: refunds every booking in full and tells the guests. */
  r.post('/sessions/cancel', need('availability', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ tourId: z.string(), date: day, time, reason: z.string().max(200).default('Weather'), refund: z.enum(['full', 'credit']).default('full'), notify: z.boolean().default(true) }));
    if (!can(c.get('role'), 'refunds', 'full')) throw forbidden('Your role can’t give refunds');
    const id = sessionKey(b.tourId, b.date, b.time);
    const list = (await p.db.list<Booking>(P.bookings(a), { where: [['session', '==', id]] })).filter((x) => x.status !== 'cancelled');
    const orders = [...new Set(list.map((x) => x.orderId))];
    let refunded = 0;
    for (const oid of orders) {
      const res = await cancelBookings(p, a, oid, list.filter((x) => x.orderId === oid).map((x) => x.id), { refund: b.refund === 'credit' ? 'credit' : 'policy', weather: true, reason: b.reason, notify: b.notify, by: who(c).name });
      refunded += res.amount;
    }
    const cur = await p.db.get<SessionOverride>(P.session(a, id));
    const closed: SessionOverride = { ...(cur ?? { id, tourId: b.tourId, date: b.date, time: b.time, extra: false, cap: null, guide: '' }), closed: true, note: b.reason, updatedAt: nowIso(), updatedBy: who(c).name };
    await p.db.set(P.session(a, id), closed);
    await emit(p, a, 'availability.changed', { tourId: b.tourId, sessions: [sessionOut(closed)], reason: `Cancelled · ${b.reason}` });
    await audit(p, a, who(c), `Cancelled session for ${b.reason.toLowerCase()} · ${fmtDay(b.date)} ${time12(b.time)} · ${list.length} bookings`);
    return c.json({ bookings: list.length, orders: orders.length, refunded });
  });

  /* ---------- point of sale ---------- */

  /** Websites for the channel filters on orders and bookings. */
  r.get('/channels', async (c) => {
    const sites = await p.db.list<Site>(P.sites(c.get('account').id));
    return c.json({ sites: sites.map((s) => ({ id: s.id, name: s.name, domain: primaryDomain(s) })) });
  });
  /** What the point of sale needs besides the catalog: who approves reservations and how cards are taken. */
  r.get('/pos/setup', need('pos'), async (c) => {
    const a = c.get('account').id;
    const [members, settings] = await Promise.all([p.db.list<Member>(P.members(a)), settingsOf(p, a)]);
    return c.json({
      approvers: members.filter((m) => m.status === 'active' && (m.role === 'owner' || m.role === 'admin')).map((m) => ({ uid: m.uid, name: m.name || m.email, role: m.role })),
      payments: { kind: p.payments.kind, publishableKey: p.payments.kind === 'stripe' ? (process.env.STRIPE_PUBLISHABLE_KEY ?? '') : '', status: settings.payments.status },
      holdMinutes: settings.checkout.holdMinutes,
      payLater: settings.checkout.payLater,
      taxes: settings.taxes.rates.filter((x) => x.on && !x.tourIds.length).map((x) => ({ name: x.name, rate: x.rate }))
    });
  });
  /**
   * Prices a point-of-sale cart with its discounts. A promo code or gift card that can't be used
   * doesn't fail the quote: `promoError` and `giftError` say why, so the cart still shows a price.
   */
  r.post('/quote', need('pos'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, QuoteIn);
    const customer = b.customerId ? await p.db.get<Customer>(P.customer(a, b.customerId)) : null;
    const q = await quote(p, a, b.lines.map((l) => ({ ...l, addons: l.addons ?? {} })), { force: c.req.query('check') !== '1', sale: { channel: 'phone', promo: b.promo, customer } });
    let giftcards: { code: string; masked: string; amount: number; balance: number }[] = [];
    let giftError = '';
    try {
      giftcards = (await planGiftCards(p, a, b.giftCards, q.totals.total, q.today, q.settings)).map((g) => ({ code: g.code, masked: maskCard(g.code), amount: g.amount, balance: g.balance }));
    } catch (e) {
      giftError = (e as Error).message;
    }
    const due = q.totals.total - giftcards.reduce((s, g) => s + g.amount, 0);
    return c.json({ lines: q.priced.map((x) => x.line), totals: q.totals, taxes: q.taxes, holdMinutes: q.settings.checkout.holdMinutes, discounts: q.discounts, promo: q.promo?.code ?? '', promoError: q.promoError, promoNote: q.promoNote, giftcards, giftError, due });
  });
  r.post('/orders', need('pos', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, OrderIn);
    const settings = await settingsOf(p, a);
    let customer: Customer | null = null;
    if (b.customerId) customer = await p.db.get<Customer>(P.customer(a, b.customerId));
    else if (b.customer) customer = await findOrCreateCustomer(p, a, { ...b.customer, source: 'Phone (POS)' });
    if (!customer) throw badRequest('Choose a customer');
    if (b.pay === 'later' && !settings.checkout.payLater) throw badRequest('Reserving without payment is turned off in Settings');
    const lines = b.lines;
    const { order, bookings } = await placeOrder(p, a, {
      customer,
      channel: 'phone',
      rep: who(c).name,
      lines,
      pay: b.pay,
      method: b.pay === 'cash' ? (b.cash?.kind ?? 'Cash') : undefined,
      // The card is charged inside placeOrder, after the promo code and gift cards check out.
      charge: async (amount, description, scope) => {
        const ch = await chargeCard(p, a, { amount, description, card: b.card, paymentMethod: b.paymentMethod, moto: true, scope });
        return { id: ch.id, method: `Card (MOTO) · ${ch.brand} ${ch.last4}`, record: ch.record };
      },
      promo: b.promo,
      giftCards: b.giftCards,
      approval: b.approval,
      by: who(c),
      intoOrder: b.intoOrder
    });
    await audit(p, a, who(c), b.pay === 'link' ? `Sent payment link · #${order.id}` : `Created order · #${order.id}`);
    return c.json({ order, bookings }, 201);
  });

  /* ---------- orders ---------- */

  r.get('/orders', need('orders'), async (c) => {
    const acct = c.get('account');
    const tab = c.req.query('tab') ?? 'all';
    const channel = c.req.query('channel') ?? 'all';
    const q = (c.req.query('q') ?? '').trim().toLowerCase().replace(/^#/, '');
    const limit = Math.min(200, Number(c.req.query('limit') ?? 50));
    const offset = Math.max(0, Number(c.req.query('offset') ?? 0));
    const range = rangeOf(c.req.query('range') ?? 'all', todayFor(acct));
    let all = await p.db.list<Order>(P.orders(acct.id));
    all = all.filter((o) => !o.archived || c.req.query('archived') === '1');
    if (range) all = all.filter((o) => { const d = localDay(o.createdAt, acct.timezone); return d >= range[0] && d <= range[1]; });
    const base = all.filter((o) => orderMatches(o, 'all', channel));
    const counts = { all: base.length, attn: base.filter((o) => orderMatches(o, 'attn', 'all')).length, paid: base.filter((o) => orderMatches(o, 'paid', 'all')).length, ref: base.filter((o) => orderMatches(o, 'ref', 'all')).length };
    let rows = base.filter((o) => orderMatches(o, tab, 'all'));
    if (q) rows = rows.filter((o) => o.id.startsWith(q) || `${o.customer.name} ${o.customer.email} ${o.customer.phone} ${o.lines.map((l) => l.tourName).join(' ')} ${channelLabel(o)} ${o.tags.join(' ')}`.toLowerCase().includes(q));
    rows.sort((x, y) => y.number - x.number);
    const total = (await p.db.get<{ next: number }>(P.counter(acct.id, 'orders')))?.next ?? 1001;
    return c.json({ rows: rows.slice(offset, offset + limit), total: rows.length, counts, allTime: total - 1001 });
  });
  r.get('/orders/:id', need('orders'), async (c) => {
    const a = c.get('account').id;
    const { o, bookings } = await loadOrder(p, a, c.req.param('id'));
    const today = todayFor(c.get('account'));
    const customer = await p.db.get<Customer>(P.customer(a, o.customerId));
    return c.json({ order: o, bookings: bookings.map((b) => ({ ...b, display: bookingStatus(b, today) })), customer, today });
  });
  r.patch('/orders/:id', need('orders', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(), archived: z.boolean().optional() }));
    const { o } = await loadOrder(p, a, c.req.param('id'));
    const next = { ...o, ...b, updatedAt: nowIso() };
    await p.db.set(P.order(a, o.id), next);
    if (b.archived != null) await audit(p, a, who(c), `${b.archived ? 'Archived' : 'Unarchived'} order · #${o.id}`);
    return c.json(next);
  });
  r.post('/orders/:id/notes', need('orders', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ text: z.string().trim().min(1).max(2000) }));
    const { o } = await loadOrder(p, a, c.req.param('id'));
    const at = nowIso();
    const next = { ...o, notes: [...o.notes, { by: who(c).name, text: b.text, at }], timeline: [...o.timeline, { ic: 'edit', text: `${who(c).name}: ${b.text}`, at, by: who(c).name }], updatedAt: at };
    await p.db.set(P.order(a, o.id), next);
    return c.json(next);
  });
  r.post('/orders/:id/resend', need('orders', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ email: z.boolean().default(true), sms: z.boolean().default(true), link: z.boolean().default(false) }));
    const { o } = await loadOrder(p, a, c.req.param('id'));
    if (b.link) {
      if (o.status !== 'awaiting' || !o.payLink) throw badRequest('This order has no open payment link');
      await sendPayLink(p, a, o);
    } else await sendTemplate(p, a, 'confirm', o, {}, { email: b.email, sms: b.sms });
    const at = nowIso();
    await p.db.set(P.order(a, o.id), { ...o, timeline: [...o.timeline, { ic: b.link ? 'link' : 'send', text: b.link ? 'Payment link resent' : `Tickets resent${b.email ? ' by email' : ''}${b.sms ? `${b.email ? ' and' : ' by'} text` : ''}`, at, by: who(c).name }], updatedAt: at });
    return c.json({ ok: true });
  });
  r.post('/orders/:id/receipt', need('orders'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ to: z.string().email(), cc: z.string().email().or(z.literal('')).default(''), note: z.string().max(2000).default('') }));
    const { o } = await loadOrder(p, a, c.req.param('id'));
    const acct = await accountOf(p, a);
    const extra = [...(o.discounts ?? []).map((d) => `${d.name}: −$${dollars(d.amount)}`), ...(o.totals.discount && !o.discounts?.length ? [`Discount: −$${dollars(o.totals.discount)}`] : [])];
    const gifts = (o.giftcards ?? []).map((g) => `Gift card ${maskCard(g.code)}: $${dollars(g.amount)}`);
    const text = `${b.note ? `${b.note}\n\n` : ''}Receipt for order #${o.id} from ${acct.name}\n\n${o.lines.map((l) => `${l.tourName} · ${fmtDay(l.date)} ${time12(l.time)} · ${l.guests} guests · $${dollars(l.total)}`).join('\n')}\n\n${extra.map((x) => `${x}\n`).join('')}Tax: $${dollars(o.totals.tax)}\nTotal: $${dollars(o.totals.total)}\n${gifts.map((x) => `${x}\n`).join('')}Paid: $${dollars(o.paid - o.refunded)}`;
    for (const to of [b.to, b.cc].filter(Boolean)) await p.mailer.send({ to, subject: `Receipt for order #${o.id}`, text, category: 'receipt' });
    return c.json({ ok: true });
  });
  r.post('/orders/:id/pay', need('pos', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ how: z.enum(['card', 'cash']), card: Card.optional(), paymentMethod: z.string().optional(), cashKind: z.string().max(40).default('Cash') }));
    const { o } = await loadOrder(p, a, c.req.param('id'));
    const due = o.totals.total - o.paid;
    if (due <= 0) throw badRequest('Nothing is due on this order');
    if (b.how === 'card') {
      const ch = await chargeCard(p, a, { amount: due, description: `Order #${o.id}`, card: b.card, paymentMethod: b.paymentMethod, moto: true, scope: scopeOf(o) });
      return c.json(await markPaid(p, a, o.id, { method: `Card (MOTO) · ${ch.brand} ${ch.last4}`, amount: due, paymentId: ch.id, record: ch.record, by: who(c).name }));
    }
    return c.json(await markPaid(p, a, o.id, { method: b.cashKind, amount: due, by: who(c).name }));
  });
  r.post('/orders/:id/approve', need('orders', 'full'), async (c) => {
    const a = c.get('account').id;
    if (!['owner', 'admin'].includes(c.get('role'))) throw forbidden('Only owners and admins approve reservations');
    const { o } = await loadOrder(p, a, c.req.param('id'));
    if (!o.approval) throw badRequest('Nothing to approve');
    const at = nowIso();
    const next = { ...o, approval: { ...o.approval, status: 'approved' as const }, timeline: [...o.timeline, { ic: 'check', text: `Reservation approved by ${who(c).name}`, at, by: who(c).name }], updatedAt: at };
    await p.db.set(P.order(a, o.id), next);
    return c.json(next);
  });
  r.post('/orders/:id/refund', need('refunds', 'full'), async (c) => {
    const b = await body(c, z.object({ amount: z.number().int().min(1), bookingIds: z.array(z.string()).default([]), reason: z.string().max(200).default('Customer request'), release: z.boolean().default(true), notify: z.boolean().default(true) }));
    const next = await refundOrder(p, c.get('account').id, c.req.param('id'), { ...b, by: who(c).name });
    await audit(p, c.get('account').id, who(c), `Refunded $${dollars(b.amount)} · #${next.id}`);
    return c.json(next);
  });
  r.get('/orders/:id/cancel-preview', need('bookings'), async (c) => {
    const ids = (c.req.query('ids') ?? '').split(',').filter(Boolean);
    return c.json(await cancelPreview(p, c.get('account').id, c.req.param('id'), ids.length ? ids : 'all'));
  });
  r.post('/orders/:id/cancel', need('orders', 'full'), async (c) => {
    const b = await body(c, z.object({ refund: z.enum(['policy', 'full', 'credit', 'none']).default('policy'), reason: z.string().max(200).default('Customer request'), notify: z.boolean().default(true) }));
    if (b.refund !== 'none' && !can(c.get('role'), 'refunds', 'full')) throw forbidden('Your role can’t give refunds. Choose “No refund” or ask an admin.');
    const res = await cancelBookings(p, c.get('account').id, c.req.param('id'), 'all', { ...b, by: who(c).name });
    await audit(p, c.get('account').id, who(c), `Cancelled order · #${res.order.id}`);
    return c.json(res);
  });

  /* ---------- bookings ---------- */

  r.get('/bookings', need('bookings'), async (c) => {
    const acct = c.get('account');
    const today = todayFor(acct);
    const when = c.req.query('when') ?? 'upcoming';
    const tour = c.req.query('tourId') ?? 'all';
    const channel = c.req.query('channel') ?? 'all';
    const status = c.req.query('status') ?? 'all';
    const q = (c.req.query('q') ?? '').trim().toLowerCase().replace(/^#/, '');
    const limit = Math.min(500, Number(c.req.query('limit') ?? 50));
    const where: [string, '>=' | '<' | '==', unknown][] = when === 'upcoming' ? [['date', '>=', today]] : when === 'today' ? [['date', '==', today]] : when === 'past' ? [['date', '<', today]] : [];
    if (tour !== 'all') where.push(['tourId', '==', tour]);
    let rows = await p.db.list<Booking>(P.bookings(acct.id), { where });
    rows = rows.filter((b) =>
      channel === 'all' ? true : channel === 'web' ? b.channel === 'website' : channel === 'phone' ? b.channel === 'phone' : channel === 'res' ? b.channel === 'reseller' : channel === 'embed' ? b.channel === 'embed' : b.channel === 'website' && b.siteId === channel
    );
    let view = rows.map((b) => ({ ...b, display: bookingStatus(b, today) }));
    if (status !== 'all') view = view.filter((b) => b.display === status);
    if (q) view = view.filter((b) => b.id.startsWith(q) || `${b.name} ${b.email} ${b.phone} ${b.tourName} ${channelLabel(b)} ${BOOKING_STATUS[b.display][0]}`.toLowerCase().includes(q));
    const sort = c.req.query('sort') ?? (when === 'past' ? 'date:desc' : 'date:asc');
    const [sk, sd] = sort.split(':');
    const dir = sd === 'desc' ? -1 : 1;
    const key = (b: Booking) => (sk === 'created' ? b.createdAt : sk === 'guest' ? b.name.toLowerCase() : sk === 'tour' ? b.tourName : sk === 'id' ? b.orderId.padStart(9, '0') + b.id : `${b.date} ${b.time}`);
    view.sort((x, y) => (key(x) < key(y) ? -dir : key(x) > key(y) ? dir : 0));
    return c.json({ rows: view.slice(0, limit), total: view.length, guests: view.reduce((s, b) => s + b.party, 0), today });
  });
  /** Everyone on one departure, for the manifest. */
  r.get('/manifest', need('bookings'), async (c) => {
    const acct = c.get('account');
    const k = sessionKey(c.req.query('tourId') ?? '', c.req.query('date') ?? '', c.req.query('time') ?? '');
    const rows = (await p.db.list<Booking>(P.bookings(acct.id), { where: [['session', '==', k]] })).filter((b) => b.status !== 'cancelled');
    const today = todayFor(acct);
    return c.json(rows.sort((x, y) => x.createdAt.localeCompare(y.createdAt)).map((b) => ({ ...b, display: bookingStatus(b, today), in: guestsIn(b) })));
  });
  r.get('/bookings/:id', need('bookings'), async (c) => {
    const acct = c.get('account');
    const b = await p.db.get<Booking>(P.booking(acct.id, c.req.param('id')));
    if (!b) throw notFound('Booking not found');
    const today = todayFor(acct);
    const [order, customer, tour, deps] = await Promise.all([
      p.db.get<Order>(P.order(acct.id, b.orderId)),
      p.db.get<Customer>(P.customer(acct.id, b.customerId)),
      p.db.get<Tour>(P.tour(acct.id, b.tourId)),
      departures(p, acct.id, b.date, b.date, { tourId: b.tourId, includeClosed: true })
    ]);
    const canOrders = can(c.get('role'), 'orders');
    return c.json({ booking: { ...b, display: bookingStatus(b, today) }, order: canOrders ? order : null, customer, tour, departure: deps.find((d) => d.time === b.time) ?? null, today });
  });
  r.patch('/bookings/:id', need('bookings', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ guests: z.array(Guest).max(500).optional(), answers: z.record(z.string(), z.string().max(2000)).optional(), note: z.string().max(2000).optional(), pickup: z.string().max(200).optional() }));
    const cur = await p.db.get<Booking>(P.booking(a, c.req.param('id')));
    if (!cur) throw notFound('Booking not found');
    const next = { ...cur, ...b, updatedAt: nowIso() };
    if (b.guests && b.guests[0]?.name && b.guests[0].name !== cur.name) next.name = cur.name;
    await p.db.set(P.booking(a, cur.id), next);
    await emit(p, a, 'booking.updated', { booking: next, change: 'details' });
    return c.json(next);
  });
  r.post('/bookings/:id/checkin', need('checkin', 'full'), async (c) => {
    const b = await body(c, z.object({ all: z.boolean().optional(), guests: z.array(z.boolean()).optional() }));
    return c.json(await checkIn(p, c.get('account').id, c.req.param('id'), b));
  });
  r.post('/bookings/:id/reschedule', need('bookings', 'full'), async (c) => {
    const b = await body(c, z.object({ date: day, time, notify: z.boolean().default(true), waiveFee: z.boolean().default(true) }));
    const res = await reschedule(p, c.get('account').id, c.req.param('id'), { ...b, by: who(c).name });
    await audit(p, c.get('account').id, who(c), `Rescheduled booking · #${c.req.param('id')} to ${fmtDay(b.date)} ${time12(b.time)}`);
    return c.json(res);
  });
  r.post('/bookings/:id/cancel', need('bookings', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ refund: z.enum(['policy', 'full', 'credit', 'none']).default('policy'), reason: z.string().max(200).default('Customer request'), notify: z.boolean().default(true) }));
    if (b.refund !== 'none' && !can(c.get('role'), 'refunds', 'full')) throw forbidden('Your role can’t give refunds. Choose “No refund” or ask an admin.');
    const bk = await p.db.get<Booking>(P.booking(a, c.req.param('id')));
    if (!bk) throw notFound('Booking not found');
    const res = await cancelBookings(p, a, bk.orderId, [bk.id], { ...b, by: who(c).name });
    await audit(p, a, who(c), `Cancelled booking · #${bk.id}`);
    return c.json(res);
  });

  /* ---------- customers ---------- */

  r.get('/customers', need('customers'), async (c) => {
    const a = c.get('account').id;
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const tag = c.req.query('tag') ?? '';
    const limit = Math.min(500, Number(c.req.query('limit') ?? 50));
    let rows = await p.db.list<Customer>(P.customers(a));
    const total = rows.length;
    if (tag) rows = rows.filter((x) => x.tags.includes(tag));
    if (q) rows = rows.filter((x) => `${x.name} ${x.email} ${x.phone} ${x.tags.join(' ')}`.toLowerCase().includes(q) || x.phone.replace(/\D/g, '').includes(q.replace(/\D/g, '') || '~'));
    const sort = c.req.query('sort') ?? 'last:desc';
    const [sk, sd] = sort.split(':');
    const dir = sd === 'asc' ? 1 : -1;
    const key = (x: Customer) => (sk === 'name' ? x.name.toLowerCase() : sk === 'ltv' ? x.ltv : sk === 'orders' ? x.orders : sk === 'created' ? x.createdAt : x.lastBooking);
    rows.sort((x, y) => (key(x) < key(y) ? -dir : key(x) > key(y) ? dir : 0));
    const tags = [...new Set((await p.db.list<Customer>(P.customers(a))).flatMap((x) => x.tags))].sort();
    return c.json({ rows: rows.slice(0, limit), total, matching: rows.length, tags });
  });
  r.get('/customers/stats', need('customers'), async (c) => {
    const acct = c.get('account');
    const all = await p.db.list<Customer>(P.customers(acct.id));
    const month = todayFor(acct).slice(0, 7);
    const buyers = all.filter((x) => x.orders > 0);
    return c.json({
      total: all.length,
      newThisMonth: all.filter((x) => localDay(x.createdAt, acct.timezone).startsWith(month)).length,
      repeat: buyers.length ? buyers.filter((x) => x.orders > 1).length / buyers.length : 0,
      kamaaina: all.filter((x) => x.tags.includes('Kamaʻāina')).length,
      subscribers: all.filter((x) => x.marketing).length
    });
  });
  r.get('/customers/:id', need('customers'), async (c) => {
    const acct = c.get('account');
    const cust = await p.db.get<Customer>(P.customer(acct.id, c.req.param('id')));
    if (!cust) throw notFound('Customer not found');
    const orders = can(c.get('role'), 'orders') ? (await p.db.list<Order>(P.orders(acct.id), { where: [['customerId', '==', cust.id]] })).sort((x, y) => y.number - x.number) : [];
    const bookings = (await p.db.list<Booking>(P.bookings(acct.id), { where: [['customerId', '==', cust.id]] })).sort((x, y) => y.date.localeCompare(x.date));
    const today = todayFor(acct);
    return c.json({ customer: cust, orders, bookings: bookings.map((b) => ({ ...b, display: bookingStatus(b, today) })), today });
  });
  r.post('/customers', need('customers', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, NewCustomer);
    if (b.email) {
      const [dupe] = await p.db.list<Customer>(P.customers(a), { where: [['email', '==', b.email.toLowerCase()]], limit: 1 });
      if (dupe) throw badRequest(`${dupe.name} already uses ${b.email}`);
    }
    const now = nowIso();
    const cust: Customer = CustomerSchema.parse({ ...b, email: b.email.toLowerCase(), id: newId(12), source: 'Added by hand', createdAt: now, updatedAt: now });
    await p.db.set(P.customer(a, cust.id), cust);
    await emit(p, a, 'customer.created', { customer: cust });
    return c.json(cust, 201);
  });
  r.patch('/customers/:id', need('customers', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, NewCustomer.partial());
    const cur = await p.db.get<Customer>(P.customer(a, c.req.param('id')));
    if (!cur) throw notFound('Customer not found');
    const next = { ...cur, ...b, ...(b.email != null ? { email: b.email.toLowerCase() } : {}), updatedAt: nowIso() };
    await p.db.set(P.customer(a, cur.id), next);
    return c.json(next);
  });
  /** Imports a CSV: the dashboard sends the parsed rows and which column is which. */
  r.post('/customers/import', need('customers', 'full'), async (c) => {
    const a = c.get('account').id;
    const b = await body(c, z.object({ rows: z.array(z.record(z.string(), z.string().max(2000))).max(20000), map: z.record(z.string(), z.enum(['name', 'email', 'phone', 'tags', 'marketing', 'note', 'skip'])) }));
    const col = (k: string) => Object.entries(b.map).find(([, v]) => v === k)?.[0];
    const [cn, ce, cp, ct, cm, cno] = ['name', 'email', 'phone', 'tags', 'marketing', 'note'].map(col);
    let created = 0;
    let merged = 0;
    let skipped = 0;
    for (const row of b.rows) {
      const name = (cn ? row[cn] : '')?.trim();
      const email = (ce ? row[ce] : '')?.trim().toLowerCase();
      const phone = (cp ? row[cp] : '')?.trim();
      if (!name && !email) {
        skipped++;
        continue;
      }
      const before = (await p.db.list<Customer>(P.customers(a), { where: email ? [['email', '==', email]] : [['phone', '==', phone ?? '']], limit: 1 }))[0];
      const tags = (ct ? row[ct] : '').split(/[;,]/).map((x) => x.trim()).filter(Boolean);
      const marketing = cm ? /^(y|yes|true|1|subscribed)$/i.test(row[cm] ?? '') : false;
      if (before) {
        merged++;
        await p.db.update(P.customer(a, before.id), {
          name: before.name || name,
          phone: before.phone || phone || '',
          tags: [...new Set([...before.tags, ...tags])],
          marketing: before.marketing || marketing,
          note: before.note || (cno ? row[cno] ?? '' : ''),
          updatedAt: nowIso()
        });
      } else {
        created++;
        const cust = await findOrCreateCustomer(p, a, { name: name || email!, email, phone, source: 'Imported', marketing, tags });
        if (cno && row[cno]) await p.db.update(P.customer(a, cust.id), { note: row[cno] });
      }
    }
    await audit(p, a, who(c), `Imported customers · ${created} new, ${merged} merged`);
    return c.json({ created, merged, skipped });
  });

  /* ---------- messages ---------- */

  r.post('/messages', need('bookings', 'full'), async (c) => {
    const acct = c.get('account');
    const b = await body(
      c,
      z.object({
        to: z.array(z.object({ name: z.string().max(120), email: z.string().max(200).default(''), phone: z.string().max(40).default('') })).max(5000).optional(),
        /** Everyone booked on these departures ("tourId~date~time"), or on a whole day. */
        sessions: z.array(z.string()).max(200).optional(),
        date: day.optional(),
        channel: z.enum(['sms', 'email', 'both']),
        subject: z.string().max(300).default(''),
        body: z.string().trim().min(1).max(5000)
      })
    );
    let to = b.to ?? [];
    if (b.sessions?.length || b.date) {
      const list = b.date ? await p.db.list<Booking>(P.bookings(acct.id), { where: [['date', '==', b.date]] }) : (await Promise.all(b.sessions!.map((s) => p.db.list<Booking>(P.bookings(acct.id), { where: [['session', '==', s]] })))).flat();
      to = list.filter((x) => x.status === 'confirmed' || x.status === 'checked-in').map((x) => ({ name: x.name, email: x.email, phone: x.phone }));
    }
    if (!to.length) throw badRequest('Nobody to send to');
    const res = await sendMessage(p, acct.id, to, b.channel, b.subject, b.body, who(c).name);
    return c.json({ ...res, recipients: to.length });
  });
  /** How many guests a message would reach. */
  r.get('/messages/audience', need('bookings'), async (c) => {
    const acct = c.get('account');
    const date = c.req.query('date') ?? todayFor(acct);
    const list = (await p.db.list<Booking>(P.bookings(acct.id), { where: [['date', '==', date]] })).filter((x) => x.status === 'confirmed' || x.status === 'checked-in');
    const by = new Map<string, number>();
    for (const b of list) by.set(b.session, (by.get(b.session) ?? 0) + b.party);
    return c.json({ date, bookings: list.length, guests: list.reduce((s, b) => s + b.party, 0), sessions: [...by.entries()].map(([k, n]) => ({ key: k, guests: n })) });
  });

  /* ---------- exports ---------- */

  r.get('/export/:what', async (c) => {
    const acct = c.get('account');
    const what = c.req.param('what');
    const area = what === 'orders' || what === 'payouts' ? 'orders' : what === 'bookings' ? 'bookings' : what === 'customers' ? 'customers' : null;
    if (!area) throw notFound();
    if (!can(c.get('role'), area)) throw forbidden();
    const today = todayFor(acct);
    const range = rangeOf(c.req.query('range') ?? '30', today);
    const cols = (c.req.query('cols') ?? '').split(',').filter(Boolean);
    const pick = (all: [string, (x: any) => string | number][]) => (cols.length ? all.filter(([k]) => cols.includes(k)) : all);
    let rows: (string | number)[][] = [];
    if (what === 'orders') {
      let list = await p.db.list<Order>(P.orders(acct.id));
      if (range) list = list.filter((o) => { const d = localDay(o.createdAt, acct.timezone); return d >= range[0] && d <= range[1]; });
      const spec = pick([
        ['Order', (o: Order) => `#${o.id}`],
        ['Created', (o: Order) => o.createdAt],
        ['Customer', (o: Order) => o.customer.name],
        ['Email', (o: Order) => o.customer.email],
        ['Phone', (o: Order) => o.customer.phone],
        ['Tours', (o: Order) => o.lines.map((l) => l.tourName).join('; ')],
        ['Booking date', (o: Order) => o.lines.map((l) => `${l.date} ${l.time}`).join('; ')],
        ['Channel', (o: Order) => CHANNELS[o.channel]],
        ['Source', (o: Order) => channelSource(o)],
        ['Status', (o: Order) => ORDER_STATUS[o.status][0]],
        ['Payment method', (o: Order) => o.method],
        ['Guests', (o: Order) => o.totals.guests],
        ['Subtotal', (o: Order) => dollars(o.totals.sub + o.totals.add + o.totals.fees + o.totals.adjust - o.totals.discount)],
        ['Tax', (o: Order) => dollars(o.totals.tax)],
        ['Total', (o: Order) => dollars(o.totals.total)],
        ['Paid', (o: Order) => dollars(o.paid)],
        ['Refunded', (o: Order) => dollars(o.refunded)]
      ]);
      rows = [spec.map(([k]) => k), ...list.sort((x, y) => y.number - x.number).map((o) => spec.map(([, f]) => f(o)))];
    } else if (what === 'bookings') {
      let list = await p.db.list<Booking>(P.bookings(acct.id));
      if (range) list = list.filter((b) => b.date >= range[0] && b.date <= range[1]);
      const spec = pick([
        ['Booking', (b: Booking) => `#${b.id}`],
        ['Tour', (b: Booking) => b.tourName],
        ['Date', (b: Booking) => b.date],
        ['Time', (b: Booking) => b.time],
        ['Guest', (b: Booking) => b.name],
        ['Phone', (b: Booking) => b.phone],
        ['Email', (b: Booking) => b.email],
        ['Guests', (b: Booking) => b.party],
        ['Tickets', (b: Booking) => b.tickets.map((t) => `${t.qty} ${t.name}`).join('; ')],
        ['Channel', (b: Booking) => channelLabel(b)],
        ['Status', (b: Booking) => BOOKING_STATUS[bookingStatus(b, today)][0]],
        ['Checked in', (b: Booking) => guestsIn(b)],
        ['Note', (b: Booking) => b.note]
      ]);
      rows = [spec.map(([k]) => k), ...list.sort((x, y) => `${x.date}${x.time}`.localeCompare(`${y.date}${y.time}`)).map((b) => spec.map(([, f]) => f(b)))];
    } else if (what === 'customers') {
      const list = await p.db.list<Customer>(P.customers(acct.id));
      const spec = pick([
        ['Name', (x: Customer) => x.name],
        ['Email', (x: Customer) => x.email],
        ['Phone', (x: Customer) => x.phone],
        ['Tags', (x: Customer) => x.tags.join('; ')],
        ['First came from', (x: Customer) => x.source],
        ['Orders', (x: Customer) => x.orders],
        ['Lifetime value', (x: Customer) => dollars(x.ltv)],
        ['Last booking', (x: Customer) => x.lastBooking],
        ['Marketing', (x: Customer) => (x.marketing ? 'yes' : 'no')]
      ]);
      rows = [spec.map(([k]) => k), ...list.map((x) => spec.map(([, f]) => f(x)))];
    } else {
      let list = await p.db.list<Order>(P.orders(acct.id));
      if (range) list = list.filter((o) => { const d = localDay(o.createdAt, acct.timezone); return d >= range[0] && d <= range[1]; });
      rows = [['Date', 'Order', 'Gross', 'Refunds', 'Net', 'Method'], ...list.map((o) => [localDay(o.createdAt, acct.timezone), `#${o.id}`, dollars(o.paid), dollars(o.refunded), dollars(o.paid - o.refunded), o.method])];
    }
    c.header('content-type', 'text/csv; charset=utf-8');
    c.header('content-disposition', `attachment; filename="${what}-${today}.csv"`);
    return c.body(CSV(rows));
  });

  /** Recounts every customer's totals (after imports or fixes). */
  r.post('/customers/refresh', need('customers', 'full'), async (c) => {
    const a = c.get('account').id;
    for (const x of await p.db.list<Customer>(P.customers(a))) await refreshCustomer(p, a, x.id);
    return c.json({ ok: true });
  });

  return r;
}

export { rangeOf, localDay };
