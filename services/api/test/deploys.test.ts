/** The Deploys tab (#20): what each deploy changed and who made it, rolling back and forward, auto-publish and pruning. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPlatform } from '@makana/platform';
import { sampleCategories, sampleTours } from '@makana/core';
import { createApi, runJobs, userForEmail, P, type HostRecord } from '../src/app.ts';

const p = testPlatform(mkdtempSync(join(tmpdir(), 'makana-deploys-')));
const api = createApi(p, { origins: ['http://dash.test'] });
const MIN = 6e4;

let owner = '';
let accountId = '';
let A = '';
let S = '';
let siteId = '';
let tourId = '';
let aboutId = '';

async function call(method: string, path: string, body?: unknown) {
  const res = await api.request(path, { method, headers: { authorization: `Bearer ${owner}`, origin: 'http://dash.test', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const json: any = await res.json().catch(() => null);
  return { status: res.status, json };
}
const publish = async () => {
  const r = await call('POST', `${S}/publish`);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json;
};
const deploys = async () => (await call('GET', `${S}/deploys`)).json as any[];
const site = async () => (await call('GET', S)).json;
/** The version the edge serves on the free address. */
const served = async () => (await p.db.get<HostRecord>(P.host('kai-deploys.makana.marketing')))?.version;
const editTour = (name: string) => call('PATCH', `${A}/tours/${tourId}`, { name });

before(async () => {
  const staffUser = await userForEmail(p, 'staff@makana.example');
  await p.db.update(P.user(staffUser.id), { staff: true });
  const staff = (await p.issuer.issue({ uid: staffUser.id, email: 'staff@makana.example', staff: true })).token;
  const res = await api.request('/v1/hq/accounts', {
    method: 'POST',
    headers: { authorization: `Bearer ${staff}`, origin: 'http://dash.test', 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Kai Deploys', handle: 'kai-deploys-co', ownerEmail: 'leilani@deploys.example', ownerName: 'Leilani Kahale', invite: false })
  });
  assert.equal(res.status, 201);
  accountId = ((await res.json()) as { id: string }).id;
  A = `/v1/accounts/${accountId}`;
  const u = await userForEmail(p, 'leilani@deploys.example', 'Leilani Kahale');
  owner = (await p.issuer.issue({ uid: u.id, email: 'leilani@deploys.example', staff: false })).token;

  const { id: _c, createdAt: _cc, updatedAt: _cu, ...cat } = sampleCategories('http://content.test/sample').find((c) => c.slug === 'snorkel-tours')!;
  const catId = (await call('POST', `${A}/categories`, cat)).json.id;
  const { id: _t, createdAt: _tc, updatedAt: _tu, ...tour } = sampleTours('http://content.test/sample')[0]!;
  const made = await call('POST', `${A}/tours`, { ...tour, categoryIds: [catId], status: 'active' });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  tourId = made.json.id;

  const s = await call('POST', `${A}/sites`, { name: 'Kai Deploys', handle: 'kai-deploys' });
  assert.equal(s.status, 201, JSON.stringify(s.json));
  siteId = s.json.id;
  S = `${A}/sites/${siteId}`;
  aboutId = (await call('GET', `${S}/pages`)).json.find((x: any) => x.path === '/about').id;
});

test('each deploy records what it changed, who made it and how long it took', async () => {
  assert.equal((await site()).autoPublish, true, 'new sites publish catalog changes automatically');
  const v1 = await publish();
  assert.equal(v1.changes, null, 'the first publish has nothing to compare with');
  assert.equal(v1.by, 'leilani@deploys.example');
  assert.equal(v1.byName, 'Leilani Kahale');
  assert.equal(typeof v1.durationMs, 'number');
  assert.equal(v1.step, undefined, 'a finished build has no step');

  await call('PATCH', `${S}/pages/${aboutId}`, { title: 'Our story' });
  await editTour('Turtle Canyon Snorkel Tour');
  const v2 = await publish();
  assert.deepEqual([...v2.changes].sort(), ['Our story page', 'Turtle Canyon Snorkel Tour']);
  assert.equal(v2.changeCount, 2);
  const again = await publish();
  assert.deepEqual(again.changes, [], 'a publish with nothing waiting changes nothing');

  const latest = await call('GET', `${S}/deploys?limit=1`);
  assert.deepEqual(latest.json.map((d: any) => d.version), [3], 'the publish dialog polls only the newest');
});

test('roll back and forward between kept versions', async () => {
  assert.equal(await served(), 3);
  const back = await call('POST', `${S}/deploys/v1/restore`);
  assert.equal(back.status, 200, JSON.stringify(back.json));
  assert.equal(back.json.restored.by, 'Leilani Kahale');
  assert.equal((await site()).liveVersion, 1);
  assert.equal(await served(), 1, 'the edge serves the old build at once; nothing is rebuilt');
  assert.deepEqual((await deploys()).map((d) => [d.version, d.status]), [[3, 'superseded'], [2, 'superseded'], [1, 'live']]);
  assert.equal((await call('POST', `${S}/deploys/v1/restore`)).status, 400, 'already live');
  assert.equal((await call('POST', `${S}/deploys/v9/restore`)).status, 404);
  // Edits are measured against the live build, so the rolled-back changes are waiting again.
  assert.equal((await call('GET', `${S}/status`)).json.changes, 2);

  const forward = await call('POST', `${S}/deploys/v3/restore`);
  assert.equal(forward.status, 200);
  assert.equal(await served(), 3);
  assert.deepEqual((await deploys()).map((d) => d.status), ['live', 'superseded', 'superseded']);

  const failed = { id: 'v99', version: 99, themeId: 'x', themeName: 'Harbor', status: 'failed', files: 0, bytes: 0, by: 'x', createdAt: new Date().toISOString() };
  await p.db.set(P.deploy(accountId, siteId, 'v99'), failed);
  assert.equal((await call('POST', `${S}/deploys/v99/restore`)).status, 400, 'a failed build has nothing to go back to');
  await p.db.delete(P.deploy(accountId, siteId, 'v99'));
});

test('auto-publish: catalog-only edits republish after a quiet spell; anything else waits for a person', async () => {
  const later = () => Date.now() + 3 * MIN;
  await editTour('Turtle Canyon Snorkel');
  assert.equal((await runJobs(p)).published, 0, 'not while edits are still coming in');
  assert.equal((await runJobs(p, later())).published, 1);
  const [auto] = await deploys();
  assert.equal(auto.version, 4);
  assert.equal(auto.status, 'live');
  assert.equal(auto.by, 'auto');
  assert.equal(auto.auto, 'tour');
  assert.deepEqual(auto.changes, ['Turtle Canyon Snorkel']);
  assert.equal((await runJobs(p, later())).published, 0, 'nothing left to publish');

  // A page edit is the owner's to publish, so the tour edit waits with it.
  await call('PATCH', `${S}/pages/${aboutId}`, { title: 'About us' });
  await editTour('Turtle Canyon Snorkel Trip');
  assert.equal((await runJobs(p, later())).published, 0);
  await publish();

  // A rollback pauses it until the next publish by hand.
  await call('POST', `${S}/deploys/v4/restore`);
  await editTour('Turtle Canyon Snorkel');
  assert.equal((await runJobs(p, later())).published, 0, 'paused while an older version is live');
  assert.equal((await site()).liveVersion, 4);
  await publish();

  // Off: tour edits wait.
  assert.equal((await call('PATCH', S, { autoPublish: false })).status, 200);
  assert.equal((await site()).autoPublish, false);
  await editTour('Turtle Canyon Snorkel Trip');
  assert.equal((await runJobs(p, later())).published, 0);
  assert.equal((await call('GET', `${S}/status`)).json.changes, 1, 'the autoPublish setting itself is not a change to the pages');
});

test('only the newest 10 versions are kept; older ones are pruned and can no longer be rolled back to', async () => {
  let last = 0;
  while (last < 13) last = (await publish()).version;
  const list = await deploys();
  const pruned = list.filter((d) => d.pruned).map((d) => d.version).sort((a, b) => a - b);
  assert.deepEqual(pruned, [1, 2, 3]);
  assert.equal(await p.sites.get(`${siteId}/v3/index.html`), null, 'their files are deleted');
  assert.ok(await p.sites.get(`${siteId}/v13/index.html`), 'v13 is untouched by deleting v1 (a prefix, not a folder, on Cloud Storage)');
  assert.ok(await p.sites.get(`${siteId}/v4/index.html`), 'the 10th newest is kept');
  const old = await call('POST', `${S}/deploys/v3/restore`);
  assert.equal(old.status, 409);
  assert.match(old.json.error.message, /only the newest 10 versions are kept/);
  assert.equal((await call('POST', `${S}/deploys/v4/restore`)).status, 200);
});
