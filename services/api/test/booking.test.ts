/** Selling: quotes, card sales, payment links, capacity, cancellations, check-in, roles, settings and the HQ approval flow. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPlatform } from '@makana/platform';
import { addDays, dayIn, instant, sampleTours, type Booking, type Order } from '@makana/core';
import { createApi, runJobs, userForEmail, P } from '../src/app.ts';

const p = testPlatform(mkdtempSync(join(tmpdir(), 'makana-booking-')));
const api = createApi(p, { origins: ['http://dash.test'] });
const DAY = addDays(dayIn('Pacific/Honolulu'), 3);
const CARD = { number: '4242 4242 4242 4242', exp: '12/34', cvc: '123' };

let staff = '';
let owner = '';
let A = '';
let tourId = '';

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
  return { status: res.status, json, text };
}
const line = (time: string, tickets: Record<string, number>, extra: object = {}) => ({ tourId, date: DAY, time, tickets, ...extra });

before(async () => {
  staff = await token('staff@makana.example', true);
  const acct = await call('POST', '/v1/hq/accounts', staff, { name: 'Kai Ocean Adventures', handle: 'kai', ownerEmail: 'leilani@kai.example', ownerName: 'Leilani Kahale', invite: false });
  assert.equal(acct.status, 201, JSON.stringify(acct.json));
  A = `/v1/accounts/${acct.json.id}`;
  owner = await token('leilani@kai.example');
  // Turtle Canyon: adult $89, child $69, three departures a day, 40 seats. No date rules, so prices are fixed.
  const t = sampleTours('http://content.test').find((x) => x.slug === 'turtle-canyon-snorkel')!;
  const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = t;
  const made = await call('POST', `${A}/tours`, owner, { ...rest, categoryIds: [], rules: [], closures: [], addons: [] });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  tourId = made.json.id;
  const s = await call('PATCH', `${A}/settings`, owner, { fees: [{ id: 'harbor', name: 'Kewalo Harbor fee', amount: 300, per: 'guest', scope: 'tours', tourIds: [tourId] }] });
  assert.equal(s.status, 200, JSON.stringify(s.json));
});

test('new accounts start with the Hawaii GET rate, cancellation policies and message templates', async () => {
  const s = await call('GET', `${A}/settings`, owner);
  assert.equal(s.json.settings.taxes.rates.find((r: any) => r.on).rate, 0.04712);
  assert.deepEqual(s.json.settings.policies.cancel.map((x: any) => x.id), ['standard', 'flexible', 'charter']);
  assert.equal(s.json.nextOrder, 1001);
  assert.equal((await call('GET', `${A}/templates`, owner)).json.length, 10);
});

test('quotes price tickets, the harbor fee and GET', async () => {
  const q = await call('POST', `${A}/quote`, owner, { lines: [line('08:00', { adult: 2, child: 1 })] });
  assert.equal(q.status, 200, JSON.stringify(q.json));
  const t = q.json.totals;
  assert.equal(t.sub, 2 * 8900 + 6900);
  assert.equal(t.fees, 900);
  assert.equal(t.tax, Math.round((t.sub + t.fees) * 0.04712));
  assert.equal(t.total, t.sub + t.fees + t.tax);
  assert.equal(t.guests, 3);
});

test('card sales: paid order and confirmed booking; declined cards take nothing', async () => {
  const bad = await call('POST', `${A}/orders`, owner, { customer: { name: 'Dee Clined', email: 'dee@example.com' }, lines: [line('08:00', { adult: 1 })], pay: 'card', card: { ...CARD, number: '4000 0000 0000 0002' } });
  assert.equal(bad.status, 402);
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Maya Thompson', email: 'maya@example.com', phone: '(808) 555-0142' }, lines: [line('08:00', { adult: 2, child: 1 })], pay: 'card', card: CARD });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.order.id, '1001', 'the declined card used no order number');
  assert.equal(r.json.order.status, 'paid');
  assert.equal(r.json.order.paid, r.json.order.totals.total);
  assert.equal(r.json.bookings[0].status, 'confirmed');
  assert.equal(r.json.bookings[0].seats, 3);
  // The same email again is the same customer.
  const again = await call('POST', `${A}/orders`, owner, { customer: { name: 'Maya T.', email: 'MAYA@example.com' }, lines: [line('11:00', { adult: 1 })], pay: 'cash' });
  assert.equal(again.json.order.customerId, r.json.order.customerId);
  const deps = await call('GET', `${A}/departures?date=${DAY}`, owner);
  assert.equal(deps.json.departures.find((d: any) => d.time === '08:00').booked, 3);
});

test('alerts: a teammate who asked for new-booking emails gets one', async () => {
  const off = await call('PUT', `${A}/me/alerts`, owner, { events: { booking: [true, true, false, false] }, daily: false, quietFrom: '21:00', quietTo: '05:00' });
  assert.equal(off.status, 200);
  const before = p.mailer.sent.filter((m) => m.category === 'alert').length;
  await call('POST', `${A}/orders`, owner, { customer: { name: 'Alert Test', email: 'alert@example.com' }, lines: [line('11:00', { adult: 1 })], pay: 'cash' });
  const sent = p.mailer.sent.filter((m) => m.category === 'alert');
  assert.equal(sent.length, before + 1);
  assert.match(sent.at(-1)!.subject, /New booking/);
  await call('PUT', `${A}/me/alerts`, owner, { events: {}, daily: true, quietFrom: '21:00', quietTo: '05:00' });
});

test('confirmation emails fill the guests, meeting point and a working booking link', async () => {
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Lena Park', email: 'lena@example.com' }, lines: [line('11:00', { adult: 2, child: 1 })], pay: 'cash' });
  const prev = await call('GET', `${A}/templates/confirm/preview?order=${r.json.order.id}`, owner);
  assert.match(prev.json.body, /2 adults and 1 child/);
  assert.doesNotMatch(prev.json.body, /\{\{/);
  const url = prev.json.body.match(/https?:\/\/\S+\/b\/(\S+)/);
  assert.ok(url, 'the body has a booking link');
  const page = await api.request(`/b/${url[1]}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Lena Park/);
  assert.equal((await api.request(`/b/${url[1].slice(0, -2)}xx`)).status, 404);
});

test('a tour with its own tax rate is charged that rate, also next to other tours in one order', async () => {
  const t = sampleTours('http://content.test').find((x) => x.slug === 'diamond-head-sunrise-hike')!;
  const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = t;
  const hike = (await call('POST', `${A}/tours`, owner, { ...rest, categoryIds: [], rules: [], closures: [], addons: [] })).json.id;
  const taxes = (await call('GET', `${A}/settings`, owner)).json.settings.taxes;
  assert.equal((await call('PATCH', `${A}/settings`, owner, { taxes: { ...taxes, rates: [...taxes.rates, { id: 'island', name: 'Island rate', rate: 0.1, tourIds: [hike], on: true }] } })).status, 200);
  try {
    const hl = { tourId: hike, date: DAY, time: '05:30', tickets: { adult: 2 } };
    const lb = (l: any) => l.sub + l.add + l.fee + l.adjust;
    const one = await call('POST', `${A}/quote`, owner, { lines: [hl] });
    assert.equal(one.json.totals.tax, Math.round(lb(one.json.lines[0]) * 0.1));
    assert.deepEqual(one.json.taxes.map((x: any) => x.name), ['Island rate']);
    const mixed = await call('POST', `${A}/quote`, owner, { lines: [hl, line('11:00', { adult: 1 })] });
    const [h, tl] = mixed.json.lines;
    assert.equal(mixed.json.totals.tax, Math.round(lb(h) * 0.1 + lb(tl) * 0.04712));
    const made = await call('POST', `${A}/orders`, owner, { customer: { name: 'Kai Lee', email: 'kai@example.com' }, lines: [hl, line('11:00', { adult: 1 })], pay: 'cash' });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    assert.equal(made.json.order.totals.tax, mixed.json.totals.tax);
    assert.equal(made.json.order.taxRate, 0.04712);
    assert.equal(made.json.order.lines[0].taxRate, 0.1);
  } finally {
    await call('PATCH', `${A}/settings`, owner, { taxes });
  }
});

test('scheduled jobs: each reminder goes out once, thank-yous follow the tour, and expired payment links raise an alert', async () => {
  const D2 = addDays(DAY, 1);
  assert.equal((await call('PUT', `${A}/templates/thanks`, owner, { on: true })).status, 200);
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Noa Kealoha', email: 'noa@example.com', phone: '(808) 555-0177' }, lines: [line('11:00', { adult: 2 }, { date: D2 })], pay: 'cash' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const dep = instant(D2, '11:00', 'Pacific/Honolulu');
  const mails = (cat: string) => p.mailer.sent.filter((m) => m.to === 'noa@example.com' && m.category === cat).length;
  const texts = () => p.sms.sent.filter((m) => m.to === '(808) 555-0177').length;

  await runJobs(p, dep - 23 * 36e5);
  await runJobs(p, dep - 22 * 36e5);
  assert.equal(mails('remind24'), 1, 'one 24-hour reminder');
  const before = texts();
  await runJobs(p, dep - 90 * 6e4);
  await runJobs(p, dep - 60 * 6e4);
  assert.equal(texts() - before, 1, 'one 2-hour text');
  assert.match(p.sms.sent.at(-1)!.text, /Kewalo Basin Harbor/);
  await runJobs(p, dep + 8 * 36e5);
  await runJobs(p, dep + 9 * 36e5);
  assert.equal(mails('thanks'), 1, 'one thank-you');
  const o = (await call('GET', `${A}/orders/${r.json.order.id}`, owner)).json;
  assert.ok((o.order ?? o).timeline.some((t: any) => /24-hour reminder sent/.test(t.text)));

  // A payment link that runs out unpaid: one alert, one timeline note.
  const link = await call('POST', `${A}/orders`, owner, { customer: { name: 'Ana Silva', email: 'ana@example.com' }, lines: [line('11:00', { adult: 1 }, { date: D2 })], pay: 'link' });
  assert.equal(link.status, 201, JSON.stringify(link.json));
  const later = Date.parse(link.json.order.payLink.expiresAt) + 6e4;
  await runJobs(p, later);
  await runJobs(p, later + 6e4);
  const notes = (await call('GET', `${A}/notifications`, owner)).json.rows.filter((n: any) => n.title === `Payment link expired · #${link.json.order.id}`);
  assert.equal(notes.length, 1);
});

test('capacity: a departure never sells more seats than it has', async () => {
  assert.equal((await call('PUT', `${A}/sessions`, owner, { tourId, date: DAY, time: '14:00', cap: 4 })).status, 200);
  const ok = await call('POST', `${A}/orders`, owner, { customer: { name: 'Kenji Watanabe' }, lines: [line('14:00', { adult: 3 })], pay: 'cash' });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  const over = await call('POST', `${A}/orders`, owner, { customer: { name: 'Emily Carter' }, lines: [line('14:00', { adult: 2 })], pay: 'cash' });
  assert.equal(over.status, 409);
  assert.match(over.json.error.message, /Only 1 seat left/);
  // Infants don't take a seat.
  const lap = await call('POST', `${A}/orders`, owner, { customer: { name: 'Hana Kim' }, lines: [line('14:00', { adult: 1, infant: 1 })], pay: 'cash' });
  assert.equal(lap.status, 201, JSON.stringify(lap.json));
});

test('payment links hold seats; the guest opens the link and pays', async () => {
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Daniel Okafor', email: 'd.okafor@example.com', phone: '(415) 555-0188' }, lines: [line('11:00', { adult: 2, child: 2 })], pay: 'link' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const o: Order = r.json.order;
  assert.equal(o.status, 'awaiting');
  assert.equal(r.json.bookings[0].status, 'pending');
  const dep = (await call('GET', `${A}/departures?date=${DAY}`, owner)).json.departures.find((d: any) => d.time === '11:00');
  assert.equal(dep.held, 4);
  assert.ok(p.mailer.sent.some((m) => m.to === 'd.okafor@example.com' && m.text.includes(o.payLink!.url)), 'the link was emailed');

  const path = new URL(o.payLink!.url).pathname;
  const page = await api.request(path);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Pay \$/);
  assert.match(html, /Daniel Okafor/);
  const opened = await p.db.get<Order>(P.order(A.split('/')[3]!, o.id));
  assert.ok(opened!.payLink!.openedAt, 'opening the page is recorded');

  const declined = await api.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ card: { ...CARD, number: '4000000000000002' } }) });
  assert.equal(declined.status, 402);
  const paid = await api.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ card: CARD }) });
  assert.equal(paid.status, 200, await paid.clone().text());
  const after = await call('GET', `${A}/orders/${o.id}`, owner);
  assert.equal(after.json.order.status, 'paid');
  assert.equal(after.json.bookings[0].status, 'confirmed');
  assert.match(await (await api.request(path)).text(), /You’re all paid/);
  assert.equal((await api.request('/pay/not-a-real-token-at-all')).status, 404);
});

test('cancelling more than 24 hours ahead refunds in full under the Standard policy and frees the seats', async () => {
  const r = await call('POST', `${A}/orders/1001/cancel`, owner, { refund: 'policy', reason: 'Change of plans' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const o = (await call('GET', `${A}/orders/1001`, owner)).json;
  assert.equal(o.order.status, 'cancelled');
  assert.ok(o.order.paid > 0);
  assert.equal(o.order.refunded, o.order.paid, 'a full refund');
  assert.equal(o.bookings[0].status, 'cancelled');
  const dep = (await call('GET', `${A}/departures?date=${DAY}`, owner)).json.departures.find((d: any) => d.time === '08:00');
  assert.equal(dep.booked, 0);
});

test('reschedule and check-in', async () => {
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Sofia Reyes' }, lines: [line('08:00', { adult: 2 })], pay: 'cash' });
  const b: Booking = r.json.bookings[0];
  const moved = await call('POST', `${A}/bookings/${b.id}/reschedule`, owner, { date: DAY, time: '11:00', notify: false });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  const now = (await call('GET', `${A}/bookings/${b.id}`, owner)).json.booking;
  assert.equal(now.time, '11:00');
  assert.equal(now.session, `${tourId}~${DAY}~11:00`);
  const ci = await call('POST', `${A}/bookings/${b.id}/checkin`, owner, { all: true });
  assert.equal(ci.status, 200, JSON.stringify(ci.json));
  assert.equal((await call('GET', `${A}/bookings/${b.id}`, owner)).json.booking.status, 'checked-in');
});

test('cancelling a departure for weather refunds everyone and closes it', async () => {
  const before = (await call('GET', `${A}/manifest?tourId=${tourId}&date=${DAY}&time=11:00`, owner)).json.length;
  assert.ok(before >= 2);
  const r = await call('POST', `${A}/sessions/cancel`, owner, { tourId, date: DAY, time: '11:00', reason: 'Weather', notify: false });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.bookings, before);
  assert.ok(r.json.refunded > 0);
  assert.equal((await call('GET', `${A}/manifest?tourId=${tourId}&date=${DAY}&time=11:00`, owner)).json.length, 0);
  const deps = (await call('GET', `${A}/departures?date=${DAY}`, owner)).json.departures;
  assert.ok(!deps.some((d: any) => d.time === '11:00'), 'closed departures are hidden unless asked for');
});

test('orders list: tabs, counts and search', async () => {
  const all = await call('GET', `${A}/orders`, owner);
  assert.equal(all.json.counts.all, all.json.rows.length);
  assert.ok(all.json.counts.ref >= 2);
  const found = await call('GET', `${A}/orders?q=okafor`, owner);
  assert.equal(found.json.rows.length, 1);
  assert.equal(found.json.rows[0].customer.name, 'Daniel Okafor');
});

test('roles: a guide checks guests in but can’t see orders, sell or refund', async () => {
  await call('POST', `${A}/members`, owner, { email: 'malia@kai.example', name: 'Malia Kekona', role: 'guide' });
  const guide = await token('malia@kai.example');
  assert.equal((await call('GET', `${A}/orders`, guide)).status, 403);
  assert.equal((await call('POST', `${A}/orders`, guide, { customer: { name: 'X' }, lines: [line('08:00', { adult: 1 })], pay: 'cash' })).status, 403);
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Lucas Martin' }, lines: [line('08:00', { adult: 1 })], pay: 'cash' });
  const bid = r.json.bookings[0].id;
  assert.equal((await call('POST', `${A}/bookings/${bid}/cancel`, guide, { refund: 'policy' })).status, 403);
  assert.equal((await call('POST', `${A}/bookings/${bid}/checkin`, guide, { all: true })).status, 200);
  const b = (await call('GET', `${A}/bookings/${bid}`, guide)).json;
  assert.equal(b.order, null, 'guides see the booking but not the order and payment');
});

test('settings: connection state comes from Stripe, not the dashboard; API keys are shown once', async () => {
  await call('PATCH', `${A}/settings`, owner, { payments: { status: 'enabled', accountId: 'acct_fake' } });
  assert.equal((await call('GET', `${A}/settings`, owner)).json.settings.payments.status, 'not-connected');
  const conn = await call('POST', `${A}/payments/connect`, owner);
  assert.equal(conn.json.status, 'enabled');
  const key = await call('POST', `${A}/api-keys`, owner, { name: 'Zapier', scope: 'read' });
  assert.equal(key.status, 201);
  assert.match(key.json.secret, /^sk_test_/);
  const list = await call('GET', `${A}/api-keys`, owner);
  assert.equal(list.json[0].secret, undefined);
  assert.equal(list.json[0].hash, undefined);
  const stored = (await p.db.list<any>(P.apiKeys(A.split('/')[3]!)))[0];
  assert.notEqual(stored.hash, key.json.secret);
  const log = await call('GET', `${A}/audit`, owner);
  assert.ok(log.json.some((x: any) => /Created API key/.test(x.what)));
});

test('API keys sign requests: read keys see orders but can’t change tours; revoked keys stop working', async () => {
  const key = await call('POST', `${A}/api-keys`, owner, { name: 'Bookkeeping', scope: 'read' });
  const secret: string = key.json.secret;
  assert.equal((await call('GET', `${A}/orders`, secret)).status, 200);
  assert.equal((await call('POST', `${A}/tours`, secret, { name: 'Nope', slug: 'nope' })).status, 403);
  assert.notEqual((await call('GET', `${A.replace(/[^/]+$/, 'someone-else')}/orders`, secret)).status, 200);
  const used = (await call('GET', `${A}/api-keys`, owner)).json.find((k: any) => k.id === key.json.id);
  assert.ok(used.lastUsedAt);
  await call('DELETE', `${A}/api-keys/${key.json.id}`, owner);
  assert.equal((await call('GET', `${A}/orders`, secret)).status, 401);
});

test('access requests: public form, staff approve, the new workspace is ready', async () => {
  const sent = await call('POST', '/v1/request-access', '', { business: 'Hanalei Bay Paddle Co.', name: 'Kanoa Medeiros', email: 'kanoa@hanalei.example', phone: '(808) 555-0108', type: 'operator', website: 'hanalei.example', volume: '100–400', sells: 'Kayak tours' });
  assert.equal(sent.status, 201, JSON.stringify(sent.json));
  assert.equal((await call('POST', '/v1/request-access', '', { business: '', name: 'x', email: 'nope' })).status, 400);
  assert.equal((await call('GET', '/v1/hq/requests', owner)).status, 403, 'only staff see requests');
  const reqs = await call('GET', '/v1/hq/requests', staff);
  const r = reqs.json.find((x: any) => x.business === 'Hanalei Bay Paddle Co.');
  assert.equal(r.status, 'new');
  assert.equal(r.checks.website, false, 'reserved .example domains are never fetched');
  assert.equal(r.checks.phone, true);
  const reviewed = await call('PATCH', `/v1/hq/requests/${r.id}`, staff, { status: 'review' });
  assert.equal(reviewed.json.status, 'review');
  assert.equal(reviewed.json.checks.phone, true, 'changing the status keeps the checks');
  const marked = await call('PATCH', `/v1/hq/requests/${r.id}`, staff, { checks: { ...r.checks, business: true }, note: 'Found in the registry' });
  assert.deepEqual([marked.json.checks.business, marked.json.checks.phone, marked.json.status, marked.json.note], [true, true, 'review', 'Found in the registry']);
  assert.equal((await call('POST', `${A}/sites`, owner, { name: 'Kai', handle: 'kai-ocean' })).status, 201);
  const before = (await call('GET', '/v1/hq/accounts', staff)).json.length;
  const taken = await call('POST', `/v1/hq/requests/${r.id}/approve`, staff, { plan: 'growth', siteHandle: 'kai-ocean' });
  assert.equal(taken.status, 409, 'a taken free address is refused before anything is created');
  assert.equal((await call('GET', '/v1/hq/accounts', staff)).json.length, before);
  assert.equal((await call('POST', `/v1/hq/requests/${r.id}/approve`, staff, { plan: 'nope', siteHandle: 'hanalei-bay-paddle' })).status, 400, 'unknown plans are refused');
  const ok = await call('POST', `/v1/hq/requests/${r.id}/approve`, staff, { plan: 'growth', siteHandle: 'hanalei-bay-paddle' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.request.status, 'approved');
  assert.equal(ok.json.request.accountId, ok.json.account.id);
  assert.deepEqual(
    ok.json.steps.map((s: any) => `${s.key}:${s.state}`),
    ['workspace:done', 'payments:planned', 'website:done', 'content:done', 'invite:done'],
    'the dialog shows what provisioning actually did; Stripe Connect is planned'
  );
  assert.match(ok.json.steps[2].detail, /hanalei-bay-paddle\./);
  const kanoa = await token('kanoa@hanalei.example');
  const me = await call('GET', '/v1/me', kanoa);
  assert.equal(me.json.accounts[0].name, 'Hanalei Bay Paddle Co.');
  assert.equal(me.json.accounts[0].role, 'owner');
  const B = `/v1/accounts/${me.json.accounts[0].id}`;
  assert.equal((await call('GET', `${B}/templates`, kanoa)).json.length, 10);
  const sites = await call('GET', `${B}/sites`, kanoa);
  assert.equal(sites.json[0].handle, 'hanalei-bay-paddle');
  assert.ok(p.mailer.sent.some((m) => m.to === 'kanoa@hanalei.example' && /ready/.test(m.subject)));
  assert.equal((await call('POST', `/v1/hq/requests/${r.id}/approve`, staff, { siteHandle: 'again' })).status, 400, 'approving twice is refused');
  assert.equal((await call('POST', `/v1/hq/requests/${r.id}/decline`, staff, {})).status, 400, 'an approved request can’t be declined');
  assert.equal((await call('POST', `/v1/hq/requests/${r.id}/ask`, staff, { message: 'Hi' })).status, 400);

  // A second business with the same name gets its own handle instead of failing.
  await call('POST', '/v1/request-access', '', { business: 'Hanalei Bay Paddle Co.', name: 'Ana Kealoha', email: 'ana@hanalei2.example', type: 'operator' });
  const twin = (await call('GET', '/v1/hq/requests', staff)).json.find((x: any) => x.email === 'ana@hanalei2.example');
  const asked = await call('POST', `/v1/hq/requests/${twin.id}/ask`, staff, { message: 'What tours do you run?' });
  assert.equal(asked.status, 200);
  assert.ok(p.mailer.sent.some((m) => m.to === 'ana@hanalei2.example' && /What tours/.test(m.text)));
  assert.equal((await call('GET', '/v1/hq/nav', staff)).json.requests, 1, 'needs-info requests still count as open');
  const two = await call('POST', `/v1/hq/requests/${twin.id}/approve`, staff, { plan: 'starter', siteHandle: 'hanalei-two' });
  assert.equal(two.status, 200, JSON.stringify(two.json));
  assert.notEqual(two.json.account.handle, ok.json.account.handle);
  assert.equal((await call('GET', '/v1/hq/nav', staff)).json.requests, 0);
  const hq = await call('GET', '/v1/hq/overview', staff);
  assert.equal(hq.json.accounts, 3);
});
