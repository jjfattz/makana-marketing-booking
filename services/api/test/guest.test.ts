/** Guest booking on websites: the public tour, sessions, quote, hold and checkout routes the booking components call. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPlatform } from '@makana/platform';
import { addDays, dayIn, sampleTours, type Booking, type Order } from '@makana/core';
import { createApi, userForEmail, P } from '../src/app.ts';
import { cancelWords, freeUntil } from '../src/routes/book.ts';

const p = testPlatform(mkdtempSync(join(tmpdir(), 'makana-guest-')));
const api = createApi(p, { origins: ['http://dash.test'] });
const DAY = addDays(dayIn('Pacific/Honolulu'), 4);
const CARD = { number: '4242 4242 4242 4242', exp: '12/34', cvc: '123' };
const SITE_ORIGIN = 'https://kaioceanhawaii.example';

let owner = '';
let A = '';
let accountId = '';
let siteId = '';
let tourId = '';
let B = '';

async function call(method: string, path: string, tok: string, body?: unknown, origin = 'http://dash.test') {
  const res = await api.request(path, { method, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), origin, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json: any = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json, text, headers: res.headers };
}
/** A guest on a customer website: no token, another origin. */
const guest = (method: string, path: string, body?: unknown) => call(method, `${B}${path}`, '', body, SITE_ORIGIN);
/** A guest's request from a given page and IP address, so the per-IP limits on holds and checkout start afresh. */
let ipN = 0;
async function from(origin: string, method: string, path: string, body?: unknown) {
  const res = await api.request(`${B}${path}`, { method, headers: { origin, 'x-forwarded-for': `198.51.100.${++ipN}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const line = (tickets: Record<string, number>, extra: object = {}) => ({ tour: 'turtle-canyon-snorkel', site: siteId, date: DAY, time: '11:00', tickets, ...extra });
const details = (extra: object = {}) => ({
  customer: { name: 'Ava Thompson', email: 'ava@example.com', phone: '+1 808 555 0100', marketing: true },
  answers: { 'turtle-q1': 'Hilton Hawaiian Village' },
  guests: [{ name: '', answers: { 'turtle-q2': 'Strong swimmer' } }, { name: 'Ben Thompson', answers: { 'turtle-q2': 'Non-swimmer', 'turtle-q3': 'M' } }],
  agree: true,
  card: CARD,
  ...extra
});

before(async () => {
  const staffUser = await userForEmail(p, 'staff@makana.example');
  await p.db.update(P.user(staffUser.id), { staff: true });
  const staff = (await p.issuer.issue({ uid: staffUser.id, email: 'staff@makana.example', staff: true })).token;
  const acct = await call('POST', '/v1/hq/accounts', staff, { name: 'Kai Ocean Adventures', handle: 'kai', ownerEmail: 'leilani@kai.example', ownerName: 'Leilani Kahale', invite: false });
  assert.equal(acct.status, 201, JSON.stringify(acct.json));
  accountId = acct.json.id;
  A = `/v1/accounts/${accountId}`;
  B = '/v1/book/kai';
  const u = await userForEmail(p, 'leilani@kai.example');
  owner = (await p.issuer.issue({ uid: u.id, email: 'leilani@kai.example', staff: false })).token;
  // Turtle Canyon: adult $89, child $69, kamaʻāina $76, departures at 8, 11 and 2, 40 seats.
  const t = sampleTours('http://content.test').find((x) => x.slug === 'turtle-canyon-snorkel')!;
  const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = t;
  // No waiver to start with; the waiver test turns it on.
  const made = await call('POST', `${A}/tours`, owner, { ...rest, categoryIds: [], rules: [], closures: [], addons: [], policies: { ...rest.policies, waiver: '' } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  tourId = made.json.id;
  const sites = await call('GET', `${A}/sites`, owner);
  siteId = sites.json[0]?.id ?? (await call('POST', `${A}/sites`, owner, { name: 'Kai Ocean Hawaii' })).json.id;
  assert.ok(siteId);
  // The guests below book from another website, so the business allows it first (Embeds → Allowed sites, #19).
  const allowed = await call('POST', `${A}/sites/${siteId}/embeds/allowed`, owner, { domain: 'https://www.KaiOceanHawaii.example/tours' });
  assert.equal(allowed.status, 201, JSON.stringify(allowed.json));
  assert.deepEqual(allowed.json.allowed.map((x: any) => x.domain), ['www.kaioceanhawaii.example']);
  // Subdomains are included, and the bare domain the tests use is allowed too.
  assert.equal((await call('POST', `${A}/sites/${siteId}/embeds/allowed`, owner, { domain: 'kaioceanhawaii.example' })).status, 201);
});

test('the components script and the booking routes are open to any website', async () => {
  const js = await api.request('/v1/embed.js?account=kai');
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type') ?? '', /javascript/);
  assert.match(await js.text(), /customElements\.define\('makana-calendar'/);
  // A browser asks before posting JSON from another site.
  const pre = await api.request(`${B}/quote`, { method: 'OPTIONS', headers: { origin: SITE_ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
  assert.ok(pre.status === 204 || pre.status === 200, String(pre.status));
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  // The dashboard API still only answers the dashboard.
  const dash = await api.request(`${A}/tours`, { method: 'OPTIONS', headers: { origin: SITE_ORIGIN, 'access-control-request-method': 'GET' } });
  assert.notEqual(dash.headers.get('access-control-allow-origin'), '*');
  assert.notEqual(dash.headers.get('access-control-allow-origin'), SITE_ORIGIN);
});

test('tour details for the booking flow: online tickets, questions, policies and payments', async () => {
  const r = await guest('GET', '/tours/turtle-canyon-snorkel');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.tour.id, tourId);
  assert.equal(r.json.account.name, 'Kai Ocean Adventures');
  assert.deepEqual(r.json.tickets.map((x: any) => x.id), ['adult', 'kamaaina', 'child', 'infant'], 'military is off');
  assert.equal(r.json.tickets.find((x: any) => x.id === 'child').needsAdult, true);
  assert.deepEqual(r.json.questions.map((q: any) => q.label), ['Hotel or vacation rental', 'Swimming ability', 'Fin size', 'Celebrating anything?']);
  assert.equal(r.json.policies.agree, true);
  // The account's own wording for its standard policy.
  assert.match(r.json.policies.cancel.text, /24 hours or more before departure for a full refund/);
  assert.equal(r.json.policies.cancel.short, 'Free cancellation up to 24 hours before');
  assert.equal(r.json.policies.waiver, null);
  assert.deepEqual(r.json.payments, { kind: 'fake', ready: true, publishableKey: '', giftcards: true });
  // By account id and tour id too.
  assert.equal((await call('GET', `/v1/book/${accountId}/tours/${tourId}`, '')).status, 200);
  assert.equal((await guest('GET', '/tours/nope')).status, 404);
  assert.equal((await call('GET', '/v1/book/nobody/tours/turtle-canyon-snorkel', '')).status, 404);
});

test('sessions: seats left and prices, without sessions past the cut-off or closed to online sales', async () => {
  const r = await guest('GET', `/tours/turtle-canyon-snorkel/sessions?from=${DAY}&days=2&site=${siteId}`);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const day = r.json.sessions.filter((s: any) => s.date === DAY);
  assert.deepEqual(day.map((s: any) => s.time), ['08:00', '11:00', '14:00']);
  assert.deepEqual(day.map((s: any) => [s.left, s.price]), [[40, 8900], [40, 8900], [40, 8900]]);
  assert.equal(r.json.priceFor, 'Adult');
  // Point of sale only: hidden from websites, and refused if asked for anyway.
  const s = await call('PUT', `${A}/sessions`, owner, { tourId, date: DAY, time: '14:00', channels: { web: false, pos: true, resale: true } });
  assert.equal(s.status, 200, JSON.stringify(s.json));
  const after = await guest('GET', `/tours/turtle-canyon-snorkel/sessions?from=${DAY}&days=1`);
  assert.deepEqual(after.json.sessions.map((x: any) => x.time), ['08:00', '11:00']);
  const q = await guest('POST', '/quote', { ...line({ adult: 1 }), time: '14:00' });
  assert.equal(q.status, 400);
  // Online sales stop two hours before departure.
  const today = dayIn('Pacific/Honolulu');
  const now = await guest('GET', `/tours/turtle-canyon-snorkel/sessions?from=${today}&days=1`);
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Pacific/Honolulu', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(Date.now() + 2 * 36e5));
  assert.ok(now.json.sessions.filter((x: any) => x.date === today).every((x: any) => x.time > hm), 'nothing inside the cut-off');
});

test('quotes check the website rules: online tickets, children with an adult, group size', async () => {
  const ok = await guest('POST', '/quote', line({ adult: 2, child: 1 }));
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.totals.sub, 2 * 8900 + 6900);
  assert.equal(ok.json.payNow, ok.json.totals.total);
  assert.equal(ok.json.payLater, 0);
  assert.equal((await guest('POST', '/quote', line({ military: 1 }))).status, 400, 'tickets that are off');
  const kid = await guest('POST', '/quote', line({ child: 2 }));
  assert.equal(kid.status, 400);
  assert.match(kid.json.error.message, /with an adult/);
  const big = await guest('POST', '/quote', line({ adult: 16 }));
  assert.equal(big.status, 400);
  assert.match(big.json.error.message, /up to 15 guests online/);
  // A promo code that doesn't exist doesn't fail the quote.
  const bad = await guest('POST', '/quote', line({ adult: 1 }, { promo: 'NOPE' }));
  assert.equal(bad.status, 200);
  assert.match(bad.json.promoError, /isn’t a valid promo code/);
});

test('a hold keeps seats for the guest while they check out, and others see fewer seats', async () => {
  await call('PUT', `${A}/sessions`, owner, { tourId, date: DAY, time: '08:00', cap: 5 });
  const h = await guest('POST', '/holds', { ...line({ adult: 4 }), time: '08:00' });
  assert.equal(h.status, 201, JSON.stringify(h.json));
  assert.ok(h.json.id && Date.parse(h.json.until) > Date.now());
  assert.equal(h.json.minutes, 15);
  const seen = await guest('GET', `/tours/turtle-canyon-snorkel/sessions?from=${DAY}&days=1`);
  assert.equal(seen.json.sessions.find((s: any) => s.time === '08:00').left, 1);
  // Someone else can't take the held seats.
  const other = await guest('POST', '/holds', { ...line({ adult: 2 }), time: '08:00' });
  assert.equal(other.status, 409);
  assert.match(other.json.error.message, /Only 1 seat left/);
  // The holder's own quote still prices all four seats, and they can change their tickets.
  assert.equal((await guest('POST', '/quote', { ...line({ adult: 4 }), time: '08:00', hold: h.json.id })).status, 200);
  const moved = await guest('POST', '/holds', { ...line({ adult: 5 }), time: '08:00', replace: h.json.id });
  assert.equal(moved.status, 201, JSON.stringify(moved.json));
  assert.equal(await p.db.get(P.hold(accountId, h.json.id)), null, 'the old hold is gone');
  // The dashboard counts held seats too.
  const deps = await call('GET', `${A}/departures?date=${DAY}&tourId=${tourId}`, owner);
  assert.equal(deps.json.departures.find((d: any) => d.time === '08:00').held, 5);
  assert.equal((await guest('DELETE', `/holds/${moved.json.id}`)).status, 204);
  const free = await guest('GET', `/tours/turtle-canyon-snorkel/sessions?from=${DAY}&days=1`);
  assert.equal(free.json.sessions.find((s: any) => s.time === '08:00').left, 5);
});

test('checkout pays, books through placeOrder and releases the hold', async () => {
  const h = await guest('POST', '/holds', line({ adult: 1, child: 1 }));
  assert.equal(h.status, 201);
  const mailsBefore = p.mailer.sent.length;
  const r = await guest('POST', '/checkout', { ...line({ adult: 1, child: 1 }), hold: h.json.id, ...details({ note: 'Celebrating a birthday!' }), landing: `${SITE_ORIGIN}/tours/turtle-canyon-snorkel`, utm: 'source=google' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.order.status, 'paid');
  assert.equal(r.json.order.due, 0);
  // What the purchase event sends to the page's GA4 and Meta pixel (#17).
  assert.equal(r.json.order.currency, 'USD');
  assert.equal(typeof r.json.order.tax, 'number');
  assert.ok(r.json.order.tax > 0 && r.json.order.tax < r.json.order.total);
  assert.equal(r.json.email, 'ava@example.com');
  assert.match(r.json.manageUrl, /^http:\/\/api\.test\/b\//);
  assert.equal(await p.db.get(P.hold(accountId, h.json.id)), null, 'hold released');

  const order = (await call('GET', `${A}/orders/${r.json.order.id}`, owner)).json.order as Order;
  assert.equal(order.channel, 'website');
  assert.equal(order.siteId, siteId);
  assert.ok(order.siteDomain);
  assert.equal(order.utm, 'source=google');
  assert.match(order.method, /^Card · Visa ··4242$/);
  assert.equal(order.paid, order.totals.total);
  const charge = p.payments.charges.at(-1)!;
  assert.equal(charge.amount, order.totals.total);
  assert.equal(charge.moto, false, 'the guest paid, not staff');

  const [b] = await p.db.list<Booking>(P.bookings(accountId), { where: [['orderId', '==', order.id]] });
  assert.equal(b.status, 'confirmed');
  assert.equal(b.channel, 'website');
  assert.deepEqual(b.answers, { 'turtle-q1': 'Hilton Hawaiian Village' });
  assert.equal(b.guestNote, 'Celebrating a birthday!');
  assert.deepEqual(b.guests.map((g) => [g.name, g.type, g.answers['turtle-q2']]), [['Ava Thompson', 'Adult', 'Strong swimmer'], ['Ben Thompson', 'Child', 'Non-swimmer']]);

  // The same follow-ups as any other sale: confirmation email, customer, alert.
  assert.ok(p.mailer.sent.slice(mailsBefore).some((x) => x.to === 'ava@example.com' && /You’re booked/.test(x.subject)));
  const customers = (await call('GET', `${A}/customers`, owner)).json;
  const ava = customers.rows.find((x: any) => x.email === 'ava@example.com');
  assert.ok(ava);
  assert.equal(ava.marketing, true);
  const notes = await call('GET', `${A}/notifications`, owner);
  assert.ok(JSON.stringify(notes.json).includes('New booking · Turtle Canyon Snorkel'));
});

test('checkout refuses missing answers, terms and declined cards without booking anything', async () => {
  const before = (await p.db.list<Order>(P.orders(accountId))).length;
  const missing = await guest('POST', '/checkout', { ...line({ adult: 2 }), ...details({ answers: {}, guests: [] }) });
  assert.equal(missing.status, 400);
  assert.match(missing.json.error.message, /Answer “Hotel or vacation rental”/);
  assert.match(missing.json.error.message, /Answer “Swimming ability” for every guest/);
  const terms = await guest('POST', '/checkout', { ...line({ adult: 1 }), ...details({ agree: false, guests: [{ name: '', answers: { 'turtle-q2': 'Strong swimmer' } }] }) });
  assert.equal(terms.status, 400);
  assert.match(terms.json.error.message, /agree/);
  const declined = await guest('POST', '/checkout', { ...line({ adult: 1 }), ...details({ guests: [{ name: '', answers: { 'turtle-q2': 'Strong swimmer' } }], card: { ...CARD, number: '4000 0000 0000 0002' } }) });
  assert.equal(declined.status, 402);
  assert.match(declined.json.error.message, /declined/);
  assert.equal((await p.db.list<Order>(P.orders(accountId))).length, before);
});

test('promo codes and gift cards work at website checkout', async () => {
  assert.equal((await call('POST', `${A}/promos`, owner, { code: 'ALOHA10', kind: 'pct', value: 10 })).status, 201);
  const gc = await call('POST', `${A}/gift-cards`, owner, { amount: 5000, buyer: 'Ava', recipient: 'Ava', email: 'ava@example.com', note: '' });
  assert.equal(gc.status, 201, JSON.stringify(gc.json));
  const q = await guest('POST', '/quote', line({ adult: 2 }, { promo: 'aloha10', giftCards: [gc.json.code] }));
  assert.equal(q.status, 200, JSON.stringify(q.json));
  assert.equal(q.json.promo, 'ALOHA10');
  assert.equal(q.json.discounts[0].amount, 1780);
  assert.equal(q.json.giftcards[0].amount, 5000);
  assert.equal(q.json.payNow, q.json.totals.total - 5000);
  const two = { guests: [{ name: '', answers: { 'turtle-q2': 'Strong swimmer' } }, { name: '', answers: { 'turtle-q2': 'Strong swimmer' } }] };
  const r = await guest('POST', '/checkout', { ...line({ adult: 2 }, { promo: 'ALOHA10', giftCards: [gc.json.code] }), ...details(two) });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const order = (await call('GET', `${A}/orders/${r.json.order.id}`, owner)).json.order as Order;
  assert.equal(order.promo, 'ALOHA10');
  assert.equal(order.giftcards[0].amount, 5000);
  assert.equal(p.payments.charges.at(-1)!.amount, order.totals.total - 5000);
  assert.match(order.method, /^Gift card \+ Card/);
});

test('deposit tours charge the deposit; pay-on-arrival tours book without a charge', async () => {
  const two = { guests: [{ name: '', answers: { 'turtle-q2': 'Strong swimmer' } }, { name: '', answers: { 'turtle-q2': 'Strong swimmer' } }] };
  const rules = (await call('GET', `${A}/tours/${tourId}`, owner)).json.bookingRules;
  await call('PATCH', `${A}/tours/${tourId}`, owner, { bookingRules: { ...rules, payment: 'deposit', deposit: 25 } });
  const q = await guest('POST', '/quote', line({ adult: 2 }));
  assert.equal(q.json.payNow, Math.round(q.json.totals.total * 0.25));
  assert.equal(q.json.payLater, q.json.totals.total - q.json.payNow);
  const dep = await guest('POST', '/checkout', { ...line({ adult: 2 }), ...details(two) });
  assert.equal(dep.status, 201, JSON.stringify(dep.json));
  assert.equal(dep.json.order.status, 'deposit');
  assert.equal(p.payments.charges.at(-1)!.amount, q.json.payNow);
  assert.equal(dep.json.order.paid, q.json.payNow);

  await call('PATCH', `${A}/tours/${tourId}`, owner, { bookingRules: { ...rules, payment: 'later' } });
  const charges = p.payments.charges.length;
  const later = await guest('POST', '/checkout', { ...line({ adult: 2 }), ...details({ ...two, card: undefined }) });
  assert.equal(later.status, 201, JSON.stringify(later.json));
  assert.equal(later.json.order.status, 'awaiting');
  assert.equal(later.json.order.method, 'Pay on arrival');
  assert.equal(p.payments.charges.length, charges, 'nothing charged');
  const [b] = await p.db.list<Booking>(P.bookings(accountId), { where: [['orderId', '==', later.json.order.id]] });
  assert.equal(b.status, 'confirmed', 'the seats are booked, not just held');
  assert.equal(b.holdUntil, null);
  await call('PATCH', `${A}/tours/${tourId}`, owner, { bookingRules: { ...rules, payment: 'full' } });
});

test('waivers: the lead guest signs at checkout and it counts', async () => {
  const t = (await call('GET', `${A}/tours/${tourId}`, owner)).json;
  await call('PATCH', `${A}/tours/${tourId}`, owner, { policies: { ...t.policies, waiver: 'ocean' } });
  const info = await guest('GET', '/tours/turtle-canyon-snorkel');
  assert.equal(info.json.policies.waiver.name, 'Ocean activities release');
  assert.match(info.json.policies.waiver.html, /Release of liability/);
  const one = { guests: [{ name: '', answers: { 'turtle-q2': 'Strong swimmer' } }] };
  const unsigned = await guest('POST', '/checkout', { ...line({ adult: 1 }), ...details(one) });
  assert.equal(unsigned.status, 400);
  assert.match(unsigned.json.error.message, /Sign the Ocean activities release/);
  const r = await guest('POST', '/checkout', { ...line({ adult: 1 }), ...details({ ...one, waiver: { signature: 'Ava Thompson' } }) });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const [b] = await p.db.list<Booking>(P.bookings(accountId), { where: [['orderId', '==', r.json.order.id]] });
  assert.equal(b.guests[0].waiver, true);
  const s = await call('GET', `${A}/settings`, owner);
  assert.equal(s.json.settings.policies.waivers.find((w: any) => w.id === 'ocean').signed, 1);
  const order = (await call('GET', `${A}/orders/${r.json.order.id}`, owner)).json.order as Order;
  assert.ok(order.timeline.some((e) => /Ocean activities release v3 signed by Ava Thompson/.test(e.text)));
  await call('PATCH', `${A}/tours/${tourId}`, owner, { policies: { ...t.policies, waiver: '' } });
});

test('embeds on other sites book as partner embeds', async () => {
  const one = { guests: [{ name: '', answers: { 'turtle-q2': 'Strong swimmer' } }] };
  const r = await guest('POST', '/checkout', { ...line({ adult: 1 }, { site: '' }), ...details({ ...one, customer: { name: 'Kim Lee', email: 'kim@example.com', phone: '+1 808 555 0101' } }) });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const order = (await call('GET', `${A}/orders/${r.json.order.id}`, owner)).json.order as Order;
  assert.equal(order.channel, 'embed');
  assert.equal(order.siteId, '');
  const customers = (await call('GET', `${A}/customers`, owner)).json;
  assert.equal(customers.rows.find((x: any) => x.email === 'kim@example.com').source, 'kaioceanhawaii.example');
});

test('the components only run on allowed sites, the business’s Makana sites and the dashboard (#19)', async () => {
  const tour = (origin?: string) => api.request(`${B}/tours/turtle-canyon-snorkel`, { headers: origin ? { origin } : {} });
  // Another website the business never allowed: refused, with a reason the components recognise.
  const no = await tour('https://copycat.example');
  assert.equal(no.status, 403);
  const body = (await no.json()) as any;
  assert.equal(body.error.details.reason, 'not-allowed');
  assert.match(body.error.message, /copycat\.example/);
  // Allowed: subdomains of an allowed domain, the dashboard, the API itself, no Origin (servers), and the site's own address.
  const ok = await tour('https://book.kaioceanhawaii.example');
  assert.equal(ok.status, 200);
  // Cached answers are kept per origin, so an allowed site's copy never reaches a refused one.
  assert.match(ok.headers.get('vary') ?? '', /origin/i);
  assert.equal((await tour('http://dash.test')).status, 200);
  assert.equal((await tour('http://api.test')).status, 200);
  assert.equal((await tour()).status, 200);
  const site = (await call('GET', `${A}/sites/${siteId}`, owner)).json;
  assert.equal((await tour(`https://${site.domains[0].host}`)).status, 200);
  // A look-alike that only ends with the same letters isn't a subdomain.
  assert.equal((await tour('https://evilkaioceanhawaii.example')).status, 403);
  // Sandboxed frames (the theme editor's preview) send Origin "null": they may read and quote, but not hold or book.
  assert.equal((await tour('null')).status, 200);
  const nullHold = await from('null', 'POST', '/holds', line({ adult: 1 }));
  assert.equal(nullHold.status, 403);
  // A refused site can't hold seats or check out either.
  const held = await from('https://copycat.example', 'POST', '/holds', line({ adult: 1 }));
  assert.equal(held.status, 403);
  const one = { guests: [{ name: '', answers: { 'turtle-q2': 'Strong swimmer' } }] };
  const paid = await from('https://copycat.example', 'POST', '/checkout', { ...line({ adult: 1 }, { site: '' }), ...details(one) });
  assert.equal(paid.status, 403);
  // The components hide themselves on a refusal.
  assert.match(await (await api.request('/v1/embed.js')).text(), /reason === 'not-allowed'/);
});

test('allowed sites: add and remove from the Embeds tab, credited to a reseller partner', async () => {
  const E = `${A}/sites/${siteId}/embeds`;
  const view = await call('GET', E, owner);
  assert.equal(view.status, 200);
  assert.equal(view.json.account, 'kai');
  assert.equal(view.json.script, 'http://api.test/v1/embed.js');
  assert.ok(view.json.tours.some((t: any) => t.slug === 'turtle-canyon-snorkel'));
  assert.ok(view.json.hosted.some((h: any) => h.site === siteId));
  // Not a domain, Makana's own domains, the business's own Makana site, a duplicate, a supplier as the partner.
  assert.equal((await call('POST', `${E}/allowed`, owner, { domain: 'not a domain' })).status, 400);
  assert.equal((await call('POST', `${E}/allowed`, owner, { domain: '10.0.0.1' })).status, 400);
  assert.equal((await call('POST', `${E}/allowed`, owner, { domain: 'makana.marketing' })).status, 400);
  assert.equal((await call('POST', `${E}/allowed`, owner, { domain: 'someone-else.makana.marketing' })).status, 400);
  const site = (await call('GET', `${A}/sites/${siteId}`, owner)).json;
  assert.match((await call('POST', `${E}/allowed`, owner, { domain: site.domains[0].host })).json.error.message, /load there already/);
  assert.equal((await call('POST', `${E}/allowed`, owner, { domain: 'kaioceanhawaii.example' })).status, 409);
  const supplier = await call('POST', `${A}/partners`, owner, { kind: 'supplier', name: 'Reef Co.', commission: 20 });
  assert.equal(supplier.status, 201, JSON.stringify(supplier.json));
  assert.equal((await call('POST', `${E}/allowed`, owner, { domain: 'reef.example', partnerId: supplier.json.id })).status, 400);

  // Halekai Hotel sells on its own site at 10% commission.
  const hotel = await call('POST', `${A}/partners`, owner, { kind: 'reseller', name: 'Halekai Hotel', commission: 10 });
  assert.equal(hotel.status, 201, JSON.stringify(hotel.json));
  const added = await call('POST', `${E}/allowed`, owner, { domain: 'halekaihotel.example', partnerId: hotel.json.id });
  assert.equal(added.status, 201, JSON.stringify(added.json));
  const row = added.json.allowed.find((x: any) => x.domain === 'halekaihotel.example');
  assert.equal(row.partner, 'Halekai Hotel');
  assert.equal(row.addedBy, 'Leilani Kahale');
  assert.ok(added.json.resellers.some((x: any) => x.id === hotel.json.id));
  assert.ok(!added.json.resellers.some((x: any) => x.id === supplier.json.id));

  const one = { guests: [{ name: '', answers: { 'turtle-q2': 'Strong swimmer' } }] };
  const r = await from('https://www.halekaihotel.example', 'POST', '/checkout', { ...line({ adult: 1 }, { site: '' }), ...details({ ...one, customer: { name: 'Noah Fischer', email: 'noah@example.de', phone: '+49 30 5550 1847' } }) });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const order = (await call('GET', `${A}/orders/${r.json.order.id}`, owner)).json.order as Order;
  assert.equal(order.channel, 'embed');
  assert.equal(order.partnerId, hotel.json.id);
  assert.equal(order.partner, 'Halekai Hotel');
  assert.equal(order.commission, Math.round(order.totals.total * 0.1));
  const customers = (await call('GET', `${A}/customers`, owner)).json;
  assert.equal(customers.rows.find((x: any) => x.email === 'noah@example.de').source, 'Halekai Hotel (embed)');

  // A paused reseller isn't credited, though the site stays allowed.
  await call('PATCH', `${A}/partners/${hotel.json.id}`, owner, { status: 'paused' });
  const r2 = await from('https://halekaihotel.example', 'POST', '/checkout', { ...line({ adult: 1 }, { site: '' }), ...details({ ...one, customer: { name: 'Ida Fischer', email: 'ida@example.de', phone: '+49 30 5550 1848' } }) });
  assert.equal(r2.status, 201, JSON.stringify(r2.json));
  assert.equal(((await call('GET', `${A}/orders/${r2.json.order.id}`, owner)).json.order as Order).partnerId, '');

  // Removing it stops the components there at once, and both changes are in the audit log.
  const gone = await call('DELETE', `${E}/allowed/halekaihotel.example`, owner);
  assert.equal(gone.status, 200);
  assert.ok(!gone.json.allowed.some((x: any) => x.domain === 'halekaihotel.example'));
  assert.equal((await api.request(`${B}/tours/turtle-canyon-snorkel`, { headers: { origin: 'https://halekaihotel.example' } })).status, 403);
  assert.equal((await call('DELETE', `${E}/allowed/halekaihotel.example`, owner)).status, 404);
  const log = (await call('GET', `${A}/audit`, owner)).json;
  const whats = (Array.isArray(log) ? log : log.rows ?? log.entries ?? []).map((x: any) => x.what).join('\n');
  assert.match(whats, /Allowed booking components on halekaihotel\.example · credited to Halekai Hotel/);
  assert.match(whats, /Stopped allowing booking components on halekaihotel\.example/);
});

test('cancellation wording guests read', () => {
  assert.equal(cancelWords({ summary: '', tiers: [{ hours: 24, pct: 100 }, { hours: 12, pct: 50 }, { hours: 0, pct: 0 }] }), 'Full refund if you cancel at least 24 hours before. 50% refund if you cancel at least 12 hours before. No refund after that.');
  assert.equal(cancelWords({ summary: 'Call us.', tiers: [{ hours: 0, pct: 0 }] }), 'Call us.');
  assert.equal(cancelWords({ summary: '', tiers: [{ hours: 0, pct: 0 }] }), 'Bookings can’t be refunded.');
  assert.equal(freeUntil({ tiers: [{ hours: 72, pct: 100 }, { hours: 0, pct: 0 }] }), 'Free cancellation up to 3 days before');
  assert.equal(freeUntil({ tiers: [{ hours: 0, pct: 0 }] }), '');
});
