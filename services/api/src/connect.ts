/**
 * Stripe Connect: how money moves between guests, businesses and Makana.
 *
 * - Each business has a Stripe Express connected account (`settings.payments.accountId`), created by HQ provisioning
 *   or the first time the owner presses "Connect with Stripe", and finished in Stripe's own onboarding.
 * - A direct sale is a destination charge on Makana's platform account: the money goes to the business, less
 *   Makana's fee for its plan (an application fee). The business is the merchant of record (`on_behalf_of`).
 * - A resale, where the tour belongs to a supplier that's on Makana, can't be one destination charge. The charge
 *   stays on Makana (separate charges and transfers): a transfer pays the supplier their net, another pays the seller
 *   the rest less Makana's fee. Refunds reverse the transfers in proportion.
 * - Stripe's events (`routes/stripe.ts`) keep the account status, payouts, refunds and disputes in step.
 *
 * Locally the same code runs against FakePayments, which accepts test cards and records every call.
 */
import { AccountSettings, money, newId, nowIso, type Account, type Order, type Partner, type Plan, type Tour } from '@makana/core';
import { HttpError, P } from './lib.ts';
import type { ConnectedAccount, Platform } from '@makana/platform';

export type OrderCharge = Order['charges'][number];
type Transfer = OrderCharge['transfers'][number];

/* ---------- plans and fee rules ---------- */

export const DEFAULT_PLANS: Plan[] = [
  { id: 'starter', name: 'Starter', monthly: 4900, feePct: 2, feeFixed: 0, sites: 1, seats: 3, features: ['1 website', '3 team seats', 'Email support'], accounts: 0 },
  { id: 'growth', name: 'Growth', monthly: 14900, feePct: 1.5, feeFixed: 0, sites: 5, seats: 10, features: ['5 websites', '10 team seats', 'Resale network', 'Text messages'], accounts: 0 },
  { id: 'pro', name: 'Pro', monthly: 39900, feePct: 1, feeFixed: 0, sites: 1000, seats: 1000, features: ['Unlimited websites', 'Unlimited seats', 'API and webhooks', 'Priority support'], accounts: 0 }
];
export async function plansOf(p: Platform): Promise<Plan[]> {
  const list = await p.db.list<Plan>(P.plans());
  return list.length ? list.sort((a, b) => a.monthly - b.monthly) : DEFAULT_PLANS;
}
export async function planOf(p: Platform, acct: Pick<Account, 'plan'>): Promise<Plan> {
  const plans = await plansOf(p);
  return plans.find((x) => x.id === acct.plan) ?? plans[0]!;
}

/** HQ → Plans & fees → Fee rules. */
export interface FeeRules {
  /** Charge the platform fee on resale sales (taken once, from the seller's side). */
  resale: boolean;
  /** Give the fee back when an order is refunded in full. */
  refundFee: boolean;
  /** At least MIN_FEE per booking. */
  minFee: boolean;
}
export const MIN_FEE = 50;
export async function feeRules(p: Platform): Promise<FeeRules> {
  return { resale: true, refundFee: true, minFee: false, ...((await p.db.get<Partial<FeeRules>>('hqConfig/fees')) ?? {}) };
}
/**
 * Makana's fee on one charge: the plan's percent of the amount, plus its fixed fee on an order's first charge, at
 * least 50¢ a booking when that rule is on, and never more than the charge.
 */
export function feeFor(plan: Pick<Plan, 'feePct' | 'feeFixed'>, rules: FeeRules, amount: number, bookings: number, first: boolean) {
  let fee = Math.round((amount * plan.feePct) / 100) + (first ? plan.feeFixed : 0);
  if (rules.minFee && first) fee = Math.max(fee, MIN_FEE * Math.max(1, bookings));
  return Math.max(0, Math.min(fee, amount));
}

/* ---------- charging ---------- */

async function settingsOf(p: Platform, a: string) {
  return AccountSettings.parse((await p.db.get(P.settings(a))) ?? {});
}

/** What a charge pays for: the order's lines (tour and line total) and the order's total. */
export interface ChargeScope {
  lines: { tourId: string; total: number }[];
  total: number;
  /** Already paid on the order (an earlier deposit, gift cards). */
  paidBefore: number;
  /** Charges already on the order, so a balance payment pays suppliers only what's left. */
  charges?: OrderCharge[];
}
export interface CardCharge {
  amount: number;
  description: string;
  card?: { number: string; exp: string; cvc: string; zip?: string };
  paymentMethod?: string;
  /** A PaymentIntent the guest authenticated with 3D Secure. */
  paymentIntent?: string;
  /** Staff typed the card in (phone sales). */
  moto?: boolean;
  scope: ChargeScope;
}

/**
 * Suppliers on Makana that get part of this order: each resold tour whose supplier partner is linked to a Makana
 * account with Stripe on. Their share is the line total less the commission the seller earns.
 */
async function supplierShares(p: Platform, a: string, scope: ChargeScope) {
  const resold = scope.lines.length ? (await p.db.getMany<Tour>([...new Set(scope.lines.map((l) => l.tourId))].map((id) => P.tour(a, id)))).filter((t): t is Tour => !!t && t.source === 'resale') : [];
  if (!resold.length) return [];
  const partners = (await p.db.list<Partner>(P.partners(a))).filter((x) => x.kind === 'supplier' && x.accountId && x.status === 'active');
  const shares = new Map<string, { to: string; name: string; net: number }>();
  for (const l of scope.lines) {
    const t = resold.find((x) => x.id === l.tourId);
    const sup = t && partners.find((x) => x.name === t.resale.supplier);
    if (!t || !sup) continue;
    const st = await settingsOf(p, sup.accountId);
    if (st.payments.status !== 'enabled' || !st.payments.accountId) continue;
    const cur = shares.get(st.payments.accountId) ?? { to: st.payments.accountId, name: sup.name, net: 0 };
    cur.net += Math.round(l.total * (1 - t.resale.earn / 100));
    shares.set(cur.to, cur);
  }
  return [...shares.values()];
}

/**
 * Charges a card for an order. A direct sale is a destination charge with Makana's fee; an order with resold tours
 * from suppliers on Makana is charged on the platform with transfers planned for each side. Returns the charge and
 * the record to keep on the order; `settleTransfers` sends the transfers once the order is saved.
 */
export async function chargeCard(p: Platform, a: string, x: CardCharge): Promise<{ id: string; brand: string; last4: string; record: OrderCharge }> {
  const [settings, acct, rules] = await Promise.all([settingsOf(p, a), p.db.get<Account>(P.account(a)), feeRules(p)]);
  if (p.payments.kind === 'stripe' && (settings.payments.status !== 'enabled' || !settings.payments.accountId)) throw new HttpError(402, 'Connect Stripe in Settings → Payments & payouts before taking cards');
  const plan = await planOf(p, acct ?? { plan: 'starter' });
  const seller = settings.payments.accountId;
  const first = !x.scope.charges?.length && x.scope.paidBefore === 0;
  const suppliers = await supplierShares(p, a, x.scope);
  const split = suppliers.length > 0 && !!seller;
  const fee = split && !rules.resale ? 0 : feeFor(plan, rules, x.amount, x.scope.lines.length, first);
  const base = { currency: 'USD', description: x.description, card: x.card, paymentMethod: x.paymentMethod, paymentIntent: x.paymentIntent, moto: x.moto, metadata: { account: a } };
  if (!split) {
    const ch = await p.payments.charge({ ...base, amount: x.amount, destination: seller || undefined, fee: seller ? fee : undefined });
    return { ...ch, record: { id: ch.id, charge: ch.charge, kind: 'destination', amount: x.amount, fee: seller ? fee : 0, refunded: 0, account: seller, transfers: [], disputed: false, at: nowIso() } };
  }
  // Each supplier is paid in step with what the guest has paid so far, less what earlier charges already sent them.
  const paidAfter = Math.min(x.scope.total, x.scope.paidBefore + x.amount);
  const sent = (to: string) => (x.scope.charges ?? []).flatMap((c) => c.transfers).filter((t) => t.to === to).reduce((s, t) => s + t.amount, 0);
  let room = x.amount - fee;
  const transfers: Transfer[] = [];
  for (const s of suppliers) {
    const due = Math.max(0, Math.min(room, Math.round((s.net * paidAfter) / Math.max(1, x.scope.total)) - sent(s.to)));
    if (!due) continue;
    transfers.push({ id: '', to: s.to, name: s.name, role: 'supplier', amount: due, reversed: 0, error: '' });
    room -= due;
  }
  if (room > 0) transfers.push({ id: '', to: seller, name: acct?.name ?? 'Seller', role: 'seller', amount: room, reversed: 0, error: '' });
  const group = `grp_${a}_${newId(10)}`;
  const ch = await p.payments.charge({ ...base, amount: x.amount, transferGroup: group, onBehalfOf: seller });
  return { ...ch, record: { id: ch.id, charge: ch.charge, kind: 'split', amount: x.amount, fee, refunded: 0, account: '', transfers, disputed: false, at: nowIso() } };
}

/** Where a payment belongs, for Stripe's events. */
export const paymentRef = (pi: string) => `stripePayments/${pi}`;
/** Which Makana account a connected account belongs to. */
export const connectedRef = (acct: string) => `stripeAccounts/${acct}`;
/** Orders with transfers still to send, for the job runner. */
export const pendingTransferRef = (a: string, orderId: string) => `stripePendingTransfers/${a}_${orderId}`;

/**
 * Sends the order's planned transfers that haven't gone through. A failure (say the supplier's account is
 * restricted) is noted on the order and left for the job runner to retry; the guest's payment stands either way.
 */
export async function settleTransfers(p: Platform, a: string, orderId: string): Promise<Order | null> {
  const o = await p.db.get<Order>(P.order(a, orderId));
  if (!o) return null;
  for (const c of o.charges ?? []) await p.db.set(paymentRef(c.id), { accountId: a, orderId });
  let changed = false;
  let pending = false;
  const at = nowIso();
  const timeline = [...o.timeline];
  const charges: OrderCharge[] = [];
  for (const c of o.charges ?? []) {
    const transfers: Transfer[] = [];
    for (const t of c.transfers) {
      const amount = t.amount - t.reversed;
      if (t.id || amount <= 0) {
        transfers.push(t);
        continue;
      }
      try {
        const tr = await p.payments.transfer({ amount, destination: t.to, sourceCharge: c.charge, group: `order_${a}_${orderId}`, description: `Order #${orderId} · ${t.role === 'supplier' ? 'supplier net' : 'seller share'}` });
        transfers.push({ ...t, id: tr.id, error: '' });
        if (t.role === 'supplier') timeline.push({ ic: 'share', text: `${money(amount, true)} paid to ${t.name} through Stripe`, at, by: '' });
      } catch (e) {
        const error = (e as Error).message;
        if (error !== t.error) timeline.push({ ic: 'alert', text: `Payment to ${t.name} didn’t go through: ${error} Makana retries it.`, at, by: '' });
        transfers.push({ ...t, error });
        pending = true;
      }
      changed = true;
    }
    charges.push({ ...c, transfers });
  }
  if (pending) await p.db.set(pendingTransferRef(a, orderId), { accountId: a, orderId, at });
  else await p.db.delete(pendingTransferRef(a, orderId)).catch(() => undefined);
  if (!changed) return o;
  const next = { ...o, charges, timeline, updatedAt: at };
  await p.db.update(P.order(a, orderId), { charges, timeline, updatedAt: at });
  return next;
}

/** Retries transfers that failed. Run by the job runner. */
export async function retryTransfers(p: Platform) {
  let n = 0;
  for (const x of await p.db.list<{ accountId: string; orderId: string }>('stripePendingTransfers')) {
    await settleTransfers(p, x.accountId, x.orderId).catch((e) => console.error(`transfers: ${x.accountId}/${x.orderId}:`, (e as Error).message));
    n++;
  }
  return n;
}

/* ---------- refunds ---------- */

/**
 * Takes back the transfers of a split charge for `part` of it refunded. Suppliers give back their share in
 * proportion. The seller gives back the rest, so Makana keeps its fee, unless `allFee` (a full refund with the
 * "refund platform fee" rule), when the seller's whole transfer comes back and Makana's fee is refunded too.
 * Transfers not sent yet are reduced instead.
 */
async function reverseFor(p: Platform, c: OrderCharge, part: number, allFee: boolean): Promise<Transfer[]> {
  const whole = c.refunded + part >= c.amount;
  let left = part;
  const out: Transfer[] = [];
  for (const t of [...c.transfers].sort((x, y) => (x.role === y.role ? 0 : x.role === 'supplier' ? -1 : 1))) {
    const open = t.amount - t.reversed;
    let back = t.role === 'supplier' ? (whole ? open : Math.min(open, Math.round((t.amount * part) / c.amount))) : whole && allFee ? open : Math.min(open, Math.max(0, left));
    back = Math.max(0, Math.min(back, open));
    left -= back;
    if (back > 0 && t.id) await p.payments.reverseTransfer({ transfer: t.id, amount: back });
    out.push({ ...t, reversed: t.reversed + back });
  }
  return c.transfers.map((t) => out.find((x) => x.to === t.to && x.role === t.role) ?? t);
}

/**
 * Refunds `amount` of what the order's cards paid, newest charge first. Destination charges take the money back
 * from the business (`reverse_transfer`); Makana's fee comes back only when the order is refunded in full and the
 * fee rule says so. Returns the order's charges as they are now.
 */
export async function refundCharges(p: Platform, a: string, o: Order, amount: number, full: boolean): Promise<OrderCharge[]> {
  const rules = await feeRules(p);
  const charges = [...(o.charges ?? [])];
  let left = amount;
  for (let i = charges.length - 1; i >= 0 && left > 0; i--) {
    const c = charges[i]!;
    const part = Math.min(left, c.amount - c.refunded);
    if (part <= 0) continue;
    if (c.kind === 'destination') await p.payments.refund({ payment: c.id, amount: part, reverseTransfer: !!c.account, refundFee: !!c.account && full && rules.refundFee });
    else await p.payments.refund({ payment: c.id, amount: part });
    const transfers = c.kind === 'split' ? await reverseFor(p, c, part, full && rules.refundFee) : c.transfers;
    charges[i] = { ...c, refunded: c.refunded + part, transfers };
    left -= part;
  }
  // Orders paid before charges were recorded: refund the last payment as it is.
  if (left > 0 && o.paymentId && !charges.some((c) => c.id === o.paymentId)) await p.payments.refund({ payment: o.paymentId, amount: left });
  return charges;
}

/** A refund made in Stripe's dashboard: records it on the charge and reverses the transfers to match. */
export async function refundedInStripe(p: Platform, a: string, o: Order, pi: string, totalRefunded: number) {
  const charges = [...(o.charges ?? [])];
  const i = charges.findIndex((c) => c.id === pi);
  const c = charges[i];
  if (!c || totalRefunded <= c.refunded) return null;
  const part = Math.min(totalRefunded, c.amount) - c.refunded;
  const transfers = c.kind === 'split' ? await reverseFor(p, c, part, false) : c.transfers;
  charges[i] = { ...c, refunded: c.refunded + part, transfers };
  return { charges, amount: part };
}

/* ---------- connected accounts ---------- */

/** The dashboard pages Stripe sends the owner back to. */
export const onboardingUrls = (p: Platform, a: string) => ({
  returnUrl: `${p.config.dashboardUrl}/a/${a}/settings/payments?stripe=return`,
  refreshUrl: `${p.config.dashboardUrl}/a/${a}/settings/payments?stripe=refresh`
});

/** The account's Express connected account, created if it has none yet. */
export async function ensureConnected(p: Platform, acct: Pick<Account, 'id' | 'name'> & { contactEmail?: string }): Promise<string> {
  const s = await settingsOf(p, acct.id);
  if (s.payments.accountId) return s.payments.accountId;
  const { id } = await p.payments.createAccount({ business: acct.name, email: acct.contactEmail ?? '', account: acct.id });
  // Read again so a change made meanwhile isn't lost.
  const cur = await settingsOf(p, acct.id);
  await p.db.set(P.settings(acct.id), { ...cur, payments: { ...cur.payments, accountId: id, status: cur.payments.status === 'not-connected' ? 'pending' : cur.payments.status } });
  await p.db.set(connectedRef(id), { accountId: acct.id });
  return id;
}

/** A fresh link into Stripe's onboarding for the account. */
export async function onboardingLink(p: Platform, acct: Pick<Account, 'id' | 'name'> & { contactEmail?: string }) {
  const id = await ensureConnected(p, acct);
  return p.payments.accountLink({ account: id, ...onboardingUrls(p, acct.id) });
}

/** Saves what Stripe says about a connected account. Returns the payment settings before and after. */
export async function applyConnected(p: Platform, a: string, info: ConnectedAccount) {
  const s = await settingsOf(p, a);
  const before = s.payments;
  if (before.accountId && before.accountId !== info.id) return { before, after: before };
  const after: AccountSettings['payments'] = {
    ...before,
    accountId: info.id,
    status: info.status,
    connectedAt: info.status === 'enabled' && !before.connectedAt ? nowIso() : before.connectedAt,
    bankLast4: info.bankLast4 || before.bankLast4,
    payoutSchedule: info.payoutSchedule || before.payoutSchedule,
    due: info.due,
    disabledReason: info.disabledReason
  };
  await p.db.set(P.settings(a), { ...s, payments: after });
  return { before, after };
}

/** Plain words for Stripe's requirement keys, for the dashboard and alerts. */
export function dueWords(due: string[]) {
  const words = due.map((k) =>
    /verification\.document|verification\.additional_document/.test(k) ? 'an identity document'
    : /external_account/.test(k) ? 'a bank account for payouts'
    : /tos_acceptance/.test(k) ? 'accepting Stripe’s terms'
    : /\.ssn|id_number/.test(k) ? 'a tax ID'
    : /business_profile/.test(k) ? 'business details'
    : /dob|address|first_name|last_name|phone|email/.test(k) ? 'personal details'
    : 'more information'
  );
  return [...new Set(words)];
}
