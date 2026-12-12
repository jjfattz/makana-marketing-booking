/**
 * Pure booking logic shared by the API and the dashboard: dates in the account's time zone,
 * which sessions run on a day, ticket pricing, taxes and the refund policy.
 * No imports, so the dashboard can bundle it cheaply (import from "@makana/core/calc").
 * Money is always in cents.
 */

/* ---------- dates ---------- */

/** "2026-12-10" style day keys are calendar dates in the account's time zone. */
export type DayKey = string;

const pad = (n: number) => String(n).padStart(2, '0');
export const keyOf = (y: number, m: number, d: number): DayKey => `${y}-${pad(m)}-${pad(d)}`;
export function parseKey(k: DayKey): [number, number, number] {
  const [y, m, d] = k.split('-').map(Number);
  return [y, m, d];
}
export function addDays(k: DayKey, n: number): DayKey {
  const [y, m, d] = parseKey(k);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
/** 0 = Sunday */
export function dowOf(k: DayKey): number {
  const [y, m, d] = parseKey(k);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
export function daysBetween(a: DayKey, b: DayKey): number {
  const [y1, m1, d1] = parseKey(a);
  const [y2, m2, d2] = parseKey(b);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5);
}

const formats = new Map<string, Intl.DateTimeFormat>();
function parts(ms: number, tz: string) {
  let f = formats.get(tz);
  if (!f) formats.set(tz, (f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })));
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}
/** The calendar day it is now (or at ms) in a time zone. */
export function dayIn(tz: string, ms = Date.now()): DayKey {
  const p = parts(ms, tz);
  return keyOf(p.year, p.month, p.day);
}
/**
 * The tax line's label on an order, a receipt or a quote: the rates by name, "Hawaii GET 4.712%", or "A 4% + B 0.5%".
 * Just "Tax" when lines are taxed at different rates (each tour its own), and "Tax 4.712%" for orders placed before
 * orders kept their rates' names (#23).
 */
export function taxLabel(o: { taxRate: number; taxes?: { name: string; rate: number }[]; lines?: { taxRate?: number }[] }): string {
  const pct = (r: number) => `${+(r * 100).toFixed(3)}%`;
  if (o.lines?.some((l) => l.taxRate !== undefined)) return 'Tax';
  return o.taxes?.length ? o.taxes.map((x) => `${x.name} ${pct(x.rate)}`).join(' + ') : `Tax ${pct(o.taxRate)}`;
}

/**
 * How long ago a time was, in the dashboard's words: "just now", "4 min ago", "4 hr ago", "3 d ago".
 * The one relative-time helper for the API and the dashboard (the dashboard's `rel` in kit.tsx is this), so the
 * same moment never reads "251 min ago" in one place and "4 hr ago" in another (#23).
 */
export function timeAgo(when: string | number | null | undefined, now = Date.now()): string {
  if (when == null || when === '') return '';
  const mins = (now - (typeof when === 'number' ? when : Date.parse(when))) / 6e4;
  return mins < 1 ? 'just now' : mins < 60 ? `${Math.round(mins)} min ago` : mins < 1440 ? `${Math.round(mins / 60)} hr ago` : `${Math.round(mins / 1440)} d ago`;
}

/** The calendar day an ISO timestamp falls on in a time zone. Cached: reports call this for every order. */
const dayCache = new Map<string, DayKey>();
export function dayOfIso(iso: string, tz: string): DayKey {
  const k = `${tz}|${iso}`;
  let d = dayCache.get(k);
  if (d === undefined) {
    if (dayCache.size > 200_000) dayCache.clear();
    // A bare day key (older customers stored their last booking as one) is already a day.
    dayCache.set(k, (d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : dayIn(tz, Date.parse(iso))));
  }
  return d;
}
/** Minutes past midnight now (or at ms) in a time zone. */
export function minutesIn(tz: string, ms = Date.now()): number {
  const p = parts(ms, tz);
  return p.hour * 60 + p.minute;
}
/** The instant a local date and time happen in a time zone. */
export function instant(k: DayKey, hhmm: string, tz: string): number {
  const [y, m, d] = parseKey(k);
  const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const p = parts(guess, tz);
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - guess;
  const first = guess - offset;
  // Recheck once for days when the offset changes.
  const p2 = parts(first, tz);
  const offset2 = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour, p2.minute) - first;
  return guess - offset2;
}
export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
export const fromMinutes = (n: number) => `${pad(Math.floor(((n % 1440) + 1440) % 1440 / 60))}:${pad(((n % 60) + 60) % 60)}`;

/* ---------- formatting (used by the dashboard and emails) ---------- */

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DOWS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DOWS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** "Dec 10" */
export const fmtDate = (k: DayKey) => {
  const [, m, d] = parseKey(k);
  return `${MONTHS[m - 1]} ${d}`;
};
/** "Thu, Dec 10" */
export const fmtDay = (k: DayKey) => `${DOWS[dowOf(k)]}, ${fmtDate(k)}`;
/** "Thursday, December 10" (with the year if asked) */
export const fmtLong = (k: DayKey, year = false) => {
  const [y, m, d] = parseKey(k);
  return `${DOWS_LONG[dowOf(k)]}, ${MONTHS_LONG[m - 1]} ${d}${year ? `, ${y}` : ''}`;
};
export const time12 = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};
/** $1,234 or $1,234.56 with cents. */
export const money = (cents: number, withCents = false) => {
  const n = Math.abs(cents) / 100;
  const s = n.toLocaleString('en-US', { minimumFractionDigits: withCents ? 2 : 0, maximumFractionDigits: withCents ? 2 : 0 });
  return `${cents < 0 ? '−' : ''}$${s}`;
};
/** Shows cents only when there are some. */
export const price = (cents: number) => money(cents, cents % 100 !== 0);

/* ---------- tours, sessions and capacity ---------- */

export interface TicketLike {
  id: string;
  name: string;
  desc?: string;
  price: number;
  on: boolean;
  /** Takes a seat. Infants on a lap don't. */
  seat?: boolean;
  idCheck?: boolean;
}
export interface ScheduleLike {
  id: string;
  name: string;
  from: DayKey;
  /** Empty means no end date. */
  to: DayKey | '';
  dows: number[];
  times: string[];
  cap: number;
  resource?: string;
  guide?: string;
}
export interface ClosureLike {
  name: string;
  /** "2026-12-25" for one day, or "12-25" for every year. */
  date: string;
  /** Last day of a range, same format. */
  to?: string;
}
export interface RuleLike {
  id: string;
  name: string;
  on: boolean;
  kind: 'dates' | 'lead' | 'group' | 'fill' | 'dow';
  /** Percent change, e.g. -10 or 15. */
  pct: number;
  from?: string;
  to?: string;
  n?: number;
  dows?: number[];
}
export interface FeeLike {
  id: string;
  name: string;
  amount: number;
  per: 'guest' | 'booking';
}
export interface AddonLike {
  id: string;
  name: string;
  price: number;
  per: 'guest' | 'booking' | 'item';
  max?: number | null;
}
export interface TourLike {
  id: string;
  name: string;
  status: string;
  source: 'own' | 'resale';
  priceUnit: 'person' | 'group';
  priceFrom: number;
  groupSize?: number;
  /** Private tours: most guests per booking, and the price of each guest over groupSize. */
  groupMax?: number;
  extraGuest?: number;
  tickets: TicketLike[];
  /** Resolved from the account's fee list. */
  fees?: FeeLike[];
  schedules: ScheduleLike[];
  closures: ClosureLike[];
  rules: RuleLike[];
  resource?: string;
}
export interface OverrideLike {
  tourId: string;
  date: DayKey;
  time: string;
  closed?: boolean;
  /** An extra session that isn't on any schedule. */
  extra?: boolean;
  cap?: number | null;
  guide?: string;
  note?: string;
  prices?: Record<string, number>;
}
export const sessionKey = (tourId: string, date: DayKey, time: string) => `${tourId}~${date}~${time}`;

export function closedOn(tour: Pick<TourLike, 'closures'>, date: DayKey) {
  const md = date.slice(5);
  return tour.closures.find((c) => {
    if (!c.to || c.to === c.date) return c.date === date || (c.date.length === 5 && md === c.date);
    if (c.date.length === 5) return c.date <= c.to ? md >= c.date && md <= c.to : md >= c.date || md <= c.to;
    return date >= c.date && date <= c.to;
  });
}
export function scheduleOn(s: ScheduleLike, date: DayKey) {
  return date >= s.from && (!s.to || date <= s.to) && s.dows.includes(dowOf(date));
}
/** The times a tour runs on a day from its schedules, before session overrides. */
export function scheduledTimes(tour: TourLike, date: DayKey): { time: string; cap: number; resource: string; guide: string; schedule: string }[] {
  if (tour.status !== 'active' || closedOn(tour, date)) return [];
  const out = new Map<string, { time: string; cap: number; resource: string; guide: string; schedule: string }>();
  for (const s of tour.schedules) {
    if (!scheduleOn(s, date)) continue;
    for (const t of s.times) if (!out.has(t)) out.set(t, { time: t, cap: s.cap, resource: s.resource || tour.resource || '', guide: s.guide || '', schedule: s.id });
  }
  return [...out.values()].sort((a, b) => a.time.localeCompare(b.time));
}
/** Sessions on a day after overrides: closed ones dropped, extra ones added, capacity changes applied. */
export function sessionsOn(tour: TourLike, date: DayKey, overrides: OverrideLike[]) {
  const mine = overrides.filter((o) => o.tourId === tour.id && o.date === date);
  const list = scheduledTimes(tour, date).map((s) => ({ ...s, extra: false }));
  for (const o of mine) {
    if (o.extra && !list.some((s) => s.time === o.time) && tour.status === 'active') list.push({ time: o.time, cap: o.cap ?? 0, resource: tour.resource || '', guide: o.guide || '', schedule: '', extra: true });
  }
  return list
    .filter((s) => !mine.some((o) => o.time === s.time && o.closed))
    .map((s) => {
      const o = mine.find((x) => x.time === s.time);
      return { ...s, cap: o?.cap ?? s.cap, guide: o?.guide || s.guide, note: o?.note || '', prices: o?.prices };
    })
    .sort((a, b) => a.time.localeCompare(b.time));
}

/* ---------- pricing ---------- */

export interface LineInput {
  tourId: string;
  date: DayKey;
  time: string;
  /** ticket id -> quantity. Group tours use the single "unit" ticket. */
  tickets: Record<string, number>;
  /** add-on id -> quantity (per-guest add-ons can leave it out and get one per seated guest). */
  addons?: Record<string, number>;
}
export interface PricedLine {
  tickets: { id: string; name: string; price: number; qty: number }[];
  addons: { id: string; name: string; price: number; qty: number }[];
  fees: { name: string; amount: number }[];
  rules: { name: string; amount: number }[];
  guests: number;
  seats: number;
  sub: number;
  add: number;
  fee: number;
  adjust: number;
  total: number;
}

export const unitTicket = (tour: Pick<TourLike, 'priceFrom' | 'groupSize'>): TicketLike => ({ id: 'unit', name: `Private boat (${tour.groupSize || 6} guests included)`, price: tour.priceFrom, on: true, seat: true });
export const extraTicket = (tour: Pick<TourLike, 'extraGuest'>): TicketLike => ({ id: 'extra', name: 'Extra guest', price: tour.extraGuest ?? 0, on: true, seat: false });
/** Extra guests a private booking can add on top of the included group. */
export const extraRoom = (tour: Pick<TourLike, 'groupSize' | 'groupMax' | 'extraGuest'>) => (tour.extraGuest ? Math.max(0, (tour.groupMax ?? tour.groupSize ?? 6) - (tour.groupSize || 6)) : 0);
export const ticketsOf = (tour: TourLike) => (tour.priceUnit === 'group' ? [unitTicket(tour), ...(extraRoom(tour) ? [extraTicket(tour)] : [])] : tour.tickets.filter((t) => t.on));

/** Which of a tour's pricing rules apply to a booking. */
export function rulesFor(tour: TourLike, date: DayKey, today: DayKey, seats: number, fill: number | null) {
  return tour.rules.filter((r) => {
    if (!r.on) return false;
    if (r.kind === 'dates') {
      const md = date.slice(5);
      if (!r.from || !r.to) return false;
      if (r.from.length === 5) return r.from <= r.to ? md >= r.from && md <= r.to : md >= r.from || md <= r.to;
      return date >= r.from && date <= r.to;
    }
    if (r.kind === 'lead') return daysBetween(today, date) >= (r.n ?? 30);
    if (r.kind === 'group') return seats >= (r.n ?? 8);
    if (r.kind === 'fill') return fill != null && daysBetween(today, date) <= 1 && fill < (r.n ?? 50) / 100;
    if (r.kind === 'dow') return (r.dows ?? []).includes(dowOf(date));
    return false;
  });
}

export function priceLine(tour: TourLike, line: LineInput, addonLib: AddonLike[], o: { today: DayKey; fill?: number | null; prices?: Record<string, number> }): PricedLine {
  const list = ticketsOf(tour);
  const unit = tour.priceUnit === 'group';
  const tickets = list
    .filter((t) => (line.tickets[t.id] ?? 0) > 0)
    .map((t) => {
      const qty = Math.max(0, Math.floor(line.tickets[t.id]));
      return { id: t.id, name: t.name, price: o.prices?.[t.id] ?? t.price, qty: unit && t.id === 'extra' ? Math.min(qty, extraRoom(tour)) : qty };
    });
  const extras = unit ? (tickets.find((t) => t.id === 'extra')?.qty ?? 0) : 0;
  const guests = unit ? (tour.groupSize || 6) + extras : tickets.reduce((s, t) => s + t.qty, 0);
  const seats = unit ? tickets.filter((t) => t.id === 'unit').reduce((s, t) => s + t.qty, 0) : tickets.reduce((s, t) => s + (list.find((x) => x.id === t.id)?.seat === false ? 0 : t.qty), 0);
  const seated = unit ? guests : seats;
  const sub = tickets.reduce((s, t) => s + t.price * t.qty, 0);
  const addons = Object.entries(line.addons ?? {})
    .map(([id, q]) => {
      const a = addonLib.find((x) => x.id === id);
      if (!a || q <= 0) return null;
      const qty = a.per === 'guest' ? (q === 1 && seated > 1 ? seated : q) : a.per === 'booking' ? Math.min(q, a.max || 1) : Math.min(q, a.max || q);
      return { id, name: a.name, price: a.price, qty };
    })
    .filter((x): x is { id: string; name: string; price: number; qty: number } => !!x);
  const add = addons.reduce((s, a) => s + a.price * a.qty, 0);
  const fees = unit ? [] : (tour.fees ?? []).map((f) => ({ name: f.name, amount: f.per === 'guest' ? f.amount * guests : f.amount })).filter((f) => f.amount > 0);
  const fee = fees.reduce((s, f) => s + f.amount, 0);
  const rules = rulesFor(tour, line.date, o.today, seats, o.fill ?? null).map((r) => ({ name: r.name, amount: Math.round((sub * r.pct) / 100) }));
  const adjust = rules.reduce((s, r) => s + r.amount, 0);
  return { tickets, addons, fees, rules, guests, seats, sub, add, fee, adjust, total: sub + add + fee + adjust };
}

export interface Totals {
  sub: number;
  add: number;
  fees: number;
  adjust: number;
  discount: number;
  tax: number;
  total: number;
  guests: number;
}
/**
 * Order totals. Tax is charged on everything after discounts (Hawaii GET works this way).
 * A line with its own taxRate (a tour with its own rate) is taxed at that rate, with the discount shared across lines.
 */
export function totalsOf(lines: (Pick<PricedLine, 'sub' | 'add' | 'fee' | 'adjust' | 'guests'> & { taxRate?: number })[], taxRate: number, discount = 0): Totals {
  const sub = lines.reduce((s, l) => s + l.sub, 0);
  const add = lines.reduce((s, l) => s + l.add, 0);
  const fees = lines.reduce((s, l) => s + l.fee, 0);
  const adjust = lines.reduce((s, l) => s + l.adjust, 0);
  const base = Math.max(0, sub + add + fees + adjust - discount);
  const rateOf = (l: { taxRate?: number }) => l.taxRate ?? taxRate;
  const gross = base + discount;
  const tax = lines.every((l) => rateOf(l) === rateOf(lines[0] ?? {}))
    ? Math.round(base * rateOf(lines[0] ?? {}))
    : Math.round(lines.reduce((t, l) => {
        const lb = l.sub + l.add + l.fee + l.adjust;
        return t + Math.max(0, lb - (gross ? (discount * lb) / gross : 0)) * rateOf(l);
      }, 0));
  return { sub, add, fees, adjust, discount, tax, total: base + tax, guests: lines.reduce((s, l) => s + l.guests, 0) };
}

/* ---------- discounts ---------- */

export interface PromoLike {
  id: string;
  code: string;
  /** Percent off, a fixed amount off the order, or a fixed amount off each guest. */
  kind: 'pct' | 'order' | 'guest';
  value: number;
  limit: number | null;
  perCustomer: number | null;
  uses: number;
  from: DayKey | '';
  to: DayKey | '';
  applies: 'all' | 'own' | 'tours';
  tourIds: string[];
  minSpend: number;
  channels: { web: boolean; pos: boolean };
  paused: boolean;
}
export interface AutoDiscountLike {
  id: string;
  name: string;
  kind: 'pct' | 'amount';
  value: number;
  cond: 'lead' | 'group' | 'fill' | 'multi' | 'dow' | 'first';
  n: number;
  applies: 'all' | 'own' | 'tours';
  tourIds: string[];
  combine: boolean;
  on: boolean;
}
/** What the discount rules need to know about each line of an order. */
export interface DiscountLine {
  tourId: string;
  source: 'own' | 'resale';
  date: DayKey;
  guests: number;
  /** Tickets, add-ons and pricing rules. Fees (harbor fees and the like) are never discounted. */
  sub: number;
  add: number;
  adjust: number;
  /** How full the departure is (0–1), when known. */
  fill: number | null;
}
export interface AppliedDiscount {
  kind: 'promo' | 'auto';
  id: string;
  name: string;
  code: string;
  amount: number;
}
/** Where an order comes from, as promo codes see it: websites and embeds, or the point of sale. */
export const promoChannel = (channel: string): 'web' | 'pos' => (channel === 'website' || channel === 'embed' ? 'web' : 'pos');
export const promoCode = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '');

/** Why a promo code can't be used today on this channel, or '' when it can. */
export function promoProblem(x: PromoLike, o: { today: DayKey; channel: 'web' | 'pos'; customerUses?: number }): string {
  if (x.paused) return `${x.code} is paused`;
  if (x.from && x.from > o.today) return `${x.code} starts on ${fmtDate(x.from)}`;
  if (x.to && x.to < o.today) return `${x.code} has expired`;
  if (x.limit != null && x.uses >= x.limit) return `${x.code} has been used up`;
  if (!x.channels[o.channel]) return `${x.code} can’t be used ${o.channel === 'web' ? 'online' : 'at the point of sale'}`;
  if (x.perCustomer != null && (o.customerUses ?? 0) >= x.perCustomer) return `${x.code} was already used by this customer`;
  return '';
}

const appliesTo = (x: Pick<PromoLike, 'applies' | 'tourIds'>, l: Pick<DiscountLine, 'tourId' | 'source'>) => x.applies === 'all' || (x.applies === 'own' ? l.source === 'own' : x.tourIds.includes(l.tourId));
const baseOf = (l: DiscountLine) => Math.max(0, l.sub + l.add + l.adjust);
const pctOf = (cents: number, pct: number) => Math.round((cents * Math.min(100, Math.max(0, pct))) / 100);

/** What a promo code takes off these lines, or why it doesn't apply. */
export function promoAmount(x: PromoLike, lines: DiscountLine[]): { amount: number; problem: string } {
  const hit = lines.filter((l) => appliesTo(x, l));
  if (!hit.length) return { amount: 0, problem: `${x.code} doesn’t apply to ${lines.length > 1 ? 'these tours' : 'this tour'}` };
  const base = hit.reduce((s, l) => s + baseOf(l), 0);
  if (x.minSpend && base < x.minSpend) return { amount: 0, problem: `${x.code} needs an order of ${money(x.minSpend)} or more` };
  const off = x.kind === 'pct' ? pctOf(base, x.value) : x.kind === 'order' ? x.value : x.value * hit.reduce((s, l) => s + l.guests, 0);
  return { amount: Math.min(base, Math.round(off)), problem: '' };
}

/**
 * What an automatic discount takes off. Booked-ahead, group-size and not-filling discounts look at
 * each booking; more-than-one-tour and first-booking discounts look at the whole order. A fixed
 * amount comes off each matching booking, or once for the order.
 */
export function autoAmount(x: AutoDiscountLike, lines: DiscountLine[], o: { today: DayKey; firstOrder: boolean | null }): number {
  if (!x.on) return 0;
  const mine = lines.filter((l) => appliesTo(x, l));
  if (!mine.length) return 0;
  const perLine = (match: (l: DiscountLine) => boolean) => mine.filter(match).reduce((s, l) => s + Math.min(baseOf(l), x.kind === 'pct' ? pctOf(baseOf(l), x.value) : x.value), 0);
  const whole = () => {
    const base = mine.reduce((s, l) => s + baseOf(l), 0);
    return Math.min(base, x.kind === 'pct' ? pctOf(base, x.value) : x.value);
  };
  switch (x.cond) {
    case 'lead':
      return perLine((l) => daysBetween(o.today, l.date) >= x.n);
    case 'group':
      return perLine((l) => l.guests >= x.n);
    case 'fill':
      return perLine((l) => l.fill != null && daysBetween(o.today, l.date) <= 1 && l.fill < x.n / 100);
    case 'multi':
      return lines.length >= Math.max(2, x.n) ? whole() : 0;
    case 'first':
      return o.firstOrder ? whole() : 0;
    default:
      // "Selected days" has no days to pick yet, so it never matches.
      return 0;
  }
}

/**
 * The discounts on an order. The biggest automatic discount applies; a promo code is added to it
 * when that discount combines with codes, otherwise whichever saves more wins. Never more than the
 * tickets, add-ons and rules cost.
 */
export function discountsFor(lines: DiscountLine[], o: { today: DayKey; promo?: PromoLike | null; autos: AutoDiscountLike[]; firstOrder: boolean | null }): { discounts: AppliedDiscount[]; amount: number; promoProblem: string; promoNote: string } {
  const cap = lines.reduce((s, l) => s + baseOf(l), 0);
  const autos = o.autos
    .map((x) => ({ x, amount: autoAmount(x, lines, o) }))
    .filter((d) => d.amount > 0)
    .sort((p, q) => q.amount - p.amount);
  const asAuto = (d: { x: AutoDiscountLike; amount: number }): AppliedDiscount => ({ kind: 'auto', id: d.x.id, name: d.x.name, code: '', amount: d.amount });
  const promo = o.promo ? promoAmount(o.promo, lines) : null;
  const options: AppliedDiscount[][] = [[], ...(autos[0] ? [[asAuto(autos[0])]] : [])];
  if (o.promo && promo && !promo.problem) {
    const code: AppliedDiscount = { kind: 'promo', id: o.promo.id, name: `Promo code ${o.promo.code}`, code: o.promo.code, amount: promo.amount };
    const withCode = autos.find((d) => d.x.combine);
    options.push([code], ...(withCode ? [[asAuto(withCode), code]] : []));
  }
  const sum = (ds: AppliedDiscount[]) => Math.min(cap, ds.reduce((s, d) => s + d.amount, 0));
  // Ties go to the option with the code, so a code the guest typed isn't dropped for nothing.
  const best = options.reduce((b, ds) => (sum(ds) > sum(b) || (sum(ds) === sum(b) && ds.some((d) => d.kind === 'promo')) ? ds : b), options[0]!);
  // Trim the last discount if together they'd cost more than the order.
  let left = cap;
  const discounts = best.map((d) => {
    const amount = Math.min(d.amount, left);
    left -= amount;
    return { ...d, amount };
  });
  const usedCode = discounts.some((d) => d.kind === 'promo');
  return {
    discounts,
    amount: sum(discounts),
    promoProblem: promo?.problem ?? '',
    promoNote: o.promo && promo && !promo.problem && !usedCode ? `${autos[0]?.x.name ?? 'An automatic discount'} saves more, so ${o.promo.code} isn’t used` : ''
  };
}

/* ---------- refunds ---------- */

export interface PolicyTier {
  /** At least this many hours before departure... */
  hours: number;
  /** ...refund this percent. */
  pct: number;
}
export const DEFAULT_TIERS: PolicyTier[] = [
  { hours: 24, pct: 100 },
  { hours: 12, pct: 50 }
];
export function refundPct(hoursBefore: number, tiers: PolicyTier[] = DEFAULT_TIERS): number {
  const sorted = [...tiers].sort((a, b) => b.hours - a.hours);
  for (const t of sorted) if (hoursBefore >= t.hours) return t.pct;
  return 0;
}

/* ---------- labels ---------- */

export const ORDER_STATUS = {
  paid: ['Paid', 'ok'],
  awaiting: ['Awaiting payment', 'warn'],
  deposit: ['Deposit paid', 'info'],
  refunded: ['Refunded', 'mute'],
  partial: ['Partially refunded', 'mute'],
  cancelled: ['Cancelled', 'danger']
} as const;
export type OrderStatus = keyof typeof ORDER_STATUS;
export const BOOKING_STATUS = {
  confirmed: ['Confirmed', 'info'],
  'checked-in': ['Checked in', 'ok'],
  completed: ['Completed', 'mute'],
  'no-show': ['No-show', 'warn'],
  cancelled: ['Cancelled', 'danger'],
  pending: ['Pending payment', 'warn']
} as const;
export type BookingStatus = keyof typeof BOOKING_STATUS;
/** A booking's status as people see it: past bookings read as completed or no-show. */
export function bookingStatus(b: { status: string; date: DayKey; checkedIn?: boolean }, today: DayKey): BookingStatus {
  if (b.status === 'cancelled' || b.status === 'pending') return b.status;
  if (b.date < today) return b.checkedIn || b.status === 'checked-in' ? 'completed' : 'no-show';
  return b.status === 'checked-in' ? 'checked-in' : 'confirmed';
}
export const CHANNELS = { website: 'Website', phone: 'Phone (POS)', reseller: 'Reseller', embed: 'Partner embed' } as const;
export type Channel = keyof typeof CHANNELS;
export interface ChannelInfo {
  channel: Channel;
  siteDomain?: string;
  rep?: string;
  partner?: string;
}
export const channelSource = (o: ChannelInfo) => (o.channel === 'website' ? o.siteDomain || 'Website' : o.channel === 'phone' ? o.rep || 'Phone' : o.partner || '');
export const channelLabel = (o: ChannelInfo) => `${CHANNELS[o.channel]} · ${channelSource(o)}`;

/** Events a teammate can be alerted about: key and label. */
export const ALERT_EVENTS = [
  ['booking', 'New booking'],
  ['big', 'Booking over $500'],
  ['cancel', 'Cancellation or refund'],
  ['full', 'Departure 90% full'],
  ['link', 'Payment link expired'],
  ['supplier', 'Supplier changed availability'],
  ['payout', 'Payout sent'],
  ['deploy', 'Website deploy failed'],
  ['domain', 'Domain or SSL problem'],
  ['reseller', 'New reseller request']
] as const;

/** Events a webhook endpoint can subscribe to. */
export const WEBHOOK_EVENTS = ['order.created', 'order.paid', 'order.refunded', 'order.cancelled', 'booking.created', 'booking.updated', 'booking.checked_in', 'customer.created', 'availability.changed'] as const;
