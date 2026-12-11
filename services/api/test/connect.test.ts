/** Stripe Connect: onboarding, Makana's fee, resale transfers, refunds, 3D Secure and Stripe's events. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signStripePayload, testPlatform } from '@makana/platform';
import { addDays, dayIn, dowOf, sampleTours, type Order } from '@makana/core';
import { createApi, runJobs, userForEmail, P } from '../src/app.ts';
import { feeFor } from '../src/connect.ts';

const p = testPlatform(mkdtempSync(join(tmpdir(), 'makana-connect-')));
const api = createApi(p, { origins: ['http://dash.test'] });
const CARD = { number: '4242 4242 4242 4242', exp: '12/34', cvc: '123' };
// A day both sample tours run (the manta snorkel skips Tuesdays).
let DAY = addDays(dayIn('Pacific/Honolulu'), 3);
while (dowOf(DAY) === 2) DAY = addDays(DAY, 1);

let staff = '';
let owner = '';
let A = '';
let acctId = '';
let supplierId = '';
let turtle = '';
let manta = '';

async function token(email: string, isStaff = false) {
  const u = await userForEmail(p, email);
  if (isStaff) await p.db.update(P.user(u.id), { staff: true });
  return (await p.issuer.issue({ uid: u.id, email, staff: isStaff })).token;
}
async function call(method: string, path: string, tok: string, body?: unknown) {
  const res = await api.request(path, { method, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), origin: 'http://dash.test', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json: any = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* html */
  }
  return { status: res.status, json };
}
async function stripeEvent(event: object, secret = p.payments.webhookSecret) {
  const payload = JSON.stringify(event);
  return api.request('/v1/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signStripePayload(payload, secret) }, body: payload });
}
async function addTour(slug: string) {
  const t = sampleTours('http://content.test').find((x) => x.slug === slug)!;
  const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = t;
  const made = await call('POST', `${A}/tours`, owner, { ...rest, categoryIds: [], rules: [], closures: [], addons: [], bookingRules: { ...rest.bookingRules, minRun: { on: false, guests: 4, hours: 24 } } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  return made.json.id as string;
}
const order = async (id: string) => (await p.db.get<Order>(P.order(acctId, id)))!;

before(async () => {
  staff = await token('staff@makana.example', true);
  const acct = await call('POST', '/v1/hq/accounts', staff, { name: 'Kai Ocean Adventures', handle: 'kai', ownerEmail: 'leilani@kai.example', ownerName: 'Leilani Kahale', invite: false });
  assert.equal(acct.status, 201, JSON.stringify(acct.json));
  acctId = acct.json.id;
  A = `/v1/accounts/${acctId}`;
  owner = await token('leilani@kai.example');
  turtle = await addTour('turtle-canyon-snorkel');
  manta = await addTour('manta-ray-night-snorkel-kona');
  const sup = await call('POST', '/v1/hq/accounts', staff, { name: 'Kona Reef Co.', handle: 'kona-reef', ownerEmail: 'tess@konareef.example', ownerName: 'Tess Hartley', invite: false });
  supplierId = sup.json.id;
});

test('onboarding: provisioning makes the Express account; the owner finishes it in Stripe and comes back', async () => {
  const before = (await call('GET', `${A}/settings`, owner)).json.settings.payments;
  assert.equal(before.status, 'pending');
  assert.match(before.accountId, /^acct_test_/);
  assert.deepEqual(await p.db.get(`stripeAccounts/${before.accountId}`), { accountId: acctId });
  const sales = await token('tina@kai.example');
  assert.equal((await call('POST', `${A}/members`, owner, { email: 'tina@kai.example', name: 'Tina', role: 'sales' })).status, 201);
  assert.equal((await call('POST', `${A}/payments/connect`, sales)).status, 403);
  const link = await call('POST', `${A}/payments/connect`, owner);
  assert.equal(link.json.url, `http://dash.test/a/${acctId}/settings/payments?stripe=return`);
  const synced = (await call('POST', `${A}/payments/sync`, owner)).json;
  assert.equal(synced.status, 'enabled');
  assert.equal(synced.accountId, before.accountId, 'the same Express account, not a new one');
  assert.ok(synced.connectedAt);
  assert.equal(synced.bankLast4, '4021');
  assert.match((await call('POST', `${A}/payments/dashboard`, owner)).json.url, /connect\.stripe\.com/);
  // The supplier connects too.
  const supOwner = await token('tess@konareef.example');
  await call('POST', `/v1/accounts/${supplierId}/payments/connect`, supOwner);
  assert.equal((await call('POST', `/v1/accounts/${supplierId}/payments/sync`, supOwner)).json.status, 'enabled');
});

test('Makana’s fee: the plan’s percent, the fixed fee once, the 50¢ minimum when that rule is on', () => {
  const rules = { resale: true, refundFee: true, minFee: false };
  assert.equal(feeFor({ feePct: 2, feeFixed: 0 }, rules, 10000, 1, true), 200);
  assert.equal(feeFor({ feePct: 1.5, feeFixed: 30 }, rules, 10000, 1, true), 180);
  assert.equal(feeFor({ feePct: 1.5, feeFixed: 30 }, rules, 10000, 1, false), 150, 'the fixed fee only on an order’s first charge');
  assert.equal(feeFor({ feePct: 1, feeFixed: 0 }, { ...rules, minFee: true }, 2000, 2, true), 100);
  assert.equal(feeFor({ feePct: 50, feeFixed: 900 }, rules, 1000, 1, true), 1000, 'never more than the charge');
});

test('a direct sale is a destination charge with the fee; refunds take it back from the business', async () => {
  const seller = (await call('GET', `${A}/settings`, owner)).json.settings.payments.accountId;
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Maya Thompson', email: 'maya@example.com' }, lines: [{ tourId: turtle, date: DAY, time: '08:00', tickets: { adult: 2 } }], pay: 'card', card: CARD });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const o = r.json.order as Order;
  const ch = p.payments.charges.at(-1)!;
  assert.equal(ch.destination, seller);
  assert.equal(ch.fee, Math.round(o.totals.total * 0.02), 'Starter plan: 2%');
  assert.equal(ch.moto, true);
  assert.equal(ch.metadata?.account, acctId);
  assert.equal(o.charges.length, 1);
  assert.equal(o.charges[0]!.kind, 'destination');
  assert.equal(o.charges[0]!.fee, ch.fee);
  assert.deepEqual(await p.db.get(`stripePayments/${ch.id}`), { accountId: acctId, orderId: o.id });

  await call('POST', `${A}/orders/${o.id}/refund`, owner, { amount: 1000, reason: 'Goodwill', bookingIds: [], release: false, notify: false });
  assert.deepEqual(p.payments.refunds.at(-1), { payment: ch.id, amount: 1000, reverseTransfer: true, refundFee: false, id: p.payments.refunds.at(-1)!.id });
  await call('POST', `${A}/orders/${o.id}/refund`, owner, { amount: o.totals.total - 1000, reason: 'Weather', bookingIds: [], release: false, notify: false });
  assert.equal(p.payments.refunds.at(-1)!.refundFee, true, 'a full refund gives Makana’s fee back (fee rule)');
  assert.equal((await order(o.id)).charges[0]!.refunded, o.totals.total);
});

test('resale: the supplier on Makana is paid its net by transfer, the seller the rest less the fee', async () => {
  const partner = await call('POST', `${A}/partners`, owner, { kind: 'supplier', name: 'Kona Reef Co.', commission: 20, status: 'active', accountId: 'acct_hijack' });
  assert.equal(partner.json.accountId, '', 'an account can’t point a partner at another Makana account');
  await p.db.update(P.partner(acctId, partner.json.id), { accountId: supplierId });
  const supStripe = (await call('GET', `/v1/accounts/${supplierId}/settings`, await token('tess@konareef.example'))).json.settings.payments.accountId;
  const seller = (await call('GET', `${A}/settings`, owner)).json.settings.payments.accountId;
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Sam Lee', email: 'sam@example.com' }, lines: [{ tourId: manta, date: DAY, time: '18:30', tickets: { adult: 2 } }], pay: 'card', card: CARD });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const o = await order(r.json.order.id);
  const ch = p.payments.charges.at(-1)!;
  assert.equal(ch.destination, undefined, 'separate charges and transfers');
  assert.ok(ch.transferGroup);
  assert.equal(ch.onBehalfOf, seller);
  const line = o.lines[0]!.total;
  const fee = Math.round(o.totals.total * 0.02);
  const net = Math.round(line * 0.8);
  const c = o.charges[0]!;
  assert.equal(c.kind, 'split');
  assert.equal(c.fee, fee);
  assert.deepEqual(c.transfers.map((t) => [t.role, t.to, t.amount]), [['supplier', supStripe, net], ['seller', seller, o.totals.total - fee - net]]);
  assert.ok(c.transfers.every((t) => t.id.startsWith('tr_test_')));
  assert.ok(p.payments.transfers.slice(-2).every((t) => t.sourceCharge === c.charge));
  assert.ok(o.timeline.some((t) => /paid to Kona Reef Co\. through Stripe/.test(t.text)));

  // Half back: the supplier gives back half its net; the seller the rest, so Makana keeps its fee.
  const half = Math.round(o.totals.total / 2);
  await call('POST', `${A}/orders/${o.id}/refund`, owner, { amount: half, reason: 'Changed plans', bookingIds: [], release: false, notify: false });
  const after = (await order(o.id)).charges[0]!;
  const [sup, sel] = after.transfers;
  assert.equal(sup!.reversed, Math.round(net / 2));
  assert.equal(sel!.reversed, half - Math.round(net / 2));
  assert.equal(p.payments.refunds.at(-1)!.payment, c.id);
});

test('a transfer that fails is noted and retried by the job runner', async () => {
  p.payments.failTransfers = true;
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Lee Park', email: 'lee@example.com' }, lines: [{ tourId: manta, date: DAY, time: '18:30', tickets: { adult: 1 } }], pay: 'card', card: CARD });
  assert.equal(r.status, 201, 'the guest’s payment stands');
  let o = await order(r.json.order.id);
  assert.ok(o.charges[0]!.transfers.every((t) => !t.id && t.error));
  assert.ok(o.timeline.some((t) => /didn’t go through/.test(t.text)));
  assert.ok(await p.db.get(`stripePendingTransfers/${acctId}_${o.id}`));
  p.payments.failTransfers = false;
  await runJobs(p);
  o = await order(o.id);
  assert.ok(o.charges[0]!.transfers.every((t) => t.id && !t.error));
  assert.equal(await p.db.get(`stripePendingTransfers/${acctId}_${o.id}`), null);
});

test('3D Secure: the payment page gets the challenge, then confirms the same payment', async () => {
  const link = await call('POST', `${A}/orders`, owner, { customer: { name: 'Ana Silva', email: 'ana@example.com' }, lines: [{ tourId: turtle, date: DAY, time: '11:00', tickets: { adult: 1 } }], pay: 'link' });
  const url = new URL(link.json.order.payLink.url).pathname;
  const post = (b: object) => api.request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const first = await post({ paymentMethod: 'pm_card_authenticationRequired' });
  assert.equal(first.status, 402);
  const err = (await first.json()) as any;
  assert.equal(err.error.details.action, 'authenticate');
  assert.match(err.error.details.clientSecret, /^pi_test_\w+_secret_/);
  assert.equal((await order(link.json.order.id)).status, 'awaiting', 'nothing is paid until it’s confirmed');
  const pi = err.error.details.clientSecret.split('_secret_')[0];
  assert.equal((await post({ paymentIntent: 'pi_test_someone_else' })).status, 402);
  const ok = await post({ paymentIntent: pi });
  assert.equal(ok.status, 200, await ok.clone().text());
  const o = await order(link.json.order.id);
  assert.equal(o.status, 'paid');
  assert.equal(o.charges.at(-1)!.id, pi);
});

test('Stripe’s events: signatures, account status, payouts, refunds and disputes made in Stripe', async () => {
  assert.equal((await stripeEvent({ id: 'evt_bad', type: 'payout.paid', data: { object: {} } }, 'whsec_wrong')).status, 400);
  const st = (await call('GET', `${A}/settings`, owner)).json.settings.payments;
  // Stripe restricts the account until a new ID document is uploaded.
  const restricted = { id: 'evt_1', type: 'account.updated', account: st.accountId, data: { object: { id: st.accountId, charges_enabled: true, payouts_enabled: false, details_submitted: true, requirements: { disabled_reason: 'requirements.past_due', past_due: ['individual.verification.document'], currently_due: [] } } } };
  assert.equal((await stripeEvent(restricted)).status, 200);
  const s1 = (await call('GET', `${A}/settings`, owner)).json.settings.payments;
  assert.equal(s1.status, 'restricted');
  assert.deepEqual(s1.due, ['individual.verification.document']);
  const notes = async () => (await call('GET', `${A}/notifications`, owner)).json as any;
  const list = (n: any) => n.rows as any[];
  assert.ok(list(await notes()).some((n: any) => n.title === 'Stripe paused payments or payouts' && /an identity document/.test(n.body)));
  assert.equal(((await (await stripeEvent(restricted)).json()) as any).duplicate, true, 'each event is handled once');
  await stripeEvent({ id: 'evt_2', type: 'account.updated', account: st.accountId, data: { object: { id: st.accountId, charges_enabled: true, payouts_enabled: true, details_submitted: true, requirements: { currently_due: [], past_due: [] } } } });
  assert.equal((await call('GET', `${A}/settings`, owner)).json.settings.payments.status, 'enabled');

  await stripeEvent({ id: 'evt_3', type: 'payout.paid', account: st.accountId, data: { object: { id: 'po_1', amount: 1844216, arrival_date: 1797000000, destination: 'ba_1' } } });
  const payout = list(await notes()).find((n: any) => /^Payout sent/.test(n.title));
  assert.equal(payout.title, 'Payout sent · $18,442.16');
  assert.deepEqual(payout.events, ['payout']);

  // A refund made in Stripe's dashboard.
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Kim Wu', email: 'kim@example.com' }, lines: [{ tourId: turtle, date: DAY, time: '14:00', tickets: { adult: 1 } }], pay: 'card', card: CARD });
  const pi = r.json.order.paymentId;
  await stripeEvent({ id: 'evt_4', type: 'charge.refunded', data: { object: { id: 'ch_x', payment_intent: pi, amount_refunded: 2500 } } });
  let o = await order(r.json.order.id);
  assert.equal(o.refunded, 2500);
  assert.equal(o.status, 'partial');
  assert.equal(o.charges[0]!.refunded, 2500);
  // Makana's own refunds arrive as events too, and change nothing twice.
  await call('POST', `${A}/orders/${o.id}/refund`, owner, { amount: 1000, reason: 'Goodwill', bookingIds: [], release: false, notify: false });
  await stripeEvent({ id: 'evt_5', type: 'charge.refunded', data: { object: { id: 'ch_x', payment_intent: pi, amount_refunded: 3500 } } });
  assert.equal((await order(o.id)).refunded, 3500);

  await stripeEvent({ id: 'evt_6', type: 'charge.dispute.created', data: { object: { id: 'dp_1', payment_intent: pi, amount: 5000, reason: 'fraudulent' } } });
  o = await order(o.id);
  assert.equal(o.charges[0]!.disputed, true);
  assert.ok(o.timeline.some((t) => /disputed \$50\.00 · fraudulent/.test(t.text)));
});

test('HQ sends the owner a link that makes a fresh Stripe onboarding link after sign-in', async () => {
  const fresh = await call('POST', '/v1/hq/accounts', staff, { name: 'Hanalei Paddle', handle: 'hanalei', ownerEmail: 'kanoa@hanalei.example', invite: false });
  const before = p.mailer.sent.length;
  const r = await call('POST', `/v1/hq/accounts/${fresh.json.id}/stripe-link`, staff);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.url, `http://dash.test/a/${fresh.json.id}/settings/payments?stripe=refresh`);
  const mail = p.mailer.sent.slice(before).find((m) => m.to === 'kanoa@hanalei.example')!;
  assert.match(mail.text, /settings\/payments\?stripe=refresh/);
  assert.doesNotMatch(mail.text, /connect\.stripe\.com/, 'Stripe’s own links are never emailed');
  assert.equal((await call('POST', `/v1/hq/accounts/${fresh.json.id}/stripe-link`, owner)).status, 403);
});
