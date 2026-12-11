/**
 * Stripe's events, at POST /v1/stripe/webhook (public; each request is checked against the endpoints' signing
 * secrets). Two Stripe endpoints point here: one for Makana's own account (refunds and disputes on charges, which
 * all live on the platform) and one for connected accounts (onboarding status and payouts).
 *
 * - account.updated: the business's Stripe status (enabled, pending, restricted) and what Stripe still needs.
 * - payout.paid / payout.failed: the "Payout sent" alert, or a failed payout.
 * - charge.refunded: a refund made in Stripe's dashboard is recorded on the order and the transfers reversed.
 * - charge.dispute.created / closed: noted on the order, with an alert.
 * - customer.subscription.* and invoice.*: Makana plan subscriptions (Stripe Billing on the platform account), see
 *   billing.ts: status, trial ending, failed payments and the invoices list.
 *
 * Every event is handled once: its id is recorded first, so Stripe's retries are harmless.
 */
import { Hono } from 'hono';
import { fmtDay, money, nowIso, type Account, type Order } from '@makana/core';
import { toConnected, toInvoice, toSubscription, type Platform, type StripeEvent } from '@makana/platform';
import { P } from '../lib.ts';
import { applyConnected, connectedRef, dueWords, paymentRef, refundedInStripe } from '../connect.ts';
import { notify, refreshCustomer } from '../booking.ts';
import { emit } from '../webhooks.ts';
import { billingEvent } from '../billing.ts';

export function stripeRoutes(p: Platform) {
  const r = new Hono();
  r.post('/v1/stripe/webhook', async (c) => {
    const payload = await c.req.text();
    const event = p.payments.verifyEvent(payload, c.req.header('stripe-signature') ?? '');
    if (!event) return c.json({ error: { message: 'Signature check failed' } }, 400);
    try {
      await p.db.create(`stripeEvents/${event.id}`, { type: event.type, at: nowIso() });
    } catch {
      return c.json({ received: true, duplicate: true });
    }
    try {
      await handle(p, event);
    } catch (e) {
      // Let Stripe retry: forget the event so the retry is handled.
      await p.db.delete(`stripeEvents/${event.id}`).catch(() => undefined);
      throw e;
    }
    return c.json({ received: true });
  });
  return r;
}

/** The Makana account a connected account belongs to. */
async function accountFor(p: Platform, stripeAccount: string | undefined, metadata?: { account?: string }) {
  if (!stripeAccount) return null;
  const ref = await p.db.get<{ accountId: string }>(connectedRef(stripeAccount));
  const id = ref?.accountId ?? metadata?.account;
  return id ? p.db.get<Account>(P.account(id)) : null;
}
async function orderFor(p: Platform, pi: unknown) {
  if (typeof pi !== 'string') return null;
  const ref = await p.db.get<{ accountId: string; orderId: string }>(paymentRef(pi));
  const o = ref ? await p.db.get<Order>(P.order(ref.accountId, ref.orderId)) : null;
  return ref && o ? { a: ref.accountId, o } : null;
}

export async function handle(p: Platform, e: StripeEvent) {
  const obj = e.data.object ?? {};
  // Plan subscriptions live on Makana's own account, never a connected one.
  if (!e.account && (e.type.startsWith('customer.subscription.') || e.type.startsWith('invoice.'))) {
    if (obj.object === 'subscription') await billingEvent(p, { type: e.type, subscription: toSubscription(obj), at: e.created });
    else if (obj.object === 'invoice') await billingEvent(p, { type: e.type, invoice: toInvoice(obj) });
    return;
  }
  switch (e.type) {
    case 'account.updated': {
      const acct = await accountFor(p, obj.id, obj.metadata);
      if (!acct) return;
      const { before, after } = await applyConnected(p, acct.id, toConnected(obj));
      if (before.status === after.status) return;
      if (after.status === 'enabled') await notify(p, acct.id, { ic: 'card', tone: 'ok', kind: 'Payments', title: 'Stripe connected · payouts on', body: 'Guests can pay by card on your websites, payment links and point of sale.', href: '/settings/payments' });
      else if (after.status === 'restricted') {
        const need = dueWords(after.due);
        await notify(p, acct.id, { ic: 'alert', tone: 'danger', kind: 'Payments', title: 'Stripe paused payments or payouts', body: `Stripe needs ${need.length ? need.join(', ') : 'more information'}. Update it in Settings → Payments & payouts.`, href: '/settings/payments', events: ['payout'] });
      }
      return;
    }
    case 'payout.paid':
    case 'payout.failed': {
      const acct = await accountFor(p, e.account);
      if (!acct) return;
      const bank = (obj.destination && typeof obj.destination === 'object' ? obj.destination.last4 : '') || (await p.db.get<{ payments?: { bankLast4?: string } }>(P.settings(acct.id)))?.payments?.bankLast4 || '';
      const arrives = typeof obj.arrival_date === 'number' ? fmtDay(new Date(obj.arrival_date * 1000).toISOString().slice(0, 10)) : '';
      if (e.type === 'payout.paid')
        await notify(p, acct.id, { ic: 'dollar', tone: 'ok', kind: 'Payments', title: `Payout sent · ${money(obj.amount ?? 0, true)}`, body: `${bank ? `To bank ••${bank}` : 'To your bank'}${arrives ? ` · arrives ${arrives}` : ''}`, href: '/settings/payments', events: ['payout'] });
      else await notify(p, acct.id, { ic: 'alert', tone: 'danger', kind: 'Payments', title: `Payout failed · ${money(obj.amount ?? 0, true)}`, body: `${obj.failure_message ?? 'Your bank returned the payout.'} Check your bank account in Stripe.`, href: '/settings/payments', events: ['payout'] });
      return;
    }
    case 'charge.refunded': {
      const x = await orderFor(p, obj.payment_intent);
      if (!x) return;
      const res = await refundedInStripe(p, x.a, x.o, obj.payment_intent, obj.amount_refunded ?? 0);
      if (!res) return;
      const at = nowIso();
      const refunded = x.o.refunded + res.amount;
      const next: Order = { ...x.o, charges: res.charges, refunded, status: refunded >= x.o.paid ? 'refunded' : 'partial', timeline: [...x.o.timeline, { ic: 'undo', text: `Refunded ${money(res.amount, true)} in Stripe`, at, by: '' }], updatedAt: at };
      await p.db.set(P.order(x.a, x.o.id), next);
      await emit(p, x.a, 'order.refunded', { order: next, amount: res.amount });
      await refreshCustomer(p, x.a, x.o.customerId);
      await notify(p, x.a, { ic: 'xc', tone: 'danger', kind: 'Payments', title: `Refund issued in Stripe · #${x.o.id}`, body: `${money(res.amount, true)} to ${x.o.customer.name}.`, href: `/orders/${x.o.id}`, events: ['cancel'] });
      return;
    }
    case 'charge.dispute.created':
    case 'charge.dispute.closed': {
      const x = await orderFor(p, obj.payment_intent);
      if (!x) return;
      const at = nowIso();
      const opened = e.type === 'charge.dispute.created';
      const text = opened ? `Card holder disputed ${money(obj.amount ?? 0, true)}${obj.reason ? ` · ${String(obj.reason).replace(/_/g, ' ')}` : ''}. Respond in Stripe by the due date.` : `Dispute ${obj.status === 'won' ? 'won' : obj.status === 'lost' ? 'lost' : 'closed'} · ${money(obj.amount ?? 0, true)}`;
      const charges = (x.o.charges ?? []).map((ch) => (ch.id === obj.payment_intent ? { ...ch, disputed: opened || obj.status === 'lost' } : ch));
      await p.db.update(P.order(x.a, x.o.id), { charges, timeline: [...x.o.timeline, { ic: 'alert', text, at, by: '' }], updatedAt: at });
      await notify(p, x.a, { ic: 'alert', tone: opened || obj.status === 'lost' ? 'danger' : 'ok', kind: 'Payments', title: `${opened ? 'Payment disputed' : `Dispute ${obj.status === 'won' ? 'won' : 'closed'}`} · #${x.o.id}`, body: text, href: `/orders/${x.o.id}`, events: ['cancel'] });
      return;
    }
  }
}
