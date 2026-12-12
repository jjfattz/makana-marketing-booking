/** Selling: quotes, card sales, payment links, capacity, cancellations, check-in, roles, settings and the HQ approval flow. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPlatform } from '@makana/platform';
import { addDays, dayIn, instant, sampleTours, taxLabel, type Booking, type Order } from '@makana/core';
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
  return { status: res.status, json, text, headers: res.headers };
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

test('orders keep their tax rates by name, and a customer’s last booking is when they ordered, not the tour date (#23)', async () => {
  const made = await call('POST', `${A}/orders`, owner, { customer: { name: 'Pua Kalani', email: 'pua@example.com' }, lines: [line('11:00', { adult: 1 })], pay: 'cash' });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const o = made.json.order;
  const rate = (await call('GET', `${A}/settings`, owner)).json.settings.taxes.rates.find((r: any) => r.on);
  assert.deepEqual(o.taxes, [{ name: rate.name, rate: 0.04712 }]);
  assert.equal(taxLabel(o), `${rate.name} 4.712%`);
  const c = (await call('GET', `${A}/customers?q=pua`, owner)).json.rows[0];
  assert.equal(c.lastBooking, o.createdAt, 'the tour is 3 days ahead, but they booked just now');
  assert.ok(DAY > dayIn('Pacific/Honolulu'));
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
  const made = (await call('GET', `${A}/settings`, owner)).json.settings.payments;
  await call('PATCH', `${A}/settings`, owner, { payments: { status: 'enabled', accountId: 'acct_fake', due: [] } });
  const after = (await call('GET', `${A}/settings`, owner)).json.settings.payments;
  assert.equal(after.status, 'pending', 'provisioning made an Express account; onboarding isn’t finished');
  assert.equal(after.accountId, made.accountId);
  const conn = await call('POST', `${A}/payments/connect`, owner);
  assert.match(conn.json.url, /\/settings\/payments\?stripe=return$/);
  assert.equal((await call('POST', `${A}/payments/sync`, owner)).json.status, 'enabled');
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
  const hqLog = async (q = '') => ((await call('GET', `/v1/hq/audit${q}`, staff)).json as any[]).map((x) => x.what);
  assert.deepEqual((await hqLog()).slice(0, 2).sort(), ['Request · Hanalei Bay Paddle Co. · in review', 'Request · Hanalei Bay Paddle Co. · internal note changed · business checked'], 'HQ’s audit log records what staff changed on a request');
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
    ['workspace:done', 'payments:done', 'plan:done', 'website:done', 'content:done', 'invite:done'],
    'the dialog shows what provisioning actually did, including the Stripe Express account'
  );
  assert.match(ok.json.steps[3].detail, /hanalei-bay-paddle\./);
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
  assert.deepEqual(
    hq.json.funnel.map((s: [string, number]) => s.join(':')),
    ['Requested:2', 'Approved:2', 'Stripe connected:1', 'First site live:0', 'Site on own domain:0'],
    'the onboarding funnel counts requests and the accounts they became'
  );
  assert.equal(hq.json.weeks.length, 12);
  assert.ok(hq.json.gmv > 0 && hq.json.gmvPrev === 0, 'sales from today count in the last 30 days, none in the 30 before');
  assert.equal(hq.json.liveSites, hq.json.newLiveSites, 'every live site here was made today (the new ones are still drafts)');
  assert.equal(hq.json.dnsWaiting, 0);

  // HQ's audit log: search, CSV export, and staff only.
  const log = await hqLog();
  assert.ok(log.includes('Approved Hanalei Bay Paddle Co. · plan growth'));
  assert.ok(log.includes('Asked Hanalei Bay Paddle Co. for more information'));
  assert.deepEqual(await hqLog('?q=ASKED'), ['Asked Hanalei Bay Paddle Co. for more information'], 'search ignores case');
  assert.equal((await hqLog('?limit=1')).length, 1);
  const csv = await call('GET', '/v1/hq/audit?format=csv&q=approved', staff);
  assert.match(csv.headers.get('content-type')!, /^text\/csv/);
  const lines = csv.text.trim().split('\n');
  assert.equal(lines[0], 'When,Who,Action,IP');
  assert.equal(lines.length, 3, 'the two approvals');
  assert.match(lines[1], /^"\d{4}-\d\d-\d\dT[^"]+","[^"]+","Approved Hanalei Bay Paddle Co\. · plan starter",""$/);
  assert.equal((await call('GET', '/v1/hq/audit', owner)).status, 403, 'only staff read HQ’s audit log');
});

/* ---------- discounts and gift cards ---------- */

// A later day with the regular schedule, so these tests don't run into the seats sold above.
const DDAY = addDays(DAY, 6);
const dline = (time: string, tickets: Record<string, number>) => ({ tourId, date: DDAY, time, tickets });
/** Tickets, harbor fee ($3 a guest) and GET after a discount. */
const expectTotal = (sub: number, guests: number, discount: number) => {
  const base = sub + 300 * guests - discount;
  return base + Math.round(base * 0.04712);
};

test('promo codes: applied in quotes and orders, counted, and refused when they can’t be used', async () => {
  const today = dayIn('Pacific/Honolulu');
  const mk = async (b: object) => {
    const r = await call('POST', `${A}/promos`, owner, b);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json;
  };
  const save = await mk({ code: 'SAVE10', kind: 'pct', value: 10 });
  await mk({ code: 'ONCE5', kind: 'order', value: 500, limit: 1 });
  await mk({ code: 'OLD', kind: 'pct', value: 50, to: addDays(today, -1) });
  await mk({ code: 'LATER', kind: 'pct', value: 50, from: addDays(today, 3) });
  await mk({ code: 'WEBONLY', kind: 'pct', value: 20, channels: { web: true, pos: false } });
  await mk({ code: 'OTHERTOUR', kind: 'pct', value: 20, applies: 'tours', tourIds: ['nope'] });
  await mk({ code: 'BIGSPEND', kind: 'pct', value: 20, minSpend: 50000 });
  await mk({ code: 'PERHEAD', kind: 'guest', value: 500 });
  await mk({ code: 'JUSTONE', kind: 'pct', value: 5, perCustomer: 1 });
  await mk({ code: 'NAPPING', kind: 'pct', value: 5, paused: true });

  // Quotes: typed in any case; 10% of the tickets, never of the harbor fee; tax after the discount.
  const q = await call('POST', `${A}/quote`, owner, { lines: [dline('08:00', { adult: 2 })], promo: ' save10 ' });
  assert.equal(q.status, 200, JSON.stringify(q.json));
  assert.equal(q.json.promo, 'SAVE10');
  assert.equal(q.json.promoError, '');
  assert.deepEqual(q.json.discounts.map((d: any) => [d.kind, d.name, d.amount]), [['promo', 'Promo code SAVE10', 1780]]);
  assert.equal(q.json.totals.discount, 1780);
  assert.equal(q.json.totals.total, expectTotal(17800, 2, 1780));

  // Codes that can't be used still price the cart, with the reason.
  const why = async (code: string, tickets: Record<string, number> = { adult: 2 }) => (await call('POST', `${A}/quote`, owner, { lines: [dline('08:00', tickets)], promo: code })).json;
  assert.match((await why('NOPE')).promoError, /isn’t a valid promo code/);
  assert.match((await why('OLD')).promoError, /expired/);
  assert.match((await why('LATER')).promoError, /starts on/);
  assert.match((await why('WEBONLY')).promoError, /point of sale/);
  assert.match((await why('OTHERTOUR')).promoError, /doesn’t apply/);
  assert.match((await why('BIGSPEND')).promoError, /\$500 or more/);
  assert.match((await why('NAPPING')).promoError, /paused/);
  assert.equal((await why('NOPE')).totals.discount, 0);
  assert.equal((await why('PERHEAD', { adult: 2, child: 1 })).totals.discount, 1500, '$5 for each of 3 guests');

  // Orders: the discount is its own line, the code is counted, and a bad code fails the order.
  const cust = { name: 'Rosa Diaz', email: 'rosa@example.com' };
  const r = await call('POST', `${A}/orders`, owner, { customer: cust, lines: [dline('08:00', { adult: 2 })], pay: 'cash', promo: 'save10' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const o = r.json.order;
  assert.equal(o.promo, 'SAVE10');
  assert.equal(o.totals.discount, 1780);
  assert.equal(o.totals.total, expectTotal(17800, 2, 1780));
  assert.equal(o.paid, o.totals.total);
  assert.deepEqual(o.discounts.map((d: any) => [d.code, d.amount]), [['SAVE10', 1780]]);
  assert.ok(o.timeline.some((t: any) => /Promo code SAVE10 · −\$17\.80/.test(t.text)));
  assert.equal((await call('GET', `${A}/promos`, owner)).json.find((x: any) => x.id === save.id).uses, 1);
  const bad = await call('POST', `${A}/orders`, owner, { customer: cust, lines: [dline('08:00', { adult: 1 })], pay: 'cash', promo: 'OLD' });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error.message, /expired/);

  // Usage limits: total uses and uses per customer.
  assert.equal((await call('POST', `${A}/orders`, owner, { customer: { name: 'First Use' }, lines: [dline('08:00', { adult: 1 })], pay: 'cash', promo: 'ONCE5' })).status, 201);
  const used = await call('POST', `${A}/orders`, owner, { customer: { name: 'Second Use' }, lines: [dline('08:00', { adult: 1 })], pay: 'cash', promo: 'ONCE5' });
  assert.equal(used.status, 400);
  assert.match(used.json.error.message, /used up/);
  assert.equal((await call('GET', `${A}/promos`, owner)).json.find((x: any) => x.code === 'ONCE5').status, 'Expired');
  assert.equal((await call('POST', `${A}/orders`, owner, { customer: cust, lines: [dline('08:00', { adult: 1 })], pay: 'cash', promo: 'JUSTONE' })).status, 201);
  const again = await call('POST', `${A}/orders`, owner, { customer: cust, lines: [dline('08:00', { adult: 1 })], pay: 'cash', promo: 'JUSTONE' });
  assert.equal(again.status, 400);
  assert.match(again.json.error.message, /already used by this customer/);

  // A declined card doesn't use up the code.
  const before = (await call('GET', `${A}/promos`, owner)).json.find((x: any) => x.code === 'SAVE10').uses;
  const declined = await call('POST', `${A}/orders`, owner, { customer: cust, lines: [dline('08:00', { adult: 1 })], pay: 'card', card: { ...CARD, number: '4000 0000 0000 0002' }, promo: 'SAVE10' });
  assert.equal(declined.status, 402);
  assert.equal((await call('GET', `${A}/promos`, owner)).json.find((x: any) => x.code === 'SAVE10').uses, before);
});

test('discounts: cancelling refunds what was paid, rescheduling keeps the discount, and the receipt lists it', async () => {
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Ivy Chen', email: 'ivy@example.com' }, lines: [dline('08:00', { adult: 2 }), dline('11:00', { adult: 2 })], pay: 'card', card: CARD, promo: 'SAVE10' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const o = r.json.order;
  assert.equal(o.totals.discount, 3560);
  // Rescheduling one booking keeps the discount on the order.
  const moved = await call('POST', `${A}/bookings/${r.json.bookings[1].id}/reschedule`, owner, { date: DDAY, time: '14:00', notify: false });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.equal(moved.json.order.totals.discount, 3560);
  assert.equal(moved.json.order.totals.total, o.totals.total);
  // Cancelling one of two equal bookings refunds half of what was paid, not half of the undiscounted price.
  const preview = await call('GET', `${A}/orders/${o.id}/cancel-preview?ids=${r.json.bookings[0].id}`, owner);
  assert.equal(preview.json.full, Math.round(o.paid / 2));
  const receipt = await call('POST', `${A}/orders/${o.id}/receipt`, owner, { to: 'ivy@example.com' });
  assert.equal(receipt.status, 200);
  assert.match(p.mailer.sent.at(-1)!.text, /Promo code SAVE10: −\$35\.60/);
  // The payment link page shows it too.
  const link = await call('POST', `${A}/orders`, owner, { customer: { name: 'Ivy Chen', email: 'ivy@example.com' }, lines: [dline('08:00', { adult: 1 })], pay: 'link', promo: 'SAVE10' });
  const page = await call('GET', new URL(link.json.order.payLink.url).pathname, '');
  assert.match(page.text, /Promo code SAVE10/);
});

test('automatic discounts: matching conditions, the bigger discount wins unless it combines with codes', async () => {
  const mk = async (b: object) => {
    const r = await call('POST', `${A}/auto-discounts`, owner, b);
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json;
  };
  const quote = async (b: object) => {
    const r = await call('POST', `${A}/quote`, owner, b);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json;
  };
  // Booked 5+ days ahead: DDAY is 9 days out, DAY only 3.
  const ahead = await mk({ name: 'Book ahead', kind: 'pct', value: 15, cond: 'lead', n: 5 });
  let q = await quote({ lines: [dline('08:00', { adult: 2 })] });
  assert.deepEqual(q.discounts.map((d: any) => [d.kind, d.name, d.amount]), [['auto', 'Book ahead', 2670]]);
  assert.equal((await quote({ lines: [line('08:00', { adult: 2 })] })).totals.discount, 0, 'too close to departure');

  // A smaller promo code loses to it and says so; the order is placed without the code.
  q = await quote({ lines: [dline('08:00', { adult: 2 })], promo: 'SAVE10' });
  assert.equal(q.promo, '');
  assert.equal(q.promoError, '');
  assert.match(q.promoNote, /Book ahead saves more/);
  assert.equal(q.totals.discount, 2670);
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Omar Haddad' }, lines: [dline('08:00', { adult: 2 })], pay: 'cash', promo: 'SAVE10' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.order.promo, '');
  assert.equal(r.json.order.totals.discount, 2670);
  assert.equal((await call('GET', `${A}/auto-discounts`, owner)).json.find((x: any) => x.id === ahead.id).used, 1);

  // When it combines with codes, both apply.
  await call('PATCH', `${A}/auto-discounts/${ahead.id}`, owner, { combine: true });
  q = await quote({ lines: [dline('08:00', { adult: 2 })], promo: 'SAVE10' });
  assert.deepEqual(q.discounts.map((d: any) => d.amount), [2670, 1780]);
  assert.equal(q.totals.total, expectTotal(17800, 2, 4450));
  await call('PATCH', `${A}/auto-discounts/${ahead.id}`, owner, { on: false });

  // Group size, more than one tour, first booking.
  const group = await mk({ name: 'Groups of 4+', kind: 'pct', value: 10, cond: 'group', n: 4 });
  assert.equal((await quote({ lines: [dline('08:00', { adult: 3 })] })).totals.discount, 0);
  assert.equal((await quote({ lines: [dline('08:00', { adult: 4 })] })).totals.discount, 3560);
  await call('PATCH', `${A}/auto-discounts/${group.id}`, owner, { on: false });
  const multi = await mk({ name: 'Second tour', kind: 'amount', value: 2000, cond: 'multi', n: 2 });
  assert.equal((await quote({ lines: [dline('08:00', { adult: 1 })] })).totals.discount, 0);
  assert.equal((await quote({ lines: [dline('08:00', { adult: 1 }), dline('11:00', { adult: 1 })] })).totals.discount, 2000);
  await call('PATCH', `${A}/auto-discounts/${multi.id}`, owner, { on: false });
  const first = await mk({ name: 'Welcome', kind: 'pct', value: 5, cond: 'first' });
  const fresh = await call('POST', `${A}/customers`, owner, { name: 'Brand New', email: 'new@example.com' });
  assert.equal(fresh.status, 201, JSON.stringify(fresh.json));
  const repeat = (await call('GET', `${A}/customers?q=rosa`, owner)).json.rows[0];
  assert.equal((await quote({ lines: [dline('08:00', { adult: 2 })], customerId: fresh.json.id })).totals.discount, 890);
  assert.equal((await quote({ lines: [dline('08:00', { adult: 2 })], customerId: repeat.id })).totals.discount, 0, 'Rosa has ordered before');
  assert.equal((await quote({ lines: [dline('08:00', { adult: 2 })] })).totals.discount, 0, 'no customer yet');
  for (const x of [ahead, group, multi, first]) await call('DELETE', `${A}/auto-discounts/${x.id}`, owner);
});

test('gift cards pay for orders: balances go down, a declined card leaves them alone, refunds put money back', async () => {
  const issue = async (amount: number) => {
    const r = await call('POST', `${A}/gift-cards`, owner, { amount, recipient: 'Gift Test', send: false });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json;
  };
  const card = async (id: string) => (await call('GET', `${A}/gift-cards`, owner)).json.rows.find((g: any) => g.id === id);
  const small = await issue(5000);
  const sub = 2 * 8900;
  const total = expectTotal(sub, 2, 0);

  // Quotes show what the card covers and what's still due; codes can be typed loosely.
  const q = await call('POST', `${A}/quote`, owner, { lines: [dline('08:00', { adult: 2 })], giftCards: [small.code.toLowerCase().replace('-', ' ')] });
  assert.deepEqual(q.json.giftcards.map((g: any) => [g.amount, g.balance]), [[5000, 5000]]);
  assert.equal(q.json.due, total - 5000);
  assert.match((await call('POST', `${A}/quote`, owner, { lines: [dline('08:00', { adult: 2 })], giftCards: ['ZZZZ-ZZZZ'] })).json.giftError, /isn’t a gift card code/);

  // Part gift card, part cash.
  const r = await call('POST', `${A}/orders`, owner, { customer: { name: 'Gia Russo' }, lines: [dline('08:00', { adult: 2 })], pay: 'cash', giftCards: [small.code] });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.order.status, 'paid');
  assert.equal(r.json.order.paid, total);
  assert.equal(r.json.order.method, 'Gift card + Cash');
  assert.deepEqual(r.json.order.giftcards.map((g: any) => [g.code, g.amount]), [[small.code, 5000]]);
  const used = await card(small.id);
  assert.equal(used.balance, 0);
  assert.equal(used.status, 'Used');
  assert.equal(used.history.at(-1).text, `Used on order #${r.json.order.id}`);
  const empty = await call('POST', `${A}/orders`, owner, { customer: { name: 'Gia Russo' }, lines: [dline('08:00', { adult: 1 })], pay: 'cash', giftCards: [small.code] });
  assert.equal(empty.status, 400);
  assert.match(empty.json.error.message, /no balance left/);

  // A card that covers everything: paid, no payment link needed.
  const big = await issue(100000);
  const full = await call('POST', `${A}/orders`, owner, { customer: { name: 'Gia Russo' }, lines: [dline('08:00', { adult: 2 })], pay: 'link', giftCards: [big.code] });
  assert.equal(full.status, 201, JSON.stringify(full.json));
  assert.equal(full.json.order.status, 'paid');
  assert.equal(full.json.order.method, 'Gift card');
  assert.equal(full.json.order.payLink, null);
  assert.equal((await card(big.id)).balance, 100000 - total);

  // Gift card plus a card charge: a declined card leaves the gift card untouched.
  const mid = await issue(3000);
  const declined = await call('POST', `${A}/orders`, owner, { customer: { name: 'Gia Russo' }, lines: [dline('08:00', { adult: 2 })], pay: 'card', card: { ...CARD, number: '4000 0000 0000 0002' }, giftCards: [mid.code] });
  assert.equal(declined.status, 402);
  assert.equal((await card(mid.id)).balance, 3000);
  const fake = p.payments as unknown as { charges: { amount: number }[]; refunds: { amount: number }[] };
  const mixed = await call('POST', `${A}/orders`, owner, { customer: { name: 'Gia Russo' }, lines: [dline('08:00', { adult: 2 })], pay: 'card', card: CARD, giftCards: [mid.code] });
  assert.equal(mixed.status, 201, JSON.stringify(mixed.json));
  assert.equal(fake.charges.at(-1)!.amount, total - 3000, 'the card pays only what the gift card doesn’t');
  assert.match(mixed.json.order.method, /^Gift card \+ Card \(MOTO\)/);
  assert.equal((await card(mid.id)).balance, 0);

  // Refunding everything: the card gets its part back, the gift card gets the rest.
  const refund = await call('POST', `${A}/orders/${mixed.json.order.id}/refund`, owner, { amount: total, reason: 'Customer request', notify: false });
  assert.equal(refund.status, 200, JSON.stringify(refund.json));
  assert.equal(fake.refunds.at(-1)!.amount, total - 3000);
  assert.equal((await card(mid.id)).balance, 3000);
  assert.equal(refund.json.giftcards[0].returned, 3000);
  assert.match(refund.json.timeline.at(-1).text, /to the card, \$30\.00 to gift card •••• /);

  // Disabled and expired cards, and gift cards turned off in settings.
  await call('PATCH', `${A}/gift-cards/${mid.id}`, owner, { disabled: true });
  assert.match((await call('POST', `${A}/orders`, owner, { customer: { name: 'Gia Russo' }, lines: [dline('08:00', { adult: 1 })], pay: 'cash', giftCards: [mid.code] })).json.error.message, /disabled/);
  await call('PATCH', `${A}/gift-cards/${big.id}`, owner, { expiresAt: addDays(dayIn('Pacific/Honolulu'), -1) });
  assert.match((await call('POST', `${A}/orders`, owner, { customer: { name: 'Gia Russo' }, lines: [dline('08:00', { adult: 1 })], pay: 'cash', giftCards: [big.code] })).json.error.message, /expired/);
  await call('PATCH', `${A}/gift-cards/${big.id}`, owner, { expiresAt: addDays(dayIn('Pacific/Honolulu'), 30) });
  const s = (await call('GET', `${A}/settings`, owner)).json.settings;
  await call('PATCH', `${A}/settings`, owner, { payments: { ...s.payments, methods: { ...s.payments.methods, giftcards: false } } });
  assert.match((await call('POST', `${A}/orders`, owner, { customer: { name: 'Gia Russo' }, lines: [dline('08:00', { adult: 1 })], pay: 'cash', giftCards: [big.code] })).json.error.message, /aren’t accepted/);
  await call('PATCH', `${A}/settings`, owner, { payments: s.payments });
});
