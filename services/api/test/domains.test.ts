/** Custom domains: records, DNS checks, certificates, the edge, Force HTTPS and HSTS, alerts, and reserved handles. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPlatform, type Platform } from '@makana/platform';
import { apexOf, isReservedHandle, normalizeHost, relativeName, type Domain, type Site } from '@makana/core';
import { createApi, runJobs, userForEmail, P } from '../src/app.ts';
import { createEdge } from '../../edge/src/app.ts';
import { checkDue, primaryOf } from '../src/domains.ts';

const p = testPlatform(mkdtempSync(join(tmpdir(), 'makana-domains-')));
const api = createApi(p, { origins: ['http://dash.test'] });
// The edge as it runs in production: redirects and HSTS only happen there.
const prodEdge = createEdge({ ...p, config: { ...p.config, env: 'prod' } } as Platform, { cacheMs: 0 });

let staff = '';
let owner = '';
let A = '';
let acctId = '';
let siteId = '';

async function token(email: string, isStaff = false) {
  const u = await userForEmail(p, email);
  if (isStaff) await p.db.update(P.user(u.id), { staff: true });
  return (await p.issuer.issue({ uid: u.id, email, staff: isStaff })).token;
}
async function call(method: string, path: string, tok: string, body?: unknown) {
  const res = await api.request(path, { method, headers: { authorization: `Bearer ${tok}`, origin: 'http://dash.test', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json: any = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* text */
  }
  return { status: res.status, json };
}
const site = async () => (await p.db.get<Site>(P.site(acctId, siteId)))!;
const primary = async () => primaryOf(await site(), 'makana.marketing');
const dom = async (host: string) => (await site()).domains.find((d) => d.host === host)!;
/** Adds a domain's records to the test DNS, as its owner would at their registrar. */
async function addRecords(d: Domain, only?: (type: string, purpose: string) => boolean) {
  for (const r of d.records ?? []) {
    if (!r.value || (only && !only(r.type, r.purpose))) continue;
    const key = ({ A: 'a', AAAA: 'aaaa', CNAME: 'cname', TXT: 'txt' } as const)[r.type];
    const cur = await p.dns.lookup(r.name);
    await p.dns.set(r.name, { [key]: [...cur[key], r.value] });
  }
}
const edgeGet = (host: string, path = '/', proto = 'https') => prodEdge.request(`http://${host}${path}`, { headers: { host, 'x-forwarded-proto': proto } });

before(async () => {
  staff = await token('staff@makana.example', true);
  const acct = await call('POST', '/v1/hq/accounts', staff, { name: 'Kona Night Dives', handle: 'kona', ownerEmail: 'owner@kona.example', ownerName: 'Kawika Kona', invite: false });
  assert.equal(acct.status, 201, JSON.stringify(acct.json));
  acctId = acct.json.id;
  A = `/v1/accounts/${acctId}`;
  owner = await token('owner@kona.example');
  const s = await call('POST', `${A}/sites`, owner, { name: 'Kona Night Dives', handle: 'kona-night-dives' });
  assert.equal(s.status, 201, JSON.stringify(s.json));
  siteId = s.json.id;
  const pub = await call('POST', `${A}/sites/${siteId}/publish`, owner);
  assert.equal(pub.status, 200, JSON.stringify(pub.json));
});

test('host names: cleaning what people type, apex and relative names', () => {
  assert.equal(normalizeHost('https://www.KonaNightDives.com/tours?x=1'), 'www.konanightdives.com');
  assert.equal(normalizeHost('konanightdives.com.'), 'konanightdives.com');
  assert.equal(normalizeHost('localhost'), null);
  assert.equal(normalizeHost('10.0.0.1'), null);
  assert.equal(normalizeHost('my site.com'), null);
  assert.equal(normalizeHost('shop.example.com'), null);
  assert.equal(apexOf('www.konanightdives.com'), 'konanightdives.com');
  assert.equal(apexOf('book.kona.co.uk'), 'kona.co.uk');
  assert.equal(relativeName('_makana.konanightdives.com', 'konanightdives.com'), '_makana');
  assert.equal(relativeName('konanightdives.com', 'konanightdives.com'), '@');
});

test('handles that look like Makana’s own are reserved everywhere a free address is chosen', async () => {
  for (const h of ['www', 'app', 'api', 'admin', 'help', 'support', 'mail', 'status', 'login', 'makana', 'makana-help']) assert.ok(isReservedHandle(h), h);
  for (const h of ['kona-night-dives', 'makana-tours', 'helpful-hawaii']) assert.ok(!isReservedHandle(h), h);

  const made = await call('POST', `${A}/sites`, owner, { name: 'Help', handle: 'help' });
  assert.equal(made.status, 400);
  assert.match(made.json.error.message, /kept for Makana/);
  // A handle made from the name skips reserved ones.
  const gen = await call('POST', `${A}/sites`, owner, { name: 'Support' });
  assert.equal(gen.status, 201, JSON.stringify(gen.json));
  assert.equal(gen.json.handle, 'support-2');

  const req = { id: 'req-reserved', business: 'Status Tours', name: 'Pua', email: 'pua@status.example', phone: '808-555-0100', website: '', type: 'operator', status: 'new', note: '', checks: { website: false, email: false, phone: true, business: false }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  await p.db.set(P.request(req.id), req);
  const approve = await call('POST', `/v1/hq/requests/${req.id}/approve`, staff, { plan: 'starter', siteHandle: 'status' });
  assert.equal(approve.status, 400);
  assert.match(approve.json.error.message, /kept for Makana/);
  assert.equal((await p.db.get<{ status: string }>(P.request(req.id)))!.status, 'new');
});

test('the bare site domain redirects to Makana’s website', async () => {
  for (const host of ['makana.marketing', 'www.makana.marketing']) {
    const res = await edgeGet(host, '/anything');
    assert.equal(res.status, 301);
    assert.equal(res.headers.get('location'), 'https://makanamarketing.com');
  }
});

test('connecting a domain: records, checks, certificate, live', async () => {
  for (const bad of ['makana.marketing', 'shop.makana.marketing', 'app.makanamarketing.com', 'nope']) {
    const r = await call('POST', `${A}/sites/${siteId}/domains`, owner, { host: bad });
    assert.equal(r.status, 400, bad);
  }
  const res = await call('POST', `${A}/sites/${siteId}/domains`, owner, { host: 'KonaNightDives.com', www: true });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  const apex = await dom('konanightdives.com');
  const www = await dom('www.konanightdives.com');
  assert.equal(apex.status, 'pending-dns');
  assert.equal(apex.primary, true);
  assert.equal(www.primary, false);
  assert.equal(apex.token, www.token, 'a domain and its www share one TXT record');
  // Visitors stay on the free address until the domain is live.
  assert.equal(await primary(), 'kona-night-dives.makana.marketing');

  // The real targets: the load balancer's addresses, the free address for www, and the certificate's CNAME.
  const recs = Object.fromEntries(apex.records!.map((r) => [`${r.type} ${relativeName(r.name, 'konanightdives.com')}`, r]));
  assert.equal(recs['A @'].value, '192.0.2.80');
  assert.equal(recs['AAAA @'].value, '2001:db8::80');
  assert.equal(recs['AAAA @'].required, false);
  assert.equal(recs['TXT _makana'].value, `makana-verify=${apex.token}`);
  assert.match(recs['CNAME _acme-challenge'].value, /authorize/);
  assert.equal(www.records!.find((r) => r.purpose === 'point')!.value, 'kona-night-dives.makana.marketing');
  assert.ok(apex.records!.every((r) => !r.found));
  // Not served until it's live.
  assert.equal(await p.db.get(P.host('konanightdives.com')), null);

  // The A record still has the old host's address too: found, but flagged.
  await p.dns.set('konanightdives.com', { a: ['198.51.100.7'] });
  await addRecords(apex);
  let checked = await call('POST', `${A}/sites/${siteId}/domains/konanightdives.com/check`, owner);
  assert.equal(checked.status, 200, JSON.stringify(checked.json));
  let d = await dom('konanightdives.com');
  assert.equal(d.status, 'pending-dns');
  assert.ok(d.verifiedAt, 'the TXT record proves ownership');
  assert.match(d.problem!, /198\.51\.100\.7/);
  assert.deepEqual(d.records!.find((r) => r.type === 'A')!.other, ['198.51.100.7']);

  await p.dns.set('konanightdives.com', { a: ['192.0.2.80'] });
  await addRecords(www);
  checked = await call('POST', `${A}/sites/${siteId}/domains/konanightdives.com/check`, owner);
  // Test certificates are issued at once, so the check goes straight from requested to live.
  d = await dom('konanightdives.com');
  assert.equal(d.status, 'active', JSON.stringify(d));
  assert.ok(d.liveAt && d.certExpiresAt);
  assert.equal((await dom('www.konanightdives.com')).status, 'active');
  assert.equal(await primary(), 'konanightdives.com');

  const host = await p.db.get<{ siteId: string; primary: string; https: boolean; hsts: boolean }>(P.host('konanightdives.com'));
  assert.equal(host!.siteId, siteId);
  assert.equal(host!.primary, 'konanightdives.com');
  const free = await p.db.get<{ primary: string }>(P.host('kona-night-dives.makana.marketing'));
  assert.equal(free!.primary, 'konanightdives.com', 'the free address now redirects to the domain');
  const notes = await p.db.list<{ title: string }>(P.notifications(acctId));
  assert.ok(notes.some((n) => n.title === 'konanightdives.com is live'));
  const hqLog = (await p.db.list<{ who: string; what: string }>(P.hqAudits())).map((x) => `${x.who}: ${x.what}`);
  assert.ok(hqLog.includes('System: Certificate issued · konanightdives.com'), 'HQ’s audit log records the certificate');
});

test('the edge serves the domain, redirects to the primary, forces HTTPS and sends HSTS', async () => {
  let res = await edgeGet('konanightdives.com');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000');
  res = await edgeGet('www.konanightdives.com', '/tours');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://konanightdives.com/tours');
  res = await edgeGet('kona-night-dives.makana.marketing');
  assert.equal(res.headers.get('location'), 'https://konanightdives.com/');
  res = await edgeGet('konanightdives.com', '/about', 'http');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://konanightdives.com/about');

  const off = await call('PATCH', `${A}/sites/${siteId}`, owner, { security: { forceHttps: false, hsts: false } });
  assert.equal(off.status, 200, JSON.stringify(off.json));
  res = await edgeGet('konanightdives.com', '/', 'http');
  assert.equal(res.status, 200);
  res = await edgeGet('konanightdives.com');
  assert.equal(res.headers.get('strict-transport-security'), null);
  await call('PATCH', `${A}/sites/${siteId}`, owner, { security: { forceHttps: true, hsts: true } });
});

test('a live domain that stops pointing at Makana raises one alert after repeated misses, and recovers', async () => {
  await p.dns.set('konanightdives.com', { a: ['198.51.100.7'] });
  for (let i = 0; i < 2; i++) await call('POST', `${A}/sites/${siteId}/domains/konanightdives.com/check`, owner);
  assert.equal((await dom('konanightdives.com')).status, 'active', 'one or two bad lookups don’t take a site down');
  await call('POST', `${A}/sites/${siteId}/domains/konanightdives.com/check`, owner);
  let d = await dom('konanightdives.com');
  assert.equal(d.status, 'error');
  assert.match(d.problem!, /198\.51\.100\.7/);
  // Still served, so a DNS mistake doesn't also break the redirect from the free address.
  assert.ok(await p.db.get(P.host('konanightdives.com')));
  const alerts = (await p.db.list<{ title: string; events: string[] }>(P.notifications(acctId))).filter((n) => n.events.includes('domain'));
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].title, 'Problem with konanightdives.com');

  await p.dns.set('konanightdives.com', { a: ['192.0.2.80'] });
  await call('POST', `${A}/sites/${siteId}/domains/konanightdives.com/check`, owner);
  d = await dom('konanightdives.com');
  assert.equal(d.status, 'active');
  assert.equal(d.problem, null);
});

test('a failed certificate is an error with Google’s reason; Check again asks for a new one', async () => {
  const add = await call('POST', `${A}/sites/${siteId}/domains`, owner, { host: 'book.konadives.com' });
  assert.equal(add.status, 201, JSON.stringify(add.json));
  let d = await dom('book.konadives.com');
  assert.equal(d.primary, false, 'the site already has a primary domain');
  assert.equal(d.records!.find((r) => r.purpose === 'point')!.type, 'CNAME');
  await addRecords(d);
  await p.certs.fail('book.konadives.com', 'CAA record doesn’t allow Google to issue');
  // The job runner picks it up: the certificate is requested, then found failed.
  await p.certs.attach('book.konadives.com');
  await p.db.update(P.site(acctId, siteId), { domains: (await site()).domains.map((x) => (x.host === 'book.konadives.com' ? { ...x, status: 'issuing-certificate' } : x)) });
  await runJobs(p);
  d = await dom('book.konadives.com');
  assert.equal(d.status, 'error');
  assert.match(d.problem!, /CAA/);
  assert.ok((await p.db.list<{ who: string; what: string }>(P.hqAudits())).some((x) => x.who === 'System' && /^SSL certificate failed for book\.konadives\.com · CAA/.test(x.what)));
  assert.equal(await p.db.get(P.host('book.konadives.com')), null, 'never live, so never served');
  const alerts = (await p.db.list<{ title: string }>(P.notifications(acctId))).filter((n) => n.title.startsWith('SSL certificate failed'));
  assert.equal(alerts.length, 1);

  await call('POST', `${A}/sites/${siteId}/domains/book.konadives.com/check`, owner);
  d = await dom('book.konadives.com');
  assert.equal(d.status, 'active', JSON.stringify(d));
});

test('primary, removal, the records email, HQ’s domain list and who can change domains', async () => {
  const prim = await call('POST', `${A}/sites/${siteId}/domains/book.konadives.com/primary`, owner);
  assert.equal(prim.status, 200);
  assert.equal(await primary(), 'book.konadives.com');
  assert.equal((await p.db.get<{ primary: string }>(P.host('konanightdives.com')))!.primary, 'book.konadives.com');

  const mail = await call('POST', `${A}/sites/${siteId}/domains/konanightdives.com/email`, owner, { to: 'web@kona.example', note: 'Mahalo!' });
  assert.equal(mail.status, 200, JSON.stringify(mail.json));
  const sent = p.mailer.sent.at(-1)!;
  assert.equal(sent.to, 'web@kona.example');
  assert.match(sent.text, /A\s+@\s+192\.0\.2\.80/);
  assert.match(sent.text, /CNAME\s+www\s+kona-night-dives\.makana\.marketing/);
  assert.match(sent.text, /Mahalo!/);

  const rm = await call('DELETE', `${A}/sites/${siteId}/domains/book.konadives.com`, owner);
  assert.equal(rm.status, 200, JSON.stringify(rm.json));
  assert.equal(await p.db.get(P.host('book.konadives.com')), null);
  assert.equal((await p.certs.status('book.konadives.com')).state, 'none', 'its certificate is removed');
  // Without its primary, the site falls back to the free address.
  assert.equal(await primary(), 'kona-night-dives.makana.marketing');
  const freeRm = await call('DELETE', `${A}/sites/${siteId}/domains/kona-night-dives.makana.marketing`, owner);
  assert.equal(freeRm.status, 400);

  // Another account can't take a connected domain.
  const other = await call('POST', '/v1/hq/accounts', staff, { name: 'Other Co', handle: 'other-co', ownerEmail: 'o@other.example', invite: false, site: true });
  const otherOwner = await token('o@other.example');
  const otherSite = (await call('GET', `/v1/accounts/${other.json.id}/sites`, otherOwner)).json[0];
  const steal = await call('POST', `/v1/accounts/${other.json.id}/sites/${otherSite.id}/domains`, otherOwner, { host: 'konanightdives.com' });
  assert.equal(steal.status, 409);

  const list = await call('GET', '/v1/hq/domains', staff);
  const row = list.json.find((x: { host: string }) => x.host === 'konanightdives.com');
  assert.equal(row.status, 'active');
  assert.ok(row.liveAt && row.records.length);
  const retry = await call('POST', '/v1/hq/domains/check', staff, { accountId: acctId, siteId, host: 'konanightdives.com' });
  assert.equal(retry.status, 200, JSON.stringify(retry.json));

  // Domains & services: locally the Cloud Run numbers are sample numbers, and say so.
  const svc = await call('GET', '/v1/hq/services', staff);
  assert.equal(svc.status, 200);
  assert.equal(svc.json.sample, true);
  assert.equal(svc.json.certs, 'local');
  assert.deepEqual(svc.json.services.slice(0, 3).map((x: { n: string; health: string }) => [x.n, x.health]), [['api', 'Healthy'], ['auth', 'Healthy'], ['edge', 'Healthy']]);
  const certRow = svc.json.services.find((x: { n: string }) => x.n === 'domain-certs');
  assert.match(certRow.inst, /^\d+ certs? · simulated$/);
  assert.equal((await call('GET', '/v1/hq/services', owner)).status, 403, 'staff only');

  const captain = await token('captain@kona.example');
  await p.db.set(P.member(acctId, (await userForEmail(p, 'captain@kona.example')).id), { uid: (await userForEmail(p, 'captain@kona.example')).id, email: 'captain@kona.example', name: 'Captain', role: 'captain', status: 'active', createdAt: new Date().toISOString() });
  const denied = await call('POST', `${A}/sites/${siteId}/domains`, captain, { host: 'another.com' });
  assert.equal(denied.status, 403);
});

test('when domains are checked', () => {
  const now = Date.parse('2026-12-11T12:00:00Z');
  const ago = (m: number) => new Date(now - m * 6e4).toISOString();
  const d = (x: Partial<Domain>): Domain => ({ host: 'x.com', primary: false, status: 'pending-dns', managed: false, ...x });
  assert.equal(checkDue(d({ managed: true, status: 'active' }), now), false);
  assert.equal(checkDue(d({ addedAt: ago(10), checkedAt: ago(1) }), now), false);
  assert.equal(checkDue(d({ addedAt: ago(10), checkedAt: ago(3) }), now), true);
  assert.equal(checkDue(d({ addedAt: ago(5 * 1440), checkedAt: ago(10) }), now), false, 'pending for days: hourly');
  assert.equal(checkDue(d({ status: 'active', checkedAt: ago(30) }), now), false);
  assert.equal(checkDue(d({ status: 'active', checkedAt: ago(60) }), now), true);
});
