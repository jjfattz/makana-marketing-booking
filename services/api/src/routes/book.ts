/**
 * Guest booking on websites, with no sign-in: what a tour sells, its open sessions, quotes, seat
 * holds during checkout, and checkout itself. The <makana-calendar> and <makana-book> components
 * (served from /v1/embed.js) call these from Makana-hosted sites and from any other site.
 *
 *   GET    /v1/book/:account/tours/:tour            tickets, add-ons, questions, policies, payments
 *   GET    /v1/book/:account/tours/:tour/sessions   open sessions with seats left and prices
 *   POST   /v1/book/:account/quote                  prices, discounts, gift cards, what's due now
 *   POST   /v1/book/:account/holds                  holds seats while the guest checks out
 *   DELETE /v1/book/:account/holds/:id
 *   POST   /v1/book/:account/checkout               pays and places the order through placeOrder
 *
 * :account is the account id or handle, :tour the tour id or slug. Every route checks the page's Origin against the
 * business's Makana sites and its allowed sites (embedAccess, #19), and checkout credits an allowed site's reseller.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import {
  addDays,
  extraRoom,
  feesFor,
  instant,
  nowIso,
  priceLine,
  ticketsOf,
  time12,
  fmtDay,
  hostCovered,
  z,
  type Account,
  type AccountSettings,
  type Addon,
  type CancelPolicy,
  type Customer,
  type Guest,
  type Order,
  type Partner,
  type Question,
  type Site,
  type Ticket,
  type Tour
} from '@makana/core';
import { clientIp, type Platform } from '@makana/platform';
import { P, HttpError, badRequest, notFound, sanitizeHtml } from '../lib.ts';
import {
  chargeCard,
  departures,
  findOrCreateCustomer,
  manageUrl,
  maskCard,
  placeOrder,
  planGiftCards,
  policyFor,
  primaryDomain,
  quote,
  settingsOf,
  todayFor,
  type Hold,
  type LineRequest
} from '../booking.ts';
import { deviceOf } from './pay.ts';

/** The booking components, one script for every site. */
const EMBED_JS = readFileSync(new URL('../embed/v1.js', import.meta.url), 'utf8');

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-25');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 08:30');
const qty = z.record(z.string().max(40), z.number().int().min(0).max(1000));
const holdId = z.string().regex(/^[\w-]{16,40}$/);
const LineIn = z.object({ tour: z.string().min(1).max(80), date: day, time: hhmm, tickets: qty, addons: qty.default({}), site: z.string().max(40).default('') });
const QuoteIn = LineIn.extend({ hold: holdId.optional(), promo: z.string().max(40).default(''), giftCards: z.array(z.string().max(40)).max(5).default([]), email: z.string().max(200).default('') });
const HoldIn = LineIn.extend({ replace: holdId.optional() });
const answers = z.record(z.string().max(40), z.string().max(2000)).default({});
const CheckoutIn = QuoteIn.extend({
  customer: z.object({
    name: z.string().trim().min(1, 'Enter your name').max(120),
    email: z.string().trim().email('Enter a valid email address').max(200),
    phone: z.string().trim().max(40).default(''),
    marketing: z.boolean().default(false)
  }),
  answers,
  guests: z.array(z.object({ name: z.string().trim().max(120).default(''), answers })).max(1000).default([]),
  pickup: z.string().max(120).default(''),
  note: z.string().max(2000).default(''),
  agree: z.boolean().default(false),
  /** The lead guest signs the tour's waiver by typing their name. */
  waiver: z.object({ signature: z.string().trim().max(120) }).optional(),
  /** A Stripe PaymentMethod from Stripe Elements (production). */
  paymentMethod: z.string().max(100).optional(),
  /** After a 3D Secure challenge: the PaymentIntent the guest authenticated, sent with the same checkout. */
  paymentIntent: z.string().max(100).optional(),
  /** Test card details (local development only; Stripe refuses raw card numbers). */
  card: z.object({ number: z.string().max(30), exp: z.string().max(10), cvc: z.string().max(6), zip: z.string().max(12).optional() }).optional(),
  landing: z.string().max(500).default(''),
  utm: z.string().max(300).default('')
});

/** Simple fixed-window limiter per key (per instance). */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; until: number }>();
  return (key: string) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.until < now) {
      if (hits.size > 10_000) hits.clear();
      hits.set(key, { n: 1, until: now + windowMs });
      return true;
    }
    return ++h.n <= max;
  };
}

async function read<T extends z.ZodTypeAny>(c: Context, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw badRequest(parsed.error.issues.map((i) => i.message).join('; '));
  return parsed.data;
}

const clean = (s: string) => s.replace(/[^\w-]/g, '').slice(0, 80);

/** "Full refund if you cancel at least 24 hours before. 50% refund if you cancel at least 12 hours before. No refund after that." */
export function cancelWords(policy: Pick<CancelPolicy, 'tiers' | 'summary'>) {
  if (policy.summary.trim()) return policy.summary.trim();
  const tiers = [...policy.tiers].sort((x, y) => y.hours - x.hours);
  const when = (h: number) => (h === 0 ? 'any time before departure' : `at least ${h >= 48 && h % 24 === 0 ? `${h / 24} days` : `${h} hour${h === 1 ? '' : 's'}`} before`);
  const parts = tiers.filter((t) => t.pct > 0).map((t) => `${t.pct >= 100 ? 'Full refund' : `${t.pct}% refund`} if you cancel ${when(t.hours)}`);
  if (!parts.length) return 'Bookings can’t be refunded.';
  return `${parts.join('. ')}.${tiers.at(-1)!.pct === 0 ? ' No refund after that.' : ''}`;
}

/** "Free cancellation up to 24 hours before", when the policy gives full refunds. */
export function freeUntil(policy: Pick<CancelPolicy, 'tiers'>) {
  const full = policy.tiers.filter((t) => t.pct >= 100).sort((x, y) => x.hours - y.hours)[0];
  if (!full) return '';
  return full.hours === 0 ? 'Free cancellation' : `Free cancellation up to ${full.hours >= 48 && full.hours % 24 === 0 ? `${full.hours / 24} days` : `${full.hours} hours`} before`;
}

/** Tickets guests can book online. Private tours sell the boat and extra guests. */
const webTickets = (t: Tour) => ticketsOf(t).filter((x) => (x as Partial<Ticket>).channels?.web !== false);

/** How a tour is paid for online: in full, a deposit, or nothing until the guest arrives. */
const payMode = (t: Tour) => (t.bookingRules.payment === 'deposit' ? 'deposit' : t.bookingRules.payment === 'later' ? 'arrival' : 'card');
/** What the guest pays today, after gift cards. */
function dueNow(t: Tour, total: number, gift: number) {
  const mode = payMode(t);
  if (mode === 'arrival') return 0;
  if (mode === 'deposit') return Math.max(0, Math.round((total * (t.bookingRules.deposit || 25)) / 100) - gift);
  return Math.max(0, total - gift);
}

export function bookRoutes(p: Platform) {
  const r = new Hono();
  const quoteLimit = limiter(120, 60_000);
  const holdLimit = limiter(20, 10 * 60_000);
  const payLimit = limiter(10, 10 * 60_000);

  r.use('/v1/book/*', cors({ origin: '*', allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'], allowHeaders: ['content-type'], maxAge: 600 }));
  // Answers depend on the page's Origin (allowed sites, embedAccess), so caches keep one copy per origin: a tour's
  // details cached for an allowed site must never be handed to a refused one.
  r.use('/v1/book/*', async (c, next) => {
    await next();
    c.res.headers.append('vary', 'Origin');
  });

  /** The booking components. Hosted sites load it with ?account=…&site=…; other sites use data-account on the tag. */
  r.get('/v1/embed.js', (c) =>
    c.body(EMBED_JS, 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*' })
  );

  async function accountFor(ref: string): Promise<Account> {
    const id = clean(ref);
    let acct = id ? await p.db.get<Account>(P.account(id)) : null;
    if (!acct && id) {
      const h = await p.db.get<{ accountId: string }>(P.accountHandle(id));
      if (h) acct = await p.db.get<Account>(P.account(h.accountId));
    }
    if (!acct || acct.status !== 'active') throw notFound('This business isn’t taking online bookings');
    return acct;
  }
  const hostOf = (url: string) => {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return '';
    }
  };
  /**
   * Where the components may run (#19). Browsers send Origin with every request the components make from a page on
   * another site, so the check is on that. Allowed: the dashboard and the API's own pages (/pay, /b, theme previews),
   * every host of the account's Makana sites (and <handle>.localhost outside production), and the domains in
   * Websites → Embeds → Allowed sites, subdomains included. Anything else gets a 403 with `reason: 'not-allowed'`,
   * and the components hide themselves (embed/v1.js).
   *
   * A request with no Origin (a server, curl) isn't a component on someone's page and goes through: the point is that
   * other websites can't show or sell a business's tours, not to hide its public availability. Origin "null" comes
   * from sandboxed frames such as the theme editor's preview: it may read (`read`: tours, sessions, quotes, releasing a
   * hold) but not hold seats or check out (`book`).
   *
   * Returns the reseller partner to credit: the allowed domain's partner, longest matching domain first.
   */
  async function embedAccess(c: Context, acct: Account, mode: 'read' | 'book'): Promise<{ partnerId: string }> {
    const origin = c.req.header('origin');
    if (!origin) return { partnerId: '' };
    const refuse = (where: string) =>
      new HttpError(403, `${acct.name} hasn’t allowed its booking components on ${where}. The business can add the site under Websites → Embeds → Allowed sites.`, { reason: 'not-allowed' });
    if (origin === 'null') {
      if (mode === 'read') return { partnerId: '' };
      throw refuse('this page');
    }
    const host = hostOf(origin);
    if (!host) throw refuse('this page');
    if (host === hostOf(p.config.dashboardUrl) || host === hostOf(p.config.apiUrl)) return { partnerId: '' };
    const [settings, sites] = await Promise.all([settingsOf(p, acct.id), p.db.list<Site>(P.sites(acct.id))]);
    const local = p.config.env !== 'prod';
    if (sites.some((s) => s.domains.some((d) => hostCovered(host, d.host)) || (local && host === `${s.handle}.localhost`))) return { partnerId: '' };
    const hit = settings.embeds.allowed.filter((x) => hostCovered(host, x.domain)).sort((x, y) => y.domain.length - x.domain.length)[0];
    if (!hit) throw refuse(host);
    return { partnerId: hit.partnerId };
  }

  async function siteFor(a: string, ref: string): Promise<Site | null> {
    const id = clean(ref);
    return id ? await p.db.get<Site>(P.site(a, id)) : null;
  }
  async function tourFor(a: string, ref: string, site: Site | null): Promise<Tour> {
    const id = clean(ref);
    let t = id ? await p.db.get<Tour>(P.tour(a, id)) : null;
    if (!t && id) t = (await p.db.list<Tour>(P.tours(a), { where: [['slug', '==', id]], limit: 1 }))[0] ?? null;
    if (!t || t.status !== 'active' || (site && site.tours !== 'all' && !site.tours.includes(t.id))) throw notFound('This tour isn’t available to book online');
    return t;
  }

  /**
   * The rules a website booking follows on top of point of sale's: only tickets, add-ons and sessions
   * sold online, the tour's booking window and cut-off, and its guest limits.
   */
  async function checkLine(acct: Account, tour: Tour, b: z.infer<typeof LineIn>, addonLib: Addon[]) {
    const tickets = webTickets(tour);
    const want = Object.entries(b.tickets).filter(([, n]) => n > 0);
    if (!want.length) throw badRequest('Add at least one ticket');
    for (const [id, n] of want) {
      const t = tickets.find((x) => x.id === id) as (Partial<Ticket> & { name: string }) | undefined;
      if (!t) throw badRequest('That ticket can’t be booked online');
      if (t.min != null && n < t.min) throw badRequest(`Book at least ${t.min} × ${t.name}`);
      if (t.max != null && t.max > 0 && n > t.max) throw badRequest(`Book up to ${t.max} × ${t.name}`);
    }
    if (tour.priceUnit === 'group') {
      if ((b.tickets.unit ?? 0) !== 1) throw badRequest('Book one private trip at a time');
    } else {
      const guests = want.reduce((s, [, n]) => s + n, 0);
      const rules = tour.bookingRules;
      if (guests < rules.minGuests) throw badRequest(`Book at least ${rules.minGuests} guests`);
      if (guests > rules.maxGuests) throw badRequest(`Book up to ${rules.maxGuests} guests online. Contact us for bigger groups.`);
      const needsAdult = want.some(([id]) => (tickets.find((x) => x.id === id) as Partial<Ticket>)?.needsAdult);
      if (needsAdult && !want.some(([id]) => !(tickets.find((x) => x.id === id) as Partial<Ticket>)?.needsAdult)) throw badRequest('Children must be booked with an adult');
    }
    for (const [id, n] of Object.entries(b.addons)) if (n > 0 && !webAddons(tour, addonLib).some((x) => x.id === id)) throw badRequest('That add-on isn’t available online');
    const today = todayFor(acct);
    if (b.date < today || b.date > addDays(today, tour.bookingRules.horizonDays)) throw badRequest(`${tour.name} can be booked up to ${tour.bookingRules.horizonDays} days ahead`);
    const dep = (await departures(p, acct.id, b.date, b.date, { tourId: tour.id, tours: [tour] })).find((d) => d.time === b.time);
    if (!dep || !dep.web) throw badRequest(`${tour.name} doesn’t run at ${time12(b.time)} on ${fmtDay(b.date)}`);
    if (instant(b.date, b.time, acct.timezone) - tour.bookingRules.cutoffMinutes * 60_000 < Date.now()) throw badRequest(`Online booking for ${time12(b.time)} on ${fmtDay(b.date)} has closed. Call us to check for space.`);
    return dep;
  }
  const webAddons = (tour: Tour, lib: Addon[]) =>
    tour.addons
      .filter((x) => x.on)
      .map((x) => lib.find((a) => a.id === x.id))
      .filter((a): a is Addon => !!a && a.channels.web);
  const lineOf = (tour: Tour, b: z.infer<typeof LineIn>): LineRequest => ({ tourId: tour.id, date: b.date, time: b.time, tickets: b.tickets, addons: b.addons });

  /** Everything the booking flow needs to know about a tour. */
  r.get('/v1/book/:acct/tours/:tour', async (c) => {
    const acct = await accountFor(c.req.param('acct'));
    await embedAccess(c, acct, 'read');
    const site = await siteFor(acct.id, c.req.query('site') ?? '');
    const tour = await tourFor(acct.id, c.req.param('tour'), site);
    const [settings, addonLib] = await Promise.all([settingsOf(p, acct.id), p.db.list<Addon>(P.addons(acct.id))]);
    const pol = tour.policies;
    const shown = (k: string, d = true) => pol.show[k] ?? d;
    const text = (x: { useDefault: boolean; title: string; html: string }, def: { title: string; html: string }) => (x.useDefault ? def : x);
    const disclaimer = text(pol.disclaimer, settings.policies.disclaimer);
    const privacy = text(pol.privacy, settings.policies.privacy);
    const cancel = policyFor(settings, tour);
    const waiver = pol.waiver ? settings.policies.waivers.find((w) => w.id === pol.waiver) : undefined;
    const tickets = webTickets(tour) as (Partial<Ticket> & { id: string; name: string; price: number })[];
    c.header('cache-control', 'public, max-age=60');
    return c.json({
      account: { id: acct.id, name: acct.name, handle: acct.handle, currency: acct.currency, locale: acct.locale, timezone: acct.timezone, email: acct.contactEmail ?? '', phone: acct.phone ?? '' },
      today: todayFor(acct),
      tour: {
        id: tour.id,
        slug: tour.slug,
        name: tour.name,
        subtitle: tour.subtitle,
        image: tour.images[0]?.src ?? '',
        durationMinutes: tour.durationMinutes,
        unit: tour.priceUnit === 'group',
        groupSize: tour.groupSize,
        priceFrom: tour.priceFrom,
        location: { name: tour.location.name, address: tour.location.address },
        checkinMinutes: tour.bookingRules.checkinMinutes
      },
      tickets: tickets.map((t) => ({ id: t.id, name: t.name, desc: t.desc ?? '', price: t.price, seat: t.seat !== false, min: t.min ?? null, max: t.id === 'unit' ? 1 : t.id === 'extra' ? extraRoom(tour) : (t.max ?? null), needsAdult: !!t.needsAdult })),
      addons: webAddons(tour, addonLib).map((x) => ({ id: x.id, name: x.name, desc: x.desc, price: x.price, per: x.per, max: x.max, image: x.image })),
      questions: tour.questions.map((q: Question) => ({ id: q.id, label: q.label, type: q.type, per: q.per, req: q.req, help: q.help, options: q.options, unit: q.unit, min: q.min, max: q.max, tickets: q.tickets })),
      pickups: tour.offerPickup ? tour.pickups.map((x) => ({ name: x.name, addr: x.addr, minutes: x.minutes })) : [],
      rules: { minGuests: tour.bookingRules.minGuests, maxGuests: tour.bookingRules.maxGuests, horizonDays: tour.bookingRules.horizonDays, cutoffMinutes: tour.bookingRules.cutoffMinutes, hold: tour.bookingRules.hold, payment: payMode(tour), deposit: tour.bookingRules.deposit || 25 },
      policies: {
        agree: pol.requireAgree,
        cancel: shown('cancel.checkout') ? { name: cancel.name, text: cancelWords(cancel), short: freeUntil(cancel) } : null,
        disclaimer: shown('disclaimer.checkout') && disclaimer.html.trim() ? { title: disclaimer.title || 'Disclaimer', html: sanitizeHtml(disclaimer.html) } : null,
        privacy: shown('privacy.checkout') && privacy.html.trim() ? { title: privacy.title || 'Privacy policy', html: sanitizeHtml(privacy.html) } : null,
        waiver: waiver ? { name: waiver.name, version: waiver.version, html: sanitizeHtml(waiver.html) } : null
      },
      checkout: { phone: settings.policies.checkout.mobile, marketing: settings.policies.checkout.marketing && shown('privacy.consent'), guestNames: settings.policies.checkout.guestNames, holdMinutes: settings.checkout.holdMinutes },
      payments: {
        kind: p.payments.kind,
        ready: p.payments.kind === 'fake' || settings.payments.status === 'enabled',
        publishableKey: p.payments.kind === 'stripe' ? (process.env.STRIPE_PUBLISHABLE_KEY ?? '') : '',
        giftcards: settings.payments.methods.giftcards
      }
    });
  });

  /** Open sessions for a tour: seats left and the price of the first ticket, for the calendar. */
  r.get('/v1/book/:acct/tours/:tour/sessions', async (c) => {
    const acct = await accountFor(c.req.param('acct'));
    await embedAccess(c, acct, 'read');
    const site = await siteFor(acct.id, c.req.query('site') ?? '');
    const tour = await tourFor(acct.id, c.req.param('tour'), site);
    const today = todayFor(acct);
    const asked = c.req.query('from') ?? '';
    const from = day.safeParse(asked).success && asked > today ? asked : today;
    const days = Math.min(62, Math.max(1, Number(c.req.query('days')) || 35));
    const last = addDays(today, tour.bookingRules.horizonDays);
    const to = addDays(from, days - 1) < last ? addDays(from, days - 1) : last;
    const settings = await settingsOf(p, acct.id);
    const deps = from <= to ? await departures(p, acct.id, from, to, { tourId: tour.id, tours: [tour] }) : [];
    const first = webTickets(tour)[0];
    const priced = { ...tour, fees: feesFor(settings, tour.id) };
    const now = Date.now();
    const cutoff = tour.bookingRules.cutoffMinutes * 60_000;
    const sessions = deps
      .filter((d) => d.web && !d.closed && instant(d.date, d.time, acct.timezone) - cutoff > now)
      .map((d) => {
        const line = first ? priceLine(priced, { tourId: tour.id, date: d.date, time: d.time, tickets: { [first.id]: 1 } }, [], { today, prices: d.prices, fill: d.cap ? d.booked / d.cap : null }) : null;
        return { date: d.date, time: d.time, left: Math.max(0, d.cap - d.booked - d.held), price: line ? line.sub + line.adjust : 0 };
      });
    c.header('cache-control', 'no-store');
    return c.json({ today, from, to, last, priceFor: first?.name ?? '', sessions });
  });

  /** Prices the booking with its discounts and gift cards. Problems with a code don't fail the quote. */
  r.post('/v1/book/:acct/quote', async (c) => {
    if (!quoteLimit(clientIp(c.req.header('x-forwarded-for')))) return c.json({ error: { message: 'Too many requests. Wait a moment and try again.' } }, 429);
    const acct = await accountFor(c.req.param('acct'));
    await embedAccess(c, acct, 'read');
    const b = await read(c, QuoteIn);
    const site = await siteFor(acct.id, b.site);
    const tour = await tourFor(acct.id, b.tour, site);
    await checkLine(acct, tour, b, await p.db.list<Addon>(P.addons(acct.id)));
    const customer = await customerByEmail(acct.id, b.email);
    const q = await quote(p, acct.id, [lineOf(tour, b)], { ignoreHold: b.hold, sale: { channel: site ? 'website' : 'embed', promo: b.promo, customer } });
    let giftcards: { masked: string; amount: number; balance: number }[] = [];
    let giftError = '';
    try {
      giftcards = (await planGiftCards(p, acct.id, b.giftCards, q.totals.total, q.today, q.settings)).map((g) => ({ masked: maskCard(g.code), amount: g.amount, balance: g.balance }));
    } catch (e) {
      giftError = (e as Error).message;
    }
    const gift = giftcards.reduce((s, g) => s + g.amount, 0);
    const line = q.priced[0]!.line;
    return c.json({
      line: { tickets: line.tickets, addons: line.addons, fees: line.fees, rules: line.rules, guests: line.guests, seats: line.seats },
      totals: q.totals,
      taxes: q.taxes,
      discounts: q.discounts.map((d) => ({ kind: d.kind, name: d.name, amount: d.amount })),
      promo: q.promo?.code ?? '',
      promoError: q.promoError,
      promoNote: q.promoNote,
      giftcards,
      giftError,
      payNow: dueNow(tour, q.totals.total, gift),
      payLater: Math.max(0, q.totals.total - gift - dueNow(tour, q.totals.total, gift))
    });
  });

  async function customerByEmail(a: string, email: string): Promise<Customer | null> {
    const e = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
    return (await p.db.list<Customer>(P.customers(a), { where: [['email', '==', e]], limit: 1 }))[0] ?? null;
  }

  /** Holds seats for the account's hold time while the guest fills in their details and pays. */
  r.post('/v1/book/:acct/holds', async (c) => {
    if (!holdLimit(clientIp(c.req.header('x-forwarded-for')))) return c.json({ error: { message: 'Too many requests. Wait a few minutes and try again.' } }, 429);
    const acct = await accountFor(c.req.param('acct'));
    await embedAccess(c, acct, 'book');
    const b = await read(c, HoldIn);
    const site = await siteFor(acct.id, b.site);
    const tour = await tourFor(acct.id, b.tour, site);
    const dep = await checkLine(acct, tour, b, await p.db.list<Addon>(P.addons(acct.id)));
    if (b.replace) await p.db.delete(P.hold(acct.id, b.replace)).catch(() => undefined);
    if (!tour.bookingRules.hold) return c.json({ id: null, until: null });
    // Checks there are seats, counting other guests' holds.
    const q = await quote(p, acct.id, [lineOf(tour, b)]);
    const settings = q.settings;
    const now = Date.now();
    const hold: Hold = { id: randomBytes(16).toString('base64url'), tourId: tour.id, session: dep.key, date: b.date, time: b.time, seats: q.priced[0]!.line.seats, until: new Date(now + settings.checkout.holdMinutes * 60_000).toISOString(), createdAt: nowIso() };
    await p.db.set(P.hold(acct.id, hold.id), hold);
    // Tidy up holds on this session that ran out.
    for (const h of await p.db.list<Hold>(P.holds(acct.id), { where: [['session', '==', dep.key]] })) if (Date.parse(h.until) < now) await p.db.delete(P.hold(acct.id, h.id)).catch(() => undefined);
    return c.json({ id: hold.id, until: hold.until, minutes: settings.checkout.holdMinutes }, 201);
  });
  r.delete('/v1/book/:acct/holds/:id', async (c) => {
    const acct = await accountFor(c.req.param('acct'));
    await embedAccess(c, acct, 'read');
    if (holdId.safeParse(c.req.param('id')).success) await p.db.delete(P.hold(acct.id, c.req.param('id'))).catch(() => undefined);
    return c.body(null, 204);
  });

  /** Pays and books. Goes through placeOrder like point of sale, so emails, alerts, webhooks and reports all follow. */
  r.post('/v1/book/:acct/checkout', async (c) => {
    const ip = clientIp(c.req.header('x-forwarded-for'));
    if (!payLimit(ip)) return c.json({ error: { message: 'Too many attempts. Wait a few minutes and try again.' } }, 429);
    const acct = await accountFor(c.req.param('acct'));
    const access = await embedAccess(c, acct, 'book');
    const b = await read(c, CheckoutIn);
    const site = await siteFor(acct.id, b.site);
    const tour = await tourFor(acct.id, b.tour, site);
    const [settings, addonLib] = await Promise.all([settingsOf(p, acct.id), p.db.list<Addon>(P.addons(acct.id))]);
    await checkLine(acct, tour, b, addonLib);
    const mode = payMode(tour);
    if (mode !== 'arrival' && p.payments.kind === 'stripe' && settings.payments.status !== 'enabled') throw new HttpError(402, `${acct.name} isn’t taking card payments online yet. Contact them to book.`);
    if (settings.policies.checkout.mobile && !b.customer.phone) throw badRequest('Enter a mobile number for day-of updates');

    // Guests in ticket order, as placeOrder lists them: names, per-guest answers, and the lead guest's waiver.
    const line = priceLine({ ...tour, fees: feesFor(settings, tour.id) }, { ...lineOf(tour, b), addons: b.addons }, addonLib, { today: todayFor(acct) });
    const types = tour.priceUnit === 'group' ? Array.from({ length: line.guests }, () => 'Guest') : line.tickets.flatMap((t) => Array.from({ length: t.qty }, () => t.name));
    const asked = (q: Question, type: string) => q.tickets === 'all' || q.tickets === type;
    const problems: string[] = [];
    const answered = (q: Question, v: string | undefined) => {
      if (q.type === 'file') return true; // Uploads at checkout are planned.
      if (q.type === 'consent') return v === 'Yes';
      return !!v?.trim();
    };
    const bookingAnswers: Record<string, string> = {};
    for (const q of tour.questions.filter((x) => x.per === 'booking')) {
      const v = b.answers[q.id]?.trim() ?? '';
      if (q.req && !answered(q, v)) problems.push(`Answer “${q.label}”`);
      if (v) bookingAnswers[q.id] = v;
    }
    const waiver = tour.policies.waiver ? settings.policies.waivers.find((w) => w.id === tour.policies.waiver) : undefined;
    if (waiver && !b.waiver?.signature) problems.push(`Sign the ${waiver.name}`);
    const guests: Guest[] = types.map((type, i) => {
      const g = b.guests[i];
      const ans: Record<string, string> = {};
      for (const q of tour.questions.filter((x) => x.per === 'guest' && asked(x, type))) {
        const v = g?.answers[q.id]?.trim() ?? '';
        if (q.req && !answered(q, v) && !problems.some((x) => x.includes(q.label))) problems.push(`Answer “${q.label}” for every guest`);
        if (v) ans[q.id] = v;
      }
      return { name: g?.name || (i === 0 ? b.customer.name : ''), type, waiver: i === 0 && !!waiver && !!b.waiver?.signature, checkedIn: false, answers: ans };
    });
    if (tour.policies.requireAgree && !b.agree) problems.push('Tick the box to agree to the booking terms');
    if (b.pickup && tour.offerPickup && !tour.pickups.some((x) => x.name === b.pickup)) problems.push('Choose a pickup from the list');
    if (problems.length) throw badRequest(problems.join('. '));

    // An allowed site credited to a reseller (#19): the order carries the partner, so its commission and the
    // reseller's seat caps and blocks apply (placeOrder). Only an active reseller is credited.
    const credited = access.partnerId ? await p.db.get<Partner>(P.partner(acct.id, access.partnerId)) : null;
    const partner = credited?.kind === 'reseller' && credited.status === 'active' ? credited : null;
    const source = partner ? `${partner.name} (embed)` : site ? primaryDomain(site) : (() => {
      try {
        return new URL(c.req.header('origin') ?? '').host || 'Website embed';
      } catch {
        return 'Website embed';
      }
    })();
    const customer = await findOrCreateCustomer(p, acct.id, { name: b.customer.name, email: b.customer.email, phone: b.customer.phone, source, marketing: b.customer.marketing });
    if (b.customer.marketing && !customer.marketing) await p.db.update(P.customer(acct.id, customer.id), { marketing: true, updatedAt: nowIso() });

    const { order } = await placeOrder(p, acct.id, {
      customer,
      channel: site ? 'website' : 'embed',
      siteId: site?.id,
      partnerId: partner?.id,
      landing: b.landing,
      utm: b.utm,
      device: deviceOf(c.req.header('user-agent') ?? ''),
      lines: [{ ...lineOf(tour, b), answers: bookingAnswers, guests, pickup: b.pickup, guestNote: b.note.trim() }],
      pay: mode,
      promo: b.promo,
      giftCards: b.giftCards,
      hold: b.hold,
      charge: async (amount, description, scope) => {
        const ch = await chargeCard(p, acct.id, { amount, description: `${acct.name} · ${description}`, card: b.card, paymentMethod: b.paymentMethod, paymentIntent: b.paymentIntent, moto: false, scope });
        return { id: ch.id, method: `Card · ${ch.brand[0]!.toUpperCase()}${ch.brand.slice(1)} ··${ch.last4}`, record: ch.record };
      },
      by: { name: b.customer.name }
    });
    if (waiver && b.waiver?.signature) await signedWaiver(acct.id, order, waiver.id, `${waiver.name} v${waiver.version} signed by ${b.waiver.signature}`);
    return c.json(
      {
        // tax and currency are for the purchase event the checkout sends to the page's GA4 and Meta pixel (#17).
        order: { id: order.id, number: order.number, status: order.status, total: order.totals.total, tax: order.totals.tax, currency: acct.currency, paid: order.paid, due: order.totals.total - order.paid, method: order.method },
        email: order.customer.email,
        manageUrl: manageUrl(p, acct.id, order.id)
      },
      201
    );
  });

  /** Counts a waiver signature and notes it on the order. */
  async function signedWaiver(a: string, order: Order, waiverId: string, text: string) {
    await p.db.transaction(async (tx) => {
      const raw = (await tx.get<{ policies?: AccountSettings['policies'] }>(P.settings(a))) ?? {};
      const list = raw.policies?.waivers;
      if (!raw.policies || !list?.some((w) => w.id === waiverId)) return;
      tx.set(P.settings(a), { ...raw, policies: { ...raw.policies, waivers: list.map((w) => (w.id === waiverId ? { ...w, signed: (w.signed ?? 0) + 1 } : w)) } });
    });
    await p.db.update(P.order(a, order.id), { timeline: [...order.timeline, { ic: 'doc', text, at: nowIso(), by: '' }] });
  }

  return r;
}
