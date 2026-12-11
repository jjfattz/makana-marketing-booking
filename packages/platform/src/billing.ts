/**
 * Makana's own plan subscriptions: Stripe Billing on Makana's platform account. Each business is a Stripe customer
 * with a card on file and one subscription to its plan's monthly price. Stripe runs the trial, proration, invoices,
 * receipts and retries of failed payments; Makana keeps a copy of the subscription and its invoices from the
 * answers here and from Stripe's events. (Makana's per-booking fee is separate: it's taken through Stripe Connect.)
 *
 * Locally a fake keeps customers, subscriptions and invoices in the dev database (`devBilling/{id}`), so the seed
 * and the dev server see the same ones. It doesn't renew anything by itself; tests send Stripe's events instead.
 */
import { randomBytes } from 'node:crypto';
import type { DocStore } from './db.ts';
import { AuthenticationRequired, PaymentError, stripeCall, testCard, type CardInput } from './payments.ts';

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'unpaid' | 'paused' | 'canceled' | 'incomplete' | 'incomplete_expired';
/** A subscription as Makana keeps it. Times are ISO strings. */
export interface BillingSubscription {
  id: string;
  customer: string;
  status: SubscriptionStatus;
  /** Makana's plan id, from the price's product (`makana-plan-<id>`). */
  plan: string;
  price: string;
  /** cents a month, before any coupon */
  amount: number;
  trialEnd: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}
export interface BillingInvoice {
  id: string;
  number: string;
  customer: string;
  subscription: string;
  status: 'draft' | 'open' | 'paid' | 'void' | 'uncollectible';
  /** cents; negative when a downgrade left a credit */
  total: number;
  paid: number;
  /** still owed */
  remaining: number;
  /** The service period of its first line (the month it pays for). */
  periodStart: string | null;
  periodEnd: string | null;
  created: string;
  /** Stripe's hosted page (pay, or confirm with the bank) and the PDF. */
  url: string;
  pdf: string;
  attempts: number;
  nextAttempt: string | null;
  /** subscription_create, subscription_cycle, subscription_update, manual… */
  reason: string;
}
export interface SavedCard {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
}
export interface BillingCoupon {
  /** Also the Stripe coupon id, such as LAUNCH50. */
  id: string;
  name: string;
  percentOff: number;
  /** How many monthly invoices it takes money off; 0 is forever. */
  months: number;
}

export interface Billing {
  kind: 'fake' | 'stripe';
  /** Makes the business's customer, or updates its name and email. */
  customer(c: { account: string; name: string; email: string; customer?: string }): Promise<{ id: string }>;
  /** The monthly price for a plan at this amount, made the first time it's needed. */
  price(plan: { id: string; name: string; monthly: number }): Promise<string>;
  /** Makes the coupon in Stripe if it isn't there yet. */
  coupon(c: BillingCoupon): Promise<void>;
  /**
   * Starts a subscription. With `trialDays` no card is needed: when the trial ends without one, Stripe pauses the
   * subscription. Without a trial the first month is charged now and nothing is made if the card fails.
   */
  subscribe(s: { account: string; customer: string; price: string; trialDays: number; coupon?: string }): Promise<{ subscription: BillingSubscription; invoice: BillingInvoice | null }>;
  /**
   * Moves the subscription to another price. `prorate`: charge (or credit) the difference for the rest of the period
   * now, and keep the old price if that payment fails. Otherwise the new price starts with the next invoice.
   */
  changePrice(s: { subscription: string; price: string; prorate: boolean }): Promise<{ subscription: BillingSubscription; invoice: BillingInvoice | null }>;
  /** Puts a coupon on the subscription, or takes it off (''). */
  discount(s: { subscription: string; coupon: string }): Promise<BillingSubscription>;
  /** A paused subscription starts again today and is charged for a month. */
  resume(subscription: string): Promise<{ subscription: BillingSubscription; invoice: BillingInvoice | null }>;
  getSubscription(subscription: string): Promise<BillingSubscription>;
  /**
   * Saves a card for future invoices and makes it the default. Takes a PaymentMethod from Stripe's card field (or raw
   * test card details locally); when the bank wants 3D Secure, throws AuthenticationRequired with a SetupIntent's
   * client secret, and the browser sends that SetupIntent back once confirmed.
   */
  saveCard(c: { customer: string; card?: CardInput; paymentMethod?: string; setupIntent?: string }): Promise<SavedCard>;
  /** Unpaid invoices, oldest first. */
  openInvoices(customer: string): Promise<BillingInvoice[]>;
  /** Tries the card on file for an open invoice now. */
  payInvoice(invoice: string): Promise<BillingInvoice>;
}

const iso = (t: unknown) => (typeof t === 'number' && t > 0 ? new Date(t * 1000).toISOString() : null);
const idOf = (x: unknown) => (typeof x === 'string' ? x : x && typeof x === 'object' && 'id' in x ? String((x as { id: unknown }).id) : '');
export const PLAN_PRODUCT = 'makana-plan-';

/** Makana's view of Stripe's subscription object (any API version: periods moved onto the items in 2025). */
export function toSubscription(s: any): BillingSubscription {
  const item = s.items?.data?.[0] ?? {};
  const price = item.price ?? s.plan ?? {};
  const product = idOf(price.product);
  return {
    id: s.id,
    customer: idOf(s.customer),
    status: s.status,
    plan: product.startsWith(PLAN_PRODUCT) ? product.slice(PLAN_PRODUCT.length) : (s.metadata?.plan ?? ''),
    price: idOf(price),
    amount: price.unit_amount ?? 0,
    trialEnd: iso(s.trial_end),
    periodStart: iso(s.current_period_start ?? item.current_period_start),
    periodEnd: iso(s.current_period_end ?? item.current_period_end),
    cancelAtPeriodEnd: !!s.cancel_at_period_end
  };
}
/** Makana's view of Stripe's invoice object (the subscription moved under `parent` in 2025). */
export function toInvoice(i: any): BillingInvoice {
  const line = (i.lines?.data ?? []).find((l: any) => l.period && (l.amount ?? 0) >= 0) ?? i.lines?.data?.[0];
  return {
    id: i.id,
    number: i.number ?? '',
    customer: idOf(i.customer),
    subscription: idOf(i.subscription ?? i.parent?.subscription_details?.subscription),
    status: i.status,
    total: i.total ?? 0,
    paid: i.amount_paid ?? 0,
    remaining: i.amount_remaining ?? 0,
    periodStart: iso(line?.period?.start ?? i.period_start),
    periodEnd: iso(line?.period?.end ?? i.period_end),
    created: iso(i.created) ?? new Date().toISOString(),
    url: i.hosted_invoice_url ?? '',
    pdf: i.invoice_pdf ?? '',
    attempts: i.attempt_count ?? 0,
    nextAttempt: iso(i.next_payment_attempt),
    reason: i.billing_reason ?? ''
  };
}

/** Stripe Billing through its REST API. */
export class StripeBilling implements Billing {
  kind = 'stripe' as const;
  private key: string;
  constructor(key: string) {
    this.key = key;
  }
  private call(method: 'GET' | 'POST' | 'DELETE', path: string, form: Record<string, string> = {}, idempotency?: string) {
    return stripeCall(this.key, method, path, form, idempotency);
  }
  private notFound(e: unknown) {
    return e instanceof PaymentError && (e.details as { status?: number } | undefined)?.status === 404;
  }
  async customer(c: { account: string; name: string; email: string; customer?: string }) {
    if (c.customer) {
      await this.call('POST', `customers/${encodeURIComponent(c.customer)}`, { name: c.name, email: c.email });
      return { id: c.customer };
    }
    const x = await this.call('POST', 'customers', { name: c.name, email: c.email, 'metadata[account]': c.account }, `customer-${c.account}`);
    return { id: x.id as string };
  }
  async price(plan: { id: string; name: string; monthly: number }) {
    const key = `${PLAN_PRODUCT}${plan.id}-${plan.monthly}`;
    const found = await this.call('GET', 'prices', { 'lookup_keys[0]': key, active: 'true' });
    if (found.data?.[0]?.id) return found.data[0].id as string;
    const product = `${PLAN_PRODUCT}${plan.id}`;
    try {
      await this.call('GET', `products/${product}`);
    } catch (e) {
      if (!this.notFound(e)) throw e;
      await this.call('POST', 'products', { id: product, name: `Makana ${plan.name}` }, `product-${product}`);
    }
    const x = await this.call('POST', 'prices', { product, unit_amount: String(plan.monthly), currency: 'usd', 'recurring[interval]': 'month', lookup_key: key, nickname: `${plan.name} monthly` }, `price-${key}`);
    return x.id as string;
  }
  async coupon(c: BillingCoupon) {
    try {
      await this.call('GET', `coupons/${encodeURIComponent(c.id)}`);
    } catch (e) {
      if (!this.notFound(e)) throw e;
      await this.call('POST', 'coupons', { id: c.id, name: c.name, percent_off: String(c.percentOff), ...(c.months ? { duration: 'repeating', duration_in_months: String(c.months) } : { duration: 'forever' }) });
    }
  }
  async subscribe(s: { account: string; customer: string; price: string; trialDays: number; coupon?: string }) {
    const form: Record<string, string> = { customer: s.customer, 'items[0][price]': s.price, 'metadata[account]': s.account, 'expand[0]': 'latest_invoice' };
    if (s.trialDays > 0) {
      form.trial_period_days = String(s.trialDays);
      form['trial_settings[end_behavior][missing_payment_method]'] = 'pause';
    } else form.payment_behavior = 'error_if_incomplete';
    if (s.coupon) form['discounts[0][coupon]'] = s.coupon;
    const x = await this.call('POST', 'subscriptions', form);
    return { subscription: toSubscription(x), invoice: x.latest_invoice && typeof x.latest_invoice === 'object' ? toInvoice(x.latest_invoice) : null };
  }
  async changePrice(s: { subscription: string; price: string; prorate: boolean }) {
    const cur = await this.call('GET', `subscriptions/${encodeURIComponent(s.subscription)}`);
    const form: Record<string, string> = { 'items[0][id]': cur.items.data[0].id, 'items[0][price]': s.price, proration_behavior: s.prorate ? 'always_invoice' : 'none', 'expand[0]': 'latest_invoice' };
    // A prorated change only happens if its invoice is paid; otherwise the subscription keeps its price.
    if (s.prorate && cur.status !== 'trialing') form.payment_behavior = 'pending_if_incomplete';
    const x = await this.call('POST', `subscriptions/${cur.id}`, form);
    const invoice = x.latest_invoice && typeof x.latest_invoice === 'object' ? toInvoice(x.latest_invoice) : null;
    if (x.pending_update) throw new PaymentError(invoice?.url ? 'Your card was declined or your bank wants to confirm the payment. Nothing changed.' : 'Your card was declined. Nothing changed.', { invoiceUrl: invoice?.url ?? '' });
    return { subscription: toSubscription(x), invoice: invoice && invoice.id !== idOf(cur.latest_invoice) ? invoice : null };
  }
  async discount(s: { subscription: string; coupon: string }) {
    const x = await this.call('POST', `subscriptions/${encodeURIComponent(s.subscription)}`, s.coupon ? { 'discounts[0][coupon]': s.coupon } : { discounts: '' });
    return toSubscription(x);
  }
  async resume(subscription: string) {
    const x = await this.call('POST', `subscriptions/${encodeURIComponent(subscription)}/resume`, { billing_cycle_anchor: 'now', proration_behavior: 'none', 'expand[0]': 'latest_invoice' });
    return { subscription: toSubscription(x), invoice: x.latest_invoice && typeof x.latest_invoice === 'object' ? toInvoice(x.latest_invoice) : null };
  }
  async getSubscription(subscription: string) {
    return toSubscription(await this.call('GET', `subscriptions/${encodeURIComponent(subscription)}`));
  }
  async saveCard(c: { customer: string; paymentMethod?: string; setupIntent?: string }) {
    let pm = '';
    if (c.setupIntent) {
      const si = await this.call('GET', `setup_intents/${encodeURIComponent(c.setupIntent)}`);
      if (idOf(si.customer) !== c.customer || si.status !== 'succeeded') throw new PaymentError('That card can’t be saved. Enter it again.');
      pm = idOf(si.payment_method);
    } else {
      if (!c.paymentMethod) throw new PaymentError('Card details must come from Stripe’s secure card field.');
      const si = await this.call('POST', 'setup_intents', { customer: c.customer, payment_method: c.paymentMethod, 'payment_method_types[0]': 'card', usage: 'off_session', confirm: 'true' });
      if (si.status === 'requires_action') throw new AuthenticationRequired(si.client_secret);
      if (si.status !== 'succeeded') throw new PaymentError(si.last_setup_error?.message ?? 'The card couldn’t be saved.');
      pm = idOf(si.payment_method);
    }
    await this.call('POST', `customers/${encodeURIComponent(c.customer)}`, { 'invoice_settings[default_payment_method]': pm });
    const x = await this.call('GET', `payment_methods/${encodeURIComponent(pm)}`);
    return { id: pm, brand: x.card?.brand ?? 'card', last4: x.card?.last4 ?? '', expMonth: x.card?.exp_month ?? 0, expYear: x.card?.exp_year ?? 0 };
  }
  async openInvoices(customer: string) {
    const x = await this.call('GET', 'invoices', { customer, status: 'open', limit: '20' });
    return ((x.data ?? []) as any[]).map(toInvoice).sort((a, b) => a.created.localeCompare(b.created));
  }
  async payInvoice(invoice: string) {
    return toInvoice(await this.call('POST', `invoices/${encodeURIComponent(invoice)}/pay`));
  }
}

type FakeCustomer = { id: string; account: string; name: string; email: string; card: SavedCard | null; declines: boolean };
type FakeCoupon = BillingCoupon & { id: string };
const hex = () => randomBytes(6).toString('hex');
const addMonth = (isoTime: string, n = 1) => {
  const d = new Date(isoTime);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString();
};

/**
 * Stripe Billing in the dev database. Test cards: 4242 4242 4242 4242 works, 4000 0000 0000 0341 saves but every
 * charge on it is declined (as Stripe's test card does), 4000 0000 0000 0002 is declined when saved, and the
 * PaymentMethod `pm_card_authenticationRequired` asks for 3D Secure.
 */
export class FakeBilling implements Billing {
  kind = 'fake' as const;
  private db: DocStore;
  constructor(db: DocStore) {
    this.db = db;
  }
  private path = (id: string) => `devBilling/${id}`;
  private async load<T>(id: string, what: string) {
    const x = await this.db.get<T & { kind?: string; warned?: boolean }>(this.path(id));
    if (!x) throw new PaymentError(`No such ${what}: ${id}`, { status: 404 });
    const { kind: _k, warned: _w, ...rest } = x;
    return rest as T;
  }
  private amountOf(price: string) {
    return Number(price.split('_').pop()) || 0;
  }
  private planOf(price: string) {
    return price.replace(/^price_test_/, '').replace(/_\d+$/, '');
  }
  /** Charges the customer's card for an invoice; a declined card leaves it open with one more attempt. */
  private async invoice(sub: BillingSubscription, total: number, reason: string, start: string | null, end: string | null, at = Date.now()): Promise<BillingInvoice> {
    const cust = await this.load<FakeCustomer>(sub.customer, 'customer');
    const n = (await this.db.list<{ kind: string }>('devBilling', { where: [['customer', '==', sub.customer]] })).filter((x) => x.kind === 'invoice').length + 1;
    const owed = Math.max(0, total);
    const ok = owed === 0 || (!!cust.card && !cust.declines);
    const id = `in_test_${hex()}`;
    const inv: BillingInvoice = {
      id,
      number: `${sub.customer.slice(-8).toUpperCase()}-${String(n).padStart(4, '0')}`,
      customer: sub.customer,
      subscription: sub.id,
      status: ok ? 'paid' : 'open',
      total,
      paid: ok ? owed : 0,
      remaining: ok ? 0 : owed,
      periodStart: start,
      periodEnd: end,
      created: new Date(at).toISOString(),
      url: `https://invoice.stripe.com/test/${id}`,
      pdf: `https://invoice.stripe.com/test/${id}/pdf`,
      attempts: owed ? 1 : 0,
      nextAttempt: ok ? null : new Date(at + 3 * 864e5).toISOString(),
      reason
    };
    await this.db.set(this.path(id), { ...inv, kind: 'invoice' });
    return inv;
  }
  private async save(sub: BillingSubscription) {
    await this.db.set(this.path(sub.id), { ...sub, kind: 'subscription' });
    return sub;
  }
  private async setDiscount(sub: string, coupon: string) {
    const c = await this.load<FakeCoupon>(`coupon_${coupon}`, 'coupon');
    await this.db.set(this.path(`${sub}_discount`), { coupon, kind: 'discount', until: c.months ? addMonth(new Date().toISOString(), c.months) : null });
  }
  /** What's owed after the subscription's coupon, for the next charge. */
  private async afterCoupon(sub: BillingSubscription, amount: number) {
    const d = await this.db.get<{ coupon: string; until: string | null }>(this.path(`${sub.id}_discount`));
    const c = d && (!d.until || d.until > new Date().toISOString()) ? await this.db.get<FakeCoupon>(this.path(`coupon_${d.coupon}`)) : null;
    return c ? Math.round(amount * (1 - c.percentOff / 100)) : amount;
  }

  /**
   * Lets time pass up to `now`, as Stripe would: trial-ending notices 3 days ahead, trials ending (charged, or
   * paused without a card), monthly renewals, retries of failed invoices every 3 days, and cancelling after the
   * fourth failed attempt. Returns the events Stripe would have sent, for the same handler.
   */
  async tick(now = Date.now()): Promise<FakeBillingEvent[]> {
    const out: FakeBillingEvent[] = [];
    const charged = (sub: BillingSubscription, inv: BillingInvoice) => out.push({ type: inv.status === 'paid' ? 'invoice.paid' : 'invoice.payment_failed', subscription: sub, invoice: inv });
    for (const raw of await this.db.list<BillingSubscription & { kind: string; warned?: boolean }>('devBilling', { where: [['kind', '==', 'subscription']] })) {
      const { kind: _k, warned, ...sub } = raw;
      if (sub.status === 'trialing' && sub.trialEnd && !warned && Date.parse(sub.trialEnd) - 3 * 864e5 <= now && Date.parse(sub.trialEnd) > now) {
        await this.db.set(this.path(sub.id), { ...raw, warned: true });
        out.push({ type: 'customer.subscription.trial_will_end', subscription: sub });
      }
      if ((sub.status === 'trialing' || sub.status === 'active') && sub.periodEnd && Date.parse(sub.periodEnd) <= now) {
        const cust = await this.db.get<FakeCustomer>(this.path(sub.customer));
        if (sub.status === 'trialing' && !cust?.card) {
          const next = await this.save({ ...sub, status: 'paused' });
          out.push({ type: 'customer.subscription.paused', subscription: next });
          continue;
        }
        const start = sub.periodEnd;
        const next: BillingSubscription = { ...sub, status: 'active', periodStart: start, periodEnd: addMonth(start) };
        const inv = await this.invoice(next, await this.afterCoupon(next, next.amount), 'subscription_cycle', start, next.periodEnd, now);
        if (inv.status !== 'paid') next.status = 'past_due';
        await this.save(next);
        charged(next, inv);
        out.push({ type: 'customer.subscription.updated', subscription: next });
        continue;
      }
      if (sub.status === 'past_due') {
        for (const inv of await this.openInvoices(sub.customer)) {
          if (inv.subscription !== sub.id || !inv.nextAttempt || Date.parse(inv.nextAttempt) > now) continue;
          const cust = await this.db.get<FakeCustomer>(this.path(sub.customer));
          if (cust?.card && !cust.declines) {
            const paid = await this.payInvoice(inv.id);
            const next = await this.getSubscription(sub.id);
            charged(next, paid);
            out.push({ type: 'customer.subscription.updated', subscription: next });
          } else if (inv.attempts >= 4) {
            const failed: BillingInvoice = { ...inv, nextAttempt: null };
            await this.db.set(this.path(inv.id), { ...failed, kind: 'invoice' });
            const next = await this.save({ ...sub, status: 'canceled' });
            out.push({ type: 'customer.subscription.deleted', subscription: next });
          } else {
            const failed: BillingInvoice = { ...inv, attempts: inv.attempts + 1, nextAttempt: new Date(now + 3 * 864e5).toISOString() };
            await this.db.set(this.path(inv.id), { ...failed, kind: 'invoice' });
            charged(sub, failed);
          }
        }
      }
    }
    return out;
  }

  async customer(c: { account: string; name: string; email: string; customer?: string }) {
    if (c.customer) {
      const cur = await this.load<FakeCustomer>(c.customer, 'customer');
      await this.db.set(this.path(cur.id), { ...cur, name: c.name, email: c.email });
      return { id: cur.id };
    }
    const id = `cus_test_${hex()}`;
    await this.db.set(this.path(id), { id, kind: 'customer', account: c.account, name: c.name, email: c.email, card: null, declines: false } satisfies FakeCustomer & { kind: string });
    return { id };
  }
  async price(plan: { id: string; monthly: number }) {
    return `price_test_${plan.id}_${plan.monthly}`;
  }
  async coupon(c: BillingCoupon) {
    if (!(await this.db.get(this.path(`coupon_${c.id}`)))) await this.db.set(this.path(`coupon_${c.id}`), { ...c, kind: 'coupon' });
  }
  async subscribe(s: { account: string; customer: string; price: string; trialDays: number; coupon?: string }) {
    const cust = await this.load<FakeCustomer>(s.customer, 'customer');
    const now = new Date().toISOString();
    const trial = s.trialDays > 0;
    const end = trial ? new Date(Date.now() + s.trialDays * 864e5).toISOString() : addMonth(now);
    const sub: BillingSubscription = { id: `sub_test_${hex()}`, customer: cust.id, status: trial ? 'trialing' : 'active', plan: this.planOf(s.price), price: s.price, amount: this.amountOf(s.price), trialEnd: trial ? end : null, periodStart: now, periodEnd: end, cancelAtPeriodEnd: false };
    if (!trial && (!cust.card || cust.declines)) throw new PaymentError(cust.card ? 'Your card was declined.' : 'Add a card first.');
    if (s.coupon) await this.setDiscount(sub.id, s.coupon);
    const invoice = await this.invoice(sub, trial ? 0 : await this.afterCoupon(sub, sub.amount), 'subscription_create', now, end);
    return { subscription: await this.save(sub), invoice };
  }
  async changePrice(s: { subscription: string; price: string; prorate: boolean }) {
    const cur = await this.load<BillingSubscription>(s.subscription, 'subscription');
    const next = { ...cur, price: s.price, plan: this.planOf(s.price), amount: this.amountOf(s.price) };
    if (!s.prorate || cur.status === 'trialing' || !cur.periodStart || !cur.periodEnd) return { subscription: await this.save(next), invoice: null };
    const now = Date.now();
    const left = Math.max(0, Date.parse(cur.periodEnd) - now) / Math.max(1, Date.parse(cur.periodEnd) - Date.parse(cur.periodStart));
    const diff = Math.round((next.amount - cur.amount) * left);
    const cust = await this.load<FakeCustomer>(cur.customer, 'customer');
    // pending_if_incomplete: a declined card leaves the old price in place.
    if (diff > 0 && (!cust.card || cust.declines)) throw new PaymentError(cust.card ? 'Your card was declined. Nothing changed.' : 'Add a card first.');
    const invoice = await this.invoice(next, diff, 'subscription_update', new Date(now).toISOString(), cur.periodEnd);
    return { subscription: await this.save(next), invoice };
  }
  async discount(s: { subscription: string; coupon: string }) {
    const cur = await this.load<BillingSubscription>(s.subscription, 'subscription');
    if (s.coupon) await this.setDiscount(cur.id, s.coupon);
    else await this.db.delete(this.path(`${cur.id}_discount`));
    return cur;
  }
  async resume(subscription: string) {
    const cur = await this.load<BillingSubscription>(subscription, 'subscription');
    if (cur.status !== 'paused') throw new PaymentError('Only a paused subscription can be resumed.');
    const now = new Date().toISOString();
    const next: BillingSubscription = { ...cur, status: 'active', periodStart: now, periodEnd: addMonth(now) };
    const invoice = await this.invoice(next, await this.afterCoupon(next, next.amount), 'subscription_cycle', now, next.periodEnd);
    if (invoice.status !== 'paid') next.status = 'past_due';
    return { subscription: await this.save(next), invoice };
  }
  async getSubscription(subscription: string) {
    return this.load<BillingSubscription>(subscription, 'subscription');
  }
  async saveCard(c: { customer: string; card?: CardInput; paymentMethod?: string; setupIntent?: string }) {
    const cust = await this.load<FakeCustomer>(c.customer, 'customer');
    let card: SavedCard;
    let declines = false;
    if (c.setupIntent) {
      const si = await this.db.get<{ customer: string }>(this.path(c.setupIntent));
      if (!si || si.customer !== c.customer) throw new PaymentError('That card can’t be saved. Enter it again.');
      await this.db.delete(this.path(c.setupIntent));
      card = { id: `pm_test_${hex()}`, brand: 'visa', last4: '3184', expMonth: 12, expYear: 2034 };
    } else if (c.paymentMethod) {
      if (c.paymentMethod === 'pm_card_authenticationRequired') {
        const id = `seti_test_${hex()}`;
        await this.db.set(this.path(id), { customer: c.customer, kind: 'setup' });
        throw new AuthenticationRequired(`${id}_secret_test`);
      }
      card = { id: c.paymentMethod, brand: 'visa', last4: '4242', expMonth: 12, expYear: 2034 };
    } else {
      const t = testCard(c.card);
      if (t.number === '4000000000000002') throw new PaymentError('The card was declined.');
      declines = t.number === '4000000000000341';
      card = { id: `pm_test_${hex()}`, brand: t.brand.toLowerCase(), last4: t.last4, expMonth: t.expMonth, expYear: t.expYear };
    }
    await this.db.set(this.path(cust.id), { ...cust, kind: 'customer', card, declines });
    return card;
  }
  async openInvoices(customer: string) {
    const all = await this.db.list<BillingInvoice & { kind: string }>('devBilling', { where: [['customer', '==', customer]] });
    return all.filter((x) => x.kind === 'invoice' && x.status === 'open').sort((a, b) => a.created.localeCompare(b.created)).map(({ kind: _k, ...x }) => x);
  }
  async payInvoice(invoice: string) {
    const inv = await this.load<BillingInvoice>(invoice, 'invoice');
    if (inv.status !== 'open') return inv;
    const cust = await this.load<FakeCustomer>(inv.customer, 'customer');
    if (!cust.card || cust.declines) {
      await this.db.set(this.path(inv.id), { ...inv, kind: 'invoice', attempts: inv.attempts + 1 });
      throw new PaymentError(cust.card ? 'Your card was declined.' : 'Add a card first.');
    }
    const paid: BillingInvoice = { ...inv, status: 'paid', paid: inv.remaining, remaining: 0, attempts: inv.attempts + 1, nextAttempt: null };
    await this.db.set(this.path(inv.id), { ...paid, kind: 'invoice' });
    // Paying the last open invoice brings a past-due subscription back.
    const sub = await this.db.get<BillingSubscription>(this.path(inv.subscription));
    if (sub && (sub.status === 'past_due' || sub.status === 'unpaid') && !(await this.openInvoices(inv.customer)).length) await this.save({ ...sub, status: 'active' });
    return paid;
  }
}

/** What Stripe would have sent: the subscription and invoice after something happened on its own. */
export interface FakeBillingEvent {
  type: string;
  subscription?: BillingSubscription;
  invoice?: BillingInvoice;
}
/** Production without STRIPE_SECRET_KEY: every billing call says so. */
export function missingBilling(): Billing {
  const no = async (): Promise<never> => {
    throw new PaymentError('Plan billing is not set up on this server (STRIPE_SECRET_KEY is missing)');
  };
  return { kind: 'stripe', customer: no, price: no, coupon: no, subscribe: no, changePrice: no, discount: no, resume: no, getSubscription: no, saveCard: no, openInvoices: no, payInvoice: no };
}
