/**
 * The booking side of the product: what a tour sells (tickets, schedules, add-ons, questions,
 * policies), and what gets sold (customers, orders, bookings), plus promotions, partners,
 * notifications, account settings and the Makana HQ records. Money is in cents.
 */
import { z } from 'zod';
import { WEBHOOK_EVENTS } from './calc.ts';

const text = (max = 200) => z.string().trim().max(max);
const isoDate = z.string();
const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-25');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time, like 17:15');
const cents = z.number().int().min(0).max(100_000_000);

/* ---------- what a tour sells ---------- */

export const Ticket = z.object({
  id: z.string().min(1).max(40),
  name: text(80).min(1),
  desc: text(160).default(''),
  price: cents,
  on: z.boolean().default(true),
  /** Takes a seat. Infants on a lap don't. */
  seat: z.boolean().default(true),
  /** Staff check an ID at check-in (kamaʻāina, military). */
  idCheck: z.boolean().default(false),
  min: z.number().int().min(0).max(100).nullable().default(null),
  max: z.number().int().min(0).max(100).nullable().default(null),
  ageFrom: z.number().int().min(0).max(120).nullable().default(null),
  ageTo: z.number().int().min(0).max(120).nullable().default(null),
  /** Can only be booked with an adult ticket in the same booking. */
  needsAdult: z.boolean().default(false),
  channels: z.object({ web: z.boolean().default(true), pos: z.boolean().default(true), resale: z.boolean().default(true) }).prefault({})
});
export type Ticket = z.infer<typeof Ticket>;

export const Schedule = z.object({
  id: z.string().min(1).max(40),
  name: text(80).default('Departures'),
  from: dayKey,
  to: z.union([dayKey, z.literal('')]).default(''),
  dows: z.array(z.number().int().min(0).max(6)).max(7).default([0, 1, 2, 3, 4, 5, 6]),
  times: z.array(hhmm).max(24).default([]),
  cap: z.number().int().min(1).max(10000).default(20),
  resource: text(120).default(''),
  guide: text(120).default('')
});
export type Schedule = z.infer<typeof Schedule>;

const closureDay = z.string().regex(/^(\d{4}-)?\d{2}-\d{2}$/, 'Use a date like 2026-12-25, or 12-25 for every year');
/** A closed day or range. "12-25" style dates repeat every year. */
export const Closure = z.object({ name: text(80).min(1), date: closureDay, to: closureDay.optional() });
export const PricingRule = z.object({
  id: z.string().min(1).max(40),
  name: text(80).min(1),
  on: z.boolean().default(true),
  kind: z.enum(['dates', 'lead', 'group', 'fill', 'dow']),
  pct: z.number().min(-100).max(500),
  from: z.string().max(10).optional(),
  to: z.string().max(10).optional(),
  n: z.number().int().min(0).max(1000).optional(),
  dows: z.array(z.number().int().min(0).max(6)).optional()
});
export type PricingRule = z.infer<typeof PricingRule>;
export const Fee = z.object({ id: z.string().min(1).max(40), name: text(80).min(1), amount: cents, per: z.enum(['guest', 'booking']).default('guest') });

export const QUESTION_TYPES = ['short', 'long', 'number', 'weight', 'height', 'select', 'radio', 'checks', 'yesno', 'date', 'email', 'phone', 'file', 'consent'] as const;
export const Question = z.object({
  id: z.string().min(1).max(40),
  label: text(200).min(1),
  type: z.enum(QUESTION_TYPES).default('short'),
  /** Asked once per booking, or for every guest. */
  per: z.enum(['booking', 'guest']).default('booking'),
  req: z.boolean().default(false),
  help: text(300).default(''),
  options: z.array(text(120)).max(40).default([]),
  unit: text(10).default(''),
  min: z.string().max(10).default(''),
  max: z.string().max(10).default(''),
  /** Shown on manifests. */
  manifest: z.boolean().default(true),
  /** Which tickets it's asked for: "all" or a ticket name. */
  tickets: z.string().max(80).default('all')
});
export type Question = z.infer<typeof Question>;

export const PolicyText = z.object({ useDefault: z.boolean().default(true), title: text(120).default(''), html: text(20000).default('') });
export const TourPolicies = z.object({
  disclaimer: PolicyText.default({ useDefault: false, title: '', html: '' }),
  cancel: PolicyText.default({ useDefault: true, title: '', html: '' }),
  privacy: PolicyText.default({ useDefault: true, title: '', html: '' }),
  /** Guests tick a box agreeing to these at checkout. */
  requireAgree: z.boolean().default(true),
  /** Cancellation policy id from Settings → Policies. Empty uses the default. */
  cancelPolicy: z.string().default(''),
  /** Where each policy shows, e.g. "disclaimer.page" -> true. Missing keys use the defaults. */
  show: z.record(z.string(), z.boolean()).default({}),
  /** Waiver id guests sign before the trip. Empty means none. */
  waiver: z.string().default('')
});
export const Pickup = z.object({ name: text(120).min(1), addr: text(200).default(''), minutes: z.number().int().min(0).max(600).default(30), fee: cents.default(0) });
export const BookingRules = z.object({
  /** Online sales stop this many minutes before departure. */
  cutoffMinutes: z.number().int().min(0).max(60 * 24 * 14).default(120),
  /** How far ahead guests can book, in days. */
  horizonDays: z.number().int().min(1).max(730).default(365),
  minGuests: z.number().int().min(1).max(100).default(1),
  maxGuests: z.number().int().min(1).max(1000).default(20),
  /** Minimum adults per booking when children are booked. */
  adultWithChild: z.boolean().default(true),
  checkinMinutes: z.number().int().min(0).max(240).default(30),
  waitlist: z.boolean().default(false),
  instant: z.boolean().default(true),
  /** Free reschedules allowed per booking. */
  freeChanges: z.number().int().min(0).max(10).default(1),
  deposit: z.number().min(0).max(100).default(0),
  /** What guests pay at booking. */
  payment: z.enum(['full', 'deposit', 'later']).default('full'),
  /** Hold seats while a guest checks out. */
  hold: z.boolean().default(true),
  /** Cancel automatically when too few guests book. */
  minRun: z.object({ on: z.boolean().default(false), guests: z.number().int().min(1).max(1000).default(4), hours: z.number().int().min(1).max(168).default(24) }).prefault({}),
  weatherGuarantee: z.boolean().default(true),
  minAge: z.number().int().min(0).max(99).default(0),
  /** Children under 13: must come with an adult, or can't book. */
  children: z.enum(['adult', 'none']).default('adult')
});
export const ResaleSettings = z.object({
  /** Offer this tour to resellers in the Makana network. */
  offered: z.boolean().default(false),
  commission: z.number().min(0).max(80).default(15),
  /** Supplier, for tours you resell. */
  supplier: text(120).default(''),
  supplierRef: text(40).default(''),
  /** Commission you earn on tours you resell. */
  earn: z.number().min(0).max(80).default(0),
  approval: z.enum(['auto', 'manual']).default('manual'),
  /** Minimum advertised price for resellers. */
  pricing: z.enum(['retail', 'below10', 'reseller']).default('retail'),
  /** Partner ids not allowed to sell this tour. */
  blocked: z.array(z.string()).default([]),
  /** Seats per departure a reseller can sell, by partner id. */
  allotments: z.record(z.string(), z.number().int().min(0).max(10000)).default({}),
  /** Tours you resell: keep the supplier's photos and description in sync. */
  useSupplierContent: z.boolean().default(true),
  pos: z.boolean().default(true)
});

/* ---------- account catalog extras ---------- */

export const Addon = z.object({
  id: z.string(),
  name: text(120).min(1),
  desc: text(400).default(''),
  price: cents,
  per: z.enum(['guest', 'booking', 'item']).default('booking'),
  max: z.number().int().min(1).max(1000).nullable().default(null),
  stock: z.number().int().min(0).max(100000).nullable().default(null),
  image: z.string().max(2000).default(''),
  /** Sold on websites, point of sale, resellers. */
  channels: z.object({ web: z.boolean().default(true), pos: z.boolean().default(true), resale: z.boolean().default(false) }).default({ web: true, pos: true, resale: false }),
  question: text(200).default(''),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Addon = z.infer<typeof Addon>;

export const CustomField = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'Use lowercase letters, numbers and underscores'),
  label: text(80).min(1),
  type: z.enum(['text', 'number', 'select', 'yesno']).default('text'),
  options: z.array(text(80)).max(40).default([]),
  /** Show on websites (themes can read it as tour.metafields.custom.key). */
  show: z.boolean().default(true)
});
export type CustomField = z.infer<typeof CustomField>;

export const SessionOverride = z.object({
  id: z.string(),
  tourId: z.string(),
  date: dayKey,
  time: hhmm,
  closed: z.boolean().default(false),
  extra: z.boolean().default(false),
  cap: z.number().int().min(0).max(10000).nullable().default(null),
  guide: text(120).default(''),
  note: text(400).default(''),
  /** Ticket prices for this session only, by ticket id. */
  prices: z.record(z.string(), cents).optional(),
  /** Channels this session sells on. */
  channels: z.object({ web: z.boolean(), pos: z.boolean(), resale: z.boolean() }).optional(),
  updatedAt: isoDate,
  updatedBy: z.string().default('')
});
export type SessionOverride = z.infer<typeof SessionOverride>;

/* ---------- customers, orders, bookings ---------- */

export const Customer = z.object({
  id: z.string(),
  name: text(120).min(1),
  email: z.string().email().or(z.literal('')).default(''),
  phone: text(40).default(''),
  tags: z.array(text(40)).max(30).default([]),
  /** Where they first came from, e.g. "kaioceanhawaii.com" or "Phone (POS)". */
  source: text(120).default(''),
  marketing: z.boolean().default(false),
  note: text(4000).default(''),
  orders: z.number().int().default(0),
  ltv: z.number().int().default(0),
  /** When they last placed an order (ISO time, the newest order's createdAt); '' if never. Not the tour date. */
  lastBooking: z.string().default(''),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Customer = z.infer<typeof Customer>;

export const Money = z.object({ name: z.string(), amount: z.number().int() });
export const OrderLine = z.object({
  booking: z.string(),
  tourId: z.string(),
  tourName: z.string(),
  date: dayKey,
  time: hhmm,
  tickets: z.array(z.object({ id: z.string(), name: z.string(), price: z.number().int(), qty: z.number().int() })),
  addons: z.array(z.object({ id: z.string(), name: z.string(), price: z.number().int(), qty: z.number().int() })).default([]),
  fees: z.array(Money).default([]),
  rules: z.array(Money).default([]),
  guests: z.number().int(),
  seats: z.number().int(),
  sub: z.number().int(),
  add: z.number().int(),
  fee: z.number().int(),
  adjust: z.number().int().default(0),
  total: z.number().int(),
  /** The line's tax rate when it differs from the order's (a tour with its own rate). */
  taxRate: z.number().optional()
});
export type OrderLine = z.infer<typeof OrderLine>;

export const TimelineEntry = z.object({ ic: z.string(), text: z.string(), at: isoDate, by: z.string().default('') });
export type TimelineEntry = z.infer<typeof TimelineEntry>;

export const Order = z.object({
  id: z.string(),
  number: z.number().int(),
  customerId: z.string(),
  customer: z.object({ name: z.string(), email: z.string(), phone: z.string() }),
  channel: z.enum(['website', 'phone', 'reseller', 'embed']),
  siteId: z.string().default(''),
  siteDomain: z.string().default(''),
  rep: z.string().default(''),
  partnerId: z.string().default(''),
  partner: z.string().default(''),
  landing: z.string().default(''),
  utm: z.string().default(''),
  device: z.string().default(''),
  status: z.enum(['paid', 'awaiting', 'deposit', 'refunded', 'partial', 'cancelled']),
  method: z.string().default(''),
  lines: z.array(OrderLine),
  totals: z.object({ sub: z.number().int(), add: z.number().int(), fees: z.number().int(), adjust: z.number().int(), discount: z.number().int(), tax: z.number().int(), total: z.number().int(), guests: z.number().int() }),
  taxRate: z.number(),
  /** The tax rates behind taxRate when the order was placed, by name ("Hawaii GET", 0.04712), for the tax line. */
  taxes: z.array(z.object({ name: z.string(), rate: z.number() })).default([]),
  paid: z.number().int().default(0),
  refunded: z.number().int().default(0),
  depositPct: z.number().default(0),
  /** The promo code used, if any. */
  promo: z.string().default(''),
  /** Each discount on the order (promo code, automatic discounts); they add up to totals.discount. */
  discounts: z.array(z.object({ kind: z.enum(['promo', 'auto']), id: z.string(), name: z.string(), code: z.string().default(''), amount: z.number().int() })).default([]),
  /** Gift cards redeemed as payment (included in paid), and how much of each went back to the card in refunds. */
  giftcards: z.array(z.object({ id: z.string(), code: z.string(), amount: z.number().int(), returned: z.number().int().default(0) })).default([]),
  /** Payment link and the seat hold that goes with it. */
  payLink: z
    .object({ token: z.string(), url: z.string(), sentAt: isoDate, holdUntil: isoDate, expiresAt: isoDate, openedAt: isoDate.optional(), device: z.string().optional(), expiredNoticeAt: isoDate.optional() })
    .nullable()
    .default(null),
  approval: z.object({ ask: z.string(), reason: z.string(), status: z.enum(['waiting', 'approved', 'declined']) }).nullable().default(null),
  paymentId: z.string().default(''),
  /**
   * Card payments through Stripe, oldest first. `destination`: a charge paid to the business's connected account less
   * Makana's fee. `split` (resale): the charge stays on Makana's account and transfers pay the supplier their net and
   * the seller the rest, less the fee. A transfer with no id hasn't gone through yet; the job runner retries it.
   */
  charges: z
    .array(
      z.object({
        id: z.string(),
        charge: z.string().default(''),
        kind: z.enum(['destination', 'split']),
        amount: z.number().int(),
        fee: z.number().int().default(0),
        refunded: z.number().int().default(0),
        /** The connected account paid (destination charges). */
        account: z.string().default(''),
        transfers: z
          .array(z.object({ id: z.string().default(''), to: z.string(), name: z.string(), role: z.enum(['supplier', 'seller']), amount: z.number().int(), reversed: z.number().int().default(0), error: z.string().default('') }))
          .default([]),
        disputed: z.boolean().default(false),
        at: isoDate
      })
    )
    .default([]),
  commission: z.number().int().default(0),
  tags: z.array(text(40)).max(30).default([]),
  notes: z.array(z.object({ by: z.string(), text: z.string(), at: isoDate })).default([]),
  timeline: z.array(TimelineEntry).default([]),
  reason: z.string().default(''),
  archived: z.boolean().default(false),
  createdBy: z.string().default(''),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Order = z.infer<typeof Order>;

export const Guest = z.object({
  name: text(120).default(''),
  type: text(80).default('Adult'),
  waiver: z.boolean().default(false),
  checkedIn: z.boolean().default(false),
  answers: z.record(z.string(), z.string().max(2000)).default({})
});
export type Guest = z.infer<typeof Guest>;

export const Booking = z.object({
  id: z.string(),
  orderId: z.string(),
  customerId: z.string(),
  name: z.string(),
  phone: z.string().default(''),
  email: z.string().default(''),
  tourId: z.string(),
  tourName: z.string(),
  date: dayKey,
  time: hhmm,
  session: z.string(),
  party: z.number().int(),
  seats: z.number().int(),
  tickets: z.array(z.object({ id: z.string(), name: z.string(), price: z.number().int(), qty: z.number().int() })),
  addons: z.array(z.object({ id: z.string(), name: z.string(), price: z.number().int(), qty: z.number().int() })).default([]),
  channel: z.enum(['website', 'phone', 'reseller', 'embed']),
  siteId: z.string().default(''),
  siteDomain: z.string().default(''),
  rep: z.string().default(''),
  partner: z.string().default(''),
  /** confirmed, checked-in, cancelled or pending (awaiting payment). Past ones read as completed / no-show. */
  status: z.enum(['confirmed', 'checked-in', 'cancelled', 'pending']),
  holdUntil: isoDate.nullable().default(null),
  checkedIn: z.boolean().default(false),
  checkedInAt: isoDate.nullable().default(null),
  guests: z.array(Guest).default([]),
  answers: z.record(z.string(), z.string().max(2000)).default({}),
  pickup: z.string().default(''),
  /** What the guest wrote at checkout. */
  guestNote: z.string().default(''),
  /** Internal note, shows on the manifest. */
  note: z.string().default(''),
  changes: z.number().int().default(0),
  /** Scheduled messages already sent for this booking: '24h', '2h', 'thanks'. */
  sent: z.array(z.string()).optional(),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Booking = z.infer<typeof Booking>;

/* ---------- promotions ---------- */

export const Promo = z.object({
  id: z.string(),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, 'Use 3–30 letters, numbers, - or _'),
  kind: z.enum(['pct', 'order', 'guest']).default('pct'),
  value: z.number().min(0).max(1_000_000),
  limit: z.number().int().min(1).nullable().default(null),
  perCustomer: z.number().int().min(1).nullable().default(null),
  uses: z.number().int().default(0),
  from: z.union([dayKey, z.literal('')]).default(''),
  to: z.union([dayKey, z.literal('')]).default(''),
  applies: z.enum(['all', 'own', 'tours']).default('all'),
  tourIds: z.array(z.string()).default([]),
  minSpend: cents.default(0),
  channels: z.object({ web: z.boolean().default(true), pos: z.boolean().default(true) }).default({ web: true, pos: true }),
  note: text(200).default(''),
  paused: z.boolean().default(false),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Promo = z.infer<typeof Promo>;

export const AutoDiscount = z.object({
  id: z.string(),
  name: text(120).min(1),
  kind: z.enum(['pct', 'amount']).default('pct'),
  value: z.number().min(0).max(1_000_000),
  cond: z.enum(['lead', 'group', 'fill', 'multi', 'dow', 'first']),
  n: z.number().int().min(0).max(1000).default(0),
  applies: z.enum(['all', 'own', 'tours']).default('all'),
  tourIds: z.array(z.string()).default([]),
  combine: z.boolean().default(false),
  on: z.boolean().default(true),
  used: z.number().int().default(0),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type AutoDiscount = z.infer<typeof AutoDiscount>;

export const GiftCard = z.object({
  id: z.string(),
  code: z.string(),
  balance: z.number().int(),
  original: z.number().int(),
  buyer: text(120).default(''),
  recipient: text(120).default(''),
  email: z.string().default(''),
  message: text(1000).default(''),
  expiresAt: z.union([dayKey, z.literal('')]).default(''),
  disabled: z.boolean().default(false),
  history: z.array(z.object({ text: z.string(), amount: z.number().int(), at: isoDate })).default([]),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type GiftCard = z.infer<typeof GiftCard>;

/* ---------- partners ---------- */

export const Partner = z.object({
  id: z.string(),
  kind: z.enum(['supplier', 'reseller']),
  name: text(120).min(1),
  /** Supplier island, or reseller type (activity desk, hotel, online agency). */
  detail: text(120).default(''),
  contact: text(120).default(''),
  email: z.string().default(''),
  commission: z.number().min(0).max(80).default(15),
  terms: text(60).default('Monthly'),
  status: z.enum(['active', 'pending', 'requested', 'paused']).default('active'),
  /** Tours shared with this reseller, or tours this supplier offers. */
  tours: z.number().int().default(0),
  /**
   * The partner's own Makana account, when they're on Makana. A supplier with one is paid its net through Stripe
   * when a guest pays for a resold tour. Set by Makana (the network directory), never by the account itself.
   */
  accountId: z.string().default(''),
  tourIds: z.array(z.string()).default([]),
  selling: z.number().int().default(0),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Partner = z.infer<typeof Partner>;

/* ---------- notifications, messages, email templates ---------- */

export const Notification = z.object({
  id: z.string(),
  ic: z.string(),
  tone: z.enum(['ok', 'warn', 'info', 'danger', 'mute']).default('info'),
  kind: z.enum(['Bookings', 'Payments', 'Websites', 'System']),
  title: z.string(),
  body: z.string().default(''),
  href: z.string().default(''),
  readBy: z.array(z.string()).default([]),
  /** Alert events this belongs to; teammates can hide them from their dashboard in Notification rules. */
  events: z.array(z.string()).default([]),
  at: isoDate
});
export type Notification = z.infer<typeof Notification>;

export const EmailTemplate = z.object({
  id: z.string(),
  name: text(120).min(1),
  when: text(160).default(''),
  channel: z.enum(['email', 'sms', 'both']).default('email'),
  subject: text(300).default(''),
  body: text(20000).default(''),
  sms: text(640).default(''),
  on: z.boolean().default(true),
  system: z.boolean().default(false),
  updatedAt: isoDate
});
export type EmailTemplate = z.infer<typeof EmailTemplate>;

export const Message = z.object({
  id: z.string(),
  to: z.array(z.object({ name: z.string(), email: z.string().default(''), phone: z.string().default('') })),
  channel: z.enum(['sms', 'email', 'both']),
  subject: z.string().default(''),
  body: z.string(),
  status: z.enum(['sent', 'queued', 'failed']).default('sent'),
  by: z.string(),
  at: isoDate
});
export type Message = z.infer<typeof Message>;

/* ---------- account settings ---------- */

export const TaxRate = z.object({
  id: z.string().min(1).max(40),
  name: text(80).min(1),
  desc: text(160).default(''),
  rate: z.number().min(0).max(0.3),
  applies: text(120).default('Everything'),
  /** Empty: every tour without a rate of its own. Otherwise only these tours, in place of the general rates. */
  tourIds: z.array(z.string().max(80)).max(200).default([]),
  on: z.boolean().default(true)
});
export type TaxRate = z.infer<typeof TaxRate>;
export const AccountFee = z.object({
  id: z.string().min(1).max(40),
  name: text(80).min(1),
  desc: text(160).default(''),
  /** Cents per guest or per order, or a percent of tickets. */
  amount: z.number().min(0).max(1_000_000),
  per: z.enum(['guest', 'order', 'pct']).default('guest'),
  taxable: z.boolean().default(true),
  refundable: z.boolean().default(true),
  on: z.boolean().default(true),
  /** Every tour, or only the listed ones. */
  scope: z.enum(['all', 'tours']).default('all'),
  tourIds: z.array(z.string()).default([])
});
export type AccountFee = z.infer<typeof AccountFee>;
export const CancelPolicy = z.object({
  id: z.string().min(1).max(40),
  name: text(80).min(1),
  tiers: z.array(z.object({ hours: z.number().int().min(0).max(24 * 60), pct: z.number().min(0).max(100) })).min(1).max(8),
  weatherFull: z.boolean().default(true),
  refundFees: z.boolean().default(true),
  creditOption: z.boolean().default(false),
  /** Guests see this wording. */
  summary: text(600).default('')
});
export type CancelPolicy = z.infer<typeof CancelPolicy>;
export const Waiver = z.object({
  id: z.string().min(1).max(40),
  name: text(120).min(1),
  version: z.number().int().min(1).default(1),
  html: text(40000).default(''),
  fields: z.object({ dob: z.boolean().default(true), emergency: z.boolean().default(true), medical: z.boolean().default(false), photo: z.boolean().default(true), initials: z.boolean().default(false), id: z.boolean().default(false) }).prefault({}),
  scope: z.enum(['all', 'tours']).default('all'),
  tourIds: z.array(z.string()).default([]),
  signed: z.number().int().default(0)
});
export type Waiver = z.infer<typeof Waiver>;
const Wording = z.object({ title: text(120).default(''), html: text(20000).default('') });
export const AlertPrefs = z.object({
  /** event -> [dashboard, email, text, slack] */
  events: z.record(z.string(), z.tuple([z.boolean(), z.boolean(), z.boolean(), z.boolean()])).default({}),
  daily: z.boolean().default(true),
  quietFrom: z.string().default('21:00'),
  quietTo: z.string().default('05:00')
});
export type AlertPrefs = z.infer<typeof AlertPrefs>;

/**
 * A website, other than the account's own Makana sites, where the booking components may run (#19; Websites → a site
 * → Embeds → Allowed sites). Subdomains are included. Orders placed there are credited to `partnerId` (a reseller
 * partner, with its commission) when one is set. Domains are cleaned by `embedDomain` in util.ts.
 */
export const AllowedSite = z.object({
  domain: z.string().min(1).max(253),
  partnerId: z.string().max(40).default(''),
  addedAt: z.string().default(''),
  addedBy: text(120).default('')
});
export type AllowedSite = z.infer<typeof AllowedSite>;

export const AccountSettings = z.object({
  legalName: text(160).default(''),
  supportEmail: z.string().max(200).default(''),
  address: text(300).default(''),
  logo: z.string().max(2000).default(''),
  brandColor: z.string().max(20).default('#0f3b4c'),
  dateFormat: z.enum(['mdy', 'dmy', 'iso']).default('mdy'),
  languages: z.array(z.string().max(10)).default(['en']),
  orderPrefix: text(10).default('#'),
  orderSuffix: text(10).default(''),
  taxes: z
    .object({
      rates: z.array(TaxRate).max(20).default([]),
      separateLine: z.boolean().default(true),
      inclusive: z.boolean().default(false),
      stripeTax: z.boolean().default(false),
      license: text(60).default(''),
      ein: text(40).default('')
    })
    .prefault({}),
  fees: z.array(AccountFee).max(30).default([]),
  policies: z
    .object({
      cancel: z.array(CancelPolicy).max(20).default([{ id: 'standard', name: 'Standard', tiers: [{ hours: 24, pct: 100 }, { hours: 12, pct: 50 }, { hours: 0, pct: 0 }], weatherFull: true, refundFees: true, creditOption: false, summary: '' }]),
      defaultCancel: z.string().default('standard'),
      disclaimer: Wording.prefault({ title: 'Disclaimer' }),
      cancelText: Wording.prefault({ title: 'Cancellation policy' }),
      privacy: Wording.prefault({ title: 'Privacy policy' }),
      waivers: z.array(Waiver).max(20).default([]),
      changeFee: cents.default(0),
      checkout: z.object({ mobile: z.boolean().default(true), marketing: z.boolean().default(true), guestNames: z.boolean().default(true) }).prefault({})
    })
    .prefault({}),
  checkout: z
    .object({
      holdMinutes: z.number().int().min(5).max(120).default(15),
      linkHours: z.number().int().min(1).max(168).default(24),
      payLater: z.boolean().default(true)
    })
    .prefault({}),
  payments: z
    .object({
      status: z.enum(['not-connected', 'pending', 'enabled', 'restricted']).default('not-connected'),
      accountId: z.string().default(''),
      connectedAt: z.string().default(''),
      /** What Stripe still needs (its requirement keys), and why something is paused. From Stripe, never the dashboard. */
      due: z.array(z.string()).default([]),
      disabledReason: z.string().default(''),
      payoutSchedule: z.enum(['daily', 'weekly', 'monthly']).default('daily'),
      bankLast4: z.string().default(''),
      methods: z.object({ card: z.boolean().default(true), wallets: z.boolean().default(true), link: z.boolean().default(true), installments: z.boolean().default(false), giftcards: z.boolean().default(true) }).prefault({})
    })
    .prefault({}),
  email: z.object({ fromName: text(80).default(''), replyTo: z.string().max(200).default('') }).prefault({}),
  giftcards: z
    .object({ on: z.boolean().default(true), amounts: z.array(cents).default([5000, 10000, 15000, 25000]), custom: z.boolean().default(true), min: cents.default(2500), years: z.number().int().min(1).max(10).default(5), design: z.string().default('sunset'), note: text(300).default('') })
    .prefault({}),
  slack: z.object({ channel: z.string().default('') }).prefault({}),
  /** Where the booking components may run besides the account's own Makana sites (#19). Empty: only on those. */
  embeds: z.object({ allowed: z.array(AllowedSite).max(100).default([]) }).prefault({}),
  setupDismissed: z.boolean().default(false),
  closeRequestedAt: z.string().default('')
});
export type AccountSettings = z.infer<typeof AccountSettings>;

/** The tax rate on an order: every rate that's on, added together. */
/** The tax rate charged on a tour: rates that name the tour replace the general ones. With no tour, the general rate. */
export function taxRateOf(s: Pick<AccountSettings, 'taxes'>, tourId?: string) {
  const on = s.taxes.rates.filter((r) => r.on);
  const own = tourId ? on.filter((r) => r.tourIds?.includes(tourId)) : [];
  return (own.length ? own : on.filter((r) => !r.tourIds?.length)).reduce((n, r) => n + r.rate, 0);
}
/** The rates that are on for a tour, for showing at checkout. */
export function taxRatesFor(s: Pick<AccountSettings, 'taxes'>, tourId?: string) {
  const on = s.taxes.rates.filter((r) => r.on);
  const own = tourId ? on.filter((r) => r.tourIds?.includes(tourId)) : [];
  return own.length ? own : on.filter((r) => !r.tourIds?.length);
}
/** The fees a tour charges, from the account's fee list. */
export function feesFor(s: Pick<AccountSettings, 'fees'>, tourId: string) {
  return s.fees.filter((f) => f.on && f.per !== 'pct' && (f.scope === 'all' || f.tourIds.includes(tourId))).map((f) => ({ id: f.id, name: f.name, amount: Math.round(f.amount), per: f.per === 'order' ? ('booking' as const) : ('guest' as const) }));
}

export const ApiKey = z.object({ id: z.string(), name: text(80).min(1), prefix: z.string(), hash: z.string(), scope: z.enum(['read', 'write']).default('read'), lastUsedAt: isoDate.nullable().default(null), createdBy: z.string(), createdAt: isoDate });
export type ApiKey = z.infer<typeof ApiKey>;
export const Webhook = z.object({
  id: z.string(),
  url: z.string().url().refine((u) => u.startsWith('https://'), 'Webhook URLs must use https'),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
  secret: z.string(),
  on: z.boolean().default(true),
  lastStatus: z.number().int().nullable().default(null),
  lastAt: isoDate.nullable().default(null),
  /** Day -> [sends that succeeded, sends], for the last two weeks. */
  stats: z.record(z.string(), z.tuple([z.number().int(), z.number().int()])).default({}),
  createdAt: isoDate
});
export type Webhook = z.infer<typeof Webhook>;

export const AuditEntry = z.object({ id: z.string(), who: z.string(), uid: z.string().default(''), what: z.string(), ip: z.string().default(''), at: isoDate });
export type AuditEntry = z.infer<typeof AuditEntry>;

/* ---------- Makana HQ ---------- */

export const AccessRequest = z.object({
  id: z.string(),
  business: text(160).min(1),
  name: text(120).min(1),
  email: z.string().email(),
  phone: text(40).default(''),
  type: z.enum(['operator', 'reseller', 'both']).default('operator'),
  location: text(120).default(''),
  website: text(200).default(''),
  volume: text(80).default(''),
  current: text(120).default(''),
  sells: text(300).default(''),
  status: z.enum(['new', 'review', 'info', 'approved', 'declined']).default('new'),
  checks: z.object({ website: z.boolean(), email: z.boolean(), phone: z.boolean(), business: z.boolean() }).default({ website: false, email: false, phone: false, business: false }),
  note: text(2000).default(''),
  accountId: z.string().default(''),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type AccessRequest = z.infer<typeof AccessRequest>;

/**
 * A support ticket (`hqTickets/S-<n>`), opened by a business through Help & support or by Makana staff in HQ.
 * Numbers come from `hqCounters/tickets` (`createTicket` in services/api/src/support.ts).
 */
export const SupportTicket = z.object({
  id: z.string(),
  number: z.number().int(),
  subject: text(200).min(1),
  accountId: z.string().default(''),
  accountName: z.string().default(''),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  status: z.enum(['open', 'waiting', 'solved']).default('open'),
  /** A staff member's name, or '' for unassigned. */
  assignee: z.string().default(''),
  /** Where staff replies are emailed: whoever opened it from the dashboard, else the account owner. */
  email: z.string().default(''),
  /** `staff` marks Makana's messages; `internal` ones (typed with /note) are never shown or sent to the business. */
  messages: z.array(z.object({ by: z.string(), text: z.string(), at: isoDate, internal: z.boolean().default(false), staff: z.boolean().default(false) })).default([]),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type SupportTicket = z.infer<typeof SupportTicket>;

/**
 * A staff member viewing an account they're not on (`hqSupportSessions/{uid}`, one per staff member). Started from
 * HQ or by opening the account, kept alive by their requests to it, ended by Exit or after 30 idle minutes.
 */
export const SupportSession = z.object({
  uid: z.string(),
  who: z.string(),
  accountId: z.string(),
  accountName: z.string(),
  startedAt: isoDate,
  lastSeenAt: isoDate
});
export type SupportSession = z.infer<typeof SupportSession>;

export const Plan = z.object({
  id: z.string(),
  name: text(60).min(1),
  monthly: cents,
  /** Booking fee as a percent of each order. */
  feePct: z.number().min(0).max(20),
  feeFixed: cents.default(0),
  sites: z.number().int().min(0).max(1000),
  seats: z.number().int().min(0).max(1000),
  features: z.array(text(120)).default([]),
  accounts: z.number().int().default(0)
});
export type Plan = z.infer<typeof Plan>;

/**
 * A business's subscription to its Makana plan, as Makana keeps it (`accounts/{a}/config/billing`). Stripe Billing
 * runs the subscription on Makana's platform account; this copy is written from Stripe's answers and events.
 */
export const PlanBilling = z.object({
  customer: z.string().default(''),
  subscription: z.string().default(''),
  /** Stripe's subscription status; `none` until one is started. */
  status: z.enum(['none', 'trialing', 'active', 'past_due', 'unpaid', 'paused', 'canceled', 'incomplete', 'incomplete_expired']).default('none'),
  /** cents a month the subscription's price charges, before any coupon */
  amount: cents.default(0),
  trialEnd: z.string().nullable().default(null),
  periodStart: z.string().nullable().default(null),
  periodEnd: z.string().nullable().default(null),
  /** The free trial was used, so a new subscription is charged from the start. */
  trialUsed: z.boolean().default(false),
  card: z.object({ brand: z.string(), last4: z.string(), expMonth: z.number(), expYear: z.number() }).nullable().default(null),
  /** A downgrade that starts when the paid month ends. The plan's limits and fee change then. */
  pending: z.object({ plan: z.string(), at: isoDate, /** the price before, to undo it */ from: z.string().default('') }).nullable().default(null),
  /**
   * A staff coupon. `waits`: the subscription is in its trial and the coupon goes on 3 days before the first paid
   * invoice (Stripe counts its months from then). `until` is when it stops taking money off; null is forever.
   */
  coupon: z.object({ id: z.string(), name: z.string(), percentOff: z.number(), months: z.number().default(0), waits: z.boolean().default(false), until: z.string().nullable().default(null) }).nullable().default(null),
  /** When payments started failing; cleared once an invoice is paid. */
  failingSince: z.string().nullable().default(null),
  /** The newest subscription event applied (unix seconds), so an older one delivered late is ignored. */
  eventAt: z.number().default(0),
  updatedAt: isoDate.default('')
});
export type PlanBilling = z.infer<typeof PlanBilling>;

/** A coupon Makana staff can put on a subscription (`hqCoupons/{id}`); the id is also Stripe's coupon id. */
export const PlanCoupon = z.object({
  id: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,40}$/, 'Use 2 to 40 letters, numbers, dashes or underscores'),
  name: text(80).min(1),
  percentOff: z.number().min(1).max(100),
  /** How many monthly invoices it takes money off; 0 is forever. */
  months: z.number().int().min(0).max(36),
  active: z.boolean().default(true),
  createdAt: isoDate.default('')
});
export type PlanCoupon = z.infer<typeof PlanCoupon>;
