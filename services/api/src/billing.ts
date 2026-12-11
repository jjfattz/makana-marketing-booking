/**
 * Makana plan billing: each business pays its plan's monthly price through Stripe Billing on Makana's platform
 * account (the per-booking fee is separate and goes through Stripe Connect, see connect.ts).
 *
 * - A subscription starts when the account is created, with a 30-day free trial and no card. Stripe pauses it if
 *   the trial ends without one; adding a card starts it again and charges the first month.
 * - Upgrades start at once: Stripe charges the difference for the rest of the month, and nothing changes if that
 *   payment fails. Downgrades start when the paid month ends (`billing.pending`): the price changes in Stripe at
 *   once without proration, so the next invoice is at the new price, and the plan's limits and fee change here
 *   when the month ends. During the trial, plan changes are free and immediate.
 * - Coupons are Makana staff's (`hqCoupons`). Stripe counts a coupon's months from when it's applied, so on a
 *   subscription in its trial the coupon waits and is applied 3 days before the first paid invoice.
 * - Failed payments: Stripe retries (Smart Retries) and finally cancels the subscription. Makana tells the owner
 *   each time, by dashboard notification and email, and shows it in HQ. Nothing is switched off automatically.
 *
 * Makana's copy (`accounts/{a}/config/billing` and `accounts/{a}/invoices`) is written from Stripe's answers and
 * from its events (`billingEvent`), and `stripeCustomers/{id}` maps a customer back to the account.
 */
import { money, nowIso, PlanBilling, type Account, type Member, type Plan, type PlanCoupon, type User } from '@makana/core';
import type { BillingInvoice, BillingSubscription, Platform } from '@makana/platform';
import { badRequest, conflict, P } from './lib.ts';
import { audit, notify } from './booking.ts';
import { plansOf } from './connect.ts';

export const TRIAL_DAYS = 30;
/** HQ's "Waive the first month": a 100% coupon on the first paid invoice. */
export const FIRST_MONTH_FREE: PlanCoupon = { id: 'FIRSTMONTH', name: 'First month free', percentOff: 100, months: 1, active: true, createdAt: '' };
export const customerRef = (cus: string) => `stripeCustomers/${cus}`;
/** Coupons waiting on a trial go on this long before it ends. */
const COUPON_LEAD = 3 * 864e5;
const LIVE = new Set<PlanBilling['status']>(['trialing', 'active', 'past_due', 'unpaid', 'paused', 'incomplete']);

export async function billingOf(p: Platform, a: string): Promise<PlanBilling> {
  return PlanBilling.parse((await p.db.get(P.billing(a))) ?? {});
}
async function saveBilling(p: Platform, a: string, b: PlanBilling) {
  const next = { ...b, updatedAt: nowIso() };
  await p.db.set(P.billing(a), next);
  return next;
}
async function saveInvoice(p: Platform, a: string, inv: BillingInvoice | null) {
  if (inv) await p.db.set(P.invoice(a, inv.id), { ...inv, updatedAt: nowIso() });
}
/** Copies what Stripe says about the subscription onto Makana's record. */
function withSub(b: PlanBilling, s: BillingSubscription): PlanBilling {
  return { ...b, subscription: s.id, customer: s.customer || b.customer, status: s.status, amount: s.amount, trialEnd: s.trialEnd, periodStart: s.periodStart, periodEnd: s.periodEnd, trialUsed: b.trialUsed || !!s.trialEnd };
}
export const isLive = (b: PlanBilling) => !!b.subscription && LIVE.has(b.status);
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
/** When a coupon put on now stops taking money off. */
const couponUntil = (months: number, from = Date.now()) => {
  if (!months) return null;
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString();
};

/** The owners' email addresses, for billing notices. */
async function ownerEmails(p: Platform, acct: Account) {
  const owners = (await p.db.list<Member>(P.members(acct.id))).filter((m) => m.role === 'owner');
  const users = await p.db.getMany<User>(owners.map((m) => P.user(m.uid)));
  const emails = users.map((u, i) => u?.email ?? owners[i]?.email ?? '').filter(Boolean);
  return emails.length ? [...new Set(emails)] : acct.contactEmail ? [acct.contactEmail] : [];
}
/** A dashboard notification for everyone, and an email to the owners. */
async function tellOwners(p: Platform, acct: Account, n: { tone: 'ok' | 'warn' | 'danger'; title: string; body: string }, email = true) {
  await notify(p, acct.id, { ic: n.tone === 'ok' ? 'check' : 'card', tone: n.tone, kind: 'System', title: n.title, body: n.body, href: '/settings/billing' });
  if (!email) return;
  for (const to of await ownerEmails(p, acct)) {
    await p.mailer
      .send({ to, subject: `${n.title} · ${acct.name}`, text: `${n.body}\n\n${p.config.dashboardUrl}/a/${acct.id}/settings/billing\n\nMahalo,\nMakana`, category: 'billing' })
      .catch((e) => console.error(`billing: email for ${acct.id}:`, (e as Error).message));
  }
}

async function planById(p: Platform, id: string): Promise<Plan> {
  const plan = (await plansOf(p)).find((x) => x.id === id);
  if (!plan) throw badRequest('Unknown plan');
  return plan;
}
export async function couponById(p: Platform, id: string): Promise<PlanCoupon> {
  if (id === FIRST_MONTH_FREE.id) return FIRST_MONTH_FREE;
  const c = await p.db.get<PlanCoupon>(P.coupon(id));
  if (!c || !c.active) throw badRequest(`No active coupon ${id}`);
  return c;
}
async function ensureCustomer(p: Platform, acct: Account, b: PlanBilling) {
  if (b.customer) return b;
  const [email] = await ownerEmails(p, acct);
  const cus = await p.billing.customer({ account: acct.id, name: acct.name, email: email ?? '' });
  await p.db.set(customerRef(cus.id), { accountId: acct.id });
  return saveBilling(p, acct.id, { ...b, customer: cus.id });
}

/**
 * Starts the account's subscription to its plan: a free trial the first time, otherwise charged now (which needs a
 * card on file). Used when an account is created, and by "Start your plan" when it has none.
 */
export async function startPlan(p: Platform, acct: Account, opts: { coupon?: string } = {}) {
  let b = await billingOf(p, acct.id);
  if (isLive(b)) throw conflict('This account already has a subscription');
  const plan = await planById(p, acct.plan);
  const coupon = opts.coupon ? await couponById(p, opts.coupon) : null;
  b = await ensureCustomer(p, acct, b);
  const trialDays = b.trialUsed ? 0 : TRIAL_DAYS;
  if (coupon) await p.billing.coupon(coupon);
  // On a trial the coupon waits for the first paid invoice; otherwise it's on this one.
  const r = await p.billing.subscribe({ account: acct.id, customer: b.customer, price: await p.billing.price(plan), trialDays, coupon: coupon && !trialDays ? coupon.id : undefined });
  b = await saveBilling(p, acct.id, {
    ...withSub(b, r.subscription),
    pending: null,
    failingSince: null,
    coupon: coupon ? { id: coupon.id, name: coupon.name, percentOff: coupon.percentOff, months: coupon.months, waits: trialDays > 0, until: trialDays ? null : couponUntil(coupon.months) } : null
  });
  await saveInvoice(p, acct.id, r.invoice);
  return b;
}

/**
 * Changes the account's plan. `now` changes it at once (upgrades are charged the difference for the rest of the
 * month; a downgrade "now", which only staff choose, leaves a credit); `renewal` waits until the paid month ends.
 * The default is now for upgrades and at renewal for downgrades. Choosing the current plan cancels a scheduled
 * downgrade. Returns when the new plan starts.
 */
export async function changePlan(p: Platform, acct: Account, planId: string, opts: { when?: 'now' | 'renewal' } = {}): Promise<{ billing: PlanBilling; effective: string }> {
  const plan = await planById(p, planId);
  const plans = await plansOf(p);
  const cur = plans.find((x) => x.id === acct.plan) ?? plans[0]!;
  let b = await billingOf(p, acct.id);
  if (!isLive(b)) {
    // No subscription (never started, or it ended): the new plan starts one.
    const started = await startPlan(p, { ...acct, plan: plan.id });
    await p.db.update(P.account(acct.id), { plan: plan.id, updatedAt: nowIso() });
    return { billing: started, effective: 'now' };
  }
  if (b.pending?.plan === plan.id) return { billing: b, effective: b.pending.at };
  if (b.pending) {
    // Undo the scheduled downgrade first, so Stripe prorates from the plan actually paid for.
    const r = await p.billing.changePrice({ subscription: b.subscription, price: b.pending.from || (await p.billing.price(cur)), prorate: false });
    b = await saveBilling(p, acct.id, { ...withSub(b, r.subscription), pending: null });
  }
  if (plan.id === cur.id) return { billing: b, effective: 'now' };
  const free = b.status === 'trialing' || b.status === 'paused';
  const when = free ? 'now' : (opts.when ?? (plan.monthly > cur.monthly ? 'now' : 'renewal'));
  const price = await p.billing.price(plan);
  if (when === 'now') {
    const r = await p.billing.changePrice({ subscription: b.subscription, price, prorate: !free });
    b = await saveBilling(p, acct.id, withSub(b, r.subscription));
    await saveInvoice(p, acct.id, r.invoice);
    await p.db.update(P.account(acct.id), { plan: plan.id, updatedAt: nowIso() });
    return { billing: b, effective: 'now' };
  }
  const from = (await p.billing.getSubscription(b.subscription)).price;
  const r = await p.billing.changePrice({ subscription: b.subscription, price, prorate: false });
  const at = b.periodEnd ?? nowIso();
  b = await saveBilling(p, acct.id, { ...withSub(b, r.subscription), pending: { plan: plan.id, at, from } });
  return { billing: b, effective: at };
}

/** Saves the owner's card, then starts a paused subscription again or pays what's overdue. */
export async function saveCard(p: Platform, acct: Account, input: { card?: { number: string; exp: string; cvc: string; zip?: string }; paymentMethod?: string; setupIntent?: string }) {
  let b = await ensureCustomer(p, acct, await billingOf(p, acct.id));
  const card = await p.billing.saveCard({ customer: b.customer, ...input });
  b = await saveBilling(p, acct.id, { ...b, card: { brand: card.brand, last4: card.last4, expMonth: card.expMonth, expYear: card.expYear } });
  let error = '';
  try {
    if (b.status === 'paused') {
      b = await applyWaitingCoupon(p, acct.id, b);
      const r = await p.billing.resume(b.subscription);
      await saveInvoice(p, acct.id, r.invoice);
      const paid = r.invoice?.status === 'paid';
      b = await saveBilling(p, acct.id, { ...withSub(b, r.subscription), failingSince: paid ? null : (b.failingSince ?? nowIso()) });
      if (!paid) error = 'Your card was declined. Your plan is waiting for payment.';
    } else if (b.status === 'past_due' || b.status === 'unpaid') {
      const r = await payOpen(p, acct.id);
      b = r.billing;
      error = r.error;
    }
  } catch (e) {
    error = (e as Error).message;
  }
  return { billing: b, error };
}

/** Tries the card on file for every open invoice, oldest first. */
export async function payOpen(p: Platform, a: string) {
  let b = await billingOf(p, a);
  if (!b.customer) throw badRequest('There’s nothing to pay');
  let paid = 0;
  let error = '';
  for (const inv of await p.billing.openInvoices(b.customer)) {
    try {
      await saveInvoice(p, a, await p.billing.payInvoice(inv.id));
      paid++;
    } catch (e) {
      error = (e as Error).message;
      break;
    }
  }
  if (b.subscription) b = withSub(b, await p.billing.getSubscription(b.subscription));
  if (paid && !error) b.failingSince = null;
  return { billing: await saveBilling(p, a, b), paid, error };
}

/** Puts a staff coupon on the account's subscription ('' takes it off). During the trial it waits for the first invoice. */
export async function setCoupon(p: Platform, acct: Account, id: string) {
  const b = await billingOf(p, acct.id);
  if (!isLive(b)) throw badRequest('This account has no subscription yet');
  if (!id) {
    if (b.coupon && !b.coupon.waits) await p.billing.discount({ subscription: b.subscription, coupon: '' });
    return saveBilling(p, acct.id, { ...b, coupon: null });
  }
  const c = await couponById(p, id);
  await p.billing.coupon(c);
  const waits = b.status === 'trialing' || b.status === 'paused';
  if (!waits) await p.billing.discount({ subscription: b.subscription, coupon: c.id });
  return saveBilling(p, acct.id, { ...b, coupon: { id: c.id, name: c.name, percentOff: c.percentOff, months: c.months, waits, until: waits ? null : couponUntil(c.months) } });
}
async function applyWaitingCoupon(p: Platform, a: string, b: PlanBilling) {
  if (!b.coupon?.waits) return b;
  await p.billing.discount({ subscription: b.subscription, coupon: b.coupon.id });
  return saveBilling(p, a, { ...b, coupon: { ...b.coupon, waits: false, until: couponUntil(b.coupon.months) } });
}

/** What the subscription brings in each month now: the price less a coupon that's on it. Trials and paused plans are 0. */
export function monthlyRevenue(b: PlanBilling, now = Date.now()) {
  if (b.status !== 'active' && b.status !== 'past_due') return 0;
  const off = b.coupon && !b.coupon.waits && (!b.coupon.until || Date.parse(b.coupon.until) > now) ? b.coupon.percentOff : 0;
  return Math.round((b.amount * (100 - off)) / 100);
}

/* ---------- Stripe's events ---------- */

async function accountForCustomer(p: Platform, customer: string) {
  const ref = customer ? await p.db.get<{ accountId: string }>(customerRef(customer)) : null;
  return ref ? p.db.get<Account>(P.account(ref.accountId)) : null;
}

/**
 * One billing event from Stripe (the webhook, or the local fake's `tick`), already in Makana's shape. Returns false
 * when the customer isn't one of Makana's accounts.
 */
export async function billingEvent(p: Platform, e: { type: string; subscription?: BillingSubscription; invoice?: BillingInvoice; at?: number }) {
  const acct = await accountForCustomer(p, e.subscription?.customer || e.invoice?.customer || '');
  if (!acct) return false;
  let b = await billingOf(p, acct.id);
  if (e.subscription && (!b.subscription || e.subscription.id === b.subscription) && !(e.at && e.at < b.eventAt)) {
    const before = b.status;
    b = { ...withSub(b, e.subscription), eventAt: Math.max(b.eventAt, e.at ?? 0) };
    // A new month started: a scheduled downgrade takes effect.
    if (b.pending && b.periodStart && b.periodStart >= b.pending.at) b = await applyPendingPlan(p, acct, b);
    b = await saveBilling(p, acct.id, b);
    const plan = (await plansOf(p)).find((x) => x.id === acct.plan);
    if (e.type === 'customer.subscription.trial_will_end' && !b.card)
      await tellOwners(p, acct, { tone: 'warn', title: `Your free trial ends ${day(b.trialEnd)}`, body: `Add a card in Settings → Makana plan to keep ${plan?.name ?? 'your plan'} (${money(b.amount, true)} a month) after the trial. Without one, your plan pauses.` });
    else if (b.status === 'paused' && before !== 'paused')
      await tellOwners(p, acct, { tone: 'warn', title: 'Free trial ended · add a card', body: 'Your Makana trial is over and your plan is paused until you add a card in Settings → Makana plan. Your first month is charged then.' });
    else if (b.status === 'canceled' && before !== 'canceled')
      await tellOwners(p, acct, { tone: 'danger', title: 'Makana subscription ended', body: 'We couldn’t collect your plan payment after several tries, so your subscription ended. Add a card and start your plan again in Settings → Makana plan, or contact Makana support.' });
  }
  const inv = e.invoice;
  if (inv) {
    await saveInvoice(p, acct.id, inv);
    if (e.type === 'invoice.payment_failed' && inv.remaining > 0) {
      const first = !b.failingSince;
      b = await saveBilling(p, acct.id, { ...b, failingSince: b.failingSince ?? nowIso() });
      // Email on the first failure and the last; every retry still shows in the dashboard.
      await tellOwners(p, acct, { tone: 'danger', title: `Makana payment failed · ${money(inv.remaining, true)}`, body: `${b.card ? `Your card ending ${b.card.last4} was declined.` : 'There’s no card on file.'} ${inv.nextAttempt ? `We’ll try again on ${day(inv.nextAttempt)}.` : 'We won’t try again automatically.'} Update your card in Settings → Makana plan to pay now.` }, first || !inv.nextAttempt);
    } else if (e.type === 'invoice.payment_action_required') {
      await tellOwners(p, acct, { tone: 'warn', title: 'Your bank wants to confirm a Makana payment', body: `Confirm the ${money(inv.remaining, true)} payment for your plan${inv.url ? ` here: ${inv.url}` : ' from Settings → Makana plan'}.` });
    } else if (e.type === 'invoice.paid' && b.failingSince && inv.total > 0) {
      b = await saveBilling(p, acct.id, { ...b, failingSince: null });
      await tellOwners(p, acct, { tone: 'ok', title: `Makana payment received · ${money(inv.paid, true)}`, body: 'Thanks! Your plan is paid up.' }, false);
    }
  }
  return true;
}

async function applyPendingPlan(p: Platform, acct: Account, b: PlanBilling): Promise<PlanBilling> {
  if (!b.pending) return b;
  const plan = (await plansOf(p)).find((x) => x.id === b.pending!.plan);
  if (plan) {
    await p.db.update(P.account(acct.id), { plan: plan.id, updatedAt: nowIso() });
    await audit(p, acct.id, { name: 'Makana' }, `Plan changed to ${plan.name} · ${money(plan.monthly)} a month (scheduled downgrade)`);
  }
  return { ...b, pending: null };
}

/**
 * Scheduled work: downgrades whose month has ended, and coupons waiting on a trial that ends within 3 days.
 * Locally it first lets the fake Stripe renew, end trials and retry, as Stripe does on its own.
 */
export async function billingJobs(p: Platform, now = Date.now()) {
  let n = 0;
  const fake = p.billing as Platform['billing'] & { tick?: (now: number) => Promise<{ type: string; subscription?: BillingSubscription; invoice?: BillingInvoice }[]> };
  if (fake.kind === 'fake' && fake.tick) for (const e of await fake.tick(now)) if (await billingEvent(p, e)) n++;
  for (const acct of await p.db.list<Account>('accounts')) {
    const b = await billingOf(p, acct.id);
    try {
      if (b.pending && Date.parse(b.pending.at) <= now) {
        await saveBilling(p, acct.id, await applyPendingPlan(p, acct, b));
        n++;
      } else if (b.coupon?.waits && b.status === 'trialing' && b.trialEnd && Date.parse(b.trialEnd) - COUPON_LEAD <= now) {
        await applyWaitingCoupon(p, acct.id, b);
        n++;
      }
    } catch (e) {
      console.error(`jobs: billing for ${acct.id}:`, (e as Error).message);
    }
  }
  return n;
}

/** Settings → Makana plan: the subscription and its invoices, newest first ($0 invoices other than the trial's are left out). */
export async function billingView(p: Platform, a: string) {
  const [b, invoices] = await Promise.all([billingOf(p, a), p.db.list<BillingInvoice>(P.invoices(a))]);
  const { pending, ...rest } = b;
  return {
    billing: { ...rest, pending: pending ? { plan: pending.plan, at: pending.at } : null, trialDays: TRIAL_DAYS },
    invoices: invoices
      .filter((x) => x.status !== 'draft' && (x.total !== 0 || x.reason === 'subscription_create'))
      .sort((x, y) => y.created.localeCompare(x.created))
      .map((x) => ({ id: x.id, number: x.number, periodStart: x.periodStart, periodEnd: x.periodEnd, total: x.total, paid: x.paid, remaining: x.remaining, status: x.status, attempts: x.attempts, nextAttempt: x.nextAttempt, reason: x.reason, url: x.url, pdf: x.pdf, created: x.created }))
  };
}
