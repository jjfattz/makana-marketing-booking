/** The Categories page (#22): the account's order of categories, the gallery and each website's category URL prefix. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPlatform } from '@makana/platform';
import { sampleCategories, sampleTours, type Account, type Category, type Site } from '@makana/core';
import { createApi, siteData, userForEmail, P } from '../src/app.ts';

const p = testPlatform(mkdtempSync(join(tmpdir(), 'makana-categories-')));
const api = createApi(p, { origins: ['http://dash.test'] });

let owner = '';
let accountId = '';
let A = '';
const ids: Record<string, string> = {};

async function call(method: string, path: string, body?: unknown) {
  const res = await api.request(path, { method, headers: { authorization: `Bearer ${owner}`, origin: 'http://dash.test', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const json: any = await res.json().catch(() => null);
  return { status: res.status, json };
}
const names = async () => ((await call('GET', `${A}/categories`)).json as Category[]).map((c) => c.slug);

before(async () => {
  const staffUser = await userForEmail(p, 'staff@makana.example');
  await p.db.update(P.user(staffUser.id), { staff: true });
  const staff = (await p.issuer.issue({ uid: staffUser.id, email: 'staff@makana.example', staff: true })).token;
  const res = await api.request('/v1/hq/accounts', {
    method: 'POST',
    headers: { authorization: `Bearer ${staff}`, origin: 'http://dash.test', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Kai Categories', handle: 'kai-categories-co', ownerEmail: 'keoni@categories.example', ownerName: 'Keoni Akana', invite: false })
  });
  assert.equal(res.status, 201);
  accountId = ((await res.json()) as { id: string }).id;
  A = `/v1/accounts/${accountId}`;
  const u = await userForEmail(p, 'keoni@categories.example', 'Keoni Akana');
  owner = (await p.issuer.issue({ uid: u.id, email: 'keoni@categories.example', staff: false })).token;

  // Created in reverse so that "new categories go last" and the name order disagree with the sample's order.
  for (const c of sampleCategories('http://content.test/sample').filter((x) => x.status === 'published').slice(0, 3).reverse()) {
    const { id, createdAt: _c, updatedAt: _u, position: _p, ...rest } = c;
    const made = await call('POST', `${A}/categories`, rest);
    assert.equal(made.status, 201, JSON.stringify(made.json));
    ids[id] = made.json.id;
  }
  for (const t of sampleTours('http://content.test/sample').filter((x) => x.categoryIds.some((c) => ids[c])).slice(0, 4)) {
    const { id: _t, createdAt: _tc, updatedAt: _tu, ...tour } = t;
    const made = await call('POST', `${A}/tours`, { ...tour, categoryIds: t.categoryIds.map((c) => ids[c]).filter(Boolean), status: 'active' });
    assert.equal(made.status, 201, JSON.stringify(made.json));
  }
});

test('new categories go last, and dragging sets the order lists, menus and themes use', async () => {
  assert.deepEqual(await names(), ['hiking-and-island-tours', 'snorkel-tours', 'sailing-tours'], 'in the order they were made');

  const before = (await call('GET', `${A}/categories`)).json as Category[];
  const moved = await call('POST', `${A}/categories/order`, { ids: [ids.sailing, ids.snorkel, ids.land] });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.deepEqual(await names(), ['sailing-tours', 'snorkel-tours', 'hiking-and-island-tours']);
  const after = (await call('GET', `${A}/categories`)).json as Category[];
  const snorkel = (list: Category[]) => list.find((c) => c.id === ids.snorkel)!;
  assert.equal(snorkel(after).updatedAt, snorkel(before).updatedAt, 'a category that kept its place is not touched');

  // Listing only some puts them first; the rest keep their order after them.
  await call('POST', `${A}/categories/order`, { ids: [ids.land] });
  assert.deepEqual(await names(), ['hiking-and-island-tours', 'sailing-tours', 'snorkel-tours']);
  assert.equal((await call('POST', `${A}/categories/order`, { ids: ['nope'] })).status, 404);
  await call('POST', `${A}/categories/order`, { ids: [ids.sailing, ids.snorkel, ids.land] });

  // A new site's main menu and the data themes render with follow the order.
  const s = await call('POST', `${A}/sites`, { name: 'Kai Categories', handle: 'kai-categories' });
  assert.equal(s.status, 201, JSON.stringify(s.json));
  const menu = ((await call('GET', `${A}/sites/${s.json.id}/menus`)).json as any[]).find((m) => m.handle === 'main-menu');
  assert.deepEqual(menu.items[0].items.map((i: any) => i.url), ['/activities/sailing-tours', '/activities/snorkel-tours', '/activities/hiking-and-island-tours']);
  const acct = (await p.db.get<Account>(P.account(accountId)))!;
  const data = await siteData(p, acct, (await p.db.get<Site>(P.site(accountId, s.json.id)))!);
  assert.deepEqual(data.categories.map((c) => c.slug), ['sailing-tours', 'snorkel-tours', 'hiking-and-island-tours']);
});

test('a category keeps its gallery photos', async () => {
  const gallery = [{ src: 'http://content.test/sample/reef.svg', alt: 'Turtle over the reef' }, { src: 'http://content.test/sample/night.svg', alt: '' }];
  const r = await call('PATCH', `${A}/categories/${ids.snorkel}`, { gallery });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.gallery, gallery);
});

test('changing a site’s category prefix redirects the old addresses and repoints menus', async () => {
  const site = ((await call('GET', `${A}/sites`)).json as any[])[0];
  const S = `${A}/sites/${site.id}`;
  assert.deepEqual((await call('GET', `${A}/categories/prefixes`)).json, [{ id: site.id, name: 'Kai Categories', categoryPrefix: 'activities', tourPrefix: 'tours' }]);

  assert.equal((await call('PATCH', S, { categoryPrefix: 'tours' })).status, 400, 'tours and categories need different prefixes');
  await call('POST', `${S}/pages`, { title: 'Things we love', path: '/things/we-love', template: 'page' });
  assert.equal((await call('PATCH', S, { categoryPrefix: 'things' })).status, 409, 'a page already lives under /things/');

  const r = await call('PATCH', S, { categoryPrefix: 'experiences' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.categoryPrefix, 'experiences');
  const redirects = (await call('GET', `${S}/redirects`)).json as any[];
  const pairs = redirects.map((x) => `${x.from} -> ${x.to}`).sort();
  assert.deepEqual(pairs, ['/activities/hiking-and-island-tours -> /experiences/hiking-and-island-tours', '/activities/sailing-tours -> /experiences/sailing-tours', '/activities/snorkel-tours -> /experiences/snorkel-tours']);
  const menu = ((await call('GET', `${S}/menus`)).json as any[]).find((m) => m.handle === 'main-menu');
  assert.ok(menu.items[0].items.every((i: any) => i.url.startsWith('/experiences/')), JSON.stringify(menu.items[0].items));
  assert.equal((await call('GET', `${A}/categories/prefixes`)).json[0].categoryPrefix, 'experiences');

  // Changing it back: nothing redirects away from the live addresses, and the newer ones point back.
  await call('PATCH', S, { categoryPrefix: 'activities' });
  const back = ((await call('GET', `${S}/redirects`)).json as any[]).map((x) => `${x.from} -> ${x.to}`).sort();
  assert.deepEqual(back, ['/experiences/hiking-and-island-tours -> /activities/hiking-and-island-tours', '/experiences/sailing-tours -> /activities/sailing-tours', '/experiences/snorkel-tours -> /activities/snorkel-tours']);
});
