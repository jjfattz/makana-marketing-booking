/** Webhooks: which changes send which events, signatures, retries after a failed send, and the 7-day success rate. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPlatform } from '@makana/platform';
import { addDays, dayIn, sampleTours } from '@makana/core';
import { createApi, userForEmail, P } from '../src/app.ts';
import { retryDue, settle, transport, type Delivery } from '../src/webhooks.ts';

const p = testPlatform(mkdtempSync(join(tmpdir(), 'makana-webhooks-')));
const api = createApi(p, { origins: ['http://dash.test'] });
const DAY = addDays(dayIn('Pacific/Honolulu'), 3);

let owner = '';
let A = '';
let a = '';
let tourId = '';

/** Every request the webhooks tried to send; `answer` picks the HTTP status each one gets. */
const sent: { url: string; headers: Record<string, string>; body: string }[] = [];
let answer = (_url: string, _n: number) => 200;
const realSend = transport.send;

async function call(method: string, path: string, body?: unknown) {
  const res = await api.request(path, { method, headers: { authorization: `Bearer ${owner}`, origin: 'http://dash.test', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, json: (await res.json()) as any };
}
/** Events sent to one endpoint, oldest first, after waiting for the first tries to finish. */
async function eventsTo(url: string) {
  await settle();
  return sent.filter((s) => s.url === url).map((s) => JSON.parse(s.body));
}
const hookRow = async (id: string) => (await call('GET', `${A}/webhooks`)).json.find((w: any) => w.id === id);

before(async () => {
  transport.send = async (url, init) => {
    sent.push({ url, ...init });
    return answer(url, sent.filter((s) => s.url === url).length);
  };
  const staffUser = await userForEmail(p, 'staff@makana.example');
  await p.db.update(P.user(staffUser.id), { staff: true });
  const staff = (await p.issuer.issue({ uid: staffUser.id, email: staffUser.email, staff: true })).token;
  const res = await api.request('/v1/hq/accounts', { method: 'POST', headers: { authorization: `Bearer ${staff}`, origin: 'http://dash.test', 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Kai Ocean Adventures', handle: 'kai', ownerEmail: 'leilani@kai.example', ownerName: 'Leilani Kahale', invite: false }) });
  const acct: any = await res.json();
  assert.equal(res.status, 201, JSON.stringify(acct));
  a = acct.id;
  A = `/v1/accounts/${a}`;
  const u = await userForEmail(p, 'leilani@kai.example');
  owner = (await p.issuer.issue({ uid: u.id, email: u.email })).token;
  const t = sampleTours('http://content.test').find((x) => x.slug === 'turtle-canyon-snorkel')!;
  const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = t;
  const made = await call('POST', `${A}/tours`, { ...rest, categoryIds: [], rules: [], closures: [], addons: [] });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  tourId = made.json.id;
});
after(() => {
  transport.send = realSend;
});

test('endpoints must use https, and the list never shows the signing secret', async () => {
  assert.equal((await call('POST', `${A}/webhooks`, { url: 'http://ops.example/hook', events: ['order.paid'] })).status, 400);
  const w = await call('POST', `${A}/webhooks`, { url: 'https://ops.example/secret-check', events: ['order.paid'] });
  assert.equal(w.status, 201);
  assert.match(w.json.secret, /^whsec_/);
  const row = await hookRow(w.json.id);
  assert.equal(row.secret, undefined);
  assert.deepEqual([row.success7, row.sent7, row.retrying], [null, 0, 0]);
  await call('DELETE', `${A}/webhooks/${w.json.id}`);
});

test('sales, payments, changes, check-in, cancellations and session changes each send their event, signed', async () => {
  const url = 'https://ops.example/all';
  const w = await call('POST', `${A}/webhooks`, { url, events: ['order.created', 'order.paid', 'order.refunded', 'order.cancelled', 'booking.created', 'booking.updated', 'booking.checked_in', 'customer.created', 'availability.changed'] });
  const secret: string = w.json.secret;

  // A cash sale to a new customer.
  const sale = await call('POST', `${A}/orders`, { customer: { name: 'Sofia Reyes', email: 'sofia@example.com' }, lines: [{ tourId, date: DAY, time: '08:00', tickets: { adult: 2 } }], pay: 'cash' });
  assert.equal(sale.status, 201, JSON.stringify(sale.json));
  const oid = sale.json.order.id;
  const bid = sale.json.bookings[0].id;
  let got = await eventsTo(url);
  assert.deepEqual(got.map((e) => e.type).sort(), ['booking.created', 'customer.created', 'order.created', 'order.paid']);
  const created = got.find((e) => e.type === 'order.created');
  assert.equal(created.account, a);
  assert.equal(created.data.order.id, oid);
  assert.equal(created.data.bookings[0].id, bid);
  assert.equal(got.find((e) => e.type === 'order.paid').data.amount, sale.json.order.paid);
  assert.equal(got.find((e) => e.type === 'customer.created').data.customer.email, 'sofia@example.com');

  // The signature is an HMAC of "<t>.<body>" with the endpoint's secret, and the event type rides in a header.
  const one = sent.find((s) => s.url === url)!;
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(one.headers['makana-signature']!);
  assert.ok(m, one.headers['makana-signature']);
  assert.ok(Math.abs(Number(m[1]) - Date.now() / 1000) < 60);
  assert.equal(m[2], createHmac('sha256', secret).update(`${m[1]}.${one.body}`).digest('hex'));
  assert.equal(one.headers['makana-event'], JSON.parse(one.body).type);
  assert.notEqual(createHmac('sha256', 'whsec_wrong').update(`${m[1]}.${one.body}`).digest('hex'), m[2]);

  // The same customer again is not a new customer.
  const before = sent.length;
  await call('POST', `${A}/orders`, { customer: { name: 'Sofia Reyes', email: 'sofia@example.com' }, lines: [{ tourId, date: DAY, time: '08:00', tickets: { adult: 1 } }], pay: 'cash' });
  await settle();
  assert.ok(!sent.slice(before).some((s) => JSON.parse(s.body).type === 'customer.created'));

  // Reschedule, then check in (twice: only the first sends).
  sent.length = 0;
  assert.equal((await call('POST', `${A}/bookings/${bid}/reschedule`, { date: DAY, time: '11:00', notify: false })).status, 200);
  await call('POST', `${A}/bookings/${bid}/checkin`, { all: true });
  await call('POST', `${A}/bookings/${bid}/checkin`, { all: true });
  got = await eventsTo(url);
  assert.deepEqual(got.map((e) => e.type), ['booking.updated', 'booking.checked_in']);
  assert.equal(got[0].data.change, 'rescheduled');
  assert.deepEqual(got[0].data.from, { date: DAY, time: '08:00' });
  assert.equal(got[0].data.booking.time, '11:00');
  assert.equal(got[1].data.booking.status, 'checked-in');

  // A payment link sale, paid later: booking.updated (confirmed) with order.paid.
  sent.length = 0;
  const link = await call('POST', `${A}/orders`, { customer: { name: 'Mele Akana', phone: '(808) 555-0199' }, lines: [{ tourId, date: DAY, time: '14:00', tickets: { adult: 1 } }], pay: 'link' });
  got = await eventsTo(url);
  assert.ok(!got.some((e) => e.type === 'order.paid'), 'nothing paid yet');
  sent.length = 0;
  assert.equal((await call('POST', `${A}/orders/${link.json.order.id}/pay`, { how: 'cash', cashKind: 'Cash' })).status, 200);
  got = await eventsTo(url);
  assert.deepEqual(got.map((e) => e.type).sort(), ['booking.updated', 'order.paid']);
  assert.equal(got.find((e) => e.type === 'booking.updated').data.change, 'confirmed');

  // Cancelling the first order refunds it.
  sent.length = 0;
  assert.equal((await call('POST', `${A}/orders/${oid}/cancel`, { refund: 'full', reason: 'Change of plans', notify: false })).status, 200);
  got = await eventsTo(url);
  assert.deepEqual(got.map((e) => e.type).sort(), ['booking.updated', 'order.cancelled', 'order.refunded']);
  const cancelled = got.find((e) => e.type === 'order.cancelled');
  assert.equal(cancelled.data.bookings[0].status, 'cancelled');
  assert.equal(cancelled.data.amount, got.find((e) => e.type === 'order.refunded').data.amount);

  // Closing a session; changing only its guide sends nothing.
  sent.length = 0;
  assert.equal((await call('PUT', `${A}/sessions`, { tourId, date: DAY, time: '08:00', closed: true })).status, 200);
  assert.equal((await call('PUT', `${A}/sessions`, { tourId, date: DAY, time: '08:00', guide: 'Keoni' })).status, 200);
  got = await eventsTo(url);
  assert.deepEqual(got.map((e) => e.type), ['availability.changed']);
  assert.equal(got[0].data.tourId, tourId);
  assert.deepEqual([got[0].data.sessions[0].date, got[0].data.sessions[0].time, got[0].data.sessions[0].closed], [DAY, '08:00', true]);

  // Cancelling a departure for weather.
  sent.length = 0;
  assert.equal((await call('POST', `${A}/sessions/cancel`, { tourId, date: DAY, time: '14:00', reason: 'Weather', notify: false })).status, 200);
  got = await eventsTo(url);
  assert.ok(got.some((e) => e.type === 'order.cancelled'));
  assert.ok(got.some((e) => e.type === 'availability.changed' && e.data.sessions[0].time === '14:00' && e.data.sessions[0].closed));

  // Paused endpoints get nothing.
  await call('PATCH', `${A}/webhooks/${w.json.id}`, { on: false });
  sent.length = 0;
  await call('POST', `${A}/customers`, { name: 'Kalani Wong' });
  assert.equal((await eventsTo(url)).length, 0);
  await call('PATCH', `${A}/webhooks/${w.json.id}`, { on: true });
  await call('POST', `${A}/customers`, { name: 'Noe Kealoha' });
  assert.deepEqual((await eventsTo(url)).map((e) => e.type), ['customer.created']);

  const row = await hookRow(w.json.id);
  assert.equal(row.success7, 1);
  assert.ok(row.sent7 >= 15);
  assert.equal(row.lastStatus, 200);
  await call('DELETE', `${A}/webhooks/${w.json.id}`);
});

test('a send that gets a 503 is retried later, and the success rate counts both tries', async () => {
  const url = 'https://hooks.zapier.example/catch/1';
  const w = await call('POST', `${A}/webhooks`, { url, events: ['order.paid'] });
  answer = (u, n) => (u === url && n === 1 ? 503 : 200);
  sent.length = 0;
  await call('POST', `${A}/orders`, { customer: { name: 'Ana Silva' }, lines: [{ tourId, date: DAY, time: '11:00', tickets: { adult: 1 } }], pay: 'cash' });
  assert.equal((await eventsTo(url)).length, 1);

  let row = await hookRow(w.json.id);
  assert.deepEqual([row.success7, row.sent7, row.retrying, row.lastStatus], [0, 1, 1, 503]);
  const [waiting] = await p.db.list<Delivery>(P.deliveries(a));
  assert.equal(waiting!.attempts, 1);
  assert.ok(waiting!.nextAt > Date.now() + 50e3, 'the first retry waits about a minute');

  // Not due yet: nothing happens.
  assert.equal(await retryDue(p, a), 0);
  // A minute later the job runner sends it again, with the same event and a fresh signature.
  assert.equal(await retryDue(p, a, Date.now() + 61e3), 1);
  const both = sent.filter((s) => s.url === url);
  assert.equal(both.length, 2);
  assert.equal(both[1]!.body, both[0]!.body);
  assert.equal((await p.db.list<Delivery>(P.deliveries(a))).length, 0, 'delivered, so nothing waits');

  row = await hookRow(w.json.id);
  assert.deepEqual([row.success7, row.sent7, row.retrying, row.lastStatus], [0.5, 2, 0, 200]);
  answer = () => 200;
});

test('a send that keeps failing is dropped after the last retry', async () => {
  const url = 'https://down.example/hook';
  const w = await call('POST', `${A}/webhooks`, { url, events: ['customer.created'] });
  answer = (u) => (u === url ? 500 : 200);
  await call('POST', `${A}/customers`, { name: 'Ikaika Lee' });
  await settle();
  let t = Date.now();
  for (let i = 0; i < 5; i++) {
    t += 9 * 36e5;
    assert.equal(await retryDue(p, a, t), 1);
  }
  assert.equal(await retryDue(p, a, t + 9 * 36e5), 0);
  assert.equal(sent.filter((s) => s.url === url).length, 6);
  const row = await hookRow(w.json.id);
  assert.deepEqual([row.success7, row.sent7, row.retrying], [0, 6, 0]);
  answer = () => 200;
});
