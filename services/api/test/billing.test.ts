/** Makana plan billing (Stripe Billing): trial, card on file, upgrades, downgrades, failed payments, coupons, HQ's MRR. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signStripePayload, testPlatform } from '@makana/platform';
import type { Account, PlanBilling } from '@makana/core';
import { createApi, runJobs, userForEmail, P } from '../src/app.ts';

const DAY = 864e5;
const GOOD = { number: '4242 4242 4242 4242', exp: '12/34', cvc: '123' };
/** Saves fine, then every charge is declined (Stripe's 4000 0000 0000 0341). */
const DECLINES = { number: '4000 0000 0000 0341', exp: '12/34', cvc: '123' };

/** A fresh platform with one account per test, so the fake Stripe's clock doesn't touch other tests. */
async function world(plan = 'growth', extra: Record<string, unknown> = {}) {
  const p = testPlatform(mkdtempSync(join(tmpdir(), 'makana-billing-')));
  const api = createApi(p, { origins: ['http://dash.test'] });
  const token = async (email: string, staff = false) => {
    const u = await userForEmail(p, email);
    if (staff) await p.db.update(P.user(u.id), { staff: true });
    return (await p.issuer.issue({ uid: u.id, email, staff })).token;
  };
  const call = async (method: string, path: string, tok: string, body?: unknown) => {
    const res = await api.request(path, { method, headers: { authorization: `Bearer ${tok}`, origin: 'http://dash.test', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: res.status, json: (await res.json()) as any };
  };
  const staff = await token('staff@makana.example', true);
  const made = await call('POST', '/v1/hq/accounts', staff, { name: 'Kai Ocean Adventures', handle: 'kai', ownerEmail: 'leilani@kai.example', ownerName: 'Leilani Kahale', invite: false, plan, ...extra });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const id = made.json.id as string;
  const owner = await token('leilani@kai.example');
  const A = `/v1/accounts/${id}`;
  const billing = async () => (await call('GET', `${A}/billing`, owner)).json;
  const record = async () => (await p.db.get<PlanBilling>(P.billing(id)))!;
  const account = async () => (await p.db.get<Account>(P.account(id)))!;
  const stripeEvent = (event: object) => {
    const payload = JSON.stringify(event);
    return api.request('/v1/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signStripePayload(payload, p.payments.webhookSecret) }, body: payload });
  };
  return { p, api, call, staff, owner, id, A, made, billing, record, account, stripeEvent, token };
}

test('a new account starts a 30-day trial with no card, shown in provisioning and Settings', async () => {
  const w = await world();
  const step = w.made.json.steps.find((s: { key: string }) => s.key === 'plan');
  assert.equal(step.state, 'done');
  assert.match(step.detail, /Growth in Stripe Billing \(sub_test_\w+\), 30-day free trial/);
  const b = await w.billing();
  assert.equal(b.plan.id, 'growth');
  assert.equal(b.billing.status, 'trialing');
  assert.equal(b.billing.amount, 14900);
  assert.equal(b.billing.card, null);
  assert.ok(Math.abs(Date.parse(b.billing.trialEnd) - Date.now() - 30 * DAY) < 60_000);
  assert.equal(b.payments.kind, 'fake');
  // The trial's $0 invoice is listed; nothing has been charged.
  assert.deepEqual(b.invoices.map((x: { total: number; status: string }) => [x.total, x.status]), [[0, 'paid']]);
  // Only the owner manages the plan.
  const admin = await w.token('kim@kai.example');
  await w.call('POST', `${w.A}/members`, w.owner, { email: 'kim@kai.example', name: 'Kim', role: 'admin' });
  assert.equal((await w.call('POST', `${w.A}/billing/card`, admin, { card: GOOD })).status, 403);
  assert.equal((await w.call('POST', `${w.A}/plan`, admin, { plan: 'pro' })).status, 403);
});

test('plan changes during the trial are immediate and free', async () => {
  const w = await world();
  assert.equal((await w.call('POST', `${w.A}/plan`, w.owner, { plan: 'pro' })).json.effective, 'now');
  assert.equal((await w.account()).plan, 'pro');
  assert.equal((await w.record()).amount, 39900);
  assert.equal((await w.call('POST', `${w.A}/plan`, w.owner, { plan: 'starter' })).json.effective, 'now', 'downgrades too, while nothing is paid');
  assert.equal((await w.account()).plan, 'starter');
  const b = await w.billing();
  assert.equal(b.invoices.length, 1, 'no charges');
  assert.equal(b.billing.status, 'trialing');
});

test('a trial that ends without a card pauses the plan; adding a card charges the first month', async () => {
  const w = await world();
  await runJobs(w.p, Date.now() + 28 * DAY);
  const notes = await w.p.db.list<{ title: string }>(P.notifications(w.id));
  assert.ok(notes.some((n) => /^Your free trial ends/.test(n.title)), 'warned 3 days ahead');
  assert.ok(w.p.mailer.sent.some((m) => m.to === 'leilani@kai.example' && /free trial ends/.test(m.subject)));
  await runJobs(w.p, Date.now() + 31 * DAY);
  assert.equal((await w.record()).status, 'paused');
  assert.ok((await w.p.db.list<{ title: string }>(P.notifications(w.id))).some((n) => n.title === 'Free trial ended · add a card'));
  // HQ sees it.
  const hq = (await w.call('GET', '/v1/hq/overview', w.staff)).json;
  assert.ok(hq.attention.some((x: { title: string }) => x.title === 'Trial ended without a card · Kai Ocean Adventures'));
  assert.equal(hq.mrr, 0);
  // A declined card can't be saved.
  assert.equal((await w.call('POST', `${w.A}/billing/card`, w.owner, { card: { ...GOOD, number: '4000 0000 0000 0002' } })).status, 402);
  const saved = await w.call('POST', `${w.A}/billing/card`, w.owner, { card: GOOD });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.status, 'active');
  assert.equal(saved.json.error, '');
  const b = await w.billing();
  assert.deepEqual(b.billing.card, { brand: 'visa', last4: '4242', expMonth: 12, expYear: 2034 });
  assert.deepEqual([b.invoices[0].total, b.invoices[0].status], [14900, 'paid']);
  assert.equal((await w.call('GET', '/v1/hq/overview', w.staff)).json.mrr, 14900);
});

test('upgrades are charged the difference now; a declined upgrade changes nothing', async () => {
  const w = await world('starter');
  await w.call('POST', `${w.A}/billing/card`, w.owner, { card: GOOD });
  await runJobs(w.p, Date.now() + 31 * DAY);
  assert.equal((await w.record()).status, 'active', 'the trial ended with a card on file');
  // Pretend the month started now, so the proration is predictable.
  const sub = (await w.record()).subscription;
  const start = new Date().toISOString();
  const end = new Date(Date.now() + 30 * DAY).toISOString();
  await w.p.db.update(`devBilling/${sub}`, { periodStart: start, periodEnd: end });
  const up = await w.call('POST', `${w.A}/plan`, w.owner, { plan: 'growth' });
  assert.equal(up.json.effective, 'now');
  assert.equal((await w.account()).plan, 'growth');
  const inv = (await w.billing()).invoices.find((x: { reason: string }) => x.reason === 'subscription_update');
  assert.ok(Math.abs(inv.total - 10000) <= 2, `about $100 for the rest of the month, got ${inv.total}`);
  // The card starts declining: the upgrade to Pro fails and the plan stays.
  await w.call('POST', `${w.A}/billing/card`, w.owner, { card: DECLINES });
  const no = await w.call('POST', `${w.A}/plan`, w.owner, { plan: 'pro' });
  assert.equal(no.status, 402);
  assert.equal((await w.account()).plan, 'growth');
  assert.equal((await w.record()).amount, 14900);
});

test('downgrades wait for the end of the paid month; choosing the current plan cancels one', async () => {
  const w = await world('pro');
  await w.call('POST', `${w.A}/billing/card`, w.owner, { card: GOOD });
  await runJobs(w.p, Date.now() + 31 * DAY);
  const periodEnd = (await w.record()).periodEnd!;
  const down = await w.call('POST', `${w.A}/plan`, w.owner, { plan: 'growth' });
  assert.equal(down.json.effective, periodEnd);
  assert.equal((await w.account()).plan, 'pro', 'Pro until the month ends');
  let b = await w.billing();
  assert.deepEqual(b.billing.pending, { plan: 'growth', at: periodEnd });
  assert.equal((await w.p.billing.getSubscription(b.billing.subscription)).amount, 14900, 'the next invoice is at the new price');
  // Changed their mind.
  await w.call('POST', `${w.A}/plan`, w.owner, { plan: 'pro' });
  b = await w.billing();
  assert.equal(b.billing.pending, null);
  assert.equal((await w.p.billing.getSubscription(b.billing.subscription)).amount, 39900);
  assert.equal(b.invoices.filter((x: { reason: string }) => x.reason === 'subscription_update').length, 0, 'no charge or credit either way');
  // Downgrade again, and let the month end.
  await w.call('POST', `${w.A}/plan`, w.owner, { plan: 'growth' });
  await runJobs(w.p, Date.parse(periodEnd) + 60_000);
  assert.equal((await w.account()).plan, 'growth');
  b = await w.billing();
  assert.equal(b.billing.pending, null);
  assert.deepEqual([b.invoices[0].total, b.invoices[0].status], [14900, 'paid']);
  const log = await w.p.db.list<{ what: string }>(P.audits(w.id));
  assert.ok(log.some((x) => /Plan changed to Growth .* \(scheduled downgrade\)/.test(x.what)));
});

test('failed payments: retries, notices, paying with a new card, and the subscription ending', async () => {
  const w = await world();
  await w.call('POST', `${w.A}/billing/card`, w.owner, { card: DECLINES });
  const t0 = Date.now() + 31 * DAY;
  await runJobs(w.p, t0);
  let b = await w.billing();
  assert.equal(b.billing.status, 'past_due');
  assert.ok(b.billing.failingSince);
  assert.deepEqual([b.invoices[0].total, b.invoices[0].status, b.invoices[0].attempts], [14900, 'open', 1]);
  assert.ok((await w.p.db.list<{ title: string }>(P.notifications(w.id))).some((n) => n.title === 'Makana payment failed · $149.00'));
  assert.equal(w.p.mailer.sent.filter((m) => /Makana payment failed/.test(m.subject)).length, 1);
  const hq = (await w.call('GET', '/v1/hq/overview', w.staff)).json;
  assert.ok(hq.attention.some((x: { title: string }) => x.title === 'Plan payment failing · Kai Ocean Adventures'));
  // Stripe retries in 3 days: still declined, shown but not emailed again.
  await runJobs(w.p, t0 + 3 * DAY + 60_000);
  b = await w.billing();
  assert.equal(b.invoices[0].attempts, 2);
  assert.equal(w.p.mailer.sent.filter((m) => /Makana payment failed/.test(m.subject)).length, 1);
  // "Pay now" with the same card fails; a new card pays the open invoice.
  assert.equal((await w.call('POST', `${w.A}/billing/pay`, w.owner)).status, 402);
  const fixed = await w.call('POST', `${w.A}/billing/card`, w.owner, { card: GOOD });
  assert.equal(fixed.json.status, 'active');
  b = await w.billing();
  assert.equal(b.billing.failingSince, null);
  assert.equal(b.invoices[0].status, 'paid');

  // A second account whose card never works: after the last retry the subscription ends.
  const v = await world();
  await v.call('POST', `${v.A}/billing/card`, v.owner, { card: DECLINES });
  let t = Date.now() + 31 * DAY;
  await runJobs(v.p, t);
  for (let i = 0; i < 4; i++) await runJobs(v.p, (t += 3 * DAY + 60_000));
  assert.equal((await v.record()).status, 'canceled');
  assert.ok(v.p.mailer.sent.some((m) => /Makana subscription ended/.test(m.subject)));
  // Starting again needs a working card and has no second trial.
  await v.call('POST', `${v.A}/billing/card`, v.owner, { card: GOOD });
  const again = await v.call('POST', `${v.A}/billing/start`, v.owner);
  assert.equal(again.json.status, 'active');
  assert.equal((await v.billing()).invoices[0].total, 14900);
});

test('coupons: staff create them; on a trial they wait for the first paid invoice; MRR counts them', async () => {
  const w = await world();
  const made = await w.call('POST', '/v1/hq/coupons', w.staff, { id: 'launch50', name: 'Launch offer', percentOff: 50, months: 3 });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.equal(made.json.id, 'LAUNCH50');
  assert.equal((await w.call('POST', '/v1/hq/coupons', w.staff, { id: 'LAUNCH50', name: 'Again', percentOff: 10, months: 1 })).status, 409);
  const put = await w.call('PATCH', `/v1/hq/accounts/${w.id}`, w.staff, { coupon: 'launch50', note: 'Signed at the trade show' });
  assert.equal(put.status, 200, JSON.stringify(put.json));
  assert.deepEqual(put.json.billing.coupon, { id: 'LAUNCH50', name: 'Launch offer', percentOff: 50, months: 3, waits: true, until: null });
  await w.call('POST', `${w.A}/billing/card`, w.owner, { card: GOOD });
  await runJobs(w.p, Date.now() + 28 * DAY);
  const on = (await w.record()).coupon!;
  assert.equal(on.waits, false, 'put on 3 days before the trial ends');
  assert.ok(on.until);
  await runJobs(w.p, Date.now() + 31 * DAY);
  const b = await w.billing();
  assert.deepEqual([b.invoices[0].total, b.invoices[0].status], [7450, 'paid']);
  const plans = (await w.call('GET', '/v1/hq/plans', w.staff)).json;
  assert.equal(plans.trialDays, 30);
  assert.equal(plans.plans.find((x: { id: string }) => x.id === 'growth').mrr, 7450);
  assert.deepEqual(plans.coupons.map((x: { id: string; accounts: number }) => [x.id, x.accounts]), [['LAUNCH50', 1]]);
  assert.equal((await w.call('DELETE', '/v1/hq/coupons/LAUNCH50', w.staff)).status, 200);
  assert.equal((await w.call('GET', '/v1/hq/plans', w.staff)).json.coupons.length, 0);

  // "Waive the first month" when creating an account.
  const v = await world('starter', { waiveFirstMonth: true });
  assert.match(v.made.json.steps.find((s: { key: string }) => s.key === 'plan').detail, /then the first month free/);
  await v.call('POST', `${v.A}/billing/card`, v.owner, { card: GOOD });
  await runJobs(v.p, Date.now() + 28 * DAY);
  await runJobs(v.p, Date.now() + 31 * DAY);
  assert.deepEqual(((await v.billing()).invoices[0] as { total: number }).total, 0);
});

test('HQ Plans & fees: create and change plans, fee rules, each in the audit log', async () => {
  const w = await world('growth');
  const log = async () => ((await w.call('GET', '/v1/hq/audit', w.staff)).json as { what: string }[]).map((x) => x.what);
  const enterprise = { id: 'enterprise', name: 'Enterprise', monthly: 79900, feePct: 0.8, feeFixed: 0, sites: 1000, seats: 1000, features: ['Unlimited websites', 'Unlimited seats', 'Priority support'] };
  const made = await w.call('PUT', '/v1/hq/plans/enterprise', w.staff, enterprise);
  assert.equal(made.status, 201, JSON.stringify(made.json));
  // Same name, different id: refused.
  assert.equal((await w.call('PUT', '/v1/hq/plans/enterprise-2', w.staff, { ...enterprise, id: 'enterprise-2', name: 'enterprise' })).status, 409);
  const growth = (await w.call('GET', '/v1/hq/plans', w.staff)).json.plans.find((x: { id: string }) => x.id === 'growth');
  const changed = await w.call('PUT', '/v1/hq/plans/growth', w.staff, { ...growth, monthly: 16900, feePct: 1.4 });
  assert.equal(changed.status, 200, JSON.stringify(changed.json));
  const got = (await w.call('GET', '/v1/hq/plans', w.staff)).json;
  assert.deepEqual(got.plans.map((x: { id: string }) => x.id), ['starter', 'growth', 'pro', 'enterprise']);
  assert.equal(got.plans[1].accounts, 1);
  assert.deepEqual(got.rules, { resale: true, refundFee: true, minFee: false });
  assert.equal(got.minFee, 50);
  // The new fee applies to the account at once.
  assert.equal((await w.billing()).plan.feePct, 1.4);
  assert.equal((await w.call('PUT', '/v1/hq/fee-rules', w.staff, { resale: true, refundFee: false, minFee: true })).status, 200);
  assert.deepEqual((await w.call('GET', '/v1/hq/plans', w.staff)).json.rules, { resale: true, refundFee: false, minFee: true });
  const lines = await log();
  for (const x of ['Created plan Enterprise · $799 a month · 0.8% per booking', 'Changed plan Growth · $149 → $169 a month · fee 1.5% → 1.4%', 'Fee rule · Refund platform fee with full refunds off', 'Fee rule · Minimum fee per booking ($0.50) on']) assert.ok(lines.includes(x), `${x}\n${lines.join('\n')}`);
  // Only staff.
  assert.equal((await w.call('PUT', '/v1/hq/fee-rules', w.owner, { resale: false, refundFee: false, minFee: false })).status, 403);
});

test('HQ changes plans now (prorated) or at renewal', async () => {
  const w = await world('growth');
  await w.call('POST', `${w.A}/billing/card`, w.owner, { card: GOOD });
  await runJobs(w.p, Date.now() + 31 * DAY);
  const r = await w.call('PATCH', `/v1/hq/accounts/${w.id}`, w.staff, { plan: 'starter', when: 'renewal' });
  assert.equal(r.json.plan, 'growth');
  assert.equal(r.json.billing.pending.plan, 'starter');
  const now = await w.call('PATCH', `/v1/hq/accounts/${w.id}`, w.staff, { plan: 'pro', when: 'now' });
  assert.equal(now.json.plan, 'pro');
  assert.equal(now.json.billing.pending, null);
  const audit = (await w.call('GET', '/v1/hq/audit', w.staff)).json as { what: string }[];
  assert.ok(audit.some((x) => x.what === 'Changed plan growth → pro · Kai Ocean Adventures'));
});

test('Stripe’s events keep the copy in step (2025 API shapes)', async () => {
  const w = await world();
  const b = await w.record();
  const now = Math.floor(Date.now() / 1000);
  const sub = { object: 'subscription', id: b.subscription, customer: b.customer, status: 'past_due', cancel_at_period_end: false, trial_end: null, items: { data: [{ id: 'si_1', current_period_start: now, current_period_end: now + 30 * 86400, price: { id: 'price_x', unit_amount: 14900, product: 'makana-plan-growth' } }] } };
  assert.equal((await w.stripeEvent({ id: 'evt_sub_1', type: 'customer.subscription.updated', created: now, data: { object: sub } })).status, 200);
  assert.equal((await w.record()).status, 'past_due');
  // An older event delivered late doesn't undo it.
  await w.stripeEvent({ id: 'evt_sub_0', type: 'customer.subscription.updated', created: now - 60, data: { object: { ...sub, status: 'active' } } });
  assert.equal((await w.record()).status, 'past_due');
  const inv = { object: 'invoice', id: 'in_live_1', number: 'ABCD-0002', customer: b.customer, parent: { subscription_details: { subscription: b.subscription } }, status: 'open', total: 14900, amount_paid: 0, amount_remaining: 14900, attempt_count: 1, next_payment_attempt: now + 3 * 86400, billing_reason: 'subscription_cycle', created: now, hosted_invoice_url: 'https://invoice.stripe.com/i/x', invoice_pdf: 'https://pay.stripe.com/invoice/x/pdf', lines: { data: [{ amount: 14900, period: { start: now, end: now + 30 * 86400 } }] } };
  assert.equal((await w.stripeEvent({ id: 'evt_inv_1', type: 'invoice.payment_failed', data: { object: inv } })).status, 200);
  const view = await w.billing();
  const row = view.invoices.find((x: { id: string }) => x.id === 'in_live_1');
  assert.deepEqual([row.number, row.status, row.remaining, row.url], ['ABCD-0002', 'open', 14900, 'https://invoice.stripe.com/i/x']);
  assert.ok(view.billing.failingSince);
  // Paid later in Stripe.
  await w.stripeEvent({ id: 'evt_inv_2', type: 'invoice.paid', data: { object: { ...inv, status: 'paid', amount_paid: 14900, amount_remaining: 0 } } });
  assert.equal((await w.record()).failingSince, null);
  assert.ok((await w.p.db.list<{ title: string }>(P.notifications(w.id))).some((n) => n.title === 'Makana payment received · $149.00'));
  // Events for customers that aren't Makana accounts, and Connect events, are ignored.
  assert.equal((await w.stripeEvent({ id: 'evt_x', type: 'invoice.paid', data: { object: { ...inv, customer: 'cus_other' } } })).status, 200);
  assert.equal((await w.stripeEvent({ id: 'evt_y', type: 'invoice.paid', account: 'acct_1', data: { object: { ...inv, id: 'in_connect' } } })).status, 200);
  assert.equal(await w.p.db.get(P.invoice(w.id, 'in_connect')), null);
});
