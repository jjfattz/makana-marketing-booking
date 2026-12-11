/** Website visits: the beacon on published pages, what counts, batched writes, and visits and booking rate per site and page. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPlatform } from '@makana/platform';
import { addDays, dayIn, type Account, type Order } from '@makana/core';
import { createApi, userForEmail, P } from '../src/app.ts';
import { MAX_PAGES, OTHER_PAGES, VisitCounter, isBot, mergeDay, pagePath, siteTraffic, type DayStats } from '../src/visits.ts';

const p = testPlatform(mkdtempSync(join(tmpdir(), 'makana-visits-')));
const visits = new VisitCounter(p, { everyMs: 60 * 60_000 });
const api = createApi(p, { origins: ['http://dash.test'], visits });
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TZ = 'Pacific/Honolulu';

let owner = '';
let A = '';
let accountId = '';
let siteId = '';
let other = '';
const ORIGIN = 'https://kai-visits.makana.marketing';

async function call(method: string, path: string, body?: unknown) {
  const res = await api.request(path, { method, headers: { authorization: `Bearer ${owner}`, origin: 'http://dash.test', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const json: any = await res.json().catch(() => null);
  return { status: res.status, json };
}
const beacon = (path: string, opts: { origin?: string; ua?: string; site?: string; ip?: string } = {}) =>
  api.request(`/v1/visit/${accountId}/${opts.site ?? siteId}${path ? `?p=${encodeURIComponent(path)}` : ''}`, {
    method: 'POST',
    headers: { origin: opts.origin ?? ORIGIN, 'user-agent': opts.ua ?? CHROME, 'x-forwarded-for': opts.ip ?? '198.51.100.7' }
  });

before(async () => {
  const staffUser = await userForEmail(p, 'staff@makana.example');
  await p.db.update(P.user(staffUser.id), { staff: true });
  const staff = (await p.issuer.issue({ uid: staffUser.id, email: 'staff@makana.example', staff: true })).token;
  const res = await api.request('/v1/hq/accounts', {
    method: 'POST',
    headers: { authorization: `Bearer ${staff}`, origin: 'http://dash.test', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Kai Visits', handle: 'kai-visits-co', ownerEmail: 'owner@visits.example', ownerName: 'Owner', invite: false })
  });
  assert.equal(res.status, 201);
  accountId = ((await res.json()) as { id: string }).id;
  A = `/v1/accounts/${accountId}`;
  const u = await userForEmail(p, 'owner@visits.example');
  owner = (await p.issuer.issue({ uid: u.id, email: 'owner@visits.example', staff: false })).token;
  const made = await call('POST', `${A}/sites`, { name: 'Kai Visits', handle: 'kai-visits' });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  siteId = made.json.id;
  const pub = await call('POST', `${A}/sites/${siteId}/publish`);
  assert.equal(pub.status, 200, JSON.stringify(pub.json));
  // A second site, never published.
  other = (await call('POST', `${A}/sites`, { name: 'Draft site', handle: 'kai-draft' })).json.id;
});

test('published pages send one beacon per view with their path', async () => {
  const html = (await p.sites.get(`${siteId}/v1/index.html`))!.toString('utf8');
  assert.match(html, /navigator\.sendBeacon\("http:\/\/api\.test\/v1\/visit\/[\w-]+\/[\w-]+\?p="\+encodeURIComponent\(location\.pathname\)\)/);
  assert.match(html, /navigator\.webdriver\|\|window\.top!==window\.self/, 'framed pages (editor, previews) and headless browsers skip it');
  assert.doesNotMatch((await p.sites.get(`${siteId}/v1/404.html`))!.toString('utf8'), /sendBeacon/, 'a missing page is not a visit');
});

test('page paths, bots and the per-day page limit', () => {
  assert.equal(pagePath('/tours/sunset-sail/'), '/tours/sunset-sail');
  assert.equal(pagePath('https://kaiocean.example/tours/sunset-sail?utm_source=x#book'), '/tours/sunset-sail');
  assert.equal(pagePath('/'), '/');
  assert.equal(pagePath('/about/index.html'), '/about');
  assert.equal(pagePath('/tours/ka%CA%BBena-point'), '/tours/kaʻena-point');
  assert.equal(pagePath('/_makana/site.json'), null);
  assert.equal(pagePath('not a url'), null);
  assert.equal(pagePath(''), null);
  assert.equal(isBot(CHROME), false);
  for (const ua of ['', 'Googlebot/2.1 (+http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; bingbot/2.0)', 'facebookexternalhit/1.1', 'Mozilla/5.0 HeadlessChrome/120.0 Safari/537.36', 'curl/8.4.0', 'python-requests/2.31']) assert.equal(isBot(ua), true, ua);

  let day: DayStats | null = null;
  day = mergeDay(day, '2026-12-01', 3, [['/', 2], ['/a', 1]]);
  day = mergeDay(day, '2026-12-01', 2, [['/', 1], ['/b', 1]]);
  assert.deepEqual(day, { day: '2026-12-01', visits: 5, pages: { '/': 3, '/a': 1, '/b': 1 } });
  const many = Array.from({ length: MAX_PAGES + 5 }, (_, i) => [`/p${i}`, 1] as [string, number]);
  const capped = mergeDay(day, '2026-12-01', many.length, many);
  assert.equal(Object.keys(capped.pages!).filter((k) => k !== OTHER_PAGES).length, MAX_PAGES);
  assert.equal(capped.pages![OTHER_PAGES], 8, 'paths past the limit still count, as "(other)"');
  assert.equal(capped.visits, 5 + MAX_PAGES + 5);
});

test('views are counted in memory and written in one batch', async () => {
  const day = dayIn(TZ);
  for (const path of ['/', '/', '/tours/sunset', '/tours/sunset/']) assert.equal((await beacon(path)).status, 204);
  assert.equal((await beacon('')).status, 204, 'pages published before paths were sent still count for the site');
  assert.equal(visits.size, 5);
  assert.equal(await p.db.get(P.siteStat(accountId, siteId, day)), null, 'nothing is written per request');
  await api.flushVisits();
  assert.equal(visits.size, 0);
  assert.deepEqual(await p.db.get(P.siteStat(accountId, siteId, day)), { day, visits: 5, pages: { '/': 2, '/tours/sunset': 2 } });
  // The next batch adds to the day.
  await beacon('/');
  await api.flushVisits();
  assert.deepEqual(await p.db.get(P.siteStat(accountId, siteId, day)), { day, visits: 6, pages: { '/': 3, '/tours/sunset': 2 } });
});

test('bots, previews, other sites and unpublished sites are not counted', async () => {
  await beacon('/', { ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' });
  await beacon('/', { origin: 'http://api.test' }); // a share preview
  await beacon('/', { origin: 'http://dash.test' }); // the editor
  await beacon('/', { origin: 'https://copycat.example' });
  await api.request(`/v1/visit/${accountId}/${siteId}?p=/`, { method: 'POST', headers: { 'user-agent': CHROME } }); // no Origin: not a browser
  await beacon('/', { site: other }); // the origin belongs to another site
  await beacon('/', { origin: 'https://kai-draft.makana.marketing', site: other }); // not published, so no host
  assert.equal(visits.size, 0);
});

test('one network can only count so many views a minute', async () => {
  for (let i = 0; i < 130; i++) await beacon('/', { ip: '203.0.113.9' });
  assert.equal(visits.size, 120);
  await api.flushVisits();
});

test('a failed write keeps the counts for the next batch', async () => {
  const counter = new VisitCounter(p, { everyMs: 60 * 60_000 });
  const real = p.db.transaction.bind(p.db);
  let fail = true;
  p.db.transaction = (async (fn: never) => {
    if (fail) throw new Error('unavailable');
    return real(fn);
  }) as typeof p.db.transaction;
  const errors = console.error;
  console.error = () => undefined;
  try {
    counter.add(accountId, other, '2026-01-02', '/x');
    counter.add(accountId, other, '2026-01-02', null);
    await counter.flush();
    assert.equal(counter.size, 2);
    fail = false;
    await counter.flush();
    assert.equal(counter.size, 0);
    assert.deepEqual(await p.db.get(P.siteStat(accountId, other, '2026-01-02')), { day: '2026-01-02', visits: 2, pages: { '/x': 1 } });
  } finally {
    p.db.transaction = real;
    console.error = errors;
    counter.stop();
  }
});

test('booking rate is website orders ÷ visits, for the site and for each page', async () => {
  const today = dayIn(TZ);
  const at = (d: string) => `${d}T20:00:00.000Z`;
  // Replace today's counts with a known month: 100 visits a day on 3 pages, and 50 a day the month before.
  for (let i = 0; i < 60; i++) {
    const d = addDays(today, -i);
    await p.db.set(P.siteStat(accountId, siteId, d), i < 30 ? { day: d, visits: 100, pages: { '/': 60, '/tours/sunset': 30, '/faq': 10 } } : { day: d, visits: 50, pages: { '/': 50 } });
  }
  const order = (id: string, d: string, extra: Partial<Order>) => p.db.set(P.order(accountId, id), { id, channel: 'website', siteId, status: 'confirmed', paid: 10000, refunded: 0, createdAt: at(d), landing: '', ...extra });
  await order('o1', today, { landing: 'https://kai-visits.makana.marketing/tours/sunset?utm_source=g' });
  await order('o2', addDays(today, -3), { landing: '/tours/sunset', refunded: 2500 });
  await order('o3', addDays(today, -10), { landing: '/' });
  await order('o4', addDays(today, -40), { landing: '/' }); // the month before
  await order('o5', addDays(today, -5), { landing: '/', status: 'cancelled', paid: 0 }); // never paid: not a booking
  await order('o6', addDays(today, -5), { channel: 'phone', siteId: '' });
  await order('o7', addDays(today, -5), { siteId: other, landing: '/' });

  const t = await call('GET', `${A}/sites/${siteId}/traffic`);
  assert.equal(t.status, 200, JSON.stringify(t.json));
  assert.equal(t.json.visits, 3000);
  assert.equal(t.json.orders, 3);
  assert.equal(t.json.rate, 3 / 3000);
  assert.equal(t.json.revenue, 27500);
  assert.deepEqual(t.json.prev, { visits: 1500, orders: 1, rate: 1 / 1500, revenue: 10000 });
  assert.equal(t.json.series.length, 30);
  assert.deepEqual(t.json.series.at(-1), { day: today, visits: 100, orders: 1 });
  assert.deepEqual(t.json.pages, [
    { path: '/', visits: 1800, orders: 1, rate: 1 / 1800 },
    { path: '/tours/sunset', visits: 900, orders: 2, rate: 2 / 900 },
    { path: '/faq', visits: 300, orders: 0, rate: 0 }
  ]);
  const week = await call('GET', `${A}/sites/${siteId}/traffic?days=7`);
  assert.equal(week.json.visits, 700);
  assert.equal(week.json.prev.visits, 700);

  const list = await call('GET', `${A}/sites/traffic`);
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.find((x: { id: string }) => x.id === siteId), { id: siteId, visits: 3000, orders: 3, rate: 3 / 3000, revenue: 27500, prevVisits: 1500 });
  assert.deepEqual(list.json.find((x: { id: string }) => x.id === other), { id: other, visits: 0, orders: 1, rate: 0, revenue: 10000, prevVisits: 0 });

});

test('roles that cannot see orders get visits and booking rate without revenue', () => {
  const acct = { id: 'a', timezone: TZ } as Account;
  const t = siteTraffic(acct, 's', [{ day: dayIn(TZ), visits: 10, pages: { '/': 10 } }], [{ channel: 'website', siteId: 's', status: 'confirmed', paid: 500, refunded: 0, createdAt: new Date().toISOString(), landing: '/' } as unknown as Order], 30, false);
  assert.equal(t.revenue, null);
  assert.equal(t.prev.revenue, null);
  assert.equal(t.rate, 0.1);
  assert.deepEqual(t.pages, [{ path: '/', visits: 10, orders: 1, rate: 0.1 }]);
});

test('site status: edits waiting since the live version, the sitemap and a tour for the widget check (#18)', async () => {
  const S = `${A}/sites/${siteId}`;
  const status = async (id = siteId) => {
    const r = await call('GET', `${A}/sites/${id}/status`);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json as { changes: number | null; sitemap: number | null; tours: number; tour: string | null };
  };
  const start = await status();
  assert.equal(start.changes, 0);
  assert.ok(start.sitemap! > 0, 'the live build has a sitemap');
  assert.equal(start.tour == null, start.tours === 0);
  const never = await status(other);
  assert.equal(never.changes, null, 'a site that was never published has nothing to compare with');
  assert.equal(never.sitemap, null);

  // Each edited thing counts once, however many times it's saved.
  await call('POST', `${S}/pages`, { title: 'Private charters', path: '/charters' });
  assert.equal((await status()).changes, 0, 'a new draft page and its template change nothing on the live site');
  const pg = (await call('POST', `${S}/pages`, { title: 'Reef safety', path: '/reef-safety', status: 'published' })).json;
  assert.equal((await status()).changes, 1, 'the page, with the template file made for it');
  await call('PATCH', `${S}/pages/${pg.id}`, { title: 'Reef safety tips' });
  assert.equal((await status()).changes, 1);
  await call('POST', `${S}/redirects`, { from: '/old-reef', to: '/reef-safety' });
  assert.equal((await status()).changes, 2);
  const menu = (await call('GET', `${S}/menus`)).json[0];
  await call('PUT', `${S}/menus/${menu.handle}`, menu);
  await call('PUT', `${S}/menus/${menu.handle}`, menu);
  assert.equal((await status()).changes, 3, 'menus have no timestamp, so the site notes the edit');
  await call('PATCH', S, { security: { forceHttps: true, hsts: false } });
  assert.equal((await status()).changes, 3, 'security settings go to the edge at once, not through a publish');
  await call('PATCH', S, { analytics: { ga4: 'G-TEST000001', metaPixel: '' } });
  assert.equal((await status()).changes, 4);
  await call('DELETE', `${S}/pages/${pg.id}`);
  assert.equal((await status()).changes, 5, 'the deletion counts, and the template file left behind now counts on its own');

  const pub = await call('POST', `${S}/publish`);
  assert.equal(pub.status, 200, JSON.stringify(pub.json));
  assert.equal((await status()).changes, 0, 'publishing puts every edit live');
  await call('PATCH', S, { analytics: { ga4: 'G-TEST000001', metaPixel: '' } });
  assert.equal((await status()).changes, 0, 'saving the same value is not a change');
  const site = (await call('GET', S)).json;
  const data = JSON.parse((await call('GET', `${S}/themes/${site.mainThemeId}/file?path=config/settings_data.json`)).json.content);
  await call('PUT', `${S}/themes/${site.mainThemeId}/settings`, { data: { ...data, current: { ...data.current, x: 1 } } });
  assert.equal((await status()).changes, 1, 'a theme file saved in the design editor');
});
