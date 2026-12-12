/**
 * Orders and bookings: seat counts per session, pricing, placing orders, payment links,
 * payments, refunds, cancellations, reschedules and check-in. Routes and the seed script both
 * go through these functions so the rules live in one place.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  AccountSettings,
  AlertPrefs,
  addDays,
  bookingStatus,
  feesFor,
  taxRateOf,
  taxRatesFor,
  channelLabel,
  dayIn,
  discountsFor,
  fmtDay,
  fmtLong,
  instant,
  money,
  newId,
  nowIso,
  priceLine,
  promoChannel,
  promoCode,
  promoProblem,
  refundPct,
  sessionKey,
  sessionsOn,
  time12,
  totalsOf,
  ticketsOf,
  type Account,
  type Addon,
  type AuditEntry,
  type AppliedDiscount,
  type AutoDiscount,
  type Booking,
  type Customer,
  type DayKey,
  type EmailTemplate,
  type GiftCard,
  type Guest,
  type Member,
  type Notification,
  type User,
  type Order,
  type OrderLine,
  type Partner,
  type Promo,
  type SessionOverride,
  type Site,
  type TimelineEntry,
  type Tour
} from '@makana/core';
import type { Context } from 'hono';
import type { Platform } from '@makana/platform';
import { P, HttpError, badRequest, conflict, forbidden, notFound, signToken } from './lib.ts';
import { emit } from './webhooks.ts';
import { refundCharges, settleTransfers, type ChargeScope, type OrderCharge } from './connect.ts';

/* ---------- settings and lookups ---------- */

export async function settingsOf(p: Platform, a: string): Promise<AccountSettings> {
  return AccountSettings.parse((await p.db.get(P.settings(a))) ?? {});
}
export async function accountOf(p: Platform, a: string): Promise<Account> {
  const acct = await p.db.get<Account>(P.account(a));
  if (!acct) throw notFound('Account not found');
  return acct;
}
export const todayFor = (acct: Pick<Account, 'timezone'>) => dayIn(acct.timezone);

/* ---------- audit, notifications ---------- */

export async function audit(p: Platform, a: string, who: { name: string; uid?: string }, what: string, ip = '') {
  const id = `${Date.now().toString(36)}${newId(6)}`;
  await p.db.set(P.audit(a, id), { id, who: who.name, uid: who.uid ?? '', what, ip, at: nowIso() });
}
/**
 * Answers `GET /accounts/:a/audit` and `GET /hq/audit` from the log at `path`: newest first, `q` searches who, action
 * and IP, `format=csv` downloads every match (When, Who, Action, IP), otherwise JSON up to `limit` rows (default 200).
 */
export async function auditLog(c: Context, p: Platform, path: string, filename: string) {
  const q = (c.req.query('q') ?? '').trim().toLowerCase();
  let list = await p.db.list<AuditEntry>(path, { orderBy: ['at', 'desc'], limit: 2000 });
  if (q) list = list.filter((x) => `${x.who} ${x.what} ${x.ip}`.toLowerCase().includes(q));
  if (c.req.query('format') === 'csv') {
    // Quoted, and a leading = + - @ is defused so a spreadsheet never runs a cell as a formula.
    const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
    c.header('content-type', 'text/csv; charset=utf-8');
    c.header('content-disposition', `attachment; filename="${filename}"`);
    return c.body(['When,Who,Action,IP', ...list.map((x) => [x.at, x.who, x.what, x.ip].map((v) => cell(String(v))).join(','))].join('\n') + '\n');
  }
  return c.json(list.slice(0, Math.max(1, Number(c.req.query('limit')) || 200)));
}
export async function notify(p: Platform, a: string, n: Omit<Notification, 'id' | 'readBy' | 'at' | 'events'> & { at?: string; events?: string[] }) {
  const { events = [], ...rest } = n;
  const id = `${Date.now().toString(36)}${newId(6)}`;
  const doc: Notification = { id, readBy: [], at: n.at ?? nowIso(), ...rest, events };
  await p.db.set(P.notification(a, id), doc);
  if (events.length) await deliverAlert(p, a, events, doc).catch(() => undefined);
  return doc;
}

/** True when an HH:MM time falls in a quiet window that may wrap past midnight. */
const inQuiet = (now: string, from: string, to: string) => (from <= to ? now >= from && now < to : now >= from || now < to);

/**
 * Emails and texts an alert to each teammate whose notification rules ask for one of its events.
 * Texts are skipped during that person's quiet hours. Slack delivery is planned.
 */
async function deliverAlert(p: Platform, a: string, events: string[], n: Notification) {
  const acct = await p.db.get<Account>(P.account(a));
  if (!acct) return;
  const members = await p.db.list<Member & { prefs?: unknown }>(P.members(a));
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: acct.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  for (const m of members) {
    if (!m.prefs) continue;
    const prefs = AlertPrefs.parse(m.prefs);
    const want = (i: number) => events.some((e) => prefs.events[e]?.[i]);
    if (!want(1) && !want(2)) continue;
    const user = await p.db.get<User>(P.user(m.uid));
    if (!user) continue;
    const link = `${p.config.dashboardUrl}/a/${a}${n.href}`;
    if (want(1)) await p.mailer.send({ to: user.email, subject: `${acct.name}: ${n.title}`, text: `${n.body}\n\n${link}\n\nChange which alerts you get in Settings → Notification rules.`, category: 'alert' });
    if (want(2) && user.phone && !inQuiet(hm, prefs.quietFrom, prefs.quietTo)) await sendText(p, a, user.phone, `${acct.name}: ${n.title}. ${n.body}`.slice(0, 300));
  }
}

/* ---------- sessions and seats ---------- */

export interface Departure {
  key: string;
  tourId: string;
  tour: { id: string; name: string; slug: string; source: 'own' | 'resale'; supplier: string; resource: string; image: string; unit: boolean; groupSize: number; minRun: { guests: number; hours: number } | null };
  date: DayKey;
  time: string;
  cap: number;
  /** Seats sold (paid or confirmed). For private tours, units. */
  booked: number;
  /** Seats held by unpaid payment links and by guests checking out on a website. */
  held: number;
  /** People on the manifest. */
  guests: number;
  checkedIn: number;
  bookings: number;
  guide: string;
  resource: string;
  extra: boolean;
  closed: boolean;
  note: string;
  /** Session-only ticket prices. */
  prices?: Record<string, number>;
  /** False when the session is closed to online sales. */
  web: boolean;
}

/** Seats a guest holds while checking out on a website. Counted as held until `until`. */
export interface Hold {
  id: string;
  tourId: string;
  session: string;
  date: DayKey;
  time: string;
  seats: number;
  until: string;
  createdAt: string;
}

const holding = (b: Booking, now = Date.now()) => b.status === 'pending' && !!b.holdUntil && Date.parse(b.holdUntil) > now;
const counts = (b: Booking) => b.status === 'confirmed' || b.status === 'checked-in';
export const guestsIn = (b: Booking) => (b.guests.length ? b.guests.filter((g) => g.checkedIn).length : b.checkedIn ? b.party : 0);

function tourSummary(t: Tour) {
  return { id: t.id, name: t.name, slug: t.slug, source: t.source, supplier: t.resale.supplier, resource: t.resource, image: t.images[0]?.src ?? '', unit: t.priceUnit === 'group', groupSize: t.groupSize, minRun: t.priceUnit !== 'group' && t.bookingRules.minRun.on ? { guests: t.bookingRules.minRun.guests, hours: t.bookingRules.minRun.hours } : null };
}

/** Every session on a day (or a range of days) with seats sold, held and checked in. */
export async function departures(p: Platform, a: string, from: DayKey, to: DayKey = from, o: { tourId?: string; includeClosed?: boolean; tours?: Tour[] } = {}): Promise<Departure[]> {
  const tours = (o.tours ?? (await p.db.list<Tour>(P.tours(a)))).filter((t) => (o.tourId ? t.id === o.tourId : t.status === 'active'));
  const where: [string, '>=' | '<=' | '==', unknown][] = from === to ? [['date', '==', from]] : [['date', '>=', from], ['date', '<=', to]];
  const [bookings, overrides, holds] = await Promise.all([
    p.db.list<Booking>(P.bookings(a), { where: o.tourId ? [...where, ['tourId', '==', o.tourId]] : where }),
    p.db.list<SessionOverride>(P.sessions(a), { where: o.tourId ? [...where, ['tourId', '==', o.tourId]] : where }),
    p.db.list<Hold>(P.holds(a), { where: o.tourId ? [...where, ['tourId', '==', o.tourId]] : where })
  ]);
  const bySession = new Map<string, Booking[]>();
  for (const b of bookings) {
    const k = b.session;
    if (!bySession.has(k)) bySession.set(k, []);
    bySession.get(k)!.push(b);
  }
  const now = Date.now();
  const heldOnline = new Map<string, number>();
  for (const h of holds) if (Date.parse(h.until) > now) heldOnline.set(h.session, (heldOnline.get(h.session) ?? 0) + h.seats);
  const out: Departure[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const t of tours) {
      const list = sessionsOn(t, d, overrides).map((s) => ({ ...s, closed: false }));
      if (o.includeClosed) {
        for (const ov of overrides) if (ov.tourId === t.id && ov.date === d && ov.closed && !list.some((s) => s.time === ov.time)) list.push({ time: ov.time, cap: ov.cap ?? t.schedules[0]?.cap ?? t.capacity, resource: t.resource, guide: ov.guide, schedule: '', extra: ov.extra, note: ov.note, prices: ov.prices, closed: true });
      }
      for (const s of list) {
        const bs = bySession.get(sessionKey(t.id, d, s.time)) ?? [];
        const live = bs.filter((b) => counts(b));
        out.push({
          key: sessionKey(t.id, d, s.time),
          tourId: t.id,
          tour: tourSummary(t),
          date: d,
          time: s.time,
          cap: s.cap,
          booked: live.reduce((n, b) => n + b.seats, 0),
          held: bs.filter((b) => holding(b, now)).reduce((n, b) => n + b.seats, 0) + (heldOnline.get(sessionKey(t.id, d, s.time)) ?? 0),
          guests: live.reduce((n, b) => n + b.party, 0),
          checkedIn: live.reduce((n, b) => n + guestsIn(b), 0),
          bookings: live.length,
          guide: s.guide,
          resource: s.resource || t.resource,
          extra: s.extra,
          closed: s.closed,
          note: s.note,
          web: overrides.find((x) => x.tourId === t.id && x.date === d && x.time === s.time)?.channels?.web ?? true,
          ...(s.prices ? { prices: s.prices } : {})
        });
      }
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || x.time.localeCompare(y.time) || x.tour.name.localeCompare(y.tour.name));
}

/* ---------- customers ---------- */

export async function findOrCreateCustomer(p: Platform, a: string, c: { name: string; email?: string; phone?: string; source?: string; marketing?: boolean; tags?: string[] }, at = nowIso()): Promise<Customer> {
  const email = (c.email ?? '').trim().toLowerCase();
  const phone = (c.phone ?? '').trim();
  if (email) {
    const [hit] = await p.db.list<Customer>(P.customers(a), { where: [['email', '==', email]], limit: 1 });
    if (hit) return hit;
  }
  if (phone) {
    const [hit] = await p.db.list<Customer>(P.customers(a), { where: [['phone', '==', phone]], limit: 1 });
    if (hit) return hit;
  }
  const cust: Customer = { id: newId(12), name: c.name.trim(), email, phone, tags: c.tags ?? [], source: c.source ?? '', marketing: c.marketing ?? false, note: '', orders: 0, ltv: 0, lastBooking: '', createdAt: at, updatedAt: at };
  await p.db.set(P.customer(a, cust.id), cust);
  await emit(p, a, 'customer.created', { customer: cust });
  return cust;
}

/**
 * Recounts a customer's orders, lifetime value and last booking from their orders.
 * `lastBooking` is when they last placed an order (the newest order's `createdAt`), not the date of their latest
 * tour: the Customers list sorts by it as "most recent activity" and shows "Today" / "3 d ago", like the mockup,
 * so a trip booked for next month mustn't read "In 30 d" (#23).
 */
export async function refreshCustomer(p: Platform, a: string, id: string) {
  const c = await p.db.get<Customer>(P.customer(a, id));
  if (!c) return;
  const orders = await p.db.list<Order>(P.orders(a), { where: [['customerId', '==', id]] });
  const live = orders.filter((o) => o.status !== 'cancelled' || o.paid - o.refunded > 0);
  const last = orders.map((o) => o.createdAt).sort().pop() ?? '';
  await p.db.update(P.customer(a, id), { orders: live.length, ltv: live.reduce((s, o) => s + Math.max(0, o.paid - o.refunded), 0), lastBooking: last, updatedAt: nowIso() });
}

/* ---------- placing orders ---------- */

export interface LineRequest {
  tourId: string;
  date: DayKey;
  time: string;
  tickets: Record<string, number>;
  addons?: Record<string, number>;
  answers?: Record<string, string>;
  guests?: Guest[];
  pickup?: string;
  guestNote?: string;
  note?: string;
  /** Seed only: check the party in. */
  checkedIn?: boolean;
}
export interface OrderRequest {
  customer: Customer;
  channel: Order['channel'];
  siteId?: string;
  partnerId?: string;
  rep?: string;
  landing?: string;
  utm?: string;
  device?: string;
  lines: LineRequest[];
  /**
   * What happens with payment. `deposit` charges the deposit through `charge` when given;
   * `arrival` confirms the seats with nothing paid yet (website tours that are paid on arrival).
   */
  pay: 'link' | 'card' | 'cash' | 'later' | 'invoice' | 'paid' | 'deposit' | 'arrival';
  method?: string;
  paymentId?: string;
  approval?: { ask: string; reason: string };
  /** A promo code to apply. One that can't be used fails the order. */
  promo?: string;
  /** Gift card codes to pay with first; the rest is paid the way `pay` says. */
  giftCards?: string[];
  /**
   * Charges a card for what gift cards don't cover (pay: 'card'). Runs after every check, before anything is written.
   * `scope` says what the charge pays for, so resold tours can pay their suppliers; `record` is kept on the order.
   */
  charge?: (amount: number, description: string, scope: ChargeScope) => Promise<{ id: string; method: string; record?: OrderCharge }>;
  by: { name: string; uid?: string };
  /** Seed only. */
  createdAt?: string;
  force?: boolean;
  quiet?: boolean;
  /** Add the lines to an existing order instead of a new one. */
  intoOrder?: string;
  /** A website checkout's seat hold: its seats count as free for this order, and it's released once the order is placed. */
  hold?: string;
}

async function nextNumber(p: Platform, a: string): Promise<number> {
  return p.db.transaction(async (tx) => {
    const cur = await tx.get<{ next: number }>(P.counter(a, 'orders'));
    const n = cur?.next ?? 1001;
    tx.set(P.counter(a, 'orders'), { next: n + 1 });
    return n;
  });
}

/** A sale being quoted: where it comes from, who it's for and the promo code typed, so discounts can be worked out. */
export interface SaleInfo {
  channel: Order['channel'];
  promo?: string;
  customer?: Pick<Customer, 'id' | 'orders'> | null;
}

/**
 * Prices lines and checks there are seats. Returns everything needed to write the order.
 * With `sale`, promo codes and automatic discounts are applied; without it (payments, reschedules,
 * lines added to an order) there are none.
 */
export async function quote(p: Platform, a: string, lines: LineRequest[], o: { force?: boolean; ignoreBookings?: string[]; ignoreHold?: string; today?: DayKey; sale?: SaleInfo } = {}) {
  const [acct, settings, tours, addonLib, autos] = await Promise.all([accountOf(p, a), settingsOf(p, a), p.db.list<Tour>(P.tours(a)), p.db.list<Addon>(P.addons(a)), o.sale ? p.db.list<AutoDiscount>(P.autos(a)) : Promise.resolve([])]);
  const today = o.today ?? todayFor(acct);
  const fillAuto = autos.some((x) => x.on && x.cond === 'fill');
  const priced: { req: LineRequest; tour: Tour; line: ReturnType<typeof priceLine>; fill: number | null; cap?: number; taken?: number }[] = [];
  for (const req of lines) {
    const tour = tours.find((t) => t.id === req.tourId);
    if (!tour) throw badRequest('That tour no longer exists');
    let fill: number | null = null;
    let prices: Record<string, number> | undefined;
    let seatsBefore: { cap: number; taken: number } | undefined;
    if (!o.force) {
      if (tour.status !== 'active') throw badRequest(`${tour.name} isn’t on sale`);
      const deps = await departures(p, a, req.date, req.date, { tourId: tour.id, tours });
      const dep = deps.find((d) => d.time === req.time);
      if (!dep) throw badRequest(`${tour.name} doesn’t run at ${time12(req.time)} on ${fmtDay(req.date)}`);
      const line = priceLine({ ...tour, fees: feesFor(settings, tour.id) }, { ...req, addons: req.addons ?? {} }, addonLib, { today });
      let taken = dep.booked + dep.held;
      if (o.ignoreBookings?.length) {
        const mine = await p.db.list<Booking>(P.bookings(a), { where: [['session', '==', dep.key]] });
        for (const b of mine) if (o.ignoreBookings.includes(b.id) && (counts(b) || holding(b))) taken -= b.seats;
      }
      if (o.ignoreHold) {
        // The guest's own checkout hold is theirs to use.
        const h = await p.db.get<Hold>(P.hold(a, o.ignoreHold));
        if (h && h.session === dep.key && Date.parse(h.until) > Date.now()) taken -= h.seats;
      }
      const free = dep.cap - taken;
      if (line.seats > free) throw conflict(free <= 0 ? `${tour.name} at ${time12(req.time)} on ${fmtDay(req.date)} is sold out` : `Only ${free} seat${free === 1 ? '' : 's'} left on ${tour.name} at ${time12(req.time)}`);
      if (line.seats <= 0) throw badRequest('Add at least one ticket');
      fill = dep.cap ? dep.booked / dep.cap : null;
      prices = dep.prices;
      seatsBefore = { cap: dep.cap, taken };
    } else if (o.sale && fillAuto) {
      // Previews skip the seat check, but a "departure not filling" discount still needs to know how full it is.
      const dep = (await departures(p, a, req.date, req.date, { tourId: tour.id, tours })).find((d) => d.time === req.time);
      fill = dep?.cap ? dep.booked / dep.cap : null;
    }
    priced.push({ req, tour, fill, line: priceLine({ ...tour, fees: feesFor(settings, tour.id) }, { ...req, addons: req.addons ?? {} }, addonLib, { today, fill, prices }), ...seatsBefore });
  }
  // Discounts: the promo code typed and any automatic discounts that match.
  let promo: Promo | null = null;
  let promoError = '';
  let promoNote = '';
  let discounts: AppliedDiscount[] = [];
  if (o.sale) {
    const code = promoCode(o.sale.promo ?? '');
    if (code) {
      promo = (await p.db.list<Promo>(P.promos(a), { where: [['code', '==', code]], limit: 1 }))[0] ?? null;
      if (!promo) promoError = `${code} isn’t a valid promo code`;
      else {
        const customerUses = promo.perCustomer != null && o.sale.customer ? (await p.db.list<Order>(P.orders(a), { where: [['customerId', '==', o.sale.customer.id]] })).filter((x) => x.promo === promo!.code && x.status !== 'cancelled').length : 0;
        promoError = promoProblem(promo, { today, channel: promoChannel(o.sale.channel), customerUses });
      }
    }
    const d = discountsFor(
      priced.map((x) => ({ tourId: x.tour.id, source: x.tour.source, date: x.req.date, guests: x.line.guests, sub: x.line.sub, add: x.line.add, adjust: x.line.adjust, fill: x.fill })),
      { today, promo: promo && !promoError ? promo : null, autos, firstOrder: o.sale.customer ? o.sale.customer.orders === 0 : null }
    );
    discounts = d.discounts;
    promoError ||= d.promoProblem;
    promoNote = d.promoNote;
  }
  const discount = discounts.reduce((s, d) => s + d.amount, 0);
  // One rate for the order when every tour shares it; otherwise each line keeps its own.
  const rates = priced.map((x) => taxRateOf(settings, x.tour.id));
  const taxRate = rates.length && rates.every((r) => r === rates[0]) ? rates[0]! : taxRateOf(settings);
  const lineRate = (i: number) => (rates[i] === taxRate ? undefined : rates[i]);
  const totals = totalsOf(priced.map((x, i) => ({ sub: x.line.sub, add: x.line.add, fee: x.line.fee, adjust: x.line.adjust, guests: x.line.guests, taxRate: lineRate(i) })), taxRate, discount);
  const taxes = [...new Map(priced.flatMap((x) => taxRatesFor(settings, x.tour.id)).map((r) => [r.id, { name: r.name, rate: r.rate }])).values()];
  return { acct, settings, tours, priced, totals, today, taxRate, lineRate, taxes, discounts, promo: promo && !promoError && discounts.some((d) => d.kind === 'promo') ? promo : null, promoError, promoNote };
}

/* ---------- gift cards as payment ---------- */

/** "7kq2 m4xd" or "7KQ2M4XD" → "7KQ2-M4XD". */
export const giftCardCode = (s: string) => {
  const c = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
};
export const maskCard = (code: string) => `•••• ${code.slice(-4)}`;

/** How much each gift card pays toward an amount, in the order given. Throws when a card can't be used. */
export async function planGiftCards(p: Platform, a: string, codes: string[], amount: number, today: DayKey, settings?: AccountSettings) {
  const list = [...new Set(codes.map(giftCardCode).filter(Boolean))];
  if (!list.length) return [];
  const s = settings ?? (await settingsOf(p, a));
  if (!s.payments.methods.giftcards) throw badRequest('Gift cards aren’t accepted. Turn them on in Settings → Payments & payouts.');
  const out: { id: string; code: string; amount: number; balance: number }[] = [];
  let left = amount;
  for (const code of list) {
    const g = (await p.db.list<GiftCard>(P.giftcards(a), { where: [['code', '==', code]], limit: 1 }))[0];
    if (!g) throw badRequest(`${code} isn’t a gift card code`);
    if (g.disabled) throw badRequest(`Gift card ${maskCard(g.code)} is disabled`);
    if (g.expiresAt && g.expiresAt < today) throw badRequest(`Gift card ${maskCard(g.code)} expired on ${fmtDay(g.expiresAt)}`);
    if (g.balance <= 0) throw badRequest(`Gift card ${maskCard(g.code)} has no balance left`);
    const use = Math.min(g.balance, left);
    left -= use;
    out.push({ id: g.id, code: g.code, amount: use, balance: g.balance });
  }
  return out.filter((x) => x.amount > 0);
}

/** Takes the planned amounts off the gift cards, all or nothing. */
async function redeemGiftCards(p: Platform, a: string, plan: { id: string; amount: number }[], text: string, at: string) {
  if (!plan.length) return;
  await p.db.transaction(async (tx) => {
    const cards = await Promise.all(plan.map((x) => tx.get<GiftCard>(P.giftcard(a, x.id))));
    plan.forEach((x, i) => {
      const g = cards[i];
      if (!g || g.disabled || g.balance < x.amount) throw conflict('A gift card’s balance changed. Check it and try again.');
    });
    plan.forEach((x, i) => {
      const g = cards[i]!;
      tx.set(P.giftcard(a, g.id), { ...g, balance: g.balance - x.amount, history: [...g.history, { text, amount: -x.amount, at }], updatedAt: at });
    });
  });
}

/** Puts money back on gift cards an order was paid with, newest card first. Returns what went back. */
async function returnToGiftCards(p: Platform, a: string, o: Order, amount: number, by: string, at: string) {
  const used = (o.giftcards ?? []).map((x) => ({ ...x, returned: x.returned ?? 0 }));
  let left = amount;
  for (const x of [...used].reverse()) {
    const give = Math.min(left, x.amount - x.returned);
    if (give <= 0) continue;
    await p.db.transaction(async (tx) => {
      const g = await tx.get<GiftCard>(P.giftcard(a, x.id));
      if (g) tx.set(P.giftcard(a, g.id), { ...g, balance: g.balance + give, history: [...g.history, { text: `Refund on order #${o.id}${by ? ` by ${by}` : ''}`, amount: give, at }], updatedAt: at });
    });
    x.returned += give;
    left -= give;
  }
  return { amount: amount - left, giftcards: used };
}

/** Counts a promo code use, refusing it when the code ran out in the meantime. */
async function claimPromo(p: Platform, a: string, id: string, n: 1 | -1) {
  await p.db.transaction(async (tx) => {
    const x = await tx.get<Promo>(P.promo(a, id));
    if (!x) return;
    if (n > 0 && x.limit != null && x.uses >= x.limit) throw conflict(`${x.code} has been used up`);
    tx.set(P.promo(a, id), { ...x, uses: Math.max(0, x.uses + n) });
  });
}

const genGuests = (tour: Tour, line: ReturnType<typeof priceLine>, lead: string): Guest[] => {
  if (tour.priceUnit === 'group') return Array.from({ length: line.guests }, (_, i) => ({ name: i === 0 ? lead : '', type: 'Guest', waiver: false, checkedIn: false, answers: {} }));
  const out: Guest[] = [];
  for (const t of line.tickets) for (let i = 0; i < t.qty; i++) out.push({ name: out.length === 0 ? lead : '', type: t.name, waiver: false, checkedIn: false, answers: {} });
  return out;
};

export async function placeOrder(p: Platform, a: string, r: OrderRequest): Promise<{ order: Order; bookings: Booking[] }> {
  // Lines added to an existing order keep that order's discounts and don't get new ones.
  const q = await quote(p, a, r.lines, { force: r.force, ignoreHold: r.hold, sale: r.intoOrder ? undefined : { channel: r.channel, promo: r.promo, customer: r.customer } });
  if (q.promoError) throw badRequest(q.promoError);
  const { acct, settings } = q;
  const at = r.createdAt ?? nowIso();
  let site: Site | null = null;
  if (r.channel === 'website' && r.siteId) site = await p.db.get<Site>(P.site(a, r.siteId));
  let partner: Partner | null = null;
  if (r.partnerId) partner = await p.db.get<Partner>(P.partner(a, r.partnerId));
  if (partner && !r.force) {
    // Each tour can block a reseller or cap the seats they sell per departure.
    for (const x of q.priced) {
      if (x.tour.resale.blocked.includes(partner.id)) throw forbidden(`${partner.name} isn’t allowed to sell ${x.tour.name}`);
      const cap = x.tour.resale.allotments[partner.id];
      if (cap == null) continue;
      const key = sessionKey(x.tour.id, x.req.date, x.req.time);
      const used = (await p.db.list<Booking>(P.bookings(a), { where: [['session', '==', key]] }))
        .filter((b) => b.partner === partner!.name && (counts(b) || holding(b)))
        .reduce((n, b) => n + b.seats, 0);
      if (used + x.line.seats > cap) throw conflict(`${partner.name} has ${Math.max(0, cap - used)} of ${cap} seats left on ${x.tour.name} at ${time12(x.req.time)}`);
    }
  }
  const existing = r.intoOrder ? await p.db.get<Order>(P.order(a, r.intoOrder)) : null;
  if (r.intoOrder && !existing) throw notFound('Order not found');

  // Gift cards pay first; the card, cash or link covers the rest.
  const gifts = await planGiftCards(p, a, r.giftCards ?? [], q.totals.total, q.today, settings);
  const giftPaid = gifts.reduce((s, g) => s + g.amount, 0);
  const rest = q.totals.total - giftPaid;
  const byGift = gifts.length > 0 && rest <= 0;
  const pay = byGift ? 'paid' : r.pay;

  // Payment.
  let status: Order['status'] = 'paid';
  let paid = q.totals.total;
  let method = byGift ? 'Gift card' : (r.method ?? '');
  let paymentId = r.paymentId ?? '';
  let depositPct = 0;
  const holdMs = settings.checkout.holdMinutes * 60_000;
  let holdUntil: string | null = null;
  if (pay === 'link') {
    status = 'awaiting';
    paid = giftPaid;
    method = 'Payment link';
    holdUntil = new Date(Date.parse(at) + holdMs).toISOString();
  } else if (pay === 'later') {
    status = 'awaiting';
    paid = giftPaid;
    method = r.method ?? 'Pay on arrival';
    const first = q.priced[0];
    holdUntil = new Date(Math.max(Date.parse(at) + holdMs, instant(first.req.date, first.req.time, acct.timezone) - 24 * 36e5)).toISOString();
  } else if (pay === 'deposit') {
    status = 'deposit';
    depositPct = Math.max(...q.priced.map((x) => x.tour.bookingRules.deposit || 25));
    paid = Math.max(giftPaid, Math.round((q.totals.total * depositPct) / 100));
  } else if (pay === 'arrival') {
    status = 'awaiting';
    paid = giftPaid;
    method = 'Pay on arrival';
  } else if (pay === 'invoice') {
    method = method || 'Reseller invoice';
  } else if (pay === 'cash') {
    method = method || 'Cash';
  }
  if (gifts.length && !byGift) method = `Gift card + ${method || 'card'}`;

  // Count the promo code use, then charge, then take the gift card balances. Each step undoes the ones before if it fails.
  if (q.promo) await claimPromo(p, a, q.promo.id, 1);
  let charged: { id: string; method: string; record?: OrderCharge } | null = null;
  try {
    const toCharge = pay === 'card' ? rest : pay === 'deposit' ? paid - giftPaid : 0;
    if (r.charge && toCharge > 0) {
      const scope: ChargeScope = { lines: q.priced.map((x) => ({ tourId: x.tour.id, total: x.line.total })), total: q.totals.total, paidBefore: giftPaid, charges: existing?.charges };
      charged = await r.charge(toCharge, `${q.priced.map((x) => x.tour.name).join(', ')} · ${r.customer.name}${pay === 'deposit' ? ` · ${depositPct}% deposit` : ''}`, scope);
      paymentId = charged.id;
      method = gifts.length ? `Gift card + ${charged.method}` : charged.method;
    }
  } catch (e) {
    if (q.promo) await claimPromo(p, a, q.promo.id, -1).catch(() => undefined);
    throw e;
  }
  const number = existing?.number ?? (await nextNumber(p, a));
  const id = String(number);
  const start = existing?.lines.length ?? 0;
  try {
    await redeemGiftCards(p, a, gifts, `Used on order #${id}`, at);
  } catch (e) {
    if (q.promo) await claimPromo(p, a, q.promo.id, -1).catch(() => undefined);
    if (charged) {
      const amount = pay === 'deposit' ? paid - giftPaid : rest;
      if (charged.record) await refundCharges(p, a, { charges: [charged.record], paymentId: '' } as unknown as Order, amount, true).catch(() => undefined);
      else await p.payments.refund({ payment: charged.id, amount }).catch(() => undefined);
    }
    throw e;
  }
  for (const d of q.discounts.filter((x) => x.kind === 'auto')) {
    await p.db.transaction(async (tx) => {
      const x = await tx.get<AutoDiscount>(P.auto(a, d.id));
      if (x) tx.set(P.auto(a, d.id), { ...x, used: x.used + 1 });
    });
  }

  const by = r.by.name;
  const lines: OrderLine[] = [];
  const bookings: Booking[] = [];
  q.priced.forEach((x, i) => {
    const bid = `${id}-${start + i + 1}`;
    const guests = x.req.guests?.length ? x.req.guests : genGuests(x.tour, x.line, r.customer.name);
    lines.push({ booking: bid, tourId: x.tour.id, tourName: x.tour.name, date: x.req.date, time: x.req.time, tickets: x.line.tickets, addons: x.line.addons, fees: x.line.fees, rules: x.line.rules, guests: x.line.guests, seats: x.line.seats, sub: x.line.sub, add: x.line.add, fee: x.line.fee, adjust: x.line.adjust, total: x.line.total, ...(q.lineRate(i) === undefined ? {} : { taxRate: q.lineRate(i) }) });
    const checked = !!x.req.checkedIn;
    bookings.push({
      id: bid,
      orderId: id,
      customerId: r.customer.id,
      name: r.customer.name,
      phone: r.customer.phone,
      email: r.customer.email,
      tourId: x.tour.id,
      tourName: x.tour.name,
      date: x.req.date,
      time: x.req.time,
      session: sessionKey(x.tour.id, x.req.date, x.req.time),
      party: x.line.guests,
      seats: x.line.seats,
      tickets: x.line.tickets,
      addons: x.line.addons,
      channel: r.channel,
      siteId: site?.id ?? '',
      siteDomain: site ? primaryDomain(site) : '',
      rep: r.rep ?? '',
      partner: partner?.name ?? '',
      status: status === 'awaiting' && pay !== 'arrival' ? 'pending' : checked ? 'checked-in' : 'confirmed',
      holdUntil,
      checkedIn: checked,
      checkedInAt: checked ? new Date(instant(x.req.date, x.req.time, acct.timezone) - 20 * 60_000).toISOString() : null,
      guests: checked ? guests.map((g) => ({ ...g, checkedIn: true })) : guests,
      answers: x.req.answers ?? {},
      pickup: x.req.pickup ?? '',
      guestNote: x.req.guestNote ?? '',
      note: x.req.note ?? '',
      changes: 0,
      createdAt: at,
      updatedAt: at
    });
  });

  const chan = { channel: r.channel, siteDomain: site ? primaryDomain(site) : '', rep: r.rep ?? '', partner: partner?.name ?? '' };
  const tl: TimelineEntry[] = [{ ic: 'plus', text: `Order placed · ${channelLabel(chan)}`, at, by }];
  for (const d of q.discounts) tl.push({ ic: d.kind === 'promo' ? 'tag' : 'percent', text: `${d.name} · ${money(-d.amount, true)}`, at, by: '' });
  for (const g of gifts) tl.push({ ic: 'gift', text: `Gift card ${maskCard(g.code)} redeemed · ${money(g.amount, true)}, ${money(g.balance - g.amount, true)} left on the card`, at, by: '' });
  if (status === 'awaiting' && pay === 'link') tl.push({ ic: 'link', text: 'Payment link sent by text and email', at, by });
  if (status === 'awaiting' && pay === 'later') tl.push({ ic: 'clock', text: `Reserved without payment · approval requested from ${r.approval?.ask ?? 'a manager'}`, at, by });
  if (status === 'awaiting' && pay === 'arrival') tl.push({ ic: 'clock', text: 'Reserved online · pays on arrival', at, by: '' }, { ic: 'mail', text: 'Booking confirmation emailed', at, by: '' });
  if (status === 'paid' || status === 'deposit') {
    if (paid > giftPaid) tl.push({ ic: 'card', text: `Payment of ${money(paid - giftPaid, true)} succeeded · ${charged?.method ?? (method.replace(/^Gift card \+ /, '') || 'card')}`, at, by: '' });
    tl.push({ ic: 'mail', text: 'Booking confirmation emailed', at, by: '' });
  }
  const giftcards = gifts.map((g) => ({ id: g.id, code: g.code, amount: g.amount, returned: 0 }));

  let order: Order;
  if (existing) {
    const allLines = [...existing.lines, ...lines];
    // New lines keep their own rate where it differs from the order's.
    const added = lines.map((l, i) => ({ ...l, taxRate: q.priced[i] ? taxRateOf(q.settings, q.priced[i]!.tour.id) : l.taxRate })).map((l) => (l.taxRate === existing.taxRate ? { ...l, taxRate: undefined } : l));
    allLines.splice(existing.lines.length, lines.length, ...added);
    const totals = totalsOf(allLines.map((l) => ({ sub: l.sub, add: l.add, fee: l.fee, adjust: l.adjust, guests: l.guests, taxRate: l.taxRate })), existing.taxRate, existing.totals.discount);
    order = { ...existing, lines: allLines, totals, paid: existing.paid + paid, giftcards: [...(existing.giftcards ?? []), ...giftcards], charges: [...(existing.charges ?? []), ...(charged?.record ? [charged.record] : [])], timeline: [...existing.timeline, { ic: 'plus', text: `Added ${lines.map((l) => l.tourName).join(', ')} · ${money(q.totals.total, true)}`, at, by }, ...tl.slice(1)], updatedAt: at };
  } else {
    order = {
      id,
      number,
      customerId: r.customer.id,
      customer: { name: r.customer.name, email: r.customer.email, phone: r.customer.phone },
      ...chan,
      siteId: site?.id ?? '',
      partnerId: partner?.id ?? '',
      landing: r.landing ?? '',
      utm: r.utm ?? '',
      device: r.device ?? '',
      status,
      method,
      lines,
      totals: q.totals,
      taxRate: q.taxRate,
      taxes: q.taxes,
      paid,
      refunded: 0,
      depositPct,
      promo: q.promo?.code ?? '',
      discounts: q.discounts,
      giftcards,
      payLink: null,
      // Nothing to approve when gift cards paid for everything.
      approval: r.approval && !byGift ? { ...r.approval, status: 'waiting' } : null,
      paymentId,
      charges: charged?.record ? [charged.record] : [],
      commission: partner ? Math.round((q.totals.total * partner.commission) / 100) : 0,
      tags: [],
      notes: [],
      timeline: tl,
      reason: '',
      archived: false,
      createdBy: r.by.uid ?? '',
      createdAt: at,
      updatedAt: at
    };
  }
  if (pay === 'link') {
    const token = randomBytes(12).toString('base64url');
    order.payLink = { token, url: `${p.config.apiUrl}/pay/${token}`, sentAt: at, holdUntil: holdUntil!, expiresAt: new Date(Date.parse(at) + settings.checkout.linkHours * 36e5).toISOString() };
    await p.db.set(P.payLink(token), { accountId: a, orderId: id });
  }
  await p.db.set(P.order(a, id), order);
  for (const b of bookings) await p.db.set(P.booking(a, b.id), b);
  if (r.hold) await p.db.delete(P.hold(a, r.hold)).catch(() => undefined);
  if (charged?.record) order = (await settleTransfers(p, a, id)) ?? order;
  if (!r.quiet) {
    if (!existing) await emit(p, a, 'order.created', { order, bookings });
    for (const booking of bookings) await emit(p, a, 'booking.created', { booking });
    if (paid > 0) await emit(p, a, 'order.paid', { order, amount: paid });
    await refreshCustomer(p, a, r.customer.id);
    const first = q.priced[0];
    // Pay-on-arrival bookings are confirmed seats, so they count as new bookings.
    const waiting = status === 'awaiting' && pay !== 'arrival';
    await notify(p, a, {
      ic: waiting ? 'link' : 'ticket',
      tone: waiting ? 'info' : 'ok',
      kind: 'Bookings',
      title: waiting ? `Payment link sent · #${id}` : `New booking · ${first.tour.name}, ${fmtDay(first.req.date)} ${time12(first.req.time)}`,
      body: `${r.customer.name} · ${q.totals.guests} guest${q.totals.guests === 1 ? '' : 's'} · ${channelLabel(chan)} · ${money(q.totals.total, true)}`,
      href: `/orders/${id}`,
      events: waiting ? [] : ['booking', ...(q.totals.total > 50000 ? ['big'] : [])]
    });
    // A departure that just passed 90% full.
    for (const x of q.priced) {
      if (!x.cap || x.taken === undefined) continue;
      const after = x.taken + x.line.seats;
      if (x.taken < x.cap * 0.9 && after >= x.cap * 0.9)
        await notify(p, a, { ic: 'users', tone: 'warn', kind: 'Bookings', title: `${x.tour.name} ${time12(x.req.time)} is ${after >= x.cap ? 'sold out' : `${Math.round((after / x.cap) * 100)}% full`}`, body: `${fmtDay(x.req.date)} · ${after} of ${x.cap} seats`, href: `/calendar?date=${x.req.date}`, events: ['full'] });
    }
    if (pay === 'link') await sendPayLink(p, a, order).catch(() => undefined);
    else if (!waiting) await sendTemplate(p, a, 'confirm', order).catch(() => undefined);
  }
  return { order, bookings };
}

export const primaryDomain = (s: Site) => (s.domains.find((d) => d.primary) ?? s.domains[0])?.host ?? `${s.handle}`;

/* ---------- messages ---------- */

export function fill(text: string, vars: Record<string, string>) {
  return text.replace(/\{\{\s*([a-z_.]+)\s*\}\}/g, (m, k: string) => vars[k] ?? m);
}
/** "2 adults and 1 child" from a line's tickets; private tours count guests. */
export function guestWords(l: Pick<OrderLine, 'tickets' | 'guests'>) {
  if (l.tickets.some((t) => t.id === 'unit')) return `${l.guests} guest${l.guests === 1 ? '' : 's'}`;
  const word = (name: string, n: number) => {
    const w = name.replace(/\s*\(.*\)\s*$/, '').toLowerCase();
    return n === 1 ? w : w.endsWith('child') ? `${w}ren` : w.endsWith('s') ? w : `${w}s`;
  };
  const parts = l.tickets.filter((t) => t.qty > 0).map((t) => `${t.qty} ${word(t.name, t.qty)}`);
  if (!parts.length) return `${l.guests} guest${l.guests === 1 ? '' : 's'}`;
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]!;
}
/** The signed link to a guest's booking page. It works for 400 days; no sign-in needed. */
export function manageUrl(p: Platform, a: string, orderId: string) {
  return `${p.config.apiUrl}/b/${signToken(manageKey(p), { a, o: orderId }, 400 * 86400)}`;
}
export const manageKey = (p: Platform) => createHash('sha256').update(`manage-booking:${p.config.previewSecret}`).digest('hex');
export function orderVars(acct: Account, o: Order, extra: Record<string, string> = {}) {
  const l = o.lines[0];
  return {
    'account.name': acct.name,
    'customer.name': o.customer.name,
    'customer.first_name': o.customer.name.split(' ')[0],
    'order.number': `#${o.id}`,
    'order.total': money(o.totals.total, true),
    'tour.name': l?.tourName ?? '',
    'booking.date': l ? fmtLong(l.date) : '',
    'booking.time': l ? time12(l.time) : '',
    'booking.guests': l ? guestWords(l) : '',
    'payment.link': o.payLink?.url ?? '',
    ...extra
  };
}
/** Every variable a template can use for an order, including the tour's meeting point and the guest's booking link. */
export async function templateVars(p: Platform, acct: Account, o: Order, extra: Record<string, string> = {}) {
  const l = o.lines[0];
  const tour = l ? await p.db.get<Tour>(P.tour(acct.id, l.tourId)) : null;
  const checkin = l && tour ? (() => {
    const [h, m] = l.time.split(':').map(Number);
    const t = Math.max(0, h! * 60 + m! - tour.bookingRules.checkinMinutes);
    return time12(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
  })() : '';
  return orderVars(acct, o, { 'tour.meeting_point': tour?.location.name || tour?.location.address || '', 'booking.checkin_time': checkin, manage_booking_url: manageUrl(p, acct.id, o.id), ...extra });
}
/** Sends one of the account's message templates for an order, by email and/or text as the template says. */
/** Sends a text and counts it toward this month's plan usage. */
export async function sendText(p: Platform, a: string, to: string, text: string) {
  await p.sms.send({ to, text });
  const acct = await p.db.get<Account>(P.account(a));
  const ref = P.usage(a, todayFor(acct ?? { timezone: 'Pacific/Honolulu' }).slice(0, 7));
  await p.db.transaction(async (tx) => {
    const u = await tx.get<{ texts: number }>(ref);
    tx.set(ref, { texts: (u?.texts ?? 0) + 1 });
  });
}
export async function sendTemplate(p: Platform, a: string, templateId: string, o: Order, extra: Record<string, string> = {}, force?: { email?: boolean; sms?: boolean }) {
  const [acct, tpl] = await Promise.all([accountOf(p, a), p.db.get<EmailTemplate>(P.template(a, templateId))]);
  if (!tpl || (!tpl.on && !force)) return;
  const vars = await templateVars(p, acct, o, extra);
  const email = force?.email ?? tpl.channel !== 'sms';
  const sms = force?.sms ?? tpl.channel !== 'email';
  if (email && o.customer.email) await p.mailer.send({ to: o.customer.email, subject: fill(tpl.subject, vars), text: fill(tpl.body || tpl.subject, vars), category: templateId });
  if (sms && o.customer.phone) await sendText(p, a, o.customer.phone, fill(tpl.sms || tpl.subject, vars));
}
export async function sendPayLink(p: Platform, a: string, o: Order) {
  await sendTemplate(p, a, 'paylink', o, {}, { email: true, sms: true });
}
export async function sendMessage(p: Platform, a: string, to: { name: string; email?: string; phone?: string }[], channel: 'sms' | 'email' | 'both', subject: string, body: string, by: string) {
  const acct = await accountOf(p, a);
  let sent = 0;
  const failed: string[] = [];
  for (const r of to) {
    const vars = { 'account.name': acct.name, 'customer.name': r.name, 'customer.first_name': r.name.split(' ')[0] };
    try {
      if (channel !== 'sms' && r.email) await p.mailer.send({ to: r.email, subject: fill(subject || `A message from ${acct.name}`, vars), text: fill(body, vars), category: 'message' });
      if (channel !== 'email' && r.phone) await sendText(p, a, r.phone, fill(body, vars));
      sent++;
    } catch {
      failed.push(r.name);
    }
  }
  const id = `${Date.now().toString(36)}${newId(6)}`;
  await p.db.set(P.message(a, id), { id, to: to.map((x) => ({ name: x.name, email: x.email ?? '', phone: x.phone ?? '' })), channel, subject, body, status: failed.length === to.length && to.length ? 'failed' : 'sent', by, at: nowIso() });
  return { sent, failed };
}

/* ---------- payments ---------- */

async function loadOrder(p: Platform, a: string, id: string) {
  const o = await p.db.get<Order>(P.order(a, id));
  if (!o) throw notFound('Order not found');
  const bookings = (await p.db.list<Booking>(P.bookings(a), { where: [['orderId', '==', id]] })).sort((x, y) => x.id.localeCompare(y.id, 'en', { numeric: true }));
  return { o, bookings };
}
export { loadOrder };

/** Marks an unpaid order paid. If the seat hold ran out, the seats must still be free. */
export async function markPaid(p: Platform, a: string, id: string, pay: { method: string; amount?: number; paymentId?: string; record?: OrderCharge; by: string; device?: string }) {
  const { o, bookings } = await loadOrder(p, a, id);
  if (o.status !== 'awaiting' && o.status !== 'deposit') throw conflict('This order is already paid');
  const pending = bookings.filter((b) => b.status === 'pending');
  const expired = pending.filter((b) => !holding(b));
  if (expired.length) {
    await quote(
      p,
      a,
      expired.map((b) => ({ tourId: b.tourId, date: b.date, time: b.time, tickets: Object.fromEntries(b.tickets.map((t) => [t.id, t.qty])), addons: Object.fromEntries(b.addons.map((x) => [x.id, x.qty])) })),
      { ignoreBookings: expired.map((b) => b.id) }
    );
  }
  const at = nowIso();
  const amount = pay.amount ?? o.totals.total - o.paid;
  for (const b of pending) await p.db.update(P.booking(a, b.id), { status: 'confirmed', holdUntil: null, updatedAt: at });
  const confirmed = pending.map((b) => ({ ...b, status: 'confirmed' as const, holdUntil: null, updatedAt: at }));
  const next: Order = {
    ...o,
    status: o.paid + amount >= o.totals.total ? 'paid' : 'deposit',
    paid: o.paid + amount,
    method: o.giftcards?.length ? `Gift card + ${pay.method}` : pay.method,
    paymentId: pay.paymentId || o.paymentId,
    charges: [...(o.charges ?? []), ...(pay.record ? [pay.record] : [])],
    approval: o.approval ? { ...o.approval, status: 'approved' } : null,
    timeline: [...o.timeline, { ic: 'card', text: `Payment of ${money(amount, true)} succeeded · ${pay.method}`, at, by: pay.by }, { ic: 'mail', text: 'Booking confirmation emailed', at, by: '' }],
    updatedAt: at
  };
  await p.db.set(P.order(a, id), next);
  const settled = pay.record ? ((await settleTransfers(p, a, id)) ?? next) : next;
  await emit(p, a, 'order.paid', { order: settled, amount });
  for (const booking of confirmed) await emit(p, a, 'booking.updated', { booking, change: 'confirmed' });
  await refreshCustomer(p, a, o.customerId);
  await notify(p, a, { ic: 'dollar', tone: 'ok', kind: 'Payments', title: `${o.customer.name} paid ${money(amount, true)}`, body: `Order #${o.id} · ${pay.method}`, href: `/orders/${o.id}` });
  await sendTemplate(p, a, 'confirm', next).catch(() => undefined);
  return settled;
}

/** Charges a card for an order or a new sale (Stripe Connect routing and Makana's fee live in connect.ts). */
export { chargeCard } from './connect.ts';
/** What a card payment on an existing order pays for. */
export const scopeOf = (o: Order): ChargeScope => ({ lines: o.lines.map((l) => ({ tourId: l.tourId, total: l.total })), total: o.totals.total, paidBefore: o.paid, charges: o.charges });

/* ---------- refunds and cancellations ---------- */

const CARDISH = /card|apple pay|google pay|link|moto/i;

/**
 * Pays a refund back. Money paid by card or cash goes back that way first; whatever was paid with
 * gift cards goes back onto those cards. Returns the text for the timeline and the order's updated gift cards.
 */
async function giveRefund(p: Platform, a: string, o: Order, amount: number, how: 'card' | 'credit' | 'cash', by: string): Promise<{ text: string; giftcard?: GiftCard; giftcards?: Order['giftcards']; charges?: Order['charges'] }> {
  if (amount <= 0) return { text: '' };
  if (how === 'credit') {
    const gc = await issueGiftCard(p, a, { amount, buyer: o.customer.name, recipient: o.customer.name, email: o.customer.email, note: `Credit for order #${o.id}`, by });
    return { text: `gift card ${gc.code}`, giftcard: gc };
  }
  const gift = (o.giftcards ?? []).reduce((s, g) => s + g.amount, 0);
  const toMoney = Math.min(amount, Math.max(0, o.paid - gift - o.refunded));
  const parts: string[] = [];
  let charges: Order['charges'] | undefined;
  if (toMoney > 0) {
    if (o.charges?.length || (o.paymentId && CARDISH.test(o.method))) {
      // Makana's fee comes back only when everything the cards paid is refunded.
      charges = await refundCharges(p, a, o, toMoney, toMoney >= o.paid - gift - o.refunded);
      parts.push('to the card');
    } else parts.push(/reseller/i.test(o.method) ? 'as an invoice credit' : 'in cash');
  }
  if (amount - toMoney <= 0) return { text: parts[0] ?? '', charges };
  const back = await returnToGiftCards(p, a, o, amount - toMoney, by, nowIso());
  const cards = `to gift card ${o.giftcards.map((g) => maskCard(g.code)).join(', ')}`;
  return { text: parts.length ? `(${money(toMoney, true)} ${parts[0]}, ${money(back.amount, true)} ${cards})` : cards, giftcards: back.giftcards, charges };
}

/** The cancellation policy a tour uses. */
export function policyFor(s: AccountSettings, tour?: Pick<Tour, 'policies'> | null) {
  const list = s.policies.cancel;
  return list.find((x) => x.id === tour?.policies.cancelPolicy) ?? list.find((x) => x.id === s.policies.defaultCancel) ?? list[0] ?? { id: 'none', name: 'None', tiers: [{ hours: 0, pct: 0 }], weatherFull: true, refundFees: true, creditOption: false, summary: '' };
}
export function paidShare(o: Order, line: OrderLine) {
  // Each line's share of what was paid; discounts and tax are shared in proportion.
  const gross = o.lines.reduce((s, l) => s + l.total, 0);
  const share = gross > 0 ? line.total / gross : 0;
  return Math.round(Math.max(0, o.paid - o.refunded) * Math.min(1, share));
}
/** Hours from now until a booking departs. */
export function hoursBefore(acct: Account, date: DayKey, time: string) {
  return (instant(date, time, acct.timezone) - Date.now()) / 36e5;
}

export async function refundOrder(p: Platform, a: string, id: string, r: { amount: number; bookingIds: string[]; reason: string; release: boolean; notify: boolean; by: string }) {
  const { o, bookings } = await loadOrder(p, a, id);
  const max = o.paid - o.refunded;
  if (r.amount <= 0) throw badRequest('Enter an amount to refund');
  if (r.amount > max) throw badRequest(`You can refund up to ${money(max, true)}`);
  const res = await giveRefund(p, a, o, r.amount, 'card', r.by);
  const at = nowIso();
  const released = r.release ? bookings.filter((b) => r.bookingIds.includes(b.id) && b.status !== 'cancelled').map((b) => ({ ...b, status: 'cancelled' as const, holdUntil: null, updatedAt: at })) : [];
  for (const b of released) await p.db.update(P.booking(a, b.id), { status: 'cancelled', holdUntil: null, updatedAt: at });
  const refunded = o.refunded + r.amount;
  const remaining = bookings.filter((b) => b.status !== 'cancelled' && !(r.release && r.bookingIds.includes(b.id)));
  const next: Order = {
    ...o,
    ...(res.giftcards ? { giftcards: res.giftcards } : {}),
    ...(res.charges ? { charges: res.charges } : {}),
    refunded,
    status: refunded >= o.paid ? (remaining.length ? 'refunded' : 'refunded') : 'partial',
    reason: r.reason,
    timeline: [...o.timeline, { ic: 'undo', text: `Refunded ${money(r.amount, true)} ${res.text} · ${r.reason}${r.release ? ' · seats released' : ''}`, at, by: r.by }],
    updatedAt: at
  };
  await p.db.set(P.order(a, id), next);
  await emit(p, a, 'order.refunded', { order: next, amount: r.amount });
  for (const booking of released) await emit(p, a, 'booking.updated', { booking, change: 'cancelled' });
  await refreshCustomer(p, a, o.customerId);
  await notify(p, a, { ic: 'xc', tone: 'danger', kind: 'Payments', title: `Refund issued · #${o.id}`, body: `${r.reason}, ${money(r.amount, true)} to ${o.customer.name}.`, href: `/orders/${o.id}`, events: ['cancel'] });
  if (r.notify) await sendTemplate(p, a, 'refund', next, { 'refund.amount': money(r.amount, true) }).catch(() => undefined);
  return next;
}

/** What cancelling some bookings would refund under each option, for the cancel dialogs. */
export async function cancelPreview(p: Platform, a: string, orderId: string, ids: string[] | 'all') {
  const { o, bookings } = await loadOrder(p, a, orderId);
  const [acct, settings, tours] = await Promise.all([accountOf(p, a), settingsOf(p, a), p.db.list<Tour>(P.tours(a))]);
  const target = bookings.filter((b) => (ids === 'all' || ids.includes(b.id)) && b.status !== 'cancelled');
  let policy = 0;
  let full = 0;
  let hours = Infinity;
  let pct = 100;
  let summary = '';
  for (const b of target) {
    const line = o.lines.find((l) => l.booking === b.id);
    if (!line) continue;
    const share = paidShare(o, line);
    const pol = policyFor(settings, tours.find((t) => t.id === b.tourId));
    const h = hoursBefore(acct, b.date, b.time);
    const pc = refundPct(h, pol.tiers);
    hours = Math.min(hours, h);
    pct = Math.min(pct, pc);
    summary ||= pol.summary || pol.name;
    policy += Math.round((share * pc) / 100);
    full += share;
  }
  const left = o.paid - o.refunded;
  if (ids === 'all') full = left;
  return { bookings: target.length, hours: Number.isFinite(hours) ? Math.round(hours) : 0, pct, policy: Math.min(policy, left), full: Math.min(full, left), paid: left, summary };
}

export async function cancelBookings(p: Platform, a: string, orderId: string, ids: string[] | 'all', r: { refund: 'policy' | 'full' | 'credit' | 'none'; reason: string; notify: boolean; by: string; weather?: boolean }) {
  const { o, bookings } = await loadOrder(p, a, orderId);
  const acct = await accountOf(p, a);
  const settings = await settingsOf(p, a);
  const target = bookings.filter((b) => (ids === 'all' || ids.includes(b.id)) && b.status !== 'cancelled');
  if (!target.length) throw badRequest('Those bookings are already cancelled');
  const tours = await p.db.list<Tour>(P.tours(a));
  let amount = 0;
  for (const b of target) {
    const line = o.lines.find((l) => l.booking === b.id);
    if (!line) continue;
    const share = paidShare(o, line);
    const policy = policyFor(settings, tours.find((t) => t.id === b.tourId));
    const pct = r.refund === 'none' ? 0 : r.refund === 'policy' ? (r.weather && policy.weatherFull ? 100 : refundPct(hoursBefore(acct, b.date, b.time), policy.tiers)) : 100;
    amount += Math.round((share * pct) / 100);
  }
  // Rounding: a whole-order full refund returns exactly what's left.
  if (ids === 'all' && (r.refund === 'full' || r.refund === 'credit')) amount = o.paid - o.refunded;
  amount = Math.min(amount, o.paid - o.refunded);
  const res = await giveRefund(p, a, o, amount, r.refund === 'credit' ? 'credit' : 'card', r.by);
  const at = nowIso();
  for (const b of target) await p.db.update(P.booking(a, b.id), { status: 'cancelled', holdUntil: null, updatedAt: at });
  const left = bookings.filter((b) => b.status !== 'cancelled' && !target.includes(b));
  const refunded = o.refunded + (r.refund === 'credit' ? 0 : amount);
  const next: Order = {
    ...o,
    ...(res.giftcards ? { giftcards: res.giftcards } : {}),
    ...(res.charges ? { charges: res.charges } : {}),
    refunded,
    status: left.length ? (refunded > 0 ? 'partial' : o.status) : r.weather && refunded > 0 ? 'refunded' : 'cancelled',
    reason: r.reason,
    timeline: [
      ...o.timeline,
      {
        ic: 'xc',
        text: `${target.length === bookings.length ? 'Order cancelled' : `Booking${target.length > 1 ? 's' : ''} ${target.map((b) => `#${b.id}`).join(', ')} cancelled`} · ${r.reason}${amount ? ` · ${r.refund === 'credit' ? 'credit' : 'refund'} ${money(amount, true)} ${res.text}` : ''}`,
        at,
        by: r.by
      }
    ],
    updatedAt: at
  };
  await p.db.set(P.order(a, orderId), next);
  const cancelled = target.map((b) => ({ ...b, status: 'cancelled' as const, holdUntil: null, updatedAt: at }));
  await emit(p, a, 'order.cancelled', { order: next, bookings: cancelled, amount });
  if (amount > 0 && r.refund !== 'credit') await emit(p, a, 'order.refunded', { order: next, amount });
  for (const booking of cancelled) await emit(p, a, 'booking.updated', { booking, change: 'cancelled' });
  await refreshCustomer(p, a, o.customerId);
  if (r.notify) await sendTemplate(p, a, r.weather ? 'weather' : 'cancel', next).catch(() => undefined);
  return { order: next, amount, giftcard: res.giftcard };
}

export async function reschedule(p: Platform, a: string, bookingId: string, r: { date: DayKey; time: string; notify: boolean; waiveFee: boolean; by: string }) {
  const b = await p.db.get<Booking>(P.booking(a, bookingId));
  if (!b) throw notFound('Booking not found');
  if (b.status === 'cancelled') throw badRequest('This booking is cancelled');
  const { o } = await loadOrder(p, a, b.orderId);
  const lineIdx = o.lines.findIndex((l) => l.booking === b.id);
  const old = o.lines[lineIdx];
  const tickets = Object.fromEntries(b.tickets.map((t) => [t.id, t.qty]));
  const addons = Object.fromEntries(b.addons.map((x) => [x.id, x.qty]));
  const q = await quote(p, a, [{ tourId: b.tourId, date: r.date, time: r.time, tickets, addons }], { ignoreBookings: [b.id] });
  const pl = q.priced[0].line;
  const settings = q.settings;
  const fee = !r.waiveFee && b.changes >= q.priced[0].tour.bookingRules.freeChanges ? settings.policies.changeFee : 0;
  const at = nowIso();
  const line: OrderLine = { ...old, date: r.date, time: r.time, tickets: pl.tickets, addons: pl.addons, fees: [...pl.fees, ...(fee ? [{ name: 'Change fee', amount: fee }] : [])], rules: pl.rules, sub: pl.sub, add: pl.add, fee: pl.fee + fee, adjust: pl.adjust, total: pl.total + fee };
  const lines = o.lines.map((l, i) => (i === lineIdx ? line : l));
  // The order keeps the discount it was sold with.
  const totals = totalsOf(lines.map((l) => ({ sub: l.sub, add: l.add, fee: l.fee, adjust: l.adjust, guests: l.guests, taxRate: l.taxRate })), o.taxRate, o.totals.discount);
  const diff = totals.total - o.totals.total;
  let next: Order = { ...o, lines, totals, timeline: [...o.timeline, { ic: 'calendar', text: `#${b.id} moved from ${fmtDay(b.date)} ${time12(b.time)} to ${fmtDay(r.date)} ${time12(r.time)}${diff ? ` · price ${diff > 0 ? 'up' : 'down'} ${money(Math.abs(diff), true)}` : ''}`, at, by: r.by }], updatedAt: at };
  const moved: Booking = { ...b, date: r.date, time: r.time, session: sessionKey(b.tourId, r.date, r.time), changes: b.changes + 1, updatedAt: at };
  await p.db.update(P.booking(a, b.id), { date: moved.date, time: moved.time, session: moved.session, changes: moved.changes, updatedAt: at });
  await p.db.set(P.order(a, o.id), next);
  await emit(p, a, 'booking.updated', { booking: moved, change: 'rescheduled', from: { date: b.date, time: b.time } });
  if (diff < 0 && o.paid - o.refunded > totals.total) {
    next = await refundOrder(p, a, o.id, { amount: Math.min(-diff, o.paid - o.refunded - totals.total), bookingIds: [], reason: 'Price difference after reschedule', release: false, notify: r.notify, by: r.by });
  }
  if (r.notify) await sendTemplate(p, a, 'confirm', next).catch(() => undefined);
  return { order: next, diff };
}

export async function checkIn(p: Platform, a: string, bookingId: string, r: { all?: boolean; guests?: boolean[] }) {
  const b = await p.db.get<Booking>(P.booking(a, bookingId));
  if (!b) throw notFound('Booking not found');
  if (b.status === 'cancelled' || b.status === 'pending') throw badRequest(b.status === 'cancelled' ? 'This booking is cancelled' : 'This booking isn’t paid yet');
  const guests = b.guests.map((g, i) => ({ ...g, checkedIn: r.all != null ? r.all : (r.guests?.[i] ?? g.checkedIn) }));
  const any = guests.length ? guests.some((g) => g.checkedIn) : !!r.all;
  const at = nowIso();
  const next = { ...b, guests, checkedIn: any, status: any ? ('checked-in' as const) : ('confirmed' as const), checkedInAt: any ? b.checkedInAt ?? at : null, updatedAt: at };
  await p.db.set(P.booking(a, b.id), next);
  if (any && !b.checkedIn) await emit(p, a, 'booking.checked_in', { booking: next });
  return next;
}

/* ---------- gift cards ---------- */

const GC_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const giftCode = () => {
  const b = randomBytes(8);
  const s = [...b].map((x) => GC_CHARS[x % GC_CHARS.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}`;
};
export async function issueGiftCard(p: Platform, a: string, g: { amount: number; buyer: string; recipient: string; email: string; message?: string; note: string; by: string; years?: number; at?: string }) {
  const settings = await settingsOf(p, a);
  const at = g.at ?? nowIso();
  const exp = new Date(at);
  exp.setFullYear(exp.getFullYear() + (g.years ?? settings.giftcards.years));
  const card: GiftCard = {
    id: newId(12),
    code: giftCode(),
    balance: g.amount,
    original: g.amount,
    buyer: g.buyer,
    recipient: g.recipient,
    email: g.email,
    message: g.message ?? '',
    expiresAt: exp.toISOString().slice(0, 10),
    disabled: false,
    history: [{ text: g.note, amount: g.amount, at }],
    createdAt: at,
    updatedAt: at
  };
  await p.db.set(P.giftcard(a, card.id), card);
  return card;
}

/* ---------- display helpers for API responses ---------- */

export function bookingView(b: Booking, today: DayKey) {
  return { ...b, display: bookingStatus(b, today) };
}
